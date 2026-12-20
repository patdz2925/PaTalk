import { fetchCurrencyConversion, parseCurrencyPair, tryConvertUnit } from "./converter";
import { GeminiProvider } from "./providers/gemini";
import { OpenAIProvider } from "./providers/openai";
import {
  type AIProvider,
  type Emotion,
  ProviderCallError,
  type ResponseLength,
} from "./providers/types";
import { type AssistantAction, routeText } from "./router/index";
import { fetchOpenMeteoWeather, type WeatherSnapshot } from "./weather";

interface AskRequestBody {
  assistantName?: string;
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  tz?: string;
  locale?: string;
  length?: string;
  city?: string;
}

interface AskResponseBody {
  reply: string;
  emotion: Emotion;
  searched: boolean;
  route?: string;
  action?: AssistantAction;
  weather?: WeatherSnapshot;
  visual?: Record<string, unknown>;
}

type TelemetryStatus = "ok" | "error" | "rate_limited" | "unauthorized";

interface TelemetryEntry {
  hourUtc: string;
  route: string;
  provider: string;
  model: string;
  audio: boolean;
  length: ResponseLength;
  status: TelemetryStatus;
  errorType: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  searched: boolean;
}

type WorkerEnv = Env & {
  GEMINI_API_KEY?: string;
  APP_TOKEN?: string;
  OPENAI_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
};

const MAX_RAW_BODY_BYTES = 1_600_000;
const MAX_TEXT_CHARS = 500;
const MAX_AUDIO_BYTES = 1_048_576; // 1 MB
const MIN_AUDIO_BYTES = 2_048; // 2 KB
const RATE_LIMIT_MAX_PER_MIN = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/wav",
  "audio/mpeg",
  "audio/webm",
  "audio/ogg",
]);

const LENGTH_CONFIG: Record<ResponseLength, { maxOutputTokens: number; instruction: string }> = {
  short: {
    maxOutputTokens: 150,
    instruction: "Keep your answer to 1 or 2 short sentences.",
  },
  normal: {
    maxOutputTokens: 400,
    instruction: "Keep your answer to 3 or 4 concise sentences.",
  },
  detailed: {
    maxOutputTokens: 800,
    instruction: "Give a clear, detailed explanation in a short paragraph.",
  },
};

// Best-effort fallback only used when ASK_RATE_LIMITER binding is absent.
const fallbackRateState = { windowStartMs: 0, count: 0 };

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-App-Token",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function getUtcHourBucket(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

function recordTelemetry(env: WorkerEnv, entry: TelemetryEntry): void {
  console.log(JSON.stringify(entry));

  if (env.USAGE_ANALYTICS) {
    try {
      env.USAGE_ANALYTICS.writeDataPoint({
        indexes: [entry.hourUtc],
        blobs: [
          entry.hourUtc,
          entry.route,
          entry.provider,
          entry.model,
          entry.length,
          entry.status,
          entry.errorType ?? "",
        ],
        doubles: [
          entry.audio ? 1 : 0,
          entry.latencyMs,
          entry.inputTokens,
          entry.outputTokens,
          entry.searched ? 1 : 0,
        ],
      });
    } catch {
      // Never fail a user request due to analytics emission.
    }
  }
}

async function verifyAppToken(provided: string | null, expected: string): Promise<boolean> {
  if (!provided) return false;
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

async function checkRateLimit(env: WorkerEnv): Promise<boolean> {
  if (env.ASK_RATE_LIMITER) {
    const outcome = await env.ASK_RATE_LIMITER.limit({ key: "global" });
    return outcome.success;
  }

  const now = Date.now();
  if (now - fallbackRateState.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
    fallbackRateState.windowStartMs = now;
    fallbackRateState.count = 0;
  }
  fallbackRateState.count += 1;
  return fallbackRateState.count <= RATE_LIMIT_MAX_PER_MIN;
}

function estimateBase64Bytes(base64: string): number {
  const cleaned = base64.replace(/\s+/g, "");
  if (cleaned.length === 0) return 0;
  let padding = 0;
  if (cleaned.endsWith("==")) padding = 2;
  else if (cleaned.endsWith("=")) padding = 1;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function resolveLengthMode(requestLength: unknown, envDefault: string | undefined): ResponseLength {
  if (requestLength === "short" || requestLength === "normal" || requestLength === "detailed") {
    return requestLength;
  }
  if (envDefault === "short" || envDefault === "normal" || envDefault === "detailed") {
    return envDefault;
  }
  return "short";
}

function selectProvider(env: WorkerEnv): AIProvider | { errorType: string; status: number; message: string } {
  const providerName = (env.AI_PROVIDER || "gemini").trim().toLowerCase();

  if (providerName === "gemini") {
    if (!env.GEMINI_API_KEY) {
      return {
        errorType: "missing_api_key",
        status: 500,
        message: "Server is missing GEMINI_API_KEY secret.",
      };
    }
    return new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  }

  if (providerName === "openai") {
    return new OpenAIProvider();
  }

  return {
    errorType: "unknown_provider",
    status: 500,
    message: "Configured AI provider is not recognized.",
  };
}

function buildSystemPrompt(
  assistantName: string,
  length: ResponseLength,
  useSearch: boolean,
  tz?: string
): string {
  let timeZone = "UTC";
  if (tz && tz.trim()) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz.trim() });
      timeZone = tz.trim();
    } catch {
      // Keep UTC fallback
    }
  }
  const nowStr = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(new Date());

  const lines = [
    `You are ${assistantName}, a helpful, friendly personal AI assistant on an Apple Watch.`,
    `Current local date and time (${timeZone}): ${nowStr}.`,
    "Reply in the same language as the user (English, Tagalog, or Taglish).",
    "IMPORTANT: Only use a bracketed command tag below when the user EXPLICITLY asks for that exact tool. For general conversation, help, directions, or being lost (e.g. 'naliligaw ako'), answer normally with NO tag.",
    "- Explicit weather/rain question: reply ONLY [WEATHER] or [WEATHER: <city>] if a city is named.",
    "- Explicit current time question: reply ONLY [TIME] for the user's local time, or [TIME: <IANA_timezone>] (e.g. [TIME: America/Los_Angeles] for San Francisco, [TIME: Asia/Tokyo] for Tokyo) if they ask about another city/country.",
    "- Explicit today's date/day question: reply ONLY [DATE].",
    "- Explicit add/list/clear reminder: prefix with [REMIND: <short task>], [LIST_REMINDERS], or [CLEAR_REMINDERS].",
    "- Explicit timer: prefix with [TIMER: <seconds>].",
    "- Explicit focus/rain sound: prefix with [FOCUS: <minutes> <rain|none>].",
    "- Explicit unit/currency conversion: reply ONLY [CONVERT: <amount> <from> <to>].",
    "- Explicit bill split or tip: reply ONLY [SPLIT: <amount> <people> <tipPercent>].",
    "- Explicit coin flip, dice roll, or pick between 2 choices: reply ONLY [DECIDE: coin], [DECIDE: dice], or [DECIDE: <optA> | <optB>].",
    "Replies are spoken aloud on a watch, so use plain text only with no markdown, no asterisks, and no lists.",
    LENGTH_CONFIG[length].instruction,
  ];
  if (useSearch) {
    lines.push("Use web search only when the question truly needs current or live information.");
  }
  return lines.join(" ");
}

async function handleAsk(request: Request, env: WorkerEnv): Promise<Response> {
  const startedAt = Date.now();
  const defaultLength = resolveLengthMode(undefined, env.RESPONSE_LENGTH);
  const baseTelemetry = (overrides: Partial<TelemetryEntry>): TelemetryEntry => ({
    hourUtc: getUtcHourBucket(startedAt),
    route: "unknown",
    provider: "none",
    model: "none",
    audio: false,
    length: defaultLength,
    status: "error",
    errorType: null,
    latencyMs: Date.now() - startedAt,
    inputTokens: 0,
    outputTokens: 0,
    searched: false,
    ...overrides,
  });

  // 1. Auth
  if (!env.APP_TOKEN) {
    recordTelemetry(env, baseTelemetry({ errorType: "server_misconfigured" }));
    return jsonResponse({ error: "Server is missing APP_TOKEN secret." }, 500);
  }

  const providedToken = request.headers.get("X-App-Token");
  const authorized = await verifyAppToken(providedToken, env.APP_TOKEN);
  if (!authorized) {
    recordTelemetry(env, baseTelemetry({ status: "unauthorized", errorType: "bad_token" }));
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  // 2. Rate limiting (one global key, no IP)
  const allowed = await checkRateLimit(env);
  if (!allowed) {
    recordTelemetry(env, baseTelemetry({ status: "rate_limited", errorType: "rate_limited" }));
    return jsonResponse({ error: "Too many requests. Please wait a moment." }, 429);
  }

  // 3. Body parsing & size guard
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_RAW_BODY_BYTES) {
    recordTelemetry(env, baseTelemetry({ errorType: "body_too_large" }));
    return jsonResponse({ error: "Payload too large." }, 413);
  }

  let body: AskRequestBody;
  try {
    const raw = await request.text();
    if (raw.length > MAX_RAW_BODY_BYTES) {
      recordTelemetry(env, baseTelemetry({ errorType: "body_too_large" }));
      return jsonResponse({ error: "Payload too large." }, 413);
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      recordTelemetry(env, baseTelemetry({ errorType: "bad_json" }));
      return jsonResponse({ error: "Invalid JSON body." }, 400);
    }
    body = parsed as AskRequestBody;
  } catch {
    recordTelemetry(env, baseTelemetry({ errorType: "bad_json" }));
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.replace(/\s+/g, "") : "";
  const hasAudio = audioBase64.length > 0;
  const rawMime =
    typeof body.audioMimeType === "string" && body.audioMimeType.trim().length > 0
      ? body.audioMimeType.split(";")[0].trim().toLowerCase()
      : "audio/mp4";
  const audioMimeType = rawMime;
  const lengthMode = resolveLengthMode(body.length, env.RESPONSE_LENGTH);
  const assistantName = (env.ASSISTANT_NAME || "PaTalk").trim() || "PaTalk";

  if (!text && !hasAudio) {
    recordTelemetry(env, baseTelemetry({ length: lengthMode, errorType: "missing_input" }));
    return jsonResponse({ error: "Provide either 'text' or 'audioBase64'." }, 400);
  }

  if (text.length > MAX_TEXT_CHARS) {
    recordTelemetry(env, baseTelemetry({ audio: hasAudio, length: lengthMode, errorType: "text_too_long" }));
    return jsonResponse({ error: `Text exceeds ${MAX_TEXT_CHARS} character limit.` }, 400);
  }

  if (hasAudio) {
    if (!ALLOWED_AUDIO_MIME_TYPES.has(audioMimeType)) {
      recordTelemetry(env, baseTelemetry({ audio: true, length: lengthMode, errorType: "bad_mime" }));
      return jsonResponse({ error: "Unsupported audioMimeType." }, 400);
    }

    const decodedBytes = estimateBase64Bytes(audioBase64);
    if (decodedBytes > MAX_AUDIO_BYTES) {
      recordTelemetry(env, baseTelemetry({ audio: true, length: lengthMode, errorType: "audio_too_large" }));
      return jsonResponse({ error: "Audio exceeds 1 MB limit." }, 413);
    }

    if (decodedBytes < MIN_AUDIO_BYTES) {
      recordTelemetry(
        env,
        baseTelemetry({
          route: "local:short_audio",
          audio: true,
          length: lengthMode,
          status: "ok",
        })
      );
      return jsonResponse({
        reply: "Didn't catch that. Try speaking a little longer.",
        emotion: "confused",
        searched: false,
        route: "local:short_audio",
      } satisfies AskResponseBody);
    }
  }

  // 4. Text-only local router (audio always goes to the provider in a single call)
  if (!hasAudio && text) {
    const cfTimezone = (request as Request & { cf?: { timezone?: string } }).cf?.timezone;
    const match = routeText(text, {
      assistantName,
      tz: body.tz,
      cfTimezone,
      locale: body.locale,
    });
    if (match) {
      if (match.action?.type === "fetchWeather") {
        const cf = (request as Request & { cf?: { latitude?: string; longitude?: string; city?: string } }).cf;
        const explicitCity = typeof body.city === "string" ? body.city.trim() : undefined;
        const weather = await fetchOpenMeteoWeather(cf?.latitude, cf?.longitude, cf?.city, explicitCity);
        const weatherReply = weather
          ? `It's ${weather.tempC} degrees in ${weather.city}. ${weather.summary}.`
          : "I couldn't fetch the weather right now.";
        recordTelemetry(
          env,
          baseTelemetry({
            route: "local:weather",
            audio: false,
            length: lengthMode,
            status: weather ? "ok" : "error",
            errorType: weather ? null : "weather_fetch_failed",
          })
        );
        return jsonResponse({
          reply: weatherReply,
          emotion: weather ? "speaking" : "confused",
          searched: false,
          route: "local:weather",
          ...(weather ? { weather } : {}),
        } satisfies AskResponseBody);
      }

      if (match.action?.type === "fetchCurrency" && match.action.value) {
        let parsed: { amount: number; from: string; to: string } | null = null;
        try {
          parsed = JSON.parse(match.action.value) as { amount: number; from: string; to: string };
        } catch {
          parsed = null;
        }
        const conv = parsed ? await fetchCurrencyConversion(parsed.amount, parsed.from, parsed.to) : null;
        recordTelemetry(
          env,
          baseTelemetry({
            route: "local:convert",
            audio: false,
            length: lengthMode,
            status: conv ? "ok" : "error",
            errorType: conv ? null : "currency_fetch_failed",
          })
        );
        return jsonResponse({
          reply: conv ? conv.reply : "I couldn't fetch the exchange rate right now.",
          emotion: conv ? "happy" : "confused",
          searched: false,
          route: "local:convert",
          ...(conv ? { visual: { kind: "convert", ...conv } } : {}),
        } satisfies AskResponseBody);
      }

      recordTelemetry(
        env,
        baseTelemetry({
          route: match.route,
          audio: false,
          length: lengthMode,
          status: "ok",
        })
      );
      return jsonResponse({
        reply: match.reply,
        emotion: match.emotion,
        searched: false,
        route: match.route,
        ...(match.action ? { action: match.action } : {}),
        ...(match.visual ? { visual: match.visual } : {}),
      } satisfies AskResponseBody);
    }
  }

  // 5. Provider call
  const selected = selectProvider(env);
  if (!("generate" in selected)) {
    recordTelemetry(
      env,
      baseTelemetry({
        audio: hasAudio,
        length: lengthMode,
        errorType: selected.errorType,
      })
    );
    return jsonResponse({ error: selected.message }, selected.status);
  }

  const route = `provider:${selected.name}`;

  if (hasAudio && !selected.supportsAudio) {
    recordTelemetry(
      env,
      baseTelemetry({
        route,
        provider: selected.name,
        model: selected.model,
        audio: true,
        length: lengthMode,
        errorType: "audio_unsupported",
      })
    );
    return jsonResponse({ error: `Provider '${selected.name}' does not support audio input.` }, 400);
  }

  const useSearch =
    selected.supportsSearch && String(env.ENABLE_SEARCH ?? "true").trim().toLowerCase() !== "false";

  const systemPrompt = buildSystemPrompt(assistantName, lengthMode, useSearch, body.tz);

  try {
    const result = await selected.generate({
      ...(text ? { text } : {}),
      ...(hasAudio ? { audio: { base64: audioBase64, mime: audioMimeType } } : {}),
      systemPrompt,
      maxOutputTokens: LENGTH_CONFIG[lengthMode].maxOutputTokens,
      useSearch,
    });

    recordTelemetry(
      env,
      baseTelemetry({
        route,
        provider: selected.name,
        model: selected.model,
        audio: hasAudio,
        length: lengthMode,
        status: "ok",
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        searched: result.searched,
      })
    );

    let finalReply = result.reply;
    let finalRoute = route;
    let finalAction: AssistantAction | undefined;
    let finalWeather: WeatherSnapshot | undefined;
    let finalVisual: Record<string, unknown> | undefined;

    if (/^\[TIME(?::\s*([^\]]+))?\]/i.test(finalReply.trim())) {
      const timeMatch = finalReply.trim().match(/^\[TIME(?::\s*([^\]]+))?\]/i);
      const requestedTz = timeMatch?.[1]?.trim();
      const fallbackTz = body.tz || (request as Request & { cf?: { timezone?: string } }).cf?.timezone || "UTC";
      let resolvedTz = fallbackTz;
      if (requestedTz) {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: requestedTz });
          resolvedTz = requestedTz;
        } catch {
          // Keep fallbackTz if invalid IANA zone
        }
      }
      const timeStr = new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: resolvedTz,
      }).format(new Date());
      const cityLabel = resolvedTz.split("/").pop()?.replace(/_/g, " ") || resolvedTz;
      finalRoute = "local:time";
      finalReply = requestedTz ? `It's ${timeStr} in ${cityLabel}.` : `It's ${timeStr}.`;
      finalVisual = { kind: "time", timeZone: resolvedTz, cityLabel };
    } else if (/^\[DATE\]/i.test(finalReply.trim())) {
      const tz = body.tz || (request as Request & { cf?: { timezone?: string } }).cf?.timezone || "UTC";
      const dateStr = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: tz,
      }).format(new Date());
      finalRoute = "local:date";
      finalReply = `Today is ${dateStr}.`;
    } else if (/^\[WEATHER(?::\s*([^\]]+))?\]/i.test(finalReply.trim())) {
      const weatherMatch = finalReply.trim().match(/^\[WEATHER(?::\s*([^\]]+))?\]/i);
      const taggedCity = weatherMatch?.[1]?.trim();
      const userCity = typeof body.city === "string" ? body.city.trim() : undefined;
      const cf = (request as Request & { cf?: { latitude?: string; longitude?: string; city?: string } }).cf;
      const weather = await fetchOpenMeteoWeather(
        cf?.latitude,
        cf?.longitude,
        cf?.city,
        taggedCity || userCity
      );
      if (weather) {
        finalWeather = weather;
        finalRoute = "local:weather";
        finalReply = `It's ${weather.tempC} degrees in ${weather.city}. ${weather.summary}.`;
      } else {
        finalReply = "I couldn't fetch the live weather right now.";
      }
    }

    const timerTag = finalReply.match(/^\[TIMER:\s*(\d+)\]\s*/i);
    const focusTag = finalReply.match(/^\[FOCUS:\s*(\d+)\s+(rain|none)\]\s*/i);
    const convertTag = finalReply.match(/^\[CONVERT:\s*(\d+(?:\.\d+)?)\s+([a-z]+)\s+([a-z]+)\]/i);
    const splitTag = finalReply.match(/^\[SPLIT:\s*(\d+(?:\.\d+)?)\s+(\d+)\s+(\d+(?:\.\d+)?)\]/i);
    const decideTag = finalReply.match(/^\[DECIDE:\s*([^\]]+)\]/i);
    const remindTag = finalReply.match(/^\[REMIND:\s*([^\]]+)\]\s*/i);

    if (timerTag) {
      const sec = Math.min(21600, Math.max(1, Number(timerTag[1])));
      finalReply = finalReply.slice(timerTag[0].length).trim() || "Timer started.";
      finalRoute = "local:timer";
      finalAction = { type: "startTimer", value: String(sec) };
      finalVisual = { kind: "timer", seconds: sec };
    } else if (focusTag) {
      const mins = Math.min(90, Math.max(5, Number(focusTag[1])));
      const rain = focusTag[2].toLowerCase() === "rain";
      finalReply = finalReply.slice(focusTag[0].length).trim() || (rain ? "Playing rain sounds." : `Starting ${mins} minute focus.`);
      finalRoute = "local:focus";
      finalAction = { type: "startFocus", value: JSON.stringify({ minutes: mins, rain }) };
      finalVisual = { kind: "focus", minutes: mins, rain };
    } else if (convertTag) {
      const amt = Number(convertTag[1]);
      const from = convertTag[2];
      const to = convertTag[3];
      const unitRes = tryConvertUnit(amt, from, to);
      if (unitRes) {
        finalRoute = "local:convert";
        finalReply = unitRes.reply;
        finalVisual = { kind: "convert", ...unitRes };
      } else {
        const pair = parseCurrencyPair(from, to);
        const curr = pair ? await fetchCurrencyConversion(amt, pair.from, pair.to) : null;
        if (curr) {
          finalRoute = "local:convert";
          finalReply = curr.reply;
          finalVisual = { kind: "convert", ...curr };
        }
      }
    } else if (splitTag) {
      const amount = Number(splitTag[1]);
      const people = Math.max(1, Math.min(100, Number(splitTag[2])));
      const tipPct = Math.max(0, Math.min(100, Number(splitTag[3])));
      const tipAmount = Number(((tipPct / 100) * amount).toFixed(2));
      const total = Number((amount + tipAmount).toFixed(2));
      const perPerson = Number((total / people).toFixed(2));
      finalRoute = "local:split";
      finalReply = people > 1 ? `That's ${perPerson} each for ${people} people.` : `Total is ${total}.`;
      finalVisual = { kind: "split", total, tipAmount, people, perPerson };
    } else if (decideTag) {
      const spec = decideTag[1].trim();
      finalRoute = "local:decision";
      if (spec.toLowerCase() === "coin") {
        const choice = Math.random() < 0.5 ? "Heads" : "Tails";
        finalReply = `It's ${choice}.`;
        finalVisual = { kind: "decision", mode: "coin", choice };
      } else if (spec.toLowerCase() === "dice") {
        const choice = String(Math.floor(Math.random() * 6) + 1);
        finalReply = `You rolled a ${choice}.`;
        finalVisual = { kind: "decision", mode: "dice", choice };
      } else if (spec.includes("|")) {
        const [a, b] = spec.split("|").map((s) => s.trim());
        const choice = Math.random() < 0.5 ? a : b;
        finalReply = `I'd go with ${choice}.`;
        finalVisual = { kind: "decision", mode: "pick", choice, options: [a, b] };
      }
    } else if (remindTag) {
      const task = remindTag[1].trim();
      finalReply = finalReply.slice(remindTag[0].length).trim() || `Reminder added: ${task}.`;
      finalRoute = "local:reminder";
      finalAction = { type: "addReminder", value: task };
    } else if (/^\[LIST_REMINDERS\]\s*/i.test(finalReply)) {
      finalReply = finalReply.replace(/^\[LIST_REMINDERS\]\s*/i, "").trim() || "Here are your reminders.";
      finalRoute = "local:reminder";
      finalAction = { type: "listReminders" };
    } else if (/^\[CLEAR_REMINDERS\]\s*/i.test(finalReply)) {
      finalReply = finalReply.replace(/^\[CLEAR_REMINDERS\]\s*/i, "").trim() || "Cleared your reminders.";
      finalRoute = "local:reminder";
      finalAction = { type: "clearReminders" };
    }

    return jsonResponse({
      reply: finalReply,
      emotion: result.emotion,
      searched: result.searched,
      route: finalRoute,
      ...(finalAction ? { action: finalAction } : {}),
      ...(finalWeather ? { weather: finalWeather } : {}),
      ...(finalVisual ? { visual: finalVisual } : {}),
    } satisfies AskResponseBody);
  } catch (err) {
    if (err instanceof ProviderCallError) {
      recordTelemetry(
        env,
        baseTelemetry({
          route,
          provider: selected.name,
          model: selected.model,
          audio: hasAudio,
          length: lengthMode,
          errorType: err.code,
        })
      );
      return jsonResponse({ error: err.publicMessage }, err.status);
    }

    recordTelemetry(
      env,
      baseTelemetry({
        route,
        provider: selected.name,
        model: selected.model,
        audio: hasAudio,
        length: lengthMode,
        errorType: "unhandled_error",
      })
    );
    return jsonResponse({ error: "Internal server error." }, 500);
  }
}

async function handleTts(request: Request, env: WorkerEnv): Promise<Response> {
  const startedAt = Date.now();
  const modelId = (env.ELEVENLABS_MODEL_ID || "eleven_flash_v2_5").trim();
  const baseTelemetry = (overrides: Partial<TelemetryEntry>): TelemetryEntry => ({
    hourUtc: getUtcHourBucket(startedAt),
    route: "tts:elevenlabs",
    provider: "elevenlabs",
    model: modelId,
    audio: false,
    length: resolveLengthMode(undefined, env.RESPONSE_LENGTH),
    status: "error",
    errorType: null,
    latencyMs: Date.now() - startedAt,
    inputTokens: 0,
    outputTokens: 0,
    searched: false,
    ...overrides,
  });

  if (!env.APP_TOKEN) {
    recordTelemetry(env, baseTelemetry({ errorType: "server_misconfigured" }));
    return jsonResponse({ error: "Server is missing APP_TOKEN secret." }, 500);
  }

  const authorized = await verifyAppToken(request.headers.get("X-App-Token"), env.APP_TOKEN);
  if (!authorized) {
    recordTelemetry(env, baseTelemetry({ status: "unauthorized", errorType: "bad_token" }));
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const allowed = await checkRateLimit(env);
  if (!allowed) {
    recordTelemetry(env, baseTelemetry({ status: "rate_limited", errorType: "rate_limited" }));
    return jsonResponse({ error: "Too many requests. Please wait a moment." }, 429);
  }

  if (!env.ELEVENLABS_API_KEY) {
    recordTelemetry(env, baseTelemetry({ errorType: "tts_not_configured" }));
    return jsonResponse({ error: "ElevenLabs TTS is not configured." }, 501);
  }

  let body: { text?: unknown; voiceId?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 8_192) {
      recordTelemetry(env, baseTelemetry({ errorType: "body_too_large" }));
      return jsonResponse({ error: "Payload too large." }, 413);
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      recordTelemetry(env, baseTelemetry({ errorType: "bad_json" }));
      return jsonResponse({ error: "Invalid JSON body." }, 400);
    }
    body = parsed as { text?: unknown; voiceId?: unknown };
  } catch {
    recordTelemetry(env, baseTelemetry({ errorType: "bad_json" }));
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    recordTelemetry(env, baseTelemetry({ errorType: "missing_input" }));
    return jsonResponse({ error: "Provide 'text' to synthesize." }, 400);
  }
  if (text.length > MAX_TEXT_CHARS) {
    recordTelemetry(env, baseTelemetry({ errorType: "text_too_long" }));
    return jsonResponse({ error: `Text exceeds ${MAX_TEXT_CHARS} character limit.` }, 400);
  }

  const requestedVoice = typeof body.voiceId === "string" ? body.voiceId.trim() : "";
  const voiceId = /^[a-zA-Z0-9_-]{8,64}$/.test(requestedVoice)
    ? requestedVoice
    : (env.ELEVENLABS_VOICE_ID || "M9umV91aYFeyuewSREwA").trim();

  const ttsUrl = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(ttsUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
        "xi-api-key": env.ELEVENLABS_API_KEY,
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
      }),
    });
  } catch {
    recordTelemetry(env, baseTelemetry({ errorType: "upstream_network_error" }));
    return jsonResponse({ error: "Upstream TTS request failed." }, 502);
  }

  if (!upstreamRes.ok || !upstreamRes.body) {
    recordTelemetry(env, baseTelemetry({ errorType: `upstream_http_${upstreamRes.status}` }));
    return jsonResponse(
      { error: `Upstream TTS failed (${upstreamRes.status}).` },
      502
    );
  }

  recordTelemetry(
    env,
    baseTelemetry({
      status: "ok",
      outputTokens: text.length,
    })
  );

  return new Response(upstreamRes.body, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse({
        ok: true,
        service: "patalk-assistant-worker",
        assistantName: env.ASSISTANT_NAME || "PaTalk",
      });
    }

    if (request.method === "POST" && url.pathname === "/ask") {
      return handleAsk(request, env);
    }

    if (request.method === "POST" && url.pathname === "/tts") {
      return handleTts(request, env);
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
} satisfies ExportedHandler<WorkerEnv>;

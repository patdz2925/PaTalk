import {
  type AIProvider,
  type Emotion,
  type NormalizedProviderRequest,
  ProviderCallError,
  type ProviderResult,
} from "./types";

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
    finishReason?: string;
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: unknown[];
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

function inferEmotion(reply: string): Emotion {
  const lower = reply.toLowerCase();
  if (lower.includes("not sure") || lower.includes("couldn't find") || lower.includes("sorry, i")) {
    return "confused";
  }
  return "speaking";
}

export class GeminiProvider implements AIProvider {
  readonly name = "gemini";
  readonly model: string;
  readonly supportsAudio = true;
  readonly supportsSearch = true;

  private readonly apiKey: string;

  constructor(apiKey: string, model?: string) {
    this.apiKey = apiKey;
    this.model = model && model.trim().length > 0 ? model.trim() : "gemini-3.5-flash-lite";
  }

  async generate(req: NormalizedProviderRequest): Promise<ProviderResult> {
    const parts: GeminiPart[] = [];

    if (req.audio) {
      parts.push({
        inlineData: {
          mimeType: req.audio.mime,
          data: req.audio.base64,
        },
      });
    }

    if (req.text) {
      parts.push({ text: req.text });
    } else if (req.audio) {
      parts.push({
        text: "Listen to the user's audio and answer concisely.",
      });
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;

    // Do not send temperature, topP, topK, or thinkingBudget on Gemini 3.5+ models.
    // Use the lowest thinkingLevel ("MINIMAL") so thinking tokens do not crowd out maxOutputTokens.
    const payload: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: req.systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts,
        },
      ],
      generationConfig: {
        maxOutputTokens: req.maxOutputTokens,
        thinkingConfig: {
          thinkingLevel: "MINIMAL",
        },
      },
    };

    if (req.useSearch) {
      payload.tools = [{ google_search: {} }];
    }

    let geminiRes: Response;
    try {
      geminiRes = await fetch(geminiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new ProviderCallError("upstream_network_error", 502, "Upstream AI request failed.");
    }

    if (!geminiRes.ok) {
      throw new ProviderCallError(`upstream_http_${geminiRes.status}`, 502, "Upstream AI request failed.");
    }

    let geminiJson: GeminiResponse;
    try {
      geminiJson = (await geminiRes.json()) as GeminiResponse;
    } catch {
      throw new ProviderCallError("upstream_bad_json", 502, "Upstream AI returned an invalid response.");
    }

    const candidate = geminiJson.candidates?.[0];
    const finishReason = candidate?.finishReason ?? "STOP";
    const replyParts = candidate?.content?.parts ?? [];

    const reply = replyParts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text ?? "")
      .join(" ")
      .trim();

    const usageMetadata = geminiJson.usageMetadata;
    const inputTokens = usageMetadata?.promptTokenCount ?? 0;
    const outputTokens =
      (usageMetadata?.candidatesTokenCount ?? 0) + (usageMetadata?.thoughtsTokenCount ?? 0);

    const searched = Boolean(
      (candidate?.groundingMetadata?.webSearchQueries?.length ?? 0) > 0 ||
        (candidate?.groundingMetadata?.groundingChunks?.length ?? 0) > 0
    );

    // Return partial reply on MAX_TOKENS (never empty if text exists).
    if (!reply) {
      return {
        reply: "I didn't catch that. Could you try asking again?",
        emotion: "confused",
        searched,
        finishReason,
        usage: { inputTokens, outputTokens },
      };
    }

    return {
      reply,
      emotion: inferEmotion(reply),
      searched,
      finishReason,
      usage: { inputTokens, outputTokens },
    };
  }
}

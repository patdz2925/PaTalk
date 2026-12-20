import { parseCurrencyPair, tryConvertUnit } from "../converter";
import { tryEvaluateMath } from "./math";

export interface AssistantAction {
  type:
    | "stop"
    | "repeat"
    | "clear"
    | "mute"
    | "unmute"
    | "setLength"
    | "addReminder"
    | "listReminders"
    | "clearReminders"
    | "fetchWeather"
    | "startTimer"
    | "fetchCurrency"
    | "startFocus";
  value?: string;
}

export interface RouterContext {
  assistantName: string;
  tz?: string;
  cfTimezone?: string;
  locale?: string;
}

export interface RouteMatch {
  route: string;
  reply: string;
  emotion: "happy" | "confused" | "speaking";
  action?: AssistantAction;
  visual?: Record<string, unknown>;
}

const WAKE_ONLY_RE = /^(?:hey|hi|hello|ok|okay|yo)?\s*(?:patalk|tek)$/;
const WAKE_PREFIX_RE = /^(?:(?:hey|hi|hello|ok|okay|yo)\s+)?(?:patalk|tek)[\s,:!.-]+/i;

function normalizeForIntent(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[?!.,;:"()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveTimeZone(tz?: string, cfTimezone?: string): string {
  const candidates = [tz, cfTimezone, "UTC"];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
      return trimmed;
    } catch {
      // Try next candidate
    }
  }
  return "UTC";
}

function resolveLocale(locale?: string): string {
  if (!locale || typeof locale !== "string") return "en-US";
  const normalized = locale.trim().replace(/_/g, "-");
  if (!normalized) return "en-US";
  try {
    const supported = Intl.DateTimeFormat.supportedLocalesOf([normalized]);
    return supported[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

export function routeText(rawText: string, ctx: RouterContext): RouteMatch | null {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  const wholeClean = normalizeForIntent(trimmed);
  if (WAKE_ONLY_RE.test(wholeClean)) {
    return {
      route: "local:smalltalk",
      reply: `Hi! I'm ${ctx.assistantName}. How can I help?`,
      emotion: "happy",
    };
  }

  const wakeStripped = trimmed.replace(WAKE_PREFIX_RE, "").trim();
  const clean = normalizeForIntent(wakeStripped);
  if (!clean) {
    return null;
  }

  // 1. App commands (returned as action objects, executed on the watch)
  if (/^(?:stop|quiet|be quiet|shut up|silence|cancel|stop talking|stop speaking|tigil|tumigil|tama na|manahimik)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Okay.",
      emotion: "happy",
      action: { type: "stop" },
    };
  }
  if (/^(?:repeat|repeat that|say that again|what did you say|again|ulitin|ulitin mo|pakiulit|ano ulit)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Repeating.",
      emotion: "speaking",
      action: { type: "repeat" },
    };
  }
  if (/^(?:clear|clear screen|dismiss|reset|burahin|alisin)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Cleared.",
      emotion: "happy",
      action: { type: "clear" },
    };
  }
  if (/^(?:mute|mute voice|mute audio|turn off voice|silent mode|i mute|patayin ang boses)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Voice muted.",
      emotion: "happy",
      action: { type: "mute", value: "true" },
    };
  }
  if (/^(?:unmute|unmute voice|unmute audio|turn on voice|speak aloud|buksan ang boses)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Voice unmuted.",
      emotion: "happy",
      action: { type: "unmute", value: "false" },
    };
  }
  if (/^(?:shorter|shorter answers|be brief|keep it short|short answers|short mode)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Got it, I'll keep answers short.",
      emotion: "happy",
      action: { type: "setLength", value: "short" },
    };
  }
  if (/^(?:longer|longer answers|more detail|detailed answers|detailed mode)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Got it, I'll give more detailed answers.",
      emotion: "happy",
      action: { type: "setLength", value: "detailed" },
    };
  }
  if (/^(?:normal length|normal answers|normal mode)$/.test(clean)) {
    return {
      route: "local:command",
      reply: "Got it, using normal answer length.",
      emotion: "happy",
      action: { type: "setLength", value: "normal" },
    };
  }

  // Reminders (returned as action objects, persisted on the client)
  const addReminderMatch = wakeStripped.match(
    /^(?:remind me to|add(?: a)? reminder(?: to)?|set(?: a)? reminder(?: to)?|ipaalala(?: mo)?(?: sa akin)?(?: na)?|paalala(?: na)?|maglagay ng reminder(?: na)?|lagay ng reminder(?: na)?)\s+(.+)$/i
  );
  if (addReminderMatch) {
    const task = addReminderMatch[1].replace(/[.!?]+$/g, "").trim();
    if (task.length > 0 && task.length <= 160) {
      return {
        route: "local:reminder",
        reply: `Reminder added: ${task}.`,
        emotion: "happy",
        action: { type: "addReminder", value: task },
      };
    }
  }
  if (
    /^(?:show|list|read|what are)(?: my)? reminders?$/.test(clean) ||
    /^(?:ano(?: ang)? mga|ipakita(?: ang)? mga|basahin(?: ang)? mga)?\s*(?:paalala|reminders?)(?: ko)?$/.test(clean)
  ) {
    return {
      route: "local:reminder",
      reply: "Here are your reminders.",
      emotion: "speaking",
      action: { type: "listReminders" },
    };
  }
  if (
    /^(?:clear|delete|remove)(?: all| my)? reminders?$/.test(clean) ||
    /^(?:burahin|alisin|i clear)(?: lahat| ang)?(?: mga)?\s*(?:paalala|reminders?)(?: ko)?$/.test(clean)
  ) {
    return {
      route: "local:reminder",
      reply: "Cleared your reminders.",
      emotion: "happy",
      action: { type: "clearReminders" },
    };
  }

  if (
    /^(?:whats the weather|what is the weather|weather|weather today|is it going to rain|will it rain|anong panahon(?: ngayon)?|kamusta ang panahon|uulan ba(?: ngayon)?)$/.test(
      clean
    )
  ) {
    return {
      route: "local:weather",
      reply: "Checking the weather.",
      emotion: "speaking",
      action: { type: "fetchWeather" },
    };
  }

  // Timer (e.g. "set a 5 minute timer", "mag-set ng 5 minute timer", "30 second timer")
  const timerMatch = clean.match(
    /^(?:(?:set|start)(?: a)?\s+)?(?:mag[- ]?set ng\s+)?(?:timer(?:\s+for|\s+ng)?\s+)?(\d+(?:\.\d+)?)\s*(sec|secs|second|seconds|segundo|min|mins|minute|minutes|minuto|hr|hrs|hour|hours|oras)(?:\s+timer)?$/
  );
  if (timerMatch && /\btimer\b/.test(clean)) {
    const qty = Number(timerMatch[1]);
    const unit = timerMatch[2];
    const mult = unit.startsWith("h") || unit === "oras" ? 3600 : unit.startsWith("m") ? 60 : 1;
    const totalSec = Math.round(qty * mult);
    if (totalSec > 0 && totalSec <= 21600) {
      return {
        route: "local:timer",
        reply: `Timer set for ${qty} ${unit}.`,
        emotion: "happy",
        action: { type: "startTimer", value: String(totalSec) },
        visual: { kind: "timer", seconds: totalSec },
      };
    }
  }

  // Focus / Ambient Rain Sound
  if (/^(?:start\s+)?(?:(\d+)\s*(?:min|mins|minute|minutes|minuto)\s+)?(?:focus|focus mode|pomodoro)$/.test(clean)) {
    const minsMatch = clean.match(/(\d+)/);
    const mins = Math.min(90, Math.max(5, minsMatch ? Number(minsMatch[1]) : 25));
    return {
      route: "local:focus",
      reply: `Starting ${mins} minute focus session.`,
      emotion: "happy",
      action: { type: "startFocus", value: JSON.stringify({ minutes: mins, rain: false }) },
      visual: { kind: "focus", minutes: mins, rain: false },
    };
  }
  if (/^(?:play|start|patugtog(?: ng)?)\s+(?:rain|rain sound|ambient rain|ulan)(?:\s+sound)?$/.test(clean)) {
    return {
      route: "local:focus",
      reply: "Playing gentle rain sounds.",
      emotion: "happy",
      action: { type: "startFocus", value: JSON.stringify({ minutes: 25, rain: true }) },
      visual: { kind: "focus", minutes: 25, rain: true },
    };
  }

  // Countdown ("how many days until christmas", "ilang araw na lang bago mag pasko")
  const countdownMatch = clean.match(
    /^(?:how many days (?:until|till|left until|before)|days (?:until|till)|ilang araw(?: na lang)?(?: bago mag)?)\s+(.+)$/
  );
  if (countdownMatch) {
    const targetRaw = countdownMatch[1].trim();
    const timeZone = resolveTimeZone(ctx.tz, ctx.cfTimezone);
    const now = new Date();
    const localParts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone,
    }).format(now);
    const [y, m, d] = localParts.split("-").map(Number);
    const todayUtc = Date.UTC(y, m - 1, d);

    let targetLabel = "";
    let targetMonth = -1;
    let targetDay = -1;
    if (/^(?:christmas|xmas|pasko)$/.test(targetRaw)) {
      targetLabel = "Christmas";
      targetMonth = 12;
      targetDay = 25;
    } else if (/^(?:new year|new years|bagong taon)$/.test(targetRaw)) {
      targetLabel = "New Year";
      targetMonth = 1;
      targetDay = 1;
    } else if (/^(?:halloween)$/.test(targetRaw)) {
      targetLabel = "Halloween";
      targetMonth = 10;
      targetDay = 31;
    } else if (/^(?:valentines|valentines day)$/.test(targetRaw)) {
      targetLabel = "Valentine's Day";
      targetMonth = 2;
      targetDay = 14;
    }

    if (targetMonth > 0) {
      let targetYear = y;
      let targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
      if (targetUtc < todayUtc) {
        targetYear += 1;
        targetUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
      }
      const daysLeft = Math.round((targetUtc - todayUtc) / 86_400_000);
      return {
        route: "local:countdown",
        reply:
          daysLeft === 0
            ? `Today is ${targetLabel}!`
            : `${daysLeft} day${daysLeft === 1 ? "" : "s"} until ${targetLabel}.`,
        emotion: "happy",
        visual: { kind: "countdown", targetLabel, daysLeft },
      };
    }
  }

  // Split Bill / Tip ("split 1200 by 4", "hatiin ang 1200 sa 4", "15% tip on 850")
  const splitMatch = clean.match(
    /^(?:split|hatiin(?: ang)?)\s+(\d+(?:\.\d+)?)\s+(?:by|between|among|sa)\s+(\d+)$/
  );
  if (splitMatch) {
    const total = Number(splitMatch[1]);
    const people = Number(splitMatch[2]);
    if (people >= 1 && people <= 100 && total > 0) {
      const perPerson = Number((total / people).toFixed(2));
      return {
        route: "local:split",
        reply: `That's ${perPerson} each for ${people} people.`,
        emotion: "happy",
        visual: { kind: "split", total, tipAmount: 0, people, perPerson },
      };
    }
  }
  const tipMatch = clean.match(
    /^(\d+(?:\.\d+)?)\s*(?:%|percent)\s+tip\s+(?:on|for)\s+(\d+(?:\.\d+)?)$/
  );
  if (tipMatch) {
    const pct = Number(tipMatch[1]);
    const subtotal = Number(tipMatch[2]);
    if (pct >= 0 && pct <= 100 && subtotal > 0) {
      const tipAmount = Number(((pct / 100) * subtotal).toFixed(2));
      const total = Number((subtotal + tipAmount).toFixed(2));
      return {
        route: "local:split",
        reply: `Tip is ${tipAmount}, making the total ${total}.`,
        emotion: "happy",
        visual: { kind: "split", total, tipAmount, people: 1, perPerson: total },
      };
    }
  }

  // Quick Decision ("flip a coin", "roll a dice", "pick between coffee or tea")
  if (/^(?:flip a coin|toss a coin|heads or tails|cara y cruz)$/.test(clean)) {
    const choice = Math.random() < 0.5 ? "Heads" : "Tails";
    return {
      route: "local:decision",
      reply: `It's ${choice}.`,
      emotion: "happy",
      visual: { kind: "decision", mode: "coin", choice },
    };
  }
  if (/^(?:roll a dice|roll a die|roll dice)$/.test(clean)) {
    const roll = Math.floor(Math.random() * 6) + 1;
    return {
      route: "local:decision",
      reply: `You rolled a ${roll}.`,
      emotion: "happy",
      visual: { kind: "decision", mode: "dice", choice: String(roll) },
    };
  }
  const pickMatch = clean.match(
    /^(?:pick between|choose between|piliin mo(?: ang)?)\s+(.+?)\s+(?:or|vs|versus|o)\s+(.+)$/
  );
  if (pickMatch) {
    const a = pickMatch[1].trim();
    const b = pickMatch[2].trim();
    if (a && b) {
      const choice = Math.random() < 0.5 ? a : b;
      return {
        route: "local:decision",
        reply: `I'd go with ${choice}.`,
        emotion: "happy",
        visual: { kind: "decision", mode: "pick", choice, options: [a, b] },
      };
    }
  }

  // Currency & Unit Conversion ("100 USD to PHP", "5 km to miles")
  const convertMatch = clean.match(
    /^(?:convert\s+|magkano ang\s+)?(\d+(?:\.\d+)?)\s*([a-z]+)\s+(?:to|in|into|sa)\s+([a-z]+)$/
  );
  if (convertMatch) {
    const amount = Number(convertMatch[1]);
    const fromRaw = convertMatch[2];
    const toRaw = convertMatch[3];
    const unitRes = tryConvertUnit(amount, fromRaw, toRaw);
    if (unitRes) {
      return {
        route: "local:convert",
        reply: unitRes.reply,
        emotion: "happy",
        visual: { kind: "convert", ...unitRes },
      };
    }
    const currPair = parseCurrencyPair(fromRaw, toRaw);
    if (currPair) {
      return {
        route: "local:convert",
        reply: "Converting currency.",
        emotion: "speaking",
        action: { type: "fetchCurrency", value: JSON.stringify({ amount, ...currPair }) },
      };
    }
  }

  // 2. Time and date
  if (/^(?:what time is it(?: right now| now)?|whats the time(?: right now| now)?|current time|time please|tell me the time|anong oras na(?: ngayon)?|ano ang oras(?: ngayon)?|oras na)$/.test(clean)) {
    const timeZone = resolveTimeZone(ctx.tz, ctx.cfTimezone);
    const locale = resolveLocale(ctx.locale);
    const formatted = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    }).format(new Date());
    return {
      route: "local:time",
      reply: `It's ${formatted}.`,
      emotion: "speaking",
    };
  }

  if (/^(?:whats (?:the|todays) date|what is (?:the|todays) date|what date is it(?: today)?|todays date|anong petsa na(?: ngayon)?|anong petsa ngayon|ano ang petsa ngayon|petsa ngayon)$/.test(clean)) {
    const timeZone = resolveTimeZone(ctx.tz, ctx.cfTimezone);
    const locale = resolveLocale(ctx.locale);
    const formatted = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone,
    }).format(new Date());
    return {
      route: "local:date",
      reply: `Today is ${formatted}.`,
      emotion: "speaking",
    };
  }

  if (/^(?:what day is it(?: today)?|what day of the week is it(?: today)?|whats today|anong araw na(?: ngayon)?|anong araw ngayon|ano ang araw ngayon)$/.test(clean)) {
    const timeZone = resolveTimeZone(ctx.tz, ctx.cfTimezone);
    const locale = resolveLocale(ctx.locale);
    const formatted = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone,
    }).format(new Date());
    return {
      route: "local:date",
      reply: `It's ${formatted}.`,
      emotion: "speaking",
    };
  }

  // 3. Math (pass wakeStripped so injection characters like ';' are preserved and rejected)
  const mathResult = tryEvaluateMath(wakeStripped);
  if (mathResult) {
    if (mathResult.errorReply) {
      return {
        route: "local:math",
        reply: mathResult.errorReply,
        emotion: "confused",
      };
    }
    if (mathResult.value !== undefined) {
      return {
        route: "local:math",
        reply: mathResult.value,
        emotion: "happy",
      };
    }
  }

  // 4. Small talk
  if (/^(?:hi|hello|hey|good morning|good afternoon|good evening|yo|sup|kumusta|musta)(?:\s+(?:patalk|tek))?$/.test(clean)) {
    return {
      route: "local:smalltalk",
      reply: `Hi! I'm ${ctx.assistantName}. How can I help?`,
      emotion: "happy",
    };
  }
  if (/^(?:thanks|thank you|thank you so much|ty|thx|salamat|maraming salamat)$/.test(clean)) {
    return {
      route: "local:smalltalk",
      reply: "You're welcome!",
      emotion: "happy",
    };
  }
  if (/^(?:bye|goodbye|see ya|see you|good night|goodnight|paalam)$/.test(clean)) {
    return {
      route: "local:smalltalk",
      reply: "See you later!",
      emotion: "happy",
    };
  }
  if (/^(?:how are you|how are you doing|hows it going|how do you feel)$/.test(clean)) {
    return {
      route: "local:smalltalk",
      reply: "Doing great and ready to help!",
      emotion: "happy",
    };
  }
  if (/^(?:who are you|what are you|whats your name|what is your name)$/.test(clean)) {
    return {
      route: "local:smalltalk",
      reply: `I'm ${ctx.assistantName}, your watch assistant.`,
      emotion: "happy",
    };
  }

  return null;
}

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
    | "fetchWeather";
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
}

const WAKE_ONLY_RE = /^(?:hey|hi|hello|ok|okay|yo)?\s*patalk$/;
const WAKE_PREFIX_RE = /^(?:(?:hey|hi|hello|ok|okay|yo)\s+)?patalk[\s,:!.-]+/i;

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
  if (/^(?:hi|hello|hey|good morning|good afternoon|good evening|yo|sup|kumusta|musta)(?:\s+patalk)?$/.test(clean)) {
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

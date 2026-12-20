import { describe, expect, it } from "vitest";
import { routeText } from "../src/router/index";
import { tryEvaluateMath } from "../src/router/math";

const ctx = {
  assistantName: "PaTalk",
  tz: "Asia/Manila",
  locale: "en-US",
};

describe("router local intents", () => {
  it("evaluates math expressions locally", () => {
    expect(routeText("2+2", ctx)).toMatchObject({ route: "local:math", reply: "4", emotion: "happy" });
    expect(routeText("12 times 15", ctx)).toMatchObject({ route: "local:math", reply: "180", emotion: "happy" });
    expect(routeText("15 percent of 80", ctx)).toMatchObject({ route: "local:math", reply: "12", emotion: "happy" });
    expect(routeText("square root of 144", ctx)).toMatchObject({ route: "local:math", reply: "12", emotion: "happy" });
    expect(routeText("5 squared", ctx)).toMatchObject({ route: "local:math", reply: "25", emotion: "happy" });
    expect(routeText("10 divided by 4", ctx)).toMatchObject({ route: "local:math", reply: "2.5", emotion: "happy" });
    expect(routeText("hey PaTalk what's 2+2?", ctx)).toMatchObject({ route: "local:math", reply: "4", emotion: "happy" });
  });

  it("handles division by zero safely with a friendly reply", () => {
    const res = routeText("10 divided by 0", ctx);
    expect(res?.route).toBe("local:math");
    expect(res?.emotion).toBe("confused");
    expect(res?.reply.toLowerCase()).toContain("zero");
  });

  it("handles time and date intents locally", () => {
    const timeRes = routeText("what time is it", ctx);
    expect(timeRes?.route).toBe("local:time");
    expect(timeRes?.reply).toMatch(/^It's \d{1,2}:\d{2}\s?(?:AM|PM)\.$/i);

    const dateRes = routeText("what's today's date", ctx);
    expect(dateRes?.route).toBe("local:date");
    expect(dateRes?.reply).toMatch(/^Today is .+\.$/);

    const dayRes = routeText("what day is it", ctx);
    expect(dayRes?.route).toBe("local:date");
    expect(dayRes?.reply).toMatch(/^It's .+\.$/);
  });

  it("handles app commands locally as action objects", () => {
    expect(routeText("stop", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "stop" },
    });
    expect(routeText("repeat that", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "repeat" },
    });
    expect(routeText("clear", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "clear" },
    });
    expect(routeText("mute voice", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "mute" },
    });
    expect(routeText("unmute", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "unmute" },
    });
    expect(routeText("shorter answers", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "setLength", value: "short" },
    });
    expect(routeText("longer answers", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "setLength", value: "detailed" },
    });
  });

  it("handles reminder commands locally", () => {
    expect(routeText("remind me to drink water", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "addReminder", value: "drink water" },
    });
    expect(routeText("show my reminders", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "listReminders" },
    });
    expect(routeText("clear reminders", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "clearReminders" },
    });
  });

  it("handles Tagalog and Taglish intents locally", () => {
    expect(routeText("anong oras na", ctx)?.route).toBe("local:time");
    expect(routeText("anong petsa ngayon", ctx)?.route).toBe("local:date");
    expect(routeText("anong araw ngayon", ctx)?.route).toBe("local:date");
    expect(routeText("ipaalala mo sa akin na uminom ng tubig", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "addReminder", value: "uminom ng tubig" },
    });
    expect(routeText("ano ang mga paalala ko", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "listReminders" },
    });
    expect(routeText("burahin ang mga paalala", ctx)).toMatchObject({
      route: "local:reminder",
      action: { type: "clearReminders" },
    });
    expect(routeText("tigil", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "stop" },
    });
    expect(routeText("ulitin mo", ctx)).toMatchObject({
      route: "local:command",
      action: { type: "repeat" },
    });
  });

  it("handles small talk locally using assistantName", () => {
    expect(routeText("thanks", ctx)).toMatchObject({
      route: "local:smalltalk",
      emotion: "happy",
    });
    const who = routeText("what's your name", ctx);
    expect(who?.route).toBe("local:smalltalk");
    expect(who?.reply).toContain("PaTalk");
  });
  it("handles weather intents in English and Tagalog", () => {
    expect(routeText("what's the weather", ctx)).toMatchObject({
      route: "local:weather",
      action: { type: "fetchWeather" },
    });
    expect(routeText("anong panahon ngayon", ctx)).toMatchObject({
      route: "local:weather",
      action: { type: "fetchWeather" },
    });
    expect(routeText("uulan ba", ctx)).toMatchObject({
      route: "local:weather",
      action: { type: "fetchWeather" },
    });
  });

  it("handles timer, focus, countdown, split, decision, and conversion intents", () => {
    expect(routeText("set a 5 minute timer", ctx)).toMatchObject({
      route: "local:timer",
      action: { type: "startTimer", value: "300" },
    });
    expect(routeText("mag-set ng 2 minute timer", ctx)).toMatchObject({
      route: "local:timer",
      action: { type: "startTimer", value: "120" },
    });
    expect(routeText("start 25 min focus", ctx)).toMatchObject({
      route: "local:focus",
    });
    expect(routeText("play rain sound", ctx)).toMatchObject({
      route: "local:focus",
    });
    expect(routeText("how many days until christmas", ctx)).toMatchObject({
      route: "local:countdown",
    });
    expect(routeText("ilang araw na lang bago mag pasko", ctx)).toMatchObject({
      route: "local:countdown",
    });
    expect(routeText("split 1200 by 4", ctx)).toMatchObject({
      route: "local:split",
      visual: { kind: "split", perPerson: 300, people: 4 },
    });
    expect(routeText("15% tip on 800", ctx)).toMatchObject({
      route: "local:split",
      visual: { kind: "split", tipAmount: 120, total: 920 },
    });
    expect(routeText("flip a coin", ctx)?.route).toBe("local:decision");
    expect(routeText("pick between coffee or tea", ctx)?.route).toBe("local:decision");
    expect(routeText("5 km to miles", ctx)).toMatchObject({
      route: "local:convert",
    });
    expect(routeText("100 USD to PHP", ctx)).toMatchObject({
      route: "local:convert",
      action: { type: "fetchCurrency" },
    });
  });
});

describe("router provider fallthrough", () => {
  it("sends open-ended and factual questions to the provider", () => {
    expect(routeText("what time did the Titanic sink", ctx)).toBeNull();
    expect(routeText("who is the president of France", ctx)).toBeNull();
    expect(routeText("tell me a joke", ctx)).toBeNull();
  });
});

describe("safe math parser guardrails", () => {
  it("rejects injection-style inputs and unsafe bounds", () => {
    expect(tryEvaluateMath("2+2; process.exit()")).toBeNull();
    expect(routeText("2+2; process.exit()", ctx)).toBeNull();
    expect(tryEvaluateMath("constructor.constructor('return 1')()")).toBeNull();
    expect(tryEvaluateMath("2^10000")).toBeNull();
    expect(tryEvaluateMath("((((((((((1+1))))))))))")).toBeNull();
  });
});

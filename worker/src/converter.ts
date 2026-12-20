export interface ConvertResult {
  fromLabel: string;
  toLabel: string;
  resultLabel: string;
  reply: string;
  isCurrency: boolean;
}

const CURRENCY_ALIASES: Record<string, string> = {
  usd: "USD",
  dollar: "USD",
  dollars: "USD",
  php: "PHP",
  peso: "PHP",
  pesos: "PHP",
  eur: "EUR",
  euro: "EUR",
  euros: "EUR",
  jpy: "JPY",
  yen: "JPY",
  gbp: "GBP",
  pound: "GBP",
  pounds: "GBP",
  sgd: "SGD",
  aud: "AUD",
  cad: "CAD",
  krw: "KRW",
  won: "KRW",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  PHP: "₱",
  EUR: "€",
  JPY: "¥",
  GBP: "£",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
  KRW: "₩",
};

const UNIT_ALIASES: Record<string, { group: string; toBase: (v: number) => number; fromBase: (v: number) => number; label: string }> = {
  km: { group: "len", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "km" },
  kilometer: { group: "len", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "km" },
  kilometers: { group: "len", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "km" },
  m: { group: "len", toBase: (v) => v, fromBase: (v) => v, label: "m" },
  meter: { group: "len", toBase: (v) => v, fromBase: (v) => v, label: "m" },
  meters: { group: "len", toBase: (v) => v, fromBase: (v) => v, label: "m" },
  cm: { group: "len", toBase: (v) => v / 100, fromBase: (v) => v * 100, label: "cm" },
  mi: { group: "len", toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344, label: "mi" },
  mile: { group: "len", toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344, label: "mi" },
  miles: { group: "len", toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344, label: "mi" },
  ft: { group: "len", toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048, label: "ft" },
  foot: { group: "len", toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048, label: "ft" },
  feet: { group: "len", toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048, label: "ft" },
  in: { group: "len", toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254, label: "in" },
  inch: { group: "len", toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254, label: "in" },
  inches: { group: "len", toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254, label: "in" },

  kg: { group: "wt", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "kg" },
  kilo: { group: "wt", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "kg" },
  kilos: { group: "wt", toBase: (v) => v * 1000, fromBase: (v) => v / 1000, label: "kg" },
  g: { group: "wt", toBase: (v) => v, fromBase: (v) => v, label: "g" },
  lb: { group: "wt", toBase: (v) => v * 453.59237, fromBase: (v) => v / 453.59237, label: "lb" },
  lbs: { group: "wt", toBase: (v) => v * 453.59237, fromBase: (v) => v / 453.59237, label: "lb" },
  pound: { group: "wt", toBase: (v) => v * 453.59237, fromBase: (v) => v / 453.59237, label: "lb" },
  pounds: { group: "wt", toBase: (v) => v * 453.59237, fromBase: (v) => v / 453.59237, label: "lb" },
  oz: { group: "wt", toBase: (v) => v * 28.349523, fromBase: (v) => v / 28.349523, label: "oz" },

  c: { group: "temp", toBase: (v) => v, fromBase: (v) => v, label: "°C" },
  celsius: { group: "temp", toBase: (v) => v, fromBase: (v) => v, label: "°C" },
  f: { group: "temp", toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32, label: "°F" },
  fahrenheit: { group: "temp", toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32, label: "°F" },

  l: { group: "vol", toBase: (v) => v, fromBase: (v) => v, label: "L" },
  liter: { group: "vol", toBase: (v) => v, fromBase: (v) => v, label: "L" },
  liters: { group: "vol", toBase: (v) => v, fromBase: (v) => v, label: "L" },
  gal: { group: "vol", toBase: (v) => v * 3.78541, fromBase: (v) => v / 3.78541, label: "gal" },
  gallon: { group: "vol", toBase: (v) => v * 3.78541, fromBase: (v) => v / 3.78541, label: "gal" },
  gallons: { group: "vol", toBase: (v) => v * 3.78541, fromBase: (v) => v / 3.78541, label: "gal" },
};

function formatNum(n: number): string {
  const rounded = Number(n.toFixed(2));
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function tryConvertUnit(amount: number, fromRaw: string, toRaw: string): ConvertResult | null {
  if (!Number.isFinite(amount)) return null;
  const from = UNIT_ALIASES[fromRaw.toLowerCase()];
  const to = UNIT_ALIASES[toRaw.toLowerCase()];
  if (!from || !to || from.group !== to.group) return null;

  const converted = to.fromBase(from.toBase(amount));
  const formatted = formatNum(converted);
  const fromFmt = formatNum(amount);
  return {
    fromLabel: `${fromFmt} ${from.label}`,
    toLabel: to.label,
    resultLabel: `${formatted} ${to.label}`,
    reply: `${fromFmt} ${from.label} is ${formatted} ${to.label}.`,
    isCurrency: false,
  };
}

export function parseCurrencyPair(fromRaw: string, toRaw: string): { from: string; to: string } | null {
  const from = CURRENCY_ALIASES[fromRaw.toLowerCase()];
  const to = CURRENCY_ALIASES[toRaw.toLowerCase()];
  if (!from || !to || from === to) return null;
  return { from, to };
}

export async function fetchCurrencyConversion(
  amount: number,
  from: string,
  to: string
): Promise<ConvertResult | null> {
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return null;
  const url = `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  let data: { rates?: Record<string, number> };
  try {
    data = (await res.json()) as { rates?: Record<string, number> };
  } catch {
    return null;
  }
  const rate = data.rates?.[to];
  if (typeof rate !== "number" || !Number.isFinite(rate)) return null;

  const converted = amount * rate;
  const symTo = CURRENCY_SYMBOLS[to] ?? "";
  const formatted = formatNum(converted);
  const fromFmt = formatNum(amount);
  return {
    fromLabel: `${fromFmt} ${from}`,
    toLabel: to,
    resultLabel: `${symTo}${formatted} ${to}`,
    reply: `${fromFmt} ${from} is about ${formatted} ${to}.`,
    isCurrency: true,
  };
}

export interface MathEvalResult {
  value?: string;
  errorReply?: string;
}

type Token =
  | { kind: "num"; value: number }
  | { kind: "op"; value: "+" | "-" | "*" | "/" | "^" | "%" }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "sqrt" };

class DivisionByZeroError extends Error {
  constructor() {
    super("Division by zero");
  }
}

class NegativeSqrtError extends Error {
  constructor() {
    super("Square root of negative number");
  }
}

class ParseAbortError extends Error {
  constructor() {
    super("Cannot parse expression");
  }
}

const MAX_INPUT_LENGTH = 120;
const MAX_TOKENS = 40;
const MAX_NESTING_DEPTH = 8;
const MAX_EXPONENT = 1000;
const MAX_ABS_RESULT = 1e15;

const LEADING_PREFIX_RE = /^(?:what\s+is|what's|whats|calculate|compute|how\s+much\s+is|solve)\s+/i;
const PERCENT_OF_RE = /^([+-]?\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+([+-]?\d+(?:\.\d+)?)$/i;

function normalizeSpokenMath(input: string): string {
  return input
    .replace(/\bsquare\s+root\s+of\b/gi, " sqrt ")
    .replace(/\bsqrt\s+of\b/gi, " sqrt ")
    .replace(/\bmultiplied\s+by\b/gi, " * ")
    .replace(/\btimes\b/gi, " * ")
    .replace(/\bdivided\s+by\b/gi, " / ")
    .replace(/\bover\b/gi, " / ")
    .replace(/\bto\s+the\s+power\s+of\b/gi, " ^ ")
    .replace(/\bto\s+the\s+power\b/gi, " ^ ")
    .replace(/\bsquared\b/gi, " ^ 2 ")
    .replace(/\bcubed\b/gi, " ^ 3 ")
    .replace(/\bplus\b/gi, " + ")
    .replace(/\bminus\b/gi, " - ")
    .replace(/\bmodulo\b/gi, " % ")
    .replace(/\bmod\b/gi, " % ")
    .replace(/(?<=\d|\))\s*x\s*(?=\d|\()/gi, " * ");
}

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^" || ch === "%") {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i += 1;
      continue;
    }

    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i += 1;
      continue;
    }

    if (ch === "√") {
      tokens.push({ kind: "sqrt" });
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const rest = expr.slice(i);
      const match = rest.match(/^(?:\d+(?:\.\d+)?|\.\d+)/);
      if (!match) return null;
      const value = Number(match[0]);
      if (!Number.isFinite(value)) return null;
      tokens.push({ kind: "num", value });
      i += match[0].length;
      continue;
    }

    if (expr.slice(i, i + 4).toLowerCase() === "sqrt") {
      const next = expr[i + 4];
      if (next !== undefined && /[a-z0-9_]/i.test(next)) {
        return null;
      }
      tokens.push({ kind: "sqrt" });
      i += 4;
      continue;
    }

    return null;
  }

  if (tokens.length === 0 || tokens.length > MAX_TOKENS) {
    return null;
  }

  return tokens;
}

function formatResult(value: number): string | null {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_ABS_RESULT) {
    return null;
  }
  const normalizedZero = Object.is(value, -0) ? 0 : value;
  const rounded = Number(normalizedZero.toFixed(6));
  if (!Number.isFinite(rounded)) {
    return null;
  }
  return rounded === 0 ? "0" : rounded.toString();
}

export function tryEvaluateMath(rawInput: string): MathEvalResult | null {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_INPUT_LENGTH) {
    return null;
  }

  const stripped = trimmed
    .replace(LEADING_PREFIX_RE, "")
    .replace(/\?+$/g, "")
    .trim();

  if (stripped.length === 0) {
    return null;
  }

  const percentMatch = stripped.match(PERCENT_OF_RE);
  if (percentMatch) {
    const pct = Number(percentMatch[1]);
    const base = Number(percentMatch[2]);
    const formatted = formatResult((pct / 100) * base);
    return formatted !== null ? { value: formatted } : null;
  }

  const normalized = normalizeSpokenMath(stripped);
  const tokens = tokenize(normalized);
  if (!tokens) {
    return null;
  }

  const hasOperatorOrSqrt = tokens.some((t) => t.kind === "op" || t.kind === "sqrt");
  if (!hasOperatorOrSqrt) {
    return null;
  }

  let pos = 0;

  function peek(): Token | undefined {
    return tokens?.[pos];
  }

  function consume(): Token {
    const tok = tokens?.[pos];
    if (!tok) throw new ParseAbortError();
    pos += 1;
    return tok;
  }

  function parseExpr(depth: number): number {
    let left = parseTerm(depth);
    while (true) {
      const tok = peek();
      if (tok && tok.kind === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm(depth);
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(depth: number): number {
    let left = parsePower(depth);
    while (true) {
      const tok = peek();
      if (tok && tok.kind === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        consume();
        const right = parsePower(depth);
        if (tok.value === "*") {
          left = left * right;
        } else if (tok.value === "/") {
          if (right === 0) throw new DivisionByZeroError();
          left = left / right;
        } else {
          if (right === 0) throw new DivisionByZeroError();
          left = left % right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(depth: number): number {
    const base = parseUnary(depth);
    const tok = peek();
    if (tok && tok.kind === "op" && tok.value === "^") {
      consume();
      const exponent = parsePower(depth);
      if (!Number.isFinite(exponent) || Math.abs(exponent) > MAX_EXPONENT) {
        throw new ParseAbortError();
      }
      const powered = Math.pow(base, exponent);
      if (!Number.isFinite(powered)) {
        throw new ParseAbortError();
      }
      return powered;
    }
    return base;
  }

  function parseUnary(depth: number): number {
    const tok = peek();
    if (tok && tok.kind === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const operand = parseUnary(depth);
      return tok.value === "-" ? -operand : operand;
    }
    return parsePrimary(depth);
  }

  function parsePrimary(depth: number): number {
    const tok = peek();
    if (!tok) throw new ParseAbortError();

    if (tok.kind === "sqrt") {
      consume();
      if (depth + 1 > MAX_NESTING_DEPTH) throw new ParseAbortError();
      const next = peek();
      let radicand: number;
      if (next && next.kind === "lparen") {
        consume();
        radicand = parseExpr(depth + 1);
        const close = peek();
        if (!close || close.kind !== "rparen") throw new ParseAbortError();
        consume();
      } else {
        radicand = parseUnary(depth + 1);
      }
      if (radicand < 0) throw new NegativeSqrtError();
      return Math.sqrt(radicand);
    }

    if (tok.kind === "lparen") {
      if (depth + 1 > MAX_NESTING_DEPTH) throw new ParseAbortError();
      consume();
      const inner = parseExpr(depth + 1);
      const close = peek();
      if (!close || close.kind !== "rparen") throw new ParseAbortError();
      consume();
      return inner;
    }

    if (tok.kind === "num") {
      consume();
      return tok.value;
    }

    throw new ParseAbortError();
  }

  try {
    const result = parseExpr(0);
    if (pos !== tokens.length) {
      return null;
    }
    const formatted = formatResult(result);
    return formatted !== null ? { value: formatted } : null;
  } catch (err) {
    if (err instanceof DivisionByZeroError) {
      return { errorReply: "You can't divide by zero." };
    }
    if (err instanceof NegativeSqrtError) {
      return { errorReply: "I can't take the square root of a negative number." };
    }
    return null;
  }
}

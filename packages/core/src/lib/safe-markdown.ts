/**
 * @file safe-markdown.ts — Linear-time O(N), ReDoS-free inline Markdown tokenizer.
 *
 * Pure RSC/Node-safe utility with zero external dependencies and zero backtracking regexes.
 * Supports plain text, `**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, `[label](url)` links
 * validated strictly via `safeHttpUrl` (plus optional strict `allowMailto`), auto-linked
 * `http(s)://` URLs, and line breaks. Raw HTML is never parsed as markup, and unsafe URL
 * schemes (`javascript:`, `data:`, `vbscript:`, `file:`, HTML-entity/control-char obfuscations,
 * userinfo URLs, etc.) safely degrade to literal text tokens.
 */

import { safeHttpUrl } from "./url";

/** Default maximum UTF-16 input length scanned by `parseSafeMarkdown` (64 KiB). */
export const DEFAULT_SAFE_MARKDOWN_MAX_LENGTH = 65_536;

export type MarkdownToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "strike"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; label: string; href: string }
  | { type: "break" };

export interface ParseSafeMarkdownOptions {
  /**
   * Maximum UTF-16 code units scanned from `input`. Longer strings are safely truncated
   * before tokenizing. Non-finite values fall back to `DEFAULT_SAFE_MARKDOWN_MAX_LENGTH`.
   * Default: `65_536`.
   */
  maxLength?: number | undefined;
  /**
   * Automatically detect bare `http://` and `https://` URLs and emit `{ type: "link" }` tokens.
   * Default: `true`.
   */
  autoLink?: boolean | undefined;
  /**
   * Opt-in strict `mailto:local@domain` allowance on explicit `[label](mailto:...)` links.
   * Rejects query parameters, whitespace, control characters, and HTML entities.
   * Default: `false` (strict `http:`/`https:` only).
   */
  allowMailto?: boolean | undefined;
}

interface ScanCache {
  lineEnd: number;
  nextTick: number;
  nextDoubleStar: number;
  nextStar: number;
  nextDoubleTilde: number;
  nextCloseBracket: number;
  nextOpenBracket: number;
  noCloseParenLine: number;
}

const ESCAPABLE_CHARS = new Set(["\\", "_", "*", "~", "[", "]", "`"]);
const TRAILING_URL_PUNCT = new Set([".", ",", "!", "?", ";", ":", "]", "}", ">", "'", '"']);
const MAILTO_LOCAL_EXTRA = new Set([".", "_", "-", "+"]);

function isAsciiAlphaNum(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isValidMailtoLocal(local: string): boolean {
  if (local.length === 0 || local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  for (let i = 0; i < local.length; i += 1) {
    if (!isAsciiAlphaNum(local.charCodeAt(i)) && !MAILTO_LOCAL_EXTRA.has(local.charAt(i))) {
      return false;
    }
  }
  return true;
}

function isValidMailtoDomainLabel(label: string): boolean {
  if (label.length === 0 || label.length > 63) return false;
  if (!isAsciiAlphaNum(label.charCodeAt(0)) || !isAsciiAlphaNum(label.charCodeAt(label.length - 1))) {
    return false;
  }
  for (let i = 1; i < label.length - 1; i += 1) {
    const code = label.charCodeAt(i);
    if (!isAsciiAlphaNum(code) && code !== 45) return false;
  }
  return true;
}

function isValidSafeMailto(rawHref: string): boolean {
  if (rawHref.length < 10 || rawHref.length > 320) return false;
  if (!rawHref.slice(0, 7).toLowerCase().startsWith("mailto:")) return false;
  const addr = rawHref.slice(7);
  const atIdx = addr.indexOf("@");
  if (atIdx <= 0 || addr.indexOf("@", atIdx + 1) !== -1) return false;
  const local = addr.slice(0, atIdx);
  const domain = addr.slice(atIdx + 1);
  if (!isValidMailtoLocal(local) || !domain.includes(".")) return false;
  return domain.split(".").every(isValidMailtoDomainLabel);
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
}

function isBareUrlStopCode(code: number): boolean {
  return (
    isWhitespaceCode(code) ||
    code === 60 || // <
    code === 62 || // >
    code === 34 || // "
    code === 39 || // '
    code === 96 // `
  );
}

/**
 * Only allows bare URLs at start-of-string, immediately after whitespace, or after
 * leading `(` characters that themselves begin at start-of-string or after whitespace.
 * Guarantees at most ONE bare-URL scan per whitespace-delimited word -> strict O(N).
 */
function isBareUrlBoundary(src: string, index: number): boolean {
  if (index === 0) return true;
  const prev = src.charCodeAt(index - 1);
  if (isWhitespaceCode(prev)) return true;
  if (prev !== 40) return false;
  let pos = index - 1;
  while (pos >= 0 && src.charCodeAt(pos) === 40) {
    pos -= 1;
  }
  return pos < 0 || isWhitespaceCode(src.charCodeAt(pos));
}

function trimAsciiSpaces(raw: string): string {
  let start = 0;
  let end = raw.length;
  while (start < end && raw.charCodeAt(start) === 32) start += 1;
  while (end > start && raw.charCodeAt(end - 1) === 32) end -= 1;
  return raw.slice(start, end);
}

function safeMarkdownHref(rawHref: string, allowMailto: boolean): string | null {
  const httpSafe = safeHttpUrl(rawHref);
  if (httpSafe !== null) return httpSafe;
  if (!allowMailto) return null;
  return isValidSafeMailto(rawHref) ? `mailto:${rawHref.slice(7)}` : null;
}

function pushText(out: MarkdownToken[], text: string): void {
  if (!text) return;
  const prev = out.at(-1);
  if (prev?.type === "text") {
    prev.text += text;
  } else {
    out.push({ type: "text", text });
  }
}

function isEscapedAt(src: string, index: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= 0 && src.charCodeAt(pos) === 92) {
    backslashes += 1;
    pos -= 1;
  }
  return (backslashes & 1) === 1;
}

function unescapeInline(text: string): string {
  if (!text.includes("\\")) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.charCodeAt(i) === 92 && i + 1 < text.length) {
      const next = text.charAt(i + 1);
      if (ESCAPABLE_CHARS.has(next)) {
        out += next;
        i += 2;
        continue;
      }
    }
    out += text.charAt(i);
    i += 1;
  }
  return out;
}

function nextLineEnd(src: string, from: number): number {
  const nl = src.indexOf("\n", from);
  const cr = src.indexOf("\r", from);
  if (nl === -1 && cr === -1) return src.length;
  if (nl === -1) return cr;
  if (cr === -1) return nl;
  return Math.min(nl, cr);
}

function findNextOnLine(
  src: string,
  from: number,
  delim: string,
  lineEnd: number,
  cached: number,
  honorEscapes: boolean
): { idx: number; cached: number } {
  if (cached === Infinity) return { idx: -1, cached };
  if (cached >= from) {
    return { idx: cached < lineEnd ? cached : -1, cached };
  }
  let searchFrom = from;
  while (searchFrom < lineEnd) {
    const found = src.indexOf(delim, searchFrom);
    if (found === -1) return { idx: -1, cached: Infinity };
    if (found >= lineEnd) return { idx: -1, cached: found };
    if (honorEscapes && isEscapedAt(src, found)) {
      searchFrom = found + 1;
      continue;
    }
    return { idx: found, cached: found };
  }
  return { idx: -1, cached: lineEnd };
}

function scanCodeSpan(
  src: string,
  start: number,
  cache: ScanCache
): { text: string; next: number } | null {
  const from = start + 1;
  const res = findNextOnLine(src, from, "`", cache.lineEnd, cache.nextTick, false);
  cache.nextTick = res.cached;
  if (res.idx === -1 || res.idx === from) return null;
  return { text: src.slice(from, res.idx), next: res.idx + 1 };
}

function scanEscapedDelim(
  src: string,
  start: number,
  delim: string,
  lineEnd: number,
  cached: number
): { text: string; next: number; cached: number } {
  const from = start + delim.length;
  const res = findNextOnLine(src, from, delim, lineEnd, cached, true);
  if (res.idx === -1 || res.idx === from) {
    return { text: "", next: -1, cached: res.cached };
  }
  return {
    text: unescapeInline(src.slice(from, res.idx)),
    next: res.idx + delim.length,
    cached: res.cached,
  };
}

function findBalancedCloseParen(src: string, from: number, lineEnd: number): number {
  let depth = 0;
  for (let p = from; p < lineEnd; p += 1) {
    const code = src.charCodeAt(p);
    if (code === 40) {
      depth += 1;
    } else if (code === 41) {
      if (depth === 0) return p;
      depth -= 1;
    }
  }
  return -1;
}

function scanMarkdownLink(
  src: string,
  start: number,
  cache: ScanCache,
  allowMailto: boolean
): { token: MarkdownToken; next: number } | null {
  if (cache.noCloseParenLine === cache.lineEnd) return null;
  const closeBracket = findNextOnLine(src, start + 1, "]", cache.lineEnd, cache.nextCloseBracket, true);
  cache.nextCloseBracket = closeBracket.cached;
  if (closeBracket.idx === -1 || closeBracket.idx === start + 1) return null;
  if (src.charCodeAt(closeBracket.idx + 1) !== 40) return null;

  const nestedOpen = findNextOnLine(src, start + 1, "[", cache.lineEnd, cache.nextOpenBracket, true);
  cache.nextOpenBracket = nestedOpen.cached;
  if (nestedOpen.idx !== -1 && nestedOpen.idx < closeBracket.idx) return null;

  const closeParen = findBalancedCloseParen(src, closeBracket.idx + 2, cache.lineEnd);
  if (closeParen === -1) {
    cache.noCloseParenLine = cache.lineEnd;
    return null;
  }

  const label = unescapeInline(src.slice(start + 1, closeBracket.idx));
  const rawHref = trimAsciiSpaces(src.slice(closeBracket.idx + 2, closeParen));
  const safeHref = safeMarkdownHref(rawHref, allowMailto);
  if (safeHref === null) {
    return {
      token: { type: "text", text: src.slice(start, closeParen + 1) },
      next: closeParen + 1,
    };
  }
  return { token: { type: "link", label, href: safeHref }, next: closeParen + 1 };
}

function trimTrailingUrlPunct(
  src: string,
  start: number,
  initialEnd: number,
  openParens: number,
  initialCloseParens: number
): number {
  let end = initialEnd;
  let closeParens = initialCloseParens;
  while (end > start) {
    const tail = src.charAt(end - 1);
    if (TRAILING_URL_PUNCT.has(tail)) {
      end -= 1;
      continue;
    }
    if (tail === ")" && closeParens > openParens) {
      closeParens -= 1;
      end -= 1;
      continue;
    }
    break;
  }
  return end;
}

function scanBareUrl(
  src: string,
  start: number,
  lineEnd: number
): { token: MarkdownToken; next: number } | null {
  const prefix = src.slice(start, start + 8).toLowerCase();
  if (!prefix.startsWith("https://") && !prefix.startsWith("http://")) return null;
  if (!isBareUrlBoundary(src, start)) return null;

  let end = start;
  let openParens = 0;
  let closeParens = 0;
  while (end < lineEnd && !isBareUrlStopCode(src.charCodeAt(end))) {
    const code = src.charCodeAt(end);
    if (code === 40) openParens += 1;
    else if (code === 41) closeParens += 1;
    end += 1;
  }

  const trimmedEnd = trimTrailingUrlPunct(src, start, end, openParens, closeParens);
  const raw = src.slice(start, trimmedEnd);
  const safeHref = safeHttpUrl(raw);
  if (safeHref === null) return null;
  return { token: { type: "link", label: raw, href: safeHref }, next: trimmedEnd };
}

function tryMatchStarEmphasis(
  src: string,
  i: number,
  cache: ScanCache
): { token: MarkdownToken; next: number } | null {
  if (src.charCodeAt(i + 1) === 42) {
    const bold = scanEscapedDelim(src, i, "**", cache.lineEnd, cache.nextDoubleStar);
    cache.nextDoubleStar = bold.cached;
    if (bold.next !== -1) return { token: { type: "bold", text: bold.text }, next: bold.next };
  }
  const italic = scanEscapedDelim(src, i, "*", cache.lineEnd, cache.nextStar);
  cache.nextStar = italic.cached;
  if (italic.next !== -1) return { token: { type: "italic", text: italic.text }, next: italic.next };
  return null;
}

function tryMatchEmphasis(
  src: string,
  i: number,
  ch: string,
  cache: ScanCache
): { token: MarkdownToken; next: number } | null {
  if (ch === "*") return tryMatchStarEmphasis(src, i, cache);
  if (ch === "~" && src.charCodeAt(i + 1) === 126) {
    const strike = scanEscapedDelim(src, i, "~~", cache.lineEnd, cache.nextDoubleTilde);
    cache.nextDoubleTilde = strike.cached;
    if (strike.next !== -1) {
      return { token: { type: "strike", text: strike.text }, next: strike.next };
    }
  }
  return null;
}

function tryMatchFormatted(
  src: string,
  i: number,
  ch: string,
  cache: ScanCache,
  autoLink: boolean,
  allowMailto: boolean
): { token: MarkdownToken; next: number } | null {
  if (ch === "`") {
    const m = scanCodeSpan(src, i, cache);
    return m ? { token: { type: "code", text: m.text }, next: m.next } : null;
  }
  if (ch === "*" || ch === "~") return tryMatchEmphasis(src, i, ch, cache);
  if (ch === "[") return scanMarkdownLink(src, i, cache, allowMailto);
  if (autoLink && (ch === "h" || ch === "H")) return scanBareUrl(src, i, cache.lineEnd);
  return null;
}

function tryConsumeBreakOrEscape(
  src: string,
  i: number,
  ch: string,
  lineEnd: number,
  out: MarkdownToken[]
): number {
  if (ch === "\r") {
    out.push({ type: "break" });
    return src.charCodeAt(i + 1) === 10 ? i + 2 : i + 1;
  }
  if (ch === "\n") {
    out.push({ type: "break" });
    return i + 1;
  }
  if (ch === "\\" && i + 1 < lineEnd && ESCAPABLE_CHARS.has(src.charAt(i + 1))) {
    pushText(out, src.charAt(i + 1));
    return i + 2;
  }
  return -1;
}

function normalizeMaxLength(maxLength: number | undefined): number {
  if (typeof maxLength === "number" && Number.isFinite(maxLength)) {
    return Math.max(0, Math.floor(maxLength));
  }
  return DEFAULT_SAFE_MARKDOWN_MAX_LENGTH;
}

/**
 * Tokenizes inline Markdown into flat, safe tokens in strict linear O(N) time.
 *
 * Guarantees zero catastrophic backtracking (ReDoS-free) and validates every link
 * target through `safeHttpUrl` (plus optional strict `allowMailto`). Raw HTML and
 * disallowed URL schemes degrade safely to literal text.
 */
export function parseSafeMarkdown(
  input: string,
  options?: ParseSafeMarkdownOptions
): MarkdownToken[] {
  if (typeof input !== "string" || input.length === 0) return [];
  const cap = normalizeMaxLength(options?.maxLength);
  if (cap === 0) return [];

  const src = input.length > cap ? input.slice(0, cap) : input;
  const autoLink = options?.autoLink !== false;
  const allowMailto = options?.allowMailto === true;
  const out: MarkdownToken[] = [];
  const cache: ScanCache = {
    lineEnd: nextLineEnd(src, 0),
    nextTick: -1,
    nextDoubleStar: -1,
    nextStar: -1,
    nextDoubleTilde: -1,
    nextCloseBracket: -1,
    nextOpenBracket: -1,
    noCloseParenLine: -1,
  };

  let i = 0;
  while (i < src.length) {
    if (i > cache.lineEnd) cache.lineEnd = nextLineEnd(src, i);
    const ch = src.charAt(i);

    const specialNext = tryConsumeBreakOrEscape(src, i, ch, cache.lineEnd, out);
    if (specialNext !== -1) {
      i = specialNext;
      continue;
    }

    const matched = tryMatchFormatted(src, i, ch, cache, autoLink, allowMailto);
    if (matched) {
      if (matched.token.type === "text") pushText(out, matched.token.text);
      else out.push(matched.token);
      i = matched.next;
      continue;
    }

    pushText(out, ch);
    i += 1;
  }
  return out;
}

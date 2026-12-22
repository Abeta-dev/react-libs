/**
 * @file template-variables.ts — Code-span-aware `{{var | fallback}}` template engine,
 * WCAG 2.1.2 Tab/Escape pill-navigation helpers, and `/slash` / `@mention` trigger scanners.
 *
 * Pure RSC/Node-safe utilities with zero external dependencies, prototype-pollution guards,
 * bounded output expansion against billion-laughs DoS, and strict linear O(N) scanning.
 */

/** Default maximum UTF-16 input length scanned by template helpers (64 KiB). */
export const DEFAULT_TEMPLATE_MAX_LENGTH = 65_536;

/** Default maximum UTF-16 output length emitted by `interpolateTemplate` (256 KiB). */
export const DEFAULT_TEMPLATE_MAX_OUTPUT_LENGTH = 262_144;

const MAX_VAR_TOKEN_SPAN = 256;
const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/;
const DEFAULT_TRIGGERS: readonly string[] = ["/", "@"];
const DEFAULT_MAX_TRIGGER_QUERY = 32;
const FORBIDDEN_TEMPLATE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Supported primitive value types accepted by `interpolateTemplate`. */
export type TemplateVariableValue = string | number | boolean | null | undefined;

/** Read-only map of template variable keys to values. */
export type TemplateVariableMap = Readonly<Record<string, TemplateVariableValue>>;

export interface TemplateVariableToken {
  /** Variable identifier inside `{{key}}` or `{{key | fallback}}`. */
  key: string;
  /** Optional inline fallback value specified after `|` (omitted when absent). */
  fallback?: string | undefined;
  /** Original raw slice including `{{` and `}}`. */
  raw: string;
  /** Inclusive UTF-16 start offset in the scanned template. */
  start: number;
  /** Exclusive UTF-16 end offset in the scanned template. */
  end: number;
}

export interface ExtractTemplateVariablesOptions {
  /** Maximum UTF-16 code units scanned (default: `65_536`). */
  maxLength?: number | undefined;
}

export type TemplateSegment =
  | { type: "text"; text: string }
  | { type: "resolved"; key: string; value: string; usedFallback: boolean }
  | { type: "missing"; key: string; raw: string; placeholder: string };

export interface MissingTemplateVariable {
  /** Missing variable key. */
  key: string;
  /** Original raw `{{...}}` token. */
  raw: string;
  /** Rendered placeholder text placed into `output`. */
  placeholder: string;
  /** Inclusive UTF-16 start index of `placeholder` in `output`. */
  start: number;
  /** Exclusive UTF-16 end index of `placeholder` in `output`. */
  end: number;
  /** True when the template provided a `| fallback` that was blocked by `protectedKeys` or forbidden keys. */
  fallbackBlocked: boolean;
}

export interface InterpolateTemplateOptions {
  /**
   * Keys whose values MUST come directly from `values` and never fall back to an inline
   * `{{key | fallback}}` literal (e.g. pricing, legal, or compliance fields).
   */
  protectedKeys?: ReadonlySet<string> | readonly string[] | undefined;
  /**
   * Custom placeholder formatter for missing variables.
   * Defaults to keeping the original raw token (`token.raw`).
   */
  formatMissing?: ((key: string, token: TemplateVariableToken) => string) | undefined;
  /** Optional value transform applied to resolved values (e.g. `escapeTemplateMarkdownValue`). */
  transformValue?: ((value: string, key: string) => string) | undefined;
  /** Maximum UTF-16 code units scanned (default: `65_536`). */
  maxLength?: number | undefined;
  /** Maximum UTF-16 code units emitted in `output` to prevent expansion DoS (default: `max(262_144, maxLength * 4)`). */
  maxOutputLength?: number | undefined;
}

export interface InterpolateTemplateResult {
  /** Rendered template string. */
  output: string;
  /** All unresolved variable occurrences with their ranges in `output`. */
  missing: MissingTemplateVariable[];
  /** Deduplicated unresolved keys in order of first appearance. */
  missingKeys: string[];
  /** Ordered sequence of text, resolved, and missing segments. */
  segments: TemplateSegment[];
}

export interface TextRange {
  /** Inclusive UTF-16 start offset. */
  start: number;
  /** Exclusive UTF-16 end offset. */
  end: number;
}

export interface ResolvePillNavOptions {
  /** Whether the Shift modifier key was held (for `Shift+Tab`). Default: `false`. */
  shiftKey?: boolean | undefined;
  /** When `true`, pill Tab interception is temporarily dismissed so focus exits cleanly. */
  dismissed?: boolean | undefined;
}

export type PillNavAction<T extends TextRange = TextRange> =
  | { action: "select"; range: T }
  | { action: "escape"; caret: number }
  | { action: "pass" };

export interface FindTriggerAtCaretOptions {
  /** Single-character trigger prefixes to match. Default: `["/", "@"]`. */
  triggers?: readonly string[] | undefined;
  /** Maximum query length after the trigger character. Default: `32`. */
  maxQueryLength?: number | undefined;
  /** Require trigger at index 0 or immediately after whitespace. Default: `true`. */
  requireLeadingBoundary?: boolean | undefined;
  /** Ignore triggers located inside inline backticks or fenced code blocks. Default: `true`. */
  ignoreCodeSpans?: boolean | undefined;
  /** Maximum UTF-16 prefix length scanned for code-span awareness (default: `65_536`). */
  maxLength?: number | undefined;
}

export interface TriggerMatch {
  /** Matched trigger character (e.g. `"/"` or `"@"`). */
  trigger: string;
  /** Text typed after the trigger up to the caret. */
  query: string;
  /** Inclusive UTF-16 start index of the trigger character. */
  start: number;
  /** Exclusive UTF-16 end index (clamped caret offset). */
  end: number;
}

interface LineBacktickIndex {
  lineEnd: number;
  runs: Map<number, number[]>;
  cursors: Map<number, number>;
}

/** Escapes Markdown control characters in interpolated variable values. */
export function escapeTemplateMarkdownValue(value: string): string {
  return value.replace(/[\\_*~[\]`]/g, "\\$&");
}

function normalizeCap(maxLength: number | undefined, fallback = DEFAULT_TEMPLATE_MAX_LENGTH): number {
  if (typeof maxLength === "number" && Number.isFinite(maxLength)) {
    return Math.max(0, Math.floor(maxLength));
  }
  return fallback;
}

function isForbiddenTemplateKey(key: string): boolean {
  if (FORBIDDEN_TEMPLATE_KEYS.has(key)) return true;
  if (!key.includes(".")) return false;
  return key.split(".").some((segment) => FORBIDDEN_TEMPLATE_KEYS.has(segment));
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
}

function isAtFenceIndent(src: string, idx: number): boolean {
  let indentChars = 0;
  let pos = idx - 1;
  while (pos >= 0) {
    const code = src.charCodeAt(pos);
    if (code === 10) return true;
    if (code !== 32 && code !== 9) return false;
    indentChars += 1;
    if (indentChars > 3) return false;
    pos -= 1;
  }
  return true;
}

function countFenceOpeningTicks(src: string, idx: number): number {
  if (!isAtFenceIndent(src, idx)) return 0;
  let ticks = 0;
  while (idx + ticks < src.length && src.charCodeAt(idx + ticks) === 96) {
    ticks += 1;
  }
  if (ticks < 3) return 0;
  const nl = src.indexOf("\n", idx + ticks);
  if (nl === -1) return 0;
  const infoString = src.slice(idx + ticks, nl);
  return infoString.includes("`") ? 0 : ticks;
}

function isClosingFenceLine(src: string, lineStart: number, lineEnd: number, minTicks: number): boolean {
  let cursor = lineStart;
  while (cursor < lineEnd && cursor - lineStart < 3 && src.charCodeAt(cursor) === 32) {
    cursor += 1;
  }
  let ticks = 0;
  while (cursor + ticks < lineEnd && src.charCodeAt(cursor + ticks) === 96) {
    ticks += 1;
  }
  if (ticks < minTicks) return false;
  for (let p = cursor + ticks; p < lineEnd; p += 1) {
    const c = src.charCodeAt(p);
    if (c !== 32 && c !== 9 && c !== 13) return false;
  }
  return true;
}

function findFenceEnd(src: string, start: number, minTicks: number): number {
  let pos = src.indexOf("\n", start + minTicks);
  if (pos === -1) return src.length;
  while (pos < src.length) {
    const lineStart = pos + 1;
    const nextNl = src.indexOf("\n", lineStart);
    const lineEnd = nextNl === -1 ? src.length : nextNl;
    if (isClosingFenceLine(src, lineStart, lineEnd, minTicks)) {
      return nextNl === -1 ? src.length : nextNl + 1;
    }
    if (nextNl === -1) return src.length;
    pos = nextNl;
  }
  return src.length;
}

function buildLineBacktickIndex(src: string, lineStart: number, lineEnd: number): LineBacktickIndex {
  const runs = new Map<number, number[]>();
  let p = lineStart;
  while (p < lineEnd) {
    if (src.charCodeAt(p) !== 96) {
      p += 1;
      continue;
    }
    const runStart = p;
    while (p < lineEnd && src.charCodeAt(p) === 96) p += 1;
    const len = p - runStart;
    const list = runs.get(len);
    if (list) list.push(runStart);
    else runs.set(len, [runStart]);
  }
  return { lineEnd, runs, cursors: new Map() };
}

function findInlineCodeEnd(
  src: string,
  start: number,
  indexHolder: { current: LineBacktickIndex | null }
): { end: number; ticks: number } {
  let ticks = 0;
  while (start + ticks < src.length && src.charCodeAt(start + ticks) === 96) {
    ticks += 1;
  }
  const nl = src.indexOf("\n", start + ticks);
  const lineEnd = nl === -1 ? src.length : nl;

  if (indexHolder.current?.lineEnd !== lineEnd) {
    indexHolder.current = buildLineBacktickIndex(src, start, lineEnd);
  }
  const idx = indexHolder.current;
  const positions = idx.runs.get(ticks);
  if (!positions) return { end: -1, ticks };

  let cursor = idx.cursors.get(ticks) ?? 0;
  const afterOpen = start + ticks;
  while (cursor < positions.length) {
    const candidate = positions.at(cursor);
    if (candidate === undefined) break;
    if (candidate >= afterOpen) {
      idx.cursors.set(ticks, cursor + 1);
      return { end: candidate + ticks, ticks };
    }
    cursor += 1;
  }
  idx.cursors.set(ticks, cursor);
  return { end: -1, ticks };
}

function findBoundedCloseBraces(src: string, start: number): number {
  const limit = Math.min(src.length - 1, start + MAX_VAR_TOKEN_SPAN);
  for (let p = start + 2; p < limit; p += 1) {
    const code = src.charCodeAt(p);
    if (code === 10 || code === 13 || code === 123) return -1;
    if (code === 125) {
      return src.charCodeAt(p + 1) === 125 ? p : -1;
    }
  }
  return -1;
}

function parseVariableToken(src: string, start: number): TemplateVariableToken | null {
  if (src.charCodeAt(start) !== 123 || src.charCodeAt(start + 1) !== 123) return null;
  const close = findBoundedCloseBraces(src, start);
  if (close === -1) return null;

  const inner = src.slice(start + 2, close);
  const pipeIdx = inner.indexOf("|");
  const rawName = (pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)).trim();
  if (!VAR_NAME_RE.test(rawName)) return null;

  const end = close + 2;
  const raw = src.slice(start, end);
  if (pipeIdx === -1) {
    return { key: rawName, raw, start, end };
  }

  const rawFb = inner.slice(pipeIdx + 1).trim();
  const isQuoted =
    rawFb.length >= 2 &&
    ((rawFb.startsWith("'") && rawFb.endsWith("'")) ||
      (rawFb.startsWith('"') && rawFb.endsWith('"')));
  const fallback = isQuoted ? rawFb.slice(1, -1) : rawFb;
  if (fallback.length === 0) {
    return { key: rawName, raw, start, end };
  }
  return { key: rawName, fallback, raw, start, end };
}

function advanceCodeSpanAt(
  src: string,
  i: number,
  tickIdx: { current: LineBacktickIndex | null }
): { next: number; isCode: boolean } {
  const fenceTicks = countFenceOpeningTicks(src, i);
  if (fenceTicks >= 3) {
    return { next: findFenceEnd(src, i, fenceTicks), isCode: true };
  }
  const inline = findInlineCodeEnd(src, i, tickIdx);
  if (inline.end !== -1) {
    return { next: inline.end, isCode: true };
  }
  return { next: i + inline.ticks, isCode: false };
}

function skipCodeIfPresent(
  src: string,
  i: number,
  tickIdx: { current: LineBacktickIndex | null }
): number {
  if (src.charCodeAt(i) !== 96) return -1;
  return advanceCodeSpanAt(src, i, tickIdx).next;
}

/**
 * Extracts all `{{var}}` and `{{var | fallback}}` tokens outside fenced code blocks
 * and inline backtick code spans in strict linear O(N) time.
 */
export function extractTemplateVariables(
  template: string,
  options?: ExtractTemplateVariablesOptions
): TemplateVariableToken[] {
  if (typeof template !== "string" || template.length === 0) return [];
  const cap = normalizeCap(options?.maxLength);
  if (cap === 0) return [];

  const src = template.length > cap ? template.slice(0, cap) : template;
  const tokens: TemplateVariableToken[] = [];
  const tickIdx: { current: LineBacktickIndex | null } = { current: null };

  let i = 0;
  while (i < src.length) {
    const codeEnd = skipCodeIfPresent(src, i, tickIdx);
    if (codeEnd !== -1) {
      i = codeEnd;
      continue;
    }
    if (src.charCodeAt(i) === 123 && src.charCodeAt(i + 1) === 123) {
      const tok = parseVariableToken(src, i);
      if (tok) {
        tokens.push(tok);
        i = tok.end;
        continue;
      }
    }
    i += 1;
  }
  return tokens;
}

function readOwnValue(values: TemplateVariableMap | null | undefined, key: string): string | null {
  if (!values || typeof values !== "object" || isForbiddenTemplateKey(key)) return null;
  if (!Object.hasOwn(values, key)) return null;
  const desc = Object.getOwnPropertyDescriptor(values, key);
  if (!desc || desc.get !== undefined) return null;
  const val = desc.value;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? String(val) : null;
  }
  if (typeof val === "boolean") {
    return String(val);
  }
  return null;
}

function pushSegmentText(segments: TemplateSegment[], text: string): void {
  if (!text) return;
  const prev = segments.at(-1);
  if (prev?.type === "text") {
    prev.text += text;
  } else {
    segments.push({ type: "text", text });
  }
}

function toProtectedSet(
  keys: ReadonlySet<string> | readonly string[] | undefined
): ReadonlySet<string> | null {
  if (!keys) return null;
  return keys instanceof Set ? keys : new Set(keys);
}

interface InterpolationAccumulator {
  output: string;
  maxOutputLength: number;
  segments: TemplateSegment[];
  missing: MissingTemplateVariable[];
  missingKeySet: Set<string>;
  missingKeys: string[];
}

function clipToOutputBudget(acc: InterpolationAccumulator, chunk: string): string {
  const remaining = acc.maxOutputLength - acc.output.length;
  if (remaining <= 0) return "";
  return chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
}

function applyVariableToken(
  acc: InterpolationAccumulator,
  tok: TemplateVariableToken,
  values: TemplateVariableMap,
  protectedSet: ReadonlySet<string> | null,
  options?: InterpolateTemplateOptions
): void {
  const direct = readOwnValue(values, tok.key);
  const isProtected = (protectedSet?.has(tok.key) ?? false) || isForbiddenTemplateKey(tok.key);

  if (direct !== null) {
    const rawResolved = options?.transformValue ? options.transformValue(direct, tok.key) : direct;
    const resolved = clipToOutputBudget(acc, rawResolved);
    acc.output += resolved;
    if (resolved.length > 0) {
      acc.segments.push({ type: "resolved", key: tok.key, value: resolved, usedFallback: false });
    }
    return;
  }
  if (tok.fallback !== undefined && !isProtected) {
    const rawResolved = options?.transformValue
      ? options.transformValue(tok.fallback, tok.key)
      : tok.fallback;
    const resolved = clipToOutputBudget(acc, rawResolved);
    acc.output += resolved;
    if (resolved.length > 0) {
      acc.segments.push({ type: "resolved", key: tok.key, value: resolved, usedFallback: true });
    }
    return;
  }

  const rawPlaceholder = options?.formatMissing ? options.formatMissing(tok.key, tok) : tok.raw;
  const placeholder = clipToOutputBudget(acc, rawPlaceholder);
  const start = acc.output.length;
  acc.output += placeholder;
  const end = acc.output.length;
  acc.missing.push({
    key: tok.key,
    raw: tok.raw,
    placeholder,
    start,
    end,
    fallbackBlocked: tok.fallback !== undefined && isProtected,
  });
  if (!acc.missingKeySet.has(tok.key)) {
    acc.missingKeySet.add(tok.key);
    acc.missingKeys.push(tok.key);
  }
  if (placeholder.length > 0 || rawPlaceholder.length === 0) {
    acc.segments.push({ type: "missing", key: tok.key, raw: tok.raw, placeholder });
  }
}

/**
 * Interpolates `{{var}}` and `{{var | fallback}}` placeholders outside code spans/fences,
 * enforcing prototype-pollution blocks, `protectedKeys` (disallowing fallback substitution),
 * bounded output expansion (`maxOutputLength`), and reporting every unresolved variable
 * along with its exact output range.
 */
export function interpolateTemplate(
  template: string,
  values: TemplateVariableMap,
  options?: InterpolateTemplateOptions
): InterpolateTemplateResult {
  if (typeof template !== "string" || template.length === 0) {
    return { output: "", missing: [], missingKeys: [], segments: [] };
  }
  const cap = normalizeCap(options?.maxLength);
  if (cap === 0) {
    return { output: "", missing: [], missingKeys: [], segments: [] };
  }

  const defaultOutCap = Math.max(DEFAULT_TEMPLATE_MAX_OUTPUT_LENGTH, cap * 4);
  const maxOutputLength = normalizeCap(options?.maxOutputLength, defaultOutCap);
  if (maxOutputLength === 0) {
    return { output: "", missing: [], missingKeys: [], segments: [] };
  }

  const src = template.length > cap ? template.slice(0, cap) : template;
  const tokens = extractTemplateVariables(src, { maxLength: cap });
  const protectedSet = toProtectedSet(options?.protectedKeys);
  const acc: InterpolationAccumulator = {
    output: "",
    maxOutputLength,
    segments: [],
    missing: [],
    missingKeySet: new Set<string>(),
    missingKeys: [],
  };

  let cursor = 0;
  for (const tok of tokens) {
    if (acc.output.length >= acc.maxOutputLength) break;
    if (tok.start > cursor) {
      const literal = clipToOutputBudget(acc, src.slice(cursor, tok.start));
      acc.output += literal;
      pushSegmentText(acc.segments, literal);
    }
    if (acc.output.length >= acc.maxOutputLength) break;
    applyVariableToken(acc, tok, values, protectedSet, options);
    cursor = tok.end;
  }

  if (cursor < src.length && acc.output.length < acc.maxOutputLength) {
    const tail = clipToOutputBudget(acc, src.slice(cursor));
    acc.output += tail;
    pushSegmentText(acc.segments, tail);
  }

  return {
    output: acc.output,
    missing: acc.missing,
    missingKeys: acc.missingKeys,
    segments: acc.segments,
  };
}

/**
 * Finds the next placeholder pill strictly at or after the selection end without wrapping,
 * allowing browser `Tab` focus to exit cleanly at the last pill boundary (WCAG 2.1.2).
 */
export function findNextPillRange<T extends TextRange>(
  pills: readonly T[],
  selectionStart: number,
  selectionEnd = selectionStart
): T | null {
  if (pills.length === 0 || !Number.isFinite(selectionStart) || !Number.isFinite(selectionEnd)) {
    return null;
  }
  const hi = Math.max(selectionStart, selectionEnd);
  let best: T | null = null;
  for (const pill of pills) {
    if (pill.start >= hi && (best === null || pill.start < best.start)) {
      best = pill;
    }
  }
  return best;
}

/**
 * Finds the previous placeholder pill strictly at or before the selection start without
 * wrapping, allowing `Shift+Tab` focus to exit cleanly at the first pill boundary (WCAG 2.1.2).
 */
export function findPreviousPillRange<T extends TextRange>(
  pills: readonly T[],
  selectionStart: number,
  selectionEnd = selectionStart
): T | null {
  if (pills.length === 0 || !Number.isFinite(selectionStart) || !Number.isFinite(selectionEnd)) {
    return null;
  }
  const lo = Math.min(selectionStart, selectionEnd);
  let best: T | null = null;
  for (const pill of pills) {
    if (pill.end <= lo && (best === null || pill.end > best.end)) {
      best = pill;
    }
  }
  return best;
}

/**
 * Pure WCAG 2.1.2 keyboard-navigation reducer for inline placeholder pills.
 *
 * - `Escape`: returns `{ action: "escape", caret }` so callers can collapse selection and release
 *   Tab interception without trapping keyboard focus.
 * - `Tab` / `Shift+Tab`: selects the next/previous pill when available and not dismissed;
 *   returns `{ action: "pass" }` at boundaries so browser focus exits the input normally.
 */
export function resolvePillNavigationKey<T extends TextRange>(
  key: string,
  pills: readonly T[],
  selectionStart: number,
  selectionEnd = selectionStart,
  options?: ResolvePillNavOptions
): PillNavAction<T> {
  if (!Number.isFinite(selectionStart) || !Number.isFinite(selectionEnd)) {
    return { action: "pass" };
  }
  const hi = Math.max(selectionStart, selectionEnd);
  if (key === "Escape") {
    return { action: "escape", caret: hi };
  }
  if (key !== "Tab" || options?.dismissed) {
    return { action: "pass" };
  }
  const target = options?.shiftKey
    ? findPreviousPillRange(pills, selectionStart, selectionEnd)
    : findNextPillRange(pills, selectionStart, selectionEnd);
  return target ? { action: "select", range: target } : { action: "pass" };
}

function isInsideCodeAtOffset(src: string, targetOffset: number, maxScanLength: number): boolean {
  const windowStart = targetOffset > maxScanLength ? targetOffset - maxScanLength : 0;
  const view = windowStart > 0 ? src.slice(windowStart, targetOffset + 1) : src;
  const relTarget = targetOffset - windowStart;
  const tickIdx: { current: LineBacktickIndex | null } = { current: null };
  let i = 0;
  while (i < view.length && i <= relTarget) {
    if (view.charCodeAt(i) !== 96) {
      i += 1;
      continue;
    }
    const span = advanceCodeSpanAt(view, i, tickIdx);
    if (span.isCode && relTarget >= i && relTarget < span.next) {
      return true;
    }
    i = span.next;
  }
  return false;
}

function isAllowedTriggerQueryChar(trigger: string, code: number): boolean {
  const isAlnum =
    (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  if (isAlnum || code === 95 || code === 45) return true; // A-Z a-z 0-9 _ -
  return trigger !== "/" && code === 46; // '.' allowed for @mentions / custom triggers
}

function hasValidTriggerQuery(
  text: string,
  trigger: string,
  queryStart: number,
  queryEnd: number
): boolean {
  for (let q = queryStart; q < queryEnd; q += 1) {
    if (!isAllowedTriggerQueryChar(trigger, text.charCodeAt(q))) return false;
  }
  return true;
}

function buildTriggerMatch(
  text: string,
  pos: number,
  safeCaret: number,
  trigger: string,
  requireBoundary: boolean,
  ignoreCodeSpans: boolean,
  maxScanLength: number
): TriggerMatch | null {
  if (requireBoundary && pos > 0 && !isWhitespaceCode(text.charCodeAt(pos - 1))) {
    return null;
  }
  if (!hasValidTriggerQuery(text, trigger, pos + 1, safeCaret)) {
    return null;
  }
  if (ignoreCodeSpans && isInsideCodeAtOffset(text, pos, maxScanLength)) {
    return null;
  }
  return {
    trigger,
    query: text.slice(pos + 1, safeCaret),
    start: pos,
    end: safeCaret,
  };
}

/**
 * Scans backward from `caret` for an active `/slash` or `@mention` autocomplete trigger
 * at the start of text or after whitespace, ignoring URLs, emails, and code spans.
 */
export function findTriggerAtCaret(
  text: string,
  caret: number,
  options?: FindTriggerAtCaretOptions
): TriggerMatch | null {
  if (typeof text !== "string" || !Number.isFinite(caret)) return null;
  const safeCaret = Math.max(0, Math.min(Math.floor(caret), text.length));
  if (safeCaret === 0) return null;

  const triggerSet = new Set((options?.triggers ?? DEFAULT_TRIGGERS).filter((t) => t.length === 1));
  if (triggerSet.size === 0) return null;

  const maxLen =
    typeof options?.maxQueryLength === "number" && Number.isFinite(options.maxQueryLength)
      ? Math.max(0, Math.floor(options.maxQueryLength))
      : DEFAULT_MAX_TRIGGER_QUERY;
  const requireBoundary = options?.requireLeadingBoundary !== false;
  const ignoreCodeSpans = options?.ignoreCodeSpans !== false;
  const maxScanLength = normalizeCap(options?.maxLength);

  const lowerBound = Math.max(0, safeCaret - maxLen - 1);
  for (let pos = safeCaret - 1; pos >= lowerBound; pos -= 1) {
    if (isWhitespaceCode(text.charCodeAt(pos))) return null;
    const ch = text.charAt(pos);
    if (triggerSet.has(ch)) {
      return buildTriggerMatch(
        text,
        pos,
        safeCaret,
        ch,
        requireBoundary,
        ignoreCodeSpans,
        maxScanLength
      );
    }
  }
  return null;
}

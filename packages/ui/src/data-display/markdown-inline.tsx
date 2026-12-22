"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { safeHttpUrl } from "../lib/url";

export type MarkdownInlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "strike"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; label: string; href: string }
  | { type: "break" };

export interface ParseMarkdownInlineOptions {
  /** Automatically link bare `http://` and `https://` URLs. Default: `true`. */
  autoLink?: boolean | undefined;
  /** Maximum characters parsed before truncating to protect memory/CPU. Default: `16000`. */
  maxLength?: number | undefined;
}

export interface MarkdownInlineProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Raw inline Markdown string to parse and render safely without `dangerouslySetInnerHTML`. */
  content: string;
  /** Automatically link bare `http://` and `https://` URLs. Default: `true`. */
  autoLink?: boolean | undefined;
  /** Maximum characters parsed before truncating. Default: `16000`. */
  maxLength?: number | undefined;
  /** Additional classes applied to rendered external `<a>` links. */
  linkClassName?: string | undefined;
  /** Additional classes applied to rendered inline `<code>` elements. */
  codeClassName?: string | undefined;
  /** Optional `rel` attribute for external links. Default: `"noopener noreferrer"`. */
  linkRel?: string | undefined;
  /** Optional `target` attribute for external links. Default: `"_blank"`. */
  linkTarget?: React.HTMLAttributeAnchorTarget | undefined;
}

const DEFAULT_MAX_INPUT_CHARS = 16_000;
const MAX_URL_SCAN_CHARS = 2_048;
const ESCAPABLE_CHARS = new Set(["\\", "*", "_", "~", "`", "[", "]"]);
const TRAILING_URL_PUNCTUATION = new Set([".", ",", "!", "?", ";", ":", "]", "}", ">", "'", '"']);

interface ScanCache {
  lineEnd: number;
  positions: Map<string, number>;
  noCloseParenLine: number;
  parenStepsRemaining: number;
}

function isWhitespaceChar(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\f" || ch === "\v";
}

function isWordChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function pushText(out: MarkdownInlineToken[], text: string): void {
  if (!text) return;
  const prev = out.at(-1);
  if (prev && prev.type === "text") {
    prev.text += text;
  } else {
    out.push({ type: "text", text });
  }
}

function nextLineEnd(src: string, from: number): number {
  const nl = src.indexOf("\n", from);
  return nl === -1 ? src.length : nl;
}

function isEscapedAt(src: string, idx: number): boolean {
  let backslashes = 0;
  let cursor = idx - 1;
  while (cursor >= 0 && src.charAt(cursor) === "\\") {
    backslashes += 1;
    cursor -= 1;
  }
  return backslashes % 2 === 1;
}

function findNextOnLine(
  src: string,
  from: number,
  delim: string,
  cache: ScanCache,
  allowEscapes = true
): number {
  const cacheKey = allowEscapes ? delim : `raw:${delim}`;
  const cached = cache.positions.get(cacheKey) ?? -1;
  if (cached === Infinity) return -1;
  if (cached >= from) {
    return cached < cache.lineEnd ? cached : -1;
  }

  let searchFrom = from;
  while (searchFrom < cache.lineEnd) {
    const found = src.indexOf(delim, searchFrom);
    if (found === -1) {
      cache.positions.set(cacheKey, Infinity);
      return -1;
    }
    if (found >= cache.lineEnd) {
      cache.positions.set(cacheKey, found);
      return -1;
    }
    if (allowEscapes && isEscapedAt(src, found)) {
      searchFrom = found + 1;
      continue;
    }
    cache.positions.set(cacheKey, found);
    return found;
  }
  cache.positions.set(cacheKey, cache.lineEnd);
  return -1;
}

function scanDelimited(
  src: string,
  start: number,
  delim: string,
  cache: ScanCache,
  requireBoundary = false,
  allowEscapes = true
): { text: string; next: number } | null {
  if (requireBoundary && start > 0 && isWordChar(src.charAt(start - 1))) {
    return null;
  }
  const from = start + delim.length;
  const idx = findNextOnLine(src, from, delim, cache, allowEscapes);
  if (idx === -1 || idx === from) return null;
  const afterClose = idx + delim.length;
  if (requireBoundary && afterClose < cache.lineEnd && isWordChar(src.charAt(afterClose))) {
    return null;
  }
  return { text: src.slice(from, idx), next: afterClose };
}

function findBalancedCloseParen(src: string, from: number, cache: ScanCache): number {
  const limit = Math.min(cache.lineEnd, from + MAX_URL_SCAN_CHARS);
  let depth = 0;
  for (let p = from; p < limit; p += 1) {
    if (cache.parenStepsRemaining <= 0) return -1;
    cache.parenStepsRemaining -= 1;
    const c = src.charAt(p);
    if (isWhitespaceChar(c)) return -1;
    if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      if (depth === 0) return p;
      depth -= 1;
    }
  }
  return -1;
}

function scanMarkdownLink(
  src: string,
  start: number,
  cache: ScanCache
): { token: MarkdownInlineToken; next: number } | null {
  if (cache.noCloseParenLine === cache.lineEnd) return null;
  const closeBracket = findNextOnLine(src, start + 1, "]", cache);
  if (closeBracket === -1 || closeBracket === start + 1) return null;
  if (src.charAt(closeBracket + 1) !== "(") return null;

  // Reject nested unescaped `[` inside the label so `[note] [docs](url)` never swallows prose
  const nestedOpen = findNextOnLine(src, start + 1, "[", cache);
  if (nestedOpen !== -1 && nestedOpen < closeBracket) return null;

  const urlStart = closeBracket + 2;
  const nextClose = src.indexOf(")", urlStart);
  if (nextClose === -1 || nextClose >= cache.lineEnd) {
    cache.noCloseParenLine = cache.lineEnd;
    return null;
  }

  const closeParen = findBalancedCloseParen(src, urlStart, cache);
  if (closeParen === -1) return null;

  const label = src.slice(start + 1, closeBracket);
  const rawHref = src.slice(urlStart, closeParen).trim();
  const safeHref = safeHttpUrl(rawHref);
  const token: MarkdownInlineToken = safeHref
    ? { type: "link", label, href: safeHref }
    : { type: "text", text: label };
  return { token, next: closeParen + 1 };
}

function trimBareUrlEnd(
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
    if (TRAILING_URL_PUNCTUATION.has(tail)) {
      end -= 1;
    } else if (tail === ")" && closeParens > openParens) {
      closeParens -= 1;
      end -= 1;
    } else {
      break;
    }
  }
  return end;
}

function scanBareUrl(
  src: string,
  start: number,
  lineEnd: number
): { token: MarkdownInlineToken; next: number } | null {
  const prev = start > 0 ? src.charAt(start - 1) : "";
  if (prev && !isWhitespaceChar(prev) && prev !== "(" && prev !== "[") return null;
  const head = src.slice(start, start + 8).toLowerCase();
  if (!head.startsWith("https://") && !head.startsWith("http://")) return null;

  let end = start;
  let openParens = 0;
  let closeParens = 0;
  while (end < lineEnd && !isWhitespaceChar(src.charAt(end))) {
    const c = src.charAt(end);
    if (c === "(") openParens += 1;
    else if (c === ")") closeParens += 1;
    end += 1;
  }
  const trimmedEnd = trimBareUrlEnd(src, start, end, openParens, closeParens);
  const raw = src.slice(start, trimmedEnd);
  const safeHref = safeHttpUrl(raw);
  if (!safeHref) return null;
  return { token: { type: "link", label: raw, href: safeHref }, next: trimmedEnd };
}

interface DelimiterSpec {
  delim: string;
  type: "code" | "bold" | "strike" | "italic";
  requireBoundary: boolean;
  allowEscapes: boolean;
}

const DELIMITER_SPECS: ReadonlyArray<DelimiterSpec> = [
  { delim: "`", type: "code", requireBoundary: false, allowEscapes: false },
  { delim: "**", type: "bold", requireBoundary: false, allowEscapes: true },
  { delim: "__", type: "bold", requireBoundary: true, allowEscapes: true },
  { delim: "~~", type: "strike", requireBoundary: false, allowEscapes: true },
  { delim: "*", type: "italic", requireBoundary: false, allowEscapes: true },
  { delim: "_", type: "italic", requireBoundary: true, allowEscapes: true },
];

function scanFormattedSpan(
  src: string,
  i: number,
  cache: ScanCache
): { token: MarkdownInlineToken; next: number } | null {
  for (const spec of DELIMITER_SPECS) {
    if (!src.startsWith(spec.delim, i)) continue;
    const match = scanDelimited(src, i, spec.delim, cache, spec.requireBoundary, spec.allowEscapes);
    if (match) {
      return { token: { type: spec.type, text: match.text }, next: match.next };
    }
  }
  return null;
}

function scanInlineToken(
  src: string,
  i: number,
  cache: ScanCache,
  autoLink: boolean
): { token: MarkdownInlineToken; next: number } | null {
  const formatted = scanFormattedSpan(src, i, cache);
  if (formatted) return formatted;

  const ch = src.charAt(i);
  if (ch === "[") {
    return scanMarkdownLink(src, i, cache);
  }
  if (autoLink && (ch === "h" || ch === "H")) {
    return scanBareUrl(src, i, cache.lineEnd);
  }
  return null;
}

/**
 * Parses inline Markdown (bold, italic, strikethrough, inline code, safe external links,
 * optional bare URLs, and line breaks) in strict linear O(n) time without backtracking regexes.
 */
export function parseMarkdownInline(
  input: string,
  options?: ParseMarkdownInlineOptions
): MarkdownInlineToken[] {
  const autoLink = options?.autoLink ?? true;
  const maxLen =
    typeof options?.maxLength === "number" &&
    Number.isFinite(options.maxLength) &&
    options.maxLength >= 0
      ? Math.floor(options.maxLength)
      : DEFAULT_MAX_INPUT_CHARS;

  const normalized = input.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const src = normalized.length > maxLen ? normalized.slice(0, maxLen) : normalized;
  const out: MarkdownInlineToken[] = [];
  const cache: ScanCache = {
    lineEnd: nextLineEnd(src, 0),
    positions: new Map<string, number>(),
    noCloseParenLine: -1,
    parenStepsRemaining: Math.max(MAX_URL_SCAN_CHARS, src.length * 2),
  };

  let i = 0;
  while (i < src.length) {
    if (i > cache.lineEnd) {
      cache.lineEnd = nextLineEnd(src, i);
    }
    const ch = src.charAt(i);
    if (ch === "\n") {
      out.push({ type: "break" });
      i += 1;
      continue;
    }
    if (ch === "\\" && i + 1 < cache.lineEnd && ESCAPABLE_CHARS.has(src.charAt(i + 1))) {
      pushText(out, src.charAt(i + 1));
      i += 2;
      continue;
    }

    const scanned = scanInlineToken(src, i, cache, autoLink);
    if (scanned) {
      out.push(scanned.token);
      i = scanned.next;
      continue;
    }

    pushText(out, ch);
    i += 1;
  }
  return out;
}

function resolveSafeLinkRel(
  linkRel: string,
  linkTarget: React.HTMLAttributeAnchorTarget
): string {
  const trimmed = linkRel.trim();
  if (linkTarget !== "_blank") return trimmed;
  const tokens = new Set(trimmed ? trimmed.split(/\s+/) : []);
  tokens.add("noopener");
  tokens.add("noreferrer");
  return Array.from(tokens).join(" ");
}

function renderToken(
  token: MarkdownInlineToken,
  index: number,
  options: {
    linkClassName?: string | undefined;
    codeClassName?: string | undefined;
    linkRel: string;
    linkTarget: React.HTMLAttributeAnchorTarget;
  }
): React.ReactNode {
  switch (token.type) {
    case "break":
      return <br key={index} />;
    case "bold":
      return (
        <strong key={index} className="font-semibold">
          {token.text}
        </strong>
      );
    case "italic":
      return (
        <em key={index} className="italic">
          {token.text}
        </em>
      );
    case "strike":
      return (
        <del key={index} className="line-through text-muted-foreground">
          {token.text}
        </del>
      );
    case "code":
      return (
        <code
          key={index}
          className={cn(
            "rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground",
            options.codeClassName
          )}
        >
          {token.text}
        </code>
      );
    case "link":
      return (
        <a
          key={index}
          href={token.href}
          target={options.linkTarget}
          rel={resolveSafeLinkRel(options.linkRel, options.linkTarget)}
          className={cn(
            "rounded-sm font-medium text-primary underline underline-offset-2 transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
            options.linkClassName
          )}
        >
          {token.label}
        </a>
      );
    case "text":
    default:
      return <React.Fragment key={index}>{token.text}</React.Fragment>;
  }
}

/**
 * Safe inline Markdown React renderer supporting bold, italic, strikethrough, inline code,
 * and `safeHttpUrl`-validated external links with zero `dangerouslySetInnerHTML`.
 */
export const MarkdownInline = React.forwardRef<HTMLSpanElement, MarkdownInlineProps>(
  function MarkdownInline(
    {
      content,
      autoLink = true,
      maxLength = DEFAULT_MAX_INPUT_CHARS,
      linkClassName,
      codeClassName,
      linkRel = "noopener noreferrer",
      linkTarget = "_blank",
      className,
      ...props
    },
    ref
  ) {
    const tokens = React.useMemo(
      () => parseMarkdownInline(content, { autoLink, maxLength }),
      [content, autoLink, maxLength]
    );

    return (
      <span
        ref={ref}
        data-slot="markdown-inline"
        className={cn("whitespace-pre-wrap break-words text-foreground", className)}
        {...props}
      >
        {tokens.map((token, idx) =>
          renderToken(token, idx, { linkClassName, codeClassName, linkRel, linkTarget })
        )}
      </span>
    );
  }
);
MarkdownInline.displayName = "MarkdownInline";

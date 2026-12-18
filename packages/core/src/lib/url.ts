function containsControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates and normalizes an untrusted URL, permitting only explicit `http:` or `https:` URLs.
 *
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, protocol-relative (`//`),
 * backslash-prefixed (`\\`, `/\`), extra-slash (`https:///`, `https://\`), control-character-obfuscated,
 * and relative URLs.
 *
 * @returns Canonical URL string (`parsed.href`) or `null` if invalid or unsafe.
 */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || containsControlChar(raw)) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\/")
  ) {
    return null;
  }

  if (!/^https?:\/\/[^/\\]/i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

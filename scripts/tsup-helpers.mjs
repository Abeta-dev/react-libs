import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIRECTIVE_LINES = new Set(["'use client';", '"use client";', "'use client'", '"use client"']);
const STRICT_LINES = new Set(['"use strict";', "'use strict';"]);

const INLINE_PREFIXES = [
  '"use client";',
  "'use client';",
];

const STRICT_INLINE_PREFIXES = [
  '"use strict";',
  "'use strict';",
];

function stripInlineDirectivePrefix(rest) {
  for (const prefix of INLINE_PREFIXES) {
    if (rest.startsWith(prefix)) {
      const after = rest.slice(prefix.length);
      return after.startsWith("\r\n") ? after.slice(2) : after.startsWith("\n") ? after.slice(1) : after;
    }
  }
  for (const strictPrefix of STRICT_INLINE_PREFIXES) {
    if (rest.startsWith(strictPrefix)) {
      const afterStrict = rest.slice(strictPrefix.length);
      const sep = afterStrict.startsWith("\r\n") ? "\r\n" : afterStrict.startsWith("\n") ? "\n" : "";
      const remainder = afterStrict.slice(sep.length);
      for (const prefix of INLINE_PREFIXES) {
        if (remainder.startsWith(prefix)) {
          const tail = remainder.slice(prefix.length);
          const cleanTail = tail.startsWith("\r\n") ? tail.slice(2) : tail.startsWith("\n") ? tail.slice(1) : tail;
          return strictPrefix + sep + cleanTail;
        }
      }
    }
  }
  return null;
}

/**
 * Removes a duplicate leading `"use client"` directive emitted when tsup injects
 * a `'use client';` banner on top of a source module that also declares the directive
 * (supports both unminified and minified ESM/CJS outputs).
 */
export function stripDuplicateUseClient(content) {
  const firstBreak = content.indexOf("\n");
  if (firstBreak === -1) return content;

  const line0 = content.slice(0, firstBreak).replace(/\r$/, "");
  if (line0 !== "'use client';") return content;

  const restStart = firstBreak + 1;
  const secondBreak = content.indexOf("\n", restStart);
  const line1 = (secondBreak === -1 ? content.slice(restStart) : content.slice(restStart, secondBreak)).replace(/\r$/, "");

  if (DIRECTIVE_LINES.has(line1)) {
    return content.slice(0, restStart) + (secondBreak === -1 ? "" : content.slice(secondBreak + 1));
  }

  if (STRICT_LINES.has(line1) && secondBreak !== -1) {
    const line2Start = secondBreak + 1;
    const thirdBreak = content.indexOf("\n", line2Start);
    const line2 = (thirdBreak === -1 ? content.slice(line2Start) : content.slice(line2Start, thirdBreak)).replace(/\r$/, "");
    if (DIRECTIVE_LINES.has(line2)) {
      return content.slice(0, line2Start) + (thirdBreak === -1 ? "" : content.slice(thirdBreak + 1));
    }
  }

  const strippedInline = stripInlineDirectivePrefix(content.slice(restStart));
  if (strippedInline !== null) {
    return content.slice(0, restStart) + strippedInline;
  }

  return content;
}

/**
 * Cleans duplicate leading `'use client'` directives in specific compiled files under `distDir`.
 */
export function cleanDuplicateUseClientInFiles(distDir, files) {
  for (const file of files) {
    const fullPath = join(distDir, file);
    if (!existsSync(fullPath)) continue;
    const content = readFileSync(fullPath, "utf8");
    const cleaned = stripDuplicateUseClient(content);
    if (cleaned !== content) {
      writeFileSync(fullPath, cleaned, "utf8");
    }
  }
}

/**
 * Cleans duplicate leading `'use client'` directives across all `.js` / `.cjs` files in `distDir`,
 * skipping any filenames listed in `excludeFiles`.
 */
export function cleanDuplicateUseClientInDir(distDir, excludeFiles = []) {
  const excluded = new Set(excludeFiles);
  const targets = readdirSync(distDir).filter(
    (file) => (file.endsWith(".js") || file.endsWith(".cjs")) && !excluded.has(file)
  );
  cleanDuplicateUseClientInFiles(distDir, targets);
}

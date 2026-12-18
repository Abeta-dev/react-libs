import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const USE_CLIENT_DIRECTIVES = ['"use client";', "'use client';", '"use client"', "'use client'"];
const USE_STRICT_DIRECTIVES = ['"use strict";', "'use strict';"];

function stripLeadingDirectiveToken(str, tokens) {
  for (const token of tokens) {
    if (str.startsWith(token)) {
      const after = str.slice(token.length);
      if (after.startsWith("\r\n")) return after.slice(2);
      if (after.startsWith("\n")) return after.slice(1);
      return after;
    }
  }
  return null;
}

/**
 * Removes a duplicate leading `"use client"` directive emitted when tsup injects
 * a `'use client';` banner on top of a source module that also declares the directive
 * (works for both unminified and minified ESM/CJS outputs).
 */
export function stripDuplicateUseClient(content) {
  const firstBreak = content.indexOf("\n");
  if (firstBreak === -1) return content;

  const line0 = content.slice(0, firstBreak).replace(/\r$/, "");
  if (line0 !== "'use client';") return content;

  const prefix = content.slice(0, firstBreak + 1);
  const rest = content.slice(firstBreak + 1);

  const directStripped = stripLeadingDirectiveToken(rest, USE_CLIENT_DIRECTIVES);
  if (directStripped !== null) {
    return prefix + directStripped;
  }

  for (const strictToken of USE_STRICT_DIRECTIVES) {
    if (rest.startsWith(strictToken)) {
      let strictEnd = strictToken.length;
      if (rest.startsWith("\r\n", strictEnd)) strictEnd += 2;
      else if (rest.startsWith("\n", strictEnd)) strictEnd += 1;
      const afterStrict = rest.slice(strictEnd);
      const dupStripped = stripLeadingDirectiveToken(afterStrict, USE_CLIENT_DIRECTIVES);
      if (dupStripped !== null) {
        return prefix + rest.slice(0, strictEnd) + dupStripped;
      }
    }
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

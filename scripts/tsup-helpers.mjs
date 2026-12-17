import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIRECTIVE_LINES = new Set(["'use client';", '"use client";', "'use client'", '"use client"']);
const STRICT_LINES = new Set(['"use strict";', "'use strict';"]);

/**
 * Removes a duplicate leading `"use client"` directive emitted when tsup injects
 * a `'use client';` banner on top of a source module that also declares the directive.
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

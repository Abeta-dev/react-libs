import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd());
const UI_PKG_DIR = join(REPO_ROOT, "packages/ui");
const UI_PKG = JSON.parse(readFileSync(join(UI_PKG_DIR, "package.json"), "utf8")) as {
  exports: Record<
    string,
    string | { import: { default: string; types: string }; require: { default: string; types: string } }
  >;
  typesVersions?: Record<string, Record<string, string[]>>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};

function toPackageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0] ?? specifier;
}

function stripJsComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^\S\r\n])\/\/[^\r\n]*/gm, "$1");
}

function extractOptionalPeersFromSource(source: string, optionalPeerSet: Set<string>): Set<string> {
  const found = new Set<string>();
  const stripped = stripJsComments(source);
  const re = /(?:from\s+|import\s+|require\()['"]([^'"./][^'"]*)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped)) !== null) {
    const pkg = toPackageName(m[1] ?? "");
    if (optionalPeerSet.has(pkg)) {
      found.add(pkg);
    }
  }
  return found;
}

function extractOptionalPeersFromFile(filePath: string, optionalPeerSet: Set<string>): Set<string> {
  if (!existsSync(filePath)) return new Set<string>();
  return extractOptionalPeersFromSource(readFileSync(filePath, "utf8"), optionalPeerSet);
}

function extractBacktickTokens(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "").filter(Boolean);
}

function parseCompatTableRow(
  line: string,
  optionalPeerSet: Set<string>
): { subpaths: string[]; documentedPeers: Set<string> } | null {
  if (!line.startsWith("|")) return null;
  const cells = line.split("|").slice(1, -1).map((c) => c.trim());
  const [subpathCell, peerCell] = cells;
  if (!subpathCell || !peerCell || subpathCell === "Subpath(s)" || subpathCell.startsWith(":---")) {
    return null;
  }
  const subpaths = extractBacktickTokens(subpathCell).filter((tok) => tok.startsWith("."));
  if (subpaths.length === 0) return null;

  const documentedPeers = new Set(
    extractBacktickTokens(peerCell).filter((tok) => optionalPeerSet.has(tok))
  );
  return { subpaths, documentedPeers };
}

function parseCompatibilitySubpathTable(markdown: string, optionalPeerSet: Set<string>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  let inSection3 = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("## 3. ")) {
      inSection3 = true;
      continue;
    }
    if (inSection3 && line.startsWith("### C.")) break;
    if (!inSection3) continue;

    const row = parseCompatTableRow(line, optionalPeerSet);
    if (!row) continue;
    for (const sub of row.subpaths) {
      map.set(sub, row.documentedPeers);
    }
  }
  return map;
}

describe("COMPATIBILITY.md compiled-dist optional peer parity", () => {
  it("documents every @abeta.dev/ui JS subpath and matches actual compiled dist/*.{js,d.ts} optional peer imports", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    // Transitive runtime peer of `react-pdf` documented on `./pdf` even though `dist/pdf.js` imports `react-pdf` directly
    const allowedTransitiveDocs = new Map<string, Set<string>>([
      ["./pdf", new Set(["pdfjs-dist"])],
    ]);

    const hasCompiledDist = existsSync(join(UI_PKG_DIR, "dist/index.js"));
    for (const [subpath, target] of Object.entries(UI_PKG.exports)) {
      if (typeof target === "string") continue; // CSS export
      expect(tableMap.has(subpath), `COMPATIBILITY.md Section 3 is missing subpath "${subpath}"`).toBe(true);
      if (subpath === "." || !hasCompiledDist) continue; // Compiled dist parity is also enforced unconditionally in scripts/check-leaf-imports.mjs after build:packages

      const jsPath = join(UI_PKG_DIR, target.import.default);
      const dtsPath = join(UI_PKG_DIR, target.import.types);
      expect(existsSync(jsPath), `Missing compiled JS for ${subpath}: ${jsPath}`).toBe(true);
      expect(existsSync(dtsPath), `Missing compiled DTS for ${subpath}: ${dtsPath}`).toBe(true);

      const actualPeers = new Set([
        ...extractOptionalPeersFromFile(jsPath, optionalPeers),
        ...extractOptionalPeersFromFile(dtsPath, optionalPeers),
      ]);
      const documentedPeers = tableMap.get(subpath) ?? new Set<string>();
      const transitiveAllowed = allowedTransitiveDocs.get(subpath) ?? new Set<string>();

      for (const actual of actualPeers) {
        expect(
          documentedPeers.has(actual),
          `COMPATIBILITY.md omits optional peer "${actual}" imported by compiled ${subpath} (actual: ${[...actualPeers].sort().join(", ")})`
        ).toBe(true);
      }

      for (const docPeer of documentedPeers) {
        if (transitiveAllowed.has(docPeer)) continue;
        expect(
          actualPeers.has(docPeer),
          `COMPATIBILITY.md over-lists optional peer "${docPeer}" on ${subpath} (compiled dist imports: ${[...actualPeers].sort().join(", ") || "none"})`
        ).toBe(true);
      }
    }
  });

  it("ignores JSDoc and line-comment import examples without mangling URL strings", () => {
    const peers = new Set(["pdfjs-dist", "@radix-ui/react-dialog", "react-pdf"]);
    const sample = [
      "/**",
      ' * Example: `import * as pdfjsLib from "pdfjs-dist"`',
      " */",
      '// import { Document } from "react-pdf";',
      'import * as react from "react";',
      "export const url = 'https://example.com/path';",
    ].join("\n");
    expect([...extractOptionalPeersFromSource(sample, peers)]).toEqual([]);

    const withRealImport = `${sample}\nimport * as Dialog from "@radix-ui/react-dialog";\n`;
    expect([...extractOptionalPeersFromSource(withRealImport, peers)]).toEqual(["@radix-ui/react-dialog"]);
  });

  it("verifies compiled ./pdf-canvas JS and .d.ts have zero static optional peer or Radix imports", () => {
    const jsPath = join(UI_PKG_DIR, "dist/leaves/pdf-canvas/index.js");
    const dtsPath = join(UI_PKG_DIR, "dist/leaves/pdf-canvas/index.d.ts");
    if (!existsSync(jsPath) || !existsSync(dtsPath)) return;
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    expect([...extractOptionalPeersFromFile(jsPath, optionalPeers)]).toEqual([]);
    expect([...extractOptionalPeersFromFile(dtsPath, optionalPeers)]).toEqual([]);
  });

  it("drops the 6 native-replaced Radix primitives and exposes ./button, ./copy-button, ./field, ./input-group, ./label as zero-Radix leaves", () => {
    const removedRadixPackages = [
      "@radix-ui/react-aspect-ratio",
      "@radix-ui/react-avatar",
      "@radix-ui/react-label",
      "@radix-ui/react-progress",
      "@radix-ui/react-separator",
      "@radix-ui/react-slot",
    ] as const;
    for (const removed of removedRadixPackages) {
      expect(UI_PKG.peerDependencies[removed], `${removed} must be removed from peerDependencies`).toBeUndefined();
      expect(UI_PKG.peerDependenciesMeta?.[removed], `${removed} must be removed from peerDependenciesMeta`).toBeUndefined();
    }

    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    const zeroRadixLeaves = [
      "./app-splash-screen",
      "./button",
      "./copy-button",
      "./empty-state",
      "./error-boundary",
      "./error-state",
      "./field",
      "./input-group",
      "./install-pwa-banner",
      "./label",
      "./mobile-bottom-nav",
      "./network-status-banner",
      "./skeleton",
      "./textarea",
    ] as const;
    for (const sub of zeroRadixLeaves) {
      expect(UI_PKG.exports[sub], `Missing export ${sub} in packages/ui/package.json`).toBeDefined();
      expect([...(tableMap.get(sub) ?? [])]).toEqual([]);
    }

    expect([...(tableMap.get("./form") ?? [])]).toEqual(["react-hook-form"]);
    expect([...(tableMap.get("./carousel") ?? [])]).toEqual(["embla-carousel-react"]);

    const hasCompiledDist = existsSync(join(UI_PKG_DIR, "dist/leaves/mobile-bottom-nav/index.js"));
    if (hasCompiledDist) {
      for (const sub of zeroRadixLeaves) {
        const target = UI_PKG.exports[sub];
        if (!target || typeof target === "string") continue;
        const actual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.types), optionalPeers),
        ]);
        expect([...actual], `${sub} must not import any optional/Radix peers`).toEqual([]);
      }

      const formTarget = UI_PKG.exports["./form"];
      if (formTarget && typeof formTarget !== "string") {
        const formActual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, formTarget.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, formTarget.import.types), optionalPeers),
        ]);
        expect([...formActual], "./form must only import react-hook-form").toEqual(["react-hook-form"]);
      }

      const carouselTarget = UI_PKG.exports["./carousel"];
      if (carouselTarget && typeof carouselTarget !== "string") {
        const carouselActual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, carouselTarget.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, carouselTarget.import.types), optionalPeers),
        ]);
        expect([...carouselActual], "./carousel must only import embla-carousel-react").toEqual([
          "embla-carousel-react",
        ]);
      }
    }
  });

  it("exposes all 10 new data/input and content/layout zero-Radix leaves cleanly", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    const newZeroRadixLeaves = [
      "./country-picker",
      "./percentage-split-editor",
      "./async-combobox",
      "./delta-pill",
      "./sparkline",
      "./device-frame",
      "./markdown-inline",
      "./link-preview-card",
      "./composer-command-menu",
      "./section-anchor-bar",
    ] as const;

    for (const sub of newZeroRadixLeaves) {
      expect(UI_PKG.exports[sub], `Missing export ${sub} in packages/ui/package.json`).toBeDefined();
      expect([...(tableMap.get(sub) ?? [])]).toEqual([]);
    }

    const hasCompiledDist =
      existsSync(join(UI_PKG_DIR, "dist/leaves/country-picker/index.js")) &&
      existsSync(join(UI_PKG_DIR, "dist/leaves/device-frame/index.js"));
    if (hasCompiledDist) {
      for (const sub of newZeroRadixLeaves) {
        const target = UI_PKG.exports[sub];
        if (!target || typeof target === "string") continue;
        const actual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.types), optionalPeers),
        ]);
        expect([...actual], `${sub} must not import any optional/Radix peers`).toEqual([]);
      }
    }
  });

  it("isolates every UI component leaf into its own dist/leaves/<leaf>/ directory for per-leaf Tailwind v4 @source scanning", () => {
    const nonLeafSubpaths = new Set([".", "./utils", "./hooks", "./hooks/use-toast"]);
    const typesVersionsMap = UI_PKG.typesVersions?.["*"] ?? {};
    for (const [subpath, target] of Object.entries(UI_PKG.exports)) {
      if (typeof target === "string" || nonLeafSubpaths.has(subpath)) continue;
      const leaf = subpath.slice(2);
      expect(target.import.default).toBe(`./dist/leaves/${leaf}/index.js`);
      expect(target.import.types).toBe(`./dist/leaves/${leaf}/index.d.ts`);
      expect(target.require.default).toBe(`./dist/leaves/${leaf}/index.cjs`);
      expect(target.require.types).toBe(`./dist/leaves/${leaf}/index.d.cts`);
      expect(typesVersionsMap[leaf]).toEqual([`./dist/leaves/${leaf}/index.d.ts`]);
    }
  });
});

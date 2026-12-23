import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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

function resolveRelativeDeclarationFile(fromFile: string, spec: string): string | null {
  const baseDir = dirname(fromFile);
  const candidates: string[] = [];
  if (spec.endsWith(".js")) {
    candidates.push(join(baseDir, `${spec.slice(0, -3)}.d.ts`));
  } else if (spec.endsWith(".cjs")) {
    candidates.push(join(baseDir, `${spec.slice(0, -4)}.d.cts`));
  } else if (spec.endsWith(".mjs")) {
    candidates.push(join(baseDir, `${spec.slice(0, -4)}.d.mts`));
  } else if (spec.endsWith(".d.ts") || spec.endsWith(".d.cts") || spec.endsWith(".d.mts")) {
    candidates.push(join(baseDir, spec));
  } else {
    candidates.push(
      join(baseDir, `${spec}.d.ts`),
      join(baseDir, `${spec}.d.cts`),
      join(baseDir, spec, "index.d.ts"),
      join(baseDir, spec, "index.d.cts")
    );
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function extractOptionalPeersFromFile(
  filePath: string,
  optionalPeerSet: Set<string>,
  visited: Set<string> = new Set()
): Set<string> {
  const abs = resolve(filePath);
  if (visited.has(abs) || !existsSync(abs)) return new Set<string>();
  visited.add(abs);
  const raw = readFileSync(abs, "utf8");
  const found = extractOptionalPeersFromSource(raw, optionalPeerSet);
  if (abs.endsWith(".d.ts") || abs.endsWith(".d.cts") || abs.endsWith(".d.mts")) {
    const stripped = stripJsComments(raw);
    const relRe = /(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = relRe.exec(stripped)) !== null) {
      const target = resolveRelativeDeclarationFile(abs, m[1] ?? "");
      if (target) {
        for (const peer of extractOptionalPeersFromFile(target, optionalPeerSet, visited)) {
          found.add(peer);
        }
      }
    }
  }
  return found;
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
      const cjsPath = join(UI_PKG_DIR, target.require.default);
      const dctsPath = join(UI_PKG_DIR, target.require.types);
      expect(existsSync(jsPath), `Missing compiled JS for ${subpath}: ${jsPath}`).toBe(true);
      expect(existsSync(dtsPath), `Missing compiled DTS for ${subpath}: ${dtsPath}`).toBe(true);
      expect(existsSync(cjsPath), `Missing compiled CJS for ${subpath}: ${cjsPath}`).toBe(true);
      expect(existsSync(dctsPath), `Missing compiled DCTS for ${subpath}: ${dctsPath}`).toBe(true);

      const actualPeers = new Set([
        ...extractOptionalPeersFromFile(jsPath, optionalPeers),
        ...extractOptionalPeersFromFile(dtsPath, optionalPeers),
        ...extractOptionalPeersFromFile(cjsPath, optionalPeers),
        ...extractOptionalPeersFromFile(dctsPath, optionalPeers),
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
    const peers = new Set(["pdfjs-dist", "@base-ui/react", "react-pdf"]);
    const sample = [
      "/**",
      ' * Example: `import * as pdfjsLib from "pdfjs-dist"`',
      " */",
      '// import { Document } from "react-pdf";',
      'import * as react from "react";',
      "export const url = 'https://example.com/path';",
    ].join("\n");
    expect([...extractOptionalPeersFromSource(sample, peers)]).toEqual([]);

    const withRealImport = `${sample}\nimport { Dialog } from "@base-ui/react/dialog";\n`;
    expect([...extractOptionalPeersFromSource(withRealImport, peers)]).toEqual(["@base-ui/react"]);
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

  it("exposes ./error-state, ./mobile-bottom-nav, ./skeleton, ./textarea, and ./label as zero-Radix leaves", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    const zeroRadixLeaves = [
      "./app-splash-screen",
      "./empty-state",
      "./error-boundary",
      "./error-state",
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
    }
  });

  it("exposes all 21 native zero-dependency core primitive leaves cleanly with zero Radix peers and single optional @base-ui/react peer", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const remainingRadixPeers = Object.keys(UI_PKG.peerDependencies).filter((dep) =>
      dep.startsWith("@radix-ui/")
    );
    expect(remainingRadixPeers).toHaveLength(0);
    expect(UI_PKG.peerDependencies["@base-ui/react"]).toBe(">=1.0.0 <2.0.0");
    expect(UI_PKG.peerDependenciesMeta?.["@base-ui/react"]?.optional).toBe(true);

    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);
    const nativeZeroDepLeaves = [
      "./accordion",
      "./aspect-ratio",
      "./avatar",
      "./breadcrumb",
      "./button",
      "./button-group",
      "./checkbox",
      "./collapsible",
      "./copy-button",
      "./field",
      "./input-group",
      "./item",
      "./label",
      "./progress",
      "./radio-group",
      "./separator",
      "./switch",
      "./tabs",
      "./toast",
      "./toggle",
      "./toggle-group",
    ] as const;

    for (const sub of nativeZeroDepLeaves) {
      expect(UI_PKG.exports[sub], `Missing export ${sub} in packages/ui/package.json`).toBeDefined();
      expect([...(tableMap.get(sub) ?? [])]).toEqual([]);
    }

    const hasCompiledDist =
      existsSync(join(UI_PKG_DIR, "dist/leaves/button/index.js")) &&
      existsSync(join(UI_PKG_DIR, "dist/leaves/toast/index.js"));
    if (hasCompiledDist) {
      for (const sub of nativeZeroDepLeaves) {
        const target = UI_PKG.exports[sub];
        if (!target || typeof target === "string") continue;
        for (const rel of [
          target.import.default,
          target.import.types,
          target.require.default,
          target.require.types,
        ]) {
          const content = stripJsComments(readFileSync(join(UI_PKG_DIR, rel), "utf8"));
          expect(content, `${rel} must contain ZERO @radix-ui/* or @base-ui/* imports`).not.toMatch(
            /(?:from\s+|import\s+|require\()['"](?:@radix-ui|@base-ui)\//
          );
        }
      }
    }
  });

  it("emits ZERO @radix-ui/* imports across every compiled @abeta.dev/ui export artifact", () => {
    const hasCompiledDist = existsSync(join(UI_PKG_DIR, "dist/index.js"));
    const files: string[] = [];
    for (const target of Object.values(UI_PKG.exports)) {
      if (typeof target === "string") continue;
      files.push(
        target.import.default,
        target.import.types,
        target.require.default,
        target.require.types
      );
    }
    expect(files.length).toBeGreaterThan(0);
    if (hasCompiledDist) {
      for (const rel of files) {
        const fp = join(UI_PKG_DIR, rel);
        if (!existsSync(fp)) continue;
        const content = stripJsComments(readFileSync(fp, "utf8"));
        expect(content, `${rel} must contain ZERO @radix-ui/* imports`).not.toMatch(
          /(?:from\s+|import\s+|require\()['"]@radix-ui\//
        );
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

  it("exposes all 8 remaining Base UI overlay leaves with ONLY @base-ui/react optional peer (zero sonner/input-otp/resizable bleed)", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    const remainingBaseUiOverlays = [
      "./alert-dialog",
      "./context-menu",
      "./dropdown-menu",
      "./hover-card",
      "./menubar",
      "./navigation-menu",
      "./scroll-area",
      "./sidebar",
    ] as const;

    for (const sub of remainingBaseUiOverlays) {
      expect(UI_PKG.exports[sub], `Missing export ${sub} in packages/ui/package.json`).toBeDefined();
      expect([...(tableMap.get(sub) ?? [])]).toEqual(["@base-ui/react"]);
    }

    const hasCompiledDist = existsSync(join(UI_PKG_DIR, "dist/leaves/dropdown-menu/index.js"));
    if (hasCompiledDist) {
      for (const sub of remainingBaseUiOverlays) {
        const target = UI_PKG.exports[sub];
        if (!target || typeof target === "string") continue;
        const actual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.types), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.require.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.require.types), optionalPeers),
        ]);
        expect([...actual], `${sub} must depend ONLY on @base-ui/react`).toEqual(["@base-ui/react"]);
      }
    }
  });

  it("isolates ./input-otp, ./resizable, and ./sonner strictly to their single respective optional peer", () => {
    const compatMd = readFileSync(join(REPO_ROOT, "COMPATIBILITY.md"), "utf8");
    const optionalPeers = new Set(
      Object.entries(UI_PKG.peerDependenciesMeta ?? {})
        .filter(([, meta]) => meta.optional === true)
        .map(([name]) => name)
    );
    const tableMap = parseCompatibilitySubpathTable(compatMd, optionalPeers);

    const isolatedWidgets = [
      { subpath: "./input-otp", expectedPeer: "input-otp" },
      { subpath: "./resizable", expectedPeer: "react-resizable-panels" },
      { subpath: "./sonner", expectedPeer: "sonner" },
    ] as const;

    for (const { subpath, expectedPeer } of isolatedWidgets) {
      expect(UI_PKG.exports[subpath], `Missing export ${subpath}`).toBeDefined();
      expect([...(tableMap.get(subpath) ?? [])]).toEqual([expectedPeer]);
    }

    const hasCompiledDist = existsSync(join(UI_PKG_DIR, "dist/leaves/sonner/index.js"));
    if (hasCompiledDist) {
      for (const { subpath, expectedPeer } of isolatedWidgets) {
        const target = UI_PKG.exports[subpath];
        if (!target || typeof target === "string") continue;
        const actual = new Set([
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.import.types), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.require.default), optionalPeers),
          ...extractOptionalPeersFromFile(join(UI_PKG_DIR, target.require.types), optionalPeers),
        ]);
        expect([...actual], `${subpath} must isolate ONLY "${expectedPeer}"`).toEqual([expectedPeer]);
      }
    }
  });

  it("achieves 100% root-to-leaf export parity so no non-deprecated @abeta.dev/ui component requires importing the root barrel", () => {
    const uiIndex = stripJsComments(readFileSync(join(UI_PKG_DIR, "src/index.ts"), "utf8")).replace(/\s+/g, " ");
    const foldedOrDeprecated = new Set([
      "./navigation/sidebar-context", // re-exported by ./sidebar
      "./navigation/sidebar-menu", // re-exported by ./sidebar
      "./feedback/skeleton-list", // re-exported by ./skeleton
      "./feedback/impersonation-banner", // @deprecated -> @abeta.dev/auth/impersonation-banner
    ]);

    const missingSubpaths: string[] = [];
    const rootExportRe = /\bexport (?:type )?(?:\*|\{[^}]+\}) from ['"](\.[^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = rootExportRe.exec(uiIndex)) !== null) {
      const relMod = match[1] ?? "";
      if (foldedOrDeprecated.has(relMod)) continue;
      if (relMod === "./hooks/use-toast") {
        if (!UI_PKG.exports["./hooks/use-toast"]) missingSubpaths.push("./hooks/use-toast");
        continue;
      }
      const base = relMod.split("/").pop() ?? "";
      const kebab = base.replace(/(?<!^)([A-Z])/g, "-$1").toLowerCase();
      const expectedSubpath = `./${kebab}`;
      if (!UI_PKG.exports[expectedSubpath]) {
        missingSubpaths.push(`${relMod} -> ${expectedSubpath}`);
      }
    }

    expect(missingSubpaths, "All non-deprecated root exports must have standalone leaf subpaths").toEqual([]);
  });
});

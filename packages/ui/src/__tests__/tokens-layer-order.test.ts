import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  hasNestedAtPropertyRule,
  hoistAtPropertyAndWrapLayer,
} from "../../scripts/build-css.mjs";

const REPO_ROOT = resolve(process.cwd());
const TAILWIND_BIN = join(REPO_ROOT, "node_modules", ".bin", "tailwindcss");
const FORBIDDEN_TAILWIND_LAYERS = ["reset", "abeta-ui", "react-libs", "overrides"];

function compileCss(entryPath: string): string {
  const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-layer-"));
  const outPath = join(dir, "out.css");
  try {
    execFileSync(TAILWIND_BIN, ["-i", entryPath, "-o", outPath], {
      cwd: REPO_ROOT,
      stdio: "pipe",
      encoding: "utf8",
    });
    return readFileSync(outPath, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function stripCssBlockComments(css: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    if (css.startsWith("/*", i)) {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    out += css.charAt(i);
    i += 1;
  }
  return out;
}

function allLayerOrderStatements(css: string): string[][] {
  const clean = stripCssBlockComments(css);
  const statements: string[][] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    const idx = clean.indexOf("@layer ", cursor);
    if (idx === -1) break;
    const semiIdx = clean.indexOf(";", idx);
    const braceIdx = clean.indexOf("{", idx);
    if (semiIdx !== -1 && (braceIdx === -1 || semiIdx < braceIdx)) {
      const body = clean.slice(idx + "@layer ".length, semiIdx);
      const names = body
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (names.length > 0) {
        statements.push(names);
      }
      cursor = semiIdx + 1;
    } else {
      cursor = idx + "@layer ".length;
    }
  }
  return statements;
}

function firstMultiLayerOrder(css: string): string[] {
  return allLayerOrderStatements(css).find((names) => names.length > 1) ?? [];
}

/**
 * Computes effective CSS cascade layer registration order across all `@layer ...;`
 * statements in document order (first appearance of each layer name locks its rank).
 */
function effectiveLayerOrder(css: string): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const stmt of allLayerOrderStatements(css)) {
    for (const name of stmt) {
      if (!seen.has(name)) {
        seen.add(name);
        order.push(name);
      }
    }
  }
  return order;
}

describe("Tailwind CSS @layer order & host-token overrides", () => {
  it("keeps @layer utilities above components and appends zero layers after utilities when tokens-base.css is imported AFTER tailwindcss (oklch host)", () => {
    const css = compileCss(join(REPO_ROOT, "examples", "host-tokens-oklch.css"));
    const order = effectiveLayerOrder(css);
    expect(order.indexOf("base")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("components")).toBeGreaterThan(order.indexOf("base"));
    expect(order.indexOf("utilities")).toBeGreaterThan(order.indexOf("components"));
    // No custom layer (reset / abeta-ui / react-libs / overrides) may be appended after utilities!
    const utilRank = order.indexOf("utilities");
    expect(order.slice(utilRank + 1)).toEqual([]);
    for (const forbidden of FORBIDDEN_TAILWIND_LAYERS) {
      expect(order).not.toContain(forbidden);
    }

    // No rule block may be emitted in `@layer abeta-ui {` (would land after utilities in post-import order).
    expect(css).not.toMatch(/@layer\s+abeta-ui\s*\{/);
    expect(css).toContain(".hover-elevate");
    // Host oklch `--color-accent` overrides `@theme default inline`.
    expect(css).toContain("oklch(0.62 0.21 25)");
    expect(css).toContain("--abeta-accent-hover");
  });

  it("locks canonical Tailwind v4 layer order and preserves hex host overrides when tokens-base.css precedes tailwindcss", () => {
    const css = compileCss(join(REPO_ROOT, "examples", "host-tokens-hex.css"));
    const layers = firstMultiLayerOrder(css);
    expect(layers).toEqual(["theme", "base", "components", "utilities"]);
    const order = effectiveLayerOrder(css);
    for (const forbidden of FORBIDDEN_TAILWIND_LAYERS) {
      expect(order).not.toContain(forbidden);
    }
    expect(css).not.toMatch(/@layer\s+abeta-ui\s*\{/);
    expect(css).toContain("#e11d48");
    expect(css).toContain("#0f766e");
  });

  it("wraps :root, .dark, and .theme-orange inside @layer base in theme.css and syncs src/styles/theme.css byte-for-byte", () => {
    const uiTheme = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/theme.css"), "utf8");
    const rootTheme = readFileSync(join(REPO_ROOT, "src/styles/theme.css"), "utf8");
    const uiTokens = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css"), "utf8");
    const rootTokens = readFileSync(join(REPO_ROOT, "src/styles/tokens-base.css"), "utf8");

    expect(rootTheme).toBe(uiTheme);
    expect(rootTokens).toBe(uiTokens);
    expect(rootTheme).not.toContain("@abeta.dev/react-libs/src/styles/theme.css");

    for (const [label, css] of [
      ["theme.css", uiTheme],
      ["tokens-base.css", uiTokens],
    ]) {
      const statements = allLayerOrderStatements(css);
      expect(statements, `${label} must emit exact Tailwind v4 @layer order`).toEqual([
        ["theme", "base", "components", "utilities"],
      ]);
      for (const forbidden of FORBIDDEN_TAILWIND_LAYERS) {
        expect(statements.flat(), `${label} must not declare ${forbidden}`).not.toContain(forbidden);
      }
    }

    // Top-level unlayered :root / .dark / .theme-orange must not exist in theme.css
    expect(uiTheme).not.toMatch(/^(?::root|\.dark|\.theme-orange)\b/m);
    const layerBaseBlock = /@layer\s+base\s*\{([\s\S]*?)\n\}/.exec(uiTheme)?.[1] ?? "";
    expect(layerBaseBlock).toContain(":root {");
    expect(layerBaseBlock).toContain(".dark {");
    expect(layerBaseBlock).toContain(".theme-orange {");
    expect(layerBaseBlock).toContain(".theme-orange.dark {");
  });

  it("allows host @layer base { :root { --primary: ... } } overrides after importing theme.css in compiled Tailwind v4 CSS", () => {
    const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-theme-base-"));
    const input = join(dir, "app.css");
    const sample = join(dir, "sample.html");
    const out = join(dir, "out.css");
    try {
      writeFileSync(sample, '<div class="bg-primary text-primary-foreground hover-elevate transition-none">ok</div>', "utf8");
      const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
      writeFileSync(
        input,
        [
          `@import "${twEntry}";`,
          `@import "${join(REPO_ROOT, "packages/ui/src/styles/theme.css").replace(/\\/g, "/")}";`,
          "@layer base { :root { --primary: 221.2 83.2% 53.3%; } }",
          `@source "${sample.replace(/\\/g, "/")}";`,
        ].join("\n"),
        "utf8"
      );
      execFileSync(TAILWIND_BIN, ["-i", input, "-o", out], {
        cwd: REPO_ROOT,
        stdio: "pipe",
        encoding: "utf8",
      });
      const css = readFileSync(out, "utf8");
      const order = effectiveLayerOrder(css);
      const utilRank = order.indexOf("utilities");
      expect(utilRank).toBeGreaterThan(order.indexOf("components"));
      expect(order.slice(utilRank + 1)).toEqual([]);

      // Both Abeta's default --primary and the host override must reside inside @layer base,
      // with the host override appearing after Abeta's default so source order lets host win.
      const abetaPrimaryIdx = css.indexOf("--primary: 142.1 76.2% 24%");
      const hostPrimaryIdx = css.indexOf("--primary: 221.2 83.2% 53.3%");
      expect(abetaPrimaryIdx).toBeGreaterThan(0);
      expect(hostPrimaryIdx).toBeGreaterThan(abetaPrimaryIdx);
      expect(css.slice(0, abetaPrimaryIdx)).toContain("@layer base {");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("places a host utility class after .hover-elevate inside @layer utilities in compiled CSS", () => {
    const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-util-"));
    const input = join(dir, "app.css");
    const sample = join(dir, "sample.html");
    const out = join(dir, "out.css");
    try {
      writeFileSync(sample, '<div class="hover-elevate transition-none bg-accent p-4">ok</div>', "utf8");
      const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
      writeFileSync(
        input,
        [
          `@import "${twEntry}";`,
          '@theme { --color-accent: oklch(0.65 0.2 30); }',
          `@import "${join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css").replace(/\\/g, "/")}";`,
          `@source "${sample.replace(/\\/g, "/")}";`,
        ].join("\n"),
        "utf8"
      );
      execFileSync(TAILWIND_BIN, ["-i", input, "-o", out], {
        cwd: REPO_ROOT,
        stdio: "pipe",
        encoding: "utf8",
      });
      const css = readFileSync(out, "utf8");
      expect(css).not.toMatch(/@layer\s+abeta-ui\s*\{/);
      const order = effectiveLayerOrder(css);
      const utilRank = order.indexOf("utilities");
      expect(order.indexOf("components")).toBeGreaterThanOrEqual(0);
      expect(utilRank).toBeGreaterThan(order.indexOf("components"));
      expect(order.slice(utilRank + 1)).toEqual([]);
      const compIdx = css.indexOf("@layer components {");
      const utilIdx = css.indexOf("@layer utilities {");
      expect(compIdx).toBeGreaterThanOrEqual(0);
      expect(utilIdx).toBeGreaterThanOrEqual(0);
      expect(css.slice(compIdx)).toContain(".hover-elevate");
      expect(css.slice(utilIdx, compIdx)).toContain("transition-property: none");
      expect(css).toContain("oklch(0.65 0.2 30)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hoists all @property rules to top-level CSS outside @layer abeta-ui / @layer react-libs", () => {
    // Compile the real standalone Tailwind v4 bundle and run the exact build-css hoisting pipeline
    const rawMinified = compileCss(join(REPO_ROOT, "packages/ui/src/styles/tailwind-bundle.css"));
    const wrapped = hoistAtPropertyAndWrapLayer(rawMinified, "abeta-ui");

    expect(wrapped).toContain("@layer abeta-ui {");
    expect(hasNestedAtPropertyRule(wrapped)).toBe(false);

    // Every @property declaration must appear BEFORE @layer abeta-ui { at brace depth 0
    const layerStartIdx = wrapped.indexOf("@layer abeta-ui {");
    expect(layerStartIdx).toBeGreaterThan(0);
    expect(wrapped.slice(0, layerStartIdx)).toMatch(/@property\s+--/);
    const insideLayer = wrapped.slice(layerStartIdx);
    expect(insideLayer).not.toMatch(/@property\s+--/);

    // Verify helper actively fails on invalid nested @property inside @layer
    const invalidCss = '@layer abeta-ui { @property --tw-bad { syntax: "*"; inherits: false; } }';
    expect(hasNestedAtPropertyRule(invalidCss)).toBe(true);

    // Also verify built dist/style.css artifacts on disk when present
    for (const rel of ["packages/ui/dist/style.css", "dist/style.css"]) {
      const full = join(REPO_ROOT, rel);
      if (existsSync(full)) {
        const built = readFileSync(full, "utf8");
        expect(hasNestedAtPropertyRule(built), `${rel} must never nest @property inside @layer`).toBe(false);
      }
    }
  });

  it("uses @theme default inline in tokens-base.css so host semantic @theme tokens win regardless of import order", () => {
    const uiTokens = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css"), "utf8");
    expect(uiTokens).not.toMatch(/@theme\s+inline\s*\{/);
    expect(uiTokens).toMatch(/@theme\s+default\s+inline\s*\{/);

    const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-theme-default-"));
    const input = join(dir, "app.css");
    const sample = join(dir, "sample.html");
    const out = join(dir, "out.css");
    try {
      writeFileSync(sample, '<div class="bg-primary text-primary-foreground bg-background">ok</div>', "utf8");
      const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
      writeFileSync(
        input,
        [
          `@import "${twEntry}";`,
          // Host defines semantic @theme tokens BEFORE importing tokens-base.css
          "@theme { --color-primary: oklch(0.58 0.22 260); --color-background: #fafafa; }",
          `@import "${join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css").replace(/\\/g, "/")}";`,
          `@source "${sample.replace(/\\/g, "/")}";`,
        ].join("\n"),
        "utf8"
      );
      execFileSync(TAILWIND_BIN, ["-i", input, "-o", out], {
        cwd: REPO_ROOT,
        stdio: "pipe",
        encoding: "utf8",
      });
      const css = readFileSync(out, "utf8");
      // Host @theme tokens MUST win even though tokens-base.css was imported afterwards
      expect(css).toContain("oklch(0.58 0.22 260)");
      expect(css).toContain("#fafafa");
      expect(css).not.toMatch(/\.bg-primary\s*\{[^}]*var\(--abeta-primary\)/);
      expect(css).not.toMatch(/\.bg-background\s*\{[^}]*var\(--abeta-surface\)/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("excludes .animate-spin from prefers-reduced-motion 0.01ms freeze while applying calm 2.5s cadence across tokens-base.css and theme.css", () => {
    const uiTokens = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css"), "utf8");
    const rootTokens = readFileSync(join(REPO_ROOT, "src/styles/tokens-base.css"), "utf8");
    const uiTheme = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/theme.css"), "utf8");
    const rootTheme = readFileSync(join(REPO_ROOT, "src/styles/theme.css"), "utf8");
    expect(rootTokens).toBe(uiTokens);
    expect(rootTheme).toBe(uiTheme);

    for (const [label, css] of [
      ["tokens-base.css", uiTokens],
      ["theme.css", uiTheme],
    ] as const) {
      const mediaIdx = css.indexOf("@media (prefers-reduced-motion: reduce)");
      expect(mediaIdx, `${label} must define prefers-reduced-motion`).toBeGreaterThan(-1);
      const openIdx = css.indexOf("{", mediaIdx);
      const closeIdx = css.indexOf("\n  }", openIdx);
      const reducedMotionBlock = css.slice(openIdx, closeIdx);
      expect(reducedMotionBlock).toContain("*:not(.animate-spin)");
      expect(reducedMotionBlock).toContain("animation-duration: 0.01ms !important");
      expect(reducedMotionBlock).toContain(".animate-spin");
      expect(reducedMotionBlock).toContain("animation-duration: 2.5s !important");
      const trimmedLines = reducedMotionBlock.split(/\r?\n/).map((line) => line.trim());
      expect(trimmedLines).not.toContain("*,");
    }

    const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-reduced-motion-"));
    const input = join(dir, "app.css");
    const sample = join(dir, "sample.html");
    const out = join(dir, "out.css");
    try {
      writeFileSync(sample, '<div class="animate-spin animate-pulse">loading</div>', "utf8");
      const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
      writeFileSync(
        input,
        [
          `@import "${twEntry}";`,
          `@import "${join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css").replace(/\\/g, "/")}";`,
          `@source "${sample.replace(/\\/g, "/")}";`,
        ].join("\n"),
        "utf8"
      );
      execFileSync(TAILWIND_BIN, ["-i", input, "-o", out], {
        cwd: REPO_ROOT,
        stdio: "pipe",
        encoding: "utf8",
      });
      const css = readFileSync(out, "utf8");
      expect(css).toContain(".animate-spin");
      expect(css).toContain("*:not(.animate-spin)");
      expect(css).toContain("2.5s");
      expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

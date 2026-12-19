import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd());
const TAILWIND_BIN = join(REPO_ROOT, "node_modules", ".bin", "tailwindcss");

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

function firstLayerOrderStatement(css: string): string {
  for (const line of css.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("@layer ") && trimmed.endsWith(";") && trimmed.includes(",")) {
      return trimmed.slice("@layer ".length, -1).trim();
    }
  }
  return "";
}

describe("Tailwind CSS v4.3 @layer order & host-token overrides (UP-15)", () => {
  it("keeps @layer utilities above components when tokens-base.css is imported AFTER tailwindcss (oklch host)", () => {
    const css = compileCss(join(REPO_ROOT, "examples", "host-tokens-oklch.css"));
    const order = firstLayerOrderStatement(css);
    expect(order).not.toBe("");
    const layers = order.split(",").map((s) => s.trim());
    expect(layers.indexOf("base")).toBeGreaterThanOrEqual(0);
    expect(layers.indexOf("components")).toBeGreaterThan(layers.indexOf("base"));
    expect(layers.indexOf("utilities")).toBeGreaterThan(layers.indexOf("components"));

    // No rule block may be emitted in `@layer abeta-ui {` (would land after utilities in post-import order).
    expect(css).not.toMatch(/@layer\s+abeta-ui\s*\{/);
    expect(css).toContain(".hover-elevate");
    // Host oklch `--color-accent` overrides `@theme default inline`.
    expect(css).toContain("oklch(0.62 0.21 25)");
    expect(css).toContain("--abeta-accent-hover");
  });

  it("locks canonical layer order and preserves hex host overrides when tokens-base.css precedes tailwindcss", () => {
    const css = compileCss(join(REPO_ROOT, "examples", "host-tokens-hex.css"));
    const order = firstLayerOrderStatement(css);
    const layers = order.split(",").map((s) => s.trim());
    expect(layers.indexOf("theme")).toBe(0);
    expect(layers.indexOf("base")).toBeGreaterThan(layers.indexOf("theme"));
    expect(layers.indexOf("components")).toBeGreaterThan(layers.indexOf("abeta-ui"));
    expect(layers.indexOf("utilities")).toBeGreaterThan(layers.indexOf("components"));
    expect(css).not.toMatch(/@layer\s+abeta-ui\s*\{/);
    expect(css).toContain("#e11d48");
    expect(css).toContain("#0f766e");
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
      // Cascade layer precedence is locked by the first @layer order statement (even when
      // @layer components { ... } appears later in source order after @import "tailwindcss";).
      const layers = firstLayerOrderStatement(css).split(",").map((s) => s.trim());
      expect(layers.indexOf("components")).toBeGreaterThanOrEqual(0);
      expect(layers.indexOf("utilities")).toBeGreaterThan(layers.indexOf("components"));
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
});

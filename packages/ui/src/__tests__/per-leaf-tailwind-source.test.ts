import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd());
const UI_DIST_DIR = join(REPO_ROOT, "packages/ui/dist");
const LEAVES_DIR = join(UI_DIST_DIR, "leaves");
const TAILWIND_BIN = join(REPO_ROOT, "node_modules", ".bin", "tailwindcss");
const TOKENS_BASE_CSS_PATH = join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css");

function compileWithSources(sources: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-leaf-"));
  const inputPath = join(dir, "app.css");
  const outPath = join(dir, "out.css");
  try {
    const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
    const lines = [
      `@import "${twEntry}" source(none);`,
      `@import "${TOKENS_BASE_CSS_PATH.replace(/\\/g, "/")}";`,
      ...sources.map((src) => `@source "${src.replace(/\\/g, "/")}";`),
    ];
    writeFileSync(inputPath, `${lines.join("\n")}\n`, "utf8");
    execFileSync(TAILWIND_BIN, ["-i", inputPath, "-o", outPath, "--minify"], {
      cwd: REPO_ROOT,
      stdio: "pipe",
      encoding: "utf8",
    });
    return readFileSync(outPath, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("@abeta.dev/ui per-leaf dist/leaves/<leaf>/ Tailwind v4 @source isolation", () => {
  const hasCompiledLeaves = existsSync(join(LEAVES_DIR, "pdf-canvas/index.js"));

  it.skipIf(!hasCompiledLeaves)(
    "emits self-contained leaf bundles with zero relative JS sibling imports",
    () => {
      const leafDirs = readdirSync(LEAVES_DIR, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);

      expect(leafDirs.length).toBeGreaterThanOrEqual(132);
      expect(leafDirs).toContain("pdf-canvas");
      expect(leafDirs).toContain("error-state");
      expect(leafDirs).toContain("range-slider");
      expect(leafDirs).toContain("dropdown-menu");
      expect(leafDirs).toContain("alert-dialog");
      expect(leafDirs).toContain("context-menu");
      expect(leafDirs).toContain("menubar");
      expect(leafDirs).toContain("navigation-menu");
      expect(leafDirs).toContain("hover-card");
      expect(leafDirs).toContain("scroll-area");
      expect(leafDirs).toContain("sidebar");
      expect(leafDirs).toContain("input-otp");
      expect(leafDirs).toContain("resizable");
      expect(leafDirs).toContain("sonner");
      expect(leafDirs).toContain("alert");
      expect(leafDirs).toContain("pagination");

      const relativeImportRe = /(?:from\s+|import\s+)['"](\.[^'"]+)['"]/g;
      const relativeRequireRe = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
      for (const leaf of leafDirs) {
        const jsPath = join(LEAVES_DIR, leaf, "index.js");
        const cjsPath = join(LEAVES_DIR, leaf, "index.cjs");
        expect(existsSync(jsPath), `Missing ${leaf}/index.js`).toBe(true);
        expect(existsSync(cjsPath), `Missing ${leaf}/index.cjs`).toBe(true);
        const jsContent = readFileSync(jsPath, "utf8");
        const cjsContent = readFileSync(cjsPath, "utf8");
        const relMatches = [...jsContent.matchAll(relativeImportRe)].map((m) => m[1]);
        const relCjsMatches = [...cjsContent.matchAll(relativeRequireRe)].map((m) => m[1]);
        expect(relMatches, `${leaf}/index.js should not import relative sibling chunks`).toEqual([]);
        expect(relCjsMatches, `${leaf}/index.cjs should not require relative sibling chunks`).toEqual([]);
      }
    }
  );

  it.skipIf(!hasCompiledLeaves)(
    "scans ONLY the targeted leaf directory under Tailwind v4 without pulling sibling barrel/sidebar CSS",
    () => {
      const baselineCss = compileWithSources([]);
      const pdfCanvasCss = compileWithSources([join(LEAVES_DIR, "pdf-canvas")]);
      const errorStateCss = compileWithSources([join(LEAVES_DIR, "error-state")]);
      const dropdownMenuCss = compileWithSources([join(LEAVES_DIR, "dropdown-menu")]);
      const wholeDistCss = compileWithSources([UI_DIST_DIR]);

      // Leaf CSS must include the leaf's real utility classes
      expect(pdfCanvasCss).toContain("max-h-\\[70vh\\]");
      expect(pdfCanvasCss).toContain("animate-spin");
      expect(pdfCanvasCss).toContain("bg-muted\\/20");
      expect(errorStateCss).toContain("rounded-2xl");
      expect(errorStateCss).toContain("max-w-md");
      expect(dropdownMenuCss).toContain("min-w-\\[8rem\\]");

      // Leaf CSS must NOT pull unrelated barrel/sidebar utilities from sibling bundles
      expect(pdfCanvasCss).not.toContain("sidebar-width");
      expect(errorStateCss).not.toContain("sidebar-width");
      expect(dropdownMenuCss).not.toContain("sidebar-width");
      expect(wholeDistCss).toContain("sidebar-width");

      // Per-leaf delta must stay tiny relative to full-dist scan
      const pdfDelta = pdfCanvasCss.length - baselineCss.length;
      const wholeDelta = wholeDistCss.length - baselineCss.length;
      expect(pdfDelta).toBeGreaterThan(1024);
      expect(pdfDelta).toBeLessThan(20 * 1024);
      expect(wholeDelta).toBeGreaterThan(pdfDelta * 5);
    }
  );
});

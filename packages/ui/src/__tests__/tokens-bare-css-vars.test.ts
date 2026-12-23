import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd());
const TAILWIND_BIN = join(REPO_ROOT, "node_modules", ".bin", "tailwindcss");
const THEME_CSS_PATH = join(REPO_ROOT, "packages/ui/src/styles/theme.css");
const TOKENS_BASE_CSS_PATH = join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css");

function stripCssComments(css: string): string {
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

function extractDefinedVars(css: string): Set<string> {
  const vars = new Set<string>();
  for (const segment of stripCssComments(css).split(/[;{}]/)) {
    const trimmed = segment.trim();
    if (!trimmed.startsWith("--")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 2) continue;
    const name = trimmed.slice(0, colonIdx).trim();
    if (/^--[a-zA-Z0-9_-]+$/.test(name)) {
      vars.add(name);
    }
  }
  return vars;
}

function collectFiles(dir: string, exts: readonly string[]): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "__tests__") {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
      continue;
    }
    if (
      exts.some((ext) => entry.name.endsWith(ext)) &&
      !entry.name.includes(".test.") &&
      !entry.name.includes(".stories.")
    ) {
      results.push(full);
    }
  }
  return results;
}

function compileSampleWithStylesheet(
  stylesheetPath: string,
  sampleMarkup: string,
  hostThemeBlock = ""
): string {
  const dir = mkdtempSync(join(tmpdir(), "abeta-tw4-tokens-"));
  const samplePath = join(dir, "sample.tsx");
  const inputPath = join(dir, "app.css");
  const outPath = join(dir, "out.css");
  try {
    writeFileSync(samplePath, sampleMarkup, "utf8");
    const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
    writeFileSync(
      inputPath,
      [
        `@import "${twEntry}" source(none);`,
        hostThemeBlock,
        `@import "${stylesheetPath.replace(/\\/g, "/")}";`,
        `@source "${samplePath.replace(/\\/g, "/")}";`,
      ]
        .filter(Boolean)
        .join("\n"),
      "utf8"
    );
    execFileSync(TAILWIND_BIN, ["-i", inputPath, "-o", outPath], {
      cwd: REPO_ROOT,
      stdio: "pipe",
      encoding: "utf8",
    });
    return readFileSync(outPath, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("tokens-base.css compatibility — no undefined bare CSS variables in UI components", () => {
  const themeCss = readFileSync(THEME_CSS_PATH, "utf8");
  const tokensBaseCss = readFileSync(TOKENS_BASE_CSS_PATH, "utf8");
  const themeVars = extractDefinedVars(themeCss);
  const tokensBaseVars = extractDefinedVars(tokensBaseCss);

  // Bare tokens defined ONLY in theme.css (missing when host imports tokens-base.css)
  const themeOnlyBareVars = new Set<string>(
    [...themeVars].filter((name) => !tokensBaseVars.has(name))
  );

  it("identifies bare theme.css-only variables missing from tokens-base.css and confirms semantic equivalents exist in both", () => {
    for (const bare of [
      "--border",
      "--primary",
      "--primary-foreground",
      "--radius",
      "--ring",
      "--background",
      "--foreground",
      "--sidebar-border",
      "--sidebar-accent",
    ]) {
      expect(themeOnlyBareVars.has(bare), `${bare} should be theme.css-only`).toBe(true);
    }

    for (const semantic of [
      "--color-border",
      "--color-primary",
      "--color-primary-foreground",
      "--radius-lg",
      "--radius-md",
      "--color-ring",
      "--color-background",
      "--color-foreground",
      "--color-sidebar-border",
      "--color-sidebar-accent",
    ]) {
      expect(themeVars.has(semantic), `${semantic} must be defined in theme.css`).toBe(true);
      expect(tokensBaseVars.has(semantic), `${semantic} must be defined in tokens-base.css`).toBe(
        true
      );
    }
  });

  it("forbids undefined bare theme.css-only CSS variables and --spacing-4 across all UI & workspace component source files", () => {
    const scanRoots = [
      join(REPO_ROOT, "packages/ui/src"),
      join(REPO_ROOT, "src/components/ui"),
      join(REPO_ROOT, "packages/talent/src"),
      join(REPO_ROOT, "packages/auth/src"),
      join(REPO_ROOT, "packages/india/src"),
      join(REPO_ROOT, "packages/push/src"),
    ];
    const violations: string[] = [];

    for (const root of scanRoots) {
      for (const filePath of collectFiles(root, [".ts", ".tsx"])) {
        const content = readFileSync(filePath, "utf8");
        const rel = relative(REPO_ROOT, filePath).replace(/\\/g, "/");
        for (const match of content.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
          const varName = match[1];
          if (!varName) continue;
          if (themeOnlyBareVars.has(varName) || varName === "--spacing-4") {
            violations.push(`${rel}: ${varName}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("guards component stylesheet token usage in calendar.css through --color-* / --abeta-* before theme.css fallbacks", () => {
    const uiCal = readFileSync(join(REPO_ROOT, "packages/ui/src/core/calendar.css"), "utf8");
    const rootCal = readFileSync(join(REPO_ROOT, "src/components/ui/core/calendar.css"), "utf8");

    expect(rootCal).toBe(uiCal);
    // Unguarded top-level `hsl(var(--primary...))` must not appear outside a semantic var(--color-*, var(--abeta-*, ...)) chain
    const strippedGuarded = uiCal
      .replaceAll("var(--color-primary, var(--abeta-primary, hsl(var(--primary))))", "")
      .replaceAll(
        "var(--color-primary-foreground, var(--abeta-primary-foreground, hsl(var(--primary-foreground))))",
        ""
      );
    expect(strippedGuarded).not.toMatch(/var\(\s*--primary(?:-foreground)?\b/);
  });

  it("verifies built packages/ui/dist JS & CJS bundles do not reference undefined bare CSS variables", () => {
    const distDir = join(REPO_ROOT, "packages/ui/dist");
    if (!existsSync(distDir)) return;

    const violations: string[] = [];
    const scanDistDir = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDistDir(full);
          continue;
        }
        if (!entry.isFile() || (!entry.name.endsWith(".js") && !entry.name.endsWith(".cjs"))) {
          continue;
        }
        const rel = relative(REPO_ROOT, full).replace(/\\/g, "/");
        const content = readFileSync(full, "utf8");
        for (const match of content.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
          const varName = match[1];
          if (!varName) continue;
          if (themeOnlyBareVars.has(varName) || varName === "--spacing-4") {
            violations.push(`${rel}: ${varName}`);
          }
        }
      }
    };
    scanDistDir(distDir);

    expect(violations).toEqual([]);
  });

  it("compiles fixed UI utility classes cleanly under tokens-base.css, theme.css, and host @theme overrides (including scoped .dark shadow inlining)", () => {
    const markup = `
      <div class="
        sm:shadow-[1px_0_0_0] sm:shadow-border
        hover:shadow-[0_0_0_3px] hover:shadow-primary/15
        rounded-[calc(var(--radius-lg)-5px)]
        shadow-[0_0_0_1px] shadow-sidebar-border
        hover:shadow-sidebar-accent
        shadow-[0_0_8px] shadow-primary
        group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+var(--spacing)*4)]
        group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+var(--spacing)*4+2px)]
      "></div>
    `;

    const tokensCss = compileSampleWithStylesheet(TOKENS_BASE_CSS_PATH, markup);
    expect(tokensCss).toContain("--radius-lg: var(--abeta-radius);");
    expect(tokensCss).toContain("--spacing: 0.25rem;");

    const utilitiesIdx = tokensCss.indexOf("@layer utilities");
    expect(utilitiesIdx).toBeGreaterThan(0);
    const utilitiesSlice = tokensCss.slice(utilitiesIdx);
    // Native Tailwind v4 shadow utilities inline --abeta-* directly per element (safe in scoped .dark containers)
    expect(utilitiesSlice).toContain("--tw-shadow-color: var(--abeta-border);");
    expect(utilitiesSlice).toContain("--tw-shadow-color: var(--abeta-primary);");
    expect(utilitiesSlice).toContain("--tw-shadow-color: var(--abeta-sidebar-border);");
    expect(utilitiesSlice).toContain("--tw-shadow-color: var(--abeta-sidebar-accent);");
    expect(utilitiesSlice).toContain("calc(var(--sidebar-width-icon) + var(--spacing) * 4 + 2px)");
    for (const forbidden of [
      "var(--border)",
      "var(--primary)",
      "var(--radius)",
      "var(--sidebar-border)",
      "var(--sidebar-accent)",
      "var(--spacing-4)",
    ]) {
      expect(utilitiesSlice).not.toContain(forbidden);
    }

    const themeCompiled = compileSampleWithStylesheet(THEME_CSS_PATH, markup);
    expect(themeCompiled).toContain("--radius-lg: var(--radius);");
    const themeUtilitiesSlice = themeCompiled.slice(themeCompiled.indexOf("@layer utilities"));
    expect(themeUtilitiesSlice).toContain("--tw-shadow-color: hsl(var(--border));");
    expect(themeUtilitiesSlice).toContain("--tw-shadow-color: hsl(var(--primary));");
    expect(themeUtilitiesSlice).toContain("--tw-shadow-color: hsl(var(--sidebar-border));");
    expect(themeUtilitiesSlice).toContain("--tw-shadow-color: hsl(var(--sidebar-accent));");

    const hostOverrideCompiled = compileSampleWithStylesheet(
      TOKENS_BASE_CSS_PATH,
      markup,
      "@theme { --color-border: #d1d5db; --color-primary: oklch(0.58 0.22 260); --radius-lg: 0.75rem; }"
    );
    expect(hostOverrideCompiled).toContain("--tw-shadow-color: #d1d5db;");
    expect(hostOverrideCompiled).toContain("--tw-shadow-color: oklch(0.58 0.22 260);");
    expect(hostOverrideCompiled).toContain("--radius-lg: 0.75rem;");
  });
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(process.cwd());
const TAILWIND_BIN = join(REPO_ROOT, "node_modules", ".bin", "tailwindcss");

const ACCENT_SURFACE_CLASS_RE =
  /(?:^|[\s"'`:])(?:bg-accent(?=$|[\s"'`/])|text-accent-foreground(?=$|[\s"'`/]))/g;

function collectComponentSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "__tests__" || entry === "styles") continue;
      collectComponentSourceFiles(full, acc);
      continue;
    }
    if (
      (entry.endsWith(".ts") || entry.endsWith(".tsx")) &&
      !entry.endsWith(".test.ts") &&
      !entry.endsWith(".test.tsx") &&
      !entry.endsWith(".stories.ts") &&
      !entry.endsWith(".stories.tsx")
    ) {
      acc.push(full);
    }
  }
  return acc;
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

function extractCssSelectorBlock(css: string, selector: string): string {
  const clean = stripCssBlockComments(css);
  const needle = `${selector} {`;
  const start = clean.indexOf(needle);
  if (start === -1) {
    throw new Error(`Selector block "${selector}" not found`);
  }
  const openBrace = start + selector.length + 1;
  let depth = 1;
  let i = openBrace + 1;
  while (i < clean.length && depth > 0) {
    const ch = clean.charAt(i);
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    i += 1;
  }
  return clean.slice(openBrace + 1, i - 1);
}

function parseHslToken(cssBlock: string, tokenName: string): [number, number, number] {
  const prefix = `${tokenName}:`;
  const idx = cssBlock.indexOf(prefix);
  if (idx === -1) {
    throw new Error(`Token ${tokenName} not found in CSS block`);
  }
  const end = cssBlock.indexOf(";", idx + prefix.length);
  const rawValue = (
    end === -1 ? cssBlock.slice(idx + prefix.length) : cssBlock.slice(idx + prefix.length, end)
  )
    .trim()
    .replace(/^hsl\(/, "")
    .replace(/\)$/, "")
    .trim();
  const parts = rawValue.split(" ").filter(Boolean);
  if (parts.length !== 3 || !parts[1]?.endsWith("%") || !parts[2]?.endsWith("%")) {
    throw new Error(`Token ${tokenName} value "${rawValue}" is not a valid HSL color`);
  }
  const h = Number(parts[0]);
  const s = Number(parts[1].slice(0, -1));
  const l = Number(parts[2].slice(0, -1));
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) {
    throw new Error(`Token ${tokenName} value "${rawValue}" has non-numeric HSL channels`);
  }
  return [h, s, l];
}

function compileInlineTailwindCss(cssBody: string, sampleHtml: string): string {
  const dir = mkdtempSync(join(tmpdir(), "abeta-accent-hover-"));
  const inputPath = join(dir, "app.css");
  const samplePath = join(dir, "sample.html");
  const outPath = join(dir, "out.css");
  try {
    writeFileSync(samplePath, sampleHtml, "utf8");
    const twEntry = join(REPO_ROOT, "node_modules", "tailwindcss", "index.css").replace(/\\/g, "/");
    writeFileSync(
      inputPath,
      [`@import "${twEntry}";`, cssBody, `@source "${samplePath.replace(/\\/g, "/")}";`].join("\n"),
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

function hslToRelativeLuminance(h: number, sPercent: number, lPercent: number): number {
  const s = sPercent / 100;
  const l = lPercent / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) {
    [r1, g1, b1] = [c, x, 0];
  } else if (h < 120) {
    [r1, g1, b1] = [x, c, 0];
  } else if (h < 180) {
    [r1, g1, b1] = [0, c, x];
  } else if (h < 240) {
    [r1, g1, b1] = [0, x, c];
  } else if (h < 300) {
    [r1, g1, b1] = [x, 0, c];
  } else {
    [r1, g1, b1] = [c, 0, x];
  }
  const linearize = (channel: number): number =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  const r = linearize(r1 + m);
  const g = linearize(g1 + m);
  const b = linearize(b1 + m);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatioFromHsl(
  bg: [number, number, number],
  fg: [number, number, number]
): number {
  const l1 = hslToRelativeLuminance(bg[0], bg[1], bg[2]);
  const l2 = hslToRelativeLuminance(fg[0], fg[1], fg[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("@abeta.dev/ui accent-hover token migration & WCAG AA contrast isolation", () => {
  it("contains zero bg-accent or text-accent-foreground hover/surface classes across all workspace UI source trees", () => {
    const scanRoots = [
      join(REPO_ROOT, "packages", "ui", "src"),
      join(REPO_ROOT, "src", "components", "ui"),
      join(REPO_ROOT, "packages", "talent", "src"),
      join(REPO_ROOT, "packages", "auth", "src"),
      join(REPO_ROOT, "packages", "india", "src"),
      join(REPO_ROOT, "packages", "push", "src"),
    ];
    const violations: string[] = [];

    for (const root of scanRoots) {
      for (const file of collectComponentSourceFiles(root)) {
        const content = readFileSync(file, "utf8");
        const lines = content.split("\n");
        lines.forEach((line, idx) => {
          if (ACCENT_SURFACE_CLASS_RE.test(line)) {
            violations.push(`${relative(REPO_ROOT, file)}:${idx + 1}: ${line.trim()}`);
          }
          ACCENT_SURFACE_CLASS_RE.lastIndex = 0;
        });
      }
    }

    expect(violations).toEqual([]);
  });

  it("uses bg-abeta-accent-hover across all migrated UI components (including shared menu-styles)", () => {
    const migratedFiles = [
      "packages/ui/src/core/calendar.tsx",
      "packages/ui/src/core/item.tsx",
      "packages/ui/src/feedback/expiry-alert-strip.tsx",
      "packages/ui/src/forms/multi-select.tsx",
      "packages/ui/src/forms/select.tsx",
      "packages/ui/src/forms/toggle.tsx",
      "packages/ui/src/navigation/menubar.tsx",
      "packages/ui/src/navigation/navigation-menu.tsx",
      "packages/ui/src/overlays/command.tsx",
      "packages/ui/src/overlays/dialog.tsx",
      "packages/ui/src/overlays/menu-styles.ts",
    ];

    for (const relPath of migratedFiles) {
      const content = readFileSync(join(REPO_ROOT, relPath), "utf8");
      expect(content, `${relPath} should use bg-abeta-accent-hover`).toContain(
        "bg-abeta-accent-hover"
      );
    }

    for (const menuFile of [
      "packages/ui/src/overlays/context-menu.tsx",
      "packages/ui/src/overlays/dropdown-menu.tsx",
      "packages/ui/src/navigation/menubar.tsx",
    ]) {
      const content = readFileSync(join(REPO_ROOT, menuFile), "utf8");
      expect(content, `${menuFile} should consume shared menu-styles`).toContain("menu-styles");
    }
  });

  it("defines --color-abeta-accent-hover and --color-abeta-accent-hover-foreground in both theme.css and tokens-base.css (with root sync)", () => {
    const uiTheme = readFileSync(join(REPO_ROOT, "packages/ui/src/styles/theme.css"), "utf8");
    const rootTheme = readFileSync(join(REPO_ROOT, "src/styles/theme.css"), "utf8");
    const uiTokens = readFileSync(
      join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css"),
      "utf8"
    );
    const rootTokens = readFileSync(join(REPO_ROOT, "src/styles/tokens-base.css"), "utf8");

    expect(rootTheme).toBe(uiTheme);
    expect(rootTokens).toBe(uiTokens);

    for (const [label, css] of [
      ["theme.css", uiTheme],
      ["tokens-base.css", uiTokens],
    ]) {
      expect(css, `${label} must map --color-abeta-accent-hover`).toMatch(
        /--color-abeta-accent-hover\s*:/
      );
      expect(css, `${label} must map --color-abeta-accent-hover-foreground`).toMatch(
        /--color-abeta-accent-hover-foreground\s*:/
      );
    }

    // Verify WCAG AA (>= 4.5:1) contrast on default light & dark hover surface pairs in both stylesheets
    const lightTokensBlock = extractCssSelectorBlock(uiTokens, ":root");
    const darkTokensBlock = extractCssSelectorBlock(uiTokens, ".dark");
    expect(
      contrastRatioFromHsl(
        parseHslToken(lightTokensBlock, "--abeta-accent-hover"),
        parseHslToken(lightTokensBlock, "--abeta-accent-hover-foreground")
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatioFromHsl(
        parseHslToken(darkTokensBlock, "--abeta-accent-hover"),
        parseHslToken(darkTokensBlock, "--abeta-accent-hover-foreground")
      )
    ).toBeGreaterThanOrEqual(4.5);

    const lightThemeBlock = extractCssSelectorBlock(uiTheme, ":root");
    const darkThemeBlock = extractCssSelectorBlock(uiTheme, ".dark");
    expect(
      contrastRatioFromHsl(
        parseHslToken(lightThemeBlock, "--accent"),
        parseHslToken(lightThemeBlock, "--accent-foreground")
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatioFromHsl(
        parseHslToken(darkThemeBlock, "--accent"),
        parseHslToken(darkThemeBlock, "--accent-foreground")
      )
    ).toBeGreaterThanOrEqual(4.5);

    // Verify WCAG 2.2 AA (>= 3:1) focus-visible ring contrast on abeta-accent-hover across Light, Dark, and .theme-orange
    expect(
      contrastRatioFromHsl(
        parseHslToken(lightTokensBlock, "--abeta-accent-hover"),
        parseHslToken(lightTokensBlock, "--abeta-ring")
      )
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatioFromHsl(
        parseHslToken(darkTokensBlock, "--abeta-accent-hover"),
        parseHslToken(darkTokensBlock, "--abeta-ring")
      )
    ).toBeGreaterThanOrEqual(3);
    const orangeLightBlock = extractCssSelectorBlock(uiTheme, ".theme-orange");
    const orangeDarkBlock = extractCssSelectorBlock(uiTheme, ".theme-orange.dark");
    expect(
      contrastRatioFromHsl(
        parseHslToken(lightThemeBlock, "--accent"),
        parseHslToken(orangeLightBlock, "--ring")
      )
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatioFromHsl(
        parseHslToken(darkThemeBlock, "--accent"),
        parseHslToken(orangeDarkBlock, "--ring")
      )
    ).toBeGreaterThanOrEqual(3);

    // Calendar day button must use high-contrast semantic focus-visible:ring-ring (never low-contrast ring-primary/30)
    const calendarSrc = readFileSync(join(REPO_ROOT, "packages/ui/src/core/calendar.tsx"), "utf8");
    expect(calendarSrc).toContain("focus-visible:ring-2 focus-visible:ring-ring");
    expect(calendarSrc).not.toContain("ring-primary/30");
  });

  it("isolates bg-abeta-accent-hover from saturated host --color-accent overrides in compiled Tailwind v4 CSS (tokens-base.css and theme.css)", () => {
    const sample =
      '<div class="hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground bg-abeta-accent-hover/50 bg-accent">ok</div>';

    // 1. tokens-base.css with saturated oklch host --color-accent
    const tokensBasePath = join(REPO_ROOT, "packages/ui/src/styles/tokens-base.css").replace(
      /\\/g,
      "/"
    );
    const tokensCompiled = compileInlineTailwindCss(
      [
        "@theme { --color-accent: oklch(0.62 0.21 25); --color-accent-foreground: #ffffff; }",
        `@import "${tokensBasePath}";`,
      ].join("\n"),
      sample
    );
    expect(tokensCompiled).toMatch(
      /\.hover\\:bg-abeta-accent-hover[^{]*\{[^}]*var\(--abeta-accent-hover\)/
    );
    expect(tokensCompiled).toMatch(
      /\.hover\\:text-abeta-accent-hover-foreground[^{]*\{[^}]*var\(--abeta-accent-hover-foreground\)/
    );
    expect(tokensCompiled).toMatch(
      /\.bg-abeta-accent-hover\\\/50[^{]*\{[^}]*var\(--abeta-accent-hover\)/
    );
    expect(tokensCompiled).not.toMatch(
      /\.hover\\:bg-abeta-accent-hover[^{]*\{[^}]*oklch\(0\.62 0\.21 25\)/
    );
    // Host's own bg-accent still receives the host's saturated brand color
    expect(tokensCompiled).toContain("oklch(0.62 0.21 25)");

    // 2. theme.css with saturated hex host --color-accent
    const themePath = join(REPO_ROOT, "packages/ui/src/styles/theme.css").replace(/\\/g, "/");
    const themeCompiled = compileInlineTailwindCss(
      [
        `@import "${themePath}";`,
        "@theme { --color-accent: #e11d48; --color-accent-foreground: #ffffff; }",
      ].join("\n"),
      sample
    );
    expect(themeCompiled).toMatch(
      /\.hover\\:bg-abeta-accent-hover[^{]*\{[^}]*var\(--abeta-accent-hover,\s*hsl\(var\(--accent\)\)\)/
    );
    expect(themeCompiled).toMatch(
      /\.hover\\:text-abeta-accent-hover-foreground[^{]*\{[^}]*var\(--abeta-accent-hover-foreground,\s*hsl\(var\(--accent-foreground\)\)\)/
    );
    expect(themeCompiled).toMatch(
      /\.bg-abeta-accent-hover\\\/50[^{]*\{[^}]*var\(--abeta-accent-hover,\s*hsl\(var\(--accent\)\)\)/
    );
    expect(themeCompiled).not.toMatch(/\.hover\\:bg-abeta-accent-hover[^{]*\{[^}]*#e11d48/);
  });
});

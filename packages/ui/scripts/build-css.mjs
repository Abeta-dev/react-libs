#!/usr/bin/env node
/**
 * packages/ui/scripts/build-css.mjs
 *
 * Standalone CSS Architecture Build Script for @abeta.dev/ui:
 * 1. Copies src/styles/theme.css -> dist/theme.css for Tailwind CSS v4 consumers.
 * 2. Compiles src/styles/tailwind-bundle.css -> dist/style.css using @tailwindcss/cli with --minify.
 * 3. Appends dist/index.css (extracted by tsup for component styles such as calendar.css) if present.
 * 4. Encapsulates dist/style.css inside @layer abeta-ui { ... }.
 * 5. Verifies dist/style.css and dist/theme.css exist and contain --primary, --background, and flex.
 */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PKG_ROOT = join(__dirname, '..');
const MONOREPO_ROOT = join(PKG_ROOT, '..', '..');
const INPUT_CSS = join(PKG_ROOT, 'src', 'styles', 'tailwind-bundle.css');
const DIST_DIR = join(PKG_ROOT, 'dist');
const OUTPUT_CSS = join(DIST_DIR, 'style.css');
const INDEX_CSS = join(DIST_DIR, 'index.css');
const THEME_CSS = join(PKG_ROOT, 'src', 'styles', 'theme.css');
const OUTPUT_THEME_CSS = join(DIST_DIR, 'theme.css');
const TOKENS_BASE_CSS = join(PKG_ROOT, 'src', 'styles', 'tokens-base.css');
const OUTPUT_TOKENS_BASE_CSS = join(DIST_DIR, 'tokens-base.css');

/**
 * Per CSS Properties and Values API Level 1 & CSS Cascade 5, `@property` rules are
 * ONLY valid at top-level stylesheet scope (never inside `@layer`). Hoists all
 * `@property ... { ... }` rules out to top-level CSS before wrapping remaining rules
 * inside `@layer <layerName> { ... }`.
 */
export function hoistAtPropertyAndWrapLayer(compiledCss, layerName) {
  let charsetPrefix = '';
  let input = compiledCss;
  const charsetMatch = /^\s*(@charset\s+[^;]+;)/i.exec(input);
  if (charsetMatch) {
    charsetPrefix = `${charsetMatch[1]}\n`;
    input = input.slice(charsetMatch[0].length);
  }

  const hoisted = [];
  let remaining = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    if (input[i] === '\\' && i + 1 < len) {
      remaining += input.slice(i, i + 2);
      i += 2;
      continue;
    }

    if (input[i] === '/' && input[i + 1] === '*') {
      const end = input.indexOf('*/', i + 2);
      if (end === -1) {
        remaining += input.slice(i);
        break;
      }
      remaining += input.slice(i, end + 2);
      i = end + 2;
      continue;
    }

    if (input[i] === '"' || input[i] === "'") {
      const quote = input[i];
      let j = i + 1;
      while (j < len) {
        if (input[j] === '\\') {
          j += 2;
          continue;
        }
        if (input[j] === quote || input[j] === '\n' || input[j] === '\r') {
          j += 1;
          break;
        }
        j += 1;
      }
      remaining += input.slice(i, j);
      i = j;
      continue;
    }

    if (
      input[i] === '@' &&
      input.slice(i, i + 9).toLowerCase() === '@property' &&
      /\s/.test(input[i + 9] || '')
    ) {
      let j = i + 9;
      let braceDepth = 0;
      let foundOpen = false;
      while (j < len) {
        const ch = input[j];
        if (ch === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (ch === '/' && input[j + 1] === '*') {
          const end = input.indexOf('*/', j + 2);
          j = end === -1 ? len : end + 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          const q = ch;
          j += 1;
          while (j < len) {
            if (input[j] === '\\') {
              j += 2;
              continue;
            }
            if (input[j] === q || input[j] === '\n' || input[j] === '\r') {
              j += 1;
              break;
            }
            j += 1;
          }
          continue;
        }
        if (ch === '{') {
          braceDepth += 1;
          foundOpen = true;
        } else if (ch === '}') {
          braceDepth -= 1;
          if (foundOpen && braceDepth === 0) {
            j += 1;
            break;
          }
        }
        j += 1;
      }
      hoisted.push(input.slice(i, j).trim());
      i = j;
      continue;
    }

    remaining += input[i];
    i += 1;
  }

  const hoistedBlock = hoisted.length > 0 ? `${hoisted.join('\n')}\n` : '';
  return `${charsetPrefix}${hoistedBlock}@layer ${layerName} {\n${remaining.trim()}\n}\n`;
}

/**
 * Returns `true` if any `@property` at-rule appears at non-zero brace depth (e.g. inside `@layer`).
 */
export function hasNestedAtPropertyRule(css) {
  let depth = 0;
  let i = 0;
  const len = css.length;
  while (i < len) {
    if (css[i] === '\\' && i + 1 < len) {
      i += 2;
      continue;
    }
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    if (css[i] === '"' || css[i] === "'") {
      const quote = css[i];
      i += 1;
      while (i < len) {
        if (css[i] === '\\') {
          i += 2;
          continue;
        }
        if (css[i] === quote || css[i] === '\n' || css[i] === '\r') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (css[i] === '{') {
      depth += 1;
      i += 1;
      continue;
    }
    if (css[i] === '}') {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (
      depth > 0 &&
      css[i] === '@' &&
      css.slice(i, i + 9).toLowerCase() === '@property' &&
      /\s/.test(css[i + 9] || '')
    ) {
      return true;
    }
    i += 1;
  }
  return false;
}

async function buildCss() {
  console.log('🎨 Starting @abeta.dev/ui CSS bundle build...');

  if (!existsSync(DIST_DIR)) {
    mkdirSync(DIST_DIR, { recursive: true });
  }

  // 1. Copy modular theme tokens for Tailwind v4 @source consumers
  if (!existsSync(THEME_CSS)) {
    console.error(`❌ Theme CSS file not found at ${THEME_CSS}`);
    process.exit(1);
  }
  console.log(`🎨 Emitting modular theme tokens ${THEME_CSS} -> ${OUTPUT_THEME_CSS}...`);
  writeFileSync(OUTPUT_THEME_CSS, readFileSync(THEME_CSS, 'utf8'), 'utf8');

  // 1b. Copy collision-free CSS Token Adapter (tokens-base.css)
  if (!existsSync(TOKENS_BASE_CSS)) {
    console.error(`❌ Collision-free token adapter file not found at ${TOKENS_BASE_CSS}`);
    process.exit(1);
  }
  console.log(`🎨 Emitting collision-free token adapter ${TOKENS_BASE_CSS} -> ${OUTPUT_TOKENS_BASE_CSS}...`);
  writeFileSync(OUTPUT_TOKENS_BASE_CSS, readFileSync(TOKENS_BASE_CSS, 'utf8'), 'utf8');

  if (!existsSync(INPUT_CSS)) {
    console.error(`❌ Input CSS file not found at ${INPUT_CSS}`);
    process.exit(1);
  }

  // 2. Run @tailwindcss/cli to build tailwind-bundle.css -> dist/style.css
  const monorepoCli = join(MONOREPO_ROOT, 'node_modules', '.bin', 'tailwindcss');
  const pkgCli = join(PKG_ROOT, 'node_modules', '.bin', 'tailwindcss');
  const cliCommand = existsSync(monorepoCli)
    ? `"${monorepoCli}"`
    : existsSync(pkgCli)
      ? `"${pkgCli}"`
      : 'npx --yes @tailwindcss/cli';

  console.log(`⚡ Compiling ${INPUT_CSS} -> ${OUTPUT_CSS}...`);
  try {
    execSync(`${cliCommand} -i "${INPUT_CSS}" -o "${OUTPUT_CSS}" --minify`, {
      cwd: PKG_ROOT,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
  } catch (error) {
    console.error('❌ Tailwind CLI compilation failed:', error.message);
    process.exit(1);
  }

  // 3. Append dist/index.css if extracted by tsup
  if (existsSync(INDEX_CSS)) {
    console.log('📦 Found dist/index.css, appending extracted styles to dist/style.css...');
    const indexCssContent = readFileSync(INDEX_CSS, 'utf8');
    if (indexCssContent.trim().length > 0) {
      appendFileSync(OUTPUT_CSS, `\n/* Component styles extracted by tsup */\n${indexCssContent}\n`);
    }
  } else {
    console.log('ℹ️  No dist/index.css found to append.');
  }

  // 4. Hoist all @property rules to top-level CSS, then encapsulate remaining rules in @layer abeta-ui
  console.log('🛡️  Hoisting @property rules to top level and encapsulating dist/style.css in @layer abeta-ui...');
  const compiledCss = readFileSync(OUTPUT_CSS, 'utf8');
  const layeredCss = hoistAtPropertyAndWrapLayer(compiledCss, 'abeta-ui');
  writeFileSync(OUTPUT_CSS, layeredCss, 'utf8');

  // 5. Verify dist/style.css and dist/theme.css
  if (!existsSync(OUTPUT_CSS)) {
    console.error(`❌ Output file ${OUTPUT_CSS} does not exist.`);
    process.exit(1);
  }
  if (!existsSync(OUTPUT_THEME_CSS)) {
    console.error(`❌ Output file ${OUTPUT_THEME_CSS} does not exist.`);
    process.exit(1);
  }

  const styleStats = statSync(OUTPUT_CSS);
  const styleSizeKb = (styleStats.size / 1024).toFixed(2);
  const styleContent = readFileSync(OUTPUT_CSS, 'utf8');

  const themeStats = statSync(OUTPUT_THEME_CSS);
  const themeSizeKb = (themeStats.size / 1024).toFixed(2);
  const themeContent = readFileSync(OUTPUT_THEME_CSS, 'utf8');

  if (!styleContent.includes('@layer abeta-ui {')) {
    console.error('❌ Verification failed: dist/style.css is not encapsulated in @layer abeta-ui');
    process.exit(1);
  }

  if (hasNestedAtPropertyRule(styleContent)) {
    console.error('❌ Verification failed: dist/style.css contains invalid @property rule nested inside @layer');
    process.exit(1);
  }

  if (!styleContent.trim().endsWith('}')) {
    console.error('❌ Verification failed: dist/style.css does not properly close the @layer block');
    process.exit(1);
  }

  const styleChecks = ['--primary', '--background', 'flex'];
  const missingStyle = styleChecks.filter((token) => !styleContent.includes(token));
  if (missingStyle.length > 0) {
    console.error(`❌ Verification failed: dist/style.css missing expected tokens/utilities (${missingStyle.join(', ')})`);
    process.exit(1);
  }

  const themeChecks = [
    '--primary',
    '--background',
    '--color-abeta-accent-hover',
    '--color-abeta-accent-hover-foreground',
  ];
  const missingTheme = themeChecks.filter((token) => !themeContent.includes(token));
  if (missingTheme.length > 0) {
    console.error(`❌ Verification failed: dist/theme.css missing expected tokens (${missingTheme.join(', ')})`);
    process.exit(1);
  }

  const tokensBaseContent = readFileSync(OUTPUT_TOKENS_BASE_CSS, 'utf8');
  const tokensBaseChecks = [
    '--abeta-surface',
    '--abeta-accent-hover',
    '--abeta-accent-hover-foreground',
    '--color-abeta-accent-hover',
    '--color-abeta-accent-hover-foreground',
    '--abeta-font-sans',
    '--abeta-chart-1',
  ];
  const missingTokensBase = tokensBaseChecks.filter((token) => !tokensBaseContent.includes(token));
  if (missingTokensBase.length > 0) {
    console.error(`❌ Verification failed: dist/tokens-base.css missing expected adapter tokens (${missingTokensBase.join(', ')})`);
    process.exit(1);
  }
  if (/@theme\s+inline\s*\{/.test(tokensBaseContent)) {
    console.error('❌ Verification failed: dist/tokens-base.css must use `@theme default inline {` so host `@theme` tokens always win regardless of import order!');
    process.exit(1);
  }
  const themeBlockMatch = /@theme\s+default\s+inline\s*\{([\s\S]*?)\}/.exec(tokensBaseContent);
  if (!themeBlockMatch || /\s--color-accent\s*:|\s--font-sans\s*:|\s--font-display\s*:|\s--color-chart-1\s*:/.test(themeBlockMatch[1])) {
    console.error('❌ Verification failed: dist/tokens-base.css primary @theme default inline must NOT override colliding host tokens (--color-accent, --font-sans, --font-display, --color-chart-*)!');
    process.exit(1);
  }
  if (/hsl\(\s*var\(--/.test(tokensBaseContent)) {
    console.error('❌ Verification failed: dist/tokens-base.css must NOT wrap host variables in hsl(var(--...)), which breaks oklch/hex hosts!');
    process.exit(1);
  }
  const forbiddenTailwindLayers = /\b(?:reset|abeta-ui|react-libs|overrides)\b/;
  if (!tokensBaseContent.includes('@layer theme, base, components, utilities;')) {
    console.error('❌ Verification failed: dist/tokens-base.css must declare canonical Tailwind v4 `@layer theme, base, components, utilities;`!');
    process.exit(1);
  }
  const tokensLayerDecl = /@layer\s+([^;{]+);/.exec(tokensBaseContent);
  if (!tokensLayerDecl || forbiddenTailwindLayers.test(tokensLayerDecl[1])) {
    console.error('❌ Verification failed: dist/tokens-base.css must NOT declare custom layers (`reset`, `abeta-ui`, `react-libs`, `overrides`) that Tailwind v4 post-import order would append after utilities!');
    process.exit(1);
  }
  if (!themeContent.includes('@layer theme, base, components, utilities;')) {
    console.error('❌ Verification failed: dist/theme.css must declare canonical Tailwind v4 `@layer theme, base, components, utilities;`!');
    process.exit(1);
  }
  const themeLayerDecl = /@layer\s+([^;{]+);/.exec(themeContent);
  if (!themeLayerDecl || forbiddenTailwindLayers.test(themeLayerDecl[1])) {
    console.error('❌ Verification failed: dist/theme.css must NOT declare custom layers (`reset`, `abeta-ui`, `react-libs`, `overrides`)!');
    process.exit(1);
  }
  const layerBaseMatch = /@layer\s+base\s*\{([\s\S]*?)\n\}/.exec(themeContent);
  if (
    !layerBaseMatch ||
    !layerBaseMatch[1].includes(':root {') ||
    !layerBaseMatch[1].includes('.dark {') ||
    !layerBaseMatch[1].includes('.theme-orange {') ||
    /^(?::root|\.dark|\.theme-orange)\b/m.test(themeContent)
  ) {
    console.error('❌ Verification failed: dist/theme.css must wrap :root, .dark, and .theme-orange inside `@layer base { ... }`!');
    process.exit(1);
  }
  if (!tokensBaseContent.includes('@layer components {')) {
    console.error('❌ Verification failed: dist/tokens-base.css must encapsulate elevation & Radix rules inside @layer components so @layer utilities always wins!');
    process.exit(1);
  }
  if (tokensBaseContent.includes('@layer abeta-ui {')) {
    console.error('❌ Verification failed: dist/tokens-base.css must NOT emit rules in @layer abeta-ui { ... } (Tailwind v4 post-import order places new layers after utilities)!');
    process.exit(1);
  }

  if (styleStats.size < 10000) {
    console.error(`❌ Verification failed: dist/style.css size is suspiciously small (${styleSizeKb} KB)`);
    process.exit(1);
  }

  console.log(`✅ dist/style.css and dist/theme.css successfully generated and verified!`);
  console.log(`   dist/style.css: ${styleSizeKb} KB (${styleStats.size.toLocaleString()} bytes) [hoisted @property + @layer abeta-ui]`);
  console.log(`   dist/theme.css: ${themeSizeKb} KB (${themeStats.size.toLocaleString()} bytes)`);
  console.log(`   Verified tokens & utilities: ${styleChecks.join(', ')} present.`);

  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  buildCss();
}

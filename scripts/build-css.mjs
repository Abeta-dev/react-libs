#!/usr/bin/env node
/**
 * scripts/build-css.mjs
 *
 * Standalone CSS Architecture Build Script:
 * 1. Compiles src/styles/tailwind-bundle.css into dist/style.css using @tailwindcss/cli with --minify.
 * 2. Appends dist/index.css (extracted by tsup for calendar animations/component styles) if present.
 * 3. Verifies final file size and presence of utility classes (e.g. flex).
 */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hasNestedAtPropertyRule,
  hoistAtPropertyAndWrapLayer,
} from '../packages/ui/scripts/build-css.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const INPUT_CSS = join(ROOT, 'src', 'styles', 'tailwind-bundle.css');
const DIST_DIR = join(ROOT, 'dist');
const OUTPUT_CSS = join(DIST_DIR, 'style.css');
const INDEX_CSS = join(DIST_DIR, 'index.css');
const THEME_CSS = join(ROOT, 'src', 'styles', 'theme.css');
const OUTPUT_THEME_CSS = join(DIST_DIR, 'theme.css');
const TOKENS_BASE_CSS = join(ROOT, 'src', 'styles', 'tokens-base.css');
const OUTPUT_TOKENS_BASE_CSS = join(DIST_DIR, 'tokens-base.css');

async function buildCss() {
  console.log('🎨 Starting standalone CSS bundle build...');

  if (!existsSync(DIST_DIR)) {
    mkdirSync(DIST_DIR, { recursive: true });
  }

  // Copy modular theme tokens for Tailwind v4 @source consumers
  if (existsSync(THEME_CSS)) {
    console.log(`🎨 Emitting modular theme tokens ${THEME_CSS} -> ${OUTPUT_THEME_CSS}...`);
    writeFileSync(OUTPUT_THEME_CSS, readFileSync(THEME_CSS, 'utf8'), 'utf8');
  }

  // Copy collision-free CSS Token Adapter
  if (existsSync(TOKENS_BASE_CSS)) {
    console.log(`🎨 Emitting collision-free token adapter ${TOKENS_BASE_CSS} -> ${OUTPUT_TOKENS_BASE_CSS}...`);
    writeFileSync(OUTPUT_TOKENS_BASE_CSS, readFileSync(TOKENS_BASE_CSS, 'utf8'), 'utf8');
  }

  if (!existsSync(INPUT_CSS)) {
    console.error(`❌ Input CSS file not found at ${INPUT_CSS}`);
    process.exit(1);
  }

  // 1. Run @tailwindcss/cli to build tailwind-bundle.css -> dist/style.css
  const localCli = join(ROOT, 'node_modules', '.bin', 'tailwindcss');
  const cliCommand = existsSync(localCli)
    ? `"${localCli}"`
    : 'npx --yes @tailwindcss/cli';

  console.log(`⚡ Compiling ${INPUT_CSS} -> ${OUTPUT_CSS}...`);
  try {
    execSync(`${cliCommand} -i "${INPUT_CSS}" -o "${OUTPUT_CSS}" --minify`, {
      cwd: ROOT,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
  } catch (error) {
    console.error('❌ Tailwind CLI compilation failed:', error.message);
    process.exit(1);
  }

  // 2. Append dist/index.css if extracted by tsup
  if (existsSync(INDEX_CSS)) {
    console.log('📦 Found dist/index.css, appending extracted styles to dist/style.css...');
    const indexCssContent = readFileSync(INDEX_CSS, 'utf8');
    if (indexCssContent.trim().length > 0) {
      appendFileSync(OUTPUT_CSS, `\n/* Component styles extracted by tsup */\n${indexCssContent}\n`);
    }
  } else {
    console.log('ℹ️  No dist/index.css found to append.');
  }

  // 3. Hoist @property rules to top-level CSS, then encapsulate remaining rules in @layer react-libs
  console.log('🛡️  Hoisting @property rules to top level and encapsulating dist/style.css in @layer react-libs...');
  const compiledCss = readFileSync(OUTPUT_CSS, 'utf8');
  const layeredCss = hoistAtPropertyAndWrapLayer(compiledCss, 'react-libs');
  writeFileSync(OUTPUT_CSS, layeredCss, 'utf8');

  // 4. Verify output
  if (!existsSync(OUTPUT_CSS)) {
    console.error(`❌ Output file ${OUTPUT_CSS} does not exist.`);
    process.exit(1);
  }

  const stats = statSync(OUTPUT_CSS);
  const sizeKb = (stats.size / 1024).toFixed(2);
  const content = readFileSync(OUTPUT_CSS, 'utf8');

  // Verify @layer react-libs encapsulation and zero nested @property rules
  const isLayered = content.includes('@layer react-libs {');
  if (!isLayered) {
    console.error('❌ Verification failed: dist/style.css is not encapsulated in @layer react-libs');
    process.exit(1);
  }

  if (hasNestedAtPropertyRule(content)) {
    console.error('❌ Verification failed: dist/style.css contains invalid @property rule nested inside @layer');
    process.exit(1);
  }

  if (!content.trim().endsWith('}')) {
    console.error('❌ Verification failed: dist/style.css does not properly close the @layer block');
    process.exit(1);
  }

  // Verify utility classes (e.g. flex) and theme tokens
  const utilityChecks = ['flex', '--background', '--primary'];
  const missing = utilityChecks.filter((cls) => !content.includes(cls));

  if (missing.length > 0) {
    console.error(`❌ Verification failed: missing expected utility classes/tokens (${missing.join(', ')})`);
    process.exit(1);
  }

  if (existsSync(OUTPUT_THEME_CSS)) {
    const themeOut = readFileSync(OUTPUT_THEME_CSS, 'utf8');
    const missingThemeTokens = [
      '--color-abeta-accent-hover',
      '--color-abeta-accent-hover-foreground',
    ].filter((tok) => !themeOut.includes(tok));
    if (missingThemeTokens.length > 0) {
      console.error(`❌ Verification failed: dist/theme.css missing tokens (${missingThemeTokens.join(', ')})`);
      process.exit(1);
    }
  }

  if (stats.size < 10000) {
    console.error(`❌ Verification warning/error: file size is suspiciously small (${sizeKb} KB)`);
    process.exit(1);
  }

  console.log(`✅ dist/style.css successfully generated and verified!`);
  console.log(`   Final size: ${sizeKb} KB (${stats.size.toLocaleString()} bytes)`);
  console.log(`   Encapsulated: @layer react-libs wrapper verified.`);
  console.log(`   Verified utilities & tokens: ${utilityChecks.join(', ')} present.`);

  process.exit(0);
}

buildCss();

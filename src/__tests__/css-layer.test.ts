import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const DIST_STYLE_CSS = join(ROOT, 'dist', 'style.css');

describe('CSS Layer Encapsulation (@layer react-libs)', () => {

  it('dist/style.css exists and is non-empty', () => {
    expect(existsSync(DIST_STYLE_CSS)).toBe(true);
    const stats = statSync(DIST_STYLE_CSS);
    expect(stats.size).toBeGreaterThan(10000);
  });

  it('dist/style.css starts with or contains @layer react-libs {', () => {
    const content = readFileSync(DIST_STYLE_CSS, 'utf8');
    const hasLayerDeclaration =
      content.startsWith('@layer react-libs') || content.includes('@layer react-libs {');
    expect(hasLayerDeclaration).toBe(true);
  });

  it('dist/style.css properly closes the @layer block', () => {
    const content = readFileSync(DIST_STYLE_CSS, 'utf8');
    const trimmed = content.trim();
    expect(trimmed.endsWith('}')).toBe(true);
  });

  it('preserves utility classes like flex within the layer', () => {
    const content = readFileSync(DIST_STYLE_CSS, 'utf8');
    expect(content).toContain('flex');
  });

  it('preserves theme CSS variables like --background and --primary within the layer', () => {
    const content = readFileSync(DIST_STYLE_CSS, 'utf8');
    expect(content).toContain('--background');
    expect(content).toContain('--primary');
  });

  it('declares canonical Tailwind v4 layer sequence in theme.css without post-utilities custom layers and wraps tokens in @layer base', () => {
    const themeContent = readFileSync(join(ROOT, 'src', 'styles', 'theme.css'), 'utf8');
    const uiThemeContent = readFileSync(join(ROOT, 'packages', 'ui', 'src', 'styles', 'theme.css'), 'utf8');
    expect(themeContent).toBe(uiThemeContent);
    expect(themeContent).toContain('@layer theme, base, components, utilities;');
    expect(themeContent).not.toMatch(/@layer[^;{]*\b(?:reset|abeta-ui|react-libs|overrides)\b[^;{]*;/);
    expect(themeContent).not.toMatch(/^(?::root|\.dark|\.theme-orange)\b/m);

    const distContent = readFileSync(DIST_STYLE_CSS, 'utf8');
    const themeIdx = distContent.indexOf('@layer theme{');
    const baseIdx = distContent.indexOf('@layer base{');
    const compIdx = distContent.indexOf('@layer components{');
    const utilIdx = distContent.indexOf('@layer utilities{');
    expect(themeIdx).toBeGreaterThan(0);
    expect(baseIdx).toBeGreaterThan(themeIdx);
    expect(compIdx).toBeGreaterThan(baseIdx);
    expect(utilIdx).toBeGreaterThan(compIdx);
    expect(distContent).not.toMatch(/@layer\s+(?:reset|abeta-ui|overrides)\b/);
  });

  it('enforces WCAG AA light muted-foreground, theme-orange CTA contrast, and collision-free accent defaults in tokens-base.css', () => {
    const rootTheme = readFileSync(join(ROOT, 'src', 'styles', 'theme.css'), 'utf8');
    const uiTheme = readFileSync(join(ROOT, 'packages', 'ui', 'src', 'styles', 'theme.css'), 'utf8');
    const rootTokens = readFileSync(join(ROOT, 'src', 'styles', 'tokens-base.css'), 'utf8');
    const uiTokens = readFileSync(join(ROOT, 'packages', 'ui', 'src', 'styles', 'tokens-base.css'), 'utf8');

    expect(rootTheme).toContain('--muted-foreground: 215.4 16.3% 40%;');
    expect(uiTheme).toContain('--muted-foreground: 215.4 16.3% 40%;');
    expect(rootTheme).toContain('--primary: 24.6 95% 36%;');
    expect(uiTheme).toContain('--primary: 24.6 95% 36%;');

    expect(uiTokens).toBe(rootTokens);
    expect(uiTokens).toContain('--abeta-muted-foreground: hsl(215.4 16.3% 40%);');
    expect(uiTokens).toContain('@theme default inline');
    expect(uiTokens).toContain('--color-accent: var(--abeta-accent-hover);');
    expect(uiTokens).toContain('--color-accent-foreground: var(--abeta-accent-hover-foreground);');
  });
});

import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { abetaVitePlugin } from '../packages/core/src/vite';

const config: StorybookConfig = {
  // MDX glob removed — all docs are TSX-based stories (Introduction.stories.tsx,
  // DesignTokens.stories.tsx). Keeping .mdx here would cause build failures if
  // any legacy .mdx file with old Storybook 7/8 imports (Meta from addon-docs)
  // exists in git history and gets checked out in CI.
  "stories": [
    "../src/**/*.stories.@(js|jsx|mjs|ts|tsx)",
    "../packages/*/src/**/*.stories.@(js|jsx|mjs|ts|tsx)"
  ],
  "staticDirs": ["../public"],
  "addons": [
    "@chromatic-com/storybook",
    "@storybook/addon-vitest",
    "@storybook/addon-a11y",
    "@storybook/addon-themes",
    "@storybook/addon-docs",
    "@storybook/addon-mcp"
  ],
  "framework": "@storybook/react-vite",
  async viteFinal(config) {
    if (!config.resolve) config.resolve = {};
    if (!config.resolve.alias) config.resolve.alias = {};
    (config.resolve.alias as any)["@ui"] = path.resolve(process.cwd(), "src/components/ui");
    (config.resolve.alias as any)["@abeta.dev/core/utils"] = path.resolve(process.cwd(), "packages/core/src/utils.ts");
    (config.resolve.alias as any)["@abeta.dev/core/hooks"] = path.resolve(process.cwd(), "packages/core/src/hooks/index.ts");
    (config.resolve.alias as any)["@abeta.dev/core/vite"] = path.resolve(process.cwd(), "packages/core/src/vite.ts");
    (config.resolve.alias as any)["@abeta.dev/core"] = path.resolve(process.cwd(), "packages/core/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/ui/utils"] = path.resolve(process.cwd(), "packages/ui/src/utils.ts");
    (config.resolve.alias as any)["@abeta.dev/ui/hooks"] = path.resolve(process.cwd(), "packages/ui/src/hooks/index.ts");
    (config.resolve.alias as any)["@abeta.dev/ui/card"] = path.resolve(process.cwd(), "packages/ui/src/layout/card.tsx");
    (config.resolve.alias as any)["@abeta.dev/ui/badge"] = path.resolve(process.cwd(), "packages/ui/src/data-display/badge.tsx");
    (config.resolve.alias as any)["@abeta.dev/ui"] = path.resolve(process.cwd(), "packages/ui/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/india"] = path.resolve(process.cwd(), "packages/india/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/talent"] = path.resolve(process.cwd(), "packages/talent/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/auth"] = path.resolve(process.cwd(), "packages/auth/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/analytics"] = path.resolve(process.cwd(), "packages/analytics/src/index.ts");
    (config.resolve.alias as any)["@abeta.dev/push"] = path.resolve(process.cwd(), "packages/push/src/index.ts");

    // Tailwind v4 + zero-warning `'use client'` directive filter via @abeta.dev/core/vite:
    if (!config.plugins) config.plugins = [];
    config.plugins.unshift(abetaVitePlugin(), tailwindcss());

    // Tailwind v4 uses the @theme at-rule which LightningCSS does not recognise.
    // Switch to esbuild so the production build doesn't fail on unknown at-rules.
    config.build = {
      ...config.build,
      cssMinify: 'esbuild' as const,
    };

    return config;
  }
};
export default config;
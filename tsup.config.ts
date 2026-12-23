import { defineConfig } from 'tsup';
import { cleanDuplicateUseClientInDir } from './scripts/tsup-helpers.mjs';

const CLIENT_EXTERNAL = [
  /^react(\/.+)?$/,
  /^react-dom(\/.+)?$/,
  /^date-fns(\/.+)?$/,
  /^pdfjs-dist(\/.+)?$/,
  'jspdf',
  'jspdf-autotable',
  /^react-pdf(\/.+)?$/,
  /^recharts(\/.+)?$/,
  'canvas-confetti',
  /^embla-carousel.*$/,
  'cmdk',
  'vaul',
  /^react-hook-form(\/.+)?$/,
  /^react-day-picker(\/.+)?$/,
  'next-themes',
  /^lucide-react(\/.+)?$/,
  'sonner',
  'input-otp',
  'qrcode',
  /^react-resizable-panels(\/.+)?$/,
  'class-variance-authority',
  'clsx',
  'tailwind-merge',
  /^@base-ui\/react(\/.*)?$/,
  /^@abeta\.dev\/auth(\/.+)?$/,
];

export default defineConfig([
  // 1. Client Components & Interactive Modules ('use client' banner)
  {
    entry: {
      index: 'src/index.ts',
      'india/react/index': 'src/india/react/index.ts',
      'analytics/react/index': 'src/lib/analytics/react/index.ts',
      pdf: 'src/components/ui/data-display/pdf-viewer.tsx',
      button: 'src/components/ui/forms/button.tsx',
      dialog: 'src/components/ui/overlays/dialog.tsx',
      card: 'src/components/ui/layout/card.tsx',
      badge: 'src/components/ui/data-display/badge.tsx',
      input: 'src/components/ui/forms/input.tsx',
      'data-table': 'src/components/ui/data-display/data-table.tsx',
      charts: 'src/components/ui/data-display/chart.tsx',
      command: 'src/components/ui/overlays/command.tsx',
      drawer: 'src/components/ui/overlays/drawer.tsx',
      carousel: 'src/components/ui/data-display/carousel.tsx',
      calendar: 'src/components/ui/core/calendar.tsx',
      'date-picker': 'src/components/ui/core/date-range-picker.tsx',
      form: 'src/components/ui/forms/form.tsx',
      auth: 'src/auth/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    minify: true,
    banner: {
      js: "'use client';",
    },
    injectStyle: false,
    external: CLIENT_EXTERNAL,
    async onSuccess() {
      cleanDuplicateUseClientInDir('dist', [
        'utils.js',
        'utils.cjs',
        'analytics/index.js',
        'analytics/index.cjs',
        'india/index.js',
        'india/index.cjs',
      ]);
    },
  },
  // 2. Dedicated Hook Entry Point (Isolated build eliminates shared DTS chunks e.g. use-toast-[hash].d.ts)
  {
    entry: {
      'hooks/use-toast': 'src/hooks/use-toast.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    minify: true,
    banner: {
      js: "'use client';",
    },
    injectStyle: false,
    external: CLIENT_EXTERNAL,
    async onSuccess() {
      cleanDuplicateUseClientInDir('dist', ['utils.js', 'utils.cjs']);
    },
  },
  // 3. Universal / Server-Safe Utilities (Pure Utilities, Zero Directive, Minified for strict <= 20 KB / 6 KB gzip budget)
  {
    entry: {
      utils: 'src/utils.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    clean: false,
    splitting: false,
    minify: true,
    injectStyle: false,
    esbuildOptions(options) {
      options.charset = 'utf8';
    },
    external: CLIENT_EXTERNAL,
  },
  // 4. Universal / Server Domain Modules (India Pure Domain & Universal Analytics, Zero Directive)
  {
    entry: {
      'analytics/index': 'src/lib/analytics/index.ts',
      'india/index': 'src/india/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    minify: true,
    injectStyle: false,
    esbuildOptions(options) {
      options.charset = 'utf8';
    },
    external: CLIENT_EXTERNAL,
  },
]);


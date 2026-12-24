import * as React from 'react';
import type { Meta, StoryObj } from '@storybook/react';

/**
 * Modular @abeta.dev React ecosystem directory, architecture overview, and quick-reference guide.
 * Rendered as a TSX docs-only story to avoid Vite MDX transformation issues.
 */
const meta = {
  title: 'Foundations & Docs/Introduction',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '**@abeta.dev React Ecosystem (`v0.41.0`)** — 8 modular scoped packages ' +
          '(`@abeta.dev/{core,ui,india,talent,auth,analytics,push,mcp}`) · Next.js App Router & Vite 5–8 · ' +
          '132 UI micro-bundles · 99 zero-dependency leaves · WCAG 2.2 AA · Storybook 10 · Tailwind CSS v4 · React 19 · Strict TypeScript',
      },
    },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── Sub-components ────────────────────────────────────────────────────────────

function Badge({ children, accent }: { children: React.ReactNode; accent?: boolean | undefined }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors ${
        accent
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-muted text-muted-foreground'
      }`}
    >
      {children}
    </span>
  );
}

function ComponentChip({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors">
      {label}
    </span>
  );
}

function Section({
  emoji,
  title,
  items,
  tierBadge,
}: {
  emoji: string;
  title: string;
  items: string[];
  tierBadge?: string;
}) {
  return (
    <div className="mb-6 last:mb-0">
      <div className="flex items-center gap-2 mb-2.5 flex-wrap">
        <span className="text-base rounded-lg p-1.5 bg-muted border border-border flex items-center justify-center leading-none">
          {emoji}
        </span>
        <span className="text-sm font-bold text-foreground">{title}</span>
        {tierBadge && (
          <span className="text-[10px] font-semibold tracking-wide uppercase px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
            {tierBadge}
          </span>
        )}
        <span className="text-xs text-muted-foreground ml-auto">{items.length} primitives</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <ComponentChip key={item} label={item} />
        ))}
      </div>
    </div>
  );
}

function StatCard({
  value,
  label,
  sub,
  accent,
}: {
  value: string;
  label: string;
  sub?: string;
  accent?: boolean | string;
}) {
  return (
    <div className="flex-1 min-w-[140px] rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xs">
      <div
        className={`text-2xl sm:text-3xl font-extrabold leading-none ${
          accent ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground'
        }`}
      >
        {value}
      </div>
      <div className="text-xs sm:text-sm font-semibold text-foreground mt-2">{label}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="rounded-xl border border-border bg-muted/70 dark:bg-muted/30 p-4 text-xs font-mono text-foreground overflow-x-auto">
      <code>{children}</code>
    </pre>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-lg font-bold text-foreground mb-5 pb-3 border-b border-border flex items-center gap-2">
      {children}
    </h2>
  );
}

function QuickLink({
  href,
  label,
  subtitle,
  icon,
}: {
  href: string;
  label: string;
  subtitle: string;
  icon: string;
}) {
  return (
    <a
      href={href}
      className="group flex flex-col gap-1 rounded-xl border border-border bg-card p-4 transition-all hover:bg-muted/50 hover:border-primary/50 text-card-foreground shadow-xs no-underline"
    >
      <span className="text-2xl mb-1">{icon}</span>
      <span className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
        {label}
      </span>
      <span className="text-xs text-muted-foreground leading-snug">{subtitle}</span>
    </a>
  );
}

// ─── Main Story ────────────────────────────────────────────────────────────────

/** Component directory, modular scoped package architecture, and v0.41.0 enterprise guide. */
export const ComponentDirectory: Story = {
  render: () => (
    <div className="min-h-screen bg-background text-foreground p-6 sm:p-10 font-sans transition-colors duration-200">
      <div className="max-w-4xl mx-auto space-y-8">

        {/* ── Hero ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-10 shadow-xs text-card-foreground">
          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
              @abeta.dev React Ecosystem
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Modular React 19 / React 18 design system and enterprise domain suite across{' '}
              <strong className="text-foreground">8 scoped packages</strong> (
              <code>@abeta.dev/core</code>, <code>@abeta.dev/ui</code>, <code>@abeta.dev/india</code>,{' '}
              <code>@abeta.dev/talent</code>, <code>@abeta.dev/auth</code>, <code>@abeta.dev/analytics</code>,{' '}
              <code>@abeta.dev/push</code>, <code>@abeta.dev/mcp</code>) with strict TypeScript,
              WCAG 2.2 AA contrast, Tailwind CSS v4 tokens, and zero-optional-peer leaf micro-bundles.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 pt-4">
            {[
              { label: 'v0.41.0', accent: true },
              { label: 'Next.js & Vite 5–8' },
              { label: '8 Scoped Packages' },
              { label: '132 UI Micro-Bundles' },
              { label: '99 Zero-Dep Leaves' },
              { label: '0 @radix-ui/* Peers' },
              { label: 'WCAG 2.2 AA' },
              { label: 'RSC & SSR Verified' },
              { label: 'Storybook 10' },
              { label: 'Tailwind CSS v4' },
              { label: 'React 19 / 18' },
              { label: 'Strict TypeScript' },
            ].map(({ label, accent }) => (
              <Badge key={label} accent={accent}>
                {label}
              </Badge>
            ))}
          </div>
        </div>

        {/* ── Architecture Stats ── */}
        <div className="flex flex-wrap gap-4">
          <StatCard value="8" label="Scoped Packages" sub="@abeta.dev/{core..mcp}" accent />
          <StatCard value="132" label="UI Micro-Bundles" sub="99 zero-dep leaves" />
          <StatCard value="3" label="CSS Modes" sub="theme, tokens-base, style" />
          <StatCard value="≥ 4.5:1" label="WCAG 2.2 AA" sub="Light & Dark verified" accent />
          <StatCard value="0" label="attw Ignores" sub="Dual ESM + CJS types" accent />
        </div>

        {/* ── 6-Tier Architecture & Taxonomy ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>🏛️ Modular Architecture &amp; Package Tiers</SectionTitle>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0 mb-6 leading-relaxed">
            Install only the scoped domain slices your application needs. Every package enforces strict
            RSC vs <code>&apos;use client&apos;</code> isolation, dual ESM/CJS exports, and automated CI truth gates:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-border bg-muted/30 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  Core
                </span>
                <span className="text-sm font-bold text-foreground">@abeta.dev/core (v0.41.0)</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Zero-Radix RSC utilities (BigInt numeric/money, IANA timezone, CSV/TSV/XLSX, chunk recovery,
                version cache eviction, sign-out state wiper with open-store fallback, dual-transport HTTP &amp; slot upload,
                safe Markdown/templates, in-app WebView breakout, date normalizer, HTTP clock skew), zero-dep <code>./media</code>{' '}
                (EXIF compressor + ThumbHash), zero-dep <code>./vite</code> (<code>abetaVitePlugin()</code> for Vite 5–7 Rollup &amp; Vite 8 Rolldown), and SSR-hydration-safe React hooks (<code>lazyWithRetry</code>,{' '}
                <code>useConnectionQuality</code>, <code>useTableKeyboardNav</code>, <code>useFocusTrap</code>,{' '}
                <code>useOfflineQueue</code>, <code>useSignedUrlCache</code>).
              </p>
            </div>

            <div className="p-4 rounded-xl border border-border bg-muted/30 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  UI
                </span>
                <span className="text-sm font-bold text-foreground">@abeta.dev/ui (132 Per-Leaf Subpaths)</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Zero-Radix Tailwind v4 + native/Base UI system with 100% leaf export parity (zero heavy optional peers in root; 99 zero-dependency leaves in isolated <code>dist/leaves/&lt;leaf&gt;/</code> dirs; single optional <code>@base-ui/react</code> peer across 21 overlay/menu/sidebar leaves; isolated <code>./input-otp</code>, <code>./resizable</code>, <code>./sonner</code>) plus standalone leaves:
                <code>DataSheet</code>, <code>PdfCanvasViewer</code>, <code>ErrorState</code>, <code>RangeInputs</code>, <code>RangeSlider</code>, <code>AppSplashScreen</code>,
                <code>CountryPicker</code>, <code>PercentageSplitEditor</code>, <code>AsyncCombobox</code>,
                <code>DeltaPill</code>, <code>Sparkline</code>, <code>DeviceFrame</code>,
                <code>MarkdownInline</code>, <code>LinkPreviewCard</code>, <code>ComposerCommandMenu</code>,
                <code>SectionAnchorBar</code>, <code>ResponsiveDialog</code>, <code>AccessibleTabBar</code>, <code>InfoTip</code>,
                <code>Chip</code>, <code>NativeSelect</code>, and <code>CountdownUndoToast</code>.
              </p>
            </div>

            <div className="p-4 rounded-xl border border-border bg-muted/30 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  Domain
                </span>
                <span className="text-sm font-bold text-foreground">@abeta.dev/india &amp; @abeta.dev/talent</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Mod-36 GSTIN/PAN/IFSC/UPI compliance, BigInt paise FY 2026-27 GST/TDS &amp; Sec 194R math,
                <code>AmountSummaryCardIndia</code>, <code>UpiQrCard</code>, <code>ProofOfWorkCertificate</code>,
                <code>CheckpointRunner</code>, and <code>PipelineKanban</code>.
              </p>
            </div>

            <div className="p-4 rounded-xl border border-border bg-muted/30 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  Platform
                </span>
                <span className="text-sm font-bold text-foreground">@abeta.dev/{'{auth,push,analytics,mcp}'}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                HttpOnly cookie <code>AuthClient</code>, RFC 8693 <code>ImpersonationBanner</code>, feature flags,
                W3C Web Push + cross-tab SSE <code>NotificationBellInbox</code>, consent-gated behavioral analytics
                with Core Web Vitals, W3C <code>traceparent</code> &amp; error watchdog, and offline-first <code>@abeta.dev/mcp</code> server.
              </p>
            </div>
          </div>
        </div>

        {/* ── Living Enterprise Workflows Spotlight ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>🚀 Living Enterprise Workflows (Interactive Blueprints)</SectionTitle>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <a
              href="?path=/story/living-enterprise-workflows-vendor-onboarding-kyc-flow--default"
              className="group p-5 rounded-xl border border-border bg-muted/20 hover:bg-muted/50 hover:border-primary/50 transition-all flex flex-col justify-between text-card-foreground no-underline"
            >
              <div className="space-y-2">
                <div className="text-2xl">🏢</div>
                <div className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                  Vendor Onboarding &amp; KYC Flow
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  4-step wizard with Mod-36 GSTIN/PAN/IFSC validation, document upload, English/Hindi toggle,
                  and compliance confirmation.
                </p>
              </div>
              <span className="text-xs font-semibold text-primary pt-3 inline-flex items-center gap-1">
                Open Workflow &rarr;
              </span>
            </a>

            <a
              href="?path=/story/living-enterprise-workflows-procurement-invoicing-settlement-flow--default"
              className="group p-5 rounded-xl border border-border bg-muted/20 hover:bg-muted/50 hover:border-primary/50 transition-all flex flex-col justify-between text-card-foreground no-underline"
            >
              <div className="space-y-2">
                <div className="text-2xl">📑</div>
                <div className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                  Procurement &amp; Invoicing Settlement Flow
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  3-way PO/GRN invoice matching, BigInt paise CGST/SGST/IGST splits, Section 194C/J/R TDS,
                  AP ledger, and NPCI UPI QR settlement.
                </p>
              </div>
              <span className="text-xs font-semibold text-primary pt-3 inline-flex items-center gap-1">
                Open Workflow &rarr;
              </span>
            </a>

            <a
              href="?path=/story/living-enterprise-workflows-multi-tenant-administration-flow--default"
              className="group p-5 rounded-xl border border-border bg-muted/20 hover:bg-muted/50 hover:border-primary/50 transition-all flex flex-col justify-between text-card-foreground no-underline"
            >
              <div className="space-y-2">
                <div className="text-2xl">🛡️</div>
                <div className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                  Multi-Tenant Administration Flow
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Multi-workspace switcher, RFC 8693 impersonation banner with live countdown, feature flags,
                  and quota monitors.
                </p>
              </div>
              <span className="text-xs font-semibold text-primary pt-3 inline-flex items-center gap-1">
                Open Workflow &rarr;
              </span>
            </a>
          </div>
        </div>

        {/* ── Component Domains ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>🧩 Component &amp; Primitive Directory (v0.41.0 Complete)</SectionTitle>

          <Section
            emoji="⚙️"
            title="Core UI Primitives & Layout"
            tierBadge="@abeta.dev/ui"
            items={[
              'AspectRatio', 'Calendar', 'Card', 'DateRangePicker', 'DetailGrid', 'DeviceFrame', 'Item', 'Kbd',
              'PageHeader', 'Popover', 'ResizablePanelGroup', 'ScrollArea', 'Separator', 'Typography',
            ]}
          />

          <Section
            emoji="🎨"
            title="Forms & Input Controls"
            tierBadge="@abeta.dev/ui"
            items={[
              'AsyncCombobox', 'AsyncSelect', 'Button', 'ButtonGroup', 'Checkbox', 'Chip', 'ChipGroup', 'Combobox',
              'CountryPicker', 'Field', 'FileUpload', 'FilterSelect', 'Form', 'Input', 'InputGroup', 'InputOtp', 'Label',
              'MultiSelect', 'NativeSelect', 'PercentageSplitEditor', 'RadioGroup', 'RangeInputs', 'RangeSlider',
              'SearchField', 'Select', 'SkillTagCloud', 'Slider', 'Switch', 'Textarea', 'Toggle', 'ToggleGroup',
            ]}
          />

          <Section
            emoji="📊"
            title="Data Display, Sheets & Sandboxed PDF"
            tierBadge="@abeta.dev/ui"
            items={[
              'Accordion', 'ActiveFilterBadge', 'AmountSummaryCard', 'Avatar', 'Badge', 'Carousel',
              'Chart', 'Collapsible', 'DataSheet', 'DataTable', 'DeltaPill', 'ImageViewer', 'InfoList', 'KPICard',
              'LineItemsCard', 'LinkPreviewCard', 'MarkdownInline', 'MetricTicker', 'PaymentLedger', 'PdfCanvasViewer', 'PdfViewer',
              'QuotaCard', 'RagBadge', 'Sparkline', 'StatusBadge', 'Table', 'Timeline',
            ]}
          />

          <Section
            emoji="💬"
            title="Feedback, Resilience & Overlays"
            tierBadge="@abeta.dev/ui"
            items={[
              'Alert', 'AlertDialog', 'AppSplashScreen', 'Banner', 'Command', 'ComposerCommandMenu', 'ConfirmDialog',
              'ContextMenu', 'CopyButton', 'CountdownUndoToast', 'CreateEntityPanel', 'Dialog', 'Drawer',
              'DropdownMenu', 'Empty', 'EmptyState', 'ErrorBoundary', 'ErrorState', 'ExpiryAlertStrip',
              'HoverCard', 'InfoTip', 'InstallPwaBanner', 'LoadingState', 'NetworkRetryState',
              'NetworkStatusBanner', 'OnboardingNotice', 'PanelErrorBoundary', 'Progress', 'ProgressRing',
              'ReactionBar', 'ResponsiveDialog', 'RoleEmptyState', 'Sheet', 'Skeleton', 'SkeletonList',
              'Sonner', 'Spinner', 'SuccessMicroInteraction', 'Toast', 'Toaster', 'Tooltip',
              'WorkspaceBanner',
            ]}
          />

          <Section
            emoji="🧭"
            title="Navigation & Shell"
            tierBadge="@abeta.dev/ui"
            items={[
              'AccessibleTabBar', 'Breadcrumb', 'Menubar', 'MobileBottomNav', 'NavigationMenu',
              'OnboardingPanel', 'Pagination', 'PersonaDropdown', 'SectionAnchorBar', 'Sidebar', 'Stepper', 'Tabs',
            ]}
          />

          <Section
            emoji="🇮🇳"
            title="India Statutory & FinTech UI"
            tierBadge="@abeta.dev/india"
            items={[
              'AmountSummaryCardIndia', 'BilingualTooltip', 'LanguageToggle', 'UpiQrCard',
              'calculateGstTdsPaise', 'validateGSTIN', 'generateUpiPayUri',
            ]}
          />

          <Section
            emoji="🔐"
            title="Authentication, Push Inbox & Talent"
            tierBadge="@abeta.dev/{auth,push,talent}"
            items={[
              'AuthCard', 'LoginForm', 'SignUpForm', 'ForgotPasswordForm', 'OtpForm', 'OAuthButton',
              'OAuthButtonGroup', 'FeatureDisabledGuard', 'ImpersonationBanner', 'PushPermissionBanner',
              'NotificationBellInbox', 'NotificationPreferencesCard', 'ProofOfWorkCertificate',
              'CheckpointRunner', 'DiagnosticQuiz', 'PipelineKanban', 'ProofOfWorkCard',
              'MatchScoreGauge', 'RadarSweep', 'SalaryRangeDisplay',
            ]}
          />
        </div>

        {/* ── Scoped Installation ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>📦 Scoped Package Installation (Recommended)</SectionTitle>

          <div className="mb-4">
            <p className="text-xs font-semibold text-foreground mb-2">
              Install only the modular scoped packages you need
            </p>
            <CodeBlock>{`npm install @abeta.dev/ui @abeta.dev/core lucide-react
# Optional domain slices:
npm install @abeta.dev/india @abeta.dev/auth @abeta.dev/push @abeta.dev/analytics @abeta.dev/talent`}</CodeBlock>
          </div>

          <div className="mb-4">
            <p className="text-xs font-semibold text-foreground mb-2">
              CSS — Tailwind CSS v4 (Standard or Collision-Free) or Zero-Tailwind
            </p>
            <CodeBlock>{`/* Option A: Tailwind CSS v4 */
@import "tailwindcss";
@import "@abeta.dev/ui/theme.css"; /* or @abeta.dev/ui/tokens-base.css */
/* Per-leaf @source (recommended for minimal CSS): */
@source "../node_modules/@abeta.dev/ui/dist/leaves/button";
@source "../node_modules/@abeta.dev/ui/dist/leaves/data-sheet";
/* Or full-barrel @source: */
@source "../node_modules/@abeta.dev/ui";

/* Option B: Zero-Tailwind apps (in src/main.tsx) */
import "@abeta.dev/ui/style.css";`}</CodeBlock>
          </div>

          <div>
            <p className="text-xs font-semibold text-foreground mb-2">
              Vite 5/6/7/8 Setup (<code>vite.config.ts</code>) &amp; Tree-Shakable Leaf Imports
            </p>
            <CodeBlock>{`// vite.config.ts (Vite 5–7 Rollup & Vite 8 Rolldown — zero 'use client' warnings)
import { abetaVitePlugin } from '@abeta.dev/core/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [abetaVitePlugin(), tailwindcss(), react()] });

// Leaf & domain imports (identical across Next.js App Router & Vite):
import { Button } from '@abeta.dev/ui/button';
import { SidebarProvider } from '@abeta.dev/ui/sidebar';
import { DataSheet } from '@abeta.dev/ui/data-sheet';
import { PdfCanvasViewer } from '@abeta.dev/ui/pdf-canvas';
import { createChunkRecoveryHandler, createVersionCacheEvictor } from '@abeta.dev/core/utils';
import { useConnectionQuality, useTableKeyboardNav, lazyWithRetry } from '@abeta.dev/core/hooks';
import { calculateGstTdsPaise, validateGSTIN } from '@abeta.dev/india';
import { PushProvider, NotificationBellInbox } from '@abeta.dev/push/react';
import { AuthCard, ImpersonationBanner } from '@abeta.dev/auth';`}</CodeBlock>
          </div>
        </div>

        {/* ── Theming ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>🎨 Theming &amp; WCAG 2.2 AA Color Tokens</SectionTitle>

          <p className="text-xs sm:text-sm text-muted-foreground mt-0 mb-4 leading-relaxed">
            All semantic color pairs (solid, <code>/10</code> tinted chips/badges, and <code>/15</code> hover
            surfaces) are calibrated to <strong>&ge; 4.5:1</strong> in both Light and Dark modes:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <p className="text-xs font-semibold text-foreground mb-2">
                Default Workspace (Emerald Theme)
              </p>
              <CodeBlock>{`:root {
  /* Calibrated emerald (5.98:1 solid, 5.65:1 /10 badge) */
  --primary: 142.1 76.2% 24%;
  --primary-foreground: 355.7 100% 97.3%;
}`}</CodeBlock>
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground mb-2">
                Orange Accent Theme (.theme-orange)
              </p>
              <CodeBlock>{`.theme-orange {
  /* Calibrated orange (5.08:1 solid, 4.61:1 /10 badge) */
  --primary: 24.6 95% 36%;
  --primary-foreground: 60 9.1% 97.8%;
}`}</CodeBlock>
            </div>
          </div>

          <p className="text-xs text-muted-foreground mt-3">
            Full design token reference &rarr; <strong>Foundations &amp; Docs / Design Tokens</strong> in the sidebar.
          </p>
        </div>

        {/* ── Quick Links ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>🔗 Quick Links</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <QuickLink
              href="?path=/story/foundations-docs-vite-next-js-dual-stack-guide--guide"
              icon="⚡"
              label="Vite & Next.js Dual-Stack Guide"
              subtitle="Public Next.js + Internal Vite SSO topologies & per-leaf setup"
            />
            <QuickLink
              href="?path=/story/living-enterprise-workflows-vendor-onboarding-kyc-flow--default"
              icon="🚀"
              label="Living Enterprise Workflows"
              subtitle="Vendor onboarding, invoice settlement & tenant admin"
            />
            <QuickLink
              href="?path=/story/living-enterprise-workflows-interactive-workbench--live-workbench"
              icon="🛠️"
              label="Interactive Workbench"
              subtitle="Full component playground & scenario sandboxes"
            />
            <QuickLink
              href="?path=/story/foundations-docs-how-to-use-storybook--guide"
              icon="📘"
              label="Storybook Guide"
              subtitle="Controls, 4 themes, a11y & workflow guide"
            />
            <QuickLink
              href="?path=/story/foundations-docs-design-tokens--palette"
              icon="🎨"
              label="Design Tokens"
              subtitle="Semantic color, radius & typography reference"
            />
            <QuickLink
              href="?path=/story/foundations-docs-performance-dashboard--dashboard"
              icon="📊"
              label="Performance Dashboard"
              subtitle="Live P50/P95/P99 Vitest benchmark telemetry"
            />
          </div>
        </div>

        {/* ── Commands ── */}
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground">
          <SectionTitle>⌨️ Common Commands</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { cmd: 'npm run storybook', desc: 'Start Storybook 10 dev server (port 6006)' },
              { cmd: 'npm run build-storybook', desc: 'Build static Storybook for CI/deploy' },
              { cmd: 'npm test', desc: 'Run Vitest unit, SSR & axe-core a11y suites' },
              { cmd: 'npm run build:packages', desc: 'Build all 8 modular @abeta.dev/* packages' },
              { cmd: 'npm run check:truth', desc: 'Validate all CI truth gates (Checks A–I)' },
              { cmd: 'npm run check:size', desc: 'Enforce raw & gzip leaf bundle budgets' },
            ].map(({ cmd, desc }) => (
              <div
                key={cmd}
                className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-1"
              >
                <code className="text-xs font-mono font-bold text-foreground">
                  {cmd}
                </code>
                <p className="text-xs text-muted-foreground mt-1 leading-snug">{desc}</p>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  ),
};

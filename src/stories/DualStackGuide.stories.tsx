import * as React from 'react';
import type { Meta, StoryObj } from '@storybook/react';

/**
 * Interactive visual reference for Next.js (Public/SEO/RSC) & Vite 5–8 (Internal/SSO/Subpath SPA)
 * dual-stack consumption of the @abeta.dev/* ecosystem (v0.41.0).
 */
const meta = {
  title: 'Foundations & Docs/Vite & Next.js Dual-Stack Guide',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'How to run **Next.js App Router (Public/SEO/RSC)** and **Vite 5/6/7/8 (Internal/SSO SPA)** ' +
          'from one universal `@abeta.dev/*` library (`v0.41.0`) with zero `next/*` runtime coupling, ' +
          'zero `-vite`/`-next` forks, 132 standalone per-leaf UI micro-bundles, `@abeta.dev/core/vite`, ' +
          'dual-portal cookie & subpath Service Worker isolation, and minimal JS/CSS budgets.',
      },
    },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function CodeBlock({ label, children }: { label?: string; children: string }) {
  return (
    <div className="space-y-1.5">
      {label && <p className="text-xs font-semibold text-foreground">{label}</p>}
      <pre className="rounded-xl border border-border bg-muted/70 dark:bg-muted/30 p-4 text-xs font-mono text-foreground overflow-x-auto leading-relaxed">
        <code>{children}</code>
      </pre>
    </div>
  );
}

function Pill({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
        accent
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-muted text-muted-foreground'
      }`}
    >
      {children}
    </span>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-lg font-bold text-foreground mb-4 pb-3 border-b border-border">
      {children}
    </h2>
  );
}

function BenefitCard({
  tag,
  title,
  summary,
  detail,
}: {
  tag: string;
  title: string;
  summary: string;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-2">
      <span className="inline-block text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
        {tag}
      </span>
      <h3 className="text-sm font-bold text-foreground">{title}</h3>
      <p className="text-xs text-foreground/90 leading-relaxed">{summary}</p>
      <p className="text-xs text-muted-foreground leading-relaxed">{detail}</p>
    </div>
  );
}

function DualStackGuideDoc() {
  return (
    <div className="min-h-screen bg-background text-foreground p-6 sm:p-10 font-sans">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Hero */}
        <header className="rounded-2xl border border-border bg-card p-6 sm:p-10 shadow-xs text-card-foreground space-y-4">
          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
              Vite 5–8 &amp; Next.js Dual-Stack Consumption Guide
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              One universal <code className="text-foreground">@abeta.dev/*</code> package suite powers
              both <strong className="text-foreground">public SEO/RSC Next.js pages</strong> and{' '}
              <strong className="text-foreground">internal SSO Vite SPAs</strong> (even inside the same
              monorepo or behind the same reverse proxy) with{' '}
              <strong className="text-foreground">0 runtime <code>next/*</code> dependencies</strong>,{' '}
              <strong className="text-foreground">0 <code>@radix-ui/*</code> peers</strong>, and{' '}
              <strong className="text-foreground">132 standalone per-leaf UI micro-bundles</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Pill accent>v0.41.0</Pill>
            <Pill>Next.js App Router (Public / SEO / RSC)</Pill>
            <Pill>Vite 5 / 6 / 7 / 8 (Internal / SSO SPA)</Pill>
            <Pill>@abeta.dev/core/vite</Pill>
            <Pill>132 UI Micro-Bundles (99 Zero-Dep)</Pill>
            <Pill>AST Browser process-Safe</Pill>
          </div>
        </header>

        {/* Why One Universal Suite */}
        <section className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground space-y-4">
          <SectionHeading>Why One Universal Library Beats Framework Forks</SectionHeading>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <BenefitCard
              tag="Zero Coupling"
              title="0 next/* & 0 @radix-ui/* Runtime Deps"
              summary="Every runtime package ships pure React 18/19 + TypeScript with zero Next.js router, image, header, or next-themes coupling."
              detail="The 'use client' banner on interactive leaves is a passive string literal ignored at runtime by browsers and silenced cleanly in Vite by abetaVitePlugin()."
            />
            <BenefitCard
              tag="Singleton Integrity"
              title="Shared React Context & Ref-Counted Locks"
              summary="Because there are no -vite or -next fork packages, apps never split AuthClientProvider, PushProvider, SidebarProvider, or useFocusTrap scroll locks."
              detail="Verified in CI across 6 packed-tarball external consumer fixtures including Vite 8 + Tailwind v4 + /admin/ subpath SSO + Vite SSR."
            />
            <BenefitCard
              tag="Runtime Safety"
              title="AST-Verified Browser process Guard"
              summary="Every compiled .js/.cjs bundle across all 7 browser packages is AST-scanned in CI for zero unguarded process references."
              detail="Guarantees zero ReferenceError: process is not defined crashes in native Vite ESM browsers without needing process polyfills."
            />
            <BenefitCard
              tag="Minimal Footprint"
              title="100% Leaf Parity (132 Micro-Bundles)"
              summary="Every non-deprecated UI component has its own @abeta.dev/ui/<leaf> export inside an isolated dist/leaves/<leaf>/ directory."
              detail="Public pages import only zero-dep leaves (button, card, badge) and scan per-leaf @source paths — shipping 0 KB of auth, push, DataSheet, or PDF code."
            />
          </div>
        </section>

        {/* Three Production Topologies */}
        <section className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground space-y-4">
          <SectionHeading>Three Production Topologies (Public + Internal Pages)</SectionHeading>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="p-3 font-bold text-foreground">Topology</th>
                  <th className="p-3 font-bold text-foreground">Public Pages</th>
                  <th className="p-3 font-bold text-foreground">Internal SSO Pages</th>
                  <th className="p-3 font-bold text-foreground">Best Fit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-muted-foreground">
                <tr>
                  <td className="p-3 font-semibold text-foreground">A. Single Next.js App Router</td>
                  <td className="p-3"><code>(public)</code> pure RSC + zero-dep leaves (<code>@abeta.dev/india</code>, <code>@abeta.dev/ui/button</code>)</td>
                  <td className="p-3"><code>(internal)/layout.tsx</code> client shell with <code>AuthClientProvider</code>, <code>PushProvider</code>, <code>SidebarProvider</code></td>
                  <td className="p-3">Unified deployment, shared Server Actions / BFF</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-foreground">B. Dual-App Monorepo (Next.js + Vite)</td>
                  <td className="p-3">Next.js App Router SSR/ISR at <code>/</code></td>
                  <td className="p-3">Static Vite 8 SPA on CDN/S3/Nginx at <code>/admin/</code> (<code>0</code> Node runtime)</td>
                  <td className="p-3">Independent deploy cadence, static CDN admin console, strict blast-radius isolation</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-foreground">C. Single Vite SPA / Hybrid SSR</td>
                  <td className="p-3">Lightweight public route chunks (or React Router v7 / TanStack Start SSR)</td>
                  <td className="p-3">Code-split behind <code>lazyWithRetry</code> + <code>createChunkRecoveryHandler</code></td>
                  <td className="p-3">SPA-first products or non-Next.js Vite meta-frameworks</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* How to Consume for Maximum Benefit */}
        <section className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground space-y-5">
          <SectionHeading>How to Consume v0.41.0 for Maximum Benefit</SectionHeading>

          <CodeBlock label="1. Vite 5 / 6 / 7 / 8 — Zero-Warning Build Plugin (@abeta.dev/core/vite)">
{`// vite.config.ts (works identically on Vite 5–7 Rollup and Vite 8 Rolldown + configEnvironment SSR)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { abetaVitePlugin } from "@abeta.dev/core/vite";

export default defineConfig({
  base: "/admin/", // Set for subpath SSO deployments
  // enforce: "post" runs after tailwindcss() & react() with 0 directive or rolldown/rollup conflict warnings
  plugins: [abetaVitePlugin(), tailwindcss(), react()],
});`}
          </CodeBlock>

          <CodeBlock label="2. Per-Leaf Imports + Per-Leaf Tailwind CSS v4 @source (Smallest JS & CSS)">
{`/* src/index.css (Vite) or app/globals.css (Next.js) */
@import "tailwindcss";
@import "@abeta.dev/ui/theme.css";        /* or @abeta.dev/ui/tokens-base.css for custom host tokens */

/* Scan ONLY the isolated dist/leaves/<leaf>/ folders you import (never the full barrel): */
@source "../node_modules/@abeta.dev/ui/dist/leaves/button";
@source "../node_modules/@abeta.dev/ui/dist/leaves/card";
@source "../node_modules/@abeta.dev/ui/dist/leaves/badge";
@source "../node_modules/@abeta.dev/ui/dist/leaves/sidebar";
@source "../node_modules/@abeta.dev/ui/dist/leaves/data-sheet";

/* Zero-Tailwind apps: drop tailwindcss + @tailwindcss/vite and import once in src/main.tsx: */
/* import "@abeta.dev/ui/style.css"; */`}
          </CodeBlock>

          <CodeBlock label="3. Dual-Portal Isolation (Same-Origin Public / + Internal Vite /admin/)">
{`// apps/admin (served at https://app.example.com/admin/)
import { PushClient, VapidPushAdapter, createBffPushTransport } from "@abeta.dev/push";
import { PushProvider, NotificationBellInbox } from "@abeta.dev/push/react";
import { SidebarProvider } from "@abeta.dev/ui/sidebar";

// a) Subpath SW auto-infers scope "/admin/", partitions IndexedDB by device:/admin/,
//    persists subpath apiBaseUrl ("/api/admin"), and prevents cross-scope SW spoofing:
//    (On a root "/" public SW, pass excludeScopePaths: ["/admin/"] or self.ABETA_PUSH_EXCLUDE_SCOPES = ["/admin/"])
const pushClient = new PushClient({
  adapter: new VapidPushAdapter({ serviceWorkerUrl: \`\${import.meta.env.BASE_URL}sw.js\` }),
  transport: createBffPushTransport({ baseUrl: "/api/admin" }),
  deviceIdStorageKey: "admin_push_device_id",
  broadcastChannelName: "admin-push-sync",
  consentVersion: "v1.0",
});

// b) Hydration-safe scoped Sidebar cookie (RFC 6265/6265bis validated + automatic ; Secure over HTTPS):
export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <PushProvider client={pushClient}>
      <SidebarProvider cookieName="admin_sidebar_state" cookiePath="/admin">
        <NotificationBellInbox channelScope="admin:ops" />
        {children}
      </SidebarProvider>
    </PushProvider>
  );
}`}
          </CodeBlock>

          <CodeBlock label="4. Route Code-Splitting, Stale-Chunk Recovery & Localhost Vite Dev PDF Worker">
{`// Keep public initial chunks tiny & recover smoothly across rolling static CDN deploys:
import { createChunkRecoveryHandler } from "@abeta.dev/core/utils";
import { lazyWithRetry } from "@abeta.dev/core/hooks";
import { PdfCanvasViewer } from "@abeta.dev/ui/pdf-canvas";

export const chunkRecovery = createChunkRecoveryHandler({ cooldownMs: 30_000 });
const InternalWorkspace = lazyWithRetry(() => import("./InternalWorkspace"), {
  recoveryHandler: chunkRecovery,
});

// Localhost HTTP Vite dev worker URLs (http://localhost|127.0.0.1|[::1]) pass isSafePdfWorkerSrc():
const workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
// <PdfCanvasViewer file={invoiceUrl} pdfjsLib={pdfjsLib} workerSrc={workerSrc} />`}
          </CodeBlock>

          <CodeBlock label="5. Next.js App Router Public RSC Page (0 KB Client JS for Statutory Logic)">
{`// app/page.tsx (React Server Component — pure Node/RSC imports, zero 'use client')
import { calculateGSTSplit, calculateTDS, validateGSTIN } from "@abeta.dev/india";
import { VendorCheckout } from "../modules/settlement";

export default function PublicCheckoutPage() {
  const gstin = "27AAPFU0939F1ZV";
  const gst = calculateGSTSplit(125000, 18, true, false);
  const netPayable = Math.max(0, gst.totalPayable - calculateTDS(gst.baseAmount, 2));
  return <VendorCheckout gstin={gstin} valid={!validateGSTIN(gstin)} netPayable={netPayable} />;
}`}
          </CodeBlock>

          <CodeBlock label="6. Consent-Gated Field Observability, Core Web Vitals & W3C Trace Context (@abeta.dev/analytics)">
{`// app/providers.tsx ("use client") — zero pre-consent storage/DOM/flush side effects
import { observeWebVitals, createWebVitalsAnalyticsReporter, createObservabilityHeaders } from "@abeta.dev/analytics";
import { AnalyticsProvider, useAnalytics } from "@abeta.dev/analytics/react";

// <AnalyticsProvider config={{ appId: "vendor-portal", consentRequired: true, respectDoNotTrack: true }}>
// Inside a client child:
// const { track, consentGranted, setConsent } = useAnalytics();
// useEffect(() => observeWebVitals(createWebVitalsAnalyticsReporter({ track })), [track]);
// Attach W3C traceparent + x-request-id on BFF calls:
// fetch("/api/v1/settlements", { headers: createObservabilityHeaders() });`}
          </CodeBlock>
        </section>

        {/* Runnable Starters & Links */}
        <section className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs text-card-foreground space-y-3">
          <SectionHeading>Runnable Templates &amp; Full Documentation</SectionHeading>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <a
              href="https://github.com/Abeta-dev/react-libs/tree/main/examples/nextjs-app-router"
              className="rounded-xl border border-border bg-muted/30 p-4 hover:border-primary/50 transition-colors no-underline space-y-1"
            >
              <div className="font-bold text-foreground">Next.js App Router Starter</div>
              <p className="text-muted-foreground">Public RSC statutory engine + consent-gated field observability &amp; per-leaf UI.</p>
            </a>
            <a
              href="https://github.com/Abeta-dev/react-libs/tree/main/examples/vite-react-19"
              className="rounded-xl border border-border bg-muted/30 p-4 hover:border-primary/50 transition-colors no-underline space-y-1"
            >
              <div className="font-bold text-foreground">Vite 8 + React 19 Starter</div>
              <p className="text-muted-foreground"><code>abetaVitePlugin()</code> + <code>@tailwindcss/vite</code> + <code>lazyWithRetry</code>.</p>
            </a>
            <a
              href="https://github.com/Abeta-dev/react-libs/blob/main/docs/recipes/vite-and-dual-app-architecture.md"
              className="rounded-xl border border-border bg-muted/30 p-4 hover:border-primary/50 transition-colors no-underline space-y-1"
            >
              <div className="font-bold text-foreground">Full Dual-App Recipe</div>
              <p className="text-muted-foreground">Nginx/CDN proxy checklist, subpath push SW, and pre-ship gates.</p>
            </a>
            <a
              href="https://github.com/Abeta-dev/react-libs/blob/main/docs/recipes/frontend-observability-and-nextjs-architecture.md"
              className="rounded-xl border border-border bg-muted/30 p-4 hover:border-primary/50 transition-colors no-underline space-y-1"
            >
              <div className="font-bold text-foreground">Field Observability Recipe</div>
              <p className="text-muted-foreground">Consent gating, typed taxonomies, Core Web Vitals, error reporting &amp; W3C traces.</p>
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Side-by-side Next.js (Public/SEO) and Vite 5–8 (Internal/SSO) architecture & consumption guide. */
export const Guide: Story = {
  render: () => <DualStackGuideDoc />,
};

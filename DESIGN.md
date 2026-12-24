# DESIGN.md — Design System & Craft Specification

> **@abeta.dev Design System Architecture (`v0.40.0`)**  
> **Source of Truth:** `packages/ui/src/styles/theme.css`, `packages/ui/src/styles/tokens-base.css`, `src/styles/theme.css`, `src/styles/tokens-base.css`, & `src/styles/tailwind-bundle.css`  
> **Foundation:** React 19 / 18, Tailwind CSS v4 (`@theme inline` & `@theme default inline`), Zero-Dependency Native Primitives + Base UI (`@base-ui/react`)  
> **Standards Compliance:** WCAG 2.2 AA (`>= 4.5:1` solid & tinted surfaces across Light and Dark), Section 508, Impeccable Craft Guidelines

---

## 1. Design System Philosophy

1. **Zero-Runtime CSS Overhead**: Styles compile ahead-of-time via Tailwind CSS v4 (`@theme inline`) and canonical Tailwind cascade layers (`@layer theme, base, components, utilities;`, with `:root`/`.dark`/`.theme-orange` in `@layer base` and elevation/overlay animations in `@layer components`). Hosts choose `@abeta.dev/ui/theme.css`, collision-free `@abeta.dev/ui/tokens-base.css` (`--abeta-*` adapters), or standalone precompiled `@abeta.dev/ui/style.css` (`@layer abeta-ui`).
2. **Accessible by Construction (WCAG 2.2 AA)**: Every semantic role (`primary`, `success`, `warning`, `destructive`, `info`, `muted-foreground`, `.theme-orange`) passes `>= 4.5:1` on solid buttons, `/10` resting tinted chips/badges, and `/15` hover surfaces in both Light and Dark polarities, backed by automated luminance contrast assertions and `axe-core` tests.
3. **Base UI Headless & Native Foundations**: Overlays (`Dialog`, `Drawer`, `Popover`, `Tooltip`, `Command`) leverage Base UI (`@base-ui/react`) or zero-dependency keyboard focus traps (`InfoTip`, `NotificationBellInbox`, `Toast`), enforcing `>= 44px` mobile touch targets (`min-h-11`), `React.useId()` pairings, and `Escape` dismissal.
4. **Anti-Slop Craft Integrity**: Verified with `impeccable detect` (zero broken images, zero uncalibrated AI indigo/violet gradients, zero `animate-bounce` easings).

---

## Colors

Hues are expressed as HSL channel tokens in `packages/ui/src/styles/theme.css` (and synced `src/styles/theme.css`) plus CSS color values in `packages/ui/src/styles/tokens-base.css` (`src/styles/tokens-base.css`) for effortless opacity compounding (`bg-primary/10`, `bg-warning/10`).

### Semantic Color Matrix (Light & Dark — All `>= 4.5:1` WCAG 2.2 AA)

| Role | Light (`:root`) | Dark (`.dark`) | Contrast Safeguard |
| :--- | :--- | :--- | :--- |
| **Background / Foreground** | `210 20% 98%` / `222.2 84% 4.9%` | `222.2 84% 4.9%` / `210 40% 98%` | `> 15:1` body ink legibility |
| **Card / Popover** | `0 0% 100%` | `222.2 84% 4.9%` | Crisp surface elevation with `--border` |
| **Primary (Emerald)** | `142.1 76.2% 24%` (`fg: 355.7 100% 97.3%`) | `142.1 70.6% 48%` (`fg: 144.9 80.4% 10%`) | `5.98:1` solid, `5.65:1` `/10`, `5.23:1` `/15` (Light); `>= 7.35:1` (Dark) |
| **Primary (`.theme-orange`)** | `24.6 95% 36%` (`fg: 60 9.1% 97.8%`) | `24.6 95% 53.1%` (`fg: 20 14.3% 10%`) | `5.08:1` solid, `4.61:1` `/10` (Light); `>= 6.2:1` (Dark) |
| **Muted / Muted-FG** | `210 40% 96.1%` / `215.4 16.3% 40%` | `217.2 32.6% 17.5%` / `215 20.2% 65.1%` | `5.58:1` on `--muted`, `6.11:1` on `--card` |
| **Success** | `160 84% 23%` (`fg: 0 0% 100%`) | `160 72% 46%` (`fg: 156 80% 8%`) | `6.45:1` solid, `5.33:1` `/10` (Light); `>= 7.56:1` (Dark) |
| **Warning** | `32 95% 29%` (`fg: 0 0% 100%`) | `38 92% 58%` (`fg: 24 80% 10%`) | `6.37:1` solid, `5.27:1` `/10` (Light); `>= 8.37:1` (Dark) |
| **Destructive** | `0 78% 40%` (`fg: 210 40% 98%`) | `0 84.2% 65%` (`fg: 222.2 84% 4.9%`) | `6.45:1` solid, `5.44:1` `/10` (Light); `>= 5.27:1` (Dark) |
| **Info** | `217 91% 42%` (`fg: 0 0% 100%`) | `213 94% 64%` (`fg: 222.2 84% 4.9%`) | `6.63:1` solid, `5.44:1` `/10` (Light); `>= 5.81:1` (Dark) |
| **Border / Input** | `214.3 31.8% 91.4%` | `217.2 32.6% 17.5%` | Structural separation without harsh edges |

### Okabe-Ito Colorblind-Safe Data Visualization Palette
- `--chart-1`: Cobalt Blue (`210 100% 35%` light / `205 100% 65%` dark)
- `--chart-2`: Amber Orange (`38 100% 45%` light / `38 100% 55%` dark)
- `--chart-3`: Teal Green (`164 100% 31%` light / `164 80% 50%` dark)
- `--chart-4`: Vermillion Red (`26 100% 42%` light / `26 100% 60%` dark)
- `--chart-5`: Sky Blue (`202 80% 63%` light / `202 90% 70%` dark)

---

## Typography

**Inter** (`--font-sans`) anchors high-density tables and UI controls; **Outfit** (`--font-display`) anchors workspace headings; **JetBrains Mono** / `font-mono tabular-nums` aligns GSTIN, PAN, INR amounts, and ledger numbers.

| Scale | Class | Size / Line Height | Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Micro | `text-xs` | `12px / 16px` | `tracking-normal` | Helper text, chips, badges, metadata |
| Body | `text-sm` | `14px / 20px` | `tracking-normal` | Controls, buttons, table cells |
| Base | `text-base` | `16px / 24px` | `tracking-normal` | Dialog body copy, mobile inputs (prevents iOS zoom) |
| Heading | `text-lg`–`text-2xl` | `18px`–`24px` | `tracking-tight` | Card headers, drawer titles, page headers |
| Hero | `text-3xl`–`text-4xl` | `30px`–`36px` | `tracking-tighter` | KPI statistics and overview banners |

---

## Spacing & Density

Anchored to a **4px base grid** (`--radius: 0.5rem`, `--page-padding: 1.5rem`):
- **Micro (`4px`–`8px`)**: Icon-to-label gap (`gap-2`), chip gaps (`gap-1.5`), badge padding (`px-2.5 py-0.5`).
- **Component (`12px`–`16px`)**: Form stacks (`space-y-4`), card padding (`p-4`/`p-6`), table cell padding (`py-3 px-4`).
- **Touch Targets**: Interactive mobile controls enforce `>= 44px` (`min-h-11` / `h-11 sm:h-9`) or non-overlapping pseudo-hitboxes (`after:-inset-y-2 after:-right-2 after:left-0`).

---

## Motion & Reduced Motion

- Smooth deceleration only: `ease-out` / `cubic-bezier(0.16, 1, 0.3, 1)` at `100ms`–`300ms` (never `animate-bounce`).
- Global `@media (prefers-reduced-motion: reduce)` override plus `motion-reduce:transition-none` / `motion-reduce:animate-none` on spinners and progress bars (`CountdownUndoToast`, `Button`).

---

## Components

Every interactive surface across `@abeta.dev/ui` (132 standalone per-leaf micro-bundles incl. 99 zero-dependency leaves + 21 Base UI-only leaves + isolated `./input-otp`, `./resizable`, `./sonner` + zero-heavy-optional-peer root with zero `@radix-ui/*`), `@abeta.dev/india/react`, `@abeta.dev/india/upi-qr`, `@abeta.dev/talent`, `@abeta.dev/auth`, and `@abeta.dev/push/react` adheres to:

| Component Family | Key Primitives | Surface & Accessibility Contract |
| :--- | :--- | :--- |
| **Actions & Forms** | `Button`, `Input`, `RangeInputs`, `NativeSelect`, `Chip`, `ChipGroup`, `Select`, `Combobox`, `Checkbox`, `Switch`, `Slider`, `InputOTP` | `React.useId()` label/description/error wiring, `aria-invalid`, `role="alert"`, `min-h-11` mobile targets, `focus-visible:ring-2 focus-visible:ring-ring`. |
| **Layout & Navigation** | `Card`, `PageHeader`, `DetailGrid`, `AccessibleTabBar`, `Sidebar`, `Tabs`, `Pagination`, `ScrollArea` | Zero horizontal overflow at `360px`–`390px`, roving keyboard navigation, `aria-controls` only when panels exist. |
| **Overlays & Feedback** | `Dialog`, `ResponsiveDialog`, `Sheet`, `Drawer`, `Popover`, `Tooltip`, `InfoTip`, `CountdownUndoToast`, `Command`, `NotificationBellInbox` | Focus trapping (`Tab`/`Shift+Tab`), `Escape` dismiss with scoped focus restore, WCAG 1.4.13 hoverable bridge on `InfoTip`, isolated `role="status"` live regions. |
| **Data & Domain Cards** | `DataSheet`, `DataTable`, `PdfViewer`, `PdfCanvasViewer`, `KPICard`, `AmountSummaryCardIndia`, `UpiQrCard`, `ImpersonationBanner`, `NotificationPreferencesCard`, `ProofOfWorkCertificate` | Sandboxed PDF workers (`sandboxed = true`), `tabular-nums`, Okabe-Ito charts, `@media print` certificate layout, full `labels` i18n. |

---

## Anti-Slop Craft Invariants

1. **No Broken Images**: Never ship `<img src="#" />`; use semantic SVGs or complete data URIs.
2. **No Uncalibrated AI Gradients**: Never apply generic `from-indigo-600 to-indigo-800` or violet-to-cyan fills.
3. **No Bounce Easing**: Use smooth ease-out transitions only.
4. **Automated Verification**: Run `impeccable detect --json src/ packages/ examples/` and `impeccable doctor --json` before release.

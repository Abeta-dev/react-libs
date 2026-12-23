# ADR 0002: Peer vs Optional Dependencies and Dependency Surface Minimization

## Status
Accepted

## Context
A major criticism of enterprise component libraries is "dependency bloat" — forcing consumers to install dozens of heavy third-party packages (e.g., `xlsx`, `jspdf`, `recharts`, `react-pdf`, `canvas-confetti`) even if they only need core UI primitives such as buttons, dialogs, badges, and form fields. Bundling these unconditionally in `dependencies` leads to:
1. Massive `node_modules` installations (>100MB).
2. Risk of version conflicts (e.g., conflicting versions of `recharts` or `jspdf` between host app and library).
3. Inability of bundlers to tree-shake unused native/binary dependencies.

## Decision
We establish a 3-tier dependency architecture:
1. **Core Direct Dependencies**:
   - Only lightweight, universally required styling utilities belong in `@abeta.dev/ui` `dependencies`:
     - `clsx`, `tailwind-merge` (class utility)
     - `class-variance-authority` (component variants)
2. **Standard Peer Dependencies**:
   - `@abeta.dev/core` (`>=0.31.0 <1.0.0`, shared singleton for hooks/focus-trap)
   - `react` (`^18.2.0 || ^19.0.0`)
   - `react-dom` (`^18.2.0 || ^19.0.0`)
   - `lucide-react` (`>=0.450.0`)
3. **Optional Peer Dependencies & Native Zero-Radix Primitives**:
   - Core HTML/state primitives (`Slot`, `Separator`, `Label`, `AspectRatio`, `Progress`, `Avatar`, `Switch`, `Checkbox`, `Toggle`, `ToggleGroup`, `Collapsible`, `Accordion`, `Tabs`, `RadioGroup`) are implemented natively with zero external `@radix-ui/*` runtime dependencies, enabling 58 zero-Radix leaf subpaths on `@abeta.dev/ui`.
   - The remaining 13 overlay/floating/scroll/slider `@radix-ui/react-*` packages (`alert-dialog`, `context-menu`, `dialog`, `dropdown-menu`, `hover-card`, `menubar`, `navigation-menu`, `popover`, `scroll-area`, `select`, `slider`, `toast`, `tooltip`) and specialized feature libraries are declared as optional peers under `peerDependencies` and marked in `peerDependenciesMeta`:
     - `recharts` (for `ChartContainer`, `ChartTooltip`, `ChartLegend`)
     - `canvas-confetti` (for confetti micro-interactions)
     - `embla-carousel-react` (for `Carousel`)
     - `cmdk` (for `Command` dialog)
     - `vaul` (for `Drawer`)
     - `react-hook-form` (for `Form`)
     - `react-day-picker` (for `Calendar`)
     - `next-themes` (for `ThemeProvider`)
     - `react-pdf` (isolated under `./pdf` subpath)
     - `xlsx`, `jspdf`, `jspdf-autotable` (for export utilities)
4. **Subpath & Dynamic Boundary Isolation**:
   - Features requiring optional peers are either isolated in dedicated subpaths (e.g., `@abeta.dev/react-libs/pdf`) or gracefully degrade / warn if the peer is missing at runtime.

## Consequences
- **Positive**:
  - Core package installation footprint is minimized.
  - Consumers install only the heavy libraries they actually use in their application.
  - No peer dependency installation warnings in npm 7+ for optional tools.
- **Negative**:
  - Developers using `Chart` or `PdfViewer` must explicitly install the corresponding peer package in their application. Documented in `README.md` and `MIGRATION.md`.

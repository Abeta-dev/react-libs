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
   - `@abeta.dev/core` (`>=0.42.0 <0.43.0`: lockstep floor capped at the next 0.x minor, which `scripts/verify-release-version.mjs` requires exactly; shared singleton for hooks/focus-trap)
   - `react` (`^18.2.0 || ^19.0.0`)
   - `react-dom` (`^18.2.0 || ^19.0.0`)
   - `lucide-react` (`>=0.450.0`)
3. **Optional Peer Dependencies, Native Zero-Dependency Primitives & Single `@base-ui/react` Peer**:
   - All 27 legacy `@radix-ui/react-*` packages have been eliminated from the repository (`0` Radix packages remain).
   - Core HTML/state primitives (`Slot`, `Separator`, `Label`, `AspectRatio`, `Progress`, `Avatar`, `Switch`, `Checkbox`, `Toggle`, `ToggleGroup`, `Collapsible`, `Accordion`, `Tabs`, `RadioGroup`, and `Toast`) are implemented natively with zero external headless-UI runtime dependencies, enabling 99 zero-dependency leaf subpaths across 132 standalone per-leaf micro-bundles on `@abeta.dev/ui` (100% root-to-leaf parity so no consumer ever has to import the root barrel).
   - Floating overlays, menus, select, scroll-area, sidebar, and slider (`Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, `Sidebar`, `Slider`) run on a single optional peer `@base-ui/react` (`>=1.0.0 <2.0.0`), alongside specialized widget optional peers marked in `peerDependenciesMeta`:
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

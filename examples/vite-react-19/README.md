# Vite + React 19 Starter (`@abeta.dev/*`, Zero-Tailwind Setup)

Minimal runnable Vite + React 19 starter demonstrating the modular `@abeta.dev/*` ecosystem **without configuring Tailwind CSS**:

- **Zero-Tailwind styling** via precompiled `import "@abeta.dev/ui/style.css";` in `src/main.tsx`.
- **Core UI leaf primitives** (`@abeta.dev/ui/button`, `@abeta.dev/ui/card`, `@abeta.dev/ui/badge`) — zero `@radix-ui/*` peers installed.
- **India FinTech components** (`AmountSummaryCardIndia` from `@abeta.dev/india/react` and `UpiQrCard` from `@abeta.dev/india/upi-qr`).
- **Talent & verification components** (`CheckpointRunner`, `ProofOfWorkCertificate`) from `@abeta.dev/talent`.

## Quick Start

```bash
npm install
npm run dev
```

Open the local Vite URL (default [http://localhost:5173](http://localhost:5173)) in your browser.

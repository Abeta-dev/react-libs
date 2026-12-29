---
name: react-libs-talent
description: Implementation guide for @abeta.dev/talent (v0.42.0) — ProofOfWorkCertificate, CheckpointRunner, DiagnosticQuiz, PipelineKanban, ProofOfWorkCard, MatchScoreGauge, RadarSweep, and SalaryRangeDisplay for React 19.
---

# `@abeta.dev/talent` Skill (`v0.42.0`)

## Installation

```bash
npm install @abeta.dev/talent @abeta.dev/ui @abeta.dev/core @base-ui/react lucide-react
```

`@abeta.dev/talent` imports exclusively from `@abeta.dev/ui` leaf subpaths (`./utils`, `./button`, `./badge`, `./card`, `./dialog`, `./proof-of-work-certificate`, `./pipeline-kanban`; peer range `@abeta.dev/ui >=0.42.0 <0.43.0`), requiring zero other optional `@abeta.dev/ui` peers. Add `@source "../node_modules/@abeta.dev/talent/dist";` (plus `@source "../node_modules/@abeta.dev/ui/dist/leaves/proof-of-work-certificate";` and `@source "../node_modules/@abeta.dev/ui/dist/leaves/pipeline-kanban";` when using per-leaf scanning with `ProofOfWorkCertificate` or `PipelineKanban`) to your Tailwind CSS v4 stylesheet, or import `@abeta.dev/ui/style.css` without Tailwind.

## Exported Components (`'use client'`)

| Component | Key Props & Capabilities |
| :--- | :--- |
| `ProofOfWorkCertificate` | Required: `certificateId`, `recipientName`, `projectTitle`. Built-in `@media print` single-page PDF layout, hydration-safe date rendering, Web Share API + clipboard fallback. |
| `CheckpointRunner` | Sequential hands-on milestone runner with runnable command snippets, expandable hints, evidence capture, and progress tracking. |
| `DiagnosticQuiz` | Multi-step interactive skills assessment modal with radio accessibility and weighted track recommendations. |
| `PipelineKanban` | Multi-stage candidate evaluation / hiring pipeline board (re-export of `@abeta.dev/ui/pipeline-kanban`; cards are buttons only when `onCardClick` is passed). |
| `ProofOfWorkCard` (`MetricVerificationCard`) | Compact verifiable project/metric summary card. |
| `MatchScoreGauge` | Radial percentage match gauge for candidate/role scoring. |
| `RadarSweep` | Multi-axis competency radar visualization. |
| `SalaryRangeDisplay` (`MetricRangeDisplay`, `CompensationRangeDisplay`) | Visual compensation/range indicator bar. |

## Optional Enhancements

- Install optional peer `canvas-confetti` to enable celebration bursts on quiz/checkpoint completion.

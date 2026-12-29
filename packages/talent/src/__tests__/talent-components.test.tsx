import * as React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import axe from "axe-core";
import { PipelineKanban as UiPipelineKanban } from "@abeta.dev/ui/pipeline-kanban";
import {
  MatchScoreGauge,
  SalaryRangeDisplay,
  MetricRangeDisplay,
  CompensationRangeDisplay,
  ProofOfWorkCard,
  MetricVerificationCard,
  ProofOfWorkCertificate,
  RadarSweep,
  PipelineKanban,
  DiagnosticQuiz,
  CheckpointRunner,
} from "@abeta.dev/talent";

describe("@abeta.dev/talent component suite", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("MatchScoreGauge", () => {
    it("renders clamped scores, grade bands, custom thresholds, and passes axe", async () => {
      const { container } = render(
        <div>
          <MatchScoreGauge score={92} label="Architecture Fit" sublabel="Top decile" />
          <MatchScoreGauge score={74} label="Systems Fit" />
          <MatchScoreGauge score={55} label="Frontend Fit" />
          <MatchScoreGauge score={25} label="Ops Fit" showGrade={false} />
          <MatchScoreGauge
            score={140}
            label="Clamped High"
            thresholds={{ aPlus: 95, a: 80, b: 60 }}
          />
          <MatchScoreGauge score={-15} label="Clamped Low" />
        </div>
      );

      const meters = screen.getAllByRole("meter");
      expect(meters).toHaveLength(6);
      expect(meters[0]).toHaveAttribute("aria-valuenow", "92");
      expect(meters[0]).toHaveAttribute("aria-label", "Architecture Fit");
      expect(screen.getAllByText("Grade A+")).toHaveLength(2);
      expect(screen.getByText("Grade A")).toBeInTheDocument();
      expect(screen.getByText("Grade B")).toBeInTheDocument();
      expect(screen.getByText("Top decile")).toBeInTheDocument();
      expect(meters[4]).toHaveAttribute("aria-valuenow", "100");
      expect(meters[5]).toHaveAttribute("aria-valuenow", "0");

      expect((await axe.run(container)).violations).toEqual([]);
    });
  });

  describe("SalaryRangeDisplay & aliases", () => {
    it("renders badge and card variants with breakdowns, edge ranges, and passes axe", async () => {
      expect(MetricRangeDisplay).toBe(SalaryRangeDisplay);
      expect(CompensationRangeDisplay).toBe(SalaryRangeDisplay);

      const { container } = render(
        <div>
          <SalaryRangeDisplay min={120} max={180} unit="k" period="yr" variant="badge" />
          <SalaryRangeDisplay min={90} currencySymbol="€" unit="k" variant="badge" />
          <SalaryRangeDisplay max={250} unit="k" variant="badge" />
          <SalaryRangeDisplay variant="badge" />
          <SalaryRangeDisplay
            min={35}
            max={50}
            currencySymbol="₹"
            unit="L"
            label="Annual Package"
            variant="card"
            breakdown={{ fixed: 32, variable: 6, equity: 12 }}
          />
          <SalaryRangeDisplay
            min={100}
            max={140}
            unit="k"
            variant="card"
            items={[
              { label: "Base", value: "$100k" },
              { label: "Bonus", value: "$40k" },
            ]}
          />
        </div>
      );

      expect(screen.getByText("$120k - $180k")).toBeInTheDocument();
      expect(screen.getByText("€90k+")).toBeInTheDocument();
      expect(screen.getByText("Up to $250k")).toBeInTheDocument();
      expect(screen.getByText("Competitive")).toBeInTheDocument();
      expect(screen.getByText("Annual Package")).toBeInTheDocument();
      expect(screen.getByText("₹32L")).toBeInTheDocument();
      expect(screen.getByText("₹6L")).toBeInTheDocument();
      expect(screen.getByText("₹12L")).toBeInTheDocument();
      expect(screen.getByText("$100k")).toBeInTheDocument();

      expect((await axe.run(container)).violations).toEqual([]);
    });
  });

  describe("ProofOfWorkCard & MetricVerificationCard", () => {
    it("renders verified artifacts across icon types, metric labels, tags, links, and passes axe", async () => {
      expect(MetricVerificationCard).toBe(ProofOfWorkCard);

      const { container } = render(
        <div>
          <ProofOfWorkCard
            item={{
              title: "Distributed Cache Engine",
              type: "github",
              description: "Lock-free LRU cache with Prometheus telemetry.",
              score: 96,
              verified: true,
              tags: ["Go", "OTel"],
              linkUrl: "https://example.com/repo",
              linkLabel: "Inspect PR",
            }}
          />
          <ProofOfWorkCard
            item={{
              title: "Cloud Security Cert",
              type: "certificate",
              metricLabel: "Top 1%",
            }}
          />
          <ProofOfWorkCard
            item={{
              title: "Custom Architecture Review",
              type: "architecture",
              icon: <span data-testid="custom-icon">★</span>,
            }}
          />
        </div>
      );

      expect(screen.getByText("Distributed Cache Engine")).toBeInTheDocument();
      expect(screen.getByText("96/100")).toBeInTheDocument();
      expect(screen.getByText("Top 1%")).toBeInTheDocument();
      expect(screen.getByText("Go")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Inspect PR" })).toHaveAttribute(
        "href",
        "https://example.com/repo"
      );
      expect(screen.getByTestId("custom-icon")).toBeInTheDocument();

      expect((await axe.run(container)).violations).toEqual([]);
    });
  });

  describe("ProofOfWorkCertificate", () => {
    it("renders verifiable certificate, handles print, clipboard copy, native share, and passes axe", async () => {
      const onPrint = vi.fn();
      const writeText = vi.fn().mockResolvedValue(undefined);
      const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
      const originalShare = Object.getOwnPropertyDescriptor(navigator, "share");

      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: undefined,
      });

      try {
        const { container } = render(
          <ProofOfWorkCertificate
            certificateId="CERT-2026-0091"
            recipientName="Aarav Sharma"
            recipientHandle="@aarav_dev"
            projectTitle="Event-Driven Payment Gateway"
            projectSlug="payment-gateway"
            issueDate="2026-12-24"
            issuerName="Abeta Open Lab"
            skills={["TypeScript", "React 19", "Go"]}
            verificationUrl="https://abeta.dev/verify/CERT-2026-0091"
            onPrint={onPrint}
          />
        );

        expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
        expect(screen.getByText("@aarav_dev")).toBeInTheDocument();
        expect(screen.getByText("Event-Driven Payment Gateway")).toBeInTheDocument();
        expect(screen.getByText("2026-12-24")).toBeInTheDocument();
        expect(screen.getByText("TypeScript")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /print or save certificate/i }));
        expect(onPrint).toHaveBeenCalledTimes(1);

        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /copy verification link/i }));
        });
        expect(writeText).toHaveBeenCalledWith("https://abeta.dev/verify/CERT-2026-0091");
        expect(screen.getByText("Copied!")).toBeInTheDocument();

        // Fallback share triggers clipboard copy when navigator.share is absent
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /share certificate/i }));
        });
        expect(writeText).toHaveBeenCalledTimes(2);

        expect((await axe.run(container)).violations).toEqual([]);
      } finally {
        if (originalClipboard) {
          Object.defineProperty(navigator, "clipboard", originalClipboard);
        } else {
          Reflect.deleteProperty(navigator, "clipboard");
        }
        if (originalShare) {
          Object.defineProperty(navigator, "share", originalShare);
        } else {
          Reflect.deleteProperty(navigator, "share");
        }
      }
    });

    it("supports custom onShare callback and omits toolbar when showActions is false", () => {
      const onShare = vi.fn();
      const { rerender } = render(
        <ProofOfWorkCertificate
          certificateId="CERT-2026-0092"
          recipientName="Meera Nair"
          projectTitle="Observability Mesh"
          onShare={onShare}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: /share certificate/i }));
      expect(onShare).toHaveBeenCalledTimes(1);

      rerender(
        <ProofOfWorkCertificate
          certificateId="CERT-2026-0092"
          recipientName="Meera Nair"
          projectTitle="Observability Mesh"
          showActions={false}
        />
      );
      expect(screen.queryByRole("button", { name: /share certificate/i })).not.toBeInTheDocument();
    });
  });

  describe("RadarSweep", () => {
    it("renders radar targets with accessible image label and passes axe", async () => {
      const { container } = render(
        <RadarSweep
          size={240}
          statusText="Talent Radar Live"
          blips={[
            { id: "b1", x: 30, y: 40, label: "Staff Engineer", tone: "emerald", pulse: true },
            { id: "b2", x: 70, y: 60, label: "Security Lead", tone: "amber" },
          ]}
        />
      );

      const radar = screen.getByRole("img", {
        name: "Talent Radar Live, 2 targets detected",
      });
      expect(radar).toBeInTheDocument();
      expect(screen.getByText("Staff Engineer")).toBeInTheDocument();
      expect(screen.getByText("Talent Radar Live")).toBeInTheDocument();

      expect((await axe.run(container)).violations).toEqual([]);
    });
  });

  describe("PipelineKanban", () => {
    it("handles click, Enter/Space keyboard activation, add card, empty columns, and passes axe", async () => {
      const onCardClick = vi.fn();
      const onAddCard = vi.fn();

      const { container } = render(
        <PipelineKanban
          onCardClick={onCardClick}
          onAddCard={onAddCard}
          columns={[
            {
              id: "screening",
              title: "Screening",
              tone: "indigo",
              items: [
                {
                  id: "cand-1",
                  title: "Riya Patel",
                  subtitle: "Principal Frontend",
                  tag: "React 19",
                  score: 94,
                },
                {
                  id: "cand-2",
                  title: "Kabir Verma",
                  scoreLabel: "Fast-Track",
                },
              ],
            },
            {
              id: "offer",
              title: "Offer",
              tone: "emerald",
              count: 0,
              emptyMessage: "No offers yet",
              items: [],
            },
          ]}
        />
      );

      expect(screen.getByText("94%")).toBeInTheDocument();
      expect(screen.getByText("Fast-Track")).toBeInTheDocument();
      expect(screen.getByText("No offers yet")).toBeInTheDocument();

      const firstCard = screen.getByText("Riya Patel").closest('[role="button"]') as HTMLElement;
      fireEvent.click(firstCard);
      expect(onCardClick).toHaveBeenCalledWith(
        expect.objectContaining({ id: "cand-1", title: "Riya Patel" }),
        "screening"
      );

      fireEvent.keyDown(firstCard, { key: "Enter" });
      fireEvent.keyDown(firstCard, { key: " " });
      expect(onCardClick).toHaveBeenCalledTimes(3);

      fireEvent.click(screen.getByRole("button", { name: "Add item to Offer" }));
      expect(onAddCard).toHaveBeenCalledWith("offer");

      expect((await axe.run(container)).violations).toEqual([]);
    });

    it("re-exports the @abeta.dev/ui component: cards are plain content without onCardClick", async () => {
      expect(PipelineKanban).toBe(UiPipelineKanban);
      const { container } = render(
        <PipelineKanban columns={[{ id: "s", title: "Screening", items: [{ id: "c", title: "Riya Patel" }] }]} />
      );
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      expect(screen.getByText("Riya Patel").closest("[tabindex]")).toBeNull();
      expect((await axe.run(container)).violations).toEqual([]);
    });
  });

  describe("DiagnosticQuiz", () => {
    const sampleQuestions = [
      {
        id: "q1",
        title: "Preferred systems layer?",
        category: "Architecture",
        options: [
          { label: "Distributed Backend", description: "Go & queues", trackAffinity: "backend", weight: 2 },
          { label: "Design Systems", description: "React & a11y", trackAffinity: "frontend", weight: 2 },
        ],
      },
      {
        id: "q2",
        title: "Primary debugging strength?",
        category: "Operations",
        options: [
          { label: "Core Web Vitals", trackAffinity: "frontend", weight: 3 },
          { label: "Tracing & Profiling", trackAffinity: "backend", weight: 1 },
        ],
      },
    ];

    it("steps through questions, supports back navigation, computes weighted track, retakes, and passes axe", async () => {
      const onComplete = vi.fn();
      const onOpenChange = vi.fn();

      const { baseElement } = render(
        <DiagnosticQuiz
          open={true}
          onOpenChange={onOpenChange}
          questions={sampleQuestions}
          onComplete={onComplete}
        />
      );

      expect(screen.getByText("Preferred systems layer?")).toBeInTheDocument();
      const nextBtn = screen.getByRole("button", { name: /next/i });
      expect(nextBtn).toBeDisabled();

      // Select frontend option (weight 2)
      const designSystemsRadio = screen.getByRole("radio", { name: /design systems/i });
      fireEvent.click(designSystemsRadio);
      expect(designSystemsRadio).toHaveAttribute("aria-checked", "true");
      expect(nextBtn).toBeEnabled();

      // Check axe while quiz step is rendered
      expect((await axe.run(baseElement)).violations).toEqual([]);

      fireEvent.click(nextBtn);
      expect(screen.getByText("Primary debugging strength?")).toBeInTheDocument();

      // Test Back button
      fireEvent.click(screen.getByRole("button", { name: /back/i }));
      expect(screen.getByText("Preferred systems layer?")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /next/i }));

      // Select frontend option (weight 3) -> total frontend=5
      fireEvent.click(screen.getByRole("radio", { name: /core web vitals/i }));
      fireEvent.click(screen.getByRole("button", { name: /complete & recommend/i }));

      expect(onComplete).toHaveBeenCalledWith("frontend", { frontend: 5 });
      expect(screen.getByText(/recommended track:/i)).toBeInTheDocument();

      // Retake quiz resets back to step 1
      fireEvent.click(screen.getByRole("button", { name: /retake quiz/i }));
      expect(screen.getByText("Preferred systems layer?")).toBeInTheDocument();
    });

    it("renders empty state safely when questions array is empty", () => {
      const onOpenChange = vi.fn();
      render(
        <DiagnosticQuiz
          open={true}
          onOpenChange={onOpenChange}
          questions={[]}
          onComplete={vi.fn()}
        />
      );

      expect(screen.getByText("No Questions Available")).toBeInTheDocument();
      const closeButtons = screen.getAllByRole("button", { name: "Close" });
      fireEvent.click(closeButtons[0] as HTMLElement);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe("CheckpointRunner", () => {
    it("toggles hints, records evidence, copies and executes commands, tracks progress, and passes axe", async () => {
      const onToggleCheckpoint = vi.fn();
      const onRunCommand = vi.fn().mockResolvedValue("ok");
      const writeText = vi.fn().mockResolvedValue(undefined);
      const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      });

      try {
        const { container } = render(
          <CheckpointRunner
            title="Production Readiness Lab"
            description="Complete all verification tasks."
            onToggleCheckpoint={onToggleCheckpoint}
            onRunCommand={onRunCommand}
            checkpoints={[
              {
                id: "cp-1",
                title: "Build packages",
                command: "npm run build:packages",
                completed: true,
              },
              {
                id: "cp-2",
                title: "Run Vitest suite",
                command: "npx vitest run",
                hint: "Ensure Node >= 20 is active.",
                evidenceRequired: true,
                completed: false,
              },
            ]}
          />
        );

        expect(screen.getByText("1/2 Done")).toBeInTheDocument();
        expect(screen.getByRole("progressbar", { name: "Checkpoint completion progress" })).toHaveAttribute(
          "aria-valuenow",
          "50"
        );

        // Toggle hint visibility
        fireEvent.click(screen.getByRole("button", { name: "Toggle hint" }));
        expect(screen.getByText("Ensure Node >= 20 is active.")).toBeInTheDocument();

        // Enter evidence and verify checkpoint
        const evidenceInput = screen.getByLabelText(/verification evidence/i);
        fireEvent.change(evidenceInput, { target: { value: "all 42 tests green" } });
        fireEvent.click(screen.getByRole("button", { name: "Verify" }));
        expect(onToggleCheckpoint).toHaveBeenCalledWith("cp-2", "all 42 tests green");

        // Copy command
        const copyButtons = screen.getAllByRole("button", { name: "Copy command" });
        fireEvent.click(copyButtons[0] as HTMLElement);
        expect(writeText).toHaveBeenCalledWith("npm run build:packages");

        // Run command asynchronously
        const runButtons = screen.getAllByRole("button", { name: "Run command in environment" });
        await act(async () => {
          fireEvent.click(runButtons[1] as HTMLElement);
        });
        await waitFor(() => {
          expect(onRunCommand).toHaveBeenCalledWith("npx vitest run");
        });

        expect((await axe.run(container)).violations).toEqual([]);
      } finally {
        if (originalClipboard) {
          Object.defineProperty(navigator, "clipboard", originalClipboard);
        } else {
          Reflect.deleteProperty(navigator, "clipboard");
        }
      }
    });
  });
});

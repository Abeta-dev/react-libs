import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Badge } from "@abeta.dev/ui/badge";
import { Button } from "@abeta.dev/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@abeta.dev/ui/card";
import { validateGSTIN } from "@abeta.dev/india";
import { AmountSummaryCardIndia } from "@abeta.dev/india/react";
import { UpiQrCard } from "@abeta.dev/india/upi-qr";
import {
  CheckpointRunner,
  ProofOfWorkCertificate,
  type CheckpointItem,
} from "@abeta.dev/talent";

const SAMPLE_GSTIN = "27AAPFU0939F1ZV";

type WorkspaceTab = "fintech" | "talent";

const INITIAL_CHECKPOINTS: CheckpointItem[] = [
  {
    id: "cp-1",
    title: "Wire abetaVitePlugin(), tailwindcss(), and react() in vite.config.ts",
    command: "plugins: [abetaVitePlugin(), tailwindcss(), react()]",
    completed: true,
  },
  {
    id: "cp-2",
    title: "Attach createChunkRecoveryHandler().attachWindowListeners() in src/main.tsx",
    command: "createChunkRecoveryHandler().attachWindowListeners();",
    completed: true,
  },
  {
    id: "cp-3",
    title: "Verify zero-warning Vite 8 production build",
    command: "npm run build",
    evidenceRequired: true,
    hint: "Confirm 0 MODULE_LEVEL_DIRECTIVE warnings and split workspace chunk output.",
    completed: false,
  },
];

export interface InternalWorkspacePanelProps {
  onCloseWorkspace: () => void;
}

interface WorkspaceTabListProps {
  activeTab: WorkspaceTab;
  fintechTabId: string;
  talentTabId: string;
  fintechPanelId: string;
  talentPanelId: string;
  onSelectTab: (tab: WorkspaceTab) => void;
}

interface WorkspaceHeaderCardProps extends WorkspaceTabListProps {
  headingId: string;
  gstinError: string | undefined;
  onCloseWorkspace: () => void;
}

function FintechWorkspaceSection() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 items-start">
      <AmountSummaryCardIndia
        baseAmount={85000}
        gstRate={18}
        isIntraState={true}
        tdsPercentage={2}
        transportCost={1200}
        isUrgent
        urgentLabel="Instant UPI Settlement"
      />
      <UpiQrCard
        upiId="merchant@okhdfcbank"
        payeeName="Abeta Commerce Pvt Ltd"
        amount={99800}
        transactionNote="Invoice #INV-2026-409"
        badgeLabel="0% Commission Direct UPI"
      />
    </div>
  );
}

function TalentWorkspaceSection({
  checkpoints,
  onToggleCheckpoint,
}: {
  checkpoints: CheckpointItem[];
  onToggleCheckpoint: (id: string, evidence?: string) => void;
}) {
  return (
    <div className="space-y-6">
      <CheckpointRunner
        checkpoints={checkpoints}
        onToggleCheckpoint={onToggleCheckpoint}
        title="Starter Onboarding Checkpoints"
      />
      <ProofOfWorkCertificate
        certificateId="POW-2026-0210"
        recipientName="Aarav Sharma"
        recipientHandle="@aarav"
        projectTitle="React 19 Enterprise Design System Integration"
        issuerName="Abeta Engineering Academy"
        issueDate="2026-11-20"
        skills={["React 19", "Vite 8", "Tailwind v4", "India GST/UPI"]}
        verificationUrl="https://verify.abeta.dev/cert/POW-2026-0210"
        showActions
      />
    </div>
  );
}

function WorkspaceTabList({
  activeTab,
  fintechTabId,
  talentTabId,
  fintechPanelId,
  talentPanelId,
  onSelectTab,
}: WorkspaceTabListProps) {
  const fintechTabRef = useRef<HTMLButtonElement>(null);
  const talentTabRef = useRef<HTMLButtonElement>(null);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextTab: WorkspaceTab | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextTab = activeTab === "fintech" ? "talent" : "fintech";
    } else if (event.key === "Home") {
      nextTab = "fintech";
    } else if (event.key === "End") {
      nextTab = "talent";
    }
    if (!nextTab) return;
    event.preventDefault();
    onSelectTab(nextTab);
    (nextTab === "fintech" ? fintechTabRef : talentTabRef).current?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="Workspace modules"
      className="flex flex-wrap gap-2"
    >
      <Button
        ref={fintechTabRef}
        type="button"
        role="tab"
        id={fintechTabId}
        aria-selected={activeTab === "fintech"}
        aria-controls={fintechPanelId}
        tabIndex={activeTab === "fintech" ? 0 : -1}
        size="sm"
        variant={activeTab === "fintech" ? "default" : "outline"}
        debounceSec={false}
        className="min-h-11 sm:min-h-9"
        onClick={() => onSelectTab("fintech")}
        onKeyDown={handleTabKeyDown}
      >
        India FinTech (@abeta.dev/india)
      </Button>
      <Button
        ref={talentTabRef}
        type="button"
        role="tab"
        id={talentTabId}
        aria-selected={activeTab === "talent"}
        aria-controls={talentPanelId}
        tabIndex={activeTab === "talent" ? 0 : -1}
        size="sm"
        variant={activeTab === "talent" ? "default" : "outline"}
        debounceSec={false}
        className="min-h-11 sm:min-h-9"
        onClick={() => onSelectTab("talent")}
        onKeyDown={handleTabKeyDown}
      >
        Talent &amp; Credentials (@abeta.dev/talent)
      </Button>
    </div>
  );
}

function WorkspaceHeaderCard({
  headingId,
  activeTab,
  fintechTabId,
  talentTabId,
  fintechPanelId,
  talentPanelId,
  gstinError,
  onSelectTab,
  onCloseWorkspace,
}: WorkspaceHeaderCardProps) {
  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>
              <h2 id={headingId}>Internal Operations Workspace</h2>
            </CardTitle>
            <Badge variant="outline">Lazy Chunk</Badge>
          </div>
          <CardDescription>
            Loaded on demand via <code>lazyWithRetry</code> so India FinTech, QR
            code generation, and Talent workflows stay off the public landing
            bundle.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          debounceSec={false}
          className="min-h-11 sm:min-h-9"
          onClick={onCloseWorkspace}
        >
          Back to Public Landing
        </Button>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <WorkspaceTabList
          activeTab={activeTab}
          fintechTabId={fintechTabId}
          talentTabId={talentTabId}
          fintechPanelId={fintechPanelId}
          talentPanelId={talentPanelId}
          onSelectTab={onSelectTab}
        />
        <Badge variant={gstinError === undefined ? "secondary" : "destructive"}>
          GSTIN {SAMPLE_GSTIN}: {gstinError === undefined ? "Valid" : gstinError}
        </Badge>
      </CardContent>
    </Card>
  );
}

export function InternalWorkspacePanel({
  onCloseWorkspace,
}: InternalWorkspacePanelProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("fintech");
  const [checkpoints, setCheckpoints] =
    useState<CheckpointItem[]>(INITIAL_CHECKPOINTS);

  const idPrefix = useId();
  const headingId = `${idPrefix}-workspace-heading`;
  const fintechTabId = `${idPrefix}-fintech-tab`;
  const talentTabId = `${idPrefix}-talent-tab`;
  const fintechPanelId = `${idPrefix}-fintech-panel`;
  const talentPanelId = `${idPrefix}-talent-panel`;

  const activeTabId = activeTab === "fintech" ? fintechTabId : talentTabId;
  const activePanelId = activeTab === "fintech" ? fintechPanelId : talentPanelId;
  const gstinError = validateGSTIN(SAMPLE_GSTIN);

  function handleToggleCheckpoint(id: string, evidence?: string) {
    setCheckpoints((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              completed: !item.completed,
              evidence: evidence ?? item.evidence,
            }
          : item
      )
    );
  }

  return (
    <section aria-labelledby={headingId} className="space-y-6">
      <WorkspaceHeaderCard
        headingId={headingId}
        activeTab={activeTab}
        fintechTabId={fintechTabId}
        talentTabId={talentTabId}
        fintechPanelId={fintechPanelId}
        talentPanelId={talentPanelId}
        gstinError={gstinError}
        onSelectTab={setActiveTab}
        onCloseWorkspace={onCloseWorkspace}
      />

      <div role="tabpanel" id={activePanelId} aria-labelledby={activeTabId}>
        {activeTab === "fintech" ? (
          <FintechWorkspaceSection />
        ) : (
          <TalentWorkspaceSection
            checkpoints={checkpoints}
            onToggleCheckpoint={handleToggleCheckpoint}
          />
        )}
      </div>
    </section>
  );
}

export default InternalWorkspacePanel;

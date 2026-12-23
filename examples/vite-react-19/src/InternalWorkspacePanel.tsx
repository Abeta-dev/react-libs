import { useState } from "react";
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

export function InternalWorkspacePanel({
  onCloseWorkspace,
}: InternalWorkspacePanelProps) {
  const [activeTab, setActiveTab] = useState<"fintech" | "talent">("fintech");
  const [checkpoints, setCheckpoints] =
    useState<CheckpointItem[]>(INITIAL_CHECKPOINTS);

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
    <section
      aria-labelledby="workspace-panel-heading"
      className="space-y-6"
    >
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle id="workspace-panel-heading">
                Internal Operations Workspace
              </CardTitle>
              <Badge variant="outline">Lazy Chunk</Badge>
            </div>
            <CardDescription>
              Loaded on demand via <code>lazyWithRetry</code> so India FinTech,
              QR code generation, and Talent workflows stay off the public
              landing bundle.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            debounceSec={false}
            onClick={onCloseWorkspace}
          >
            Back to Public Landing
          </Button>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={activeTab === "fintech" ? "default" : "outline"}
              debounceSec={false}
              onClick={() => setActiveTab("fintech")}
            >
              India FinTech (@abeta.dev/india)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeTab === "talent" ? "default" : "outline"}
              debounceSec={false}
              onClick={() => setActiveTab("talent")}
            >
              Talent &amp; Credentials (@abeta.dev/talent)
            </Button>
          </div>
          <Badge variant={gstinError === undefined ? "secondary" : "destructive"}>
            GSTIN {SAMPLE_GSTIN}: {gstinError === undefined ? "Valid" : gstinError}
          </Badge>
        </CardContent>
      </Card>

      {activeTab === "fintech" ? (
        <FintechWorkspaceSection />
      ) : (
        <TalentWorkspaceSection
          checkpoints={checkpoints}
          onToggleCheckpoint={handleToggleCheckpoint}
        />
      )}
    </section>
  );
}

export default InternalWorkspacePanel;

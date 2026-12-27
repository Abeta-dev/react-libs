"use client";

import * as React from "react";
import { copyTextSafe } from "@abeta.dev/core/utils";
import { Award, CheckCircle2, Copy, Printer, Share2 } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "../forms/button";
import { Badge } from "./badge";
import { Card } from "../layout/card";

export interface ProofOfWorkCertificateProps extends React.HTMLAttributes<HTMLDivElement> {
  certificateId: string;
  recipientName: string;
  recipientHandle?: string | undefined;
  projectTitle: string;
  projectSlug?: string | undefined;
  issueDate?: string | undefined;
  issuerName?: string | undefined;
  issuerLogoUrl?: string | undefined;
  skills?: string[] | undefined;
  verificationUrl?: string | undefined;
  /**
   * Set only after your backend has actually verified this certificate (for
   * example a signature or on-chain record check). When false or omitted the
   * card shows a neutral "Not independently verified" note instead of a green
   * check, so end users are never told something was verified when it was not.
   */
  verified?: boolean | undefined;
  /** Text for the verified badge (default "Verified"); shown only when `verified` is true. */
  verifiedLabel?: string | undefined;
  showActions?: boolean | undefined;
  onPrint?: (() => void) | undefined;
  onShare?: (() => void) | undefined;
}

interface CertificateCardData {
  certificateId: string;
  recipientName: string;
  recipientHandle?: string | undefined;
  projectTitle: string;
  projectSlug?: string | undefined;
  issueDate: string;
  issuerName: string;
  issuerLogoUrl?: string | undefined;
  skills: string[];
  verified: boolean;
  verifiedLabel: string;
}

function CertificateCard({ c }: { c: CertificateCardData }) {
  return (
    <Card className="relative overflow-hidden border-2 border-foreground bg-card p-8 shadow-xl transition-all print:border-foreground print:p-6 print:shadow-none">
      <div className="absolute top-2 left-2 h-4 w-4 border-t-2 border-l-2 border-border" />
      <div className="absolute top-2 right-2 h-4 w-4 border-t-2 border-r-2 border-border" />
      <div className="absolute bottom-2 left-2 h-4 w-4 border-b-2 border-l-2 border-border" />
      <div className="absolute bottom-2 right-2 h-4 w-4 border-b-2 border-r-2 border-border" />

      <div className="text-center space-y-6">
        <div className="flex flex-col items-center gap-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md overflow-hidden">
            {c.issuerLogoUrl ? (
              <img src={c.issuerLogoUrl} alt={c.issuerName} className="h-full w-full object-contain p-1" />
            ) : (
              <Award aria-hidden="true" className="h-6 w-6" />
            )}
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-mono tracking-widest uppercase text-muted-foreground">
              {c.verified ? "Verified Credential • Proof of Work" : "Proof of Work"}
            </span>
            <h2 className="text-xl font-bold tracking-tight text-foreground uppercase">
              Certificate of Completion
            </h2>
          </div>
        </div>

        <div className="space-y-1.5 py-2">
          <p className="text-xs font-mono uppercase text-muted-foreground">This is presented to</p>
          <h3 className="text-2xl sm:text-3xl font-serif font-bold text-foreground">
            {c.recipientName}
          </h3>
          {c.recipientHandle && (
            <p className="text-xs font-mono text-muted-foreground">
              @{c.recipientHandle.replace(/^@/, "")}
            </p>
          )}
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground max-w-md mx-auto">
          for successfully completing all required architectural checkpoints and production milestones for{" "}
          <strong className="font-semibold text-foreground">{c.projectTitle}</strong>.
        </p>

        {c.skills.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 pt-2">
            {c.skills.map((skill) => (
              <Badge key={skill} variant="outline" className="font-mono text-[10px] uppercase bg-muted/40">
                {skill}
              </Badge>
            ))}
          </div>
        )}

        <div className="pt-6 border-t border-border grid grid-cols-2 gap-4 text-left font-mono text-[10px]">
          <div>
            <span className="block text-muted-foreground uppercase">Issue Date</span>
            <strong className="text-foreground font-semibold">{c.issueDate}</strong>
          </div>
          <div className="text-right">
            <span className="block text-muted-foreground uppercase">Issuer</span>
            <strong className="text-foreground font-semibold">{c.issuerName}</strong>
          </div>
          <div className="col-span-2 pt-2 border-t border-dashed border-border flex items-center justify-between">
            {c.verified ? (
              <div className="flex items-center gap-1.5 text-success">
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span className="text-[10px] uppercase font-bold tracking-wider">{c.verifiedLabel}</span>
              </div>
            ) : (
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Not independently verified
              </span>
            )}
            <span
              className="text-[10px] text-muted-foreground truncate max-w-[200px]"
              title={c.projectSlug ? `${c.projectSlug} (${c.certificateId})` : c.certificateId}
            >
              ID: {c.certificateId}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

function CertificateActions({
  copied,
  onPrint,
  onCopy,
  onShare,
}: {
  copied: boolean;
  onPrint: () => void;
  onCopy: () => void;
  onShare: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1 print:hidden">
      <Button
        variant="outline"
        size="sm"
        onClick={onPrint}
        debounceSec={false}
        className="gap-2 font-mono text-xs"
        aria-label="Print or save certificate as PDF"
      >
        <Printer aria-hidden="true" className="h-3.5 w-3.5" /> Print / PDF
      </Button>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onCopy}
          debounceSec={false}
          className="gap-2 font-mono text-xs"
          aria-label={copied ? "Verification link copied to clipboard" : "Copy verification link"}
        >
          <Copy aria-hidden="true" className="h-3.5 w-3.5" /> {copied ? "Copied!" : "Copy Link"}
        </Button>
        <Button
          size="sm"
          onClick={onShare}
          debounceSec={false}
          className="gap-2 font-mono text-xs"
          aria-label="Share certificate"
        >
          <Share2 aria-hidden="true" className="h-3.5 w-3.5" /> Share
        </Button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? "Verification link copied to clipboard" : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * ProofOfWorkCertificate
 *
 * Verifiable, print-ready credential certificate component showcasing
 * completed project deliverables, skills acquired, and cryptographic-style serial hashes.
 */
export function ProofOfWorkCertificate({
  certificateId,
  recipientName,
  recipientHandle,
  projectTitle,
  projectSlug,
  issueDate: propDate,
  issuerName = "Abeta Studio & Open Lab",
  issuerLogoUrl,
  skills = [],
  verificationUrl,
  verified = false,
  verifiedLabel = "Verified",
  showActions = true,
  onPrint,
  onShare,
  className,
  ...props
}: ProofOfWorkCertificateProps) {
  const [copied, setCopied] = React.useState(false);
  const [date, setDate] = React.useState(propDate || "");
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = React.useRef(true);

  React.useEffect(() => {
    if (!propDate) setDate(new Date().toISOString().split("T")[0] ?? "");
  }, [propDate]);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const issueDate = propDate || date || "—";
  const getUrl = () => verificationUrl || (typeof window !== "undefined" ? window.location.href : "");

  const handleCopy = async () => {
    const url = getUrl();
    if (!url) return;
    const ok = await copyTextSafe(url);
    if (!ok || !mounted.current) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (mounted.current) setCopied(false);
    }, 2000);
  };

  const handlePrint = () => {
    if (onPrint) onPrint();
    else if (typeof window !== "undefined" && typeof window.print === "function") window.print();
  };

  const handleShare = async () => {
    if (onShare) return onShare();
    const url = getUrl();
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Proof of Work — ${projectTitle}`,
          text: `${recipientName} completed ${projectTitle} on ${issuerName}`,
          url,
        });
      } catch (err) {
        if ((err as Error)?.name !== "AbortError" && mounted.current) {
          await handleCopy();
        }
      }
    } else {
      await handleCopy();
    }
  };

  return (
    <div className={cn("flex flex-col gap-4 max-w-2xl mx-auto", className)} {...props}>
      <CertificateCard
        c={{
          certificateId,
          recipientName,
          recipientHandle,
          projectTitle,
          projectSlug,
          issueDate,
          issuerName,
          issuerLogoUrl,
          skills,
          verified,
          verifiedLabel: verifiedLabel.trim() || "Verified",
        }}
      />
      {showActions && (
        <CertificateActions
          copied={copied}
          onPrint={handlePrint}
          onCopy={() => { void handleCopy(); }}
          onShare={() => { void handleShare(); }}
        />
      )}
    </div>
  );
}

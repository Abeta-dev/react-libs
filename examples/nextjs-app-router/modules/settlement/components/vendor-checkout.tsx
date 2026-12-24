"use client";

import { useMemo, useState, useTransition } from "react";
import { createTypedTracker } from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";
import { Badge } from "@abeta.dev/ui/badge";
import { Button } from "@abeta.dev/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@abeta.dev/ui/card";
import { AmountSummaryCardIndia } from "@abeta.dev/india/react";
import { UpiQrCard } from "@abeta.dev/india/upi-qr";
import {
  SETTLEMENT_EVENTS,
  type SettlementEventPayloads,
} from "../constants/analytics";

export interface VendorCheckoutProps {
  vendorName: string;
  gstin: string;
  upiId: string;
  baseAmount: number;
  gstRate: number;
  tdsPercentage: number;
  serverNetPayable: number;
}

function TaxRegimeToggle({
  isIntraState,
  disabled,
  onSelect,
}: Readonly<{
  isIntraState: boolean;
  disabled: boolean;
  onSelect: (nextIntraState: boolean) => void;
}>) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant={isIntraState ? "default" : "outline"}
        aria-pressed={isIntraState}
        disabled={disabled}
        debounceSec={false}
        className="min-h-11 sm:min-h-9"
        onClick={() => onSelect(true)}
      >
        Intra-State (CGST + SGST)
      </Button>
      <Button
        type="button"
        size="sm"
        variant={isIntraState ? "outline" : "default"}
        aria-pressed={!isIntraState}
        disabled={disabled}
        debounceSec={false}
        className="min-h-11 sm:min-h-9"
        onClick={() => onSelect(false)}
      >
        Inter-State (IGST)
      </Button>
    </div>
  );
}

function CheckoutActionsFooter({
  settled,
  isPending,
  onReset,
  onConfirm,
}: Readonly<{
  settled: boolean;
  isPending: boolean;
  onReset: () => void;
  onConfirm: () => void;
}>) {
  return (
    <CardFooter className="justify-between gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        debounceSec={false}
        disabled={isPending}
        className="min-h-11 sm:min-h-9"
        onClick={onReset}
      >
        Reset
      </Button>
      <Button
        type="button"
        size="sm"
        isLoading={isPending}
        loadingText="Recording payout..."
        disabled={settled || isPending}
        className="min-h-11 sm:min-h-9"
        onClick={onConfirm}
      >
        {settled ? "Payout Recorded" : "Mark Payout Complete"}
      </Button>
    </CardFooter>
  );
}

function SettlementCardHeader({
  vendorName,
  gstin,
  settled,
}: Readonly<{
  vendorName: string;
  gstin: string;
  settled: boolean;
}>) {
  return (
    <CardHeader>
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{vendorName}</CardTitle>
        <Badge
          role="status"
          aria-live="polite"
          variant={settled ? "default" : "secondary"}
        >
          {settled ? "Settled" : "Awaiting Payment"}
        </Badge>
      </div>
      <CardDescription>GSTIN: {gstin}</CardDescription>
    </CardHeader>
  );
}

export function VendorCheckout({
  vendorName,
  gstin,
  upiId,
  baseAmount,
  gstRate,
  tdsPercentage,
  serverNetPayable,
}: Readonly<VendorCheckoutProps>) {
  const analytics = useAnalytics();
  const tracker = useMemo(
    () => createTypedTracker<SettlementEventPayloads>(analytics),
    [analytics]
  );

  const [isIntraState, setIsIntraState] = useState(true);
  const [settled, setSettled] = useState(false);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSelectRegime(nextIntraState: boolean) {
    setIsIntraState(nextIntraState);
    tracker.track(SETTLEMENT_EVENTS.TAX_REGIME_SWITCHED, {
      regime: nextIntraState ? "intra_state" : "inter_state",
    });
  }

  function handleConfirmSettlement() {
    setPayoutError(null);
    startTransition(async () => {
      try {
        await new Promise((resolve) => setTimeout(resolve, 400));
        setSettled(true);
        tracker.track(SETTLEMENT_EVENTS.PAYOUT_CONFIRMED, {
          regime: isIntraState ? "intra_state" : "inter_state",
          amountInr: Math.round(serverNetPayable),
        });
      } catch {
        setPayoutError("Unable to record settlement payout. Please retry.");
      }
    });
  }

  function handleReset() {
    setPayoutError(null);
    startTransition(() => {
      setSettled(false);
      tracker.track(SETTLEMENT_EVENTS.PAYOUT_RESET);
    });
  }

  return (
    <section className="grid gap-6 md:grid-cols-2">
      <Card>
        <SettlementCardHeader
          vendorName={vendorName}
          gstin={gstin}
          settled={settled}
        />

        <CardContent className="space-y-4">
          <TaxRegimeToggle
            isIntraState={isIntraState}
            disabled={isPending}
            onSelect={handleSelectRegime}
          />

          <AmountSummaryCardIndia
            baseAmount={baseAmount}
            gstRate={gstRate}
            isIntraState={isIntraState}
            tdsPercentage={tdsPercentage}
            isUrgent={!settled}
            urgentLabel="T+0 Settlement"
          />

          {payoutError ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {payoutError}
            </p>
          ) : null}
        </CardContent>

        <CheckoutActionsFooter
          settled={settled}
          isPending={isPending}
          onReset={handleReset}
          onConfirm={handleConfirmSettlement}
        />
      </Card>

      <div className="flex items-start justify-center">
        <UpiQrCard
          upiId={upiId}
          payeeName={vendorName}
          amount={Math.round(serverNetPayable)}
          transactionNote={`Settlement ${gstin.slice(0, 10)}`}
          badgeLabel="0% Commission Direct UPI"
        />
      </div>
    </section>
  );
}

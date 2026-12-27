"use client";

import * as React from "react";
import { Download, QrCode as QrIcon, Check, Copy, ShieldCheck } from "lucide-react";
import { cn } from "@abeta.dev/ui/utils";
import { generateUpiPayUri, validateUpiId } from "../upi";

export interface UpiQrSvgOptions {
  type: "svg";
  margin?: number | undefined;
  color?: { dark?: string | undefined; light?: string | undefined } | undefined;
}

export interface UpiQrDataUrlOptions {
  margin?: number | undefined;
  width?: number | undefined;
  color?: { dark?: string | undefined; light?: string | undefined } | undefined;
}

/**
 * Narrow structural interface compatible with the `qrcode` npm package (`toDataURL`).
 * Inject via `qrEngine` or import `UpiQrCard` from `@abeta.dev/india/upi-qr` for static bundling.
 */
export interface UpiQrEngine {
  toString?: (((text: string, options: UpiQrSvgOptions) => Promise<string>) | (() => string)) | undefined;
  toDataURL(text: string, options: UpiQrDataUrlOptions): Promise<string>;
}

export interface UpiQrCardLabels {
  /** Heading shown when QR rendering is unavailable. */
  unavailableTitle?: string | undefined;
  /** User-facing guidance shown when QR rendering is unavailable. */
  unavailableMessage?: string | undefined;
  /** Loading status text while the QR image is being generated. */
  loadingMessage?: string | undefined;
}

const DEFAULT_UPI_QR_LABELS: Required<UpiQrCardLabels> = {
  unavailableTitle: "QR preview unavailable",
  unavailableMessage: "Pay directly using the UPI ID shown below.",
  loadingMessage: "Generating QR...",
};

const SAFE_PNG_DATA_URL_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

function isSafePngDataUrl(value: unknown): value is string {
  return typeof value === "string" && SAFE_PNG_DATA_URL_RE.test(value);
}

export interface UpiQrCardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Merchant or Payee Virtual Payment Address (e.g. merchant@upi) */
  upiId: string;
  /** Payee or Merchant Business Name */
  payeeName?: string | undefined;
  /** Optional transaction amount in INR */
  amount?: number | undefined;
  /** Optional payment note */
  transactionNote?: string | undefined;
  /** Whether to render full counter standee mode or raw compact QR */
  showStandee?: boolean | undefined;
  /** QR Code display dimension in pixels (default: 180) */
  size?: number | undefined;
  /** Callback when downloadable PNG data URL is rendered */
  onDownloadReady?: ((dataUrl: string) => void) | undefined;
  /** Standee header badge label */
  badgeLabel?: string | undefined;
  /** Optional i18n labels for loading and fallback states */
  labels?: UpiQrCardLabels | undefined;
  /**
   * Optional QR rendering engine (structurally compatible with the `qrcode` package default export).
   * When omitted, `UpiQrCard` attempts a non-fatal runtime load of optional peer `qrcode`
   * and renders an accessible VPA fallback if unavailable. Prefer `@abeta.dev/india/upi-qr`
   * in browser bundlers so `qrcode` is statically bundled only on QR routes.
   */
  qrEngine?: UpiQrEngine | undefined;
}

// Runtime-constructed specifier keeps optional peer `qrcode` opaque to static bundlers
// (Vite, esbuild, Rollup, Webpack) when consumers import non-QR components from `@abeta.dev/india/react`.
const OPTIONAL_QR_SPECIFIER = ["qr", "code"].join("");

async function resolveQrEngine(injected?: UpiQrEngine): Promise<UpiQrEngine | null> {
  if (injected) return typeof injected.toDataURL === "function" ? injected : null;
  try {
    const loaded = (await import(/* @vite-ignore */ /* webpackIgnore: true */ OPTIONAL_QR_SPECIFIER)) as {
      default?: Partial<UpiQrEngine>;
      toDataURL?: UpiQrEngine["toDataURL"];
    };
    const candidate = loaded.default ?? loaded;
    return typeof candidate?.toDataURL === "function" ? (candidate as UpiQrEngine) : null;
  } catch {
    return null;
  }
}

type QrLoadStatus = "loading" | "ready" | "unavailable";

const QR_COLORS = {
  // eslint-disable-next-line design-tokens/no-hardcoded-colors
  dark: "#0f172a",
  // eslint-disable-next-line design-tokens/no-hardcoded-colors
  light: "#ffffff",
};

const UPI_APP_BADGES = ["GPay", "PhonePe", "Paytm", "BHIM"] as const;

function useUpiQrAssets(
  upiUri: string,
  qrEngine: UpiQrEngine | undefined,
  onDownloadReady: ((dataUrl: string) => void) | undefined
): { pngDataUrl: string; status: QrLoadStatus } {
  const [pngDataUrl, setPngDataUrl] = React.useState("");
  const [status, setStatus] = React.useState<QrLoadStatus>("loading");
  const onDownloadReadyRef = React.useRef(onDownloadReady);

  React.useEffect(() => {
    onDownloadReadyRef.current = onDownloadReady;
  }, [onDownloadReady]);

  React.useEffect(() => {
    if (!upiUri) {
      setPngDataUrl("");
      setStatus("unavailable");
      return;
    }

    let isMounted = true;
    setStatus("loading");

    void (async () => {
      const engine = await resolveQrEngine(qrEngine);
      if (!isMounted) return;
      if (!engine) {
        setPngDataUrl("");
        setStatus("unavailable");
        return;
      }
      try {
        const url = await engine.toDataURL(upiUri, { margin: 2, width: 400, color: QR_COLORS });
        if (!isMounted) return;
        if (!isSafePngDataUrl(url)) {
          setPngDataUrl("");
          setStatus("unavailable");
          return;
        }
        setPngDataUrl(url);
        setStatus("ready");
        onDownloadReadyRef.current?.(url);
      } catch {
        if (!isMounted) return;
        setPngDataUrl("");
        setStatus("unavailable");
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [upiUri, qrEngine]);

  return { pngDataUrl, status };
}

function UpiQrMatrixBox({
  pngDataUrl,
  status,
  payeeName,
  size,
  compact,
  labels,
}: {
  pngDataUrl: string;
  status: QrLoadStatus;
  payeeName: string;
  size: number;
  compact: boolean;
  labels: Required<UpiQrCardLabels>;
}) {
  if (pngDataUrl && isSafePngDataUrl(pngDataUrl)) {
    return (
      <div
        style={compact ? undefined : { width: size, height: size }}
        className={
          compact
            ? "w-full max-w-[200px] aspect-square rounded-xl overflow-hidden bg-white p-2 shadow-xs border border-slate-200 dark:border-slate-800"
            : "flex items-center justify-center"
        }
      >
        <img
          src={pngDataUrl}
          alt={`UPI QR Code for ${payeeName}`}
          width={size}
          height={size}
          className="w-full h-full object-contain"
          decoding="async"
        />
      </div>
    );
  }

  if (status === "unavailable") {
    return (
      <div
        role="status"
        style={{ width: size, height: size }}
        className="bg-slate-100 dark:bg-slate-800 rounded-lg p-3 flex flex-col items-center justify-center text-center gap-1 text-slate-600 dark:text-slate-300 text-[11px]"
      >
        <QrIcon className="w-7 h-7 text-slate-400" aria-hidden="true" />
        <span className="font-semibold">{labels.unavailableTitle}</span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400">
          {labels.unavailableMessage}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={cn(
        "bg-slate-100 flex items-center justify-center text-xs text-slate-600 dark:text-slate-300 animate-pulse motion-reduce:animate-none",
        compact ? "dark:bg-slate-800 rounded-xl" : "rounded-lg"
      )}
    >
      {labels.loadingMessage}
    </div>
  );
}

function resolveUpiPlaceholderMessage(
  isValidVpa: boolean,
  uriError: string | null,
  amount: number | undefined
): string | null {
  if (!isValidVpa) {
    return "Enter a valid UPI VPA to generate live payment QR";
  }
  if (!uriError) {
    return null;
  }
  if (typeof amount === "number" && Number.isFinite(amount) && amount < 0.01) {
    return "Enter a valid UPI amount (at least ₹0.01) to generate live payment QR";
  }
  return "Unable to generate UPI payment QR with the provided details";
}

export const UpiQrCard = React.forwardRef<HTMLDivElement, UpiQrCardProps>(
  (
    {
      upiId,
      payeeName = "Merchant Store",
      amount,
      transactionNote,
      showStandee = true,
      size = 180,
      className,
      onDownloadReady,
      badgeLabel = "0% Commission Direct UPI",
      labels,
      qrEngine,
      ...props
    },
    ref
  ) => {
    const [copied, setCopied] = React.useState(false);
    const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const isMountedRef = React.useRef(true);
    const resolvedLabels: Required<UpiQrCardLabels> = {
      unavailableTitle: labels?.unavailableTitle ?? DEFAULT_UPI_QR_LABELS.unavailableTitle,
      unavailableMessage: labels?.unavailableMessage ?? DEFAULT_UPI_QR_LABELS.unavailableMessage,
      loadingMessage: labels?.loadingMessage ?? DEFAULT_UPI_QR_LABELS.loadingMessage,
    };

    React.useEffect(() => {
      isMountedRef.current = true;
      return () => {
        isMountedRef.current = false;
        if (copyTimeoutRef.current) {
          clearTimeout(copyTimeoutRef.current);
          copyTimeoutRef.current = null;
        }
      };
    }, []);

    const validation = React.useMemo(() => validateUpiId(upiId), [upiId]);

    const uriResult = React.useMemo<{ uri: string; error: string | null }>(() => {
      if (!validation.isValid) return { uri: "", error: null };
      try {
        return {
          uri: generateUpiPayUri({
            upiId,
            payeeName,
            amount: typeof amount === "number" && Number.isFinite(amount) ? amount : undefined,
            transactionNote,
          }),
          error: null,
        };
      } catch (err) {
        return {
          uri: "",
          error: err instanceof Error ? err.message : "Invalid UPI payment parameters",
        };
      }
    }, [upiId, payeeName, amount, transactionNote, validation.isValid]);

    const { pngDataUrl, status } = useUpiQrAssets(uriResult.uri, qrEngine, onDownloadReady);

    const handleCopyVPA = async () => {
      if (!upiId) return;
      if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
        try {
          await navigator.clipboard.writeText(upiId.trim());
          if (!isMountedRef.current) return;
          setCopied(true);
          if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
          copyTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current) setCopied(false);
          }, 2000);
        } catch {
          if (isMountedRef.current) setCopied(false);
        }
      }
    };

    const handleDownload = () => {
      if (!isSafePngDataUrl(pngDataUrl) || typeof document === "undefined" || !document.body) return;
      const a = document.createElement("a");
      a.href = pngDataUrl;
      const safeName = (payeeName || "UPI").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `${safeName}_UPI_QR.png`;
      document.body.appendChild(a);
      try {
        a.click();
      } finally {
        a.remove();
      }
    };

    const placeholderMessage = resolveUpiPlaceholderMessage(validation.isValid, uriResult.error, amount);

    if (placeholderMessage) {
      return (
        <div
          ref={ref}
          role={validation.isValid ? "alert" : undefined}
          className={cn(
            "p-5 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-col items-center justify-center text-center text-slate-600 dark:text-slate-300 text-xs",
            className
          )}
          {...props}
        >
          <QrIcon className="w-8 h-8 text-slate-400 dark:text-slate-500 mb-2" aria-hidden="true" />
          <span>{placeholderMessage}</span>
        </div>
      );
    }

    if (!showStandee) {
      return (
        <div
          ref={ref}
          className={cn("flex flex-col items-center", className)}
          {...props}
        >
          <UpiQrMatrixBox
            pngDataUrl={pngDataUrl}
            status={status}
            payeeName={payeeName}
            size={size}
            compact
            labels={resolvedLabels}
          />
        </div>
      );
    }

    return (
      <div
        ref={ref}
        className={cn(
          "relative bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-5 shadow-xl border border-indigo-500/30 flex flex-col items-center text-center overflow-hidden w-full max-w-xs mx-auto",
          className
        )}
        {...props}
      >
        <div className="w-full flex items-center justify-between pb-2.5 mb-2 border-b border-indigo-500/20">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
              {badgeLabel}
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-300 bg-indigo-900/60 px-2 py-0.5 rounded-full border border-indigo-400/20">
            <ShieldCheck className="w-3 h-3 text-emerald-400" aria-hidden="true" />
            <span>NPCI UPI</span>
          </div>
        </div>

        <div className="my-1 w-full px-1">
          <h4 className="text-sm font-black text-white tracking-tight truncate">
            {payeeName}
          </h4>
          {typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? (
            <p className="text-base font-extrabold text-amber-400 mt-0.5">
              {"₹" + amount.toLocaleString("en-IN")}
            </p>
          ) : (
            <p className="text-[11px] text-indigo-200/90 font-medium mt-0.5">
              Scan & Pay with Any UPI App
            </p>
          )}
        </div>

        <div className="my-3 p-3 bg-white rounded-xl shadow-lg border-2 border-indigo-400/40">
          <UpiQrMatrixBox
            pngDataUrl={pngDataUrl}
            status={status}
            payeeName={payeeName}
            size={size}
            compact={false}
            labels={resolvedLabels}
          />
        </div>

        <div className="flex items-center justify-center gap-1.5 my-1 text-[9px] font-bold text-slate-300">
          {UPI_APP_BADGES.map((app) => (
            <span key={app} className="bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700">
              {app}
            </span>
          ))}
        </div>

        <div className="mt-2.5 w-full flex items-center justify-between gap-1 bg-slate-800/80 px-3 py-1.5 rounded-lg border border-indigo-500/20 text-xs">
          <div className="text-left truncate">
            <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-bold">
              Merchant VPA
            </span>
            <span className="text-indigo-200 font-mono font-bold text-[11px] truncate block">
              {upiId}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopyVPA}
            className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 flex items-center justify-center p-1.5 rounded text-indigo-300 hover:text-white hover:bg-slate-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            title={copied ? "Copied UPI VPA" : "Copy UPI VPA"}
            aria-label={copied ? "Copied UPI VPA" : "Copy UPI VPA"}
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <span aria-live="polite" aria-atomic="true" className="sr-only">
            {copied ? "UPI VPA copied to clipboard" : ""}
          </span>
        </div>

        <div className="mt-3 w-full">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!pngDataUrl}
            className="w-full min-h-11 sm:min-h-9 flex items-center justify-center gap-1.5 py-2 px-3 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 active:scale-98 text-slate-950 rounded-lg text-xs font-black shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Counter Standee</span>
          </button>
        </div>
      </div>
    );
  }
);

UpiQrCard.displayName = "UpiQrCard";

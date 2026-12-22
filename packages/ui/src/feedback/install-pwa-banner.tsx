"use client";

import * as React from "react";
import { Smartphone, Download, X, Share, PlusSquare, Sparkles } from "lucide-react";
import { buttonVariants } from "../forms/button-variants";
import { usePlatform } from "../hooks/use-platform";
import { usePWAInstall } from "../hooks/use-pwa-install";
import { triggerHaptic } from "../lib/platform";
import { cn } from "../lib/utils";

export type InstallPwaStorage = "session" | "local";
export type InstallPwaVariant = "banner" | "compact";

export interface InstallPwaLabels {
  /** Accessible `aria-label` on the floating banner region (default: `"Install ${appName} Banner"`). */
  regionLabel: string;
  /** Primary heading (default: `"Install ${appName}"`). */
  title: string;
  /** Small badge pill displayed next to the heading (default: `"PWA"`). */
  badge: string;
  /** Primary install button label on Chromium/Android (default: `"Install Now"`). */
  installNow: string;
  /** Primary toggle label on iOS Safari (default: `"How to Install"`). */
  howToInstall: string;
  /** Secondary dismiss action label (default: `"Not now"`). */
  notNow: string;
  /** Accessible label for the banner close button (default: `"Dismiss banner"`). */
  closeLabel: string;
  /** Compact mode trigger button label (default: `"Install ${appName}"`). */
  compactTrigger: string;
  /** iOS Safari install guide heading (default: `"Install on iOS Safari:"`). */
  iosGuideTitle: string;
  /** iOS Safari install guide step 1 (default: `"1. Tap the Share button"`). */
  iosStep1: string;
  /** iOS Safari install guide step 2 prefix (default: `"2. Scroll down & select"`). */
  iosStep2Prefix: string;
  /** iOS Safari install guide step 2 action highlight (default: `"Add to Home Screen"`). */
  iosStep2Action: string;
  /** iOS Safari install guide step 3 prefix (default: `"3. Tap"`). */
  iosStep3Prefix: string;
  /** iOS Safari install guide step 3 highlighted action (default: `"Add"`). */
  iosStep3Action: string;
  /** iOS Safari install guide step 3 suffix (default: `"in the top-right corner"`). */
  iosStep3Suffix: string;
  /** Accessible label for closing the compact popover/sheet (default: `"Close install dialog"`). */
  closeSheetLabel: string;
}

export interface InstallPwaBannerProps {
  appName?: string | undefined;
  appDescription?: string | undefined;
  appIcon?: React.ReactNode | undefined;
  storageKey?: string | undefined;
  /** Storage backend for dismissal persistence (default: `"session"`). */
  storage?: InstallPwaStorage | undefined;
  /** Optional snooze duration in milliseconds before a dismissed banner may reappear. */
  snoozeTtlMs?: number | undefined;
  /** Presentation mode: floating `"banner"` (default) or inline `"compact"` trigger with popover/sheet instructions. */
  variant?: InstallPwaVariant | undefined;
  /** Localized accessible label for the dismiss button (default: `"Dismiss banner"`). */
  closeLabel?: string | undefined;
  /** Optional i18n label overrides. All English defaults are preserved when omitted. */
  labels?: Partial<InstallPwaLabels> | undefined;
  className?: string | undefined;
  onInstall?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
}

function getWebStorage(kind: InstallPwaStorage): Storage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function normalizeSnoozeTtlMs(snoozeTtlMs: number | undefined): number | undefined {
  if (typeof snoozeTtlMs !== "number" || !Number.isFinite(snoozeTtlMs) || snoozeTtlMs <= 0) {
    return undefined;
  }
  return Math.floor(snoozeTtlMs);
}

function readSnoozeStatus(
  raw: string | null,
  hasTtlOption: boolean,
  nowMs: number
): "active" | "expired" | "none" {
  if (!raw) {
    return "none";
  }
  if (raw === "true") {
    return hasTtlOption ? "expired" : "active";
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "expiresAt" in parsed &&
      typeof (parsed as { expiresAt: unknown }).expiresAt === "number" &&
      Number.isFinite((parsed as { expiresAt: number }).expiresAt)
    ) {
      return nowMs < (parsed as { expiresAt: number }).expiresAt ? "active" : "expired";
    }
    if (typeof parsed === "number" && Number.isFinite(parsed)) {
      return nowMs < parsed ? "active" : "expired";
    }
  } catch {
    // Non-JSON legacy marker
  }
  return hasTtlOption ? "expired" : "active";
}

function resolveInstallPwaLabels(
  appName: string,
  closeLabel: string | undefined,
  labels: Partial<InstallPwaLabels> | undefined
): InstallPwaLabels {
  const resolvedClose = labels?.closeLabel ?? closeLabel ?? "Dismiss banner";
  return {
    regionLabel: labels?.regionLabel ?? `Install ${appName} Banner`,
    title: labels?.title ?? `Install ${appName}`,
    badge: labels?.badge ?? "PWA",
    installNow: labels?.installNow ?? "Install Now",
    howToInstall: labels?.howToInstall ?? "How to Install",
    notNow: labels?.notNow ?? "Not now",
    closeLabel: resolvedClose,
    compactTrigger: labels?.compactTrigger ?? `Install ${appName}`,
    iosGuideTitle: labels?.iosGuideTitle ?? "Install on iOS Safari:",
    iosStep1: labels?.iosStep1 ?? "1. Tap the Share button",
    iosStep2Prefix: labels?.iosStep2Prefix ?? "2. Scroll down & select",
    iosStep2Action: labels?.iosStep2Action ?? "Add to Home Screen",
    iosStep3Prefix: labels?.iosStep3Prefix ?? "3. Tap",
    iosStep3Action: labels?.iosStep3Action ?? "Add",
    iosStep3Suffix: labels?.iosStep3Suffix ?? "in the top-right corner",
    closeSheetLabel: labels?.closeSheetLabel ?? "Close install dialog",
  };
}

function useInstallPwaDismissal(
  storageKey: string,
  storage: InstallPwaStorage,
  snoozeTtlMs: number | undefined,
  onDismiss: (() => void) | undefined
) {
  const [isDismissed, setIsDismissed] = React.useState(false);
  const hasTtlOption = snoozeTtlMs !== undefined;
  const validTtlMs = normalizeSnoozeTtlMs(snoozeTtlMs);

  React.useEffect(() => {
    const store = getWebStorage(storage);
    if (!store) {
      setIsDismissed(false);
      return;
    }
    try {
      const raw = store.getItem(storageKey);
      const status = readSnoozeStatus(raw, hasTtlOption, Date.now());
      if (status === "active") {
        setIsDismissed(true);
      } else {
        if (status === "expired") {
          store.removeItem(storageKey);
        }
        setIsDismissed(false);
      }
    } catch {
      setIsDismissed(false);
    }
  }, [storageKey, storage, hasTtlOption, validTtlMs]);

  const handleDismiss = React.useCallback(() => {
    triggerHaptic("light");
    setIsDismissed(true);
    const store = getWebStorage(storage);
    if (store) {
      try {
        if (validTtlMs !== undefined) {
          const now = Date.now();
          store.setItem(
            storageKey,
            JSON.stringify({ dismissedAt: now, expiresAt: now + validTtlMs })
          );
        } else if (!hasTtlOption) {
          store.setItem(storageKey, "true");
        }
      } catch {
        // Storage unavailable
      }
    }
    onDismiss?.();
  }, [hasTtlOption, onDismiss, storage, storageKey, validTtlMs]);

  return { isDismissed, handleDismiss };
}

function IosInstallGuide({
  id,
  labels,
}: {
  id?: string | undefined;
  labels: InstallPwaLabels;
}) {
  return (
    <div
      id={id}
      className="mt-3 pt-3 border-t border-border/60 text-xs text-muted-foreground space-y-2"
    >
      <p className="font-semibold text-foreground flex items-center gap-1">
        {labels.iosGuideTitle}
      </p>
      <ol className="list-none space-y-1 pl-1">
        <li className="flex items-center gap-1.5">
          <span>{labels.iosStep1}</span>
          <Share aria-hidden="true" className="w-3.5 h-3.5 inline text-primary" />
        </li>
        <li className="flex items-center gap-1.5">
          <span>{labels.iosStep2Prefix}</span>
          <span className="font-medium text-foreground inline-flex items-center gap-1 bg-muted px-1.5 py-0.5 rounded">
            <PlusSquare aria-hidden="true" className="w-3.5 h-3.5" /> {labels.iosStep2Action}
          </span>
        </li>
        <li>
          {labels.iosStep3Prefix} <strong>{labels.iosStep3Action}</strong> {labels.iosStep3Suffix}
        </li>
      </ol>
    </div>
  );
}

interface CompactInstallPwaProps {
  appDescription: string;
  appIcon: React.ReactNode | undefined;
  isIOS: boolean;
  labels: InstallPwaLabels;
  className: string | undefined;
  onInstallClick: () => Promise<boolean>;
  onDismiss: () => void;
}

function useCompactSheetDismiss(
  isOpen: boolean,
  wrapperRef: React.RefObject<HTMLDivElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  onClose: () => void
) {
  React.useEffect(() => {
    if (!isOpen || typeof document === "undefined") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
        return;
      }
      event.preventDefault();
      const hadFocusInside = Boolean(
        document.activeElement && wrapperRef.current?.contains(document.activeElement)
      );
      onClose();
      if (hadFocusInside) {
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null;
      if (wrapperRef.current && target && !wrapperRef.current.contains(target)) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen, onClose, triggerRef, wrapperRef]);
}

function CompactInstallPwa({
  appDescription,
  appIcon,
  isIOS,
  labels,
  className,
  onInstallClick,
  onDismiss,
}: CompactInstallPwaProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const sheetId = React.useId();
  const titleId = React.useId();
  const descId = React.useId();
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const closeSheet = React.useCallback(() => setIsOpen(false), []);
  useCompactSheetDismiss(isOpen, wrapperRef, triggerRef, closeSheet);

  const handlePrimaryInstall = async () => {
    const installed = await onInstallClick();
    if (installed) {
      setIsOpen(false);
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-slot="install-pwa-compact"
      className={cn("relative inline-block", className)}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? sheetId : undefined}
        data-slot="install-pwa-compact-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "min-h-11 sm:min-h-9 gap-1.5 text-xs font-semibold rounded-lg"
        )}
      >
        <Download aria-hidden="true" className="w-3.5 h-3.5" />
        <span>{labels.compactTrigger}</span>
      </button>

      {isOpen ? (
        <div
          id={sheetId}
          role="dialog"
          aria-labelledby={titleId}
          aria-describedby={appDescription ? descId : undefined}
          data-slot="install-pwa-compact-sheet"
          className={cn(
            "fixed inset-x-4 bottom-4 z-50 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80",
            "bg-popover text-popover-foreground border border-border rounded-2xl shadow-xl p-4"
          )}
        >
          <div className="flex items-start gap-3">
            <div
              aria-hidden="true"
              className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"
            >
              {appIcon || <Smartphone aria-hidden="true" className="w-4 h-4" />}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <p id={titleId} className="text-sm font-bold text-foreground leading-tight">
                  {labels.title}
                </p>
                <span className="text-[10px] bg-primary/15 text-primary font-semibold px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                  <Sparkles aria-hidden="true" className="w-2.5 h-2.5" /> {labels.badge}
                </span>
              </div>
              {appDescription ? (
                <p id={descId} className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {appDescription}
                </p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={closeSheet}
              aria-label={labels.closeSheetLabel}
              className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors -mr-2 -mt-2 sm:-mr-1 sm:-mt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {isIOS ? <IosInstallGuide labels={labels} /> : null}

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onDismiss();
              }}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "text-xs text-muted-foreground hover:text-foreground"
              )}
            >
              {labels.notNow}
            </button>
            {!isIOS ? (
              <button
                type="button"
                onClick={() => {
                  void handlePrimaryInstall();
                }}
                className={cn(
                  buttonVariants({ variant: "default", size: "sm" }),
                  "gap-1.5 text-xs font-semibold rounded-lg shadow-sm"
                )}
              >
                <Download aria-hidden="true" className="w-3.5 h-3.5" />
                {labels.installNow}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function InstallPwaBanner({
  appName = "App",
  appDescription = "Add to your home screen for quick offline access and high-speed loading.",
  appIcon,
  storageKey = "pwa_install_banner_dismissed",
  storage = "session",
  snoozeTtlMs,
  variant = "banner",
  closeLabel,
  labels,
  className,
  onInstall,
  onDismiss,
}: InstallPwaBannerProps) {
  const { isIOS: platformIsIOS, isStandalone } = usePlatform();
  const { canInstall, isInstalled, isIOS: pwaIsIOS, promptInstall } = usePWAInstall();
  const { isDismissed, handleDismiss } = useInstallPwaDismissal(
    storageKey,
    storage,
    snoozeTtlMs,
    onDismiss
  );
  const [showIosGuide, setShowIosGuide] = React.useState(false);
  const iosGuideId = React.useId();

  const isIOS = platformIsIOS || pwaIsIOS;
  const alreadyInstalled = isStandalone || isInstalled;
  const resolvedLabels = resolveInstallPwaLabels(appName, closeLabel, labels);

  const runInstallPrompt = async (): Promise<boolean> => {
    triggerHaptic("medium");
    if (canInstall && !isIOS) {
      const { outcome } = await promptInstall();
      if (outcome === "accepted") {
        onInstall?.();
        return true;
      }
    }
    return false;
  };

  const handleBannerInstall = async () => {
    if (canInstall && !isIOS) {
      await runInstallPrompt();
    } else if (isIOS) {
      triggerHaptic("medium");
      setShowIosGuide((prev) => !prev);
    }
  };

  if (alreadyInstalled || isDismissed) return null;
  if (!canInstall && !isIOS) return null;

  if (variant === "compact") {
    return (
      <CompactInstallPwa
        appDescription={appDescription}
        appIcon={appIcon}
        isIOS={isIOS}
        labels={resolvedLabels}
        className={className}
        onInstallClick={runInstallPrompt}
        onDismiss={handleDismiss}
      />
    );
  }

  return (
    <aside
      role="region"
      aria-label={resolvedLabels.regionLabel}
      data-slot="install-pwa-banner"
      className={cn(
        "fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:w-96 z-40",
        "bg-background/95 backdrop-blur-md border border-border rounded-2xl shadow-xl p-4 transition-all",
        className
      )}
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"
        >
          {appIcon || <Smartphone aria-hidden="true" className="w-5 h-5" />}
        </div>

        <div className="flex-1 min-w-0 pr-1">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-bold text-foreground leading-tight">
              {resolvedLabels.title}
            </p>
            <span className="text-[10px] bg-primary/15 text-primary font-semibold px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
              <Sparkles aria-hidden="true" className="w-2.5 h-2.5" /> {resolvedLabels.badge}
            </span>
          </div>

          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            {appDescription}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void handleBannerInstall();
              }}
              aria-expanded={isIOS ? showIosGuide : undefined}
              aria-controls={isIOS && showIosGuide ? iosGuideId : undefined}
              className={cn(
                buttonVariants({ variant: "default", size: "sm" }),
                "gap-1.5 text-xs font-semibold rounded-lg shadow-sm"
              )}
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              {isIOS ? resolvedLabels.howToInstall : resolvedLabels.installNow}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "text-xs text-muted-foreground hover:text-foreground"
              )}
            >
              {resolvedLabels.notNow}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label={resolvedLabels.closeLabel}
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors -mr-2 -mt-2 sm:-mr-1 sm:-mt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {showIosGuide ? <IosInstallGuide id={iosGuideId} labels={resolvedLabels} /> : null}
    </aside>
  );
}

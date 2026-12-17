"use client";

import * as React from "react";
import { Smartphone, Download, X, Share, PlusSquare, Sparkles } from "lucide-react";
import { Button } from "../forms/button";
import { usePlatform } from "../hooks/use-platform";
import type { BeforeInstallPromptEvent } from "../hooks/use-pwa-install";
import { triggerHaptic } from "../lib/platform";
import { cn } from "../lib/utils";

export interface InstallPwaBannerProps {
  appName?: string;
  appDescription?: string;
  appIcon?: React.ReactNode;
  storageKey?: string;
  /** Localized accessible label for the dismiss button (default: `"Dismiss banner"`). */
  closeLabel?: string | undefined;
  className?: string;
  onInstall?: () => void;
  onDismiss?: () => void;
}

function useInstallPwaBannerState(
  storageKey: string,
  isIOS: boolean,
  onInstall?: () => void,
  onDismiss?: () => void
) {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [isDismissed, setIsDismissed] = React.useState(false);
  const [showIosGuide, setShowIosGuide] = React.useState(false);

  React.useEffect(() => {
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(storageKey)) {
        setIsDismissed(true);
      }
    } catch {
      // Storage unavailable
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, [storageKey]);

  const handleInstall = async () => {
    triggerHaptic("medium");
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setDeferredPrompt(null);
        onInstall?.();
      }
    } else if (isIOS) {
      setShowIosGuide((prev) => !prev);
    }
  };

  const handleDismiss = () => {
    triggerHaptic("light");
    setIsDismissed(true);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(storageKey, "true");
      }
    } catch {
      // Storage unavailable
    }
    onDismiss?.();
  };

  return { deferredPrompt, isDismissed, showIosGuide, handleInstall, handleDismiss };
}

function IosInstallGuide() {
  return (
    <div className="mt-3 pt-3 border-t border-border/60 text-xs text-muted-foreground space-y-2">
      <p className="font-semibold text-foreground flex items-center gap-1">
        Install on iOS Safari:
      </p>
      <ol className="list-none space-y-1 pl-1">
        <li className="flex items-center gap-1.5">
          <span>1. Tap the Share button</span>
          <Share aria-hidden="true" className="w-3.5 h-3.5 inline text-primary" />
        </li>
        <li className="flex items-center gap-1.5">
          <span>2. Scroll down &amp; select</span>
          <span className="font-medium text-foreground inline-flex items-center gap-1 bg-muted px-1.5 py-0.5 rounded">
            <PlusSquare aria-hidden="true" className="w-3.5 h-3.5" /> Add to Home Screen
          </span>
        </li>
        <li>
          3. Tap <strong>Add</strong> in the top-right corner
        </li>
      </ol>
    </div>
  );
}

export function InstallPwaBanner({
  appName = "App",
  appDescription = "Add to your home screen for quick offline access and high-speed loading.",
  appIcon,
  storageKey = "pwa_install_banner_dismissed",
  closeLabel = "Dismiss banner",
  className,
  onInstall,
  onDismiss,
}: InstallPwaBannerProps) {
  const { isIOS, isStandalone } = usePlatform();
  const { deferredPrompt, isDismissed, showIosGuide, handleInstall, handleDismiss } =
    useInstallPwaBannerState(storageKey, isIOS, onInstall, onDismiss);

  if (isStandalone || isDismissed) return null;
  if (!deferredPrompt && !isIOS) return null;

  return (
    <aside
      role="region"
      aria-live="polite"
      aria-label={`Install ${appName} Banner`}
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
            <h4 className="text-sm font-bold text-foreground leading-tight">Install {appName}</h4>
            <span className="text-[10px] bg-primary/15 text-primary font-semibold px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
              <Sparkles aria-hidden="true" className="w-2.5 h-2.5" /> PWA
            </span>
          </div>

          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            {appDescription}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <Button
              size="sm"
              debounceSec={false}
              onClick={handleInstall}
              className="gap-1.5 text-xs font-semibold rounded-lg shadow-sm"
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              {isIOS ? "How to Install" : "Install Now"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              debounceSec={false}
              onClick={handleDismiss}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Not now
            </Button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label={closeLabel}
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors -mr-2 -mt-2 sm:-mr-1 sm:-mt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {showIosGuide ? <IosInstallGuide /> : null}
    </aside>
  );
}

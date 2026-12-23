import * as React from "react";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import axe from "axe-core";
import { AppSplashScreen } from "../app-splash-screen";
import { EmptyState, type EmptyStateHeadingLevel } from "../empty-state";
import { ErrorState } from "../error-state";
import { ErrorBoundary, PanelErrorBoundary, ErrorState as ReExportedErrorState } from "../error-boundary";
import { InstallPwaBanner } from "../install-pwa-banner";
import { NetworkStatusBanner, NetworkRetryState } from "../network-status-banner";

const mockPlatformState = {
  isIOS: false,
  isAndroid: false,
  isMobile: false,
  isStandalone: false,
  platformName: "desktop" as const,
  hasTouch: false,
  triggerHaptic: vi.fn(),
  nativeShare: vi.fn().mockResolvedValue(true),
};

vi.mock("../../hooks/use-platform", () => ({
  usePlatform: () => mockPlatformState,
}));

function dispatchBeforeInstallPrompt(outcome: "accepted" | "dismissed" = "accepted") {
  const promptMock = vi.fn().mockResolvedValue(undefined);
  const event = new Event("beforeinstallprompt") as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  };
  event.prompt = promptMock;
  event.userChoice = Promise.resolve({ outcome, platform: "web" });
  return { event, promptMock };
}

describe("Zero-Radix Feedback Leaves — AppSplashScreen", () => {
  it("renders status live region, aria-busy, and reduced-motion spinner with 0 axe violations", async () => {
    const { container } = render(
      <AppSplashScreen
        title="Workspace"
        subtitle="Preparing modules"
        message="Loading data..."
      />
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("heading", { level: 1, name: "Workspace" })).toBeInTheDocument();
    expect(screen.getByText("Preparing modules")).toBeInTheDocument();
    expect(screen.getByText("Loading data...")).toBeInTheDocument();

    const spinner = container.querySelector(".animate-spin");
    expect(spinner).toBeInTheDocument();
    expect(spinner?.getAttribute("class")).toContain("motion-reduce:animate-none");
    expect(spinner).toHaveAttribute("aria-hidden", "true");

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("forwards HTML div attributes cleanly", () => {
    render(<AppSplashScreen title="Boot" data-testid="custom-splash" id="splash-root" />);
    const el = screen.getByTestId("custom-splash");
    expect(el).toHaveAttribute("id", "splash-root");
    expect(el).toHaveAttribute("role", "status");
  });
});

describe("Zero-Radix Feedback Leaves — ErrorState & ErrorBoundary", () => {
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalConsoleError;
  });

  it("renders semantic-token ErrorState with native button and 0 axe violations", async () => {
    const onAction = vi.fn();
    const { container } = render(
      <ErrorState
        title="Unable to load report"
        description="The upstream service returned a timeout."
        actionLabel="Retry request"
        onAction={onAction}
      />
    );

    expect(ReExportedErrorState).toBe(ErrorState);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(container.innerHTML).toContain("bg-destructive/10");
    expect(container.innerHTML).not.toContain("bg-rose-50");
    expect(container.innerHTML).not.toContain("text-slate-900");

    const button = screen.getByRole("button", { name: "Retry request" });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(1);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("renders native retry buttons across ErrorBoundary page, panel, and inline variants with 0 axe violations", async () => {
    function Boom(): React.ReactNode {
      throw new Error("Simulated failure");
    }

    for (const variant of ["page", "panel", "inline"] as const) {
      const { container, unmount } = render(
        <ErrorBoundary variant={variant} labels={{ retryLabel: `Retry ${variant}` }}>
          <Boom />
        </ErrorBoundary>
      );

      const retryButton = screen.getByRole("button", { name: `Retry ${variant}` });
      expect(retryButton.tagName).toBe("BUTTON");
      expect(retryButton).toHaveAttribute("type", "button");

      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
      unmount();
    }

    const { container } = render(
      <PanelErrorBoundary panelName="Analytics">
        <Boom />
      </PanelErrorBoundary>
    );
    expect(screen.getByText("Unable to load Analytics")).toBeInTheDocument();
    const panelResults = await axe.run(container);
    expect(panelResults.violations).toEqual([]);
  });
});

describe("Zero-Radix Feedback Leaves — EmptyState", () => {
  it("supports headingAs h1 through h5 (default h3) and native action button with 0 axe violations", async () => {
    const levels: Array<{ headingAs: EmptyStateHeadingLevel; level: number }> = [
      { headingAs: "h1", level: 1 },
      { headingAs: "h2", level: 2 },
      { headingAs: "h3", level: 3 },
      { headingAs: "h4", level: 4 },
      { headingAs: "h5", level: 5 },
    ];

    for (const { headingAs, level } of levels) {
      const onAction = vi.fn();
      const { container, unmount } = render(
        <EmptyState
          title={`Empty ${headingAs}`}
          description="Add your first record."
          headingAs={headingAs}
          actionLabel="Create item"
          onAction={onAction}
        />
      );

      expect(screen.getByRole("heading", { level, name: `Empty ${headingAs}` })).toBeInTheDocument();
      const button = screen.getByRole("button", { name: "Create item" });
      expect(button.tagName).toBe("BUTTON");
      expect(button).toHaveAttribute("type", "button");
      fireEvent.click(button);
      expect(onAction).toHaveBeenCalledTimes(1);

      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
      unmount();
    }

    // Default heading tag remains h3
    render(<EmptyState title="Default Heading" />);
    expect(screen.getByRole("heading", { level: 3, name: "Default Heading" })).toBeInTheDocument();
  });
});

describe("Zero-Radix Feedback Leaves — InstallPwaBanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPlatformState.isIOS = false;
    mockPlatformState.isAndroid = false;
    mockPlatformState.isMobile = false;
    mockPlatformState.isStandalone = false;
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("supports full i18n labels in banner mode and passes axe-core", async () => {
    mockPlatformState.isIOS = true;
    const { container } = render(
      <InstallPwaBanner
        appName="Workspace"
        appDescription="Accès rapide hors ligne."
        labels={{
          regionLabel: "Bannière d'installation Workspace",
          title: "Installer Workspace",
          badge: "App",
          howToInstall: "Comment installer",
          notNow: "Plus tard",
          closeLabel: "Fermer la bannière",
          iosGuideTitle: "Installer sur iOS Safari :",
          iosStep1: "1. Touchez Partager",
          iosStep2Prefix: "2. Faites défiler et choisissez",
          iosStep2Action: "Sur l'écran d'accueil",
          iosStep3Prefix: "3. Touchez",
          iosStep3Action: "Ajouter",
          iosStep3Suffix: "en haut à droite",
        }}
      />
    );

    expect(screen.getByRole("region", { name: "Bannière d'installation Workspace" })).toBeInTheDocument();
    expect(screen.getByText("Installer Workspace")).toBeInTheDocument();
    expect(screen.getByText("App")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plus tard" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Fermer la bannière" })).toBeInTheDocument();

    const guideBtn = screen.getByRole("button", { name: "Comment installer" });
    expect(guideBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(guideBtn);
    expect(guideBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Installer sur iOS Safari :")).toBeInTheDocument();
    expect(screen.getByText("1. Touchez Partager")).toBeInTheDocument();
    expect(screen.getByText("Sur l'écran d'accueil")).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("persists localStorage TTL snooze and re-shows banner after TTL expires", async () => {
    vi.useFakeTimers();
    const startMs = new Date("2026-05-01T10:00:00Z").getTime();
    vi.setSystemTime(startMs);
    mockPlatformState.isIOS = true;

    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    const storageKey = "test_pwa_local_snooze";
    const onDismiss = vi.fn();

    const { unmount } = render(
      <InstallPwaBanner
        appName="Portal"
        storage="local"
        storageKey={storageKey}
        snoozeTtlMs={threeDaysMs}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByText("Install Portal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Install Portal")).not.toBeInTheDocument();

    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as {
      dismissedAt?: number;
      expiresAt?: number;
    };
    expect(stored.dismissedAt).toBe(startMs);
    expect(stored.expiresAt).toBe(startMs + threeDaysMs);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    unmount();

    // Still snoozed after 2 days
    vi.setSystemTime(startMs + 2 * 24 * 60 * 60 * 1000);
    const secondRender = render(
      <InstallPwaBanner
        appName="Portal"
        storage="local"
        storageKey={storageKey}
        snoozeTtlMs={threeDaysMs}
      />
    );
    expect(screen.queryByText("Install Portal")).not.toBeInTheDocument();
    secondRender.unmount();

    // Reappears after 3 days + 1 second and cleans expired key
    vi.setSystemTime(startMs + threeDaysMs + 1000);
    render(
      <InstallPwaBanner
        appName="Portal"
        storage="local"
        storageKey={storageKey}
        snoozeTtlMs={threeDaysMs}
      />
    );
    expect(screen.getByText("Install Portal")).toBeInTheDocument();
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it("renders variant='compact' trigger + popover/sheet for Chromium install and iOS instructions with Escape/outside dismiss and 0 axe violations", async () => {
    const onInstall = vi.fn();
    const onDismiss = vi.fn();
    const { event, promptMock } = dispatchBeforeInstallPrompt("accepted");

    const { container, unmount } = render(
      <InstallPwaBanner
        appName="Ops Console"
        variant="compact"
        onInstall={onInstall}
        onDismiss={onDismiss}
      />
    );

    await act(async () => {
      window.dispatchEvent(event);
    });

    const trigger = screen.getByRole("button", { name: "Install Ops Console" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const closedAxe = await axe.run(container);
    expect(closedAxe.violations).toEqual([]);

    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const dialog = screen.getByRole("dialog", { name: "Install Ops Console" });
    expect(dialog).toBeInTheDocument();
    // Focus trap moves initial focus inside the dialog
    expect(dialog.contains(document.activeElement)).toBe(true);

    const openAxe = await axe.run(container);
    expect(openAxe.violations).toEqual([]);

    // Tab wraps within the dialog focus trap
    const installBtn = screen.getByRole("button", { name: "Install Now" });
    installBtn.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Escape closes dialog and restores focus to trigger
    const closeBtn = screen.getByRole("button", { name: "Close install dialog" });
    closeBtn.focus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);

    // Clicking X close button also restores focus to trigger
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Close install dialog" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);

    // Re-open and install
    fireEvent.click(trigger);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install Now" }));
    });
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(onInstall).toHaveBeenCalledTimes(1);
    unmount();

    // iOS compact mode shows instructions directly inside the popover/sheet
    mockPlatformState.isIOS = true;
    const iosRender = render(
      <InstallPwaBanner appName="Mobile Ops" variant="compact" onDismiss={onDismiss} />
    );
    const iosTrigger = screen.getByRole("button", { name: "Install Mobile Ops" });
    fireEvent.click(iosTrigger);
    expect(screen.getByRole("dialog", { name: "Install Mobile Ops" })).toBeInTheDocument();
    expect(screen.getByText("Install on iOS Safari:")).toBeInTheDocument();

    const iosAxe = await axe.run(iosRender.container);
    expect(iosAxe.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Install Mobile Ops" })).not.toBeInTheDocument();
  });

  it("guards against duplicate concurrent install prompts and sets aria-busy while pending", async () => {
    let resolvePrompt: (() => void) | undefined;
    const promptMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePrompt = resolve;
        })
    );
    const event = new Event("beforeinstallprompt") as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    };
    event.prompt = promptMock;
    event.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

    const onInstall = vi.fn();
    render(<InstallPwaBanner appName="Busy App" onInstall={onInstall} />);

    await act(async () => {
      window.dispatchEvent(event);
    });

    const installBtn = screen.getByRole("button", { name: "Install Now" });
    fireEvent.click(installBtn);
    fireEvent.click(installBtn);

    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(installBtn).toBeDisabled();
    expect(installBtn).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolvePrompt?.();
    });
    expect(onInstall).toHaveBeenCalledTimes(1);
  });

  it("renders SSR-safely with renderToString without throwing", () => {
    expect(() =>
      renderToString(
        <InstallPwaBanner appName="SSR App" storage="local" snoozeTtlMs={60_000} variant="compact" />
      )
    ).not.toThrow();
  });
});

describe("Zero-Radix Feedback Leaves — NetworkStatusBanner & NetworkRetryState", () => {
  it("supports connectionQuality='slow' | 'offline' | 'online' with semantic tokens and 0 hardcoded palette shades", async () => {
    const { container, rerender } = render(
      <NetworkStatusBanner connectionQuality="offline" />
    );

    const offlineAlert = screen.getByRole("alert");
    expect(offlineAlert).toHaveAttribute("aria-live", "assertive");
    expect(offlineAlert).toHaveAttribute("data-quality", "offline");
    expect(offlineAlert.className).toContain("bg-destructive/10");
    expect(offlineAlert.className).toContain("text-destructive");
    expect(offlineAlert.className).not.toMatch(/emerald|amber|blue/);
    expect((await axe.run(container)).violations).toEqual([]);

    rerender(<NetworkStatusBanner connectionQuality="slow" />);
    const slowStatus = screen.getByRole("status");
    expect(slowStatus).toHaveAttribute("aria-live", "polite");
    expect(slowStatus).toHaveAttribute("data-quality", "slow");
    expect(slowStatus).toHaveTextContent(/Slow network connection detected/i);
    expect(slowStatus.className).toContain("bg-warning/10");
    expect(slowStatus.className).toContain("text-warning");
    expect(slowStatus.className).not.toMatch(/emerald|amber|blue/);
    expect((await axe.run(container)).violations).toEqual([]);

    rerender(<NetworkStatusBanner connectionQuality="online" showWhenOnline />);
    const onlineStatus = screen.getByRole("status");
    expect(onlineStatus).toHaveAttribute("data-quality", "online");
    expect(onlineStatus.className).toContain("bg-success/10");
    expect(onlineStatus.className).toContain("text-success");
    expect(onlineStatus.className).not.toMatch(/emerald|amber|blue/);

    rerender(<NetworkStatusBanner connectionQuality="online" isSyncing pendingCount={3} />);
    const syncingStatus = screen.getByRole("status");
    expect(syncingStatus.className).toContain("bg-info/10");
    expect(syncingStatus.className).toContain("text-info");

    // Explicit isOnline={false} fails safe to offline even if connectionQuality="slow"
    rerender(<NetworkStatusBanner isOnline={false} connectionQuality="slow" />);
    expect(screen.getByRole("alert")).toHaveAttribute("data-quality", "offline");
  });

  it("supports dismissible + onDismiss and reappears if connectivity degrades to another tier", async () => {
    const onDismiss = vi.fn();
    const onRetry = vi.fn();
    const { container, rerender } = render(
      <NetworkStatusBanner
        connectionQuality="slow"
        dismissible
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect((await axe.run(container)).violations).toEqual([]);

    const dismissBtn = screen.getByRole("button", { name: "Dismiss network status banner" });
    expect(dismissBtn.className).toContain("min-h-11");
    expect(dismissBtn.className).toContain("min-w-11");
    expect(dismissBtn.className).toContain("text-current");
    expect(dismissBtn.className).not.toContain("text-current/80");
    fireEvent.click(dismissBtn);

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Transition from slow -> syncing while still slow must re-surface syncing status!
    rerender(
      <NetworkStatusBanner
        connectionQuality="slow"
        isSyncing
        dismissible
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent(/Syncing pending changes/i);

    // Dismiss syncing, then transition slow -> online -> slow must re-surface slow!
    fireEvent.click(screen.getByRole("button", { name: "Dismiss network status banner" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerender(
      <NetworkStatusBanner
        connectionQuality="online"
        dismissible
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    );
    rerender(
      <NetworkStatusBanner
        connectionQuality="slow"
        dismissible
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("status")).toHaveAttribute("data-quality", "slow");

    // Dismiss slow again, then transition slow -> offline must re-surface the assertive alert!
    fireEvent.click(screen.getByRole("button", { name: "Dismiss network status banner" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerender(
      <NetworkStatusBanner
        connectionQuality="offline"
        dismissible
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("alert")).toHaveAttribute("data-quality", "offline");

    // Negative / fractional pendingCount is sanitized
    rerender(<NetworkStatusBanner connectionQuality="online" pendingCount={-2} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    rerender(<NetworkStatusBanner connectionQuality="online" pendingCount={3.7} />);
    expect(screen.getByTestId("network-pending-count")).toHaveTextContent("3 pending");
  });

  it("supports full i18n labels while preserving legacy label props and NetworkRetryState semantic tokens", async () => {
    const { container, rerender } = render(
      <NetworkStatusBanner
        connectionQuality="slow"
        pendingCount={5}
        dismissible
        onRetry={vi.fn()}
        labels={{
          slow: "Connexion lente détectée.",
          retry: "Réessayer",
          dismiss: "Fermer l'alerte réseau",
          pendingCount: (n) => `${n} en attente`,
        }}
      />
    );

    expect(screen.getByText("Connexion lente détectée.")).toBeInTheDocument();
    expect(screen.getByTestId("network-pending-count")).toHaveTextContent("5 en attente");
    expect(screen.getByRole("button", { name: "Réessayer" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Fermer l'alerte réseau" })).toBeInTheDocument();

    // Legacy props remain 100% compatible
    rerender(
      <NetworkStatusBanner
        isOnline={false}
        offlineLabel="Legacy offline copy"
        retryLabel="Legacy retry"
        onRetry={vi.fn()}
      />
    );
    expect(screen.getByText("Legacy offline copy")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Legacy retry" })).toBeInTheDocument();

    const retryCard = render(
      <NetworkRetryState
        title="Hors ligne"
        description="Vérifiez votre connexion."
        pendingCount={2}
        onRetry={vi.fn()}
        retryLabel="Recharger"
      />
    );
    expect(retryCard.container.innerHTML).toContain("bg-warning/10");
    expect(retryCard.container.innerHTML).not.toContain("amber-");
    expect(screen.getByRole("button", { name: "Recharger" })).toHaveAttribute("type", "button");
    expect((await axe.run(retryCard.container)).violations).toEqual([]);
    expect((await axe.run(container)).violations).toEqual([]);
  });
});

describe("Compiled Zero-Radix Bundle Invariant for Feedback Leaves", () => {
  const repoRoot = resolve(process.cwd());
  const uiSrcFeedbackDir = join(repoRoot, "packages/ui/src/feedback");
  const uiDistDir = join(repoRoot, "packages/ui/dist");

  const feedbackSourceFiles = [
    "app-splash-screen.tsx",
    "empty-state.tsx",
    "error-state.tsx",
    "error-boundary.tsx",
    "install-pwa-banner.tsx",
    "network-status-banner.tsx",
  ] as const;

  const feedbackDistLeaves = [
    "app-splash-screen",
    "empty-state",
    "error-boundary",
    "error-state",
    "install-pwa-banner",
    "network-status-banner",
  ] as const;

  it("source feedback leaves contain zero @radix-ui/ imports and zero Button imports", () => {
    for (const file of feedbackSourceFiles) {
      const content = readFileSync(join(uiSrcFeedbackDir, file), "utf8");
      expect(content, `${file} must not import @radix-ui/`).not.toMatch(/@radix-ui\//);
      expect(content, `${file} must not import forms/button`).not.toMatch(/forms\/button["']/);
    }
  });

  const hasCompiledUiDist = existsSync(join(uiDistDir, "index.js"));

  it.skipIf(!hasCompiledUiDist)(
    "compiled dist/leaves/{app-splash-screen,empty-state,error-boundary,error-state,install-pwa-banner,network-status-banner}/index.* contain ZERO @radix-ui/ imports",
    () => {
      for (const leaf of feedbackDistLeaves) {
        for (const ext of [".js", ".cjs", ".d.ts", ".d.cts"] as const) {
          const artifact = join(uiDistDir, "leaves", leaf, `index${ext}`);
          expect(
            existsSync(artifact),
            `Expected compiled artifact dist/leaves/${leaf}/index${ext} to exist`
          ).toBe(true);
          const content = readFileSync(artifact, "utf8");
          expect(
            content,
            `dist/leaves/${leaf}/index${ext} must contain ZERO @radix-ui/ imports`
          ).not.toMatch(/@radix-ui\//);
        }
      }
    }
  );
});

import { Suspense, useState } from "react";
import { lazyWithRetry } from "@abeta.dev/core/hooks";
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
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@abeta.dev/ui/dialog";

const InternalWorkspacePanel = lazyWithRetry(
  () => import("./InternalWorkspacePanel")
);

function DeploymentNotesDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" debounceSec={false}>
          Deployment &amp; CSS Notes
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Vite SPA Deployment &amp; Styling Options</DialogTitle>
          <DialogDescription>
            Configure subpath deploys or switch CSS token modes without changing
            component imports.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">Subpath SSO SPAs:</strong> set{" "}
            <code>base: &apos;/admin/&apos;</code> in{" "}
            <code>vite.config.ts</code> so asset URLs and dynamic chunks resolve
            under your mount path.
          </p>
          <p>
            <strong className="text-foreground">Host Token Adapter:</strong>{" "}
            swap <code>@abeta.dev/ui/theme.css</code> for{" "}
            <code>@abeta.dev/ui/tokens-base.css</code> if your host app defines
            its own <code>--color-accent</code> or <code>oklch(...)</code>{" "}
            variables.
          </p>
          <p>
            <strong className="text-foreground">Zero-Tailwind Mode:</strong>{" "}
            import <code>@abeta.dev/ui/style.css</code> once in{" "}
            <code>src/main.tsx</code> and drop <code>@tailwindcss/vite</code>.
          </p>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" size="sm" variant="secondary" debounceSec={false}>
              Got it
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function App() {
  const [workspaceOpen, setWorkspaceOpen] = useState(false);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-10">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">v0.38.0</Badge>
          <Badge variant="outline">Vite 8 + Tailwind v4</Badge>
          <Badge variant="outline">React 19</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Abeta React Ecosystem — Vite + React 19 Starter
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Lightweight public landing shell built from modular{" "}
          <code>@abeta.dev/ui</code> leaves, code-split from the internal
          operations workspace via <code>lazyWithRetry</code>.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Public Landing Shell</CardTitle>
          <CardDescription>
            Only <code>button</code>, <code>card</code>, <code>badge</code>, and{" "}
            <code>dialog</code> ship in the initial bundle. FinTech GST/UPI QR
            and Talent assessment screens load on demand.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-muted/40 p-4">
            <h2 className="text-sm font-semibold text-foreground">
              Zero-Warning Vite Build
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              <code>abetaVitePlugin()</code> runs with{" "}
              <code>enforce: &quot;post&quot;</code> across Vite 6/7 Rollup and
              Vite 8 Rolldown.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-4">
            <h2 className="text-sm font-semibold text-foreground">
              Per-Leaf Tailwind v4 CSS
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              CSS-file-relative <code>@source</code> lines scan only imported{" "}
              <code>dist/leaves/*</code> bundles.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-4">
            <h2 className="text-sm font-semibold text-foreground">
              Stale-Chunk Recovery
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              <code>createChunkRecoveryHandler()</code> handles{" "}
              <code>vite:preloadError</code> cleanly across rolling deploys.
            </p>
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              debounceSec={false}
              onClick={() => setWorkspaceOpen((open) => !open)}
            >
              {workspaceOpen
                ? "Hide Internal Workspace"
                : "Open Internal Workspace"}
            </Button>
            <DeploymentNotesDialog />
          </div>
          <span className="text-xs text-muted-foreground">
            Zero <code>next/*</code> dependencies
          </span>
        </CardFooter>
      </Card>

      {workspaceOpen ? (
        <Suspense
          fallback={
            <Card role="status" aria-live="polite">
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                Loading internal workspace chunk...
              </CardContent>
            </Card>
          }
        >
          <InternalWorkspacePanel
            onCloseWorkspace={() => setWorkspaceOpen(false)}
          />
        </Suspense>
      ) : null}
    </main>
  );
}

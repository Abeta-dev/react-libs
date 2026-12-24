import { Skeleton } from "@abeta.dev/ui/skeleton";

export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-label="Loading vendor settlement checkout"
      className="mx-auto max-w-5xl space-y-8 px-6 py-12"
    >
      <div className="space-y-3 border-b border-border pb-6">
        <Skeleton className="h-3 w-64" />
        <Skeleton className="h-9 w-80" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </main>
  );
}

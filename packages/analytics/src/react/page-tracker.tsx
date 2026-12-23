import * as React from "react";
import { safeJsonStringify } from "../error-watchdog-scrub";
import { useAnalytics } from "./provider";

export interface PageViewTrackerProps {
  pageTitle?: string | undefined;
  path?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}

function serializeMetadataKey(metadata: Record<string, unknown> | undefined): string {
  if (metadata === undefined) return "";
  try {
    return safeJsonStringify(metadata);
  } catch {
    return "[Unserializable]";
  }
}

export function PageViewTracker({
  pageTitle,
  path,
  metadata,
}: PageViewTrackerProps) {
  const { trackPageView } = useAnalytics();

  const metadataRef = React.useRef<Record<string, unknown> | undefined>(metadata);

  React.useEffect(() => {
    metadataRef.current = metadata;
  }, [metadata]);

  const serializedMetadata = React.useMemo(
    () => serializeMetadataKey(metadata),
    [metadata]
  );

  React.useEffect(() => {
    trackPageView(
      {
        ...(pageTitle !== undefined ? { title: pageTitle } : {}),
        ...(path !== undefined ? { path } : {}),
      },
      serializedMetadata === "" ? undefined : metadataRef.current
    );
  }, [pageTitle, path, serializedMetadata, trackPageView]);

  return null;
}

"use client";

import * as React from "react";
import { ExternalLink, Globe, X } from "lucide-react";
import { cn } from "../lib/utils";
import { safeHttpUrl, safeImageUrl } from "../lib/url";

export interface LinkPreviewCardProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
  /** Target URL to preview. Strictly validated via `safeHttpUrl`; renders `null` if invalid or unsafe. */
  url: string;
  /** Optional page or document title. Falls back to `siteName` or normalized hostname. */
  title?: string | undefined;
  /** Optional summary or OpenGraph description text. */
  description?: string | undefined;
  /** Optional preview thumbnail URL. Validated via `safeImageUrl` (`https:`-only by default); falls back gracefully on load error. */
  imageUrl?: string | undefined;
  /** Accessible alt text for the preview thumbnail (default: `""` decorative). */
  imageAlt?: string | undefined;
  /** Optional site or publisher name. Falls back to normalized hostname. */
  siteName?: string | undefined;
  /** Optional site favicon URL. Validated via `safeImageUrl` (`https:`-only by default); falls back to a globe icon on error. */
  faviconUrl?: string | undefined;
  /** Permit cleartext `http:` media URLs for `imageUrl`/`faviconUrl` (default: `false`, strict `https:` only). */
  allowHttpImages?: boolean | undefined;
  /** Render a compact horizontal card layout instead of a full banner layout. Default: `false`. */
  compact?: boolean | undefined;
  /** Optional dismiss handler. When provided, renders an accessible `>= 44px` dismiss button. */
  onDismiss?: (() => void) | undefined;
  /** Accessible label for the dismiss control. Default: `"Dismiss link preview"`. */
  dismissLabel?: string | undefined;
  /** Optional anchor `rel` attribute. Default: `"noopener noreferrer"`. */
  rel?: string | undefined;
  /** Optional anchor `target` attribute. Default: `"_blank"`. */
  target?: React.HTMLAttributeAnchorTarget | undefined;
}

function extractDisplayHostname(canonicalUrl: string): string {
  try {
    const parsed = new URL(canonicalUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function ensureSafeExternalRel(
  rel: string,
  target: React.HTMLAttributeAnchorTarget
): string {
  const trimmed = rel.trim();
  if (target !== "_blank") return trimmed;
  const tokens = new Set(trimmed ? trimmed.split(/\s+/) : []);
  tokens.add("noopener");
  tokens.add("noreferrer");
  return Array.from(tokens).join(" ");
}

function resolveActiveMediaUrl(
  rawUrl: string | undefined,
  failedUrl: string | null,
  httpsOnly: boolean
): string | null {
  const valid = safeImageUrl(rawUrl, { httpsOnly });
  return valid && failedUrl !== valid ? valid : null;
}

function resolvePreviewModel(props: {
  url: string;
  title?: string | undefined;
  description?: string | undefined;
  siteName?: string | undefined;
  imageUrl?: string | undefined;
  faviconUrl?: string | undefined;
  httpsOnlyImages: boolean;
  failedImageUrl: string | null;
  failedFaviconUrl: string | null;
}) {
  const safeUrl = safeHttpUrl(props.url);
  if (!safeUrl) return null;

  const siteLabel = props.siteName?.trim() || extractDisplayHostname(safeUrl);
  return {
    safeUrl,
    siteLabel,
    title: props.title?.trim() || siteLabel || safeUrl,
    description: props.description?.trim() || "",
    activeImageUrl: resolveActiveMediaUrl(props.imageUrl, props.failedImageUrl, props.httpsOnlyImages),
    activeFaviconUrl: resolveActiveMediaUrl(props.faviconUrl, props.failedFaviconUrl, props.httpsOnlyImages),
  };
}

function SiteFavicon({
  faviconUrl,
  onError,
}: {
  faviconUrl: string | null;
  onError: () => void;
}) {
  if (faviconUrl) {
    return (
      <img
        src={faviconUrl}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={onError}
        className="h-4 w-4 shrink-0 rounded-sm object-contain"
      />
    );
  }
  return <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function PreviewThumbnail({
  src,
  alt,
  compact,
  onError,
}: {
  src: string;
  alt: string;
  compact: boolean;
  onError: () => void;
}) {
  return (
    <div
      className={cn(
        "shrink-0 overflow-hidden bg-muted",
        compact
          ? "h-12 w-12 rounded-lg border border-border"
          : "h-36 w-full border-b border-border"
      )}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={onError}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

function PreviewMetadata({
  siteLabel,
  title,
  description,
  faviconUrl,
  compact,
  onFaviconError,
}: {
  siteLabel: string;
  title: string;
  description: string;
  faviconUrl: string | null;
  compact: boolean;
  onFaviconError: () => void;
}) {
  return (
    <div className={cn("min-w-0 flex-1 space-y-1", !compact && "p-3")}>
      <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground group-hover:text-abeta-accent-hover-foreground/80">
        <SiteFavicon faviconUrl={faviconUrl} onError={onFaviconError} />
        <span className="truncate">{siteLabel}</span>
        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
      </div>
      <p className="line-clamp-2 break-words text-sm font-semibold text-foreground group-hover:text-abeta-accent-hover-foreground group-hover:underline">
        {title}
      </p>
      {description ? (
        <p
          className={cn(
            "break-words text-xs text-muted-foreground group-hover:text-abeta-accent-hover-foreground/80",
            compact ? "truncate" : "line-clamp-2"
          )}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

function DismissControl({
  label,
  onDismiss,
  overlay = false,
}: {
  label: string;
  onDismiss: () => void;
  overlay?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      onClick={onDismiss}
      aria-label={label}
      title={label}
      data-slot="link-preview-dismiss"
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
        "text-muted-foreground hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        overlay &&
          "absolute right-2 top-2 border border-border bg-card/95 text-card-foreground shadow-sm backdrop-blur-sm"
      )}
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Accessible rich URL unfurl card validating `url` via `safeHttpUrl` and `imageUrl` / `faviconUrl`
 * via `safeImageUrl` (`https:`-only by default), falling back cleanly on image load errors,
 * and using semantic design tokens.
 */
export const LinkPreviewCard = React.forwardRef<HTMLElement, LinkPreviewCardProps>(
  function LinkPreviewCard(
    {
      url,
      title,
      description,
      imageUrl,
      imageAlt = "",
      siteName,
      faviconUrl,
      allowHttpImages = false,
      compact = false,
      onDismiss,
      dismissLabel = "Dismiss link preview",
      rel = "noopener noreferrer",
      target = "_blank",
      className,
      ...props
    },
    ref
  ) {
    const [failedImageUrl, setFailedImageUrl] = React.useState<string | null>(null);
    const [failedFaviconUrl, setFailedFaviconUrl] = React.useState<string | null>(null);

    const model = resolvePreviewModel({
      url,
      title,
      description,
      siteName,
      imageUrl,
      faviconUrl,
      httpsOnlyImages: !allowHttpImages,
      failedImageUrl,
      failedFaviconUrl,
    });
    if (!model) return null;

    const safeRel = ensureSafeExternalRel(rel, target);
    const showBannerImage = !compact && model.activeImageUrl !== null;

    return (
      <article
        ref={ref}
        data-slot="link-preview-card"
        data-compact={compact ? "true" : "false"}
        className={cn(
          "relative flex w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card text-left text-card-foreground shadow-sm",
          compact ? "flex-row items-center gap-2 pr-1" : "flex-col",
          className
        )}
        {...props}
      >
        <div
          className={cn(
            "flex min-w-0 flex-1",
            showBannerImage ? "flex-col" : "items-start gap-2"
          )}
        >
          <a
            href={model.safeUrl}
            target={target}
            rel={safeRel}
            data-slot="link-preview-anchor"
            className={cn(
              "group flex min-w-0 flex-1 rounded-xl transition-colors",
              "hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              compact ? "flex-row items-center gap-3 p-3" : "flex-col"
            )}
          >
            {model.activeImageUrl ? (
              <PreviewThumbnail
                src={model.activeImageUrl}
                alt={imageAlt}
                compact={compact}
                onError={() => setFailedImageUrl(model.activeImageUrl)}
              />
            ) : null}

            <PreviewMetadata
              siteLabel={model.siteLabel}
              title={model.title}
              description={model.description}
              faviconUrl={model.activeFaviconUrl}
              compact={compact}
              onFaviconError={() => setFailedFaviconUrl(model.activeFaviconUrl)}
            />
          </a>

          {onDismiss && !showBannerImage ? (
            <div className={cn("shrink-0", compact ? "py-1" : "p-1.5")}>
              <DismissControl label={dismissLabel} onDismiss={onDismiss} />
            </div>
          ) : null}
        </div>

        {onDismiss && showBannerImage ? (
          <DismissControl label={dismissLabel} onDismiss={onDismiss} overlay />
        ) : null}
      </article>
    );
  }
);
LinkPreviewCard.displayName = "LinkPreviewCard";

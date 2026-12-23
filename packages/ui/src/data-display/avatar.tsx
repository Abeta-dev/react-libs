"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { useIsoLayoutEffect } from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export type ImageLoadingStatus = "idle" | "loading" | "loaded" | "error";

interface AvatarContextValue {
  imageLoadingStatus: ImageLoadingStatus;
  onImageLoadingStatusChange: (status: ImageLoadingStatus) => void;
}

const AvatarContext = React.createContext<AvatarContextValue | null>(null);

// ── Size CVA ──────────────────────────────────────────────────────────────────
const avatarVariants = cva(
  "relative flex shrink-0 overflow-hidden rounded-full",
  {
    variants: {
      size: {
        xs: "h-6 w-6 text-[10px]",
        sm: "h-8 w-8 text-xs",
        default: "h-10 w-10 text-sm",
        lg: "h-14 w-14 text-base",
        xl: "h-20 w-20 text-lg",
      },
    },
    defaultVariants: { size: "default" },
  }
);

export interface AvatarProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof avatarVariants> {}

// ── Avatar root ────────────────────────────────────────────────────────────────
const Avatar = React.forwardRef<HTMLSpanElement, AvatarProps>(
  ({ className, size, ...props }, ref) => {
    const [imageLoadingStatus, setImageLoadingStatus] =
      React.useState<ImageLoadingStatus>("idle");

    const contextValue = React.useMemo<AvatarContextValue>(
      () => ({
        imageLoadingStatus,
        onImageLoadingStatusChange: setImageLoadingStatus,
      }),
      [imageLoadingStatus]
    );

    return (
      <AvatarContext.Provider value={contextValue}>
        <span
          ref={ref}
          className={cn(avatarVariants({ size }), className)}
          {...props}
        />
      </AvatarContext.Provider>
    );
  }
);
Avatar.displayName = "Avatar";

function useImageLoadingStatus(
  src: string | Blob | undefined,
  referrerPolicy?: React.HTMLAttributeReferrerPolicy | undefined,
  crossOrigin?: React.ImgHTMLAttributes<HTMLImageElement>["crossOrigin"]
): ImageLoadingStatus {
  const [loadingStatus, setLoadingStatus] =
    React.useState<ImageLoadingStatus>("idle");

  useIsoLayoutEffect(() => {
    if (!src || typeof src !== "string") {
      setLoadingStatus("error");
      return undefined;
    }

    let isMounted = true;
    const image = new window.Image();

    const updateStatus = (status: ImageLoadingStatus) => () => {
      if (!isMounted) return;
      setLoadingStatus(status);
    };

    setLoadingStatus("loading");
    image.onload = updateStatus("loaded");
    image.onerror = updateStatus("error");
    if (referrerPolicy) {
      image.referrerPolicy = referrerPolicy;
    }
    if (crossOrigin !== undefined) {
      image.crossOrigin = crossOrigin;
    }
    image.src = src;

    if (image.complete && image.naturalWidth > 0) {
      setLoadingStatus("loaded");
    }

    return () => {
      isMounted = false;
    };
  }, [src, referrerPolicy, crossOrigin]);

  return loadingStatus;
}

export interface AvatarImageProps
  extends React.ImgHTMLAttributes<HTMLImageElement> {
  /** Callback invoked when the image loading state transitions. */
  onLoadingStatusChange?: ((status: ImageLoadingStatus) => void) | undefined;
}

// ── AvatarImage ───────────────────────────────────────────────────────────────
const AvatarImage = React.forwardRef<HTMLImageElement, AvatarImageProps>(
  (
    {
      className,
      src,
      referrerPolicy,
      crossOrigin,
      onLoadingStatusChange,
      alt = "",
      ...props
    },
    ref
  ) => {
    const context = React.useContext(AvatarContext);
    const loadingStatus = useImageLoadingStatus(src, referrerPolicy, crossOrigin);
    const handleStatusChangeRef = React.useRef(onLoadingStatusChange);

    useIsoLayoutEffect(() => {
      handleStatusChangeRef.current = onLoadingStatusChange;
    }, [onLoadingStatusChange]);

    useIsoLayoutEffect(() => {
      if (loadingStatus !== "idle") {
        handleStatusChangeRef.current?.(loadingStatus);
        context?.onImageLoadingStatusChange(loadingStatus);
      }
    }, [loadingStatus, context]);

    if (loadingStatus !== "loaded") {
      return null;
    }

    return (
      <img
        ref={ref}
        src={src}
        alt={alt}
        referrerPolicy={referrerPolicy}
        crossOrigin={crossOrigin}
        className={cn("aspect-square h-full w-full object-cover", className)}
        {...props}
      />
    );
  }
);
AvatarImage.displayName = "AvatarImage";

export interface AvatarFallbackProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  /** Optional delay in milliseconds before rendering the fallback to avoid flash. */
  delayMs?: number | undefined;
}

// ── AvatarFallback ────────────────────────────────────────────────────────────
// Font-size inherits from the Avatar root's size token (text-xs → text-lg)
const AvatarFallback = React.forwardRef<HTMLSpanElement, AvatarFallbackProps>(
  ({ className, delayMs, ...props }, ref) => {
    const context = React.useContext(AvatarContext);
    const [canRender, setCanRender] = React.useState(
      delayMs === undefined || delayMs <= 0
    );

    React.useEffect(() => {
      if (delayMs === undefined || delayMs <= 0) {
        setCanRender(true);
        return undefined;
      }
      setCanRender(false);
      const timerId = window.setTimeout(() => setCanRender(true), delayMs);
      return () => window.clearTimeout(timerId);
    }, [delayMs]);

    if (!canRender || context?.imageLoadingStatus === "loaded") {
      return null;
    }

    return (
      <span
        ref={ref}
        className={cn(
          "flex h-full w-full items-center justify-center rounded-full",
          "bg-muted font-medium text-muted-foreground select-none",
          // Inherit font-size from parent Avatar size token
          "text-[1em]",
          className
        )}
        {...props}
      />
    );
  }
);
AvatarFallback.displayName = "AvatarFallback";

// ── AvatarGroup ───────────────────────────────────────────────────────────────
/**
 * AvatarGroup — Stacks multiple Avatar components with a ring gap so the
 * borders don't visually merge.
 *
 * @example
 * <AvatarGroup>
 *   <Avatar><AvatarImage src="..." /></Avatar>
 *   <Avatar><AvatarFallback>AB</AvatarFallback></Avatar>
 * </AvatarGroup>
 */
function AvatarGroup({
  className,
  max,
  children,
  ...props
}: React.ComponentProps<"div"> & { max?: number }) {
  const childArray = React.Children.toArray(children);
  const visible = max ? childArray.slice(0, max) : childArray;
  const overflow = max ? childArray.length - max : 0;

  return (
    <div
      className={cn(
        "flex items-center -space-x-2.5 rtl:space-x-reverse",
        className
      )}
      {...props}
    >
      {visible.map((child, i) =>
        React.isValidElement(child)
          ? React.cloneElement(
              child as React.ReactElement<Record<string, unknown>>,
              {
                key: i,
                className: cn(
                  (child as React.ReactElement<{ className?: string }>).props
                    .className,
                  // Ring creates a gap between overlapping avatars
                  "ring-2 ring-background"
                ),
              }
            )
          : child
      )}
      {overflow > 0 && (
        <div
          className={cn(
            avatarVariants({ size: "default" }),
            "ring-2 ring-background bg-muted text-muted-foreground",
            "flex items-center justify-center text-xs font-medium"
          )}
        >
          +{overflow}
        </div>
      )}
    </div>
  );
}

export { Avatar, AvatarImage, AvatarFallback, AvatarGroup, avatarVariants };

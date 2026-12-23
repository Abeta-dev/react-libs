"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Slot } from "../internal/slot";
import { cn } from "../lib/utils";

const MAX_TIMEOUT_MS = 2_147_483_647;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type ImageLoadingStatus = "idle" | "loading" | "loaded" | "error";

interface AvatarContextValue {
  imageLoadingStatus: ImageLoadingStatus;
  onImageLoadingStatusChange: (status: ImageLoadingStatus) => void;
}

const AvatarContext = React.createContext<AvatarContextValue | null>(null);

function useImageLoadingStatus(
  src: string | Blob | undefined,
  referrerPolicy: React.HTMLAttributeReferrerPolicy | undefined,
  crossOrigin: React.ImgHTMLAttributes<HTMLImageElement>["crossOrigin"]
): ImageLoadingStatus {
  const [loadingStatus, setLoadingStatus] =
    React.useState<ImageLoadingStatus>("idle");

  useIsomorphicLayoutEffect(() => {
    if (typeof src !== "string" || src.trim() === "") {
      setLoadingStatus("error");
      return;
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
    if (typeof crossOrigin === "string") {
      image.crossOrigin = crossOrigin;
    }
    image.src = src;

    if (image.complete && image.naturalWidth > 0) {
      setLoadingStatus("loaded");
    }

    return () => {
      isMounted = false;
      image.onload = null;
      image.onerror = null;
    };
  }, [src, referrerPolicy, crossOrigin]);

  return loadingStatus;
}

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
  extends React.ComponentPropsWithoutRef<"span">,
    VariantProps<typeof avatarVariants> {
  /** Render props onto the single child element instead of a `<span>`. */
  asChild?: boolean | undefined;
}

// ── Avatar root ────────────────────────────────────────────────────────────────
const Avatar = React.forwardRef<HTMLSpanElement, AvatarProps>(
  ({ className, size, asChild = false, ...props }, ref) => {
    const [imageLoadingStatus, setImageLoadingStatus] =
      React.useState<ImageLoadingStatus>("idle");

    const contextValue = React.useMemo<AvatarContextValue>(
      () => ({
        imageLoadingStatus,
        onImageLoadingStatusChange: setImageLoadingStatus,
      }),
      [imageLoadingStatus]
    );

    const Comp = asChild ? Slot : "span";

    return (
      <AvatarContext.Provider value={contextValue}>
        <Comp
          ref={ref}
          data-slot="avatar"
          className={cn(avatarVariants({ size }), className)}
          {...props}
        />
      </AvatarContext.Provider>
    );
  }
);
Avatar.displayName = "Avatar";

export interface AvatarImageProps
  extends React.ComponentPropsWithoutRef<"img"> {
  /** Callback invoked whenever the image loading status transitions. */
  onLoadingStatusChange?: ((status: ImageLoadingStatus) => void) | undefined;
  /** Render props onto the single child element instead of an `<img>`. */
  asChild?: boolean | undefined;
}

// ── AvatarImage ───────────────────────────────────────────────────────────────
const AvatarImage = React.forwardRef<HTMLImageElement, AvatarImageProps>(
  (
    {
      className,
      src,
      alt,
      referrerPolicy,
      crossOrigin,
      onLoadingStatusChange,
      asChild = false,
      ...props
    },
    ref
  ) => {
    const context = React.useContext(AvatarContext);
    const onContextStatusChange = context?.onImageLoadingStatusChange;
    const imageLoadingStatus = useImageLoadingStatus(
      src,
      referrerPolicy,
      crossOrigin
    );

    const onLoadingStatusChangeRef = React.useRef(onLoadingStatusChange);

    useIsomorphicLayoutEffect(() => {
      onLoadingStatusChangeRef.current = onLoadingStatusChange;
    });

    useIsomorphicLayoutEffect(() => {
      return () => {
        onContextStatusChange?.("idle");
      };
    }, [onContextStatusChange]);

    useIsomorphicLayoutEffect(() => {
      if (imageLoadingStatus !== "idle") {
        onLoadingStatusChangeRef.current?.(imageLoadingStatus);
        onContextStatusChange?.(imageLoadingStatus);
      }
    }, [imageLoadingStatus, onContextStatusChange]);

    if (imageLoadingStatus !== "loaded") {
      return null;
    }

    if (asChild) {
      return (
        <Slot
          ref={ref}
          data-slot="avatar-image"
          className={cn("aspect-square h-full w-full object-cover", className)}
          {...({
            ...(src !== undefined ? { src } : {}),
            ...(alt !== undefined ? { alt } : {}),
            ...(referrerPolicy !== undefined ? { referrerPolicy } : {}),
            ...(crossOrigin !== undefined ? { crossOrigin } : {}),
            ...props,
          } as React.ComponentPropsWithoutRef<typeof Slot>)}
        />
      );
    }

    return (
      <img
        ref={ref}
        data-slot="avatar-image"
        src={src}
        alt={alt ?? ""}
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
  extends React.ComponentPropsWithoutRef<"span"> {
  /** Delay in milliseconds before rendering the fallback while an image loads. */
  delayMs?: number | undefined;
  /** Render props onto the single child element instead of a `<span>`. */
  asChild?: boolean | undefined;
}

// ── AvatarFallback ────────────────────────────────────────────────────────────
// Font-size inherits from the Avatar root's size token (text-xs → text-lg)
const AvatarFallback = React.forwardRef<HTMLSpanElement, AvatarFallbackProps>(
  ({ className, delayMs, asChild = false, ...props }, ref) => {
    const context = React.useContext(AvatarContext);
    const hasValidDelay =
      typeof delayMs === "number" && Number.isFinite(delayMs) && delayMs > 0;
    const [canRender, setCanRender] = React.useState(!hasValidDelay);

    React.useEffect(() => {
      if (!hasValidDelay) {
        setCanRender(true);
        return;
      }

      setCanRender(false);
      const clampedDelay = Math.min(delayMs, MAX_TIMEOUT_MS);
      const timerId = window.setTimeout(() => {
        setCanRender(true);
      }, clampedDelay);

      return () => {
        window.clearTimeout(timerId);
      };
    }, [delayMs, hasValidDelay]);

    const imageLoadingStatus = context?.imageLoadingStatus ?? "idle";
    if (!canRender || imageLoadingStatus === "loaded") {
      return null;
    }

    const Comp = asChild ? Slot : "span";

    return (
      <Comp
        ref={ref}
        data-slot="avatar-fallback"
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

"use client";

import * as React from "react";
import { FolderSearch } from "lucide-react";
import { Button } from "../forms/button";
import { cn } from "../lib/utils";

export type EmptyStateAlign = "center" | "left";
export type EmptyStateHeadingLevel = "h2" | "h3" | "h4";

export interface EmptyStateProps {
  icon?: React.ReactNode | React.ComponentType<{ className?: string }>;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Custom action node slot (takes precedence over `actionLabel`/`onAction` when provided). */
  action?: React.ReactNode | undefined;
  actionLabel?: React.ReactNode;
  actionIcon?: React.ReactNode;
  onAction?: () => void;
  /** Content alignment (default: `"center"`). */
  align?: EmptyStateAlign | undefined;
  /** Heading element level for the title (default: `"h3"`). */
  headingAs?: EmptyStateHeadingLevel | undefined;
  bordered?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  actionLabel,
  actionIcon,
  onAction,
  align = "center",
  headingAs = "h3",
  bordered = true,
  className,
}: EmptyStateProps) {
  const renderIcon = () => {
    if (!icon) {
      return <FolderSearch aria-hidden="true" className="w-8 h-8 text-muted-foreground/60" />;
    }
    if (typeof icon === "function") {
      const IconComponent = icon as React.ComponentType<{ className?: string }>;
      return <IconComponent className="w-8 h-8 text-muted-foreground/60" />;
    }
    return icon;
  };

  const HeadingTag = headingAs;
  const isLeft = align === "left";

  return (
    <div
      data-align={align}
      className={cn(
        "flex flex-col py-16 px-6 rounded-xl",
        isLeft ? "items-start justify-start text-left" : "items-center justify-center text-center",
        bordered && "border-2 border-dashed border-border/60 bg-muted/20",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="flex items-center justify-center w-14 h-14 rounded-full bg-muted mb-4 text-muted-foreground"
      >
        {renderIcon()}
      </div>

      <HeadingTag className="text-base font-semibold text-foreground mb-1">{title}</HeadingTag>

      {description ? (
        <p className="text-sm text-muted-foreground max-w-sm mb-6 leading-relaxed">
          {description}
        </p>
      ) : null}

      {action ?? (
        actionLabel && onAction ? (
          <Button onClick={onAction} className="gap-2">
            {actionIcon}
            {actionLabel}
          </Button>
        ) : null
      )}
    </div>
  );
}

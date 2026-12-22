"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { Card } from "../layout/card";
import { Button } from "../forms/button";
import { cn } from "../lib/utils";

export interface ErrorStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode | undefined;
  actionLabel?: React.ReactNode | undefined;
  onAction?: (() => void) | undefined;
}

export function ErrorState({
  title,
  description,
  actionLabel,
  onAction,
  className,
  role = "alert",
  ...props
}: ErrorStateProps) {
  return (
    <Card
      role={role}
      className={cn("px-6 py-10 text-center", className)}
      {...props}
    >
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-foreground">
        {title}
      </h3>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          {description}
        </p>
      ) : null}
      {actionLabel && onAction ? (
        <Button type="button" className="mt-4" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Card>
  );
}

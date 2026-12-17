"use client";

import * as React from "react";
import { UserCheck, LogOut } from "lucide-react";
import { Button } from "../forms/button";
import { cn } from "../lib/utils";

/**
 * @deprecated Since v0.29.0 (scheduled removal in v1.0.0). Migrate to `ImpersonationBanner` from `@abeta.dev/auth`
 * which implements RFC 8693 impersonation claims, semantic design tokens, i18n `labels`, live expiry countdown,
 * and WCAG 2.2 AA touch targets. See `MIGRATION.md#upgrading-to-v0290`.
 */
export interface ImpersonationBannerProps extends React.HTMLAttributes<HTMLDivElement> {
  impersonatedUser: {
    name?: string;
    email?: string;
    role?: string;
    orgName?: string;
  };
  onEndImpersonation: () => void;
  isLoading?: boolean;
}

/**
 * @deprecated Since v0.29.0 (scheduled removal in v1.0.0). Migrate to `ImpersonationBanner` from `@abeta.dev/auth`.
 * See `MIGRATION.md#upgrading-to-v0290`.
 */
export function ImpersonationBanner({
  impersonatedUser,
  onEndImpersonation,
  isLoading = false,
  className,
  ...props
}: ImpersonationBannerProps) {
  return (
    <div
      role="alert"
      className={cn(
        "sticky top-0 z-50 flex items-center justify-between border-b border-warning/40 bg-warning px-4 py-2 text-warning-foreground shadow-md",
        className
      )}
      {...props}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <UserCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
        <p className="text-xs font-semibold truncate">
          Impersonating: <span className="underline">{impersonatedUser.name || impersonatedUser.email}</span>
          {impersonatedUser.role ? ` (${impersonatedUser.role})` : ""}
          {impersonatedUser.orgName ? ` • ${impersonatedUser.orgName}` : ""}
        </p>
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onEndImpersonation}
        disabled={isLoading}
        className="border-border bg-card text-foreground hover:bg-muted text-xs shrink-0 ml-3"
      >
        <LogOut aria-hidden="true" className="h-3 w-3 mr-1" />
        Exit Impersonation
      </Button>
    </div>
  );
}

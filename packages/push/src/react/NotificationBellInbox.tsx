'use client';

import * as React from 'react';
import { sanitizePushUrl } from '../support';
import type { NotificationInboxItem } from '../types';
import { useNotificationInbox, usePushClient } from './context';
import { usePopoverFocusTrap } from './popover-focus-trap';

export interface NotificationBellInboxLabels {
  /** Dynamic accessible label for the bell trigger button. */
  bellAriaLabel?: ((unreadCount: number) => string) | undefined;
  /** Accessible label for the inbox dialog panel (default: `'Notification Inbox'`). */
  panelAriaLabel?: string | undefined;
  /** Heading rendered at the top of the panel (default: `'Notifications'`). */
  heading?: string | undefined;
  /** Live SSE indicator badge text (default: `'Live'`). */
  liveBadge?: string | undefined;
  /** Action label to mark all notifications read (default: `'Mark all read'`). */
  markAllRead?: string | undefined;
  /** Action label to manually refresh notifications (default: `'Refresh'`). */
  refresh?: string | undefined;
  /** Accessible label for the close button inside the panel header (default: `'Close notifications'`). */
  close?: string | undefined;
  /** Loading status text while fetching initial items (default: `'Loading notifications…'`). */
  loading?: string | undefined;
  /** Empty state message when there are zero notifications. */
  empty?: string | undefined;
}

export interface NotificationBellInboxProps {
  /** Custom navigation callback invoked when clicking a notification item. Receives a sanitized relative path. */
  onNavigate?: ((safePath: string, item: NotificationInboxItem) => void) | undefined;
  /** Enable real-time SSE stream (`/api/v1/notifications/stream`). Default: `true`. */
  enableStream?: boolean | undefined;
  /** Maximum inbox items displayed in the dropdown panel. Default: `25`. */
  limit?: number | undefined;
  /** Optional multi-tenant / multi-user scope for cross-tab leader-elected SSE fan-out. */
  channelScope?: string | undefined;
  /** Automatically reconcile inbox items via REST when SSE reconnects (default: `true`). */
  reconcileOnReconnect?: boolean | undefined;
  /** Optional callback invoked when the live SSE stream reconnects after a drop or timeout. */
  onReconnect?: (() => void) | undefined;
  /** Optional full i18n label map for all visible copy and ARIA labels. */
  labels?: NotificationBellInboxLabels | undefined;
  /** Optional wrapper class name. */
  className?: string | undefined;
}

function formatDefaultBellLabel(unreadCount: number): string {
  return unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications (no unread)';
}

function resolveInboxLabels(labels: NotificationBellInboxLabels | undefined, unreadCount: number) {
  return {
    bellAriaLabel: labels?.bellAriaLabel
      ? labels.bellAriaLabel(unreadCount)
      : formatDefaultBellLabel(unreadCount),
    panelAriaLabel: labels?.panelAriaLabel ?? 'Notification Inbox',
    heading: labels?.heading ?? 'Notifications',
    liveBadge: labels?.liveBadge ?? 'Live',
    markAllRead: labels?.markAllRead ?? 'Mark all read',
    refresh: labels?.refresh ?? 'Refresh',
    close: labels?.close ?? 'Close notifications',
    loading: labels?.loading ?? 'Loading notifications…',
    empty: labels?.empty ?? 'You are all caught up. No notifications yet.',
  };
}

interface InboxItemsBodyProps {
  items: NotificationInboxItem[];
  isLoading: boolean;
  loadingLabel: string;
  emptyLabel: string;
  onSelect: (item: NotificationInboxItem) => void;
}

function InboxItemsBody({
  items,
  isLoading,
  loadingLabel,
  emptyLabel,
  onSelect,
}: InboxItemsBodyProps) {
  if (isLoading && items.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-xs text-muted-foreground">{loadingLabel}</p>
    );
  }
  if (!isLoading && items.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-xs text-muted-foreground">{emptyLabel}</p>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onSelect(item)}
            className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${
              item.read ? 'opacity-75' : 'bg-primary/5'
            }`}
          >
            <span
              aria-hidden="true"
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                item.read ? 'bg-transparent' : 'bg-primary'
              }`}
            />
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="block truncate text-sm font-medium text-foreground">
                {item.title}
              </span>
              <span className="block text-xs text-muted-foreground">{item.body}</span>
              <span className="block text-[11px] uppercase tracking-wide text-muted-foreground">
                {item.category}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface InboxHeaderProps {
  heading: string;
  liveBadge: string;
  markAllReadLabel: string;
  refreshLabel: string;
  closeLabel: string;
  isStreamConnected: boolean;
  unreadCount: number;
  onMarkAllRead: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

function InboxHeader({
  heading,
  liveBadge,
  markAllReadLabel,
  refreshLabel,
  closeLabel,
  isStreamConnected,
  unreadCount,
  onMarkAllRead,
  onRefresh,
  onClose,
}: InboxHeaderProps) {
  return (
    <header className="flex items-center justify-between border-b border-border px-4 py-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold text-foreground">{heading}</h2>
        {isStreamConnected && (
          <span
            data-slot="inbox-live-badge"
            className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
          >
            {liveBadge}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex min-h-11 sm:min-h-8 items-center rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-muted/60 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {markAllReadLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex min-h-11 sm:min-h-8 items-center rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {refreshLabel}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
    </header>
  );
}

interface BellTriggerButtonProps {
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  open: boolean;
  panelId: string;
  ariaLabel: string;
  unreadCount: number;
  onToggle: () => void;
}

function BellTriggerButton({
  triggerRef,
  open,
  panelId,
  ariaLabel,
  unreadCount,
  onToggle,
}: BellTriggerButtonProps) {
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={ariaLabel}
        onClick={onToggle}
        className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-background px-2.5 text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {ariaLabel}
      </span>
    </>
  );
}

/**
 * Accessible Notification Bell button with sibling `sr-only` live unread announcement
 * (`role="status"` + `aria-live="polite"`), keyboard focus-trapped popover inbox dialog
 * with `Escape` dismiss and focus restoration, durable REST + SSE synchronization,
 * mobile `>= 44px` action targets, and full optional `labels` i18n customization.
 */
export function NotificationBellInbox({
  onNavigate,
  enableStream = true,
  limit = 25,
  channelScope,
  reconcileOnReconnect,
  onReconnect,
  labels,
  className = '',
}: NotificationBellInboxProps) {
  const client = usePushClient();
  const { items, unreadCount, isLoading, isStreamConnected, error, markRead, markAllRead, refresh } =
    useNotificationInbox({
      enableStream,
      limit,
      channelScope,
      reconcileOnReconnect,
      onReconnect,
    });

  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const suppressRestoreFocusRef = React.useRef(false);

  const closePanel = React.useCallback(() => setOpen(false), []);
  usePopoverFocusTrap(open, containerRef, panelRef, triggerRef, closePanel, {
    suppressRestoreFocusRef,
  });

  const copy = resolveInboxLabels(labels, unreadCount);

  const handleSelectItem = (item: NotificationInboxItem) => {
    if (!item.read) void markRead([item.id]);
    void client.recordReceipt(item.event_id, 'clicked').catch(() => undefined);
    const safePath = sanitizePushUrl(item.click_path);
    suppressRestoreFocusRef.current = true;
    setOpen(false);
    if (onNavigate) onNavigate(safePath, item);
    else if (typeof window !== 'undefined' && safePath !== '/') window.location.assign(safePath);
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`.trim()}>
      <BellTriggerButton
        triggerRef={triggerRef}
        open={open}
        panelId={panelId}
        ariaLabel={copy.bellAriaLabel}
        unreadCount={unreadCount}
        onToggle={() => setOpen((prev) => !prev)}
      />

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label={copy.panelAriaLabel}
          tabIndex={-1}
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg focus-visible:outline-none sm:w-96"
        >
          <InboxHeader
            heading={copy.heading}
            liveBadge={copy.liveBadge}
            markAllReadLabel={copy.markAllRead}
            refreshLabel={copy.refresh}
            closeLabel={copy.close}
            isStreamConnected={isStreamConnected}
            unreadCount={unreadCount}
            onMarkAllRead={() => void markAllRead()}
            onRefresh={() => void refresh()}
            onClose={closePanel}
          />
          {error && (
            <div role="alert" className="border-b border-border bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {error}
            </div>
          )}
          <div className="max-h-96 overflow-y-auto">
            <InboxItemsBody
              items={items}
              isLoading={isLoading}
              loadingLabel={copy.loading}
              emptyLabel={copy.empty}
              onSelect={handleSelectItem}
            />
          </div>
        </div>
      )}
    </div>
  );
}

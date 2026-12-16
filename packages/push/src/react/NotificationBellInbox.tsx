'use client';

import * as React from 'react';
import { sanitizePushUrl } from '../support';
import type { NotificationInboxItem } from '../types';
import { useNotificationInbox, usePushClient } from './context';

export interface NotificationBellInboxProps {
  /** Custom navigation callback invoked when clicking a notification item. Receives a sanitized relative path. */
  onNavigate?: (safePath: string, item: NotificationInboxItem) => void;
  /** Enable real-time SSE stream (`/api/v1/notifications/stream`). Default: `true`. */
  enableStream?: boolean;
  /** Maximum inbox items displayed in the dropdown panel. Default: `25`. */
  limit?: number;
  /** Optional wrapper class name. */
  className?: string;
}

/**
 * Accessible Notification Bell button with live unread counter (`aria-live="polite"`)
 * and durable Notification Inbox panel backed by REST + SSE.
 */
export function NotificationBellInbox({
  onNavigate,
  enableStream = true,
  limit = 25,
  className = '',
}: NotificationBellInboxProps) {
  const client = usePushClient();
  const { items, unreadCount, isLoading, isStreamConnected, error, markRead, markAllRead, refresh } =
    useNotificationInbox({ enableStream, limit });

  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const handleSelectItem = async (item: NotificationInboxItem) => {
    if (!item.read) {
      void markRead([item.id]);
    }
    void client.recordReceipt(item.event_id, 'clicked').catch(() => undefined);
    const safePath = sanitizePushUrl(item.click_path);
    setOpen(false);
    if (onNavigate) {
      onNavigate(safePath, item);
    } else if (typeof window !== 'undefined' && safePath !== '/') {
      window.location.assign(safePath);
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`.trim()}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : 'Notifications (no unread)'
        }
        onClick={() => setOpen((prev) => !prev)}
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
        <span
          aria-live="polite"
          className={
            unreadCount > 0
              ? 'absolute -top-1 -right-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground'
              : 'sr-only'
          }
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      </button>

      {open && (
        <section
          id={panelId}
          aria-label="Notification Inbox"
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg sm:w-96"
        >
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
              {isStreamConnected && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  Live
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => void refresh()}
                className="text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Refresh
              </button>
            </div>
          </header>

          {error && (
            <div role="alert" className="border-b border-border bg-destructive/10 px-4 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="max-h-96 overflow-y-auto">
            {isLoading && items.length === 0 && (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                Loading notifications…
              </p>
            )}
            {!isLoading && items.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                You are all caught up. No notifications yet.
              </p>
            )}
            {items.length > 0 && (
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void handleSelectItem(item)}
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
                        <span className="block text-xs text-muted-foreground">
                          {item.body}
                        </span>
                        <span className="block text-[11px] uppercase tracking-wide text-muted-foreground">
                          {item.category}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

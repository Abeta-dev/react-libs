'use client';

import * as React from 'react';
import { useWebPush } from './context';

export interface NotificationCategoryMeta {
  key: string;
  label: string;
  description: string;
  locked?: boolean;
}

const DEFAULT_CATEGORY_META: NotificationCategoryMeta[] = [
  {
    key: 'orders',
    label: 'Orders & Delivery',
    description: 'Live dispatch updates, rider arrival, and fulfillment milestones.',
  },
  {
    key: 'payments',
    label: 'Payments & Billing',
    description: 'Settlement receipts, payout confirmations, and invoice reminders.',
  },
  {
    key: 'security',
    label: 'Security Alerts',
    description: 'Sign-ins, password resets, and suspicious activity (always enabled).',
    locked: true,
  },
  {
    key: 'messages',
    label: 'Direct Messages',
    description: 'Support replies, match alerts, and team mentions.',
  },
  {
    key: 'promotions',
    label: 'Offers & Promotions',
    description: 'Optional deals, seasonal discounts, and loyalty bonuses.',
  },
];

export interface NotificationPreferencesCardProps {
  /** Override category metadata labels and descriptions. */
  categories?: NotificationCategoryMeta[];
  /** Optional class name. */
  className?: string;
}

/**
 * Accessible push & inbox preferences card controlling device subscription,
 * per-category opt-in toggles (with locked security alerts), and quiet-hours deferral.
 */
export function NotificationPreferencesCard({
  categories = DEFAULT_CATEGORY_META,
  className = '',
}: NotificationPreferencesCardProps) {
  const {
    isSubscribed,
    isBusy,
    preferences,
    subscribe,
    unsubscribe,
    updatePreferences,
    error,
  } = useWebPush();
  const [saving, setSaving] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const headingId = React.useId();
  const quietStartId = React.useId();
  const quietEndId = React.useId();

  const toggleCategory = async (key: string, nextValue: boolean) => {
    setSaving(true);
    setLocalError(null);
    try {
      await updatePreferences({ categories: { [key]: nextValue } });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save category preference.');
    } finally {
      setSaving(false);
    }
  };

  const toggleQuietHours = async (enabled: boolean) => {
    setSaving(true);
    setLocalError(null);
    try {
      await updatePreferences({ quiet_hours_enabled: enabled });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save quiet-hours setting.');
    } finally {
      setSaving(false);
    }
  };

  const updateQuietHourBound = async (field: 'quiet_hours_start' | 'quiet_hours_end', raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 23) return;
    setSaving(true);
    setLocalError(null);
    try {
      await updatePreferences({ [field]: parsed });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to update quiet-hours window.');
    } finally {
      setSaving(false);
    }
  };

  const activeError = localError ?? error;
  let deviceToggleLabel = 'Enable push on this device';
  if (isBusy) {
    deviceToggleLabel = 'Updating…';
  } else if (isSubscribed) {
    deviceToggleLabel = 'Disable on this device';
  }

  const handleToggleDevice = () => {
    const task = isSubscribed ? unsubscribe() : subscribe();
    task.catch(() => undefined);
  };

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 id={headingId} className="text-base font-semibold text-foreground">
            Notification Preferences
          </h2>
          <p className="text-xs text-muted-foreground">
            Manage push delivery on this device, alert categories, and quiet hours.
          </p>
        </div>
        <button
          type="button"
          disabled={isBusy}
          aria-busy={isBusy}
          onClick={handleToggleDevice}
          className={`min-h-10 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
            isSubscribed
              ? 'border border-border bg-background text-foreground hover:bg-muted'
              : 'bg-primary text-primary-foreground hover:opacity-90'
          }`}
        >
          {deviceToggleLabel}
        </button>
      </div>

      {activeError && (
        <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
          {activeError}
        </p>
      )}

      <ul className="divide-y divide-border pt-2" aria-label="Notification categories">
        {categories.map((cat) => {
          const checked = cat.locked ? true : Boolean(preferences?.categories?.[cat.key] ?? cat.key !== 'promotions');
          return (
            <li key={cat.key} className="flex items-center justify-between gap-4 py-3">
              <div className="space-y-0.5">
                <span className="text-sm font-medium text-foreground">{cat.label}</span>
                <p className="text-xs text-muted-foreground">{cat.description}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={cat.label}
                disabled={cat.locked || saving}
                onClick={() => void toggleCategory(cat.key, !checked)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  checked ? 'bg-primary' : 'bg-muted'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 rounded-full bg-background shadow-sm transition-transform ${
                    checked ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <span className="text-sm font-medium text-foreground">Quiet Hours</span>
            <p className="text-xs text-muted-foreground">
              Defer non-urgent push notifications overnight ({preferences?.timezone ?? 'UTC'}). High-priority and security alerts still deliver immediately.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(preferences?.quiet_hours_enabled)}
            aria-label="Enable quiet hours"
            disabled={saving}
            onClick={() => void toggleQuietHours(!preferences?.quiet_hours_enabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              preferences?.quiet_hours_enabled ? 'bg-primary' : 'bg-muted'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 rounded-full bg-background shadow-sm transition-transform ${
                preferences?.quiet_hours_enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {preferences?.quiet_hours_enabled && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label htmlFor={quietStartId} className="flex flex-col gap-1 text-xs font-medium text-foreground">
              Start hour (0–23)
              <input
                id={quietStartId}
                type="number"
                min={0}
                max={23}
                value={preferences.quiet_hours_start}
                disabled={saving}
                onChange={(e) => void updateQuietHourBound('quiet_hours_start', e.target.value)}
                className="min-h-10 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
            </label>
            <label htmlFor={quietEndId} className="flex flex-col gap-1 text-xs font-medium text-foreground">
              End hour (0–23)
              <input
                id={quietEndId}
                type="number"
                min={0}
                max={23}
                value={preferences.quiet_hours_end}
                disabled={saving}
                onChange={(e) => void updateQuietHourBound('quiet_hours_end', e.target.value)}
                className="min-h-10 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
            </label>
          </div>
        )}
      </div>
    </section>
  );
}

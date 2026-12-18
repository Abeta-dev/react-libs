'use client';

import * as React from 'react';
import { useWebPush } from './context';

export interface NotificationCategoryMeta {
  key: string;
  label: string;
  description: string;
  locked?: boolean | undefined;
}

export interface NotificationPreferencesCardLabels {
  /** Card heading (default: `'Notification Preferences'`). */
  heading?: string | undefined;
  /** Subtitle beneath the heading. */
  description?: string | undefined;
  /** Button label when device push is disabled. */
  enableDevice?: string | undefined;
  /** Button label when device push is active. */
  disableDevice?: string | undefined;
  /** Button label while toggling device subscription. */
  updatingDevice?: string | undefined;
  /** Accessible `aria-label` on the category switch list. */
  categoriesAriaLabel?: string | undefined;
  /** Quiet-hours section heading (default: `'Quiet Hours'`). */
  quietHoursHeading?: string | undefined;
  /** Quiet-hours description formatter receiving the user's IANA timezone string. */
  quietHoursDescription?: ((timezone: string) => string) | undefined;
  /** Accessible `aria-label` on the quiet-hours switch. */
  quietHoursToggleAriaLabel?: string | undefined;
  /** Label for the quiet-hours start hour input (default: `'Start hour (0–23)'`). */
  quietStartLabel?: string | undefined;
  /** Label for the quiet-hours end hour input (default: `'End hour (0–23)'`). */
  quietEndLabel?: string | undefined;
  /** Fallback error text when saving a category toggle fails. */
  categorySaveError?: string | undefined;
  /** Fallback error text when saving the quiet-hours toggle fails. */
  quietHoursSaveError?: string | undefined;
  /** Fallback error text when saving quiet-hours bounds fails. */
  quietWindowSaveError?: string | undefined;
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
  categories?: NotificationCategoryMeta[] | undefined;
  /** Optional full i18n label map for all card copy, controls, and fallback error messages. */
  labels?: NotificationPreferencesCardLabels | undefined;
  /** Optional class name. */
  className?: string | undefined;
}

function resolvePreferencesLabels(labels: NotificationPreferencesCardLabels | undefined, timezone: string) {
  return {
    heading: labels?.heading ?? 'Notification Preferences',
    description:
      labels?.description ??
      'Manage push delivery on this device, alert categories, and quiet hours.',
    enableDevice: labels?.enableDevice ?? 'Enable push on this device',
    disableDevice: labels?.disableDevice ?? 'Disable on this device',
    updatingDevice: labels?.updatingDevice ?? 'Updating…',
    categoriesAriaLabel: labels?.categoriesAriaLabel ?? 'Notification categories',
    quietHoursHeading: labels?.quietHoursHeading ?? 'Quiet Hours',
    quietHoursDescription: labels?.quietHoursDescription
      ? labels.quietHoursDescription(timezone)
      : `Defer non-urgent push notifications overnight (${timezone}). High-priority and security alerts still deliver immediately.`,
    quietHoursToggleAriaLabel: labels?.quietHoursToggleAriaLabel ?? 'Enable quiet hours',
    quietStartLabel: labels?.quietStartLabel ?? 'Start hour (0–23)',
    quietEndLabel: labels?.quietEndLabel ?? 'End hour (0–23)',
    categorySaveError: labels?.categorySaveError ?? 'Unable to save category preference.',
    quietHoursSaveError: labels?.quietHoursSaveError ?? 'Unable to save quiet-hours setting.',
    quietWindowSaveError: labels?.quietWindowSaveError ?? 'Unable to update quiet-hours window.',
  };
}

type QuietHourField = 'quiet_hours_start' | 'quiet_hours_end';

interface QuietHoursSectionProps {
  enabled: boolean;
  startHour: number;
  endHour: number;
  saving: boolean;
  heading: string;
  description: string;
  toggleAriaLabel: string;
  startLabel: string;
  endLabel: string;
  onToggle: (next: boolean) => void;
  onBoundChange: (field: QuietHourField, raw: string) => Promise<boolean>;
}

const SWITCH_TOUCH_HITBOX_CLASS =
  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-[''] sm:after:inset-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface QuietHourInputProps {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onFocus: () => void;
  onChange: (next: string) => void;
  onCommit: () => void;
}

function QuietHourInput({ id, label, value, disabled, onFocus, onChange, onCommit }: QuietHourInputProps) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs font-medium text-foreground">
      {label}
      <input
        id={id}
        type="number"
        min={0}
        max={23}
        value={value}
        disabled={disabled}
        onFocus={onFocus}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit();
          }
        }}
        className="min-h-11 sm:min-h-10 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
    </label>
  );
}

function useQuietHourDrafts(
  startHour: number,
  endHour: number,
  onBoundChange: (field: QuietHourField, raw: string) => Promise<boolean>
) {
  const [startDraft, setStartDraft] = React.useState<string>(() => String(startHour));
  const [endDraft, setEndDraft] = React.useState<string>(() => String(endHour));
  const editingFieldRef = React.useRef<QuietHourField | null>(null);
  const startHourRef = React.useRef<number>(startHour);
  const endHourRef = React.useRef<number>(endHour);
  const mountedRef = React.useRef<boolean>(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    startHourRef.current = startHour;
    if (editingFieldRef.current !== 'quiet_hours_start') setStartDraft(String(startHour));
  }, [startHour]);

  React.useEffect(() => {
    endHourRef.current = endHour;
    if (editingFieldRef.current !== 'quiet_hours_end') setEndDraft(String(endHour));
  }, [endHour]);

  const commitDraft = async (
    field: QuietHourField,
    draft: string,
    persistedRef: React.RefObject<number>,
    setDraft: React.Dispatch<React.SetStateAction<string>>
  ) => {
    if (editingFieldRef.current === field) editingFieldRef.current = null;
    const persisted = persistedRef.current;
    const trimmed = draft.trim();
    const parsed = Number.parseInt(trimmed, 10);
    if (!/^\d{1,2}$/.test(trimmed) || Number.isNaN(parsed) || parsed < 0 || parsed > 23) {
      setDraft(String(persisted));
      return;
    }
    setDraft(String(parsed));
    if (parsed !== persisted) {
      const ok = await onBoundChange(field, String(parsed));
      if (!ok && mountedRef.current && editingFieldRef.current !== field) {
        setDraft(String(persistedRef.current));
      }
    }
  };

  return { startDraft, endDraft, setStartDraft, setEndDraft, editingFieldRef, startHourRef, endHourRef, commitDraft };
}

function QuietHoursSection({
  enabled,
  startHour,
  endHour,
  saving,
  heading,
  description,
  toggleAriaLabel,
  startLabel,
  endLabel,
  onToggle,
  onBoundChange,
}: QuietHoursSectionProps) {
  const quietStartId = React.useId();
  const quietEndId = React.useId();
  const { startDraft, endDraft, setStartDraft, setEndDraft, editingFieldRef, startHourRef, endHourRef, commitDraft } =
    useQuietHourDrafts(startHour, endHour, onBoundChange);

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <span className="text-sm font-medium text-foreground">{heading}</span>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={toggleAriaLabel}
          disabled={saving}
          onClick={() => onToggle(!enabled)}
          className={`${SWITCH_TOUCH_HITBOX_CLASS} ${enabled ? 'bg-primary' : 'bg-muted'}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-4 w-4 rounded-full bg-background shadow-sm transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <QuietHourInput
            id={quietStartId}
            label={startLabel}
            value={startDraft}
            disabled={saving}
            onFocus={() => { editingFieldRef.current = 'quiet_hours_start'; }}
            onChange={(val) => {
              editingFieldRef.current = 'quiet_hours_start';
              setStartDraft(val);
            }}
            onCommit={() => void commitDraft('quiet_hours_start', startDraft, startHourRef, setStartDraft)}
          />
          <QuietHourInput
            id={quietEndId}
            label={endLabel}
            value={endDraft}
            disabled={saving}
            onFocus={() => { editingFieldRef.current = 'quiet_hours_end'; }}
            onChange={(val) => {
              editingFieldRef.current = 'quiet_hours_end';
              setEndDraft(val);
            }}
            onCommit={() => void commitDraft('quiet_hours_end', endDraft, endHourRef, setEndDraft)}
          />
        </div>
      )}
    </div>
  );
}

interface CategorySwitchListProps {
  categories: NotificationCategoryMeta[];
  categoryStates: Record<string, boolean> | undefined;
  ariaLabel: string;
  saving: boolean;
  onToggle: (key: string, nextValue: boolean) => void;
}

function CategorySwitchList({
  categories,
  categoryStates,
  ariaLabel,
  saving,
  onToggle,
}: CategorySwitchListProps) {
  return (
    <ul className="divide-y divide-border pt-2" aria-label={ariaLabel}>
      {categories.map((cat) => {
        const stored = categoryStates ? Object.getOwnPropertyDescriptor(categoryStates, cat.key)?.value : undefined;
        const checked = cat.locked ? true : Boolean(stored ?? cat.key !== 'promotions');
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
              onClick={() => onToggle(cat.key, !checked)}
              className={`${SWITCH_TOUCH_HITBOX_CLASS} disabled:cursor-not-allowed ${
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
  );
}

function useSerializedPreferencePatch(
  updatePreferences: ReturnType<typeof useWebPush>['updatePreferences']
) {
  const [saving, setSaving] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const patchQueueRef = React.useRef<Promise<unknown>>(Promise.resolve());
  const pendingPatchesRef = React.useRef<number>(0);

  const runPreferencePatch = React.useCallback(
    (patch: Parameters<typeof updatePreferences>[0], fallbackError: string): Promise<boolean> => {
      pendingPatchesRef.current += 1;
      setSaving(true);
      setLocalError(null);

      const nextOp = patchQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          try {
            await updatePreferences(patch);
            return true;
          } catch (err) {
            setLocalError(err instanceof Error ? err.message : fallbackError);
            return false;
          } finally {
            pendingPatchesRef.current = Math.max(0, pendingPatchesRef.current - 1);
            if (pendingPatchesRef.current === 0) setSaving(false);
          }
        });
      patchQueueRef.current = nextOp;
      return nextOp;
    },
    [updatePreferences]
  );

  return { saving, localError, runPreferencePatch };
}

/**
 * Accessible push & inbox preferences card controlling device subscription,
 * per-category opt-in toggles (with locked security alerts), serialized quiet-hours
 * deferral (preserving active typing across refreshes and reverting drafts on failed
 * PATCH requests), mobile `>= 44px` touch targets, and full optional `labels` i18n.
 */
export function NotificationPreferencesCard({
  categories = DEFAULT_CATEGORY_META,
  labels,
  className = '',
}: NotificationPreferencesCardProps) {
  const { isSubscribed, isBusy, preferences, subscribe, unsubscribe, updatePreferences, error } = useWebPush();
  const { saving, localError, runPreferencePatch } = useSerializedPreferencePatch(updatePreferences);
  const headingId = React.useId();

  const copy = resolvePreferencesLabels(labels, preferences?.timezone ?? 'UTC');

  const updateQuietHourBound = React.useCallback(
    (field: QuietHourField, raw: string): Promise<boolean> => {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 23) return Promise.resolve(false);
      return runPreferencePatch({ [field]: parsed }, copy.quietWindowSaveError);
    },
    [copy.quietWindowSaveError, runPreferencePatch]
  );

  const activeError = localError ?? error;
  let deviceToggleLabel = copy.enableDevice;
  if (isBusy) deviceToggleLabel = copy.updatingDevice;
  else if (isSubscribed) deviceToggleLabel = copy.disableDevice;

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 id={headingId} className="text-base font-semibold text-foreground">
            {copy.heading}
          </h2>
          <p className="text-xs text-muted-foreground">{copy.description}</p>
        </div>
        <button
          type="button"
          disabled={isBusy}
          aria-busy={isBusy || undefined}
          onClick={() => void (isSubscribed ? unsubscribe() : subscribe()).catch(() => undefined)}
          className={`min-h-11 sm:min-h-10 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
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

      <CategorySwitchList
        categories={categories}
        categoryStates={preferences?.categories}
        ariaLabel={copy.categoriesAriaLabel}
        saving={saving}
        onToggle={(key, nextValue) =>
          void runPreferencePatch({ categories: { [key]: nextValue } }, copy.categorySaveError)
        }
      />

      <QuietHoursSection
        enabled={Boolean(preferences?.quiet_hours_enabled)}
        startHour={preferences?.quiet_hours_start ?? 22}
        endHour={preferences?.quiet_hours_end ?? 8}
        saving={saving}
        heading={copy.quietHoursHeading}
        description={copy.quietHoursDescription}
        toggleAriaLabel={copy.quietHoursToggleAriaLabel}
        startLabel={copy.quietStartLabel}
        endLabel={copy.quietEndLabel}
        onToggle={(next) => void runPreferencePatch({ quiet_hours_enabled: next }, copy.quietHoursSaveError)}
        onBoundChange={updateQuietHourBound}
      />
    </section>
  );
}

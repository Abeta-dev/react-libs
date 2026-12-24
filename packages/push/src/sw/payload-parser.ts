import type { NotificationAction, PushPayload, PushPriority } from '../types';
import {
  FORBIDDEN_ACTION_KEYS,
  sanitizeClickPath,
  sanitizeNotificationAssetUrl,
} from './scope-security';
import type { SwPushEventLike } from './sw-relay';

export interface ParsePushPayloadOptions {
  /** Allowed same-origin URL origin for normalizing absolute same-origin click URLs. */
  origin?: string | undefined;
  /** Optional fallback click path used when payload click URLs are missing or unsafe. */
  defaultClickPath?: string | undefined;
  /** Optional Service Worker scope path (e.g. `'/admin/'`) used to confine click paths. */
  scopePath?: string | undefined;
}

interface EnvelopeSections {
  raw: Record<string, unknown>;
  notification: Record<string, unknown> | undefined;
  data: Record<string, unknown> | undefined;
  fcmOptions: Record<string, unknown> | undefined;
}

const VALID_PRIORITIES = new Set<PushPriority>(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);
const DIGITS_ONLY_RE = /^\d+$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readOwnProp(record: Record<string, unknown> | undefined, key: string): unknown {
  if (
    !record ||
    FORBIDDEN_ACTION_KEYS.has(key) ||
    !Object.prototype.hasOwnProperty.call(record, key)
  ) {
    return undefined;
  }
  return Object.getOwnPropertyDescriptor(record, key)?.value;
}

function readStringProp(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const val = readOwnProp(record, key);
  return typeof val === 'string' ? val : undefined;
}

function readNonEmptyStringProp(
  record: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const val = readStringProp(record, key);
  return val !== undefined && val.trim().length > 0 ? val : undefined;
}

function pickFirstString(
  sources: ReadonlyArray<readonly [Record<string, unknown> | undefined, string]>,
  nonEmpty: boolean,
): string | undefined {
  for (const [record, key] of sources) {
    const val = nonEmpty ? readNonEmptyStringProp(record, key) : readStringProp(record, key);
    if (val !== undefined) return val;
  }
  return undefined;
}

function pickFirstSafeAssetUrl(candidates: ReadonlyArray<unknown>): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const safe = sanitizeNotificationAssetUrl(candidate);
    if (safe) return safe;
  }
  return undefined;
}

function pickFirstSafeClickPath(
  candidates: ReadonlyArray<unknown>,
  origin: string,
  scopePath: string | undefined,
): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const safe = sanitizeClickPath(candidate, origin, '', scopePath);
    if (safe) return safe;
  }
  return undefined;
}

function parseSingleBadgeCount(candidate: unknown): number | undefined {
  if (typeof candidate === 'number') {
    return Number.isFinite(candidate) && candidate >= 0 ? Math.floor(candidate) : undefined;
  }
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!DIGITS_ONLY_RE.test(trimmed)) return undefined;
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

function parseBadgeCount(candidates: ReadonlyArray<unknown>): number | undefined {
  for (const candidate of candidates) {
    const parsed = parseSingleBadgeCount(candidate);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function parsePriority(candidates: ReadonlyArray<unknown>): PushPriority | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && VALID_PRIORITIES.has(candidate as PushPriority)) {
      return candidate as PushPriority;
    }
  }
  return undefined;
}

function parseStringDataRecord(
  data: Record<string, unknown> | undefined,
): Record<string, string> | undefined {
  if (!data) return undefined;
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(data)) {
    if (!FORBIDDEN_ACTION_KEYS.has(key) && typeof value === 'string') {
      entries.push([key, value]);
    }
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function parseActions(rawActions: unknown, dataActions: unknown): NotificationAction[] | undefined {
  if (Array.isArray(rawActions)) {
    return rawActions as NotificationAction[];
  }
  if (typeof dataActions === 'string' && dataActions.trim().startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(dataActions);
      if (Array.isArray(parsed)) {
        return parsed as NotificationAction[];
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

const RECOGNIZED_DATA_KEYS = [
  'title',
  'body',
  'notificationId',
  'event_id',
  'clickPath',
  'click_path',
] as const;

function hasRecognizedDataFields(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  return RECOGNIZED_DATA_KEYS.some((key) => typeof readOwnProp(data, key) === 'string');
}

function resolveFcmOptions(raw: Record<string, unknown>): Record<string, unknown> | undefined {
  const camel = readOwnProp(raw, 'fcmOptions');
  if (isPlainRecord(camel)) return camel;
  const snake = readOwnProp(raw, 'fcm_options');
  return isPlainRecord(snake) ? snake : undefined;
}

function extractSections(raw: Record<string, unknown>): EnvelopeSections | null {
  const rawNotification = readOwnProp(raw, 'notification');
  const notification = isPlainRecord(rawNotification) ? rawNotification : undefined;
  const rawData = readOwnProp(raw, 'data');
  const data = isPlainRecord(rawData) ? rawData : undefined;
  const fcmOptions = resolveFcmOptions(raw);
  const hasFlatTitle = typeof readOwnProp(raw, 'title') === 'string';
  if (!hasFlatTitle && !notification && !fcmOptions && !hasRecognizedDataFields(data)) {
    return null;
  }
  return { raw, notification, data, fcmOptions };
}

type NullablePushPayloadFields = { [K in keyof PushPayload]?: PushPayload[K] | undefined };

function assignOptionalFields(
  target: PushPayload,
  fields: NullablePushPayloadFields,
): PushPayload {
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      Object.defineProperty(target, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return target;
}

function extractEnvelopeMediaAndClick(
  sections: EnvelopeSections,
  options?: ParsePushPayloadOptions,
): NullablePushPayloadFields {
  const { raw, notification, data, fcmOptions } = sections;
  const origin = options?.origin ?? '';
  const scopePath = options?.scopePath;
  const iconUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'iconUrl'),
    readOwnProp(notification, 'icon'),
    readOwnProp(data, 'iconUrl'),
    readOwnProp(data, 'icon_url'),
    readOwnProp(data, 'icon'),
  ]);
  const badgeUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'badgeUrl'),
    readOwnProp(notification, 'badge'),
    readOwnProp(data, 'badgeUrl'),
    readOwnProp(data, 'badge_url'),
    readOwnProp(data, 'badge'),
  ]);
  const imageUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'imageUrl'),
    readOwnProp(notification, 'image'),
    readOwnProp(data, 'imageUrl'),
    readOwnProp(data, 'image_url'),
    readOwnProp(data, 'image'),
  ]);
  const clickPath =
    pickFirstSafeClickPath(
      [
        readOwnProp(raw, 'clickPath'),
        readOwnProp(raw, 'click_path'),
        readOwnProp(data, 'clickPath'),
        readOwnProp(data, 'click_path'),
        readOwnProp(fcmOptions, 'link'),
        readOwnProp(notification, 'click_action'),
      ],
      origin,
      scopePath,
    ) ?? options?.defaultClickPath;
  return { clickPath, iconUrl, badgeUrl, imageUrl };
}

function extractEnvelopeMetadata(sections: EnvelopeSections): NullablePushPayloadFields {
  const { raw, notification, data } = sections;
  const vRaw = readOwnProp(raw, 'v');
  const v = typeof vRaw === 'number' && Number.isFinite(vRaw) ? vRaw : undefined;
  const notificationId = pickFirstString(
    [
      [raw, 'notificationId'],
      [data, 'notificationId'],
    ],
    true,
  );
  const event_id = pickFirstString(
    [
      [raw, 'event_id'],
      [data, 'event_id'],
    ],
    true,
  );
  const category = pickFirstString(
    [
      [raw, 'category'],
      [data, 'category'],
    ],
    true,
  );
  const priority = parsePriority([readOwnProp(raw, 'priority'), readOwnProp(data, 'priority')]);
  const tag = pickFirstString(
    [
      [raw, 'tag'],
      [notification, 'tag'],
      [data, 'tag'],
    ],
    true,
  );
  const receiptToken = pickFirstString(
    [
      [raw, 'receiptToken'],
      [raw, 'receipt_token'],
      [data, 'receiptToken'],
      [data, 'receipt_token'],
    ],
    true,
  );
  const sentAt = pickFirstString(
    [
      [raw, 'sentAt'],
      [raw, 'sent_at'],
      [data, 'sentAt'],
      [data, 'sent_at'],
    ],
    true,
  );
  const badgeCount = parseBadgeCount([
    readOwnProp(raw, 'badgeCount'),
    readOwnProp(raw, 'badge_count'),
    readOwnProp(data, 'badgeCount'),
    readOwnProp(data, 'badge_count'),
  ]);
  const actions = parseActions(readOwnProp(raw, 'actions'), readOwnProp(data, 'actions'));
  const normalizedData = parseStringDataRecord(data);
  return {
    v,
    notificationId,
    event_id,
    category,
    priority,
    tag,
    badgeCount,
    actions,
    data: normalizedData,
    sentAt,
    receiptToken,
  };
}

function normalizeJsonPushRecord(
  raw: Record<string, unknown>,
  options?: ParsePushPayloadOptions,
): PushPayload | null {
  const sections = extractSections(raw);
  if (!sections) return null;
  const title =
    pickFirstString(
      [
        [sections.raw, 'title'],
        [sections.notification, 'title'],
        [sections.data, 'title'],
      ],
      false,
    ) ?? 'Notification';
  const body =
    pickFirstString(
      [
        [sections.raw, 'body'],
        [sections.notification, 'body'],
        [sections.data, 'body'],
      ],
      false,
    ) ?? '';

  const payload: PushPayload = { title, body };
  assignOptionalFields(payload, extractEnvelopeMetadata(sections));
  assignOptionalFields(payload, extractEnvelopeMediaAndClick(sections, options));
  return payload;
}

/**
 * Parses an incoming Service Worker `PushEvent` payload supporting BOTH:
 * - Flat W3C WebPush JSON (`{ title, body, clickPath, iconUrl, ... }`)
 * - FCM HTTP v1 WebPush JSON envelopes (`{ notification: { title, body, icon, badge, image, tag }, data: { ... }, fcmOptions: { link } }`)
 *
 * All notification asset URLs (`iconUrl`, `badgeUrl`, `imageUrl`) and `clickPath` targets are
 * validated fail-closed through `sanitizeNotificationAssetUrl` and `sanitizeClickPath`.
 * Falls back to `event.data.text()` only when the payload is not a recognized JSON push object.
 */
export function parsePushPayload(
  event: SwPushEventLike,
  options?: ParsePushPayloadOptions,
): PushPayload {
  if (!event.data) {
    return { title: 'Notification', body: '' };
  }
  try {
    const raw = event.data.json();
    if (isPlainRecord(raw)) {
      const normalized = normalizeJsonPushRecord(raw, options);
      if (normalized) {
        return normalized;
      }
    }
  } catch {
    // Fallback to plain text payload below
  }
  try {
    return { title: 'Notification', body: event.data.text() };
  } catch {
    return { title: 'Notification', body: '' };
  }
}

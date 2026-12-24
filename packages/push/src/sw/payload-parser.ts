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
  webpushNotification: Record<string, unknown> | undefined;
  notification: Record<string, unknown> | undefined;
  data: Record<string, unknown> | undefined;
  webpushFcmOptions: Record<string, unknown> | undefined;
  fcmOptions: Record<string, unknown> | undefined;
}

const VALID_PRIORITIES = new Set<PushPriority>(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);
const DIGITS_ONLY_RE = /^\d+$/;
const MAX_PARSED_ACTIONS = 2;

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
  trimResult = false,
): string | undefined {
  const val = readStringProp(record, key);
  if (val === undefined) return undefined;
  const trimmed = val.trim();
  if (trimmed.length === 0) return undefined;
  return trimResult ? trimmed : val;
}

function pickFirstString(
  sources: ReadonlyArray<readonly [Record<string, unknown> | undefined, string]>,
  nonEmpty: boolean,
  trimResult = false,
): string | undefined {
  for (const [record, key] of sources) {
    const val = nonEmpty
      ? readNonEmptyStringProp(record, key, trimResult)
      : readStringProp(record, key);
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

function parsePositiveInt(candidates: ReadonlyArray<unknown>): number | undefined {
  for (const candidate of candidates) {
    const parsed = parseSingleBadgeCount(candidate);
    if (parsed !== undefined && parsed >= 1) return parsed;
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

function sanitizeParsedActions(
  candidates: ReadonlyArray<unknown>,
  origin: string,
  scopePath: string | undefined,
): NotificationAction[] | undefined {
  const actions: NotificationAction[] = [];
  for (const item of candidates) {
    if (actions.length >= MAX_PARSED_ACTIONS) break;
    if (!isPlainRecord(item)) continue;
    const actionKey = readNonEmptyStringProp(item, 'action', true);
    const title = readNonEmptyStringProp(item, 'title', true);
    if (!actionKey || !title || FORBIDDEN_ACTION_KEYS.has(actionKey)) continue;
    const clickPath = pickFirstSafeClickPath(
      [readOwnProp(item, 'clickPath'), readOwnProp(item, 'click_path')],
      origin,
      scopePath,
    );
    actions.push({
      action: actionKey,
      title,
      ...(clickPath ? { clickPath } : {}),
    });
  }
  return actions.length > 0 ? actions : undefined;
}

function parseActions(
  sources: ReadonlyArray<unknown>,
  dataActions: unknown,
  origin: string,
  scopePath: string | undefined,
): NotificationAction[] | undefined {
  for (const candidate of sources) {
    if (Array.isArray(candidate)) {
      return sanitizeParsedActions(candidate, origin, scopePath);
    }
  }
  if (typeof dataActions === 'string' && dataActions.trim().startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(dataActions);
      if (Array.isArray(parsed)) {
        return sanitizeParsedActions(parsed, origin, scopePath);
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

const RECOGNIZED_FLAT_OR_DATA_KEYS = [
  'title',
  'body',
  'notificationId',
  'event_id',
  'clickPath',
  'click_path',
] as const;

function hasRecognizedFields(record: Record<string, unknown> | undefined): boolean {
  if (!record) return false;
  return RECOGNIZED_FLAT_OR_DATA_KEYS.some((key) => typeof readOwnProp(record, key) === 'string');
}

function resolveFcmOptions(record: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!record) return undefined;
  const camel = readOwnProp(record, 'fcmOptions');
  if (isPlainRecord(camel)) return camel;
  const snake = readOwnProp(record, 'fcm_options');
  return isPlainRecord(snake) ? snake : undefined;
}

function extractSections(raw: Record<string, unknown>): EnvelopeSections | null {
  const rawWebpush = readOwnProp(raw, 'webpush');
  const webpush = isPlainRecord(rawWebpush) ? rawWebpush : undefined;
  const rawWpNotif = readOwnProp(webpush, 'notification');
  const webpushNotification = isPlainRecord(rawWpNotif) ? rawWpNotif : undefined;
  const webpushFcmOptions = resolveFcmOptions(webpush);
  const rawNotification = readOwnProp(raw, 'notification');
  const notification = isPlainRecord(rawNotification) ? rawNotification : undefined;
  const rawData = readOwnProp(raw, 'data');
  const data = isPlainRecord(rawData) ? rawData : undefined;
  const fcmOptions = resolveFcmOptions(raw);
  if (
    !hasRecognizedFields(raw) &&
    !webpushNotification &&
    !webpushFcmOptions &&
    !notification &&
    !fcmOptions &&
    !hasRecognizedFields(data)
  ) {
    return null;
  }
  return { raw, webpushNotification, notification, data, webpushFcmOptions, fcmOptions };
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
  const { raw, webpushNotification, notification, data, webpushFcmOptions, fcmOptions } = sections;
  const origin = options?.origin ?? '';
  const scopePath = options?.scopePath;
  const iconUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'iconUrl'),
    readOwnProp(webpushNotification, 'icon'),
    readOwnProp(notification, 'icon'),
    readOwnProp(data, 'iconUrl'),
    readOwnProp(data, 'icon_url'),
    readOwnProp(data, 'icon'),
  ]);
  const badgeUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'badgeUrl'),
    readOwnProp(webpushNotification, 'badge'),
    readOwnProp(notification, 'badge'),
    readOwnProp(data, 'badgeUrl'),
    readOwnProp(data, 'badge_url'),
    readOwnProp(data, 'badge'),
  ]);
  const imageUrl = pickFirstSafeAssetUrl([
    readOwnProp(raw, 'imageUrl'),
    readOwnProp(webpushNotification, 'image'),
    readOwnProp(notification, 'image'),
    readOwnProp(data, 'imageUrl'),
    readOwnProp(data, 'image_url'),
    readOwnProp(data, 'image'),
  ]);
  const safeDefaultClick =
    typeof options?.defaultClickPath === 'string'
      ? sanitizeClickPath(options.defaultClickPath, origin, '', scopePath) || undefined
      : undefined;
  const clickPath =
    pickFirstSafeClickPath(
      [
        readOwnProp(raw, 'clickPath'),
        readOwnProp(raw, 'click_path'),
        readOwnProp(data, 'clickPath'),
        readOwnProp(data, 'click_path'),
        readOwnProp(webpushFcmOptions, 'link'),
        readOwnProp(fcmOptions, 'link'),
        readOwnProp(webpushNotification, 'click_action'),
        readOwnProp(notification, 'click_action'),
      ],
      origin,
      scopePath,
    ) ?? safeDefaultClick;
  return { clickPath, iconUrl, badgeUrl, imageUrl };
}

function extractEnvelopeIdentifiers(sections: EnvelopeSections): NullablePushPayloadFields {
  const { raw, webpushNotification, notification, data } = sections;
  return {
    v: parsePositiveInt([readOwnProp(raw, 'v'), readOwnProp(data, 'v')]),
    notificationId: pickFirstString([[raw, 'notificationId'], [data, 'notificationId']], true, true),
    event_id: pickFirstString([[raw, 'event_id'], [data, 'event_id']], true, true),
    category: pickFirstString([[raw, 'category'], [data, 'category']], true, true),
    priority: parsePriority([readOwnProp(raw, 'priority'), readOwnProp(data, 'priority')]),
    tag: pickFirstString(
      [[raw, 'tag'], [webpushNotification, 'tag'], [notification, 'tag'], [data, 'tag']],
      true,
      true,
    ),
  };
}

function extractEnvelopeMetadata(
  sections: EnvelopeSections,
  options?: ParsePushPayloadOptions,
): NullablePushPayloadFields {
  const { raw, webpushNotification, notification, data } = sections;
  const origin = options?.origin ?? '';
  const scopePath = options?.scopePath;
  return {
    ...extractEnvelopeIdentifiers(sections),
    receiptToken: pickFirstString(
      [[raw, 'receiptToken'], [raw, 'receipt_token'], [data, 'receiptToken'], [data, 'receipt_token']],
      true,
      true,
    ),
    sentAt: pickFirstString(
      [[raw, 'sentAt'], [raw, 'sent_at'], [data, 'sentAt'], [data, 'sent_at']],
      true,
      true,
    ),
    badgeCount: parseBadgeCount([
      readOwnProp(raw, 'badgeCount'),
      readOwnProp(raw, 'badge_count'),
      readOwnProp(data, 'badgeCount'),
      readOwnProp(data, 'badge_count'),
    ]),
    actions: parseActions(
      [
        readOwnProp(raw, 'actions'),
        readOwnProp(webpushNotification, 'actions'),
        readOwnProp(notification, 'actions'),
      ],
      readOwnProp(data, 'actions'),
      origin,
      scopePath,
    ),
    data: parseStringDataRecord(data),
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
        [sections.webpushNotification, 'title'],
        [sections.notification, 'title'],
        [sections.data, 'title'],
      ],
      true,
    ) ?? 'Notification';
  const body =
    pickFirstString(
      [
        [sections.raw, 'body'],
        [sections.webpushNotification, 'body'],
        [sections.notification, 'body'],
        [sections.data, 'body'],
      ],
      false,
    ) ?? '';

  const payload: PushPayload = { title, body };
  assignOptionalFields(payload, extractEnvelopeMetadata(sections, options));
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

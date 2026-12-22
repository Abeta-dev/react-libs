import type {
  MarkNotificationsReadInput,
  MarkNotificationsReadResult,
  NotificationInboxItem,
  NotificationInboxList,
  PushBackendTransport,
  PushConfig,
  PushDeviceRecord,
  PushDeviceRegistration,
  PushPreferences,
  PushReceiptInput,
  PushStreamInitOptions,
  UpdatePushPreferencesInput,
} from './types';

export interface BffPushTransportOptions {
  /** Base URL of `Abeta-dev/sdui-bff` (for example `""` for same-origin or `"https://bff.abeta.dev"`). */
  baseUrl?: string;
  /** Optional custom fetch implementation (for example `@abeta.dev/auth/core` `createAuthenticatedFetch`). */
  fetchFn?: typeof fetch;
  /** Optional multi-tenant identifier forwarded via `X-Tenant-ID`. */
  tenantId?: string;
  /** Optional standalone user identifier forwarded via `X-User-ID` when not using JWT cookies/headers. */
  userId?: string;
  /** Optional static or dynamic extra headers (e.g. `Authorization: Bearer ...`). */
  getHeaders?: (
    options?: PushStreamInitOptions,
  ) => Record<string, string> | Promise<Record<string, string>>;
  /** Credentials mode for fetch requests (default: `'include'`). */
  credentials?: RequestCredentials;
}

interface GinEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string | { message?: string; code?: string };
  message?: string;
}

function normalizeBaseUrl(baseUrl: string | undefined): string {
  if (!baseUrl) return '';
  let end = baseUrl.length;
  while (end > 0 && baseUrl.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return baseUrl.slice(0, end);
}

async function parseEnvelope<T>(response: Response): Promise<T> {
  const text = await response.text();
  let parsed: GinEnvelope<T> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as GinEnvelope<T>;
    } catch {
      if (!response.ok) {
        throw new Error(`Push API request failed (${response.status}): ${text.slice(0, 200)}`);
      }
      throw new Error('Push API returned non-JSON response.');
    }
  }

  if (!response.ok || (parsed && parsed.success === false)) {
    const errMsg =
      typeof parsed?.error === 'string'
        ? parsed.error
        : parsed?.error?.message ?? parsed?.message ?? `Push API request failed (${response.status})`;
    throw new Error(errMsg);
  }

  if (parsed && 'data' in parsed && parsed.data !== undefined) {
    return parsed.data;
  }
  return parsed as unknown as T;
}

async function buildTransportHeaders(
  accept: string,
  options: BffPushTransportOptions,
  includeJsonContentType: boolean,
  streamOptions?: PushStreamInitOptions,
): Promise<Record<string, string>> {
  const extra = options.getHeaders ? await options.getHeaders(streamOptions) : {};
  return {
    Accept: accept,
    ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {}),
    ...(options.tenantId ? { 'X-Tenant-ID': options.tenantId } : {}),
    ...(options.userId ? { 'X-User-ID': options.userId } : {}),
    ...extra,
  };
}

function resolveFetchImpl(options: BffPushTransportOptions): typeof fetch {
  const fetchImpl = options.fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }
  return fetchImpl;
}

function createBffRequester(
  base: string,
  credentials: RequestCredentials,
  options: BffPushTransportOptions,
) {
  return async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const fetchImpl = resolveFetchImpl(options);
    const headers = await buildTransportHeaders('application/json', options, init.body !== undefined);
    const res = await fetchImpl(`${base}${path}`, { ...init, credentials, headers });
    return parseEnvelope<T>(res);
  };
}

function buildInboxListPath(opts?: { unreadOnly?: boolean; limit?: number }): string {
  const params = new URLSearchParams();
  if (opts?.unreadOnly) params.set('unread_only', 'true');
  if (opts?.limit && opts.limit > 0) params.set('limit', String(opts.limit));
  const qs = params.toString();
  return qs ? `/api/v1/notifications?${qs}` : '/api/v1/notifications';
}

function buildOptionalStreamInit(
  base: string,
  credentials: RequestCredentials,
  options: BffPushTransportOptions,
): Pick<PushBackendTransport, 'getStreamInit'> {
  if (!options.tenantId && !options.userId && !options.getHeaders && !options.fetchFn) return {};
  return {
    getStreamInit: async (streamOptions?: PushStreamInitOptions) => ({
      url: `${base}/api/v1/notifications/stream`,
      headers: await buildTransportHeaders('text/event-stream', options, false, streamOptions),
      credentials,
      fetchFn: resolveFetchImpl(options),
    }),
  };
}

/**
 * Creates a `PushBackendTransport` wired 1:1 to `Abeta-dev/sdui-bff@v0.6.0`
 * (`/api/v1/push/*`, `/api/v1/notifications/*`, `/api/v1/notifications/stream`).
 */
export function createBffPushTransport(options: BffPushTransportOptions = {}): PushBackendTransport {
  const base = normalizeBaseUrl(options.baseUrl);
  const credentials = options.credentials ?? 'include';
  const request = createBffRequester(base, credentials, options);

  return {
    getConfig: () => request<PushConfig>('/api/v1/push/config', { method: 'GET' }),
    registerDevice: (registration: PushDeviceRegistration) =>
      request<PushDeviceRecord>('/api/v1/push/devices', { method: 'PUT', body: JSON.stringify(registration) }),
    revokeDevice: async (deviceId: string) => {
      await request<unknown>(`/api/v1/push/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
    },
    listDevices: async () => {
      const res = await request<{ devices?: PushDeviceRecord[] }>('/api/v1/push/devices', { method: 'GET' });
      return res.devices ?? [];
    },
    getPreferences: () => request<PushPreferences>('/api/v1/push/preferences', { method: 'GET' }),
    updatePreferences: (patch: UpdatePushPreferencesInput) =>
      request<PushPreferences>('/api/v1/push/preferences', { method: 'PATCH', body: JSON.stringify(patch) }),
    listInbox: (opts) => request<NotificationInboxList>(buildInboxListPath(opts), { method: 'GET' }),
    markRead: (input: MarkNotificationsReadInput) =>
      request<MarkNotificationsReadResult>('/api/v1/notifications/read', { method: 'POST', body: JSON.stringify(input) }),
    recordReceipt: async (receipt: PushReceiptInput) => {
      await request<unknown>('/api/v1/push/receipts', { method: 'POST', body: JSON.stringify(receipt) });
    },
    sendTestNotification: (input) =>
      request<{ inbox_item: NotificationInboxItem; unread_count: number }>('/api/v1/push/test', {
        method: 'POST',
        body: JSON.stringify(input ?? {}),
      }),
    getStreamUrl: () => `${base}/api/v1/notifications/stream`,
    ...buildOptionalStreamInit(base, credentials, options),
  };
}

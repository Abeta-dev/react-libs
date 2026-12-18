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
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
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

/**
 * Creates a `PushBackendTransport` wired 1:1 to `Abeta-dev/sdui-bff@v0.6.0`
 * (`/api/v1/push/*`, `/api/v1/notifications/*`, `/api/v1/notifications/stream`).
 */
export function createBffPushTransport(options: BffPushTransportOptions = {}): PushBackendTransport {
  const base = normalizeBaseUrl(options.baseUrl);
  const credentials = options.credentials ?? 'include';

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const fetchImpl = options.fetchFn ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new Error('Fetch API is unavailable in this environment.');
    }

    const extra = options.getHeaders ? await options.getHeaders() : {};
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.tenantId ? { 'X-Tenant-ID': options.tenantId } : {}),
      ...(options.userId ? { 'X-User-ID': options.userId } : {}),
      ...extra,
    };

    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      credentials,
      headers,
    });
    return parseEnvelope<T>(res);
  };

  return {
    getConfig: () => request<PushConfig>('/api/v1/push/config', { method: 'GET' }),

    registerDevice: (registration: PushDeviceRegistration) =>
      request<PushDeviceRecord>('/api/v1/push/devices', {
        method: 'PUT',
        body: JSON.stringify(registration),
      }),

    revokeDevice: async (deviceId: string) => {
      await request<unknown>(`/api/v1/push/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
      });
    },

    listDevices: async () => {
      const res = await request<{ devices?: PushDeviceRecord[] }>('/api/v1/push/devices', {
        method: 'GET',
      });
      return res.devices ?? [];
    },

    getPreferences: () => request<PushPreferences>('/api/v1/push/preferences', { method: 'GET' }),

    updatePreferences: (patch: UpdatePushPreferencesInput) =>
      request<PushPreferences>('/api/v1/push/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),

    listInbox: (opts) => {
      const params = new URLSearchParams();
      if (opts?.unreadOnly) params.set('unread_only', 'true');
      if (opts?.limit && opts.limit > 0) params.set('limit', String(opts.limit));
      const qs = params.toString();
      const suffix = qs ? `?${qs}` : '';
      return request<NotificationInboxList>(`/api/v1/notifications${suffix}`, {
        method: 'GET',
      });
    },

    markRead: (input: MarkNotificationsReadInput) =>
      request<MarkNotificationsReadResult>('/api/v1/notifications/read', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    recordReceipt: async (receipt: PushReceiptInput) => {
      await request<unknown>('/api/v1/push/receipts', {
        method: 'POST',
        body: JSON.stringify(receipt),
      });
    },

    sendTestNotification: (input) =>
      request<{ inbox_item: NotificationInboxItem; unread_count: number }>('/api/v1/push/test', {
        method: 'POST',
        body: JSON.stringify(input ?? {}),
      }),

    getStreamUrl: () => `${base}/api/v1/notifications/stream`,

    ...(options.tenantId || options.userId || options.getHeaders || options.fetchFn
      ? {
          getStreamInit: async () => {
            const fetchImpl = options.fetchFn ?? globalThis.fetch;
            if (typeof fetchImpl !== 'function') {
              throw new Error('Fetch API is unavailable in this environment.');
            }
            const extra = options.getHeaders ? await options.getHeaders() : {};
            const headers: Record<string, string> = {
              Accept: 'text/event-stream',
              ...(options.tenantId ? { 'X-Tenant-ID': options.tenantId } : {}),
              ...(options.userId ? { 'X-User-ID': options.userId } : {}),
              ...extra,
            };
            return {
              url: `${base}/api/v1/notifications/stream`,
              headers,
              credentials,
              fetchFn: fetchImpl,
            };
          },
        }
      : {}),
  };
}

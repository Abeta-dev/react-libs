import { safeJsonStringify } from "../error-watchdog-scrub";
import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

export interface HttpAdapterOptions {
  endpoint: string;
  headers?: Record<string, string> | undefined;
  getHeaders?: (() => Record<string, string> | Promise<Record<string, string>>) | undefined;
  credentials?: RequestCredentials | undefined;
}

export const MAX_KEEPALIVE_BYTES = 60 * 1024;

function getUtf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

export class HttpAdapter implements AnalyticsAdapter {
  public name = "http";
  private endpoint: string;
  private headers: Record<string, string>;
  private getHeaders?: (() => Record<string, string> | Promise<Record<string, string>>) | undefined;
  private credentials?: RequestCredentials | undefined;

  constructor(options: HttpAdapterOptions) {
    this.endpoint = options.endpoint;
    this.headers = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };
    this.getHeaders = options.getHeaders;
    this.credentials = options.credentials;
  }

  private async resolveHeaders(): Promise<Record<string, string>> {
    let customHeaders: Record<string, string> = {};
    if (this.getHeaders) {
      customHeaders = await this.getHeaders();
    }
    return {
      ...this.headers,
      ...customHeaders,
    };
  }

  public async track(event: AnalyticsEvent): Promise<void> {
    await this.trackBatch([event]);
  }

  public async trackBatch(events: AnalyticsEvent[]): Promise<void> {
    if (events.length === 0) return;

    const payload = safeJsonStringify({ events });
    const headers = await this.resolveHeaders();
    const useKeepalive = getUtf8ByteLength(payload) <= MAX_KEEPALIVE_BYTES;

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers,
      body: payload,
      ...(this.credentials !== undefined ? { credentials: this.credentials } : {}),
      ...(useKeepalive ? { keepalive: true } : {}),
    });

    if (!response.ok) {
      void response.body?.cancel?.().catch(() => undefined);
      throw new Error(`HttpAdapter delivery failed: HTTP ${response.status} ${response.statusText}`);
    }
    void response.body?.cancel?.().catch(() => undefined);
  }
}

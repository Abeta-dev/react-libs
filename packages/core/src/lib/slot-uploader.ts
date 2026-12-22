/**
 * @file slot-uploader.ts — Direct-to-storage presigned upload helper (R2 PUT & S3/MinIO POST).
 *
 * Pure RSC/Node/Browser-safe uploader that validates target URLs fail-closed,
 * prevents ambient cookie/Bearer/redirect credential leakage, preserves strict
 * S3 POST multipart policy-fields-before-file ordering, parses S3 XML error
 * responses safely without `DOMParser`, redacts presigned secrets from error
 * messages, and supports monotonic upload progress reporting + 32-bit-clamped timeouts.
 */

import { extractErrorMessage } from "./http";
import {
  composeAbortSignal,
  FORBIDDEN_HEADER_KEYS,
  hasHeaderControlChar,
  isAbortLikeError,
  redactUrlSecrets,
  type ComposedAbort,
} from "./transport-utils";
import { safeAllowedHostUrl, safeHttpUrl } from "./url";

const UPLOAD_SLOT_ERROR_BRAND = Symbol.for("@abeta.dev/core/UploadSlotError");
const MAX_XML_ERROR_SCAN_CHARS = 16_384;

const XML_ENTITIES = new Map<string, string>([
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&apos;", "'"],
  ["&#39;", "'"],
  ["&#x27;", "'"],
  ["&#X27;", "'"],
  ["&amp;", "&"],
]);

const FORBIDDEN_PRESIGNED_HEADERS = new Set(["cookie", "proxy-authorization"]);

export type UploadSlotErrorCode =
  | "entity_too_large"
  | "network"
  | "aborted"
  | "timeout"
  | "http_error"
  | "invalid_slot";

export interface UploadSlotErrorOptions {
  readonly status: number;
  readonly code: UploadSlotErrorCode;
  readonly message: string;
  readonly s3Code?: string | undefined;
  readonly cause?: unknown;
}

export interface PresignedPutUploadSlot {
  readonly method: "PUT";
  readonly url: string;
  readonly headers?: Record<string, string> | undefined;
}

export interface PresignedPostUploadSlot {
  readonly method: "POST";
  readonly url: string;
  readonly fields: Record<string, string>;
  /** Form field name for the uploaded file part (default: `"file"`). Always appended strictly last. */
  readonly fileFieldName?: string | undefined;
}

export type PresignedUploadSlot = PresignedPutUploadSlot | PresignedPostUploadSlot;

export interface UploadXhrProgressEventLike {
  readonly loaded: number;
  readonly total: number;
  readonly lengthComputable?: boolean | undefined;
}

export interface UploadXhrUploadLike {
  onprogress: ((event: UploadXhrProgressEventLike) => void) | null;
}

export interface UploadXhrLike {
  open(method: string, url: string, async?: boolean): void;
  setRequestHeader(name: string, value: string): void;
  send(body?: Document | XMLHttpRequestBodyInit | null): void;
  abort(): void;
  withCredentials?: boolean;
  readonly status: number;
  readonly statusText?: string | undefined;
  readonly responseText?: string | undefined;
  getResponseHeader?(name: string): string | null;
  readonly upload?: UploadXhrUploadLike | null | undefined;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  ontimeout?: (() => void) | null;
}

export type UploadXhrInstance = UploadXhrLike | XMLHttpRequest;

export interface UploadSlotOptions {
  /** Optional filename supplied to `FormData.append(fileFieldName, blob, filename)` on POST slots. */
  readonly filename?: string | undefined;
  /** Optional `AbortSignal` to cancel an in-flight upload. */
  readonly signal?: AbortSignal | undefined;
  /** Optional upload timeout in milliseconds (32-bit clamped to `<= 2_147_483_647` ms; disabled when `<= 0`). */
  readonly timeoutMs?: number | undefined;
  /** Optional custom `fetch` implementation (default: `globalThis.fetch`). */
  readonly fetchImpl?: typeof fetch | undefined;
  /** Optional XHR factory for streaming byte progress (defaults to `XMLHttpRequest` when `onProgress` is set and `fetchImpl` is omitted). */
  readonly createXhr?: (() => UploadXhrInstance) | undefined;
  /** Optional upload progress callback invoked with monotonic `(loaded, total)` bytes. */
  readonly onProgress?: ((loaded: number, total: number) => void) | undefined;
  /** Optional hostname allowlist enforced via `safeAllowedHostUrl`. */
  readonly allowedHosts?: ReadonlyArray<string> | undefined;
  /** Require `https:` when `allowedHosts` is supplied (default: `true`). */
  readonly httpsOnly?: boolean | undefined;
}

export interface UploadSlotResult {
  readonly status: number;
  readonly etag?: string | undefined;
  readonly location?: string | undefined;
  readonly response?: Response | undefined;
}

export interface ParsedS3XmlError {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
}

/**
 * Cross-realm safe type guard for `UploadSlotError` backed by `Symbol.for`.
 */
export function isUploadSlotError(value: unknown): value is UploadSlotError {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, UPLOAD_SLOT_ERROR_BRAND)?.value === true
  );
}

/**
 * Cross-realm safe error thrown by `uploadBlobToSlot`.
 */
export class UploadSlotError extends Error {
  readonly [UPLOAD_SLOT_ERROR_BRAND] = true;
  readonly status: number;
  readonly code: UploadSlotErrorCode;
  readonly s3Code?: string | undefined;

  constructor(options: UploadSlotErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "UploadSlotError";
    this.status = options.status;
    this.code = options.code;
    if (options.s3Code !== undefined) {
      this.s3Code = options.s3Code;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static [Symbol.hasInstance](instance: unknown): boolean {
    if (this !== UploadSlotError) {
      return Function.prototype[Symbol.hasInstance].call(this, instance);
    }
    return isUploadSlotError(instance);
  }
}

function decodeBasicXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:lt|gt|quot|apos|#39|#x27|#X27|amp);/g, (entity) => XML_ENTITIES.get(entity) ?? entity);
}

function isTagBoundaryChar(ch: string): boolean {
  return ch === ">" || ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function decodeXmlTagBody(xml: string, openEnd: number, closeTag: string): string | undefined {
  const closeIdx = xml.indexOf(closeTag, openEnd + 1);
  if (closeIdx === -1) return undefined;
  let raw = xml.slice(openEnd + 1, closeIdx).trim();
  if (raw.startsWith("<![CDATA[") && raw.endsWith("]]>")) {
    raw = raw.slice(9, -3).trim();
  } else {
    raw = decodeBasicXmlEntities(raw);
  }
  return raw.length > 0 ? raw : undefined;
}

function extractXmlTagText(xml: string, tagName: string): string | undefined {
  const openPrefix = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  let searchFrom = 0;

  while (searchFrom < xml.length) {
    const openIdx = xml.indexOf(openPrefix, searchFrom);
    if (openIdx === -1) return undefined;

    const afterPrefix = openIdx + openPrefix.length;
    if (!isTagBoundaryChar(xml.charAt(afterPrefix))) {
      searchFrom = afterPrefix;
      continue;
    }

    const openEnd = xml.indexOf(">", afterPrefix);
    if (openEnd === -1) return undefined;
    if (xml.charCodeAt(openEnd - 1) === 47) {
      searchFrom = openEnd + 1;
      continue;
    }

    return decodeXmlTagBody(xml, openEnd, closeTag);
  }
  return undefined;
}

/**
 * Safely parses S3/MinIO/R2 XML error payloads (`<Code>`, `<Message>`) using bounded
 * linear string scanning with zero `DOMParser` or backtracking regex dependency.
 */
export function parseS3XmlError(body: string): ParsedS3XmlError {
  if (typeof body !== "string" || body.trim().length === 0) {
    return {};
  }
  const bounded = body.length > MAX_XML_ERROR_SCAN_CHARS ? body.slice(0, MAX_XML_ERROR_SCAN_CHARS) : body;
  const code = extractXmlTagText(bounded, "Code");
  const message = extractXmlTagText(bounded, "Message");
  const result: { code?: string; message?: string } = {};
  if (code !== undefined) result.code = code;
  if (message !== undefined) result.message = message;
  return result;
}

function buildUploadHttpError(status: number, bodyText: string): UploadSlotError {
  const parsed = parseS3XmlError(bodyText);
  const s3Code = parsed.code;
  const isTooLarge =
    status === 413 || s3Code === "EntityTooLarge" || s3Code === "MaxMessageLengthExceeded";
  const code: UploadSlotErrorCode = isTooLarge ? "entity_too_large" : "http_error";
  const fallback = s3Code ? `Upload failed with HTTP ${status} (${s3Code})` : `Upload failed with HTTP ${status}`;
  return new UploadSlotError({
    status,
    code,
    message: redactUrlSecrets(parsed.message ?? fallback),
    s3Code,
  });
}

function resolveFileFieldName(raw?: string): string {
  if (raw === undefined) return "file";
  const trimmed = raw.trim();
  if (trimmed.length === 0 || hasHeaderControlChar(trimmed)) {
    throw new UploadSlotError({
      status: 0,
      code: "invalid_slot",
      message: "POST upload slot fileFieldName must be a non-empty string without control characters.",
    });
  }
  return trimmed;
}

function isAmbientAuthHeader(lowerName: string, value: string): boolean {
  if (FORBIDDEN_PRESIGNED_HEADERS.has(lowerName)) return true;
  if (lowerName === "authorization") {
    const trimmed = value.trimStart().toLowerCase();
    return trimmed.startsWith("bearer ") || trimmed.startsWith("basic ");
  }
  return false;
}

function sanitizePutHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (headers === undefined) return undefined;
  if (typeof headers !== "object" || headers === null || Array.isArray(headers)) {
    throw new UploadSlotError({
      status: 0,
      code: "invalid_slot",
      message: "PUT upload slot headers must be a plain record.",
    });
  }
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_HEADER_KEYS.has(lower)) {
      throw new UploadSlotError({
        status: 0,
        code: "invalid_slot",
        message: "PUT upload slot contains a forbidden header key.",
      });
    }
    if (typeof value !== "string" || !key.trim() || hasHeaderControlChar(key) || hasHeaderControlChar(value)) {
      throw new UploadSlotError({
        status: 0,
        code: "invalid_slot",
        message: "PUT upload slot headers must be string values without CRLF/NUL characters.",
      });
    }
    if (isAmbientAuthHeader(lower, value)) {
      throw new UploadSlotError({
        status: 0,
        code: "invalid_slot",
        message: "Presigned upload slots must not include ambient Cookie or Bearer/Basic Authorization headers.",
      });
    }
    Object.defineProperty(clean, key, { value, writable: true, enumerable: true, configurable: true });
    count += 1;
  }
  return count > 0 ? clean : undefined;
}

function validatePostFields(slot: PresignedPostUploadSlot): void {
  if (!slot.fields || typeof slot.fields !== "object" || Array.isArray(slot.fields)) {
    throw new UploadSlotError({ status: 0, code: "invalid_slot", message: "POST upload slot requires a fields map." });
  }
  const fileFieldName = resolveFileFieldName(slot.fileFieldName);
  if (Object.hasOwn(slot.fields, fileFieldName)) {
    throw new UploadSlotError({
      status: 0,
      code: "invalid_slot",
      message: `POST policy fields must not collide with file field "${fileFieldName}".`,
    });
  }
  for (const [key, value] of Object.entries(slot.fields)) {
    if (FORBIDDEN_HEADER_KEYS.has(key.toLowerCase()) || !key.trim() || hasHeaderControlChar(key)) {
      throw new UploadSlotError({
        status: 0,
        code: "invalid_slot",
        message: "POST upload slot contains an invalid policy field name.",
      });
    }
    if (typeof value !== "string") {
      throw new UploadSlotError({
        status: 0,
        code: "invalid_slot",
        message: "POST upload slot policy field values must be strings.",
      });
    }
  }
}

function validateUploadSlot(
  slot: PresignedUploadSlot,
  options?: UploadSlotOptions
): { validatedUrl: string; sanitizedHeaders: Record<string, string> | undefined } {
  if (!slot || typeof slot !== "object") {
    throw new UploadSlotError({ status: 0, code: "invalid_slot", message: "Upload slot must be an object." });
  }
  if (slot.method !== "PUT" && slot.method !== "POST") {
    throw new UploadSlotError({ status: 0, code: "invalid_slot", message: "Upload slot method must be PUT or POST." });
  }

  const validatedUrl =
    options?.allowedHosts !== undefined
      ? safeAllowedHostUrl(slot.url, options.allowedHosts, { httpsOnly: options.httpsOnly ?? true })
      : safeHttpUrl(slot.url);
  if (!validatedUrl) {
    throw new UploadSlotError({ status: 0, code: "invalid_slot", message: "Upload slot URL must be a valid http(s) URL." });
  }

  if (slot.method === "POST") {
    validatePostFields(slot);
    return { validatedUrl, sanitizedHeaders: undefined };
  }
  return { validatedUrl, sanitizedHeaders: sanitizePutHeaders(slot.headers) };
}

function buildPostFormData(slot: PresignedPostUploadSlot, blob: Blob, filename?: string): FormData {
  const fileFieldName = resolveFileFieldName(slot.fileFieldName);
  const form = new FormData();
  for (const [key, value] of Object.entries(slot.fields)) {
    form.append(key, value);
  }
  // S3 and MinIO discard every multipart field that follows the file field.
  if (filename !== undefined && filename.length > 0) {
    form.append(fileFieldName, blob, filename);
  } else {
    form.append(fileFieldName, blob);
  }
  return form;
}

function buildUploadResult(
  status: number,
  etag: string | null | undefined,
  location: string | null | undefined,
  response?: Response
): UploadSlotResult {
  const result: { status: number; etag?: string; location?: string; response?: Response } = { status };
  if (etag && etag.trim().length > 0) result.etag = etag.trim();
  if (location && location.trim().length > 0) result.location = location.trim();
  if (response !== undefined) result.response = response;
  return result;
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  if (typeof value !== "object" || value === null) return false;
  const tag = Object.prototype.toString.call(value);
  if (tag === "[object Blob]" || tag === "[object File]") return true;
  const rec = value as Record<string, unknown>;
  return typeof rec.size === "number" && typeof rec.slice === "function";
}

function configureXhrRequest(
  xhr: UploadXhrInstance,
  slot: PresignedUploadSlot,
  validatedUrl: string,
  sanitizedHeaders: Record<string, string> | undefined,
  blobSize: number,
  isSettled: () => boolean,
  onProgress?: (loaded: number, total: number) => void
): void {
  xhr.open(slot.method, validatedUrl, true);
  if ("withCredentials" in xhr) {
    try {
      (xhr as { withCredentials?: boolean }).withCredentials = false;
    } catch {
      // Ignore read-only mock XHR implementations.
    }
  }
  if (slot.method === "PUT" && sanitizedHeaders) {
    for (const [key, value] of Object.entries(sanitizedHeaders)) {
      xhr.setRequestHeader(key, value);
    }
  }
  if (onProgress && xhr.upload) {
    let maxLoaded = 0;
    const safeBlobSize = Number.isFinite(blobSize) && blobSize >= 0 ? blobSize : 0;
    xhr.upload.onprogress = (event: UploadXhrProgressEventLike) => {
      if (isSettled()) return;
      const rawLoaded = Number.isFinite(event.loaded) && event.loaded >= 0 ? event.loaded : maxLoaded;
      const monotonicLoaded = Math.max(maxLoaded, rawLoaded);
      const rawTotal =
        event.lengthComputable && Number.isFinite(event.total) && event.total > 0 ? event.total : safeBlobSize;
      const safeTotal = Math.max(rawTotal, monotonicLoaded);
      maxLoaded = monotonicLoaded;
      onProgress(monotonicLoaded, safeTotal);
    };
  }
}

function clearXhrHandlers(xhr: UploadXhrInstance): void {
  xhr.onload = null;
  xhr.onerror = null;
  xhr.onabort = null;
  xhr.ontimeout = null;
  if (xhr.upload) {
    xhr.upload.onprogress = null;
  }
}

function mapUploadAbortOrTimeoutError(composed: ComposedAbort, cause: unknown): UploadSlotError {
  if (composed.didTimeout()) {
    return new UploadSlotError({
      status: 408,
      code: "timeout",
      message: `Upload timed out after ${composed.timeoutMs}ms`,
      cause,
    });
  }
  return new UploadSlotError({
    status: 0,
    code: "aborted",
    message: "Upload aborted",
    cause,
  });
}

function bindXhrSettlementHandlers(
  xhr: UploadXhrInstance,
  composed: ComposedAbort,
  settle: (fn: () => void) => void,
  resolve: (value: UploadSlotResult) => void,
  reject: (reason?: unknown) => void
): void {
  const signal = composed.signal;
  xhr.onload = () =>
    settle(() => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader?.("etag") ?? xhr.getResponseHeader?.("ETag");
        const location = xhr.getResponseHeader?.("location") ?? xhr.getResponseHeader?.("Location");
        resolve(buildUploadResult(xhr.status, etag, location));
        return;
      }
      reject(buildUploadHttpError(xhr.status, xhr.responseText ?? ""));
    });
  xhr.onerror = () =>
    settle(() => reject(new UploadSlotError({ status: 0, code: "network", message: "Upload network error" })));
  xhr.onabort = () =>
    settle(() => reject(mapUploadAbortOrTimeoutError(composed, signal?.reason)));
  xhr.ontimeout = () =>
    settle(() => reject(new UploadSlotError({ status: 408, code: "timeout", message: "Upload timed out" })));
}

function uploadViaXhr(
  slot: PresignedUploadSlot,
  validatedUrl: string,
  sanitizedHeaders: Record<string, string> | undefined,
  blob: Blob,
  createXhr: () => UploadXhrInstance,
  composed: ComposedAbort,
  options?: UploadSlotOptions
): Promise<UploadSlotResult> {
  return new Promise<UploadSlotResult>((resolve, reject) => {
    const xhr = createXhr();
    const signal = composed.signal;
    let settled = false;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onSignalAbort);
      clearXhrHandlers(xhr);
      fn();
    };

    const onSignalAbort = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore secondary errors when aborting an already-closed XHR.
      }
      settle(() => reject(mapUploadAbortOrTimeoutError(composed, signal?.reason)));
    };

    try {
      configureXhrRequest(
        xhr,
        slot,
        validatedUrl,
        sanitizedHeaders,
        blob.size,
        () => settled,
        options?.onProgress
      );
      bindXhrSettlementHandlers(xhr, composed, settle, resolve, reject);

      if (signal?.aborted) {
        onSignalAbort();
        return;
      }
      signal?.addEventListener("abort", onSignalAbort, { once: true });

      const payload: XMLHttpRequestBodyInit =
        slot.method === "PUT" ? blob : buildPostFormData(slot, blob, options?.filename);
      xhr.send(payload);
    } catch (err) {
      settle(() =>
        reject(
          new UploadSlotError({
            status: 0,
            code: "network",
            message: redactUrlSecrets(extractErrorMessage(err, "Upload network error")),
            cause: err,
          })
        )
      );
    }
  });
}

async function uploadViaFetch(
  slot: PresignedUploadSlot,
  validatedUrl: string,
  sanitizedHeaders: Record<string, string> | undefined,
  blob: Blob,
  composed: ComposedAbort,
  options?: UploadSlotOptions
): Promise<UploadSlotResult> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new UploadSlotError({
      status: 0,
      code: "network",
      message: "No fetch implementation available in this runtime.",
    });
  }

  const init: RequestInit =
    slot.method === "PUT"
      ? { method: "PUT", body: blob, credentials: "omit", redirect: "error" }
      : {
          method: "POST",
          body: buildPostFormData(slot, blob, options?.filename),
          credentials: "omit",
          redirect: "error",
        };
  if (slot.method === "PUT" && sanitizedHeaders) {
    init.headers = sanitizedHeaders;
  }
  if (composed.signal !== undefined) {
    init.signal = composed.signal;
  }

  if (options?.onProgress && blob.size > 0) {
    options.onProgress(0, blob.size);
  }

  let response: Response;
  try {
    response = await fetchFn(validatedUrl, init);
  } catch (err) {
    if (composed.didTimeout() || options?.signal?.aborted || isAbortLikeError(err)) {
      throw mapUploadAbortOrTimeoutError(composed, err);
    }
    throw new UploadSlotError({
      status: 0,
      code: "network",
      message: redactUrlSecrets(extractErrorMessage(err, "Upload network error")),
      cause: err,
    });
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    throw buildUploadHttpError(response.status, bodyText);
  }

  if (options?.onProgress) {
    options.onProgress(blob.size, blob.size);
  }
  return buildUploadResult(response.status, response.headers.get("etag"), response.headers.get("location"), response);
}

/**
 * Uploads a `Blob` or `File` directly to a presigned object storage slot:
 * - `"PUT"` (Cloudflare R2 / S3 presigned PUT): raw `Blob` body + sanitized signed headers (`credentials: "omit"`, `redirect: "error"`).
 * - `"POST"` (AWS S3 / MinIO presigned POST): `FormData` with all policy `fields` strictly before the file part (`credentials: "omit"`, `redirect: "error"`).
 */
export async function uploadBlobToSlot(
  slot: PresignedUploadSlot,
  blob: Blob,
  options?: UploadSlotOptions
): Promise<UploadSlotResult> {
  if (!isBlobLike(blob)) {
    throw new UploadSlotError({ status: 0, code: "invalid_slot", message: "Upload payload must be a Blob or File." });
  }
  const { validatedUrl, sanitizedHeaders } = validateUploadSlot(slot, options);
  if (options?.signal?.aborted) {
    throw new UploadSlotError({ status: 0, code: "aborted", message: "Upload aborted", cause: options.signal.reason });
  }

  const composed = composeAbortSignal(options?.signal, options?.timeoutMs, "Upload");
  try {
    const xhrFactory =
      options?.createXhr ??
      (options?.onProgress && !options.fetchImpl && typeof globalThis.XMLHttpRequest === "function"
        ? () => new globalThis.XMLHttpRequest()
        : undefined);

    if (xhrFactory) {
      return await uploadViaXhr(slot, validatedUrl, sanitizedHeaders, blob, xhrFactory, composed, options);
    }
    return await uploadViaFetch(slot, validatedUrl, sanitizedHeaders, blob, composed, options);
  } finally {
    composed.cleanup();
  }
}

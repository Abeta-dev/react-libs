/**
 * @file dual-transport-client.ts — Zero-dependency JSON + pluggable binary HTTP client.
 *
 * Pure RSC/Node/Browser-safe transport supporting JSON and optional caller-injected
 * binary codecs (e.g. MessagePack, CBOR), structured `DualTransportApiError` parsing,
 * `Retry-After` handling, HTTP `Date` clock-skew observation, recursive `Date`/`Map`
 * normalization, fail-closed origin pinning, and leak-free `AbortSignal` + timeout composition.
 */

import { parseStrictHttpDate, type ServerClockOffsetTracker } from "./clock-skew";
import { normalizeDecodedDates, type NormalizeDecodedDatesOptions } from "./date-normalizer";
import { buildQueryString, extractErrorMessage, type QueryParamValue } from "./http";
import {
  composeAbortSignal,
  containsControlChar,
  createAbortError,
  FORBIDDEN_HEADER_KEYS,
  hasHeaderControlChar,
  isAbortLikeError,
  redactUrlSecrets,
  type ComposedAbort,
} from "./transport-utils";
import { safeHttpUrl } from "./url";

const DUAL_TRANSPORT_API_ERROR_BRAND = Symbol.for("@abeta.dev/core/DualTransportApiError");
const MAX_RETRY_AFTER_SECONDS = Math.floor(Number.MAX_SAFE_INTEGER / 1000);

const STATUS_ERROR_CODES = new Map<number, string>([
  [400, "bad_request"],
  [401, "unauthorized"],
  [403, "forbidden"],
  [404, "not_found"],
  [408, "timeout"],
  [409, "conflict"],
  [413, "payload_too_large"],
  [422, "unprocessable_entity"],
  [429, "rate_limited"],
]);

export interface BinaryCodec {
  /** Media type negotiated via `Accept` and matched against `Content-Type` (e.g. `"application/msgpack"`). */
  readonly mediaType: string;
  /** Encodes a JavaScript value into binary bytes for outbound requests. */
  encode(value: unknown): Uint8Array;
  /** Decodes a binary response buffer into a JavaScript value. */
  decode(bytes: Uint8Array): unknown;
  /** Wire transfer encoding for binary responses (default: `"binary"`; use `"base64"` for base64-wrapped payloads). */
  readonly wireEncoding?: "binary" | "base64" | undefined;
}

export interface DualTransportApiErrorOptions {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
  readonly retryAfterMs?: number | undefined;
  readonly requestId?: string | undefined;
  readonly cause?: unknown;
}

export interface DualTransportHeaderContext {
  readonly method: string;
  readonly url: string;
}

export interface DualTransportResponseMeta {
  readonly method: string;
  readonly url: string;
}

export type DualTransportHeadersInput =
  | Record<string, string>
  | Headers
  | ReadonlyArray<readonly [string, string]>;

export interface DualTransportClientOptions {
  /** Optional base URL (absolute `http:`/`https:` or relative prefix such as `"/api"`). */
  readonly baseUrl?: string | undefined;
  /** Injectable `fetch` implementation (default: `globalThis.fetch`). */
  readonly fetchImpl?: typeof fetch | undefined;
  /** Optional binary codec (e.g. MessagePack or CBOR) negotiated via `Accept` / `Content-Type`. */
  readonly binaryCodec?: BinaryCodec | undefined;
  /** Encode non-raw request bodies using `binaryCodec.encode()` when `binaryCodec` is set (default: `false`). */
  readonly encodeRequestBody?: boolean | undefined;
  /** Static default headers merged into every request. */
  readonly headers?: DualTransportHeadersInput | undefined;
  /** Dynamic per-request header resolver (e.g. rotating auth or CSRF headers). */
  readonly getHeaders?:
    | ((context: DualTransportHeaderContext) => DualTransportHeadersInput | Promise<DualTransportHeadersInput>)
    | undefined;
  /** Observer called for every received HTTP `Response` (even non-2xx) for clock-skew, cache-epoch, or version headers. */
  readonly onResponse?:
    | ((response: Response, meta: DualTransportResponseMeta) => void | Promise<void>)
    | undefined;
  /** Optional clock-skew tracker updated automatically from each response's HTTP `Date` header. */
  readonly clockSkewTracker?: ServerClockOffsetTracker | undefined;
  /** Normalize decoded `Date`, ISO-8601 strings, and `Map` values via `normalizeDecodedDates` (default: `true`). */
  readonly normalizeDates?: boolean | undefined;
  /** Optional configuration forwarded to `normalizeDecodedDates`. */
  readonly normalizeDatesOptions?: NormalizeDecodedDatesOptions | undefined;
  /** Default request timeout in milliseconds (disabled when omitted or `<= 0`). */
  readonly timeoutMs?: number | undefined;
  /** Default `RequestCredentials` mode forwarded to `fetch`. */
  readonly credentials?: RequestCredentials | undefined;
  /** Optional `RequestRedirect` mode forwarded to `fetch`. */
  readonly redirect?: RequestRedirect | undefined;
  /** Optional envelope unwrapper invoked on successful decoded payloads. */
  readonly unwrapData?: ((payload: unknown, response: Response) => unknown) | undefined;
  /** Injectable local clock in epoch milliseconds for deterministic `Retry-After` HTTP-date parsing. */
  readonly now?: (() => number) | undefined;
}

export interface DualTransportRequestOptions {
  readonly method?: string | undefined;
  readonly body?: unknown;
  readonly query?: Record<string, QueryParamValue> | undefined;
  readonly headers?: DualTransportHeadersInput | undefined;
  readonly signal?: AbortSignal | undefined;
  /** Per-request timeout override in ms (`0` disables a client-level default timeout). */
  readonly timeoutMs?: number | undefined;
  readonly credentials?: RequestCredentials | undefined;
  /** Optional per-request `RequestRedirect` override. */
  readonly redirect?: RequestRedirect | undefined;
  /** Override date normalization for this single request. */
  readonly normalizeDates?: boolean | undefined;
  /** Override request body encoding for this single request (`"json"` or `"binary"`). */
  readonly bodyEncoding?: "json" | "binary" | undefined;
}

export type DualTransportVerbOptions = Omit<DualTransportRequestOptions, "method" | "body">;

export interface DualTransportClient {
  request<T = unknown>(path: string, options?: DualTransportRequestOptions): Promise<T>;
  get<T = unknown>(path: string, options?: DualTransportVerbOptions): Promise<T>;
  post<T = unknown>(path: string, body?: unknown, options?: DualTransportVerbOptions): Promise<T>;
  put<T = unknown>(path: string, body?: unknown, options?: DualTransportVerbOptions): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown, options?: DualTransportVerbOptions): Promise<T>;
  delete<T = unknown>(path: string, options?: Omit<DualTransportRequestOptions, "method">): Promise<T>;
}

interface ValidatedBaseUrl {
  readonly normalized: string;
  readonly origin: string | null;
  readonly isRelative: boolean;
}

/** Cross-realm safe type guard for `DualTransportApiError` backed by `Symbol.for`. */
export function isDualTransportApiError(value: unknown): value is DualTransportApiError {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, DUAL_TRANSPORT_API_ERROR_BRAND)?.value === true
  );
}

/** Cross-realm safe structured HTTP error thrown by `createDualTransportClient`. */
export class DualTransportApiError extends Error {
  readonly [DUAL_TRANSPORT_API_ERROR_BRAND] = true;
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly retryAfterMs?: number | undefined;
  readonly requestId?: string | undefined;

  constructor(options: DualTransportApiErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "DualTransportApiError";
    this.status = options.status;
    this.code = options.code;
    if (options.details !== undefined) this.details = options.details;
    if (options.retryAfterMs !== undefined) this.retryAfterMs = options.retryAfterMs;
    if (options.requestId !== undefined) this.requestId = options.requestId;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static [Symbol.hasInstance](instance: unknown): boolean {
    if (this !== DualTransportApiError) {
      return Function.prototype[Symbol.hasInstance].call(this, instance);
    }
    return isDualTransportApiError(instance);
  }
}

function readOwnValue(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? Object.getOwnPropertyDescriptor(record, key)?.value : undefined;
}

function readNonEmptyString(record: Record<string, unknown>, key: string): string | undefined {
  const val = readOwnValue(record, key);
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function stripTrailingSlashes(raw: string): string {
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return raw.slice(0, end);
}

function normalizeMediaType(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  const semi = raw.indexOf(";");
  return (semi === -1 ? raw : raw.slice(0, semi)).trim().toLowerCase();
}

function isJsonMediaType(mediaType: string): boolean {
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

function defaultErrorCodeForStatus(status: number): string {
  return STATUS_ERROR_CODES.get(status) ?? (status >= 500 ? "server_error" : "http_error");
}

/**
 * Parses an RFC 9110 `Retry-After` header (non-negative delay-seconds or HTTP-date)
 * into non-negative milliseconds, returning `undefined` when absent, malformed, or overflowing.
 */
export function parseRetryAfterHeader(
  header: string | null | undefined,
  nowMs: number = Date.now()
): number | undefined {
  if (typeof header !== "string") return undefined;
  const trimmed = header.trim();
  if (trimmed.length === 0) return undefined;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) && seconds <= MAX_RETRY_AFTER_SECONDS ? seconds * 1000 : undefined;
  }

  const targetMs = parseStrictHttpDate(trimmed);
  if (targetMs === null || !Number.isFinite(nowMs)) return undefined;
  return Math.max(0, Math.round(targetMs - nowMs));
}

function appendQueryToUrl(url: string, query?: Record<string, QueryParamValue>): string {
  const qs = buildQueryString(query);
  if (!qs) return url;
  const hashIdx = url.indexOf("#");
  const basePart = hashIdx === -1 ? url : url.slice(0, hashIdx);
  const hashPart = hashIdx === -1 ? "" : url.slice(hashIdx);
  return `${basePart}${basePart.includes("?") ? "&" : "?"}${qs}${hashPart}`;
}

function validateBaseUrl(baseUrl: string | undefined): ValidatedBaseUrl {
  if (baseUrl === undefined) return { normalized: "", origin: null, isRelative: false };
  if (typeof baseUrl !== "string" || containsControlChar(baseUrl)) {
    throw new TypeError("Invalid DualTransportClient baseUrl: control characters are not permitted.");
  }
  const trimmed = baseUrl.trim();
  if (!trimmed) return { normalized: "", origin: null, isRelative: false };

  if (trimmed.startsWith("/")) {
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("/\\") ||
      trimmed.includes("\\") ||
      trimmed.includes("?") ||
      trimmed.includes("#")
    ) {
      throw new TypeError("Invalid DualTransportClient relative baseUrl.");
    }
    return { normalized: stripTrailingSlashes(trimmed), origin: null, isRelative: true };
  }

  const safe = safeHttpUrl(trimmed);
  if (!safe) {
    throw new TypeError(`Invalid DualTransportClient baseUrl: "${redactUrlSecrets(trimmed)}"`);
  }
  const parsed = new URL(safe);
  if (parsed.search || parsed.hash) {
    throw new TypeError("Invalid DualTransportClient baseUrl: query strings and fragments are not permitted.");
  }
  return { normalized: stripTrailingSlashes(safe), origin: parsed.origin, isRelative: false };
}

function validateBinaryCodec(codec: BinaryCodec | undefined): void {
  if (!codec) return;
  const trimmed = typeof codec.mediaType === "string" ? codec.mediaType.trim() : "";
  if (!trimmed || containsControlChar(trimmed)) {
    throw new TypeError("Invalid DualTransportClient binaryCodec.mediaType.");
  }
}

function resolveRequestUrl(
  base: ValidatedBaseUrl,
  path: string,
  query?: Record<string, QueryParamValue>
): string {
  if (typeof path !== "string" || containsControlChar(path)) {
    throw new DualTransportApiError({
      status: 0,
      code: "invalid_url",
      message: "Request path must be a valid string without control characters.",
    });
  }
  const trimmed = path.trim();
  if (!trimmed) {
    if (!base.normalized) {
      throw new DualTransportApiError({ status: 0, code: "invalid_url", message: "Request path must not be empty." });
    }
    return appendQueryToUrl(base.normalized, query);
  }

  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\/")
  ) {
    throw new DualTransportApiError({ status: 0, code: "invalid_url", message: "Protocol-relative URLs are rejected." });
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    const safe = safeHttpUrl(trimmed);
    if (!safe) {
      throw new DualTransportApiError({ status: 0, code: "invalid_url", message: "Only http(s) URLs are permitted." });
    }
    if (base.isRelative) {
      throw new DualTransportApiError({
        status: 0,
        code: "invalid_url",
        message: "Absolute URLs are rejected when client baseUrl is a relative path.",
      });
    }
    if (base.origin !== null && new URL(safe).origin !== base.origin) {
      throw new DualTransportApiError({
        status: 0,
        code: "invalid_url",
        message: "Cross-origin absolute URL rejected when client baseUrl is configured.",
      });
    }
    return appendQueryToUrl(safe, query);
  }

  if (!base.normalized) {
    return appendQueryToUrl(trimmed, query);
  }
  const suffix = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return appendQueryToUrl(`${base.normalized}${suffix}`, query);
}

function setHeaderEntry(target: Map<string, [string, string]>, key: string, value: string): void {
  const lower = key.toLowerCase();
  if (FORBIDDEN_HEADER_KEYS.has(lower)) return;
  if (!key.trim() || hasHeaderControlChar(key) || hasHeaderControlChar(value)) {
    throw new DualTransportApiError({
      status: 0,
      code: "invalid_header",
      message: "Request headers must not contain empty names or CRLF/NUL characters.",
    });
  }
  target.set(lower, [key, value]);
}

function applyHeadersInput(target: Map<string, [string, string]>, input?: DualTransportHeadersInput): void {
  if (!input) return;
  if (input instanceof Headers) {
    input.forEach((value, key) => setHeaderEntry(target, key, value));
    return;
  }
  const entries: Iterable<readonly [string, string]> = Array.isArray(input) ? input : Object.entries(input);
  for (const [key, value] of entries) {
    setHeaderEntry(target, key, value);
  }
}

function materializeHeaders(map: Map<string, [string, string]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [originalKey, value] of map.values()) {
    Object.defineProperty(out, originalKey, { value, writable: true, enumerable: true, configurable: true });
  }
  return out;
}

function isRawBodyInit(body: unknown): body is BodyInit {
  if (typeof FormData !== "undefined" && body instanceof FormData) return true;
  if (typeof Blob !== "undefined" && body instanceof Blob) return true;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return true;
  return body instanceof ArrayBuffer || ArrayBuffer.isView(body);
}

function copyBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function prepareRequestBody(
  body: unknown,
  headersMap: Map<string, [string, string]>,
  binaryCodec: BinaryCodec | undefined,
  useBinaryBody: boolean
): BodyInit | undefined {
  if (body === undefined) return undefined;
  if (isRawBodyInit(body)) {
    return body instanceof Uint8Array ? copyBytesToArrayBuffer(body) : body;
  }

  const existingCt = headersMap.get("content-type")?.[1];
  if (typeof body === "string" && existingCt !== undefined && !isJsonMediaType(normalizeMediaType(existingCt))) {
    return body;
  }

  if (useBinaryBody && binaryCodec) {
    if (!headersMap.has("content-type")) headersMap.set("content-type", ["Content-Type", binaryCodec.mediaType]);
    return copyBytesToArrayBuffer(binaryCodec.encode(body));
  }

  if (!headersMap.has("content-type")) headersMap.set("content-type", ["Content-Type", "application/json"]);
  return JSON.stringify(body);
}

function decodeBase64ToBytes(encoded: string): Uint8Array {
  const cleaned = encoded.trim();
  if (cleaned.length === 0) return new Uint8Array(0);
  if (typeof globalThis.atob !== "function") {
    throw new Error("Base64 decoding requires globalThis.atob.");
  }
  const binary = globalThis.atob(cleaned);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

async function decodeBinaryBody(response: Response, codec: BinaryCodec): Promise<unknown> {
  if (codec.wireEncoding === "base64") {
    const text = await response.text();
    return text.trim().length === 0 ? undefined : codec.decode(decodeBase64ToBytes(text));
  }
  const buf = await response.arrayBuffer();
  return buf.byteLength === 0 ? undefined : codec.decode(new Uint8Array(buf));
}

function parseTextBody(text: string, mediaType: string, isOk: boolean): unknown {
  if (isJsonMediaType(mediaType)) {
    return JSON.parse(text) as unknown;
  }
  if (mediaType.length > 0) {
    return text;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    if (!isOk) return text;
    throw err;
  }
}

async function decodeResponsePayload(
  response: Response,
  method: string,
  binaryCodec: BinaryCodec | undefined
): Promise<unknown> {
  if (response.status === 204 || response.status === 205 || method === "HEAD") {
    return undefined;
  }

  const mediaType = normalizeMediaType(response.headers.get("content-type"));
  const codecMediaType = binaryCodec ? normalizeMediaType(binaryCodec.mediaType) : "";
  if (binaryCodec && codecMediaType.length > 0 && mediaType === codecMediaType) {
    return decodeBinaryBody(response, binaryCodec);
  }

  const text = await response.text();
  return text.trim().length === 0 ? undefined : parseTextBody(text, mediaType, response.ok);
}

function readRequestId(response: Response, payload: unknown): string | undefined {
  const headerId =
    response.headers.get("x-request-id") ??
    response.headers.get("x-correlation-id") ??
    response.headers.get("request-id");
  if (headerId && headerId.trim().length > 0) return headerId.trim();
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    return readNonEmptyString(rec, "requestId") ?? readNonEmptyString(rec, "request_id");
  }
  return undefined;
}

function extractErrorDetails(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return undefined;
  const rec = payload as Record<string, unknown>;
  const nestedErr = readOwnValue(rec, "error");
  if (nestedErr && typeof nestedErr === "object") {
    const errRec = nestedErr as Record<string, unknown>;
    const inner = readOwnValue(errRec, "details") ?? readOwnValue(errRec, "fields");
    if (inner !== undefined) return inner;
  }
  return readOwnValue(rec, "details") ?? readOwnValue(rec, "fields") ?? readOwnValue(rec, "errors") ?? payload;
}

function extractErrorCode(payload: unknown, status: number): string {
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    const directCode = readNonEmptyString(rec, "code");
    if (directCode) return directCode;
    const nestedErr = readOwnValue(rec, "error");
    if (nestedErr && typeof nestedErr === "object") {
      const nestedCode = readNonEmptyString(nestedErr as Record<string, unknown>, "code");
      if (nestedCode) return nestedCode;
    }
  }
  return defaultErrorCodeForStatus(status);
}

function buildHttpApiError(response: Response, payload: unknown, nowMs: number): DualTransportApiError {
  const fallbackMsg = response.statusText ? `${response.status} ${response.statusText}` : `HTTP ${response.status}`;
  return new DualTransportApiError({
    status: response.status,
    code: extractErrorCode(payload, response.status),
    message: redactUrlSecrets(extractErrorMessage(payload, fallbackMsg)),
    details: extractErrorDetails(payload),
    retryAfterMs: parseRetryAfterHeader(response.headers.get("retry-after"), nowMs),
    requestId: readRequestId(response, payload),
  });
}

function mapTransportFailure(
  err: unknown,
  externalSignal: AbortSignal | undefined,
  didTimeout: boolean,
  timeoutMs: number | undefined
): never {
  if (didTimeout) {
    throw new DualTransportApiError({
      status: 408,
      code: "timeout",
      message: `Request timed out after ${timeoutMs}ms`,
      cause: err,
    });
  }
  if (externalSignal?.aborted || isAbortLikeError(err)) throw err;
  throw new DualTransportApiError({
    status: 0,
    code: "network",
    message: redactUrlSecrets(extractErrorMessage(err, "Network request failed")),
    cause: err,
  });
}

function resolveFetchImpl(fetchImpl?: typeof fetch): typeof fetch {
  const fn = fetchImpl ?? globalThis.fetch;
  if (typeof fn !== "function") {
    throw new DualTransportApiError({ status: 0, code: "network", message: "No fetch implementation available." });
  }
  return fn;
}

interface ResolvedClientContext {
  readonly base: ValidatedBaseUrl;
  readonly options: DualTransportClientOptions;
  readonly now: () => number;
  readonly defaultNormalizeDates: boolean;
}

async function buildMergedHeaders(
  ctx: ResolvedClientContext,
  req: DualTransportRequestOptions,
  method: string,
  url: string
): Promise<Map<string, [string, string]>> {
  const headersMap = new Map<string, [string, string]>();
  const acceptValue = ctx.options.binaryCodec
    ? `${ctx.options.binaryCodec.mediaType}, application/json`
    : "application/json";
  headersMap.set("accept", ["Accept", acceptValue]);
  applyHeadersInput(headersMap, ctx.options.headers);
  if (ctx.options.getHeaders) {
    applyHeadersInput(headersMap, await ctx.options.getHeaders({ method, url }));
  }
  applyHeadersInput(headersMap, req.headers);
  return headersMap;
}

async function decodeOrThrowHttpError(
  response: Response,
  method: string,
  ctx: ResolvedClientContext,
  req: DualTransportRequestOptions,
  composed: ComposedAbort
): Promise<unknown> {
  let payload: unknown;
  try {
    payload = await decodeResponsePayload(response, method, ctx.options.binaryCodec);
  } catch (err) {
    if (composed.didTimeout() || req.signal?.aborted || isAbortLikeError(err)) {
      mapTransportFailure(err, req.signal, composed.didTimeout(), composed.timeoutMs);
    }
    if (!response.ok) throw buildHttpApiError(response, undefined, ctx.now());
    throw new DualTransportApiError({
      status: response.status,
      code: "decode_error",
      message: redactUrlSecrets(extractErrorMessage(err, "Failed to decode response payload")),
      requestId: readRequestId(response, undefined),
      cause: err,
    });
  }
  if (!response.ok) throw buildHttpApiError(response, payload, ctx.now());
  return payload;
}

async function executeRequest<T>(
  ctx: ResolvedClientContext,
  path: string,
  req: DualTransportRequestOptions
): Promise<T> {
  const method = (req.method ?? "GET").toUpperCase();
  const url = resolveRequestUrl(ctx.base, path, req.query);
  const effectiveTimeout = req.timeoutMs !== undefined ? req.timeoutMs : ctx.options.timeoutMs;
  const composed = composeAbortSignal(req.signal, effectiveTimeout, "Request");

  try {
    if (req.signal?.aborted) throw req.signal.reason ?? createAbortError();
    const headersMap = await buildMergedHeaders(ctx, req, method, url);
    if (composed.didTimeout()) mapTransportFailure(composed.signal?.reason, req.signal, true, composed.timeoutMs);
    if (req.signal?.aborted) throw req.signal.reason ?? createAbortError();

    const useBinaryBody =
      req.bodyEncoding === "binary" || (req.bodyEncoding === undefined && Boolean(ctx.options.encodeRequestBody));
    const encodedBody = prepareRequestBody(req.body, headersMap, ctx.options.binaryCodec, useBinaryBody);

    const fetchInit: RequestInit = { method, headers: materializeHeaders(headersMap) };
    if (encodedBody !== undefined) fetchInit.body = encodedBody;
    if (composed.signal !== undefined) fetchInit.signal = composed.signal;
    const credentials = req.credentials ?? ctx.options.credentials;
    if (credentials !== undefined) fetchInit.credentials = credentials;
    const redirect = req.redirect ?? ctx.options.redirect;
    if (redirect !== undefined) fetchInit.redirect = redirect;

    let response: Response;
    try {
      response = await resolveFetchImpl(ctx.options.fetchImpl)(url, fetchInit);
    } catch (err) {
      mapTransportFailure(err, req.signal, composed.didTimeout(), composed.timeoutMs);
    }

    ctx.options.clockSkewTracker?.updateFromHttpDate(response.headers.get("date"), ctx.now());
    if (ctx.options.onResponse) await ctx.options.onResponse(response, { method, url });

    const payload = await decodeOrThrowHttpError(response, method, ctx, req, composed);
    const shouldNormalize = req.normalizeDates ?? ctx.defaultNormalizeDates;
    const normalized =
      shouldNormalize && payload !== undefined
        ? normalizeDecodedDates(payload, ctx.options.normalizeDatesOptions)
        : payload;

    return (ctx.options.unwrapData ? ctx.options.unwrapData(normalized, response) : normalized) as T;
  } finally {
    composed.cleanup();
  }
}

/**
 * Creates a zero-dependency dual-transport HTTP client supporting JSON and optional
 * caller-injected binary codecs (MessagePack, CBOR, etc.), structured `DualTransportApiError`,
 * `Retry-After` parsing, HTTP `Date` clock-skew observation, recursive `Date`/`Map` normalization,
 * fail-closed origin pinning, and leak-free `AbortSignal` + timeout composition.
 */
export function createDualTransportClient(options: DualTransportClientOptions = {}): DualTransportClient {
  validateBinaryCodec(options.binaryCodec);
  const ctx: ResolvedClientContext = {
    base: validateBaseUrl(options.baseUrl),
    options,
    now: options.now ?? Date.now,
    defaultNormalizeDates: options.normalizeDates ?? true,
  };
  const request = <T = unknown>(path: string, req: DualTransportRequestOptions = {}): Promise<T> =>
    executeRequest<T>(ctx, path, req);
  const withBody = <T = unknown>(method: string, path: string, body?: unknown, req?: DualTransportVerbOptions) =>
    request<T>(path, body !== undefined ? { ...req, method, body } : { ...req, method });

  return {
    request,
    get: <T = unknown>(path: string, req?: DualTransportVerbOptions) => request<T>(path, { ...req, method: "GET" }),
    post: <T = unknown>(path: string, body?: unknown, req?: DualTransportVerbOptions) =>
      withBody<T>("POST", path, body, req),
    put: <T = unknown>(path: string, body?: unknown, req?: DualTransportVerbOptions) =>
      withBody<T>("PUT", path, body, req),
    patch: <T = unknown>(path: string, body?: unknown, req?: DualTransportVerbOptions) =>
      withBody<T>("PATCH", path, body, req),
    delete: <T = unknown>(path: string, req?: Omit<DualTransportRequestOptions, "method">) =>
      request<T>(path, { ...req, method: "DELETE" }),
  };
}

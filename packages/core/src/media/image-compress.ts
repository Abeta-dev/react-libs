import {
  DEFAULT_MAX_INPUT_DIMENSION,
  DEFAULT_MAX_INPUT_PIXELS,
  assertAllowedOutputMime,
  assertImageDimensionsWithinLimits,
  assertSafeRasterMime,
  inspectImageBlobHeader,
  isCompressibleRasterMime,
  readJpegExifOrientation,
} from "./image-headers";
import { encodeThumbHashBase64, rgbaToThumbHash } from "./thumbhash";

export {
  DEFAULT_MAX_INPUT_DIMENSION,
  DEFAULT_MAX_INPUT_PIXELS,
  isCompressibleRasterMime,
  readJpegExifOrientation,
};

export const DEFAULT_MAX_IMAGE_DIMENSION = 1920;
export const DEFAULT_IMAGE_QUALITY = 0.82;
export const DEFAULT_FALLBACK_JPEG_QUALITY = 0.84;
export const DEFAULT_MAX_INPUT_BYTES = 25 * 1024 * 1024;

const MAX_QUALITY_ATTEMPTS = 4;
const MIN_RETRY_QUALITY = 0.1;
const QUALITY_STEP = 0.14;
const THUMBHASH_SAMPLE_MAX_DIM = 32;

const SAFARI_UA_RE = /Safari/i;
const NON_SAFARI_UA_RE = /(?:Chrome|Chromium|CriOS|Edg|EdgA|EdgiOS|OPR|Opera|FxiOS|Firefox|Android)/i;
const IOS_DEVICE_RE = /\b(?:iPhone|iPad|iPod)\b/i;
const APPLE_WEBKIT_RE = /AppleWebKit/i;

export type ImageOutputMimeType = "image/webp" | "image/jpeg" | "image/png";

export type ExifOrientationMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface DecodedImageLike {
  /** Underlying drawImage source (e.g. browser `ImageBitmap`); defaults to this object when omitted. */
  readonly source?: unknown;
  readonly width: number;
  readonly height: number;
  close?: (() => void) | undefined;
  /** True when the decoder already baked EXIF orientation into the pixel buffer. */
  readonly orientationApplied?: boolean | undefined;
}

export interface Canvas2DContextLike {
  transform?: ((a: number, b: number, c: number, d: number, e: number, f: number) => void) | undefined;
  drawImage(image: unknown, dx: number, dy: number, dWidth: number, dHeight: number): void;
  getImageData?:
    | ((sx: number, sy: number, sw: number, sh: number) => {
        readonly data: Uint8ClampedArray | Uint8Array;
      })
    | undefined;
}

export interface CanvasSurfaceLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): Canvas2DContextLike | null;
  convertToBlob?: ((options?: { type?: string; quality?: number }) => Promise<Blob>) | undefined;
  toBlob?: ((callback: (blob: Blob | null) => void, type?: string, quality?: number) => void) | undefined;
}

export interface CompressImageOptions {
  /** Maximum output width or height in pixels (default: `1920`). */
  readonly maxDimension?: number | undefined;
  /** Lossy encoder quality in `(0, 1]` (default: `0.82`). */
  readonly quality?: number | undefined;
  /** Desired output MIME type (default: `"image/webp"`). */
  readonly outputType?: ImageOutputMimeType | undefined;
  /** Fallback MIME type when WebP canvas encoding degrades to PNG (default: `"image/jpeg"`). */
  readonly fallbackOutputType?: "image/jpeg" | "image/png" | undefined;
  /** Maximum allowed input blob size in bytes before rejection (default: `25 MiB`). */
  readonly maxInputBytes?: number | undefined;
  /** Maximum allowed source width or height in pixels to prevent decompression bombs (default: `16_384`). */
  readonly maxInputDimension?: number | undefined;
  /** Maximum allowed source pixel area (`width * height`) to prevent decompression bombs (default: `64_000_000`). */
  readonly maxInputPixels?: number | undefined;
  /** Optional ceiling on output blob size in bytes; retries with lower lossy quality. */
  readonly maxOutputBytes?: number | undefined;
  /** Optional User-Agent override for deterministic Safari WebP fallback checks. */
  readonly userAgent?: string | undefined;
  /** Optional cancellation signal checked before and during async compression steps. */
  readonly signal?: AbortSignal | undefined;
  /** Override whether EXIF orientation transforms are applied on canvas redraw. */
  readonly applyExifOrientation?: boolean | undefined;
  /** Return the original blob when Canvas/ImageBitmap APIs are unavailable (default: `true`). */
  readonly allowPassthrough?: boolean | undefined;
  /**
   * When `true`, safely pass through the original blob (`reencoded: false`) instead of rejecting
   * when `!isCompressibleRasterMime(file.type)` (e.g. `image/heic`, `image/heif`, `image/gif`,
   * `image/avif`) or when image decoding fails. Security checks (SVG/XML/HTML rejection,
   * `maxInputBytes`, decompression bomb limits, and `AbortSignal`) still fail closed.
   * Default: `false`.
   */
  readonly passthroughOnDecodeError?: boolean | undefined;
  /** When `true`, sample pixels and attach a compact Base64 ThumbHash if `getImageData` is available. */
  readonly generateThumbHash?: boolean | undefined;
  /** Injectable image decoder for deterministic Node/jsdom tests or custom pipelines. */
  readonly decodeBitmap?: ((file: Blob) => Promise<DecodedImageLike>) | undefined;
  /** Injectable canvas factory for deterministic Node/jsdom tests or custom renderers. */
  readonly createCanvas?: ((width: number, height: number) => CanvasSurfaceLike | null) | undefined;
}

export interface CompressedImageResult {
  readonly blob: Blob;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly originalBytes: number;
  readonly compressedBytes: number;
  readonly exifOrientation: number;
  /** `true` when redrawn onto a clean canvas (EXIF/GPS stripped); `false` on passthrough fallback. */
  readonly reencoded: boolean;
  /** Base64-encoded ThumbHash when `generateThumbHash: true` and pixel readback is available. */
  readonly thumbHash?: string | undefined;
}

export interface ImageCompressWorkerRequest {
  readonly id?: string | number | undefined;
  readonly file: Blob;
  readonly options?: CompressImageOptions | undefined;
}

export type ImageCompressWorkerResponse =
  | {
      readonly id?: string | number | undefined;
      readonly ok: true;
      readonly result: CompressedImageResult;
    }
  | {
      readonly id?: string | number | undefined;
      readonly ok: false;
      readonly error: string;
    };

export interface ImageCompressWorkerHandlerConfig {
  readonly defaultOptions?: CompressImageOptions | undefined;
  readonly postMessage?: ((message: ImageCompressWorkerResponse) => void) | undefined;
  readonly compress?:
    | ((file: Blob, options?: CompressImageOptions) => Promise<CompressedImageResult>)
    | undefined;
}

function makeAbortError(): Error {
  const err = new Error("Image compression aborted");
  err.name = "AbortError";
  return err;
}

function releaseCanvasSurface(canvas: CanvasSurfaceLike | null): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore read-only dimensions on custom mock canvas adapters.
  }
}

function safeCloseBitmap(bitmap: DecodedImageLike): void {
  try {
    bitmap.close?.();
  } catch {
    // Isolate close errors so compression result/failure is never masked.
  }
}

function resolveUserAgent(userAgent: string | undefined): string {
  if (userAgent !== undefined) return userAgent;
  if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") {
    return navigator.userAgent;
  }
  return "";
}

/**
 * Guards against Safari / iOS WebKit silently degrading `image/webp` canvas encoding to `image/png`.
 */
export function shouldFallbackWebpToPng(mimeType: string, userAgent?: string): boolean {
  if (mimeType.trim().toLowerCase() !== "image/webp") {
    return false;
  }
  const ua = resolveUserAgent(userAgent);
  if (!ua) return false;

  const isIosWebKit = IOS_DEVICE_RE.test(ua) && APPLE_WEBKIT_RE.test(ua);
  const isSafari = SAFARI_UA_RE.test(ua) && !NON_SAFARI_UA_RE.test(ua);
  return isSafari || isIosWebKit;
}

/**
 * Computes aspect-ratio-preserving target dimensions bounded by `maxDimension` without upscaling.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("Image width and height must be positive finite numbers");
  }
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    throw new RangeError("maxDimension must be a positive finite number");
  }

  if (width <= maxDimension && height <= maxDimension) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }

  const scale = Math.min(maxDimension / width, maxDimension / height);
  const cap = Math.max(1, Math.floor(maxDimension));
  return {
    width: Math.min(cap, Math.max(1, Math.round(width * scale))),
    height: Math.min(cap, Math.max(1, Math.round(height * scale))),
  };
}

/**
 * Returns the 2D canvas affine matrix `[a, b, c, d, e, f]` that bakes EXIF orientation `1..8`
 * into an output canvas of `(width, height)`.
 */
export function getExifOrientationTransform(
  orientation: number,
  width: number,
  height: number
): ExifOrientationMatrix {
  switch (orientation) {
    case 2:
      return [-1, 0, 0, 1, width, 0];
    case 3:
      return [-1, 0, 0, -1, width, height];
    case 4:
      return [1, 0, 0, -1, 0, height];
    case 5:
      return [0, 1, 1, 0, 0, 0];
    case 6:
      return [0, 1, -1, 0, width, 0];
    case 7:
      return [0, -1, -1, 0, width, height];
    case 8:
      return [0, -1, 1, 0, 0, height];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

function createDefaultCanvas(width: number, height: number): CanvasSurfaceLike | null {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height) as unknown as CanvasSurfaceLike;
  }
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as CanvasSurfaceLike;
  }
  return null;
}

async function decodeDefaultBitmap(file: Blob): Promise<DecodedImageLike> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("createImageBitmap is unavailable");
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      orientationApplied: true,
      close: () => bitmap.close(),
    };
  } catch {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      orientationApplied: false,
      close: () => bitmap.close(),
    };
  }
}

function encodeCanvasSurface(
  canvas: CanvasSurfaceLike,
  mimeType: ImageOutputMimeType,
  quality: number
): Promise<Blob> {
  if (typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob({ type: mimeType, quality });
  }
  if (typeof canvas.toBlob === "function") {
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob?.((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Canvas failed to encode image blob"));
        }
      }, mimeType, quality);
    });
  }
  return Promise.reject(new Error("Canvas surface supports neither convertToBlob nor toBlob"));
}

function validateCompressionOptions(
  file: Blob,
  options: CompressImageOptions | undefined
): {
  maxDimension: number;
  quality: number;
  outputType: ImageOutputMimeType;
  fallbackOutputType: "image/jpeg" | "image/png";
  maxInputBytes: number;
  maxInputDimension: number;
  maxInputPixels: number;
  maxOutputBytes: number | undefined;
  allowPassthrough: boolean;
  passthroughOnDecodeError: boolean;
} {
  assertSafeRasterMime(file.type);

  const outputType = options?.outputType ?? "image/webp";
  const fallbackOutputType = options?.fallbackOutputType ?? "image/jpeg";
  assertAllowedOutputMime(outputType, false);
  assertAllowedOutputMime(fallbackOutputType, true);

  const maxInputBytes = options?.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  if (!Number.isFinite(maxInputBytes) || maxInputBytes <= 0) {
    throw new RangeError("maxInputBytes must be a positive finite number");
  }
  if (file.size > maxInputBytes) {
    throw new RangeError(`Input image (${file.size} bytes) exceeds maxInputBytes (${maxInputBytes})`);
  }

  const maxInputDimension = options?.maxInputDimension ?? DEFAULT_MAX_INPUT_DIMENSION;
  if (!Number.isFinite(maxInputDimension) || maxInputDimension <= 0) {
    throw new RangeError("maxInputDimension must be a positive finite number");
  }

  const maxInputPixels = options?.maxInputPixels ?? DEFAULT_MAX_INPUT_PIXELS;
  if (!Number.isFinite(maxInputPixels) || maxInputPixels <= 0) {
    throw new RangeError("maxInputPixels must be a positive finite number");
  }

  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    throw new RangeError("maxDimension must be a positive finite number");
  }

  const quality = options?.quality ?? DEFAULT_IMAGE_QUALITY;
  if (!Number.isFinite(quality) || quality <= 0 || quality > 1) {
    throw new RangeError("quality must be a finite number in (0, 1]");
  }

  const maxOutputBytes = options?.maxOutputBytes;
  if (maxOutputBytes !== undefined && (!Number.isFinite(maxOutputBytes) || maxOutputBytes <= 0)) {
    throw new RangeError("maxOutputBytes must be a positive finite number");
  }

  return {
    maxDimension,
    quality,
    outputType,
    fallbackOutputType,
    maxInputBytes,
    maxInputDimension,
    maxInputPixels,
    maxOutputBytes,
    allowPassthrough: options?.allowPassthrough ?? true,
    passthroughOnDecodeError: options?.passthroughOnDecodeError ?? false,
  };
}

function makePassthroughResult(file: Blob, exifOrientation: number): CompressedImageResult {
  return {
    blob: file,
    mimeType: file.type || "application/octet-stream",
    width: 0,
    height: 0,
    originalBytes: file.size,
    compressedBytes: file.size,
    exifOrientation,
    reencoded: false,
  };
}

function sampleThumbHashFromCanvas(
  source: CanvasSurfaceLike,
  createCanvas: (w: number, h: number) => CanvasSurfaceLike | null,
  width: number,
  height: number
): string | undefined {
  const sampleDims = computeTargetDimensions(width, height, THUMBHASH_SAMPLE_MAX_DIM);
  const thumbCanvas = createCanvas(sampleDims.width, sampleDims.height);
  try {
    const thumbCtx = thumbCanvas?.getContext("2d") ?? null;
    if (!thumbCtx || typeof thumbCtx.getImageData !== "function") {
      return undefined;
    }
    thumbCtx.drawImage(source, 0, 0, sampleDims.width, sampleDims.height);
    const imageData = thumbCtx.getImageData(0, 0, sampleDims.width, sampleDims.height);
    return encodeThumbHashBase64(rgbaToThumbHash(sampleDims.width, sampleDims.height, imageData.data));
  } finally {
    releaseCanvasSurface(thumbCanvas);
  }
}

async function encodeWithFallbackAndCap(params: {
  canvas: CanvasSurfaceLike;
  initialMime: ImageOutputMimeType;
  fallbackMime: "image/jpeg" | "image/png";
  initialQuality: number;
  maxOutputBytes: number | undefined;
  signal: AbortSignal | undefined;
}): Promise<{ blob: Blob; mimeType: ImageOutputMimeType }> {
  let mime = params.initialMime;
  let quality = params.initialQuality;
  let lastBlob: Blob | null = null;

  for (let attempt = 0; attempt < MAX_QUALITY_ATTEMPTS; attempt += 1) {
    if (params.signal?.aborted) throw makeAbortError();
    let blob = await encodeCanvasSurface(params.canvas, mime, quality);

    if (mime === "image/webp" && blob.type && blob.type !== "image/webp") {
      mime = params.fallbackMime;
      quality = Math.min(quality, DEFAULT_FALLBACK_JPEG_QUALITY);
      blob = await encodeCanvasSurface(params.canvas, mime, quality);
    }

    lastBlob = blob;
    if (params.maxOutputBytes === undefined || blob.size <= params.maxOutputBytes) {
      return { blob, mimeType: mime };
    }
    if (mime === "image/png" || quality <= MIN_RETRY_QUALITY) {
      break;
    }
    quality = Math.max(MIN_RETRY_QUALITY, Number((quality - QUALITY_STEP).toFixed(4)));
  }

  throw new RangeError(
    `Compressed image (${lastBlob?.size ?? 0} bytes) exceeds maxOutputBytes (${params.maxOutputBytes})`
  );
}

function drawOrientedBitmapToCanvas(
  ctx: Canvas2DContextLike,
  bitmap: DecodedImageLike,
  exifOrientation: number,
  shouldApplyOrientation: boolean,
  swapsAxes: boolean,
  target: { width: number; height: number }
): void {
  if (shouldApplyOrientation && exifOrientation > 1) {
    const [a, b, c, d, e, f] = getExifOrientationTransform(
      exifOrientation,
      target.width,
      target.height
    );
    ctx.transform?.(a, b, c, d, e, f);
  }
  const drawWidth = swapsAxes ? target.height : target.width;
  const drawHeight = swapsAxes ? target.width : target.height;
  ctx.drawImage(bitmap.source ?? bitmap, 0, 0, drawWidth, drawHeight);
}

async function renderAndEncodeBitmap(params: {
  file: Blob;
  bitmap: DecodedImageLike;
  exifOrientation: number;
  cfg: ReturnType<typeof validateCompressionOptions>;
  options: CompressImageOptions | undefined;
  createCanvas: (width: number, height: number) => CanvasSurfaceLike | null;
}): Promise<CompressedImageResult> {
  const { file, bitmap, exifOrientation, cfg, options, createCanvas } = params;
  if (options?.signal?.aborted) {
    throw makeAbortError();
  }

  assertImageDimensionsWithinLimits(
    bitmap.width,
    bitmap.height,
    cfg.maxInputDimension,
    cfg.maxInputPixels
  );

  const shouldApplyOrientation =
    options?.applyExifOrientation ?? bitmap.orientationApplied !== true;
  const swapsAxes = shouldApplyOrientation && exifOrientation >= 5 && exifOrientation <= 8;
  const orientedWidth = swapsAxes ? bitmap.height : bitmap.width;
  const orientedHeight = swapsAxes ? bitmap.width : bitmap.height;
  const target = computeTargetDimensions(orientedWidth, orientedHeight, cfg.maxDimension);

  const canvas = createCanvas(target.width, target.height);
  try {
    const ctx = canvas?.getContext("2d") ?? null;
    if (!canvas || !ctx) {
      if (!cfg.allowPassthrough) {
        throw new Error("2D canvas context is unavailable");
      }
      return makePassthroughResult(file, exifOrientation);
    }

    drawOrientedBitmapToCanvas(ctx, bitmap, exifOrientation, shouldApplyOrientation, swapsAxes, target);

    const initialMime: ImageOutputMimeType = shouldFallbackWebpToPng(
      cfg.outputType,
      options?.userAgent
    )
      ? cfg.fallbackOutputType
      : cfg.outputType;

    const encoded = await encodeWithFallbackAndCap({
      canvas,
      initialMime,
      fallbackMime: cfg.fallbackOutputType,
      initialQuality: cfg.quality,
      maxOutputBytes: cfg.maxOutputBytes,
      signal: options?.signal,
    });

    const thumbHash = options?.generateThumbHash
      ? sampleThumbHashFromCanvas(canvas, createCanvas, target.width, target.height)
      : undefined;

    return {
      blob: encoded.blob,
      mimeType: encoded.blob.type || encoded.mimeType,
      width: target.width,
      height: target.height,
      originalBytes: file.size,
      compressedBytes: encoded.blob.size,
      exifOrientation,
      reencoded: true,
      ...(thumbHash !== undefined ? { thumbHash } : {}),
    };
  } finally {
    releaseCanvasSurface(canvas);
  }
}

function shouldSkipDecodePassthrough(
  file: Blob,
  isGif: boolean,
  passthroughOnDecodeError: boolean
): boolean {
  if (!passthroughOnDecodeError) return false;
  if (isGif) return true;
  const baseMime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (baseMime === "" || baseMime === "application/octet-stream") return false;
  return !isCompressibleRasterMime(baseMime);
}

/**
 * Compresses an image `Blob` on a fresh canvas / `OffscreenCanvas`, rejecting SVG/XML/HTML
 * payloads and pre-decode decompression bombs, stripping all EXIF/GPS metadata, baking EXIF
 * orientation (`1..8`) when needed, guarding Safari WebP-to-PNG fallback, releasing GPU
 * canvas buffers, and falling back gracefully to passthrough when canvas is unavailable.
 */
export async function compressImageBlob(
  file: Blob,
  options?: CompressImageOptions
): Promise<CompressedImageResult> {
  if (options?.signal?.aborted) {
    throw makeAbortError();
  }

  const cfg = validateCompressionOptions(file, options);
  const { exifOrientation, probedDimensions, isGif } = await inspectImageBlobHeader(file);
  if (options?.signal?.aborted) {
    throw makeAbortError();
  }
  if (probedDimensions !== null) {
    assertImageDimensionsWithinLimits(
      probedDimensions.width,
      probedDimensions.height,
      cfg.maxInputDimension,
      cfg.maxInputPixels
    );
  }
  if (file.size === 0 || shouldSkipDecodePassthrough(file, isGif, cfg.passthroughOnDecodeError)) {
    return makePassthroughResult(file, exifOrientation);
  }

  const hasDecoder = options?.decodeBitmap !== undefined || typeof createImageBitmap === "function";
  const createCanvas = options?.createCanvas ?? createDefaultCanvas;
  const hasCanvasRuntime =
    options?.createCanvas !== undefined ||
    typeof OffscreenCanvas !== "undefined" ||
    (typeof document !== "undefined" && typeof document.createElement === "function");

  if (!hasDecoder || !hasCanvasRuntime) {
    if (!cfg.allowPassthrough) {
      throw new Error("Canvas image compression is unavailable in this environment");
    }
    return makePassthroughResult(file, exifOrientation);
  }

  const decode = options?.decodeBitmap ?? decodeDefaultBitmap;
  let bitmap: DecodedImageLike;
  try {
    bitmap = await decode(file);
  } catch (err) {
    if (options?.signal?.aborted) {
      throw makeAbortError();
    }
    if (cfg.passthroughOnDecodeError) {
      return makePassthroughResult(file, exifOrientation);
    }
    throw err;
  }

  try {
    return await renderAndEncodeBitmap({
      file,
      bitmap,
      exifOrientation,
      cfg,
      options,
      createCanvas,
    });
  } finally {
    safeCloseBitmap(bitmap);
  }
}

function postWorkerMessage(
  customPost: ((message: ImageCompressWorkerResponse) => void) | undefined,
  message: ImageCompressWorkerResponse
): void {
  if (customPost) {
    customPost(message);
    return;
  }
  const globalScope = globalThis as { postMessage?: (msg: unknown) => void };
  if (typeof globalScope.postMessage === "function") {
    globalScope.postMessage(message);
  }
}

/**
 * Creates a pure Web Worker `onmessage` handler wrapping `compressImageBlob` so consumer
 * applications can stand up an off-main-thread compression worker in 3 lines of code.
 */
export function createImageCompressWorkerHandler(
  config?: ImageCompressWorkerHandlerConfig
): (event: { readonly data: ImageCompressWorkerRequest }) => Promise<ImageCompressWorkerResponse> {
  const runCompress = config?.compress ?? compressImageBlob;

  return async (event) => {
    const payload = event?.data;
    const idField = payload?.id !== undefined ? { id: payload.id } : {};

    if (!payload || !(payload.file instanceof Blob)) {
      const errorResponse: ImageCompressWorkerResponse = {
        ...idField,
        ok: false,
        error: "Invalid image compression worker payload",
      };
      postWorkerMessage(config?.postMessage, errorResponse);
      return errorResponse;
    }

    try {
      const mergedOptions: CompressImageOptions | undefined =
        config?.defaultOptions || payload.options
          ? { ...config?.defaultOptions, ...payload.options }
          : undefined;
      const result = await runCompress(payload.file, mergedOptions);
      const okResponse: ImageCompressWorkerResponse = { ...idField, ok: true, result };
      postWorkerMessage(config?.postMessage, okResponse);
      return okResponse;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Image compression failed";
      const failResponse: ImageCompressWorkerResponse = { ...idField, ok: false, error: message };
      postWorkerMessage(config?.postMessage, failResponse);
      return failResponse;
    }
  };
}

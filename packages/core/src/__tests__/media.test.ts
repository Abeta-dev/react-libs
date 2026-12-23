import { inflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_IMAGE_DIMENSION,
  DEFAULT_MAX_INPUT_DIMENSION,
  DEFAULT_MAX_INPUT_PIXELS,
  MAX_THUMBHASH_BYTES,
  MIN_THUMBHASH_BYTES,
  compressImageBlob,
  computeTargetDimensions,
  createImageCompressWorkerHandler,
  decodeThumbHashBase64,
  encodeThumbHashBase64,
  getExifOrientationTransform,
  isCompressibleRasterMime,
  readJpegExifOrientation,
  rgbaToThumbHash,
  shouldFallbackWebpToPng,
  thumbHashToApproximateAspectRatio,
  thumbHashToAverageRgba,
  thumbHashToDataUrl,
  thumbHashToRgba,
  type Canvas2DContextLike,
  type CanvasSurfaceLike,
  type DecodedImageLike,
  type ImageCompressWorkerResponse,
} from "@abeta.dev/core/media";

/** Builds a minimal valid JPEG byte stream containing an EXIF APP1 segment with tag 0x0112. */
function buildJpegWithExifOrientation(
  orientation: number,
  endian: "II" | "MM",
  opts: {
    prefixSegments?: Uint8Array[];
    extraTagBefore?: boolean;
    fieldType?: number;
    count?: number;
    tiffMagic?: number;
    ifdOffsetOverride?: number;
    entryCountOverride?: number;
    truncateBytes?: number;
  } = {}
): Uint8Array {
  const le = endian === "II";
  const entries = opts.extraTagBefore ? 2 : 1;
  const tiffSize = 8 + 2 + entries * 12 + 4;
  const app1PayloadSize = 6 + tiffSize;
  const app1Total = 2 + 2 + app1PayloadSize;

  const prefixBytes = (opts.prefixSegments ?? []).reduce((sum, seg) => sum + seg.byteLength, 0);
  const full = new Uint8Array(2 + prefixBytes + app1Total + 2);
  const view = new DataView(full.buffer);

  let pos = 0;
  view.setUint16(pos, 0xffd8, false);
  pos += 2;

  for (const seg of opts.prefixSegments ?? []) {
    full.set(seg, pos);
    pos += seg.byteLength;
  }

  view.setUint16(pos, 0xffe1, false);
  view.setUint16(pos + 2, 2 + app1PayloadSize, false);
  // "Exif\0\0"
  full.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], pos + 4);

  const tiffStart = pos + 10;
  view.setUint16(tiffStart, le ? 0x4949 : 0x4d4d, false);
  view.setUint16(tiffStart + 2, opts.tiffMagic ?? 0x002a, le);
  view.setUint32(tiffStart + 4, opts.ifdOffsetOverride ?? 8, le);

  const ifdPos = tiffStart + 8;
  view.setUint16(ifdPos, opts.entryCountOverride ?? entries, le);

  let entryPos = ifdPos + 2;
  if (opts.extraTagBefore) {
    // Non-orientation tag (0x010F Make)
    view.setUint16(entryPos, 0x010f, le);
    view.setUint16(entryPos + 2, 2, le);
    view.setUint32(entryPos + 4, 4, le);
    view.setUint32(entryPos + 8, 0, le);
    entryPos += 12;
  }

  // Orientation tag 0x0112
  view.setUint16(entryPos, 0x0112, le);
  view.setUint16(entryPos + 2, opts.fieldType ?? 3, le);
  view.setUint32(entryPos + 4, opts.count ?? 1, le);
  view.setUint16(entryPos + 8, orientation, le);

  // EOI
  view.setUint16(full.byteLength - 2, 0xffd9, false);

  if (opts.truncateBytes && opts.truncateBytes > 0) {
    return full.slice(0, Math.max(0, full.byteLength - opts.truncateBytes));
  }
  return full;
}

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const off = i * 4;
    rgba[off] = r;
    rgba[off + 1] = g;
    rgba[off + 2] = b;
    rgba[off + 3] = a;
  }
  return rgba;
}

function makeGradientRgba(w: number, h: number): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const off = (y * w + x) * 4;
      const t = w > 1 ? x / (w - 1) : 0;
      const v = Math.round(t * 255);
      rgba[off] = v;
      rgba[off + 1] = Math.round((1 - t) * 180);
      rgba[off + 2] = 40;
      rgba[off + 3] = 255;
    }
  }
  return rgba;
}

function createMockCanvasHarness(opts: {
  mode?: "offscreen" | "html";
  returnedMime?: string;
  returnedBytes?: number;
  pixels?: Uint8Array;
  blobFactory?: (mime: string, quality: number) => Blob;
} = {}) {
  const transforms: Array<readonly number[]> = [];
  const draws: Array<{ width: number; height: number; image: unknown }> = [];
  const encodeCalls: Array<{ mime: string; quality: number }> = [];
  const createdSizes: Array<{ width: number; height: number }> = [];

  const createCanvas = (width: number, height: number): CanvasSurfaceLike => {
    createdSizes.push({ width, height });
    const ctx: Canvas2DContextLike = {
      transform(a, b, c, d, e, f) {
        transforms.push([a, b, c, d, e, f]);
      },
      drawImage(image, _dx, _dy, dWidth, dHeight) {
        draws.push({ image, width: dWidth, height: dHeight });
      },
      ...(opts.pixels
        ? {
            getImageData: (_sx, _sy, sw, sh) => ({
              data: opts.pixels && opts.pixels.byteLength >= sw * sh * 4
                ? opts.pixels
                : makeSolidRgba(sw, sh, 200, 100, 50, 255),
            }),
          }
        : {}),
    };

    const produceBlob = (mime = "image/webp", quality = 0.82): Blob => {
      encodeCalls.push({ mime, quality });
      if (opts.blobFactory) {
        return opts.blobFactory(mime, quality);
      }
      const size = opts.returnedBytes ?? 128;
      return new Blob([new Uint8Array(size)], { type: opts.returnedMime ?? mime });
    };

    if (opts.mode === "html") {
      return {
        width,
        height,
        getContext: () => ctx,
        toBlob: (cb, type, quality) => cb(produceBlob(type, quality)),
      };
    }

    return {
      width,
      height,
      getContext: () => ctx,
      convertToBlob: async (encodeOpts) => produceBlob(encodeOpts?.type, encodeOpts?.quality),
    };
  };

  return { createCanvas, transforms, draws, encodeCalls, createdSizes };
}

describe("readJpegExifOrientation", () => {
  it("parses all EXIF orientations 1..8 in both little-endian (II) and big-endian (MM)", () => {
    for (const endian of ["II", "MM"] as const) {
      for (let orientation = 1; orientation <= 8; orientation += 1) {
        const jpeg = buildJpegWithExifOrientation(orientation, endian, { extraTagBefore: true });
        expect(readJpegExifOrientation(jpeg)).toBe(orientation);
      }
    }
  });

  it("skips non-EXIF APP0/XMP APP1 segments, fill bytes, and honors non-zero byteOffset", () => {
    // APP0 JFIF segment + XMP APP1 segment before EXIF APP1
    const app0 = new Uint8Array([0xff, 0xe0, 0x00, 0x08, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const xmp = new Uint8Array([
      0xff, 0xff, 0xe1, 0x00, 0x0a, 0x68, 0x74, 0x74, 0x70, 0x3a, 0x2f, 0x2f, 0x78,
    ]);
    const rst0 = new Uint8Array([0xff, 0xd0]);
    const jpeg = buildJpegWithExifOrientation(6, "MM", {
      prefixSegments: [app0, xmp, rst0],
    });

    const padded = new Uint8Array(jpeg.byteLength + 16);
    padded.set(jpeg, 11);
    const slice = padded.subarray(11, 11 + jpeg.byteLength);
    expect(readJpegExifOrientation(slice)).toBe(6);
  });

  it("defaults safely to 1 on non-JPEG, truncated, or malformed EXIF buffers", () => {
    expect(readJpegExifOrientation(new Uint8Array(0))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toBe(1);

    // Out-of-range orientation values
    expect(readJpegExifOrientation(buildJpegWithExifOrientation(0, "II"))).toBe(1);
    expect(readJpegExifOrientation(buildJpegWithExifOrientation(9, "MM"))).toBe(1);

    // Invalid TIFF magic, wrong field type/count, overflowing IFD offset, forged entry count
    expect(readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { tiffMagic: 0x002b }))).toBe(1);
    expect(readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { fieldType: 4 }))).toBe(1);
    expect(readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { count: 2 }))).toBe(1);
    expect(
      readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { ifdOffsetOverride: 0xffffffff }))
    ).toBe(1);
    expect(
      readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { ifdOffsetOverride: 4 }))
    ).toBe(1);
    expect(
      readJpegExifOrientation(buildJpegWithExifOrientation(6, "MM", { entryCountOverride: 0xffff }))
    ).toBe(6);
    expect(
      readJpegExifOrientation(buildJpegWithExifOrientation(6, "II", { truncateBytes: 18 }))
    ).toBe(1);

    // Malformed segment length (< 2), invalid marker prefix, EOF after fill, truncated length, bad byte order, missing tag 0x0112
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0x00, 0xe1]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xff]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x00]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(1);
    expect(
      readJpegExifOrientation(
        new Uint8Array([
          0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10,
          0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
          0x49, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
        ])
      )
    ).toBe(1);
    // Valid EXIF IFD0 containing only tag 0x010F (no 0x0112)
    const noOrient = buildJpegWithExifOrientation(6, "II");
    // Patch tag 0x0112 -> 0x010F
    noOrient[22] = 0x0f;
    noOrient[23] = 0x01;
    expect(readJpegExifOrientation(noOrient)).toBe(1);
  });
});

describe("shouldFallbackWebpToPng & computeTargetDimensions", () => {
  const safariMacUa =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const safariIosUa =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const chromeIosUa =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.0.0 Mobile/15E148 Safari/604.1";
  const chromeDesktopUa =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  const firefoxUa =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:127.0) Gecko/20100101 Firefox/127.0";

  it("detects Safari and iOS WebKit WebP canvas fallback accurately", () => {
    expect(shouldFallbackWebpToPng("image/webp", safariMacUa)).toBe(true);
    expect(shouldFallbackWebpToPng(" IMAGE/WEBP ", safariIosUa)).toBe(true);
    expect(shouldFallbackWebpToPng("image/webp", chromeIosUa)).toBe(true);

    expect(shouldFallbackWebpToPng("image/webp", chromeDesktopUa)).toBe(false);
    expect(shouldFallbackWebpToPng("image/webp", firefoxUa)).toBe(false);
    expect(shouldFallbackWebpToPng("image/webp", "")).toBe(false);
    expect(shouldFallbackWebpToPng("image/jpeg", safariMacUa)).toBe(false);
    expect(shouldFallbackWebpToPng("image/png", safariMacUa)).toBe(false);
    expect(typeof shouldFallbackWebpToPng("image/webp")).toBe("boolean");
  });

  it("preserves aspect ratio without upscaling and guards invalid dimensions", () => {
    expect(computeTargetDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeTargetDimensions(1000, 4000, 1920)).toEqual({ width: 480, height: 1920 });
    expect(computeTargetDimensions(800, 600, DEFAULT_MAX_IMAGE_DIMENSION)).toEqual({
      width: 800,
      height: 600,
    });
    expect(computeTargetDimensions(10_000, 1, 100)).toEqual({ width: 100, height: 1 });

    expect(() => computeTargetDimensions(0, 100, 100)).toThrow(RangeError);
    expect(() => computeTargetDimensions(100, -5, 100)).toThrow(RangeError);
    expect(() => computeTargetDimensions(100, 100, 0)).toThrow(RangeError);
    expect(() => computeTargetDimensions(Number.NaN, 100, 100)).toThrow(RangeError);
  });

  it("produces exact 2D affine matrices for EXIF orientations 1..8", () => {
    expect(getExifOrientationTransform(1, 100, 200)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(getExifOrientationTransform(2, 100, 200)).toEqual([-1, 0, 0, 1, 100, 0]);
    expect(getExifOrientationTransform(3, 100, 200)).toEqual([-1, 0, 0, -1, 100, 200]);
    expect(getExifOrientationTransform(4, 100, 200)).toEqual([1, 0, 0, -1, 0, 200]);
    expect(getExifOrientationTransform(5, 100, 200)).toEqual([0, 1, 1, 0, 0, 0]);
    expect(getExifOrientationTransform(6, 100, 200)).toEqual([0, 1, -1, 0, 100, 0]);
    expect(getExifOrientationTransform(7, 100, 200)).toEqual([0, -1, -1, 0, 100, 200]);
    expect(getExifOrientationTransform(8, 100, 200)).toEqual([0, -1, 1, 0, 0, 200]);
    expect(getExifOrientationTransform(99, 100, 200)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe("compressImageBlob & createImageCompressWorkerHandler", () => {
  it("strips EXIF/GPS by redrawing onto canvas, bakes orientation 6 axis swap, and closes bitmap", async () => {
    const jpegBytes = buildJpegWithExifOrientation(6, "MM");
    const file = new Blob([jpegBytes], { type: "image/jpeg" });
    const closeSpy = vi.fn();
    const bitmap: DecodedImageLike = { width: 4000, height: 2000, close: closeSpy };
    const harness = createMockCanvasHarness({ mode: "offscreen", returnedBytes: 4096 });

    const result = await compressImageBlob(file, {
      maxDimension: 1000,
      outputType: "image/webp",
      userAgent: "Chrome/126.0.0.0",
      decodeBitmap: async () => bitmap,
      createCanvas: harness.createCanvas,
    });

    expect(result.reencoded).toBe(true);
    expect(result.exifOrientation).toBe(6);
    // Orientation 6 swaps raw 4000x2000 -> oriented 2000x4000 -> scaled to 500x1000
    expect(result.width).toBe(500);
    expect(result.height).toBe(1000);
    expect(result.mimeType).toBe("image/webp");
    expect(result.compressedBytes).toBe(4096);
    expect(result.originalBytes).toBe(jpegBytes.byteLength);
    expect(harness.transforms).toEqual([[0, 1, -1, 0, 500, 0]]);
    expect(harness.draws[0]).toMatchObject({ width: 1000, height: 500 });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    // Output blob is freshly encoded (no EXIF header bytes preserved)
    const outBytes = new Uint8Array(await result.blob.arrayBuffer());
    expect(readJpegExifOrientation(outBytes)).toBe(1);
  });

  it("avoids double-rotation when decoder already applied EXIF orientation", async () => {
    const file = new Blob([buildJpegWithExifOrientation(6, "II")], { type: "image/jpeg" });
    const harness = createMockCanvasHarness({ mode: "html" });

    const result = await compressImageBlob(file, {
      maxDimension: 1200,
      userAgent: "Chrome/126.0.0.0",
      decodeBitmap: async () => ({ width: 600, height: 1200, orientationApplied: true }),
      createCanvas: harness.createCanvas,
    });

    expect(result.exifOrientation).toBe(6);
    expect(result.width).toBe(600);
    expect(result.height).toBe(1200);
    expect(harness.transforms).toHaveLength(0);
  });

  it("bakes all EXIF orientations 1..8 accurately and closes bitmap even on encode errors", async () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const file = new Blob([buildJpegWithExifOrientation(orientation, "II")], {
        type: "image/jpeg",
      });
      const harness = createMockCanvasHarness({ mode: "offscreen" });
      const res = await compressImageBlob(file, {
        maxDimension: 1000,
        userAgent: "Chrome/126.0.0.0",
        decodeBitmap: async () => ({ width: 800, height: 400 }),
        createCanvas: harness.createCanvas,
      });
      const swaps = orientation >= 5;
      expect(res.width).toBe(swaps ? 400 : 800);
      expect(res.height).toBe(swaps ? 800 : 400);
      if (orientation === 1) {
        expect(harness.transforms).toHaveLength(0);
      } else {
        expect(harness.transforms[0]).toEqual(
          getExifOrientationTransform(orientation, res.width, res.height)
        );
      }
    }

    const closeSpy = vi.fn();
    await expect(
      compressImageBlob(new Blob([new Uint8Array(32)], { type: "image/jpeg" }), {
        userAgent: "Chrome/126.0.0.0",
        decodeBitmap: async () => ({ width: 200, height: 100, close: closeSpy }),
        createCanvas: () => ({
          width: 200,
          height: 100,
          getContext: () => ({ drawImage: vi.fn() }),
          toBlob: (cb) => cb(null),
        }),
      })
    ).rejects.toThrow("Canvas failed to encode image blob");
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("falls back from WebP on Safari UA and also on silent runtime image/png fallback", async () => {
    const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" });
    const safariUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15";

    const uaHarness = createMockCanvasHarness({ mode: "offscreen" });
    const uaResult = await compressImageBlob(file, {
      outputType: "image/webp",
      userAgent: safariUa,
      decodeBitmap: async () => ({ width: 800, height: 600 }),
      createCanvas: uaHarness.createCanvas,
    });
    expect(uaResult.mimeType).toBe("image/jpeg");
    expect(uaHarness.encodeCalls.map((c) => c.mime)).toEqual(["image/jpeg"]);

    // Runtime Safari guard: WebP requested on unknown UA, canvas silently returns image/png
    const runtimeHarness = createMockCanvasHarness({
      mode: "offscreen",
      blobFactory: (mime) =>
        new Blob([new Uint8Array(256)], {
          type: mime === "image/webp" ? "image/png" : mime,
        }),
    });
    const runtimeResult = await compressImageBlob(file, {
      outputType: "image/webp",
      userAgent: "Chrome/126.0.0.0",
      decodeBitmap: async () => ({ width: 800, height: 600 }),
      createCanvas: runtimeHarness.createCanvas,
    });
    expect(runtimeResult.mimeType).toBe("image/jpeg");
    expect(runtimeHarness.encodeCalls.map((c) => c.mime)).toEqual(["image/webp", "image/jpeg"]);
  });

  it("enforces maxInputBytes, maxOutputBytes quality retry, AbortSignal, and ThumbHash sampling", async () => {
    const oversized = new Blob([new Uint8Array(2048)], { type: "image/jpeg" });
    await expect(
      compressImageBlob(oversized, { maxInputBytes: 1024 })
    ).rejects.toThrow(RangeError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      compressImageBlob(oversized, { signal: controller.signal })
    ).rejects.toThrow("Image compression aborted");

    // Step down quality until under maxOutputBytes + sample ThumbHash
    let attempt = 0;
    const pixels = makeSolidRgba(32, 24, 30, 140, 220, 255);
    const retryHarness = createMockCanvasHarness({
      mode: "offscreen",
      pixels,
      blobFactory: (mime) => {
        attempt += 1;
        return new Blob([new Uint8Array(attempt < 2 ? 2000 : 500)], { type: mime });
      },
    });
    const smallFile = new Blob([new Uint8Array(512)], { type: "image/jpeg" });
    const compressed = await compressImageBlob(smallFile, {
      maxOutputBytes: 1000,
      generateThumbHash: true,
      userAgent: "Chrome/126.0.0.0",
      decodeBitmap: async () => ({ width: 640, height: 480 }),
      createCanvas: retryHarness.createCanvas,
    });
    expect(compressed.compressedBytes).toBe(500);
    expect(retryHarness.encodeCalls).toHaveLength(2);
    expect(compressed.thumbHash).toBeDefined();
    const decodedThumb = thumbHashToAverageRgba(decodeThumbHashBase64(compressed.thumbHash ?? ""));
    expect(decodedThumb.b).toBeGreaterThan(decodedThumb.r);
  });

  it("falls back cleanly to passthrough when canvas is unavailable and throws when disabled", async () => {
    const jpeg = new Blob([buildJpegWithExifOrientation(3, "II")], { type: "image/jpeg" });

    const passthrough = await compressImageBlob(jpeg, {
      decodeBitmap: async () => ({ width: 400, height: 300 }),
      createCanvas: () => null,
    });
    expect(passthrough.reencoded).toBe(false);
    expect(passthrough.blob).toBe(jpeg);
    expect(passthrough.exifOrientation).toBe(3);

    const emptyRes = await compressImageBlob(new Blob([], { type: "image/jpeg" }));
    expect(emptyRes.reencoded).toBe(false);
    expect(emptyRes.originalBytes).toBe(0);

    // Invalid option guards
    await expect(compressImageBlob(jpeg, { maxInputBytes: 0 })).rejects.toThrow(RangeError);
    await expect(compressImageBlob(jpeg, { maxDimension: -1 })).rejects.toThrow(RangeError);
    await expect(compressImageBlob(jpeg, { quality: 1.5 })).rejects.toThrow(RangeError);
    await expect(compressImageBlob(jpeg, { maxOutputBytes: 0 })).rejects.toThrow(RangeError);

    // maxOutputBytes exceeded on PNG (no lossy retry) and on unsupported canvas surface
    const bigPngHarness = createMockCanvasHarness({ mode: "offscreen", returnedBytes: 5000 });
    await expect(
      compressImageBlob(jpeg, {
        outputType: "image/png",
        maxOutputBytes: 500,
        decodeBitmap: async () => ({ width: 400, height: 300 }),
        createCanvas: bigPngHarness.createCanvas,
      })
    ).rejects.toThrow(RangeError);
    expect(bigPngHarness.encodeCalls).toHaveLength(1);

    await expect(
      compressImageBlob(jpeg, {
        decodeBitmap: async () => ({ width: 400, height: 300 }),
        createCanvas: () => ({
          width: 400,
          height: 300,
          getContext: () => ({ drawImage: vi.fn() }),
        }),
      })
    ).rejects.toThrow("supports neither convertToBlob nor toBlob");

    // No decoder available in jsdom without decodeBitmap adapter -> passthrough vs error
    const noDecoderPassthrough = await compressImageBlob(jpeg);
    expect(noDecoderPassthrough.reencoded).toBe(false);
    await expect(
      compressImageBlob(jpeg, { allowPassthrough: false })
    ).rejects.toThrow("Canvas image compression is unavailable");

    await expect(
      compressImageBlob(jpeg, {
        allowPassthrough: false,
        decodeBitmap: async () => ({ width: 400, height: 300 }),
        createCanvas: () => null,
      })
    ).rejects.toThrow("2D canvas context is unavailable");
  });

  it("wires Web Worker messages with id correlation and error isolation", async () => {
    const posted: ImageCompressWorkerResponse[] = [];
    const harness = createMockCanvasHarness({ mode: "offscreen", returnedBytes: 300 });
    const handler = createImageCompressWorkerHandler({
      defaultOptions: {
        maxDimension: 1280,
        userAgent: "Chrome/126.0.0.0",
        decodeBitmap: async () => ({ width: 2560, height: 1440 }),
        createCanvas: harness.createCanvas,
      },
      postMessage: (msg) => posted.push(msg),
    });

    const okRes = await handler({
      data: {
        id: "job-1",
        file: new Blob([new Uint8Array(64)], { type: "image/jpeg" }),
      },
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.id).toBe("job-1");
      expect(okRes.result.width).toBe(1280);
      expect(okRes.result.height).toBe(720);
    }

    const badPayloadRes = await handler({
      data: { id: "job-2", file: null as unknown as Blob },
    });
    expect(badPayloadRes).toEqual({
      id: "job-2",
      ok: false,
      error: "Invalid image compression worker payload",
    });

    const oversizedRes = await handler({
      data: {
        id: "job-3",
        file: new Blob([new Uint8Array(2048)], { type: "image/jpeg" }),
        options: { maxInputBytes: 512 },
      },
    });
    expect(oversizedRes.ok).toBe(false);
    expect(posted).toHaveLength(3);

    // Default globalThis.postMessage + custom compress throwing non-Error
    const globalPostSpy = vi.fn();
    vi.stubGlobal("postMessage", globalPostSpy);
    try {
      const defaultHandler = createImageCompressWorkerHandler({
        compress: async () => {
          throw "unexpected_string_error";
        },
      });
      const fallbackRes = await defaultHandler({
        data: { file: new Blob([new Uint8Array(16)], { type: "image/jpeg" }) },
      });
      expect(fallbackRes).toEqual({ ok: false, error: "Image compression failed" });
      expect(globalPostSpy).toHaveBeenCalledWith({ ok: false, error: "Image compression failed" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("exercises default createImageBitmap orientation fallback and OffscreenCanvas runtime detection", async () => {
    const closeSpy = vi.fn();
    const createBitmapMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("options unsupported"))
      .mockResolvedValueOnce({ width: 600, height: 300, close: closeSpy });

    class MockOffscreenCanvas {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return { transform: vi.fn(), drawImage: vi.fn() };
      }
      async convertToBlob(opts?: { type?: string }) {
        return new Blob([new Uint8Array(96)], { type: opts?.type ?? "image/webp" });
      }
    }

    vi.stubGlobal("createImageBitmap", createBitmapMock);
    vi.stubGlobal("OffscreenCanvas", MockOffscreenCanvas);
    try {
      const jpeg = new Blob([buildJpegWithExifOrientation(6, "II")], { type: "image/jpeg" });
      const res = await compressImageBlob(jpeg, {
        maxDimension: 1000,
        userAgent: "Chrome/126.0.0.0",
      });
      expect(res.reencoded).toBe(true);
      // 2-arg createImageBitmap threw -> fell back to 1-arg -> orientationApplied=false -> axes swapped 600x300 -> 300x600
      expect(res.width).toBe(300);
      expect(res.height).toBe(600);
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects SVG/XML/HTML XSS payloads (MIME & magic bytes), invalid outputType, and pre-decode/post-decode image bombs", async () => {
    const decodeSpy = vi.fn(async () => ({ width: 100, height: 100 }));
    const harness = createMockCanvasHarness({ mode: "offscreen" });

    // Explicit SVG & non-image MIME types fail closed even with allowPassthrough: true
    await expect(
      compressImageBlob(new Blob(["<svg></svg>"], { type: "image/svg+xml" }), {
        allowPassthrough: true,
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(TypeError);
    await expect(
      compressImageBlob(new Blob([], { type: "image/svg+xml;charset=utf-8" }), {
        allowPassthrough: true,
      })
    ).rejects.toThrow(TypeError);
    await expect(
      compressImageBlob(new Blob(["<html></html>"], { type: "text/html" }), {
        allowPassthrough: true,
      })
    ).rejects.toThrow(TypeError);

    // Disguised SVG/XML/HTML payloads under image/jpeg or empty MIME fail closed via byte sniffing
    const disguisedPayloads = [
      new Blob(["  \n<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"], {
        type: "image/jpeg",
      }),
      new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), "<?xml version='1.0'?><svg/>"], { type: "" }),
      new Blob(["<!-- innocent --><svg onload=alert(1)/>"], { type: "image/png" }),
      new Blob(["<!DOCTYPE html><script>alert(1)</script>"], { type: "application/octet-stream" }),
    ];
    for (const bad of disguisedPayloads) {
      await expect(
        compressImageBlob(bad, {
          allowPassthrough: true,
          decodeBitmap: decodeSpy,
          createCanvas: harness.createCanvas,
        })
      ).rejects.toThrow(TypeError);
    }
    expect(decodeSpy).not.toHaveBeenCalled();

    // Runtime outputType / fallbackOutputType allowlist check
    const validSmall = new Blob([new Uint8Array(16)], { type: "image/jpeg" });
    await expect(
      compressImageBlob(validSmall, { outputType: "image/svg+xml" as unknown as "image/webp" })
    ).rejects.toThrow(RangeError);
    await expect(
      compressImageBlob(validSmall, { fallbackOutputType: "image/svg+xml" as unknown as "image/jpeg" })
    ).rejects.toThrow(RangeError);

    // Pre-decode PNG IHDR bomb (20000x20000 in 24 bytes) -> rejected BEFORE decodeBitmap is ever invoked!
    const pngBomb = new Uint8Array(24);
    const pngView = new DataView(pngBomb.buffer);
    pngBomb.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    pngView.setUint32(8, 13, false);
    pngView.setUint32(12, 0x49484452, false);
    pngView.setUint32(16, DEFAULT_MAX_INPUT_DIMENSION + 1, false);
    pngView.setUint32(20, 100, false);
    await expect(
      compressImageBlob(new Blob([pngBomb], { type: "image/png" }), {
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(/maxInputDimension/);

    // Pre-decode JPEG SOF0 pixel-area bomb (9000x9000 = 81 MP > 64 MP) -> rejected BEFORE decode
    const jpegBomb = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x0b, 0x08,
      0x23, 0x28, // height = 9000
      0x23, 0x28, // width = 9000
      0x03, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    await expect(
      compressImageBlob(new Blob([jpegBomb], { type: "image/jpeg" }), {
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(/maxInputPixels/);

    // Pre-decode GIF bomb (12000x10000 = 120 MP > 64 MP)
    const gifBomb = new Uint8Array(10);
    gifBomb.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
    new DataView(gifBomb.buffer).setUint16(6, 12000, true);
    new DataView(gifBomb.buffer).setUint16(8, 10000, true);
    await expect(
      compressImageBlob(new Blob([gifBomb], { type: "image/gif" }), {
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(/maxInputPixels/);

    // Pre-decode WebP VP8X bomb (20000x1000)
    const webpBomb = new Uint8Array(30);
    const webpView = new DataView(webpBomb.buffer);
    webpView.setUint32(0, 0x52494646, false);
    webpView.setUint32(8, 0x57454250, false);
    webpView.setUint32(12, 0x56503858, false);
    const wMinus1 = 19999;
    webpBomb[24] = wMinus1 & 0xff;
    webpBomb[25] = (wMinus1 >> 8) & 0xff;
    webpBomb[26] = (wMinus1 >> 16) & 0xff;
    webpBomb[27] = 99;
    await expect(
      compressImageBlob(new Blob([webpBomb], { type: "image/webp" }), {
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(/maxInputDimension/);
    expect(decodeSpy).not.toHaveBeenCalled();

    // Post-decode dimension bomb (unknown header format) STILL closes bitmap in finally
    const bombClose = vi.fn();
    await expect(
      compressImageBlob(validSmall, {
        maxInputPixels: 1_000_000,
        decodeBitmap: async () => ({ width: 2000, height: 1000, close: bombClose }),
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow(/maxInputPixels/);
    expect(bombClose).toHaveBeenCalledTimes(1);
    expect(DEFAULT_MAX_INPUT_PIXELS).toBe(64_000_000);
  });

  it("releases canvas GPU backing buffers in finally and monotonically steps down low caller quality without raising it", async () => {
    const createdCanvases: CanvasSurfaceLike[] = [];
    const seenQualities: number[] = [];
    const pixels = makeSolidRgba(32, 32, 10, 120, 220, 255);

    const createTrackedCanvas = (width: number, height: number): CanvasSurfaceLike => {
      const surface: CanvasSurfaceLike = {
        width,
        height,
        getContext: () => ({
          drawImage: vi.fn(),
          getImageData: () => ({ data: pixels }),
        }),
        convertToBlob: async (opts) => {
          seenQualities.push(opts?.quality ?? -1);
          return new Blob([new Uint8Array(5000)], { type: opts?.type ?? "image/webp" });
        },
      };
      createdCanvases.push(surface);
      return surface;
    };

    const file = new Blob([new Uint8Array(64)], { type: "image/jpeg" });
    await expect(
      compressImageBlob(file, {
        quality: 0.25,
        maxOutputBytes: 100,
        userAgent: "Chrome/126.0.0.0",
        decodeBitmap: async () => ({ width: 320, height: 240 }),
        createCanvas: createTrackedCanvas,
      })
    ).rejects.toThrow(RangeError);

    // Quality stepped monotonically downward (0.25 -> 0.11 -> 0.1) and stopped at floor without raising to 0.4
    expect(seenQualities).toEqual([0.25, 0.11, 0.1]);
    // Main canvas backing buffer was released (width=0, height=0) even on error
    expect(createdCanvases[0]?.width).toBe(0);
    expect(createdCanvases[0]?.height).toBe(0);

    // Success path with ThumbHash also releases BOTH main canvas and thumb sampling canvas
    createdCanvases.length = 0;
    const okRes = await compressImageBlob(file, {
      generateThumbHash: true,
      userAgent: "Chrome/126.0.0.0",
      decodeBitmap: async () => ({ width: 320, height: 240 }),
      createCanvas: createTrackedCanvas,
    });
    expect(okRes.thumbHash).toBeDefined();
    expect(createdCanvases).toHaveLength(2);
    for (const c of createdCanvases) {
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }
  });
});

describe("ThumbHash codec & pure PNG data URL encoder", () => {
  it("round-trips solid colors, gradients, alpha transparency, and aspect ratios within <=28 bytes", () => {
    // Solid red square
    const redHash = rgbaToThumbHash(16, 16, makeSolidRgba(16, 16, 255, 0, 0, 255));
    expect(redHash.byteLength).toBeGreaterThanOrEqual(MIN_THUMBHASH_BYTES);
    expect(redHash.byteLength).toBeLessThanOrEqual(28);
    expect(thumbHashToApproximateAspectRatio(redHash)).toBeCloseTo(1, 1);
    const avgRed = thumbHashToAverageRgba(redHash);
    expect(avgRed.r).toBeGreaterThan(0.9);
    expect(avgRed.g).toBeLessThan(0.1);
    expect(avgRed.b).toBeLessThan(0.1);
    expect(avgRed.a).toBe(1);

    // Landscape 2:1 gradient
    const wideHash = rgbaToThumbHash(64, 32, makeGradientRgba(64, 32));
    expect(wideHash.byteLength).toBeLessThanOrEqual(28);
    expect(thumbHashToApproximateAspectRatio(wideHash)).toBeGreaterThan(1.5);
    const wideImg = thumbHashToRgba(wideHash);
    expect(wideImg.w).toBe(32);
    expect(wideImg.h).toBeLessThan(24);
    expect(wideImg.rgba.byteLength).toBe(wideImg.w * wideImg.h * 4);
    // Left edge darker red than right edge
    const leftRed = wideImg.rgba[0] ?? 0;
    const rightRed = wideImg.rgba[(wideImg.w - 1) * 4] ?? 0;
    expect(rightRed).toBeGreaterThan(leftRed + 120);

    // Portrait 1:2 with semi-transparency
    const alphaHash = rgbaToThumbHash(24, 48, makeSolidRgba(24, 48, 20, 120, 240, 128));
    expect(alphaHash.byteLength).toBeLessThanOrEqual(28);
    expect(thumbHashToApproximateAspectRatio(alphaHash)).toBeLessThan(0.7);
    const avgAlpha = thumbHashToAverageRgba(alphaHash);
    expect(avgAlpha.a).toBeGreaterThan(0.4);
    expect(avgAlpha.a).toBeLessThan(0.65);
    expect(avgAlpha.b).toBeGreaterThan(0.8);
    const alphaImg = thumbHashToRgba(alphaHash);
    expect(alphaImg.h).toBe(32);
    expect(alphaImg.w).toBeLessThan(24);
    expect(alphaImg.rgba[3]).toBeGreaterThan(100);
    expect(alphaImg.rgba[3]).toBeLessThan(165);
  });

  it("generates a spec-compliant PNG data URL without canvas whose inflated pixels match thumbHashToRgba", () => {
    const hash = rgbaToThumbHash(32, 24, makeGradientRgba(32, 24));
    const expected = thumbHashToRgba(hash);
    const dataUrl = thumbHashToDataUrl(hash);

    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const pngBytes = Uint8Array.from(Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64"));
    const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);

    // 8-byte PNG signature
    expect(Array.from(pngBytes.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    // IHDR chunk
    expect(view.getUint32(8, false)).toBe(13);
    expect(Buffer.from(pngBytes.subarray(12, 16)).toString("ascii")).toBe("IHDR");
    expect(view.getUint32(16, false)).toBe(expected.w);
    expect(view.getUint32(20, false)).toBe(expected.h);
    expect(view.getUint8(24)).toBe(8); // 8-bit depth
    expect(view.getUint8(25)).toBe(6); // RGBA color type

    // IDAT chunk -> decompress via Node zlib and verify pixel-exact scanlines
    const idatOffset = 8 + 25;
    const idatLen = view.getUint32(idatOffset, false);
    expect(Buffer.from(pngBytes.subarray(idatOffset + 4, idatOffset + 8)).toString("ascii")).toBe("IDAT");
    const zlibPayload = pngBytes.subarray(idatOffset + 8, idatOffset + 8 + idatLen);
    const rawScanlines = inflateSync(zlibPayload);
    const rowBytes = expected.w * 4;
    expect(rawScanlines.byteLength).toBe(expected.h * (1 + rowBytes));
    for (let y = 0; y < expected.h; y += 1) {
      expect(rawScanlines[y * (1 + rowBytes)]).toBe(0); // filter None
      const rowSlice = rawScanlines.subarray(y * (1 + rowBytes) + 1, (y + 1) * (1 + rowBytes));
      const expectedRow = expected.rgba.subarray(y * rowBytes, (y + 1) * rowBytes);
      expect(Array.from(rowSlice)).toEqual(Array.from(expectedRow));
    }

    // IEND chunk
    const iendOffset = idatOffset + 12 + idatLen;
    expect(view.getUint32(iendOffset, false)).toBe(0);
    expect(Buffer.from(pngBytes.subarray(iendOffset + 4, iendOffset + 8)).toString("ascii")).toBe("IEND");
    expect(view.getUint32(iendOffset + 8, false)).toBe(0xae426082);
  });

  it("round-trips Base64 encoding/decoding and rejects invalid or out-of-bounds inputs", () => {
    const hash = rgbaToThumbHash(20, 20, makeSolidRgba(20, 20, 10, 200, 100, 200));
    const b64 = encodeThumbHashBase64(hash);
    expect(decodeThumbHashBase64(b64)).toEqual(hash);
    let unpadded = b64;
    while (unpadded.endsWith("=")) {
      unpadded = unpadded.slice(0, -1);
    }
    expect(decodeThumbHashBase64(unpadded)).toEqual(hash);

    // Fully transparent image & Uint8ClampedArray input + alpha PNG data URL
    const transparentHash = rgbaToThumbHash(12, 12, new Uint8ClampedArray(12 * 12 * 4));
    expect(thumbHashToAverageRgba(transparentHash).a).toBe(0);
    expect(thumbHashToDataUrl(transparentHash).startsWith("data:image/png;base64,")).toBe(true);

    // Invalid Base64 inputs
    expect(() => decodeThumbHashBase64("")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("AAAA")).toThrow(RangeError); // 3 bytes < 5
    expect(() => decodeThumbHashBase64("A".repeat(104))).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("A".repeat(88))).toThrow(RangeError); // 66 bytes > 64
    expect(() => decodeThumbHashBase64("YWJjZGVm!")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("YWJjZGVm===")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("AAAAAA=")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("AAAAAAAAA")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("YWJjZGV")).toThrow(RangeError);
    expect(() => decodeThumbHashBase64("YWJjZGVH=")).toThrow(RangeError); // non-zero pad bits
    expect(() => decodeThumbHashBase64("YWJjZG==")).toThrow(RangeError); // non-zero pad bits
    expect(() => decodeThumbHashBase64(123 as unknown as string)).toThrow(TypeError);

    // Out-of-bounds byte arrays
    expect(() => encodeThumbHashBase64(new Uint8Array(4))).toThrow(RangeError);
    expect(() => encodeThumbHashBase64(new Uint8Array(MAX_THUMBHASH_BYTES + 1))).toThrow(RangeError);

    // Invalid rgbaToThumbHash inputs
    expect(() => rgbaToThumbHash(0, 10, new Uint8Array(40))).toThrow(RangeError);
    expect(() => rgbaToThumbHash(10.5, 10, new Uint8Array(440))).toThrow(RangeError);
    expect(() => rgbaToThumbHash(101, 10, new Uint8Array(101 * 10 * 4))).toThrow(RangeError);
    expect(() => rgbaToThumbHash(10, 10, new Uint8Array(10))).toThrow(RangeError);

    // Truncated / corrupted ThumbHash bytes
    expect(() => thumbHashToRgba(new Uint8Array(4))).toThrow(RangeError);
    expect(() => thumbHashToRgba(new Uint8Array([0, 0, 0x80, 1, 0]))).toThrow(RangeError); // alpha requires >= 6
    expect(() => thumbHashToRgba(new Uint8Array([0, 0, 0, 0, 0]))).toThrow(RangeError); // zero short side
    expect(() => thumbHashToRgba(hash.subarray(0, 8))).toThrow(RangeError); // truncated AC
    expect(() => thumbHashToAverageRgba(new Uint8Array(3))).toThrow(RangeError);
    expect(() => thumbHashToApproximateAspectRatio(new Uint8Array([0, 0, 0, 0, 0]))).toThrow(RangeError);
  });
});

describe("isCompressibleRasterMime & compressImageBlob passthroughOnDecodeError", () => {
  it("classifies standard browser-decodable single-frame raster MIME types vs non-compressible types", () => {
    expect(isCompressibleRasterMime("image/jpeg")).toBe(true);
    expect(isCompressibleRasterMime("image/jpg")).toBe(true);
    expect(isCompressibleRasterMime("image/png")).toBe(true);
    expect(isCompressibleRasterMime("image/webp")).toBe(true);
    expect(isCompressibleRasterMime("image/bmp")).toBe(true);
    expect(isCompressibleRasterMime(" IMAGE/JPEG; charset=binary ")).toBe(true);

    expect(isCompressibleRasterMime("image/heic")).toBe(false);
    expect(isCompressibleRasterMime("image/heif")).toBe(false);
    expect(isCompressibleRasterMime("image/gif")).toBe(false);
    expect(isCompressibleRasterMime("image/svg+xml")).toBe(false);
    expect(isCompressibleRasterMime("image/avif")).toBe(false);
    expect(isCompressibleRasterMime("")).toBe(false);
    expect(isCompressibleRasterMime("application/pdf")).toBe(false);
    expect(isCompressibleRasterMime("application/octet-stream")).toBe(false);
  });

  it("passes through non-compressible raster types and decode errors cleanly when passthroughOnDecodeError is true while preserving fail-closed security guards", async () => {
    const decodeSpy = vi.fn(async () => ({ width: 200, height: 150 }));
    const harness = createMockCanvasHarness({ mode: "offscreen" });

    // Explicit non-compressible raster types (HEIC / HEIF / GIF / AVIF) pass through without calling decoder
    for (const mime of ["image/heic", "image/heif", "image/gif", "image/avif"]) {
      const original = new Blob([new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])], {
        type: mime,
      });
      const res = await compressImageBlob(original, {
        passthroughOnDecodeError: true,
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      });
      expect(res.reencoded).toBe(false);
      expect(res.blob).toBe(original);
      expect(res.originalBytes).toBe(original.size);
      expect(res.compressedBytes).toBe(original.size);
    }
    // Untyped GIF (magic bytes GIF89a) also passes through without flattening animation
    const untypedGif = new Blob(
      [new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x10, 0x00, 0x10, 0x00])],
      { type: "" }
    );
    const gifRes = await compressImageBlob(untypedGif, {
      passthroughOnDecodeError: true,
      decodeBitmap: decodeSpy,
      createCanvas: harness.createCanvas,
    });
    expect(gifRes.reencoded).toBe(false);
    expect(gifRes.blob).toBe(untypedGif);
    expect(decodeSpy).not.toHaveBeenCalled();

    // Untyped camera JPEGs ("" and "application/octet-stream") STILL decode, compress & strip EXIF!
    for (const untypedMime of ["", "application/octet-stream"]) {
      const untypedJpeg = new Blob([buildJpegWithExifOrientation(6, "MM")], { type: untypedMime });
      const res = await compressImageBlob(untypedJpeg, {
        passthroughOnDecodeError: true,
        userAgent: "Chrome/126.0.0.0",
        decodeBitmap: decodeSpy,
        createCanvas: harness.createCanvas,
      });
      expect(res.reencoded).toBe(true);
      expect(res.exifOrientation).toBe(6);
    }
    expect(decodeSpy).toHaveBeenCalledTimes(2);

    // Browser-decodable JPEG or untyped blob whose decoder throws passes through cleanly when passthroughOnDecodeError is true
    const corruptJpeg = new Blob([new Uint8Array([0xff, 0xd8, 0x00, 0x01])], { type: "image/jpeg" });
    const untypedRaw = new Blob([new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])], {
      type: "",
    });
    const failingDecode = vi.fn(async () => {
      throw new DOMException("The source image could not be decoded", "EncodingError");
    });

    const passthroughRes = await compressImageBlob(corruptJpeg, {
      passthroughOnDecodeError: true,
      decodeBitmap: failingDecode,
      createCanvas: harness.createCanvas,
    });
    const untypedPassthrough = await compressImageBlob(untypedRaw, {
      passthroughOnDecodeError: true,
      decodeBitmap: failingDecode,
      createCanvas: harness.createCanvas,
    });
    expect(failingDecode).toHaveBeenCalledTimes(2);
    expect(passthroughRes.reencoded).toBe(false);
    expect(passthroughRes.blob).toBe(corruptJpeg);
    expect(untypedPassthrough.reencoded).toBe(false);
    expect(untypedPassthrough.blob).toBe(untypedRaw);

    // Default (passthroughOnDecodeError omitted / false) still rejects on decode error
    await expect(
      compressImageBlob(corruptJpeg, {
        decodeBitmap: failingDecode,
        createCanvas: harness.createCanvas,
      })
    ).rejects.toThrow("The source image could not be decoded");

    // Adversarial XSS / SVG / XML / HTML payloads MUST fail closed even with passthroughOnDecodeError: true
    const encodeUtf16 = (text: string, littleEndian: boolean): Uint8Array => {
      const out = new Uint8Array(2 + text.length * 2);
      out[0] = littleEndian ? 0xff : 0xfe;
      out[1] = littleEndian ? 0xfe : 0xff;
      const view = new DataView(out.buffer);
      for (let i = 0; i < text.length; i += 1) {
        view.setUint16(2 + i * 2, text.charCodeAt(i), littleEndian);
      }
      return out;
    };

    const adversarialPayloads: Blob[] = [
      new Blob(["<svg></svg>"], { type: "image/svg+xml" }),
      new Blob(["<svg onload=alert(1)/>"], { type: "image/heic" }),
      new Blob(["<html></html>"], { type: "text/html" }),
      new Blob(["<html></html>"], { type: "image/html" }),
      new Blob(["<x/>"], { type: "image/xml" }),
      new Blob([`${" ".repeat(600)}<svg onload=alert(1)></svg>`], { type: "image/heic" }),
      new Blob(["<!-- ok --><html><script>alert(1)</script></html>"], { type: "image/heic" }),
      new Blob(["<body onload=alert(1)>"], { type: "image/heic" }),
      new Blob(["<iframe src=javascript:alert(1)>"], { type: "" }),
      new Blob(["<img src=x onerror=alert(1)>"], { type: "application/octet-stream" }),
      new Blob(["<a href=javascript:alert(1)>x</a>"], { type: "image/heic" }),
      new Blob([encodeUtf16("  <svg onload=alert(1)>", true)], { type: "image/heic" }),
      new Blob([encodeUtf16("\n<html/>", false)], { type: "image/heic" }),
    ];
    decodeSpy.mockClear();
    for (const bad of adversarialPayloads) {
      await expect(
        compressImageBlob(bad, {
          passthroughOnDecodeError: true,
          allowPassthrough: true,
          decodeBitmap: decodeSpy,
          createCanvas: harness.createCanvas,
        })
      ).rejects.toThrow(TypeError);
    }
    expect(decodeSpy).not.toHaveBeenCalled();

    await expect(
      compressImageBlob(new Blob([new Uint8Array(2048)], { type: "image/heic" }), {
        passthroughOnDecodeError: true,
        maxInputBytes: 512,
      })
    ).rejects.toThrow(RangeError);
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compressImageBlob,
  computeTargetDimensions,
  createImageCompressWorkerHandler,
  decodeThumbHashBase64,
  encodeThumbHashBase64,
  getExifOrientationTransform,
  readJpegExifOrientation,
  rgbaToThumbHash,
  shouldFallbackWebpToPng,
  thumbHashToDataUrl,
} from "@abeta.dev/core/media";

describe("@abeta.dev/core/media SSR / Node.js safety", () => {
  it("executes EXIF parsing, ThumbHash PNG encoding, and passthrough compression cleanly without window/document", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(1);
    expect(shouldFallbackWebpToPng("image/webp")).toBe(false);
    expect(computeTargetDimensions(4000, 2000, 1000)).toEqual({ width: 1000, height: 500 });
    expect(getExifOrientationTransform(6, 100, 200)).toEqual([0, 1, -1, 0, 100, 0]);

    const rgba = new Uint8Array(16 * 16 * 4).fill(200);
    const hash = rgbaToThumbHash(16, 16, rgba);
    const b64 = encodeThumbHashBase64(hash);
    expect(decodeThumbHashBase64(b64)).toEqual(hash);
    expect(thumbHashToDataUrl(hash).startsWith("data:image/png;base64,")).toBe(true);

    // Safe passthrough on raster blob in Node (no OffscreenCanvas / createImageBitmap)
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
    const res = await compressImageBlob(blob);
    expect(res.reencoded).toBe(false);
    expect(res.blob).toBe(blob);

    // SVG is STILL rejected fail-closed in SSR/Node even with allowPassthrough: true
    await expect(
      compressImageBlob(new Blob(["<svg/>"], { type: "image/svg+xml" }))
    ).rejects.toThrow(TypeError);

    // Worker handler operates safely without global postMessage
    const handler = createImageCompressWorkerHandler();
    const workerRes = await handler({ data: { id: "ssr-1", file: blob } });
    expect(workerRes.ok).toBe(true);
  });
});

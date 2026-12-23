/**
 * @module @abeta.dev/core/media
 *
 * Zero-dependency universal media utilities:
 * - Client-side EXIF/GPS-stripping canvas image compression with EXIF orientation
 *   parsing (`1..8`), Safari WebP-to-PNG fallback guard, and Web Worker handler helper.
 * - Compact ~28-byte ThumbHash encoder/decoder with pure PNG data URL generation
 *   (zero canvas required — works in SSR, Node, Edge, Workers, and browsers).
 */

export {
  DEFAULT_FALLBACK_JPEG_QUALITY,
  DEFAULT_IMAGE_QUALITY,
  DEFAULT_MAX_IMAGE_DIMENSION,
  DEFAULT_MAX_INPUT_BYTES,
  DEFAULT_MAX_INPUT_DIMENSION,
  DEFAULT_MAX_INPUT_PIXELS,
  compressImageBlob,
  computeTargetDimensions,
  createImageCompressWorkerHandler,
  getExifOrientationTransform,
  isCompressibleRasterMime,
  readJpegExifOrientation,
  shouldFallbackWebpToPng,
  type Canvas2DContextLike,
  type CanvasSurfaceLike,
  type CompressImageOptions,
  type CompressedImageResult,
  type DecodedImageLike,
  type ExifOrientationMatrix,
  type ImageCompressWorkerHandlerConfig,
  type ImageCompressWorkerRequest,
  type ImageCompressWorkerResponse,
  type ImageOutputMimeType,
} from "./image-compress";

export {
  MAX_THUMBHASH_BYTES,
  MAX_THUMBHASH_DIMENSION,
  MIN_THUMBHASH_BYTES,
  decodeThumbHashBase64,
  encodeThumbHashBase64,
  rgbaToThumbHash,
  thumbHashToApproximateAspectRatio,
  thumbHashToAverageRgba,
  thumbHashToDataUrl,
  thumbHashToRgba,
  type ThumbHashAverageRgba,
  type ThumbHashRgbaImage,
} from "./thumbhash";

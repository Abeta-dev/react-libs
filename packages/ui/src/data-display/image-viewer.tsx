"use client";

import * as React from "react"
import { Loader2, ZoomIn, ZoomOut, RotateCw, Maximize, Download, Image as ImageIcon } from "lucide-react"

import { Button } from "../forms/button"
import { Card } from "../layout/card"
import { cn } from "../lib/utils"
import { safeImageUrl } from "../lib/url"

const RASTER_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/i
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * Returns `raw` when it is safe to use as both the `<img>` source and the
 * download link's `href`: an absolute http(s) URL (via `safeImageUrl`), a
 * same-origin relative path, a same-origin `blob:` URL, or a base64 raster
 * `data:image/...` URL. `javascript:`, `vbscript:`, SVG data URLs, protocol-relative
 * (`//host`) and backslash URLs are rejected, so clicking Download can never run script.
 */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
  }
  return false
}

function isSafeBlobUrl(value: string): boolean {
  if (!/^blob:/i.test(value)) return false
  try {
    const inner = new URL(value.slice(5))
    return (
      (inner.protocol === "https:" || inner.protocol === "http:") &&
      !inner.username &&
      !inner.password &&
      Boolean(inner.hostname) &&
      inner.pathname.length > 1
    )
  } catch {
    return false
  }
}

function safeImageViewerSrc(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes("\\") || hasControlChar(trimmed)) return null
  if (RASTER_DATA_URL.test(trimmed)) return trimmed
  if (/^blob:/i.test(trimmed)) return isSafeBlobUrl(trimmed) ? trimmed : null
  if (!URL_SCHEME.test(trimmed)) {
    return trimmed.startsWith("//") ? null : trimmed
  }
  return safeImageUrl(trimmed)
}

function resolveDownloadFilename(file: string | File): string {
  if (typeof file !== "string") {
    return file.name || "image.png"
  }
  const trimmed = file.trim()
  if (/^(?:data|blob):/i.test(trimmed)) {
    return "image.png"
  }
  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0] ?? ""
  const base = withoutQueryOrHash.split("/").pop() ?? ""
  return base || "image.png"
}

export interface ImageViewerProps {
  /** The URL or File object of the image to render */
  file: string | File
  /** Optional class for the outer container */
  className?: string
  /** Text description of the image for accessibility */
  alt?: string
  /** Initial scale of the Image */
  scale?: number
  /** Whether to show a transparent internal download button */
  showDownload?: boolean
  /** Callback when loading succeeds */
  onLoadSuccess?: () => void
  /** Callback when loading fails */
  onLoadError?: (error: string | Event) => void
}

export function ImageViewer({
  file,
  className,
  alt = "Image preview",
  scale = 1.0,
  showDownload = false,
  onLoadSuccess,
  onLoadError,
}: ImageViewerProps) {
  const [error, setError] = React.useState<string | null>(null)
  const [currentScale, setCurrentScale] = React.useState(scale)
  const [rotation, setRotation] = React.useState(0)
  const [isLoading, setIsLoading] = React.useState(true)
  const [imageSrc, setImageSrc] = React.useState<string>("")
  const imgRef = React.useRef<HTMLImageElement>(null)
  const hasLoadedSrcRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (imageSrc && imgRef.current?.complete && hasLoadedSrcRef.current !== imageSrc) {
      hasLoadedSrcRef.current = imageSrc
      setIsLoading(false)
      onLoadSuccess?.()
    }
  }, [imageSrc, onLoadSuccess])

  React.useEffect(() => {
    setCurrentScale(scale)
  }, [scale])

  React.useEffect(() => {
    setIsLoading(true)
    setError(null)
    hasLoadedSrcRef.current = null
    
    if (typeof file === "string") {
      const safeSrc = safeImageViewerSrc(file)
      if (!safeSrc) {
        setImageSrc("")
        setError("Unsupported image URL.")
        setIsLoading(false)
        return
      }
      setImageSrc(safeSrc)
    } else if (file instanceof File) {
      if (!file.type.startsWith("image/")) {
        setError("Provided file is not an image.")
        setIsLoading(false)
        return
      }
      const url = URL.createObjectURL(file)
      setImageSrc(url)
      return () => {
        URL.revokeObjectURL(url)
      }
    } else {
      setError("Invalid file format.")
      setIsLoading(false)
    }
  }, [file])

  function handleImageLoad() {
    hasLoadedSrcRef.current = imageSrc
    setIsLoading(false)
    onLoadSuccess?.()
  }

  function handleImageError(e: React.SyntheticEvent<HTMLImageElement, Event>) {
    setIsLoading(false)
    setError("Failed to load image.")
    onLoadError?.(e.nativeEvent)
  }

  function handleDownload() {
    if (!imageSrc) return
    const a = document.createElement("a")
    a.href = imageSrc
    a.rel = "noopener noreferrer"
    a.download = resolveDownloadFilename(file)
    a.click()
  }

  return (
    <Card className={cn("relative flex flex-col items-center overflow-hidden bg-muted/20", className)}>
      {/* Top Controls Bar */}
      {!error && !isLoading && (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-background/80 backdrop-blur-md p-1 rounded-md border shadow-sm">
          <Button variant="ghost" size="icon" debounceSec={false} onClick={() => setCurrentScale(s => Math.max(s - 0.2, 0.2))} className="h-7 w-7" aria-label="Zoom Out" title="Zoom Out">
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" debounceSec={false} onClick={() => setCurrentScale(1.0)} className="h-7 w-7" aria-label="Reset Zoom" title="Fit Page">
            <Maximize className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" debounceSec={false} onClick={() => setCurrentScale(s => Math.min(s + 0.5, 5.0))} className="h-7 w-7" aria-label="Zoom In" title="Zoom In">
            <ZoomIn className="h-4 w-4" />
          </Button>
          <div className="w-px h-4 bg-border mx-1" />
          <Button variant="ghost" size="icon" debounceSec={false} onClick={() => setRotation(r => (r + 90) % 360)} className="h-7 w-7" aria-label="Rotate" title="Rotate">
            <RotateCw className="h-4 w-4" />
          </Button>
          
          {showDownload && (
            <>
              <div className="w-px h-4 bg-border mx-1" />
              <Button variant="ghost" size="icon" onClick={handleDownload} className="h-7 w-7 text-primary hover:text-primary hover:bg-primary/10" aria-label="Download" title="Download">
                <Download className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      )}

      {/* Image Viewport */}
      <div className="w-full h-full flex justify-center items-center p-4 overflow-auto shrink-0 min-h-[300px] max-h-[70vh]">
        {error ? (
          <div className="h-48 w-full max-w-sm flex flex-col items-center justify-center text-center p-6 space-y-3">
            <ImageIcon className="w-10 h-10 text-destructive/50" />
            <div>
              <p className="font-semibold text-foreground">Failed to load Image</p>
              <p className="text-sm text-muted-foreground">{error}</p>
            </div>
          </div>
        ) : (
          <div className="relative w-full h-full flex justify-center items-center overflow-hidden">
            {isLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center space-y-4">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">Loading Image...</p>
              </div>
            )}
            {imageSrc && (
              <div
                style={{
                  transform: `scale(${currentScale}) rotate(${rotation}deg)`,
                  transition: "transform 0.2s ease-in-out",
                }}
                className="flex justify-center items-center origin-center"
              >
                <img
                  ref={imgRef}
                  src={imageSrc}
                  alt={alt}
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                  className={cn(
                    "max-w-full max-h-full object-contain pointer-events-none shadow-sm border border-border"
                  )}
                  style={{ opacity: isLoading ? 0 : 1, transition: "opacity 0.2s" }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

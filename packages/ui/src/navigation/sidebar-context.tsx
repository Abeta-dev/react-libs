"use client"

import * as React from "react"

import { useIsMobile } from "../hooks/use-mobile"
import { cn } from "../lib/utils"
import { TooltipProvider } from "../overlays/tooltip"

const SIDEBAR_COOKIE_NAME = "sidebar_state"
const SIDEBAR_COOKIE_PATH = "/"
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const MAX_COOKIE_NAME_LENGTH = 128
const MAX_COOKIE_PATH_LENGTH = 256
const RFC6265_COOKIE_NAME_PATTERN = /^[\w!#$%&'*+\-.^`|~]+$/
const COOKIE_PATH_DOT_SEGMENT_PATTERN = /(?:^|\/)\.\.?(?:\/|$)/
const SIDEBAR_WIDTH = "16rem"
export const SIDEBAR_WIDTH_MOBILE = "18rem"
const SIDEBAR_WIDTH_ICON = "3rem"
const SIDEBAR_KEYBOARD_SHORTCUT = "b"

function isHttpsOrigin(): boolean {
  return typeof window !== "undefined" && window.location?.protocol === "https:"
}

function sanitizeCookieName(name?: string): string {
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > MAX_COOKIE_NAME_LENGTH ||
    !RFC6265_COOKIE_NAME_PATTERN.test(name)
  ) {
    return SIDEBAR_COOKIE_NAME
  }
  return name
}

function hasUnsafeCookiePathChar(path: string): boolean {
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i)
    if (
      code < 0x21 ||
      code > 0x7e ||
      code === 0x3b ||
      code === 0x3f ||
      code === 0x23 ||
      code === 0x5c
    ) {
      return true
    }
  }
  return false
}

function sanitizeCookiePath(path?: string): string {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.length > MAX_COOKIE_PATH_LENGTH ||
    hasUnsafeCookiePathChar(path) ||
    path.includes("//") ||
    COOKIE_PATH_DOT_SEGMENT_PATTERN.test(path)
  ) {
    return SIDEBAR_COOKIE_PATH
  }
  return path
}

function resolveSidebarCookieConfig(
  cookieName?: string,
  cookiePath?: string
): { name: string; path: string } {
  const sanitizedName = sanitizeCookieName(cookieName)
  const resolvedPath = sanitizeCookiePath(cookiePath)
  const isHttps = isHttpsOrigin()
  const lowerName = sanitizedName.toLowerCase()

  let resolvedName = sanitizedName
  if (lowerName.startsWith("__host-")) {
    if (!isHttps || resolvedPath !== SIDEBAR_COOKIE_PATH) {
      resolvedName = SIDEBAR_COOKIE_NAME
    }
  } else if (lowerName.startsWith("__secure-") && !isHttps) {
    resolvedName = SIDEBAR_COOKIE_NAME
  }

  return { name: resolvedName, path: resolvedPath }
}

function parseSidebarCookieBoolean(value: string | undefined): boolean | undefined {
  if (value === "true") return true
  if (value === "false") return false
  return undefined
}

function readCookieValue(name: string): string | undefined {
  if (typeof document === "undefined") return undefined
  let rawCookie: string
  try {
    rawCookie = document.cookie
  } catch {
    return undefined
  }
  if (!rawCookie) return undefined
  const segments = rawCookie.split(";")
  for (const segment of segments) {
    const trimmed = segment.trim()
    if (!trimmed) continue
    const eqIndex = trimmed.indexOf("=")
    if (eqIndex <= 0) continue
    if (trimmed.slice(0, eqIndex).trim() === name) {
      return trimmed.slice(eqIndex + 1).trim()
    }
  }
  return undefined
}

function writeSidebarCookie(name: string, openState: boolean, path: string): void {
  if (typeof document === "undefined") return
  const isHttps = isHttpsOrigin()
  const secureAttr = isHttps ? "; Secure" : ""
  try {
    document.cookie = `${name}=${openState}; path=${path}; max-age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax${secureAttr}`
  } catch {
    // Ignore SecurityError in sandboxed iframes or restricted cookie contexts
  }
}

export type SidebarContextProps = {
  state: "expanded" | "collapsed"
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

export function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.")
  }

  return context
}

/**
 * Props for the {@link SidebarProvider} component.
 *
 * In SSR frameworks (like Next.js App Router), `defaultOpen` must be set from the server-read cookie
 * (`cookies().get('sidebar_state')` or your custom `cookieName`) to avoid hydration mismatch if the
 * cookie state differs from the default.
 */
export interface SidebarProviderProps extends React.ComponentProps<"div"> {
  /**
   * Initial open state of the sidebar.
   *
   * In SSR frameworks (like Next.js App Router), `defaultOpen` must be set from the server-read cookie
   * (`cookies().get('sidebar_state')` or your custom `cookieName`) to avoid hydration mismatch if the
   * cookie state differs from the default.
   *
   * @default true
   */
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /**
   * Optional cookie name used to persist sidebar open state across reloads.
   * Accepts RFC 6265 token characters up to 128 chars. Enforces RFC 6265bis prefix invariants
   * (`__Host-` requires HTTPS and `path="/"`; `__Secure-` requires HTTPS); invalid values fall
   * back to `"sidebar_state"`.
   *
   * @default "sidebar_state"
   */
  cookieName?: string | undefined
  /**
   * Optional cookie `path` attribute scoping where sidebar state is persisted (e.g. `"/admin"`).
   * Must start with `"/"`, use printable US-ASCII (`0x21..0x7E`), and exclude `;`, `?`, `#`, `\`,
   * `//`, and dot-segments (`.` / `..`) up to 256 chars; invalid values fall back to `"/"`.
   * `; Secure` is automatically appended when running over `https:`.
   *
   * @default "/"
   */
  cookiePath?: string | undefined
}

/**
 * State provider for the Sidebar component and context.
 *
 * In SSR frameworks (like Next.js App Router), `defaultOpen` must be set from the server-read cookie
 * (`cookies().get('sidebar_state')` or your custom `cookieName`) to avoid hydration mismatch if the
 * cookie state differs from the default.
 */
export const SidebarProvider = React.forwardRef<
  HTMLDivElement,
  SidebarProviderProps
>(function SidebarProvider(
  {
    defaultOpen = true,
    open: openProp,
    onOpenChange: setOpenProp,
    cookieName,
    cookiePath,
    className,
    style,
    children,
    ...props
  },
  ref
) {
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = React.useState(false)
  const { name: resolvedCookieName, path: resolvedCookiePath } =
    resolveSidebarCookieConfig(cookieName, cookiePath)

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  // Initial state reads cookie immediately to avoid post-paint SSR/client flash.
  const [_open, _setOpen] = React.useState(() => {
    const parsed = parseSidebarCookieBoolean(readCookieValue(resolvedCookieName))
    return parsed ?? defaultOpen
  })
  const open = openProp ?? _open
  const openRef = React.useRef(open)
  const prevCookieNameRef = React.useRef(resolvedCookieName)

  React.useEffect(() => {
    openRef.current = open
  }, [open])

  // Client-side fallback: synchronize state if cookie was updated externally or cookieName changed
  React.useEffect(() => {
    const cookieNameChanged = prevCookieNameRef.current !== resolvedCookieName
    prevCookieNameRef.current = resolvedCookieName
    const parsed = parseSidebarCookieBoolean(readCookieValue(resolvedCookieName))
    if (parsed !== undefined) {
      _setOpen((prev) => (prev !== parsed ? parsed : prev))
    } else if (cookieNameChanged) {
      _setOpen((prev) => (prev !== defaultOpen ? defaultOpen : prev))
    }
  }, [resolvedCookieName, defaultOpen])

  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const currentOpen = openProp ?? openRef.current
      const openState = typeof value === "function" ? value(currentOpen) : value
      openRef.current = openState
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
      }
      writeSidebarCookie(resolvedCookieName, openState, resolvedCookiePath)
    },
    [setOpenProp, openProp, resolvedCookieName, resolvedCookiePath]
  )

  // Helper to toggle the sidebar.
  const toggleSidebar = React.useCallback(() => {
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open)
  }, [isMobile, setOpen, setOpenMobile])

  // Adds a keyboard shortcut to toggle the sidebar.
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === SIDEBAR_KEYBOARD_SHORTCUT &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [toggleSidebar])

  // We add a state so that we can do data-state="expanded" or "collapsed".
  // This makes it easier to style the sidebar with Tailwind classes.
  const state = open ? "expanded" : "collapsed"

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar]
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <TooltipProvider delayDuration={0}>
        <div
          ref={ref}
          data-slot="sidebar-wrapper"
          style={
            {
              "--sidebar-width": SIDEBAR_WIDTH,
              "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
              ...style,
            } as React.CSSProperties
          }
          className={cn(
            "group/sidebar-wrapper has-data-[variant=inset]:bg-sidebar flex min-h-svh w-full",
            className
          )}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  )
})
SidebarProvider.displayName = "SidebarProvider"

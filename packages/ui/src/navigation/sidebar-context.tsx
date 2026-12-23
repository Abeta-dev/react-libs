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
const SIDEBAR_WIDTH = "16rem"
export const SIDEBAR_WIDTH_MOBILE = "18rem"
const SIDEBAR_WIDTH_ICON = "3rem"
const SIDEBAR_KEYBOARD_SHORTCUT = "b"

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
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x3b) {
      return true
    }
  }
  return /\s/.test(path)
}

function sanitizeCookiePath(path?: string): string {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.length > MAX_COOKIE_PATH_LENGTH ||
    hasUnsafeCookiePathChar(path)
  ) {
    return SIDEBAR_COOKIE_PATH
  }
  return path
}

function readCookieValue(name: string): string | undefined {
  if (typeof document === "undefined" || !document.cookie) return undefined
  const segments = document.cookie.split(";")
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
  if (typeof document !== "undefined") {
    document.cookie = `${name}=${openState}; path=${path}; max-age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax`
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
   * Accepts RFC 6265 token characters up to 128 chars; invalid values fall back to `"sidebar_state"`.
   *
   * @default "sidebar_state"
   */
  cookieName?: string | undefined
  /**
   * Optional cookie `path` attribute scoping where sidebar state is persisted (e.g. `"/admin"`).
   * Must start with `"/"` and contain no `;`, whitespace, or control characters (max 256 chars);
   * invalid values fall back to `"/"`.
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
  const resolvedCookieName = sanitizeCookieName(cookieName)
  const resolvedCookiePath = sanitizeCookiePath(cookiePath)

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  // Initial state reads cookie immediately to avoid post-paint SSR/client flash.
  const [_open, _setOpen] = React.useState(() => {
    const cookieVal = readCookieValue(resolvedCookieName)
    if (cookieVal) {
      return cookieVal === "true"
    }
    return defaultOpen
  })
  const open = openProp ?? _open

  // Client-side fallback: synchronize state if cookie was updated externally
  React.useEffect(() => {
    const cookieVal = readCookieValue(resolvedCookieName)
    if (cookieVal) {
      const nextOpen = cookieVal === "true"
      _setOpen((prev) => (prev !== nextOpen ? nextOpen : prev))
    }
  }, [resolvedCookieName])

  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      if (setOpenProp) {
        const openState = typeof value === "function" ? value(openProp ?? false) : value
        setOpenProp(openState)
        writeSidebarCookie(resolvedCookieName, openState, resolvedCookiePath)
      } else {
        _setOpen((prev) => {
          const openState = typeof value === "function" ? value(prev) : value
          writeSidebarCookie(resolvedCookieName, openState, resolvedCookiePath)
          return openState
        })
      }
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

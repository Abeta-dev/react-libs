import * as React from "react"

type ToastVariant = "default" | "destructive" | "success" | "warning" | "info"

/**
 * Pure structural toast props decoupled from `@radix-ui/react-toast` so
 * `@abeta.dev/ui/hooks/use-toast` emits zero Radix imports in `.d.ts` while
 * remaining 100% structurally compatible with `<Toast />` and `<Toaster />`.
 */
interface ToastHookProps extends Omit<React.ComponentPropsWithoutRef<"li">, "title"> {
  variant?: ToastVariant | null | undefined
  open?: boolean | undefined
  defaultOpen?: boolean | undefined
  onOpenChange?: ((open: boolean) => void) | undefined
  forceMount?: true | undefined
  type?: "foreground" | "background" | undefined
  duration?: number | undefined
  onEscapeKeyDown?: ((event: KeyboardEvent) => void) | undefined
  onPause?: (() => void) | undefined
  onResume?: (() => void) | undefined
  asChild?: boolean | undefined
}

type ToastHookActionElement = React.ReactElement

const TOAST_LIMIT = 1
const TOAST_REMOVE_DELAY = 1000

type ToasterToast = ToastHookProps & {
  id: string
  title?: React.ReactNode
  description?: React.ReactNode
  action?: ToastHookActionElement
}

const TOAST_STORE_KEY = Symbol.for("@abeta.dev/ui/toast-store")

interface ToastStore {
  count: number
  memoryState: State
  listeners: Set<() => void>
  toastTimeouts: Map<string, ReturnType<typeof setTimeout>>
}

function getToastStore(): ToastStore {
  let store = Reflect.get(globalThis, TOAST_STORE_KEY) as ToastStore | undefined
  if (!store) {
    store = {
      count: 0,
      memoryState: { toasts: [] },
      listeners: new Set(),
      toastTimeouts: new Map(),
    }
    Reflect.set(globalThis, TOAST_STORE_KEY, store)
  }
  return store
}

function genId() {
  const store = getToastStore()
  store.count = (store.count + 1) % Number.MAX_SAFE_INTEGER
  return store.count.toString()
}

type Action =
  | {
      type: "ADD_TOAST"
      toast: ToasterToast
    }
  | {
      type: "UPDATE_TOAST"
      toast: Partial<ToasterToast>
    }
  | {
      type: "DISMISS_TOAST"
      toastId?: ToasterToast["id"] | undefined
    }
  | {
      type: "REMOVE_TOAST"
      toastId?: ToasterToast["id"] | undefined
    }

interface State {
  toasts: ToasterToast[]
}

const addToRemoveQueue = (toastId: string) => {
  const { toastTimeouts } = getToastStore()
  if (toastTimeouts.has(toastId)) {
    return
  }

  const timeout = setTimeout(() => {
    toastTimeouts.delete(toastId)
    dispatch({
      type: "REMOVE_TOAST",
      toastId: toastId,
    })
  }, TOAST_REMOVE_DELAY)

  toastTimeouts.set(toastId, timeout)
}

export const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case "ADD_TOAST":
      return {
        ...state,
        toasts: [action.toast, ...state.toasts].slice(0, TOAST_LIMIT),
      }

    case "UPDATE_TOAST":
      return {
        ...state,
        toasts: state.toasts.map((t) =>
          t.id === action.toast.id ? { ...t, ...action.toast } : t
        ),
      }

    case "DISMISS_TOAST": {
      const { toastId } = action

      // ! Side effects ! - This could be extracted into a dismissToast() action,
      // but I'll keep it here for simplicity
      if (toastId) {
        addToRemoveQueue(toastId)
      } else {
        state.toasts.forEach((toast) => {
          addToRemoveQueue(toast.id)
        })
      }

      return {
        ...state,
        toasts: state.toasts.map((t) =>
          t.id === toastId || toastId === undefined
            ? {
                ...t,
                open: false,
              }
            : t
        ),
      }
    }
    case "REMOVE_TOAST":
      if (action.toastId === undefined) {
        return {
          ...state,
          toasts: [],
        }
      }
      return {
        ...state,
        toasts: state.toasts.filter((t) => t.id !== action.toastId),
      }
  }
}

function dispatch(action: Action) {
  const store = getToastStore()
  store.memoryState = reducer(store.memoryState, action)
  store.listeners.forEach((listener) => {
    listener()
  })
}

type Toast = Omit<ToasterToast, "id">

function toast({ ...props }: Toast) {
  const id = genId()

  const update = (props: ToasterToast) =>
    dispatch({
      type: "UPDATE_TOAST",
      toast: { ...props, id },
    })
  const dismiss = () => dispatch({ type: "DISMISS_TOAST", toastId: id })

  dispatch({
    type: "ADD_TOAST",
    toast: {
      ...props,
      id,
      open: true,
      onOpenChange: (open: boolean) => {
        if (!open) dismiss()
      },
    },
  })

  return {
    id: id,
    dismiss,
    update,
  }
}

function subscribe(listener: () => void) {
  const { listeners } = getToastStore()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): State {
  return getToastStore().memoryState
}

const SERVER_SNAPSHOT: State = { toasts: [] }

function getServerSnapshot(): State {
  return SERVER_SNAPSHOT
}

function useToast() {
  const state = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  return {
    ...state,
    toast,
    dismiss: (toastId?: string) => dispatch({ type: "DISMISS_TOAST", toastId }),
  }
}

export { useToast, toast }

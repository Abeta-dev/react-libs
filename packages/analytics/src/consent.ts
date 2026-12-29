export type ConsentState = "granted" | "denied" | "unset";

export type ConsentListener = (granted: boolean, state: ConsentState) => void;

export interface ConsentControllerOptions {
  /** Initial opt-in decision when no persisted choice exists and Do Not Track does not deny consent. */
  initialConsent?: boolean | undefined;
  /** Optional `localStorage` key used to persist explicit consent decisions (`"granted"` / `"denied"`). */
  storageKey?: string | undefined;
  /** When `true`, honors browser Do Not Track (`navigator.doNotTrack === "1"` / `"yes"`) and Global Privacy Control (`navigator.globalPrivacyControl === true`) as an initial denial unless explicitly granted. */
  respectDoNotTrack?: boolean | undefined;
}

export interface ConsentController {
  hasConsent(): boolean;
  getState(): ConsentState;
  setConsent(granted: boolean): void;
  reset(): void;
  subscribe(listener: ConsentListener): () => void;
}

function isDoNotTrackEnabled(): boolean {
  if (typeof navigator !== "undefined") {
    const dnt = navigator.doNotTrack;
    if (dnt === "1" || dnt === "yes") {
      return true;
    }
    const gpc = (navigator as { globalPrivacyControl?: unknown }).globalPrivacyControl;
    if (gpc === true) {
      return true;
    }
  }
  if (typeof window !== "undefined") {
    const winDnt = (window as { doNotTrack?: unknown }).doNotTrack;
    if (winDnt === "1" || winDnt === "yes") {
      return true;
    }
  }
  return false;
}

function readStoredConsent(storageKey?: string): ConsentState | null {
  if (!storageKey || typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    if (!storage) return null;
    const raw = storage.getItem(storageKey);
    if (raw === "granted" || raw === "denied") {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredConsent(storageKey: string | undefined, value: "granted" | "denied" | null): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    if (!storage) return;
    if (value === null) {
      storage.removeItem(storageKey);
    } else {
      storage.setItem(storageKey, value);
    }
  } catch {
    // Private browsing or storage quota exceeded; keep in-memory state only.
  }
}

function resolveInitialConsentState(options: ConsentControllerOptions): ConsentState {
  const persisted = readStoredConsent(options.storageKey);
  if (persisted !== null) {
    return persisted;
  }
  if (options.respectDoNotTrack === true && isDoNotTrackEnabled()) {
    return "denied";
  }
  if (typeof options.initialConsent === "boolean") {
    return options.initialConsent ? "granted" : "denied";
  }
  return "unset";
}

function notifyListeners(
  listeners: ReadonlySet<ConsentListener>,
  granted: boolean,
  state: ConsentState
): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(granted, state);
    } catch {
      // Best-effort isolation: one subscriber error must never block others.
    }
  }
}

export function createConsentController(
  options: ConsentControllerOptions = {}
): ConsentController {
  // A blank key would persist decisions under an empty name; treat it as unset.
  const storageKey = options.storageKey?.trim() || undefined;
  let state: ConsentState = resolveInitialConsentState({ ...options, storageKey });
  const listeners = new Set<ConsentListener>();

  return {
    hasConsent(): boolean {
      return state === "granted";
    },
    getState(): ConsentState {
      return state;
    },
    setConsent(granted: boolean): void {
      const next: ConsentState = granted ? "granted" : "denied";
      writeStoredConsent(storageKey, next);
      if (state === next) return;
      state = next;
      notifyListeners(listeners, granted, state);
    },
    reset(): void {
      writeStoredConsent(storageKey, null);
      if (state === "unset") return;
      state = "unset";
      notifyListeners(listeners, false, state);
    },
    subscribe(listener: ConsentListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

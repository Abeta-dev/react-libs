import { generateUUID } from "./session";
import type { ComponentContext } from "./types";

export interface DomTrackerOptions {
  onInteraction: (
    component: ComponentContext,
    interactionMetadata: Record<string, unknown>
  ) => void;
  maskPatterns?: RegExp[] | undefined;
  /**
   * Opt-in flag to capture element `innerText`/`textContent` when `data-track-name`
   * and `aria-label` are absent. Defaults to `false` so raw user PII is never scraped by default.
   */
  captureElementText?: boolean | undefined;
}

const BLOCKED_METADATA_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Safely parses JSON metadata from untrusted DOM attributes,
 * mitigating Prototype Pollution (CWE-1321) and ignoring non-object structures.
 */
export function safeParseMetadata(raw: string | null): Record<string, unknown> {
  if (!raw || typeof raw !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(record)) {
      if (BLOCKED_METADATA_KEYS.has(key)) {
        continue;
      }
      const desc = Object.getOwnPropertyDescriptor(record, key);
      if (!desc) continue;
      Object.defineProperty(clean, key, {
        value: desc.value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return clean;
  } catch {
    return {};
  }
}

export class DomTracker {
  private onInteraction: DomTrackerOptions["onInteraction"];
  private maskPatterns: RegExp[];
  private captureElementText: boolean;
  private isListening = false;

  private handleClickBound = this.handleClick.bind(this);
  private handleChangeBound = this.handleChange.bind(this);
  private handleSubmitBound = this.handleSubmit.bind(this);

  constructor(options: DomTrackerOptions) {
    this.onInteraction = options.onInteraction;
    this.captureElementText = options.captureElementText === true;
    this.maskPatterns = options.maskPatterns ?? [
      /password/i,
      /secret/i,
      /token/i,
      /aadhaar/i,
      /pan/i,
      /ssn/i,
      /credit[-_]?card/i,
      /cvv/i,
    ];
  }

  public start(): void {
    if (typeof document === "undefined" || this.isListening) return;
    document.addEventListener("click", this.handleClickBound, true);
    document.addEventListener("change", this.handleChangeBound, true);
    document.addEventListener("submit", this.handleSubmitBound, true);
    this.isListening = true;
  }

  public stop(): void {
    if (typeof document === "undefined" || !this.isListening) return;
    document.removeEventListener("click", this.handleClickBound, true);
    document.removeEventListener("change", this.handleChangeBound, true);
    document.removeEventListener("submit", this.handleSubmitBound, true);
    this.isListening = false;
  }

  private isContentEditableElement(el: HTMLElement): boolean {
    const attr = el.getAttribute("contenteditable");
    if (attr !== null) {
      return attr.toLowerCase() !== "false";
    }
    if (el.isContentEditable) return true;
    return el.closest('[contenteditable]:not([contenteditable="false"])') !== null;
  }

  private isSensitiveInputElement(el: HTMLInputElement): boolean {
    if (el.type === "password" || el.type === "hidden") return true;
    const autocomplete = el.getAttribute("autocomplete") || "";
    if (/\b(?:current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp)\b/i.test(autocomplete)) {
      return true;
    }
    const candidates = [el.name, el.id, autocomplete].filter(Boolean);
    return candidates.some((candidate) =>
      this.maskPatterns.some((pattern) => pattern.test(candidate))
    );
  }

  private isSensitiveElement(el: HTMLElement): boolean {
    if (el.hasAttribute("data-track-ignore")) return true;

    if (
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      this.isContentEditableElement(el)
    ) {
      return true;
    }

    return el instanceof HTMLInputElement && this.isSensitiveInputElement(el);
  }

  private findTrackableElement(target: EventTarget | null): HTMLElement | null {
    if (!target || !(target instanceof HTMLElement)) return null;

    // Check if target or any parent is explicitly ignored or contenteditable
    if (target.closest("[data-track-ignore]") || this.isContentEditableElement(target)) {
      return null;
    }

    // Find closest interactive element
    const trackable = target.closest<HTMLElement>(
      "button, a[href], input, select, textarea, [role='button'], [role='tab'], [role='menuitem'], [data-track-name]"
    );

    if (trackable && this.isSensitiveElement(trackable)) {
      return null;
    }

    return trackable;
  }

  private getElementAccessibleName(el: HTMLElement): string {
    const explicitName = el.getAttribute("data-track-name");
    if (explicitName) return explicitName;

    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) return ariaLabel.trim();

    if (el instanceof HTMLInputElement) {
      if (el.placeholder) return el.placeholder.trim();
      if (el.name) return el.name;
    }

    if (this.captureElementText) {
      const innerText = el.innerText || el.textContent;
      if (innerText && innerText.trim()) {
        return innerText.trim().replace(/\s+/g, " ").slice(0, 80);
      }
    }

    return el.tagName.toLowerCase();
  }

  private collectJourneyMetadata(el: HTMLElement): Record<string, unknown> {
    const metadata: Record<string, unknown> = {};

    // Collect closest track area boundary attributes
    const area = el.closest<HTMLElement>("[data-track-area]");
    if (area) {
      const journey = area.getAttribute("data-track-area-journey");
      const step = area.getAttribute("data-track-area-step");
      const rawMeta = area.getAttribute("data-track-area-metadata");

      if (journey) metadata.journey = journey;
      if (step) metadata.step = step;
      if (rawMeta) {
        Object.assign(metadata, safeParseMetadata(rawMeta));
      }
    }

    // Collect element's own data-track-metadata
    const elMeta = el.getAttribute("data-track-metadata");
    if (elMeta) {
      Object.assign(metadata, safeParseMetadata(elMeta));
    }

    return metadata;
  }

  private resolveComponentContext(
    el: HTMLElement,
    interaction: "click" | "change" | "submit"
  ): ComponentContext {
    let componentId = el.getAttribute("data-component-id");
    if (!componentId) {
      componentId = `cmp_${generateUUID().slice(0, 12)}`;
      el.setAttribute("data-component-id", componentId);
    }

    const name = this.getElementAccessibleName(el);
    const type = el.getAttribute("role") || el.tagName.toLowerCase();

    return {
      id: componentId,
      name,
      type,
      interaction,
      interactionCount: 1, // Will be incremented by session manager
    };
  }

  private handleClick(event: MouseEvent): void {
    const el = this.findTrackableElement(event.target);
    if (!el) return;

    const component = this.resolveComponentContext(el, "click");
    const metadata = this.collectJourneyMetadata(el);
    this.onInteraction(component, metadata);
  }

  private handleChange(event: Event): void {
    const el = this.findTrackableElement(event.target);
    if (!el) return;

    const component = this.resolveComponentContext(el, "change");
    const metadata = this.collectJourneyMetadata(el);
    this.onInteraction(component, metadata);
  }

  private handleSubmit(event: SubmitEvent): void {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form || form.closest("[data-track-ignore]")) return;

    let formId = form.getAttribute("data-component-id");
    if (!formId) {
      formId = `form_${generateUUID().slice(0, 12)}`;
      form.setAttribute("data-component-id", formId);
    }

    const formName =
      form.getAttribute("data-track-name") ||
      form.getAttribute("name") ||
      form.getAttribute("id") ||
      "form";

    const component: ComponentContext = {
      id: formId,
      name: formName,
      type: "form",
      interaction: "submit",
      interactionCount: 1,
    };

    const metadata = this.collectJourneyMetadata(form);
    this.onInteraction(component, metadata);
  }
}

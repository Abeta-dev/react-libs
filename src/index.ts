/**
 * @module @abeta.dev/react-libs
 * @deprecated The umbrella package '@abeta.dev/react-libs' is deprecated in favor of modular scoped packages.
 * All exports are maintained for backward compatibility only and will be sunset in a future major version.
 * 
 * Recommended migrations:
 * - Core UI Primitives & Design System: migrate to '@abeta.dev/ui'
 * - India FinTech & Statutory Compliance: migrate to '@abeta.dev/india' or '@abeta.dev/india/react'
 * - Assessment & Candidate Evaluation Widgets: migrate to '@abeta.dev/talent'
 * - Enterprise Authentication: migrate to '@abeta.dev/auth'
 */

export { cn } from "./lib/utils";

// ─── Formatters & Utilities ──────────────────────────────────────────────────
export * from "./lib/formatters";
export * from "./lib/export-utils";
export * from "./lib/validators";
export * from "./lib/locations";
export * from "./lib/blob-storage";
export * from "./lib/masking";
export * from "./lib/telemetry";
export * from "./lib/analytics";
export * from "./lib/platform";
export {
  normalizeCsvHeader,
  parseCsv,
  type CsvColumnSpec,
  type CsvParseError,
  type ParseCsvOptions,
  type ParseCsvResult,
} from "../packages/ui/src/lib/spreadsheet";
export * from "../packages/ui/src/lib/status-helpers";

// ─── Hooks ───────────────────────────────────────────────────────────────────
export * from "./hooks/use-mobile";
export * from "./hooks/use-debounce";
export * from "./hooks/use-local-storage";
export * from "./hooks/use-toast";
export * from "./hooks/use-platform";
export * from "./hooks/use-pwa-install";
export * from "./hooks/use-offline-queue";
export * from "./hooks/use-click-backpressure";
export * from "./hooks/use-local-first-store";

// ─── Forms & Inputs ──────────────────────────────────────────────────────────
export * from "./components/ui/forms/async-select";
export * from "./components/ui/forms/button";
export * from "./components/ui/forms/button-group";
export * from "./components/ui/forms/checkbox";
export * from "./components/ui/forms/combobox";
export * from "./components/ui/forms/field";
export * from "./components/ui/forms/file-upload";
export * from "./components/ui/forms/filter-select";
export * from "./components/ui/forms/form";
export * from "./components/ui/forms/input";
export * from "./components/ui/forms/input-group";
export * from "./components/ui/forms/input-otp";
export * from "./components/ui/forms/label";
export * from "./components/ui/forms/multi-select";
export * from "./components/ui/forms/radio-group";
export * from "./components/ui/forms/search-field";
export * from "./components/ui/forms/select";
export * from "./components/ui/forms/skill-tag-cloud";
export * from "./components/ui/forms/slider";
export * from "./components/ui/forms/switch";
export * from "./components/ui/forms/textarea";
export * from "./components/ui/forms/toggle";
export * from "./components/ui/forms/toggle-group";

// ─── Layout & Page Primitives ────────────────────────────────────────────────
export * from "./components/ui/layout/aspect-ratio";
export * from "./components/ui/layout/card";
export * from "./components/ui/layout/detail-grid";
export * from "./components/ui/layout/page-header";
export * from "./components/ui/layout/resizable";
export * from "./components/ui/layout/scroll-area";
export * from "./components/ui/layout/separator";

// ─── Data Display & Enterprise Composites ───────────────────────────────────
export * from "./components/ui/data-display/ActiveFilterBadge";
export * from "./components/ui/data-display/accordion";
export * from "./components/ui/data-display/amount-summary-card";
export * from "./components/ui/data-display/avatar";
export * from "./components/ui/data-display/badge";
export * from "./components/ui/data-display/bilingual-tooltip";
export * from "./components/ui/data-display/carousel";
export * from "./components/ui/data-display/chart";
export * from "./components/ui/data-display/collapsible";
export * from "./components/ui/data-display/data-table";
export * from "./components/ui/data-display/image-viewer";
export * from "./components/ui/data-display/info-list";
export * from "./components/ui/data-display/kpi-card";
export * from "./components/ui/data-display/line-items-card";
export * from "./components/ui/data-display/match-score-gauge";
export * from "./components/ui/data-display/metric-ticker";
export * from "./components/ui/data-display/quota-card";
export * from "./components/ui/data-display/payment-ledger";
// Note: PdfViewer is exported exclusively via '@abeta.dev/react-libs/pdf' to safeguard Node.js SSR environments from DOMMatrix evaluation.
export * from "./components/ui/data-display/pipeline-kanban";
export * from "./components/ui/data-display/proof-of-work-card";
export * from "./components/ui/data-display/proof-of-work-certificate";
export * from "./components/ui/data-display/radar-sweep";
export * from "../packages/ui/src/data-display/rag-badge";
export * from "./components/ui/data-display/salary-range-display";
export * from "./components/ui/data-display/status-badge";
export * from "./components/ui/data-display/table";
export * from "./components/ui/data-display/timeline";

// ─── Navigation ──────────────────────────────────────────────────────────────
export * from "./components/ui/navigation/breadcrumb";
export * from "./components/ui/navigation/menubar";
export * from "./components/ui/navigation/navigation-menu";
export * from "./components/ui/navigation/onboarding-panel";
export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  DataTablePagination,
} from "./components/ui/navigation/pagination";
export type {
  PaginationLinkProps,
  PaginationPreviousProps,
  PaginationNextProps,
  StandalonePaginationProps,
} from "./components/ui/navigation/pagination";
export * from "./components/ui/navigation/persona-dropdown";
export * from "./components/ui/navigation/sidebar";
export * from "./components/ui/navigation/stepper";
export * from "./components/ui/navigation/tabs";
export * from "./components/ui/navigation/mobile-bottom-nav";

// ─── Overlays & Drawers ──────────────────────────────────────────────────────
export * from "./components/ui/overlays/alert-dialog";
export * from "./components/ui/overlays/command";
export * from "./components/ui/overlays/confirm-dialog";
export * from "./components/ui/overlays/context-menu";
export * from "./components/ui/overlays/create-entity-panel";
export * from "./components/ui/overlays/dialog";
export * from "./components/ui/overlays/drawer";
export * from "./components/ui/overlays/dropdown-menu";
export * from "./components/ui/overlays/hover-card";
export * from "./components/ui/overlays/sheet";
export * from "./components/ui/overlays/tooltip";
export * from "./components/ui/overlays/diagnostic-quiz";

// ─── Feedback, Loading & Status ──────────────────────────────────────────────
export * from "./components/ui/feedback/alert";
export * from "./components/ui/feedback/app-splash-screen";
export * from "./components/ui/feedback/banner";
export * from "./components/ui/feedback/checkpoint-runner";
export * from "./components/ui/feedback/copy-button";
export * from "./components/ui/feedback/empty";
export * from "./components/ui/feedback/empty-state";
export * from "./components/ui/feedback/error-boundary";
export * from "./components/ui/feedback/error-state";
export * from "../packages/ui/src/feedback/expiry-alert-strip";
export * from "./components/ui/feedback/impersonation-banner";
export * from "./components/ui/feedback/install-pwa-banner";
export * from "./components/ui/feedback/loading-state";
export * from "./components/ui/feedback/onboarding-notice";
export * from "./components/ui/feedback/progress";
export * from "./components/ui/feedback/progress-ring";
export * from "./components/ui/feedback/reaction-bar";
export * from "./components/ui/feedback/role-empty-state";
export * from "./components/ui/feedback/skeleton";
export * from "./components/ui/feedback/skeleton-list";
export {
  Toaster as SonnerToaster,
  Toaster as Sonner,
  type SonnerTheme,
  type ToasterProps as SonnerToasterProps,
} from "./components/ui/feedback/sonner";
export * from "./components/ui/feedback/spinner";
export * from "./components/ui/feedback/success-micro-interaction";
export * from "./components/ui/feedback/toast";
export * from "./components/ui/feedback/toaster";
export * from "./components/ui/feedback/workspace-banner";

// ─── Core & Primitives ───────────────────────────────────────────────────────
export * from "./components/ui/core/calendar";
export * from "./components/ui/core/date-range-picker";
export * from "./components/ui/core/item";
export * from "./components/ui/core/kbd";
export * from "./components/ui/core/language-toggle";
export * from "./components/ui/core/popover";
export * from "./components/ui/core/typography";

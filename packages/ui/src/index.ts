/**
 * @module @abeta.dev/ui
 * Accessible, high-performance React 19 UI component primitives built with
 * Tailwind CSS v4, zero-dependency native primitives, and Base UI (`@base-ui/react`).
 *
 * Zero-Radix & Zero-Heavy-Optional-Peer Architecture:
 * Zero `@radix-ui/*` packages remain in `@abeta.dev/ui`. Floating overlays,
 * menus, select, scroll-area, and slider use a single optional `@base-ui/react`
 * peer alongside optional widget peers (`sonner`, `date-fns`, `input-otp`,
 * `react-resizable-panels`). 15 core HTML/state primitives (`Slot`, `Separator`,
 * `Label`, `AspectRatio`, `Progress`, `Avatar`, `Switch`, `Checkbox`, `Toggle`,
 * `ToggleGroup`, `Collapsible`, `Accordion`, `Tabs`, `RadioGroup`, and `Toast`)
 * are native zero-dependency implementations, so consumers importing any of the
 * 59 zero-dependency leaf subpaths (`./utils`, `./hooks`, `./hooks/use-toast`,
 * `./accordion`, `./app-splash-screen`, `./aspect-ratio`, `./avatar`, `./badge`,
 * `./breadcrumb`, `./button`, `./button-group`, `./card`, `./checkbox`, `./chip`,
 * `./collapsible`, `./copy-button`, `./data-table`, `./empty-state`,
 * `./error-boundary`, `./error-state`, `./field`, `./info-tip`, `./input`,
 * `./input-group`, `./install-pwa-banner`, `./item`, `./label`,
 * `./native-select`, `./network-status-banner`, `./pdf-canvas`, `./progress`,
 * `./radio-group`, `./range-inputs`, `./range-slider`, `./countdown-undo-toast`,
 * `./rag-badge`, `./expiry-alert-strip`, `./accessible-tab-bar`, `./responsive-dialog`,
 * `./separator`, `./mobile-bottom-nav`, `./skeleton`, `./switch`, `./table`, `./tabs`,
 * `./textarea`, `./toast`, `./toggle`, `./toggle-group`, `./country-picker`,
 * `./percentage-split-editor`, `./async-combobox`, `./delta-pill`, `./sparkline`,
 * `./device-frame`, `./markdown-inline`, `./link-preview-card`,
 * `./composer-command-menu`, `./section-anchor-bar`)
 * require zero `@radix-ui/*` and zero `@base-ui/react` packages. Heavy optional-peer
 * widgets remain isolated exclusively on their dedicated leaf subpaths (never
 * re-exported from the root barrel):
 * - `@abeta.dev/ui/command`, `@abeta.dev/ui/combobox`, `@abeta.dev/ui/async-select` (`cmdk`)
 * - `@abeta.dev/ui/drawer` (`vaul`)
 * - `@abeta.dev/ui/calendar`, `@abeta.dev/ui/date-range-picker` (`react-day-picker`)
 * - `@abeta.dev/ui/chart` (`recharts`)
 * - `@abeta.dev/ui/carousel` (`embla-carousel-react`)
 * - `@abeta.dev/ui/form` (`react-hook-form`)
 * - `@abeta.dev/ui/confetti` (`canvas-confetti`)
 * - `@abeta.dev/ui/data-sheet` (`@tanstack/react-table`)
 * - `@abeta.dev/ui/pdf` (`react-pdf` / `pdfjs-dist`) & `@abeta.dev/ui/pdf-canvas` (`pdfjs-dist`)
 */

// ─── Utilities & Lib Helpers (Facade over @abeta.dev/core) ───────────────────
export * from "@abeta.dev/core";
export { extractFirstSafeUrl } from "@abeta.dev/core";

// ─── Hooks (Facade over @abeta.dev/core/hooks + local toast hook) ────────────
export * from "@abeta.dev/core/hooks";
export * from "./hooks/use-toast";

// ─── Forms & Inputs ──────────────────────────────────────────────────────────
// Note: AsyncSelect, Combobox (`cmdk`) and Form (`react-hook-form`) are isolated to
// `@abeta.dev/ui/async-select`, `@abeta.dev/ui/combobox`, and `@abeta.dev/ui/form`.
export * from "./forms/async-combobox";
export * from "./forms/button";
export * from "./forms/button-group";
export * from "./forms/checkbox";
export * from "./forms/country-picker";
export * from "./forms/field";
export * from "./forms/file-upload";
export * from "./forms/filter-select";
export * from "./forms/input";
export * from "./forms/input-group";
export * from "./forms/input-otp";
export * from "./forms/label";
export * from "./forms/multi-select";
export * from "./forms/percentage-split-editor";
export * from "./forms/radio-group";
export * from "./forms/range-inputs";
export * from "./forms/search-field";
export * from "./forms/select";
export * from "./forms/skill-tag-cloud";
export * from "./forms/slider";
export * from "./forms/switch";
export * from "./forms/textarea";
export * from "./forms/toggle";
export * from "./forms/toggle-group";

// ─── Layout & Page Primitives ────────────────────────────────────────────────
export * from "./layout/aspect-ratio";
export * from "./layout/card";
export * from "./layout/detail-grid";
export * from "./layout/device-frame";
export * from "./layout/page-header";
export * from "./layout/resizable";
export * from "./layout/scroll-area";
export * from "./layout/separator";

// ─── Data Display & Enterprise Composites ───────────────────────────────────
// Note: Carousel (`embla-carousel-react`), Chart (`recharts`), and PdfViewer (`react-pdf`/`pdfjs-dist`)
// are isolated to `@abeta.dev/ui/carousel`, `@abeta.dev/ui/chart`, `@abeta.dev/ui/pdf`, and `@abeta.dev/ui/pdf-canvas`.
export * from "./data-display/ActiveFilterBadge";
export * from "./data-display/accordion";
export * from "./data-display/amount-summary-card";
export * from "./data-display/avatar";
export * from "./data-display/badge";
export * from "./data-display/bilingual-tooltip";
export * from "./data-display/collapsible";
export * from "./data-display/data-table";
export * from "./data-display/delta-pill";
export * from "./data-display/image-viewer";
export * from "./data-display/info-list";
export * from "./data-display/kpi-card";
export * from "./data-display/line-items-card";
export * from "./data-display/link-preview-card";
export * from "./data-display/markdown-inline";
export * from "./data-display/match-score-gauge";
export * from "./data-display/metric-ticker";
export * from "./data-display/payment-ledger";
export * from "./data-display/pipeline-kanban";
export * from "./data-display/proof-of-work-card";
export * from "./data-display/proof-of-work-certificate";
export * from "./data-display/quota-card";
export * from "./data-display/radar-sweep";
export * from "./data-display/rag-badge";
export * from "./data-display/salary-range-display";
export * from "./data-display/sparkline";
export * from "./data-display/status-badge";
export * from "./data-display/table";
export * from "./data-display/timeline";

// ─── Navigation ──────────────────────────────────────────────────────────────
export * from "./navigation/accessible-tab-bar";
export * from "./navigation/breadcrumb";
export * from "./navigation/menubar";
export * from "./navigation/mobile-bottom-nav";
export * from "./navigation/navigation-menu";
export * from "./navigation/onboarding-panel";
export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  DataTablePagination,
  type PaginationLinkProps,
  type PaginationPreviousProps,
  type PaginationNextProps,
  type StandalonePaginationProps,
} from "./navigation/pagination";
export * from "./navigation/persona-dropdown";
export * from "./navigation/section-anchor-bar";
export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "./navigation/sidebar";
export {
  SidebarProvider,
  useSidebar,
  type SidebarProviderProps,
} from "./navigation/sidebar-context";
export {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "./navigation/sidebar-menu";
export * from "./navigation/stepper";
export * from "./navigation/tabs";

// ─── Overlays & Drawers ──────────────────────────────────────────────────────
// Note: Command (`cmdk`) and Drawer (`vaul`) are isolated to `@abeta.dev/ui/command` and `@abeta.dev/ui/drawer`.
export * from "./overlays/alert-dialog";
export * from "./overlays/composer-command-menu";
export * from "./overlays/confirm-dialog";
export * from "./overlays/context-menu";
export * from "./overlays/create-entity-panel";
export * from "./overlays/diagnostic-quiz";
export * from "./overlays/dialog";
export * from "./overlays/dropdown-menu";
export * from "./overlays/hover-card";
export * from "./overlays/responsive-dialog";
export * from "./overlays/sheet";
export * from "./overlays/tooltip";

// ─── Feedback, Loading & Status ──────────────────────────────────────────────
// Note: Confetti helpers (`canvas-confetti`) are isolated to `@abeta.dev/ui/confetti`.
export * from "./feedback/alert";
export * from "./feedback/app-splash-screen";
export * from "./feedback/banner";
export * from "./feedback/checkpoint-runner";
export * from "./feedback/copy-button";
export * from "./feedback/empty";
export * from "./feedback/empty-state";
export * from "./feedback/error-boundary";
export * from "./feedback/error-state";
export * from "./feedback/expiry-alert-strip";
export * from "./feedback/impersonation-banner";
export * from "./feedback/install-pwa-banner";
export * from "./feedback/loading-state";
export * from "./feedback/network-status-banner";
export * from "./feedback/onboarding-notice";
export * from "./feedback/progress";
export * from "./feedback/progress-ring";
export * from "./feedback/reaction-bar";
export * from "./feedback/role-empty-state";
export * from "./feedback/skeleton";
export * from "./feedback/skeleton-list";
export {
  Toaster as SonnerToaster,
  Toaster as Sonner,
  type SonnerTheme,
  type ToasterProps as SonnerToasterProps,
} from "./feedback/sonner";
export * from "./feedback/spinner";
export * from "./feedback/toast";
export * from "./feedback/toaster";
export * from "./feedback/workspace-banner";

// ─── Core & Primitives ───────────────────────────────────────────────────────
// Note: Calendar & DatePickerWithRange (`react-day-picker`) are isolated to
// `@abeta.dev/ui/calendar` and `@abeta.dev/ui/date-range-picker`.
export * from "./core/item";
export * from "./core/kbd";
export * from "./core/language-toggle";
export * from "./core/popover";
export * from "./core/typography";

// @vitest-environment node
import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

interface JsdomInstance {
  window: Window & typeof globalThis & { close: () => void };
}
const requireNode = createRequire(import.meta.url);
const { JSDOM } = requireNode("jsdom") as {
  JSDOM: new (html: string, options?: { url?: string }) => JsdomInstance;
};

// Subpath Entry Imports for SSR Verification
import { cn as pureCn } from "../utils";
import { AnalyticsEngine as PureAnalyticsEngine, ConsoleAdapter as PureConsoleAdapter } from "../lib/analytics";
import { AnalyticsProvider as SsrAnalyticsProvider, TrackArea as SsrTrackArea } from "../lib/analytics/react";
import {
  calculateGSTSplit as pureCalculateGSTSplit,
  calculateGstTdsPaise as pureCalculateGstTdsPaise,
  validateGSTIN as pureValidateGSTIN,
  INDIA_STATES as pureIndiaStates,
  todayIST as pureTodayIST,
  formatPaiseInr as pureFormatPaiseInr,
} from "../india";
import { AmountSummaryCardIndia as SsrAmountSummaryCardIndia } from "../india/react";
import { useToast as ssrUseToast, toast as ssrToast } from "../hooks/use-toast";
import { PdfViewer as SsrPdfViewer, PdfCanvasViewer as SsrPdfCanvasViewer } from "../components/ui/data-display/pdf-viewer";

// Form Components
import { Button } from "../components/ui/forms/button";
import { ButtonGroup } from "../components/ui/forms/button-group";
import { Checkbox } from "../components/ui/forms/checkbox";
import { Input } from "../components/ui/forms/input";
import { InputGroup } from "../components/ui/forms/input-group";
import { InputOTP } from "../components/ui/forms/input-otp";
import { Label } from "../components/ui/forms/label";
import { SearchField } from "../components/ui/forms/search-field";
import { Slider } from "../components/ui/forms/slider";
import { Switch } from "../components/ui/forms/switch";
import { Textarea } from "../components/ui/forms/textarea";
import { Toggle } from "../components/ui/forms/toggle";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/forms/toggle-group";
import { Field, FieldLabel, FieldDescription } from "../components/ui/forms/field";

// Data Display
import { Avatar, AvatarImage, AvatarFallback, AvatarGroup } from "../components/ui/data-display/avatar";
import { Badge } from "../components/ui/data-display/badge";
import { StatusBadge } from "../components/ui/data-display/status-badge";
import { AmountSummaryCard } from "../components/ui/data-display/amount-summary-card";
import { AmountSummaryCardIndia } from "../india/react";
import { SalaryRangeDisplay } from "../components/ui/data-display/salary-range-display";
import { KPICard } from "../components/ui/data-display/kpi-card";
import { MatchScoreGauge } from "../components/ui/data-display/match-score-gauge";
import { RadarSweep } from "../components/ui/data-display/radar-sweep";
import { QuotaCard } from "../components/ui/data-display/quota-card";
import { Timeline } from "../components/ui/data-display/timeline";
import { DataTable } from "../components/ui/data-display/data-table";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "../components/ui/data-display/table";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../components/ui/data-display/accordion";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "../components/ui/data-display/collapsible";
import { ProofOfWorkCard } from "../components/ui/data-display/proof-of-work-card";
import { ProofOfWorkCertificate } from "../components/ui/data-display/proof-of-work-certificate";
import { PipelineKanban } from "../components/ui/data-display/pipeline-kanban";
import { MetricTicker } from "../components/ui/data-display/metric-ticker";

// Layout
import { AspectRatio } from "../components/ui/layout/aspect-ratio";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "../components/ui/layout/card";
import { PageHeader } from "../components/ui/layout/page-header";
import { Separator } from "../components/ui/layout/separator";
import { DetailGrid } from "../components/ui/layout/detail-grid";

// Navigation
import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from "../components/ui/navigation/breadcrumb";
import { Stepper } from "../components/ui/navigation/stepper";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/navigation/tabs";
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from "../components/ui/navigation/pagination";

// Feedback
import { Alert, AlertTitle, AlertDescription } from "../components/ui/feedback/alert";
import { Banner } from "../components/ui/feedback/banner";
import { CopyButton } from "../components/ui/feedback/copy-button";
import { EmptyState } from "../components/ui/feedback/empty-state";
import { ErrorBoundary } from "../components/ui/feedback/error-boundary";
import { LoadingState } from "../components/ui/feedback/loading-state";
import { Progress } from "../components/ui/feedback/progress";
import { ProgressRing } from "../components/ui/feedback/progress-ring";
import { Skeleton } from "../components/ui/feedback/skeleton";
import { Spinner } from "../components/ui/feedback/spinner";
import { CheckpointRunner } from "../components/ui/feedback/checkpoint-runner";
import { ReactionBar } from "../components/ui/feedback/reaction-bar";

// Scoped @abeta.dev/ui Primitives
import { Item, ItemContent, ItemTitle } from "../components/ui/core/item";
import { AccessibleTabBar } from "../../packages/ui/src/navigation/accessible-tab-bar";
import { AppSplashScreen } from "../../packages/ui/src/feedback/app-splash-screen";
import { ResponsiveDialog } from "../../packages/ui/src/overlays/responsive-dialog";
import { PanelErrorBoundary } from "../../packages/ui/src/feedback/error-boundary";
import { ErrorState } from "../../packages/ui/src/feedback/error-state";
import { NetworkRetryState, NetworkStatusBanner } from "../../packages/ui/src/feedback/network-status-banner";
import { RagBadge } from "../../packages/ui/src/data-display/rag-badge";
import { ExpiryAlertStrip } from "../../packages/ui/src/feedback/expiry-alert-strip";
import { FeatureFlagProvider } from "../../packages/auth/src/context/feature-flag-context";
import { FeatureDisabledGuard } from "../../packages/auth/src/components/feature-disabled-guard";
import { ImpersonationBanner } from "../../packages/auth/src/components/impersonation-banner";
import {
  useLocalStorage as coreUseLocalStorage,
  usePWAInstall as coreUsePWAInstall,
  usePlatform as coreUsePlatform,
  useOfflineQueue as coreUseOfflineQueue,
  useConnectionQuality as coreUseConnectionQuality,
  useTableKeyboardNav as coreUseTableKeyboardNav,
  useSignedUrlCache as coreUseSignedUrlCache,
  useLinkPreviewExtractor as coreUseLinkPreviewExtractor,
  useDwellReadObserver as coreUseDwellReadObserver,
  useReverseScrollAnchor as coreUseReverseScrollAnchor,
} from "../../packages/core/src/hooks/index";
import {
  findTriggerAtCaret as coreFindTriggerAtCaret,
  getCountryName as coreGetCountryName,
} from "../../packages/core/src/index";
import {
  GoogleAnalyticsAdapter as ScopedGoogleAnalyticsAdapter,
  FirebaseAnalyticsAdapter as ScopedFirebaseAnalyticsAdapter,
  loadGtagScript as scopedLoadGtagScript,
} from "../../packages/analytics/src/index";
import { parsePushPayload as swParsePushPayload } from "../../packages/push/src/sw/index";
import { Toaster as CoreSonnerToaster } from "../../packages/ui/src/feedback/sonner";
import { RangeInputs } from "../../packages/ui/src/forms/range-inputs";
import { RangeSlider } from "../../packages/ui/src/forms/range-slider";
import { DataSheet } from "../../packages/ui/src/data-sheet/index";
import { InfoTip } from "../../packages/ui/src/overlays/info-tip";
import { Chip, ChipGroup } from "../../packages/ui/src/forms/chip";
import { NativeSelect } from "../../packages/ui/src/forms/native-select";
import { CountdownUndoToast } from "../../packages/ui/src/feedback/countdown-undo-toast";
import { CountryPicker } from "../../packages/ui/src/forms/country-picker";
import { PercentageSplitEditor } from "../../packages/ui/src/forms/percentage-split-editor";
import { AsyncCombobox } from "../../packages/ui/src/forms/async-combobox";
import { DeltaPill } from "../../packages/ui/src/data-display/delta-pill";
import { Sparkline } from "../../packages/ui/src/data-display/sparkline";
import { DeviceFrame } from "../../packages/ui/src/layout/device-frame";
import { MarkdownInline } from "../../packages/ui/src/data-display/markdown-inline";
import { LinkPreviewCard } from "../../packages/ui/src/data-display/link-preview-card";
import { ComposerCommandMenu } from "../../packages/ui/src/overlays/composer-command-menu";
import { SectionAnchorBar } from "../../packages/ui/src/navigation/section-anchor-bar";
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogTitle } from "../../packages/ui/src/overlays/alert-dialog";
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from "../../packages/ui/src/overlays/context-menu";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../../packages/ui/src/overlays/dropdown-menu";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "../../packages/ui/src/overlays/hover-card";
import { Menubar, MenubarMenu, MenubarTrigger, MenubarContent, MenubarItem } from "../../packages/ui/src/navigation/menubar";
import { NavigationMenu, NavigationMenuList, NavigationMenuItem, NavigationMenuLink } from "../../packages/ui/src/navigation/navigation-menu";
import { ScrollArea, ScrollBar } from "../../packages/ui/src/layout/scroll-area";
import { SidebarProvider, Sidebar, SidebarContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton } from "../../packages/ui/src/navigation/sidebar";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "../../packages/ui/src/layout/resizable";
import { ConfirmDialog } from "../../packages/ui/src/overlays/confirm-dialog";
import { CreateEntityPanel } from "../../packages/ui/src/overlays/create-entity-panel";
import { DiagnosticQuiz as UiDiagnosticQuiz } from "../../packages/ui/src/overlays/diagnostic-quiz";
import { FilterSelect } from "../../packages/ui/src/forms/filter-select";
import { LanguageToggle } from "../../packages/ui/src/core/language-toggle";
import { PersonaDropdown } from "../../packages/ui/src/navigation/persona-dropdown";
import { RoleEmptyState } from "../../packages/ui/src/feedback/role-empty-state";

describe("SSR Smoke Test Suite - renderToString Zero Crash Check", () => {
  const components: Array<{ name: string; element: React.ReactElement }> = [
    { name: "Button", element: <Button>Click me</Button> },
    { name: "Button (asChild)", element: <Button asChild><a href="#action">Link Action</a></Button> },
    { name: "ButtonGroup", element: <ButtonGroup><Button>One</Button><Button>Two</Button></ButtonGroup> },
    { name: "Checkbox", element: <Checkbox aria-label="Check" /> },
    { name: "Input", element: <Input placeholder="Type..." aria-label="Input" /> },
    { name: "InputGroup", element: <InputGroup><Input placeholder="Group" /></InputGroup> },
    { name: "InputOTP", element: <InputOTP maxLength={6}><div /></InputOTP> },
    { name: "Label", element: <Label>Test Label</Label> },
    { name: "SearchField", element: <SearchField placeholder="Search..." aria-label="Search" /> },
    { name: "Slider", element: <Slider defaultValue={[30]} max={100} aria-label="Slider" /> },
    { name: "Switch", element: <Switch aria-label="Toggle" /> },
    { name: "Textarea", element: <Textarea placeholder="Text..." aria-label="Notes" /> },
    { name: "Toggle", element: <Toggle aria-label="Toggle">B</Toggle> },
    {
      name: "ToggleGroup",
      element: (
        <ToggleGroup type="single">
          <ToggleGroupItem value="1">1</ToggleGroupItem>
        </ToggleGroup>
      ),
    },
    {
      name: "Field",
      element: (
        <Field id="f1">
          <FieldLabel>Name</FieldLabel>
          <Input id="f1" />
          <FieldDescription>Your full legal name</FieldDescription>
        </Field>
      ),
    },
    {
      name: "Avatar",
      element: (
        <AvatarGroup max={2}>
          <Avatar>
            <AvatarImage src="https://example.com/avatar.png" alt="Jane Doe" />
            <AvatarFallback>JD</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback delayMs={250}>AB</AvatarFallback>
          </Avatar>
        </AvatarGroup>
      ),
    },
    { name: "Badge", element: <Badge>Active</Badge> },
    { name: "StatusBadge", element: <StatusBadge status="success" label="Healthy" /> },
    {
      name: "AmountSummaryCard",
      element: (
        <AmountSummaryCard
          baseAmount={10000}
          taxes={[{ label: "VAT", amount: 1500 }]}
          shippingCost={200}
        />
      ),
    },
    {
      name: "AmountSummaryCardIndia",
      element: (
        <AmountSummaryCardIndia
          baseAmount={150000}
          gstRate={18}
          isIntraState={true}
          transportCost={2500}
          tdsPercentage={2}
        />
      ),
    },
    {
      name: "SalaryRangeDisplay",
      element: <SalaryRangeDisplay min={80} max={120} unit="k" variant="badge" />,
    },
    { name: "KPICard", element: <KPICard title="MRR" value="$120k" change={12} /> },
    { name: "MatchScoreGauge", element: <MatchScoreGauge score={85} /> },
    {
      name: "RadarSweep",
      element: <RadarSweep blips={[{ id: "1", x: 50, y: 50, label: "Node A" }]} />,
    },
    { name: "QuotaCard", element: <QuotaCard title="Storage" used={70} total={100} unitLabel="GB" /> },
    {
      name: "Timeline",
      element: (
        <Timeline
          items={[{ title: "Created", timestamp: "Today" }]}
        />
      ),
    },
    {
      name: "DataTable",
      element: (
        <DataTable
          columns={[{ key: "id", header: "ID" }]}
          data={[{ id: "1" }]}
        />
      ),
    },
    {
      name: "Table",
      element: (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Col</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Val</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ),
    },
    {
      name: "Accordion",
      element: (
        <Accordion type="single">
          <AccordionItem value="1">
            <AccordionTrigger>Question</AccordionTrigger>
            <AccordionContent>Answer</AccordionContent>
          </AccordionItem>
        </Accordion>
      ),
    },
    {
      name: "Collapsible",
      element: (
        <Collapsible>
          <CollapsibleTrigger>Toggle</CollapsibleTrigger>
          <CollapsibleContent>Details</CollapsibleContent>
        </Collapsible>
      ),
    },
    {
      name: "ProofOfWorkCard",
      element: (
        <ProofOfWorkCard
          item={{ title: "Review Task", type: "github", verified: true }}
        />
      ),
    },
    {
      name: "ProofOfWorkCertificate",
      element: (
        <ProofOfWorkCertificate
          certificateId="CERT-TEST-1234"
          recipientName="Alex Developer"
          projectTitle="Distributed Systems"
          skills={["Rust", "WebAssembly"]}
        />
      ),
    },
    {
      name: "CheckpointRunner",
      element: (
        <CheckpointRunner
          checkpoints={[
            { id: "c1", title: "Setup Environment", command: "npm test", completed: true },
          ]}
        />
      ),
    },
    {
      name: "ReactionBar",
      element: (
        <ReactionBar
          initialClaps={12}
          shareTitle="Test Article"
          showReadingProgress={false}
        />
      ),
    },
    {
      name: "PipelineKanban",
      element: (
        <PipelineKanban
          columns={[
            { id: "c1", title: "Backlog", items: [{ id: "t1", title: "Task 1" }] },
          ]}
        />
      ),
    },
    { name: "MetricTicker", element: <MetricTicker items={[{ label: "Signups", value: 1234 }]} /> },
    {
      name: "AspectRatio",
      element: (
        <AspectRatio ratio={16 / 9}>
          <div>16:9 media</div>
        </AspectRatio>
      ),
    },
    {
      name: "Item (asChild)",
      element: (
        <Item asChild>
          <a href="#item">
            <ItemContent>
              <ItemTitle>Slotted Item</ItemTitle>
            </ItemContent>
          </a>
        </Item>
      ),
    },
    {
      name: "Card",
      element: (
        <Card>
          <CardHeader>
            <CardTitle>Title</CardTitle>
            <CardDescription>Desc</CardDescription>
          </CardHeader>
          <CardContent>Body</CardContent>
          <CardFooter>Footer</CardFooter>
        </Card>
      ),
    },
    {
      name: "Card (as=section)",
      element: (
        <Card as="section" aria-label="SSR Landmark Card">
          <CardContent>Semantic section body</CardContent>
        </Card>
      ),
    },
    {
      name: "Input (empty unitPrefix)",
      element: <Input unitPrefix="" aria-label="SSR bare input" />,
    },
    { name: "PageHeader", element: <PageHeader title="Dashboard" description="Overview" /> },
    { name: "Separator", element: <Separator /> },
    {
      name: "DetailGrid",
      element: (
        <DetailGrid>
          <div>Status: Live</div>
        </DetailGrid>
      ),
    },
    {
      name: "Breadcrumb",
      element: (
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/">Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbItem>
              <BreadcrumbPage>Current</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      ),
    },
    {
      name: "Stepper",
      element: <Stepper steps={[{ title: "One" }, { title: "Two" }]} activeStep={0} />,
    },
    {
      name: "Tabs",
      element: (
        <Tabs defaultValue="t1">
          <TabsList>
            <TabsTrigger value="t1">Tab 1</TabsTrigger>
          </TabsList>
          <TabsContent value="t1">Content 1</TabsContent>
        </Tabs>
      ),
    },
    {
      name: "Pagination",
      element: (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationLink href="#1" isActive>1</PaginationLink>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      ),
    },
    {
      name: "Alert",
      element: (
        <Alert>
          <AlertTitle>Notice</AlertTitle>
          <AlertDescription>System is operating normally</AlertDescription>
        </Alert>
      ),
    },
    { name: "Banner", element: <Banner title="Maintenance scheduled" /> },
    { name: "CopyButton", element: <CopyButton value="secret" defaultText="Copy" /> },
    { name: "EmptyState", element: <EmptyState title="No items" description="Create one" /> },
    {
      name: "ErrorBoundary",
      element: (
        <ErrorBoundary fallback={<div>Error</div>}>
          <div>Safe Content</div>
        </ErrorBoundary>
      ),
    },
    { name: "LoadingState", element: <LoadingState label="Loading..." /> },
    { name: "Progress", element: <Progress value={45} /> },
    { name: "ProgressRing", element: <ProgressRing percentage={75} /> },
    { name: "Skeleton", element: <Skeleton className="h-4 w-20" /> },
    { name: "Spinner", element: <Spinner /> },
    {
      name: "AccessibleTabBar",
      element: (
        <AccessibleTabBar
          tabs={[
            { value: "overview", label: "Overview", badge: 2 },
            { value: "settings", label: "Settings" },
          ]}
          value="overview"
          onValueChange={() => {}}
          ariaLabel="SSR Sections"
          idPrefix="ssr-tabs"
        />
      ),
    },
    {
      name: "ResponsiveDialog",
      element: (
        <ResponsiveDialog open={true} portal={false} onOpenChange={() => {}} title="SSR Dialog">
          <p>Dialog body</p>
        </ResponsiveDialog>
      ),
    },
    {
      name: "PanelErrorBoundary",
      element: (
        <PanelErrorBoundary panelName="SSR Widget">
          <div>Healthy Panel</div>
        </PanelErrorBoundary>
      ),
    },
    {
      name: "RagBadge",
      element: <RagBadge status="verified" label="Verified" />,
    },
    {
      name: "ExpiryAlertStrip",
      element: (
        <ExpiryAlertStrip
          title="SSR Renewals"
          now={new Date("2026-06-15T00:00:00Z")}
          items={[
            {
              id: "ssr-cert",
              label: "TLS Certificate",
              expiresAt: "2026-06-20T00:00:00Z",
            },
          ]}
        />
      ),
    },
    {
      name: "FeatureDisabledGuard",
      element: (
        <FeatureFlagProvider flags={{ ssr_flag: false }}>
          <FeatureDisabledGuard flagKey="ssr_flag">
            <div>Hidden Feature</div>
          </FeatureDisabledGuard>
        </FeatureFlagProvider>
      ),
    },
    {
      name: "ImpersonationBanner",
      element: (
        <ImpersonationBanner
          claim={{
            actorId: "ops_1",
            actorEmail: "ops@example.com",
            subjectId: "usr_42",
            mode: "read_only",
            reason: "SSR audit check",
            expiresAt: 1_800_000_000_000,
          }}
          nowMs={1_799_000_000_000}
        />
      ),
    },
    {
      name: "ImpersonationBanner (showActor=false)",
      element: (
        <ImpersonationBanner
          claim={{
            actorId: "ops_1",
            actorEmail: "ops@example.com",
            subjectId: "usr_42",
            mode: "read_only",
            expiresAt: 1_800_000_000_000,
          }}
          subjectLabel="SSR Tenant"
          showActor={false}
          nowMs={1_799_000_000_000}
        />
      ),
    },
    {
      name: "RangeInputs",
      element: (
        <RangeInputs
          legend="SSR Budget"
          min={1000}
          max={5000}
          scale={100}
          unitPrefix="$"
          onChange={() => {}}
        />
      ),
    },
    {
      name: "DataSheet",
      element: (
        <DataSheet
          columns={[
            { accessorKey: "name", header: "Name" },
            { accessorKey: "amount", header: "Amount" },
          ]}
          data={[{ name: "SSR Plan", amount: 42 }]}
          getRowTone={() => "accent"}
          caption="SSR Sheet"
        />
      ),
    },
    {
      name: "InfoTip",
      element: <InfoTip content="SSR info tooltip" ariaLabel="SSR info" />,
    },
    {
      name: "InfoTip (portal)",
      element: <InfoTip portal open content="SSR portaled tooltip" ariaLabel="SSR portal info" />,
    },
    {
      name: "PdfCanvasViewer (isLoadingEngine)",
      element: <SsrPdfCanvasViewer file="/ssr-invoice.pdf" isLoadingEngine />,
    },
    {
      name: "ChipGroup",
      element: (
        <ChipGroup legend="SSR Chips">
          <Chip selected onSelectedChange={() => {}}>Active</Chip>
          <Chip onRemove={() => {}} removeLabel="Remove tag">Removable</Chip>
        </ChipGroup>
      ),
    },
    {
      name: "ChipGroup (legendNode + srOnlyLegend)",
      element: (
        <ChipGroup
          srOnlyLegend="SSR Custom Chips"
          legendNode={<div className="mb-2 text-sm font-medium">Custom Heading</div>}
        >
          <Chip selected onSelectedChange={() => {}}>Alpha</Chip>
        </ChipGroup>
      ),
    },
    {
      name: "NativeSelect",
      element: (
        <NativeSelect
          label="SSR Currency"
          options={[{ value: "INR", label: "INR" }, { value: "USD", label: "USD" }]}
        />
      ),
    },
    {
      name: "CountdownUndoToast",
      element: (
        <CountdownUndoToast
          open={true}
          message="SSR Archived"
          durationMs={5000}
          labels={{ progressLabel: "   " }}
          onUndo={() => {}}
        />
      ),
    },
    {
      name: "CountryPicker",
      element: <CountryPicker label="SSR Country" defaultValue="IN" />,
    },
    {
      name: "PercentageSplitEditor",
      element: (
        <PercentageSplitEditor
          legend="SSR Split"
          options={[
            { value: "us", label: "United States" },
            { value: "in", label: "India" },
          ]}
          defaultRows={[{ key: "us", percentage: 60 }]}
          showNormalize
        />
      ),
    },
    {
      name: "RangeSlider",
      element: (
        <RangeSlider
          label="SSR Price Range"
          stops={[0, 1000, 5000, 10000, 50000, 100000]}
          value={[1000, 50000]}
          minGap={4000}
          summary={(low, high) => `Range: ${low}..${high}`}
          onChange={() => {}}
        />
      ),
    },
    {
      name: "AsyncCombobox",
      element: (
        <AsyncCombobox
          label="SSR Async Search"
          onSearch={async () => []}
        />
      ),
    },
    {
      name: "DeltaPill",
      element: <DeltaPill value={12.4} />,
    },
    {
      name: "Sparkline",
      element: <Sparkline data={[10, 15, 13, 22, 28]} showLastDot />,
    },
    {
      name: "AppSplashScreen",
      element: <AppSplashScreen title="SSR Workspace" message="Loading..." />,
    },
    {
      name: "ErrorState",
      element: <ErrorState title="SSR Error" description="Try again later" actionLabel="Retry" onAction={() => {}} />,
    },
    {
      name: "NetworkStatusBanner",
      element: <NetworkStatusBanner connectionQuality="slow" dismissible />,
    },
    {
      name: "NetworkRetryState",
      element: <NetworkRetryState pendingCount={2} onRetry={() => {}} />,
    },
    {
      name: "DeviceFrame",
      element: (
        <DeviceFrame title="SSR Mobile Preview">
          <div>Preview body</div>
        </DeviceFrame>
      ),
    },
    {
      name: "MarkdownInline",
      element: (
        <MarkdownInline content="**Bold** *italic* ~~old~~ `code` [link](https://example.com)" />
      ),
    },
    {
      name: "LinkPreviewCard",
      element: (
        <LinkPreviewCard
          url="https://example.com/guide"
          title="SSR Link Preview"
          description="Accessible unfurl card"
        />
      ),
    },
    {
      name: "ComposerCommandMenu",
      element: (
        <ComposerCommandMenu
          items={[{ id: "cmd", label: "Insert summary", shortcut: "/summary" }]}
          onSelect={() => {}}
        />
      ),
    },
    {
      name: "SectionAnchorBar",
      element: (
        <SectionAnchorBar
          items={[
            { id: "overview", label: "Overview" },
            { id: "metrics", label: "Metrics", badge: 2 },
          ]}
          activeId="overview"
          onSelect={() => {}}
          scrollSpy
        />
      ),
    },
    {
      name: "AlertDialog (leaf)",
      element: (
        <AlertDialog>
          <AlertDialogTrigger>Delete</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Confirm</AlertDialogTitle>
          </AlertDialogContent>
        </AlertDialog>
      ),
    },
    {
      name: "ContextMenu (leaf)",
      element: (
        <ContextMenu>
          <ContextMenuTrigger>Right Click Target</ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Inspect</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ),
    },
    {
      name: "DropdownMenu (leaf)",
      element: (
        <DropdownMenu>
          <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Edit</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
    {
      name: "HoverCard (leaf)",
      element: (
        <HoverCard>
          <HoverCardTrigger>@abeta</HoverCardTrigger>
          <HoverCardContent>Profile</HoverCardContent>
        </HoverCard>
      ),
    },
    {
      name: "Menubar (leaf)",
      element: (
        <Menubar>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem>New</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      ),
    },
    {
      name: "NavigationMenu (leaf)",
      element: (
        <NavigationMenu>
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuLink href="#docs">Docs</NavigationMenuLink>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>
      ),
    },
    {
      name: "ScrollArea (leaf)",
      element: (
        <ScrollArea className="h-24">
          <div>Scrollable SSR content</div>
          <ScrollBar />
        </ScrollArea>
      ),
    },
    {
      name: "Sidebar (leaf)",
      element: (
        <SidebarProvider defaultOpen>
          <Sidebar>
            <SidebarContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton>Overview</SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarContent>
          </Sidebar>
        </SidebarProvider>
      ),
    },
    {
      name: "ResizablePanelGroup (leaf)",
      element: (
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel defaultSize={50}>Left</ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={50}>Right</ResizablePanel>
        </ResizablePanelGroup>
      ),
    },
    {
      name: "FilterSelect (leaf)",
      element: (
        <FilterSelect
          options={[{ value: "active", label: "Active" }]}
          value="active"
          onChange={() => {}}
        />
      ),
    },
    {
      name: "LanguageToggle (leaf)",
      element: <LanguageToggle language="en" setLanguage={() => {}} />,
    },
    {
      name: "PersonaDropdown (leaf)",
      element: (
        <PersonaDropdown
          personas={[{ id: "admin", title: "Admin" }]}
          activePersonaId="admin"
          onSelectPersona={() => {}}
        />
      ),
    },
    {
      name: "RoleEmptyState (leaf)",
      element: <RoleEmptyState title="No entries" subtitle="Create an entry" />,
    },
  ];

  for (const { name, element } of components) {
    it(`renders ${name} to string without throwing or crashing`, () => {
      expect(() => {
        const html = renderToString(element);
        expect(html).toBeDefined();
        expect(html.length).toBeGreaterThan(0);
      }).not.toThrow();
    });
  }

  it("renders portal-backed Base UI composite leaves (ConfirmDialog, CreateEntityPanel, DiagnosticQuiz) in SSR without crashing", () => {
    const portalLeaves = [
      <ConfirmDialog key="cd" open={false} onOpenChange={() => {}} title="Delete?" onConfirm={() => {}} />,
      <CreateEntityPanel key="cep" open={false} onOpenChange={() => {}} title="Create">Body</CreateEntityPanel>,
      <UiDiagnosticQuiz key="dq" open={false} onOpenChange={() => {}} questions={[]} onComplete={() => {}} />,
    ];
    for (const el of portalLeaves) {
      expect(() => {
        const html = renderToString(el);
        expect(typeof html).toBe("string");
      }).not.toThrow();
    }
  });
});

describe("SSR Subpath Purity & Execution Suite - All 8 package.json Exports", () => {
  const DIST_DIR = path.resolve(__dirname, "../../dist");

  function assertDirective(filePath: string, expected: "client" | "pure") {
    const fullPath = path.join(DIST_DIR, filePath);
    expect(fs.existsSync(fullPath), `Artifact must exist: ${filePath}`).toBe(true);
    const content = fs.readFileSync(fullPath, "utf-8");
    const firstLine = content.split("\n")[0]?.trim() || "";

    if (expected === "client") {
      expect(
        firstLine.startsWith("'use client';") || firstLine.startsWith('"use client";'),
        `${filePath} must have 'use client' as line 1 (got: ${firstLine})`
      ).toBe(true);
    } else {
      expect(
        content.includes("'use client'") || content.includes('"use client"'),
        `${filePath} must NOT contain 'use client' directive`
      ).toBe(false);
    }
  }

  // 1. Export "." (Root entry)
  it("subpath '.' has 'use client' banner and renders in SSR without throwing", () => {
    assertDirective("index.js", "client");
    expect(() => {
      const html = renderToString(
        <div>
          <Button>Root Button</Button>
          <Badge>Root Badge</Badge>
        </div>
      );
      expect(html).toContain("Root Button");
      expect(html).toContain("Root Badge");
    }).not.toThrow();
  });

  // 2. Export "./utils"
  it("subpath './utils' has NO 'use client' and executes server-side without throwing", () => {
    assertDirective("utils.js", "pure");
    expect(typeof pureCn).toBe("function");
    expect(pureCn("px-4", "py-2")).toBe("px-4 py-2");
  });

  // 3. Export "./analytics"
  it("subpath './analytics' has NO 'use client', zero React hooks/DOM, and executes server-side without throwing", () => {
    assertDirective("analytics/index.js", "pure");
    const analyticsContent = fs.readFileSync(path.join(DIST_DIR, "analytics/index.js"), "utf-8");
    expect(analyticsContent).not.toMatch(/\buseState\b/);
    expect(analyticsContent).not.toMatch(/\buseEffect\b/);
    expect(analyticsContent).not.toMatch(/\bcreateContext\b/);

    expect(PureAnalyticsEngine).toBeDefined();

    const engine = new PureAnalyticsEngine({
      appId: "ssr-test-app",
      adapters: [new PureConsoleAdapter()],
      autoTrackDom: false,
      autoTrackPages: false,
    });

    expect(engine).toBeDefined();
    expect(typeof engine.track).toBe("function");
    expect(typeof engine.destroy).toBe("function");
  });

  // 4. Export "./analytics/react"
  it("subpath './analytics/react' has 'use client' banner and renders in SSR without throwing", () => {
    assertDirective("analytics/react/index.js", "client");
    expect(() => {
      const html = renderToString(
        <SsrAnalyticsProvider config={{ appId: "ssr-app", autoTrackDom: false, autoTrackPages: false }}>
          <SsrTrackArea journey="ssr-test-area">
            <div>SSR Tracked Content</div>
          </SsrTrackArea>
        </SsrAnalyticsProvider>
      );
      expect(html).toContain("SSR Tracked Content");
    }).not.toThrow();
  });

  // 5. Export "./india"
  it("subpath './india' has NO 'use client' and executes pure domain calculations server-side without throwing", () => {
    assertDirective("india/index.js", "pure");
    expect(pureValidateGSTIN("29AADCA1234D1Z7")).toBeUndefined();
    expect(pureValidateGSTIN("29AADCA1234D1Z5")).toBeDefined();
    expect(pureValidateGSTIN("invalid")).toBeDefined();
    const split = pureCalculateGSTSplit(1000, 18, true);
    expect(split.cgstAmount).toBe(90);
    expect(split.sgstAmount).toBe(90);
    expect(split.totalPayable).toBe(1180);
    const paiseTax = pureCalculateGstTdsPaise({
      amountPaise: 10_000_000,
      gstRatePercent: 18,
      isIntraState: true,
      tdsSection: "194J",
    });
    expect(paiseTax.cashTdsPaise).toBe(1_000_000);
    expect(paiseTax.netCashPayablePaise).toBe(10_800_000);
    expect(pureIndiaStates.length).toBeGreaterThan(20);
    expect(pureTodayIST("2026-03-31T18:30:00.000Z")).toBe("2026-04-01");
    expect(pureFormatPaiseInr(123_456_789)).toBe("₹12,34,567.89");
  });

  // 6. Export "./india/react"
  it("subpath './india/react' has 'use client' banner and renders in SSR without throwing", () => {
    assertDirective("india/react/index.js", "client");
    expect(() => {
      const html = renderToString(
        <SsrAmountSummaryCardIndia
          baseAmount={1000}
          gstRate={18}
          isIntraState={true}
        />
      );
      expect(html).toBeDefined();
      expect(html.length).toBeGreaterThan(0);
    }).not.toThrow();
  });

  // 7. Export "./hooks/use-toast"
  it("subpath './hooks/use-toast' has 'use client' banner and executes in SSR without throwing", () => {
    assertDirective("hooks/use-toast.js", "client");
    expect(typeof ssrToast).toBe("function");

    function ToastConsumer() {
      const { toasts } = ssrUseToast();
      return <div data-testid="toasts-len">{toasts.length}</div>;
    }

    expect(() => {
      const html = renderToString(<ToastConsumer />);
      expect(html).toContain("toasts-len");
    }).not.toThrow();
  });

  // 8. Export "./pdf"
  it("subpath './pdf' has 'use client' banner and renders in SSR without throwing", () => {
    assertDirective("pdf.js", "client");
    expect(() => {
      const html = renderToString(<SsrPdfViewer file="sample.pdf" />);
      expect(html).toBeDefined();
      expect(html.length).toBeGreaterThan(0);
    }).not.toThrow();
  });
});

describe("React 19 hydrateRoot Zero-Mismatch Verification (SSR -> Client Hydration)", () => {
  function HydrationHarness() {
    const [stored] = coreUseLocalStorage("ssr-hydration-key", "server-default");
    const pwa = coreUsePWAInstall();
    const platform = coreUsePlatform();
    const offline = coreUseOfflineQueue({
      dbName: "ssr_hydrate_db",
      storeName: "ssr_hydrate_store",
    });
    const connection = coreUseConnectionQuality();
    const tableNav = coreUseTableKeyboardNav({ rowCount: 3 });
    const unengagedTableNav = coreUseTableKeyboardNav({ rowCount: 3, initialIndex: -1 });
    const signedUrls = coreUseSignedUrlCache({
      resolveBatch: async () => ({}),
      ids: [],
      enabled: true,
    });
    const linkPreview = coreUseLinkPreviewExtractor({
      text: "Docs at https://abeta.dev/docs",
      fetchPreview: async () => null,
      enabled: true,
    });
    const dwellRead = coreUseDwellReadObserver({
      onRead: () => {},
      enabled: true,
    });
    const scrollAnchor = coreUseReverseScrollAnchor<HTMLDivElement>();

    return (
      <div
        ref={scrollAnchor.containerRef}
        data-testid="hydration-root"
        data-stored={stored}
        data-platform={platform.platformName}
        data-mobile={String(platform.isMobile)}
        data-ios={String(pwa.isIOS)}
        data-installed={String(pwa.isInstalled)}
        data-online={String(offline.isOnline)}
        data-conn-quality={connection.quality}
        data-nav-index={String(tableNav.activeIndex)}
        data-unengaged-nav-index={String(unengagedTableNav.activeIndex)}
        data-signed-size={String(signedUrls.entries.size)}
        data-preview-url={linkPreview.url ?? ""}
        data-near-bottom={String(scrollAnchor.isNearBottom)}
      >
        <span ref={dwellRead.getRef("ssr-msg")}>{stored}</span>
        <span>{platform.platformName}</span>
        <span>{offline.isOnline ? "online" : "offline"}</span>
        <span>{connection.quality}</span>
        <CoreSonnerToaster />
        <CountdownUndoToast
          open={true}
          message="Hydration deadline test"
          durationMs={5000}
          expiresAtMs={1_900_000_000_000}
          tickIntervalMs={60_000}
          onUndo={() => {}}
        />
        <RangeSlider
          label="Hydration range"
          stops={[0, 1000, 5000, 10000]}
          value={[1000, 5000]}
          onChange={() => {}}
        />
        <InfoTip portal open content="Hydrated portal tip" ariaLabel="Hydrated portal info" />
        <Card as="section" aria-label="Hydrated card">
          <Input unitPrefix="" aria-label="Hydrated bare input" />
        </Card>
        <DataSheet
          columns={[{ accessorKey: "name", header: "Name" }]}
          data={[{ name: "Row 1" }]}
          enableCopy={false}
          enableDensityToggle={false}
        />
        <SsrPdfCanvasViewer file="/hydrated.pdf" isLoadingEngine />
        <ImpersonationBanner
          claim={{
            actorId: "ops_1",
            subjectId: "usr_42",
            mode: "read_only",
            expiresAt: 1_800_000_000_000,
          }}
          placement="bottom"
          className="bg-danger text-white rounded-full"
          nowMs={1_799_000_000_000}
        />
        <SidebarProvider defaultOpen={true} cookieName="ssr_hydration_sidebar">
          <Sidebar>
            <SidebarContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton>Hydrated Sidebar Item</SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarContent>
          </Sidebar>
        </SidebarProvider>
      </div>
    );
  }

  it("hydrates useLocalStorage, usePWAInstall, usePlatform, useOfflineQueue, SonnerToaster, and SidebarProvider (with pre-populated cookie) with zero React 19 hydration mismatches", async () => {
    // 1. Render on true Node server (typeof window === 'undefined')
    expect(typeof window).toBe("undefined");
    const ssrHtml = renderToString(<HydrationHarness />);
    expect(ssrHtml).toContain('data-stored="server-default"');
    expect(ssrHtml).toContain('data-platform="desktop"');
    expect(ssrHtml).toContain('data-online="true"');
    expect(ssrHtml).toContain('data-conn-quality="good"');
    expect(ssrHtml).toContain('data-nav-index="0"');
    expect(ssrHtml).toContain('data-unengaged-nav-index="-1"');
    expect(ssrHtml).toContain('data-state="expanded"');

    // 2. Construct JSDOM client with maximally divergent browser state (incl. pre-populated sidebar cookie=false!)
    const dom = new JSDOM(`<!doctype html><html><body class="dark"><div id="app">${ssrHtml}</div></body></html>`, {
      url: "https://app.example.com/",
    });
    dom.window.document.documentElement.classList.add("dark");
    dom.window.document.cookie = "ssr_hydration_sidebar=false; path=/";
    dom.window.localStorage.setItem("ssr-hydration-key", JSON.stringify("client-persisted"));
    Object.defineProperty(dom.window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(dom.window, "matchMedia", {
      value: (query: string) => ({
        matches: query.includes("standalone"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
      configurable: true,
    });
    Object.defineProperty(dom.window.navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      configurable: true,
    });
    Object.defineProperty(dom.window.navigator, "platform", {
      value: "iPhone",
      configurable: true,
    });
    Object.defineProperty(dom.window.navigator, "maxTouchPoints", {
      value: 5,
      configurable: true,
    });
    Object.defineProperty(dom.window.navigator, "onLine", {
      value: false,
      configurable: true,
    });

    const savedGlobals: Record<string, PropertyDescriptor | undefined> = {};
    const keys = [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "Element",
      "Node",
      "Event",
      "StorageEvent",
      "MutationObserver",
      "localStorage",
      "IS_REACT_ACT_ENVIRONMENT",
    ] as const;

    for (const k of keys) {
      savedGlobals[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    }

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverableErrors: unknown[] = [];

    try {
      Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true, writable: true });
      Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true, writable: true });
      Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
      Object.defineProperty(globalThis, "HTMLElement", { value: dom.window.HTMLElement, configurable: true, writable: true });
      Object.defineProperty(globalThis, "Element", { value: dom.window.Element, configurable: true, writable: true });
      Object.defineProperty(globalThis, "Node", { value: dom.window.Node, configurable: true, writable: true });
      Object.defineProperty(globalThis, "Event", { value: dom.window.Event, configurable: true, writable: true });
      Object.defineProperty(globalThis, "StorageEvent", { value: dom.window.StorageEvent, configurable: true, writable: true });
      Object.defineProperty(globalThis, "MutationObserver", { value: dom.window.MutationObserver, configurable: true, writable: true });
      Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true, writable: true });
      Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true, writable: true });

      const container = dom.window.document.getElementById("app")!;
      let root: ReturnType<typeof hydrateRoot> | null = null;

      await React.act(async () => {
        root = hydrateRoot(container, <HydrationHarness />, {
          onRecoverableError: (err) => {
            recoverableErrors.push(err);
          },
        });
      });

      // Zero React 19 hydration mismatches!
      expect(recoverableErrors).toEqual([]);
      expect(consoleErrorSpy).not.toHaveBeenCalled();

      // Post-hydration effects synced divergent client state cleanly!
      const el = container.querySelector('[data-testid="hydration-root"]')!;
      expect(el.getAttribute("data-stored")).toBe("client-persisted");
      expect(el.getAttribute("data-platform")).toBe("ios");
      expect(el.getAttribute("data-mobile")).toBe("true");
      expect(el.getAttribute("data-ios")).toBe("true");
      expect(el.getAttribute("data-installed")).toBe("true");
      expect(el.getAttribute("data-online")).toBe("false");
      expect(el.getAttribute("data-conn-quality")).toBe("offline");
      expect(el.getAttribute("data-nav-index")).toBe("0");
      expect(el.getAttribute("data-unengaged-nav-index")).toBe("-1");
      expect(container.querySelector('[data-slot="sidebar"]')?.getAttribute("data-state")).toBe("collapsed");

      await React.act(async () => {
        root?.unmount();
      });
    } finally {
      consoleErrorSpy.mockRestore();
      for (const k of keys) {
        const desc = savedGlobals[k];
        if (desc) {
          Object.defineProperty(globalThis, k, desc);
        } else {
          Reflect.deleteProperty(globalThis, k);
        }
      }
      dom.window.close();
    }
  });

  it("verifies universal Node SSR safety for GA4/Firebase analytics adapters, FCM SW payload parser, Unicode triggers, and Kosovo country fallback", async () => {
    expect(await scopedLoadGtagScript("G-SSRSMOKE1")).toBe(false);
    const ga = new ScopedGoogleAnalyticsAdapter({ measurementId: "G-SSRSMOKE1" });
    expect(() => ga.setConsent(true)).not.toThrow();
    expect(() => ga.identify("u-ssr", { role: "guest" })).not.toThrow();
    expect(() => ga.reset()).not.toThrow();

    const fb = new ScopedFirebaseAnalyticsAdapter({
      analytics: {},
      analyticsSdk: { logEvent: () => {}, setAnalyticsCollectionEnabled: () => {} },
    });
    expect(() => fb.setConsent(true)).not.toThrow();

    const fcmPayload = swParsePushPayload({
      data: {
        json: () => ({
          notification: { title: "SSR Push", body: "Hello", icon: "/icons/192.png" },
          data: { clickPath: "/deals/1", badgeCount: "2" },
        }),
        text: () => "",
      },
      waitUntil: () => undefined,
    });
    expect(fcmPayload).toMatchObject({
      title: "SSR Push",
      body: "Hello",
      iconUrl: "/icons/192.png",
      clickPath: "/deals/1",
      badgeCount: 2,
    });

    expect(coreFindTriggerAtCaret("Hi\u00A0/deal", 8)).toEqual({
      trigger: "/",
      query: "deal",
      start: 3,
      end: 8,
    });
    expect(coreGetCountryName("XK", "   ", { includeKosovo: true })).toBe("Kosovo");
  });
});



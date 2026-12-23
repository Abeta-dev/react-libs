# Abeta React Component Wiki

> **Visual cookbook for the `@abeta.dev/*` ecosystem (`v0.38.0`)** — copy-paste patterns for every component.
> - **Recommended modular packages:** `@abeta.dev/core` (zero-Radix, zero-Lucide pure RSC `./utils` incl. BigInt `numericInput`, multi-currency money, IANA timezone, TSV/clipboard/host-allowlist, debounce factories, SPA chunk recovery, version cache evictor, in-app WebView/Android intent breakout & external-link handoff helpers, date normalizer & HTTP clock-skew tracker + SSR-hydration-safe `./hooks` incl. `initPwaInstallCapture`, ref-counted `useFocusTrap`, `useDebouncedCallback`, `lazyWithRetry`, `useConnectionQuality`, `useTableKeyboardNav`), `@abeta.dev/ui` (zero-Radix design system with zero heavy optional peers in root `.`, single optional `@base-ui/react` peer for floating overlays/menus/select/scroll-area/slider, 59 zero-dependency leaf subpaths, and 74 standalone UI micro-bundles emitted into per-leaf `dist/leaves/<leaf>/` directories incl. native zero-dependency `./accordion`, `./aspect-ratio`, `./avatar`, `./breadcrumb`, `./button`, `./button-group`, `./checkbox`, `./collapsible`, `./copy-button`, `./field`, `./input-group`, `./item`, `./progress`, `./radio-group`, `./separator`, `./switch`, `./tabs`, `./toast`, `./toggle`, `./toggle-group`, `./app-splash-screen`, `./empty-state`, `./error-boundary`, `./error-state`, `./install-pwa-banner`, `./network-status-banner`, `./range-slider`, `./country-picker`, `./percentage-split-editor`, `./async-combobox`, `./delta-pill`, `./sparkline`, `./device-frame`, `./markdown-inline`, `./link-preview-card`, `./composer-command-menu`, `./section-anchor-bar`, `./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`, `./mobile-bottom-nav`, `./skeleton`, `./label`, `./textarea`, `./range-inputs` & flagship `./data-sheet` + collision-free `./tokens-base.css` + CSP-safe sandboxed `./pdf` & `./pdf-canvas`), `@abeta.dev/india` / `@abeta.dev/india/react` / `@abeta.dev/india/upi-qr` (India statutory with ISO/IEC 7064 Mod-36 GSTIN checksum, exact BigInt integer-paise `calculateGstTdsPaise` & golden-vector parity `statutory-vectors` FY 2025-26/FY 2026-27 GST/TDS/ITA 2025 `393(1)` codes, IST dates, zero-`qrcode` `./react`, & isolated `./upi-qr` leaf), `@abeta.dev/talent` (credentials, quizzes & pipelines), `@abeta.dev/auth` (headless auth, JWT helpers, RBAC evaluator, feature flags, RFC 8693 impersonation & unified `ImpersonationBanner` + auth UI), `@abeta.dev/analytics` (behavioral engine, hardened runtime error watchdog & React bindings), `@abeta.dev/push` (zero-dep W3C Web Push VAPID, isolated `./fcm`, `./sw`, and `./react` i18n-ready & focus-trapped SSE Notification Inbox UI), and `@abeta.dev/mcp` (offline-first AI MCP server & SDK). Legacy `@abeta.dev/react-libs` remains 100% backward-compatible.
> - **Live Storybook 10:** [abeta-dev.github.io/react-libs](https://abeta-dev.github.io/react-libs/) (local dev: `http://localhost:6006`) · **AI Index:** [llms.txt](https://abeta-dev.github.io/react-libs/llms.txt) · [llms-full.txt](https://abeta-dev.github.io/react-libs/llms-full.txt)

### Quick Domain Index

| Domain | Components |
|---|---|
| **Forms** | Button, Input, RangeInputs, Chip, ChipGroup, NativeSelect, Textarea, Select, FilterSelect, Checkbox, RadioGroup, Switch, Toggle, ToggleGroup, Slider, Form, Label, InputGroup, ButtonGroup |
| **Data Display** | Badge, StatusBadge, RagBadge, ActiveFilterBadge, Avatar, Card, DataTable, DataSheet, Table, Chart, Accordion, Collapsible, Carousel, HoverCard |
| **Layout** | PageHeader, Separator, ScrollArea, AspectRatio, ResizablePanelGroup |
| **Overlays** | Dialog, ResponsiveDialog, AlertDialog, ConfirmDialog, Sheet, Popover, Tooltip, InfoTip, HoverCard, DropdownMenu, ContextMenu, Command, Drawer |
| **Navigation** | Sidebar, NavigationMenu, Breadcrumb, Tabs, AccessibleTabBar, Menubar, Pagination |
| **Feedback** | Toast/Toaster, CountdownUndoToast, Sonner, Skeleton, Progress, Spinner, Alert, EmptyState, RoleEmptyState, ErrorBoundary, PanelErrorBoundary, ExpiryAlertStrip, NetworkStatusBanner, NetworkRetryState |

### Standalone Subpaths (Zero-Peer Tree-Shaking)

| Modular Subpath (`@abeta.dev/ui`) | Legacy Omnibus Subpath | Key Component | Isolated Peer |
|---|---|---|---|
| `@abeta.dev/ui/chart` | `@abeta.dev/react-libs/charts` | `ChartContainer`, `ChartTooltip` | `recharts` |
| `@abeta.dev/ui/command` | `@abeta.dev/react-libs/command` | `Command`, `CommandInput` | `cmdk` |
| `@abeta.dev/ui/drawer` | `@abeta.dev/react-libs/drawer` | `Drawer`, `DrawerContent` | `vaul` |
| `@abeta.dev/ui/carousel` | `@abeta.dev/react-libs/carousel` | `Carousel`, `CarouselContent` | `embla-carousel-react` |
| `@abeta.dev/ui/calendar` | `@abeta.dev/react-libs/calendar` | `Calendar` | `react-day-picker` |
| `@abeta.dev/ui/date-range-picker` | `@abeta.dev/react-libs/date-picker` | `DateRangePicker` | `react-day-picker`, `date-fns` |
| `@abeta.dev/ui/form` | `@abeta.dev/react-libs/form` | `Form`, `FormField` | `react-hook-form` |
| `@abeta.dev/ui/data-table` | `@abeta.dev/react-libs/data-table` | `DataTable` | None (zero optional peers) |
| `@abeta.dev/ui/data-sheet` | — | `DataSheet`, `createSheetColumns`, `migrateLegacyPrefs`, `SheetGrid`, `EditableTextCell`, `EditableMoneyCell` | `@tanstack/react-table` |
| `@abeta.dev/ui/range-inputs` | — | `RangeInputs` | None (zero optional peers) |
| `@abeta.dev/ui/info-tip` | — | `InfoTip` | None (zero optional peers) |
| `@abeta.dev/ui/chip` | — | `Chip`, `ChipGroup` | None (zero optional peers) |
| `@abeta.dev/ui/native-select` | — | `NativeSelect` | None (zero optional peers) |
| `@abeta.dev/ui/countdown-undo-toast` | — | `CountdownUndoToast` | None (zero optional peers) |
| `@abeta.dev/ui/pdf` | `@abeta.dev/react-libs/pdf` | `PdfViewer` | `react-pdf` (`pdfjs-dist`) |
| `@abeta.dev/ui/pdf-canvas` | — | `PdfCanvasViewer` | None statically (zero Radix; runtime-injected `pdfjs-dist >=4.0.0` via `pdfjsLib` or custom `rendererAdapter`) |

> Full API docs → [README.md](./README.md)

---

## Button

```tsx
import { Button } from "@abeta.dev/react-libs"
```

### Variants

| Variant | Code | Use Case |
|---|---|---|
| Default (Green) | `<Button>Save</Button>` | Primary action |
| Outline | `<Button variant="outline">Cancel</Button>` | Secondary action |
| Destructive | `<Button variant="destructive">Delete</Button>` | Irreversible actions |
| Ghost | `<Button variant="ghost">More</Button>` | Subtle / icon buttons |
| Secondary | `<Button variant="secondary">Filter</Button>` | Supporting actions |
| Link | `<Button variant="link">View details</Button>` | Inline text links |

### Sizes

```tsx
<Button size="sm">Small</Button>
<Button size="default">Default</Button>
<Button size="lg">Large</Button>
<Button size="icon"><Trash2 /></Button>   {/* Square icon button */}
```

### Loading State

```tsx
// Spinner auto-shows, button auto-disables
<Button isLoading={isSubmitting} loadingText="Saving...">Save Changes</Button>
<Button variant="destructive" isLoading={isDeleting}>Delete</Button>
<Button variant="outline" isLoading={isFetching} size="sm">Refresh</Button>
```

---

## StatusBadge

```tsx
import { StatusBadge } from "@abeta.dev/react-libs"
```

Covers every status across business workflows. Always consistent colour — do not build custom status indicators.

```tsx
// Order / Request lifecycle
<StatusBadge status="pending" />             // 🟡 Amber
<StatusBadge status="confirmed" />           // 🔵 Blue
<StatusBadge status="in_progress" />         // 🔵 Blue
<StatusBadge status="dispatched" />          // 🟣 Indigo
<StatusBadge status="delivered" />           // 🟢 Green
<StatusBadge status="partially_delivered" /> // 🟡 Amber
<StatusBadge status="cancelled" />           // 🔴 Red
<StatusBadge status="returned" />            // 🟠 Orange

// Payment / Billing
<StatusBadge status="paid" />               // 🟢 Green
<StatusBadge status="unpaid" />             // 🔴 Red
<StatusBadge status="partially_paid" />     // 🟡 Amber
<StatusBadge status="overdue_payment" />    // 🔴 Dark Red

// Proposals / Contracts
<StatusBadge status="open" />              // 🔵 Blue
<StatusBadge status="awarded" />           // 🟢 Green
<StatusBadge status="closed" />            // ⚫ Slate
<StatusBadge status="expired" />           // ⚫ Slate

// Dispute / Compliance
<StatusBadge status="under_review" />      // 🟣 Purple
<StatusBadge status="escalated" />         // 🔴 Red
<StatusBadge status="resolved" />          // 🟢 Green

// Documents
<StatusBadge status="verified" />          // 🟢 Green
<StatusBadge status="expired_doc" />       // 🔴 Red
<StatusBadge status="uploaded" />          // 🔵 Blue

// Modifier props
<StatusBadge status="active" size="sm" />               // Compact variant
<StatusBadge status="active" showDot={false} />         // No dot icon
<StatusBadge status="pending" label="Awaiting Review" /> // Custom label override
```

---

## PageHeader

```tsx
import { PageHeader, PageHeaderSkeleton } from "@abeta.dev/react-libs"
```

**Use on every page** for consistent spacing, breadcrumbs, and action placement.

```tsx
// Minimal — just a title
<PageHeader title="Invoices" />

// Full featured
<PageHeader
  title="Orders"
  description="Track all active and completed requests across accounts"
  badge={<StatusBadge status="active" size="sm" />}
  breadcrumbs={
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem><BreadcrumbLink href="/">Home</BreadcrumbLink></BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem><BreadcrumbPage>Orders</BreadcrumbPage></BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  }
  actions={
    <>
      <Button variant="outline" size="sm"><Download /> Export</Button>
      <Button><Plus /> New Order</Button>
    </>
  }
/>

// Loading state
{isLoading ? <PageHeaderSkeleton /> : <PageHeader title="Orders" ... />}
```

**Responsive:** title truncates on mobile, actions wrap below title on small screens.

---

## DataTable

```tsx
import { DataTable } from "@abeta.dev/react-libs"
```

Generic sortable table with skeleton loading, empty state, and pagination.

```tsx
const columns = [
  {
    key: "invoiceNumber",
    header: "Invoice #",
    sortable: true,
  },
  {
    key: "organization",
    header: "Organization",
    cell: (row) => (
      <div className="flex items-center gap-2">
        <Avatar className="h-6 w-6"><AvatarFallback>{row.organization.name[0]}</AvatarFallback></Avatar>
        <span>{row.organization.name}</span>
      </div>
    ),
  },
  {
    key: "amount",
    header: "Amount",
    cell: (row) => formatCurrency(row.amount),
    className: "text-right tabular-nums",
    headerClassName: "text-right",
  },
  {
    key: "status",
    header: "Status",
    cell: (row) => <StatusBadge status={row.status} />,
  },
  {
    key: "actions",
    header: "",
    cell: (row) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon"><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => navigate(`/invoices/${row.id}`)}>View</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-destructive"
            onClick={() => setDeleteTarget(row.id)}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]

<DataTable
  columns={columns}
  data={invoices}
  rowKey={(row) => row.id}
  isLoading={isLoading}
  skeletonRows={10}
  emptyMessage="No records found."
  sortKey={sortKey}
  sortDirection={sortDir}
  onSort={(key, dir) => { setSortKey(key); setSortDir(dir) }}
  onRowClick={(row) => navigate(`/invoices/${row.id}`)}
  pagination={{
    page,
    pageSize: 20,
    total: totalCount,
    onPageChange: setPage,
  }}
/>
```

**Responsive:** horizontal scroll on mobile, "Page X / N" pagination on xs screens.

---

## ConfirmDialog

```tsx
import { ConfirmDialog } from "@abeta.dev/react-libs"
```

Replace all manual `<AlertDialog>` confirm patterns with this. Handles own loading state.

```tsx
const [showDelete, setShowDelete] = useState(false)
const [isDeleting, setIsDeleting] = useState(false)

async function handleDelete() {
  setIsDeleting(true)
  await deleteRecord(recordId)
  setIsDeleting(false)
  setShowDelete(false)
}

<Button variant="destructive" size="sm" onClick={() => setShowDelete(true)}>
  Delete Record
</Button>

<ConfirmDialog
  open={showDelete}
  onOpenChange={setShowDelete}
  title="Delete Record?"
  description="REC-2026-001 will be permanently deleted. This action cannot be undone."
  variant="destructive"
  confirmLabel="Delete"
  cancelLabel="Keep Record"
  isLoading={isDeleting}
  onConfirm={handleDelete}
/>
```

---

## Dialog (Modal)

```tsx
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogDescription, DialogFooter,
} from "@abeta.dev/react-libs"
```

> **Rule:** Always use `Dialog` from `@abeta.dev/ui` (or `@abeta.dev/react-libs`) — never build custom modals. It manages its own overlay, animations, portal, and focus trap via Base UI.

```tsx
const [open, setOpen] = useState(false)

<Dialog open={open} onOpenChange={setOpen}>
  <DialogTrigger asChild>
    <Button>Open Dialog</Button>
  </DialogTrigger>
  <DialogContent className="sm:max-w-[500px]">
    <DialogHeader>
      <DialogTitle>Edit Profile</DialogTitle>
      <DialogDescription>
        Update contact and billing information.
      </DialogDescription>
    </DialogHeader>

    <div className="grid gap-4 py-4">
      <Input placeholder="Company name" />
    </div>

    <DialogFooter>
      <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
      <Button isLoading={isSaving}>Save Changes</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
```

---

## Sheet (Slide-in Panel)

```tsx
import {
  Sheet, SheetContent, SheetHeader,
  SheetTitle, SheetDescription, SheetFooter,
} from "@abeta.dev/react-libs"
```

```tsx
<Sheet open={open} onOpenChange={setOpen}>
  <SheetTrigger asChild>
    <Button variant="outline">Edit Details</Button>
  </SheetTrigger>
  <SheetContent side="right" className="w-[480px] sm:max-w-[480px]">
    <SheetHeader>
      <SheetTitle>Profile Details</SheetTitle>
      <SheetDescription>View and update account information.</SheetDescription>
    </SheetHeader>
    <div className="py-6">
      {/* Content */}
    </div>
    <SheetFooter>
      <Button onClick={() => setOpen(false)}>Save</Button>
    </SheetFooter>
  </SheetContent>
</Sheet>
```

`side` options: `"top"` | `"bottom"` | `"left"` | `"right"` (default: `"right"`)

---

## Form Inputs (react-hook-form + Zod)

```tsx
import {
  Form, FormField, FormItem, FormLabel,
  FormControl, FormMessage, Input, Textarea,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Checkbox, Switch
} from "@abeta.dev/react-libs"
```

```tsx
const schema = z.object({
  organizationName: z.string().min(2),
  category: z.enum(["enterprise", "growth", "starter"]),
  notes: z.string().optional(),
  active: z.boolean().default(true),
})

const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })

<Form {...form}>
  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
    <FormField
      control={form.control}
      name="partnerName"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Partner Name</FormLabel>
          <FormControl>
            <Input placeholder="e.g. Fresh Farms Pvt Ltd" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />

    <FormField
      control={form.control}
      name="category"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Category</FormLabel>
          <Select onValueChange={field.onChange} defaultValue={field.value}>
            <FormControl>
              <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value="produce">Fresh Produce</SelectItem>
              <SelectItem value="dairy">Dairy</SelectItem>
              <SelectItem value="dry">Dry Goods</SelectItem>
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />

    <FormField
      control={form.control}
      name="active"
      render={({ field }) => (
        <FormItem className="flex items-center gap-2">
          <FormControl>
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </FormControl>
          <FormLabel className="!mt-0">Active Partner</FormLabel>
        </FormItem>
      )}
    />

    <Button type="submit" isLoading={form.formState.isSubmitting}>
      Save Partner
    </Button>
  </form>
</Form>
```

---

## Hooks

```tsx
import { useDebounce, useLocalStorage, useIsMobile } from "@abeta.dev/react-libs"
```

### useDebounce — Search

```tsx
const [query, setQuery] = useState("")
const debouncedQuery = useDebounce(query, 400)

useEffect(() => {
  fetchPartners({ search: debouncedQuery })
}, [debouncedQuery])

<Input
  placeholder="Search partners..."
  value={query}
  onChange={(e) => setQuery(e.target.value)}
/>
```

### useLocalStorage — Persistent State

```tsx
// Syncs across tabs, persists across reloads, type-safe
const [pageSize, setPageSize] = useLocalStorage<number>("po-table-size", 20)
const [filters, setFilters] = useLocalStorage("partner-filters", { status: "all" })
const [sidebarOpen, setSidebarOpen] = useLocalStorage("sidebar-open", true)
```

### useIsMobile — Responsive Logic

```tsx
const isMobile = useIsMobile()   // true if viewport < 768px

{isMobile ? <Sheet>...</Sheet> : <Popover>...</Popover>}
```

---

## Formatters

```tsx
import {
  formatCurrency, formatDate, formatDateTime, formatRelativeTime,
  formatWeight, formatQuantity, formatFileSize, formatPercent,
  formatLocalizedDate, formatLocalizedDateTime, formatLocalizedNumber,
} from "@abeta.dev/react-libs"
```

### In Table Cells

```tsx
cell: (row) => formatCurrency(row.totalAmount)        // ₹1,23,456.78
cell: (row) => formatDate(row.deliveryDate)            // 27 Mar 2026
cell: (row) => formatDateTime(row.createdAt)           // 27 Mar 2026, 14:32
cell: (row) => formatRelativeTime(row.createdAt)       // 3h ago
cell: (row) => formatWeight(row.quantity, "kg")        // 12.5 kg
cell: (row) => formatPercent(row.fulfillmentRate)      // 94.2%
cell: (row) => formatFileSize(row.document?.size)      // 2.4 MB

// All return "—" for null/undefined/NaN — safe to use directly in JSX
```

### Migration Guide — Replace Custom Formatters

```tsx
// ❌ Before — ad hoc date formatting
new Date(record.created_at).toLocaleDateString('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric'
})

// ✅ After
formatDate(record.created_at)

// ❌ Before — local fmtTs helper
fmtTs(record.updated_at)

// ✅ After
formatRelativeTime(record.updated_at)
```

---

## Toast Notifications

```tsx
import { useToast, Toaster } from "@abeta.dev/react-libs"

// Add <Toaster /> once in App.tsx / root layout
```

```tsx
const { toast } = useToast()

// Success
toast({ title: "Order confirmed", description: "ORD-001 has been approved.", variant: "success" })

// Error
toast({ title: "Payment failed", description: "Card was declined.", variant: "destructive" })

// Info
toast({ title: "Export ready", description: "Download will start shortly.", variant: "info" })

// Warning
toast({ title: "Low storage warning", description: "Only 3% capacity remaining.", variant: "warning" })
```

**Variants:** `default` · `success` · `destructive` · `warning` · `info`

---

## Skeleton Loading

```tsx
import { Skeleton } from "@abeta.dev/react-libs"
```

```tsx
// Card loading state
<Card>
  <CardContent className="p-6 space-y-3">
    <Skeleton className="h-5 w-3/4" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-4 w-2/3" />
  </CardContent>
</Card>

// DataTable handles skeletons automatically via isLoading prop — no extra code needed
<DataTable isLoading={isLoading} skeletonRows={10} ... />
```

---

## EmptyState

```tsx
import { EmptyState, RoleEmptyState } from "@abeta.dev/react-libs"
```

```tsx
// Generic empty state
<EmptyState
  icon={<Package className="h-12 w-12 text-muted-foreground" />}
  title="No records found"
  description="Create your first entry to get started."
  action={<Button><Plus /> Create Entry</Button>}
/>

// Permission-aware — shows different content based on user role
<RoleEmptyState
  role="member"                     // "admin" | "member" | "viewer"
  entity="order"
  onCreate={() => setOpenCreate(true)}
/>
```

---

## Chart

```tsx
import {
  ChartContainer, ChartTooltip, ChartTooltipContent,
  ChartLegend, ChartLegendContent,
} from "@abeta.dev/react-libs"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts"
```

```tsx
const chartConfig = {
  sales: { label: "Sales", color: "hsl(142 76% 36%)" },
  revenue: { label: "Revenue", color: "hsl(221 83% 53%)" },
}

const data = [
  { month: "Jan", sales: 120, revenue: 240 },
  { month: "Feb", sales: 150, revenue: 300 },
]

<ChartContainer config={chartConfig} className="h-64">
  <BarChart data={data}>
    <CartesianGrid strokeDasharray="3 3" />
    <XAxis dataKey="month" />
    <YAxis />
    <ChartTooltip content={<ChartTooltipContent />} />
    <ChartLegend content={<ChartLegendContent />} />
    <Bar dataKey="sales" fill="var(--color-sales)" radius={4} />
    <Bar dataKey="revenue" fill="var(--color-revenue)" radius={4} />
  </BarChart>
</ChartContainer>
```

---

## Sidebar

```tsx
import {
  Sidebar, SidebarContent, SidebarHeader, SidebarFooter,
  SidebarGroup, SidebarGroupLabel, SidebarGroupContent,
  SidebarMenu, SidebarMenuItem, SidebarMenuButton,
  SidebarProvider, SidebarTrigger, SidebarInset,
} from "@abeta.dev/react-libs"
```

```tsx
<SidebarProvider>
  <Sidebar>
    <SidebarHeader>
      <div className="flex items-center gap-2 px-4 py-3">
        <Logo />
        <span className="font-semibold">Application Console</span>
      </div>
    </SidebarHeader>

    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Main</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={location.pathname === "/dashboard"}>
                <a href="/dashboard"><LayoutDashboard /> Dashboard</a>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <a href="/orders"><ShoppingCart /> Orders</a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>

    <SidebarFooter>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton>
            <Settings /> Settings
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  </Sidebar>

  <SidebarInset>
    <header className="flex h-16 items-center gap-2 px-4 border-b">
      <SidebarTrigger />  {/* Hamburger toggle */}
      <Breadcrumb>...</Breadcrumb>
    </header>
    <main className="p-6">
      {/* Page content */}
    </main>
  </SidebarInset>
</SidebarProvider>
```

---

## Pagination

```tsx
import {
  Pagination, PaginationContent, PaginationItem,
  PaginationNext, PaginationPrevious, PaginationButton,
} from "@abeta.dev/react-libs"
```

```tsx
<Pagination>
  <PaginationContent>
    <PaginationItem>
      <PaginationPrevious onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} />
    </PaginationItem>
    {[1, 2, 3].map(n => (
      <PaginationItem key={n}>
        <PaginationButton isActive={page === n} onClick={() => setPage(n)}>{n}</PaginationButton>
      </PaginationItem>
    ))}
    <PaginationItem>
      <PaginationNext onClick={() => setPage(p => p + 1)} disabled={page >= totalPages} />
    </PaginationItem>
  </PaginationContent>
</Pagination>
```

> `DataTable` wraps this automatically via the `pagination` prop — use `Pagination` only for custom layouts.

---

## Accordion

```tsx
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@abeta.dev/react-libs"
```

```tsx
<Accordion type="single" collapsible defaultValue="item-1">
  <AccordionItem value="item-1">
    <AccordionTrigger>Delivery Information</AccordionTrigger>
    <AccordionContent>
      Expected delivery: 27 Mar 2026
    </AccordionContent>
  </AccordionItem>
  <AccordionItem value="item-2">
    <AccordionTrigger>Payment Terms</AccordionTrigger>
    <AccordionContent>
      Net 30 days from invoice date.
    </AccordionContent>
  </AccordionItem>
</Accordion>
```

> **Testing note:** Assert `toBeInTheDocument()` — NOT `toBeVisible()` — on content. Radix uses `height: 0` during close animation.

---

## Tabs

```tsx
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@abeta.dev/react-libs"
```

```tsx
<Tabs defaultValue="orders">
  <TabsList>
    <TabsTrigger value="orders">Orders</TabsTrigger>
    <TabsTrigger value="invoices">Invoices</TabsTrigger>
    <TabsTrigger value="disputes">Disputes</TabsTrigger>
  </TabsList>
  <TabsContent value="orders"><OrdersTable /></TabsContent>
  <TabsContent value="invoices"><InvoicesTable /></TabsContent>
  <TabsContent value="disputes"><DisputesTable /></TabsContent>
</Tabs>
```

---

## Tooltip

```tsx
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@abeta.dev/react-libs"
```

```tsx
<TooltipProvider delayDuration={0}>   {/* delayDuration=0 in stories/tests */}
  <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon"><Info /></Button>
    </TooltipTrigger>
    <TooltipContent>
      <p>View details</p>
    </TooltipContent>
  </Tooltip>
</TooltipProvider>
```

> **Testing:** Query via `within(document.body).getByRole('tooltip')` — Tooltip renders in a portal.

---

## Breadcrumb

```tsx
import {
  Breadcrumb, BreadcrumbList, BreadcrumbItem,
  BreadcrumbLink, BreadcrumbSeparator, BreadcrumbPage,
} from "@abeta.dev/react-libs"
```

```tsx
<Breadcrumb>
  <BreadcrumbList>
    <BreadcrumbItem>
      <BreadcrumbLink href="/">Home</BreadcrumbLink>
    </BreadcrumbItem>
    <BreadcrumbSeparator />
    <BreadcrumbItem>
      <BreadcrumbLink href="/orders">Orders</BreadcrumbLink>
    </BreadcrumbItem>
    <BreadcrumbSeparator />
    <BreadcrumbItem>
      <BreadcrumbPage>INV-2026-001</BreadcrumbPage>
    </BreadcrumbItem>
  </BreadcrumbList>
</Breadcrumb>
```
```

---

## Full Page Pattern — Table with Search, Sort & Delete

```tsx
export function OrdersPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState("")
  const [sortKey, setSortKey] = useState("createdAt")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc")
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const debouncedQuery = useDebounce(query, 400)

  const { data, isLoading } = useOrders({ page, search: debouncedQuery, sortKey, sortDir })

  async function handleDelete(id: string) {
    setIsDeleting(true)
    await deleteOrder(id)
    setIsDeleting(false)
    setDeleteId(null)
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <PageHeader
        title="Purchase Orders"
        description="All active and completed purchase orders"
        actions={<Button><Plus />New PO</Button>}
      />

      <div className="flex gap-2">
        <Input
          placeholder="Search orders..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-sm"
        />
      </div>

      <DataTable
        columns={columns}
        data={data?.items ?? []}
        rowKey={(row) => row.id}
        isLoading={isLoading}
        emptyMessage="No purchase orders found."
        sortKey={sortKey}
        sortDirection={sortDir}
        onSort={(key, dir) => { setSortKey(key); setSortDir(dir) }}
        onRowClick={(row) => navigate(`/orders/${row.id}`)}
        pagination={{ page, pageSize: 20, total: data?.total ?? 0, onPageChange: setPage }}
      />

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={() => setDeleteId(null)}
        title="Delete Order?"
        description="This cannot be undone."
        variant="destructive"
        confirmLabel="Delete"
        isLoading={isDeleting}
        onConfirm={() => handleDelete(deleteId!)}
      />
    </div>
  )
}
```

---

## FileUpload

```tsx
import { FileUpload, FileItem } from "@abeta.dev/react-libs"
import { useState } from "react"

export function DocumentUpload() {
  const [files, setFiles] = useState<FileItem[]>([])

  return (
    <FileUpload
      value={files}
      onChange={setFiles}
      label="Upload receipts and invoices"
      description="PDF, PNG, JPG up to 10MB"
      maxSize={10 * 1024 * 1024}
      maxFiles={5}
    />
  )
}
```

---

## MultiSelect

```tsx
import { MultiSelect, Option } from "@abeta.dev/react-libs"
import { useState } from "react"

const tagOptions: Option[] = [
  { label: "Electronics", value: "electronics" },
  { label: "Groceries", value: "groceries" },
  { label: "Fashion", value: "fashion" },
  { label: "Home & Kitchen", value: "home_kitchen" },
]

export function TagFilter() {
  const [selected, setSelected] = useState<string[]>(["electronics"])

  return (
    <MultiSelect
      options={tagOptions}
      value={selected}
      onChange={setSelected}
      placeholder="Select product categories..."
      maxCount={3}
    />
  )
}
```

---

## Stepper

```tsx
import { Stepper, StepItem } from "@abeta.dev/react-libs"
import { useState } from "react"

const onboardingSteps: StepItem[] = [
  { title: "Account", description: "Email & Authentication" },
  { title: "Business Info", description: "GST & KYC verification" },
  { title: "Catalog", description: "Upload initial catalog items" },
  { title: "Launch", description: "Go live on platform" },
]

export function OnboardingFlow() {
  const [activeStep, setActiveStep] = useState(1)

  return (
    <Stepper
      steps={onboardingSteps}
      activeStep={activeStep}
      clickable
      onStepClick={setActiveStep}
    />
  )
}
```

---

## KPICard

```tsx
import { KPICard } from "@abeta.dev/react-libs"
import { DollarSign, Users, ShoppingCart } from "lucide-react"

export function DashboardMetrics() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <KPICard
        title="Monthly Revenue"
        value="1,45,200"
        prefix="₹"
        change={14.8}
        changePeriod="vs last month"
        icon={<DollarSign className="h-4 w-4" />}
      />
      <KPICard
        title="Active Customers"
        value="3,840"
        change={-2.1}
        changePeriod="vs last week"
        icon={<Users className="h-4 w-4" />}
      />
      <KPICard
        title="Completed Orders"
        value="12,890"
        change={8.4}
        changePeriod="vs last week"
        icon={<ShoppingCart className="h-4 w-4" />}
      />
    </div>
  )
}
```

---

## Timeline

```tsx
import { Timeline, TimelineItem } from "@abeta.dev/react-libs"

const orderEvents: TimelineItem[] = [
  {
    title: "Delivered",
    description: "Package received by customer",
    timestamp: "10:45 AM",
    status: "success",
  },
  {
    title: "Out for Delivery",
    description: "Assigned to courier partner",
    timestamp: "08:15 AM",
    status: "info",
  },
  {
    title: "Order Processed",
    description: "Items packed and ready at fulfillment hub",
    timestamp: "Yesterday",
    status: "default",
  },
]

export function OrderHistory() {
  return <Timeline items={orderEvents} />
}
```

---

## CopyButton & Banner

```tsx
import { Banner, CopyButton } from "@abeta.dev/react-libs"

export function Announcement() {
  return (
    <div className="space-y-4">
      <Banner
        variant="info"
        title="Maintenance Notice:"
        dismissible
        action={{ label: "Details", onClick: () => console.log("clicked") }}
      >
        Scheduled platform upgrade on Sunday at 02:00 UTC.
      </Banner>

      <div className="flex items-center gap-2 p-2 bg-muted rounded">
        <code>npm install @abeta.dev/react-libs</code>
        <CopyButton value="npm install @abeta.dev/react-libs" />
      </div>
    </div>
  )
}
```

---

## India Regional & UPI Payment Primitives

### 1. UpiQrCard (Counter Standee & POS Display)

```tsx
import { UpiQrCard } from "@abeta.dev/india/react"

// Counter Standee with Fixed Amount
export function CounterBilling() {
  return (
    <UpiQrCard
      upiId="store@okhdfcbank"
      payeeName="Fresh Supermarket"
      amount={1250.00}
      transactionNote="Invoice #9021"
      allowAmountEdit={false}
      showVpaCopy
      showDownload
    />
  )
}

// Open Amount Standee (Customer Enters Amount)
export function DonationOrTipStandee() {
  return (
    <UpiQrCard
      upiId="ngo@icici"
      payeeName="Hope Foundation"
      allowAmountEdit
    />
  )
}
```

### 2. Pure UPI Utilities (NPCI 2.0 Compliant — RSC & Node.js Safe)

```typescript
import { generateUpiPayUri, validateUpiId, parseUpiPayUri } from "@abeta.dev/india"

// Validate handle syntax
const { isValid } = validateUpiId("merchant@hdfcbank") // true

// Generate deep-link URI
const uri = generateUpiPayUri({
  upiId: "merchant@hdfcbank",
  payeeName: "Vendor Logistics",
  amount: 4500,
  transactionNote: "LR-3021",
})
// Output: upi://pay?pa=merchant%40hdfcbank&pn=Vendor%20Logistics&am=4500.00&cu=INR&tn=LR-3021

// Parse existing UPI URI
const parsed = parseUpiPayUri(uri)
console.log(parsed?.upiId, parsed?.amount) // "merchant@hdfcbank", 4500
```

### 3. AmountSummaryCardIndia (GST Tax Split)

```tsx
import { AmountSummaryCardIndia } from "@abeta.dev/india/react"

export function InvoiceTaxBreakdown() {
  return (
    <AmountSummaryCardIndia
      subtotal={10000}
      discount={500}
      shipping={200}
      taxBreakdown={{
        type: "intra_state",
        ratePercent: 18,
        cgst: 873,
        sgst: 873,
      }}
      total={11446}
    />
  )
}
```

---

## Learning, Verification & Engagement Primitives

### 1. ProofOfWorkCertificate (Verifiable Credentials)

```tsx
import { ProofOfWorkCertificate } from "@abeta.dev/talent"

export function CertificateDisplay() {
  return (
    <ProofOfWorkCertificate
      certificateId="CERT-POW-9042"
      recipientName="Alex Rivera"
      projectTitle="Distributed Systems Primitives"
      issuerName="Abeta Academy"
      skills={["TypeScript", "React 19", "CRDTs"]}
      verificationUrl="https://verify.abeta.dev/cert/9042"
      showActions
    />
  )
}
```

### 2. CheckpointRunner (Interactive Milestone Execution)

```tsx
import { CheckpointRunner } from "@abeta.dev/talent"

export function MilestoneAudit() {
  return (
    <CheckpointRunner
      checkpoints={[
        { id: "cp-1", title: "Linting & Formatter", command: "npm run lint", completed: true },
        { id: "cp-2", title: "Full Unit Test Suite", command: "npm test", evidenceRequired: true },
      ]}
      onToggleCheckpoint={(id, evidence) => console.log("Toggled", id, evidence)}
    />
  )
}
```

### 3. ReactionBar (Applause & Reading Progress)

```tsx
import { ReactionBar } from "@abeta.dev/ui"

export function ArticleFeedback() {
  return (
    <ReactionBar
      initialClaps={15}
      maxClapsPerUser={10}
      showReadingProgress
      onClap={(count) => console.log("Claps:", count)}
      onToggleBookmark={(saved) => console.log("Bookmarked:", saved)}
    />
  )
}
```

### 4. DiagnosticQuiz (Skill Track Assessment Modal)

```tsx
import { useState } from "react"
import { DiagnosticQuiz } from "@abeta.dev/talent"

export function TrackAssessment() {
  const [open, setOpen] = useState(false)

  return (
    <DiagnosticQuiz
      open={open}
      onOpenChange={setOpen}
      questions={[
        {
          id: "q1",
          title: "Primary architectural ecosystem?",
          options: [
            { label: "Frontend & UI Engineering", trackAffinity: "frontend", weight: 2 },
            { label: "Distributed Backend Services", trackAffinity: "backend", weight: 2 },
          ],
        },
      ]}
      onComplete={(track, scores) => console.log(track, scores)}
    />
  )
}
```

### 5. useLocalFirstStore (Synchronized Local State)

```typescript
import { useLocalFirstStore } from "@abeta.dev/ui"

export function useWorkbenchConfig() {
  return useLocalFirstStore<{ layout: string; sidebarCollapsed: boolean }>({
    key: "workbench-config-v1",
    version: 1,
    initialValue: { layout: "dual-pane", sidebarCollapsed: false },
    broadcastSync: true,
  })
}
```

### 6. NetworkStatusBanner & NetworkRetryState (Offline Sync Resilience — `v0.23.0`)

```tsx
import { NetworkStatusBanner, NetworkRetryState, useOfflineQueue } from "@abeta.dev/ui"

export function SyncShell() {
  const { isOnline, pendingCount, isSyncing, flushQueue } = useOfflineQueue({
    syncHandler: async (item) => {
      const res = await fetch("/api/sync", { method: "POST", body: JSON.stringify(item.payload) })
      return res.ok
    },
  })

  return (
    <div className="space-y-4">
      <NetworkStatusBanner
        isOnline={isOnline}
        isSyncing={isSyncing}
        pendingCount={pendingCount}
        onRetry={() => void flushQueue()}
      />
      {!isOnline && (
        <NetworkRetryState
          pendingCount={pendingCount}
          isRetrying={isSyncing}
          onRetry={() => void flushQueue()}
        />
      )}
    </div>
  )
}
```

### 7. useFocusTrap & printHtmlDocument (Accessibility & Safe A4 Print — `v0.23.0`)

```tsx
import { useRef } from "react"
import { useFocusTrap, printHtmlDocument, escapeHtml } from "@abeta.dev/ui"

export function PrintableModal({ open, onClose, title }: { open: boolean; onClose: () => void; title: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  useFocusTrap(containerRef, open, onClose)

  if (!open) return null
  return (
    <div ref={containerRef} role="dialog" aria-modal="true" className="rounded-lg border bg-card p-6">
      <button
        type="button"
        onClick={() =>
          printHtmlDocument({
            title,
            bodyHtml: `<h1>${escapeHtml(title)}</h1><p>Formatted for A4 output.</p>`,
          })
        }
      >
        Print A4
      </button>
    </div>
  )
}
```

### 8. createRuntimeErrorWatchdog (`@abeta.dev/analytics`) & JWT/RBAC (`@abeta.dev/auth/core`)

```ts
import { createRuntimeErrorWatchdog } from "@abeta.dev/analytics"
import { decodeJwtPayload, isTokenExpired, createPermissionEvaluator } from "@abeta.dev/auth/core"

// Runtime error + main-thread freeze watchdog
const watchdog = createRuntimeErrorWatchdog({
  endpoint: "/api/errors",
  detectFreeze: true,
  freezeThresholdMs: 1500,
})
watchdog.start()

// Browser-safe JWT claim inspection (never replaces server verification) + RBAC policy
export function checkUiAccess(token: string) {
  if (isTokenExpired(token, 30)) return false
  const claims = decodeJwtPayload<{ roles?: string[] }>(token)
  const policy = createPermissionEvaluator({
    roles: claims?.roles ?? [],
    rolePermissions: { admin: ["orders:*"] },
    deny: ["orders:delete"],
  })
  return policy.can("orders:approve")
}
```

---

## Accessibility & Quality Gates

- **Automated WCAG 2.1 AA Checks**: Enforced via `axe-core` across interactive component tests in `src/components/ui/__tests__/accessibility.test.tsx`.
- **Blocking CI Gate**: `npm run test` asserts 0 violations on all interactive components.
- **Storybook Error Policy**: Configured in `.storybook/preview.ts` as `a11y: { test: 'error' }` to fail on accessibility regressions.



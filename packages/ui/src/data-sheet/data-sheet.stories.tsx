import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ColumnDef } from "@tanstack/react-table";
import {
  DataSheet,
  createSheetColumns,
  defineSheetColumn,
  EditableTextCell,
  EditableCodeCell,
  EditableDateCell,
  EditableMediaUrlCell,
  EditableMoneyCell,
  EditableUrlCell,
  type DataSheetColumnMeta,
  type DataSheetRowTone,
} from "./index";

interface LineItem {
  id: string;
  name: string;
  sku: string;
  budgetMinor: number | null;
  dueIso: string | null;
  referenceUrl: string | null;
}

const INITIAL_ITEMS: LineItem[] = [
  {
    id: "1",
    name: "Q3 Demand Launch",
    sku: "CMP-101",
    budgetMinor: 450000,
    dueIso: "2026-08-15T23:59:59.999Z",
    referenceUrl: "https://example.com/brief/q3",
  },
  {
    id: "2",
    name: "Enterprise Security Audit",
    sku: "CMP-102",
    budgetMinor: 825000,
    dueIso: "2026-09-01T23:59:59.999Z",
    referenceUrl: "https://example.com/brief/audit",
  },
  {
    id: "3",
    name: "Partner Summit Assets",
    sku: "CMP-103",
    budgetMinor: 275000,
    dueIso: "2026-09-20T23:59:59.999Z",
    referenceUrl: null,
  },
];

const meta: Meta<typeof DataSheet> = {
  title: "Data Display/DataSheet",
  component: DataSheet,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DataSheet>;

function InteractiveDataSheetDemo() {
  const [rows, setRows] = React.useState<LineItem[]>(INITIAL_ITEMS);

  const updateRow = React.useCallback(
    <K extends keyof LineItem>(id: string, key: K, value: LineItem[K]) => {
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
    },
    []
  );

  const columns = React.useMemo<ColumnDef<LineItem, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Project",
        size: 220,
        meta: {
          pinned: "left",
          editable: true,
          footerValue: (all) => `${all.length} items`,
        } satisfies DataSheetColumnMeta<LineItem>,
        cell: ({ row }) => (
          <EditableTextCell
            value={row.original.name}
            ariaLabel={`Edit project name for ${row.original.sku}`}
            onCommit={(next) => updateRow(row.original.id, "name", next)}
          />
        ),
      },
      {
        accessorKey: "sku",
        header: "Code",
        size: 130,
        meta: { editable: true } satisfies DataSheetColumnMeta<LineItem>,
        cell: ({ row }) => (
          <EditableCodeCell
            value={row.original.sku}
            transform="uppercase"
            ariaLabel={`Edit code for ${row.original.name}`}
            onCommit={(next) => updateRow(row.original.id, "sku", next)}
          />
        ),
      },
      {
        accessorKey: "budgetMinor",
        header: "Budget",
        size: 150,
        meta: {
          align: "right",
          editable: true,
          exportValue: (r) => (r.budgetMinor ?? 0) / 100,
          footerValue: (all) =>
            `$${(all.reduce((sum, r) => sum + (r.budgetMinor ?? 0), 0) / 100).toLocaleString()}`,
        } satisfies DataSheetColumnMeta<LineItem>,
        cell: ({ row }) => (
          <EditableMoneyCell
            valueMinor={row.original.budgetMinor}
            currency="USD"
            ariaLabel={`Edit budget for ${row.original.name}`}
            onCommit={(next) => updateRow(row.original.id, "budgetMinor", next)}
          />
        ),
      },
      {
        accessorKey: "dueIso",
        header: "Due Date",
        size: 150,
        meta: { editable: true } satisfies DataSheetColumnMeta<LineItem>,
        cell: ({ row }) => (
          <EditableDateCell
            valueIso={row.original.dueIso}
            timeZone="UTC"
            ariaLabel={`Edit due date for ${row.original.name}`}
            onCommit={(next) => updateRow(row.original.id, "dueIso", next)}
          />
        ),
      },
      {
        accessorKey: "referenceUrl",
        header: "Brief URL",
        size: 220,
        meta: { editable: true } satisfies DataSheetColumnMeta<LineItem>,
        cell: ({ row }) => (
          <EditableUrlCell
            value={row.original.referenceUrl}
            ariaLabel={`Edit URL for ${row.original.name}`}
            onCommit={(next) => updateRow(row.original.id, "referenceUrl", next)}
          />
        ),
      },
    ],
    [updateRow]
  );

  return (
    <DataSheet
      columns={columns}
      data={rows}
      getRowId={(r) => r.id}
      enableRowSelection
      caption="Editable Quarterly Budget Sheet"
    />
  );
}

export const InteractiveEditableSheet: Story = {
  render: () => <InteractiveDataSheetDemo />,
};

interface InvoiceRecord {
  id: string;
  invoiceNo: string;
  vendor: string;
  amountInr: number;
  status: "paid" | "due_soon" | "overdue" | "review" | "draft";
}

const ALL_INVOICES: InvoiceRecord[] = [
  { id: "inv-1", invoiceNo: "INV-2026-001", vendor: "Abeta Precision", amountInr: 125000, status: "paid" },
  { id: "inv-2", invoiceNo: "INV-2026-002", vendor: "Abeta Logistics", amountInr: 84500, status: "due_soon" },
  { id: "inv-3", invoiceNo: "INV-2026-003", vendor: "Deccan Controls", amountInr: 312000, status: "overdue" },
  { id: "inv-4", invoiceNo: "INV-2026-004", vendor: "Kaveri Plastics", amountInr: 56000, status: "review" },
  { id: "inv-5", invoiceNo: "INV-2026-005", vendor: "Narmada Steel", amountInr: 198000, status: "draft" },
  { id: "inv-6", invoiceNo: "INV-2026-006", vendor: "Sahyadri Optics", amountInr: 74250, status: "paid" },
];

const INVOICE_TONES = new Map<InvoiceRecord["status"], DataSheetRowTone>([
  ["paid", "success"],
  ["due_soon", "warning"],
  ["overdue", "danger"],
  ["review", "info"],
  ["draft", "neutral"],
]);

function AdapterLoadMoreAndToneDemo() {
  const [visibleCount, setVisibleCount] = React.useState(3);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({ "inv-2": true });

  const columns = React.useMemo(
    () =>
      createSheetColumns<InvoiceRecord>([
        defineSheetColumn<InvoiceRecord, "invoiceNo">({
          accessor: "invoiceNo",
          header: "Invoice #",
          pin: "left",
          width: 150,
          sortable: true,
          footer: (all) => `${all.length} loaded`,
        }),
        defineSheetColumn<InvoiceRecord, "vendor">({
          accessor: "vendor",
          header: "Vendor",
          width: 190,
          sortable: true,
        }),
        defineSheetColumn<InvoiceRecord, number>({
          id: "amountInr",
          accessor: (row) => row.amountInr,
          header: <span>Amount (INR)</span>,
          exportHeader: "Amount (INR)",
          align: "right",
          width: 150,
          render: (value) => `₹${value.toLocaleString("en-IN")}`,
          exportValue: (row) => row.amountInr,
          footer: (all) =>
            `₹${all.reduce((sum, row) => sum + row.amountInr, 0).toLocaleString("en-IN")}`,
        }),
        defineSheetColumn<InvoiceRecord, "status">({
          accessor: "status",
          header: "Status",
          width: 120,
          render: (value) => value.replace("_", " "),
        }),
      ]),
    []
  );

  const loadMore = React.useCallback(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250));
    setVisibleCount((prev) => Math.min(ALL_INVOICES.length, prev + 3));
  }, []);

  return (
    <DataSheet
      columns={columns}
      data={ALL_INVOICES.slice(0, visibleCount)}
      getRowId={(row) => row.id}
      selection={{ value: selected, onChange: setSelected }}
      getRowTone={(row) => INVOICE_TONES.get(row.status)}
      loadMore={loadMore}
      hasMore={visibleCount < ALL_INVOICES.length}
      caption="Vendor Invoices — Adapter, Load More, Row Tone & Selection"
    />
  );
}

export const AdapterLoadMoreAndTone: Story = {
  render: () => <AdapterLoadMoreAndToneDemo />,
};

interface CatalogItem {
  id: string;
  title: string;
  code: string;
  priorityRank: number;
  priceMinor: number;
  expiresIso: string | null;
  fallbackExpiryIso: string;
  overdue: boolean;
  specUrl: string | null;
  thumbnailUrl: string | null;
  internalNotes: string;
  locked?: boolean;
}

const CATALOG_ITEMS: CatalogItem[] = [
  {
    id: "c1",
    title: "Modular Sensor Array",
    code: "MSA-01",
    priorityRank: 2,
    priceMinor: 14900,
    expiresIso: "2026-07-01T23:59:59.999Z",
    fallbackExpiryIso: "2026-12-31T23:59:59.999Z",
    overdue: false,
    specUrl: "https://example.com/specs/msa-01",
    thumbnailUrl: "https://example.com/media/msa-01.png",
    internalNotes: "Warehouse A",
  },
  {
    id: "c2",
    title: "Telemetry Gateway",
    code: "TGW-02",
    priorityRank: 1,
    priceMinor: 29900,
    expiresIso: null,
    fallbackExpiryIso: "2026-03-15T23:59:59.999Z",
    overdue: true,
    specUrl: "https://example.com/specs/tgw-02",
    thumbnailUrl: null,
    internalNotes: "Requires calibration",
  },
  {
    id: "c3",
    title: "Archived Relay Unit",
    code: "ARU-03",
    priorityRank: 3,
    priceMinor: 8900,
    expiresIso: "2026-10-10T23:59:59.999Z",
    fallbackExpiryIso: "2026-12-31T23:59:59.999Z",
    overdue: false,
    specUrl: null,
    thumbnailUrl: null,
    internalNotes: "Read-only archive",
    locked: true,
  },
];

function EnterpriseParityDemo() {
  const [rows, setRows] = React.useState<CatalogItem[]>(CATALOG_ITEMS);
  const [viewState, setViewState] = React.useState<"ready" | "loading" | "error" | "empty">("ready");

  const updateRow = React.useCallback(
    <K extends keyof CatalogItem>(id: string, key: K, value: CatalogItem[K]) => {
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
    },
    []
  );

  const columns = React.useMemo(
    () =>
      createSheetColumns<CatalogItem>([
        defineSheetColumn<CatalogItem, "title">({
          accessor: "title",
          header: "Item",
          headerTitle: "Catalog item name",
          pin: "left",
          width: 200,
          sortable: true,
          editable: true,
          footer: (all) => `${all.length} items`,
          footerExport: "Total",
          render: (val, row) => (
            <EditableTextCell
              value={val}
              commitMode="explicit"
              ariaLabel={`Edit item ${row.code}`}
              onCommit={(next) => updateRow(row.id, "title", next)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "code">({
          accessor: "code",
          header: "Code",
          width: 120,
          sortValue: (row) => row.priorityRank,
          editable: true,
          render: (val, row) => (
            <EditableCodeCell
              value={val}
              ariaLabel={`Edit code for ${row.title}`}
              onCommit={(next) => updateRow(row.id, "code", next)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "priceMinor">({
          accessor: "priceMinor",
          header: "Unit Price",
          align: "right",
          width: 140,
          exportValue: (row) => row.priceMinor / 100,
          footer: (all) =>
            `$${(all.reduce((s, r) => s + r.priceMinor, 0) / 100).toFixed(2)}`,
          footerExport: (all) =>
            (all.reduce((s, r) => s + r.priceMinor, 0) / 100).toFixed(2),
          render: (val, row) => (
            <EditableMoneyCell
              valueMinor={val}
              currency="USD"
              ariaLabel={`Edit price for ${row.title}`}
              onCommit={(next) => updateRow(row.id, "priceMinor", next ?? 0)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "expiresIso">({
          accessor: "expiresIso",
          header: "Expiry",
          width: 180,
          editable: true,
          render: (val, row) => (
            <EditableDateCell
              valueIso={val}
              fallbackIso={row.fallbackExpiryIso}
              overdue={row.overdue}
              ariaLabel={`Edit expiry for ${row.title}`}
              onCommit={(next) => updateRow(row.id, "expiresIso", next)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "specUrl">({
          accessor: "specUrl",
          header: "Spec",
          width: 160,
          editable: true,
          render: (val, row) => (
            <EditableUrlCell
              value={val}
              linkLabel="Open spec"
              ariaLabel={`Edit spec URL for ${row.title}`}
              onCommit={(next) => updateRow(row.id, "specUrl", next)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "thumbnailUrl">({
          accessor: "thumbnailUrl",
          header: "Media",
          width: 180,
          editable: true,
          excludeFromExport: true,
          render: (val, row) => (
            <EditableMediaUrlCell
              value={val}
              linkLabel="Preview asset"
              previewAlt={`${row.title} thumbnail`}
              ariaLabel={`Edit media URL for ${row.title}`}
              onCommit={(next) => updateRow(row.id, "thumbnailUrl", next)}
            />
          ),
        }),
        defineSheetColumn<CatalogItem, "internalNotes">({
          accessor: "internalNotes",
          header: "Internal Notes",
          defaultVisible: false,
          width: 180,
        }),
      ]),
    [updateRow]
  );

  return (
    <DataSheet
      columns={columns}
      data={viewState === "empty" ? [] : rows}
      getRowId={(r) => r.id}
      fillWidth
      selection
      isRowSelectable={(r) => !r.locked}
      loading={viewState === "loading"}
      skeletonRows={3}
      error={viewState === "error" ? "Unable to fetch catalog records." : undefined}
      onRetry={() => setViewState("ready")}
      empty={<p className="text-sm font-medium text-foreground">No catalog entries available.</p>}
      rowClassName={(r) => (r.locked ? "opacity-75" : undefined)}
      toolbarLeft={
        <div className="flex items-center gap-1">
          {(["ready", "loading", "error", "empty"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewState(mode)}
              className="rounded border border-border px-2 py-1 text-xs capitalize hover:bg-muted"
            >
              {mode}
            </button>
          ))}
        </div>
      }
      caption="Enterprise Catalog Sheet"
    />
  );
}

export const EnterpriseParityFeatures: Story = {
  render: () => <EnterpriseParityDemo />,
};

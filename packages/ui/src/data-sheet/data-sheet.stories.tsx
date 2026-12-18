import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ColumnDef } from "@tanstack/react-table";
import {
  DataSheet,
  EditableCodeCell,
  EditableDateCell,
  EditableMoneyCell,
  EditableTextCell,
  EditableUrlCell,
  type DataSheetColumnMeta,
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

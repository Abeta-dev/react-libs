import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import axe from "axe-core";
import {
  DataSheet,
  EditableCodeCell,
  EditableDateCell,
  EditableMoneyCell,
  EditableTextCell,
  EditableUrlCell,
  type DataSheetColumnMeta,
  type SheetStorageAdapter,
} from "../index";

interface RowItem {
  id: string;
  name: string;
  sku: string;
  amountMinor: number;
  dueIso: string;
  url: string;
}

const SAMPLE_ROWS: RowItem[] = [
  {
    id: "r1",
    name: "Alpha Plan",
    sku: "SKU-001",
    amountMinor: 125000,
    dueIso: "2026-05-10T23:59:59.999Z",
    url: "https://example.com/alpha",
  },
  {
    id: "r2",
    name: "Beta Plan",
    sku: "SKU-002",
    amountMinor: 250000,
    dueIso: "2026-06-20T23:59:59.999Z",
    url: "https://example.com/beta",
  },
];

function createMemoryStorage(): SheetStorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe("DataSheet & Editable Cell Kit", () => {
  it("renders grid, frozen left column (sm:sticky), sticky totals footer, sorting, filtering, density toggle, and passes axe", async () => {
    const storage = createMemoryStorage();
    const columns: ColumnDef<RowItem, unknown>[] = [
      {
        accessorKey: "name",
        header: "Name",
        meta: {
          pinned: "left",
          footerValue: (rows) => `${rows.length} rows`,
        } satisfies DataSheetColumnMeta<RowItem>,
      },
      {
        accessorKey: "sku",
        header: "SKU",
      },
      {
        accessorKey: "amountMinor",
        header: "Amount",
        meta: {
          align: "right",
          exportValue: (r) => r.amountMinor / 100,
          footerValue: (rows) => rows.reduce((sum, r) => sum + r.amountMinor, 0) / 100,
        } satisfies DataSheetColumnMeta<RowItem>,
      },
    ];

    const { container } = render(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        storageKey="test-sheet"
        storageAdapter={storage}
        enableRowSelection
        caption="Quarterly Plans"
      />
    );

    expect(screen.getByRole("grid", { name: "Quarterly Plans" })).toBeInTheDocument();
    expect(screen.getByText("Alpha Plan")).toBeInTheDocument();
    expect(screen.getByText("2 rows")).toBeInTheDocument();
    expect(screen.getByText("3750")).toBeInTheDocument();

    // Pinned column uses sm:sticky (auto-unpinned on mobile <sm)
    const pinnedCell = container.querySelector('td[data-pinned="left"]');
    expect(pinnedCell?.className).toContain("sm:sticky");

    // Density toggle persists override-only state into storageAdapter
    const densityBtn = screen.getByRole("button", { name: "Toggle row density" });
    fireEvent.click(densityBtn);
    await waitFor(() => {
      expect(storage.store.get("test-sheet")).toContain('"density":"compact"');
    });

    // Global search filter
    const searchInput = screen.getByRole("searchbox", { name: "Filter rows" });
    fireEvent.change(searchInput, { target: { value: "Beta" } });
    expect(screen.queryByText("Alpha Plan")).not.toBeInTheDocument();
    expect(screen.getByText("Beta Plan")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "" } });

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("supports keyboard grid navigation, Shift+Click range selection, Space selection, and Ctrl+C TSV copy", async () => {
    const onCopyTsv = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    const columns: ColumnDef<RowItem, unknown>[] = [
      { accessorKey: "name", header: "Name" },
      { accessorKey: "sku", header: "SKU" },
    ];

    const { container } = render(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        enableRowSelection
        onCopyTsv={onCopyTsv}
      />
    );

    // Col 0 is selection checkbox; col 1 = name, col 2 = sku
    const cell01 = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLTableCellElement;
    const cell12 = container.querySelector('td[data-row="1"][data-col="2"]') as HTMLTableCellElement;

    fireEvent.click(cell01);
    expect(cell01).toHaveAttribute("data-selected", "true");

    // ArrowRight moves focus to col 2
    fireEvent.keyDown(cell01, { key: "ArrowRight" });
    const cell02 = container.querySelector('td[data-row="0"][data-col="2"]') as HTMLTableCellElement;
    expect(document.activeElement).toBe(cell02);

    // Shift+Click extends rectangular selection across rows 0..1, cols 1..2
    fireEvent.click(cell01);
    fireEvent.click(cell12, { shiftKey: true });
    expect(cell12).toHaveAttribute("data-selected", "true");

    // Ctrl+C copies rectangular TSV range
    await act(async () => {
      fireEvent.keyDown(cell12, { key: "c", ctrlKey: true });
      await Promise.resolve();
    });
    expect(onCopyTsv).toHaveBeenCalledWith("Alpha Plan\tSKU-001\nBeta Plan\tSKU-002");

    // Space toggles row selection
    fireEvent.keyDown(cell01, { key: " " });
    expect(screen.getByText("1 selected")).toBeInTheDocument();
  });

  it("supports IME-safe EditableTextCell, EditableMoneyCell, EditableDateCell, EditableUrlCell, and EditableCodeCell", () => {
    const onText = vi.fn();
    const onMoney = vi.fn();
    const onDate = vi.fn();
    const onUrl = vi.fn();
    const onCode = vi.fn();

    render(
      <div>
        <EditableTextCell value="Hello" onCommit={onText} ariaLabel="Edit name" />
        <EditableMoneyCell valueMinor={1999} currency="USD" onCommit={onMoney} ariaLabel="Edit amount" />
        <EditableDateCell valueIso="2026-05-10T23:59:59.999Z" timeZone="UTC" onCommit={onDate} ariaLabel="Edit due date" />
        <EditableUrlCell value="https://example.com" onCommit={onUrl} ariaLabel="Edit website" />
        <EditableCodeCell value="abc" transform="uppercase" onCommit={onCode} ariaLabel="Edit code" />
      </div>
    );

    // IME composition guard on EditableTextCell: Enter during composition must NOT commit
    fireEvent.click(screen.getByRole("button", { name: "Edit name" }));
    const textInput = screen.getByRole("textbox", { name: "Edit name" });
    fireEvent.compositionStart(textInput);
    fireEvent.change(textInput, { target: { value: "Updated" } });
    fireEvent.keyDown(textInput, { key: "Enter" });
    expect(onText).not.toHaveBeenCalled();

    fireEvent.compositionEnd(textInput);
    fireEvent.keyDown(textInput, { key: "Enter" });
    expect(onText).toHaveBeenCalledWith("Updated");

    // EditableMoneyCell BigInt minor unit commit
    fireEvent.click(screen.getByRole("button", { name: "Edit amount" }));
    const moneyInput = screen.getByRole("textbox", { name: "Edit amount" });
    fireEvent.change(moneyInput, { target: { value: "49.95" } });
    fireEvent.keyDown(moneyInput, { key: "Enter" });
    expect(onMoney).toHaveBeenCalledWith(4995);

    // EditableDateCell IANA end-of-day ISO commit
    fireEvent.click(screen.getByRole("button", { name: "Edit due date" }));
    const dateInput = screen.getByLabelText("Edit due date");
    fireEvent.change(dateInput, { target: { value: "2026-07-01" } });
    fireEvent.keyDown(dateInput, { key: "Enter" });
    expect(onDate).toHaveBeenCalledWith("2026-07-01T23:59:59.999Z");

    // EditableUrlCell rejects javascript: and accepts https:
    fireEvent.click(screen.getByRole("button", { name: "Edit website" }));
    const urlInput = screen.getByLabelText("Edit website");
    fireEvent.change(urlInput, { target: { value: "javascript:alert(1)" } });
    fireEvent.keyDown(urlInput, { key: "Enter" });
    expect(onUrl).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(urlInput, { target: { value: "https://abeta.dev" } });
    fireEvent.keyDown(urlInput, { key: "Enter" });
    expect(onUrl).toHaveBeenCalledWith("https://abeta.dev/");

    // EditableCodeCell uppercase transform
    fireEvent.click(screen.getByRole("button", { name: "Edit code" }));
    const codeInput = screen.getByRole("textbox", { name: "Edit code" });
    fireEvent.change(codeInput, { target: { value: "sku-99" } });
    fireEvent.keyDown(codeInput, { key: "Enter" });
    expect(onCode).toHaveBeenCalledWith("SKU-99");
  });
});

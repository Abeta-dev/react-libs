import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act, renderHook } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import axe from "axe-core";
import {
  DataSheet,
  EditableCodeCell,
  EditableDateCell,
  EditableMoneyCell,
  EditableTextCell,
  EditableUrlCell,
  useSheetState,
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

    // Density toggle persists override-only state into storageAdapter and exposes aria-pressed + visible label
    const densityBtn = screen.getByRole("button", { name: /Toggle row density/i });
    expect(densityBtn).toHaveAttribute("aria-pressed", "false");
    expect(densityBtn).toHaveAccessibleName("Toggle row density: Comfortable");
    fireEvent.click(densityBtn);
    expect(densityBtn).toHaveAttribute("aria-pressed", "true");
    expect(densityBtn).toHaveAccessibleName("Toggle row density: Compact");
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

  it("fails closed in EditableUrlCell when allowedHosts is an empty array []", () => {
    const onUrl = vi.fn();
    render(
      <EditableUrlCell
        value="https://example.com"
        allowedHosts={[]}
        onCommit={onUrl}
        ariaLabel="Restricted website"
      />
    );

    // Must NOT render an external link when allowedHosts is []
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restricted website" }));
    const urlInput = screen.getByLabelText("Restricted website");
    fireEvent.change(urlInput, { target: { value: "https://example.com/docs" } });
    fireEvent.keyDown(urlInput, { key: "Enter" });
    expect(onUrl).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("exports accessorFn/nested columns, excludes __sheet_select__ from Ctrl+C, and fires onCopyTsv only on clipboard success", async () => {
    const onCopyTsv = vi.fn();
    const onExportCsv = vi.fn();
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const execOrig = document.execCommand;
    document.execCommand = vi.fn(() => false);

    interface NestedRow {
      id: string;
      customer: { name: string };
      units: number;
      hiddenComputed?: string;
      secretDisplay?: string;
    }
    const nestedRows: NestedRow[] = [
      { id: "n1", customer: { name: "Abeta Cloud" }, units: 10, hiddenComputed: "LEAK_1", secretDisplay: "SECRET_1" },
      { id: "n2", customer: { name: "Abeta Systems" }, units: 25, hiddenComputed: "LEAK_2", secretDisplay: "SECRET_2" },
    ];
    const nestedCols: ColumnDef<NestedRow, unknown>[] = [
      { id: "customerName", header: "Customer", accessorFn: (r) => r.customer.name },
      { accessorKey: "units", header: "Units" },
      // Explicit accessorFn returning undefined must NOT fall back to row.original.hiddenComputed
      { id: "hiddenComputed", header: "Computed", accessorFn: () => undefined },
      // Display column with no accessorKey/accessorFn must NOT leak row.original.secretDisplay
      { id: "secretDisplay", header: "Badge", cell: () => <span>OK</span> },
    ];

    try {
      const { container } = render(
        <DataSheet
          columns={nestedCols}
          data={nestedRows}
          enableRowSelection
          onCopyTsv={onCopyTsv}
          onExportCsv={onExportCsv}
        />
      );

      // Select from checkbox col 0 through col 2: __sheet_select__ must be excluded
      const cell00 = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLTableCellElement;
      const cell12 = container.querySelector('td[data-row="1"][data-col="2"]') as HTMLTableCellElement;
      fireEvent.click(cell00);
      fireEvent.click(cell12, { shiftKey: true });

      await act(async () => {
        fireEvent.keyDown(cell12, { key: "c", ctrlKey: true });
        await Promise.resolve();
      });

      // Clipboard failed => neither Copied feedback nor onCopyTsv should fire
      expect(onCopyTsv).not.toHaveBeenCalled();
      expect(screen.queryByText("Copied")).not.toBeInTheDocument();

      // When clipboard succeeds, onCopyTsv fires with exact TSV
      writeText.mockResolvedValueOnce(undefined);
      await act(async () => {
        fireEvent.keyDown(cell12, { key: "c", ctrlKey: true });
        await Promise.resolve();
      });
      expect(onCopyTsv).toHaveBeenCalledTimes(1);
      expect(onCopyTsv).toHaveBeenCalledWith("Abeta Cloud\t10\nAbeta Systems\t25");

      fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
      expect(onExportCsv).toHaveBeenCalledTimes(1);
      const csv = onExportCsv.mock.calls[0]?.[0] as string;
      expect(csv).toContain('"Abeta Cloud","10"');
      expect(csv).not.toContain("LEAK_1");
      expect(csv).not.toContain("SECRET_1");
    } finally {
      document.execCommand = execOrig;
    }
  });

  it("isolates storageKey switches, clamps activeCell after filter shrink, opens accessible Columns popover with Escape return, and restores editable cell focus", async () => {
    const storage = createMemoryStorage();
    storage.store.set("sheet-a", JSON.stringify({ density: "compact" }));
    storage.store.set("sheet-b", JSON.stringify({ sizing: { name: 320 } }));

    const columns: ColumnDef<RowItem, unknown>[] = [
      { accessorKey: "name", header: "Name" },
      {
        accessorKey: "url",
        header: "URL",
        cell: ({ row }) => <EditableUrlCell value={row.original.url} onCommit={vi.fn()} ariaLabel={`URL ${row.original.id}`} />,
      },
    ];

    const { container, rerender } = render(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        storageKey="sheet-a"
        storageAdapter={storage}
      />
    );

    await waitFor(() => {
      expect(container.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute("data-density", "compact");
    });

    // Switch storageKey from sheet-a to sheet-b: must NOT overwrite sheet-b with compact
    rerender(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        storageKey="sheet-b"
        storageAdapter={storage}
      />
    );
    await waitFor(() => {
      expect(container.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute("data-density", "comfortable");
    });
    expect(storage.store.get("sheet-b")).toBe(JSON.stringify({ sizing: { name: 320 } }));

    // Click row 1, then filter down to 1 row => grid must retain a tabbable cell (tabIndex=0)
    const row1Cell = container.querySelector('td[data-row="1"][data-col="0"]') as HTMLTableCellElement;
    fireEvent.click(row1Cell);
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter rows" }), { target: { value: "Alpha" } });
    expect(container.querySelector('td[tabindex="0"]')).not.toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter rows" }), { target: { value: "" } });

    // Columns popover passes axe when open and Escape closes + refocuses trigger
    const colsBtn = screen.getByRole("button", { name: "Columns" });
    fireEvent.click(colsBtn);
    expect(container.querySelector('[data-slot="sheet-columns-menu"]')).toBeInTheDocument();
    const openAxe = await axe.run(container);
    expect(openAxe.violations).toEqual([]);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.querySelector('[data-slot="sheet-columns-menu"]')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(colsBtn);

    // EditableCodeCell handles stateful /g RegExp cleanly + Escape restores focus without committing on blur
    const onCodeCommit = vi.fn();
    const globalRegex = /^[A-Z0-9-]+$/g;
    render(<EditableCodeCell value="A-1" transform="uppercase" pattern={globalRegex} onCommit={onCodeCommit} ariaLabel="Stateful code" />);
    const trigger = screen.getByRole("button", { name: "Stateful code" });
    fireEvent.click(trigger);
    const input = screen.getByRole("textbox", { name: "Stateful code" });
    fireEvent.change(input, { target: { value: "B-2" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(onCodeCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Stateful code" }));

    // Commit twice with stateful /g regex
    fireEvent.click(screen.getByRole("button", { name: "Stateful code" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Stateful code" }), { target: { value: "C-3" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Stateful code" }), { key: "Enter" });
    expect(onCodeCommit).toHaveBeenCalledWith("C-3");

    fireEvent.click(screen.getByRole("button", { name: "Stateful code" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Stateful code" }), { target: { value: "D-4" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Stateful code" }), { key: "Enter" });
    expect(onCodeCommit).toHaveBeenCalledWith("D-4");
  });

  it("hardens EditableCells: no-op EditableDateCell blur/Enter, settledRef single-commit, readOnly exit, date .select() skip, 44px link target, and clean role=alert", () => {
    const onDate = vi.fn();
    const onText = vi.fn();
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, "select");

    try {
      const { rerender } = render(
        <div>
          <EditableDateCell
            valueIso="2026-05-10T10:30:00.000Z"
            timeZone="UTC"
            onCommit={onDate}
            ariaLabel="Midday date"
          />
          <EditableTextCell value="Initial" onCommit={onText} ariaLabel="Double commit guard" />
          <EditableUrlCell value="https://example.com" onCommit={vi.fn()} ariaLabel="Mobile url" />
        </div>
      );

      // EditableDateCell: clicking + blurring without changing value must NOT mutate midday timestamp, and must NOT call .select()
      selectSpy.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Midday date" }));
      const dateInput = screen.getByLabelText("Midday date");
      expect(selectSpy).not.toHaveBeenCalled();
      fireEvent.blur(dateInput);
      expect(onDate).not.toHaveBeenCalled();

      // Enter without change is also a no-op
      fireEvent.click(screen.getByRole("button", { name: "Midday date" }));
      fireEvent.keyDown(screen.getByLabelText("Midday date"), { key: "Enter" });
      expect(onDate).not.toHaveBeenCalled();

      // Enter followed immediately by blur must commit ONCE (settledRef)
      fireEvent.click(screen.getByRole("button", { name: "Double commit guard" }));
      const textInput = screen.getByRole("textbox", { name: "Double commit guard" });
      fireEvent.change(textInput, { target: { value: "Committed Once" } });
      fireEvent.keyDown(textInput, { key: "Enter" });
      fireEvent.blur(textInput);
      expect(onText).toHaveBeenCalledTimes(1);
      expect(onText).toHaveBeenCalledWith("Committed Once");

      // Turning readOnly=true while editing exits edit mode cleanly
      fireEvent.click(screen.getByRole("button", { name: "Double commit guard" }));
      expect(screen.getByRole("textbox", { name: "Double commit guard" })).toBeInTheDocument();
      rerender(
        <div>
          <EditableDateCell
            valueIso="2026-05-10T10:30:00.000Z"
            timeZone="UTC"
            onCommit={onDate}
            ariaLabel="Midday date"
          />
          <EditableTextCell value="Initial" readOnly onCommit={onText} ariaLabel="Double commit guard" />
          <EditableUrlCell value="https://example.com" onCommit={vi.fn()} ariaLabel="Mobile url" />
        </div>
      );
      expect(screen.queryByRole("textbox", { name: "Double commit guard" })).not.toBeInTheDocument();

      // EditableUrlCell external link has 44px mobile touch target and role="alert" omits redundant aria-live="polite"
      const externalLink = screen.getByRole("link", { name: /Open https:\/\/example\.com/i });
      expect(externalLink.className).toContain("min-h-11");
      expect(externalLink.className).toContain("min-w-11");

      fireEvent.click(screen.getByRole("button", { name: "Mobile url" }));
      const urlInput = screen.getByLabelText("Mobile url");
      fireEvent.change(urlInput, { target: { value: "not-a-url" } });
      fireEvent.keyDown(urlInput, { key: "Enter" });
      const alertEl = screen.getByRole("alert");
      expect(alertEl).not.toHaveAttribute("aria-live");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("hardens useSheetState against inline storageAdapter loops, defaultDensity wiping without storageKey, and initial mount removeItem", () => {
    const getItem = vi.fn(() => null);
    const setItem = vi.fn();
    const removeItem = vi.fn();

    // (a) Inline storageAdapter object on every render must NOT re-hydrate infinitely, and (c) mount must NOT call removeItem
    const { rerender } = renderHook(
      () =>
        useSheetState({
          storageKey: "inline-adapter-key",
          storageAdapter: { getItem, setItem, removeItem },
        })
    );
    rerender();
    rerender();
    expect(getItem).toHaveBeenCalledTimes(1);
    expect(removeItem).not.toHaveBeenCalled();

    // (b) Without storageKey, changing defaultDensity must preserve in-memory columnSizing
    const { result: memResult, rerender: memRerender } = renderHook(
      ({ density }: { density: "compact" | "comfortable" }) =>
        useSheetState({ defaultDensity: density }),
      { initialProps: { density: "comfortable" as "compact" | "comfortable" } }
    );
    act(() => {
      memResult.current.setColumnSizing({ name: 280 });
    });
    expect(memResult.current.columnSizing).toEqual({ name: 280 });

    memRerender({ density: "compact" });
    expect(memResult.current.columnSizing).toEqual({ name: 280 });
  });

  it("hardens SheetGrid/useSheetKeyboard: aria-multiselectable, insetInlineStart, RTL arrow inversion, native text selection on Ctrl+C, and memoized rows", () => {
    const onCopyTsv = vi.fn();
    let row0RenderCount = 0;
    let row2RenderCount = 0;
    const threeRows: RowItem[] = [
      ...SAMPLE_ROWS,
      {
        id: "r3",
        name: "Gamma Plan",
        sku: "SKU-003",
        amountMinor: 300000,
        dueIso: "2026-07-01T23:59:59.999Z",
        url: "https://example.com/gamma",
      },
    ];
    const columns: ColumnDef<RowItem, unknown>[] = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { pinned: "left" } satisfies DataSheetColumnMeta<RowItem>,
        cell: ({ row }) => {
          if (row.index === 0) row0RenderCount += 1;
          if (row.index === 2) row2RenderCount += 1;
          return <span>{row.original.name}</span>;
        },
      },
      { accessorKey: "sku", header: "SKU" },
    ];

    const { container } = render(
      <div dir="rtl">
        <DataSheet columns={columns} data={threeRows} getRowId={(r) => r.id} onCopyTsv={onCopyTsv} />
      </div>
    );

    // aria-multiselectable on role="grid" and CSS logical --sheet-pin / sm:start-(--sheet-pin) on pinned cell
    const grid = screen.getByRole("grid");
    expect(grid).toHaveAttribute("aria-multiselectable", "true");
    const pinnedCell = container.querySelector('td[data-pinned="left"]') as HTMLTableCellElement;
    expect(pinnedCell.style.getPropertyValue("--sheet-pin")).toBe("0px");
    expect(pinnedCell.style.insetInlineStart).toBe("");
    expect(pinnedCell.className).toContain("sm:start-(--sheet-pin)");

    // RTL ArrowLeft moves from col 0 -> col 1, ArrowRight moves back to col 0
    const cell00 = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLTableCellElement;
    const cell01 = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLTableCellElement;
    fireEvent.click(cell00);
    const row2BeforeNav = row2RenderCount;
    fireEvent.keyDown(cell00, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(cell01);
    fireEvent.keyDown(cell01, { key: "ArrowRight" });
    expect(document.activeElement).toBe(cell00);
    // Moving focus on row 0 must NOT re-render untouched row 2
    expect(row0RenderCount).toBeGreaterThan(1);
    expect(row2RenderCount).toBe(row2BeforeNav);

    // Native browser text selection must NOT be hijacked by Ctrl+C
    const selSpy = vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "Alpha",
    } as Selection);
    try {
      const evt = new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true });
      cell00.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
      expect(onCopyTsv).not.toHaveBeenCalled();
    } finally {
      selSpy.mockRestore();
    }
  });

  it("prevents ColumnVisibilityMenu clipping by keeping overflow-hidden off the root container and enforces WAI-ARIA single roving tab stop across EditableCells & SheetCheckbox", () => {
    const columns: ColumnDef<RowItem, unknown>[] = [
      {
        accessorKey: "name",
        header: "Name",
        meta: { editable: true },
        cell: ({ row }) => (
          <EditableTextCell
            value={row.original.name}
            onCommit={vi.fn()}
            ariaLabel={`Edit name ${row.original.id}`}
          />
        ),
      },
      {
        accessorKey: "url",
        header: "URL",
        meta: { editable: true },
        cell: ({ row }) => (
          <EditableUrlCell
            value={row.original.url}
            onCommit={vi.fn()}
            ariaLabel={`Edit url ${row.original.id}`}
          />
        ),
      },
    ];

    const { container } = render(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        enableRowSelection
      />
    );

    // Root container must NOT clip the ColumnVisibilityMenu dropdown
    const root = container.querySelector('[data-slot="data-sheet"]') as HTMLElement;
    expect(root.className).not.toContain("overflow-hidden");
    const scrollWrapper = container.querySelector('[data-slot="sheet-grid-scroll"]') as HTMLElement;
    expect(scrollWrapper.className).toContain("overflow-auto");

    // Open ColumnVisibilityMenu popover and verify it mounts inside the unclipped root
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    expect(container.querySelector('[data-slot="sheet-columns-menu"]')).toBeInTheDocument();

    // WAI-ARIA roving tabindex: initially only (0,0) gridcell has tabindex="0";
    // ALL body CellDisplayTriggers, URL links, and row SheetCheckboxes have tabindex="-1"
    const tbody = container.querySelector("tbody") as HTMLElement;
    const initialTabbables = Array.from(tbody.querySelectorAll('[tabindex="0"]'));
    expect(initialTabbables).toHaveLength(1);
    expect(initialTabbables[0]?.tagName).toBe("TD");

    const editTriggers = Array.from(tbody.querySelectorAll('[data-sheet-edit-trigger="true"]'));
    expect(editTriggers.length).toBeGreaterThanOrEqual(4);
    for (const btn of editTriggers) {
      expect(btn).toHaveAttribute("tabindex", "-1");
    }

    const rowCheckboxes = Array.from(tbody.querySelectorAll('input[type="checkbox"]'));
    expect(rowCheckboxes).toHaveLength(2);
    for (const cb of rowCheckboxes) {
      expect(cb).toHaveAttribute("tabindex", "-1");
    }

    // Header select-all checkbox stays naturally tabbable (not -1)
    const headerCheckbox = container.querySelector('thead input[type="checkbox"]') as HTMLInputElement;
    expect(headerCheckbox).not.toHaveAttribute("tabindex", "-1");

    // Activating cell (1, 1) makes ONLY that cell's trigger tabIndex=0 while all other rows/cols stay -1
    const cell11 = container.querySelector('td[data-row="1"][data-col="1"]') as HTMLTableCellElement;
    fireEvent.click(cell11);
    const activeTrigger = cell11.querySelector('[data-sheet-edit-trigger="true"]');
    expect(activeTrigger).toHaveAttribute("tabindex", "0");

    const inactiveTriggers = editTriggers.filter((el) => el !== activeTrigger);
    for (const btn of inactiveTriggers) {
      expect(btn).toHaveAttribute("tabindex", "-1");
    }
  });

  it("supports independent enableCopy, enableExport, and enableDensityToggle toolbar controls, hides empty toolbar while keeping live region, and preserves forced-colors outlines", () => {
    const columns: ColumnDef<RowItem, unknown>[] = [
      { accessorKey: "name", header: "Name" },
      { accessorKey: "sku", header: "SKU" },
    ];

    // 1. Default: Copy TSV, Export CSV, and Density toggle are all visible
    const { container, rerender } = render(
      <DataSheet columns={columns} data={SAMPLE_ROWS} getRowId={(r) => r.id} />
    );
    expect(screen.getByRole("button", { name: "Copy TSV" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
    const densityBtn = screen.getByRole("button", { name: /Toggle row density/i });
    expect(densityBtn).toHaveAttribute("aria-pressed", "false");
    expect(densityBtn.getAttribute("aria-label")).toContain("Comfortable");

    // Search input uses forced-colors-safe transparent outline instead of outline-none
    const searchInput = screen.getByRole("searchbox", { name: "Filter rows" });
    expect(searchInput.className).toContain("focus-visible:outline-2");
    expect(searchInput.className).toContain("focus-visible:outline-transparent");
    expect(searchInput.className).not.toContain("focus-visible:outline-none");

    // Trigger layout override and check Reset layout button forced-colors focus styling
    fireEvent.click(densityBtn);
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    const resetBtn = screen.getByRole("button", { name: "Reset layout" });
    expect(resetBtn.className).toContain("focus-visible:outline-2");
    expect(resetBtn.className).toContain("focus-visible:outline-transparent");
    expect(resetBtn.className).toContain("focus-visible:ring-2");

    // 2. Legacy enableExport={false} (enableCopy omitted) hides BOTH Copy TSV and Export CSV
    rerender(
      <DataSheet columns={columns} data={SAMPLE_ROWS} getRowId={(r) => r.id} enableExport={false} />
    );
    expect(screen.queryByRole("button", { name: "Copy TSV" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Toggle row density/i })).toBeInTheDocument();

    // 3. enableExport={false} + enableCopy={true}: shows Copy TSV only
    rerender(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        enableExport={false}
        enableCopy={true}
      />
    );
    expect(screen.getByRole("button", { name: "Copy TSV" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();

    // 4. enableExport={true} + enableCopy={false} + enableDensityToggle={false}
    rerender(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        enableExport={true}
        enableCopy={false}
        enableDensityToggle={false}
      />
    );
    expect(screen.queryByRole("button", { name: "Copy TSV" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Toggle row density/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Columns" })).toBeInTheDocument();

    // 5. All toolbar controls disabled -> visual [data-slot="sheet-toolbar"] is omitted while sr-only live region remains mounted
    rerender(
      <DataSheet
        columns={columns}
        data={SAMPLE_ROWS}
        getRowId={(r) => r.id}
        enableSearch={false}
        enableExport={false}
        enableCopy={false}
        enableDensityToggle={false}
        enableColumnVisibility={false}
      />
    );
    expect(container.querySelector('[data-slot="sheet-toolbar"]')).toBeNull();
    expect(container.querySelector('span[role="status"][aria-live="polite"]')).toBeInTheDocument();
  });
});

import * as React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import axe from "axe-core";
import {
  DataSheet,
  EditableCodeCell,
  EditableDateCell,
  EditableMediaUrlCell,
  EditableMoneyCell,
  EditableTextCell,
  EditableUrlCell,
  computeFilledColumnWidths,
  createSheetColumns,
  defineSheetColumn,
  extractSheetMatrix,
  exportSheetCsv,
  copySheetTsv,
  type DataSheetColumnMeta,
  type SheetColumn,
  type SheetStorageAdapter,
} from "../index";

interface DealRow {
  id: string;
  name: string;
  code: string;
  priority: "low" | "medium" | "high" | "critical";
  amountMinor: number;
  notes: string;
  locked?: boolean;
}

const PRIORITY_RANK = new Map<DealRow["priority"], number>([
  ["critical", 1],
  ["high", 2],
  ["medium", 3],
  ["low", 4],
]);

const DEAL_ROWS: DealRow[] = [
  { id: "d1", name: "Core Gateway", code: "gw-1", priority: "low", amountMinor: 10000, notes: "Internal A" },
  { id: "d2", name: "Billing Engine", code: "be-2", priority: "critical", amountMinor: 25000, notes: "Internal B" },
  { id: "d3", name: "Legacy Sync", code: "ls-3", priority: "high", amountMinor: 15000, notes: "Internal C", locked: true },
  { id: "d4", name: "Search Index", code: "si-4", priority: "medium", amountMinor: 30000, notes: "Internal D" },
  { id: "d5", name: "Edge Cache", code: "ec-5", priority: "high", amountMinor: 20000, notes: "Internal E" },
];

function createMemoryStorage(): SheetStorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("DataSheet column visibility defaults (defaultVisible & defaultVisibility)", () => {
  it("hides columns with SheetColumn.defaultVisible=false on first load, preserves persisted overrides, and resets cleanly", async () => {
    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({ accessor: "name", header: "Name" }),
      defineSheetColumn<DealRow, "code">({ accessor: "code", header: "Code" }),
      defineSheetColumn<DealRow, "notes">({
        accessor: "notes",
        header: "Internal Notes",
        defaultVisible: false,
      }),
    ]);

    const storage = createMemoryStorage();
    const { container, unmount } = render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        storageKey="vis-defaults"
        storageAdapter={storage}
      />
    );

    // Hidden by default on first load
    expect(screen.queryByText("Internal Notes")).not.toBeInTheDocument();
    expect(screen.queryByText("Internal A")).not.toBeInTheDocument();

    // Columns trigger carries aria-haspopup="dialog" and opens dialog popover with no Reset layout button yet
    const colsBtn = screen.getByRole("button", { name: "Columns" });
    expect(colsBtn).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(colsBtn);
    const dialog = screen.getByRole("dialog", { name: "Columns" });
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset layout" })).not.toBeInTheDocument();

    const openAxe = await axe.run(container);
    expect(openAxe.violations).toEqual([]);

    // User toggles hidden column visible -> persisted override saved
    const notesToggle = screen.getByLabelText("Internal Notes");
    expect(notesToggle).not.toBeChecked();
    fireEvent.click(notesToggle);
    expect(screen.getByText("Internal A")).toBeInTheDocument();

    await waitFor(() => {
      const saved = JSON.parse(storage.store.get("vis-defaults") ?? "{}") as {
        visibility?: Record<string, boolean>;
      };
      expect(saved.visibility).toEqual({ notes: true });
    });

    // Reset layout restores default-hidden state and clears storage
    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(screen.queryByText("Internal A")).not.toBeInTheDocument();
    expect(storage.store.has("vis-defaults")).toBe(false);
    unmount();

    // Persisted user override overrides defaultVisible=false on subsequent mount
    storage.setItem("vis-defaults", JSON.stringify({ v: 1, visibility: { notes: true } }));
    render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        storageKey="vis-defaults"
        storageAdapter={storage}
      />
    );
    await waitFor(() => {
      expect(screen.getByText("Internal A")).toBeInTheDocument();
    });
  });

  it("supports DataSheetProps.defaultVisibility overriding column defaults and hydrates SSR cleanly", async () => {
    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({ accessor: "name", header: "Name" }),
      defineSheetColumn<DealRow, "code">({ accessor: "code", header: "Code", defaultVisible: false }),
      defineSheetColumn<DealRow, "notes">({ accessor: "notes", header: "Notes" }),
    ]);

    const tree = (
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        defaultVisibility={{ code: true, notes: false }}
      />
    );

    const html = renderToString(tree);
    expect(html).toContain("gw-1");
    expect(html).not.toContain("Internal A");

    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a));
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, tree, { onRecoverableError: (e) => void errors.push(e) });
    });
    expect(errors).toEqual([]);
    spy.mockRestore();
    act(() => root?.unmount());
    host.remove();
  });
});

describe("DataSheet proportional container fill (fillWidth)", () => {
  it("computeFilledColumnWidths scales unlocked columns proportionally, preserves locked/resized columns, and respects min/max", () => {
    // 1. Proportional fill with locked checkbox + 2 flex columns (100 + 200 -> 1000 container)
    const filled = computeFilledColumnWidths(
      [
        { id: "__sheet_select__", baseSize: 48, minSize: 44, maxSize: 56, locked: true },
        { id: "a", baseSize: 100, minSize: 80, locked: false },
        { id: "b", baseSize: 200, minSize: 100, locked: false },
      ],
      948
    );
    expect(filled.get("__sheet_select__")).toBe(48);
    expect(filled.get("a")).toBe(300);
    expect(filled.get("b")).toBe(600);

    // 2. Preserves manually resized locked column while scaling remaining flex columns
    const withResized = computeFilledColumnWidths(
      [
        { id: "a", baseSize: 180, minSize: 80, locked: true },
        { id: "b", baseSize: 100, minSize: 80, locked: false },
        { id: "c", baseSize: 100, minSize: 80, locked: false },
      ],
      680
    );
    expect(withResized.get("a")).toBe(180);
    expect(withResized.get("b")).toBe(250);
    expect(withResized.get("c")).toBe(250);

    // 3. Respects explicit maxSize and redistributes overflow to uncapped columns
    const withMax = computeFilledColumnWidths(
      [
        { id: "a", baseSize: 100, minSize: 80, maxSize: 150, locked: false },
        { id: "b", baseSize: 100, minSize: 80, locked: false },
      ],
      600
    );
    expect(withMax.get("a")).toBe(150);
    expect(withMax.get("b")).toBe(450);

    // 4. Never shrinks below base/minSize when container is narrower than total base width
    const narrow = computeFilledColumnWidths(
      [
        { id: "a", baseSize: 100, minSize: 120, locked: false },
        { id: "b", baseSize: 200, minSize: 150, locked: false },
      ],
      250
    );
    expect(narrow.get("a")).toBe(120);
    expect(narrow.get("b")).toBe(200);

    // 5. All columns locked -> preserves exact user widths
    const allLocked = computeFilledColumnWidths(
      [
        { id: "a", baseSize: 120, minSize: 60, locked: true },
        { id: "b", baseSize: 180, minSize: 60, locked: true },
      ],
      900
    );
    expect(allLocked.get("a")).toBe(120);
    expect(allLocked.get("b")).toBe(180);
  });

  it("scales DataSheet columns via ResizeObserver when fillWidth=true, updates pinned offsets, and stays SSR-safe without ResizeObserver", async () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const disconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe() {
        // Observed
      }
      unobserve() {
        // Unobserved
      }
      disconnect = disconnect;
    }

    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({ accessor: "name", header: "Name", width: 100, pin: "left" }),
      defineSheetColumn<DealRow, "code">({ accessor: "code", header: "Code", width: 100, pin: "left" }),
      defineSheetColumn<DealRow, "notes">({ accessor: "notes", header: "Notes", width: 200 }),
    ]);

    const { container, unmount } = render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        fillWidth
      />
    );

    expect(container.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute(
      "data-fill-width",
      "true"
    );

    await act(async () => {
      observerCallback?.(
        [{ contentRect: { width: 800 } } as ResizeObserverEntry],
        {} as ResizeObserver
      );
    });

    const headers = container.querySelectorAll("thead th");
    expect((headers[0] as HTMLElement).style.width).toBe("200px");
    expect((headers[1] as HTMLElement).style.width).toBe("200px");
    expect((headers[2] as HTMLElement).style.width).toBe("400px");
    // Second pinned header binds scaled offset via --sheet-pin (applied only at sm:+ via sm:start-(--sheet-pin) so mobile `relative` headers never shift)
    expect((headers[1] as HTMLElement).style.getPropertyValue("--sheet-pin")).toBe("200px");
    expect((headers[1] as HTMLElement).style.insetInlineStart).toBe("");
    expect((headers[1] as HTMLElement).className).toContain("sm:start-(--sheet-pin)");
    expect((container.querySelector("table") as HTMLElement).style.minWidth).toBe("800px");

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);

    // Works cleanly without ResizeObserver (SSR/legacy browser guard)
    vi.stubGlobal("ResizeObserver", undefined);
    const { container: noRoContainer } = render(
      <DataSheet columns={cols} data={DEAL_ROWS.slice(0, 1)} getRowId={(r) => r.id} fillWidth />
    );
    expect(noRoContainer.querySelector("table")).toBeInTheDocument();
  });
});

describe("DataSheet export enhancements (excludeFromExport, footerExport, selection-scoped export)", () => {
  it("omits excludeFromExport columns and appends CWE-1236-safe footerExport rows in CSV and TSV", async () => {
    const rows = DEAL_ROWS.slice(0, 2);
    const exportCols = [
      { id: "name", header: "Name", getValue: (r: DealRow) => r.name, footerExport: "Total" },
      {
        id: "amount",
        header: "Amount",
        getValue: (r: DealRow) => r.amountMinor / 100,
        footerExport: (rs: readonly DealRow[]) =>
          `=SUM(${rs.reduce((s, r) => s + r.amountMinor, 0) / 100})`,
      },
      {
        id: "actions",
        header: "Actions",
        getValue: () => "Edit",
        excludeFromExport: true,
        footerExport: "Ignored",
      },
    ];

    const { headers, matrix } = extractSheetMatrix(rows, exportCols);
    expect(headers).toEqual(["Name", "Amount"]);
    expect(matrix).toEqual([
      ["Core Gateway", 100],
      ["Billing Engine", 250],
      ["Total", "=SUM(350)"],
    ]);

    const { csv } = exportSheetCsv("deals.csv", rows, exportCols);
    expect(csv).not.toContain("Actions");
    expect(csv).not.toContain("Ignored");
    // CWE-1236 neutralization on footerExport formula trigger
    expect(csv).toContain('"Total","\'=SUM(350)"');

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const { tsv, copied } = await copySheetTsv(rows, exportCols);
    expect(copied).toBe(true);
    expect(tsv).toBe("Name\tAmount\nCore Gateway\t100\nBilling Engine\t250\nTotal\t'=SUM(350)");
  });

  it("scopes toolbar Export CSV and Copy TSV to selectedRows with count indicators and excludes excludeFromExport columns", async () => {
    const onExportCsv = vi.fn();
    const onCopyTsv = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({
        accessor: "name",
        header: "Name",
        footerExport: "Summary",
      }),
      defineSheetColumn<DealRow, "amountMinor">({
        accessor: "amountMinor",
        header: "Amount",
        exportValue: (r) => r.amountMinor / 100,
        footerExport: (rs) => String(rs.reduce((sum, r) => sum + r.amountMinor, 0) / 100),
      }),
      defineSheetColumn<DealRow>({
        id: "actions",
        header: "Actions",
        excludeFromExport: true,
        render: () => <button type="button">Inspect</button>,
      }),
    ]);

    render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 3)}
        getRowId={(r) => r.id}
        selection
        onExportCsv={onExportCsv}
        onCopyTsv={onCopyTsv}
      />
    );

    // Unselected -> scope="all"
    const exportAllBtn = screen.getByRole("button", { name: "Export CSV" });
    expect(exportAllBtn).toHaveAttribute("data-export-scope", "all");
    fireEvent.click(exportAllBtn);
    expect(onExportCsv.mock.calls[0]?.[0]).toContain('"Core Gateway","100"');
    expect(onExportCsv.mock.calls[0]?.[0]).toContain('"Legacy Sync","150"');
    expect(onExportCsv.mock.calls[0]?.[0]).toContain('"Summary","500"');
    expect(onExportCsv.mock.calls[0]?.[0]).not.toContain("Actions");

    // Select 2 rows -> buttons update to Export CSV (2) / Copy TSV (2) and export ONLY those 2 rows
    fireEvent.click(screen.getByLabelText("Select row 1"));
    fireEvent.click(screen.getByLabelText("Select row 2"));

    const exportSelectedBtn = screen.getByRole("button", { name: "Export CSV (2)" });
    const copySelectedBtn = screen.getByRole("button", { name: "Copy TSV (2)" });
    expect(exportSelectedBtn).toHaveAttribute("data-export-scope", "selected");
    expect(copySelectedBtn).toHaveAttribute("data-export-scope", "selected");

    fireEvent.click(exportSelectedBtn);
    const selectedCsv = onExportCsv.mock.calls[1]?.[0] as string;
    expect(selectedCsv).toContain('"Core Gateway","100"');
    expect(selectedCsv).toContain('"Billing Engine","250"');
    expect(selectedCsv).not.toContain("Legacy Sync");
    expect(selectedCsv).toContain('"Summary","350"');

    await act(async () => {
      fireEvent.click(copySelectedBtn);
      await Promise.resolve();
    });
    expect(onCopyTsv).toHaveBeenCalledWith(
      "Name\tAmount\nCore Gateway\t100\nBilling Engine\t250\nSummary\t350"
    );
  });
});

describe("DataSheet selection & sorting enhancements (isRowSelectable, Shift+Click checkboxes, sortValue, headerTitle, className)", () => {
  it("disables non-selectable row checkboxes, excludes them from Select-All & Shift+Click ranges, and toggles Shift+Click ranges in sorted order", () => {
    const onSelectionChange = vi.fn();
    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({
        accessor: "name",
        header: "Deal Name",
        headerTitle: "Full deal title",
        headerClassName: "tracking-wide",
        className: "font-medium",
        sortable: true,
      }),
      defineSheetColumn<DealRow>({
        id: "priorityRank",
        header: "Priority",
        sortValue: (row) => PRIORITY_RANK.get(row.priority) ?? 99,
        render: (_, row) => <span>{row.priority}</span>,
      }),
    ]);

    const { container } = render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS}
        getRowId={(r) => r.id}
        selection={{ onChange: onSelectionChange }}
        isRowSelectable={(row) => !row.locked}
      />
    );

    // Header title, headerClassName, and cell className
    const nameHeader = container.querySelectorAll("thead th")[1] as HTMLElement;
    expect(nameHeader).toHaveAttribute("title", "Full deal title");
    expect(nameHeader.className).toContain("tracking-wide");
    const firstNameCell = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLElement;
    expect(firstNameCell.className).toContain("font-medium");

    // Row 3 (d3, locked=true) checkbox is disabled
    const row3Checkbox = screen.getByLabelText("Select row 3") as HTMLInputElement;
    expect(row3Checkbox).toBeDisabled();

    // Select-All selects only selectable rows (4 of 5) and marks header checked
    const selectAll = screen.getByLabelText("Select all rows") as HTMLInputElement;
    fireEvent.click(selectAll);
    expect(screen.getByText("4 selected")).toBeInTheDocument();
    expect(row3Checkbox).not.toBeChecked();
    expect(selectAll).toBeChecked();

    // Deselect all
    fireEvent.click(selectAll);
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    // Shift+Click range from row 1 -> row 4 selects d1, d2, d4 while skipping locked d3
    fireEvent.click(screen.getByLabelText("Select row 1"));
    fireEvent.click(screen.getByLabelText("Select row 4"), { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.getByLabelText("Select row 1")).toBeChecked();
    expect(screen.getByLabelText("Select row 2")).toBeChecked();
    expect(screen.getByLabelText("Select row 3")).not.toBeChecked();
    expect(screen.getByLabelText("Select row 4")).toBeChecked();
    expect(screen.getByLabelText("Select row 5")).not.toBeChecked();

    // Shift+Click range unselection: click row 4 to uncheck, then Shift+Click row 1 to uncheck range
    fireEvent.click(screen.getByLabelText("Select row 4"));
    fireEvent.click(screen.getByLabelText("Select row 1"), { shiftKey: true });
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    // Sort by display-only column using sortValue (critical -> high -> high -> medium -> low)
    fireEvent.click(screen.getByRole("button", { name: "Priority" }));
    const sortedNames = Array.from(container.querySelectorAll('tbody tr td[data-col="1"]')).map(
      (td) => td.textContent
    );
    expect(sortedNames[0]).toBe("Billing Engine"); // critical
    expect(sortedNames[4]).toBe("Core Gateway"); // low

    // Shift+Click in sorted display order: click displayed row 0 (Billing Engine), Shift+Click displayed row 2
    const displayedCheckboxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')
    );
    fireEvent.click(displayedCheckboxes[0] as HTMLInputElement);
    fireEvent.click(displayedCheckboxes[2] as HTMLInputElement, { shiftKey: true });
    // Displayed rows 0 (d2), 1 (d3 locked -> skipped), 2 (d5) => 2 selected!
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("disables Select-All when no rows are selectable and supports meta.sortValue on raw ColumnDef", () => {
    const rawCols: ColumnDef<DealRow, unknown>[] = [
      {
        id: "rank",
        header: "Rank",
        meta: {
          sortValue: (row) => (row.id === "d1" ? null : row.amountMinor),
        } satisfies DataSheetColumnMeta<DealRow>,
        cell: ({ row }) => <span>{row.original.name}</span>,
      },
    ];

    const { container } = render(
      <DataSheet
        columns={rawCols}
        data={DEAL_ROWS.slice(0, 3)}
        getRowId={(r) => r.id}
        selection
        isRowSelectable={() => false}
      />
    );

    const selectAll = screen.getByLabelText("Select all rows") as HTMLInputElement;
    expect(selectAll).toBeDisabled();

    // Raw ColumnDef with meta.sortValue sorts ascending with null sorted last
    fireEvent.click(screen.getByRole("button", { name: "Rank" }));
    const order = Array.from(container.querySelectorAll('tbody tr td[data-col="1"]')).map(
      (el) => el.textContent
    );
    expect(order).toEqual(["Legacy Sync", "Billing Engine", "Core Gateway"]);
  });
});

describe("DataSheet async states & layout slots (loading, skeletonRows, error, onRetry, empty, toolbarLeft, rowClassName)", () => {
  const baseCols: SheetColumn<DealRow>[] = [
    { accessor: "name", header: "Name", footer: (rows) => `${rows.length} deals` },
    { accessor: "code", header: "Code" },
  ];

  it("renders accessible skeletonRows while loading, error + retry button, custom empty slot, toolbarLeft, and rowClassName with zero axe violations", async () => {
    const onRetry = vi.fn();
    const cols = createSheetColumns(baseCols);

    // 1. Loading state
    const { container, rerender } = render(
      <DataSheet
        columns={cols}
        data={[]}
        loading
        skeletonRows={4}
        toolbarLeft={<span data-testid="left-slot">Active Queue</span>}
        caption="Deals Grid"
      />
    );

    expect(screen.getByTestId("left-slot")).toHaveTextContent("Active Queue");
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    expect(container.querySelectorAll('[data-slot="sheet-skeleton-row"]')).toHaveLength(4);
    expect(container.querySelector('[data-slot="sheet-totals-footer"]')).toBeNull();
    expect((await axe.run(container)).violations).toEqual([]);

    // 2. Error state with retry
    rerender(
      <DataSheet
        columns={cols}
        data={[]}
        error="Failed to load deals from server"
        onRetry={onRetry}
        toolbarLeft={<span data-testid="left-slot">Active Queue</span>}
        caption="Deals Grid"
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to load deals from server");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect((await axe.run(container)).violations).toEqual([]);

    // 3. Custom empty state (when unfiltered) vs noMatchingRows (when filtered)
    rerender(
      <DataSheet
        columns={cols}
        data={[]}
        empty={<div data-testid="custom-empty">Create your first deal</div>}
        caption="Deals Grid"
      />
    );
    expect(screen.getByTestId("custom-empty")).toHaveTextContent("Create your first deal");
    expect((await axe.run(container)).violations).toEqual([]);

    // 4. Data with rowClassName callback & filter empty message
    rerender(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        empty={<div data-testid="custom-empty">Create your first deal</div>}
        rowClassName={(row) => (row.priority === "critical" ? "font-semibold" : undefined)}
        caption="Deals Grid"
      />
    );
    const bodyRows = container.querySelectorAll("tbody tr");
    expect(bodyRows[0]?.className).not.toContain("font-semibold");
    expect(bodyRows[1]?.className).toContain("font-semibold");

    fireEvent.change(screen.getByRole("searchbox", { name: "Filter rows" }), {
      target: { value: "nonexistent-query" },
    });
    expect(screen.getByText("No rows match your current filter.")).toBeInTheDocument();
    expect(screen.queryByTestId("custom-empty")).not.toBeInTheDocument();
  });
});

describe("Enhanced Editable*Cell primitives (saving, error, commitMode=explicit, date fallback/overdue, linkLabel, EditableCodeCell, EditableMediaUrlCell)", () => {
  it("supports saving (aria-busy + spinner + edit guard), external error (role=alert), and explicit Save/Cancel commitMode", async () => {
    const onTextCommit = vi.fn();
    const onMoneyCommit = vi.fn();

    const { container } = render(
      <div>
        <EditableTextCell
          value="Draft Title"
          commitMode="explicit"
          onCommit={onTextCommit}
          ariaLabel="Explicit text"
        />
        <EditableTextCell
          value="Saving Title"
          saving
          onCommit={vi.fn()}
          ariaLabel="Saving text"
        />
        <EditableMoneyCell
          valueMinor={1500}
          error="Exceeds budget cap"
          onCommit={onMoneyCommit}
          ariaLabel="Budget cell"
        />
      </div>
    );

    // saving=true sets aria-busy="true", renders spinner, and blocks edit mode
    const savingBtn = screen.getByRole("button", { name: "Saving text" });
    expect(savingBtn).toHaveAttribute("aria-busy", "true");
    expect(savingBtn.querySelector("svg")).not.toBeNull();
    fireEvent.click(savingBtn);
    expect(screen.queryByRole("textbox", { name: "Saving text" })).not.toBeInTheDocument();

    // External error displays role="alert" without redundant aria-live in display mode
    const alertEl = screen.getByRole("alert");
    expect(alertEl).toHaveTextContent("Exceeds budget cap");
    expect(alertEl).not.toHaveAttribute("aria-live");

    // commitMode="explicit": blur does NOT commit; Save button commits; Cancel button discards
    fireEvent.click(screen.getByRole("button", { name: "Explicit text" }));
    const input = screen.getByRole("textbox", { name: "Explicit text" });
    fireEvent.change(input, { target: { value: "Changed Once" } });
    fireEvent.blur(input);
    expect(onTextCommit).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Explicit text" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onTextCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Explicit text" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Explicit text" }));
    const input2 = screen.getByRole("textbox", { name: "Explicit text" });
    fireEvent.change(input2, { target: { value: "Saved Explicitly" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onTextCommit).toHaveBeenCalledWith("Saved Explicitly");

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("supports EditableDateCell fallbackIso + overdue badge, EditableUrlCell linkLabel, EditableCodeCell uppercase monospace default, and EditableMediaUrlCell", async () => {
    const onDate = vi.fn();
    const onCode = vi.fn();
    const onMedia = vi.fn();

    const { container } = render(
      <div>
        <EditableDateCell
          valueIso={null}
          fallbackIso="2026-04-01T23:59:59.999Z"
          overdue
          overdueLabel="Past due"
          timeZone="UTC"
          onCommit={onDate}
          ariaLabel="Due date"
        />
        <EditableUrlCell
          value="https://example.com/docs/invoice-42.pdf"
          linkLabel="View Invoice PDF"
          onCommit={vi.fn()}
          ariaLabel="Invoice link"
        />
        <EditableUrlCell
          value="https://example.com/docs/readonly.pdf"
          linkLabel="Download Contract"
          readOnly
          onCommit={vi.fn()}
          ariaLabel="Contract link"
        />
        <EditableCodeCell
          value="ab-12"
          onCommit={onCode}
          ariaLabel="Promo code"
        />
        <EditableMediaUrlCell
          value="https://cdn.example.com/images/banner.png"
          allowedHosts={["cdn.example.com"]}
          linkLabel="Hero banner"
          previewAlt="Hero banner thumbnail"
          onCommit={onMedia}
          ariaLabel="Banner image"
        />
        <EditableMediaUrlCell
          value="https://cdn.example.com/blocked.png"
          allowedHosts={[]}
          onCommit={vi.fn()}
          ariaLabel="Blocked media"
        />
      </div>
    );

    // EditableDateCell fallbackIso + overdue badge + blur no-op
    const dateBtn = screen.getByRole("button", { name: "Due date" });
    expect(dateBtn).toHaveAttribute("data-fallback", "true");
    expect(dateBtn).toHaveTextContent("2026-04-01");
    expect(dateBtn).toHaveTextContent("Past due");
    fireEvent.click(dateBtn);
    fireEvent.blur(screen.getByLabelText("Due date"));
    expect(onDate).not.toHaveBeenCalled();

    // EditableUrlCell linkLabel replaces raw URL in both editable and readOnly modes
    expect(screen.getByRole("button", { name: "Invoice link" })).toHaveTextContent("View Invoice PDF");
    expect(screen.queryByText("https://example.com/docs/invoice-42.pdf")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Invoice PDF" })).toHaveAttribute(
      "href",
      "https://example.com/docs/invoice-42.pdf"
    );
    expect(screen.getByRole("link", { name: "Download Contract" })).toHaveAttribute(
      "href",
      "https://example.com/docs/readonly.pdf"
    );

    // EditableCodeCell defaults to uppercase monospace
    const codeBtn = screen.getByRole("button", { name: "Promo code" });
    expect(codeBtn.className).toContain("font-mono");
    expect(codeBtn.className).toContain("uppercase");
    fireEvent.click(codeBtn);
    const codeInput = screen.getByRole("textbox", { name: "Promo code" });
    fireEvent.change(codeInput, { target: { value: "xyz-99" } });
    fireEvent.keyDown(codeInput, { key: "Enter" });
    expect(onCode).toHaveBeenCalledWith("XYZ-99");

    // EditableMediaUrlCell renders safe preview img, handles image load error fallback, validates URL, and fails closed on allowedHosts=[]
    const previewImg = screen.getByAltText("Hero banner thumbnail") as HTMLImageElement;
    expect(previewImg).toHaveAttribute("src", "https://cdn.example.com/images/banner.png");
    expect(previewImg).toHaveAttribute("referrerpolicy", "no-referrer");
    fireEvent.error(previewImg);
    expect(container.querySelector('[data-slot="editable-media-fallback"]')).toBeInTheDocument();

    // Reject disallowed host & accept allowlisted host
    fireEvent.click(screen.getByRole("button", { name: "Banner image" }));
    const mediaInput = screen.getByLabelText("Banner image");
    fireEvent.change(mediaInput, { target: { value: "https://evil.example.org/x.png" } });
    fireEvent.keyDown(mediaInput, { key: "Enter" });
    expect(onMedia).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(mediaInput, { target: { value: "https://cdn.example.com/images/v2.png" } });
    fireEvent.keyDown(mediaInput, { key: "Enter" });
    expect(onMedia).toHaveBeenCalledWith("https://cdn.example.com/images/v2.png");

    // allowedHosts=[] fails closed: no preview img and no external link
    expect(screen.queryByRole("link", { name: /blocked\.png/i })).not.toBeInTheDocument();

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("handles async onCommit rejection with draft rollback/alert, readOnly while saving, and >=44px mobile explicit buttons", async () => {
    let rejectSave!: (err: Error) => void;
    const asyncCommit = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSave = reject;
        })
    );

    render(
      <EditableTextCell
        value="Original Value"
        commitMode="explicit"
        onCommit={asyncCommit}
        ariaLabel="Async text"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Async text" }));
    const input = screen.getByRole("textbox", { name: "Async text" }) as HTMLInputElement;
    const saveBtn = screen.getByRole("button", { name: "Save" });
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(saveBtn.className).toContain("min-h-11");
    expect(cancelBtn.className).toContain("min-h-11");

    fireEvent.change(input, { target: { value: "Updated Draft" } });
    fireEvent.click(saveBtn);

    // While async promise is pending, input stays open in readOnly + aria-busy state
    expect(input).toHaveAttribute("aria-busy", "true");
    expect(input.readOnly).toBe(true);

    await act(async () => {
      rejectSave(new Error("Version conflict on server"));
      await Promise.resolve();
    });

    // Rejected promise preserves user draft in edit mode and renders role="alert"
    expect(screen.getByRole("textbox", { name: "Async text" })).toHaveValue("Updated Draft");
    expect(screen.getByRole("alert")).toHaveTextContent("Version conflict on server");
  });

  it("supports keyboard Shift+Space range selection, deleted anchor fallback, aria-selected on tr, sorted selected export, fillWidth maxSize width binding, NaN skeletonRows, and dynamic defaultVisible", async () => {
    const onExportCsv = vi.fn();
    let observerCallback: ResizeObserverCallback | null = null;
    class StubRO {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubRO);

    const cols = createSheetColumns<DealRow>([
      defineSheetColumn<DealRow, "name">({
        accessor: "name",
        header: "Name",
        width: 100,
        maxWidth: 140,
        pin: "left",
        sortable: true,
        footerExport: "\t=CMD|' /C calc'!A0",
      }),
      defineSheetColumn<DealRow, "code">({
        accessor: "code",
        header: "Code",
        width: 100,
        maxWidth: 140,
        footerExport: "\r+1+1",
      }),
    ]);

    const { container, rerender } = render(
      <DataSheet
        columns={cols}
        data={DEAL_ROWS}
        getRowId={(r) => r.id}
        selection
        isRowSelectable={(r) => !r.locked}
        fillWidth
        onExportCsv={onExportCsv}
      />
    );

    // fillWidth with all columns capped at maxWidth=140 (+ 48px selection col = 328px) must bind explicit width (not w-full)
    await act(async () => {
      observerCallback?.(
        [{ contentRect: { width: 1000 } } as ResizeObserverEntry],
        {} as ResizeObserver
      );
    });
    const table = container.querySelector("table") as HTMLElement;
    expect(table.style.width).toBe("328px");
    expect(table.className).not.toContain("w-full");

    // Keyboard Space on row 0 cell -> Shift+Space on row 3 cell selects range [0..3] skipping locked row 2
    const row0Cell = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLElement;
    const row3Cell = container.querySelector('td[data-row="3"][data-col="1"]') as HTMLElement;
    fireEvent.keyDown(row0Cell, { key: " " });
    fireEvent.keyDown(row3Cell, { key: " ", shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    const tr0 = container.querySelectorAll("tbody tr")[0] as HTMLElement;
    expect(tr0).toHaveAttribute("aria-selected", "true");

    // Sort Name descending -> Export CSV exports selected rows in sorted display order and neutralizes \t / \r footer formulas
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Export CSV (3)" }));
    const csv = onExportCsv.mock.calls[0]?.[0] as string;
    const idxSearch = csv.indexOf("Search Index");
    const idxCore = csv.indexOf("Core Gateway");
    const idxBilling = csv.indexOf("Billing Engine");
    expect(idxSearch).toBeGreaterThan(-1);
    expect(idxSearch).toBeLessThan(idxCore);
    expect(idxCore).toBeLessThan(idxBilling);
    expect(csv).toContain(`"'\t=CMD|' /C calc'!A0"`);
    expect(csv).toContain(`"'\r+1+1"`);

    // Delete anchor row (d4) and Shift+Click row d5 -> falls back safely without throwing
    rerender(
      <DataSheet
        columns={[
          ...cols,
          ...createSheetColumns<DealRow>([
            defineSheetColumn<DealRow, "notes">({
              accessor: "notes",
              header: "Hidden Later",
              defaultVisible: false,
            }),
          ]),
        ]}
        data={DEAL_ROWS.filter((r) => r.id !== "d4")}
        getRowId={(r) => r.id}
        selection
        isRowSelectable={(r) => !r.locked}
        fillWidth
        onExportCsv={onExportCsv}
      />
    );
    // Dynamic column added after mount with defaultVisible=false stays hidden
    expect(screen.queryByText("Hidden Later")).not.toBeInTheDocument();
    const checkboxes = Array.from(
      container.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')
    );
    const uncheckedBox = checkboxes.find((cb) => !cb.disabled && !cb.checked);
    expect(uncheckedBox).toBeDefined();
    fireEvent.click(uncheckedBox as HTMLInputElement, { shiftKey: true });
    expect(uncheckedBox).toBeChecked();
    expect(screen.getByText("3 selected")).toBeInTheDocument();

    // NaN skeletonRows falls back cleanly to 5 skeleton rows
    rerender(
      <DataSheet
        columns={cols}
        data={[]}
        loading
        skeletonRows={Number.NaN}
      />
    );
    expect(container.querySelectorAll('[data-slot="sheet-skeleton-row"]')).toHaveLength(5);
  });
});

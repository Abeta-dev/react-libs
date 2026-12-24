import * as React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor, renderHook } from "@testing-library/react";
import axe from "axe-core";
import {
  DataSheet,
  EditableMediaUrlCell,
  EditableTextCell,
  EditableUrlCell,
  compareSortValues,
  createSheetColumns,
  defineSheetColumn,
  migrateLegacyPrefs,
  normalizeSheetPrefs,
  parseSheetPrefs,
  parseSheetPrefsDetailed,
  resolveSelectionProps,
  serializeSheetPrefs,
  useSheetLoadMore,
  useSheetState,
  type DataSheetRowTone,
  type DataSheetSelection,
  type SheetColumn,
  type SheetStorageAdapter,
} from "../index";

interface Row {
  id: string;
  name: string;
  sku: string;
  amount: number;
  status: "ok" | "late" | "bad" | "new" | "plain";
}

const ROWS: Row[] = [
  { id: "r1", name: "Alpha", sku: "A-1", amount: 100, status: "ok" },
  { id: "r2", name: "Beta", sku: "B-2", amount: 200, status: "late" },
  { id: "r3", name: "Gamma", sku: "G-3", amount: 300, status: "bad" },
  { id: "r4", name: "Delta", sku: "D-4", amount: 400, status: "new" },
  { id: "r5", name: "Eps", sku: "E-5", amount: 500, status: "plain" },
];

const COLUMNS: SheetColumn<Row>[] = [
  { accessor: "name", header: "Name", pin: "left", width: 120, sortable: true },
  { accessor: "sku", header: "SKU", pin: "left", width: 100 },
  {
    id: "amount",
    accessor: (r) => r.amount,
    header: "Amount",
    align: "right",
    render: (v) => `₹${String(v)}`,
    exportValue: (r) => r.amount,
  },
];

function memoryStorage(): SheetStorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
}

function liveRegion(root: HTMLElement): HTMLElement {
  return root.querySelector('[data-slot="sheet-load-more"] [role="status"]') as HTMLElement;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createSheetColumns adapter", () => {
  it("maps SheetColumn<T> to TanStack ColumnDef + DataSheetColumnMeta", () => {
    const defs = createSheetColumns(COLUMNS);
    expect(defs.map((d) => d.id)).toEqual(["name", "sku", "amount"]);
    expect(defs[0]?.size).toBe(120);
    expect(defs[0]?.enableSorting).toBe(true);
    expect(defs[1]?.enableSorting).toBe(false);
    expect(defs[0]?.meta).toMatchObject({ pinned: "left", exportHeader: "Name" });
    expect(defs[2]?.meta).toMatchObject({ align: "right" });
  });

  it("requires explicit id for function/display columns and rejects duplicate, blank, forbidden, or reserved ids", () => {
    expect(() =>
      createSheetColumns<Row>([
        { accessor: "name", header: "A" },
        { id: "name", header: "B" },
      ])
    ).toThrow(/duplicate/);
    expect(() => createSheetColumns<Row>([{ accessor: (r) => r.sku, header: <b>x</b> }])).toThrow(
      /needs an `id`/
    );
    // Function accessor with plain-string header MUST still require explicit id (no localized header coupling)
    expect(() => createSheetColumns<Row>([{ accessor: (r) => r.sku, header: "Localized SKU" }])).toThrow(
      /needs an `id`/
    );
    expect(() => createSheetColumns<Row>([{ header: "Actions", render: () => "Go" }])).toThrow(
      /needs an `id`/
    );
    expect(() => createSheetColumns<Row>([{ id: "   ", header: "Blank" }])).toThrow(/empty or whitespace/);
    expect(() => createSheetColumns<Row>([{ id: "__proto__", header: "Proto" }])).toThrow(/forbidden/);
    expect(() => createSheetColumns<Row>([{ id: "constructor", header: "Ctor" }])).toThrow(/forbidden/);
    expect(() => createSheetColumns<Row>([{ id: "prototype", header: "P" }])).toThrow(/forbidden/);
    expect(() => createSheetColumns<Row>([{ id: "__sheet_select__", header: "Sel" }])).toThrow(/reserved/);
  });

  it("uses prototype-safe own-property lookup, supports numeric headers + exportHeader, defineSheetColumn, and editable wiring", () => {
    const protoCol = createSheetColumns<Record<string, unknown>>([
      { id: "toStringVal", accessor: "toString", header: 0, exportHeader: "ZeroCol" },
    ]);
    const accessorFn = (protoCol[0] as { accessorFn: (row: unknown, idx: number) => unknown }).accessorFn;
    expect(accessorFn({}, 0)).toBeUndefined();
    expect(accessorFn(null, 0)).toBeUndefined();
    expect(accessorFn({ toString: "own-value" }, 0)).toBe("own-value");

    const onEditCommit = vi.fn();
    const typedCols = createSheetColumns<Row>([
      defineSheetColumn<Row, "name">({
        accessor: "name",
        header: 0,
        exportHeader: "Row Name",
        editable: false,
        render: (val) => <EditableTextCell value={val} onCommit={onEditCommit} ariaLabel={`Edit ${val}`} />,
      }),
      defineSheetColumn<Row, number>({
        id: "doubled",
        accessor: (r) => r.amount * 2,
        header: <span>Total (INR)</span>,
        exportHeader: "Doubled Amount",
        editable: true,
        render: (val) => `₹${val.toFixed(0)}`,
      }),
    ]);

    const onExportCsv = vi.fn();
    const { container } = render(
      <DataSheet
        columns={typedCols}
        data={ROWS.slice(0, 1)}
        getRowId={(r) => r.id}
        onExportCsv={onExportCsv}
      />
    );

    // Numeric header `0` renders cleanly and exportHeader drives CSV headers
    expect(container.querySelector("thead th")?.textContent).toBe("0");
    expect(screen.getByText("₹200")).toBeInTheDocument();
    expect(container.querySelector('td[data-row="0"][data-col="1"]')).toHaveAttribute("data-editable", "true");
    expect(container.querySelector('td[data-row="0"][data-col="0"]')).not.toHaveAttribute("data-editable");

    // editable: false blocks F2 edit trigger
    const blockedCell = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement;
    fireEvent.keyDown(blockedCell, { key: "F2" });
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(onExportCsv).toHaveBeenCalledTimes(1);
    expect(onExportCsv.mock.calls[0]?.[0]).toContain('"Row Name","Doubled Amount"');
  });

  it("renders through DataSheet with pinned offsets summed across consecutive pinned columns", () => {
    const { container } = render(<DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} getRowId={(r) => r.id} />);
    expect(screen.getByText("₹100")).toBeInTheDocument();
    const first = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement;
    const second = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLElement;
    expect(first.style.getPropertyValue("--sheet-pin")).toBe("0px");
    expect(first.style.insetInlineStart).toBe("");
    expect(second.style.getPropertyValue("--sheet-pin")).toBe("120px");
    expect(second.style.insetInlineStart).toBe("");
    expect(second.className).toContain("sm:sticky");
    expect(second.className).toContain("sm:start-(--sheet-pin)");
  });

  it("supports keyboard navigation and TSV range-copy via adapter columns", async () => {
    const onCopyTsv = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const { container } = render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} getRowId={(r) => r.id} onCopyTsv={onCopyTsv} />
    );
    const c00 = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement;
    fireEvent.click(c00);
    fireEvent.keyDown(c00, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(container.querySelector('td[data-row="1"][data-col="0"]') as HTMLElement, {
      key: "ArrowRight",
      shiftKey: true,
    });
    await act(async () => {
      fireEvent.keyDown(container.querySelector('td[data-row="1"][data-col="1"]') as HTMLElement, { key: "c", ctrlKey: true });
      await Promise.resolve();
    });
    expect(onCopyTsv).toHaveBeenCalledWith("Alpha\tA-1\nBeta\tB-2");
  });
});

describe("loadMore / hasMore", () => {
  function Harness({ initial = 2, pages = 1 }: { initial?: number; pages?: number }) {
    const [count, setCount] = React.useState(initial);
    const [page, setPage] = React.useState(0);
    const load = vi.fn(async () => {
      await Promise.resolve();
      setCount((c) => c + 2);
      setPage((p) => p + 1);
    });
    return (
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, Math.min(count, ROWS.length))}
        getRowId={(r) => r.id}
        loadMore={load}
        hasMore={page < pages}
      />
    );
  }

  it("shows a touch-safe focus-preserving button, sets aria-busy while appending, announces politely and reports completion", async () => {
    render(<Harness />);
    const grid = screen.getByRole("grid");
    expect(grid).not.toHaveAttribute("aria-busy");
    const button = screen.getByRole("button", { name: "Load more rows" });
    expect(button.className).toContain("min-h-11");
    expect(button.className).toContain("sm:min-h-9");
    expect(button.className).toContain("pointer-coarse:min-h-11");
    await act(async () => {
      fireEvent.click(button);
    });
    await waitFor(() => expect(liveRegion(document.body)).toHaveTextContent("2 more rows loaded"));
    expect(grid).not.toHaveAttribute("aria-busy");
    expect(screen.getByText("All rows loaded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more rows" })).toBeNull();
  });

  it("keeps live region persistently mounted without hidden ancestors when hasMore is false and idle", () => {
    const { container } = render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} loadMore={() => undefined} hasMore={false} />
    );
    const status = liveRegion(container);
    expect(status).not.toBeNull();
    expect(status.closest(".hidden")).toBeNull();
    expect(container.querySelector('[data-slot="sheet-load-more-bar"]')).toBeNull();
  });

  it("exposes busy state via aria-disabled + aria-busy without ejecting focus to document.body", () => {
    const onLoad = vi.fn();
    render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} loadMore={onLoad} hasMore isLoadingMore />
    );
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    const btn = screen.getByRole("button", { name: "Loading more rows\u2026" });
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAttribute("aria-busy", "true");
    btn.focus();
    expect(document.activeElement).toBe(btn);
    fireEvent.click(btn);
    expect(onLoad).not.toHaveBeenCalled();
    expect(liveRegion(document.body)).toHaveTextContent("Loading more rows");
  });

  it("prevents same-frame double-fire when void loadMore runs under controlled isLoadingMore", () => {
    const loadMore = vi.fn();
    const { result } = renderHook(() =>
      useSheetLoadMore({
        loadMore,
        hasMore: true,
        isLoadingMore: false,
        loadedCount: 2,
        labels: { loadingMore: "Loading", rowsLoaded: (n) => `${n} loaded` },
      })
    );
    act(() => {
      result.current.trigger();
      result.current.trigger();
    });
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it("handles both async rejections and sync throws consistently via error state, onLoadMoreError, and live-region announcement", async () => {
    const onAsyncErr = vi.fn();
    const rejectErr = new Error("net");
    const { unmount } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS}
        loadMore={() => Promise.reject(rejectErr)}
        hasMore
        onLoadMoreError={onAsyncErr}
      />
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more rows" }));
    });
    await waitFor(() => expect(onAsyncErr).toHaveBeenCalledWith(rejectErr));
    expect(screen.getByRole("grid")).not.toHaveAttribute("aria-busy");
    expect(liveRegion(document.body)).toHaveTextContent("Failed to load more rows. Try again.");
    expect(document.querySelector('[data-slot="sheet-load-more-error"]')).toHaveTextContent(
      "Failed to load more rows. Try again."
    );
    unmount();

    const onSyncErr = vi.fn();
    const syncErr = new Error("sync boom");
    render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS}
        loadMore={() => {
          throw syncErr;
        }}
        hasMore
        onLoadMoreError={onSyncErr}
        labels={{ loadMoreError: "Custom load error" }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more rows" }));
    expect(onSyncErr).toHaveBeenCalledWith(syncErr);
    expect(liveRegion(document.body)).toHaveTextContent("Custom load error");
  });

  it("announces rowsLoaded when data commits one render after loadMore resolves, and resets hasAppended on dataset shrink", async () => {
    let resolveLoad: () => void = () => undefined;
    const loadMore = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve;
        })
    );

    const { result, rerender } = renderHook(
      ({ count, hasMore }: { count: number; hasMore: boolean }) =>
        useSheetLoadMore({
          loadMore,
          hasMore,
          loadedCount: count,
          labels: { loadingMore: "Loading...", rowsLoaded: (n) => `${n} rows added` },
        }),
      { initialProps: { count: 2, hasMore: true } }
    );

    expect(result.current.status).toBe("idle");
    act(() => {
      result.current.trigger();
    });
    expect(result.current.status).toBe("loading");

    // Promise resolves BEFORE parent commits new data
    await act(async () => {
      resolveLoad();
      await Promise.resolve();
    });
    expect(result.current.busy).toBe(false);

    // Parent commits appended rows one render later
    rerender({ count: 5, hasMore: false });
    expect(result.current.announcement).toBe("3 rows added");
    expect(result.current.hasAppended).toBe(true);
    expect(result.current.status).toBe("done");

    // Dataset/query switch shrinks loadedCount -> resets hasAppended and status
    rerender({ count: 1, hasMore: true });
    expect(result.current.hasAppended).toBe(false);
    expect(result.current.status).toBe("idle");
    expect(result.current.announcement).toBe("");
  });

  it("triggers loadMore once from ArrowDown/PageDown on last row, ignores Shift/Alt modifiers, handles PageDown preventDefault, and suppresses while filtered", async () => {
    let resolve: () => void = () => undefined;
    const loadMore = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        })
    );
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        loadMore={loadMore}
        hasMore
      />
    );
    const last = container.querySelector('td[data-row="1"][data-col="0"]') as HTMLElement;
    fireEvent.click(last);

    // Shift+ArrowDown and Alt+ArrowDown must NOT trigger loadMore
    fireEvent.keyDown(last, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(last, { key: "ArrowDown", altKey: true });
    fireEvent.keyDown(last, { key: "PageDown", shiftKey: true });
    expect(loadMore).not.toHaveBeenCalled();

    // Active global filter must suppress keyboard onReachEnd
    const search = screen.getByRole("searchbox", { name: "Filter rows" });
    fireEvent.change(search, { target: { value: "Alpha" } });
    const filteredOnly = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement;
    fireEvent.keyDown(filteredOnly, { key: "ArrowDown" });
    expect(loadMore).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "" } });

    // PageDown on last row prevents default browser scroll and fires loadMore once
    const lastAfterClear = container.querySelector('td[data-row="1"][data-col="0"]') as HTMLElement;
    const pageDownEvt = new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true });
    await act(async () => {
      lastAfterClear.dispatchEvent(pageDownEvt);
    });
    expect(pageDownEvt.defaultPrevented).toBe(true);
    expect(loadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");

    // Re-entrant ArrowDown while busy is ignored
    await act(async () => {
      fireEvent.keyDown(lastAfterClear, { key: "ArrowDown" });
    });
    expect(loadMore).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("grid")).not.toHaveAttribute("aria-busy");
  });

  it("does not trigger from the keyboard when hasMore is false or on a non-last row", () => {
    const loadMore = vi.fn();
    const { container, rerender } = render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS.slice(0, 2)} loadMore={loadMore} hasMore={false} />
    );
    const last = container.querySelector('td[data-row="1"][data-col="0"]') as HTMLElement;
    fireEvent.keyDown(last, { key: "ArrowDown" });
    expect(loadMore).not.toHaveBeenCalled();
    rerender(<DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS.slice(0, 2)} loadMore={loadMore} hasMore />);
    fireEvent.keyDown(container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement, { key: "ArrowDown" });
    expect(loadMore).not.toHaveBeenCalled();
  });

  it("useSheetLoadMore ignores triggers without loadMore", () => {
    function Probe() {
      const s = useSheetLoadMore({
        hasMore: true,
        loadedCount: 1,
        labels: { loadingMore: "x", rowsLoaded: () => "y" },
      });
      return <button onClick={s.trigger}>{String(s.canLoadMore)}</button>;
    }
    render(<Probe />);
    expect(screen.getByRole("button")).toHaveTextContent("false");
    fireEvent.click(screen.getByRole("button"));
  });
});

describe("getRowTone & desktop pinned compositing", () => {
  const FOUR_COLUMNS: SheetColumn<Row>[] = [
    ...COLUMNS,
    { accessor: "status", header: "Status", width: 100 },
  ];

  it("tints the full <tr> and all pinned/unpinned cells (0..3) while keeping border on cell 0 and sr-only once per row", () => {
    const tones: Record<Row["status"], DataSheetRowTone | undefined> = {
      ok: "success",
      late: "warning",
      bad: "danger",
      new: "info",
      plain: "neutral",
    };
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(FOUR_COLUMNS)}
        data={ROWS}
        getRowId={(r) => r.id}
        getRowTone={(r) => tones[r.status]}
      />
    );
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[0]).toHaveAttribute("data-tone", "success");
    expect(rows[0]?.className).toContain("bg-success/5");
    expect(rows[0]?.className).toContain("[--sheet-tone:var(--color-success)]");
    expect(rows[1]).toHaveAttribute("data-tone", "warning");
    expect(rows[1]?.className).toContain("bg-warning/10");
    expect(rows[1]?.className).toContain("[--sheet-tone:var(--color-warning)]");
    expect(rows[1]?.className).toContain("[--sheet-tone-a:10%]");
    expect(rows[1]?.className).toContain("[--sheet-tone-h:12%]");
    expect(rows[2]).toHaveAttribute("data-tone", "danger");
    expect(rows[2]?.className).toContain("bg-destructive/5");
    expect(rows[2]?.className).toContain("[--sheet-tone:var(--color-destructive)]");
    expect(rows[3]).toHaveAttribute("data-tone", "info");
    expect(rows[3]?.className).toContain("bg-info/5");
    expect(rows[3]?.className).toContain("[--sheet-tone:var(--color-info)]");
    expect(rows[4]).not.toHaveAttribute("data-tone");
    expect(rows[4]?.className).not.toMatch(/\bbg-(?:success|warning|destructive|info)\//);

    // Warning row: cols 0 & 1 are pinned; cols 2 & 3 are unpinned
    const warnCells = Array.from(rows[1]?.querySelectorAll("td") ?? []);
    expect(warnCells).toHaveLength(4);
    const [warnCol0, warnCol1, warnCol2, warnCol3] = warnCells as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];

    // Cell 0 (pinned): left border + sr-only + opaque desktop pinned composite (no double translucent bg)
    expect(warnCol0.className).toContain("border-s-4");
    expect(warnCol0.className).toContain("dashed");
    expect(warnCol0.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))]"
    );
    expect(warnCol0.className).not.toMatch(/\bsm:bg-background\b/);
    expect(warnCol0.className).not.toContain("bg-warning/10");

    // Cell 1 (pinned): opaque desktop pinned composite, NO left border, NO duplicate sr-only
    expect(warnCol1.className).not.toContain("border-s-4");
    expect(warnCol1.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))]"
    );
    expect(warnCol1.className).not.toMatch(/\bsm:bg-background\b/);
    expect(warnCol1.className).not.toContain("bg-warning/10");

    // Cells 2 & 3 (unpinned): transparently inherit full-row <tr> tint without opaque or duplicate bg
    for (const unpinnedCell of [warnCol2, warnCol3]) {
      expect(unpinnedCell.className).not.toContain("border-s-4");
      expect(unpinnedCell.className).not.toMatch(/\b(?:sm:)?bg-background\b/);
      expect(unpinnedCell.className).not.toContain("bg-warning/10");
      expect(unpinnedCell.querySelector(".sr-only")).toBeNull();
    }

    // Exactly one sr-only tone label per toned row
    expect(rows[1]?.querySelectorAll(".sr-only")).toHaveLength(1);
    expect(warnCol0.querySelector(".sr-only")?.textContent).toBe("Warning: ");

    // Selecting pinned col 0 switches opaque pinned bg to primary selection mix (without hover washout)
    fireEvent.click(warnCol0);
    expect(warnCol0.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]"
    );
    expect(warnCol0.className).not.toContain("sm:group-hover:");

    // Selecting unpinned col 2 applies opaque primary range highlight matching pinned range cells while preserving <tr> tone
    fireEvent.click(warnCol2);
    expect(warnCol2.className).toContain(
      "bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]"
    );
    expect(rows[1]?.className).toContain("bg-warning/10");
    expect(rows[1]?.className).toContain("group");
    expect(rows[1]?.className).toContain("hover:bg-warning/12");
    expect(rows[1]?.className).not.toContain("hover:bg-muted/40");
    // Pinned cell 0 (now outside range after clicking col 2) restores pinned tone hover parity
    expect(warnCol0.className).toContain(
      "sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-h))]"
    );
    // Neutral plain row preserves hover parity across <tr> and desktop pinned cells
    expect(rows[4]?.className).toContain("group");
    expect(rows[4]?.className).toContain("hover:bg-muted/40");
    expect(rows[4]?.querySelector('td[data-col="0"]')?.className).toContain(
      "sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--color-muted)_40%)]"
    );

    expect(rows[2]?.querySelector("td")?.className).toContain("double");
    expect(rows[3]?.querySelector("td")?.className).toContain("dotted");
    expect(rows[2]?.querySelectorAll(".sr-only")).toHaveLength(1);
    expect(rows[2]?.querySelector("td .sr-only")?.textContent).toBe("Error: ");
    expect(rows[4]?.querySelectorAll(".sr-only")).toHaveLength(0);
    expect(rows[4]?.querySelector('td[data-col="0"]')?.className).toContain("sm:bg-background");
  });

  it("applies full-row tone across pinned checkbox/data cells (0..2) and unpinned cell (3) with sr-only once on first data cell", () => {
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 1)}
        getRowId={(r) => r.id}
        selection
        getRowTone={() => "danger"}
      />
    );
    const tr = container.querySelector("tbody tr") as HTMLElement;
    expect(tr).toHaveAttribute("data-tone", "danger");
    expect(tr.className).toContain("bg-destructive/5");

    const checkboxCell = container.querySelector('tbody td[data-col="0"]') as HTMLElement;
    const firstDataCell = container.querySelector('tbody td[data-col="1"]') as HTMLElement;
    const secondPinnedCell = container.querySelector('tbody td[data-col="2"]') as HTMLElement;
    const unpinnedCell = container.querySelector('tbody td[data-col="3"]') as HTMLElement;

    expect(checkboxCell.className).toContain("border-s-4");
    expect(checkboxCell.className).toContain("double");
    expect(checkboxCell.querySelector(".sr-only")).toBeNull();
    expect(checkboxCell.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))]"
    );

    expect(firstDataCell.className).not.toContain("border-s-4");
    expect(firstDataCell.querySelector(".sr-only")?.textContent).toBe("Error: ");
    expect(firstDataCell.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))]"
    );

    // Third cell (pinned SKU) also receives opaque tone compositing instead of sm:bg-background
    expect(secondPinnedCell.className).not.toContain("border-s-4");
    expect(secondPinnedCell.querySelector(".sr-only")).toBeNull();
    expect(secondPinnedCell.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))]"
    );
    expect(secondPinnedCell.className).not.toMatch(/\bsm:bg-background\b/);

    // Fourth cell (unpinned Amount) inherits <tr> bg-destructive/5 cleanly
    expect(unpinnedCell.className).not.toContain("border-s-4");
    expect(unpinnedCell.querySelector(".sr-only")).toBeNull();
    expect(unpinnedCell.className).not.toMatch(/\b(?:sm:)?bg-background\b/);
    expect(unpinnedCell.className).not.toContain("bg-destructive/5");

    expect(tr.querySelectorAll(".sr-only")).toHaveLength(1);
  });

  it("composes selected row highlight cleanly with getRowTone across pinned and unpinned cells and passes axe", async () => {
    const tones: Record<Row["status"], DataSheetRowTone | undefined> = {
      ok: "success",
      late: "warning",
      bad: "danger",
      new: "info",
      plain: "neutral",
    };
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS}
        getRowId={(r) => r.id}
        selection={{ value: { r2: true, r5: true } }}
        getRowTone={(r) => tones[r.status]}
        caption="Invoices with tones and row selection"
      />
    );

    const rows = container.querySelectorAll("tbody tr");

    // Selected toned row (r2: warning): keeps <tr> tone + tone hover, overlays primary/5 on cells, opaque nested mix + hover on pinned cells
    const selectedWarnRow = rows[1] as HTMLElement;
    expect(selectedWarnRow).toHaveAttribute("data-state", "selected");
    expect(selectedWarnRow).toHaveAttribute("data-tone", "warning");
    expect(selectedWarnRow.className).toContain("group");
    expect(selectedWarnRow.className).toContain("bg-warning/10");
    expect(selectedWarnRow.className).toContain("hover:bg-warning/12");
    expect(selectedWarnRow.className).not.toContain("hover:bg-muted/40");
    expect(selectedWarnRow.querySelectorAll(".sr-only")).toHaveLength(1);

    const warnCells = Array.from(selectedWarnRow.querySelectorAll("td"));
    expect(warnCells).toHaveLength(4);
    for (let col = 0; col <= 2; col += 1) {
      const pinnedCell = warnCells[col] as HTMLElement;
      expect(pinnedCell.className).toContain("bg-primary/5");
      expect(pinnedCell.className).toContain(
        "sm:bg-[color-mix(in_oklab,color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a)),var(--color-primary)_5%)]"
      );
      expect(pinnedCell.className).toContain(
        "sm:group-hover:bg-[color-mix(in_oklab,color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-h)),var(--color-primary)_5%)]"
      );
      expect(pinnedCell.className).not.toMatch(/\bsm:bg-background\b/);
    }
    expect(warnCells[0]?.className).toContain("border-s-4");
    expect(warnCells[1]?.className).not.toContain("border-s-4");
    expect(warnCells[2]?.className).not.toContain("border-s-4");
    expect(warnCells[3]?.className).not.toContain("border-s-4");
    expect(warnCells[3]?.className).toContain("bg-primary/5");
    expect(warnCells[3]?.className).not.toMatch(/\b(?:sm:)?bg-background\b/);

    // Selected neutral row (r5): <tr> gets bg-primary/5 + hover:bg-primary/10, cells do not double-tint bg-primary/5, pinned cells use opaque primary/5 + hover primary/10
    const selectedNeutralRow = rows[4] as HTMLElement;
    expect(selectedNeutralRow).toHaveAttribute("data-state", "selected");
    expect(selectedNeutralRow).not.toHaveAttribute("data-tone");
    expect(selectedNeutralRow.className).toContain("group");
    expect(selectedNeutralRow.className).toContain("bg-primary/5");
    expect(selectedNeutralRow.className).toContain("hover:bg-primary/10");
    expect(selectedNeutralRow.querySelector('td[data-col="0"]')?.className).toContain(
      "sm:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_5%)]"
    );
    expect(selectedNeutralRow.querySelector('td[data-col="0"]')?.className).toContain(
      "sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]"
    );
    expect(selectedNeutralRow.querySelector('td[data-col="0"]')?.className).not.toMatch(/\bbg-primary\/5\b/);
    expect(selectedNeutralRow.querySelector('td[data-col="3"]')?.className).not.toMatch(/\bbg-primary\/5\b/);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("handles dynamic tone transitions cleanly and invokes getRowTone once per row without calling labels.rowTone for neutral rows", () => {
    const getRowToneSpy = vi.fn<
      (row: Row, index: number) => DataSheetRowTone | undefined
    >(() => undefined);
    const rowToneLabelSpy = vi.fn((tone: DataSheetRowTone) => `Tone(${tone})`);
    const cols = createSheetColumns(FOUR_COLUMNS);

    const { container, rerender } = render(
      <DataSheet
        columns={cols}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        getRowTone={getRowToneSpy}
        labels={{ rowTone: rowToneLabelSpy }}
      />
    );

    // Invoked strictly once per row (2 rows across 4 columns, NOT 8 cell calls)
    expect(getRowToneSpy).toHaveBeenCalledTimes(2);
    expect(rowToneLabelSpy).not.toHaveBeenCalled();

    // Transition undefined -> warning
    getRowToneSpy.mockClear();
    getRowToneSpy.mockImplementation((r) => (r.id === "r1" ? "warning" : "neutral"));
    rerender(
      <DataSheet
        columns={cols}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        getRowTone={getRowToneSpy}
        labels={{ rowTone: rowToneLabelSpy }}
      />
    );
    expect(getRowToneSpy).toHaveBeenCalledTimes(2);
    // labels.rowTone called only for active non-neutral tone ("warning"), NOT for "neutral"
    expect(rowToneLabelSpy).toHaveBeenCalledTimes(1);
    expect(rowToneLabelSpy).toHaveBeenCalledWith("warning");

    const row0Warn = container.querySelectorAll("tbody tr")[0] as HTMLElement;
    expect(row0Warn).toHaveAttribute("data-tone", "warning");
    expect(row0Warn.className).toContain("bg-warning/10");
    expect(row0Warn.className).toContain("hover:bg-warning/12");
    expect(row0Warn.querySelector('td[data-col="0"]')?.className).toContain("dashed");
    expect(row0Warn.querySelector(".sr-only")?.textContent).toBe("Tone(warning): ");

    // Transition warning -> danger -> neutral
    getRowToneSpy.mockImplementation((r) => (r.id === "r1" ? "danger" : undefined));
    rerender(
      <DataSheet
        columns={cols}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        getRowTone={getRowToneSpy}
        labels={{ rowTone: rowToneLabelSpy }}
      />
    );
    const row0Danger = container.querySelectorAll("tbody tr")[0] as HTMLElement;
    expect(row0Danger).toHaveAttribute("data-tone", "danger");
    expect(row0Danger.className).toContain("bg-destructive/5");
    expect(row0Danger.className).toContain("hover:bg-destructive/10");
    expect(row0Danger.className).not.toContain("bg-warning/10");
    expect(row0Danger.querySelector('td[data-col="0"]')?.className).toContain("double");

    getRowToneSpy.mockImplementation(() => "neutral");
    rerender(
      <DataSheet
        columns={cols}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        getRowTone={getRowToneSpy}
        labels={{ rowTone: rowToneLabelSpy }}
      />
    );
    const row0Neutral = container.querySelectorAll("tbody tr")[0] as HTMLElement;
    expect(row0Neutral).not.toHaveAttribute("data-tone");
    expect(row0Neutral.className).toContain("hover:bg-muted/40");
    expect(row0Neutral.className).not.toMatch(/\bbg-(?:success|warning|destructive|info)\//);
    expect(row0Neutral.querySelector('td[data-col="0"]')?.className).toContain("sm:bg-background");
    expect(row0Neutral.querySelectorAll(".sr-only")).toHaveLength(0);
  });

  it("localises tone text via labels.rowTone", () => {
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 1)}
        getRowTone={() => "warning"}
        labels={{ rowTone: (t) => `Ton:${t}` }}
      />
    );
    expect(container.querySelector("tbody td .sr-only")?.textContent).toBe("Ton:warning: ");
  });
});

describe("selection shorthand & labels memoization", () => {
  it("resolveSelectionProps: explicit props win, shorthand otherwise, and null does not enable selection", () => {
    expect(resolveSelectionProps({})).toEqual({ enabled: false, value: undefined, onChange: undefined });
    expect(
      resolveSelectionProps({ selection: null as unknown as DataSheetSelection })
    ).toEqual({ enabled: false, value: undefined, onChange: undefined });
    expect(resolveSelectionProps({ selection: true }).enabled).toBe(true);
    const onChange = vi.fn();
    const r = resolveSelectionProps({ selection: { value: { a: true }, onChange } });
    expect(r).toEqual({ enabled: true, value: { a: true }, onChange });
    expect(resolveSelectionProps({ selection: true, enableRowSelection: false }).enabled).toBe(false);
    expect(
      resolveSelectionProps({ selection: { value: { a: true } }, rowSelection: { b: true } }).value
    ).toEqual({ b: true });
  });

  it("selection={true} renders checkboxes and selection={{value,onChange}} is controlled", () => {
    const onChange = vi.fn();
    render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        selection={{ value: { r1: true }, onChange }}
      />
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Select row 2"));
    expect(onChange).toHaveBeenCalledWith({ r1: true, r2: true });
  });

  it("keeps effectiveColumns and SheetBodyRow React.memo intact across inline labels re-renders with selection enabled", () => {
    let row0Renders = 0;
    const stableCols = createSheetColumns<Row>([
      {
        accessor: "name",
        header: "Name",
        render: (val, row) => {
          if (row.id === "r1") row0Renders += 1;
          return <span>{String(val)}</span>;
        },
      },
    ]);
    const stableData = ROWS.slice(0, 2);

    const { rerender } = render(
      <DataSheet
        columns={stableCols}
        data={stableData}
        getRowId={(r) => r.id}
        selection
        labels={{ loadMore: "More" }}
      />
    );
    expect(row0Renders).toBe(1);

    rerender(
      <DataSheet
        columns={stableCols}
        data={stableData}
        getRowId={(r) => r.id}
        selection
        labels={{ loadMore: "Load next" }}
      />
    );
    expect(row0Renders).toBe(1);
  });
});

describe("prefs: versioned storage + migrateLegacyPrefs", () => {
  const legacy = {
    parse: (raw: unknown) => {
      const r = raw as { widths?: Record<string, number>; hidden?: string[]; density?: string };
      if (!r || typeof r !== "object" || !r.widths) return null;
      return {
        sizing: r.widths,
        visibility: Object.fromEntries((r.hidden ?? []).map((id) => [id, false])),
        density: r.density === "compact" ? ("compact" as const) : ("comfortable" as const),
      };
    },
  };

  it("serialises with a version envelope, distinguishes missing/invalid/future, and rejects non-integer versions", () => {
    const raw = serializeSheetPrefs({ density: "compact", sizing: { a: 80.4 } });
    expect(JSON.parse(raw)).toEqual({ v: 1, density: "compact", sizing: { a: 80 } });
    expect(parseSheetPrefs(raw)).toEqual({ prefs: { density: "compact", sizing: { a: 80 } }, versioned: true });
    expect(parseSheetPrefsDetailed(raw)).toEqual({
      kind: "current",
      version: 1,
      prefs: { density: "compact", sizing: { a: 80 } },
    });
    expect(parseSheetPrefsDetailed('{"v":2,"density":"compact"}')).toEqual({ kind: "future", version: 2 });
    expect(parseSheetPrefsDetailed('{"v":1.5,"density":"compact"}')).toEqual({ kind: "invalid" });
    expect(parseSheetPrefs('{"v":2,"density":"compact"}')).toBeNull();
    expect(parseSheetPrefs('{"v":1.5,"density":"compact"}')).toBeNull();
    expect(parseSheetPrefsDetailed("not json")).toEqual({ kind: "invalid" });
    expect(parseSheetPrefsDetailed(null)).toEqual({ kind: "missing" });
    expect(parseSheetPrefs('{"density":"compact"}')?.versioned).toBe(false);
  });

  it("enforces unified [40..2000] rounded width sanitizer parity between normalizeSheetPrefs and useSheetState", () => {
    const polluted = JSON.parse(
      '{"sizing":{"__proto__":90,"a":"x","neg":-500,"tiny":39,"ok":50.6,"huge":999999},"visibility":{"c":false,"d":1},"density":"huge"}'
    );
    expect(normalizeSheetPrefs(polluted)).toEqual({ sizing: { ok: 51 }, visibility: { c: false } });
    expect(normalizeSheetPrefs(null)).toEqual({});

    const storage = memoryStorage();
    storage.setItem("k", JSON.stringify({ v: 1, sizing: { neg: -500, ok: 120.4, huge: 999999 } }));
    const { result } = renderHook(() => useSheetState({ storageKey: "k", storageAdapter: storage }));
    expect(result.current.columnSizing).toEqual({ ok: 120 });
  });

  it("preserves future v >= 2 schemas untouched on BOTH same-key and separate-key migrations", () => {
    const sameKeyStore = memoryStorage();
    const futurePayload = JSON.stringify({ v: 2, density: "compact", futureCols: ["a", "b"] });
    sameKeyStore.setItem("k", futurePayload);
    const sameRes = migrateLegacyPrefs("k", legacy, sameKeyStore);
    expect(sameRes).toEqual({ status: "future", prefs: null });
    expect(sameKeyStore.store.get("k")).toBe(futurePayload);

    const sepStore = memoryStorage();
    sepStore.setItem("new", futurePayload);
    sepStore.setItem("old", JSON.stringify({ widths: { name: 160 } }));
    const sepRes = migrateLegacyPrefs("new", { ...legacy, legacyKey: "old", removeLegacy: false }, sepStore);
    expect(sepRes).toEqual({ status: "future", prefs: null });
    expect(sepStore.store.get("new")).toBe(futurePayload);
    expect(sepStore.store.has("old")).toBe(true);
  });

  it("runs adapter.parse first on same-key custom visibility arrays and never overwrites non-empty payloads with empty {v:1}", () => {
    const arrayVisStore = memoryStorage();
    arrayVisStore.setItem("k", JSON.stringify({ visibility: ["sku", "amount"] }));
    const arrayAdapter = {
      parse: (raw: unknown) => {
        const obj = raw as { visibility?: unknown };
        if (!obj || !Array.isArray(obj.visibility)) return null;
        return {
          visibility: Object.fromEntries(obj.visibility.map((id) => [String(id), false])),
        };
      },
    };
    const res = migrateLegacyPrefs("k", arrayAdapter, arrayVisStore);
    expect(res).toEqual({ status: "migrated", prefs: { visibility: { sku: false, amount: false } } });
    expect(JSON.parse(arrayVisStore.store.get("k") as string)).toEqual({
      v: 1,
      visibility: { sku: false, amount: false },
    });

    // Unrecognised array payload with null adapter must NOT be wiped to {"v":1}
    const rawOriginal = JSON.stringify({ visibility: ["sku", "amount"] });
    const untouched = memoryStorage();
    untouched.setItem("k", rawOriginal);
    expect(migrateLegacyPrefs("k", { parse: () => null }, untouched)).toEqual({ status: "invalid", prefs: null });
    expect(untouched.store.get("k")).toBe(rawOriginal);

    // Out-of-range sizing normalizing to empty must NOT overwrite with {"v":1}
    const outOfRangeRaw = JSON.stringify({ widths: { a: -500 } });
    const outOfRangeStore = memoryStorage();
    outOfRangeStore.setItem("k", outOfRangeRaw);
    const sizingOnlyAdapter = {
      parse: (raw: unknown) => {
        const obj = raw as { widths?: Record<string, number> };
        return obj?.widths ? { sizing: obj.widths } : null;
      },
    };
    expect(migrateLegacyPrefs("k", sizingOnlyAdapter, outOfRangeStore)).toEqual({
      status: "invalid",
      prefs: null,
    });
    expect(outOfRangeStore.store.get("k")).toBe(outOfRangeRaw);
  });

  it("distinguishes absent storage (none) from corrupted JSON (invalid) and tolerates removeItem throw after commit", () => {
    expect(migrateLegacyPrefs("k", legacy, memoryStorage())).toEqual({ status: "none", prefs: null });

    const corruptSame = memoryStorage();
    corruptSame.setItem("k", "{not valid json");
    expect(migrateLegacyPrefs("k", legacy, corruptSame)).toEqual({ status: "invalid", prefs: null });
    expect(corruptSame.store.get("k")).toBe("{not valid json");

    const corruptSep = memoryStorage();
    corruptSep.setItem("old", "{corrupt");
    expect(migrateLegacyPrefs("new", { ...legacy, legacyKey: "old" }, corruptSep)).toEqual({
      status: "invalid",
      prefs: null,
    });

    const throwOnRemove = memoryStorage();
    throwOnRemove.setItem("old", JSON.stringify({ widths: { name: 150 }, density: "compact" }));
    throwOnRemove.removeItem = () => {
      throw new Error("remove denied");
    };
    const committed = migrateLegacyPrefs("new", { ...legacy, legacyKey: "old" }, throwOnRemove);
    expect(committed).toEqual({
      status: "migrated",
      prefs: { sizing: { name: 150 }, density: "compact" },
    });
    expect(JSON.parse(throwOnRemove.store.get("new") as string)).toEqual({
      v: 1,
      sizing: { name: 150 },
      density: "compact",
    });
  });

  it("migrates a legacy payload under a separate key once, then is idempotent", () => {
    const storage = memoryStorage();
    storage.setItem("old", JSON.stringify({ widths: { name: 150 }, hidden: ["sku"], density: "compact" }));
    const first = migrateLegacyPrefs("new", { ...legacy, legacyKey: "old" }, storage);
    expect(first.status).toBe("migrated");
    expect(storage.store.has("old")).toBe(false);
    expect(JSON.parse(storage.store.get("new") as string)).toEqual({
      v: 1,
      sizing: { name: 150 },
      visibility: { sku: false },
      density: "compact",
    });
    expect(migrateLegacyPrefs("new", { ...legacy, legacyKey: "old" }, storage).status).toBe("current");
  });

  it("migrates same-key legacy shapes, upgrades native unversioned payloads and density-only payloads", () => {
    const same = memoryStorage();
    same.setItem("k", JSON.stringify({ widths: { a: 90 }, density: "compact" }));
    expect(migrateLegacyPrefs("k", legacy, same).status).toBe("migrated");
    expect(JSON.parse(same.store.get("k") as string).sizing).toEqual({ a: 90 });

    const native = memoryStorage();
    native.setItem("k", JSON.stringify({ sizing: { a: 90 } }));
    expect(migrateLegacyPrefs("k", legacy, native).status).toBe("upgraded");
    expect(JSON.parse(native.store.get("k") as string).v).toBe(1);

    const densityOnly = memoryStorage();
    densityOnly.setItem("k", JSON.stringify({ density: "compact" }));
    expect(migrateLegacyPrefs("k", { parse: () => null }, densityOnly).status).toBe("upgraded");
  });

  it("reports none/invalid/unavailable without throwing", () => {
    expect(migrateLegacyPrefs("k", legacy, memoryStorage()).status).toBe("none");
    const bad = memoryStorage();
    bad.setItem("k", JSON.stringify({ unknown: true }));
    expect(migrateLegacyPrefs("k", legacy, bad)).toEqual({ status: "invalid", prefs: null });
    const throwing: SheetStorageAdapter = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => undefined,
    };
    expect(migrateLegacyPrefs("k", legacy, throwing).status).toBe("invalid");
    const failingWrite = memoryStorage();
    failingWrite.setItem("k", JSON.stringify({ widths: { a: 90 } }));
    failingWrite.setItem = () => {
      throw new Error("quota");
    };
    expect(migrateLegacyPrefs("k", legacy, failingWrite).status).toBe("invalid");
  });

  it("is SSR-safe: no storage and no window means unavailable", () => {
    vi.stubGlobal("window", undefined);
    try {
      expect(migrateLegacyPrefs("k", legacy)).toEqual({ status: "unavailable", prefs: null });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("DataSheet persists versioned prefs and honours migrated data on mount", async () => {
    const storage = memoryStorage();
    storage.setItem("k", JSON.stringify({ widths: { name: 222 }, density: "compact" }));
    migrateLegacyPrefs("k", legacy, storage);
    const { container } = render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} storageKey="k" storageAdapter={storage} />
    );
    await waitFor(() =>
      expect(container.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute("data-density", "compact")
    );
    fireEvent.click(screen.getByRole("button", { name: /Toggle row density/i }));
    await waitFor(() => expect(JSON.parse(storage.store.get("k") as string).v).toBe(1));
  });
});

describe("SSR hydration", () => {
  it("hydrates server markup with storageKey/loadMore/tone without mismatch errors", async () => {
    const storage = memoryStorage();
    storage.setItem("k", JSON.stringify({ v: 1, density: "compact" }));
    const tree = (
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS}
        getRowId={(r) => r.id}
        storageKey="k"
        storageAdapter={storage}
        loadMore={() => undefined}
        hasMore
        getRowTone={(r) => (r.status === "bad" ? "danger" : undefined)}
      />
    );
    const html = renderToString(tree);
    expect(html).toContain('data-density="comfortable"');
    expect(html).toContain('data-tone="danger"');
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a));
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, tree, { onRecoverableError: (e) => void errors.push(e) });
    });
    await waitFor(() =>
      expect(host.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute("data-density", "compact")
    );
    expect(errors).toEqual([]);
    spy.mockRestore();
    act(() => root?.unmount());
    host.remove();
  });
});

describe("axe at 390px", () => {
  it("has no violations with loadMore, tones, pinned columns and selection at a 390px viewport", async () => {
    const prevWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    window.dispatchEvent(new Event("resize"));
    try {
      const { container } = render(
        <div style={{ width: 390 }}>
          <DataSheet
            columns={createSheetColumns(COLUMNS)}
            data={ROWS}
            getRowId={(r) => r.id}
            selection
            caption="Invoices"
            loadMore={() => undefined}
            hasMore
            getRowTone={(r) => (["late", "bad"].includes(r.status) ? "warning" : undefined)}
          />
        </div>
      );
      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: prevWidth });
    }
  });

  it("isolates scroll stacking context, renders mobile-safe Columns popover, supports accent row tone, sorts blanks last, and satisfies WCAG 2.5.3 Label-in-Name on URL cells", async () => {
    // 1. compareSortValues treats empty/whitespace strings as missing consistently with null/undefined/NaN
    expect(compareSortValues("", "Alpha")).toBe(1);
    expect(compareSortValues("   ", "Alpha")).toBe(1);
    expect(compareSortValues("Alpha", "")).toBe(-1);
    expect(compareSortValues("", null)).toBe(0);
    expect(compareSortValues("   ", undefined)).toBe(0);
    expect(compareSortValues("", Number.NaN)).toBe(0);
    expect(compareSortValues(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(0);
    expect(compareSortValues(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(-1);
    expect(compareSortValues(2, 10)).toBeLessThan(0);
    expect(compareSortValues("item-2", "item-10")).toBeLessThan(0);

    // 2. Grid scroll container has `isolate`, toolbar & Columns popover have mobile-safe classes, and `accent` row tone renders with non-color cues
    const { container } = render(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 2)}
        getRowId={(r) => r.id}
        getRowTone={(_, idx) => (idx === 0 ? "accent" : undefined)}
      />
    );

    const scrollContainer = container.querySelector('[data-slot="sheet-grid-scroll"]') as HTMLElement;
    expect(scrollContainer.className).toContain("isolate");

    // Pinned headers use --sheet-pin applied strictly at sm:+ so `position: relative` never shifts <th> horizontally on < sm mobile (e.g. 390x844)
    const headers = Array.from(container.querySelectorAll("thead th")) as HTMLElement[];
    expect(headers[0]?.style.getPropertyValue("--sheet-pin")).toBe("0px");
    expect(headers[0]?.style.insetInlineStart).toBe("");
    expect(headers[1]?.style.getPropertyValue("--sheet-pin")).toBe("120px");
    expect(headers[1]?.style.insetInlineStart).toBe("");
    expect(headers[1]?.className).toContain("sm:sticky");
    expect(headers[1]?.className).toContain("sm:start-(--sheet-pin)");
    expect(headers[2]?.style.getPropertyValue("--sheet-pin")).toBe("");

    // SSR markup with row selection (48px checkbox + pinned Name col) also omits inline inset-inline-start on <th>
    const ssrHtml = renderToString(
      <DataSheet
        columns={createSheetColumns(COLUMNS)}
        data={ROWS.slice(0, 1)}
        getRowId={(r) => r.id}
        selection
      />
    );
    const theadHtml = ssrHtml.slice(ssrHtml.indexOf("<thead"), ssrHtml.indexOf("</thead>"));
    expect(theadHtml).toContain("--sheet-pin:48px");
    expect(theadHtml).toContain("sm:start-(--sheet-pin)");
    expect(theadHtml).not.toContain("inset-inline-start:48px");

    const toolbar = container.querySelector('[data-slot="sheet-toolbar"]') as HTMLElement;
    expect(toolbar.className).toContain("relative");

    const colsBtn = screen.getByRole("button", { name: "Columns" });
    expect(colsBtn.parentElement?.className).toContain("static");
    expect(colsBtn.parentElement?.className).toContain("sm:relative");
    fireEvent.click(colsBtn);
    const colsMenu = container.querySelector('[data-slot="sheet-columns-menu"]') as HTMLElement;
    expect(colsMenu.className).toContain("end-3");
    expect(colsMenu.className).toContain("sm:end-0");
    expect(colsMenu.className).toContain("max-w-[calc(100vw-2rem)]");
    fireEvent.click(colsBtn);

    const accentRow = container.querySelectorAll("tbody tr")[0] as HTMLElement;
    expect(accentRow).toHaveAttribute("data-tone", "accent");
    expect(accentRow.className).toContain("bg-primary/5");
    expect(accentRow.querySelector("td")?.className).toContain("border-s-primary");
    expect(accentRow.querySelector("td")?.className).toContain("[border-inline-start-style:ridge]");
    expect(accentRow.querySelector(".sr-only")?.textContent).toBe("Highlighted: ");

    // 3. EditableUrlCell & EditableMediaUrlCell WCAG 2.5.3 Label-in-Name, whitespace trimming, unedited blur no-op & unsafe URL blocking
    const onCommitNoop = vi.fn();
    const onCommitBlocked = vi.fn();
    const { container: urlContainer } = render(
      <div>
        <EditableUrlCell value={null} placeholder="Add website" onCommit={vi.fn()} />
        <EditableUrlCell value={null} onCommit={vi.fn()} />
        <EditableUrlCell value="https://abeta.dev" linkLabel="Company site" onCommit={onCommitNoop} />
        <EditableUrlCell
          value={null}
          placeholder="Add website"
          ariaLabel="Explicit website field"
          onCommit={vi.fn()}
        />
        <EditableUrlCell
          value="   "
          linkLabel="   "
          ariaLabel="   "
          placeholder="Add fallback"
          onCommit={onCommitBlocked}
        />
        <EditableMediaUrlCell value={null} placeholder="Add banner image" onCommit={vi.fn()} />
      </div>
    );

    // Meaningful visible placeholder is used directly in accessible name when empty & ariaLabel omitted
    expect(screen.getByRole("button", { name: "Add website" })).toBeInTheDocument();
    // Default dash-only "—" placeholder falls back cleanly to descriptive label
    expect(screen.getByRole("button", { name: "Edit URL cell" })).toBeInTheDocument();
    // Populated value includes visible label in accessible name (WCAG 2.5.3)
    const populatedBtn = screen.getByRole("button", { name: "Edit Company site" });
    expect(populatedBtn).toBeInTheDocument();
    // Explicit ariaLabel is always respected
    expect(screen.getByRole("button", { name: "Explicit website field" })).toBeInTheDocument();
    // Whitespace ariaLabel/linkLabel/value falls back cleanly without empty accessible names
    const fallbackBtn = screen.getByRole("button", { name: "Add fallback" });
    expect(fallbackBtn).toBeInTheDocument();
    // EditableMediaUrlCell mirrors the same Label-in-Name behavior
    expect(screen.getByRole("button", { name: "Add banner image" })).toBeInTheDocument();

    // Unedited Enter/blur on "https://abeta.dev" must NOT fire spurious onCommit("https://abeta.dev/")
    fireEvent.click(populatedBtn);
    const urlInput = screen.getByRole("textbox", { name: "Edit URL cell" });
    fireEvent.keyDown(urlInput, { key: "Enter" });
    expect(onCommitNoop).not.toHaveBeenCalled();

    // Unsafe protocols/protocol-relative/control chars are rejected
    fireEvent.click(fallbackBtn);
    const blockedInput = screen.getByRole("textbox", { name: "Edit URL cell" });
    for (const unsafe of ["data:text/html,<svg>", "vbscript:msgbox(1)", "//evil.example/x", "https://a.com/\u0007x"]) {
      fireEvent.change(blockedInput, { target: { value: unsafe } });
      fireEvent.keyDown(blockedInput, { key: "Enter" });
      expect(onCommitBlocked).not.toHaveBeenCalled();
    }
    fireEvent.keyDown(blockedInput, { key: "Escape" });

    expect((await axe.run(container)).violations).toEqual([]);
    expect((await axe.run(urlContainer)).violations).toEqual([]);
  });
});

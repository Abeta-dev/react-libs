import * as React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import axe from "axe-core";
import {
  DataSheet,
  createSheetColumns,
  migrateLegacyPrefs,
  normalizeSheetPrefs,
  parseSheetPrefs,
  resolveSelectionProps,
  serializeSheetPrefs,
  useSheetLoadMore,
  type DataSheetRowTone,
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

  it("rejects duplicate ids and id-less function accessors with node headers", () => {
    expect(() => createSheetColumns<Row>([{ accessor: "name", header: "A" }, { id: "name", header: "B" }])).toThrow(/duplicate/);
    expect(() => createSheetColumns<Row>([{ accessor: (r) => r.sku, header: <b>x</b> }])).toThrow(/needs an `id`/);
  });

  it("renders through DataSheet with pinned offsets summed across consecutive pinned columns", () => {
    const { container } = render(<DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} getRowId={(r) => r.id} />);
    expect(screen.getByText("₹100")).toBeInTheDocument();
    const first = container.querySelector('td[data-row="0"][data-col="0"]') as HTMLElement;
    const second = container.querySelector('td[data-row="0"][data-col="1"]') as HTMLElement;
    expect(first.style.insetInlineStart).toBe("0px");
    expect(second.style.insetInlineStart).toBe("120px");
    expect(second.className).toContain("sm:sticky");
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

  it("shows a 44px button, sets aria-busy while appending, announces politely and then reports completion", async () => {
    render(<Harness />);
    const grid = screen.getByRole("grid");
    expect(grid).not.toHaveAttribute("aria-busy");
    const button = screen.getByRole("button", { name: "Load more rows" });
    expect(button.className).toContain("min-h-11");
    await act(async () => {
      fireEvent.click(button);
    });
    await waitFor(() => expect(liveRegion(document.body)).toHaveTextContent("2 more rows loaded"));
    expect(grid).not.toHaveAttribute("aria-busy");
    expect(screen.getByText("All rows loaded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more rows" })).toBeNull();
  });

  it("exposes busy state through a controlled isLoadingMore flag", () => {
    render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} loadMore={() => undefined} hasMore isLoadingMore />
    );
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Loading more rows\u2026" })).toBeDisabled();
    expect(liveRegion(document.body)).toHaveTextContent("Loading more rows");
  });

  it("triggers loadMore once from ArrowDown on the last row and not while busy", async () => {
    let resolve: () => void = () => undefined;
    const loadMore = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        })
    );
    const { container } = render(
      <DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS.slice(0, 2)} getRowId={(r) => r.id} loadMore={loadMore} hasMore />
    );
    const last = container.querySelector('td[data-row="1"][data-col="0"]') as HTMLElement;
    fireEvent.click(last);
    await act(async () => {
      fireEvent.keyDown(last, { key: "ArrowDown" });
    });
    await act(async () => {
      fireEvent.keyDown(last, { key: "ArrowDown" });
    });
    expect(loadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("grid")).toHaveAttribute("aria-busy", "true");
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

  it("recovers from a rejected loadMore promise", async () => {
    const loadMore = vi.fn(() => Promise.reject(new Error("net")));
    render(<DataSheet columns={createSheetColumns(COLUMNS)} data={ROWS} loadMore={loadMore} hasMore />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more rows" }));
    });
    await waitFor(() => expect(screen.getByRole("grid")).not.toHaveAttribute("aria-busy"));
    expect(screen.getByRole("button", { name: "Load more rows" })).toBeEnabled();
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

describe("getRowTone", () => {
  it("adds data-tone, a distinct border style and screen-reader text (not color alone)", () => {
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
        getRowTone={(r) => tones[r.status]}
      />
    );
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[0]).toHaveAttribute("data-tone", "success");
    expect(rows[1]?.querySelector("td")?.className).toContain("dashed");
    expect(rows[2]?.querySelector("td")?.className).toContain("double");
    expect(rows[3]?.querySelector("td")?.className).toContain("dotted");
    expect(rows[4]).not.toHaveAttribute("data-tone");
    expect(rows[2]?.querySelector("td .sr-only")?.textContent).toBe("Error: ");
    expect(rows[4]?.querySelector("td .sr-only")).toBeNull();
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

describe("selection shorthand", () => {
  it("resolveSelectionProps: explicit props win, shorthand otherwise", () => {
    expect(resolveSelectionProps({})).toEqual({ enabled: false, value: undefined, onChange: undefined });
    expect(resolveSelectionProps({ selection: true }).enabled).toBe(true);
    const onChange = vi.fn();
    const r = resolveSelectionProps({ selection: { value: { a: true }, onChange } });
    expect(r).toEqual({ enabled: true, value: { a: true }, onChange });
    expect(resolveSelectionProps({ selection: true, enableRowSelection: false }).enabled).toBe(false);
    expect(resolveSelectionProps({ selection: { value: { a: true } }, rowSelection: { b: true } }).value).toEqual({ b: true });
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

  it("serialises with a version envelope and rejects newer schema versions", () => {
    const raw = serializeSheetPrefs({ density: "compact", sizing: { a: 80 } });
    expect(JSON.parse(raw)).toEqual({ v: 1, density: "compact", sizing: { a: 80 } });
    expect(parseSheetPrefs(raw)).toEqual({ prefs: { density: "compact", sizing: { a: 80 } }, versioned: true });
    expect(parseSheetPrefs('{"v":2,"density":"compact"}')).toBeNull();
    expect(parseSheetPrefs("not json")).toBeNull();
    expect(parseSheetPrefs(null)).toBeNull();
    expect(parseSheetPrefs('{"density":"compact"}')?.versioned).toBe(false);
  });

  it("normalizeSheetPrefs drops forbidden keys and wrong types", () => {
    const polluted = JSON.parse('{"sizing":{"__proto__":9,"a":"x","b":50},"visibility":{"c":false,"d":1},"density":"huge"}');
    expect(normalizeSheetPrefs(polluted)).toEqual({ sizing: { b: 50 }, visibility: { c: false } });
    expect(normalizeSheetPrefs(null)).toEqual({});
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
    fireEvent.click(screen.getByRole("button", { name: "Toggle row density" }));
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
    await waitFor(() => expect(host.querySelector('[data-slot="sheet-grid-scroll"]')).toHaveAttribute("data-density", "compact"));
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
});

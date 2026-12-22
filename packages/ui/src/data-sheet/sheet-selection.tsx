"use client";

import * as React from "react";
import type {
  ColumnDef,
  Row,
  RowSelectionState,
  Table as TanStackTable,
} from "@tanstack/react-table";
import { SHEET_FORBIDDEN_KEYS } from "./prefs-storage";
import { SheetCheckbox } from "./sheet-checkbox";
import {
  DEFAULT_DATA_SHEET_LABELS,
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetProps,
  type DataSheetSelection,
} from "./types";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export interface SelectionContextValue {
  selectAllRows: string;
  selectRow: (rowIndex: number) => string;
  onRowCheckboxChange: (rowId: string, canSelect: boolean, checked: boolean, shiftKey: boolean) => void;
}

export const SelectionContext = React.createContext<SelectionContextValue>({
  selectAllRows: DEFAULT_DATA_SHEET_LABELS.selectAllRows,
  selectRow: DEFAULT_DATA_SHEET_LABELS.selectRow,
  onRowCheckboxChange: () => undefined,
});

function SelectionHeaderCheckbox<TData>({ table }: { table: TanStackTable<TData> }) {
  const { selectAllRows } = React.useContext(SelectionContext);
  const selectableRows = table
    .getPreGroupedRowModel()
    .rows.filter((r) => r.getCanSelect());
  const noneSelectable = selectableRows.length === 0;
  const allSelected = !noneSelectable && selectableRows.every((r) => r.getIsSelected());
  const someSelected = !allSelected && selectableRows.some((r) => r.getIsSelected());
  return (
    <SheetCheckbox
      checked={allSelected}
      indeterminate={someSelected}
      disabled={noneSelectable}
      onCheckedChange={(checked) => table.toggleAllRowsSelected(checked)}
      ariaLabel={selectAllRows}
    />
  );
}

function SelectionRowCheckbox<TData>({ row }: { row: Row<TData> }) {
  const { selectRow, onRowCheckboxChange } = React.useContext(SelectionContext);
  const canSelect = row.getCanSelect();
  return (
    <SheetCheckbox
      checked={row.getIsSelected()}
      indeterminate={row.getIsSomeSelected()}
      disabled={!canSelect}
      onCheckedChange={(checked, shiftKey) =>
        onRowCheckboxChange(row.id, canSelect, checked, Boolean(shiftKey))
      }
      ariaLabel={selectRow(row.index)}
    />
  );
}

export function buildSelectionColumn<TData>(): ColumnDef<TData, unknown> {
  return {
    id: SELECT_COLUMN_ID,
    size: 48,
    minSize: 44,
    maxSize: 56,
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    meta: { pinned: "left", align: "center" } satisfies DataSheetColumnMeta<TData>,
    header: ({ table }) => <SelectionHeaderCheckbox table={table} />,
    cell: ({ row }) => <SelectionRowCheckbox row={row} />,
  };
}

/** Pure: resolves the `selection` shorthand against the explicit legacy props (explicit wins). */
export function resolveSelectionProps(
  props: Pick<
    DataSheetProps<unknown>,
    "selection" | "enableRowSelection" | "rowSelection" | "onRowSelectionChange"
  >
): {
  enabled: boolean;
  value: RowSelectionState | undefined;
  onChange: ((next: RowSelectionState) => void) | undefined;
} {
  const shorthand: DataSheetSelection | null | undefined = props.selection;
  const obj = typeof shorthand === "object" && shorthand !== null ? shorthand : undefined;
  return {
    enabled: props.enableRowSelection ?? (shorthand === true || obj !== undefined),
    value: props.rowSelection ?? obj?.value,
    onChange: props.onRowSelectionChange ?? obj?.onChange,
  };
}

export function useControlledRowSelection(
  controlledSelection: RowSelectionState | undefined,
  onRowSelectionChange: ((next: RowSelectionState) => void) | undefined
): [
  RowSelectionState,
  (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void,
] {
  const [internalSelection, setInternalSelection] = React.useState<RowSelectionState>({});
  const selectionState = controlledSelection ?? internalSelection;
  const selectionRef = React.useRef<RowSelectionState>(selectionState);

  useIsomorphicLayoutEffect(() => {
    selectionRef.current = selectionState;
  }, [selectionState]);

  const setSelection = React.useCallback(
    (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => {
      const next = typeof updater === "function" ? updater(selectionRef.current) : updater;
      selectionRef.current = next;
      if (controlledSelection === undefined) {
        setInternalSelection(next);
      }
      onRowSelectionChange?.(next);
    },
    [controlledSelection, onRowSelectionChange]
  );

  return [selectionState, setSelection];
}

function applySelectionRangeUpdate<TData>(
  prev: RowSelectionState,
  displayRows: ReadonlyArray<Row<TData>>,
  start: number,
  end: number,
  checked: boolean
): RowSelectionState {
  const next = new Map<string, boolean>();
  for (const [key, val] of Object.entries(prev)) {
    if (!SHEET_FORBIDDEN_KEYS.has(key) && val) {
      next.set(key, true);
    }
  }
  for (let i = start; i <= end; i += 1) {
    const candidate = displayRows.at(i);
    if (!candidate || !candidate.getCanSelect() || SHEET_FORBIDDEN_KEYS.has(candidate.id)) continue;
    if (checked) {
      next.set(candidate.id, true);
    } else {
      next.delete(candidate.id);
    }
  }
  return Object.fromEntries(next);
}

export function useShiftRowCheckboxHandler<TData>(
  tableRef: React.RefObject<TanStackTable<TData> | null>,
  setSelection: (
    updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)
  ) => void
): (rowId: string, canSelect: boolean, checked: boolean, shiftKey: boolean) => void {
  const lastAnchorRowIdRef = React.useRef<string | null>(null);
  const setSelectionRef = React.useRef(setSelection);

  useIsomorphicLayoutEffect(() => {
    setSelectionRef.current = setSelection;
  }, [setSelection]);

  return React.useCallback(
    (rowId: string, canSelect: boolean, checked: boolean, shiftKey: boolean) => {
      if (!canSelect) return;
      const tbl = tableRef.current;
      if (!tbl) return;
      const displayRows = tbl.getRowModel().rows;
      const currentPos = displayRows.findIndex((r) => r.id === rowId);
      if (currentPos === -1) return;

      const anchorId = lastAnchorRowIdRef.current;
      const anchorPos =
        shiftKey && anchorId !== null ? displayRows.findIndex((r) => r.id === anchorId) : -1;

      if (anchorPos !== -1) {
        const start = Math.min(anchorPos, currentPos);
        const end = Math.max(anchorPos, currentPos);
        setSelectionRef.current((prev) =>
          applySelectionRangeUpdate(prev, displayRows, start, end, checked)
        );
      } else {
        displayRows.at(currentPos)?.toggleSelected(checked);
      }

      lastAnchorRowIdRef.current = rowId;
    },
    [tableRef]
  );
}

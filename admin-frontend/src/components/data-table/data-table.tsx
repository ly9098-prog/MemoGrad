"use client";

import { useMemo, type ReactNode } from "react";
import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, Rows3 } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./data-table.module.css";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const tableFeaturesConfig = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
});

export type TableColumn<TData extends RowData = RowData> = {
  id?: string;
  header?: ReactNode | (() => ReactNode);
  accessorKey?: keyof TData | string;
  enableSorting?: boolean;
  align?: "left" | "right";
  cell?: (context: { row: { original: TData } }) => ReactNode;
};

function formatCellValue(value: unknown) {
  return value === undefined || value === null ? "—" : String(value);
}

export function DataTable<TData extends RowData>({
  data,
  columns,
  emptyText = "暂无数据",
  className,
  enableSorting = false,
  caption,
  initialSorting,
}: {
  data: TData[];
  columns: Array<TableColumn<TData>>;
  emptyText?: string;
  className?: string;
  /** Enable only when data contains the full set to be sorted on the client. */
  enableSorting?: boolean;
  caption?: string;
  initialSorting?: SortingState;
}) {
  const tableColumns = useMemo<Array<ColumnDef<typeof tableFeaturesConfig, TData, unknown>>>(
    () => columns.map((column, index) => {
      const rawHeader = column.header;
      const header = typeof rawHeader === "function"
        ? rawHeader
        : () => rawHeader;
      const cell = (context: { row: { original: TData } }) => (
        column.cell
          ? column.cell(context)
          : column.accessorKey === undefined
            ? "—"
            : formatCellValue((context.row.original as Record<string, unknown>)[String(column.accessorKey)])
      );

      if (column.accessorKey !== undefined) {
        return {
          id: column.id ?? String(column.accessorKey),
          accessorKey: column.accessorKey as never,
          enableSorting: column.enableSorting,
          sortUndefined: "last",
          header,
          cell,
        } as ColumnDef<typeof tableFeaturesConfig, TData, unknown>;
      }

      return {
        id: column.id ?? `column-${index}`,
        header,
        cell,
      } as ColumnDef<typeof tableFeaturesConfig, TData, unknown>;
    }),
    [columns],
  );

  const table = useTable({
    features: tableFeaturesConfig,
    columns: tableColumns,
    data,
    enableSorting,
    manualSorting: !enableSorting,
    enableMultiSort: false,
    sortDescFirst: false,
    initialState: { sorting: initialSorting ?? [] },
  });

  return (
    <div className={cn("admin-table-surface overflow-hidden rounded-[16px]", styles.surface, className)}>
      <TableContainer>
        <Table className="min-w-[760px]">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <TableHeader className={styles.header}>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header, index) => {
                  const sorted = header.column.getIsSorted();
                  const sortable = header.column.getCanSort();
                  const column = columns[index];
                  const SortIcon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
                  return (
                  <TableHead
                    key={header.id}
                    scope="col"
                    aria-sort={sortable ? sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none" : undefined}
                    className={cn("h-11 whitespace-nowrap py-1 text-[11px] font-medium", column?.align === "right" && styles.right)}
                  >
                    {header.isPlaceholder ? null : sortable ? (
                      <button
                        type="button"
                        className={styles.sortButton}
                        data-sorted={Boolean(sorted)}
                        onClick={() => header.column.toggleSorting()}
                      >
                        <table.FlexRender header={header} />
                        <SortIcon aria-hidden="true" />
                        <span className="sr-only">{sorted === "asc" ? "当前升序，点击降序" : sorted === "desc" ? "当前降序，点击取消排序" : "点击升序排列"}</span>
                      </button>
                    ) : <table.FlexRender header={header} />}
                  </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} className={cn("hover:bg-accent/35", styles.row)}>
                  {row.getAllCells().map((cell, index) => (
                    <TableCell key={cell.id} className={cn("py-3.5 text-[12px] text-foreground", styles.cell, columns[index]?.align === "right" && styles.right)}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={tableColumns.length} className="py-14 text-center text-xs text-muted-foreground">
                  <Rows3 className="mx-auto mb-3 h-6 w-6 opacity-40" aria-hidden="true" />
                  {emptyText}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataTable, type TableColumn } from "./data-table";

describe("DataTable", () => {
  type Row = { name: string; status: string };
  const columns: Array<TableColumn<Row>> = [
    { id: "name", header: "名称", accessorKey: "name" },
    {
      id: "status",
      header: "状态",
      cell: ({ row }) => row.original.status,
    },
  ];

  it("renders rows through the shared table primitives", () => {
    const Table = DataTable<Row>;
    const markup = renderToStaticMarkup(
      createElement(Table, {
        data: [{ name: "策略 A", status: "启用" }],
        columns,
      }),
    );

    expect(markup).toContain('data-slot="table-container"');
    expect(markup).toContain('data-slot="table"');
    expect(markup).toContain("策略 A");
    expect(markup).toContain("启用");
  });

  it("keeps the empty state and column span", () => {
    const Table = DataTable<Row>;
    const markup = renderToStaticMarkup(
      createElement(Table, {
        data: [],
        columns,
        emptyText: "暂无实验",
      }),
    );

    expect(markup).toContain("暂无实验");
    expect(markup).toContain('colSpan="2"');
  });

  it("sorts numeric accessors rather than formatted cell text", () => {
    const markup = renderToStaticMarkup(createElement(DataTable<{ count: number }>, {
      data: [{ count: 100 }, { count: 2 }, { count: 11 }],
      columns: [{ id: "count", header: "曝光", accessorKey: "count", cell: ({ row }) => `${row.original.count} 次` }],
      enableSorting: true,
      initialSorting: [{ id: "count", desc: false }],
    }));
    expect(markup.indexOf("2 次")).toBeLessThan(markup.indexOf("11 次"));
    expect(markup.indexOf("11 次")).toBeLessThan(markup.indexOf("100 次"));
    expect(markup).toContain('aria-sort="ascending"');
  });

  it("preserves incoming server order unless client sorting is enabled", () => {
    const markup = renderToStaticMarkup(createElement(DataTable<{ count: number }>, {
      data: [{ count: 100 }, { count: 2 }],
      columns: [{ id: "count", header: "曝光", accessorKey: "count" }],
    }));
    expect(markup).not.toContain("aria-sort");
    expect(markup.indexOf(">100<")).toBeLessThan(markup.indexOf(">2<"));
  });
});

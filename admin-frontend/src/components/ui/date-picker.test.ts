import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DatePicker } from "./date-picker";

describe("DatePicker", () => {
  it("renders a single date with weekday", () => {
    const html = renderToStaticMarkup(
      createElement(DatePicker, {
        value: "2026-12-25",
        ariaLabel: "发布日期",
        onChange: vi.fn(),
      }),
    );
    expect(html).toContain("2026/12/25 周五");
    expect(html).toContain('aria-label="发布日期：2026年12月25日 周五"');
  });

  it("renders date and time for datetime mode", () => {
    const html = renderToStaticMarkup(
      createElement(DatePicker, {
        mode: "datetime",
        value: "2026-12-25T04:30",
        ariaLabel: "计划发送时间",
        onChange: vi.fn(),
      }),
    );
    expect(html).toContain("2026/12/25 周五 04:30");
    expect(html).toContain('aria-label="计划发送时间：2026年12月25日 周五 04:30"');
  });

  it("shows the mode-specific placeholder when empty", () => {
    const dateHtml = renderToStaticMarkup(
      createElement(DatePicker, { value: "", onChange: vi.fn() }),
    );
    const datetimeHtml = renderToStaticMarkup(
      createElement(DatePicker, { mode: "datetime", value: "", onChange: vi.fn() }),
    );
    expect(dateHtml).toContain("选择日期");
    expect(datetimeHtml).toContain("选择日期和时间");
  });
});

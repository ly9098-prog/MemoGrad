import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnimatedNumber, NumberFlowMotionScope } from "./animated-number";

describe("AnimatedNumber performance boundaries", () => {
  it("keeps core metrics on NumberFlow", () => {
    const html = renderToStaticMarkup(createElement(AnimatedNumber, { value: 1234 }));
    expect(html).toContain("<number-flow-react");
    expect(html).toContain('aria-label="1,234"');
  });

  it("renders disabled motion without a custom element and preserves visible formatting", () => {
    const html = renderToStaticMarkup(createElement(AnimatedNumber, {
      value: 1234.5, animated: false, prefix: "约 ", suffix: " 题",
      format: { minimumFractionDigits: 2, maximumFractionDigits: 2 },
      ariaLabel: "已完成题量", className: "readout",
    }));
    expect(html).not.toContain("number-flow-react");
    expect(html).toContain("约 1,234.50 题");
    expect(html).toContain('aria-label="已完成题量"');
    expect(html).toContain("readout");
  });

  it("inherits a static scope while allowing explicit animated metrics", () => {
    const html = renderToStaticMarkup(NumberFlowMotionScope({ enabled: false, children: [
        createElement(AnimatedNumber, { key: "static", value: "80.0%" }),
        createElement(AnimatedNumber, { key: "core", value: 42, animated: true }),
    ] }));
    expect(html.match(/<number-flow-react/g)).toHaveLength(1);
    expect(html).toContain('aria-label="80.0%"');
    expect(html).toContain(">80.0%</span>");
  });

  it("keeps null and non-numeric values readable", () => {
    const html = renderToStaticMarkup(createElement(AnimatedNumber, {
      value: null, animated: false, fallback: "暂无数据",
    }));
    expect(html).toContain("暂无数据");
    expect(html).not.toContain("number-flow-react");
  });
});

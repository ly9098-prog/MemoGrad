import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnimatedDigits } from "./animated-digits";

describe("AnimatedDigits", () => {
  it("renders formatted numbers through NumberFlow with an accessible fallback", () => {
    const html = renderToStaticMarkup(
      createElement(AnimatedDigits, { value: "1,234.5", metricKey: "activity:test" }),
    );

    expect(html).toContain("<number-flow-react");
    expect(html).toContain('aria-label="1,234.5"');
    expect(html).toContain("1,234.5");
  });

  it("keeps placeholder values readable when no numeric value is available", () => {
    const html = renderToStaticMarkup(createElement(AnimatedDigits, { value: "--" }));

    expect(html).toContain("--");
    expect(html).not.toContain("<number-flow-react");
  });

  it("keeps percentage and compact unit formatting through NumberFlow", () => {
    const percent = renderToStaticMarkup(createElement(AnimatedDigits, { value: "80.0%" }));
    const compact = renderToStaticMarkup(createElement(AnimatedDigits, { value: "12.35K" }));

    expect(percent).toContain("<number-flow-react");
    expect(percent).toContain('aria-label="80.0%"');
    expect(percent).toContain("80.0%");
    expect(compact).toContain("<number-flow-react");
    expect(compact).toContain('aria-label="12.35K"');
    expect(compact).toContain("12.35K");
  });
});

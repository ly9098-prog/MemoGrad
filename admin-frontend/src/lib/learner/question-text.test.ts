import { describe, expect, it } from "vitest";
import { questionStemText, questionText } from "./question-text";

describe("question text projection", () => {
  it("prefers canonical stem fields", () => {
    expect(questionText({ text: "题干", stem: "首选题干" })).toBe("首选题干");
    expect(questionStemText({ content: { content_text: "备用题干" } })).toBe(
      "备用题干",
    );
  });

  it("skips option-owned segments and keeps code/table previews", () => {
    const text = questionText({
      segments: [
        { type: "text", text: "阅读程序：" },
        { type: "text", text: "A. 选项", option_key: "A" },
        { type: "code", code: "int main() { return 0; }" },
        { type: "table", markdown: "| A | B |" },
      ],
    });
    expect(text).toContain("阅读程序：");
    expect(text).toContain("int main()");
    expect(text).toContain("| A | B |");
    expect(text).not.toContain("选项");
  });

  it("returns an empty string when only option segments exist", () => {
    expect(
      questionText({
        segments: [{ type: "text", text: "A. 选项", option_key: "A" }],
      }),
    ).toBe("");
  });
});


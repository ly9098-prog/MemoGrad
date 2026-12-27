import { describe, expect, it } from "vitest";
import { sanitizeQuestionImageSrc } from "@/components/questions/question-image-field";

describe("sanitizeQuestionImageSrc", () => {
  it("keeps same-origin paths and supported remote image URLs", () => {
    expect(sanitizeQuestionImageSrc("/static/question-assets/a.png")).toBe(
      "/static/question-assets/a.png",
    );
    expect(sanitizeQuestionImageSrc("https://cdn.example.test/a.png?v=2")).toBe(
      "https://cdn.example.test/a.png?v=2",
    );
  });

  it("keeps upload preview blob URLs but rejects active or inline schemes", () => {
    expect(sanitizeQuestionImageSrc("blob:https://xzshub.top/123")).toBe(
      "blob:https://xzshub.top/123",
    );
    expect(sanitizeQuestionImageSrc("javascript:alert(1)")).toBe("");
    expect(sanitizeQuestionImageSrc("data:image/svg+xml,<svg/>")).toBe("");
    expect(sanitizeQuestionImageSrc("file:///etc/passwd")).toBe("");
    expect(sanitizeQuestionImageSrc("")).toBe("");
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PracticeResultState } from "@/lib/learner/practice";
import { PracticeResultView } from "./practice-result";

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/auth/auth-store", () => ({ useAuthStore: () => 1 }));

const result: PracticeResultState = {
  subjectId: 1, subjectName: "数据结构", requestId: "preview-test",
  finishedAtMs: 1000, durationSec: 60, returnTo: null,
  questions: [101, 102, 103].map((id) => ({
    id, question_version_id: id, question_version: 1, subject_id: 1,
    subject_code: "data_structure", subject_name: "数据结构",
    question_type: "single_choice", content: { stem: `题目 ${id}` },
    options: { A: "选项 A", B: "选项 B" }, knowledge_points: [], difficulty: 3, image_url: [],
  })),
  answers: { "101": "A", "102": "B" },
  response: { total_correct: 1, total_wrong: 1, total_skipped: 1, trace_id: null, knowledge_session: null, results: [
    { question_id: 101, is_correct: true, correct_answer: "A", analysis: "解析一" },
    { question_id: 102, is_correct: false, correct_answer: "A", analysis: "解析二" },
  ].map((row) => ({ ...row, status: "answered", knowledge_points: [], is_wrong_added: false, wrong_question_id: null, error_diagnosis: null })) },
};

function render(mode: string | null = null) {
  vi.stubGlobal("window", { localStorage: { getItem: () => mode } });
  return renderToStaticMarkup(createElement(PracticeResultView, { result, onExit: vi.fn(), onNewPractice: vi.fn() }));
}

afterEach(() => vi.unstubAllGlobals());

describe("practice result review", () => {
  it("starts on the first wrong question with analysis collapsed and linked to an inert panel", () => {
    const html = render();
    expect(html).toContain('id="practice-review-question-102"');
    expect(html).not.toContain('id="practice-review-question-101"');
    expect(html).toMatch(/aria-expanded="false" aria-controls="([^"]+)"/);
    const id = html.match(/aria-expanded="false" aria-controls="([^"]+)"/)?.[1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('data-open="false" aria-hidden="true" inert=""');
  });

  it("restores vertical browsing with an anchor per question and reserves the inactive pager", () => {
    const html = render("vertical");
    for (const id of [101, 102, 103]) expect(html).toContain(`id="practice-review-question-${id}"`);
    expect(html).toContain('data-hidden="true" aria-hidden="true" inert=""');
    expect(html.match(/data-open="false" aria-hidden="true" inert=""/g)).toHaveLength(2);
    expect(html).toContain("本题未作答，未计入正确率");
  });

  it("falls back to question browsing when local storage is blocked", () => {
    vi.stubGlobal("window", { get localStorage() { throw new Error("blocked"); } });
    const html = renderToStaticMarkup(createElement(PracticeResultView, { result, onExit: vi.fn(), onNewPractice: vi.fn() }));
    expect(html).toContain('data-hidden="false"');
    expect(html).toContain('id="practice-review-question-102"');
  });
});

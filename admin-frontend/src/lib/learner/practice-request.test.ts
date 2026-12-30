import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PracticeQuestionsResponse } from "@/lib/api/learner-types";
import { learnerGet } from "./api";
import { requestPracticeBatch } from "./practice-request";

vi.mock("./api", () => ({ learnerGet: vi.fn() }));
const get = vi.mocked(learnerGet);
const config = { subjectId: 301, subjectName: "数据结构", mode: "sequential" as const, count: 30 };
const diagnosis = { subject_id: 301, primary_recommendation: {
  knowledge_point_id: 3010, route_params: { count: 12, include_descendants: 1 },
} };
const batch = { questions: [{ id: 1 }], mode: "random", knowledge_scope: {
  root_knowledge_point_id: 3010, include_descendants: true, knowledge_point_count: 2,
} } as PracticeQuestionsResponse;

beforeEach(() => get.mockReset());

describe("diagnosed practice launch", () => {
  it("uses the recommended count and chapter instead of a stored or deep-link count", async () => {
    get.mockResolvedValueOnce(diagnosis).mockResolvedValueOnce(batch);
    const result = await requestPracticeBatch(config, new AbortController().signal);
    expect(get.mock.calls.map(call => call[0])).toEqual(["/study-hub/knowledge-diagnosis", "/practice/questions"]);
    expect(get.mock.calls[1][1]).toMatchObject({ count: 12, mode: "random", knowledge_point_id: 3010,
      include_descendants: 1, exclude_answered: false });
    expect(result.config).toMatchObject({ count: 12, mode: "random", knowledgePointId: 3010 });
    expect(config.count).toBe(30);
  });

  it.each([0, -1, 51, 1.5, undefined])("rejects invalid recommended count %s without unscoped fallback", async count => {
    get.mockResolvedValueOnce({ ...diagnosis, primary_recommendation: {
      ...diagnosis.primary_recommendation, route_params: { count },
    } });
    await expect(requestPracticeBatch(config, new AbortController().signal)).rejects.toThrow("章节推荐暂不可用");
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("rejects empty chapter batches before the workspace clears the setup URL", async () => {
    get.mockResolvedValueOnce(diagnosis).mockResolvedValueOnce({ ...batch, questions: [] });
    await expect(requestPracticeBatch(config, new AbortController().signal)).rejects.toThrow("当前范围暂无可用题目");
    expect(config).toMatchObject({ mode: "sequential", count: 30 });
  });

  it("rejects mismatched subject or chapter and stops after cancellation", async () => {
    get.mockResolvedValueOnce({ ...diagnosis, subject_id: 302 });
    await expect(requestPracticeBatch(config, new AbortController().signal)).rejects.toThrow("学科不匹配");
    expect(get).toHaveBeenCalledTimes(1);
    get.mockReset();
    get.mockResolvedValueOnce(diagnosis).mockResolvedValueOnce({ ...batch, knowledge_scope: null });
    await expect(requestPracticeBatch(config, new AbortController().signal)).rejects.toThrow("范围不匹配");
    get.mockReset();
    const controller = new AbortController();
    get.mockImplementationOnce(async () => { controller.abort(); return diagnosis; });
    await expect(requestPracticeBatch(config, controller.signal)).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each(["random", "smart"] as const)("keeps manual count for %s without diagnosis", async mode => {
    get.mockResolvedValueOnce(batch);
    await requestPracticeBatch({ ...config, mode }, new AbortController().signal);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe("/practice/questions");
    expect(get.mock.calls[0][1]).toMatchObject({ count: 30, mode, include_descendants: undefined });
  });

  it("uses the explicit leaf knowledge scope without broadening to descendants", async () => {
    get.mockResolvedValueOnce(batch);
    await requestPracticeBatch({ ...config, mode: "random", knowledgePointId: 3011, includeDescendants: false }, new AbortController().signal);
    expect(get.mock.calls[0][1]).toMatchObject({ knowledge_point_id: 3011, include_descendants: 0 });
  });

  it("keeps targeted redo independent of diagnosis", async () => {
    get.mockResolvedValueOnce(batch);
    await requestPracticeBatch({ ...config, mode: "random", count: 2, questionIds: [1, 2] }, new AbortController().signal);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1]).toMatchObject({ count: 2, question_ids: "1,2", mode: "random" });
  });
});

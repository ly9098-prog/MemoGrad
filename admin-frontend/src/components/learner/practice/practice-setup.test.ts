import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { PracticeSetup } from "./practice-setup";

const { subject, queries, get } = vi.hoisted(() => ({
  subject: {
    subject_id: 301, subject_name: "数据结构", subject_code: "", children: [],
    has_children: undefined as boolean | undefined,
  },
  queries: [] as Array<{ queryKey: unknown[]; queryFn: () => Promise<unknown> }>,
  get: vi.fn(),
}));

vi.mock("./practice-scroll", () => ({ useResetPracticeScrollOnMount: vi.fn() }));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: { learnerUser: { id: number } }) => unknown) => select({ learnerUser: { id: 1 } }),
}));
vi.mock("@/lib/learner/api", () => ({ learnerGet: get }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (query: typeof queries[number]) => {
    queries.push(query);
    return { data: [subject], isLoading: false };
  },
}));

beforeEach(() => {
  queries.length = 0;
  get.mockReset().mockResolvedValue([subject]);
  subject.subject_name = "数据结构";
  subject.subject_code = "";
  subject.has_children = undefined;
});

it("requests available subjects with a cache distinct from the full mistakes catalog", async () => {
  renderToStaticMarkup(createElement(PracticeSetup, {
    initial: {}, loading: false, error: null,
    onStart: vi.fn(), resumeDraft: null, onResumeDraft: vi.fn(), onDiscardDraft: vi.fn(),
  }));
  expect(queries[0].queryKey).toEqual(["learner", 1, "practice-subjects", "available"]);
  await queries[0].queryFn();
  expect(get).toHaveBeenCalledExactlyOnceWith("/practice/subjects", { available_only: true });
});

it("blocks sequential practice when the catalog has children pruned from the available tree", () => {
  subject.has_children = true;
  const html = renderToStaticMarkup(createElement(PracticeSetup, {
    initial: { subjectId: 301, mode: "sequential" }, loading: false, error: null,
    onStart: vi.fn(), resumeDraft: null, onResumeDraft: vi.fn(), onDiscardDraft: vi.fn(),
  }));
  expect(html).toContain("顺序推进需选择子科目");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>开始练习/);
});

it("disables slider and every count shortcut only for chapter diagnosis mode", () => {
  for (const mode of ["sequential", "random", "smart"] as const) {
    const html = renderToStaticMarkup(createElement(PracticeSetup, {
      initial: { subjectId: 301, mode, count: 30 }, loading: false, error: null,
      onStart: vi.fn(), resumeDraft: null, onResumeDraft: vi.fn(), onDiscardDraft: vi.fn(),
    }));
    const shortcuts = [...html.matchAll(/<button[^>]*aria-label="\d+ 题"[^>]*>/g)].map(match => match[0]);
    expect(shortcuts.length).toBeGreaterThan(0);
    for (const shortcut of shortcuts) expect(shortcut.includes('disabled=""')).toBe(mode === "sequential");
    expect(html.includes('aria-valuetext="由章节诊断自动确定"')).toBe(mode === "sequential");
    if (mode === "sequential") expect(html).not.toContain("约 60 分钟");
  }
});

it("renders each cover with its brand, practice copy, and supplied subject artwork", () => {
  for (const [name, code, image] of [
    ["数据结构", "", "data_structure"],
    ["组成原理", "computer_organization", "computer_organization"],
    ["操作系统", "", "operating_system"],
    ["计算机网络", "", "computer_network"],
    ["自定义科目", "custom", null],
  ] as const) {
    subject.subject_name = name;
    subject.subject_code = code;
    const html = renderToStaticMarkup(createElement(PracticeSetup, {
      initial: { subjectId: 301, mode: "smart", count: 30 }, loading: false, error: null,
      onStart: vi.fn(), resumeDraft: null, onResumeDraft: vi.fn(), onDiscardDraft: vi.fn(),
    }));
    expect(html).toContain("MemoGrad");
    expect(html).toContain("<strong");
    expect(html).toContain(`${name} · 智能推荐 · 30 题`);
    if (image) {
      expect(html).toContain(`/images/practice-${image}.webp`);
    } else {
      expect(html).not.toContain("/images/practice-");
    }
  }
  subject.subject_name = "数据结构";
  subject.subject_code = "";
});

it("falls back to the Chinese subject name when the subject code has no mapped cover", () => {
  subject.subject_name = "数据结构";
  subject.subject_code = "legacy_data_structure";
  const html = renderToStaticMarkup(createElement(PracticeSetup, {
    initial: { subjectId: 301, mode: "smart", count: 30 }, loading: false, error: null,
    onStart: vi.fn(), resumeDraft: null, onResumeDraft: vi.fn(), onDiscardDraft: vi.fn(),
  }));
  expect(html).toContain("/images/practice-data_structure.webp");
});

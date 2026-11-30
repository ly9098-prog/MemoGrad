import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PracticeSetup } from "./practice-setup";

vi.mock("./practice-scroll", () => ({ useResetPracticeScrollOnMount: vi.fn() }));
vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: { learnerUser: { id: number } }) => unknown) => select({ learnerUser: { id: 1 } }),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({
  data: [{ subject_id: 301, subject_name: "数据结构", children: [] }], isLoading: false,
}) }));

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

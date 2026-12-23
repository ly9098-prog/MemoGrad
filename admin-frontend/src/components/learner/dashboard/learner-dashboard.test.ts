import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { LearnerDashboard } from "./learner-dashboard";

const { queries, get } = vi.hoisted(() => ({
  queries: [] as Array<{ queryKey: unknown[]; queryFn: () => Promise<unknown> }>,
  get: vi.fn(),
}));

vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({ learnerUser: { id: 1 } }),
}));
vi.mock("@/lib/learner/api", () => ({ learnerGet: get }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (query: typeof queries[number]) => {
    queries.push(query);
    return { data: undefined, isLoading: true, isError: false };
  },
}));
vi.mock("./dashboard-trend", () => ({ DashboardTrend: () => null }));
vi.mock("./dashboard-heatmap", () => ({ DashboardHeatmap: () => null }));
vi.mock("./dashboard-panels", () => ({
  NewLearnerOnboarding: () => null,
  PracticeHistory: () => null,
  ReviewRiskPanel: () => null,
  SubjectPanel: () => null,
  WeakTopicPanel: () => null,
}));
vi.mock("../ui/mini-program", () => ({ MiniProgram: () => null }));

it("loads the ranking through the deployed insights API and unwraps its response", async () => {
  queries.length = 0;
  const ranking = { data_available: true, items: [{ knowledge_point_id: 7, name: "树" }] };
  get.mockResolvedValue({ weak_topic_ranking: ranking });
  renderToStaticMarkup(createElement(LearnerDashboard));
  const query = queries.find(({ queryKey }) => queryKey.includes("dashboard-weak-topics"));
  expect(query).toBeDefined();
  expect(await query!.queryFn()).toEqual(ranking);
  expect(get).toHaveBeenCalledExactlyOnceWith("/stats/dashboard-insights", {
    include_subjects: false, include_topics: true,
  });
});

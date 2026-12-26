import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { DashboardV2Response } from "@/lib/api/learner-types";
import { LearnerDashboard } from "./learner-dashboard";

const { queries, get, state } = vi.hoisted(() => ({
  queries: [] as Array<{ queryKey: unknown[]; queryFn: () => Promise<unknown> }>,
  get: vi.fn(),
  state: { dashboardData: null as DashboardV2Response | null },
}));

vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({ learnerUser: { id: 1 } }),
}));
vi.mock("@/lib/learner/api", () => ({ learnerGet: get }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (query: typeof queries[number]) => {
    queries.push(query);
    if (query.queryKey[2] === "dashboard-v2" && state.dashboardData) {
      return { data: state.dashboardData, isLoading: false, isError: false, isSuccess: true };
    }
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

it("renders learner workbench summary metrics with NumberFlow", () => {
  state.dashboardData = {
    overview: {
      total_questions: 120,
      total_correct: 96,
      total_wrong: 24,
      accuracy: 0.8,
      today_questions: 18,
      today_correct: 15,
      today_accuracy: 0.8333,
      today_duration_sec: 1200,
      consecutive_days: 6,
      due_review_count: 7,
      wrong_question_count: 24,
      mastered_wrong_count: 10,
      mastery_rate: 0.4167,
    },
    recommendation: {
      priority: "normal",
      title: "继续练习",
      desc: "保持今天的练习节奏。",
      tags: [],
      cta_text: "开始刷题",
      cta_type: "practice",
    },
    trends: {
      days: 7,
      points: [],
      previous_points: [],
      total_questions: 18,
      active_days: 1,
      avg_accuracy: 0.8333,
      previous_total_questions: 0,
      previous_active_days: 0,
      previous_avg_accuracy: 0,
      summary: "",
    },
    subjects: { items: [], strongest: null, weakest: null, total_questions: 120 },
    review_risk: { high_forget_count: 0, stuck_questions: 0, pseudo_mastered_count: 0, top_topics: [] },
    growth: { level: 2, level_title: "Lv.2", level_progress_pct: 40, streak_title: "", featured_badges: [] },
    adaptive: null,
    yearly_summary: null,
  };
  queries.length = 0;

  const html = renderToStaticMarkup(createElement(LearnerDashboard));

  expect(html).toContain("<number-flow-react");
  expect(html).toContain('aria-label="80%"');
  expect(html).toContain('aria-label="18"');
  expect(html).toContain('aria-label="7"');
  state.dashboardData = null;
});

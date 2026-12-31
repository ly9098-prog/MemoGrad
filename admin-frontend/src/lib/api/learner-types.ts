/**
 * 用户端（learner）API 类型。
 *
 * 与后端 `backend/app/schemas/{practice,stats_v2,dashboard_insights,wrong_question,mastery}.py`
 * 对齐。这里只声明 Web 用户端实际消费的字段；未知字段由调用方忽略。
 */

// ── 公共 ──

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
};

// ── 科目 / 知识点 ──

export type LearnerSubjectNode = {
  subject_id: number;
  subject_code: string;
  subject_name: string;
  display_name: string;
  product_code: string;
  parent_id: number | null;
  level: number;
  path?: string | null;
  sort_order: number;
  has_children?: boolean;
  children: LearnerSubjectNode[];
};

// ── 练习 ──

export type PracticeMode = "random" | "smart" | "similar" | "sequential";

export type PracticeQuestion = {
  id: number;
  question_version_id: number;
  question_version: number;
  subject_id: number;
  subject_code?: string;
  subject_name?: string;
  question_type: string;
  content: Record<string, unknown>;
  options?: Record<string, string> | null;
  knowledge_points?: unknown[] | null;
  difficulty: number;
  image_url?: unknown[] | null;
  trace_id?: string | null;
  recommend_reason?: string | null;
  recommend_score?: number | null;
  strategy?: string | null;
  similarity?: number | null;
};

export type SequentialPracticeProgress = {
  subject_id: number;
  total_questions: number;
  completed_questions: number;
  remaining_questions: number;
  cycle_completed: boolean;
  next_question_id: number | null;
};

export type PracticeKnowledgeScope = {
  root_knowledge_point_id: number;
  root_name: string;
  include_descendants: boolean;
  knowledge_point_count: number;
};

export type PracticeQuestionsResponse = {
  questions: PracticeQuestion[];
  total: number;
  mode: PracticeMode;
  trace_id: string | null;
  request_id: string | null;
  sequential_progress: SequentialPracticeProgress | null;
  knowledge_scope: PracticeKnowledgeScope | null;
  batch_token: string | null;
  submission_request_id: string | null;
};

export type PracticeAnswerResult = {
  question_id: number;
  is_correct: boolean;
  correct_answer: string;
  status: string;
  analysis: string | null;
  knowledge_points: unknown[] | null;
  is_wrong_added: boolean;
  wrong_question_id: number | null;
  error_diagnosis: Record<string, unknown> | null;
};

export type PracticeKnowledgeSession = {
  practice_mode: "knowledge_chapter" | "knowledge_point";
  root_knowledge_point_id: number;
  root_name: string;
  include_descendants: boolean;
  knowledge_point_count: number;
};

export type PracticeBatchSubmitResponse = {
  results: PracticeAnswerResult[];
  total_correct: number;
  total_wrong: number;
  total_skipped: number;
  trace_id: string | null;
  knowledge_session: PracticeKnowledgeSession | null;
};

// ── 今日复习（与后端 review_scheduler 契约对齐） ──

export type ReviewQuestion = {
  schedule_id: number;
  question_id: number;
  question_version_id: number;
  occurrence_seq: number;
  subject_id: number | null;
  subject_code: string;
  subject_name: string;
  question_type: string;
  stem: string;
  options: Record<string, string>;
  content: Record<string, unknown>;
  knowledge_points: string[];
  image_url: unknown[] | string | null;
  interval: number;
  repetitions: number;
  ease_factor: number;
  algorithm_version: string;
  review_stage: string;
  priority_reason?: string;
};

export type ReviewOverview = {
  date: string;
  today_due_count: number;
  today_completed_count: number;
  today_remaining_count: number;
  today_overdue_count: number;
  today_new_due_count: number;
  estimated_minutes: number;
  recommended_today_count: number;
  beyond_recommended_count: number;
  budget_source: string;
  days_to_exam: number | null;
  exam_phase: string;
  priority_note: string;
  plan_target_date: string | null;
  plan_expired: boolean;
  batch_size: number;
  current_batch_no: number;
  total_batch_count: number;
  remaining_batch_count: number;
  all_question_ids: number[];
  completed_question_ids: number[];
  remaining_question_ids: number[];
  has_due_review: boolean;
  is_completed: boolean;
};

export type ReviewNextBatchResponse = {
  session_id: string;
  group_id: string;
  batch_no: number;
  total_batch_count: number;
  batch_size: number;
  today_due_count: number;
  today_completed_count: number;
  today_remaining_count: number;
  questions: ReviewQuestion[];
};

export type ReviewGradeResult = {
  schedule_id: number;
  question_id: number;
  question_version_id: number;
  occurrence_seq: number;
  request_id: string;
  success: boolean;
  error: string | null;
  error_code: string | null;
  retryable: boolean;
  refresh_required: boolean;
  is_correct: boolean;
  correct_answer: string;
  rating: number;
  algorithm_version: string;
  review_stage?: string;
  analysis: string | null;
  interval_after: number;
  ease_factor_after: number;
  next_review_at: string | null;
  mastery_percent: number;
  mastered: boolean;
  wrong_question_id: number | null;
};

export type ReviewGradeResponse = {
  results: ReviewGradeResult[];
  total: number;
  correct_count: number;
  wrong_count: number;
};

export type ReviewVariant = {
  question_id: number;
  question_version_id: number;
  subject_id: number | null;
  question_type: string;
  stem: string;
  knowledge_points: string[];
};

export type ReviewVariantsResponse = {
  success: boolean;
  reason: string;
  knowledge_points: string[];
  variants: ReviewVariant[];
};

export type ReviewTodayResult = {
  date: string;
  today_due_count: number;
  today_completed_count: number;
  correct_count: number;
  wrong_count: number;
  skipped_count: number;
  mastered_count: number;
  accuracy: number;
  completion_rate: number;
  updated_schedule_count: number;
  tomorrow_due_count: number;
  subject_stats: Array<Record<string, unknown>>;
  is_completed: boolean;
};

export type PracticeKnowledgePointChange = {
  knowledge_point_id: number;
  name: string;
  question_count: number;
  correct_count: number;
  wrong_count: number;
  mastery_before: number | null;
  mastery_after: number | null;
  mastery_delta: number | null;
  confidence_after: number;
  status_after: string;
};

export type PracticeChapterProgress = {
  root_knowledge_point_id: number;
  root_name: string;
  mastery_before: number | null;
  mastery_after: number | null;
  mastery_delta: number | null;
};

export type PracticeKnowledgeSummary = {
  request_id: string;
  status: "processing" | "ready" | "unavailable";
  practice_mode: "knowledge_chapter" | "knowledge_point" | "general";
  projection_pending_count: number;
  scope: PracticeKnowledgeScope | null;
  chapter: PracticeChapterProgress | null;
  touched_knowledge_point_count: number;
  points: PracticeKnowledgePointChange[];
};

export type PracticeRecordItem = {
  id: number;
  question_id: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  question_type: string;
  user_answer: string;
  is_correct: boolean;
  used_time: number | null;
  answered_at: string;
};

// ── 学习看板 ──

export type DashboardOverviewV2 = {
  total_questions: number;
  total_correct: number;
  total_wrong: number;
  accuracy: number;
  today_questions: number;
  today_correct: number;
  today_accuracy: number;
  today_duration_sec: number;
  consecutive_days: number;
  due_review_count: number;
  wrong_question_count: number;
  mastered_wrong_count: number;
  mastery_rate: number;
};

export type DashboardRecommendationV2 = {
  priority: string;
  title: string;
  desc: string;
  tags: string[];
  cta_text: string;
  cta_type: string;
};

export type DashboardTrendPointV2 = {
  date: string;
  questions: number;
  correct: number;
  accuracy: number;
};

export type DashboardTrendsV2 = {
  days: number;
  points: DashboardTrendPointV2[];
  previous_points: DashboardTrendPointV2[];
  total_questions: number;
  active_days: number;
  avg_accuracy: number;
  previous_total_questions: number;
  previous_active_days: number;
  previous_avg_accuracy: number;
  summary: string;
};

export type DashboardSubjectItemV2 = {
  subject_id: number;
  subject_code: string;
  subject_name: string;
  label: string;
  total_questions: number;
  correct_count: number;
  wrong_count: number;
  accuracy: number;
  total_duration_sec: number;
};

export type DashboardSubjectAnalysisV2 = {
  items: DashboardSubjectItemV2[];
  strongest: DashboardSubjectItemV2 | null;
  weakest: DashboardSubjectItemV2 | null;
  total_questions: number;
};

export type DashboardReviewRiskV2 = {
  high_forget_count: number;
  stuck_questions: number;
  pseudo_mastered_count: number;
  top_topics: Array<{ topic: string; count: number }>;
};

export type DashboardFeaturedBadge = {
  key: string;
  title: string;
  desc: string;
  unlocked: boolean;
  progress_text: string;
};

export type DashboardGrowthV2 = {
  level: number;
  level_title: string;
  level_progress_pct: number;
  streak_title: string;
  featured_badges: DashboardFeaturedBadge[];
};

export type DashboardAdaptiveV2 = {
  visible: boolean;
  interval_status: string;
  interval_status_label: string;
  recent_due_recall_rate: number;
  target_recall_rate: number;
  summary: string;
};

export type DashboardYearlySummaryV2 = {
  active_days: number;
  total_questions: number;
  best_day_text: string;
};

export type DashboardV2Response = {
  overview: DashboardOverviewV2;
  recommendation: DashboardRecommendationV2;
  trends: DashboardTrendsV2;
  subjects: DashboardSubjectAnalysisV2;
  review_risk: DashboardReviewRiskV2;
  growth: DashboardGrowthV2 | null;
  adaptive: DashboardAdaptiveV2 | null;
  yearly_summary: DashboardYearlySummaryV2 | null;
};

export type TrendPoint = {
  date: string;
  questions: number;
  correct: number;
  accuracy: number;
};

export type WeakTopicItem = {
  knowledge_point_id: number;
  name: string;
  subject_id: number | null;
  subject_code: string;
  subject_name: string;
  mastery_score: number;
  attempt_count: number;
  wrong_count: number;
  recent_wrong_count: number;
  due_review_count: number;
  last_practiced_at: string | null;
};

export type DashboardInsightsResponse = {
  weak_topic_ranking?: {
    data_available: boolean;
    items: WeakTopicItem[];
  } | null;
  action_plan?: {
    data_available: boolean;
    items: Array<{
      type: string;
      priority: number;
      title: string;
      desc: string;
      action_data: Record<string, unknown>;
    }>;
  } | null;
};

// ── 错题本 ──

export type WrongQuestionItem = {
  id: number;
  question_id: number;
  wrong_answer: string | null;
  error_type: string;
  review_count: number;
  created_at: string;
  updated_at: string;
  subject_id: number | null;
  subject_code: string | null;
  subject_name: string | null;
  question_type: string | null;
  content: Record<string, unknown> | null;
  options: Record<string, string> | null;
  answer: string | null;
  analysis: string | null;
  knowledge_points: unknown[] | null;
  image_url: unknown[] | null;
  ai_analysis: Record<string, unknown> | null;
  ai_analysis_status: string | null;
  ai_analysis_generated_at: string | null;
  wrong_count: number;
  review_record_count: number;
  mastery_percent: number;
  is_mastered: boolean;
  next_review_at: string | null;
  last_reviewed_at: string | null;
  last_wrong_at: string | null;
  error_diagnosis: Record<string, unknown> | null;
};

export type WrongQuestionListResponse = PaginatedResponse<WrongQuestionItem>;

export type WrongQuestionStats = {
  total: number;
  unmastered: number;
  mastered: number;
  high_frequency_count: number;
  today_due_count: number;
  by_subject: Array<{
    subject_id?: number;
    subject_name?: string;
    count?: number;
    [key: string]: unknown;
  }>;
  by_error_type: Array<{
    error_type?: string;
    count?: number;
    [key: string]: unknown;
  }>;
};

export type WrongQuestionTaskFlowGroup = {
  key: string;
  title: string;
  total: number;
  items: WrongQuestionItem[];
};

export type WrongQuestionTaskFlow = {
  summary: {
    total_count: number;
    mastered_count: number;
    high_frequency_count: number;
    today_due_count: number;
  };
  groups: WrongQuestionTaskFlowGroup[];
};

export type WrongQuestionBatchAction =
  | "add_to_review"
  | "mark_mastered"
  | "unmark_mastered"
  | "remove_from_book"
  | "delete";

export type WrongQuestionBatchResponse = {
  success: boolean;
  action: string;
  requested_count: number;
  updated_count: number;
  skipped_count: number;
  skipped_ids: number[];
};

export type WrongQuestionFilters = {
  keyword?: string;
  subject_id?: number;
  error_type?: string;
  topic?: string;
  date_from?: string;
  date_to?: string;
};

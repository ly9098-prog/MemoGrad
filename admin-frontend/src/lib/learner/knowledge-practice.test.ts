import { describe, expect, it } from "vitest";
import {
  filterKnowledgePracticePoints, knowledgePracticeHref, knowledgePracticeLocation,
  knowledgePracticeSubjects, knowledgeScopeCounts, knowledgeScopeIds, mapKnowledgeMapCatalog,
  resolveKnowledgePracticeSubject, type KnowledgeMapOverview, type KnowledgeMapSubjectResponse,
  type KnowledgePracticePoint,
} from "./knowledge-practice";

const points: KnowledgePracticePoint[] = [
  { knowledge_point_id: 1, name: "数据结构", subject_id: 4, subject_name: "数据结构", parent_knowledge_point_id: null, has_children: true, question_count: 30, answered_count: 0, correct_count: 0, wrong_count: 0, recent_wrong_count: 0, coverage_ratio: .25, outline_order: 1 },
  { knowledge_point_id: 2, name: "树", subject_id: 4, subject_name: "数据结构", parent_knowledge_point_id: 1, has_children: true, question_count: 17, answered_count: 5, correct_count: 3, wrong_count: 2, recent_wrong_count: 1, coverage_ratio: .5, outline_order: 2 },
  { knowledge_point_id: 3, name: "二叉树", subject_id: 4, subject_name: "数据结构", parent_knowledge_point_id: 2, has_children: false, question_count: 9, answered_count: 4, correct_count: 3, wrong_count: 1, recent_wrong_count: 1, coverage_ratio: 0, outline_order: 3 },
  { knowledge_point_id: 4, name: "图", subject_id: 4, subject_name: "数据结构", parent_knowledge_point_id: 1, has_children: false, question_count: 0, answered_count: 0, correct_count: 0, wrong_count: 0, recent_wrong_count: 0, coverage_ratio: 0, outline_order: 4 },
];

describe("knowledge practice scope", () => {
  it("keeps every overview subject and prefers one with trainable points by default", () => {
    const overview: KnowledgeMapOverview = {
      scope_ready: true,
      subjects: [
        { subject_id: 6, subject_code: "os", subject_name: "操作系统", total_knowledge_points: 0, trainable_question_count: 0 },
        { subject_id: 5, subject_code: "ds", subject_name: "数据结构", total_knowledge_points: 2, trainable_question_count: 1 },
      ],
    };
    expect(knowledgePracticeSubjects(overview)).toHaveLength(2);
    expect(resolveKnowledgePracticeSubject(overview.subjects, null)?.subject_id).toBe(5);
    expect(resolveKnowledgePracticeSubject(overview.subjects, 6)?.subject_id).toBe(6);
    expect(resolveKnowledgePracticeSubject(overview.subjects, 99)).toBeNull();
    expect(knowledgePracticeSubjects({ ...overview, scope_ready: false })).toEqual([]);
  });

  it("keeps subtree identity, avoids cycles and falls back to direct counts for older backends", () => {
    expect([...knowledgeScopeIds(points, 2)]).toEqual([2, 3]);
    expect(knowledgeScopeCounts({ subject_id: 4, items: points, overview: { question_count: 45, answered_count: 10, correct_count: 7, wrong_count: 3 } }, 2))
      .toMatchObject({ question_count: 17, answered_count: 9, correct_count: 6, wrong_count: 3, recent_wrong_count: 2, coverage_ratio: .5 });
    expect(knowledgeScopeCounts({ subject_id: 4, items: points, overview: { question_count: 45, answered_count: 10, correct_count: 7, wrong_count: 3 } }, null))
      .toMatchObject({ question_count: 45, answered_count: 10 });
  });

  it("searches only the current tree scope while sorting available questions", () => {
    expect(filterKnowledgePracticePoints(points, 2, "二叉", false, "outline").map(point => point.knowledge_point_id)).toEqual([3]);
    expect(filterKnowledgePracticePoints(points, 1, "", true, "questions").map(point => point.knowledge_point_id)).toEqual([1, 2, 3]);
    expect(filterKnowledgePracticePoints(points, 1, "", false, "outline").map(point => point.knowledge_point_id)).toEqual([1, 2, 3, 4]);
  });

  it("maps the confirmed learner knowledge map question and subtree answer aggregates", () => {
    const source: KnowledgeMapSubjectResponse = { subject: {
      subject_id: 4, subject_code: "data_structure", subject_name: "数据结构",
      total_knowledge_points: 3, trainable_question_count: 45, attempt_count: 12, correct_count: 9, coverage_ratio: .5,
    }, nodes: [{
      knowledge_point_id: 1, name: "树", parent_id: null, depth: 0, descendant_count: 1, has_children: true,
      trainable_question_count: 11, subtree_trainable_question_count: 17, subtree_total_knowledge_points: 2,
      attempt_count: 0, correct_count: 0, wrong_count: 0,
      subtree_attempt_count: 12, subtree_correct_count: 9, subtree_wrong_count: 3,
      recent_wrong_count: 2, status: "good", mastery_score: 80, confidence: .9,
    }] };
    const catalog = mapKnowledgeMapCatalog(source);
    expect(catalog.items[0]).toMatchObject({
      question_count: 17,
      answered_count: 12,
      correct_count: 9,
      wrong_count: 3,
      recent_wrong_count: 2,
      answer_count_source: "subtree",
    });
    expect(catalog.overview).toMatchObject({ question_count: 45, answered_count: 12, correct_count: 9, wrong_count: 3, coverage_ratio: .5 });
  });

  it("uses a selected parent subtree aggregate directly without double-counting descendants", () => {
    const source: KnowledgeMapSubjectResponse = { subject: {
      subject_id: 4, subject_code: "data_structure", subject_name: "数据结构",
      total_knowledge_points: 3, trainable_question_count: 45,
      attempt_count: 99, correct_count: 90,
    }, nodes: [
      {
        knowledge_point_id: 1, name: "树", parent_id: null, depth: 0, descendant_count: 1, has_children: true,
        subtree_trainable_question_count: 17, subtree_total_knowledge_points: 2,
        attempt_count: 0, correct_count: 0, wrong_count: 0,
        subtree_attempt_count: 12, subtree_correct_count: 9, subtree_wrong_count: 3,
        recent_wrong_count: 1, status: "good",
      },
      {
        knowledge_point_id: 2, name: "二叉树", parent_id: 1, depth: 1, descendant_count: 0, has_children: false,
        subtree_trainable_question_count: 8, subtree_total_knowledge_points: 1,
        attempt_count: 8, correct_count: 6, wrong_count: 2,
        subtree_attempt_count: 8, subtree_correct_count: 6, subtree_wrong_count: 2,
        recent_wrong_count: 1, status: "good",
      },
    ] };
    const catalog = mapKnowledgeMapCatalog(source);

    expect(knowledgeScopeCounts(catalog, 1)).toMatchObject({
      answered_count: 12,
      correct_count: 9,
      wrong_count: 3,
      recent_wrong_count: 2,
    });
    expect(knowledgeScopeCounts(catalog, null)).toMatchObject({
      answered_count: 99,
      correct_count: 90,
      wrong_count: 9,
    });
  });

  it("keeps missing server aggregates unknown instead of inventing an empty scope", () => {
    const catalog = mapKnowledgeMapCatalog({ subject: {
      subject_id: 4, subject_code: "data_structure", subject_name: "数据结构",
      total_knowledge_points: 1,
    }, nodes: [{
      knowledge_point_id: 7, name: "未知题量", parent_id: null, depth: 0, descendant_count: 0, has_children: false,
      subtree_total_knowledge_points: 1, status: "no_data",
    }] });
    expect(catalog.items[0].question_count).toBeNull();
    expect(knowledgeScopeCounts(catalog, null)?.question_count).toBeNull();
    expect(catalog.overview).toMatchObject({ answered_count: null, correct_count: null, wrong_count: null, coverage_ratio: null });
  });

  it("builds an autostart deep link into the existing practice flow and preserves the return location", () => {
    const location = knowledgePracticeLocation({ subjectId: 4, scopeId: 2, keyword: "AVL", sort: "questions", count: 20, onlyAvailable: true });
    expect(location).toBe("/practice/knowledge?subject_id=4&knowledge_point_id=2&q=AVL&sort=questions&count=20&available=1");
    expect(knowledgePracticeHref(4, points[1], 20, location)).toBe(`/practice?subject_id=4&mode=random&count=20&knowledge_point_id=2&knowledge_point_name=%E6%A0%91&include_descendants=1&autostart=1&return_to=${encodeURIComponent(location)}`);
    expect(knowledgePracticeHref(4, points[2], 10, "/practice/knowledge")).toContain("include_descendants=0");
    expect(knowledgePracticeHref(4, null, 10, "/practice/knowledge")).toBe("/practice?subject_id=4&mode=random&count=10&autostart=1&return_to=%2Fpractice%2Fknowledge");
  });
});

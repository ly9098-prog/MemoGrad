"""Ground model recommendations in the supplied immutable question evidence."""

from app.ai.prompts_learning import WRONG_BOOK_INSIGHT_VERSION


def _text(value: object, limit: int = 240) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _evidence_view(item: dict) -> dict:
    return {
        "evidence_id": item["evidence_id"],
        "wrong_question_id": item["wrong_question_id"],
        "question_version_id": item["question_version_id"],
        "recorded_failures": item["recorded_failures"],
        "review_attempts": item["review_attempts"],
        "mastered": item["mastered"],
        "due": item["due"],
    }


def _point(topic: dict, suggestion: str, evidence: list[dict]) -> dict:
    return {
        "topic_id": topic["topic_id"],
        "knowledge_point": topic["knowledge_point"],
        "subject": topic["subject"],
        "accuracy": round(topic["mastered"] / max(1, topic["total_wrong"]), 4),
        "total_wrong": topic["total_wrong"],
        "mastered": topic["mastered"],
        "suggestion": suggestion,
        "evidence": [_evidence_view(item) for item in evidence],
    }


def _base(payload: dict, generated: bool, reason: str) -> dict:
    sampled = len(payload["evidence"])
    return {
        "weak_points": [],
        "strong_points": [],
        "learning_suggestions": [],
        "generated": generated,
        "source": "llm" if generated else "rules",
        "reason": reason,
        "contract_version": WRONG_BOOK_INSIGHT_VERSION,
        "total_wrong": payload["total_wrong"],
        "sampled_questions": sampled,
        "period_days": payload["period_days"],
        "summary": (
            f"覆盖 {payload['total_wrong']} 道在册错题，选取 {sampled} 道代表题，"
            "结合近 60 天作答与复习记录；包含历史未掌握题。"
        ),
        "limitations": "抽样分析不代表全部能力；错因是待验证的推测，掌握占比来自错题本标记。",
    }


def build_local_diagnosis(payload: dict, *, provider_failed: bool = False) -> dict:
    result = _base(
        payload, False, "provider_unavailable" if provider_failed else "local"
    )
    if not payload["evidence"]:
        result["summary"] = "暂无可分析的在册错题。"
        return result
    for topic in payload["topics"]:
        evidence = [
            item
            for item in payload["evidence"]
            if topic["topic_id"] in item["topic_ids"] and not item["mastered"]
        ]
        if not evidence:
            continue
        suggestion = (
            "遮住答案重做代表题，写出关键判断，再核对解析；下次到期复习时再次自测。"
        )
        result["weak_points"].append(_point(topic, suggestion, evidence[:2]))
        if len(result["weak_points"]) >= 3:
            break
    result["learning_suggestions"] = [
        "先完成到期复习，再遮住答案重做仍未掌握的错题，核对每一步依据。",
        "缺少作答过程的题目先补写推理，避免仅凭答案猜测错因。",
    ]
    return result


def _validated_findings(parsed: dict, payload: dict) -> list | None:
    findings = parsed.get("findings")
    if not isinstance(findings, list) or not 1 <= len(findings) <= 3:
        return None
    topics = {item["topic_id"]: item for item in payload["topics"]}
    evidence = {item["evidence_id"]: item for item in payload["evidence"]}
    validated = []
    for finding in findings:
        if not isinstance(finding, dict):
            return None
        topic_id, ids = finding.get("topic_id"), finding.get("evidence_ids")
        if not isinstance(topic_id, str) or topic_id not in topics:
            return None
        if not isinstance(ids, list) or not 1 <= len(ids) <= 3:
            return None
        if any(not isinstance(key, str) or key not in evidence for key in ids):
            return None
        selected = [evidence[key] for key in dict.fromkeys(ids)]
        if any(topic_id not in item["topic_ids"] for item in selected):
            return None
        if any(
            not _text(finding.get(key))
            for key in ("hypothesis", "action", "self_check")
        ):
            return None
        validated.append((topics[topic_id], selected, finding))
    return validated


def build_grounded_diagnosis(parsed: dict, payload: dict) -> dict | None:
    findings = _validated_findings(parsed, payload)
    if not findings:
        return None
    result = _base(payload, True, "")
    seen = set()
    for topic, evidence, finding in findings:
        if topic["topic_id"] in seen:
            return None
        seen.add(topic["topic_id"])
        suggestion = (
            f"待验证：{_text(finding['hypothesis'], 120)}\n"
            f"现在做：{_text(finding['action'], 180)}\n"
            f"自测标准：{_text(finding['self_check'], 120)}"
        )
        result["weak_points"].append(_point(topic, suggestion, evidence))
    result["learning_suggestions"] = [
        "按上方顺序完成代表题自测；到期后按原复习计划再次回忆。",
    ]
    return result

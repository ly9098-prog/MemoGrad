"""Project the study catalog onto the currently issuable practice pool."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.question import Question
from app.services import practice_service


async def load_available_subject_tree(db: AsyncSession) -> list[dict]:
    tree = await practice_service.get_practice_subject_tree(db)
    subject_ids = []
    pending = list(tree)
    while pending:
        node = pending.pop()
        subject_ids.append(node["subject_id"])
        pending.extend(node.get("children", []))
    if not subject_ids:
        return []

    # Reuse the issuance predicate, including approval, supported question type
    # and the newest immutable revision. One grouped query serves the whole tree.
    result = await db.execute(
        select(Question.subject_id, func.count(Question.id))
        .where(
            Question.subject_id.in_(subject_ids),
            practice_service._practice_revision_scope_condition(subject_ids),
        )
        .group_by(Question.subject_id)
    )
    return _with_available_counts(tree, dict(result.all()))


def _with_available_counts(nodes: list[dict], counts: dict[int, int]) -> list[dict]:
    available = []
    for node in nodes:
        children = _with_available_counts(node.get("children", []), counts)
        count = counts.get(node["subject_id"], 0) + sum(
            child["question_count"] for child in children
        )
        if count:
            available.append({
                **node,
                "children": children,
                "question_count": count,
                # Sequential mode still uses the enabled catalog's leaf status,
                # even if all child branches currently have an empty pool.
                "has_children": bool(node.get("children")),
            })
    return available

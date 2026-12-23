from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.api.v1.stats import get_weak_topics
from app.core.cache import cache
from app.services import dashboard_insights_service


@pytest.mark.asyncio
async def test_weak_topics_loads_only_requested_ranking_and_caches_per_user(
    monkeypatch,
):
    monkeypatch.setattr(cache, "_enabled", False)
    ranking = AsyncMock(side_effect=[{"data_available": True, "items": []}, None])
    monkeypatch.setattr(
        dashboard_insights_service, "compute_weak_topic_ranking", ranking
    )
    db = object()
    first = await get_weak_topics(db, SimpleNamespace(id=701))
    second = await get_weak_topics(db, SimpleNamespace(id=701))
    other = await get_weak_topics(db, SimpleNamespace(id=702))
    assert first.model_dump() == second
    assert first.data_available is True
    assert other.data_available is False
    assert [call.args for call in ranking.await_args_list] == [(db, 701), (db, 702)]

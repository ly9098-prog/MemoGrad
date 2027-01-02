"""Deployment identity guard for the pull-mode OCR worker.

``Worker-API-Key: <worker_id>/<key>`` carries the worker id unauthenticated, so
the value must always be generated per deployment. An empty id is not a usable
default: the server rejects the malformed header on every request, and the
worker's own failure budget then bans the identity it just spent.
"""

from __future__ import annotations

from app.ocr_worker.config import OCRWorkerConfig


def _with_worker_id(monkeypatch, worker_id: str) -> OCRWorkerConfig:
    # Keep the remaining defaults, which are all valid, so the only error under
    # test is the identity one.
    monkeypatch.setattr(OCRWorkerConfig, "SERVER_URL", "https://api.example.test")
    monkeypatch.setattr(OCRWorkerConfig, "API_KEY", "synthetic-worker-key")
    monkeypatch.setattr(OCRWorkerConfig, "WORKER_ID", worker_id)
    return OCRWorkerConfig


def test_an_empty_worker_id_is_rejected(monkeypatch):
    errors = _with_worker_id(monkeypatch, "").validate()

    assert any("OCR_WORKER_ID" in message for message in errors)


def test_the_published_placeholder_worker_id_is_rejected(monkeypatch):
    errors = _with_worker_id(
        monkeypatch, OCRWorkerConfig.DEFAULT_WORKER_ID
    ).validate()

    assert any("OCR_WORKER_ID" in message for message in errors)


def test_a_generated_worker_id_passes(monkeypatch):
    assert _with_worker_id(monkeypatch, "gpu-9f1c3a7d").validate() == []

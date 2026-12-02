from typing import Literal

from app.schemas.base import BaseModel


class DiagnosisEvidence(BaseModel):
    evidence_id: str
    wrong_question_id: int
    question_version_id: int
    recorded_failures: int = 0
    review_attempts: int = 0
    mastered: bool = False
    due: bool = False


class DiagnosisQuestion(BaseModel):
    id: int
    question_id: int
    question_version_id: int
    question_type: str
    subject_id: int | None = None
    subject_code: str | None = None
    subject_name: str | None = None
    content: dict
    options: dict | None = None
    answer: str
    analysis: str | None = None
    image_url: list | None = None
    knowledge_points: list[str] = []
    wrong_answer: str | None = None


class WeakPoint(BaseModel):
    knowledge_point: str
    accuracy: float
    suggestion: str
    topic_id: str = ""
    subject: str = ""
    total_wrong: int | None = None
    mastered: int | None = None
    evidence: list[DiagnosisEvidence] = []


class StrongPoint(BaseModel):
    knowledge_point: str
    accuracy: float
    suggestion: str


class AiDiagnosis(BaseModel):
    weak_points: list[WeakPoint] = []
    strong_points: list[StrongPoint] = []
    learning_suggestions: list[str] = []
    summary: str = ""
    generated: bool = False
    status: Literal["pending", "ready"] = "ready"
    source: Literal["llm", "rules"] = "rules"
    reason: str = ""
    contract_version: str = ""
    total_wrong: int = 0
    sampled_questions: int = 0
    period_days: int = 60
    limitations: str = ""

from datetime import datetime
from typing import Literal

from app.schemas.base import BaseModel


class LearningQuestionSnapshot(BaseModel):
    available: bool
    question_id: int
    question_version_id: int | None = None
    version: int | None = None
    subject_name: str | None = None
    question_type: str | None = None
    content: dict | list | str | None = None
    content_text: str | None = None
    options: dict | list | str | None = None
    answer: str | None = None
    analysis: str | None = None
    difficulty: int | None = None
    image_url: list | None = None
    source: str | None = None


class LearningUserListItem(BaseModel):
    user_id: int
    nickname: str | None = None
    avatar_url: str | None = None
    is_banned: bool
    lifecycle_status: str
    registration_source: str | None = None
    last_active_client: str | None = None
    last_active_at: datetime | None = None
    practice_count: int
    unique_question_count: int
    correct_count: int
    accuracy: float
    valid_duration_samples: int
    valid_duration_sec: int
    active_days: int
    recent_answered_at: datetime | None = None
    current_unmastered_wrong_count: int
    current_due_review_count: int


class LearningRange(BaseModel):
    start: datetime
    end: datetime
    timezone: str = "Asia/Shanghai"


class LearningDailyPoint(BaseModel):
    date: str
    answered: int
    correct: int
    accuracy: float


class LearningSubjectPoint(BaseModel):
    subject_id: int | None = None
    subject_name: str
    answered: int
    correct: int
    accuracy: float


class LearningOverview(BaseModel):
    user_id: int
    nickname: str | None = None
    avatar_url: str | None = None
    is_banned: bool
    lifecycle_status: str
    range: LearningRange
    practice_count: int
    unique_question_count: int
    correct_count: int
    wrong_count: int
    accuracy: float
    valid_duration_samples: int
    valid_duration_sec: int
    duration_sample_rate: float
    active_days: int
    recent_answered_at: datetime | None = None
    current_unmastered_wrong_count: int
    current_due_review_count: int
    daily: list[LearningDailyPoint]
    subjects: list[LearningSubjectPoint]
    generated_at: datetime


class PracticeRecordListItem(BaseModel):
    id: int
    answered_at: datetime
    subject_id: int
    question_type: str
    user_answer: str
    is_correct: bool
    used_time: int | None = None
    mode: str | None = None
    projection_state: str
    practice_session_id: int | None = None
    question: LearningQuestionSnapshot


class PracticeRecordDetail(PracticeRecordListItem):
    answer_timing: dict | None = None


class PracticeGroupListItem(BaseModel):
    group_key: str
    practice_session_id: int | None = None
    subject_id: int
    subject_name: str | None = None
    mode: str | None = None
    first_answered_at: datetime
    last_answered_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_sec: int | None = None
    question_count: int
    answered_count: int
    correct_count: int
    wrong_count: int
    accuracy: float


class WrongQuestionListItem(BaseModel):
    id: int
    question_id: int
    question_version_id: int
    wrong_answer: str | None = None
    error_type: str
    review_count: int
    last_review_at: datetime | None = None
    mastered: bool
    mastered_at: datetime | None = None
    is_active: bool
    removed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    wrong_attempt_count: int
    question: LearningQuestionSnapshot


class ReviewScheduleItem(BaseModel):
    id: int
    next_review_at: datetime | None = None
    last_reviewed_at: datetime | None = None
    interval: int
    repetitions: int
    ease_factor: float
    mastered: bool
    is_active: bool
    occurrence_seq: int
    overdue: bool
    question: LearningQuestionSnapshot


class ReviewHistoryItem(BaseModel):
    id: int
    reviewed_at: datetime
    user_answer: str | None = None
    is_correct: bool | None = None
    rating: int
    mastery_percent: int | None = None
    mastered: bool | None = None
    next_review_at: datetime | None = None
    question: LearningQuestionSnapshot


class LearningReviewResponse(BaseModel):
    user_id: int
    schedule_total: int
    due_count: int
    overdue_count: int
    schedules: list[ReviewScheduleItem]
    history: list[ReviewHistoryItem]
    generated_at: datetime


class LearningUsersSummary(BaseModel):
    range: LearningRange
    query_user_count: int


class LearningSubjectOption(BaseModel):
    id: int
    name: str


LearningWrongStatus = Literal["active", "mastered", "removed", "all"]

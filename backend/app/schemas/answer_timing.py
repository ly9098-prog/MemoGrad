"""Untrusted client observations; never used as server submission timestamps."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

SequenceNumber = Annotated[int, Field(strict=True, gt=0, le=9_007_199_254_740_991)]


class AnswerTiming(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal[1]
    first_answered_at: AwareDatetime
    last_answered_at: AwareDatetime
    first_answer_seq: SequenceNumber
    last_answer_seq: SequenceNumber
    clock_status: Literal["client_reported", "clock_anomaly"]

    @field_validator("version", mode="before")
    @classmethod
    def strict_version(cls, value):
        if type(value) is not int:
            raise ValueError("answer timing version must be integer 1")
        return value

    @field_validator("first_answered_at", "last_answered_at", mode="before")
    @classmethod
    def timestamp_input(cls, value):
        if not isinstance(value, (str, datetime)):
            raise ValueError("answer timing requires a timezone-aware datetime")
        if isinstance(value, str):
            # Numeric epochs and naive strings must not acquire an implicit timezone.
            parsed = datetime.fromisoformat(value)
            if parsed.tzinfo is None or parsed.utcoffset() is None:
                raise ValueError("answer timing requires an explicit timezone")
        return value

    @model_validator(mode="after")
    def validate_order(self) -> "AnswerTiming":
        if self.last_answer_seq < self.first_answer_seq:
            raise ValueError("answer timing sequence is reversed")
        if (
            self.clock_status == "client_reported"
            and self.last_answered_at < self.first_answered_at
        ):
            raise ValueError("answer timing timestamps are reversed")
        return self


def normalize_answer_timing(value: dict | AnswerTiming | None) -> dict | None:
    """Validate service callers too, with one canonical UTC JSON representation."""
    if value is None:
        return None
    timing = AnswerTiming.model_validate(value)
    result = timing.model_dump()
    for field in ("first_answered_at", "last_answered_at"):
        instant: datetime = result[field]
        result[field] = (
            instant.astimezone(UTC)
            .isoformat(timespec="microseconds")
            .replace("+00:00", "Z")
        )
    return result

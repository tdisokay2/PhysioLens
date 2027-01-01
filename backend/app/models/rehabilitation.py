from datetime import UTC, datetime

from sqlalchemy import DDL, JSON, CheckConstraint, ForeignKey, Index, String, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utc_now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Patient(Base):
    __tablename__ = "patients"
    __table_args__ = (
        CheckConstraint("is_synthetic = 1", name="patient_synthetic_only"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_code: Mapped[str] = mapped_column(String(64), unique=True)
    display_name: Mapped[str] = mapped_column(String(120))
    age: Mapped[int | None]
    affected_side: Mapped[str] = mapped_column(String(5))
    is_synthetic: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(default=utc_now, onupdate=utc_now)

    sessions: Mapped[list["RehabilitationSession"]] = relationship(
        back_populates="patient"
    )


class Exercise(Base):
    __tablename__ = "exercises"

    id: Mapped[int] = mapped_column(primary_key=True)
    exercise_code: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    joint: Mapped[str] = mapped_column(String(8))
    movement_type: Mapped[str] = mapped_column(String(9))
    description: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(default=utc_now)

    sessions: Mapped[list["RehabilitationSession"]] = relationship(
        back_populates="exercise"
    )


class ExercisePlan(Base):
    """A doctor's prescription for home exercise.

    The prescribed values never change. To correct one, stop the plan and issue another.
    """

    __tablename__ = "exercise_plans"

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id"))
    side: Mapped[str] = mapped_column(String(5))
    target_angle_deg: Mapped[float]
    safety_limit_deg: Mapped[float | None]
    repetitions: Mapped[int]
    sessions_per_week: Mapped[int]
    total_sessions: Mapped[int]
    # Whoever holds the token can exercise under this plan and nothing else.
    token: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]
    stopped_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utc_now)

    exercise: Mapped[Exercise] = relationship()
    sessions: Mapped[list["RehabilitationSession"]] = relationship(
        order_by="RehabilitationSession.id"
    )


class RehabilitationSession(Base):
    __tablename__ = "rehabilitation_sessions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('in_progress', 'completed', 'cancelled')", name="session_status"
        ),
        CheckConstraint(
            "(measurement_source = 'mock' AND is_synthetic = 1) OR "
            "(measurement_source = 'camera' AND is_synthetic = 0)",
            name="session_provenance",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), index=True)
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id"), index=True)
    side: Mapped[str] = mapped_column(String(5))
    started_at: Mapped[datetime] = mapped_column(default=utc_now)
    ended_at: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(String(11), default="in_progress")
    measurement_source: Mapped[str] = mapped_column(String(6))
    repetitions: Mapped[int] = mapped_column(default=0)
    min_angle_deg: Mapped[float | None]
    max_angle_deg: Mapped[float | None]
    rom_deg: Mapped[float | None]
    is_synthetic: Mapped[bool]
    # Columns from here to rule_version were added in schema version 1, all nullable.
    measure_type: Mapped[str | None] = mapped_column(String(7))
    safety_limit_deg: Mapped[float | None]
    # None means that nobody recorded an answer. It must not be shown as "no pain".
    pain_reported: Mapped[bool | None]
    confidence_score: Mapped[float | None]
    compensation_detected: Mapped[list[str] | None] = mapped_column(
        JSON(none_as_null=True)
    )
    compensated_repetitions: Mapped[int | None]
    assessed_angle_deg: Mapped[float | None]
    classification: Mapped[str | None] = mapped_column(String(9))
    review_reasons: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))
    rule_version: Mapped[str | None] = mapped_column(String(32))
    # Added in schema version 2. Set only for a session done at home under a plan.
    plan_id: Mapped[int | None] = mapped_column(
        ForeignKey("exercise_plans.id"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(default=utc_now, onupdate=utc_now)

    patient: Mapped[Patient] = relationship(back_populates="sessions")
    exercise: Mapped[Exercise] = relationship(back_populates="sessions")
    measurements: Mapped[list["Measurement"]] = relationship(back_populates="session")
    safety_events: Mapped[list["SafetyEvent"]] = relationship(
        lazy="selectin", order_by="SafetyEvent.id"
    )
    reviews: Mapped[list["DoctorReview"]] = relationship(
        lazy="selectin", order_by="DoctorReview.id"
    )

    @property
    def needs_review(self) -> bool:
        return bool(self.review_reasons or self.safety_events) and not self.reviews


class Measurement(Base):
    __tablename__ = "measurements"
    __table_args__ = (
        Index("ix_measurements_session_timestamp", "session_id", "timestamp_ms"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("rehabilitation_sessions.id"))
    timestamp_ms: Mapped[int]
    angle_deg: Mapped[float | None]
    rom_deg: Mapped[float | None]
    repetitions: Mapped[int]
    measurement_valid: Mapped[bool]
    invalid_reason: Mapped[str | None] = mapped_column(String(256))
    is_synthetic: Mapped[bool]
    confidence: Mapped[float | None]
    trunk_lean_deg: Mapped[float | None]
    plane_offset_deg: Mapped[float | None]
    compensation: Mapped[str | None] = mapped_column(String(13))
    created_at: Mapped[datetime] = mapped_column(default=utc_now)

    session: Mapped[RehabilitationSession] = relationship(back_populates="measurements")


class SafetyEvent(Base):
    """An emergency stop that the doctor must see. At most one per kind and session."""

    __tablename__ = "safety_events"
    __table_args__ = (Index("ux_safety_events", "session_id", "kind", unique=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("rehabilitation_sessions.id"))
    kind: Mapped[str] = mapped_column(String(14))
    angle_deg: Mapped[float | None]
    timestamp_ms: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


class DoctorReview(Base):
    """Append-only. The draft values are copied so that they stay on record."""

    __tablename__ = "doctor_reviews"

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("rehabilitation_sessions.id"), index=True
    )
    decision: Mapped[str] = mapped_column(String(14))
    override_reason: Mapped[str | None] = mapped_column(String(256))
    original_angle_deg: Mapped[float | None]
    original_classification: Mapped[str | None] = mapped_column(String(9))
    final_angle_deg: Mapped[float | None]
    final_classification: Mapped[str | None] = mapped_column(String(9))
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


for _action in ("UPDATE", "DELETE"):
    event.listen(
        DoctorReview.__table__,
        "after_create",
        DDL(
            f"CREATE TRIGGER doctor_reviews_no_{_action.lower()} "
            f"BEFORE {_action} ON doctor_reviews "
            "BEGIN SELECT RAISE(ABORT, 'doctor_reviews is append-only'); END"
        ),
    )

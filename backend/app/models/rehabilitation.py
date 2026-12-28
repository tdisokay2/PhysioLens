from datetime import UTC, datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String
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
    joint: Mapped[str] = mapped_column(String(5))
    movement_type: Mapped[str] = mapped_column(String(9))
    description: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(default=utc_now)

    sessions: Mapped[list["RehabilitationSession"]] = relationship(
        back_populates="exercise"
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
    created_at: Mapped[datetime] = mapped_column(default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(default=utc_now, onupdate=utc_now)

    patient: Mapped[Patient] = relationship(back_populates="sessions")
    exercise: Mapped[Exercise] = relationship(back_populates="sessions")
    measurements: Mapped[list["Measurement"]] = relationship(back_populates="session")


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
    created_at: Mapped[datetime] = mapped_column(default=utc_now)

    session: Mapped[RehabilitationSession] = relationship(back_populates="measurements")

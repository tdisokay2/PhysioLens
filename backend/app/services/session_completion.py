from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.rehabilitation import Measurement, RehabilitationSession


def finalize_session(
    db: Session, session: RehabilitationSession, ended_at: datetime
) -> None:
    """Validate timing and summarize a session within the caller's transaction."""
    if ended_at < session.started_at:
        raise ValueError("ended_at must be at or after started_at")

    duration_ms = (ended_at - session.started_at) // timedelta(milliseconds=1)
    latest_timestamp_ms = db.scalar(
        select(func.max(Measurement.timestamp_ms)).where(
            Measurement.session_id == session.id
        )
    )
    if latest_timestamp_ms is not None and latest_timestamp_ms > duration_ms:
        raise ValueError("Latest measurement timestamp_ms exceeds session duration")

    min_angle, max_angle, repetitions = db.execute(
        select(
            func.min(Measurement.angle_deg),
            func.max(Measurement.angle_deg),
            func.max(Measurement.repetitions),
        ).where(
            Measurement.session_id == session.id,
            Measurement.measurement_valid.is_(True),
        )
    ).one()
    session.min_angle_deg = min_angle
    session.max_angle_deg = max_angle
    session.rom_deg = max_angle - min_angle if min_angle is not None else None
    session.repetitions = repetitions or 0
    session.ended_at = ended_at
    session.status = "completed"

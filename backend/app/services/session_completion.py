from datetime import datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.rehabilitation import (
    Measurement,
    RehabilitationSession,
    SafetyEvent,
)
from app.services.clinical_rules import (
    REVIEW_CONFIDENCE,
    RULE_VERSION,
    assessed_angle,
    classify,
    near_threshold,
)


def summarize_session(db: Session, session: RehabilitationSession) -> None:
    """Derive the summary and the draft assessment from the saved samples."""
    valid = (
        Measurement.session_id == session.id,
        Measurement.measurement_valid.is_(True),
    )
    # A compensated angle overstates the joint, so it never counts towards the ROM.
    minimum, maximum = db.execute(
        select(func.min(Measurement.angle_deg), func.max(Measurement.angle_deg)).where(
            *valid,
            or_(Measurement.compensation.is_(None), Measurement.compensation == "none"),
        )
    ).one()
    peak, repetitions, confidence = db.execute(
        select(
            func.max(Measurement.angle_deg),
            func.max(Measurement.repetitions),
            func.avg(Measurement.confidence),
        ).where(*valid)
    ).one()
    session.min_angle_deg = minimum
    session.max_angle_deg = maximum
    session.rom_deg = maximum - minimum if minimum is not None else None
    session.repetitions = repetitions or 0
    session.confidence_score = confidence

    seen = db.execute(
        select(Measurement.compensation, Measurement.repetitions)
        .where(*valid, Measurement.compensation.is_not(None))
        .distinct()
    ).all()
    compensated = [row for row in seen if row.compensation != "none"]
    # None means that no sample could be checked, which differs from "none".
    session.compensation_detected = (
        sorted({row.compensation for row in compensated})
        if compensated
        else ["none"]
        if seen
        else None
    )
    # A sample carries the repetitions finished so far, so it belongs to the next one.
    session.compensated_repetitions = (
        len({r.repetitions for r in compensated if r.repetitions < session.repetitions})
        if seen
        else None
    )

    kinds = {event.kind for event in session.safety_events}
    if session.pain_reported is True and "pain" not in kinds:
        session.safety_events.append(SafetyEvent(kind="pain"))
    limit = session.safety_limit_deg
    exceeded = limit is not None and peak is not None and peak > limit
    if exceeded and "limit_exceeded" not in kinds:
        session.safety_events.append(SafetyEvent(kind="limit_exceeded", angle_deg=peak))
        kinds.add("limit_exceeded")

    joint, movement = session.exercise.joint, session.exercise.movement_type
    angle = assessed_angle(joint, movement, minimum, maximum)
    session.assessed_angle_deg = angle
    session.classification = None if angle is None else classify(joint, movement, angle)
    checks = {
        "pain": session.pain_reported is True,
        "limit_exceeded": "limit_exceeded" in kinds,
        "user_stop": "user_stop" in kinds,
        "compensation": bool(compensated),
        "near_threshold": angle is not None and near_threshold(joint, movement, angle),
        "low_confidence": confidence is not None and confidence < REVIEW_CONFIDENCE,
        "no_valid_angle": angle is None,
    }
    session.review_reasons = [reason for reason, applies in checks.items() if applies]
    session.rule_version = RULE_VERSION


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

    summarize_session(db, session)
    session.ended_at = ended_at
    session.status = "completed"

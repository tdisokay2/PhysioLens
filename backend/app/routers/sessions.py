from collections.abc import Sequence
from csv import writer
from io import StringIO
from itertools import pairwise

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select

from app.database.connection import Database
from app.models.rehabilitation import (
    DoctorReview,
    Exercise,
    Measurement,
    Patient,
    RehabilitationSession,
    SafetyEvent,
    utc_now,
)
from app.schemas.rehabilitation import (
    DoctorReviewCreate,
    Identifier,
    MeasurementBatch,
    MeasurementCreate,
    MeasurementResponse,
    SafetyEventCreate,
    SessionComplete,
    SessionCreate,
    SessionResponse,
)
from app.services.clinical_rules import classify
from app.services.session_completion import finalize_session

router = APIRouter(prefix="/sessions", tags=["sessions"])


def require_session(db: Database, session_id: int) -> RehabilitationSession:
    session = db.get(RehabilitationSession, session_id)
    if session is None:
        raise HTTPException(404, "Session not found")
    return session


def require_open_session(db: Database, session_id: int) -> RehabilitationSession:
    # Serialize measurement inserts and completion before reading session state.
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    session = require_session(db, session_id)
    if session.status != "in_progress":
        raise HTTPException(409, "Session is not in progress")
    return session


@router.get("", response_model=list[SessionResponse])
def list_sessions(
    db: Database, patient_id: Identifier | None = None
) -> Sequence[RehabilitationSession]:
    query = select(RehabilitationSession).order_by(RehabilitationSession.id)
    if patient_id is not None:
        query = query.where(RehabilitationSession.patient_id == patient_id)
    return db.scalars(query).all()


@router.post("", response_model=SessionResponse, status_code=201)
def create_session(payload: SessionCreate, db: Database) -> RehabilitationSession:
    if db.get(Patient, payload.patient_id) is None:
        raise HTTPException(404, "Patient not found")
    if db.get(Exercise, payload.exercise_id) is None:
        raise HTTPException(404, "Exercise not found")
    session = RehabilitationSession(
        **payload.model_dump(exclude={"started_at"}),
        started_at=(
            payload.started_at.replace(tzinfo=None)
            if payload.started_at is not None
            else utc_now()
        ),
        is_synthetic=payload.measurement_source == "mock",
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@router.get("/{session_id}", response_model=SessionResponse)
def get_session(session_id: Identifier, db: Database) -> RehabilitationSession:
    return require_session(db, session_id)


@router.patch("/{session_id}/complete", response_model=SessionResponse)
def complete_session(
    session_id: Identifier, db: Database, payload: SessionComplete | None = None
) -> RehabilitationSession:
    session = require_open_session(db, session_id)
    return complete_open_session(db, session, payload)


def complete_open_session(
    db: Database, session: RehabilitationSession, payload: SessionComplete | None
) -> RehabilitationSession:
    ended_at = utc_now()
    if payload is not None and payload.ended_at is not None:
        ended_at = payload.ended_at.replace(tzinfo=None)
    if payload is not None and payload.pain_reported is not None:
        # A pain stop already on record is not undone by a later "no".
        session.pain_reported = payload.pain_reported or session.pain_reported is True
    try:
        finalize_session(db, session, ended_at)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    db.refresh(session)
    return session


@router.post(
    "/{session_id}/measurements", response_model=MeasurementResponse, status_code=201
)
def create_measurement(
    session_id: Identifier, payload: MeasurementCreate, db: Database
) -> Measurement:
    session = require_open_session(db, session_id)
    return save_measurements(db, session, [payload])[0]


@router.post(
    "/{session_id}/measurements/batch",
    response_model=list[MeasurementResponse],
    status_code=201,
)
def create_measurements(
    session_id: Identifier, payload: MeasurementBatch, db: Database
) -> Sequence[Measurement]:
    """Save several samples in one transaction: all of them or none."""
    session = require_open_session(db, session_id)
    return save_measurements(db, session, payload.measurements)


def save_measurements(
    db: Database, session: RehabilitationSession, samples: list[MeasurementCreate]
) -> list[Measurement]:
    if any(item.is_synthetic != session.is_synthetic for item in samples):
        raise HTTPException(
            422, "Measurement is_synthetic must match the session source"
        )
    ordered = select(Measurement).where(Measurement.session_id == session.id)
    if session.measurement_source == "camera":
        if any(
            curr.timestamp_ms <= prev.timestamp_ms
            or curr.repetitions < prev.repetitions
            for prev, curr in pairwise(samples)
        ):
            raise HTTPException(422, "Camera samples must be ordered and cumulative")

        last = db.scalar(
            ordered.order_by(
                Measurement.timestamp_ms.desc(), Measurement.id.desc()
            ).limit(1)
        )
        if last is not None and samples[0].timestamp_ms <= last.timestamp_ms:
            # A retry after a lost reply must match every saved sample in the write.
            matches = db.scalars(
                ordered.where(
                    Measurement.timestamp_ms.in_([s.timestamp_ms for s in samples])
                ).order_by(Measurement.timestamp_ms)
            ).all()
            if len(matches) == len(samples) and all(
                all(
                    getattr(row, field) == value
                    for field, value in item.model_dump().items()
                )
                for row, item in zip(matches, samples, strict=True)
            ):
                return list(matches)
            raise HTTPException(409, "Camera sample conflicts with recorded timestamps")
        if last is not None and samples[0].repetitions < last.repetitions:
            raise HTTPException(422, "Camera repetition count cannot decrease")

    records = [
        Measurement(session_id=session.id, **item.model_dump()) for item in samples
    ]
    db.add_all(records)
    db.commit()
    for record in records:
        db.refresh(record)
    return records


@router.get("/{session_id}/measurements", response_model=list[MeasurementResponse])
def list_measurements(session_id: Identifier, db: Database) -> Sequence[Measurement]:
    require_session(db, session_id)
    return db.scalars(
        select(Measurement)
        .where(Measurement.session_id == session_id)
        .order_by(Measurement.timestamp_ms, Measurement.id)
    ).all()


def csv_text(value: str | None) -> str:
    if not value:
        return ""
    if value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(
        ("=", "+", "-", "@", "＝", "＋", "－", "＠")
    ):
        return "'" + value
    return value


@router.get(
    "/{session_id}/export.csv",
    response_class=Response,
    responses={200: {"content": {"text/csv": {"schema": {"type": "string"}}}}},
)
def export_session(session_id: Identifier, db: Database) -> Response:
    session = require_session(db, session_id)
    if session.status != "completed":
        raise HTTPException(409, "Only a completed session can be exported")
    samples = list_measurements(session_id, db)
    output = StringIO(newline="")
    csv = writer(output)
    csv.writerow(
        [
            "session_id",
            "exercise_code",
            "exercise",
            "side",
            "measurement_source",
            "session_is_synthetic",
            "assessment_status",
            "timestamp_ms",
            "angle_deg",
            "rom_deg",
            "repetitions",
            "measurement_valid",
            "invalid_reason",
            "is_synthetic",
            "confidence",
            "compensation",
            "plane_offset_deg",
            "trunk_lean_deg",
        ]
    )
    metadata = (
        session.id,
        csv_text(session.exercise.exercise_code),
        csv_text(session.exercise.name),
        session.side,
        session.measurement_source,
        str(session.is_synthetic).lower(),
        "reviewed" if session.reviews else "draft_pending_review",
    )
    if not samples:
        csv.writerow(metadata + ("",) * 11)
    for row in samples:
        csv.writerow(
            metadata
            + (
                row.timestamp_ms,
                row.angle_deg if row.measurement_valid else None,
                row.rom_deg,
                row.repetitions,
                str(row.measurement_valid).lower(),
                csv_text(row.invalid_reason),
                str(row.is_synthetic).lower(),
                row.confidence,
                row.compensation,
                row.plane_offset_deg,
                row.trunk_lean_deg,
            )
        )
    return Response(
        "\ufeff" + output.getvalue(),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="physiolens-session-{session.id}.csv"'
        },
    )


@router.post("/{session_id}/safety-events", response_model=SessionResponse)
def report_safety_event(
    session_id: Identifier, payload: SafetyEventCreate, db: Database
) -> RehabilitationSession:
    """Record an emergency stop. Repeating the same kind is safe after a lost reply."""
    session = require_open_session(db, session_id)
    return record_safety_event(db, session, payload)


def record_safety_event(
    db: Database, session: RehabilitationSession, payload: SafetyEventCreate
) -> RehabilitationSession:
    kinds = {event.kind for event in session.safety_events}
    if payload.kind not in kinds:
        session.safety_events.append(SafetyEvent(**payload.model_dump()))
    kinds.add(payload.kind)
    if payload.kind == "pain":
        session.pain_reported = True
    if (
        "limit_exceeded" not in kinds
        and session.safety_limit_deg is not None
        and payload.angle_deg is not None
        and payload.angle_deg > session.safety_limit_deg
    ):
        session.safety_events.append(
            SafetyEvent(
                kind="limit_exceeded",
                angle_deg=payload.angle_deg,
                timestamp_ms=payload.timestamp_ms,
            )
        )
        kinds.add("limit_exceeded")
    # Make alerts visible even if the client cannot finish flushing measurements.
    session.review_reasons = sorted(kinds | set(session.review_reasons or []))
    db.commit()
    db.refresh(session)
    return session


@router.post("/{session_id}/reviews", response_model=SessionResponse, status_code=201)
def review_session(
    session_id: Identifier, payload: DoctorReviewCreate, db: Database
) -> RehabilitationSession:
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    session = require_session(db, session_id)
    if session.status != "completed":
        raise HTTPException(409, "Only a completed session can be reviewed")
    angle = session.assessed_angle_deg
    classification = session.classification
    if payload.override_angle_deg is not None:
        angle = round(payload.override_angle_deg, 1)
        exercise = session.exercise
        classification = classify(exercise.joint, exercise.movement_type, angle)
    elif payload.override_class is not None:
        classification = payload.override_class
    session.reviews.append(
        DoctorReview(
            decision=payload.decision,
            override_reason=payload.override_reason,
            original_angle_deg=session.assessed_angle_deg,
            original_classification=session.classification,
            final_angle_deg=angle,
            final_classification=classification,
        )
    )
    db.commit()
    db.refresh(session)
    return session

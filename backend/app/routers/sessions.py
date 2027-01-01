from collections.abc import Sequence

from fastapi import APIRouter, HTTPException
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
    if payload.is_synthetic != session.is_synthetic:
        raise HTTPException(
            422, "Measurement is_synthetic must match the session source"
        )
    measurement = Measurement(session_id=session.id, **payload.model_dump())
    db.add(measurement)
    db.commit()
    db.refresh(measurement)
    return measurement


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
    if any(item.is_synthetic != session.is_synthetic for item in payload.measurements):
        raise HTTPException(
            422, "Measurement is_synthetic must match the session source"
        )
    measurements = [
        Measurement(session_id=session.id, **item.model_dump())
        for item in payload.measurements
    ]
    db.add_all(measurements)
    db.commit()
    for measurement in measurements:
        db.refresh(measurement)
    return measurements


@router.get("/{session_id}/measurements", response_model=list[MeasurementResponse])
def list_measurements(session_id: Identifier, db: Database) -> Sequence[Measurement]:
    require_session(db, session_id)
    return db.scalars(
        select(Measurement)
        .where(Measurement.session_id == session_id)
        .order_by(Measurement.timestamp_ms, Measurement.id)
    ).all()


@router.post("/{session_id}/safety-events", response_model=SessionResponse)
def report_safety_event(
    session_id: Identifier, payload: SafetyEventCreate, db: Database
) -> RehabilitationSession:
    """Record an emergency stop. Repeating the same kind is safe after a lost reply."""
    session = require_open_session(db, session_id)
    if payload.kind not in {event.kind for event in session.safety_events}:
        session.safety_events.append(SafetyEvent(**payload.model_dump()))
    if payload.kind == "pain":
        session.pain_reported = True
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

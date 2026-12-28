from collections.abc import Sequence
from datetime import timedelta

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from app.database.connection import Database
from app.models.rehabilitation import (
    Exercise,
    Measurement,
    Patient,
    RehabilitationSession,
    utc_now,
)
from app.schemas.rehabilitation import (
    Identifier,
    MeasurementCreate,
    MeasurementResponse,
    SessionComplete,
    SessionCreate,
    SessionResponse,
)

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
    if ended_at < session.started_at:
        raise HTTPException(422, "ended_at must be at or after started_at")

    duration_ms = (ended_at - session.started_at) // timedelta(milliseconds=1)
    latest_timestamp_ms = db.scalar(
        select(func.max(Measurement.timestamp_ms)).where(
            Measurement.session_id == session.id
        )
    )
    if latest_timestamp_ms is not None and latest_timestamp_ms > duration_ms:
        raise HTTPException(
            422, "Latest measurement timestamp_ms exceeds session duration"
        )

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


@router.get("/{session_id}/measurements", response_model=list[MeasurementResponse])
def list_measurements(session_id: Identifier, db: Database) -> Sequence[Measurement]:
    require_session(db, session_id)
    return db.scalars(
        select(Measurement)
        .where(Measurement.session_id == session_id)
        .order_by(Measurement.timestamp_ms, Measurement.id)
    ).all()

"""The patient's side of a plan. The token in the path is the only credential.

Each route reaches one plan and its own sessions. Keep the paths in step with
frontend/proxy.ts, which lets exactly these through without the site password.
"""

from collections.abc import Sequence

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.database.connection import Database
from app.models.rehabilitation import (
    ExercisePlan,
    Measurement,
    RehabilitationSession,
    utc_now,
)
from app.routers import sessions
from app.schemas.rehabilitation import (
    HomeMeasurementResponse,
    HomePlanResponse,
    HomeSessionResponse,
    Identifier,
    MeasurementBatch,
    SafetyEventCreate,
    SessionComplete,
)
from app.services.exercise_plans import (
    STOP_FINISH_WINDOW,
    close_abandoned_sessions,
    describe,
    on_hold,
    plan_state,
)

router = APIRouter(prefix="/home/{token}", tags=["home"])


def find_plan(db: Database, token: str) -> ExercisePlan:
    plan = db.scalar(select(ExercisePlan).where(ExercisePlan.token == token))
    if plan is None:
        raise HTTPException(404, "Plan not found")
    return plan


def own_session(
    token: str,
    session_id: int,
    db: Database,
    *,
    write: bool,
    finish_stopped: bool = False,
) -> RehabilitationSession:
    # Keep token validation and the operation inside the same SQLite transaction.
    db.connection().exec_driver_sql("BEGIN IMMEDIATE" if write else "BEGIN")
    plan = find_plan(db, token)
    now = utc_now()
    if now >= plan.expires_at:
        raise HTTPException(410, "This link is no longer in use")
    session = db.get(RehabilitationSession, session_id)
    if session is None or session.plan_id != plan.id:
        raise HTTPException(404, "Session not found")
    if plan.stopped_at is not None and (
        not finish_stopped
        or session.status != "in_progress"
        or now >= plan.stopped_at + STOP_FINISH_WINDOW
    ):
        raise HTTPException(410, "This link is no longer in use")
    if write and session.status != "in_progress":
        raise HTTPException(409, "Session is not in progress")
    return session


@router.get("", response_model=HomePlanResponse)
def get_home_plan(token: str, db: Database) -> dict:
    plan = find_plan(db, token)
    if plan.stopped_at is not None or utc_now() >= plan.expires_at:
        raise HTTPException(410, "This link is no longer in use")
    return describe(plan)


@router.post("/sessions", response_model=HomeSessionResponse, status_code=201)
def start_home_session(token: str, db: Database) -> RehabilitationSession:
    """Start a session. Every setting, the limit included, comes from the plan."""
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    plan = find_plan(db, token)
    now = utc_now()
    if plan.stopped_at is not None or now >= plan.expires_at:
        raise HTTPException(410, "This link is no longer in use")
    close_abandoned_sessions(db, plan, now)
    if plan_state(plan, now) != "active" or on_hold(plan):
        db.commit()
        raise HTTPException(409, "The plan is finished or waits for a doctor")
    if any(session.status == "in_progress" for session in plan.sessions):
        db.commit()
        raise HTTPException(409, "A session is already in progress for this plan")
    session = RehabilitationSession(
        patient_id=plan.patient_id,
        exercise_id=plan.exercise_id,
        side=plan.side,
        measurement_source="camera",
        measure_type="active",
        safety_limit_deg=plan.safety_limit_deg,
        is_synthetic=False,
        plan_id=plan.id,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@router.get("/sessions/{session_id}", response_model=HomeSessionResponse)
def get_home_session(
    token: str, session_id: Identifier, db: Database
) -> RehabilitationSession:
    return own_session(token, session_id, db, write=False, finish_stopped=True)


@router.get(
    "/sessions/{session_id}/measurements", response_model=list[HomeMeasurementResponse]
)
def list_home_measurements(
    token: str, session_id: Identifier, db: Database
) -> Sequence[Measurement]:
    own_session(token, session_id, db, write=False, finish_stopped=True)
    return sessions.list_measurements(session_id, db)


@router.post(
    "/sessions/{session_id}/measurements/batch",
    response_model=list[HomeMeasurementResponse],
    status_code=201,
)
def create_home_measurements(
    token: str, session_id: Identifier, payload: MeasurementBatch, db: Database
) -> Sequence[Measurement]:
    session = own_session(token, session_id, db, write=True)
    return sessions.save_measurements(db, session, payload.measurements)


@router.post("/sessions/{session_id}/safety-events", response_model=HomeSessionResponse)
def report_home_safety_event(
    token: str, session_id: Identifier, payload: SafetyEventCreate, db: Database
) -> RehabilitationSession:
    session = own_session(token, session_id, db, write=True, finish_stopped=True)
    return sessions.record_safety_event(db, session, payload)


@router.patch("/sessions/{session_id}/complete", response_model=HomeSessionResponse)
def complete_home_session(
    token: str,
    session_id: Identifier,
    db: Database,
    payload: SessionComplete | None = None,
) -> RehabilitationSession:
    session = own_session(token, session_id, db, write=True, finish_stopped=True)
    return sessions.complete_open_session(db, session, payload)

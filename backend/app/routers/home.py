"""The patient's side of a plan. The token in the path is the only credential.

Each route reaches one plan and its own sessions. Keep the paths in step with
frontend/proxy.ts, which lets exactly these through without the site password.
"""

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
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
    HomePlanResponse,
    Identifier,
    MeasurementBatch,
    MeasurementResponse,
    SafetyEventCreate,
    SessionComplete,
    SessionResponse,
)
from app.services.exercise_plans import (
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


def own_session(token: str, session_id: Identifier, db: Database) -> int:
    """Check ownership only: a session in progress may finish after the plan stops."""
    plan = find_plan(db, token)
    owner = select(RehabilitationSession.plan_id).where(
        RehabilitationSession.id == session_id
    )
    if db.scalar(owner) != plan.id:
        raise HTTPException(404, "Session not found")
    # The session routes open their own write transaction.
    db.rollback()
    return session_id


OwnSession = Annotated[int, Depends(own_session)]


@router.get("", response_model=HomePlanResponse)
def get_home_plan(token: str, db: Database) -> dict:
    plan = find_plan(db, token)
    if plan_state(plan, utc_now()) in ("stopped", "expired"):
        raise HTTPException(410, "This link is no longer in use")
    return describe(plan)


@router.post("/sessions", response_model=SessionResponse, status_code=201)
def start_home_session(token: str, db: Database) -> RehabilitationSession:
    """Start a session. Every setting, the limit included, comes from the plan."""
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    plan = find_plan(db, token)
    if plan_state(plan, utc_now()) in ("stopped", "expired"):
        raise HTTPException(410, "This link is no longer in use")
    close_abandoned_sessions(db, plan)
    # Keep the closed sessions even when the checks below refuse a new one.
    db.commit()
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    if plan_state(plan, utc_now()) != "active" or on_hold(plan):
        raise HTTPException(409, "The plan is finished or waits for a doctor")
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


@router.get("/sessions/{session_id}", response_model=SessionResponse)
def get_home_session(session_id: OwnSession, db: Database) -> RehabilitationSession:
    return sessions.get_session(session_id, db)


@router.get(
    "/sessions/{session_id}/measurements", response_model=list[MeasurementResponse]
)
def list_home_measurements(
    session_id: OwnSession, db: Database
) -> Sequence[Measurement]:
    return sessions.list_measurements(session_id, db)


@router.post(
    "/sessions/{session_id}/measurements/batch",
    response_model=list[MeasurementResponse],
    status_code=201,
)
def create_home_measurements(
    session_id: OwnSession, payload: MeasurementBatch, db: Database
) -> Sequence[Measurement]:
    return sessions.create_measurements(session_id, payload, db)


@router.post("/sessions/{session_id}/safety-events", response_model=SessionResponse)
def report_home_safety_event(
    session_id: OwnSession, payload: SafetyEventCreate, db: Database
) -> RehabilitationSession:
    return sessions.report_safety_event(session_id, payload, db)


@router.patch("/sessions/{session_id}/complete", response_model=SessionResponse)
def complete_home_session(
    session_id: OwnSession, db: Database, payload: SessionComplete | None = None
) -> RehabilitationSession:
    return sessions.complete_session(session_id, db, payload)

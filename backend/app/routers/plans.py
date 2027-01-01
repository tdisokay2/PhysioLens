from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.database.connection import Database
from app.models.rehabilitation import Exercise, ExercisePlan, Patient, utc_now
from app.schemas.rehabilitation import (
    Identifier,
    PlanCreate,
    PlanResponse,
    available_for_measurement,
)
from app.services.exercise_plans import (
    check_angles,
    close_abandoned_sessions,
    describe,
    expiry,
    new_token,
    plan_state,
)

router = APIRouter(tags=["plans"])


def require_running_plan(db: Database, plan_id: int) -> ExercisePlan:
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    plan = db.get(ExercisePlan, plan_id)
    if plan is None:
        raise HTTPException(404, "Plan not found")
    if plan.stopped_at is not None:
        raise HTTPException(409, "Plan is already stopped")
    return plan


@router.get("/patients/{patient_id}/plans", response_model=list[PlanResponse])
def list_plans(patient_id: Identifier, db: Database) -> list[dict]:
    if db.get(Patient, patient_id) is None:
        raise HTTPException(404, "Patient not found")
    plans = db.scalars(
        select(ExercisePlan)
        .where(ExercisePlan.patient_id == patient_id)
        .order_by(ExercisePlan.id.desc())
    )
    return [describe(plan) for plan in plans]


@router.post("/plans", response_model=PlanResponse, status_code=201)
def create_plan(payload: PlanCreate, db: Database) -> dict:
    db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    if db.get(Patient, payload.patient_id) is None:
        raise HTTPException(404, "Patient not found")
    exercise = db.get(Exercise, payload.exercise_id)
    if exercise is None:
        raise HTTPException(404, "Exercise not found")
    if not available_for_measurement(
        exercise.exercise_code, exercise.joint, exercise.movement_type
    ):
        raise HTTPException(422, "Exercise is not available for new plans")
    problem = check_angles(
        exercise.joint,
        exercise.movement_type,
        payload.target_angle_deg,
        payload.safety_limit_deg,
    )
    if problem:
        raise HTTPException(422, problem)
    now = utc_now()
    same = select(ExercisePlan).where(
        ExercisePlan.patient_id == payload.patient_id,
        ExercisePlan.exercise_id == payload.exercise_id,
        ExercisePlan.side == payload.side,
    )
    if any(plan_state(plan, now) == "active" for plan in db.scalars(same)):
        raise HTTPException(409, "An active plan exists for this exercise and side")
    plan = ExercisePlan(
        **payload.model_dump(),
        token=new_token(),
        created_at=now,
        expires_at=expiry(now, payload.sessions_per_week, payload.total_sessions),
    )
    db.add(plan)
    db.commit()
    return describe(plan)


@router.post("/plans/{plan_id}/stop", response_model=PlanResponse)
def stop_plan(plan_id: Identifier, db: Database) -> dict:
    plan = require_running_plan(db, plan_id)
    plan.stopped_at = utc_now()
    db.commit()
    return describe(plan)


@router.post("/plans/{plan_id}/link", response_model=PlanResponse)
def replace_link(plan_id: Identifier, db: Database) -> dict:
    """Issue a new link. The old one stops working at once."""
    plan = require_running_plan(db, plan_id)
    now = utc_now()
    if now >= plan.expires_at:
        raise HTTPException(410, "This link is no longer in use")
    close_abandoned_sessions(db, plan, now, rotate=True)
    plan.token = new_token()
    db.commit()
    return describe(plan)

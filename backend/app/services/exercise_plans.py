"""Home exercise plans: the link, the progress and when exercising is allowed."""

import secrets
from datetime import datetime, timedelta
from math import ceil

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.rehabilitation import (
    ExercisePlan,
    Measurement,
    RehabilitationSession,
    utc_now,
)
from app.schemas.rehabilitation import PlanProgress, PlanState
from app.services.clinical_rules import BANDS
from app.services.session_completion import finalize_session

# Time to catch up on missed sessions before the link stops working.
GRACE_DAYS = 14
# These events stop the plan until a doctor has reviewed the session.
HOLD_EVENTS = {"pain", "limit_exceeded"}
SESSION_IDLE_TIMEOUT = timedelta(minutes=30)
STOP_FINISH_WINDOW = timedelta(minutes=15)


def new_token() -> str:
    """32 URL-safe characters. frontend/proxy.ts expects this length."""
    return secrets.token_urlsafe(24)


def expiry(start: datetime, sessions_per_week: int, total_sessions: int) -> datetime:
    weeks = ceil(total_sessions / sessions_per_week)
    return start + timedelta(days=weeks * 7 + GRACE_DAYS)


def smaller_is_better(joint: str, movement: str) -> bool:
    band = BANDS.get((joint, movement))
    return band is not None and band.smaller_is_better


def check_angles(
    joint: str, movement: str, target: float, limit: float | None
) -> str | None:
    """Explain why the prescribed angles cannot be used, or return None."""
    if smaller_is_better(joint, movement):
        return None
    if limit is None:
        return "This movement requires safety_limit_deg"
    if target > limit:
        return "target_angle_deg must not exceed safety_limit_deg"
    return None


def done_sessions(plan: ExercisePlan) -> list[RehabilitationSession]:
    """Sessions that count: closed, with at least one repetition."""
    return [s for s in plan.sessions if s.status == "completed" and s.repetitions > 0]


def plan_progress(plan: ExercisePlan, now: datetime) -> PlanProgress:
    done = done_sessions(plan)
    days = (min(now, plan.stopped_at or now) - plan.created_at).days
    angles = [
        session.assessed_angle_deg
        for session in done
        if session.assessed_angle_deg is not None
    ]
    exercise = plan.exercise
    best = min if smaller_is_better(exercise.joint, exercise.movement_type) else max
    return PlanProgress(
        done=len(done),
        full=sum(session.repetitions >= plan.repetitions for session in done),
        expected=min(plan.total_sessions, days * plan.sessions_per_week // 7),
        last_7_days=sum(s.started_at > now - timedelta(days=7) for s in done),
        last_session_at=done[-1].started_at if done else None,
        best_angle_deg=best(angles) if angles else None,
    )


def plan_state(plan: ExercisePlan, now: datetime) -> PlanState:
    if plan.stopped_at is not None:
        return "stopped"
    if len(done_sessions(plan)) >= plan.total_sessions:
        return "completed"
    return "expired" if now >= plan.expires_at else "active"


def on_hold(plan: ExercisePlan) -> bool:
    return any(
        not session.reviews
        and (
            session.pain_reported is True
            or any(event.kind in HOLD_EVENTS for event in session.safety_events)
        )
        for session in plan.sessions
    )


def describe(plan: ExercisePlan) -> dict:
    """The stored columns together with the values derived from the sessions."""
    now = utc_now()
    return {
        **{
            column.name: getattr(plan, column.name) for column in plan.__table__.columns
        },
        "exercise": plan.exercise,
        "state": plan_state(plan, now),
        "on_hold": on_hold(plan),
        "progress": plan_progress(plan, now),
    }


def close_abandoned_sessions(
    db: Session, plan: ExercisePlan, now: datetime, *, rotate: bool = False
) -> None:
    """Finalize abandoned sessions without interrupting a tab that is still recording."""
    for session in plan.sessions:
        if session.status != "in_progress":
            continue
        latest, saved_at = db.execute(
            select(
                func.max(Measurement.timestamp_ms), func.max(Measurement.created_at)
            ).where(Measurement.session_id == session.id)
        ).one()
        activity = max(session.updated_at, saved_at or session.started_at)
        if not rotate and activity > now - SESSION_IDLE_TIMEOUT:
            continue
        if latest is None and not session.safety_events:
            session.status = "cancelled"
            session.ended_at = now
        else:
            end = session.started_at + timedelta(milliseconds=latest or 0)
            finalize_session(db, session, end)

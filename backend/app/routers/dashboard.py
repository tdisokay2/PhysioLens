from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import Field
from sqlalchemy import func, select

from app.database.connection import Database
from app.models.rehabilitation import (
    Exercise,
    Measurement,
    Patient,
    RehabilitationSession,
)
from app.schemas.rehabilitation import (
    APIRequest,
    APIResponse,
    Identifier,
    MeasurementCreate,
)
from app.services.mock_measurements import MockConfig, mock_measurements

router = APIRouter(tags=["dashboard"])


class DashboardCounts(APIResponse):
    patients: int
    exercises: int
    sessions: int
    completed_sessions: int
    measurements: int


class MockPreview(APIRequest):
    exercise_id: Annotated[Identifier, Field(strict=True)]
    duration_ms: Annotated[int, Field(strict=True, ge=4000, le=60000)] = 12000
    interval_ms: Annotated[int, Field(strict=True, ge=100, le=1000)] = 200
    seed: Annotated[int, Field(strict=True, ge=0, le=2**32 - 1)] = 42


@router.get("/dashboard/counts")
def dashboard_counts(db: Database) -> DashboardCounts:
    counts = (
        db.execute(
            select(
                select(func.count(Patient.id)).scalar_subquery().label("patients"),
                select(func.count(Exercise.id)).scalar_subquery().label("exercises"),
                select(func.count(RehabilitationSession.id))
                .scalar_subquery()
                .label("sessions"),
                select(func.count(RehabilitationSession.id))
                .where(RehabilitationSession.status == "completed")
                .scalar_subquery()
                .label("completed_sessions"),
                select(func.count(Measurement.id))
                .scalar_subquery()
                .label("measurements"),
            )
        )
        .mappings()
        .one()
    )
    return DashboardCounts.model_validate(dict(counts))


@router.post("/mock/measurements", tags=["mock"])
def mock_preview(payload: MockPreview, db: Database) -> list[MeasurementCreate]:
    exercise = db.get(Exercise, payload.exercise_id)
    if exercise is None:
        raise HTTPException(404, "Exercise not found")
    if exercise.joint != "elbow" or exercise.movement_type not in (
        "flexion",
        "extension",
    ):
        raise HTTPException(422, "Mock playback supports elbow flexion and extension")
    config = MockConfig(
        exercise="elbow_extension"
        if exercise.movement_type == "extension"
        else "elbow_flexion",
        duration_ms=payload.duration_ms,
        interval_ms=payload.interval_ms,
        seed=payload.seed,
    )
    return list(mock_measurements(config))

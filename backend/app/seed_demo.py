import argparse
import json
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timedelta
from hashlib import sha256
from random import Random
from typing import Annotated

from pydantic import BaseModel, Field, PositiveInt
from sqlalchemy import Select, func, insert, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.database.connection import create_sqlite_engine
from app.database.schema import initialize_schema
from app.models.rehabilitation import (
    Exercise,
    Measurement,
    Patient,
    RehabilitationSession,
    utc_now,
)
from app.schemas.rehabilitation import ExerciseCreate, PatientCreate
from app.services.mock_measurements import EXERCISES, MockConfig, mock_measurements
from app.services.session_completion import finalize_session

# Simulated sessions cover the elbow. The shoulder is measured by camera only.
CATALOG = (*EXERCISES, "shoulder_flexion", "shoulder_abduction")
SCENARIOS = ("Improving", "Stable", "Fluctuating")
DEFAULT_REFERENCE_DATE = date(2026, 12, 28)


class SeedConfig(BaseModel):
    seed: int = 42
    patients: PositiveInt = 15
    sessions: PositiveInt = 240
    reference_date: Annotated[date, Field(ge=date(1, 1, 29))] = DEFAULT_REFERENCE_DATE


@dataclass
class PlannedSession:
    patient_index: int
    started_at: datetime
    mock: MockConfig

    @property
    def sample_count(self) -> int:
        return (self.mock.duration_ms - 1) // self.mock.interval_ms + 2


@dataclass
class SeedResult:
    batch: str
    patients: int
    exercises: int
    sessions: int
    measurements: int
    first_patient_id: int
    created: bool


def build_plan(
    config: SeedConfig, prefix: str, window_start: datetime
) -> tuple[list[PatientCreate], list[PlannedSession]]:
    rng = Random(config.seed)
    patients = [
        PatientCreate(
            patient_code=f"{prefix}{index + 1:03d}",
            display_name=f"Demo {SCENARIOS[index % len(SCENARIOS)]} {index + 1:03d}",
            age=rng.randrange(25, 70),
            affected_side=rng.choice(("left", "right")),
        )
        for index in range(config.patients)
    ]
    sessions = []
    for index in range(config.sessions):
        visit, patient_index = divmod(index, config.patients)
        last_visit = (config.sessions - 1 - patient_index) // config.patients
        scenario = SCENARIOS[patient_index % len(SCENARIOS)]
        if scenario == "Improving":
            amplitude = 55 + 38 * visit / max(1, last_visit)
        elif scenario == "Stable":
            amplitude = 76 + rng.uniform(-1.5, 1.5)
        else:
            amplitude = (70, 90, 57, 83)[visit % 4]
        day, remainder = divmod(index * 28, config.sessions)
        start = window_start + timedelta(
            days=day,
            hours=8,
            microseconds=remainder * 43_200_000_000 // config.sessions,
        )
        mock = MockConfig(
            exercise=EXERCISES[(patient_index + visit) % len(EXERCISES)],
            seed=rng.getrandbits(64),
            duration_ms=rng.choice((12_000, 16_000, 20_000)),
            amplitude_deg=amplitude,
        )
        sessions.append(PlannedSession(patient_index, start, mock))
    return patients, sessions


def seed_demo(config: SeedConfig, settings: Settings | None = None) -> SeedResult:
    if config.reference_date > utc_now().date():
        raise ValueError(
            "Historical seed reference_date must be on or before the current UTC date"
        )

    # A versioned namespace separates generated patients from existing demo profiles.
    fingerprint = sha256(config.model_dump_json().encode()).hexdigest()[:20]
    batch = f"DEMO-P3-V1-{fingerprint}"
    prefix = f"{batch}-"
    window_start = datetime.combine(config.reference_date, time.min) - timedelta(
        days=28
    )
    profiles, plan = build_plan(config, prefix, window_start)

    engine = create_sqlite_engine((settings or Settings()).sqlite_path)
    try:
        with Session(engine) as db, db.begin():
            connection = db.connection()
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            initialize_schema(connection)
            exercises = {}
            for code in CATALOG:
                joint, movement = code.split("_")
                exercise = db.scalar(
                    select(Exercise).where(Exercise.exercise_code == code)
                )
                if exercise is None:
                    payload = ExerciseCreate(
                        exercise_code=code,
                        joint=joint,
                        movement_type=movement,
                        name=f"{joint.capitalize()} {movement}",
                    )
                    exercise = Exercise(**payload.model_dump(), created_at=window_start)
                    db.add(exercise)
                elif (exercise.joint, exercise.movement_type) != (joint, movement):
                    raise ValueError(
                        f"Existing exercise code {code} has an incompatible movement"
                    )
                exercises[code] = exercise

            batch_patients = select(Patient).where(
                Patient.patient_code.startswith(prefix, autoescape=True)
            )
            existing = {
                patient.patient_code: patient for patient in db.scalars(batch_patients)
            }
            if existing:
                if existing.keys() != {profile.patient_code for profile in profiles}:
                    raise ValueError(
                        f"Existing batch {batch} has an incomplete or conflicting patient namespace"
                    )
                patients = [existing[profile.patient_code] for profile in profiles]
                verify_existing_batch(
                    db, batch, batch_patients, patients, exercises, plan
                )
            else:
                patients = [
                    Patient(
                        **profile.model_dump(),
                        created_at=window_start,
                        updated_at=window_start,
                    )
                    for profile in profiles
                ]
                db.add_all(patients)
                db.flush()
                for item in plan:
                    patient = patients[item.patient_index]
                    session = RehabilitationSession(
                        patient_id=patient.id,
                        exercise_id=exercises[item.mock.exercise].id,
                        side=patient.affected_side,
                        measurement_source="mock",
                        is_synthetic=True,
                        started_at=item.started_at,
                        created_at=item.started_at,
                        updated_at=item.started_at,
                    )
                    db.add(session)
                    db.flush()
                    db.execute(
                        insert(Measurement),
                        [
                            {
                                **event.model_dump(),
                                "session_id": session.id,
                                "created_at": item.started_at
                                + timedelta(milliseconds=event.timestamp_ms),
                            }
                            for event in mock_measurements(item.mock)
                        ],
                    )
                    ended_at = item.started_at + timedelta(
                        milliseconds=item.mock.duration_ms
                    )
                    finalize_session(db, session, ended_at)
                    session.updated_at = ended_at

            return SeedResult(
                batch=batch,
                patients=len(patients),
                exercises=len(exercises),
                sessions=len(plan),
                measurements=sum(item.sample_count for item in plan),
                first_patient_id=patients[0].id,
                created=not existing,
            )
    finally:
        engine.dispose()


def verify_existing_batch(
    db: Session,
    batch: str,
    batch_patients: Select[tuple[Patient]],
    patients: list[Patient],
    exercises: dict[str, Exercise],
    plan: list[PlannedSession],
) -> None:
    existing = {
        (patient_id, exercise_id, started_at, samples)
        for patient_id, exercise_id, started_at, samples in db.execute(
            select(
                RehabilitationSession.patient_id,
                RehabilitationSession.exercise_id,
                RehabilitationSession.started_at,
                func.count(Measurement.id),
            )
            .outerjoin(Measurement)
            .where(
                RehabilitationSession.patient_id.in_(
                    batch_patients.with_only_columns(Patient.id)
                ),
                RehabilitationSession.measurement_source == "mock",
                RehabilitationSession.status == "completed",
            )
            .group_by(RehabilitationSession.id)
        )
    }
    for item in plan:
        key = (
            patients[item.patient_index].id,
            exercises[item.mock.exercise].id,
            item.started_at,
            item.sample_count,
        )
        if key not in existing:
            raise ValueError(
                f"Existing batch {batch} is incomplete or conflicts with the seed plan"
            )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Seed a deterministic synthetic PhysioLens dataset."
    )
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--patients", type=int, default=15)
    parser.add_argument("--sessions", type=int, default=240)
    parser.add_argument(
        "--reference-date", type=date.fromisoformat, default=DEFAULT_REFERENCE_DATE
    )
    try:
        config = SeedConfig(**vars(parser.parse_args()))
        print(json.dumps(asdict(seed_demo(config))))
    except (ValueError, SQLAlchemyError) as exc:
        parser.exit(1, f"Seed failed: {exc}\n")


if __name__ == "__main__":
    main()

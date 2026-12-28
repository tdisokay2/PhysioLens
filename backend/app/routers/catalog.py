from collections.abc import Sequence
from sqlite3 import SQLITE_CONSTRAINT_UNIQUE

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.database.connection import Database
from app.models.rehabilitation import Exercise, Patient
from app.schemas.rehabilitation import (
    ExerciseCreate,
    ExerciseResponse,
    Identifier,
    PatientCreate,
    PatientResponse,
)

router = APIRouter()


def create_catalog_record[Record: (Patient, Exercise)](
    db: Database, record: Record, code_field: str
) -> Record:
    db.add(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "sqlite_errorcode", None) == SQLITE_CONSTRAINT_UNIQUE:
            raise HTTPException(409, f"{code_field} already exists") from exc
        raise
    db.refresh(record)
    return record


@router.get("/patients", response_model=list[PatientResponse], tags=["patients"])
def list_patients(db: Database) -> Sequence[Patient]:
    return db.scalars(select(Patient).order_by(Patient.id)).all()


@router.post(
    "/patients", response_model=PatientResponse, status_code=201, tags=["patients"]
)
def create_patient(payload: PatientCreate, db: Database) -> Patient:
    return create_catalog_record(db, Patient(**payload.model_dump()), "patient_code")


@router.get("/patients/{patient_id}", response_model=PatientResponse, tags=["patients"])
def get_patient(patient_id: Identifier, db: Database) -> Patient:
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient not found")
    return patient


@router.get("/exercises", response_model=list[ExerciseResponse], tags=["exercises"])
def list_exercises(db: Database) -> Sequence[Exercise]:
    return db.scalars(select(Exercise).order_by(Exercise.id)).all()


@router.post(
    "/exercises", response_model=ExerciseResponse, status_code=201, tags=["exercises"]
)
def create_exercise(payload: ExerciseCreate, db: Database) -> Exercise:
    return create_catalog_record(db, Exercise(**payload.model_dump()), "exercise_code")


@router.get(
    "/exercises/{exercise_id}", response_model=ExerciseResponse, tags=["exercises"]
)
def get_exercise(exercise_id: Identifier, db: Database) -> Exercise:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(404, "Exercise not found")
    return exercise

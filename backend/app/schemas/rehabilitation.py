from datetime import UTC, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

Side = Literal["left", "right"]
MeasurementSource = Literal["mock", "camera"]
SessionStatus = Literal["in_progress", "completed", "cancelled"]
Identifier = Annotated[int, Field(gt=0, le=2**63 - 1)]
Counter = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]
Angle = Annotated[float, Field(strict=True, ge=0, le=180, allow_inf_nan=False)]
Code = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Reason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)
]


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


StoredTimestamp = Annotated[datetime, AfterValidator(as_utc)]


def normalize_input_timestamp(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError as exc:
        raise ValueError("Timestamp is outside the supported UTC range") from exc


InputTimestamp = Annotated[AwareDatetime, AfterValidator(normalize_input_timestamp)]


class APIRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class APIResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class PatientFields(BaseModel):
    patient_code: Code
    display_name: Name
    age: Annotated[int, Field(strict=True, ge=0, le=130)] | None = None
    affected_side: Side
    is_synthetic: Literal[True] = True


class PatientCreate(PatientFields, APIRequest):
    @field_validator("is_synthetic", mode="before")
    @classmethod
    def require_synthetic(cls, value: object) -> bool:
        if value is not True:
            raise ValueError("Patient profiles must be synthetic")
        return True


class PatientResponse(PatientFields, APIResponse):
    id: int
    created_at: StoredTimestamp
    updated_at: StoredTimestamp


class ExerciseFields(BaseModel):
    exercise_code: Code
    name: Name
    joint: Literal["elbow"]
    movement_type: Literal["flexion", "extension"]
    description: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None
    ) = None


class ExerciseCreate(ExerciseFields, APIRequest):
    pass


class ExerciseResponse(ExerciseFields, APIResponse):
    id: int
    created_at: StoredTimestamp


class SessionCreate(APIRequest):
    patient_id: Annotated[Identifier, Field(strict=True)]
    exercise_id: Annotated[Identifier, Field(strict=True)]
    side: Side
    measurement_source: MeasurementSource
    started_at: InputTimestamp | None = None


class SessionComplete(APIRequest):
    ended_at: InputTimestamp | None = None


class SessionResponse(APIResponse):
    id: int
    patient_id: int
    exercise_id: int
    side: Side
    started_at: StoredTimestamp
    ended_at: StoredTimestamp | None
    status: SessionStatus
    measurement_source: MeasurementSource
    repetitions: int
    min_angle_deg: float | None
    max_angle_deg: float | None
    rom_deg: float | None
    is_synthetic: bool
    created_at: StoredTimestamp
    updated_at: StoredTimestamp


class MeasurementFields(BaseModel):
    timestamp_ms: Counter
    angle_deg: Angle | None = None
    rom_deg: Angle | None = None
    repetitions: Counter
    measurement_valid: StrictBool
    invalid_reason: Reason | None = None
    is_synthetic: StrictBool


class MeasurementCreate(MeasurementFields, APIRequest):
    @model_validator(mode="after")
    def validate_measurement(self) -> Self:
        if self.measurement_valid:
            if self.angle_deg is None or self.invalid_reason is not None:
                raise ValueError(
                    "A valid measurement requires an angle and no invalid_reason"
                )
        elif self.angle_deg is not None or self.invalid_reason is None:
            raise ValueError(
                "An invalid measurement requires a null angle and an invalid_reason"
            )
        return self


class MeasurementResponse(MeasurementFields, APIResponse):
    id: int
    session_id: int
    created_at: StoredTimestamp

    @field_serializer("angle_deg")
    def serialize_angle(self, angle_deg: float | None) -> float | None:
        # Earlier Phase 2 builds accepted angles on invalid measurements.
        return angle_deg if self.measurement_valid else None

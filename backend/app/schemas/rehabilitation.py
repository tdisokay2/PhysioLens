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
    computed_field,
    field_serializer,
    field_validator,
    model_validator,
)

from app.services.clinical_rules import (
    BANDS,
    EXERCISE_CODES,
    MAX_PLANE_OFFSET_DEG,
    MAX_TRUNK_LEAN_DEG,
    MIN_CONFIDENCE,
    Classification,
    Compensation,
    ReviewReason,
)

Side = Literal["left", "right"]
MeasureType = Literal["active", "passive"]
SafetyKind = Literal["pain", "limit_exceeded", "user_stop"]
ReviewDecision = Literal["accept", "override_angle", "override_class"]
MeasurementSource = Literal["mock", "camera"]
SessionStatus = Literal["in_progress", "completed", "cancelled"]
Identifier = Annotated[int, Field(gt=0, le=2**63 - 1)]
Counter = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]
Angle = Annotated[float, Field(strict=True, ge=0, le=180, allow_inf_nan=False)]
Confidence = Annotated[float, Field(strict=True, ge=0, le=1, allow_inf_nan=False)]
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
    joint: Literal["elbow", "shoulder"]
    movement_type: Literal["flexion", "extension", "abduction"]
    description: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None
    ) = None


class ExerciseCreate(ExerciseFields, APIRequest):
    @model_validator(mode="after")
    def validate_movement(self) -> Self:
        if (self.joint, self.movement_type) not in BANDS:
            raise ValueError("This joint and movement have no ROM reference")
        return self


def available_for_measurement(code: str, joint: str, movement: str) -> bool:
    return code in EXERCISE_CODES and code == f"{joint}_{movement}"


class ExerciseResponse(ExerciseFields, APIResponse):
    id: int
    created_at: StoredTimestamp

    @computed_field
    @property
    def available_for_measurement(self) -> bool:
        return available_for_measurement(
            self.exercise_code, self.joint, self.movement_type
        )


class SessionCreate(APIRequest):
    patient_id: Annotated[Identifier, Field(strict=True)]
    exercise_id: Annotated[Identifier, Field(strict=True)]
    side: Side
    measurement_source: MeasurementSource
    measure_type: MeasureType | None = None
    safety_limit_deg: (
        Annotated[float, Field(gt=0, le=180, allow_inf_nan=False)] | None
    ) = None
    started_at: InputTimestamp | None = None


PlanState = Literal["active", "completed", "expired", "stopped"]
PlanAngle = Annotated[float, Field(strict=True, gt=0, le=180, allow_inf_nan=False)]


class PlanFields(BaseModel):
    side: Side
    target_angle_deg: PlanAngle
    safety_limit_deg: PlanAngle | None = None
    repetitions: Annotated[int, Field(strict=True, ge=1, le=50)]
    sessions_per_week: Annotated[int, Field(strict=True, ge=1, le=21)]
    total_sessions: Annotated[int, Field(strict=True, ge=1, le=100)]


class PlanCreate(PlanFields, APIRequest):
    patient_id: Annotated[Identifier, Field(strict=True)]
    exercise_id: Annotated[Identifier, Field(strict=True)]


class PlanProgress(APIResponse):
    done: int
    full: int
    expected: int
    last_7_days: int
    last_session_at: StoredTimestamp | None
    best_angle_deg: float | None


class HomePlanResponse(PlanFields, APIResponse):
    """What the patient's link shows. It names neither the patient nor the doctor."""

    exercise: ExerciseResponse
    state: PlanState
    on_hold: bool
    expires_at: StoredTimestamp
    progress: PlanProgress


class PlanResponse(HomePlanResponse):
    id: int
    patient_id: int
    token: str
    stopped_at: StoredTimestamp | None
    created_at: StoredTimestamp


class SessionComplete(APIRequest):
    ended_at: InputTimestamp | None = None
    pain_reported: StrictBool | None = None


class SafetyEventCreate(APIRequest):
    kind: SafetyKind
    angle_deg: Angle | None = None
    timestamp_ms: Counter | None = None


class SafetyEventResponse(APIResponse):
    id: int
    kind: SafetyKind
    angle_deg: float | None
    timestamp_ms: int | None
    created_at: StoredTimestamp


class DoctorReviewCreate(APIRequest):
    decision: ReviewDecision
    override_angle_deg: Angle | None = None
    override_class: Classification | None = None
    override_reason: Reason | None = None

    @model_validator(mode="after")
    def validate_override(self) -> Self:
        if (self.decision == "override_angle") != (self.override_angle_deg is not None):
            raise ValueError("override_angle requires only override_angle_deg")
        if (self.decision == "override_class") != (self.override_class is not None):
            raise ValueError("override_class requires only override_class")
        if self.decision != "accept" and self.override_reason is None:
            raise ValueError("An override requires a reason")
        return self


class DoctorReviewResponse(APIResponse):
    id: int
    decision: ReviewDecision
    override_reason: str | None
    original_angle_deg: float | None
    original_classification: Classification | None
    final_angle_deg: float | None
    final_classification: Classification | None
    created_at: StoredTimestamp


class SessionResponse(APIResponse):
    id: int
    plan_id: int | None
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
    measure_type: MeasureType | None
    safety_limit_deg: float | None
    pain_reported: bool | None
    confidence_score: float | None
    compensation_detected: list[Compensation] | None
    compensated_repetitions: int | None
    assessed_angle_deg: float | None
    classification: Classification | None
    review_reasons: list[ReviewReason] | None
    rule_version: str | None
    needs_review: bool
    safety_events: list[SafetyEventResponse]
    reviews: list[DoctorReviewResponse]
    created_at: StoredTimestamp
    updated_at: StoredTimestamp


class HomeSessionResponse(APIResponse):
    id: int
    status: SessionStatus
    safety_limit_deg: float | None
    repetitions: int
    assessed_angle_deg: float | None
    needs_review: bool


class MeasurementFields(BaseModel):
    timestamp_ms: Counter
    angle_deg: Angle | None = None
    rom_deg: Angle | None = None
    repetitions: Counter
    measurement_valid: StrictBool
    invalid_reason: Reason | None = None
    is_synthetic: StrictBool
    confidence: Confidence | None = None
    trunk_lean_deg: Angle | None = None
    plane_offset_deg: Angle | None = None
    # None: not checked. "none": checked and not found.
    compensation: Compensation | None = None


class MeasurementCreate(MeasurementFields, APIRequest):
    @model_validator(mode="after")
    def validate_measurement(self) -> Self:
        if self.measurement_valid:
            if self.angle_deg is None or self.invalid_reason is not None:
                raise ValueError(
                    "A valid measurement requires an angle and no invalid_reason"
                )
            if self.confidence is not None and self.confidence < MIN_CONFIDENCE:
                raise ValueError("Confidence is too low for a valid measurement")
            if (self.plane_offset_deg or 0) > MAX_PLANE_OFFSET_DEG:
                raise ValueError("The movement is too far from the camera plane")
            if (self.trunk_lean_deg or 0) > MAX_TRUNK_LEAN_DEG and (
                self.compensation in (None, "none")
            ):
                raise ValueError("This trunk lean must be marked as compensation")
        elif self.angle_deg is not None or self.invalid_reason is None:
            raise ValueError(
                "An invalid measurement requires a null angle and an invalid_reason"
            )
        return self


class MeasurementBatch(APIRequest):
    measurements: list[MeasurementCreate] = Field(min_length=1, max_length=100)


class HomeMeasurementResponse(MeasurementFields, APIResponse):
    @field_serializer("angle_deg")
    def serialize_angle(self, angle_deg: float | None) -> float | None:
        # Earlier Phase 2 builds accepted angles on invalid measurements.
        return angle_deg if self.measurement_valid else None


class MeasurementResponse(HomeMeasurementResponse):
    id: int
    session_id: int
    created_at: StoredTimestamp

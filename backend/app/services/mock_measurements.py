from collections.abc import Iterator
from itertools import chain
from math import cos, tau
from random import Random
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.rehabilitation import Counter, MeasurementCreate

MockExercise = Literal["elbow_flexion", "elbow_extension"]
EXERCISES: tuple[MockExercise, ...] = ("elbow_flexion", "elbow_extension")


class MockConfig(BaseModel):
    exercise: MockExercise = "elbow_flexion"
    seed: int = 42
    duration_ms: Annotated[Counter, Field(gt=0)] = 12_000
    interval_ms: Annotated[Counter, Field(gt=0)] = 200
    amplitude_deg: Annotated[float, Field(gt=0, le=150)] = 80
    invalid_probability: Annotated[float, Field(ge=0, le=1)] = 0.08


def mock_measurements(config: MockConfig) -> Iterator[MeasurementCreate]:
    """Emit virtual samples, including the beginning and end of the session."""
    rng = Random(config.seed)
    cycle_ms = 4000
    min_angle = max_angle = None
    repetitions = 0
    offsets = chain(
        range(0, config.duration_ms, config.interval_ms), (config.duration_ms,)
    )
    for timestamp_ms in offsets:
        if (
            0 < timestamp_ms < config.duration_ms
            and rng.random() < config.invalid_probability
        ):
            yield MeasurementCreate(
                timestamp_ms=timestamp_ms,
                repetitions=repetitions,
                measurement_valid=False,
                invalid_reason="simulated_tracking_loss",
                is_synthetic=True,
            )
            continue

        phase = (timestamp_ms % cycle_ms) / cycle_ms
        fraction = (1 - cos(tau * phase)) / 2
        if config.exercise == "elbow_extension":
            fraction = 1 - fraction
        fraction = max(0.0, min(1.0, fraction + rng.uniform(-0.01, 0.01)))
        angle = round(25 + config.amplitude_deg * fraction, 2)
        min_angle = angle if min_angle is None else min(min_angle, angle)
        max_angle = angle if max_angle is None else max(max_angle, angle)
        repetitions = timestamp_ms // cycle_ms
        yield MeasurementCreate(
            timestamp_ms=timestamp_ms,
            angle_deg=angle,
            rom_deg=max_angle - min_angle,
            repetitions=repetitions,
            measurement_valid=True,
            is_synthetic=True,
        )

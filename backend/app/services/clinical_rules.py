"""ROM rules from the E08 survey package (BV-02, BV-03, BV-04, BV-07).

Results are drafts for a doctor to confirm. They are not a diagnosis.
"""

from dataclasses import dataclass
from typing import Literal

RULE_VERSION = "E08-2027.01"

Classification = Literal["normal", "suspected", "limited"]
Compensation = Literal["none", "trunk_lean", "shoulder_hike", "back_arch"]
ReviewReason = Literal[
    "pain",
    "limit_exceeded",
    "user_stop",
    "compensation",
    "near_threshold",
    "low_confidence",
    "no_valid_angle",
]

# Stated in the survey package.
BUFFER_DEG = 5.0
MAX_TRUNK_LEAN_DEG = 12.0
# Proposed here: the package gives no number, only sample cases (0.42 and 28° are
# rejected, 0.89 and 6° are accepted). frontend/lib/joint-tracker.ts uses the same values.
MIN_CONFIDENCE = 0.5
REVIEW_CONFIDENCE = 0.7
MAX_PLANE_OFFSET_DEG = 25.0


@dataclass(frozen=True)
class Band:
    normal: float
    suspected: float
    # Elbow extension is judged by the remaining flexion, so a smaller angle is better.
    smaller_is_better: bool = False


BANDS: dict[tuple[str, str], Band] = {
    ("elbow", "flexion"): Band(135, 113),
    ("elbow", "extension"): Band(1, 10, smaller_is_better=True),
    ("shoulder", "flexion"): Band(162, 135),
    ("shoulder", "abduction"): Band(162, 135),
}
EXERCISE_CODES = tuple(f"{joint}_{movement}" for joint, movement in BANDS)


def classify(joint: str, movement: str, angle_deg: float) -> Classification | None:
    band = BANDS.get((joint, movement))
    if band is None:
        return None
    if band.smaller_is_better:
        if angle_deg < band.normal:
            return "normal"
        return "suspected" if angle_deg <= band.suspected else "limited"
    if angle_deg >= band.normal:
        return "normal"
    return "suspected" if angle_deg >= band.suspected else "limited"


def near_threshold(joint: str, movement: str, angle_deg: float) -> bool:
    band = BANDS.get((joint, movement))
    return band is not None and any(
        abs(angle_deg - limit) <= BUFFER_DEG for limit in (band.normal, band.suspected)
    )


def assessed_angle(
    joint: str, movement: str, minimum: float | None, maximum: float | None
) -> float | None:
    """The best angle reached, to the one decimal place that is reported."""
    band = BANDS.get((joint, movement))
    value = minimum if band and band.smaller_is_better else maximum
    return None if value is None else round(value, 1)

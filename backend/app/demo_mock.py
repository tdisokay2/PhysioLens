import argparse
import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.models.rehabilitation import utc_now
from app.schemas.rehabilitation import SessionComplete, SessionCreate
from app.services.mock_measurements import EXERCISES, MockConfig, mock_measurements

ApiRequest = Callable[[str, str, dict | None], Any]


def request_json(base_url: str, method: str, path: str, payload: dict | None) -> Any:
    request = Request(
        f"{base_url.rstrip('/')}{path}",
        method=method,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=10) as response:
            return json.load(response)
    except HTTPError as exc:
        with exc:
            detail = exc.read(4096).decode(errors="replace")
        raise RuntimeError(
            f"{method} {path} returned HTTP {exc.code}: {detail}"
        ) from exc
    except URLError as exc:
        raise RuntimeError(f"{method} {path} failed: {exc.reason}") from exc


def run_demo(
    request: ApiRequest,
    patient_id: int,
    config: MockConfig,
    started_at: datetime | None = None,
) -> dict:
    patient = request("GET", f"/patients/{patient_id}", None)
    if patient["is_synthetic"] is not True:
        raise ValueError("The mock demo requires a synthetic patient")
    exercises = request("GET", "/exercises", None)
    exercise = next(
        (item for item in exercises if item["exercise_code"] == config.exercise), None
    )
    if exercise is None:
        raise ValueError(
            f"Exercise {config.exercise} is missing. Run the seed command first."
        )
    if (exercise["joint"], exercise["movement_type"]) != (
        "elbow",
        config.exercise.removeprefix("elbow_"),
    ):
        raise ValueError(f"Exercise {config.exercise} has an incompatible movement")

    now = utc_now().replace(tzinfo=UTC)
    duration = timedelta(milliseconds=config.duration_ms)
    session_data = SessionCreate(
        patient_id=patient_id,
        exercise_id=exercise["id"],
        side=patient["affected_side"],
        measurement_source="mock",
        started_at=started_at if started_at is not None else now - duration,
    )
    completion = SessionComplete(ended_at=session_data.started_at + duration)
    if completion.ended_at > now:
        raise ValueError(
            "Accelerated mock session must end at or before the current UTC time"
        )
    session = request("POST", "/sessions", session_data.model_dump(mode="json"))
    session_path = f"/sessions/{session['id']}"
    total = invalid = 0
    try:
        for event in mock_measurements(config):
            request(
                "POST", f"{session_path}/measurements", event.model_dump(mode="json")
            )
            total += 1
            invalid += not event.measurement_valid
        summary = request(
            "PATCH", f"{session_path}/complete", completion.model_dump(mode="json")
        )
    except (OSError, RuntimeError, ValueError) as exc:
        raise RuntimeError(
            f"Mock session {session['id']} was created but the demo stopped: {exc}"
        ) from exc
    return {"measurements": total, "invalid_measurements": invalid, "session": summary}


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Persist an accelerated mock session over HTTP."
    )
    parser.add_argument("--base-url", default="http://127.0.0.1:8000/api/v1")
    parser.add_argument("--patient-id", type=int, required=True)
    parser.add_argument("--exercise", choices=EXERCISES, default="elbow_flexion")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--duration-ms", type=int, default=12_000)
    parser.add_argument("--interval-ms", type=int, default=200)
    parser.add_argument("--started-at", type=datetime.fromisoformat)
    args = parser.parse_args()
    try:
        config = MockConfig(
            exercise=args.exercise,
            seed=args.seed,
            duration_ms=args.duration_ms,
            interval_ms=args.interval_ms,
        )
        result = run_demo(
            partial(request_json, args.base_url),
            args.patient_id,
            config,
            args.started_at,
        )
        print(json.dumps(result))
    except (ValueError, OverflowError, RuntimeError) as exc:
        parser.exit(1, f"Demo failed: {exc}\n")


if __name__ == "__main__":
    main()

import type {
	LostReason,
	PoseLandmark,
	PoseResult,
	Posture,
} from "./pose-adapter";

// The elbow is 0° when straight and the shoulder is 0° with the arm along the trunk.
// evaluation/metrics.py states the repetition limits as interior elbow angles (140° and
// 100°). The server refuses samples outside minConfidence and maxPlaneOffsetDeg, see
// backend/app/services/clinical_rules.py.
export const TRACKER = {
	minConfidence: 0.5,
	maxPlaneOffsetDeg: 25,
	minSegmentPx: 8,
	smoothingMs: 100,
	lossResetMs: 500,
	extendedMaxDeg: 40,
	flexedMinDeg: 80,
};

type Pixel = { x: number; y: number };

/** The angle between the two segments that meet at the vertex. */
export function interiorAngle(fixed: Pixel, vertex: Pixel, moving: Pixel) {
	const u = { x: fixed.x - vertex.x, y: fixed.y - vertex.y };
	const v = { x: moving.x - vertex.x, y: moving.y - vertex.y };
	const lengths = [Math.hypot(u.x, u.y), Math.hypot(v.x, v.y)];
	if (!lengths.every((length) => length >= TRACKER.minSegmentPx)) return null;
	const cosine = (u.x * v.x + u.y * v.y) / (lengths[0] * lengths[1]);
	return (Math.acos(Math.min(1, Math.max(-1, cosine))) * 180) / Math.PI;
}

const UNCHECKED: Posture = {
	confidence: null,
	planeOffsetDeg: null,
	trunkLeanDeg: null,
	compensation: null,
};

const isCompensated = ({ compensation }: Posture) =>
	compensation !== null && compensation !== "none";

/** Turns three landmarks per frame into a smoothed angle and a repetition count. */
export function createJointTracker(exerciseCode: string) {
	const shoulder = exerciseCode.startsWith("shoulder_");
	const home = exerciseCode === "elbow_extension" ? "flexed" : "extended";
	let filtered: number | null = null;
	let lastValid: number | null = null;
	let compensated = false;
	let repetitions = 0;
	let armed = false;
	let away = false;

	function measure(
		landmarks: readonly PoseLandmark[],
		width: number,
		height: number,
		posture: Posture,
	): number | LostReason {
		if (
			landmarks.length !== 3 ||
			!landmarks.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
		)
			return "missing_landmark";
		if (
			landmarks.some((p) => !((p.confidence ?? 0) >= TRACKER.minConfidence)) ||
			(posture.confidence ?? 1) < TRACKER.minConfidence
		)
			return "low_confidence";
		if ((posture.planeOffsetDeg ?? 0) > TRACKER.maxPlaneOffsetDeg)
			return "camera_plane";
		// The aspect ratio matters: normalised coordinates would distort the angle.
		const [fixed, vertex, moving] = landmarks.map((p) => ({
			x: p.x * width,
			y: p.y * height,
		}));
		const interior = interiorAngle(fixed, vertex, moving);
		if (interior === null) return "degenerate_geometry";
		return shoulder ? interior : 180 - interior;
	}

	function count(angle: number) {
		const posture =
			angle <= TRACKER.extendedMaxDeg
				? "extended"
				: angle >= TRACKER.flexedMinDeg
					? "flexed"
					: null;
		if (posture === null) return;
		if (posture === home) {
			if (armed && away) repetitions++;
			armed = true;
			away = false;
		} else if (armed) away = true;
	}

	return {
		update(
			landmarks: readonly PoseLandmark[],
			timestampMs: number,
			width: number,
			height: number,
			posture = UNCHECKED,
		): PoseResult {
			const raw = measure(landmarks, width, height, posture);
			if (typeof raw === "string")
				return {
					status: "lost",
					angleDeg: null,
					reason: raw,
					landmarks,
					repetitions,
					posture,
				};
			const gap = lastValid === null ? null : timestampMs - lastValid;
			if (filtered === null || gap === null || gap > TRACKER.lossResetMs) {
				// A long loss may hide part of a movement, so that cycle is not counted.
				filtered = raw;
				armed = false;
				away = false;
			} else if (compensated !== isCompensated(posture)) {
				// Smoothing must not carry a compensated angle into the samples that count.
				filtered = raw;
			} else {
				const weight = 1 - Math.exp(-gap / TRACKER.smoothingMs);
				filtered += weight * (raw - filtered);
			}
			lastValid = timestampMs;
			compensated = isCompensated(posture);
			count(filtered);
			return {
				status: "tracking",
				angleDeg: filtered,
				landmarks,
				repetitions,
				posture,
			};
		},
	};
}

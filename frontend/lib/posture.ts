import type { Side } from "./domain";
import type { Compensation, PoseLandmark, Posture } from "./pose-adapter";

type Point = { x: number; y: number };
export type BodyPoint = Point & { visibility?: number };
export type WorldPoint = Point & { z: number };

// The survey package defines the trunk limit (12°). It names shoulder hiking and back
// arching without a number, so the shoulder limit is a proposal to confirm with the clinic.
// MediaPipe's depth for the wrist is rough: on a well-framed test clip the forearm read up
// to 41° out of plane while the upper arm and trunk stayed below 18°. So the forearm only
// counts when it clearly points at the camera.
export const POSTURE = {
	maxTrunkLeanDeg: 12,
	maxShoulderTiltDeg: 15,
	maxForearmTiltDeg: 50,
};

// BlazePose indices. Left and right are the person's own sides.
const NOSE = 0;
const BODY: Record<
	Side,
	{ shoulder: number; elbow: number; wrist: number; hip: number }
> = {
	left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23 },
	right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24 },
};

const degrees = (radians: number) => (radians * 180) / Math.PI;
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const middle = (a: Point, b: Point) => ({
	x: (a.x + b.x) / 2,
	y: (a.y + b.y) / 2,
});

/** How far a segment points towards or away from the camera, 0° when it is in the image plane. */
function tilt(a: WorldPoint, b: WorldPoint) {
	return degrees(
		Math.atan2(Math.abs(a.z - b.z), Math.hypot(a.x - b.x, a.y - b.y)),
	);
}

/**
 * Picks the three points whose angle is measured and judges how the person is standing.
 * Shoulder flexion is filmed from the side and abduction from the front. Elbow exercises
 * do not check the trunk, because the hips are often outside the frame.
 */
export function readPose(
	body: readonly BodyPoint[],
	world: readonly WorldPoint[],
	exerciseCode: string,
	side: Side,
	width: number,
	height: number,
): { landmarks: PoseLandmark[]; posture: Posture } {
	const own = BODY[side];
	const other = BODY[side === "left" ? "right" : "left"];
	const pixel = (index: number) => ({
		x: body[index].x * width,
		y: body[index].y * height,
	});
	const landmark = (
		name: PoseLandmark["name"],
		index: number,
		point = pixel(index),
	) => ({
		name,
		x: point.x / width,
		y: point.y / height,
		confidence: body[index].visibility ?? null,
	});
	const planeOffset = (...segments: [number, number][]) =>
		world.length
			? Math.max(...segments.map(([a, b]) => tilt(world[a], world[b])))
			: null;
	const confidence = (...indices: number[]) =>
		Math.min(...indices.map((index) => body[index].visibility ?? 0));

	if (!exerciseCode.startsWith("shoulder_")) {
		const upperArm = planeOffset([own.shoulder, own.elbow]);
		const forearm = planeOffset([own.elbow, own.wrist]);
		return {
			landmarks: [
				landmark("shoulder", own.shoulder),
				landmark("elbow", own.elbow),
				landmark("wrist", own.wrist),
			],
			posture: {
				confidence: confidence(own.shoulder, own.elbow, own.wrist),
				planeOffsetDeg:
					forearm !== null && forearm > POSTURE.maxForearmTiltDeg
						? forearm
						: upperArm,
				trunkLeanDeg: null,
				compensation: null,
			},
		};
	}

	const frontal = exerciseCode === "shoulder_abduction";
	const shoulder = pixel(own.shoulder);
	// From the front the midline is the trunk axis: the side line slants inwards at the hip.
	const top = frontal ? middle(shoulder, pixel(other.shoulder)) : shoulder;
	const bottom = frontal
		? middle(pixel(own.hip), pixel(other.hip))
		: pixel(own.hip);
	const up = minus(top, bottom);
	const length = Math.hypot(up.x, up.y);
	const lean = degrees(Math.atan2(Math.abs(up.x), -up.y));

	let compensation: Compensation = "none";
	if (lean > POSTURE.maxTrunkLeanDeg) {
		const facing = pixel(NOSE).x - shoulder.x;
		compensation = !frontal && up.x * facing < 0 ? "back_arch" : "trunk_lean";
	} else if (frontal && length) {
		const across = minus(shoulder, pixel(other.shoulder));
		const raised = (across.x * up.x + across.y * up.y) / length;
		const slope = degrees(
			Math.asin(
				Math.min(
					1,
					Math.max(-1, raised / (Math.hypot(across.x, across.y) || 1)),
				),
			),
		);
		if (slope > POSTURE.maxShoulderTiltDeg) compensation = "shoulder_hike";
	}

	const required = [own.hip, own.shoulder, own.elbow];
	if (frontal) required.push(other.hip, other.shoulder);
	return {
		landmarks: [
			// The trunk axis drawn through the shoulder, so the angle is arm against trunk.
			landmark("hip", own.hip, minus(shoulder, up)),
			landmark("shoulder", own.shoulder),
			landmark("elbow", own.elbow),
		],
		posture: {
			confidence: confidence(...required),
			planeOffsetDeg: planeOffset(
				[own.hip, own.shoulder],
				[own.shoulder, own.elbow],
			),
			trunkLeanDeg: lean,
			compensation,
		},
	};
}

import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createMeasurementMapper,
	createSampler,
} from "../lib/camera-recording.ts";
import { observedROM } from "../lib/domain.ts";
import { createJointTracker } from "../lib/joint-tracker.ts";
import { readPose } from "../lib/posture.ts";

const WIDTH = 1280;
const HEIGHT = 720;
const rad = (deg) => (deg * Math.PI) / 180;
const turn = ({ x, y }, deg, at) => ({
	x: at.x + (x - at.x) * Math.cos(rad(deg)) - (y - at.y) * Math.sin(rad(deg)),
	y: at.y + (x - at.x) * Math.sin(rad(deg)) + (y - at.y) * Math.cos(rad(deg)),
});

/**
 * A person in pixels. raise: arm against the trunk. lean: trunk rotation, positive towards
 * the right of the picture. The right side is measured and is on the left of a front view.
 */
function person({
	raise = 90,
	lean = 0,
	hike = 0,
	front = false,
	visibility = 0.95,
	far = 0.95,
	depth = 0,
	forearmDepth = 0,
}) {
	const hipCentre = { x: 640, y: 560 };
	const half = front ? 70 : 0;
	const points = {
		0: { x: front ? 640 : 690, y: 230 },
		11: { x: 640 + half, y: 320 },
		12: { x: 640 - half, y: 320 - hike },
		23: { x: 640 + half * 0.6, y: 560 },
		24: { x: 640 - half * 0.6, y: 560 },
	};
	const sign = front ? -1 : 1;
	points[14] = {
		x: points[12].x + sign * 130 * Math.sin(rad(raise)),
		y: points[12].y + 130 * Math.cos(rad(raise)),
	};
	points[16] = {
		x: points[14].x + sign * 110 * Math.sin(rad(raise)),
		y: points[14].y + 110 * Math.cos(rad(raise)),
	};
	const body = Array.from({ length: 33 }, () => ({
		x: 0,
		y: 0,
		visibility: 0,
	}));
	const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
	for (const [index, point] of Object.entries(points)) {
		const { x, y } = turn(point, lean, hipCentre);
		const other = index === "11" || index === "23";
		body[index] = {
			x: x / WIDTH,
			y: y / HEIGHT,
			visibility: other ? far : visibility,
		};
		world[index] = { x: x / 400, y: y / 400, z: 0 };
	}
	const length = 130 / 400;
	world[14].z = length * Math.tan(rad(depth));
	world[16].z = world[14].z + (110 / 400) * Math.tan(rad(forearmDepth));
	return [body, world];
}
const read = (code, options) =>
	readPose(...person(options), code, "right", WIDTH, HEIGHT);
const track = (code, options) => {
	const { landmarks, posture } = read(code, options);
	return createJointTracker(code).update(landmarks, 0, WIDTH, HEIGHT, posture);
};
const close = (actual, expected, tolerance = 1e-6) =>
	assert.ok(
		Math.abs(actual - expected) < tolerance,
		`${actual} should be ${expected}`,
	);

test("selects the anatomical left and right elbow independently", () => {
	const body = Array.from({ length: 33 }, () => ({
		x: 0,
		y: 0,
		visibility: 0,
	}));
	for (const [index, x, y] of [
		[11, 0.7, 0.3],
		[13, 0.7, 0.5],
		[15, 0.7, 0.7],
		[12, 0.3, 0.3],
		[14, 0.3, 0.5],
		[16, 0.15, 0.5],
	]) {
		body[index] = { x, y, visibility: 0.95 };
	}
	for (const [side, expected] of [
		["left", 0],
		["right", 90],
	]) {
		const code = "elbow_flexion";
		const { landmarks, posture } = readPose(
			body,
			[],
			code,
			side,
			WIDTH,
			HEIGHT,
		);
		const reading = createJointTracker(code).update(
			landmarks,
			0,
			WIDTH,
			HEIGHT,
			posture,
		);
		close(reading.angleDeg, expected);
	}
});

test("shoulder angles are measured against the trunk in both views", () => {
	for (const raise of [0, 45, 90, 135, 168.5]) {
		close(track("shoulder_flexion", { raise }).angleDeg, raise);
		close(track("shoulder_abduction", { raise, front: true }).angleDeg, raise);
	}
	// Leaning 16.5° lifts the arm to 152° in the picture, but the joint moved 135.5°.
	const lean = track("shoulder_abduction", {
		raise: 135.5,
		lean: 16.5,
		front: true,
	});
	close(lean.angleDeg, 135.5);
	assert.equal(lean.posture.compensation, "trunk_lean");
	close(lean.posture.trunkLeanDeg, 16.5);
});

test("compensation starts above the limit and names the movement", () => {
	const kind = (code, options) => read(code, options).posture.compensation;
	const front = { front: true };
	assert.equal(kind("shoulder_abduction", { ...front, lean: 11.9 }), "none");
	assert.equal(
		kind("shoulder_abduction", { ...front, lean: -12.1 }),
		"trunk_lean",
	);
	assert.equal(kind("shoulder_abduction", { ...front, hike: 30 }), "none");
	assert.equal(
		kind("shoulder_abduction", { ...front, hike: 60 }),
		"shoulder_hike",
	);
	// The person faces the right of the picture, so leaning left is backwards.
	assert.equal(kind("shoulder_flexion", { lean: -15 }), "back_arch");
	assert.equal(kind("shoulder_flexion", { lean: 15 }), "trunk_lean");
	// The elbow view may not show the hips. Not checked is not the same as none.
	assert.equal(kind("elbow_flexion", { lean: 30 }), null);
});

test("poor viewing conditions give a reason instead of an angle", () => {
	const reason = (code, options) => track(code, options).reason;
	assert.equal(reason("shoulder_flexion", { depth: 28 }), "camera_plane");
	assert.equal(reason("shoulder_flexion", { depth: 6 }), undefined);
	assert.equal(reason("elbow_flexion", { depth: 28 }), "camera_plane");
	// Rough wrist depth is tolerated. A forearm pointing at the camera is not.
	assert.equal(reason("elbow_flexion", { forearmDepth: 41 }), undefined);
	assert.equal(reason("elbow_flexion", { forearmDepth: 60 }), "camera_plane");
	assert.equal(
		reason("shoulder_flexion", { visibility: 0.42 }),
		"low_confidence",
	);
	// From the side the far shoulder is hidden and is not needed.
	assert.equal(reason("shoulder_flexion", { far: 0.1 }), undefined);
	assert.equal(
		reason("shoulder_abduction", { far: 0.1, front: true }),
		"low_confidence",
	);
});

test("compensated samples are kept as evidence but not in the ROM", () => {
	const tracker = createJointTracker("shoulder_abduction");
	const map = createMeasurementMapper();
	const sampler = createSampler();
	const kept = [];
	for (let ms = 0; ms <= 4000; ms += 40) {
		const raise = 70 - 60 * Math.cos((2 * Math.PI * ms) / 4000);
		const { landmarks, posture } = read("shoulder_abduction", {
			raise,
			lean: raise > 100 ? 15 : 0,
			front: true,
		});
		const result = tracker.update(landmarks, ms, WIDTH, HEIGHT, posture);
		kept.push(...sampler.push(map(result, ms)));
	}
	kept.push(...sampler.flush());
	assert.ok(
		kept.some((s) => s.compensation === "trunk_lean" && s.angle_deg > 120),
	);
	close(observedROM(kept), 90, 3);
	close(observedROM(kept), kept.at(-1).rom_deg);
});

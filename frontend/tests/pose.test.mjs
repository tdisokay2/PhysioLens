import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createMeasurementMapper,
	createSampler,
	recordMeasurements,
} from "../lib/camera-recording.ts";
import { createJointTracker, interiorAngle } from "../lib/joint-tracker.ts";

const WIDTH = 1280;
const HEIGHT = 720;
/** Landmarks for a given flexion, normalised by a non-square frame. */
function arm(flexion, confidence = 0.9) {
	const radians = (flexion * Math.PI) / 180;
	const point = (name, x, y) => ({
		name,
		x: x / WIDTH,
		y: y / HEIGHT,
		confidence,
	});
	return [
		point("shoulder", 640, 200),
		point("elbow", 640, 400),
		point(
			"wrist",
			640 + 180 * Math.sin(radians),
			400 + 180 * Math.cos(radians),
		),
	];
}
const wave = (ms) => 70 - 60 * Math.cos((2 * Math.PI * ms) / 2000);
function run(code, from, to, flexion, tracker = createJointTracker(code)) {
	let last;
	for (let ms = from; ms <= to; ms += 33) {
		const value = flexion(ms);
		last = tracker.update(value === null ? [] : arm(value), ms, WIDTH, HEIGHT);
	}
	return last;
}

test("flexion is zero for a straight arm and ignores the frame aspect ratio", () => {
	for (const expected of [0, 45, 90, 150]) {
		const result = createJointTracker("elbow_flexion").update(
			arm(expected),
			0,
			WIDTH,
			HEIGHT,
		);
		assert.ok(Math.abs(result.angleDeg - expected) < 1e-6);
	}
	const p = { x: 5, y: 5 };
	assert.equal(interiorAngle(p, p, { x: 100, y: 100 }), null);
});

test("tracking loss reports why and never carries an angle", () => {
	const tracker = createJointTracker("elbow_flexion");
	const reason = (points) => {
		const result = tracker.update(points, 0, WIDTH, HEIGHT);
		assert.equal(result.angleDeg, null);
		return result.reason;
	};
	assert.equal(reason([]), "missing_landmark");
	assert.equal(reason(arm(90, 0.2)), "low_confidence");
	assert.equal(reason(arm(90, null)), "low_confidence");
	const flat = arm(90).map((point) => ({ ...point, x: 0.5, y: 0.5 }));
	assert.equal(reason(flat), "degenerate_geometry");
});

test("counts complete cycles for both exercises", () => {
	assert.equal(run("elbow_flexion", 0, 10200, wave).repetitions, 5);
	assert.equal(
		run("elbow_extension", 0, 10200, (ms) => 140 - wave(ms)).repetitions,
		5,
	);
});

test("partial movement and jitter at a threshold do not count", () => {
	const partial = (ms) => 35 - 25 * Math.cos((2 * Math.PI * ms) / 2000);
	assert.equal(run("elbow_flexion", 0, 10000, partial).repetitions, 0);
	const jitter = (ms) => 80 + (ms % 2 ? 4 : -4);
	assert.equal(run("elbow_flexion", 0, 10000, jitter).repetitions, 0);
});

test("a long loss drops the current cycle and keeps earlier repetitions", () => {
	const long = (ms) => (ms > 2600 && ms < 3400 ? null : wave(ms));
	assert.equal(run("elbow_flexion", 0, 8200, long).repetitions, 3);
	const short = (ms) => (ms > 2600 && ms < 2900 ? null : wave(ms));
	assert.equal(run("elbow_flexion", 0, 8200, short).repetitions, 4);
});

function samplesOf(duration, flexion) {
	const tracker = createJointTracker("elbow_flexion");
	const map = createMeasurementMapper();
	const all = [];
	for (let ms = 0; ms <= duration; ms += 33) {
		const value = flexion(ms);
		all.push(
			map(
				tracker.update(value === null ? [] : arm(value), ms, WIDTH, HEIGHT),
				ms,
			),
		);
	}
	return all;
}
const romOf = (samples) => {
	const angles = samples
		.filter((sample) => sample.measurement_valid)
		.map((sample) => sample.angle_deg);
	return Math.max(...angles) - Math.min(...angles);
};

test("saved samples give the same ROM, count, end time and loss as all frames", () => {
	const all = samplesOf(8200, (ms) =>
		ms > 2650 && ms < 2950 ? null : wave(ms),
	);
	const sampler = createSampler();
	const kept = [...all.flatMap((s) => sampler.push(s)), ...sampler.flush()];
	assert.ok(kept.length < all.length / 2);
	assert.equal(new Set(kept).size, kept.length);
	assert.deepEqual(
		kept.map((s) => s.timestamp_ms),
		kept.map((s) => s.timestamp_ms).toSorted((a, b) => a - b),
	);
	assert.equal(romOf(kept), romOf(all));
	const count = (list) => Math.max(...list.map((s) => s.repetitions));
	assert.equal(count(kept), count(all));
	assert.equal(kept.at(-1), all.at(-1));
	const changes = (list) =>
		list.filter(
			(s, i) => i && s.measurement_valid !== list[i - 1].measurement_valid,
		);
	assert.deepEqual(changes(kept), changes(all));
	for (const sample of kept)
		assert.equal(sample.measurement_valid, sample.invalid_reason === null);
});

const frame = (angleDeg) => ({
	status: "tracking",
	angleDeg,
	landmarks: [],
	repetitions: 0,
	posture: {
		confidence: 0.9,
		planeOffsetDeg: 3,
		trunkLeanDeg: null,
		compensation: null,
	},
});
function manualSource() {
	const state = { stopped: false };
	return {
		state,
		source: (listener) => {
			state.listener = listener;
			return () => {
				state.stopped = true;
			};
		},
	};
}

test("recording saves in order, one at a time, and drains after stop", async () => {
	const { state, source } = manualSource();
	const controller = new AbortController();
	const stored = [];
	let running = 0;
	let requests = 0;
	const task = recordMeasurements(
		source,
		controller.signal,
		async (samples) => {
			requests++;
			assert.equal(++running, 1);
			await new Promise((resolve) => setTimeout(resolve, 2));
			running--;
			return samples;
		},
		(samples) => stored.push(...samples.map((s) => s.timestamp_ms)),
	);
	for (let ms = 0; ms <= 2000; ms += 100) state.listener.frame(frame(50), ms);
	controller.abort();
	state.listener.frame(frame(170), 2100);
	assert.equal(await task, "stopped");
	assert.equal(state.stopped, true);
	assert.equal(stored.at(-1), 2000);
	// Everything queued before the writer runs goes out together in one request.
	assert.equal(requests, 1);
	assert.deepEqual(
		stored,
		stored.toSorted((a, b) => a - b),
	);
});

test("recording stops on a full queue, a failed write or a lost camera", async () => {
	const full = manualSource();
	const stored = [];
	const backlog = recordMeasurements(
		full.source,
		new AbortController().signal,
		async (samples) => samples,
		(samples) => stored.push(...samples),
		5,
	);
	for (let ms = 0; ms <= 4000; ms += 100)
		full.state.listener.frame(frame(50), ms);
	assert.equal(await backlog, "backlog");
	assert.ok(stored.length >= 5 && stored.length <= 8);

	const failing = manualSource();
	const failed = recordMeasurements(
		failing.source,
		new AbortController().signal,
		async () => {
			throw new Error("offline");
		},
		() => assert.fail("nothing was saved"),
	);
	failing.state.listener.frame(frame(50), 0);
	failing.state.listener.frame(frame(50), 300);
	await assert.rejects(failed, /offline/);
	assert.equal(failing.state.stopped, true);

	const lost = recordMeasurements(
		(listener) => {
			listener.end();
			return () => {};
		},
		new AbortController().signal,
		async (samples) => samples,
		() => {},
	);
	assert.equal(await lost, "ended");
});

test("recording ignores duplicate milliseconds and older frames", async () => {
	const { state, source } = manualSource();
	const controller = new AbortController();
	const stored = [];
	const task = recordMeasurements(
		source,
		controller.signal,
		async (samples) => samples,
		(samples) => stored.push(...samples),
	);
	state.listener.frame(frame(0), 0.1);
	state.listener.frame(frame(180), 0.9);
	state.listener.frame(frame(45), 200.1);
	state.listener.frame(frame(180), 115);
	controller.abort();
	assert.equal(await task, "stopped");
	assert.deepEqual(
		stored.map((sample) => [
			sample.timestamp_ms,
			sample.angle_deg,
			sample.rom_deg,
		]),
		[
			[0, 0, 0],
			[200, 45, 45],
		],
	);
});

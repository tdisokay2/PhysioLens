import assert from "node:assert/strict";
import { test } from "node:test";
import {
	angle,
	dailyActivity,
	dateLabel,
	dateTime,
	elapsed,
	inLocalDayRange,
	measurementDuration,
	nameMatches,
	observedROM,
	sessionDuration,
	timelinePoints,
} from "../lib/domain.ts";
import { ApiError, request } from "../lib/api.ts";
import { playMeasurements } from "../lib/playback.ts";
import { jointArc, jointSweep, radialPoint } from "../lib/joint-geometry.ts";

const sample = (offset, valid = true) => ({
	timestamp_ms: offset,
	angle_deg: 90,
	rom_deg: 0,
	repetitions: 0,
	measurement_valid: valid,
	invalid_reason: valid ? null : "occlusion",
	is_synthetic: true,
});

test("Vietnamese patient search folds accents, spaces and case", () => {
	const patient = { patient_code: "DEMO-007", display_name: "Đỗ Ánh" };
	assert.equal(nameMatches(patient, " DO ANH "), true);
	assert.equal(nameMatches(patient, "demo-007"), true);
	assert.equal(nameMatches(patient, "DEMO-008"), false);
});

test("invalid angles remain gaps and zero is a valid angle", () => {
	const points = timelinePoints([
		{ ...sample(0), angle_deg: 0 },
		sample(200, false),
		sample(400),
	]);
	assert.deepEqual(points, [
		{ ms: 0, angle: 0, invalid: false },
		{ ms: 200, angle: null, invalid: true },
		{ ms: 400, angle: 90, invalid: false },
	]);
	assert.equal(angle(null), "—");
	assert.equal(angle(0), "0°");
	assert.equal(elapsed(null), "—");
});

test("running ROM uses raw valid angles even when the sample ROM disagrees", () => {
	const zero = { ...sample(0), angle_deg: 0 };
	const fractional = { ...sample(500), angle_deg: 79.345678 };
	const invalid = { ...sample(1200, false), angle_deg: 180, rom_deg: 180 };
	assert.equal(observedROM([invalid]), null);
	assert.equal(observedROM([zero, invalid]), 0);
	assert.equal(observedROM([zero, fractional, invalid]), 79.345678);
	assert.equal(angle(observedROM([zero, fractional, invalid])), "79,3°");
});

test("measurement duration includes invalid offsets and differs from session wall time", () => {
	const started_at = "2026-12-28T17:00:00Z";
	const ended_at = "2026-12-28T17:00:15.8Z";
	assert.equal(measurementDuration([]), null);
	assert.equal(measurementDuration([sample(0)]), 0);
	assert.equal(measurementDuration([sample(1200, false), sample(0)]), 1200);
	assert.equal(elapsed(1200, true), "00:01,2");
	assert.equal(
		elapsed(sessionDuration({ started_at, ended_at }), true),
		"00:15,8",
	);
});

test("Vietnamese calendar filters and daily counts agree across midnight", () => {
	const before = "2026-12-31T16:59:59.999Z";
	const after = "2026-12-31T17:00:00Z";
	assert.equal(dateLabel(after), "01/01/2027");
	assert.equal(dateTime(before), "31/12/2026 23:59");
	assert.equal(dateTime(after), "01/01/2027 00:00");
	assert.equal(inLocalDayRange(before, "2027-01-01", "2027-01-01"), false);
	assert.equal(inLocalDayRange(after, "2027-01-01", "2027-01-01"), true);
	assert.deepEqual(dailyActivity([after, before, after], 3), [
		{ day: "2026-12-30", count: 0 },
		{ day: "2026-12-31", count: 1 },
		{ day: "2027-01-01", count: 2 },
	]);
});

test("joint arc is bounded by both arm rays and uses the smaller signed sweep", () => {
	const elbow = { x: 5, y: 5 };
	const shoulder = { x: 15, y: 5 };
	assert.equal(jointSweep(shoulder, elbow, { x: 15, y: 5 }), 0);
	assert.equal(jointSweep(shoulder, elbow, { x: 5, y: -5 }), -Math.PI / 2);
	assert.equal(
		jointArc(elbow, 0, -Math.PI / 2, 10),
		"M 15 5 A 10 10 0 0 0 5.000000000000001 -5",
	);
	const wrist = radialPoint(elbow, 112, (79.345678 * Math.PI) / 180);
	assert.ok(
		Math.abs((jointSweep(shoulder, elbow, wrist) * 180) / Math.PI - 79.345678) <
			1e-10,
	);
});

test("API uses same-origin paths, preserves HTTP status and maps network failures", async (context) => {
	const stub = context.mock.method(
		globalThis,
		"fetch",
		async () => new Response('{"patients":15}'),
	);
	assert.deepEqual(await request("/dashboard/counts"), { patients: 15 });
	assert.equal(stub.mock.calls[0].arguments[0], "/api/v1/dashboard/counts");
	stub.mock.mockImplementation(async () => new Response(null, { status: 409 }));
	await assert.rejects(
		request("/patients"),
		(error) => error instanceof ApiError && error.status === 409,
	);
	stub.mock.mockImplementation(async () => {
		throw new TypeError("offline");
	});
	await assert.rejects(
		request("/patients"),
		(error) => error instanceof ApiError && error.status === 0,
	);
});

test("playback serializes writes and only publishes confirmed responses", async () => {
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const submitted = [];
	const received = [];
	const run = playMeasurements(
		[sample(0), sample(1)],
		new AbortController().signal,
		async (item) => {
			submitted.push(item.timestamp_ms);
			if (item.timestamp_ms === 0) await gate;
			return { ...item, id: item.timestamp_ms + 1 };
		},
		(row) => received.push(row.id),
	);
	assert.deepEqual(submitted, [0]);
	assert.deepEqual(received, []);
	release();
	await run;
	assert.deepEqual(submitted, [0, 1]);
	assert.deepEqual(received, [1, 2]);
});

test("abort clears the scheduled wait and a failed write halts playback", async () => {
	const controller = new AbortController();
	const writes = [];
	const run = playMeasurements(
		[sample(0), sample(10_000)],
		controller.signal,
		async (item) => {
			writes.push(item.timestamp_ms);
			return item;
		},
		() => undefined,
	);
	await Promise.resolve();
	controller.abort();
	await run;
	assert.deepEqual(writes, [0]);
	const saved = [];
	await assert.rejects(
		playMeasurements(
			[sample(0), sample(1)],
			new AbortController().signal,
			async () => {
				throw Error("offline");
			},
			(item) => saved.push(item),
		),
		/offline/,
	);
	assert.deepEqual(saved, []);
});

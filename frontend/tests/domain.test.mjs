import assert from "node:assert/strict";
import { test } from "node:test";
import {
	angle,
	elapsed,
	nameMatches,
	timelinePoints,
	utcDate,
} from "../lib/domain.ts";
import { ApiError, request } from "../lib/api.ts";
import { playMeasurements } from "../lib/playback.ts";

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
	assert.equal(utcDate("2026-12-29T00:15:00+07:00"), "2026-12-28");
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

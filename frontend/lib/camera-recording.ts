import type { Measurement, MeasurementInput } from "./domain";
import { countsTowardsROM } from "./domain.ts";
import type { PoseResult } from "./pose-adapter";

export type FrameListener = {
	/** timestampMs counts from the moment recording started. */
	frame(result: PoseResult, timestampMs: number): void;
	/** The camera or engine stopped. */
	end(): void;
};
/** Starts delivering frames and returns a function that stops them. */
export type FrameSource = (listener: FrameListener) => () => void;

export const SAMPLE_INTERVAL_MS = 200;
export const MAX_QUEUE = 150;
/** The API accepts at most this many samples per request. */
export const MAX_BATCH = 100;

/**
 * Thins frames to one sample per interval. It also keeps every new session minimum or
 * maximum, every new repetition and every change of tracking or compensation, so the
 * server derives the same ROM and count as the screen.
 */
export function createSampler(intervalMs = SAMPLE_INTERVAL_MS) {
	let slot = -1;
	let kept = new Set<MeasurementInput>();
	let low: MeasurementInput | undefined;
	let high: MeasurementInput | undefined;
	let previous: MeasurementInput | undefined;
	let minimum = Number.POSITIVE_INFINITY;
	let maximum = Number.NEGATIVE_INFINITY;

	function close() {
		if (low?.angle_deg != null && low.angle_deg < minimum) {
			minimum = low.angle_deg;
			kept.add(low);
		}
		if (high?.angle_deg != null && high.angle_deg > maximum) {
			maximum = high.angle_deg;
			kept.add(high);
		}
		const samples = [...kept].sort((a, b) => a.timestamp_ms - b.timestamp_ms);
		kept = new Set();
		low = undefined;
		high = undefined;
		return samples;
	}

	return {
		push(sample: MeasurementInput) {
			const next = Math.floor(sample.timestamp_ms / intervalMs);
			const ready = next === slot ? [] : close();
			if (
				next !== slot ||
				sample.repetitions !== previous?.repetitions ||
				sample.measurement_valid !== previous.measurement_valid ||
				sample.compensation !== previous.compensation
			)
				kept.add(sample);
			slot = next;
			previous = sample;
			if (sample.angle_deg !== null && countsTowardsROM(sample)) {
				if (sample.angle_deg < (low?.angle_deg ?? Number.POSITIVE_INFINITY))
					low = sample;
				if (sample.angle_deg > (high?.angle_deg ?? Number.NEGATIVE_INFINITY))
					high = sample;
			}
			return ready;
		},
		flush() {
			if (previous && slot >= 0) kept.add(previous);
			slot = -1;
			return close();
		},
	};
}

/** Maps engine results to API samples and tracks the ROM seen so far. */
export function createMeasurementMapper() {
	let minimum = Number.POSITIVE_INFINITY;
	let maximum = Number.NEGATIVE_INFINITY;
	return (result: PoseResult, timestampMs: number): MeasurementInput => {
		const valid = result.status === "tracking";
		const { posture } = result;
		if (valid && countsTowardsROM(posture)) {
			minimum = Math.min(minimum, result.angleDeg);
			maximum = Math.max(maximum, result.angleDeg);
		}
		return {
			timestamp_ms: Math.max(0, Math.floor(timestampMs)),
			angle_deg: result.angleDeg,
			rom_deg: valid && maximum >= minimum ? maximum - minimum : null,
			repetitions: result.repetitions,
			measurement_valid: valid,
			invalid_reason: valid ? null : result.reason,
			is_synthetic: false,
			confidence: posture.confidence,
			plane_offset_deg: posture.planeOffsetDeg,
			trunk_lean_deg: posture.trunkLeanDeg,
			compensation: posture.compensation,
		};
	};
}

/**
 * Saves samples in order, one request at a time. Each request carries everything queued
 * during the previous one, so a slow connection does not build a backlog. Resolves after every accepted sample is saved,
 * once the signal aborts, the source ends, or the queue is full. The caller may retry
 * the same batch before giving up and reconciling the session with the server.
 */
export function recordMeasurements(
	source: FrameSource,
	signal: AbortSignal,
	save: (samples: MeasurementInput[]) => Promise<Measurement[]>,
	saved: (measurements: Measurement[]) => void,
	maxQueue = MAX_QUEUE,
): Promise<"stopped" | "ended" | "backlog"> {
	const sampler = createSampler();
	const map = createMeasurementMapper();
	const queue: MeasurementInput[] = [];
	let reason: "stopped" | "ended" | "backlog" | undefined;
	let wake = () => {};
	let unsubscribe: (() => void) | undefined;
	let lastTimestamp = -1;

	function detach() {
		unsubscribe?.();
		unsubscribe = undefined;
	}

	function finish(why: NonNullable<typeof reason>) {
		if (reason) return;
		reason = why;
		detach();
		queue.push(...sampler.flush());
		wake();
	}
	const stop = () => finish("stopped");

	async function drain() {
		try {
			for (;;) {
				const batch = queue.splice(0, MAX_BATCH);
				if (batch.length) saved(await save(batch));
				else if (reason) return reason;
				else
					await new Promise<void>((resolve) => {
						wake = resolve;
					});
			}
		} finally {
			reason ??= "ended";
			detach();
			signal.removeEventListener("abort", stop);
		}
	}

	unsubscribe = source({
		frame(result, timestampMs) {
			const timestamp = Math.max(0, Math.floor(timestampMs));
			if (reason || !Number.isFinite(timestamp) || timestamp <= lastTimestamp)
				return;
			lastTimestamp = timestamp;
			queue.push(...sampler.push(map(result, timestampMs)));
			if (queue.length >= maxQueue) finish("backlog");
			else if (queue.length) wake();
		},
		end: () => finish("ended"),
	});
	if (reason) detach();
	if (signal.aborted) stop();
	else signal.addEventListener("abort", stop, { once: true });
	return drain();
}

import type { Measurement, MeasurementInput } from "./domain";

function wait(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal.aborted || ms <= 0) {
			resolve();
			return;
		}
		const end = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", end);
			resolve();
		};
		const timer = setTimeout(end, ms);
		signal.addEventListener("abort", end, { once: true });
	});
}

export async function playMeasurements(
	events: MeasurementInput[],
	signal: AbortSignal,
	save: (event: MeasurementInput) => Promise<Measurement>,
	saved: (measurement: Measurement) => void,
) {
	const start = performance.now();
	for (const event of events) {
		const due = start + event.timestamp_ms;
		while (!signal.aborted && performance.now() < due)
			await wait(due - performance.now(), signal);
		if (signal.aborted) return;
		const persisted = await save(event);
		saved(persisted);
	}
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, type SessionClient } from "@/lib/api";
import { type FrameSource, recordMeasurements } from "@/lib/camera-recording";
import type {
	Measurement,
	SafetyEventInput,
	SafetyKind,
	Session,
} from "@/lib/domain";
import { playMeasurements } from "@/lib/playback";

type Phase =
	| "idle"
	| "starting"
	| "playing"
	| "finishing"
	| "ready"
	| "recover"
	| "verified"
	| "done"
	| "closed"
	| "uncertain";
const recordingNotice = {
	ended: "Camera hoặc bộ nhận diện đã dừng. Các mẫu trước đó đã được lưu.",
	backlog:
		"Máy chủ lưu mẫu chậm hơn tốc độ đo nên phiên đã dừng nhận mẫu mới. Các mẫu đã nhận đều được lưu.",
};
const writing = "physiolens:writing";
// Kept until the server confirms it, so a lost connection cannot drop the alert.
const safetyKey = (id: number) => `physiolens:safety-event:${id}`;
async function sendSafetyEvent(client: SessionClient, id: number) {
	const stored = sessionStorage.getItem(safetyKey(id));
	if (!stored) return;
	await client.reportSafety(id, JSON.parse(stored) as SafetyEventInput);
	sessionStorage.removeItem(safetyKey(id));
}
const pendingPlayback = new Map<number, Promise<void>>();

export type SessionStart = {
	create: () => Promise<Session>;
	/** Camera frames. Without them the exercise below is played as a simulation. */
	frames?: FrameSource;
	mockExercise?: number;
};

/** A home plan passes its own client and a scope that keeps its recovery data apart. */
export function useLiveSession({
	recover,
	client = api,
	scope = "",
}: {
	recover?: number;
	client?: SessionClient;
	scope?: string;
}) {
	const savedId = `physiolens:${scope}active-session`;
	const uncertainStart = `physiolens:${scope}uncertain-start`;
	const cache = useQueryClient();
	const [phase, setPhase] = useState<Phase>("idle");
	const [session, setSession] = useState<Session>();
	const [samples, setSamples] = useState<Measurement[]>([]);
	const [recoveryId, setRecoveryId] = useState<number>();
	const [error, setError] = useState<Error>();
	const [notice, setNotice] = useState<string>();
	const [pending, setPending] = useState(false);
	const [stopped, setStopped] = useState<SafetyKind>();
	const [pain, setPain] = useState<boolean>();
	const painAnswer = useRef(pain);
	painAnswer.current = pain;
	const mounted = useRef(false);
	const locked = useRef(false);
	const stream = useRef<AbortController>(null);

	useEffect(() => {
		mounted.current = true;
		const id = recover ?? Number(sessionStorage.getItem(savedId));
		if (Number.isSafeInteger(id) && id > 0) {
			setRecoveryId(id);
			setPhase("recover");
		} else if (sessionStorage.getItem(uncertainStart)) setPhase("uncertain");
		const beforeUnload = (event: BeforeUnloadEvent) => {
			if (sessionStorage.getItem(writing)) event.preventDefault();
		};
		window.addEventListener("beforeunload", beforeUnload);
		return () => {
			mounted.current = false;
			stream.current?.abort();
			sessionStorage.removeItem(writing);
			window.removeEventListener("beforeunload", beforeUnload);
		};
	}, [recover, savedId, uncertainStart]);

	function refresh(id: number) {
		void cache.invalidateQueries({ queryKey: ["counts"] });
		void cache.invalidateQueries({ queryKey: ["sessions"] });
		void cache.invalidateQueries({ queryKey: ["measurements", id] });
		void cache.invalidateQueries({ queryKey: ["home"] });
	}

	function accept(data: Session) {
		if (
			data.status !== "in_progress" &&
			sessionStorage.getItem(savedId) === String(data.id)
		) {
			sessionStorage.removeItem(savedId);
		}
		refresh(data.id);
		if (mounted.current) {
			setSession(data);
			setPhase(
				data.status === "completed"
					? "done"
					: data.status === "cancelled"
						? "closed"
						: "verified",
			);
		}
	}

	async function start({ create, frames, mockExercise }: SessionStart) {
		if (locked.current || phase !== "idle") return;
		locked.current = true;
		setPhase("starting");
		setError(undefined);
		setNotice(undefined);
		let created: Session | undefined;
		let attempted = false;
		let task: Promise<void> | undefined;
		sessionStorage.setItem(writing, "1");
		try {
			const events =
				mockExercise === undefined ? [] : await api.preview(mockExercise);
			if (!mounted.current) return;
			sessionStorage.setItem(uncertainStart, "1");
			attempted = true;
			created = await create();
			const id = created.id;
			sessionStorage.setItem(savedId, String(id));
			sessionStorage.removeItem(uncertainStart);
			refresh(id);
			if (!mounted.current) return;
			setSession(created);
			setRecoveryId(id);
			setPhase("playing");
			const controller = new AbortController();
			stream.current = controller;
			// The stored limit decides, whatever the page showed.
			const limit = created.safety_limit_deg;
			const guard = (angle: number | null, timestampMs: number) => {
				if (limit !== null && angle !== null && angle > limit)
					emergency(id, "limit_exceeded", angle, timestampMs);
			};
			const save = async <T>(write: () => Promise<T>) => {
				if (mounted.current) setPending(true);
				try {
					return await write();
				} finally {
					if (mounted.current) setPending(false);
				}
			};
			const saved = (added: Measurement[]) => {
				if (mounted.current) setSamples((list) => [...list, ...added]);
				for (const sample of added)
					guard(sample.angle_deg, sample.timestamp_ms);
			};
			task = frames
				? recordMeasurements(
						// Check every frame, not only the saved ones.
						(listener) =>
							frames({
								...listener,
								frame(result, timestampMs) {
									listener.frame(result, timestampMs);
									guard(result.angleDeg, timestampMs);
								},
							}),
						controller.signal,
						(batch) => save(() => client.saveAll(id, batch)),
						saved,
					).then((reason) => {
						if (mounted.current && reason !== "stopped")
							setNotice(recordingNotice[reason]);
					})
				: playMeasurements(
						events,
						controller.signal,
						(sample) => save(() => api.save(id, sample)),
						(sample) => saved([sample]),
					);
			pendingPlayback.set(id, task);
			await task;
			if (mounted.current && !controller.signal.aborted) setPhase("ready");
		} catch (cause) {
			const rejection =
				cause instanceof ApiError && [404, 409, 422].includes(cause.status);
			if (!created && rejection) sessionStorage.removeItem(uncertainStart);
			if (mounted.current) {
				setError(
					cause instanceof Error ? cause : new Error("Không thể ghi phiên."),
				);
				setPhase(
					created ? "recover" : attempted && !rejection ? "uncertain" : "idle",
				);
			}
		} finally {
			if (created) {
				if (pendingPlayback.get(created.id) === task)
					pendingPlayback.delete(created.id);
				refresh(created.id);
			}
			if (!stream.current?.signal.aborted) {
				locked.current = false;
				sessionStorage.removeItem(writing);
			}
		}
	}

	async function verify() {
		if (locked.current || !recoveryId) return;
		locked.current = true;
		setPhase("finishing");
		setError(undefined);
		try {
			await pendingPlayback.get(recoveryId)?.catch(() => undefined);
			const [data, records] = await Promise.all([
				client.session(recoveryId),
				client.measurements(recoveryId),
			]);
			sessionStorage.removeItem(uncertainStart);
			if (mounted.current) setSamples(records);
			accept(data);
		} catch (cause) {
			if (mounted.current) {
				setError(
					cause instanceof Error
						? cause
						: new Error("Không thể đọc phiên đã lưu."),
				);
				setPhase("recover");
			}
		} finally {
			locked.current = false;
		}
	}

	/** Stops sampling at once, alerts the doctor and closes the session. */
	function emergency(
		id: number,
		kind: SafetyKind,
		angle: number | null,
		timestampMs: number | null,
	) {
		if (completing.current) return;
		const event: SafetyEventInput = {
			kind,
			angle_deg: angle,
			timestamp_ms: timestampMs === null ? null : Math.floor(timestampMs),
		};
		sessionStorage.setItem(safetyKey(id), JSON.stringify(event));
		setStopped(kind);
		void finish(id);
	}
	function stopNow(kind: "pain" | "user_stop") {
		if (!session || phase !== "playing") return;
		const last = samples.at(-1);
		emergency(
			session.id,
			kind,
			last?.angle_deg ?? null,
			last?.timestamp_ms ?? null,
		);
	}
	function complete(answer = painAnswer.current) {
		painAnswer.current = answer;
		setPain(answer);
		if (session && ["playing", "ready", "verified"].includes(phase))
			void finish(session.id);
	}

	const completing = useRef(false);
	async function finish(id: number) {
		if (completing.current) return;
		completing.current = true;
		locked.current = true;
		setError(undefined);
		setPhase("finishing");
		sessionStorage.setItem(writing, "1");
		try {
			stream.current?.abort();
			// Alert first: the samples still in the queue must not delay it.
			const [alert, playback] = await Promise.allSettled([
				sendSafetyEvent(client, id),
				pendingPlayback.get(id),
			]);
			for (const outcome of [alert, playback])
				if (outcome.status === "rejected") throw outcome.reason;
			if (!mounted.current) return;
			const result = await client.complete(id, painAnswer.current);
			accept(result);
		} catch (cause) {
			if (mounted.current) {
				setError(
					cause instanceof Error
						? cause
						: new Error("Không thể xác nhận kết quả lưu."),
				);
				setPhase("recover");
			}
		} finally {
			stream.current = null;
			completing.current = false;
			locked.current = false;
			sessionStorage.removeItem(writing);
		}
	}

	function reset() {
		if (locked.current) return;
		sessionStorage.removeItem(uncertainStart);
		if (sessionStorage.getItem(savedId) === String(recoveryId))
			sessionStorage.removeItem(savedId);
		setSamples([]);
		setSession(undefined);
		setRecoveryId(undefined);
		setError(undefined);
		setNotice(undefined);
		setStopped(undefined);
		setPain(undefined);
		setPhase("idle");
	}

	return {
		phase,
		session,
		samples,
		recoveryId,
		error,
		notice,
		pending,
		stopped,
		pain,
		setPain,
		start,
		stopNow,
		complete,
		verify,
		reset,
	};
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Measurement, Session, SessionInput } from "@/lib/domain";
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
const savedId = "physiolens:active-session";
const uncertainStart = "physiolens:uncertain-start";
const writing = "physiolens:writing";
const pendingPlayback = new Map<number, Promise<void>>();

export function useLiveSession(recover?: number) {
	const cache = useQueryClient();
	const [phase, setPhase] = useState<Phase>("idle");
	const [session, setSession] = useState<Session>();
	const [samples, setSamples] = useState<Measurement[]>([]);
	const [recoveryId, setRecoveryId] = useState<number>();
	const [error, setError] = useState<Error>();
	const [pending, setPending] = useState(false);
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
	}, [recover]);

	function refresh(id: number) {
		void cache.invalidateQueries({ queryKey: ["counts"] });
		void cache.invalidateQueries({ queryKey: ["sessions"] });
		void cache.invalidateQueries({ queryKey: ["measurements", id] });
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

	async function start(input: SessionInput & { measurement_source: "mock" }) {
		if (locked.current || phase !== "idle") return;
		locked.current = true;
		setPhase("starting");
		setError(undefined);
		let created: Session | undefined;
		let attempted = false;
		let task: Promise<void> | undefined;
		sessionStorage.setItem(writing, "1");
		try {
			const events = await api.preview(input.exercise_id);
			if (!mounted.current) return;
			sessionStorage.setItem(uncertainStart, "1");
			attempted = true;
			created = await api.start(input);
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
			task = playMeasurements(
				events,
				controller.signal,
				async (sample) => {
					if (mounted.current) setPending(true);
					try {
						return await api.save(id, sample);
					} finally {
						if (mounted.current) setPending(false);
					}
				},
				(sample) => {
					if (mounted.current) setSamples((list) => [...list, sample]);
				},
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
				api.session(recoveryId),
				api.measurements(recoveryId),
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

	const completing = useRef(false);
	async function complete() {
		if (
			completing.current ||
			!session ||
			session.measurement_source !== "mock" ||
			!["playing", "ready", "verified"].includes(phase)
		)
			return;
		completing.current = true;
		locked.current = true;
		setError(undefined);
		setPhase("finishing");
		sessionStorage.setItem(writing, "1");
		const id = session.id;
		try {
			stream.current?.abort();
			await pendingPlayback.get(id);
			if (!mounted.current) return;
			const result = await api.complete(id);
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
		setPhase("idle");
	}

	return {
		phase,
		session,
		samples,
		recoveryId,
		error,
		pending,
		start,
		complete,
		verify,
		reset,
	};
}

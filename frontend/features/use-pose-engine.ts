"use client";

import {
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import type { FrameListener, FrameSource } from "@/lib/camera-recording";
import type { Side } from "@/lib/domain";
import { createMediaPipeAdapter } from "@/lib/mediapipe-adapter";
import type { PoseAdapter, PoseResult } from "@/lib/pose-adapter";

export type EngineStatus = "idle" | "loading" | "ready" | "error";
export type EngineReading = {
	result: PoseResult;
	fps: number;
	processingMs: number;
};
const UI_INTERVAL_MS = 100;

/** Runs the pose engine on a live video. One frame at a time, always the newest one. */
export function usePoseEngine(
	video: RefObject<HTMLVideoElement | null>,
	stream: MediaStream | null,
	exerciseCode: string,
	side: Side,
	draw: (result: PoseResult | null) => void,
) {
	const [status, setStatus] = useState<EngineStatus>("idle");
	const [reading, setReading] = useState<EngineReading>();
	const [attempt, setAttempt] = useState(0);
	const adapter = useRef<PoseAdapter<HTMLVideoElement>>(null);
	const recording = useRef<{ start: number; listener: FrameListener }>(null);
	const context = useRef({ exerciseCode, side });
	context.current = { exerciseCode, side };

	// biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts a failed engine.
	useEffect(() => {
		const element = video.current;
		if (!stream || !element) return;
		const engine = createMediaPipeAdapter();
		adapter.current = engine;
		let active = true;
		let handle = 0;
		let published = 0;
		let frames = 0;
		let spent = 0;
		const frameCallbacks = "requestVideoFrameCallback" in element;

		const fail = () => {
			if (!active) return;
			setStatus("error");
			setReading(undefined);
			draw(null);
			recording.current?.listener.end();
			adapter.current = null;
			void engine.dispose();
		};
		const schedule = () => {
			if (!active) return;
			const run = () => void step().catch(fail);
			handle = frameCallbacks
				? element.requestVideoFrameCallback(run)
				: requestAnimationFrame(run);
		};
		async function step() {
			if (!element || !active) return;
			if (element.readyState >= 2 && element.videoWidth) {
				const received = performance.now();
				const session = recording.current;
				const result = await engine.processFrame(element, received);
				if (!active) return;
				spent += performance.now() - received;
				frames++;
				draw(result);
				// Ignore a frame that was in flight when recording started or stopped.
				if (session && session === recording.current)
					session.listener.frame(result, received - session.start);
				const now = performance.now();
				if (now - published >= UI_INTERVAL_MS) {
					setReading({
						result,
						fps: published ? (frames * 1000) / (now - published) : 0,
						processingMs: spent / frames,
					});
					published = now;
					frames = 0;
					spent = 0;
				}
			}
			schedule();
		}

		setStatus("loading");
		engine.initialize(context.current).then(() => {
			if (!active) return;
			setStatus("ready");
			schedule();
		}, fail);

		return () => {
			active = false;
			if (frameCallbacks) element.cancelVideoFrameCallback(handle);
			else cancelAnimationFrame(handle);
			recording.current?.listener.end();
			recording.current = null;
			adapter.current = null;
			void engine.dispose();
			draw(null);
			setReading(undefined);
			setStatus("idle");
		};
	}, [stream, video, draw, attempt]);

	useEffect(() => {
		// The first initialize call belongs to the effect above.
		void adapter.current?.initialize({ exerciseCode, side }).catch(() => {});
	}, [exerciseCode, side]);

	const record = useCallback<FrameSource>((listener) => {
		if (!adapter.current) {
			listener.end();
			return () => {};
		}
		adapter.current.reset();
		const session = { start: performance.now(), listener };
		recording.current = session;
		return () => {
			if (recording.current === session) recording.current = null;
		};
	}, []);

	return {
		status,
		reading,
		record,
		retry: () => setAttempt((value) => value + 1),
	};
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CameraStatus =
	| "idle"
	| "requesting"
	| "ready"
	| "denied"
	| "unavailable"
	| "interrupted"
	| "unsupported"
	| "stopped";

function mediaDevices() {
	const media = navigator.mediaDevices;
	return window.isSecureContext && typeof media?.getUserMedia === "function"
		? media
		: undefined;
}

function stopTracks(stream: MediaStream) {
	for (const track of stream.getTracks()) track.stop();
}

function failureStatus(error: unknown): CameraStatus {
	const name = error instanceof DOMException ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError") return "denied";
	if (name === "AbortError") return "interrupted";
	return "unavailable";
}

export function useCamera() {
	const [status, setStatus] = useState<CameraStatus>("idle");
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const [deviceId, setDeviceId] = useState("");
	const [stream, setStream] = useState<MediaStream | null>(null);
	const request = useRef(0);
	const enumeration = useRef(0);
	const release = useRef<(() => void) | null>(null);

	const invalidate = useCallback(() => {
		request.current++;
		release.current?.();
		release.current = null;
	}, []);

	const end = useCallback(
		(next: "stopped" | "interrupted") => {
			invalidate();
			setStream(null);
			setStatus(next);
		},
		[invalidate],
	);

	const refreshDevices = useCallback(async (media: MediaDevices) => {
		if (typeof media.enumerateDevices !== "function") return;
		const revision = ++enumeration.current;
		try {
			const listed = await media.enumerateDevices();
			if (enumeration.current === revision) {
				setDevices(
					listed.filter(
						(device) => device.kind === "videoinput" && device.deviceId,
					),
				);
			}
		} catch {
			// Capture can still work with the default camera.
		}
	}, []);

	useEffect(() => {
		const media = mediaDevices();
		if (!media) {
			setStatus("unsupported");
			return;
		}
		const refresh = () => void refreshDevices(media);
		const onPageHide = () => {
			enumeration.current++;
			end("stopped");
		};
		refresh();
		media.addEventListener("devicechange", refresh);
		window.addEventListener("pagehide", onPageHide);
		window.addEventListener("pageshow", refresh);
		return () => {
			media.removeEventListener("devicechange", refresh);
			window.removeEventListener("pagehide", onPageHide);
			window.removeEventListener("pageshow", refresh);
			enumeration.current++;
			invalidate();
		};
	}, [end, invalidate, refreshDevices]);

	async function start(selection = deviceId) {
		const media = mediaDevices();
		if (!media) {
			setStatus("unsupported");
			return;
		}
		invalidate();
		const revision = request.current;
		setStream(null);
		setStatus("requesting");
		try {
			const next = await media.getUserMedia({
				audio: false,
				video: {
					width: { ideal: 1280 },
					height: { ideal: 720 },
					frameRate: { ideal: 30 },
					...(selection ? { deviceId: { exact: selection } } : {}),
				},
			});
			if (revision !== request.current) {
				stopTracks(next);
				return;
			}
			const videoTracks = next.getVideoTracks();
			if (!videoTracks.some((track) => track.readyState === "live")) {
				stopTracks(next);
				setStatus("unavailable");
				return;
			}
			const onEnded = () => {
				if (revision === request.current) end("interrupted");
			};
			for (const track of videoTracks) track.addEventListener("ended", onEnded);
			release.current = () => {
				for (const track of videoTracks)
					track.removeEventListener("ended", onEnded);
				stopTracks(next);
			};
			setStream(next);
			setStatus("ready");
			void refreshDevices(media);
		} catch (error) {
			if (revision === request.current) {
				setStatus(failureStatus(error));
				void refreshDevices(media);
			}
		}
	}

	function select(selection: string) {
		setDeviceId(selection);
		if (status === "requesting" || status === "ready") void start(selection);
	}

	return { status, devices, deviceId, stream, start, select, end };
}

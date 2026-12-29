"use client";

import { useEffect, useRef, useState } from "react";

export function useMonitorView() {
	const monitor = useRef<HTMLDivElement>(null);
	const toggle = useRef<HTMLButtonElement>(null);
	const pending = useRef(false);
	const [mode, setMode] = useState<"normal" | "fullscreen" | "expanded">(
		"normal",
	);

	useEffect(() => {
		function changed() {
			if (document.fullscreenElement === monitor.current && monitor.current) {
				setMode("fullscreen");
			} else if (mode === "fullscreen") {
				setMode("normal");
				toggle.current?.focus({ preventScroll: true });
			}
		}
		function onEscape(event: KeyboardEvent) {
			if (
				event.key === "Escape" &&
				mode === "expanded" &&
				!event.defaultPrevented
			) {
				event.preventDefault();
				setMode("normal");
				toggle.current?.focus({ preventScroll: true });
			}
		}
		document.addEventListener("fullscreenchange", changed);
		document.addEventListener("keydown", onEscape);
		return () => {
			document.removeEventListener("fullscreenchange", changed);
			document.removeEventListener("keydown", onEscape);
		};
	}, [mode]);

	async function changeMode() {
		const element = monitor.current;
		if (!element || pending.current) return;
		if (mode === "expanded") {
			setMode("normal");
			return;
		}
		pending.current = true;
		try {
			if (document.fullscreenElement === element) {
				await document.exitFullscreen();
				setMode("normal");
			} else if (document.fullscreenEnabled && element.requestFullscreen) {
				try {
					await element.requestFullscreen();
					setMode("fullscreen");
				} catch {
					setMode("expanded");
				}
			} else {
				setMode("expanded");
			}
		} finally {
			pending.current = false;
		}
	}

	return { monitor, toggle, mode, changeMode };
}

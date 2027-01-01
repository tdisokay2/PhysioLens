import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import type { BodyPoint, WorldPoint } from "./posture";

// Both paths are filled by scripts/prepare-pose.mjs.
const WASM = "/mediapipe/wasm";
const MODEL = "/mediapipe/pose_landmarker_full.task";

export type WorkerRequest =
	{ type: "load" } | { type: "frame"; image: ImageBitmap; timestampMs: number };
export type WorkerPose = { body: BodyPoint[]; world: WorldPoint[] };
/** pose is null when no person is found. The reply to "load" is also null. */
export type WorkerReply =
	{ ok: true; pose: WorkerPose | null } | { ok: false; message: string };

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
	postMessage(reply: WorkerReply): void;
	location: Location;
};
let landmarker: PoseLandmarker | undefined;

/** Without a real GPU the browser emulates WebGL, which is far slower than the CPU delegate. */
function hasHardwareGpu() {
	const gl =
		typeof OffscreenCanvas === "undefined"
			? null
			: new OffscreenCanvas(1, 1).getContext("webgl2");
	if (!gl) return false;
	const info = gl.getExtension("WEBGL_debug_renderer_info");
	const name = String(
		gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
	);
	gl.getExtension("WEBGL_lose_context")?.loseContext();
	return !/swiftshader|llvmpipe|software|basic render/i.test(name);
}

async function load() {
	const { FilesetResolver, PoseLandmarker } = await import(
		"@mediapipe/tasks-vision"
	);
	// Absolute URLs: the bundler may start this worker from a blob.
	const url = (path: string) => new URL(path, scope.location.origin).href;
	const files = await FilesetResolver.forVisionTasks(url(WASM));
	const create = (delegate: "GPU" | "CPU") =>
		PoseLandmarker.createFromOptions(files, {
			baseOptions: { modelAssetPath: url(MODEL), delegate },
			runningMode: "VIDEO",
			numPoses: 1,
		});
	landmarker = hasHardwareGpu()
		? await create("GPU").catch(() => create("CPU"))
		: await create("CPU");
}

function detect(image: ImageBitmap, timestampMs: number) {
	try {
		if (!landmarker) throw new Error("Pose engine is not initialized");
		const found = landmarker.detectForVideo(image, timestampMs);
		const body = found.landmarks[0];
		return body ? { body, world: found.worldLandmarks[0] ?? [] } : null;
	} finally {
		image.close();
	}
}

scope.onmessage = async ({ data }) => {
	try {
		if (data.type === "load") {
			await load();
			scope.postMessage({ ok: true, pose: null });
		} else {
			scope.postMessage({
				ok: true,
				pose: detect(data.image, data.timestampMs),
			});
		}
	} catch (cause) {
		scope.postMessage({ ok: false, message: String(cause) });
	}
};

import { createJointTracker } from "./joint-tracker";
import type { PoseAdapter, PoseContext } from "./pose-adapter";
import type { WorkerPose, WorkerReply, WorkerRequest } from "./pose-worker";
import { readPose } from "./posture";

/** One request at a time. Inference blocks its thread, so it must not share the UI thread. */
function createPoseWorker() {
	const worker = new Worker(new URL("./pose-worker.ts", import.meta.url));
	let failure: Error | undefined;
	let waiting:
		| {
				resolve: (pose: WorkerPose | null) => void;
				reject: (cause: Error) => void;
		  }
		| undefined;
	const fail = (cause: Error) => {
		failure = cause;
		waiting?.reject(cause);
		waiting = undefined;
	};
	worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
		const current = waiting;
		waiting = undefined;
		if (data.ok) current?.resolve(data.pose);
		else current?.reject(new Error(data.message));
	};
	worker.onerror = (event) =>
		fail(new Error(event.message || "Pose worker failed"));
	return {
		send(request: WorkerRequest, transfer: Transferable[] = []) {
			return new Promise<WorkerPose | null>((resolve, reject) => {
				if (failure || waiting) {
					reject(failure ?? new Error("Pose worker is busy"));
					return;
				}
				waiting = { resolve, reject };
				try {
					worker.postMessage(request, transfer);
				} catch (cause) {
					waiting = undefined;
					reject(cause);
				}
			});
		},
		close() {
			worker.terminate();
			fail(new Error("Pose engine is closed"));
		},
	};
}

export function createMediaPipeAdapter(): PoseAdapter<HTMLVideoElement> {
	let context: PoseContext = { exerciseCode: "elbow_flexion", side: "right" };
	let tracker = createJointTracker(context.exerciseCode);
	let worker: ReturnType<typeof createPoseWorker> | undefined;
	let loading: Promise<unknown> | undefined;
	let disposed = false;
	const reset = () => {
		tracker = createJointTracker(context.exerciseCode);
	};

	return {
		async initialize(next) {
			if (disposed) throw new Error("Pose engine is closed");
			context = next;
			reset();
			worker ??= createPoseWorker();
			loading ??= worker.send({ type: "load" });
			await loading;
		},
		reset,
		async processFrame(video, timestampMs) {
			const activeWorker = worker;
			if (!activeWorker) throw new Error("Pose engine is not initialized");
			// A reset during inference must not leak this frame into the new tracker.
			const current = tracker;
			const { exerciseCode, side } = context;
			const image = await createImageBitmap(video);
			const { width, height } = image;
			const pose = await activeWorker
				.send({ type: "frame", image, timestampMs }, [image])
				.finally(() => image.close());
			if (!pose) return current.update([], timestampMs, width, height);
			const { landmarks, posture } = readPose(
				pose.body,
				pose.world,
				exerciseCode,
				side,
				width,
				height,
			);
			return current.update(landmarks, timestampMs, width, height, posture);
		},
		async dispose() {
			disposed = true;
			worker?.close();
			worker = undefined;
		},
	};
}

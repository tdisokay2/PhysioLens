// Puts the MediaPipe runtime and model under public/mediapipe so the browser loads them
// from this origin. Runs before dev and build; valid files are kept.
import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const url =
	"https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
// Same pin as scripts/download_models.sh.
const sha256 =
	"5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1";
const target = path("../public/mediapipe/pose_landmarker_full.task");
const local = path("../../weights/mediapipe/pose_landmarker_full.task");
const valid = (data) =>
	createHash("sha256").update(data).digest("hex") === sha256;

mkdirSync(path("../public/mediapipe"), { recursive: true });
cpSync(
	path("../node_modules/@mediapipe/tasks-vision/wasm"),
	path("../public/mediapipe/wasm"),
	{ recursive: true, filter: (file) => !file.includes("mask_tracker") },
);

if (!existsSync(target) || !valid(readFileSync(target))) {
	let data = existsSync(local) ? readFileSync(local) : undefined;
	if (!data || !valid(data)) {
		console.log("Downloading the MediaPipe pose model (9 MB)…");
		const response = await fetch(url);
		if (!response.ok)
			throw new Error(`Model download failed: ${response.status}`);
		data = Buffer.from(await response.arrayBuffer());
		if (!valid(data)) throw new Error("Model checksum mismatch");
	}
	writeFileSync(`${target}.part`, data);
	renameSync(`${target}.part`, target);
}
console.log("Pose engine files are ready.");

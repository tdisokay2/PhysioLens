import type { Side } from "./domain";

export type PoseContext = {
	exerciseCode: string;
	side: Side;
};

/** x and y are normalised to [0, 1] of the unmirrored video frame. */
export type PoseLandmark = {
	name: "hip" | "shoulder" | "elbow" | "wrist";
	x: number;
	y: number;
	confidence: number | null;
};

export type LostReason =
	| "missing_landmark"
	| "low_confidence"
	| "camera_plane"
	| "degenerate_geometry";

export type Compensation =
	"none" | "trunk_lean" | "shoulder_hike" | "back_arch";
/** null means that the value was not checked, which differs from "none". */
export type Posture = {
	/** The lowest confidence among the points that the measurement needs. */
	confidence: number | null;
	planeOffsetDeg: number | null;
	trunkLeanDeg: number | null;
	compensation: Compensation | null;
};

type Tracking =
	| { status: "tracking"; angleDeg: number }
	| { status: "lost"; angleDeg: null; reason: LostReason };

export type PoseResult = Tracking & {
	landmarks: readonly PoseLandmark[];
	repetitions: number;
	posture: Posture;
};

export interface PoseAdapter<Frame> {
	/** Loads the engine once. Later calls only switch exercise and side. */
	initialize(context: PoseContext): Promise<void>;
	/** Clears the filter, the repetition counter and any cycle in progress. */
	reset(): void;
	/** timestampMs must increase between calls. */
	processFrame(frame: Frame, timestampMs: number): Promise<PoseResult>;
	dispose(): Promise<void>;
}

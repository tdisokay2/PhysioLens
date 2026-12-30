import type { Side } from "./domain";

// Provisional UI boundary. The Phase 5B adapter maps its runtime into this shape.
export type PoseContext = {
	exerciseCode: string;
	side: Side;
};

export type PoseLandmark = {
	name: string;
	x: number;
	y: number;
	confidence: number | null;
};

type Tracking =
	| { status: "tracking"; angleDeg: number }
	| { status: "lost"; angleDeg: null; reason: string };

export type PoseResult = Tracking & {
	landmarks: readonly PoseLandmark[];
	repetitions: number | null;
};

export interface PoseAdapter<Frame> {
	initialize(context: PoseContext): Promise<void>;
	processFrame(frame: Frame, timestampMs: number): Promise<PoseResult>;
	dispose(): Promise<void>;
}

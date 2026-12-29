"use client";

import {
	animate,
	motion,
	useMotionValue,
	useReducedMotion,
	useTransform,
} from "motion/react";
import { useEffect } from "react";
import { angle } from "@/lib/domain";
import {
	direction,
	jointArc,
	jointSweep,
	type Point,
	radialPoint,
} from "@/lib/joint-geometry";

export type JointPose = { shoulder: Point; elbow: Point; wrist: Point } | null;
const mockElbow = { x: 189, y: 177 };
const mockShoulder = { x: 67, y: 220 };
const mockDirection = direction(mockElbow, mockShoulder);

export function JointDisplay({
	degrees,
	valid,
	pose,
}: {
	degrees: number | null;
	valid: boolean;
	pose?: JointPose;
}) {
	const reduced = useReducedMotion();
	const elbow = pose?.elbow ?? mockElbow;
	const shoulder = pose?.shoulder ?? mockShoulder;
	const target = ((degrees ?? 0) * Math.PI) / 180;
	const sweep = useMotionValue(target);
	const path = useTransform(sweep, (value) =>
		jointArc(mockElbow, mockDirection, value),
	);
	const wrist = useTransform(sweep, (value) =>
		radialPoint(mockElbow, 112, mockDirection + value),
	);
	const wristX = useTransform(wrist, (point) => point.x);
	const wristY = useTransform(wrist, (point) => point.y);
	useEffect(() => {
		if (reduced || !valid || pose || degrees === null) {
			sweep.jump(target);
			return;
		}
		const animation = animate(sweep, target, {
			duration: 0.11,
			ease: "easeOut",
		});
		return () => animation.stop();
	}, [degrees, pose, reduced, sweep, target, valid]);
	const poseArc = pose
		? jointArc(
				elbow,
				direction(elbow, shoulder),
				jointSweep(shoulder, elbow, pose.wrist),
			)
		: null;
	const showForearm = (pose !== null && pose !== undefined) || degrees !== null;
	const stale = showForearm && !valid;
	return (
		<svg
			className="joint-svg"
			viewBox="0 0 380 264"
			role="img"
			aria-label={`Minh họa vị trí vai, khuỷu và cổ tay${stale ? ", tư thế hợp lệ gần nhất" : ""}${degrees === null ? "" : `, góc ${angle(degrees)}`}`}
		>
			<title>Minh họa chuyển động khuỷu tay</title>
			<circle
				cx={elbow.x}
				cy={elbow.y}
				r="91"
				fill="none"
				stroke="#42736a"
				strokeDasharray="2 6"
			/>
			<circle cx={elbow.x} cy={elbow.y} r="66" fill="none" stroke="#345e56" />
			<line
				data-testid="upper-arm"
				x1={shoulder.x}
				y1={shoulder.y}
				x2={elbow.x}
				y2={elbow.y}
				stroke="#83a99f"
				strokeWidth="9"
				strokeLinecap="round"
			/>
			<circle
				cx={shoulder.x}
				cy={shoulder.y}
				r="8"
				fill="#cce4d7"
				stroke="#123933"
				strokeWidth="3"
			/>
			{showForearm && (
				<g data-stale={stale} opacity={stale ? 0.58 : 1}>
					<motion.path
						data-testid="joint-arc"
						d={poseArc ?? path}
						fill="none"
						stroke={stale ? "#fbca89" : "#c9f862"}
						strokeWidth="2"
						strokeLinecap="round"
					/>
					<motion.line
						data-testid="forearm"
						x1={elbow.x}
						y1={elbow.y}
						x2={pose?.wrist.x ?? wristX}
						y2={pose?.wrist.y ?? wristY}
						stroke="#c9f862"
						strokeWidth="9"
						strokeLinecap="round"
					/>
					<motion.circle
						cx={pose?.wrist.x ?? wristX}
						cy={pose?.wrist.y ?? wristY}
						r="8"
						fill="#c9f862"
						stroke="#123933"
						strokeWidth="3"
					/>
					{pose ? (
						<text
							className="joint-caption"
							x={pose.wrist.x - 22}
							y={pose.wrist.y - 15}
						>
							CỔ TAY
						</text>
					) : (
						<motion.g style={{ x: wristX, y: wristY }}>
							<text className="joint-caption" x="-22" y="-15">
								CỔ TAY
							</text>
						</motion.g>
					)}
				</g>
			)}
			<circle
				cx={elbow.x}
				cy={elbow.y}
				r="12"
				fill="#153e35"
				stroke={valid ? "#c9f862" : "#8aa89e"}
				strokeWidth="2"
			/>
			<circle
				cx={elbow.x}
				cy={elbow.y}
				r="4"
				fill={valid ? "#c9f862" : "#8aa89e"}
			/>
			<text className="joint-caption" x={shoulder.x - 11} y={shoulder.y + 27}>
				VAI
			</text>
			<text className="joint-caption" x={elbow.x - 24} y={elbow.y + 38}>
				KHUỶU
			</text>
		</svg>
	);
}

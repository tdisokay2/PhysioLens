"use client";

import { motion, useReducedMotion } from "motion/react";
import { angle } from "@/lib/domain";

export type Point = { x: number; y: number };
export type JointPose = { shoulder: Point; elbow: Point; wrist: Point } | null;
const mockElbow = { x: 189, y: 177 };
const mockShoulder = { x: 67, y: 220 };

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
	const direction =
		Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x) +
		((degrees ?? 0) * Math.PI) / 180;
	const wrist =
		pose?.wrist ??
		(degrees === null
			? null
			: {
					x: elbow.x + 112 * Math.cos(direction),
					y: elbow.y + 112 * Math.sin(direction),
				});
	const transition = {
		duration: reduced || !valid ? 0 : 0.16,
		ease: "easeOut" as const,
	};
	return (
		<svg
			className="joint-svg"
			viewBox="0 0 380 264"
			role="img"
			aria-label={`Minh họa vị trí vai, khuỷu và cổ tay${degrees === null ? "" : `, góc ${angle(degrees)}`}`}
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
			<path
				d={`M ${elbow.x - 61} ${elbow.y} A 61 61 0 0 1 ${elbow.x + 61} ${elbow.y}`}
				fill="none"
				stroke={valid ? "#bdec62" : "#52756b"}
				strokeWidth="1.5"
				strokeDasharray="3 5"
			/>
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
			{wrist && (
				<g opacity={valid ? 1 : 0.43}>
					<motion.line
						data-testid="forearm"
						initial={false}
						x1={elbow.x}
						y1={elbow.y}
						animate={{ x2: wrist.x, y2: wrist.y }}
						transition={transition}
						stroke="#c9f862"
						strokeWidth="9"
						strokeLinecap="round"
					/>
					<motion.circle
						initial={false}
						animate={{ cx: wrist.x, cy: wrist.y }}
						transition={transition}
						r="8"
						fill="#c9f862"
						stroke="#123933"
						strokeWidth="3"
					/>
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

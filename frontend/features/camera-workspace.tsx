"use client";

import { Check, CircleAlert, Square, Video } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { AngleChart } from "@/components/charts";
import { Filter } from "@/components/shared";
import { Button } from "@/components/ui/button";
import type { FrameSource } from "@/lib/camera-recording";
import {
	angle,
	type MeasurementInput,
	number,
	observedROM,
	type Session,
	type Side,
	sideLabel,
} from "@/lib/domain";
import type { Compensation, LostReason, PoseResult } from "@/lib/pose-adapter";
import { type CameraStatus, useCamera } from "./use-camera";
import { type EngineStatus, usePoseEngine } from "./use-pose-engine";

const messages: Record<CameraStatus, { label: string; hint: string }> = {
	idle: {
		label: "Camera chưa bật",
		hint: "Chọn camera rồi bấm Bật camera để xem hình trực tiếp.",
	},
	requesting: {
		label: "Đang kết nối camera",
		hint: "Cho phép sử dụng camera nếu trình duyệt hỏi quyền truy cập.",
	},
	ready: {
		label: "Camera đang hoạt động",
		hint: "Đặt cánh tay trong khung để kiểm tra góc nhìn.",
	},
	denied: {
		label: "Quyền camera bị từ chối",
		hint: "Cho phép camera trong cài đặt của trang, sau đó thử lại.",
	},
	unavailable: {
		label: "Camera không khả dụng",
		hint: "Kiểm tra kết nối, đóng ứng dụng khác đang dùng camera hoặc chọn thiết bị khác rồi thử lại.",
	},
	interrupted: {
		label: "Luồng camera bị gián đoạn",
		hint: "Kiểm tra kết nối camera rồi thử lại.",
	},
	unsupported: {
		label: "Camera không được hỗ trợ",
		hint: "Mở trang bằng HTTPS hoặc localhost trên trình duyệt hỗ trợ camera.",
	},
	stopped: {
		label: "Camera đã tắt",
		hint: "Bấm Bật camera để tiếp tục xem hình trực tiếp.",
	},
};

const engineMessages: Record<EngineStatus, { label: string; hint: string }> = {
	idle: {
		label: "Bộ nhận diện chưa chạy",
		hint: "Bật camera để tải bộ nhận diện tư thế.",
	},
	loading: {
		label: "Đang tải bộ nhận diện",
		hint: "Lần đầu có thể mất vài giây.",
	},
	ready: {
		label: "Bộ nhận diện sẵn sàng",
		hint: "Video được xử lý tại trình duyệt, không gửi đi và không lưu lại.",
	},
	error: {
		label: "Bộ nhận diện gặp lỗi",
		hint: "Không tải hoặc không chạy được mô hình. Hãy thử lại.",
	},
};

const lostMessages: Record<LostReason, string> = {
	missing_landmark: "Không thấy người trong khung",
	low_confidence: "Tay bị che hoặc nằm ngoài khung",
	camera_plane: "Tay lệch khỏi mặt phẳng camera. Xoay người theo hướng dẫn.",
	degenerate_geometry: "Tay ở quá xa hoặc hướng thẳng vào camera",
};

// Fixed wording. The clinic should approve these lines before patients use them.
const compensationHints: Record<Exclude<Compensation, "none">, string> = {
	trunk_lean: "Đang nghiêng thân. Giữ thân thẳng, góc này không được tính.",
	shoulder_hike: "Đang nhún vai. Thả lỏng vai, góc này không được tính.",
	back_arch: "Đang ưỡn lưng. Giữ lưng thẳng, góc này không được tính.",
};
const viewHints: Record<string, string> = {
	shoulder_flexion:
		"Đứng nghiêng, vai cần đo hướng về camera. Lấy trọn từ đầu đến hông.",
	shoulder_abduction:
		"Đứng đối diện camera. Lấy trọn hai vai, hai hông và cánh tay khi giơ cao.",
};
const ELBOW_HINT =
	"Đứng nghiêng, khuỷu cần đo hướng về camera. Giữ vai, khuỷu và cổ tay trong khung.";

const CHART_SAMPLES = 300;

function drawArm(canvas: HTMLCanvasElement, result: PoseResult | null) {
	const pen = canvas.getContext("2d");
	if (!pen) return;
	pen.clearRect(0, 0, canvas.width, canvas.height);
	if (!result?.landmarks.length) return;
	const points = result.landmarks.map((point) => ({
		x: point.x * canvas.width,
		y: point.y * canvas.height,
	}));
	const unit = canvas.height / 100;
	pen.strokeStyle = result.status === "tracking" ? "#c9f862" : "#fbca89";
	pen.fillStyle = pen.strokeStyle;
	pen.lineWidth = unit;
	pen.lineCap = "round";
	pen.beginPath();
	for (const { x, y } of points) pen.lineTo(x, y);
	pen.stroke();
	for (const { x, y } of points) {
		pen.beginPath();
		pen.arc(x, y, unit * 1.4, 0, Math.PI * 2);
		pen.fill();
	}
}

// Below this rate a quick repetition can fall between two frames.
const MIN_FPS = 5;

export function CameraWorkspace({
	screenToggle,
	exerciseCode,
	side,
	samples,
	session,
	recording,
	locked,
	onFrames,
	children,
}: {
	screenToggle: ReactNode;
	exerciseCode: string;
	side: Side;
	samples: MeasurementInput[];
	session?: Pick<Session, "id">;
	recording: boolean;
	locked: boolean;
	onFrames: (frames?: { record: FrameSource }) => void;
	children: ReactNode;
}) {
	const { status, devices, deviceId, stream, start, select, end } = useCamera();
	const video = useRef<HTMLVideoElement>(null);
	const overlay = useRef<HTMLCanvasElement>(null);
	const reduced = useReducedMotion();
	const message = messages[status];
	const active = status === "ready" || status === "requesting";
	const failed =
		status === "denied" || status === "unavailable" || status === "interrupted";

	useEffect(() => {
		const element = video.current;
		if (!element) return;
		element.srcObject = stream;
		return () => {
			element.srcObject = null;
		};
	}, [stream]);

	const draw = useCallback((result: PoseResult | null) => {
		const canvas = overlay.current;
		const source = video.current;
		if (!canvas) return;
		// Matching the video size lets object-fit align both layers, letterbox included.
		if (
			source?.videoWidth &&
			(canvas.width !== source.videoWidth ||
				canvas.height !== source.videoHeight)
		) {
			canvas.width = source.videoWidth;
			canvas.height = source.videoHeight;
		}
		drawArm(canvas, result);
	}, []);
	const engine = usePoseEngine(video, stream, exerciseCode, side, draw);
	const { record } = engine;
	const engineReady = engine.status === "ready";
	useEffect(() => {
		onFrames(engineReady ? { record } : undefined);
		return () => onFrames(undefined);
	}, [engineReady, record, onFrames]);

	const result = engine.reading?.result;
	const saved = samples.at(-1);
	const lastValid = samples.findLast((sample) => sample.measurement_valid);
	// While measuring or previewing, show the live frame. Otherwise show what was saved.
	const live = recording || !session;
	const shownAngle = live
		? (result?.angleDeg ?? null)
		: (saved?.angle_deg ?? null);
	const confidence = result?.posture.confidence ?? null;
	const compensation =
		result?.posture.compensation && result.posture.compensation !== "none"
			? result.posture.compensation
			: undefined;
	const warned = result?.status === "lost" || compensation !== undefined;
	const engineMessage = engineMessages[engine.status];

	return (
		<div className="monitor-layout camera-layout">
			<section className="instrument" aria-label="Màn hình camera trực tiếp">
				<div className="instrument-head">
					<div>
						<span className="instrument-dot">
							<Video size={17} />
						</span>
						<h2>Camera trực tiếp</h2>
					</div>
					<div className="instrument-actions">{screenToggle}</div>
				</div>
				<div className="camera-stage">
					<video
						ref={video}
						autoPlay
						muted
						playsInline
						aria-label="Hình ảnh trực tiếp"
					/>
					<div className="camera-overlay" aria-hidden="true">
						{!result?.landmarks.length && <div className="camera-guide" />}
						<canvas ref={overlay} className="camera-landmarks" />
					</div>
					{status !== "ready" && (
						<motion.div
							key={status}
							className="camera-placeholder"
							aria-hidden="true"
							initial={reduced ? false : { opacity: 0 }}
							animate={{ opacity: 1 }}
							transition={{ duration: 0.16 }}
						>
							<Video size={24} aria-hidden="true" />
							<span>{message.label}</span>
						</motion.div>
					)}
				</div>
				<section
					className="instrument-readouts camera-readouts"
					aria-label="Chỉ số đo camera"
				>
					<div className="angle-readout">
						<span>
							Góc {exerciseCode.startsWith("shoulder_") ? "vai" : "khuỷu tay"}
						</span>
						<strong data-testid="camera-angle">{angle(shownAngle)}</strong>
					</div>
					{[
						["ROM đã lưu", angle(observedROM(samples))],
						["Số lần lặp", number(lastValid?.repetitions ?? null)],
						[
							"Độ tin cậy",
							confidence === null ? "—" : `${number(confidence * 100)}%`,
						],
					].map(([label, value]) => (
						<div className="camera-metric" key={label}>
							<span>{label}</span>
							<b>{value}</b>
						</div>
					))}
				</section>
				{result && (
					<div
						className="tracking camera-tracking"
						data-lost={warned}
						role="status"
					>
						{warned ? <CircleAlert size={16} /> : <Check size={16} />}
						<span>
							{result.status === "lost"
								? lostMessages[result.reason]
								: compensation
									? compensationHints[compensation]
									: `Đang theo dõi tay ${sideLabel[side].toLowerCase()}`}
						</span>
					</div>
				)}
				{session && (
					<div className="instrument-timeline">
						<div className="instrument-timeline-head">
							<h3>Dòng thời gian góc (°)</h3>
							<span data-testid="camera-saved-count">
								{samples.length} mẫu đã lưu
							</span>
						</div>
						<AngleChart samples={samples.slice(-CHART_SAMPLES)} live />
					</div>
				)}
			</section>
			<section className="panel live-controls">
				<div className="panel-head">
					<div>
						<h2>{session ? "Điều khiển phiên" : "Thiết lập camera"}</h2>
						<p>
							{session
								? `Phiên #${session.id}`
								: "Hình ảnh chỉ xử lý tại thiết bị này."}
						</p>
					</div>
				</div>
				<div className="live-controls-body">
					<Filter
						name="Thiết bị camera"
						value={deviceId}
						disabled={status === "unsupported" || locked}
						onChange={(event) => select(event.target.value)}
					>
						<option value="">Camera mặc định</option>
						{deviceId &&
							!devices.some((device) => device.deviceId === deviceId) && (
								<option value={deviceId}>
									Camera đã chọn (không tìm thấy)
								</option>
							)}
						{devices.map((device, index) => (
							<option key={device.deviceId} value={device.deviceId}>
								{device.label || `Camera ${index + 1}`}
							</option>
						))}
					</Filter>
					<div className="camera-status" data-status={status} role="status">
						<strong>{message.label}</strong>
						<p>
							{status === "ready"
								? (viewHints[exerciseCode] ?? ELBOW_HINT)
								: message.hint}
						</p>
					</div>
					{active ? (
						<Button
							variant="outline"
							disabled={recording}
							onClick={() => end("stopped")}
						>
							<Square size={15} /> Tắt camera
						</Button>
					) : (
						<Button
							disabled={status === "unsupported"}
							onClick={() => void start()}
						>
							<Video size={16} /> {failed ? "Thử lại camera" : "Bật camera"}
						</Button>
					)}
					<div className="camera-ai">
						<CircleAlert size={17} aria-hidden="true" />
						<div>
							<strong>{engineMessage.label}</strong>
							<p>{engineMessage.hint}</p>
							{engine.reading && (
								<p data-testid="engine-speed">
									{number(engine.reading.fps)} khung/giây ·{" "}
									{number(engine.reading.processingMs)} ms/khung
								</p>
							)}
							{engine.reading &&
								engine.reading.fps > 0 &&
								engine.reading.fps < MIN_FPS && (
									<p>Máy xử lý chậm, số lần lặp có thể bị đếm thiếu.</p>
								)}
							{engine.status === "error" && (
								<Button variant="outline" onClick={engine.retry}>
									Tải lại bộ nhận diện
								</Button>
							)}
						</div>
					</div>
					{children}
				</div>
			</section>
		</div>
	);
}

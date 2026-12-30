"use client";

import { CircleAlert, Square, Video } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import { Filter } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { type CameraStatus, useCamera } from "./use-camera";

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

export function CameraWorkspace({ screenToggle }: { screenToggle: ReactNode }) {
	const { status, devices, deviceId, stream, start, select, end } = useCamera();
	const video = useRef<HTMLVideoElement>(null);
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
						<div className="camera-guide" />
						<div className="camera-landmarks" />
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
						<span>Góc khuỷu tay</span>
						<strong>—</strong>
					</div>
					{["ROM quan sát", "Số lần lặp", "Độ tin cậy"].map((label) => (
						<div className="camera-metric" key={label}>
							<span>{label}</span>
							<b>—</b>
						</div>
					))}
				</section>
			</section>
			<section className="panel live-controls">
				<div className="panel-head">
					<div>
						<h2>Thiết lập camera</h2>
						<p>Xem trước hình ảnh tại thiết bị này.</p>
					</div>
				</div>
				<div className="live-controls-body">
					<Filter
						name="Thiết bị camera"
						value={deviceId}
						disabled={status === "unsupported"}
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
						<p>{message.hint}</p>
					</div>
					{active ? (
						<Button variant="outline" onClick={() => end("stopped")}>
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
							<strong>Chưa kết nối AI Engine</strong>
							<p>Tính năng đo và lưu phiên camera sẽ có sau khi tích hợp AI.</p>
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}

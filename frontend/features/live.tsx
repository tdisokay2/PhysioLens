"use client";

import { useQuery } from "@tanstack/react-query";
import {
	Activity,
	ArrowUpRight,
	Check,
	CircleAlert,
	FlaskConical,
	Maximize,
	Minimize,
	OctagonAlert,
	Play,
	Square,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AngleChart } from "@/components/charts";
import { JointDisplay } from "@/components/joint-display";
import {
	ErrorPanel,
	Filter,
	Heading,
	Loading,
	Page,
	SourceBadge,
	StatusBadge,
	SummaryMetrics,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { FrameSource } from "@/lib/camera-recording";
import {
	angle,
	elapsed,
	exerciseLabel,
	measurementDuration,
	observedROM,
	type MeasureType,
	measureTypeLabel,
	safetyStopLabel,
	type Session,
	type Side,
	sessionDuration,
	sideLabel,
} from "@/lib/domain";
import { exercisesQuery, patientsQuery } from "@/lib/queries";
import { Assessment } from "./assessment";
import { CameraWorkspace } from "./camera-workspace";
import { useLiveSession } from "./use-live-session";
import { useMonitorView } from "./use-monitor-view";

function SessionClock({
	session,
	measurementMs,
}: {
	session?: Session;
	measurementMs: number | null;
}) {
	const [clock, setClock] = useState<number | null>(null);
	const start = session?.started_at;
	const running = session?.status === "in_progress";
	useEffect(() => {
		if (!running || !start) return;
		const tick = () => setClock(Math.max(0, Date.now() - Date.parse(start)));
		tick();
		const timer = setInterval(tick, 200);
		return () => clearInterval(timer);
	}, [running, start]);
	const runningMs =
		clock === null ? measurementMs : Math.max(clock, measurementMs ?? 0);
	return (
		<b data-testid="live-session-duration">
			{elapsed(
				session ? (running ? runningMs : sessionDuration(session)) : null,
				true,
			)}
		</b>
	);
}

export function Live({
	patientId,
	recover,
}: {
	patientId?: number;
	recover?: number;
}) {
	const patients = useQuery(patientsQuery());
	const exercises = useQuery(exercisesQuery());
	const live = useLiveSession({ recover, client: api });
	const { monitor, toggle, mode, changeMode } = useMonitorView();
	const [source, setSource] = useState<"mock" | "camera">("mock");
	const [frames, setFrames] = useState<{ record: FrameSource }>();
	const [patient, setPatient] = useState(patientId ? String(patientId) : "");
	const [exercise, setExercise] = useState("");
	const [side, setSide] = useState<Side>();
	const [measureType, setMeasureType] = useState<MeasureType>("active");
	const [limit, setLimit] = useState("");
	const reduced = useReducedMotion();
	const chosenPatient = patients.data?.find(
		(item) => item.id === Number(patient),
	);
	const chosenSide = side ?? chosenPatient?.affected_side ?? "right";
	const latest = live.samples.at(-1);
	const valid = live.samples.filter((item) => item.measurement_valid);
	const lastValid = valid.at(-1);
	const invalid = live.samples.length - valid.length;
	const lost = latest !== undefined && !latest.measurement_valid;
	const session = live.session;
	const setupError = patients.error ?? exercises.error;
	const advanced = live.phase !== "idle" && live.phase !== "starting";
	const busy = live.phase === "finishing" || live.phase === "starting";
	const finished = session?.status === "completed";
	const measurementMs = measurementDuration(live.samples);
	const expanded = mode !== "normal";
	const ViewIcon = expanded ? Minimize : Maximize;
	const sourceLocked = live.phase !== "idle";
	// A session opened from history decides the view by its own source.
	const view = session?.measurement_source ?? source;
	const camera = view === "camera";
	// Simulated samples exist for the elbow only.
	const available = exercises.data?.filter(
		(item) =>
			item.available_for_measurement && (camera || item.joint === "elbow"),
	);
	const chosenExercise = session
		? exercises.data?.find((item) => item.id === session.exercise_id)
		: available?.find((item) => item.id === Number(exercise));
	const limitDeg = limit.trim() === "" ? null : Number(limit);
	const limitValid =
		limitDeg === null ||
		(Number.isFinite(limitDeg) && limitDeg > 0 && limitDeg <= 180);
	const screenToggle = (
		<Button
			ref={toggle}
			variant="ghost"
			className="monitor-toggle"
			aria-pressed={expanded}
			onClick={() => void changeMode()}
		>
			<ViewIcon size={16} /> {expanded ? "Thoát mở rộng" : "Mở rộng màn hình"}
		</Button>
	);

	const controls = (
		<>
			{!advanced && (
				<>
					<Filter
						name="Chọn bệnh nhân"
						value={chosenPatient ? patient : ""}
						disabled={busy}
						onChange={(event) => {
							setPatient(event.target.value);
							setSide(undefined);
						}}
					>
						<option value="">Chọn hồ sơ giả lập</option>
						{patients.data?.map((item) => (
							<option key={item.id} value={item.id}>
								{item.display_name} · {item.patient_code}
							</option>
						))}
					</Filter>
					<Filter
						name="Chọn động tác"
						value={chosenExercise ? exercise : ""}
						disabled={busy}
						onChange={(event) => setExercise(event.target.value)}
					>
						<option value="">Chọn động tác đo</option>
						{available?.map((item) => (
							<option key={item.id} value={item.id}>
								{exerciseLabel(item)}
							</option>
						))}
					</Filter>
					<Filter
						name="Bên đo"
						value={chosenSide}
						disabled={busy}
						onChange={(event) => setSide(event.target.value as Side)}
					>
						<option value="left">Trái</option>
						<option value="right">Phải</option>
					</Filter>
					<Filter
						name="Kiểu đo"
						value={measureType}
						disabled={busy}
						onChange={(event) =>
							setMeasureType(event.target.value as MeasureType)
						}
					>
						{Object.entries(measureTypeLabel).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</Filter>
					<label className="field" htmlFor="safety-limit">
						<span>Giới hạn an toàn do bác sĩ đặt (°)</span>
						<Input
							id="safety-limit"
							type="number"
							min={1}
							max={180}
							placeholder="Để trống nếu không đặt"
							value={limit}
							disabled={busy}
							aria-invalid={!limitValid}
							onChange={(event) => setLimit(event.target.value)}
						/>
					</label>
					{!limitValid && (
						<p role="alert" className="muted">
							Giới hạn phải lớn hơn 0 và không quá 180°.
						</p>
					)}
					{!patients.data?.length && !setupError && (
						<Link href="/patients" className="text-link">
							Tạo hồ sơ giả lập trước khi đo
						</Link>
					)}
					{exercises.data?.length === 0 && (
						<p className="muted">
							Danh mục động tác trống. Hãy nạp dữ liệu demo theo hướng dẫn cài
							đặt.
						</p>
					)}
					<Button
						disabled={
							busy ||
							!chosenPatient ||
							!chosenExercise ||
							!limitValid ||
							(camera && !frames)
						}
						onClick={() => {
							if (chosenPatient && chosenExercise)
								void live.start({
									create: () =>
										api.start({
											patient_id: chosenPatient.id,
											exercise_id: chosenExercise.id,
											side: chosenSide,
											measurement_source: source,
											measure_type: measureType,
											safety_limit_deg: limitDeg,
										}),
									...(camera
										? { frames: frames?.record }
										: { mockExercise: chosenExercise.id }),
								});
						}}
					>
						<Play size={16} /> {busy ? "Đang khởi tạo…" : "Bắt đầu đo"}
					</Button>
				</>
			)}
			{live.phase === "playing" && (
				<div className="emergency">
					<Button variant="danger" onClick={() => live.stopNow("pain")}>
						<OctagonAlert size={17} /> Báo đau – dừng ngay
					</Button>
					<Button variant="danger" onClick={() => live.stopNow("user_stop")}>
						<Square size={15} /> Dừng khẩn cấp
					</Button>
				</div>
			)}
			{live.stopped && (
				<p role="alert" className="assessment-alert" data-urgent="true">
					<OctagonAlert size={17} aria-hidden="true" />
					<span>
						{safetyStopLabel[live.stopped]}{" "}
						{finished
							? "Phiên đã vào danh sách chờ bác sĩ."
							: "Đang gửi cảnh báo vào danh sách chờ bác sĩ."}
					</span>
				</p>
			)}
			{live.error && <ErrorPanel error={live.error} />}
			{live.notice && (
				<p role="status" className="muted">
					{live.notice}
				</p>
			)}
			{session && (
				<div className="badge-row">
					<StatusBadge status={session.status} />
					<SourceBadge source={session.measurement_source} />
				</div>
			)}
			{live.phase === "playing" && (
				<p className="muted">
					{live.pending
						? "Đang lưu mẫu đo…"
						: camera
							? "Đang đo từ camera."
							: "Đang phát mẫu mô phỏng."}
				</p>
			)}
			{live.phase === "ready" && (
				<p className="muted">
					{camera ? "Đã dừng đo." : "Đã phát hết mẫu."} Hoàn tất để xem tổng kết
					từ máy chủ.
				</p>
			)}
			{live.phase === "verified" && (
				<p className="muted">
					Đã kiểm tra mẫu trên máy chủ. Bạn có thể hoàn tất phần đã lưu.
				</p>
			)}
			{live.phase === "finishing" && (
				<p role="status" className="muted">
					Đang xác nhận dữ liệu đã lưu…
				</p>
			)}
			{live.phase === "recover" && (
				<>
					<p className="muted">
						Kiểm tra phiên #{live.recoveryId} để xác nhận các mẫu đã lưu trước
						khi hoàn tất.
					</p>
					<Button onClick={() => void live.verify()}>
						Kiểm tra phiên đã lưu
					</Button>
				</>
			)}
			{live.phase === "uncertain" && (
				<>
					<p className="muted">
						Máy chủ có thể đã tạo phiên. Kiểm tra lịch sử trước khi bắt đầu
						phiên khác.
					</p>
					<Button variant="outline" asChild>
						<Link href="/sessions">Kiểm tra lịch sử</Link>
					</Button>
					<Button variant="ghost" onClick={live.reset}>
						Tôi đã kiểm tra
					</Button>
				</>
			)}
			{session && ["playing", "ready", "verified"].includes(live.phase) && (
				<Filter
					name="Đau khi đo"
					value={live.pain === undefined ? "" : String(live.pain)}
					onChange={(event) => {
						if (event.target.value === "true") {
							live.stopNow("pain");
							return;
						}
						live.setPain(event.target.value === "" ? undefined : false);
					}}
				>
					<option value="">Chưa hỏi</option>
					<option value="false">Không</option>
					<option value="true">Có</option>
				</Filter>
			)}
			{session && ["playing", "ready", "verified"].includes(live.phase) && (
				<Button onClick={() => live.complete()}>
					<Square size={15} />{" "}
					{live.phase === "playing" ? "Dừng và hoàn tất" : "Hoàn tất phiên"}
				</Button>
			)}
			{advanced && session && (
				<Link className="text-link" href={`/sessions/${session.id}`}>
					Xem phiên đã lưu <ArrowUpRight size={16} />
				</Link>
			)}
			{["done", "closed", "recover", "verified"].includes(live.phase) && (
				<Button variant="ghost" onClick={live.reset}>
					Về thiết lập phiên
				</Button>
			)}
		</>
	);

	return (
		<Page>
			<Heading
				title="Phiên đo mới"
				description="Đo vai, khuỷu tay bằng camera hoặc chạy phiên đo mô phỏng."
			/>
			{setupError && !advanced && (
				<ErrorPanel
					error={setupError}
					retry={() => {
						void patients.refetch();
						void exercises.refetch();
					}}
				/>
			)}
			<div ref={monitor} className="monitor-focus" data-mode={mode}>
				<div className="panel source-control">
					<Filter
						name="Nguồn đo"
						value={view}
						disabled={sourceLocked}
						onChange={(event) => {
							if (!sourceLocked)
								setSource(event.target.value === "camera" ? "camera" : "mock");
						}}
					>
						<option value="mock">Mô phỏng</option>
						<option value="camera">Camera trực tiếp</option>
					</Filter>
					{sourceLocked && (
						<p className="muted">Về thiết lập phiên để đổi nguồn đo.</p>
					)}
				</div>
				{camera ? (
					<CameraWorkspace
						screenToggle={screenToggle}
						exerciseCode={
							chosenExercise
								? `${chosenExercise.joint}_${chosenExercise.movement_type}`
								: "elbow_flexion"
						}
						side={session?.side ?? chosenSide}
						samples={live.samples}
						session={session}
						recording={live.phase === "playing"}
						locked={sourceLocked}
						onFrames={setFrames}
					>
						{controls}
					</CameraWorkspace>
				) : !advanced && (patients.isPending || exercises.isPending) ? (
					<Loading />
				) : (
					<div className="monitor-layout">
						<section className="instrument" aria-label="Màn hình đo mô phỏng">
							<div className="instrument-head">
								<div>
									<span className="instrument-dot">
										<Activity size={17} />
									</span>
									<div>
										<h2>Theo dõi khuỷu tay</h2>
										<p>Minh họa khớp · Không dùng camera</p>
									</div>
								</div>
								<div className="instrument-actions">
									<span className="instrument-source">
										<FlaskConical size={14} /> Mô phỏng
									</span>
									{screenToggle}
								</div>
							</div>
							<div className="instrument-body">
								<div className="joint-stage">
									<JointDisplay
										degrees={lastValid?.angle_deg ?? null}
										valid={Boolean(latest?.measurement_valid)}
									/>
									<span className="joint-foot">
										{session
											? `Phiên #${session.id} · Bên ${sideLabel[session.side].toLowerCase()}`
											: "Chờ khởi động phiên"}
									</span>
								</div>
								<div className="instrument-readouts">
									<div className="angle-readout">
										<span>Góc khuỷu tay</span>
										<strong data-testid="live-angle">
											{lost ? "—" : angle(latest?.angle_deg ?? null)}
										</strong>
										{lost && lastValid && (
											<small>
												Tư thế giữ từ mẫu hợp lệ gần nhất ·{" "}
												{angle(lastValid.angle_deg)}
											</small>
										)}
									</div>
									<div className="instrument-pair">
										<div>
											<span>ROM quan sát</span>
											<b data-testid="observed-rom">
												{angle(observedROM(live.samples))}
											</b>
										</div>
										<div>
											<span>Số lần lặp</span>
											<b>{lastValid?.repetitions ?? "—"}</b>
										</div>
									</div>
									<div className="instrument-pair">
										<div>
											<span>Thời lượng đo</span>
											<b data-testid="live-measurement-duration">
												{elapsed(measurementMs, true)}
											</b>
										</div>
										<div>
											<span>Thời lượng phiên</span>
											<SessionClock
												key={session?.id}
												session={session}
												measurementMs={measurementMs}
											/>
										</div>
									</div>
									<div className="instrument-pair">
										<div>
											<span>Mẫu đã lưu</span>
											<b data-testid="saved-count">{live.samples.length}</b>
										</div>
									</div>
									<div className="tracking" data-lost={lost} role="status">
										{lost ? (
											<CircleAlert size={16} />
										) : latest ? (
											<Check size={16} />
										) : (
											<Activity size={16} />
										)}
										<span>
											{lost
												? "Mất theo dõi"
												: latest
													? "Mẫu hợp lệ"
													: "Chưa có mẫu đo"}
										</span>
									</div>
								</div>
							</div>
							<div className="instrument-timeline">
								<div className="instrument-timeline-head">
									<h3>Dòng thời gian góc (°)</h3>
									<span>
										{valid.length} hợp lệ · {invalid} mất theo dõi
									</span>
								</div>
								<AngleChart samples={live.samples} live />
							</div>
						</section>
						<section className="panel live-controls">
							<div className="panel-head">
								<div>
									<h2>{advanced ? "Điều khiển phiên" : "Thiết lập phiên"}</h2>
									<p>
										{session ? `Phiên #${session.id}` : "Nguồn đo mô phỏng"}
									</p>
								</div>
							</div>
							<div className="live-controls-body">{controls}</div>
						</section>
					</div>
				)}
				{finished && (
					<motion.section
						className="panel completion-panel"
						initial={reduced ? false : { opacity: 0, y: 9 }}
						animate={{ opacity: 1, y: 0 }}
					>
						<div className="panel-head">
							<div>
								<h2>Phiên đã hoàn tất</h2>
								<p>Tổng kết từ máy chủ · Phiên #{session.id}</p>
							</div>
							<div className="badge-row">
								<StatusBadge status={session.status} />
								<SourceBadge source={session.measurement_source} />
							</div>
						</div>
						<SummaryMetrics session={session} measurementMs={measurementMs} />
						<Assessment session={session} />
						<Link
							className="text-link panel-footer"
							href={`/sessions/${session.id}`}
						>
							Mở dòng thời gian đã lưu <ArrowUpRight size={16} />
						</Link>
					</motion.section>
				)}
			</div>
		</Page>
	);
}

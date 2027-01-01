"use client";

import { useQuery } from "@tanstack/react-query";
import { OctagonAlert, Play, Square } from "lucide-react";
import { useMemo, useState } from "react";
import { Empty, ErrorPanel, Heading, Loading, Page } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api, homeClient } from "@/lib/api";
import type { FrameSource } from "@/lib/camera-recording";
import {
	angle,
	exerciseLabel,
	type HomePlan,
	type HomeSession as HomeSessionData,
	number,
	safetyStopLabel,
	sideLabel,
	smallerIsBetter,
} from "@/lib/domain";
import { homePlanQuery } from "@/lib/queries";
import { CameraWorkspace } from "./camera-workspace";
import { useLiveSession } from "./use-live-session";

// The app sends no message outside itself, so the page must not promise one.
const ALERT_NOTE =
	"Cảnh báo chỉ hiện trong PhysioLens. Nếu cần hỗ trợ ngay, hãy gọi khoa hoặc cấp cứu.";

function Notice({ children }: { children: string }) {
	return (
		<p role="alert" className="assessment-alert" data-urgent="true">
			<OctagonAlert size={17} aria-hidden="true" />
			<span>{children}</span>
		</p>
	);
}

type LiveHomeSession = ReturnType<typeof useLiveSession<HomeSessionData>>;

function isUnavailable(error: unknown) {
	return error instanceof ApiError && [404, 410].includes(error.status);
}

function HomeFinish({ live }: { live: LiveHomeSession }) {
	return (
		<fieldset className="home-finish">
			<legend>Khi tập bạn có thấy đau không?</legend>
			<Button onClick={() => live.complete(false)}>Không đau – hoàn tất</Button>
			<Button variant="outline" onClick={() => live.stopNow("pain")}>
				Có đau – hoàn tất
			</Button>
		</fieldset>
	);
}

function HomeSaved({ session }: { session: HomeSessionData }) {
	return (
		<p role="status">
			Đã lưu buổi tập: {number(session.repetitions)} lần, góc tốt nhất{" "}
			{angle(session.assessed_angle_deg)}. Bác sĩ sẽ xem kết quả.
		</p>
	);
}

function HomeSession({
	live,
	token,
	plan,
	inactive,
}: {
	live: LiveHomeSession;
	token: string;
	plan: HomePlan;
	inactive: boolean;
}) {
	const [frames, setFrames] = useState<{ record: FrameSource }>();
	const { session, phase } = live;
	const repetitions =
		live.samples.findLast((sample) => sample.measurement_valid)?.repetitions ??
		0;
	const open = ["playing", "ready", "verified"].includes(phase);
	return (
		<CameraWorkspace
			screenToggle={null}
			exerciseCode={`${plan.exercise.joint}_${plan.exercise.movement_type}`}
			side={plan.side}
			samples={live.samples}
			session={session}
			recording={phase === "playing"}
			locked={phase !== "idle"}
			onFrames={setFrames}
		>
			{(phase === "idle" || phase === "starting") && (
				<Button
					disabled={
						phase === "starting" ||
						!frames ||
						inactive ||
						plan.on_hold ||
						plan.state !== "active"
					}
					onClick={() => {
						if (frames)
							void live.start({
								create: () => api.startHome(token),
								frames: frames.record,
							});
					}}
				>
					<Play size={16} />{" "}
					{phase === "starting" ? "Đang khởi tạo…" : "Bắt đầu tập"}
				</Button>
			)}
			{open && (
				<p role="status">
					Đã tập <b data-testid="home-repetitions">{repetitions}</b>/
					{plan.repetitions} lần
				</p>
			)}
			{phase === "playing" && (
				<div className="emergency">
					<Button variant="danger" onClick={() => live.stopNow("pain")}>
						<OctagonAlert size={17} /> Đau – dừng ngay
					</Button>
					<Button variant="danger" onClick={() => live.stopNow("user_stop")}>
						<Square size={15} /> Dừng khẩn cấp
					</Button>
				</div>
			)}
			{live.stopped && <Notice>{safetyStopLabel[live.stopped]}</Notice>}
			{live.error && <ErrorPanel error={live.error} />}
			{live.notice && (
				<p role="status" className="muted">
					{live.notice}
				</p>
			)}
			{open && <HomeFinish live={live} />}
			{phase === "finishing" && (
				<p role="status" className="muted">
					Đang lưu buổi tập…
				</p>
			)}
			{phase === "recover" && (
				<Button onClick={() => void live.verify()}>
					Mở lại buổi tập chưa xong
				</Button>
			)}
			{phase === "uncertain" && (
				<>
					<p className="muted">
						Mất kết nối khi bắt đầu. Hãy kiểm tra mạng rồi thử lại.
					</p>
					<Button onClick={live.reset}>Thử lại</Button>
				</>
			)}
			{phase === "done" && session && <HomeSaved session={session} />}
			{(phase === "done" || phase === "closed") && (
				<Button variant="ghost" onClick={live.reset}>
					Về đầu bài tập
				</Button>
			)}
		</CameraWorkspace>
	);
}

function UnavailableLink() {
	return (
		<>
			<Heading title="Link tập không còn hiệu lực" />
			<section className="panel">
				<Empty>Hãy xin bác sĩ link mới để tiếp tục tập.</Empty>
			</section>
		</>
	);
}

function StoppedHomeRecovery({
	token,
	client,
	live,
	sessionId,
}: {
	token: string;
	client: ReturnType<typeof homeClient>;
	live: LiveHomeSession;
	sessionId: number;
}) {
	const denied = isUnavailable(live.error);
	const access = useQuery({
		queryKey: ["home-recovery", token, sessionId],
		queryFn: () => client.session(sessionId),
		enabled: live.phase === "recover" && !denied,
		retry: false,
		refetchOnMount: "always",
	});
	if (denied || (access.isError && isUnavailable(access.error)))
		return <UnavailableLink />;
	if (live.phase === "recover" && access.isFetching) return <Loading />;
	if (access.isError)
		return (
			<ErrorPanel error={access.error} retry={() => void access.refetch()} />
		);
	if (live.phase === "recover" && access.data?.status !== "in_progress")
		return <UnavailableLink />;

	return (
		<>
			<Heading
				title="Hoàn tất buổi tập đã mở"
				description="Đơn đã dừng. Bạn có thể kiểm tra và lưu phần đã ghi."
			/>
			<section className="panel">
				{live.error && <ErrorPanel error={live.error} />}
				{live.phase === "recover" && (
					<Button onClick={() => void live.verify()}>
						Mở lại buổi tập chưa xong
					</Button>
				)}
				{live.phase === "verified" && (
					<>
						<p role="status">Đã tải {live.samples.length} mẫu đã lưu.</p>
						<HomeFinish live={live} />
					</>
				)}
				{live.phase === "finishing" && (
					<p role="status">Đang xử lý buổi tập…</p>
				)}
				{live.phase === "done" && live.session && (
					<HomeSaved session={live.session} />
				)}
			</section>
		</>
	);
}

export function HomeExercise({ token }: { token: string }) {
	const query = useQuery(homePlanQuery(token));
	const client = useMemo(() => homeClient(token), [token]);
	const live = useLiveSession({ client, scope: `home:${token}:` });
	const plan = query.data;
	const inactive = isUnavailable(query.error);
	// A plan that ends while this page is open keeps the page, so the session can close.
	if (!plan)
		return (
			<Page>
				{query.isPending ? (
					<Loading />
				) : inactive ? (
					live.recoveryId &&
					query.error instanceof ApiError &&
					query.error.status === 410 ? (
						<StoppedHomeRecovery
							token={token}
							client={client}
							live={live}
							sessionId={live.recoveryId}
						/>
					) : (
						<UnavailableLink />
					)
				) : (
					<ErrorPanel error={query.error} retry={() => void query.refetch()} />
				)}
			</Page>
		);
	const { progress } = plan;
	return (
		<Page>
			<Heading
				title={exerciseLabel(plan.exercise)}
				description={`Bài tập tại nhà · Bên ${sideLabel[plan.side].toLowerCase()}`}
			/>
			<section className="panel" aria-label="Đơn bài tập">
				<dl className="summary-metrics">
					<div>
						<dt>
							{smallerIsBetter(plan.exercise) ? "Duỗi còn tối đa" : "Góc đích"}
						</dt>
						<dd>{angle(plan.target_angle_deg)}</dd>
					</div>
					<div>
						<dt>Giới hạn an toàn</dt>
						<dd>{angle(plan.safety_limit_deg)}</dd>
					</div>
					<div>
						<dt>Số lần mỗi buổi</dt>
						<dd>{plan.repetitions}</dd>
					</div>
					<div>
						<dt>7 ngày qua</dt>
						<dd>
							{progress.last_7_days}/{plan.sessions_per_week}
						</dd>
					</div>
					<div>
						<dt>Tổng số buổi</dt>
						<dd data-testid="home-done">
							{progress.done}/{plan.total_sessions}
						</dd>
					</div>
				</dl>
				{plan.on_hold && (
					<div className="home-alert">
						<Notice>
							{`Tạm dừng tập. Bác sĩ cần xem lại buổi trước. ${ALERT_NOTE}`}
						</Notice>
					</div>
				)}
				{plan.state === "completed" && (
					<p role="status" className="panel-note">
						Bạn đã tập đủ số buổi được kê.
					</p>
				)}
			</section>
			{inactive && (
				<Notice>Link tập không còn hiệu lực để bắt đầu buổi mới.</Notice>
			)}
			<HomeSession live={live} token={token} plan={plan} inactive={inactive} />
		</Page>
	);
}

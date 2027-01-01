"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { AngleChart } from "@/components/charts";
import {
	BackLink,
	ErrorPanel,
	Heading,
	Loading,
	Page,
	SourceBadge,
	StatusBadge,
	SummaryMetrics,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
	dateTime,
	exerciseLabel,
	jointLabel,
	measurementDuration,
	reviewReasonLabel,
	sideLabel,
	vietnamTimeLabel,
} from "@/lib/domain";
import {
	exercisesQuery,
	measurementsQuery,
	patientQuery,
	sessionQuery,
} from "@/lib/queries";
import { Assessment, ReviewPanel } from "./assessment";

export function SessionDetail({ id }: { id: number }) {
	const session = useQuery(sessionQuery(id));
	const patient = useQuery({
		...patientQuery(session.data?.patient_id ?? 0),
		enabled: Boolean(session.data),
	});
	const exercises = useQuery(exercisesQuery());
	const measurements = useQuery(measurementsQuery(id));
	const queries = [session, patient, exercises, measurements];
	const error = queries.find((query) => query.isError)?.error;
	const data = session.data;
	const samples = measurements.data ?? [];
	const exercise = exercises.data?.find(
		(item) => item.id === data?.exercise_id,
	);
	const valid = samples.filter((sample) => sample.measurement_valid).length;
	return (
		<Page>
			<BackLink href="/sessions">Lịch sử phiên đo</BackLink>
			{error ? (
				<ErrorPanel
					error={error}
					retry={() => {
						for (const query of queries)
							if (query.isError) void query.refetch();
					}}
				/>
			) : queries.some((query) => query.isPending) || !data ? (
				<Loading />
			) : (
				<>
					<Heading
						title={`Phiên đo #${id}`}
						description={`${exerciseLabel(exercise)} · Bên ${sideLabel[data.side].toLowerCase()}${data.plan_id === null ? "" : " · Tập tại nhà"}`}
					>
						{data.status === "in_progress" && (
							<Button asChild>
								<Link href={`/sessions/new?recover=${id}`}>
									Mở phiên đang diễn ra
								</Link>
							</Button>
						)}
						{data.status === "completed" && (
							<Button asChild variant="outline">
								<a href={`/api/v1/sessions/${id}/export.csv`} download>
									Xuất CSV
								</a>
							</Button>
						)}
					</Heading>
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Kết quả đã lưu</h2>
								<Link
									href={`/patients/${data.patient_id}`}
									className="text-link"
								>
									{patient.data?.display_name}
								</Link>
							</div>
							<div className="badge-row">
								<StatusBadge status={data.status} />
								<SourceBadge source={data.measurement_source} />
							</div>
						</div>
						<SummaryMetrics
							session={data}
							measurementMs={measurementDuration(samples)}
						/>
						{data.status === "completed" && <Assessment session={data} />}
						{data.status !== "completed" && data.safety_events.length > 0 && (
							<div className="assessment-alert" data-urgent="true">
								<div>
									<strong>Cảnh báo an toàn</strong>
									<ul>
										{data.safety_events.map((event) => (
											<li key={event.id}>{reviewReasonLabel[event.kind]}</li>
										))}
									</ul>
								</div>
							</div>
						)}
						<div className="session-facts">
							<span>
								Bắt đầu <strong>{dateTime(data.started_at)}</strong>
							</span>
							<span>
								Kết thúc <strong>{dateTime(data.ended_at)}</strong>
							</span>
							<span>{vietnamTimeLabel}</span>
							<span>
								Dữ liệu đo{" "}
								<strong>{data.is_synthetic ? "Giả lập" : "Camera"}</strong>
							</span>
						</div>
					</section>
					{data.status === "completed" && <ReviewPanel session={data} />}
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Dòng thời gian góc {jointLabel(exercise)}</h2>
								<p>Góc đo (°) theo số giây từ lúc bắt đầu phiên.</p>
							</div>
							<div className="badge-row">
								<span className="badge badge-completed">
									{valid} mẫu hợp lệ
								</span>
								<span className="badge badge-in_progress">
									{samples.length - valid} mẫu mất theo dõi
								</span>
							</div>
						</div>
						<div className="chart-inset">
							<AngleChart samples={samples} />
						</div>
						<p className="panel-note">
							Vạch đứt màu hổ phách chỉ thời điểm mất theo dõi. Mẫu lỗi không có
							giá trị góc. ROM không tính các mẫu có cử động bù trừ.
						</p>
					</section>
				</>
			)}
		</Page>
	);
}

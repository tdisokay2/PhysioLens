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
	measurementDuration,
	sideLabel,
	vietnamTimeLabel,
} from "@/lib/domain";
import {
	exercisesQuery,
	measurementsQuery,
	patientQuery,
	sessionQuery,
} from "@/lib/queries";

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
						description={`${exerciseLabel(exercises.data?.find((item) => item.id === data.exercise_id))} · Bên ${sideLabel[data.side].toLowerCase()}`}
					>
						{data.status === "in_progress" &&
							data.measurement_source === "mock" && (
								<Button asChild>
									<Link href={`/sessions/new?recover=${id}`}>
										Mở phiên đang diễn ra
									</Link>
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
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Dòng thời gian góc khuỷu tay</h2>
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
							giá trị góc.
						</p>
					</section>
				</>
			)}
		</Page>
	);
}

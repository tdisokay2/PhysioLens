"use client";

import { useQuery } from "@tanstack/react-query";
import {
	Activity,
	ArrowDownRight,
	ArrowRight,
	ArrowUpRight,
	CheckCheck,
	Layers3,
	ScanLine,
	UsersRound,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { ActivityChart } from "@/components/charts";
import { Empty, ErrorPanel, Heading, Loading, Page } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { NumberTicker } from "@/components/ui/number-ticker";
import {
	angle,
	dateLabel,
	exerciseLabel,
	recentFirst,
	utcDate,
} from "@/lib/domain";
import {
	countsQuery,
	exercisesQuery,
	patientsQuery,
	sessionsQuery,
} from "@/lib/queries";

export function Overview() {
	const counts = useQuery(countsQuery());
	const sessions = useQuery(sessionsQuery());
	const patients = useQuery(patientsQuery());
	const exercises = useQuery(exercisesQuery());
	const reduced = useReducedMotion();
	const queries = [counts, sessions, patients, exercises];
	const error = queries.find((query) => query.isError)?.error;
	const completed = (sessions.data ?? [])
		.filter((session) => session.status === "completed")
		.sort(recentFirst);
	const last = completed[0]?.started_at;
	const days = new Map<string, number>();
	if (last) {
		const latest = Date.parse(`${utcDate(last)}T00:00:00Z`);
		for (let offset = 13; offset >= 0; offset--)
			days.set(utcDate(new Date(latest - offset * 86400000).toISOString()), 0);
		for (const session of completed) {
			const day = utcDate(session.started_at);
			if (days.has(day)) days.set(day, (days.get(day) ?? 0) + 1);
		}
	}
	const patientById = new Map(
		patients.data?.map((patient) => [patient.id, patient]),
	);
	const exerciseById = new Map(
		exercises.data?.map((exercise) => [exercise.id, exercise]),
	);

	return (
		<Page>
			<Heading
				title="Tổng quan vận động"
				description="Theo dõi hoạt động tập và số liệu vận động đã ghi."
			/>
			<section className="hero" aria-labelledby="hero-title">
				<div className="hero-copy">
					<span className="hero-source">
						<ScanLine size={15} /> PHIÊN ĐO MÔ PHỎNG
					</span>
					<h2 id="hero-title">
						Theo dõi chuyển động
						<br className="hero-break" /> khuỷu tay
					</h2>
					<p>
						Quan sát góc khớp, tầm vận động và số lần lặp trong một phiên đo.
					</p>
					<Button variant="lime" asChild>
						<Link href="/sessions/new">
							Bắt đầu phiên đo <ArrowUpRight size={17} />
						</Link>
					</Button>
				</div>
				<div className="hero-visual" aria-hidden="true" />
			</section>
			{error ? (
				<ErrorPanel
					error={error}
					retry={() => {
						for (const query of queries) void query.refetch();
					}}
				/>
			) : queries.some((query) => query.isPending) ? (
				<Loading />
			) : (
				<>
					{counts.data && (
						<section className="overview-metrics" aria-label="Chỉ số tổng quan">
							{[
								{
									label: "Hồ sơ bệnh nhân",
									value: counts.data.patients,
									icon: UsersRound,
									detail: "Hồ sơ giả lập",
								},
								{
									label: "Phiên đã ghi",
									value: counts.data.sessions,
									icon: Activity,
									detail: "Tất cả trạng thái",
								},
								{
									label: "Phiên hoàn tất",
									value: counts.data.completed_sessions,
									icon: CheckCheck,
									detail: "Đã có tổng kết",
								},
								{
									label: "Phép đo đã lưu",
									value: counts.data.measurements,
									icon: Layers3,
									detail: `${counts.data.exercises} động tác khuỷu tay`,
								},
							].map(({ label, value, icon: Icon, detail }, index) => (
								<motion.div
									className="overview-metric"
									key={label}
									initial={reduced ? false : { opacity: 0, y: 6 }}
									animate={{ opacity: 1, y: 0 }}
									transition={{
										delay: reduced ? 0 : index * 0.06,
										duration: 0.2,
									}}
								>
									<div>
										<span>{label}</span>
										<Icon size={18} />
									</div>
									<strong data-testid={`metric-${index}`}>
										<NumberTicker value={value} />
									</strong>
									<small>{detail}</small>
								</motion.div>
							))}
						</section>
					)}
					<div className="overview-lower">
						<section className="panel activity-panel">
							<div className="panel-head">
								<div>
									<h2>Hoạt động tập</h2>
									<p>14 ngày tính đến phiên ghi gần nhất · UTC</p>
								</div>
								<span className="chart-key">
									<i /> Phiên hoàn tất
								</span>
							</div>
							<ActivityChart
								days={[...days].map(([day, count]) => ({ day, count }))}
							/>
						</section>
						<section className="panel recent-panel">
							<div className="panel-head">
								<div>
									<h2>Phiên gần đây</h2>
									<p>Các phiên đã hoàn tất</p>
								</div>
								<Link
									className="icon-link"
									href="/sessions"
									aria-label="Xem lịch sử phiên"
								>
									<ArrowDownRight size={19} />
								</Link>
							</div>
							{completed.length ? (
								<ul className="recent-list">
									{completed.slice(0, 4).map((session) => {
										const patient = patientById.get(session.patient_id);
										return (
											<li key={session.id}>
												<span className="recent-icon">
													<Activity size={16} />
												</span>
												<div>
													{patient ? (
														<Link href={`/patients/${patient.id}`}>
															{patient.display_name}
														</Link>
													) : (
														<strong>Hồ sơ #{session.patient_id}</strong>
													)}
													<small>
														{exerciseLabel(
															exerciseById.get(session.exercise_id),
														)}{" "}
														· {dateLabel(session.started_at)}
													</small>
												</div>
												<Link
													className="recent-angle"
													href={`/sessions/${session.id}`}
													aria-label={`Xem phiên #${session.id}`}
												>
													{angle(session.rom_deg)}
												</Link>
											</li>
										);
									})}
								</ul>
							) : (
								<Empty>Chưa có hoạt động hoàn tất.</Empty>
							)}
							<Link className="text-link panel-footer" href="/sessions">
								Xem toàn bộ lịch sử <ArrowRight size={15} />
							</Link>
						</section>
					</div>
				</>
			)}
		</Page>
	);
}

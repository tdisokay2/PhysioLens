"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, FlaskConical } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { Tabs } from "radix-ui";
import { useState } from "react";
import { ProgressChart } from "@/components/charts";
import {
	BackLink,
	Empty,
	ErrorPanel,
	Filter,
	Heading,
	Loading,
	Page,
	SummaryMetrics,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
	exerciseLabel,
	recentFirst,
	sideLabel,
	sourceLabel,
	statusLabel,
	inLocalDayRange,
} from "@/lib/domain";
import { exercisesQuery, patientQuery, sessionsQuery } from "@/lib/queries";
import { ExercisePlans } from "./exercise-plans";
import { DateFilters, SessionsTable } from "./session-history";

export function PatientDetail({ id }: { id: number }) {
	const patient = useQuery(patientQuery(id));
	const sessions = useQuery(sessionsQuery(id));
	const exercises = useQuery(exercisesQuery());
	const [exercise, setExercise] = useState("");
	const [side, setSide] = useState("");
	const [source, setSource] = useState("");
	const [status, setStatus] = useState("");
	const [from, setFrom] = useState("");
	const [to, setTo] = useState("");
	const [metric, setMetric] = useState<"rom_deg" | "repetitions">("rom_deg");
	const reduced = useReducedMotion();
	const queries = [patient, sessions, exercises];
	const error = queries.find((query) => query.isError)?.error;
	const history = (sessions.data ?? []).slice().sort(recentFirst);
	const latest = history.find((session) => session.status === "completed");
	const chosenExercise =
		exercise || String(latest?.exercise_id ?? exercises.data?.[0]?.id ?? "");
	const chosenSide =
		side || latest?.side || patient.data?.affected_side || "right";
	const chosenSource = source || latest?.measurement_source || "mock";
	const inDates = history.filter((session) =>
		inLocalDayRange(session.started_at, from, to),
	);
	const progress = inDates
		.filter(
			(session) =>
				session.status === "completed" &&
				session.exercise_id === Number(chosenExercise) &&
				session.side === chosenSide &&
				session.measurement_source === chosenSource,
		)
		.reverse();
	return (
		<Page>
			<BackLink href="/patients">Hồ sơ bệnh nhân</BackLink>
			{error ? (
				<ErrorPanel
					error={error}
					retry={() => {
						for (const query of queries) void query.refetch();
					}}
				/>
			) : queries.some((query) => query.isPending) || !patient.data ? (
				<Loading />
			) : (
				<>
					<Heading
						title={patient.data.display_name}
						description={`${patient.data.patient_code} · Bên ảnh hưởng: ${sideLabel[patient.data.affected_side]} · Tuổi: ${patient.data.age ?? "—"}`}
					>
						<Button asChild>
							<Link href={`/sessions/new?patient=${id}`}>
								<Activity size={17} /> Bắt đầu phiên đo
							</Link>
						</Button>
					</Heading>
					<div className="patient-strip">
						<span className="badge badge-mock">
							<FlaskConical size={14} /> Hồ sơ giả lập
						</span>
						<span>{history.length} phiên đã ghi</span>
					</div>
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Phiên hoàn tất gần nhất</h2>
								<p>
									{latest
										? exerciseLabel(
												exercises.data?.find(
													(item) => item.id === latest.exercise_id,
												),
											)
										: "Các chỉ số sẽ xuất hiện sau khi hoàn tất phiên."}
								</p>
							</div>
							{latest && (
								<Link className="text-link" href={`/sessions/${latest.id}`}>
									Chi tiết phiên #{latest.id}
								</Link>
							)}
						</div>
						{latest ? (
							<SummaryMetrics session={latest} />
						) : (
							<Empty>Chưa có phiên hoàn tất.</Empty>
						)}
					</section>
					<ExercisePlans
						patient={patient.data}
						exercises={exercises.data ?? []}
					/>
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Tiến trình vận động</h2>
								<p>So sánh phiên hoàn tất cùng động tác, bên đo và nguồn đo.</p>
							</div>
						</div>
						<div className="filters">
							<Filter
								name="Động tác"
								value={chosenExercise}
								onChange={(event) => setExercise(event.target.value)}
							>
								{!exercises.data?.length && (
									<option value="">Chưa có động tác</option>
								)}
								{exercises.data?.map((item) => (
									<option key={item.id} value={item.id}>
										{exerciseLabel(item)}
									</option>
								))}
							</Filter>
							<Filter
								name="Bên đo"
								value={chosenSide}
								onChange={(event) => setSide(event.target.value)}
							>
								{Object.entries(sideLabel).map(([key, label]) => (
									<option key={key} value={key}>
										{label}
									</option>
								))}
							</Filter>
							<Filter
								name="Nguồn đo"
								value={chosenSource}
								onChange={(event) => setSource(event.target.value)}
							>
								{Object.entries(sourceLabel).map(([key, label]) => (
									<option key={key} value={key}>
										{label}
									</option>
								))}
							</Filter>
							<DateFilters
								from={from}
								to={to}
								setFrom={setFrom}
								setTo={setTo}
							/>
						</div>
						<Tabs.Root
							value={metric}
							onValueChange={(value) =>
								setMetric(value === "rom_deg" ? "rom_deg" : "repetitions")
							}
						>
							<Tabs.List className="tabs" aria-label="Chỉ số tiến trình">
								<Tabs.Trigger value="rom_deg">Tầm vận động · ROM</Tabs.Trigger>
								<Tabs.Trigger value="repetitions">Số lần lặp</Tabs.Trigger>
							</Tabs.List>
							<Tabs.Content value={metric} key={metric}>
								<motion.div
									className="chart-inset"
									initial={reduced ? false : { opacity: 0 }}
									animate={{ opacity: 1 }}
								>
									<ProgressChart sessions={progress} metric={metric} />
								</motion.div>
							</Tabs.Content>
						</Tabs.Root>
					</section>
					<section className="panel">
						<div className="panel-head">
							<div>
								<h2>Lịch sử của bệnh nhân</h2>
								<p>{inDates.length} phiên trong khoảng ngày đã chọn</p>
							</div>
						</div>
						<div className="filters">
							<Filter
								name="Trạng thái"
								value={status}
								onChange={(event) => setStatus(event.target.value)}
							>
								<option value="">Tất cả</option>
								{Object.entries(statusLabel).map(([key, label]) => (
									<option key={key} value={key}>
										{label}
									</option>
								))}
							</Filter>
						</div>
						<SessionsTable
							rows={inDates.filter((item) => !status || item.status === status)}
							patients={[]}
							exercises={exercises.data ?? []}
							showPatient={false}
						/>
					</section>
				</>
			)}
		</Page>
	);
}

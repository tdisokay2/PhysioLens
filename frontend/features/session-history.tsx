"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/data-table";
import {
	ErrorPanel,
	Filter,
	Heading,
	Loading,
	Page,
	SourceBadge,
	StatusBadge,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	angle,
	dateTime,
	elapsed,
	type Exercise,
	exerciseLabel,
	type Patient,
	type Session,
	sessionDuration,
	reviewReasonLabel,
	sideLabel,
	sourceLabel,
	statusLabel,
	inLocalDayRange,
	vietnamTimeLabel,
} from "@/lib/domain";
import { AssessmentBadge } from "./assessment";
import { exercisesQuery, patientsQuery, sessionsQuery } from "@/lib/queries";

export function DateFilters({
	from,
	to,
	setFrom,
	setTo,
}: {
	from: string;
	to: string;
	setFrom: (value: string) => void;
	setTo: (value: string) => void;
}) {
	return (
		<>
			<label className="field" htmlFor="date-start">
				<span>Từ ngày (giờ VN)</span>
				<Input
					id="date-start"
					type="date"
					value={from}
					max={to || undefined}
					onChange={(event) => setFrom(event.target.value)}
				/>
			</label>
			<label className="field" htmlFor="date-end">
				<span>Đến ngày (giờ VN)</span>
				<Input
					id="date-end"
					type="date"
					value={to}
					min={from || undefined}
					onChange={(event) => setTo(event.target.value)}
				/>
			</label>
		</>
	);
}

export function SessionsTable({
	rows,
	patients,
	exercises,
	showPatient = true,
	showReasons = false,
}: {
	rows: Session[];
	patients: Patient[];
	exercises: Exercise[];
	showPatient?: boolean;
	showReasons?: boolean;
}) {
	const columns = useMemo<ColumnDef<Session>[]>(() => {
		const patientMap = new Map(patients.map((item) => [item.id, item]));
		const exerciseMap = new Map(exercises.map((item) => [item.id, item]));
		const columns: ColumnDef<Session>[] = [
			{
				accessorKey: "id",
				header: "Phiên",
				cell: ({ row }) => (
					<Link
						className="text-link mono"
						href={`/sessions/${row.original.id}`}
					>
						#{row.original.id}
					</Link>
				),
			},
			...(showPatient
				? [
						{
							id: "patient",
							header: "Bệnh nhân",
							accessorFn: (row: Session) =>
								patientMap.get(row.patient_id)?.display_name ??
								`#${row.patient_id}`,
						},
					]
				: []),
			{
				id: "exercise",
				header: "Động tác",
				accessorFn: (row) => exerciseLabel(exerciseMap.get(row.exercise_id)),
			},
			{
				accessorKey: "side",
				header: "Bên đo",
				cell: ({ row }) => sideLabel[row.original.side],
			},
			{
				id: "started",
				header: "Bắt đầu (giờ VN)",
				accessorFn: (row) => Date.parse(row.started_at),
				cell: ({ row }) => dateTime(row.original.started_at),
			},
			{
				id: "duration",
				header: "Thời lượng phiên",
				accessorFn: sessionDuration,
				cell: ({ row }) => (
					<span className="mono">
						{elapsed(sessionDuration(row.original), true)}
					</span>
				),
			},
			{
				accessorKey: "rom_deg",
				header: "ROM",
				cell: ({ row }) => (
					<span className="mono">{angle(row.original.rom_deg)}</span>
				),
			},
			{
				accessorKey: "repetitions",
				header: "Lần lặp",
				cell: ({ row }) =>
					row.original.status === "completed" ? row.original.repetitions : "—",
			},
			{
				accessorKey: "status",
				header: "Trạng thái",
				cell: ({ row }) => <StatusBadge status={row.original.status} />,
			},
			{
				id: "assessment",
				header: "Đánh giá",
				accessorFn: (row) => (row.needs_review ? 0 : row.reviews.length ? 2 : 1),
				cell: ({ row }) => <AssessmentBadge session={row.original} />,
			},
			{
				accessorKey: "measurement_source",
				header: "Nguồn đo",
				cell: ({ row }) => (
					<SourceBadge source={row.original.measurement_source} />
				),
			},
			{
				id: "open",
				header: "",
				cell: ({ row }) => (
					<Link
						className="icon-link"
						href={`/sessions/${row.original.id}`}
						aria-label={`Xem phiên #${row.original.id}`}
					>
						<ArrowUpRight size={16} />
					</Link>
				),
			},
		];
		if (!showReasons) return columns;
		// The queue needs the reason in view, not the running details.
		const hidden = ["duration", "repetitions", "status", "assessment"];
		const shown = columns.filter(
			(column) =>
				!hidden.includes(
					column.id ?? ("accessorKey" in column ? column.accessorKey : ""),
				),
		);
		shown.splice(3, 0, {
			id: "reasons",
			header: "Lý do",
			accessorFn: (row) =>
				(row.review_reasons ?? [])
					.map((reason) => reviewReasonLabel[reason])
					.join("; "),
		});
		return shown;
	}, [patients, exercises, showPatient, showReasons]);
	return (
		<DataTable
			rows={rows}
			columns={columns}
			label="Lịch sử các phiên đo"
			initialSort={[{ id: "started", desc: true }]}
		/>
	);
}

export function SessionHistory() {
	const sessions = useQuery(sessionsQuery());
	const patients = useQuery(patientsQuery());
	const exercises = useQuery(exercisesQuery());
	const [patient, setPatient] = useState("");
	const [exercise, setExercise] = useState("");
	const [status, setStatus] = useState("");
	const [source, setSource] = useState("");
	const [from, setFrom] = useState("");
	const [to, setTo] = useState("");
	const queries = [sessions, patients, exercises];
	const error = queries.find((query) => query.isError)?.error;
	const rows = (sessions.data ?? []).filter((item) => {
		return (
			(!patient || item.patient_id === Number(patient)) &&
			(!exercise || item.exercise_id === Number(exercise)) &&
			(!status || item.status === status) &&
			(!source || item.measurement_source === source) &&
			inLocalDayRange(item.started_at, from, to)
		);
	});
	return (
		<Page>
			<Heading
				title="Lịch sử phiên đo"
				description="Tra cứu các phiên đã lưu và mở dòng thời gian của từng phiên."
			>
				<Button asChild>
					<Link href="/sessions/new">
						<Plus size={17} /> Phiên đo mới
					</Link>
				</Button>
			</Heading>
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
				<section className="panel">
					<div className="panel-head">
						<div>
							<h2>Phiên phục hồi vận động</h2>
							<p>
								{rows.length} phiên phù hợp · {vietnamTimeLabel}
							</p>
						</div>
					</div>
					<div className="filters">
						<Filter
							name="Bệnh nhân"
							value={patient}
							onChange={(event) => setPatient(event.target.value)}
						>
							<option value="">Tất cả</option>
							{patients.data?.map((item) => (
								<option key={item.id} value={item.id}>
									{item.display_name}
								</option>
							))}
						</Filter>
						<Filter
							name="Động tác"
							value={exercise}
							onChange={(event) => setExercise(event.target.value)}
						>
							<option value="">Tất cả</option>
							{exercises.data?.map((item) => (
								<option key={item.id} value={item.id}>
									{exerciseLabel(item)}
								</option>
							))}
						</Filter>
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
						<Filter
							name="Nguồn đo"
							value={source}
							onChange={(event) => setSource(event.target.value)}
						>
							<option value="">Tất cả</option>
							{Object.entries(sourceLabel).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
							))}
						</Filter>
						<DateFilters from={from} to={to} setFrom={setFrom} setTo={setTo} />
					</div>
					<SessionsTable
						rows={rows}
						patients={patients.data ?? []}
						exercises={exercises.data ?? []}
					/>
				</section>
			)}
		</Page>
	);
}

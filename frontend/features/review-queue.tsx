"use client";

import { useQuery } from "@tanstack/react-query";
import { ErrorPanel, Heading, Loading, Page } from "@/components/shared";
import type { Session } from "@/lib/domain";
import { exercisesQuery, patientsQuery, sessionsQuery } from "@/lib/queries";
import { SessionsTable } from "./session-history";

export function ReviewQueue() {
	const sessions = useQuery({ ...sessionsQuery(), refetchInterval: 5000 });
	const patients = useQuery(patientsQuery());
	const exercises = useQuery(exercisesQuery());
	const queries = [sessions, patients, exercises];
	const error = queries.find((query) => query.isError)?.error;
	const waiting = (sessions.data ?? []).filter((item) => item.needs_review);
	const urgent = waiting.filter((item) => item.safety_events.length > 0);
	const others = waiting.filter((item) => item.safety_events.length === 0);
	const table = (title: string, note: string, rows: Session[]) => (
		<section className="panel">
			<div className="panel-head">
				<div>
					<h2>
						{title} ({rows.length})
					</h2>
					<p>{note}</p>
				</div>
			</div>
			<SessionsTable
				rows={rows}
				patients={patients.data ?? []}
				exercises={exercises.data ?? []}
				showReasons
			/>
		</section>
	);
	return (
		<Page>
			<Heading
				title="Chờ bác sĩ xác nhận"
				description="Các phiên mà hệ thống không tự kết luận. Mở phiên để xem và duyệt."
			/>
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
					{urgent.length > 0 &&
						table(
							"Cảnh báo an toàn",
							"Người bệnh báo đau, dừng khẩn cấp hoặc vượt giới hạn.",
							urgent,
						)}
					{table(
						"Cần kiểm tra số đo",
						"Góc sát ngưỡng, có bù trừ hoặc chất lượng đo chưa đủ.",
						others,
					)}
				</>
			)}
		</Page>
	);
}

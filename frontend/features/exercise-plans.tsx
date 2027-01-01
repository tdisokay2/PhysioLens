"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Copy, OctagonAlert, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { Empty, ErrorPanel, Filter, Loading } from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import {
	angle,
	dateLabel,
	type Exercise,
	exerciseLabel,
	type Patient,
	type Plan,
	planStateLabel,
	type Side,
	sideLabel,
	smallerIsBetter,
} from "@/lib/domain";
import { plansQuery } from "@/lib/queries";

function NumberField({
	name,
	label,
	max,
	required = true,
}: {
	name: string;
	label: string;
	max: number;
	required?: boolean;
}) {
	return (
		<label className="field" htmlFor={`plan-${name}`}>
			<span>{label}</span>
			<Input
				id={`plan-${name}`}
				name={name}
				type="number"
				min={1}
				max={max}
				step={1}
				required={required}
			/>
		</label>
	);
}

function CreatePlan({
	patient,
	exercises,
}: {
	patient: Patient;
	exercises: Exercise[];
}) {
	const [open, setOpen] = useState(false);
	const [exercise, setExercise] = useState("");
	const [problem, setProblem] = useState<Error>();
	const client = useQueryClient();
	const chosen = exercises.find((item) => item.id === Number(exercise));
	const extension = smallerIsBetter(chosen);
	const create = useMutation({
		mutationFn: api.createPlan,
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: ["plans", patient.id] });
			setOpen(false);
		},
	});
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (create.isPending || !chosen) return;
		const fields = new FormData(event.currentTarget);
		const value = (name: string) => Number(fields.get(name));
		const limit = value("limit") || null;
		if (!extension && limit !== null && value("target") > limit) {
			setProblem(new Error("Góc đích không được lớn hơn giới hạn an toàn."));
			return;
		}
		setProblem(undefined);
		create.mutate({
			patient_id: patient.id,
			exercise_id: chosen.id,
			side: fields.get("side") as Side,
			target_angle_deg: value("target"),
			safety_limit_deg: limit,
			repetitions: value("repetitions"),
			sessions_per_week: value("weekly"),
			total_sessions: value("total"),
		});
	}
	const error =
		problem ??
		(create.error instanceof ApiError && create.error.status === 409
			? new Error(
					"Động tác và bên này đã có đơn đang áp dụng. Hãy dừng đơn cũ trước.",
				)
			: create.error);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (create.isPending) return;
				create.reset();
				setProblem(undefined);
				setExercise("");
				setOpen(next);
			}}
		>
			<DialogTrigger asChild>
				<Button>
					<Plus size={17} /> Kê bài tập
				</Button>
			</DialogTrigger>
			<DialogContent
				title="Kê bài tập tại nhà"
				description="Người bệnh không đổi được các giá trị này. Muốn sửa, hãy dừng đơn và kê đơn mới."
			>
				<form className="form-stack" onSubmit={submit}>
					<div className="form-pair">
						<Filter
							name="Động tác được kê"
							value={exercise}
							required
							onChange={(event) => setExercise(event.target.value)}
						>
							<option value="">Chọn động tác</option>
							{exercises.map((item) => (
								<option key={item.id} value={item.id}>
									{exerciseLabel(item)}
								</option>
							))}
						</Filter>
						<Filter
							name="Bên tập"
							inputName="side"
							defaultValue={patient.affected_side}
							required
						>
							<option value="right">Phải</option>
							<option value="left">Trái</option>
						</Filter>
					</div>
					<div className="form-pair">
						<NumberField
							name="target"
							label={extension ? "Duỗi còn tối đa (°)" : "Góc đích (°)"}
							max={180}
						/>
						<NumberField
							name="limit"
							label={
								extension
									? "Giới hạn gập an toàn (°, tùy chọn)"
									: "Giới hạn an toàn (°)"
							}
							max={180}
							required={!extension}
						/>
					</div>
					<div className="form-pair">
						<NumberField name="repetitions" label="Số lần mỗi buổi" max={50} />
						<NumberField name="weekly" label="Số buổi mỗi tuần" max={21} />
					</div>
					<NumberField name="total" label="Tổng số buổi" max={100} />
					{error && <ErrorPanel error={error} />}
					<div className="dialog-actions">
						<DialogClose asChild>
							<Button variant="outline" disabled={create.isPending}>
								Đóng
							</Button>
						</DialogClose>
						<Button type="submit" disabled={create.isPending}>
							{create.isPending ? "Đang lưu…" : "Lưu đơn"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function PlanCard({ plan }: { plan: Plan }) {
	const client = useQueryClient();
	const [notice, setNotice] = useState("");
	const { progress } = plan;
	const running = plan.state === "active";
	const path = `/home/${plan.token}`;
	const change = useMutation({
		mutationFn: (action: "stop" | "link") =>
			action === "stop" ? api.stopPlan(plan.id) : api.replacePlanLink(plan.id),
		onSuccess: (_, action) => {
			if (action === "link") setNotice("Đã tạo link mới. Link cũ đã bị hủy.");
			void client.invalidateQueries({ queryKey: ["plans"] });
		},
	});
	async function copy() {
		try {
			await navigator.clipboard.writeText(window.location.origin + path);
			setNotice("Đã sao chép link. Ai có link đều mở được bài tập này.");
		} catch {
			setNotice("Không sao chép được. Hãy mở link và chép từ thanh địa chỉ.");
		}
	}
	const name = `${exerciseLabel(plan.exercise)} · Bên ${sideLabel[plan.side].toLowerCase()}`;
	return (
		<article className="plan" aria-label={name}>
			<div className="panel-head">
				<div>
					<h3>{name}</h3>
					<p>
						{smallerIsBetter(plan.exercise) ? "Duỗi còn tối đa" : "Đích"}{" "}
						{angle(plan.target_angle_deg)} · Giới hạn{" "}
						{angle(plan.safety_limit_deg)} · {plan.repetitions} lần/buổi ·{" "}
						{plan.sessions_per_week} buổi/tuần
					</p>
				</div>
				<span className={`badge badge-${running ? "completed" : "cancelled"}`}>
					{planStateLabel[plan.state]}
				</span>
			</div>
			{plan.on_hold && (
				<div className="home-alert">
					<p className="assessment-alert" data-urgent="true">
						<OctagonAlert size={17} aria-hidden="true" />
						<span>
							Người bệnh đang tạm dừng tập vì báo đau hoặc vượt giới hạn.{" "}
							<Link className="text-link" href="/reviews">
								Duyệt phiên để mở lại
							</Link>
						</span>
					</p>
				</div>
			)}
			<dl className="summary-metrics">
				<div>
					<dt>Đã tập</dt>
					<dd>
						{progress.done}/{plan.total_sessions}
					</dd>
				</div>
				<div>
					<dt>Theo lịch đến nay</dt>
					<dd>{progress.expected}</dd>
				</div>
				<div>
					<dt>Buổi đủ số lần</dt>
					<dd>{progress.full}</dd>
				</div>
				<div>
					<dt>Góc tốt nhất</dt>
					<dd>{angle(progress.best_angle_deg)}</dd>
				</div>
				<div>
					<dt>Buổi gần nhất</dt>
					<dd>
						{progress.last_session_at
							? dateLabel(progress.last_session_at)
							: "—"}
					</dd>
				</div>
			</dl>
			{running && (
				<div className="plan-actions">
					<Button variant="outline" onClick={() => void copy()}>
						<Copy size={15} /> Sao chép link tập
					</Button>
					<Button variant="ghost" asChild>
						<a href={path} target="_blank" rel="noreferrer">
							Mở link tập
						</a>
					</Button>
					<Button
						variant="ghost"
						disabled={change.isPending}
						onClick={() => {
							if (window.confirm("Tạo link mới? Link đang dùng sẽ bị hủy."))
								change.mutate("link");
						}}
					>
						<RefreshCw size={15} /> Đổi link
					</Button>
					<Button
						variant="ghost"
						disabled={change.isPending}
						onClick={() => {
							if (window.confirm("Dừng đơn này? Người bệnh sẽ không tập được."))
								change.mutate("stop");
						}}
					>
						<Ban size={15} /> Dừng đơn
					</Button>
				</div>
			)}
			{change.error && <ErrorPanel error={change.error} />}
			<p role="status" className={notice ? "panel-note" : "sr-only"}>
				{notice}
			</p>
		</article>
	);
}

export function ExercisePlans({
	patient,
	exercises,
}: {
	patient: Patient;
	exercises: Exercise[];
}) {
	const plans = useQuery(plansQuery(patient.id));
	return (
		<section className="panel" aria-label="Bài tập tại nhà">
			<div className="panel-head">
				<div>
					<h2>Bài tập tại nhà</h2>
					<p>Kê bài, gửi link và theo dõi người bệnh tập giữa hai lần khám.</p>
				</div>
				<CreatePlan
					patient={patient}
					exercises={exercises.filter((item) => item.available_for_measurement)}
				/>
			</div>
			{plans.isError ? (
				<ErrorPanel error={plans.error} retry={() => void plans.refetch()} />
			) : plans.isPending ? (
				<Loading />
			) : plans.data.length ? (
				plans.data.map((plan) => <PlanCard key={plan.id} plan={plan} />)
			) : (
				<Empty>Chưa có đơn bài tập.</Empty>
			)}
		</section>
	);
}

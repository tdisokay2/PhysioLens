"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, OctagonAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ErrorPanel, Filter } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import {
	angle,
	type Classification,
	classificationLabel,
	compensationLabel,
	dateTime,
	type DoctorReview,
	finalResult,
	measureTypeLabel,
	number,
	type ReviewInput,
	reviewReasonLabel,
	type Session,
} from "@/lib/domain";

const decisionLabel: Record<ReviewInput["decision"], string> = {
	accept: "Xác nhận bản nháp",
	override_angle: "Sửa góc đo",
	override_class: "Sửa mức phân loại",
};
const result = (degrees: number | null, level: Classification | null) =>
	`${angle(degrees)} · ${level ? classificationLabel[level] : "Chưa phân loại"}`;

export function AssessmentBadge({ session }: { session: Session }) {
	if (session.status !== "completed") return "—";
	const { classification } = finalResult(session);
	const level = classification
		? classificationLabel[classification]
		: "Chưa phân loại";
	if (session.needs_review)
		return <span className="badge badge-review">Chờ bác sĩ xác nhận</span>;
	return session.reviews.length ? (
		<span className="badge badge-completed">Đã duyệt · {level}</span>
	) : (
		<span className="badge badge-draft">Bản nháp · {level}</span>
	);
}

/** The draft assessment of a completed session. Nothing here is a diagnosis. */
export function Assessment({ session }: { session: Session }) {
	const final = finalResult(session);
	const reviewed = session.reviews.length > 0;
	const unknown = "Chưa ghi nhận";
	return (
		<div className="assessment">
			<div className="badge-row">
				<span
					className={`badge ${reviewed ? "badge-completed" : "badge-draft"}`}
				>
					{reviewed ? "ĐÃ DUYỆT" : "BẢN NHÁP – CHỜ DUYỆT"}
				</span>
				{session.needs_review && <AssessmentBadge session={session} />}
			</div>
			{session.review_reasons && session.review_reasons.length > 0 && (
				<div
					className="assessment-alert"
					data-urgent={session.safety_events.length > 0}
				>
					<OctagonAlert size={17} aria-hidden="true" />
					<div>
						<strong>
							{reviewed ? "Lý do đã chuyển bác sĩ" : "Cần bác sĩ xem"}
						</strong>
						<ul>
							{session.review_reasons.map((reason) => (
								<li key={reason}>{reviewReasonLabel[reason]}</li>
							))}
						</ul>
					</div>
				</div>
			)}
			<dl className="assessment-facts">
				{[
					["Góc đánh giá", angle(final.angle)],
					[
						reviewed ? "Mức phân loại" : "Mức gợi ý",
						final.classification
							? classificationLabel[final.classification]
							: "Chưa phân loại",
					],
					[
						"Kiểu đo",
						session.measure_type
							? measureTypeLabel[session.measure_type]
							: unknown,
					],
					[
						"Đau khi đo",
						session.pain_reported === null
							? unknown
							: session.pain_reported
								? "Có"
								: "Không",
					],
					[
						"Cử động bù trừ",
						session.compensation_detected
							? session.compensation_detected
									.map((item) => compensationLabel[item])
									.join(", ")
							: "Không kiểm tra",
					],
					[
						"Lần lặp có bù trừ",
						number(session.compensated_repetitions ?? null),
					],
					[
						"Độ tin cậy trung bình",
						session.confidence_score === null
							? "—"
							: `${number(session.confidence_score * 100)}%`,
					],
					[
						"Giới hạn an toàn",
						session.safety_limit_deg === null
							? "Không đặt"
							: angle(session.safety_limit_deg),
					],
				].map(([label, value]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

function ReviewRecord({ review }: { review: DoctorReview }) {
	return (
		<li>
			<strong>{decisionLabel[review.decision]}</strong> ·{" "}
			{dateTime(review.created_at)}
			<p>
				Bản nháp:{" "}
				{result(review.original_angle_deg, review.original_classification)}
			</p>
			<p>
				Kết luận: {result(review.final_angle_deg, review.final_classification)}
			</p>
			{review.override_reason && <p>Lý do: {review.override_reason}</p>}
		</li>
	);
}

export function ReviewPanel({ session }: { session: Session }) {
	const cache = useQueryClient();
	const [decision, setDecision] = useState<ReviewInput["decision"]>("accept");
	const save = useMutation({
		mutationFn: (input: ReviewInput) => api.review(session.id, input),
		onSuccess: () => {
			setDecision("accept");
			return cache.invalidateQueries({ queryKey: ["sessions"] });
		},
	});
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const reason = String(form.get("reason") ?? "").trim();
		if (decision === "accept") save.mutate({ decision });
		else if (decision === "override_angle")
			save.mutate({
				decision,
				override_angle_deg: Number(form.get("angle")),
				override_reason: reason,
			});
		else
			save.mutate({
				decision,
				override_class: form.get("class") as Classification,
				override_reason: reason,
			});
	}
	return (
		<section className="panel">
			<div className="panel-head">
				<div>
					<h2>Bác sĩ xác nhận</h2>
					<p>
						Mỗi lần duyệt được ghi thêm. Số liệu bản nháp luôn được giữ lại.
					</p>
				</div>
			</div>
			<form className="review-form" onSubmit={submit}>
				<Filter
					name="Quyết định"
					value={decision}
					disabled={save.isPending}
					onChange={(event) =>
						setDecision(event.target.value as ReviewInput["decision"])
					}
				>
					{Object.entries(decisionLabel).map(([key, label]) => (
						<option key={key} value={key}>
							{label}
						</option>
					))}
				</Filter>
				{decision === "override_angle" && (
					<label className="field" htmlFor="review-angle">
						<span>Góc đúng (°)</span>
						<Input
							id="review-angle"
							name="angle"
							type="number"
							min={0}
							max={180}
							step={0.1}
							required
						/>
					</label>
				)}
				{decision === "override_class" && (
					<Filter name="Mức phân loại đúng" inputName="class">
						{Object.entries(classificationLabel).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</Filter>
				)}
				{decision !== "accept" && (
					<label className="field" htmlFor="review-reason">
						<span>Lý do sửa</span>
						<Input
							id="review-reason"
							name="reason"
							maxLength={256}
							pattern=".*\S.*"
							title="Nhập lý do sửa"
							required
						/>
					</label>
				)}
				<Button type="submit" disabled={save.isPending}>
					<ClipboardCheck size={16} />{" "}
					{save.isPending ? "Đang lưu…" : "Lưu xác nhận"}
				</Button>
			</form>
			{save.isError && <ErrorPanel error={save.error} />}
			{session.reviews.length > 0 && (
				<ol className="review-history" aria-label="Lịch sử duyệt">
					{session.reviews.toReversed().map((review) => (
						<ReviewRecord key={review.id} review={review} />
					))}
				</ol>
			)}
		</section>
	);
}

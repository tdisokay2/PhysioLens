import type { Compensation } from "./pose-adapter";

export type Side = "left" | "right";
export type Status = "in_progress" | "completed" | "cancelled";
export type Source = "mock" | "camera";

export type MeasureType = "active" | "passive";
export type Classification = "normal" | "suspected" | "limited";
export type SafetyKind = "pain" | "limit_exceeded" | "user_stop";
export type ReviewReason =
	| SafetyKind
	| "compensation"
	| "near_threshold"
	| "low_confidence"
	| "no_valid_angle";
export type SafetyEventInput = {
	kind: SafetyKind;
	angle_deg: number | null;
	timestamp_ms: number | null;
};
export type SafetyEvent = SafetyEventInput & { id: number; created_at: string };
export type ReviewInput =
	| { decision: "accept"; override_reason?: string }
	| {
			decision: "override_angle";
			override_angle_deg: number;
			override_reason: string;
	  }
	| {
			decision: "override_class";
			override_class: Classification;
			override_reason: string;
	  };
export type DoctorReview = {
	id: number;
	decision: ReviewInput["decision"];
	override_reason: string | null;
	original_angle_deg: number | null;
	original_classification: Classification | null;
	final_angle_deg: number | null;
	final_classification: Classification | null;
	created_at: string;
};

export type PatientInput = {
	patient_code: string;
	display_name: string;
	age: number | null;
	affected_side: Side;
	is_synthetic: true;
};
export type Patient = PatientInput & {
	id: number;
	created_at: string;
	updated_at: string;
};
export type Exercise = {
	id: number;
	exercise_code: string;
	name: string;
	joint: "elbow" | "shoulder";
	movement_type: "flexion" | "extension" | "abduction";
	available_for_measurement: boolean;
	description: string | null;
	created_at: string;
};
export type SessionInput = {
	patient_id: number;
	exercise_id: number;
	side: Side;
	measurement_source: Source;
	measure_type: MeasureType | null;
	safety_limit_deg: number | null;
};
export type Session = SessionInput & {
	id: number;
	/** Set when the session was done at home under an exercise plan. */
	plan_id: number | null;
	started_at: string;
	ended_at: string | null;
	status: Status;
	repetitions: number;
	min_angle_deg: number | null;
	max_angle_deg: number | null;
	rom_deg: number | null;
	is_synthetic: boolean;
	pain_reported: boolean | null;
	confidence_score: number | null;
	compensation_detected: Compensation[] | null;
	compensated_repetitions: number | null;
	assessed_angle_deg: number | null;
	classification: Classification | null;
	review_reasons: ReviewReason[] | null;
	rule_version: string | null;
	needs_review: boolean;
	safety_events: SafetyEvent[];
	reviews: DoctorReview[];
	created_at: string;
	updated_at: string;
};
export type PlanState = "active" | "completed" | "expired" | "stopped";
type Prescription = {
	side: Side;
	target_angle_deg: number;
	safety_limit_deg: number | null;
	repetitions: number;
	sessions_per_week: number;
	total_sessions: number;
};
export type PlanInput = Prescription & {
	patient_id: number;
	exercise_id: number;
};
export type HomePlan = Prescription & {
	exercise: Exercise;
	state: PlanState;
	/** A session raised an alert that no doctor has reviewed yet. */
	on_hold: boolean;
	expires_at: string;
	progress: {
		done: number;
		full: number;
		expected: number;
		last_7_days: number;
		last_session_at: string | null;
		best_angle_deg: number | null;
	};
};
export type Plan = HomePlan & {
	id: number;
	patient_id: number;
	token: string;
	stopped_at: string | null;
	created_at: string;
};
export type MeasurementInput = {
	timestamp_ms: number;
	angle_deg: number | null;
	rom_deg: number | null;
	repetitions: number;
	measurement_valid: boolean;
	invalid_reason: string | null;
	is_synthetic: boolean;
	confidence: number | null;
	plane_offset_deg: number | null;
	trunk_lean_deg: number | null;
	compensation: Compensation | null;
};

export type HomeSession = Pick<
	Session,
	| "id"
	| "status"
	| "safety_limit_deg"
	| "repetitions"
	| "assessed_angle_deg"
	| "needs_review"
>;
export type Measurement = MeasurementInput & {
	id: number;
	session_id: number;
	created_at: string;
};
export type DashboardCounts = {
	patients: number;
	exercises: number;
	sessions: number;
	completed_sessions: number;
	measurements: number;
};

export const sideLabel: Record<Side, string> = { left: "Trái", right: "Phải" };
export const statusLabel: Record<Status, string> = {
	completed: "Hoàn tất",
	in_progress: "Đang diễn ra",
	cancelled: "Đã hủy",
};
export const sourceLabel: Record<Source, string> = {
	mock: "Mô phỏng",
	camera: "Camera",
};
export const measureTypeLabel: Record<MeasureType, string> = {
	active: "Chủ động",
	passive: "Thụ động",
};
export const classificationLabel: Record<Classification, string> = {
	normal: "Bình thường",
	suspected: "Nghi ngờ hạn chế",
	limited: "Hạn chế",
};
export const compensationLabel: Record<Compensation, string> = {
	none: "Không phát hiện",
	trunk_lean: "Nghiêng thân",
	shoulder_hike: "Nhún vai",
	back_arch: "Ưỡn lưng",
};
export const planStateLabel: Record<PlanState, string> = {
	active: "Đang áp dụng",
	completed: "Đã đủ số buổi",
	expired: "Hết hạn",
	stopped: "Đã dừng",
};
export const safetyStopLabel: Record<SafetyKind, string> = {
	pain: "Đã dừng vì người bệnh báo đau.",
	limit_exceeded: "Đã dừng vì góc vượt giới hạn an toàn.",
	user_stop: "Đã dừng khẩn cấp.",
};
export const reviewReasonLabel: Record<ReviewReason, string> = {
	pain: "Người bệnh báo đau",
	limit_exceeded: "Vượt giới hạn an toàn",
	user_stop: "Người bệnh dừng khẩn cấp",
	compensation: "Có cử động bù trừ",
	near_threshold: "Góc sát ngưỡng phân loại (±5°)",
	low_confidence: "Độ tin cậy thấp",
	no_valid_angle: "Không có góc hợp lệ",
};
const movementLabel = {
	elbow: { flexion: "Gập khuỷu tay", extension: "Duỗi khuỷu tay" },
	shoulder: { flexion: "Gấp vai", abduction: "Dạng vai" },
};
export const exerciseLabel = (exercise?: Exercise) =>
	exercise
		? ((movementLabel[exercise.joint] as Record<string, string>)[
				exercise.movement_type
			] ?? exercise.name)
		: "—";
/** Elbow extension is judged by the flexion that remains. */
export const smallerIsBetter = (exercise?: Exercise) =>
	exercise?.movement_type === "extension";
export const jointLabel = (exercise?: Exercise) =>
	exercise?.joint === "shoulder" ? "vai" : "khuỷu tay";
/** The latest decision wins. The draft stays available in the same review. */
export function finalResult(session: Session) {
	const review = session.reviews.at(-1);
	return review
		? {
				angle: review.final_angle_deg,
				classification: review.final_classification,
			}
		: {
				angle: session.assessed_angle_deg,
				classification: session.classification,
			};
}
/** Compensated angles overstate the joint, so the ROM ignores them. */
export const countsTowardsROM = (sample: {
	compensation?: Compensation | null;
}) => !sample.compensation || sample.compensation === "none";

const locale = "vi-VN";
export const vietnamTimeLabel = "Giờ VN (UTC+7)";
const timeZone = "Asia/Ho_Chi_Minh";
const numeric = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const localDateTime = new Intl.DateTimeFormat(locale, {
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	timeZone,
	hourCycle: "h23",
});
export const number = (n: number | null) =>
	n === null ? "—" : numeric.format(n);
export const angle = (n: number | null) => (n === null ? "—" : `${number(n)}°`);
function dateParts(value: string) {
	return Object.fromEntries(
		localDateTime
			.formatToParts(new Date(value))
			.map(({ type, value: part }) => [type, part]),
	);
}

export function localDay(value: string) {
	const { year, month, day } = dateParts(value);
	return `${year}-${month}-${day}`;
}

export const calendarDateLabel = (day: string) =>
	day.split("-").reverse().join("/");
export const dateLabel = (value: string) => calendarDateLabel(localDay(value));
export function dateTime(value: string | null) {
	if (!value) return "—";
	const { day, month, year, hour, minute } = dateParts(value);
	return `${day}/${month}/${year} ${hour}:${minute}`;
}

export function inLocalDayRange(timestamp: string, from: string, to: string) {
	const day = localDay(timestamp);
	return (!from || day >= from) && (!to || day <= to);
}

export function dailyActivity(timestamps: string[], length = 14) {
	const counts = new Map<string, number>();
	let latest = "";
	for (const timestamp of timestamps) {
		const day = localDay(timestamp);
		counts.set(day, (counts.get(day) ?? 0) + 1);
		if (day > latest) latest = day;
	}
	if (!latest) return [];
	// Walk calendar labels, not timestamps in the original observation timezone.
	const calendarAnchor = Date.parse(`${latest}T00:00:00Z`);
	return Array.from({ length }, (_, index) => {
		const day = new Date(calendarAnchor - (length - 1 - index) * 86400000)
			.toISOString()
			.slice(0, 10);
		return { day, count: counts.get(day) ?? 0 };
	});
}
export const sessionDuration = (session: Session) =>
	session.ended_at
		? Date.parse(session.ended_at) - Date.parse(session.started_at)
		: null;

export function measurementDuration(
	samples: Pick<MeasurementInput, "timestamp_ms">[],
) {
	let latest: number | null = null;
	for (const sample of samples)
		latest = Math.max(latest ?? 0, sample.timestamp_ms);
	return latest;
}

export function observedROM(samples: MeasurementInput[]) {
	let minimum: number | null = null;
	let maximum: number | null = null;
	for (const sample of samples) {
		const { angle_deg: angle, measurement_valid: valid } = sample;
		if (!valid || angle === null || !countsTowardsROM(sample)) continue;
		minimum = Math.min(minimum ?? angle, angle);
		maximum = Math.max(maximum ?? angle, angle);
	}
	return minimum === null || maximum === null ? null : maximum - minimum;
}
export function elapsed(ms: number | null, fractional = false) {
	if (ms === null) return "—";
	const tenths = fractional ? Math.max(0, Math.round(ms / 100)) : 0;
	const seconds = fractional
		? Math.floor(tenths / 10)
		: Math.max(0, Math.floor(ms / 1000));
	const fraction = tenths % 10;
	return `${Math.floor(seconds / 60)
		.toString()
		.padStart(
			2,
			"0",
		)}:${(seconds % 60).toString().padStart(2, "0")}${fraction ? `,${fraction}` : ""}`;
}

export const recentFirst = (a: Session, b: Session) =>
	Date.parse(b.started_at) - Date.parse(a.started_at) || b.id - a.id;
export const nameMatches = (patient: Patient, term: string) => {
	const fold = (value: string) =>
		value
			.toLowerCase()
			.normalize("NFD")
			.replace(/\p{Diacritic}/gu, "")
			.replace(/đ/g, "d");
	return fold(`${patient.display_name} ${patient.patient_code}`).includes(
		fold(term.trim()),
	);
};
export const timelinePoints = (samples: MeasurementInput[]) =>
	samples.map((sample) => ({
		ms: sample.timestamp_ms,
		angle: sample.measurement_valid ? sample.angle_deg : null,
		invalid: !sample.measurement_valid,
	}));
export const initials = (name: string) =>
	name
		.trim()
		.split(/\s+/)
		.slice(-2)
		.map((word) => word[0])
		.join("")
		.toUpperCase();

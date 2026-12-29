export type Side = "left" | "right";
export type Status = "in_progress" | "completed" | "cancelled";
export type Source = "mock" | "camera";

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
	joint: "elbow";
	movement_type: "flexion" | "extension";
	description: string | null;
	created_at: string;
};
export type SessionInput = {
	patient_id: number;
	exercise_id: number;
	side: Side;
	measurement_source: Source;
};
export type Session = SessionInput & {
	id: number;
	started_at: string;
	ended_at: string | null;
	status: Status;
	repetitions: number;
	min_angle_deg: number | null;
	max_angle_deg: number | null;
	rom_deg: number | null;
	is_synthetic: boolean;
	created_at: string;
	updated_at: string;
};
export type MeasurementInput = {
	timestamp_ms: number;
	angle_deg: number | null;
	rom_deg: number | null;
	repetitions: number;
	measurement_valid: boolean;
	invalid_reason: string | null;
	is_synthetic: boolean;
};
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
export const exerciseLabel = (exercise?: Exercise) =>
	exercise
		? exercise.movement_type === "flexion"
			? "Gập khuỷu tay"
			: "Duỗi khuỷu tay"
		: "—";

const locale = "vi-VN";
const numeric = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat(locale, {
	day: "2-digit",
	month: "2-digit",
	timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat(locale, {
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "UTC",
	hourCycle: "h23",
});
export const number = (n: number | null) =>
	n === null ? "—" : numeric.format(n);
export const angle = (n: number | null) => (n === null ? "—" : `${number(n)}°`);
export const utcDate = (value: string) =>
	new Date(value).toISOString().slice(0, 10);
export const dateLabel = (value: string) => shortDate.format(new Date(value));
export const dateTime = (value: string | null) =>
	value ? `${fullDate.format(new Date(value))} UTC` : "—";
export const sessionDuration = (session: Session) =>
	session.ended_at
		? Date.parse(session.ended_at) - Date.parse(session.started_at)
		: null;
export function elapsed(ms: number | null) {
	if (ms === null) return "—";
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(seconds / 60)
		.toString()
		.padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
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
export const timelinePoints = (samples: Measurement[]) =>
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

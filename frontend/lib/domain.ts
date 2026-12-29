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
	for (const { angle_deg: angle, measurement_valid: valid } of samples) {
		if (!valid || angle === null) continue;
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

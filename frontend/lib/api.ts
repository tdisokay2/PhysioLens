import type {
	DashboardCounts,
	Exercise,
	Measurement,
	MeasurementInput,
	Patient,
	PatientInput,
	ReviewInput,
	SafetyEventInput,
	Session,
	SessionInput,
} from "./domain";

export class ApiError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`/api/v1${path}`, {
			...init,
			headers: init?.body ? { "Content-Type": "application/json" } : undefined,
			signal: init?.signal ?? AbortSignal.timeout(10000),
			cache: "no-store",
		});
	} catch {
		throw new ApiError(
			0,
			"Mất kết nối hoặc yêu cầu quá thời gian. Hãy kiểm tra kết nối.",
		);
	}
	if (!response.ok) {
		const messages: Record<number, string> = {
			404: "Không tìm thấy bản ghi.",
			409: "Bản ghi đã tồn tại hoặc trạng thái vừa thay đổi.",
			422: "Dữ liệu gửi lên không hợp lệ. Hãy kiểm tra thông tin và thời điểm ghi.",
		};
		throw new ApiError(
			response.status,
			messages[response.status] ??
				"Máy chủ tạm thời không phản hồi. Hãy thử lại.",
		);
	}
	try {
		return (await response.json()) as T;
	} catch {
		throw new ApiError(
			response.status,
			"Máy chủ trả về dữ liệu không đọc được.",
		);
	}
}

const mutate = <T>(path: string, method: "POST" | "PATCH", data: unknown) =>
	request<T>(path, { method, body: JSON.stringify(data) });

export const api = {
	counts: () => request<DashboardCounts>("/dashboard/counts"),
	patients: () => request<Patient[]>("/patients"),
	patient: (id: number) => request<Patient>(`/patients/${id}`),
	createPatient: (input: PatientInput) =>
		mutate<Patient>("/patients", "POST", input),
	exercises: () => request<Exercise[]>("/exercises"),
	sessions: (patient?: number) =>
		request<Session[]>(
			patient ? `/sessions?patient_id=${patient}` : "/sessions",
		),
	session: (id: number) => request<Session>(`/sessions/${id}`),
	measurements: (id: number) =>
		request<Measurement[]>(`/sessions/${id}/measurements`),
	preview: (exercise: number) =>
		mutate<MeasurementInput[]>("/mock/measurements", "POST", {
			exercise_id: exercise,
		}),
	start: (input: SessionInput) => mutate<Session>("/sessions", "POST", input),
	save: (id: number, sample: MeasurementInput) =>
		mutate<Measurement>(`/sessions/${id}/measurements`, "POST", sample),
	saveAll: (id: number, measurements: MeasurementInput[]) =>
		mutate<Measurement[]>(`/sessions/${id}/measurements/batch`, "POST", {
			measurements,
		}),
	complete: (id: number, pain?: boolean) =>
		mutate<Session>(`/sessions/${id}/complete`, "PATCH", {
			pain_reported: pain,
		}),
	reportSafety: (id: number, event: SafetyEventInput) =>
		mutate<Session>(`/sessions/${id}/safety-events`, "POST", event),
	review: (id: number, review: ReviewInput) =>
		mutate<Session>(`/sessions/${id}/reviews`, "POST", review),
};

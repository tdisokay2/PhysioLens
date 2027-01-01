import { queryOptions } from "@tanstack/react-query";
import { ApiError, api } from "./api";

export const countsQuery = () =>
	queryOptions({ queryKey: ["counts"], queryFn: api.counts });
export const patientsQuery = () =>
	queryOptions({ queryKey: ["patients"], queryFn: api.patients });
export const exercisesQuery = () =>
	queryOptions({ queryKey: ["exercises"], queryFn: api.exercises });
export const sessionsQuery = (patient?: number) =>
	queryOptions({
		queryKey: ["sessions", patient ?? "all"],
		queryFn: () => api.sessions(patient),
	});
export const patientQuery = (id: number) =>
	queryOptions({ queryKey: ["patients", id], queryFn: () => api.patient(id) });
export const sessionQuery = (id: number) =>
	queryOptions({
		queryKey: ["sessions", "detail", id],
		queryFn: () => api.session(id),
	});
export const measurementsQuery = (id: number) =>
	queryOptions({
		queryKey: ["measurements", id],
		queryFn: () => api.measurements(id),
	});
export const plansQuery = (patient: number) =>
	queryOptions({
		queryKey: ["plans", patient],
		queryFn: () => api.plans(patient),
	});
export const homePlanQuery = (token: string) =>
	queryOptions({
		queryKey: ["home", token],
		queryFn: () => api.homePlan(token),
		retry: (count, error) =>
			!(error instanceof ApiError && [404, 410].includes(error.status)) &&
			count < 3,
	});

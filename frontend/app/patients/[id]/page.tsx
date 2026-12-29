import { notFound } from "next/navigation";
import { PatientDetail } from "@/features/patient-detail";

export default async function PatientPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const value = Number(id);
	if (!/^\d+$/.test(id) || !Number.isSafeInteger(value) || value < 1)
		notFound();
	return <PatientDetail id={value} />;
}

import { Live } from "@/features/live";

export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ patient?: string; recover?: string }>;
}) {
	const { patient, recover } = await searchParams;
	const id = (value?: string) => {
		const parsed = Number(value);
		return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
	};
	return (
		<Live
			key={`${patient}-${recover}`}
			patientId={id(patient)}
			recover={id(recover)}
		/>
	);
}

import { notFound } from "next/navigation";
import { SessionDetail } from "@/features/session-detail";

export default async function SessionPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const value = Number(id);
	if (!/^\d+$/.test(id) || !Number.isSafeInteger(value) || value < 1)
		notFound();
	return <SessionDetail id={value} />;
}

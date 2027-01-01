import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeExercise } from "@/features/home-exercise";

export const metadata: Metadata = { title: "Bài tập tại nhà · PhysioLens" };

export default async function HomePage({
	params,
}: {
	params: Promise<{ token: string }>;
}) {
	const { token } = await params;
	if (!/^[\w-]{32}$/.test(token)) notFound();
	return <HomeExercise key={token} token={token} />;
}

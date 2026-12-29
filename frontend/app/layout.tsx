import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import { GeistMono } from "geist/font/mono";
import { Providers } from "@/components/layout/providers";
import { Shell } from "@/components/layout/shell";
import "./globals.css";

export const metadata: Metadata = {
	title: "PhysioLens (E08)",
	description: "Prototype nghiên cứu theo dõi tầm vận động khớp bằng camera.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="vi" className={GeistMono.variable}>
			<body>
				<Providers>
					<Shell>{children}</Shell>
				</Providers>
			</body>
		</html>
	);
}

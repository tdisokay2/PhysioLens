import type { NextConfig } from "next";

const origin = (
	process.env.PHYSIOLENS_BACKEND_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");
const config: NextConfig = {
	devIndicators: false,
	async headers() {
		// MediaPipe posts usage metrics to Google. Only this origin may be contacted.
		return [
			{
				source: "/:path*",
				headers: [
					{ key: "Content-Security-Policy", value: "connect-src 'self'" },
				],
			},
			{
				// About 20 MB in total: keep it in the browser for a day.
				source: "/mediapipe/:path*",
				headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
			},
		];
	},
	async rewrites() {
		return [
			{ source: "/api/v1/:path*", destination: `${origin}/api/v1/:path*` },
		];
	},
};

export default config;

import type { NextConfig } from "next";

const origin = (
	process.env.PHYSIOLENS_BACKEND_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");
const config: NextConfig = {
	devIndicators: false,
	async rewrites() {
		return [
			{ source: "/api/v1/:path*", destination: `${origin}/api/v1/:path*` },
		];
	},
};

export default config;

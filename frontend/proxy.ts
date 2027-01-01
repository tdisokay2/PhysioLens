import { createHash, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

const digest = (value: string) => createHash("sha256").update(value).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

// A home plan's link works without the site password: the API checks its token and limits
// it to that plan. Only these exact paths pass. Keep them in step with routers/home.py.
const HOME =
	/^\/(home\/[\w-]{32}|api\/v1\/home\/[\w-]{32}(\/sessions(\/\d+(\/(measurements(\/batch)?|safety-events|complete))?)?)?)$/;

// Asks for the site password and adds the API key on the server, so the browser never
// sees the key. Both are off locally unless their variables are set.
export function proxy(request: NextRequest) {
	const password = process.env.PHYSIOLENS_SITE_PASSWORD;
	const key = process.env.PHYSIOLENS_API_KEY;
	if (process.env.VERCEL && (!password || !key))
		return new NextResponse("Site is not configured.", {
			status: 503,
			headers: { "Cache-Control": "private, no-store" },
		});
	if (password && !HOME.test(request.nextUrl.pathname)) {
		const expected = `Basic ${Buffer.from(`physiolens:${password}`).toString("base64")}`;
		if (!same(request.headers.get("authorization") ?? "", expected))
			return new NextResponse("Cần đăng nhập để xem trang này.", {
				status: 401,
				headers: {
					"Cache-Control": "private, no-store",
					"Content-Type": "text/plain; charset=utf-8",
					"WWW-Authenticate": 'Basic realm="PhysioLens", charset="UTF-8"',
				},
			});
	}
	const headers = new Headers(request.headers);
	headers.delete("x-physiolens-key");
	const path = request.nextUrl.pathname;
	if (path === "/api/v1" || path.startsWith("/api/v1/")) {
		headers.delete("authorization");
		if (key) headers.set("x-physiolens-key", key);
	}
	const response = NextResponse.next({ request: { headers } });
	const homePath = /^\/(?:api\/v1\/)?home(?:\/|$)/.test(path);
	if (password || homePath)
		response.headers.set("Cache-Control", "private, no-store");
	if (homePath) {
		response.headers.set("Referrer-Policy", "no-referrer");
		response.headers.set("X-Robots-Tag", "noindex");
	}
	return response;
}

export const config = {
	matcher: ["/((?!_next/static/|_next/image|mediapipe/|icon.svg$).*)"],
};

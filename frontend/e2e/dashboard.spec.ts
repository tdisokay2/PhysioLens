import { expect, type Page, test } from "@playwright/test";
import { angle, observedROM } from "../lib/domain";

async function chooseAndStart(page: Page) {
	await page.goto("/sessions/new");
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 1 });
	await page.getByLabel("Chọn động tác").selectOption({ index: 1 });
	await page.getByRole("button", { name: "Bắt đầu đo" }).click();
}

test("seeded dashboard, patient charts, progressive session and persisted history", async ({
	page,
}, testInfo) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	const errors: string[] = [];
	const offsets: number[] = [];
	let starts = 0;
	let completions = 0;
	page.on("pageerror", (error) => errors.push(error.message));
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	page.on("request", (request) => {
		if (
			request.method() === "POST" &&
			request.url().endsWith("/api/v1/sessions")
		)
			starts += 1;
		if (request.method() === "PATCH" && request.url().endsWith("/complete"))
			completions += 1;
		if (
			request.method() === "POST" &&
			request.url().endsWith("/measurements") &&
			!request.url().includes("/mock/")
		)
			offsets.push(request.postDataJSON().timestamp_ms);
	});
	const reference = await page.request.get("/api/v1/dashboard/counts");
	const counts = await reference.json();
	await page.goto("/");
	await expect(
		page.getByRole("heading", { name: "Tổng quan vận động" }),
	).toBeVisible();
	await expect(page.getByTestId("metric-0").locator(".sr-only")).toHaveText(
		String(counts.patients),
	);
	await expect(page.getByTestId("metric-3").locator(".sr-only")).toHaveText(
		new Intl.NumberFormat("vi-VN").format(counts.measurements),
	);
	await expect(
		page.getByLabel("Biểu đồ số phiên hoàn tất theo ngày ở Việt Nam"),
	).toBeVisible();
	await expect(
		page.getByTestId("metric-3").locator("[aria-hidden=true]"),
	).toHaveText(new Intl.NumberFormat("vi-VN").format(counts.measurements));
	await page.screenshot({
		path: testInfo.outputPath("overview-desktop.png"),
		animations: "disabled",
	});
	await page
		.getByRole("link", { name: "Hồ sơ bệnh nhân", exact: true })
		.click();
	await page.getByLabel("Tìm hồ sơ").fill("improving 001");
	await expect(page.getByRole("row")).toHaveCount(2);
	await page
		.getByRole("link", { name: "Demo Improving 001", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Tiến trình vận động" }),
	).toBeVisible();
	await expect(
		page.getByLabel("Tầm vận động (°)", { exact: true }),
	).toBeVisible();
	await page.getByRole("tab", { name: "Số lần lặp" }).click();
	await expect(
		page.getByRole("region", { name: "Số lần lặp", exact: true }),
	).toBeVisible();

	await page.getByRole("link", { name: "Bắt đầu phiên đo" }).click();
	await expect(page.getByLabel("Chọn bệnh nhân")).not.toHaveValue("");
	await page.getByLabel("Chọn động tác").selectOption({ index: 1 });
	const source = page.getByLabel("Nguồn đo");
	await expect(source).toHaveValue("mock");
	await page.getByRole("button", { name: "Bắt đầu đo" }).dblclick();
	await expect(source).toBeDisabled();
	await expect(page.getByTestId("saved-count")).toHaveText(
		/^([2-9]|[1-9][0-9]+)$/,
	);
	const invalid = await page.waitForResponse(
		async (response) =>
			response.request().method() === "POST" &&
			/\/sessions\/\d+\/measurements$/.test(response.url()) &&
			response.ok() &&
			!(await response.json()).measurement_valid,
	);
	expect((await invalid.json()).angle_deg).toBeNull();
	const elbowX = await page.getByTestId("upper-arm").getAttribute("x2");
	const elbowY = await page.getByTestId("upper-arm").getAttribute("y2");
	expect(elbowX).not.toBeNull();
	expect(elbowY).not.toBeNull();
	await expect(page.getByTestId("forearm")).toHaveAttribute("x1", elbowX ?? "");
	await expect(page.getByTestId("forearm")).toHaveAttribute("y1", elbowY ?? "");
	await expect(page.getByTestId("joint-arc")).toBeVisible();
	await expect(page.getByText("CỔ TAY", { exact: true })).toBeVisible();
	await page.screenshot({
		path: testInfo.outputPath("live-monitor.png"),
		animations: "disabled",
	});
	await page.getByRole("button", { name: "Mở rộng màn hình" }).click();
	await expect
		.poll(() => page.evaluate(() => !!document.fullscreenElement))
		.toBe(true);
	await expect(
		page.getByRole("button", { name: "Dừng và hoàn tất" }),
	).toBeVisible();
	await page.screenshot({
		path: testInfo.outputPath("monitor-fullscreen.png"),
		animations: "disabled",
	});
	await page.getByRole("button", { name: "Thoát mở rộng" }).click();
	await expect
		.poll(() => page.evaluate(() => !!document.fullscreenElement))
		.toBe(false);
	await expect(
		page.getByRole("button", { name: "Hoàn tất phiên", exact: true }),
	).toBeVisible({ timeout: 20_000 });
	const liveRom = await page.getByTestId("observed-rom").innerText();
	await page
		.getByRole("button", { name: "Hoàn tất phiên", exact: true })
		.dblclick();
	await expect(
		page.getByRole("heading", { name: "Phiên đã hoàn tất" }),
	).toBeVisible();
	expect(starts).toBe(1);
	expect(completions).toBe(1);
	expect(offsets).toEqual(
		Array.from({ length: 61 }, (_, index) => index * 200),
	);
	const detailsLink = page.getByRole("link", {
		name: "Mở dòng thời gian đã lưu",
	});
	const detailPath = await detailsLink.getAttribute("href");
	if (!detailPath) throw new Error("Missing session link");
	const saved = await (await page.request.get(`/api/v1${detailPath}`)).json();
	expect(saved.status).toBe("completed");
	expect(saved.measurement_source).toBe("mock");
	expect(saved.is_synthetic).toBe(true);
	const persistedSamples = await (
		await page.request.get(`/api/v1${detailPath}/measurements`)
	).json();
	expect(saved.rom_deg).toBe(observedROM(persistedSamples));
	expect(angle(saved.rom_deg)).toBe(liveRom);
	const summary = page.locator(".completion-panel");
	await expect(
		summary.getByText("ROM đã lưu").locator("..").locator("dd"),
	).toHaveText(liveRom);
	await expect(
		summary.getByText("Thời lượng đo").locator("..").locator("dd"),
	).toHaveText("00:12");
	expect(saved.repetitions).toBe(3);

	await page
		.getByRole("link", { name: "Lịch sử phiên đo", exact: true })
		.click();
	await page
		.getByRole("table")
		.getByRole("link", { name: `#${saved.id}`, exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: `Phiên đo #${saved.id}` }),
	).toBeVisible();
	await expect(page.getByText("6 mẫu mất theo dõi")).toBeVisible();
	await expect(page.getByText("55 mẫu hợp lệ")).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Dòng thời gian góc khuỷu tay" }),
	).toBeVisible();
	expect(errors).toEqual([]);
});

test("expanded fallback preserves playback and fractional measurement duration", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.addInitScript(() => {
		Object.defineProperty(document, "fullscreenEnabled", { value: false });
	});
	let starts = 0;
	const offsets: number[] = [];
	page.on("request", (request) => {
		if (request.method() !== "POST") return;
		if (request.url().endsWith("/api/v1/sessions")) starts++;
		if (/\/sessions\/\d+\/measurements$/.test(request.url()))
			offsets.push(request.postDataJSON().timestamp_ms);
	});
	const valid = {
		repetitions: 1,
		is_synthetic: true,
		measurement_valid: true,
		invalid_reason: null,
		rom_deg: 0,
	};
	await page.route("**/api/v1/mock/measurements", (route) =>
		route.fulfill({
			json: [
				{ ...valid, timestamp_ms: 0, angle_deg: 0 },
				{ ...valid, timestamp_ms: 900, angle_deg: 79.345678, rom_deg: 79.35 },
				{
					...valid,
					timestamp_ms: 1200,
					angle_deg: null,
					measurement_valid: false,
					invalid_reason: "occlusion",
				},
			],
		}),
	);
	await page.goto("/sessions/new");
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 1 });
	await page.getByLabel("Chọn động tác").selectOption({ index: 1 });
	await page.getByRole("button", { name: "Mở rộng màn hình" }).click();
	await expect(page.locator(".monitor-focus")).toHaveAttribute(
		"data-mode",
		"expanded",
	);
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toBeVisible();
	await page.getByRole("button", { name: "Bắt đầu đo" }).dblclick();
	await expect(page.getByTestId("live-angle")).toHaveText("0°");
	await page.keyboard.press("Escape");
	await expect(page.locator(".monitor-focus")).toHaveAttribute(
		"data-mode",
		"normal",
	);
	await expect(
		page.getByRole("button", { name: "Mở rộng màn hình" }),
	).toBeFocused();
	await expect(page.getByTestId("live-measurement-duration")).toHaveText(
		"00:01,2",
	);
	const liveDuration = await page
		.getByTestId("live-session-duration")
		.innerText();
	expect(
		Number(liveDuration.replace("00:", "").replace(",", ".")),
	).toBeGreaterThanOrEqual(1.2);
	await expect(page.getByTestId("observed-rom")).toHaveText("79,3°");
	await expect(
		page.getByRole("img", { name: /tư thế hợp lệ gần nhất/ }),
	).toBeVisible();
	await expect(page.getByTestId("live-session-duration")).toHaveText(
		/00:0[2-9]/,
	);
	await page
		.getByRole("button", { name: "Hoàn tất phiên", exact: true })
		.dblclick();
	const summary = page.locator(".completion-panel");
	await expect(
		summary.getByText("ROM đã lưu").locator("..").locator("dd"),
	).toHaveText("79,3°");
	await expect(
		summary.getByText("Thời lượng đo").locator("..").locator("dd"),
	).toHaveText("00:01,2");
	await expect(
		summary.getByText("Thời lượng phiên").locator("..").locator("dd"),
	).not.toHaveText("00:01,2");
	expect(starts).toBe(1);
	expect(offsets).toEqual([0, 900, 1200]);
});

test("history filters sessions on the Vietnamese midnight boundary", async ({
	page,
}) => {
	const [patients, exercises] = await Promise.all([
		page.request.get("/api/v1/patients").then((response) => response.json()),
		page.request.get("/api/v1/exercises").then((response) => response.json()),
	]);
	const fixture = {
		patient_id: patients[0].id,
		exercise_id: exercises[0].id,
		side: "right",
		measurement_source: "mock",
	};
	const [before, after] = await Promise.all(
		["2026-11-29T16:59:59Z", "2026-11-29T17:00:00Z"].map((started_at) =>
			page.request
				.post("/api/v1/sessions", { data: { ...fixture, started_at } })
				.then((response) => response.json()),
		),
	);
	await page.goto("/sessions");
	await page.getByLabel("Từ ngày (giờ VN)").fill("2026-11-30");
	await page.getByLabel("Đến ngày (giờ VN)").fill("2026-11-30");
	const table = page.getByRole("table");
	const included = table
		.getByRole("row")
		.filter({ hasText: "30/11/2026 00:00" });
	await expect(
		included.getByRole("link", { name: `#${after.id}`, exact: true }),
	).toBeVisible();
	await expect(
		table.getByRole("link", { name: `#${before.id}`, exact: true }),
	).toHaveCount(0);
});

test("tablet, reduced motion, patient search, no results and synthetic creation", async ({
	page,
}, testInfo) => {
	await page.setViewportSize({ width: 768, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/patients");
	await expect(
		page.getByRole("heading", { name: "Hồ sơ bệnh nhân", exact: true }),
	).toBeVisible();
	await expect(page.getByRole("table")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.getByLabel("Tìm hồ sơ").fill("không tồn tại");
	await expect(page.getByText("Không có bản ghi phù hợp.")).toBeVisible();
	await page.getByRole("button", { name: "Tạo hồ sơ" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Mã hồ sơ").fill("BROWSER-FICTION");
	await dialog.getByLabel("Tên hiển thị").fill("Đỗ Ánh Demo");
	await dialog.getByLabel("Bên ảnh hưởng").selectOption("left");
	await dialog.getByRole("button", { name: "Lưu hồ sơ" }).click();
	await expect(dialog).not.toBeVisible();
	await page.getByLabel("Tìm hồ sơ").fill("do anh");
	const row = page.getByRole("row", { name: /Đỗ Ánh Demo/ });
	await expect(row).toContainText("Trái");
	await expect(row).toContainText("Giả lập");
	await expect(row).toContainText("—");
	await page.screenshot({
		path: testInfo.outputPath("patients-tablet.png"),
		animations: "disabled",
	});
	await page.setViewportSize({ width: 390, height: 840 });
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.getByRole("button", { name: "Tạo hồ sơ" }).focus();
	await page.keyboard.press("Enter");
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).not.toBeVisible();
	await expect(page.getByRole("button", { name: "Tạo hồ sơ" })).toBeFocused();
});

test("failed writes are reconciled before partial completion", async ({
	page,
}) => {
	let attempts = 0;
	await page.route(/\/api\/v1\/sessions\/\d+\/measurements$/, async (route) => {
		if (route.request().method() === "POST" && ++attempts === 3)
			await route.abort("failed");
		else await route.continue();
	});
	await chooseAndStart(page);
	await expect(
		page.getByRole("alert").filter({ hasText: "Không thể xử lý yêu cầu" }),
	).toContainText("Mất kết nối");
	await expect(page.getByTestId("saved-count")).toHaveText("2");
	await page.getByRole("button", { name: "Kiểm tra phiên đã lưu" }).click();
	await page
		.getByRole("button", { name: "Hoàn tất phiên", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Phiên đã hoàn tất" }),
	).toBeVisible();
	expect(attempts).toBe(3);
});

test("leaving a running session stops playback and history can recover it", async ({
	page,
}) => {
	let writes = 0;
	page.on("request", (request) => {
		if (
			request.method() === "POST" &&
			/\/sessions\/\d+\/measurements$/.test(request.url())
		)
			writes++;
	});
	await chooseAndStart(page);
	await expect(page.getByTestId("saved-count")).toHaveText(
		/^([2-9]|[1-9][0-9]+)$/,
	);
	page.once("dialog", (dialog) => void dialog.accept());
	await page
		.getByRole("link", { name: "Lịch sử phiên đo", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Lịch sử phiên đo" }),
	).toBeVisible();
	const stopped = writes;
	await page
		.getByRole("navigation", { name: "Điều hướng chính" })
		.getByRole("link", { name: "Phiên đo mới", exact: true })
		.click();
	await page.getByRole("button", { name: "Kiểm tra phiên đã lưu" }).click();
	await expect(
		page.getByRole("button", { name: "Hoàn tất phiên", exact: true }),
	).toBeVisible();
	expect(writes).toBe(stopped);
	await page
		.getByRole("button", { name: "Hoàn tất phiên", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Phiên đã hoàn tất" }),
	).toBeVisible();
});

import { expect, type Page, test } from "@playwright/test";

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
		page.getByLabel("Biểu đồ số phiên hoàn tất theo ngày UTC"),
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
	await page.getByRole("button", { name: "Bắt đầu đo" }).dblclick();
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
	await page.screenshot({
		path: testInfo.outputPath("live-monitor.png"),
		animations: "disabled",
	});
	await expect(
		page.getByRole("button", { name: "Hoàn tất phiên", exact: true }),
	).toBeVisible({ timeout: 20_000 });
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
	expect(saved.rom_deg).toBe(80);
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

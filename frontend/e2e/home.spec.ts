import { expect, type Page, test } from "@playwright/test";

test.use({
	permissions: ["clipboard-read", "clipboard-write"],
	launchOptions: {
		args: [
			"--use-fake-device-for-media-stream",
			"--use-fake-ui-for-media-stream",
		],
	},
});

async function openHome(page: Page, url: string) {
	await page.goto(url);
	await page.getByRole("button", { name: "Bật camera" }).click();
}

async function stopActiveHome(page: Page, patientId: number) {
	const exercises = await (await page.request.get("/api/v1/exercises")).json();
	const exercise = exercises.find(
		(item: { exercise_code: string }) =>
			item.exercise_code === "shoulder_flexion",
	);
	const response = await page.request.post("/api/v1/plans", {
		data: {
			patient_id: patientId,
			exercise_id: exercise.id,
			side: "right",
			target_angle_deg: 130,
			safety_limit_deg: 140,
			repetitions: 2,
			sessions_per_week: 3,
			total_sessions: 2,
		},
	});
	expect(response.status()).toBe(201);
	const plan = await response.json();
	const url = `/home/${plan.token}`;
	await openHome(page, url);
	const starting = page.waitForResponse(
		(reply) =>
			new URL(reply.url()).pathname === `/api/v1${url}/sessions` &&
			reply.request().method() === "POST",
	);
	await page.getByRole("button", { name: "Bắt đầu tập" }).click();
	const started = await starting;
	expect(started.status()).toBe(201);
	const { id } = await started.json();
	await expect(page.getByTestId("camera-saved-count")).not.toHaveText(/^0 /);
	const stopped = await page.request.post(`/api/v1/plans/${plan.id}/stop`);
	expect(stopped.ok()).toBe(true);
	page.on("dialog", (dialog) => dialog.accept());
	return { id, sessionPath: `/api/v1${url}/sessions/${id}` };
}

test("a stopped plan can recover and complete its open session after reload", async ({
	page,
}) => {
	const { id, sessionPath } = await stopActiveHome(page, 6);
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Hoàn tất buổi tập đã mở" }),
	).toBeVisible();
	await expect(page.getByRole("button", { name: "Bật camera" })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Bắt đầu tập" })).toHaveCount(
		0,
	);
	await page.getByRole("button", { name: "Mở lại buổi tập chưa xong" }).click();
	await expect(page.getByText(/^Đã tải [1-9]\d* mẫu đã lưu\./)).toBeVisible();
	const finishing = page.waitForResponse(
		(reply) =>
			new URL(reply.url()).pathname === `${sessionPath}/complete` &&
			reply.request().method() === "PATCH",
	);
	await page.getByRole("button", { name: "Không đau – hoàn tất" }).click();
	expect((await finishing).status()).toBe(200);
	await expect(page.getByText(/^Đã lưu buổi tập:/)).toBeVisible();
	const saved = await page.request.get(`/api/v1/sessions/${id}`);
	expect(await saved.json()).toMatchObject({
		status: "completed",
		pain_reported: false,
	});
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Link tập không còn hiệu lực" }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Mở lại buổi tập chưa xong" }),
	).toHaveCount(0);
});

test("an expired recovery cannot open the completion controls after reload", async ({
	page,
}) => {
	const { sessionPath } = await stopActiveHome(page, 7);
	// Backend tests pin the exact expiry time. Here the browser receives that same 410.
	await page.route(`**${sessionPath}`, (route) =>
		route.fulfill({
			status: 410,
			json: { detail: "This link is no longer in use" },
		}),
	);
	const denied = page.waitForResponse(
		(reply) =>
			new URL(reply.url()).pathname === sessionPath && reply.status() === 410,
	);
	await page.reload();
	await denied;
	await expect(
		page.getByRole("heading", { name: "Link tập không còn hiệu lực" }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Mở lại buổi tập chưa xong" }),
	).toHaveCount(0);
	await expect(page.getByRole("button", { name: /hoàn tất/ })).toHaveCount(0);
});

test("a doctor prescribes, a pain stop holds the plan and a review releases it", async ({
	page,
	context,
}, testInfo) => {
	// dashboard.spec.ts relies on the first patient.
	const legacy = await page.request.post("/api/v1/exercises", {
		data: {
			exercise_code: "smoke_home_plan_catalog",
			name: "Shoulder flexion smoke test",
			joint: "shoulder",
			movement_type: "flexion",
		},
	});
	expect(legacy.status()).toBe(201);
	await page.goto("/patients/5");
	const plans = page.getByRole("region", { name: "Bài tập tại nhà" });
	await plans.getByRole("button", { name: "Kê bài tập" }).click();
	const form = page.getByRole("dialog");
	await expect(
		form
			.getByLabel("Động tác được kê")
			.getByRole("option", { name: "Gấp vai", exact: true }),
	).toHaveCount(1);
	await form.getByLabel("Động tác được kê").selectOption({ label: "Gấp vai" });
	await form.getByLabel("Bên tập").selectOption("right");
	await form.getByLabel("Góc đích (°)").fill("150");
	await form.getByLabel("Giới hạn an toàn (°)").fill("140");
	await form.getByLabel("Số lần mỗi buổi").fill("10");
	await form.getByLabel("Số buổi mỗi tuần").fill("5");
	await form.getByLabel("Tổng số buổi").fill("10");
	await form.getByRole("button", { name: "Lưu đơn" }).click();
	await expect(form.getByText("không được lớn hơn giới hạn")).toBeVisible();
	await form.getByLabel("Góc đích (°)").fill("130");
	await form.getByRole("button", { name: "Lưu đơn" }).click();
	const plan = plans.getByRole("article", { name: "Gấp vai · Bên phải" });
	await expect(plan).toContainText("Giới hạn 140°");
	await plan.getByRole("button", { name: "Sao chép link tập" }).click();
	const link = await page.evaluate(() => navigator.clipboard.readText());
	expect(link).toMatch(/\/home\/[\w-]{32}$/);

	const patient = await context.newPage();
	const calls: string[] = [];
	patient.on("request", (request) => {
		const { pathname } = new URL(request.url());
		if (pathname.startsWith("/api/")) calls.push(pathname);
	});
	await openHome(patient, link);
	await expect(
		patient.getByRole("region", { name: "Đơn bài tập" }),
	).toContainText("140°");
	// Nothing on the page lets the patient change the prescription.
	await expect(patient.getByRole("spinbutton")).toHaveCount(0);
	await expect(patient.getByRole("navigation")).toHaveCount(0);
	const start = patient.getByRole("button", { name: "Bắt đầu tập" });
	await expect(start).toBeEnabled({ timeout: 30_000 });
	await start.click();
	await expect(patient.getByTestId("camera-saved-count")).not.toHaveText(/^0 /);
	await patient.setViewportSize({ width: 390, height: 780 });
	await patient.evaluate(() => window.scrollTo(0, 0));
	await expect(
		patient.getByRole("button", { name: "Đau – dừng ngay" }),
	).toBeInViewport({ ratio: 1 });
	await patient.screenshot({ path: testInfo.outputPath("exercising.png") });
	await patient.getByRole("button", { name: "Đau – dừng ngay" }).click();
	await expect(patient.getByText("Tạm dừng tập.")).toBeVisible();
	await patient.getByRole("button", { name: "Về đầu bài tập" }).click();
	await expect(start).toBeDisabled();
	await patient.screenshot({
		path: testInfo.outputPath("hold.png"),
		fullPage: true,
	});
	// The workspace API is out of this page's reach on a protected site.
	expect(calls.filter((path) => !path.startsWith("/api/v1/home/"))).toEqual([]);

	await page.reload();
	await expect(plan).toContainText("đang tạm dừng tập");
	await page.screenshot({
		path: testInfo.outputPath("plan.png"),
		fullPage: true,
	});
	await plan.getByRole("link", { name: "Duyệt phiên để mở lại" }).click();
	await page
		.getByRole("row", { name: /Gấp vai.*Người bệnh báo đau/ })
		.getByRole("link", { name: /^#\d+$/ })
		.click();
	await expect(page.getByText("Tập tại nhà")).toBeVisible();
	await page.getByRole("button", { name: "Lưu xác nhận" }).click();
	await expect(page.getByText("ĐÃ DUYỆT", { exact: true })).toBeVisible();
	await openHome(patient, link);
	await expect(start).toBeEnabled({ timeout: 30_000 });

	await page.goto("/patients/5");
	page.once("dialog", (dialog) => dialog.accept());
	await plan.getByRole("button", { name: "Dừng đơn" }).click();
	await expect(plan).toContainText("Đã dừng");
	await patient.goto(link);
	await expect(
		patient.getByRole("heading", { name: "Link tập không còn hiệu lực" }),
	).toBeVisible();
});

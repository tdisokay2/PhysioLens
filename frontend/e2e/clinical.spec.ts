import { expect, type Page, test } from "@playwright/test";

// dashboard.spec.ts relies on the first patient, so these sessions use another one.
async function setup(page: Page, limit?: string) {
	await page.goto("/sessions/new");
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 3 });
	await page
		.getByLabel("Chọn động tác")
		.selectOption({ label: "Gập khuỷu tay" });
	if (limit) await page.getByLabel(/Giới hạn an toàn/).fill(limit);
	await page.getByRole("button", { name: "Bắt đầu đo" }).click();
}
async function savedSession(page: Page) {
	const href = await page
		.getByRole("link", { name: "Xem phiên đã lưu" })
		.getAttribute("href");
	return (await page.request.get(`/api/v1${href}`)).json();
}

test("a pain stop alerts the doctor, who corrects the draft", async ({
	page,
}, testInfo) => {
	await setup(page);
	await expect(page.getByTestId("saved-count")).toHaveText(/^[3-9]|\d\d$/);
	// The first alert is lost. It must be sent again before the session closes.
	let attempts = 0;
	await page.route("**/safety-events", (route) =>
		++attempts === 1 ? route.abort("failed") : route.continue(),
	);
	await page.getByRole("button", { name: "Báo đau – dừng ngay" }).click();
	await expect(
		page.getByRole("button", { name: "Báo đau – dừng ngay" }),
	).toHaveCount(0);
	await page.getByRole("button", { name: "Kiểm tra phiên đã lưu" }).click();
	await page
		.getByRole("button", { name: "Hoàn tất phiên", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Phiên đã hoàn tất" }),
	).toBeVisible();
	await expect(page.getByText("Phiên đã vào danh sách chờ")).toBeVisible();
	expect(attempts).toBe(2);
	const session = await savedSession(page);
	expect(session).toMatchObject({ pain_reported: true, needs_review: true });
	expect(session.safety_events).toHaveLength(1);

	await page.getByRole("link", { name: /^Chờ bác sĩ/ }).click();
	const row = page.getByRole("row", { name: new RegExp(`#${session.id} `) });
	await expect(row).toContainText("Người bệnh báo đau");
	await page.screenshot({
		path: testInfo.outputPath("queue.png"),
		fullPage: true,
	});
	await row.getByRole("link", { name: `#${session.id}`, exact: true }).click();
	await expect(page.getByText("BẢN NHÁP – CHỜ DUYỆT")).toBeVisible();
	await page.getByLabel("Quyết định").selectOption("override_angle");
	await page.getByLabel("Góc đúng (°)").fill("140");
	await page.getByLabel("Lý do sửa").fill("Đo lại bằng thước");
	await page.getByRole("button", { name: "Lưu xác nhận" }).click();
	await expect(page.getByText("ĐÃ DUYỆT", { exact: true })).toBeVisible();
	const history = page.getByRole("list", { name: "Lịch sử duyệt" });
	await expect(history).toContainText("Kết luận: 140° · Bình thường");
	await expect(history).toContainText("Bản nháp:");
	await page.screenshot({
		path: testInfo.outputPath("review.png"),
		fullPage: true,
	});
	await page.getByRole("link", { name: /^Chờ bác sĩ/ }).click();
	await expect(row).toHaveCount(0);
});

test("crossing the safety limit stops the session by itself", async ({
	page,
}, testInfo) => {
	await setup(page, "60");
	await expect(
		page.getByText("Đã dừng vì góc vượt giới hạn an toàn."),
	).toBeVisible({ timeout: 10_000 });
	await expect(
		page.getByRole("heading", { name: "Phiên đã hoàn tất" }),
	).toBeVisible();
	await page.screenshot({
		path: testInfo.outputPath("limit.png"),
		fullPage: true,
	});
	const session = await savedSession(page);
	expect(session.review_reasons).toContain("limit_exceeded");
	expect(session.safety_events[0].angle_deg).toBeGreaterThan(60);
	// The 12 s playback ended early, at the first angle above the limit.
	expect(session.max_angle_deg).toBe(session.safety_events[0].angle_deg);
});

test("reporting pain from the measurement form alerts the review queue before completion", async ({
	page,
}) => {
	await setup(page);
	const link = page.getByRole("link", { name: "Xem phiên đã lưu" });
	const href = await link.getAttribute("href");
	expect(href).toMatch(/^\/sessions\/\d+$/);
	const id = href?.split("/").at(-1);
	await page.route("**/complete", (route) => route.abort("failed"));
	await page.getByLabel("Đau khi đo").selectOption("true");
	await expect(page.getByText("Đã dừng vì người bệnh báo đau.")).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Kiểm tra phiên đã lưu" }),
	).toBeVisible();

	const session = await (await page.request.get(`/api/v1${href}`)).json();
	expect(session).toMatchObject({
		status: "in_progress",
		pain_reported: true,
		needs_review: true,
		review_reasons: ["pain"],
	});
	await page.goto("/reviews");
	const row = page.getByRole("row", { name: new RegExp(`#${id} `) });
	await expect(row).toContainText("Người bệnh báo đau");
	await row.getByRole("link", { name: `#${id}`, exact: true }).click();
	await expect(
		page.getByText("Cảnh báo an toàn", { exact: true }),
	).toBeVisible();
});

test("the shoulder is offered for the camera only and a bad limit is refused", async ({
	page,
}) => {
	await page.goto("/sessions/new");
	const options = page.getByLabel("Chọn động tác").getByRole("option");
	await expect(options).toHaveText([
		"Chọn động tác đo",
		"Gập khuỷu tay",
		"Duỗi khuỷu tay",
	]);
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 3 });
	await page.getByLabel("Chọn động tác").selectOption({ index: 1 });
	await page.getByLabel(/Giới hạn an toàn/).fill("200");
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toBeDisabled();
	await page.getByLabel("Nguồn đo").selectOption("camera");
	await expect(options).toHaveText([
		"Chọn động tác đo",
		"Gập khuỷu tay",
		"Duỗi khuỷu tay",
		"Gấp vai",
		"Dạng vai",
	]);
});

test("legacy exercise is excluded from new sessions and stays readable in history", async ({
	page,
}) => {
	const legacy = await page.request.post("/api/v1/exercises", {
		data: {
			exercise_code: "smoke_elbow_flexion_e6508f49",
			name: "Elbow flexion",
			joint: "elbow",
			movement_type: "flexion",
		},
	});
	expect(legacy.status()).toBe(201);
	const { id: exerciseId } = await legacy.json();
	const patients = await (await page.request.get("/api/v1/patients")).json();
	const { id: patientId } = patients[3];
	const historical = await page.request.post("/api/v1/sessions", {
		data: {
			exercise_id: exerciseId,
			patient_id: patientId,
			side: "right",
			measurement_source: "mock",
		},
	});
	expect(historical.status()).toBe(201);
	const { id: sessionId } = await historical.json();
	const completed = await page.request.patch(
		`/api/v1/sessions/${sessionId}/complete`,
	);
	expect(completed.ok()).toBe(true);

	await page.goto(`/sessions/new?patient=${patientId}`);
	const selector = page.getByLabel("Chọn động tác");
	const flexion = selector.getByRole("option", {
		name: "Gập khuỷu tay",
		exact: true,
	});
	await expect(flexion).toHaveCount(1);
	await expect(flexion).not.toHaveAttribute("value", String(exerciseId));
	await page.getByLabel("Nguồn đo").selectOption("camera");
	await expect(selector.getByRole("option")).toHaveCount(5);
	await expect(flexion).toHaveCount(1);
	await expect(flexion).not.toHaveAttribute("value", String(exerciseId));

	await page.goto("/sessions");
	await page
		.getByRole("combobox", { name: "Động tác", exact: true })
		.selectOption(String(exerciseId));
	await page.getByRole("link", { name: `#${sessionId}`, exact: true }).click();
	await expect(
		page.getByRole("heading", { name: `Phiên đo #${sessionId}` }),
	).toBeVisible();
	await expect(
		page.getByText("Gập khuỷu tay · Bên phải", { exact: true }),
	).toBeVisible();
});

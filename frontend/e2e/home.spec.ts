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

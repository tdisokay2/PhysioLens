import { expect, test } from "@playwright/test";

// Needs a real person, so it only runs with a local recording of elbow curls:
//   ffmpeg -i curls.mp4 -an -vf scale=1280:-2 -q:v 3 curls.mjpeg
//   PHYSIOLENS_POSE_VIDEO=/path/curls.mjpeg npx playwright test pose-video
const recording = process.env.PHYSIOLENS_POSE_VIDEO;
const side = process.env.PHYSIOLENS_POSE_SIDE === "left" ? "left" : "right";

test.skip(!recording, "PHYSIOLENS_POSE_VIDEO is not set");
test.use({
	launchOptions: {
		args: [
			"--use-fake-device-for-media-stream",
			"--use-fake-ui-for-media-stream",
			`--use-file-for-fake-video-capture=${recording}`,
		],
	},
});

test("measures a real arm and the server summary matches the saved samples", async ({
	page,
}, testInfo) => {
	await page.goto("/sessions/new");
	await page.getByLabel("Nguồn đo").selectOption("camera");
	await page.getByRole("button", { name: "Bật camera" }).click();
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 2 });
	await page
		.getByLabel("Chọn động tác")
		.selectOption({ label: "Gập khuỷu tay" });
	await page.getByLabel("Bên đo").selectOption(side);
	const start = page.getByRole("button", { name: "Bắt đầu đo" });
	await expect(start).toBeEnabled({ timeout: 30_000 });
	await start.click();
	await page.waitForTimeout(14_000);
	const speed = await page.getByTestId("engine-speed").innerText();
	await page.screenshot({ path: testInfo.outputPath("measuring.png") });
	await page.getByRole("button", { name: "Dừng và hoàn tất" }).click();
	await expect(page.getByText("Phiên đã hoàn tất")).toBeVisible();
	const href = await page
		.getByRole("link", { name: "Xem phiên đã lưu" })
		.getAttribute("href");
	const url = `/api/v1${href}`;
	const session = await (await page.request.get(url)).json();
	const samples: {
		angle_deg: number | null;
		repetitions: number;
		measurement_valid: boolean;
		compensation: string | null;
	}[] = await (await page.request.get(`${url}/measurements`)).json();
	const accepted = samples.filter((sample) => sample.measurement_valid);
	const angles = accepted.flatMap((sample) =>
		sample.angle_deg !== null &&
		(sample.compensation === null || sample.compensation === "none")
			? [sample.angle_deg]
			: [],
	);
	console.log(
		JSON.stringify({
			speed,
			samples: samples.length,
			valid: angles.length,
			rom: session.rom_deg,
			repetitions: session.repetitions,
		}),
	);
	expect(angles.length).toBeGreaterThan(samples.length / 2);
	expect(session.rom_deg).toBeCloseTo(
		Math.max(...angles) - Math.min(...angles),
		6,
	);
	expect(session.rom_deg).toBeGreaterThan(40);
	expect(session.repetitions).toBeGreaterThan(0);
	expect(session.repetitions).toBe(
		Math.max(...accepted.map((s) => s.repetitions)),
	);
	for (const sample of samples.filter((sample) => !sample.measurement_valid))
		expect(sample.angle_deg).toBeNull();
});

test("a home session stops by itself at the prescribed limit", async ({
	page,
}, testInfo) => {
	const exercises = await (await page.request.get("/api/v1/exercises")).json();
	const plan = await (
		await page.request.post("/api/v1/plans", {
			data: {
				patient_id: 6,
				exercise_id: exercises.find(
					(item: { exercise_code: string }) =>
						item.exercise_code === "elbow_flexion",
				).id,
				side,
				target_angle_deg: 50,
				safety_limit_deg: 60,
				repetitions: 5,
				sessions_per_week: 5,
				total_sessions: 5,
			},
		})
	).json();
	await page.goto(`/home/${plan.token}`);
	await page.getByRole("button", { name: "Bật camera" }).click();
	const start = page.getByRole("button", { name: "Bắt đầu tập" });
	await expect(start).toBeEnabled({ timeout: 30_000 });
	await start.click();
	await expect(page.getByText("Đã dừng vì góc vượt giới hạn")).toBeVisible({
		timeout: 15_000,
	});
	await expect(page.getByText("Tạm dừng tập.")).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("home-limit.png") });
	const [saved] = (
		await (await page.request.get("/api/v1/sessions?patient_id=6")).json()
	).filter((item: { plan_id: number | null }) => item.plan_id === plan.id);
	expect(saved.review_reasons).toContain("limit_exceeded");
	expect(saved.safety_limit_deg).toBe(60);
});

import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

declare global {
	interface Window {
		cameraTest: {
			calls: MediaStreamConstraints[];
			tracks: MediaStreamTrack[];
			statesAtRequest: MediaStreamTrackState[][];
			devices: MediaDeviceInfo[];
			nextError?: string;
			delayNext?: boolean;
			resolveDelayed?: () => void;
		};
	}
}

async function mockCamera(page: Page, nextError?: string) {
	await page.addInitScript((error) => {
		const devices = ["front", "rear"].map(
			(deviceId) =>
				({
					kind: "videoinput",
					deviceId,
					label: "",
					groupId: "",
				}) as MediaDeviceInfo,
		);
		const state: Window["cameraTest"] = {
			calls: [],
			tracks: [],
			statesAtRequest: [],
			devices,
			nextError: error,
		};
		window.cameraTest = state;
		const media = Object.assign(new EventTarget(), {
			enumerateDevices: async () => state.devices,
			getUserMedia: async (constraints: MediaStreamConstraints) => {
				state.calls.push(constraints);
				state.statesAtRequest.push(
					state.tracks.map((track) => track.readyState),
				);
				if (state.nextError) {
					const name = state.nextError;
					state.nextError = undefined;
					throw new DOMException("Test capture error", name);
				}
				const createStream = () => {
					state.devices = state.devices.map((device) => ({
						...device,
						label: device.deviceId === "front" ? "Camera trước" : "Camera sau",
					}));
					const stream = document.createElement("canvas").captureStream();
					state.tracks.push(...stream.getTracks());
					return stream;
				};
				if (state.delayNext) {
					state.delayNext = false;
					return new Promise<MediaStream>((resolve) => {
						state.resolveDelayed = () => resolve(createStream());
					});
				}
				return createStream();
			},
		});
		Object.defineProperty(navigator, "mediaDevices", { value: media });
	}, nextError);
}

async function openCamera(page: Page) {
	await page.goto("/sessions/new");
	await page.getByLabel("Nguồn đo").selectOption("camera");
}

function status(page: Page, label: string) {
	return page.getByRole("status").filter({ hasText: label });
}

function trackStates(page: Page) {
	return page.evaluate(() =>
		window.cameraTest.tracks.map((track) => track.readyState),
	);
}

test.use({
	launchOptions: {
		args: [
			"--use-fake-device-for-media-stream",
			"--use-fake-ui-for-media-stream",
		],
	},
});

test("previews the camera with the pose engine and makes no clinical writes", async ({
	page,
}, testInfo) => {
	await page.setViewportSize({ width: 768, height: 900 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	const writes: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("/api/v1/") && request.method() !== "GET")
			writes.push(request.url());
	});
	const counts = async () =>
		(await page.request.get("/api/v1/dashboard/counts")).json();
	const before = await counts();
	await openCamera(page);
	const video = page.locator("video");
	await expect(status(page, "Camera chưa bật")).toBeVisible();
	expect(
		await video.evaluate((element: HTMLVideoElement) => element.srcObject),
	).toBeNull();
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await expect
		.poll(() =>
			video.evaluate((element: HTMLVideoElement) => element.currentTime),
		)
		.toBeGreaterThan(0);
	expect(
		await video.evaluate(
			(element: HTMLVideoElement) =>
				(element.srcObject as MediaStream).getAudioTracks().length,
		),
	).toBe(0);
	await expect(page.getByText("Bộ nhận diện sẵn sàng")).toBeVisible({
		timeout: 30_000,
	});
	// The fake Chromium camera shows a test pattern, so nobody is tracked.
	await expect(status(page, "Không thấy người trong khung")).toBeVisible({
		timeout: 15_000,
	});
	await expect(
		page
			.getByRole("region", { name: "Chỉ số đo camera" })
			.getByText("—", { exact: true }),
	).toHaveCount(4);
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toBeDisabled();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.screenshot({
		path: testInfo.outputPath("camera-tablet.png"),
		animations: "disabled",
	});
	await page.getByRole("button", { name: "Tắt camera" }).click();
	await expect(status(page, "Camera đã tắt")).toBeVisible();
	await expect
		.poll(() =>
			video.evaluate((element: HTMLVideoElement) => element.srcObject),
		)
		.toBeNull();
	expect(await counts()).toEqual(before);
	expect(writes).toEqual([]);
});

test("neither the page nor the pose worker can contact another host", async ({
	page,
}) => {
	const outside: string[] = [];
	// Answer instead of refusing, so only the browser policy can block the request.
	await page.context().route(/googleapis\.com/, (route) => {
		outside.push(route.request().url());
		return route.fulfill({
			status: 200,
			headers: { "Access-Control-Allow-Origin": "*" },
		});
	});
	await openCamera(page);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(page.getByText("Bộ nhận diện sẵn sàng")).toBeVisible({
		timeout: 30_000,
	});
	const post = () =>
		fetch("https://odml.pa.googleapis.com/v1/log", { method: "POST" }).then(
			() => "sent",
			() => "blocked",
		);
	expect(page.workers()).toHaveLength(1);
	expect(await page.workers()[0].evaluate(post)).toBe("blocked");
	expect(await page.evaluate(post)).toBe("blocked");
	expect(outside).toEqual([]);
});

test("selects a camera, releases the previous stream and handles hardware interruption", async ({
	page,
}) => {
	await mockCamera(page);
	await openCamera(page);
	const selector = page.getByLabel("Thiết bị camera");
	await selector.selectOption("front");
	expect(await page.evaluate(() => window.cameraTest.calls)).toEqual([]);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await expect(
		selector.locator("option", { hasText: "Camera sau" }),
	).toHaveCount(1);
	await selector.selectOption("rear");
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	const requests = await page.evaluate(() => ({
		calls: window.cameraTest.calls,
		states: window.cameraTest.statesAtRequest,
	}));
	expect(requests.calls).toMatchObject([
		{ audio: false, video: { deviceId: { exact: "front" } } },
		{ audio: false, video: { deviceId: { exact: "rear" } } },
	]);
	expect(requests.states).toEqual([[], ["ended"]]);
	await page.evaluate(() => {
		const state = window.cameraTest;
		state.devices = state.devices.filter(
			(device) => device.deviceId !== "rear",
		);
		navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
		state.tracks[1].dispatchEvent(new Event("ended"));
	});
	await expect(status(page, "Luồng camera bị gián đoạn")).toBeVisible();
	await expect(
		selector.locator("option", { hasText: "Camera đã chọn (không tìm thấy)" }),
	).toHaveCount(1);
	expect(await trackStates(page)).toEqual(["ended", "ended"]);
	await selector.selectOption("");
	await page.getByRole("button", { name: "Thử lại camera" }).click();
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await page.getByRole("button", { name: "Tắt camera" }).click();
	expect(await trackStates(page)).toEqual(["ended", "ended", "ended"]);
});

for (const [error, label] of [
	["NotAllowedError", "Quyền camera bị từ chối"],
	["NotFoundError", "Camera không khả dụng"],
]) {
	test(`shows ${error} and allows a successful retry`, async ({ page }) => {
		await mockCamera(page, error);
		await openCamera(page);
		await page.getByRole("button", { name: "Bật camera" }).click();
		await expect(status(page, label)).toBeVisible();
		await page.getByRole("button", { name: "Thử lại camera" }).click();
		await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	});
}

for (const insecure of [false, true]) {
	test(
		insecure
			? "blocks capture on an insecure origin"
			: "handles missing media devices",
		async ({ page }) => {
			if (insecure) {
				await mockCamera(page);
				await page.addInitScript(() =>
					Object.defineProperty(window, "isSecureContext", { value: false }),
				);
			} else {
				await page.addInitScript(() =>
					Object.defineProperty(navigator, "mediaDevices", {
						value: undefined,
					}),
				);
			}
			await openCamera(page);
			await expect(status(page, "Camera không được hỗ trợ")).toBeVisible();
			await expect(
				page.getByRole("button", { name: "Bật camera" }),
			).toBeDisabled();
		},
	);
}

test("switching to mock and navigating away release camera tracks", async ({
	page,
}) => {
	await mockCamera(page);
	await openCamera(page);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await page.getByLabel("Nguồn đo").selectOption("mock");
	await expect(page.locator("video")).toHaveCount(0);
	await expect.poll(() => trackStates(page)).toEqual(["ended"]);
	await page.getByLabel("Nguồn đo").selectOption("camera");
	await expect(status(page, "Camera chưa bật")).toBeVisible();
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await page
		.getByRole("link", { name: "Lịch sử phiên đo", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Lịch sử phiên đo" }),
	).toBeVisible();
	expect(await trackStates(page)).toEqual(["ended", "ended"]);
});

test("late permission responses are stopped after replacement and unmount", async ({
	page,
}) => {
	await mockCamera(page);
	await openCamera(page);
	const delay = () =>
		page.evaluate(() => {
			window.cameraTest.delayNext = true;
		});
	const resolve = () =>
		page.evaluate(() => window.cameraTest.resolveDelayed?.());
	await delay();
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Đang kết nối camera")).toBeVisible();
	await page.getByLabel("Thiết bị camera").selectOption("rear");
	await expect(status(page, "Camera đang hoạt động")).toBeVisible();
	await resolve();
	await expect.poll(() => trackStates(page)).toEqual(["live", "ended"]);
	await page.getByRole("button", { name: "Tắt camera" }).click();
	await delay();
	await page.getByRole("button", { name: "Bật camera" }).click();
	await expect(status(page, "Đang kết nối camera")).toBeVisible();
	await page.getByLabel("Nguồn đo").selectOption("mock");
	await expect(page.locator("video")).toHaveCount(0);
	await resolve();
	await expect
		.poll(() => trackStates(page))
		.toEqual(["ended", "ended", "ended"]);
	await expect(page.locator("video")).toHaveCount(0);
});

async function choosePatientAndExercise(page: Page) {
	// dashboard.spec.ts checks the first patient, whose progress view follows the newest session.
	await page.getByLabel("Chọn bệnh nhân").selectOption({ index: 2 });
	await page
		.getByLabel("Chọn động tác")
		.selectOption({ label: "Gập khuỷu tay" });
}

async function savedSession(page: Page) {
	const href = await page
		.getByRole("link", { name: "Xem phiên đã lưu" })
		.getAttribute("href");
	const id = href?.split("/").at(-1);
	const [session, samples] = await Promise.all(
		[`/api/v1/sessions/${id}`, `/api/v1/sessions/${id}/measurements`].map(
			async (url) => (await page.request.get(url)).json(),
		),
	);
	return { session, samples };
}

test("records tracking loss as invalid camera samples and completes the session", async ({
	page,
}) => {
	await openCamera(page);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await choosePatientAndExercise(page);
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toBeEnabled({
		timeout: 30_000,
	});
	await page.getByRole("button", { name: "Bắt đầu đo" }).click();
	await expect(page.getByTestId("camera-saved-count")).toHaveText(
		/^[3-9] mẫu/,
		{ timeout: 20_000 },
	);
	await expect(page.getByRole("button", { name: "Tắt camera" })).toBeDisabled();
	await page.getByRole("button", { name: "Dừng và hoàn tất" }).click();
	await expect(page.getByText("Phiên đã hoàn tất")).toBeVisible();
	const { session, samples } = await savedSession(page);
	expect(session).toMatchObject({
		status: "completed",
		measurement_source: "camera",
		is_synthetic: false,
		rom_deg: null,
		repetitions: 0,
	});
	expect(samples.length).toBeGreaterThanOrEqual(3);
	for (const sample of samples)
		expect(sample).toMatchObject({
			measurement_valid: false,
			angle_deg: null,
			invalid_reason: "missing_landmark",
			is_synthetic: false,
		});
	await page.getByRole("link", { name: "Xem phiên đã lưu" }).click();
	const exportLink = page.getByRole("link", { name: "Xuất CSV" });
	const downloaded = page.waitForEvent("download");
	await exportLink.click();
	const file = await downloaded;
	expect(file.suggestedFilename()).toBe(`physiolens-session-${session.id}.csv`);
	const csv = await readFile(await file.path(), "utf8");
	expect(csv).toContain("timestamp_ms,angle_deg,rom_deg,repetitions");
	expect(csv).toContain(",0,false,missing_landmark,false,");
	await page.reload();
	await expect(exportLink).toBeVisible();
});

test("a camera batch with a lost response retries without persisting duplicates", async ({
	page,
}) => {
	let lost: number[] = [];
	let retried = false;
	await page.route("**/measurements/batch", async (route) => {
		const input: { measurements: { timestamp_ms: number }[] } = route
			.request()
			.postDataJSON();
		const timestamps = input.measurements.map((sample) => sample.timestamp_ms);
		if (!lost.length) {
			const upstream = await route.fetch();
			expect(upstream.status()).toBe(201);
			lost = timestamps;
			await route.abort("failed");
		} else {
			if (!retried) {
				expect(timestamps).toEqual(lost);
				retried = true;
			}
			await route.continue();
		}
	});
	await openCamera(page);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await choosePatientAndExercise(page);
	await page.getByRole("button", { name: "Bắt đầu đo" }).click();
	await expect(page.getByTestId("camera-saved-count")).toHaveText(
		/^[2-9] mẫu/,
		{ timeout: 20_000 },
	);
	await page.getByRole("button", { name: "Dừng và hoàn tất" }).click();
	await expect(page.getByText("Phiên đã hoàn tất")).toBeVisible();
	const { samples } = await savedSession(page);
	const times = samples.map(
		(sample: { timestamp_ms: number }) => sample.timestamp_ms,
	);
	expect(retried).toBe(true);
	expect(times.slice(0, lost.length)).toEqual(lost);
	expect(new Set(times).size).toBe(times.length);
});

test("a camera that disconnects while measuring keeps the saved samples", async ({
	page,
}) => {
	await openCamera(page);
	await page.getByRole("button", { name: "Bật camera" }).click();
	await choosePatientAndExercise(page);
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toBeEnabled({
		timeout: 30_000,
	});
	await page.getByRole("button", { name: "Bắt đầu đo" }).click();
	await expect(page.getByTestId("camera-saved-count")).toHaveText(
		/^[2-9] mẫu/,
		{ timeout: 20_000 },
	);
	await page
		.locator("video")
		.evaluate((element: HTMLVideoElement) =>
			(element.srcObject as MediaStream)
				.getTracks()[0]
				.dispatchEvent(new Event("ended")),
		);
	await expect(
		page.getByText("Camera hoặc bộ nhận diện đã dừng"),
	).toBeVisible();
	await page.getByRole("button", { name: "Hoàn tất phiên" }).click();
	await expect(page.getByText("Phiên đã hoàn tất")).toBeVisible();
	const { samples } = await savedSession(page);
	expect(samples.length).toBeGreaterThanOrEqual(2);
});

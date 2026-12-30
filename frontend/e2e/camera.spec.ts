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

test("plays video, leaves measurements unavailable and makes no clinical writes", async ({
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
	await expect(page.getByText("Chưa kết nối AI Engine")).toBeVisible();
	await expect(
		page
			.getByRole("region", { name: "Chỉ số đo camera" })
			.getByText("—", { exact: true }),
	).toHaveCount(4);
	await expect(page.getByRole("button", { name: "Bắt đầu đo" })).toHaveCount(0);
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
	await expect(page.getByLabel("Chọn bệnh nhân")).toBeVisible();
	expect(await trackStates(page)).toEqual(["ended"]);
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
	await expect(page.getByLabel("Chọn bệnh nhân")).toBeVisible();
	await resolve();
	await expect
		.poll(() => trackStates(page))
		.toEqual(["ended", "ended", "ended"]);
	await expect(page.locator("video")).toHaveCount(0);
});

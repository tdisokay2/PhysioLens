import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../../backend/", import.meta.url));
const localPython = resolve(
	backend,
	process.platform === "win32"
		? ".venv/Scripts/python.exe"
		: ".venv/bin/python",
);
const python =
	process.env.PHYSIOLENS_TEST_PYTHON ||
	(existsSync(localPython) ? localPython : "python");
const folder = mkdtempSync(resolve(tmpdir(), "physiolens-browser-"));
const db = resolve(folder, "isolated.sqlite3");
const env = { ...process.env, PHYSIOLENS_SQLITE_PATH: db };
const seeded = spawnSync(python, ["-m", "app.seed_demo"], {
	cwd: backend,
	env,
	stdio: "inherit",
});
function clean() {
	for (const file of [db, `${db}-journal`, `${db}-wal`, `${db}-shm`])
		if (existsSync(file)) unlinkSync(file);
	rmdirSync(folder);
}
if (seeded.status !== 0) {
	clean();
	throw (
		seeded.error ?? new Error("Unable to seed the isolated browser database.")
	);
}
const server = spawn(
	python,
	["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8104"],
	{ cwd: backend, env, stdio: "inherit" },
);
for (const signal of ["SIGTERM", "SIGINT"])
	process.on(signal, () => server.kill());
server.once("exit", (code) => {
	clean();
	process.exitCode = code ?? 0;
});

import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
	resolveScanContextRoot,
	resolveScanStageTaskRuntimeDir,
} from "./live-session";
import { resolveTaskRootSegment } from "./stages/full-scan-stage.runtime";
import {
	buildTaskRuntimeDirName,
	sanitizeTaskPathPart,
} from "./task-runtime-dir";

test("task runtime directory names are capped below NAME_MAX and stay unique", () => {
	const longTitle = `Candidate Analysis: ${"RecheckPriorityQueue.put/put_many accept unbounded duplicate priority-1 items ".repeat(4)}`;
	const dirName = buildTaskRuntimeDirName(longTitle, "d31dfe9c0a1b2c3d");
	assert.ok(
		Buffer.byteLength(dirName) <= 255,
		`directory name is ${Buffer.byteLength(dirName)} bytes`,
	);
	assert.ok(dirName.endsWith("-d31dfe"));
	assert.ok(
		sanitizeTaskPathPart(longTitle).length > Buffer.byteLength(dirName),
	);
	assert.notEqual(buildTaskRuntimeDirName(longTitle, "aaaaaaaaaaaa"), dirName);
});

test("task runtime directory names are unchanged for names that always fit", () => {
	assert.equal(
		buildTaskRuntimeDirName("client_key", "da91e4abcdef"),
		"client_key-da91e4",
	);
	assert.equal(
		buildTaskRuntimeDirName(
			"Candidate Analysis: SSRF via post-validation",
			"dea00d5ded15ebaa",
		),
		"Candidate-Analysis-SSRF-via-post-validation-dea00d",
	);
	assert.equal(
		buildTaskRuntimeDirName("Repository Profile"),
		"Repository-Profile",
	);
	assert.equal(
		buildTaskRuntimeDirName("///", "aa00bbccddee"),
		"unknown-aa00bb",
	);
});

test("resolveTaskRootSegment and resolveScanStageTaskRuntimeDir agree on identical inputs", () => {
	const baseDir = "/srv/vulseek-data/projects/app/profiles/scan/jobs/job1";
	const cases = [
		{
			stageName: "analyze-finding",
			taskName: "Candidate Analysis: SSRF via post-validation",
			taskId: "dea00d5ded15ebaa",
		},
		{
			stageName: "verify-finding",
			taskName: `Candidate Verification: ${"long-jinja-{{1/0}}-title-".repeat(20)}`,
			taskId: "abc123def456",
		},
	];
	for (const item of cases) {
		assert.equal(
			path.join(
				baseDir,
				resolveTaskRootSegment(item.stageName, item.taskName, item.taskId),
			),
			resolveScanStageTaskRuntimeDir(
				baseDir,
				item.stageName,
				item.taskName,
				item.taskId,
			),
		);
	}
});

test("resolveScanContextRoot prefers app-visible path over host path when both are set", async () => {
	const existingDirs = new Set([
		"/srv/vulseek-data",
		"/data/exp/jczheng/vulseek-data",
	]);
	const selected = await resolveScanContextRoot({
		env: {
			VULSEEK_SCAN_CONTEXT_APP_PATH: "/srv/vulseek-data",
			VULSEEK_SCAN_CONTEXT_HOST_PATH: "/data/exp/jczheng/vulseek-data",
		},
		statDir: async (targetPath) => ({
			isDirectory: () => existingDirs.has(targetPath),
		}),
	});
	assert.equal(selected, "/srv/vulseek-data");
});

test("resolveScanContextRoot falls back to host path when app mount path is absent", async () => {
	const existingDirs = new Set(["/data/exp/jczheng/vulseek-data"]);
	const selected = await resolveScanContextRoot({
		env: {
			VULSEEK_SCAN_CONTEXT_APP_PATH: "/srv/vulseek-data",
			VULSEEK_SCAN_CONTEXT_HOST_PATH: "/data/exp/jczheng/vulseek-data",
		},
		statDir: async (targetPath) => ({
			isDirectory: () => existingDirs.has(targetPath),
		}),
	});
	assert.equal(selected, "/data/exp/jczheng/vulseek-data");
});

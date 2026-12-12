import assert from "node:assert/strict";
import test from "node:test";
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
	assert.ok(sanitizeTaskPathPart(longTitle).length > Buffer.byteLength(dirName));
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
	assert.equal(buildTaskRuntimeDirName("///", "aa00bbccddee"), "unknown-aa00bb");
});

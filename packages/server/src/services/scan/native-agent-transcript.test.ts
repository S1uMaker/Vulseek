import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
	buildNativeAgentTranscriptRoots,
	findNativeAgentTranscript,
} from "./native-agent-transcript";

const makeRoot = async () =>
	mkdtemp(path.join(os.tmpdir(), "vulseek-agent-stream-"));

describe("findNativeAgentTranscript", () => {
	it("resolves every task to the Job-level agent home", () => {
		assert.deepEqual(
			buildNativeAgentTranscriptRoots({
				runtimeDir: "/scan/jobs/job-1/stages/scan-target/tasks/task-1",
				scanJobId: "job-1",
			}),
			["/scan/jobs/job-1"],
		);
	});

	it("does not resolve a task outside its Job runtime", () => {
		assert.deepEqual(
			buildNativeAgentTranscriptRoots({
				runtimeDir: "/scan/jobs/other-job/stages/scan-target/tasks/task-1",
				scanJobId: "job-1",
			}),
			[],
		);
	});

	it("finds a Codex rollout by the exact thread id", async () => {
		const root = await makeRoot();
		const sessions = path.join(
			root,
			"agent-home",
			"codex-profile",
			"sessions",
			"2026",
			"07",
			"15",
		);
		await mkdir(sessions, { recursive: true });
		const expected = path.join(
			sessions,
			"rollout-2026-07-15T01-02-03-thread-123.jsonl",
		);
		await writeFile(expected, "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "codex",
				threadId: "thread-123",
			}),
			expected,
		);
	});

	it("finds a Claude Code transcript under the project directory", async () => {
		const root = await makeRoot();
		const projects = path.join(
			root,
			"agent-home",
			"claude-profile",
			"projects",
			"-workspace-repo",
		);
		await mkdir(projects, { recursive: true });
		const expected = path.join(projects, "claude-thread-456.jsonl");
		await writeFile(expected, "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "claude-code",
				threadId: "claude-thread-456",
			}),
			expected,
		);
	});

	it("does not match a partial or unrelated thread id", async () => {
		const root = await makeRoot();
		const sessions = path.join(root, "agent-home", "codex-profile", "sessions");
		await mkdir(sessions, { recursive: true });
		await writeFile(path.join(sessions, "rollout-thread-12.jsonl"), "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "codex",
				threadId: "thread-1",
			}),
			null,
		);
	});

	it("selects the forked transcript rather than the parent transcript", async () => {
		const root = await makeRoot();
		const sessions = path.join(
			root,
			"agent-home",
			"codex-profile",
			"sessions",
			"2026",
			"07",
		);
		await mkdir(sessions, { recursive: true });
		await writeFile(
			path.join(sessions, "rollout-2026-07-parent-thread.jsonl"),
			"{}\n",
		);
		const expected = path.join(sessions, "rollout-2026-07-forked-thread.jsonl");
		await writeFile(expected, "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "codex",
				threadId: "forked-thread",
			}),
			expected,
		);
	});

	it("finds transcripts in per-profile agent homes without mixing them", async () => {
		const root = await makeRoot();
		const codexExpected = path.join(
			root,
			"agent-home",
			"GPT-5.6-luna-SvNUmbo",
			"sessions",
			"2026",
			"09",
			"rollout-2026-09-hunter-thread.jsonl",
		);
		await mkdir(path.dirname(codexExpected), { recursive: true });
		await writeFile(codexExpected, "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "codex",
				threadId: "hunter-thread",
			}),
			codexExpected,
		);
	});

	it("finds a Pi transcript by exact session id suffix", async () => {
		const root = await makeRoot();
		const sessions = path.join(
			root,
			"agent-home",
			"pi-profile",
			"sessions",
			"--workspace-repo--",
		);
		await mkdir(sessions, { recursive: true });
		const expected = path.join(
			sessions,
			"2026-11-29T10-00-00Z_pi-thread-99.jsonl",
		);
		await writeFile(expected, "{}\n");

		assert.equal(
			await findNativeAgentTranscript({
				roots: [root],
				provider: "pi",
				threadId: "pi-thread-99",
			}),
			expected,
		);
	});
});

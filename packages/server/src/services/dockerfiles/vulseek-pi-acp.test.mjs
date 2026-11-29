import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as acp from "@agentclientprotocol/sdk";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER_PATH = path.join(__dirname, "vulseek-pi-acp.mjs");

const createMockSdkModule = async (dir) => {
	const sdkPath = path.join(dir, "mock-pi-sdk.mjs");
	await writeFile(
		sdkPath,
		`
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const sessionsDir = (agentDir) => path.join(agentDir, "sessions", "mock-cwd");

export function getAgentDir() {
  return process.env.PI_CODING_AGENT_DIR || "/tmp/pi-agent";
}

export class SettingsManager {
  static inMemory(settings) {
    return { settings, isInMemory: true };
  }
}

export class ModelRuntime {
  static async create(opts) {
    return new ModelRuntime(opts);
  }
  constructor(opts) {
    this.opts = opts;
  }
  getError() {
    return undefined;
  }
  getModel(provider, id) {
    if (provider === "vulseek") {
      return { provider, id, contextWindow: 64000, api: "openai-completions" };
    }
    return undefined;
  }
  getAvailableSnapshot() {
    return [{ provider: "vulseek", id: "gpt-test", contextWindow: 64000 }];
  }
  getModels() {
    return this.getAvailableSnapshot();
  }
  hasConfiguredAuth() {
    return true;
  }
}

export class DefaultResourceLoader {
  constructor(options) {
    this.options = options;
  }
  async reload() {}
}

let seq = 0;

export class SessionManager {
  static create(cwd) {
    const id = "pi-sess-" + (++seq);
    const dir = sessionsDir(getAgentDir());
    mkdirSync(dir, { recursive: true });
    const sessionFile = path.join(dir, "2026-11-29T10-00-00Z_" + id + ".jsonl");
    writeFileSync(sessionFile, JSON.stringify({ type: "session", version: 3, id, cwd, timestamp: new Date().toISOString() }) + "\\n");
    return new SessionManager({ id, cwd, sessionFile, entries: [] });
  }
  static findById(_cwd, id) {
    const dir = sessionsDir(getAgentDir());
    if (!existsSync(dir)) return undefined;
    const candidate = path.join(dir, "2026-11-29T10-00-00Z_" + id + ".jsonl");
    return existsSync(candidate) ? candidate : undefined;
  }
  static open(sessionFile, _dir, cwd) {
    const raw = readFileSync(sessionFile, "utf-8").trim().split("\\n");
    const header = JSON.parse(raw[0]);
    return new SessionManager({ id: header.id, cwd: cwd || header.cwd, sessionFile, entries: raw.slice(1).map((l) => JSON.parse(l)) });
  }
  static forkFrom(sourceFile, cwd) {
    const id = "pi-fork-" + (++seq);
    const dir = sessionsDir(getAgentDir());
    mkdirSync(dir, { recursive: true });
    const sessionFile = path.join(dir, "2026-11-29T10-01-00Z_" + id + ".jsonl");
    const raw = readFileSync(sourceFile, "utf-8").trim().split("\\n");
    writeFileSync(sessionFile, [JSON.stringify({ type: "session", version: 3, id, cwd, parentSession: sourceFile, timestamp: new Date().toISOString() }), ...raw.slice(1)].join("\\n") + "\\n");
    return new SessionManager({ id, cwd, sessionFile, entries: raw.slice(1).map((l) => JSON.parse(l)) });
  }
  constructor({ id, cwd, sessionFile, entries }) {
    this.id = id;
    this.cwd = cwd;
    this.sessionFile = sessionFile;
    this.entries = entries;
  }
}

export async function createAgentSession({ cwd, agentDir, model, thinkingLevel, resourceLoader, sessionManager }) {
  globalThis.__lastPiOptions = {
    cwd,
    agentDir,
    model,
    thinkingLevel,
    resourceLoaderOptions: resourceLoader.options,
  };
  const listeners = new Set();
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
  const messages = [];
  let aborted = false;
  let streaming = false;
  const session = {
    sessionId: sessionManager.id,
    sessionFile: sessionManager.sessionFile,
    model,
    get messages() { return messages; },
    get isStreaming() { return streaming; },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSessionStats() {
      return { tokens: { ...tokens } };
    },
    async prompt(text) {
      aborted = false;
      streaming = true;
      const emit = (evt) => { for (const fn of listeners) fn(evt); };
      if (text.includes("TRIGGER_ERROR")) {
        messages.push({ role: "assistant", stopReason: "error", errorMessage: "model failed 401" });
        streaming = false;
        return;
      }
      if (text.includes("WAIT_CANCEL")) {
        await new Promise((resolve) => {
          session._resolveWait = resolve;
          setTimeout(resolve, 2000);
        });
        messages.push({ role: "assistant", stopReason: aborted ? "aborted" : "stop" });
        streaming = false;
        return;
      }
      emit({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "Analyzing..." } });
      emit({ type: "tool_execution_start", toolCallId: "tc-1", toolName: "read", args: { path: "/workspace/a.c" } });
      emit({ type: "tool_execution_end", toolCallId: "tc-1", toolName: "read", result: "ok", isError: false });
      emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "Done." } });
      tokens.input += 120;
      tokens.output += 30;
      tokens.cacheRead += 40;
      tokens.total += 190;
      const assistant = {
        role: "assistant",
        stopReason: "stop",
        usage: { input: 120, output: 30, cacheRead: 40, cacheWrite: 0, totalTokens: 190 },
      };
      messages.push(assistant);
      emit({ type: "message_end", message: assistant });
      streaming = false;
    },
    async abort() {
      aborted = true;
      session._resolveWait?.();
    },
    async steer() {
      return "queued";
    },
    dispose() {
      listeners.clear();
    },
  };
  return { session, extensionsResult: { extensions: [], errors: [] } };
}
`,
		"utf-8",
	);
	return sdkPath;
};

describe("vulseek-pi-acp adapter", () => {
	it("handles initialize, session isolation, prompt streaming, usage deltas, resume, fork, cancel, and error", async () => {
		const tempDir = await mkdtemp(
			path.join(os.tmpdir(), "vulseek-pi-acp-test-"),
		);
		const agentDir = path.join(tempDir, "agent-home");
		const sdkPath = await createMockSdkModule(tempDir);

		const child = spawn(process.execPath, [ADAPTER_PATH], {
			stdio: ["pipe", "pipe", "pipe"],
			env: {
				...process.env,
				PI_CODING_AGENT_DIR: agentDir,
				VULSEEK_PI_SDK_PATH: sdkPath,
				VULSEEK_PI_MODEL: "gpt-5.4",
				VULSEEK_PI_THINKING_LEVEL: "high",
			},
		});

		const stderrChunks = [];
		child.stderr.on("data", (chunk) => stderrChunks.push(chunk.toString()));

		const updates = [];
		const stream = acp.ndJsonStream(
			Writable.toWeb(child.stdin),
			Readable.toWeb(child.stdout),
		);
		const client = acp
			.client({ name: "test-client", version: "1.0.0" })
			.onNotification(acp.methods.client.session.update, async (ctx) => {
				updates.push(ctx.params.update);
			});

		try {
			await client.connectWith(stream, async (ctx) => {
				const init = await ctx.request(acp.methods.agent.initialize, {
					protocolVersion: acp.PROTOCOL_VERSION,
					clientCapabilities: {},
				});
				assert.ok(init.agentCapabilities.sessionCapabilities.resume);
				assert.ok(init.agentCapabilities.sessionCapabilities.fork);
				assert.ok(init.agentCapabilities.sessionCapabilities.close);

				const created = await ctx.request(acp.methods.agent.session.new, {
					cwd: tempDir,
					mcpServers: [],
				});
				assert.ok(created.sessionId);

				// First prompt: verify streamed updates and usage delta
				const first = await ctx.request(acp.methods.agent.session.prompt, {
					sessionId: created.sessionId,
					prompt: [{ type: "text", text: "Scan this target" }],
				});
				assert.equal(first.stopReason, "end_turn");
				assert.deepEqual(first.usage, {
					inputTokens: 120,
					outputTokens: 30,
					thoughtTokens: 0,
					cachedReadTokens: 40,
					cachedWriteTokens: 0,
					totalTokens: 190,
				});
				assert.ok(
					updates.some((u) => u.sessionUpdate === "agent_thought_chunk"),
				);
				assert.ok(
					updates.some(
						(u) => u.sessionUpdate === "tool_call" && u.name === "read",
					),
				);
				assert.ok(
					updates.some(
						(u) =>
							u.sessionUpdate === "tool_call_update" &&
							u.status === "completed",
					),
				);
				assert.ok(
					updates.some((u) => u.sessionUpdate === "agent_message_chunk"),
				);
				assert.ok(
					updates.some(
						(u) => u.sessionUpdate === "usage_update" && u.used === 190,
					),
				);

				// Second prompt on same session returns only delta usage (not 2x)
				const second = await ctx.request(acp.methods.agent.session.prompt, {
					sessionId: created.sessionId,
					prompt: [{ type: "text", text: "Follow up" }],
				});
				assert.deepEqual(second.usage, {
					inputTokens: 120,
					outputTokens: 30,
					thoughtTokens: 0,
					cachedReadTokens: 40,
					cachedWriteTokens: 0,
					totalTokens: 190,
				});

				// Fork generates a distinct session ID
				const forked = await ctx.request(acp.methods.agent.session.fork, {
					sessionId: created.sessionId,
					cwd: tempDir,
				});
				assert.ok(forked.sessionId);
				assert.notEqual(forked.sessionId, created.sessionId);

				// Cancel returns cancelled stopReason
				const cancelPrompt = ctx.request(acp.methods.agent.session.prompt, {
					sessionId: forked.sessionId,
					prompt: [{ type: "text", text: "WAIT_CANCEL" }],
				});
				await new Promise((r) => setTimeout(r, 30));
				await ctx.notify(acp.methods.agent.session.cancel, {
					sessionId: forked.sessionId,
				});
				const cancelled = await cancelPrompt;
				assert.equal(cancelled.stopReason, "cancelled");

				// Model error surfaces as JSON-RPC error
				await assert.rejects(
					ctx.request(acp.methods.agent.session.prompt, {
						sessionId: forked.sessionId,
						prompt: [{ type: "text", text: "TRIGGER_ERROR" }],
					}),
					/model failed 401/,
				);

				await ctx.request(acp.methods.agent.session.close, {
					sessionId: created.sessionId,
				});
				await ctx.request(acp.methods.agent.session.close, {
					sessionId: forked.sessionId,
				});

				// Resume closed session from disk JSONL
				const resumed = await ctx.request(acp.methods.agent.session.resume, {
					sessionId: created.sessionId,
					cwd: tempDir,
				});
				assert.equal(resumed.sessionId, created.sessionId);
				await ctx.request(acp.methods.agent.session.close, {
					sessionId: created.sessionId,
				});
			});
		} catch (error) {
			throw new Error(
				`${error instanceof Error ? error.message : String(error)}\nAdapter stderr:\n${stderrChunks.join("")}`,
			);
		} finally {
			child.kill("SIGTERM");
			await rm(tempDir, { recursive: true, force: true });
		}
	});
});

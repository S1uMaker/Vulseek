#!/usr/bin/env node
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

const PI_ACP_VERSION = "1.0.0";
const DEFAULT_CONTEXT_WINDOW = 128_000;
const SUPPORTED_THINKING_LEVELS = new Set([
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
]);

const asRecord = (value) =>
	value && typeof value === "object" && !Array.isArray(value) ? value : {};

const asString = (value) => (typeof value === "string" ? value : "");

const normalizeThinkingLevel = (value) => {
	const normalized = asString(value).trim().toLowerCase();
	if (!normalized) return "off";
	if (SUPPORTED_THINKING_LEVELS.has(normalized)) return normalized;
	if (
		normalized === "extra high" ||
		normalized === "extra-high" ||
		normalized === "highest"
	) {
		return "xhigh";
	}
	return "high";
};

// pi's defaults give up on a failed model request after 3 retries spaced
// 2/4/8s apart, which only rides out ~14s of network trouble. A task that
// loses a single request to a longer outage then fails and loses all of its
// work, so wait longer before giving up: 6 retries at 5/10/20/40/60/60s
// (about 3 minutes).
const DEFAULT_RETRY_MAX_ATTEMPTS = 6;
const DEFAULT_RETRY_BASE_DELAY_MS = 5_000;

const clampIntegerSetting = (value, fallback, min, max) => {
	const trimmed = asString(value).trim();
	if (!/^\d+$/.test(trimmed)) return fallback;
	return Math.min(max, Math.max(min, Number(trimmed)));
};

const resolveRetrySettings = () => ({
	enabled: true,
	maxRetries: clampIntegerSetting(
		process.env.VULSEEK_PI_RETRY_MAX_ATTEMPTS,
		DEFAULT_RETRY_MAX_ATTEMPTS,
		0,
		10,
	),
	baseDelayMs: clampIntegerSetting(
		process.env.VULSEEK_PI_RETRY_BASE_DELAY_MS,
		DEFAULT_RETRY_BASE_DELAY_MS,
		1_000,
		30_000,
	),
});

// pi retries failed model requests itself but reports it through session
// events the driver does not render. Surface them as thought chunks so the
// task log shows the retry and the silent backoff does not look stuck.
const formatRetryNotice = (event) => {
	if (event.type === "auto_retry_start") {
		const delaySeconds = Math.max(
			1,
			Math.round(Number(event.delayMs || 0) / 1000),
		);
		const reason = asString(event.errorMessage)
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 200);
		return (
			`[vulseek] Model request failed${reason ? ` (${reason})` : ""}. ` +
			`Retrying ${event.attempt}/${event.maxAttempts} in ${delaySeconds}s.\n`
		);
	}
	if (event.success) {
		return `[vulseek] Model request succeeded after ${event.attempt} ${
			event.attempt === 1 ? "retry" : "retries"
		}.\n`;
	}
	return "";
};

const extractPromptText = (promptParts) =>
	(Array.isArray(promptParts) ? promptParts : [])
		.filter(
			(part) => part && part.type === "text" && typeof part.text === "string",
		)
		.map((part) => part.text)
		.join("\n\n");

const toolKindForName = (name) => {
	const key = asString(name).trim().toLowerCase();
	if (key === "bash" || key === "powershell") return "execute";
	if (key === "read" || key === "grep" || key === "find" || key === "ls") {
		return "read";
	}
	if (key === "edit" || key === "write") return "edit";
	return "other";
};

const formatToolTitle = (toolName, args) => {
	const name = asString(toolName).trim() || "tool";
	const record = asRecord(args);
	const detail = asString(
		record.command || record.path || record.file_path || record.pattern,
	)
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 120);
	return detail ? `${name} ${detail}` : name;
};

const readSessionHeaderId = async (filePath) => {
	const stream = createReadStream(filePath, { encoding: "utf-8" });
	const rl = readline.createInterface({
		input: stream,
		crlfDelay: Number.POSITIVE_INFINITY,
	});
	try {
		for await (const line of rl) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			try {
				const parsed = JSON.parse(trimmed);
				if (parsed?.type === "session" && typeof parsed.id === "string") {
					return parsed.id;
				}
			} catch {
				return null;
			}
			return null;
		}
		return null;
	} finally {
		rl.close();
		stream.destroy();
	}
};

const findSessionFileRecursive = async (dir, sessionId) => {
	const entries = await fs
		.readdir(dir, { withFileTypes: true })
		.catch(() => []);
	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			const match = await findSessionFileRecursive(fullPath, sessionId);
			if (match) return match;
			continue;
		}
		if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
		const id = await readSessionHeaderId(fullPath).catch(() => null);
		if (id === sessionId) return fullPath;
	}
	return null;
};

const findSessionFile = async (SessionManager, cwd, agentDir, sessionId) => {
	const direct = SessionManager.findById(cwd, sessionId);
	if (direct) return direct;
	const sessionsRoot = path.join(agentDir, "sessions");
	return await findSessionFileRecursive(sessionsRoot, sessionId);
};

const toAcpUsageDelta = (before, after) => {
	const inputTokens = Math.max(0, after.input - before.input);
	const outputTokens = Math.max(0, after.output - before.output);
	const cachedReadTokens = Math.max(0, after.cacheRead - before.cacheRead);
	const cachedWriteTokens = Math.max(0, after.cacheWrite - before.cacheWrite);
	const totalTokens =
		inputTokens + outputTokens + cachedReadTokens + cachedWriteTokens;
	return {
		inputTokens,
		outputTokens,
		thoughtTokens: 0,
		cachedReadTokens,
		cachedWriteTokens,
		totalTokens,
	};
};

const resolveConfiguredModel = (modelRuntime, requestedModel) => {
	const trimmed = asString(requestedModel).trim();
	if (trimmed) {
		const slashIndex = trimmed.indexOf("/");
		if (slashIndex > 0) {
			const providerId = trimmed.slice(0, slashIndex);
			const modelId = trimmed.slice(slashIndex + 1);
			const explicit = modelRuntime.getModel(providerId, modelId);
			if (explicit) return explicit;
		}
		const vulseekModel = modelRuntime.getModel("vulseek", trimmed);
		if (vulseekModel) return vulseekModel;
		const availableMatch = modelRuntime
			.getAvailableSnapshot()
			.find((model) => model.id === trimmed);
		if (availableMatch) return availableMatch;
		const catalogMatch = modelRuntime
			.getModels()
			.find(
				(model) =>
					model.id === trimmed &&
					modelRuntime.hasConfiguredAuth(model.provider),
			);
		if (catalogMatch) return catalogMatch;
	}
	return (
		modelRuntime.getAvailableSnapshot()[0] ||
		modelRuntime.getModels().find((model) => model.provider === "vulseek") ||
		undefined
	);
};

const loadPiSdk = async () => {
	const sdkPath =
		process.env.VULSEEK_PI_SDK_PATH?.trim() ||
		"@earendil-works/pi-coding-agent";
	return await import(sdkPath);
};

// pi's CLI entry installs an undici EnvHttpProxyAgent (configureHttpDispatcher),
// but importing the SDK programmatically does not, so model requests would
// ignore the container's proxy environment and go out directly. Install the
// same dispatcher here whenever a lowercase proxy variable is set (undici only
// honours lowercase http_proxy/https_proxy).
const installProxyDispatcher = async () => {
	const proxy =
		process.env.https_proxy?.trim() || process.env.http_proxy?.trim();
	if (!proxy) return;
	const undici = await import("undici").catch(() =>
		import("/opt/vulseek-acp/node_modules/undici/index.js"),
	);
	if (!undici?.EnvHttpProxyAgent) return;
	undici.setGlobalDispatcher(
		new undici.EnvHttpProxyAgent({
			allowH2: false,
			proxyTunnel: true,
			bodyTimeout: 300_000,
			headersTimeout: 300_000,
		}),
	);
	undici.install?.();
};

const run = async () => {
	await installProxyDispatcher();
	const piSdk = await loadPiSdk();
	const {
		createAgentSession,
		DefaultResourceLoader,
		ModelRuntime,
		SessionManager,
		SettingsManager,
		getAgentDir,
	} = piSdk;

	const sessions = new Map();
	let connection = null;

	const sendSessionUpdate = (sessionId, update) => {
		if (!connection) return;
		void connection
			.notify(acp.methods.client.session.update, {
				sessionId,
				update,
			})
			.catch(() => {});
	};

	const createManagedSession = async ({ cwd, sessionManager }) => {
		const agentDir = process.env.PI_CODING_AGENT_DIR?.trim() || getAgentDir();
		const settingsManager = SettingsManager.inMemory({
			compaction: { enabled: true },
			retry: resolveRetrySettings(),
			quietStartup: true,
			checkForUpdates: false,
		});
		const modelRuntime = await ModelRuntime.create({
			authPath: path.join(agentDir, "auth.json"),
			modelsPath: path.join(agentDir, "models.json"),
			allowModelNetwork: false,
			refreshOnCreate: false,
		});
		const modelError = modelRuntime.getError?.();
		if (modelError) {
			throw new Error(`Pi model runtime error: ${modelError}`);
		}
		const model = resolveConfiguredModel(
			modelRuntime,
			process.env.VULSEEK_PI_MODEL,
		);
		if (!model) {
			throw new Error(
				`No Pi model configured${process.env.VULSEEK_PI_MODEL ? ` for ${process.env.VULSEEK_PI_MODEL}` : ""}`,
			);
		}
		const thinkingLevel = normalizeThinkingLevel(
			process.env.VULSEEK_PI_THINKING_LEVEL,
		);
		// Never load untrusted extensions, context files, or skills from the scanned repository.
		const resourceLoader = new DefaultResourceLoader({
			cwd,
			agentDir,
			settingsManager,
			noExtensions: true,
			disabledBuiltinExtensions: ["mcp"],
			noSkills: true,
			additionalSkillPaths: [path.join(agentDir, "skills")],
			noPromptTemplates: true,
			noThemes: true,
			noContextFiles: true,
		});
		await resourceLoader.reload();

		const { session } = await createAgentSession({
			cwd,
			agentDir,
			modelRuntime,
			model,
			thinkingLevel,
			resourceLoader,
			sessionManager,
			settingsManager,
		});

		const sessionId = session.sessionId;
		const state = {
			session,
			aborted: false,
			unsubscribe: null,
		};

		state.unsubscribe = session.subscribe((event) => {
			if (
				event.type === "auto_retry_start" ||
				event.type === "auto_retry_end"
			) {
				const notice = formatRetryNotice(event);
				if (notice) {
					sendSessionUpdate(sessionId, {
						sessionUpdate: "agent_thought_chunk",
						content: { type: "text", text: notice },
					});
				}
				return;
			}
			if (event.type === "message_update") {
				const deltaEvent = event.assistantMessageEvent;
				if (!deltaEvent) return;
				if (deltaEvent.type === "thinking_delta" && deltaEvent.delta) {
					sendSessionUpdate(sessionId, {
						sessionUpdate: "agent_thought_chunk",
						content: { type: "text", text: deltaEvent.delta },
					});
					return;
				}
				if (deltaEvent.type === "text_delta" && deltaEvent.delta) {
					sendSessionUpdate(sessionId, {
						sessionUpdate: "agent_message_chunk",
						content: { type: "text", text: deltaEvent.delta },
					});
				}
				return;
			}
			if (event.type === "tool_execution_start") {
				sendSessionUpdate(sessionId, {
					sessionUpdate: "tool_call",
					toolCallId: event.toolCallId,
					name: event.toolName,
					title: formatToolTitle(event.toolName, event.args),
					kind: toolKindForName(event.toolName),
					status: "in_progress",
					rawInput: asRecord(event.args),
				});
				return;
			}
			if (event.type === "tool_execution_end") {
				sendSessionUpdate(sessionId, {
					sessionUpdate: "tool_call_update",
					toolCallId: event.toolCallId,
					status: event.isError ? "failed" : "completed",
				});
				return;
			}
			if (
				event.type === "message_end" &&
				event.message?.role === "assistant" &&
				event.message?.usage
			) {
				const used = Number(event.message.usage.totalTokens || 0);
				const size = Number(
					session.model?.contextWindow || DEFAULT_CONTEXT_WINDOW,
				);
				if (Number.isFinite(used) && used >= 0) {
					sendSessionUpdate(sessionId, {
						sessionUpdate: "usage_update",
						used,
						size: size > 0 ? size : DEFAULT_CONTEXT_WINDOW,
					});
				}
			}
		});

		sessions.set(sessionId, state);
		return state;
	};

	const agent = acp
		.agent({ name: "vulseek-pi-acp", version: PI_ACP_VERSION })
		.onRequest(acp.methods.agent.initialize, async () => ({
			protocolVersion: acp.PROTOCOL_VERSION,
			agentCapabilities: {
				loadSession: false,
				sessionCapabilities: {
					resume: {},
					fork: {},
					close: {},
				},
			},
			agentInfo: {
				name: "vulseek-pi-acp",
				version: PI_ACP_VERSION,
			},
		}))
		.onRequest(acp.methods.agent.session.new, async (ctx) => {
			const cwd = asString(ctx.params.cwd) || process.cwd();
			const sessionManager = SessionManager.create(cwd);
			const state = await createManagedSession({ cwd, sessionManager });
			return { sessionId: state.session.sessionId };
		})
		.onRequest(acp.methods.agent.session.resume, async (ctx) => {
			const sessionId = asString(ctx.params.sessionId);
			if (sessions.has(sessionId)) {
				return { sessionId };
			}
			const cwd = asString(ctx.params.cwd) || process.cwd();
			const agentDir = process.env.PI_CODING_AGENT_DIR?.trim() || getAgentDir();
			const sessionFile = await findSessionFile(
				SessionManager,
				cwd,
				agentDir,
				sessionId,
			);
			if (!sessionFile) {
				throw new Error(`Pi session not found: ${sessionId}`);
			}
			const sessionManager = SessionManager.open(sessionFile, undefined, cwd);
			await createManagedSession({ cwd, sessionManager });
			return { sessionId };
		})
		.onRequest(acp.methods.agent.session.fork, async (ctx) => {
			const sourceSessionId = asString(ctx.params.sessionId);
			const cwd = asString(ctx.params.cwd) || process.cwd();
			const agentDir = process.env.PI_CODING_AGENT_DIR?.trim() || getAgentDir();
			const existing = sessions.get(sourceSessionId);
			const sourceFile =
				existing?.session.sessionFile ||
				(await findSessionFile(SessionManager, cwd, agentDir, sourceSessionId));
			if (!sourceFile) {
				throw new Error(`Pi parent session not found: ${sourceSessionId}`);
			}
			const sessionManager = SessionManager.forkFrom(sourceFile, cwd);
			const state = await createManagedSession({ cwd, sessionManager });
			return { sessionId: state.session.sessionId };
		})
		.onRequest(acp.methods.agent.session.prompt, async (ctx) => {
			const state = sessions.get(asString(ctx.params.sessionId));
			if (!state) {
				throw new Error(`Unknown Pi session: ${ctx.params.sessionId}`);
			}
			state.aborted = false;
			const promptText = extractPromptText(ctx.params.prompt);
			const beforeTokens = state.session.getSessionStats().tokens;
			await state.session.prompt(promptText, { expandPromptTemplates: false });
			const afterTokens = state.session.getSessionStats().tokens;
			const usage = toAcpUsageDelta(beforeTokens, afterTokens);
			if (state.aborted) {
				return { stopReason: "cancelled", usage };
			}
			const messages = state.session.messages || [];
			const lastMessage = messages[messages.length - 1];
			if (
				lastMessage?.role === "assistant" &&
				lastMessage.stopReason === "error"
			) {
				const errorMessage =
					asString(lastMessage.errorMessage) ||
					"Pi agent turn failed with model error";
				throw acp.RequestError.internalError(undefined, errorMessage);
			}
			if (
				lastMessage?.role === "assistant" &&
				lastMessage.stopReason === "aborted"
			) {
				return { stopReason: "cancelled", usage };
			}
			return {
				stopReason:
					lastMessage?.role === "assistant" &&
					lastMessage.stopReason === "length"
						? "max_tokens"
						: "end_turn",
				usage,
			};
		})
		.onNotification(acp.methods.agent.session.cancel, async (ctx) => {
			const state = sessions.get(asString(ctx.params?.sessionId));
			if (!state) return;
			state.aborted = true;
			await state.session.abort();
		})
		.onRequest(
			"_session/steering",
			(value) => asRecord(value),
			async (ctx) => {
				const state = sessions.get(asString(ctx.params.sessionId));
				if (!state) return { outcome: "missing_session" };
				const text = extractPromptText(ctx.params.prompt);
				if (!text.trim()) return { outcome: "empty" };
				if (!state.session.isStreaming) {
					return { outcome: "idle" };
				}
				const disposition = await state.session.steer(text);
				return { outcome: disposition };
			},
		)
		.onRequest(acp.methods.agent.session.close, async (ctx) => {
			const sessionId = asString(ctx.params.sessionId);
			const state = sessions.get(sessionId);
			if (state) {
				state.unsubscribe?.();
				state.session.dispose();
				sessions.delete(sessionId);
			}
			return {};
		});

	const stream = acp.ndJsonStream(
		Writable.toWeb(process.stdout),
		Readable.toWeb(process.stdin),
	);
	const conn = agent.connect(stream);
	connection = conn.client;
	await conn.closed;

	for (const state of sessions.values()) {
		state.unsubscribe?.();
		state.session.dispose();
	}
	sessions.clear();
};

run().catch((error) => {
	process.stderr.write(
		`${error instanceof Error ? error.stack || error.message : String(error)}\n`,
	);
	process.exit(1);
});

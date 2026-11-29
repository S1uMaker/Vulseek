/**
 * Pi coding agent JSONL format parser (session version >= 2/3).
 *
 * Format: JSONL starting with { type: "session", version, id, timestamp, cwd }
 * followed by tree entries ({ type: "message", id, parentId, message: { role, content, ... } }).
 */

import { cleanSystemTags } from "./shared.mjs";

export const name = "pi";

const TOOL_MAP = {
  bash: "Bash",
  powershell: "Bash",
  read: "Read",
  write: "Write",
  edit: "Edit",
  grep: "Grep",
  find: "Glob",
  ls: "Glob",
};

/**
 * Detect if a JSONL entry belongs to a Pi session transcript.
 */
export function detect(firstObj) {
  return (
    firstObj?.type === "session" &&
    typeof firstObj.id === "string" &&
    typeof firstObj.version === "number"
  );
}

function extractPiText(content) {
  if (typeof content === "string") return cleanSystemTags(content);
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (block?.type === "text" && typeof block.text === "string") {
      parts.push(block.text);
    }
  }
  return cleanSystemTags(parts.join("\n"));
}

function normalizePiToolInput(mappedName, rawArgs) {
  const input = rawArgs && typeof rawArgs === "object" ? { ...rawArgs } : {};
  if (mappedName === "Bash" && typeof input.command === "string") {
    return { command: input.command };
  }
  if (["Read", "Write", "Edit"].includes(mappedName)) {
    const filePath = input.file_path ?? input.path;
    if (typeof filePath === "string") {
      input.file_path = filePath;
      delete input.path;
    }
  }
  return input;
}

function toIsoTimestamp(value) {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/**
 * Create a stateful incremental parser for Pi session JSONL entries.
 */
export function createIncrementalParser() {
  const turns = [];
  const pendingTools = new Map();
  let currentTurn = null;

  const ensureTurn = (timestamp = "") => {
    if (!currentTurn) {
      currentTurn = {
        index: turns.length + 1,
        user_text: "",
        blocks: [],
        timestamp: timestamp || "",
      };
      turns.push(currentTurn);
    } else if (!currentTurn.timestamp && timestamp) {
      currentTurn.timestamp = timestamp;
    }
    return currentTurn;
  };

  return {
    push(entry) {
      if (!entry || typeof entry !== "object") return;
      const entryTs = toIsoTimestamp(entry.timestamp);

      if (entry.type === "compaction") {
        const summary = typeof entry.summary === "string" ? entry.summary.trim() : "";
        if (summary) {
          ensureTurn(entryTs || "").blocks.push({
            kind: "text",
            text: `[Compacted context]\n${summary}`,
            tool_call: null,
            timestamp: entryTs,
          });
        }
        return;
      }

      if (entry.type === "branch_summary") {
        const summary = typeof entry.summary === "string" ? entry.summary.trim() : "";
        if (summary) {
          ensureTurn(entryTs || "").blocks.push({
            kind: "text",
            text: `[Branch summary]\n${summary}`,
            tool_call: null,
            timestamp: entryTs,
          });
        }
        return;
      }

      if (entry.type !== "message" || !entry.message || typeof entry.message !== "object") {
        return;
      }

      const msg = entry.message;
      const msgTs = entryTs ?? toIsoTimestamp(msg.timestamp);

      if (msg.role === "user") {
        const userText = extractPiText(msg.content);
        if (userText || currentTurn !== null) {
          currentTurn = {
            index: turns.length + 1,
            user_text: userText,
            blocks: [],
            timestamp: msgTs || "",
          };
          turns.push(currentTurn);
        }
        return;
      }

      if (msg.role === "assistant") {
        const turn = ensureTurn(msgTs || "");
        const content = Array.isArray(msg.content) ? msg.content : [];
        for (const block of content) {
          if (!block || typeof block !== "object") continue;
          if (block.type === "thinking") {
            const text = typeof block.thinking === "string" ? block.thinking.trim() : "";
            if (text) {
              turn.blocks.push({
                kind: "thinking",
                text,
                tool_call: null,
                timestamp: msgTs,
              });
            }
          } else if (block.type === "text") {
            const text = typeof block.text === "string" ? block.text.trim() : "";
            if (text) {
              turn.blocks.push({
                kind: "text",
                text,
                tool_call: null,
                timestamp: msgTs,
              });
            }
          } else if (block.type === "toolCall") {
            const rawName = typeof block.name === "string" ? block.name : "Tool";
            const mappedName = TOOL_MAP[rawName.toLowerCase()] ?? rawName;
            const toolCallId = typeof block.id === "string" ? block.id : "";
            const toolCall = {
              tool_use_id: toolCallId,
              name: mappedName,
              input: normalizePiToolInput(mappedName, block.arguments),
              result: null,
              resultTimestamp: null,
              is_error: false,
            };
            if (toolCallId) {
              pendingTools.set(toolCallId, toolCall);
            }
            turn.blocks.push({
              kind: "tool_use",
              text: "",
              tool_call: toolCall,
              timestamp: msgTs,
            });
          }
        }
        if (msg.stopReason === "error" && typeof msg.errorMessage === "string" && msg.errorMessage.trim()) {
          turn.blocks.push({
            kind: "text",
            text: `Error: ${msg.errorMessage.trim()}`,
            tool_call: null,
            timestamp: msgTs,
          });
        }
        return;
      }

      if (msg.role === "toolResult") {
        const toolCallId = typeof msg.toolCallId === "string" ? msg.toolCallId : "";
        const target = toolCallId ? pendingTools.get(toolCallId) : null;
        if (!target) return;
        target.result = extractPiText(msg.content);
        target.resultTimestamp = msgTs;
        target.is_error = Boolean(msg.isError);
        pendingTools.delete(toolCallId);
        return;
      }

      if (msg.role === "bashExecution") {
        const turn = ensureTurn(msgTs || "");
        const isError =
          Boolean(msg.cancelled) ||
          (typeof msg.exitCode === "number" && msg.exitCode !== 0);
        turn.blocks.push({
          kind: "tool_use",
          text: "",
          tool_call: {
            tool_use_id: typeof entry.id === "string" ? entry.id : "",
            name: "Bash",
            input: { command: typeof msg.command === "string" ? msg.command : "" },
            result: typeof msg.output === "string" ? msg.output : "",
            resultTimestamp: msgTs,
            is_error: isError,
          },
          timestamp: msgTs,
        });
      }
    },

    snapshot() {
      return turns.filter((t) => t.user_text || t.blocks.length > 0).map((t, idx) => ({
        ...t,
        index: idx + 1,
      }));
    },

    reset() {
      turns.length = 0;
      pendingTools.clear();
      currentTurn = null;
    },
  };
}

/**
 * Parse Pi session JSONL text into Turn[].
 */
export function parse(text) {
  const parser = createIncrementalParser();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      parser.push(JSON.parse(trimmed));
    } catch {
      continue;
    }
  }
  return parser.snapshot();
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === "object" && !Array.isArray(value);

const readTrimmedString = (value: unknown) =>
	typeof value === "string" && value.trim() ? value.trim() : null;

export const MAX_ACTIVE_MODULE_PRIORITY = 2;

export const readModuleArtifactPath = (input: unknown): string | null => {
	if (!isRecord(input)) return null;
	for (const key of ["modulePath", "module"]) {
		const pathValue = readTrimmedString(input[key]);
		if (pathValue) return pathValue;
	}
	if (isRecord(input.input)) return readModuleArtifactPath(input.input);
	return null;
};

export const readModulePriority = (moduleObject: unknown): number => {
	if (!isRecord(moduleObject)) return 2;
	const raw = moduleObject.priority;
	if (typeof raw === "number" && Number.isFinite(raw)) {
		return Math.trunc(raw);
	}
	if (typeof raw === "string" && raw.trim()) {
		const parsed = Number.parseInt(raw, 10);
		if (Number.isFinite(parsed)) return parsed;
	}
	return 2;
};

export const readModuleName = (moduleObject: unknown): string | null => {
	if (!isRecord(moduleObject)) return null;
	return (
		readTrimmedString(moduleObject.name) ??
		readTrimmedString(moduleObject.id) ??
		null
	);
};

export type PrioritizedModuleEntry<T> = {
	itemIndex: number;
	item: T;
	priority: number;
	name: string | null;
};

/**
 * Drops `priority >= 3` support/noise modules (tests, examples, build/packaging
 * boilerplate) whenever at least one core module (`priority <= 2`) exists, and
 * orders the remaining modules by priority ascending while preserving each
 * entry's original `itemIndex` for index-faithful downstream reconstruction.
 */
export const selectPrioritizedModuleEntries = <T>(
	entries: PrioritizedModuleEntry<T>[],
	maxPriority = MAX_ACTIVE_MODULE_PRIORITY,
): {
	selected: PrioritizedModuleEntry<T>[];
	skipped: PrioritizedModuleEntry<T>[];
} => {
	const hasActive = entries.some((entry) => entry.priority <= maxPriority);
	const selected = (
		hasActive
			? entries.filter((entry) => entry.priority <= maxPriority)
			: [...entries]
	).sort((left, right) => {
		if (left.priority !== right.priority) {
			return left.priority - right.priority;
		}
		return left.itemIndex - right.itemIndex;
	});
	const skipped = hasActive
		? entries.filter((entry) => entry.priority > maxPriority)
		: [];
	return { selected, skipped };
};

export const MAX_TRANSIENT_RATE_LIMIT_RETRIES = 3;

const RATE_LIMIT_ERROR_PATTERN =
	/\b429\b|rate[_ -]?limit|too many requests|overloaded_error/i;

export const isTransientRateLimitError = (
	errorMessage: string | null | undefined,
): boolean =>
	typeof errorMessage === "string" &&
	RATE_LIMIT_ERROR_PATTERN.test(errorMessage);

export const computeRateLimitRetryBackoffMs = (attempt: number): number => {
	const clamped = Math.max(1, Math.trunc(attempt));
	return Math.min(60_000, 15_000 * 2 ** (clamped - 1));
};

export const MAX_TRANSIENT_CONNECTION_RETRIES = 3;
export const MAX_TRANSIENT_TASK_RETRIES = Math.max(
	MAX_TRANSIENT_RATE_LIMIT_RETRIES,
	MAX_TRANSIENT_CONNECTION_RETRIES,
);

// Wording pi (undici/node) uses when a model request dies on the wire: the
// proxy or the provider went away mid-request, which says nothing about the
// task itself.
const TRANSIENT_CONNECTION_ERROR_PATTERN =
	/connection\.? error|other side closed|UND_ERR_(?:SOCKET|CONNECT|HEADERS_TIMEOUT|BODY_TIMEOUT)|ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|fetch failed|socket hang up|before secure TLS connection|\bInternal error: (?:500|502|503|504|520|524|525)\b/i;

// Quota, billing, auth and routing failures are final however they are worded.
const NON_RETRYABLE_TASK_ERROR_PATTERN =
	/insufficient_quota|out of budget|quota exceeded|billing|usage limit|not available in your region|invalid api key|unauthorized|\bInternal error: (?:401|402|403|404)\b/i;

export const isTransientConnectionError = (
	errorMessage: string | null | undefined,
): boolean =>
	typeof errorMessage === "string" &&
	TRANSIENT_CONNECTION_ERROR_PATTERN.test(errorMessage);

// Single gate for re-running a failed task: the failure must look transient
// and must not be one pi itself treats as final.
export const isTransientTaskError = (
	errorMessage: string | null | undefined,
): boolean =>
	typeof errorMessage === "string" &&
	(isTransientRateLimitError(errorMessage) ||
		isTransientConnectionError(errorMessage)) &&
	!NON_RETRYABLE_TASK_ERROR_PATTERN.test(errorMessage);

export const describeTransientTaskError = (errorMessage: string): string =>
	isTransientRateLimitError(errorMessage)
		? "Rate limited (429)"
		: "Transient model connection error";

export const FALSE_POSITIVE_SHORT_CIRCUIT_MIN_CONFIDENCE = 0.65;

const readNormalizedResult = (value: unknown): string | null => {
	if (!isRecord(value)) return null;
	const raw = readTrimmedString(value.result);
	return raw ? raw.toLowerCase().replace(/[\s-]+/g, "_") : null;
};

const readConfidenceNumber = (value: unknown): number | null => {
	if (!isRecord(value)) return null;
	const raw = value.confidence;
	if (typeof raw === "number" && Number.isFinite(raw)) {
		return raw;
	}
	return null;
};

/**
 * Short-circuits high-confidence `false_positive` conclusions from
 * `analyze-finding` so clear false positives do not burn 3–4 extra agent turns
 * through `critique-finding -> analyze-finding -> verify-finding -> triage-finding`.
 * Low-confidence false positives (< 0.65) still go to `critique-finding` for review.
 */
export const shouldShortCircuitFalsePositiveAnalysis = (
	stageOutput: unknown,
	minConfidence = FALSE_POSITIVE_SHORT_CIRCUIT_MIN_CONFIDENCE,
): boolean => {
	if (readNormalizedResult(stageOutput) !== "false_positive") {
		return false;
	}
	const confidence = readConfidenceNumber(stageOutput);
	return confidence === null || confidence >= minConfidence;
};

/**
 * Terminates a low-confidence `false_positive` once `critique-finding` agrees
 * (`stance === "convinced"`), avoiding an unnecessary second `analyze-finding`
 * turn plus `verify-finding` and `triage-finding`.
 */
export const shouldShortCircuitConvincedFalsePositiveCritique = (
	critiqueOutput: unknown,
	draftAnalysis: unknown,
): boolean => {
	if (!isRecord(critiqueOutput)) return false;
	const stance = readTrimmedString(critiqueOutput.stance)?.toLowerCase();
	if (stance !== "convinced") return false;
	return readNormalizedResult(draftAnalysis) === "false_positive";
};

/**
 * Skips `triage-finding` when `verify-finding` explicitly refuted the finding
 * (`result === "false"`). The verification result is already projected to the DB.
 */
export const shouldShortCircuitRefutedVerification = (
	stageOutput: unknown,
): boolean => readNormalizedResult(stageOutput) === "false";

export const TARGET_DEDUP_LINE_TOLERANCE = 5;

export type TargetFingerprint = {
	filePath: string;
	line: number | null;
	nameKey: string | null;
};

const normalizeFilePath = (value: unknown): string | null => {
	const raw = readTrimmedString(value);
	if (!raw) return null;
	return raw
		.replace(/\\/g, "/")
		.replace(/^\/workspace\/repo\/+/, "")
		.replace(/^\.\//, "")
		.replace(/^\/+/, "")
		.toLowerCase();
};

const normalizeTargetNameKey = (value: unknown): string | null => {
	const raw = readTrimmedString(value);
	if (!raw) return null;
	const cleaned = raw
		.toLowerCase()
		.replace(/[^a-z0-9_]+/g, " ")
		.trim();
	return cleaned || null;
};

const readIntegerLine = (value: unknown): number | null => {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return Math.trunc(value);
	}
	if (typeof value === "string" && /^\d+$/.test(value.trim())) {
		const parsed = Number.parseInt(value.trim(), 10);
		return parsed > 0 ? parsed : null;
	}
	return null;
};

export const readTargetArtifactPath = (input: unknown): string | null => {
	if (!isRecord(input)) return null;
	for (const key of ["targetPath", "functionPath", "target"]) {
		const pathValue = readTrimmedString(input[key]);
		if (pathValue) return pathValue;
	}
	if (isRecord(input.input)) return readTargetArtifactPath(input.input);
	return null;
};

export const toTargetFingerprint = (
	targetObject: unknown,
): TargetFingerprint | null => {
	if (!isRecord(targetObject)) return null;
	const filePath = normalizeFilePath(targetObject.filePath);
	if (!filePath) return null;
	const line = readIntegerLine(targetObject.line);
	const nameKey = normalizeTargetNameKey(
		targetObject.targetName ?? targetObject.name ?? targetObject.functionName,
	);
	if (line === null && !nameKey) return null;
	return { filePath, line, nameKey };
};

/**
 * Sibling `identify-target` tasks (one per vulnerability class) frequently emit
 * the exact same function/file+line for `scan-target`, even though `scan-target`
 * scans all applicable vulnerability classes on its target. Deduplicating targets
 * that point to the same file and within ±5 lines (or identical normalized target
 * name when line is absent) avoids scanning the same function 3–4 times.
 */
export const sameTargetFingerprint = (
	left: TargetFingerprint,
	right: TargetFingerprint,
): boolean => {
	if (left.filePath !== right.filePath) return false;
	if (left.line !== null && right.line !== null) {
		return Math.abs(left.line - right.line) <= TARGET_DEDUP_LINE_TOLERANCE;
	}
	if (left.nameKey && right.nameKey) {
		return left.nameKey === right.nameKey;
	}
	return false;
};

export const isDuplicateTargetFingerprint = (
	target: TargetFingerprint | null,
	existing: TargetFingerprint[],
): boolean => {
	if (!target) return false;
	return existing.some((entry) => sameTargetFingerprint(target, entry));
};

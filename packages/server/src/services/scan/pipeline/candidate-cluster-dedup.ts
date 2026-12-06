/**
 * Cross-task candidate cluster dedup for the scan-target → analyze-finding
 * fan-out.
 *
 * Sibling scan-target tasks (module × vulnerability-class lenses) routinely
 * examine overlapping code and report the same root cause with different
 * wording. Every copy would otherwise run its own analyze⇄critique loop.
 * A cluster is `(filePath, line ± window, normalized vulnerability-type
 * token set)`; within a cluster only the first dispatched candidate runs the
 * analysis chain. rootCauseKey is not usable for this — cross-task model
 * output does not normalize (measured: 89 candidates over 24 locations but
 * only 3 shared keys).
 *
 * Clustering was calibrated on a real full-scan job: line-window + jaccard
 * >= 0.5 converged 89 candidates to 42 clusters while exact
 * (file, line, type) only reached 63 (misses wording variants) and
 * line-bucketing reached 16 (collapses distinct root causes).
 */

const CLUSTER_LINE_WINDOW = 2;
const CLUSTER_MIN_JACCARD = 0.5;
const CLUSTER_MIN_OVERLAP = 0.67;
const CLUSTER_MIN_OVERLAP_TOKENS = 2;

const CLUSTER_TOKEN_STOPWORDS = new Set([
	"the",
	"a",
	"an",
	"of",
	"in",
	"on",
	"and",
	"or",
	"to",
	"for",
	"via",
	"through",
	"with",
	"from",
	"by",
	"at",
	"is",
	"are",
	"can",
	"may",
	"when",
	"without",
	"into",
	"over",
	"that",
	"this",
	"it",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === "object" && !Array.isArray(value);

const readTrimmedString = (value: unknown) =>
	typeof value === "string" && value.trim() ? value.trim() : null;

const readLine = (value: unknown): number | null => {
	if (typeof value === "number" && Number.isFinite(value)) {
		return Math.trunc(value);
	}
	if (typeof value === "string" && value.trim()) {
		const parsed = Number.parseInt(value, 10);
		if (Number.isFinite(parsed)) return parsed;
	}
	return null;
};

const looksLikeCandidateRecord = (record: Record<string, unknown>) =>
	"filePath" in record || "line" in record || "vulnerabilityType" in record;

/** The candidate object rides in the edge input as `candidate`/`candidatePath` (or directly). */
export const readCandidateObject = (
	input: unknown,
): Record<string, unknown> | null => {
	if (!isRecord(input)) return null;
	for (const key of ["candidate", "candidatePath"]) {
		if (isRecord(input[key])) return input[key];
	}
	if (isRecord(input.input)) {
		const nested = readCandidateObject(input.input);
		if (nested) return nested;
	}
	if (looksLikeCandidateRecord(input)) return input;
	return null;
};

/** Reads the candidate artifact container path when `candidatePath` is a path string. */
export const readCandidateArtifactPath = (input: unknown): string | null => {
	if (!isRecord(input)) return null;
	for (const key of ["candidatePath", "candidate"]) {
		const candidatePath = readTrimmedString(input[key]);
		if (candidatePath) return candidatePath;
	}
	if (isRecord(input.input)) return readCandidateArtifactPath(input.input);
	return null;
};

const candidateTypeTokens = (vulnerabilityType: unknown): Set<string> => {
	const raw = readTrimmedString(vulnerabilityType);
	if (!raw) return new Set();
	return new Set(
		raw
			.toLowerCase()
			.split(/[^a-z]+/)
			.filter(
				(token) => token.length >= 4 && !CLUSTER_TOKEN_STOPWORDS.has(token),
			),
	);
};

export type CandidateCluster = {
	filePath: string;
	line: number;
	tokens: Set<string>;
};

const toCluster = (
	candidate: Record<string, unknown>,
): CandidateCluster | null => {
	const filePath = readTrimmedString(candidate.filePath);
	const line = readLine(candidate.line);
	if (!filePath || line === null) return null;
	return {
		filePath,
		line,
		tokens: candidateTypeTokens(candidate.vulnerabilityType),
	};
};

export const toCandidateCluster = (input: unknown): CandidateCluster | null => {
	const candidate = readCandidateObject(input);
	if (!candidate) return null;
	return toCluster(candidate);
};

const tokensSimilar = (a: Set<string>, b: Set<string>) => {
	const union = new Set([...a, ...b]).size;
	if (union === 0) return false;
	const intersection = [...a].filter((token) => b.has(token)).length;
	if (intersection / union >= CLUSTER_MIN_JACCARD) return true;
	const minSize = Math.min(a.size, b.size);
	return (
		minSize >= CLUSTER_MIN_OVERLAP_TOKENS &&
		intersection / minSize >= CLUSTER_MIN_OVERLAP
	);
};

export const sameCandidateCluster = (
	a: CandidateCluster,
	b: CandidateCluster,
) =>
	a.filePath === b.filePath &&
	Math.abs(a.line - b.line) <= CLUSTER_LINE_WINDOW &&
	tokensSimilar(a.tokens, b.tokens);

export const collectDispatchedCandidateClusters = (
	inputs: Array<{ input?: unknown }>,
): CandidateCluster[] => {
	const clusters: CandidateCluster[] = [];
	for (const item of inputs) {
		const cluster = toCandidateCluster(item?.input);
		if (cluster) clusters.push(cluster);
	}
	return clusters;
};

export const isDuplicateCandidateCluster = (
	candidate: unknown,
	dispatched: CandidateCluster[],
): boolean => {
	const cluster = toCandidateCluster(candidate);
	if (!cluster) return false;
	return dispatched.some((existing) => sameCandidateCluster(cluster, existing));
};

export const filterDuplicateCandidateClusters = (
	inputs: unknown[],
	dispatched: CandidateCluster[],
): { kept: unknown[]; droppedCount: number } => {
	const clusters = [...dispatched];
	const kept: unknown[] = [];
	let droppedCount = 0;
	for (const input of inputs) {
		const cluster = toCandidateCluster(input);
		if (
			cluster &&
			clusters.some((existing) => sameCandidateCluster(cluster, existing))
		) {
			droppedCount += 1;
			continue;
		}
		// Unclusterable candidates (missing file/line) always pass, and
		// clusterable ones register so intra-batch copies collapse too.
		if (cluster) clusters.push(cluster);
		kept.push(input);
	}
	return { kept, droppedCount };
};

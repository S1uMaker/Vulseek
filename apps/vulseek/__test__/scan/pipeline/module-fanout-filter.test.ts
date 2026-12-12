import {
	computeRateLimitRetryBackoffMs,
	describeTransientTaskError,
	isDuplicateTargetFingerprint,
	isTransientConnectionError,
	isTransientRateLimitError,
	isTransientTaskError,
	MAX_TRANSIENT_TASK_RETRIES,
	readModuleArtifactPath,
	readModuleName,
	readModulePriority,
	readTargetArtifactPath,
	selectPrioritizedModuleEntries,
	shouldShortCircuitConvincedFalsePositiveCritique,
	shouldShortCircuitFalsePositiveAnalysis,
	shouldShortCircuitRefutedVerification,
	toTargetFingerprint,
} from "@vulseek/server/services/scan/pipeline/module-fanout-filter";
import { describe, expect, it } from "vitest";

describe("module-fanout-filter", () => {
	it("skips priority >= 3 noise modules and sorts core modules by priority ascending while preserving itemIndex", () => {
		const entries = [
			{
				itemIndex: 0,
				item: { modulePath: "/task/build.json" },
				priority: 3,
				name: "cJSON Build, Install, and Packaging",
			},
			{
				itemIndex: 1,
				item: { modulePath: "/task/core.json" },
				priority: 0,
				name: "cJSON Core JSON Library",
			},
			{
				itemIndex: 2,
				item: { modulePath: "/task/example.json" },
				priority: 3,
				name: "cJSON Example CLI",
			},
			{
				itemIndex: 3,
				item: { modulePath: "/task/fuzz.json" },
				priority: 2,
				name: "cJSON Fuzzing Harnesses",
			},
			{
				itemIndex: 4,
				item: { modulePath: "/task/utils.json" },
				priority: 0,
				name: "cJSON JSON Pointer, Patch, and Merge Patch Utilities",
			},
			{
				itemIndex: 5,
				item: { modulePath: "/task/tests.json" },
				priority: 3,
				name: "cJSON Unit and Regression Test Suite",
			},
		];

		const { selected, skipped } = selectPrioritizedModuleEntries(entries);

		expect(selected.map((e) => [e.itemIndex, e.priority, e.name])).toEqual([
			[1, 0, "cJSON Core JSON Library"],
			[4, 0, "cJSON JSON Pointer, Patch, and Merge Patch Utilities"],
			[3, 2, "cJSON Fuzzing Harnesses"],
		]);
		expect(skipped.map((e) => e.itemIndex)).toEqual([0, 2, 5]);
	});

	it("keeps all modules if every emitted module has priority >= 3", () => {
		const entries = [
			{ itemIndex: 0, item: {}, priority: 3, name: "only-config" },
			{ itemIndex: 1, item: {}, priority: 3, name: "only-scripts" },
		];
		const { selected, skipped } = selectPrioritizedModuleEntries(entries);
		expect(selected.map((e) => e.itemIndex)).toEqual([0, 1]);
		expect(skipped).toEqual([]);
	});

	it("reads module artifact paths, priority, and names safely", () => {
		expect(readModuleArtifactPath({ modulePath: "/task/core.json" })).toBe(
			"/task/core.json",
		);
		expect(readModulePriority({ priority: 0 })).toBe(0);
		expect(readModulePriority({ priority: "3" })).toBe(3);
		expect(readModulePriority(null)).toBe(2);
		expect(readModuleName({ name: "Core" })).toBe("Core");
	});

	it("detects transient 429 rate-limit errors and computes capped exponential backoff", () => {
		expect(
			isTransientRateLimitError(
				'Internal error: 429: {"type":"rate_limit_error","message":"Rate limit exceeded. Please try again later."}',
			),
		).toBe(true);
		expect(isTransientRateLimitError("Too Many Requests")).toBe(true);
		expect(isTransientRateLimitError("Invalid JSON output")).toBe(false);
		expect(isTransientRateLimitError(null)).toBe(false);

		expect(computeRateLimitRetryBackoffMs(1)).toBe(30_000);
		expect(computeRateLimitRetryBackoffMs(2)).toBe(60_000);
		expect(computeRateLimitRetryBackoffMs(3)).toBe(120_000);
		expect(computeRateLimitRetryBackoffMs(4)).toBe(240_000);
		expect(computeRateLimitRetryBackoffMs(6)).toBe(240_000);
		expect(
			computeRateLimitRetryBackoffMs(
				1,
				"Internal error: 429: Too many requests, Retry-After: 180",
			),
		).toBe(180_000);
		expect(
			computeRateLimitRetryBackoffMs(
				1,
				'Internal error: 429: {"retry_after": 600}',
			),
		).toBe(300_000);
	});

	it("detects transient model connection errors without re-running tasks that cannot recover", () => {
		const connectionErrors = [
			"Internal error: Connection error.: other side closed (UND_ERR_SOCKET)",
			"Internal error: Connection error.: Client network socket disconnected before secure TLS connection was established (ECONNRESET)",
			"Internal error: Connection error.: connect ECONNREFUSED 192.168.48.1:33346",
			"Internal error: Connection error.: Headers Timeout Error (UND_ERR_HEADERS_TIMEOUT)",
			"Internal error: The operation was aborted.",
			"Internal error: TypeError: fetch failed",
			"Internal error: 503: Service temporarily unavailable",
		];
		for (const message of connectionErrors) {
			expect(isTransientConnectionError(message)).toBe(true);
			expect(isTransientTaskError(message)).toBe(true);
		}

		const finalErrors = [
			'Internal error: 403: {"message":"This model is not available in your region."}',
			'Internal error: 429: {"type":"insufficient_quota","message":"You exceeded your current quota"}',
			"Internal error: 400: Reasoning is mandatory for this endpoint and cannot be disabled.",
			"ACP prompt timed out after 1800s without agent response",
			"Unresolved prompt template variable: {{ 1/0 }}",
			"Invalid JSON output",
			"ACP driver exited with code 1",
		];
		for (const message of finalErrors) {
			expect(isTransientTaskError(message)).toBe(false);
		}

		// A 429 stays re-runnable unless it reports an exhausted quota, and the
		// rate-limit classifier itself keeps its original meaning.
		expect(isTransientTaskError("Internal error: 429: rate limited")).toBe(
			true,
		);
		expect(
			isTransientTaskError(
				"Internal error: 429: rate limit exceeded, out of budget",
			),
		).toBe(false);
		expect(
			isTransientRateLimitError("Internal error: 429: out of budget"),
		).toBe(true);
		expect(isTransientConnectionError(null)).toBe(false);
		expect(isTransientTaskError(undefined)).toBe(false);
		expect(MAX_TRANSIENT_TASK_RETRIES).toBe(4);
		expect(describeTransientTaskError("Internal error: 429: slow down")).toBe(
			"Rate limited (429)",
		);
		expect(describeTransientTaskError("other side closed")).toBe(
			"Transient model connection error",
		);
	});

	it("short-circuits confident false_positive analyses while preserving uncertain and positive findings", () => {
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "false_positive",
				confidence: 0.85,
			}),
		).toBe(true);
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "false_positive",
				confidence: null,
			}),
		).toBe(true);
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "false_positive",
				confidence: 0.45,
			}),
		).toBe(false);
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "real_vulnerability",
				confidence: 0.95,
			}),
		).toBe(false);
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "likely_vulnerability",
				confidence: 0.8,
			}),
		).toBe(false);
		expect(
			shouldShortCircuitFalsePositiveAnalysis({
				result: "plausible_but_unproven",
				confidence: 0.6,
			}),
		).toBe(false);
	});

	it("short-circuits convinced critique responses on false_positive drafts only", () => {
		expect(
			shouldShortCircuitConvincedFalsePositiveCritique(
				{ stance: "convinced" },
				{ result: "false_positive" },
			),
		).toBe(true);
		expect(
			shouldShortCircuitConvincedFalsePositiveCritique(
				{ stance: "object" },
				{ result: "false_positive" },
			),
		).toBe(false);
		expect(
			shouldShortCircuitConvincedFalsePositiveCritique(
				{ stance: "convinced" },
				{ result: "real_vulnerability" },
			),
		).toBe(false);
	});

	it("short-circuits refuted verify-finding results only when result is false", () => {
		expect(shouldShortCircuitRefutedVerification({ result: "false" })).toBe(
			true,
		);
		expect(shouldShortCircuitRefutedVerification({ result: "true" })).toBe(
			false,
		);
		expect(shouldShortCircuitRefutedVerification({ result: "likely" })).toBe(
			false,
		);
		expect(shouldShortCircuitRefutedVerification(null)).toBe(false);
	});

	it("deduplicates cross-class targets pointing to the same file and function line", () => {
		expect(
			readTargetArtifactPath({ targetPath: "/task/targets/t1.json" }),
		).toBe("/task/targets/t1.json");
		const existing = [
			toTargetFingerprint({
				filePath: "/workspace/repo/cJSON.c",
				line: 898,
				targetName: "print_string_ptr",
			}),
			toTargetFingerprint({
				filePath: "cJSON_Utils.c",
				line: 1141,
				targetName: "generate_patch",
			}),
			toTargetFingerprint({
				filePath: "cJSON_Utils.c",
				line: 348,
				targetName: "decode_pointer_inplace",
			}),
		].filter((item): item is NonNullable<typeof item> => item !== null);

		// Exact & ±5 line sibling class duplicates are skipped
		expect(
			isDuplicateTargetFingerprint(
				toTargetFingerprint({
					filePath: "cJSON.c",
					line: 898,
					targetName: "print_string_ptr integer overflow",
				}),
				existing,
			),
		).toBe(true);
		expect(
			isDuplicateTargetFingerprint(
				toTargetFingerprint({
					filePath: "cJSON_Utils.c",
					line: 1136,
					targetName: "generate_patch heap overflow",
				}),
				existing,
			),
		).toBe(true);

		// Nearby but distinct functions (> 5 lines apart) are preserved
		expect(
			isDuplicateTargetFingerprint(
				toTargetFingerprint({
					filePath: "cJSON_Utils.c",
					line: 359,
					targetName: "get_object_item",
				}),
				existing,
			),
		).toBe(false);
		expect(
			isDuplicateTargetFingerprint(
				toTargetFingerprint({
					filePath: "cJSON.c",
					line: 400,
					targetName: "cJSON_SetValuestring",
				}),
				existing,
			),
		).toBe(false);
	});
});

import {
	buildCandidateResultPatch,
	compareCandidateResultVersions,
	getCandidateResultRank,
} from "@vulseek/server/services/scan/persistence/candidate-result";
import { describe, expect, it } from "vitest";

describe("candidate stage results", () => {
	it("assigns stable ranks for analysis and verification outcomes", () => {
		expect(getCandidateResultRank("real_vulnerability")).toBe(4);
		expect(getCandidateResultRank("likely_vulnerability")).toBe(3);
		expect(getCandidateResultRank("true")).toBe(4);
		expect(getCandidateResultRank("false")).toBe(0);
		expect(getCandidateResultRank(null)).toBe(-1);
	});

	it("accepts a newer result and rejects a stale result", () => {
		expect(
			compareCandidateResultVersions(
				{ resultAt: "2026-07-13T10:00:01.000Z", taskId: "new" },
				{ resultAt: "2026-07-13T10:00:00.000Z", taskId: "old" },
			),
		).toBeGreaterThan(0);
		expect(
			compareCandidateResultVersions(
				{ resultAt: "2026-07-13T10:00:00.000Z", taskId: "old" },
				{ resultAt: "2026-07-13T10:00:01.000Z", taskId: "new" },
			),
		).toBeLessThan(0);
	});

	it("builds only the candidate stage patch for a validated task output", () => {
		expect(
			buildCandidateResultPatch({
				taskId: "task-1",
				stageName: "verify-finding",
				output: { id: "result-1", result: "likely" },
				resultAt: "2026-07-13T10:00:00.000Z",
			}),
		).toEqual({
			verificationTaskId: "task-1",
			verificationMessageId: null,
			verificationOutput: { id: "result-1", result: "likely" },
			verificationResult: "likely",
			verificationRank: 3,
			verificationResultAt: "2026-07-13T10:00:00.000Z",
		});
		expect(
			buildCandidateResultPatch({
				taskId: "task-1",
				messageId: "to-9",
				stageName: "verify-finding",
				output: { id: "result-1", result: "likely" },
				resultAt: "2026-07-13T10:00:00.000Z",
			}),
		).toMatchObject({
			verificationTaskId: "task-1",
			verificationMessageId: "to-9",
		});
	});

	it("normalizes boolean verification results to strings", () => {
		expect(
			buildCandidateResultPatch({
				taskId: "task-1",
				stageName: "verify-finding",
				output: { id: "result-1", result: true },
				resultAt: "2026-07-13T10:00:00.000Z",
			}),
		).toMatchObject({
			verificationOutput: { id: "result-1", result: "true" },
			verificationResult: "true",
			verificationRank: 4,
		});
	});

	it("caps verify=true at likely when analysis was unconfirmed", () => {
		expect(
			buildCandidateResultPatch({
				taskId: "task-2",
				stageName: "verify-finding",
				output: { id: "result-2", result: "true" },
				resultAt: "2026-07-13T10:00:00.000Z",
				context: { analysisResult: "likely_vulnerability" },
			}),
		).toMatchObject({
			verificationOutput: { id: "result-2", result: "likely" },
			verificationResult: "likely",
			verificationRank: 3,
		});

		expect(
			buildCandidateResultPatch({
				taskId: "task-3",
				stageName: "verify-finding",
				output: { id: "result-3", result: "true" },
				resultAt: "2026-07-13T10:00:00.000Z",
				context: { analysisResult: "real_vulnerability" },
			}),
		).toMatchObject({
			verificationOutput: { id: "result-3", result: "true" },
			verificationResult: "true",
			verificationRank: 4,
		});
	});

	it("routes verify=likely findings with no disqualifier to needs_review during triage", () => {
		expect(
			buildCandidateResultPatch({
				taskId: "task-4",
				stageName: "triage-finding",
				output: {
					id: "triage-4",
					result: "security_issue",
					disqualifier: null,
				},
				resultAt: "2026-07-13T10:00:00.000Z",
				context: { verificationResult: "likely" },
			}),
		).toMatchObject({
			triageOutput: {
				id: "triage-4",
				result: "needs_review",
				disqualifier: null,
			},
			triageResult: "needs_review",
		});

		expect(
			buildCandidateResultPatch({
				taskId: "task-5",
				stageName: "triage-finding",
				output: {
					id: "triage-5",
					result: "hardening",
					disqualifier: "D-4",
				},
				resultAt: "2026-07-13T10:00:00.000Z",
				context: { verificationResult: "likely" },
			}),
		).toMatchObject({
			triageOutput: {
				id: "triage-5",
				result: "hardening",
				disqualifier: "D-4",
			},
			triageResult: "hardening",
		});
	});
});

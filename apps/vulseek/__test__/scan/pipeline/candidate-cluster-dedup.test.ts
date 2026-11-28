import {
	collectDispatchedCandidateClusters,
	filterDuplicateCandidateClusters,
	isDuplicateCandidateCluster,
	readCandidateObject,
} from "@vulseek/server/services/scan/pipeline/candidate-cluster-dedup";
import { describe, expect, it } from "vitest";

const candidate = (overrides: Record<string, unknown>) => ({
	id: "c1",
	claim: "some claim",
	filePath: "src/server.js",
	line: 25,
	vulnerabilityType: "Sensitive error and path information disclosure",
	...overrides,
});

describe("candidate-cluster-dedup", () => {
	it("reads the candidate object from both input shapes", () => {
		const c = candidate({});
		expect(readCandidateObject({ candidate: c })).toEqual(c);
		expect(readCandidateObject({ candidatePath: c })).toEqual(c);
		expect(readCandidateObject({ input: { candidate: c } })).toEqual(c);
		expect(readCandidateObject({ candidatePath: "/task/x.json" })).toBeNull();
	});

	it("flags same-file nearby-line candidates with similar types as duplicates", () => {
		const dispatched = collectDispatchedCandidateClusters([
			{ input: { candidate: candidate({}) } },
		]);
		expect(
			isDuplicateCandidateCluster(
				candidate({
					id: "c2",
					vulnerabilityType: "sensitive error and path information disclosure",
					line: 26,
				}),
				dispatched,
			),
		).toBe(true);
	});

	it("keeps genuinely different root causes at the same location", () => {
		const dispatched = collectDispatchedCandidateClusters([
			{ input: { candidate: candidate({}) } },
		]);
		expect(
			isDuplicateCandidateCluster(
				candidate({
					id: "c3",
					vulnerabilityType:
						"Privilege escalation through unvalidated role assignment",
				}),
				dispatched,
			),
		).toBe(false);
	});

	it("keeps candidates in other files or far lines", () => {
		const dispatched = collectDispatchedCandidateClusters([
			{ input: { candidate: candidate({}) } },
		]);
		expect(
			isDuplicateCandidateCluster(
				candidate({ id: "c4", filePath: "src/admin.js", line: 22 }),
				dispatched,
			),
		).toBe(false);
		expect(
			isDuplicateCandidateCluster(
				candidate({ id: "c5", line: 90 }),
				dispatched,
			),
		).toBe(false);
	});

	it("keeps candidates that cannot be clustered (missing file/line)", () => {
		const dispatched = collectDispatchedCandidateClusters([
			{ input: { candidate: candidate({}) } },
		]);
		expect(
			isDuplicateCandidateCluster(
				candidate({ id: "c6", filePath: null, line: null }),
				dispatched,
			),
		).toBe(false);
	});

	it("filter keeps first occurrence and drops intra- and cross-batch copies", () => {
		const dispatched = collectDispatchedCandidateClusters([
			{ input: { candidate: candidate({ id: "already-running" }) } },
		]);
		const { kept, droppedCount } = filterDuplicateCandidateClusters(
			[
				candidate({
					id: "first",
					vulnerabilityType:
						"Unbounded tar archive generation denial of service",
				}),
				candidate({
					id: "copy",
					line: 24,
					vulnerabilityType: "sensitive error information disclosure",
				}),
				candidate({ id: "unclusterable", filePath: null, line: null }),
			],
			dispatched,
		);
		expect(kept.map((item) => (item as { id: string }).id)).toEqual([
			"first",
			"unclusterable",
		]);
		expect(droppedCount).toBe(1);
	});
});

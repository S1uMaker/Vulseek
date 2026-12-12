import assert from "node:assert/strict";
import test from "node:test";
import {
	dispatchStageLoopPhase,
	getLaunchablePendingStageNames,
	getPollableStageNames,
	groupActiveTasksByStage,
	type RuntimeLoopSnapshot,
} from "./runtime-loop-snapshot";

const snapshot = (
	input: Partial<RuntimeLoopSnapshot>,
): RuntimeLoopSnapshot => ({
	status: "running",
	activeCountByStage: new Map(),
	activeTasksByStage: new Map(),
	pendingTargets: [],
	pendingTaskMetadata: [],
	pendingMessageCountBySourceStage: new Map(),
	stagePolicies: new Map(),
	statusCounts: [],
	...input,
});

test("does not poll stages without pending Messages", () => {
	assert.deepEqual(
		getPollableStageNames(
			snapshot({
				stagePolicies: new Map([
					["hunter", { stageName: "hunter", disabled: false, concurrency: 8 }],
				]),
			}),
		),
		[],
	);
});

test("launches pending database tasks even when Redis has no Messages", () => {
	assert.deepEqual(
		getLaunchablePendingStageNames(
			snapshot({
				pendingTargets: [
					{
						taskId: "orch-root",
						stageName: "orchestrator",
						groupInstanceId: null,
					},
				],
				stagePolicies: new Map([
					[
						"orchestrator",
						{
							stageName: "orchestrator",
							disabled: false,
							concurrency: 1,
						},
					],
					["hunter", { stageName: "hunter", disabled: false, concurrency: 8 }],
				]),
			}),
		),
		["orchestrator"],
	);
});

test("polls stages with pending Messages and available concurrency", () => {
	assert.deepEqual(
		getPollableStageNames(
			snapshot({
				activeCountByStage: new Map([
					["hunter", 1],
					["orchestrator", 1],
				]),
				pendingMessageCountBySourceStage: new Map([
					["hunter", 4],
					["orchestrator", 2],
				]),
				stagePolicies: new Map([
					["hunter", { stageName: "hunter", disabled: false, concurrency: 8 }],
					[
						"orchestrator",
						{ stageName: "orchestrator", disabled: false, concurrency: 1 },
					],
					[
						"verify-finding",
						{ stageName: "verify-finding", disabled: false, concurrency: 1 },
					],
				]),
			}),
		),
		["hunter"],
	);
});

test("groups active tasks with one database result", () => {
	const grouped = groupActiveTasksByStage([
		{ taskId: "one", stageName: "research-scope" },
		{ taskId: "two", stageName: "research-scope" },
		{ taskId: "three", stageName: "track-review" },
	]);

	assert.deepEqual(
		[...grouped.entries()].map(([stageName, tasks]) => [
			stageName,
			tasks.map((task) => task.taskId),
		]),
		[
			["research-scope", ["one", "two"]],
			["track-review", ["three"]],
		],
	);
});

test("launches re-queued pending tasks before back-filling new inbox messages", async () => {
	const callOrder: string[] = [];
	const pass = await dispatchStageLoopPhase({
		snapshot: snapshot({
			activeCountByStage: new Map([["analyze-finding", 1]]),
			pendingTargets: [
				{
					taskId: "retry-task-1",
					stageName: "analyze-finding",
					groupInstanceId: null,
				},
			],
			pendingMessageCountBySourceStage: new Map([["analyze-finding", 12]]),
			stagePolicies: new Map([
				[
					"analyze-finding",
					{ stageName: "analyze-finding", disabled: false, concurrency: 2 },
				],
			]),
		}),
		launchPendingStage: async ({ activeCount, concurrencyLimit }) => {
			callOrder.push(`pending:${activeCount}/${concurrencyLimit}`);
			return activeCount < concurrencyLimit ? 1 : 0;
		},
		backfillStage: async ({ activeCount, concurrencyLimit }) => {
			callOrder.push(`backfill:${activeCount}/${concurrencyLimit}`);
			return activeCount < concurrencyLimit ? 1 : 0;
		},
	});

	assert.equal(pass.stopped, false);
	if (!pass.stopped) {
		assert.deepEqual(callOrder, ["pending:1/2", "backfill:2/2"]);
		assert.equal(pass.pendingLaunchCount, 1);
		assert.equal(pass.stageBackfillLaunchedCount, 0);
	}
});

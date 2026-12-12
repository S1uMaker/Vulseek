export type PendingQueueTarget = {
	taskId: string;
	stageName: string;
	groupInstanceId: string | null;
};

export type StageRuntimePolicy = {
	stageName: string;
	disabled: boolean;
	concurrency: number;
};

export type RuntimeLoopSnapshot<
	TActiveTask = unknown,
	TPendingTask = unknown,
> = {
	status: string | null;
	activeCountByStage: Map<string, number>;
	activeTasksByStage: Map<string, TActiveTask[]>;
	pendingTargets: PendingQueueTarget[];
	pendingTaskMetadata: TPendingTask[];
	pendingMessageCountBySourceStage: Map<string, number>;
	stagePolicies: Map<string, StageRuntimePolicy>;
	statusCounts: Array<{ stageName: string; status: string; count: number }>;
};

const stageHasLaunchCapacity = (
	snapshot: RuntimeLoopSnapshot,
	policy: StageRuntimePolicy,
) =>
	(snapshot.activeCountByStage.get(policy.stageName) ?? 0) < policy.concurrency;

export const getPollableStageNames = (snapshot: RuntimeLoopSnapshot) =>
	[...snapshot.stagePolicies.values()]
		.filter((policy) => {
			if (policy.disabled) {
				return false;
			}
			if (
				(snapshot.pendingMessageCountBySourceStage.get(policy.stageName) ??
					0) <= 0
			) {
				return false;
			}
			return stageHasLaunchCapacity(snapshot, policy);
		})
		.map((policy) => policy.stageName);

export const getLaunchablePendingStageNames = (snapshot: RuntimeLoopSnapshot) =>
	[...snapshot.stagePolicies.values()]
		.filter((policy) => {
			if (policy.disabled) {
				return false;
			}
			if (
				!snapshot.pendingTargets.some(
					(task) => task.stageName === policy.stageName,
				)
			) {
				return false;
			}
			return stageHasLaunchCapacity(snapshot, policy);
		})
		.map((policy) => policy.stageName);

export const groupActiveTasksByStage = <T extends { stageName: string }>(
	tasks: T[],
) => {
	const grouped = new Map<string, T[]>();
	for (const task of tasks) {
		const stageTasks = grouped.get(task.stageName) ?? [];
		stageTasks.push(task);
		grouped.set(task.stageName, stageTasks);
	}
	return grouped;
};

export type StageDispatchTiming = {
	stageName: string;
	elapsedMs: number;
	launchedCount: number;
};

export type StageDispatchArgs = {
	stageName: string;
	concurrencyLimit: number;
	activeCount: number;
	enabled: boolean;
};

/**
 * Coordinates one loop dispatch pass: launches existing `pending` tasks (e.g.,
 * transient retries waiting in the DB) before back-filling new inbox messages,
 * carrying `launchedByStage` forward so re-queued tasks are never starved by a
 * full inbox.
 */
export const dispatchStageLoopPhase = async (input: {
	snapshot: RuntimeLoopSnapshot;
	initialLaunchedByStage?: Map<string, number>;
	isStopRequested?: () => boolean;
	launchPendingStage: (args: StageDispatchArgs) => Promise<number>;
	backfillStage: (args: StageDispatchArgs) => Promise<number>;
}) => {
	const launchedByStage = new Map<string, number>(input.initialLaunchedByStage);
	const isStopRequested = input.isStopRequested ?? (() => false);

	const pendingLaunchStartedAt = Date.now();
	let pendingLaunchCount = 0;
	const pendingLaunchTimings: StageDispatchTiming[] = [];
	for (const stageName of getLaunchablePendingStageNames(input.snapshot)) {
		if (isStopRequested()) {
			return { stopped: true as const };
		}
		const policy = input.snapshot.stagePolicies.get(stageName);
		if (!policy) continue;
		const stageStartedAt = Date.now();
		const launchedCount = await input.launchPendingStage({
			stageName,
			concurrencyLimit: policy.concurrency,
			activeCount:
				(input.snapshot.activeCountByStage.get(stageName) ?? 0) +
				(launchedByStage.get(stageName) ?? 0),
			enabled: !policy.disabled,
		});
		pendingLaunchTimings.push({
			stageName,
			elapsedMs: Date.now() - stageStartedAt,
			launchedCount,
		});
		pendingLaunchCount += launchedCount;
		launchedByStage.set(
			stageName,
			(launchedByStage.get(stageName) ?? 0) + launchedCount,
		);
	}
	const pendingLaunchElapsedMs = Date.now() - pendingLaunchStartedAt;

	const stageBackfillTimings: StageDispatchTiming[] = [];
	let stageBackfillLaunchedCount = 0;
	for (const stageName of getPollableStageNames(input.snapshot)) {
		if (isStopRequested()) {
			return { stopped: true as const };
		}
		const policy = input.snapshot.stagePolicies.get(stageName);
		if (!policy) continue;
		const stageStartedAt = Date.now();
		const launchedCount = await input.backfillStage({
			stageName,
			concurrencyLimit: policy.concurrency,
			activeCount:
				(input.snapshot.activeCountByStage.get(stageName) ?? 0) +
				(launchedByStage.get(stageName) ?? 0),
			enabled: !policy.disabled,
		});
		stageBackfillTimings.push({
			stageName,
			elapsedMs: Date.now() - stageStartedAt,
			launchedCount,
		});
		stageBackfillLaunchedCount += launchedCount;
		launchedByStage.set(
			stageName,
			(launchedByStage.get(stageName) ?? 0) + launchedCount,
		);
	}

	return {
		stopped: false as const,
		launchedByStage,
		pendingLaunchCount,
		pendingLaunchElapsedMs,
		pendingLaunchTimings,
		stageBackfillLaunchedCount,
		stageBackfillTimings,
	};
};

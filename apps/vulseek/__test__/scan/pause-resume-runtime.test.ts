import {
	startPipelineRuntime,
	stopPipelineRuntimesForScanJob,
} from "@vulseek/server/services/scan/pipeline/pipeline-runner";
import {
	deletePipelineRuntime,
	getPipelineRuntimeRegistry,
	setPipelineRuntime,
} from "@vulseek/server/services/scan/pipeline/pipeline-runtime-registry";
import type {
	PipelineContext,
	PipelineDefinition,
} from "@vulseek/server/services/scan/pipeline/stage-definition";
import { afterEach, describe, expect, it } from "vitest";

describe("pause/resume pipeline runtime replacement", () => {
	const testKeyPrefix = "pause-resume-test:";

	afterEach(() => {
		const registry = getPipelineRuntimeRegistry();
		for (const key of [...registry.keys()]) {
			if (key.startsWith(testKeyPrefix)) {
				registry.delete(key);
			}
		}
	});

	it("replaces a stopping runtime on resume instead of reusing it, and serializes start behind its exit", async () => {
		const scanJobId = "job-quick-resume-race";
		const pipelineName = "pause-resume-test";
		const key = `${pipelineName}:${scanJobId}`;

		let releaseOldRuntime!: () => void;
		const oldCompletion = new Promise<void>((resolve) => {
			releaseOldRuntime = resolve;
		});

		const oldRuntime = {
			key,
			ctx: { scanJobId },
			stopRequested: true,
			wakeSignal: { notify: () => {} },
			completionPromise: oldCompletion,
		};
		setPipelineRuntime(key, oldRuntime);

		const pipeline: PipelineDefinition<PipelineContext> = {
			name: pipelineName,
			stages: [],
			edges: [],
		};
		const ctx: PipelineContext = {
			scanJobId,
			projectName: "proj",
			serviceName: "svc",
			applicationId: "app-1",
		};

		const replacement = startPipelineRuntime(pipeline, ctx);

		expect(replacement).not.toBe(oldRuntime);
		expect(replacement.stopRequested).toBe(false);
		expect(getPipelineRuntimeRegistry().get(key)).toBe(replacement);

		// Old runtime's finally block tries to delete itself; replacement must remain registered.
		expect(deletePipelineRuntime(key, oldRuntime)).toBe(false);
		expect(getPipelineRuntimeRegistry().get(key)).toBe(replacement);

		// Pause again before the old runtime finishes — replacement should stop cleanly
		// once oldCompletion resolves without starting a new loop.
		expect(stopPipelineRuntimesForScanJob(scanJobId)).toBe(1);
		expect(replacement.stopRequested).toBe(true);

		releaseOldRuntime();
		await replacement.completionPromise;
		expect(getPipelineRuntimeRegistry().has(key)).toBe(false);
	});
});

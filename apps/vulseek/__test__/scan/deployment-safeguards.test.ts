import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { docker } from "@vulseek/server/constants";
import { loadScanPipelineDefinitions } from "@vulseek/server/services/scan/pipeline/scan-pipeline-definitions";
import { initializeNetwork } from "@vulseek/server/setup/setup";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("production deployment safeguards", () => {
	const originalNodeEnv = process.env.NODE_ENV;
	const originalDefsPath = process.env.VULSEEK_SCAN_PIPELINE_DEFINITIONS_PATH;

	afterEach(() => {
		vi.restoreAllMocks();
		process.env.NODE_ENV = originalNodeEnv;
		if (originalDefsPath === undefined) {
			delete process.env.VULSEEK_SCAN_PIPELINE_DEFINITIONS_PATH;
		} else {
			process.env.VULSEEK_SCAN_PIPELINE_DEFINITIONS_PATH = originalDefsPath;
		}
	});

	it("creates a bridge network when Docker Swarm is not initialized", async () => {
		vi.spyOn(docker, "getNetwork").mockReturnValue({
			inspect: vi.fn().mockRejectedValue(new Error("not found")),
		} as never);
		vi.spyOn(docker, "swarmInspect").mockRejectedValue(
			new Error("This node is not a swarm manager"),
		);
		const createNetwork = vi
			.spyOn(docker, "createNetwork")
			.mockResolvedValue({} as never);

		await initializeNetwork();

		expect(createNetwork).toHaveBeenCalledWith({
			Attachable: true,
			Name: "vulseek-network",
			Driver: "bridge",
		});
	});

	it("creates an overlay network when Docker Swarm is initialized", async () => {
		vi.spyOn(docker, "getNetwork").mockReturnValue({
			inspect: vi.fn().mockRejectedValue(new Error("not found")),
		} as never);
		vi.spyOn(docker, "swarmInspect").mockResolvedValue({} as never);
		const createNetwork = vi
			.spyOn(docker, "createNetwork")
			.mockResolvedValue({} as never);

		await initializeNetwork();

		expect(createNetwork).toHaveBeenCalledWith({
			Attachable: true,
			Name: "vulseek-network",
			Driver: "overlay",
		});
	});

	it("does not throw if network creation fails at startup", async () => {
		vi.spyOn(docker, "getNetwork").mockReturnValue({
			inspect: vi.fn().mockRejectedValue(new Error("not found")),
		} as never);
		vi.spyOn(docker, "swarmInspect").mockRejectedValue(
			new Error("not a swarm manager"),
		);
		vi.spyOn(docker, "createNetwork").mockRejectedValue(
			new Error("permission denied"),
		);
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

		await expect(initializeNetwork()).resolves.toBeUndefined();
		expect(warnSpy).toHaveBeenCalled();
	});

	it("loads pipeline definitions and prompts from the Dockerfile resource layout in production", () => {
		const tempRoot = mkdtempSync(path.join(tmpdir(), "vulseek-prod-defs-"));
		try {
			const scanSrcRoot = path.resolve(
				process.cwd(),
				"../../packages/server/src/services/scan",
			);
			cpSync(
				path.join(scanSrcRoot, "pipeline", "definitions"),
				path.join(tempRoot, "pipeline", "definitions"),
				{ recursive: true },
			);
			cpSync(
				path.join(scanSrcRoot, "prompts"),
				path.join(tempRoot, "prompts"),
				{ recursive: true },
			);

			process.env.NODE_ENV = "production";
			process.env.VULSEEK_SCAN_PIPELINE_DEFINITIONS_PATH = tempRoot;

			const defs = loadScanPipelineDefinitions();
			expect(Object.keys(defs.pipelines).length).toBeGreaterThan(0);
			expect(defs.stages.length).toBeGreaterThan(0);
			expect(
				defs.stages.every(
					(stage) =>
						typeof stage.runtimeConfig?.prompt === "string" &&
						stage.runtimeConfig.prompt.trim().length > 0,
				),
			).toBe(true);
		} finally {
			rmSync(tempRoot, { recursive: true, force: true });
		}
	});
});

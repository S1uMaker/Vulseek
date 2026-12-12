// Task runtime directories are named after the task, and a task name can be a
// whole candidate title. One path component cannot exceed NAME_MAX (255 bytes
// on ext4), so the name part is capped; the task id suffix keeps directories
// unique. The writer and every reader must build the name here.
const TASK_NAME_PART_MAX_BYTES = 255 - 1 - 6;

export const sanitizeTaskPathPart = (value: string) =>
	value
		.replace(/[\\/]+/g, "-")
		.replace(/[^a-zA-Z0-9._-]/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "") || "unknown";

export const buildTaskRuntimeDirName = (taskName: string, taskId?: string) => {
	// Sanitized names are ASCII, so characters and bytes coincide.
	const name = sanitizeTaskPathPart(taskName).slice(
		0,
		TASK_NAME_PART_MAX_BYTES,
	);
	return taskId
		? `${name}-${sanitizeTaskPathPart(taskId).slice(0, 6)}`
		: name;
};

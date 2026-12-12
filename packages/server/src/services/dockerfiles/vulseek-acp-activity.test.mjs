import assert from "node:assert/strict";
import test from "node:test";
import {
	activityForEvent,
	parseModelRetryActivity,
} from "./vulseek-acp-driver.mjs";

test("maps pi model retry thought chunks to visible retry activities", () => {
	assert.deepEqual(
		activityForEvent({
			kind: "thinking",
			text: "[vulseek] Model request failed (429 Too Many Requests). Retrying 2/6 in 10s.\n",
		}),
		{
			kind: "retry",
			label: "Retrying 2/6",
			detail: "Waiting 10s: 429 Too Many Requests",
		},
	);

	assert.deepEqual(
		activityForEvent({
			kind: "thinking",
			text: "[vulseek] Model request succeeded after 2 retries.\n",
		}),
		{
			kind: "retry",
			label: "Retry succeeded",
			detail: "Recovered after 2 retries",
		},
	);

	assert.deepEqual(
		activityForEvent({
			kind: "thinking",
			text: "Checking Flask request.args handling",
		}),
		{
			kind: "reasoning",
			label: "Thinking",
		},
	);

	assert.equal(parseModelRetryActivity("normal thought"), null);
});

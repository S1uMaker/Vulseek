export type PromptTemplateValues = Record<string, string | number | null | undefined>;

const PLACEHOLDER_PATTERN = /\{\{[^{}]+\}\}/g;

export const renderPromptTemplateString = (
	template: string,
	values: PromptTemplateValues,
) => {
	const source = template.trim();
	// Only the template is scanned for leftover placeholders. Substituted
	// values are data: a scanned repository can put "{{ 1/0 }}" in a candidate
	// title, and that must not fail every downstream task.
	const unresolved = source
		.match(PLACEHOLDER_PATTERN)
		?.find((match) => !/^\{\{[a-zA-Z0-9_]+\}\}$/.test(match));
	if (unresolved) {
		throw new Error(`Unresolved prompt template variable: ${unresolved}`);
	}
	return source.replace(
		/\{\{([a-zA-Z0-9_]+)\}\}/g,
		(_match, key) => {
			const value = values[key];
			if (value === undefined || value === null) {
				throw new Error(`Missing prompt template value: ${key}`);
			}
			return String(value);
		},
	);
};

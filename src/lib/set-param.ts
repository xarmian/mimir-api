// Leaves out an empty field and the API's own default. Zero is a value.
export function setParam(
	params: URLSearchParams,
	name: string,
	value: string | number | null | undefined,
	defaultValue?: number
) {
	if (value === null || value === undefined || value === defaultValue) return;
	const text = String(value);
	if (text.trim() !== '') params.set(name, text);
}

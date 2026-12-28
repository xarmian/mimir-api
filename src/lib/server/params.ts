import { json } from '@sveltejs/kit';

// A request parameter that failed validation; its message is safe to return to the caller.
export class InvalidParamError extends Error {}

// The parsed JSON body of a request; a body that is not valid JSON is the caller's mistake.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each route checks its own fields
export async function jsonBody(request: Request): Promise<any> {
	try {
		return await request.json();
	} catch (error) {
		if (error instanceof SyntaxError) throw new InvalidParamError('Invalid JSON payload.');
		throw error;
	}
}

// For routes that cannot answer a body of JSON null. The others take it as no parameters.
export async function requiredJsonBody(request: Request) {
	const body = await jsonBody(request);
	if (body === null) throw new InvalidParamError('The request body must be a JSON object.');
	return body;
}

// Marketplace functions return next-token but read the cursor from next.
export function marketplacePostParams(body: unknown): unknown {
	if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
	const params = body as Record<string, unknown>;
	const supplied = (value: unknown) =>
		value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== '');
	if (supplied(params.next) || !supplied(params['next-token'])) return body;
	return { ...params, next: params['next-token'] };
}

// These helpers return undefined for a value that is not supplied or blank. They refuse a
// malformed value because NaN and Infinity are sent as null, which the database treats as not
// supplied.

// Digits only as a string, or a JSON number; no sign, fraction or exponent.
export function wholeNumber(name: string, value: unknown): number | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value === 'string' && value.trim() === '') return undefined;
	const number =
		typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))
			? Number(value)
			: NaN;
	if (!Number.isSafeInteger(number) || number < 0) {
		throw new InvalidParamError(`${name} must be a whole number`);
	}
	return number;
}

// Lenient like parseInt, which truncates a fraction: only a value with no usable number is refused.
export function integer(name: string, value: string | null): number | undefined {
	return parsed(name, value, (text) => parseInt(text, 10));
}

// Lenient like parseFloat: only a value with no usable number is refused.
export function decimal(name: string, value: string | null): number | undefined {
	return parsed(name, value, parseFloat);
}

function parsed(
	name: string,
	value: string | null,
	parse: (text: string) => number
): number | undefined {
	if (value === null || value.trim() === '') return undefined;
	const number = parse(value);
	if (!Number.isFinite(number)) throw new InvalidParamError(`${name} must be a number`);
	return number;
}

export function invalidParamResponse(error: unknown, headers?: HeadersInit): Response | undefined {
	if (!(error instanceof InvalidParamError)) return;
	return json({ error: error.message }, { status: 400, headers });
}

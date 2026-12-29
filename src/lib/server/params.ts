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

// The database drops a token ID that names no collection, and with none left it answers with all
// tokens. Refused only when no ID is usable; a request without IDs is not refused.
export function requireTokenCollection(params: unknown) {
	const { tokenIds, contractId } = (params ?? {}) as Record<string, unknown>;
	const filled = (value: unknown) => String(value ?? '').trim() !== '';
	const split = (value: unknown) =>
		String(value ?? '')
			.split(',')
			.filter(filled);
	const oneContract =
		typeof contractId === 'number' ||
		(typeof contractId === 'string' && split(contractId).length === 1);
	// The database reads the first two parts of an ID with a "_".
	const usable = (id: string) => (id.includes('_') ? id.split('_', 2).every(filled) : oneContract);
	const ids = (Array.isArray(tokenIds) ? tokenIds : [tokenIds]).flatMap((entry) => {
		if (entry === null || typeof entry !== 'object') return split(entry).map(usable);
		return filled(entry.tokenId) ? [oneContract || (entry.contractId ?? null) !== null] : [];
	});
	if (ids.length > 0 && !ids.includes(true)) {
		throw new InvalidParamError(
			'tokenIds need a collection: send one contractId, or write each ID as contractId_tokenId'
		);
	}
}

// Exactly 58 characters from A to Z and 2 to 7 after trimming; the checksum is not checked.
// Blank text is refused, unlike in the helpers below.
export function accountAddress(name: string, value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	const address = typeof value === 'string' ? value.trim() : '';
	if (!/^[A-Z2-7]{58}$/.test(address)) {
		throw new InvalidParamError(`${name} must be a complete account address (58 characters)`);
	}
	return address;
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

// The database refuses a number that does not fit its integer type, 32 or 64 bits wide.
export function requireInRange(name: string, value: number, bits: 32 | 64) {
	const limit = 2 ** (bits - 1);
	if (value < -limit || value >= limit) throw new InvalidParamError(`${name} is out of range`);
}

// Names the parameter when a query failed because its text is not a date. The database reads more
// forms than Date.parse, such as now, so it decides first.
export function refuseInvalidTimestamp(name: string, error: { code?: string; message: string }) {
	// Not a date, a field out of range, an offset out of range. 22023 covers any invalid parameter.
	const invalid =
		['22007', '22008', '22009'].includes(error.code ?? '') ||
		(error.code === '22023' && error.message.startsWith('time zone '));
	if (invalid) throw new InvalidParamError(`${name} is not a valid timestamp`);
}

export function invalidParamResponse(error: unknown, headers?: HeadersInit): Response | undefined {
	if (!(error instanceof InvalidParamError)) return;
	return json({ error: error.message }, { status: 400, headers });
}

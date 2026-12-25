import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';
import * as balances from '../src/routes/arc200/balances/+server';
import * as transfers from '../src/routes/arc200/transfers/+server';
import * as tokens from '../src/routes/nft-indexer/v1/tokens/+server';
import * as events from '../src/routes/hov/events/+server';
import * as currencies from '../src/routes/v1/currencies/[...currency]/+server';

vi.mock('$env/static/public', () => ({
	PUBLIC_SUPABASE_URL: 'https://upstream.invalid',
	PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key'
}));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	fetchMock.mockReset();
	fetchMock.mockImplementation(async () => Response.json([]));
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function get(handler: RequestHandler, query: Record<string, string> = {}) {
	const url = new URL('https://app.invalid');
	for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
	const fixture: Pick<RequestEvent, 'url' | 'params' | 'request'> = {
		url,
		params: {},
		request: new Request(url)
	};
	return handler(fixture as RequestEvent);
}

// A string body is sent as it is, so that a test can send malformed JSON.
function post(handler: RequestHandler, body: unknown) {
	const url = new URL('https://app.invalid');
	const fixture: Pick<RequestEvent, 'url' | 'params' | 'request'> = {
		url,
		params: {},
		request: new Request(url, {
			method: 'POST',
			body: typeof body === 'string' ? body : JSON.stringify(body)
		})
	};
	return handler(fixture as RequestEvent);
}

function sentBody(call = 0) {
	return JSON.parse(String(fetchMock.mock.calls[call][1]?.body));
}

async function expectRefused(response: Response, error: string) {
	expect(response.status).toBe(400);
	expect(await response.json()).toEqual({ error });
	expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
	expect(fetchMock).not.toHaveBeenCalled();
}

describe('/arc200/balances contractId', () => {
	const invalid = 'contractId must be a whole number';
	const missing = 'One of accountId, accountIds, or contractId is required';

	it.each(['x', '12abc', '1.5', '-1', '1e3', '9007199254740993'])(
		'GET refuses %s',
		async (contractId) => {
			await expectRefused(await get(balances.GET, { contractId }), invalid);
		}
	);

	it('GET refuses an invalid value when accountId is present', async () => {
		await expectRefused(
			await get(balances.GET, { contractId: 'x', accountId: 'test-address' }),
			invalid
		);
	});

	it.each([
		['390001', 390001],
		['0', 0],
		[' 390001 ', 390001]
	])('GET sends "%s" as a number', async (contractId, sent) => {
		const response = await get(balances.GET, { contractId });
		expect(response.status).toBe(200);
		expect(sentBody()).toEqual({ params: { contractId: sent } });
	});

	it.each(['', '  '])('GET treats a blank value "%s" as not supplied', async (contractId) => {
		const response = await get(balances.GET, { contractId, accountId: 'test-address' });
		expect(response.status).toBe(200);
		expect(sentBody()).toEqual({ params: { accountId: 'test-address' } });
	});

	it.each([{}, { contractId: '' }, { symbol: 'UNIT' }])(
		'GET still requires an identifier: %j',
		async (query) => {
			await expectRefused(await get(balances.GET, query as Record<string, string>), missing);
		}
	);

	it.each([['x'], ['12abc'], [1.5], [-1], [{}], [[390001]], [true]])(
		'POST refuses %j',
		async (contractId) => {
			await expectRefused(await post(balances.POST, { contractId }), invalid);
		}
	);

	it('POST refuses an invalid value when accountId is present', async () => {
		await expectRefused(
			await post(balances.POST, { contractId: 'x', accountId: 'test-address' }),
			invalid
		);
	});

	it.each([
		{ contractId: 390001 },
		{ contractId: '390001' },
		{ contractId: null, accountId: 'test-address' },
		{ contractId: '', accountIds: ['test-address'], limit: 5 }
	])('POST forwards %j verbatim', async (body) => {
		const response = await post(balances.POST, body);
		expect(response.status).toBe(200);
		expect(sentBody()).toEqual({ params: body });
	});

	it.each([{}, { contractId: null }, { contractId: ' ' }])(
		'POST still requires an identifier: %j',
		async (body) => {
			await expectRefused(await post(balances.POST, body), missing);
		}
	);
});

describe('/arc200/transfers paging', () => {
	const invalid = 'next-token must be a whole number';
	const methods = [
		['GET', (query: Record<string, string>) => get(transfers.GET, query)],
		['POST', (query: Record<string, string>) => post(transfers.POST, query)]
	] as const;

	function returnRows(count: number) {
		const row = { transactionid: 'TX', contractid: '390001', timestamp: 1, round: 500 };
		fetchMock.mockImplementation(async () => Response.json(Array(count).fill(row)));
	}

	describe.each(methods)('%s', (_method, call) => {
		it.each([
			['0', '3'],
			['3', '6']
		])('a full page at offset %s returns next-token "%s"', async (offset, next) => {
			returnRows(3);
			const response = await call({ limit: '3', offset });
			const body = await response.json();
			expect(body.transfers).toHaveLength(3);
			expect(body['next-token']).toBe(next);
			expect(sentBody()).toMatchObject({ p_limit: 3, p_offset: Number(offset) });
		});

		it('the returned token requests the next page', async () => {
			returnRows(3);
			const first = await (await call({ limit: '3' })).json();
			const second = await call({ limit: '3', 'next-token': String(first['next-token']) });
			expect((await second.json())['next-token']).toBe('6');
			expect(sentBody(1)).toMatchObject({ p_limit: 3, p_offset: 3 });
		});

		it('next-token wins over offset', async () => {
			await call({ offset: '7', 'next-token': '3' });
			expect(sentBody()).toMatchObject({ p_limit: 100, p_offset: 3 });
		});

		it('a next-token of 0 wins over offset', async () => {
			await call({ offset: '7', 'next-token': '0' });
			expect(sentBody()).toMatchObject({ p_offset: 0 });
		});

		it('a blank next-token is treated as not supplied', async () => {
			await call({ offset: '7', 'next-token': '' });
			expect(sentBody()).toMatchObject({ p_offset: 7 });
		});

		it.each([0, 2])('a page of %i of 3 rows has no next-token', async (rows) => {
			returnRows(rows);
			const body = await (await call({ limit: '3' })).json();
			expect(body.transfers).toHaveLength(rows);
			expect(body).not.toHaveProperty('next-token');
		});

		it.each(['x', '-1', '1.5', '3abc'])('refuses next-token %s', async (token) => {
			await expectRefused(await call({ 'next-token': token }), invalid);
		});
	});

	it('GET returns a usable next-token when offset is not a number', async () => {
		returnRows(3);
		const body = await (await get(transfers.GET, { limit: '3', offset: 'x' })).json();
		expect(body['next-token']).toBe('3');
	});

	it('POST accepts JSON numbers', async () => {
		returnRows(3);
		const response = await post(transfers.POST, { limit: 3, offset: 9, 'next-token': 3 });
		expect((await response.json())['next-token']).toBe('6');
		expect(sentBody()).toMatchObject({ p_limit: 3, p_offset: 3 });
	});

	it('POST uses the default limit and offset', async () => {
		await post(transfers.POST, {});
		expect(sentBody()).toMatchObject({ p_limit: 100, p_offset: 0 });
	});

	it('POST forwards a limit that is not numeric for the database to refuse', async () => {
		await post(transfers.POST, { limit: 'x' });
		expect(sentBody()).toMatchObject({ p_limit: 'x' });
	});
});

describe('/nft-indexer/v1/tokens metadataSearch', () => {
	it.each(['{', '[1]', '5', 'true', 'null'])('GET refuses %s', async (metadataSearch) => {
		await expectRefused(
			await get(tokens.GET, { metadataSearch }),
			'metadataSearch must be a JSON object or string'
		);
	});

	it.each([{ 'properties.BACKGROUND': 'Orange' }, 'Orange'])(
		'GET forwards %j',
		async (metadataSearch) => {
			const response = await get(tokens.GET, { metadataSearch: JSON.stringify(metadataSearch) });
			expect(response.status).toBe(200);
			expect(sentBody()).toEqual({ params: { metadataSearch } });
		}
	);

	it('GET still builds an object filter from metadata.* parameters', async () => {
		const response = await get(tokens.GET, {
			'metadata.properties.BACKGROUND': 'Orange',
			metadataText: 'Bored'
		});
		expect(response.status).toBe(200);
		expect(sentBody()).toEqual({
			params: { metadataText: 'Bored', metadataSearch: { 'properties.BACKGROUND': 'Orange' } }
		});
	});
});

describe('/v1/currencies', () => {
	const EUR_RATE = 0.93;

	function getCurrency(currency: string) {
		const url = new URL('https://app.invalid/v1/currencies/' + currency);
		const fixture: Pick<RequestEvent, 'url' | 'params' | 'request'> = {
			url,
			params: { currency },
			request: new Request(url)
		};
		return currencies.GET(fixture as RequestEvent);
	}

	function returnPrices(current: number, past: () => Response) {
		fetchMock.mockImplementation(async (input, init) => {
			if (String(input).includes('currency-api')) {
				return Response.json({ usd: { eur: EUR_RATE } });
			}
			return 'p_timestamp' in JSON.parse(String(init?.body)) ? past() : Response.json(current);
		});
	}

	describe.each(['USD', 'EUR'])('%s', (currency) => {
		it.each([
			['null', () => Response.json(null)],
			['zero', () => Response.json(0)],
			['negative', () => Response.json(-1)],
			[
				'a database error',
				() => Response.json({ message: 'no price', code: 'P0001' }, { status: 400 })
			]
		])('the change is null when the past price is %s', async (_name, past) => {
			returnPrices(2, past);
			const response = await getCurrency(currency);
			expect(response.status).toBe(200);
			expect((await response.json()).last_24_hours_price_change_percentage).toBeNull();
		});

		it.each([
			[1, 2, 1],
			[4, 3, -0.25]
		])('a past price of %d and a current price of %d give %d', async (past, current, change) => {
			returnPrices(current, () => Response.json(past));
			const response = await getCurrency(currency);
			expect(response.status).toBe(200);
			expect((await response.json()).last_24_hours_price_change_percentage).toBe(change);
		});
	});

	it('a database error for the current price returns the fixed message and is logged', async () => {
		const databaseError = { message: 'relation "prices" does not exist', code: '42P01' };
		fetchMock.mockImplementation(async () => Response.json(databaseError, { status: 400 }));
		const response = await getCurrency('USD');
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: 'Internal server error' });
		expect(console.error).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining(databaseError)
		);
	});

	it('usd_value is the number of units of the currency per 1 USD', async () => {
		returnPrices(2, () => Response.json(1));
		const body = await (await getCurrency('EUR')).json();
		expect(body.usd_value).toBe(EUR_RATE);
		expect(body.exchange_price).toBe(String(2 * EUR_RATE));
	});

	it('the list shows the configured symbols, and the id where there is none', async () => {
		const response = await getCurrency('');
		expect(response.status).toBe(200);
		const list: { currency_id: string; symbol: string }[] = await response.json();
		const symbols = Object.fromEntries(list.map((item) => [item.currency_id, item.symbol]));
		expect(symbols).toMatchObject({ USD: '$', EUR: '€', BTC: '₿', ALGO: 'ALGO' });
	});

	it.each(['constructor', '__proto__', 'nope'])('refuses %s', async (currency) => {
		await expectRefused(
			await getCurrency(currency),
			`Currency '${currency.toUpperCase()}' is not supported.`
		);
	});
});

describe('/hov/events errors', () => {
	const methods = [
		['GET', (query: Record<string, string>) => get(events.GET, query)],
		['POST', (query: Record<string, string>) => post(events.POST, query)]
	] as const;

	describe.each(methods)('%s', (_method, call) => {
		it('a database error returns the fixed message and is logged', async () => {
			const databaseError = { message: 'Invalid input for column "app_id"', code: '22P02' };
			fetchMock.mockImplementation(async () => Response.json(databaseError, { status: 400 }));
			const response = await call({ appId: '1' });
			expect(response.status).toBe(500);
			expect(await response.json()).toEqual({ error: 'Internal server error' });
			expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
			expect(console.error).toHaveBeenCalledWith(
				expect.any(String),
				expect.objectContaining(databaseError)
			);
		});

		it.each([
			['appId', 'Invalid number'],
			['isWin', 'Invalid boolean'],
			['createdAfter', 'Invalid timestamp']
		])('an invalid %s returns "%s"', async (name, error) => {
			await expectRefused(await call({ [name]: 'x' }), error);
		});
	});

	it('a malformed POST body returns 400', async () => {
		await expectRefused(await post(events.POST, '{'), 'Invalid JSON payload.');
	});
});

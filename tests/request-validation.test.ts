import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';
import * as balances from '../src/routes/arc200/balances/+server';
import * as transfers from '../src/routes/arc200/transfers/+server';
import * as arc200Tokens from '../src/routes/arc200/tokens/+server';
import * as approvals from '../src/routes/arc200/approvals/+server';
import * as assets from '../src/routes/account/assets/+server';
import * as tokens from '../src/routes/nft-indexer/v1/tokens/+server';
import * as nftTransfers from '../src/routes/nft-indexer/v1/transfers/+server';
import * as collections from '../src/routes/nft-indexer/v1/collections/+server';
import * as collectors from '../src/routes/nft-indexer/v1/analytics/collectors/+server';
import * as listings from '../src/routes/nft-indexer/v1/mp/listings/+server';
import * as sales from '../src/routes/nft-indexer/v1/mp/sales/+server';
import * as deletes from '../src/routes/nft-indexer/v1/mp/deletes/+server';
import * as events from '../src/routes/hov/events/+server';
import * as leaderboard from '../src/routes/hov/leaderboard/+server';
import * as players from '../src/routes/hov/players/+server';
import * as pools from '../src/routes/dex/pools/+server';
import * as values from '../src/routes/arc200/values/+server';
import * as currencies from '../src/routes/v1/currencies/[...currency]/+server';

vi.mock('$env/static/public', () => ({
	PUBLIC_SUPABASE_URL: 'https://upstream.invalid',
	PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key'
}));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const ADDRESS = 'A'.repeat(58);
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

describe('numeric query parameters', () => {
	// Every numeric query parameter that a GET handler converts, by the kind of number it takes.
	const table: {
		route: string;
		GET: RequestHandler;
		wholeNumber?: string[];
		integer?: string[];
		decimal?: string[];
		identifiers?: Record<string, string>;
	}[] = [
		{
			route: 'arc200/balances',
			GET: balances.GET,
			wholeNumber: ['contractId'],
			integer: ['verified', 'limit'],
			identifiers: { accountId: ADDRESS }
		},
		{
			route: 'arc200/transfers',
			GET: transfers.GET,
			wholeNumber: ['contractId', 'next-token'],
			integer: ['round', 'min_round', 'max_round', 'limit', 'offset']
		},
		{ route: 'arc200/tokens', GET: arc200Tokens.GET, integer: ['verified', 'limit'] },
		{
			route: 'arc200/approvals',
			GET: approvals.GET,
			wholeNumber: ['contractId'],
			integer: ['limit']
		},
		{
			route: 'account/assets',
			GET: assets.GET,
			wholeNumber: ['contractId'],
			integer: ['verified', 'limit']
		},
		{ route: 'nft-indexer/v1/tokens', GET: tokens.GET, integer: ['limit'] },
		{ route: 'nft-indexer/v1/transfers', GET: nftTransfers.GET, integer: ['limit'] },
		{
			route: 'nft-indexer/v1/collections',
			GET: collections.GET,
			integer: ['verified', 'limit']
		},
		{ route: 'nft-indexer/v1/analytics/collectors', GET: collectors.GET, integer: ['limit'] },
		{
			route: 'nft-indexer/v1/mp/listings',
			GET: listings.GET,
			wholeNumber: ['mpContractId'],
			integer: ['min-round', 'max-round', 'min-time', 'max-time', 'limit'],
			decimal: ['min-price', 'max-price']
		},
		{
			route: 'nft-indexer/v1/mp/sales',
			GET: sales.GET,
			wholeNumber: ['mpContractId'],
			integer: ['min-round', 'max-round', 'min-time', 'max-time', 'limit'],
			decimal: ['min-price', 'max-price']
		},
		{
			route: 'nft-indexer/v1/mp/deletes',
			GET: deletes.GET,
			wholeNumber: ['mpContractId'],
			integer: ['min-round', 'max-round', 'min-time', 'max-time', 'limit']
		}
	];
	const pairs = table.flatMap(({ route, GET, identifiers, ...kinds }) =>
		(['wholeNumber', 'integer', 'decimal'] as const).flatMap((kind) =>
			(kinds[kind] ?? []).map((name) => ({
				route,
				name,
				message: `${name} must be a ${kind === 'wholeNumber' ? 'whole number' : 'number'}`,
				call: (value?: string) =>
					get(GET, { ...identifiers, ...(value === undefined ? {} : { [name]: value }) })
			}))
		)
	);

	function sentValue(name: string) {
		const body = sentBody();
		if ('params' in body) return body.params[name];
		return body[name === 'next-token' ? 'p_offset' : 'p_' + name.toLowerCase()];
	}

	it.each(pairs)('$route refuses $name=x', async ({ call, message }) => {
		await expectRefused(await call('x'), message);
		expect(console.error).not.toHaveBeenCalled();
	});

	it.each(pairs)('$route treats a blank $name as not supplied', async ({ call }) => {
		for (const value of [undefined, '', '  ']) expect((await call(value)).status).toBe(200);
		expect(sentBody(1)).toEqual(sentBody(0));
		expect(sentBody(2)).toEqual(sentBody(0));
	});

	it.each(pairs)('$route sends $name=0 as 0', async ({ call, name }) => {
		expect((await call('0')).status).toBe(200);
		expect(sentValue(name)).toBe(0);
	});

	it.each([
		['mpContractId', '390001', 390001],
		['min-round', '6273806', 6273806],
		['min-round', '-5', -5],
		['min-round', '12abc', 12],
		['min-time', '1700000000.5', 1700000000],
		['min-price', '1.5', 1.5],
		['max-price', '1e3', 1000]
	])('nft-indexer/v1/mp/sales sends %s=%s as %d', async (name, value, sent) => {
		expect((await get(sales.GET, { [name]: value })).status).toBe(200);
		expect(sentBody()).toEqual({ params: { [name]: sent } });
	});

	it.each(['12abc', '1.5', '-1', '9007199254740993'])(
		'nft-indexer/v1/mp/sales refuses mpContractId=%s',
		async (mpContractId) => {
			await expectRefused(
				await get(sales.GET, { mpContractId }),
				'mpContractId must be a whole number'
			);
		}
	);

	// Infinity is sent as null too.
	it.each([
		['min-price', '1e999'],
		['max-price', 'Infinity'],
		['min-round', '9'.repeat(400)]
	])('nft-indexer/v1/mp/sales refuses a %s that is too large', async (name, value) => {
		await expectRefused(await get(sales.GET, { [name]: value }), `${name} must be a number`);
	});

	it('a contractId list is still sent as a string where lists are accepted', async () => {
		await get(collections.GET, { contractId: '1,2' });
		expect(sentBody()).toEqual({ params: { contractId: '1,2' } });
	});
});

describe('number parsing in route files', () => {
	// Parameters are parsed by $lib/server/params, which refuses malformed values.
	const allowed: Record<string, string> = {
		'hov/players': 'refuses a malformed appId itself',
		'hov/leaderboard': 'refuses malformed numbers itself',
		'hov/events': 'refuses malformed numbers itself, with its own messages',
		'dex/pools': 'refuses a malformed poolId and uses the default for a malformed limit',
		'v1/currencies/[...currency]': 'parses the exponent of a formatted number, not a parameter',
		'arc200/transfers': 'parses the contractid of the returned rows, not a parameter'
	};
	const parseCall = /\bparse(?:Int|Float)\s*\([^)]*\)/g;
	const sources = Object.entries(
		import.meta.glob<string>('../src/routes/**/+server.ts', {
			query: '?raw',
			import: 'default',
			eager: true
		})
	).map(([path, source]) => ({
		route: path.replace('../src/routes/', '').replace('/+server.ts', ''),
		calls: source.match(parseCall) ?? []
	}));

	it('only the allowed files call parseInt or parseFloat', () => {
		expect(sources.length).toBeGreaterThan(Object.keys(allowed).length);
		const callers = sources.filter(({ calls }) => calls.length > 0).map(({ route }) => route);
		expect(callers.sort()).toEqual(Object.keys(allowed).sort());
	});

	it('arc200/transfers parses only the contractid of the returned rows', () => {
		const { calls } = sources.find(({ route }) => route === 'arc200/transfers')!;
		expect(calls).toEqual(['parseInt(transfer.contractid)']);
	});
});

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
		await expectRefused(await get(balances.GET, { contractId: 'x', accountId: ADDRESS }), invalid);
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
		const response = await get(balances.GET, { contractId, accountId: ADDRESS });
		expect(response.status).toBe(200);
		expect(sentBody()).toEqual({ params: { accountId: ADDRESS } });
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
			await post(balances.POST, { contractId: 'x', accountId: ADDRESS }),
			invalid
		);
	});

	it.each([
		{ contractId: 390001 },
		{ contractId: '390001' },
		{ contractId: null, accountId: ADDRESS },
		{ contractId: '', accountIds: [ADDRESS], limit: 5 }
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

		it.each(['1000', '5000'])('a limit of %s returns pages of 1000', async (limit) => {
			returnRows(1000);
			const body = await (await call({ limit })).json();
			expect(body['next-token']).toBe('1000');
			expect(sentBody()).toMatchObject({ p_limit: 1000, p_offset: 0 });
		});

		it.each(['x', '-1', '1.5', '3abc'])('refuses next-token %s', async (token) => {
			await expectRefused(await call({ 'next-token': token }), invalid);
		});
	});

	it('GET refuses a malformed offset when next-token is present', async () => {
		await expectRefused(
			await get(transfers.GET, { offset: 'x', 'next-token': '3' }),
			'offset must be a number'
		);
	});

	it('POST accepts JSON numbers', async () => {
		returnRows(3);
		const response = await post(transfers.POST, { limit: 3, offset: 9, 'next-token': 3 });
		expect((await response.json())['next-token']).toBe('6');
		expect(sentBody()).toMatchObject({ p_limit: 3, p_offset: 3 });
	});

	it('POST caps a limit sent as a JSON number', async () => {
		returnRows(1000);
		const response = await post(transfers.POST, { limit: 5000, offset: 1000 });
		expect((await response.json())['next-token']).toBe('2000');
		expect(sentBody()).toMatchObject({ p_limit: 1000, p_offset: 1000 });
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

describe('marketplace POST paging', () => {
	it.each([
		{ route: 'listings', POST: listings.POST },
		{ route: 'sales', POST: sales.POST },
		{ route: 'deletes', POST: deletes.POST }
	])('$route uses next-token unless next is supplied', async ({ POST }) => {
		await post(POST, { limit: 1, 'next-token': '41' });
		expect(sentBody()).toMatchObject({ params: { next: '41', limit: 1 } });

		await post(POST, { limit: 1, next: '40', 'next-token': '41' });
		expect(sentBody(1)).toMatchObject({ params: { next: '40' } });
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

it('nft tokens refuse IDs without a collection', async () => {
	const error =
		'tokenIds need a collection: send one contractId, or write each ID as contractId_tokenId';
	await expectRefused(await get(tokens.GET, { tokenIds: '8,9' }), error);
	for (const body of [
		{ tokenIds: '8,9' },
		{ tokenIds: ['8'] },
		{ tokenIds: 8 },
		{ tokenIds: '1', contractId: '11,12' }
	]) {
		await expectRefused(await post(tokens.POST, body), error);
	}

	const accepted = [
		{ tokenIds: '8,9', contractId: '11' },
		{ tokenIds: '11_1,9' },
		{ tokenIds: [{ tokenId: '8' }], contractId: 11 },
		{ tokenIds: '' },
		{ tokenIds: [] }
	];
	for (const [call, params] of accepted.entries()) {
		expect((await post(tokens.POST, params)).status).toBe(200);
		expect(sentBody(call)).toEqual({ params });
	}
});

it('nft tokens send a list of IDs that name their collection as text', async () => {
	expect((await post(tokens.POST, { tokenIds: ['11_1', '12_2'] })).status).toBe(200);
	expect(sentBody()).toEqual({ params: { tokenIds: '11_1,12_2' } });
});

it('balances of an empty account list', async () => {
	await get(balances.GET, { contractId: '5', accountIds: '' });
	expect(sentBody()).toEqual({ params: { contractId: 5, accountIds: '' } });
	await get(balances.GET, { contractId: '5', accountIds: '', accountId: ADDRESS });
	expect(sentBody(1)).toEqual({ params: { contractId: 5, accountId: ADDRESS } });
});

async function expectCompleteAddress(route: typeof balances, name: string) {
	const error = `${name} must be a complete account address (58 characters)`;
	for (const value of [ADDRESS.slice(1), 'true', ' ']) {
		await expectRefused(await get(route.GET, { contractId: '5', [name]: value }), error);
	}
	for (const value of [ADDRESS.slice(1), true, '', ' ']) {
		await expectRefused(await post(route.POST, { contractId: 5, [name]: value }), error);
	}
	for (const response of [
		await get(route.GET, { [name]: ` ${ADDRESS} ` }),
		await post(route.POST, { [name]: ` ${ADDRESS} ` })
	]) {
		expect(response.status).toBe(200);
	}
	for (const call of [0, 1]) expect(sentBody(call)).toEqual({ params: { [name]: ADDRESS } });
}

it('balances take only a complete accountId', () => expectCompleteAddress(balances, 'accountId'));

it('nft tokens take only a complete owner', () => expectCompleteAddress(tokens, 'owner'));

describe('/arc200/balances, when the database refuses the accounts', () => {
	const refused = { message: 'Invalid Algorand address format: 5', code: 'P0001' };

	it.each([
		[{ accountIds: false }, 'accountIds must be comma-separated text or a list of text values'],
		[{ accountIds: ['A', 5] }, 'accountIds must be comma-separated text or a list of text values']
	])('POST names the field that is not text in %j', async (body, error) => {
		fetchMock.mockImplementation(async () => Response.json(refused, { status: 400 }));
		const response = await post(balances.POST, body);
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error });
	});
});

describe('errors of the database', () => {
	const period = { startTs: '2026-12-01', endTs: '2026-12-02' };
	const valid: [string, typeof values, Record<string, string>][] = [
		['/arc200/values', values, { tokenIds: '1' }],
		['/dex/pools', pools, {}],
		['/hov/leaderboard', leaderboard, { appId: '1', ...period }],
		['/hov/players', players, { appId: '1', address: 'A' }]
	];

	// Sends the request with GET and with POST while the database refuses it.
	async function refusedBoth(
		route: typeof values,
		params: Record<string, string>,
		error: { code: string; message: string }
	) {
		fetchMock.mockImplementation(async () => Response.json(error, { status: 400 }));
		const answers = [];
		for (const response of [await get(route.GET, params), await post(route.POST, params)]) {
			answers.push([response.status, (await response.json()).error]);
		}
		return answers;
	}

	it.each(valid)(
		'%s keeps the text of an unexpected one to itself',
		async (_name, route, params) => {
			for (const message of ['Invalid input for column app_id', 'permission required']) {
				const answers = await refusedBoth(route, params, { code: 'P0001', message });
				expect(answers).toEqual(Array(2).fill([500, 'Internal server error']));
			}
		}
	);

	it.each(['Invalid tokenId format. Contained no valid bigints.', 'Invalid nextToken format. No.'])(
		'/dex/pools passes on %j',
		async (message) => {
			const answers = await refusedBoth(pools, { tokenId: ',' }, { code: 'P0001', message });
			expect(answers).toEqual(Array(2).fill([400, message]));
		}
	);

	it.each([
		['timestamp', values, { tokenIds: '1', timestamp: 'x' }],
		['startTs or endTs', leaderboard, { appId: '1', ...period, startTs: '2026' }]
	])('names %s when it is not a date', async (name, route, params) => {
		const error = { code: '22007', message: 'invalid input syntax for type timestamp: "x"' };
		const answers = await refusedBoth(route, params, error);
		expect(answers).toEqual(Array(2).fill([400, `${name} is not a valid timestamp`]));
	});

	it.each([
		['poolId', pools, { poolId: '9223372036854775808' }],
		['appId', players, { appId: '9223372036854775808', address: 'A' }],
		['limit', leaderboard, { appId: '1', ...period, limit: '2147483648' }]
	])('refuses a %s it cannot store', async (name, route, params) => {
		await expectRefused(await get(route.GET, params), `${name} is out of range`);
		await expectRefused(await post(route.POST, params), `${name} is out of range`);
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

it.each([
	['GET', (query: Record<string, string>) => get(events.GET, query)],
	['POST', (query: Record<string, string>) => post(events.POST, query)]
])('/hov/events %s finds an event by the transaction ID it returned', async (_method, call) => {
	const stored = Buffer.from('A2'.repeat(26)).toString('hex');
	fetchMock.mockImplementation(async (input) =>
		Response.json(String(input).includes('/hov_events') ? [{ round: 1, txid: stored }] : [])
	);
	const [event] = (await (await call({})).json()).data;
	fetchMock.mockClear();
	for (const txid of [event.txid, stored]) await call({ txid });
	const filters = fetchMock.mock.calls.map(([input]) =>
		new URL(String(input)).searchParams.get('txid')
	);
	expect(filters).toEqual([`eq.${stored}`, `eq.${stored}`]);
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

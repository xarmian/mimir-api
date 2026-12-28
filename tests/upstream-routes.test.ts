import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';

vi.mock('$env/static/public', () => ({
	PUBLIC_SUPABASE_URL: 'https://upstream.invalid',
	PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key'
}));
vi.mock('$env/dynamic/private', () => ({ env: { UPSTREAM_TIMEOUT_MS: '10' } }));

const modules = import.meta.glob<{ GET?: RequestHandler; POST?: RequestHandler }>(
	'../src/routes/**/+server.ts',
	{ eager: true }
);
const routes = Object.entries(modules).filter(([path]) => !path.includes('/tournament/'));
const params = {
	accountId: 'test-address',
	account_addresses: ['test-address'],
	last_known_round: 1,
	appId: 1,
	address: 'test-address',
	tokenIds: ['1_1'],
	startTs: '2026-10-28T00:00:00Z',
	endTs: '2026-10-29T00:00:00Z'
};

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function event(method: string, signal?: AbortSignal): RequestEvent {
	const url = new URL('https://app.invalid');
	for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
	const fixture: Pick<RequestEvent, 'url' | 'params' | 'request'> = {
		url,
		params: { currency: 'EUR' },
		request: new Request(url, {
			method,
			signal,
			...(method === 'POST' ? { body: JSON.stringify(params) } : {})
		})
	};
	return fixture as RequestEvent;
}

describe.each(['timeout', 'network'] as const)('%s failures', (failure) => {
	it.each(routes)(
		'%s returns a gateway JSON error from every handler',
		async (_path, route) => {
			vi.stubGlobal(
				'fetch',
				vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
					if (failure === 'network') throw new TypeError('fetch failed');
					return new Promise((_resolve, reject) => {
						init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
							once: true
						});
					});
				})
			);
			for (const method of ['GET', 'POST'] as const) {
				const handler = route[method];
				if (!handler) continue;
				const response = await handler(event(method));
				expect(response.status).toBe(failure === 'timeout' ? 504 : 502);
				expect(await response.json()).toEqual({
					error: failure === 'timeout' ? 'Upstream request timed out' : 'Upstream request failed'
				});
			}
		},
		1000
	);
});

function postBody(handler: RequestHandler, body: string) {
	const url = new URL('https://app.invalid');
	return handler({ url, params: {}, request: new Request(url, { method: 'POST', body }) } as never);
}

it.each(routes.filter(([, route]) => route.POST))(
	'%s refuses a body it cannot read as the mistake of the caller',
	async (path, route) => {
		const fetchMock = vi.fn<typeof fetch>(async () => Response.json([]));
		vi.stubGlobal('fetch', fetchMock);
		const malformed = await postBody(route.POST!, '{');
		expect(malformed.status).toBe(400);
		expect(await malformed.json()).toEqual({ error: 'Invalid JSON payload.' });
		expect(fetchMock).not.toHaveBeenCalled();

		// These routes answer a body of JSON null as a request without parameters.
		const acceptsNull = /nft-indexer|arc200\/tokens|hov\/events/.test(path);
		const empty = await postBody(route.POST!, 'null');
		expect(empty.status).toBe(acceptsNull ? 200 : 400);
	}
);

// Which secondary request this is, if any. The currency requests start together, so they are
// known by what they ask for, not by their turn.
function secondaryStep(input: Parameters<typeof fetch>[0], init?: RequestInit) {
	const url = String(input);
	if (url.includes('currency-api')) return 'currency fetch';
	if (url.includes('/calculate_token_usd_value')) {
		return String(init?.body).includes('p_timestamp') ? 'past price' : undefined;
	}
	return url.includes('/hov_events') ? undefined : 'name lookup';
}

function secondaryAnswer(step: string, request: string | undefined) {
	if (request === 'currency fetch') return new Response('{"usd":{"eur":1}}');
	return new Response(step === 'name lookup' ? '[{"who":"test-address"}]' : '1');
}

it.each(['currency fetch', 'past price', 'name lookup'])(
	'propagates transport failure from the secondary %s',
	async (step) => {
		vi.stubGlobal(
			'fetch',
			vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
				const request = secondaryStep(input, init);
				if (request === step) throw new TypeError('fetch failed');
				return secondaryAnswer(step, request);
			})
		);
		const path =
			step === 'name lookup'
				? '../src/routes/hov/events/+server.ts'
				: '../src/routes/v1/currencies/[...currency]/+server.ts';
		const response = await modules[path].GET!(event('GET'));
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: 'Upstream request failed' });
	}
);

it.each(routes)('%s forwards caller cancellation from every handler', async (_path, route) => {
	for (const method of ['GET', 'POST'] as const) {
		const handler = route[method];
		if (!handler) continue;
		const caller = new AbortController();
		const reason = new DOMException('Client disconnected', 'AbortError');
		const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
			caller.abort(reason);
			return new Promise((_resolve, reject) => {
				const signal = init?.signal;
				if (signal?.aborted) reject(signal.reason);
				else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		});
		vi.stubGlobal('fetch', fetchMock);
		const response = await handler(event(method, caller.signal));
		expect(fetchMock).toHaveBeenCalled();
		expect(fetchMock.mock.calls[0][1]?.signal?.reason).toBe(reason);
		expect(response.status).not.toBe(504);
	}
});

it.each(['past price', 'currency fetch', 'name lookup'])(
	'forwards caller cancellation to the secondary %s',
	async (step) => {
		const caller = new AbortController();
		const reason = new DOMException('Client disconnected', 'AbortError');
		const observed: (AbortSignal | null | undefined)[] = [];
		const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
			observed.push(init?.signal);
			const request = secondaryStep(input, init);
			if (request !== step) return secondaryAnswer(step, request);
			caller.abort(reason);
			return new Promise((_resolve, reject) => {
				const signal = init?.signal;
				if (signal?.aborted) reject(signal.reason);
				else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		});
		vi.stubGlobal('fetch', fetchMock);
		const path =
			step === 'name lookup'
				? '../src/routes/hov/events/+server.ts'
				: '../src/routes/v1/currencies/[...currency]/+server.ts';
		await modules[path].GET!(event('GET', caller.signal));
		expect(observed.length).toBe(step === 'name lookup' ? 2 : 3);
		for (const signal of observed) {
			expect(signal?.reason).toBe(reason);
		}
	}
);

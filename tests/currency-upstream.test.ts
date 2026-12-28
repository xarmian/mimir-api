import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { GET } from '../src/routes/v1/currencies/[...currency]/+server';

vi.mock('$env/static/public', () => ({
	PUBLIC_SUPABASE_URL: 'https://upstream.invalid',
	PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key'
}));
vi.mock('$env/dynamic/private', () => ({ env: { UPSTREAM_TIMEOUT_MS: '10' } }));

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function event(currency = 'EUR'): RequestEvent {
	const url = new URL('https://app.invalid/v1/currencies/' + currency);
	const fixture: Pick<RequestEvent, 'url' | 'params' | 'request'> = {
		url,
		params: { currency },
		request: new Request(url)
	};
	return fixture as RequestEvent;
}

// The three requests start together, so the rates request is known by its URL, not by its turn.
function stubRates(rates: typeof fetch) {
	vi.stubGlobal(
		'fetch',
		vi.fn<typeof fetch>(async (input, init) =>
			String(input).includes('currency-api') ? rates(input, init) : new Response('1')
		)
	);
}

it('sends the requests for both prices and the rates without waiting for an answer', async () => {
	let release = () => {};
	const allSent = new Promise<void>((resolve) => (release = resolve));
	const fetchMock = vi.fn<typeof fetch>(async (input) => {
		if (fetchMock.mock.calls.length === 3) release();
		await allSent;
		return new Response(String(input).includes('currency-api') ? '{"usd":{"eur":1}}' : '1');
	});
	vi.stubGlobal('fetch', fetchMock);
	const response = await Promise.race([
		GET(event()),
		new Promise<undefined>((resolve) => setTimeout(resolve, 500))
	]);
	expect(response?.status).toBe(200);
});

it('returns 504 JSON when the currency body aborts after headers on our deadline', async () => {
	stubRates(
		async (_input, init) =>
			new Response(
				new ReadableStream({
					start(controller) {
						init?.signal?.addEventListener(
							'abort',
							() => {
								controller.error(new DOMException('Body read aborted', 'AbortError'));
							},
							{ once: true }
						);
					}
				})
			)
	);
	const response = await GET(event());
	expect(response.status).toBe(504);
	expect(await response.json()).toEqual({ error: 'Upstream request timed out' });
	expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
});

it.each([400, 404, 429, 500, 504, 524])(
	'returns 502 JSON for a direct currency upstream HTTP %i',
	async (status) => {
		stubRates(async () => new Response('Upstream error details', { status }));
		const response = await GET(event());
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: 'Upstream request failed' });
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
	}
);

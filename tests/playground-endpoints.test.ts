import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import ApiPlayground from '../src/lib/components/ApiPlayground.svelte';
import { endpoints } from '../src/lib/endpoints';

const origin = 'https://api.example';

beforeEach(() => {
	vi.stubGlobal('window', { location: { origin } });
});
afterEach(() => {
	vi.unstubAllGlobals();
});

function renderPlayground(selectedEndpoint: string): string {
	return render(ApiPlayground, { props: { selectedEndpoint } }).body;
}

function unescapeHtml(html: string): string {
	return html
		.replace(/<!--.*?-->/gs, '')
		.replaceAll('&quot;', '"')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');
}

function endpointOptions(html: string): string[] {
	const select = html.match(/<select id="endpoint".*?<\/select>/s)?.[0] ?? '';
	return [...select.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1]);
}

function requestExample(html: string): string {
	return unescapeHtml(html.match(/<pre\b[^>]*><code>(.*?)<\/code><\/pre>/s)?.[1] ?? '');
}

function inputIds(html: string): string[] {
	return [...html.matchAll(/<input\b[^>]*?\bid="([^"]*)"/g)].map((match) => match[1]);
}

describe.each(endpoints)('playground endpoint $endpoint', ({ endpoint, path }) => {
	it('is in the endpoint list', () => {
		expect(endpointOptions(renderPlayground(endpoint))).toContain(endpoint);
	});

	it('requests its documented path', () => {
		expect(requestExample(renderPlayground(endpoint))).toBe(`curl "${origin}${path}"`);
	});
});

it('offers only the token IDs and timestamp inputs for token values', () => {
	expect(inputIds(renderPlayground('arc200values'))).toEqual(['tokenIds', 'timestamp']);
});

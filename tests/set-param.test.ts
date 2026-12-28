import { expect, it } from 'vitest';
import { setParam } from '../src/lib/set-param';

it('sends zero, and leaves out cleared fields and defaults', () => {
	const params = new URLSearchParams();
	setParam(params, 'max-price', 0);
	setParam(params, 'verified', '0');
	setParam(params, 'min-price', null);
	setParam(params, 'symbol', '');
	setParam(params, 'limit', null, 100);
	setParam(params, 'offset', 0, 0);
	expect(params.toString()).toBe('max-price=0&verified=0');
});

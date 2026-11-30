import { describe, expect, it } from '@jest/globals';
import { issuedStatusFromBitstring, statusFilterValues } from '../../../src/helpers/issued-credential-status.js';

describe('issuedStatusFromBitstring (U-74: a Bitstring entry reading "valid" stays issued)', () => {
	it.each<[{ valid?: boolean; message?: string }, string]>([
		[{ valid: true, message: 'valid' }, 'issued'],
		[{ valid: true, message: 'Valid' }, 'issued'],
		[{ valid: false, message: 'revoked' }, 'revoked'],
		[{ valid: false, message: 'suspended' }, 'suspended'],
		[{ valid: true }, 'issued'],
		[{ valid: false }, 'revoked'],
		[{ valid: false, message: 'unknown' }, 'revoked'],
		[{ valid: true, message: 'pending review' }, 'issued'],
	])('%j reads %s', (result, expected) => {
		expect(issuedStatusFromBitstring(result)).toBe(expected);
	});
});

describe('statusFilterValues', () => {
	it('matches rows synced as "valid" before the fix when filtering for issued', () => {
		expect(statusFilterValues('issued')).toEqual(['issued', 'valid']);
	});

	it('matches only the status asked for otherwise', () => {
		expect(statusFilterValues('revoked')).toEqual(['revoked']);
	});
});

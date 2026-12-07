import { describe, expect, it } from '@jest/globals';
import {
	assertIssuableList,
	issuanceStatus,
	unsupportedIssuanceStatus,
	unusableBitstringList,
	usableBitstringList,
} from '../../../src/helpers/issuance-status.js';

describe('unsupportedIssuanceStatus', () => {
	it('requires statusListType, which issuing needs to find the list (U-50: a missing type was a 500)', () => {
		const message = unsupportedIssuanceStatus({ statusListName: 'list', statusPurpose: 'revocation' });
		expect(message).toContain('credentialStatus.statusListType is required');
		expect(message).toContain('BitstringStatusList, StatusList2021');
		expect(
			unsupportedIssuanceStatus({ statusListName: 'list', statusListType: 'Other', statusPurpose: 'revocation' })
		).toContain('statusListType is required');
	});

	it('requires statusListName', () => {
		expect(unsupportedIssuanceStatus({ statusListType: 'StatusList2021', statusPurpose: 'revocation' })).toContain(
			'credentialStatus.statusListName is required'
		);
		expect(
			unsupportedIssuanceStatus({
				statusListName: ' ',
				statusListType: 'StatusList2021',
				statusPurpose: 'revocation',
			})
		).toContain('statusListName is required');
	});

	it('rejects a BitstringStatusList with the revocation purpose, naming what is supported', () => {
		const message = unsupportedIssuanceStatus({
			statusListName: 'list',
			statusListType: 'BitstringStatusList',
			statusPurpose: 'revocation',
		});
		expect(message).toContain("statusPurpose 'revocation' is not supported for statusListType BitstringStatusList");
		expect(message).toContain('refresh, message');
	});

	it('rejects a BitstringStatusList with the suspension purpose', () => {
		expect(
			unsupportedIssuanceStatus({
				statusListName: 'list',
				statusListType: 'BitstringStatusList',
				statusPurpose: 'suspension',
			})
		).toBeDefined();
	});

	it('rejects a StatusList2021 with a Bitstring purpose', () => {
		expect(
			unsupportedIssuanceStatus({
				statusListName: 'list',
				statusListType: 'StatusList2021',
				statusPurpose: 'message',
			})
		).toBeDefined();
	});

	it.each([
		[{ statusListName: 'list', statusListType: 'BitstringStatusList', statusPurpose: 'message' }],
		[{ statusListName: 'list', statusListType: 'BitstringStatusList', statusPurpose: 'refresh' }],
		[{ statusListName: 'list', statusListType: 'StatusList2021', statusPurpose: 'revocation' }],
		[{ statusListName: 'list', statusListType: 'StatusList2021', statusPurpose: 'suspension' }],
		[undefined],
	])('accepts %j', (status) => {
		expect(unsupportedIssuanceStatus(status)).toBeUndefined();
	});
});

describe('issuanceStatus (U-93: a Bitstring list for revocation or suspension can be issued against)', () => {
	it.each(['revocation', 'suspension'])('issues a Bitstring %s status with the message purpose', (purpose) => {
		const status = { statusListName: 'list', statusListType: 'BitstringStatusList', statusPurpose: purpose };
		const mapped = issuanceStatus(status);
		expect(mapped).toEqual({ ...status, statusPurpose: 'message' });
		expect(unsupportedIssuanceStatus(mapped)).toBeUndefined();
		expect(status.statusPurpose).toBe(purpose);
	});

	it.each([
		[{ statusListName: 'list', statusListType: 'BitstringStatusList', statusPurpose: 'message' }],
		[{ statusListName: 'list', statusListType: 'BitstringStatusList', statusPurpose: 'refresh' }],
		[{ statusListName: 'list', statusListType: 'StatusList2021', statusPurpose: 'revocation' }],
		[{ statusListName: 'list', statusListType: 'StatusList2021', statusPurpose: 'suspension' }],
		[undefined],
	])('leaves %j unchanged', (status) => {
		expect(issuanceStatus(status)).toBe(status);
	});
});

describe('creating a Bitstring list credentials can be issued against (#945)', () => {
	it.each(['revocation', 'suspension'])('adds message to a list asked for with %s only', (purpose) => {
		const list = usableBitstringList({ statusPurpose: purpose });
		expect(list.statusPurpose).toEqual(['message', purpose]);
		expect(list.statusSize).toBe(2);
		expect(list.statusMessages?.map((m) => m.message)).toEqual(['valid', 'revoked', 'suspended', 'unknown']);
	});

	it('keeps the size and messages the caller chose', () => {
		const statusMessages = [
			{ status: '0x0', message: 'ok' },
			{ status: '0x1', message: 'withdrawn' },
		];
		expect(usableBitstringList({ statusPurpose: 'revocation', statusMessages })).toEqual({
			statusPurpose: ['message', 'revocation'],
			statusSize: 1,
			statusMessages,
		});
		expect(usableBitstringList({ statusPurpose: 'revocation', statusSize: 1 })).toMatchObject({ statusSize: 1 });
	});

	it('leaves message, combined and refresh lists as asked', () => {
		for (const statusPurpose of ['message', 'refresh', ['message', 'revocation', 'suspension']]) {
			expect(usableBitstringList({ statusPurpose })).toEqual({ statusPurpose });
		}
	});

	it('reads a comma separated list of purposes', () => {
		expect(usableBitstringList({ statusPurpose: 'message,revocation' }).statusPurpose).toEqual([
			'message',
			'revocation',
		]);
		expect(usableBitstringList({ statusPurpose: 'revocation, suspension' }).statusPurpose).toEqual([
			'message',
			'revocation',
			'suspension',
		]);
	});

	it('refuses a one-bit suspension list, which could not say suspended', () => {
		expect(unusableBitstringList({ statusPurpose: 'suspension', statusSize: 1 })).toContain('statusSize');
		expect(unusableBitstringList({ statusPurpose: 'suspension' })).toBeUndefined();
		expect(unusableBitstringList({ statusPurpose: 'revocation', statusSize: 1 })).toBeUndefined();
	});

	it('names the problem when issuing against an older single-purpose list, and lets the rest through', () => {
		const issuing = { statusListType: 'BitstringStatusList', statusPurpose: 'message' };
		expect(() => assertIssuableList('old', 'revocation', issuing)).toThrow(/'old' was created for revocation only/);
		expect(() => assertIssuableList('new', ['message', 'revocation'], issuing)).not.toThrow();
		expect(() => assertIssuableList('unknown', undefined, issuing)).not.toThrow();
		expect(() =>
			assertIssuableList('sl', 'revocation', { statusListType: 'StatusList2021', statusPurpose: 'revocation' })
		).not.toThrow();
	});
});

import { describe, expect, it } from '@jest/globals';
import { issuanceStatus, unsupportedIssuanceStatus } from '../../../src/helpers/issuance-status.js';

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

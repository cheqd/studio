import { describe, expect, it, jest } from '@jest/globals';
import {
	ALREADY_DEACTIVATED,
	RESOLUTION_WITH_METADATA,
	isOwnDidAlreadyDeactivated,
} from '../../../src/helpers/did-deactivation.js';

const resolution = (deactivated?: boolean) => async () => ({ didDocumentMetadata: { deactivated } });

describe('isOwnDidAlreadyDeactivated (U-72)', () => {
	it('is true for the caller’s own DID that is already deactivated', async () => {
		await expect(
			isOwnDidAlreadyDeactivated({ isOwned: async () => true, resolve: resolution(true) })
		).resolves.toBe(true);
	});

	it('is false for an active DID', async () => {
		await expect(
			isOwnDidAlreadyDeactivated({ isOwned: async () => true, resolve: resolution(false) })
		).resolves.toBe(false);
	});

	it('never resolves, and is false, for a DID that is not the caller’s, so the 404 stays the same', async () => {
		const resolve = jest.fn(resolution(true));
		await expect(isOwnDidAlreadyDeactivated({ isOwned: async () => false, resolve })).resolves.toBe(false);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('reads a failed lookup as not known, so the request goes on as before', async () => {
		await expect(
			isOwnDidAlreadyDeactivated({
				isOwned: async () => {
					throw new Error('db down');
				},
				resolve: resolution(true),
			})
		).resolves.toBe(false);
		await expect(
			isOwnDidAlreadyDeactivated({
				isOwned: async () => true,
				resolve: async () => {
					throw new Error('resolver down');
				},
			})
		).resolves.toBe(false);
	});

	it('asks the resolver for metadata, which the cheqd resolver only returns when asked (deactivated Credo DID twice)', async () => {
		// Like the cheqd resolver: the bare DID document, wrapped with empty metadata, unless the full result is asked for
		const resolve = jest.fn(async (options?: { accept?: string }) =>
			options?.accept === RESOLUTION_WITH_METADATA.accept
				? { didDocumentMetadata: { deactivated: true } }
				: { didDocumentMetadata: {} }
		);
		await expect(isOwnDidAlreadyDeactivated({ isOwned: async () => true, resolve })).resolves.toBe(true);
		expect(resolve).toHaveBeenCalledWith(RESOLUTION_WITH_METADATA);
	});

	it('says nothing was changed, with a stable code', () => {
		expect(ALREADY_DEACTIVATED.code).toBe('already_deactivated');
		expect(ALREADY_DEACTIVATED.error('did:cheqd:testnet:x')).toBe(
			'Nothing was changed: did:cheqd:testnet:x is already deactivated.'
		);
	});
});

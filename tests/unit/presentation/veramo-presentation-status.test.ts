import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createAgent, type IIdentifier, type VerifiableCredential } from '@veramo/core';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { DIDManager, MemoryDIDStore } from '@veramo/did-manager';
import { getDidKeyResolver, KeyDIDProvider } from '@veramo/did-provider-key';
import { DIDResolverPlugin } from '@veramo/did-resolver';
import { KeyManager, MemoryKeyStore, MemoryPrivateKeyStore } from '@veramo/key-manager';
import { KeyManagementSystem } from '@veramo/kms-local';
import { Resolver } from 'did-resolver';

import { compactJwtOf, credentialsWithStatus, Veramo } from '../../../src/services/identity/providers/studio/agent.js';
import { CheqdW3CVerifiablePresentation } from '../../../src/services/w3c-presentation.js';
import type { VeramoAgent } from '../../../src/types/shared.js';

// POST /presentation/verify?verifyStatus=true on the Veramo engine:
// - a presentation whose credentials carry no status was a 500 (the plugin's StatusList2021 check throws, U-99);
// - a JWT credential on a Bitstring list was refused with "Credential JSON does not match JWT payload", because the
//   plugin re-verified Studio's re-shaped credential object instead of the signed JWT.
let agent: VeramoAgent;
let holder: IIdentifier;
let verifier: IIdentifier;

const realAgent = () =>
	createAgent({
		plugins: [
			new KeyManager({
				store: new MemoryKeyStore(),
				kms: { local: new KeyManagementSystem(new MemoryPrivateKeyStore()) },
			}),
			new DIDManager({
				store: new MemoryDIDStore(),
				defaultProvider: 'did:key',
				providers: { 'did:key': new KeyDIDProvider({ defaultKms: 'local' }) },
			}),
			new DIDResolverPlugin({ resolver: new Resolver({ ...getDidKeyResolver() }) }),
			new CredentialPlugin(),
		],
	}) as unknown as VeramoAgent;

const issue = (credentialStatus?: { id: string; type: string; [key: string]: unknown }) =>
	agent.createVerifiableCredential({
		credential: {
			issuer: { id: holder.did },
			credentialSubject: { id: holder.did, name: 'Test' },
			...(credentialStatus ? { credentialStatus } : {}),
		},
		proofFormat: 'jwt',
	}) as Promise<VerifiableCredential>;

// As the controller hands it over: Studio's presentation wrapper re-shapes each credential
const presented = async (credential: VerifiableCredential, challenge: string) => {
	const presentation = await Veramo.instance.createPresentation(
		agent,
		{ holder: holder.did, verifiableCredential: [credential] },
		{ domain: verifier.did, challenge }
	);
	return new CheqdW3CVerifiablePresentation(presentation as never) as never;
};

const bitstringStatus = {
	id: 'https://resolver.cheqd.net/1.0/identifiers/did:cheqd:testnet:x?resourceName=l&resourceType=BitstringStatusListCredential#3',
	type: 'BitstringStatusListEntry',
	statusPurpose: 'message',
	statusListIndex: '3',
	statusListCredential:
		'https://resolver.cheqd.net/1.0/identifiers/did:cheqd:testnet:x?resourceName=l&resourceType=BitstringStatusListCredential',
};

beforeAll(async () => {
	agent = realAgent();
	holder = await agent.didManagerCreate({ provider: 'did:key', kms: 'local' });
	verifier = await agent.didManagerCreate({ provider: 'did:key', kms: 'local' });
});

describe('Veramo presentation verify with verifyStatus', () => {
	it('verifies a presentation whose credentials carry no status, instead of failing (U-99)', async () => {
		const presentation = await presented(await issue(), 'ch-1');
		const result = await Veramo.instance.verifyPresentation(agent, presentation, {
			domain: verifier.did,
			challenge: 'ch-1',
			verifyStatus: true,
		});
		expect(result.error).toBeUndefined();
		expect(result.verified).toBe(true);
	});

	it('hands the plugin the signed JWT of each credential for a Bitstring status check', async () => {
		const credential = await issue(bitstringStatus);
		const presentation = await presented(credential, 'ch-2');
		const cheqdVerifyPresentationWithStatusList = jest.fn(async (args: unknown) => {
			// What the plugin does first for each credential: verify it again. With the JWT this passes.
			const vcs = (args as { presentation: { verifiableCredential: unknown[] } }).presentation
				.verifiableCredential;
			const checks = await Promise.all(
				vcs.map((vc) =>
					agent.verifyCredential({ credential: vc as never, policies: { credentialStatus: false } })
				)
			);
			return { verified: checks.every((c) => c.verified), error: checks.find((c) => c.error)?.error };
		});
		const cheqdVerifyPresentation = jest.fn();
		const fake = {
			...agent,
			cheqdVerifyPresentationWithStatusList,
			cheqdVerifyPresentation,
		} as unknown as VeramoAgent;

		const result = await Veramo.instance.verifyPresentation(fake, presentation, {
			domain: verifier.did,
			challenge: 'ch-2',
			verifyStatus: true,
		});

		expect(cheqdVerifyPresentation).not.toHaveBeenCalled();
		const sent = (
			cheqdVerifyPresentationWithStatusList.mock.calls[0][0] as {
				presentation: { verifiableCredential: unknown[] };
			}
		).presentation.verifiableCredential;
		expect(sent).toEqual([credential.proof.jwt]);
		expect(result.error).toBeUndefined();
		expect(result.verified).toBe(true);
	});

	it('the re-shaped credential object alone does not re-verify, which is why the JWT is sent', async () => {
		const credential = await issue(bitstringStatus);
		const presentation = (await presented(credential, 'ch-3')) as unknown as { verifiableCredential: unknown[] };
		const reshaped = JSON.parse(JSON.stringify(presentation.verifiableCredential[0]));
		const check = await agent.verifyCredential({ credential: reshaped, policies: { credentialStatus: false } });
		expect(check.verified).toBe(false);
		expect(String(check.error?.message)).toContain('Credential JSON does not match JWT payload');
	});
});

describe('presentation credential helpers', () => {
	it('finds the credentials that carry a status, from objects or compact JWTs', async () => {
		const withStatus = await issue(bitstringStatus);
		const without = await issue();
		expect(credentialsWithStatus([without, withStatus.proof.jwt])).toHaveLength(1);
		expect(credentialsWithStatus([without])).toHaveLength(0);
		expect(credentialsWithStatus(undefined)).toHaveLength(0);
	});

	it('takes the compact JWT of a JWT credential and leaves others alone', () => {
		expect(compactJwtOf({ proof: { type: 'JwtProof2020', jwt: 'a.b.c' } })).toBe('a.b.c');
		expect(compactJwtOf('x.y.z')).toBe('x.y.z');
		const ld = { proof: { type: 'Ed25519Signature2020' } };
		expect(compactJwtOf(ld)).toBe(ld);
	});
});

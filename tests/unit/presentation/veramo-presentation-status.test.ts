import { beforeAll, describe, expect, it } from '@jest/globals';
import { createAgent, type IIdentifier, type VerifiableCredential } from '@veramo/core';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { DIDManager, MemoryDIDStore } from '@veramo/did-manager';
import { getDidKeyResolver, KeyDIDProvider } from '@veramo/did-provider-key';
import { DIDResolverPlugin } from '@veramo/did-resolver';
import { KeyManager, MemoryKeyStore, MemoryPrivateKeyStore } from '@veramo/key-manager';
import { KeyManagementSystem } from '@veramo/kms-local';
import { Resolver } from 'did-resolver';

import { Veramo } from '../../../src/services/identity/providers/studio/agent.js';
import { CheqdW3CVerifiablePresentation } from '../../../src/services/w3c-presentation.js';
import type { VeramoAgent } from '../../../src/types/shared.js';

// POST /presentation/verify?verifyStatus=true on the Veramo engine, for credentials that carry no status (U-99). Those
// that do are in tests/unit/identity/engine-interop/presentation-status.test.ts.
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

const issue = () =>
	agent.createVerifiableCredential({
		credential: {
			issuer: { id: holder.did },
			credentialSubject: { id: holder.did, name: 'Test' },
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
});

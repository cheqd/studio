import { describe, expect, it } from '@jest/globals';
import { createAgent, type IDIDManager, type IKeyManager, type IResolver, type ICredentialPlugin } from '@veramo/core';
import { KeyManager, MemoryKeyStore, MemoryPrivateKeyStore } from '@veramo/key-manager';
import { KeyManagementSystem } from '@veramo/kms-local';
import { DIDManager, MemoryDIDStore } from '@veramo/did-manager';
import { KeyDIDProvider, getDidKeyResolver } from '@veramo/did-provider-key';
import { DIDResolverPlugin } from '@veramo/did-resolver';
import { CredentialPlugin } from '@veramo/credential-w3c';
import {
	CredentialIssuerLD,
	LdDefaultContexts,
	VeramoEd25519Signature2018,
	VeramoEd25519Signature2020,
	type ICredentialIssuerLD,
} from '@veramo/credential-ld';
import { Resolver } from 'did-resolver';
import {
	BITSTRING_STATUS_CONTEXT_URL,
	LdStatusContexts,
	STATUS_LIST_2021_CONTEXT_URL,
	STATUS_LIST_2021_PLUGIN_CONTEXT_URL,
} from '../../../src/helpers/ld-status-contexts.js';

type Agent = IDIDManager & IKeyManager & IResolver & ICredentialPlugin & ICredentialIssuerLD;

// The Veramo engine signs JSON-LD with only the context maps it is given (remote fetching is off). The cheqd plugin
// adds a status-list context to every JSON-LD credential it issues with a status list, so without these contexts the
// issue failed (U-50).
const agentWith = (contextMaps: Map<string, unknown>[]) =>
	createAgent<Agent>({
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
			new CredentialIssuerLD({
				contextMaps: contextMaps as never,
				suites: [new VeramoEd25519Signature2018(), new VeramoEd25519Signature2020()],
			}),
		],
	});

const sl2021Credential = (issuer: string) => ({
	'@context': ['https://www.w3.org/2018/credentials/v1', 'https://schema.org', STATUS_LIST_2021_PLUGIN_CONTEXT_URL],
	type: ['VerifiableCredential', 'Person'],
	issuer: { id: issuer },
	issuanceDate: new Date().toISOString(),
	credentialSubject: { id: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK', name: 'Ada' },
	credentialStatus: {
		id: `https://resolver.cheqd.net/1.0/identifiers/${issuer}?resourceName=list&resourceType=StatusList2021Revocation#7`,
		type: 'StatusList2021Entry',
		statusPurpose: 'revocation',
		statusListIndex: '7',
	},
});

const bitstringCredential = (issuer: string) => ({
	'@context': ['https://www.w3.org/2018/credentials/v1', BITSTRING_STATUS_CONTEXT_URL],
	type: ['VerifiableCredential'],
	issuer: { id: issuer },
	issuanceDate: new Date().toISOString(),
	credentialSubject: { id: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK' },
	credentialStatus: {
		id: `https://resolver.cheqd.net/1.0/identifiers/${issuer}?resourceName=list&resourceType=BitstringStatusListCredential#3`,
		type: 'BitstringStatusListEntry',
		statusPurpose: 'message',
		statusListIndex: '3',
		statusListCredential: `https://resolver.cheqd.net/1.0/identifiers/${issuer}?resourceName=list&resourceType=BitstringStatusListCredential`,
		statusSize: 2,
		statusMessage: [
			{ status: '0x0', message: 'valid' },
			{ status: '0x1', message: 'revoked' },
		],
	},
});

describe('JSON-LD status-list contexts for the Veramo engine', () => {
	it('maps the address the plugin uses, and the published one, to the same StatusList2021 document', () => {
		expect(LdStatusContexts.get(STATUS_LIST_2021_PLUGIN_CONTEXT_URL)).toBe(
			LdStatusContexts.get(STATUS_LIST_2021_CONTEXT_URL)
		);
		expect(JSON.stringify(LdStatusContexts.get(BITSTRING_STATUS_CONTEXT_URL))).toContain(
			'BitstringStatusListEntry'
		);
	});

	it('cannot sign a JSON-LD credential with a status entry from the default contexts alone', async () => {
		const agent = agentWith([LdDefaultContexts]);
		const { did } = await agent.didManagerCreate({ options: { keyType: 'Ed25519' } });
		await expect(
			agent.createVerifiableCredential({ credential: sl2021Credential(did), proofFormat: 'lds' })
		).rejects.toThrow();
	});

	it.each([
		['StatusList2021', sl2021Credential],
		['Bitstring', bitstringCredential],
	])('signs and verifies a JSON-LD credential with a %s status entry', async (_label, build) => {
		const agent = agentWith([LdDefaultContexts, LdStatusContexts]);
		const { did } = await agent.didManagerCreate({ options: { keyType: 'Ed25519' } });
		const credential = await agent.createVerifiableCredential({ credential: build(did), proofFormat: 'lds' });
		expect(credential.proof).toBeDefined();
		const result = await agent.verifyCredential({ credential, policies: { credentialStatus: false } });
		expect(result.verified).toBe(true);
	});
});

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { canonicalizeAgentCard, verifyAgentCardSignature } from '@a2a-js/sdk';
import type { AgentCard } from '@a2a-js/sdk';
import { createRetrievePublicKey } from '@cheqd/agent-identity';
import { AgentService } from '../../../src/services/agent/agent-service.js';
import {
	CHEQD_TRUST_EXTENSION_URI,
	buildAgentCard,
	signAgentCard,
	verifyAgentCardForDid,
} from '../../../src/services/agent/agent-card.js';
import { didSigner, resolveDidKeys } from '../../../src/services/agent/agent-engine.js';
import { customerA, newWorld, seedOrganisationDid } from './fakes.js';
import type { FakeStore, World } from './fakes.js';
import type { IdentityEngine } from '../../../src/services/identity/engine/identity-engine.js';

let world: World;
let store: FakeStore;
let service: AgentService;
let engine: IdentityEngine;

beforeEach(async () => {
	// The SDK logs every failed signature entry (with the card) at debug level.
	jest.spyOn(console, 'debug').mockImplementation(() => undefined);
	const fresh = newWorld();
	world = fresh.world;
	store = fresh.store;
	engine = await fresh.engineFor(customerA);
	service = new AgentService({ store, engineFor: fresh.engineFor });
});

const resolver = (did: string) => engine.resolveDid(did).then((resolution) => resolution.didDocument);

describe('A2A agent card (toolkit key resolver + @a2a-js/sdk)', () => {
	async function agentWithCard(publish = false) {
		const agent = await service.register(customerA, {
			name: 'Travel agent',
			description: 'Books trips',
			network: 'testnet',
		});
		const created = await service.createCard(customerA, agent.agentId, {
			card: {
				endpoint: 'https://agent.example/a2a',
				skills: [{ id: 'book', name: 'Book a trip', tags: ['travel'] }],
			},
			publish,
		});
		return { agent, created };
	}

	it('builds a card anchored to the agent DID by the cheqd trust extension', async () => {
		const agent = await service.register(customerA, { name: 'Travel agent', network: 'testnet' });
		const card = buildAgentCard(agent, { endpoint: 'https://agent.example/a2a' }) as unknown as {
			name: string;
			capabilities: { extensions: Array<{ uri: string; params: { anchoredDid: string } }> };
			supportedInterfaces: Array<{ url: string; protocolBinding: string }>;
		};
		expect(card.name).toBe('Travel agent');
		expect(card.supportedInterfaces[0]).toMatchObject({
			url: 'https://agent.example/a2a',
			protocolBinding: 'JSONRPC',
		});
		expect(card.capabilities.extensions[0]).toMatchObject({
			uri: CHEQD_TRUST_EXTENSION_URI,
			params: { anchoredDid: agent.did },
		});
	});

	it('is signed with the P-256 key and verifies with the toolkit resolver and the SDK verifier', async () => {
		const { agent, created } = await agentWithCard();
		expect(created.version).toBe(1);
		const signature = (created.card as { signatures: Array<{ protected: string; signature: string }> })
			.signatures[0];
		const header = JSON.parse(Buffer.from(signature?.protected as string, 'base64url').toString());
		expect(header).toEqual({ alg: 'ES256', kid: `${agent.did}#key-1`, typ: 'JOSE' });
		expect(created.jws).toBe(`${signature?.protected}..${signature?.signature}`);

		// Independently of Studio's own check: the toolkit resolver, pinned to the agent DID, and the SDK verifier.
		const retrieve = createRetrievePublicKey({
			expectedDid: agent.did,
			resolveDidCheqd: async (did) => (await resolver(did)) as never,
		});
		await expect(verifyAgentCardSignature(retrieve)(created.card as unknown as AgentCard)).resolves.toBeUndefined();
	});

	it('can be signed with the Ed25519 key instead', async () => {
		const agent = await service.register(customerA, { name: 'a', network: 'testnet' });
		const created = await service.createCard(customerA, agent.agentId, {
			card: { endpoint: 'https://a.example/a2a' },
			alg: 'EdDSA',
		});
		const check = await verifyAgentCardForDid(created.card as unknown as AgentCard, agent.did, resolver as never);
		expect(check).toEqual({ ok: true, reasons: [] });
	});

	it('numbers versions and returns the latest, or a given version', async () => {
		const { agent } = await agentWithCard();
		await service.createCard(customerA, agent.agentId, { card: { endpoint: 'https://agent.example/v2' } });
		expect((await service.getCard(customerA, agent.agentId)).version).toBe(2);
		expect((await service.getCard(customerA, agent.agentId, 1)).version).toBe(1);
	});

	it('is published as a DID-Linked Resource of type A2AAgentCard only when asked', async () => {
		const { created: unpublished } = await agentWithCard(false);
		expect(unpublished.resourceId).toBeNull();
		expect(world.resources.size).toBe(0);

		const { agent, created } = await agentWithCard(true);
		expect(created.resourceId).toBeTruthy();
		expect(created.publishedAt).toBeInstanceOf(Date);
		const resource = world.resources.get(created.resourceId as string);
		expect(resource).toMatchObject({ did: agent.did, resourceType: 'A2AAgentCard', version: '1' });
		expect(JSON.parse(Buffer.from(resource?.data as Uint8Array).toString())).toEqual(created.card);
	});

	describe('showing who the agent acts for (U-101, opt-in)', () => {
		type Params = { anchoredDid: string; actsFor?: { did: string; credential: string; statusList?: string } };
		const trustParams = (card: unknown) =>
			(
				card as { capabilities: { extensions: Array<{ uri: string; params: Params }> } }
			).capabilities.extensions.find((extension) => extension.uri === CHEQD_TRUST_EXTENSION_URI)?.params;

		async function agentActingFor() {
			const organisation = await seedOrganisationDid(world, customerA);
			const agent = await service.register(customerA, {
				name: 'a',
				network: 'testnet',
				actsForDid: organisation,
			});
			const { credential } = await service.grantAuthority(customerA, agent.agentId, { grantType: 'acts-for' });
			return { organisation, agent, credential: credential.value as string };
		}

		it('leaves the organisation out unless asked', async () => {
			const { agent } = await agentActingFor();
			const created = await service.createCard(customerA, agent.agentId, {
				card: { endpoint: 'https://a.example' },
			});
			expect(trustParams(created.card)).toEqual({ anchoredDid: agent.did });
		});

		it('adds the organisation, the acts-for credential and its status list, inside the signed card', async () => {
			const { organisation, agent, credential } = await agentActingFor();
			const created = await service.createCard(customerA, agent.agentId, {
				card: { endpoint: 'https://a.example' },
				showActsFor: true,
			});
			const params = trustParams(created.card);
			expect(params?.actsFor?.did).toBe(organisation);
			expect(params?.actsFor?.credential).toBe(credential);
			expect(params?.actsFor?.statusList).toBeTruthy();
			// Part of what was signed: the card still verifies, and an edit to actsFor breaks it
			const check = await verifyAgentCardForDid(
				created.card as unknown as AgentCard,
				agent.did,
				resolver as never
			);
			expect(check).toEqual({ ok: true, reasons: [] });
			const edited = structuredClone(created.card) as unknown as AgentCard;
			(trustParams(edited) as Params).actsFor = { did: 'did:cheqd:testnet:someone-else', credential };
			expect((await verifyAgentCardForDid(edited, agent.did, resolver as never)).ok).toBe(false);
		});

		it('refuses with 409 when the agent has no live acts-for credential, before using a key', async () => {
			const agent = await service.register(customerA, { name: 'a', network: 'testnet' });
			let error: { status?: number; code?: string } | undefined;
			try {
				await service.createCard(customerA, agent.agentId, {
					card: { endpoint: 'https://a.example' },
					showActsFor: true,
				});
			} catch (e) {
				error = e as { status: number; code: string };
			}
			expect(error).toMatchObject({ status: 409, code: 'acts_for_missing' });
			expect(await store.latestCardVersion(customerA.customerId, agent.agentId)).toBe(0);
		});
	});

	it('rejects a card edited after signing', async () => {
		const { agent, created } = await agentWithCard();
		const tampered = { ...(created.card as object), name: 'Evil agent' } as unknown as AgentCard;
		const check = await verifyAgentCardForDid(tampered, agent.did, resolver as never);
		expect(check.ok).toBe(false);
	});

	it('rejects a card signed by another key that claims the agent kid', async () => {
		const { agent } = await agentWithCard();
		const other = await service.register(customerA, { name: 'other', network: 'testnet' });
		const otherKeys = (await resolveDidKeys(engine, other.did)).keys;
		const forged = await signAgentCard(
			buildAgentCard(other, { endpoint: 'https://agent.example/a2a' }),
			didSigner(engine, customerA, other.did, otherKeys[0] as never),
			resolver as never
		);
		// Re-label the signature as the first agent's key: the protected header is signed, so editing it breaks it.
		const header = JSON.parse(
			Buffer.from(
				(forged.card as never as { signatures: Array<{ protected: string }> }).signatures[0]
					?.protected as string,
				'base64url'
			).toString()
		);
		header.kid = `${agent.did}#key-1`;
		const relabelled = {
			...forged.card,
			signatures: [
				{
					...(forged.card as never as { signatures: object[] }).signatures[0],
					protected: Buffer.from(JSON.stringify(header)).toString('base64url'),
				},
			],
		} as unknown as AgentCard;
		expect((await verifyAgentCardForDid(relabelled, agent.did, resolver as never)).ok).toBe(false);
	});

	it('ignores a signer-supplied jku and refuses a kid under another DID (SDK accepts any one valid signature)', async () => {
		const { agent, created } = await agentWithCard();
		const other = await service.register(customerA, { name: 'other', network: 'testnet' });
		// A card whose only signature is a valid one by ANOTHER DID, with an attacker jku: it must not verify for the agent.
		const protectedHeader = Buffer.from(
			JSON.stringify({
				alg: 'ES256',
				kid: `${other.did}#key-1`,
				typ: 'JOSE',
				jku: 'https://attacker.example/jwks.json',
			})
		).toString('base64url');
		const payload = Buffer.from(canonicalizeAgentCard(created.card as unknown as AgentCard)).toString('base64url');
		const signature = await (engine.signWithDidKey as NonNullable<IdentityEngine['signWithDidKey']>).call(
			engine,
			{
				did: other.did,
				kid: `${other.did}#key-1`,
				alg: 'ES256',
				data: Buffer.from(`${protectedHeader}.${payload}`) as never,
			},
			customerA
		);
		const card = {
			...(created.card as object),
			signatures: [{ protected: protectedHeader, signature: Buffer.from(signature).toString('base64url') }],
		} as unknown as AgentCard;
		const check = await verifyAgentCardForDid(card, agent.did, resolver as never);
		expect(check.ok).toBe(false);
		expect(check.reasons).toEqual(['kid_wrong_did']);
		// And it would have verified for the other DID, so the refusal is the pin and not a broken signature.
		expect((await verifyAgentCardForDid(card, other.did, resolver as never)).ok).toBe(true);
	});

	it('refuses did:web: that needs the shared fetch wrapper that blocks internal destinations', async () => {
		const { created } = await agentWithCard();
		const check = await verifyAgentCardForDid(
			created.card as unknown as AgentCard,
			'did:web:agent.example',
			resolver as never
		);
		expect(check).toEqual({ ok: false, reasons: ['unsupported_did_method'] });
	});
});

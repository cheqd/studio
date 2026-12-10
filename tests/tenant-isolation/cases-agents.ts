/**
 * Cross-tenant cases for the agent routes, in the same shape as cases.ts. Every one names A's agent (and, where the
 * route takes one, its grant or payment address). The agent engine needs a ledger for some of these, so the control only
 * asks that the owner gets past the ownership check: the answer is not the one a stranger gets.
 */
import type { Case } from './cases.js';
import type { Tenant } from './harness/app.js';

const owned: Case['oracle'] = { kind: 'response', reached: (_status, text) => !text.includes('Agent not found') };
const read: Case['oracle'] = { kind: 'read-one' };
const agentCase = (
	route: string,
	title: string,
	oracle: Case['oracle'],
	path: (t: Tenant) => string,
	body?: unknown
): Case => ({
	route,
	title,
	oracle,
	request: (t) => ({ method: route.split(' ')[0], path: `/agents/${t.agentId}${path(t)}`, body }),
});

const tomorrow = () => new Date(Date.now() + 24 * 3600 * 1000).toISOString();
const ACCOUNT = `eip155:8453:0x${'11'.repeat(20)}`;

// Order matters for the controls, which act on the owner's own agent: the reads, then the changes, the delete last.
export const agentCases: Case[] = [
	agentCase('GET /agents/:agentId', 'read an agent', read, () => ''),
	agentCase('GET /agents/:agentId/card', 'read an agent card', read, () => '/card'),
	agentCase('GET /agents/:agentId/authority', 'list an agent’s grants', read, () => '/authority'),
	agentCase(
		'GET /agents/:agentId/authority/:grantId/credential',
		'download a grant’s credential',
		read,
		(t) => `/authority/${t.grantId}/credential`
	),
	agentCase('GET /agents/:agentId/keys', 'list an agent’s keys', owned, () => '/keys'),
	agentCase('GET /agents/:agentId/activity', 'read an agent’s activity', read, () => '/activity'),
	agentCase(
		'GET /agents/:agentId/payment-addresses',
		'list an agent’s payment addresses',
		read,
		() => '/payment-addresses'
	),
	agentCase(
		'GET /agents/:agentId/payment-addresses/:bindingId/credential',
		'download a payment address credential',
		read,
		(t) => `/payment-addresses/${t.bindingId}/credential`
	),
	agentCase('GET /agents/:agentId/settlement', 'read an agent’s settlement view', owned, () => '/settlement'),
	agentCase('PATCH /agents/:agentId', 'rename an agent', read, () => '', { name: 'Renamed' }),
	agentCase('POST /agents/:agentId/card', 'sign a card for an agent', owned, () => '/card', {
		card: { endpoint: 'https://example.com/a2a' },
	}),
	agentCase('POST /agents/:agentId/authority', 'grant authority to an agent', owned, () => '/authority', {
		grantType: 'tool-scope',
		tools: ['search'],
	}),
	agentCase(
		'PATCH /agents/:agentId/authority/:grantId',
		'change a grant’s expiry',
		owned,
		(t) => `/authority/${t.grantId}`,
		{ expiresAt: tomorrow() }
	),
	agentCase('POST /agents/:agentId/keys', 'add a key to an agent', owned, () => '/keys', { type: 'Ed25519' }),
	agentCase('GET /agents/:agentId/own-keys', 'list the keys an agent holds itself', owned, () => '/own-keys'),
	agentCase(
		'POST /agents/:agentId/own-keys/challenge',
		'ask for a challenge to prove an agent’s key',
		owned,
		() => '/own-keys/challenge',
		{ type: 'Ed25519', purpose: 'register' }
	),
	// A proof for another account's agent is refused before it is read: the control gets past ownership to the proof check
	agentCase('POST /agents/:agentId/own-keys', 'register a key an agent holds itself', owned, () => '/own-keys', {
		proof: 'e30.e30.e30',
	}),
	agentCase('POST /agents/:agentId/keys/rotate', 'rotate an agent’s key', owned, () => '/keys/rotate', {
		keyId: '#key-1',
		confirm: true,
	}),
	agentCase(
		'POST /agents/:agentId/payment-addresses',
		'bind a payment address to an agent',
		owned,
		() => '/payment-addresses',
		{ account: ACCOUNT }
	),
	agentCase('DELETE /agents/:agentId/authority/:grantId', 'revoke a grant', read, (t) => `/authority/${t.grantId}`),
	agentCase(
		'DELETE /agents/:agentId/payment-addresses/:bindingId',
		'revoke a payment address',
		read,
		(t) => `/payment-addresses/${t.bindingId}`
	),
	agentCase('DELETE /agents/:agentId', 'delete an agent', read, () => ''),
];

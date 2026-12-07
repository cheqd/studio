import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from '@jest/globals';
import { FileNonceCacheProvider } from '@cheqd/agent-identity';
import { createMandateConsumptionStore } from '@cheqd/agent-identity-ap2';
import { verifyOpenMandate } from '../../../src/services/agent/ap2-mandate.js';

/**
 * AP2 vectors: one open mandate Studio issued on cheqd testnet through the Credo engine, presented by its agent in
 * several ways, with the verdict on each. Written by `tests/integration/agent-interop-live.test.ts`. They are replayed
 * in order, because a budget, a count and a nonce depend on what came before, at the time each was made.
 */
it('replays the AP2 presentations recorded on testnet with the same verdicts', async () => {
	const file = JSON.parse(await readFile('tests/unit/agent/fixtures/ap2-open-mandate-vectors.json', 'utf8'));
	const directory = await mkdtemp(join(tmpdir(), 'ap2-vectors-'));
	const nonces = new FileNonceCacheProvider({ directory: join(directory, 'nonces') });
	const consumption = createMandateConsumptionStore({ directory: join(directory, 'uses') });
	const verdicts: Array<{ label: string; reasons: string[] }> = [];
	for (const vector of file.vectors) {
		const result = await verifyOpenMandate({
			...vector,
			audience: file.audience,
			issuerPublicJwk: file.issuerPublicJwk,
			agentKeys: file.agentKeys,
			consumeNonce: (nonce) => nonces.consume(nonce, 300),
			readStatus: async (uri, index) => {
				expect({ uri, idx: index }).toEqual(file.status);
				return { status: vector.label === 'revoked' ? 1 : 0, verified: true };
			},
			consumption,
		});
		verdicts.push({ label: vector.label, reasons: result.reasons });
	}
	await rm(directory, { recursive: true, force: true });
	expect(verdicts.length).toBeGreaterThan(10);
	expect(verdicts).toEqual(file.vectors.map(({ label, reasons }: (typeof verdicts)[number]) => ({ label, reasons })));
});

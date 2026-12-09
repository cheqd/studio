import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { getMetadataArgsStorage } from 'typeorm';
import { StudioMigrations1791702800000 } from '../../../src/database/migrations/1791702800000-studio-migrations.js';
import { AgentOwnKeyEntity } from '../../../src/database/entities/agent-own-key.entity.js';
import { AgentKeyChallengeEntity } from '../../../src/database/entities/agent-key-challenge.entity.js';

const run = async () => {
	const up: string[] = [];
	const down: string[] = [];
	const migration = new StudioMigrations1791702800000();
	await migration.up({ query: async (sql: string) => void up.push(sql) } as never);
	await migration.down({ query: async (sql: string) => void down.push(sql) } as never);
	return { up: up.join('\n'), down: down.join('\n') };
};

describe('agentOwnKey migration', () => {
	it('is registered with the connection, with both entities', () => {
		const types = readFileSync('src/database/types/types.ts', 'utf8');
		expect(types.match(/StudioMigrations1791702800000/g)?.length).toBe(2);
		expect(types).toMatch(/\bAgentOwnKeyEntity,/);
		expect(types).toMatch(/\bAgentKeyChallengeEntity,/);
	});

	it('adds two tables, alters nothing that exists, keeps no private key, and drops both down', async () => {
		const { up, down } = await run();
		expect(up).toMatch(/CREATE TABLE "agentOwnKey"/);
		expect(up).toMatch(/CREATE TABLE "agentKeyChallenge"/);
		expect(up).not.toMatch(/ALTER TABLE "(?!agentOwnKey"|agentKeyChallenge")/);
		expect(up).not.toMatch(/"(privateKey|privateKeyJwk|secret|d)"/);
		expect(up).toMatch(/CREATE UNIQUE INDEX "UQ_agentOwnKey_thumbprint" ON "agentOwnKey" \("thumbprint"\)/);
		expect(up).toMatch(/CREATE UNIQUE INDEX "UQ_agentOwnKey_didKey" ON "agentOwnKey" \("didKey"\)/);
		expect(up).toMatch(/"UQ_agentOwnKey_agentId_keyType_current"[^\n]*WHERE "replacedAt" IS NULL/);
		expect(down).toMatch(/DROP TABLE "agentKeyChallenge"[\s\S]*DROP TABLE "agentOwnKey"/);
	});

	it('deletes keys and challenges with the customer (account deletion) and the agent', async () => {
		const { up } = await run();
		for (const table of ['agentOwnKey', 'agentKeyChallenge'])
			for (const [column, target] of [
				['customerId', 'customer'],
				['agentId', 'agent'],
			])
				expect(up).toMatch(
					new RegExp(
						`ALTER TABLE "${table}" ADD CONSTRAINT [^\\n]*FOREIGN KEY \\("${column}"\\) REFERENCES "${target}"\\([^)]*\\) ON DELETE CASCADE`
					)
				);
		for (const entity of [AgentOwnKeyEntity, AgentKeyChallengeEntity]) {
			const relations = getMetadataArgsStorage().relations.filter((r) => r.target === entity);
			for (const name of ['customer', 'agent'])
				expect(relations.find((r) => r.propertyName === name)?.options.onDelete).toBe('CASCADE');
		}
	});
});

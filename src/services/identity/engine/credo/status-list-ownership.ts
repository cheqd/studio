import type { DataSource } from 'typeorm';
import type { StatusListOwnership, StatusListVersion, StatusListVersions } from './status-lists.js';

/** Who registered a list, from Studio's `statusRegistry` table. Answers from a count, scoped in the query. */
export class TypeOrmStatusListOwnership implements StatusListOwnership {
	constructor(private readonly dataSource: DataSource) {}

	async countClaimedByOthers(customerId: string, did: string, name: string): Promise<number> {
		const rows: { count: string }[] = await this.dataSource.query(
			`SELECT count(*)::text AS count FROM "statusRegistry"
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "customerId" <> $3`,
			[did, name, customerId]
		);
		return Number(rows[0]?.count ?? 0);
	}

	async isManaged(did: string, name: string, resourceType: string): Promise<boolean> {
		const registryType = AGENT_REGISTRY_TYPE[resourceType];
		if (!registryType) return false;
		const rows: unknown[] = await this.dataSource.query(
			`SELECT 1 FROM "statusRegistry" WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3 LIMIT 1`,
			[did, name, registryType]
		);
		return rows.length > 0;
	}
}

/** How `statusRegistry` names the lists kept for agent credentials, by the type of their ledger resource. */
const AGENT_REGISTRY_TYPE: Record<string, string | undefined> = {
	TokenStatusList: 'TokenStatusList',
	BitstringStatusListCredential: 'SignedBitstringStatusList',
};

/** Kept in the `metadata` of the list's `statusRegistry` row, as `lastWritten`. Written under the payer lock. */
export class TypeOrmStatusListVersions implements StatusListVersions {
	constructor(private readonly dataSource: DataSource) {}

	async last(did: string, name: string, resourceType: string): Promise<StatusListVersion | undefined> {
		const rows: { lastWritten: StatusListVersion | null }[] = await this.dataSource.query(
			`SELECT "metadata"->'lastWritten' AS "lastWritten" FROM "statusRegistry"
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3`,
			[did, name, AGENT_REGISTRY_TYPE[resourceType]]
		);
		return rows[0]?.lastWritten ?? undefined;
	}

	async record(did: string, name: string, resourceType: string, written: StatusListVersion): Promise<void> {
		await this.dataSource.query(
			`UPDATE "statusRegistry" SET "metadata" = (COALESCE("metadata"::jsonb, '{}') || $4::jsonb)::json
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3`,
			[did, name, AGENT_REGISTRY_TYPE[resourceType], JSON.stringify({ lastWritten: written })]
		);
	}
}

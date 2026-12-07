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
}

/** Kept in the `metadata` of the list's `statusRegistry` row, as `lastWritten`. Written under the payer lock. */
export class TypeOrmStatusListVersions implements StatusListVersions {
	constructor(private readonly dataSource: DataSource) {}

	async last(did: string, name: string): Promise<StatusListVersion | undefined> {
		const rows: { lastWritten: StatusListVersion | null }[] = await this.dataSource.query(
			`SELECT "metadata"->'lastWritten' AS "lastWritten" FROM "statusRegistry"
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = 'TokenStatusList'`,
			[did, name]
		);
		return rows[0]?.lastWritten ?? undefined;
	}

	async record(did: string, name: string, written: StatusListVersion): Promise<void> {
		await this.dataSource.query(
			`UPDATE "statusRegistry" SET "metadata" = (COALESCE("metadata"::jsonb, '{}') || $3::jsonb)::json
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = 'TokenStatusList'`,
			[did, name, JSON.stringify({ lastWritten: written })]
		);
	}
}

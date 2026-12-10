import type { DataSource } from 'typeorm';
import { SIGNED_BITSTRING_REGISTRY_TYPE } from './bitstring-revocation-list.js';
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

	async isDelegationList(did: string, name: string): Promise<boolean> {
		const rows: unknown[] = await this.dataSource.query(
			`SELECT 1 FROM "statusRegistry" WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3 LIMIT 1`,
			[did, name, SIGNED_BITSTRING_REGISTRY_TYPE]
		);
		return rows.length > 0;
	}

	async signedLists(customerId: string, did: string): Promise<{ name: string; type: string }[]> {
		return this.dataSource.query(
			`SELECT DISTINCT "registryName" AS "name", "registryType" AS "type" FROM "statusRegistry"
			 WHERE "customerId" = $1 AND "issuerId" = $2 AND "engine" = 'credo' AND NOT "encrypted"
			 AND "registryType" IN ('TokenStatusList', 'BitstringStatusListCredential', $3)
			 ORDER BY "type" DESC, "name"`,
			[customerId, did, SIGNED_BITSTRING_REGISTRY_TYPE]
		);
	}
}

/** Kept in the `metadata` of the list's `statusRegistry` row, as `lastWritten` and `unsettled`. Written under the payer lock. */
export class TypeOrmStatusListVersions implements StatusListVersions {
	constructor(private readonly dataSource: DataSource) {}

	async last(did: string, name: string, type: string): Promise<StatusListVersion | undefined> {
		const rows: { lastWritten: StatusListVersion | null }[] = await this.dataSource.query(
			`SELECT "metadata"->'lastWritten' AS "lastWritten" FROM "statusRegistry"
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3`,
			[did, name, type]
		);
		return rows[0]?.lastWritten ?? undefined;
	}

	record(did: string, name: string, type: string, written: StatusListVersion): Promise<void> {
		return this.merge(did, name, type, { lastWritten: written, unsettled: false });
	}

	sending(did: string, name: string, type: string): Promise<void> {
		return this.merge(did, name, type, { unsettled: true });
	}

	async unsettled(did: string, name: string, type: string): Promise<boolean> {
		const rows: { unsettled: boolean | null }[] = await this.dataSource.query(
			`SELECT "metadata"->'unsettled' AS "unsettled" FROM "statusRegistry"
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3`,
			[did, name, type]
		);
		return rows[0]?.unsettled === true;
	}

	private async merge(did: string, name: string, type: string, change: Record<string, unknown>): Promise<void> {
		await this.dataSource.query(
			`UPDATE "statusRegistry" SET "metadata" = (COALESCE("metadata"::jsonb, '{}') || $4::jsonb)::json
			 WHERE "issuerId" = $1 AND "registryName" = $2 AND "registryType" = $3`,
			[did, name, type, JSON.stringify(change)]
		);
	}
}

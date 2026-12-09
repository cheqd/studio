import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keys agents hold themselves. Additive: two new, empty tables that only the agent endpoints read and write; nothing
 * existing is read differently or rewritten. `agentOwnKey` keeps public keys only, and `agentKeyChallenge` the
 * single-use challenges that prove them. Every row cascades with its customer and agent, so account deletion removes
 * it. Reversible: `down` drops both tables.
 */
export class StudioMigrations1791702800000 implements MigrationInterface {
	name = 'StudioMigrations1791702800000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`SET LOCAL lock_timeout = '3s'`);
		await queryRunner.query(
			`CREATE TABLE "agentOwnKey" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "customerId" uuid NOT NULL, "agentId" uuid NOT NULL, "keyType" character varying(16) NOT NULL, "publicKeyJwk" jsonb NOT NULL, "thumbprint" character varying(64) NOT NULL, "didKey" text, "provedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "replacedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_agentOwnKey_id" PRIMARY KEY ("id"), CONSTRAINT "CHK_agentOwnKey_keyType" CHECK ("keyType" IN ('Ed25519', 'P-256')))`
		);
		await queryRunner.query(`CREATE INDEX "IDX_agentOwnKey_agentId" ON "agentOwnKey" ("agentId")`);
		await queryRunner.query(`CREATE INDEX "IDX_agentOwnKey_customerId" ON "agentOwnKey" ("customerId")`);
		await queryRunner.query(`CREATE UNIQUE INDEX "UQ_agentOwnKey_thumbprint" ON "agentOwnKey" ("thumbprint")`);
		await queryRunner.query(`CREATE UNIQUE INDEX "UQ_agentOwnKey_didKey" ON "agentOwnKey" ("didKey")`);
		await queryRunner.query(
			`CREATE UNIQUE INDEX "UQ_agentOwnKey_agentId_keyType_current" ON "agentOwnKey" ("agentId", "keyType") WHERE "replacedAt" IS NULL`
		);
		await queryRunner.query(
			`ALTER TABLE "agentOwnKey" ADD CONSTRAINT "FK_agentOwnKey_customerId" FOREIGN KEY ("customerId") REFERENCES "customer"("customerId") ON DELETE CASCADE ON UPDATE NO ACTION`
		);
		await queryRunner.query(
			`ALTER TABLE "agentOwnKey" ADD CONSTRAINT "FK_agentOwnKey_agentId" FOREIGN KEY ("agentId") REFERENCES "agent"("agentId") ON DELETE CASCADE ON UPDATE NO ACTION`
		);
		await queryRunner.query(
			`CREATE TABLE "agentKeyChallenge" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "customerId" uuid NOT NULL, "agentId" uuid NOT NULL, "keyType" character varying(16) NOT NULL, "purpose" character varying(16) NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "usedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_agentKeyChallenge_id" PRIMARY KEY ("id"), CONSTRAINT "CHK_agentKeyChallenge_purpose" CHECK ("purpose" IN ('register', 'replace')))`
		);
		await queryRunner.query(`CREATE INDEX "IDX_agentKeyChallenge_agentId" ON "agentKeyChallenge" ("agentId")`);
		await queryRunner.query(
			`ALTER TABLE "agentKeyChallenge" ADD CONSTRAINT "FK_agentKeyChallenge_customerId" FOREIGN KEY ("customerId") REFERENCES "customer"("customerId") ON DELETE CASCADE ON UPDATE NO ACTION`
		);
		await queryRunner.query(
			`ALTER TABLE "agentKeyChallenge" ADD CONSTRAINT "FK_agentKeyChallenge_agentId" FOREIGN KEY ("agentId") REFERENCES "agent"("agentId") ON DELETE CASCADE ON UPDATE NO ACTION`
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`SET LOCAL lock_timeout = '3s'`);
		await queryRunner.query(`DROP TABLE "agentKeyChallenge"`);
		await queryRunner.query(`DROP TABLE "agentOwnKey"`);
	}
}

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { startHarness, type Harness } from './harness/app.js';

/**
 * The latest-version query behind `GET /trust-registry/accreditation/list` (U-102). It once cross-joined the whole
 * resource table with the caller's rows, so one accreditation came back once per resource in the table: on staging
 * that ran the server out of memory, and here it shows as a total that counts other accounts' resources.
 */
const TYPE = 'VerifiableAuthorizationForTrustChain';
let h: Harness;
let service: any;
const ownIds: string[] = [];

async function addResource(owner: Harness['tenantA'], type: string, name = `acc-${randomUUID()}`) {
	const id = randomUUID();
	await h.query(
		`INSERT INTO "resource" ("resourceId","resourceName","resourceType","mediaType","encrypted","createdAt","identifierDid","kid","customerId") VALUES ($1,$2,$3,'application/json',false,now(),$4,$5,$6)`,
		[id, name, type, owner.did, owner.kid, owner.customerId]
	);
	return id;
}

beforeAll(async () => {
	h = await startHarness();
	const { ResourceService } = await import('../../src/services/api/resource.js');
	service = ResourceService.instance;
	// A has three accreditations; B has many resources of every kind
	for (let i = 0; i < 3; i++) ownIds.push(await addResource(h.tenantA, TYPE));
	for (let i = 0; i < 40; i++) await addResource(h.tenantB, i % 2 ? TYPE : 'StatusList2021Revocation');
}, 120_000);
afterAll(async () => h && h.close());

describe('latest accreditation versions', () => {
	it("counts and returns only the caller's resources of that type, whatever else the table holds", async () => {
		const { resources, total } = await service.findLatestVersionsByType(TYPE, { customerId: h.tenantA.customerId });
		expect(total).toBe(3);
		expect(resources).toHaveLength(3);
		expect(resources.map((r: any) => r.resourceId).sort()).toEqual([...ownIds].sort());
	});

	it('pages in the query, keeping the total of every page', async () => {
		const first = await service.findLatestVersionsByType(
			TYPE,
			{ customerId: h.tenantA.customerId },
			undefined,
			undefined,
			1,
			2
		);
		const second = await service.findLatestVersionsByType(
			TYPE,
			{ customerId: h.tenantA.customerId },
			undefined,
			undefined,
			2,
			2
		);
		const beyond = await service.findLatestVersionsByType(
			TYPE,
			{ customerId: h.tenantA.customerId },
			undefined,
			undefined,
			5,
			2
		);
		expect([first.resources.length, second.resources.length, beyond.resources.length]).toEqual([2, 1, 0]);
		expect([first.total, second.total, beyond.total]).toEqual([3, 3, 3]);
		const ids = [...first.resources, ...second.resources].map((r: any) => r.resourceId);
		expect(new Set(ids).size).toBe(3);
	});

	it('the list route answers with this account only', async () => {
		h.stubVeramo('resolve', async () => new Response('{}', { status: 404 }));
		const r = await h.request('GET', '/trust-registry/accreditation/list', {
			as: h.tenantA,
			query: { accreditationType: 'authorize' },
		});
		expect(r.status).toBe(200);
		expect(r.body.total).toBe(3);
	});
});

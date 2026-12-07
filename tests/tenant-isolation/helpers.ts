import { expect } from '@jest/globals';
import type { ApiResponse, Harness, RequestOptions, Tenant, VeramoCall } from './harness/app.js';
import { veramoCalls } from './harness/app.js';

export type KnownBug = {
	/** Stable id, quoted in the report and the inventory. */
	id: string;
	/** Action-log reference where there is one. */
	action?: string;
	summary: string;
};

/**
 * Every known defect, by id. A test tied to one runs as `it.failing`: it passes while the bug exists and fails once fixed.
 * Empty: there are none. CI enforces every case, so adding an entry here does not let a failing case through.
 */
export const KNOWN_BUGS: Record<string, KnownBug> = {};

export type BugId = string;

/** `it` for a normal case, `it.failing` for a case whose assertions fail today because of a known bug. */
export function itFor(test: any, bug?: BugId) {
	if (!bug || ENFORCE_KNOWN_BUGS) return test;
	return test.failing;
}

/**
 * Set ISOLATION_ENFORCE_KNOWN_BUGS=1 to run the known-bug cases as ordinary tests. On a branch that fixes a bug they
 * must then pass; elsewhere they fail, which is how you see each bug's actual failure message. CI always sets it.
 */
export const ENFORCE_KNOWN_BUGS = process.env.ISOLATION_ENFORCE_KNOWN_BUGS === '1';

export function bugLabel(bug?: BugId) {
	return bug ? ` [KNOWN BUG ${bug}${KNOWN_BUGS[bug].action ? ` / ${KNOWN_BUGS[bug].action}` : ''}]` : '';
}

export function mentions(value: unknown, tenant: Tenant): string[] {
	const haystack = typeof value === 'string' ? value : JSON.stringify(value);
	return tenant.markers.filter((marker) => haystack.includes(marker));
}

/**
 * The response must not contain any of the victim's identifiers, except ones the attacker itself put in the request
 * (an error that echoes the id you asked about reveals nothing).
 */
export function expectNoLeak(response: ApiResponse, victim: Tenant, sent: unknown = '') {
	const echoed = decodeURIComponent(JSON.stringify(sent));
	const leaked = mentions(response.text, victim).filter((marker) => !echoed.includes(marker));
	expect({ leaked }).toEqual({ leaked: [] });
}

export function expectNotSuccessful(response: ApiResponse) {
	expect({ status: response.status, ok: response.status >= 200 && response.status < 300 }).toEqual({
		status: response.status,
		ok: false,
	});
}

export function callsTo(methods: string[]): VeramoCall[] {
	return veramoCalls.filter((c) => methods.includes(c.method));
}

export async function send(h: Harness, spec: { method: string; path: string } & RequestOptions): Promise<ApiResponse> {
	const { method, path, ...options } = spec;
	return h.request(method, path, options);
}

export function sameRows(before: Record<string, unknown>, after: Record<string, unknown>) {
	expect(after).toEqual(before);
}

/** The caller's own identifiers swapped for the target's, so a "not found" reply can be compared with a "not yours" one. */
export function normaliseEchoes(text: string, from: Tenant, to: Tenant): string {
	const pairs = (Object.keys(from) as (keyof Tenant)[])
		.filter((key) => typeof from[key] === 'string' && from[key] !== '')
		.map((key) => [from[key] as string, to[key] as string] as const)
		.sort((a, b) => b[0].length - a[0].length);
	let result = text;
	for (const [ghost, real] of pairs) {
		result = result.split(ghost).join(real).split(encodeURIComponent(ghost)).join(encodeURIComponent(real));
	}
	return result;
}

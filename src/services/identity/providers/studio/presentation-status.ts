import { decodeJwt } from '../../engine/credo/jwt-vc.js';

/**
 * The status of the credentials in a presentation, on the Veramo engine. The plugin's own presentation checks read one
 * list type each and, for StatusList2021, one credential, so Studio reads every status entry and combines the answers.
 */

export interface StatusEntry extends Record<string, unknown> {
	id: string;
	type: 'StatusList2021Entry' | 'BitstringStatusListEntry';
	statusPurpose: string;
	statusListIndex: string;
}

export interface EntryStatus {
	type: StatusEntry['type'];
	purpose: string;
	/** The value in the list: 0 when nothing is set. */
	status: number;
	valid: boolean;
	message?: string;
}

const PURPOSES: Record<string, string[]> = {
	StatusList2021Entry: ['revocation', 'suspension'],
	BitstringStatusListEntry: ['revocation', 'suspension', 'message', 'refresh'],
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** An entry that can be looked up, or an error: what cannot be read is not taken for valid. */
function readable(entry: unknown): StatusEntry {
	if (!isObject(entry)) throw new Error('the status entry is not an object');
	const { type, statusPurpose: purpose, statusListIndex: index, statusSize: size } = entry;
	if (!Object.hasOwn(PURPOSES, String(type))) throw new Error(`unsupported status type: ${String(type)}`);
	if (!PURPOSES[String(type)].includes(String(purpose))) {
		throw new Error(`unsupported status purpose: ${String(purpose)}`);
	}
	if (!/^\d+$/.test(String(index))) throw new Error('the status list index is not a number');
	if (size !== undefined && !(Number.isInteger(size) && Number(size) > 0)) throw new Error('invalid status size');
	const list = entry.statusListCredential ?? entry.id;
	if (typeof list !== 'string') throw new Error('the status entry names no list');
	const url = list.split('#')[0];
	// The plugin finds a StatusList2021 list by `id` and a Bitstring list by `statusListCredential`
	const found = { id: `${url}#${index}`, statusListCredential: url, statusListIndex: `${index}` };
	return { ...(entry as StatusEntry), ...found };
}

/** Every status entry of a credential as it was signed, with its issuer. */
export function statusEntriesOf(credential: string | object): { issuer: string; entries: StatusEntry[] } {
	const payload = typeof credential === 'string' ? (decodeJwt(credential)?.payload ?? {}) : credential;
	const { iss, vc, issuer, credentialStatus } = payload as Record<string, unknown>;
	const signer = iss ?? (isObject(issuer) ? issuer.id : issuer);
	const entries = [credentialStatus, isObject(vc) ? vc.credentialStatus : undefined]
		.flat()
		.filter((entry) => entry !== undefined && entry !== null)
		.map(readable);
	return { issuer: String(signer), entries };
}

const isRevoked = ({ purpose, status, valid }: EntryStatus) =>
	purpose === 'message' ? status === 1 : purpose === 'revocation' && !valid;
const isSuspended = ({ purpose, status, valid }: EntryStatus) =>
	purpose === 'message' ? status === 2 : purpose === 'suspension' && !valid;

/**
 * One answer for all entries, in the fields the engine gives for one. `revoked` and `suspended` are true when any entry
 * is. With a Bitstring entry among them, `valid` is true only when no entry of either type is set, and `status`,
 * `purpose` and `message` are those of the most serious entry: revoked, then suspended, then any other that is set.
 */
export function combineStatuses(statuses: EntryStatus[]): Record<string, unknown> {
	const bitstring = statuses.find(({ type }) => type === 'BitstringStatusListEntry');
	const has = (purpose: string) => bitstring || statuses.some((status) => status.purpose === purpose);
	const answer: Record<string, unknown> = {
		...(has('revocation') ? { revoked: statuses.some(isRevoked) } : {}),
		...(has('suspension') ? { suspended: statuses.some(isSuspended) } : {}),
	};
	if (!bitstring) return answer;
	const reported =
		statuses.find(isRevoked) ?? statuses.find(isSuspended) ?? statuses.find(({ valid }) => !valid) ?? bitstring;
	const { status, purpose, message } = reported;
	return {
		...answer,
		valid: statuses.every(({ valid }) => valid),
		status,
		purpose,
		...(message === undefined ? {} : { message }),
	};
}

/**
 * Engine-neutral errors raised by the router itself (engine spec 3.3). Engines map their own failures into the
 * same model; these are the ones that never reach an engine.
 */

/** The operation was withdrawn and is refused whatever the engine. Maps to HTTP 410. */
export class EngineGoneError extends Error {
	readonly code = 'Gone';
	readonly status = 410;

	constructor(message: string) {
		super(message);
		this.name = 'Gone';
	}
}

/**
 * The engine recorded for an artefact, or the engine a flag selects, could not be read. Guessing would send a
 * request that may belong to the Credo engine to Veramo, so the request is refused instead: a retryable 503.
 * The message is safe to show to a caller; the cause stays in the log.
 */
export class EngineRoutingUnavailableError extends Error {
	readonly code = 'EngineRoutingUnavailable';
	readonly status = 503;
	readonly retryAfterSeconds = 5;

	constructor(
		message = 'The identity engine for this request could not be determined. Retry shortly.',
		readonly cause?: unknown
	) {
		super(message);
		this.name = 'EngineRoutingUnavailable';
	}
}

/**
 * A DID document was updated on the ledger, but some of the DID's status lists could not then be signed with its current
 * keys. Not a failed update, and not "nothing was written": the same request sent again signs the lists that are left.
 * So an idempotent request does not keep this answer (`resumable`).
 */
export class StatusListsNotSignedError extends Error {
	readonly code = 'status_lists_not_signed';
	readonly status = 502;
	readonly resumable = true;

	/** The lists left; undefined when they could not be looked up. */
	readonly lists?: string[];
	readonly reason?: string;
	/** The ledger transaction of the DID update, when this request made it. */
	readonly txHash?: string;
	/** See `EngineDidUpdateRemainder`. Set when the engine was finishing an earlier update. */
	readonly recoveredKeys: string[];

	/** `reason` is shown to the caller: only for something they can put right. */
	constructor(
		readonly did: string,
		detail: { lists?: string[]; reason?: string; txHash?: string; recoveredKeys?: string[] } = {}
	) {
		const { lists, reason, txHash } = detail;
		super(
			`The DID document of ${did} is updated on the ledger, but ` +
				(lists
					? `these status lists are not yet signed with its current keys: ${lists.join(', ')}. `
					: 'its status lists may not yet be signed with its current keys. ') +
				`Credentials on them may not verify until they are. ${reason ? `${reason} ` : ''}` +
				'Send the same request again to finish.'
		);
		this.lists = lists;
		this.reason = reason;
		this.txHash = txHash;
		this.recoveredKeys = detail.recoveredKeys ?? [];
		this.name = 'StatusListsNotSigned';
	}
}

/**
 * The DID document changed on the ledger between the request and its turn to write, so writing it would undo that change.
 * Raised before anything is written (`nothingWritten`).
 */
export class DidChangedError extends Error {
	readonly code = 'did_changed';
	readonly status = 409;
	readonly nothingWritten = true;

	constructor(did: string) {
		super(
			`The DID document of ${did} was changed while this request was waiting. Nothing was written. ` +
				'Read the current document and apply your change to it.'
		);
		this.name = 'DidChanged';
	}
}

/** A DID could not be created or updated. The write can still have reached the ledger unless `nothingWritten` is true. */
export class DidWriteFailedError extends Error {
	readonly nothingWritten: boolean;

	constructor(what: string, result: { state: string; reason?: string; nothingWritten?: boolean }) {
		super(`${what}: ${result.reason ?? result.state}`);
		this.name = 'DidWriteFailed';
		this.nothingWritten = result.nothingWritten === true;
	}
}

/** True for a Postgres "undefined table" or "undefined column": the engine bookkeeping has not been migrated yet. */
export function isMissingSchemaError(error: unknown): boolean {
	const code = (error as { code?: unknown; driverError?: { code?: unknown } } | null)?.code;
	const driverCode = (error as { driverError?: { code?: unknown } } | null)?.driverError?.code;
	return [code, driverCode].some((value) => value === '42703' || value === '42P01');
}

/** Logs a fail-closed routing decision. No identifiers or request data. */
export function logRoutingFailure(what: 'artifact' | 'flag', error: unknown): void {
	try {
		console.warn(
			JSON.stringify({
				event: 'engine-routing-failed',
				lookup: what,
				error: error instanceof Error ? error.message : String(error),
			})
		);
	} catch {
		/* logging must not change the outcome */
	}
}

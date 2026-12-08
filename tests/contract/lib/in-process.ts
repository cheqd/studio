/**
 * What CI replays: the recorded steps that a Studio running in the test process can answer, with its own database and the
 * real Credo engine but no ledger, resolver or price feed (`__tests__/studio-replay.test.ts`). Every recorded step is
 * either replayed or listed in `NEEDS_LEDGER`, and the coverage table shows which.
 */

/** Recorded steps that CI does not replay, and why. Replay these against a deployment (README, "Replaying"). */
export const NEEDS_LEDGER: Record<string, string> = {
	'did-search-known': 'resolves a testnet DID',
	'did-search-missing': 'resolves a testnet DID',
	'resource-search-by-id': 'reads a testnet resource',
	'resource-search-missing-did': 'reads a testnet resource',
	'credential-status-search-found': 'reads a testnet status list',
	'credential-status-check': 'reads a testnet status list',
	'account-balances': 'reads ledger balances and a price feed',
	'faucet-own-account': 'sends testnet CHEQ',
	'resource-create': 'reads the new resource back from the ledger',
	'status-list-create-unencrypted': 'reads the new list back from the ledger',
	'status-list-update-unencrypted': 'reads the list from the ledger',
	'presentation-create': 'resolves the credential issuer on the ledger',
	'did-deactivate': 'returns the document as the ledger stored it',
};

/**
 * Ways Credo, which now makes every new key, DID and credential, answers differently from the recorded Veramo baseline.
 * Each is the path and kind of one difference, as the diff prints it. The replay fails on any other difference, and also
 * when one of these goes away, so that it is removed here.
 */
export const KNOWN_DIFFERENCES: Record<string, string[]> = {
	// `provider` is the DID's method and network, as on create, not "cheqd"
	'did-update': ['changed $body.provider'],
	// `type` keeps the caller's types first and "VerifiableCredential" last
	'credential-issue-jwt': [
		'changed $body.proof.jwt.$jwt.payload.vc.type[0]',
		'changed $body.proof.jwt.$jwt.payload.vc.type[1]',
		'changed $body.type[0]',
		'changed $body.type[1]',
	],
	// No `signer`. The rest is the credential issued by the step above, sent back as the request.
	'credential-verify-jwt': [
		'missing $body.signer',
		'extra [scenario-drift] $request.body.credential.$jwt.header.kid',
		'changed [scenario-drift] $request.body.credential.$jwt.payload.vc.type[0]',
		'changed [scenario-drift] $request.body.credential.$jwt.payload.vc.type[1]',
	],
};

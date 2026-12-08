/**
 * JSON-LD context documents for credential status entries, for the JSON-LD issuer and verifier of both engines.
 *
 * Veramo only reads contexts from its own bundled map (remote fetching is off), and that map has no status-list
 * context. The cheqd plugin adds one to every JSON-LD credential it issues with a status list, so issuing a JSON-LD
 * credential with a StatusList2021 or Bitstring status on an identifier Veramo holds failed with a 500 (U-50).
 *
 * The plugin names the StatusList2021 context `https://w3id.org/vc-status-list-2021/v1`, an address that does not
 * resolve (404); the published document is at `https://w3id.org/vc/status-list/2021/v1`. Both map to the same
 * document here, so Studio can sign and verify these credentials. A verifier outside Studio needs the same mapping
 * for credentials issued this way; the Credo engine issues with the published address and reads both.
 *
 * Copied from the W3C documents (fetched 30 November 2026); they are fixed, versioned contexts.
 */

import type { ContextDoc } from '@veramo/credential-ld';

export const STATUS_LIST_2021_CONTEXT_URL = 'https://w3id.org/vc/status-list/2021/v1';
export const STATUS_LIST_2021_PLUGIN_CONTEXT_URL = 'https://w3id.org/vc-status-list-2021/v1';
export const BITSTRING_STATUS_CONTEXT_URL = 'https://www.w3.org/ns/credentials/status/v1';

const statusList2021Context: ContextDoc = {
	'@context': {
		'@protected': true,
		StatusList2021Credential: {
			'@id': 'https://w3id.org/vc/status-list#StatusList2021Credential',
			'@context': {
				'@protected': true,
				id: '@id',
				type: '@type',
				description: 'http://schema.org/description',
				name: 'http://schema.org/name',
			},
		},
		StatusList2021: {
			'@id': 'https://w3id.org/vc/status-list#StatusList2021',
			'@context': {
				'@protected': true,
				id: '@id',
				type: '@type',
				statusPurpose: 'https://w3id.org/vc/status-list#statusPurpose',
				encodedList: 'https://w3id.org/vc/status-list#encodedList',
			},
		},
		StatusList2021Entry: {
			'@id': 'https://w3id.org/vc/status-list#StatusList2021Entry',
			'@context': {
				'@protected': true,
				id: '@id',
				type: '@type',
				statusPurpose: 'https://w3id.org/vc/status-list#statusPurpose',
				statusListIndex: 'https://w3id.org/vc/status-list#statusListIndex',
				statusListCredential: {
					'@id': 'https://w3id.org/vc/status-list#statusListCredential',
					'@type': '@id',
				},
			},
		},
	},
};

const bitstringStatusContext: ContextDoc = {
	'@context': {
		'@protected': true,
		id: '@id',
		type: '@type',
		BitstringStatusListCredential: 'https://www.w3.org/ns/credentials/status#BitstringStatusListCredential',
		BitstringStatusList: {
			'@id': 'https://www.w3.org/ns/credentials/status#BitstringStatusList',
			'@context': {
				'@protected': true,
				id: '@id',
				type: '@type',
				encodedList: {
					'@id': 'https://www.w3.org/ns/credentials/status#encodedList',
					'@type': 'https://w3id.org/security#multibase',
				},
				statusPurpose: 'https://www.w3.org/ns/credentials/status#statusPurpose',
				ttl: 'https://www.w3.org/ns/credentials/status#ttl',
			},
		},
		BitstringStatusListEntry: {
			'@id': 'https://www.w3.org/ns/credentials/status#BitstringStatusListEntry',
			'@context': {
				'@protected': true,
				id: '@id',
				type: '@type',
				statusListCredential: {
					'@id': 'https://www.w3.org/ns/credentials/status#statusListCredential',
					'@type': '@id',
				},
				statusListIndex: 'https://www.w3.org/ns/credentials/status#statusListIndex',
				statusPurpose: 'https://www.w3.org/ns/credentials/status#statusPurpose',
				statusMessage: {
					'@id': 'https://www.w3.org/ns/credentials/status#statusMessage',
					'@context': {
						'@protected': true,
						id: '@id',
						type: '@type',
						message: 'https://www.w3.org/ns/credentials/status#message',
						status: 'https://www.w3.org/ns/credentials/status#status',
					},
				},
				statusReference: {
					'@id': 'https://www.w3.org/ns/credentials/status#statusReference',
					'@type': '@id',
				},
				statusSize: {
					'@id': 'https://www.w3.org/ns/credentials/status#statusSize',
					'@type': 'https://www.w3.org/2001/XMLSchema#integer',
				},
			},
		},
	},
};

export const LdStatusContexts = new Map<string, ContextDoc>([
	[STATUS_LIST_2021_CONTEXT_URL, statusList2021Context],
	[STATUS_LIST_2021_PLUGIN_CONTEXT_URL, statusList2021Context],
	[BITSTRING_STATUS_CONTEXT_URL, bitstringStatusContext],
]);

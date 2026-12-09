import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, jest } from '@jest/globals';
import {
	savedSchemaOrg,
	type SchemaOrgCopy,
	veramoSchemaOrg,
	verifyWithCopies,
	type VerifyWithCopies,
} from '../../../src/helpers/schema-org/copies.js';

const FOLDER = new URL('../../../src/helpers/schema-org/', import.meta.url);

describe('the saved copy of schema.org', () => {
	it('is the file that was fetched, and the README gives its hash', () => {
		const file = new Uint8Array(readFileSync(new URL('context-2026-12-08.json', FOLDER)));
		const hash = createHash('sha256').update(file).digest('hex');
		expect(hash).toBe('65d0c5d17def9b171b7697bb0929eed17aa32f19af539e15302b6c20479b8930');
		expect(readFileSync(new URL('README.md', FOLDER), 'utf8')).toContain(hash);
	});
});

type Definition = string | { '@id': string; '@type'?: string };
type Definitions = Record<string, Definition>;

describe('the two fixed copies', () => {
	const saved = (savedSchemaOrg as { '@context': Definitions })['@context'];
	const veramo = (veramoSchemaOrg as { '@context': Definitions })['@context'];
	const identifier = (context: Definitions, term: string): string => {
		const definition = context[term];
		// `@vocab` gives a term that is not listed an identifier of schema.org
		if (definition === undefined) return `${context['@vocab']}${term}`;
		const id = typeof definition === 'string' ? definition : definition['@id'];
		const [prefix, ...rest] = id.split(':');
		return typeof context[prefix] === 'string' ? `${context[prefix]}${rest.join(':')}` : id;
	};
	const isPrefix = (context: Definitions, term: string) => typeof context[term] === 'string';

	it('give every term the same identifier, so a claim cannot change its name', () => {
		const terms = new Set([...Object.keys(saved), ...Object.keys(veramo)]);
		for (const term of terms) {
			// A prefix only shortens addresses, and the two copies never give one prefix two addresses
			if (isPrefix(saved, term) !== isPrefix(veramo, term)) {
				expect(saved[term] === undefined || veramo[term] === undefined).toBe(true);
				continue;
			}
			expect([term, identifier(saved, term)]).toEqual([term, identifier(veramo, term)]);
		}
	});

	it('say nothing of a term but its identifier and type, and the saved one gives no types', () => {
		for (const [context, types] of [
			[saved, [undefined]],
			[veramo, [undefined, 'Date', '@id']],
		] as const) {
			for (const definition of Object.values(context)) {
				if (typeof definition === 'string') continue;
				expect(Object.keys(definition).filter((key) => !['@id', '@type'].includes(key))).toEqual([]);
				expect(types).toContain(definition['@type']);
			}
		}
	});
});

describe('verifyWithCopies', () => {
	interface Result {
		valid: boolean;
		error?: unknown;
		copy?: SchemaOrgCopy;
	}
	const published = { '@context': { name: 'https://schema.org/name' } };
	const signature = new Error('Invalid signature.');
	const refusal = (error: unknown): Result => ({ valid: false, error });
	const copyOf = (document: unknown): SchemaOrgCopy =>
		document === savedSchemaOrg ? 'saved' : document === veramoSchemaOrg ? 'veramo' : 'published';

	/** Runs it with an answer for each copy, and gives the copies tried. */
	async function run(answer: (copy: SchemaOrgCopy) => Result, options: Partial<VerifyWithCopies<Result>> = {}) {
		const tried: SchemaOrgCopy[] = [];
		const result = await verifyWithCopies<Result>({
			document: {},
			load: async (url) => ({ documentUrl: url, document: {} }),
			loadPublished: async () => published,
			ownCopy: 'published',
			refuse: (message) => refusal(new Error(message)),
			verify: async (load) => {
				const copy = copyOf((await load('https://schema.org')).document);
				// The same copy for every read of an attempt, with and without the slash
				expect(copyOf((await load('https://schema.org/')).document)).toBe(copy);
				tried.push(copy);
				return { ...answer(copy), copy };
			},
			isValid: ({ valid }) => valid,
			answerOf: ({ error }) => ({ error }),
			withoutPublished: (refused) => ({ ...refused, error: 'not read' }),
			isCovered: async () => true,
			...options,
		});
		return { result, tried };
	}

	it('tries the saved copy, then that of Veramo, then the published one', async () => {
		for (const [index, fits] of (['saved', 'veramo', 'published'] as const).entries()) {
			const { result, tried } = await run((copy) => (copy === fits ? { valid: true } : refusal(signature)));
			expect(result).toEqual({ valid: true, copy: fits });
			expect(tried).toEqual(['saved', 'veramo', 'published'].slice(0, index + 1));
		}
	});

	it('gives the first refusal when none fits, and does not try a published copy that is the saved one', async () => {
		expect((await run(() => refusal(signature))).result).toMatchObject({ valid: false, copy: 'saved' });
		const same = await run(() => refusal(signature), {
			loadPublished: async () => structuredClone(savedSchemaOrg),
		});
		expect(same.tried).toEqual(['saved', 'veramo']);
	});

	it.each([
		['expired', new Error('Credential has expired.')],
		['a signature and an expired credential', { errors: [signature, new Error('Credential has expired.')] }],
		['no reason', undefined],
	])('stops at a refusal that no copy changes: %s', async (_label, error) => {
		expect((await run(() => refusal(error))).tried).toEqual(['saved']);
	});

	it('goes on after an undefined term', async () => {
		const undefinedTerm = Object.assign(new Error('Safe mode'), { name: 'jsonld.ValidationError' });
		const { tried } = await run(() => refusal({ errors: [undefinedTerm] }));
		expect(tried).toEqual(['saved', 'veramo', 'published']);
	});

	it('refuses a copy new to the engine when it leaves out a claim', async () => {
		const isCovered = jest.fn(async () => false);
		const { result } = await run((copy) => (copy === 'veramo' ? { valid: true } : refusal(signature)), {
			isCovered,
		});
		expect(result.valid).toBe(false);
		expect(isCovered).toHaveBeenCalledTimes(1);
	});

	it.each(['document', 'context'])('leaves a %s with @import to the loader of the engine', async (where) => {
		const importing = { '@context': { '@import': 'https://schema.org' } };
		const load = jest.fn(async (url: string) => ({
			documentUrl: url,
			document: where === 'context' && url.includes('example') ? importing : published,
		}));
		const result = await verifyWithCopies<Result>({
			document: where === 'document' ? importing : {},
			load,
			loadPublished: async () => published,
			ownCopy: 'published',
			refuse: (message) => refusal(new Error(message)),
			verify: async (loader) => {
				try {
					await loader('https://example.com/context');
					return { valid: true, copy: copyOf((await loader('https://schema.org')).document) };
				} catch (error) {
					return refusal(error);
				}
			},
			isValid: ({ valid }) => valid,
			answerOf: ({ error }) => ({ error }),
			withoutPublished: (refused) => refused,
			isCovered: async () => true,
		});
		expect(result).toEqual({ valid: true, copy: 'published' });
		// Each address once, from the engine's loader
		expect(load.mock.calls.map(([url]) => url).sort()).toEqual([
			'https://example.com/context',
			'https://schema.org',
		]);
	});
});

import { describe, expect, it } from '@jest/globals';
import { spawnSync } from 'node:child_process';

/**
 * Starts the real entry point in its own process, because the order in which Node evaluates modules is what is tested.
 * `app.ts`, which connects to the database when it loads, is replaced by a module that says it was loaded.
 */
const APP_STUB = `console.log('APP LOADED'); export default {}; export const dbReady = Promise.resolve();`;
const LOADER = `export const load = (url, context, next) =>
	/\\/src\\/app\\.(ts|js)(\\?|$)/.test(url)
		? { format: 'module', shortCircuit: true, source: ${JSON.stringify(APP_STUB)} }
		: next(url, context);`;
const asModule = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const REGISTER = `import { register } from 'node:module'; register(${JSON.stringify(asModule(LOADER))});`;

describe('startup order', () => {
	it('refuses an insecure production configuration before app.js is loaded', () => {
		const result = spawnSync(
			process.execPath,
			['--import', 'tsx', '--import', asModule(REGISTER), 'src/index.ts'],
			{
				encoding: 'utf8',
				timeout: 50_000,
				env: {
					PATH: process.env.PATH,
					NODE_ENV: 'production',
					ENABLE_AUTHENTICATION: 'false',
					ENABLE_EXTERNAL_DB: 'false',
				} as unknown as NodeJS.ProcessEnv,
			}
		);
		expect(result.stderr).toContain('Refusing to start');
		expect(result.status).toBe(1);
		expect(result.stdout).not.toContain('APP LOADED');
	}, 60_000);
});

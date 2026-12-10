/**
 * Jest config for the tenant isolation suite (gate T2, risk R-012).
 * Kept apart from the unit config so `npm run test:unit` stays hermetic and database-free.
 * Run with: npm run test:isolation  (see tests/tenant-isolation/README.md)
 */
const base = require('../../jest.config.cjs');

module.exports = {
	...base,
	rootDir: '../..',
	testRegex: '/tests/tenant-isolation/.*\\.test\\.ts$',
	setupFiles: ['<rootDir>/tests/tenant-isolation/harness/setup-env.ts'],
	testTimeout: 60 * 1000,
	// Each worker has databases of its own (harness/setup-env.ts)
	maxWorkers: 2,
	// A new process for every file: Askar's native bindings can be registered only once per process. Do not use -i.
	workerIdleMemoryLimit: '1MB',
};

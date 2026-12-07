/** Contract suite runner. Kept separate from the unit config, whose testRegex only matches tests/unit. */
const base = require('../../jest.config.cjs');

module.exports = {
	...base,
	rootDir: '../..',
	testRegex: '/tests/contract/.*\\.test\\.ts$',
	// The in-process replay runs on the isolation suite's harness
	setupFiles: ['<rootDir>/tests/tenant-isolation/harness/setup-env.ts'],
	testTimeout: 30 * 60 * 1000,
};

/** Run with: node --test scripts/ci/audit-gate.test.mjs */
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, findings } from './audit-gate.mjs';

const ID = 'GHSA-aaaa-bbbb-cccc';
const report = (severity = 'high', nodes = ['node_modules/a/node_modules/lib']) => ({
	auditReportVersion: 2,
	vulnerabilities: {
		lib: { via: [{ name: 'lib', severity, title: 'Bad', url: `https://github.com/advisories/${ID}` }], nodes },
		a: { via: ['lib'], nodes: ['node_modules/a'] },
	},
	metadata: { vulnerabilities: { high: severity === 'high' ? 2 : 0, critical: severity === 'critical' ? 2 : 0 } },
});
const entry = {
	package: 'lib',
	advisories: [ID],
	paths: ['node_modules/a/node_modules/lib'],
	reason: 'Not reachable',
	reviewBy: '2027-01-31',
};
const check = (audit, allowlist, today = '2027-01-31') => evaluate(findings(audit), allowlist, today);

test('fails on a high or critical advisory that is not allowlisted', () => {
	for (const severity of ['high', 'critical']) assert.equal(check(report(severity), []).problems.length, 1);
});

test('ignores lower severities', () => {
	assert.deepEqual(check(report('moderate'), []), { problems: [], stale: [] });
});

test('accepts an allowlisted advisory up to and including its review date', () => {
	assert.deepEqual(check(report(), [entry]), { problems: [], stale: [] });
	assert.match(check(report(), [entry], '2027-02-01').problems[0], /review was due/);
});

test('does not accept another advisory, or a copy of the package somewhere else', () => {
	assert.equal(check(report(), [{ ...entry, advisories: ['GHSA-dddd-eeee-ffff'] }]).problems.length, 1);
	const elsewhere = report('high', [...entry.paths, 'node_modules/lib']);
	assert.match(check(elsewhere, [entry]).problems[0], /not for:\n {4}node_modules\/lib$/);
});

test('refuses an entry with a part missing', () => {
	for (const key of Object.keys(entry)) {
		const problems = check(report(), [{ ...entry, [key]: undefined }]).problems;
		assert.match(problems[0], /incomplete/, key);
		assert.equal(problems.length, 2, key);
	}
});

test('reports an allowlisted advisory that is gone', () => {
	assert.deepEqual(check(report('low'), [entry]), { problems: [], stale: [`${ID} lib`] });
});

test('never takes a failed audit for a clean one', () => {
	assert.throws(() => findings({ message: 'request failed', error: { summary: '', detail: '' } }), /no report/);
	assert.throws(() => findings({ ...report(), vulnerabilities: {} }), /lists none/);
});

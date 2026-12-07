/**
 * Dependency audit gate: runs `npm audit --omit=dev --audit-level=high` on the lock file and fails on any high or
 * critical advisory that audit-allowlist.json does not accept. Needs no npm install.
 *
 * An allowlist entry names a package, the advisories accepted for it, the install paths it covers, why those advisories do
 * not apply, and the date by which the reason must be looked at again. It stops counting after that date, and it never
 * covers another advisory, or a copy of the package installed anywhere else.
 *
 * Run with: node scripts/ci/audit-gate.mjs
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);

/** One finding per advisory and package. `paths` are all flagged copies of the package in the lock file. */
export function findings(report) {
	if (report?.auditReportVersion !== 2 || !report.vulnerabilities || !report.metadata?.vulnerabilities) {
		throw new Error(`npm audit gave no report: ${JSON.stringify(report?.error ?? report?.message ?? report)}`);
	}
	const found = new Map();
	for (const { via, nodes } of Object.values(report.vulnerabilities)) {
		for (const advisory of via) {
			// A string names another vulnerable package, which has its own entry
			if (typeof advisory === 'string' || !BLOCKING.has(advisory.severity)) continue;
			const id = advisory.url.split('/').pop();
			const key = `${id} ${advisory.name}`;
			const finding = found.get(key) ?? {
				id,
				package: advisory.name,
				severity: advisory.severity,
				title: advisory.title,
				paths: [],
			};
			finding.paths = [...new Set([...finding.paths, ...nodes])].sort();
			found.set(key, finding);
		}
	}
	const { high, critical } = report.metadata.vulnerabilities;
	if (high + critical > 0 && found.size === 0) throw new Error('npm audit counts high advisories but lists none');
	return [...found.values()];
}

const isComplete = (entry) =>
	Boolean(entry.package && entry.reason?.trim()) &&
	/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewBy ?? '') &&
	entry.paths?.length > 0 &&
	entry.advisories?.length > 0 &&
	entry.advisories.every((id) => /^GHSA(-[0-9a-z]{4}){3}$/.test(id));

/** `today` is YYYY-MM-DD. `problems` fail the gate; `stale` lists accepted advisories that npm no longer reports. */
export function evaluate(found, allowlist, today) {
	const problems = allowlist
		.filter((entry) => !isComplete(entry))
		.map((entry) => `allowlist entry is incomplete: ${JSON.stringify(entry)}`);
	const accepted = allowlist.filter(isComplete);

	for (const finding of found) {
		const label = `${finding.severity} ${finding.id} ${finding.package}: ${finding.title}`;
		const entry = accepted.find((e) => e.package === finding.package && e.advisories.includes(finding.id));
		if (!entry) {
			problems.push([label, ...finding.paths].join('\n    '));
			continue;
		}
		if (entry.reviewBy < today)
			problems.push(`${label}\n    allowlisted, but its review was due by ${entry.reviewBy}`);
		const outside = finding.paths.filter((path) => !entry.paths.includes(path));
		if (outside.length > 0) problems.push([label, 'allowlisted, but not for:', ...outside].join('\n    '));
	}

	const stale = accepted.flatMap((entry) =>
		entry.advisories
			.filter((id) => !found.some((finding) => finding.package === entry.package && finding.id === id))
			.map((id) => `${id} ${entry.package}`)
	);
	return { problems, stale };
}

function audit() {
	const args = ['audit', '--omit=dev', '--audit-level=high', '--package-lock-only', '--json'];
	let failure;
	// The registry's audit endpoint fails now and then. No report is a failure, never a pass.
	for (let attempt = 1; attempt <= 3; attempt++) {
		const { stdout, stderr, error } = spawnSync('npm', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
		try {
			if (error) throw error;
			return findings(JSON.parse(stdout));
		} catch (cause) {
			failure = new Error(`npm audit failed: ${cause.message}\n${stderr ?? ''}`);
		}
	}
	throw failure;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const path = fileURLToPath(new URL('./audit-allowlist.json', import.meta.url));
	const found = audit();
	const { problems, stale } = evaluate(
		found,
		JSON.parse(readFileSync(path, 'utf8')),
		new Date().toISOString().slice(0, 10)
	);
	for (const entry of stale)
		console.warn(`No longer reported, remove from the allowlist: ${entry.advisory} ${entry.package}`);
	if (problems.length > 0) {
		console.error(`Dependency audit failed. Upgrade or override the package, or add a reasoned allowlist entry:\n`);
		console.error(problems.map((problem) => `  ${problem}`).join('\n'));
		process.exit(1);
	}
	console.log(`Dependency audit passed: ${found.length} high or critical advisories, all allowlisted`);
}

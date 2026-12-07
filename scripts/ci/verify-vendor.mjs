/**
 * Checks vendor/manifest.json against the tarballs in vendor/: every tarball is listed, every listed tarball exists, its
 * sha256 matches, its name and package.json version carry the start of the recorded commit, and package.json and the
 * lock file install that same file. Needs no npm install.
 *
 * Run with: node scripts/ci/verify-vendor.mjs [repository root]
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../..', import.meta.url)));
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const hash = (algorithm, data, encoding) => createHash(algorithm).update(data).digest(encoding);

const manifest = readJson('vendor/manifest.json');
const { dependencies, overrides } = readJson('package.json');
const { packages: locked } = readJson('package-lock.json');

const problems = [];
const listed = new Set();

for (const { repository, commit, tarballs } of manifest.sources) {
	if (!/^https:\/\/github\.com\/cheqd\/[\w.-]+$/.test(repository))
		problems.push(`unexpected repository ${repository}`);
	if (!/^[0-9a-f]{40}$/.test(commit)) problems.push(`${repository}: commit must be the full 40-character id`);

	for (const { file, package: name, sha256 } of tarballs) {
		const path = `vendor/${file}`;
		if (listed.has(path)) problems.push(`${path}: listed twice`);
		listed.add(path);
		if (!existsSync(join(root, path))) {
			problems.push(`${path}: listed in the manifest but missing`);
			continue;
		}

		const data = readFileSync(join(root, path));
		const actual = hash('sha256', data, 'hex');
		if (actual !== sha256) {
			problems.push(`${path}: sha256 is ${actual}, the manifest says ${sha256}`);
			continue;
		}

		const packed = JSON.parse(
			execFileSync('tar', ['-xOzf', join(root, path), 'package/package.json'], { encoding: 'utf8' })
		);
		const shortCommit = commit.slice(0, 7);
		if (packed.name !== name) problems.push(`${path}: contains ${packed.name}, the manifest says ${name}`);
		if (!packed.version.endsWith(shortCommit))
			problems.push(`${path}: version ${packed.version} is not from ${shortCommit}`);
		if (!file.endsWith(`${packed.version}.tgz`))
			problems.push(`${path}: file name does not carry version ${packed.version}`);

		const spec = `file:${path}`;
		if (dependencies[name] !== spec) problems.push(`package.json: ${name} is ${dependencies[name]}, not ${spec}`);
		if (overrides?.[name] !== undefined && overrides[name] !== spec) {
			problems.push(`package.json: the override of ${name} is ${overrides[name]}, not ${spec}`);
		}
		const integrity = `sha512-${hash('sha512', data, 'base64')}`;
		const copies = Object.entries(locked).filter(([key]) => key.endsWith(`node_modules/${name}`));
		if (copies.length === 0) problems.push(`package-lock.json: ${name} is not installed`);
		for (const [key, entry] of copies) {
			if (entry.resolved !== spec || entry.integrity !== integrity) {
				problems.push(`package-lock.json: ${key} does not install ${path}`);
			}
		}
	}
}

for (const entry of readdirSync(join(root, 'vendor'), { recursive: true, withFileTypes: true })) {
	if (entry.isDirectory()) continue;
	const path = relative(root, join(entry.parentPath, entry.name)).split(sep).join('/');
	if (path !== 'vendor/manifest.json' && !listed.has(path))
		problems.push(`${path}: not listed in vendor/manifest.json`);
}

if (problems.length > 0) {
	console.error(`Vendored packages do not match vendor/manifest.json:\n  ${problems.join('\n  ')}`);
	process.exit(1);
}
console.log(`${listed.size} vendored tarballs match vendor/manifest.json`);

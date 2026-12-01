const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PROJECT_PROFILE_DEFAULTS, getProjectProfile } = require('./.pprof.cjs');
const { resolveWorkflowSchema } = require('./.uig.cjs');

const gateSide = (side) => ({ side, root: null, commands: [], trigger: null, requires: [], env: {}, parser: 'go-toolchain' });
const expected = {
	backendRoot: null,
	frontendRoot: null,
	ignorePaths: [],
	domains: [],
	source: 'file',
	qualityGate: { sides: { backend: gateSide('backend'), frontend: gateSide('frontend') }, labelSide: new Map() },
	testScopeGuardAdapter: 'go-test',
	harness: { scripts: { from: 'repo', overrides: {} }, checks: {}, docs: { root: null, standardDir: null, researchDir: null, constitutionFile: null } },
	devProcess: { patterns: [], pidfiles: null, startCommand: null },
};

function assertNeutral(profile, source) {
	// scripts.root and commands are package routing conventions, not consumer facts.
	// The Go adapter/parser are inert without a stack or commands.
	const { scripts, commands, ...consumerHarness } = profile.harness;
	const { root, ...scriptFields } = scripts;
	assert.ok(root && commands, 'harness routing and templates must remain available');
	const consumer = { ...profile, harness: { ...consumerHarness, scripts: scriptFields } };
	const snapshot = { ...expected, source };
	function assertFields(actual, registered, path) {
		assert.deepEqual(Object.keys(actual).sort(), Object.keys(registered).sort(), `${path} 字段清单变更，请登记并断言中性值`);
		for (const [key, value] of Object.entries(registered)) {
			if (value && Object.getPrototypeOf(value) === Object.prototype) assertFields(actual[key], value, `${path}.${key}`);
		}
	}
	assertFields(consumer, snapshot, 'profile');
	assert.deepEqual(consumer, snapshot, '未配置消费方字段必须保持 null / 空集合');
}

const repo = mkdtempSync(join(tmpdir(), 'profile-defaults-'));
try {
	assertNeutral(PROJECT_PROFILE_DEFAULTS, 'default');
	assertNeutral(getProjectProfile(repo), 'default');
	mkdirSync(join(repo, '.pi'));
	writeFileSync(join(repo, '.pi/project.json'), '{}');
	assertNeutral(getProjectProfile(repo), 'file');
	assert.equal(resolveWorkflowSchema(repo), null);
	console.log('✅ profile 缺省快照：字段全部登记，缺文件和空对象均不产生消费方事实，schema 为 null');
} finally {
	rmSync(repo, { recursive: true, force: true });
}

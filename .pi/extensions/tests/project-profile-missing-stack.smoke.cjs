// D7 回归：未声明 stack = 无两侧；只声明一侧 = 另一侧不补目录、不探测、不执行。
// 所有会话账本均落临时仓库；真实仓库只读，不写 policy.decision。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) {
		for (const listener of priorWarn) listener(w);
	}
});
const { DatabaseSync } = require('node:sqlite');

const pp = require('./.pprof.cjs');
const tsg = require('./.tsg.cjs');
const qualityGate = require('./.qgateb.cjs').default;

const checks = [];
const check = (name, ok, detail) => {
	checks.push([name, ok]);
	console.log(`${ok ? '✅' : '❌'} ${name}`);
	if (!ok && detail !== undefined) console.log(`   ↳ ${detail}`);
};
const mkrepo = (prefix) => {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
	spawnSync('git', ['init', '-q'], { cwd: root, stdio: 'pipe' });
	fs.mkdirSync(path.join(root, '.pi'), { recursive: true });
	return root;
};
const write = (root, rel, content) => {
	const file = path.join(root, rel);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};
const rows = (root, kind) => {
	const file = path.join(root, '.pi', 'harness', 'events.db');
	if (!fs.existsSync(file)) return [];
	const db = new DatabaseSync(file, { readOnly: true });
	try {
		return db.prepare('SELECT session_id, payload FROM events WHERE kind = ? ORDER BY id').all(kind)
			.map((row) => ({ sessionId: row.session_id, payload: JSON.parse(row.payload) }));
	} finally {
		db.close();
	}
};
const policyRows = (root, reasonCode) => rows(root, 'policy.decision')
	.filter((row) => row.payload.reasonCode === reasonCode);
const gateRows = (root) => rows(root, 'gate.check').map((row) => row.payload);
const lockHeld = (root) => fs.existsSync(path.join(root, '.pi', 'harness', 'gate.lock'));

const gitRouter = (root, files) => (cmd, args) => {
	if (cmd === 'git' && args[0] === 'diff') return { code: 0, stdout: '', stderr: '' };
	if (cmd === 'git' && args[0] === 'ls-files') return { code: 0, stdout: files(), stderr: '' };
	if (cmd === 'git' && args[0] === 'rev-parse') return { code: 0, stdout: `${root}\n`, stderr: '' };
	throw new Error(`unexpected git: ${cmd} ${args.join(' ')}`);
};

/** 驱动 quality-gate；files 每回合变化，session_start 基线为空。 */
const driveGate = async (root, sid, files) => {
	const handlers = {};
	const execCalls = [];
	const messages = [];
	let currentFiles = '';
	qualityGate({
		on: (event, handler) => { handlers[event] = handler; },
		exec: async (cmd, args, opts) => {
			execCalls.push({ cmd, args, opts });
			if (cmd === 'git') return gitRouter(root, () => currentFiles)(cmd, args);
			return { code: 0, stdout: '', stderr: '' };
		},
		sendMessage: (message) => messages.push(message),
	});
	const ctx = { signal: undefined, sessionManager: { getSessionId: () => sid } };
	await handlers.session_start({ reason: 'new' }, ctx);
	for (const turnFiles of files) {
		currentFiles = turnFiles;
		await handlers.turn_end({ toolResults: [{ toolName: 'edit' }] }, ctx);
	}
	return { execCalls, messages };
};

(async () => {
	try {
		section('loader：stack 缺失与单侧声明');
		{
			const root = mkrepo('pp-d7-loader-');
			write(root, '.pi/project.json', JSON.stringify({ qualityGate: { sides: {} } }));
			const profile = pp.getProjectProfile(root, 'pp-d7-loader');
			check('文件存在但无 stack：两侧根均为 null，source=file', profile.backendRoot === null
				&& profile.frontendRoot === null && profile.source === 'file', JSON.stringify(profile));
			check('文件存在但无 stack：missing-stack 恰一次', policyRows(root, 'missing-stack').length === 1,
				JSON.stringify(rows(root, 'policy.decision')));
			pp.getProjectProfile(root, 'pp-d7-loader');
			check('同会话再读不重复 missing-stack', policyRows(root, 'missing-stack').length === 1);

			const backendOnly = mkrepo('pp-d7-backend-only-');
			write(backendOnly, '.pi/project.json', JSON.stringify({ stack: { backend: { root: 'server' } } }));
			const oneSide = pp.getProjectProfile(backendOnly, 'pp-d7-one-side');
			check('只声明 backend：backend=server、frontend=null，且不补 front', oneSide.backendRoot === 'server'
				&& oneSide.frontendRoot === null, JSON.stringify(oneSide));
			check('只声明一侧不发 missing-stack（布局是显式声明）', policyRows(backendOnly, 'missing-stack').length === 0);

			const missing = mkrepo('pp-d7-missing-file-');
			const noFile = pp.getProjectProfile(missing, 'pp-d7-missing-file');
			check('配置文件缺失：两侧 null，仍只报 missing-file（不额外刷 missing-stack）', noFile.backendRoot === null
				&& noFile.frontendRoot === null && policyRows(missing, 'missing-file').length === 1
				&& policyRows(missing, 'missing-stack').length === 0, JSON.stringify(rows(missing, 'policy.decision')));
		}

		section('test-scope-guard：无后端根不判 full');
		{
			const root = mkrepo('pp-d7-tsg-');
			write(root, '.pi/project.json', JSON.stringify({ qualityGate: { sides: {} } }));
			const verdict = tsg.classifyTestRun('cd backend-go && go test ./...', root, root, 'pp-d7-tsg');
			check('无 stack 时 cd backend-go && go test ./... 不误判 full', verdict !== 'full', verdict);
		}

		section('quality-gate：无 stack 时零副作用');
		{
			const root = mkrepo('pp-d7-gate-none-');
			write(root, '.pi/project.json', JSON.stringify({ qualityGate: { sides: {
				backend: { requires: ['missing-go'], commands: [{ id: 'domain', kind: 'test', selector: {
					adapter: 'json-script', script: 'scripts/harness/select.sh', args: [],
				} }] },
				frontend: { requires: ['missing-pnpm'], commands: [{ id: 'lint', kind: 'lint', argv: ['missing-pnpm', 'lint'] }] },
			} } }));
			write(root, 'scripts/harness/select.sh', '#!/bin/sh\nprintf \'{"targets":[]}\\n\'\n');
			write(root, 'backend-go/a.go', 'package a\n');
			write(root, 'front/app/x.vue', '<template><div /></template>\n');

			const originalOpenSync = fs.openSync;
			const originalAccessSync = fs.accessSync;
			let lockAttempts = 0;
			let missingToolProbes = 0;
			fs.openSync = (...args) => {
				if (String(args[0]).endsWith('gate.lock') && args[2] === 'wx') lockAttempts += 1;
				return originalOpenSync(...args);
			};
			fs.accessSync = (...args) => {
				if (/(?:missing-go|missing-pnpm)$/.test(String(args[0]))) missingToolProbes += 1;
				return originalAccessSync(...args);
			};
			let result;
			try {
				write(root, 'backend-go/b.go', 'package b\n');
				write(root, 'front/app/y.vue', '<template><span /></template>\n');
				result = await driveGate(root, 'pp-d7-gate-none', [
					'backend-go/a.go\nfront/app/x.vue',
					'backend-go/a.go\nbackend-go/b.go\nfront/app/x.vue\nfront/app/y.vue',
				]);
			} finally {
				fs.openSync = originalOpenSync;
				fs.accessSync = originalAccessSync;
			}
			const nonGit = result.execCalls.filter((call) => call.cmd !== 'git');
			check('无 stack：改 .go 与 .vue 两回合零 spawn（含零 selector）', nonGit.length === 0,
				JSON.stringify(nonGit));
			check('无 stack：零工具链探测（requires 非空也不探）', missingToolProbes === 0, String(missingToolProbes));
			check('无 stack：零门禁锁尝试', lockAttempts === 0 && !lockHeld(root), String(lockAttempts));
			check('无 stack：零 gate.check', gateRows(root).length === 0, JSON.stringify(gateRows(root)));
			check('无 stack：零 toolchain-down / selector-failed / gate-command-config', policyRows(root, 'toolchain-down').length === 0
				&& policyRows(root, 'selector-failed').length === 0
				&& rows(root, 'policy.decision').filter((row) => row.payload.policy === 'gate-command-config').length === 0,
				JSON.stringify(rows(root, 'policy.decision')));
			check('无 stack：missing-stack 两回合恰一次', policyRows(root, 'missing-stack').length === 1,
				JSON.stringify(policyRows(root, 'missing-stack')));
		}

		section('quality-gate：只配 backend 时前端零命令零探测');
		{
			const root = mkrepo('pp-d7-gate-backend-');
			write(root, '.pi/project.json', JSON.stringify({ stack: { backend: { root: 'server' } }, qualityGate: { sides: {
				backend: { requires: ['go'], commands: [{ id: 'test', kind: 'test', label: 'backend.test', argv: ['go', 'test', './...'] }] },
				frontend: { requires: ['pnpm'], commands: [] },
			} } }));
			write(root, 'server/a.go', 'package a\n');
			write(root, 'front/app/x.vue', '<template><div /></template>\n');
			const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-d7-bin-'));
			fs.writeFileSync(path.join(bin, 'go'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
			const originalPath = process.env.PATH;
			const originalAccessSync = fs.accessSync;
			let pnpmProbes = 0;
			fs.accessSync = (...args) => {
				if (String(args[0]).endsWith('/pnpm')) pnpmProbes += 1;
				return originalAccessSync(...args);
			};
			let result;
			try {
				process.env.PATH = bin;
				result = await driveGate(root, 'pp-d7-gate-backend', ['server/a.go\nfront/app/x.vue']);
			} finally {
				process.env.PATH = originalPath;
				fs.accessSync = originalAccessSync;
			}
			const nonGit = result.execCalls.filter((call) => call.cmd !== 'git');
			check('只配 backend：后端 go test 照跑', nonGit.length === 1 && nonGit[0].cmd === 'go'
				&& nonGit[0].args.join(' ') === 'test ./...', JSON.stringify(nonGit));
			check('只配 backend：前端零命令、零 pnpm 探测', !nonGit.some((call) => call.cmd === 'pnpm') && pnpmProbes === 0,
				JSON.stringify({ nonGit, pnpmProbes }));
			check('只配 backend：只记后端 gate.check，无 toolchain-down', gateRows(root).length === 1
				&& gateRows(root)[0].cmd === 'backend.test' && policyRows(root, 'toolchain-down').length === 0,
				JSON.stringify(gateRows(root)));
			check('只配 backend：不发 missing-stack', policyRows(root, 'missing-stack').length === 0);
		}
	} finally {
		const failed = checks.filter(([, ok]) => !ok);
		console.log(`\nD7 missing-stack: ${checks.length - failed.length}/${checks.length} ✅`);
		if (failed.length > 0) process.exitCode = 1;
	}
})();

function section(title) {
	console.log(`\n—— ${title} ——`);
}

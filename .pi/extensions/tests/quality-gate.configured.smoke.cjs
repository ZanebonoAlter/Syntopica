// quality-gate.configured smoke（externalize-toolchain-commands design D10 / tasks 3.2 第一波：地基）。
// 覆盖配置化路径的地基——lib/project-profile 的命令集求值（spec gate-command-config「门禁命令集由配置声明」
// 7 个 Scenario + harness-project-profile「命令集节缺失时只有布局生效」）、lib/gate-commands 的纯函数
// （trigger 匹配 / requires 探测 / 直接参数 spawn / WSL interop / win32 批处理垫片 / 选择器 JSON 协议）与
// lib/failure-classify 的 generic-path 解析器（「方括号行号被归因」「非 Go 输出不触发 go.mod 提示」）。
// quality-gate.ts 的接线（分流 / 侧登记表 / 锁 / 账本 / 热更新 / 选择器 / parser / 守卫 off）是第二波，见文末「quality-gate 接线」段。
// review 修复（2026-11-30）：R-1 argv[0] 执行前预解析（纯函数段 not-found / 接线段 R1 三场景 + isToolNotFound 兑底）、R-2 侧身份 = 生效配置序列化（R2 三回合）、
// R-3 运行期告警落账 warnGateOnce（R3 段 + I2 / I6 / R1 / R9 的账本断言）、R-4 target 继承侧 env、R-7 selector 中止静默、R-9 target 撞名拒绝、R-8 预算用例改假钟。
// migrate-gate-to-config 第二步（design D1 / D6 / D8）：节缺失 / 整节非法 = 无自动门禁（空命令集 + 提示一次），
// parser 取值 legacy-gate → go-toolchain（规则逐字节不变，省略 parser 的对照即 go-toolchain），I13 消费 FixtureProject 真实 .pi/project.json。
// 消费的 bundle（run-harness-smoke.sh 先产出）：.pprof.cjs(lib/project-profile) .gcmd.cjs(lib/gate-commands)
// .fcls.cjs(lib/failure-classify) .qgateb.cjs(quality-gate) .tsg.cjs(test-scope-guard)。
// 纪律：所有会话账本落临时目录；纯函数段的 PATH 探测一律经 opts.path 传 mock 目录；只有驱动 quality-gate /
// test-scope-guard bundle 的接线段按 behavior smoke 的办法整替换 process.env.PATH（无 opts 接缝）并逐场景还原；
// 真实账本只读计数、收尾核对不变。断言失败 exit 1。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawnSync } = require('child_process');
const { findConsumerConfig } = require('./consumer-config.cjs');

const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) {
		for (const l of priorWarn) l(w);
	}
});
const { DatabaseSync } = require('node:sqlite');

const checks = [];
/** 断言即时打印（按段可读），同时计入收尾汇总；detail 只在失败时输出 */
const check = (name, ok, detail) => {
	checks.push([name, ok]);
	console.log(`${ok ? '✅' : '❌'} ${name}`);
	if (!ok && detail !== undefined) console.log(`   ↳ ${name}: ${detail}`);
};
const section = (title) => console.log(`\n—— ${title} ——`);
const J = (v) => JSON.stringify(v);

/* ---------- fixture / 账本 helpers（与 project-profile.smoke.cjs 同形） ---------- */
const tmps = [];
const mktmp = (prefix) => {
	const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
	tmps.push(d);
	return d;
};
const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
const mkrepo = (prefix) => {
	const root = mktmp(prefix);
	git(root, ['init', '-q']);
	return root;
};
const write = (root, rel, content, mode) => {
	const p = path.join(root, rel);
	fs.mkdirSync(path.dirname(p), { recursive: true });
	fs.writeFileSync(p, content, mode === undefined ? {} : { mode });
	if (mode !== undefined) fs.chmodSync(p, mode);
};
const mkpi = (root) => fs.mkdirSync(path.join(root, '.pi'), { recursive: true });
const policyRows = (root) => {
	const dbFile = path.join(root, '.pi', 'harness', 'events.db');
	if (!fs.existsSync(dbFile)) return [];
	const db = new DatabaseSync(dbFile, { readOnly: true });
	try {
		return db
			.prepare("SELECT session_id, payload FROM events WHERE kind='policy.decision' ORDER BY id")
			.all()
			.map((r) => ({ sessionId: r.session_id, payload: JSON.parse(r.payload) }));
	} finally {
		db.close();
	}
};
/** project-profile 一次性提示行（按 reasonCode 过滤） */
const ppRows = (root, reasonCode) =>
	policyRows(root).filter((r) => r.payload.policy === 'project-profile' && r.payload.reasonCode === reasonCode);

/* ---------- bundles ---------- */
const need = (rel) => {
	const p = path.resolve(__dirname, rel);
	if (!fs.existsSync(p)) throw new Error(`缺 bundle ${rel}：请经 run-harness-smoke.sh 运行（先 esbuild）`);
	return require(p);
};
const pp = need('./.pprof.cjs');
const gc = need('./.gcmd.cjs');
const fcls = need('./.fcls.cjs');

/* ---------- 消费方配置与真实账本护栏（只读） ---------- */
const consumer = findConsumerConfig();
console.log(`consumer-config: ${consumer.state}${consumer.state === 'present' ? ` (${consumer.repoRoot})` : '（使用夹具，不跳过断言）'}`);
const REAL_REPO = consumer.repoRoot;
const realLedger = REAL_REPO ? path.join(REAL_REPO, '.pi', 'harness', 'events.db') : null;
const countReal = () => {
	if (!REAL_REPO || !fs.existsSync(realLedger)) return { n: -1, maxId: -1 };
	const db = new DatabaseSync(realLedger, { readOnly: true });
	try {
		return db.prepare("SELECT COUNT(*) AS n, MAX(id) AS maxId FROM events WHERE kind='policy.decision'").get();
	} finally {
		db.close();
	}
};
const realBefore = countReal();

/* ---------- 共用样本 ---------- */
/** spec gate-command-config「Java + Vue 3 项目声明命令集」原文 */
const javaGate = {
	qualityGate: {
		sides: {
			backend: { commands: [{ id: 'compile', kind: 'build', argv: ['mvn', '-B', '-DskipTests', 'compile'] }], requires: ['mvn', 'java'] },
			frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'exec', 'eslint', '.'] }] },
		},
	},
};
/** I13 的消费方配置原文夹具；present 时额外只读核对真实原文，不改变后续夹具语义。 */
const I13_CONFIG_FIXTURE = {
	stack: { backend: { root: 'backend-go' }, frontend: { root: 'front' } },
	qualityGate: { sides: {
		backend: {
			trigger: { includeSuffixes: ['.go'] }, requires: ['go', 'golangci-lint'], env: { GOMAXPROCS: '2' }, parser: 'go-toolchain',
			commands: [
				{ id: 'lint', kind: 'lint', label: 'golangci-lint', argv: ['golangci-lint', 'run', '--allow-parallel-runners', '--concurrency=2', './...'], shortCircuit: { onOutputIncludes: ['typechecking error', '[build failed]'], scope: 'rest-of-side' } },
				{ id: 'vet', kind: 'vet', label: 'go vet', argv: ['go', 'vet', './...'] },
				{ id: 'build', kind: 'build', label: 'go build', argv: ['go', 'build', './...'] },
				{ id: 'domain-test', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/change-scope.sh', args: ['--json'], tier: 'domain' } },
			],
		},
		frontend: {
			trigger: { excludeSuffixes: ['.md'] }, requires: ['pnpm'], parser: 'go-toolchain',
			commands: [{ id: 'lint', kind: 'lint', label: 'pnpm lint', argv: ['pnpm', 'exec', 'eslint', '.', '--cache', '--cache-location', 'node_modules/.cache/eslint/.eslintcache'] }],
		},
	} },
};
const ROOTS = { backendRoot: 'server', frontendRoot: 'web' };
/** mock PATH 目录：只有 mvn.cmd + java.exe（Windows 批处理垫片 + 可执行文件）与一个 native go */
const mkMockPath = () => {
	const dir = mktmp('qgc-path-');
	write(dir, 'mvn.cmd', '@echo off\r\n');
	write(dir, 'java.exe', 'MZ');
	write(dir, 'go', '#!/bin/sh\n', 0o755);
	return dir;
};

(async () => {
try {
	/* ============================================================
	 * harness-project-profile：命令集节缺失时只有布局生效
	 * ============================================================ */
	section('harness-project-profile · 命令集节缺失时只有布局生效');
	{
		const root = mkrepo('qgc-nogate-');
		mkpi(root);
		write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' } }, ignorePaths: ['gen/'] }));
		const p = pp.getProjectProfile(root, 'qgc-nogate');
		check('只含 stack 与 ignorePaths：qualityGate 为空命令集（两侧 commands []、labelSide 空）= 无自动门禁',
			p.qualityGate !== null && p.qualityGate.sides.backend.commands.length === 0 && p.qualityGate.sides.frontend.commands.length === 0
			&& p.qualityGate.labelSide.size === 0, J(p.qualityGate));
		check('只含 stack 与 ignorePaths：testScopeGuardAdapter 缺省 go-test', p.testScopeGuardAdapter === 'go-test');
		check('布局照常生效（server / 无前端 / gen）', p.backendRoot === 'server' && p.frontendRoot === null && J(p.ignorePaths) === J(['gen']));
		check('spec「节缺失时无自动门禁」：missing-quality-gate 提示恰一次（会话 qgc-nogate），不把两个可选节当作未知键（无 unknown-key）',
			ppRows(root, 'missing-quality-gate').length === 1 && ppRows(root, 'missing-quality-gate')[0].sessionId === 'qgc-nogate'
			&& ppRows(root, 'unknown-key').length === 0 && policyRows(root).length === 1, J(policyRows(root)));
		const dflt = mkrepo('qgc-default-');
		mkpi(dflt); // 有 .pi 目录提示才落账（loader 既有纪律：仓库无 .pi 只去重不落账）
		const p2 = pp.getProjectProfile(dflt, 'qgc-default');
		check('无配置文件（spec「包括配置文件缺失」）：qualityGate 为空命令集，missing-file 与 missing-quality-gate 各一条',
			p2.qualityGate.labelSide.size === 0 && p2.qualityGate.sides.backend.commands.length === 0 && p2.qualityGate.sides.frontend.commands.length === 0
			&& ppRows(dflt, 'missing-file').length === 1 && ppRows(dflt, 'missing-quality-gate').length === 1
			&& policyRows(dflt).length === 2, J(policyRows(dflt)));
		check('内置缺省常量：两侧根 null、qualityGate 空命令集 / testScopeGuardAdapter go-test', pp.PROJECT_PROFILE_DEFAULTS.backendRoot === null
			&& pp.PROJECT_PROFILE_DEFAULTS.frontendRoot === null && pp.PROJECT_PROFILE_DEFAULTS.qualityGate.labelSide.size === 0
			&& pp.PROJECT_PROFILE_DEFAULTS.qualityGate.sides.frontend.commands.length === 0
			&& pp.PROJECT_PROFILE_DEFAULTS.testScopeGuardAdapter === 'go-test');
		const r0 = pp.resolveGateCommands(undefined, ROOTS);
		check('resolveGateCommands(undefined)：空命令集、零提示（纯函数层；缺失提示在 loader 文件层，与 missing-file 同层）',
			r0.gate !== null && r0.gate.labelSide.size === 0 && r0.gate.sides.frontend.commands.length === 0 && r0.gate.sides.frontend.root === 'web'
			&& r0.warnings.length === 0 && r0.invalid.length === 0 && r0.unknown.length === 0, J(r0));
	}

	/* ============================================================
	 * gate-command-config：Java + Vue 3 项目声明命令集
	 * ============================================================ */
	section('gate-command-config · Java + Vue 3 项目声明命令集（命令求值）');
	{
		const r = pp.resolveGateCommands(javaGate.qualityGate, ROOTS);
		const g = r.gate;
		check('求值结果非空且零提示', g !== null && r.warnings.length === 0, J(r));
		const b = g.sides.backend;
		const c = b.commands[0];
		check('后端命令：id / kind / 缺省 label backend.compile / argv 原样',
			b.commands.length === 1 && c.id === 'compile' && c.kind === 'build' && c.label === 'backend.compile'
			&& J(c.argv) === J(['mvn', '-B', '-DskipTests', 'compile']) && c.selector === null && c.side === 'backend', J(c));
		check('后端命令：cwd 缺省 = 侧根 server，timeoutMs 缺省 120000', c.cwd === 'server' && c.timeoutMs === 120000, J(c));
		check('后端侧级：requires 原样、trigger 全纳(null)、env {}、parser go-toolchain、root server',
			J(b.requires) === J(['mvn', 'java']) && b.trigger === null && J(b.env) === J({}) && b.parser === 'go-toolchain' && b.root === 'server', J(b));
		const f = g.sides.frontend;
		check('前端命令：label frontend.lint、cwd = 侧根 web、无 requires（不探测）',
			f.commands.length === 1 && f.commands[0].label === 'frontend.lint' && f.commands[0].cwd === 'web'
			&& J(f.requires) === J([]), J(f));
		check('labelSide 登记表：backend.compile→backend、frontend.lint→frontend，恰两条',
			g.labelSide instanceof Map && g.labelSide.size === 2 && g.labelSide.get('backend.compile') === 'backend'
			&& g.labelSide.get('frontend.lint') === 'frontend', J([...g.labelSide]));
		// 经 loader：ProjectProfile.qualityGate 带求值结果，且与缓存隔离
		const root = mkrepo('qgc-java-');
		mkpi(root);
		write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' }, frontend: { root: 'web' } }, ...javaGate }));
		const p = pp.getProjectProfile(root, 'qgc-java');
		check('loader：profile.qualityGate 求值结果与纯函数一致，testScopeGuardAdapter go-test，零提示',
			p.qualityGate !== null && p.qualityGate.labelSide.get('frontend.lint') === 'frontend'
			&& p.testScopeGuardAdapter === 'go-test' && policyRows(root).length === 0, J(policyRows(root)));
		p.qualityGate.sides.backend.commands[0].argv.push('mutated');
		p.qualityGate.sides.backend.commands.push({ fake: true });
		p.qualityGate.sides.frontend.env.GOMAXPROCS = '9';
		p.qualityGate.labelSide.set('bogus', 'backend');
		p.qualityGate.labelSide.delete('backend.compile');
		const again = pp.getProjectProfile(root, 'qgc-java').qualityGate;
		check('返回值与缓存隔离：调用方改 argv / commands / env / labelSide 不污染下次读取',
			J(again.sides.backend.commands[0].argv) === J(['mvn', '-B', '-DskipTests', 'compile']) && again.sides.backend.commands.length === 1
			&& J(again.sides.frontend.env) === J({}) && again.labelSide.size === 2 && again.labelSide.get('backend.compile') === 'backend', J([...again.labelSide]));
	}

	/* ============================================================
	 * gate-command-config：自定义 label 落账 / 命令非法被丢弃 / 超时上限
	 * ============================================================ */
	section('gate-command-config · 自定义 label、命令非法被丢弃、超时上限');
	{
		const cmds = [
			{ kind: 'build', argv: ['mvn', 'compile'] }, // 缺 id
			{ id: 'both', kind: 'build', argv: ['mvn', 'compile'], selector: { adapter: 'json-script', script: 's.sh', args: [] } }, // argv 与 selector 并存
			{ id: 'neither', kind: 'build' }, // 皆缺
			{ id: 'escape', kind: 'build', argv: ['mvn', 'compile'], cwd: '../x' }, // cwd 越界
			{ id: 'abs', kind: 'build', argv: ['mvn', 'compile'], cwd: '/abs/x' }, // cwd 绝对
			{ id: 'long', kind: 'build', argv: ['mvn', 'compile'], timeoutMs: 300000 }, // timeoutMs 越界
			{ id: 'over', kind: 'build', argv: ['mvn', 'compile'], timeoutMs: 180001 }, // 恰超上限
			{ id: 'badkind', kind: 'format', argv: ['mvn', 'fmt'] }, // kind 非法
			{ id: 'emptyargv', kind: 'build', argv: [] }, // argv 空
			{ id: 'badargv', kind: 'build', argv: ['mvn', 42] }, // argv 非字符串数组
			{ id: 'dup', kind: 'build', argv: ['mvn', 'a'] },
			{ id: 'dup', kind: 'build', argv: ['mvn', 'b'] }, // 侧内 id 重复 → 后者丢弃
			{ id: 'Upper', kind: 'build', argv: ['mvn', 'c'] }, // id 非法字符
			{ id: 'ok', kind: 'build', argv: ['mvn', 'compile'], label: 'mvn compile', timeoutMs: 180000 }, // 自定义 label + 上限值接受
			{ id: 'root', kind: 'build', argv: ['mvn', 'compile'], cwd: '.' }, // cwd . = 仓库根
		];
		const r = pp.resolveGateCommands({ sides: { backend: { commands: cmds }, frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'lint'], label: 'mvn compile' }] } } }, ROOTS);
		const g = r.gate;
		const ids = g.sides.backend.commands.map((c) => c.id);
		check('非法命令全部丢弃，只剩 ok / dup / root 三条（顺序保持）', J(ids) === J(['dup', 'ok', 'root']), J(ids));
		const ok = g.sides.backend.commands[1];
		check('自定义 label：mvn compile；timeoutMs 180000 接受', ok.label === 'mvn compile' && ok.timeoutMs === 180000, J(ok));
		check('cwd "." 规范化为仓库根（""）', g.sides.backend.commands[2].cwd === '', J(g.sides.backend.commands[2]));
		check('跨侧 label 重复：前端后来声明的 mvn compile 被丢弃，登记表里 mvn compile 仍是 backend',
			g.sides.frontend.commands.length === 0 && g.labelSide.get('mvn compile') === 'backend' && g.labelSide.size === 3, J([...g.labelSide]));
		const expectInvalid = [
			'backend.commands[0]', 'backend.both.argv', 'backend.neither', 'backend.escape.cwd', 'backend.abs.cwd',
			'backend.long.timeoutMs', 'backend.over.timeoutMs', 'backend.badkind.kind', 'backend.emptyargv.argv', 'backend.badargv.argv',
			'backend.dup', 'backend.commands[12]', 'frontend.lint',
		];
		check('invalid 定位路径逐条对应（带 id / 字段，缺 id 用下标）', J(r.invalid) === J(expectInvalid), J(r.invalid));
		check('折算为恰一条 invalid-quality-gate 提示，target 为定位路径逗号拼接',
			r.warnings.length === 1 && r.warnings[0].reasonCode === 'invalid-quality-gate' && r.warnings[0].target === expectInvalid.join(','), J(r.warnings));
		// 经 loader：提示一次（去重按 sessionId）
		const root = mkrepo('qgc-invalid-');
		mkpi(root);
		write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' } }, qualityGate: { sides: { backend: { commands: cmds } } } }));
		const p = pp.getProjectProfile(root, 'qgc-inv');
		check('loader：非法命令丢弃、合法命令照常（同侧其余命令保留）', p.qualityGate !== null && J(p.qualityGate.sides.backend.commands.map((c) => c.id)) === J(['dup', 'ok', 'root']));
		const rows = ppRows(root, 'invalid-quality-gate');
		check('命令级非法：提示恰一次（invalid-quality-gate）', rows.length === 1 && rows[0].sessionId === 'qgc-inv', J(policyRows(root)));
		pp.getProjectProfile(root, 'qgc-inv');
		check('同会话再读不重复提示', ppRows(root, 'invalid-quality-gate').length === 1);
		pp.getProjectProfile(root, 'qgc-inv-2');
		check('新会话各提示一次', ppRows(root, 'invalid-quality-gate').length === 2);
	}

	/* ============================================================
	 * gate-command-config：整节非法视同缺失（无自动门禁）
	 * ============================================================ */
	section('gate-command-config · 整节非法视同缺失（无自动门禁）');
	{
		const cases = [
			['qualityGate 是字符串', '"str"', 'qualityGate'],
			['qualityGate 是数组', '[]', 'qualityGate'],
			['qualityGate 是 null', 'null', 'qualityGate'],
			['qualityGate 无 sides', '{}', 'qualityGate.sides'],
			['sides 是数组', '{"sides":[]}', 'qualityGate.sides'],
			['sides 是字符串', '{"sides":"x"}', 'qualityGate.sides'],
		];
		for (const [i, [label, json, target]] of cases.entries()) {
			const r = pp.resolveGateCommands(JSON.parse(json), ROOTS);
			check(`${label}：空命令集（两侧 commands []、labelSide 空）+ 恰一条 invalid-quality-gate（target ${target}）`,
				r.gate.labelSide.size === 0 && r.gate.sides.backend.commands.length === 0 && r.gate.sides.frontend.commands.length === 0 && r.warnings.length === 1 && r.warnings[0].reasonCode === 'invalid-quality-gate' && r.warnings[0].target === target, J(r));
		}
		const root = mkrepo('qgc-badgate-');
		mkpi(root);
		write(root, '.pi/project.json', '{"stack":{"backend":{"root":"server"}},"qualityGate":"str"}');
		const p = pp.getProjectProfile(root, 'qgc-bad');
		check('loader：整节非法 → profile.qualityGate 空命令集（无自动门禁），布局仍生效，提示一次 invalid-quality-gate（target qualityGate）且不发 missing-quality-gate',
			p.qualityGate.labelSide.size === 0 && p.qualityGate.sides.backend.commands.length === 0 && p.backendRoot === 'server'
			&& ppRows(root, 'invalid-quality-gate').length === 1 && ppRows(root, 'invalid-quality-gate')[0].payload.target === 'qualityGate'
			&& ppRows(root, 'missing-quality-gate').length === 0, J(policyRows(root)));
		// 侧级：side 非对象 → 该侧无命令 + 提示，另一侧不受影响
		const r2 = pp.resolveGateCommands({ sides: { backend: 'x', frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'lint'] }] }, extra: 1 }, foo: 1 }, ROOTS);
		check('side 非对象：该侧 commands [] + invalid backend；另一侧照常；未知侧 / 未知节键进 unknown-key',
			r2.gate !== null && r2.gate.sides.backend.commands.length === 0 && r2.gate.sides.frontend.commands.length === 1
			&& J(r2.invalid) === J(['backend']) && J(r2.unknown) === J(['qualityGate.foo', 'qualityGate.sides.extra']), J(r2));
		// 侧级字段非法：逐字段定位，取值回落缺省
		const r3 = pp.resolveGateCommands({ sides: { backend: {
			commands: 'mvn', trigger: 'x', requires: 'mvn', env: [], parser: 'x',
		} } }, ROOTS);
		const b3 = r3.gate.sides.backend;
		check('侧级字段非法（commands / trigger / requires / env / parser）：定位到字段，取值回落侧级缺省',
			J(r3.invalid) === J(['backend.commands', 'backend.trigger', 'backend.requires', 'backend.env', 'backend.parser'])
			&& b3.commands.length === 0 && b3.trigger === null && J(b3.requires) === J([]) && J(b3.env) === J({}) && b3.parser === 'go-toolchain', J(r3));
		const r4 = pp.resolveGateCommands({ sides: { backend: {
			commands: [{ id: 'c', kind: 'build', argv: ['mvn'], windowsArgv: ['mvn.cmd'] }],
			trigger: { includeSuffixes: ['.java', 3], includeNames: 'pom.xml', excludeSuffixes: ['.md'] },
			requires: ['mvn', 'a/b', ''],
			env: { JAVA_HOME: '/jdk', 'bad key': 'v', N: 2 },
			parser: 'generic-path',
		} } }, ROOTS);
		const b4 = r4.gate.sides.backend;
		check('逐元素抢救：trigger / requires / env 的非法元素丢弃、合法元素保留，各提示一次',
			J(b4.trigger) === J({ includeSuffixes: ['.java'], includeNames: [], excludeSuffixes: ['.md'] }) && J(b4.requires) === J(['mvn'])
			&& J(b4.env) === J({ JAVA_HOME: '/jdk' }) && b4.parser === 'generic-path'
			&& J(r4.invalid) === J(['backend.trigger.includeSuffixes', 'backend.trigger.includeNames', 'backend.requires', 'backend.env']), J(r4));
		check('命令内未知键（windowsArgv）→ unknown-key 定位到 backend.c.windowsArgv', J(r4.unknown) === J(['backend.c.windowsArgv']), J(r4.unknown));
		// 无前端侧（frontendRoot null）却声明了前端命令：整侧不采纳 + 定位到 frontend
		const r5 = pp.resolveGateCommands(javaGate.qualityGate, { backendRoot: 'server', frontendRoot: null });
		check('frontendRoot 为 null：前端命令整侧不采纳（commands []）+ invalid frontend；后端照常',
			r5.gate.sides.frontend.commands.length === 0 && r5.gate.sides.frontend.root === null && J(r5.invalid) === J(['frontend'])
			&& r5.gate.sides.backend.commands.length === 1, J(r5));
		// loader 把 testScopeGuard 与 qualityGate 的 unknown-key 合并成一条
		const root2 = mkrepo('qgc-unknown-');
		mkpi(root2);
		write(root2, '.pi/project.json', J({ stack: { backend: { root: 'server' } }, module: 'm', qualityGate: { sides: { backend: { commands: [{ id: 'c', kind: 'build', argv: ['x'], zzz: 1 }] } }, foo: 1 }, testScopeGuard: { adapter: 'off', bar: 2 } }));
		const p2 = pp.getProjectProfile(root2, 'qgc-unknown');
		const unk = ppRows(root2, 'unknown-key');
		check('loader：顶层 / 命令集内 / 守卫节内的未知键合并为一条 unknown-key（module,qualityGate.foo,backend.c.zzz,testScopeGuard.bar）',
			unk.length === 1 && unk[0].payload.target === 'module,qualityGate.foo,backend.c.zzz,testScopeGuard.bar' && p2.testScopeGuardAdapter === 'off', J(policyRows(root2)));
	}

	/* ============================================================
	 * gate-command-config：命令集为空的侧不跑门禁（求值层）
	 * ============================================================ */
	section('gate-command-config · 命令集为空的侧（求值层：commands [] + requires 原样，探测与否由消费者决定）');
	{
		const r = pp.resolveGateCommands({ sides: { backend: { commands: [{ id: 'c', kind: 'build', argv: ['mvn', 'compile'] }] }, frontend: { commands: [], requires: ['pnpm'] } } }, ROOTS);
		check('sides.frontend.commands 为 []：该侧 commands 空、requires 原样保留（空 commands 侧不探测是第二波接线处的分支）',
			r.gate.sides.frontend.commands.length === 0 && J(r.gate.sides.frontend.requires) === J(['pnpm']) && r.gate.sides.backend.commands.length === 1 && r.warnings.length === 0, J(r));
		const r2 = pp.resolveGateCommands({ sides: { backend: { commands: [{ id: 'c', kind: 'build', argv: ['mvn', 'compile'] }] } } }, ROOTS);
		check('未声明的侧：commands [] / trigger 全纳(null) / requires [] / env {} / parser go-toolchain / root = 侧根',
			J(r2.gate.sides.frontend) === J({ side: 'frontend', root: 'web', commands: [], trigger: null, requires: [], env: {}, parser: 'go-toolchain' }), J(r2.gate.sides.frontend));
	}

	/* ============================================================
	 * gate-command-config：触发范围由配置决定
	 * ============================================================ */
	section('gate-command-config · 触发范围由配置决定（compileTrigger）');
	{
		const m = gc.compileTrigger({ includeSuffixes: ['.java'], includeNames: ['pom.xml'], excludeSuffixes: [] });
		check('includeSuffixes .java：src/A.java 命中、深层 src/main/java/Foo.java 命中', m('src/A.java') && m('src/main/java/Foo.java'));
		check('includeNames pom.xml：侧根直属 pom.xml 命中、sub/pom.xml 不命中', m('pom.xml') && !m('sub/pom.xml'));
		check('README.md 不命中；空串 / 非字符串不命中', !m('README.md') && !m('') && !m(null) && !m(undefined) && !m(42));
		check('./ 前缀与反斜杠归一后匹配', m('./src/A.java') && m('src\\A.java') && m('.\\pom.xml'));
		const all = gc.compileTrigger(null);
		check('无 trigger（null）：侧根下所有路径含子目录都命中（含 .md）', all('README.md') && all('deep/x/y.md') && all('pom.xml'));
		check('无 trigger（undefined）：全纳', gc.compileTrigger(undefined)('anything/x.md'));
		check('trigger 为空对象（include 皆空）：全纳', gc.compileTrigger({ includeSuffixes: [], includeNames: [], excludeSuffixes: [] })('a/b.md'));
		const ex = gc.compileTrigger({ includeSuffixes: ['.java', ''], includeNames: [], excludeSuffixes: ['Gen.java'] });
		check('excludeSuffixes 优先于 include；空串后缀被忽略', ex('src/A.java') && !ex('src/FooGen.java') && !ex('README.md'));
		const onlyExclude = gc.compileTrigger({ includeSuffixes: [], includeNames: [], excludeSuffixes: ['.md'] });
		check('只有 exclude：全纳减 exclude', onlyExclude('a.go') && !onlyExclude('a.md'));
		check('大小写敏感（不做不区分大小写猜测）', !m('src/A.JAVA') && !m('POM.XML'));
	}

	/* ============================================================
	 * gate-command-config：工具链探测（checkRequires，平台 × interop）
	 * ============================================================ */
	section('gate-command-config · 工具链探测 checkRequires（探测 = 文件可达性，不执行探针）');
	{
		const dir = mkMockPath();
		const win = gc.checkRequires(['mvn', 'java', 'go'], { platform: 'win32', path: dir });
		check('win32：mvn.cmd / java.exe 经 PATHEXT 可达（无扩展名的 go 不可达）', J(win.missing) === J(['go']), J(win));
		check('win32：resolved 带 {file, kind}：mvn → <dir>/mvn.cmd(cmd)，java → <dir>/java.exe(exe)，go → null；路径按目标平台拼接（win32 形状，与宿主无关）',
			win.resolved.mvn.file === path.win32.join(dir, 'mvn.cmd') && win.resolved.mvn.kind === 'cmd'
			&& win.resolved.java.file === path.win32.join(dir, 'java.exe') && win.resolved.java.kind === 'exe' && win.resolved.go === null, J(win));
		const posix = gc.checkRequires(['mvn', 'java', 'go'], { platform: 'linux', interop: false, path: dir });
		check('非 win32 无 interop：只有同名 native 可执行文件可达（mvn / java 缺失，go native）',
			J(posix.missing) === J(['mvn', 'java']) && posix.resolved.go.kind === 'native' && posix.resolved.go.file === path.join(dir, 'go'), J(posix));
		const wsl = gc.checkRequires(['mvn', 'java', 'go'], { platform: 'linux', interop: true, path: dir });
		check('WSL interop：先按同名找（go native），找不到再按 PATHEXT（mvn.cmd 可达，resolved.file 指向那个 mvn.cmd）',
			wsl.missing.length === 0 && wsl.resolved.go.kind === 'native' && wsl.resolved.mvn.file === path.join(dir, 'mvn.cmd') && wsl.resolved.mvn.kind === 'cmd', J(wsl));
		const derived = gc.checkRequires(['mvn'], { platform: 'linux', path: dir });
		check('interop 缺省按 cmd.exe 可达推导：mock PATH 无 cmd.exe → 不展开 PATHEXT（mvn 缺失）', J(derived.missing) === J(['mvn']), J(derived));
		const strict = gc.checkRequires(['mvn', 'java'], { platform: 'win32', path: dir, pathext: '.EXE' });
		check('PATHEXT 覆盖：只认 .EXE 时 mvn 不可达、java 可达', J(strict.missing) === J(['mvn']) && strict.resolved.mvn === null && strict.resolved.java.kind === 'exe', J(strict));
		const explicit = gc.resolveExecutable('mvn.cmd', { platform: 'win32', path: dir });
		check('argv[0] 已带 PATHEXT 扩展名：精确名优先', explicit !== null && explicit.file === path.win32.join(dir, 'mvn.cmd') && explicit.kind === 'cmd', J(explicit));
		const sep = gc.checkRequires(['./mvn'], { platform: 'win32', path: dir });
		check('requires 元素含路径分隔符：不解析（null）——带路径的 argv[0] 由 buildSpawn 的直接路径分支处理', J(sep.missing) === J(['./mvn']), J(sep));
		check('exeReachable：与 quality-gate 现有语义同形（PATH 上同名文件 X_OK 扫描，不展开 PATHEXT）',
			gc.exeReachable('go', { platform: 'linux', path: dir }) && !gc.exeReachable('mvn', { platform: 'linux', path: dir }) && !gc.exeReachable('cmd.exe', { platform: 'linux', path: dir }));
		check('cmdExeReachable：win32 恒真；Linux mock PATH 无 cmd.exe 为假；有 cmd.exe 为真（含无扩展名 cmd）',
			gc.cmdExeReachable({ platform: 'win32' }) && !gc.cmdExeReachable({ platform: 'linux', path: dir }));
		write(dir, 'cmd.exe', 'MZ', 0o755); // exeReachable 是 X_OK 扫描（与 quality-gate 现有语义同形）
		check('cmdExeReachable：放入可执行的 cmd.exe 后为真', gc.cmdExeReachable({ platform: 'linux', path: dir }));
		const d2 = mktmp('qgc-cmd-');
		write(d2, 'cmd', 'x', 0o755);
		check('cmdExeReachable：PATH 含 cmd（无扩展名）亦为真', gc.cmdExeReachable({ platform: 'linux', path: d2 }));
		check('winPath：/mnt/c/work → C:/work，非 /mnt 路径原样', gc.winPath('/mnt/c/work/proj/server') === 'C:/work/proj/server' && gc.winPath('/home/x') === '/home/x' && gc.winPath('/mnt/c') === '/mnt/c');
	}

	/* ============================================================
	 * gate-command-config：配置化路径的执行（buildSpawn 矩阵，design D4 修订：独立参数形态）
	 * ============================================================ */
	section('gate-command-config · 直接参数执行（native：file = argv[0]；env 经 env 前缀；cwd / timeout 精确形状）');
	{
		const repo = mkrepo('qgc-spawn-');
		const dir = mktmp('qgc-native-');
		write(dir, 'go', '#!/bin/sh\n', 0o755);
		const base = { repoRoot: repo, sideRoot: 'server', platform: 'linux', interop: false, path: dir };
		const KEYS = ['args', 'cwd', 'file', 'route', 'timeoutMs'];
		const s = gc.buildSpawn({ argv: ['go', 'vet', './...'], cwd: 'server' }, { ...base, env: { GOMAXPROCS: '2' } });
		check('spec「直接参数执行」：侧 env {GOMAXPROCS:2} → file env、args [GOMAXPROCS=2, go, vet, ./...]、cwd = <repoRoot>/server、timeoutMs 120000；route = direct/native（无 env / windowsVerbatimArguments）',
			s.file === 'env' && J(s.args) === J(['GOMAXPROCS=2', 'go', 'vet', './...']) && s.cwd === path.join(repo, 'server') && s.timeoutMs === 120000
			&& J(s.route) === J({ kind: 'direct', host: 'native' }) && J(Object.keys(s).sort()) === J(KEYS), J(s));
		const noEnv = gc.buildSpawn({ argv: ['go', 'vet', './...'], cwd: 'server' }, base);
		check('侧 env 为空时直接以 argv[0] go 为可执行文件（不经 env 前缀，无 bash -c 包装）', noEnv.file === 'go' && J(noEnv.args) === J(['vet', './...']) && noEnv.cwd === path.join(repo, 'server'), J(noEnv));
		const multi = gc.buildSpawn({ argv: ['go', 'vet'], cwd: null }, { ...base, env: { A: '1', GOMAXPROCS: '2' } });
		check('多个 env 按声明顺序作前缀：args [A=1, GOMAXPROCS=2, go, vet]', J(multi.args) === J(['A=1', 'GOMAXPROCS=2', 'go', 'vet']), J(multi));
		const d = gc.buildSpawn({ argv: ['go', 'vet'], cwd: null }, base);
		check('cwd 缺省 = 侧根；timeoutMs 缺省 120000', d.cwd === path.join(repo, 'server') && d.timeoutMs === 120000, J(d));
		const rootCwd = gc.buildSpawn({ argv: ['go', 'lint'], cwd: '' }, { ...base, sideRoot: 'front' });
		check('cwd "" = 仓库根', rootCwd.cwd === path.join(repo), J(rootCwd));
		const t = gc.buildSpawn({ argv: ['go'], timeoutMs: 180000 }, { ...base, sideRoot: 'front' });
		check('timeoutMs 显式值透传', t.timeoutMs === 180000);
		const empty = gc.buildSpawn({ argv: [], cwd: null }, { ...base, sideRoot: 'front' });
		check('argv 空 → rejected not-found', J(empty) === J({ rejected: 'not-found' }), J(empty));
		const noResolve = gc.buildSpawn({ argv: ['definitely-missing-exe', 'x'], cwd: null }, { ...base, sideRoot: 'front', path: '' });
		const noResolveEnv = gc.buildSpawn({ argv: ['definitely-missing-exe', 'x'], cwd: null }, { ...base, sideRoot: 'front', path: '', env: { GOMAXPROCS: '2' } });
		check('spec「可执行文件解析失败按环境故障」（预解析）：非 win32 无 interop 下 argv[0] 在 PATH 解析不到 → rejected not-found（不再原样直接参数交给执行侧；侧 env 非空同样 not-found，不会变成 spawn env ENOENT）',
			J(noResolve) === J({ rejected: 'not-found' }) && J(noResolveEnv) === J({ rejected: 'not-found' }), J([noResolve, noResolveEnv]));
		write(repo, 'server/tools/mvnw', '#!/bin/sh\n', 0o755);
		write(repo, 'server/tools/noexec.sh', '#!/bin/sh\n'); // 存在但不可执行
		const gone = gc.buildSpawn({ argv: ['./tools/gone.sh', '-v'], cwd: 'server' }, { ...base, path: '' });
		const noexec = gc.buildSpawn({ argv: ['./tools/noexec.sh', '-v'], cwd: 'server' }, { ...base, path: '' });
		const directPathOk = gc.buildSpawn({ argv: ['./tools/mvnw', '-v'], cwd: 'server' }, { ...base, path: '' });
		check('带路径分隔符的 argv[0]（./tools/mvnw）：以 spawn cwd 为基准——不存在 → not-found；存在但不可执行 → not-found；存在且可执行 → 判 native 仍以 argv[0] 直接参数',
			J(gone) === J({ rejected: 'not-found' }) && J(noexec) === J({ rejected: 'not-found' }) && directPathOk.file === './tools/mvnw' && J(directPathOk.args) === J(['-v']), J([gone, noexec, directPathOk]));
		const r0 = gc.resolveArgv0('go', path.join(repo, 'server'), base);
		const r0miss = gc.resolveArgv0('definitely-missing-exe', path.join(repo, 'server'), { ...base, path: '' });
		const r0rel = gc.resolveArgv0('./tools/mvnw', path.join(repo, 'server'), { ...base, path: '' });
		const r0reuse = gc.resolveArgv0('mvn', path.join(repo, 'server'), { ...base, path: '', interop: true, resolved: { mvn: { file: '/x/mvn.cmd', kind: 'cmd' } } });
		const r0cmdNoInterop = gc.resolveArgv0('mvn', path.join(repo, 'server'), { ...base, path: '', resolved: { mvn: { file: '/x/mvn.cmd', kind: 'cmd' } } });
		check('resolveArgv0：裸名走 PATH（go native）、解析不到 null、带路径分隔符按 cwd 存在且可执行、requires 已解析过的名字复用那份结果；非 win32 无 interop 时 Windows 类型视同不可达（null）',
			r0 !== null && r0.kind === 'native' && r0.file === path.join(dir, 'go') && r0miss === null && r0rel !== null && r0rel.kind === 'native'
			&& r0reuse !== null && r0reuse.file === '/x/mvn.cmd' && r0cmdNoInterop === null, J([r0, r0miss, r0rel, r0reuse, r0cmdNoInterop]));
		write(repo, 'scripts/harness/scope.sh', '');
		const sel = gc.buildSelectorSpawn({ adapter: 'json-script', script: 'scripts/harness/scope.sh', args: ['--json'], tier: 'domain', timeoutMs: 15000, budgetMs: 300000 },
			{ repoRoot: repo, sideRoot: 'server', platform: 'linux', interop: false });
		check('selector 脚本：file bash、args [<repoRoot>/<script>, --json]，cwd = 仓库根，timeoutMs 15000（始终 bash，不经 PATH 解析）',
			sel.file === 'bash' && J(sel.args) === J([path.join(repo, 'scripts/harness/scope.sh'), '--json']) && sel.cwd === path.join(repo) && sel.timeoutMs === 15000 && J(Object.keys(sel).sort()) === J(KEYS), J(sel));
		const tgt = gc.buildTargetSpawn({ cmd: 'go test -short ./internal/a/...', cwd: 'server/pkg' }, 90000, { repoRoot: repo, sideRoot: 'server', platform: 'linux', interop: false });
		const tgtDflt = gc.buildTargetSpawn({ cmd: 'pnpm lint' }, null, { repoRoot: repo, sideRoot: 'front', platform: 'linux', interop: false });
		check('selector target：file bash、args [-c, <cmd 原文>]，cwd = <repoRoot>/<cwd ?? 侧根>，timeoutMs 取命令级（缺省 120000）',
			tgt.file === 'bash' && J(tgt.args) === J(['-c', 'go test -short ./internal/a/...']) && tgt.cwd === path.join(repo, 'server/pkg') && tgt.timeoutMs === 90000
			&& tgtDflt.cwd === path.join(repo, 'front') && tgtDflt.timeoutMs === 120000, J([tgt, tgtDflt]));
		const tgtEnv = gc.buildTargetSpawn({ cmd: 'go test -short ./internal/a/...', cwd: 'server/pkg' }, 90000, { repoRoot: repo, sideRoot: 'server', platform: 'linux', interop: false, env: { GOMAXPROCS: '2' } });
		const tgtEnvEmpty = gc.buildTargetSpawn({ cmd: 'pnpm lint' }, null, { repoRoot: repo, sideRoot: 'front', platform: 'linux', interop: false, env: {} });
		check('spec「选择器 JSON 协议」target 继承侧 env：侧 env {GOMAXPROCS:2} → file env、args [GOMAXPROCS=2, bash, -c, <cmd>]，cwd / timeoutMs 不变；env 为空仍是 bash -c',
			tgtEnv.file === 'env' && J(tgtEnv.args) === J(['GOMAXPROCS=2', 'bash', '-c', 'go test -short ./internal/a/...']) && tgtEnv.cwd === path.join(repo, 'server/pkg') && tgtEnv.timeoutMs === 90000
			&& J(tgtEnv.route) === J({ kind: 'direct', host: 'native' }) && tgtEnvEmpty.file === 'bash' && J(tgtEnvEmpty.args) === J(['-c', 'pnpm lint']), J([tgtEnv, tgtEnvEmpty]));
	}

	section('gate-command-config · Windows 原生（win32：.exe 直接参数 / .cmd 经 cmd.exe /d /c 独立参数 / env 经 set）');
	{
		const repo = mkrepo('qgc-win-');
		const dir = mkMockPath();
		const w = { repoRoot: repo, sideRoot: 'server', platform: 'win32', path: dir, interop: false };
		const wj = path.win32.join;
		const c = gc.buildSpawn({ argv: ['mvn', '-B', '-DskipTests', 'compile'], cwd: 'server' }, w);
		check('spec「Windows 下 .cmd 垫片经 cmd.exe」：mvn 解析为 mvn.cmd → file cmd.exe、args [/d,/c,cd,/d,<cwd>,&&,<mvn.cmd 绝对路径>,-B,-DskipTests,compile] 各项独立且不含引号、cwd 选项 = <repoRoot>/server（win32 形状）',
			c.file === 'cmd.exe' && J(c.args) === J(['/d', '/c', 'cd', '/d', wj(repo, 'server'), '&&', wj(dir, 'mvn.cmd'), '-B', '-DskipTests', 'compile'])
			&& c.cwd === wj(repo, 'server') && c.args.every((a) => !/"/.test(a)) && c.timeoutMs === 120000
			&& J(c.route) === J({ kind: 'cmd', host: 'native' }) && J(Object.keys(c).sort()) === J(['args', 'cwd', 'file', 'route', 'timeoutMs']), J(c));
		const e = gc.buildSpawn({ argv: ['java', '-version'], cwd: null }, w);
		check('java 解析为 java.exe（.exe + env 为空）：file = 绝对路径直接执行、args 原样、不经 cmd.exe',
			e.file === wj(dir, 'java.exe') && J(e.args) === J(['-version']) && e.cwd === wj(repo, 'server'), J(e));
		const sp = gc.buildSpawn({ argv: ['mvn', '-Dmaven.repo.local=C:\\My Repo', '-q'], cwd: null }, w);
		check('含空格的参数作为独立项原样传入（引号由执行通道加，这里不加）', J(sp.args.slice(6)) === J([wj(dir, 'mvn.cmd'), '-Dmaven.repo.local=C:\\My Repo', '-q']) && sp.args.every((a) => !/"/.test(a)), J(sp.args));
		const empt = gc.buildSpawn({ argv: ['mvn', ''], cwd: null }, w);
		check('空串参数作为独立空项保留（不静默丢失）', empt.args.includes(''), J(empt.args));
		const noargs = gc.buildSpawn({ argv: ['mvn'], cwd: null }, w);
		check('无参数：args 止于 <fileArg>', J(noargs.args) === J(['/d', '/c', 'cd', '/d', wj(repo, 'server'), '&&', wj(dir, 'mvn.cmd')]), J(noargs.args));
		const rejects = [['a&b'], ['say "hi"'], ['%PATH%'], ['x^y'], ['a|b'], ['a<b'], ['a>b'], ['a\nb'], ['a!b'], ['f(1)'], ['a)'], ['a\rb']];
		check('含 " ^ & | < > % ! ( ) 或换行的参数一律 rejected cmd-metachar（带 arg），不执行',
			rejects.every(([a]) => J(gc.buildSpawn({ argv: ['mvn', a], cwd: null }, w)) === J({ rejected: 'cmd-metachar', arg: a })), J(rejects.map(([a]) => gc.buildSpawn({ argv: ['mvn', a], cwd: null }, w))));
		const nf = gc.buildSpawn({ argv: ['nope', 'x'], cwd: null }, w);
		check('argv[0] 解析不到 → rejected not-found', J(nf) === J({ rejected: 'not-found' }), J(nf));
		const reuse = gc.buildSpawn({ argv: ['mvn', '-v'], cwd: null }, { ...w, path: '', resolved: { mvn: { file: 'C:\\tools\\mvn.cmd', kind: 'cmd' } } });
		check('resolved 入参复用 checkRequires 的解析结果（不再扫 PATH）', reuse.file === 'cmd.exe' && reuse.args[6] === 'C:\\tools\\mvn.cmd' && reuse.args[7] === '-v', J(reuse));
		const reReuse = gc.buildSpawn({ argv: ['mvn', '-v'], cwd: null }, { ...w, path: '', resolved: { mvn: null } });
		check('resolved 里为 null 时重新解析一次：PATH 为空 → not-found', J(reReuse) === J({ rejected: 'not-found' }), J(reReuse));
		// 带路径的 argv[0]（Maven wrapper 形态）
		write(repo, 'server/tools/mvnw.cmd', '@echo off');
		const direct = gc.buildSpawn({ argv: ['./tools/mvnw.cmd', '-v'], cwd: 'server' }, { ...w, path: '' });
		check('带路径分隔符的 argv[0]（./tools/mvnw.cmd）以 spawn cwd 为基准解析 → cmd.exe 形态，fileArg 为 win32 形状绝对路径', direct.file === 'cmd.exe'
			&& direct.args[6] === wj(repo, 'server', 'tools', 'mvnw.cmd') && direct.args[7] === '-v', J(direct));
		const directNative = gc.buildSpawn({ argv: ['./tools/mvnw.cmd', '-v'], cwd: 'server' }, { ...w, path: '', platform: 'linux', interop: false });
		check('同形在非 win32 无 interop 下：.cmd 没有 cmd.exe 可用 → rejected not-found（D4 表「.cmd 不可达（无 interop 时）」，不误报 interop-path）', J(directNative) === J({ rejected: 'not-found' }), J(directNative));
		// spec「cmd.exe 形态下的环境变量」
		const envC = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'server' }, { ...w, env: { JAVA_TOOL_OPTIONS: '-Xmx2g -Dfile.encoding=UTF-8' } });
		check('spec「cmd.exe 形态下的环境变量」：&& 之后多出 set、JAVA_TOOL_OPTIONS=-Xmx2g -Dfile.encoding=UTF-8、&& 三项；各项独立不含引号，含空格的那项由执行通道加引号后恰为 cmd 的 set "K=V" 形态',
			J(envC.args) === J(['/d', '/c', 'cd', '/d', wj(repo, 'server'), '&&', 'set', 'JAVA_TOOL_OPTIONS=-Xmx2g -Dfile.encoding=UTF-8', '&&', wj(dir, 'mvn.cmd'), '-B'])
			&& envC.args.every((a) => !/"/.test(a)), J(envC.args));
		const envExe = gc.buildSpawn({ argv: ['java', '-version'], cwd: 'server' }, { ...w, env: { J_X: '1', Y_Z: 'a b' } });
		check('win32 + .exe + env 非空 → 也走 cmd.exe 形态（set 注入，不直接执行）', envExe.file === 'cmd.exe'
			&& J(envExe.args) === J(['/d', '/c', 'cd', '/d', wj(repo, 'server'), '&&', 'set', 'J_X=1', '&&', 'set', 'Y_Z=a b', '&&', wj(dir, 'java.exe'), '-version']), J(envExe));
		const badEnv = gc.buildSpawn({ argv: ['mvn'], cwd: 'server' }, { ...w, env: { X: 'a&b' } });
		check('env 值含元字符 → rejected cmd-metachar（arg K=V）', J(badEnv) === J({ rejected: 'cmd-metachar', arg: 'X=a&b' }), J(badEnv));
		const badCwd = gc.buildSpawn({ argv: ['mvn'], cwd: 'ser(x)' }, w);
		check('cwd 含元字符（loader 已拒绝此类 cwd，此处兜底）→ rejected cmd-metachar（arg = cwdArg）', J(badCwd) === J({ rejected: 'cmd-metachar', arg: wj(repo, 'ser(x)') }), J(badCwd));
		check('探测 / 执行一致（win32）：mock PATH 只有 mvn.cmd + java.exe 时 requires [mvn, java] 两者都可达，buildSpawn 用的是同一份解析',
			J(gc.checkRequires(['mvn', 'java'], { platform: 'win32', path: dir }).missing) === J([])
			&& gc.buildSpawn({ argv: ['mvn'], cwd: null }, w).args[6] === wj(dir, 'mvn.cmd'));
	}

	section('gate-command-config · WSL interop（非 win32 + cmd.exe 可达：cmd.exe + cd /d 独立参数，不经 binfmt 直调 .exe）');
	{
		const base = { repoRoot: '/mnt/c/work/proj', sideRoot: 'server', platform: 'linux', interop: true, resolved: { mvn: { file: '/mnt/c/tools/mvn.cmd', kind: 'cmd' } } };
		const s = gc.buildSpawn({ argv: ['mvn', '-B', '-DskipTests', 'compile'], cwd: 'server' }, base);
		check('spec「WSL 下经 cmd.exe 并以 cd /d 设 cwd」：file cmd.exe、args [/d,/c,cd,/d,C:/work/proj/server,&&,C:/tools/mvn.cmd,-B,-DskipTests,compile] 各项独立不含引号、cwd 选项 = 仓库根（WSL 路径）',
			s.file === 'cmd.exe' && J(s.args) === J(['/d', '/c', 'cd', '/d', 'C:/work/proj/server', '&&', 'C:/tools/mvn.cmd', '-B', '-DskipTests', 'compile'])
			&& s.cwd === '/mnt/c/work/proj' && s.args.every((a) => !/"/.test(a)) && J(s.route) === J({ kind: 'cmd', host: 'interop' }), J(s));
		const env = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: '' }, { ...base, env: { MAVEN_OPTS: '-Xmx2G', JAVA_TOOL_OPTIONS: '-Dfile.encoding=UTF-8' } });
		check('侧 env 以 set K=V && 注入（Linux 环境变量不跨 interop 边界）；cd /d 目标为盘符根',
			J(env.args) === J(['/d', '/c', 'cd', '/d', 'C:/work/proj', '&&', 'set', 'MAVEN_OPTS=-Xmx2G', '&&', 'set', 'JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8', '&&', 'C:/tools/mvn.cmd', '-B']), J(env.args));
		const badEnv = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: '' }, { ...base, env: { X: 'a&b' } });
		check('env 值含元字符 → rejected cmd-metachar（arg K=V）', J(badEnv) === J({ rejected: 'cmd-metachar', arg: 'X=a&b' }), J(badEnv));
		const home = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'server' }, { ...base, repoRoot: '/home/x/proj' });
		check('interop 下仓库在 /home/x/proj → rejected interop-path（path = cwd）', J(home) === J({ rejected: 'interop-path', path: '/home/x/proj/server' }), J(home));
		const fileHome = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'server' }, { ...base, resolved: { mvn: { file: '/opt/mvn.cmd', kind: 'cmd' } } });
		check('interop 下解析到的文件不在 /mnt/<盘符>/ 下 → rejected interop-path（path = 文件）', J(fileHome) === J({ rejected: 'interop-path', path: '/opt/mvn.cmd' }), J(fileHome));
		const exe = gc.buildSpawn({ argv: ['java', '-version'], cwd: 'server' }, { ...base, resolved: { java: { file: '/mnt/c/Program Files/Java/bin/java.exe', kind: 'exe' } } });
		check('interop + .exe：同样走 cmd.exe + cd /d（不经 binfmt 直调 .exe）；含空格的 fileArg 独立传入不加引号',
			J(exe.args) === J(['/d', '/c', 'cd', '/d', 'C:/work/proj/server', '&&', 'C:/Program Files/Java/bin/java.exe', '-version']) && exe.args.every((a) => !/"/.test(a)), J(exe.args));
		const nat = gc.buildSpawn({ argv: ['go', 'vet', './...'], cwd: 'server' }, { ...base, resolved: { go: { file: '/usr/local/go/bin/go', kind: 'native' } } });
		check('interop + native：直接参数（file = argv[0]，不经 cmd.exe）', nat.file === 'go' && J(nat.args) === J(['vet', './...']) && J(nat.route) === J({ kind: 'direct', host: 'native' }) && J(Object.keys(nat).sort()) === J(['args', 'cwd', 'file', 'route', 'timeoutMs']), J(nat));
		const space = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'my server' }, base);
		check('interop 下含空格的 cwd：cd /d 目标作为独立项（含空格，不加引号）', space.args[4] === 'C:/work/proj/my server' && space.args.every((a) => !/"/.test(a)), J(space.args));
		const meta = gc.buildSpawn({ argv: ['mvn', 'a&b'], cwd: 'server' }, base);
		check('interop 下引号规则不变：含 & → rejected cmd-metachar', J(meta) === J({ rejected: 'cmd-metachar', arg: 'a&b' }), J(meta));
		const dir = mkMockPath();
		const reqOff = gc.checkRequires(['mvn', 'java'], { platform: 'linux', interop: false, path: dir });
		const reqOn = gc.checkRequires(['mvn', 'java'], { platform: 'linux', interop: true, path: dir });
		const spawnOn = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'server' }, { repoRoot: '/mnt/c/work/proj', sideRoot: 'server', platform: 'linux', interop: true, path: dir });
		check('spec「探测与执行解析一致」：interop=false 时 mvn 不可达；interop=true 时可达且 resolved.file 指向那个 mvn.cmd，buildSpawn 解析到同一文件（mock 目录不在 /mnt 下 → interop-path 的 path 正是该文件）',
			J(reqOff.missing) === J(['mvn', 'java']) && reqOn.missing.length === 0 && reqOn.resolved.mvn.file === path.join(dir, 'mvn.cmd')
			&& J(spawnOn) === J({ rejected: 'interop-path', path: path.join(dir, 'mvn.cmd') }), J({ off: reqOff, on: reqOn, spawn: spawnOn }));
		const derived = gc.buildSpawn({ argv: ['mvn', '-B'], cwd: 'server' }, { repoRoot: '/mnt/c/work/proj', sideRoot: 'server', platform: 'linux', path: dir });
		const derivedGo = gc.buildSpawn({ argv: ['go', 'vet'], cwd: 'server' }, { repoRoot: '/mnt/c/work/proj', sideRoot: 'server', platform: 'linux', path: dir });
		check('interop 缺省推导：mock PATH 无 cmd.exe → 视为无 interop → mvn（只有 mvn.cmd）不可达 → not-found；同形态下 native go 仍直接参数',
			J(derived) === J({ rejected: 'not-found' }) && derivedGo.file === 'go' && J(derivedGo.args) === J(['vet']), J([derived, derivedGo]));
	}

	/* ============================================================
	 * gate-command-config：选择器 JSON 协议
	 * ============================================================ */
	section('gate-command-config · 选择器 JSON 协议（parseSelectorTargets / withinBudget）');
	{
		const stdout = J({ targets: [
			{ cmd: 'go test -short ./internal/a/...', tier: 'domain', cwd: 'backend-go' },
			{ cmd: 'pnpm lint', tier: 'frontend' },
			{ cmd: 'x', tier: 'domain', cwd: '../out' },
			{ tier: 'domain' },
			{ cmd: '', tier: 'domain' },
			{ cmd: 'y', tier: 'domain', cwd: '.' },
			'junk',
		] });
		const dom = gc.parseSelectorTargets(stdout, 'domain');
		check('spec「按 tier 过滤执行」：tier domain 只取第一条（cmd 原文）+ cwd "." 规范化为 ""；cwd 越界 / 缺 cmd / 空串 / 非对象条目丢弃',
			dom !== null && J(dom.targets) === J([{ cmd: 'go test -short ./internal/a/...', cwd: 'backend-go' }, { cmd: 'y', cwd: '' }]), J(dom));
		const fe = gc.parseSelectorTargets(stdout, 'frontend');
		check('tier frontend 只取 pnpm lint', fe !== null && J(fe.targets) === J([{ cmd: 'pnpm lint' }]), J(fe));
		const all = gc.parseSelectorTargets(stdout, null);
		check('tier 为 null（配置省略 tier）= 不过滤', all !== null && all.targets.length === 3, J(all));
		check('非法 JSON → null；顶层非对象 / 无 targets 数组 → null',
			gc.parseSelectorTargets('not json', 'domain') === null && gc.parseSelectorTargets('[1]', 'domain') === null
			&& gc.parseSelectorTargets(J({ testTargets: [] }), null) === null && gc.parseSelectorTargets('', null) === null && gc.parseSelectorTargets(null, null) === null);
		check('合法 JSON 无 target → {targets: []}（不是 null：脚本成功只是没活）', J(gc.parseSelectorTargets(J({ targets: [] }), null)) === J({ targets: [] }));
		check('withinBudget：now ≤ deadline 在预算内；超出 / 非有限数不在', gc.withinBudget(100, 100) && !gc.withinBudget(100, 101) && !gc.withinBudget(NaN, 1) && !gc.withinBudget(1, NaN));
		// selector 求值（配置层）：缺省与上限
		const r = pp.resolveGateCommands({ sides: { backend: { commands: [
			{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: './scripts/harness/scope.sh', args: ['--json'], tier: 'domain' } },
			{ id: 'over', kind: 'test', selector: { adapter: 'json-script', script: 's.sh', timeoutMs: 30001 } },
			{ id: 'badadapter', kind: 'test', selector: { adapter: 'shell', script: 's.sh' } },
			{ id: 'badscript', kind: 'test', selector: { adapter: 'json-script', script: '../s.sh' } },
			{ id: 'badbudget', kind: 'test', selector: { adapter: 'json-script', script: 's.sh', budgetMs: 0 } },
		] } } }, ROOTS);
		const sel = r.gate.sides.backend.commands[0].selector;
		check('selector 求值：script ./ 前缀规范化、args 原样、tier 透传、timeoutMs 缺省 15000、budgetMs 缺省 300000',
			r.gate.sides.backend.commands.length === 1 && sel.script === 'scripts/harness/scope.sh' && J(sel.args) === J(['--json']) && sel.tier === 'domain' && sel.timeoutMs === 15000 && sel.budgetMs === 300000, J(sel));
		check('selector 非法（超时越界 / adapter 未知 / 脚本越界 / 预算非正）逐条丢弃并定位',
			J(r.invalid) === J(['backend.over.selector.timeoutMs', 'backend.badadapter.selector.adapter', 'backend.badscript.selector.script', 'backend.badbudget.selector.budgetMs']), J(r));
		check('selector 命令 argv 为 null（判别字段 selector）：quality-gate 据此分流', r.gate.sides.backend.commands[0].argv === null);
	}

	/* ============================================================
	 * 解析器与守卫按配置选择：generic-path / testScopeGuard
	 * ============================================================ */
	section('解析器与守卫按配置选择 · generic-path（方括号行号被归因 / 非 Go 输出不触发 go.mod 提示）');
	{
		const root = mkrepo('qgc-generic-');
		mkpi(root); // 有 .pi 目录：提示会落临时账本，便于断言「没发」
		write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' } } }));
		const ctx = { repoRoot: root, sessionId: 'qgc-gen' };
		const gp = { ...ctx, parser: 'generic-path' };
		check('spec「方括号行号被归因」：[ERROR] src/main/java/Foo.java:[12,5] → 路径含 src/main/java/Foo.java（侧相对形态由 quality-gate 既有 expandSideForms 比对）',
			J(fcls.extractFailurePaths('[ERROR] src/main/java/Foo.java:[12,5] cannot find symbol', gp)) === J(['src/main/java/Foo.java']), J(fcls.extractFailurePaths('[ERROR] src/main/java/Foo.java:[12,5] cannot find symbol', gp)));
		check('绝对路径方括号 / 单行号 [7] / 裸文件名方括号 / 日志级别 [WARN]',
			J(fcls.extractFailurePaths('[ERROR] /h/repo/server/src/main/java/Foo.java:[12,5] x', gp)) === J(['/h/repo/server/src/main/java/Foo.java'])
			&& J(fcls.extractFailurePaths('[WARN] src/x/Bar.java:[7] (category) Avoid star imports', gp)) === J(['src/x/Bar.java'])
			&& J(fcls.extractFailurePaths('Bar.java:[7] (category) x', gp)) === J(['Bar.java']));
		check('javac 默认形态 Foo.java:12: error: → 路径（无分隔符的裸文件名）', J(fcls.extractFailurePaths('Foo.java:12: error: cannot find symbol', gp)) === J(['Foo.java']));
		check('冒号形态带目录 / 反斜杠归一 / 括号包裹 / ./ 前缀剥除',
			J(fcls.extractFailurePaths('src/main/java/Foo.java:12: error: x', gp)) === J(['src/main/java/Foo.java'])
			&& J(fcls.extractFailurePaths('src\\main\\Foo.java:12: error: x', gp)) === J(['src/main/Foo.java'])
			&& J(fcls.extractFailurePaths('(src/Foo.java:12:3) x', gp)) === J(['src/Foo.java'])
			&& J(fcls.extractFailurePaths('./src/x/Baz.java:3: error: bad', gp)) === J(['src/x/Baz.java']));
		check('整行裸路径规则保留；FAIL <path> 剥前缀后命中', J(fcls.extractFailurePaths('src/x/Bar.java', gp)) === J(['src/x/Bar.java'])
			&& J(fcls.extractFailurePaths('FAIL\tsrc/Foo.java', gp)) === J(['src/Foo.java']));
		const failLine = 'FAIL src/test/java/FooTest.java';
		check('spec「非 Go 输出不触发 go.mod 提示」：FAIL src/test/java/FooTest.java → 路径（临时仓库无 go.mod）',
			J(fcls.extractFailurePaths(failLine, gp)) === J(['src/test/java/FooTest.java']));
		check('generic-path 下无 go-mod-missing 提示、也不读 go.mod（整份账本零行）', ppRows(root, 'go-mod-missing').length === 0 && policyRows(root).length === 0, J(policyRows(root)));
		check('不走 Go 包锚点：# pkg / FAIL pkg [build failed] / --- FAIL: 在 generic-path 下不出目录前缀',
			J(fcls.extractFailurePaths('# example-api/internal/foo\nFAIL example-api/internal/bar [build failed]\n--- FAIL: TestFoo (0.00s)', gp)) === J([]));
		check('保守：surefire 的 Class.method:12 伪扩展名不算路径；协议相对 URL 不算；无行号的散文不出',
			J(fcls.extractFailurePaths('[ERROR] FooTest.testBar:12 expected: <x> but was: <y>', gp)) === J([])
			&& J(fcls.extractFailurePaths('https://example.com/a.js:12 x', gp)) === J([])
			&& J(fcls.extractFailurePaths('0 issues.\nbash: line 1: go: command not found', gp)) === J([]));
		// go-toolchain 对照：省略 parser = go-toolchain，逐字节不变（基线 = 改前实测：FAIL 行被 Go 包锚点分支吞掉、无 module → []，并因读不到 go.mod 发 go-mod-missing）
		const legacySid = { repoRoot: root, sessionId: 'qgc-legacy' };
		check('go-toolchain 对照：同一 FAIL 行省略 parser → []（现行为），且显式 "go-toolchain" 结果相同',
			J(fcls.extractFailurePaths(failLine, legacySid)) === J([]) && J(fcls.extractFailurePaths(failLine, { ...legacySid, parser: 'go-toolchain' })) === J([]));
		check('go-toolchain 对照：同一 FAIL 行触发 go.mod 读取并发一次 go-mod-missing（generic-path 的差异点）', ppRows(root, 'go-mod-missing').length === 1, J(policyRows(root)));
		check('go-toolchain 对照：方括号行在 go-toolchain 下不出路径（现行为）', J(fcls.extractFailurePaths('[ERROR] src/main/java/Foo.java:[12,5] cannot find symbol', legacySid)) === J([]));
		// go-toolchain 字节级不变样本（改前基线；有 go.mod 的临时仓库）
		const repo2 = mkrepo('qgc-legacy2-');
		mkpi(repo2);
		write(repo2, '.pi/project.json', J({ stack: { backend: { root: 'backend-go' } }, qualityGate: { sides: {} } }));
		write(repo2, 'backend-go/go.mod', 'module example-api\n\ngo 1.22\n');
		const c2 = { repoRoot: repo2 };
		const samples = [
			['# example-api/internal/foo\nFAIL example-api/internal/bar 0.01s', ['backend-go/internal/foo/', 'backend-go/internal/bar/']],
			['FAIL example-api/internal/bar 0.01s', ['backend-go/internal/bar/']],
			['# other-mod/internal/foo', []],
			['FAIL command-line-arguments [build failed]', []],
			['vet: internal/dataenrichment/handler/x_test.go:3:1: undefined: Foo', ['internal/dataenrichment/handler/x_test.go']],
			['internal\\admin\\wire.go:97:1: File is not properly formatted (gofmt)', ['internal/admin/wire.go']],
			['/home/u/repo/front/app/x.vue\nfront/app/y.vue', ['/home/u/repo/front/app/x.vue', 'front/app/y.vue']],
			['0 issues.', []],
			['bash: line 1: go: command not found', []],
		];
		check('go-toolchain 既有规则样本（Go 包锚点 / 文件锚点 / eslint 行 / 噪声）省略 parser 结果 = 改前基线，且与显式 go-toolchain 逐字节相同',
			samples.every(([s, exp]) => J(fcls.extractFailurePaths(s, c2)) === J(exp) && J(fcls.extractFailurePaths(s, { ...c2, parser: 'go-toolchain' })) === J(exp)),
			J(samples.map(([s, exp]) => [s.split('\n')[0], fcls.extractFailurePaths(s, c2), exp])));
		check('非字符串输入安全返回 []（两种 parser）', fcls.extractFailurePaths(null).length === 0 && fcls.extractFailurePaths(undefined).length === 0
			&& fcls.extractFailurePaths(null, gp).length === 0);
	}

	section('解析器与守卫按配置选择 · testScopeGuardAdapter（缺省 / off / 非法值）');
	{
		const cases = [
			['无节', '{"stack":{"backend":{"root":"server"}}}', 'go-test', 0, null],
			['adapter off', '{"stack":{"backend":{"root":"server"}},"testScopeGuard":{"adapter":"off"}}', 'off', 0, null],
			['adapter go-test', '{"stack":{"backend":{"root":"server"}},"testScopeGuard":{"adapter":"go-test"}}', 'go-test', 0, null],
			['adapter maven-test（非法）', '{"stack":{"backend":{"root":"server"}},"testScopeGuard":{"adapter":"maven-test"}}', 'go-test', 1, 'testScopeGuard.adapter'],
			['节为字符串', '{"stack":{"backend":{"root":"server"}},"testScopeGuard":"off"}', 'go-test', 1, 'testScopeGuard'],
			['节为空对象', '{"stack":{"backend":{"root":"server"}},"testScopeGuard":{}}', 'go-test', 0, null],
		];
		for (const [i, [label, json, expect, hints, target]] of cases.entries()) {
			const root = mkrepo('qgc-tsg-');
			mkpi(root);
			write(root, '.pi/project.json', json);
			const sid = `qgc-tsg-${i}`;
			const p = pp.getProjectProfile(root, sid);
			pp.getProjectProfile(root, sid);
			const rows = ppRows(root, 'invalid-test-scope-guard');
			check(`${label}：adapter = ${expect}，invalid-test-scope-guard 提示 ${hints} 次${target ? `（target ${target}）` : ''}`,
				p.testScopeGuardAdapter === expect && rows.length === hints && (target === null || rows[0].payload.target === target), J(policyRows(root)));
		}
		check('reasonCode 类型集合含 invalid-quality-gate / quality-gate-reloaded / selector-failed（+ invalid-test-scope-guard）与既有码',
			['invalid-quality-gate', 'quality-gate-reloaded', 'selector-failed', 'invalid-test-scope-guard', 'missing-file', 'missing-stack', 'go-mod-missing', 'openspec-schema-missing', 'git-unavailable']
				.every((c) => typeof pp.PROJECT_PROFILE_REASON_TEXT[c] === 'string' && pp.PROJECT_PROFILE_REASON_TEXT[c].length > 0), J(Object.keys(pp.PROJECT_PROFILE_REASON_TEXT)));
	}

	section('R1 兑底 · isToolNotFound 认 spawn <exe> ENOENT（配置化直接 spawn 的 command-not-found 等价形态）');
	{
		check('isToolNotFound("spawn foo ENOENT") → true；多行中间命中；legacy 样本（command not found）仍命中',
			fcls.isToolNotFound('spawn foo ENOENT') === true && fcls.isToolNotFound('running...\nspawn definitely-missing-exe ENOENT') === true
			&& fcls.isToolNotFound('bash: line 1: go: command not found') === true);
		check('isToolNotFound：lint / 编译错误 / 空输出 / interop 特征 / null 仍不命中（legacy 既有样本不变）',
			fcls.isToolNotFound('internal/x.go:51:1: commentFormatting: put a space (gocritic)') === false && fcls.isToolNotFound('./foo.go:12:5: undefined: Foo') === false
			&& fcls.isToolNotFound('') === false && fcls.isToolNotFound('<3>WSL (1751 - ) ERROR: UtilAcceptVsock:251: accept4 failed 110') === false && fcls.isToolNotFound(null) === false);
	}

	/* ============================================================
	 * R3：配置化门禁运行期告警落账 helper（lib/project-profile warnGateOnce，policy gate-command-config）
	 * ============================================================ */
	section('R3 warnGateOnce · 按 (sessionId, reasonCode, target) 去重；无 sessionId / 无 .pi 只去重不落账；与 project-profile 分账');
	{
		check('GATE_WARN_REASON_TEXT 恰四个 reasonCode（spawn-rejected / exe-unresolved / unknown-gate-label / gate-label-collision）',
			J(Object.keys(pp.GATE_WARN_REASON_TEXT).sort()) === J(['exe-unresolved', 'gate-label-collision', 'spawn-rejected', 'unknown-gate-label']), J(Object.keys(pp.GATE_WARN_REASON_TEXT)));
		const root = mkrepo('qgc-r3-');
		mkpi(root);
		pp.warnGateOnce(root, 'qgc-r3', 'unknown-gate-label', 'stale label');
		pp.warnGateOnce(root, 'qgc-r3', 'unknown-gate-label', 'stale label'); // 同键：去重
		pp.warnGateOnce(root, 'qgc-r3', 'unknown-gate-label', 'another label'); // 同 reasonCode 换 target：另一条
		pp.warnGateOnce(root, 'qgc-r3', 'spawn-rejected', 'backend.compile');
		pp.warnGateOnce(root, 'qgc-r3', 'exe-unresolved', 'backend.compile'); // 同 target 换 reasonCode：另一条
		pp.warnGateOnce(root, 'qgc-r3-2', 'exe-unresolved', 'backend.compile'); // 换会话：另一条
		pp.warnGateOnce(root, undefined, 'exe-unresolved', 'nosid'); // 无 sessionId：只去重不落账
		pp.warnGateOnce(path.join(root, 'no-pi'), 'qgc-r3', 'exe-unresolved', 'nopi'); // 仓库无 .pi：只去重不落账
		const rows = policyRows(root).filter((r) => r.payload.policy === 'gate-command-config');
		check('warnGateOnce：policy gate-command-config / action warn / reasonCode + target 原样；按 (sessionId, reasonCode, target) 去重——同键一条，换 target / 换 reasonCode / 换会话各一条（未知 label 的落账口径在此覆盖：接线里的 unknown 分支正常流程不可达，D9 先清）',
			J(rows.map((r) => [r.sessionId, r.payload.reasonCode, r.payload.target])) === J([
				['qgc-r3', 'unknown-gate-label', 'stale label'], ['qgc-r3', 'unknown-gate-label', 'another label'], ['qgc-r3', 'spawn-rejected', 'backend.compile'],
				['qgc-r3', 'exe-unresolved', 'backend.compile'], ['qgc-r3-2', 'exe-unresolved', 'backend.compile'],
			]) && rows.every((r) => r.payload.action === 'warn' && J(Object.keys(r.payload).sort()) === J(['action', 'policy', 'reasonCode', 'target'])), J(rows));
		check('warnGateOnce：无 sessionId 或仓库无 .pi 时零行（只去重）；不混入 project-profile / quality-gate 账', !policyRows(root).some((r) => r.payload.policy !== 'gate-command-config'), J(policyRows(root)));
	}

	/* ============================================================
	 * shortCircuit（migrate-gate-to-config design D2）：loader 校验 + 纯函数判定
	 * ============================================================ */
	section('gate-command-config · 同侧命令短路：shortCircuit 校验（resolveGateCommands）与判定（shouldShortCircuit）');
	{
		const lint = (shortCircuit) => ({ id: 'lint', kind: 'lint', label: 'golangci-lint', argv: ['golangci-lint', 'run', './...'], ...(shortCircuit === undefined ? {} : { shortCircuit }) });
		/** resolveGateCommands 吃的是 qualityGate 节的原值（{sides:…}）；getProjectProfile 经 .pi/project.json 时再包一层 qualityGate */
		const withRest = (c) => ({ sides: { backend: { commands: [c, { id: 'vet', kind: 'vet', label: 'go vet', argv: ['go', 'vet', './...'] }] } } });
		const ok = pp.resolveGateCommands(withRest(lint({ onOutputIncludes: ['typechecking error', '[build failed]'], scope: 'rest-of-side' })), ROOTS);
		check('shortCircuit 合法声明：求值结果带上 {onOutputIncludes 原样, scope:"rest-of-side"}，零提示；未声明者 shortCircuit === null',
			ok.gate !== null && ok.invalid.length === 0 && ok.warnings.length === 0
			&& J(ok.gate.sides.backend.commands[0].shortCircuit) === J({ onOutputIncludes: ['typechecking error', '[build failed]'], scope: 'rest-of-side' })
			&& ok.gate.sides.backend.commands[1].shortCircuit === null, J(ok));
		const bad = [
			['onOutputIncludes 空数组', { onOutputIncludes: [], scope: 'rest-of-side' }, 'backend.lint.shortCircuit.onOutputIncludes'],
			['onOutputIncludes 含空串', { onOutputIncludes: [''], scope: 'rest-of-side' }, 'backend.lint.shortCircuit.onOutputIncludes'],
			['onOutputIncludes 含非字符串', { onOutputIncludes: ['a', 1], scope: 'rest-of-side' }, 'backend.lint.shortCircuit.onOutputIncludes'],
			['onOutputIncludes 非数组', { onOutputIncludes: 'typechecking error', scope: 'rest-of-side' }, 'backend.lint.shortCircuit.onOutputIncludes'],
			['onOutputIncludes 缺失', { scope: 'rest-of-side' }, 'backend.lint.shortCircuit.onOutputIncludes'],
			['scope 为 all', { onOutputIncludes: ['x'], scope: 'all' }, 'backend.lint.shortCircuit.scope'],
			['scope 缺失', { onOutputIncludes: ['x'] }, 'backend.lint.shortCircuit.scope'],
			['shortCircuit 为字符串', 'x', 'backend.lint.shortCircuit'],
			['shortCircuit 为 null', null, 'backend.lint.shortCircuit'],
		];
		const badRes = bad.map(([name, sc, at]) => {
			const r = pp.resolveGateCommands(withRest(lint(sc)), ROOTS);
			return { name, at, dropped: r.gate.sides.backend.commands.map((c) => c.id), invalid: r.invalid, warnings: r.warnings };
		});
		check('spec「命令非法被丢弃」shortCircuit：空数组 / 空串 / 非字符串 / 非数组 / 缺 onOutputIncludes / scope≠rest-of-side / 缺 scope / 非对象 / null → 整条丢弃并定位到 <side>.<id>.shortCircuit[.<field>]，同侧其余合法命令照常；invalid-quality-gate 一条（target 为定位路径）',
			badRes.every((b) => J(b.dropped) === J(['vet']) && J(b.invalid) === J([b.at])
				&& b.warnings.length === 1 && b.warnings[0].reasonCode === 'invalid-quality-gate' && b.warnings[0].target === b.at), J(badRes));
		const unk = pp.resolveGateCommands(withRest(lint({ onOutputIncludes: ['x'], scope: 'rest-of-side', extra: 1 })), ROOTS);
		check('shortCircuit 内未知键 → unknown-key（qualityGate.sides 不另报），命令保留', unk.gate.sides.backend.commands.length === 2 && J(unk.unknown) === J(['backend.lint.shortCircuit.extra']) && unk.invalid.length === 0, J(unk));
		const root = mkrepo('qgc-sc-clone-');
		mkpi(root);
		write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' } }, qualityGate: withRest(lint({ onOutputIncludes: ['typechecking error'], scope: 'rest-of-side' })) }));
		const p1 = pp.getProjectProfile(root, 'qgc-sc-clone');
		p1.qualityGate.sides.backend.commands[0].shortCircuit.onOutputIncludes.push('polluted');
		const p2 = pp.getProjectProfile(root, 'qgc-sc-clone');
		check('getProjectProfile 返回值深拷贝 shortCircuit（改返回值不污染缓存）', J(p2.qualityGate.sides.backend.commands[0].shortCircuit) === J({ onOutputIncludes: ['typechecking error'], scope: 'rest-of-side' }), J(p2.qualityGate.sides.backend.commands[0]));
		const spec = { onOutputIncludes: ['typechecking error', '[build failed]'], scope: 'rest-of-side' };
		const result = (code, stdout, stderr = '') => ({ code, stdout, stderr });
		check('shouldShortCircuit：非零退出 + stdout 命中 / 仅 stderr 命中 / 第二个模式命中 → true；成功退出即使命中 → false',
			gc.shouldShortCircuit(result(1, 'internal/x/a.go:1:1: expected declaration: typechecking error\n'), spec) === true
			&& gc.shouldShortCircuit(result(2, '', '# pkg [build failed]'), spec) === true
			&& gc.shouldShortCircuit(result(1, '# fixture-backend/internal/x [build failed]\n'), spec) === true
			&& gc.shouldShortCircuit(result(0, '0 issues. typechecking error'), spec) === false);
		check('shouldShortCircuit：非零退出但未命中 / 未声明(null|undefined) / 空模式兜底 → false（MUST NOT 短路）',
			gc.shouldShortCircuit(result(1, 'internal/x/a.go:1:1: unused-var'), spec) === false
			&& gc.shouldShortCircuit(result(1, 'typechecking error'), null) === false
			&& gc.shouldShortCircuit(result(1, 'typechecking error'), undefined) === false
			&& gc.shouldShortCircuit(result(1, 'anything'), { onOutputIncludes: [''], scope: 'rest-of-side' }) === false);
		const newline = { onOutputIncludes: ['\n'], scope: 'rest-of-side' };
		check('shouldShortCircuit：双流皆空或只有展示分隔符不命中，真实换行即使在信号终止前写出仍命中',
			!gc.shouldShortCircuit({ ...result(143, ''), killed: true }, newline)
			&& !gc.shouldShortCircuit(result(1, 'out', 'err'), newline)
			&& gc.shouldShortCircuit({ ...result(143, '', '\n'), killed: true }, newline));
	}

	/* ============================================================
	 * quality-gate.ts 接线（tasks 2.1-2.4）+ test-scope-guard（2.6）：照 quality-gate.behavior.smoke.cjs 的 harness 驱动扩展
	 * ============================================================
	 * mock pi + ctx 驱动 quality-gate bundle（.qgateb.cjs）与 test-scope-guard bundle（.tsg.cjs），账本落临时仓库。
	 * 纪律例外：quality-gate 的 cmdExeReachable / checkRequires 读 process.env.PATH（无 opts 接缝），本段按 behavior
	 * smoke 的办法把 PATH 整体换成 mock 目录（宿主 PATH 自带 go/pnpm/golangci-lint，不能只前置）并在场景结束时还原；
	 * 真实账本仍只读计数。 */
	section('quality-gate 接线 · 驱动 quality-gate bundle（mock pi.exec + 临时账本 + PATH 注入）');
	{
		const qgate = need('./.qgateb.cjs');
		const tsg = need('./.tsg.cjs');
		const REAL_PATH = process.env.PATH ?? '';
		/** 临时 PATH 目录：放入指定名字的可执行文件（整替换 PATH，场景结束还原） */
		const mkPathDir = (prefix, names) => {
			const d = mktmp(prefix);
			for (const n of names) write(d, n, '#!/bin/sh\n', 0o755);
			return d;
		};
		const P_GO = mkPathDir('qgc-pgo-', ['go']);
		const P_PNPM = mkPathDir('qgc-ppnpm-', ['pnpm']);
		const P_GO_PNPM = mkPathDir('qgc-pgp-', ['go', 'pnpm']);
		const P_MVN = mkPathDir('qgc-pmvn-', ['mvn']);
		const P_WSL = mkPathDir('qgc-pwsl-', ['cmd.exe', 'mvn.cmd', 'pnpm']);
		const P_MVN_CMD = mkPathDir('qgc-pcmd-', ['mvn.cmd']);
		const P_GO_LINT_PNPM = mkPathDir('qgc-pglp-', ['go', 'golangci-lint', 'pnpm']);
		const mkctxQ = (sid) => ({ signal: undefined, sessionManager: { getSessionId: () => sid } });
		const EDIT = { toolResults: [{ toolName: 'edit' }] };
		const CHAT = { toolResults: [{ toolName: 'read' }] };
		const gitRouterQ = (repoRoot, files) => (cmd, args) => {
			if (cmd === 'git' && args[0] === 'diff') return { code: 0, stdout: '', stderr: '' };
			if (cmd === 'git' && args[0] === 'ls-files') return { code: 0, stdout: files, stderr: '' };
			if (cmd === 'git' && args[0] === 'rev-parse') return { code: 0, stdout: repoRoot, stderr: '' };
			throw new Error(`unexpected git: ${cmd} ${args.join(' ')}`);
		};
		const q = (repo, sql) => {
			const db = path.join(repo, '.pi', 'harness', 'events.db');
			if (!fs.existsSync(db)) return [];
			const c = new DatabaseSync(db, { readOnly: true });
			try {
				return c.prepare(sql).all();
			} finally {
				c.close();
			}
		};
		const gateRows = (repo) => q(repo, "SELECT payload FROM events WHERE kind='gate.check'").map((r) => JSON.parse(r.payload));
		const polRows = (repo) => q(repo, "SELECT payload FROM events WHERE kind='policy.decision'").map((r) => JSON.parse(r.payload));
		/** 配置化门禁运行期告警行（review R3：policy gate-command-config，可按 reasonCode 过滤） */
		const gccRows = (repo, reasonCode) => polRows(repo).filter((r) => r.policy === 'gate-command-config' && (reasonCode === undefined || r.reasonCode === reasonCode));
		const setupQg = (router) => {
			const handlers = {};
			const messages = [];
			const execs = [];
			qgate.default({
				on: (e, h) => { handlers[e] = h; },
				exec: async (cmd, args, opts) => { execs.push({ cmd, args, opts }); return router(cmd, args, opts); },
				sendMessage: (m, o) => { messages.push({ m, o }); },
			});
			return { handlers, messages, execs };
		};
		/** Java + Vue 布局的临时仓库：server/A.java、server/B.java、server/src/main/java/Foo.java、web/x.ts、web/y.ts 在盘上，由 files 决定何时「出现」 */
		const mkJavaRepo = (prefix, cfg, { selectorFiles = true } = {}) => {
			const root = mkrepo(prefix);
			mkpi(root);
			write(root, '.pi/project.json', J({ stack: { backend: { root: 'server' }, frontend: { root: 'web' } }, ...cfg }));
			if (selectorFiles) {
				for (const side of Object.values(cfg?.qualityGate?.sides ?? {})) {
					for (const { selector } of side.commands ?? []) {
						if (selector && selector.from !== 'package') write(root, selector.script, '');
					}
				}
			}
			write(root, 'server/A.java', 'class A {}\n');
			write(root, 'server/B.java', 'class B {}\n');
			write(root, 'server/src/main/java/Foo.java', 'class Foo {}\n');
			write(root, 'server/a.go', 'package a\n'); // 旧内置触发路径（I11 / I12：新语义下与其它路径一样不得触发任何命令）
			write(root, 'web/x.ts', 'export {}\n');
			write(root, 'web/app/x.ts', 'export {}\n'); // eslint 报侧相对 app/x.ts（含分隔符才会被归因规则命中）
			return root;
		};
		const withPath = async (dir, fn) => {
			process.env.PATH = dir;
			try {
				return await fn();
			} finally {
				process.env.PATH = REAL_PATH;
			}
		};
		const lockHeld = (repo) => fs.existsSync(path.join(repo, '.pi', 'harness', 'gate.lock'));
		const GATE_CFG = {
			backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }], requires: ['go'] },
			frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'exec', 'eslint', '.'] }] },
		};
		const VET_FAIL = { code: 1, stdout: '', stderr: 'vet: A.java:1:1 expected\n' };
		const LINT_FAIL = { code: 1, stdout: '', stderr: 'app/x.ts\n  1:1  error  boom\n' };
		/** gate.check payload 字段集（spec harness-fact-log「门禁记账」）：cmd / phase / ok / ms / diag / [ownership] / [flip] / [sampled,n] */
		const PAYLOAD_KEYS = ['cmd', 'phase', 'ok', 'ms', 'diag', 'ownership', 'flip', 'sampled', 'n'];

		/* ---- I1 直接 argv / env 前缀 / cwd / timeout 精确形状；$.cmd = label；payload 字段集；I2 前端失败不唤醒后端 ---- */
		await withPath(P_GO_PNPM, async () => {
			const repo = mkJavaRepo('qgc-i1-', { qualityGate: { sides: {
				backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }], env: { GOMAXPROCS: '2' }, requires: ['go'] },
				frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'exec', 'eslint', '.'], timeoutMs: 90000, label: 'eslint' }] },
			} } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'env') return { code: 0, stdout: 'vet ok', stderr: '' };
				if (cmd === 'pnpm') return LINT_FAIL;
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-i1');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java\nweb/app/x.ts';
			await handlers.turn_end(EDIT, ctx);
			const gateExecs = execs.filter((e) => e.cmd !== 'git');
			check('I1 直接参数 + env 前缀：exec("env", ["GOMAXPROCS=2","go","vet","./..."])，cwd = <repo>/server，timeout 120000（无 bash -c / cmd.exe）',
				J(gateExecs[0]) === J({ cmd: 'env', args: ['GOMAXPROCS=2', 'go', 'vet', './...'], opts: { cwd: path.join(repo, 'server'), timeout: 120000 } }), J(gateExecs));
			check('I1 前端：exec("pnpm", ["exec","eslint","."])，cwd = <repo>/web，timeoutMs 取命令级 90000；先 backend 后 frontend，恰两次门禁执行',
				J(gateExecs[1]) === J({ cmd: 'pnpm', args: ['exec', 'eslint', '.'], opts: { cwd: path.join(repo, 'web'), timeout: 90000 } }) && gateExecs.length === 2, J(gateExecs));
			const rows = gateRows(repo);
			check('I1 账本 $.cmd = label（backend.vet / 自定义 label eslint），phase turn_end，ok 与返回码一致',
				rows.length === 2 && rows[0].cmd === 'backend.vet' && rows[0].phase === 'turn_end' && rows[0].ok === true
				&& rows[1].cmd === 'eslint' && rows[1].ok === false, J(rows));
			check('I1 gate.check payload 字段集 = 契约（cmd/phase/ok/ms/diag/[ownership]/[flip]/[sampled,n]，无 label/code/out/cwd/side/kind）',
				rows.every((r) => Object.keys(r).every((k) => PAYLOAD_KEYS.includes(k))) && typeof rows[0].ms === 'number' && typeof rows[1].diag === 'string' && rows[1].diag.includes('boom'), J(rows));
			check('I1 失败归属：web/app/x.ts 在本回合触发集 → ownership mine；失败 steer 带自定义 label 与（本机）链路标注',
				rows[1].ownership === 'mine' && messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('[eslint（本机）] exit 1')), J([rows[1], messages.map(({ m }) => m.content)]));
			check('I1 零 policy.decision（工具链可达、无配置告警）、锁已释放', polRows(repo).length === 0 && !lockHeld(repo), J(polRows(repo)));
			// I2：前端失败后纯对话只跑前端
			const before = execs.length;
			await handlers.turn_end(CHAT, ctx);
			const after = execs.slice(before).filter((e) => e.cmd !== 'git');
			check('I2 spec「前端失败不唤醒后端」：纯对话回合只重跑 frontend.lint（pnpm），零后端命令；账本第二条 eslint ok=false',
				after.length === 1 && after[0].cmd === 'pnpm' && gateRows(repo).filter((r) => r.cmd === 'eslint').length === 2, J(after));
			process.env.PATH = P_PNPM; // 后端工具链此刻「消失」：后端未入选则不探测、不短路
			await handlers.turn_end(CHAT, ctx);
			check('I2 后端未入选则不探测后端工具链（PATH 无 go 仍零 toolchain-down，仍只跑 pnpm）',
				!polRows(repo).some((r) => r.reasonCode === 'toolchain-down') && execs.slice(before).filter((e) => e.cmd === 'env' || e.cmd === 'go').length === 0, J(polRows(repo)));
			process.env.PATH = P_GO_PNPM;
			process.env.PATH = P_GO; // 前端工具链「消失」：探测结果会话内缓存（gate-toolchain-health「探测结果会话内稳定」）→ 不重判、不短路
			const n2 = execs.length;
			await handlers.turn_end(CHAT, ctx);
			check('I2 探测结果会话内稳定：pnpm 从 PATH 消失也不重判 / 不短路（零 toolchain-down）；执行前解析不到 pnpm → 按环境故障处理（exe-unresolved 落账，不执行、不重跑、不计粘性）',
				!polRows(repo).some((r) => r.reasonCode === 'toolchain-down') && execs.slice(n2).filter((e) => e.cmd === 'pnpm').length === 0
				&& gccRows(repo, 'exe-unresolved').length === 1 && gccRows(repo, 'exe-unresolved')[0].target === 'eslint', J([polRows(repo), execs.slice(n2).map((e) => e.cmd)]));
			process.env.PATH = P_GO_PNPM; // 工具链回来：eslint 的粘性不被环境故障消解 → 纯对话回合照跑 pnpm
			const n3 = execs.length;
			await handlers.turn_end(CHAT, ctx);
			check('I2 环境故障不动粘性：PATH 恢复后纯对话回合重跑 pnpm（eslint 粘性仍在），exe-unresolved 账本与 steer 仍各一条',
				execs.slice(n3).filter((e) => e.cmd === 'pnpm').length === 1 && gccRows(repo, 'exe-unresolved').length === 1
				&& messages.filter(({ m }) => m.customType === 'quality-gate-config-notice' && m.content.includes('[eslint] 本轮未执行') && !m.content.includes('（本机）') && !m.content.includes('（wsl环境）')).length === 1, J([polRows(repo), execs.slice(n3).map((e) => e.cmd)]));
		});

		/* ---- I4 禁用前端清该侧全部，后端粘性保留（身份变化按侧清） ---- */
		await withPath(P_GO_PNPM, async () => {
			const repo = mkJavaRepo('qgc-i4-', { qualityGate: { sides: GATE_CFG } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'go') return VET_FAIL;
				if (cmd === 'pnpm') return LINT_FAIL;
				throw new Error(`unexpected ${cmd}`);
			});
			const ctx = mkctxQ('qgc-i4');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java\nweb/app/x.ts';
			await handlers.turn_end(EDIT, ctx);
			check('I4 前置：backend.vet 与 frontend.lint 都失败入账（ok=false）', J(gateRows(repo).filter((r) => !r.ok).map((r) => r.cmd).sort()) === J(['backend.vet', 'frontend.lint']), J(gateRows(repo)));
			write(repo, '.pi/project.json', J({ stack: { backend: { root: 'server' }, frontend: { root: null } }, qualityGate: { sides: GATE_CFG } }));
			const b = execs.length;
			const mb = messages.length;
			await handlers.turn_end(CHAT, ctx);
			const rerun = execs.slice(b).filter((e) => e.cmd !== 'git').map((e) => e.cmd);
			check('I4 spec「禁用前端清掉该侧全部粘性」：frontend.root=null 后纯对话只重跑后端（go），前端粘性已清、后端粘性保留；不再有 frontend 的 steer',
				J(rerun) === J(['go']) && !messages.slice(mb).some(({ m }) => /frontend\.lint/.test(m.content)), J([rerun, messages.slice(mb).map(({ m }) => m.content)]));
			const reload = polRows(repo).filter((r) => r.reasonCode === 'quality-gate-reloaded');
			check('I4 身份变化（前端 label 集消失）提示一次 quality-gate-reloaded（target 为侧名 frontend）；loader 对「无前端侧却声明命令」另发 invalid-quality-gate(target frontend)',
				reload.length === 1 && reload[0].target === 'frontend' && polRows(repo).some((r) => r.reasonCode === 'invalid-quality-gate' && r.target === 'frontend'), J(polRows(repo)));
		});

		/* ---- I5 requires 缺失整侧短路 + toolchain-down(target) + steer 文案含实际缺失名 + 边沿 ---- */
		await withPath(P_PNPM, async () => {
			const repo = mkJavaRepo('qgc-i5-', { qualityGate: { sides: {
				backend: { commands: [{ id: 'compile', kind: 'build', argv: ['mvn', '-B', '-DskipTests', 'compile'] }], requires: ['mvn', 'java'] },
				frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'exec', 'eslint', '.'] }] },
			} } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'pnpm') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-i5');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java\nweb/x.ts';
			await handlers.turn_end(EDIT, ctx);
			const pol = polRows(repo);
			check('I5 spec「工具链缺失整侧短路」：mvn/java 不在 PATH → 后端零执行、恰一条 toolchain-down（policy quality-gate / fail-open / target backend）、前端照常',
				!execs.some((e) => e.cmd === 'mvn') && execs.some((e) => e.cmd === 'pnpm') && pol.length === 1 && pol[0].policy === 'quality-gate' && pol[0].action === 'fail-open'
				&& pol[0].reasonCode === 'toolchain-down' && pol[0].target === 'backend', J(pol));
			check('I5 短路 steer 列出实际缺失项「mvn / java」（沿用既有 toolchain-down 文案位，不再写死 go / golangci-lint）',
				messages.some(({ m }) => m.customType === 'quality-gate-toolchain-down' && m.content.includes('缺 mvn / java') && !m.content.includes('golangci')), J(messages.map(({ m }) => m.content)));
			check('I5 短路侧零 gate.check，只有前端 ok=true 采样入账；锁已释放', gateRows(repo).every((r) => r.cmd === 'frontend.lint') && gateRows(repo).length === 1 && !lockHeld(repo), J(gateRows(repo)));
			files.v = 'server/A.java\nserver/B.java\nweb/x.ts';
			const p1 = polRows(repo).length;
			const m1 = messages.length;
			await handlers.turn_end(EDIT, ctx);
			check('I5 边沿触发：第二回合短路不重复记账不发 steer', polRows(repo).length === p1 && messages.length === m1, J(polRows(repo)));
		});

		/* ---- I6 探测与执行解析一致；mock PATH 含 cmd.exe 时配置化回合无 echo ok 预探；interop-path 拒绝提示一次 ---- */
		await withPath(P_MVN_CMD, async () => {
			const repo = mkJavaRepo('qgc-i6a-', { qualityGate: { sides: { backend: { commands: [{ id: 'compile', kind: 'build', argv: ['mvn', '-B', 'compile'] }], requires: ['mvn'] } } } });
			const files = { v: '' };
			const { handlers, execs } = setupQg(async (cmd, args) => (cmd === 'git' ? gitRouterQ(repo, files.v)(cmd, args) : { code: 0, stdout: '', stderr: '' }));
			const ctx = mkctxQ('qgc-i6a');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			check('I6 spec「探测与执行解析一致」(a)：PATH 只有 mvn.cmd 且 cmd.exe 不可达 → mvn 判不可达，整侧 toolchain-down(target backend)，零执行',
				polRows(repo).some((r) => r.reasonCode === 'toolchain-down' && r.target === 'backend') && !execs.some((e) => e.cmd !== 'git'), J(polRows(repo)));
		});
		await withPath(P_WSL, async () => {
			const repo = mkJavaRepo('qgc-i6b-', { qualityGate: { sides: { backend: { commands: [{ id: 'compile', kind: 'build', argv: ['mvn', '-B', 'compile'] }], requires: ['mvn'] } } } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => (cmd === 'git' ? gitRouterQ(repo, files.v)(cmd, args) : { code: 0, stdout: '', stderr: '' }));
			const ctx = mkctxQ('qgc-i6b');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			const gateCalls = execs.filter((e) => e.cmd !== 'git');
			check('I6 spec「探测与执行解析一致」(b)：cmd.exe 可达 → mvn.cmd 判可达（零 toolchain-down）；配置化回合不做 cmd.exe /C echo ok 预探（零 cmd.exe 调用、零 interop-down）',
				!polRows(repo).some((r) => r.reasonCode === 'toolchain-down' || r.reasonCode === 'interop-down') && !execs.some((e) => e.cmd === 'cmd.exe'), J([polRows(repo), execs.map((e) => e.cmd)]));
			check('I6 (b) 续：临时仓库不在 /mnt/<盘符>/ 下 → buildSpawn 拒绝 interop-path（path = 仓库 cwd）→ 提示一次（配置 / 环境问题，不计粘性）、不执行、不落 gate.check',
				gateCalls.length === 0 && gateRows(repo).length === 0 && messages.some(({ m }) => m.customType === 'quality-gate-config-notice' && m.content.includes('[backend.compile] 本轮被拒绝执行') && !m.content.includes('（wsl环境）') && m.content.includes(path.join(repo, 'server')) && m.content.includes('/mnt/<盘符>/')), J([messages.map(({ m }) => m.content), gateRows(repo)]));
			check('I6 (b) 续 / spec「参数含 CMD 元字符被拒绝」的落账口径（review R3）：被拒绝的 spawn 与 steer 同一边沿记一条 gate-command-config / warn / spawn-rejected（target = label），不混入 project-profile / quality-gate 账',
				gccRows(repo).length === 1 && gccRows(repo)[0].action === 'warn' && gccRows(repo)[0].reasonCode === 'spawn-rejected' && gccRows(repo)[0].target === 'backend.compile'
				&& polRows(repo).every((r) => r.policy === 'gate-command-config'), J(polRows(repo)));
			files.v = 'server/A.java\nserver/B.java';
			const n1 = messages.length;
			await handlers.turn_end(EDIT, ctx);
			check('I6 (b) 续：被拒绝的命令同会话只提示一次（第二回合不重复 steer），账本 spawn-rejected 也仍一条', messages.length === n1 && gccRows(repo, 'spawn-rejected').length === 1, J([messages.slice(n1).map(({ m }) => m.content), polRows(repo)]));
			const req = gc.checkRequires(['mvn'], { platform: 'linux', interop: true, path: P_WSL });
			const spawn = gc.buildSpawn({ argv: ['mvn', '-B', 'compile'], cwd: 'server' }, { repoRoot: '/mnt/c/work/proj', sideRoot: 'server', platform: 'linux', interop: true, resolved: req.resolved });
			check('I6 (b) 续：执行复用探测的解析结果——resolved.file 就是 checkRequires 找到的 <P_WSL>/mvn.cmd（cwd 在 /mnt 下时 interop-path 的 path 正是该文件）',
				req.missing.length === 0 && req.resolved.mvn.file === path.join(P_WSL, 'mvn.cmd') && J(spawn) === J({ rejected: 'interop-path', path: path.join(P_WSL, 'mvn.cmd') }), J({ req, spawn }));
		});

		/* ---- I7 命令集为空的侧不跑、不探测 requires、不抢锁 ---- */
		await withPath(P_GO_PNPM, async () => {
			const repo = mkJavaRepo('qgc-i7-', { qualityGate: { sides: {
				backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }] },
				frontend: { commands: [], requires: ['definitely-missing-xyz'] },
			} } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => (cmd === 'git' ? gitRouterQ(repo, files.v)(cmd, args) : { code: 0, stdout: '', stderr: '' }));
			const ctx = mkctxQ('qgc-i7');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'web/x.ts';
			await handlers.turn_end(EDIT, ctx);
			check('I7 spec「命令集为空的侧不跑门禁」：只改前端文件 → 前端零执行、不探测 requires（无 toolchain-down）、不抢锁（无 gate.lock）、零 steer、零 gate.check；后端未触发也不跑',
				execs.every((e) => e.cmd === 'git') && polRows(repo).length === 0 && messages.length === 0 && gateRows(repo).length === 0 && !lockHeld(repo), J([execs.map((e) => e.cmd), polRows(repo), gateRows(repo)]));
		});

		/* ---- I8 selector 协议：tier 过滤 / label = cmd 原文 / 失败不猜 / 预算 ---- */
		await withPath(P_GO_PNPM, async () => {
			const mkSel = (budget) => ({ qualityGate: { sides: { backend: { commands: [
				{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] },
				{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/scope.sh', args: ['--json'], tier: 'domain', ...(budget ? { budgetMs: budget } : {}) } },
			] } } } });
			const scriptOut = J({ targets: [
				{ cmd: 'go test -short ./internal/a/...', tier: 'domain', cwd: 'server' },
				{ cmd: 'pnpm lint', tier: 'frontend' },
				{ cmd: 'echo second', tier: 'domain', cwd: '.' },
			] });
			const scriptPath = (repo) => path.join(repo, 'scripts/harness/scope.sh');
			const repo = mkJavaRepo('qgc-i8-', { ...mkSel(), harness: { scripts: { from: 'package', root: 'hooks' } } });
			const st = { fail: false };
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPath(repo)) return st.fail ? { code: 1, stdout: '', stderr: 'boom' } : { code: 0, stdout: scriptOut, stderr: '' };
				if (cmd === 'bash' && args[0] === '-c') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-i8');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			const calls = execs.filter((e) => e.cmd !== 'git');
			const scriptCall = calls.find((e) => e.cmd === 'bash' && e.args[0] === scriptPath(repo));
			const targetCalls = calls.filter((e) => e.cmd === 'bash' && e.args[0] === '-c');
			check('I8 spec「按 tier 过滤执行」：脚本以 bash <repoRoot>/scripts/harness/scope.sh --json 执行（cwd 仓库根，15s）；只执行 tier domain 的两条 target（pnpm lint 不执行），各以 bash -c <cmd> 在 <repoRoot>/<cwd ?? 侧根> 执行、超时取命令级',
				scriptCall && J(scriptCall.args) === J([scriptPath(repo), '--json']) && scriptCall.opts.cwd === path.join(repo) && scriptCall.opts.timeout === 15000
				&& J(targetCalls.map((e) => [e.args[1], e.opts.cwd, e.opts.timeout])) === J([
					['go test -short ./internal/a/...', path.join(repo, 'server'), 120000],
					['echo second', path.join(repo), 120000],
				]), J(calls));
			const cmds = gateRows(repo).map((r) => r.cmd);
			check('I8 账本 $.cmd = target 的 cmd 原文；静态命令 backend.vet 在 selector 之前照常执行（顺序即声明顺序）', J(cmds) === J(['backend.vet', 'go test -short ./internal/a/...', 'echo second']), J(cmds));
			check('I8 selector 回合零 project-profile 提示（脚本成功）', !polRows(repo).some((r) => r.reasonCode === 'selector-failed'), J(polRows(repo)));
			st.fail = true;
			files.v = 'server/A.java\nserver/B.java';
			const c1 = execs.length;
			await handlers.turn_end(EDIT, ctx);
			const calls2 = execs.slice(c1).filter((e) => e.cmd !== 'git');
			const sf = polRows(repo).filter((r) => r.reasonCode === 'selector-failed');
			check('I8 spec「选择器失败不猜」：脚本退出码非零 → 该命令跳过（零 target 执行、不回落任何静态命令）、backend.vet 照常、selector-failed 提示一次（target backend.scope）',
				calls2.filter((e) => e.cmd === 'go').length === 1 && calls2.filter((e) => e.args[0] === scriptPath(repo)).length === 1 && calls2.every((e) => e.args[0] !== '-c')
				&& sf.length === 1 && sf[0].target === 'backend.scope', J([calls2.map((e) => `${e.cmd} ${e.args.join(' ')}`), polRows(repo)]));
			const repoB = mkJavaRepo('qgc-i8b-', mkSel());
			const sb = { n: 0 };
			const filesB = { v: '' };
			const b = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repoB, filesB.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPath(repoB)) { sb.n++; return { code: 0, stdout: 'not json', stderr: '' }; }
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctxB = mkctxQ('qgc-i8b');
			await b.handlers.session_start({ reason: 'new' }, ctxB);
			filesB.v = 'server/A.java';
			await b.handlers.turn_end(EDIT, ctxB);
			filesB.v = 'server/A.java\nserver/B.java';
			await b.handlers.turn_end(EDIT, ctxB);
			check('I8 输出不是合法 JSON → 同样 selector-failed（会话内只提示一次，两回合仍一条）、零 target 执行',
				sb.n === 2 && polRows(repoB).filter((r) => r.reasonCode === 'selector-failed').length === 1 && !b.execs.some((e) => e.cmd === 'bash' && e.args[0] === '-c'), J(polRows(repoB)));
			const missingRepo = mkJavaRepo('qgc-i8-missing-', mkSel(), { selectorFiles: false });
			const missingFiles = { v: '' };
			const missing = setupQg(async (cmd, args) => cmd === 'git' ? gitRouterQ(missingRepo, missingFiles.v)(cmd, args) : { code: 0, stdout: '', stderr: '' });
			const missingCtx = mkctxQ('qgc-i8-missing');
			await missing.handlers.session_start({ reason: 'new' }, missingCtx);
			missingFiles.v = 'server/A.java';
			await missing.handlers.turn_end(EDIT, missingCtx);
			missingFiles.v = 'server/A.java\nserver/B.java';
			await missing.handlers.turn_end(EDIT, missingCtx);
			const missingRows = gateRows(missingRepo);
			check('I8 selector 缺失：零 bash 和 selector gate.check，backend.vet 两回合仍运行',
				missing.execs.every((e) => e.cmd !== 'bash') && missing.execs.filter((e) => e.cmd === 'go' && e.args[0] === 'vet').length === 2
				&& missingRows.length >= 1 && missingRows.every((r) => r.cmd === 'backend.vet'), J([missing.execs, missingRows]));
			const missingWarnings = polRows(missingRepo).filter((r) => r.reasonCode === 'selector-failed');
			check('I8 selector 缺失：两回合只有一次 selector-failed 提示，零阻断消息',
				missingWarnings.length === 1 && missingWarnings[0].target === 'backend.scope' && missing.messages.length === 0, J(missingWarnings));

			const selectorOnly = mkSel();
			selectorOnly.qualityGate.sides.backend.commands.shift();
			const selectorOnlyRepo = mkJavaRepo('qgc-i8-only-', selectorOnly, { selectorFiles: false });
			const onlyFiles = { v: '' };
			const only = setupQg(async (cmd, args) => cmd === 'git' ? gitRouterQ(selectorOnlyRepo, onlyFiles.v)(cmd, args) : { code: 0, stdout: '', stderr: '' });
			const onlyCtx = mkctxQ('qgc-i8-only');
			await only.handlers.session_start({ reason: 'new' }, onlyCtx);
			onlyFiles.v = 'server/A.java';
			await only.handlers.turn_end(EDIT, onlyCtx);
			check('I8 唯一命令是缺失 selector：零执行、零 gate.check，仍提示 selector-failed',
				only.execs.every((e) => e.cmd === 'git') && gateRows(selectorOnlyRepo).length === 0
				&& polRows(selectorOnlyRepo).filter((r) => r.reasonCode === 'selector-failed').length === 1);

			const packageCfg = mkSel();
			const packageSelector = packageCfg.qualityGate.sides.backend.commands[1].selector;
			Object.assign(packageSelector, { from: 'package', script: 'scripts/harness/scope.sh' });
			const packageRepo = mkJavaRepo('qgc-i8-package-', packageCfg);
			write(packageRepo, packageSelector.script, '');
			const packageFiles = { v: '' };
			const packaged = setupQg(async (cmd, args) => cmd === 'git' ? gitRouterQ(packageRepo, packageFiles.v)(cmd, args)
				: { code: 0, stdout: cmd === 'bash' && args[0] !== '-c' ? scriptOut : '', stderr: '' });
			const packageCtx = mkctxQ('qgc-i8-package');
			await packaged.handlers.session_start({ reason: 'new' }, packageCtx);
			packageFiles.v = 'server/A.java';
			await packaged.handlers.turn_end(EDIT, packageCtx);
			check('I8 package selector：兼容来源从仓根解析，target cwd 仍依 JSON',
				packaged.execs.some((e) => e.cmd === 'bash' && e.args[0] === path.join(packageRepo, packageSelector.script) && e.opts.cwd === packageRepo)
				&& packaged.execs.some((e) => e.args[0] === '-c' && e.opts.cwd === path.join(packageRepo, 'server')),
				J(packaged.execs));

			const repoC = mkJavaRepo('qgc-i8c-', mkSel(300_000));
			const budgetTargets = [JSON.parse(scriptOut).targets[0], ...['echo second', 'echo third'].map((cmd) => ({ cmd, tier: 'domain' }))];
			const filesC = { v: '' };
			// Date.now 只在首条 target 执行时推进到 5min 之后，排除调度停顿影响。
			// 结果与调度停顿无关；假钟起点取真实 now，锁 TTL / 账本 ts 等不受影响
			const clockC = { now: 0 };
			const realNow = Date.now;
			const c = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repoC, filesC.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPath(repoC)) return { code: 0, stdout: J({ targets: budgetTargets }), stderr: '' };
				if (cmd === 'bash' && args[0] === '-c') { clockC.now += 300_001; return { code: 0, stdout: '', stderr: '' }; }
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctxC = mkctxQ('qgc-i8c');
			await c.handlers.session_start({ reason: 'new' }, ctxC);
			filesC.v = 'server/A.java';
			clockC.now = realNow();
			Date.now = () => clockC.now;
			try {
				await c.handlers.turn_end(EDIT, ctxC);
			} finally {
				Date.now = realNow;
			}
			const [first, ...skipped] = budgetTargets.map((t) => t.cmd);
			check('I8 首个 target 跨 5min 预算后，后两个未执行、不落账，warn 列全且带预算',
				J(c.execs.filter((e) => e.cmd === 'bash' && e.args[0] === '-c').map((e) => e.args[1])) === J([first])
				&& !gateRows(repoC).some((r) => skipped.includes(r.cmd)) && gateRows(repoC).some((r) => r.cmd === first && r.ms === 300_001)
				&& c.messages.some(({ m }) => skipped.every((cmd) => m.content.includes(`[${cmd}] 跳过：selector 预算已耗尽（5min）`))) && Date.now === realNow,
				J([gateRows(repoC), c.messages.map(({ m }) => m.content)]));
		});

		/* ---- I9 parser generic-path 归因 + 不发 go.mod 提示（对照 go-toolchain） ---- */
		await withPath(P_MVN, async () => {
			const run = async (prefix, sid, parser) => {
				const repo = mkJavaRepo(prefix, { qualityGate: { sides: { backend: { commands: [{ id: 'test', kind: 'test', argv: ['mvn', '-B', 'test'] }], requires: ['mvn'], parser } } } });
				const files = { v: '' };
				const s = setupQg(async (cmd, args) => {
					if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
					if (cmd === 'mvn') return { code: 1, stdout: '', stderr: '[ERROR] src/main/java/Foo.java:[12,5] cannot find symbol\nFAIL src/test/java/FooTest.java\n  FooTest.bar:12 expected\n' };
					throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
				});
				const ctx = mkctxQ(sid);
				await s.handlers.session_start({ reason: 'new' }, ctx);
				files.v = 'server/src/main/java/Foo.java';
				await s.handlers.turn_end(EDIT, ctx);
				return { repo, ...s };
			};
			const g = await run('qgc-i9g-', 'qgc-i9g', 'generic-path');
			check('I9 spec「方括号行号被归因」：generic-path 下 [ERROR] src/main/java/Foo.java:[12,5] → 归因路径经侧形态展开命中 <backend.root>/src/main/java/Foo.java → ownership mine（$.cmd backend.test）',
				gateRows(g.repo).length === 1 && gateRows(g.repo)[0].cmd === 'backend.test' && gateRows(g.repo)[0].ownership === 'mine', J(gateRows(g.repo)));
			check('I9 spec「非 Go 输出不触发 go.mod 提示」：generic-path 下 FAIL src/test/java/FooTest.java 不读 go.mod、无 go-mod-missing（临时仓库本就无 go.mod）',
				!polRows(g.repo).some((r) => r.reasonCode === 'go-mod-missing'), J(polRows(g.repo)));
			const l = await run('qgc-i9l-', 'qgc-i9l', 'go-toolchain');
			check('I9 对照：同输出在显式 go-toolchain 下走 Go 包锚点读 go.mod → 发一次 go-mod-missing，且路径解析不出（P=∅）→ 一条 attribution-degraded（差异点只在按侧传入的 parser）',
				polRows(l.repo).filter((r) => r.reasonCode === 'go-mod-missing').length === 1 && polRows(l.repo).filter((r) => r.reasonCode === 'attribution-degraded').length === 1
				&& !polRows(g.repo).some((r) => r.reasonCode === 'attribution-degraded'), J([polRows(l.repo), gateRows(l.repo)]));
		});

		/* ---- I10 守卫 adapter off → 入口放行、无 policy.decision、无提示（test-scope-guard bundle） ---- */
		{
			const repo = mkrepo('qgc-i10-');
			mkpi(repo);
			const drive = async (cfg, sid) => {
				write(repo, '.pi/project.json', cfg);
				const handlers = {};
				const notes = [];
				tsg.default({
					on: (e, h) => { handlers[e] = h; },
					exec: async () => ({ stdout: `${repo}\n` }),
					sendMessage: () => {},
				});
				const ctx = { cwd: repo, signal: undefined, sessionManager: { getSessionId: () => sid }, ui: { notify: (m, t) => notes.push([m, t]) } };
				const res = await handlers.tool_call({ toolName: 'bash', input: { command: `cd ${repo}/server && go test ./...` } }, ctx);
				return { res, notes };
			};
			const off = await drive(J({ stack: { backend: { root: 'server' } }, testScopeGuard: { adapter: 'off' } }), 'qgc-i10-off');
			check('I10 spec「守卫关闭」：adapter off + `cd <backend.root> && go test ./...` → 放行（无 block）、无 policy.decision（full-go-test）、无 notify',
				off.res === undefined && off.notes.length === 0 && !polRows(repo).some((r) => r.reasonCode === 'full-go-test'), J([off.res, off.notes, polRows(repo)]));
			const dflt = await drive(J({ stack: { backend: { root: 'server' } }, testScopeGuard: { adapter: 'go-test' } }), 'qgc-i10-go');
			check('I10 spec「守卫缺省不变」：adapter go-test 同一命令 → soft 提醒（warning）+ 一条 full-go-test（warn），不 block',
				dflt.res === undefined && dflt.notes.length === 1 && dflt.notes[0][1] === 'warning' && polRows(repo).filter((r) => r.reasonCode === 'full-go-test').length === 1, J([dflt.res, dflt.notes, polRows(repo)]));
			const none = await drive(J({ stack: { backend: { root: 'server' } } }), 'qgc-i10-none');
			check('I10 无 testScopeGuard 节：adapter 缺省 go-test，行为与显式 go-test 相同（再一条 full-go-test）', none.res === undefined && none.notes.length === 1 && polRows(repo).filter((r) => r.reasonCode === 'full-go-test').length === 2);
		}

		/* ---- I11 整节非法视同缺失：先配置化再切到非法 → 该侧身份变化 quality-gate-reloaded，旧粘性清空；之后零命令 ---- */
		await withPath(P_GO, async () => {
			const vetOnly = { stack: { backend: { root: 'server' }, frontend: { root: 'web' } }, qualityGate: { sides: { backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }] } } } };
			const repo = mkJavaRepo('qgc-i11-', vetOnly);
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'go') return VET_FAIL;
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-i11');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			check('I11 前置：配置化回合（直接参数 go vet）失败入账 backend.vet', gateRows(repo).some((r) => r.cmd === 'backend.vet' && r.ok === false) && execs.some((e) => e.cmd === 'go'), J(gateRows(repo)));
			write(repo, '.pi/project.json', J({ ...vetOnly, qualityGate: 'str' }));
			const b = execs.length;
			const gb = gateRows(repo).length;
			const mb = messages.length;
			files.v = 'server/A.java\nserver/B.java\nweb/x.ts\nserver/a.go'; // 改两侧与旧 .go 触发路径：都不得触发任何命令
			await handlers.turn_end(EDIT, ctx);
			check('I11 spec「整节非法视同缺失」：qualityGate 为字符串 → 两侧零命令（非 git 执行 0 次）、零 gate.check 新增、零 steer、无 gate.lock；invalid-quality-gate 提示一次（target qualityGate）且不发 missing-quality-gate',
				execs.slice(b).every((e) => e.cmd === 'git') && gateRows(repo).length === gb && messages.length === mb && !lockHeld(repo)
				&& polRows(repo).filter((r) => r.reasonCode === 'invalid-quality-gate' && r.target === 'qualityGate').length === 1
				&& !polRows(repo).some((r) => r.reasonCode === 'missing-quality-gate'), J([execs.slice(b).map((e) => e.cmd), polRows(repo)]));
			check('I11 身份变化：backend 侧生效配置清空 → 提示一次 quality-gate-reloaded（target backend）',
				polRows(repo).some((r) => r.reasonCode === 'quality-gate-reloaded' && r.target === 'backend'), J(polRows(repo)));
			write(repo, '.pi/project.json', J(vetOnly)); // 配置恢复
			const b2 = execs.length;
			await handlers.turn_end(CHAT, ctx);
			check('I11 配置恢复后旧粘性不复活：纯对话回合零命令（粘性已随身份变化清空）', execs.slice(b2).every((e) => e.cmd === 'git'), J(execs.slice(b2).map((e) => e.cmd)));
		});

		/* ---- I12 节缺失 = 无自动门禁：零命令零探测零记账零锁 + missing-quality-gate 提示一次 ---- */
		await withPath(P_GO_PNPM, async () => {
			const repo = mkJavaRepo('qgc-i12-', {});
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const sid = 'qgc-i12';
			const ctx = mkctxQ(sid);
			need('./.hlog.cjs').logEvent(repo, { kind: 'stage.set', sessionId: sid, change: 'qgc-edit-owner',
				payload: { stage: 'implement', stageFamily: 'implementation', boundChange: 'qgc-edit-owner', source: 'skill' } });
			await handlers.session_start({ reason: 'new' }, ctx);
			const lockPath = path.join(repo, '.pi', 'harness', 'gate.lock');
			const open = fs.openSync;
			let lockAttempts = 0;
			fs.openSync = (file, ...args) => {
				if (file === lockPath) lockAttempts++;
				return open(file, ...args);
			};
			try {
				for (const rel of ['server/a.go', 'server/b.go']) {
					write(repo, rel, 'package smoke\n');
					files.v += `${rel}\n`;
					await handlers.turn_end({ toolResults: [{ toolName: 'write' }] }, ctx);
				}
			} finally {
				fs.openSync = open;
			}
			const edits = q(repo, `SELECT payload FROM events WHERE kind='edit.map' AND session_id='${sid}' ORDER BY id`).map(({ payload }) => JSON.parse(payload).paths);
			check('I12 无门禁的两次 Go 写入各记一个 edit.map 快照，始终不碰门禁锁',
				J(edits) === J([['server/a.go'], ['server/a.go', 'server/b.go']]) && lockAttempts === 0, J({ edits, lockAttempts }));
			files.v += 'server/A.java\nweb/x.ts\nweb/app/x.ts';
			await handlers.turn_end(EDIT, ctx);
			check('I12 spec「节缺失时无自动门禁」：无 qualityGate 节 → 改两侧文件后零命令（非 git 执行 0 次）、零 gate.check、零 toolchain-down、零 steer、无 gate.lock（工具链虽全在 PATH 也零探测）',
				execs.every((e) => e.cmd === 'git') && gateRows(repo).length === 0 && !polRows(repo).some((r) => r.reasonCode === 'toolchain-down')
				&& messages.length === 0 && !lockHeld(repo), J([execs.map((e) => e.cmd), gateRows(repo), polRows(repo)]));
			const miss = ppRows(repo, 'missing-quality-gate');
			check('I12 missing-quality-gate 提示恰好一次（policy project-profile / warn），且无 quality-gate-reloaded / invalid-quality-gate',
				miss.length === 1 && miss[0].sessionId === 'qgc-i12' && miss[0].payload.action === 'warn'
				&& !polRows(repo).some((r) => ['quality-gate-reloaded', 'invalid-quality-gate'].includes(r.reasonCode)), J(polRows(repo)));
			files.v = 'server/B.java\nweb/y.ts';
			await handlers.turn_end(EDIT, ctx);
			check('I12 第二回合仍零命令零记账，提示不重复（会话内一次）', execs.every((e) => e.cmd === 'git') && gateRows(repo).length === 0 && ppRows(repo, 'missing-quality-gate').length === 1, J(polRows(repo)));
		});

		/* ---- I13：真实原文仅 present 时核对；所有执行断言始终使用同形夹具 ---- */
		await withPath(P_GO_LINT_PNPM, async () => {
			const sourceLabel = consumer.state === 'present' ? '真实 .pi/project.json 原文' : '消费方配置夹具（consumer-config: absent）';
			const rawConfig = consumer.state === 'present' ? JSON.parse(consumer.raw) : I13_CONFIG_FIXTURE;
			check(`I13 前置：${sourceLabel} 含 qualityGate（后端 golangci-lint / go vet / go build / domain-test，前端 pnpm lint；parser go-toolchain；GOMAXPROCS=2）`,
				rawConfig.qualityGate?.sides?.backend?.commands?.map((c) => c.label ?? c.id).join() === 'golangci-lint,go vet,go build,domain-test'
				&& rawConfig.qualityGate.sides.frontend.commands[0].label === 'pnpm lint'
				&& rawConfig.qualityGate.sides.backend.parser === 'go-toolchain' && rawConfig.qualityGate.sides.frontend.parser === 'go-toolchain'
				&& rawConfig.qualityGate.sides.backend.env?.GOMAXPROCS === '2', J(rawConfig.qualityGate));
			const mkSyntRepo = (prefix) => {
				const root = mkrepo(prefix);
				mkpi(root);
				write(root, '.pi/project.json', JSON.stringify(I13_CONFIG_FIXTURE));
				write(root, 'backend-go/go.mod', 'module fixture-backend\n');
				write(root, 'backend-go/.golangci.yml', 'version: "2"\n');
				write(root, 'backend-go/a.go', 'package a\n');
				write(root, 'scripts/harness/change-scope.sh', '');
				write(root, 'front/x.md', '# x\n');
				write(root, 'front/app/x.ts', 'export {}\n');
				return root;
			};
			const selectorOut = J({ targets: [{ cmd: 'go test -short ./internal/topicgraph/...', tier: 'domain', cwd: 'backend-go' }] });
			const scopeScript = (repo) => path.join(repo, 'scripts/harness/change-scope.sh');
			const mkRouter = (repo, files) => async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'bash' && args[0] === scopeScript(repo)) return { code: 0, stdout: selectorOut, stderr: '' };
				if (cmd === 'bash' && args[0] === '-c') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'env' || cmd === 'pnpm') return { code: 0, stdout: '0 issues.', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			};
			const desc = (e) => (e.cmd === 'env' ? `env ${e.args.join(' ')}` : `${e.cmd} ${e.args.join(' ')}`);
			{
				const repo = mkSyntRepo('qgc-i13a-');
				const files = { v: '' };
				const { handlers, execs, messages } = setupQg(mkRouter(repo, files));
				const ctx = mkctxQ('qgc-i13a');
				await handlers.session_start({ reason: 'new' }, ctx);
				files.v = 'backend-go/go.mod\nbackend-go/.golangci.yml\nfront/x.md';
				await handlers.turn_end(EDIT, ctx);
				check('I13 spec「触发范围由配置决定」（FixtureProject 真实配置）：改 backend-go/go.mod / .golangci.yml 与 front/x.md → 后端不触发（includeSuffixes .go）、前端不触发（excludeSuffixes .md）：零命令、零 gate.check',
					execs.every((e) => e.cmd === 'git') && gateRows(repo).length === 0, J([execs.map(desc), gateRows(repo)]));
				files.v = 'backend-go/go.mod\nbackend-go/.golangci.yml\nfront/x.md\nbackend-go/a.go';
				await handlers.turn_end(EDIT, ctx);
				const gateExecs = execs.filter((e) => e.cmd !== 'git');
				check('I13 改 .go 触发后端：lint → vet → build → selector 四条按序执行（env GOMAXPROCS=2 直接参数，cwd <repo>/backend-go；selector 脚本 bash <repo>/scripts/harness/change-scope.sh --json → target env GOMAXPROCS=2 bash -c），前端未触发（零 pnpm），全绿零 steer',
					J(gateExecs.map(desc)) === J([
						'env GOMAXPROCS=2 golangci-lint run --allow-parallel-runners --concurrency=2 ./...',
						'env GOMAXPROCS=2 go vet ./...',
						'env GOMAXPROCS=2 go build ./...',
						`bash ${scopeScript(repo)} --json`,
						'env GOMAXPROCS=2 bash -c go test -short ./internal/topicgraph/...',
					]) && gateExecs.filter((e) => e.cmd === 'env').every((e) => e.opts.cwd === path.join(repo, 'backend-go'))
					&& gateExecs.find((e) => e.cmd === 'bash').opts.cwd === repo && messages.length === 0, J([gateExecs.map(desc), gateExecs.map((e) => e.opts?.cwd)]));
			}
			{
				const repo = mkSyntRepo('qgc-i13b-');
				const files = { v: '' };
				const { handlers } = setupQg(mkRouter(repo, files));
				const ctx = mkctxQ('qgc-i13b');
				await handlers.session_start({ reason: 'new' }, ctx);
				files.v = 'backend-go/a.go\nfront/app/x.ts';
				await handlers.turn_end(EDIT, ctx);
				const rows = gateRows(repo);
				check('I13 迁移等价（账本层）：FixtureProject 真实配置一回合 $.cmd 依次为 golangci-lint / go vet / go build / domain cmd 原文 / pnpm lint（五个旧 label 保名，gate-status.sh 按 $.cmd 分区不断档）',
					J(rows.map((r) => r.cmd)) === J(['golangci-lint', 'go vet', 'go build', 'go test -short ./internal/topicgraph/...', 'pnpm lint']), J(rows));
				check('I13 payload 字段集不变：cmd / phase / ok / ms / diag（ok=true 时 null）/ flip（首绿锚点），无 label / code / out / cwd / side / kind；账本零 policy.decision',
					rows.length === 5 && rows.every((r) => Object.keys(r).every((k) => PAYLOAD_KEYS.includes(k)) && r.phase === 'turn_end' && r.ok === true && r.diag === null && r.flip === true && typeof r.ms === 'number')
					&& polRows(repo).length === 0, J([rows, polRows(repo)]));
			}
		});

		/* ---- R2 spec「只改 requires 也使缓存失效」		/* ---- R2 spec「只改 requires 也使缓存失效」：侧身份 = 生效配置的稳定序列化，不只比 label 集 ---- */
		await withPath(P_GO, async () => {
			const repo = mkJavaRepo('qgc-r2-', {});
			const writeCfg = (requires) => write(repo, '.pi/project.json', J({ stack: { backend: { root: 'server' }, frontend: { root: 'web' } },
				qualityGate: { sides: { backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }], ...(requires ? { requires } : {}) } } } }));
			writeCfg(null);
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => (cmd === 'git' ? gitRouterQ(repo, files.v)(cmd, args) : { code: 0, stdout: '', stderr: '' }));
			const ctx = mkctxQ('qgc-r2');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			check('R2 回合 1：requires 空 → go vet 执行一次、零 policy.decision（无探测）', execs.filter((e) => e.cmd === 'go').length === 1 && polRows(repo).length === 0, J([execs.map((e) => e.cmd), polRows(repo)]));
			writeCfg(['nopeexe']); // 只加 requires：label 集不变，文件 size 变 → loader 重读
			const b = execs.length;
			const mb = messages.length;
			files.v = 'server/B.java';
			await handlers.turn_end(EDIT, ctx);
			const pol = polRows(repo);
			check('R2 spec「只改 requires 也使缓存失效」：只加 requires:[nopeexe] → 下一回合 quality-gate-reloaded(target backend) 恰一次 + toolchain-down(target backend) 恰一次（steer 列出缺 nopeexe）、零命令执行（不沿用改动前的探测缓存）',
				pol.filter((r) => r.reasonCode === 'quality-gate-reloaded' && r.target === 'backend').length === 1 && pol.filter((r) => r.reasonCode === 'toolchain-down' && r.target === 'backend').length === 1
				&& execs.slice(b).every((e) => e.cmd === 'git') && messages.slice(mb).some(({ m }) => m.customType === 'quality-gate-toolchain-down' && m.content.includes('缺 nopeexe')), J([pol, execs.slice(b).map((e) => e.cmd)]));
			files.v = 'server/B.java\nserver/src/main/java/Foo.java';
			await handlers.turn_end(EDIT, ctx);
			check('R2 回合 3（配置不变）：不重复 reload / 不重复 toolchain-down（边沿触发），仍零命令执行', J(polRows(repo)) === J(pol) && execs.slice(b).every((e) => e.cmd === 'git'), J([polRows(repo), execs.slice(b).map((e) => e.cmd)]));
		});

		/* ---- R1 spec「可执行文件解析失败按环境故障」：预解析失败 = 环境故障（不执行 / 不落 gate.check / 不计粘性 / 提示一次 + 落账） ---- */
		await withPath(P_GO, async () => {
			const repo = mkJavaRepo('qgc-r1-', { qualityGate: { sides: { backend: { commands: [
				{ id: 'missing', kind: 'vet', argv: ['definitely-missing-bin', 'x'] },
				{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] },
			] } } } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-r1');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			const notices = messages.filter(({ m }) => m.customType === 'quality-gate-config-notice');
			check('R1 spec「可执行文件解析失败按环境故障」：argv:["definitely-missing-bin","x"] 且无 requires → 不执行（零该名字调用）、账本无 backend.missing 的 gate.check、不计粘性（无 quality-gate-failure steer）；同侧其余 go vet 照常执行',
				!execs.some((e) => e.cmd === 'definitely-missing-bin') && !gateRows(repo).some((r) => r.cmd === 'backend.missing') && gateRows(repo).some((r) => r.cmd === 'backend.vet' && r.ok === true)
				&& !messages.some(({ m }) => m.customType === 'quality-gate-failure'), J([execs.map((e) => e.cmd), gateRows(repo), messages.map(({ m }) => m.content)]));
			check('R1 提示一次为环境问题（quality-gate-config-notice 含 [backend.missing] 本轮未执行 + 「环境问题」+ 修 PATH 建议），与 steer 同边沿落账一条 gate-command-config / warn / exe-unresolved / target backend.missing',
				notices.length === 1 && notices[0].m.content.includes('[backend.missing] 本轮未执行') && !notices[0].m.content.includes('（本机）') && notices[0].m.content.includes('环境问题') && notices[0].m.content.includes('PATH')
				&& gccRows(repo).length === 1 && gccRows(repo)[0].action === 'warn' && gccRows(repo)[0].reasonCode === 'exe-unresolved' && gccRows(repo)[0].target === 'backend.missing', J([notices.map(({ m }) => m.content), polRows(repo)]));
			const b = execs.length;
			const mb = messages.length;
			await handlers.turn_end(CHAT, ctx);
			check('R1 无粘性：下一回合纯对话不唤醒后端（零命令执行）、不重复 steer、exe-unresolved 账本仍一条',
				execs.slice(b).every((e) => e.cmd === 'git') && messages.length === mb && gccRows(repo, 'exe-unresolved').length === 1, J([execs.slice(b).map((e) => e.cmd), polRows(repo)]));
		});
		await withPath(P_GO, async () => {
			// 带路径分隔符的 argv[0]：以 spawn cwd 为基准判「存在且可执行」
			const repo = mkJavaRepo('qgc-r1b-', { qualityGate: { sides: { backend: { commands: [
				{ id: 'ok', kind: 'vet', argv: ['./scripts/go.sh', 'vet'] },
				{ id: 'noexec', kind: 'vet', argv: ['./scripts/noexec.sh', 'vet'] },
				{ id: 'gone', kind: 'vet', argv: ['./scripts/gone.sh', 'vet'] },
			] } } } });
			write(repo, 'server/scripts/go.sh', '#!/bin/sh\n', 0o755);
			write(repo, 'server/scripts/noexec.sh', '#!/bin/sh\n'); // 存在但不可执行
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === './scripts/go.sh') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-r1b');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			const sh = execs.filter((e) => e.cmd === './scripts/go.sh');
			const unresolved = gccRows(repo, 'exe-unresolved').map((r) => r.target).sort();
			check('R1 ./scripts/go.sh 形态：存在且可执行 → 以 argv[0] 直接参数执行（cwd = <repo>/server）；存在但不可执行（noexec.sh）/ 不存在（gone.sh）→ 不执行、不落 gate.check、各一条 exe-unresolved（target 为 label）+ 各一条 steer',
				sh.length === 1 && J(sh[0].args) === J(['vet']) && sh[0].opts.cwd === path.join(repo, 'server') && gateRows(repo).map((r) => r.cmd).join() === 'backend.ok'
				&& J(unresolved) === J(['backend.gone', 'backend.noexec']) && messages.filter(({ m }) => m.customType === 'quality-gate-config-notice').length === 2, J([execs.map((e) => e.cmd), gateRows(repo), polRows(repo)]));
		});
		await withPath(P_GO, async () => {
			// 兑底：预解析通过但执行结果含 spawn … ENOENT（解析后文件被删的窗口期）→ 归因环境故障
			const repo = mkJavaRepo('qgc-r1c-', { qualityGate: { sides: { backend: { commands: [{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] }] } } } });
			const files = { v: '' };
			const { handlers, messages, execs } = setupQg(async (cmd, args) => (cmd === 'git' ? gitRouterQ(repo, files.v)(cmd, args) : { code: 1, stdout: '', stderr: 'spawn go ENOENT' }));
			const ctx = mkctxQ('qgc-r1c');
			await handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await handlers.turn_end(EDIT, ctx);
			const rows = gateRows(repo);
			check('R1 兑底：执行结果含 spawn go ENOENT → 归因环境故障（quality-gate-env-failure「工具链环境问题」），gate.check 照记 ok=false 但无 ownership、不进粘性（无 quality-gate-failure）',
				rows.length === 1 && rows[0].ok === false && rows[0].ownership === undefined && !messages.some(({ m }) => m.customType === 'quality-gate-failure')
				&& messages.some(({ m }) => m.customType === 'quality-gate-env-failure' && m.content.includes('工具链环境问题')), J([rows, messages.map(({ m }) => m.content)]));
			const b = execs.length;
			await handlers.turn_end(CHAT, ctx);
			check('R1 兑底：spawn ENOENT 不进粘性（下一回合纯对话零命令执行）', execs.slice(b).every((e) => e.cmd === 'git'), J(execs.slice(b).map((e) => e.cmd)));
		});

		const linkTools = (dir, names) => {
			for (const name of names) {
				const source = REAL_PATH.split(path.delimiter).map((p) => path.join(p, name)).find((p) => fs.existsSync(p));
				if (!source) throw new Error(`missing smoke executable: ${name}`);
				fs.symlinkSync(path.resolve(source), path.join(dir, name));
			}
		};
		const realExec = (cmd, args, cwd, timeout) => new Promise((resolve) => {
			execFile(cmd, args, { cwd, timeout, env: { PATH: process.env.PATH, LC_ALL: 'C.UTF-8' } }, (error, stdout, stderr) => {
				const code = error?.signal ? 128 + os.constants.signals[error.signal] : (typeof error?.code === 'number' ? error.code : error ? 1 : 0);
				resolve({ code, stdout, stderr: error?.code === 'ENOENT' ? error.message : stderr, killed: error?.killed === true });
			});
		});
		for (const interop of [false, true]) {
			const route = interop ? 'interop-direct' : 'native-env';
			const bin = mktmp('qgc-missing-path-');
			if (interop) write(bin, 'cmd.exe', '#!/bin/sh\nexit 0\n', 0o755);
			else fs.symlinkSync('/usr/bin/env', path.join(bin, 'env')); // 真 coreutils，避开 PATH 中的同名 wrapper
			const tool = 'audit-tool';
			write(bin, tool, '#!/bin/sh\nexit 0\n', 0o755);
			const repo = mkJavaRepo('qgc-tool-race-', { qualityGate: { sides: { backend: {
				...(interop ? {} : { env: { GOMAXPROCS: '2' } }), requires: [tool],
				commands: [{ id: 'audit', kind: 'lint', argv: [tool] }],
			} } } });
			await withPath(bin, async () => {
				let files = '';
				const expected = interop ? tool : 'env';
				const s = setupQg(async (cmd, args, opts) => {
					if (cmd === 'git') return gitRouterQ(repo, files)(cmd, args);
					if (cmd !== expected) throw new Error(`unexpected ${cmd}`);
					// 删除只能发生在门禁完成 requires 和 argv[0] 解析之后。
					fs.rmSync(path.join(bin, tool), { force: true });
					return realExec(cmd, args, opts.cwd, opts.timeout);
				});
				const ctx = mkctxQ(`qgc-tool-${route}`);
				await s.handlers.session_start({ reason: 'new' }, ctx);
				files = 'server/A.java';
				await s.handlers.turn_end(EDIT, ctx);
				const [row, ...extra] = gateRows(repo);
				const diag = interop ? /^spawn audit-tool ENOENT$/m : /^env: .*audit-tool.*: No such file or directory$/m;
				check(`R1 ${route} 真进程工具缺失：gate.check 诊断保留、无 ownership`, row?.ok === false && extra.length === 0
					&& !Object.hasOwn(row, 'ownership') && diag.test(row.diag), J(gateRows(repo)));
				check(`R1 ${route} 只走本机环境 steer，不分级`, s.messages.length === 1 && s.messages[0].m.customType === 'quality-gate-env-failure'
					&& s.messages[0].m.content.includes('[backend.audit（本机）]') && !s.messages[0].m.content.includes('[中间态]'), J(s.messages));
				const before = s.execs.length;
				await s.handlers.turn_end(CHAT, ctx);
				check(`R1 ${route} 下一纯对话回合零重跑`, s.execs.slice(before).every((e) => e.cmd === 'git') && gateRows(repo).length === 1);
			});
		}

		/* ---- R4 目标超时、用户中止、进程自行退出 143 ---- */
		{
			const bin = mktmp('qgc-timeout-path-');
			linkTools(bin, ['bash', 'sleep']);
			for (const mode of ['timeout', 'abort', 'target-exit', 'selector-exit']) {
				const repo = mkJavaRepo('qgc-target-stop-', { qualityGate: { sides: { backend: { commands: [
					{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/scope.sh', tier: 'domain' } },
				] } } } });
				await withPath(bin, async () => {
					let files = '';
					let result;
					const controller = new AbortController();
					const target = mode === 'target-exit' ? 'exit 143' : 'exec sleep 1';
					const s = setupQg(async (cmd, args, opts) => {
						if (cmd === 'git') return gitRouterQ(repo, files)(cmd, args);
						if (cmd !== 'bash') throw new Error(`unexpected ${cmd}`);
						if (args[0] !== '-c') return mode === 'selector-exit' ? { code: 143, killed: false, stdout: '', stderr: '' }
							: { code: 0, stdout: J({ targets: [{ cmd: target, tier: 'domain' }] }), stderr: '' };
						if (mode === 'abort') {
							controller.abort();
							return { code: 143, killed: true, stdout: '', stderr: '' };
						}
						result = await realExec(cmd, args, opts.cwd, mode === 'timeout' ? 35 : opts.timeout);
						return result;
					});
					const ctx = { ...mkctxQ(`qgc-target-${mode}`), signal: controller.signal };
					await s.handlers.session_start({ reason: 'new' }, ctx);
					files = 'server/A.java';
					await s.handlers.turn_end(EDIT, ctx);
					const rows = gateRows(repo);
					if (mode === 'timeout') {
						check('R4 真 sleep 被 35ms timeout 终止：只给补跑 warn、零 gate.check、零归属裁决', result?.killed && result.code === 143
							&& rows.length === 0 && polRows(repo).length === 0 && s.messages.length === 1
							&& s.messages[0].m.content.includes('[exec sleep 1] 超时未完成（约 120s），请手动补跑') && !s.messages[0].m.content.includes('[中间态]'), J({ result, rows, messages: s.messages }));
						const before = s.execs.length;
						await s.handlers.turn_end(CHAT, ctx);
						check('R4 target 超时后下一纯对话回合零重跑', s.execs.slice(before).every((e) => e.cmd === 'git') && gateRows(repo).length === 0);
					} else if (mode === 'abort') {
						check('R4 target abort 静默，不落账', controller.signal.aborted && !rows.length && !polRows(repo).length && !s.messages.length);
					} else if (mode === 'target-exit') {
						check('R4 target 自行退出 143 仍走代码失败', result?.code === 143 && result.killed === false && rows.length === 1
							&& rows[0].ok === false && Object.hasOwn(rows[0], 'ownership') && s.messages.some(({ m }) => m.content.includes('[中间态]')));
					} else {
						check('R4 selector 自行退出 143 仍记 selector-failed，零 target 执行', polRows(repo).filter((r) => r.reasonCode === 'selector-failed').length === 1
							&& !rows.length && !s.execs.some((e) => e.cmd === 'bash' && e.args[0] === '-c'));
					}
				});
			}
		}

		/* ---- R9 spec「target 撞名被拒绝」/ R7 spec「选择器被中止不记失败」/ target 继承侧 env ---- */
		await withPath(P_GO_PNPM, async () => {
			const selCfg = (env) => ({ qualityGate: { sides: { backend: { ...(env ? { env } : {}), commands: [
				{ id: 'vet', kind: 'vet', argv: ['go', 'vet', './...'] },
				{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/scope.sh', tier: 'domain' } },
			] } } } });
			const scriptPathR = (repo) => path.join(repo, 'scripts/harness/scope.sh');
			// R9：target cmd 与同侧静态 label 相同 → 拒绝该 target，其余 target 照常
			const repo9 = mkJavaRepo('qgc-r9-', selCfg());
			const files9 = { v: '' };
			const s9 = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo9, files9.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPathR(repo9)) return { code: 0, stdout: J({ targets: [{ cmd: 'backend.vet', tier: 'domain' }, { cmd: 'echo ok', tier: 'domain' }] }), stderr: '' };
				if (cmd === 'bash' && args[0] === '-c') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx9 = mkctxQ('qgc-r9');
			await s9.handlers.session_start({ reason: 'new' }, ctx9);
			files9.v = 'server/A.java';
			await s9.handlers.turn_end(EDIT, ctx9);
			const tCalls = s9.execs.filter((e) => e.cmd === 'bash' && e.args[0] === '-c').map((e) => e.args[1]);
			check('R9 spec「target 撞名被拒绝」：target cmd = 同侧静态 label backend.vet → 该 target 不执行、不落 gate.check（backend.vet 恰一条 = 静态命令）；其余 target（echo ok）照常执行',
				J(tCalls) === J(['echo ok']) && gateRows(repo9).filter((r) => r.cmd === 'backend.vet').length === 1 && gateRows(repo9).some((r) => r.cmd === 'echo ok'), J([tCalls, gateRows(repo9)]));
			check('R9 撞名提示一次（quality-gate-config-notice 含 backend.vet 与「label 重名」）+ 落账 gate-command-config / gate-label-collision / target backend.vet',
				s9.messages.filter(({ m }) => m.customType === 'quality-gate-config-notice' && m.content.includes('backend.vet') && m.content.includes('label 重名')).length === 1
				&& gccRows(repo9).length === 1 && gccRows(repo9)[0].reasonCode === 'gate-label-collision' && gccRows(repo9)[0].target === 'backend.vet', J([s9.messages.map(({ m }) => m.content), polRows(repo9)]));
			files9.v = 'server/B.java';
			const m9 = s9.messages.length;
			await s9.handlers.turn_end(EDIT, ctx9);
			check('R9 同会话只提示一次、账本仍一条（第二回合脚本再输出同名 target 也不重复）', s9.messages.length === m9 && gccRows(repo9).length === 1, J([s9.messages.slice(m9).map(({ m }) => m.content), polRows(repo9)]));
			// R7：selector 脚本被中止（pi.exec 以 killed=true / code 143 返回）→ 静默跳过，不记 selector-failed、不提示
			const repo7 = mkJavaRepo('qgc-r7-', selCfg());
			const files7 = { v: '' };
			const s7 = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo7, files7.v)(cmd, args);
				if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPathR(repo7)) return { code: 143, stdout: '', stderr: '', killed: true };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx7 = mkctxQ('qgc-r7');
			await s7.handlers.session_start({ reason: 'new' }, ctx7);
			files7.v = 'server/A.java';
			await s7.handlers.turn_end(EDIT, ctx7);
			check('R7 spec「选择器被中止不记失败」：selector 脚本以 143（killed）退出 → 跳过该命令（零 target 执行）、零 selector-failed、零 steer；静态 backend.vet 照常',
				!s7.execs.some((e) => e.cmd === 'bash' && e.args[0] === '-c') && !polRows(repo7).some((r) => r.reasonCode === 'selector-failed') && s7.messages.length === 0
				&& gateRows(repo7).map((r) => r.cmd).join() === 'backend.vet', J([s7.execs.map((e) => `${e.cmd} ${e.args.join(' ')}`), polRows(repo7), s7.messages.map(({ m }) => m.content)]));
			// target 继承侧 env（spec「选择器 JSON 协议」）
			const repo4 = mkJavaRepo('qgc-r4-', selCfg({ GOMAXPROCS: '2' }));
			const files4 = { v: '' };
			const s4 = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo4, files4.v)(cmd, args);
				if (cmd === 'env') return { code: 0, stdout: '', stderr: '' };
				if (cmd === 'bash' && args[0] === scriptPathR(repo4)) return { code: 0, stdout: J({ targets: [{ cmd: 'go test -short ./internal/a/...', tier: 'domain', cwd: 'server' }] }), stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx4 = mkctxQ('qgc-r4');
			await s4.handlers.session_start({ reason: 'new' }, ctx4);
			files4.v = 'server/A.java';
			await s4.handlers.turn_end(EDIT, ctx4);
			const envCalls = s4.execs.filter((e) => e.cmd === 'env');
			check('target 继承侧 env：侧 env {GOMAXPROCS:"2"} 时 target 以 exec("env", ["GOMAXPROCS=2","bash","-c",<cmd>]) 执行，cwd = <repoRoot>/<cwd>；静态命令同样 env 前缀；selector 脚本本身不带 env；账本 $.cmd = cmd 原文',
				J(envCalls.map((e) => [e.args, e.opts.cwd])) === J([
					[['GOMAXPROCS=2', 'go', 'vet', './...'], path.join(repo4, 'server')],
					[['GOMAXPROCS=2', 'bash', '-c', 'go test -short ./internal/a/...'], path.join(repo4, 'server')],
				]) && s4.execs.some((e) => e.cmd === 'bash' && e.args[0] === scriptPathR(repo4)) && gateRows(repo4).map((r) => r.cmd).join() === 'backend.vet,go test -short ./internal/a/...', J([envCalls, gateRows(repo4)]));
		});

		/* ---- I3 侧路由登记表（纯函数 routeStickySides）：按 label → 侧登记表路由 + 未知 label 不唤醒 ---- */
		{
			const registry = new Map([['backend.compile', 'backend'], ['frontend.lint', 'frontend']]);
			const syntReg = new Map([['golangci-lint', 'backend'], ['go vet', 'backend'], ['go build', 'backend'], ['go test -short ./internal/x/...', 'backend'], ['pnpm lint', 'frontend']]);
			const synt = qgate.routeStickySides(['golangci-lint', 'go vet', 'go build', 'go test -short ./internal/x/...', 'pnpm lint'], syntReg);
			check('I3 FixtureProject 五个旧 label：按登记表路由 backend=true（含 domain cmd）、frontend=true（pnpm lint）、无 unknown',
				synt.backend && synt.frontend && J(synt.unknown) === J([]), J(synt));
			const cfg = qgate.routeStickySides(['frontend.lint', 'bogus', 'backend.compile'], registry);
			check('I3 spec「未知 label 不唤醒」：配置化按登记表路由，登记表没有的 bogus 归 unknown（调用方丢弃 + 提示一次），不唤醒任何侧',
				cfg.backend && cfg.frontend && J(cfg.unknown) === J(['bogus']), J(cfg));
			check('I3 配置化：前端 label 失败不映射到后端（按登记表，不按「不是某个 label」推断侧）',
				J(qgate.routeStickySides(['frontend.lint'], registry)) === J({ backend: false, frontend: true, unknown: [] }));
		}
		/* ---- shortCircuit 接线（spec gate-command-config「同侧命令短路」四 Scenario；migrate design D2）---- */
		await withPath(P_GO_LINT_PNPM, async () => {
			const scriptOut2 = J({ targets: [
				{ cmd: 'go test -short ./internal/a/...', tier: 'domain', cwd: 'server' },
				{ cmd: 'go test -short ./internal/b/...', tier: 'domain', cwd: 'server' },
			] });
			const scriptPathSC = (repo) => path.join(repo, 'scripts/harness/scope.sh');
			const SC = { onOutputIncludes: ['typechecking error'], scope: 'rest-of-side' };
			const scCfg = (lintSc, selectorSc) => ({ qualityGate: { sides: { backend: { commands: [
				{ id: 'lint', kind: 'lint', label: 'golangci-lint', argv: ['golangci-lint', 'run', './...'], ...(lintSc ? { shortCircuit: lintSc } : {}) },
				{ id: 'vet', kind: 'vet', label: 'go vet', argv: ['go', 'vet', './...'] },
				{ id: 'build', kind: 'build', label: 'go build', argv: ['go', 'build', './...'] },
				{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/scope.sh', tier: 'domain' }, ...(selectorSc ? { shortCircuit: selectorSc } : {}) },
			] } } } });
			/** 驱动：lint 可控输出；其余静态命令全绿；selector 脚本输出 scriptOut2；target 结果可控 */
			const drive = async (repo, sid, lintResult, targetResults = {}) => {
				const files = { v: '' };
				const s = setupQg(async (cmd, args) => {
					if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
					if (cmd === 'go') return { code: 0, stdout: '', stderr: '' };
					if (cmd === 'golangci-lint') return lintResult;
					if (cmd === 'bash' && args[0] === scriptPathSC(repo)) return { code: 0, stdout: scriptOut2, stderr: '' };
					if (cmd === 'bash' && args[0] === '-c') return targetResults[args[1]] ?? { code: 0, stdout: '', stderr: '' };
					throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
				});
				const ctx = mkctxQ(sid);
				await s.handlers.session_start({ reason: 'new' }, ctx);
				files.v = 'server/A.java';
				await s.handlers.turn_end(EDIT, ctx);
				return { ...s, ctx, repo };
			};
			const gateCmdsOf = (repo) => gateRows(repo).map((r) => r.cmd);
			const nonGit = (s) => s.execs.filter((e) => e.cmd !== 'git').map((e) => e.cmd);
			// SC1 spec「lint 编译错误短路同侧」
			const r1 = await drive(mkJavaRepo('qgc-sc1-', scCfg(SC)), 'qgc-sc1', { code: 1, stdout: 'server/A.java:1:1: expected declaration, found package: typechecking error\n', stderr: '' });
			check('SC1 spec「lint 编译错误短路同侧」：lint 非零且输出含 typechecking error → 本回合 vet / build / selector 脚本均不执行（非 git 执行恰 1 次）、账本仅 1 条 gate.check（golangci-lint ok=false）、无 selector-failed、无 quality-gate-config-notice',
				J(nonGit(r1)) === J(['golangci-lint']) && J(gateCmdsOf(r1.repo)) === J(['golangci-lint'])
				&& !polRows(r1.repo).some((r) => r.reasonCode === 'selector-failed') && r1.messages.filter(({ m }) => m.customType === 'quality-gate-config-notice').length === 0,
				J([r1.execs.map((e) => `${e.cmd} ${e.args.join(' ')}`), gateRows(r1.repo), polRows(r1.repo)]));
			check('SC1 短路不提示跳过：failure steer 只含 lint 失败块（全文无「跳过」字样）；锁已释放',
				r1.messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('[golangci-lint（本机）] exit 1'))
				&& !r1.messages.some(({ m }) => m.content.includes('跳过')) && !lockHeld(r1.repo), J(r1.messages.map(({ m }) => m.content)));
			await r1.handlers.turn_end(CHAT, r1.ctx);
			check('SC1 spec「短路只在本回合生效」：下回合（纯对话，lint 粘性）重新从 lint 开始 → lint 重跑 1 次并再次短路（vet / build / selector 零执行），账本 golangci-lint 累计 2 条',
				J(nonGit(r1)) === J(['golangci-lint', 'golangci-lint']) && gateRows(r1.repo).filter((r) => r.cmd === 'golangci-lint').length === 2, J([nonGit(r1), gateCmdsOf(r1.repo)]));
			// SC3 spec「普通 lint 失败不短路」
			const r3 = await drive(mkJavaRepo('qgc-sc3-', scCfg(SC)), 'qgc-sc3', { code: 1, stdout: 'server/A.java:1:1: unused-variable\n', stderr: '' });
			check('SC3 spec「普通 lint 失败不短路」：声明了 shortCircuit 的 lint 非零但输出未命中 → vet / build / selector 脚本与 2 条 target 照常执行（非 git 执行 6 次），账本 lint 失败 1 条 + 其余四个 label 首次成功锚点各 1 条 = 5 条',
				J(nonGit(r3)) === J(['golangci-lint', 'go', 'go', 'bash', 'bash', 'bash'])
				&& J(gateRows(r3.repo).map((r) => [r.cmd, r.ok])) === J([
					['golangci-lint', false], ['go vet', true], ['go build', true], ['go test -short ./internal/a/...', true], ['go test -short ./internal/b/...', true],
				]), J([nonGit(r3), gateRows(r3.repo)]));
			// SC4 spec「selector 的 target 失败不短路后续目标」
			const r4 = await drive(mkJavaRepo('qgc-sc4-', scCfg(null, SC)), 'qgc-sc4', { code: 0, stdout: '0 issues.\n', stderr: '' }, {
				'go test -short ./internal/a/...': { code: 1, stdout: 'server/A.java:1:1: typechecking error\n', stderr: '' },
			});
			check('SC4 spec「selector 的 target 失败不短路后续目标」：selector 命令声明 shortCircuit，首条 target 非零且输出命中 → target 不继承：第二条 target 照常执行；lint / vet / build 在 selector 之前照常；账本首条 target ok=false、次条 ok=true',
				J(nonGit(r4)) === J(['golangci-lint', 'go', 'go', 'bash', 'bash', 'bash'])
				&& J(gateRows(r4.repo).filter((r) => r.cmd.startsWith('go test')).map((r) => [r.cmd, r.ok])) === J([['go test -short ./internal/a/...', false], ['go test -short ./internal/b/...', true]])
				&& !polRows(r4.repo).some((r) => r.reasonCode === 'selector-failed'), J([nonGit(r4), gateRows(r4.repo), polRows(r4.repo)]));
			const newline = { onOutputIncludes: ['\n'], scope: 'rest-of-side' };
			const empty = await drive(mkJavaRepo('qgc-sc-empty-', scCfg(newline)), 'qgc-sc-empty', { code: 143, killed: true, stdout: '', stderr: '' });
			const printed = await drive(mkJavaRepo('qgc-sc-printed-', scCfg(newline)), 'qgc-sc-printed', { code: 143, killed: true, stdout: '', stderr: '\n' });
			check('R7 同为信号终止：双流皆空不短路，真实 stderr 换行则短路', nonGit(empty).length === 6
				&& J(nonGit(printed)) === J(['golangci-lint']) && J(gateCmdsOf(printed.repo)) === J(['golangci-lint']));
			// 「另一侧不受影响」：后端 lint 短路时前端 lint 照常
			const repo5 = mkJavaRepo('qgc-sc5-', { qualityGate: { sides: { backend: scCfg(SC).qualityGate.sides.backend, frontend: GATE_CFG.frontend } } });
			const r5 = await (async () => {
				const files = { v: '' };
				const s = setupQg(async (cmd, args) => {
					if (cmd === 'git') return gitRouterQ(repo5, files.v)(cmd, args);
					if (cmd === 'golangci-lint') return { code: 1, stdout: 'server/A.java:1:1: typechecking error\n', stderr: '' };
					if (cmd === 'pnpm') return { code: 0, stdout: '', stderr: '' };
					throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
				});
				const ctx = mkctxQ('qgc-sc5');
				await s.handlers.session_start({ reason: 'new' }, ctx);
				files.v = 'server/A.java\nweb/x.ts';
				await s.handlers.turn_end(EDIT, ctx);
				return s;
			})();
			check('shortCircuit「另一侧不受影响」：后端 lint 短路（vet / build / selector 零执行）时前端 pnpm lint 照常执行并入账（golangci-lint ok=false + frontend.lint ok=true）',
				J(nonGit(r5)) === J(['golangci-lint', 'pnpm']) && J(gateRows(repo5).map((r) => [r.cmd, r.ok])) === J([['golangci-lint', false], ['frontend.lint', true]]), J([nonGit(r5), gateRows(repo5)]));
		});
		// SC2 spec「Maven 编译失败也可短路」（PATH 只含 mvn：短路不依赖 Go 工具链）
		await withPath(P_MVN, async () => {
			const repo = mkJavaRepo('qgc-sc2-', { qualityGate: { sides: { backend: { commands: [
				{ id: 'compile', kind: 'build', argv: ['mvn', '-B', '-DskipTests', 'compile'], shortCircuit: { onOutputIncludes: ['COMPILATION ERROR'], scope: 'rest-of-side' } },
				{ id: 'test', kind: 'test', argv: ['mvn', '-B', 'test'] },
				{ id: 'scope', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/scope.sh', tier: 'domain' } },
			] } } } });
			const files = { v: '' };
			const s = setupQg(async (cmd, args) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'mvn' && args.includes('compile')) return { code: 1, stdout: '', stderr: '[ERROR] COMPILATION ERROR :\n[ERROR] /x/Foo.java:[1,1] class, interface, or enum expected\n' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-sc2');
			await s.handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'server/A.java';
			await s.handlers.turn_end(EDIT, ctx);
			check('SC2 spec「Maven 编译失败也可短路」：mvn compile 声明 COMPILATION ERROR 短路 → 后续 mvn test 与 selector 均不执行（非 git 执行恰 1 次）、账本仅 backend.compile 一条 ok=false、无 selector-failed；短路不依赖 Go 工具链',
				J(s.execs.filter((e) => e.cmd !== 'git').map((e) => `${e.cmd} ${e.args.join(' ')}`)) === J(['mvn -B -DskipTests compile'])
				&& J(gateRows(repo).map((r) => [r.cmd, r.ok])) === J([['backend.compile', false]]) && !polRows(repo).some((r) => r.reasonCode === 'selector-failed'),
				J([s.execs.map((e) => `${e.cmd} ${e.args.join(' ')}`), gateRows(repo), polRows(repo)]));
		});

		/* ---- change-scope.sh --json 协议（migrate design D5 / spec change-scope-gate「机器可读输出」+「quality-gate 消费」）：targets+cwd 真脚本 → parseSelectorTargets → 执行 cwd ---- */
		{
			const scriptRel = 'scripts/harness/change-scope.sh';
			const scriptSrc = fs.readFileSync(path.resolve(__dirname, '../../../scripts/harness/change-scope.sh'), 'utf8'); // 本仓脚本，拷进临时仓跑
			const root = mkrepo('qgc-scope-');
			write(root, scriptRel, scriptSrc, 0o755);
			write(root, 'scripts/harness/lib/config.sh', fs.readFileSync(path.resolve(__dirname, '../../../scripts/harness/lib/config.sh'), 'utf8'), 0o755); // 本仓配置依赖
			// 脚本现在按 stack 根判定 tier→cwd（externalize-harness-hooks 6.1：缺侧不猜目录），
			// 所以临时仓必须像真实仓一样声明 stack。
			write(root, '.pi/project.json', J({ stack: { backend: { root: 'backend-go' }, frontend: { root: 'front' } } }));
			write(root, 'backend-go/internal/topicgraph/x.go', 'package topicgraph\n');
			write(root, 'backend-go/internal/platform/p/y.go', 'package p\n');
			write(root, 'front/app/Foo.vue', '<template/>\n');
			write(root, 'README.md', '# x\n');
			const run = spawnSync('bash', [path.join(root, scriptRel), '--json'], { cwd: root, encoding: 'utf8' });
			const parsed = JSON.parse(run.stdout);
			check('change-scope.sh --json：真实脚本在临时仓输出合法 JSON，键恰为 base / paths / targets / notices（无 testTargets 别名）；targets 每项带 cwd（domain/platform/skeleton → backend-go，frontend → front）；.md / scripts / .pi 不产生目标',
				run.status === 0 && parsed.base === 'HEAD'
				&& ['backend-go/internal/topicgraph/x.go', 'backend-go/internal/platform/p/y.go', 'front/app/Foo.vue'].every((f) => parsed.paths.includes(f))
				&& J(parsed.targets.map((t) => [t.cmd, t.tier, t.cwd])) === J([
					['go test -short ./internal/topicgraph/...', 'domain', 'backend-go'],
					['go vet ./...', 'platform', 'backend-go'],
					['pnpm lint', 'frontend', 'front'],
				])
				&& J(Object.keys(parsed).sort()) === J(['base', 'notices', 'paths', 'targets']) && Array.isArray(parsed.notices) && parsed.notices.length >= 1, J([run.status, run.stdout, run.stderr]));
			const sel = gc.parseSelectorTargets(run.stdout, 'domain');
			check('spec change-scope-gate「quality-gate 消费」：parseSelectorTargets(out, "domain") 可解析，targets 含 {"cmd":"go test -short ./internal/topicgraph/...","tier":"domain","cwd":"backend-go"}（platform / frontend 档被 tier 过滤）',
				sel !== null && J(sel.targets) === J([{ cmd: 'go test -short ./internal/topicgraph/...', cwd: 'backend-go' }]), J(sel));
			const ts = gc.buildTargetSpawn(sel.targets[0], null, { repoRoot: '/repo', sideRoot: 'backend-go', platform: 'linux' });
			const tf = gc.buildTargetSpawn(gc.parseSelectorTargets(run.stdout, 'frontend').targets[0], null, { repoRoot: '/repo', sideRoot: 'backend-go', platform: 'linux' });
			check('target cwd 被采用：buildTargetSpawn 的 cwd = <repoRoot>/<target.cwd>（优先于声明 selector 的侧根）——frontend 档 target 即使声明在 backend 侧也在 <repoRoot>/front 执行',
				J(ts) === J({ file: 'bash', args: ['-c', 'go test -short ./internal/topicgraph/...'], cwd: '/repo/backend-go', timeoutMs: 120000, route: { kind: 'direct', host: 'native' } })
				&& J(tf) === J({ file: 'bash', args: ['-c', 'pnpm lint'], cwd: '/repo/front', timeoutMs: 120000, route: { kind: 'direct', host: 'native' } }), J([ts, tf]));
			// 接线：mock exec 对 selector 脚本真跑（脚本内用真 git 读临时仓）→ 引擎在 <repoRoot>/<cwd> 执行 target
			const repo = mkrepo('qgc-scope2-');
			mkpi(repo);
			write(repo, '.pi/project.json', J({ stack: { backend: { root: 'backend-go' }, frontend: { root: null } }, qualityGate: { sides: { backend: { commands: [
				{ id: 'domain-test', kind: 'test', selector: { adapter: 'json-script', script: scriptRel, args: ['--json'], tier: 'domain' } },
			] } } } }));
			write(repo, scriptRel, scriptSrc, 0o755);
			write(repo, 'scripts/harness/lib/config.sh', fs.readFileSync(path.resolve(__dirname, '../../../scripts/harness/lib/config.sh'), 'utf8'), 0o755);
			write(repo, 'backend-go/internal/topicgraph/x.go', 'package topicgraph\n');
			const files = { v: '' };
			const s = setupQg(async (cmd, args, opts) => {
				if (cmd === 'git') return gitRouterQ(repo, files.v)(cmd, args);
				if (cmd === 'bash' && args[0] === path.join(repo, scriptRel)) {
					const r = spawnSync('bash', [args[0], ...args.slice(1)], { cwd: opts?.cwd, encoding: 'utf8' });
					return { code: r.status, stdout: r.stdout, stderr: r.stderr };
				}
				if (cmd === 'bash' && args[0] === '-c') return { code: 0, stdout: '', stderr: '' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			const ctx = mkctxQ('qgc-scope2');
			await s.handlers.session_start({ reason: 'new' }, ctx);
			files.v = 'backend-go/internal/topicgraph/x.go';
			await s.handlers.turn_end(EDIT, ctx);
			const tcall = s.execs.find((e) => e.cmd === 'bash' && e.args[0] === '-c');
			check('接线：selector 真跑 change-scope.sh --json（协议 targets+cwd）→ 引擎执行 target bash -c "go test -short ./internal/topicgraph/..." 于 cwd=<repo>/backend-go，账本 $.cmd = cmd 原文；selector-failed 零',
				!!tcall && tcall.args[1] === 'go test -short ./internal/topicgraph/...' && tcall.opts.cwd === path.join(repo, 'backend-go')
				&& gateRows(repo).map((r) => r.cmd).join() === 'go test -short ./internal/topicgraph/...' && !polRows(repo).some((r) => r.reasonCode === 'selector-failed'),
				J([s.execs.map((e) => `${e.cmd} ${e.args.join(' ')}`), gateRows(repo), polRows(repo)]));
		}
		check('I 接线段：真实 PATH 已还原', process.env.PATH === REAL_PATH, process.env.PATH);
	}

	/* ============================================================
	 * 真实账本护栏
	 * ============================================================ */
	section('真实账本护栏');
	{
		const after = countReal();
		check('真实账本 .pi/harness/events.db 的 policy.decision 行数跑前跑后不变（只读方式计数）',
			realBefore.n === after.n && realBefore.maxId === after.maxId, `before=${J(realBefore)} after=${J(after)}`);
	}
} catch (e) {
	console.error('FAIL', e);
	process.exitCode = 1;
} finally {
	for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
}

let fail = 0;
for (const [, ok] of checks) if (!ok) fail++;
console.log(fail ? `\n${fail} 项失败` : `\nSMOKE OK（${checks.length} 项断言全绿）`);
if (fail || process.exitCode) process.exitCode = 1;
})();

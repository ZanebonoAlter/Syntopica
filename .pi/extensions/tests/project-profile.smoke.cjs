// project-profile smoke（externalize-project-profile design D7 / tasks 3.2 + 3.3）：
// 只覆盖本 change 的新语义——spec harness-project-profile 的 10 个 Scenario 逐段固化 + 3.3 新旧
// 忽略判定对账（真实仓库、只读）+ 补遗接线（tasks 2.7 / 2.8 / 2.9）。现有 smoke 的断言一字不改，
// 零行为变化由它们保证（3.1）；本文件不重复断言旧语义，只在新语义处给出证据。
// 消费的 bundle（run-harness-smoke.sh 先产出）：.pprof.cjs(lib/project-profile) .emap.cjs(lib/edit-map)
// .fcls.cjs(lib/failure-classify) .uig.cjs(lib/ui-design-gate) .stage.cjs(lib/stage)
// .tsg.cjs(test-scope-guard) .sgate.cjs(spec-gate) .qgateb.cjs(quality-gate)。
// 纪律：所有会话账本落临时目录（cwd / repoRoot 都是 /tmp 下的 fixture）；真实仓库只做只读判定
// （git check-ignore / 读配置），不传 sessionId、不落账；收尾核对真实账本 policy.decision 行数不变。
// 断言失败 exit 1。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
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
/** 断言即时打印（按 Scenario 分段可读），同时计入收尾汇总；detail 只在失败时输出 */
const check = (name, ok, detail) => {
	checks.push([name, ok]);
	console.log(`${ok ? '✅' : '❌'} ${name}`);
	if (!ok && detail !== undefined) console.log(`   ↳ ${name}: ${detail}`);
};
const section = (title) => console.log(`\n—— Scenario: ${title} ——`);

/* ---------- fixture / 账本 helpers ---------- */
const tmps = [];
const REAL_PATH = process.env.PATH ?? '';
const mktmp = (prefix) => {
	const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
	tmps.push(d);
	return d;
};
const git = (cwd, args, input) =>
	spawnSync('git', args, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
const mkrepo = (prefix) => {
	const root = mktmp(prefix);
	git(root, ['init', '-q']);
	return root;
};
const write = (root, rel, content) => {
	const p = path.join(root, rel);
	fs.mkdirSync(path.dirname(p), { recursive: true });
	fs.writeFileSync(p, content);
};
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
/** 账本根有 `.pi/` 目录，loader 的一次性提示才会落账（仓库无 .pi 只去重不落账——loader 既有纪律） */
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
const emap = need('./.emap.cjs');
const fcls = need('./.fcls.cjs');
const uig = need('./.uig.cjs');
const stage = need('./.stage.cjs');
const tsg = need('./.tsg.cjs');
const sgMod = need('./.sgate.cjs');
const qualityGate = need('./.qgateb.cjs').default;

/* ---------- 消费方配置与真实账本护栏（只读） ---------- */
const consumer = findConsumerConfig();
console.log(`consumer-config: ${consumer.state}${consumer.state === 'present' ? ` (${consumer.repoRoot})` : '（使用夹具，不跳过断言）'}`);
const REAL_REPO = consumer.repoRoot;
const realLedger = REAL_REPO ? path.join(REAL_REPO, '.pi', 'harness', 'events.db') : null;
const countReal = () => {
	if (!REAL_REPO || !fs.existsSync(realLedger)) return -1;
	const db = new DatabaseSync(realLedger, { readOnly: true });
	try {
		return db
			.prepare("SELECT COUNT(*) AS n, MAX(id) AS maxId FROM events WHERE kind='policy.decision'")
			.get();
	} finally {
		db.close();
	}
};
const realBefore = countReal();

(async () => {
try {
	/* ============================================================
	 * Scenario: 配置文件缺失时按无布局处理
	 * ============================================================ */
	section('配置文件缺失时按无布局处理');
	{
		const root = mkrepo('pp-missing-');
		mkpi(root);
		write(root, '.gitignore', 'dist/\nbackend-go/frontend/\n'); // 与真实仓库同形：前端静态产物由 .gitignore 覆盖
		write(root, 'backend-go/a.go', 'package x\n');
		write(root, 'backend-go/go.mod', 'module fixture-backend\n');
		write(root, 'dist/a.js', 'x');
		const p1 = pp.getProjectProfile(root, 'pp-s1');
		check('缺省 profile：两侧根均为 null（不猜 backend-go / front），source=default',
			p1.backendRoot === null && p1.frontendRoot === null && Array.isArray(p1.ignorePaths)
			&& p1.ignorePaths.length === 0 && p1.source === 'default', JSON.stringify(p1));
		check('内置缺省常量：两侧根均为 null、ignorePaths 为空', pp.PROJECT_PROFILE_DEFAULTS.backendRoot === null
			&& pp.PROJECT_PROFILE_DEFAULTS.frontendRoot === null && pp.PROJECT_PROFILE_DEFAULTS.ignorePaths.length === 0);
		p1.ignorePaths.push('mutated-by-caller');
		check('返回值与缓存隔离（调用方改 ignorePaths 不污染下次读取）',
			pp.getProjectProfile(root, 'pp-s1').ignorePaths.length === 0);
		check('会话内收到一次 missing-file 提示（policy=project-profile）',
			ppRows(root, 'missing-file').length === 1 && ppRows(root, 'missing-file')[0].sessionId === 'pp-s1',
			JSON.stringify(ppRows(root, 'missing-file')));
		pp.getProjectProfile(root, 'pp-s1');
		check('同会话再读不重复提示', ppRows(root, 'missing-file').length === 1);
		pp.getProjectProfile(root, 'pp-s1b');
		check('新会话各提示一次（去重按 sessionId）', ppRows(root, 'missing-file').length === 2);
		// 无侧根不改 edit-map 的 Git 忽略语义；其余依赖侧根的消费方整体跳过。
		check('edit-map：无侧根时仍按 gitignore 判定（backend-go/frontend/ 为产物、普通源码不是）',
			emap.isToolManagedPath('backend-go/frontend/index.html', root) === true
			&& emap.isToolManagedPath('src/a.go', root) === false);
		check('test-scope-guard：无后端根时 go test ./... 不判 full',
			tsg.classifyTestRun('cd backend-go && go test ./...', root, root, 'pp-s1c') !== 'full');
		check('failure-classify：无后端根时跳过包锚点归一（不猜 backend-go）',
			JSON.stringify(fcls.extractFailurePaths('# fixture-backend/internal/foo\n', { repoRoot: root })) === '[]');
		check('ui-design-gate：无前端侧时前端路径不命中',
			uig.scanImpactMismatch('none', '改 front/app/x.vue', '', null, null) === null);
	}

	/* ============================================================
	 * Scenario: 非法取值视同缺失
	 * ============================================================ */
	section('非法取值视同缺失');
	{
		const cases = [
			['../elsewhere（含 ..）', '{"stack":{"backend":{"root":"../elsewhere"}}}', 'invalid-backend-root'],
			['/abs/path（绝对路径）', '{"stack":{"backend":{"root":"/abs/path"}}}', 'invalid-backend-root'],
			['stack 非对象', '{"stack":"str"}', 'invalid-stack'],
			['frontend.root 非法类型', '{"stack":{"frontend":{"root":42}}}', 'invalid-frontend-root'],
			['ignorePaths 非数组', '{"ignorePaths":"x"}', 'invalid-ignore-paths'],
		];
		for (const [i, [label, json, reason]] of cases.entries()) {
			const root = mkrepo('pp-invalid-');
			mkpi(root);
			write(root, '.pi/project.json', json);
			const sid = `pp-s2-${i}`; // 去重按 sessionId+reasonCode：同码用例各用独立会话，才能观察到「恰一次」
			let p = null;
			let threw = false;
			try { p = pp.getProjectProfile(root, sid); } catch { threw = true; }
			// 每个用例只含一个非法字段，其余字段缺省 → 两侧根均为 null，source 仍是 file（文件读到了）
			check(`${label}：非法字段按无该侧处理（两侧 null / []），不抛异常`, !threw && p !== null
				&& p.backendRoot === null && p.frontendRoot === null && p.ignorePaths.length === 0 && p.source === 'file',
				threw ? 'threw' : JSON.stringify(p));
			check(`${label}：提示恰一次（${reason}）`, ppRows(root, reason).length === 1, JSON.stringify(policyRows(root)));
			pp.getProjectProfile(root, sid);
			check(`${label}：再读不重复提示`, ppRows(root, reason).length === 1);
		}
		// JSON 非法：整份视同缺失
		const bad = mkrepo('pp-badjson-');
		mkpi(bad);
		write(bad, '.pi/project.json', '{not json');
		let pb = null;
		let threwB = false;
		try { pb = pp.getProjectProfile(bad, 'pp-s2'); } catch { threwB = true; }
		check('JSON 非法：整份视同缺失（两侧 null、source=default、不抛）', !threwB && pb.source === 'default'
			&& pb.backendRoot === null && pb.frontendRoot === null, JSON.stringify(pb));
		check('JSON 非法：提示 invalid-json 恰一次', ppRows(bad, 'invalid-json').length === 1);
		// 其他键（可推导事实）出现即忽略并提示
		const unk = mkrepo('pp-unknown-');
		mkpi(unk);
		write(unk, '.pi/project.json', '{"stack":{"backend":{"root":"server"}},"module":"declared-mod","schema":"x-ui"}');
		const pu = pp.getProjectProfile(unk, 'pp-s2');
		check('出现可推导键（module / schema）被忽略：profile 不含该字段', pu.backendRoot === 'server' && !('module' in pu) && !('schema' in pu));
		check('可推导键出现提示一次（unknown-key，target 只含键名）', ppRows(unk, 'unknown-key').length === 1
			&& ppRows(unk, 'unknown-key')[0].payload.target === 'module,schema', JSON.stringify(ppRows(unk, 'unknown-key')));
	}

	section('忽略路径逐元素校验');
	{
		const root = mktmp('pp-ignore-validation-');
		write(root, '.pi/project.json', JSON.stringify({ ignorePaths: ['/cache', '../outside', 17, 'ok/'] }));
		const p = pp.getProjectProfile(root, 'pp-ignore-validation');
		pp.getProjectProfile(root, 'pp-ignore-validation');
		check('只保留合法的 ok 前缀', JSON.stringify(p.ignorePaths) === '["ok"]', JSON.stringify(p));
		check('非法元素合计只提示一次', ppRows(root, 'invalid-ignore-paths').length === 1);
	}

	section('目录名含 CMD 元字符');
	{
		const root = mktmp('pp-cmd-path-');
		write(root, '.pi/project.json', JSON.stringify({ stack: { backend: { root: 'x&y' }, frontend: { root: ' x' } } }));
		const p = pp.getProjectProfile(root, 'pp-cmd-path');
		pp.getProjectProfile(root, 'pp-cmd-path');
		check('CMD 元字符和空白的栈目录均按无该侧处理并按类提示一次',
			p.backendRoot === null && p.frontendRoot === null
			&& ppRows(root, 'invalid-backend-root').length === 1 && ppRows(root, 'invalid-frontend-root').length === 1, JSON.stringify(p));
	}

	/* ============================================================
	 * Scenario: 无前端项目不触发前端门禁
	 * ============================================================ */
	section('无前端项目不触发前端门禁');
	{
		for (const [label, v] of [['null', 'null'], ['空串', '""']]) {
			const root = mkrepo('pp-nofront-');
			mkpi(root);
			write(root, '.pi/project.json', `{"stack":{"frontend":{"root":${v}}}}`);
			const p = pp.getProjectProfile(root, 'pp-s3');
			check(`frontend.root=${label} → frontendRoot=null`, p.frontendRoot === null && p.source === 'file', JSON.stringify(p));
			check(`frontend.root=${label}：不产生任何布局类提示（空值是合法语义，不是缺失；fixture 无 qualityGate 的 missing-quality-gate 与本断言无关）`,
				policyRows(root).filter((r) => r.payload.reasonCode !== 'missing-quality-gate').length === 0, JSON.stringify(policyRows(root)));
		}
		check('ui-design-gate：无前端侧时前端路径前缀恒不命中（声明 none 的反向质询不触发）',
			uig.scanImpactMismatch('none', '改 front/app/x.vue 与 web/app/y.vue', '', null, null) === null
			&& typeof uig.scanImpactMismatch('none', '改 front/app/x.vue', '', null, 'front') === 'string');
		const legacyTool = (frontendRoot) => uig.decideUiToolGate({
			schema: 'legacy-schema', workflowSchema: 'fixture-ui', frontendRoot,
			proposalText: null, tasksMd: null, uiDesignText: null, designMd: null, changeDirFiles: [],
			stageFamily: 'implementation', boundChange: 'c', tool: { kind: 'mutation', targetPath: 'front/app/x.vue' },
		});
		check('ui-design-gate：legacy + 改前端文件——有前端侧 warn-legacy，无前端侧静默放行',
			legacyTool('front').action === 'warn-legacy' && legacyTool(null).action === 'allow' && legacyTool(null).silent === true,
			JSON.stringify([legacyTool('front').action, legacyTool(null).action]));
		// quality-gate 前端触发判定（扩展闭包内，无纯函数出口）：mock pi 驱动 turn_end，A/B 对照
		// （命令集来自配置：fixture 写只含前端 lint 的 qualityGate，eslint 以 pnpm 直接参数执行——migrate-gate-to-config）
		const GATE_FRONT = { qualityGate: { sides: { frontend: { commands: [{ id: 'lint', kind: 'lint', argv: ['pnpm', 'exec', 'eslint', '.'] }] } } } };
		const fakePnpm = mktmp('pp-fakepnpm-');
		fs.writeFileSync(path.join(fakePnpm, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		const mkq = (root) => {
			write(root, 'backend-go/go.mod', 'module fixture-backend\n');
			write(root, 'front/app/x.ts', 'export {}\n');
			fs.mkdirSync(path.join(root, 'backend-go'), { recursive: true });
		};
		const runQ = async (root, files) => {
			const handlers = {};
			const execCalls = [];
			let cur = '';
			const router = async (cmd, args) => {
				if (cmd === 'git') {
					if (args[0] === 'diff') return { code: 0, stdout: '', stderr: '' };
					if (args[0] === 'ls-files') return { code: 0, stdout: cur, stderr: '' };
					if (args[0] === 'rev-parse') return { code: 0, stdout: root, stderr: '' };
				}
				if (cmd === 'pnpm') return { code: 0, stdout: '', stderr: '' }; // 前端 lint 直接参数全绿
				throw new Error(`unexpected: ${cmd} ${args.join(' ')}`);
			};
			qualityGate({
				on: (e, h) => { handlers[e] = h; },
				exec: async (cmd, args, opts) => { execCalls.push({ cmd: `${cmd} ${args.join(' ')}`, opts }); return router(cmd, args); },
				sendMessage: () => {},
			});
			const ctx = { signal: undefined, sessionManager: { getSessionId: () => 'pp-q' } };
			await handlers.session_start({ reason: 'new' }, ctx);
			cur = files;
			await handlers.turn_end({ toolResults: [{ toolName: 'edit' }] }, ctx);
			return execCalls;
		};
		process.env.PATH = fakePnpm; // 仅 pnpm 可达：前端命令可解析即执行（本段只配前端命令，后端不探测）
		try {
			const withFront = mkrepo('pp-q-front-');
			mkpi(withFront);
			write(withFront, '.pi/project.json', JSON.stringify({ stack: { backend: { root: 'backend-go' }, frontend: { root: 'front' } }, ...GATE_FRONT }));
			mkq(withFront);
			const a = await runQ(withFront, 'front/app/x.ts');
			check('quality-gate 对照组（有前端侧、仅前端文件变更）→ 派发前端命令（pnpm exec eslint . 直接参数，cwd=<repo>/front）',
				a.some((x) => x.cmd.includes('eslint') && x.opts && x.opts.cwd === path.join(withFront, 'front')), JSON.stringify(a));
			const noFront = mkrepo('pp-q-nofront-');
			mkpi(noFront);
			write(noFront, '.pi/project.json', JSON.stringify({ stack: { frontend: { root: null } }, ...GATE_FRONT }));
			mkq(noFront);
			const b = await runQ(noFront, 'front/app/x.ts');
			check('quality-gate：frontend.root=null 且编辑了前端路径下文件 → 前端触发判定 false，零 pnpm/eslint 派发',
				!b.some((x) => /pnpm|eslint/.test(x.cmd)), JSON.stringify(b.map((x) => x.cmd)));
			const webRoot = mkrepo('pp-q-web-');
			mkpi(webRoot);
			write(webRoot, '.pi/project.json', JSON.stringify({ stack: { frontend: { root: 'web' } }, ...GATE_FRONT }));
			write(webRoot, 'backend-go/go.mod', 'module fixture-backend\n');
			fs.mkdirSync(path.join(webRoot, 'backend-go'), { recursive: true });
			write(webRoot, 'web/app/x.ts', 'export {}\n');
			const c = await runQ(webRoot, 'web/app/x.ts');
			check('quality-gate：自定义前端根 web → 在 <repo>/web 下派发 eslint（2.1 补遗：cwd 不再写死 front）',
				c.some((x) => x.cmd.includes('eslint') && x.opts && x.opts.cwd === path.join(webRoot, 'web')), JSON.stringify(c));
			section('相对目录写法被规范化');
			const root = mktmp('pp-normalized-');
			write(root, '.pi/project.json', JSON.stringify({ stack: { backend: { root: './server' }, frontend: { root: './apps//web/' } }, ...GATE_FRONT }));
			write(root, 'server/go.mod', 'module example-api\n');
			write(root, 'apps/web/app/x.ts', 'export {}\n');
			const profile = pp.getProjectProfile(root, 'pp-normalized');
			check('loader 将 ./server 与 ./apps//web/ 统一成仓库相对目录',
				profile.backendRoot === 'server' && profile.frontendRoot === 'apps/web', JSON.stringify(profile));
			check('Go 包归因使用和 Git 一致的 server/ 前缀',
				JSON.stringify(fcls.extractFailurePaths('# example-api/internal/foo', { repoRoot: root })) === '["server/internal/foo/"]');
			process.env.PATH = REAL_PATH;
			git(root, ['init', '-q']);
			const gitPath = git(root, ['ls-files', '--others', '--', 'apps/web']).stdout.trim();
			process.env.PATH = fakePnpm;
			const normalized = await runQ(root, gitPath);
			check('Git 返回的规范路径触发 quality-gate，eslint 使用同一目录',
				gitPath === 'apps/web/app/x.ts' && normalized.some((x) => x.cmd.includes('eslint') && x.opts?.cwd === path.join(root, 'apps/web')), JSON.stringify(normalized));
		} finally {
			process.env.PATH = REAL_PATH;
		}
	}

	/* ============================================================
	 * Scenario: module 名来自 go.mod
	 * ============================================================ */
	section('module 名来自 go.mod');
	{
		const root = mkrepo('pp-gomod-');
		mkpi(root);
		write(root, '.pi/project.json', '{"stack":{"backend":{"root":"backend-go"}}}');
		write(root, 'backend-go/go.mod', 'module example-api\n\ngo 1.22\n');
		const out = fcls.extractFailurePaths('# example-api/internal/foo\nFAIL example-api/internal/bar 0.01s\n', { repoRoot: root, sessionId: 'pp-s4' });
		check('缺省后端根：example-api/internal/foo 归一为 backend-go/internal/foo/（包锚点两条都归一）',
			JSON.stringify(out) === JSON.stringify(['backend-go/internal/foo/', 'backend-go/internal/bar/']), JSON.stringify(out));
		check('未登记 module 的包锚点不并入（既有保守语义）',
			JSON.stringify(fcls.extractFailurePaths('# other-mod/internal/foo\n', { repoRoot: root })) === '[]');
		// 自定义后端根 + 配置里偷写 module（可推导键）：仍只认 go.mod
		write(root, 'server/go.mod', 'module example-api\n');
		write(root, '.pi/project.json', '{"stack":{"backend":{"root":"server"},"module":{"root":"ignored"}},"module":"declared-mod"}');
		const out2 = fcls.extractFailurePaths('FAIL example-api/internal/foo\n', { repoRoot: root, sessionId: 'pp-s4' });
		check('自定义后端根 server：归一为 server/internal/foo/，无需任何 module 声明',
			JSON.stringify(out2) === JSON.stringify(['server/internal/foo/']), JSON.stringify(out2));
		const pu = pp.getProjectProfile(root, 'pp-s4'); // 经 loader 读一次，让「可推导键出现」的提示落账
		check('配置中出现 module 键 → 忽略（profile 无该字段）并提示一次（unknown-key）', pu.backendRoot === 'server' && !('module' in pu)
			&& ppRows(root, 'unknown-key').length === 1 && /module/.test(ppRows(root, 'unknown-key')[0].payload.target), JSON.stringify(ppRows(root, 'unknown-key')));
		check('module 推导成功不产生 go-mod-missing 提示', ppRows(root, 'go-mod-missing').length === 0);
	}

	section('多段 module 名');
	{
		const root = mktmp('pp-multisegment-module-');
		write(root, '.pi/project.json', '{"stack":{"backend":{"root":"server"}}}');
		write(root, 'server/go.mod', 'module example.com/team/api\n');
		const ctx = { repoRoot: root, sessionId: 'pp-multisegment-module' };
		const out = fcls.extractFailurePaths('# example.com/team/api/internal/foo\nFAIL example.com/team/api/internal/bar\n# example.com/team/apix/other', ctx);
		check('按完整 module/ 边界归因，apix 不归一',
			JSON.stringify(out) === '["server/internal/foo/","server/internal/bar/"]', JSON.stringify(out));
		write(root, 'server/go.mod', 'module\n go 1.24\n');
		const empty = fcls.resolveGoModule(root, ctx.sessionId);
		fcls.resolveGoModule(root, ctx.sessionId);
		check('空 module 不吞下一行，返回 null 并提示一次', empty === null && ppRows(root, 'go-mod-missing').length === 1);
	}

	section('schema 行带行尾注释');
	{
		const root = mktmp('pp-schema-comment-');
		mkpi(root);
		const session = 'pp-schema-comment';
		for (const [scalar, expected] of [['"example-ui" # double', 'example-ui'], ["'example-ui' # single", 'example-ui'],
			['example-ui # plain', 'example-ui'], ['"example#ui" # quoted', 'example#ui']]) {
			write(root, 'openspec/config.yaml', `schema: ${scalar}\n`);
			check(`schema 标量 ${scalar} → ${expected}`, uig.resolveWorkflowSchema(root, session) === expected);
		}
		write(root, 'openspec/config.yaml', 'schema: # empty\n');
		const empty = uig.resolveWorkflowSchema(root, session);
		uig.resolveWorkflowSchema(root, session);
		check('纯注释 schema 返回 null 并提示一次', empty === null && ppRows(root, 'openspec-schema-missing').length === 1);
	}

	/* ============================================================
	 * Scenario: schema 名来自 openspec 配置
	 * ============================================================ */
	section('schema 名来自 openspec 配置');
	{
		const root = mkrepo('pp-schema-');
		mkpi(root);
		write(root, 'openspec/config.yaml', 'schema: example-ui\ncreated: 2026-01-01\n');
		write(root, '.pi/project.json', '{"stack":{"frontend":{"root":"web"}}}');
		const ws = uig.resolveWorkflowSchema(root, 'pp-s5');
		check('resolveWorkflowSchema 读 openspec/config.yaml 顶层 schema（example-ui）', ws === 'example-ui');
		const minorContract = (workflowSchema) => uig.evaluateUiContract({
			schema: 'example-ui', workflowSchema, frontendRoot: 'web',
			proposalText: '<!-- ui-impact: minor -->', tasksMd: '', uiDesignText: null, designMd: null, changeDirFiles: [],
		});
		check('ui-design-gate 按 example-ui 判定新 UI 工作流（非 legacy：走到 ui-design-missing 分支）',
			minorContract(ws).kind === 'block' && minorContract(ws).reasonCode === 'ui-design-missing', JSON.stringify(minorContract(ws)));
		check('对照：按旧写死常量 fixture-ui 判定会落 legacy（这正是接线前别的项目的遭遇）',
			minorContract('fixture-ui').kind === 'legacy');
		const arch = (workflowSchema) => uig.missingArchiveUiEvidence({
			schema: 'example-ui', workflowSchema, proposalText: null, uiDesignText: null, changeDirFiles: [],
		});
		check('归档侧 missingArchiveUiEvidence：传 workflowSchema 则检查生效，不传 → 零检查',
			arch(ws).length > 0 && arch(undefined).length === 0, JSON.stringify([arch(ws), arch(undefined)]));
		// mtime+size 缓存：改写 config.yaml 立即生效
		write(root, 'openspec/config.yaml', 'schema: other-ui-name\ncreated: 2026-01-01\n');
		check('config.yaml 改写后重读（mtime+size 缓存失效）', uig.resolveWorkflowSchema(root, 'pp-s5') === 'other-ui-name');
		check('schema 推导成功不产生 openspec-schema-missing 提示', ppRows(root, 'openspec-schema-missing').length === 0);
	}

	/* ============================================================
	 * Scenario: 推导源缺失时不猜
	 * ============================================================ */
	section('推导源缺失时不猜');
	{
		const root = mkrepo('pp-nogomod-');
		mkpi(root);
		write(root, '.pi/project.json', '{"stack":{"backend":{"root":"backend-go"}}}');
		const out = fcls.extractFailurePaths('# example-api/internal/foo\nexample-api/internal/foo/bar.go:12:3: undefined: x\n', { repoRoot: root, sessionId: 'pp-s6' });
		check('无 go.mod：包锚点归一规则跳过（不猜 module 名）',
			!out.some((p) => p.endsWith('/')), JSON.stringify(out));
		check('无 go.mod：其余归一规则照常生效（文件锚点仍提取）',
			JSON.stringify(out) === JSON.stringify(['example-api/internal/foo/bar.go']), JSON.stringify(out));
		check('无 go.mod：提示 go-mod-missing 恰一次', ppRows(root, 'go-mod-missing').length === 1, JSON.stringify(policyRows(root)));
		fcls.extractFailurePaths('# example-api/internal/foo\n', { repoRoot: root, sessionId: 'pp-s6' });
		check('无 go.mod：再调不重复提示', ppRows(root, 'go-mod-missing').length === 1);
		// 无 openspec/config.yaml：schema 判定一律 legacy + 提示一次
		const root2 = mkrepo('pp-nocfg-');
		mkpi(root2);
		const ws = uig.resolveWorkflowSchema(root2, 'pp-s6b');
		check('无 config.yaml：resolveWorkflowSchema → null（不回落写死常量）', ws === null);
		check('无 config.yaml：evaluateUiContract 一律 legacy', uig.evaluateUiContract({
			schema: 'example-ui', workflowSchema: ws, proposalText: '<!-- ui-impact: minor -->', tasksMd: '', uiDesignText: null, changeDirFiles: [],
		}).kind === 'legacy');
		check('无 config.yaml：missingArchiveUiEvidence 零检查', uig.missingArchiveUiEvidence({
			schema: 'example-ui', workflowSchema: ws, proposalText: null, uiDesignText: null, changeDirFiles: [],
		}).length === 0);
		check('无 config.yaml：提示 openspec-schema-missing 恰一次', ppRows(root2, 'openspec-schema-missing').length === 1, JSON.stringify(policyRows(root2)));
		uig.resolveWorkflowSchema(root2, 'pp-s6b');
		check('无 config.yaml：再调不重复提示', ppRows(root2, 'openspec-schema-missing').length === 1);
	}

	/* ============================================================
	 * Scenario: 未跟踪的构建产物不计入归属
	 * ============================================================ */
	section('未跟踪的构建产物不计入归属');
	{
		const root = mkrepo('pp-artifact-');
		write(root, '.gitignore', 'dist/\n/.*\n!/.pi/\n');
		write(root, 'dist/a.js', 'x');
		write(root, 'src/a.go', 'package x\n');
		write(root, '.cache/x', 'x');
		const ex = emap.excludedPaths(['dist/a.js', 'src/a.go', 'openspec/changes/archive/2026/x/tasks.md', '--verbose'], { cwd: root });
		check('未跟踪且命中 .gitignore 的产物路径被判为忽略（dist/a.js）', ex.has('dist/a.js'));
		check('未跟踪且命中宽规则 /.* 的路径被判为忽略（.cache/x）', emap.isArtifactPath('.cache/x', root) === true);
		check('普通源码不计入忽略（src/a.go 保留）', !ex.has('src/a.go'));
		check('工具自管元数据与非路径 token 照旧剔除（与产物忽略并存）', ex.has('openspec/changes/archive/2026/x/tasks.md') && ex.has('--verbose'));
		check('isToolManagedPath 单条入口同判', emap.isToolManagedPath('dist/a.js', root) === true && emap.isToolManagedPath('src/a.go', root) === false);
	}

	/* ============================================================
	 * Scenario: 已跟踪文件不因 ignore 规则被排除
	 * ============================================================ */
	section('已跟踪文件不因 ignore 规则被排除');
	{
		const root = mktmp('pp-tracked-');
		git(root, ['init', '-q']);
		write(root, '.gitignore', '/.*\n!/.pi/\n');
		write(root, '.agents/skills/x/SKILL.md', 'x');
		write(root, '.agents/other/y.md', 'x');
		git(root, ['add', '-f', '.agents/skills/x/SKILL.md']);
		// 前置证据：fixture 确实体现两种语义的差别（index-aware 只报未跟踪者；--no-index 两者都报）
		const both = '.agents/skills/x/SKILL.md\0.agents/other/y.md\0';
		const aware = git(root, ['check-ignore', '--stdin', '-z'], both);
		const noIndex = git(root, ['check-ignore', '--no-index', '--stdin', '-z'], both);
		check('前置：git index-aware 只报未跟踪的 .agents/other/y.md', aware.status === 0
			&& aware.stdout.split('\0').filter(Boolean).join(',') === '.agents/other/y.md', JSON.stringify(aware.stdout));
		check('前置：git --no-index 两者都报（语义差真实存在，不是 fixture 偶然）', noIndex.status === 0
			&& noIndex.stdout.split('\0').filter(Boolean).length === 2, JSON.stringify(noIndex.stdout));
		check('已跟踪（add -f）且命中宽规则的技能文档不被判为忽略，仍计入归属',
			emap.isArtifactPath('.agents/skills/x/SKILL.md', root) === false);
		check('同规则下未跟踪的新文件仍按模式判为忽略（D5 已知残留，与 git 原生语义一致）',
			emap.isArtifactPath('.agents/other/y.md', root) === true);
		// ignorePaths 对已跟踪与未跟踪一视同仁
		mkpi(root);
		write(root, '.pi/project.json', '{"ignorePaths":[".agents/skills/"]}');
		emap.resetEditMapState();
		check('ignorePaths 补充前缀对已跟踪文件同样生效（.agents/skills/ 入 ignorePaths → 判为忽略）',
			emap.isArtifactPath('.agents/skills/x/SKILL.md', root) === true);
		fs.rmSync(path.join(root, '.pi/project.json'));
		emap.resetEditMapState();
		check('移除 ignorePaths 后恢复为不被忽略（缓存随 reset 失效）', emap.isArtifactPath('.agents/skills/x/SKILL.md', root) === false);
	}

	/* ============================================================
	 * Scenario: 批量判定被个别路径中断
	 * ============================================================ */
	section('批量判定被个别路径中断');
	{
		const root = mktmp('pp-symlink-');
		git(root, ['init', '-q']);
		mkpi(root);
		write(root, '.gitignore', 'dist/\n');
		write(root, 'dist/a.js', 'x');
		write(root, 'src/a.go', 'package x\n');
		fs.mkdirSync(path.join(root, 'target'));
		fs.symlinkSync(path.join(root, 'target'), path.join(root, 'link')); // 指向目录的符号链接（front/dist 同形）
		// 前置：fixture 确实让 git 整批 fatal（exit 128）
		const pre = git(root, ['check-ignore', '--stdin', '-z'], 'dist/a.js\0src/a.go\0link/dist/x.js\0');
		check('前置：批内含符号链接下路径 → git check-ignore 整批 exit 128', pre.status === 128 && /symbolic link/.test(pre.stderr), `${pre.status} ${pre.stderr}`);
		const ex = emap.excludedPaths(['dist/a.js', 'src/a.go', 'link/dist/x.js'], { cwd: root, sessionId: 'pp-s9' });
		check('批量被中断后退化为逐条：其余路径判定不受影响（dist/a.js 忽略、src/a.go 保留）',
			ex.has('dist/a.js') && !ex.has('src/a.go'), JSON.stringify([...ex]));
		check('无法评估的路径按未忽略处理（link/dist/x.js 不在剔除集）', !ex.has('link/dist/x.js'));
		check('中断不是 git 不可用：零 git-unavailable 提示', ppRows(root, 'git-unavailable').length === 0);
		write(root, '.pi/project.json', '{"ignorePaths":["link/dist"]}');
		emap.resetEditMapState();
		const ex2 = emap.excludedPaths(['dist/a.js', 'src/a.go', 'link/dist/x.js'], { cwd: root, sessionId: 'pp-s9' });
		check('该路径若命中 ignorePaths 仍被判为忽略（补充前缀对 git 拒判路径照常生效）',
			ex2.has('link/dist/x.js') && ex2.has('dist/a.js') && !ex2.has('src/a.go'), JSON.stringify([...ex2]));
	}

	/* ============================================================
	 * Scenario: git 不可用时的退化
	 * ============================================================ */
	section('git 不可用时的退化');
	{
		const root = mktmp('pp-nogit-');
		git(root, ['init', '-q']);
		mkpi(root);
		write(root, '.gitignore', 'dist/\n');
		write(root, '.pi/project.json', '{"ignorePaths":["gen/"]}');
		write(root, 'dist/a.js', 'x');
		write(root, 'gen/a.go', 'package x\n');
		write(root, 'src/a.go', 'package x\n');
		const P = ['dist/a.js', 'gen/a.go', 'src/a.go'];
		const before = emap.excludedPaths(P, { cwd: root });
		check('前置（git 可用）：dist/a.js 与 gen/a.go 都被忽略', before.has('dist/a.js') && before.has('gen/a.go') && !before.has('src/a.go'));
		emap.resetEditMapState();
		process.env.PATH = ''; // spawnSync 找不到 git（ENOENT）→ 整体失败
		try {
			const deg = emap.excludedPaths(P, { cwd: root, sessionId: 'pp-s10' });
			check('git 不可用 → 仅按 ignorePaths 忽略（gen/a.go），.gitignore 规则不再生效（dist/a.js 保留）',
				deg.has('gen/a.go') && !deg.has('dist/a.js') && !deg.has('src/a.go'), JSON.stringify([...deg]));
			check('本次会话提示 git-unavailable 恰一次', ppRows(root, 'git-unavailable').length === 1, JSON.stringify(policyRows(root)));
			emap.excludedPaths(['dist/b.js', 'gen/b.go'], { cwd: root, sessionId: 'pp-s10' });
			check('退化态下新路径仍只按 ignorePaths，且不重复提示', ppRows(root, 'git-unavailable').length === 1);
			const deg2 = emap.excludedPaths(['dist/b.js', 'gen/b.go'], { cwd: root, sessionId: 'pp-s10' });
			check('退化态新路径判定：gen/b.go 忽略、dist/b.js 保留', deg2.has('gen/b.go') && !deg2.has('dist/b.js'));
			check('不抛异常、不阻断（调用正常返回 Set）', deg2 instanceof Set);
		} finally {
			process.env.PATH = REAL_PATH;
		}
		emap.resetEditMapState();
		const after = emap.excludedPaths(P, { cwd: root });
		check('git 恢复后（会话边界 reset）判定恢复', after.has('dist/a.js') && after.has('gen/a.go') && !after.has('src/a.go'));
	}

	section('edit-map 缓存失效');
	{
		const root = mkrepo('pp-ignore-cache-');
		write(root, '.pi/project.json', '{"ignorePaths":[]}');
		write(root, '.gitignore', 'dist/\nrule.js\n');
		write(root, 'dist/a.js', 'x');
		write(root, 'nested/.gitignore', 'local.js\n');
		const paths = ['dist/a.js', 'rule.js', 'nested/local.js', 'notes/a.md'];
		const classify = () => [...emap.excludedPaths(paths, { cwd: root, sessionId: 'pp-ignore-cache' })].sort().join(',');
		check('同会话首次按 Git 规则忽略三个路径', classify() === 'dist/a.js,nested/local.js,rule.js');
		const added = git(root, ['add', '-f', '--', 'dist/a.js']); // 仅临时库
		check('索引更新后强制跟踪的路径不再忽略', added.status === 0 && classify() === 'nested/local.js,rule.js', added.stderr);
		write(root, '.gitignore', 'dist/\n');
		check('根 .gitignore 更新后旧匹配失效', classify() === 'nested/local.js');
		write(root, 'nested/.gitignore', 'other.js\n');
		check('嵌套 .gitignore 更新后旧匹配失效', classify() === '');
		write(root, '.pi/project.json', '{"ignorePaths":["notes/","dist/"]}');
		check('热更新 ignorePaths 立即生效，且仍覆盖已跟踪文件', classify() === 'dist/a.js,notes/a.md');
		write(root, '.pi/project.json', '{"ignorePaths":[]}');
		check('删除补充规则不会污染 Git 缓存', classify() === '');
	}

	section('git 整体故障退化');
	{
		const root = mkrepo('pp-corrupt-index-');
		write(root, '.pi/project.json', '{"ignorePaths":["gen/"]}');
		write(root, '.gitignore', 'dist/\n');
		const options = { cwd: root, sessionId: 'pp-corrupt-index' };
		check('前置：缓存 Git 忽略结果', emap.excludedPaths(['dist/a.js'], options).has('dist/a.js'));
		write(root, '.git/index', '\n');
		const rc = git(root, ['check-ignore', '--', 'dist/a.js']);
		const broken = emap.excludedPaths(['dist/a.js', 'dist/b.js', 'gen/a.js'], options);
		check('损坏索引为整体 128：本批只用补充前缀且提示一次',
			rc.status === 128 && [...broken].join() === 'gen/a.js' && ppRows(root, 'git-unavailable').length === 1, rc.stderr);
		fs.unlinkSync(path.join(root, '.git/index'));
		const recovered = emap.excludedPaths(['dist/a.js', 'gen/b.js'], { ...options, sessionId: 'pp-corrupt-index-other' });
		write(root, '.pi/project.json', '{"ignorePaths":["new-gen/"]}');
		const next = emap.excludedPaths(['dist/a.js', 'gen/b.js', 'new-gen/c.js'], options);
		check('索引恢复后，旧会话仍只读最新配置且不重复提示，新会话可用 Git',
			recovered.has('dist/a.js') && [...next].join() === 'new-gen/c.js' && ppRows(root, 'git-unavailable').length === 1);

		const executable = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
		const bin = mktmp('pp-git-bin-');
		const link = path.join(bin, 'git');
		fs.symlinkSync(executable, link);
		const missing = { cwd: root, sessionId: 'pp-git-removed' };
		process.env.PATH = bin;
		try {
			check('前置：PATH 未变的同一环境先命中 Git 缓存', emap.excludedPaths(['dist/c.js'], missing).has('dist/c.js'));
			fs.unlinkSync(link);
			const mixed = emap.excludedPaths(['dist/c.js', 'dist/d.js', 'new-gen/c.js'], missing);
			check('二进制消失时，混合批中已缓存的 Git 命中也必须舍弃',
				[...mixed].join() === 'new-gen/c.js' && ppRows(root, 'git-unavailable').length === 2);
		} finally {
			process.env.PATH = REAL_PATH;
		}

		const bare = mktmp('pp-non-repo-');
		write(bare, '.pi/project.json', '{"ignorePaths":["local-gen/"]}');
		const local = emap.excludedPaths(['local-gen/a.go', 'backend-go/.frontend-before-x/index.html'], { cwd: bare, sessionId: 'pp-non-repo' });
		check('无 .git 的显式 cwd 使用本地配置，不借用进程仓库',
			[...local].join() === 'local-gen/a.go' && ppRows(bare, 'git-unavailable').length === 1);
	}

	/* ============================================================
	 * 3.3 对账：旧 5 条前缀 vs git 忽略语义（真实仓库、只读）
	 * ============================================================ */
	section('3.3 对账：旧 5 条前缀 vs 新判定（消费方配置 present 用真仓，absent 用夹具）');
	{
		// absent 时仍执行整组断言：夹具含配置、已跟踪源码、未跟踪源码与旧产物前缀。
		const root = REAL_REPO ?? mkrepo('pp-consumer-fixture-');
		if (!REAL_REPO) {
			mkpi(root);
			write(root, '.pi/project.json', JSON.stringify({ ignorePaths: ['backend-go/.frontend-before-', 'front/dist'] }));
			write(root, '.gitignore', 'dist/\nbackend-go/frontend/\nfront/.output/\nfront/.nuxt/\n');
			write(root, 'front/app/a.vue', '<template/>\n');
			write(root, 'src/a.ts', 'export {};\n');
		}
		check(`前置：消费方配置 ${consumer.state}，对账仓库已就绪`, true, root);
		{
			const z = (s) => s.split('\0').filter(Boolean);
			const tracked = z(git(root, ['ls-files', '-z']).stdout);
			const others = z(git(root, ['ls-files', '--others', '--exclude-standard', '-z']).stdout);
			// smoke 字面（quality-gate.smoke F3d/F3e/F3g/F5b 的产物路径 + 负例）：真实产物是 untracked-ignored，
			// 不进 ls-files 任何一侧，只有字面能让 O 非空、让 O−N=∅ 的断言有牙
			const LITERALS = [
				'backend-go/frontend/index.html', 'front/.output/public/index.html', 'front/.nuxt/tsconfig.json',
				'backend-go/.frontend-before-x/index.html', 'backend-go/frontend/_nuxt/a.js', 'front/dist/x.js',
			];
			const NEGATIVES = ['front/app/features/frontend/a.vue', 'backend-go/frontendx/a.go', 'front/AGENTS.md',
				'docs/reference/standard/frontend/layout.md', 'openspec/changes/foo/tasks.md'];
			const OLD = ['backend-go/frontend/', 'backend-go/.frontend-before-', 'front/.output/', 'front/.nuxt/', 'front/dist/'];
			const isOld = (p) => OLD.some((pre) => p.startsWith(pre));
			const real = [...new Set([...tracked, ...others])];
			check('前置：真实路径集（tracked ∪ untracked）不含符号链接下路径（大批量不触发逐条退化）',
				!real.some((p) => p.startsWith('front/dist/')));
			// 新判定 = 产物忽略（excludedPaths 剔除集减去工具自管元数据与非路径 token——那两类与新旧对账无关）：
			// 真实集一次批量（无 sessionId、repoRoot 显式 → 不落账）；字面集单独一批（含 front/dist/x.js → 128 → 逐条）
			const isMeta = (p) => p.startsWith('openspec/changes/archive/') || /^openspec\/changes\/[^/]+\/\.openspec\.yaml$/.test(p);
			const isToken = (p) => /^-[A-Za-z-]/.test(p);
			const artifactsOf = (paths) => [...emap.excludedPaths(paths, { repoRoot: root })].filter((p) => !isMeta(p) && !isToken(p));
			const nReal = artifactsOf(real);
			const nLit = artifactsOf([...LITERALS, ...NEGATIVES]);
			const N = new Set([...nReal, ...nLit]);
			const universe = [...new Set([...real, ...LITERALS, ...NEGATIVES])];
			const O = universe.filter(isOld);
			const OminusN = O.filter((p) => !N.has(p));
			const NminusO = [...N].filter((p) => !isOld(p));
			console.log(`   路径集：tracked ${tracked.length} ∪ untracked ${others.length} = ${real.length}；字面 ${LITERALS.length}+${NEGATIVES.length}`);
			console.log(`   O（旧 5 前缀命中）= ${O.length}：${O.join(', ')}`);
			console.log(`   N（新判定忽略）= ${N.size}：${[...N].sort().join(', ')}`);
			console.log(`   O − N = ${OminusN.length}${OminusN.length ? `：${OminusN.join(', ')}` : ''}`);
			console.log(`   N − O = ${NminusO.length}${NminusO.length ? `：${NminusO.join(', ')}` : ''}（逐条须为未跟踪）`);
			check('O − N = ∅（旧规则忽略的路径新规则必忽略）', OminusN.length === 0, OminusN.join(', '));
			check('O 非空（字面集让对账有牙）', O.length >= LITERALS.length, String(O.length));
			const trackedHit = NminusO.filter((p) => git(root, ['ls-files', '--error-unmatch', '--', p]).status === 0);
			check('N − O 逐条为未跟踪（出现已跟踪文件即失败）', trackedHit.length === 0, trackedHit.join(', '));
			check('N − O 中不含普通源码 / 文档负例', NEGATIVES.every((p) => !N.has(p)), NEGATIVES.filter((p) => N.has(p)).join(', '));
			check('新判定在真实路径集上不忽略任何已跟踪文件（index-aware）',
				!nReal.some((p) => tracked.includes(p)), nReal.filter((p) => tracked.includes(p)).slice(0, 5).join(', '));
		}
	}

	/* ============================================================
	 * 补遗接线（tasks 2.7 / 2.8 / 2.9）
	 * ============================================================ */
	section('补遗接线（tasks 2.7 spec-gate / 2.8 stage.ts / 2.9 sessionId）');
	{
		// 2.8 isConstraintDocPath 随 domainDir 派生
		check('2.8 省略 domainDir → 无缺省域目录，不猜消费方文档路径',
			stage.DEFAULT_DOMAIN_DIR === ''
			&& stage.isConstraintDocPath('docs/reference/flow/x.md') === false && stage.isConstraintDocPath('docs/rules/x.md') === false);
		check('2.8 传 domainDir → 该目录顶层 .md 入白名单，缺省目录不再命中',
			stage.isConstraintDocPath('docs/rules/x.md', 'docs/rules') === true
			&& stage.isConstraintDocPath('docs/reference/flow/x.md', 'docs/rules') === false);
		check('2.8 仍只认顶层 .md；standard 目录由配置派生，不写死',
			stage.isConstraintDocPath('docs/rules/nested/x.md', 'docs/rules') === false
			&& stage.isConstraintDocPath('docs/reference/standard/backend/x.md', 'docs/rules') === false
			&& stage.isConstraintDocPath('docs/reference/standard/backend/x.md', 'docs/rules', 'docs/reference/standard') === true);
		check('2.8 目录按字面匹配（正则元字符转义）、首尾斜杠归一、空/null 不命中',
			stage.isConstraintDocPath('docs/v1.0/rules/x.md', 'docs/v1.0/rules') === true
			&& stage.isConstraintDocPath('docs/v1x0/rules/x.md', 'docs/v1.0/rules') === false
			&& stage.isConstraintDocPath('docs/rules/x.md', '/docs/rules/') === true
			&& stage.isConstraintDocPath('docs/rules/x.md', '') === false
			&& stage.isConstraintDocPath('docs/rules/x.md', null) === false);
		// 2.8 调用方接线（constraint-injection 在 run-smoke.sh 另有 bundle，这里做源码断言）
		const ciSrc = fs.readFileSync(path.resolve(__dirname, '../constraint-injection.ts'), 'utf8');
		check('2.8 constraint-injection 读回执记账处传 cfg.domainDir（源码断言）', /isConstraintDocPath\(rel,\s*cfg\.domainDir,\s*cfg\.docs\.standardDir\)/.test(ciSrc)
			&& !/isConstraintDocPath\(rel\)/.test(ciSrc));
		// 2.9 test-scope-guard：sessionId 贯通到 loader，一次性提示落账
		const troot = mkrepo('pp-tsg-');
		mkpi(troot);
		fs.mkdirSync(path.join(troot, 'backend-go'), { recursive: true });
		fs.mkdirSync(path.join(troot, 'server'), { recursive: true });
		write(troot, '.pi/project.json', '{"stack":{"backend":{"root":"backend-go"}}}');
		check('2.9 test-scope-guard 显式后端根判 full（签名向后兼容：第 4 参可选）', tsg.classifyTestRun('cd backend-go && go test ./...', troot, troot) === 'full');
		check('2.9 传 sessionId 后缺省门禁提示落账（missing-quality-gate 恰一次，归该会话）',
			tsg.classifyTestRun('cd backend-go && go test ./...', troot, troot, 'pp-t1') === 'full' && ppRows(troot, 'missing-quality-gate').length === 1
			&& ppRows(troot, 'missing-quality-gate')[0].sessionId === 'pp-t1', JSON.stringify(policyRows(troot)));
		tsg.classifyTestRun('cd backend-go && go test ./...', troot, troot, 'pp-t1');
		check('2.9 同会话再判不重复提示', ppRows(troot, 'missing-quality-gate').length === 1);
		write(troot, '.pi/project.json', '{"stack":{"backend":{"root":"server"}}}');
		check('2.9 自定义后端根 server：cd server && go test ./... 判 full，backend-go 下判非 full',
			tsg.classifyTestRun('cd server && go test ./...', troot, troot, 'pp-t1') === 'full'
			&& tsg.classifyTestRun('cd backend-go && go test ./...', troot, troot, 'pp-t1') !== 'full');
		check('2.9 constraint-injection 全部 loadConfig 调用点传会话 id（源码断言：无裸 loadConfig(ctx.cwd)）',
			!/loadConfig\(ctx\.cwd\)/.test(ciSrc) && (ciSrc.match(/loadConfig\(ctx\.cwd, ctxSessionId\(ctx\)\)/g) || []).length >= 8);
		// 2.7 spec-gate 归档检查⑥' 接上 openspec/config.yaml 推导
		const runSg = async (withConfig, schema = 'fixture-ui') => {
			const t = mkrepo('pp-sgate-');
			mkpi(t); // 账本根：推导源缺失的一次性提示要落这里
			for (const hook of ['doc-impact', 'check-standards', 'check-tasks-tail', 'review-trace', 'ui-verification-trace',
				'constraint-read-trace', 'diagrams-trace', 'ui-prototype-check', 'concurrency-status']) {
				write(t, `scripts/harness/${hook}.sh`, '');
			}
			const sid = withConfig ? 'pp-sg-a' : 'pp-sg-b';
			if (withConfig) write(t, 'openspec/config.yaml', `schema: ${schema}\n`);
			const MAJOR = ['## User Journey', '## Information Architecture', '## Interaction Contract', '## State Matrix', '## Layout Contract', '## Component Reuse', '## Prototype', '## Acceptance'].join('\n内容\n\n');
			write(t, 'openspec/changes/chg/.openspec.yaml', 'schema: fixture-ui\n');
			write(t, 'openspec/changes/chg/proposal.md', '<!-- ui-impact: major -->\n## Why\nx');
			write(t, 'openspec/changes/chg/ui-design.md', ['<!-- ui-impact: major -->', '<!-- ui-approval: pending -->', '<!-- ui-prototype: ui-prototype/index.html -->', '', MAJOR, '差异：无'].join('\n'));
			write(t, 'openspec/changes/chg/ui-prototype/index.html', '<html/>');
			write(t, 'openspec/changes/chg/ui-verification/report.md', '### A-1 主链路【pass】\n\n打开→断言（证据 `ke-shot.png`）\n');
			write(t, 'openspec/changes/chg/ui-verification/ke-shot.png', 'x');
			write(t, 'openspec/changes/chg/tasks.md', '## 1. 任务\n## 2. 测试\n## 3. 文档\n<!-- doc-impact: none -->\n\n## 4. 验证\n');
			const handlers = {};
			const cmds = [];
			const pi = {
				on: (n, f) => { handlers[n] = f; },
				exec: async (cmd, args) => { cmds.push(args.join(' ')); return { code: 0, stdout: '', stderr: '' }; },
				sendMessage: () => {},
			};
			sgMod.default(pi);
			const r = await handlers.tool_call({ toolName: 'bash', input: { command: ['openspec', 'archive', 'chg'].join(' ') }, toolCallId: 'sg' }, { cwd: t, sessionManager: { getSessionId: () => sid } });
			return { r, t, cmds };
		};
		const sgA = await runSg(true);
		check('2.7 有 openspec/config.yaml（= change schema）→ 归档侧 UI 规划制品检查生效（major pending 被 block，reason 含 approved）',
			sgA.r && sgA.r.block === true && /approved/.test(sgA.r.reason), sgA.r && sgA.r.reason);
		check('2.7 有 config.yaml → 零 openspec-schema-missing 提示', ppRows(sgA.t, 'openspec-schema-missing').length === 0);
		const sgB = await runSg(false);
		check('2.7 无 openspec/config.yaml → 推导源缺失，按 legacy 不检查（放行），提示 openspec-schema-missing 恰一次',
			sgB.r === undefined && ppRows(sgB.t, 'openspec-schema-missing').length === 1, JSON.stringify(policyRows(sgB.t)));
		const sgComment = await runSg(true, '"fixture-ui" # New UI workflow');
		check('schema 行带行尾注释：归档入口仍检查 UI 审批', sgComment.r?.block === true && /approved/.test(sgComment.r.reason));
	}

	/* ============================================================
	 * 真实账本护栏
	 * ============================================================ */
	section('真实账本护栏');
	{
		const after = countReal();
		check('真实账本 .pi/harness/events.db 的 policy.decision 行数跑前跑后不变（只读方式计数）',
			realBefore.n === after.n && realBefore.maxId === after.maxId, `before=${JSON.stringify(realBefore)} after=${JSON.stringify(after)}`);
	}
} catch (e) {
	console.error('FAIL', e);
	process.exitCode = 1;
} finally {
	process.env.PATH = REAL_PATH;
	for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
}

let fail = 0;
for (const [, ok] of checks) if (!ok) fail++;
console.log(fail ? `\n${fail} 项失败` : `\nSMOKE OK（${checks.length} 项断言全绿）`);
if (fail || process.exitCode) process.exitCode = 1;
})();

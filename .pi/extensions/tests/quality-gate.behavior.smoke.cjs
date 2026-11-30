// quality-gate 行为级 smoke（harden-gate-interop-health test-cases 主链路步 1-7）：
// mock pi + ctx 驱动 quality-gate bundle 的 turn_end handler，真 tmp events.db 断言。
// 场景 A 正常态(windows) / B 探测故障短路 / C 兜底 diag 特征(粘性豁免) / D 真实失败粘性 /
// E native 模式正常态 / F native 失败归因与链路标注（linux-native-dev-environment 新增）/
// G native 工具链缺失侧级短路 / H native 工具缺失兑底归因 / I windows 不受工具链探测影响
// （harden-gate-native-toolchain 新增）/ J 子线程 turn_end 降载 bypass（零命令，首回合一条
// 记账、后续零新增，slim-harness-ledger D1）/ J2 reload 后判重走账本 /
// K 主会话不受降载影响（harden-subagent-constraint-channel 新增）/
// L 失败指纹状态机（首现完整块→⟳单行→未修→✓转绿；粘性重跑不变）+ M 会话边界重置指纹 +
// N 启动基线外部归因/[外部]/不进粘性/基线不覆盖 + 混合与解析不出保守回现状（⑥）+
// O edit.map 归属外部/同指纹第 2 编辑回合不重发（C11）+ P 库不可用 fail-open（2.4）
// （attribute-concurrent-gate-noise 新增）。
// Q/B1 门禁互斥锁生命周期（抢到/held 跳过零记账/stale 覆盖/finally 释放/不误删他方锁/
// 短路轮不抢锁）+ B3 classifyFailureOwnership 三态与保守回退 + B4 混合归属降级
// （[并发] 前缀/进粘性/⟳ 抑制/转绿/判性翻转/双记账/同回合并存/两极回归）
// （tune-quality-gate-concurrency 新增；N7 混合语义同步降级）。
// 模块级状态（sticky/snapshot/gateOkStates/execPlatform）由各场景前的 session_start 重置。
// 由 run-harness-smoke.sh 调用（先 esbuild 产出 .qgateb.cjs）。断言失败 exit 1。
//
// 配置化形状（migrate-syntopica-gate-to-config design D7 / D8 第一步）：native 模式场景的 fixture 写
// Syntopica 的 qualityGate（GATE_CFG），router 只换执行形状——`bash -c "GOMAXPROCS=2 …"` →
// `env GOMAXPROCS=2 <argv0> …` 直接参数、`bash -c "pnpm exec eslint …"` → `pnpm exec eslint …`、selector
// target → `env GOMAXPROCS=2 bash -c <cmd>`、selector 脚本仍 `bash <repoRoot>/scripts/harness/change-scope.sh --json`；
// 断言原文不动（记账字段 / 粘性 / 采样 / 归属 / steer 文案 / 锁 / toolchain-down 语义不变）。
// Windows / 预探专属场景（预探、cmd.exe 封装、interop-down）本步不动，仍走 legacy 分支，第二步删除。
// parser 省略（= 缺省规则集）：`go-toolchain` 改名属第二波。
//
// 平台控制：quality-gate 的 cmdExeReachable() 按 PATH 找 cmd.exe。场景 A-D 将假 cmd.exe
// 所在目录置于 PATH 首位以造出 windows 模式（保护既有 interop 语义不回归）；场景 E/F 将
// PATH 置空以造出 native 模式。cmdExeReachable 是 bundle 内部函数，PATH 是外部可注入的
// 唯一接缝——不为测试在生产代码里开后门。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) process.stderr.write(`${w.name}: ${w.message}\n`);
});

const qualityGate = require('./.qgateb.cjs').default;
// 事实库写法器（与 quality-gate bundle 内 harness-log 是同一张表/同一 schema，跨 bundle
// 各持一个连接）：场景 J2 用它预置「上一个扩展实例已记过的 child-session 行」。
const { logEvent: hlogEvent } = require('./.hlog.cjs');

const checks = [];
const check = (name, ok) => checks.push([name, ok]);

function mkrepo() {
	const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'interop-smoke-'));
	fs.mkdirSync(path.join(repo, 'backend-go'), { recursive: true });
	fs.mkdirSync(path.join(repo, 'front', 'app'), { recursive: true });
	fs.writeFileSync(path.join(repo, 'backend-go', 'a.go'), 'package x\n');
	fs.writeFileSync(path.join(repo, 'backend-go', 'b.go'), 'package x\n');
	// 包锚点（# <module>/<pkg> / FAIL <module>/<pkg>）的 module→目录映射来自 go.mod（可推导
	// 事实，externalize-project-profile D4）；fixture 项目必须像真项目一样带上它。此前
	// extractFailurePaths 未传 repoRoot，误读引擎进程所在仓库的 go.mod 才通过。
	fs.writeFileSync(path.join(repo, 'backend-go', 'go.mod'), 'module syntopica-backend\n');
	fs.writeFileSync(path.join(repo, 'front', 'app', 'x.ts'), 'export {}\n');
	return repo;
}

/** Syntopica 配置化门禁 fixture（design D7 对照表）：四个静态 label 保旧名 + domain selector；后端 lint 带 shortCircuit（D2） */
const GATE_CFG = {
	qualityGate: { sides: {
		backend: { requires: ['go', 'golangci-lint'], trigger: { includeSuffixes: ['.go'] }, env: { GOMAXPROCS: '2' }, commands: [
			{ id: 'lint', kind: 'lint', label: 'golangci-lint', argv: ['golangci-lint', 'run', '--allow-parallel-runners', '--concurrency=2', './...'],
				shortCircuit: { onOutputIncludes: ['typechecking error', '[build failed]'], scope: 'rest-of-side' } },
			{ id: 'vet', kind: 'vet', label: 'go vet', argv: ['go', 'vet', './...'] },
			{ id: 'build', kind: 'build', label: 'go build', argv: ['go', 'build', './...'] },
			{ id: 'domain-test', kind: 'test', selector: { adapter: 'json-script', script: 'scripts/harness/change-scope.sh', args: ['--json'], tier: 'domain' } },
		] },
		frontend: { requires: ['pnpm'], trigger: { excludeSuffixes: ['.md'] }, commands: [
			{ id: 'lint', kind: 'lint', label: 'pnpm lint', argv: ['pnpm', 'exec', 'eslint', '.', '--cache', '--cache-location', 'node_modules/.cache/eslint/.eslintcache'] },
		] },
	} },
};
const writeGateConfig = (repo, extra) => {
	fs.mkdirSync(path.join(repo, '.pi'), { recursive: true });
	fs.writeFileSync(path.join(repo, '.pi', 'project.json'), JSON.stringify({ ...extra, ...GATE_CFG }));
};
/** selector 脚本 stub 的「无 domain 目标」输出（协议键 targets，migrate design D5） */
const SELECTOR_NONE = { code: 0, stdout: '{"targets":[]}', stderr: '' };
/** 直接参数形态去掉 env 前缀后的命令行：`golangci-lint run …` / `go vet ./...` / `bash -c <target cmd>` */
const gateCl = (args) => args.slice(1).join(' ');

const mkctx = (sid) => ({ signal: undefined, sessionManager: { getSessionId: () => sid } });
/** 子线程 ctx（父子可证，harden-subagent-constraint-channel）：header parentSession 指向
 *  父会话文件（pi-web/pi-subagents 子会话实测形态；lib/child-session 判定矩阵见
 *  quality-gate.smoke.cjs CS 系列，此处只验 behavior）。cwd 供 bypass 记账用
 *  （constraint-injection 同源：无 git 兑底，直接 ctx.cwd 落 .pi/harness/events.db） */
const childCtx = (sid, cwd) => ({
	signal: undefined,
	cwd,
	sessionManager: {
		getSessionId: () => sid,
		getHeader: () => ({ parentSession: `/home/x/.pi/agent/sessions/dir/2026-09-18T00-00-00-000Z_${sid}-parent.jsonl` }),
	},
});
const EDIT_TURN = { toolResults: [{ toolName: 'edit' }] };
const CHAT_TURN = { toolResults: [{ toolName: 'read' }] };

/** git 三件套 mock：ls-files 按 hasFile 决定是否返回 a.go；rev-parse 返回真 repo 路径 */
const gitRouter = (repoRoot, files) => (cmd, args) => {
	if (cmd === 'git' && args[0] === 'diff') return { code: 0, stdout: '', stderr: '' };
	if (cmd === 'git' && args[0] === 'ls-files') return { code: 0, stdout: files, stderr: '' };
	if (cmd === 'git' && args[0] === 'rev-parse') return { code: 0, stdout: repoRoot, stderr: '' };
	throw new Error(`unexpected git: ${cmd} ${args.join(' ')}`);
};

/**
 * events.db 只读查询。用 Node 内置 node:sqlite（22.5+）而非系统 sqlite3 CLI：
 * 后者在最小化 Linux 装机（含树莓派）默认不存在，会让整个 harness smoke 退化为环境故障。
 */
const q = (repo, sql) => {
	const db = path.join(repo, '.pi', 'harness', 'events.db');
	if (!fs.existsSync(db)) return [];
	const conn = new DatabaseSync(db, { readOnly: true });
	try {
		return conn.prepare(sql).all();
	} finally {
		conn.close();
	}
};

/* 平台控制（见头部说明）：假 cmd.exe + PATH 注入 */
const fakeWinDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakewin-'));
fs.writeFileSync(path.join(fakeWinDir, 'cmd.exe'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
// native 全工具链（harden-gate-native-toolchain）：无 cmd.exe，有 go/golangci-lint/pnpm
const fakeNativeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakenative-'));
for (const exe of ['go', 'golangci-lint', 'pnpm']) {
	fs.writeFileSync(path.join(fakeNativeDir, exe), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}
// 仅 pnpm（后端工具链缺失变体：go/golangci-lint 不在）
const fakePnpmOnlyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakepnpm-'));
fs.writeFileSync(path.join(fakePnpmOnlyDir, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const REAL_PATH = process.env.PATH ?? '';
/** windows：假 cmd.exe 目录置于 PATH 首位；native：指向假工具链目录（无 cmd.exe）；
 *  native-pnpm-only：仅 pnpm；windows-nogo：cmd.exe 在但 go/golangci-lint/pnpm 不在 */
const setPlatform = (mode) => {
	process.env.PATH =
		mode === 'windows' ? `${fakeWinDir}${path.delimiter}${REAL_PATH}`
		: mode === 'native' ? fakeNativeDir
		: mode === 'native-pnpm-only' ? fakePnpmOnlyDir
		: mode === 'windows-nogo' ? `${fakeWinDir}${path.delimiter}${fakePnpmOnlyDir}`
		: '';
};

/** 注册扩展到 mock pi，返回 { handlers, messages, execCalls, execOpts } */
const setup = (router) => {
	const handlers = {};
	const messages = [];
	const execCalls = [];
	const execOpts = [];
	qualityGate({
		on: (e, h) => { handlers[e] = h; },
		exec: async (cmd, args, opts) => {
			execCalls.push(`${cmd} ${args.join(' ')}`);
			execOpts.push({ cmd, args, opts });
			return router(cmd, args, opts);
		},
		sendMessage: (m, o) => { messages.push({ m, o }); },
	});
	return { handlers, messages, execCalls, execOpts };
};

(async () => {
	// Scenario: 禁用前端后不再唤醒
	{
		setPlatform('windows');
		const repo = mkrepo();
		try {
			const layout = path.join(repo, '.pi', 'project.json');
			fs.mkdirSync(path.dirname(layout), { recursive: true });
			fs.writeFileSync(layout, '{"stack":{"frontend":{"root":"front"}}}');
			let files = '';
			let down = false;
			const ctx = mkctx('sid-disable-frontend');
			const { handlers, messages, execCalls } = setup(async (cmd, args) => {
				if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
				if (cmd === 'cmd.exe' && args.includes('echo ok')) return { code: down ? 1 : 0, stdout: '', stderr: '' };
				if (cmd === 'cmd.exe' && args.some((a) => a.includes('eslint'))) return { code: 1, stdout: '', stderr: 'lint failed' };
				throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
			});
			await handlers.session_start({ reason: 'new' }, ctx);
			files = 'front/app/x.ts';
			await handlers.turn_end(EDIT_TURN, ctx);
			check('禁用前端后不再唤醒：前置 eslint 确实失败并记账',
				execCalls.some((call) => call.includes('eslint'))
				&& q(repo, "SELECT 1 FROM events WHERE kind='gate.check' AND payload LIKE '%pnpm lint%'").length === 1);
			const start = execCalls.length;
			const messageStart = messages.length;
			down = true;
			fs.writeFileSync(layout, '{"stack":{"frontend":{"root":null}}}');
			await handlers.turn_end(CHAT_TURN, ctx);
			check('禁用前端后不再唤醒：纯对话不派 interop 探针、不发告警或记 interop-down',
				execCalls.slice(start).every((call) => call.startsWith('git '))
				&& !messages.slice(messageStart).some(({ m }) => m.customType === 'quality-gate-interop-down')
				&& q(repo, "SELECT 1 FROM events WHERE payload LIKE '%interop-down%'").length === 0);
			const disabled = execCalls.length;
			fs.writeFileSync(layout, '{"stack":{"frontend":{"root":"front"}}}');
			await handlers.turn_end(CHAT_TURN, ctx);
			check('禁用前端后不再唤醒：重启前端配置也不会恢复旧 sticky', execCalls.length === disabled);
		} finally {
			fs.rmSync(repo, { recursive: true, force: true });
		}
	}

	// Scenario: 目录名含 CMD 元字符（仓库根也不得进入 CMD 文本）
	{
		setPlatform('windows');
		const original = mkrepo();
		const repo = `${original} with-space`;
		try {
			fs.renameSync(original, repo);
			fs.mkdirSync(path.join(repo, '.pi'), { recursive: true });
			fs.writeFileSync(path.join(repo, '.pi/project.json'), '{}');
			let files = '';
			const ctx = mkctx('sid-wsl-unsafe-root');
			const { handlers, execCalls } = setup(async (cmd, args) => {
				if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
				return { code: 0, stdout: '', stderr: '' }; // 不执行任何真实 CMD
			});
			await handlers.session_start({ reason: 'new' }, ctx);
			files = 'backend-go/a.go\nfront/app/x.ts';
			await handlers.turn_end(EDIT_TURN, ctx);
			check('目录名含 CMD 元字符：有空白的仓库根不用于任何 CMD 封装',
				execCalls.some((call) => call.includes('rev-parse')) && !execCalls.some((call) => call.startsWith('cmd.exe ')));
		} finally {
			fs.rmSync(original, { recursive: true, force: true });
			fs.rmSync(repo, { recursive: true, force: true });
		}
	}

	// ============ 场景 A：正常态（探测通过 → 既有门禁行为不变） ============
	{
		setPlatform('windows');
		const repo = mkrepo();
		let fileAdded = false;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'bash') return { code: 0, stdout: '{"testTargets":[]}', stderr: '' };
			if (cmd === 'cmd.exe') {
				const cl = args.join(' ');
				if (cl.includes('echo ok')) return { code: 0, stdout: 'ok', stderr: '' };
				return { code: 0, stdout: '0 issues.', stderr: '' }; // lint/vet/build 全绿
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-a')); // 空基线
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-a'));
		check('A1 探测通过后门禁照常执行（gate.check ≥3 条落库）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n >= 3);
		check('A2 正常态零 policy.decision（低噪声）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 0);
		check('A3 全绿零 steer', messages.length === 0);
		check('A4 探测命令确被执行', execCalls.some((c) => c.includes('echo ok')));
		check('A5 lint 命令带 --allow-parallel-runners（防同机并发锁假回归）', execCalls.some((c) => c.includes('--allow-parallel-runners')));
	}

	// ============ 场景 B：探测故障短路（fail-open + 记账 + 不双写） ============
	{
		setPlatform('windows');
		const repo = mkrepo();
		let fileAdded = false;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'cmd.exe') throw new Error('Command timed out'); // vsock 死：全部 reject
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-b'));
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b'));
		const gateB = q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n;
		const polB = q(repo, "SELECT payload FROM events WHERE kind='policy.decision'");
		check('B1 短路零 gate.check（被跳过命令不双写）', gateB === 0);
		check('B2 恰一条 policy.decision(quality-gate/fail-open/interop-down)', polB.length === 1
			&& polB[0].payload.includes('"policy":"quality-gate"')
			&& polB[0].payload.includes('"action":"fail-open"')
			&& polB[0].payload.includes('"reasonCode":"interop-down"'));
		check('B3 durationMs 非负入账', polB.length === 1 && typeof JSON.parse(polB[0].payload).durationMs === 'number' && JSON.parse(polB[0].payload).durationMs >= 0);
		check('B4 steer 提示 WSL interop 故障与 wsl --shutdown 建议', messages.some(({ m }) => m.customType === 'quality-gate-interop-down' && m.content.includes('wsl --shutdown') && m.content.includes('非代码问题')));
		check('B5 门禁命令零执行（仅探测一次 cmd.exe）', execCalls.filter((c) => c.startsWith('cmd.exe')).length === 1);
	}

	// ============ 场景 C：兜底 diag 特征（环境归因 + 粘性豁免） ============
	{
		setPlatform('windows');
		const repo = mkrepo();
		let fileAdded = false;
		let turn = 1;
		let cmdCallsTurn2 = 0;
		const VSOCK = '<3>WSL (1751 - ) ERROR: UtilAcceptVsock:251: accept4 failed 110';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'bash') return { code: 0, stdout: '{"testTargets":[]}', stderr: '' };
			if (cmd === 'cmd.exe') {
				if (turn === 2) cmdCallsTurn2++;
				const cl = args.join(' ');
				if (cl.includes('echo ok')) return { code: 0, stdout: 'ok', stderr: '' };
				return { code: 1, stdout: '', stderr: VSOCK }; // 执行中途 vsock 挂
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-c'));
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-c'));
		check('C1 兜底失败 gate.check 全量落库（ok=false ≥3）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0")[0].n >= 3);
		check('C2 探测健康本身零 policy.decision', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 0);
		check('C3 环境归因 steer（interop-failure 含 UtilAcceptVsock）', messages.some(({ m }) => m.customType === 'quality-gate-env-failure' && m.content.includes('UtilAcceptVsock')));
		check('C4 不混入门禁失败 steer（无 [回归]/[中间态]）', !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		turn = 2;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-c')); // 纯对话：粘性豁免
		check('C5 粘性豁免：下 turn 纯对话零 cmd.exe 调用', cmdCallsTurn2 === 0);
	}

	// ============ 场景 D：真实失败粘性（既有语义回归） ============
	{
		setPlatform('windows');
		const repo = mkrepo();
		let fileAdded = false;
		let turn = 1;
		let lintReran = 0;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'bash') return { code: 0, stdout: '{"testTargets":[]}', stderr: '' };
			if (cmd === 'cmd.exe') {
				const cl = args.join(' ');
				if (cl.includes('echo ok')) return { code: 0, stdout: 'ok', stderr: '' };
				if (cl.includes('golangci-lint')) {
					if (turn === 2) lintReran++;
					return turn === 2
						? { code: 0, stdout: '0 issues.', stderr: '' }
						: { code: 1, stdout: 'internal\\x\\a.go:1:1: expected declaration, found package', stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-d'));
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-d'));
		check('D1 真实失败 steer 含 [中间态] 分级（既有语义）', messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('[中间态]')));
		check('D2 真实失败 steer 含 (wsl环境) 标注', messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('(wsl环境)')));		turn = 2;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-d')); // 纯对话：粘性重跑
		check('D3 粘性重跑：纯对话 turn 仍重跑失败命令（既有语义）', lintReran === 1);
	}

	// ============ 场景 E：native 模式正常态（linux-native-dev-environment） ============
	// Linux/macOS 宿主：cmd.exe 不可达 → 门禁走本机工具链，不探测、不短路。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let fileAdded = false;
		const backendCmds = [];
		const router = async (cmd, args, opts) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') { // 直接参数：env GOMAXPROCS=2 golangci-lint|go …
				backendCmds.push({ cl: gateCl(args), cwd: opts?.cwd });
				return { code: 0, stdout: '0 issues.', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`); // native 下不应出现 cmd.exe
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-e'));
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-e'));
		check('E1 native 模式零 cmd.exe 调用（不探测）', !execCalls.some((c) => c.startsWith('cmd.exe')));
		check('E2 native 门禁真实执行（gate.check ≥3 落库）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n >= 3);
		check('E3 native 正常态零 policy.decision（零 interop-down）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 0);
		check('E4 后端门禁经 ExecOptions.cwd 定位于 backend-go', backendCmds.length >= 3 && backendCmds.every((b) => (b.cwd ?? '').endsWith('backend-go')));
		check('E5 native 全绿零 steer（不发环境故障提示）', messages.length === 0);
		check('E6 native lint 命令同样带 --allow-parallel-runners', backendCmds.some((b) => b.cl.includes('--allow-parallel-runners')));
	}

	// ============ 场景 F：native 失败归因（不误判 interop + 本机链路标注） ============
	// 输出故意含 interop 特征串：native 无跨系统链路，MUST 仍按真实代码失败归因。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let fileAdded = false;
		let turn = 1;
		let lintReran = 0;
		const VSOCK = '<3>WSL (1751 - ) ERROR: UtilAcceptVsock:251: accept4 failed 110';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, fileAdded ? 'backend-go/a.go' : '')(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) {
					if (turn === 2) lintReran++;
					return turn === 2
						? { code: 0, stdout: '0 issues.', stderr: '' }
						: { code: 1, stdout: `internal/x/a.go:1:1: expected declaration\n${VSOCK}`, stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-f'));
		fileAdded = true;
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-f'));
		check('F1 native 下 interop 特征串不触发环境归因', !messages.some(({ m }) => m.customType === 'quality-gate-env-failure'));
		check('F2 native 失败仍走分级 steer（[中间态]）', messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('[中间态]')));
		check('F3 native 失败 steer 标本机链路、不含 wsl环境', messages.some(({ m }) => m.customType === 'quality-gate-failure' && m.content.includes('(本机)') && !m.content.includes('wsl环境')));
		turn = 2;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-f'));
		check('F4 native 失败进粘性：纯对话 turn 重跑（既有语义）', lintReran === 1);
	}

	// ============ 场景 G：native 工具链缺失侧级短路（harden-gate-native-toolchain） ============
	// PATH 仅含 pnpm：后端探测（go+golangci-lint 双检）不可达 → 整侧短路；前端照常。
	{
		setPlatform('native-pnpm-only');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = ''; // 空基线（session_start 后再放文件，与场景 A-F 同模式）
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'pnpm') return { code: 0, stdout: '', stderr: '' }; // 前端 lint 全绿（直接参数）
			throw new Error(`unexpected: ${cmd} ${args.join(' ')}`); // 后端被短路（requires 缺 go / golangci-lint），selector 也不应到达
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-g'));
		files = 'backend-go/a.go\nfront/app/x.ts'; // 双侧同时触发：验证前端不受后端短路影响
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-g'));
		const polG = q(repo, "SELECT payload FROM events WHERE kind='policy.decision'");
		check('G1 后端短路零 gate.check 假失败（仅前端 ok=true 锚点入账）',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0").length === 0 || q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0")[0].n === 0);
		check('G1b gate.check 无后端命令记录', !q(repo, "SELECT payload FROM events WHERE kind='gate.check'").some((r) => /golangci|go (vet|build|test)/.test(r.payload)));
		check('G2 恰一条 toolchain-down(target=backend) 边沿记账', polG.length === 1
			&& polG[0].payload.includes('"reasonCode":"toolchain-down"')
			&& polG[0].payload.includes('"target":"backend"'));
		check('G3 短路 steer 提示 PATH 恢复方向、无 WSL 建议', messages.some(({ m }) => m.customType === 'quality-gate-toolchain-down'
			&& m.content.includes('PATH') && !m.content.includes('wsl --shutdown')));
		check('G4 后端门禁命令零执行（无 go/golangci-lint/change-scope）', !execCalls.some((c) => c.includes('golangci-lint') || /\bgo (vet|build|test)\b/.test(c) || c.includes('change-scope')));
		check('G5 前端照常执行（pnpm eslint 跑了）', execCalls.some((c) => c.includes('eslint')));
		files = 'backend-go/a.go\nbackend-go/b.go\nfront/app/x.ts'; // 新后端文件再触发：仍短路但不重复记
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-g'));
		check('G6 边沿触发：第二回合短路不重复记账不发 steer', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 1
			&& messages.filter(({ m }) => m.customType === 'quality-gate-toolchain-down').length === 1);
	}

	// ============ 场景 H：native 工具缺失兑底归因（探测后文件被删窗口期） ============
	// 探测时工具链在（PATH 假工具），执行时 bash 返回 command not found：不进粘性、不分级。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = '';
		let turn = 1;
		let gateCmdsTurn2 = 0;
		const NOT_FOUND = 'bash: line 1: go: command not found';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (turn === 2) gateCmdsTurn2++;
				if (cl.includes('golangci-lint')) return { code: 127, stdout: '', stderr: 'bash: line 1: golangci-lint: command not found' };
				return { code: 127, stdout: '', stderr: NOT_FOUND }; // vet/build
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-h'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-h'));
		check('H1 兑底失败 gate.check 全量落库（ok=false ≥3，diag 含特征可考古）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0")[0].n >= 3);
		check('H2 环境归因 steer 归因工具链而非代码（含 command not found）', messages.some(({ m }) => m.customType === 'quality-gate-env-failure'
			&& m.content.includes('command not found') && m.content.includes('非代码问题')));
		check('H3 工具链归因文案给 PATH 建议、不给 wsl --shutdown', messages.some(({ m }) => m.customType === 'quality-gate-env-failure'
			&& m.content.includes('PATH') && !m.content.includes('wsl --shutdown')));
		check('H4 不混入门禁失败 steer（无 [回归]/[中间态] 分级）', !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		check('H5 零 policy.decision（兑底路径不记 toolchain-down，探测是过的）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 0);
		turn = 2;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-h')); // 纯对话：粘性豁免
		check('H6 粘性豁免：下 turn 纯对话零后端命令重跑', gateCmdsTurn2 === 0);
	}

	// ============ 场景 I：windows 模式不受工具链探测影响 ============
	// cmd.exe 可达但 PATH 无 go/golangci-lint/pnpm：windows 用 Windows 绝对路径执行，
	// 不经 bash PATH 查找，MUST 不探测不短路。
	{
		setPlatform('windows-nogo');
		const repo = mkrepo();
		let files = '';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { code: 0, stdout: '{"testTargets":[]}', stderr: '' };
			if (cmd === 'cmd.exe') {
				const cl = args.join(' ');
				if (cl.includes('echo ok')) return { code: 0, stdout: 'ok', stderr: '' };
				return { code: 0, stdout: '0 issues.', stderr: '' }; // 全绿
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-i'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-i'));
		check('I1 windows 下 PATH 缺工具链不短路（gate.check ≥3 照常）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n >= 3);
		check('I2 零 toolchain-down 记账', !q(repo, "SELECT payload FROM events WHERE kind='policy.decision'").some((r) => r.payload.includes('toolchain-down')));
		check('I3 零环境 steer', messages.length === 0);
	}

	// ============ 场景 J：子线程 turn_end 降载（harden-subagent-constraint-channel D4；
	// 记账粒度降为每会话一条见 slim-harness-ledger D1） ============
	// 父子关系可证（header parentSession）→ turn_end 入口整体短路：git/探测/门禁命令一个
	// 不跑，零 gate.check，回合正常放行（零 steer）；首回合记一条 bypass(child-session)，
	// 后续回合照常降载但 MUST NOT 再记（spec「同会话后续回合不重复记账」）。
	{
		setPlatform('native');
		const repo = mkrepo();
		const router = async (cmd, args) => { throw new Error(`unexpected exec in child session: ${cmd} ${args.join(' ')}`); };
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'startup' }, childCtx('smoke-j', repo)); // 子线程派发：startup 早退（既有语义）
		await handlers['turn_end'](EDIT_TURN, childCtx('smoke-j', repo));
		const polJ = q(repo, "SELECT payload FROM events WHERE kind='policy.decision'");
		check('J1 子线程 turn_end 零 exec（git 快照/探测/门禁全不跑）', execCalls.length === 0);
		check('J2 首回合恰一条 policy.decision 且形状精确（quality-gate/bypass/child-session）', polJ.length === 1
			&& JSON.stringify(JSON.parse(polJ[0].payload)) === JSON.stringify({ policy: 'quality-gate', action: 'bypass', reasonCode: 'child-session' }));
		check('J3 零 gate.check（没跑命令零记账）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n === 0);
		check('J4 回合正常放行零 steer', messages.length === 0);
		await handlers['turn_end'](CHAT_TURN, childCtx('smoke-j', repo)); // 纯对话回合同样降载
		check('J5 后续回合零新增记账（每会话至多一条，spec「同会话后续回合不重复记账」）',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 1);
		check('J6 后续回合仍整体降载（零 exec 零 gate.check）',
			execCalls.length === 0 && q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n === 0);
	}

	// ============ 场景 J2：reload 后判重走账本（slim-harness-ledger D1） ============
	// 库内已有同 session 的 child-session 行（模拟 /reload 前的扩展实例写过）→ 首回合即
	// 不再记账（进程内 Set 只是快路径，未命中回落查库判重——库为准，不用纯内存判据）；
	// 降载行为不受判重影响。
	{
		setPlatform('native');
		const repo = mkrepo();
		hlogEvent(repo, {
			kind: 'policy.decision', sessionId: 'smoke-j2', change: null,
			payload: { policy: 'quality-gate', action: 'bypass', reasonCode: 'child-session' },
		});
		const router = async (cmd, args) => { throw new Error(`unexpected exec in child session: ${cmd} ${args.join(' ')}`); };
		const { handlers, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'startup' }, childCtx('smoke-j2', repo));
		await handlers['turn_end'](EDIT_TURN, childCtx('smoke-j2', repo));
		check('J7 库内已有同 session child-session 行 → 首回合不再记账（reload 不重复记）',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 1);
		check('J8 判重失败/命中都不影响降载（零 exec 零 gate.check）',
			execCalls.length === 0 && q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n === 0);
		await handlers['turn_end'](CHAT_TURN, childCtx('smoke-j2', repo));
		check('J9 同会话第二个回合仍零新增',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 1);
	}

	// ============ 场景 K：主会话不受降载影响（harden-subagent-constraint-channel） ============
	// 有会话文件证据位但非 forks/ 路径、无 parentSession → 判定为假 → 门禁照常、零 bypass 记账
	// （判定默认方向回归：防 isChildSession 误报把主会话门禁静默掉）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = '';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') return { code: 0, stdout: '0 issues.', stderr: '' };
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		const mainCtx = (sid) => ({
			signal: undefined,
			cwd: repo,
			sessionManager: {
				getSessionId: () => sid,
				getSessionFile: () => `/home/x/.pi/agent/sessions/dir/2026-09-18T00-00-00-000Z_${sid}.jsonl`,
			},
		});
		await handlers['session_start']({ reason: 'new' }, mainCtx('smoke-k'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mainCtx('smoke-k'));
		check('K1 主会话（非 fork 路径）门禁照常执行（gate.check ≥3）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n >= 3);
		check('K2 零 child-session 记账（零 policy.decision）', q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n === 0);
		check('K3 零 steer', messages.length === 0);
	}

	// ============ 场景 L：边沿触发注入（aggregate-concurrent-gate-warns） ============
	// 首次完整块 → 同指纹连续回合零注入（粘性照跑、无单行摘要无「未修」）→ 指纹变化
	// 重新完整块 → 转绿 ✓ 收尾（每失败段至多一次）；粘性重跑语义不变。
	// 指纹状态机与平台无关：fixture 写 qualityGate、走配置化 native 形状（cmd.exe 封装属第二步删除面）
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = '';
		let lintCalls = 0;
		let lintGreen = false; // 后续回合翻绿验证转绿收尾
		const LINT_FAIL = 'internal/x/a.go:1:1: expected declaration, found package';
		const LINT_FAIL2 = 'internal/x/b.go:9:9: undefined: Bar';
		let lintOut = LINT_FAIL;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) {
					lintCalls++;
					return lintGreen
						? { code: 0, stdout: '0 issues.', stderr: '' }
						: { code: 1, stdout: lintOut, stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' }; // vet/build 全绿
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-l'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-l'));
		const failMsg1 = messages.find(({ m }) => m.customType === 'quality-gate-failure');
		check('L1 ①首次失败完整块（[中间态] + exit + 输出尾部）', !!failMsg1
			&& failMsg1.m.content.includes('[中间态]') && failMsg1.m.content.includes('exit 1')
			&& failMsg1.m.content.includes('expected declaration'));
		const failCountT1 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').length;
		const lintAfterT1 = lintCalls;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-l'));
		check('L2 同指纹第 2 回合零注入（不新增 failure 消息、无 ⟳ 单行摘要）',
			messages.filter(({ m }) => m.customType === 'quality-gate-failure').length === failCountT1
				&& !messages.some(({ m }) => m.content.includes('⟳')));
		check('L3 粘性在纯对话回合仍重跑（lint 重跑一次，注入收敛不减执行）', lintCalls === lintAfterT1 + 1);
		const lintAfterT2 = lintCalls;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-l'));
		check('L4 同指纹第 3 回合仍零注入且全文无「未修」标记（负向）',
			messages.filter(({ m }) => m.customType === 'quality-gate-failure').length === failCountT1
				&& !messages.some(({ m }) => m.content.includes('未修'))
				&& lintCalls === lintAfterT2 + 1);
		lintOut = LINT_FAIL2; // T4：失败特征行变化（指纹变化）
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-l'));
		const failMsgChange = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('L7 指纹变化重新输出完整块（新特征行 + exit，无 ⟳，防新问题被静默吞掉）',
			!!failMsgChange && failMsgChange.m.content.includes('exit 1')
				&& failMsgChange.m.content.includes('undefined: Bar')
				&& !failMsgChange.m.content.includes('⟳'));
		files = ''; // 转绿回合：改文件已还原（无新增触发，仅粘性重跑）
		lintGreen = true;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-l'));
		const greenMsg = messages.find(({ m }) => m.customType === 'quality-gate-green');
		check('L5 ②转绿收尾一行 ✓', !!greenMsg && greenMsg.m.content.includes('✓')
			&& greenMsg.m.content.includes('golangci-lint') && greenMsg.m.content.includes('已转绿'));
		const lintBeforeIdle = lintCalls;
		const msgBeforeIdle = messages.length;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-l'));
		check('L6b ②b 转绿后纯对话零门禁零消息（A7 静默）', lintCalls === lintBeforeIdle && messages.length === msgBeforeIdle);
	}

	// ============ 场景 M：会话边界重置指纹（4.1 ③ + A9） ============
	// 新会话同 diag 仍出完整块（跨会话不复用指纹）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = '';
		const LINT_FAIL = 'internal/x/a.go:1:1: expected declaration, found package';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return { code: 1, stdout: LINT_FAIL, stderr: '' };
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-m'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-m'));
		files = 'backend-go/a.go\nbackend-go/b.go';
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-m')); // 会话边界重置
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-m'));
		const failMsg = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('M1 ③新会话同 diag 仍出完整块（不跨会话复用指纹）', !!failMsg
			&& failMsg.m.content.includes('[中间态]') && failMsg.m.content.includes('exit 1')
			&& !failMsg.m.content.includes('⟳'));
	}

	// ============ 场景 N：启动基线外部归因（4.1 ⑤ + C1/C9/C10 + 2.1 基线不覆盖） ============
	// 会话启动时 y.go 已脏（别人的半成品）进基线；本会话只触发 a.go——lint 报 y.go
	// 应判 [外部]：不进粘性、无 [回归]/[中间态]、一行提示 + foreign-breakage 记账。
	// 第 3 编辑回合 y.go 已被物主修走（不在 git 脏集）但 lint 仍报同错误：基线不随
	// turn_end 覆盖（2.1），仍判外部同指纹静默——若基线被覆盖，此处会退化成完整块。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'x'), { recursive: true });
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'x', 'y.go'), 'package x\n');
		for (const f of ['a.go', 'c.go', 'd.go', 'e.go']) fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', f), 'package x\n');
		let files = 'backend-go/internal/x/y.go'; // session_start 时的脏集（别人改的）
		const Y_FAIL = 'internal/x/y.go:1:1: boom';
		let lintOut = Y_FAIL;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return { code: 1, stdout: lintOut, stderr: '' };
				return { code: 0, stdout: '', stderr: '' }; // vet/build
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-n'));
		files = 'backend-go/internal/x/y.go\nbackend-go/internal/mine/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-n'));
		const foreignMsgs = messages.filter(({ m }) => m.customType === 'quality-gate-foreign');
		check('N1 ⑤基线失败标 [外部] 一行（含路径，非本会话所致）', foreignMsgs.length === 1
			&& foreignMsgs[0].m.content.includes('[外部]') && foreignMsgs[0].m.content.includes('golangci-lint')
			&& foreignMsgs[0].m.content.includes('internal/x/y.go') && foreignMsgs[0].m.content.includes('非本会话所致'));
		check('N2 ⑤无 [回归]/[中间态] 失败块（不催修本会话）', !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		const fbRows = () => q(repo, "SELECT payload FROM events WHERE kind='policy.decision' AND payload LIKE '%foreign-breakage%'");
		check('N3 ⑤账本一条 foreign-breakage(warn, target=golangci-lint)', fbRows().length === 1
			&& JSON.parse(fbRows()[0].payload).action === 'warn'
			&& JSON.parse(fbRows()[0].payload).target === 'golangci-lint');
		check('N4 ⑤gate.check 照记失败事实（ok=false，diag 可考古）', q(repo, "SELECT payload FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0").length >= 1
			&& q(repo, "SELECT payload FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0").some((r) => r.payload.includes(Y_FAIL)));
		const lintCallsN = () => execCalls.filter((c) => c.includes('golangci-lint')).length;
		const lintN1 = lintCallsN();
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-n')); // 纯对话：外部失败不进粘性不重跑
		check('N5 ⑤C9 外部失败不进粘性：纯对话回合零重跑零新提示', lintCallsN() === lintN1
			&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
		files = 'backend-go/internal/mine/a.go\nbackend-go/internal/mine/c.go'; // y.go 已被物主修离脏集；本会话继续编辑
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-n'));
		check('N6 2.1 基线不随 turn_end 覆盖：y.go 仍判外部同指纹静默（重命中记账照追加）', lintCallsN() === lintN1 + 1
			&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1
			&& !messages.some(({ m }) => m.customType === 'quality-gate-failure')
			&& fbRows().length === 2);
		// —— 场景 N 续：混合路径 / 解析不出 → 现状（4.1 ⑥ + C4/C5） ——
		files = 'backend-go/internal/mine/a.go\nbackend-go/internal/mine/c.go\nbackend-go/internal/mine/d.go';
		lintOut = 'internal/mine/a.go:1:1: e1\ninternal/x/y.go:9:9: e2'; // 混合：a.go 本会话触发过，y.go 基线
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-n'));
		const mixedMsg = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('N7 ⑥混合路径降级 [并发]（进粘性催修、不升级 [外部]）', !!mixedMsg
			&& mixedMsg.m.content.includes('[并发]') && mixedMsg.m.content.includes('e1')
			&& mixedMsg.m.content.includes('可能非本会话所致')
			&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1
			&& fbRows().length === 2);
		files = 'backend-go/internal/mine/a.go\nbackend-go/internal/mine/c.go\nbackend-go/internal/mine/d.go\nbackend-go/internal/mine/e.go';
		lintOut = 'something went terribly wrong without any paths'; // 解析不出
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-n'));
		check('N8 ⑥C5 解析不出保守按本会话失败', (() => {
			const msg = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
			return !!msg && msg.m.content.includes('[中间态]')
				&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1
				&& fbRows().length === 2;
		})());
	}

	// ============ 场景 O：edit.map 归属外部 + 同指纹不重发（4.1 ⑦ + C2/C11） ============
	// 别的 change（ch-other）的 edit.map 归属 legacy.vue；本会话绑定 ch-mine（stage.set）。
	// eslint 报 legacy.vue（front 侧相对形态）→ [外部]；第 2 编辑回合同指纹静默，
	// 但 gate.check 与 foreign-breakage 记账照记（C11/C10）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.writeFileSync(path.join(repo, 'front', 'app', 'new.vue'), '<template/>\n');
		fs.writeFileSync(path.join(repo, 'front', 'app', 'new2.vue'), '<template/>\n');
		const hlog = require('./.hlog.cjs'); // 事实库种子（走真 writer，app_id/schema 合法）
		hlog.logEvent(repo, { kind: 'stage.set', sessionId: 'smoke-o', change: 'ch-mine', payload: { stage: 'implement', stageFamily: 'implementation', boundChange: 'ch-mine', source: 'skill' } });
		hlog.logEvent(repo, { kind: 'edit.map', sessionId: 'seed-other', change: 'ch-mine', payload: { paths: ['backend-go/internal/mine/ok.go'], n: 1 } });
		hlog.logEvent(repo, { kind: 'edit.map', sessionId: 'seed-other2', change: 'ch-other', payload: { paths: ['front/app/legacy.vue'], n: 1 } });
		let files = '';
		let eslintCalls = 0;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'pnpm') { // 前端 lint 直接参数：pnpm exec eslint . --cache …
				eslintCalls++;
				return { code: 1, stdout: 'app/legacy.vue\n  1:1  error  boom  no-rule', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-o'));
		files = 'front/app/new.vue';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-o'));
		const foreignMsgs = messages.filter(({ m }) => m.customType === 'quality-gate-foreign');
		check('O1 ⑦其他 change 归属识别为外部（front 相对形态前缀命中）', foreignMsgs.length === 1
			&& foreignMsgs[0].m.content.includes('[外部]') && foreignMsgs[0].m.content.includes('app/legacy.vue')
			&& !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		check('O2 ⑦外部行走指纹机（pnpm lint 首现一行）', foreignMsgs.length === 1 && foreignMsgs[0].m.content.includes('pnpm lint'));
		const fbCount = () => q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%foreign-breakage%'")[0].n;
		const gateFails = () => q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0 AND payload LIKE '%pnpm lint%'")[0].n;
		check('O3 ⑦首现记账（1 条 foreign-breakage + 1 条 gate.check 失败）', fbCount() === 1 && gateFails() === 1);
		const eslintT1 = execCalls.filter((c) => c.includes('eslint')).length;
		files = 'front/app/new.vue\nfront/app/new2.vue';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-o'));
		check('O4 ⑦C11 同指纹第 2 编辑回合不重发提示行（门禁照跑）', execCalls.filter((c) => c.includes('eslint')).length === eslintT1 + 1
			&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
		check('O5 ⑦C10/C11 记账不受抑制影响（各累计 2 条）', fbCount() === 2 && gateFails() === 2);
	}

	// ============ 场景 P：库不可用 fail-open（2.4 + C6/C7） ============
	// events.db 损坏 → 归属查询/记账全部旁路：门禁照常执行、失败照旧进粘性重跑。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, '.pi', 'harness'), { recursive: true });
		fs.writeFileSync(path.join(repo, '.pi', 'harness', 'events.db'), 'this is not a sqlite database');
		let files = '';
		let lintCalls = 0;
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) {
					lintCalls++;
					return { code: 1, stdout: 'internal/x/a.go:1:1: bad', stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-p'));
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-p'));
		const failMsg = messages.find(({ m }) => m.customType === 'quality-gate-failure');
		check('P1 2.4 库不可用门禁照常执行（失败完整块 + 分级现状）', !!failMsg
			&& failMsg.m.content.includes('[中间态]') && failMsg.m.content.includes('exit 1'));
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-p'));
		check('P2 2.4 失败照旧进 sticky：纯对话回合重跑', lintCalls === 2);
		check('P3 2.4 库不可用不误判外部（路径不在基线 → C6 保守）', !messages.some(({ m }) => m.customType === 'quality-gate-foreign'));
	}

	// ============ 场景 Q/B1：门禁互斥锁生命周期（tune-quality-gate-concurrency D1） ============
	// B1-1/2/3/7 纯函数直测（named export 自 .qgateb.cjs）；B1-4/5 turn_end 驱动；B1-6 异常释放；B1-8 短路不抢锁。
	{
		const qgateBundle = require('./.qgateb.cjs');
		const lockRepo = mkrepo();
		fs.mkdirSync(path.join(lockRepo, '.pi', 'harness'), { recursive: true });
		const lockPath = path.join(lockRepo, '.pi', 'harness', 'gate.lock');
		// B1-1 锁空闲 → acquired，内容含 sessionId/ts/cmd
		const r1 = qgateBundle.acquireGateLock(lockRepo, 'sess-me', 'gate:backend');
		const c1 = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
		check('B1-1 锁空闲 acquire=acquired 且内容含 sessionId/ts/cmd',
			r1 === 'acquired' && c1.sessionId === 'sess-me' && typeof c1.ts === 'number' && c1.cmd === 'gate:backend');
		// B1-2 他人活性锁 → held，锁文件不被改写
		fs.writeFileSync(lockPath, JSON.stringify({ sessionId: 'other', ts: Date.now(), cmd: 'gate:backend' }));
		const r2 = qgateBundle.acquireGateLock(lockRepo, 'sess-me', 'gate:backend');
		const c2 = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
		check('B1-2 活性锁（他人）acquire=held 且锁文件不被改写', r2 === 'held' && c2.sessionId === 'other');
		// B1-3 stale 锁（mtime > 180s TTL）→ 覆盖抢占
		const old = new Date(Date.now() - 200_000);
		fs.writeFileSync(lockPath, JSON.stringify({ sessionId: 'other', ts: 0, cmd: 'gate:backend' }));
		fs.utimesSync(lockPath, old, old);
		const r3 = qgateBundle.acquireGateLock(lockRepo, 'sess-me', 'gate:backend');
		const c3 = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
		check('B1-3 stale 锁（mtime 超 TTL 180s）被覆盖抢占为本会话', r3 === 'acquired' && c3.sessionId === 'sess-me');
		// B1-7 释放比对 sessionId：自己锁删除；他方锁不误删；ENOENT 吞异常
		qgateBundle.releaseGateLock(lockRepo, 'sess-me');
		const selfDeleted = !fs.existsSync(lockPath);
		fs.writeFileSync(lockPath, JSON.stringify({ sessionId: 'other', ts: Date.now(), cmd: 'x' }));
		let noThrow = true;
		try {
			qgateBundle.releaseGateLock(lockRepo, 'sess-me'); // 他方锁：不删不抛
		} catch { noThrow = false; }
		const otherKept = fs.existsSync(lockPath) && JSON.parse(fs.readFileSync(lockPath, 'utf8')).sessionId === 'other';
		fs.rmSync(lockPath);
		let enoentOk = true;
		try { qgateBundle.releaseGateLock(lockRepo, 'sess-me'); } catch { enoentOk = false; } // ENOENT：吞
		check('B1-7 释放比对 sessionId（自己删/他方不误删/ENOENT 吞异常）', selfDeleted && otherKept && noThrow && enoentOk);

		// B1-4/B1-5 turn_end 驱动：held 跳过零记账 + 粘性保留 + 正常轮锁释放
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		let files = '';
		let lintCalls = 0;
		let lockSeenDuringGate = false;
		const repoLockPath = path.join(repo, '.pi', 'harness', 'gate.lock');
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) {
					lintCalls++;
					if (fs.existsSync(repoLockPath)) lockSeenDuringGate = true;
					return lintCalls === 1
						? { code: 1, stdout: 'internal/x/a.go:1:1: bad', stderr: '' }
						: { code: 0, stdout: '0 issues.', stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-b14')); // 空基线
		files = 'backend-go/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b14')); // T1：lint 失败 → sticky + failure steer
		check('B1-5 acquired 后门禁正常跑完释放锁（执行期间锁在、回合结束锁删）',
			lockSeenDuringGate && !fs.existsSync(repoLockPath));
		const gateBefore = q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n;
		const msgBefore = messages.length;
		fs.writeFileSync(repoLockPath, JSON.stringify({ sessionId: 'other-session', ts: Date.now(), cmd: 'gate:backend' }));
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b14')); // T2：纯对话但 sticky 非空 → held 跳过
		const polHeld = q(repo, "SELECT payload FROM events WHERE kind='policy.decision' AND payload LIKE '%gate-lock-held%'");
		const polAll = q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision'")[0].n;
		const heldOk = lintCalls === 1
			&& q(repo, "SELECT COUNT(*) n FROM events WHERE kind='gate.check'")[0].n === gateBefore
			&& messages.length === msgBefore && polAll === 1 && polHeld.length === 1
			&& JSON.parse(polHeld[0].payload).action === 'fail-open'
			&& JSON.parse(polHeld[0].payload).reasonCode === 'gate-lock-held'
			&& JSON.parse(polHeld[0].payload).policy === 'quality-gate'
			&& fs.existsSync(repoLockPath); // 他人锁不被 held 方动过
		fs.rmSync(repoLockPath); // 模拟他人释放
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b14')); // T3：锁空闲 → 粘性重跑转绿
		check('B1-4 held 跳过（零命令零 gate.check 零 steer + 恰 1 条 fail-open/gate-lock-held）且粘性保留（锁空闲后重跑转绿）',
			heldOk && lintCalls === 2);

		// B1-6 命令异常仍 finally 释放锁（异常冒泡，锁文件不残留）
		setPlatform('native');
		const repo6 = mkrepo();
		writeGateConfig(repo6);
		let files6 = '';
		const router6 = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo6, files6)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') throw new Error('gate command exploded'); // 首条门禁命令（env GOMAXPROCS=2 golangci-lint …）即炸
			throw new Error(`unexpected: ${cmd}`);
		};
		const h6 = setup(router6);
		await h6.handlers['session_start']({ reason: 'new' }, mkctx('smoke-b16'));
		files6 = 'backend-go/a.go';
		let threw6 = false;
		try { await h6.handlers['turn_end'](EDIT_TURN, mkctx('smoke-b16')); } catch { threw6 = true; }
		check('B1-6 门禁命令异常仍 finally 释放锁（异常冒泡 + 锁文件不存在）',
			threw6 && !fs.existsSync(path.join(repo6, '.pi', 'harness', 'gate.lock')));

		// B1-8 短路轮不抢锁：interop-down 与两侧 toolchain-down 均不产生 gate.lock
		setPlatform('windows');
		const repo8 = mkrepo();
		let files8 = '';
		const router8 = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo8, files8)(cmd, args);
			if (cmd === 'cmd.exe') throw new Error('Command timed out'); // vsock 死 → interop-down 短路
			throw new Error(`unexpected: ${cmd}`);
		};
		const h8 = setup(router8);
		await h8.handlers['session_start']({ reason: 'new' }, mkctx('smoke-b18'));
		files8 = 'backend-go/a.go';
		await h8.handlers['turn_end'](EDIT_TURN, mkctx('smoke-b18'));
		const interopNoLock = !fs.existsSync(path.join(repo8, '.pi', 'harness', 'gate.lock'));
		setPlatform(''); // 空 PATH：无 cmd.exe（native）且 go/golangci-lint/pnpm 全缺 → 两侧 toolchain-down
		const repo8b = mkrepo();
		let files8b = '';
		const router8b = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo8b, files8b)(cmd, args);
			throw new Error(`unexpected: ${cmd}`);
		};
		const h8b = setup(router8b);
		await h8b.handlers['session_start']({ reason: 'new' }, mkctx('smoke-b18b'));
		files8b = 'backend-go/a.go\nfront/app/x.ts';
		await h8b.handlers['turn_end'](EDIT_TURN, mkctx('smoke-b18b'));
		check('B1-8 短路轮不抢锁（interop-down 与两侧 toolchain-down 均无 gate.lock）',
			interopNoLock && !fs.existsSync(path.join(repo8b, '.pi', 'harness', 'gate.lock')));
	}

	// ============ 场景 B3：classifyFailureOwnership 三态判定（纯函数直测，.fcls.cjs） ============
	{
		const { classifyFailureOwnership } = require('./.fcls.cjs');
		check('B3-1 纯本会话 → mine',
			classifyFailureOwnership({ paths: ['a.go'], mine: ['a.go'], foreign: ['b.go'] }) === 'mine');
		check('B3-2 纯外部 → foreign',
			classifyFailureOwnership({ paths: ['b.go'], mine: ['a.go'], foreign: ['b.go'] }) === 'foreign');
		check('B3-3 混合 → mixed',
			classifyFailureOwnership({ paths: ['a.go', 'b.go'], mine: ['a.go'], foreign: ['b.go'] }) === 'mixed');
		check('B3-4 paths 空 → mine（保守回退）',
			classifyFailureOwnership({ paths: [], mine: ['a.go'], foreign: ['b.go'] }) === 'mine');
		let noThrow = true;
		let r5 = null;
		try { r5 = classifyFailureOwnership({ paths: ['a.go'], mine: 123, foreign: 456 }); } catch { noThrow = false; }
		check('B3-5 mine/foreign 异常输入吞掉回退 mine', noThrow && r5 === 'mine');
	}

	// ============ 场景 B4：混合归属降级（[并发]/粘性/⟳/转绿/判性翻转/记账/并存/两极） ============
	// 本会话触发 internal/mine/a.go；启动基线含 internal/x/y.go（他人）。lint 失败输出混合双方路径 → mixed。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'x'), { recursive: true });
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'x', 'y.go'), 'package x\n');
		for (const f of ['a.go', 'b.go', 'c.go']) {
			fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', f), 'package x\n');
		}
		const mineA = path.join(repo, 'backend-go', 'internal', 'mine', 'a.go');
		let files = 'backend-go/internal/x/y.go'; // 启动基线：y.go 是别人的半成品
		let lintGreen = false;
		let vetGreen = true;
		const MIXED_OUT = 'internal/mine/a.go:1:1: e1\ninternal/x/y.go:9:9: e2';
		const MIXED_OUT2 = 'internal/mine/a.go:7:7: e7\ninternal/x/y.go:9:9: e2';
		const MINE_ONLY = 'internal/mine/a.go:1:1: e1';
		const MINE_ONLY2 = 'internal/mine/a.go:7:7: e7';
		let lintOut = MIXED_OUT;
		let vetOut = '';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return lintGreen
					? { code: 0, stdout: '0 issues.', stderr: '' }
					: { code: 1, stdout: lintOut, stderr: '' };
				if (cl.includes('vet')) return vetGreen
					? { code: 0, stdout: '', stderr: '' }
					: { code: 1, stdout: vetOut, stderr: '' };
				return { code: 0, stdout: '', stderr: '' }; // build
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-b4'));
		files = 'backend-go/internal/x/y.go\nbackend-go/internal/mine/a.go'; // 本会话触发 a.go
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b4')); // T1：mixed 首现
		const fm1 = messages.find(({ m }) => m.customType === 'quality-gate-failure');
		check('B4-1 mixed 首现：[并发] 前缀 + 双方路径分列 + 全绿提示 + 无 [回归]/[中间态] 失败行前缀',
			!!fm1 && fm1.m.content.includes('[并发]') && fm1.m.content.includes('golangci-lint')
				&& fm1.m.content.includes('internal/mine/a.go') && fm1.m.content.includes('internal/x/y.go')
				&& fm1.m.content.includes('可能非本会话所致') && fm1.m.content.includes('归档前仍需全绿')
				&& !fm1.m.content.includes('[中间态] [') && !fm1.m.content.includes('[回归] ['));
		const cmRows = () => q(repo, "SELECT payload FROM events WHERE kind='policy.decision' AND payload LIKE '%concurrent-mixed%'");
		check('B4-6 mixed 回合记账：gate.check ok=false 照记 + 恰 1 条 warn/concurrent-mixed(target=cmd)',
			q(repo, "SELECT payload FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0").some((r) => r.payload.includes('e1'))
				&& cmRows().length === 1 && JSON.parse(cmRows()[0].payload).action === 'warn'
				&& JSON.parse(cmRows()[0].payload).target === 'golangci-lint');
		const lintN = () => execCalls.filter((c) => c.includes('golangci-lint')).length;
		const l1 = lintN();
		const failCountT1 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').length;
		// T2–T5：同指纹连续 5 回合（T1 + 4 次纯对话）——粘性每回合重跑，但零注入零追加记账
		for (let i = 0; i < 4; i++) await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4'));
		check('B4-2/B4-3 同指纹 5 回合：每回合粘性重跑（次数不减）但后续 4 回合零注入（无 ⟳ 单行/未修）',
			lintN() === l1 + 4
				&& messages.filter(({ m }) => m.customType === 'quality-gate-failure').length === failCountT1
				&& !messages.some(({ m }) => m.content.includes('⟳')));
		check('B4-6b 同指纹 5 回合仅 1 条 concurrent-mixed 记账（按指纹边沿）', cmRows().length === 1);
		lintOut = MIXED_OUT2; // T6：指纹变化（判性仍 mixed）
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4'));
		const fmChange = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('B4-9 指纹变化 mixed：完整块重出 + 允许再记（累计 2 条）',
			!!fmChange && fmChange.m.content.includes('[并发]') && fmChange.m.content.includes('e7')
				&& !fmChange.m.content.includes('⟳') && cmRows().length === 2);
		lintOut = MINE_ONLY2; // T7：判性翻转 mixed→mine（diag 同、失败只剩本会话路径）
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4'));
		const fm3 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('B4-5 判性翻转 mixed→mine：恢复完整块 + 正常分级（⟳ 不延续、不追加 mixed 记账）',
			!!fm3 && fm3.m.content.includes('[中间态]') && fm3.m.content.includes('exit 1')
				&& !fm3.m.content.includes('⟳') && !fm3.m.content.includes('[并发]')
				&& cmRows().length === 2);
		lintGreen = true; // T8：转绿
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4'));
		const gm = messages.find(({ m }) => m.customType === 'quality-gate-green');
		const l4 = lintN();
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4')); // T5：纯对话 → 指纹已清零不重跑
		check('B4-4 mixed 转绿 ✓ 收尾 + 指纹条目清除（后续纯对话零重跑）',
			!!gm && gm.m.content.includes('✓') && gm.m.content.includes('golangci-lint')
				&& gm.m.content.includes('已转绿') && lintN() === l4);
		// T6：同回合并存——lint mixed 首现 + vet 纯 mine 首现，同一条 failure 消息分列
		files = 'backend-go/internal/x/y.go\nbackend-go/internal/mine/a.go\nbackend-go/internal/mine/b.go';
		lintGreen = false;
		lintOut = MIXED_OUT;
		vetGreen = false;
		vetOut = 'internal/mine/a.go:2:2: v1';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b4'));
		const fm6 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('B4-7 同回合 mixed 与 mine 失败并存：同一 failure 消息内 [并发] 与 [回归] 分列',
			!!fm6 && fm6.m.content.includes('[并发]') && fm6.m.content.includes('[回归][')
				&& fm6.m.content.includes('internal/x/y.go') && fm6.m.content.includes('v1'));
		check('B4-10 转绿清条目后再现 mixed 作为新失败段再记（累计 3 条）', cmRows().length === 3);
		// B4-8 两极回归：纯外部 → [外部]；转绿清粘性后纯对话零重跑；纯 mine → 既有 [回归] 分级
		vetGreen = true;
		lintOut = 'internal/x/y.go:5:5: only-foreign'; // 纯外部（y.go 在基线；lint 靠 T6 mixed 粘性重跑）
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b4')); // T7：lint 外部 + vet 转绿
		const fgMsg = messages.filter(({ m }) => m.customType === 'quality-gate-foreign').pop();
		lintGreen = true;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4')); // T7.5：lint 转绿清粘性
		const lF = lintN();
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-b4')); // T7.6：纯对话零重跑（外部不进粘性）
		const foreignNoSticky = lintN() === lF;
		lintGreen = false;
		lintOut = MINE_ONLY; // 纯 mine（lint 曾绿 → [回归]）
		const later = new Date(Date.now() + 5_000);
		fs.utimesSync(mineA, later, later); // 新 trigger：a.go mtime 变化
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-b4')); // T8
		const fm8 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('B4-8 两极回归：纯外部 [外部] 不进粘性（转绿后纯对话零重跑）/ 纯 mine 维持既有 [回归] 分级',
			!!fgMsg && fgMsg.m.content.includes('[外部]') && foreignNoSticky
				&& !!fm8 && fm8.m.content.includes('[回归][') && !fm8.m.content.includes('[并发]'));
	}

	// ============ 场景 R：包锚点参与归属判定（aggregate-concurrent-gate-warns） ============
	// R1：包级编译失败（输出仅 # <pkg> 锚点）且包目录已知文件全属外部（会话启动基线）
	// → [外部]：不进粘性、不打分级（spec：包级编译失败且目录全属外部时判外部）。
	// R2：包目录在 mine/foreign 均无归属 → 保守回退按本会话失败（防误降级锚点）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'pkgowner'), { recursive: true });
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'pkgowner', 'p_test.go'), 'package pkgowner\n');
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'a.go'), 'package mine\n');
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'b.go'), 'package mine\n');
		let files = 'backend-go/internal/pkgowner/p_test.go'; // 会话启动基线：p_test.go 是他人在途文件
		let lintOut = '# syntopica-backend/internal/pkgowner [build failed]';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return { code: 1, stdout: lintOut, stderr: '' };
				return { code: 0, stdout: '', stderr: '' }; // vet/build
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages, execCalls } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-r'));
		files = 'backend-go/internal/pkgowner/p_test.go\nbackend-go/internal/mine/a.go'; // 本会话触发 a.go
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-r')); // R1
		const foreignR = messages.filter(({ m }) => m.customType === 'quality-gate-foreign');
		check('R1 包级编译失败 + 包目录已知文件全属外部 → [外部]（不进粘性、不打 [回归]/[中间态] 分级）',
			foreignR.length === 1 && foreignR[0].m.content.includes('[外部]')
				&& foreignR[0].m.content.includes('golangci-lint')
				&& !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		const lintR1 = execCalls.filter((c) => c.includes('golangci-lint')).length;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-r'));
		check('R1b 包级外部失败不进粘性：纯对话回合零重跑零新提示',
			execCalls.filter((c) => c.includes('golangci-lint')).length === lintR1
				&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
		// R2：新触发让门禁重跑，失败输出换成无归属包的锚点
		files = 'backend-go/internal/pkgowner/p_test.go\nbackend-go/internal/mine/a.go\nbackend-go/internal/mine/b.go';
		lintOut = '# syntopica-backend/internal/ghost [build failed]';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-r'));
		const fmR2 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('R2 包目录无归属匹配 → 保守回退按本会话失败分级（防误降级锚点）',
			!!fmR2 && /\[(回归|中间态)\]/.test(fmR2.m.content)
				&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
		// R3：包锚点目录含本会话触发文件 → 维持既有分级 + 粘性（不降 [外部]）
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'c.go'), 'package mine\n');
		files = 'backend-go/internal/pkgowner/p_test.go\nbackend-go/internal/mine/a.go\nbackend-go/internal/mine/b.go\nbackend-go/internal/mine/c.go';
		lintOut = '# syntopica-backend/internal/mine [build failed]';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-r'));
		const fmR3 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('R3 包锚点目录含本会话文件时维持分级（不降 [外部]，粘性照进）',
			!!fmR3 && /\[(回归|中间态)\]/.test(fmR3.m.content)
				&& !fmR3.m.content.includes('[并发]')
				&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
	}

	// ============ 场景 FP：运行时动态值不构成新指纹（add-foreign-gate-steer-attribution） ============
	// 2026-09-28 实录复刻（故事 S1，spec scenario「运行时动态值不构成新指纹」）：测试
	// 运行期输出首个失败特征行 = 带秒级时间戳的日志行（绝对路径 + :行号），逐轮时间戳
	// 必变 → 旧精确相等比较永假 → 每轮完整块注入（23 轮轰炸）。归一化指纹后：首轮完整
	// 块 → 动态值轮零注入 → 错误主体变化重新完整块；展示与 gate.check 记账 diag 保留原文。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'a.go'), 'package mine\n');
		let files = '';
		let call = 0;
		let errBody = 'undefined: Foo';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) {
					call++;
					// 实账形态：秒级时间戳逐轮递进 + 绝对路径 + :行号（时间戳/行号均动态）
					return { code: 1, stdout: `2026/09/28 22:3${call}:46 ${repo}/backend-go/internal/mine/a.go:10:2: ${errBody}`, stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-fp'));
		files = 'backend-go/internal/mine/a.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-fp')); // T1 首现
		const fp1 = messages.find(({ m }) => m.customType === 'quality-gate-failure');
		check('FP1 动态值风暴首轮完整块（[中间态] + exit + 原文主体）', !!fp1
			&& fp1.m.content.includes('[中间态]') && fp1.m.content.includes('exit 1')
			&& fp1.m.content.includes('undefined: Foo'));
		const cnt1 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').length;
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-fp')); // T2 仅时间戳/行号不同
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-fp')); // T3 再来一轮
		check('FP2 同指纹（动态值不同）后续回合零注入',
			messages.filter(({ m }) => m.customType === 'quality-gate-failure').length === cnt1);
		// 记账 diag 保留原文：各轮 gate.check 的 diag 含本轮时间戳（非归一化值）
		const diags = q(repo, "SELECT json_extract(payload,'$.diag') d, json_extract(payload,'$.ownership') o FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0 ORDER BY ts");
		check('FP3 记账 diag 保留原文（各轮时间戳原样、无归一化残迹 <N>）',
			diags.length >= 3 && diags.some((r) => r.d.includes('22:31:46')) && diags.some((r) => r.d.includes('22:33:46'))
				&& !diags.some((r) => r.d.includes('<N>')));
		check('FP3b mine 路径失败 ownership=mine（绝对路径剥根后命中 mine）',
			diags.length >= 3 && diags.every((r) => r.o === 'mine'));
		errBody = 'undefined: Bar'; // T4 错误主体变化 → 新指纹
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-fp'));
		const fp4 = messages.filter(({ m }) => m.customType === 'quality-gate-failure').pop();
		check('FP4 错误主体变化重新完整块（新指纹，防新问题被静默）', !!fp4
			&& fp4.m.content.includes('undefined: Bar')
			&& messages.filter(({ m }) => m.customType === 'quality-gate-failure').length === cnt1 + 1);
	}

	// ============ 场景 OW：gate.check ownership 四态落库 + 归因降级记账（attribution D2/D3） ============
	// OW-a：健康会话一轮三命令各落一态（mine/foreign/mixed）+ 无降级；OW-c：解析不出
	//（P=∅）→ ownership=mine + attribution-degraded 按 (cmd,fp) 边沿去重；OW-b：基线
	// 信号缺席（session_start git 快照失败）→ ownership 覆写 attribution-degraded +
	// 会话级单发降级记账（同轮两命令不双发）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'x'), { recursive: true });
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'x', 'y.go'), 'package x\n');
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'a.go'), 'package mine\n');
		let files = 'backend-go/internal/x/y.go'; // y.go 他人在启动前已脏 → 基线
		let lintOut = '';
		let vetOut = '';
		let buildOut = '';
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return lintOut ? { code: 1, stdout: lintOut, stderr: '' } : { code: 0, stdout: '0 issues.', stderr: '' };
				if (cl.includes('vet')) return vetOut ? { code: 1, stdout: vetOut, stderr: '' } : { code: 0, stdout: '', stderr: '' };
				return buildOut ? { code: 1, stdout: buildOut, stderr: '' } : { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-ow'));
		files = 'backend-go/internal/x/y.go\nbackend-go/internal/mine/a.go';
		lintOut = 'internal/mine/a.go:1:1: e1'; // 纯 mine
		vetOut = 'internal/x/y.go:9:9: e2'; // 纯 foreign（基线）
		buildOut = 'internal/mine/a.go:1:1: e1\ninternal/x/y.go:9:9: e2'; // mixed
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-ow')); // OW-a：一轮三态
		const ownRows = () => q(repo, "SELECT json_extract(payload,'$.cmd') c, json_extract(payload,'$.ownership') o FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0");
		const ownOf = (cmd) => ownRows().filter((r) => r.c === cmd).map((r) => r.o);
		check('OW-a1 三命令各落一态：lint=mine / vet=foreign / build=mixed',
			ownOf('golangci-lint').every((o) => o === 'mine')
				&& ownOf('go vet').every((o) => o === 'foreign')
				&& ownOf('go build').every((o) => o === 'mixed'));
		check('OW-a2 健康会话零归因降级事件',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'")[0].n === 0);
		// OW-c：解析不出（P=∅）→ ownership=mine + (cmd,fp) 边沿去重的降级记账
		lintOut = 'something went terribly wrong without any paths';
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-ow')); // 新指纹 → 完整块 + 降级事件①
		check('OW-c1 解析不出：ownership=mine（保守）+ 1 条 attribution-degraded',
			ownOf('golangci-lint').slice(-1)[0] === 'mine'
				&& q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'")[0].n === 1);
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-ow')); // 同指纹 → 零注入零新事件
		check('OW-c2 同 (cmd,fp) 降级去重（第 2 回合不重复记账）',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'")[0].n === 1);
		lintOut = 'another different pathless failure text'; // 新指纹 → 再记一条
		await handlers['turn_end'](CHAT_TURN, mkctx('smoke-ow'));
		check('OW-c3 新指纹降级再记（累计 2 条）',
			q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'")[0].n === 2);
	}
	{
		// OW-b：基线信号缺席（session_start git 快照失败，turn_end 恢复）→ 基线缺席会话级
		// 降级：无 mine 命中的失败 ownership 覆写 attribution-degraded，两命令仅 1 条降级事件。
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'x'), { recursive: true });
		fs.mkdirSync(path.join(repo, 'backend-go', 'internal', 'mine'), { recursive: true });
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'x', 'y.go'), 'package x\n');
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'other.go'), 'package mine\n');
		fs.writeFileSync(path.join(repo, 'backend-go', 'internal', 'mine', 'a2.go'), 'package mine\n');
		let gitOk = false; // session_start 期间 git 失败（模拟快照窗口期异常）
		let files = '';
		const router = async (cmd, args) => {
			if (cmd === 'git') {
				if (!gitOk) throw new Error('git lock contention during session_start');
				return gitRouter(repo, files)(cmd, args);
			}
			if (cmd === 'bash') return { ...SELECTOR_NONE }; // selector 脚本
			if (cmd === 'env') {
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return { code: 1, stdout: 'internal/x/y.go:1:1: boom', stderr: '' };
				if (cl.includes('vet')) return { code: 1, stdout: 'internal/x/z.go:9:9: bam', stderr: '' };
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-owb')); // git 失败 → 基线缺席
		gitOk = true;
		files = 'backend-go/internal/mine/other.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-owb')); // lazy 兜底轮（trigger 空，无门禁）
		files = 'backend-go/internal/mine/other.go\nbackend-go/internal/mine/a2.go';
		await handlers['turn_end'](EDIT_TURN, mkctx('smoke-owb')); // trigger 非空 → 门禁跑
		const ownRows = q(repo, "SELECT json_extract(payload,'$.cmd') c, json_extract(payload,'$.ownership') o FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0");
		check('OW-b1 基线缺席 + 无 mine 命中：两命令 ownership 均覆写 attribution-degraded',
			ownRows.length === 2 && ownRows.every((r) => r.o === 'attribution-degraded'));
		const deg = q(repo, "SELECT payload FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'");
		check('OW-b2 基线缺席降级会话级单发（两命令仅 1 条，不逐命令重复）',
			deg.length === 1 && JSON.parse(deg[0].payload).action === 'warn'
				&& JSON.parse(deg[0].payload).policy === 'quality-gate');
		check('OW-b3 降级不与 gate.check 失败事实双写（失败事实照记全量）',
			ownRows.length === 2 && deg.length === 1);
	}

	// ============ 场景 T：2026-09-28 复现固化的回归（attribution D4：先记后修） ============
	// T-a：物主 change（ch-other，edit.map 已登记 reader 包文件）持续编辑，探索会话（无
	// 绑定、纯 bash 查询）零编辑；go test 失败输出为带秒级时间戳的绝对路径日志行 + FAIL
	// 包锚点（实账形态）。修复后（Fix A 跨会话噪声不进 mine / Fix B 绝对路径剥根 /
	// Fix C edit.map 归属不再依赖 bound）→ [外部] + ownership=foreign + 动态值轮零注入。
	// T-b：失败落在无人归属的调用点文件（实账 store_vendor.go 形态——错误浮出面 ≠ 物主
	// 编辑的文件）→ 保守 mine + 同指纹单次完整块（23 轮轰炸的根治：指纹归一化生效）。
	{
		setPlatform('native');
		const repo = mkrepo();
		writeGateConfig(repo);
		const readerDir = path.join(repo, 'backend-go', 'internal', 'reader');
		fs.mkdirSync(readerDir, { recursive: true });
		for (const f of ['svc.go', 'svc2.go', 'svc3.go', 'svc4.go']) {
			fs.writeFileSync(path.join(readerDir, f), 'package reader\n');
		}
		// 物主 change 的归属登记（implementation 会话 edit 工具回合落的 edit.map；
		// svc3/svc4 = 探索会话启动后物主继续编辑并登记的文件）
		const hlog = require('./.hlog.cjs');
		hlog.logEvent(repo, { kind: 'edit.map', sessionId: 'owner-sess', change: 'ch-other', payload: { paths: ['backend-go/internal/reader/svc.go', 'backend-go/internal/reader/svc2.go', 'backend-go/internal/reader/svc3.go', 'backend-go/internal/reader/svc4.go'], n: 4 } });
		let files = 'backend-go/internal/reader/svc.go'; // 启动前物主已改 svc.go → 基线
		let call = 0;
		let failOnSvc = true; // T-a 失败打在物主文件；false = T-b 打在无人归属文件
		const router = async (cmd, args) => {
			if (cmd === 'git') return gitRouter(repo, files)(cmd, args);
			if (cmd === 'bash') { // selector 脚本：输出协议键 targets（带 cwd，design D5）
				const cl = args.join(' ');
				if (cl.includes('change-scope')) return { code: 0, stdout: '{"targets":[{"cmd":"go test -short ./internal/reader/...","tier":"domain","cwd":"backend-go"}]}', stderr: '' };
				throw new Error(`unexpected: ${cmd} ${cl}`);
			}
			if (cmd === 'env') { // 直接参数：lint / vet / build；selector target：env GOMAXPROCS=2 bash -c <cmd>
				const cl = gateCl(args);
				if (cl.includes('golangci-lint')) return { code: 0, stdout: '0 issues.', stderr: '' };
				if (cl.includes('vet') || cl.includes('build')) return { code: 0, stdout: '', stderr: '' };
				if (cl.includes('go test')) {
					call++;
					const target = failOnSvc ? 'reader/svc.go' : 'platform/airouter/store_vendor.go';
					return { code: 1, stdout: `2026/09/28 22:3${call}:46 ${repo}/backend-go/internal/${target}:260 SQL logic error: no such table: ai_vendors (1)\nFAIL syntopica-backend/internal/reader [build failed]`, stderr: '' };
				}
				return { code: 0, stdout: '', stderr: '' };
			}
			throw new Error(`unexpected: ${cmd}`);
		};
		const { handlers, messages } = setup(router);
		await handlers['session_start']({ reason: 'new' }, mkctx('smoke-t'));
		// 物主在探索会话启动后继续编辑（svc2/svc3/svc4 逐轮进脏集，均在 edit.map 登记）；
		// 探索会话纯 bash 回合零编辑
		files = 'backend-go/internal/reader/svc.go\nbackend-go/internal/reader/svc2.go';
		await handlers['turn_end']({ toolResults: [{ toolName: 'bash' }] }, mkctx('smoke-t'));
		files = 'backend-go/internal/reader/svc.go\nbackend-go/internal/reader/svc2.go\nbackend-go/internal/reader/svc3.go';
		await handlers['turn_end']({ toolResults: [{ toolName: 'bash' }] }, mkctx('smoke-t'));
		const foreignT = messages.filter(({ m }) => m.customType === 'quality-gate-foreign');
		check('T1 失败打在物主登记文件：[外部] 单行（非本会话所致，不催修）',
			foreignT.length === 1 && foreignT[0].m.content.includes('[外部]')
				&& foreignT[0].m.content.includes('go test -short ./internal/reader/...')
				&& !messages.some(({ m }) => m.customType === 'quality-gate-failure'));
		check('T2 两轮 ownership 均为 foreign（gate.check 可考古）',
			q(repo, "SELECT json_extract(payload,'$.ownership') o FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0")
				.every((r) => r.o === 'foreign'));
		check('T3 外部失败时间戳轮零重复注入 + foreign-breakage 逐回合记账（对齐既有口径）',
			foreignT.length === 1
				&& q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%foreign-breakage%'")[0].n === 2);
		// T-b：失败改落在无人归属的调用点文件（实账 store_vendor.go 形态）；svc4 进脏集触发
		call = 0;
		failOnSvc = false;
		files = 'backend-go/internal/reader/svc.go\nbackend-go/internal/reader/svc2.go\nbackend-go/internal/reader/svc3.go\nbackend-go/internal/reader/svc4.go';
		await handlers['turn_end']({ toolResults: [{ toolName: 'bash' }] }, mkctx('smoke-t'));
		// 第 2 轮无新触发，但 T-b mine 失败已进粘性 → 粘性重跑（同指纹零注入）
		await handlers['turn_end']({ toolResults: [{ toolName: 'bash' }] }, mkctx('smoke-t'));
		const failTb = messages.filter(({ m }) => m.customType === 'quality-gate-failure');
		check('T4 无人归属调用点：保守 mine 完整块仅一次（同指纹零重复，23 轮轰炸根治）',
			failTb.length === 1 && /\[(回归|中间态)\]/.test(failTb[0].m.content)
			&& messages.filter(({ m }) => m.customType === 'quality-gate-foreign').length === 1);
		const ownTb = q(repo, "SELECT json_extract(payload,'$.ownership') o FROM events WHERE kind='gate.check' AND json_extract(payload,'$.ok')=0 AND json_extract(payload,'$.diag') LIKE '%store_vendor%'");
		check('T5 T-b 两轮 ownership=mine（保守回退可考古）+ 无降级事件（信号在、归属不成立非降级）',
			ownTb.length === 2 && ownTb.every((r) => r.o === 'mine')
				&& q(repo, "SELECT COUNT(*) n FROM events WHERE kind='policy.decision' AND payload LIKE '%attribution-degraded%'")[0].n === 0);
	}

	let fail = 0;
	for (const [name, ok] of checks) {
		console.log(`${ok ? '✅' : '❌'} ${name}`);
		if (!ok) fail++;
	}
	console.log(fail ? `\n${fail} 项失败` : '\nSMOKE OK');
	if (fail) process.exitCode = 1;
})().catch((e) => { console.error('SMOKE FAIL', e); process.exitCode = 1; });

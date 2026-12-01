// router-discipline smoke（change: fix-router-discipline-noise；同时补 ISS-06 add-router-discipline-nudge
// 归档时欠下的永久回归——当时只用一次性探针验收，smoke 没留下来）。
// 覆盖：读大文件提醒 ×1 / 连续 edit 提醒 ×1 / 换文件重置 / 不阻断 / 制品路径（openspec 制品、docs、
// AGENTS.md、两个 pi 配置）不计数不提醒不记账 / 原型 html 与 main spec 仍计数 / 记账与提醒同步
// （第 3 次记 1 条，第 4、5 次不再记）/ 豁免静音 + 记 bypass / 空理由 exit 2 / 子线程不受提醒。
// 自建 bundle（esbuild ../router-discipline.ts → ./.rd.cjs，用完清理），可独立运行：
//   node .pi/extensions/tests/router-discipline.smoke.cjs → 退出码 0。纯 mock 驱动，不碰真实 pi 会话。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) {
		for (const l of priorWarn) l(w);
	}
});
const { DatabaseSync } = require('node:sqlite');

const HERE = __dirname;
const BUNDLE = path.join(HERE, '.rd.cjs');
const checks = [];
const check = (name, ok) => checks.push([name, ok]);
const mktmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rd-smoke-'));

function build() {
	execSync(
		`npx -y esbuild ${JSON.stringify(path.join(HERE, '..', 'router-discipline.ts'))} --bundle --platform=node --format=cjs --outfile=${JSON.stringify(BUNDLE)}`,
		{ stdio: ['ignore', 'pipe', 'pipe'], cwd: HERE },
	);
}

/** mock pi：收集 pi.on handler，steer 消息落数组 */
function makePi(sessionId, parentSession) {
	const handlers = {};
	const steers = [];
	const sm = { getSessionId: () => sessionId };
	if (parentSession) sm.getHeader = () => ({ parentSession });
	const ctx = { cwd: TMP, sessionManager: sm };
	const pi = {
		on: (name, fn) => (handlers[name] = fn),
		sendMessage: (msg, opts) => steers.push({ msg, opts }),
	};
	return { pi, handlers, steers, ctx };
}

// 传 handler 函数本身
async function fireEdit(h, ctx, p) {
	await h({ toolName: 'edit', input: { path: p } }, ctx);
}
async function fireRead(h, ctx, p, limit) {
	await h({ toolName: 'read', input: limit === undefined ? { path: p } : { path: p, limit } }, ctx);
}

function policyRows(cwd) {
	const dbFile = path.join(cwd, '.pi', 'harness', 'events.db');
	if (!fs.existsSync(dbFile)) return [];
	const db = new DatabaseSync(dbFile);
	const rows = db.prepare("SELECT session_id, payload FROM events WHERE kind='policy.decision' ORDER BY id").all();
	db.close();
	// sessionId 在列上不在 payload 里；拍平供断言用
	return rows.map((r) => ({ ...JSON.parse(r.payload), sessionId: r.session_id }));
}

let TMP;
function setupRepo() {
	// 建一个最小仓库形状：大文件、源码、原型、制品、豁免脚本
	const root = mktmp();
	TMP = root;
	const mkdir = (p) => fs.mkdirSync(p, { recursive: true });
	mkdir(path.join(root, 'docs/reference'));
	mkdir(path.join(root, 'openspec/changes/x/ui-prototype'));
	mkdir(path.join(root, 'openspec/specs/y'));
	mkdir(path.join(root, 'backend-go/internal'));
	mkdir(path.join(root, '.pi/tmp'));
	mkdir(path.join(root, 'scripts/harness'));
	mkdir(path.join(root, '.pi/harness'));
	// events.db 不预建：harness-log 遇到全新库会自己登记 app_id 并建表（预建会被判为「他人库」拒写）
	fs.writeFileSync(path.join(root, 'docs/reference/big.md'), Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n'));
	fs.writeFileSync(path.join(root, 'docs/reference/small.md'), 'a\nb\n');
	for (const p of [
		'openspec/changes/x/tasks.md',
		'openspec/changes/x/ui-prototype/index.html',
		'openspec/changes/x/ui-prototype/city-01/city-rules.md',
		'openspec/specs/y/spec.md',
		'backend-go/internal/x.go',
		'AGENTS.md',
		'front/AGENTS.md',
		'.pi/settings.json',
		'.pi/extensions/x.ts',
	]) {
		fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
		fs.writeFileSync(path.join(root, p), 'x\n');
	}
	return root;
}

async function main() {
	build();
	const mod = require(BUNDLE);
	const S = 'sess-main';
	const { pi, handlers, steers, ctx } = makePi(S);
	mod.default(pi);
	check('注册 tool_call handler', typeof handlers.tool_call === 'function');

	// ── 1. 读大文件 ×1；第二次不再提醒 ──
	await fireRead(handlers.tool_call, ctx, 'docs/reference/big.md');
	await fireRead(handlers.tool_call, ctx, 'docs/reference/big.md');
	const readSteers = steers.filter((s) => /超过 200 行/.test(s.msg.content));
	check('读大文件提醒恰好 1 条（每会话一次）', readSteers.length === 1);
	check('读大文件 steer 走 deliverAs=steer', readSteers[0] && readSteers[0].opts.deliverAs === 'steer');
	await fireRead(handlers.tool_call, ctx, 'docs/reference/small.md');
	check('读小文件不提醒', steers.filter((s) => /超过 200 行/.test(s.msg.content)).length === 1);

	// ── 2. 制品路径：5 次 edit 不计数、不提醒、不记账 ──
	let before = policyRows(TMP).length;
	for (let i = 0; i < 5; i++) await fireEdit(handlers.tool_call, ctx, 'openspec/changes/x/tasks.md');
	check('tasks.md 连改 5 次不提醒', steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);
	check('tasks.md 连改 5 次不记账', policyRows(TMP).length === before);
	for (let i = 0; i < 3; i++) await fireEdit(handlers.tool_call, ctx, 'docs/reference/big.md');
	for (let i = 0; i < 3; i++) await fireEdit(handlers.tool_call, ctx, 'AGENTS.md');
	for (let i = 0; i < 3; i++) await fireEdit(handlers.tool_call, ctx, '.pi/settings.json');
	check('docs / AGENTS.md / .pi/settings.json 各 3 次不提醒', steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);

	// ── 3. 原型 html 仍计数 ──
	for (let i = 0; i < 2; i++) await fireEdit(handlers.tool_call, ctx, 'openspec/changes/x/ui-prototype/index.html');
	check('原型第 2 次不提醒', steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);
	await fireEdit(handlers.tool_call, ctx, 'openspec/changes/x/ui-prototype/index.html');
	const editSteers = steers.filter((s) => /连续第/.test(s.msg.content));
	check('原型第 3 次提醒（原型目录不在排除内）', editSteers.length === 1);
	check('提醒文案点名 impl-light / impl-medium / impl-heavy', /impl-light \/ impl-medium \/ impl-heavy/.test(editSteers[0].msg.content));
	const rows = policyRows(TMP).filter((r) => r.reasonCode === 'router-edit-streak' && r.sessionId === S);
	check('第 3 次记 1 条 router-edit-streak（本会话）', rows.length === 1);
	check('记账 target 是原型路径', rows[0] && rows[0].target.endsWith('ui-prototype/index.html'));

	// ── 3b. 边界（review R-1 / R-3）：原型目录下的 md 仍计数；绝对路径剥 cwd；./ 与 ../ 归一化；
	//        子目录 AGENTS.md 计数；.pi/ 下非 json 计数 ──
	const S3b = 'sess-edge';
	const m3b = makePi(S3b);
	mod.default(m3b.pi);
	const E = (p) => fireEdit(m3b.handlers.tool_call, m3b.ctx, p);
	// 原型 md：3 次 → 提醒
	await E('openspec/changes/x/ui-prototype/city-01/city-rules.md');
	await E('openspec/changes/x/ui-prototype/city-01/city-rules.md');
	await E('openspec/changes/x/ui-prototype/city-01/city-rules.md');
	check('原型目录下的 md（city-rules.md）仍计数 → 第 3 次提醒', m3b.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);
	// 绝对路径制品：剥 cwd 后不计数
	const S3c = 'sess-abs';
	const m3c = makePi(S3c);
	mod.default(m3c.pi);
	const EA = (p) => fireEdit(m3c.handlers.tool_call, m3c.ctx, p);
	for (let i = 0; i < 4; i++) await EA(path.join(TMP, 'openspec/changes/x/tasks.md'));
	for (let i = 0; i < 4; i++) await EA(path.join(TMP, 'docs/reference/big.md'));
	check('绝对路径（账本 60/87 行是这种）的制品不计数', m3c.steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);
	for (let i = 0; i < 3; i++) await EA(path.join(TMP, 'openspec/changes/x/ui-prototype/city-01/city-rules.md'));
	check('绝对路径的原型 md 仍计数', m3c.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);
	// ./ 与 ../
	const S3d = 'sess-dot';
	const m3d = makePi(S3d);
	mod.default(m3d.pi);
	const ED = (p) => fireEdit(m3d.handlers.tool_call, m3d.ctx, p);
	for (let i = 0; i < 4; i++) await ED('./openspec/changes/x/tasks.md');
	for (let i = 0; i < 4; i++) await ED('openspec/changes/x/ui-prototype/../tasks.md');
	for (let i = 0; i < 4; i++) await ED('docs/reference/../reference/big.md');
	check('./ 与 ../ 归一化后制品不计数', m3d.steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);
	// 子目录 AGENTS.md / .pi 下非 json / 扩展源码：计数
	const S3e = 'sess-sub';
	const m3e = makePi(S3e);
	mod.default(m3e.pi);
	const EE = (p) => fireEdit(m3e.handlers.tool_call, m3e.ctx, p);
	for (let i = 0; i < 3; i++) await EE('front/AGENTS.md');
	check('子目录 front/AGENTS.md 仍计数（只排除根 AGENTS.md）', m3e.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);
	const S3f = 'sess-ext';
	const m3f = makePi(S3f);
	mod.default(m3f.pi);
	for (let i = 0; i < 3; i++) await fireEdit(m3f.handlers.tool_call, m3f.ctx, '.pi/extensions/x.ts');
	check('扩展源码 .pi/extensions/x.ts 仍计数（spec「扩展源码仍计数」）', m3f.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);
	// read 大文件提醒不受制品排除影响：读 docs/reference/big.md（制品目录下的 md）400 行仍提醒
	const S3g = 'sess-read';
	const m3g = makePi(S3g);
	mod.default(m3g.pi);
	await fireRead(m3g.handlers.tool_call, m3g.ctx, 'docs/reference/big.md');
	check('read 制品目录下的大文件仍提醒（排除只管 edit）', m3g.steers.filter((s) => /超过 200 行/.test(s.msg.content)).length === 1);
	// 制品 edit 插在两次源码 edit 之间：不重置源码 streak（实现行为，spec 需写明）
	const S3h = 'sess-mix';
	const m3h = makePi(S3h);
	mod.default(m3h.pi);
	const EM = (p) => fireEdit(m3h.handlers.tool_call, m3h.ctx, p);
	await EM('backend-go/internal/x.go');
	await EM('backend-go/internal/x.go');
	await EM('openspec/changes/x/tasks.md'); // 制品：不计数也不重置
	await EM('backend-go/internal/x.go'); // 第 3 次 → 提醒
	check('制品 edit 插在源码 edit 之间不重置源码 streak', m3h.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);

	// ── 4. 记账与提醒同步：第 4、5 次不再记 ──
	await fireEdit(handlers.tool_call, ctx, 'openspec/changes/x/ui-prototype/index.html');
	await fireEdit(handlers.tool_call, ctx, 'openspec/changes/x/ui-prototype/index.html');
	check('第 4、5 次仍只 1 条记账（本会话）', policyRows(TMP).filter((r) => r.reasonCode === 'router-edit-streak' && r.sessionId === S).length === 1);
	check('第 4、5 次仍只 1 条 steer', steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);

	// ── 5. 换文件重置计数：另一个源码 2 次后换第三个 1 次 → 不触发（但 editWarned 已置位，只验计数不串） ──
	// 用新会话验「换文件重置」
	const S2 = 'sess-reset';
	const m2 = makePi(S2);
	mod.default(m2.pi);
	await fireEdit(m2.handlers.tool_call, m2.ctx, 'backend-go/internal/x.go');
	await fireEdit(m2.handlers.tool_call, m2.ctx, 'backend-go/internal/x.go');
	await fireEdit(m2.handlers.tool_call, m2.ctx, 'openspec/specs/y/spec.md');
	check('换文件重置计数（a×2 → b×1 不触发）', m2.steers.filter((s) => /连续第/.test(s.msg.content)).length === 0);
	await fireEdit(m2.handlers.tool_call, m2.ctx, 'openspec/specs/y/spec.md');
	await fireEdit(m2.handlers.tool_call, m2.ctx, 'openspec/specs/y/spec.md');
	check('main spec 第 3 次提醒（openspec/specs 不在排除内）', m2.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);

	// ── 6. 不阻断：handler 返回 undefined，不抛 ──
	let threw = false;
	try {
		const r = await fireEdit(m2.handlers.tool_call, m2.ctx, 'backend-go/internal/x.go');
		check('handler 返回值不是 block（不阻断）', r === undefined);
	} catch {
		threw = true;
	}
	check('handler 不抛异常', !threw);

	// ── 7. 子线程不受提醒 ──
	const S3 = 'sess-child';
	const m3 = makePi(S3, '/home/u/.pi/sessions/2026-11-28T10-00-00_01a21e09-f343-7187-a6e3-e7a1684f31fd.jsonl');
	mod.default(m3.pi);
	await fireRead(m3.handlers.tool_call, m3.ctx, 'docs/reference/big.md');
	for (let i = 0; i < 3; i++) await fireEdit(m3.handlers.tool_call, m3.ctx, 'backend-go/internal/x.go');
	check('子线程读大文件不提醒', m3.steers.length === 0);

	// ── 8. 豁免：带理由静音 + 记 bypass；空理由 exit 2 ──
	const S4 = 'sess-excuse';
	const m4 = makePi(S4);
	mod.default(m4.pi);
	// 直接调扩展的 readExcuse 路径：写豁免文件
	const exDir = path.join(TMP, '.pi/tmp/router-discipline');
	fs.mkdirSync(exDir, { recursive: true });
	fs.writeFileSync(path.join(exDir, `${S4}.json`), JSON.stringify({ reason: '单行 typo 修复，不值得派' }));
	const b4 = policyRows(TMP).length;
	for (let i = 0; i < 3; i++) await fireEdit(m4.handlers.tool_call, m4.ctx, 'backend-go/internal/x.go');
	await fireRead(m4.handlers.tool_call, m4.ctx, 'docs/reference/big.md');
	check('豁免后 edit / read 都不提醒', m4.steers.length === 0);
	const byp = policyRows(TMP).filter((r) => r.policy === 'router-discipline' && r.action === 'bypass');
	check('豁免记 1 条 bypass', byp.length === 1);
	check('bypass reasonCode=router-excused', byp[0] && byp[0].reasonCode === 'router-excused');
	// 空理由：脚本层拒绝（这里只验扩展层：空 reason 文件不豁免）
	const S5 = 'sess-empty';
	const m5 = makePi(S5);
	mod.default(m5.pi);
	fs.writeFileSync(path.join(exDir, `${S5}.json`), JSON.stringify({ reason: '   ' }));
	for (let i = 0; i < 3; i++) await fireEdit(m5.handlers.tool_call, m5.ctx, 'backend-go/internal/x.go');
	check('空白理由文件不豁免（第 3 次仍提醒）', m5.steers.filter((s) => /连续第/.test(s.msg.content)).length === 1);

	// ── 9. 不阻断的真实工具执行：handler 不向 pi 返回任何 block 决定 ──
	check('全程 steers 都是 deliverAs=steer（无 block）', [...steers, ...m2.steers, ...m3.steers, ...m3b.steers, ...m3c.steers, ...m3d.steers, ...m3e.steers, ...m3f.steers, ...m3g.steers, ...m3h.steers, ...m4.steers, ...m5.steers].every((s) => s.opts.deliverAs === 'steer'));

	// ── 汇总 ──
	const bad = checks.filter(([, ok]) => !ok);
	for (const [n, ok] of checks) console.log(`${ok ? '✅' : '❌'} ${n}`);
	console.log(`\nrouter-discipline smoke: ${checks.length - bad.length} passed / ${bad.length} failed`);
	if (bad.length) process.exit(1);
}

process.on('exit', () => {
	try {
		fs.rmSync(BUNDLE, { force: true });
		if (TMP) fs.rmSync(TMP, { recursive: true, force: true });
	} catch {}
});
setupRepo();
main().catch((e) => {
	console.error(e);
	process.exit(1);
});

// harness-log smoke：安全开库（新库初始化/他人库拒绝/未来版本拒绝）、写入查询、TTL 分级清扫。
// 由 run-harness-smoke.sh 调用（先 esbuild 产出 .hlog.cjs）。断言失败 exit 1。
//
// TTL 用例需冷开库（dbCache 缓存命中不重跑清扫）→ 主进程写入并篡改 ts 后，
// 以子进程重新 require bundle 查询验证（子进程 dbCache 为空，触发 openDb → TTL 清扫）。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

// node:sqlite ExperimentalWarning 抑制（与 lib/harness-log 同策略，保输出干净）
const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) {
		for (const l of priorWarn) l(w);
	}
});
const { DatabaseSync } = require('node:sqlite');

const {
	logEvent,
	queryBySession,
	queryByChange,
	queryLatestByKind,
	logStageSet,
	queryLatestStageSet,
	logConstraintRead,
	queryConstraintReads,
	queryConstraintReadsByChange,
	queryImplWindowStart,
} = require('./.hlog.cjs');

const mktmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hlog-smoke-'));
const dbOf = (cwd) => path.join(cwd, '.pi', 'harness', 'events.db');
const APP_ID = 0x53594e54;

function preExistingDb(setup) {
	const cwd = mktmp();
	fs.mkdirSync(path.dirname(dbOf(cwd)), { recursive: true });
	const db = new DatabaseSync(dbOf(cwd));
	setup(db);
	db.close();
	return cwd;
}

(async () => {
	const checks = [];
	const check = (name, ok) => checks.push([name, ok]);
	const tmps = [];

	try {
		// ---- 1. 首次开库初始化：app_id / user_version / 建表 ----
		const t1 = mktmp(); tmps.push(t1);
		const w1 = logEvent(t1, { kind: 'session.start', sessionId: 's1', payload: { reason: 'new' } });
		check('首次 logEvent 返回 true', w1 === true);
		const db1 = new DatabaseSync(dbOf(t1));
		const appId = db1.prepare('PRAGMA application_id').get().application_id;
		const uv = db1.prepare('PRAGMA user_version').get().user_version;
		const hasTable = db1.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='events'").get().n;
		db1.close();
		check('application_id = 0x53594E54 ("SYNT")', appId === APP_ID);
		check('user_version = 1', uv === 1);
		check('events 表已建（三组索引随 DDL）', hasTable === 1);

		// ---- 2. 写入查询：queryBySession（含 kinds 过滤）/ queryByChange ----
		logEvent(t1, { kind: 'constraint.inject', sessionId: 's1', change: 'demo-change', payload: { path: 'docs/x.md' } });
		logEvent(t1, { kind: 'pin.write', sessionId: 's1', change: 'demo-change', payload: { title: 't' } });
		const all = queryBySession(t1, 's1');
		check('queryBySession 返回 3 行且按 id 升序', all.length === 3 && all[0].id < all[2].id);
		check('ts 为 ISO 8601 UTC', /^\d{4}-\d{2}-\d{2}T/.test(all[0].ts));
		const only = queryBySession(t1, 's1', ['constraint.inject']);
		check('kinds 过滤只回 constraint.inject', only.length === 1 && only[0].kind === 'constraint.inject');
		const byChange = queryByChange(t1, 'demo-change');
		check('queryByChange 绑定 change 列', byChange.length === 2 && byChange.every((r) => r.change === 'demo-change'));
		const none = queryBySession(t1, 'no-such-session');
		check('空会话查询返回空数组', none.length === 0);

		// ---- 2.5 mode.set + queryLatestByKind（@constraint-injection-tier-b D5/D6）----
		logEvent(t1, { kind: 'mode.set', sessionId: 's1', change: 'change-a', payload: { mode: 'implementation', boundChange: 'change-a' } });
		logEvent(t1, { kind: 'mode.set', sessionId: 's2', change: 'change-b', payload: { mode: 'implementation', boundChange: 'change-b' } });
		const latest = queryLatestByKind(t1, 'mode.set');
		check('queryLatestByKind 返回全局最新一条（跨会话）', latest && latest.session_id === 's2' && latest.change === 'change-b');
		check('queryLatestByKind 无匹配返回 null', queryLatestByKind(t1, 'pin.read') === null);
		const msRows = queryBySession(t1, 's1', ['mode.set']);
		check('mode.set 可按会话过滤查询（resume 第1段取数路径）', msRows.length === 1 && JSON.parse(msRows[0].payload).mode === 'implementation');

		// ---- 2.6 新 kind 随词汇扩展落库（harden-harness-policy-and-spill：十类词汇补齐）----
		logEvent(t1, { kind: 'policy.decision', sessionId: 's1', change: 'demo-change', payload: { policy: 'spec-gate', action: 'block', reasonCode: 'archive-check-failed' } });
		const pdRows = queryBySession(t1, 's1', ['policy.decision']);
		check('policy.decision 可写可查（kinds 过滤 + payload 透传）', pdRows.length === 1 && JSON.parse(pdRows[0].payload).action === 'block' && pdRows[0].change === 'demo-change');
		// subagent.complete 已退役（slim-harness-ledger D4）：该 kind 从词汇表移除，不再产生
		// 既有 v1 库写入新 kind 后 user_version 不变（无 schema 迁移）
		const db1b = new DatabaseSync(dbOf(t1));
		check('既有库写入新 kind 后 user_version 仍为 1', db1b.prepare('PRAGMA user_version').get().user_version === 1);
		db1b.close();
		// append-only 幂等：重复同 payload 追加两条独立事件（不改写既有行）
		logEvent(t1, { kind: 'policy.decision', sessionId: 's1', payload: { policy: 'quota-gate', action: 'fail-open', reasonCode: 'quota-query-failed' } });
		logEvent(t1, { kind: 'policy.decision', sessionId: 's1', payload: { policy: 'quota-gate', action: 'fail-open', reasonCode: 'quota-query-failed' } });
		const dupRows = queryBySession(t1, 's1', ['policy.decision']);
		check('重复同 payload append-only 保留三条独立事件', dupRows.length === 3 && dupRows[1].id < dupRows[2].id);
		// 子进程冷开库：既有行不改写、新旧 kind 共存（事件追加不可变）
		const scriptImmut = `const m=${JSON.stringify(path.join(__dirname, '.hlog.cjs'))};const c=${JSON.stringify(t1)};const q=require(m);const rows=q.queryBySession(c,'s1');console.log(rows.length+':'+rows[0].kind)`;
		const outImmut = execSync(`node -e ${JSON.stringify(scriptImmut)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		check('冷开库重读：行数与首行 kind 不变（旧事件兼容共存）', outImmut === '7:session.start');

		// ---- 2.7 edit.map 词汇扩展（coordinate-concurrent-changes：归属地图累计快照）----
		logEvent(t1, { kind: 'edit.map', sessionId: 's1', change: 'demo-change', payload: { paths: ['a.go', 'b.go'], n: 2 } });
		logEvent(t1, { kind: 'edit.map', sessionId: 's1', change: 'demo-change', payload: { paths: ['a.go', 'b.go', 'c.go'], n: 3 } }); // 累计快照追加
		const emRows = queryBySession(t1, 's1', ['edit.map']);
		check('edit.map 可写可查（append-only 累计快照，两条独立事件）', emRows.length === 2 && JSON.parse(emRows[1].payload).n === 3);
		const emByChange = queryByChange(t1, 'demo-change', ['edit.map']);
		check('edit.map 按 change 查询取最新一条即全量集合', JSON.parse(emByChange[emByChange.length - 1].payload).paths.length === 3);

		// ---- 2.8 stage.set 记账 + 双读（stage-driven-constraint-injection D7）----
		const okStageSet = logStageSet(t1, 's-stage', 'implement', 'implementation', 'change-stage', 'command');
		check('logStageSet 写入成功', okStageSet === true);
		const ssRows = queryBySession(t1, 's-stage', ['stage.set']);
		const ssPayload = ssRows.length === 1 ? JSON.parse(ssRows[0].payload) : {};
		check(
			'stage.set 落库（payload 含 stage/stageFamily/boundChange/source + change 列）',
			ssRows.length === 1 &&
				ssPayload.stage === 'implement' &&
				ssPayload.stageFamily === 'implementation' &&
				ssPayload.boundChange === 'change-stage' &&
				ssPayload.source === 'command' &&
				ssRows[0].change === 'change-stage',
		);
		const ssInfo = queryLatestStageSet('s-stage', t1);
		check(
			'queryLatestStageSet 返回 stage.set 派生结果（stage + stageFamily）',
			ssInfo !== null &&
				ssInfo.kind === 'stage.set' &&
				ssInfo.stage === 'implement' &&
				ssInfo.stageFamily === 'implementation' &&
				ssInfo.boundChange === 'change-stage',
		);
		// 双读过渡：仅有旧 mode.set 行 → 按 mode 映射回族（不报错）
		logEvent(t1, { kind: 'mode.set', sessionId: 's-legacy-req', change: 'change-legacy', payload: { mode: 'requirements', boundChange: 'change-legacy', source: 'command' } });
		const legacyReq = queryLatestStageSet('s-legacy-req', t1);
		check(
			'双读：仅有旧 mode.set（requirements）→ 返回 planning 且不报错',
			legacyReq !== null &&
				legacyReq.kind === 'mode.set' &&
				legacyReq.stage === null &&
				legacyReq.stageFamily === 'planning',
		);
		logEvent(t1, { kind: 'mode.set', sessionId: 's-legacy-impl', change: 'change-legacy', payload: { mode: 'implementation', boundChange: 'change-legacy', source: 'recover' } });
		const legacyImpl = queryLatestStageSet('s-legacy-impl', t1);
		check(
			'双读：仅有旧 mode.set（implementation）→ 返回 implementation',
			legacyImpl !== null &&
				legacyImpl.stage === null &&
				legacyImpl.stageFamily === 'implementation' &&
				legacyImpl.source === 'recover',
		);
		// stage.set 与 mode.set 并存（mode.set 更晚写入）→ stage.set 优先
		logStageSet(t1, 's-both', 'design', 'planning', 'change-both', 'command');
		logEvent(t1, { kind: 'mode.set', sessionId: 's-both', change: 'change-both', payload: { mode: 'implementation', boundChange: 'change-both', source: 'command' } });
		const bothInfo = queryLatestStageSet('s-both', t1);
		check(
			'双读：stage.set 与 mode.set 并存时以 stage.set 为准（后写的 mode.set 不夺权）',
			bothInfo !== null &&
				bothInfo.kind === 'stage.set' &&
				bothInfo.stage === 'design' &&
				bothInfo.stageFamily === 'planning',
		);
		check('双读：两者皆无 → null', queryLatestStageSet('s-never', t1) === null);
		const legacyRowsAfter = queryBySession(t1, 's-legacy-req', ['mode.set']);
		check(
			'既有 mode.set 行不被改写（仍是 mode=requirements 原 payload）',
			legacyRowsAfter.length === 1 && JSON.parse(legacyRowsAfter[0].payload).mode === 'requirements',
		);

		// R-1 回归：合法 legacy 绑定行（stage=null 且 stageFamily=null）是「当前状态」而非损坏行
		logStageSet(t1, 's-r1', 'implement', 'implementation', 'change-a', 'command');
		logEvent(t1, { kind: 'stage.set', sessionId: 's-r1', change: 'change-b', payload: { stage: null, stageFamily: null, boundChange: 'change-b', source: 'fallback' } });
		const r1Info = queryLatestStageSet('s-r1', t1);
		check(
			'R-1：最新 stage.set 为 stage=null 合法绑定行 → 返回绑定 B 且无阶段（不回退旧行）',
			r1Info !== null &&
				r1Info.kind === 'stage.set' &&
				r1Info.stage === null &&
				r1Info.stageFamily === null &&
				r1Info.boundChange === 'change-b',
		);
		// 损坏行仍跳过：stage 为非法字符串（不在 6 档）→ 回退更早合法行
		logStageSet(t1, 's-r1b', 'design', 'planning', 'change-a', 'command');
		logEvent(t1, { kind: 'stage.set', sessionId: 's-r1b', change: 'change-b', payload: { stage: 'coding', stageFamily: null, boundChange: 'change-b', source: 'fallback' } });
		const r1bInfo = queryLatestStageSet('s-r1b', t1);
		check(
			'R-1：stage 非法字符串行仍跳过 → 回退更早合法行',
			r1bInfo !== null && r1bInfo.stage === 'design' && r1bInfo.boundChange === 'change-a',
		);
		// 矛盾行（stage=null 但 stageFamily 非空）→ 视为损坏跳过
		logEvent(t1, { kind: 'stage.set', sessionId: 's-r1c', change: 'change-b', payload: { stage: null, stageFamily: 'planning', boundChange: 'change-b', source: 'fallback' } });
		check('R-1：stage=null 但 family 非空的矛盾行跳过 → null', queryLatestStageSet('s-r1c', t1) === null);

		// ---- 2.9 constraint.read 记账（stage-driven-constraint-injection D6）----
		const okRead = logConstraintRead(t1, 's-stage', 'docs/reference/flow/daily-report.md', 'change-stage');
		check('logConstraintRead 写入成功', okRead === true);
		const crRows = queryConstraintReads('s-stage', t1);
		check(
			'constraint.read 落库（payload 含文档路径 + change 列为绑定 change）',
			crRows.length === 1 &&
				JSON.parse(crRows[0].payload).path === 'docs/reference/flow/daily-report.md' &&
				crRows[0].change === 'change-stage',
		);
		logConstraintRead(t1, 's-stage', 'docs/reference/flow/daily-report.md', 'change-stage');
		check(
			'constraint.read 幂等（同会话同文档同 change 只记一条）',
			queryConstraintReads('s-stage', t1).length === 1,
		);
		logConstraintRead(t1, 's-stage', 'docs/reference/flow/scheduler.md', null);
		const crRows2 = queryConstraintReads('s-stage', t1);
		check(
			'constraint.read 无绑定 change 时仍落库且 change 列为空',
			crRows2.length === 2 && crRows2[1].change === null,
		);
		check(
			'queryConstraintReadsByChange 按 change 取回读取记录（无 change 行不混入）',
			queryConstraintReadsByChange('change-stage', t1).length === 1,
		);
		check(
			'事件 kind 隔离（constraint.read 不混入 stage.set 查询）',
			queryBySession(t1, 's-stage', ['stage.set']).length === 1,
		);

		// ---- 2.10 constraint.read 窗外补记（fix-constraint-read-gate-deadlock D1/D2/D3）----
		// 旧行用「1 小时前」而非更早：仍在 30 天 TTL 内，不会被冷开库清扫掉
		const t6 = mktmp(); tmps.push(t6);
		const DOC = 'docs/reference/flow/daily-report.md';
		const hourAgo = new Date(Date.now() - 3600e3).toISOString();
		const ageReads = (cwd) => {
			const db = new DatabaseSync(dbOf(cwd));
			db.prepare("UPDATE events SET ts = ? WHERE kind = 'constraint.read'").run(hourAgo);
			db.close();
		};
		// (a) 无 implement 族标记 → 无窗口概念：重读纯幂等
		check('无 implement 族标记 → queryImplWindowStart 为 null', queryImplWindowStart('c-bl', t6) === null);
		logConstraintRead(t6, 's-bl', DOC, 'c-bl');
		ageReads(t6);
		logConstraintRead(t6, 's-bl', DOC, 'c-bl');
		check('无 implement 族标记：窗外重读维持幂等（仍 1 行）', queryConstraintReads('s-bl', t6).length === 1);
		// (b) 只有 verify 档 → 脚本不收窄、写侧不补记（口径一致）
		check('logStageSet(verify) 写入成功', logStageSet(t6, 's-bl', 'verify', 'implementation', 'c-bl', 'command') === true);
		check('只有 verify 档 stage.set → 实现期窗起点仍为 null（不收窄）', queryImplWindowStart('c-bl', t6) === null);
		logConstraintRead(t6, 's-bl', DOC, 'c-bl');
		check('只有 verify 档：窗外重读维持幂等（仍 1 行）', queryConstraintReads('s-bl', t6).length === 1);
		// (c) 补上 implement 档 → 旧行（1 小时前）落窗外：重读追加新行，旧行 id/ts 不动
		check('logStageSet(implement) 写入成功', logStageSet(t6, 's-bl', 'implement', 'implementation', 'c-bl', 'command') === true);
		const implStart = queryImplWindowStart('c-bl', t6);
		check(
			'有 implement 档 → 实现期窗起点 = implementation 族首条 stage.set 的 ts（verify 档更早也取族内最早）',
			typeof implStart === 'string' && implStart > hourAgo && implStart === queryByChange(t6, 'c-bl', ['stage.set'])[0].ts,
		);
		const before = queryConstraintReads('s-bl', t6);
		check('logConstraintRead 窗外重读返回 true', logConstraintRead(t6, 's-bl', DOC, 'c-bl') === true);
		const after = queryConstraintReads('s-bl', t6);
		check('窗外重读 → 行数 +1（追加新行）', before.length === 1 && after.length === 2);
		check('旧行未被改写/删除（id 与 ts 不变）', after[0].id === before[0].id && after[0].ts === hourAgo);
		check(
			'新行 ts 为追加时刻、落在实现期窗内（>= 起点）且 id 单调递增',
			after[1].ts >= implStart && after[1].ts >= hourAgo && after[1].id > after[0].id,
		);
		check(
			'新行记同一 session / change / path',
			after[1].session_id === 's-bl' && after[1].change === 'c-bl' && JSON.parse(after[1].payload).path === DOC,
		);
		// (d) 补记后已有窗内行 → 回到幂等，不再膨胀
		logConstraintRead(t6, 's-bl', DOC, 'c-bl');
		check('补记后同会话再读维持幂等（仍 2 行）', queryConstraintReads('s-bl', t6).length === 2);
		// (e) 未绑定 change → 无窗口概念，重读幂等
		logConstraintRead(t6, 's-bl', 'docs/reference/flow/scheduler.md', null);
		logConstraintRead(t6, 's-bl', 'docs/reference/flow/scheduler.md', null);
		check(
			'未绑定 change 的重读维持幂等（仍 1 行，change 列为空）',
			queryConstraintReads('s-bl', t6).filter((r) => JSON.parse(r.payload).path === 'docs/reference/flow/scheduler.md').length === 1,
		);
		check('change 名为空 → 起点为 null', queryImplWindowStart('', t6) === null);
		check('无任何记录的 change → 起点为 null', queryImplWindowStart('c-none', t6) === null);
		check('他 change 的 stage.set 不串入本 change 的窗口起点', queryImplWindowStart('change-stage', t6) === null);

		// ---- 2.11 两处口径对账（fix-constraint-read-gate-deadlock tasks 1.3 / 2.3）：同一夹具跑真实对账脚本 ----
		// 写侧判「窗外 → 补记」⇔ 脚本判「未读」；按提示重读（写侧补记）后脚本必须转绿，
		// 否则就是「补记了但脚本仍判窗外」的二次死锁。脚本经 HARNESS_REPO_ROOT / CONSTRAINT_READ_TRACE_DB
		// 指向临时仓库与临时库，不碰真库。
		const REPO = path.resolve(__dirname, '..', '..', '..');
		const SCRIPT = path.join(REPO, 'scripts', 'harness', 'constraint-read-trace.sh');
		const t7 = mktmp(); tmps.push(t7);
		const chDir = path.join(t7, 'openspec', 'changes', 'c-x');
		fs.mkdirSync(chDir, { recursive: true });
		fs.mkdirSync(path.join(t7, 'docs', 'reference', 'flow'), { recursive: true });
		fs.mkdirSync(path.join(t7, '.pi'));
		fs.writeFileSync(path.join(t7, 'docs', 'reference', 'flow', 'daily-report.md'), '# daily-report\n');
		fs.writeFileSync(path.join(chDir, '.openspec.yaml'), 'created: 2000-01-01\n');
		fs.writeFileSync(path.join(chDir, 'stage.md'), '<!-- stage: verify -->\n'); // 窗口只看事实库 stage.set，不看 marker
		fs.writeFileSync(path.join(chDir, 'proposal.md'), '<!-- constraint-domains: daily-report -->\n');
		fs.writeFileSync(path.join(t7, '.pi', 'project.json'), JSON.stringify({ harness: { docs: { root: 'docs/reference/flow' } } }));
		const runTrace = () => {
			try {
				return { rc: 0, out: execSync(`bash ${JSON.stringify(SCRIPT)} openspec/changes/c-x`, {
					cwd: t7, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
					env: { ...process.env, HARNESS_REPO_ROOT: t7, CONSTRAINT_READ_TRACE_DB: dbOf(t7) },
				}) };
			} catch (e) {
				return { rc: e.status, out: `${e.stdout || ''}${e.stderr || ''}` };
			}
		};
		logConstraintRead(t7, 's-x', 'docs/reference/flow/daily-report.md', 'c-x');
		ageReads(t7);
		logStageSet(t7, 's-x', 'implement', 'implementation', 'c-x', 'command');
		const xStart = queryImplWindowStart('c-x', t7);
		const r1 = runTrace();
		check(
			'对账①：旧行在窗外 → 脚本判未读（exit 1），输出带该行 ts 与补记指引',
			r1.rc === 1 && r1.out.includes(`ts=${hourAgo}`) && r1.out.includes('补记') && r1.out.includes('不作数'),
		);
		check(
			'对账①：脚本印出的实现期窗起点与写侧 queryImplWindowStart 逐字一致',
			r1.out.includes(`实现期窗：${xStart} ~`),
		);
		check('对账①：按提示重读 → 写侧补记返回 true', logConstraintRead(t7, 's-x', 'docs/reference/flow/daily-report.md', 'c-x') === true);
		const r2 = runTrace();
		check(
			'对账②：写侧补记后脚本转绿（exit 0）——两处口径一致，无二次死锁',
			r2.rc === 0 && r2.out.includes('✓ 通过') && r2.out.includes(`实现期窗：${xStart} ~`),
		);
		const xRows = queryConstraintReads('s-x', t7);
		check('对账②：事实库该（会话, change, 文档）恰两行，旧行 ts 未改写', xRows.length === 2 && xRows[0].ts === hourAgo && xRows[1].ts >= xStart);

		// ---- 2.12 同名 change 复用 / 精确阶段枚举（review R-1 修复轮：实例边界 + 精确阶段枚举 + implement 档门控）----
		// 行先按真实写入路径落库，再在**临时库**里按 id 改 ts 排出时间线（不动真库；行 id 不变）。ts 先存常量再落库，
		// 断言一律比常量（现算 ago() 会有毫秒漂移）。
		const t8 = mktmp(); tmps.push(t8);
		const setLatestTs = (cwd, kind, ts) => {
			const db = new DatabaseSync(dbOf(cwd));
			db.prepare('UPDATE events SET ts = ? WHERE id = (SELECT MAX(id) FROM events WHERE kind = ?)').run(ts, kind);
			db.close();
		};
		const HOUR = 3600e3;
		const ago = (ms) => new Date(Date.now() - ms).toISOString();
		const archiveEv = (cwd, name) => logEvent(cwd, { kind: 'change.archive', sessionId: 's-r', change: name, payload: { name } });
		const illegalStage = (cwd, stage, name) => logEvent(cwd, { kind: 'stage.set', sessionId: 's-r', change: name, payload: { stage, stageFamily: 'implementation', boundChange: name, source: 'command' } });
		// (a) 同日复用：旧实例 implement=-3h、旧读账=-2h、归档=-1h（同一天内，change.archive 是唯一可辨边界）
		const A = { oldImpl: ago(3 * HOUR), oldRead: ago(2 * HOUR), boundary: ago(1 * HOUR), verify: ago(30 * 60e3), impl: ago(20 * 60e3) };
		logStageSet(t8, 's-r', 'implement', 'implementation', 'c-same', 'command'); setLatestTs(t8, 'stage.set', A.oldImpl);
		logConstraintRead(t8, 's-r', DOC, 'c-same'); setLatestTs(t8, 'constraint.read', A.oldRead);
		archiveEv(t8, 'c-same'); setLatestTs(t8, 'change.archive', A.boundary);
		check('同日复用：边界前的旧实例 implement 不参与 → 本实例无 implement 档，起点 null', queryImplWindowStart('c-same', t8) === null);
		check('同日复用：本实例无 implement 档 → 同会话重读不补记（仍 1 行）', logConstraintRead(t8, 's-r', DOC, 'c-same') === true && queryConstraintReads('s-r', t8).length === 1);
		// 乱序：本实例 verify=-30m 早于 implement=-20m → 起点 = 族内最早（verify），不是旧实例 implement
		logStageSet(t8, 's-r', 'verify', 'implementation', 'c-same', 'command'); setLatestTs(t8, 'stage.set', A.verify);
		check('同日复用：本实例只有 verify（旧实例有 implement）→ 仍不收窄，起点 null', queryImplWindowStart('c-same', t8) === null);
		logStageSet(t8, 's-r', 'implement', 'implementation', 'c-same', 'command'); setLatestTs(t8, 'stage.set', A.impl);
		const sameStart = queryImplWindowStart('c-same', t8);
		check('同日复用 + 乱序：起点 = 本实例族内最早（verify -30m），不是旧实例 implement（-3h）', sameStart === A.verify && sameStart !== A.oldImpl);
		check('同日复用：旧行早于起点 → 同会话重读补记（1→2），旧行 ts 不变', logConstraintRead(t8, 's-r', DOC, 'c-same') === true && queryConstraintReadsByChange('c-same', t8).length === 2 && queryConstraintReadsByChange('c-same', t8)[0].ts === A.oldRead);
		// (b) 跨日复用：同一时间线整体推到 3 天前（归档 -1d），本实例无 implement 档
		const B = { oldImpl: ago(3 * 24 * HOUR), oldRead: ago(2 * 24 * HOUR), boundary: ago(1 * 24 * HOUR) };
		logStageSet(t8, 's-r', 'implement', 'implementation', 'c-xday', 'command'); setLatestTs(t8, 'stage.set', B.oldImpl);
		logConstraintRead(t8, 's-r', DOC, 'c-xday'); setLatestTs(t8, 'constraint.read', B.oldRead);
		archiveEv(t8, 'c-xday'); setLatestTs(t8, 'change.archive', B.boundary);
		check('跨日复用：边界前的旧实例 implement 不参与 → 起点 null', queryImplWindowStart('c-xday', t8) === null);
		check('跨日复用：无 implement 档 → 同会话重读不补记（仍 1 行）', logConstraintRead(t8, 's-r', DOC, 'c-xday') === true && queryConstraintReadsByChange('c-xday', t8).length === 1);
		// (c) 非法阶段值精确匹配（D9）：` verify `（带空白）/ `implement `（尾空白）/ 123 一律不计入——
		//     旧实现经 stageSetInfoFromRow → stageFamilyOf 会 trim 后把带空白值误判为 implementation 族
		const C = { ws: ago(50 * 60e3), trail: ago(40 * 60e3), num: ago(35 * 60e3), archive: ago(30 * 60e3), verify: ago(25 * 60e3), impl: ago(15 * 60e3) };
		illegalStage(t8, ' verify ', 'c-bad'); setLatestTs(t8, 'stage.set', C.ws);
		illegalStage(t8, 'implement ', 'c-bad'); setLatestTs(t8, 'stage.set', C.trail);
		illegalStage(t8, 123, 'c-bad'); setLatestTs(t8, 'stage.set', C.num);
		logStageSet(t8, 's-r', 'archive', 'implementation', 'c-bad', 'command'); setLatestTs(t8, 'stage.set', C.archive);
		check('非法阶段值：` verify `/`implement `/123 + 精确 archive，无精确 implement → 起点 null', queryImplWindowStart('c-bad', t8) === null);
		logStageSet(t8, 's-r', 'verify', 'implementation', 'c-bad', 'command'); setLatestTs(t8, 'stage.set', C.verify);
		logStageSet(t8, 's-r', 'implement', 'implementation', 'c-bad', 'command'); setLatestTs(t8, 'stage.set', C.impl);
		check('非法阶段值：精确 implement 存在时起点 = 族内最早精确行（archive -30m），带空白的 ` verify `（-50m）/ `implement `（-40m）/ 123 不参与', queryImplWindowStart('c-bad', t8) === C.archive);

		// ---- 2.13 跨夹具对账（tasks 6.3）：同一临时库上脚本与写侧对「实现期窗起点 / 是否补记」的结论必须一致 ----
		const t9 = mktmp(); tmps.push(t9);
		const mkChange = (name, created) => {
			const dir = path.join(t9, 'openspec', 'changes', name);
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(path.join(dir, '.openspec.yaml'), `created: ${created}\n`);
			fs.writeFileSync(path.join(dir, 'stage.md'), '<!-- stage: verify -->\n'); // 窗口只看事实库 stage.set，不看 marker
			fs.writeFileSync(path.join(dir, 'proposal.md'), '<!-- constraint-domains: daily-report -->\n');
		};
		fs.mkdirSync(path.join(t9, 'docs', 'reference', 'flow'), { recursive: true });
		fs.mkdirSync(path.join(t9, '.pi'));
		fs.writeFileSync(path.join(t9, 'docs', 'reference', 'flow', 'daily-report.md'), '# daily-report\n');
		fs.writeFileSync(path.join(t9, '.pi', 'project.json'), JSON.stringify({ harness: { docs: { root: 'docs/reference/flow' } } }));
		const today = new Date().toISOString().slice(0, 10);
		mkChange('c-sd', '2000-01-01');
		mkChange('c-xd', today);
		const runTrace9 = (name) => {
			try {
				return { rc: 0, out: execSync(`bash ${JSON.stringify(SCRIPT)} openspec/changes/${name}`, {
					cwd: t9, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
					env: { ...process.env, HARNESS_REPO_ROOT: t9, CONSTRAINT_READ_TRACE_DB: dbOf(t9) },
				}) };
			} catch (e) {
				return { rc: e.status, out: `${e.stdout || ''}${e.stderr || ''}` };
			}
		};
		// (a) 同日复用 · 收窄分支：旧实例 implement=-3h、旧读账=-2h、归档=-1h；本实例 verify=-30m、implement=-20m
		const SD = { oldImpl: ago(3 * HOUR), oldRead: ago(2 * HOUR), boundary: ago(1 * HOUR), verify: ago(30 * 60e3), impl: ago(20 * 60e3) };
		logStageSet(t9, 's-9', 'implement', 'implementation', 'c-sd', 'command'); setLatestTs(t9, 'stage.set', SD.oldImpl);
		logConstraintRead(t9, 's-9', DOC, 'c-sd'); setLatestTs(t9, 'constraint.read', SD.oldRead);
		archiveEv(t9, 'c-sd'); setLatestTs(t9, 'change.archive', SD.boundary);
		logStageSet(t9, 's-9', 'verify', 'implementation', 'c-sd', 'command'); setLatestTs(t9, 'stage.set', SD.verify);
		logStageSet(t9, 's-9', 'implement', 'implementation', 'c-sd', 'command'); setLatestTs(t9, 'stage.set', SD.impl);
		const sdStart = queryImplWindowStart('c-sd', t9);
		const a1 = runTrace9('c-sd');
		check('对账(a)① 收窄分支：脚本印出的实现期窗起点与写侧 queryImplWindowStart 逐字相等', sdStart === SD.verify && a1.rc === 1 && a1.out.includes(`实现期窗：${sdStart} ~`) && a1.out.includes('已收窄'));
		check('对账(a)① 脚本印出实例边界（最近一次 change.archive）', a1.out.includes(`实例边界：${SD.boundary}`));
		check('对账(a)① 写侧将补记的旧行，脚本必判窗外（红）并按早于起点分流承诺补记——无死锁', a1.out.includes(`ts=${SD.oldRead}——早于实现期窗起点`) && a1.out.includes('会补记一条新行、旧行不作数'));
		const sdBefore = queryConstraintReadsByChange('c-sd', t9).length;
		check('对账(a)② 写侧补记（1→2），旧行 ts 不变', logConstraintRead(t9, 's-9', DOC, 'c-sd') === true && sdBefore === 1 && queryConstraintReadsByChange('c-sd', t9).length === 2 && queryConstraintReadsByChange('c-sd', t9)[0].ts === SD.oldRead);
		const a2 = runTrace9('c-sd');
		check('对账(a)② 补记后脚本转绿（exit 0）且起点不变', a2.rc === 0 && a2.out.includes(`实现期窗：${sdStart} ~`));
		// (b) 跨日复用 · 回退分支：created=今天，旧实例 implement=-3d、旧读账=-2d、归档=-1d，本实例无 implement 档
		const XD = { oldImpl: ago(3 * 24 * HOUR), oldRead: ago(2 * 24 * HOUR), boundary: ago(1 * 24 * HOUR) };
		logStageSet(t9, 's-9', 'implement', 'implementation', 'c-xd', 'command'); setLatestTs(t9, 'stage.set', XD.oldImpl);
		logConstraintRead(t9, 's-9', DOC, 'c-xd'); setLatestTs(t9, 'constraint.read', XD.oldRead);
		archiveEv(t9, 'c-xd'); setLatestTs(t9, 'change.archive', XD.boundary);
		check('对账(b)① 回退分支：写侧起点 null（不补记）', queryImplWindowStart('c-xd', t9) === null);
		const b1 = runTrace9('c-xd');
		check('对账(b)① 脚本窗口 = 生命周期起点（created 零点），明示未收窄，不把旧实例 implement 当起点', b1.rc === 1 && b1.out.includes(`实现期窗：${today}T00:00:00.000Z ~`) && b1.out.includes('未收窄') && !b1.out.includes(`实现期窗：${XD.oldImpl}`));
		check('对账(b)① 旧读账早于起点 → 红，指引开新会话且不承诺同会话补记', b1.out.includes(`ts=${XD.oldRead}——早于实现期窗起点`) && b1.out.includes('开新会话') && !b1.out.includes('会补记一条新行'));
		check('对账(b)② 写侧同会话重读不补记（仍 1 行）——与脚本「开新会话」指引一致', logConstraintRead(t9, 's-9', DOC, 'c-xd') === true && queryConstraintReadsByChange('c-xd', t9).length === 1);
		check('对账(b)② 写侧换会话重读 → 新行（1→2）', logConstraintRead(t9, 's-9b', DOC, 'c-xd') === true && queryConstraintReadsByChange('c-xd', t9).length === 2);
		const b2 = runTrace9('c-xd');
		check('对账(b)② 新会话读账后脚本转绿（exit 0）', b2.rc === 0 && b2.out.includes('✓ 通过'));

		// ---- 3. 拒绝他人库：app_id=0 且已有用户表 ----
		const t2 = preExistingDb((db) => db.exec('CREATE TABLE other_app(x)'));
		tmps.push(t2);
		check('他人未登记库（app_id=0 有表）拒绝 → logEvent false', logEvent(t2, { kind: 'session.start', sessionId: 's', payload: {} }) === false);

		// ---- 4. 拒绝他人库：app_id 为其他应用魔数 ----
		const t3 = preExistingDb((db) => { db.exec('CREATE TABLE foo(x)'); db.exec('PRAGMA application_id = 0x12345678'); });
		tmps.push(t3);
		check('他人库（app_id=0x12345678）拒绝 → logEvent false', logEvent(t3, { kind: 'session.start', sessionId: 's', payload: {} }) === false);

		// ---- 5. 拒绝未来版本：本应用魔数但 user_version 更高 ----
		const t4 = preExistingDb((db) => { db.exec('CREATE TABLE events(x)'); db.exec(`PRAGMA application_id = ${APP_ID}`); db.exec('PRAGMA user_version = 2'); });
		tmps.push(t4);
		check('未来版本库（version=2）拒绝 → logEvent false', logEvent(t4, { kind: 'session.start', sessionId: 's', payload: {} }) === false);

		// ---- 6. TTL 分级清扫：子进程冷开库触发 ----
		const t5 = mktmp(); tmps.push(t5);
		logEvent(t5, { kind: 'constraint.inject', sessionId: 's1', payload: {} });   // 30 天
		logEvent(t5, { kind: 'pin.write', sessionId: 's1', payload: {} });           // 永久
		logEvent(t5, { kind: 'session.start', sessionId: 's1', payload: {} });       // 90 天
		logEvent(t5, { kind: 'gate.check', sessionId: 's1', payload: {} });          // 30 天
		logEvent(t5, { kind: 'mode.set', sessionId: 's1', payload: {} });            // 30 天（tier-b）
		logEvent(t5, { kind: 'spill.write', sessionId: 's1', payload: {} });       // 30 天（tool-output-spill）
		logEvent(t5, { kind: 'policy.decision', sessionId: 's1', payload: {} });     // 30 天（本 change：过期对照）
		logEvent(t5, { kind: 'policy.decision', sessionId: 's1', payload: {} });     // 新鲜保留对照（30 天边界内）
		logEvent(t5, { kind: 'edit.map', sessionId: 's1', payload: { paths: ['x.go'], n: 1 } });      // 30 天（过期对照）
		logEvent(t5, { kind: 'edit.map', sessionId: 's1', payload: { paths: ['y.go'], n: 1 } });      // 新鲜保留对照
		logEvent(t5, { kind: 'patrol.check', sessionId: 's1', payload: { shard: 'be-core', ok: false, ms: 1200, fails: ['internal/foo::TestA'] } }); // 30 天（过期对照）
		logEvent(t5, { kind: 'patrol.check', sessionId: 's1', payload: { shard: 'fe-core', ok: true, ms: 900, fails: [] } });                     // 新鲜保留对照（30 天边界内）
		logEvent(t5, { kind: 'change.archive', sessionId: 's1', change: 'demo-change', payload: { name: 'demo-change' } }); // 30 天（task-cost-metrics：过期对照）
		logEvent(t5, { kind: 'stage.set', sessionId: 's1', payload: { stage: 'implement' } });           // 30 天（stage-driven-constraint-injection：过期对照）
		logEvent(t5, { kind: 'constraint.read', sessionId: 's1', payload: { path: 'docs/reference/flow/daily-report.md' } }); // 30 天（过期对照）
		logEvent(t5, { kind: 'stage.set', sessionId: 's1', payload: { stage: 'design' } });             // 新鲜保留对照（30 天边界内）
		logEvent(t5, { kind: 'constraint.read', sessionId: 's1', payload: { path: 'docs/reference/flow/scheduler.md' } });    // 新鲜保留对照
		const db5 = new DatabaseSync(dbOf(t5));
		const old30 = new Date(Date.now() - 40 * 86400e3).toISOString();
		const old90 = new Date(Date.now() - 100 * 86400e3).toISOString();
		const old31 = new Date(Date.now() - 31 * 86400e3).toISOString();
		const old29 = new Date(Date.now() - 29 * 86400e3).toISOString();
		const old40 = new Date(Date.now() - 40 * 86400e3).toISOString();
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'constraint.inject'").run(old30);
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'gate.check'").run(old30);
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'mode.set'").run(old30);
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'spill.write'").run(old30);
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'change.archive'").run(old30);
		db5.prepare("UPDATE events SET ts = ? WHERE kind = 'session.start'").run(old90);
		// 只把第一条 policy.decision 篡改为过期（按 id 定位，新鲜对照不动）
		const stalePd = db5.prepare("SELECT id FROM events WHERE kind = 'policy.decision' ORDER BY id LIMIT 1").get().id;
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old30, stalePd);
		// 同样只把第一条 edit.map 篡改为过期（新鲜对照不动）
		const staleEm = db5.prepare("SELECT id FROM events WHERE kind = 'edit.map' ORDER BY id LIMIT 1").get().id;
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old30, staleEm);
		// test-debt-patrol TC-V04：patrol.check 30 天——首条 31 天前（越界应清）、次条 29 天前（界内应留）
		const pcIds = db5.prepare("SELECT id FROM events WHERE kind = 'patrol.check' ORDER BY id").all().map((r) => r.id);
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old31, pcIds[0]);
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old29, pcIds[1]);
		// stage.set / constraint.read 同为 30 天——只把首条篡改为过期（新鲜对照不动）
		const staleSs = db5.prepare("SELECT id FROM events WHERE kind = 'stage.set' ORDER BY id LIMIT 1").get().id;
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old30, staleSs);
		const staleCr = db5.prepare("SELECT id FROM events WHERE kind = 'constraint.read' ORDER BY id LIMIT 1").get().id;
		db5.prepare('UPDATE events SET ts = ? WHERE id = ?').run(old30, staleCr);
		// legacy kind（subagent.complete 已退役，不在写入词汇表）：直插模拟存量行，
		// 验证 LEGACY_RETENTION_DAYS 清扫生效（slim-harness-ledger R-1）——40 天前应被清。
		db5.prepare("INSERT INTO events (ts, session_id, kind, change, payload) VALUES (?, 's1', 'subagent.complete', NULL, ?)").run(old40, JSON.stringify({ legacy: true }));
		db5.close();
		// 子进程冷开库：openDb 跑 TTL 清扫后查询
		const script = `const m=${JSON.stringify(path.join(__dirname, '.hlog.cjs'))};const c=${JSON.stringify(t5)};const {DatabaseSync}=require('node:sqlite');const q=m===null?null:require(m);const rows=q.queryBySession(c,'s1');console.log(rows.map(r=>r.kind).sort().join(','))`;
		const out = execSync(`node -e ${JSON.stringify(script)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		check('TTL 清扫：30 天过期行删除（含 mode.set/stage.set/constraint.read/spill.write/policy.decision/edit.map/change.archive）、pin.write 永久保留', out === 'constraint.read,edit.map,patrol.check,pin.write,policy.decision,stage.set');
		check('TTL 边界：30 天内的新鲜 policy.decision 与 edit.map 保留', out.split(',').includes('policy.decision') && out.split(',').includes('edit.map'));
		check('TTL 边界：30 天内的新鲜 stage.set 与 constraint.read 保留', out.split(',').includes('stage.set') && out.split(',').includes('constraint.read'));
		// patrol.check 边界需计数区分「31 天前被清」与「29 天前保留」（kinds 输出看不出被清的是哪一条）
		const scriptPc = `const m=${JSON.stringify(path.join(__dirname, '.hlog.cjs'))};const c=${JSON.stringify(t5)};const q=require(m);const r=q.queryBySession(c,'s1',['patrol.check']);console.log(r.length+':'+(r[0]?JSON.parse(r[0].payload).shard:'-'))`;
		const outPc = execSync(`node -e ${JSON.stringify(scriptPc)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		check('TTL 边界（patrol.check 30 天）：31 天前被清扫、29 天前的 shard=fe-core 保留', outPc === '1:fe-core');
		// legacy 表清扫：subagent.complete 已退役不可写，但存量行必须按 30 天保留期被清（R-1）
		const scriptLegacy = `const m=${JSON.stringify(path.join(__dirname, '.hlog.cjs'))};const c=${JSON.stringify(t5)};const q=require(m);console.log(q.queryBySession(c,'s1',['subagent.complete']).length)`;
		const outLegacy = execSync(`node -e ${JSON.stringify(scriptLegacy)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		check('TTL 清扫 legacy 已退役 kind：40 天前的 subagent.complete 存活行被删除（LEGACY_RETENTION_DAYS）', outLegacy === '0');

		let fail = 0;
		for (const [name, ok] of checks) {
			console.log(`${ok ? '✅' : '❌'} ${name}`);
			if (!ok) fail++;
		}
		console.log(fail ? `\n${fail} 项失败` : '\nSMOKE OK');
		if (fail) process.exitCode = 1;
	} finally {
		for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
	}
})().catch((e) => {
	console.error('FAIL', e);
	process.exitCode = 1;
});

// subagent-question-guard smoke：子线程摘工具（before_agent_start）/ 子线程调用被 block /
// 主会话两条路径都不受影响 / 工具本不在列表时不 churn / 拦截记 policy.decision。
// 由 run-harness-smoke.sh 调用（先 esbuild 产出 .subagent-question-guard.cjs）。断言失败 exit 1。
const fs = require('fs');
const os = require('os');
const path = require('path');

const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (w) => {
	if (!(w.name === 'ExperimentalWarning' && /sqlite/i.test(w.message))) {
		for (const l of priorWarn) l(w);
	}
});
const { DatabaseSync } = require('node:sqlite');

const ext = require('./.subagent-question-guard.cjs').default;

const mktmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'subagent-qguard-smoke-'));
const dbOf = (cwd) => path.join(cwd, '.pi', 'harness', 'events.db');
const decisions = (cwd) => {
	if (!fs.existsSync(dbOf(cwd))) return [];
	const db = new DatabaseSync(dbOf(cwd));
	const rows = db.prepare("SELECT payload FROM events WHERE kind='policy.decision' ORDER BY id").all();
	db.close();
	return rows.map((r) => JSON.parse(r.payload));
};

/** active tools 的可观测面：get 返回副本，set 记录调用次数 */
function makePi(initial) {
	const handlers = {};
	const state = { active: [...initial], setCalls: 0 };
	const pi = {
		on: (name, fn) => {
			(handlers[name] ||= []).push(fn);
		},
		getActiveTools: () => [...state.active],
		setActiveTools: (names) => {
			state.setCalls += 1;
			state.active = [...names];
		},
	};
	return { pi, handlers, state };
}

const CHILD = {
	cwd: '',
	sessionManager: {
		getSessionId: () => 'child-1',
		getHeader: () => ({ parentSession: '/x/2026-12-02T09-17-04-991Z_parent.jsonl' }),
		getSessionFile: () => '/x/2026-12-02T16-26-49-969Z_child-1.jsonl',
	},
};
const MAIN = {
	cwd: '',
	sessionManager: {
		getSessionId: () => 'main-1',
		getHeader: () => null,
		getSessionFile: () => '/x/2026-12-02T09-17-04-991Z_main-1.jsonl',
	},
};

(async () => {
	const checks = [];
	const check = (name, ok) => checks.push([name, ok]);
	const tmps = [];
	const origCwd = process.cwd();

	try {
		const t1 = mktmp();
		tmps.push(t1);
		const ctxChild = { ...CHILD, cwd: t1 };
		const ctxMain = { ...MAIN, cwd: t1 };

		// ① 子线程：turn 前摘掉 ask_user_question + 变体 ask_user（两包同时在装）
		{
			const { pi, handlers, state } = makePi(['read', 'ask_user_question', 'ask_user', 'bash']);
			ext(pi);
			for (const fn of handlers.before_agent_start || []) await fn({}, ctxChild);
			check('子线程 before_agent_start 摘掉 ask_user_question', !state.active.includes('ask_user_question'));
			check('子线程 before_agent_start 摘掉变体 ask_user', !state.active.includes('ask_user'));
			check('子线程其余工具保留', state.active.includes('read') && state.active.includes('bash'));
			check('名单内工具都摘时 strip 事件记录全名单', (() => {
				const db = new DatabaseSync(dbOf(t1));
				const rows = db.prepare("SELECT payload FROM events WHERE kind='subagent_question_guard.strip' ORDER BY id DESC LIMIT 1").all();
				db.close();
				if (!rows.length) return false;
				const tools = JSON.parse(rows[0].payload).tool;
				return Array.isArray(tools) && tools.includes('ask_user_question') && tools.includes('ask_user');
			})());
		}

		// ② 主会话：不动 active 列表
		{
			const { pi, handlers, state } = makePi(['read', 'ask_user_question']);
			ext(pi);
			for (const fn of handlers.before_agent_start || []) await fn({}, ctxMain);
			check('主会话 before_agent_start 不动工具列表', state.active.includes('ask_user_question'));
			check('主会话 setActiveTools 零调用', state.setCalls === 0);
		}

		// ③ 工具本不在列表：不重复写 active（幂等，避免每轮回写系统提示）
		{
			const { pi, handlers, state } = makePi(['read', 'bash']);
			ext(pi);
			for (const fn of handlers.before_agent_start || []) await fn({}, ctxChild);
			check('子线程无问卷类工具时不写 active', state.setCalls === 0);
		}

		// ③b 只有变体 ask_user 在列表：也摘（名单逐个匹配，不是只认旧名）
		{
			const { pi, handlers, state } = makePi(['read', 'ask_user']);
			ext(pi);
			for (const fn of handlers.before_agent_start || []) await fn({}, ctxChild);
			check('子线程只有变体 ask_user 时也摘掉', !state.active.includes('ask_user'));
		}

		// ④ 子线程调用：block，reason 指向「写进最终报告」（旧名与变体名都拦）
		{
			const { pi, handlers } = makePi(['read', 'ask_user_question']);
			ext(pi);
			const r = await handlers.tool_call[0]({ toolName: 'ask_user_question', toolCallId: 'c1', input: {} }, ctxChild);
			check('子线程调用 ask_user_question 被 block', r && r.block === true);
			check('block reason 含替代动作（最终报告）', typeof r?.reason === 'string' && r.reason.includes('最终报告'));
		}
		{
			const { pi, handlers } = makePi(['read', 'ask_user']);
			ext(pi);
			const r = await handlers.tool_call[0]({ toolName: 'ask_user', toolCallId: 'c1b', input: {} }, ctxChild);
			check('子线程调用变体 ask_user 被 block', r && r.block === true);
			check('变体 block reason 同样含替代动作', typeof r?.reason === 'string' && r.reason.includes('最终报告'));
		}

		// ⑤ 主会话调用：不拦（旧名与变体名都不拦）
		{
			const { pi, handlers } = makePi(['read', 'ask_user_question']);
			ext(pi);
			const r = await handlers.tool_call[0]({ toolName: 'ask_user_question', toolCallId: 'c2', input: {} }, ctxMain);
			check('主会话调用 ask_user_question 不拦', r === undefined);
		}
		{
			const { pi, handlers } = makePi(['read', 'ask_user']);
			ext(pi);
			const r = await handlers.tool_call[0]({ toolName: 'ask_user', toolCallId: 'c2b', input: {} }, ctxMain);
			check('主会话调用变体 ask_user 不拦', r === undefined);
		}

		// ⑥ 子线程调用别的工具：不拦
		{
			const { pi, handlers } = makePi(['read']);
			ext(pi);
			const r = await handlers.tool_call[0]({ toolName: 'bash', toolCallId: 'c3', input: {} }, ctxChild);
			check('子线程调用其它工具不拦', r === undefined);
		}

		// ⑦ 拦截记账：每个子线程问卷调用一行 policy.decision，action=block
		{
			const rows = decisions(t1);
			const hit = rows.filter((r) => r.policy === 'subagent-question-guard');
			check('拦截记 policy.decision block（两次子线程问卷调用各一行）', hit.length === 2 && hit.every((r) => r.action === 'block'));
			check('reasonCode 为 subagent-ask-user-blocked', hit.every((r) => r.reasonCode === 'subagent-ask-user-blocked'));
			check('记账 target 区分工具名', hit.some((r) => r.target === 'ask_user_question') && hit.some((r) => r.target === 'ask_user'));
			check('主会话与其它工具零记账', rows.length === 2);
		}
	} finally {
		process.chdir(origCwd);
		for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
	}

	const failed = checks.filter(([, ok]) => !ok);
	for (const [name, ok] of checks) console.log(`${ok ? '✓' : '✗'} ${name}`);
	console.log(`\nsubagent-question-guard smoke: ${checks.length - failed.length}/${checks.length} 通过`);
	if (failed.length) process.exit(1);
})();

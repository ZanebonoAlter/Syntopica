const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const priorWarn = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (warning) => {
	if (!(warning.name === 'ExperimentalWarning' && /sqlite/i.test(warning.message))) {
		for (const listener of priorWarn) listener(warning);
	}
});
const { DatabaseSync } = require('node:sqlite');

const bundle = require.resolve('./.scg.cjs');
const policy = 'subagent-context-guard';
const reminder = { type: 'custom_message', customType: policy };
const turn = { toolResults: [{}] };
const finalTurn = { toolResults: [] };

function load() {
	delete require.cache[bundle];
	return require(bundle).default;
}

function makePi(register = load()) {
	const handlers = {};
	const steers = [];
	const pi = {
		on: (name, fn) => (handlers[name] ||= []).push(fn),
		sendMessage: (msg, opts) => steers.push({ msg, opts }),
	};
	register(pi);
	return {
		pi, handlers, steers,
		fire: (ctx, event = turn, name = 'turn_end') => {
			for (const handler of handlers[name] ?? []) handler(event, ctx);
		},
	};
}

const usage = (tokens, contextWindow = 1000000) => () => ({ tokens, contextWindow, percent: null });
const CHILD = {
	sessionManager: {
		getHeader: () => ({ parentSession: '/x/2026-12-02T09-17-04-991Z_parent.jsonl' }),
		getSessionId: () => 'child',
		getEntries: () => [],
	},
	getContextUsage: usage(320000),
};
const MAIN = { ...CHILD, sessionManager: { ...CHILD.sessionManager, getHeader: () => null } };
const withSession = (ctx, overrides) => ({ ...ctx, sessionManager: { ...ctx.sessionManager, ...overrides } });
const fail = () => { throw new Error('smoke 故障'); };

function decisions(cwd) {
	const file = path.join(cwd, '.pi/harness/events.db');
	if (!fs.existsSync(file)) return [];
	const db = new DatabaseSync(file, { readOnly: true });
	try {
		return db.prepare(`SELECT session_id, payload FROM events WHERE kind='policy.decision'
			AND json_extract(payload, '$.policy') = ? ORDER BY id`).all(policy)
			.map(({ session_id, payload }) => ({ sessionId: session_id, ...JSON.parse(payload) }));
	} finally {
		db.close();
	}
}

let passed = 0;
function test(name, expected, run, { warnings = 0, off = false, ledger = expected } = {}) {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'syntopica-add-subagent-context-guard-smoke.'));
	const prevMode = process.env.SUBAGENT_CONTEXT_GUARD;
	const originalWarn = console.warn;
	const logs = [];
	try {
		if (off) process.env.SUBAGENT_CONTEXT_GUARD = 'off';
		else delete process.env.SUBAGENT_CONTEXT_GUARD;
		console.warn = (...args) => logs.push(args);
		const mock = makePi();
		const writeConfig = (raw) => {
			fs.mkdirSync(path.join(cwd, '.pi'), { recursive: true });
			fs.writeFileSync(path.join(cwd, '.pi/harness.json'), raw);
		};
		run({ ...mock, child: { ...CHILD, cwd }, main: { ...MAIN, cwd }, writeConfig });
		assert.equal(mock.steers.length, expected, `${name}：steer 条数`);
		assert.equal(decisions(cwd).length, ledger, `${name}：记账条数`);
		assert.equal(logs.length, warnings, `${name}：警告条数`);
		for (const [message] of logs) assert.equal(message, `[${policy}] fail-open`);
		passed++;
		console.log(`ok - ${name}`);
	} finally {
		console.warn = originalWarn;
		if (prevMode === undefined) delete process.env.SUBAGENT_CONTEXT_GUARD;
		else process.env.SUBAGENT_CONTEXT_GUARD = prevMode;
		fs.rmSync(cwd, { recursive: true, force: true });
	}
}

test('子线程超阈值：固定文案、steer 形状和账本', 1, ({ child, fire, steers }) => {
	fire(child);
	const [{ msg, opts }] = steers;
	assert.deepEqual(opts, { deliverAs: 'steer' });
	assert.equal(msg.customType, policy);
	assert.equal(msg.display, true);
	for (const part of ['320000 token', '阈值 300000', '窗口 1000000', '继续做完', '结束本轮并交回主线程',
		'已确认决策 / 已落盘文件 / 本轮问题 / 下一轮要做 / 红线 digest', '不要为了省上下文跳过门禁或省略验证。']) {
		assert.ok(msg.content.includes(part), `缺少文案：${part}`);
	}
	assert.ok(!msg.content.includes('收尾'));
	assert.deepEqual(decisions(child.cwd), [{
		sessionId: 'child', policy, action: 'warn', reasonCode: 'context-high', target: '320000/1000000',
	}]);
});
test('同一会话连跑五轮只发一条', 1, ({ child, fire }) => {
	fire(child);
	const landed = withSession(child, { getEntries: () => [reminder] });
	for (let i = 1; i < 5; i++) fire(landed);
});
test('压缩后仍以全量历史为准，不重发', 0, ({ child, fire }) => {
	fire(withSession(child, { getEntries: () => [reminder, { type: 'compaction' }], buildContextEntries: fail }));
});
test('重载后不重发', 1, ({ child, fire }) => {
	fire(child);
	const reloaded = makePi();
	reloaded.fire(withSession(child, { getEntries: () => [reminder] }));
	assert.equal(reloaded.steers.length, 0);
});
test('已发未落盘：同一会话不重发', 1, ({ child, fire }) => {
	fire(child);
	fire(child);
});
test('会话 id 不断变化且历史不可得，整个模块只发三条', 3, ({ child, fire, steers }) => {
	for (let i = 0; i < 10; i++) {
		fire(withSession(child, { getSessionId: () => `child-${i}`, getEntries: () => undefined }));
	}
	assert.equal(steers.length, 3);
});
test('同会话下一轮见到落盘，释放本会话额度但不重发', 4, ({ child, fire }) => {
	for (let i = 0; i < 4; i++) {
		const ctx = withSession(child, { getSessionId: () => `child-${i}` });
		fire(ctx);
		fire(withSession(ctx, { getEntries: () => [reminder] }), finalTurn);
	}
});
test('熔断后仍可见到落盘；只释放本会话额度且不重复释放', 4, ({ child, fire, steers }) => {
	const ctx = (i, entries = []) => withSession(child, { getSessionId: () => `child-${i}`, getEntries: () => entries });
	for (let i = 0; i < 4; i++) fire(ctx(i));
	assert.equal(steers.length, 3);
	fire(ctx(0, [reminder]));
	for (let i = 3; i < 6; i++) fire(ctx(i));
	fire(ctx(0, [reminder]));
	fire(ctx(6));
});
test('run 结束释放额度，但同一会话后续 run 不再提醒', 4, ({ child, fire, steers }) => {
	const ctx = (i) => withSession(child, { getSessionId: () => `child-${i}`, getEntries: () => undefined });
	const active = [ctx(0), ctx(1), ctx(2)];
	for (const session of active) fire(session);
	fire(ctx(3));
	assert.equal(steers.length, 3);
	for (const session of active) fire(session, { messages: [] }, 'agent_end');
	for (const session of active) fire(session);
	assert.equal(steers.length, 3);
	fire(ctx(4));
});
test('记账失败仍投递提醒，无异常抛出', 1, ({ child, fire }) => {
	fs.writeFileSync(path.join(child.cwd, '.pi'), 'not a directory');
	const originalError = console.error;
	const errors = [];
	try {
		console.error = (...args) => errors.push(args);
		assert.doesNotThrow(() => fire(child));
	} finally {
		console.error = originalError;
	}
	assert.equal(errors.length, 1);
	assert.match(errors[0][0], /^\[harness-log\] open db failed:/);
}, { ledger: 0 });
test('主线程不动', 0, ({ main, fire }) => fire(main));
test('拿不到会话 id 不发', 0, ({ child, fire }) => fire(withSession(child, { getSessionId: () => undefined })));
test('无工具结果不打扰', 0, ({ child, fire }) => fire(child, finalTurn));
test('未超阈值不动（包含等于）', 0, ({ child, fire }) => {
	for (const tokens of [100000, 300000]) fire({ ...child, getContextUsage: usage(tokens) });
});
test('token 不可得不误报', 0, ({ child, fire }) => {
	for (const getContextUsage of [usage(null), () => undefined, undefined]) fire({ ...child, getContextUsage });
});
test('小窗口按一半取整触发', 1, ({ child, fire, steers }) => {
	fire({ ...child, getContextUsage: usage(200000, 400001) });
	assert.equal(steers.length, 0);
	fire({ ...child, getContextUsage: usage(250000, 400001) });
	assert.match(steers[0].msg.content, /阈值 200000/);
});
test('缺省键与无效窗口使用 300000', 1, ({ child, fire, writeConfig, steers }) => {
	writeConfig('{}');
	fire({ ...child, getContextUsage: usage(300000, 0) });
	assert.equal(steers.length, 0);
	fire({ ...child, getContextUsage: usage(300001, 0) });
	assert.match(steers[0].msg.content, /阈值 300000/);
});
test('配置为 0 或负数关闭', 0, ({ child, fire, writeConfig }) => {
	for (const value of [0, -1]) {
		writeConfig(JSON.stringify({ subagentContextGuardThresholdTokens: value }));
		fire(child);
	}
});
test('坏文件回默认', 1, ({ child, fire, writeConfig, steers }) => {
	writeConfig('{');
	fire({ ...child, getContextUsage: usage(300000) });
	assert.equal(steers.length, 0);
	fire(child);
});
test('每轮重读配置，正数取整', 1, ({ child, fire, writeConfig, steers }) => {
	writeConfig('{"subagentContextGuardThresholdTokens":0}');
	fire(child);
	assert.equal(steers.length, 0);
	writeConfig('{"subagentContextGuardThresholdTokens":310000.9}');
	fire(child);
	assert.match(steers[0].msg.content, /阈值 310000，/);
});
test('环境开关不注册监听', 0, ({ handlers }) => assert.deepEqual(handlers, {}), { off: true });
test('用量查询抛异常：只告警', 0, ({ child, fire }) => fire({ ...child, getContextUsage: fail }), { warnings: 1 });
test('读历史抛异常：只告警', 0, ({ child, fire }) => fire(withSession(child, { getEntries: fail })), { warnings: 1 });
test('投递抛异常：不记账，也不重试', 0, ({ child, fire, pi }) => {
	let attempts = 0;
	pi.sendMessage = () => { attempts++; fail(); };
	fire(child);
	fire(child);
	assert.equal(attempts, 1);
}, { warnings: 1 });

console.log(`✓ subagent-context-guard: ${passed} smoke cases passed`);

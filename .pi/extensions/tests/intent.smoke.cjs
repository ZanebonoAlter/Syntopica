#!/usr/bin/env node
/* intent.smoke — 用户意图制品 grammar + 建档摘抄 白盒（add-intent-pin-checkpoints 1.1 / 1.2）
 * 纯函数：lib/intent.ts 的四段解析（真实制品 / 模板 / 空区 / 多行原话 + 代码围栏）、proposal 头部标记、
 *   编号锚点、复核黑名单、任务节、对账、四相位 checkIntent（0 / 1 / 2 + legacy 降级 + --strict）。
 * 集成：mock pi 挂 tool_call/tool_result → 配对 `openspec new change <name>` 成功回执 → 临时仓落
 *   intent.md 模板（两层窗口 / 300 字截断 / 原始时间 / 父会话回退 / 已存在不覆盖 / 失败不写盘），
 *   再用 1.1 的解析器吃一遍生成的模板。
 * 现场 esbuild bundle（相对导入无扩展名，直接 require 会失败；与 run-harness-smoke.sh 同手法，单跑自足）。
 * fixture 全落临时目录，finally 自清。跑法：node .pi/extensions/tests/intent.smoke.cjs */
"use strict";
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execSync } = require("node:child_process");

/* node:sqlite ExperimentalWarning 抑制（与 lib/harness-log 同策略） */
const priorWarn = process.listeners("warning");
process.removeAllListeners("warning");
process.on("warning", (w) => {
	if (!(w.name === "ExperimentalWarning" && /sqlite/i.test(w.message))) {
		for (const l of priorWarn) l(w);
	}
});

const REPO = path.resolve(__dirname, "../../..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "intent-smoke-"));
let pass = 0;
const ok = (name, fn) => {
	fn();
	pass++;
	console.log(`  ✓ ${name}`);
};

let I; // lib/intent bundle
let T; // harness-telemetry bundle

/* ---------------- fixture 工具 ---------------- */
const write = (rel, text) => {
	const f = path.join(TMP, rel);
	fs.mkdirSync(path.dirname(f), { recursive: true });
	fs.writeFileSync(f, text);
	return f;
};
const read = (f) => fs.readFileSync(f, "utf8");
const mkdirs = (rel) => fs.mkdirSync(path.join(TMP, rel), { recursive: true });

const GOAL_HEADER = ["| 编号 | 目标 | 你怎么复核 | 原话 |", "| --- | --- | --- | --- |"];
const GOAL_OK = "| G1 | 原话自动落进 change 目录 | 随便打开一个新 change 目录里的意图文件，原话区是你的原句 | U1 |";
const GOAL_OK2 = "| G2 | 不新增人工确认点 | 数一个 change 从建档到归档问了你几次，≤1 | U2 |";
const QUOTES_OK = [
	"- U1 「我觉得是不是得有汇报时的明确验收目标」（2026-12-01，本会话）",
	"- U2 「那这种又要我人工一个个确认。心智压力有点大」",
].join("\n");
/** 一份形状合法的 intent.md（各段可替换） */
const intentMd = ({ quotes = QUOTES_OK, goalRows = [GOAL_OK], nonGoals = "- N1 不做 pi-harness 通用包（U2）", source = "无", pinned = true } = {}) =>
	[
		pinned ? "<!-- intent: pinned -->" : "<!-- 未 pin -->",
		"",
		"# demo · 用户意图",
		"",
		"## 原话",
		"",
		quotes,
		"",
		"## 目标",
		"",
		...GOAL_HEADER,
		...goalRows,
		"",
		"## 不做",
		"",
		nonGoals,
		"",
		"## 来源",
		"",
		source,
		"",
	].join("\n");
const proposalMd = ({ pinned = true, bodyMarker = false } = {}) =>
	[
		"<!-- complexity: complex -->",
		"<!-- ui-impact: none -->",
		...(pinned ? ["<!-- intent: pinned -->"] : []),
		"<!-- diagrams: full(说明) -->",
		"",
		"## Why",
		"",
		...(bodyMarker ? ["正文里写 <!-- intent: pinned --> 不算"] : ["正文"]),
		"",
	].join("\n");
/** 在临时仓建一个 change 目录（openspec/changes/<name>），返回目录绝对路径 */
const change = (name, files) => {
	const dir = path.join(TMP, "repo/openspec/changes", name);
	for (const [f, text] of Object.entries(files)) write(path.join("repo/openspec/changes", name, f), text ?? "");
	return dir;
};
const codes = (r) => r.results.map((x) => x.code);

try {
	/* ---------------- bundle ---------------- */
	for (const [src, out] of [
		["../lib/intent.ts", "intent.cjs"],
		["../harness-telemetry.ts", "tel.cjs"],
	]) {
		execSync(
			`npx -y esbuild ${JSON.stringify(path.resolve(__dirname, src))} --bundle --platform=node --format=cjs --outfile=${JSON.stringify(path.join(TMP, out))}`,
			{ cwd: __dirname, stdio: ["ignore", "ignore", "ignore"] },
		);
	}
	I = require(path.join(TMP, "intent.cjs"));
	T = require(path.join(TMP, "tel.cjs"));

	/* ================= 1.1 纯函数 ================= */
	ok("真实制品：归档的 add-intent-pin-checkpoints/intent.md 解析出 U1–U5 / G1–G3 / N1–N2，来源「无」", () => {
		// 走归档目录而不是活跃目录：活跃目录会被 archive 移走，硬编码活跃路径会随归档随机变红。
		// 归档目录是 openspec 的永久家（archive 不清理），故不再加兜底复杂度；
		// 若将来真要清理归档，这条断言应改为自建 fixture。
		const dir = path.join(REPO, "openspec/changes/archive/2026-12-02-add-intent-pin-checkpoints");
		const doc = I.parseIntent(read(path.join(dir, "intent.md")));
		assert.deepEqual(doc.sections, ["原话", "目标", "不做", "来源"]);
		assert.deepEqual(doc.quotes.map((q) => q.id), ["U1", "U2", "U3", "U4", "U5"]);
		assert.equal(doc.quotes[0].text, "我觉得是不是得有汇报时的明确验收目标");
		assert.equal(doc.quotes[0].time, "2026-12-01");
		assert.equal(doc.quotes[1].time, null); // 手工样板省略时间：机检不把时间当引用前提
		assert.ok(doc.quotes[3].note && !/^\d{4}/.test(doc.quotes[3].note)); // U4 的尾注是说明不是时间
		assert.deepEqual(doc.goals.map((g) => [g.id, g.quotes]), [["G1", ["U3"]], ["G2", ["U2"]], ["G3", ["U1"]]]);
		assert.deepEqual(doc.nonGoals.map((n) => [n.id, n.quotes]), [["N1", ["U4"]], ["N2", ["U5"]]]);
		assert.equal(doc.source.kind, "none");
		assert.equal(I.parseIntentPinnedMarker(read(path.join(dir, "proposal.md"))), true);
		const block = I.renderIntentBlock(doc);
		assert.ok(block.split("\n").length <= 6, `稳定块最多 6 行，实际 ${block.split("\n").length}`);
		assert.ok(!block.includes("我觉得是不是"), "稳定块不含原话正文");
		for (const ph of ["propose", "apply", "chain"]) {
			assert.equal(I.checkIntent({ changeDir: dir, phase: ph }).code, 0, `${ph} 真实制品应通过`);
		}
	});

	ok("proposal 头部标记：只认头部注释区（空行 / 多行注释后仍算），正文里的同名注释不算", () => {
		assert.equal(I.parseIntentPinnedMarker(proposalMd({ pinned: true })), true);
		assert.equal(I.parseIntentPinnedMarker(proposalMd({ pinned: false, bodyMarker: true })), false);
		assert.equal(I.parseIntentPinnedMarker("<!-- a\n b -->\n\n<!-- intent: pinned -->\n# t"), true);
		assert.equal(I.parseIntentPinnedMarker("# t\n<!-- intent: pinned -->"), false);
		assert.equal(I.parseIntentPinnedMarker(null), false);
	});

	ok("模板 / 空区：propose 报 intent-quote-missing 且带手贴指引；detail 不含原话正文", () => {
		const tmpl = I.renderIntentTemplate({ changeName: "empty-one", quotes: [], origin: null, reason: "当前会话文件不可读", generatedAt: "2026-12-02T00:00:00Z" });
		const doc = I.parseIntent(tmpl);
		assert.deepEqual(doc.sections, ["原话", "目标", "不做", "来源"]);
		assert.equal(doc.quotes.length, 0);
		assert.equal(doc.source.kind, "none");
		const dir = change("empty-one", { "intent.md": tmpl, "proposal.md": proposalMd() });
		const r = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.equal(r.code, 1);
		assert.ok(codes(r).includes("intent-quote-missing"));
		assert.ok(codes(r).includes("intent-goal-missing"));
		assert.ok(!codes(r).includes("intent-goal-unanchored"), "没有目标行时不报未锚定");
		const q = r.results.find((x) => x.code === "intent-quote-missing");
		assert.ok(q.fix.includes("手工") && q.fix.includes("`## 原话`") && q.fix.includes("U1"), "修法给手贴指引");
		assert.ok(!q.detail.includes("原话正文"));
	});

	ok("编号锚点：目标引用不存在的 U7 / 不引用任何 U → intent-goal-unanchored，分别指出目标", () => {
		const dir = change("anchor-bad", {
			"intent.md": intentMd({ goalRows: ["| G1 | a | 打开看 | U7 |", "| G2 | b | 打开看 |  |"] }),
			"proposal.md": proposalMd(),
		});
		const r = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.equal(r.code, 1);
		const un = r.results.filter((x) => x.code === "intent-goal-unanchored");
		assert.equal(un.length, 2);
		assert.ok(un.some((x) => x.detail.includes("G1") && x.detail.includes("U7")));
		assert.ok(un.some((x) => x.detail.includes("G2") && x.detail.includes("没有引用")));
	});

	ok("目标契约：0 条 / 4 条 / 编号重复 / G10 → intent-goal-missing", () => {
		const mk = (goalRows) => change("goal-shape", { "intent.md": intentMd({ goalRows }), "proposal.md": proposalMd() });
		assert.ok(codes(I.checkIntent({ changeDir: mk([]), phase: "propose" })).includes("intent-goal-missing"));
		assert.ok(codes(I.checkIntent({ changeDir: mk(["| G1 | a | 打开看 | U1 |", "| G2 | b | 打开看 | U1 |", "| G3 | c | 打开看 | U1 |", "| G4 | d | 打开看 | U1 |"]), phase: "propose" })).includes("intent-goal-missing"));
		assert.ok(codes(I.checkIntent({ changeDir: mk(["| G1 | a | 打开看 | U1 |", "| G1 | b | 打开看 | U2 |"]), phase: "propose" })).includes("intent-goal-missing"));
		assert.ok(codes(I.checkIntent({ changeDir: mk(["| G10 | a | 打开看 | U1 |"]), phase: "propose" })).includes("intent-goal-missing"));
		const good = I.checkIntent({ changeDir: mk([GOAL_OK, GOAL_OK2, "| G3 | c | 打开看 | U1、U2 |"]), phase: "propose" });
		assert.equal(good.code, 0, `三条合规目标应通过：${JSON.stringify(codes(good))}`);
	});

	ok("复核黑名单：反引号 / 路径 / bash / pnpm / go test / node / npm / git / curl / 文件名 → intent-verify-not-user-side", () => {
		const bad = ["跑 `make check`", "看 front/src/x.ts 是否存在", "跑 pnpm test 看绿不绿", "bash scripts/x.sh", "go test ./...", "node -v", "npm run build", "git status 看一眼", "curl localhost:8080", "npx esbuild --version"];
		for (const v of bad) assert.ok(I.userSideVerifyProblem(v) !== null, `应判非用户侧：${v}`);
		for (const v of ["随便打开一个新 change 目录里的意图文件，原话区是你的原句", "数一个 change 从建档到归档问了你几次，≤1", "打开一份新建的变更，看看原话区是不是你的原句", "看完工回报第一屏，三行对账在大段文字前面"]) {
			assert.equal(I.userSideVerifyProblem(v), null, `应判用户侧：${v}`);
		}
		const dir = change("verify-bad", {
			"intent.md": intentMd({ goalRows: ["| G1 | a | 跑 `pnpm test` | U1 |", "| G2 | b | 看 a/b/c.go | U2 |", "| G3 | c | 打开看 | U1 |"] }),
			"proposal.md": proposalMd(),
		});
		const r = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.equal(r.code, 1);
		const nv = r.results.filter((x) => x.code === "intent-verify-not-user-side");
		assert.equal(nv.length, 2);
		assert.ok(nv.some((x) => x.detail.includes("G1") && x.detail.includes("反引号")));
		assert.ok(nv.some((x) => x.detail.includes("G2") && x.detail.includes("/")));
	});

	ok("多行原话 + 代码围栏：围栏里的 `## 目标` / `- U9` / `| G9 |` 不算标题或新条目；嵌套「」按深度配对", () => {
		const hand = [
			"## 原话",
			"",
			"- U1 「第一行",
			"  ## 目标",
			"  - U9 假条目",
			"  第二行」（2026-12-01T00:00:00Z）",
			"- U2 「带围栏：",
			"```js",
			"## 目标",
			"- U8 也是假的",
			"| G9 | 假目标 | 打开 | U1 |",
			"```",
			"结束」（2026-12-01T00:00:01Z）",
			"- U3 「引用了「内层」以后还剩外层」",
			"",
			"## 目标",
			"",
			...GOAL_HEADER,
			"| G1 | 真目标 | 打开看 | U1、U2 |",
			"",
			"## 不做",
			"",
			"- N1 假的（U8）",
			"",
			"## 来源",
			"",
			"无",
			"",
		].join("\n");
		const doc = I.parseIntent(hand);
		assert.deepEqual(doc.sections, ["原话", "目标", "不做", "来源"]);
		assert.deepEqual(doc.quotes.map((q) => q.id), ["U1", "U2", "U3"]);
		assert.equal(doc.quotes[0].text, "第一行\n## 目标\n- U9 假条目\n第二行");
		assert.equal(doc.quotes[0].time, "2026-12-01T00:00:00Z");
		assert.equal(doc.quotes[1].text, "带围栏：\n```js\n## 目标\n- U8 也是假的\n| G9 | 假目标 | 打开 | U1 |\n```\n结束");
		assert.equal(doc.quotes[2].text, "引用了「内层」以后还剩外层");
		assert.deepEqual(doc.goals.map((g) => g.id), ["G1"]);
		assert.deepEqual(doc.nonGoals.map((n) => n.id), ["N1"]);
		assert.deepEqual(I.parseIntent("```md\n## 目标对账\n```\n").sections, [], "围栏里的标题不开段");
	});

	ok("模板往返：机器摘抄的多行 + 围栏原话经 renderIntentTemplate → parseIntent 原样还原", () => {
		const text = "第一行\n```js\n## 目标\n- U9 假的\n| G9 | 假 | 假 | U9 |\n```\n  原本就缩进两格的行\n「内层」收尾";
		const tmpl = I.renderIntentTemplate({
			changeName: "round-trip",
			quotes: [{ ts: "2026-12-02T01:02:03.000Z", text, originalLength: text.length, truncated: false }],
			origin: "session",
			reason: null,
			generatedAt: "2026-12-02T01:02:04Z",
		});
		const doc = I.parseIntent(tmpl);
		assert.equal(doc.quotes.length, 1);
		assert.equal(doc.quotes[0].text, text);
		assert.equal(doc.quotes[0].time, "2026-12-02T01:02:03.000Z");
		assert.deepEqual(doc.goals, []);
		assert.equal(doc.source.kind, "none");
	});

	ok("legacy 降级：建档日 ≤ 切换日（含当天）propose/archive 只 warn 返回 0；--strict 变 1 且无 intent-legacy；apply 不降级", () => {
		const files = { "intent.md": intentMd(), "proposal.md": proposalMd({ pinned: false }), ".openspec.yaml": "schema: x\ncreated: 2026-12-01\n", "tasks.md": "## 1. 某节\n\n- [ ] a\n" };
		const dir = change("legacy-one", files);
		const p = I.checkIntent({ changeDir: dir, phase: "propose", cutoverDate: "2026-12-01", createdDate: "2026-12-01" });
		assert.equal(p.code, 0);
		assert.deepEqual(codes(p), ["intent-legacy"]);
		assert.ok(p.results[0].detail.includes("intent-marker-missing"), "提醒里列出被降级的原因码");
		const a = I.checkIntent({ changeDir: dir, phase: "archive", cutoverDate: "2026-12-01", createdDate: "2026-12-01" });
		assert.equal(a.code, 0);
		assert.deepEqual(codes(a), ["intent-legacy"]);
		const ap = I.checkIntent({ changeDir: dir, phase: "apply", cutoverDate: "2026-12-01" });
		assert.equal(ap.code, 1, "apply 照旧判");
		assert.deepEqual(codes(ap), ["intent-orphan-task"]);
		const s = I.checkIntent({ changeDir: dir, phase: "propose", cutoverDate: "2026-12-01", createdDate: "2026-12-01", strict: true });
		assert.equal(s.code, 1);
		assert.deepEqual(codes(s), ["intent-marker-missing"]);
		const newer = I.checkIntent({ changeDir: dir, phase: "propose", cutoverDate: "2026-11-30", createdDate: "2026-12-01" });
		assert.equal(newer.code, 1, "建档晚于切换日按正式规则拦");
		assert.deepEqual(codes(newer), ["intent-marker-missing"]);
		const noCutover = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.equal(noCutover.code, 1, "未配置切换日：不做 legacy 考虑");
		// createdDate 显式覆盖 .openspec.yaml
		const overridden = I.checkIntent({ changeDir: dir, phase: "propose", cutoverDate: "2026-12-01", createdDate: "2026-12-02" });
		assert.equal(overridden.code, 1);
	});

	ok("退出码 2：目录不存在 / 未知 phase / 切换日不可解析 / createdDate 不可解析或缺失", () => {
		const e1 = I.checkIntent({ changeDir: path.join(TMP, "nope"), phase: "propose" });
		assert.equal(e1.code, 2);
		assert.equal(e1.results[0].code, "check-error");
		assert.equal(I.checkIntent({ changeDir: TMP, phase: "bogus" }).code, 2);
		const dir = change("exit-two", { "intent.md": intentMd(), "proposal.md": proposalMd() });
		const e2 = I.checkIntent({ changeDir: dir, phase: "propose", cutoverDate: "2026-13-40" });
		assert.equal(e2.code, 2);
		const e3 = I.checkIntent({ changeDir: dir, phase: "archive", cutoverDate: "2026-12-01", createdDate: "not-a-date" });
		assert.equal(e3.code, 2);
		// 空目录：propose/archive 配了切换日时必须由调用方提供 createdDate，不得自行回退
		const empty = path.join(TMP, "repo/openspec/changes/exit-two-empty");
		mkdirs("repo/openspec/changes/exit-two-empty");
		const e4 = I.checkIntent({ changeDir: empty, phase: "propose", cutoverDate: "2026-12-01" });
		assert.equal(e4.code, 2);
		assert.deepEqual(codes(e4), ["check-error"]);
		assert.ok(e4.results[0].detail.includes("缺少 createdDate"));
		assert.ok(e4.results[0].fix.includes("resolveIntentGateDates"));
		assert.ok(!codes(e4).includes("intent-legacy"));
		// 不需要判档日期的相位 / 未配置切换日：同样的空目录按 1（intent-missing）走
		assert.equal(I.checkIntent({ changeDir: empty, phase: "apply" }).code, 1);
		assert.equal(I.checkIntent({ changeDir: empty, phase: "propose" }).code, 1);
		// .openspec.yaml created 非法值 → project-profile 回退到文件时间（可判定）：不报 2，也不因非法值被当成 legacy
		const bad2 = change("exit-two-badyaml", { "intent.md": intentMd(), "proposal.md": proposalMd({ pinned: false }), ".openspec.yaml": "created: 2026-02-30\n" });
		const rb = I.checkIntent({ changeDir: bad2, phase: "propose", cutoverDate: "2000-01-01", createdDate: "2026-12-02" });
		assert.equal(rb.code, 1);
		assert.deepEqual(codes(rb), ["intent-marker-missing"]);
		assert.equal(I.checkIntent({ changeDir: empty, phase: "archive", cutoverDate: "2026-12-01" }).code, 2, "archive 同样要求显式 createdDate");
		assert.equal(I.checkIntent({ changeDir: empty, phase: "apply", cutoverDate: "2026-12-01" }).code, 1, "apply 不需要判档日期");
	});

	ok("目标表：未转义 | 导致列数不符报 intent-goal-missing；转义后保留单元格内容", () => {
		const bad = I.checkIntent({
			changeDir: change("goal-pipe-bad", {
				"intent.md": intentMd({ goalRows: ["| G1 | a | b 两个口径 | 打开看 | U1 |"] }),
				"proposal.md": proposalMd(),
			}),
			phase: "propose",
		});
		assert.equal(bad.code, 1);
		assert.deepEqual(codes(bad), ["intent-goal-missing"]);
		assert.ok(bad.results[0].detail.includes("G1") && bad.results[0].detail.includes("5 列") && bad.results[0].detail.includes("4 列"));
		assert.ok(bad.results[0].fix.includes("须写成 `\\|`"));
		const row = "| G1 | a\\|b 两个口径 | 打开看 | U1 |";
		const doc = I.parseIntent(intentMd({ goalRows: [row] }));
		assert.equal(doc.goals[0].goal, "a|b 两个口径");
		assert.equal(doc.goals[0].verify, "打开看");
		assert.equal(I.checkIntent({ changeDir: change("goal-pipe-ok", { "intent.md": intentMd({ goalRows: [row] }), "proposal.md": proposalMd() }), phase: "propose" }).code, 0);
	});

	ok("apply：一次列全所有漏 `→ G<n>` 的任务节（含尾三节）；围栏里的 `## 9.` 不算；缺 tasks.md 也报", () => {
		const tasks = [
			"## 1. 实现 → G1",
			"- [ ] a",
			"## 2. 缺编号的节",
			"- [ ] b",
			"```md",
			"## 9. 围栏里的假节",
			"```",
			"## 6. 测试",
			"## 7. 文档 → `G2`",
			"## 8. 验证",
			"### 8.1 子节不算任务节",
		].join("\n");
		const dir = change("apply-orphans", { "intent.md": intentMd(), "proposal.md": proposalMd(), "tasks.md": tasks });
		const r = I.checkIntent({ changeDir: dir, phase: "apply" });
		assert.equal(r.code, 1);
		assert.deepEqual(codes(r), ["intent-orphan-task"], "一条诊断列全");
		const d = r.results[0].detail;
		for (const t of ["2. 缺编号的节", "6. 测试", "8. 验证"]) assert.ok(d.includes(t), `应列出：${t}`);
		assert.ok(!d.includes("9."), "围栏里的假节不列");
		assert.ok(!d.includes("8.1"), "三级子节不列");
		const all = I.checkIntent({ changeDir: change("apply-ok", { "tasks.md": "## 1. a → G1\n## 6. 测试 → G1\n## 7. 文档 → G2\n## 8. 验证 → G3\n" }), phase: "apply" });
		assert.equal(all.code, 0);
		const none = I.checkIntent({ changeDir: change("apply-none", { "tasks.md": "## 说明\n" }), phase: "apply" });
		assert.equal(none.code, 1);
		assert.equal(I.checkIntent({ changeDir: change("apply-missing", { "proposal.md": "x" }), phase: "apply" }).code, 1, "有目录但缺 tasks.md → 1");
		const noIntent = I.checkIntent({ changeDir: change("apply-no-intent", { "tasks.md": "## 1. 实现\n" }), phase: "apply" });
		assert.equal(noIntent.code, 1);
		assert.deepEqual(codes(noIntent), ["intent-orphan-task"]);
		assert.ok(noIntent.results[0].fix.includes("先补 intent.md") && noIntent.results[0].fix.includes("原话"));
		assert.ok(noIntent.results[0].fix.includes("legacy") && noIntent.results[0].fix.includes("propose/archive 会降级提醒"));
	});

	ok("chain：来源「来自」时按 change 名在活跃 / 归档目录解析上游并查 G<n>；悬空 / 越界 / 多义 / 无该目标 → intent-chain-unlinked", () => {
		mkdirs("repo/openspec/changes/archive");
		const upstreamIntent = intentMd({ goalRows: ["| G1 | a | 打开看 | U1 |", "| G2 | b | 打开看 | U2 |"] });
		change("up-active", { "intent.md": upstreamIntent });
		change("archive/2026-11-01-up-archived", { "intent.md": upstreamIntent });
		const src = (c, g) => `来自 \`${c}\` 的 \`${g}\``;
		const mk = (name, source) => change(name, { "intent.md": intentMd({ source }), "proposal.md": proposalMd() });
		assert.equal(I.checkIntent({ changeDir: mk("c1", src("up-active", "G2")), phase: "chain" }).code, 0);
		assert.equal(I.checkIntent({ changeDir: mk("c2", src("up-archived", "G2")), phase: "chain" }).code, 0, "归档目录允许 <日期>-<change>");
		assert.equal(I.checkIntent({ changeDir: mk("c3", src("up-active", "G9")), phase: "chain" }).code, 1);
		assert.equal(I.checkIntent({ changeDir: mk("c4", src("no-such-change", "G1")), phase: "chain" }).code, 1);
		assert.equal(I.checkIntent({ changeDir: mk("c5", src("../evil", "G1")), phase: "chain" }).code, 1, "路径逃逸不放");
		assert.equal(I.checkIntent({ changeDir: mk("c6", "无（根因调查）"), phase: "chain" }).code, 0, "来源「无」不要求上游");
		const unk = I.checkIntent({ changeDir: mk("c7", "随便写点"), phase: "chain" });
		assert.equal(unk.code, 1);
		assert.deepEqual(codes(unk), ["intent-chain-unlinked"]);
		assert.equal(I.checkIntent({ changeDir: change("c8", { "proposal.md": "x" }), phase: "chain" }).code, 1, "缺 intent.md");
		// 两个归档目录同名 → 无法唯一定位
		change("archive/2026-11-02-up-archived", { "intent.md": upstreamIntent });
		const amb = I.checkIntent({ changeDir: mk("c9", src("up-archived", "G2")), phase: "chain" });
		assert.equal(amb.code, 1);
		assert.ok(amb.results[0].detail.includes("无法唯一定位"));
		// 活跃优先于归档：活跃副本有 G2、归档副本没有 → 仍通过
		change("up-both", { "intent.md": upstreamIntent });
		change("archive/2026-11-03-up-both", { "intent.md": intentMd({ goalRows: ["| G1 | a | 打开看 | U1 |"] }) });
		assert.equal(I.checkIntent({ changeDir: mk("c10", src("up-both", "G2")), phase: "chain" }).code, 0);
	});

	ok("archive：任选一份完整「目标对账」，逐 G 查状态与紧随理由行；没到缺理由 → intent-unmet；不拼两份", () => {
		const base = { "intent.md": intentMd({ goalRows: [GOAL_OK, GOAL_OK2] }), "proposal.md": proposalMd() };
		const goodReview = "## 目标对账\n\n- G1：到了\n- G2：到了\n";
		assert.equal(I.checkIntent({ changeDir: change("a1", { ...base, "review.md": goodReview }), phase: "archive" }).code, 0);
		const noReason = I.checkIntent({ changeDir: change("a2", { ...base, "review.md": "## 目标对账\n\n- G1：到了\n- G2：没到\n" }), phase: "archive" });
		assert.equal(noReason.code, 1);
		assert.deepEqual(codes(noReason), ["intent-unmet"]);
		assert.ok(noReason.results[0].detail.includes("G2"));
		const withReason = I.checkIntent({ changeDir: change("a3", { ...base, "review.md": "## 目标对账\n\n- G1：到了\n- G2：没到\n\n  - 理由：时间不够，补在下一 change\n" }), phase: "archive" });
		assert.equal(withReason.code, 0, "有理由的没到不阻断");
		const wrongIndent = I.checkIntent({ changeDir: change("a4", { ...base, "review.md": "## 目标对账\n\n- G2：没到\n- 理由：没缩进不算\n" }), phase: "archive" });
		assert.equal(wrongIndent.code, 1, "理由行须缩进两格紧随");
		const missingG = I.checkIntent({ changeDir: change("a5", { ...base, "review.md": "## 目标对账\n\n- G1：到了\n" }), phase: "archive" });
		assert.equal(missingG.code, 1);
		assert.ok(missingG.results[0].detail.includes("G2"));
		// tasks.md 验证节里的 ### 目标对账 同样可用；围栏里的字样不算
		const tasksRec = "## 8. 验证 → G1\n\n### 目标对账\n\n- G1：到了\n- G2：到了\n\n```md\n## 目标对账\n- G9：到了\n```\n";
		assert.equal(I.checkIntent({ changeDir: change("a6", { ...base, "tasks.md": tasksRec }), phase: "archive" }).code, 0);
		assert.equal(I.checkIntent({ changeDir: change("a7", { ...base, "tasks.md": "```md\n### 目标对账\n- G1：到了\n```\n" }), phase: "archive" }).code, 1, "围栏里的对账块不算");
		const split = I.checkIntent({ changeDir: change("a8", { ...base, "review.md": "## 目标对账\n\n- G1：到了\n", "tasks.md": "## 8. 验证\n\n### 目标对账\n\n- G2：到了\n" }), phase: "archive" });
		assert.equal(split.code, 1, "两份各缺一半不能拼");
		assert.ok(split.results[0].detail.includes("不拼两份"));
		assert.equal(I.checkIntent({ changeDir: change("a9", base), phase: "archive" }).code, 1, "没有对账块");
		assert.equal(I.checkIntent({ changeDir: change("a10", { "proposal.md": "x" }), phase: "archive" }).code, 1, "缺 intent.md");
		// 覆盖全但「没到」缺理由的那份不合格，不锁死它：另一处合格对账顶上
		const fallback = I.checkIntent({
			changeDir: change("a11", {
				...base,
				"review.md": "## 目标对账\n\n- G1：到了\n- G2：没到\n",
				"tasks.md": "## 8. 验证 → G1\n\n### 目标对账\n\n- G1：到了\n- G2：没到\n  - 理由：待下个 change\n",
			}),
			phase: "archive",
		});
		assert.equal(fallback.code, 0, JSON.stringify(fallback.results));
		assert.deepEqual(I.parseReconciliation(null), null);
		assert.deepEqual(I.parseReconciliation("### 目标对账\n- G1：到了\n", "review.md"), null, "review.md 只认二级标题");
		assert.deepEqual(I.parseReconciliation("## 目标对账\n- G1：到了\n", "tasks.md"), null, "tasks.md 不认二级目标对账");
		assert.deepEqual(I.parseReconciliation("## 2. 实现 → G1\n\n### 目标对账\n- G1：到了\n", "tasks.md"), null, "tasks.md 只认验证节里的三级目标对账");
		assert.deepEqual(I.parseReconciliation("## 8. 验证 → G1\n\n### 目标对账\n- **G1**：到了\n", "tasks.md"), [{ goalId: "G1", status: "met", reason: null }], "验证节接受加粗编号");
		assert.deepEqual(I.parseReconciliation("## 目标对账\n- **G1**：没到\n  - 理由：x\n- G1：到了\n"), [{ goalId: "G1", status: "unmet", reason: "x" }], "同 G 重复取首条");
	});

	ok("建档命令配对纯函数：引号 / flag / 命令链 / opsx；非法名与 isError → null", () => {
		assert.equal(I.isNewChangeCommand('openspec new change "add-x"'), true);
		assert.equal(I.isNewChangeCommand("opsx new change add-x"), true);
		assert.equal(I.isNewChangeCommand("openspec new changes"), false);
		assert.equal(I.extractNewChangeName('openspec new change "add-x"'), "add-x");
		assert.equal(I.extractNewChangeName("cd repo && openspec new change add-x"), "add-x");
		assert.equal(I.extractNewChangeName("openspec new change add-x --schema x"), "add-x", "名字之后的 flag 不影响");
		// 名字之前带值的 flag（--schema x）与 extractArchiveChangeName 同口径取首个非 flag 词 → 提错名；
		// 失败安全：按错名找不到已建成目录就不写盘（见集成用例）
		assert.equal(I.extractNewChangeName("openspec new change --schema x add-x"), "x");
		assert.equal(I.extractNewChangeName("openspec new change ../evil"), "");
		assert.equal(I.extractNewChangeName("openspec new change"), "");
		assert.equal(I.decideNewChangeEvent('openspec new change "add-x"', true), null);
		assert.equal(I.decideNewChangeEvent(undefined, false), null);
		assert.equal(I.decideNewChangeEvent('openspec new change "add-x"', false), "add-x");
	});

	/* ================= 1.2 建档摘抄（telemetry 集成） ================= */
	const CHILD = "11111111-1111-4111-8111-111111111111";
	const PARENT = "22222222-2222-4222-8222-222222222222";
	const rec = (o) => `${JSON.stringify(o)}\n`;
	const userMsg = (text, ts) => rec({ type: "message", timestamp: ts, message: { role: "user", content: [{ type: "text", text }] } });
	const assistantMsg = (ts) => rec({ type: "message", timestamp: ts, message: { role: "assistant", content: [{ type: "text", text: "助手的话" }] } });
	const callMsg = (id, cmd) => rec({ type: "message", timestamp: "2026-12-02T00:00:00Z", message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: { command: cmd } }] } });
	const resultMsg = (id, isError) => rec({ type: "message", timestamp: "2026-12-02T00:00:01Z", message: { role: "toolResult", toolCallId: id, toolName: "bash", content: [{ type: "text", text: "ok" }], isError } });
	const noise = () => rec({ type: "compaction", summary: "## Goal" }) + rec({ type: "custom_message", customType: "constraint-injection", content: "## 🔒" }) + rec({ type: "custom", customType: "pi-web:subagent", data: { parentSessionId: PARENT } });
	const head = (extra) => rec({ type: "session", version: 3, id: CHILD, timestamp: "2026-12-02T00:00:00Z", cwd: TMP, ...extra });
	const sessionFile = (id, text) => write(`repo/sess/2026-12-02T00-00-00_000Z_${id}.jsonl`, text);
	/** 挂一次扩展，返回 handlers 与 ctx 工厂 */
	const mount = () => {
		const handlers = {};
		T.default({ on: (n, f) => (handlers[n] = f) });
		const ctx = (file) => ({ cwd: path.join(TMP, "repo"), hasUI: false, sessionManager: { getSessionId: () => CHILD, getSessionFile: () => file } });
		return { handlers, ctx };
	};
	/** 回放建档：tool_call → 建目录（模拟 CLI 成功）→ tool_result */
	const createChange = (handlers, ctx, name, { isError = false, build = true, command } = {}) => {
		handlers.tool_call({ toolName: "bash", toolCallId: `n-${name}`, input: { command: command ?? `openspec new change "${name}"` } }, ctx);
		if (build) mkdirs(`repo/openspec/changes/${name}`);
		handlers.tool_result({ toolName: "bash", toolCallId: `n-${name}`, isError }, ctx);
		return path.join(TMP, "repo/openspec/changes", name, "intent.md");
	};

	ok("两层窗口：成功归档之后的最近 20 条用户文本；失败归档不切窗；助手 / 工具 / compaction / custom 不收", () => {
		let j = head({});
		j += userMsg("上个 change 的原话", "2026-12-01T10:00:00Z");
		j += callMsg("a", "openspec archive old-one") + resultMsg("a", false);
		j += userMsg("归档被挡之后说的（成功归档之后，应收）", "2026-12-01T11:00:00Z");
		j += callMsg("b", "openspec archive blocked-one") + resultMsg("b", true);
		for (let i = 1; i <= 23; i++) {
			j += noise() + assistantMsg(`2026-12-02T00:${String(i).padStart(2, "0")}:30Z`) + resultMsg(`t${i}`, false);
			j += userMsg(`消息 ${i} ${"y".repeat(i === 23 ? 400 : 1)}`, `2026-12-02T00:${String(i).padStart(2, "0")}:00Z`);
		}
		const file = sessionFile(CHILD, j);
		const { handlers, ctx } = mount();
		const target = createChange(handlers, ctx(file), "window-20");
		const doc = I.parseIntent(read(target));
		assert.equal(doc.quotes.length, 20, `应 20 条，实际 ${doc.quotes.length}`);
		assert.deepEqual(doc.quotes.map((q) => q.id).slice(0, 2), ["U1", "U2"]);
		assert.ok(doc.quotes[0].text.startsWith("消息 4 "), "归档之后 24 条取最近 20 → 从消息 4 起；失败归档之前的消息仍在窗口");
		assert.equal(doc.quotes[19].text.length, 300, "长消息截到 300 字");
		assert.ok(doc.quotes[19].note.includes("原文 406 字") && doc.quotes[19].note.includes("截前 300 字"));
		assert.equal(doc.quotes[19].time, "2026-12-02T00:23:00Z", "原始时间保留");
		assert.equal(doc.quotes[0].time, "2026-12-02T00:04:00Z");
		const text = read(target);
		assert.ok(!text.includes("上个 change 的原话"), "成功归档之前的原话不带进来");
		assert.ok(!text.includes("助手的话") && !text.includes("## Goal") && !text.includes("## 🔒"), "非用户内容不收");
		assert.deepEqual(doc.goals, []);
		assert.equal(doc.source.kind, "none");
		assert.ok(text.includes("本会话机器摘抄"));
	});

	ok("成功归档比二十条窗口更近：归档后只有 3 条就只摘 3 条", () => {
		let j = head({});
		for (let i = 1; i <= 20; i++) j += userMsg(`早的 ${i}`, `2026-12-01T0${i % 10}:00:00Z`);
		j += callMsg("a", "openspec archive prev") + resultMsg("a", false);
		for (let i = 1; i <= 3; i++) j += userMsg(`近的 ${i}`, `2026-12-02T0${i}:00:00Z`);
		const { handlers, ctx } = mount();
		const doc = I.parseIntent(read(createChange(handlers, ctx(sessionFile(CHILD, j)), "window-3")));
		assert.deepEqual(doc.quotes.map((q) => q.text), ["近的 1", "近的 2", "近的 3"]);
	});

	ok("没有成功归档时取最近 20 条", () => {
		let j = head({});
		for (let i = 1; i <= 25; i++) j += userMsg(`m${i}`, `2026-12-02T00:${String(i).padStart(2, "0")}:00Z`);
		const { handlers, ctx } = mount();
		const doc = I.parseIntent(read(createChange(handlers, ctx(sessionFile(CHILD, j)), "window-none")));
		assert.equal(doc.quotes.length, 20);
		assert.equal(doc.quotes[0].text, "m6");
	});

	ok("父会话回退：会话头带 parentSession / parentSessionId 时改读同目录定位到的父会话（4 条，标注父会话）；定位不到才落空", () => {
		let pj = rec({ type: "session", version: 3, id: PARENT, timestamp: "2026-12-01T13:00:00Z", cwd: TMP });
		for (let i = 1; i <= 4; i++) pj += userMsg(`父会话原话 ${i}`, `2026-12-01T13:0${i}:00Z`);
		const parentFile = write(`repo/sess/2026-12-01T13-00-00_000Z_${PARENT}.jsonl`, pj);
		const { handlers, ctx } = mount();
		// 形态一：parentSession = 父会话文件完整路径（pi-web 子线程实测形状）
		const c1 = head({ parentSession: parentFile }) + userMsg("子线程里的派发提示", "2026-12-02T00:00:00Z");
		const d1 = I.parseIntent(read(createChange(handlers, ctx(sessionFile(CHILD, c1)), "parent-path")));
		assert.deepEqual(d1.quotes.map((q) => q.text), ["父会话原话 1", "父会话原话 2", "父会话原话 3", "父会话原话 4"]);
		assert.ok(d1.quotes[0].note.includes("父会话") && d1.quotes[0].time === "2026-12-01T13:01:00Z");
		// 形态二：parentSessionId 直接给 id
		const c2 = head({ parentSessionId: PARENT }) + userMsg("子线程里的派发提示", "2026-12-02T00:00:00Z");
		const d2 = I.parseIntent(read(createChange(handlers, ctx(sessionFile(CHILD, c2)), "parent-id")));
		assert.equal(d2.quotes.length, 4);
		// 定位不到父会话 → 空原话区 + 原因
		const c3 = head({ parentSessionId: "33333333-3333-4333-8333-333333333333" }) + userMsg("子线程里的派发提示", "2026-12-02T00:00:00Z");
		const t3 = read(createChange(handlers, ctx(sessionFile(CHILD, c3)), "parent-missing"));
		const d3 = I.parseIntent(t3);
		assert.equal(d3.quotes.length, 0);
		assert.ok(t3.includes("定位不到父会话"), "空区写明原因");
		assert.ok(!t3.includes("派发提示"), "落空时不退回摘子会话自己的话");
	});

	ok("落空模板：会话文件不可得 / 不可读 / 窗口内没有用户文本 → 空原话区 + 原因，不现场生成替代原话；propose 报 intent-quote-missing", () => {
		const { handlers, ctx } = mount();
		const t1 = read(createChange(handlers, ctx(undefined), "nosess-1"));
		assert.equal(I.parseIntent(t1).quotes.length, 0);
		assert.ok(t1.includes("getSessionFile") && t1.includes("无会话记录"));
		const t2 = read(createChange(handlers, ctx(path.join(TMP, "repo/sess/nope.jsonl")), "nosess-2"));
		assert.ok(t2.includes("不可读"));
		const j = head({}) + assistantMsg("2026-12-02T00:00:00Z") + noise();
		const t3 = read(createChange(handlers, ctx(sessionFile(CHILD, j)), "nosess-3"));
		assert.ok(t3.includes("没有用户文本"));
		const dir = path.dirname(path.join(TMP, "repo/openspec/changes/nosess-3/intent.md"));
		write("repo/openspec/changes/nosess-3/proposal.md", proposalMd());
		const r = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.ok(codes(r).includes("intent-quote-missing"));
	});

	ok("失败或重放不改动手工原话：isError / 未配对 / 目录未建成 / 非法名 → 不写；intent.md 已存在 → 不覆盖", () => {
		const { handlers, ctx } = mount();
		const file = sessionFile(CHILD, head({}) + userMsg("一句原话", "2026-12-02T00:00:00Z"));
		const c = ctx(file);
		assert.ok(!fs.existsSync(createChange(handlers, c, "fail-err", { isError: true })), "isError 不写");
		const changesDir = path.join(TMP, "repo/openspec/changes");
		const before = fs.readdirSync(changesDir);
		handlers.tool_result({ toolName: "bash", toolCallId: "unpaired-1", isError: false }, c);
		assert.deepEqual(fs.readdirSync(changesDir), before, "未配对的 tool_result 不写盘");
		assert.ok(!fs.existsSync(createChange(handlers, c, "fail-nodir", { build: false })), "目录未建成不写");
		assert.ok(!fs.existsSync(createChange(handlers, c, "fail-badname", { command: "openspec new change ../evil" })), "非法名不写");
		mkdirs("repo/openspec/changes/keep-existing");
		const keep = write("repo/openspec/changes/keep-existing/intent.md", "KEEP 手工原话");
		createChange(handlers, c, "keep-existing"); // 成功回执重放：已存在 → 不动
		assert.equal(read(keep), "KEEP 手工原话", "已存在不覆盖");
		// 普通 bash 不暂存，结果回来也不写
		const before2 = fs.readdirSync(changesDir);
		handlers.tool_call({ toolName: "bash", toolCallId: "x", input: { command: "go test ./..." } }, c);
		handlers.tool_result({ toolName: "bash", toolCallId: "x", isError: false }, c);
		assert.deepEqual(fs.readdirSync(changesDir), before2, "普通 bash 不写");
	});

	ok("生成的模板能被解析器吃下：补上 proposal 标记与目标后 propose 通过，稳定块 ≤ 6 行", () => {
		const j = head({}) + userMsg("把原话 pin 一下", "2026-12-02T00:00:00Z") + userMsg("不要加人工确认", "2026-12-02T00:01:00Z");
		const { handlers, ctx } = mount();
		const target = createChange(handlers, ctx(sessionFile(CHILD, j)), "e2e-ok");
		const dir = path.dirname(target);
		assert.equal(I.checkIntent({ changeDir: dir, phase: "propose" }).code, 1, "只填原话还不够");
		write("repo/openspec/changes/e2e-ok/proposal.md", proposalMd());
		let doc = I.parseIntent(read(target));
		const filled = read(target).replace(/\| --- \| --- \| --- \| --- \|\n/, `| --- | --- | --- | --- |\n| G1 | 原话自动落进 change 目录 | 随便打开一个新 change 目录里的意图文件，原话区是你的原句 | U1 |\n| G2 | 不新增人工确认点 | 数一个 change 从建档到归档问了你几次，≤1 | U2 |\n`);
		write("repo/openspec/changes/e2e-ok/intent.md", filled);
		doc = I.parseIntent(filled);
		assert.deepEqual(doc.quotes.map((q) => q.text), ["把原话 pin 一下", "不要加人工确认"]);
		const r = I.checkIntent({ changeDir: dir, phase: "propose" });
		assert.equal(r.code, 0, JSON.stringify(r.results));
		assert.ok(I.renderIntentBlock(doc).split("\n").length <= 6);
	});

	/* ================= 3.1 / 3.2 脚本与配置层（只追加，不改上面 21 组） ================= */
	const CHECK_SCRIPT = path.join(REPO, "scripts/harness/intent-check.sh");
	const scriptRepo = path.join(TMP, "script-repo");
	const putScriptFile = (root, rel, text) => {
		const file = path.join(root, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
		return file;
	};
	const scriptFixture = (name, opts = {}) => {
		const root = opts.root ?? scriptRepo;
		const dir = path.join(root, "openspec/changes", name);
		fs.mkdirSync(dir, { recursive: true });
		const files = {
			"intent.md": intentMd(),
			"proposal.md": proposalMd(),
			".openspec.yaml": "schema: spec-driven\ncreated: 2026-12-02\n",
			...opts.files,
		};
		for (const [rel, text] of Object.entries(files)) {
			if (text !== null) putScriptFile(dir, rel, text);
		}
		const config = Object.hasOwn(opts, "rawConfig") ? opts.rawConfig : JSON.stringify({ intentGate: { cutoverDate: opts.cutoverDate ?? "2026-12-01" } });
		if (config !== null) putScriptFile(root, ".pi/project.json", config);
		return dir;
	};
	const runCheck = (dir, phase, extra = [], cwd = os.tmpdir()) => {
		const r = require("node:child_process").spawnSync("bash", [CHECK_SCRIPT, dir, "--phase", phase, ...extra], { cwd, encoding: "utf8", timeout: 60_000 });
		assert.ifError(r.error);
		return { status: r.status, text: r.stdout + r.stderr };
	};

	ok("3.1 脚本退出 0/1/2：任意 cwd 可用；参数与不可用目录打印修法", () => {
		const dir = scriptFixture("script-pass");
		const good = runCheck(path.relative(os.tmpdir(), dir), "propose");
		assert.equal(good.status, 0, good.text);
		assert.match(good.text, /✓ propose 通过/);
		const bad = runCheck(dir, "propose", [], REPO);
		assert.equal(bad.status, 0, bad.text);
		const missing = runCheck(path.join(scriptRepo, "no-such-change"), "propose");
		assert.equal(missing.status, 2, missing.text);
		assert.match(missing.text, /修法：/);
		for (const args of [[dir], [dir, "--phase", "bogus"], [dir, "--phase"], [dir, "--phase", "propose", "--wat"], []]) {
			const r = require("node:child_process").spawnSync("bash", [CHECK_SCRIPT, ...args], { cwd: os.tmpdir(), encoding: "utf8", timeout: 60_000 });
			assert.ifError(r.error);
			assert.equal(r.status, 2, `${args.join(" ")}：${r.stdout}${r.stderr}`);
			assert.match(r.stdout + r.stderr, /修法：/);
		}
	});

	ok("3.1 每个原因码至少一次；check-error 日期不可解析走 2，不伪装 legacy", () => {
		const cases = [
			["intent-missing", "propose", { "intent.md": null }],
			["intent-marker-missing", "propose", { "proposal.md": proposalMd({ pinned: false }) }],
			["intent-quote-missing", "propose", { "intent.md": intentMd({ quotes: "" }) }],
			["intent-goal-missing", "propose", { "intent.md": intentMd({ goalRows: [] }) }],
			["intent-goal-unanchored", "propose", { "intent.md": intentMd({ goalRows: ["| G1 | a | 打开看 | U7 |"] }) }],
			["intent-verify-not-user-side", "propose", { "intent.md": intentMd({ goalRows: ["| G1 | a | 跑 `make check` | U1 |"] }) }],
			["intent-orphan-task", "apply", { "tasks.md": "## 1. 实现 → G1\n## 2. 漏编号\n## 8. 验证\n" }],
			["intent-chain-unlinked", "chain", { "intent.md": intentMd({ source: "来自 `missing-upstream` 的 `G1`" }) }],
			["intent-unmet", "archive", { "review.md": "## 目标对账\n\n- G1：没到\n" }],
		];
		for (const [code, phase, files] of cases) {
			const r = runCheck(scriptFixture(`script-code-${code}`, { files }), phase);
			assert.equal(r.status, 1, `${code}：${r.text}`);
			assert.ok(r.text.includes(code), `${code} 未输出：${r.text}`);
			assert.ok(r.text.includes("修法："), `${code} 缺修法`);
		}
		const invalidDate = scriptFixture("script-invalid-cutover", { rawConfig: JSON.stringify({ intentGate: { cutoverDate: "2026-02-30" } }) });
		const invalid = runCheck(invalidDate, "propose");
		assert.equal(invalid.status, 2, invalid.text);
		assert.match(invalid.text, /intentGate/);
		assert.ok(!invalid.text.includes("intent-legacy"));
		const unknown = scriptFixture("script-unknown-date", { files: { "intent.md": null, "proposal.md": null, ".openspec.yaml": null } });
		const noDate = runCheck(unknown, "archive");
		assert.equal(noDate.status, 2, noDate.text);
		assert.ok(noDate.text.includes("check-error") && noDate.text.includes("createdDate") && noDate.text.includes("resolveIntentGateDates"), noDate.text);
	});

	ok("3.1 ①归档可复跑；②一次列全多个漏编号节；③chain 可追回归档 <日期>-<change> 目标", () => {
		const dir = scriptFixture("script-repeat", { files: { "review.md": "## 目标对账\n\n- G1：到了\n" } });
		const first = runCheck(dir, "archive");
		const second = runCheck(dir, "archive");
		assert.equal(first.status, 0, first.text);
		assert.deepEqual(second, first);
		const orphans = runCheck(scriptFixture("script-orphans", { files: { "tasks.md": "## 1. 实现 → G1\n## 2. 漏 A\n## 6. 测试\n## 7. 文档 → G1\n## 8. 验证\n" } }), "apply");
		assert.equal(orphans.status, 1, orphans.text);
		for (const title of ["2. 漏 A", "6. 测试", "8. 验证"]) assert.ok(orphans.text.includes(title), orphans.text);
		putScriptFile(scriptRepo, "openspec/changes/archive/2026-11-01-upstream/intent.md", intentMd({ goalRows: [GOAL_OK, GOAL_OK2] }));
		const linked = scriptFixture("script-linked", { files: { "intent.md": intentMd({ source: "来自 `upstream` 的 `G2`" }) } });
		assert.equal(runCheck(linked, "chain").status, 0);
		putScriptFile(linked, "intent.md", intentMd({ source: "来自 `upstream` 的 `G9`" }));
		const dangling = runCheck(linked, "chain");
		assert.equal(dangling.status, 1, dangling.text);
		assert.ok(dangling.text.includes("intent-chain-unlinked"));
	});

	ok("3.1 legacy：建档日等于切换日时 propose/archive 只提醒，apply 不降级，strict 从严", () => {
		const dir = scriptFixture("script-legacy", {
			files: {
				".openspec.yaml": "schema: spec-driven\ncreated: 2026-12-01\n",
				"intent.md": null,
				"proposal.md": proposalMd({ pinned: false }),
				"tasks.md": "## 1. 漏编号\n",
			},
		});
		for (const phase of ["propose", "archive"]) {
			const r = runCheck(dir, phase);
			assert.equal(r.status, 0, r.text);
			assert.ok(r.text.includes("intent-legacy") && r.text.includes(phase === "propose" ? "intent-marker-missing" : "intent-missing"), r.text);
		}
		assert.equal(runCheck(dir, "apply").status, 1);
		const legacyApply = runCheck(dir, "apply");
		assert.ok(legacyApply.text.includes("先补 intent.md") && legacyApply.text.includes("propose/archive 会降级提醒"), legacyApply.text);
		const strict = runCheck(dir, "propose", ["--strict"]);
		assert.equal(strict.status, 1, strict.text);
		assert.ok(strict.text.includes("intent-marker-missing") && !strict.text.includes("intent-legacy"));
	});

	ok("3.2 配置可选且严格校验；createdSource 的 YAML / git / mtime / unknown 四态", () => {
		execSync(`npx -y esbuild ${JSON.stringify(path.resolve(__dirname, "../lib/project-profile.ts"))} --bundle --platform=node --format=cjs --outfile=${JSON.stringify(path.join(TMP, "profile.cjs"))}`, { cwd: __dirname, stdio: ["ignore", "ignore", "ignore"] });
		const P = require(path.join(TMP, "profile.cjs"));
		const yaml = scriptFixture("profile-yaml");
		assert.deepEqual(P.resolveIntentGateDates(yaml), {
			repoRoot: scriptRepo, cutoverDate: "2026-12-01", createdDate: "2026-12-02", createdSource: "openspec-yaml", invalidIntentGate: false,
		});
		const noConfigRoot = path.join(TMP, "profile-no-config");
		const noConfig = scriptFixture("no-config", { root: noConfigRoot, cutoverDate: null, rawConfig: null });
		const optional = P.resolveIntentGateDates(noConfig);
		assert.equal(optional.cutoverDate, null);
		assert.equal(optional.invalidIntentGate, false);
		assert.equal(runCheck(noConfig, "propose").status, 0);

		const gitRoot = path.join(TMP, "profile-git");
		const gitDir = scriptFixture("git-date", { root: gitRoot, files: { ".openspec.yaml": null } });
		const git = (args, env = process.env) => require("node:child_process").execFileSync("git", args, { cwd: gitRoot, stdio: ["ignore", "ignore", "ignore"], env });
		git(["init", "-q"]);
		git(["config", "user.email", "smoke@example.invalid"]);
		git(["config", "user.name", "intent smoke"]);
		git(["add", "."]);
		git(["commit", "-qm", "fixture"], { ...process.env, GIT_AUTHOR_DATE: "2026-11-01T12:00:00Z", GIT_COMMITTER_DATE: "2026-11-01T12:00:00Z" });
		const gitDates = P.resolveIntentGateDates(gitDir);
		assert.equal(gitDates.createdSource, "git-first-commit");
		assert.equal(gitDates.createdDate, "2026-11-01");

		const mtimeRoot = path.join(TMP, "profile-mtime");
		const mtimeDir = scriptFixture("mtime-date", { root: mtimeRoot, files: { ".openspec.yaml": null } });
		for (const rel of ["intent.md", "proposal.md"]) fs.utimesSync(path.join(mtimeDir, rel), new Date("2026-10-01T12:00:00Z"), new Date("2026-10-01T12:00:00Z"));
		const mtimeDates = P.resolveIntentGateDates(mtimeDir);
		assert.equal(mtimeDates.createdSource, "dir-mtime");
		assert.equal(mtimeDates.createdDate, "2026-10-01");
		const empty = scriptFixture("profile-empty", { files: { "intent.md": null, "proposal.md": null, ".openspec.yaml": null } });
		assert.equal(P.resolveIntentGateDates(empty).createdSource, "unknown");
		assert.equal(P.resolveIntentGateDates(empty).createdDate, null, JSON.stringify(P.resolveIntentGateDates(empty)));

		for (const raw of [JSON.stringify({ intentGate: "bad" }), JSON.stringify({ intentGate: { cutoverDate: 20261201 } }), JSON.stringify({ intentGate: { cutoverDate: "2026-2-01" } }), "{bad json"]) {
			putScriptFile(scriptRepo, ".pi/project.json", raw);
			P.resetProjectProfileCache(scriptRepo);
			const r = runCheck(yaml, "propose");
			assert.equal(r.status, 2, `${raw}：${r.text}`);
			assert.ok(!r.text.includes("intent-legacy"));
		}
	});
} finally {
	fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`intent smoke: ${pass} 组断言全绿`);

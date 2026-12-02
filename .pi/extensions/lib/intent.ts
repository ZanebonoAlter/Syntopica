/**
 * intent — 用户意图制品（intent.md）grammar @harness
 *
 * change: add-intent-pin-checkpoints（design D1/D2/D5/D6；specs/change-intent-pin/spec.md）。
 * 四段解析 / proposal 头部标记 / 对账解析 / 四相位检查的**唯一实现**：扩展（harness-telemetry
 * 建档摘抄、constraint-injection 稳定层渲染、spec-gate 归档对账）与 scripts/harness/intent-check.sh
 * 都经由本模块取规则，不在别处复制正则。
 *
 * 纯函数纪律：parse* / render* / extract* 不触网、不抛异常（同一输入 → 同一输出），smoke 直测。
 * IO 边界只有两处：checkIntent（读制品 + 校验调用方传入的判档日期）、readIntentDoc（读 intent.md）。
 * 建档日期由 project-profile 的 resolveIntentGateDates 提供，本模块不再实现日期回退。
 *
 * 标题只在 Markdown 实际标题上识别：代码围栏（列 0 的 ``` / ~~~）内的行既不算标题也不开新条目；
 * 机器摘抄的多行续行一律缩进两格，条目 / 表行 / 标题都只认列 0，所以引语里的 `## x`、`- U9`、
 * `| G9 |` 永远不会被当成制品结构。
 *
 * 诊断 detail 只带编号与缺项，不带用户原话正文（design「Risks」：原话不进提示词、诊断或事实库）。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { extractArchiveChangeName, isArchiveCommand } from "./archive-accounting";
import { sessionFileIdOf } from "./session-rollup";

export type IntentPhase = "propose" | "apply" | "chain" | "archive";
const PHASES: readonly IntentPhase[] = ["propose", "apply", "chain", "archive"];

/** 原因码词汇表（严格这几个；消费方按 (change, reasonCode) 去重记账） */
export type IntentReasonCode =
	| "intent-missing"
	| "intent-marker-missing"
	| "intent-quote-missing"
	| "intent-goal-missing"
	| "intent-goal-unanchored"
	| "intent-verify-not-user-side"
	| "intent-orphan-task"
	| "intent-chain-unlinked"
	| "intent-unmet"
	| "intent-legacy";

/** 退出 2（无法判定）用的诊断码：刻意不在原因码词汇表里，不得当 intent 原因码记账 */
export type CheckErrorCode = "check-error";

export interface Diag {
	phase: IntentPhase;
	code: IntentReasonCode | CheckErrorCode;
	detail: string;
	fix: string;
}

export interface CheckIntentOptions {
	changeDir: string;
	phase: IntentPhase;
	/** `.pi/project.json` 的 intentGate.cutoverDate（YYYY-MM-DD）；未配置则不做 legacy 降级 */
	cutoverDate?: string;
	/** 忽略 legacy 降级（本 change 自身验收用） */
	strict?: boolean;
	/** 显式建档日期（YYYY-MM-DD），由 project-profile 的 resolveIntentGateDates 提供；propose/archive 配 cutoverDate 时必填 */
	createdDate?: string;
}

export interface CheckIntentResult {
	code: 0 | 1 | 2;
	results: Diag[];
}

/* ------------------------------------------------------------------ */
/* 制品结构                                                            */
/* ------------------------------------------------------------------ */

export interface IntentQuote {
	id: string;
	text: string;
	time: string | null;
	note: string | null;
}

export interface IntentGoal {
	id: string;
	goal: string;
	verify: string;
	quotes: string[];
}

export interface IntentNonGoal {
	id: string;
	text: string;
	quotes: string[];
}

export interface IntentSource {
	kind: "none" | "chain" | "unknown";
	raw: string;
	change: string | null;
	goal: string | null;
}

export interface IntentDoc {
	quotes: IntentQuote[];
	goals: IntentGoal[];
	nonGoals: IntentNonGoal[];
	source: IntentSource;
	/** 实际识别到的四段标题（缺的段不在里面） */
	sections: string[];
}

export const INTENT_FILE = "intent.md";
export const MAX_GOALS = 3;
export const MAX_QUOTES = 20;
export const QUOTE_CHARS = 300;

/* ------------------------------------------------------------------ */
/* Markdown 行标注：围栏 / 标题 / 节                                   */
/* ------------------------------------------------------------------ */

interface MdLine {
	text: string;
	fenced: boolean;
}

/** 列 0 的 ``` / ~~~ 才算围栏开关；围栏内（含开合两行）fenced=true */
function markFences(lines: readonly string[]): MdLine[] {
	let open: string | null = null;
	return lines.map((text) => {
		const m = text.match(/^(`{3,}|~{3,})(.*)$/);
		if (open === null) {
			if (m) open = m[1][0];
			return { text, fenced: m !== null };
		}
		if (m && m[1][0] === open && m[2].trim() === "") open = null;
		return { text, fenced: true };
	});
}

function mdLines(text: string): MdLine[] {
	return markFences(text.split(/\r?\n/));
}

function headingOf(text: string): { level: number; title: string } | null {
	const h = text.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
	return h ? { level: h[1].length, title: h[2].trim() } : null;
}

/** 标题等于 name，或 name 后紧跟空白 / 括注（`## 原话（用户开工时说的话）` 也算原话段） */
function titleMatches(title: string, name: string): boolean {
	return title === name || new RegExp(`^${name}(?=\\s|[（(])`).test(title);
}

/** 找 level 级、标题为 name 的节正文：到下一个 level ≤ 本级标题为止；找不到返回 null */
function findSection(mdl: readonly MdLine[], level: number, name: string): MdLine[] | null {
	for (let i = 0; i < mdl.length; i++) {
		if (mdl[i].fenced) continue;
		const h = headingOf(mdl[i].text);
		if (!h || h.level !== level || !titleMatches(h.title, name)) continue;
		const body: MdLine[] = [];
		for (let j = i + 1; j < mdl.length; j++) {
			const l = mdl[j];
			if (!l.fenced) {
				const hh = headingOf(l.text);
				if (hh && hh.level <= level) break;
			}
			body.push(l);
		}
		return body;
	}
	return null;
}

/* ------------------------------------------------------------------ */
/* 四段解析                                                            */
/* ------------------------------------------------------------------ */

/** 条目只认列 0：`- U1 …` / `- N1 …`；续行（缩进）并入当前条目 */
function collectItems(body: readonly MdLine[], idRe: RegExp): { id: string; buf: string[] }[] {
	const out: { id: string; buf: string[] }[] = [];
	let cur: { id: string; buf: string[] } | null = null;
	for (const l of body) {
		if (!l.fenced) {
			const m = l.text.match(idRe);
			if (m) {
				cur = { id: m[1], buf: [m[2]] };
				out.push(cur);
				continue;
			}
		}
		if (cur) cur.buf.push(l.text);
	}
	return out;
}

/** 续行只去掉机器模板加的两格缩进，原句自带的更多缩进保留 */
function joinContinuation(buf: readonly string[]): string {
	return buf
		.map((s, i) => (i > 0 && s.startsWith("  ") ? s.slice(2) : s))
		.join("\n")
		.trimEnd();
}

function finalizeQuote(id: string, buf: readonly string[]): IntentQuote {
	const joined = joinContinuation(buf);
	const start = joined.indexOf("「");
	if (start === -1) {
		return { id, text: joined.trim(), time: null, note: null };
	}
	// 「」可嵌套（原话里引用别处的话），按深度找配对的 」
	let depth = 0;
	let end = -1;
	for (let i = start; i < joined.length; i++) {
		const ch = joined[i];
		if (ch === "「") depth++;
		else if (ch === "」" && --depth === 0) {
			end = i;
			break;
		}
	}
	const text = joined.slice(start + 1, end === -1 ? undefined : end).trim();
	const rest = end === -1 ? "" : joined.slice(end + 1).trim();
	const noteM = rest.match(/^[（(]\s*(.*?)\s*[）)]\s*$/);
	const note = noteM ? noteM[1] : null;
	const timeM = note?.match(/^(\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?)/);
	return { id, text, time: timeM ? timeM[1] : null, note };
}

function refsOf(cell: string): string[] {
	const out: string[] = [];
	for (const m of cell.matchAll(/(?<![A-Za-z0-9])U(\d+)/g)) {
		const id = `U${m[1]}`;
		if (!out.includes(id)) out.push(id);
	}
	return out;
}

function parseQuotes(body: readonly MdLine[]): IntentQuote[] {
	return collectItems(body, /^-\s+(U\d+)\b\s*(.*)$/).map((it) => finalizeQuote(it.id, it.buf));
}

function parseNonGoals(body: readonly MdLine[]): IntentNonGoal[] {
	return collectItems(body, /^-\s+(N\d+)\b\s*(.*)$/).map((it) => {
		const text = joinContinuation(it.buf).trim();
		return { id: it.id, text, quotes: refsOf(text) };
	});
}

function splitTableRow(line: string): string[] {
	let s = line.trim();
	if (s.startsWith("|")) s = s.slice(1);
	if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
	return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

interface GoalTableIssue {
	id: string;
	columns: number;
	headerColumns: number;
}

function parseGoalTable(body: readonly MdLine[]): { goals: IntentGoal[]; issues: GoalTableIssue[] } {
	const rows: string[][] = [];
	for (const l of body) {
		if (l.fenced) continue;
		if (!/^\|/.test(l.text)) {
			if (rows.length > 0) break; // 表格结束
			continue;
		}
		rows.push(splitTableRow(l.text));
	}
	if (rows.length < 2) return { goals: [], issues: [] };
	const header = rows[0].map((c) => c.replace(/\s+/g, ""));
	const col = (re: RegExp, fallback: number): number => {
		const i = header.findIndex((c) => re.test(c));
		return i === -1 ? fallback : i;
	};
	const ci = col(/^(编号|id|g)$/i, 0);
	const cg = col(/目标/, 1);
	const cv = col(/复核/, 2);
	const cq = col(/原话/, 3);
	const out: IntentGoal[] = [];
	const issues: GoalTableIssue[] = [];
	for (const r of rows.slice(2)) {
		const cell = (i: number) => (r[i] ?? "").trim();
		const idM = cell(ci).match(/G(\d+)/);
		const id = idM ? `G${idM[1]}` : `第 ${out.length + issues.length + 3} 行`;
		if (r.length !== header.length) {
			issues.push({ id, columns: r.length, headerColumns: header.length });
			continue;
		}
		if (!idM) continue;
		out.push({
			id,
			goal: cell(cg),
			verify: cell(cv),
			quotes: refsOf(cell(cq)),
		});
	}
	return { goals: out, issues };
}

function parseGoals(body: readonly MdLine[]): IntentGoal[] {
	return parseGoalTable(body).goals;
}

function parseSource(body: readonly MdLine[]): IntentSource {
	const first = body.find((l) => !l.fenced && l.text.trim() !== "")?.text.trim() ?? "";
	const raw = first.replace(/^[-*]\s+/, "");
	if (/^无(?=\s|[（(]|$)/.test(raw)) {
		return { kind: "none", raw, change: null, goal: null };
	}
	const m = raw.match(/来自\s+`?([^\s`，,；;]+)`?\s+的\s+`?(G\d+)`?/);
	if (m) return { kind: "chain", raw, change: m[1], goal: m[2] };
	return { kind: "unknown", raw, change: null, goal: null };
}

/** intent.md 文本 → 结构（纯函数；缺段为空数组，sections 记录实际识别到的段） */
export function parseIntent(text: string | null | undefined): IntentDoc {
	const doc: IntentDoc = { quotes: [], goals: [], nonGoals: [], source: { kind: "unknown", raw: "", change: null, goal: null }, sections: [] };
	if (typeof text !== "string" || text.trim() === "") return doc;
	const mdl = mdLines(text);
	const q = findSection(mdl, 2, "原话");
	const g = findSection(mdl, 2, "目标");
	const n = findSection(mdl, 2, "不做");
	const s = findSection(mdl, 2, "来源");
	if (q) doc.sections.push("原话");
	if (g) doc.sections.push("目标");
	if (n) doc.sections.push("不做");
	if (s) doc.sections.push("来源");
	doc.quotes = q ? parseQuotes(q) : [];
	doc.goals = g ? parseGoals(g) : [];
	doc.nonGoals = n ? parseNonGoals(n) : [];
	doc.source = s ? parseSource(s) : doc.source;
	return doc;
}

/** IO 边界：读 `<changeDir>/intent.md` 并解析；文件不存在 / 不可读 → null */
export function readIntentDoc(changeDir: string): IntentDoc | null {
	const text = readTextOrNull(path.join(changeDir, INTENT_FILE));
	return text === null ? null : parseIntent(text);
}

/* ------------------------------------------------------------------ */
/* proposal 头部标记                                                   */
/* ------------------------------------------------------------------ */

/**
 * `<!-- intent: pinned -->` 只认 proposal.md 头部机器可读注释区（与 ui-impact 同层）：从文件
 * 开头起、由空行分隔的连续 `<!-- … -->` 注释（可多行）；遇到第一个非空非注释行即止，正文里的
 * 同名注释不算。proposal 缺失 / 不可读 → false。
 */
export function parseIntentPinnedMarker(proposalText: string | null | undefined): boolean {
	if (typeof proposalText !== "string") return false;
	const lines = proposalText.split(/\r?\n/);
	let header = "";
	let inComment = false;
	for (const line of lines) {
		if (inComment) {
			header += `${line}\n`;
			if (line.includes("-->")) inComment = false;
			continue;
		}
		if (line.trim() === "") continue;
		if (!line.trimStart().startsWith("<!--")) break;
		header += `${line}\n`;
		if (!line.includes("-->")) inComment = true;
	}
	return /<!--\s*intent\s*:\s*pinned\s*-->/.test(header);
}

/* ------------------------------------------------------------------ */
/* 复核格黑名单（用户侧动作）                                          */
/* ------------------------------------------------------------------ */

const COMMAND_WORDS = [
	"bash", "sh", "zsh", "pnpm", "npm", "npx", "yarn", "node", "go", "git", "curl", "wget",
	"make", "cargo", "docker", "kubectl", "tsc", "openspec", "opsx", "pytest", "vitest", "jest",
] as const;
const FILE_EXT = /\.(?:sh|bash|zsh|ts|tsx|js|cjs|mjs|py|go|rs|json|ya?ml|toml|sql)(?![A-Za-z0-9])/;

/** 复核格是否是用户亲自能做的动作；是 → null，否 → 说明（空 / 含反引号 / 含路径 / 含命令词…）。
 *  只查词面信号，不做语义评分（design D5）。 */
export function userSideVerifyProblem(verify: string): string | null {
	if (verify.trim() === "") return "复核格为空";
	if (verify.includes("`")) return "含反引号";
	if (verify.includes("/")) return "含路径分隔符 /";
	for (const w of COMMAND_WORDS) {
		if (new RegExp(`(?<![A-Za-z0-9_-])${w}(?![A-Za-z0-9_-])`).test(verify)) return `含命令词 ${w}`;
	}
	if (/(^|\s)--?[A-Za-z][\w-]*/.test(verify)) return "含命令行参数";
	if (FILE_EXT.test(verify)) return "含代码或配置文件名";
	return null;
}

/* ------------------------------------------------------------------ */
/* tasks.md 任务节 / 对账                                              */
/* ------------------------------------------------------------------ */

export interface TaskSection {
	title: string;
	hasGoal: boolean;
}

/** 所有 `## <n>. …` 任务节（列 0、围栏外）；hasGoal = 标题带 `→ G<n>` */
export function listTaskSections(tasksText: string | null | undefined): TaskSection[] {
	if (typeof tasksText !== "string") return [];
	const out: TaskSection[] = [];
	for (const l of mdLines(tasksText)) {
		if (l.fenced) continue;
		const h = l.text.match(/^##\s+(\d+)\.\s*(.*?)\s*$/);
		if (!h) continue;
		const title = h[2] === "" ? `${h[1]}.` : `${h[1]}. ${h[2]}`;
		out.push({ title, hasGoal: /→\s*`?G[1-9]\b/.test(h[2]) });
	}
	return out;
}

export interface ReconciliationRow {
	goalId: string;
	status: "met" | "unmet";
	reason: string | null;
}

/**
 * 对账块：review.md 只认 `## 目标对账`，tasks.md 只认「验证」任务节里的 `### 目标对账`；到下一个
 * 同级或更高级标题为止。每条 `- G1：到了` / `- G1：没到`（编号可加粗）；「没到」后紧随（允许空行）的
 * `  - 理由：…`（缩进 ≥2 格）为理由，其它任何非空行都关闭理由窗口。找不到对账块 → null。
 */
export function parseReconciliation(docText: string | null | undefined, document: "review.md" | "tasks.md" = "review.md"): ReconciliationRow[] | null {
	if (typeof docText !== "string") return null;
	const mdl = mdLines(docText);
	let body: MdLine[] | null;
	if (document === "review.md") {
		body = findSection(mdl, 2, "目标对账");
	} else {
		let section: MdLine[] | null = null;
		for (let i = 0; i < mdl.length; i++) {
			if (mdl[i].fenced) continue;
			const h = headingOf(mdl[i].text);
			if (!h || h.level !== 2 || !/^\d+\.\s*验证(?:\s|$)/.test(h.title)) continue;
			section = [];
			for (let j = i + 1; j < mdl.length; j++) {
				if (!mdl[j].fenced) {
					const next = headingOf(mdl[j].text);
					if (next && next.level <= 2) break;
				}
				section.push(mdl[j]);
			}
			break;
		}
		body = section ? findSection(section, 3, "目标对账") : null;
	}
	if (!body) return null;
	const rows: ReconciliationRow[] = [];
	let reasonFor: ReconciliationRow | null = null;
	for (const l of body) {
		if (l.fenced) continue;
		if (reasonFor) {
			if (l.text.trim() === "") continue;
			const r = l.text.match(/^\s{2,}-\s*理由\s*[：:]\s*(\S.*)$/);
			if (r) reasonFor.reason = r[1].trim();
			reasonFor = null;
			continue;
		}
		const m = l.text.match(/^-\s+(?:\*\*(G\d+)\*\*|(G\d+))\s*[：:]\s*(到了|没到)/);
		if (!m) continue;
		const goalId = m[1] ?? m[2];
		if (rows.some((x) => x.goalId === goalId)) continue;
		const row: ReconciliationRow = { goalId, status: m[3] === "到了" ? "met" : "unmet", reason: null };
		rows.push(row);
		if (row.status === "unmet") reasonFor = row;
	}
	return rows;
}

/* ------------------------------------------------------------------ */
/* 稳定层渲染                                                          */
/* ------------------------------------------------------------------ */

function cellOf(s: string): string {
	return s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
}

/** 稳定层意图块正文（不含标题、不含原话正文）：表头 + 分隔 + 每目标一行 + 「不做」一行，最多 6 行 */
export function renderIntentBlock(intent: IntentDoc): string {
	const lines = ["| 编号 | 目标 | 你怎么复核 | 原话 |", "| --- | --- | --- | --- |"];
	const goals = intent.goals.slice(0, MAX_GOALS);
	if (goals.length === 0) lines.push("| — | （目标区为空，待填 intent.md） | — | — |");
	for (const g of goals) {
		lines.push(`| ${g.id} | ${cellOf(g.goal) || "—"} | ${cellOf(g.verify) || "—"} | ${g.quotes.join("、") || "—"} |`);
	}
	const ng = intent.nonGoals.map((n) => `${n.id} ${cellOf(n.text) || "—"}`);
	lines.push(`不做：${ng.length > 0 ? ng.join("；") : "无"}`);
	return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* 会话摘抄（建档成功后）                                              */
/* ------------------------------------------------------------------ */

export interface SessionQuote {
	ts: string;
	text: string;
	originalLength: number;
	truncated: boolean;
}

function userTextOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((c) => {
			const t = c as { type?: unknown; text?: unknown } | null;
			return t?.type === "text" && typeof t.text === "string" ? t.text : "";
		})
		.filter(Boolean)
		.join("\n");
}

/**
 * 从会话 jsonl 文本摘用户原话：只收 type=message 且 role=user 的 text 段（不收 assistant / tool /
 * custom_message / compaction）；窗口 = 本会话**最后一次成功归档**（bash toolCall 命令命中
 * `openspec archive` 且配对 toolResult 非错误；失败归档不算边界）之后，取最近 limit 条，按记录先后。
 * 每条截前 QUOTE_CHARS 字，带记录 timestamp。纯函数。
 */
export function extractUserQuotesFromSession(jsonl: string, limit = MAX_QUOTES): SessionQuote[] {
	const pendingArchive = new Set<string>();
	let boundary = -1;
	const picked: { idx: number; ts: string; text: string }[] = [];
	const lines = jsonl.split("\n");
	for (let idx = 0; idx < lines.length; idx++) {
		const line = lines[idx];
		if (line.trim() === "") continue;
		let d: {
			type?: unknown;
			timestamp?: unknown;
			message?: {
				role?: unknown;
				timestamp?: unknown;
				content?: unknown;
				toolCallId?: unknown;
				isError?: unknown;
			};
		};
		try {
			d = JSON.parse(line);
		} catch {
			continue;
		}
		if (d.type !== "message" || !d.message) continue;
		const m = d.message;
		if (m.role === "assistant" && Array.isArray(m.content)) {
			for (const c of m.content) {
				const tc = c as { type?: unknown; id?: unknown; name?: unknown; arguments?: { command?: unknown } } | null;
				const cmd = tc?.arguments?.command;
				if (tc?.type === "toolCall" && tc.name === "bash" && typeof tc.id === "string" && typeof cmd === "string" && isArchiveCommand(cmd)) {
					pendingArchive.add(tc.id);
				}
			}
		} else if (m.role === "toolResult") {
			if (typeof m.toolCallId === "string" && pendingArchive.delete(m.toolCallId) && m.isError !== true) {
				boundary = idx;
			}
		} else if (m.role === "user") {
			const text = userTextOf(m.content);
			if (text.trim() === "") continue;
			const ts = typeof d.timestamp === "string" ? d.timestamp : typeof m.timestamp === "string" ? m.timestamp : "";
			picked.push({ idx, ts, text });
		}
	}
	return picked
		.filter((p) => p.idx > boundary)
		.slice(-limit)
		.map((p) => {
			const truncated = p.text.length > QUOTE_CHARS;
			return { ts: p.ts, text: truncated ? p.text.slice(0, QUOTE_CHARS) : p.text, originalLength: p.text.length, truncated };
		});
}

/** 会话头（首行）里的父会话 id：`parentSession`（父会话文件完整路径，与 session-rollup 同源）或
 *  `parentSessionId`（pi-web 子线程记录）；主会话 / 解析失败 → null。纯函数。 */
export function parentSessionIdOfHead(jsonl: string): string | null {
	const nl = jsonl.indexOf("\n");
	const head = nl === -1 ? jsonl : jsonl.slice(0, nl);
	try {
		const d = JSON.parse(head) as { parentSession?: unknown; parentSessionId?: unknown };
		if (typeof d.parentSessionId === "string" && d.parentSessionId) return d.parentSessionId;
		if (typeof d.parentSession === "string" && d.parentSession) return sessionFileIdOf(d.parentSession);
	} catch {
		/* 首行坏 JSON：当主会话 */
	}
	return null;
}

/* ------------------------------------------------------------------ */
/* 建档命令配对                                                        */
/* ------------------------------------------------------------------ */

/** 判定 bash 命令是否 `openspec new change <name>`（含 `opsx new change`，命令链中亦命中） */
export function isNewChangeCommand(command: string): boolean {
	return /(?:openspec|opsx)\s+new\s+change\b/.test(command);
}

/** 提取 change 名：`new change` 后同一行首个非 flag 词，去掉成对引号；非法字符集 → 空串 */
export function extractNewChangeName(command: string): string {
	const m = command.match(/(?:openspec|opsx)\s+new\s+change\s+([^\n]+)/);
	if (!m) return "";
	const tok = m[1].trim().split(/\s+/).find((t) => !t.startsWith("-")) ?? "";
	const name = tok.length >= 2 && ((tok.startsWith('"') && tok.endsWith('"')) || (tok.startsWith("'") && tok.endsWith("'"))) ? tok.slice(1, -1) : tok;
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : "";
}

/** tool_result 配对判定：建档命令 + 非错误 + 合法名 → change 名；否则 null */
export function decideNewChangeEvent(command: string | undefined, isError: boolean): string | null {
	if (!command || isError) return null;
	if (!isNewChangeCommand(command)) return null;
	return extractNewChangeName(command) || null;
}

/** 同一归档口径（供外部复用，避免再写一遍正则） */
export { isArchiveCommand, extractArchiveChangeName };

/* ------------------------------------------------------------------ */
/* 模板                                                                */
/* ------------------------------------------------------------------ */

export interface IntentTemplateInput {
	changeName: string;
	quotes: SessionQuote[];
	/** session=本会话；parent=父会话；null=没有可读记录 */
	origin: "session" | "parent" | null;
	/** 没有可摘抄原话时的原因（写进空原话区，检查点①据此给手贴指引） */
	reason: string | null;
	generatedAt: string;
}

function renderQuoteLine(n: number, q: SessionQuote, origin: IntentTemplateInput["origin"]): string {
	const notes = [q.ts];
	if (q.truncated) notes.push(`原文 ${q.originalLength} 字，截前 ${QUOTE_CHARS} 字`);
	if (origin === "parent") notes.push("父会话");
	const body = q.text
		.split("\n")
		.map((s, i) => (i === 0 ? s : `  ${s}`))
		.join("\n");
	return `- U${n} 「${body}」（${notes.filter(Boolean).join("，")}）`;
}

/** 建档模板（必须能被 parseIntent 吃下）：原话区已填，目标 / 不做 / 来源留空待填 */
export function renderIntentTemplate(input: IntentTemplateInput): string {
	const originLabel = input.origin === "parent" ? "父会话" : input.origin === "session" ? "本会话" : "无会话记录";
	const quoteLines =
		input.quotes.length > 0
			? input.quotes.map((q, i) => renderQuoteLine(i + 1, q, input.origin)).join("\n")
			: `（暂无可摘抄的用户原话：${input.reason ?? "原因未知"}。请把用户开工时的原句按 \`- U1 「原句」（时间）\` 手贴到此处——只贴可核对的原句，不要用概括或推测代替。）`;
	return [
		"<!-- intent: pinned -->",
		`<!-- pinned ${input.generatedAt}（${originLabel}机器摘抄，harness-telemetry 在 \`openspec new change\` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->`,
		"",
		`# ${input.changeName} · 用户意图`,
		"",
		"## 原话",
		"",
		quoteLines,
		"",
		"## 目标",
		"",
		"<!-- 示例行：| G1 | 一句话目标 | 你亲自能做的复核动作（不写命令、路径、反引号） | U1 | 最多三条，每条引用至少一个已存在的 U<n> -->",
		"| 编号 | 目标 | 你怎么复核 | 原话 |",
		"| --- | --- | --- | --- |",
		"",
		"## 不做",
		"",
		"<!-- 明确排除的事项，写成 - N1 …（U<n>）；没有就留空 -->",
		"",
		"## 来源",
		"",
		"无",
		"",
	].join("\n");
}

/* ------------------------------------------------------------------ */
/* 四相位检查                                                          */
/* ------------------------------------------------------------------ */

const HAND_FILL_FIX =
	"手工把用户开工时的原句按 `- U1 「原句」（时间）` 贴进 intent.md 的 `## 原话`（只贴可核对的原句，不要用概括或推测代替）";

function normalizeDate(s: string | undefined): string | null {
	const m = typeof s === "string" ? s.trim().match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
	if (!m) return null;
	const iso = `${m[1]}-${m[2]}-${m[3]}`;
	const t = Date.parse(iso);
	return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso ? null : iso;
}

function readTextOrNull(file: string): string | null {
	try {
		return fs.readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

function isDir(p: string): boolean {
	try {
		return fs.statSync(p).isDirectory();
	} catch {
		return false;
	}
}

/** 判档需要的 `openspec/changes` 根：从 changeDir 向上找 openspec/changes；找不到时把 changeDir 的父目录当根 */
function changesRootOf(changeDir: string): { active: string; archive: string } {
	let cur = path.resolve(changeDir);
	for (let i = 0; i < 6; i++) {
		if (path.basename(cur) === "changes" && path.basename(path.dirname(cur)) === "openspec") {
			return { active: cur, archive: path.join(cur, "archive") };
		}
		const parent = path.dirname(cur);
		if (parent === cur) break;
		cur = parent;
	}
	const active = path.dirname(path.resolve(changeDir));
	return { active, archive: path.join(active, "archive") };
}

interface UpstreamResolution {
	dir: string | null;
	problem: string | null;
}

function resolveUpstream(changeDir: string, change: string): UpstreamResolution {
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(change) || change === "." || change === "..") {
		return { dir: null, problem: `来源 change 名「${change}」非法（只允许 [A-Za-z0-9._-]，防路径逃逸）` };
	}
	const { active, archive } = changesRootOf(changeDir);
	const activeDir = path.join(active, change);
	if (isDir(activeDir)) return { dir: activeDir, problem: null };
	const dated = new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${change.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
	let hits: string[] = [];
	try {
		hits = fs
			.readdirSync(archive)
			.filter((n) => (n === change || dated.test(n)) && isDir(path.join(archive, n)))
			.sort();
	} catch {
		hits = [];
	}
	if (hits.length === 1) return { dir: path.join(archive, hits[0]), problem: null };
	if (hits.length > 1) return { dir: null, problem: `归档目录里有多个「${hits.join("、")}」，无法唯一定位上游` };
	return { dir: null, problem: `上游 change「${change}」不在 openspec/changes/ 或其 archive/ 下` };
}

function checkPropose(changeDir: string, phase: IntentPhase): Diag[] {
	const out: Diag[] = [];
	const diag = (code: IntentReasonCode, detail: string, fix: string): void => {
		out.push({ phase, code, detail, fix });
	};
	const intentText = readTextOrNull(path.join(changeDir, INTENT_FILE));
	const doc = intentText === null ? null : parseIntent(intentText);
	if (!doc) {
		diag("intent-missing", `change 目录缺 ${INTENT_FILE}`, "在 change 根新建 intent.md，四段：原话 / 目标 / 不做 / 来源");
	}
	const proposal = readTextOrNull(path.join(changeDir, "proposal.md"));
	if (!proposal) {
		diag("intent-marker-missing", "proposal.md 缺失或不可读，读不到头部标记", "补 proposal.md 并在头部注释区写 `<!-- intent: pinned -->`");
	} else if (!parseIntentPinnedMarker(proposal)) {
		diag(
			"intent-marker-missing",
			"proposal.md 头部注释区没有 `<!-- intent: pinned -->`（正文里的同名注释不算）",
			"在 proposal.md 开头与 ui-impact 同层的注释块里加 `<!-- intent: pinned -->`",
		);
	}
	if (doc) {
		const real = doc.quotes.filter((q) => q.text.trim() !== "");
		if (real.length === 0) {
			diag("intent-quote-missing", "intent.md 的 `## 原话` 没有带引文的 U<n> 条目", HAND_FILL_FIX);
		}
		const goalSection = findSection(mdLines(intentText), 2, "目标");
		const table = goalSection ? parseGoalTable(goalSection) : { goals: doc.goals, issues: [] };
		for (const issue of table.issues) {
			diag(
				"intent-goal-missing",
				`${issue.id} 这一行有 ${issue.columns} 列，表头是 ${issue.headerColumns} 列`,
				"目标单元格里的 `|` 须写成 `\\|`，并核对每行与表头列数一致",
			);
		}
		const ids = table.goals.map((g) => g.id);
		const dup = ids.find((id, i) => ids.indexOf(id) !== i);
		const badId = table.goals.find((g) => !/^G[1-9]$/.test(g.id));
		const emptyGoal = table.goals.find((g) => g.goal.trim() === "");
		if (table.goals.length === 0 && table.issues.length === 0) {
			diag("intent-goal-missing", "intent.md 的 `## 目标` 没有目标行", "在目标表填 1–3 条 `| G<n> | 目标 | 你怎么复核 | 原话 |`");
		} else if (table.goals.length > MAX_GOALS) {
			diag("intent-goal-missing", `目标有 ${table.goals.length} 条，超过上限 ${MAX_GOALS}`, "合并或删到 3 条以内");
		} else if (dup) {
			diag("intent-goal-missing", `目标编号重复：${dup}`, "每条目标编号唯一（G1–G9）");
		} else if (badId) {
			diag("intent-goal-missing", `目标编号 ${badId.id} 不在 G1–G9`, "改成 G1–G9 之内的编号");
		} else if (emptyGoal) {
			diag("intent-goal-missing", `${emptyGoal.id} 的目标格为空`, "用一句话写清这条要达到的结果");
		}
		const known = new Set(doc.quotes.map((q) => q.id));
		for (const g of table.goals) {
			if (g.goal.trim() === "") continue;
			const missing = g.quotes.filter((u) => !known.has(u));
			if (g.quotes.length === 0) {
				diag("intent-goal-unanchored", `${g.id} 没有引用任何 U<n>`, `在「原话」列填支撑这条目标的 U 编号（至少一个已存在）`);
			} else if (missing.length > 0) {
				diag("intent-goal-unanchored", `${g.id} 引用了不存在的 ${missing.join("、")}`, "改成 `## 原话` 里已有的 U 编号，或先补上那条原话");
			}
			const problem = userSideVerifyProblem(g.verify);
			if (problem) {
				diag(
					"intent-verify-not-user-side",
					`${g.id} 的复核格${problem}，不是用户侧动作`,
					"改成用户亲自能做的动作（打开什么、看哪里、数什么），不写命令、路径、反引号",
				);
			}
		}
	}
	return out;
}

function checkApply(changeDir: string, phase: IntentPhase): Diag[] {
	const tasks = readTextOrNull(path.join(changeDir, "tasks.md"));
	if (tasks === null) {
		return [{ phase, code: "intent-orphan-task", detail: "change 目录缺 tasks.md，无法核对任务节目标编号", fix: "补 tasks.md，每个 `## <n>. …` 任务节标题以 `→ G<n>` 结尾" }];
	}
	const sections = listTaskSections(tasks);
	if (sections.length === 0) {
		return [{ phase, code: "intent-orphan-task", detail: "tasks.md 没有任何 `## <n>. …` 任务节", fix: "任务节用 `## <n>. 标题 → G<n>` 两级标题，尾三节（测试 / 文档 / 验证）也要挂编号" }];
	}
	const orphans = sections.filter((s) => !s.hasGoal);
	if (orphans.length === 0) return [];
	return [
		{
			phase,
			code: "intent-orphan-task",
			detail: `tasks.md 有 ${orphans.length} 个任务节缺 → G<n>：${orphans.map((s) => s.title).join("；")}`,
			fix: readTextOrNull(path.join(changeDir, INTENT_FILE)) === null
				? "先补 intent.md：按 propose 的手贴指引写目标与原话，来源写「无」或在途来源；再在每个任务节标题末尾加 `→ G<n>`（尾三节「测试 / 文档 / 验证」也要）。本 change 建档日 ≤ 切换日属 legacy，propose/archive 会降级提醒，apply 按要求判"
				: "在每个任务节标题末尾加 `→ G<n>`（n 取 intent.md 目标编号；尾三节「测试 / 文档 / 验证」也要）",
		},
	];
}

function checkChain(changeDir: string, phase: IntentPhase): Diag[] {
	const diag = (detail: string, fix: string): Diag[] => [{ phase, code: "intent-chain-unlinked", detail, fix }];
	const doc = readIntentDoc(changeDir);
	if (!doc) {
		return [{ phase, code: "intent-missing", detail: `change 目录缺 ${INTENT_FILE}`, fix: "在 change 根新建 intent.md，接续关系写在 `## 来源`" }];
	}
	const src = doc.source;
	if (src.kind === "none") return [];
	if (src.kind === "unknown") {
		return diag(`\`## 来源\` 既不是「无」也不是「来自 \`<change>\` 的 \`G<n>\`」（现为：${src.raw.slice(0, 80) || "空"}）`, "根因调查写「无」；接续别的 change 写「来自 `<change>` 的 `G<n>`」");
	}
	const up = resolveUpstream(changeDir, src.change ?? "");
	if (!up.dir) return diag(up.problem ?? "上游无法定位", "改成 openspec/changes/ 或 archive/ 下确实存在的 change 名");
	const upstream = readIntentDoc(up.dir);
	if (!upstream) return diag(`上游「${src.change}」没有可读的 ${INTENT_FILE}`, "给上游补 intent.md，或改指向有目标记录的 change");
	if (!upstream.goals.some((g) => g.id === src.goal)) {
		return diag(`上游「${src.change}」的 intent.md 没有目标 ${src.goal}（有：${upstream.goals.map((g) => g.id).join("、") || "无"}）`, "改成上游 intent.md 里确实存在的 G 编号");
	}
	return [];
}

function checkArchive(changeDir: string, phase: IntentPhase): Diag[] {
	const doc = readIntentDoc(changeDir);
	if (!doc) {
		return [{ phase, code: "intent-missing", detail: `change 目录缺 ${INTENT_FILE}，无法对账`, fix: "在 change 根新建 intent.md，目标表写清每条 G<n>" }];
	}
	const goalIds = doc.goals.map((g) => g.id);
	const diag = (detail: string, fix: string): Diag[] => [{ phase, code: "intent-unmet", detail, fix }];
	if (goalIds.length === 0) return diag("intent.md 没有目标，无法对账", "目标表填 1–3 条 `| G<n> | 目标 | 你怎么复核 | 原话 |`");
	const candidates: { from: string; rows: ReconciliationRow[] }[] = [];
	const review = parseReconciliation(readTextOrNull(path.join(changeDir, "review.md")));
	const tasks = parseReconciliation(readTextOrNull(path.join(changeDir, "tasks.md")), "tasks.md");
	if (review) candidates.push({ from: "review.md 的 `## 目标对账`", rows: review });
	if (tasks) candidates.push({ from: "tasks.md 的 `### 目标对账`", rows: tasks });
	if (candidates.length === 0) {
		return diag("review.md 与 tasks.md 都没有「目标对账」块", "在 review.md 写 `## 目标对账`（或 tasks.md 验证节写 `### 目标对账`），每条 `- G<n>：到了` 或 `- G<n>：没到`，没到紧随一行 `  - 理由：…`");
	}
	const coversAll = (c: { rows: ReconciliationRow[] }): boolean => goalIds.every((id) => c.rows.some((r) => r.goalId === id));
	// 「完整」含理由行：覆盖全但「没到」缺理由的候选不算合格，让另一处合格对账顶上（不拼两份）
	const wellFormed = (c: { rows: ReconciliationRow[] }): boolean =>
		c.rows.every((r) => r.status !== "unmet" || (r.reason ?? "").trim() !== "");
	const complete = candidates.find((c) => coversAll(c) && wellFormed(c));
	if (!complete) {
		const covered = candidates.filter(coversAll);
		if (covered.length === 0) {
			const gaps = candidates
				.map((c) => `${c.from} 缺 ${goalIds.filter((id) => !c.rows.some((r) => r.goalId === id)).join("、")}`)
				.join("；");
			return diag(`没有一份完整对账（不拼两份）：${gaps}`, "任选一处把每条目标都写到「到了 / 没到」");
		}
		const missing = covered[0].rows.filter((r) => r.status === "unmet" && (r.reason ?? "").trim() === "");
		return diag(
			`${covered[0].from} 里 ${missing.map((r) => r.goalId).join("、")} 记为没到但没有理由行`,
			"在每个「没到」下一行缩进两格写 `  - 理由：…`（非空）；如实写没到不阻断归档",
		);
	}
	return [];
}

/**
 * 四相位检查（D5）：
 *   propose  intent.md / proposal 头部标记 / 真实 U / 1–3 目标 / 每目标 U 引用与复核黑名单
 *   apply    tasks.md 所有 `## <n>. ` 任务节标题带 `→ G<n>`（含尾三节）
 *   chain    来源写「来自」时按 change 名在活跃或归档目录解析上游并查 G<n>
 *   archive  任选一份完整「目标对账」，逐 G 查状态与紧随理由行
 * 退出码：0 通过（含 legacy 提醒）；1 拦截；2 无法判定（参数错 / 目录不可用 / 判档日期解析不出来，
 * 不伪装成 legacy 或通过）。legacy：有违规且建档日 ≤ cutoverDate 且 phase ∈ {propose, archive}
 * 且未加 strict → 0 + intent-legacy 提醒。
 */
export function checkIntent(opts: CheckIntentOptions): CheckIntentResult {
	const phase = opts.phase;
	const error = (detail: string, fix: string): CheckIntentResult => ({ code: 2, results: [{ phase, code: "check-error", detail, fix }] });
	if (!PHASES.includes(phase)) {
		return error(`未知 phase「${String(phase)}」（只认 propose | apply | chain | archive）`, "把 --phase 改成四者之一");
	}
	if (typeof opts.changeDir !== "string" || opts.changeDir.trim() === "") {
		return error("changeDir 为空", "传入已建成的 openspec/changes/<name> 目录");
	}
	const changeDir = path.resolve(opts.changeDir);
	if (!isDir(changeDir)) {
		return error(`changeDir 不可用：${changeDir}`, "指向已建成的 openspec/changes/<name> 目录");
	}
	const needsDate = (phase === "propose" || phase === "archive") && opts.cutoverDate !== undefined;
	const cutover = needsDate ? normalizeDate(opts.cutoverDate) : null;
	if (needsDate && !cutover) {
		return error(`切换日期无法解析：${opts.cutoverDate}`, "把 .pi/project.json 的 intentGate.cutoverDate 写成 YYYY-MM-DD");
	}
	let created: string | null = null;
	if (needsDate) {
		if (opts.createdDate === undefined) {
			return error(
				"propose/archive 配了 cutoverDate 但缺少 createdDate，无法判档",
				"由 project-profile 的 resolveIntentGateDates 提供建档日期并传入 createdDate",
			);
		}
		created = normalizeDate(opts.createdDate);
		if (!created) {
			return error(`建档日期无法解析：${opts.createdDate}`, "由 project-profile 的 resolveIntentGateDates 提供有效建档日期（YYYY-MM-DD）");
		}
	}
	let violations: Diag[];
	switch (phase) {
		case "propose":
			violations = checkPropose(changeDir, phase);
			break;
		case "apply":
			violations = checkApply(changeDir, phase);
			break;
		case "chain":
			violations = checkChain(changeDir, phase);
			break;
		default:
			violations = checkArchive(changeDir, phase);
	}
	if (violations.length === 0) return { code: 0, results: [] };
	if (created && cutover && created <= cutover && !opts.strict) {
		const codes = [...new Set(violations.map((v) => v.code))].join("、");
		return {
			code: 0,
			results: [
				{
					phase,
					code: "intent-legacy",
					detail: `建档日期 ${created} 不晚于切换日 ${cutover}，${phase} 缺项降为提醒（不拦）：${codes}`,
					fix: `补齐后提醒消失：${violations.map((v) => v.fix).join("；")}`,
				},
			],
		};
	}
	return { code: 1, results: violations };
}

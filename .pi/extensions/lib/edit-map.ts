/**
 * edit-map — change 文件归属地图（共享模块）@Syntopica
 *
 * change: coordinate-concurrent-changes（design D2，实现修正见 change explore-findings §3）。
 *
 * 职责：把「会话本回合新增/变化路径」聚合到「会话绑定 change 名下的累计编辑集合」，
 * 以 edit.map 事件（全量快照）落事实库——归档门禁/spec-gate/doc-impact verify/
 * concurrency-status.sh 按此判定「树上脏文件归属哪个 change」。
 *
 * 语义要点：
 *   - boundChange 取同 session 最近一条 stage.set（阶段绑定语义；**双读**：先 stage.set，
 *     无该类行时回退 legacy mode.set——stage-driven-constraint-injection D7 过渡期），
 *     非目录 mtime 启发式（detectActiveChange 语义太弱，不适合归属判定）；
 *     无 stage.set / boundChange=null → 未绑定会话，零事件不计入任何 change
 *   - 跨 session 并集：落库侧合并（非查询侧）——首次绑定（或档位切换）时从库读该
 *     change 名下最新一条 edit.map 的 paths 作 base，之后每回合 base ∪= trigger，
 *     集合有变化才落全量快照（未变化不落库：slim-harness-ledger D2）；
 *     「取最新一条即完整集合」因此成立
 *   - 模块状态（base/bound）在 session_start/session_shutdown 由 quality-gate 调
 *     resetEditMapState() 重置（pi-subagents 共享模块实例，startup 不清——同
 *     quality-gate ownerSessionId 防御，由调用方保证时机）
 *   - 严格旁路：一切异常吞掉返回 false，绝不影响 quality-gate 门禁本身
 *   - 构建 / 部署产物的忽略判定以仓库 .gitignore 为主、`.pi/project.json` ignorePaths 为辅
 *     （externalize-project-profile D5，见下方 artifact 节）；git 不可用时本会话退化为仅 ignorePaths
 */
import {
	logEvent,
	queryBySession,
	queryByChange,
	type HarnessEventRow,
} from "./harness-log";
import { dirname, join, posix, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
	getProjectProfile,
	resolveRepoRoot,
	warnProjectProfileOnce,
} from "./project-profile";

/* ---------- node:sqlite 只读引入（latestEditMapByChange 专用） ----------
 *  harness-log 是唯一写入方且不导出连接/全表查询；本函数只读且不改 schema，
 *  为不扩 harness-log 导出面（编辑辖区限制），在此用同款警告抑制模式开只读连接。
 *  只读连接不做任何写 PRAGMA/DDL，无 schema 污染风险；表不存在/库损坏等异常
 *  由外层 try 吞掉返回空 Map（信号缺席 → 归因退化基线单信号，不扩大外部面）。
 *  构造器模块级缓存：latestEditMapByChange 每个 turn_end 都会调，若每次都重挂
 *  warning 转发 listener 会逐回合叠链（N 回合 N 层闭包），缓存后只建一次。 */
interface ReadonlyStatementLike {
	all(...params: unknown[]): unknown[];
}
interface ReadonlyDbLike {
	prepare(sql: string): ReadonlyStatementLike;
	close(): void;
}

let cachedSqliteCtor: (new (
	path: string,
	opts: { readOnly: boolean },
) => ReadonlyDbLike) | null = null;

function loadSqliteReadonly(): new (
	path: string,
	opts: { readOnly: boolean },
) => ReadonlyDbLike {
	if (cachedSqliteCtor) return cachedSqliteCtor;
	const prior = process.listeners("warning");
	process.removeAllListeners("warning");
	const require = createRequire(`${process.cwd()}/[edit-map]`);
	const sqlite = require("node:sqlite") as {
		DatabaseSync: new (path: string, opts: { readOnly: boolean }) => ReadonlyDbLike;
	};
	process.on("warning", (warning: Error) => {
		if (warning.name === "ExperimentalWarning" && /sqlite/i.test(warning.message)) {
			return;
		}
		for (const l of prior) {
			if (typeof l === "function") l(warning);
		}
	});
	cachedSqliteCtor = sqlite.DatabaseSync;
	return cachedSqliteCtor;
}

/**
 * 从一条 stage.set（payload {stage, stageFamily, boundChange, source}）行解析 boundChange；
 * 行缺失/payload 损坏/无绑定 → null（跳过不落）。
 * ⚠ payload 形状与 legacy mode.set 一致（都含 boundChange）——本消费点**只用 boundChange 名**，
 * 故两种 kind 通用（D7：读方过渡期双读）。
 */
export function parseStageSetPayload(
	row: Pick<HarnessEventRow, "payload"> | null | undefined,
): string | null {
	if (!row || typeof row.payload !== "string") return null;
	try {
		const p = JSON.parse(row.payload) as { boundChange?: unknown };
		return typeof p.boundChange === "string" && p.boundChange.length > 0
			? p.boundChange
			: null;
	} catch {
		return null;
	}
}

/**
 * 本会话绑定的 change 名（**双读**：先查 stage.set；该类行存在则以其最新一条为准
 * ——含「最新一行无绑定 → 未绑定」的语义，MUST NOT 回退到更早的 legacy 行；
 * 完全无 stage.set 行时回退 legacy mode.set）。
 * 无记录 / boundChange=null → null（未绑定会话，零事件不计入任何 change）。
 */
export function latestBoundChange(cwd: string, sessionId: string): string | null {
	const stageRows = queryBySession(cwd, sessionId, ["stage.set"]);
	if (stageRows.length) {
		return parseStageSetPayload(stageRows[stageRows.length - 1]);
	}
	const legacyRows = queryBySession(cwd, sessionId, ["mode.set"]);
	if (legacyRows.length) {
		return parseStageSetPayload(legacyRows[legacyRows.length - 1]);
	}
	return null;
}

/** 并集 + 字典序排序去重（快照确定性：同集合任何时序产出相同 payload） */
export function mergePaths(
	base: Iterable<string>,
	add: Iterable<string>,
): string[] {
	const s = new Set<string>();
	for (const p of base) if (typeof p === "string" && p) s.add(p);
	for (const p of add) if (typeof p === "string" && p) s.add(p);
	return [...s].sort();
}

/** openspec CLI 自管元数据（纯规则，不依赖仓库）：归档移动产物 + active change 的 .openspec.yaml */
function isToolMetadataPath(p: string): boolean {
	if (p.startsWith("openspec/changes/archive/")) return true;
	// active change 目录下的 .openspec.yaml（openspec 自管元数据，含 configure-* 误命中源）
	if (/^openspec\/changes\/[^/]+\/\.openspec\.yaml$/.test(p)) return true;
	return false;
}

/**
 * 工具自管路径判定（fix-doc-impact-misattribution D1 采集侧）：
 * openspec CLI 的归档移动产物与元数据不属于任何 change 的真实工作范围，
 * 混入归属集合会污染 doc-impact 对账与并发态势对照。共享文档（AGENTS.md 等）
 * 不在此层剔除——并发冲突感知需要（design D1 双层分工，消费侧由 verify 黑名单过滤）。
 * 构建产物部分见 isArtifactPath；repoRoot 省略时从 process.cwd() 惰性解析（兼容单参旧签名）。
 */
export function isToolManagedPath(p: string, repoRoot?: string): boolean {
	if (isToolMetadataPath(p)) return true;
	return isArtifactPath(p, repoRoot);
}

/* ---------- 构建 / 部署产物忽略（externalize-project-profile D5：gitignore 为主、ignorePaths 为辅） ----------
 *  外置前是 5 条写死前缀（backend-go/frontend/ 等），除备份目录与被符号链接挡住的 front/dist 外
 *  全部命中本仓库 .gitignore 规则。现改为按仓库 .gitignore 判定（`git check-ignore --stdin -z`，
 *  **index-aware**：已跟踪文件不受忽略规则影响，仅未跟踪路径按模式判定——与 git 原生语义一致，
 *  被宽规则覆盖但已入库的 .agents/skills/**、tests/** 等照常计入归属），`.pi/project.json` 的
 *  `ignorePaths` 作补充前缀（对已跟踪与未跟踪一视同仁）。
 *  只缓存 Git 判定；根规则、索引或该路径祖先目录的 .gitignore 变化后重判。
 *  整体故障按会话粘住退化，当前批和后续批都只读最新 ignorePaths。
 *  侧根为 null（externalize-harness-hooks D7）不改变忽略判定：这里只依赖 Git 与 ignorePaths，不派生任何侧根前缀。 */

interface ArtifactState {
	stamp: string;
	gitCache: Map<string, { rules: string; ignored: boolean }>;
	globalDegrade: Set<string | undefined>;
}

const artifactStates = new Map<string, ArtifactState>();

function fileStamp(file: string): string {
	try {
		const st = statSync(file);
		return `${st.ino}:${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
	} catch {
		return "-";
	}
}

function gitRuleStamp(repoRoot: string): string {
	let gitDir = join(repoRoot, ".git");
	try {
		if (statSync(gitDir).isFile()) {
			const target = /^gitdir: (.+)$/.exec(readFileSync(gitDir, "utf8").trim())?.[1];
			if (target) gitDir = resolve(repoRoot, target);
		}
	} catch {
		/* 让 git 本身报告无法读取的仓库或索引。 */
	}
	return JSON.stringify([gitDir, existsSync(join(repoRoot, ".git")), fileStamp(join(gitDir, "index")),
		fileStamp(join(repoRoot, ".gitignore")), process.env.PATH]);
}

function artifactState(repoRoot: string): ArtifactState {
	const stamp = gitRuleStamp(repoRoot);
	let st = artifactStates.get(repoRoot);
	if (!st) {
		st = { stamp, gitCache: new Map(), globalDegrade: new Set() };
		artifactStates.set(repoRoot, st);
	} else if (st.stamp !== stamp) {
		st.stamp = stamp;
		st.gitCache.clear();
	}
	return st;
}

interface GitIgnoreRun {
	ignored: Set<string>;
	/** null = 被信号终止 / 超时 */
	status: number | null;
	/** spawn 失败（ENOENT 等）或异常 */
	failed: boolean;
	stderr: string;
}

function runGitCheckIgnore(
	repoRoot: string,
	paths: readonly string[],
): GitIgnoreRun {
	try {
		const r = spawnSync(
			"git",
			["-C", repoRoot, "check-ignore", "--stdin", "-z"],
			{
				input: `${paths.join("\0")}\0`,
				env: { ...process.env, LC_ALL: "C" }, // 逐路径拒判靠 Git 的诊断文本区分
				encoding: "utf8",
				timeout: 20_000,
				maxBuffer: 16 * 1024 * 1024,
			},
		);
		if (r.error) return { ignored: new Set(), status: null, failed: true, stderr: "" };
		const ignored = new Set<string>();
		for (const p of (r.stdout ?? "").split("\0")) if (p) ignored.add(p);
		return { ignored, status: r.status, failed: false, stderr: r.stderr ?? "" };
	} catch {
		return { ignored: new Set(), status: null, failed: true, stderr: "" };
	}
}

/** "unavailable" = git 不可用 / 非仓库 / 其他整体失败（调用方退化） */
function gitCheckIgnore(
	repoRoot: string,
	paths: readonly string[],
): Set<string> | "unavailable" {
	const batch = runGitCheckIgnore(repoRoot, paths);
	if (batch.status === 0 || batch.status === 1) return batch.ignored;
	if (!isPathRefusal(batch)) return "unavailable";
	const ignored = new Set<string>();
	for (const p of paths) {
		const one = runGitCheckIgnore(repoRoot, [p]);
		if (one.status === 0 || one.status === 1) {
			if (one.ignored.has(p)) ignored.add(p);
		} else if (!isPathRefusal(one)) {
			return "unavailable";
		}
	}
	return ignored;
}

function isPathRefusal(run: GitIgnoreRun): boolean {
	return !run.failed && run.status === 128 && /(?:is beyond a symbolic link|is outside repository|is in submodule)/i.test(run.stderr);
}

function nestedRuleStamp(repoRoot: string, path: string, stamps: Map<string, string>): string {
	const dir = posix.dirname(path);
	const segments = dir.split("/");
	if (dir.startsWith("/") || segments.includes("..")) return "";
	let prefix = "";
	let stamp = "";
	for (const segment of segments) {
		if (!segment || segment === ".") continue;
		prefix += `${segment}/`;
		let local = stamps.get(prefix);
		if (local === undefined) {
			local = fileStamp(join(repoRoot, prefix, ".gitignore"));
			stamps.set(prefix, local);
		}
		stamp += `/${local}`;
	}
	return stamp;
}

function judgeArtifacts(
	repoRoot: string,
	paths: Iterable<string>,
	warn?: { sessionId?: string; ledgerRoot: string },
): Set<string> {
	const list = new Set([...paths].filter((p) => typeof p === "string" && p !== ""));
	if (list.size === 0) return new Set();
	const st = artifactState(repoRoot);
	const sessionId = warn?.sessionId;
	const { ignorePaths } = getProjectProfile(repoRoot);
	const out = new Set([...list].filter((p) => matchIgnorePaths(p, ignorePaths)));
	if (!st.globalDegrade.has(sessionId)) {
		const stamps = new Map<string, string>();
		const pending = new Map<string, string>();
		for (const p of list) {
			const rules = nestedRuleStamp(repoRoot, p, stamps);
			if (st.gitCache.get(p)?.rules !== rules) pending.set(p, rules);
		}
		const ignored = !existsSync(join(repoRoot, ".git"))
			? "unavailable"
			: pending.size > 0 ? gitCheckIgnore(repoRoot, [...pending.keys()]) : new Set<string>();
		if (ignored !== "unavailable") {
			for (const [p, rules] of pending) st.gitCache.set(p, { rules, ignored: ignored.has(p) });
			for (const p of list) if (st.gitCache.get(p)?.ignored) out.add(p);
			return out;
		}
		st.gitCache.clear();
		st.globalDegrade.add(sessionId);
	}
	warnProjectProfileOnce(warn?.ledgerRoot ?? repoRoot, sessionId, "git-unavailable");
	return out;
}

/** ignorePaths 补充前缀匹配：`path.startsWith(entry)`（entry 已去首尾斜杠；保留旧的非目录边界前缀语义，
 *  如 `backend-go/.frontend-before-`） */
function matchIgnorePaths(p: string, ignorePaths: readonly string[]): boolean {
	for (const e of ignorePaths) if (p.startsWith(e)) return true;
	return false;
}

/**
 * 单条入口：路径是否为构建 / 部署产物（gitignore 命中 ∨ ignorePaths 命中）。
 * path 须为仓库相对路径；repoRoot 省略时从 process.cwd() 惰性解析（结果缓存，重复调用不再起 git）。
 * 非字符串实参（如 `.filter(isArtifactPath)` 透传的 index）视同省略。
 */
export function isArtifactPath(path: string, repoRoot?: string): boolean {
	const root =
		typeof repoRoot === "string" && repoRoot ? resolve(repoRoot) : resolveRepoRoot();
	return judgeArtifacts(root, [path]).has(path);
}

/**
 * 归属集合的批量过滤点（采集 / 读库共用）：返回应剔除的路径集合（工具自管元数据 + 产物 + 非路径 token）。
 * 未缓存路径一次 git check-ignore。repoRoot 优先；否则使用显式 cwd，不借其他仓库的规则。
 * sessionId 区分退化状态与一次性提示；账本根与 Git 根不同时由调用方显式提供。
 */
export function excludedPaths(
	paths: Iterable<string>,
	o?: { cwd?: string; repoRoot?: string; sessionId?: string },
): Set<string> {
	const out = new Set<string>();
	const candidates: string[] = [];
	for (const p of paths) {
		if (typeof p !== "string") continue;
		if (isNonPathToken(p) || isToolMetadataPath(p)) out.add(p);
		else candidates.push(p);
	}
	const opts = o && typeof o === "object" ? o : {};
	const root =
		typeof opts.repoRoot === "string" && opts.repoRoot
			? resolve(opts.repoRoot)
			: opts.cwd ? resolve(opts.cwd) : resolveRepoRoot();
	// 提示落会话账本（cwd）；无 cwd 时退回 repoRoot（单条 / 读库形态）
	const warn =
		opts.sessionId || opts.cwd
			? {
				sessionId: opts.sessionId,
				ledgerRoot:
					typeof opts.cwd === "string" && opts.cwd ? resolve(opts.cwd) : root,
			}
			: undefined;
	for (const p of judgeArtifacts(root, candidates, warn)) out.add(p);
	return out;
}

/**
 * 「不是文件路径」的采集噪声剔除（fix-editmap-deploy-artifact-pollution）。
 *
 * 触发集合来自 shell 命令解析，CLI 开关（`--full-page`、`-f`）会被当成路径混进来：
 * 实测 `edit.map` 归属集里出现过裸 `--full-page`——它不属于任何 change，却会让
 * doc-impact 的归属轨判定凭空多出一个「改动文件」。
 */
export function isNonPathToken(p: string): boolean {
	return typeof p === "string" && /^-[A-Za-z-]/.test(p);
}

/** 归属集合的采集/读取统一过滤点：工具自管路径 + 非路径 token（单条形态；批量见 excludedPaths）。 */
export function isExcludedPath(p: string, repoRoot?: string): boolean {
	return isToolManagedPath(p, repoRoot) || isNonPathToken(p);
}

/** edit.map payload 构造（白盒直测点：结构契约 { paths, n }） */
export function buildEditMapPayload(paths: string[]): {
	paths: string[];
	n: number;
} {
	return { paths, n: paths.length };
}

/* 模块级会话状态（resetEditMapState 重置；跨会话残留由 quality-gate session 边界清理） */
let editMapBase: string[] = [];
let editMapBound: string | null = null;

/** 会话边界重置（quality-gate session_start[reason≠startup]/session_shutdown 调用）；
 *  连带清产物判定缓存与 git 退化标记 */
export function resetEditMapState(): void {
	editMapBase = [];
	editMapBound = null;
	// 「本会话只按 ignorePaths」的 git 退化标记与产物判定缓存随会话边界一起清
	artifactStates.clear();
}

/**
 * 路径集合逐项全等（mergePaths 输出按字典序稳定排序，可直接顺序比较）。
 * 不假设 base 已排序：存量行 base 若乱序/含重复，全等判定为假 → 归一化写一次即收敛。
 */
function samePaths(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

/**
 * 归属聚合主入口：读同 session 最近 mode.set 取 boundChange，维护累计快照并落库。
 * 返回 true=落库成功；false=未落库（无档会话/集合未变化/异常，均属正常旁路）。
 * trigger 非空由调用方保证（quality-gate 在 trigger.size>0 时才调）。
 */
export function syncEditMap(
	cwd: string,
	sessionId: string,
	trigger: Iterable<string>,
	repoRoot?: string,
): boolean {
	try {
		const bound = latestBoundChange(cwd, sessionId);
		if (!bound) return false; // 未绑定会话不计入任何 change
		if (editMapBound !== bound) {
			// 首次绑定或档位切换：从库读该 change 最新快照作 base（跨 session 并集）。
			// 存量污染条目（工具自管路径）在读入时即剔除——append-only 不改历史事件，
			// 但新快照不再携带（采集侧止增，design「存量污染不清洗」的消费侧兜底同源）。
			const em = queryByChange(cwd, bound, ["edit.map"]);
			const last = em[em.length - 1];
			let base: string[] = [];
			if (last && typeof last.payload === "string") {
				const p = JSON.parse(last.payload) as { paths?: unknown };
				if (Array.isArray(p.paths)) {
					const ex = excludedPaths(p.paths, { cwd, repoRoot, sessionId });
					base = p.paths.filter(
						(x): x is string => typeof x === "string" && !ex.has(x),
					);
				}
			}
			editMapBase = base;
			editMapBound = bound;
		}
		// 采集侧黑名单：本回合 trigger 剔除工具自管路径后再聚合（fix 后新路径零污染）
		const exT = excludedPaths(trigger, { cwd, repoRoot, sessionId });
		const triggerFiltered = [...trigger].filter(
			(p) => typeof p === "string" && !exT.has(p),
		);
		const merged = mergePaths(editMapBase, triggerFiltered);
		if (merged.length === 0) return false; // 全工具自管/空集：零事件不落库
		// 未变化不落库（slim-harness-ledger D2，spec 场景「路径集合未变化时不追加快照」）：
		// 归属集合是累计并集，多数回合只重复已有路径；每回合重写全量快照曾占
		// 1,595 行 / 31MB 而信息增量近零。append-only 不变——只少写，不 UPDATE/DELETE 历史行。
		if (samePaths(merged, editMapBase)) return false;
		editMapBase = merged;
		return logEvent(cwd, {
			kind: "edit.map",
			sessionId,
			change: bound,
			payload: buildEditMapPayload(merged),
		});
	} catch {
		return false; // fail-open：归属落库失败绝不影响门禁
	}
}

/**
 * 只读查询：全部 change 的最新 edit.map 归属快照（attribute-concurrent-gate-noise 2.3）。
 * 每个 change 取 id 最大的一条（落库侧并集快照语义：最新一条即完整集合，与 syncEditMap
 * 读 base 同口径）；payload.paths 剔工具自管路径后返回 change → paths。
 * 严格旁路：库不存在/损坏/被锁/表缺失 → 空 Map（信号缺席，调用方退化基线单信号）。
 * 只读连接不建库不写 PRAGMA：库尚未创建时（新仓库首回合）直接 ENOENT → 空 Map。
 */
export function latestEditMapByChange(cwd: string, sessionId?: string): Map<string, string[]> {
	const out = new Map<string, string[]>();
	try {
		const DatabaseSync = loadSqliteReadonly();
		const db = new DatabaseSync(join(cwd, ".pi/harness", "events.db"), {
			readOnly: true,
		});
		try {
			const rows = db
				.prepare(
					"SELECT e.change AS change, e.payload AS payload FROM events e " +
						"WHERE e.kind = 'edit.map' AND e.change IS NOT NULL AND e.id IN " +
						"(SELECT MAX(id) FROM events WHERE kind = 'edit.map' GROUP BY change)",
				)
				.all() as { change: string; payload: unknown }[];
			for (const r of rows) {
				if (!r.change || typeof r.payload !== "string") continue;
				try {
					const p = JSON.parse(r.payload) as { paths?: unknown };
					if (!Array.isArray(p.paths)) continue;
					const ex = excludedPaths(p.paths, { cwd, sessionId });
					out.set(
						r.change,
						p.paths.filter(
							(x): x is string =>
								typeof x === "string" && !!x && !ex.has(x),
						),
					);
				} catch {
					/* 单行 payload 损坏：跳过该 change，不影响其余 */
				}
			}
		} finally {
			db.close();
		}
	} catch {
		/* 库不可用/未创建：fail-open 空 Map（不扩大外部面） */
	}
	return out;
}

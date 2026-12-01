/**
 * ui-design-gate — UI 设计合同门禁共享纯函数（change: make-ui-design-first-class）
 *
 * 同源消费方：
 *   - .pi/extensions/ui-design-gate.ts（implementation 档 tool_call 拦截：Agent 派发 + 结构化 mutation）
 *   - .pi/extensions/spec-gate.ts（归档链 UI 证据检查⑤→⑥）
 *   - .pi/extensions/tests/ui-design-gate.smoke.cjs / spec-gate.smoke.cjs（白盒分支表直测）
 *
 * 纯函数纪律：不触网、不抛异常——
 * 空串/超长/畸形输入返回确定结果；文件存在性与目录清单由调用方快照传入。
 * **唯一 IO 例外**：`resolveWorkflowSchema` 读 `<repoRoot>/openspec/config.yaml`
 * （externalize-project-profile D4：openspec schema 名是**可推导事实**，不许在代码或
 * `.pi/project.json` 里声明）。该函数独立导出、自带 mtime 缓存与一次性提示，
 * 判定函数本身仍是纯的（读到的值经 `workflowSchema` 入参传入）。
 *
 * 契约权威：openspec/changes/make-ui-design-first-class/specs/ui-design-workflow/spec.md
 * + test-cases.md §4.1（合同解析分支表）/§4.2（工具动作分支表）。
 */
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { PROJECT_PROFILE_DEFAULTS, warnProjectProfileOnce } from "./project-profile";

/** 新 UI 工作流 schema 常量（历史值）：仅在**推导源未接线**的白盒直调语境下兑底，
 *  真实入口必须传 `workflowSchema`（读 openspec/config.yaml）。 */
export const UI_SCHEMA = "syntopica-ui";

// ---------------------------------------------------------------------------
// 项目工作流 schema 名（推导，不声明——externalize-project-profile design D4，
// spec「可推导事实不得声明」）：openspec/config.yaml 顶层 `schema:` 行。
// 读不到 / 无该行 → null（判定方按 legacy 处理：不阻断、不猜、不回落写死值）。
// ---------------------------------------------------------------------------

const CONFIG_REL = "openspec/config.yaml";
const SCHEMA_LINE_RE = /^schema:[ \t]*([^\r\n]*)/m;

interface SchemaCacheEntry {
	/** null = 文件不存在；下次出现即视为变化重读 */
	mtimeMs: number | null;
	/** size 一并比对：粗粒度 mtime 的文件系统上同毫秒改写会漏掉变化 */
	size: number;
	value: string | null;
}

const schemaCache = new Map<string, SchemaCacheEntry>();

/** 只解析 schema 名所用的单行标量；引号内的 # 属于值。 */
function extractSchema(text: string): string | null {
	const value = SCHEMA_LINE_RE.exec(text)?.[1].trim();
	if (!value || value.startsWith("#")) return null;
	if (value.startsWith("\"")) {
		const quoted = /^("(?:[^"\\]|\\.)*")[ \t]*(?:#.*)?$/.exec(value);
		if (!quoted) return null;
		try {
			return JSON.parse(quoted[1]).trim() || null;
		} catch {
			return null;
		}
	}
	if (value.startsWith("'")) {
		const quoted = /^'((?:[^']|'')*)'[ \t]*(?:#.*)?$/.exec(value);
		return quoted?.[1].replace(/''/g, "'").trim() || null;
	}
	return value.split(/[ \t]+#/, 1)[0].trim() || null;
}

/**
 * 读 `<repoRoot>/openspec/config.yaml` 的顶层 `schema:`（本项目的新工作流 schema 名）。
 * 门禁热路径逐 tool_call 调用 → 按 mtime+size 缓存（规则同 project-profile 的配置缓存）。
 * 读不到 / 无该行 → null + 每会话一次性提示（policy.decision，不 steer、不阻断）。
 */
export function resolveWorkflowSchema(
	repoRoot: string,
	sessionId?: string,
): string | null {
	try {
		const key = resolve(repoRoot);
		const file = join(key, CONFIG_REL);
		let stat: { mtimeMs: number; size: number } | null = null;
		try {
			const st = statSync(file);
			stat = { mtimeMs: st.mtimeMs, size: st.size };
		} catch {
			stat = null;
		}
		const cached = schemaCache.get(key);
		if (
			cached &&
			cached.mtimeMs === (stat?.mtimeMs ?? null) &&
			cached.size === (stat?.size ?? 0)
		) {
			if (cached.value === null) warnMissing(key, sessionId);
			return cached.value;
		}
		let value: string | null = null;
		if (stat !== null) {
			try {
				value = extractSchema(readFileSync(file, "utf8"));
			} catch {
				value = null;
			}
		}
		schemaCache.set(key, {
			mtimeMs: stat?.mtimeMs ?? null,
			size: stat?.size ?? 0,
			value,
		});
		if (value === null) warnMissing(key, sessionId);
		return value;
	} catch {
		return null; // 兜底：推导源读取异常不得挡住建具调用；判定按 legacy
	}
}

/** 推导源缺失的一次性提示（去重与落账条件全在 project-profile） */
function warnMissing(repoRoot: string, sessionId: string | undefined): void {
	warnProjectProfileOnce(repoRoot, sessionId, "openspec-schema-missing");
}

/** 推导源会话级缓存重置（烟雾测/测试用；与 project-profile 的 reset 同名语义） */
export function resetWorkflowSchemaCache(repoRoot?: string): void {
	if (repoRoot === undefined) schemaCache.clear();
	else schemaCache.delete(resolve(repoRoot));
}

/** spec 声明的 reasonCode 白名单（十一个，稳定有界值；顺序即文档序） */
export const UI_REASON_CODES = [
	"ui-impact-missing",
	"ui-impact-mismatch",
	"ui-design-missing",
	"ui-prototype-missing",
	"ui-approval-pending",
	"ui-verification-missing",
	"ui-dispatch-allowed",
	"ui-pseudocode-missing",
	"ui-chain-out-of-order",
	"explicit-bypass",
	"ui-gate-check-failed",
] as const;
export type UiReasonCode = (typeof UI_REASON_CODES)[number];

/**
 * 放行侧 pass reasonCode（add-change-lifecycle-retro design D2；与 block 白名单分列，
 * 属 harness-fact-log 词汇表而非 ui-design-workflow spec 的阻断码）：
 * - ui-approval-approved：用户在对话中明确批准原型（major 档 approval pending→approved 的时刻）
 * - ui-design-satisfied：block 后补齐文档/修正声明，门禁放行的时刻
 */
export const UI_PASS_REASON_CODES = [
	"ui-approval-approved",
	"ui-design-satisfied",
] as const;
export type UiPassReasonCode = (typeof UI_PASS_REASON_CODES)[number];

/** 工具侧 block reasonCode（其放行由 ui-design-gate 扩展的 tool_call 路径记 pass） */
const TOOL_SIDE_BLOCK_CODES: readonly string[] = [
	"ui-impact-missing",
	"ui-impact-mismatch",
	"ui-design-missing",
	"ui-prototype-missing",
	"ui-pseudocode-missing",
	"ui-chain-out-of-order",
];

/**
 * 由「最近一条未解除的 block」的 reasonCode 推导放行 pass 的 reasonCode（纯函数，白盒直测点）：
 * - ui-approval-pending → ui-approval-approved（末次卡点是审批，批准即放行时刻）
 * - 工具侧文档类四码 → ui-design-satisfied（补齐/修正后放行）
 * - 其余（归档侧 ui-verification-missing 由 spec-gate 归档路径解除 / 无 block / 未知码）
 *   → null（本路径不记 pass）。
 * 合并瞬间（文档与审批同时补齐）取末次 block 语义：审批码优先，文档修复折入同一条 pass。
 */
export function passReasonForRelease(
	lastBlockReason: string | null | undefined,
): UiPassReasonCode | null {
	if (lastBlockReason === "ui-approval-pending") return "ui-approval-approved";
	if (TOOL_SIDE_BLOCK_CODES.includes(lastBlockReason ?? "")) {
		return "ui-design-satisfied";
	}
	return null;
}

/** ui-impact 合法档位 */
export type UiImpact = "none" | "minor" | "major";
/** ui-approval 合法值（none/minor 档固定 not-required；major 只允许 pending/approved） */
export type UiApproval = "not-required" | "pending" | "approved";

/** 兜底词表（design D2：声明是主信号，词表只做反向质询，不扩容防误报） */
export const MAJOR_UI_KEYWORDS = [
	"新增页面",
	"新页面",
	"新增面板",
	"新面板",
	"新增弹窗",
	"新弹窗",
	"新增导航",
	"多步流程",
	"信息架构",
	"布局模式",
] as const;
/** proposal/tasks 中出现前端路径的信号（声明 none 时的反向质询）；前端根由项目布局传入 */
const FRONT_SIGNAL_SEGMENTS = "(app|components|pages|features|layouts|plugins)";

/** 侧根 → 前端信号正则（侧根来自配置，拼正则前转义）；null = 无前端侧 → 恒不命中 */
function frontPathRe(frontendRoot: string | null): RegExp | null {
	if (frontendRoot === null) return null;
	const root = frontendRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`${root}/${FRONT_SIGNAL_SEGMENTS}/`);
}

/**
 * 解析 proposal 的 `<!-- ui-impact: none|minor|major -->` 声明。
 * 容忍注释内空白；值大小写敏感（仅小写枚举）；**出现多次（无论值是否相同）视为歧义** → null；
 * 缺失/非法/非字符串 → null。返回 null 时上层判 `ui-impact-missing`。
 */
export function parseUiImpactDeclaration(
	proposalText: string | null | undefined,
): UiImpact | null {
	if (typeof proposalText !== "string" || proposalText.length === 0) return null;
	const matches = [
		...proposalText.matchAll(/<!--\s*ui-impact\s*:\s*([^>]*?)\s*-->/g),
	];
	if (matches.length === 0) return null;
	if (matches.length > 1) return null; // 重复 marker = 歧义，阻断
	const v = matches[0][1];
	return v === "none" || v === "minor" || v === "major" ? v : null;
}

/** 解析 `<!-- ui-approval: ... -->`；多次出现/非法值 → null */
export function parseUiApprovalMarker(
	uiDesignText: string | null | undefined,
): UiApproval | null {
	return parseSingleMarker(uiDesignText, "ui-approval", [
		"not-required",
		"pending",
		"approved",
	]);
}

/** 解析 `<!-- ui-prototype: ... -->`；多次出现 → null；值为原始串（可空/可非法，由校验器判） */
export function parseUiPrototypeMarker(
	uiDesignText: string | null | undefined,
): string | null {
	if (typeof uiDesignText !== "string" || uiDesignText.length === 0) return null;
	const matches = [
		...uiDesignText.matchAll(/<!--\s*ui-prototype\s*:\s*([^>]*?)\s*-->/g),
	];
	if (matches.length !== 1) return null;
	return matches[0][1];
}

// ---------------------------------------------------------------------------
// 原型生产阶段（ui-stage）—— add-ui-stage-accounting design D1–D4
// 触发条件按写入路径，不依赖 mode；本阶段只记账不阻断（design D4）。
// ---------------------------------------------------------------------------

/** 原型生产阶段五档（单调阶梯，approved = 全放行且不记账） */
export const UI_STAGES = [
	"l0",
	"skeleton",
	"interaction",
	"data",
	"approved",
] as const;
export type UiStage = (typeof UI_STAGES)[number];

/**
 * stage 记账侧 reasonCode（三个）。**不进 `UI_REASON_CODES` 阻断码白名单**——对齐
 * `UI_PASS_REASON_CODES` 的既有先例：非阻断码属 harness 事实库词汇表，升为阻断码时
 * 须作为独立变更扩充 spec 的「九个稳定有界值」。
 */
export const UI_STAGE_WARN_REASON_CODES = [
	"ui-stage-missing",
	"ui-stage-invalid",
	"ui-stage-scope-out",
] as const;
export type UiStageWarnReasonCode = (typeof UI_STAGE_WARN_REASON_CODES)[number];

/** parseUiStage 三态：missing（无 marker = legacy）/ invalid（非法值或重复）/ ok */
export type UiStageParse =
	| { kind: "missing" }
	| { kind: "invalid" }
	| { kind: "ok"; stage: UiStage };

/** 解析 `<!-- ui-stage: ... -->`；缺失 → missing；重复或非五档取值 → invalid */
export function parseUiStage(
	uiDesignText: string | null | undefined,
): UiStageParse {
	if (typeof uiDesignText !== "string" || uiDesignText.length === 0) {
		return { kind: "missing" };
	}
	const matches = [
		...uiDesignText.matchAll(/<!--\s*ui-stage\s*:\s*([^>]*?)\s*-->/g),
	];
	if (matches.length === 0) return { kind: "missing" };
	if (matches.length > 1) return { kind: "invalid" };
	const v = matches[0][1].trim();
	return (UI_STAGES as readonly string[]).includes(v)
		? { kind: "ok", stage: v as UiStage }
		: { kind: "invalid" };
}

/**
 * 从写入路径解析 change 名：`openspec/changes/<name>/...` → name。
 * `\` 与 `/` 均接受；`openspec/changes/archive/...` 返回 null（已归档不记账）。
 */
export function changeNameFromPath(
	targetPath: string | null | undefined,
): string | null {
	if (typeof targetPath !== "string" || targetPath.length === 0) return null;
	const p = targetPath.replaceAll("\\", "/");
	const probe = p.endsWith("/") ? p : `${p}/`;
	const m = /(?:^|\/)openspec\/changes\/([^/]+)\//.exec(probe);
	if (!m) return null;
	const name = m[1];
	if (name === "archive") return null;
	if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
	return name;
}

/** 写入路径相对 change 根的路径（`openspec/changes/<change>/` 之后的部分）；不在该 change 内 → null */
export function relInsideChange(
	targetPath: string | null | undefined,
	change: string,
): string | null {
	if (typeof targetPath !== "string" || targetPath.length === 0) return null;
	const p = targetPath.replaceAll("\\", "/");
	const lead = `openspec/changes/${change}/`;
	const idx = p.indexOf(`/${lead}`);
	if (idx >= 0) return p.slice(idx + lead.length + 1);
	return p.startsWith(lead) ? p.slice(lead.length) : null;
}

/**
 * stage 写域判定（design D3，采用「非原型目录一律放行」的低噪声口径）：
 * - `l0`：除 `ui-prototype/` 外任意路径放行；
 * - `skeleton`：同上，但 `ui-prototype/skeleton/` 放行；
 * - `interaction` / `data` / `approved`：全部放行（data 与 interaction 写域相同，
 *   区别只在记账意图：表示进入填数阶段）。
 * 返回 null = 合规；否则返回人类可读越域说明。
 */
export function checkStageScope(
	stage: UiStage,
	relPathFromChangeRoot: string,
): string | null {
	if (stage !== "l0" && stage !== "skeleton") return null;
	const p = relPathFromChangeRoot.replaceAll("\\", "/").replace(/^\.\//, "");
	if (p !== "ui-prototype" && !p.startsWith("ui-prototype/")) return null;
	if (
		stage === "skeleton" &&
		(p === "ui-prototype/skeleton" || p.startsWith("ui-prototype/skeleton/"))
	) {
		return null;
	}
	const allowed =
		stage === "l0"
			? "l0 阶段不允许写 ui-prototype/（契约未定稿）"
			: "skeleton 阶段只允许写 ui-prototype/skeleton/";
	return `${allowed}，本次目标 ${p}`;
}

/** 解析 `<!-- ui-impact: ... -->`（ui-design.md 内）；多次出现/非法值 → null */
export function parseUiImpactMarker(
	uiDesignText: string | null | undefined,
): UiImpact | null {
	const raw = parseSingleMarker(uiDesignText, "ui-impact", [
		"none",
		"minor",
		"major",
	]);
	return raw as UiImpact | null;
}

/** 单 marker 通用解析：恰好一次且值在枚举内才返回，否则 null */
function parseSingleMarker(
	text: string | null | undefined,
	name: string,
	legal: readonly string[],
): string | null {
	if (typeof text !== "string" || text.length === 0) return null;
	const re = new RegExp(`<!--\\s*${name}\\s*:\\s*([^>]*?)\\s*-->`, "g");
	const matches = [...text.matchAll(re)];
	if (matches.length !== 1) return null;
	const v = matches[0][1];
	return (legal as readonly string[]).includes(v) ? v : null;
}

/** heading 存在性检查（`## Xxx` 行首锚定，子节 ### 不算）；aliases 任一命中即算 */
function hasHeading(text: string, aliases: readonly string[]): boolean {
	const re = new RegExp(`^##\\s+.*(?:${aliases.join("|")})`, "im");
	return re.test(text);
}

/** major 八节（模板同序；中英别名任一命中） */
const MAJOR_SECTIONS: readonly (readonly string[])[] = [
	["User Journey", "用户旅程", "用户任务"],
	["Information Architecture", "信息架构"],
	["Interaction Contract", "交互契约", "交互合同"],
	["State Matrix", "状态矩阵"],
	["Layout Contract", "布局契约", "布局合同"],
	["Component Reuse", "组件复用"],
	["Prototype", "原型"],
	["Acceptance", "验收"],
];
/** minor 四项轻量契约（中英别名任一命中） */
const MINOR_SECTIONS: readonly (readonly string[])[] = [
	["入口", "Entry"],
	["状态", "State"],
	["复用", "布局", "Reuse", "Layout"],
	["验收", "Acceptance"],
];

/** none 档的 N/A 节别名 */
const NA_SECTION = ["N/A", "不适用"];

/**
 * 校验 major/minor 档必填节是否齐全；返回缺失项中英文名列表（空=齐）。
 * none 档用 hasHeading(text, NA_SECTION) 单独判。
 */
export function missingSections(
	uiDesignText: string,
	level: "major" | "minor",
): string[] {
	const table = level === "major" ? MAJOR_SECTIONS : MINOR_SECTIONS;
	return table.filter((aliases) => !hasHeading(uiDesignText, aliases)).map(
		(aliases) => aliases[0],
	);
}

/**
 * 原型路径校验（纯函数：不查盘，存在性由 changeDirFiles 快照判定）。
 * 返回 null=合法（change 根内 ui-prototype/ 下的普通文件且在清单内）；
 * 否则返回人类可读的非法原因。
 * 规则：非空；相对路径；不含 `..` 段；不以 `/` 或盘符开头；不以分隔符结尾（目录）；
 * 必须落在 `ui-prototype/` 前缀内；必须在 changeDirFiles 中精确存在（断链 symlink
 * 不会出现在普通文件清单里 → 自然判 missing）。
 */
export function validatePrototypePath(
	rawPath: string,
	changeDirFiles: readonly string[],
): string | null {
	const p = rawPath.trim();
	if (p.length === 0) return "原型路径为空";
	if (p !== rawPath || /[\r\n]/.test(p)) return "原型路径含非法字符";
	if (/^([a-zA-Z]:)?[\\/]/.test(p)) return "原型路径是绝对路径";
	if (p.endsWith("/") || p.endsWith("\\")) return "原型路径是目录";
	if (p.split(/[\\/]/).includes("..")) return "原型路径越出 change 目录（含 ..）";
	if (!p.startsWith("ui-prototype/")) return "原型路径不在 ui-prototype/ 内";
	if (!changeDirFiles.includes(p)) return "原型文件不存在（或为断链 symlink/目录）";
	return null;
}

/** 合同判定结果；legacy = 旧 schema（不硬阻断，由工具动作层决定 warn-once） */
export type UiContractVerdict =
	| { kind: "legacy" }
	| { kind: "pass" }
	| { kind: "block"; reasonCode: UiReasonCode; detail: string };

/** evaluateUiContract 入参（全量快照，纯函数可测；fileRefs 均由调用方读取） */
export interface UiContractInput {
	/** change 绑定的 schema 名（.openspec.yaml 的 schema:）；null = 读不到 */
	schema: string | null;
	/** 本项目的新 UI 工作流 schema 名（openspec/config.yaml 顶层 schema:，
	 *  经 `resolveWorkflowSchema(repoRoot)` 读）；null = 推导源缺失 → 一律 legacy（不猜）；
	 *  undefined = 调用方未接线（白盒直调/旧调用方）→ 沿用模块常量。 */
	workflowSchema?: string | null;
	/** 前端根（仓库相对，经 `getProjectProfile(repoRoot)` 读）；
	 *  null = 无前端侧（前端侧路径信号与提醒均跳过）；undefined = 未接线 → 内置缺省。 */
	frontendRoot?: string | null;
	/** proposal.md 文本；null = 读不到 */
	proposalText: string | null;
	/** tasks.md 文本（mismatch 反向质询用）；null = 读不到 */
	tasksMd: string | null;
	/** ui-design.md 文本；null = 文件缺失/读不到 */
	uiDesignText: string | null;
	/** design.md 文本（业务口径载体：伪代码节检查用）；null = 文件缺失/读不到 */
	designMd?: string | null;
	/** change 目录递归普通文件清单（相对 change 根，正斜杠） */
	changeDirFiles: readonly string[];
}

/** 入参的推导值 → 判定用值（undefined = 调用方未接线，用内置缺省/历史常量兑底） */
function workflowSchemaOf(input: { workflowSchema?: string | null }): string | null {
	return input.workflowSchema === undefined ? UI_SCHEMA : input.workflowSchema;
}
function frontendRootOf(input: { frontendRoot?: string | null }): string | null {
	return input.frontendRoot === undefined
		? PROJECT_PROFILE_DEFAULTS.frontendRoot
		: input.frontendRoot;
}

/**
 * 合同判定主入口（test-cases.md §4.1 分支表的机器化）：
 * ① schema ≠ 项目工作流 schema（含 null）→ legacy（调用方决定 warn-once/pass，不硬阻断）
 * ② proposal ui-impact 缺失/非法/重复 → block: ui-impact-missing
 * ③ 反向质询：声明 none/minor 但 proposal/tasks 命中 major 特征词、或声明 none 却
 *    出现前端路径 → block: ui-impact-mismatch（声明是主信号，词表仅兜底）
 * ④ ui-design.md 缺失 / marker 缺失重复非法 / 与 proposal 声明不一致 → block: ui-design-missing
 * ⑤ 按档位校验必填内容与 marker 组合（详见各档注释）→ pass / 对应 block
 */
export function evaluateUiContract(input: UiContractInput): UiContractVerdict {
	const workflowSchema = workflowSchemaOf(input);
	// 推导源缺失（null）时没有任何 change 能证明自己是新工作流 → 一律 legacy（不猜）。
	if (workflowSchema === null || input.schema !== workflowSchema) {
		return { kind: "legacy" };
	}

	const declared = parseUiImpactDeclaration(input.proposalText);
	if (!declared) {
		return {
			kind: "block",
			reasonCode: "ui-impact-missing",
			detail:
				"proposal.md 缺失/非法/重复 `<!-- ui-impact: none|minor|major -->` 声明（与 complexity 正交，三选一，小写，仅一条）",
		};
	}

	const mismatch = scanImpactMismatch(
		declared,
		input.proposalText,
		input.tasksMd,
		input.uiDesignText,
		frontendRootOf(input),
	);
	if (mismatch) {
		return { kind: "block", reasonCode: "ui-impact-mismatch", detail: mismatch };
	}

	if (input.uiDesignText === null) {
		return {
			kind: "block",
			reasonCode: "ui-design-missing",
			detail: "change 目录缺失 ui-design.md（新 schema 下必经制品）",
		};
	}

	const designImpact = parseUiImpactMarker(input.uiDesignText);
	const approval = parseUiApprovalMarker(input.uiDesignText);
	const prototypeRaw = parseUiPrototypeMarker(input.uiDesignText);
	if (!designImpact || !approval || prototypeRaw === null || designImpact !== declared) {
		return {
			kind: "block",
			reasonCode: "ui-design-missing",
			detail:
				"ui-design.md 头部三条 marker（ui-impact/ui-approval/ui-prototype）必须各恰好一条、值合法，且 ui-impact 与 proposal 声明一致",
		};
	}

	if (declared === "none") {
		if (approval !== "not-required" || prototypeRaw !== "none") {
			return {
				kind: "block",
				reasonCode: "ui-design-missing",
				detail: "none 档要求 ui-approval: not-required 与 ui-prototype: none",
			};
		}
		if (!hasHeading(input.uiDesignText, NA_SECTION)) {
			return {
				kind: "block",
				reasonCode: "ui-design-missing",
				detail: "none 档正文需含 `## N/A Reason`（或「不适用」）最小记录节",
			};
		}
		return { kind: "pass" };
	}

	if (declared === "minor") {
		if (approval !== "not-required") {
			return {
				kind: "block",
				reasonCode: "ui-design-missing",
				detail: "minor 档要求 ui-approval: not-required（人工审批仅对 major 强制）",
			};
		}
		const missing = missingSections(input.uiDesignText, "minor");
		if (missing.length > 0) {
			return {
				kind: "block",
				reasonCode: "ui-design-missing",
				detail: `minor 档四项轻量契约缺节：${missing.join("、")}（入口/状态/复用或布局/验收）`,
			};
		}
		if (prototypeRaw !== "none") {
			const bad = validatePrototypePath(prototypeRaw, input.changeDirFiles);
			if (bad) {
				return {
					kind: "block",
					reasonCode: "ui-prototype-missing",
					detail: `minor 档提供了原型引用但校验失败：${bad}`,
				};
			}
		}
		return { kind: "pass" };
	}

	// major
	if (approval === "not-required") {
		return {
			kind: "block",
			reasonCode: "ui-design-missing",
			detail: "major 档 ui-approval 只允许 pending|approved（not-required 属 none/minor 档）",
		};
	}
	const missing = missingSections(input.uiDesignText, "major");
	if (missing.length > 0) {
		return {
			kind: "block",
			reasonCode: "ui-design-missing",
			detail: `major 档八节缺节：${missing.join("、")}`,
		};
	}
	const badProto = validatePrototypePath(prototypeRaw, input.changeDirFiles);
	if (badProto) {
		return {
			kind: "block",
			reasonCode: "ui-prototype-missing",
			detail: `major 档原型校验失败：${badProto}（只接受 change 根内 ui-prototype/ 下普通文件）`,
		};
	}
	if (approval === "pending") {
		return {
			kind: "block",
			reasonCode: "ui-approval-pending",
			detail:
				"major UI 原型尚未获得用户明确确认——回到 requirements 档展示 ui-prototype/ 原型并请求确认后，把 ui-approval 改为 approved",
		};
	}
	// ISS-02：业务先定。major 批准的那一刻，业务口径必须已经存在（伪代码节）——
	// 否则「业务错误到实现阶段才发现」会重现。业务载体只认 design.md，
	// 因为它不能被原型阶段「顺手改」。允许 N/A，但理由必须非空。
	const pseudo = readPseudocodeSection(input.designMd ?? null);
	if (pseudo.kind === "missing") {
		return {
			kind: "block",
			reasonCode: "ui-pseudocode-missing",
			detail:
				"major 档已批准，但 design.md 缺 `## 核心逻辑（伪代码）` 节——业务口径必须先定稿（无控制流变化时写 `N/A：<理由>`）",
		};
	}
	if (pseudo.kind === "na-empty") {
		return {
			kind: "block",
			reasonCode: "ui-pseudocode-missing",
			detail:
				"`## 核心逻辑（伪代码）` 写了 N/A 但理由为空——写一句大白话说明为什么这个 change 没有控制流变化",
		};
	}
	return { kind: "pass" };
}

/** 伪代码节探测结果（ISS-02；纯函数，白盒直测点） */
export type PseudocodeProbe =
	| { kind: "ok" }
	| { kind: "na-empty" }
	| { kind: "missing" };

/** 伪代码节标题（与开发执行规范 §13.4 一致） */
const PSEUDOCODE_HEADING = "## 核心逻辑（伪代码）";

/**
 * 读 design.md 的伪代码节（ISS-02 D1）：三种结果——
 * - missing：整节不存在（含 designMd 为 null）
 * - na-empty：写了 `N/A`／`N/A:` 但没给理由（只判非空，不判质量——`N/A：无` 合法）
 * - ok：节内有三行以上实质内容，或 `N/A：<非空理由>`
 */
export function readPseudocodeSection(designMd: string | null): PseudocodeProbe {
	if (!designMd) return { kind: "missing" };
	const lines = designMd.split(/\r?\n/);
	const start = lines.findIndex((l) => l.trim() === PSEUDOCODE_HEADING);
	if (start < 0) return { kind: "missing" };
	const body: string[] = [];
	for (let i = start + 1; i < lines.length; i++) {
		const l = lines[i];
		if (/^##\s/.test(l)) break; // 下一个同级标题
		body.push(l);
	}
	const text = body.join("\n").trim();
	if (text.length === 0) return { kind: "missing" };
	// N/A 形态：开头就是 N/A（允许全宽冒号、半角冒号、空格分隔）
	const na = text.match(/^N\/A\s*[：:]?\s*([\s\S]*)$/i);
	if (na) {
		const reason = (na[1] ?? "").replace(/^[\s·\-—]+/, "").trim();
		return reason.length >= 1 ? { kind: "ok" } : { kind: "na-empty" };
	}
	return { kind: "ok" };
}

/**
 * 原型产出物依赖链（ISS-02 D2）：只对 `ui-impact: major` 强制，判的是「文件在不在」——
 * 不靠 agent 申报阶段（实测 38:0：stage marker 从未被写，判定形同虚设）。
 *
 * L-1 design.md 伪代码 → L0 ui-design.md 八节（由 evaluateUiContract 保证：八节齐全才 pass，
 *   故本函数不再重复查）→ L1 ui-prototype/skeleton/ → L2 ui-prototype/index.html →
 * L3 ui-prototype/fixture.json
 *
 * 出口：ui-design.md 写 `<!-- ui-skip: skeleton(理由) -->` / `<!-- ui-skip: data(理由) -->`
 * 且理由非空，可跳过对应环节（显式留痕，不静默）。
 *
 * 返回 null = 允许写入；字符串 = 阻断理由。
 */
export function checkPrototypeChain(
	input: UiContractInput,
	relPathFromChangeRoot: string,
): string | null {
	const declared = parseUiImpactDeclaration(input.proposalText);
	if (declared !== "major") return null; // minor/none 不强制骨架链

	const p = relPathFromChangeRoot.replaceAll("\\", "/").replace(/^\.\//, "");
	if (p !== "ui-prototype" && !p.startsWith("ui-prototype/")) return null;

	const uiDesign = input.uiDesignText ?? "";
	const isSkeleton = p.startsWith("ui-prototype/skeleton/");

	// 第 2 环：L1 骨架先行（写非 skeleton 文件时要求 skeleton/ 已有内容）
	if (!isSkeleton && !hasSkipMarker(uiDesign, "skeleton")) {
		const hasSkeleton = input.changeDirFiles.some((f) =>
			f.startsWith("ui-prototype/skeleton/"),
		);
		if (!hasSkeleton) {
			return "原型写入被挡：缺 L1 骨架（ui-prototype/skeleton/ 至少 1 个文件）—— 先出空壳截图级的骨架，再写完整原型；确实不需要骨架时在 ui-design.md 写 `<!-- ui-skip: skeleton(理由) -->`";
		}
	}

	// 第 3 环：L2 原型先行（写 fixture 时要求 index.html 已在）
	if (p === "ui-prototype/fixture.json" && !hasSkipMarker(uiDesign, "data")) {
		const hasPrototype = input.changeDirFiles.includes("ui-prototype/index.html");
		if (!hasPrototype) {
			return "原型写入被挡：缺 L2 可点原型（ui-prototype/index.html）—— 先出交互原型再灌 fixture 数据；确实不需要时写 `<!-- ui-skip: data(理由) -->`";
		}
	}

	return null;
}

/** `<!-- ui-skip: <环>(理由) -->` 是否存在且理由非空（理由不解析，存在即豁免，风格对齐 doc-impact-excuse） */
export function hasSkipMarker(uiDesignText: string, ring: string): boolean {
	const re = new RegExp(
		`<!--\\s*ui-skip\\s*:\\s*${ring}\\s*\\(([^)]*)\\)\\s*-->`,
		"g",
	);
	for (const m of uiDesignText.matchAll(re)) {
		if ((m[1] ?? "").trim().length > 0) return true;
	}
	return false;
}

/**
 * 反向质询（design D2）：声明与内容矛盾才报告，不自动升级档位。
 * - 声明 none/minor + major 特征词命中（proposal+tasks 文本）→ mismatch
 * - 声明 none + 前端路径信号 → mismatch；ui-design.md 含显式豁免注释
 *   <!-- ui-front-path-excuse: 理由 --> 时放行（错误文案承诺的"正文说明"修复
 *   路径的机器化兑现：存在即豁免，理由不解析，风格对齐 doc-impact-excuse）
 * 返回 null = 无矛盾。词表有界（MAJOR_UI_KEYWORDS），不扩容。
 */
const FRONT_PATH_EXCUSE_RE = /<!--[\s]*ui-front-path-excuse:[^\n]*-->/;

export function scanImpactMismatch(
	declared: UiImpact,
	proposalText: string | null | undefined,
	tasksMd: string | null | undefined,
	uiDesignText?: string | null,
	/** 前端根（仓库相对）；undefined = 调用方未接线 → 内置缺省；null = 无前端侧 */
	frontendRoot?: string | null,
): string | null {
	if (declared === "major") return null;
	const corpus = `${proposalText ?? ""}\n${tasksMd ?? ""}`;
	const hits = MAJOR_UI_KEYWORDS.filter((kw) => corpus.includes(kw));
	if (hits.length > 0) {
		return `声明 ui-impact: ${declared} 但 proposal/tasks 命中 major 特征词（${hits.join("、")}）——新增页面/面板/弹窗/导航、多步流程、信息架构或布局模式变化必须声明 major；修正声明或收窄范围`;
	}
	const re = frontPathRe(
		frontendRoot === undefined ? PROJECT_PROFILE_DEFAULTS.frontendRoot : frontendRoot,
	);
	if (declared === "none" && re !== null && re.test(corpus)) {
		if (uiDesignText && FRONT_PATH_EXCUSE_RE.test(uiDesignText)) return null;
		return "声明 ui-impact: none 但 proposal/tasks 出现前端路径（front/app、front/components 等）——涉及用户可见界面请改声明 minor/major，纯工具链改动请在 ui-design.md 加 <!-- ui-front-path-excuse: 理由 --> 豁免注释说明该路径与本 change 无关";
	}
	return null;
}

// ---------------------------------------------------------------------------
// 工具动作层（test-cases.md §4.2 分支表）——extension 逐 tool_call 调用
// ---------------------------------------------------------------------------

/**
 * 合同未就绪时放行的子线程档位白名单（add-ui-prototype-editor-agent design D2）：
 * 只读档（explore/plan：无写工具；change-review：只读工具 + shell，shell 通道为既有边界）
 * + 原型编辑档（ui-design：带 edit/write，写边界由写侧门禁逐个兜住）。
 * 白名单划分依据是**档位语义**而非工具集（design D2）——change-review 带 shell，不满足
 * 「无写工具」的严格定义，但其用途限定为审查，故仍放行。
 * 取舍：显式常量而非「读档位文件的 tools 字段」动态判定——门禁热路径必须零 I/O（D2）；
 * 代价是档位改名/新增须同步本常量与 `.pi/agents/`（smoke 用例做双向漂移防护）。
 */
export const UI_DISPATCH_ALLOWED_AGENTS: readonly string[] = [
	"explore",
	"plan",
	"change-review",
	"ui-design",
];

/** 派发档位是否命中放行白名单（大小写不敏感——pi-web 档位解析本身大小写不敏感） */
export function isDispatchAllowedAgent(
	subagentType: string | null | undefined,
): boolean {
	if (typeof subagentType !== "string") return false;
	const t = subagentType.trim().toLowerCase();
	if (t.length === 0) return false;
	return UI_DISPATCH_ALLOWED_AGENTS.includes(t);
}

/** 工具动作分类（extension 侧从 event 归纳；bash 不做写盘判定，归 other） */
export type UiToolAction =
	| { kind: "agent-dispatch"; subagentType: string | null }
	| { kind: "mutation"; targetPath: string | null }
	| { kind: "other"; targetPath: null };

/** decideUiToolGate 入参 */
export interface UiToolGateInput extends UiContractInput {
	/** 当前阶段族（planning / implementation；implementation 才介入）；null = 未绑定阶段 */
	stageFamily: string | null;
	/** 绑定的 change 名；null = 未绑定 */
	boundChange: string | null;
	tool: UiToolAction;
}

/** 工具动作判定结果（allow 携带 verdict：放行侧记账需区分「合同健康放行」与 requirements/legacy 静默） */
export type UiToolDecision =
	| { action: "allow"; silent: true; verdict?: UiContractVerdict }
	| { action: "block"; reasonCode: UiReasonCode; message: string }
	| { action: "warn-legacy"; reasonCode: "ui-design-missing"; message: string }
	| { action: "dispatch-allowed"; reasonCode: "ui-dispatch-allowed"; message: string };

/**
 * 工具动作门禁（§4.2）：
 * - 非 implementation 阶段族 / 未绑定 change → allow（planning 静默）
 * - legacy schema：mutation 触及 <前端根>/** → warn-legacy（调用方每 session/change 去重一次）；其余 allow
 * - 新 schema 合同 pass → allow（健康放行零噪声）
 * - 新 schema 合同 block：
 *   · other（读/验证/bash）→ allow
 *   · mutation 且目标在当前 change 目录内（修 ui-design.md / ui-prototype/** 等规划制品）→ allow
 *   · mutation 越出当前 change 目录 → block
 *   · agent 派发：只读档与原型编辑档（UI_DISPATCH_ALLOWED_AGENTS）→ dispatch-allowed（放行并留痕，
 *     add-ui-prototype-editor-agent design D2/D3/D5）；其余（写能力档如 general-purpose）→ block
 *     （放行的是「派发」这个动作，子线程经 edit/write 工具的每次写入仍逐个过门禁——写侧边界不放宽，D4）
 * bypass 与 fail-open 由 extension 层处理（本函数不感知环境变量/异常）。
 */
export function decideUiToolGate(input: UiToolGateInput): UiToolDecision {
	// 介入条件：阶段族 == implementation（族为派生值——stage-driven-constraint-injection D2；
	// 改造前判据是档位 mode == implementation，语义等价）
	if (input.stageFamily !== "implementation" || !input.boundChange) {
		return { action: "allow", silent: true };
	}
	const tool = input.tool;
	const verdict = evaluateUiContract(input);

	if (verdict.kind === "legacy") {
		// 前端侧判定：侧根来自项目布局（externalize-project-profile D3）；前端为空 → 恒不命中。
		const frontendRoot = frontendRootOf(input);
		if (
			tool.kind === "mutation" &&
			tool.targetPath !== null &&
			frontendRoot !== null &&
			tool.targetPath.startsWith(`${frontendRoot}/`)
		) {
			const workflowSchema = workflowSchemaOf(input);
			// 推导源缺失（schema=null）与 schema 不一致的原因不同，文案分开说（均不猜、不阻断）
			const cause =
				workflowSchema === null
					? "无法从 openspec/config.yaml 推导项目 schema（推导源缺失或没 `schema:` 行）"
					: `绑定 schema 与项目工作流（${workflowSchema}）不一致`;
			return {
				action: "warn-legacy",
				reasonCode: "ui-design-missing",
				message: `「${input.boundChange}」${cause}且缺少 ui-design.md：本提示每会话仅一次，不阻断；建议迁移到新工作流 schema（补 ui-impact 声明与 ui-design.md 制品）`,
			};
		}
		return { action: "allow", silent: true, verdict };
	}

	if (verdict.kind === "pass") {
		// ISS-02：合同 OK 也要按产出物依赖链顺序写（L-1 伪代码 → L0 三节 →
		// L1 骨架 → L2 原型 → L3 数据）。只对 major 强制；判的是文件在不在，
		// 不靠 agent 申报阶段（实测 stage marker 从未被写）。
		if (tool.kind === "mutation" && tool.targetPath !== null) {
			const rel = tool.targetPath.startsWith(`openspec/changes/${input.boundChange}/`)
				? tool.targetPath.slice(`openspec/changes/${input.boundChange}/`.length)
				: null;
			const chain = rel ? checkPrototypeChain(input, rel) : null;
			if (chain) {
				return {
					action: "block",
					reasonCode: "ui-chain-out-of-order",
					message: [
						`⛔ [ui-design-gate] 「${input.boundChange}」原型产出物越级（reasonCode: ui-chain-out-of-order），本次写入已阻断。`,
						`缺失项：${chain}`,
						"顺序：design.md 伪代码 → ui-design.md 三节 → ui-prototype/skeleton/ → ui-prototype/index.html → ui-prototype/fixture.json。",
					].join("\n"),
				};
			}
		}
		return { action: "allow", silent: true, verdict };
	}

	// block 裁决 → 按工具动作分流
	if (tool.kind === "other") return { action: "allow", silent: true };
	if (tool.kind === "agent-dispatch") {
		// 只读档与原型编辑档放行（design D2/D3）：只读档（explore/plan 无写工具；change-review
		// 只读工具 + shell，shell 通道为既有边界）不产生前端实现；原型编辑档服务于
		// 「修改当前 change 的 UI 设计与原型」这一被 spec 明确允许的路径。放行的是「派发」
		// 这个动作——子线程经 edit/write 工具的每次写入仍逐个过本门禁，越出 change 目录照常阻断（D4）。
		if (isDispatchAllowedAgent(tool.subagentType)) {
			return {
				action: "dispatch-allowed",
				reasonCode: "ui-dispatch-allowed",
				message: `「${input.boundChange}」UI 设计合同未就绪：本次派发（${tool.subagentType}）属只读/原型编辑档，已放行并留痕（reasonCode: ui-dispatch-allowed）；子线程经 edit/write 工具的每次写入仍逐个过门禁，越出当前 change 目录者照常阻断（shell 类通道不在本门禁覆盖范围——既有边界）`,
			};
		}
		return {
			action: "block",
			reasonCode: verdict.reasonCode,
			message: buildBlockMessage(input.boundChange, verdict.reasonCode, verdict.detail),
		};
	}
	if (
		tool.targetPath !== null &&
		tool.targetPath.startsWith(`openspec/changes/${input.boundChange}/`)
	) {
		return { action: "allow", silent: true }; // 修当前 change 的 UI 合同/原型/规划制品
	}
	return {
		action: "block",
		reasonCode: verdict.reasonCode,
		message: buildBlockMessage(input.boundChange, verdict.reasonCode, verdict.detail),
	};
}

/** 阻断文案：change + reasonCode + 修复路径（三要素齐备；detail 已有界） */
export function buildBlockMessage(
	change: string,
	reasonCode: UiReasonCode,
	detail: string,
): string {
	return [
		`⛔ [ui-design-gate] 「${change}」UI 设计合同未就绪（reasonCode: ${reasonCode}），本次操作已阻断。`,
		`缺失项：${detail}`,
		"修复路径：切回 requirements 档完善 openspec/changes/" + change + "/ui-design.md（major 需在 ui-prototype/ 提供原型并由用户明确确认后改 ui-approval: approved）；完成前不得派发实现子线程或编辑项目代码（当前 change 目录内的修改不受限）。",
	].join("\n");
}

// ---------------------------------------------------------------------------
// 归档证据检查（task 3.5，spec-gate 调用；spec「UI 完成验收必须对照批准基线」）
// ---------------------------------------------------------------------------

/** 归档 UI 证据检查入参（验收实物对账已下放脚本，扩展只保留规划制品检查） */
export interface UiArchiveInput {
	/** change 绑定 schema；null/legacy → 不检查（旧 change 不硬阻断） */
	schema: string | null;
	/** 项目工作流 schema 名（同 UiContractInput.workflowSchema）；缺省 = 未接线 → 模块常量 */
	workflowSchema?: string | null;
	proposalText: string | null;
	uiDesignText: string | null;
	/** change 目录递归普通文件清单 */
	changeDirFiles: readonly string[];
}

/**
 * 归档证据检查——规划制品完整性项（block 级缺项清单；空数组 = 本函数通过）。
 * 验收实物对账（report.md 建账/截图/minor 指名道姓）已下放
 * `<harness.scripts.root>/ui-verification-trace.sh`（add-ui-verification-trace-gate：判定单一
 * 事实源在脚本，spec-gate 检查⑥' 与 archive-readiness 只认其退出码，扩展内不保留
 * 平行字样匹配），本函数仅保留与验收实物无关的规划制品检查：
 * - legacy schema → 空数组（不硬阻断）
 * - none：N/A 一致性（marker 与 proposal 声明一致 + N/A 节在）
 * - minor：无（映射实物全在脚本）
 * - major：approval=approved + 原型文件存在（design D1：属规划制品完整性，与验收实物是两类检查）
 * 前置的合同合法性（marker 缺失等）由 evaluateUiContract 保证——归档时若合同本身
 * 不合法也列缺项（不区分 ui-design-missing/ui-approval-pending，统一
 * ui-verification-missing 语义由调用方记账）。
 */
export function missingArchiveUiEvidence(input: UiArchiveInput): string[] {
	const workflowSchema = workflowSchemaOf(input);
	if (workflowSchema === null || input.schema !== workflowSchema) return [];
	const missing: string[] = [];

	const declared = parseUiImpactDeclaration(input.proposalText);
	if (!declared) {
		return ["proposal 缺失/非法 ui-impact 声明（归档前必须补齐）"];
	}
	if (input.uiDesignText === null) {
		return ["ui-design.md 缺失（新 schema change 归档前必须存在）"];
	}

	if (declared === "none") {
		const designImpact = parseUiImpactMarker(input.uiDesignText);
		if (designImpact !== "none") missing.push("ui-design.md 的 ui-impact 与 proposal 声明(none)不一致");
		if (!hasHeading(input.uiDesignText, NA_SECTION)) missing.push("none 档缺 `## N/A Reason` 记录节");
		return missing;
	}

	if (declared === "minor") {
		// minor 档验收映射实物对账已下放 ui-verification-trace.sh（单一事实源，
		// add-ui-verification-trace-gate）：扩展内不再保留关键词字样判定
		return missing;
	}

	// major：仅保留规划制品两项（审批 marker + 原型文件存在，design D1）；
	// 验收实物（report.md 建账/截图）由 ui-verification-trace.sh 判定
	const approval = parseUiApprovalMarker(input.uiDesignText);
	if (approval !== "approved") missing.push("major 档 ui-approval 必须为 approved（原型已获用户确认）");
	const protoRaw = parseUiPrototypeMarker(input.uiDesignText);
	if (protoRaw === null || protoRaw === "none") {
		missing.push("major 档缺 ui-prototype 引用");
	} else if (validatePrototypePath(protoRaw, input.changeDirFiles) !== null) {
		missing.push(`major 档原型文件不可用（${protoRaw}）`);
	}
	return missing;
}

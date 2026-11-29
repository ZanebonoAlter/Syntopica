/**
 * project-profile — 项目布局配置（`.pi/project.json`）读取（共享模块）
 *
 * change: externalize-project-profile（design D1/D2/D4，spec harness-project-profile）。
 *
 * 为什么抽一个共享读取点：`backend-go` / `front` 两个根目录原先各自写死在六个扩展里，
 * 换项目就得改代码，且同一事实有六份副本。缺省值 = 外置前各门禁的硬编码取值，
 * 因此「文件不存在」必须与改造前完全等价（零行为变化是本 change 的硬验收）。
 *
 * 语义要点：
 *   - repoRoot 由调用方传入。禁用 `import.meta.url` / `__dirname` 定位仓库：引擎 smoke
 *     是 esbuild bundle 后在 tests/ 目录下跑的，模块自身路径没有意义。
 *   - 任何输入都返回一份合法 profile。配置是可选增强，读坏写坏不得挡住工具调用（D2）。
 *   - 每会话每类原因只提示一次，走 policy.decision 记账——不走 steer、不阻断、不刷屏。
 *   - 可推导事实（Go module 名 / 仓库根 / openspec schema）不在此声明，出现即忽略（D4）。
 *   - 导入约束：failure-fingerprint.smoke.ts 用 `node --experimental-strip-types` 直跑
 *     failure-classify.ts → 本模块，ESM 直跑不解析无扩展名相对导入，故本模块的静态导入
 *     只允许 `node:*`；记账 helper 走守卫 require（见 loadPolicyDecision）。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve, win32 } from "node:path";

/**
 * policy-decision 延迟加载：jiti（pi 扩展加载器）与 esbuild bundle 下 require 可用，行为
 * 与静态 import 等价；strip-types ESM 直跑下 require 未定义 → null，提示旁路为 no-op
 * （该形态只有指纹归一化路径被调用，本就不产生提示）。不用动态 import()：消费方全是同步函数。
 */
let policyDecisionModule: typeof import("./policy-decision") | null | undefined;
function loadPolicyDecision(): typeof import("./policy-decision") | null {
	if (policyDecisionModule !== undefined) return policyDecisionModule;
	try {
		policyDecisionModule = require("./policy-decision");
	} catch {
		policyDecisionModule = null;
	}
	return policyDecisionModule;
}

export interface ProjectProfile {
	/** 仓库相对路径，无首尾斜杠 */
	backendRoot: string;
	/** 同上；null = 无前端侧，前端侧判定与路径归一整体跳过 */
	frontendRoot: string | null;
	/** 仓库相对前缀，已去首尾斜杠 */
	ignorePaths: string[];
	/** file = `.pi/project.json` 已读到；default = 整份派生自内置缺省 */
	source: "file" | "default";
}

const PROFILE_REL = ".pi/project.json";

/* 缺省值刻意等于外置前的硬编码值：Syntopica 无配置时的判定必须逐字节一致 */
const DEFAULT_BACKEND_ROOT = "backend-go";
const DEFAULT_FRONTEND_ROOT = "front";

/* 冻结缺省数组：对外只给全新数组，调用方改返回值不会反过来污染缺省 */
const EMPTY_IGNORE_PATHS: string[] = Object.freeze([]) as unknown as string[];

export const PROJECT_PROFILE_DEFAULTS: Readonly<ProjectProfile> = Object.freeze({
	backendRoot: DEFAULT_BACKEND_ROOT,
	frontendRoot: DEFAULT_FRONTEND_ROOT,
	ignorePaths: EMPTY_IGNORE_PATHS,
	source: "default",
});

/* ---------- 一次性提示（policy.decision 记账） ---------- */

/**
 * reasonCode 即「每类原因只提示一次」的去重粒度；target 只放键名等有界短摘要，
 * 不放配置原文（policy.decision 的 payload 禁止自由文本）。
 */
interface ProfileWarning {
	reasonCode: string;
	target?: string;
}

const warned = new Set<string>();

/**
 * 去重键只含 sessionId + reasonCode：同进程内多会话（子线程）各自该收到一次。
 * 无 sessionId 时（烟测 stub / 非真实会话）只入去重集合、不落库——session_id 是
 * policy.decision 的归因主键，塞空串会污染账本。
 * 仓库没有 `.pi` 时同样只去重不落账：记账要 `mkdir -p .pi/harness`，读配置不该替
 * 别人仓库凭空造出目录、留下副作用（配置只读，副作用只在账本已存在处发生）。
 */
function emitWarnings(
	repoRoot: string,
	sessionId: string | undefined,
	warnings: readonly ProfileWarning[],
): void {
	for (const w of warnings) {
		const key = `${sessionId ?? "global"}:${w.reasonCode}`;
		if (warned.has(key)) continue;
		warned.add(key);
		if (!sessionId) continue;
		if (!existsSync(join(repoRoot, ".pi"))) continue;
		try {
			loadPolicyDecision()?.logPolicyDecision(repoRoot, {
				sessionId,
				policy: "project-profile",
				action: "warn",
				reasonCode: w.reasonCode,
				target: w.target,
			});
		} catch {
			/* 旁路记账：账本故障不得反过来影响配置读取 */
		}
	}
}

/**
 * 其他 lib（failure-classify / edit-map）的一次性提示入口：与 loader 自身共用去重集合与
 * 落账条件（无 sessionId 只去重不落库；仓库无 `.pi` 不落库）。reasonCode 必须 kebab-case。
 */
export function warnProjectProfileOnce(
	repoRoot: string,
	sessionId: string | undefined,
	reasonCode: string,
	target?: string,
): void {
	emitWarnings(resolve(repoRoot), sessionId, [{ reasonCode, target }]);
}

/* ---------- 取值校验 ---------- */

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 校验原值，再统一成 Git、文件 IO 和账本共用的仓库相对路径。`.` 不表示可匹配的目录前缀。 */
export function normalizeRepoRelativeDir(raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	const value = raw.trim();
	if (isAbsolute(value) || win32.isAbsolute(value) || /^[A-Za-z]:/.test(value) || /[\\\0]/.test(value)) return null;
	const segments = value.split("/");
	if (segments.includes("..")) return null;
	return segments.filter((s) => s && s !== ".").join("/") || null;
}

/** 栈目录会进入 WSL 的 CMD 文本，只接受不含空白或 shell 语法的字符。 */
export function isCommandSafeStackPath(value: string): boolean {
	return value.length > 0 && !/[^\p{L}\p{M}\p{N}_.\/-]/u.test(value);
}

function normalizeStackRoot(raw: unknown): string | null {
	return typeof raw === "string" && isCommandSafeStackPath(raw)
		? normalizeRepoRelativeDir(raw)
		: null;
}

/**
 * 只允许 `stack.backend.root` / `stack.frontend.root` / `ignorePaths`。
 * 多出来的键不采纳只提示：module / schema / repoRoot 这类事实由引擎各自推导，
 * 允许声明就等于允许两份真相源漂移（D4）。
 */
const TOP_KEYS = ["stack", "ignorePaths"];
const STACK_KEYS = ["backend", "frontend"];

function collectUnknownKeys(obj: Record<string, unknown>): string[] {
	const out: string[] = [];
	for (const k of Object.keys(obj)) if (!TOP_KEYS.includes(k)) out.push(k);
	const stack = isPlainObject(obj.stack) ? obj.stack : null;
	if (!stack) return out;
	for (const k of Object.keys(stack)) if (!STACK_KEYS.includes(k)) out.push(`stack.${k}`);
	for (const side of STACK_KEYS) {
		const s = stack[side];
		if (!isPlainObject(s)) continue;
		for (const k of Object.keys(s)) if (k !== "root") out.push(`stack.${side}.${k}`);
	}
	return out;
}

/** `<side>.root` 原始值：side 缺失 → present:false；side 不是对象 → ok:false（类型不符） */
function rawSideRoot(side: unknown): {
	ok: boolean;
	present: boolean;
	value?: unknown;
} {
	if (side === undefined) return { ok: true, present: false };
	if (!isPlainObject(side)) return { ok: false, present: false };
	return { ok: true, present: "root" in side, value: side.root };
}

/* ---------- 解析 ---------- */

function defaultProfile(): ProjectProfile {
	return {
		backendRoot: PROJECT_PROFILE_DEFAULTS.backendRoot,
		frontendRoot: PROJECT_PROFILE_DEFAULTS.frontendRoot,
		ignorePaths: [],
		source: "default",
	};
}

function buildProfile(obj: Record<string, unknown>): {
	profile: ProjectProfile;
	warnings: ProfileWarning[];
} {
	const warnings: ProfileWarning[] = [];
	const profile: ProjectProfile = {
		backendRoot: DEFAULT_BACKEND_ROOT,
		frontendRoot: DEFAULT_FRONTEND_ROOT,
		ignorePaths: [],
		source: "file",
	};

	const stackRaw = obj.stack;
	if (stackRaw !== undefined && !isPlainObject(stackRaw)) {
		warnings.push({ reasonCode: "invalid-stack" });
	}
	const stack: Record<string, unknown> = isPlainObject(stackRaw) ? stackRaw : {};

	// backend 无空值语义（design D3）：显式空串 / 非字符串 / 绝对 / 含 .. 都是非法，回落缺省
	const backend = rawSideRoot(stack.backend);
	if (!backend.ok) warnings.push({ reasonCode: "invalid-backend-root" });
	else if (backend.present) {
		const root = normalizeStackRoot(backend.value);
		if (root) profile.backendRoot = root;
		else warnings.push({ reasonCode: "invalid-backend-root" });
	}

	// frontend 的 null / 空串是合法「无前端侧」：不提示、不阻断，只表示跳过前端侧
	const frontend = rawSideRoot(stack.frontend);
	if (!frontend.ok) warnings.push({ reasonCode: "invalid-frontend-root" });
	else if (frontend.present) {
		const v = frontend.value;
		if (v === null) profile.frontendRoot = null;
		else if (typeof v !== "string") warnings.push({ reasonCode: "invalid-frontend-root" });
		else if (v === "") profile.frontendRoot = null;
		else {
			const root = normalizeStackRoot(v);
			if (root) profile.frontendRoot = root;
			else warnings.push({ reasonCode: "invalid-frontend-root" });
		}
	}

	const ignoreRaw = obj.ignorePaths;
	if (ignoreRaw !== undefined) {
		if (!Array.isArray(ignoreRaw)) warnings.push({ reasonCode: "invalid-ignore-paths" });
		else {
			const out: string[] = [];
			for (const item of ignoreRaw) {
				const p = normalizeRepoRelativeDir(item);
				if (p) out.push(p);
			}
			if (out.length !== ignoreRaw.length) warnings.push({ reasonCode: "invalid-ignore-paths" });
			profile.ignorePaths = out;
		}
	}

	const unknown = collectUnknownKeys(obj);
	if (unknown.length > 0) {
		warnings.push({ reasonCode: "unknown-key", target: unknown.join(",") });
	}

	return { profile, warnings };
}

function readProfile(repoRoot: string): {
	profile: ProjectProfile;
	warnings: ProfileWarning[];
} {
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(join(repoRoot, PROFILE_REL), "utf8"));
	} catch {
		// 读失败 / JSON 非法：整份配置视同缺失（逐字段抢救只会得到半套真相）
		return { profile: defaultProfile(), warnings: [{ reasonCode: "invalid-json" }] };
	}
	if (!isPlainObject(raw)) {
		return { profile: defaultProfile(), warnings: [{ reasonCode: "invalid-json" }] };
	}
	return buildProfile(raw);
}

/* ---------- 读取入口（mtime 缓存） ---------- */

interface CacheEntry {
	/** null = 文件不存在；下次出现即视为变化重读 */
	mtimeMs: number | null;
	/** size 一并比对：粗粒度 mtime 的文件系统上同毫秒改写会漏掉 mtime 变化 */
	size: number;
	profile: ProjectProfile;
	warnings: ProfileWarning[];
}

const cache = new Map<string, CacheEntry>();

function statProfileFile(file: string): { mtimeMs: number; size: number } | null {
	try {
		const st = statSync(file);
		return { mtimeMs: st.mtimeMs, size: st.size };
	} catch {
		return null;
	}
}

/** 返回值与缓存隔离：调用方改 ignorePaths 不会污染后续会话 */
function cloneProfile(p: ProjectProfile): ProjectProfile {
	return {
		backendRoot: p.backendRoot,
		frontendRoot: p.frontendRoot,
		ignorePaths: [...p.ignorePaths],
		source: p.source,
	};
}

/* ---------- 仓库根解析（给只有 cwd 的 lib 用；quality-gate 有自己的 pi.exec 实现） ---------- */

const repoRootCache = new Map<string, string>();

/**
 * git toplevel，失败（非 git 仓库 / git 不可用 / 超时）回退 cwd。按解析后的 cwd 缓存，
 * 失败结果同样缓存——同一进程内 cwd 对应的仓库根不会变，换 cwd 才重新解析。
 * 同步实现：消费方（normalizeDiagFingerprint / isToolManagedPath）是同步纯函数入口。
 */
export function resolveRepoRoot(cwd: string = process.cwd()): string {
	const key = resolve(cwd);
	const hit = repoRootCache.get(key);
	if (hit !== undefined) return hit;
	let root = key;
	try {
		const r = spawnSync("git", ["rev-parse", "--show-toplevel"], {
			cwd: key,
			encoding: "utf8",
			timeout: 10_000,
		});
		if (r.status === 0 && r.stdout.trim()) root = r.stdout.trim();
	} catch {
		/* git 不可用：回退 cwd */
	}
	repoRootCache.set(key, root);
	return root;
}

export function getProjectProfile(
	repoRoot: string,
	sessionId?: string,
): ProjectProfile {
	try {
		const root = resolve(repoRoot);
		const stat = statProfileFile(join(root, PROFILE_REL));
		const cached = cache.get(root);
		if (
			cached &&
			cached.mtimeMs === (stat?.mtimeMs ?? null) &&
			cached.size === (stat?.size ?? 0)
		) {
			// 命中也要补提示：同一进程里后开的会话没在解析时经过这里
			emitWarnings(root, sessionId, cached.warnings);
			return cloneProfile(cached.profile);
		}
		let read: { profile: ProjectProfile; warnings: ProfileWarning[] };
		if (stat) read = readProfile(root);
		else read = { profile: defaultProfile(), warnings: [{ reasonCode: "missing-file" }] };
		cache.set(root, {
			mtimeMs: stat?.mtimeMs ?? null,
			size: stat?.size ?? 0,
			profile: read.profile,
			warnings: read.warnings,
		});
		emitWarnings(root, sessionId, read.warnings);
		return cloneProfile(read.profile);
	} catch {
		// 兜底：配置读取的任何意外都不得挡住工具调用（D2「不抛异常」）
		return defaultProfile();
	}
}

/**
 * smoke / 测试用：清缓存让下次调用重新 stat。
 * 传 repoRoot 只清该仓库的缓存（提示去重仍按会话保留，换 sessionId 即可观察重放）。
 */
export function resetProjectProfileCache(repoRoot?: string): void {
	if (repoRoot === undefined) {
		cache.clear();
		repoRootCache.clear();
		warned.clear();
		return;
	}
	cache.delete(resolve(repoRoot));
}

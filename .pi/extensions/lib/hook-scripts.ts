/**
 * hook-scripts — 钩子脚本路径解析 / 存在性预检 / 命令模板渲染（externalize-harness-hooks design D2 / D3）
 *
 * 职责：把 `.pi/project.json` 的 `harness.scripts`（lib/project-profile 已校验求值）落到「钩子名 → 绝对路径 +
 * 执行 cwd」，并把 `harness.commands` 模板渲染成可直接复制执行的命令行。纯函数：不执行进程、不读配置、不落账；
 * 存在性与真实路径检查可注入，smoke 不触盘即可覆盖路径分支。
 *
 * 解析顺序固定（spec harness-hook-resolution「脚本基准根与解析顺序」）：
 *   1. 基准根：from==="package" → 包根 packageRoot()（从本模块自身位置推导；jiti 下 import.meta.url 是真实 file URL，
 *      esbuild --format=cjs 产物里 import.meta 为空对象 → 退 __filename；两者皆不可得 → null，此时返回
 *      package-root-unavailable，MUST NOT 从 cwd 猜）。from==="repo" → 仓库根（调用方给的 repoRoot，通常来自
 *      resolveRepoRoot(cwd)）。包根 ≠ 仓库根：project-profile.ts 禁止用 import.meta.url 定位**仓库**，这里只定位**包**。
 *   2. overrides[name] 覆盖 {script, from}（script 已含从其基准根起的完整路径，不再追加 root）；
 *      无覆盖 = {script: name, from: cfg.from} + cfg.root
 *   3. 拼合前逐段校验（normalizeGateDir：非绝对、无 ..、无空白 / shell 元字符；钩子名另须为纯文件名），
 *      不靠规范化把非法输入洗成合法
 *   4. from==="package" 的路径（含符号链接的实际目标）必须仍在包根内；同名前缀的相邻目录不算
 *   5. 预检必须找到文件；缺失返回 missing-script，MUST NOT 启动脚本或猜另一处路径
 *   成功返回 { path（绝对）, cwd（= 仓库根） }；调用方执行 MUST 显式传 cwd（pi.exec 支持 cwd、不支持 env）。
 *
 * 失败语义由调用方决定（design D3）：spec-gate（归档门禁）fail-CLOSED，selector（门禁命令）fail-OPEN。
 * 本模块只返回结构化结果与可读描述，不替任何一方处置。
 *
 * 导入约束：零第三方依赖；校验与类型来自 ./project-profile.ts（带扩展名，strip-types 直跑可解析）。
 */
import { realpathSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
	DEFAULT_HARNESS_COMMANDS,
	isCommandSafeStackPath,
	normalizeGateDir,
	resolveRepoRoot,
	type HarnessCommandKey,
	type HarnessScriptsSpec,
	type HookScriptFrom,
	type ProjectProfile,
} from "./project-profile.ts";

export type HookScriptResolveErrorCode =
	| "invalid-script"
	| "escapes-package"
	| "missing-script"
	| "package-root-unavailable";

export interface HookScriptOk {
	ok: true;
	/** 绝对路径（repo 来源在仓库内；package 来源在包内） */
	path: string;
	/** 执行 cwd = 仓库根（即使脚本来自包） */
	cwd: string;
}

export interface HookScriptErr {
	ok: false;
	code: HookScriptResolveErrorCode;
	/** 出错钩子的相对路径（钩子名 / 覆盖 script / selector script），供告警点名的有界短摘要 */
	script: string;
	/** 已拼出的绝对路径（invalid-script / package-root-unavailable 时尚未拼出，省略） */
	path?: string;
}

export type HookScriptResolveResult = HookScriptOk | HookScriptErr;

export interface HookScriptBases {
	/** 调用所在仓库根（绝对）；成功结果的 cwd */
	repoRoot: string;
	/** 扩展包根（绝对，无尾斜杠）；null = 当前形态推导不到 */
	packageRoot: string | null;
}

/** 一次解析的输入：钩子名 + 相对路径 + 来源 + 可选的默认根目录（覆盖项 / selector 不带根目录） */
export interface HookEntry {
	/** 钩子名（纯文件名）或出错时点名的脚本相对路径 */
	name: string;
	/** 相对基准根的完整路径，或在 rootDir 非空时相对于 rootDir */
	script: string;
	from: HookScriptFrom;
	/** 缺省根目录（相对基准根）；null = 不追加（覆盖项 / selector） */
	rootDir: string | null;
}

export type ExistsFn = (path: string) => boolean;
type RealpathFn = (path: string) => string;

/** 钩子名 = 纯文件名：字母数字开头，无路径分隔符、空白与 shell 元字符 */
const HOOK_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** `<域>` 也可作为 constraint-digest 的域槽；未提供域时仍保留示例原文。 */
const SLOT_RE = /\{([A-Za-z0-9_]+)\}|<域>/g;

let cachedPackageRoot: string | null | undefined;

/**
 * 包根 = 本模块（lib/hook-scripts.ts）所在目录的上一级，与 cwd 无关。
 *   - jiti：import.meta.url 为真实 file URL（jiti 以 __filename 合成）
 *   - esbuild --format=cjs：import.meta 为空对象 → 退 __filename（产物与 lib/ 同为包根的直接子目录，上一级仍是包根）
 *   - 两者皆不可得 → null；调用方对 from:"package" 返回 package-root-unavailable，不猜
 */
export function packageRoot(): string | null {
	if (cachedPackageRoot !== undefined) return cachedPackageRoot;
	let root: string | null = null;
	const url = import.meta.url;
	if (typeof url === "string" && url.length > 0) {
		try {
			root = resolve(fileURLToPath(new URL("..", url)));
		} catch {
			root = null;
		}
	}
	if (root === null && typeof __filename === "string" && __filename.length > 0) {
		root = resolve(__filename, "../..");
	}
	cachedPackageRoot = root;
	return root;
}

/** 给了 repoRoot 就不跑 git；预检依赖可注入供 smoke */
export interface ResolveHookScriptOptions {
	cwd?: string;
	repoRoot?: string;
	profile: ProjectProfile;
	packageRoot?: string | null;
	exists?: ExistsFn;
	realpath?: RealpathFn;
}

/** D2 第 2 步：钩子名 → 解析输入（覆盖查找；无覆盖 = 名字本身 + 缺省根目录）。纯函数。 */
export function hookEntryFor(name: string, cfg: HarnessScriptsSpec): HookEntry {
	if (Object.hasOwn(cfg.overrides, name)) {
		const ov = cfg.overrides[name];
		return { name, script: ov.script, from: ov.from, rootDir: null };
	}
	return { name, script: name, from: cfg.from, rootDir: cfg.root };
}

/** 相对路径段：normalizeGateDir 口径且非空（`.` / `./` 指向目录本身，不是脚本） */
function normalizeScriptRel(raw: unknown): string | null {
	const v = normalizeGateDir(raw);
	return v === null || v === "" ? null : v;
}

/** `path` 是否在 `root` 目录内；同名前缀的相邻目录不算 */
function isInsideDir(root: string, path: string): boolean {
	const r = root.endsWith(sep) ? root : `${root}${sep}`;
	return path.startsWith(r);
}

/** D2 第 1 / 3 / 4 步：选基准根 → 校验并拼合 → 包根逃逸拒绝。不查盘。 */
export function resolveHookScriptPath(entry: HookEntry, bases: HookScriptBases): HookScriptResolveResult {
	const fail = (code: HookScriptResolveErrorCode, path?: string): HookScriptErr => ({
		ok: false,
		code,
		script: entry.script,
		...(path === undefined ? {} : { path }),
	});
	if (entry.from !== "repo" && entry.from !== "package") return fail("invalid-script");
	const base = entry.from === "package" ? bases.packageRoot : bases.repoRoot;
	const rootRel = entry.rootDir === null ? "" : normalizeGateDir(entry.rootDir);
	const scriptRel = normalizeScriptRel(entry.script);
	if (rootRel === null || scriptRel === null) return fail("invalid-script");
	if (base === null) return fail("package-root-unavailable");
	const rel = join(rootRel, scriptRel);
	const path = join(base, rel);
	if (entry.from === "package" && !isInsideDir(base, path)) return fail("escapes-package", path);
	return { ok: true, path, cwd: bases.repoRoot };
}

function scriptFileExists(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/** 路径校验通过后，包脚本先校验真实位置，再预检是否为文件。 */
export function precheckHookScript(
	entry: HookEntry,
	bases: HookScriptBases,
	exists: ExistsFn = scriptFileExists,
	realpath: RealpathFn = realpathSync,
): HookScriptResolveResult {
	const r = resolveHookScriptPath(entry, bases);
	if (!r.ok) return r;
	const missing: HookScriptErr = { ok: false, code: "missing-script", script: entry.script, path: r.path };
	let path = r.path;
	if (entry.from === "package" && bases.packageRoot !== null) {
		try {
			const root = realpath(bases.packageRoot);
			path = realpath(r.path);
			if (!isInsideDir(root, path)) return { ok: false, code: "escapes-package", script: entry.script, path };
		} catch {
			return missing; // 真实位置不可确认，不启动包脚本
		}
	}
	return exists(path) ? { ...r, path } : missing;
}

/** 便捷入口（design D2 签名）：profile.harness.scripts + cwd → 仓库根 / 包根 → 解析 + 预检。钩子名须为纯文件名。 */
export function resolveHookScript(name: string, opts: ResolveHookScriptOptions): HookScriptResolveResult {
	if (!HOOK_NAME_RE.test(name)) {
		return { ok: false, code: "invalid-script", script: name };
	}
	const repoRoot = opts.repoRoot ?? resolveRepoRoot(opts.cwd ?? process.cwd());
	const entry = hookEntryFor(name, opts.profile.harness.scripts);
	const pkgRoot = entry.from === "package" && opts.packageRoot === undefined ? packageRoot() : opts.packageRoot ?? null;
	return precheckHookScript(entry, { repoRoot, packageRoot: pkgRoot }, opts.exists, opts.realpath);
}

/** 解析失败的中文描述（归档门禁 / 选择器告警共用；点名脚本与出错路径，不含修复建议——建议由调用方按语义给） */
export function describeHookScriptError(err: HookScriptErr): string {
	switch (err.code) {
		case "invalid-script":
			return `脚本路径非法（非相对路径 / 含 .. / 含空白或 shell 元字符）：${err.script}`;
		case "escapes-package":
			return `脚本逃出扩展包根：${err.path ?? err.script}`;
		case "missing-script":
			return `脚本缺失：${err.path ?? err.script}`;
		case "package-root-unavailable":
			return `扩展包根推导不到（from:"package" 需要 import.meta.url 或 __filename）：${err.script}`;
	}
}

/* ---------- 命令模板 ---------- */

/** `{scripts}` 指向对应脚本的目录（含覆盖项）：repo 用相对路径，package 用包根下的绝对路径。 */
export function scriptsDirOf(cfg: HarnessScriptsSpec, pkgRoot: string | null = packageRoot(), name?: string): string {
	const entry = name === undefined ? null : hookEntryFor(name, cfg);
	const dir = entry?.rootDir === null ? dirname(entry.script) : cfg.root;
	return (entry?.from ?? cfg.from) === "package" && pkgRoot !== null ? join(pkgRoot, dir) : dir;
}

const COMMAND_HOOKS: Partial<Record<HarnessCommandKey, string>> = {
	"archive-readiness": "archive-readiness.sh",
	"concurrency-status": "concurrency-status.sh",
	"constraint-digest": "constraint-digest.sh",
	"test-patrol-register": "test-patrol.sh",
	"test-patrol-report": "test-patrol.sh",
	"router-discipline": "router-discipline.sh",
};

function shellDir(dir: string): string {
	if (dir.startsWith("-")) return `./${dir}`;
	return isCommandSafeStackPath(dir) ? dir : `'${dir.replaceAll("'", "'\\''")}'`;
}

/** 单遍占位符替换：`{scripts}` 由本模块填；其余 `{name}` 取 vars；未提供的槽位原样保留（不做二次扫描，值里的 `{x}` 不会再被替换） */
export function fillCommandVars(template: string, vars: Record<string, string>, scripts: string): string {
	return template.replace(SLOT_RE, (m, slot: string | undefined) => {
		const key = slot ?? "domain";
		if (key === "scripts") return scripts;
		return Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : m;
	});
}

/**
 * 渲染 `harness.commands[key]`：取模板（该键缺失 → 内置缺省）→ `{scripts}` = 解析出的脚本目录 → 其余 `{name}` 取 vars。
 * 键既不在配置也不在内置缺省 → RangeError（调用方键为编译期常量，运行期不可达）。
 */
export function renderCommand(
	profile: ProjectProfile,
	key: HarnessCommandKey,
	vars: Record<string, string> = {},
	opts: { packageRoot?: string | null } = {},
): string {
	const tpl = profile.harness.commands[key] ?? DEFAULT_HARNESS_COMMANDS[key];
	if (tpl === undefined) throw new RangeError(`renderCommand：未知命令模板键 ${key}`);
	const pkgRoot = opts.packageRoot === undefined ? packageRoot() : opts.packageRoot;
	const dir = scriptsDirOf(profile.harness.scripts, pkgRoot, COMMAND_HOOKS[key]);
	return fillCommandVars(tpl, vars, shellDir(dir));
}

/** 模板本身的 `{scripts}` 已解析、其余槽位原样保留的形态（给需要自行按场景填槽的纯函数调用方，如 lib/stage 的 digestHow） */
export function renderCommandTemplate(
	profile: ProjectProfile,
	key: HarnessCommandKey,
	opts: { packageRoot?: string | null } = {},
): string {
	return renderCommand(profile, key, {}, opts);
}

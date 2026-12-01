/**
 * gate-commands — 配置化门禁命令集的运行时纯函数（externalize-toolchain-commands design D3 / D4 / D5）
 *
 * 职责：把 lib/project-profile 求值出的合法命令集（GateCommandSet）落到「触发匹配 / 工具链探测 /
 * 组装 spawn / 选择器协议解析」。不执行任何进程、不读配置、不落账——执行（pi.exec）、预算计时、
 * selector target 的逐条 bash -c 与粘性 / 归属由 quality-gate 接线（tasks 2.1 / 2.3）。
 * PATH 探测只做 accessSync，不执行探针：pi.exec 底层 spawn 的 ENOENT 被转成 code 1，
 * 与「可执行文件存在但返回非零」在返回值上不可区分（harden-gate-native-toolchain D1）。
 *
 * 执行通道约束（design D4 修订）：pi 的 exec 只有 {cwd, shell:false}——没有 env、没有
 * windowsVerbatimArguments。因此 SpawnSpec 只有 {file, args, cwd, timeoutMs}：
 *   - 环境变量：直接参数形态以 coreutils `env K=V … <argv>` 前缀施加；cmd.exe 形态以 `set K=V &&` 施加
 *   - cmd.exe：命令以独立参数传入（/d /c cd /d <cwd> && set K=V && <file> <arg…> 各一项，任何一项不含引号），
 *     含空格的项由执行通道（node spawn）自行加引号，恰好是 cmd 认的形态；不得拼成带内层引号的单串
 *
 * 平台 × 文件类型矩阵（用户 2026-11-30 拍板：Windows 原生与 WSL interop 两种跑法都做，不设模式开关）：
 *   - native（解析到本平台可执行文件，任意平台）      → 直接参数：file = argv[0]；cwd 走 exec 选项
 *   - win32 + .exe / .com + 侧 env 为空              → 直接参数：file = 解析到的绝对路径，cwd 走 exec 选项
 *   - win32 + .cmd / .bat（pnpm / mvn 等批处理垫片）  → cmd.exe /d /c + `cd /d <cwd>`（cwd 选项 = 目标 cwd）
 *   - win32 任意类型 + 侧 env 非空                   → 同上（env 经 set 注入）
 *   - 非 win32 + interop（WSL，cmd.exe 可达）+ 任意 Windows 文件类型
 *                                                    → cmd.exe /d /c + `cd /d <winPath(cwd)>`（cwd 选项 = 仓库根，WSL 路径）
 *     （沿用 legacy 对 go.exe 的做法，不经 binfmt 直调 .exe——cmd.exe 的 cwd 不在 /mnt 下会静默回落到 C:\Windows，
 *       故用 cd /d；Linux 环境变量不跨 interop 边界，侧 env 以 set 注入）
 *   - interop 下 cwd / file 不在 /mnt/<盘符>/ 下 → rejected interop-path
 *   - 任何平台执行前都先解析 argv[0]（resolveArgv0）：裸名走 PATH（非 win32 先找同名文件、找不到且 cmd.exe 可达再按 PATHEXT；
 *     win32 按 PATHEXT），带路径分隔符的（./mvnw、scripts/x.sh）以 spawn cwd 为基准、存在且可执行才算；解析不到 →
 *     rejected not-found（调用方按环境故障处理：不执行、不落账、不计粘性、提示一次，spec「可执行文件解析失败按环境故障」）。
 *     非 win32 无 interop 时没有 cmd.exe 可用，解析到的只能是本平台可执行文件 → 直接参数
 *
 * 拼入 cmd.exe 的每一项（cwdArg / env 的 K=V / fileArg / 每个参数）做保守校验：含 " ^ & | < > % ! ( ) 或换行
 * → rejected cmd-metachar（调用方提示一次并跳过，不执行）。路径拼接按目标平台（win32 用 path.win32），
 * 产出形状与宿主无关（smoke 在 Linux 上断言 win32 形状）；存在性检查只用宿主认识的路径形态。
 *
 * 导入约束：零第三方依赖；类型与目录校验来自 ./project-profile.ts（带扩展名，strip-types 直跑可解析）。
 */
import { accessSync, constants } from "node:fs";
import { delimiter, extname, join, posix, resolve, win32 } from "node:path";
import { describeHookScriptError, packageRoot, precheckHookScript } from "./hook-scripts.ts";
import {
	GATE_COMMAND_TIMEOUT_DEFAULT_MS,
	normalizeGateDir,
	type GateSelectorSpec,
	type GateShortCircuitSpec,
	type GateTriggerSpec,
} from "./project-profile.ts";

export type GatePlatform = NodeJS.Platform;

/** 解析到的文件类型：native = 本平台可执行文件；其余为 Windows 可执行 / 批处理（PATHEXT） */
export type ExeKind = "native" | "exe" | "com" | "cmd" | "bat";

export interface ResolvedExe {
	/** 绝对路径（按目标平台拼接；native = PATH 目录 join 文件名） */
	file: string;
	kind: ExeKind;
}

export interface ResolveOptions {
	/** 缺省 process.platform */
	platform?: GatePlatform;
	/** 非 win32 且 cmd.exe 可达（WSL interop）。缺省：非 win32 时按 cmdExeReachable 推导 */
	interop?: boolean;
	/** PATH 覆盖（smoke 用）；缺省 process.env.PATH */
	path?: string | null;
	/** PATHEXT 覆盖（smoke 用）；缺省 process.env.PATHEXT，再缺省 .COM;.EXE;.BAT;.CMD */
	pathext?: string | null;
}

/* ---------- 目标平台路径形态 ---------- */

/** 路径拼接按目标平台选库：产出形状与宿主无关（smoke 在 Linux 上断言 win32 形状） */
const pathlibOf = (platform: GatePlatform) => (platform === "win32" ? win32 : posix);

/** 目标平台形状 → 宿主形状：存在性 / 可执行性检查只能 stat 宿主认识的路径；同平台原样 */
function toHostPath(p: string, platform: GatePlatform): string {
	if (platform === process.platform) return p;
	return platform === "win32" ? p.replace(/\\/g, "/") : p.replace(/\//g, "\\");
}

/** 目标平台形状的绝对路径（仓库根 / cwd 拼接用；空段被 resolve 忽略） */
function targetResolve(platform: GatePlatform, ...parts: string[]): string {
	return pathlibOf(platform).resolve(...parts);
}

/* ---------- PATH / PATHEXT ---------- */

const DEFAULT_PATHEXT = [".com", ".exe", ".bat", ".cmd"];
const PATHEXT_KIND: Readonly<Record<string, ExeKind>> = {
	".exe": "exe",
	".com": "com",
	".cmd": "cmd",
	".bat": "bat",
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function pathOf(opts: ResolveOptions): string {
	return opts.path !== undefined && opts.path !== null ? opts.path : (process.env.PATH ?? "");
}

/** PATHEXT → 小写扩展名列表（只认四种可执行类型，按 PATHEXT 原序；无效 / 缺省 → .COM;.EXE;.BAT;.CMD） */
function pathextOf(opts: ResolveOptions): string[] {
	const raw =
		opts.pathext !== undefined && opts.pathext !== null ? opts.pathext : (process.env.PATHEXT ?? "");
	const out: string[] = [];
	for (const e of raw.split(";")) {
		const x = e.trim().toLowerCase();
		if (x in PATHEXT_KIND && !out.includes(x)) out.push(x);
	}
	return out.length > 0 ? out : [...DEFAULT_PATHEXT];
}

function dirsOf(pathEnv: string, platform: GatePlatform): string[] {
	return pathEnv
		.split(platform === "win32" ? ";" : delimiter)
		.map((d) => d.replace(/^"(.*)"$/, "$1"));
}

function exists(file: string): boolean {
	try {
		accessSync(file, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

function executable(file: string): boolean {
	try {
		accessSync(file, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

function interopOf(opts: ResolveOptions, platform: GatePlatform): boolean {
	if (opts.interop !== undefined) return opts.interop;
	return platform !== "win32" && cmdExeReachable({ platform, path: opts.path });
}

/* ---------- 可执行文件解析 / 探测 ---------- */

/**
 * 与 quality-gate 现有 exeReachable 同语义：PATH 各目录下同名文件可访问（X_OK 扫描）。
 * 不展开 PATHEXT、不考虑 interop——legacy 平台身份判定切换到本函数时行为逐字节一致。
 */
export function exeReachable(name: string, opts: ResolveOptions = {}): boolean {
	const platform = opts.platform ?? process.platform;
	for (const dir of dirsOf(pathOf(opts), platform)) {
		if (!dir) continue;
		try {
			accessSync(join(dir, name), constants.X_OK);
			return true;
		} catch {
			/* 该目录下没有，继续找 */
		}
	}
	return false;
}

/** cmd.exe 是否可达（interop 身份判定的唯一依据）：Windows 恒真；否则 PATH 上 cmd.exe / cmd 可访问 */
export function cmdExeReachable(opts: ResolveOptions = {}): boolean {
	const platform = opts.platform ?? process.platform;
	if (platform === "win32") return true;
	return exeReachable("cmd.exe", opts) || exeReachable("cmd", opts);
}

/**
 * Windows PATHEXT 查找：裸文件名 × PATH 目录 × 扩展名；名字本身已带 PATHEXT 扩展名时先试精确名。
 * 上报路径按目标平台拼接（形状与宿主无关），存在性检查用宿主形状。
 */
function resolveWindows(
	name: string,
	dirs: readonly string[],
	exts: readonly string[],
	platform: GatePlatform,
): ResolvedExe | null {
	if (!name || /[\\/]/.test(name) || posix.isAbsolute(name) || win32.isAbsolute(name)) return null;
	const joinP = pathlibOf(platform).join;
	const probe = (file: string, kind: ExeKind): ResolvedExe | null =>
		exists(toHostPath(file, platform)) ? { file, kind } : null;
	const lower = name.toLowerCase();
	const exact = exts.find((e) => lower.endsWith(e)) ?? null;
	for (const dir of dirs) {
		if (!dir) continue;
		if (exact) {
			const hit = probe(joinP(dir, name), PATHEXT_KIND[exact]);
			if (hit) return hit;
		}
		for (const ext of exts) {
			const hit = probe(joinP(dir, `${name}${ext}`), PATHEXT_KIND[ext]);
			if (hit) return hit;
		}
	}
	return null;
}

/**
 * 带路径分隔符的 argv[0]（如 ./mvnw、tools/bin/x.exe）：相对路径以 spawn cwd 为基准；存在才算。
 * 存在性检查用宿主形状，上报用目标平台形状。
 */
function resolveDirectPath(p: string, cwd: string, platform: GatePlatform): ResolvedExe | null {
	if (!/[\\/]/.test(p)) return null;
	const slash = p.replace(/\\/g, "/");
	const absolute = posix.isAbsolute(slash) || win32.isAbsolute(p);
	const hostAbs = absolute ? toHostPath(slash, platform) : resolve(toHostPath(cwd, platform), slash);
	const ext = extname(slash).toLowerCase();
	const report = absolute ? slash : pathlibOf(platform).join(cwd, slash);
	const file = platform === "win32" ? report.replace(/\//g, "\\") : report;
	if (ext in PATHEXT_KIND) return exists(hostAbs) ? { file, kind: PATHEXT_KIND[ext] } : null;
	if (platform !== "win32" && executable(hostAbs)) return { file, kind: "native" };
	return null;
}

/**
 * 可执行文件名 → 绝对路径 + 文件类型（纯探测，不执行）。
 *   - win32：只按 PATHEXT 找（Windows 没有「无扩展名可执行文件」）
 *   - 非 win32：先按同名文件找（native）；找不到且 interop 再按 PATHEXT 找
 *   - 只认裸文件名；带路径的 argv[0] 由 buildSpawn 经 resolveDirectPath 处理
 */
export function resolveExecutable(name: string, opts: ResolveOptions = {}): ResolvedExe | null {
	const platform = opts.platform ?? process.platform;
	const dirs = dirsOf(pathOf(opts), platform);
	if (platform === "win32") return resolveWindows(name, dirs, pathextOf(opts), platform);
	for (const dir of dirs) {
		if (!dir) continue;
		const file = posix.join(dir, name);
		if (executable(toHostPath(file, platform))) return { file, kind: "native" };
	}
	if (interopOf(opts, platform)) return resolveWindows(name, dirs, pathextOf(opts), platform);
	return null;
}

export interface CheckRequiresResult {
	/** 不可达的可执行文件名（按声明顺序） */
	missing: string[];
	/** 每个名字的解析结果；找不到为 null。spawn 必须复用同一份（探测与执行解析一致） */
	resolved: Record<string, ResolvedExe | null>;
}

/** 该侧 `requires` 逐个做文件可达性检查（design D4：任一不可达整侧 fail-open，由调用方决定） */
export function checkRequires(names: readonly string[], opts: ResolveOptions = {}): CheckRequiresResult {
	const resolved: Record<string, ResolvedExe | null> = Object.create(null);
	for (const name of names) resolved[name] = resolveExecutable(name, opts);
	const missing = names.filter((n) => !resolved[n]);
	return { missing, resolved };
}

/**
 * argv[0] 执行前解析（spec「配置化路径的执行」：执行前 MUST 先解析 argv[0]，失败按环境故障处理）：
 *   - 裸文件名：PATH（win32 按 PATHEXT；非 win32 先找同名文件，找不到且 interop 再按 PATHEXT）；
 *     requires 里已解析过的名字直接复用那份结果（探测与执行解析一致）
 *   - 带路径分隔符（./mvnw、scripts/x.sh）：以 spawn cwd（绝对路径）为基准，文件存在且可执行才算
 *   - 非 win32 无 interop：没有 cmd.exe，解析到 Windows 可执行 / 批处理类型视同不可达（D4 表「不可达（无 interop 时）」）
 * 返回 null = 不可达。buildSpawn 与调用方的预检共用，避免两处各解析一次得出不同结论。
 */
export function resolveArgv0(argv0: string, cwd: string, opts: SpawnOptions): ResolvedExe | null {
	if (!argv0) return null;
	const platform = opts.platform ?? process.platform;
	const exe =
		opts.resolved?.[argv0] ?? resolveExecutable(argv0, opts) ?? resolveDirectPath(argv0, cwd, platform);
	if (exe !== null && platform !== "win32" && !interopOf(opts, platform) && exe.kind !== "native") return null;
	return exe;
}

/* ---------- spawn 组装 ---------- */

export interface SpawnInput {
	argv: readonly string[];
	/** 仓库相对工作目录；null / undefined = sideRoot */
	cwd?: string | null;
	/** null / undefined = GATE_COMMAND_TIMEOUT_DEFAULT_MS（120000） */
	timeoutMs?: number | null;
}

export interface SpawnOptions extends ResolveOptions {
	repoRoot: string;
	/** 侧根（仓库相对）；input.cwd 缺省时的工作目录。仅在该侧 root 非 null 时由调用方构造 */
	sideRoot: string;
	/** 该侧 env：直接参数形态经 `env K=V` 前缀施加，cmd.exe 形态经 `set K=V &&` 施加（执行通道无 env 选项，D4） */
	env?: Record<string, string> | null;
	/** checkRequires 的解析结果（探测与执行用同一解析，避免不一致） */
	resolved?: Readonly<Record<string, ResolvedExe | null>> | null;
}

/** 执行参数及实际路由；host 仅在经 cmd.exe 执行时有意义。 */
export interface SpawnSpec {
	/** argv[0]（native）/ 解析到的绝对路径（win32 .exe / .com）/ `env` / `cmd.exe` / `bash` */
	file: string;
	/** 独立参数：任何一项不含引号，含空格的项由执行通道加引号 */
	args: string[];
	/** 绝对工作目录 = <repoRoot>/<cwd ?? sideRoot>（按目标平台拼接）；interop 的 cmd.exe 形态为仓库根（WSL 路径），目标 cwd 经 cd /d 设置 */
	cwd: string;
	timeoutMs: number;
	route: { kind: "direct" | "cmd"; host: "native" | "interop" };
}

export type SpawnRejection =
	| { rejected: "not-found" }
	| { rejected: "cmd-metachar"; arg: string }
	| { rejected: "interop-path"; path: string };

/** 拼入 cmd.exe 的项的保守校验（design D4）：含任一元字符或换行 → 拒绝该命令，不执行 */
const CMD_META_RE = /["^&|<>%!()\r\n]/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * 配置化命令 → spawn（design D4）：按「argv[0] 在 PATH 上解析到的文件类型 × 运行平台」选执行方式，
 * 平台 × 文件类型矩阵见文件头。cwd = <repoRoot>/<cwd ?? sideRoot>（按目标平台拼接），超时取 timeoutMs。
 * 返回 rejected 时调用方提示一次并跳过该命令，不执行（not-found 按环境故障处理，其余按配置 / 路径拒绝）。
 */
export function buildSpawn(input: SpawnInput, opts: SpawnOptions): SpawnSpec | SpawnRejection {
	const platform = opts.platform ?? process.platform;
	const argv = Array.isArray(input?.argv) ? input.argv : [];
	const argv0 = typeof argv[0] === "string" ? argv[0] : "";
	const rest = argv.slice(1);
	const cwd = targetResolve(platform, opts.repoRoot, input?.cwd ?? opts.sideRoot);
	const timeoutMs = input?.timeoutMs ?? GATE_COMMAND_TIMEOUT_DEFAULT_MS;
	if (!argv0) return { rejected: "not-found" };
	const envEntries = Object.entries(opts.env ?? {});
	// 环境变量不依赖执行通道 env 选项（D4）：直接参数形态以 coreutils env 前缀施加
	const direct = (file: string): SpawnSpec => ({
		...(envEntries.length === 0
			? { file, args: rest }
			: { file: "env", args: [...envEntries.map(([k, v]) => `${k}=${v}`), file, ...rest] }),
		cwd,
		timeoutMs,
		route: { kind: "direct", host: "native" },
	});
	// 执行前解析 argv[0]（任何平台；非 win32 无 interop 时解析到的只能是本平台可执行文件）
	const exe = resolveArgv0(argv0, cwd, opts);
	// 直接参数形态：解析到本平台可执行文件（任意平台，含 interop 下的 Linux 工具）
	if (exe?.kind === "native") return direct(argv0);
	if (exe === null) return { rejected: "not-found" };
	if (platform === "win32" && (exe.kind === "exe" || exe.kind === "com") && envEntries.length === 0) {
		return direct(exe.file);
	}
	// cmd.exe 形态：win32 的批处理垫片 / 带 env 的任意类型；或 WSL interop 的任意 Windows 类型。
	// 各项独立传入（/d /c cd /d <cwd> && set K=V && <file> <arg…>），任何一项不得含引号——
	// 含空格的项由执行通道加引号，恰为 cmd 认的形态（set "K=V" 亦然）。
	const wsl = platform !== "win32";
	const cwdArg = wsl ? winPath(cwd) : cwd;
	const fileArg = wsl ? winPath(exe.file) : exe.file;
	if (wsl) {
		// 路径必须可映射到 Windows 盘符（winPath 对非 /mnt/<盘符>/ 路径原样返回）
		if (cwdArg === cwd) return { rejected: "interop-path", path: cwd };
		if (fileArg === exe.file) return { rejected: "interop-path", path: exe.file };
	}
	const args = ["/d", "/c", "cd", "/d"];
	// 结构项（/d /c cd /d && set）之外的每一项都校验：cwdArg / env 的 K=V / fileArg / 每个参数
	const push = (a: string): boolean => {
		if (CMD_META_RE.test(a)) return false;
		args.push(a);
		return true;
	};
	if (!push(cwdArg)) return { rejected: "cmd-metachar", arg: cwdArg };
	args.push("&&");
	for (const [k, v] of envEntries) {
		const kv = `${k}=${v}`;
		if (!ENV_KEY_RE.test(k) || CMD_META_RE.test(kv)) return { rejected: "cmd-metachar", arg: kv };
		args.push("set", kv, "&&");
	}
	if (!push(fileArg)) return { rejected: "cmd-metachar", arg: fileArg };
	for (const a of rest) if (!push(a)) return { rejected: "cmd-metachar", arg: a };
	return {
		file: "cmd.exe",
		args,
		cwd: wsl ? targetResolve(platform, opts.repoRoot) : cwd,
		timeoutMs,
		route: { kind: "cmd", host: wsl ? "interop" : "native" },
	};
}

/** 路径相对于 selector 所选的根；预检失败交给调用方既有 catch，按 selector-failed 跳过。
 *  selector 自身不使用 sideRoot，cwd 始终是仓库根；无侧根的调用方必须在构造 opts 前跳过。 */
export function buildSelectorSpawn(selector: GateSelectorSpec, opts: SpawnOptions): SpawnSpec {
	const from = selector.from ?? "repo";
	const script = precheckHookScript(
		{ name: selector.script, script: selector.script, from, rootDir: null },
		{ repoRoot: resolve(opts.repoRoot), packageRoot: from === "package" ? packageRoot() : null },
	);
	if (!script.ok) throw new Error(describeHookScriptError(script));
	return {
		file: "bash",
		args: [script.path, ...selector.args],
		cwd: script.cwd,
		timeoutMs: selector.timeoutMs,
		route: { kind: "direct", host: "native" },
	};
}

/**
 * selector target 的 spawn：`bash -c <cmd>`，cwd = <repoRoot>/<cwd ?? 侧根>（design D4：target 例外，始终 bash -c）。
 * target 继承所属侧的 env（spec「选择器 JSON 协议」）：侧 env 非空时以 `env K=V … bash -c <cmd>` 施加（执行通道无 env 选项）。
 * target.cwd 缺省时回落非空 sideRoot；无侧根的调用方 MUST NOT 调用本函数。
 */
export function buildTargetSpawn(
	target: SelectorTarget,
	timeoutMs: number | null | undefined,
	opts: SpawnOptions,
): SpawnSpec {
	const platform = opts.platform ?? process.platform;
	const spec: SpawnSpec = {
		file: "bash",
		args: ["-c", target.cmd],
		cwd: targetResolve(platform, opts.repoRoot, target.cwd ?? opts.sideRoot),
		timeoutMs: timeoutMs ?? GATE_COMMAND_TIMEOUT_DEFAULT_MS,
		route: { kind: "direct", host: "native" },
	};
	const envEntries = Object.entries(opts.env ?? {});
	if (envEntries.length > 0) {
		spec.file = "env";
		spec.args = [...envEntries.map(([k, v]) => `${k}=${v}`), "bash", ...spec.args];
	}
	return spec;
}

/** `/mnt/<小写盘符>/…` → `<大写盘符>:/…`，其余原样返回（与 quality-gate.ts 现有 winPath 同语义） */
export function winPath(p: string): string {
	const m = p.match(/^\/mnt\/([a-z])\/(.*)$/);
	if (!m) return p;
	return `${m[1].toUpperCase()}:/${m[2]}`;
}

/* ---------- 触发匹配 ---------- */

export type TriggerMatcher = (sideRelPath: string) => boolean;

function normalizeSidePath(p: unknown): string | null {
	if (typeof p !== "string" || p.length === 0) return null;
	let s = p.replace(/\\/g, "/");
	while (s.startsWith("./")) s = s.slice(2);
	return s;
}

/**
 * trigger → 匹配函数。输入为侧相对路径（`/` 分隔，`./` 前缀已剥）。
 * include = includeSuffixes（endsWith）∪ includeNames（侧根直属文件名，即不含 `/`）；再减 excludeSuffixes；
 * 无 include = 侧根下全部路径（含子目录）命中；trigger 为 null 亦同。
 */
export function compileTrigger(trigger: GateTriggerSpec | null | undefined): TriggerMatcher {
	const includeSuffixes = (trigger?.includeSuffixes ?? []).filter((s) => s.length > 0);
	const includeNames = new Set((trigger?.includeNames ?? []).filter((s) => s.length > 0));
	const excludeSuffixes = (trigger?.excludeSuffixes ?? []).filter((s) => s.length > 0);
	const all = includeSuffixes.length === 0 && includeNames.size === 0;
	return (sideRelPath) => {
		const p = normalizeSidePath(sideRelPath);
		if (p === null) return false;
		if (excludeSuffixes.some((s) => p.endsWith(s))) return false;
		if (all) return true;
		return includeSuffixes.some((s) => p.endsWith(s)) || (!p.includes("/") && includeNames.has(p));
	};
}

/* ---------- 选择器 JSON 协议（design D5） ---------- */

export interface SelectorTarget {
	/** shell 串，以 `bash -c <cmd>` 执行；label = cmd 原文 */
	cmd: string;
	/** 仓库相对工作目录（已规范化）；缺省 = 侧根 */
	cwd?: string;
}

/**
 * 选择器 stdout → `{targets}`。顶层不是对象 / 无 targets 数组 / JSON 非法 → null（调用方提示 selector-failed 并跳过，
 * 不回落任何静态命令）。tier 为 null / undefined = 不过滤；否则只取 `tier` 严格相等者。
 * 逐条校验：cmd 非空字符串；cwd 若有须为合法仓库相对路径（越界即丢弃该条，不在仓库外执行）。
 */
export function parseSelectorTargets(
	stdout: string,
	tier: string | null | undefined,
): { targets: SelectorTarget[] } | null {
	if (typeof stdout !== "string") return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return null;
	}
	if (!isPlainObject(parsed) || !Array.isArray(parsed.targets)) return null;
	const targets: SelectorTarget[] = [];
	for (const t of parsed.targets) {
		if (!isPlainObject(t) || typeof t.cmd !== "string" || t.cmd.trim() === "") continue;
		if (tier !== null && tier !== undefined && t.tier !== tier) continue;
		const target: SelectorTarget = { cmd: t.cmd };
		if (t.cwd !== undefined && t.cwd !== null) {
			const c = normalizeGateDir(t.cwd);
			if (c === null) continue;
			target.cwd = c;
		}
		targets.push(target);
	}
	return { targets };
}

/** 预算判断（每条 target 开始前比较）：nowMs ≤ deadlineMs 才算在预算内；非有限数一律视为超预算（不跑） */
export function withinBudget(deadlineMs: number, nowMs: number): boolean {
	return Number.isFinite(deadlineMs) && Number.isFinite(nowMs) && nowMs <= deadlineMs;
}

/* ---------- 同侧命令短路（migrate-syntopica-gate-to-config design D2） ---------- */

export interface GateCommandResult {
	code: number;
	stdout: string;
	stderr: string;
}

/**
 * 短路判定（纯函数，spec gate-command-config「同侧命令短路」）：命令声明了 shortCircuit、非零退出、
 * 且输出含 onOutputIncludes 任一子串 → true（调用方跳过同侧其后命令与 selector 后续 target：不执行、
 * 不落 gate.check、不提示，只在本回合生效）。成功退出 / 未声明 / 未命中 → MUST NOT 短路。
 * 仅匹配实际输出，不匹配为展示插入的分隔符；终止信号不改变判定。
 */
export function shouldShortCircuit(
	result: GateCommandResult,
	spec: GateShortCircuitSpec | null | undefined,
): boolean {
	if (!spec || result.code === 0) return false;
	return spec.onOutputIncludes.some((p) => p.length > 0 && (result.stdout.includes(p) || result.stderr.includes(p)));
}

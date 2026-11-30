/**
 * failure-classify — 子线程失败白名单纯函数（A4 / design D4）
 *
 * 输入 tool_result(Agent) 失败现场的原始信号，产出有界结构化失败事实：
 *   failure = { stage, category, exitLike, diag }
 *
 * dsh 纪律：「诊断是展示文本不是协议，程序不得按其分支」——category 仅用于统计/展示，
 * 不构成任何控制流依据。
 *
 * - category 限定白名单枚举，按有序关键词表首中映射；映射不进一律落 unknown，
 *   原始错误文本不透传（仅 ≤512B 安全摘要 diag）
 * - stage 按证据判定：未观察到 tool_call 起点（如 quota-gate 拦截）→ dispatch；
 *   起点存在且执行失败 → run；details.status 显示 agent 已完成但结果装配失败 → result
 * - diag：首个非空错误行、剥控制字符、压成单行、≤512 字节（截断加 …）——
 *   gate.check 的 diag 复用同一规范（truncateDiag）
 *
 * 依赖约束（externalize-project-profile D4）：本文件被 failure-fingerprint.smoke.ts 用
 * `node --experimental-strip-types` 直接 import（不经 esbuild），ESM 直跑不解析无扩展名相对导入，
 * 故相对导入只允许带 `.ts` 扩展名的叶子模块（project-profile 自身只静态依赖 node:*）。
 * 仓库根 / Go module 名是可推导事实，从运行时 repoRoot 与 go.mod 读取，不再写死。
 */
import { readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
	getProjectProfile,
	resolveRepoRoot,
	warnProjectProfileOnce,
	type GateParserKind,
} from "./project-profile.ts";

export type FailureStage = "dispatch" | "run" | "result";
export type FailureCategory =
	| "quota-block"
	| "timeout"
	| "gate-fail"
	| "model-error"
	| "tool-error"
	| "unknown";

export interface FailureFact {
	stage: FailureStage;
	category: FailureCategory;
	/** 可提取的数字退出码，否则 null */
	exitLike: number | null;
	/** 首个非空错误行的单行截断（≤512 字节，剥控制字符） */
	diag: string;
}

/** 有序关键词表：首个命中胜出；不命中 → unknown（不复制原值） */
const CATEGORY_RULES: readonly (readonly [FailureCategory, RegExp])[] = [
	// quota-gate block reason 中文文案（"额度不足/剩余情况/窗口剩余/重置时间"）+ 英文 quota
	["quota-block", /额度|剩余|窗口|重置|quota|阻断/i],
	["timeout", /timeout|timed\s*out|超时|ETIMEDOUT/i],
	["gate-fail", /增量门禁|门禁未通过|quality.?gate/i],
	["model-error", /rate limit|429|\b5\d{2}\b|provider|overloaded|context (?:length|window)|api key/i],
	["tool-error", /exit (?:code )?\d|not found|permission denied|ENOENT|EACCES|no such file|command failed/i],
];

function classifyCategory(errorText: string): FailureCategory {
	for (const [category, re] of CATEGORY_RULES) {
		if (re.test(errorText)) return category;
	}
	return "unknown";
}

function extractExitLike(errorText: string): number | null {
	const m = errorText.match(/exit(?:\s+code)?\s*[:=]?\s*(\d{1,3})/i);
	return m ? Number.parseInt(m[1], 10) : null;
}

/** 单行规范化：剥 ANSI/控制字符、压空格、≤512 字节（截断加 …）。 */
function truncateLine(firstLine: string): string {
	const stripped = firstLine
		// ANSI 转义序列整体剥除（颜色码等；先于单控制字符，避免留下 [31m 残渣）
		.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
		.replace(/[\x00-\x1f\x7f]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	// 字节级截断（中文一字 3B），预留 …（3B）
	let out = stripped;
	while (out.length > 0 && Buffer.byteLength(`${out}…`, "utf8") > 512) {
		out = out.slice(0, -1);
	}
	return out.length < stripped.length ? `${out}…` : out;
}

/** A4 截断规范：首个非空行、剥控制字符、压单行、≤512 字节（截断加 …）。 */
export function truncateDiag(text: string): string {
	const firstLine =
		text
			.split(/\r?\n/)
			.map((l) => l.trim())
			.find((l) => l.length > 0) ?? "";
	return truncateLine(firstLine);
}

/** gate.check 专用 diag 提取（harness-observability-fixes design D2）：失败特征行优先。
 *  门禁命令失败时 stdout 首行常是成功文案（golangci-lint "0 issues."、go test
 *  "? pkg [no test files]"），真实错误在 stderr 后续行——首个非空行策略会把
 *  噪声记进 DB，事后审计无法还原失败原因（events.db 2026-08-25 实测 9 连假象）。
 *  按有序关键词表取首个命中行，无命中回退首个非空行；截断规范复用 truncateDiag。
 *  仅 gate.check 记账路径使用；classifyFailure（子线程白名单）语义不同，继续用 truncateDiag。 */
const GATE_DIAG_RULES: readonly RegExp[] = [
	/FAIL/, // go test 失败锚点（FAIL pkg [build failed]）
	/\berror\b/i, // 编译/lint 错误行（含 eslint error）
	/^#\s+\S/, // Go 工具链错误锚点：# <module>/<pkg>（如 # example-api/internal/topicgraph/service）
	/\bexit\b/i, // exit 1 / exit code 2
	/\bundefined\b/i, // TS/JS undefined 引用
	/\bcannot\b/i, // cannot find package / cannot use
	/\bdenied\b/i, // permission denied / EACCES 语义行
];

export function truncateDiagGate(text: string): string {
	const lines = text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);
	const hit =
		lines.find((l) => GATE_DIAG_RULES.some((re) => re.test(l))) ?? lines[0] ?? "";
	return truncateDiag(hit);
}

/* ---------- 失败指纹归一化（add-foreign-gate-steer-attribution design D1） ----------
 *  gate.check 记账与完整块展示保留原始 diag；同指纹判定（quality-gate
 *  failureReports 比较）改用本函数产出的归一化指纹。背景：2026-09-28 实测
 *  （session 01a0e7f1，23 轮近乎逐字重复注入）——测试运行期输出的首个失败特征行
 *  是带秒级时间戳的日志行（`2026/09/28 22:33:46 …` → `22:46:39 …` 逐轮必变），
 *  精确相等比较永假 → 同指纹静默永不触发。归一化只剥「必然逐轮变化」的动态形态，
 *  错误文本主体保留进指纹（宁可多报不漏报新指纹，与归属判定保守取向同向）。
 *  规则按序应用（design D1），MUST 确定性：相同输出字节 → 相同指纹。
 *    1. 行首日志时间戳（`2026/09/28 22:33:46` / RFC3339 `2026-09-28T22:33:46.123`）
 *    2. IP:port 整体与 `://host:port` 端口段（`127.0.0.1:34505` / `http://h:3000`）
 *    3. 耗时括号、毫秒标注与裸耗时值（`(0.02s)` / `[0.029ms]` / `10.793s`）
 *    4. 剩余连续数字序列压平（行号/计数/毫秒残段，`:260` → `:<N>`；标识符邻接
 *       的数字是错误文本主体/点分版本链（`e1`/`models2`/`go1.27`）——保留进指纹，
 *       宁可多报不漏报新指纹，与 D1 保守取向同向）
 *    5. 仓库根绝对路径前缀剥除（`<repoRoot>/…` → 仓库相对；repoRoot 运行时派生，见 stripRepoRootPrefix）
 *  输入约定：来自 truncateDiagGate 的单行有界产物（截断/剥控制字符不在此层）。 */

/** 规则 1：行首日志时间戳（`[T ]` 覆盖 RFC3339 与空格两形态，含可选毫秒段；
 *  连带其后空白剥除，避免残留前导空格破坏规则 5 的行首锚定） */
const FP_TS_PREFIX_RE = /^\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?\s*/;
/** 规则 2：IP:port 整体（含 127.0.0.1:34505）*/
const FP_IPPORT_RE = /\b\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}\b/g;
/** 规则 2：`://host:port` 的端口段（非 IP host 形态，保留 host 剥端口） */
const FP_URLPORT_RE = /(:\/\/[^\s/:]+):\d{2,5}\b/g;
/** 规则 3：耗时括号 `(0.02s)` / `(120ms)` */
const FP_DURATION_PAREN_RE = /\(\d+(?:\.\d+)?(?:ms|s)\)/g;
/** 规则 3：毫秒标注 `[0.029ms]` */
const FP_DURATION_MS_RE = /\[\d+(?:\.\d+)?ms\]/g;
/** 规则 3：裸耗时值（`10.793s` / `120ms`，无括号包裹形态；go test FAIL 行尾时长） */
const FP_DURATION_BARE_RE = /\d+(?:\.\d+)?(?:ms|s)\b/g;
/** 规则 4：剩余数字序列压平——标识符邻接守卫（前后紧邻 `\w` 或 `.` 的数字属错误
 *  文本主体/点分版本链，如 `e1`/`models2`/`go1.27`，不压平）；只剥独立数字形态
 * （行号/计数/毫秒残段）。宁可多报不漏报新指纹，与 D1 保守取向同向。 */
const FP_NUMSEQ_RE = /(?<![\w.])\d+(?![\w.])/g;
/** 规则 5 的取值来源：调用方传入的 repoRoot，或从 process.cwd() 惰性解析（保持单参签名向后兼容） */
function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 规则 5：仓库根绝对路径前缀 → 仓库相对。两段都从运行时 repoRoot 派生，不写死仓名：
 *  1. 字面前缀 `<repoRoot>/`（design D4「运行时 repoRoot 字面剥除」）；
 *  2. 以 repoRoot basename 锚定的 `^/…/<name>/` 正则——外置前的规则形态，保留以零行为变化：
 *     同仓库在别处 checkout 的绝对路径仍归一到仓库相对形态。basename 为空（根为 `/`）时
 *     只用字面规则。 */
function stripRepoRootPrefix(s: string, repoRoot: string): string {
	if (repoRoot && s.startsWith(`${repoRoot}/`)) return s.slice(repoRoot.length + 1);
	const name = basename(repoRoot);
	if (!name) return s;
	return s.replace(new RegExp(`^/[^\\s]*?/${escapeRegExp(name)}/`), "");
}

/** 失败特征行 → 归一化指纹（仅用于同指纹比较；展示与 gate.check 记账用原文）。
 *  repoRoot 省略时从 process.cwd() 惰性解析（已缓存）；调用方知道仓库根时传入可免一次 git 调用。
 *  非字符串实参（如 `.map(nf)` 透传的 index）视同省略。 */
export function normalizeDiagFingerprint(text: string, repoRoot?: string): string {
	let s = typeof text === "string" ? text : "";
	s = s.replace(FP_TS_PREFIX_RE, "");
	s = s.replace(FP_IPPORT_RE, "");
	s = s.replace(FP_URLPORT_RE, "$1");
	s = s.replace(FP_DURATION_PAREN_RE, "");
	s = s.replace(FP_DURATION_MS_RE, "");
	s = s.replace(FP_DURATION_BARE_RE, "");
	s = s.replace(FP_NUMSEQ_RE, "<N>");
	s = stripRepoRootPrefix(
		s,
		typeof repoRoot === "string" && repoRoot ? repoRoot : resolveRepoRoot(),
	);
	return s.trim();
}

/** WSL interop 层环境故障特征（harden-gate-interop-health design D3 双关键字并集锚定，
 *  任一命中即环境故障）：
 *  1. UtilAcceptVsock 关键字（accept4 failed 110 = ETIMEDOUT，vsock 通道死）；
 *  2. <N>WSL (pid - ) ERROR 行首前缀形态（WSL 注入的 stderr，仅 interop 未正常
 *     启动/通信时出现，不会与正常门禁输出混合——cmd.exe 成功启动后无此形态）。
 *  单形态随 WSL 版本漂移时另一形态仍可命中；两者全漂移则退化为既有行为（可考古）。
 *  样本：`<3>WSL (1751 - ) ERROR: UtilAcceptVsock:251: accept4 failed 110` */
const INTEROP_FAILURE_RE = /UtilAcceptVsock|^<\d>WSL \([^)]*\) ERROR/m;

/** 判定门禁命令输出是否为 WSL interop 环境故障（非代码问题）。
 *  供 quality-gate gateLog 分流：命中 → 不进粘性、归因环境；未命中 → 既有语义。 */
export function isInteropFailure(output: string): boolean {
	return INTEROP_FAILURE_RE.test(output ?? "");
}

/** native 模式工具链缺失特征（harden-gate-native-toolchain design D4）：
 *  bash 经 PATH 查找失败的标准文案 `bash: line 1: <exe>: command not found`
 *  （events.db 2026-09-17 事故实测形态，单次事故 945 条假失败），以及它的 spawn 等价形态
 *  `spawn <exe> ENOENT`（配置化门禁以 pi.exec 直接 spawn argv[0]，文件缺失时 pi 的 exec 通道把
 *  ENOENT 转成 code 1 + 该 stderr；externalize-toolchain-commands spec「执行结果含 spawn … ENOENT
 *  形态 MUST 归因为环境故障」。legacy 只 spawn bash / cmd.exe / git，工具经 bash -c 查 PATH，
 *  门禁输出不会出现该形态）。
 *  仅 native 模式参与判定（quality-gate 侧门控）：windows 模式用 Windows 绝对路径执行，
 *  不经 bash PATH 查找，同名字符串不得触发跨语义环境归因——与 isInteropFailure 
 *  仅 windows 判定对称。两特征集正交（interop 特征不含 command not found，反之亦然），
 *  错发恢复建议（如 native 场景建议重启 WSL）由调用侧文案分流防。
 *  样本：`bash: line 1: go: command not found` / `spawn definitely-missing-exe ENOENT` */
const TOOL_NOT_FOUND_RE = /command not found|spawn \S+ ENOENT/i;

/** 判定门禁命令输出是否为 native 工具链缺失（非代码问题）。
 *  供 quality-gate gateLog 分流：命中 → 不进粘性、归因环境（工具链缺失）；
 *  未命中 → 既有语义（真实代码失败照进粘性/分级）。 */
export function isToolNotFound(output: string): boolean {
	return TOOL_NOT_FOUND_RE.test(output ?? "");
}

/* ---------- 并发外部归因：路径提取与归属判定（attribute-concurrent-gate-noise design D6） ----------
 *  从门禁失败输出提取「像路径/像包」的 token，供 quality-gate 判定失败归属（mine/foreign）。
 *  不变量：有界白名单正则，只匹配到明确形态；不做任何「猜测式」推断——
 *  解析结果为空一律返回 []，调用方视同 P=∅ 维持现状（多报不少报，不误判外部）。 */

/** 文件锚点：「像路径的 token + :行(:列)」形态（golangci-lint / go vet 编译错误行）。
 *  token 字符集有界（非空白非冒号），必须含至少一个路径分隔符且以「.字母开头的短扩展名」
 *  收尾——版本号形态（v0.1.0）不误判；不满足即不视为路径。 */
const FAILURE_PATH_ANCHOR_RE = /([^\s:]+[\\/][^\s:]+?\.[A-Za-z][A-Za-z0-9]{0,11}):(\d+)(?::\d+)?/g;

/** 独立路径行锚点（eslint stylish 的 bare path 行，相对/绝对双形态）：整行就是一个
 *  带路径分隔符 + 扩展名的 token。空格/冒号拒入（散文行、go: downloading 等不命中）。 */
const FAILURE_PATH_LINE_RE = /^[^\s:]*[\\/][^\s:]*\.[A-Za-z][A-Za-z0-9]{0,11}$/;

/** 包锚点（go vet / go test）：`# <module>/<pkg>` / `FAIL <module>/<pkg> ...`；module→目录
 *  映射来自 go.mod（resolveGoModule），不再写死。 */
const GO_PKG_ANCHOR_RE = /^(?:#\s*|FAIL\s+)(\S+)(?:\s|$)/;

/** 包路径 → 目录前缀；无 module 映射 / 无包路径（如 command-line-arguments）→ null。 */
function goPkgToDirPrefix(
	pkg: string,
	moduleName: string,
	backendRoot: string,
): string | null {
	const boundary = `${moduleName}/`;
	if (!pkg.startsWith(boundary) || pkg.length === boundary.length) return null;
	return `${backendRoot}/${pkg.slice(boundary.length)}/`;
}

/* ---------- generic-path 解析器（externalize-toolchain-commands design D6）----------
 * 只保留通用文件定位（path.ext:LINE[:COL]）+ 整行裸路径，另认 `file:[LINE]` / `file:[LINE,COL]`
 * 方括号形式（javac / Maven compiler / checkstyle）。不走 Go 包锚点、不读 go.mod、不发 go-mod-missing。
 * 与 legacy 的差别：token 不强制含路径分隔符（javac 以 cwd 为基准打裸文件名）；日志级别前缀与
 * `FAIL ` 前缀先剥再匹配。 */

/** 日志级别前缀（Maven compiler / surefire / checkstyle 的 `[ERROR] …` / `[WARNING] …`） */
const GENERIC_LOG_PREFIX_RE = /^\[(?:ERROR|WARN|WARNING|INFO|DEBUG|FATAL|SEVERE)\]\s*/i;
/** 方括号行号：`path/file.ext:[12,5]` / `file.ext:[12]`；token 不含空白 / 冒号 / 括号 / 引号，须以扩展名收尾 */
const GENERIC_BRACKET_PATH_RE = /([^\s:()\[\]{}<>"'`]+?\.[A-Za-z][A-Za-z0-9]{0,11}):\[(\d+)(?:,\d+)?\]/g;
/** 冒号行号：`path/file.ext:12[:3]`（golangci / vet / tsc / gcc / javac 默认形态）；行号后不得紧跟 \w 或 `.`（排除 `12.5` 这类版本 / 时刻） */
const GENERIC_COLON_PATH_RE = /([^\s:()\[\]{}<>"'`]+?\.[A-Za-z][A-Za-z0-9]{0,11}):(\d+)(?::\d+)?(?![\w.])/g;
/** 行首 `FAIL ` 前缀（Maven surefire / 多数测试框架的失败清单行）：剥掉后再试整行裸路径规则 */
const GENERIC_FAIL_PREFIX_RE = /^FAIL\s+/;
/** 无路径分隔符的 token（javac 以 cwd 为基准打裸文件名）只认常见源码 / 配置扩展名：
 *  `Class.method:12`（surefire）这类 `.method` 伪扩展名不得被当成文件 */
const GENERIC_BARE_EXT_RE =
	/\.(?:java|kt|kts|groovy|scala|go|py|rb|js|mjs|cjs|ts|tsx|jsx|vue|svelte|c|h|cc|cpp|cxx|hpp|cs|rs|swift|php|sql|sh|bash|ps1|ya?ml|json|xml|properties|gradle|toml|css|scss|less|html?|jsp|proto)$/i;

function extractGenericPathLine(rawLine: string, push: (raw: string) => void): void {
	let line = rawLine.trim();
	if (!line) return;
	line = line.replace(GENERIC_LOG_PREFIX_RE, "");
	let matched = false;
	for (const re of [GENERIC_BRACKET_PATH_RE, GENERIC_COLON_PATH_RE]) {
		for (const h of line.matchAll(re)) {
			if (h[1].startsWith("//")) continue; // 协议相对 URL 形态不算路径
			if (!h[1].includes("/") && !GENERIC_BARE_EXT_RE.test(h[1])) continue;
			push(h[1].replace(/^\.\//, ""));
			matched = true;
		}
		if (matched) return;
	}
	const bare = line.replace(GENERIC_FAIL_PREFIX_RE, "");
	if (FAILURE_PATH_LINE_RE.test(bare)) push(bare);
}

/* ---------- Go module 名（可推导事实，externalize-project-profile D4）：读 <backendRoot>/go.mod ---------- */

interface GoModuleCacheEntry {
	/** null = 文件不存在；下次出现即视为变化重读 */
	mtimeMs: number | null;
	size: number;
	/** null = 读不到 / 无 module 行 */
	module: string | null;
}

const goModuleCache = new Map<string, GoModuleCacheEntry>();

/** go.mod 首个 `module <name>` 行（兼容旧写法的带引号形态）；无 → null */
function readGoModule(file: string): string | null {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return null;
	}
	const m = text.match(/^module[ \t]+(?:"([^"\s]+)"|([^"\s]+))[ \t]*\r?$/m);
	return m ? (m[1] ?? m[2]) : null;
}

/**
 * 当前仓库后端的 Go module 名：`<repoRoot>/<stack.backend.root>/go.mod`，按 mtime+size 缓存。
 * 读不到 / 无 module 行 → null 并一次性提示（reasonCode go-mod-missing）：调用方跳过
 * module→目录归一规则，不猜、不回落到写死值（spec「推导源缺失时不猜」）。
 * repoRoot 为调用方已知值；session 缺省时只去重不落账。
 */
export function resolveGoModule(repoRoot: string, sessionId?: string): string | null {
	try {
		const root = resolve(repoRoot);
		const rel = join(getProjectProfile(root).backendRoot, "go.mod");
		const file = join(root, rel);
		let st: { mtimeMs: number; size: number } | null = null;
		try {
			const s = statSync(file);
			st = { mtimeMs: s.mtimeMs, size: s.size };
		} catch {
			/* 无 go.mod */
		}
		const cached = goModuleCache.get(file);
		if (
			!cached ||
			cached.mtimeMs !== (st?.mtimeMs ?? null) ||
			cached.size !== (st?.size ?? 0)
		) {
			goModuleCache.set(file, {
				mtimeMs: st?.mtimeMs ?? null,
				size: st?.size ?? 0,
				module: st ? readGoModule(file) : null,
			});
		}
		const module = goModuleCache.get(file)?.module ?? null;
		if (module === null) warnProjectProfileOnce(root, sessionId, "go-mod-missing", rel);
		return module;
	} catch {
		return null; // 任何意外：跳过规则，不猜
	}
}

/** extractFailurePaths 的可选上下文：省略 repoRoot 则从 process.cwd() 惰性解析；
 *  parser 省略 / legacy-gate = 现有全部规则（逐字节不变）；generic-path = 通用文件定位（design D6） */
export interface ExtractFailurePathsContext {
	repoRoot?: string;
	sessionId?: string;
	parser?: GateParserKind;
}

/** 从门禁失败输出提取路径/包锚点集合（去重，保首次出现序；解析不出 → []）。
 *  双锚点：文件形态（path:LINE[:COL]、eslint bare path 行）+ 包锚点（# / FAIL
 *  <module>/<pkg> → 目录前缀）；反斜杠归一为 /（Windows 实测形态）；剥包裹括号引号。
 *  包锚点的 module→目录映射来自 go.mod（resolveGoModule）：go.mod 缺失时包锚点行不并入（保守，
 *  与未登记 module 同语义），文件锚点不受影响。
 *  parser 为 generic-path 时走 extractGenericPathLine：不走 Go 包锚点、不读 go.mod、不发 go-mod-missing。 */
export function extractFailurePaths(
	output: string,
	ctx?: ExtractFailurePathsContext,
): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	const push = (raw: string): void => {
		const p = raw
			.replace(/^[(\[{"']+/, "")
			.replace(/[)\]}"':,;]+$/, "")
			.replace(/\\/g, "/");
		if (!p || seen.has(p)) return;
		seen.add(p);
		out.push(p);
	};
	const context = ctx && typeof ctx === "object" ? ctx : {};
	const text = typeof output === "string" ? output : "";
	if (context.parser === "generic-path") {
		for (const rawLine of text.split(/\r?\n/)) extractGenericPathLine(rawLine, push);
		return out;
	}
	// 惰性：首个包锚点行才读 go.mod（无包锚点的输出不触发读取与提示）
	let goFacts: { module: string | null; backendRoot: string } | undefined;
	const resolveGoFacts = (): { module: string | null; backendRoot: string } => {
		if (goFacts) return goFacts;
		const root =
			typeof context.repoRoot === "string" && context.repoRoot
				? context.repoRoot
				: resolveRepoRoot();
		goFacts = {
			module: resolveGoModule(root, context.sessionId),
			backendRoot: getProjectProfile(root).backendRoot,
		};
		return goFacts;
	};
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line) continue;
		const pkg = line.match(GO_PKG_ANCHOR_RE);
		if (pkg) {
			const g = resolveGoFacts();
			if (g.module) {
				const prefix = goPkgToDirPrefix(pkg[1], g.module, g.backendRoot);
				if (prefix) push(prefix);
			}
			continue; // # / FAIL 行是包锚点行，不再按文件锚点扫
		}
		let matched = false;
		for (const h of line.matchAll(FAILURE_PATH_ANCHOR_RE)) {
			if (h[1].startsWith("//")) continue; // 协议相对 URL 形态不算路径
			push(h[1]);
			matched = true;
		}
		if (matched) continue;
		if (FAILURE_PATH_LINE_RE.test(line)) push(line);
	}
	return out;
}

export interface ForeignCheckInput {
	/** 失败输出提取出的路径/包锚点集合（extractFailurePaths 的输出） */
	paths: readonly string[];
	/** 本会话侧：累计触发集 ∪ 本 change 归属 */
	mine: Iterable<string>;
	/** 外部侧：会话启动基线 ∪ 其他 change 归属 */
	foreign: Iterable<string>;
}

/** 路径 x 是否属于集合 s：精确命中，或包锚点（尾部 / 的目录前缀）与集合成员前缀命中。 */
function pathMemberOf(p: string, s: ReadonlySet<string>): boolean {
	if (s.has(p)) return true;
	if (p.endsWith("/")) {
		for (const x of s) if (x.startsWith(p)) return true;
	}
	return false;
}

/** 归属判定（design D5 判外部充分条件）：P 非空 ∧ P∩mine=∅ ∧ P⊆foreign。
 *  包锚点（尾部 / 的目录前缀）按前缀与集合比对：任一集合成员位于该前缀下即命中。
 *  任何混合/缺失/非字符串路径 → false（保守回现状，宁可多报不误判外部）。 */
export function isForeignFailure({ paths, mine, foreign }: ForeignCheckInput): boolean {
	if (!Array.isArray(paths) || paths.length === 0) return false;
	const mineSet = mine instanceof Set ? mine : new Set(mine);
	const foreignSet = foreign instanceof Set ? foreign : new Set(foreign);
	return (
		paths.every((p) => typeof p === "string" && !pathMemberOf(p, mineSet)) &&
		paths.every((p) => typeof p === "string" && pathMemberOf(p, foreignSet))
	);
}

/* ---------- 三态归属判定与混合失败行（tune-quality-gate-concurrency design D3） ----------
 *  混合归属（P∩mine≠∅ ∧ P∩foreign≠∅）是共享树上最常见的失败形态（7 天账本取证：
 *  纯外部 foreign-breakage 命中 0 次，混合全部按本会话 [回归] 催修）。三态化：纯外部
 *  维持 [外部]；混合降级 [并发]（进粘性但不取催修分级，双方路径分列）；其余保守 mine。 */

export type FailureOwnership = "foreign" | "mixed" | "mine";

export interface OwnershipCheckInput extends ForeignCheckInput {}

/** 三态归属判定（design D3 判定序：纯外部 → 混合 → 保守 mine）：
 *  - P∩mine=∅ ∧ P⊆foreign → foreign（既有 [外部] 语义不变）
 *  - P∩mine≠∅ ∧ P∩foreign≠∅ → mixed（新增 [并发] 降级）
 *  - 其余（含 paths 空 / 非字符串成员 / 输入异常如非 Iterable）→ mine（保守，宁可
 *    多报不误判外部/漏催修） */
export function classifyFailureOwnership({
	paths,
	mine,
	foreign,
}: OwnershipCheckInput): FailureOwnership {
	try {
		if (!Array.isArray(paths) || paths.length === 0) return "mine";
		const mineSet = mine instanceof Set ? mine : new Set(mine);
		const foreignSet = foreign instanceof Set ? foreign : new Set(foreign);
		const valid = paths.filter((p): p is string => typeof p === "string");
		if (valid.length === 0) return "mine";
		const hitMine = valid.some((p) => pathMemberOf(p, mineSet));
		const hitForeign = valid.some((p) => pathMemberOf(p, foreignSet));
		if (!hitMine && valid.every((p) => pathMemberOf(p, foreignSet))) return "foreign";
		if (hitMine && hitForeign) return "mixed";
		return "mine";
	} catch {
		return "mine"; // 输入异常（非 Iterable 等）保守回退（B3-5）
	}
}

/** 把失败路径按命中面分组（mixed 行双方路径分列用）：mine 命中面 / foreign 命中面
 *  （同一路径可同时命中两侧——双方都改过同一文件，分列如实呈现重叠）。 */
export function partitionFailurePaths({
	paths,
	mine,
	foreign,
}: OwnershipCheckInput): { mine: string[]; foreign: string[] } {
	const out = { mine: [] as string[], foreign: [] as string[] };
	try {
		const mineSet = mine instanceof Set ? mine : new Set(mine);
		const foreignSet = foreign instanceof Set ? foreign : new Set(foreign);
		for (const p of paths ?? []) {
			if (typeof p !== "string") continue;
			if (pathMemberOf(p, mineSet)) out.mine.push(p);
			if (pathMemberOf(p, foreignSet)) out.foreign.push(p);
		}
	} catch {
		/* 输入异常：空分组（调用方 mixed 已保守回退，不会用到） */
	}
	return out;
}

/** 混合归属失败行（[并发] 前缀，design D3）：不取 [回归]/[中间态] 分级；双方路径
 *  各 ≤3 条 + 超出计数 + 「可能非本会话所致，归档前仍需全绿」提示；diag（可选）为
 *  与 gate.check 同源的首个失败特征行，附在尾部供辨识具体错误。 */
export function formatMixedFailure(
	cmd: string,
	myPaths: readonly string[],
	foreignPaths: readonly string[],
	diag?: string,
): string {
	const clip = (xs: readonly string[]): { shown: string; more: string } => ({
		shown: (xs ?? []).slice(0, 3).join(", "),
		more: (xs ?? []).length > 3 ? ` 等 ${(xs ?? []).length} 个路径` : "",
	});
	const my = clip(myPaths);
	const fo = clip(foreignPaths);
	const diagLine = diag ? `\n  首个错误：${diag}` : "";
	return (
		`[并发] [${cmd}] 失败混合归属（他人会话与本会话文件并存，可能非本会话所致，归档前仍需全绿）：\n` +
		`  他人路径：${fo.shown}${fo.more}\n` +
		`  本会话路径：${my.shown}${my.more}${diagLine}`
	);
}

function classifyStage(
	started: boolean | undefined,
	status: unknown,
): FailureStage {
	if (started == null) return "dispatch"; // 未观察到 tool_call 起点（如门禁拦截）
	const s = typeof status === "string" ? status.toLowerCase() : "";
	if (/complet|done|finish|success/.test(s)) return "result"; // agent 完成但结果装配失败
	return "run";
}

/**
 * 对一次失败的 Agent tool_result 做白名单分类。
 * 成功与用户取消不得调用本函数（telemetry 侧以 isError 守卫，产出端不出现 failure 对象）。
 */
export function classifyFailure(input: {
	/** 失败时的错误文本（tool_result.content 的 text 部分拼接）；非字符串按空处理 */
	errorText?: unknown;
	/** tool_result.details（读取 status 判定 result 态） */
	details?: { status?: unknown } | Record<string, unknown> | null;
	/** agentStarts 是否观察到本次 tool_call 起点；undefined = dispatch 态 */
	started?: boolean;
}): FailureFact {
	const errorText =
		typeof input.errorText === "string" ? input.errorText : "";
	const details = (input.details ?? {}) as { status?: unknown };
	return {
		stage: classifyStage(input.started, details.status),
		category: classifyCategory(errorText),
		exitLike: extractExitLike(errorText),
		diag: truncateDiag(errorText),
	};
}

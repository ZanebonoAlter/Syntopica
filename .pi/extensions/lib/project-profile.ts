/**
 * project-profile — 项目布局配置（`.pi/project.json`）读取（共享模块）
 *
 * change: externalize-project-profile（design D1/D2/D4，spec harness-project-profile）。
 *
 * 为什么抽一个共享读取点：`backend-go` / `front` 两个根目录原先各自写死在六个扩展里，
 * 换项目就得改代码，且同一事实有六份副本。外置后缺省不再猜目录：未声明 `stack` 时两侧均为
 * `null`，由消费方跳过该侧（externalize-harness-hooks D7）。
 *
 * 语义要点：
 *   - repoRoot 由调用方传入。禁用 `import.meta.url` / `__dirname` 定位仓库：引擎 smoke
 *     是 esbuild bundle 后在 tests/ 目录下跑的，模块自身路径没有意义。
 *   - 任何输入都返回一份合法 profile。配置是可选增强，读坏写坏不得挡住工具调用（D2）。
 *   - 每会话每类原因只提示一次，走 policy.decision 记账——不走 steer、不阻断、不刷屏。
 *     落账前置：真实 sessionId 且仓库有 `.pi` 目录（见 emitWarnings）；不满足时不占去重位、也不落账
 *     （migrate-gate-to-config D13 的契约例外，本模块不新增非落盘提示通道）。
 *   - 可推导事实（Go module 名 / 仓库根 / openspec schema）不在此声明，出现即忽略（D4）。
 *   - 门禁命令集（externalize-toolchain-commands / migrate-gate-to-config D1）：可选节 `qualityGate` / `testScopeGuard` 在此校验求值
 *     （resolveGateCommands）；qualityGate 节缺失或整节非法 → 空命令集（两侧零命令 = 无自动门禁）+ 会话内提示一次
 *     （缺失 missing-quality-gate / 非法 invalid-quality-gate）。执行侧纯函数在 lib/gate-commands；本模块只做「配置 → 合法命令集」，不碰进程。
 *   - 导入约束：failure-fingerprint.smoke.ts 用 `node --experimental-strip-types` 直跑
 *     failure-classify.ts → 本模块，ESM 直跑不解析无扩展名相对导入，故本模块的静态导入
 *     只允许 `node:*`；记账 helper 走守卫 require（见 loadPolicyDecision）。
 *   - 钩子脚本 / dev 进程两节（externalize-harness-hooks design D1 / D2 / D6）：可选节 `harness`（脚本根与来源、
 *     单脚本覆盖、命令模板、三个文档路径）与 `devProcess`（cmdline 正则、pidfile、启动命令）在此校验求值
 *     （resolveHarnessDevProcess）；文档根 / dev 进程规则缺省中性，由消费方配置显式启用（D11）。
 *     路径解析与预检在 lib/hook-scripts（纯函数，不碰进程）。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from "node:path";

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

/* ---------- 门禁命令集类型（externalize-toolchain-commands design D2 / D3 / D5 / D6 / D7） ---------- */

export type GateSide = "backend" | "frontend";
export type GateCommandKind = "lint" | "vet" | "build" | "test" | "typecheck";
/** 门禁失败输出的路径解析器（design D6）：go-toolchain = Go 包锚点 + golangci/vet 文件定位 + eslint stylish + 通用路径；generic-path = 通用文件定位，不走 Go 包锚点 */
export type GateParserKind = "go-toolchain" | "generic-path";
/** 全量测试守卫适配器（design D7）：go-test = 现分类器（缺省）；off = 入口放行、不记账、不提示 */
export type TestScopeGuardAdapter = "go-test" | "off";

export const GATE_COMMAND_KINDS: readonly GateCommandKind[] = ["lint", "vet", "build", "test", "typecheck"];
/** 命令级 timeoutMs 缺省；上限 = 门禁锁 TTL（design Risks），超锁存活期的命令会被当 stale 锁覆盖 */
export const GATE_COMMAND_TIMEOUT_DEFAULT_MS = 120_000;
export const GATE_COMMAND_TIMEOUT_MAX_MS = 180_000;
/** selector 脚本执行超时（design D5：15s，上限 30s）与 target 串行总预算缺省（5min） */
export const GATE_SELECTOR_TIMEOUT_DEFAULT_MS = 15_000;
export const GATE_SELECTOR_TIMEOUT_MAX_MS = 30_000;
export const GATE_SELECTOR_BUDGET_DEFAULT_MS = 300_000;

/** 触发范围：include 并集 − exclude；include 皆空 = 侧根下全部路径。includeNames 匹配侧根直属文件名 */
export interface GateTriggerSpec {
	includeSuffixes: string[];
	includeNames: string[];
	excludeSuffixes: string[];
}

/**
 * 命令级同侧短路（migrate-gate-to-config design D2）：该命令非零退出且 stdout+stderr 含 onOutputIncludes 任一子串时，
 * 同侧其后的命令与 selector 后续 target 本回合跳过（不执行、不落 gate.check、不提示）；只在本回合生效。
 * selector 的 target 不继承（它属于声明它的命令）。
 */
export interface GateShortCircuitSpec {
	/** 非空字符串数组（每项非空）；纯字符串包含匹配 */
	onOutputIncludes: string[];
	/** 目前仅允许 rest-of-side（同侧其余命令 + 该侧 selector 的后续 target） */
	scope: "rest-of-side";
}

/** 选择器 `json-script`：`bash <解析出的脚本路径> <args…>` 输出 `{targets:[{cmd,tier,cwd?}]}` */
export interface GateSelectorSpec {
	adapter: "json-script";
	/** 相对所选基准根的脚本路径（已规范化）；已含从基准根起的完整相对路径，不再拼接 harness.scripts.root */
	script: string;
	/** 基准根（externalize-harness-hooks 2.1）：repo = 仓库根，package = 扩展包根；缺省 repo，不继承 harness.scripts.from */
	from: HookScriptFrom;
	args: string[];
	/** null = 不过滤 tier（全部 target） */
	tier: string | null;
	timeoutMs: number;
	budgetMs: number;
}

export interface GateCommandBase {
	/** 所属侧 = 所在容器（命令身份四分离，design D2） */
	side: GateSide;
	/** 侧内稳定键 */
	id: string;
	kind: GateCommandKind;
	/** 账本 `$.cmd` 与提示名；缺省 `<side>.<id>`，登记表内唯一 */
	label: string;
	/** 仓库相对工作目录（已规范化）；"" = 仓库根；未声明时已填为侧根 */
	cwd: string;
	timeoutMs: number;
	/** null = 未声明；非零退出且输出命中 → 同侧其余命令本回合跳过（design D2） */
	shortCircuit: GateShortCircuitSpec | null;
}

/** argv 与 selector 二选一：判别字段为 selector（null = argv 命令） */
export interface GateArgvCommand extends GateCommandBase {
	argv: string[];
	selector: null;
}

export interface GateSelectorCommand extends GateCommandBase {
	argv: null;
	selector: GateSelectorSpec;
}

export type GateCommandSpec = GateArgvCommand | GateSelectorCommand;

export interface GateSideSpec {
	side: GateSide;
	/** 侧根（仓库相对）；null = 无该侧（命令集恒空） */
	root: string | null;
	/** 顺序即执行顺序；非法命令已被丢弃 */
	commands: GateCommandSpec[];
	/** null = 未声明 trigger = 侧根下全部路径命中 */
	trigger: GateTriggerSpec | null;
	/** 可执行文件名；[] = 不探测 */
	requires: string[];
	/** 叠加在进程环境上 */
	env: Record<string, string>;
	parser: GateParserKind;
}

export interface GateCommandSet {
	sides: Record<GateSide, GateSideSpec>;
	/** label → side 登记表（design D2）：粘性失败侧路由的唯一依据；未知 label 不唤醒任何侧 */
	labelSide: Map<string, GateSide>;
}

export interface ProjectProfile {
	/** 仓库相对路径，无首尾斜杠；null = 无后端侧，后端侧判定与路径归一整体跳过 */
	backendRoot: string | null;
	/** 同上；null = 无前端侧，前端侧判定与路径归一整体跳过 */
	frontendRoot: string | null;
	/** 仓库相对前缀，已去首尾斜杠 */
	ignorePaths: string[];
	/** 可选业务域白名单；空表示不额外过滤已配置的域文档。 */
	domains: string[];
	/** file = `.pi/project.json` 已读到；default = 整份派生自内置缺省 */
	source: "file" | "default";
	/** 门禁命令集求值结果；两侧 commands 皆空 = 节缺失 / 整节非法 / 配置为空 → 无自动门禁（migrate-gate-to-config D1，不再是 null） */
	qualityGate: GateCommandSet;
	/** 全量测试守卫适配器；非法取值已归一为 go-test */
	testScopeGuardAdapter: TestScopeGuardAdapter;
	/** 钩子脚本根 / 命令模板 / 文档路径（externalize-harness-hooks D1）；未声明 = 内置缺省 */
	harness: HarnessSpec;
	/** dev 进程治理配置（D6）；未声明 = 中性缺省（D11） */
	devProcess: DevProcessSpec;
}

export interface IntentGateSpec {
	cutoverDate: string | null;
	invalid: boolean;
}

export type CreatedDateSource = "openspec-yaml" | "git-first-commit" | "dir-mtime" | "unknown";

export interface IntentGateDates {
	cutoverDate: string | null;
	createdDate: string | null;
	createdSource: CreatedDateSource;
	invalidIntentGate: boolean;
}

const PROFILE_REL = ".pi/project.json";

/** intentGate 不扩既有 profile 枚举形状；随 clone 复制，非法值与未配置可区分。 */
const intentGateSpecs = new WeakMap<ProjectProfile, IntentGateSpec>();
const intentGateOf = (profile: ProjectProfile): IntentGateSpec => intentGateSpecs.get(profile) ?? { cutoverDate: null, invalid: false };

/* 未声明 stack = 无项目布局；不再用 backend-go / front 猜消费方目录 */

/* 冻结缺省数组：对外只给全新数组，调用方改返回值不会反过来污染缺省 */
const EMPTY_IGNORE_PATHS: string[] = Object.freeze([]) as unknown as string[];

/** 空命令集（两侧零命令）：节缺失 / 整节非法 / 内置缺省的共同形态，sides 按布局给 root */
export function emptyGateCommandSet(backendRoot: string | null, frontendRoot: string | null): GateCommandSet {
	return {
		sides: { backend: emptyGateSide("backend", backendRoot), frontend: emptyGateSide("frontend", frontendRoot) },
		labelSide: new Map(),
	};
}

/* ---------- 钩子脚本 / dev 进程两节（externalize-harness-hooks design D1 / D2 / D6） ---------- */

/** 钩子脚本基准根：repo = 调用所在仓库根；package = 扩展包根（lib/hook-scripts 从模块自身位置推导，MUST NOT 从 cwd 推导） */
export type HookScriptFrom = "repo" | "package";

/** 单脚本覆盖：`script` 是相对其基准根的完整路径（可带子目录），`from` 决定基准根 */
export interface HarnessScriptOverride {
	script: string;
	from: HookScriptFrom;
}

export interface HarnessScriptsSpec {
	/** 缺省钩子的脚本目录（相对基准根，已规范化，`.` 表示基准根本身） */
	root: string;
	from: HookScriptFrom;
	/** 钩子名（纯文件名，如 doc-impact.sh）→ 覆盖项 */
	overrides: Record<string, HarnessScriptOverride>;
}

/** 内置命令模板键（可另加自定义键）；值必须是模板：`{scripts}` = 解析出的脚本目录，其余 `{name}` 由调用方按场景替换 */
export type HarnessCommandKey =
	| "archive-readiness"
	| "concurrency-status"
	| "constraint-digest"
	| "test-patrol-register"
	| "test-patrol-report"
	| "router-discipline"
	| "dev-process";

export interface HarnessDocsSpec {
	/** 项目域文档目录；旧有 constraint-injection 配置可显式提供独立目录。 */
	root: string | null;
	/** null = 不扫描该文档树 */
	standardDir: string | null;
	/** null = research 语境不写研究发现 */
	researchDir: string | null;
	/** null = 注入头使用通用措辞，不引用项目宪法文件 */
	constitutionFile: string | null;
}

export interface HarnessSpec {
	scripts: HarnessScriptsSpec;
	/** 命令模板（内置键 + 自定义键）；缺省键集见 DEFAULT_HARNESS_COMMANDS */
	commands: Record<string, string>;
	docs: HarnessDocsSpec;
	/**
	 * 门禁脚本自用的检查参数（原样透传，引擎不解释）。
	 * 归属：这些是消费方数据（必需文档清单、忽略前缀、各域附加路径），
	 * 只由 scripts/harness/*.sh 读取；放这里是为了「消费方事实只有一个入口」，
	 * 而不是让扩展再长一套 schema。故按不透明对象接受，不做键校验。
	 */
	checks: Record<string, unknown>;
}

export interface DevProcessSpec {
	/** dev 服务 cmdline 正则源字符串（顺序与锚定即判定语义，lib/dev-process-scan 消费） */
	/** dev 服务 cmdline 正则源字符串；[] = 不认领任何进程 */
	patterns: string[];
	/** null = 不读取 pidfile 白名单 */
	pidfiles: { dir: string; names: string[] } | null;
	/** 启动命令；null = 提醒不引用具体启动 / 停止命令 */
	startCommand: string | null;
}

/* 缺省值（D11）：scripts / commands 是仓库约定与通用模板，保留；
   docs / devProcess 是消费方事实，缺省中性——未配置不猜文档树、不认领 dev 进程。 */
/* 冻结缺省（对外只给副本，与 EMPTY_IGNORE_PATHS 同纪律；类型按可变接口标注，运行期冻结） */
const EMPTY_OVERRIDES: Record<string, HarnessScriptOverride> = Object.freeze({}) as unknown as Record<string, HarnessScriptOverride>;
export const DEFAULT_HARNESS_SCRIPTS: HarnessScriptsSpec = Object.freeze({
	root: "scripts/harness",
	from: "repo",
	overrides: EMPTY_OVERRIDES,
}) as unknown as HarnessScriptsSpec;
export const DEFAULT_HARNESS_COMMANDS: Record<HarnessCommandKey, string> = Object.freeze({
	"archive-readiness": "bash {scripts}/archive-readiness.sh {change}",
	"concurrency-status": "bash {scripts}/concurrency-status.sh {change}",
	"constraint-digest": "bash {scripts}/constraint-digest.sh --brief --domains {domain}",
	"test-patrol-register": "bash {scripts}/test-patrol.sh --register {test_id} --context {change}",
	"test-patrol-report": "bash {scripts}/test-patrol.sh --report",
	"router-discipline": "bash {scripts}/router-discipline.sh --excuse \"{reason}\"",
	"dev-process": "{startCommand}",
}) as unknown as Record<HarnessCommandKey, string>;
export const DEFAULT_HARNESS_DOCS: HarnessDocsSpec = Object.freeze({
	root: null,
	standardDir: null,
	researchDir: null,
	constitutionFile: null,
}) as unknown as HarnessDocsSpec;
export const DEFAULT_HARNESS: HarnessSpec = Object.freeze({
	scripts: DEFAULT_HARNESS_SCRIPTS,
	commands: DEFAULT_HARNESS_COMMANDS,
	docs: DEFAULT_HARNESS_DOCS,
	checks: Object.freeze({}),
}) as unknown as HarnessSpec;
export const DEFAULT_DEV_PROCESS_PATTERNS: string[] = Object.freeze([]) as unknown as string[];
export const DEFAULT_DEV_PROCESS: DevProcessSpec = Object.freeze({
	patterns: DEFAULT_DEV_PROCESS_PATTERNS,
	pidfiles: null,
	startCommand: null,
}) as unknown as DevProcessSpec;

export const PROJECT_PROFILE_DEFAULTS: Readonly<ProjectProfile> = Object.freeze({
	backendRoot: null,
	frontendRoot: null,
	ignorePaths: EMPTY_IGNORE_PATHS,
	domains: EMPTY_IGNORE_PATHS,
	source: "default",
	qualityGate: emptyGateCommandSet(null, null),
	testScopeGuardAdapter: "go-test",
	harness: DEFAULT_HARNESS,
	devProcess: DEFAULT_DEV_PROCESS,
});

/* ---------- 一次性提示（policy.decision 记账） ---------- */

/**
 * loader 一次性提示的 reasonCode 全集（类型集合 + 文案）。文案仅供文档 / 排查对照，
 * 不进账本 payload（policy.decision 只收 reasonCode + 有界 target）。
 */
export const PROJECT_PROFILE_REASON_TEXT = {
	"missing-file": "仓库无 .pi/project.json，按无项目布局处理",
	"missing-stack": "本仓未配置项目布局，自动门禁与布局相关能力不启用",
	"invalid-json": ".pi/project.json 读失败 / 不是合法 JSON / 顶层不是对象，整份配置视同缺失：qualityGate 存在性无法判定，按无自动门禁处理，不另报 missing-quality-gate",
	"invalid-stack": "stack 不是对象，stack 节视同缺失",
	"invalid-backend-root": "stack.backend.root 非法（非字符串 / 绝对 / 含 .. / 含空白或 shell 元字符），按无后端侧处理",
	"invalid-frontend-root": "stack.frontend.root 非法（类型不符 / 绝对 / 含 .. / 含空白或 shell 元字符），按无前端侧处理",
	"invalid-domains": "domains 必须是业务域名数组，非法白名单不采纳",
	"invalid-ignore-paths": "ignorePaths 不是数组或含非法元素（非字符串 / 绝对 / 含 ..），非法元素被丢弃",
	"unknown-key": "配置含不采纳的键（可推导事实或未知键），已忽略",
	"go-mod-missing": "推导 Go module 名时读不到 <backendRoot>/go.mod，包锚点归一规则跳过（不猜）",
	"openspec-schema-missing": "读不到 openspec/config.yaml 的 schema，UI 规划制品检查按 legacy 处理",
	"git-unavailable": "git 不可用，产物忽略判定退化为内置规则",
	"invalid-quality-gate": "qualityGate 含非法内容：整节非法视同缺失（无自动门禁）；命令级非法被丢弃（target 为定位路径）",
	"missing-quality-gate": "仓库未配置 qualityGate（`.pi/project.json` 缺失或该键缺失）：本仓无自动门禁（两侧零命令、零探测、零记账、零锁）",
	"invalid-test-scope-guard": "testScopeGuard 节或 adapter 取值非法，视同 go-test",
	"quality-gate-reloaded": "会话内某侧生效配置（label 集 / requires / env / parser / 命令内容）变化，该侧粘性 / 报告 / 采样 / 工具链缓存已清空",
	"selector-failed": "selector 脚本非零退出 / 路径解析或存在性预检失败 / 输出不是合法 JSON，该命令本轮跳过（不回落静态命令）",
	"invalid-harness": "harness 含非法内容（脚本根 / 来源 / 覆盖项 / 命令模板 / 文档路径），非法项被丢弃并回落缺省，合法项保留",
	"invalid-dev-process": "devProcess 含非法内容（正则 / pidfile 目录与名称 / 启动命令），非法项被丢弃并回落缺省，合法项保留",
} as const;
export type ProjectProfileReasonCode = keyof typeof PROJECT_PROFILE_REASON_TEXT;

/**
 * reasonCode 即「每类原因只提示一次」的去重粒度；target 只放键名等有界短摘要，
 * 不放配置原文（policy.decision 的 payload 禁止自由文本）。
 */
interface ProfileWarning {
	reasonCode: ProjectProfileReasonCode;
	target?: string;
}

const warned = new Set<string>();

/**
 * 去重键只含 sessionId + reasonCode：同进程内多会话（子线程）各自该收到一次。
 *
 * **先判能否落账，再占去重位**（migrate-gate-to-config D13 / review R-5）：
 *   - 无 sessionId（烟测 stub / 非真实会话）：不落库也不占位——session_id 是 policy.decision 的
 *     归因主键，塞空串会污染账本；占位则会让同进程里随后的真实会话收不到这条提示。
 *   - 仓库没有 `.pi`：记账要 `mkdir -p .pi/harness`，读配置不该替别人仓库凭空造出目录、留下
 *     副作用（配置只读，副作用只在账本已存在处发生）→ 不落账、也不占位。这是
 *     `gate-command-config` 契约明列的例外：本模块唯一的提示通道就是 policy.decision，这类仓
 *     没有落账位，因此该情形下不产出任何记录（MUST NOT 自行新增 steer / notice 通道）；
 *     一旦 `.pi` 出现且去重位仍空，提示照常落账一次。
 *   - 落账本身失败（账本不可写 / 记账异常）：撤销占位，下回合重试而非静默丢账
 *     （与子线程 child-session 记账同纪律）。
 */
function emitWarnings(
	repoRoot: string,
	sessionId: string | undefined,
	warnings: readonly ProfileWarning[],
): void {
	for (const w of warnings) {
		if (!sessionId) continue;
		if (!existsSync(join(repoRoot, ".pi"))) continue;
		const key = `${sessionId}:${w.reasonCode}`;
		if (warned.has(key)) continue;
		warned.add(key);
		try {
			const logged = loadPolicyDecision()?.logPolicyDecision(repoRoot, {
				sessionId,
				policy: "project-profile",
				action: "warn",
				reasonCode: w.reasonCode,
				target: w.target,
			});
			// undefined = 无记账模块（ESM 直跑形态）：没有可重试的落账位，保持占位
			if (logged === false) warned.delete(key);
		} catch {
			warned.delete(key);
			/* 旁路记账：账本故障不得反过来影响配置读取，也不静默吞掉这条提示 */
		}
	}
}

/**
 * 其他 lib（failure-classify / edit-map）的一次性提示入口：与 loader 自身共用去重集合与
 * 落账条件（无 sessionId 或仓库无 `.pi` 时既不落库也不占去重位，见 emitWarnings）。
 * reasonCode 必须 kebab-case。
 */
export function warnProjectProfileOnce(
	repoRoot: string,
	sessionId: string | undefined,
	reasonCode: ProjectProfileReasonCode,
	target?: string,
): void {
	emitWarnings(resolve(repoRoot), sessionId, [{ reasonCode, target }]);
}

/* ---------- 配置化门禁运行期一次性提示（externalize-toolchain-commands review R-3） ---------- */

/**
 * quality-gate 配置化路径运行期告警的 reasonCode 全集（文案仅供排查对照，不进 payload）。
 * 与 loader 的 project-profile 分账（policy 固定 gate-command-config）：harness-retro / harness-facts 按 policy
 * 过滤即可单独看「被拒绝 / 解析不到 / 未知 label / 撞名」四类运行期裁决，不与配置读取告警混在一起。
 */
export const GATE_WARN_REASON_TEXT = {
	"spawn-rejected": "配置化命令被拒绝执行（cmd 元字符 / WSL interop 路径不可映射），本轮 fail-open 跳过、不计粘性",
	"exe-unresolved": "配置化命令的 argv[0] 执行前解析不到（环境问题），本轮未执行、不落 gate.check、不计粘性",
	"unknown-gate-label": "粘性失败键不在当前命令集登记表（配置变更残留），已丢弃、不唤醒任何侧",
	"gate-label-collision": "selector target 的 cmd 与静态 label / 另一侧 label 重名，该 target 已拒绝执行",
} as const;
export type GateWarnReasonCode = keyof typeof GATE_WARN_REASON_TEXT;

const gateWarned = new Set<string>();

/**
 * 配置化门禁运行期告警（quality-gate 在发 steer 的同一边沿调用）：去重键 = sessionId + reasonCode + target，
 * 即「每 label 每会话一条」（loader 的 emitWarnings 只按 reasonCode 去重，做不到按 label）。
 * 落账条件与 emitWarnings 相同：无 sessionId 只去重不落库；仓库无 .pi 只去重不落账；账本故障不影响门禁。
 */
export function warnGateOnce(
	repoRoot: string,
	sessionId: string | undefined,
	reasonCode: GateWarnReasonCode,
	target: string,
): void {
	const key = `${sessionId ?? "global"}:${reasonCode}:${target}`;
	if (gateWarned.has(key)) return;
	gateWarned.add(key);
	if (!sessionId) return;
	const root = resolve(repoRoot);
	if (!existsSync(join(root, ".pi"))) return;
	try {
		loadPolicyDecision()?.logPolicyDecision(root, {
			sessionId,
			policy: "gate-command-config",
			action: "warn",
			reasonCode,
			target,
		});
	} catch {
		/* 旁路记账：账本故障不得反过来影响门禁 */
	}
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
 * 只允许 `stack` / `ignorePaths` / `domains` / `qualityGate` / `testScopeGuard` / `harness` / `devProcess`。
 * 多出来的键不采纳只提示：module / schema / repoRoot 这类事实由引擎各自推导，
 * 允许声明就等于允许两份真相源漂移（D4）。两个命令集节缺失时不得被当作未知键（spec
 * harness-project-profile「命令集节缺失时只有布局生效」）；harness / devProcess 同理——可选节，
 * 未声明不是未知键、也不是非法项（「未声明新节时使用兼容缺省」）。
 */
const TOP_KEYS = ["stack", "ignorePaths", "domains", "qualityGate", "testScopeGuard", "harness", "devProcess"];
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

/* ---------- 门禁命令集求值（externalize-toolchain-commands design D1 / D3 / D8） ---------- */

/** 门禁 cwd / selector 脚本路径：`.` / `./` = 仓库根（""）；其余复用栈目录的双重校验（R-6 绝对 / `..` 拒绝，R-7 空白 / shell 元字符拒绝） */
export function normalizeGateDir(raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	if (raw === "." || raw === "./") return "";
	if (!isCommandSafeStackPath(raw)) return null;
	return normalizeRepoRelativeDir(raw);
}

function isNonEmptyString(v: unknown): v is string {
	return typeof v === "string" && v.length > 0;
}

function isPositiveInt(v: unknown): v is number {
	return typeof v === "number" && Number.isInteger(v) && v > 0;
}

function isStringArray(v: unknown): v is string[] {
	return Array.isArray(v) && v.every((s) => typeof s === "string");
}

/** 逐元素抢救（与 ignorePaths 同纪律）：非数组 → ok:false 且空；非法元素丢弃后 ok:false */
function salvageStringArray(
	v: unknown,
	pred: (s: string) => boolean,
): { ok: boolean; value: string[] } {
	if (!Array.isArray(v)) return { ok: false, value: [] };
	const value = v.filter((s): s is string => typeof s === "string" && pred(s));
	return { ok: value.length === v.length, value };
}

const GATE_SIDES: readonly GateSide[] = ["backend", "frontend"];
const GATE_ID_RE = /^[a-z0-9-]+$/;
const GATE_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const GATE_SIDE_KEYS = ["commands", "trigger", "requires", "env", "parser"];
const GATE_TRIGGER_KEYS = ["includeSuffixes", "includeNames", "excludeSuffixes"] as const;
const GATE_COMMAND_KEYS = ["id", "kind", "argv", "selector", "label", "cwd", "timeoutMs", "shortCircuit"];
/** `from`（基准根）为 externalize-harness-hooks 2.1 新增：缺省 repo，不继承 harness.scripts.from */
const GATE_SELECTOR_KEYS = ["adapter", "script", "from", "args", "tier", "timeoutMs", "budgetMs"];
const GATE_SHORT_CIRCUIT_KEYS = ["onOutputIncludes", "scope"];

export interface ResolveGateCommandsOptions {
	/** 仓库相对侧根（stack 节已解析）；null = 无该侧 */
	backendRoot: string | null;
	frontendRoot: string | null;
}

export interface ResolvedGateCommands {
	/** 恒非 null：节缺失 / 整节非法 → 两侧 commands 皆空（无自动门禁），缺失 / 非法提示由 loader 按 warnings 落账 */
	gate: GateCommandSet;
	/** invalid-quality-gate 的定位路径：`qualityGate` / `qualityGate.sides` / `<side>` / `<side>.<field>` / `<side>.<id>.<field>` / `<side>.commands[<i>]` */
	invalid: string[];
	/** unknown-key 的定位路径（配置内未知键） */
	unknown: string[];
	/** invalid / unknown 折算成的提示（每类至多一条，由 loader 去重落账） */
	warnings: ProfileWarning[];
}

function emptyGateSide(side: GateSide, root: string | null): GateSideSpec {
	return { side, root, commands: [], trigger: null, requires: [], env: {}, parser: "go-toolchain" };
}

function resolveGateTrigger(
	tRaw: unknown,
	side: GateSide,
	invalid: string[],
	unknown: string[],
): GateTriggerSpec | null {
	const at = `${side}.trigger`;
	if (!isPlainObject(tRaw)) {
		invalid.push(at);
		return null;
	}
	for (const k of Object.keys(tRaw)) {
		if (!(GATE_TRIGGER_KEYS as readonly string[]).includes(k)) unknown.push(`${at}.${k}`);
	}
	const spec: GateTriggerSpec = { includeSuffixes: [], includeNames: [], excludeSuffixes: [] };
	for (const f of GATE_TRIGGER_KEYS) {
		const v = tRaw[f];
		if (v === undefined) continue;
		const r = salvageStringArray(v, (s) => s.length > 0 && !/[\r\n]/.test(s));
		if (!r.ok) invalid.push(`${at}.${f}`);
		spec[f] = r.value;
	}
	return spec;
}

function resolveGateSelector(
	sRaw: unknown,
	where: string,
	invalid: string[],
	unknown: string[],
): GateSelectorSpec | null {
	const at = `${where}.selector`;
	if (!isPlainObject(sRaw)) {
		invalid.push(at);
		return null;
	}
	for (const k of Object.keys(sRaw)) {
		if (!GATE_SELECTOR_KEYS.includes(k)) unknown.push(`${at}.${k}`);
	}
	if (sRaw.adapter !== "json-script") {
		invalid.push(`${at}.adapter`);
		return null;
	}
	const script = normalizeGateDir(sRaw.script);
	if (script === null || script === "") {
		invalid.push(`${at}.script`);
		return null;
	}
	// 基准根（externalize-harness-hooks 2.1 / spec gate-command-config「选择器 JSON 协议」）：缺省 repo；
	// 非法枚举 → 整条命令丢弃（与其它字段同纪律）。路径解析与预检在 lib/hook-scripts（buildSelectorSpawn 复用）
	let from: HookScriptFrom = "repo";
	if (sRaw.from !== undefined) {
		if (sRaw.from !== "repo" && sRaw.from !== "package") {
			invalid.push(`${at}.from`);
			return null;
		}
		from = sRaw.from;
	}
	let args: string[] = [];
	if (sRaw.args !== undefined) {
		if (!isStringArray(sRaw.args)) {
			invalid.push(`${at}.args`);
			return null;
		}
		args = [...sRaw.args];
	}
	let tier: string | null = null;
	if (sRaw.tier !== undefined) {
		if (!isNonEmptyString(sRaw.tier)) {
			invalid.push(`${at}.tier`);
			return null;
		}
		tier = sRaw.tier;
	}
	let timeoutMs = GATE_SELECTOR_TIMEOUT_DEFAULT_MS;
	if (sRaw.timeoutMs !== undefined) {
		if (!isPositiveInt(sRaw.timeoutMs) || sRaw.timeoutMs > GATE_SELECTOR_TIMEOUT_MAX_MS) {
			invalid.push(`${at}.timeoutMs`);
			return null;
		}
		timeoutMs = sRaw.timeoutMs;
	}
	let budgetMs = GATE_SELECTOR_BUDGET_DEFAULT_MS;
	if (sRaw.budgetMs !== undefined) {
		if (!isPositiveInt(sRaw.budgetMs)) {
			invalid.push(`${at}.budgetMs`);
			return null;
		}
		budgetMs = sRaw.budgetMs;
	}
	return { adapter: "json-script", script, from, args, tier, timeoutMs, budgetMs };
}

/**
 * shortCircuit 校验（migrate-gate-to-config design D2 / spec「门禁命令集的声明与缺失语义」）：
 * 必须是对象 {onOutputIncludes, scope}；onOutputIncludes 为非空字符串数组（每项非空）；scope 仅允许 rest-of-side。
 * 任一项非法 → 返回 null（调用方丢弃该命令并提示，定位到 `<side>.<id>.shortCircuit[.<field>]`）。
 */
function resolveGateShortCircuit(
	sRaw: unknown,
	where: string,
	invalid: string[],
	unknown: string[],
): GateShortCircuitSpec | null {
	const at = `${where}.shortCircuit`;
	if (!isPlainObject(sRaw)) {
		invalid.push(at);
		return null;
	}
	for (const k of Object.keys(sRaw)) {
		if (!GATE_SHORT_CIRCUIT_KEYS.includes(k)) unknown.push(`${at}.${k}`);
	}
	const patterns = sRaw.onOutputIncludes;
	if (!Array.isArray(patterns) || patterns.length === 0 || !patterns.every(isNonEmptyString)) {
		invalid.push(`${at}.onOutputIncludes`);
		return null;
	}
	if (sRaw.scope !== "rest-of-side") {
		invalid.push(`${at}.scope`);
		return null;
	}
	return { onOutputIncludes: [...patterns], scope: "rest-of-side" };
}

/** 命令级校验（design D3 表）：任一项非法 → 整条丢弃 + 定位路径；只有全合法的命令才登记 label */
function resolveGateCommand(
	cRaw: unknown,
	side: GateSide,
	root: string,
	ids: Set<string>,
	labelSide: Map<string, GateSide>,
	index: number,
	invalid: string[],
	unknown: string[],
): GateCommandSpec | null {
	const at = `${side}.commands[${index}]`;
	if (!isPlainObject(cRaw)) {
		invalid.push(at);
		return null;
	}
	const id = cRaw.id;
	if (typeof id !== "string" || !GATE_ID_RE.test(id)) {
		invalid.push(at);
		return null;
	}
	const where = `${side}.${id}`;
	for (const k of Object.keys(cRaw)) {
		if (!GATE_COMMAND_KEYS.includes(k)) unknown.push(`${where}.${k}`);
	}
	if (ids.has(id)) {
		invalid.push(where);
		return null;
	}
	if (!GATE_COMMAND_KINDS.includes(cRaw.kind as GateCommandKind)) {
		invalid.push(`${where}.kind`);
		return null;
	}
	const hasArgv = cRaw.argv !== undefined;
	const hasSelector = cRaw.selector !== undefined;
	if (hasArgv === hasSelector) {
		// 并存 / 皆缺：定位到 argv 字段或命令本身
		invalid.push(hasArgv ? `${where}.argv` : where);
		return null;
	}
	let argv: string[] | null = null;
	let selector: GateSelectorSpec | null = null;
	if (hasArgv) {
		const a = cRaw.argv;
		if (!isStringArray(a) || a.length === 0 || a[0] === "") {
			invalid.push(`${where}.argv`);
			return null;
		}
		argv = [...a];
	} else {
		selector = resolveGateSelector(cRaw.selector, where, invalid, unknown);
		if (!selector) return null;
	}
	let label = where;
	if (cRaw.label !== undefined) {
		if (!isNonEmptyString(cRaw.label) || /[\u0000-\u001f\u007f]/.test(cRaw.label)) {
			invalid.push(`${where}.label`);
			return null;
		}
		label = cRaw.label;
	}
	let cwd = root;
	if (cRaw.cwd !== undefined) {
		const c = normalizeGateDir(cRaw.cwd);
		if (c === null) {
			invalid.push(`${where}.cwd`);
			return null;
		}
		cwd = c;
	}
	let timeoutMs = GATE_COMMAND_TIMEOUT_DEFAULT_MS;
	if (cRaw.timeoutMs !== undefined) {
		if (!isPositiveInt(cRaw.timeoutMs) || cRaw.timeoutMs > GATE_COMMAND_TIMEOUT_MAX_MS) {
			invalid.push(`${where}.timeoutMs`);
			return null;
		}
		timeoutMs = cRaw.timeoutMs;
	}
	let shortCircuit: GateShortCircuitSpec | null = null;
	if (cRaw.shortCircuit !== undefined) {
		shortCircuit = resolveGateShortCircuit(cRaw.shortCircuit, where, invalid, unknown);
		if (shortCircuit === null) return null;
	}
	if (labelSide.has(label)) {
		// label 是粘性 / 报告 / 采样的键：跨侧（含同侧）重复 → 后声明的命令丢弃（design D2）
		invalid.push(where);
		return null;
	}
	ids.add(id);
	labelSide.set(label, side);
	const base = { side, id, kind: cRaw.kind as GateCommandKind, label, cwd, timeoutMs, shortCircuit };
	return argv ? { ...base, argv, selector: null } : { ...base, argv: null, selector: selector as GateSelectorSpec };
}

function resolveGateSide(
	sideRaw: Record<string, unknown>,
	side: GateSide,
	root: string | null,
	labelSide: Map<string, GateSide>,
	invalid: string[],
	unknown: string[],
): GateSideSpec {
	const spec = emptyGateSide(side, root);
	for (const k of Object.keys(sideRaw)) {
		if (!GATE_SIDE_KEYS.includes(k)) unknown.push(`${side}.${k}`);
	}
	const commandsRaw = sideRaw.commands;
	if (root === null) {
		// 无该侧却声明了命令：无法给出缺省 cwd，整侧命令不采纳 + 定位到侧
		if (commandsRaw !== undefined && !(Array.isArray(commandsRaw) && commandsRaw.length === 0)) {
			invalid.push(side);
		}
	} else if (commandsRaw !== undefined) {
		if (!Array.isArray(commandsRaw)) invalid.push(`${side}.commands`);
		else {
			const ids = new Set<string>();
			for (const [i, c] of commandsRaw.entries()) {
				const cmd = resolveGateCommand(c, side, root, ids, labelSide, i, invalid, unknown);
				if (cmd) spec.commands.push(cmd);
			}
		}
	}
	if (sideRaw.trigger !== undefined) {
		const t = resolveGateTrigger(sideRaw.trigger, side, invalid, unknown);
		// trigger 非法 → 视同未声明（全纳）：多跑不少跑，与 fail-open 反向
		if (t) spec.trigger = t;
	}
	if (sideRaw.requires !== undefined) {
		// requires 是可执行文件名（不含路径分隔符 / 空白），探测与 spawn 用同一解析结果
		const r = salvageStringArray(sideRaw.requires, (s) => s.length > 0 && !/[\s/\\]/.test(s));
		if (!r.ok) invalid.push(`${side}.requires`);
		spec.requires = r.value;
	}
	if (sideRaw.env !== undefined) {
		if (!isPlainObject(sideRaw.env)) invalid.push(`${side}.env`);
		else {
			let bad = false;
			for (const [k, v] of Object.entries(sideRaw.env)) {
				if (GATE_ENV_KEY_RE.test(k) && typeof v === "string") spec.env[k] = v;
				else bad = true;
			}
			if (bad) invalid.push(`${side}.env`);
		}
	}
	if (sideRaw.parser !== undefined) {
		if (sideRaw.parser === "go-toolchain" || sideRaw.parser === "generic-path") {
			spec.parser = sideRaw.parser;
		} else invalid.push(`${side}.parser`);
	}
	return spec;
}

/**
 * `.pi/project.json` 的 `qualityGate` 原值 → 合法命令集（纯函数，不碰进程 / 文件系统）。
 *   - 节缺失（undefined）→ 两侧 commands 皆空、零提示（缺失提示 missing-quality-gate 由 loader 在文件层发出，与 missing-file 同层）
 *   - 整节非法（非对象 / sides 非对象）→ 两侧 commands 皆空 + invalid-quality-gate（提示一次，不另发 missing）
 *   - 侧级 / 命令级非法 → 丢弃该侧该命令 + 定位路径（design D8：一条写错不让整侧门禁消失）
 *   - 侧级缺省：commands [] / trigger 全纳 / requires [] / env {} / parser go-toolchain
 */
export function resolveGateCommands(
	raw: unknown,
	opts: ResolveGateCommandsOptions,
): ResolvedGateCommands {
	const invalid: string[] = [];
	const unknown: string[] = [];
	const finish = (gate: GateCommandSet): ResolvedGateCommands => {
		const warnings: ProfileWarning[] = [];
		if (invalid.length > 0) warnings.push({ reasonCode: "invalid-quality-gate", target: invalid.join(",") });
		if (unknown.length > 0) warnings.push({ reasonCode: "unknown-key", target: unknown.join(",") });
		return { gate, invalid, unknown, warnings };
	};
	if (raw === undefined) return finish(emptyGateCommandSet(opts.backendRoot, opts.frontendRoot));
	if (!isPlainObject(raw)) {
		invalid.push("qualityGate");
		return finish(emptyGateCommandSet(opts.backendRoot, opts.frontendRoot));
	}
	for (const k of Object.keys(raw)) if (k !== "sides") unknown.push(`qualityGate.${k}`);
	const sidesRaw = raw.sides;
	if (!isPlainObject(sidesRaw)) {
		invalid.push("qualityGate.sides");
		return finish(emptyGateCommandSet(opts.backendRoot, opts.frontendRoot));
	}
	for (const k of Object.keys(sidesRaw)) {
		if (!(GATE_SIDES as readonly string[]).includes(k)) unknown.push(`qualityGate.sides.${k}`);
	}
	const labelSide = new Map<string, GateSide>();
	const sides = {} as Record<GateSide, GateSideSpec>;
	for (const side of GATE_SIDES) {
		const root = side === "backend" ? opts.backendRoot : opts.frontendRoot;
		const sideRaw = sidesRaw[side];
		if (sideRaw === undefined) sides[side] = emptyGateSide(side, root);
		else if (!isPlainObject(sideRaw)) {
			invalid.push(side);
			sides[side] = emptyGateSide(side, root);
		} else sides[side] = resolveGateSide(sideRaw, side, root, labelSide, invalid, unknown);
	}
	return finish({ sides, labelSide });
}

/* ---------- harness / devProcess 求值（externalize-harness-hooks design D1 / D2 / D6） ---------- */

const HARNESS_KEYS = ["scripts", "commands", "docs", "checks"];
const HARNESS_SCRIPT_KEYS = ["root", "from", "overrides"];
const HARNESS_OVERRIDE_KEYS = ["script", "from"];
const HARNESS_DOCS_KEYS = ["root", "standardDir", "researchDir", "constitutionFile"];
const DEV_PROCESS_KEYS = ["patterns", "pidfiles", "startCommand"];
const DEV_PROCESS_PIDFILE_KEYS = ["dir", "names"];
/** 钩子名 / pidfile 名 / 命令模板键 = 纯名字：字母数字开头，无路径分隔符、空白与 shell 元字符 */
const PLAIN_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** 命令模板：非空、单行、无控制字符（只用于展示与复制执行，引擎不据此执行） */
const COMMAND_TEMPLATE_RE = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029]+$/;

function isPlainName(v: unknown): v is string {
	return typeof v === "string" && PLAIN_NAME_RE.test(v);
}

function isCommandTemplate(v: unknown): v is string {
	return typeof v === "string" && v.trim().length > 0 && COMMAND_TEMPLATE_RE.test(v);
}

function isHookFrom(v: unknown): v is HookScriptFrom {
	return v === "repo" || v === "package";
}

function regexCompiles(p: string): boolean {
	try {
		new RegExp(p);
		return true;
	} catch {
		return false;
	}
}

/**
 * harness.checks：门禁脚本自用参数。不透明对象——只校验「是对象」，内部键由脚本自行解释，
 * 扩展不重复定义 schema（否则消费方事实会有两个入口，且脚本加一个键就要改 TS）。
 */
function resolveHarnessChecks(raw: unknown, invalid: string[]): Record<string, unknown> {
	if (raw === undefined) return {};
	if (!isPlainObject(raw)) {
		invalid.push("harness.checks");
		return {};
	}
	return structuredClone(raw) as Record<string, unknown>;
}

function cloneHarness(h: HarnessSpec): HarnessSpec {
	return {
		scripts: {
			root: h.scripts.root,
			from: h.scripts.from,
			overrides: Object.fromEntries(Object.entries(h.scripts.overrides).map(([k, v]) => [k, { script: v.script, from: v.from }])),
		},
		commands: { ...h.commands },
		docs: { ...h.docs },
		checks: structuredClone(h.checks),
	};
}

function cloneDevProcess(d: DevProcessSpec): DevProcessSpec {
	return {
		patterns: [...d.patterns],
		pidfiles: d.pidfiles === null ? null : { dir: d.pidfiles.dir, names: [...d.pidfiles.names] },
		startCommand: d.startCommand,
	};
}

/** 来源枚举：缺省 repo；非法 → repo + 定位路径（spec「非法 harness 项不影响合法项」） */
function resolveHookFrom(raw: unknown, at: string, invalid: string[]): HookScriptFrom {
	if (raw === undefined) return "repo";
	if (isHookFrom(raw)) return raw;
	invalid.push(at);
	return "repo";
}

/** 脚本路径类字段（normalizeGateDir 口径：非绝对、无 ..、无空白 / shell 元字符）：缺失 → 缺省；非法 → 缺省 + 定位路径 */
function resolveScriptRelOrDefault(raw: unknown, fallback: string, at: string, invalid: string[]): string {
	if (raw === undefined) return fallback;
	const v = normalizeGateDir(raw);
	if (v === null) {
		invalid.push(at);
		return fallback;
	}
	return v || ".";
}

/** 文档 / 目录类字段（normalizeRepoRelativeDir 口径，与 domainDir 同纪律） */
function resolveDocRelOrDefault(raw: unknown, fallback: string | null, at: string, invalid: string[]): string | null {
	if (raw === undefined || raw === null) return fallback;
	const v = normalizeRepoRelativeDir(raw);
	if (v === null) {
		invalid.push(at);
		return fallback;
	}
	return v;
}

function resolveHarnessScripts(raw: unknown, invalid: string[], unknown: string[]): HarnessScriptsSpec {
	const spec: HarnessScriptsSpec = {
		root: DEFAULT_HARNESS_SCRIPTS.root,
		from: DEFAULT_HARNESS_SCRIPTS.from,
		overrides: {},
	};
	if (raw === undefined) return spec;
	if (!isPlainObject(raw)) {
		invalid.push("harness.scripts");
		return spec;
	}
	for (const k of Object.keys(raw)) if (!HARNESS_SCRIPT_KEYS.includes(k)) unknown.push(`harness.scripts.${k}`);
	spec.from = resolveHookFrom(raw.from, "harness.scripts.from", invalid);
	spec.root = resolveScriptRelOrDefault(raw.root, DEFAULT_HARNESS_SCRIPTS.root, "harness.scripts.root", invalid);
	if (raw.overrides === undefined) return spec;
	const ov = raw.overrides;
	if (!isPlainObject(ov)) {
		invalid.push("harness.scripts.overrides");
		return spec;
	}
	for (const [name, ent] of Object.entries(ov)) {
		const at = `harness.scripts.overrides.${name}`;
		if (!isPlainName(name) || !isPlainObject(ent)) {
			invalid.push(at);
			continue;
		}
		for (const k of Object.keys(ent)) if (!HARNESS_OVERRIDE_KEYS.includes(k)) unknown.push(`${at}.${k}`);
		// script 是相对其基准根的完整路径（可带子目录），不再追加默认 root
		const script = normalizeGateDir(ent.script);
		if (script === null || script === "") {
			invalid.push(`${at}.script`);
			continue;
		}
		if (!isHookFrom(ent.from)) {
			invalid.push(`${at}.from`);
			continue;
		}
		spec.overrides[name] = { script, from: ent.from };
	}
	return spec;
}

/** 命令模板：内置键全覆盖缺省；用户值合法则覆盖，非法 → 内置键保留缺省 / 自定义键丢弃 + 定位路径 */
function resolveHarnessCommands(raw: unknown, invalid: string[]): Record<string, string> {
	const out: Record<string, string> = { ...DEFAULT_HARNESS_COMMANDS };
	if (raw === undefined) return out;
	if (!isPlainObject(raw)) {
		invalid.push("harness.commands");
		return out;
	}
	for (const [k, v] of Object.entries(raw)) {
		if (isPlainName(k) && isCommandTemplate(v)) out[k] = v;
		else invalid.push(`harness.commands.${isPlainName(k) ? k : "<key>"}`);
	}
	return out;
}

function resolveHarnessDocs(raw: unknown, invalid: string[], unknown: string[]): HarnessDocsSpec {
	const d = DEFAULT_HARNESS_DOCS;
	if (raw === undefined) return { ...d };
	if (!isPlainObject(raw)) {
		invalid.push("harness.docs");
		return { ...d };
	}
	for (const k of Object.keys(raw)) if (!HARNESS_DOCS_KEYS.includes(k)) unknown.push(`harness.docs.${k}`);
	return {
		root: resolveDocRelOrDefault(raw.root, d.root, "harness.docs.root", invalid),
		standardDir: resolveDocRelOrDefault(raw.standardDir, d.standardDir, "harness.docs.standardDir", invalid),
		researchDir: resolveDocRelOrDefault(raw.researchDir, d.researchDir, "harness.docs.researchDir", invalid),
		constitutionFile: resolveDocRelOrDefault(raw.constitutionFile, d.constitutionFile, "harness.docs.constitutionFile", invalid),
	};
}

/** devProcess 求值：空 patterns / null pidfiles / null startCommand 是合法中性值；
 * 非字符串 / 空串 / 编译不过的正则逐项丢弃并提示，pidfile 名只接受纯文件名。 */
function resolveDevProcess(raw: unknown, invalid: string[], unknown: string[]): DevProcessSpec {
	const d = DEFAULT_DEV_PROCESS;
	const spec = cloneDevProcess(d);
	if (raw === undefined) return spec;
	if (!isPlainObject(raw)) {
		invalid.push("devProcess");
		return spec;
	}
	for (const k of Object.keys(raw)) if (!DEV_PROCESS_KEYS.includes(k)) unknown.push(`devProcess.${k}`);
	if (raw.patterns !== undefined) {
		if (!Array.isArray(raw.patterns)) invalid.push("devProcess.patterns");
		else {
			const kept = raw.patterns.filter((p): p is string => typeof p === "string" && p.length > 0 && regexCompiles(p));
			if (kept.length !== raw.patterns.length) invalid.push("devProcess.patterns");
			spec.patterns = kept;
		}
	}
	if (raw.pidfiles !== undefined && raw.pidfiles !== null) {
		if (!isPlainObject(raw.pidfiles)) invalid.push("devProcess.pidfiles");
		else {
			for (const k of Object.keys(raw.pidfiles)) {
				if (!DEV_PROCESS_PIDFILE_KEYS.includes(k)) unknown.push(`devProcess.pidfiles.${k}`);
			}
			const dir = resolveDocRelOrDefault(raw.pidfiles.dir, null, "devProcess.pidfiles.dir", invalid);
			let names: string[] = [];
			if (raw.pidfiles.names !== undefined) {
				if (!Array.isArray(raw.pidfiles.names)) invalid.push("devProcess.pidfiles.names");
				else {
					names = raw.pidfiles.names.filter(isPlainName);
					if (names.length !== raw.pidfiles.names.length) invalid.push("devProcess.pidfiles.names");
				}
			}
			spec.pidfiles = dir === null ? null : { dir, names };
		}
	}
	if (raw.startCommand !== undefined && raw.startCommand !== null) {
		if (isCommandTemplate(raw.startCommand)) spec.startCommand = raw.startCommand;
		else invalid.push("devProcess.startCommand");
	}
	return spec;
}

export interface ResolvedHarnessDevProcess {
	harness: HarnessSpec;
	devProcess: DevProcessSpec;
	/** invalid-harness / invalid-dev-process 的定位路径 */
	invalid: string[];
	/** 两节内的未知键（并入 profile 的 unknown-key 提示） */
	unknown: string[];
	/** 每节至多一条提示，由 loader 去重落账 */
	warnings: ProfileWarning[];
}

/** `.pi/project.json` 的 `harness` / `devProcess` 原值 → 合法配置（纯函数，不碰文件系统 / 进程） */
export function resolveHarnessDevProcess(harnessRaw: unknown, devRaw: unknown): ResolvedHarnessDevProcess {
	const invalid: string[] = [];
	const devInvalid: string[] = [];
	const unknown: string[] = [];
	const warnings: ProfileWarning[] = [];
	let harness: HarnessSpec;
	if (harnessRaw === undefined) harness = cloneHarness(DEFAULT_HARNESS);
	else if (!isPlainObject(harnessRaw)) {
		invalid.push("harness");
		harness = cloneHarness(DEFAULT_HARNESS);
	} else {
		for (const k of Object.keys(harnessRaw)) if (!HARNESS_KEYS.includes(k)) unknown.push(`harness.${k}`);
		harness = {
			scripts: resolveHarnessScripts(harnessRaw.scripts, invalid, unknown),
			commands: resolveHarnessCommands(harnessRaw.commands, invalid),
			docs: resolveHarnessDocs(harnessRaw.docs, invalid, unknown),
			checks: resolveHarnessChecks(harnessRaw.checks, invalid),
		};
	}
	if (invalid.length > 0) warnings.push({ reasonCode: "invalid-harness", target: invalid.join(",") });
	const devProcess = resolveDevProcess(devRaw, devInvalid, unknown);
	if (devInvalid.length > 0) warnings.push({ reasonCode: "invalid-dev-process", target: devInvalid.join(",") });
	return { harness, devProcess, invalid: [...invalid, ...devInvalid], unknown, warnings };
}

/* ---------- 解析 ---------- */

/** 配置层的日期形状校验；拒绝日历上不存在的日期。 */
function normalizeIntentDate(raw: unknown): string | null {
	if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
	const time = Date.parse(raw);
	return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== raw ? null : raw;
}

function resolveIntentGate(raw: unknown): IntentGateSpec {
	if (raw === undefined) return { cutoverDate: null, invalid: false };
	if (!isPlainObject(raw)) return { cutoverDate: null, invalid: true };
	if (raw.cutoverDate === undefined) return { cutoverDate: null, invalid: false };
	const cutoverDate = normalizeIntentDate(raw.cutoverDate);
	return { cutoverDate, invalid: cutoverDate === null };
}

/** 消费仓根由 change 目录向上找，不使用脚本所在的 pi-harness 包根。 */
function consumerRootOf(changeDir: string): string | null {
	let dir = resolve(changeDir);
	while (true) {
		if (existsSync(join(dir, ".git")) || existsSync(join(dir, ".pi/project.json"))) return dir;
		const parent = dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
}

function createdDateOf(repoRoot: string, changeDir: string): { createdDate: string | null; createdSource: CreatedDateSource } {
	try {
		const yaml = readFileSync(join(changeDir, ".openspec.yaml"), "utf8");
		const raw = yaml.match(/^created:[ \t]*["']?(\d{4}-\d{2}-\d{2})["']?[ \t]*(?:#.*)?$/m)?.[1];
		const createdDate = normalizeIntentDate(raw);
		if (createdDate) return { createdDate, createdSource: "openspec-yaml" };
	} catch { /* 缺文件 / 不可读：继续回退 */ }
	try {
		const rel = relative(repoRoot, changeDir).split(sep).join("/");
		const out = execFileSync("git", ["log", "--diff-filter=A", "--reverse", "--format=%cs", "--", rel], {
			cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000,
		});
		const createdDate = normalizeIntentDate(out.split(/\r?\n/).find((line) => line.trim() !== ""));
		if (createdDate) return { createdDate, createdSource: "git-first-commit" };
	} catch { /* 非 git 仓 / 无提交：继续回退 */ }
	let min: number | null = null;
	const walk = (dir: string): void => {
		let entries;
		try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
		for (const entry of entries) {
			if (entry.name === ".git") continue;
			const file = join(dir, entry.name);
			if (entry.isDirectory()) walk(file);
			else if (entry.isFile()) {
				try { const mtime = statSync(file).mtimeMs; if (min === null || mtime < min) min = mtime; } catch { /* 文件消失：跳过 */ }
			}
		}
	};
	walk(changeDir);
	if (min === null) return { createdDate: null, createdSource: "unknown" };
	const d = new Date(min);
	const pad = (n: number) => String(n).padStart(2, "0");
	return { createdDate: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, createdSource: "dir-mtime" };
}

/** D6 日期判档：切换日与建档日只在这里解析，脚本不复制规则。 */
export function resolveIntentGateDates(changeDir: string): IntentGateDates & { repoRoot: string | null } {
	const dir = resolve(changeDir);
	const repoRoot = consumerRootOf(dir);
	const profile = repoRoot ? getProjectProfile(repoRoot) : null;
	const created = createdDateOf(repoRoot ?? dir, dir);
	const gate = profile ? intentGateOf(profile) : { cutoverDate: null, invalid: false };
	return {
		repoRoot,
		cutoverDate: gate.cutoverDate,
		...created,
		invalidIntentGate: gate.invalid,
	};
}

function defaultProfile(): ProjectProfile {
	const profile: ProjectProfile = {
		backendRoot: PROJECT_PROFILE_DEFAULTS.backendRoot,
		frontendRoot: PROJECT_PROFILE_DEFAULTS.frontendRoot,
		ignorePaths: [],
		domains: [...PROJECT_PROFILE_DEFAULTS.domains],
		source: "default",
		qualityGate: cloneGateCommandSet(PROJECT_PROFILE_DEFAULTS.qualityGate),
		testScopeGuardAdapter: PROJECT_PROFILE_DEFAULTS.testScopeGuardAdapter,
		harness: cloneHarness(DEFAULT_HARNESS),
		devProcess: cloneDevProcess(DEFAULT_DEV_PROCESS),
	};
	intentGateSpecs.set(profile, { cutoverDate: null, invalid: false });
	return profile;
}

function buildProfile(obj: Record<string, unknown>): {
	profile: ProjectProfile;
	warnings: ProfileWarning[];
} {
	const warnings: ProfileWarning[] = [];
	const profile: ProjectProfile = {
		backendRoot: null,
		frontendRoot: null,
		ignorePaths: [],
		domains: [...PROJECT_PROFILE_DEFAULTS.domains],
		source: "file",
		qualityGate: cloneGateCommandSet(PROJECT_PROFILE_DEFAULTS.qualityGate),
		testScopeGuardAdapter: PROJECT_PROFILE_DEFAULTS.testScopeGuardAdapter,
		harness: cloneHarness(DEFAULT_HARNESS),
		devProcess: cloneDevProcess(DEFAULT_DEV_PROCESS),
	};
	intentGateSpecs.set(profile, resolveIntentGate(obj.intentGate));

	const stackRaw = obj.stack;
	if (stackRaw === undefined) warnings.push({ reasonCode: "missing-stack" });
	else if (!isPlainObject(stackRaw)) {
		warnings.push({ reasonCode: "invalid-stack" });
	}
	const stack: Record<string, unknown> = isPlainObject(stackRaw) ? stackRaw : {};

	// backend 无显式空值语义；缺失 / 非字符串 / 绝对 / 含 .. 都按无后端侧处理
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

	const domains = obj.domains;
	if (domains !== undefined) {
		if (Array.isArray(domains) && domains.every((d) => typeof d === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(d))) {
			profile.domains = [...new Set(domains)];
		} else {
			warnings.push({ reasonCode: "invalid-domains" });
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

	// 门禁命令集（migrate-gate-to-config D1/D13）：节缺失 → 空命令集 + missing-quality-gate；
	// 整节非法 → 空命令集 + invalid-quality-gate（不再附 missing）；命令级非法 → 丢弃 + 提示。
	// 文件本身缺失走 missing-file、JSON 读坏/语法坏走 invalid-json（见 getProjectProfile / readProfile），
	// 两者都不把「无法判定存在性」报成「没有这个节」。布局先解析完再求值（命令 cwd 缺省 = 侧根）。
	if (obj.qualityGate === undefined) warnings.push({ reasonCode: "missing-quality-gate" });
	const gate = resolveGateCommands(obj.qualityGate, {
		backendRoot: profile.backendRoot,
		frontendRoot: profile.frontendRoot,
	});
	profile.qualityGate = gate.gate;
	warnings.push(...gate.warnings.filter((w) => w.reasonCode !== "unknown-key"));

	// 全量测试守卫适配器（design D7）：缺省 go-test；其它取值视同 go-test + 提示
	const unknown = [...collectUnknownKeys(obj), ...gate.unknown];
	const guardRaw = obj.testScopeGuard;
	if (guardRaw !== undefined) {
		let adapter: unknown;
		if (!isPlainObject(guardRaw)) {
			warnings.push({ reasonCode: "invalid-test-scope-guard", target: "testScopeGuard" });
			adapter = undefined;
		} else {
			for (const k of Object.keys(guardRaw)) if (k !== "adapter") unknown.push(`testScopeGuard.${k}`);
			adapter = guardRaw.adapter;
		}
		if (adapter === "go-test" || adapter === "off") profile.testScopeGuardAdapter = adapter;
		else if (adapter !== undefined) {
			warnings.push({ reasonCode: "invalid-test-scope-guard", target: "testScopeGuard.adapter" });
		}
	}

	// 钩子脚本 / dev 进程两节（externalize-harness-hooks D1 / D6）：可选；非法逐项丢弃 + 各提示一次；
	// 未声明 = 内置缺省（逐字节等价外置前）；节内未知键并入 unknown-key
	const harnessDev = resolveHarnessDevProcess(obj.harness, obj.devProcess);
	profile.harness = harnessDev.harness;
	profile.devProcess = harnessDev.devProcess;
	warnings.push(...harnessDev.warnings);
	unknown.push(...harnessDev.unknown);

	if (unknown.length > 0) {
		warnings.push({ reasonCode: "unknown-key", target: unknown.join(",") });
	}

	return { profile, warnings };
}

function invalidJsonProfile(): ProjectProfile {
	const profile = defaultProfile();
	intentGateSpecs.set(profile, { cutoverDate: null, invalid: true });
	return profile;
}

function readProfile(repoRoot: string): {
	profile: ProjectProfile;
	warnings: ProfileWarning[];
} {
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(join(repoRoot, PROFILE_REL), "utf8"));
	} catch {
		// 读失败 / JSON 非法：整份配置视同缺失（逐字段抢救只会得到半套真相）。
		// 只报 invalid-json：qualityGate 是否存在无法判定，「无法判定」≠「没有节」
		// （migrate-gate-to-config D13），因此不再附 missing-quality-gate。
		return { profile: invalidJsonProfile(), warnings: [{ reasonCode: "invalid-json" }] };
	}
	if (!isPlainObject(raw)) {
		return { profile: invalidJsonProfile(), warnings: [{ reasonCode: "invalid-json" }] };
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

/** 返回值与缓存隔离：调用方改 ignorePaths / 命令集不会污染后续会话 */
function cloneProfile(p: ProjectProfile): ProjectProfile {
	const clone: ProjectProfile = {
		backendRoot: p.backendRoot,
		frontendRoot: p.frontendRoot,
		ignorePaths: [...p.ignorePaths],
		domains: [...p.domains],
		source: p.source,
		qualityGate: cloneGateCommandSet(p.qualityGate),
		testScopeGuardAdapter: p.testScopeGuardAdapter,
		harness: cloneHarness(p.harness),
		devProcess: cloneDevProcess(p.devProcess),
	};
	intentGateSpecs.set(clone, { ...intentGateOf(p) });
	return clone;
}

function cloneGateCommand(c: GateCommandSpec): GateCommandSpec {
	const base = {
		side: c.side,
		id: c.id,
		kind: c.kind,
		label: c.label,
		cwd: c.cwd,
		timeoutMs: c.timeoutMs,
		shortCircuit: c.shortCircuit ? { onOutputIncludes: [...c.shortCircuit.onOutputIncludes], scope: c.shortCircuit.scope } : null,
	};
	return c.selector
		? { ...base, argv: null, selector: { ...c.selector, args: [...c.selector.args] } }
		: { ...base, argv: [...(c as GateArgvCommand).argv], selector: null };
}

function cloneGateCommandSet(g: GateCommandSet): GateCommandSet {
	const side = (s: GateSideSpec): GateSideSpec => ({
		side: s.side,
		root: s.root,
		commands: s.commands.map(cloneGateCommand),
		trigger: s.trigger
			? {
				includeSuffixes: [...s.trigger.includeSuffixes],
				includeNames: [...s.trigger.includeNames],
				excludeSuffixes: [...s.trigger.excludeSuffixes],
				}
			: null,
		requires: [...s.requires],
		env: { ...s.env },
		parser: s.parser,
	});
	return {
		sides: { backend: side(g.sides.backend), frontend: side(g.sides.frontend) },
		labelSide: new Map(g.labelSide),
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
		else read = { profile: defaultProfile(), warnings: [{ reasonCode: "missing-file" }, { reasonCode: "missing-quality-gate" }] };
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
		gateWarned.clear();
		return;
	}
	cache.delete(resolve(repoRoot));
}

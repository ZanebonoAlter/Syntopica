/**
 * subagent-question-guard.ts — pi extension：子线程禁止中途用 ask_user_question 提问
 *
 * 背景（2026-12-03 用户拍板）：子线程调 ask_user_question 会把任务原地挂住——问卷只
 * 在**子线程自己的会话**里渲染，主会话看不到；用户不翻到那个子线程就一直没人回答。
 * 会话日志实测（2026-11-20 起 Syntopica 全部会话）：主会话 131 次调用都正常（长间隔是
 * 用户离开），子线程仅 5 次里就有 1 次卡满 7h26m（impl-medium，12-02 16:32 → 23:58）。
 *
 * 试过但无效的两条路（2026-12-03 实测，别再试）：
 *   ① ask-user 插件自带的 reconcile 只在 `ctx.hasUI === false` 才摘工具，pi-web 子会话
 *      hasUI 恒为 true；
 *   ② agent frontmatter 的 `disallowed_tools:` / `exclude_extensions:` 在本机
 *      pi-web 0.20.0 + @tintinweb/pi-subagents 0.26.3 组合下对 **extension 工具**不生效
 *      （内置工具生效：`disallowed_tools: bash` 能摘掉 bash；同法摘 ask_user_question /
 *      todo / codegraph_search 全部照旧存在且可调用）。工具热更新本身是好的（改 `tools:`
 *      立刻生效），所以不是缓存问题，是这条路径没把 denylist 传给扩展工具的 scope 过滤。
 *
 * 工具名单（2026-12-xx 扩）：用户另装了变体包 @agegr/pi-ask-user，注册的工具名是
 * `ask_user`（旧包 @juicesharp/rpiv-ask-user-question 注册 `ask_user_question`，两包同时在
 * ~/.pi/agent/settings.json 的 packages 里）。变体挂起机制相同（问卷在子线程会话内渲染），
 * 故守卫改为按名单拦截：名单里任何一个名字都走同样的两道防线。以后再加同类包，
 * 只需往 TOOL_NAMES 追加注册名即可。
 *
 * 因此改在 harness 层硬拦（本文件），两道：
 *   ① before_agent_start：子线程把 ask_user_question 从 active tools 摘掉（模型看不到，
 *      不自作聪明选它）；best-effort——ask-user 插件可能在更晚的 handler 里加回来。
 *   ② tool_call：子线程调用一律 block，reason 直接教模型「把待定问题写进最终报告」。
 *      这一道是硬保证：不管工具在不在列表里，都不会挂起。
 *
 * 主会话完全不受影响（isChildSession 判定同源 lib/child-session：session header 的
 * parentSession，pi-web Agent 派发的子会话 header 带该字段）。
 *
 * 逃生口：SUBAGENT_QUESTION_GUARD=off（当前 pi 进程内关闭本守卫）。
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isChildSession } from "./lib/child-session";
import { logEvent } from "./lib/harness-log";
import { logPolicyDecision } from "./lib/policy-decision";

/** 问卷类工具注册名清单：旧包 ask_user_question + 变体包 @agegr/pi-ask-user 的 ask_user */
const TOOL_NAMES = ["ask_user_question", "ask_user"] as const;
const POLICY = "subagent-question-guard";
const MODE_OFF = process.env.SUBAGENT_QUESTION_GUARD === "off";

/** block reason：模型看到的就是这段话，必须给出可执行的替代动作 */
const BLOCK_REASON =
	"子线程不能中途向用户提问（ask_user / ask_user_question 等问卷类工具已禁用）：问卷只在" +
	"子线程自己的会话里弹出，主会话看不见，任务会一直挂到有人翻到该会话（实测最长 7 小时 26 分）。" +
	"需要用户拍板的事写进最终报告，由主线程转达；能自行判断的按最保守方案继续做并注明理由。";

/** pi 的 active-tools API 在 ExtensionAPI 上，但类型面按可选读，避免版本差异炸加载 */
type ActiveToolsApi = {
	getActiveTools?: () => string[];
	setActiveTools?: (names: string[]) => void;
};

/** ctx 的最小判定面（实测 shape，缺字段时按非子线程处理，失败方向安全） */
type GuardCtx = {
	cwd?: string;
	sessionManager?: { getSessionId?: () => string | undefined };
};

export default function subagentQuestionGuard(pi: ExtensionAPI): void {
	if (MODE_OFF) return;

	const tools = pi as unknown as ActiveToolsApi;

	const stripFromChild = (ctx: unknown): void => {
		if (!isChildSession(ctx as never)) return;
		if (!tools.getActiveTools || !tools.setActiveTools) return;
		const active = tools.getActiveTools();
		const present = active.filter((name) => (TOOL_NAMES as readonly string[]).includes(name));
		if (present.length === 0) return;
		tools.setActiveTools(active.filter((name) => !(TOOL_NAMES as readonly string[]).includes(name)));
		// 可观测性：摘除动作落一行（ask-user 插件可能在更晚的 handler 里加回来，
		// 有无这行是区分「守卫没加载」与「加载了但被反注册」的唯一证据）
		const guardCtx = ctx as unknown as GuardCtx;
		logEvent(guardCtx.cwd ?? process.cwd(), {
			sessionId: guardCtx.sessionManager?.getSessionId?.() ?? "unknown",
			kind: "subagent_question_guard.strip",
			payload: { tool: present },
		});
	};

	pi.on("before_agent_start", async (_event, ctx) => {
		stripFromChild(ctx);
	});

	pi.on("tool_call", async (event, ctx) => {
		if (!(TOOL_NAMES as readonly string[]).includes(event.toolName)) return;
		if (!isChildSession(ctx as never)) return;
		const guardCtx = ctx as unknown as GuardCtx;
		try {
			logPolicyDecision(guardCtx.cwd ?? process.cwd(), {
				policy: POLICY,
				action: "block",
				reasonCode: "subagent-ask-user-blocked",
				sessionId: guardCtx.sessionManager?.getSessionId?.() ?? "unknown",
				target: event.toolName,
			});
		} catch (err) {
			// 记账是旁路，失败不能让守卫失效
			console.warn(`[${POLICY}] policy.decision 记账异常（旁路忽略）：${String(err)}`);
		}
		return { block: true, reason: BLOCK_REASON };
	});
}

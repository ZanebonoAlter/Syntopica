import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isChildSession } from "./lib/child-session";
import { logPolicyDecision } from "./lib/policy-decision";

const POLICY = "subagent-context-guard";
const DEFAULT_THRESHOLD = 300000;
const FUSE = 3;

const done = new Map<string, boolean>(); // false: 已标记待落盘；true: 已看到落盘
const pending = new Set<string>();

type ChildCtx = NonNullable<Parameters<typeof isChildSession>[0]>;
type GuardCtx = ChildCtx & {
	cwd: string;
	sessionManager?: ChildCtx["sessionManager"] & {
		getEntries?: () => readonly { type: string; customType?: string }[];
	};
	getContextUsage?: () => { tokens: number | null; contextWindow: number } | undefined;
};

function loadThreshold(cwd: string): number | null {
	try {
		const v: unknown = JSON.parse(readFileSync(join(cwd, ".pi/harness.json"), "utf8"))
			?.subagentContextGuardThresholdTokens;
		if (typeof v === "number" && !Number.isNaN(v)) return v <= 0 ? null : Math.floor(v);
	} catch {
		// 文件缺失或无法解析时照常使用默认值。
	}
	return DEFAULT_THRESHOLD;
}

function hasReminder(ctx: GuardCtx): boolean {
	const entries = ctx.sessionManager?.getEntries?.();
	if (!Array.isArray(entries)) return false;
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry.type === "custom_message" && entry.customType === POLICY) return true;
	}
	return false;
}

export default function subagentContextGuard(pi: ExtensionAPI): void {
	if (process.env.SUBAGENT_CONTEXT_GUARD === "off") return;

	pi.on("turn_end", (event, ctx: GuardCtx) => {
		try {
			if (!isChildSession(ctx)) return;
			const sid = ctx.sessionManager?.getSessionId?.();
			if (!sid) return;
			const status = done.get(sid);
			if (status === true) return;
			if (status === false) {
				// 上轮的 steer 此时应已落盘；这条分支只核实落盘，不再投递。
				if (hasReminder(ctx)) {
					done.set(sid, true);
					pending.delete(sid);
				}
				return;
			}
			if (event.toolResults.length === 0) return;
			const cfg = loadThreshold(ctx.cwd);
			if (cfg === null) return;
			const usage = ctx.getContextUsage?.();
			if (usage?.tokens == null) return;
			const { tokens, contextWindow: window } = usage;
			const limit = window > 0 ? Math.min(cfg, Math.floor(window / 2)) : cfg;
			if (tokens <= limit) return;
			if (hasReminder(ctx)) {
				done.set(sid, true);
				pending.delete(sid);
				return;
			}
			if (pending.size >= FUSE) return;

			done.set(sid, false);
			const content = `【上下文已较长】本子线程当前上下文约 ${tokens} token（提醒阈值 ${limit}，模型窗口 ${window}）。
- 剩余工作不多：继续做完，正常交付，不必理会本条。
- 剩余工作还多（还要改多个文件 / 多轮调试）：不要再往下铺。按 docs/reference/开发执行规范.md §0.6「主线程纪律」的交接摘要模板结束本轮并交回主线程——摘要写给主线程用，必含：已确认决策 / 已落盘文件 / 本轮问题 / 下一轮要做 / 红线 digest。主线程会带摘要另派新线程接续，不要自己再拉长本轮。
不要为了省上下文跳过门禁或省略验证。`;
			pi.sendMessage({ customType: POLICY, content, display: true }, { deliverAs: "steer" });
			pending.add(sid);
			logPolicyDecision(ctx.cwd, {
				sessionId: sid,
				policy: POLICY,
				action: "warn",
				reasonCode: "context-high",
				target: `${tokens}/${window}`,
			});
		} catch (err) {
			console.warn(`[${POLICY}] fail-open`, err);
		}
	});

	pi.on("agent_end", (_event, ctx: GuardCtx) => {
		try {
			const sid = ctx.sessionManager?.getSessionId?.();
			if (sid) pending.delete(sid);
		} catch (err) {
			console.warn(`[${POLICY}] fail-open`, err);
		}
	});

	pi.on("session_shutdown", (_event, ctx: GuardCtx) => {
		try {
			const sid = ctx.sessionManager?.getSessionId?.();
			if (!sid) return;
			done.delete(sid);
			pending.delete(sid);
		} catch (err) {
			console.warn(`[${POLICY}] fail-open`, err);
		}
	});
}

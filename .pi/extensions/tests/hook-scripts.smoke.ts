import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fillCommandVars, precheckHookScript, renderCommand, resolveHookScript } from "../lib/hook-scripts.ts";
import { getProjectProfile, resolveHarnessDevProcess } from "../lib/project-profile.ts";
import { buildStageRouting } from "../lib/stage.ts";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "hook-scripts-smoke-")));
const repoRoot = join(tmp, "repo");
const pkgRoot = join(tmp, "package");
const checked = (name: string, run: () => void) => { run(); console.log(`✅ ${name}`); };
const sources = { repoRoot, packageRoot: pkgRoot };
const expectedCommands = {
	"archive-readiness": "bash {scripts}/archive-readiness.sh {change}",
	"concurrency-status": "bash {scripts}/concurrency-status.sh {change}",
	"constraint-digest": "bash {scripts}/constraint-digest.sh --brief --domains {domain}",
	"test-patrol-register": "bash {scripts}/test-patrol.sh --register {test_id} --context {change}",
	"test-patrol-report": "bash {scripts}/test-patrol.sh --report",
	"router-discipline": 'bash {scripts}/router-discipline.sh --excuse "{reason}"',
	"dev-process": "{startCommand}",
};

try {
	mkdirSync(join(repoRoot, ".pi"), { recursive: true });
	const subdir = join(repoRoot, "src");
	mkdirSync(subdir);
	execFileSync("git", ["init", "-q"], { cwd: repoRoot });
	const profileFile = join(repoRoot, ".pi/project.json");
	writeFileSync(profileFile, JSON.stringify({ stack: { backend: { root: "backend-go" }, frontend: { root: "front" } }, qualityGate: { sides: {} } }));
	const defaults = getProjectProfile(repoRoot);
	checked("中性缺省：harness 保留脚本约定与命令模板，docs 全部 null", () => {
		assert.deepEqual(defaults.harness, {
			scripts: { root: "scripts/harness", from: "repo", overrides: {} },
			commands: expectedCommands,
			docs: { root: null, standardDir: null, researchDir: null, constitutionFile: null },
			checks: {},
		});
	});
	checked("中性缺省：devProcess 不认领进程、不读 pidfile、不引用启动命令", () => {
		assert.deepEqual(defaults.devProcess, { patterns: [], pidfiles: null, startCommand: null });
	});
	const consumerFacts = resolveHarnessDevProcess(
		{ docs: { standardDir: "docs/reference/standard", researchDir: "docs/research", constitutionFile: "AGENTS.md" } },
		{
			patterns: [
				/go run .*cmd\/server\/main\.go/.source,
				/\.cache\/go-build\/.*\/main$/.source,
				/\bsh -c nuxt dev\b/.source,
				/nuxt\.mjs dev\b/.source,
				/@nuxt\+cli.*dev\/index\.mjs/.source,
				/\bpnpm dev\b/.source,
				/\bagent-browser\b/.source,
				/--user-data-dir=\/tmp\/agent-browser-chrome-/.source,
			],
			pidfiles: { dir: ".pi/run", names: ["backend.pgid", "front.pgid"] },
			startCommand: "bash scripts/dev/start-dev.sh",
		},
	);
	checked("消费方事实夹具：三个文档根与八条 dev 正则逐项生效", () => {
		const consumerRoot = join(tmp, "consumer");
		mkdirSync(join(consumerRoot, ".pi"), { recursive: true });
		const consumerFile = join(consumerRoot, ".pi/project.json");
		writeFileSync(consumerFile, JSON.stringify({
			stack: { backend: { root: "backend-go" }, frontend: { root: "front" } }, qualityGate: { sides: {} },
			harness: { docs: consumerFacts.harness.docs }, devProcess: {
				patterns: consumerFacts.devProcess.patterns, pidfiles: consumerFacts.devProcess.pidfiles,
				startCommand: consumerFacts.devProcess.startCommand,
			},
		}));
		const actual = getProjectProfile(consumerRoot);
		assert.deepEqual(actual.harness.docs, consumerFacts.harness.docs);
		assert.deepEqual(actual.devProcess, consumerFacts.devProcess);
	});
	checked("显式配置：文档根与八条 dev 正则源保留声明顺序", () => {
		assert.deepEqual(consumerFacts.harness.docs, { root: null, standardDir: "docs/reference/standard", researchDir: "docs/research", constitutionFile: "AGENTS.md" });
		assert.deepEqual(consumerFacts.devProcess.patterns, [
			/go run .*cmd\/server\/main\.go/.source,
			/\.cache\/go-build\/.*\/main$/.source,
			/\bsh -c nuxt dev\b/.source,
			/nuxt\.mjs dev\b/.source,
			/@nuxt\+cli.*dev\/index\.mjs/.source,
			/\bpnpm dev\b/.source,
			/\bagent-browser\b/.source,
			/--user-data-dir=\/tmp\/agent-browser-chrome-/.source,
		]);
		assert.deepEqual(consumerFacts.devProcess.pidfiles, { dir: ".pi/run", names: ["backend.pgid", "front.pgid"] });
		assert.equal(consumerFacts.devProcess.startCommand, "bash scripts/dev/start-dev.sh");
		assert.deepEqual(consumerFacts.warnings, []);
	});
	checked("缺失 stack 与缺失 docs/devProcess 互不干扰：仅布局为 null，无非法配置告警", () => {
		writeFileSync(profileFile, "{}");
		const profile = getProjectProfile(repoRoot);
		assert.equal(profile.backendRoot, null);
		assert.equal(profile.frontendRoot, null);
		assert.deepEqual(profile.harness.docs, { root: null, standardDir: null, researchDir: null, constitutionFile: null });
		assert.deepEqual(profile.devProcess, { patterns: [], pidfiles: null, startCommand: null });
		assert.deepEqual(resolveHarnessDevProcess(undefined, undefined).warnings, []);
	});
	const validScripts = {
		root: "hooks", from: "package",
		overrides: { "doc-impact.sh": { script: "scripts/harness/doc-impact.sh", from: "repo" } },
	};
	const custom = (harness: unknown) => ({ ...defaults, harness: resolveHarnessDevProcess(harness, undefined).harness });
	const packageProfile = custom({ scripts: validScripts });
	const touchless = { ...sources, exists: () => true, realpath: (p: string) => p };
	checked("解析：从仓库子目录调用缺省钩子，路径只拼一次、cwd 为仓库根", () => {
		const expected = join(repoRoot, "scripts/harness/x.sh");
		assert.deepEqual(resolveHookScript("x.sh", { cwd: subdir, profile: defaults, exists: (p) => p === expected }),
			{ ok: true, path: expected, cwd: repoRoot });
	});
	checked("解析：未显式传入兼容根时，从 cwd 取仓根或回退 cwd", () => {
		for (const [cwd, root] of [[subdir, repoRoot], [tmp, tmp]]) {
			assert.deepEqual(resolveHookScript("x.sh", { cwd, profile: packageProfile, exists: () => true, realpath: (p) => p }),
				{ ok: true, path: join(root, "hooks/x.sh"), cwd: root });
		}
	});
	checked("解析：包来源用包根拼接，cwd 仍是消费仓库", () => {
		assert.deepEqual(resolveHookScript("x.sh", { ...touchless, profile: packageProfile }),
			{ ok: true, path: join(pkgRoot, "hooks/x.sh"), cwd: repoRoot });
	});
	checked("解析：overrides 换回仓库根，script 是完整相对路径，不追加任何 root", () => {
		assert.deepEqual(resolveHookScript("doc-impact.sh", { ...touchless, profile: packageProfile }),
			{ ok: true, path: join(repoRoot, "scripts/harness/doc-impact.sh"), cwd: repoRoot });
	});
	checked("解析：对象继承键不是脚本覆盖项", () => {
		assert.deepEqual(resolveHookScript("constructor", { ...touchless, profile: defaults }),
			{ ok: true, path: join(repoRoot, "scripts/harness/constructor"), cwd: repoRoot });
	});
	const entry = { name: "x.sh", script: "x.sh", rootDir: null, from: "package" as const };
	checked("解析：非法 root 或 script 在规范化和文件预检前拒绝", () => {
		const forbidden = ["/abs/x.sh", "./ok/../x.sh", "hooks/ has-space", "hooks/a;sh", "hooks/$x.sh", "C:\\bad.sh"];
		const unexpected = (): never => { throw new Error("非法路径不得进入文件预检"); };
		for (const input of forbidden) {
			for (const bad of [{ ...entry, script: input }, { ...entry, rootDir: input }]) {
				const result = precheckHookScript(bad, sources, unexpected, unexpected);
				assert.equal(result.ok ? null : result.code, "invalid-script", input);
			}
		}
	});
	checked("解析：root 为 . 可取基准根下的脚本，script 为 . 不可执行", () => {
		const profile = custom({ scripts: { root: "./" } });
		assert.deepEqual(resolveHookScript("x.sh", { ...touchless, profile }), { ok: true, path: join(repoRoot, "x.sh"), cwd: repoRoot });
		const invalid = precheckHookScript({ ...entry, script: "./" }, sources);
		assert.equal(invalid.ok ? null : invalid.code, "invalid-script");
	});
	checked("解析：包根同名前缀的相邻目录经 symlink 逃逸，在文件预检前拒绝", () => {
		const adjacent = `${pkgRoot}-other`;
		mkdirSync(adjacent);
		mkdirSync(pkgRoot);
		const target = join(adjacent, "x.sh");
		writeFileSync(target, "");
		symlinkSync(target, join(pkgRoot, "x.sh"));
		assert.deepEqual(precheckHookScript(entry, sources, () => { throw new Error("包根外不得预检文件"); }),
			{ ok: false, code: "escapes-package", script: "x.sh", path: target });
	});
	checked("解析：包内 symlink 沿被校验的真实路径执行", () => {
		const target = join(pkgRoot, "target.sh");
		writeFileSync(target, "");
		symlinkSync(target, join(pkgRoot, "internal.sh"));
		assert.deepEqual(precheckHookScript({ ...entry, script: "internal.sh" }, sources), { ok: true, path: target, cwd: repoRoot });
	});
	checked("解析：缺失脚本预检返回实际路径，不回退另一根", () => {
		assert.deepEqual(resolveHookScript("x.sh", { ...sources, profile: defaults }),
			{ ok: false, code: "missing-script", script: "x.sh", path: join(repoRoot, "scripts/harness/x.sh") });
	});
	checked("解析：同名目录不是脚本", () => {
		mkdirSync(join(pkgRoot, "dir.sh"));
		const result = precheckHookScript({ ...entry, script: "dir.sh" }, sources);
		assert.equal(result.ok ? null : result.code, "missing-script");
	});
	checked("配置校验：残缺覆盖项和多行、空白模板丢弃，合法项保留", () => {
		const found = resolveHarnessDevProcess({ scripts: { from: "other", overrides: { "x.sh": { script: "bin/x.sh" } } },
			commands: { "archive-readiness": "   ", "constraint-digest": "bash\u2028tool" }, docs: { researchDir: "research" } },
			{ patterns: ["go run", "[", "", 4, "nuxt"], startCommand: "tool dev" });
		assert.deepEqual(found.harness.scripts, defaults.harness.scripts);
		assert.deepEqual(found.harness.commands, expectedCommands);
		assert.equal(found.harness.docs.researchDir, "research");
		assert.deepEqual(found.devProcess.patterns, ["go run", "nuxt"]);
		assert.equal(found.devProcess.startCommand, "tool dev");
		assert.deepEqual(found.warnings.map((w) => w.reasonCode), ["invalid-harness", "invalid-dev-process"]);
	});
	checked("模板：缺省取数命令不变，启动命令缺省为空", () => {
		assert.equal(renderCommand(defaults, "constraint-digest", { domain: "<域>" }), "bash scripts/harness/constraint-digest.sh --brief --domains <域>");
		assert.equal(renderCommand(defaults, "dev-process", { startCommand: defaults.devProcess.startCommand ?? "" }), "");
	});
	checked("模板：阶段路由用自定义模板和实际域，命令不含硬编码前缀", () => {
		const profile = custom({ scripts: { root: "tools/hooks" }, commands: { "constraint-digest": "bash {scripts}/constraint-digest.sh --brief --domains <域>" } });
		const route = buildStageRouting("implement", { profile, domainDocs: ["reading"], domainDir: "docs/domains" }).find((it) => it.path.endsWith("/reading.md"));
		assert.ok(route?.how.startsWith("bash tools/hooks/constraint-digest.sh --brief --domains reading（"));
	});
	checked("模板：命令使用覆盖脚本目录而不是默认包脚本目录", () => {
		const profile = custom({ scripts: { ...validScripts, overrides: { "test-patrol.sh": { script: "tools/patrol/test-patrol.sh", from: "repo" } } } });
		assert.equal(renderCommand(profile, "test-patrol-report"), "bash tools/patrol/test-patrol.sh --report");
	});
	checked("模板：包根路径含空格时仍是一个 shell 参数；模板槽仅填一遍", () => {
		const pkg = join(tmp, "package copy");
		assert.equal(renderCommand(packageProfile, "constraint-digest", { domain: "reading" }, { packageRoot: pkg }),
			`bash '${pkg}/hooks'/constraint-digest.sh --brief --domains reading`);
		assert.equal(fillCommandVars("{scripts}:{domain}:{unknown}", { domain: "{scripts}" }, "hooks"), "hooks:{scripts}:{unknown}");
	});
	console.log("SMOKE OK");
} finally {
	rmSync(tmp, { recursive: true, force: true });
}

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { getProjectProfile } = require('../lib/project-profile.ts');

const legacyProject = /syntopica/i;
const scripts = resolve(__dirname, '../../../scripts/harness');
const repo = mkdtempSync(join(tmpdir(), 'acme-harness-canary-'));
const change = 'openspec/changes/demo-change';
const profile = {
	stack: { backend: { root: 'srv-java' }, frontend: { root: 'web-ui' } },
	harness: {
		scripts: {
			root: 'tools/ci',
			overrides: { 'doc-impact.sh': { from: 'repo', script: 'scripts/harness/doc-impact.sh' } },
		},
		docs: { root: 'manual', standardDir: 'acme-handbook' },
		checks: {
			standardDocs: ['acme-handbook/code-style.md'],
			standardReferenceFiles: ['ACME.md'],
			backendLintFile: 'srv-java/acme-lint.json',
			frontendLintFile: 'web-ui/acme-lint.json',
			frontendFlowDir: 'screens',
		},
	},
	devProcess: { patterns: ['acme-agent-'] },
	domains: ['alpha', 'beta'],
	qualityGate: { sides: { backend: { commands: [{ id: 'acme-lint', kind: 'lint', label: 'acme-lint', argv: ['acme-lint'] }] } } },
};
function put(file, content) {
	const target = join(repo, file);
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, content);
}
function run(script, args, status, expected) {
	const name = `${script} ${args.join(' ')}`;
	const env = { ...process.env, HARNESS_REPO_ROOT: repo, CANARY_SCRIPTS: scripts };
	for (const key of ['ARCHIVE_READINESS_BIN_DIR', 'ARCHIVE_READINESS_CHANGES_DIR', 'CONSTRAINT_DIGEST_DOC_ROOT', 'CONSTRAINT_READ_TRACE_FLOW_DIR', 'DOMAIN_HISTORY_ROOT', 'UI_VERIFICATION_TRACE_REPO_ROOT']) delete env[key];
	const result = spawnSync('bash', [join(scripts, `${script}.sh`), ...args], { cwd: repo, env, encoding: 'utf8' });
	assert.ifError(result.error);
	const out = `${result.stdout}${result.stderr}`;
	assert.doesNotMatch(out, legacyProject, `${name}: 输出混入历史项目专名\n${out}`);
	assert.doesNotMatch(out, /backend-go|\bfront\/|docs\/reference/i, `${name}: 输出混入历史项目路径\n${out}`);
	assert.equal(result.status, status, `${name}: 退出码不符\n${out}`);
	for (const pattern of expected) assert.match(out, pattern, `${name}: 未观察到 ${pattern}，可能忽略了金丝雀配置\n${out}`);
	console.log(`✅ 金丝雀 ${name}`);
	if (process.env.CANARY_GATE_OUTPUT === '1' && ['doc-impact', 'check-standards'].includes(script)) {
		console.log(out.split('\n').filter((line) => /未配置.*(?:domainDir|standardDocs)|未设置 openspec|命中:|^verify:|\[OK\].*(?:acme|validate)|通过 \d+ \/ 失败|Go 包映射/.test(line)).join('\n'));
	}
	return result;
}

try {
	const git = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
	assert.equal(git.status, 0, git.stderr);
	put(`${change}/tasks.md`, '## 2. 文档\n<!-- doc-impact: none(canary) -->\n');
	const bareImpact = run('doc-impact', ['verify', change], 0, [/verify: .*通过/]);
	assert.match(bareImpact.stderr, /未配置.*domainDir.*跳过/);
	const bareStandards = run('check-standards', ['--change', 'demo-change'], 0, [/通过 0 \/ 失败 0/]);
	assert.match(bareStandards.stderr, /未配置 harness\.checks\.standardDocs.*跳过/);
	assert.match(bareStandards.stderr, /未设置 openspec\/specs.*跳过/);

	put('.pi/project.json', JSON.stringify(profile));
	const loaded = getProjectProfile(repo);
	assert.equal(loaded.harness.scripts.root, 'tools/ci');
	assert.equal(loaded.harness.docs.root, 'manual');
	assert.deepEqual(loaded.devProcess.patterns, ['acme-agent-']);
	assert.deepEqual(loaded.domains, ['alpha', 'beta']);
	assert.equal(loaded.qualityGate.sides.backend.commands[0]?.label, 'acme-lint');
	console.log('✅ 金丝雀项目配置加载');
	put('openspec/config.yaml', 'schema: "acme-workflow" # project schema\n');
	for (const domain of ['alpha', 'beta', 'gamma']) {
		const mappedPackage = domain === 'gamma' ? 'beta' : domain;
		put(`manual/${domain}.md`, `# ${domain}\n<!-- doc-impact-applies: srv-java/internal/${mappedPackage}/ -->\n\n## 需求说明\n## 链路设计\n## 业务约束与不变量\n\n1. **${domain}: ${'Acme canary invariant. '.repeat(30)}**\n## 代码入口\n## 变更溯源\n`);
		if (domain !== 'gamma') put(`srv-java/internal/${domain}/handler/route.go`, '');
	}
	put('srv-java/internal/alpha/service/logic.go', '');
	// 三层齐全（backend-architecture-gates A5 守门）：alpha 已有 handler/service，补 repository；
	// beta 补 service/repository（fixture 域必须满足新标准，否则 check-standards 按规 fail）。
	put('srv-java/internal/alpha/repository/repo.go', '');
	put('srv-java/internal/beta/service/svc.go', '');
	put('srv-java/internal/beta/repository/repo.go', '');
	put('srv-java/acme-lint.json', '{}');
	put('web-ui/acme-lint.json', '{}');
	put('acme-handbook/code-style.md', '# Acme style\n');
	put('ACME.md', '[style](acme-handbook/code-style.md)\n');
	put('openspec/specs/acme-catalog/spec.md', [
		'<!-- domain: alpha -->', '# Acme catalog', '## Purpose', 'Acme canary.',
		'## Requirements', '### Requirement: Canary', 'The check SHALL run.',
		'#### Scenario: Configured check', '- **WHEN** a check runs', '- **THEN** it validates.',
	].join('\n'));
	const suggested = run('doc-impact', ['suggest', '--change', 'demo-change'], 0, [/\[x\] flow +— 命中: srv-java\/internal\/alpha\/service\/logic\.go/, /\[x\] standard +— 命中: acme-handbook\/code-style\.md/]);
	assert.match(suggested.stderr, /未配置 indexDoc.*跳过/);
	put(`${change}/tasks.md`, '## 2. 文档\n<!-- doc-impact: flow standard -->\n- [ ] 更新 `acme-handbook/code-style.md`\n');
	 run('doc-impact', ['verify', change], 0, [/verify: .*通过.*文件:1 个/]);
	put(`${change}/.openspec.yaml`, 'schema: acme-workflow\ncreated: 2026-11-27\n');
	const proposal = (impact) => `<!-- ui-impact: ${impact} -->\n<!-- complexity: simple -->\n<!-- diagrams: none -->\n# Demo change\n\n## 为什么\n\n无需架构图。\n`;
	const tasks = '## 1. 测试\n\n## 2. 文档\n\n<!-- doc-impact: domain alpha -->\n\n## 3. 验证\n';
	put(`${change}/proposal.md`, proposal('minor'));
	put(`${change}/tasks.md`, tasks);
	const acceptance = (file) => put(`${change}/ui-design.md`, `## Acceptance\n\n组件测试：\`${file}\`\n`);

	run('constraint-digest', ['--brief', '--domains', 'alpha'], 0, [/红线，源 manual\/alpha\.md/, /Acme canary invariant/]);
	const domains = run('domain-history', ['--list'], 0, [/manual\/\*\.md/, /\balpha\b/, /\bbeta\b/]);
	assert.doesNotMatch(domains.stdout, /\bgamma\b/, '域名白名单未生效');
	run('domain-history', ['alpha'], 0, [/acme-catalog/, /manual\/alpha\.md/]);

	for (const file of ['web-ui/specs/calculator.test.ts', 'srv-java/specs/calc_test.go']) {
		acceptance(file);
		run('ui-verification-trace', [change], 1, [/测试文件不存在/, new RegExp(file)]);
		put(file, '');
		run('ui-verification-trace', [change], 0, [/组件测试映射/, new RegExp(file)]);
	}

	put(`${change}/proposal.md`, proposal('major'));
	put(`${change}/ui-prototype/dialog.html`, '<button>删除 Acme</button>\n');
	run('ui-prototype-check', [change], 1, [/删除 Acme/]);
	// This failure only occurs when the configured workflow, not a legacy fallback, is selected.
	run('check-tasks-tail', [change], 1, [/major 档（新 schema）tasks\.md 缺 UI 验收任务行/, /ui-verification\/report\.md/]);
	put(`${change}/tasks.md`, `${tasks}\n- [ ] Acme 验收建账 ui-verification/report.md\n`);
	run('check-tasks-tail', [change], 0, [/声明标记齐全/]);

	for (const script of ['doc-impact', 'check-standards', 'check-tasks-tail', 'review-trace', 'ui-verification-trace', 'constraint-read-trace', 'diagrams-trace', 'ui-prototype-check', 'feedback']) {
		put(`tools/ci/${script}.sh`, `exec bash "$CANARY_SCRIPTS/${script}.sh" "$@"\n`);
	}
	put('scripts/harness/doc-impact.sh', 'exec bash "$CANARY_SCRIPTS/doc-impact.sh" "$@"\n');
	const standards = run('check-standards', ['--change', 'demo-change'], 0, [
		/\[OK\] +存在 acme-handbook\/code-style\.md/, /\[OK\] +存在 srv-java\/acme-lint\.json/,
		/\[OK\] +alpha\/handler\/ 存在/, /doc-impact 通过 demo-change/, /1 个 capability validate 通过/,
	]);
	assert.match(standards.stderr, /未配置 harness\.checks\.navigationFiles.*跳过/);
	put('.pi/project.json', JSON.stringify({
		...profile, harness: { ...profile.harness, checks: { ...profile.harness.checks, standardDocs: ['acme-handbook/missing.md'] } },
	}));
	put(`${change}/proposal.md`, proposal('minor'));
	acceptance('srv-java/specs/missing_test.go');
	run('check-standards', ['--change', 'demo-change'], 1, [/缺失 acme-handbook\/missing\.md/]);
	run('archive-readiness', ['demo-change'], 1, [/② check-standards（exit 1）/, /测试文件不存在：srv-java\/specs\/missing_test\.go/]);
	put('.pi/project.json', JSON.stringify({ ...profile, domains: ['missing'] }));
	run('doc-impact', ['verify', change], 0, [/verify: .*通过/]);
	const missingDomains = run('check-standards', ['--change', 'demo-change'], 0, [/通过 \d+ \/ 失败 0/]);
	assert.match(missingDomains.stderr, /无法从 manual 取得域词表/);

	run('browser-leak-guard', ['--help'], 0, [/用法:/, /BLG_UNIT_NAME/]);
	run('browser-leak-guard', ['--acme-bad-option'], 2, [/未知参数: --acme-bad-option/]);

	put('.pi/project.json', JSON.stringify({ ...profile, stack: {} }));
	run('ui-verification-trace', [change], 0, [/跳过组件测试文件核对：\.pi\/project\.json/, /组件测试文件未核对/]);
	put(`${change}/ui-design.md`, '## Acceptance\n\n组件测试：缺失路径。另需人工验收。\n');
	run('ui-verification-trace', [change], 1, [/跳过组件测试文件核对/, /缺 ui-verification\/report\.md/]);
	put('openspec/config.yaml', '# missing schema\n');
	for (const [script, args, status] of [
		['ui-verification-trace', [change], 1], ['ui-prototype-check', [change], 2],
		['check-tasks-tail', [change], 1], ['archive-readiness', ['demo-change'], 2],
	]) run(script, args, status, [/openspec\/config\.yaml/, /请显式传 --schema/]);
	put('.pi/project.json', '{}');
	run('domain-history', ['--list'], 1, [/无法读取业务域文档/, /\.pi\/project\.json/]);
} finally {
	rmSync(repo, { recursive: true, force: true });
}

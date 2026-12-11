import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Z_INDEX } from './layout-contract'

/**
 * 「数个数」守卫（standardize-ui-primitives-and-motion D13 / 伪代码「主流程 E：守卫」）。
 *
 * 守的是**存量**而不是 lint 能写的东西：裸原生控件、`transition-all`、试点页的
 * 字面量层级。规则是「只降不升」——基线常量写在文件顶部，每迁一批控件就把对应数字下调一次；
 * diff 里基线下调与新增裸标签同时出现即为掩盖，review 对账。关键帧不计数，但坞内关键帧必须只动
 * `transform / opacity / box-shadow`，且入场基态不得同时写 `opacity: 0` 与 `animation`。
 *
 * 为什么用计数而不是「必须为零」：全仓存量 588 处裸 `<button>`，一步到零不现实；
 * 基线把方向钉住（新代码不得再手写原生控件），迁移负责把数字压下去。
 *
 * 纯 fs + 正则，不起浏览器、不 import 组件（实测百毫秒级，可放进巡检分片）。
 */

/** 扫描扩展名 */
const SCAN_EXTS = new Set(['.vue', '.ts', '.css'])
/** 不参与扫描的目录 */
const SKIP_DIRS = new Set(['node_modules', '_deprecated'])
/** 测试文件不参与扫描（否则本文件里的正则会自己命中自己） */
const TEST_FILE_RE = /\.(test|spec)\.tsx?$/

/**
 * 裸控件 / 手写动效计数基线——**只降不升**。
 *
 * 基线实测 2026-12-02（本守卫落地时的一次实测；规划期数字 628 / 39 / 3 / 58 / 6 已漂，
 * 以实测为准）。下调时机：试点页收口一批、或某批存量迁移合入。
 */
const BASELINE = {
  rawButton: 429, // 裸 `<button`（588 → 453 → 437 → 429；2026-12-04 下调：泳道修正左栏删除，LaneAnchorScope / LaneMemberList 随之删除）
  rawSelect: 21, // 裸 `<select`（35 → 27 → 21）
  nativeDate: 1, // 原生 `type="date"`（2026-12-03 下调：3 → 1；剩日报生成对话框一处，另开 change）
  transitionAll: 0, // `transition-all`（2026-12-03 下调：6 → 0）
  fullHeightSkeleton: 0, // 满高实心骨架（2026-12-07 fix-skeleton-loading-visual 新增）
} as const

/** 满高实心骨架匹配件：属性可换序 / 单双引号 / 绑定字面量（`:height="'100%'"`、`v-bind:`）/ kebab-case 标签名 */
const SKEL_ATTRS = String.raw`(?:[^<>"']|"[^"]*"|'[^']*')*`
const skelValue = (literal: string) => String.raw`(?:"${literal}"|'${literal}'|"'${literal}'"|'"${literal}"')`
const SKEL_FULL_HEIGHT_TAG = String.raw`<[Aa]pp-?[Ss]keleton(?=\s)(?=${SKEL_ATTRS}\s(?::|v-bind:)?variant\s*=\s*${skelValue('rect')})`
  + String.raw`(?=${SKEL_ATTRS}\s(?::|v-bind:)?(?:height\s*=\s*${skelValue('100%')}|style\s*=\s*(?:"[^"]*height\s*:\s*100%[^"]*"|'[^']*height\s*:\s*100%[^']*')))${SKEL_ATTRS}>`

/** 计数规则（宽松匹配：宁可多报一处，也别漏） */
const COUNTERS: Record<keyof typeof BASELINE, { re: RegExp; label: string; fix: string }> = {
  rawButton: { re: /<button\b/g, label: '裸 <button', fix: '控件换成 AppButton（图标按钮带 aria-label）' },
  rawSelect: { re: /<select\b/g, label: '裸 <select', fix: '下拉换成 AppSelect' },
  nativeDate: { re: /type="date"/g, label: '原生 type="date"', fix: '日期入口换成 AppDatePicker' },
  transitionAll: { re: /transition-all/g, label: 'transition-all', fix: '收敛到具体属性 + duration token' },
  fullHeightSkeleton: {
    re: new RegExp(SKEL_FULL_HEIGHT_TAG, 'g'),
    label: '满高实心骨架',
    fix: '按最终内容版式拼装 AppSkeleton，不用满高 rect',
  },
}

const HOME_DOCK_FILES = [
  'HomeForegroundDock', 'HomeDockArticles', 'HomeDockTagging', 'HomeEngineCard',
  'HomeDockBoards', 'HomeBoardRanking', 'HomeBoardHoverCard', 'HomeDockReport', 'HomeStepBar', 'HomeDockMetricSkeleton',
].map(name => `features/home/components/${name}.vue`)

/**
 * 试点页文件清单（相对 front/app）：三栏阅读页与全局设置页，路径见 change tasks.md 1.8。
 * 字面量层级守卫的范围就是这份清单——试点页收口到档位表，非试点页另批处理。
 */
const PILOT_FILES = [
  'pages/index.vue',
  'features/home/components/HomeMap.vue',
  // HomeStepBar 的游标仍有局部字面量层级，只纳入下方零额度守卫；未收口前不进层级试点。
  ...HOME_DOCK_FILES.filter(file => !file.endsWith('/HomeStepBar.vue')),
  'features/home/components/HomeReadingLayer.vue',
  'features/home/components/HomeDailyReportLayer.vue',
  'features/home/components/HomeControlBar.vue',
  'features/home/components/HomeFunctionDialog.vue',
  'features/home/components/HomeTour.vue',
  'features/home/components/HomeBadgesLayer.vue',
  'features/home/components/HomeStationPanel.vue',
  'components/ui/AppRangeInput.vue',
  'features/shell/components/AppHeaderView.vue',
  'features/shell/components/AppSidebarView.vue',
  'features/shell/components/ArticleListPanelView.vue',
  'features/shell/components/FeedLayoutShell.vue',
  'features/articles/components/ArticleCardView.vue',
  'features/articles/components/RowStatusPopover.vue',
  'features/articles/components/ArticleContentToolbar.vue',
  'features/articles/components/ArticleStatusMenu.vue',
  'features/articles/components/ArticleContentView.vue',
  'features/feeds/components/FeedEmptyGuide.vue',
  'components/ui/NotificationPanel.vue',
  'components/ui/AppSidebarDrawer.vue',
  'components/feed/FeedActionMenu.vue',
  'components/dialog/AddFeedDialog.vue',
  'components/dialog/EditCategoryDialog.vue',
  'components/dialog/AddCategoryDialog.vue',
  'components/dialog/ImportOpmlDialog.vue',
  'components/dialog/FirecrawlConfigPanel.vue',
  'components/dialog/BochaConfigPanel.vue',
  'components/dialog/SchedulerStatusPanel.vue',
  'components/article/ArticleCard.css',
  'components/layout/ArticleListPanel.css',
  'components/layout/AppHeader.css',
  'components/layout/AppSidebar.css',
  'features/settings/components/SettingsWorkspace.vue',
  'features/settings/components/SettingsSidebar.vue',
  'features/settings/components/SettingsTabsNav.vue',
  'features/settings/components/SettingsSectionPreferences.vue',
  'features/settings/components/SettingsSectionProxy.vue',
  'features/settings/components/SettingsSectionRsshub.vue',
  'features/settings/components/SettingsSectionSchedulers.vue',
  'features/settings/components/SettingsSectionQueues.vue',
  'features/settings/components/SettingsSectionDatasources.vue',
  'features/settings/components/SettingsSectionMarginNotes.vue',
  'features/settings/components/FeedDetailEditor.vue',
  'features/settings/components/FeedMasterList.vue',
  'features/settings/components/FeedSourceQualityBlock.vue',
  'features/settings/components/TagQueuePanel.vue',
  'features/settings/components/DegradationPanel.vue',
  'features/ai/components/EmbeddingQueuePanel.vue',
  'features/ai/components/AIRouterCapabilityRoutes.vue',
  'features/ai/components/AIProviderManagement.vue',
  'features/ai/components/CapabilitySwimlane.vue',
  'features/ai/components/ModelPoolStrip.vue',
  'features/ai/components/ThinkingLevelSelect.vue',
  'features/ai/components/VendorCard.vue',
  'features/ai/components/VendorDialog.vue',
  'features/articles/components/ArticleContentPreviewPanel.vue',
  'features/articles/components/ArticleTagList.vue',
  'features/settings/components/SettingsSectionFeeds.vue',
  'features/shell/components/TagQueueProgressChip.vue',
  'components/FeedLayout.css',
  'components/common/AppTooltip.vue',
  'components/dialog/WebSearchConfigPanel.vue',
  'components/feed/FeedIcon.vue',
  'features/ai/components/VendorLogo.vue',
  'features/settings/components/FeedSourceQualityPill.vue',
  'features/settings/components/SettingsSectionAiHealth.vue',
  'features/settings/components/SettingsSectionCapabilityRoutes.vue',
  'features/settings/components/SettingsSectionDatasourcesNetwork.vue',
  'features/settings/components/SettingsSectionRuntimeStatus.vue',
  'features/shell/components/AppHeaderShell.vue',
  'features/shell/components/AppSidebarShell.vue',
  'features/shell/components/ArticleListPanelShell.vue',
] as const

/**
 * 试点文件「字面量层级」计数基线——**只降不升**，基线实测 2026-12-02。
 *
 * 现状还有手写层级（档位表落地前的老代码），所以按文件记账而不是一步到零：
 * 每收口一个文件就把它的数字下调到 0（留在表里）或挪进 `PILOT_FILES_WITH_NO_LITERAL_Z`。
 */
const PILOT_Z_INDEX_BASELINE: Record<string, number> = {
  'components/FeedLayout.css': 1, // 1（阅读窄屏 sticky 返回条，非浮层）
  'components/layout/AppSidebar.css': 1, // 10（侧栏拖拽条：流内定位元素，不是浮层——同 sticky 列头的豁免口径，D9）
}

/**
 * 已清零的试点文件（严格清单，2026-12-03 起为全部试点文件）：进这里 = 该文件一处字面量层级都不许有。
 * 迁移子线程收口完一个文件后，把它的基线下调到 0 并挪进本清单，锁死回退。
 */
const PILOT_FILES_WITH_NO_LITERAL_Z = PILOT_FILES.filter(
  file => !(file in PILOT_Z_INDEX_BASELINE),
)

/**
 * 「字面量层级」判定：只认写死的数字，`var(--z-*)` 与 `:style="{ zIndex }"`
 * 这类内联绑定（唯一事实源是 `Z_INDEX`）一律放行。
 */
const LITERAL_Z_RULES: readonly RegExp[] = [
  /z-index\s*:\s*-?\d+/g, // CSS 声明 / style 字符串里的数字
  /\bzIndex\s*:\s*-?\d+/g, // 内联绑定里写死数字
  /\bz-\[\s*-?\d/g, // Tailwind 任意值层级类 z-[60]
  /\bz-\d+\b/g, // Tailwind 预设层级工具类 z-50
]

/** 递归收集扫描目标（.vue / .ts / .css，排除测试文件与依赖目录） */
function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectFiles(path, out)
    } else if (SCAN_EXTS.has(extname(entry.name)) && !TEST_FILE_RE.test(entry.name)) {
      out.push(path)
    }
  }
  return out
}

/**
 * front/app 绝对路径。三种来源依次退让（与 scripts/iconify-scan.mjs 同款理由：
 * vitest 下 import.meta.url 是 http(s) 方案，fileURLToPath 会抛）。
 */
function resolveAppDir(): string {
  const candidates: string[] = []
  try {
    candidates.push(fileURLToPath(new URL('../..', import.meta.url)))
  } catch {
    // 非 file: 方案（vitest 走 vite 的 http 服务）——退回 cwd
  }
  candidates.push(resolve(process.cwd(), 'app'), resolve(process.cwd(), 'front/app'))
  const marker = join('components', 'ui', 'layout-contract.ts')
  for (const dir of candidates) {
    if (existsSync(join(dir, marker))) return dir
  }
  throw new Error(`找不到 front/app 目录（试过：${candidates.join(', ')}）`)
}

/** 读 front/app 下的一处源文件 */
function readAppSource(relPath: string): string {
  return readFileSync(join(resolveAppDir(), relPath), 'utf8')
}

/** 一次扫描的结果按需缓存（五个计数共用同一遍读取） */
let scanCache: Map<string, string> | null = null

/** 扫描集合：相对 front/app 的路径 → 源码 */
function scannedSources(): Map<string, string> {
  if (scanCache) return scanCache
  const appDir = resolveAppDir()
  const cache = new Map<string, string>()
  for (const file of collectFiles(appDir)) {
    cache.set(relative(appDir, file).split('\\').join('/'), readFileSync(file, 'utf8'))
  }
  scanCache = cache
  return cache
}

/** 计数一个正则在全量扫描集合里的总出现次数 + 按文件的分布（降序） */
function countOccurrences(re: RegExp): { total: number; perFile: Array<{ file: string; count: number }> } {
  const perFile: Array<{ file: string; count: number }> = []
  let total = 0
  for (const [file, source] of scannedSources()) {
    const count = source.match(re)?.length ?? 0
    if (count > 0) {
      total += count
      perFile.push({ file, count })
    }
  }
  perFile.sort((a, b) => b.count - a.count || a.file.localeCompare(b.file))
  return { total, perFile }
}

/** 单文件字面量层级计数（同一套规则，落在试点清单内的文件上） */
function literalZCount(relPath: string): number {
  const source = readAppSource(relPath)
  return LITERAL_Z_RULES.reduce((sum, re) => sum + (source.match(re)?.length ?? 0), 0)
}

/** 取以 `regex` 命中的 CSS 块的块内文本（花括号配对，支持嵌套块）；未命中返回 null */
function cssBlock(source: string, regex: RegExp): string | null {
  const match = regex.exec(source)
  if (!match) return null
  const open = match.index + match[0].length - 1
  if (source[open] !== '{') return null
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) return source.slice(open + 1, i)
    }
  }
  return null
}

function cssBlocks(source: string, regex: RegExp): string[] {
  const blocks: string[] = []
  regex.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(source))) {
    const open = match.index + match[0].length - 1
    if (source[open] !== '{') continue
    let depth = 0
    for (let index = open; index < source.length; index++) {
      if (source[index] === '{') depth++
      if (source[index] === '}') {
        depth--
        if (depth === 0) {
          blocks.push(source.slice(open + 1, index))
          regex.lastIndex = index + 1
          break
        }
      }
    }
  }
  return blocks
}

const KEYFRAME_ALLOWED_PROPERTIES = new Set(['transform', 'opacity', 'box-shadow'])

function keyframePropertyViolations(body: string): string[] {
  return [...body.matchAll(/(?:^|[;{])\s*([a-zA-Z-]+)\s*:/g)]
    .flatMap(match => (match[1] ? [match[1]] : []))
    .filter(property => !KEYFRAME_ALLOWED_PROPERTIES.has(property))
}

function hiddenEntryViolations(source: string): string[] {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body = '']) => /\banimation(?:-name)?\s*:/.test(body)
      && /\bopacity\s*:\s*0(?:\s*!important)?\s*(?:;|$)/.test(body))
    .map(match => match[1]?.trim() ?? '')
}

function overBaselineHint(
  label: string,
  fix: string,
  total: number,
  baseline: number,
  perFile: Array<{ file: string; count: number }>,
): string {
  if (total <= baseline) return ''
  const top = perFile.slice(0, 12).map(({ file, count }) => `  ${count}  ${file}`).join('\n')
  return `${label}：${total} 处 > 基线 ${baseline}（只降不升）。新代码不得再手写——${fix}。\n当前出现最多的文件：\n${top}`
}

describe('裸控件与手写动效计数（只降不升）', () => {
  it('首页前景坞不消耗全局遗留额度', { timeout: 20_000 }, () => {
    // 首个触发全量扫描的用例在树莓派高负载下（别的 change 在跑浏览器 / build）可能超过默认 5s
    const sources = scannedSources()
    for (const file of HOME_DOCK_FILES) {
      const source = sources.get(file)
      expect(source, file).toBeDefined()
      for (const key of ['rawButton', 'transitionAll'] as const) {
        const { re, label } = COUNTERS[key]
        expect(source?.match(re) ?? [], `${file}：${label}`).toHaveLength(0)
      }
    }
  })

  for (const key of Object.keys(COUNTERS) as Array<keyof typeof BASELINE>) {
    const { re, label, fix } = COUNTERS[key]
    const baseline = BASELINE[key]

    it(`${label} 不超过基线 ${baseline}`, () => {
      const { total, perFile } = countOccurrences(re)
      expect(total, overBaselineHint(label, fix, total, baseline, perFile)).toBeLessThanOrEqual(baseline)
    })
  }

  it('原生 type="date" 硬上限 3（日期入口口径，另开 change 处理剩余三处）', () => {
    const { total } = countOccurrences(COUNTERS.nativeDate.re)
    expect(total).toBeLessThanOrEqual(3)
  })

  it('扫描集合非空且含两个规格文本（守卫自身没有静默空跑）', () => {
    const sources = scannedSources()
    expect(sources.size).toBeGreaterThan(300)
    expect(sources.has('assets/css/main.css')).toBe(true)
    expect(sources.has('components/ui/AppButton.vue')).toBe(true)
  })
})

describe('首页前景坞关键帧与入场可见性', () => {
  it('关键帧只动 transform / opacity / box-shadow', () => {
    const violations: string[] = []
    for (const file of HOME_DOCK_FILES) {
      const source = readAppSource(file)
      for (const body of cssBlocks(source, /@keyframes\s+[\w-]+\s*\{/g)) {
        const properties = keyframePropertyViolations(body)
        if (properties.length) violations.push(`${file}: ${properties.join(', ')}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('入场规则不能同时把基态写成 opacity: 0 并挂 animation', () => {
    const violations = HOME_DOCK_FILES.flatMap(file => {
      const dirty = hiddenEntryViolations(readAppSource(file))
      return dirty.map(selector => `${file}: ${selector}`)
    })
    expect(violations).toEqual([])
  })

  it('守卫自身能识别布局关键帧与隐藏入场', () => {
    expect(keyframePropertyViolations('from { width: 10px; transform: scaleX(0); }')).toEqual(['width'])
    expect(keyframePropertyViolations('from { opacity: 0; transform: translateY(4px); }')).toEqual([])
    expect(hiddenEntryViolations('.tile { opacity: 0; animation: tile-in 240ms ease; }')).toHaveLength(1)
    expect(hiddenEntryViolations('.tile { opacity: 1; animation: tile-in 240ms ease backwards; }')).toHaveLength(0)
  })
})

describe('守卫自身：满高实心骨架正则认得各种写法（2026-12-08 code-review R-4）', () => {
  const count = (source: string) => source.match(new RegExp(COUNTERS.fullHeightSkeleton.re.source, 'g'))?.length ?? 0

  it('属性换序 / 单引号 / 绑定字面量 / v-bind / kebab-case / style 写法都命中', () => {
    const hits = [
      '<AppSkeleton variant="rect" height="100%" />',
      `<AppSkeleton height='100%' variant='rect' aria-hidden="true" />`,
      '<AppSkeleton\n  :variant="\'rect\'"\n  :height="\'100%\'"\n/>',
      `<app-skeleton v-bind:height="'100%'" variant="rect" />`,
      '<AppSkeleton variant="rect" style="width: 8px; height: 100%" />',
      `<AppSkeleton :height="'100%'" :variant="'rect'" />`,
    ]
    for (const source of hits) expect(count(source), source).toBe(1)
  })

  it('显式像素高、text 变体、父容器的 style 不误报', () => {
    const misses = [
      '<AppSkeleton variant="rect" :height="96" />',
      '<AppSkeleton height="100%" />',
      '<div style="height: 100%"><AppSkeleton variant="rect" :height="12" /></div>',
      '<AppSkeleton variant="rect" width="100%" :height="8" />',
    ]
    for (const source of misses) expect(count(source), source).toBe(0)
  })
})

describe('试点页文件清单（层级字面量只降不升）', () => {
  it('清单里每个文件都存在（防止路径失效后守卫静默放行）', () => {
    const missing = PILOT_FILES.filter((file) => !existsSync(join(resolveAppDir(), file)))
    expect(missing, `试点文件清单里的路径不存在，请更新清单：${missing.join(', ')}`).toEqual([])
  })

  it('层级基线表的键都在试点清单里（两张表不许各自漂移）', () => {
    const unknown = Object.keys(PILOT_Z_INDEX_BASELINE).filter(
      (file) => !(PILOT_FILES as readonly string[]).includes(file),
    )
    expect(unknown, `基线表里有不在试点清单里的文件：${unknown.join(', ')}`).toEqual([])
  })

  it('每个试点文件的字面量层级计数不超过基线', () => {
    const over = Object.entries(PILOT_Z_INDEX_BASELINE)
      .map(([file, baseline]) => ({ file, baseline, actual: literalZCount(file) }))
      .filter(({ actual, baseline }) => actual > baseline)
    const detail = over
      .map(({ file, actual, baseline }) => `  ${file}: ${actual} > 基线 ${baseline}`)
      .join('\n')
    expect(over, `字面量 z-index 只降不升，层级一律取 Z_INDEX / nestedOverlayZ()：\n${detail}`).toEqual([])
  })

  it('试点文件不使用裸按钮、裸下拉或原生日期控件', () => {
    const dirty = PILOT_FILES.filter(file => /<(?:button|select)\b|type="date"/.test(readAppSource(file)))
    expect(dirty).toEqual([])
  })

  it('试点与公用外壳使用共享动效时长', () => {
    const checked = new Set([
      ...PILOT_FILES,
      ...[...scannedSources().keys()].filter(file => file.startsWith('components/ui/') && file.endsWith('.vue')),
    ])
    const literalDuration = /\b(?:transition|animation)(?:-duration|-delay)?\s*:[^;\n]*?(?:[1-9]\d*|\d*\.\d*[1-9]\d*)(?:ms|s)\b|\bduration-\d+\b/
    const dirty = [...checked].filter(file => literalDuration.test(readAppSource(file)))
    expect(dirty).toEqual([])
  })

  it('已清零清单（严格）里一处字面量层级都没有', () => {
    const dirty = PILOT_FILES_WITH_NO_LITERAL_Z.map((file) => ({ file, actual: literalZCount(file) })).filter(
      ({ actual }) => actual > 0,
    )
    expect(dirty, '清零清单里的文件又长回字面量层级了').toEqual([])
  })

  it('严格清单与基线表不冲突（挪进严格清单的文件基线必须是 0）', () => {
    const conflicting = PILOT_FILES_WITH_NO_LITERAL_Z.filter(
      (file) => (PILOT_Z_INDEX_BASELINE[file] ?? 0) > 0,
    )
    expect(conflicting, `这些文件已在严格清单里，但基线表还留着非零值：${conflicting.join(', ')}`).toEqual([])
  })
})

describe('基建断言（动效 token / 主题映射 / 层级档位 / 图标离线）', () => {
  it('main.css 定义四个动效时长 token（含骨架扫描周期）', () => {
    const css = readAppSource('assets/css/main.css')
    for (const token of ['--duration-fast:', '--duration-base:', '--duration-slow:', '--duration-skeleton:']) {
      expect(css, `main.css 缺 ${token}（动效时长单一来源）`).toContain(token)
    }
    expect(css).toContain('--animate-skeleton: skeleton var(--duration-skeleton)')
  })

  it('AppDrawer 退场收尾时长 MOTION_MS 与 main.css 的 --duration-base 同值，且仍绑在 Transition 上', () => {
    // 根节点不跑动画时 Vue 探不到结束，只按 :duration 卸载：常量比 token 短会截断退场，长了会多留一层透明 inert 面板。
    const css = readAppSource('assets/css/main.css')
    const token = /--duration-base:\s*(\d+(?:\.\d+)?)(ms|s)\s*;/.exec(css)
    expect(token, 'main.css 缺 --duration-base 时长 token').not.toBeNull()
    const expected = Number(token![1]) * (token![2] === 's' ? 1000 : 1)

    const source = readAppSource('components/ui/AppDrawer.vue')
    const constant = /const\s+MOTION_MS\s*(?::\s*\w+\s*)?=\s*(\d+)\b/.exec(source)
    expect(constant, 'AppDrawer.vue 缺 MOTION_MS 常量（Transition 的显式收尾时长）').not.toBeNull()
    expect(
      Number(constant![1]),
      `AppDrawer.vue 的 MOTION_MS=${constant![1]} 与 main.css 的 --duration-base=${expected}ms 脱钩：改 token 时同步改常量`,
    ).toBe(expected)
    expect(source, ':duration="MOTION_MS" 必须留在 <Transition> 上，否则常量不生效').toMatch(/<Transition[^>]*:duration="MOTION_MS"/s)
  })

  it('skeleton keyframes 只动 transform；AppSkeleton 底色行静止且负责裁剪（样式层回归，结构断言守不到）', () => {
    const css = readAppSource('assets/css/main.css')
    const keyframes = cssBlock(css, /@keyframes\s+skeleton\s*\{/)
    expect(keyframes).toContain('transform:')
    expect(keyframes).not.toMatch(/\b(?:background|left|top|width|height|margin|opacity)\s*:/)

    const src = readAppSource('components/ui/AppSkeleton.vue')
    const line = cssBlock(src, /\.app-skeleton__line\s*\{/)
    expect(line, '缺 .app-skeleton__line 规则块').not.toBeNull()
    expect(line).toContain('overflow: hidden')
    expect(line).toContain('var(--color-skeleton-base)')
    expect(line).not.toMatch(/\banimation\b|translate/)
    expect(line).not.toContain('--color-bg-sunken')
    const sheen = cssBlock(src, /\.app-skeleton__sheen\s*\{/)
    expect(sheen).toContain('translateX')
    expect(sheen).toContain('var(--color-skeleton-highlight)')
  })

  it('main.css 有 prefers-reduced-motion 全局减动兜底块', () => {
    const css = readAppSource('assets/css/main.css')
    const block = cssBlock(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{/)
    expect(block, 'main.css 缺 @media (prefers-reduced-motion: reduce) 兜底块').not.toBeNull()
    expect(block).toContain('animation-duration')
    expect(block).toContain('transition-duration')
  })

  it('两个主题块都把库主题变量映射到语义 token（含 --ui-bg）', () => {
    const css = readAppSource('assets/css/main.css')
    for (const theme of ['editorial', 'dark']) {
      const block = cssBlock(css, new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{`))
      expect(block, `main.css 缺 [data-theme="${theme}"] 主题块`).not.toBeNull()
      expect(block, `[data-theme="${theme}"] 块缺 --ui-bg 映射（库浮层会掉默认配色）`).toContain('--ui-bg:')
    }
  })

  it('层级档位表含页内三档且顺序为 原地全屏 < 窄屏顶栏 < 页内浮层 < 弹窗', () => {
    expect(Z_INDEX.inplaceFullscreen).toBe(100)
    expect(Z_INDEX.header).toBe(900)
    expect(Z_INDEX.popover).toBe(950)
    expect(Z_INDEX.inplaceFullscreen).toBeLessThan(Z_INDEX.header)
    expect(Z_INDEX.header).toBeLessThan(Z_INDEX.popover)
    expect(Z_INDEX.popover).toBeLessThan(Z_INDEX.dialog)
  })

  it('nuxt.config.ts 关掉图标运行时联网（icon.fallbackToApi: false）', () => {
    const config = readFileSync(join(resolveAppDir(), '..', 'nuxt.config.ts'), 'utf8')
    expect(config, 'icon.fallbackToApi 必须显式 false（否则 @nuxt/icon 运行时会向 api.iconify.design 取图）').toMatch(
      /fallbackToApi:\s*false/,
    )
  })
})

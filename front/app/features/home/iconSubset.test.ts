import { describe, expect, it } from 'vitest'
import subsetRaw from '~/assets/iconify-subset.json?raw'

/**
 * 图标必须命中 `app/assets/iconify-subset.json` 的本地子集。
 *
 * 不在子集里的名字只能走 `api.iconify.design` 异步取；取不到时 `<Icon>` 渲染成空 `<svg></svg>`，
 * 按钮还在、图标没了。2026-12-07 实拍：暗色折叠态的「展开前景坞」只剩一圈描边（`lucide:chevron-up`），
 * 顶栏「叙事工坊」入口用的 `mdi:view-dashboard-outline` 同样不在子集里。
 */
const subset = JSON.parse(subsetRaw) as { prefix: string, icons: Record<string, unknown> }

const sources = import.meta.glob(['./**/*.vue', './**/*.ts', '!./**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** 常见图标集前缀：命中这些前缀的引号字符串一律按图标引用处理。 */
const ICON_SETS = new Set([
  'mdi', 'lucide', 'heroicons', 'tabler', 'ph', 'carbon', 'fluent', 'material-symbols',
  'ant-design', 'bi', 'ri', 'solar', 'uil', 'clarity', 'eos-icons', 'eva', 'jam', 'la',
  'line-md', 'memory', 'octicon', 'pixelarticons', 'prime', 'quill', 'radix-icons',
  'simple-icons', 'teenyicons', 'twemoji', 'typcn', 'vscode-icons', 'wi', 'zondicons',
])

const ATTR = /\bicon="([a-z0-9-]+):([a-z0-9-]+)"/g
const QUOTED = /["']([a-z0-9-]+):([a-z0-9-]+)["']/g

function collectIcons(): { file: string, icon: string }[] {
  const found: { file: string, icon: string }[] = []
  for (const [file, source] of Object.entries(sources)) {
    for (const m of source.matchAll(ATTR)) found.push({ file, icon: `${m[1]}:${m[2]}` })
    for (const m of source.matchAll(QUOTED)) {
      if (ICON_SETS.has(m[1]!)) found.push({ file, icon: `${m[1]}:${m[2]}` })
    }
  }
  return found
}

describe('首页图标走本地子集', () => {
  it('引用到的图标前缀与子集一致', () => {
    const wrongPrefix = collectIcons().filter(({ icon }) => !icon.startsWith(`${subset.prefix}:`))
    expect(wrongPrefix.map(({ file, icon }) => `${icon} @ ${file}`)).toEqual([])
  })

  it('引用到的图标名都在子集里', () => {
    const missing = collectIcons().filter(({ icon }) => !(icon.split(':')[1]! in subset.icons))
    expect(missing.map(({ file, icon }) => `${icon} @ ${file}`)).toEqual([])
  })

  it('扫描面确实覆盖了首页组件（防止 glob 写漏导致假绿）', () => {
    const files = Object.keys(sources)
    expect(files.some(f => f.endsWith('HomeControlBar.vue'))).toBe(true)
    expect(files.some(f => f.endsWith('HomeForegroundDock.vue'))).toBe(true)
    expect(files.some(f => f.endsWith('HomeBadgesLayer.vue'))).toBe(true)
    expect(collectIcons().length).toBeGreaterThan(0)
  })
})

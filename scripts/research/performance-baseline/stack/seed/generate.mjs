#!/usr/bin/env node
// I0 确定性 RSS 构造样本生成器。
//
// 契约（design.md D2 / B-01 / tasks 1.2）：
//   - 固定随机种子，重复生成逐字节一致
//   - 计时源（I0-SRC-<n>，默认 6 个 × 30 篇）：
//       源标题含唯一标识 I0-SRC-<n>；
//       文章正文首段含唯一标识 I0-ART-<n>-<k>；
//       该正文标识绝不出现在 <title> 或 <description>（导语）里（内置断言兜底）
//   - 正文长度两档：short（~800 字）与 long（~3600 字），按确定性 PRNG 分布并记入 manifest.json
//   - 负载源（I0-LOAD-<m>，默认 4 个 × 30 篇）：与计时源隔离，专供 B 组 load-driver.mjs 刷新
//   - 所有链接与图标均指向本地 127.0.0.1:<fixturePort>，零外部域名
//
// 用法：node generate.mjs [--out <dir>] [--seed 20261214] [--sources 6] [--load-sources 4]
//                        [--articles 30] [--fixture-base http://127.0.0.1:5181]

import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

function parseArgs(argv) {
  const opt = {
    out: resolve(process.env.I0_DATA_DIR || join(process.env.XDG_DATA_HOME || join(process.env.HOME || '/tmp', '.local/share'), 'syntopica-i0'), 'seed'),
    seed: 20261214,
    sources: 6,
    loadSources: 4,
    articles: 30,
    fixtureBase: 'http://127.0.0.1:5181',
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') opt.out = resolve(argv[++i])
    else if (a === '--seed') opt.seed = Number(argv[++i])
    else if (a === '--sources') opt.sources = Number(argv[++i])
    else if (a === '--load-sources') opt.loadSources = Number(argv[++i])
    else if (a === '--articles') opt.articles = Number(argv[++i])
    else if (a === '--fixture-base') opt.fixtureBase = argv[++i].replace(/\/$/, '')
    else throw new Error(`未知参数：${a}`)
  }
  if (!Number.isInteger(opt.seed) || opt.sources < 6 || opt.loadSources < 1 || opt.articles < 30) {
    throw new Error('参数不合法：至少需要 6 个计时源、1 个负载源、每源 30 篇文章')
  }
  return opt
}

// Mulberry32：32 位确定性 PRNG，与平台和 Node 版本无关。
function mulberry32(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const xmlEscape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')

const TOPICS = [
  '工业产能', '芯片制造', '航运运价', '电力调度', '存储介质', '开源协议',
  '数据库索引', '分布式事务', '前端渲染', '网络协议', '编译优化', '容器调度',
]

const SENTENCES = [
  '系统在连续读取多组记录时会依次经过连接池获取、查询计划复用与结果行序列化等步骤。',
  '当存储介质位于单一闪存通道时，后台写放大与前台随机读之间会形成明显的队列竞争。',
  '页面渲染阶段需要等待列表数据返回、虚拟滚动窗口测算以及详情正文容器完成首次绘制。',
  '通过固定构造语料与相同初始状态，可以把单次交互的等待拆分到网络、服务端与浏览器。',
  '如果某次采样窗口存在日常定时任务并发写盘，则必须整批标记污染并另行补测，不得挑删慢点。',
  '正文段落保持纯文本语义结构，不包含第三方脚本、外链图片或不可见空白占位元素。',
]

function buildParagraphs(rand, targetChars) {
  const paras = []
  let total = 0
  while (total < targetChars) {
    const count = 3 + Math.floor(rand() * 3)
    const parts = []
    for (let i = 0; i < count; i++) {
      parts.push(SENTENCES[Math.floor(rand() * SENTENCES.length)])
    }
    const text = parts.join('')
    paras.push(text)
    total += text.length
  }
  return paras
}

function buildFeed({ kind, index, articleCount, rand, fixtureBase }) {
  const isLoad = kind === 'load'
  const feedCode = isLoad ? `I0-LOAD-${index}` : `I0-SRC-${index}`
  const feedTitle = isLoad
    ? `${feedCode} 固定负载回放构造源`
    : `${feedCode} 基准阅读构造源`
  const feedDesc = isLoad
    ? `供 B 组固定负载刷新使用的本地隔离构造源（编号 ${index}），与计时源完全分离。`
    : `供 A/B 组阅读延迟计时使用的确定性本地构造源（编号 ${index}）。`
  const feedUrl = `${fixtureBase}/feeds/${feedCode}.xml`
  const siteLink = `${fixtureBase}/sites/${feedCode}`
  const iconUrl = `${fixtureBase}/icon.png`

  // 固定基准发布时间：2026-12-01T08:00:00Z 往前递减，确保排序稳定。
  const baseEpochMs = Date.UTC(2026, 11, 1, 8, 0, 0) - (index - 1) * 3600_000
  const items = []

  for (let k = 1; k <= articleCount; k++) {
    const topic = TOPICS[(index * 7 + k) % TOPICS.length]
    const kStr = String(k).padStart(3, '0')
    const bodyToken = isLoad ? `I0-LOAD-ART-${index}-${kStr}` : `I0-ART-${index}-${kStr}`
    const tier = k % 2 === 1 ? 'short' : 'long'
    const targetChars = tier === 'short' ? 800 : 3600

    // 标题与导语严格不含 bodyToken（I0-ART-<n>-<k>）
    const title = `${topic}观察第${String(k).padStart(2, '0')}期（源${index}・${tier === 'short' ? '短篇' : '长篇'}）`
    const description = `本篇围绕${topic}整理了固定长度的阅读基线导语样本，仅用于列表展示与预取校验，不含正文身份锚点。`

    if (title.includes(bodyToken) || description.includes(bodyToken) || title.includes('I0-ART-') || description.includes('I0-ART-')) {
      throw new Error(`断言失败：正文标识泄露到标题或导语（${bodyToken}）`)
    }

    const extraParas = buildParagraphs(rand, targetChars)
    const firstPara = `${bodyToken} 正文首段锚点：此标记仅存在于完整正文首段，用于区分已加载正文与列表导语。`
    const htmlBlocks = [
      `<p>${xmlEscape(firstPara)}</p>`,
      ...extraParas.map((p, idx) =>
        idx % 4 === 2
          ? `<h3>第 ${idx + 1} 节：${xmlEscape(topic)}拆解</h3><p>${xmlEscape(p)}</p>`
          : `<p>${xmlEscape(p)}</p>`,
      ),
    ]
    const contentHtml = htmlBlocks.join('\n')
    const pubDate = new Date(baseEpochMs - (k - 1) * 1800_000).toUTCString()
    const link = `${fixtureBase}/articles/${feedCode.toLowerCase()}-item-${k}`

    items.push({
      k,
      bodyToken,
      tier,
      contentLength: contentHtml.length,
      title,
      description,
      link,
      pubDate,
      author: `I0 Author ${index}`,
      contentHtml,
    })
  }

  const xmlItems = items
    .map(
      (it) => `    <item>
      <title>${xmlEscape(it.title)}</title>
      <link>${xmlEscape(it.link)}</link>
      <guid isPermaLink="true">${xmlEscape(it.link)}</guid>
      <pubDate>${xmlEscape(it.pubDate)}</pubDate>
      <dc:creator>${xmlEscape(it.author)}</dc:creator>
      <description>${xmlEscape(it.description)}</description>
      <content:encoded><![CDATA[${it.contentHtml}]]></content:encoded>
    </item>`,
    )
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:content="http://purl.org/rss/1.0/modules/content/"
     xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xmlEscape(feedTitle)}</title>
    <link>${xmlEscape(siteLink)}</link>
    <description>${xmlEscape(feedDesc)}</description>
    <language>zh-cn</language>
    <image>
      <url>${xmlEscape(iconUrl)}</url>
      <title>${xmlEscape(feedTitle)}</title>
      <link>${xmlEscape(siteLink)}</link>
    </image>
${xmlItems}
  </channel>
</rss>
`

  return {
    meta: {
      kind,
      code: feedCode,
      title: feedTitle,
      url: feedUrl,
      articleCount: items.length,
      tiers: {
        short: items.filter((x) => x.tier === 'short').length,
        long: items.filter((x) => x.tier === 'long').length,
      },
      articles: items.map((x) => ({
        k: x.k,
        bodyToken: x.bodyToken,
        tier: x.tier,
        contentLength: x.contentLength,
        title: x.title,
        link: x.link,
      })),
    },
    xml,
  }
}

function buildOpml(timingFeeds, loadFeeds) {
  const outline = (f) =>
    `      <outline type="rss" text="${xmlEscape(f.title)}" title="${xmlEscape(f.title)}" xmlUrl="${xmlEscape(f.url)}" />`
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Syntopica I0 Benchmark Fixtures</title>
  </head>
  <body>
    <outline text="I0-BENCH" title="I0-BENCH">
${timingFeeds.map(outline).join('\n')}
    </outline>
    <outline text="I0-LOAD" title="I0-LOAD">
${loadFeeds.map(outline).join('\n')}
    </outline>
  </body>
</opml>
`
}

export function generateFixtures(opt) {
  const rand = mulberry32(opt.seed)
  const feedsDir = join(opt.out, 'feeds')
  mkdirSync(feedsDir, { recursive: true })

  const timingFeeds = []
  for (let i = 1; i <= opt.sources; i++) {
    const built = buildFeed({ kind: 'timing', index: i, articleCount: opt.articles, rand, fixtureBase: opt.fixtureBase })
    writeFileSync(join(feedsDir, `${built.meta.code}.xml`), built.xml, 'utf8')
    timingFeeds.push(built.meta)
  }

  const loadFeeds = []
  for (let m = 1; m <= opt.loadSources; m++) {
    const built = buildFeed({ kind: 'load', index: m, articleCount: opt.articles, rand, fixtureBase: opt.fixtureBase })
    writeFileSync(join(feedsDir, `${built.meta.code}.xml`), built.xml, 'utf8')
    loadFeeds.push(built.meta)
  }

  const opml = buildOpml(timingFeeds, loadFeeds)
  writeFileSync(join(opt.out, 'opml.xml'), opml, 'utf8')

  const manifest = {
    schemaVersion: 1,
    seed: opt.seed,
    fixtureBase: opt.fixtureBase,
    timingSourceCount: timingFeeds.length,
    loadSourceCount: loadFeeds.length,
    articlesPerSource: opt.articles,
    lengthTiers: { shortTargetChars: 800, longTargetChars: 3600, ratio: '50/50' },
    timingFeeds,
    loadFeeds,
  }
  writeFileSync(join(opt.out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return manifest
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opt = parseArgs(process.argv.slice(2))
  const m = generateFixtures(opt)
  console.log(`[i0-gen] 生成完成：seed=${m.seed} timing=${m.timingSourceCount}x${m.articlesPerSource} load=${m.loadSourceCount}x${m.articlesPerSource} out=${opt.out}`)
}

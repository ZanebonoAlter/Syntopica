/**
 * 纸模调色板：一支暖灰 + 批次三色 + 每站一个识别色。
 * `kind` 决定材质的昼夜行为（见 `dayNight.ts` 的 `applyHour`）。
 * 调色值的真源是原型 `coastal-daynight-panels/index.html` 的 `PAL`。
 */

export type MatKind
  = | 'base'
    | 'win'
    | 'winLit'
    | 'screen'
    | 'lamp'
    | 'ember'
    | 'neon'
    | 'flow'
    | 'lane'
    | 'ink'
    | 'cloud'
    /** 远山：只吃四分之一环境色，黄昏提前进剪影，夜里压到比天空更暗（不吃方向光，见 flush.ts） */
    | 'hill'

export interface PaletteEntry {
  c: string
  kind: MatKind
}

/** 字符串 = 普通底色（kind `base`）；对象 = 带夜间行为的角色。 */
export type PaletteDef = string | PaletteEntry

export const PAL: Readonly<Record<string, PaletteDef>> = {
  stone: '#d8d0bc',
  plaster: '#e9e1cd',
  brick: '#c9b79b',
  brickDark: '#b09c80',
  roofGreen: '#5f6f63',
  roofGrey: '#6b6f66',
  roofMetal: '#8d968a',
  roofRed: '#a8674f',
  roofMetalA: '#8d968a',
  roofMetalB: '#9c9584',
  roofMetalC: '#7f8b93', // 07 版块长街三色屋面
  scan: { c: '#5fb4c8', kind: 'screen' }, // 06 扫描环：白天也要看得见
  laneL1: { c: '#e2b755', kind: 'lane' },
  laneL2: { c: '#8fa08c', kind: 'lane' },
  laneL3: { c: '#b88f78', kind: 'lane' }, // 泳道牌三档：同一暖灰家族，只有 L1 跳色
  // 工业语汇（③ 打标 / ⑦ 分档）：冷灰钢构 + 警示黄 + 深色波纹屋面，和小镇的暖纸色拉开一档
  indWall: '#a5aba3',
  steel: '#414b4f',
  belt: '#7f8782',
  indRoofA: '#5b6569',
  indRoofB: '#676d69',
  indRoofC: '#515c62',
  iron: '#46524c',
  base: '#91816c',
  sign: '#f1e6cd',
  red: '#c0392b',
  pipe: '#9aa7a2',
  pipeGlass: '#a9c0bd',
  hazard: '#d8a43c',
  embeddingValve: '#505b66',
  slate: '#6d7a80',
  ember: { c: '#7a3b2a', kind: 'ember' },
  neon: { c: '#c0392b', kind: 'neon' },
  flowA: { c: '#ebdfc2', kind: 'flow' },
  flowB: { c: '#7a9583', kind: 'flow' },
  flowC: { c: '#b87256', kind: 'flow' },
  semanticFeed: { c: '#4fd1e0', kind: 'flow' },
  semanticArticle: { c: '#f3ead6', kind: 'flow' },
  semanticTag: { c: '#f2b34a', kind: 'flow' },
  semanticEmbedding: { c: '#a98bff', kind: 'flow' },
  semanticClue: { c: '#62d6a4', kind: 'flow' },
  semanticReport: { c: '#ee6f9c', kind: 'flow' },
  semanticReader: { c: '#8a7560', kind: 'flow' },
  semanticCandidateFeed: { c: '#8ea4d2', kind: 'flow' },
  semanticStaleMark: { c: '#6f86ad', kind: 'flow' },
  leaf: '#707d55',
  leaf2: '#5c6b4b',
  leaf3: '#8b9a83',
  trunk: '#7a6a55',
  quay: '#c2b8a3',
  quayDark: '#b8af9b',
  quayWall: '#858b7d',
  cap: '#d1c5af',
  slab1: '#d2cbb7',
  slab2: '#cbc5b0',
  slab3: '#d6cfbb',
  seam: '#b3aa95',
  road: '#858a86',
  street: '#d5d2c5',
  walkway: '#cfc6b4',
  curb: '#b9baaf',
  shoulder: '#a79e8a',
  mark: '#e9e2ce',
  grass1: '#aebb97',
  grass2: '#9fae88',
  grass3: '#b3b99c',
  field1: '#c9c496',
  field2: '#b9b487',
  field3: '#d4cba4',
  crateA: '#ebdfc2',
  crateB: '#7a9583',
  crateC: '#b87256',
  hullA: '#715d4e',
  hullB: '#45605b',
  hullC: '#43536a',
  deck: '#d8cbb0',
  hill: { c: '#b0bba4', kind: 'hill' },
  hillFar: { c: '#c2cabc', kind: 'hill' },
  win: { c: '#4a5450', kind: 'win' },
  winLit: { c: '#4a5450', kind: 'winLit' },
  screen: { c: '#3f5f6b', kind: 'screen' },
  lampHead: { c: '#e9e2ce', kind: 'lamp' },
}

// B offsets the light loss from combining Lambert lighting with the paper facet tint.
export const PAL_B: Readonly<Record<string, string>> = {
  stone: '#eee6d5', plaster: '#fff7e7', brick: '#e0ceb2', brickDark: '#cbb99d',
  roofGreen: '#7f9082', roofGrey: '#899084', roofMetal: '#aab3a5', roofRed: '#c4876e',
  indWall: '#c8cec5', steel: '#647175', belt: '#9ba49e',
  indRoofA: '#78858a', indRoofB: '#858b84', indRoofC: '#6c7a82',
  iron: '#64716a', base: '#ad9d85', sign: '#fff6df', red: '#dc5546',
  pipe: '#b8c5bf', pipeGlass: '#bfd2cf', hazard: '#f0bd4e', embeddingValve: '#697683', slate: '#8b989e',
  flowA: '#fff2d6', flowB: '#9bb3a1', flowC: '#d19075',
  leaf: '#8fa16e', leaf2: '#788a62', leaf3: '#a9b69d', trunk: '#96856a',
  quay: '#ded5c0', quayDark: '#d2c9b4', quayWall: '#a2a89b', cap: '#e7dcc5',
  slab1: '#e4dcc8', slab2: '#ddd5c0', slab3: '#e8e0cd', seam: '#cbc2ac',
  road: '#a2a7a3', street: '#ece8dc', walkway: '#e8ddc8', curb: '#d2d3c8', shoulder: '#c2b8a2', mark: '#fff5df',
  grass1: '#bccb9e', grass2: '#b3c396', grass3: '#c7d1ac',
  win: '#64716d', winLit: '#64716d', screen: '#587d89', lampHead: '#fff2d2',
  ember: '#995039', neon: '#dc5546',
  // 远山不吃方向光（flush.ts 里 hill / hillFar 恒用 Basic），B 只把底色提亮一档补回纸模的分面损失
  hill: '#c8d0ba', hillFar: '#d8ddcf',
}

/**
 * 远山夜里的目标屏幕色：压成比天空略暗的剪影，保住「城镇带 ＞ 海面 ＞ 天空 ＞ 远山」。
 * 数值与第四轮原型一致（`disp(10,16,32)` / `disp(13,20,40)`）。
 */
export const HILL_NIGHT_HEX = '#0a1020'
export const HILL_FAR_NIGHT_HEX = '#0d1428'

export const KEY_LIGHT_HEX = '#fff2d8'
export const AMBIENT_LIGHT_HEX = '#b9c8df'
/**
 * B 半光照的方向光 / 环境光强度。
 * r183 的 Lambert BRDF 带 `1/π`（r149 原型没有），所以按 π 归一才能得到原型那套光比：
 * 有效值 0.72 / 0.38 → 背光面不会死黑（环境光下限），朝天面也不过曝。
 */
export const KEY_INTENSITY = 0.72 * Math.PI
export const AMBIENT_INTENSITY = 0.38 * Math.PI

export const CRATES = ['crateA', 'crateB', 'crateC'] as const

/** 墨线：EdgesGeometry 收集成一条 LineSegments，透明度随昼夜 0.72 → 0.5。 */
export const INK_HEX = '#3f3a31'

/**
 * 停机站级开关（辅助信号；主信号是窗灯全灭 + 机构冻住）：
 * 站体去饱和后保留的彩度、该站墨线转灰后保留的彩度与余下透明度。
 */
export const HALT_CHROMA = 0.25
export const HALT_INK_CHROMA = 0.2
export const HALT_INK_FADE = 0.45

export const BEACON_HEX = '#c0392b'
export const PING_HEX = '#9fe6ff'
export const PING_DAY_HEX = '#3f5f6b'
export const SHADOW_HEX = '#262b36'
export const GLOW_HEX = '#fff2c8'
export const EMBER_GLOW_HEX = '#ff7a3d'
export const NEON_GLOW_HEX = '#ff5a4a'
export const SCREEN_GLOW_HEX = '#9fe6ff'
/** 暖光：夜里亮起的窗、天边霞光、水面高光共用的一支。 */
export const WARM_HEX = '#ffcb78'
export const COOL_HEX = '#bfe6ff'
export const BEAM_HEX = '#ffe9b0'
export const CLOUD_NIGHT_HEX = '#4a5678'
export const INK_NIGHT_HEX = '#0b1020'
export const SMOKE_HEX = '#e9e4da'
export const SMOKE_NIGHT_HEX = '#8fa0c0'
export const MOON_HEX = '#e6edf5'
export const STAR_HEX = '#e8eefc'
export const SUN_HEX = '#fff3d6'
export const SUN_HIGH_HEX = '#fff6e0'
export const CLOUD_HEX = '#f6f2ea'

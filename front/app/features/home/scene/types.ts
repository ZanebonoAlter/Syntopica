/**
 * 首页脉络地图 · three 场景层共享类型。
 *
 * 本目录不得静态 import three：首页非地图模式（<768px）与 three 加载失败的降级路径都不该背
 * three 的包体。运行时值由 `useHomeScene` 动态 `import('three')` 后以 `ThreeModule` 传入各
 * 构建函数；其余文件只允许 `import type`。
 */

/** three 的模块命名空间（`await import('three')` 的返回值）。 */
export type ThreeModule = typeof import('three')

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Rgb {
  r: number
  g: number
  b: number
}

/** 站体锚点在舞台内的 CSS 像素坐标；`inFrustum=false` 表示锚点在镜头外或背后。 */
export interface ProjectedAnchor {
  x: number
  y: number
  inFrustum: boolean
}

export interface StationPoint extends ProjectedAnchor {
  /** 站身中段投影（包围盒 40% 高度、footprint 中心），徽章落点与引线终点的首选。 */
  fallback?: ProjectedAnchor
  /** 未抬升的屋顶投影（包围盒顶，含烟囱 / 天线等高构件），墙身点出视锥时退到它。 */
  roof?: ProjectedAnchor
}

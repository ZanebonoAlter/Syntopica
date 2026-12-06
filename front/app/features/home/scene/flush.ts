/**
 * 静态批次落地：站体建完、城市肌理铺完后调用，把 GeoKit 攒的顶点变成 Mesh + 一条墨线，
 * 再铺落地影贴片与灯晕。
 */
import type { GeoKit } from './geometry'
import type { FlushResult } from './geometry'
import type { ShadowDef } from './dayNight'
import { SHADOW_HEX } from './palette'
import type { Texture } from 'three'
import type { ThreeModule } from './types'

/**
 * 落地影与灯晕共用一块单位平面，尺寸靠 `scale`（昼夜驱动每帧改它）。
 * `groundY` 是地形高度函数，用来把贴片放到地面上方 0.11（抬升层级表里的「落地影」档）。
 */
export function flushKit(k: GeoKit, groundY: (x: number, z: number) => number): FlushResult {
  const T = k.T
  const scene = k.scene
  for (const [batch, ground] of [[k.batch, false], [k.groundBatch, true]] as const) {
    for (const [role, b] of batch) {
      if (!b.pos.length) continue
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      k.ownGeometry(g)
      const m = new T.Mesh(g, k.matOf(role, ground))
      m.matrixAutoUpdate = false
      scene.add(m)
    }
  }
  const all: number[] = []
  for (const b of k.batch.values()) for (let i = 0; i < b.line.length; i++) all.push(b.line[i]!)
  if (all.length) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(all, 3))
    k.ownGeometry(g)
    scene.add(new T.LineSegments(g, k.inkMat))
  }

  const shadowMat = k.own(new T.MeshBasicMaterial({ color: SHADOW_HEX, transparent: true, opacity: 0.2, depthWrite: false, fog: false }))
  const shadowGeo = k.ownGeometry(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
  const shadows: ShadowDef[] = []
  for (const s of k.shadowSeeds) {
    const m = new T.Mesh(shadowGeo, shadowMat)
    const y = groundY(s.x, s.z)
    m.scale.set(s.w, s.d, 1)
    m.position.set(s.x, y + 0.11, s.z)
    m.renderOrder = 3
    scene.add(m)
    shadows.push({ ...s, groundY: y, m })
  }

  const glowTex = k.ownTexture(makeGlowTexture(T))
  const glowMat = k.own(new T.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
    fog: false,
  }))
  const glowGeo = k.ownGeometry(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
  for (const g of k.glows) {
    const m = new T.Mesh(glowGeo, glowMat)
    m.position.set(g.x, g.y, g.z)
    m.scale.setScalar(g.r)
    m.renderOrder = 5
    scene.add(m)
  }
  return { shadowMat, shadows, glowMat, glowTex }
}

/** 灯晕：128px 径向渐变 CanvasTexture；标成 sRGB，r183 采样时才会转到线性空间。 */
function makeGlowTexture(T: ThreeModule): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  if (g) {
    const grd = g.createRadialGradient(64, 64, 2, 64, 64, 64)
    grd.addColorStop(0, 'rgba(255,214,140,.95)')
    grd.addColorStop(0.35, 'rgba(255,196,110,.42)')
    grd.addColorStop(1, 'rgba(255,180,90,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
  }
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

/**
 * 静态批次落地：地表保留独立层级，站体与环境分别合并墨线。
 * ③④⑨ 的站体与墨线用带站级开关的材质（其余站只 clone 一份、色仍共享），灯晕按建在哪个站院内登记。
 */
import type { GeoKit } from './geometry'
import type { FlushResult, SceneStyle } from './geometry'
import type { StationId } from './stations'
import { isHaltStation } from './stations'
import type { ShadowDef } from './dayNight'
import { AMBIENT_INTENSITY, AMBIENT_LIGHT_HEX, KEY_INTENSITY, KEY_LIGHT_HEX, SHADOW_HEX } from './palette'
import type { Group, IUniform, Mesh, MeshBasicMaterial, MeshLambertMaterial, Texture } from 'three'
import type { ThreeModule } from './types'

function setHillFog(T: ThreeModule, mat: MeshBasicMaterial, strength: number): void {
  mat.customProgramCacheKey = () => `home-hill-fog:${strength}`
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHillHeight;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHillHeight = (modelMatrix * vec4(transformed, 1.0)).y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHillHeight;')
      .replace('#include <fog_fragment>', T.ShaderChunk.fog_fragment.replace(
        'gl_FragColor.rgb = mix',
        /* glsl */ `
        // Only the dark silhouette needs clearer air; keep shore-level faces in the haze.
        float ridge = smoothstep(9.0, 25.0, vHillHeight);
        float silhouette = 1.0 - smoothstep(0.08, 0.28, diffuse.g);
        fogFactor *= 1.0 - ${strength} * ridge * silhouette;
        gl_FragColor.rgb = mix`,
      ))
  }
}

function setQuayFill(mat: MeshLambertMaterial, farBand: IUniform<number>): void {
  mat.customProgramCacheKey = () => 'home-quay-fill'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFarBand = farBand
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFarBand;')
      .replace('#include <opaque_fragment>', /* glsl */ `
        // Fill the shadowed faces at far zoom without lifting the already lit ones.
        float fill = uFarBand * smoothstep(0.08, 0.28, diffuse.g);
        outgoingLight = mix(outgoingLight, max(outgoingLight, diffuseColor.rgb * 1.22), fill);
        #include <opaque_fragment>`)
  }
}

/**
 * 落地影与灯晕共用一块单位平面，尺寸靠 `scale`（昼夜驱动每帧改它）。
 * `groundY` 是地形高度函数，用来把贴片放到地面上方 0.11（抬升层级表里的「落地影」档）。
 */
export function flushKit(k: GeoKit, groundY: (x: number, z: number) => number, farBand: IUniform<number>): FlushResult {
  const T = k.T
  const scene = k.scene
  const stationGroups = new Map<StationId, Group>()
  const stationGlows = new Map<StationId, Mesh[]>()
  const styles: { mesh: Mesh; a: MeshBasicMaterial; b: MeshLambertMaterial }[] = []
  function parent(station: StationId | null) {
    if (station === null) return scene
    let group = stationGroups.get(station)
    if (!group) {
      group = new T.Group()
      group.name = `station:${station}`
      scene.add(group)
      stationGroups.set(station, group)
    }
    return group
  }
  for (const [batch, ground] of [[k.batch, false], [k.groundBatch, true]] as const) {
    for (const b of batch.values()) {
      if (!b.pos.length) continue
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      g.setAttribute('normal', new T.Float32BufferAttribute(b.nrm, 3))
      k.ownGeometry(g)
      const shared = k.matOf(b.role, ground)
      const haltStation = b.station !== null && isHaltStation(b.station) ? b.station : null
      // One tint write per existing role: every station material keeps pointing at the shared Color.
      const a = b.station === null
        ? shared
        : haltStation !== null ? k.stationMat(haltStation, b.role, ground) : k.own(shared.clone())
      a.color = shared.color
      const m = new T.Mesh(g, a)
      if (b.role === 'hill' || b.role === 'hillFar') {
        setHillFog(T, a, b.role === 'hillFar' ? 0.56 : 0.50)
      } else {
        const lit = haltStation !== null
          ? k.stationLambert(haltStation, b.role, ground)
          : k.own(new T.MeshLambertMaterial({
            vertexColors: true,
            polygonOffset: a.polygonOffset,
            polygonOffsetFactor: a.polygonOffsetFactor,
            polygonOffsetUnits: a.polygonOffsetUnits,
          }))
        if (b.role === 'quayWall' && haltStation === null) setQuayFill(lit, farBand)
        lit.color = shared.color
        styles.push({ mesh: m, a, b: lit })
      }
      m.name = `${b.role}|${b.station ?? 'env'}`
      m.matrixAutoUpdate = false
      parent(b.station).add(m)
    }
  }
  const ink = new Map<StationId | null, number[]>()
  for (const b of k.batch.values()) {
    if (!b.line.length) continue
    const lines = ink.get(b.station) ?? []
    for (const v of b.line) lines.push(v)
    ink.set(b.station, lines)
  }
  for (const [station, lines] of ink) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(lines, 3))
    k.ownGeometry(g)
    const line = new T.LineSegments(g, station !== null && isHaltStation(station) ? k.stationInk(station) : k.inkMat)
    line.name = `ink|${station ?? 'env'}`
    parent(station).add(line)
  }

  const key = new T.DirectionalLight(KEY_LIGHT_HEX, KEY_INTENSITY)
  key.position.set(-35, 70, 45)
  const ambient = new T.AmbientLight(AMBIENT_LIGHT_HEX, AMBIENT_INTENSITY)
  let activeStyle: SceneStyle = 'A'
  function setStyle(style: SceneStyle): void {
    if (style === activeStyle) return
    activeStyle = style
    k.setStylePalette(style)
    for (const { mesh, a, b } of styles) mesh.material = style === 'A' ? a : b
    if (style === 'B') scene.add(key, ambient)
    else scene.remove(key, ambient)
  }

  const shadowMat = k.own(new T.MeshBasicMaterial({ color: SHADOW_HEX, transparent: true, opacity: 0.2, depthWrite: false, fog: false }))
  const shadowGeo = k.ownGeometry(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
  const shadows: ShadowDef[] = []
  const contact: number[] = []
  for (const s of k.shadowSeeds) {
    const m = new T.Mesh(shadowGeo, shadowMat)
    const y = groundY(s.x, s.z)
    m.scale.set(s.w, s.d, 1)
    m.position.set(s.x, y + 0.11, s.z)
    m.renderOrder = 3
    scene.add(m)
    shadows.push({ ...s, groundY: y, m })
    // 贴地接触阴影：比落地影外扩一圈的静态片，与落地影共用材质（不透明度随昼夜）——
    // 叠在落地影上把墙根压暗一档；静态几何，不随时刻移动，每帧零写。
    const hw = s.w / 2 + 0.3
    const hd = s.d / 2 + 0.3
    const cy = y + 0.115
    contact.push(
      s.x - hw, cy, s.z - hd, s.x - hw, cy, s.z + hd, s.x + hw, cy, s.z + hd,
      s.x - hw, cy, s.z - hd, s.x + hw, cy, s.z + hd, s.x + hw, cy, s.z - hd,
    )
  }
  if (contact.length) {
    const cg = k.ownGeometry(new T.BufferGeometry())
    cg.setAttribute('position', new T.Float32BufferAttribute(contact, 3))
    const cm = new T.Mesh(cg, shadowMat)
    cm.name = 'contactShadow|env'
    cm.matrixAutoUpdate = false
    cm.renderOrder = 3
    scene.add(cm)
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
    parent(g.station).add(m)
    if (g.station !== null) {
      const own = stationGlows.get(g.station) ?? []
      own.push(m)
      stationGlows.set(g.station, own)
    }
  }
  return { stationGroups, stationGlows, setStyle, shadowMat, shadows, glowMat, glowTex, tint: k.stationTint }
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

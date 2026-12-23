// Builds and animates each court's living environment from the recipes in env/stages.js.
import * as T from 'three'
import { GOAL } from './match.js'
import { U, loadProps, propMaterial, instances, reseed, rand, range, pick, softTexture } from './env/core.js'
import { makeSky, envScene, makeClouds, shootingStars } from './env/sky.js'
import { makeGround } from './env/ground.js'
import { makeWater } from './env/water.js'
import { makeGoals } from './env/goal.js'
import { Particles } from './env/fx.js'
import { STAGES } from './env/stages.js'

export { STAGES }

// Start downloading a court's props early; buildWorld then finds them cached.
export function prefetchWorld(stage) {
  return STAGES[stage] ? loadProps(STAGES[stage].props) : Promise.resolve()
}
export async function buildWorld(scene, stage, renderer, { mobile = false } = {}) {
  const cfg = STAGES[stage]
  reseed(9 + stage * 48)
  const props = await loadProps(cfg.props)
  const root = new T.Group()
  scene.add(root)
  const ticks = [],
    handlers = [],
    scalers = [],
    disposables = []
  const kit = {
    props,
    root,
    rand,
    range,
    pick,
    add: (o) => (root.add(o), o),
    tick: (fn) => ticks.push(fn),
    on: (fn) => handlers.push(fn),
    height: (x, z) => {
      if (Math.abs(x) < 15 && z > -6.5 && z < 12) return 0
      return cfg.ground.height ? cfg.ground.height(x, z) : 0
    },
    mat: propMaterial,
    // Place instanced props. Each item: [x, z, scale, rotY, extra?] or {p, s, r}.
    place(name, items, opts = {}) {
      const list = items.map((it) => {
        if (!Array.isArray(it)) return it
        const [x, z, s = 1, r = 0, extra = {}] = it
        return { p: [x, (opts.y ?? kit.height(x, z)) + (opts.sink ?? 0), z], s, r, ...extra }
      })
      const mesh = instances(props[name], opts.material || propMaterial(opts), list, {
        shadow: opts.shadow ?? false,
      })
      if (opts.noCull) mesh.frustumCulled = false
      return kit.add(mesh)
    },
    // Random items in a region, rejecting anything over the pitch or goals.
    scatter(n, [x0, x1, z0, z1], { s = [0.8, 1.2], keepOut = true, c, minR = 0 } = {}) {
      const out = []
      let guard = 0
      while (out.length < n && guard++ < n * 40) {
        const x = range(x0, x1),
          z = range(z0, z1)
        if (keepOut && Math.abs(x) < 10.2 && z > -5.6 && z < 4.8) continue
        if (minR && Math.hypot(x, z) < minR) continue
        out.push([x, z, range(s[0], s[1]), range(0, Math.PI * 2), c ? { c: typeof c === 'function' ? c() : c } : {}])
      }
      return out
    },
    particles(pcfg) {
      const p = new Particles(pcfg)
      root.add(p.object)
      ticks.push((dt, t) => p.update(dt, t))
      scalers.push((s) => p.setScale(s))
      return p
    },
    life(actor) {
      root.add(actor.object)
      for (const e of actor.extra || []) root.add(e)
      if (actor.update) ticks.push((dt, t, m) => actor.update(dt, t, m))
      for (const p of actor.parts || []) if (p.setScale) scalers.push((s) => p.setScale(s))
      if (actor.setScale) scalers.push((s) => actor.setScale(s))
      for (const key of ['sparks', 'bombs', 'flashes']) if (actor[key]) scalers.push((s) => actor[key].setScale(s))
      for (const f of actor.flames || []) scalers.push((s) => f.setScale(s))
      return actor
    },
    glow: softTexture(),
  }

  // Sky and environment lighting
  const sky = makeSky(cfg.sky)
  root.add(sky.mesh)
  const pmrem = new T.PMREMGenerator(renderer)
  const envRT = pmrem.fromScene(envScene(cfg.sky), 0.04)
  pmrem.dispose()
  scene.environment = envRT.texture
  scene.environmentIntensity = cfg.light.env ?? 0.5
  scene.background = null
  const [fogCol, fogNear, fogFar] = cfg.fog
  scene.fog = new T.Fog(fogCol, fogNear, fogFar)
  kit.fogBase = [fogNear, fogFar]

  const L = cfg.light
  const hemi = new T.HemisphereLight(L.hemi[0], L.hemi[1], L.hemi[2])
  const sun = new T.DirectionalLight(L.sun[0], L.sun[1])
  sun.position.set(...L.sun[2])
  sun.castShadow = true
  // phones get half the shadow resolution with a tighter filter, so the shadows stay as crisp on their smaller screens
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 12, bottom: -8, near: 0.5, far: 50 })
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  sun.shadow.radius = mobile ? 2 : 4
  const rim = new T.DirectionalLight(L.rim[0], L.rim[1])
  rim.position.set(...L.rim[2])
  root.add(hemi, sun, sun.target, rim)
  kit.sun = sun

  if (cfg.clouds) {
    const c = makeClouds([props.cloud_a || props.cloud_b, props.cloud_b || props.cloud_a], {
      horizon: cfg.sky.horizon,
      ...cfg.clouds,
    })
    root.add(c.group)
    ticks.push((dt) => c.update(dt))
  }
  if (cfg.sky.stars || cfg.sky.moon) {
    const s = shootingStars(kit.glow)
    root.add(s.object)
    ticks.push((dt) => s.update(dt))
  }

  root.add(makeGround(cfg.ground))
  if (cfg.water) root.add(makeWater({ sunDir: cfg.sky.sunDir, ...cfg.water }))
  const goals = makeGoals()
  root.add(goals.group)

  U.uWind.value.set(...cfg.wind)
  const baseWind = cfg.wind[2]
  cfg.build(kit)

  let blastDecay = 0
  return {
    grade: cfg.grade,
    bloom: cfg.bloom,
    exposure: L.exposure ?? 1,
    fog: scene.fog,
    fogBase: kit.fogBase,
    update(t, dt, match) {
      U.uTime.value = t
      const b = match.ball
      const speed = Math.hypot(b.vx, b.vy)
      const live = match.phase === 'live'
      U.uBall.value.set(b.x, b.y, 0.54, live ? Math.min(1, Math.max(0, (speed - 4) / 10)) : 0)
      // occasional stronger breaths of wind keep the scene from feeling looped
      U.uWind.value.z = baseWind * (0.85 + 0.25 * Math.sin(t * 0.13) * Math.sin(t * 0.071 + 1))
      blastDecay = Math.max(0, blastDecay - dt)
      goals.update(b, match.phase)
      for (const f of ticks) f(dt, t, match)
    },
    event(e, p, b) {
      if (e === 'goal') goals.hit(b.x > 0 ? 1 : -1, b.y, 0.54, 1)
      if (e === 'post' && Math.abs(b.x) > GOAL - 0.6) goals.hit(b.x > 0 ? 1 : -1, Math.min(b.y, 2.6), 0.54, 0.35)
      if (e === 'power') U.uBlast.value.set(b.x, b.y, U.uTime.value, 1)
      for (const h of handlers) h(e, p, b)
    },
    setScale(px) {
      for (const s of scalers) s(px)
    },
    dispose() {
      scene.remove(root)
      scene.environment = null
      envRT.dispose()
      // the lights' shadow maps, every instanced mesh's per-instance buffers and every texture a material
      // holds go with the court; cached prop geometry and kept textures stay for the next visit
      sun.dispose()
      rim.dispose()
      const free = (t) => t?.isTexture && !t.userData?.keep && t.dispose()
      root.traverse((o) => {
        if (o.isMesh || o.isPoints || o.isSprite || o.isLine) {
          if (o.isInstancedMesh) o.dispose()
          if (!o.userData.shared) o.geometry?.dispose?.()
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          for (const m of mats) {
            if (!m) continue
            for (const v of Object.values(m)) free(v)
            if (m.uniforms) for (const u of Object.values(m.uniforms)) free(u.value)
            for (const t of m.userData.textures || []) free(t)
            m.dispose()
          }
        }
      })
      for (const d of disposables) d()
    },
  }
}

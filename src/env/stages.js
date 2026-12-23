// The eight World Tour courts. Each recipe sets the light, sky, ground and water, then dresses the set.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { U, propMaterial, gustAt, instances } from './core.js'
import { garland, flock, boats, crabs, tumbleweeds, spinner, butterflies, smoke, crowd, beam, traffic, fireworks, volcanoFx, torches, rollingBall, plain } from './life.js'

const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const fbm = (x, z) => Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.09) * 0.6 + Math.sin(x * 0.27 + z * 0.19) * 0.25 + Math.sin(x * 0.53 - z * 0.41) * 0.1

// Pennant strings hung from tall posts on both sides of the pitch.
function bunting(k, colors, { z = -7.4, outer = 11.2, inner = 3.6, hi = 5.0, lo = 3.3, kind = 'pennant', lantern } = {}) {
  for (const s of [-1, 1])
    k.life(garland([s * outer, hi, z], [s * inner, lo, z], { sag: 0.55, colors, kind, lantern, spacing: kind === 'lantern' ? 1.25 : 0.42 }))
}

// Wind-blown wisps: sand, dust or snow skimming the ground in gusts.
function wisps(k, colors, opts = {}) {
  return k.particles({
    kind: 'glow',
    count: opts.count ?? 60,
    box: opts.box ?? [-26, 26, 0.03, 0.7, -9, 7],
    colors,
    size: opts.size ?? [0.3, 0.7],
    wind: opts.wind ?? 1.8,
    swirl: 0.25,
    drag: 3,
    gustAlpha: true,
    opacity: opts.opacity ?? 0.3,
    spawn: 'upwind',
    ground: 0.03,
  })
}

// Additive light streaks lying on water under bright lights.
function reflections(k, list) {
  const mat = new T.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    vertexShader: /* glsl */ `
      attribute vec3 tint; attribute float seed;
      varying vec2 vUv; varying vec3 vT; varying float vS;
      void main() { vUv = uv; vT = tint; vS = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying vec3 vT; varying float vS;
      void main() {
        float ax = (clamp(vUv.x, 0.0, 1.0) - 0.5) * 4.0;
        float uy = clamp(vUv.y, 0.0, 1.0);
        float across = exp(-ax * ax);
        float along = pow(uy, 0.6) * smoothstep(0.0, 0.15, uy);
        float broken = smoothstep(0.35, 0.65, sin(vUv.y * 70.0 - uTime * 2.0 + vS * 20.0) * 0.5 + 0.5 + sin(vUv.x * 20.0 + uTime * 1.3 + vS) * 0.3);
        float a = across * along * broken;
        gl_FragColor = vec4(vT * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  const parts = []
  for (const { x, z, w = 1.2, len = 14, color = '#ffcf80', i = 0.8 } of list) {
    const g = new T.PlaneGeometry(w, len, 1, 1)
    g.rotateX(-Math.PI / 2)
    g.translate(x, 0.02, z + len / 2)
    const n = g.attributes.position.count
    const c = new T.Color(color).multiplyScalar(i)
    g.setAttribute('tint', new T.BufferAttribute(new Float32Array(n * 3).map((_, j) => c.toArray()[j % 3]), 3))
    g.setAttribute('seed', new T.BufferAttribute(new Float32Array(n).fill(Math.random()), 1))
    parts.push(g)
  }
  const mesh = new T.Mesh(mergeGeometries(parts), mat)
  mesh.renderOrder = 1
  k.add(mesh)
}

// Glowing halo sprites for lamps, lanterns and lighthouse lenses.
function halos(k, list, color = '#ffd27a', size = 1.6, opacity = 0.8) {
  for (const [x, y, z, s = size] of list) {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: k.glow, color, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity }))
    sp.position.set(x, y, z)
    sp.scale.setScalar(s)
    k.add(sp)
  }
}

// Rustic split-rail fence.
function fence(k, x0, x1, z, color = '#9a6a42') {
  const parts = []
  for (let x = x0; x <= x1 + 0.01; x += 2.2) {
    const p = new T.BoxGeometry(0.14, 1.15, 0.14)
    p.translate(x, 0.55, z)
    parts.push(p)
  }
  for (const y of [0.45, 0.9]) {
    const r = new T.BoxGeometry(x1 - x0 + 0.3, 0.1, 0.08)
    r.translate((x0 + x1) / 2, y, z)
    parts.push(r)
  }
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()))
  const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color, roughness: 0.9 }))
  m.castShadow = true
  m.receiveShadow = true
  k.add(m)
}

// Rising smoke, registered so it animates and scales with the view.
function puff(k, at, opts) {
  const p = smoke(at, opts)
  return k.life({ object: p.object, parts: [p], update: (dt, t) => p.update(dt, t) })
}

const PENNANTS = ['#ff4332', '#ffbf12', '#18bdea', '#fffeec', '#ff7a1d']

export const STAGES = [
  // ---------------------------------------------------------------- Palm Beach
  {
    props: ['palm_a', 'palm_b', 'rock_a', 'rock_b', 'rock_c', 'bush', 'grass', 'cloud_a', 'cloud_b', 'parasol_red', 'parasol_orange', 'parasol_teal', 'sailboat', 'gull', 'crab', 'surfboard', 'lifeguard', 'sandcastle', 'beachball'],
    sky: { zenith: '#1677dc', mid: '#58bdfb', horizon: '#d6f2ff', sunDir: [0.3, 0.14, -1], sunColor: '#fff2cf', sunGlow: 0.65, haze: 0.6 },
    clouds: { count: 5, lit: '#ffffff', shade: '#a8c6ec', rim: '#fff6e0', sunDir: [0.4, 0.7, 0.3] },
    fog: ['#cdeefb', 70, 520],
    light: { sun: ['#fff0d2', 3.1, [-7, 12, 9]], hemi: ['#c4e6ff', '#f2d4a8', 1.15], rim: ['#ffe9c4', 1.3, [6, 5, -9]], env: 0.55 },
    wind: [1, 0.12, 1.0, 0.65],
    ground: {
      type: 'sand',
      tile: 3,
      back: -40,
      shore: -8.2,
      height: (x, z) => (z < -7.4 ? (z + 7.4) * 0.085 + Math.sin(x * 0.45) * 0.025 + Math.sin(x * 0.13 + 1) * 0.04 : 0) + ss(18, 40, Math.abs(x)) * ss(-4, -7, z) * 0.6,
      varA: '#eadbc4',
      varB: '#fff8ee',
      footprints: '#b48552',
      wear: [[0, 0, 3, 1.8, '#d9b27e', 0.4], [-7, 0, 1.6, 1.4, '#d9b27e', 0.35], [7, 0, 1.6, 1.4, '#d9b27e', 0.35]],
    },
    water: { shore: -8.2, shallow: '#2fd8cc', deep: '#0a64b8', sky: '#bde6ff', wave: 0.05, spark: 0.5, glint: 0.22 },
    grade: { saturation: 1.1, contrast: 1.04, vignette: 0.28, tint: [1.02, 1.0, 0.97] },
    bloom: { strength: 0.14, radius: 0.25, threshold: 1.55 },
    build(k) {
      const shade = k.mat({ side: T.DoubleSide, sway: 1 })
      k.place('palm_a', [[-11.8, -6.8, 1.0, 0.35], [12.9, -7.4, 1.08, Math.PI + 0.3], [-19, -12.5, 1.2, 0.9], [24, -15, 1.3, 2.5], [-31, -18, 1.4, 0.2]], { material: shade, shadow: true })
      k.place('palm_b', [[-9.3, -8.8, 1.05, 2.0], [10.6, -9.6, 1.0, 3.6], [19, -10, 1.15, 4.4], [-24, -14, 1.2, 1.4], [33, -20, 1.3, 3]], { material: shade, shadow: true })
      k.place('parasol_red', [[-6.4, -6.9, 1, 0.3, { rz: 0.07 }]], { shadow: true, side: T.DoubleSide })
      k.place('parasol_orange', [[6.7, -7.5, 1, 1.0, { rz: -0.06 }]], { shadow: true, side: T.DoubleSide })
      k.place('parasol_teal', [[15.2, -6.8, 0.95, 2, { rz: 0.05 }], [-15.5, -8.6, 0.95, 1, { rz: -0.05 }]], { shadow: true, side: T.DoubleSide })
      // striped towels under the parasols
      const towels = []
      for (const [x, z, r, a, b] of [[-6.1, -6.3, 0.2, '#ff4f6d', '#fff2dc'], [7.0, -6.9, -0.3, '#18bdea', '#ffffff'], [-15.2, -7.9, 0.1, '#ffbf12', '#ff7a1d']]) {
        for (let i = 0; i < 6; i++) {
          const g = new T.BoxGeometry(0.16, 0.012, 1.6)
          g.translate(-0.4 + i * 0.16, 0.012, 0)
          g.rotateY(r)
          g.translate(x, 0, z)
          const c = new T.Color(i % 2 ? a : b)
          const n = g.attributes.position.count
          g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).map((_, j) => c.toArray()[j % 3]), 3))
          towels.push(g)
        }
      }
      const tm = new T.Mesh(mergeGeometries(towels), new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
      tm.receiveShadow = true
      k.add(tm)
      k.place('lifeguard', [[-20.5, -11, 1.15, 0.35]], { shadow: true, side: T.DoubleSide })
      k.place('surfboard', [[-17.4, -9.4, 1, 0.3, { rx: -0.12 }], [-16.7, -9.8, 0.95, -0.2, { rz: 0.15, c: '#ffd9c0' }]], { shadow: true })
      k.place('sandcastle', [[4.7, -6.2, 1.15, 0.2]], { shadow: true, side: T.DoubleSide })
      k.life(rollingBall(k.props.beachball, { z: -6.3, xs: [-4, 3.5] }))
      k.life(crabs(k.props.crab, { count: 3, z: -7.9, xs: [-22, 22] }))
      const sand = '#d8c2a6'
      k.place('rock_a', [[-13.8, -7.6, 0.55, 1, { c: sand }], [14.9, -8.4, 0.7, 2, { c: sand }], [-27, -10, 1.3, 0.5, { c: sand }]], { shadow: true })
      k.place('rock_c', [[-12.6, -9.0, 0.5, 2, { c: sand }], [27, -12, 1.4, 1, { c: sand }]], { shadow: true })
      k.place('rock_b', [[16.6, -7.8, 0.45, 1.3, { c: sand }], [-9.4, 6.2, 0.35, 1.3, { c: sand }], [8.8, 6.6, 0.3, 0.3, { c: sand }]], { shadow: true })
      k.place('bush', [[-12.4, -6.1, 0.8, 0.2, { c: '#cfe8b0' }], [13.6, -6.5, 0.85, 1, { c: '#cfe8b0' }], [-10.6, -7.6, 0.6, 2, { c: '#d8f0b8' }], [11.4, -8.3, 0.7, 3], [-21, -10, 1.1, 1], [22, -12, 1.2, 2], [-17, -9.5, 0.8, 0.4]], { shadow: true })
      const tufts = [...k.scatter(90, [-30, 30, -9.5, -5.3], { s: [0.7, 1.4], c: () => k.pick(['#e8e0a0', '#d8e8a0', '#f0e0b0']) }), ...k.scatter(26, [-11, 11, 5.0, 7.5], { s: [0.9, 1.5], c: '#e8e0a8', minR: 0 }).filter(([x]) => Math.abs(x) > 4.6)]
      k.place('grass', tufts.filter(([x, z]) => z > -7.9 || Math.abs(x) > 16), { side: T.DoubleSide })
      // distant islands: lumpy jungle over rock, with tiny palms
      k.place('rock_b', [[-95, -190, 14, 0.4, { c: '#9a8f86', s: [16, 9, 14] }], [140, -280, 16, 2, { c: '#9a8f86', s: [18, 8, 16] }]], { y: -2 })
      k.place('bush', [[-100, -190, 1, 0, { s: [26, 14, 20], c: '#7fb070' }], [-80, -185, 1, 0, { s: [16, 10, 14], c: '#90c080' }], [140, -282, 1, 0, { s: [30, 12, 22], c: '#7fb070' }]], { y: 1 })
      k.place('palm_a', [[-92, -180, 3.2, 0.3], [-84, -182, 2.6, 1.3], [134, -270, 3.4, 2]], { y: 9, sway: 0.2 })
      k.life(boats(k.props.sailboat, [{ p: [-14, -0.06, -34], s: 1.6, r: 0.3 }, { p: [24, -0.06, -62], s: 1.9, r: 2.8, drift: 0.4 }, { p: [-48, -0.06, -105], s: 2.4, r: 0.1 }]))
      k.life(flock(k.props.gull, { count: 6, y: [7, 12], z: [-14, -40], scale: 1.5, speed: 6.5 }))
      k.life(flock(k.props.gull, { count: 2, y: [11, 13], scale: 1.6, speed: 3.2, flap: 4, circle: { x: 8, z: -24, r: 7 } }))
      const gulls = k.life(flock(k.props.gull, { count: 8, y: [4, 9], z: [-6, -14], scale: 1.4, speed: 9, every: [999, 999] }))
      k.on((e) => e === 'goal' && gulls.scatter())
      bunting(k, PENNANTS)
      wisps(k, ['#f6dfb2', '#efd29c', '#fff0d0'])
      k.particles({ kind: 'leaf', count: 7, box: [-24, 24, 0, 9, -9, 4], colors: ['#5aa83a', '#8ccc3c', '#c0b040'], size: [0.18, 0.28], fall: 0.45, wind: 1.1, swirl: 0.8, spawn: 'upwind' })
    },
  },
  // ---------------------------------------------------------------- Canyon Creek
  {
    props: ['mesa_a', 'mesa_b', 'cactus_a', 'cactus_b', 'tumbleweed', 'windmill', 'windmill_rotor', 'rock_a', 'rock_b', 'rock_c', 'bush', 'grass', 'gull', 'cloud_a', 'cloud_b'],
    sky: { zenith: '#2667c8', mid: '#7fb0e6', horizon: '#ffd7a0', ground: '#d99a6a', sunDir: [-0.55, 0.1, -1], sunColor: '#ffcf8a', sunGlow: 1.35, haze: 0.9 },
    clouds: { count: 4, lit: '#fff1dc', shade: '#c9a3a8', rim: '#ffd8a0', sunDir: [-0.6, 0.5, 0.2], low: 0.05, high: 0.13 },
    fog: ['#f0caa0', 60, 480],
    light: { sun: ['#ffd6a2', 3.3, [-10, 8, 7]], hemi: ['#a9cdf5', '#e0905a', 1.0], rim: ['#ffb070', 1.7, [8, 4, -8]], env: 0.5 },
    wind: [1, 0.08, 1.1, 0.85],
    ground: {
      type: 'dirt',
      tile: 4,
      back: -420,
      shore: -11.2,
      height: (x, z) => {
        const creek = -0.42 * ss(-10.6, -11.6, z) * ss(-15.2, -14.2, z)
        return creek + ss(-16, -40, z) * (1.2 + fbm(x, z) * 1.6) + ss(16, 34, Math.abs(x)) * ss(-3, -8, z) * 0.8
      },
      varA: '#e6c8b0',
      varB: '#fff0e0',
      farTint: '#f3c9a8',
      wear: [[0, 0, 3.5, 2, '#a85a32', 0.3], [-7, 0, 1.8, 1.5, '#a85a32', 0.3], [7, 0, 1.8, 1.5, '#a85a32', 0.3]],
    },
    water: { shore: -11.2, far: -14.4, depth: 4.6, shallow: '#58c2b8', deep: '#2a8a98', sky: '#bcd8ee', wave: 0.015, spark: 1.4, foamColor: '#fff4e4', foam: 0.8 },
    grade: { saturation: 1.12, contrast: 1.05, vignette: 0.32, tint: [1.04, 0.99, 0.94] },
    bloom: { strength: 0.16, radius: 0.25, threshold: 1.5 },
    build(k) {
      const red = '#fff0e6'
      k.place('mesa_a', [[-30, -48, 2.3, 0.5], [36, -64, 3.0, 2], [-75, -150, 6, 1], [85, -180, 7, 3]], { sink: -0.4 })
      k.place('mesa_b', [[21, -40, 1.9, 1], [-10, -62, 2.6, 2.5], [48, -125, 5, 0.3], [-44, -110, 4, 1.6], [-140, -230, 7, 0]], { sink: -0.4 })
      k.place('cactus_a', [[-11.6, -7.3, 1.0, 0.6], [12.8, -8.8, 1.15, 2.2], [-18.5, -17, 1.3, 1], [23, -20, 1.2, 0.2], [6.5, -18, 1, 2.6], [-30, -25, 1.5, 1.5]], { shadow: true })
      k.place('cactus_b', [[10.6, -6.3, 1.1, 0.3], [-7.4, -6.7, 0.9, 2.1], [-6.8, 5.6, 0.75, 1], [7.2, 6.0, 0.7, 2.5], [16, -12.5, 1.1, 1]], { shadow: true })
      k.place('windmill', [[-15.2, -10.8, 0.85, 0.15]], { shadow: true, side: T.DoubleSide })
      k.life(spinner(k.props.windmill_rotor, [-15.2 + Math.sin(0.15) * 0.36, 6.62 * 0.85 - 0.02, -10.8 + Math.cos(0.15) * 0.36], { scale: 0.85, rotY: 0.15, k: 2.6 }))
      k.life(tumbleweeds(k.props.tumbleweed, { count: 3, lanes: [-7.4, -13.2, 5.6] }))
      k.place('rock_a', [[-13.6, -6.4, 0.6, 1, { c: red }], [15.4, -7.2, 0.8, 0.5, { c: red }], [-24, -9, 1.6, 2, { c: red }], [9.6, 6.1, 0.35, 1, { c: red }]], { shadow: true })
      k.place('rock_b', [[19, -8, 0.9, 2, { c: red }], [-9.8, 6.4, 0.4, 0.2, { c: red }], [27, -11, 1.8, 0.2, { c: red }]], { shadow: true })
      k.place('rock_c', [[-20, -10.2, 1.0, 1.2, { c: red }], [12, -16, 0.9, 0.4, { c: red }]], { shadow: true })
      k.place('bush', k.scatter(26, [-34, 34, -10.4, -5.6], { s: [0.35, 0.65], c: () => k.pick(['#b8bf86', '#a8b080', '#c8c090']) }), { shadow: true })
      k.place('grass', [...k.scatter(110, [-34, 34, -10.5, -5.4], { s: [0.8, 1.3], c: () => k.pick(['#e8c878', '#d8b060', '#f0d890']) }), ...k.scatter(24, [-11, 11, 5, 7.5], { s: [0.8, 1.3], c: '#e0c070' }).filter(([x]) => Math.abs(x) > 4.6)], { side: T.DoubleSide })
      k.place('grass', k.scatter(60, [-40, 40, -18, -14.6], { s: [1, 1.6], c: '#a8c070' }), { side: T.DoubleSide })
      k.life(flock(k.props.gull, { count: 2, tint: '#7a5236', y: [15, 19], scale: 2.4, speed: 4, flap: 2.6, circle: { x: -4, z: -34, r: 11 } }))
      // a dust devil wandering across the far flats
      const at = [-30, 0.2, -24]
      const devil = smoke(at, { count: 46, color: ['#e2b48a', '#d29e74', '#f0c8a0'], size: [0.8, 2.2], rise: 2.6, spread: 1.2, life: [1.6, 3.2], grow: 1.6, opacity: 0.32, wind: 0.2 })
      devil.cfg.swirl = 2.4
      k.life({ object: devil.object, parts: [devil], update: (dt, t) => {
        at[0] = Math.sin(t * 0.05) * 34
        at[2] = -24 + Math.sin(t * 0.13) * 4
        devil.update(dt, t)
      } })
      bunting(k, ['#e8432c', '#ffb627', '#2bb5a8', '#fff3dc', '#8a4fd8'])
      wisps(k, ['#e8b088', '#d89a70', '#f4c8a0'], { size: [0.6, 1.4], opacity: 0.22, box: [-30, 30, 0.03, 1.6, -14, 7] })
    },
  },
  // ---------------------------------------------------------------- Alpine Park
  {
    props: ['pine', 'mountain_a', 'mountain_b', 'chalet', 'bush', 'grass', 'flower', 'rock_a', 'rock_b', 'rock_c', 'cloud_a', 'cloud_b', 'butterfly', 'gull'],
    sky: { zenith: '#1a6fe4', mid: '#74b6f6', horizon: '#e6f5ff', ground: '#a8c8a0', sunDir: [0.3, 0.16, -1], sunColor: '#fff8e4', sunGlow: 1, haze: 0.7 },
    clouds: { count: 6, lit: '#ffffff', shade: '#a6bfe0', sunDir: [0.4, 0.7, 0.3], low: 0.06, high: 0.14 },
    fog: ['#d6eaf8', 60, 520],
    light: { sun: ['#fff3dc', 3.0, [-6, 12, 8]], hemi: ['#cfe6ff', '#8fbf6a', 1.15], rim: ['#e8f4ff', 1.3, [6, 6, -8]], env: 0.55 },
    wind: [1, 0.15, 0.85, 0.6],
    ground: {
      type: 'grass',
      tile: 2,
      back: -420,
      stripes: 0.16,
      height: (x, z) => ss(-9, -40, z) * (2 + fbm(x, z) * 2.4) + Math.max(0, -z - 60) * 0.04 + ss(16, 36, Math.abs(x)) * ss(-3, -8, z) * 1.2,
      varA: '#d8ecc0',
      varB: '#ffffff',
      farTint: '#c8e0b0',
      wear: [[-7.2, 0, 1.4, 1.2, '#8a7a4a', 0.35], [7.2, 0, 1.4, 1.2, '#8a7a4a', 0.35], [0, 0, 1.2, 0.8, '#8a7a4a', 0.25]],
    },
    grade: { saturation: 1.1, contrast: 1.04, vignette: 0.26, tint: [1.0, 1.01, 1.0] },
    bloom: { strength: 0.14, radius: 0.25, threshold: 1.55 },
    build(k) {
      const pines = []
      for (let i = 0; i < 170; i++) {
        const z = k.range(-9.5, -75),
          x = k.range(-70, 70)
        if (z > -16 && Math.abs(x) < 9) continue
        if (z > -26 && Math.abs(x) < 4) continue
        pines.push([x, z, k.range(0.8, 1.7) * (1 + (-z - 10) * 0.004), k.range(0, 6.28), { c: k.pick(['#ffffff', '#e8f4e8', '#f4fff0']) }])
      }
      pines.push([-11.2, -6.6, 1.1, 1], [12.4, -7.2, 1.2, 2], [-13.6, -8.8, 1.4, 3], [14.8, -9.6, 1.3, 4])
      k.place('pine', pines, { shadow: false, side: T.DoubleSide, sink: -0.1 })
      k.place('mountain_a', [[-45, -200, 5.6, 0.4], [135, -320, 7.2, 1.4]], { y: -1 })
      k.place('mountain_b', [[50, -240, 6.4, 2.2], [-150, -290, 6.6, 0.8], [0, -380, 9, 3]], { y: -1 })
      k.place('chalet', [[17, -15, 1.0, -0.5]], { shadow: true, glow: 'steady', glowI: 1.2 })
      const ch = new T.Vector3(0.9, 3.75, -0.6).applyAxisAngle(new T.Vector3(0, 1, 0), -0.5).add(new T.Vector3(17, k.height(17, -15), -15))
      puff(k, ch.toArray(), { count: 26, color: ['#e8e8ee', '#d0d4dc'], size: [0.6, 1.4], rise: 0.9, life: [3, 6], grow: 2.8, opacity: 0.45 })
      fence(k, -24, -10.6, -5.9)
      fence(k, 10.6, 24, -5.9)
      const colors = ['#ffffff', '#ffe14a', '#c58cff', '#ff7fa8', '#ffffff', '#8ad0ff']
      k.place('flower', [...k.scatter(220, [-30, 30, -12, -5.2], { s: [0.8, 1.4], c: () => k.pick(colors) }), ...k.scatter(50, [-11, 11, 5, 8], { s: [1, 1.5], c: () => k.pick(colors) }).filter(([x]) => Math.abs(x) > 4.2)], { side: T.DoubleSide })
      k.place('grass', [...k.scatter(260, [-32, 32, -12, -5.3], { s: [0.8, 1.5], c: () => k.pick(['#ffffff', '#e0f0c0', '#f0ffe0']) }), ...k.scatter(40, [-11, 11, 5, 8], { s: [1, 1.6] }).filter(([x]) => Math.abs(x) > 4.6)], { side: T.DoubleSide })
      k.place('bush', [[-12.6, -6.0, 0.7, 1], [13.2, -6.4, 0.8, 2], [-16, -8, 0.9, 3], [20, -10, 1, 0.4]], { shadow: true })
      const moss = '#c8d0b8'
      k.place('rock_a', [[-14.6, -6.8, 0.6, 1, { c: moss }], [9.6, 6.4, 0.32, 2, { c: moss }]], { shadow: true })
      k.place('rock_c', [[15.8, -7.4, 0.7, 2, { c: moss }], [-9.4, 6.0, 0.3, 1, { c: moss }], [-22, -12, 1.2, 0.5, { c: moss }]], { shadow: true })
      k.life(butterflies(k.props.butterfly, { count: 7, area: [-15, 15, 0.4, 2.6, -7.5, 5.5] }))
      k.life(flock(k.props.gull, { count: 7, tint: '#4a4550', y: [9, 14], z: [-20, -50], scale: 0.9, speed: 8, flap: 14 }))
      bunting(k, ['#e8432c', '#ffffff', '#2b8cff', '#ffcf21'])
      k.particles({ kind: 'glow', count: 70, box: [-18, 18, 0.3, 6, -8, 6], colors: ['#fff6c8', '#ffffff'], size: [0.05, 0.1], fall: -0.04, wind: 0.35, swirl: 0.35, additive: true, opacity: 0.75, flicker: 2 })
      k.particles({ kind: 'leaf', count: 6, box: [-24, 24, 0, 9, -9, 4], colors: ['#7fbf4a', '#c8d050', '#e0a040'], size: [0.14, 0.22], fall: 0.4, wind: 0.9, swirl: 0.8, spawn: 'upwind' })
    },
  },
  // ---------------------------------------------------------------- Harbor Lights
  {
    props: ['building_a', 'building_b', 'building_c', 'building_d', 'bridge', 'lighthouse', 'lamp', 'sailboat', 'gull', 'rock_a', 'rock_b', 'bush', 'cloud_b', 'cloud_a'],
    sky: { zenith: '#121440', mid: '#3a2c7c', horizon: '#ff9064', ground: '#2a2050', sunDir: [0.1, -0.03, -1], sunColor: '#ff7a50', sunGlow: 1.3, sunSize: 0, stars: 0.8, moon: 1, moonDir: [-0.45, 0.17, -1], haze: 0.9 },
    clouds: { count: 4, lit: '#ffa880', shade: '#3a2c6a', rim: '#ff9a6a', sunDir: [0.1, -0.2, -1], low: 0.05, high: 0.12 },
    fog: ['#4a3a80', 50, 380],
    light: { sun: ['#ffd8c0', 1.7, [-5, 10, 8]], hemi: ['#7a78e0', '#2a2a5a', 1.1], rim: ['#ff9a6a', 2.3, [4, 4, -9]], env: 0.6, exposure: 1.05 },
    wind: [1, 0.1, 0.7, 0.5],
    ground: {
      type: 'court',
      tile: 2,
      back: -7.2,
      rough: 0.5,
      shore: -1000,
      height: (x, z) => (z < -6.7 ? -2.5 : 0),
      varA: '#e8ecff',
      varB: '#ffffff',
      wear: [[0, 0, 7, 3, '#ffffff', 0.06]],
    },
    water: { shore: -6.7, shallow: '#28367a', deep: '#141844', sky: '#4a3a8a', wave: 0.04, spark: 0.5, foam: 0.25, foamColor: '#a8b0e8', sunDir: [0.1, 0.05, -1], sunColor: '#ff9a6a', y: -0.45 },
    grade: { saturation: 1.12, contrast: 1.06, vignette: 0.36, tint: [1.0, 0.98, 1.04] },
    bloom: { strength: 0.39, radius: 0.25, threshold: 1.15 },
    build(k) {
      // pier edge
      const wall = new T.Mesh(new T.BoxGeometry(400, 1.2, 0.5), new T.MeshStandardMaterial({ color: '#3a3456', roughness: 0.8 }))
      wall.position.set(0, -0.6, -6.95)
      k.add(wall)
      const posts = []
      for (let x = -40; x <= 40; x += 1.6) {
        const g = new T.CylinderGeometry(0.035, 0.035, 0.9, 6)
        g.translate(x, 0.45, -6.8)
        posts.push(g)
      }
      const rail = new T.CylinderGeometry(0.03, 0.03, 80, 6)
      rail.rotateZ(Math.PI / 2)
      rail.translate(0, 0.92, -6.8)
      posts.push(rail)
      k.add(new T.Mesh(mergeGeometries(posts), new T.MeshStandardMaterial({ color: '#c8c0e0', roughness: 0.4, metalness: 0.6 })))
      const city = []
      for (let i = 0; i < 52; i++) {
        const x = -100 + i * 4 + k.range(-1, 1)
        if (Math.abs(x + 40) < 6) continue
        city.push({ name: k.pick(['building_a', 'building_b', 'building_c', 'building_d', 'building_a']), it: [x * 1.5, k.range(-105, -140), k.range(1.8, 3.0), k.range(-0.15, 0.15)] })
      }
      for (const name of ['building_a', 'building_b', 'building_c', 'building_d'])
        k.place(name, city.filter((c) => c.name === name).map((c) => c.it), { y: -0.2, glow: 'twinkle', glowI: 2.4 })
      k.place('bridge', [[-42, -34, 1.6, 0]], { y: -0.5, glow: 'steady', glowI: 3 })
      k.life(traffic({ y: 2.2 * 1.6 - 0.5 + 0.32, z: -34, x0: -74, x1: -10, count: 14 }))
      k.place('lighthouse', [[24, -20, 1.0, 0.2]], { glow: 'steady', glowI: 3, y: -0.6 })
      const pivot = new T.Group()
      pivot.position.set(24, 6.5 + 0.55 - 0.6, -20)
      const b1 = beam({ length: 46, r0: 0.25, r1: 6, color: '#fff1c0', intensity: 0.2 })
      b1.rotation.z = Math.PI / 2 - 0.13 // aimed a little skyward so the sweep never floods the court
      const b2 = b1.clone()
      b2.rotation.z = -Math.PI / 2 + 0.13
      pivot.add(b1, b2)
      k.add(pivot)
      k.tick((dt, t) => (pivot.rotation.y = t * 0.55))
      halos(k, [[24, 6.45, -20, 3.2]], '#fff0c0', 3, 0.6)
      k.place('lamp', [[-10.8, -6.3, 1, 0], [10.8, -6.3, 1, Math.PI], [-21, -6.3, 1, 0], [21, -6.3, 1, Math.PI]], { glow: 'steady', glowI: 4, shadow: true })
      halos(k, [[-10.38, 3.06, -6.3], [10.38, 3.06, -6.3], [-20.58, 3.06, -6.3], [20.58, 3.06, -6.3]], '#ffd890', 1.8, 0.85)
      for (const x of [-10.4, 10.4]) {
        const l = new T.PointLight('#ffc878', 9, 11, 1.6)
        l.position.set(x, 2.9, -6.0)
        k.add(l)
      }
      k.life(garland([-10.6, 3.25, -6.45], [10.6, 3.25, -6.45], { sag: 1.1, kind: 'bulb', colors: ['#ffd27a', '#ff8a6a', '#8ad8ff', '#ffe9b0', '#c49aff'], spacing: 0.7, poles: false }))
      k.life(garland([-21, 3.25, -6.45], [-11, 3.25, -6.45], { sag: 0.8, kind: 'bulb', colors: ['#ffd27a', '#ffe9b0'], spacing: 0.8, poles: false }))
      k.life(garland([11, 3.25, -6.45], [21, 3.25, -6.45], { sag: 0.8, kind: 'bulb', colors: ['#ffd27a', '#ffe9b0'], spacing: 0.8, poles: false }))
      k.life(boats(k.props.sailboat, [{ p: [-8, -0.5, -17], s: 1.3, r: 0.4, drift: 0.15 }, { p: [13, -0.5, -27], s: 1.6, r: 2.9, drift: 0.2 }], { lights: true }))
      reflections(k, [
        ...city.map((c) => ({ x: c.it[0], z: c.it[1] + 2, w: 3.2, len: 60, color: k.pick(['#ffcf80', '#ffb070', '#9fe0ff']), i: 0.22 })),
        { x: -10.4, z: -9.5, w: 0.9, len: 3, color: '#ffc070', i: 1 },
        { x: 10.4, z: -9.5, w: 0.9, len: 3, color: '#ffc070', i: 1 },
        { x: 24, z: -20 - 1, w: 2, len: 13, color: '#fff0c0', i: 0.7 },
        { x: 6, z: -300, w: 40, len: 280, color: '#ff8a5a', i: 0.18 },
      ])
      k.life(flock(k.props.gull, { count: 4, tint: '#c8c8dc', y: [8, 12], z: [-12, -30], scale: 1.4, speed: 6 }))
      k.place('rock_b', [[24, -20, 2.4, 1, { c: '#6a6a80' }], [-26, -12, 2, 0.5, { c: '#6a6a80' }]], { y: -1.4 })
      k.particles({ kind: 'glow', count: 40, box: [-30, 30, -0.4, -0.3, -40, -8], colors: ['#ffe0a0', '#ffffff', '#ffb890'], size: [0.25, 0.5], additive: true, flicker: 7, opacity: 0.8, wind: 0.05, swirl: 0.05 })
      k.particles({ kind: 'glow', count: 24, box: [-14, 14, 1.2, 4.5, -8, -4], colors: ['#fff6a0', '#d8ff9a'], size: [0.08, 0.14], additive: true, flicker: 3, opacity: 0.9, wind: 0.2, swirl: 0.6 })
    },
  },
  // ---------------------------------------------------------------- Frost Lake
  {
    props: ['pine_snow', 'mountain_a', 'mountain_b', 'snowman', 'chalet_snow', 'rock_a', 'rock_b', 'rock_c', 'cloud_b', 'fan', 'grass'],
    sky: { zenith: '#0b1b44', mid: '#2a4f96', horizon: '#ffc4dc', ground: '#b8c4e4', sunDir: [-0.3, 0.012, -1], sunColor: '#ff9ec0', sunGlow: 0.7, sunSize: 0, stars: 0.7, aurora: 1.4, haze: 0.5 },
    fog: ['#a8b4dc', 70, 520],
    light: { sun: ['#ffd8e8', 2.2, [-6, 9, 8]], hemi: ['#9ab4ff', '#dfe6f6', 1.1], rim: ['#ff8ec0', 1.7, [5, 4, -9]], env: 0.6 },
    wind: [1, 0.05, 0.9, 0.7],
    ground: {
      type: 'snow',
      tile: 4,
      back: -420,
      lines: '#3a7bd0',
      rough: 0.7,
      bump: 4,
      height: (x, z) => {
        if (z < -8) {
          const far = ss(-58, -64, z) * (1.5 + fbm(x, z) * 1.5)
          return Math.max((z + 8) * 0.15, -0.6) + far
        }
        return ss(14, 30, Math.abs(x)) * 0.8 + Math.max(0, -6.5 - z) * 0.12 * ss(10, 16, Math.abs(x))
      },
      varA: '#dce6f8',
      varB: '#f4f8ff',
      wear: [[0, 0, 3, 2, '#c8d8f0', 0.35]],
    },
    water: { ice: true, shore: -8.4, shallow: '#9cc8ec', deep: '#5a8cc8', sky: '#c8a8e0', foamColor: '#eef3ff', spark: 1.4, depth: 60, y: -0.05 },
    grade: { saturation: 1.1, contrast: 1.08, vignette: 0.34, tint: [0.99, 0.99, 1.04] },
    bloom: { strength: 0.29, radius: 0.25, threshold: 1.25 },
    build(k) {
      const near = [[-11.6, -6.9, 1.1, 1], [-14.2, -9.2, 1.4, 2], [12.8, -7.4, 1.2, 3], [16, -9.8, 1.5, 0.5], [-19, -8, 1.3, 2], [21, -8.6, 1.4, 1], [-24, -11, 1.6, 0], [27, -12, 1.7, 2]]
      const far = []
      for (let i = 0; i < 120; i++) {
        const z = k.range(-60, -95),
          x = k.range(-110, 110)
        far.push([x, z, k.range(1.4, 2.6), k.range(0, 6.28)])
      }
      for (let i = 0; i < 30; i++) {
        const x = k.range(-40, 40) + (Math.random() < 0.5 ? -1 : 1) * 14
        far.push([Math.sign(x) * Math.max(Math.abs(x), 15), k.range(-10, -40), k.range(1.1, 1.8), k.range(0, 6.28)])
      }
      k.place('pine_snow', [...near, ...far], { side: T.DoubleSide, sway: 0.7 })
      k.place('mountain_a', [[-30, -190, 5.8, 0.4], [150, -310, 7.2, 1.4]], { y: -1 })
      k.place('mountain_b', [[60, -230, 6.4, 2.2], [-150, -280, 6.4, 0.8]], { y: -1 })
      for (const [x, y, z] of [[-30, 46, -190], [60, 39, -230]])
        puff(k, [x, y, z], { count: 18, color: ['#ffffff', '#f0f4ff'], size: [6, 12], rise: 0.4, spread: 3, life: [4, 7], grow: 2, opacity: 0.25, wind: 2.2 })
      k.place('snowman', [[-9.9, -6.4, 1.1, 0.45]], { shadow: true, side: T.DoubleSide })
      k.place('chalet_snow', [[-26, -63, 1.6, 0.35], [34, -70, 1.6, -0.4]], { glow: 'steady', glowI: 2.2 })
      for (const [x, z, r] of [[-26, -63, 0.35], [34, -70, -0.4]]) {
        const c = new T.Vector3(0.9, 3.75, -0.6).multiplyScalar(1.6).applyAxisAngle(new T.Vector3(0, 1, 0), r).add(new T.Vector3(x, k.height(x, z), z))
        puff(k, c.toArray(), { count: 22, color: ['#eef0f8', '#d8dce8'], size: [1, 2.4], rise: 1, life: [3, 6], grow: 2.5, opacity: 0.4 })
      }
      const ice = '#eef4ff'
      k.place('rock_a', [[-13.2, -6.2, 0.6, 1, { c: ice }], [9.6, 6.4, 0.35, 1, { c: ice }]], { shadow: true })
      k.place('rock_c', [[14.4, -6.8, 0.6, 2, { c: ice }], [-9.6, 6.2, 0.3, 1, { c: ice }]], { shadow: true })
      k.place('rock_b', [[-18, -8.3, 1.2, 2, { c: ice }], [18.5, -8.2, 1.1, 0.4, { c: ice }]], { shadow: true, sink: -0.2 })
      k.place('grass', k.scatter(50, [-26, 26, -8, -5.4], { s: [0.7, 1.2], c: '#c8c0a0' }), { side: T.DoubleSide })
      // skaters gliding on the lake
      const sk = new T.InstancedMesh(k.props.fan, propMaterial({ mode: 'fan' }), 4)
      sk.instanceMatrix.setUsage(T.DynamicDrawUsage)
      sk.frustumCulled = false
      const kc = ['#e84a5f', '#2b8cff', '#ffcf21', '#2bd1a0']
      kc.forEach((c, i) => sk.setColorAt(i, new T.Color(c)))
      sk.material.userData.u.uCheer.value = 0.12
      const d = new T.Object3D()
      k.add(sk)
      k.tick((dt, t) => {
        for (let i = 0; i < 4; i++) {
          const a = t * (0.25 + i * 0.04) + i * 1.7
          const x = Math.cos(a) * (9 + i * 2) + (i - 1.5) * 6,
            z = -24 - i * 5 + Math.sin(a) * 3.5
          d.position.set(x, -0.05, z)
          d.rotation.set(0, -a, Math.sin(t * 2 + i) * 0.12)
          d.scale.setScalar(1.6)
          d.updateMatrix()
          sk.setMatrixAt(i, d.matrix)
        }
        sk.instanceMatrix.needsUpdate = true
      })
      bunting(k, ['#3a7bd0', '#ffffff', '#ff5a7a', '#9fd8ff'])
      k.particles({ kind: 'glow', count: 650, box: [-34, 34, 0, 15, -36, 9], colors: ['#ffffff', '#eef4ff', '#f6f0ff'], size: [0.06, 0.13], fall: 0.9, wind: 0.8, swirl: 0.55, spawn: 'top', opacity: 0.95 })
      k.particles({ kind: 'glow', count: 50, box: [-12, 12, 0, 9, 1, 9], colors: ['#ffffff'], size: [0.14, 0.22], fall: 1.1, wind: 0.8, swirl: 0.6, spawn: 'top', opacity: 0.9 })
      wisps(k, ['#ffffff', '#eef4ff'], { opacity: 0.35, size: [0.4, 0.9] })
    },
  },
  // ---------------------------------------------------------------- Sakura Hills
  {
    props: ['sakura', 'torii', 'toro', 'chochin', 'pagoda', 'fuji', 'bush', 'grass', 'flower', 'rock_a', 'rock_c', 'cloud_a', 'cloud_b', 'butterfly', 'gull'],
    sky: { zenith: '#4b8be0', mid: '#a6c6f2', horizon: '#ffe2e8', ground: '#c8e0b0', sunDir: [0.35, 0.12, -1], sunColor: '#ffe9d0', sunGlow: 1.15, haze: 0.8 },
    clouds: { count: 5, lit: '#ffffff', shade: '#d6b6d8', rim: '#ffe6ee', sunDir: [0.4, 0.6, 0.2] },
    fog: ['#f4e0ec', 60, 500],
    light: { sun: ['#fff0e0', 2.9, [-7, 11, 8]], hemi: ['#ffe0ec', '#a8d080', 1.15], rim: ['#ffd0e0', 1.4, [6, 5, -8]], env: 0.55 },
    wind: [1, 0.1, 0.9, 0.75],
    ground: {
      type: 'grass',
      tile: 2,
      back: -420,
      stripes: 0.08,
      petals: true,
      height: (x, z) => ss(-12, -45, z) * (3 + fbm(x * 0.8, z) * 3) + Math.max(0, -z - 80) * 0.03 + ss(16, 36, Math.abs(x)) * ss(-3, -8, z) * 1,
      varA: '#e8f4d0',
      varB: '#ffffff',
      farTint: '#d8ecc0',
      wear: [[0, 0, 2.6, 1.6, '#c8b48a', 0.25]],
    },
    grade: { saturation: 1.1, contrast: 1.03, vignette: 0.26, tint: [1.02, 0.99, 1.01] },
    bloom: { strength: 0.14, radius: 0.25, threshold: 1.5 },
    build(k) {
      k.place('torii', [[0, -11, 1.25, 0]], { shadow: true })
      const near = [[-12, -7.6, 1.0, 0.3], [12.6, -8.2, 1.1, 2.2], [-17.8, -13, 1.25, 1], [18.8, -14, 1.25, 3], [-7, -18, 1.1, 2], [8, -20, 1.15, 0.5]]
      const far = []
      for (let i = 0; i < 34; i++) far.push([k.range(-80, 80), k.range(-26, -90), k.range(0.9, 1.5), k.range(0, 6.28)])
      k.place('sakura', near, { shadow: true, sway: 1.1 })
      k.place('sakura', far, { sway: 1.1 })
      k.place('toro', [[-5, -7.3, 1.05, 0.2], [5, -7.3, 1.05, -0.2]], { glow: 'flicker', glowI: 2.4, shadow: true })
      halos(k, [[-5, 1.38, -7.1, 0.9], [5, 1.38, -7.1, 0.9]], '#ffc070', 0.9, 0.6)
      k.place('pagoda', [[-30, -52, 1.6, 0.6]], { glow: 'steady', glowI: 0.8 })
      k.place('fuji', [[30, -270, 7, 0]], { y: -2 })
      k.place('bush', [...k.scatter(18, [-28, 28, -10, -5.6], { s: [0.5, 0.9], c: () => k.pick(['#ffb0cc', '#ff8fb8', '#d8f0c0', '#ffc8dc']) }), [-8.8, 5.6, 0.5, 1, { c: '#ffb0cc' }], [8.8, 6.0, 0.55, 2, { c: '#d8f0c0' }]], { shadow: true })
      k.place('flower', k.scatter(120, [-28, 28, -11, -5.4], { s: [0.8, 1.3], c: () => k.pick(['#ffffff', '#ffd6e6', '#fff0a0']) }), { side: T.DoubleSide })
      k.place('grass', [...k.scatter(200, [-30, 30, -11, -5.3], { s: [0.8, 1.4] }), ...k.scatter(36, [-11, 11, 5, 8], { s: [1, 1.5] }).filter(([x]) => Math.abs(x) > 4.6)], { side: T.DoubleSide })
      k.place('rock_a', [[-14, -6.6, 0.5, 1, { c: '#d0ccc4' }]], { shadow: true })
      k.place('rock_c', [[14.6, -7, 0.55, 2, { c: '#d0ccc4' }]], { shadow: true })
      bunting(k, ['#e8342a'], { kind: 'lantern', lantern: k.props.chochin, z: -7.8, hi: 4.6, lo: 3.4 })
      for (const s of [-1, 1]) {
        const g = new T.CylinderGeometry(0.06, 0.08, 4.7, 8)
        g.translate(s * 11.2, 2.3, -7.8)
        const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#3a2a2a', roughness: 0.8 }))
        m.castShadow = true
        k.add(m)
      }
      k.life(butterflies(k.props.butterfly, { count: 6, area: [-15, 15, 0.4, 2.6, -7.5, 5.5], colors: ['#ffffff', '#ffd23a', '#ff9fc0', '#9fd0ff'] }))
      k.life(flock(k.props.gull, { count: 6, tint: '#4a4048', y: [10, 14], z: [-25, -50], scale: 0.9, speed: 8, flap: 13 }))
      const petals = k.particles({ kind: 'petal', count: 340, box: [-24, 24, 0, 9.5, -12, 7], colors: ['#ffc6d9', '#ffb0cb', '#ffe0ea', '#ff9fbf', '#fff0f4'], size: [0.08, 0.13], fall: 0.42, wind: 1.15, swirl: 0.95, wake: 1.5, spawn: 'top', spin: 5 })
      petals.object.material.emissive = new T.Color('#3a1020')
      k.on((e, p, b) => {
        if (e === 'goal' || e === 'power') U.uWind.value.z += 0.6
      })
    },
  },
  // ---------------------------------------------------------------- Lava Island
  {
    props: ['volcano', 'palm_a', 'palm_b', 'rock_a', 'rock_b', 'rock_c', 'bush', 'grass', 'cloud_a', 'cloud_b', 'gull'],
    sky: { zenith: '#221646', mid: '#8a3c6a', horizon: '#ffa866', ground: '#4a2a3a', sunDir: [0.22, 0.035, -1], sunColor: '#ff9a4a', sunGlow: 0.9, sunSize: 0.0014, haze: 0.8 },
    clouds: { count: 5, lit: '#ffae80', shade: '#5a2e60', rim: '#ffcf9a', sunDir: [0.3, -0.1, -1], low: 0.04, high: 0.11 },
    fog: ['#b87078', 80, 600],
    light: { sun: ['#ffb478', 2.9, [-6, 8, 8]], hemi: ['#c080b0', '#5a2a2a', 0.95], rim: ['#ff6a2a', 2.6, [3, 4, -9]], env: 0.55 },
    wind: [1, 0.1, 1.0, 0.7],
    ground: {
      type: 'volcanic',
      tile: 3,
      back: -40,
      shore: -8.4,
      cracks: 1.8,
      height: (x, z) => (z < -7.6 ? (z + 7.6) * 0.085 + Math.sin(x * 0.45) * 0.025 : 0) + ss(18, 40, Math.abs(x)) * ss(-4, -7, z) * 0.6,
      varA: '#d8c8c0',
      varB: '#ffffff',
      wear: [[0, 0, 3, 1.8, '#3a2622', 0.3]],
      footprints: '#2a1a18',
    },
    water: { shore: -8.4, shallow: '#c86a5e', deep: '#3a2458', sky: '#ff9a7a', foamColor: '#ffd8c0', sunColor: '#ffb070', wave: 0.05, spark: 1.6 },
    grade: { saturation: 1.12, contrast: 1.07, vignette: 0.38, tint: [1.04, 0.98, 0.97] },
    bloom: { strength: 0.27, radius: 0.25, threshold: 1.35 },
    build(k) {
      const vmat = propMaterial({ mode: 'none', glow: 'lava', glowI: 1.8 })
      k.place('volcano', [[-14, -210, 4.3, 0.6]], { y: -2, material: vmat, noCull: true })
      const top = [-14, 9.5 * 4.3 * 0.8 - 2 + 1, -210]
      const v = k.life(volcanoFx(top, [vmat]))
      k.on((e) => {
        if (e === 'goal') v.erupt(1.2)
        if (e === 'power') v.erupt(0.6)
      })
      const shade = k.mat({ side: T.DoubleSide })
      k.place('palm_a', [[-11.8, -6.8, 1.0, 0.35], [12.9, -7.4, 1.08, Math.PI + 0.3], [-20, -12, 1.2, 0.9], [25, -14, 1.3, 2.5]], { material: shade, shadow: true })
      k.place('palm_b', [[-9.6, -9, 1.0, 2.0], [10.8, -9.8, 1.05, 3.6], [-26, -15, 1.2, 1.4], [19, -11, 1.1, 4.4]], { material: shade, shadow: true })
      const basalt = '#6a5a5c'
      k.place('rock_a', [[-13.6, -7.4, 0.7, 1, { c: basalt }], [14.6, -8.2, 0.8, 2, { c: basalt }], [-9.6, 6.2, 0.35, 2, { c: basalt }]], { shadow: true })
      k.place('rock_b', [[16.8, -7.2, 0.6, 1.3, { c: basalt }], [-17, -8.6, 0.9, 0.4, { c: basalt }], [9, 6.5, 0.32, 0.3, { c: basalt }], [40, -60, 8, 1, { c: '#4a3a40' }], [-60, -80, 10, 2, { c: '#4a3a40' }]], { shadow: true })
      k.place('bush', [[-12.4, -6.2, 0.8, 0.2, { c: '#a8c090' }], [13.6, -6.6, 0.85, 1, { c: '#a8c090' }], [-22, -10, 1.1, 1], [22, -12, 1.2, 2]], { shadow: true })
      k.place('grass', k.scatter(80, [-30, 30, -9.5, -5.3], { s: [0.7, 1.3], c: () => k.pick(['#c8c890', '#b0b880']) }).filter(([x, z]) => z > -8 || Math.abs(x) > 16), { side: T.DoubleSide })
      k.life(torches([[-10.6, -5.6], [10.6, -5.6], [-15.4, -7.2, 2.6], [15.4, -7.4, 2.6]]))
      for (const [x, z, h] of [[-10.6, -5.6, 2.2], [10.6, -5.6, 2.2]]) {
        const l = new T.PointLight('#ff9a3a', 6, 9, 1.6)
        l.position.set(x, h + 0.5, z + 0.3)
        k.add(l)
        k.tick((dt, t) => (l.intensity = 5 + Math.sin(t * 13 + x) * 0.8 + Math.sin(t * 7.3) * 0.6))
      }
      k.life(flock(k.props.gull, { count: 5, tint: '#3a2a3a', y: [8, 13], z: [-18, -40], scale: 1.3, speed: 7 }))
      bunting(k, ['#ff6a1a', '#ffcf21', '#2bd1a0', '#fff3dc', '#e8342a'])
      k.particles({ kind: 'glow', count: 170, box: [-26, 26, 0, 13, -12, 6], colors: ['#ff8a2a', '#ffc84a', '#ff5a1a'], size: [0.05, 0.12], rise: 0.7, wind: 0.9, swirl: 0.7, additive: true, flicker: 9, spawn: 'bottom', life: [3, 7], wake: 1.2 })
      k.particles({ kind: 'glow', count: 90, box: [-26, 26, 0, 13, -12, 6], colors: ['#5a4a4a', '#7a6a6a', '#4a3c3c'], size: [0.06, 0.11], fall: 0.35, wind: 0.8, swirl: 0.5, spawn: 'top', opacity: 0.8 })
    },
  },
  // ---------------------------------------------------------------- Crown Arena
  {
    props: ['stand', 'floodlight', 'fan', 'building_a', 'building_b', 'building_c', 'cloud_b'],
    sky: { zenith: '#060924', mid: '#16134a', horizon: '#46307e', ground: '#120f30', sunDir: [0, -0.3, -1], sunGlow: 0, sunSize: 0, stars: 0.9, moon: 0.8, moonDir: [0.55, 0.2, -1], haze: 0.8 },
    fog: ['#2a2260', 70, 420],
    light: { sun: ['#f4f6ff', 3.3, [-4, 14, 10]], hemi: ['#6a78e0', '#2a5a3a', 1.05], rim: ['#a8b8ff', 2.2, [6, 8, -8]], env: 0.5, exposure: 1.05 },
    wind: [1, 0.1, 0.55, 0.4],
    ground: {
      type: 'grass',
      tile: 2,
      back: -60,
      stripes: 0.24,
      rough: 0.85,
      varA: '#e6f4dc',
      varB: '#ffffff',
      wear: [[-7.2, 0, 1.4, 1.2, '#7a8a4a', 0.3], [7.2, 0, 1.4, 1.2, '#7a8a4a', 0.3]],
    },
    grade: { saturation: 1.12, contrast: 1.07, vignette: 0.38, tint: [0.99, 0.99, 1.04] },
    bloom: { strength: 0.42, radius: 0.25, threshold: 1.15 },
    build(k) {
      const stands = [
        { p: [0, 0, -9.2], s: [1.25, 1.1, 1.1], r: 0 },
        { p: [0, 5.2, -16.8], s: [1.7, 1.15, 1.1], r: 0 },
        { p: [-27, 0, -12.5], s: [0.8, 1.1, 1.1], r: 0.55 },
        { p: [27, 0, -12.5], s: [0.8, 1.1, 1.1], r: -0.55 },
      ]
      k.place('stand', stands, { glow: 'pulse', glowI: 0.55 })
      const seats = []
      const m = new T.Matrix4(),
        q = new T.Quaternion(),
        p = new T.Vector3()
      for (const st of stands) {
        m.compose(new T.Vector3(...st.p), q.setFromAxisAngle(new T.Vector3(0, 1, 0), st.r), new T.Vector3(...st.s))
        for (let tier = 0; tier < 7; tier++)
          for (let i = 0; i < 47; i++) {
            if (Math.random() < 0.18) continue
            p.set(-13 + 0.28 + i * 0.55 + (Math.random() - 0.5) * 0.08, 0.7 + 0.45 * tier + 0.1, -(0.8 * tier + 0.5)).applyMatrix4(m)
            seats.push({ p: p.toArray(), r: st.r, s: 1.05 + Math.random() * 0.15 })
          }
      }
      const fans = k.life(crowd(k.props.fan, seats, { colors: ['#2b6cff', '#2b6cff', '#ffffff', '#ff3b3b', '#ffcf21', '#1a1a2a', '#2b6cff'] }))
      k.on((e, pl, b) => {
        if (e === 'goal') fans.cheer(1)
        if (e === 'power' || e === 'head') fans.cheer(0.5)
        if (e === 'post') fans.cheer(0.6)
      })
      k.place('floodlight', [[-19, -14, 1, 0.35], [19, -14, 1, -0.35], [-34, -24, 1.1, 0.5], [34, -24, 1.1, -0.5]], { glow: 'steady', glowI: 3.5, y: 0 })
      for (const [x, z, s] of [[-19, -14, 1], [19, -14, 1], [-34, -24, 1.1], [34, -24, 1.1]]) {
        const head = new T.Vector3(x, 14.4 * s, z + 0.2)
        const b = beam({ length: head.distanceTo(new T.Vector3(x * 0.15, 0, 0)), r0: 1.2, r1: 6, color: '#e8f0ff', intensity: 0.16 })
        b.position.copy(head)
        b.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), new T.Vector3(x * 0.15, 0, 0).sub(head).normalize())
        k.add(b)
        halos(k, [[x, 14.4 * s, z + 0.6, 7]], '#eef4ff', 7, 0.7)
      }
      const sl = []
      for (const x of [-40, 40]) {
        const b = beam({ length: 140, r0: 0.6, r1: 5, color: '#b8c8ff', intensity: 0.12 })
        b.position.set(x, 0, -70)
        k.add(b)
        sl.push(b)
      }
      k.tick((dt, t) => sl.forEach((b, i) => b.rotation.set(Math.PI + 0.25 * Math.sin(t * 0.3 + i * 2), 0, 0.45 * Math.sin(t * 0.21 + i * 1.7))))
      const city = []
      for (let i = 0; i < 40; i++) city.push([k.range(-120, 120), k.range(-95, -130), k.range(1.6, 3), k.range(-0.2, 0.2)])
      k.place('building_a', city.slice(0, 14), { glow: 'twinkle', glowI: 2.2 })
      k.place('building_b', city.slice(14, 26), { glow: 'twinkle', glowI: 2.2 })
      k.place('building_c', city.slice(26), { glow: 'twinkle', glowI: 2.2 })
      // pitch-side boards and a track ring
      const board = new T.Mesh(new T.BoxGeometry(60, 0.7, 0.12), propMaterial({ mode: 'none', glow: 'pulse', glowI: 0.9 }))
      board.geometry = plain(board.geometry.toNonIndexed())
      const n = board.geometry.attributes.position.count
      const col = board.geometry.attributes.color
      for (let i = 0; i < n; i++) {
        const x = board.geometry.attributes.position.getX(i)
        const c = new T.Color().setHSL(((x + 30) / 60) * 3 % 1, 0.8, 0.55)
        col.setXYZ(i, c.r, c.g, c.b)
        board.geometry.attributes._glow.setX(i, 1)
      }
      board.position.set(0, 0.35, -6.6)
      k.add(board)
      k.life(garland([-15.8, 7.4, -12.3], [15.8, 7.4, -12.3], { sag: 0.25, colors: ['#2b6cff', '#ffffff', '#ff3b3b', '#ffcf21'], spacing: 0.9, poles: false }))
      const fw = k.life(fireworks())
      k.on((e) => e === 'goal' && fw.launch(7))
      k.particles({ kind: 'glow', count: 40, box: [-24, 24, 2, 14, -12, -4], colors: ['#ffffff', '#cfe0ff'], size: [0.05, 0.1], fall: 0.05, wind: 0.2, swirl: 0.3, additive: true, opacity: 0.5, flicker: 4 })
    },
  },
]

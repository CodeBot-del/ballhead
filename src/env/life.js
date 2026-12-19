// Animated actors that give each court life: birds, boats, crabs, crowds, beams, garlands and more.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { U, propMaterial, gustAt, softTexture } from './core.js'
import { Particles, Sparks } from './fx.js'

const R = Math.random
const lerp = (a, b, t) => a + (b - a) * t
const dummy = new T.Object3D()

// Bring any geometry to a common, mergeable layout.
export function plain(geo, matrix, extraWind = null) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone()
  if (matrix) g.applyMatrix4(matrix)
  const n = g.attributes.position.count
  const out = new T.BufferGeometry()
  out.setAttribute('position', new T.Float32BufferAttribute(Array.from(g.attributes.position.array), 3))
  if (!g.attributes.normal) g.computeVertexNormals()
  out.setAttribute('normal', new T.Float32BufferAttribute(Array.from(g.attributes.normal.array), 3))
  const col = new Float32Array(n * 3),
    wind = new Float32Array(n),
    glow = new Float32Array(n)
  const c = g.attributes.color
  for (let i = 0; i < n; i++) {
    col[i * 3] = c ? c.getX(i) : 1
    col[i * 3 + 1] = c ? c.getY(i) : 1
    col[i * 3 + 2] = c ? c.getZ(i) : 1
    wind[i] = g.attributes._wind ? g.attributes._wind.getX(i) : 0
    glow[i] = g.attributes._glow ? g.attributes._glow.getX(i) : 0
    if (extraWind) wind[i] += extraWind(out.attributes.position.getY(i), i)
  }
  out.setAttribute('color', new T.BufferAttribute(col, 3))
  out.setAttribute('_wind', new T.BufferAttribute(wind, 1))
  out.setAttribute('_glow', new T.BufferAttribute(glow, 1))
  return out
}

function colorGeo(geo, hex, wind = 0, glow = 0) {
  const c = new T.Color(hex)
  const g = geo.index ? geo.toNonIndexed() : geo
  const n = g.attributes.position.count
  g.deleteAttribute('uv')
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(col, i * 3)
  g.setAttribute('color', new T.BufferAttribute(col, 3))
  g.setAttribute('_wind', new T.BufferAttribute(new Float32Array(n).fill(wind), 1))
  g.setAttribute('_glow', new T.BufferAttribute(new Float32Array(n).fill(glow), 1))
  return plain(g)
}

// ---------------------------------------------------------------------------
// Garlands: pennants, string lights or lanterns hung on a sagging line between two points.
export function garland(a, b, { sag = 0.8, kind = 'pennant', colors, spacing = 0.42, lantern, poles = true }) {
  a = new T.Vector3(...a)
  b = new T.Vector3(...b)
  const at = (t) => new T.Vector3().lerpVectors(a, b, t).add(new T.Vector3(0, -sag * 4 * t * (1 - t), 0))
  const sway = (t) => 0.35 * Math.sin(Math.PI * t) + 0.02
  const parts = []
  const len = a.distanceTo(b)
  const n = Math.max(2, Math.round(len / spacing))
  // the line itself, as a thin ribbon
  const line = []
  for (let i = 0; i < 40; i++) {
    const p = at(i / 39)
    line.push(p)
  }
  for (let i = 0; i < 39; i++) {
    const p = line[i],
      q = line[i + 1]
    const g = new T.BufferGeometry().setFromPoints([
      p, q, new T.Vector3(q.x, q.y - 0.025, q.z), p, new T.Vector3(q.x, q.y - 0.025, q.z), new T.Vector3(p.x, p.y - 0.025, p.z),
    ])
    g.computeVertexNormals()
    const w = sway(i / 39)
    parts.push(colorGeo(g, '#3b2c2a', w))
  }
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n
    const p = at(t),
      q = at(t + 0.6 / n)
    const w = sway(t)
    const col = colors[i % colors.length]
    if (kind === 'pennant') {
      const tip = p.clone().lerp(q, 0.5).add(new T.Vector3(0.04, -0.42, 0))
      const g = new T.BufferGeometry().setFromPoints([p, q, tip])
      g.computeVertexNormals()
      const cg = colorGeo(g, col, w)
      cg.attributes._wind.setX(2, w + 0.9)
      parts.push(cg)
    } else if (kind === 'bulb') {
      const g = new T.SphereGeometry(0.075, 10, 8)
      g.translate(p.x, p.y - 0.12, p.z)
      parts.push(colorGeo(g, col, w + 0.05, 1))
      const cap = new T.CylinderGeometry(0.035, 0.035, 0.08, 6)
      cap.translate(p.x, p.y - 0.04, p.z)
      parts.push(colorGeo(cap, '#2a2630', w))
    } else if (kind === 'lantern' && lantern) {
      const m = new T.Matrix4().compose(
        new T.Vector3(p.x, p.y - 0.55, p.z),
        new T.Quaternion(),
        new T.Vector3(1.2, 1.2, 1.2),
      )
      parts.push(plain(lantern, m, (y) => w + 0.25 * Math.max(0, p.y - y)))
      const str = new T.CylinderGeometry(0.006, 0.006, 0.08, 4)
      str.translate(p.x, p.y - 0.04, p.z)
      parts.push(colorGeo(str, '#2a2630', w))
    }
  }
  if (poles)
    for (const e of [a, b]) {
      if (e.y < 0.5) continue
      const g = new T.CylinderGeometry(0.045, 0.06, e.y + 0.1, 8)
      g.translate(e.x, e.y / 2 - 0.05, e.z)
      parts.push(colorGeo(g, '#8a5a36'))
      const k = new T.SphereGeometry(0.08, 10, 8)
      k.translate(e.x, e.y + 0.05, e.z)
      parts.push(colorGeo(k, '#ffd76a'))
    }
  const glowMode = kind === 'bulb' ? 'pulse' : kind === 'lantern' ? 'flicker' : null
  const mesh = new T.Mesh(
    mergeGeometries(parts),
    propMaterial({ side: T.DoubleSide, glow: glowMode, glowI: kind === 'bulb' ? 3.2 : 1.6, rough: 0.7 }),
  )
  return { object: mesh }
}

// ---------------------------------------------------------------------------
// Birds crossing the sky in loose flocks, or hawks circling.
export function flock(geo, { count = 7, tint = '#ffffff', y = [9, 16], z = [-25, -70], scale = 1.6, speed = 7, flap = 9, circle = null, every = [6, 14] }) {
  const mat = propMaterial({ mode: 'flap', flapSpeed: flap, side: T.DoubleSide, color: tint, rough: 0.6 })
  const mesh = new T.InstancedMesh(geo, mat, count)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  const birds = []
  let wait = R() * 3
  const launch = () => {
    const dir = R() < 0.5 ? 1 : -1
    const zz = lerp(z[0], z[1], R()),
      yy = lerp(y[0], y[1], R())
    const reach = 15 + -zz * 0.75
    birds.length = 0
    for (let i = 0; i < count; i++)
      birds.push({
        x: -dir * reach - i * dir * (1 + R() * 1.4),
        y: yy + (R() - 0.5) * 2.5 + Math.abs(i - count / 2) * 0.3,
        z: zz + (R() - 0.5) * 6,
        dir,
        reach,
        s: scale * (0.8 + R() * 0.4),
        ph: R() * 10,
      })
  }
  if (circle)
    for (let i = 0; i < count; i++)
      birds.push({ ang: R() * 6.28, r: circle.r * (0.7 + R() * 0.6), y: lerp(y[0], y[1], R()), s: scale, ph: R() * 10, dir: 1 })
  return {
    object: mesh,
    update(dt, t) {
      if (!circle && !birds.length) {
        wait -= dt
        if (wait < 0) launch()
        mesh.count = 0
        return
      }
      let alive = 0
      for (const b of birds) {
        if (circle) {
          b.ang += (dt * speed) / b.r
          dummy.position.set(circle.x + Math.cos(b.ang) * b.r, b.y + Math.sin(t * 0.5 + b.ph) * 0.6, circle.z + Math.sin(b.ang) * b.r * 0.5)
          dummy.rotation.set(0, -b.ang - Math.PI / 2 + Math.PI, 0.35)
        } else {
          b.x += b.dir * speed * dt
          dummy.position.set(b.x, b.y + Math.sin(t * 1.3 + b.ph) * 0.35, b.z)
          dummy.rotation.set(0, b.dir > 0 ? 0 : Math.PI, Math.sin(t * 0.8 + b.ph) * 0.15)
          if (Math.abs(b.x) > b.reach + 12) continue
        }
        dummy.scale.setScalar(b.s)
        dummy.updateMatrix()
        mesh.setMatrixAt(alive++, dummy.matrix)
      }
      mesh.count = alive
      mesh.instanceMatrix.needsUpdate = true
      if (!circle && !alive) {
        birds.length = 0
        wait = lerp(every[0], every[1], R())
      }
    },
    scatter() {
      if (!circle && !birds.length) launch()
    },
  }
}

// ---------------------------------------------------------------------------
export function boats(geo, list, { lights = false } = {}) {
  const group = new T.Group()
  const mat = propMaterial({ side: T.DoubleSide, glow: lights ? 'steady' : null, glowI: 2, sway: 1.4 })
  const items = list.map(({ p, s = 1, r = 0, drift = 0.25 }) => {
    const m = new T.Mesh(geo, mat)
    m.position.set(...p)
    m.scale.setScalar(s)
    m.rotation.y = r
    group.add(m)
    return { m, base: [...p], ph: R() * 10, drift }
  })
  if (lights)
    for (const it of items) {
      const glow = new T.Sprite(
        new T.SpriteMaterial({ map: softTexture(), color: '#ffd27a', blending: T.AdditiveBlending, depthWrite: false, transparent: true }),
      )
      glow.position.set(0.25, 3.7, 0)
      glow.scale.setScalar(0.9)
      it.m.add(glow)
    }
  return {
    object: group,
    update(dt, t) {
      for (const it of items) {
        const { m, base, ph } = it
        base[0] += it.drift * dt * Math.sign(U.uWind.value.x || 1)
        if (base[0] > 90) base[0] = -90
        m.position.set(base[0], base[1] + Math.sin(t * 1.2 + ph) * 0.07, base[2])
        m.rotation.z = Math.sin(t * 0.9 + ph) * 0.05 - 0.05 * U.uWind.value.z
        m.rotation.x = Math.sin(t * 1.1 + ph * 2) * 0.03
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Crabs that scuttle sideways along a line, pausing now and then.
export function crabs(geo, { count = 2, z = -8, xs = [-14, 14], y = 0 }) {
  const group = new T.Group()
  const items = []
  for (let i = 0; i < count; i++) {
    const mat = propMaterial({ mode: 'scuttle' })
    const m = new T.Mesh(geo, mat)
    m.scale.setScalar(1.25)
    m.rotation.y = Math.PI / 2 + (R() - 0.5) * 0.4
    m.castShadow = true
    group.add(m)
    items.push({ m, x: lerp(xs[0], xs[1], R()), target: 0, wait: R() * 3, z: z + (R() - 0.5) * 0.8, u: mat.userData.u })
  }
  return {
    object: group,
    update(dt) {
      for (const c of items) {
        c.wait -= dt
        if (c.wait < 0 && c.target === 0) c.target = lerp(xs[0], xs[1], R()) - c.x
        let moving = 0
        if (c.target !== 0) {
          const step = Math.sign(c.target) * Math.min(Math.abs(c.target), dt * 1.4)
          c.x += step
          c.target -= step
          moving = 1
          if (Math.abs(c.target) < 0.01) {
            c.target = 0
            c.wait = 1 + R() * 4
          }
        }
        c.u.uMove.value += (moving - c.u.uMove.value) * Math.min(1, dt * 8)
        c.m.position.set(c.x, y, c.z)
      }
    },
  }
}

// ---------------------------------------------------------------------------
export function tumbleweeds(geo, { count = 3, lanes = [-9, -13, 7.5] }) {
  const group = new T.Group()
  const mat = propMaterial({ mode: 'none', side: T.DoubleSide })
  const items = []
  for (let i = 0; i < count; i++) {
    const m = new T.Mesh(geo, mat)
    m.castShadow = true
    group.add(m)
    items.push({ m, x: -40 - R() * 30, z: lanes[i % lanes.length], v: 0, s: 0.9 + R() * 0.7, d: 0 })
  }
  return {
    object: group,
    update(dt, t) {
      const dir = Math.sign(U.uWind.value.x || 1)
      for (const it of items) {
        const g = gustAt(it.x, it.z, t)
        it.v += (g * 5.5 - it.v) * Math.min(1, dt * 1.5)
        it.x += dir * it.v * dt
        it.d += it.v * dt
        if (Math.abs(it.x) > 40) {
          it.x = -dir * (40 + R() * 25)
          it.z = items.length > 1 ? it.z : it.z
        }
        const r = 0.4 * it.s
        it.m.scale.setScalar(it.s)
        it.m.position.set(it.x, r + Math.abs(Math.sin(it.d * 0.9)) * 0.5 * it.s, it.z)
        it.m.rotation.set(0, 0, -dir * it.d / r)
      }
    },
  }
}

// ---------------------------------------------------------------------------
export function spinner(geo, pos, { scale = 1, rotY = 0, k = 2.2 } = {}) {
  const pivot = new T.Group()
  pivot.position.set(...pos)
  pivot.rotation.y = rotY
  const m = new T.Mesh(geo, propMaterial({ mode: 'none', side: T.DoubleSide }))
  m.scale.setScalar(scale)
  pivot.add(m)
  let ang = 0
  return {
    object: pivot,
    update(dt, t) {
      ang += dt * k * (0.3 + gustAt(pos[0], pos[2], t))
      m.rotation.z = -ang
    },
  }
}

// ---------------------------------------------------------------------------
export function butterflies(geo, { count = 6, area = [-14, 14, 0.4, 2.6, -7, 6], colors = ['#ff9a1f', '#ffd23a', '#7fd0ff', '#ffffff', '#ff7fb5'] }) {
  const mesh = new T.InstancedMesh(geo, propMaterial({ mode: 'flap', flapX: true, flapSpeed: 26, side: T.DoubleSide }), count)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  const col = new T.Color()
  const items = []
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, col.set(colors[i % colors.length]))
    items.push({ x: lerp(area[0], area[1], R()), y: lerp(area[2], area[3], R()), z: lerp(area[4], area[5], R()), ph: R() * 50, h: R() * 6 })
  }
  return {
    object: mesh,
    update(dt, t) {
      const ball = U.uBall.value
      items.forEach((b, i) => {
        b.h += dt * (Math.sin(t * 0.7 + b.ph) * 1.6)
        let vx = Math.cos(b.h) * 1.2 + U.uWind.value.x * gustAt(b.x, b.z, t) * 0.6
        let vz = Math.sin(b.h) * 0.8
        let vy = Math.sin(t * 2.3 + b.ph) * 0.6
        const dx = b.x - ball.x,
          dy = b.y - ball.y
        if (dx * dx + dy * dy < 5 && ball.w > 0.1) {
          vx += Math.sign(dx) * 6
          vy += 3
        }
        b.x += vx * dt
        b.y = Math.min(area[3] + 1.5, Math.max(area[2], b.y + vy * dt))
        b.z += vz * dt
        if (b.x < area[0] || b.x > area[1]) b.h = Math.PI - b.h
        if (b.z < area[4] || b.z > area[5]) b.h = -b.h
        b.x = Math.min(area[1], Math.max(area[0], b.x))
        b.z = Math.min(area[5], Math.max(area[4], b.z))
        dummy.position.set(b.x, b.y, b.z)
        dummy.rotation.set(0.5, -b.h + Math.PI / 2, 0)
        dummy.scale.setScalar(1.6)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

// ---------------------------------------------------------------------------
// Soft smoke rising from a point and leaning with the wind.
export function smoke(at, { count = 40, color = ['#d8d8d8', '#bfbfbf'], size = [1.2, 2.4], rise = 1.1, spread = 0.3, life = [4, 7], grow = 2.5, opacity = 0.5, wind = 0.6, additive = false } = {}) {
  const p = new Particles({
    kind: 'glow',
    count,
    box: [at[0] - 60, at[0] + 60, at[1] - 1, at[1] + 60, at[2] - 30, at[2] + 30],
    colors: color,
    size,
    rise,
    wind,
    swirl: 0.25,
    drag: 0.8,
    life,
    grow,
    opacity,
    wake: 0,
    additive,
    emit: (pos, k) => {
      pos[k] = at[0] + (R() - 0.5) * spread
      pos[k + 1] = at[1] + R() * 0.2
      pos[k + 2] = at[2] + (R() - 0.5) * spread
    },
    emitInitial: true,
  })
  return p
}

// ---------------------------------------------------------------------------
// Stadium crowd: instanced fans that bounce, wave and erupt on goals.
export function crowd(geo, seats, { colors }) {
  const mat = propMaterial({ mode: 'fan' })
  const mesh = new T.InstancedMesh(geo, mat, seats.length)
  const col = new T.Color()
  seats.forEach((s, i) => {
    dummy.position.set(...s.p)
    dummy.rotation.set(0, s.r || 0, 0)
    dummy.scale.setScalar(s.s || 1)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, col.set(colors[Math.floor(R() * colors.length)]))
  })
  mesh.instanceMatrix.needsUpdate = true
  const u = mat.userData.u
  let cheer = 0.15
  const flashes = new Sparks(120)
  let flashWait = 0
  return {
    object: mesh,
    extra: [flashes.object],
    flashes,
    update(dt) {
      cheer = Math.max(0.12, cheer - dt * 0.28)
      u.uCheer.value += (cheer - u.uCheer.value) * Math.min(1, dt * 6)
      flashWait -= dt * (0.6 + cheer * 6)
      if (flashWait < 0) {
        flashWait = 0.15 + R() * 0.4
        const s = seats[Math.floor(R() * seats.length)]
        flashes.burst(s.p[0], s.p[1] + 0.8, s.p[2] + 0.2, 1, ['#ffffff'], 0, [1.2, 1.8], [0.06, 0.12], 0)
      }
      flashes.update(dt)
    },
    cheer(v) {
      cheer = Math.max(cheer, v)
    },
  }
}

// ---------------------------------------------------------------------------
// Additive volumetric cone for floodlights, searchlights and the lighthouse.
export function beam({ length = 20, r0 = 0.3, r1 = 4, color = '#fff6d8', intensity = 0.35 }) {
  const g = new T.CylinderGeometry(r0, r1, length, 32, 1, true)
  g.translate(0, -length / 2, 0)
  const mat = new T.ShaderMaterial({
    uniforms: { uColor: { value: new T.Color(color) }, uI: { value: intensity }, uLen: { value: length } },
    vertexShader: /* glsl */ `
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        vY = -position.y;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uI, uLen;
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float a = f * pow(1.0 - clamp(vY / uLen, 0.0, 1.0), 1.4) * uI;
        gl_FragColor = vec4(uColor * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    fog: false,
  })
  const m = new T.Mesh(g, mat)
  m.renderOrder = 4
  m.frustumCulled = false
  return m
}

// ---------------------------------------------------------------------------
// Headlights and tail lights travelling along a straight road.
export function traffic({ y, z, x0 = -60, x1 = 60, count = 16 }) {
  const sparks = new Sparks(count * 2)
  const cars = Array.from({ length: count }, (_, i) => ({ x: lerp(x0, x1, R()), lane: i % 2, v: 5 + R() * 4 }))
  return {
    object: sparks.object,
    update(dt) {
      sparks.items = []
      for (const c of cars) {
        c.x += (c.lane ? 1 : -1) * c.v * dt
        if (c.x > x1) c.x = x0
        if (c.x < x0) c.x = x1
        sparks.items.push({
          x: c.x,
          y,
          z: z + (c.lane ? 0.35 : -0.35),
          vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0,
          size: 1.3,
          life: 9,
          age: 1,
          col: new T.Color(c.lane ? '#fff3c4' : '#ff3b30'),
        })
      }
      sparks.update(0)
    },
    sparks,
  }
}

// ---------------------------------------------------------------------------
// Fireworks for the arena: shells rise, then burst into glittering spheres.
export function fireworks() {
  const sparks = new Sparks(1400)
  const shells = []
  const palette = [['#ff4f6d', '#ffd1dc'], ['#4fd1ff', '#ffffff'], ['#ffd23a', '#fff1b0'], ['#9b6bff', '#e3d4ff'], ['#5dff8f', '#e4ffe9']]
  let auto = 0
  return {
    object: sparks.object,
    sparks,
    launch(n = 5) {
      for (let i = 0; i < n; i++)
        shells.push({ x: lerp(-30, 30, R()), z: lerp(-40, -70, R()), delay: i * 0.22 + R() * 0.2, h: lerp(18, 30, R()) })
    },
    update(dt, t, show) {
      for (const s of shells) {
        s.delay -= dt
        if (s.delay < 0 && !s.done) {
          s.done = true
          sparks.launch(s.x, 0, s.z, 0, s.h * 1.05, 0, '#ffe3a0', 1.2, 0.95, 9.8)
          s.burstAt = 0.95
        }
        if (s.done && !s.burst) {
          s.burstAt -= dt
          if (s.burstAt < 0) {
            s.burst = true
            const y = s.h * 0.95 * 1.05 - 4.4
            sparks.burst(s.x, Math.max(14, y), s.z, 110, palette[Math.floor(R() * palette.length)], 13, [1.4, 2.4], [1.2, 2.2], 3.5, 1.3)
          }
        }
      }
      for (let i = shells.length - 1; i >= 0; i--) if (shells[i].burst) shells.splice(i, 1)
      if (show) {
        auto -= dt
        if (auto < 0) {
          auto = 5 + R() * 6
          this.launch(1)
        }
      }
      sparks.update(dt)
    },
  }
}

// ---------------------------------------------------------------------------
// Volcano: billowing plume, embers, lava bombs and eruptions on demand.
export function volcanoFx(top, glowMats) {
  const group = new T.Group()
  const plume = smoke(top, { count: 70, color: ['#4a3a44', '#6a545c', '#3a2c34'], size: [10, 18], rise: 3.2, spread: 3, life: [9, 14], grow: 2.2, opacity: 0.55, wind: 1.3 })
  const glow = smoke([top[0], top[1] + 1, top[2]], { count: 24, color: ['#ff7a2a', '#ff4a1a'], size: [8, 14], rise: 1.8, spread: 3, life: [2, 4], grow: 1.2, opacity: 0.35, wind: 0.6, additive: true })
  const bombs = new Sparks(400)
  group.add(plume.object, glow.object, bombs.object)
  let rumble = 0,
    timer = 6
  return {
    object: group,
    parts: [plume, glow],
    bombs,
    erupt(power = 1) {
      rumble = Math.max(rumble, power)
      for (let i = 0; i < 26 * power; i++) {
        const a = R() * 6.28
        const sp = lerp(6, 16, R()) * power
        bombs.launch(top[0], top[1] + 1, top[2], Math.cos(a) * sp * 0.6, lerp(14, 24, R()) * Math.sqrt(power), Math.sin(a) * sp * 0.3, R() < 0.5 ? '#ff7a1a' : '#ffd04a', lerp(3, 5.5, R()), lerp(1.6, 2.6, R()), 13)
      }
    },
    update(dt, t) {
      timer -= dt
      if (timer < 0) {
        timer = 7 + R() * 8
        this.erupt(0.45)
      }
      rumble = Math.max(0, rumble - dt * 0.5)
      for (const m of glowMats) m.userData.u.uGlowI.value = 1.6 + rumble * 2.5 + Math.sin(t * 2.1) * 0.15
      plume.update(dt, t)
      glow.update(dt, t)
      bombs.update(dt)
    },
  }
}

// ---------------------------------------------------------------------------
// Tiki torches: a post with a flickering flame made of rising additive particles.
export function torches(list) {
  const group = new T.Group()
  const parts = []
  const flames = []
  for (const [x, z, h = 2.2] of list) {
    const post = new T.CylinderGeometry(0.06, 0.08, h, 8)
    post.translate(x, h / 2, z)
    parts.push(colorGeo(post, '#6b4a2e'))
    const cup = new T.CylinderGeometry(0.16, 0.1, 0.3, 10)
    cup.translate(x, h + 0.1, z)
    parts.push(colorGeo(cup, '#3a2a22'))
    const f = new Particles({
      kind: 'glow',
      count: 26,
      box: [x - 3, x + 3, h - 1, h + 4, z - 3, z + 3],
      colors: ['#ffb43a', '#ff6a1a', '#ffd86a'],
      size: [0.35, 0.6],
      rise: 2.2,
      wind: 0.25,
      swirl: 0.3,
      drag: 4,
      life: [0.35, 0.7],
      grow: -0.6,
      additive: true,
      wake: 0.2,
      emit: (pos, k) => {
        pos[k] = x + (R() - 0.5) * 0.15
        pos[k + 1] = h + 0.25
        pos[k + 2] = z + (R() - 0.5) * 0.15
      },
      emitInitial: true,
    })
    flames.push(f)
    group.add(f.object)
  }
  const mesh = new T.Mesh(mergeGeometries(parts), propMaterial({ mode: 'none' }))
  mesh.castShadow = true
  group.add(mesh)
  return {
    object: group,
    flames,
    update(dt, t) {
      for (const f of flames) f.update(dt, t)
    },
  }
}

// A lazily rolling beach ball that drifts with the breeze.
export function rollingBall(geo, { z = -6.4, xs = [-12, 12] }) {
  const m = new T.Mesh(geo, propMaterial({ mode: 'none', rough: 0.4 }))
  m.castShadow = true
  let x = lerp(xs[0], xs[1], 0.3),
    v = 0,
    ang = 0
  return {
    object: m,
    update(dt, t) {
      const g = gustAt(x, z, t)
      v += ((g - 0.55) * 1.6 * Math.sign(U.uWind.value.x || 1) - v * 0.6) * dt
      if (x < xs[0] && v < 0) v = Math.abs(v) * 0.5
      if (x > xs[1] && v > 0) v = -Math.abs(v) * 0.5
      x += v * dt
      ang += (v * dt) / 0.3
      m.position.set(x, 0.3, z)
      m.rotation.set(0, 0, -ang)
    },
  }
}

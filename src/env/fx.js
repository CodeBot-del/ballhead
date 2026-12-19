// Ambient particles that ride the wind, swirl away from the ball and react to power shots.
import * as T from 'three'
import { U, gustAt, softTexture } from './core.js'

const R = Math.random
const lerp = (a, b, t) => a + (b - a) * t

function petalGeometry(kind) {
  const g = new T.BufferGeometry()
  let pts
  if (kind === 'petal')
    pts = [0, 0, 0, -0.5, 0.45, 0.12, 0.5, 0.45, 0.12, 0, 1, 0.05, -0.18, 0.9, 0.1, 0.18, 0.9, 0.1]
  else pts = [0, 0, 0, -0.42, 0.5, 0.05, 0.42, 0.5, 0.05, 0, 1.15, 0, 0, 0.5, 0.12, 0, 0.5, 0.12]
  const idx = kind === 'petal' ? [0, 1, 2, 1, 4, 2, 4, 5, 2, 4, 3, 5] : [0, 1, 4, 0, 4, 2, 1, 3, 4, 4, 3, 2]
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setIndex(idx)
  g.translate(0, -0.5, 0)
  g.computeVertexNormals()
  return g
}

let soft
const pointsVert = /* glsl */ `
attribute float size;
attribute vec4 tint;
varying vec4 vTint;
uniform float uScale;
#include <fog_pars_vertex>
void main() {
  vTint = tint;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uScale / -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const pointsFrag = /* glsl */ `
uniform sampler2D uMap;
varying vec4 vTint;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vTint.rgb, vTint.a * t.a);
  if (gl_FragColor.a < 0.004) discard;
  #include <fog_fragment>
  #include <colorspace_fragment>
}`

// cfg: { kind: 'petal'|'leaf'|'glow'|'puff', count, box: [x0,x1,y0,y1,z0,z1], colors, size: [a,b],
//        fall, rise, wind, swirl, wake, flicker, additive, opacity, spawn: 'top'|'bottom'|'upwind'|'any',
//        gustAlpha, life }
export class Particles {
  constructor(cfg) {
    this.cfg = cfg
    const n = (this.n = cfg.count)
    this.p = new Float32Array(n * 3)
    this.v = new Float32Array(n * 3)
    this.rot = new Float32Array(n * 3)
    this.spin = new Float32Array(n * 3)
    this.size = new Float32Array(n)
    this.phase = new Float32Array(n)
    this.age = new Float32Array(n)
    this.life = new Float32Array(n)
    this.colors = cfg.colors.map((c) => new T.Color(c))
    this.mesh = cfg.kind === 'petal' || cfg.kind === 'leaf'
    if (this.mesh) {
      const mat = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.7, vertexColors: false })
      if (cfg.emissive) mat.emissive.set(cfg.emissive)
      this.object = new T.InstancedMesh(petalGeometry(cfg.kind), mat, n)
      this.object.instanceMatrix.setUsage(T.DynamicDrawUsage)
      for (let i = 0; i < n; i++) this.object.setColorAt(i, this.colors[i % this.colors.length])
    } else {
      soft ||= softTexture(64, [0, 0.3, 1], [1, 0.5, 0])
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(this.p, 3).setUsage(T.DynamicDrawUsage))
      this.sizeAttr = new T.BufferAttribute(new Float32Array(n), 1).setUsage(T.DynamicDrawUsage)
      this.tint = new T.BufferAttribute(new Float32Array(n * 4), 4).setUsage(T.DynamicDrawUsage)
      g.setAttribute('size', this.sizeAttr)
      g.setAttribute('tint', this.tint)
      this.object = new T.Points(
        g,
        new T.ShaderMaterial({
          uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uScale: { value: 400 }, uMap: { value: soft } }]),
          vertexShader: pointsVert,
          fragmentShader: pointsFrag,
          transparent: true,
          depthWrite: false,
          blending: cfg.additive ? T.AdditiveBlending : T.NormalBlending,
          fog: cfg.fog ?? true,
        }),
      )
      this.object.material.uniforms.uMap.value = soft
    }
    this.object.frustumCulled = false
    this.object.renderOrder = cfg.renderOrder ?? 2
    for (let i = 0; i < n; i++) this.spawn(i, true)
    this.dummy = new T.Object3D()
  }
  spawn(i, initial) {
    const c = this.cfg,
      [x0, x1, y0, y1, z0, z1] = c.box
    const p = this.p,
      k = i * 3
    p[k] = lerp(x0, x1, R())
    p[k + 1] = lerp(y0, y1, R())
    p[k + 2] = lerp(z0, z1, R())
    if (!initial) {
      const wx = U.uWind.value.x
      if (c.spawn === 'top') p[k + 1] = y1
      else if (c.spawn === 'bottom') p[k + 1] = y0
      else if (c.spawn === 'upwind') p[k] = wx >= 0 ? x0 : x1
      if (c.emit) c.emit(p, k)
    } else if (c.emit && c.emitInitial) c.emit(p, k)
    this.v[k] = this.v[k + 1] = this.v[k + 2] = 0
    for (let j = 0; j < 3; j++) {
      this.rot[k + j] = R() * 6.28
      this.spin[k + j] = (R() - 0.5) * (c.spin ?? 4)
    }
    this.size[i] = lerp(c.size[0], c.size[1], R())
    this.phase[i] = R() * 100
    this.age[i] = initial && c.life ? R() * c.life[1] : 0
    this.life[i] = c.life ? lerp(c.life[0], c.life[1], R()) : 1e9
  }
  update(dt, t) {
    const c = this.cfg,
      [x0, x1, y0, y1, z0, z1] = c.box
    const p = this.p,
      v = this.v
    const w = U.uWind.value,
      ball = U.uBall.value,
      blast = U.uBlast.value
    const bAge = t - blast.z
    const windK = c.wind ?? 1
    for (let i = 0; i < this.n; i++) {
      const k = i * 3
      this.age[i] += dt
      const x = p[k],
        y = p[k + 1],
        z = p[k + 2]
      const g = gustAt(x, z, t)
      const ph = this.phase[i]
      const sw = c.swirl ?? 0.6
      let tx = w.x * g * 2.2 * windK + Math.sin(t * 0.9 + ph) * sw
      let ty = -(c.fall ?? 0) + (c.rise ?? 0) + Math.sin(t * 1.7 + ph * 1.3) * sw * 0.6
      let tz = w.y * g * 2.2 * windK + Math.cos(t * 0.7 + ph) * sw * 0.5
      const drag = Math.min(1, dt * (c.drag ?? 2.2))
      v[k] += (tx - v[k]) * drag
      v[k + 1] += (ty - v[k + 1]) * drag
      v[k + 2] += (tz - v[k + 2]) * drag
      // ball wake: push away and spin around the ball's path
      const dx = x - ball.x,
        dy = y - ball.y,
        dz = (z - ball.z) * 0.7
      const d2 = dx * dx + dy * dy + dz * dz
      if (ball.w > 0.05 && d2 < 6) {
        const f = (ball.w * (c.wake ?? 1) * 26 * Math.exp(-d2 * 0.7) * dt) / Math.sqrt(d2 + 0.01)
        v[k] += dx * f - dy * f * 0.6
        v[k + 1] += dy * f + dx * f * 0.6
        v[k + 2] += dz * f
      }
      if (bAge > 0 && bAge < 1.2 && blast.w > 0) {
        const bx = x - blast.x,
          by = y - blast.y,
          bd = Math.hypot(bx, by, z * 0.6) + 0.01
        const ring = Math.exp(-((bd - bAge * 15) ** 2) * 0.25) * blast.w * 30 * dt
        v[k] += (bx / bd) * ring
        v[k + 1] += (by / bd) * ring + ring * 0.3
      }
      p[k] += v[k] * dt
      p[k + 1] += v[k + 1] * dt
      p[k + 2] += v[k + 2] * dt
      if (c.ground != null && p[k + 1] < c.ground) {
        p[k + 1] = c.ground
        v[k + 1] = 0
        v[k] *= 0.9
      }
      const out =
        p[k] < x0 - 1 || p[k] > x1 + 1 || p[k + 1] < y0 - 0.5 || p[k + 1] > y1 + 1 || p[k + 2] < z0 - 1 || p[k + 2] > z1 + 1
      if (out || this.age[i] > this.life[i]) this.spawn(i, false)
    }
    if (this.mesh) {
      const d = this.dummy
      for (let i = 0; i < this.n; i++) {
        const k = i * 3
        for (let j = 0; j < 3; j++) this.rot[k + j] += this.spin[k + j] * dt
        d.position.set(p[k], p[k + 1], p[k + 2])
        d.rotation.set(this.rot[k], this.rot[k + 1], this.rot[k + 2])
        const fade = c.life ? Math.min(1, this.age[i] * 3, (this.life[i] - this.age[i]) * 2) : 1
        d.scale.setScalar(this.size[i] * fade)
        d.updateMatrix()
        this.object.setMatrixAt(i, d.matrix)
      }
      this.object.instanceMatrix.needsUpdate = true
    } else {
      const sz = this.sizeAttr.array,
        tint = this.tint.array
      const gustA = c.gustAlpha ? Math.min(1, gustAt(0, 0, t) * 1.2) : 1
      for (let i = 0; i < this.n; i++) {
        const col = this.colors[i % this.colors.length]
        let a = c.opacity ?? 1
        if (c.life) {
          const f = this.age[i] / this.life[i]
          a *= Math.min(1, f * 5) * (1 - f)
          sz[i] = this.size[i] * (c.grow ? 1 + f * c.grow : 1)
        } else sz[i] = this.size[i]
        if (c.flicker) a *= 0.55 + 0.45 * Math.sin(t * c.flicker + this.phase[i] * 7)
        if (c.gustAlpha) a *= 0.25 + 0.75 * gustA
        tint[i * 4] = col.r
        tint[i * 4 + 1] = col.g
        tint[i * 4 + 2] = col.b
        tint[i * 4 + 3] = Math.max(0, a)
      }
      this.object.geometry.attributes.position.needsUpdate = true
      this.sizeAttr.needsUpdate = true
      this.tint.needsUpdate = true
    }
  }
  setScale(s) {
    if (!this.mesh) this.object.material.uniforms.uScale.value = s
  }
}

// One-shot bursts of glowing sparks (fireworks, lava bombs, confetti glints).
export class Sparks {
  constructor(max = 600, additive = true) {
    this.max = max
    this.items = []
    soft ||= softTexture(64, [0, 0.3, 1], [1, 0.5, 0])
    const g = new T.BufferGeometry()
    this.pos = new T.BufferAttribute(new Float32Array(max * 3), 3).setUsage(T.DynamicDrawUsage)
    this.size = new T.BufferAttribute(new Float32Array(max), 1).setUsage(T.DynamicDrawUsage)
    this.tint = new T.BufferAttribute(new Float32Array(max * 4), 4).setUsage(T.DynamicDrawUsage)
    g.setAttribute('position', this.pos)
    g.setAttribute('size', this.size)
    g.setAttribute('tint', this.tint)
    this.object = new T.Points(
      g,
      new T.ShaderMaterial({
        uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uScale: { value: 400 }, uMap: { value: soft } }]),
        vertexShader: pointsVert,
        fragmentShader: pointsFrag,
        transparent: true,
        depthWrite: false,
        blending: additive ? T.AdditiveBlending : T.NormalBlending,
        fog: false,
      }),
    )
    this.object.material.uniforms.uMap.value = soft
    this.object.frustumCulled = false
    this.object.renderOrder = 3
  }
  burst(x, y, z, n, colors, speed = 8, size = [0.4, 1], life = [0.8, 1.6], gravity = 6, drag = 0.6) {
    const cols = colors.map((c) => new T.Color(c))
    for (let i = 0; i < n; i++) {
      if (this.items.length >= this.max) this.items.shift()
      const a = R() * Math.PI * 2,
        b = Math.acos(R() * 2 - 1),
        s = speed * (0.4 + R() * 0.6)
      this.items.push({
        x,
        y,
        z,
        vx: Math.cos(a) * Math.sin(b) * s,
        vy: Math.cos(b) * s,
        vz: Math.sin(a) * Math.sin(b) * s * 0.6,
        size: lerp(size[0], size[1], R()),
        life: lerp(life[0], life[1], R()),
        age: 0,
        col: cols[i % cols.length],
        gravity,
        drag,
      })
    }
  }
  launch(x, y, z, vx, vy, vz, col, size, life, gravity = 9.8, trail = 0) {
    if (this.items.length >= this.max) this.items.shift()
    this.items.push({ x, y, z, vx, vy, vz, size, life, age: 0, col: new T.Color(col), gravity, drag: 0, trail })
  }
  update(dt, onDeath) {
    const keep = []
    for (const it of this.items) {
      it.age += dt
      it.vy -= it.gravity * dt
      const k = Math.exp(-it.drag * dt)
      it.vx *= k
      it.vy *= k
      it.vz *= k
      it.x += it.vx * dt
      it.y += it.vy * dt
      it.z += it.vz * dt
      if (it.age < it.life) keep.push(it)
      else onDeath?.(it)
    }
    this.items = keep
    const p = this.pos.array,
      s = this.size.array,
      c = this.tint.array
    let i = 0
    for (const it of keep) {
      p[i * 3] = it.x
      p[i * 3 + 1] = it.y
      p[i * 3 + 2] = it.z
      const f = it.age / it.life
      s[i] = it.size * (1 - f * 0.5)
      c[i * 4] = it.col.r
      c[i * 4 + 1] = it.col.g
      c[i * 4 + 2] = it.col.b
      c[i * 4 + 3] = (1 - f) * (0.7 + 0.3 * Math.sin(it.age * 30))
      i++
    }
    this.object.geometry.setDrawRange(0, i)
    this.pos.needsUpdate = this.size.needsUpdate = this.tint.needsUpdate = true
  }
  setScale(s) {
    this.object.material.uniforms.uScale.value = s
  }
}

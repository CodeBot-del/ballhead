import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildWorld, paint } from './world.js'
import { R, clamp } from './match.js'

const { sin, cos, PI } = Math
const vec = (...a) => new T.Vector3(...a)
const loader = new GLTFLoader()
const models = new Map()
function getModel(i) {
  if (!models.has(i))
    models.set(
      i,
      loader.loadAsync('/squad/' + i + '.glb').then((g) => g.scene),
    )
  return models.get(i)
}
const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 })
async function striker(i) {
  const source = await getModel(i)
  const body = new T.Group(),
    parts = {}
  source.traverse((m) => {
    if (!m.isMesh) return
    const name = m.name.replace(/[0-9_.]/g, '')
    const pivot = new T.Group()
    const sign = name.endsWith('L') ? -1 : 1
    if (name === 'Head') pivot.position.y = 1.72
    if (name.startsWith('Arm')) pivot.position.set(sign * 0.44, 1.21, 0)
    if (name.startsWith('Boot')) pivot.position.set(sign * 0.28, 0.63, 0)
    const part = new T.Mesh(m.geometry, skin)
    part.position.copy(pivot.position).negate()
    part.castShadow = true
    pivot.add(part)
    body.add(pivot)
    parts[name] = pivot
  })
  return { body, parts }
}
// A truncated icosahedron with rounded panels separated by a dark seam.
function football() {
  const mesh = new T.Group()
  const core = new T.Mesh(
    new T.SphereGeometry(0.982, 48, 32),
    new T.MeshStandardMaterial({ color: 0x161831 }),
  )
  mesh.add(core)
  const phi = (1 + Math.sqrt(5)) / 2,
    vertices = []
  for (let x of [-1, 1]) for (let y of [-phi, phi]) vertices.push(vec(x, y, 0), vec(0, x, y), vec(y, 0, x))
  const coords = [],
    colors = []
  function face(points, c) {
    const mid = points.reduce((m, p) => m.add(p), vec(0, 0, 0)).divideScalar(points.length)
    const emit = (a, b, t) => {
      for (let pt of [a, b, t]) {
        coords.push(...pt.clone().lerp(mid, 0.031).normalize().toArray())
        colors.push(...c.toArray())
      }
    }
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length]
      const point = (j, k) =>
        mid
          .clone()
          .addScaledVector(a.clone().sub(mid), j / 6)
          .addScaledVector(b.clone().sub(mid), k / 6)
      for (let j = 0; j < 6; j++)
        for (let k = 0; k < 6 - j; k++) {
          emit(point(j, k), point(j + 1, k), point(j, k + 1))
          if (j + k < 5) emit(point(j + 1, k), point(j + 1, k + 1), point(j, k + 1))
        }
    }
  }
  const adjacent = (a, b) => a !== b && a.distanceTo(b) < 2.01
  const third = (a, b) => a.clone().lerp(b, 1 / 3)
  for (const [i, a] of vertices.entries()) {
    const axis = a.clone().normalize(),
      orth = vec(0, 1, 0).cross(axis).normalize(),
      up = axis.clone().cross(orth)
    const angle = (p) => Math.atan2(p.dot(up), p.dot(orth))
    const near = vertices.filter((b) => adjacent(a, b)).sort((p, q) => angle(p) - angle(q))
    face(
      near.map((b) => third(a, b)),
      new T.Color('#131735'),
    )
    for (let j = 0; j < 5; j++) {
      const b = near[j],
        c = near[(j + 1) % 5]
      if (vertices.indexOf(b) > i && vertices.indexOf(c) > i)
        face(
          [third(a, b), third(b, a), third(b, c), third(c, b), third(c, a), third(a, c)],
          new T.Color('#fffef6'),
        )
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(coords, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const shell = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.44, side: T.DoubleSide }),
  )
  mesh.add(shell)
  core.castShadow = true
  mesh.scale.setScalar(R)
  return mesh
}
function lights(scene) {
  scene.add(new T.HemisphereLight('#fff8f6', '#ffe7d4', 1.72))
  const sun = new T.DirectionalLight('#fff6dd', 2.08)
  sun.position.set(-5, 10, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 10, bottom: -10, near: 0.1, far: 34 })
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.022
  scene.add(sun)
  const rim = new T.DirectionalLight('#fff2d2', 2.06)
  rim.position.set(4, 6, -7)
  scene.add(rim)
}
export class View {
  constructor(canvas) {
    const renderer = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    this.scene = new T.Scene()
    lights(this.scene)
    this.cam = new T.OrthographicCamera(-10.2, 10.2, 6, -6, -180, 90)
    this.ball = football()
    this.scene.add(this.ball)
    this.glowMap = paint(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#fff')
      g.addColorStop(0.39, '#ffffffaa')
      g.addColorStop(1, '#ffffff00')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    })
    this.shadows = [0, 1, 2].map(() => {
      const shadow = new T.Mesh(
        new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({
          map: this.glowMap,
          transparent: true,
          depthWrite: false,
          color: '#582a22',
        }),
      )
      shadow.rotation.x = -PI / 2
      this.scene.add(shadow)
      return shadow
    })
    this.halo = new T.Sprite(
      new T.SpriteMaterial({
        map: this.glowMap,
        color: '#ffdf48',
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    this.scene.add(this.halo)
    this.fx = []
    this.shake = 0
    this.trail = Array.from({ length: 9 }, () => {
      const glow = new T.Sprite(
        new T.SpriteMaterial({
          map: this.glowMap,
          depthWrite: false,
          transparent: true,
          blending: T.AdditiveBlending,
        }),
      )
      glow.visible = false
      this.scene.add(glow)
      return glow
    })
    this.puffs = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshBasicMaterial(), 190)
    this.puffs.frustumCulled = false
    this.scene.add(this.puffs)
    this.actors = []
    this.resize()
  }
  async load(stage) {
    const actors = await Promise.all([striker(0), striker(stage + 1)])
    this.actors.forEach((a) => this.scene.remove(a.body))
    this.actors = actors
    this.clearWorld?.()
    this.clearWorld = buildWorld(this.scene, stage)
    this.fx = []
    for (const [i, a] of actors.entries()) {
      a.body.rotation.y = 0.41
      const portrait = new T.Scene()
      lights(portrait)
      portrait.add(a.body)
      const cam = new T.OrthographicCamera(-1.31, 1.31, 1.31, -1.31, 0.1, 12)
      cam.position.set(0, 2.27, 5)
      this.renderer.setSize(192, 192, false)
      this.renderer.render(portrait, cam)
      document.querySelectorAll('.avatar')[i].src = this.renderer.domElement.toDataURL()
      this.scene.add(a.body)
    }
    this.resize()
  }
  resize() {
    const w = innerWidth,
      h = innerHeight,
      aspect = w / h
    const width = clamp(10.65 * aspect, 20.4, 23.8),
      height = Math.max(10.65, width / aspect)
    this.cam.left = -width / 2
    this.cam.right = width / 2
    this.cam.top = height / 2
    this.cam.bottom = -height / 2
    this.cam.updateProjectionMatrix()
    this.cy = Math.min(3.22, height * 0.224)
    const bg = this.scene.background
    if (bg) {
      bg.repeat.y = height / ((width * 1200) / 2048)
      bg.offset.y = 0.733 - bg.repeat.y * (0.5 + (5.04 - this.cy) / height)
    }
    const pointer = document.querySelector('#pointer')
    pointer.style.left = 50 - 405 / width + '%'
    pointer.style.top = 50 - (100 * (3.88 - this.cy)) / height + '%'
    this.cam.rotation.x = -0.238
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65, Math.sqrt(3600000 / (w * h))))
    this.renderer.setSize(w, h, false)
  }
  burst(x, y, count, colors, force = 1, confetti = false) {
    for (let j = 0; j < count; j++) {
      this.fx.push({
        x,
        y,
        z: 1,
        vx: (Math.random() - 0.5) * 8 * force,
        vy: Math.random() * 5 * force,
        vz: Math.random() * 2,
        size: 0.034 + Math.random() * 0.079,
        life: 0.23 + Math.random() * (confetti ? 1.65 : 0.25),
        color: new T.Color(colors[j % colors.length]),
        confetti,
      })
    }
  }
  event(e, p, b) {
    if (e === 'goal') {
      this.shake = 0.17
      this.burst(b.x * 0.77, 2.4, 86, ['#f53223', '#ffffff', '#00e1ff', '#fc0', '#ff4783'], 2.4, true)
    }
    if (['land', 'jump'].includes(e)) this.burst(p.x, 0.07, 9, ['#fff6de', '#ffce8a'], 0.61)
    if (['kick', 'power', 'head', 'post'].includes(e)) {
      this.shake = e === 'power' ? 0.125 : 0.046
      this.burst(b.x, b.y, 17, ['#fff', '#ffed5b', '#ffa614'], 1)
    }
  }
  draw(match, t, dt) {
    const { players, ball: b, phase } = match
    const ready = phase === 'ready'
    this.shake = Math.max(0, this.shake - dt)
    this.cam.position.set(
      this.shake * sin(t * 211),
      this.cy + 30 * sin(0.238) + this.shake * cos(t * 170),
      30 * cos(0.238),
    )
    if (!this.actors.length) return
    for (const [i, { parts, body }] of this.actors.entries()) {
      const p = players[i],
        idle = sin(t * 3.8 + i * 2),
        stride = sin(p.run) * Math.min(1, Math.abs(p.vx / 4))
      const win = (phase === 'goal' || phase === 'over') && (i === 0) === b.x > 0
      const y = p.y + (win ? Math.abs(sin(t * 8)) * 0.61 : 0)
      body.position.set(p.x, y, 0)
      const squash = 1 + 0.014 * idle - 0.097 * sin(p.squish * 19.6) + Math.max(0, p.vy) * 0.004
      body.scale.set(p.s / squash, squash, 1)
      body.rotation.y = p.s * (0.63 + 0.057 * cos(t * 2.1 + i))
      body.rotation.z = -p.vx * 0.014
      parts.Head.rotation.x = clamp((2 - (ready ? 1.7 : b.y)) * 0.058, -0.16, 0.12) + 0.04 * idle + p.flash
      parts.Head.rotation.z = 0.044 * cos(t * 2.3 + i)
      const k = sin((p.kick / 0.285) * PI)
      for (const side of ['L', 'R']) {
        const s = side === 'L' ? -1 : 1,
          arm = parts['Arm' + side],
          boot = parts['Boot' + side]
        arm.rotation.z = s * (win ? 2.37 : 0.11 + 0.095 * idle + 0.48 * k + 0.16 * y)
        arm.rotation.x = s * stride * 0.79
        boot.rotation.x = -s * stride * 0.93 - (s < 0 ? k * 1.64 : k * -0.42) - y * 0.19 * s
        boot.position.z = s < 0 ? k * 0.48 : 0
        boot.position.x = s * 0.28 + (s < 0 ? k * 0.81 : 0)
        boot.position.y = 0.63 + Math.abs(stride) * 0.085
      }
      const shadow = this.shadows[i]
      shadow.position.set(p.x, 0.016, 0)
      shadow.scale.set(2.38, 1.33, 1)
      shadow.material.opacity = 0.61 / (1 + y)
    }
    const y = ready ? 1.57 + sin(t * 3.4) * 0.17 : b.y
    this.ball.position.set(b.x, y, 0.54)
    this.ball.rotation.set(0.26, ready ? t * 0.48 : 0.19 + b.rotation * 0.29, b.rotation - 0.4)
    const sh = this.shadows[2]
    sh.position.set(b.x, 0.02, 0)
    sh.scale.set(1.67, 1.05, 1)
    sh.material.opacity = 0.7 / (0.83 + y * 0.55)
    this.halo.position.set(b.x, y, -0.3)
    this.halo.scale.setScalar(b.hot ? 3 : 2)
    this.halo.material.opacity = b.hot ? 1 : ready ? 0.62 : 0.18
    const speed = Math.hypot(b.vx, b.vy)
    this.trail.forEach((sprite, i) => {
      sprite.visible = phase === 'live' && speed > 10.4
      if (!sprite.visible) return
      const fade = 1 - i / 9,
        offset = (i + 1) * 0.011
      sprite.position.set(b.x - b.vx * offset, y - b.vy * offset, -0.07)
      sprite.scale.setScalar(fade * (b.hot ? 1.65 : 1.13))
      sprite.material.color.set(b.hot ? '#ff6307' : '#ffefa8')
      sprite.material.opacity = fade * (b.hot ? 0.89 : 0.43)
    })
    if (b.hot && dt) this.burst(b.x, y, 3, ['#ff6b14', '#ffcf18'], 0.39)
    this.fx = this.fx.filter((f) => f.life > 0).slice(-190)
    const obj = new T.Object3D()
    this.puffs.count = this.fx.length
    this.fx.forEach((f, i) => {
      f.life -= dt
      f.vy -= dt * (f.confetti ? 10 : 13)
      f.x += dt * f.vx
      f.y += dt * f.vy
      f.z += dt * f.vz
      const r = f.size * Math.min(1, f.life * 6)
      obj.position.set(f.x, f.y, f.z)
      obj.rotation.set(f.life * 9, i, f.life * 6)
      obj.scale.set(r, f.confetti ? r * 2 : r, f.confetti ? r * 0.14 : r)
      obj.updateMatrix()
      this.puffs.setMatrixAt(i, obj.matrix)
      this.puffs.setColorAt(i, f.color)
    })
    this.puffs.instanceMatrix.needsUpdate = true
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true
    this.renderer.render(this.scene, this.cam)
  }
}

// Goals with rounded frames and cloth-like nets that ripple when the ball hits them.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GOAL, BAR } from '../match.js'
import { U, canvasTexture } from './core.js'

const DEPTH = 1.56,
  TOP = 1.12,
  HALF = 1.97

let netTex
function netTexture() {
  if (netTex) return netTex
  netTex = canvasTexture(
    256,
    256,
    (c, n) => {
      c.clearRect(0, 0, n, n)
      c.strokeStyle = '#ffffff'
      c.lineWidth = 5
      c.lineCap = 'round'
      for (let k = -1; k <= 1; k++) {
        c.beginPath()
        c.moveTo(k * n, 0)
        c.lineTo(k * n + n, n)
        c.moveTo(k * n + n, 0)
        c.lineTo(k * n, n)
        c.stroke()
      }
      c.fillStyle = '#ffffff'
      for (const [x, y] of [[0, 0], [n, 0], [0, n], [n, n], [n / 2, n / 2]]) {
        c.beginPath()
        c.arc(x, y, 6, 0, Math.PI * 2)
        c.fill()
      }
    },
    { repeat: true },
  )
  return netTex
}

function netMaterial(sgn) {
  const own = {
    uHit: { value: new T.Vector4(0, 1.2, 0, -100) },
    uBulge: { value: new T.Vector4(0, 0, 0, 0) },
    uSide: { value: sgn },
  }
  const m = new T.MeshStandardMaterial({
    map: netTexture(),
    alphaTest: 0.35,
    side: T.DoubleSide,
    roughness: 0.7,
    color: '#ffffff',
  })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, own)
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform vec4 uWind; uniform vec4 uHit; uniform vec4 uBulge; uniform float uSide;
        attribute float pin;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float free = 1.0 - pin;
        float sway = sin(uTime * 2.1 + position.z * 1.3 + position.y * 0.8) * 0.025 * uWind.z;
        transformed.x += uSide * (sway + 0.012 * sin(uTime * 5.3 + position.z * 4.0)) * free;
        float age = uTime - uHit.w;
        vec2 d = vec2(position.y - uHit.y, position.z - uHit.z);
        float r = length(d);
        float wave = sin(r * 5.5 - age * 13.0) * exp(-age * 2.4) * exp(-r * 0.9) * step(0.0, age) * step(r, age * 3.5 + 0.3);
        transformed.x += uSide * wave * 0.26 * free * uHit.x;
        vec2 b = vec2(position.y - uBulge.y, position.z - uBulge.z);
        transformed.x += uSide * uBulge.x * exp(-dot(b, b) * 2.2) * free;`,
      )
  }
  m.customProgramCacheKey = () => 'net'
  m.userData.u = own
  return m
}

// A grid over a quad (a, b, c, d corners), with pinned edges and UVs in metres.
function panel(a, b, c, d, nu, nv, pinEdges) {
  const pos = [],
    uv = [],
    pin = [],
    idx = []
  const P = new T.Vector3()
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const u = i / nu,
        v = j / nv
      const top = new T.Vector3().lerpVectors(a, b, u),
        bot = new T.Vector3().lerpVectors(d, c, u)
      P.lerpVectors(top, bot, v)
      pos.push(P.x, P.y, P.z)
      uv.push(P.z * 4.2 + P.x * 4.2, P.y * 4.2)
      const edge = (pinEdges.includes('u0') && i === 0) || (pinEdges.includes('u1') && i === nu) ||
        (pinEdges.includes('v0') && j === 0) || (pinEdges.includes('v1') && j === nv)
      pin.push(edge ? 1 : 0)
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const k = j * (nu + 1) + i
      idx.push(k, k + nu + 1, k + 1, k + 1, k + nu + 1, k + nu + 2)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('pin', new T.Float32BufferAttribute(pin, 1))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function makeGoals() {
  const group = new T.Group()
  const goals = []
  const paint = new T.MeshStandardMaterial({ color: '#fbfbf7', roughness: 0.32, metalness: 0.05 })
  for (const sgn of [-1, 1]) {
    const team = new T.MeshStandardMaterial({ color: sgn === 1 ? '#ff3d1f' : '#0a7ff2', roughness: 0.35 })
    const P = (x, y, z) => new T.Vector3(sgn * (GOAL + x), y, z)
    const white = [],
      stripes = []
    const rod = (a, b, r, list = white) => {
      const d = b.clone().sub(a)
      const g = new T.CylinderGeometry(r, r, d.length(), 20, 1)
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize()))
      g.translate(...a.clone().lerp(b, 0.5).toArray())
      list.push(g)
    }
    const knob = (p, r, list = white) => {
      const g = new T.SphereGeometry(r, 20, 12)
      g.translate(p.x, p.y, p.z)
      list.push(g)
    }
    for (const z of [-HALF, HALF]) {
      rod(P(0, 0, z), P(0, BAR, z), 0.085)
      knob(P(0, BAR, z), 0.085)
      rod(P(0, 0.02, z), P(DEPTH, 0.02, z), 0.045)
      rod(P(DEPTH, 0.02, z), P(TOP, BAR, z), 0.04)
      rod(P(0, BAR, z), P(TOP, BAR, z), 0.045)
      knob(P(TOP, BAR, z), 0.045)
      for (const y of [0.18, 0.62, BAR - 0.62, BAR - 1.06]) rod(P(0, y, z), P(0, y + 0.22, z), 0.088, stripes)
    }
    rod(P(0, BAR, -HALF), P(0, BAR, HALF), 0.085)
    rod(P(TOP, BAR, -HALF), P(TOP, BAR, HALF), 0.04)
    rod(P(DEPTH, 0.02, -HALF), P(DEPTH, 0.02, HALF), 0.04)
    const frame = new T.Mesh(mergeGeometries(white), paint)
    const bands = new T.Mesh(mergeGeometries(stripes), team)
    frame.castShadow = bands.castShadow = true
    frame.receiveShadow = true
    group.add(frame, bands)
    const mat = netMaterial(sgn)
    const nets = [
      panel(P(TOP, BAR, -HALF), P(TOP, BAR, HALF), P(DEPTH, 0, HALF), P(DEPTH, 0, -HALF), 22, 16, ['u0', 'u1', 'v0', 'v1']),
      panel(P(0, BAR, -HALF), P(0, BAR, HALF), P(TOP, BAR, HALF), P(TOP, BAR, -HALF), 22, 6, ['u0', 'u1', 'v0', 'v1']),
      panel(P(0, BAR, -HALF), P(TOP, BAR, -HALF), P(DEPTH, 0, -HALF), P(0, 0, -HALF), 8, 12, ['u0', 'v0', 'v1']),
      panel(P(0, BAR, HALF), P(TOP, BAR, HALF), P(DEPTH, 0, HALF), P(0, 0, HALF), 8, 12, ['u0', 'v0', 'v1']),
    ]
    const net = new T.Mesh(mergeGeometries(nets), mat)
    net.castShadow = true
    group.add(net)
    goals.push({ sgn, u: mat.userData.u })
  }
  return {
    group,
    hit(sgn, y, z, strength = 1) {
      const g = goals.find((g) => g.sgn === sgn)
      g.u.uHit.value.set(strength, y, z, U.uTime.value)
    },
    update(ball, phase) {
      for (const g of goals) {
        const inside = phase === 'goal' && Math.sign(ball.x) === g.sgn && Math.abs(ball.x) > GOAL
        const target = inside ? Math.min(0.32, (Math.abs(ball.x) - GOAL) * 0.4) : 0
        const b = g.u.uBulge.value
        b.x += (target - b.x) * 0.12
        b.y = ball.y
        b.z = 0.54
      }
    },
  }
}

// Shared environment runtime: prop loading, wind-driven materials and instancing helpers.
import * as T from 'three'
import { load } from '../models.js'

export const { sin, cos, PI, abs, min, max, hypot } = Math
export const TAU = PI * 2
export const v3 = (...a) => new T.Vector3(...a)

let seed = 1
export function reseed(s) {
  seed = s
}
export function rand() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
export const range = (a, b) => a + (b - a) * rand()
export const pick = (list) => list[Math.floor(rand() * list.length)]

// Uniforms shared by every animated material in the world.
export const U = {
  uTime: { value: 0 },
  // x, z wind direction, strength, gustiness
  uWind: { value: new T.Vector4(1, 0.15, 1, 0.6) },
  // ball position and a 0..1 wake strength from its speed
  uBall: { value: new T.Vector4(0, -20, 0.5, 0) },
  // power-shot shockwave: x, y, start time, strength
  uBlast: { value: new T.Vector4(0, 0, -100, 0) },
}

const cache = new Map()
export function loadProp(name) {
  if (!cache.has(name))
    cache.set(
      name,
      load('/env/' + name + '.glb', ['_wind', '_glow']).then((scene) => {
        let geo
        scene.traverse((m) => {
          if (m.isMesh && !geo) geo = m.geometry
        })
        const n = geo.attributes.position.count
        for (const key of ['_wind', '_glow'])
          if (!geo.attributes[key]) geo.setAttribute(key, new T.BufferAttribute(new Float32Array(n), 1))
        geo.computeBoundingSphere()
        geo.computeBoundingBox()
        return geo
      }).catch((e) => {
        cache.delete(name) // a failed download can be retried
        throw e
      }),
    )
  return cache.get(name)
}
export async function loadProps(names) {
  const out = {}
  await Promise.all(names.map(async (n) => (out[n] = await loadProp(n))))
  return out
}

const windChunk = /* glsl */ `
uniform float uTime;
uniform vec4 uWind;
uniform vec4 uBall;
uniform vec4 uBlast;
uniform float uSway;
attribute float _wind;
attribute float _glow;
varying float vGlow;
varying vec3 vWorld;
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 windOffset(vec3 p, float w) {
  vec2 dir = uWind.xy;
  float phase = dot(p.xz, dir) * 0.23 - uTime * 1.55;
  float gust = 0.5 + 0.5 * sin(phase) * (0.65 + 0.35 * sin(phase * 0.43 + 1.7));
  float s = uWind.z * (1.0 - uWind.w + uWind.w * gust);
  float sway = sin(uTime * 1.6 + p.x * 0.37 + p.z * 0.29) * 0.35 + sin(uTime * 2.7 + p.x * 0.9) * 0.15;
  float flutter = sin(uTime * 9.5 + dot(p, vec3(3.1, 2.3, 2.7))) * 0.5 + sin(uTime * 14.0 + p.y * 5.1) * 0.3;
  vec3 off = vec3(dir.x, 0.0, dir.y) * w * (s * 0.3 + sway * 0.12 * uWind.z);
  off += vec3(dir.x * 0.4, 0.7, dir.y * 0.4) * flutter * 0.035 * w * w * (0.4 + s);
  vec3 d = p - uBall.xyz;
  d.z *= 0.55;
  float r = length(d);
  off += d / (r + 0.001) * uBall.w * exp(-r * r * 0.45) * w * 0.55;
  float age = uTime - uBlast.z;
  vec2 bd = p.xy - uBlast.xy;
  float br = length(vec2(bd.x, p.z * 0.6)) + 0.001;
  float rd = br - age * 15.0;
  float ring = exp(-rd * rd * 0.25) * exp(-age * 2.2) * uBlast.w * step(0.0, age);
  off += vec3(bd.x / br, 0.25, p.z * 0.6 / br) * ring * w * 0.7;
  off.y -= length(off.xz) * 0.3 * min(w, 1.0);
  return off;
}
`

// Material for every prop. Modes:
//  wind    bend vertices by _wind (foliage, cloth)
//  flap    _wind marks wings (birds, butterflies); flapX for wings along x
//  scuttle _wind marks crab legs; uMove drives them
//  fan     crowd figures; _glow marks the jersey, _wind the arms; uCheer drives them
// glow: null | steady | twinkle | lava | pulse | flicker
export function propMaterial({
  mode = 'wind',
  glow = null,
  glowI = 1,
  rough = 0.82,
  metal = 0,
  side = T.FrontSide,
  sway = 1,
  color = '#ffffff',
  flapX = false,
  flapSpeed = 9,
  emissive = null,
} = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, side, color })
  if (emissive) m.emissive.set(emissive)
  const own = {
    uSway: { value: sway },
    uGlowI: { value: glowI },
    uMove: { value: 0 },
    uCheer: { value: 0 },
    uFlap: { value: flapSpeed },
  }
  m.userData.u = own
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, own)
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\n' + windChunk + 'uniform float uMove;\nuniform float uCheer;\nuniform float uFlap;\n',
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        vGlow = _glow;
        #ifdef MODE_FAN
          float fh = hash13(instanceMatrix[3].xyz * 7.0);
          vec3 skin = mix(vec3(0.95, 0.68, 0.5), vec3(0.32, 0.2, 0.14), fh);
          #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
            vColor.rgb = mix(color.rgb * skin * 1.25, color.rgb * instanceColor.rgb, step(0.5, _glow));
          #endif
          vGlow = 0.0;
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float iph = 0.0;
        #ifdef USE_INSTANCING
          iph = hash13(instanceMatrix[3].xyz * 3.7);
        #else
          iph = hash13(modelMatrix[3].xyz * 3.7);
        #endif
        #ifdef MODE_FLAP
          float fa = (sin(uTime * uFlap + iph * 6.283) * 0.75 + 0.15) * abs(_wind);
          #ifdef FLAP_X
            float span = transformed.x;
            transformed.x = span * cos(fa);
          #else
            float span = transformed.z;
            transformed.z = span * cos(fa);
          #endif
          transformed.y += abs(span) * sin(fa);
        #endif
        #ifdef MODE_SCUTTLE
          transformed.y += max(0.0, sin(uTime * 22.0 + _wind * 2.5)) * 0.025 * abs(_wind) * uMove;
        #endif
        #ifdef MODE_FAN
          float cheer = uCheer * (0.6 + 0.4 * iph);
          float jump = max(0.0, sin(uTime * 9.0 + iph * 40.0)) * cheer * 0.22
                     + sin(uTime * 2.3 + iph * 30.0) * 0.012;
          if (abs(_wind) > 0.01) {
            float sgn = sign(_wind);
            vec2 pivot = vec2(sgn * 0.17, 0.5);
            float ang = sgn * (cheer * (2.5 + 0.35 * sin(uTime * 11.0 + iph * 20.0)) + 0.1 * sin(uTime * 1.7 + iph * 9.0));
            vec2 q = transformed.xy - pivot;
            transformed.xy = pivot + vec2(q.x * cos(ang) - q.y * sin(ang), q.x * sin(ang) + q.y * cos(ang));
          }
          transformed.y += jump;
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 wpos = modelMatrix * mvPosition;
        #ifdef MODE_WIND
          wpos.xyz += windOffset(wpos.xyz, _wind * uSway);
        #endif
        vWorld = wpos.xyz;
        mvPosition = viewMatrix * wpos;
        gl_Position = projectionMatrix * mvPosition;`,
      )
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uGlowI;
        varying float vGlow;
        varying vec3 vWorld;
        float hash13(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.zyx + 31.32);
          return fract((p.x + p.y) * p.z);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef GLOW_MODE
          float gk = 1.0;
          #if GLOW_MODE == 2
            float h = hash13(floor(vWorld * 2.6 + 0.5));
            gk = step(0.18, fract(h * 7.0 + floor(uTime * 0.07 + h * 5.0) * 0.37)) * (0.85 + 0.15 * sin(uTime * 3.0 + h * 40.0));
          #elif GLOW_MODE == 3
            float flow = sin(vWorld.y * 2.2 + uTime * 1.6 + sin(vWorld.x * 0.9 - uTime * 0.7) * 2.0);
            gk = 0.55 + 0.45 * flow + 0.25 * sin(uTime * 7.0 + vWorld.x * 3.0) * 0.4;
            gk *= 1.0 + 0.5 * smoothstep(0.6, 1.0, vGlow);
          #elif GLOW_MODE == 4
            gk = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 3.2 + hash13(floor(vWorld)) * 6.28));
          #elif GLOW_MODE == 5
            gk = 0.8 + 0.2 * sin(uTime * 17.0 + hash13(floor(vWorld * 3.0)) * 30.0) * sin(uTime * 7.0);
          #endif
          totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowI * gk;
        #endif`,
      )
  }
  m.defines = {}
  m.defines['MODE_' + mode.toUpperCase()] = ''
  if (flapX) m.defines.FLAP_X = ''
  if (glow) m.defines.GLOW_MODE = { steady: 1, twinkle: 2, lava: 3, pulse: 4, flicker: 5 }[glow]
  m.customProgramCacheKey = () => mode + (glow || '') + (flapX ? 'x' : '')
  return m
}

// Build an InstancedMesh from a list of placements {p:[x,y,z], s, r, rx, rz, c}.
const dummy = new T.Object3D()
export function instances(geo, mat, list, { shadow = false, receive = true } = {}) {
  const mesh = new T.InstancedMesh(geo, mat, Math.max(1, list.length))
  mesh.count = list.length
  const col = new T.Color()
  list.forEach((it, i) => {
    dummy.position.set(...it.p)
    const s = it.s ?? 1
    if (Array.isArray(s)) dummy.scale.set(...s)
    else dummy.scale.setScalar(s)
    dummy.rotation.set(it.rx || 0, it.r || 0, it.rz || 0)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, col.set(it.c || '#ffffff'))
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.castShadow = shadow
  mesh.receiveShadow = receive
  mesh.computeBoundingSphere()
  return mesh
}

// Soft round sprite texture used by particles, glows and smoke.
export function softTexture(size = 128, falloff = [0, 0.35, 1], alpha = [1, 0.55, 0]) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  falloff.forEach((f, i) => grad.addColorStop(f, `rgba(255,255,255,${alpha[i]})`))
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

export function canvasTexture(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new T.CanvasTexture(c)
  if (srgb) t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping
  return t
}

// Gust value matching the shader, so CPU-driven life (particles, tumbleweeds) agrees with foliage.
export function gustAt(x, z, t) {
  const w = U.uWind.value
  const phase = (x * w.x + z * w.y) * 0.23 - t * 1.55
  const gust = 0.5 + 0.5 * sin(phase) * (0.65 + 0.35 * sin(phase * 0.43 + 1.7))
  return w.z * (1 - w.w + w.w * gust)
}

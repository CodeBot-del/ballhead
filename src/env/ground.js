// Ground: a variable-density terrain mesh with world-space detail textures and painted field markings.
import * as T from 'three'
import { GOAL } from '../match.js'
import { canvasTexture, U } from './core.js'

const TAU = Math.PI * 2
let s = 7
const r = () => ((s = (s * 16807) % 2147483647), s / 2147483647)

// Draw fn(x, y) at every wrapped copy so the tile repeats seamlessly.
function wrap(size, x, y, pad, fn) {
  for (const dx of [-size, 0, size])
    for (const dy of [-size, 0, size])
      if (x + dx > -pad && x + dx < size + pad && y + dy > -pad && y + dy < size + pad) fn(x + dx, y + dy)
}
function speckle(c, n, size, colors, rmin, rmax, alpha = 1) {
  for (let i = 0; i < n; i++) {
    const x = r() * size,
      y = r() * size,
      rad = rmin + r() * (rmax - rmin)
    c.globalAlpha = alpha * (0.4 + r() * 0.6)
    c.fillStyle = colors[Math.floor(r() * colors.length)]
    wrap(size, x, y, rad, (px, py) => {
      c.beginPath()
      c.ellipse(px, py, rad, rad * (0.6 + r() * 0.4), r() * TAU, 0, TAU)
      c.fill()
    })
  }
  c.globalAlpha = 1
}

const DETAIL = {
  sand(c, n) {
    c.fillStyle = '#e9c792'
    c.fillRect(0, 0, n, n)
    speckle(c, 90, n, ['#f6dcaa', '#d8b077', '#f3d7a0'], 20, 60, 0.35)
    for (let k = 0; k < 26; k++) {
      c.strokeStyle = r() < 0.5 ? '#c9a06a' : '#fff0cc'
      c.globalAlpha = 0.22
      c.lineWidth = 2 + r() * 3
      const y0 = r() * n,
        ph = r() * TAU
      for (const dy of [-n, 0, n]) {
        c.beginPath()
        for (let x = 0; x <= n; x += 8) c.lineTo(x, y0 + dy + Math.sin((x / n) * TAU * 2 + ph) * 9)
        c.stroke()
      }
    }
    c.globalAlpha = 1
    speckle(c, 2600, n, ['#c09060', '#fff3d6', '#b78658', '#ffe8c0', '#a77b52'], 0.6, 1.8)
    speckle(c, 26, n, ['#fff4ea', '#ffd9c2', '#f1e1cf'], 2.5, 5)
  },
  volcanic(c, n) {
    c.fillStyle = '#6a463c'
    c.fillRect(0, 0, n, n)
    speckle(c, 80, n, ['#7d5446', '#56382f', '#80503d'], 20, 60, 0.4)
    speckle(c, 3200, n, ['#2c1d1d', '#9a6a52', '#3a2626', '#b0705a', '#c2492a'], 0.6, 2)
    speckle(c, 50, n, ['#2a1c1c', '#4a3030'], 3, 7)
  },
  dirt(c, n) {
    c.fillStyle = '#cf7a48'
    c.fillRect(0, 0, n, n)
    speckle(c, 110, n, ['#e0905a', '#b9643a', '#d88552'], 18, 50, 0.4)
    c.strokeStyle = '#8f4527'
    c.lineWidth = 1.6
    for (let k = 0; k < 40; k++) {
      let x = r() * n,
        y = r() * n
      c.globalAlpha = 0.35
      c.beginPath()
      c.moveTo(x, y)
      for (let j = 0; j < 6; j++) {
        x += (r() - 0.5) * 40
        y += (r() - 0.5) * 40
        c.lineTo(x, y)
      }
      c.stroke()
    }
    c.globalAlpha = 1
    speckle(c, 2400, n, ['#a85532', '#f3b07a', '#93492b', '#e8a06a'], 0.6, 1.8)
    speckle(c, 60, n, ['#a39282', '#c9b8a5', '#8a6a5a'], 2.5, 6)
  },
  grass(c, n, petals) {
    c.fillStyle = '#5c9a3a'
    c.fillRect(0, 0, n, n)
    speckle(c, 70, n, ['#6aab44', '#4f8a33', '#78b54a'], 25, 70, 0.35)
    for (let i = 0; i < 9000; i++) {
      const x = r() * n,
        y = r() * n,
        l = 5 + r() * 9,
        a = -Math.PI / 2 + (r() - 0.5) * 0.9
      c.strokeStyle = ['#3d7a2b', '#7cc04f', '#5ea33c', '#9ed25e', '#4c8c34'][Math.floor(r() * 5)]
      c.globalAlpha = 0.55
      c.lineWidth = 1.3
      wrap(n, x, y, l, (px, py) => {
        c.beginPath()
        c.moveTo(px, py)
        c.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l)
        c.stroke()
      })
    }
    c.globalAlpha = 1
    if (petals) speckle(c, 70, n, ['#ffc2d6', '#ff9fbf', '#ffe1ec'], 2, 4.5)
  },
  court(c, n) {
    c.fillStyle = '#3f6aa8'
    c.fillRect(0, 0, n, n)
    speckle(c, 60, n, ['#4775b5', '#39609a'], 30, 80, 0.3)
    speckle(c, 5000, n, ['#5a86c4', '#2f5590', '#6d96cc'], 0.5, 1.2)
  },
  snow(c, n) {
    c.fillStyle = '#eef3fa'
    c.fillRect(0, 0, n, n)
    speckle(c, 90, n, ['#dfe8f5', '#ffffff', '#d5e1f2'], 25, 80, 0.5)
    speckle(c, 1600, n, ['#ffffff', '#cfdcee', '#e6eef9'], 0.6, 2)
  },
}

function normalFrom(tex, strength = 2.5) {
  const src = tex.image
  const n = src.width
  const data = src.getContext('2d').getImageData(0, 0, n, n).data
  const h = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) h[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255
  return canvasTexture(
    n,
    n,
    (c) => {
      const img = c.createImageData(n, n)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const at = (xx, yy) => h[((yy + n) % n) * n + ((xx + n) % n)]
          const dx = (at(x + 1, y) - at(x - 1, y)) * strength
          const dy = (at(x, y + 1) - at(x, y - 1)) * strength
          const l = Math.hypot(dx, dy, 1)
          const i = (y * n + x) * 4
          img.data[i] = (-dx / l) * 127 + 128
          img.data[i + 1] = (dy / l) * 127 + 128
          img.data[i + 2] = (1 / l) * 127 + 128
          img.data[i + 3] = 255
        }
      c.putImageData(img, 0, 0)
    },
    { repeat: true, srgb: false },
  )
}

// Field markings, wear and small details painted over x in [-12, 12], z in [-6, 6].
function fieldTexture(cfg) {
  const W = 2048,
    H = 1024
  return canvasTexture(W, H, (c) => {
    s = 31
    c.clearRect(0, 0, W, H)
    const X = (x) => ((x + 12) / 24) * W,
      Z = (z) => ((z + 6) / 12) * H,
      k = W / 24
    for (const [x, z, rx, rz, col, a] of cfg.wear || []) {
      const g = c.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * k)
      g.addColorStop(0, col)
      g.addColorStop(1, col.slice(0, 7) + '00')
      c.globalAlpha = a
      c.fillStyle = g
      c.beginPath()
      c.ellipse(X(x), Z(z), rx * k, rz * k, 0, 0, TAU)
      c.fill()
    }
    c.globalAlpha = 1
    if (cfg.footprints)
      for (let i = 0; i < 120; i++) {
        const x = (r() - 0.5) * 22,
          z = (r() - 0.5) * 10
        c.fillStyle = cfg.footprints
        c.globalAlpha = 0.25
        for (const o of [-0.09, 0.09]) {
          c.beginPath()
          c.ellipse(X(x + o), Z(z + o * 0.6), 0.06 * k, 0.11 * k, 0.3, 0, TAU)
          c.fill()
        }
      }
    c.globalAlpha = 1
    // chalk lines
    const line = (draw) => {
      c.save()
      c.translate(W / 2, H / 2)
      c.scale(k, k)
      c.strokeStyle = cfg.lines || '#fffdf2'
      c.fillStyle = cfg.lines || '#fffdf2'
      c.lineWidth = 0.11
      c.lineCap = 'round'
      draw()
      c.restore()
    }
    line(() => {
      c.globalAlpha = 0.92
      c.strokeRect(-GOAL, -4.26, GOAL * 2, 8.52)
      c.beginPath()
      c.moveTo(0, -4.26)
      c.lineTo(0, 4.26)
      c.stroke()
      c.beginPath()
      c.arc(0, 0, 2.09, 0, TAU)
      c.stroke()
      c.beginPath()
      c.arc(0, 0, 0.15, 0, TAU)
      c.fill()
      for (const sgn of [-1, 1]) {
        c.save()
        c.scale(sgn, 1)
        c.strokeRect(GOAL - 2.17, -2.31, 2.17, 4.62)
        c.beginPath()
        c.arc(GOAL - 2.17, 0, 1.13, Math.PI * 0.5, Math.PI * 1.5)
        c.stroke()
        c.beginPath()
        c.arc(GOAL - 1.45, 0, 0.08, 0, TAU)
        c.fill()
        c.restore()
      }
    })
    // chalk grain: knock a little alpha out of the lines
    c.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 9000; i++) {
      c.globalAlpha = 0.25 + r() * 0.3
      c.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2)
    }
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = 1
  })
}

function terrainGeometry(cfg) {
  const xs = [],
    zs = []
  for (let x = 0; x <= 170; ) {
    xs.push(x)
    x += Math.min(10, 0.9 + x * 0.06)
  }
  const X = [...xs.slice(1).map((x) => -x).reverse(), ...xs]
  for (let z = cfg.front ?? 70; z >= cfg.back; ) {
    zs.push(z)
    z -= Math.min(14, 0.7 + Math.abs(z - 2) * 0.07)
  }
  zs.push(cfg.back)
  const pos = [],
    idx = []
  for (const z of zs)
    for (const x of X) {
      let y = cfg.height ? cfg.height(x, z) : 0
      if (Math.abs(x) < 15 && z > -6.5 && z < 12) y = 0
      pos.push(x, y, z)
    }
  const nx = X.length
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i,
        b = a + 1,
        c = a + nx,
        d = c + 1
      idx.push(a, b, c, b, d, c)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function makeGround(cfg) {
  s = 11 + (cfg.seed || 0)
  const N = 512
  const detail = canvasTexture(N, N, (c, n) => DETAIL[cfg.type](c, n, cfg.petals), { repeat: true })
  const normal = normalFrom(detail, cfg.bump ?? 2.5)
  const field = fieldTexture(cfg)
  const mat = new T.MeshStandardMaterial({ roughness: cfg.rough ?? 0.95, metalness: 0 })
  // the shader gets these through onBeforeCompile, so the court's dispose() is told about them here
  mat.userData.textures = [detail, normal, field]
  const uni = {
    uDetail: { value: detail },
    uDetailN: { value: normal },
    uField: { value: field },
    uTile: { value: cfg.tile ?? 3 },
    uTint: { value: new T.Color(cfg.tint || '#ffffff') },
    uVarA: { value: new T.Color(cfg.varA || '#f0e6da') },
    uVarB: { value: new T.Color(cfg.varB || '#ffffff') },
    uFar: { value: new T.Color(cfg.farTint || cfg.tint || '#ffffff') },
    uStripe: { value: cfg.stripes || 0 },
    uShore: { value: cfg.shore ?? -1000 },
    uNormalK: { value: cfg.normalK ?? 0.6 },
    uCrack: { value: cfg.cracks || 0 },
    uTime: U.uTime,
  }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW;\nvarying vec3 vGN;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGN = normalize(mat3(modelMatrix) * objectNormal);',
      )
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uDetail, uDetailN, uField;
        uniform float uTile, uStripe, uShore, uNormalK, uCrack, uTime;
        uniform vec3 uTint, uVarA, uVarB, uFar;
        varying vec3 vGW;
        varying vec3 vGN;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 wuv = vGW.xz;
        vec3 det = texture2D(uDetail, wuv / uTile).rgb;
        vec3 det2 = texture2D(uDetail, wuv / (uTile * 3.71) + 0.37).rgb;
        vec3 base = mix(det, det2, 0.4) * uTint;
        float big = gn(wuv * 0.09) * 0.6 + gn(wuv * 0.023) * 0.4;
        base *= mix(uVarA, uVarB, big);
        float dist = length(vGW - cameraPosition);
        base = mix(base, base * uFar, smoothstep(30.0, 120.0, dist));
        float pitch = smoothstep(9.6, 9.0, abs(vGW.x)) * smoothstep(-5.6, -5.0, vGW.z) * smoothstep(6.2, 5.6, vGW.z);
        base *= 1.0 + uStripe * (step(0.5, fract(vGW.x / 3.2 + 0.5)) - 0.5) * pitch;
        vec2 fuv = (vGW.xz + vec2(12.0, 6.0)) / vec2(24.0, 12.0);
        if (fuv.x > 0.0 && fuv.x < 1.0 && fuv.y > 0.0 && fuv.y < 1.0) {
          vec4 f = texture2D(uField, fuv);
          base = mix(base, f.rgb, f.a);
        }
        float wet = smoothstep(uShore + 2.6, uShore + 0.2, vGW.z);
        base *= 1.0 - wet * 0.32;
        diffuseColor.rgb *= base;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.28, smoothstep(uShore + 2.0, uShore + 0.2, vGW.z));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 nm = texture2D(uDetailN, wuv / uTile).xyz * 2.0 - 1.0;
        vec3 nm2 = texture2D(uDetailN, wuv / (uTile * 3.71) + 0.37).xyz * 2.0 - 1.0;
        nm.xy = (nm.xy + nm2.xy * 0.5) * uNormalK;
        vec3 wn = normalize(vGN + vec3(nm.x, 0.0, -nm.y));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uCrack > 0.0) {
          vec2 cp = wuv * 0.5;
          float cr = abs(gn(cp) - gn(cp + 7.3));
          float lava = smoothstep(0.04, 0.0, cr) * smoothstep(9.5, 13.0, abs(vGW.x) + max(0.0, vGW.z - 4.0) * 1.5);
          totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * lava * uCrack * (0.7 + 0.3 * sin(uTime * 2.0 + wuv.x));
        }`,
      )
  }
  const mesh = new T.Mesh(terrainGeometry(cfg), mat)
  mesh.receiveShadow = true
  return mesh
}

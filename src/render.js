import * as T from 'three'
import { Post } from './post.js'
import { buildWorld, prefetchWorld } from './world.js'
import { load } from './models.js'
import { R, clamp, DAZE } from './match.js'

const { sin, cos, PI } = Math
const vec = (...a) => new T.Vector3(...a)
const models = new Map()
function getModel(i) {
  if (!models.has(i))
    models.set(
      i,
      load('/squad/' + i + '.glb', ['_surf']).catch((e) => {
        models.delete(i) // a failed download can be retried
        throw e
      }),
    )
  return models.get(i)
}
// Free the GPU buffers of strikers no longer on the court; they reload on demand.
function releaseModels(keep) {
  for (const [i, model] of models)
    if (!keep.includes(i))
      model.then((scene) => scene.traverse((m) => m.isMesh && m.geometry.dispose())).catch(() => {})
  for (const i of [...models.keys()]) if (!keep.includes(i)) models.delete(i)
}
function paint(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'), w, h)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
// One material for every figure; the per-vertex _surf class picks the response:
// 0 skin (soft wrap light that bleeds red into the shadow), 1 fabric (sheen), 2 hair, 3 gloss, 4 metal.
const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, envMapIntensity: 0.7 })
skin.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float _surf;\nvarying float vSurf;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = _surf;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vSurf;')
    .replace(
      '#include <lights_physical_pars_fragment>',
      T.ShaderChunk.lights_physical_pars_fragment
        .replace(
          'vec3 irradiance = dotNL * directLight.color;',
          `vec3 irradiance = dotNL * directLight.color;
          vec3 diffuseIrradiance = irradiance;
          if ( vSurf < 0.5 ) {
            // wrapped diffuse only: specular keeps the true N.L so grazing edges stay finite
            float nl = dot( geometryNormal, directLight.direction );
            float wrapped = saturate( ( nl + 0.4 ) / 1.4 );
            diffuseIrradiance = mix( vec3( wrapped ), vec3( saturate( nl ) ), vec3( 0.0, 0.45, 0.62 ) ) * directLight.color;
          }`,
        )
        .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', 'reflectedLight.directDiffuse += diffuseIrradiance * diffuseBRDF * ( 1.0 - F );'),
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float surfId = floor( vSurf + 0.5 );
      roughnessFactor = surfId < 0.5 ? 0.56 : surfId < 1.5 ? 0.86 : surfId < 2.5 ? 0.62 : surfId < 3.5 ? 0.16 : 0.28;`,
    )
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = surfId > 3.5 ? 1.0 : 0.0;')
    // keep sky reflections off skin, fabric and hair so silhouettes don't flare under bloom
    .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\nradiance *= surfId < 2.5 ? 0.3 : 1.0;\n#endif')
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float facing = saturate( dot( normal, normalize( vViewPosition ) ) );
      if ( surfId > 0.5 && surfId < 1.5 ) totalEmissiveRadiance += diffuseColor.rgb * pow( 1.0 - facing, 2.5 ) * 0.2;
      if ( surfId < 0.5 ) totalEmissiveRadiance += diffuseColor.rgb * vec3( 0.07, 0.02, 0.01 ) * pow( 1.0 - facing, 2.0 );`,
    )
}
skin.customProgramCacheKey = () => 'figure-v2'
// Unit-sphere eyelid band (front half), with a dark lash line on the free edge.
function lidGeometry(upper) {
  const pos = [],
    col = [],
    idx = [],
    AZ = 18
  for (const [l0, l1, c] of upper ? [[0, 0.24, 0.03], [0.24, PI / 2, 1]] : [[0, 0.1, 0.55], [0.1, PI / 2, 1]]) {
    const base = pos.length / 3,
      rows = 6
    for (let r = 0; r <= rows; r++) {
      const lat = (l0 + ((l1 - l0) * r) / rows) * (upper ? 1 : -1)
      for (let a = 0; a <= AZ; a++) {
        const az = (PI * a) / AZ
        pos.push(cos(lat) * cos(az), sin(lat), cos(lat) * sin(az))
        const v = 1 - (1 - c) * Math.pow(sin(az), 0.3) // a bold lash line that only fades right at the corners
        col.push(v, v, v)
      }
    }
    for (let r = 0; r < rows; r++)
      for (let a = 0; a < AZ; a++) {
        const i = base + r * (AZ + 1) + a
        idx.push(i, i + 1, i + AZ + 1, i + 1, i + AZ + 2, i + AZ + 1)
      }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}
const LIDS = [lidGeometry(true), lidGeometry(false)]
const DEG = PI / 180
// Eyelids hinge around each eye's centre inside an ellipsoid fitted to the painted eye.
// Lids share the figure shader (two-sided) so they read as the same skin as the face.
// The face morphs, so it needs its own shader variant: sharing one material with the static parts would make
// three.js swap programs back and forth on every draw.
const faceSkin = skin.clone()
faceSkin.onBeforeCompile = skin.onBeforeCompile
faceSkin.customProgramCacheKey = skin.customProgramCacheKey
const lidSkin = skin.clone()
lidSkin.side = T.DoubleSide
lidSkin.onBeforeCompile = skin.onBeforeCompile
lidSkin.customProgramCacheKey = () => 'figure-v2-lids'
function tintedLid(geo, color) {
  const g = geo.clone()
  const c = g.attributes.color
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * color.r, c.getY(i) * color.g, c.getZ(i) * color.b)
  g.setAttribute('_surf', new T.BufferAttribute(new Float32Array(c.count), 1))
  return g
}
function eyelids(head, color, [ex, ey, ez, er]) {
  const geos = LIDS.map((g) => tintedLid(g, color))
  const lids = [-1, 1].map((s) => {
    const eye = new T.Group()
    eye.position.set(s * ex, ey - 1.72, ez)
    eye.rotation.z = s * 0.09
    eye.scale.set(er * 1.13, er * 1.08, er * 1.12)
    const slant = new T.Group()
    const upper = new T.Mesh(geos[0], lidSkin),
      lower = new T.Mesh(geos[1], lidSkin)
    slant.add(upper)
    eye.add(slant, lower)
    head.add(eye)
    return { s, slant, upper, lower }
  })
  lids.geos = geos
  return lids
}
// upper/lower: 0 open .. 1 closed; slant > 0 drops the inner corners (anger), < 0 the outer (sorrow).
// skew closes one eye more than the other.
function setLids(lids, upper, lower, slant, skew = 0) {
  for (const l of lids) {
    l.upper.rotation.x = -(92 - clamp(upper + l.s * skew, 0, 1) * 148) * DEG
    l.lower.rotation.x = (92 - clamp(lower, 0, 1) * 82) * DEG
    l.slant.rotation.z = l.s * slant
  }
}
const MOODS = ['Happy', 'Angry', 'Sad', 'Focus', 'Dizzy']
// three.js draws every shadow caster with one shared depth material, so the shadow pass would swap shader
// programs whenever it moves between plain, instanced and morphing meshes. One depth material per variant
// keeps each program bound.
const depthVariants = {}
function depthVariant(o) {
  const m = o.material
  if (!o.castShadow || o.customDepthMaterial || Array.isArray(m) || m.map || m.alphaMap || m.displacementMap || m.alphaToCoverage) return
  const key = (o.isInstancedMesh ? 'i' : '') + (o.geometry.morphAttributes.position ? 'm' : '')
  o.customDepthMaterial = depthVariants[key] ??= new T.MeshDepthMaterial()
}
async function striker(i) {
  const source = await getModel(i)
  const body = new T.Group(),
    parts = {},
    meshes = []
  source.traverse((m) => m.isMesh && meshes.push(m))
  for (const m of meshes)
    if (!m.geometry.attributes._surf) m.geometry.setAttribute('_surf', new T.BufferAttribute(new Float32Array(m.geometry.attributes.position.count), 1))
  let faceSource = null
  for (const m of meshes) {
    const name = m.name.replace(/[0-9_.]/g, '')
    if (name === 'Face') {
      faceSource = m
      continue
    }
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
  }
  // Expressive face: brows and mouth morph between moods; eyelids blink, squint and slant.
  let face = null
  if (faceSource) {
    face = new T.Mesh(faceSource.geometry, faceSkin)
    face.morphTargetDictionary = { ...faceSource.morphTargetDictionary }
    face.morphTargetInfluences = new Array(Object.keys(face.morphTargetDictionary).length).fill(0)
    face.position.y = -1.72
    parts.Head.add(face)
  }
  const head = meshes.find((m) => m.name.startsWith('Head'))
  const tint = head.geometry.attributes.color
  const lids = eyelids(
    parts.Head,
    new T.Color().setRGB(...(head.userData.skin || [tint.getX(0), tint.getY(0), tint.getZ(0)])),
    head.userData.eye || [0.357, 2.13, 0.772, 0.24],
  )
  const mood = { w: { Happy: 0, Angry: 0, Sad: 0, Focus: 0, Dizzy: 0 }, lid: [0, 0, 0], blink: 0, next: 1 + Math.random() * 3, emote: null, until: 0, power: 1, shown: '' }
  return { body, parts, face, lids, mood, own: lids.geos }
}
// Apply mood weights to the face morphs and eyelids.
function pose(a, w, blink = 0) {
  if (a.face)
    for (const k of MOODS) {
      const j = a.face.morphTargetDictionary[k]
      if (j !== undefined) a.face.morphTargetInfluences[j] = w[k]
    }
  // A determined resting squint; anger narrows and slants it, joy pushes the lower lids up.
  const upper = 0.4 + 0.18 * w.Focus + 0.2 * w.Angry + 0.16 * w.Sad - 0.16 * w.Happy + 0.14 * w.Dizzy
  const lower = 0.42 + 0.1 * w.Focus + 0.06 * w.Angry + 0.26 * w.Happy - 0.08 * w.Dizzy
  const slant = 0.1 + 0.3 * w.Angry - 0.4 * w.Sad - 0.1 * w.Happy - 0.1 * w.Dizzy
  setLids(a.lids, Math.max(upper, blink), Math.max(lower, blink * 0.32), slant, 0.07 * w.Dizzy)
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
// Studio lighting for the HUD portraits.
function portraitLights(scene) {
  scene.add(new T.HemisphereLight('#fff8f6', '#ffe7d4', 1.72))
  const key = new T.DirectionalLight('#fff6dd', 2.08)
  key.position.set(-5, 10, 5)
  const rim = new T.DirectionalLight('#fff2d2', 2.06)
  rim.position.set(4, 6, -7)
  scene.add(key, rim)
}
// Countdown badge drawn above a player's head while they idle in their own box.
// Seeing stars: puffy golden stars that circle a dazed player's head.
function dizzyStars() {
  const shape = new T.Shape()
  for (let k = 0; k <= 10; k++) {
    const a = PI / 2 + (k * PI) / 5,
      r = k % 2 ? 0.45 : 1
    k ? shape.lineTo(cos(a) * r, sin(a) * r) : shape.moveTo(cos(a) * r, sin(a) * r)
  }
  const geo = new T.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.17, bevelSize: 0.13, bevelSegments: 3, curveSegments: 1 })
  geo.center()
  const mat = new T.MeshStandardMaterial({ color: '#ffd23a', emissive: '#ff9d00', emissiveIntensity: 0.6, roughness: 0.28, metalness: 0.15 })
  const group = new T.Group()
  for (let k = 0; k < 5; k++) group.add(new T.Mesh(geo, mat))
  group.visible = false
  group.userData.show = 0
  return group
}
function countdown() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false }))
  sprite.renderOrder = 10
  sprite.visible = false
  let last = ''
  sprite.paint = (left, total) => {
    const n = Math.ceil(left),
      f = left / total,
      key = n + ':' + Math.round(f * 90)
    if (key === last) return
    last = key
    const c = canvas.getContext('2d'),
      color = n > 2 ? '#ffd21a' : n > 1 ? '#ff8a1a' : '#ff3b2f'
    c.clearRect(0, 0, 256, 256)
    c.fillStyle = 'rgba(16,14,40,0.78)'
    c.beginPath()
    c.arc(128, 128, 104, 0, PI * 2)
    c.fill()
    c.lineWidth = 16
    c.strokeStyle = 'rgba(255,255,255,0.16)'
    c.beginPath()
    c.arc(128, 128, 100, 0, PI * 2)
    c.stroke()
    c.strokeStyle = color
    c.lineCap = 'round'
    c.beginPath()
    c.arc(128, 128, 100, -PI / 2, -PI / 2 + PI * 2 * f)
    c.stroke()
    c.fillStyle = color
    c.font = 'italic 900 150px Kanit, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.shadowColor = 'rgba(0,0,0,0.5)'
    c.shadowOffsetY = 6
    c.fillText(n, 124, 140)
    tex.needsUpdate = true
  }
  return sprite
}
// A tapered tube along a curve; its draw range grows it from the base to the tip.
function rootTube(curve, r0, r1, segs = 40, radial = 7) {
  const g = new T.TubeGeometry(curve, segs, 1, radial, false)
  const pos = g.attributes.position,
    col = []
  const c = new T.Vector3()
  for (let j = 0; j <= segs; j++) {
    const f = j / segs
    curve.getPointAt(f, c)
    const r = r0 + (r1 - r0) * Math.pow(f, 0.8)
    for (let i = 0; i <= radial; i++) {
      const k = j * (radial + 1) + i
      const v = new T.Vector3().fromBufferAttribute(pos, k).sub(c)
      const groove = 0.82 + 0.18 * Math.abs(sin(i * 1.7 + j * 0.45))
      pos.setXYZ(k, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r)
      const shade = groove * (0.75 + 0.25 * f) * (v.y > 0 ? 1 : 0.8)
      col.push(0.32 * shade, 0.19 * shade, 0.09 * shade)
    }
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  g.userData.curve = curve
  return g
}
const BARK = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })
const LEAF = new T.MeshStandardMaterial({ color: '#5fae3a', roughness: 0.6, side: T.DoubleSide })
const leafShape = (() => {
  const s = new T.Shape()
  s.moveTo(0, 0)
  s.quadraticCurveTo(0.09, 0.08, 0, 0.2)
  s.quadraticCurveTo(-0.09, 0.08, 0, 0)
  return new T.ShapeGeometry(s, 6)
})()
// Roots that burst from the ground and coil up both legs.
function makeRoots(x) {
  const group = new T.Group()
  group.position.x = x
  const tubes = [],
    leaves = []
  let seed = Math.floor(Math.random() * 1e6)
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (const leg of [-0.28, 0.28]) {
    for (let k = 0; k < 5; k++) {
      const a0 = (k / 5) * PI * 2 + rnd() * 0.9 + (leg > 0 ? 0.4 : 0),
        r0 = 0.45 + rnd() * 0.35,
        turn = (rnd() > 0.5 ? 1 : -1) * (0.8 + rnd() * 0.6),
        h = 0.55 + rnd() * 0.5
      const pts = [new T.Vector3(leg + cos(a0) * r0, -0.3, sin(a0) * r0 * 0.8), new T.Vector3(leg + cos(a0) * r0 * 0.9, 0.02, sin(a0) * r0 * 0.75)]
      for (let j = 1; j <= 6; j++) {
        const f = j / 6,
          a = a0 + turn * f * PI * 2,
          r = r0 * 0.75 + (0.24 - r0 * 0.75) * Math.min(1, f * 1.8)
        pts.push(new T.Vector3(leg + cos(a) * r, 0.04 + h * f, sin(a) * r * 0.9))
      }
      const geo = rootTube(new T.CatmullRomCurve3(pts), 0.12, 0.02, 48, 8)
      const m = new T.Mesh(geo, BARK)
      m.castShadow = true
      m.userData.delay = rnd() * 0.25
      tubes.push(m)
      group.add(m)
      if (rnd() > 0.35) {
        const leaf = new T.Mesh(leafShape, LEAF)
        const tip = pts[pts.length - 1]
        leaf.position.copy(tip)
        leaf.rotation.set(rnd() * 2 - 1, rnd() * 6, rnd() * 2 - 1)
        leaf.scale.setScalar(0.001)
        leaf.userData.size = 1.8 + rnd() * 0.8
        leaves.push(leaf)
        group.add(leaf)
      }
    }
    // a few roots crawl along the ground, anchoring the feet
    for (let k = 0; k < 3; k++) {
      const a = rnd() * PI * 2,
        r = 0.9 + rnd() * 0.7
      const pts = [new T.Vector3(leg, 0.03, 0)]
      for (let j = 1; j <= 4; j++) pts.push(new T.Vector3(leg + cos(a + (rnd() - 0.5) * 0.6) * r * (j / 4), 0.025 - j * 0.004, sin(a) * r * (j / 4) * 0.7))
      const m = new T.Mesh(rootTube(new T.CatmullRomCurve3(pts), 0.1, 0.015, 24, 6), BARK)
      m.userData.delay = 0.05 * k
      tubes.push(m)
      group.add(m)
    }
  }
  const mound = new T.Mesh(
    new T.CircleGeometry(1.2, 32),
    new T.MeshBasicMaterial({ map: SOIL, transparent: true, depthWrite: false, color: '#3a2414' }),
  )
  mound.rotation.x = -PI / 2
  mound.position.y = 0.012
  group.add(mound)
  for (const t of tubes) t.geometry.setDrawRange(0, 0)
  return { group, tubes, leaves, mound, age: 0 }
}
const SOIL = paint(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,0.85)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.45)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
  c.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 40; i++) {
    c.fillStyle = 'rgba(0,0,0,0.35)'
    c.beginPath()
    c.arc(64 + (Math.random() - 0.5) * 100, 64 + (Math.random() - 0.5) * 100, 2 + Math.random() * 6, 0, PI * 2)
    c.fill()
  }
})
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const PITCH = 0.07,
  FOV = 32
export class View {
  constructor(canvas) {
    // No canvas antialiasing: the scene target is multisampled, and the canvas only receives the final pass.
    const renderer = (this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' }))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.toneMapping = T.NeutralToneMapping
    renderer.toneMappingExposure = 1
    this.scene = new T.Scene()
    this.cam = new T.PerspectiveCamera(FOV, 16 / 9, 0.3, 3000)
    this.camDrift = new T.Vector2()
    this.post = new Post(renderer)
    this.bloom = this.post.bloom
    this.grade = this.post.grade
    // Phones and tablets start leaner (smaller shadow map, lower pixel budget); every device then
    // tunes its render scale to the frame rate it actually holds.
    this.mobile = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1
    this.scale = 1
    this.level = 2 // 2 full, 1 no bloom, 0 no bloom and 2x MSAA
    this.frames = { n: 0, sum: 0, good: 0, cool: 2, need: 4, raised: false, floor: false, bloomless: false, check: null }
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
    this.now = 0
    this.striker = -1
    this.timeScale = 1
    this.cine = null
    this.markers = [0, 1].map(() => {
      const m = countdown()
      this.scene.add(m)
      return m
    })
    this.stars = [0, 1].map(() => {
      const s = dizzyStars()
      this.scene.add(s)
      return s
    })
    this.roots = [null, null]
    this.chunks = []
    this.chunkMesh = new T.InstancedMesh(new T.CylinderGeometry(0.045, 0.065, 0.26, 6), new T.MeshStandardMaterial({ roughness: 0.85 }), 120)
    this.chunkMesh.castShadow = true
    this.chunkMesh.frustumCulled = false
    this.chunkMesh.count = 0
    this.scene.add(this.chunkMesh)
    this.ring = new T.Mesh(
      new T.RingGeometry(0.8, 1, 48),
      new T.MeshBasicMaterial({ color: '#ffe2a8', transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }),
    )
    this.ring.rotation.x = -PI / 2
    this.ring.position.y = 0.03
    this.scene.add(this.ring)
    this.resize()
  }
  async load(stage) {
    // strikers and the court's props download together
    const [actors] = await Promise.all([Promise.all([striker(0), striker(stage + 1)]), prefetchWorld(stage)])
    for (const a of this.actors) {
      this.scene.remove(a.body)
      for (const g of a.own) g.dispose() // its tinted eyelids; the model's own geometry is cached
    }
    this.actors = actors
    this.world?.dispose()
    this.world = null
    this.world = await buildWorld(this.scene, stage, this.renderer, { mobile: this.mobile })
    const { grade, bloom, exposure } = this.world
    const g = this.grade.uniforms
    g.uSat.value = grade.saturation
    g.uContrast.value = grade.contrast
    g.uVignette.value = grade.vignette
    g.uTint.value.set(...grade.tint)
    this.bloom.strength = bloom.strength
    this.bloom.radius = bloom.radius
    this.bloom.threshold = bloom.threshold
    this.renderer.toneMappingExposure = exposure * 0.86
    this.fx = []
    for (const [i, a] of actors.entries()) {
      a.body.rotation.y = 0.41
      const portrait = new T.Scene()
      portraitLights(portrait)
      portrait.add(a.body)
      const cam = new T.OrthographicCamera(-1.31, 1.31, 1.31, -1.31, 0.1, 12)
      cam.position.set(0, 2.27, 5)
      // drawn at twice the avatar size: the canvas has no antialiasing, so the downscale smooths the edges
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(384, 384, false)
      this.size = null
      // One portrait per mood, so the scoreboard reacts with the players.
      a.portraits = {}
      for (const m of ['', 'Happy', 'Angry', 'Sad', 'Dizzy']) {
        pose(a, { Happy: 0, Angry: 0, Sad: 0, Focus: 0, Dizzy: 0, ...(m && { [m]: 1 }) })
        this.renderer.render(portrait, cam)
        a.portraits[m] = this.renderer.domElement.toDataURL()
      }
      pose(a, a.mood.w)
      a.avatar = document.querySelectorAll('.avatar')[i]
      a.avatar.src = a.portraits['']
      a.body.rotation.set(0, 0, 0)
      a.top = new T.Box3().setFromObject(a.body).max.y // stars and badges clear even the tallest hair
      this.scene.add(a.body)
    }
    this.resize()
    releaseModels([0, stage + 1, stage + 2])
    this.scene.traverse((o) => o.isMesh && depthVariant(o))
    this.warm()
    // once this court is up and running, quietly fetch the next rival and court
    clearTimeout(this.prefetch)
    this.prefetch = setTimeout(() => {
      if (stage + 2 <= 8) getModel(stage + 2).catch(() => {})
      prefetchWorld(stage + 1).catch(() => {})
    }, 4000)
  }
  // Compile every shader now, hidden effects included, so the first goal, power shot or root burst
  // doesn't stall the frame while its material compiles.
  warm() {
    const hidden = []
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o)
        o.visible = true
      }
    })
    this.renderer.compile(this.scene, this.cam)
    for (const o of hidden) o.visible = false
  }
  // Frame the same play area as the original orthographic view, now through a cinematic lens.
  resize() {
    const w = innerWidth,
      h = innerHeight,
      aspect = w / h
    const width = clamp(10.65 * aspect, 20.4, 23.8),
      height = Math.max(10.65, width / aspect)
    this.cy = Math.min(3.22, height * 0.224)
    const dist = height / 2 / Math.tan(T.MathUtils.degToRad(FOV / 2))
    this.dist = dist
    this.cam.fov = FOV
    this.cam.aspect = aspect
    this.cam.far = 900 + dist * 4
    this.cam.updateProjectionMatrix()
    this.placeCamera(0, 0)
    const budget = this.mobile ? 1.6e6 : 3.6e6 // rendered pixels at full scale
    const ratio = Math.max(0.5, Math.min(devicePixelRatio, 1.65, Math.sqrt(budget / (w * h))) * this.scale)
    // Resizing clears the canvas, so it only happens when the size really changes.
    const size = `${w}x${h}@${ratio}`
    if (size !== this.size) {
      this.size = size
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(w, h, false)
      this.post.setSize(Math.round(w * ratio), Math.round(h * ratio))
    }
    this.grade.uniforms.uAspect.value = aspect
    const px = (h * ratio) / (2 * Math.tan(T.MathUtils.degToRad(FOV / 2)))
    this.world?.setScale(px)
    if (this.world) {
      const [near, far] = this.world.fogBase
      this.world.fog.near = near + (dist - 20)
      this.world.fog.far = far + (dist - 20) * 2
    }
    const p = new T.Vector3(-4.05, 3.88, 0).project(this.cam)
    const pointer = document.querySelector('#pointer')
    pointer.style.left = 50 + p.x * 50 + '%'
    pointer.style.top = 50 - p.y * 50 + '%'
  }
  // zoom 0..1 dollies toward the focus point (fx, fy); roll tilts the horizon.
  placeCamera(ox, oy, zoom = 0, fx = 0, fy = 0, roll = 0) {
    const d = this.dist * (1 - 0.46 * zoom)
    const lx = ox * 0.55 + (fx - ox * 0.55) * zoom,
      ly = this.cy + oy * 0.5 + (fy - this.cy - oy * 0.5) * zoom
    const px = ox + (fx - ox) * zoom
    this.cam.position.set(px, ly + d * Math.sin(PITCH + 0.05 * zoom) + oy * (1 - zoom), d * Math.cos(PITCH + 0.05 * zoom))
    this.cam.lookAt(lx, ly, 0)
    if (roll) this.cam.rotateZ(roll)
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
  // Hold a mood on a player for a while; strength < 1 blends it over their baseline.
  emote(i, mood, time, power = 1) {
    const m = this.actors[i]?.mood
    if (!m || (m.until > this.now && m.power > power)) return
    Object.assign(m, { emote: mood, until: this.now + time, power })
  }
  event(e, p, b) {
    this.world?.event(e, p, b)
    const match = this.match
    const who = match && typeof p === 'object' ? match.players.indexOf(p) : -1
    if (['kick', 'power', 'head'].includes(e) && who >= 0) {
      this.striker = who
      this.emote(who, 'Angry', e === 'power' ? 0.5 : 0.28, e === 'power' ? 0.7 : 0.45)
    }
    if (e === 'post' && this.striker >= 0) this.emote(this.striker, 'Angry', 1.1, 0.9)
    if (e === 'power' && who >= 0) this.cine = { t: 0, x: p.x, dir: p.s }
    if (e === 'tick' && who >= 0) this.markers[who].pop = 1
    if (e === 'warn' && who >= 0) this.markers[who].pop = 1.4
    if (e === 'root' && who >= 0) {
      if (this.roots[who]) this.scene.remove(this.roots[who].group)
      this.roots[who] = makeRoots(p.x)
      this.scene.add(this.roots[who].group)
      this.shake = 0.09
      this.burst(p.x, 0.15, 26, ['#5a3a1e', '#7a5530', '#3e2a16', '#8fbf4a'], 1.1)
      this.emote(who, 'Angry', 1.4, 1.5)
    }
    if (e === 'daze' && who >= 0) {
      this.actors[who].mood.until = 0
      this.shake = 0.15
      this.burst(p.x, p.y + 3, 22, ['#ffd23a', '#fff6c4', '#ff9d00'], 1.3)
    }
    if (e === 'wake' && who >= 0) this.emote(who, 'Angry', 0.8, 1.2)
    if (e === 'unroot' && who >= 0) {
      this.shatter(who)
      this.emote(who, 'Happy', 1.6, 1.5)
    }
    if (e === 'goal' && match) {
      const lead = match.score[p] - match.score[1 - p]
      this.emote(p, 'Happy', 3, 2)
      this.emote(1 - p, lead >= 2 || match.score[p] >= 6 ? 'Sad' : 'Angry', 3, 2)
    }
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
    if (this.pending) {
      this.pending = false
      this.resize()
    }
    const { players, ball: b, phase } = match
    const ready = phase === 'ready'
    this.shake = Math.max(0, this.shake - dt)
    // Gentle camera life: a slow breath in the lobby, a hint of ball-follow parallax in play.
    const tx = ready ? sin(t * 0.21) * 0.45 : clamp(b.x * 0.045, -0.36, 0.36)
    const ty = ready ? sin(t * 0.29) * 0.12 : clamp((b.y - 2) * 0.02, -0.04, 0.08)
    const k = Math.min(1, dt * 1.6)
    this.camDrift.x += (tx - this.camDrift.x) * k
    this.camDrift.y += (ty - this.camDrift.y) * k
    // Power shot: snap in on the strike in slow motion, ride the ball, then ease back out.
    let zoom = 0,
      roll = 0,
      fx = 0,
      fy = 0
    const g = this.grade.uniforms
    const c = this.cine
    if (c) {
      c.t += dt
      zoom = smooth(0, 0.16, c.t) * (1 - smooth(0.62, 1.4, c.t))
      this.timeScale = c.t < 0.55 ? 0.2 + 0.8 * (1 - smooth(0, 0.06, c.t)) : 0.2 + 0.8 * smooth(0.55, 1.05, c.t)
      c.fx = c.fx ?? c.x
      c.fx += (b.x - c.fx) * Math.min(1, dt * 3.5)
      fx = (c.x + c.fx) / 2
      fy = clamp(1.4 + b.y * 0.4, 1.6, 3.4)
      roll = -c.dir * 0.07 * zoom
      g.uPunch.value = zoom * (0.55 + 0.45 * smooth(0.06, 0.5, c.t))
      g.uFlash.value = 0.22 * Math.exp(-c.t * 14)
      if (c.t > 1.45) {
        this.cine = null
        this.timeScale = 1
      }
    } else {
      g.uPunch.value = 0
      g.uFlash.value = 0
    }
    this.placeCamera(this.camDrift.x * (1 - zoom) + this.shake * sin(t * 211), this.camDrift.y + this.shake * cos(t * 170), zoom, fx, fy, roll)
    const fov = FOV * (1 - 0.1 * zoom)
    if (Math.abs(this.cam.fov - fov) > 1e-3) {
      this.cam.fov = fov
      this.cam.updateProjectionMatrix()
    }
    if (zoom) {
      const v = new T.Vector3(b.x, b.y, 0.5).project(this.cam)
      g.uCenter.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5)
    }
    if (!this.actors.length || !this.world) return
    this.match = match
    this.now = t
    this.world.update(t, dt, match)
    for (const [i, { parts, body }] of this.actors.entries()) {
      const p = players[i],
        idle = sin(t * 3.8 + i * 2),
        stride = sin(p.run) * Math.min(1, Math.abs(p.vx / 4))
      const win = phase === 'over' ? match.score[i] === 7 : phase === 'goal' && (i === 0) === b.x > 0
      const y = p.y + (win ? Math.abs(sin(t * 8)) * 0.61 : 0)
      body.position.set(p.x, y, 0)
      const squash = 1 + 0.014 * idle - 0.097 * sin(p.squish * 19.6) + Math.max(0, p.vy) * 0.004
      body.scale.set(p.s / squash, squash, 1)
      body.rotation.y = p.s * (0.63 + 0.057 * cos(t * 2.1 + i))
      body.rotation.z = -p.vx * 0.014
      // Rooted: heave against the roots in bursts.
      const tug = p.rooted ? Math.pow(Math.max(0, sin(t * 2.6 + i)), 3) : 0
      if (p.rooted) body.rotation.z += sin(t * 21) * 0.05 * tug + 0.03 * sin(t * 1.3)
      // Dazed: a woozy sway that eases in on the hit and out as they come round.
      const daze = p.dizzy > 0 ? Math.min(1, p.dizzy * 3, (DAZE - p.dizzy) * 8) : 0
      body.rotation.z += daze * 0.14 * sin(t * 5.2 + i)
      parts.Head.rotation.x = clamp((2 - (ready ? 1.7 : b.y)) * 0.058, -0.16, 0.12) + 0.04 * idle + p.flash
      parts.Head.rotation.z = 0.044 * cos(t * 2.3 + i) + daze * 0.17 * sin(t * 5.2 + i + 1.2)
      parts.Head.rotation.x += daze * (0.12 * cos(t * 5.2 + i) - 0.06)
      const k = sin((p.kick / 0.285) * PI),
        // a lob scoops: the boot swings higher and the body leans back into it
        scoop = p.lob ? k : 0
      body.rotation.z += p.s * scoop * 0.09
      for (const side of ['L', 'R']) {
        const s = side === 'L' ? -1 : 1,
          arm = parts['Arm' + side],
          boot = parts['Boot' + side]
        arm.rotation.z = s * (win ? 2.37 : 0.11 + 0.095 * idle + 0.48 * k + 0.16 * y + tug * (1.1 + 0.4 * sin(t * 17 + s)) + daze * (0.3 + 0.22 * sin(t * 5.2 + s * 1.7)))
        arm.rotation.x = s * stride * 0.79
        boot.rotation.x = -s * stride * 0.93 - (s < 0 ? k * 1.64 + scoop * 0.5 : k * -0.42) - y * 0.19 * s
        boot.position.z = s < 0 ? k * 0.48 : 0
        boot.position.x = s * 0.28 + (s < 0 ? k * 0.81 : 0)
        boot.position.y = 0.63 + Math.abs(stride) * 0.085 + (s < 0 ? scoop * 0.22 : 0)
      }
      this.expression(this.actors[i], i, p, match, t, dt)
      const shadow = this.shadows[i]
      shadow.position.set(p.x, 0.016, 0)
      shadow.scale.set(2.38, 1.33, 1)
      shadow.material.opacity = 0.42 / (1 + y)
    }
    const y = ready ? 1.57 + sin(t * 3.4) * 0.17 : b.y
    this.ball.position.set(b.x, y, 0.54)
    this.ball.rotation.set(0.26, ready ? t * 0.48 : 0.19 + b.rotation * 0.29, b.rotation - 0.4)
    const sh = this.shadows[2]
    sh.position.set(b.x, 0.02, 0)
    sh.scale.set(1.67, 1.05, 1)
    sh.material.opacity = 0.5 / (0.83 + y * 0.55)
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
    this.rootsUpdate(players, t, dt)
    // drop spent particles in place and keep the newest 190, without new arrays or objects every frame
    const live = this.fx
    let n = 0
    for (const f of live) if (f.life > 0) live[n++] = f
    live.length = n
    if (n > 190) live.splice(0, n - 190)
    const obj = (this.dummy ??= new T.Object3D())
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
    this.grade.uniforms.uTime.value = t % 10
    this.post.render(this.scene, this.cam)
    this.adapt(dt)
  }
  rootsUpdate(players, t, dt) {
    for (const [i, p] of players.entries()) {
      const st = this.stars[i]
      st.userData.show = clamp(st.userData.show + (p.dizzy > 0 ? dt * 5 : -dt * 4), 0, 1)
      st.visible = st.userData.show > 0
      if (st.visible) {
        const pop = Math.pow(st.userData.show, 0.6) * (1 + 0.25 * sin(st.userData.show * PI))
        st.position.set(p.x + 0.06 * sin(t * 5.2), p.y + Math.max(3.5, (this.actors[i]?.top ?? 3.4) + 0.2) + 0.05 * sin(t * 3.1), 0)
        st.children.forEach((star, k) => {
          const a = t * 4.4 + (k * 2 * PI) / 5
          star.position.set(cos(a) * 1.0, 0.16 * sin(a + 0.7), sin(a) * 0.6)
          star.rotation.set(0.25 * sin(a), 0.6 * cos(a), t * 5 + k)
          star.scale.setScalar(0.22 * pop * (0.85 + 0.2 * sin(a)))
        })
      }
      const m = this.markers[i]
      m.visible = p.warn > 0
      if (m.visible) {
        m.paint(p.warn, 3)
        m.pop = Math.max(0, (m.pop || 0) - dt * 4)
        const s = 1.3 * (1 + 0.35 * m.pop * m.pop) * (1 + 0.04 * sin(t * 12))
        m.scale.set(s, s, 1)
        m.position.set(p.x, p.y + 4.35, 0.6)
      }
      const r = this.roots[i]
      if (!r) continue
      if (!p.rooted && !r.burst) {
        // a new match or a reset without a release: tidy up quietly
        this.scene.remove(r.group)
        this.roots[i] = null
        continue
      }
      r.age += dt
      for (const tube of r.tubes) {
        const f = smooth(0, 0.75, r.age - tube.userData.delay)
        const n = tube.geometry.index.count,
          seg = tube.geometry.parameters.radialSegments * 6
        tube.geometry.setDrawRange(0, Math.floor((f * n) / seg) * seg)
      }
      r.leaves.forEach((l, j) => l.scale.setScalar(0.001 + l.userData.size * smooth(0.7 + j * 0.05, 1.1 + j * 0.05, r.age)))
      r.mound.scale.setScalar(0.3 + 0.7 * smooth(0, 0.4, r.age))
      r.mound.material.opacity = Math.min(1, r.age * 3)
      // the roots flex with the player's struggle
      r.group.rotation.z = sin(t * 21) * 0.012 * Math.pow(Math.max(0, sin(t * 2.6 + i)), 3)
    }
    // flying root chunks after a release
    const obj = (this.dummy ??= new T.Object3D())
    const chunks = this.chunks
    let n = 0
    for (const c of chunks) if ((c.life -= dt) > 0) chunks[n++] = c
    chunks.length = n
    this.chunks.forEach((c, j) => {
      c.v.y -= 16 * dt
      c.p.addScaledVector(c.v, dt)
      if (c.p.y < 0.04) {
        c.p.y = 0.04
        c.v.y = Math.abs(c.v.y) * 0.35
        c.v.x *= 0.7
        c.v.z *= 0.7
        c.spin *= 0.6
      }
      c.r.x += c.spin * dt
      c.r.z += c.spin * 0.7 * dt
      obj.position.copy(c.p)
      obj.rotation.copy(c.r)
      obj.scale.setScalar(c.s * Math.min(1, c.life * 2.5))
      obj.updateMatrix()
      this.chunkMesh.setMatrixAt(j, obj.matrix)
      this.chunkMesh.setColorAt(j, c.c)
    })
    this.chunkMesh.count = this.chunks.length
    this.chunkMesh.instanceMatrix.needsUpdate = true
    if (this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true
    const ring = this.ring
    if (ring.material.opacity > 0) {
      ring.userData.age += dt
      const a = ring.userData.age
      ring.scale.setScalar(0.4 + a * 7)
      ring.material.opacity = Math.max(0, 0.9 - a * 1.8)
    }
  }
  // Roots burst apart: the coils break into tumbling chunks, leaves scatter, a shock ring rolls out.
  shatter(i) {
    const r = this.roots[i]
    if (!r) return
    r.burst = true
    const x = r.group.position.x
    const at = new T.Vector3()
    for (const tube of r.tubes) {
      const curve = tube.geometry.userData.curve
      for (let k = 1; k <= 4; k++) {
        curve.getPointAt(k / 5, at)
        const out = new T.Vector3(at.x, 0, at.z).normalize()
        this.chunks.push({
          p: at.clone().add(new T.Vector3(x, 0, 0)),
          v: new T.Vector3(out.x * (3 + Math.random() * 4) + (Math.random() - 0.5) * 2, 4 + Math.random() * 6, out.z * 3 + (Math.random() - 0.5) * 2),
          r: new T.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
          spin: (Math.random() - 0.5) * 30,
          s: 0.7 + Math.random() * 0.8 * (1 - k / 6),
          life: 1.4 + Math.random() * 0.8,
          c: new T.Color().setRGB(0.3 + Math.random() * 0.1, 0.18, 0.08),
        })
      }
    }
    for (const l of r.leaves)
      this.chunks.push({
        p: l.position.clone().add(new T.Vector3(x, 0, 0)),
        v: new T.Vector3((Math.random() - 0.5) * 6, 5 + Math.random() * 4, (Math.random() - 0.5) * 3),
        r: new T.Euler(),
        spin: 20,
        s: 0.5,
        life: 1.6,
        c: new T.Color('#6fbf3a'),
      })
    this.chunks = this.chunks.slice(-120)
    this.burst(x, 0.3, 40, ['#6b4426', '#8a6034', '#c79a5a', '#78b840'], 1.8)
    this.shake = 0.14
    this.ring.position.x = x
    this.ring.userData.age = 0
    this.ring.material.opacity = 0.9
    this.scene.remove(r.group)
    this.roots[i] = null
  }
  // Faces follow the match: locked-on focus in play, grit on every strike, joy or dismay after goals.
  expression(a, i, p, match, t, dt) {
    const m = a.mood,
      { phase, ball: b, score } = match
    const target = { Happy: 0, Angry: 0, Sad: 0, Focus: 0, Dizzy: 0 }
    const over = phase === 'over'
    if (over) target[score[i] === 7 ? 'Happy' : 'Sad'] = 1
    else if (phase === 'live' || phase === 'serve') {
      const near = clamp(1 - Math.abs(b.x - p.x) / 6, 0, 1)
      target.Focus = 0.5 + 0.5 * near
    } else if (phase === 'ready') {
      // Lobby stare-down: they size each other up between grins.
      target.Focus = Math.max(0, sin(t * 0.7 + i * 2.1)) * 0.7
    }
    if (p.warn) {
      target.Sad = 0.55
      target.Focus = 0.4
    }
    if (p.rooted) {
      target.Focus = 0
      target.Angry = 0.75 + 0.25 * sin(t * 2.6 + i)
    }
    const active = !over && m.until > t
    if (active) {
      for (const k of MOODS) target[k] *= Math.max(0, 1 - m.power)
      target[m.emote] = Math.max(target[m.emote], Math.min(1, m.power))
      if (m.emote === 'Happy' && m.power > 1) target.Happy = 0.82 + 0.18 * sin(t * 15) // cheering
      if (m.emote === 'Sad') target.Angry = 0
    }
    if (p.dizzy > 0 && !over) {
      for (const key of MOODS) target[key] = 0
      target.Dizzy = 1
    }
    const k = Math.min(1, dt * (active ? 14 : 6))
    for (const key of MOODS) m.w[key] += (target[key] - m.w[key]) * k
    m.next -= dt
    if (m.next < 0) {
      m.blink = 0.16
      m.next = 1.6 + Math.random() * 3.6 * (phase === 'live' ? 0.7 : 1)
    }
    m.blink = Math.max(0, m.blink - dt)
    pose(a, m.w, m.blink > 0 ? sin((m.blink / 0.16) * PI) : 0)
    let shown = over ? (score[i] === 7 ? 'Happy' : 'Sad') : p.dizzy > 0 ? 'Dizzy' : active && m.power > 1 ? m.emote : ''
    if (!(shown in a.portraits)) shown = ''
    if (a.avatar && shown !== m.shown) {
      m.shown = shown
      a.avatar.src = a.portraits[shown]
    }
  }
  // Hold the frame rate by giving up bloom first, then sharpness, then multisampling, and earn them back in
  // reverse when there is headroom: a crisp frame matters more than glow. If dropping bloom doesn't help it
  // comes back and sharpness goes next; any other step that doesn't speed things up (a 30 Hz display, or a
  // CPU-bound frame) is undone and downgrading stops, so the game never looks worse for nothing.
  adapt(dt) {
    const f = this.frames
    if (!dt || dt > 0.25) return
    f.n++
    f.sum += dt
    if (f.n < 45) return
    const avg = f.sum / f.n
    f.n = f.sum = 0
    if (f.check) {
      const { scale, level, before, bloom } = f.check
      f.check = null
      if (avg > before * 0.95) {
        if (bloom) f.bloomless = true
        else f.floor = true
        this.setQuality(scale, level)
        return
      }
    }
    if (f.cool > 0) return void f.cool--
    if (avg > 1 / 50 && !f.floor) {
      f.good = 0
      f.check = { scale: this.scale, level: this.level, before: avg, bloom: false }
      if (f.raised) f.need = Math.min(64, f.need * 2) // that last upgrade was too much: wait longer next time
      f.raised = false
      if (this.level === 2 && !f.bloomless) {
        f.check.bloom = true
        this.setQuality(this.scale, 1)
      } else if (this.scale > 0.62) this.setQuality(this.scale * 0.85, this.level)
      else if (this.level > 0) this.setQuality(this.scale, 0)
      else f.check = null
    } else if (avg < 1 / 57 && (this.scale < 1 || this.level < 2)) {
      if (++f.good < f.need) return
      f.good = 0
      f.raised = true
      f.cool = 1
      if (this.level === 0) this.setQuality(this.scale, 1)
      else if (this.scale < 1) this.setQuality(Math.min(1, this.scale * 1.1), this.level)
      else this.setQuality(this.scale, 2)
    } else f.good = 0
  }
  setQuality(scale, level) {
    this.level = level
    this.bloom.enabled = level === 2
    this.post.samples = level === 0 ? 2 : 4
    if (scale !== this.scale) {
      this.scale = scale
      this.resizeSoon()
    }
  }
  // Resize just before the next render, never after one: resizing clears the canvas, and a cleared canvas
  // left on screen flashes the page background for a frame.
  resizeSoon() {
    this.pending = true
  }
}

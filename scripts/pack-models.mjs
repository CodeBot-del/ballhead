// Turns the Blender exports in art/export/{squad,env} into the light files the game loads from public/.
// 1. Simplify: each mesh is decimated with meshoptimizer down to the detail that shows at game size. The error
//    metric weighs vertex colours (the baked AO and painted detail), normals, the custom shading scalars and,
//    for the face, all five expression shapes, so features and expressions survive. A character's open borders
//    stay locked, so its parts still meet without gaps.
// 2. gltfpack drops custom vertex attributes, so each mesh's custom scalars (_SURF, or _WIND and _GLOW) move
//    into a float TEXCOORD_0 channel; src/models.js moves them back after loading.
// 3. gltfpack meshopt-compresses the result.
// Run with `npm run pack`. `npm run pack -- palm_a 3` packs only files whose names start with those words.
import { readdirSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { NodeIO } from '@gltf-transform/core'
import { MeshoptSimplifier } from 'meshoptimizer'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const gltfpack = join(root, 'node_modules', '.bin', 'gltfpack')
// The custom attributes of each set, in the order they fill the UV channel.
const SETS = { squad: ['_SURF'], env: ['_WIND', '_GLOW'] }
// How far each mesh may be simplified: the share of triangles to keep at most, and the largest allowed error
// as a fraction of the mesh's size. The simplifier stops at whichever limit it reaches first. Meshes not
// listed keep their full detail. Keys match mesh names (squad parts carry a .00N suffix) or prop file names.
const DETAIL = {
  squad: {
    Face: [0.12, 0.005],
    Head: [0.12, 0.01],
    Shirt: [0.12, 0.006],
    Boot: [0.14, 0.006],
    Arm: [0.16, 0.006],
  },
  env: {
    palm_a: [0.2, 0.012],
    palm_b: [0.2, 0.012],
    sakura: [0.16, 0.03],
    pine_snow: [0.3, 0.03],
    pine: [0.4, 0.03],
    cloud_a: [0.25, 0.025],
    cloud_b: [0.25, 0.025],
    stand: [0.3, 0.02],
    fuji: [0.3, 0.006],
    volcano: [0.3, 0.006],
    mountain_a: [0.3, 0.006],
    mountain_b: [0.3, 0.006],
    mesa_a: [0.35, 0.006],
    mesa_b: [0.35, 0.006],
    bridge: [0.45, 0.006],
    bush: [0.35, 0.025],
    lighthouse: [0.5, 0.005],
    tumbleweed: [0.4, 0.01],
    floodlight: [0.6, 0.004],
    building_c: [0.6, 0.004],
    cactus_a: [0.5, 0.008],
    cactus_b: [0.5, 0.008],
    pagoda: [0.6, 0.004],
    snowman: [0.5, 0.006],
    rock_a: [0.4, 0.008],
    rock_b: [0.4, 0.008],
    rock_c: [0.4, 0.008],
    beachball: [0.4, 0.006],
    // the crowd draws a thousand of these
    fan: [0.4, 0.05],
  },
}
// Attribute weights in the simplifier's error metric, relative to position error.
const WEIGHT = { NORMAL: 0.6, COLOR_0: 1.6, _SURF: 4, _WIND: 0.8, _GLOW: 2 }

function detail(set, file, mesh) {
  const table = DETAIL[set]
  const key = Object.keys(table)
    .filter((k) => (set === 'squad' ? mesh.startsWith(k) : file === k + '.glb'))
    .sort((a, b) => b.length - a.length)[0]
  return key && table[key]
}
const floats = (accessor) => {
  const n = accessor.getCount(),
    size = accessor.getElementSize(),
    out = new Float32Array(n * size),
    el = new Array(size)
  for (let i = 0; i < n; i++) out.set(accessor.getElement(i, el), i * size)
  return out
}
// Keep only the vertices `index` uses, in first-use order, rewriting every attribute and morph target.
function compact(prim, index) {
  const remap = new Int32Array(prim.getAttribute('POSITION').getCount()).fill(-1),
    order = []
  const next = new Uint32Array(index.length)
  for (let i = 0; i < index.length; i++) {
    const v = index[i]
    if (remap[v] < 0) (remap[v] = order.length), order.push(v)
    next[i] = remap[v]
  }
  const pick = (accessor) => {
    const size = accessor.getElementSize(),
      src = accessor.getArray(),
      dst = new src.constructor(order.length * size)
    order.forEach((v, i) => dst.set(src.subarray(v * size, v * size + size), i * size))
    accessor.setArray(dst)
  }
  const seen = new Set()
  for (const a of [...prim.listAttributes(), ...prim.listTargets().flatMap((t) => t.listAttributes())])
    if (!seen.has(a)) seen.add(a), pick(a)
  prim.getIndices().setArray(order.length < 65536 ? new Uint16Array(next) : next)
}
function simplify(prim, [ratio, error], lock) {
  const pos = floats(prim.getAttribute('POSITION')),
    count = pos.length / 3
  const index = new Uint32Array(prim.getIndices().getArray())
  const scale = MeshoptSimplifier.getScale(pos, 3)
  // The attribute stream: normals, colours, custom scalars, then every morph target's offsets, which count
  // like positions so the expressions stay faithful.
  const streams = []
  for (const name of prim.listSemantics())
    if (WEIGHT[name]) streams.push([floats(prim.getAttribute(name)), prim.getAttribute(name).getElementSize(), WEIGHT[name]])
  for (const target of prim.listTargets()) streams.push([floats(target.getAttribute('POSITION')), 3, 1.5 / scale])
  const stride = streams.reduce((s, [, size]) => s + size, 0)
  const attrs = new Float32Array(count * stride),
    weights = []
  let at = 0
  for (const [data, size, w] of streams) {
    for (let v = 0; v < count; v++) for (let c = 0; c < size; c++) attrs[v * stride + at + c] = data[v * size + c]
    for (let c = 0; c < size; c++) weights.push(w)
    at += size
  }
  const target = Math.floor((index.length * ratio) / 3) * 3
  const [out] = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, attrs, stride, weights, null, target, error, lock ? ['LockBorder'] : [])
  compact(prim, out)
  return [index.length / 3, out.length / 3]
}
// Move the named custom scalars into one float VEC2 TEXCOORD_0.
function moveToUv(doc, prim, names) {
  const keys = names.filter((n) => prim.getAttribute(n))
  if (!keys.length) return
  if (prim.getAttribute('TEXCOORD_0')) throw new Error('mesh already has TEXCOORD_0')
  const count = prim.getAttribute('POSITION').getCount(),
    uv = new Float32Array(count * 2)
  names.forEach((n, k) => {
    const a = prim.getAttribute(n)
    if (a) for (let i = 0; i < count; i++) uv[i * 2 + k] = a.getScalar(i)
  })
  const buffer = doc.getRoot().listBuffers()[0]
  prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer))
  for (const n of keys) prim.setAttribute(n, null)
}

await MeshoptSimplifier.ready
const io = new NodeIO()
const only = process.argv.slice(2)
const tmp = join(tmpdir(), 'ballhead-pack')
mkdirSync(tmp, { recursive: true })
let before = 0,
  after = 0,
  trisBefore = 0,
  trisAfter = 0
for (const [set, names] of Object.entries(SETS)) {
  const src = join(root, 'art', 'export', set)
  const dst = join(root, 'public', set)
  mkdirSync(dst, { recursive: true })
  for (const file of readdirSync(src).filter((f) => f.endsWith('.glb'))) {
    if (only.length && !only.some((o) => file.startsWith(o))) continue
    const doc = await io.read(join(src, file))
    for (const mesh of doc.getRoot().listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const limits = detail(set, file, mesh.getName())
        const tris = prim.getIndices().getCount() / 3
        // a character's parts meet at their borders, so those stay put; a prop is one piece
        const [from, to] = limits ? simplify(prim, limits, set === 'squad') : [tris, tris]
        if (process.env.VERBOSE) console.log(file, mesh.getName(), from, '->', to)
        trisBefore += from
        trisAfter += to
        moveToUv(doc, prim, names)
      }
    for (const a of doc.getRoot().listAccessors()) if (!a.listParents().some((p) => p.propertyType !== 'Root')) a.dispose()
    const staged = join(tmp, set + '-' + file)
    await io.write(staged, doc)
    // -vpf/-vtf: positions and the packed scalars stay float (render.js rebuilds parts from raw geometry).
    // Colours keep the export's 16 bits so dark skin and hair don't band; 10-bit normals keep gloss smooth.
    // Then everything is meshopt-compressed.
    const args = ['-i', staged, '-o', join(dst, file), '-cc', '-kn', '-km', '-ke', '-kv', '-vpf', '-vtf', '-vc', '16', '-vn', '10']
    execFileSync(gltfpack, args, { stdio: ['ignore', 'ignore', 'inherit'] })
    before += statSync(join(src, file)).size
    after += statSync(join(dst, file)).size
  }
}
rmSync(tmp, { recursive: true, force: true })
console.log(
  `packed ${(before / 1e6).toFixed(1)} MB into ${(after / 1e6).toFixed(2)} MB; ` +
    `${Math.round(trisBefore / 1000)}k triangles into ${Math.round(trisAfter / 1000)}k`,
)

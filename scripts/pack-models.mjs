// Compresses the Blender exports in art/export/{squad,env} into the small files the game loads from public/.
// gltfpack drops custom vertex attributes, so each mesh's custom scalars (_SURF, or _WIND and _GLOW) first move
// into a float TEXCOORD_0 channel; src/models.js moves them back after loading. Run with `npm run pack`.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const gltfpack = join(root, 'node_modules', '.bin', 'gltfpack')
// The custom attributes of each set, in the order they fill the UV channel.
const SETS = { squad: ['_SURF'], env: ['_WIND', '_GLOW'] }
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }

function readGlb(file) {
  const b = readFileSync(file)
  const jsonLen = b.readUInt32LE(12)
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString())
  const binStart = 20 + jsonLen + 8
  const bin = b.subarray(binStart, binStart + b.readUInt32LE(20 + jsonLen))
  return { json, bin }
}
function writeGlb(file, json, bin) {
  const pad = (buf, fill) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, fill)])
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20)
  const b = pad(bin, 0)
  const head = Buffer.alloc(12)
  head.write('glTF', 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8)
  const chunk = (len, type) => {
    const c = Buffer.alloc(8)
    c.writeUInt32LE(len, 0)
    c.write(type, 4)
    return c
  }
  writeFileSync(file, Buffer.concat([head, chunk(j.length, 'JSON'), j, chunk(b.length, 'BIN\0'), b]))
}
// Read a scalar accessor as floats (normalised integers map to 0..1).
function scalars(json, bin, index) {
  const a = json.accessors[index]
  const view = json.bufferViews[a.bufferView]
  const size = SIZE[a.componentType]
  const stride = view.byteStride || size
  const base = (view.byteOffset || 0) + (a.byteOffset || 0)
  const max = { 5121: 255, 5123: 65535, 5125: 4294967295 }[a.componentType] || 1
  const out = new Float32Array(a.count)
  for (let i = 0; i < a.count; i++) {
    const o = base + i * stride
    const v =
      a.componentType === 5126
        ? bin.readFloatLE(o)
        : a.componentType === 5121
          ? bin.readUInt8(o)
          : a.componentType === 5123
            ? bin.readUInt16LE(o)
            : bin.readUInt32LE(o)
    out[i] = a.componentType === 5126 || !a.normalized ? v : v / max
  }
  return out
}
function moveToUv(json, bin, names) {
  const extra = []
  let offset = bin.length
  for (const mesh of json.meshes)
    for (const prim of mesh.primitives) {
      const keys = names.filter((n) => prim.attributes[n] !== undefined)
      if (!keys.length) continue
      if (prim.attributes.TEXCOORD_0 !== undefined) throw new Error('mesh already has TEXCOORD_0: ' + mesh.name)
      const cols = names.map((n) => (prim.attributes[n] !== undefined ? scalars(json, bin, prim.attributes[n]) : null))
      const count = json.accessors[prim.attributes.POSITION].count
      const data = Buffer.alloc(count * 8)
      for (let i = 0; i < count; i++) {
        data.writeFloatLE(cols[0] ? cols[0][i] : 0, i * 8)
        data.writeFloatLE(cols[1] ? cols[1][i] : 0, i * 8 + 4)
      }
      json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target: 34962 })
      json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count, type: 'VEC2' })
      prim.attributes.TEXCOORD_0 = json.accessors.length - 1
      for (const n of keys) delete prim.attributes[n]
      extra.push(data)
      offset += data.length
    }
  const out = Buffer.concat([bin, ...extra])
  json.buffers[0].byteLength = out.length
  return out
}

const tmp = join(tmpdir(), 'ballhead-pack')
mkdirSync(tmp, { recursive: true })
let before = 0,
  after = 0
for (const [set, names] of Object.entries(SETS)) {
  const src = join(root, 'art', 'export', set)
  const dst = join(root, 'public', set)
  mkdirSync(dst, { recursive: true })
  for (const file of readdirSync(src).filter((f) => f.endsWith('.glb'))) {
    const { json, bin } = readGlb(join(src, file))
    const staged = join(tmp, set + '-' + file)
    writeGlb(staged, json, moveToUv(json, bin, names))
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
console.log(`packed ${(before / 1e6).toFixed(1)} MB into ${(after / 1e6).toFixed(1)} MB`)

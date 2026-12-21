import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

// The shipped models are meshopt-compressed by scripts/pack-models.mjs, which carries each mesh's custom
// scalars in the float UV channel. load() decodes a file and moves them back to their named attributes.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export async function load(url, names) {
  const gltf = await loader.loadAsync(url)
  gltf.scene.traverse((m) => {
    if (!m.isMesh) return
    const g = m.geometry,
      uv = g.attributes.uv
    if (!uv) return
    names.forEach((name, k) => {
      const out = new Float32Array(uv.count)
      for (let i = 0; i < uv.count; i++) out[i] = k ? uv.getY(i) : uv.getX(i)
      g.setAttribute(name, new T.BufferAttribute(out, 1))
    })
    g.deleteAttribute('uv')
  })
  return gltf.scene
}

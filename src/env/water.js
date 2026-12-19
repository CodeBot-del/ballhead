// Stylized animated water (ocean, creek, harbour) and a glossy frozen lake.
import * as T from 'three'
import { U } from './core.js'

const vert = /* glsl */ `
uniform float uTime, uWave, uShore;
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float away = clamp((uShore - w.z) / 6.0, 0.0, 1.0);
  w.y += (sin(w.x * 0.35 + uTime * 1.1) * 0.5 + sin(w.z * 0.6 - uTime * 1.4 + w.x * 0.1) * 0.5) * uWave * away;
  vW = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`

const frag = /* glsl */ `
uniform float uTime, uShore, uFar, uSpark, uFoam, uIce, uNight;
uniform float uGlint;
uniform vec3 uShallow, uDeep, uSky, uFoamCol, uSunDir, uSunCol;
varying vec3 vW;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
  return s;
}
vec2 voronoi(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 o = vec2(hash(i + g), hash(i + g + 17.0));
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
void main() {
  vec3 v = normalize(cameraPosition - vW);
  float dist = uShore - vW.z;
  vec2 p = vW.xz;
  vec3 col;
  if (uIce > 0.5) {
    vec2 vo = voronoi(p * 0.35);
    float crack = smoothstep(0.06, 0.0, vo.y - vo.x);
    vec2 vo2 = voronoi(p * 1.3 + 4.0);
    float fine = smoothstep(0.04, 0.0, vo2.y - vo2.x);
    float frost = fbm(p * 0.25);
    col = mix(uShallow, uDeep, smoothstep(0.2, 0.8, frost));
    col = mix(col, vec3(1.0), crack * 0.55 + fine * 0.18);
    float snow = smoothstep(0.55, 0.75, fbm(p * 0.18 + 3.0)) + smoothstep(1.4, 0.0, dist);
    col = mix(col, uFoamCol, clamp(snow, 0.0, 1.0) * 0.85);
    vec3 n = normalize(vec3((noise(p * 3.0) - 0.5) * 0.04, 1.0, (noise(p * 3.0 + 9.0) - 0.5) * 0.04));
    float fres = pow(1.0 - max(dot(n, v), 0.0), 5.0);
    col = mix(col, uSky, fres * 0.75 * (1.0 - clamp(snow, 0.0, 1.0)));
    vec3 r = reflect(-v, n);
    float sd = max(dot(r, normalize(uSunDir)), 0.0);
    col += uSunCol * (pow(sd, 400.0) * 0.6 + pow(sd, 30.0) * 0.12);
    float sp = step(0.996, hash(floor(p * 18.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + hash(floor(p * 18.0)) * 50.0));
    col += vec3(1.0) * sp * uSpark * smoothstep(40.0, 4.0, dist);
  } else {
    float t = uTime;
    vec2 q = p * vec2(0.6, 1.3);
    float h1 = fbm(q * 0.9 + vec2(t * 0.25, t * 0.12));
    float h2 = fbm(q * 2.1 - vec2(t * 0.18, -t * 0.3));
    vec3 n = normalize(vec3((h1 - 0.5) * 0.9 + (h2 - 0.5) * 0.5, 1.0, (h2 - 0.5) * 0.9));
    float depth = smoothstep(0.0, 26.0, dist);
    col = mix(uShallow, uDeep, depth);
    // soft bands of colour parallel to the shore
    col *= 0.93 + 0.07 * sin(dist * 1.2 + h1 * 3.0 - t * 0.6);
    float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
    col = mix(col, uSky, clamp(fres * 0.9 + depth * 0.15, 0.0, 0.85));
    vec3 r = reflect(-v, n);
    float glint = pow(max(dot(r, normalize(uSunDir)), 0.0), 160.0);
    col += uSunCol * glint * 3.0 * uGlint;
    float tw = step(0.985, noise(p * vec2(4.0, 9.0) + vec2(t * 0.7, -t * 0.4))) * pow(max(dot(r, normalize(uSunDir)), 0.0), 8.0);
    col += uSunCol * tw * uSpark * 2.5 * uGlint;
    // lapping shoreline foam
    float lap = 0.5 + 0.5 * sin(t * 0.85);
    float edge = 0.35 + lap * 1.25 + (fbm(vec2(vW.x * 0.6, t * 0.3)) - 0.5) * 0.8;
    float foam = smoothstep(edge + 0.18, edge, dist) * smoothstep(-0.2, 0.25, dist);
    float trail = smoothstep(edge + 1.3, edge + 0.4, dist) * step(0.55, fbm(p * vec2(1.2, 3.0) + t * 0.2)) * 0.6;
    float wet = smoothstep(0.25, -0.1, dist);
    // gentle whitecaps further out
    float cap = step(0.78, fbm(p * vec2(0.5, 1.4) + vec2(t * 0.3, 0.0))) * smoothstep(6.0, 18.0, dist) * 0.35;
    if (uFar > 0.0) {
      float d2 = vW.z - uFar;
      foam += smoothstep(0.8, 0.2, d2) * smoothstep(-0.3, 0.2, d2);
    }
    col = mix(col, uFoamCol, clamp((foam + trail + cap) * uFoam, 0.0, 1.0));
    col = mix(col, uShallow * 1.1, wet * 0.5);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
  #include <colorspace_fragment>
}`

export function makeWater(cfg) {
  const c = (h) => new T.Color(h)
  const material = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      {
        uWave: { value: cfg.wave ?? 0.06 },
        uShore: { value: cfg.shore ?? -8 },
        uFar: { value: cfg.far ?? 0 },
        uSpark: { value: cfg.spark ?? 1 },
        uGlint: { value: cfg.glint ?? 1 },
        uFoam: { value: cfg.foam ?? 1 },
        uIce: { value: cfg.ice ? 1 : 0 },
        uShallow: { value: c(cfg.shallow) },
        uDeep: { value: c(cfg.deep) },
        uSky: { value: c(cfg.sky) },
        uFoamCol: { value: c(cfg.foamColor || '#ffffff') },
        uSunDir: { value: new T.Vector3(...(cfg.sunDir || [0.3, 0.25, -1])).normalize() },
        uSunCol: { value: c(cfg.sunColor || '#fff6d8') },
      },
    ]),
    vertexShader: vert,
    fragmentShader: frag,
    fog: true,
  })
  material.uniforms.uTime = U.uTime
  const depth = cfg.depth ?? 700
  const width = cfg.width ?? 1400
  const geo = new T.PlaneGeometry(width, depth, 120, 60)
  geo.rotateX(-Math.PI / 2)
  // concentrate rows near the shore where waves are visible
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const f = (pos.getZ(i) + depth / 2) / depth
    pos.setZ(i, -Math.pow(1 - f, 2.2) * depth)
  }
  geo.computeBoundingSphere()
  const mesh = new T.Mesh(geo, material)
  mesh.position.set(0, cfg.y ?? -0.06, (cfg.shore ?? -8) + 0.6)
  mesh.receiveShadow = false
  return mesh
}

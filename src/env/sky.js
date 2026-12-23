// Painted-sky dome with sun, moon, stars and aurora, plus drifting cumulus clouds.
import * as T from 'three'
import { U, propMaterial, rand, range, instances } from './core.js'

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vDir = w.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * w;
  gl_Position.z = gl_Position.w;
}`
const frag = /* glsl */ `
uniform vec3 uZenith, uMid, uHorizon, uGround, uSunColor, uSunDir, uMoonDir;
uniform float uSunSize, uSunGlow, uStars, uAurora, uMoon, uTime, uHaze;
varying vec3 vDir;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(vec3(i, 1.0)), b = hash(vec3(i + vec2(1, 0), 1.0));
  float c = hash(vec3(i + vec2(0, 1), 1.0)), d = hash(vec3(i + vec2(1, 1), 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, e));
  col = mix(col, uZenith, smoothstep(0.12, 0.6, e));
  col = mix(col, uGround, smoothstep(0.0, -0.04, e));
  // horizon haze band
  col = mix(col, uHorizon * 1.04, exp(-abs(e) * 38.0) * uHaze);
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.28 + pow(sd, 40.0) * 0.55) * uSunGlow;
  if (uSunSize > 0.0) col += uSunColor * smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.82, sd) * 4.0;
  if (uMoon > 0.0) {
    float md = max(dot(d, normalize(uMoonDir)), 0.0);
    float disc = smoothstep(0.99955, 0.9997, md);
    vec2 mp = (d - normalize(uMoonDir)).xy * 90.0;
    float craters = 0.82 + 0.18 * noise(mp * 3.0);
    col += vec3(1.0, 0.97, 0.88) * disc * craters * 2.2 * uMoon + vec3(0.6, 0.65, 1.0) * pow(md, 300.0) * 0.4 * uMoon;
  }
  if (uStars > 0.0) {
    vec3 g = floor(d * 260.0);
    float h = hash(g);
    float tw = 0.6 + 0.4 * sin(uTime * (2.0 + h * 5.0) + h * 40.0);
    float star = step(0.9965, h) * smoothstep(0.02, 0.25, e) * tw;
    col += vec3(1.0, 0.95, 0.9) * star * uStars * 1.6;
  }
  if (uAurora > 0.0) {
    float az = atan(d.x, -d.z);
    float band = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float y = 0.075 + 0.035 * fi + 0.025 * sin(az * 3.0 + uTime * 0.15 + fi * 2.0) + 0.015 * noise(vec2(az * 6.0 + uTime * 0.2, fi));
      float curtain = (1.0 - smoothstep(0.0, 0.045, abs(e - y))) * smoothstep(-0.02, 0.03, e - y + 0.04);
      float rays = 0.6 + 0.4 * noise(vec2(az * 40.0 + uTime * 0.6, fi * 3.0));
      band += curtain * rays;
    }
    vec3 ac = mix(vec3(0.2, 1.0, 0.65), vec3(0.75, 0.35, 1.0), smoothstep(0.1, 0.2, e));
    col += ac * band * uAurora * (0.6 + 0.4 * sin(uTime * 0.4));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

export function makeSky(cfg) {
  const c = (h) => new T.Color(h)
  const sun = new T.Vector3(...(cfg.sunDir || [0.35, 0.06, -1])).normalize()
  const uniforms = {
    uZenith: { value: c(cfg.zenith) },
    uMid: { value: c(cfg.mid) },
    uHorizon: { value: c(cfg.horizon) },
    uGround: { value: c(cfg.ground || cfg.horizon) },
    uSunColor: { value: c(cfg.sunColor || '#fff4d6') },
    uSunDir: { value: sun },
    uMoonDir: { value: new T.Vector3(...(cfg.moonDir || [-0.4, 0.1, -1])).normalize() },
    uSunSize: { value: cfg.sunSize ?? 0.0009 },
    uSunGlow: { value: cfg.sunGlow ?? 1 },
    uStars: { value: cfg.stars || 0 },
    uAurora: { value: cfg.aurora || 0 },
    uMoon: { value: cfg.moon || 0 },
    uHaze: { value: cfg.haze ?? 0.5 },
    uTime: U.uTime,
  }
  const mesh = new T.Mesh(
    new T.SphereGeometry(1, 48, 24),
    new T.ShaderMaterial({
      uniforms,
      vertexShader: vert,
      fragmentShader: frag,
      side: T.BackSide,
      depthWrite: false,
      fog: false,
    }),
  )
  mesh.scale.setScalar(1500)
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  mesh.onBeforeRender = (r, s, cam) => mesh.position.copy(cam.position)
  return { mesh, uniforms, sun }
}

// A tiny scene used to bake an environment map so props pick up the sky's colour.
export function envScene(cfg) {
  const scene = new T.Scene()
  const { mesh } = makeSky({ ...cfg, stars: 0, aurora: 0, moon: 0 })
  mesh.onBeforeRender = () => {}
  mesh.material.uniforms.uSunGlow.value = (cfg.sunGlow ?? 1) * 0.6
  scene.add(mesh)
  return scene
}

// Lit cumulus clouds that drift with the wind and wrap around.
export function makeClouds(geos, cfg) {
  const group = new T.Group()
  const lit = new T.Color(cfg.lit || '#ffffff'),
    shade = new T.Color(cfg.shade || '#9fb4d6'),
    rim = new T.Color(cfg.rim || '#fff3dc')
  const mat = new T.ShaderMaterial({
    uniforms: {
      uLit: { value: lit },
      uShade: { value: shade },
      uRim: { value: rim },
      uSun: { value: new T.Vector3(...(cfg.sunDir || [0.3, 0.6, 0.4])).normalize() },
      uFade: { value: new T.Color(cfg.fade || cfg.horizon || '#ffffff') },
      uOpacity: { value: cfg.opacity ?? 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 color;
      varying vec3 vN; varying vec3 vC; varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vC = color.rgb;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLit, uShade, uRim, uSun, uFade;
      uniform float uOpacity;
      varying vec3 vN; varying vec3 vC; varying vec3 vW;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vW);
        float l = dot(n, uSun) * 0.5 + 0.5;
        vec3 col = mix(uShade, uLit, smoothstep(0.15, 0.85, l));
        col *= mix(vec3(0.82), vec3(1.0), vC.g);
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col += uRim * rim * 0.35;
        float h = clamp((vW.y - 2.0) / 40.0, 0.0, 1.0);
        col = mix(uFade, col, 0.55 + 0.45 * h);
        gl_FragColor = vec4(col, uOpacity);
        #include <colorspace_fragment>
      }`,
    fog: false,
    transparent: (cfg.opacity ?? 1) < 1,
    depthWrite: (cfg.opacity ?? 1) >= 1,
  })
  const flocks = []
  for (const [i, geo] of geos.entries()) {
    const list = []
    for (let k = 0; k < (cfg.count || 7); k++) {
      const z = range(-180, -420)
      const y = (-z) * range(cfg.low ?? 0.035, cfg.high ?? 0.12) + (cfg.lift || 0)
      const s = range(5, 10) * (cfg.scale || 1) * (-z / 300)
      list.push({ p: [range(-1, 1) * -z * 0.7, y, z], s: [s, s * range(0.7, 1), s], r: range(-0.3, 0.3) })
    }
    const mesh = instances(geo, mat, list)
    mesh.frustumCulled = false
    mesh.userData.list = list
    group.add(mesh)
    flocks.push(mesh)
  }
  const dummy = new T.Object3D()
  return {
    group,
    update(dt) {
      const w = U.uWind.value
      for (const mesh of flocks) {
        mesh.userData.list.forEach((it, i) => {
          const z = it.p[2]
          it.p[0] += dt * (0.8 + w.z * 1.6) * Math.sign(w.x || 1) * (cfg.speed ?? 1)
          const lim = -z * 0.85
          if (it.p[0] > lim) it.p[0] = -lim
          if (it.p[0] < -lim) it.p[0] = lim
          dummy.position.set(it.p[0], it.p[1], it.p[2])
          dummy.scale.set(it.s[0], it.s[1], it.s[2])
          dummy.rotation.set(0, it.r, 0)
          dummy.updateMatrix()
          mesh.setMatrixAt(i, dummy.matrix)
        })
        mesh.instanceMatrix.needsUpdate = true
      }
    },
  }
}

// Occasional shooting stars streaking across a night sky.
export function shootingStars(texture) {
  const mat = new T.SpriteMaterial({
    map: texture,
    color: '#fff6e0',
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: false,
  })
  const s = new T.Sprite(mat)
  s.visible = false
  let t = 4,
    from = new T.Vector3(),
    dir = new T.Vector3()
  return {
    object: s,
    update(dt) {
      t -= dt
      if (t < 0) {
        t = range(5, 11)
        from.set(range(-120, 60), range(50, 90), -300)
        dir.set(range(60, 110), -range(15, 35), 0)
        s.userData.age = 0
      }
      const age = (s.userData.age = (s.userData.age ?? 9) + dt)
      s.visible = age < 0.9
      if (!s.visible) return
      s.position.copy(from).addScaledVector(dir, age)
      const k = Math.sin((age / 0.9) * Math.PI)
      s.scale.set(16 * k + 2, 1.2, 1)
      s.material.rotation = Math.atan2(dir.y, dir.x)
      s.material.opacity = k
    },
  }
}

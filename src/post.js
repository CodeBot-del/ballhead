import * as T from 'three'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// The frame in three steps, with one multisampled buffer:
// 1. the scene renders into a half-float MSAA target;
// 2. bloom extracts, blurs and composites the highlights at half resolution and keeps them to itself;
// 3. one pass to the screen adds the bloom, tone maps, converts to sRGB and grades.
// NaN and infinity from the HDR target are scrubbed wherever the scene is read, so one bad pixel can't
// smear a black hole through the bloom.
const scrub = /* glsl */ `
  vec3 scrub(vec4 c) {
    bool bad = c.r != c.r || c.g != c.g || c.b != c.b || c.r > 6e4 || c.g > 6e4 || c.b > 6e4;
    return bad ? vec3(0.0) : min(c.rgb, vec3(64.0));
  }`

// Bloom that stops after compositing its mips: the final pass adds the result, so the full-resolution
// scene target is never blended into (and never resolved) again.
class Bloom extends UnrealBloomPass {
  constructor(...args) {
    super(...args)
    const hp = this.materialHighPassFilter
    hp.fragmentShader = hp.fragmentShader
      .replace('void main() {', scrub + '\nvoid main() {')
      .replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = vec4( scrub( texture2D( tDiffuse, vUv ) ), 1.0 );')
    hp.needsUpdate = true
  }
  draw(renderer, input) {
    renderer.setClearColor(this.clearColor, 0)
    this.highPassUniforms.tDiffuse.value = input
    this.highPassUniforms.luminosityThreshold.value = this.threshold
    this._fsQuad.material = this.materialHighPassFilter
    renderer.setRenderTarget(this.renderTargetBright)
    renderer.clear()
    this._fsQuad.render(renderer)
    let from = this.renderTargetBright
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i]
      this._fsQuad.material = blur
      blur.uniforms.colorTexture.value = from.texture
      blur.uniforms.direction.value = UnrealBloomPass.BlurDirectionX
      renderer.setRenderTarget(this.renderTargetsHorizontal[i])
      renderer.clear()
      this._fsQuad.render(renderer)
      blur.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture
      blur.uniforms.direction.value = UnrealBloomPass.BlurDirectionY
      renderer.setRenderTarget(this.renderTargetsVertical[i])
      renderer.clear()
      this._fsQuad.render(renderer)
      from = this.renderTargetsVertical[i]
    }
    const c = this.compositeMaterial
    this._fsQuad.material = c
    c.uniforms.bloomStrength.value = this.strength
    c.uniforms.bloomRadius.value = this.radius
    c.uniforms.bloomTintColors.value = this.bloomTintColors
    renderer.setRenderTarget(this.renderTargetsHorizontal[0])
    renderer.clear()
    this._fsQuad.render(renderer)
    return this.renderTargetsHorizontal[0].texture
  }
}

// Final grade in display space: saturation, contrast, tint, vignette and a whisper of film grain,
// plus the power-shot punch (a radial zoom blur with a colour split) and flash.
const FinalShader = {
  uniforms: {
    tScene: { value: null },
    tBloom: { value: null },
    uBloom: { value: 1 },
    toneMappingExposure: { value: 1 },
    uSat: { value: 1.1 },
    uContrast: { value: 1.04 },
    uTint: { value: new T.Vector3(1, 1, 1) },
    uVignette: { value: 0.3 },
    uTime: { value: 0 },
    uAspect: { value: 1.7 },
    uPunch: { value: 0 },
    uFlash: { value: 0 },
    uCenter: { value: new T.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */ `
    precision highp float;
    uniform mat4 modelViewMatrix;
    uniform mat4 projectionMatrix;
    attribute vec3 position;
    attribute vec2 uv;
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tScene, tBloom;
    uniform float uBloom, uSat, uContrast, uVignette, uTime, uAspect, uPunch, uFlash;
    uniform vec3 uTint;
    uniform vec2 uCenter;
    varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    ${scrub}
    // HDR scene plus bloom, tone mapped and encoded for display
    vec3 display(vec2 uv) {
      vec3 hdr = scrub(texture2D(tScene, uv)) + uBloom * texture2D(tBloom, uv).rgb;
      return sRGBTransferOETF(vec4(NeutralToneMapping(hdr), 1.0)).rgb;
    }
    void main() {
      vec3 c = display(vUv);
      if (uPunch > 0.002) {
        vec2 dir = vUv - uCenter;
        vec3 acc = c;
        for (int i = 1; i < 10; i++) acc += display(vUv - dir * (float(i) * 0.0075 * uPunch));
        c = acc / 10.0;
        c.r = mix(c.r, display(vUv + dir * 0.009 * uPunch).r, 0.7);
        c.b = mix(c.b, display(vUv - dir * 0.009 * uPunch).b, 0.7);
      }
      c += uFlash;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = (c - 0.5) * uContrast + 0.5;
      c *= uTint;
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      c *= 1.0 - (uVignette + uPunch * 0.35) * smoothstep(0.35 - uPunch * 0.15, 1.25, length(q));
      float g = fract(sin(dot(vUv * 913.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
      c += (g - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
}

export class Post {
  constructor(renderer, samples = 4) {
    this.renderer = renderer
    this.target = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, samples })
    this.bloom = new Bloom(new T.Vector2(256, 256), 0.35, 0.55, 0.9)
    this.final = new T.RawShaderMaterial({ ...FinalShader, uniforms: T.UniformsUtils.clone(FinalShader.uniforms), depthTest: false, depthWrite: false })
    this.grade = { uniforms: this.final.uniforms }
    this.quad = new FullScreenQuad(this.final)
    this.black = new T.DataTexture(new Uint8Array(4), 1, 1)
    this.black.needsUpdate = true
  }
  setSize(w, h) {
    this.target.setSize(w, h)
    this.bloom.setSize(w, h)
  }
  // Fewer samples on slow devices; the target is rebuilt on its next use.
  set samples(n) {
    if (this.target.samples === n) return
    this.target.samples = n
    this.target.dispose()
  }
  get samples() {
    return this.target.samples
  }
  render(scene, cam) {
    const r = this.renderer
    r.setRenderTarget(this.target)
    r.render(scene, cam)
    const clear = r.getClearColor(new T.Color()),
      alpha = r.getClearAlpha(),
      auto = r.autoClear
    r.autoClear = false // every full-screen draw covers its whole target
    const u = this.final.uniforms
    u.tScene.value = this.target.texture
    u.tBloom.value = this.bloom.enabled ? this.bloom.draw(r, this.target.texture) : this.black
    u.uBloom.value = this.bloom.enabled ? 1 : 0
    u.toneMappingExposure.value = r.toneMappingExposure
    r.setRenderTarget(null)
    this.quad.render(r)
    r.autoClear = auto
    r.setClearColor(clear, alpha)
  }
}

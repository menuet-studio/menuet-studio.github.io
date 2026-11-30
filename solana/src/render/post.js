// Chaîne de post-traitement : MSAA 4x (sans flou), occlusion ambiante GTAO, bloom HDR,
// profondeur de champ (mode photo uniquement), tone mapping ACES, étalonnage, SMAA en repli.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uSat: { value: 1.08 }, uContrast: { value: 1.05 }, uVignette: { value: 0.32 },
    uLift: { value: new THREE.Vector3(-0.004, 0.004, 0.012) }, uGain: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
    uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uContrast, uVignette, uTime; uniform vec3 uLift, uGain; uniform vec2 uRes;
    varying vec2 vUv;
    float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = (c - 0.5) * uContrast + 0.5;
      // virage partiel : ombres froides, hautes lumières chaudes
      c += uLift * (1.0 - smoothstep(0.0, 0.6, l));
      c *= mix(vec3(1.0), uGain, smoothstep(0.3, 1.0, l));
      vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
      float v = smoothstep(1.05, 0.25, length(q));
      c *= mix(1.0, v, uVignette);
      // tramage : supprime le banding des dégradés du ciel
      c += (h(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.composer = null;
    this.photo = false;
  }

  build(settings, w, h, pr) {
    if (this.composer) { this.composer.dispose(); this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); }
    const R = this.renderer;
    const samples = R.capabilities.isWebGL2 !== false ? Math.min(settings.msaa, R.capabilities.maxSamples || 4) : 0;
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples });
    const c = new EffectComposer(R, rt);
    c.setPixelRatio(pr);
    c.setSize(w, h);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = null;
    if (settings.ao) {
      const g = new GTAOPass(this.scene, this.camera, w * pr, h * pr);
      g.output = GTAOPass.OUTPUT.Default;
      g.blendIntensity = 0.85;
      g.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.5, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      c.addPass(g);
      this.gtao = g;
    }
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 8, aperture: 0.004, maxblur: 0.008 });
    this.bokeh.enabled = this.photo;
    c.addPass(this.bokeh);
    this.bloom = null;
    if (settings.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w * pr, h * pr), 0.35, 0.55, 0.92);
      c.addPass(this.bloom);
    }
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uRes.value.set(w, h);
    c.addPass(this.grade);
    if (settings.smaa || samples === 0) c.addPass(new SMAAPass(w * pr, h * pr));
    this.composer = c;
    this.size = [w, h, pr];
  }

  setSize(w, h, pr) {
    if (!this.composer) return;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.grade.uniforms.uRes.value.set(w, h);
    this.size = [w, h, pr];
  }

  setPhoto(on, focus) {
    this.photo = on;
    if (this.bokeh) {
      this.bokeh.enabled = on;
      if (focus !== undefined) this.bokeh.uniforms.focus.value = focus;
    }
  }

  render(dt, night) {
    this.grade.uniforms.uTime.value += dt;
    if (this.bloom) {
      this.bloom.strength = 0.28 + night * 0.62;
      this.bloom.threshold = 0.95 - night * 0.25;
      this.bloom.radius = 0.5 + night * 0.15;
    }
    this.grade.uniforms.uSat.value = 1.08 + night * 0.06;
    this.composer.render(dt);
  }
}

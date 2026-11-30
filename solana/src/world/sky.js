// Ciel physique (diffusion Rayleigh/Mie), nuages volumétriques simulés, étoiles, lune,
// cycle jour/nuit, lumière du soleil/lune, éclairage d'ambiance et carte d'environnement (IBL).
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { G } from '../render/patches.js';
import { GLSL_NOISE } from '../util/noise.js';

const OVERLAY_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w;
}`;

const OVERLAY_FS = /* glsl */ `
uniform float uNight;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform float uClouds;
uniform float uCover;
uniform vec3 uCamPos;
varying vec3 vDir;
${GLSL_NOISE}
float fbmC(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * vnoise2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  // nuit : dégradé bleu profond + pollution lumineuse orangée à l'horizon
  float hz = clamp(d.y, 0.0, 1.0);
  vec3 night = mix(vec3(0.05, 0.045, 0.06) * 1.6, vec3(0.004, 0.008, 0.022), pow(hz, 0.45));
  night += vec3(0.11, 0.05, 0.025) * exp(-max(d.y, 0.0) * 14.0) * 0.6;
  col += night * uNight;
  // étoiles (positions fixes, scintillement)
  if (d.y > 0.0 && uNight > 0.01) {
    vec3 p = d * 260.0;
    vec3 c = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash13(c);
    vec3 o = (hash33(c) - 0.5) * 0.6;
    float star = step(0.955, h) * smoothstep(0.11, 0.0, length(f - o));
    float tw = 0.65 + 0.35 * sin(uTime * (2.0 + h * 6.0) + h * 40.0);
    vec3 sc = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), hash13(c + 3.1));
    col += sc * star * tw * 2.2 * uNight * smoothstep(0.0, 0.25, d.y);
    // voie lactée discrète
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.6, 0.74))) * 3.2, 2.0));
    col += vec3(0.05, 0.05, 0.07) * band * fbmC(d.xz * 6.0 + d.y * 3.0) * uNight;
  }
  // lune
  float md = dot(d, uMoonDir);
  float moon = smoothstep(0.99955, 0.99975, md);
  vec2 mp = vec2(dot(d, normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)))), d.y - uMoonDir.y);
  float craters = 0.82 + 0.18 * vnoise2(mp * 900.0);
  col += vec3(1.0, 0.96, 0.88) * moon * 3.0 * craters * smoothstep(-0.05, 0.1, uMoonDir.y);
  col += vec3(0.25, 0.3, 0.42) * pow(max(md, 0.0), 600.0) * 0.6 * uNight;

  // nuages : intersection du rayon avec une couche d'altitude
  if (uClouds > 0.5 && d.y > 0.01) {
    float H = 1300.0;
    float t = (H - uCamPos.y) / d.y;
    vec2 cp = (uCamPos.xz + d.xz * t) * 0.00042 + vec2(uTime * 0.0035, uTime * 0.0012);
    float n = fbmC(cp);
    float cov = uCover;
    float dens = smoothstep(1.0 - cov - 0.1, 1.0 - cov + 0.32, n);
    // épaisseur / éclairage : décalage vers le soleil (auto-ombrage)
    float n2 = fbmC(cp + uSunDir.xz * 0.06);
    float light = clamp(0.55 + (n - n2) * 4.0, 0.0, 1.0);
    float fade = smoothstep(0.01, 0.16, d.y) * (1.0 - smoothstep(9000.0, 30000.0, t));
    dens *= fade;
    float sunUp = smoothstep(-0.12, 0.25, uSunDir.y);
    float forward = pow(max(dot(d, uSunDir), 0.0), 6.0);
    vec3 lit = uSunColor * (0.55 + 1.2 * light + forward * 2.5) * sunUp;
    vec3 amb = uSkyAmb * (0.7 + 0.3 * light);
    vec3 cnight = vec3(0.035, 0.04, 0.055) + vec3(0.09, 0.05, 0.03) * (1.0 - light) * 0.8; // dessous éclairé par la ville
    vec3 cc = mix(lit + amb, cnight, uNight);
    col = mix(col, cc, dens);
    alpha = dens;
  }
  gl_FragColor = vec4(col, alpha);
}`;

export class SkySystem {
  constructor(renderer, scene, settings) {
    this.renderer = renderer;
    this.scene = scene;
    this.settings = settings;
    this.hour = 18.9;
    this.speed = 1 / 60; // heures par seconde (1 min de jeu = 1 s)
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    G.uSunDir.value = this.sunDir;

    this.sky = new Sky();
    this.sky.scale.setScalar(10000);
    this.sky.renderOrder = -10;
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.5; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.86;
    scene.add(this.sky);

    this.overlayUniforms = {
      uNight: G.uNight, uTime: G.uTime, uSunDir: { value: this.sunDir }, uMoonDir: { value: this.moonDir },
      uSunColor: { value: new THREE.Color() }, uSkyAmb: { value: new THREE.Color() },
      uClouds: { value: settings.clouds ? 1 : 0 }, uCover: { value: 0.42 }, uCamPos: { value: new THREE.Vector3() },
    };
    const overlayMat = new THREE.ShaderMaterial({
      vertexShader: OVERLAY_VS, fragmentShader: OVERLAY_FS, uniforms: this.overlayUniforms,
      side: THREE.BackSide, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.overlay = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), overlayMat);
    this.overlay.renderOrder = -9;
    this.overlay.frustumCulled = false;
    scene.add(this.overlay);

    // Scène dédiée à la capture de l'environnement (reflets du ciel sur toute la ville)
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    this.envSky.material = this.sky.material;
    this.envScene.add(this.envSky);
    this.envOverlay = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), overlayMat);
    this.envScene.add(this.envOverlay);
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(900, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x202024 }));
    this.envGround.position.y = -30;
    this.envScene.add(this.envGround);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvHour = -99;

    // Lumières
    this.key = new THREE.DirectionalLight(0xffffff, 3);
    this.key.castShadow = settings.shadows;
    scene.add(this.key);
    scene.add(this.key.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b5a48, 0.4);
    scene.add(this.hemi);
    this.configureShadows(settings);

    this.fog = new THREE.FogExp2(0xbfd0e0, 0.00042);
    scene.fog = this.fog;
    this.exposure = 0.6;
    this.night = 0;
  }

  configureShadows(s) {
    const L = this.key;
    L.castShadow = s.shadows;
    L.shadow.mapSize.set(s.shadowMap, s.shadowMap);
    const r = s.shadowRange;
    const c = L.shadow.camera;
    c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = 1400;
    c.updateProjectionMatrix();
    L.shadow.bias = -0.00012;
    L.shadow.normalBias = 0.035 * (r / 160);
    L.shadow.radius = s.shadowSoft ? 3 : 1;
    if (L.shadow.map) { L.shadow.map.dispose(); L.shadow.map = null; }
  }

  computeDirs() {
    // le soleil se lève sur l'océan (est, +x) et se couche derrière la ville (ouest)
    const th = ((this.hour - 6.4) / 13.2) * Math.PI;
    const tilt = 0.42;
    this.sunDir.set(Math.cos(th), Math.sin(th) * Math.cos(tilt), Math.sin(th) * Math.sin(tilt)).normalize();
    const mth = th + Math.PI * 0.94;
    this.moonDir.set(Math.cos(mth) * 0.9, Math.sin(mth) * 0.8 + 0.12, -0.35).normalize();
  }

  update(dt, focus, camera) {
    this.hour = (this.hour + dt * this.speed + 24) % 24;
    this.computeDirs();
    const sy = this.sunDir.y;
    const day = smooth(-0.06, 0.14, sy);
    const night = 1 - smooth(-0.13, 0.03, sy);
    this.night = night;
    G.uNight.value = night;
    G.uLampI.value = this.settings.lampLights ? 1 - smooth(-0.07, 0.06, sy) : 0;

    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    // atmosphère plus dense au coucher (couleurs plus intenses)
    const golden = 1 - smooth(0.0, 0.35, Math.abs(sy));
    u.turbidity.value = 3.2 + golden * 5.5;
    u.rayleigh.value = 1.2 + golden * 1.9;
    u.mieCoefficient.value = 0.003 + golden * 0.004;

    // couleur du soleil (température selon l'élévation)
    const sunCol = new THREE.Color().setRGB(1, 0.42 + 0.56 * smooth(-0.02, 0.45, sy), 0.18 + 0.75 * smooth(0.0, 0.6, sy));
    const ov = this.overlayUniforms;
    ov.uSunColor.value.copy(sunCol).multiplyScalar(0.5 + 0.5 * day);
    ov.uSkyAmb.value.setRGB(0.32, 0.4, 0.52).multiplyScalar(0.25 + 0.75 * day).lerp(new THREE.Color(0.45, 0.3, 0.32), golden * 0.5);
    ov.uCamPos.value.copy(camera.position);

    // lumière principale : soleil le jour, lune la nuit (ombres conservées)
    const L = this.key;
    let dir, col, inten;
    if (sy > -0.04) { dir = this.sunDir; col = sunCol; inten = 3.4 * smooth(-0.04, 0.12, sy); }
    else { dir = this.moonDir; col = new THREE.Color(0.55, 0.66, 1.0); inten = 0.32 * smooth(-0.04, -0.15, sy) * smooth(0.0, 0.2, this.moonDir.y); }
    L.color.copy(col);
    L.intensity = inten;
    // ombres stables : la caméra d'ombre suit le joueur par pas de texel
    const r = this.settings.shadowRange;
    const texel = (2 * r) / this.settings.shadowMap;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    L.target.position.set(fx, 0, fz);
    L.position.set(fx + dir.x * 600, dir.y * 600, fz + dir.z * 600);
    L.target.updateMatrixWorld();

    // ambiance
    this.hemi.color.setRGB(0.55, 0.68, 0.9).lerp(new THREE.Color(0.9, 0.62, 0.5), golden * 0.6).multiplyScalar(0.25 + 0.55 * day);
    this.hemi.groundColor.setRGB(0.42, 0.34, 0.26).multiplyScalar(0.3 + 0.7 * day);
    this.hemi.intensity = 0.55 * day + 0.9 * night * 0.35;
    if (night > 0.5) { this.hemi.color.setRGB(0.12, 0.15, 0.26); this.hemi.groundColor.setRGB(0.22, 0.14, 0.08); }
    this.scene.environmentIntensity = 0.35 + 0.65 * day;

    // brouillard : couleur de l'horizon
    const fogDay = new THREE.Color(0.68, 0.76, 0.86);
    const fogGold = new THREE.Color(0.95, 0.62, 0.42);
    const fogNight = new THREE.Color(0.035, 0.035, 0.05);
    const fc = fogDay.clone().lerp(fogGold, golden * 0.75 * day + golden * 0.4 * (1 - day) * (1 - night));
    fc.lerp(fogNight, night);
    this.fog.color.copy(fc);
    this.fog.density = (0.00034 + golden * 0.00016 + night * 0.00012) * this.settings.fog;

    // exposition automatique (adaptation de l'œil)
    this.exposure = 0.5 + 0.12 * golden + night * 0.55;

    // carte d'environnement (reflets) : régénérée quand le ciel change
    if (Math.abs(this.hour - this.lastEnvHour) > 0.05 || this.forceEnv) {
      this.forceEnv = false;
      this.lastEnvHour = this.hour;
      this.updateEnv();
    }
  }

  updateEnv() {
    this.envOverlay.material.uniforms.uCamPos.value.set(0, 0, 0);
    const keep = this.overlayUniforms.uCamPos.value.clone();
    this.overlayUniforms.uCamPos.value.set(0, 0, 0);
    this.envGround.material.color.setRGB(0.13, 0.12, 0.11).multiplyScalar(0.15 + 0.85 * smooth(-0.06, 0.2, this.sunDir.y));
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.5, 3000);
    this.overlayUniforms.uCamPos.value.copy(keep);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

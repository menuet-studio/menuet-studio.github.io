// Océan : vagues de Gerstner animées (déplacement réel des sommets), normales fines,
// couleur selon la profondeur, écume du rivage, transparence au-dessus du sable, reflets IBL.
import * as THREE from 'three';
import { SEA_Y, BEACH_X0 } from './layout.js';
import { G, patch } from '../render/patches.js';
import { GLSL_NOISE } from '../util/noise.js';

export function buildOcean(T, segments) {
  const size = 9000;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  // densifie le centre (près de la caméra) : répartition non linéaire des sommets
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (size / 2), z = p.getZ(i) / (size / 2);
    const f = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2.2) * (size / 2);
    p.setXYZ(i, f(x), 0, f(z));
  }
  geo.computeBoundingSphere();
  geo.boundingSphere.radius = size;

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x0b3d52, roughness: 0.06, metalness: 0, transparent: true, opacity: 1,
    ior: 1.333, specularIntensity: 1, envMapIntensity: 1.1, depthWrite: true,
  });
  const uni = {
    uTime: G.uTime, uNight: G.uNight, uSunDir: G.uSunDir,
    uWaterNormal: { value: T.waterNormal },
    uShallow: { value: new THREE.Color(0x19a7a0) }, uDeep: { value: new THREE.Color(0x03243a) },
  };
  patch(mat, 'ocean', (sh) => {
    Object.assign(sh.uniforms, uni);
    const common = /* glsl */ `
      uniform float uTime;
      varying vec3 vOWorld;
      varying vec3 vOWNormal;
      varying float vCrest;
      float seabed(vec2 p) {
        if (p.x < ${BEACH_X0.toFixed(1)}) return ${(SEA_Y - 9).toFixed(2)};
        float xs = 532.0 + 13.0 * sin(p.y * 0.0105) + 6.0 * sin(p.y * 0.027 + 1.3);
        float x0 = ${(BEACH_X0 + 4).toFixed(1)};
        float top = 0.14;
        if (p.x < xs) { float t = clamp((p.x - x0) / (xs - x0), 0.0, 1.0); return top - (top - (${SEA_Y.toFixed(3)})) * pow(t, 1.25); }
        float dx = p.x - xs;
        return max(${(SEA_Y - 9).toFixed(2)}, ${SEA_Y.toFixed(3)} - dx * 0.05 - 0.0006 * dx * dx);
      }
    `;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
      ${common}
      vec3 gerstner(vec4 w, vec2 p, float damp, inout vec3 tg, inout vec3 bn) {
        float k = 6.28318 / w.w;
        float c = sqrt(9.8 / k);
        vec2 d = normalize(w.xy);
        float f = k * (dot(d, p) - c * uTime);
        float st = w.z * damp;
        float a = st / k;
        tg += vec3(-d.x * d.x * st * sin(f), d.x * st * cos(f), -d.x * d.y * st * sin(f));
        bn += vec3(-d.x * d.y * st * sin(f), d.y * st * cos(f), -d.y * d.y * st * sin(f));
        return vec3(d.x * a * cos(f), a * sin(f), d.y * a * cos(f));
      }`)
      .replace('#include <beginnormal_vertex>', `
        vec3 owp = (modelMatrix * vec4(position, 1.0)).xyz;
        float depth0 = ${SEA_Y.toFixed(3)} - seabed(owp.xz);
        float damp = smoothstep(0.2, 7.0, depth0) * 0.85 + 0.15 * smoothstep(0.0, 1.0, depth0);
        float far = 1.0 - smoothstep(1500.0, 4000.0, length(owp.xz - cameraPosition.xz));
        vec3 tg = vec3(1.0, 0.0, 0.0), bn = vec3(0.0, 0.0, 1.0);
        vec3 disp = vec3(0.0);
        disp += gerstner(vec4(-1.0, 0.25, 0.09, 62.0), owp.xz, damp, tg, bn);
        disp += gerstner(vec4(-0.8, -0.5, 0.09, 31.0), owp.xz, damp, tg, bn);
        disp += gerstner(vec4(-0.6, 0.9, 0.10, 17.0), owp.xz, damp * far, tg, bn);
        disp += gerstner(vec4(-1.0, -0.1, 0.08, 9.5), owp.xz, damp * far, tg, bn);
        disp += gerstner(vec4(0.3, -1.0, 0.06, 5.3), owp.xz, damp * far, tg, bn);
        // aucune vague sous la ville (l'eau reste sous le sol)
        float land = step(owp.x, ${BEACH_X0.toFixed(1)}) * step(-660.0, owp.x) * step(-660.0, owp.z) * step(owp.z, 660.0);
        disp *= 1.0 - land;
        disp.y -= land * 4.0;
        vec3 objectNormal = normalize(cross(bn, tg));
        vCrest = disp.y;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif
      `)
      .replace('#include <begin_vertex>', `vec3 transformed = position + disp;
        vOWorld = owp + disp;
        vOWNormal = objectNormal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
      ${common}
      ${GLSL_NOISE}
      uniform float uNight;
      uniform vec3 uSunDir;
      uniform sampler2D uWaterNormal;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float depth = ${SEA_Y.toFixed(3)} - seabed(vOWorld.xz);
        float camDist = length(vOWorld - cameraPosition);
        vec3 waterCol = mix(uShallow, uDeep, smoothstep(0.0, 9.0, depth));
        // écume : ligne de rivage + rouleaux qui avancent vers la plage + crêtes
        float n = vnoise2(vOWorld.xz * 0.35 + uTime * 0.2) * 0.6 + vnoise2(vOWorld.xz * 1.3 - uTime * 0.3) * 0.4;
        float shore = 1.0 - smoothstep(0.0, 0.35 + n * 0.25, depth);
        float bands = smoothstep(0.78, 0.98, sin(depth * 3.2 + uTime * 1.7 + n * 2.5)) * (1.0 - smoothstep(0.2, 2.6, depth)) * step(0.0, depth);
        float crest = smoothstep(0.55, 1.1, vCrest + n * 0.25) * 0.5;
        float foam = clamp(shore + bands * 0.8 + crest * smoothstep(3.0, 8.0, depth), 0.0, 1.0) * smoothstep(0.35, 0.75, n + 0.2);
        diffuseColor.rgb = mix(waterCol, vec3(0.92, 0.95, 0.96), foam);
        diffuseColor.a = mix(0.45, 0.98, smoothstep(0.0, 4.5, depth)) + foam * 0.5;
        diffuseColor.a = clamp(diffuseColor.a, 0.0, 1.0);
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float fadeD = 1.0 - smoothstep(60.0, 900.0, camDist);
          vec2 uvA = vOWorld.xz / 21.0 + vec2(0.018, 0.011) * uTime;
          vec2 uvB = vOWorld.xz / 8.5 + vec2(-0.03, 0.022) * uTime;
          vec3 nA = texture2D(uWaterNormal, uvA).xyz * 2.0 - 1.0;
          vec3 nB = texture2D(uWaterNormal, uvB).xyz * 2.0 - 1.0;
          vec2 pert = (nA.xy * 0.55 + nB.xy * 0.45) * (0.35 + 0.65 * fadeD);
          vec3 wn = normalize(vOWNormal + vec3(pert.x, 0.0, pert.y) * 0.9);
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.6, foam);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // diffusion sous-surface : lumière du soleil traversant les vagues
          vec3 vdir = normalize(vOWorld - cameraPosition);
          float sss = pow(max(dot(vdir, uSunDir), 0.0), 3.0) * smoothstep(-0.2, 1.0, vCrest) * max(uSunDir.y, 0.0);
          totalEmissiveRadiance += vec3(0.05, 0.42, 0.38) * sss * 0.9 * (1.0 - uNight);
          totalEmissiveRadiance += waterCol * 0.04 * (1.0 - uNight);
        }`);
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA_Y;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.name = 'ocean';
  return {
    mesh,
    update(camera) {
      // suit la caméra par pas fixes : les vagues sont calculées en coordonnées monde, aucune « nage » des sommets
      const st = 24;
      mesh.position.x = Math.round(camera.position.x / st) * st;
      mesh.position.z = Math.round(camera.position.z / st) * st;
    },
  };
}

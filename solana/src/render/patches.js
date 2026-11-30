// Injections GLSL dans les matériaux standards de three.js
import { XS, ZS, LAMP_OFF, LAMP_H, LAMP_STEP } from '../world/layout.js';
import { GLSL_NOISE } from '../util/noise.js';

// Uniformes globaux partagés par tous les matériaux patchés
export const G = {
  uNight: { value: 0 },     // 0 = jour, 1 = nuit
  uLampI: { value: 0 },     // intensité des lampadaires
  uTime: { value: 0 },
  uSunDir: { value: null },
  uLampOn: { value: 1 },
};

export function patch(material, key, fn) {
  const list = material.userData.patches || (material.userData.patches = []);
  list.push({ key, fn });
  material.onBeforeCompile = (shader) => {
    for (const p of list) p.fn(shader);
  };
  material.customProgramCacheKey = () => list.map((p) => p.key).join('|');
  material.needsUpdate = true;
  return material;
}

const f1 = (v) => { const t = Number(v).toFixed(6).replace(/0+$/, ''); return t.endsWith('.') ? t + '0' : t; };

// Éclairage public calculé par pixel : les lampadaires de la grille éclairent
// réellement le sol, les façades et les carrosseries (BRDF physique + cartes de normales).
const LAMP_GLSL = /* glsl */ `
#define LXMIN ${f1(XS[0])}
#define LXMAX ${f1(XS[XS.length - 1])}
#define LZMIN ${f1(ZS[0])}
#define LZMAX ${f1(ZS[ZS.length - 1])}
#define LNX ${f1(XS.length)}
#define LNZ ${f1(ZS.length)}
#define LSTEP ${f1(XS[1] - XS[0])}
#define LOFF ${f1(LAMP_OFF)}
#define LH ${f1(LAMP_H - 0.3)}
#define LSP ${f1(LAMP_STEP)}
#define LRANGE 26.0
uniform float uLampI;
varying vec3 vLampWP;
`;

export function lampLighting(material, { strength = 1 } = {}) {
  return patch(material, 'lamp' + strength, (shader) => {
    shader.uniforms.uLampI = G.uLampI;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampWP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 lw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            lw = instanceMatrix * lw;
          #endif
          vLampWP = (modelMatrix * lw).xyz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + LAMP_GLSL)
      .replace('#include <lights_fragment_end>', `
      #if defined( RE_Direct )
      if (uLampI > 0.001) {
        vec3 wp = vLampWP;
        float camD = length(wp - cameraPosition);
        if (camD < 560.0) {
          float fade = (1.0 - smoothstep(380.0, 560.0, camD)) * uLampI * ${f1(strength)};
          float rx = LXMIN + clamp(floor((wp.x - LXMIN) / LSTEP + 0.5), 0.0, LNX - 1.0) * LSTEP;
          float rz = LZMIN + clamp(floor((wp.z - LZMIN) / LSTEP + 0.5), 0.0, LNZ - 1.0) * LSTEP;
          float kz = floor((wp.z - LSP * 0.5) / LSP);
          float kx = floor((wp.x - LSP * 0.5) / LSP);
          for (int s = 0; s < 2; s++) {
            float sd = s == 0 ? -1.0 : 1.0;
            for (int k = 0; k < 2; k++) {
              for (int a = 0; a < 2; a++) {
                vec3 lp = a == 0
                  ? vec3(rx + sd * LOFF, LH, (kz + float(k)) * LSP + LSP * 0.5)
                  : vec3((kx + float(k)) * LSP + LSP * 0.5, LH, rz + sd * LOFF);
                float inside = a == 0 ? step(LZMIN - 1.0, lp.z) * step(lp.z, LZMAX + 1.0)
                                      : step(LXMIN - 1.0, lp.x) * step(lp.x, LXMAX + 1.0);
                vec3 Lw = lp - wp;
                float d = length(Lw);
                float att = pow(clamp(1.0 - pow(d / LRANGE, 4.0), 0.0, 1.0), 2.0) / (d * d * 0.05 + 1.0);
                float spot = smoothstep(0.05, 0.75, Lw.y / max(d, 0.001));
                float w = att * spot * inside * fade;
                if (w > 0.0005) {
                  directLight.direction = normalize((viewMatrix * vec4(Lw, 0.0)).xyz);
                  directLight.color = vec3(1.0, 0.74, 0.46) * (w * 5.0);
                  directLight.visible = true;
                  RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
                }
              }
            }
          }
        }
      }
      #endif
      #include <lights_fragment_end>`);
  });
}

// Macro-variation au monde (évite la répétition visible des textures au sol)
export function macroVariation(material, { scale = 0.013, amount = 0.25, roughAmt = 0.25 } = {}) {
  return patch(material, 'macro' + scale + '_' + amount + '_' + roughAmt, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroWP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 mw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mw = instanceMatrix * mw;
          #endif
          vMacroWP = (modelMatrix * mw).xyz; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroWP;\n' + (shader.fragmentShader.includes('float hash12') ? '' : GLSL_NOISE))
      .replace('#include <map_fragment>', `#include <map_fragment>
        float macroN = vnoise2(vMacroWP.xz * ${f1(scale)}) * 0.6 + vnoise2(vMacroWP.xz * ${f1(scale * 4.1)}) * 0.4;
        diffuseColor.rgb *= 1.0 - ${f1(amount)} + ${f1(amount * 2)} * macroN;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (1.0 - ${f1(roughAmt)} + ${f1(roughAmt * 2)} * vnoise2(vMacroWP.xz * ${f1(scale * 2.3)} + 17.0)), 0.04, 1.0);`);
  });
}

// Fenêtres éclairées procédurales (chaque fenêtre a son propre état/couleur la nuit)
export function litWindows(material, { nx, ny, litMin = 0.2, litMax = 0.7, emi = 2.2, dayLit = 0.0 } = {}) {
  return patch(material, `win${nx}x${ny}_${litMin}_${litMax}_${emi}_${dayLit}`, (shader) => {
    shader.uniforms.uNight = G.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeed;\nvarying float vSeed;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSeed = aSeed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vSeed;\n' + (shader.fragmentShader.includes('float hash12') ? '' : GLSL_NOISE))
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec4 orm = texture2D(roughnessMap, vRoughnessMapUv);
        float wmask = smoothstep(0.35, 0.65, orm.r);
        vec2 wuv = vMapUv * vec2(${f1(nx)}, ${f1(ny)});
        vec2 cell = floor(wuv);
        vec2 fw = fract(wuv);
        float h1 = hash12(cell + vSeed * 91.7);
        float h2 = hash12(cell.yx * 1.37 + vSeed * 13.1 + 7.0);
        float h3 = hash12(cell * 0.73 + vSeed * 3.3 + 19.0);
        float h4 = hash12(vec2(cell.y, vSeed * 5.1));
        float litFrac = mix(${f1(litMin)}, ${f1(litMax)}, fract(vSeed * 7.13));
        float lit = step(h1, litFrac) * smoothstep(h1 * 0.5, h1 * 0.5 + 0.35, max(uNight, ${f1(dayLit)}));
        // étages entiers de bureaux allumés
        lit = max(lit, step(0.93, h4) * step(0.3, uNight));
        vec3 warm = vec3(1.0, 0.66, 0.36), neutral = vec3(1.0, 0.86, 0.68), cool = vec3(0.72, 0.84, 1.0), tv = vec3(0.55, 0.7, 1.0);
        vec3 wc = h2 < 0.5 ? warm : (h2 < 0.8 ? neutral : (h2 < 0.95 ? cool : tv));
        float ceilGrad = mix(0.55, 1.15, smoothstep(0.0, 0.9, fw.y));
        float blinds = h3 > 0.72 ? (0.55 + 0.45 * step(0.45, fract(fw.y * 18.0))) : 1.0;
        float inten = (0.35 + 1.1 * h3 * h3) * ceilGrad * blinds;
        float night = max(uNight, ${f1(dayLit)});
        totalEmissiveRadiance += wmask * lit * wc * inten * night * ${f1(emi)};
        // vitres non éclairées : intérieurs sombres (diminue la réflexion diffuse)
      }`);
  });
}

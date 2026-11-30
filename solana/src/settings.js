// Préréglages graphiques et persistance des réglages.
export const PRESETS = {
  ultra: {
    label: 'ULTRA', texSize: 2048, shadows: true, shadowMap: 4096, shadowRange: 220, shadowSoft: true,
    msaa: 4, smaa: false, bloom: true, ao: true, carReflections: true, cubeSize: 256, cubeEvery: 2,
    traffic: 110, parked: 220, peds: 170, palms: 1, trees: 1, clouds: true, oceanSeg: 420, lampLights: true,
    maxPixelRatio: 2, fog: 1,
  },
  high: {
    label: 'HIGH', texSize: 2048, shadows: true, shadowMap: 2048, shadowRange: 170, shadowSoft: true,
    msaa: 4, smaa: false, bloom: true, ao: false, carReflections: true, cubeSize: 128, cubeEvery: 5,
    traffic: 90, parked: 170, peds: 130, palms: 1, trees: 0.85, clouds: true, oceanSeg: 320, lampLights: true,
    maxPixelRatio: 2, fog: 1,
  },
  medium: {
    label: 'MEDIUM', texSize: 1024, shadows: true, shadowMap: 1024, shadowRange: 120, shadowSoft: false,
    msaa: 2, smaa: false, bloom: true, ao: false, carReflections: false, cubeSize: 64, cubeEvery: 10,
    traffic: 60, parked: 110, peds: 80, palms: 0.7, trees: 0.6, clouds: true, oceanSeg: 220, lampLights: true,
    maxPixelRatio: 1.5, fog: 1,
  },
  low: {
    label: 'LOW', texSize: 512, shadows: false, shadowMap: 512, shadowRange: 90, shadowSoft: false,
    msaa: 0, smaa: true, bloom: false, ao: false, carReflections: false, cubeSize: 32, cubeEvery: 30,
    traffic: 32, parked: 60, peds: 40, palms: 0.45, trees: 0.4, clouds: false, oceanSeg: 140, lampLights: false,
    maxPixelRatio: 1, fog: 1,
  },
};

// Résolutions : 'native' = densité de l'écran, 'auto' = dynamique (vise 60 i/s), sinon hauteur cible.
export const RESOLUTIONS = [
  ['auto', 'Dynamique (60 i/s)'],
  ['native', 'Native (Retina)'],
  ['2160', '4K · 2160p'],
  ['1440', '1440p'],
  ['1080', '1080p'],
  ['720', '720p'],
];

const KEY = 'solana-bay-settings-v2';

export function detectPreset(renderer) {
  let gpu = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch (e) { /* ignore */ }
  gpu = String(gpu || '');
  const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform) && screen.width < 1100);
  let preset = 'medium';
  if (/Apple M\d (Max|Ultra)|Apple M[3-9]|RTX|Radeon RX|Radeon Pro/i.test(gpu)) preset = 'ultra';
  else if (/Apple M\d|Apple GPU|Apple/i.test(gpu)) preset = 'high';
  else if (/SwiftShader|llvmpipe|Software/i.test(gpu)) preset = 'low';
  else if (/Intel/i.test(gpu)) preset = 'medium';
  if (mobile) preset = /Apple/.test(gpu) ? 'medium' : 'low';
  return { preset, gpu };
}

export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && PRESETS[s.preset]) return s;
  } catch (e) { /* stockage indisponible */ }
  return null;
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}

export function makeSettings(preset, extra = {}) {
  return { preset, resolution: 'auto', showFps: true, ...PRESETS[preset], ...extra };
}

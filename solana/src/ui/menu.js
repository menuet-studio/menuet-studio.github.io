// Menu des réglages graphiques (préréglages ULTRA/HIGH/MEDIUM/LOW + options fines).
import { PRESETS, RESOLUTIONS, makeSettings } from '../settings.js';

const $ = (id) => document.getElementById(id);

export function buildMenu(ctx) {
  const presetsEl = $('presets'), opts = $('opts');
  const desc = { ultra: 'Ombres 4K, GTAO, reflets', high: 'Très belle qualité', medium: 'Équilibre', low: 'Performances' };
  presetsEl.innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button data-p="${k}">${p.label}<small>${desc[k]}</small></button>`).join('');
  presetsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    const s = ctx.settings;
    ctx.apply(makeSettings(b.dataset.p, { resolution: s.resolution, showFps: s.showFps }), { preset: true });
    refresh();
  });
  $('autoBtn').addEventListener('click', () => {
    const s = ctx.settings;
    ctx.apply(makeSettings(ctx.detected.preset, { resolution: 'auto', showFps: s.showFps }), { preset: true });
    refresh();
  });
  $('resumeBtn').addEventListener('click', () => ctx.resume());
  $('fullBtn').addEventListener('click', () => {
    const el = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
  });
  $('gpuLine').textContent = `GPU détecté : ${ctx.detected.gpu || 'inconnu'} · recommandé : ${PRESETS[ctx.detected.preset].label}`;

  const fields = [
    { key: 'resolution', label: 'Résolution de rendu', type: 'select', options: RESOLUTIONS, wide: true },
    { key: 'aa', label: 'Anticrénelage', type: 'select', options: [['msaa4', 'MSAA 4×'], ['msaa2', 'MSAA 2×'], ['smaa', 'SMAA (léger)']],
      get: (s) => (s.msaa >= 4 ? 'msaa4' : s.msaa >= 2 ? 'msaa2' : 'smaa'),
      set: (s, v) => ({ ...s, msaa: v === 'msaa4' ? 4 : v === 'msaa2' ? 2 : 0, smaa: v === 'smaa' }) },
    { key: 'shadows', label: 'Ombres dynamiques', type: 'bool' },
    { key: 'shadowMap', label: 'Définition des ombres', type: 'select', options: [[512, '512'], [1024, '1024'], [2048, '2048'], [4096, '4096']], num: true },
    { key: 'ao', label: 'Occlusion ambiante (GTAO)', type: 'bool' },
    { key: 'bloom', label: 'Bloom HDR', type: 'bool' },
    { key: 'carReflections', label: 'Reflets dynamiques carrosserie', type: 'bool' },
    { key: 'clouds', label: 'Nuages', type: 'bool' },
    { key: 'lampLights', label: 'Éclairage public par pixel', type: 'bool' },
    { key: 'showFps', label: 'Compteur FPS', type: 'bool' },
    { key: 'hour', label: 'Heure', type: 'range', min: 0, max: 24, step: 0.1, wide: true, get: () => ctx.sky.hour, set: (s, v) => { ctx.sky.hour = v; ctx.sky.forceEnv = true; return null; } },
    { key: 'timeSpeed', label: 'Écoulement du temps', type: 'select', options: [['0', 'Figé'], ['1', 'Normal (1 min/s)'], ['10', '×10'], ['30', '×30']],
      get: () => String(Math.round(ctx.sky.speed * 60)), set: (s, v) => { ctx.sky.speed = Number(v) / 60; return null; } },
  ];

  opts.innerHTML = fields.map((f) => {
    const id = `opt-${f.key}`;
    let ctrl;
    if (f.type === 'bool') ctrl = `<label class="switch"><input type="checkbox" id="${id}"><span></span></label>`;
    else if (f.type === 'select') ctrl = `<select id="${id}">${f.options.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
    else ctrl = `<input type="range" id="${id}" min="${f.min}" max="${f.max}" step="${f.step}"><output id="${id}-o"></output>`;
    return `<div class="field${f.wide ? ' wide' : ''}"><label for="${id}">${f.label}</label>${ctrl}</div>`;
  }).join('');

  for (const f of fields) {
    const el = $(`opt-${f.key}`);
    el.addEventListener(f.type === 'range' ? 'input' : 'change', () => {
      const s = ctx.settings;
      let v = f.type === 'bool' ? el.checked : el.value;
      if (f.num) v = Number(v);
      if (f.type === 'range') { v = Number(v); $(`opt-${f.key}-o`).textContent = fmtHour(v); }
      let next = f.set ? f.set(s, v) : { ...s, [f.key]: v };
      if (next) ctx.apply(next);
      refresh();
    });
  }

  function refresh() {
    const s = ctx.settings;
    presetsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.p === s.preset));
    for (const f of fields) {
      const el = $(`opt-${f.key}`);
      const v = f.get ? f.get(s) : s[f.key];
      if (f.type === 'bool') el.checked = !!v;
      else el.value = String(v);
      if (f.type === 'range') $(`opt-${f.key}-o`).textContent = fmtHour(v);
    }
  }
  refresh();
  return { refresh };
}

function fmtHour(v) { const h = Math.floor(v) % 24, m = Math.floor((v - Math.floor(v)) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }

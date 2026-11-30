// Génération procédurale de toutes les textures (albédo, normales, rugosité/métal).
import * as THREE from 'three';
import { canvas, toTexture, normalFromHeight, heightFromCanvas, noiseLayer, tick, radialTexture } from '../util/tex.js';
import { hash2, rng, fbmField, sampleField } from '../util/noise.js';

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// Remplit un canvas pixel par pixel. fn(x, y, out) écrit out[0..3]
function fillPixels(size, fn, h = size) {
  const c = canvas(size, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, h);
  const d = img.data;
  const o = [0, 0, 0, 255];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < size; x++) {
      o[3] = 255;
      fn(x, y, o);
      const i = (y * size + x) * 4;
      d[i] = clamp255(o[0]); d[i + 1] = clamp255(o[1]); d[i + 2] = clamp255(o[2]); d[i + 3] = clamp255(o[3]);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function heightField(size, fn) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fn(x, y);
  return h;
}

// ---------------------------------------------------------------- Sol
export async function groundTextures(S) {
  const out = {};
  const n1 = noiseLayer(S, 8, 5, 11), n2 = noiseLayer(S, 32, 4, 23), n3 = noiseLayer(S, 4, 3, 5);

  // Asphalte : granulats, taches, fissures, zones lissées par l'usure
  const crack = canvas(S); {
    const ctx = crack.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
    const r = rng(77);
    ctx.strokeStyle = '#000'; ctx.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      let x = r() * S, y = r() * S, a = r() * Math.PI * 2;
      ctx.lineWidth = Math.max(1, S / 900);
      ctx.beginPath(); ctx.moveTo(x, y);
      const steps = 20 + r() * 60;
      for (let i = 0; i < steps; i++) {
        a += (r() - 0.5) * 0.9; x += Math.cos(a) * S / 120; y += Math.sin(a) * S / 120;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const crackH = heightFromCanvas(crack);
  const aH = heightField(S, (x, y) => {
    const u = x / S, v = y / S;
    const g = hash2(x, y, 3);
    const big = g > 0.82 ? (g - 0.82) * 3.5 : 0;
    return n2.at(u, v) * 0.25 + big + (crackH[y * S + x] - 1) * 0.8 + hash2(x >> 1, y >> 1, 9) * 0.25;
  });
  out.asphaltMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const g = hash2(x, y, 3);
    const base = 48 + (n1.at(u, v) - 0.5) * 30 + (n2.at(u, v) - 0.5) * 18;
    const stone = g > 0.86 ? (g - 0.86) * 420 : (g < 0.06 ? -14 : 0);
    const cr = crackH[y * S + x] < 0.5 ? -22 : 0;
    const tar = n3.at(u * 3, v * 3) > 0.72 ? -10 : 0;
    const val = base + stone + cr + tar;
    o[0] = val; o[1] = val; o[2] = val * 1.03 + 1;
  }));
  out.asphaltNormal = normalFromHeight(aH, S, S, S / 300);
  out.asphaltORM = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const wear = n1.at(u * 0.5 + 0.3, v * 0.5) ;
    let r = 0.92 - Math.max(0, wear - 0.55) * 1.6 + (hash2(x, y, 3) > 0.86 ? -0.25 : 0);
    o[0] = 255; o[1] = Math.max(0.3, r) * 255; o[2] = 0;
  }), { srgb: false });
  await tick();

  // Dalles de trottoir (1,5 m), joints, variations par dalle, taches
  const slab = 1.5, tileM = 6, per = tileM / slab;
  const pH = heightField(S, (x, y) => {
    const fx = (x / S) * per, fy = (y / S) * per;
    const jx = Math.min(fx % 1, 1 - (fx % 1)), jy = Math.min(fy % 1, 1 - (fy % 1));
    const j = Math.min(jx, jy) * slab;
    const joint = j < 0.012 ? 0 : j < 0.03 ? (j - 0.012) / 0.018 : 1;
    return joint * 0.9 + hash2(x, y, 12) * 0.12 + n2.at(x / S, y / S) * 0.1;
  });
  out.paveMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const fx = u * per, fy = v * per;
    const id = hash2(Math.floor(fx), Math.floor(fy), 41);
    const h = pH[y * S + x];
    const base = 162 + (id - 0.5) * 22 + (n1.at(u, v) - 0.5) * 30 + (hash2(x, y, 8) - 0.5) * 16;
    const stain = n3.at(u * 2 + 0.5, v * 2) > 0.7 ? -26 : 0;
    const j = h < 0.5 ? -60 * (1 - h * 2) : 0;
    o[0] = base + stain + j; o[1] = base * 0.98 + stain + j; o[2] = base * 0.94 + stain + j;
  }));
  out.paveNormal = normalFromHeight(pH, S, S, S / 260);
  out.paveORM = toTexture(fillPixels(S, (x, y, o) => {
    o[0] = 0; o[1] = (0.78 + (hash2(x >> 2, y >> 2, 1) - 0.5) * 0.15) * 255; o[2] = 0;
  }), { srgb: false });
  await tick();

  // Béton (bordures, quais, toits)
  const cH = heightField(S, (x, y) => n2.at(x / S, y / S) * 0.4 + hash2(x, y, 31) * 0.15);
  out.concreteMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const b = 150 + (n1.at(u, v) - 0.5) * 40 + (hash2(x, y, 4) - 0.5) * 14 + (n3.at(u * 2, v * 2) > 0.75 ? -18 : 0);
    o[0] = b; o[1] = b * 0.985; o[2] = b * 0.96;
  }));
  out.concreteNormal = normalFromHeight(cH, S, S, S / 400);

  // Gravier de toiture
  const rH = heightField(S, (x, y) => hash2(x >> 1, y >> 1, 2) * 0.6 + n2.at(x / S, y / S) * 0.4);
  out.roofMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const g = hash2(x >> 1, y >> 1, 2);
    const b = 120 + (g - 0.5) * 60 + (n1.at(u, v) - 0.5) * 40;
    const patch = n3.at(u * 2, v * 2) > 0.68 ? -35 : 0;
    o[0] = b + patch; o[1] = b * 0.97 + patch; o[2] = b * 0.92 + patch;
  }));
  out.roofNormal = normalFromHeight(rH, S, S, S / 250);
  await tick();

  // Herbe
  const gH = heightField(S, (x, y) => hash2(x, y >> 2, 5) * 0.7 + n2.at(x / S, y / S) * 0.3);
  out.grassMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const g = hash2(x, y >> 1, 5);
    const m = n1.at(u, v), m2 = n3.at(u * 2, v * 2);
    o[0] = 48 + m * 40 + g * 22 + m2 * 20; o[1] = 92 + m * 46 + g * 32; o[2] = 34 + m * 16 + g * 10;
  }));
  out.grassNormal = normalFromHeight(gH, S, S, S / 350);

  // Sable : grains + rides de vent
  const sH = heightField(S, (x, y) => {
    const u = x / S, v = y / S;
    const rip = Math.sin((u * 14 + n1.at(u, v) * 2.2) * Math.PI * 2) * 0.5 + 0.5;
    return rip * 0.35 + hash2(x, y, 7) * 0.3 + n2.at(u, v) * 0.35;
  });
  out.sandMap = toTexture(fillPixels(S, (x, y, o) => {
    const u = x / S, v = y / S;
    const g = hash2(x, y, 7);
    const b = (n1.at(u, v) - 0.5) * 22 + (g - 0.5) * 34 + (sH[y * S + x] - 0.5) * 14;
    const shell = g > 0.995 ? 50 : 0;
    o[0] = 222 + b + shell; o[1] = 200 + b + shell; o[2] = 160 + b * 0.9 + shell;
  }));
  out.sandNormal = normalFromHeight(sH, S, S, S / 420);
  await tick();

  // Usure des marquages au sol
  out.markWear = toTexture(fillPixels(Math.min(S, 1024), (x, y, o) => {
    const s = Math.min(S, 1024);
    const v = 0.72 + n1.at(x / s * 2, y / s * 2) * 0.35 - (hash2(x, y, 99) > 0.9 ? 0.35 : 0);
    o[0] = o[1] = o[2] = v * 255;
  }));

  // Normales d'eau (vagues fines, périodiques)
  const WS = 512;
  const wf = fbmField(WS, 8, 5, 404);
  out.waterNormal = normalFromHeight(wf, WS, WS, 14);

  out.lightPool = radialTexture(256, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [0.6, 'rgba(255,255,255,0.15)'], [1, 'rgba(255,255,255,0)']]);
  out.blob = radialTexture(256, [[0, 'rgba(0,0,0,0.85)'], [0.45, 'rgba(0,0,0,0.6)'], [0.8, 'rgba(0,0,0,0.15)'], [1, 'rgba(0,0,0,0)']]);
  out.headPool = (() => {
    const c = canvas(256); const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 230, 4, 128, 140, 140);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(255,255,255,0.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    return toTexture(c, { repeat: false });
  })();
  return out;
}

// ---------------------------------------------------------------- Façades
// Chaque style : un module de fenêtre (modW × floorH), répété nx × ny dans la tuile.
export const FACADE_STYLES = {
  glassBlue: { nx: 8, ny: 6, modW: 1.5, floorH: 4.0, kind: 'curtain', glass: [118, 158, 178], spandrel: [44, 58, 66], frame: [170, 178, 184], glassMetal: 0.65 },
  glassBronze: { nx: 6, ny: 6, modW: 2.0, floorH: 3.8, kind: 'curtain', glass: [150, 126, 100], spandrel: [58, 48, 40], frame: [60, 56, 52], glassMetal: 0.65 },
  glassGreen: { nx: 8, ny: 6, modW: 1.6, floorH: 3.9, kind: 'curtain', glass: [110, 160, 150], spandrel: [40, 60, 58], frame: [210, 214, 214], glassMetal: 0.6 },
  modern: { nx: 4, ny: 4, modW: 3.0, floorH: 3.6, kind: 'ribbon', wall: [232, 230, 224], glass: [52, 66, 78], frame: [70, 74, 78] },
  office: { nx: 4, ny: 4, modW: 2.6, floorH: 3.8, kind: 'punched', wall: [196, 186, 170], glass: [50, 62, 72], frame: [90, 88, 84] },
  deco: { nx: 4, ny: 4, modW: 3.0, floorH: 3.4, kind: 'deco', wall: [244, 240, 232], glass: [46, 60, 70], frame: [250, 250, 248] },
  residential: { nx: 4, ny: 4, modW: 3.4, floorH: 3.0, kind: 'balcony', wall: [226, 214, 196], glass: [44, 54, 62], frame: [236, 236, 232] },
};

export async function facadeTextures(S, name) {
  const st = FACADE_STYLES[name];
  const tw = st.nx * st.modW, th = st.ny * st.floorH;
  const sx = S / tw, sy = S / th;
  const A = canvas(S), H = canvas(S), O = canvas(S);
  const a = A.getContext('2d'), h = H.getContext('2d'), o = O.getContext('2d');
  const r = rng(name.length * 977 + 13);
  const rgb = (c, k = 1) => `rgb(${clamp255(c[0] * k) | 0},${clamp255(c[1] * k) | 0},${clamp255(c[2] * k) | 0})`;
  // y en mètres depuis le bas de la tuile
  const rect = (ctx, x0, y0, x1, y1, style) => {
    ctx.fillStyle = style;
    ctx.fillRect(x0 * sx, S - y1 * sy, (x1 - x0) * sx, (y1 - y0) * sy);
  };
  const orm = (mask, rough, metal) => `rgb(${mask * 255 | 0},${rough * 255 | 0},${metal * 255 | 0})`;
  const gray = (v) => `rgb(${v * 255 | 0},${v * 255 | 0},${v * 255 | 0})`;

  const wallC = st.wall || st.spandrel;
  rect(a, 0, 0, tw, th, rgb(wallC));
  rect(h, 0, 0, tw, th, gray(0.6));
  rect(o, 0, 0, tw, th, orm(0, st.kind === 'curtain' ? 0.35 : 0.85, st.kind === 'curtain' ? 0.5 : 0));

  for (let fy = 0; fy < st.ny; fy++) {
    for (let fx = 0; fx < st.nx; fx++) {
      const x0 = fx * st.modW, y0 = fy * st.floorH;
      const tint = 0.9 + r() * 0.2;
      const gl = st.glass.map((v) => v * tint);
      const pr = 0.03 + r() * 0.06; // rugosité légèrement différente par vitre
      const glassGrad = (X0, Y0, X1, Y1) => {
        const g = a.createLinearGradient(0, S - Y1 * sy, 0, S - Y0 * sy);
        g.addColorStop(0, rgb(gl, 1.18)); g.addColorStop(0.55, rgb(gl, 0.95)); g.addColorStop(1, rgb(gl, 0.8));
        rect(a, X0, Y0, X1, Y1, g);
        // Vitre légèrement voilée : relief subtil (déformations réalistes des reflets)
        const hg = h.createLinearGradient(X0 * sx, 0, X1 * sx, 0);
        const t = 0.12 + r() * 0.08;
        hg.addColorStop(0, gray(t)); hg.addColorStop(1, gray(t + (r() - 0.5) * 0.08));
        rect(h, X0, Y0, X1, Y1, hg);
        rect(o, X0, Y0, X1, Y1, orm(1, pr, st.glassMetal || 0.35));
      };
      if (st.kind === 'curtain') {
        const sp = 0.85;
        glassGrad(x0 + 0.05, y0 + sp, x0 + st.modW - 0.05, y0 + st.floorH - 0.04);
        // meneaux et traverses (aluminium)
        rect(a, x0, y0, x0 + 0.05, y0 + st.floorH, rgb(st.frame)); rect(h, x0, y0, x0 + 0.05, y0 + st.floorH, gray(0.75));
        rect(o, x0, y0, x0 + 0.05, y0 + st.floorH, orm(0, 0.35, 0.9));
        rect(a, x0, y0 + sp - 0.06, x0 + st.modW, y0 + sp, rgb(st.frame)); rect(h, x0, y0 + sp - 0.06, x0 + st.modW, y0 + sp, gray(0.75));
        rect(o, x0, y0 + sp - 0.06, x0 + st.modW, y0 + sp, orm(0, 0.35, 0.9));
        // allège en verre émaillé (spandrel)
        rect(a, x0 + 0.05, y0, x0 + st.modW - 0.05, y0 + sp - 0.06, rgb(st.spandrel, 0.9 + r() * 0.15));
        rect(o, x0 + 0.05, y0, x0 + st.modW - 0.05, y0 + sp - 0.06, orm(0, 0.12, 0.6));
      } else if (st.kind === 'ribbon') {
        glassGrad(x0, y0 + 1.0, x0 + st.modW, y0 + 2.9);
        for (const mx of [0, st.modW / 2]) {
          rect(a, x0 + mx, y0 + 1.0, x0 + mx + 0.06, y0 + 2.9, rgb(st.frame)); rect(h, x0 + mx, y0 + 1.0, x0 + mx + 0.06, y0 + 2.9, gray(0.4));
          rect(o, x0 + mx, y0 + 1.0, x0 + mx + 0.06, y0 + 2.9, orm(0, 0.4, 0.8));
        }
        rect(a, x0, y0 + 0.92, x0 + st.modW, y0 + 1.0, rgb(st.frame)); rect(a, x0, y0 + 2.9, x0 + st.modW, y0 + 2.98, rgb(st.frame));
        // joints de panneaux
        rect(a, x0, y0 + 3.5, x0 + st.modW, y0 + 3.52, rgb(wallC, 0.82)); rect(h, x0, y0 + 3.5, x0 + st.modW, y0 + 3.52, gray(0.45));
      } else if (st.kind === 'punched') {
        const wx0 = x0 + 0.45, wx1 = x0 + st.modW - 0.45, wy0 = y0 + 0.95, wy1 = y0 + 3.0;
        rect(a, wx0 - 0.08, wy0 - 0.08, wx1 + 0.08, wy1 + 0.08, rgb(wallC, 0.62)); // ombre d'embrasure
        rect(h, wx0 - 0.08, wy0 - 0.08, wx1 + 0.08, wy1 + 0.08, gray(0.35));
        glassGrad(wx0, wy0, wx1, wy1);
        rect(a, (wx0 + wx1) / 2 - 0.03, wy0, (wx0 + wx1) / 2 + 0.03, wy1, rgb(st.frame));
        rect(o, (wx0 + wx1) / 2 - 0.03, wy0, (wx0 + wx1) / 2 + 0.03, wy1, orm(0, 0.4, 0.7));
        rect(a, wx0 - 0.12, wy0 - 0.16, wx1 + 0.12, wy0 - 0.06, rgb(wallC, 1.08)); rect(h, wx0 - 0.12, wy0 - 0.16, wx1 + 0.12, wy0 - 0.06, gray(0.95));
        rect(a, x0, y0, x0 + st.modW, y0 + 0.03, rgb(wallC, 0.85)); // joint de pierre
      } else if (st.kind === 'deco') {
        const wx0 = x0 + 0.75, wx1 = x0 + st.modW - 0.75, wy0 = y0 + 0.9, wy1 = y0 + 2.6;
        glassGrad(wx0, wy0, wx1, wy1);
        // châssis blancs à petits bois
        for (const t of [0, 0.5, 1]) {
          const xx = wx0 + (wx1 - wx0) * t;
          rect(a, xx - 0.035, wy0, xx + 0.035, wy1, rgb(st.frame)); rect(o, xx - 0.035, wy0, xx + 0.035, wy1, orm(0, 0.5, 0));
          rect(h, xx - 0.035, wy0, xx + 0.035, wy1, gray(0.5));
        }
        rect(a, wx0, wy0 + 1.15, wx1, wy0 + 1.2, rgb(st.frame)); rect(o, wx0, wy0 + 1.15, wx1, wy0 + 1.2, orm(0, 0.5, 0));
        // « sourcils » art déco au-dessus des fenêtres, avec ombre portée peinte
        rect(a, wx0 - 0.25, wy1 + 0.05, wx1 + 0.25, wy1 + 0.32, rgb(wallC, 1.02)); rect(h, wx0 - 0.25, wy1 + 0.05, wx1 + 0.25, wy1 + 0.32, gray(1));
        const sh = a.createLinearGradient(0, S - (wy1 + 0.05) * sy, 0, S - (wy1 - 0.45) * sy);
        sh.addColorStop(0, 'rgba(0,0,0,0.38)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
        rect(a, wx0 - 0.25, wy1 - 0.45, wx1 + 0.25, wy1 + 0.05, sh);
        // bandeaux horizontaux
        rect(a, x0, y0 + st.floorH - 0.18, x0 + st.modW, y0 + st.floorH - 0.08, rgb(wallC, 0.9));
        rect(h, x0, y0 + st.floorH - 0.18, x0 + st.modW, y0 + st.floorH - 0.08, gray(0.4));
        if (fx % 2 === 0) { rect(a, x0, y0, x0 + 0.22, y0 + st.floorH, rgb(wallC, 0.93)); rect(h, x0, y0, x0 + 0.22, y0 + st.floorH, gray(0.85)); }
      } else if (st.kind === 'balcony') {
        const wx0 = x0 + 0.5, wx1 = x0 + st.modW - 0.5, wy0 = y0 + 0.15, wy1 = y0 + 2.4;
        rect(a, wx0 - 0.06, wy0, wx1 + 0.06, wy1 + 0.06, rgb(wallC, 0.55));
        glassGrad(wx0, wy0, wx1, wy1);
        rect(a, (wx0 + wx1) / 2 - 0.03, wy0, (wx0 + wx1) / 2 + 0.03, wy1, rgb(st.frame));
        // balcon : dalle + garde-corps
        const hasB = (fx + fy) % 2 === 0;
        if (hasB) {
          rect(a, x0 + 0.2, y0, x0 + st.modW - 0.2, y0 + 0.14, rgb(wallC, 1.08)); rect(h, x0 + 0.2, y0, x0 + st.modW - 0.2, y0 + 0.14, gray(1));
          rect(o, x0 + 0.2, y0 + 0.14, x0 + st.modW - 0.2, y0 + 1.1, orm(0, 0.5, 0.5));
          for (let k = 0; k <= 14; k++) {
            const xx = x0 + 0.25 + k * (st.modW - 0.5) / 14;
            rect(a, xx - 0.015, y0 + 0.14, xx + 0.015, y0 + 1.05, 'rgb(40,42,44)'); rect(h, xx - 0.015, y0 + 0.14, xx + 0.015, y0 + 1.05, gray(0.9));
          }
          rect(a, x0 + 0.22, y0 + 1.02, x0 + st.modW - 0.22, y0 + 1.08, 'rgb(40,42,44)');
        }
        // climatiseur
        if (r() < 0.18) { rect(a, wx1 - 0.7, y0 + 2.5, wx1 - 0.05, y0 + 2.9, 'rgb(210,210,205)'); rect(h, wx1 - 0.7, y0 + 2.5, wx1 - 0.05, y0 + 2.9, gray(1)); }
      }
    }
  }
  // Salissures et coulures (verticales) + grain
  const n = noiseLayer(S, 6, 4, name.length * 31);
  const ctxA = A.getContext('2d');
  const imgA = ctxA.getImageData(0, 0, S, S), dA = imgA.data;
  const hd = heightFromCanvas(H);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dirt = 1 - (n.at(x / S, (y / S) * 0.25) - 0.4) * (st.kind === 'curtain' ? 0.08 : 0.22) - (hash2(x, y, 5) - 0.5) * 0.05;
      dA[i] *= dirt; dA[i + 1] *= dirt; dA[i + 2] *= dirt;
      hd[y * S + x] += (hash2(x, y, 6) - 0.5) * (st.kind === 'curtain' ? 0.01 : 0.06);
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  await tick();
  return {
    map: toTexture(A),
    normalMap: normalFromHeight(hd, S, S, S / 380),
    ormMap: toTexture(O, { srgb: false }),
    tileW: tw, tileH: th, style: st,
  };
}

// Rez-de-chaussée commerçant : vitrines, portes, bandeaux d'enseigne colorés
export async function storefrontTextures(S) {
  const tw = 12, th = 5, sx = S / tw, sy = (S / 2) / th;
  const SH = S / 2;
  const A = canvas(S, SH), H = canvas(S, SH), O = canvas(S, SH);
  const a = A.getContext('2d'), h = H.getContext('2d'), o = O.getContext('2d');
  const rect = (ctx, x0, y0, x1, y1, st) => { ctx.fillStyle = st; ctx.fillRect(x0 * sx, SH - y1 * sy, (x1 - x0) * sx, (y1 - y0) * sy); };
  const gray = (v) => `rgb(${v * 255 | 0},${v * 255 | 0},${v * 255 | 0})`;
  const orm = (m, r, me) => `rgb(${m * 255 | 0},${r * 255 | 0},${me * 255 | 0})`;
  const signs = ['#1d3c6e', '#7a1f2b', '#204a3a', '#2a2a2e', '#8a5a1c', '#5a2a6e', '#0f5d68', '#9a3a1a'];
  const r = rng(555);
  rect(a, 0, 0, tw, th, 'rgb(70,66,62)'); rect(h, 0, 0, tw, th, gray(0.6)); rect(o, 0, 0, tw, th, orm(0, 0.6, 0));
  for (let k = 0; k < 3; k++) {
    const x0 = k * 4;
    rect(a, x0, 0, x0 + 4, 0.35, 'rgb(48,46,44)');
    // vitrine
    const g = a.createLinearGradient(0, SH - 3.4 * sy, 0, SH - 0.35 * sy);
    g.addColorStop(0, 'rgb(70,84,92)'); g.addColorStop(1, 'rgb(30,36,40)');
    rect(a, x0 + 0.2, 0.35, x0 + 3.8, 3.4, g); rect(h, x0 + 0.2, 0.35, x0 + 3.8, 3.4, gray(0.2)); rect(o, x0 + 0.2, 0.35, x0 + 3.8, 3.4, orm(1, 0.05, 0.3));
    // montants métalliques
    for (const xx of [x0 + 0.2, x0 + 1.45, x0 + 3.8]) { rect(a, xx - 0.04, 0.35, xx + 0.04, 3.4, 'rgb(28,28,30)'); rect(o, xx - 0.04, 0.35, xx + 0.04, 3.4, orm(0, 0.4, 0.9)); rect(h, xx - 0.04, 0.35, xx + 0.04, 3.4, gray(0.5)); }
    rect(a, x0 + 0.2, 2.6, x0 + 3.8, 2.66, 'rgb(28,28,30)');
    // enseigne
    const sc = signs[(r() * signs.length) | 0];
    rect(a, x0 + 0.1, 3.55, x0 + 3.9, 4.35, sc); rect(h, x0 + 0.1, 3.55, x0 + 3.9, 4.35, gray(0.95)); rect(o, x0 + 0.1, 3.55, x0 + 3.9, 4.35, orm(0, 0.35, 0.1));
    a.fillStyle = 'rgba(255,255,255,0.85)';
    for (let l = 0; l < 5 + r() * 4; l++) rect(a, x0 + 0.5 + l * 0.32, 3.75, x0 + 0.72 + l * 0.32, 4.15, 'rgba(250,245,235,0.9)');
  }
  rect(a, 0, 4.55, tw, 5, 'rgb(120,114,106)'); rect(h, 0, 4.55, tw, 5, gray(1));
  await tick();
  return { map: toTexture(A), normalMap: normalFromHeight(heightFromCanvas(H), S, SH, S / 400), ormMap: toTexture(O, { srgb: false }), tileW: tw, tileH: th };
}

// ---------------------------------------------------------------- Végétation
export function frondTexture(S) {
  const W = S / 2, Hh = S;
  const c = canvas(W, Hh); const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, Hh);
  const r = rng(9);
  // rachis au centre, folioles de part et d'autre, du bas (base) vers le haut (pointe)
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const y = Hh * (0.98 - t * 0.95);
    const len = W * 0.48 * Math.sin(Math.min(1, t * 1.25 + 0.08) * Math.PI) * (0.85 + r() * 0.2);
    for (const s of [-1, 1]) {
      const g = 90 + r() * 60;
      ctx.strokeStyle = `rgb(${30 + r() * 30},${g},${25 + r() * 20})`;
      ctx.lineWidth = Math.max(1.5, W / 60) * (1 - t * 0.5);
      ctx.beginPath(); ctx.moveTo(W / 2, y);
      ctx.quadraticCurveTo(W / 2 + s * len * 0.5, y - Hh * 0.01, W / 2 + s * len, y + Hh * 0.035 * (0.5 + r()));
      ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgb(120,110,60)'; ctx.lineWidth = W / 40;
  ctx.beginPath(); ctx.moveTo(W / 2, Hh); ctx.lineTo(W / 2, Hh * 0.03); ctx.stroke();
  const t = toTexture(c, { repeat: false });
  return t;
}

export function trunkTextures(S) {
  const W = S / 4, Hh = S / 2;
  const hgt = new Float32Array(W * Hh);
  const c = fillPixels(W, (x, y, o) => {
    const ring = (y % (Hh / 8)) / (Hh / 8);
    const rr = ring < 0.2 ? ring / 0.2 : 1 - (ring - 0.2) * 0.4;
    const g = hash2(x, y, 3) * 0.2 + hash2(x >> 2, y, 4) * 0.2;
    hgt[y * W + x] = rr * 0.7 + g;
    const b = 95 + rr * 45 + g * 60;
    o[0] = b; o[1] = b * 0.88; o[2] = b * 0.72;
  }, Hh);
  return { map: toTexture(c), normalMap: normalFromHeight(hgt, W, Hh, 6) };
}

export function leafClusterTexture(S, hue = 0) {
  const c = canvas(S); const ctx = c.getContext('2d');
  const r = rng(31 + hue * 7);
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * S * 0.42;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const sz = S * (0.03 + r() * 0.035);
    const sh = 0.7 + (1 - d / (S * 0.42)) * 0.4;
    const g = (70 + r() * 70) * sh;
    ctx.fillStyle = hue ? `rgb(${(g * 0.55) | 0},${(g * 0.95) | 0},${(g * 0.35) | 0})` : `rgb(${(g * 0.45) | 0},${g | 0},${(g * 0.3) | 0})`;
    ctx.save(); ctx.translate(x, y); ctx.rotate(r() * Math.PI * 2);
    ctx.beginPath(); ctx.ellipse(0, 0, sz, sz * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  return toTexture(c, { repeat: false });
}

// ---------------------------------------------------------------- Enseignes néon
export function neonSign(text, color, { w = 1024, h = 256, font = 'Barlow Condensed', script = false } = {}) {
  const c = canvas(w, h); const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const size = h * 0.62;
  ctx.font = `${script ? 'italic ' : ''}700 ${size}px "${font}", "Arial Narrow", sans-serif`;
  let fs = size;
  while (ctx.measureText(text).width > w * 0.9 && fs > 10) { fs -= 4; ctx.font = `${script ? 'italic ' : ''}700 ${fs}px "${font}", "Arial Narrow", sans-serif`; }
  // halo puis tube
  ctx.shadowColor = color; ctx.shadowBlur = h * 0.12;
  ctx.strokeStyle = color; ctx.lineWidth = h * 0.05; ctx.lineJoin = 'round';
  ctx.strokeText(text, w / 2, h / 2);
  ctx.shadowBlur = h * 0.04;
  ctx.lineWidth = h * 0.022; ctx.strokeStyle = '#fff';
  ctx.strokeText(text, w / 2, h / 2);
  const t = toTexture(c, { repeat: false });
  return t;
}

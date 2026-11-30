import * as THREE from 'three';
import { fbmField, sampleField, hash2 } from './noise.js';

export const TEX = { anisotropy: 8, size: 1024 };

export function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function toTexture(c, { srgb = true, repeat = true, mips = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = TEX.anisotropy;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// Carte de normales à partir d'un champ de hauteur (Float32Array) — détails réels en relief
export function normalFromHeight(h, w, hgt, strength = 2, wrap = true) {
  const c = canvas(w, hgt);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, hgt);
  const d = img.data;
  for (let y = 0; y < hgt; y++) {
    const ym = wrap ? (y - 1 + hgt) % hgt : Math.max(0, y - 1);
    const yp = wrap ? (y + 1) % hgt : Math.min(hgt - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = wrap ? (x - 1 + w) % w : Math.max(0, x - 1);
      const xp = wrap ? (x + 1) % w : Math.min(w - 1, x + 1);
      const dx = (h[y * w + xp] - h[y * w + xm]) * strength;
      const dy = (h[yp * w + x] - h[ym * w + x]) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const i = (y * w + x) * 4;
      d[i] = (nx * l * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * l * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * l * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = toTexture(c, { srgb: false });
  return t;
}

// Lit un canvas de hauteur (niveaux de gris, canal R) en Float32Array
export function heightFromCanvas(c) {
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const out = new Float32Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

// Bruit fbm basse résolution étiré (rapide) + grain fin par pixel
export function noiseLayer(size, period, oct, seed, base = 256) {
  const n = Math.min(size, base);
  const f = fbmField(n, period, oct, seed);
  return { f, n, at: (u, v) => sampleField(f, n, u, v) };
}

export function grain(x, y, s) { return hash2(x, y, s); }

export function tick() { return new Promise((r) => setTimeout(r, 0)); }

export function radialTexture(size, stops) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return toTexture(c, { repeat: false });
}

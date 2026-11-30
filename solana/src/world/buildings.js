// Génération des bâtiments : tours de verre, immeubles, hôtels art déco, néons, toitures.
import * as THREE from 'three';
import { GeoBuilder, rectPts, chamferPts, ellipsePts, insetPts } from '../util/geo.js';
import { rng } from '../util/noise.js';
import { LAND, SIDEWALK, CURB_H } from './layout.js';
import { FACADE_STYLES, facadeTextures, storefrontTextures, neonSign } from './textures.js';
import { litWindows, lampLighting, G } from '../render/patches.js';
import { tick } from '../util/tex.js';

const PASTELS = ['#f3d2d6', '#cfe6e1', '#f6e7bf', '#dbe4f0', '#f2dac4', '#e6dcef', '#f7f4ee', '#e1ecd6', '#f5e2e6', '#efe9df'];
const NEON = ['#ff2fa0', '#28e8ff', '#b14bff', '#ff8a2a', '#3cff8a', '#ff3355', '#fff0a8'];
const HOTEL_NAMES = ['CORAL', 'LUNA', 'MARISOL', 'FLAMINGO', 'PALMERA', 'AZUL', 'BRISA', 'ESTRELLA', 'OASIS', 'MIRAGE', 'SOLANA', 'DELMAR', 'VERANO', 'CASABLANCA'];
const SHOP_NAMES = ['BAR 24', 'TACOS', 'CINEMA', 'DINER', 'CLUB NOVA', 'PIZZA', 'GELATO', 'CAFÉ', 'LIQUOR', 'MOTEL', 'SUSHI', 'DISCO'];

const CHUNK = 300;
const chunkKey = (x, z) => `${Math.floor((x - LAND.minX) / CHUNK)}_${Math.floor((z - LAND.minZ) / CHUNK)}`;

export async function buildCity(blocks, S, progress) {
  const group = new THREE.Group();
  group.name = 'city';
  const colliders = [];
  const aviation = [];
  const treeSpots = [];
  const signs = [];

  // ---- Matériaux
  const styles = Object.keys(FACADE_STYLES);
  const mats = {};
  for (let i = 0; i < styles.length; i++) {
    const name = styles[i];
    const t = await facadeTextures(S, name);
    progress?.(`Façades · ${name}`, 0.25 + 0.25 * (i / styles.length));
    const curtain = t.style.kind === 'curtain';
    const m = new THREE.MeshStandardMaterial({
      map: t.map, normalMap: t.normalMap, roughnessMap: t.ormMap, metalnessMap: t.ormMap,
      roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: curtain ? 1.25 : 1.0,
    });
    m.normalScale.set(1, 1);
    litWindows(m, { nx: t.style.nx, ny: t.style.ny, litMin: curtain ? 0.25 : 0.15, litMax: curtain ? 0.75 : 0.6, emi: curtain ? 0.9 : 1.15 });
    lampLighting(m);
    mats[name] = { mat: m, tex: t };
  }
  const sf = await storefrontTextures(S);
  const storeMat = new THREE.MeshStandardMaterial({ map: sf.map, normalMap: sf.normalMap, roughnessMap: sf.ormMap, metalnessMap: sf.ormMap, roughness: 1, metalness: 1, vertexColors: true });
  litWindows(storeMat, { nx: 3, ny: 1, litMin: 0.75, litMax: 0.98, emi: 1.3, dayLit: 0.12 });
  lampLighting(storeMat);
  mats.store = { mat: storeMat, tex: sf };

  const buckets = new Map(); // `${chunk}|${mat}` -> GeoBuilder
  const B = (x, z, mat) => {
    const k = chunkKey(x, z) + '|' + mat;
    let b = buckets.get(k);
    if (!b) { b = new GeoBuilder({ color: true, seed: true }); b.matKey = mat; buckets.set(k, b); }
    return b;
  };
  const neonB = new GeoBuilder({ color: true });
  const crownB = new GeoBuilder({ color: true });
  const propsB = new GeoBuilder({ color: true });

  // ---- Un volume (prisme) avec façades, toit et acrotère
  function volume(pts, y0, y1, styleName, opts) {
    const { seed, tint, u0, vBase, roofKind = 'roof' } = opts;
    const [cx, cz] = centroid(pts);
    const st = mats[styleName].tex;
    const b = B(cx, cz, styleName);
    b.col = tint; b.seed = seed;
    b.prismSides(pts, y0, y1, { tileW: st.tileW, tileH: st.tileH, u0, vBase, smooth: opts.smooth });
    b.cap(pts, y0, false, 0.1);
    // acrotère
    const inner = insetPts(pts, 0.35);
    const rb = B(cx, cz, 'roof');
    rb.col = [0.82, 0.82, 0.8]; rb.seed = 0;
    rb.prismSides(inner, y1 - 1.0, y1, { tileW: 4, tileH: 4, inward: true, smooth: opts.smooth });
    rb.ring(pts, inner, y1, 0.25);
    rb.col = roofKind === 'roof' ? [1, 1, 1] : [0.7, 0.7, 0.72];
    rb.cap(inner, y1 - 1.0, true, 0.125);
  }

  function storefront(pts, h, seed) {
    const [cx, cz] = centroid(pts);
    const b = B(cx, cz, 'store');
    b.col = [1, 1, 1]; b.seed = seed;
    b.prismSides(pts, CURB_H, h, { tileW: 12, tileH: 5, u0: (seed * 7) % 1, vBase: CURB_H });
  }

  function rooftop(pts, y, r, big) {
    const [cx, cz] = centroid(pts);
    const ext = bbox(pts);
    const w = ext.x1 - ext.x0, d = ext.z1 - ext.z0;
    const n = Math.floor(w * d / 260) + 1;
    propsB.col = [0.78, 0.78, 0.76];
    for (let i = 0; i < Math.min(n, 7); i++) {
      const px = ext.x0 + 3 + r() * Math.max(1, w - 8), pz = ext.z0 + 3 + r() * Math.max(1, d - 8);
      const sx = 1.4 + r() * 2.2, sz = 1.2 + r() * 1.6, sy = 0.9 + r() * 1.3;
      propsB.box(px, y, pz, px + sx, y + sy, pz + sz, 0.5);
      if (r() < 0.5) { propsB.col = [0.35, 0.36, 0.38]; propsB.box(px + 0.2, y + sy, pz + 0.2, px + sx - 0.2, y + sy + 0.12, pz + sz - 0.2, 0.5); propsB.col = [0.78, 0.78, 0.76]; }
    }
    if (big || r() < 0.4) {
      // cage d'escalier / local technique
      const sx = Math.min(8, w * 0.3), sz = Math.min(6, d * 0.3);
      propsB.col = [0.72, 0.71, 0.68];
      propsB.box(cx - sx / 2, y, cz - sz / 2, cx + sx / 2, y + 3.2, cz + sz / 2, 0.25);
    }
    if (!big && r() < 0.3) {
      // réservoir d'eau sur pieds
      const tx = ext.x0 + 4 + r() * Math.max(1, w - 8), tz = ext.z0 + 4 + r() * Math.max(1, d - 8);
      propsB.col = [0.42, 0.33, 0.26];
      const tp = ellipsePts(tx, tz, 1.6, 1.6, 14);
      propsB.prismSides(tp, y + 2.2, y + 5.4, { tileW: 2, tileH: 2, smooth: true });
      propsB.col = [0.3, 0.27, 0.25];
      propsB.cap(tp, y + 5.4, true);
      for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) propsB.box(tx + ox * 1.1 - 0.08, y, tz + oz * 1.1 - 0.08, tx + ox * 1.1 + 0.08, y + 2.2, tz + oz * 1.1 + 0.08, 1);
      propsB.cap(tp, y + 2.2, false);
    }
  }

  function addNeonEdges(pts, y0, y1, color, every = 1) {
    neonB.col = hexToLin(color);
    for (let i = 0; i < pts.length; i += every) {
      const [x, z] = pts[i];
      neonB.box(x - 0.09, y0, z - 0.09, x + 0.09, y1, z + 0.09, 1);
    }
  }
  function addNeonRing(pts, y, color, crown = false) {
    const b = crown ? crownB : neonB;
    b.col = hexToLin(color);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      const nx = -dz / len, nz = dx / len;
      const out = 0.06;
      const t = 0.14;
      // fine bande en saillie
      b.quad([a[0] - nx * out, y, a[1] - nz * out, 0, 0], [c[0] - nx * out, y, c[1] - nz * out, 1, 0], [c[0] - nx * out, y + t, c[1] - nz * out, 1, 1], [a[0] - nx * out, y + t, a[1] - nz * out, 0, 1], [-nx, 0, -nz]);
      b.quad([a[0] + nx * out, y, a[1] + nz * out, 0, 0], [c[0] + nx * out, y, c[1] + nz * out, 1, 0], [c[0] + nx * out, y + t, c[1] + nz * out, 1, 1], [a[0] + nx * out, y + t, a[1] + nz * out, 0, 1], [nx, 0, nz]);
    }
  }

  // ---- Types de bâtiments
  function tower(x0, z0, x1, z1, h, r, seed) {
    const style = pick(r, ['glassBlue', 'glassBlue', 'glassBronze', 'glassGreen', 'modern', 'office']);
    const st = FACADE_STYLES[style];
    const tint = style.startsWith('glass') ? [1, 1, 1] : shade(r, 0.9, 1.05);
    const shape = pick(r, ['box', 'box', 'chamfer', 'round', 'setback', 'setback']);
    const store = 6;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const w = snap(x1 - x0, st.modW), d = snap(z1 - z0, st.modW);
    const X0 = cx - w / 2, X1 = cx + w / 2, Z0 = cz - d / 2, Z1 = cz + d / 2;
    const floors = Math.max(6, Math.round((h - store) / st.floorH));
    const top = store + floors * st.floorH;
    let pts;
    let smooth = false;
    if (shape === 'chamfer') pts = chamferPts(X0, Z0, X1, Z1, Math.min(w, d) * 0.18);
    else if (shape === 'round') { pts = ellipsePts(cx, cz, w / 2, d / 2, 28); smooth = true; }
    else pts = rectPts(X0, Z0, X1, Z1);
    storefront(insetPts(pts, 0.6), store, seed);
    // marquise au-dessus du rez-de-chaussée
    propsB.col = [0.2, 0.2, 0.22];
    const e = bbox(pts);
    propsB.box(e.x0 - 1.2, store - 0.4, e.z0 - 1.2, e.x1 + 1.2, store, e.z1 + 1.2, 0.5);
    const u0 = Math.floor(r() * st.nx) / st.nx;
    if (shape === 'setback') {
      const tiers = 2 + (r() < 0.5 ? 1 : 0);
      let p = pts, y = store;
      for (let t = 0; t < tiers; t++) {
        const yt = t === tiers - 1 ? top : store + Math.round(((top - store) * (0.55 + t * 0.2)) / st.floorH) * st.floorH;
        volume(p, y, yt, style, { seed: seed + t * 0.01, tint, u0, vBase: store });
        if (t < tiers - 1) rooftop(insetPts(p, 0.4), yt - 1, r, false);
        y = yt; p = insetPts(p, Math.min(w, d) * 0.12);
      }
      pts = p;
      crownFeatures(insetPts(pts, -Math.min(w, d) * 0.12), top, r, h);
    } else {
      volume(pts, store, top, style, { seed, tint, u0, vBase: store, smooth });
      rooftop(insetPts(pts, 1), top - 1, r, true);
      crownFeatures(pts, top, r, h);
    }
    colliders.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, h: top + 40 });
    return top;
  }

  function crownFeatures(pts, top, r, h) {
    const [cx, cz] = centroid(pts);
    if (r() < 0.65) addNeonRing(pts, top - 0.4, pick(r, ['#ffffff', '#bfe9ff', '#28e8ff', '#ff4fb0', '#ffd27a']), true);
    if (r() < 0.35) addNeonRing(pts, top - 4.4, '#ffffff', true);
    if (h > 110) {
      // antenne + balises aériennes
      const ah = 8 + r() * 26;
      propsB.col = [0.55, 0.55, 0.58];
      propsB.box(cx - 0.25, top, cz - 0.25, cx + 0.25, top + ah, cz + 0.25, 1);
      aviation.push(new THREE.Vector3(cx, top + ah + 0.3, cz));
      const e = bbox(pts);
      aviation.push(new THREE.Vector3(e.x0 + 0.5, top + 0.4, e.z0 + 0.5), new THREE.Vector3(e.x1 - 0.5, top + 0.4, e.z1 - 0.5));
    }
  }

  function midrise(x0, z0, x1, z1, h, r, seed, styleList, withStore = true) {
    const style = pick(r, styleList);
    const st = FACADE_STYLES[style];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const w = snap(x1 - x0, st.modW), d = snap(z1 - z0, st.modW);
    const pts = r() < 0.2 ? chamferPts(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 3) : rectPts(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2);
    const store = withStore ? 5 : CURB_H;
    const floors = Math.max(2, Math.round((h - store) / st.floorH));
    const top = store + floors * st.floorH;
    if (withStore) storefront(insetPts(pts, 0.5), store, seed);
    const tint = style === 'deco' ? hexToLin(pick(r, PASTELS)) : (style.startsWith('glass') ? [1, 1, 1] : shade(r, 0.86, 1.06));
    volume(pts, store, top, style, { seed, tint, u0: Math.floor(r() * st.nx) / st.nx, vBase: store });
    rooftop(insetPts(pts, 1), top - 1, r, false);
    if (withStore && r() < 0.5) {
      // auvents de boutiques colorés
      const e = bbox(pts);
      propsB.col = hexToLin(pick(r, ['#8a1c2b', '#1d4f7a', '#1e5a3c', '#6b3a1c', '#2d2d30']));
      propsB.box(e.x0 - 1.4, 3.3, e.z0 - 1.4, e.x1 + 1.4, 3.55, e.z1 + 1.4, 0.5);
    }
    if (withStore && r() < 0.35) shopSign(pts, r);
    const e = bbox(pts);
    colliders.push({ x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1, h: top + 3 });
    return top;
  }

  function shopSign(pts, r) {
    const e = bbox(pts);
    const side = Math.floor(r() * 4);
    const text = pick(r, SHOP_NAMES);
    const color = pick(r, NEON);
    const y = 6.2 + r() * 1.5;
    signs.push(signPlacement(e, side, y, 6, 1.5, text, color));
  }

  function signPlacement(e, side, y, w, h, text, color, vertical = false) {
    const cx = (e.x0 + e.x1) / 2, cz = (e.z0 + e.z1) / 2;
    const off = 0.25;
    const pos = [[cx, y, e.z0 - off, Math.PI], [e.x1 + off, y, cz, Math.PI / 2], [cx, y, e.z1 + off, 0], [e.x0 - off, y, cz, -Math.PI / 2]][side];
    return { x: pos[0], y: pos[1], z: pos[2], ry: pos[3], w, h, text, color, vertical };
  }

  function hotel(x0, z0, x1, z1, r, seed) {
    const st = FACADE_STYLES.deco;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const w = snap(x1 - x0, st.modW), d = snap(z1 - z0, st.modW);
    const floors = 3 + Math.floor(r() * 6);
    const store = 4.6;
    const top = store + floors * st.floorH;
    const X0 = cx - w / 2, X1 = cx + w / 2, Z0 = cz - d / 2, Z1 = cz + d / 2;
    const tint = hexToLin(pick(r, PASTELS));
    const pts = r() < 0.5 ? chamferPts(X0, Z0, X1, Z1, 4) : rectPts(X0, Z0, X1, Z1);
    storefront(insetPts(pts, 0.4), store, seed);
    volume(pts, store, top, 'deco', { seed, tint, u0: 0, vBase: store });
    rooftop(insetPts(pts, 1), top - 1, r, false);
    const neonCol = pick(r, NEON);
    addNeonRing(pts, top - 0.15, neonCol);
    addNeonRing(pts, store + 0.1, pick(r, NEON));
    if (pts.length === 8) addNeonEdges(pts, store, top, neonCol, 2);
    // aileron vertical art déco côté océan (+x) avec enseigne verticale
    const fy0 = store + 1, fy1 = top + 5 + r() * 5;
    const fz = cz + (r() - 0.5) * d * 0.3;
    const b = B(X1, fz, 'deco');
    b.col = tint; b.seed = seed + 0.5;
    b.prismSides(rectPts(X1 - 1, fz - 0.6, X1 + 1.6, fz + 0.6), fy0, fy1, { tileW: st.nx * st.modW, tileH: st.ny * st.floorH, u0: 0.37, vBase: 0 });
    b.cap(rectPts(X1 - 1, fz - 0.6, X1 + 1.6, fz + 0.6), fy1);
    const name = pick(r, HOTEL_NAMES);
    signs.push({ x: X1 + 1.62, y: (fy0 + fy1) / 2, z: fz, ry: Math.PI / 2, w: 1.15, h: Math.min(fy1 - fy0 - 1, name.length * 1.5), text: name, color: neonCol, vertical: true });
    signs.push({ x: X1 + 0.3, y: store + 0.95, z: cz + (fz < cz ? d * 0.25 : -d * 0.25), ry: Math.PI / 2, w: 8, h: 1.6, text: 'HOTEL ' + name, color: pick(r, NEON) });
    // auvent de terrasse
    propsB.col = hexToLin(pick(r, ['#ffffff', '#1d4f7a', '#e86f8a', '#3a9a8a']));
    propsB.box(X1, store - 0.6, Z0 + 2, X1 + 3.2, store - 0.35, Z1 - 2, 0.5);
    colliders.push({ x0: X0, z0: Z0, x1: X1 + 1.6, z1: Z1, h: top + 10 });
  }

  // ---- Remplissage des îlots
  let bi = 0;
  for (const blk of blocks) {
    const r = rng(blk.seed);
    const s = SIDEWALK + 0.5;
    const x0 = blk.x0 + s, x1 = blk.x1 - s, z0 = blk.z0 + s, z1 = blk.z1 - s;
    const seedBase = (blk.seed % 1000) / 1000;
    if (blk.type === 'downtown') {
      const hMax = Math.max(70, 270 - blk.d * 0.75);
      if (r() < 0.45) {
        const m = 6 + r() * 6;
        const h = hMax * (0.65 + r() * 0.35);
        tower(x0 + m, z0 + m, x1 - m, z1 - m, h, r, seedBase);
      } else {
        const split = r() < 0.5;
        const g = 6;
        if (split) {
          const xm = (x0 + x1) / 2;
          tower(x0 + 2, z0 + 4, xm - g / 2, z1 - 4, hMax * (0.45 + r() * 0.55), r, seedBase);
          tower(xm + g / 2, z0 + 4, x1 - 2, z1 - 4, hMax * (0.35 + r() * 0.5), r, seedBase + 0.3);
        } else {
          const zm = (z0 + z1) / 2;
          tower(x0 + 4, z0 + 2, x1 - 4, zm - g / 2, hMax * (0.45 + r() * 0.55), r, seedBase);
          midrise(x0 + 2, zm + g / 2, x1 - 2, z1 - 2, 18 + r() * 30, r, seedBase + 0.6, ['office', 'modern', 'glassBlue']);
        }
      }
    } else if (blk.type === 'midtown') {
      const g = 4;
      const xm = (x0 + x1) / 2 + (r() - 0.5) * 12, zm = (z0 + z1) / 2 + (r() - 0.5) * 12;
      const hb = 18 + Math.max(0, 470 - blk.d) * 0.12;
      const list = ['office', 'modern', 'residential', 'glassGreen', 'deco'];
      midrise(x0, z0, xm - g / 2, zm - g / 2, hb * (0.6 + r() * 0.8), r, seedBase, list);
      midrise(xm + g / 2, z0, x1, zm - g / 2, hb * (0.6 + r() * 0.8), r, seedBase + 0.2, list);
      midrise(x0, zm + g / 2, xm - g / 2, z1, hb * (0.6 + r() * 0.8), r, seedBase + 0.4, list);
      if (r() < 0.8) midrise(xm + g / 2, zm + g / 2, x1, z1, hb * (0.6 + r() * 0.8), r, seedBase + 0.6, list);
      else treeSpots.push(...scatter(xm + g, zm + g, x1 - 2, z1 - 2, 4, r));
    } else if (blk.type === 'residential') {
      const nx = 3, nz = 3;
      const w = (x1 - x0) / nx, d = (z1 - z0) / nz;
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          if (i === 1 && j === 1) { treeSpots.push(...scatter(x0 + w + 2, z0 + d + 2, x0 + 2 * w - 2, z0 + 2 * d - 2, 3, r)); continue; }
          if (r() < 0.12) { treeSpots.push(...scatter(x0 + i * w + 2, z0 + j * d + 2, x0 + (i + 1) * w - 2, z0 + (j + 1) * d - 2, 2, r)); continue; }
          const gx = 1.5 + r() * 2, gz = 1.5 + r() * 2;
          const edge = i !== 1 || j !== 1;
          midrise(x0 + i * w + gx, z0 + j * d + gz, x0 + (i + 1) * w - gx, z0 + (j + 1) * d - gz, 8 + r() * 14, r, seedBase + (i * 3 + j) * 0.07,
            ['residential', 'residential', 'deco', 'modern'], edge && r() < 0.45);
        }
      }
    } else if (blk.type === 'beachfront') {
      const n = 3;
      const d = (z1 - z0) / n;
      for (let k = 0; k < n; k++) {
        const za = z0 + k * d + 2, zb = z0 + (k + 1) * d - 2;
        const depth = 34 + r() * 20;
        hotel(x1 - depth, za, x1 - 3, zb, r, seedBase + k * 0.13);
        treeSpots.push(...scatter(x0 + 2, za + 2, x1 - depth - 4, zb - 2, 2, r));
      }
    }
    if (++bi % 12 === 0) { progress?.('Bâtiments', 0.5 + 0.15 * (bi / blocks.length)); await tick(); }
  }

  // ---- Construction des maillages
  for (const [key, b] of buckets) {
    const geo = b.build();
    const mat = b.matKey === 'roof' ? roofMaterial() : mats[b.matKey].mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = key;
    group.add(mesh);
  }
  const propsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1, map: roofTex.concreteMap || null });
  lampLighting(propsMat);
  const props = new THREE.Mesh(propsB.build(), propsMat);
  props.castShadow = true; props.receiveShadow = true;
  group.add(props);

  const neonMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const neon = new THREE.Mesh(neonB.build(), neonMat);
  group.add(neon);
  const crownMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const crown = new THREE.Mesh(crownB.build(), crownMat);
  group.add(crown);

  // Enseignes : textures néon (texte) en mélange additif
  const signCache = new Map();
  const signMats = [];
  for (const s of signs) {
    const key = s.text + s.color + (s.vertical ? 'v' : '');
    let mat = signCache.get(key);
    if (!mat) {
      const tex = s.vertical ? verticalSign(s.text, s.color) : neonSign(s.text, s.color);
      mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
      signCache.set(key, mat); signMats.push(mat);
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
    plane.position.set(s.x, s.y, s.z);
    plane.rotation.y = s.ry;
    plane.renderOrder = 2;
    group.add(plane);
    // panneau support sombre derrière l'enseigne
    if (!s.vertical) {
      const back = new THREE.Mesh(new THREE.PlaneGeometry(s.w * 1.02, s.h * 1.05), signBackMat);
      back.position.copy(plane.position);
      back.rotation.y = s.ry;
      back.translateZ(-0.05);
      group.add(back);
    }
  }

  return {
    group, colliders, aviation, treeSpots,
    update(night, t) {
      neonMat.color.setScalar(0.9 + night * 5.5);
      // léger scintillement de certains tubes la nuit
      crownMat.color.setScalar(0.6 + night * 4.0);
      for (let i = 0; i < signMats.length; i++) {
        const flick = i % 5 === 0 && night > 0.5 ? (Math.sin(t * 23 + i) > 0.96 ? 0.3 : 1) : 1;
        signMats[i].color.setScalar((0.55 + night * 4.2) * flick);
      }
    },
  };
}

let roofTex = {};
let roofMat = null;
const signBackMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6, metalness: 0.4 });
export function setRoofTextures(t) { roofTex = t; }
function roofMaterial() {
  if (!roofMat) {
    roofMat = new THREE.MeshStandardMaterial({ map: roofTex.roofMap, normalMap: roofTex.roofNormal, roughness: 0.92, metalness: 0, vertexColors: true });
  }
  return roofMat;
}

function verticalSign(text, color) {
  const h = 1024, w = 256;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  const n = text.length;
  const step = h / n;
  const fs = Math.min(w * 0.8, step * 0.82);
  ctx.font = `700 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < n; i++) {
    const y = step * (i + 0.5);
    ctx.shadowColor = color; ctx.shadowBlur = 26; ctx.strokeStyle = color; ctx.lineWidth = 12;
    ctx.strokeText(text[i], w / 2, y);
    ctx.shadowBlur = 8; ctx.lineWidth = 5; ctx.strokeStyle = '#fff';
    ctx.strokeText(text[i], w / 2, y);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---- utilitaires
function centroid(pts) { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } return [x / pts.length, z / pts.length]; }
function bbox(pts) { const e = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }; for (const [x, z] of pts) { e.x0 = Math.min(e.x0, x); e.x1 = Math.max(e.x1, x); e.z0 = Math.min(e.z0, z); e.z1 = Math.max(e.z1, z); } return e; }
function pick(r, arr) { return arr[Math.floor(r() * arr.length) % arr.length]; }
function snap(v, m) { return Math.max(m * 2, Math.floor(v / m) * m); }
function shade(r, a, b) { const k = a + r() * (b - a); const w = r() * 0.06; return [k, k - w * 0.3, k - w]; }
export function hexToLin(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
function scatter(x0, z0, x1, z1, n, r) {
  const out = [];
  if (x1 - x0 < 2 || z1 - z0 < 2) return out;
  for (let i = 0; i < n; i++) out.push([x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)]);
  return out;
}

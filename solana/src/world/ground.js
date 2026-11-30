// Sol : chaussée, trottoirs, marquages, plage, quais, digues et relief lointain.
import * as THREE from 'three';
import { GeoBuilder, rectPts } from '../util/geo.js';
import { XS, ZS, HALF_ROAD, CURB_H, LAND, BEACH_X0, SEA_Y, beachHeight, shoreX } from './layout.js';
import { lampLighting, macroVariation, patch } from '../render/patches.js';
import { fbm, rng } from '../util/noise.js';

export function buildGround(T, blocks, proms) {
  const group = new THREE.Group();
  group.name = 'ground';

  // ---------------- Chaussée
  const rx0 = XS[0] - HALF_ROAD, rx1 = XS[XS.length - 1] + HALF_ROAD;
  const rz0 = ZS[0] - HALF_ROAD, rz1 = ZS[ZS.length - 1] + HALF_ROAD;
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: T.asphaltMap, normalMap: T.asphaltNormal, roughnessMap: T.asphaltORM, roughness: 1, metalness: 0,
  });
  asphaltMat.normalScale.set(0.9, 0.9);
  macroVariation(asphaltMat, { scale: 0.011, amount: 0.22, roughAmt: 0.3 });
  lampLighting(asphaltMat);
  {
    const g = new GeoBuilder();
    const s = 1 / 7;
    // découpé en tuiles pour un meilleur culling des ombres
    const step = 110;
    for (let x = rx0; x < rx1; x += step) {
      for (let z = rz0; z < rz1; z += step) {
        const xa = x, xb = Math.min(rx1, x + step), za = z, zb = Math.min(rz1, z + step);
        g.quad([xa, 0, za, xa * s, -za * s], [xb, 0, za, xb * s, -za * s], [xb, 0, zb, xb * s, -zb * s], [xa, 0, zb, xa * s, -zb * s], [0, 1, 0]);
      }
    }
    const m = new THREE.Mesh(g.build(), asphaltMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------------- Îlots surélevés (trottoirs), bordures, parcs
  const paveMat = new THREE.MeshStandardMaterial({ map: T.paveMap, normalMap: T.paveNormal, roughnessMap: T.paveORM, roughness: 1, metalness: 0 });
  macroVariation(paveMat, { scale: 0.02, amount: 0.15, roughAmt: 0.15 });
  lampLighting(paveMat);
  const curbMat = new THREE.MeshStandardMaterial({ map: T.concreteMap, normalMap: T.concreteNormal, roughness: 0.8, metalness: 0 });
  lampLighting(curbMat);
  const grassMat = new THREE.MeshStandardMaterial({ map: T.grassMap, normalMap: T.grassNormal, roughness: 0.95, metalness: 0 });
  macroVariation(grassMat, { scale: 0.03, amount: 0.25, roughAmt: 0.05 });
  lampLighting(grassMat);

  const pave = new GeoBuilder(), curb = new GeoBuilder(), grass = new GeoBuilder();
  const ps = 1 / 6;
  const slab = (x0, z0, x1, z1, top, b = pave, sides = true) => {
    b.quad([x0, top, z0, x0 * ps, -z0 * ps], [x1, top, z0, x1 * ps, -z0 * ps], [x1, top, z1, x1 * ps, -z1 * ps], [x0, top, z1, x0 * ps, -z1 * ps], [0, 1, 0]);
    if (sides) {
      // bordure de trottoir arrondie (chanfrein) + face verticale
      const c = 0.05;
      curb.prismSides(rectPts(x0, z0, x1, z1), 0, top - c, { tileW: 3, tileH: 3 });
      const inner = rectPts(x0 + c, z0 + c, x1 - c, z1 - c);
      const outer = rectPts(x0, z0, x1, z1);
      for (let i = 0; i < 4; i++) {
        const a = outer[i], bb = outer[(i + 1) % 4], ci = inner[(i + 1) % 4], d = inner[i];
        const nx = (a[0] + bb[0]) / 2 - (x0 + x1) / 2, nz = (a[1] + bb[1]) / 2 - (z0 + z1) / 2;
        const l = Math.hypot(nx, nz);
        curb.quad([a[0], top - c, a[1], 0, 0], [bb[0], top - c, bb[1], 1, 0], [ci[0], top, ci[1], 1, 0.05], [d[0], top, d[1], 0, 0.05], [nx / l * 0.7, 0.7, nz / l * 0.7]);
      }
    }
  };
  for (const b of blocks) {
    if (b.type === 'park') {
      const w = 4.5;
      slab(b.x0, b.z0, b.x1, b.z0 + w, CURB_H);
      slab(b.x0, b.z1 - w, b.x1, b.z1, CURB_H);
      slab(b.x0, b.z0 + w, b.x0 + w, b.z1 - w, CURB_H);
      slab(b.x1 - w, b.z0 + w, b.x1, b.z1 - w, CURB_H);
      // pelouse + allées en croix
      const gx0 = b.x0 + w, gx1 = b.x1 - w, gz0 = b.z0 + w, gz1 = b.z1 - w;
      const cx = (gx0 + gx1) / 2, cz = (gz0 + gz1) / 2, pw = 2.2;
      const gs = 1 / 5;
      const gq = (x0, z0, x1, z1) => grass.quad([x0, CURB_H + 0.04, z0, x0 * gs, -z0 * gs], [x1, CURB_H + 0.04, z0, x1 * gs, -z0 * gs], [x1, CURB_H + 0.04, z1, x1 * gs, -z1 * gs], [x0, CURB_H + 0.04, z1, x0 * gs, -z1 * gs], [0, 1, 0]);
      gq(gx0, gz0, cx - pw, cz - pw); gq(cx + pw, gz0, gx1, cz - pw); gq(gx0, cz + pw, cx - pw, gz1); gq(cx + pw, cz + pw, gx1, gz1);
      slab(cx - pw, gz0, cx + pw, gz1, CURB_H + 0.02, pave, false);
      slab(gx0, cz - pw, cx - pw, cz + pw, CURB_H + 0.02, pave, false);
      slab(cx + pw, cz - pw, gx1, cz + pw, CURB_H + 0.02, pave, false);
      const below = 0.03;
      pave.quad([gx0, below, gz0, 0, 0], [gx1, below, gz0, 1, 0], [gx1, below, gz1, 1, 1], [gx0, below, gz1, 0, 1], [0, 1, 0]);
    } else {
      slab(b.x0, b.z0, b.x1, b.z1, CURB_H);
    }
  }
  for (const p of proms) slab(p.x0, p.z0, p.x1, p.z1, CURB_H);

  // Quais (ouest, nord, sud) : murs verticaux jusqu'à l'eau
  const quay = (x0, z0, x1, z1, nx, nz) => {
    curb.quad([x0, CURB_H, z0, 0, 0], [x1, CURB_H, z1, Math.hypot(x1 - x0, z1 - z0) / 3, 0], [x1, SEA_Y - 5, z1, Math.hypot(x1 - x0, z1 - z0) / 3, 2.2], [x0, SEA_Y - 5, z0, 0, 2.2], [nx, 0, nz]);
  };
  quay(LAND.minX, LAND.minZ, LAND.minX, LAND.maxZ, -1, 0);
  quay(LAND.minX, LAND.minZ, BEACH_X0, LAND.minZ, 0, -1);
  quay(LAND.minX, LAND.maxZ, BEACH_X0, LAND.maxZ, 0, 1);
  // bord de la promenade côté plage (petit muret)
  curb.prismSides(rectPts(BEACH_X0 - 0.6, LAND.minZ, BEACH_X0, LAND.maxZ), CURB_H, CURB_H + 0.55, { tileW: 3, tileH: 3 });
  curb.cap(rectPts(BEACH_X0 - 0.6, LAND.minZ, BEACH_X0, LAND.maxZ), CURB_H + 0.55, true, 0.3);
  curb.quad([BEACH_X0, CURB_H, LAND.minZ, 0, 0], [BEACH_X0, CURB_H, LAND.maxZ, 400, 0], [BEACH_X0, SEA_Y - 2, LAND.maxZ, 400, 1], [BEACH_X0, SEA_Y - 2, LAND.minZ, 0, 1], [1, 0, 0]);

  for (const [b, mat] of [[pave, paveMat], [curb, curbMat], [grass, grassMat]]) {
    const m = new THREE.Mesh(b.build(), mat);
    m.receiveShadow = true; m.castShadow = mat === curbMat;
    group.add(m);
  }

  // ---------------- Marquages au sol
  const markMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.markWear, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  lampLighting(markMat);
  const mk = new GeoBuilder({ color: true });
  const Y = 0.012;
  const WHITE = [0.85, 0.85, 0.82], YELLOW = [0.85, 0.6, 0.08];
  // ligne (le long de l'axe 'z' si vertical) : rectangle aligné
  const rectXZ = (x0, z0, x1, z1, col) => {
    mk.col = col;
    const s = 0.25;
    mk.quad([x0, Y, z0, x0 * s, z0 * s], [x1, Y, z0, x1 * s, z0 * s], [x1, Y, z1, x1 * s, z1 * s], [x0, Y, z1, x0 * s, z1 * s], [0, 1, 0]);
  };
  const lineAlong = (vertical, fixed, off, a, b, w, col, dash = 0, gap = 0) => {
    const segs = [];
    if (!dash) segs.push([a, b]);
    else for (let t = a; t < b; t += dash + gap) segs.push([t, Math.min(b, t + dash)]);
    for (const [s0, s1] of segs) {
      if (vertical) rectXZ(fixed + off - w / 2, s0, fixed + off + w / 2, s1, col);
      else rectXZ(s0, fixed + off - w / 2, s1, fixed + off + w / 2, col);
    }
  };
  const SEG_IN = 11.6;
  const roads = [
    ...XS.map((x) => ({ vertical: true, fixed: x, nodes: ZS })),
    ...ZS.map((z) => ({ vertical: false, fixed: z, nodes: XS })),
  ];
  for (const rd of roads) {
    const { vertical, fixed, nodes } = rd;
    for (let k = 0; k < nodes.length - 1; k++) {
      const a = nodes[k] + SEG_IN, b = nodes[k + 1] - SEG_IN;
      lineAlong(vertical, fixed, -0.16, a, b, 0.12, YELLOW);
      lineAlong(vertical, fixed, 0.16, a, b, 0.12, YELLOW);
      lineAlong(vertical, fixed, -3.5, a + 1, b, 0.12, WHITE, 3, 6);
      lineAlong(vertical, fixed, 3.5, a + 1, b, 0.12, WHITE, 3, 6);
      lineAlong(vertical, fixed, -6.5, nodes[k] + 7, nodes[k + 1] - 7, 0.15, WHITE);
      lineAlong(vertical, fixed, 6.5, nodes[k] + 7, nodes[k + 1] - 7, 0.15, WHITE);
      // lignes d'arrêt (circulation à droite)
      const stopW = 0.45;
      if (vertical) {
        rectXZ(fixed - 6.6, b - stopW, fixed - 0.3, b, WHITE);   // vers +z : côté x-
        rectXZ(fixed + 0.3, a, fixed + 6.6, a + stopW, WHITE);   // vers -z : côté x+
      } else {
        rectXZ(b - stopW, fixed + 0.3, b, fixed + 6.6, WHITE);   // vers +x : côté z+
        rectXZ(a, fixed - 6.6, a + stopW, fixed - 0.3, WHITE);
      }
    }
    // passages piétons (zébras) de part et d'autre de chaque carrefour
    for (let k = 0; k < nodes.length; k++) {
      for (const dir of [-1, 1]) {
        if ((k === 0 && dir < 0) || (k === nodes.length - 1 && dir > 0)) continue;
        const c0 = nodes[k] + dir * 7.9, c1 = nodes[k] + dir * 10.9;
        const lo = Math.min(c0, c1), hi = Math.max(c0, c1);
        for (let s = -6.3; s < 6.3; s += 1.1) {
          if (vertical) rectXZ(fixed + s, lo, fixed + s + 0.55, hi, WHITE);
          else rectXZ(lo, fixed + s, hi, fixed + s + 0.55, WHITE);
        }
      }
    }
  }
  const marks = new THREE.Mesh(mk.build(), markMat);
  marks.receiveShadow = true;
  group.add(marks);

  // ---------------- Plage (sable mouillé près de l'eau, fond marin)
  const sandMat = new THREE.MeshStandardMaterial({ map: T.sandMap, normalMap: T.sandNormal, roughness: 1, metalness: 0, vertexColors: true });
  sandMat.normalScale.set(0.8, 0.8);
  macroVariation(sandMat, { scale: 0.02, amount: 0.12, roughAmt: 0.0 });
  patch(sandMat, 'wetsand', (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor *= mix(0.28, 1.0, smoothstep(0.55, 0.95, vColor.r));`);
  });
  {
    const x0 = BEACH_X0, x1 = 760, z0 = LAND.minZ - 40, z1 = LAND.maxZ + 40;
    const nx = 160, nz = 300;
    const pos = [], col = [], uv = [], idx = [];
    for (let j = 0; j <= nz; j++) {
      const z = z0 + (z1 - z0) * (j / nz);
      for (let i = 0; i <= nx; i++) {
        const t = i / nx;
        const x = x0 + (x1 - x0) * (t * t * 0.55 + t * 0.45); // plus dense près de la promenade/rivage
        const y = beachHeight(x, z) + (x > BEACH_X0 + 6 ? (fbm(x * 0.03, z * 0.03, 1e6, 3, 3) - 0.5) * 0.35 * Math.max(0, Math.min(1, (shoreX(z) - x) / 30)) : 0);
        pos.push(x, y, z);
        uv.push(x / 7, -z / 7);
        const above = y - SEA_Y;
        let c;
        if (above > 0.5) c = [1, 1, 1];
        else if (above > -0.05) { const k = (above + 0.05) / 0.55; c = [0.55 + 0.45 * k, 0.53 + 0.47 * k, 0.5 + 0.5 * k]; }
        else { const k = Math.min(1, -above / 5); c = [0.5 - 0.15 * k, 0.5 - 0.1 * k, 0.48 - 0.1 * k]; }
        col.push(c[0], c[1], c[2]);
      }
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, sandMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------------- Digues en enrochement aux extrémités de la plage
  {
    const rockGeo = new THREE.DodecahedronGeometry(1, 1);
    const p = rockGeo.attributes.position;
    const r = rng(5);
    for (let i = 0; i < p.count; i++) {
      const k = 0.8 + 0.35 * fbm(p.getX(i) * 2 + 5, p.getY(i) * 2 + p.getZ(i), 1e6, 2, 2);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, map: T.concreteMap, normalMap: T.concreteNormal, roughness: 0.9 });
    const N = 2 * 60 * 3;
    const inst = new THREE.InstancedMesh(rockGeo, rockMat, N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
    let n = 0;
    for (const zc of [LAND.minZ - 6, LAND.maxZ + 6]) {
      for (let i = 0; i < 60; i++) {
        for (let row = 0; row < 3; row++) {
          const x = BEACH_X0 + 2 + i * 4.2 + r() * 2;
          const z = zc + (row - 1) * 3.2 + (r() - 0.5) * 1.5;
          const sc = 1.6 + r() * 1.4 - (row !== 1 ? 0.4 : 0);
          const y = Math.max(beachHeight(x, z), SEA_Y - 3) + (row === 1 ? 0.6 : -0.2) - i * 0.015;
          e.set(r() * 6, r() * 6, r() * 6); q.setFromEuler(e);
          s.set(sc * (1 + r() * 0.4), sc, sc * (1 + r() * 0.3));
          m4.compose(v.set(x, y, z), q, s);
          inst.setMatrixAt(n++, m4);
        }
      }
    }
    inst.count = n;
    inst.castShadow = true; inst.receiveShadow = true;
    group.add(inst);
  }

  // ---------------- Relief lointain (collines, îles) pour l'horizon
  {
    const size = 16000, seg = 200;
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const col = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const d = Math.hypot(x + 100, z * 0.8);
      let mask = smooth(1500, 2600, d) * smooth(1400, -300, x);
      // îles au nord-est et au sud
      mask = Math.max(mask, smooth(900, 300, Math.hypot(x - 1800, z + 3200)), smooth(700, 200, Math.hypot(x - 900, z - 3600)));
      const n = fbm(x * 0.00055 + 10, z * 0.00055, 1e6, 6, 7);
      const ridge = 1 - Math.abs(fbm(x * 0.0009, z * 0.0009 + 4, 1e6, 4, 9) * 2 - 1);
      const h = mask * (n * 320 + ridge * 190 - 60) + SEA_Y - 14 * (1 - mask) - 2;
      p.setY(i, h);
      const above = h - SEA_Y;
      const rock = Math.min(1, Math.max(0, (h - 140) / 120));
      let c = above < 4 ? [0.62, 0.56, 0.42] : [0.16 + rock * 0.3, 0.24 + rock * 0.18, 0.11 + rock * 0.2];
      col.push(...c);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    m.receiveShadow = false;
    m.name = 'terrain';
    group.add(m);
  }

  return { group };
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

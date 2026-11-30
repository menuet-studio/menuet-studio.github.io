// Palmiers (tronc annelé + palmes animées par le vent), arbres feuillus, haies.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../util/noise.js';
import { G, patch, lampLighting } from '../render/patches.js';

function windPatch(mat, amp = 1) {
  return patch(mat, 'wind' + amp, (sh) => {
    sh.uniforms.uTime = G.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aBend;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float ph = ip.x * 0.11 + ip.z * 0.07;
          float gust = 0.6 + 0.4 * sin(uTime * 0.35 + ph * 0.3);
          float w = aBend * ${amp.toFixed(2)} * gust;
          transformed.x += sin(uTime * 1.7 + ph) * 0.18 * w + 0.12 * w;
          transformed.z += cos(uTime * 1.3 + ph * 1.3) * 0.12 * w;
          transformed.y += sin(uTime * 2.3 + ph + position.x) * 0.06 * w;
        }`);
  });
}

// ---------------------------------------------------------------- Palmier
function palmVariant(r, frondCount, trunkH, lean) {
  // tronc : anneaux le long d'une courbe inclinée, rayon décroissant
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.2, trunkH * 0.55, 0),
    new THREE.Vector3(lean, trunkH, lean * 0.15),
  );
  const segs = 18, rad = 10;
  const pos = [], nor = [], uv = [], idx = [], bend = [];
  const frames = curve.computeFrenetFrames(segs, false);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPoint(t);
    const R = 0.3 * (1 - t * 0.38) + (t < 0.08 ? (0.08 - t) * 2.2 : 0);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      const N = frames.normals[i], B = frames.binormals[i];
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x, ny = Math.cos(a) * N.y + Math.sin(a) * B.y, nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(c.x + nx * R, c.y + ny * R, c.z + nz * R);
      nor.push(nx, ny, nz);
      uv.push(j / rad, t * trunkH / 1.2);
      bend.push(t * t * 0.25);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, b = a + rad + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trunk.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  trunk.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  trunk.setAttribute('aBend', new THREE.Float32BufferAttribute(bend, 1));
  trunk.setIndex(idx);

  // couronne de palmes : bandes courbes pliées en V
  const top = curve.getPoint(1);
  const fronds = [];
  for (let f = 0; f < frondCount; f++) {
    const young = f >= frondCount - 3;
    const az = (f / frondCount) * Math.PI * 2 + r() * 0.4;
    const L = young ? 2.4 + r() * 0.8 : 3.8 + r() * 1.2;
    const up = young ? 0.9 + r() * 0.4 : 0.35 + r() * 0.35;
    const droop = young ? 0.2 : 1.1 + r() * 0.6;
    const W = young ? 0.55 : 0.95;
    const n = 10;
    const P = [], Nn = [], U = [], I = [], Bd = [];
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const s = t * L;
      // la palme monte puis retombe (parabole)
      const y = up * s - droop * s * s / L;
      const cx = top.x + dir.x * s * 0.95, cz = top.z + dir.z * s * 0.95, cy = top.y + y;
      const w = W * Math.sin(Math.min(1, t * 1.1 + 0.05) * Math.PI) * 0.5 + 0.05;
      const fold = 0.22 * w;
      const tangent = new THREE.Vector3(dir.x, up - 2 * droop * s / L, dir.z).normalize();
      const nrm = new THREE.Vector3().crossVectors(side, tangent).normalize();
      if (nrm.y < 0) nrm.negate();
      for (let k = -1; k <= 1; k++) {
        const px = cx + side.x * w * k, pz = cz + side.z * w * k, py = cy - (k === 0 ? -fold : fold);
        P.push(px, py, pz);
        // normale « gonflée » vers le haut et l'extérieur : éclairage doux du feuillage
        const nn = nrm.clone().multiplyScalar(0.7).add(new THREE.Vector3(dir.x * 0.3 + side.x * k * 0.3, 0.3, dir.z * 0.3 + side.z * k * 0.3)).normalize();
        Nn.push(nn.x, nn.y, nn.z);
        U.push((k + 1) / 2, t);
        Bd.push(0.3 + t * 1.6);
      }
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) {
      const a = i * 3 + k, b = a + 3;
      I.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('aBend', new THREE.Float32BufferAttribute(Bd, 1));
    g.setIndex(I);
    fronds.push(g);
  }
  // noix de coco
  const nut = new THREE.SphereGeometry(0.16, 8, 6);
  const nuts = [];
  for (let i = 0; i < 5; i++) {
    const g = nut.clone();
    const a = r() * Math.PI * 2;
    g.translate(top.x + Math.cos(a) * 0.28, top.y - 0.25 - r() * 0.15, top.z + Math.sin(a) * 0.28);
    g.deleteAttribute('uv');
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.setAttribute('aBend', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(0.2), 1));
    nuts.push(g);
  }
  return { trunk: mergeGeometries([trunk, ...nuts]), crown: mergeGeometries(fronds), top };
}

export function buildVegetation(T, spots, settings) {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const colliders = [];
  const r = rng(2024);

  const trunkMat = new THREE.MeshStandardMaterial({ map: T.trunk.map, normalMap: T.trunk.normalMap, roughness: 0.95, metalness: 0 });
  windPatch(trunkMat, 0.6);
  lampLighting(trunkMat);
  const frondMat = new THREE.MeshStandardMaterial({
    map: T.frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, metalness: 0,
    alphaToCoverage: settings.msaa > 0, color: 0xd8e8c0,
  });
  windPatch(frondMat, 1);
  lampLighting(frondMat);
  const frondDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: T.frond, alphaTest: 0.45, side: THREE.DoubleSide });

  const variants = [];
  for (let v = 0; v < 4; v++) variants.push(palmVariant(r, 13 + v, 8.5 + v * 1.6, 0.6 + v * 0.55));

  const palmSpots = spots.palms;
  const perVar = variants.map(() => []);
  for (const p of palmSpots) perVar[Math.floor(r() * variants.length)].push(p);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  variants.forEach((vr, i) => {
    const list = perVar[i];
    if (!list.length) return;
    const tr = new THREE.InstancedMesh(vr.trunk, trunkMat, list.length);
    const cr = new THREE.InstancedMesh(vr.crown, frondMat, list.length);
    cr.customDepthMaterial = frondDepth;
    list.forEach((p, k) => {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const sc = 0.85 + r() * 0.35;
      s.set(sc, sc * (0.9 + r() * 0.25), sc);
      m4.compose(v3.set(p[0], p[2] ?? 0.16, p[1]), q, s);
      tr.setMatrixAt(k, m4); cr.setMatrixAt(k, m4);
      colliders.push({ x: p[0], z: p[1], r: 0.45 });
    });
    tr.castShadow = cr.castShadow = settings.shadows;
    tr.receiveShadow = cr.receiveShadow = true;
    tr.computeBoundingSphere(); cr.computeBoundingSphere();
    group.add(tr, cr);
  });

  // ---------------------------------------------------------------- Arbres feuillus (cartes de feuilles)
  const leafMats = T.leaves.map((tex) => {
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, alphaToCoverage: settings.msaa > 0 });
    windPatch(m, 0.25);
    lampLighting(m);
    return m;
  });
  const leafDepths = T.leaves.map((tex) => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5, side: THREE.DoubleSide }));
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3c, map: T.trunk.map, normalMap: T.trunk.normalMap, roughness: 1 });
  lampLighting(barkMat);

  function treeGeo(r, H, R, cards) {
    const geos = [];
    const P = [], N = [], U = [], I = [], Bd = [];
    const c = new THREE.Vector3(0, H, 0);
    for (let i = 0; i < cards; i++) {
      // position dans un ellipsoïde
      let x, y, z;
      do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; } while (x * x + y * y + z * z > 1);
      const p = new THREE.Vector3(x * R, y * R * 0.75, z * R).add(c);
      const sz = 1.3 + r() * 1.1;
      const nrm = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      const t1 = new THREE.Vector3().crossVectors(nrm, Math.abs(nrm.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0)).normalize();
      const t2 = new THREE.Vector3().crossVectors(nrm, t1);
      const base = P.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const v = p.clone().addScaledVector(t1, a * sz).addScaledVector(t2, b * sz);
        P.push(v.x, v.y, v.z);
        // normale sphérique : volume doux et lumineux
        const sn = v.clone().sub(c).normalize();
        N.push(sn.x, sn.y, sn.z);
        U.push((a + 1) / 2, (b + 1) / 2);
        Bd.push(0.4 + (v.y - H + R) / (2 * R));
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('aBend', new THREE.Float32BufferAttribute(Bd, 1));
    g.setIndex(I);
    const tk = new THREE.CylinderGeometry(0.16, 0.26, H, 8, 1, true);
    tk.translate(0, H / 2, 0);
    // branches principales
    const br = [];
    for (let k = 0; k < 4; k++) {
      const b = new THREE.CylinderGeometry(0.06, 0.12, R * 1.1, 5, 1, true);
      b.translate(0, R * 0.55, 0);
      b.rotateZ(0.7 + r() * 0.3);
      b.rotateY(k * Math.PI / 2 + r());
      b.translate(0, H * 0.75, 0);
      br.push(b);
    }
    const trunk = mergeGeometries([tk, ...br]);
    return { leaves: g, trunk };
  }
  const treeVars = [treeGeo(r, 4.5, 2.8, 70), treeGeo(r, 5.5, 3.4, 90), treeGeo(r, 3.6, 2.2, 55)];
  const treeSpots = spots.trees;
  const perT = treeVars.map(() => []);
  for (const p of treeSpots) perT[Math.floor(r() * treeVars.length)].push(p);
  treeVars.forEach((tv, i) => {
    const list = perT[i];
    if (!list.length) return;
    const mi = i % leafMats.length;
    const lv = new THREE.InstancedMesh(tv.leaves, leafMats[mi], list.length);
    lv.customDepthMaterial = leafDepths[mi];
    const tk = new THREE.InstancedMesh(tv.trunk, barkMat, list.length);
    list.forEach((p, k) => {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const sc = 0.8 + r() * 0.5;
      m4.compose(v3.set(p[0], 0.16, p[1]), q, s.set(sc, sc, sc));
      lv.setMatrixAt(k, m4); tk.setMatrixAt(k, m4);
      colliders.push({ x: p[0], z: p[1], r: 0.35 });
    });
    lv.castShadow = tk.castShadow = settings.shadows;
    lv.receiveShadow = tk.receiveShadow = true;
    lv.computeBoundingSphere(); tk.computeBoundingSphere();
    group.add(lv, tk);
  });

  // ---------------------------------------------------------------- Haies / buissons
  if (spots.bushes.length) {
    const bush = treeGeo(r, 0.5, 0.9, 22).leaves;
    const bm = new THREE.InstancedMesh(bush, leafMats[1 % leafMats.length], spots.bushes.length);
    bm.customDepthMaterial = leafDepths[1 % leafDepths.length];
    spots.bushes.forEach((p, k) => {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const sc = 0.7 + r() * 0.6;
      m4.compose(v3.set(p[0], 0.16, p[1]), q, s.set(sc * 1.3, sc, sc * 1.3));
      bm.setMatrixAt(k, m4);
    });
    bm.castShadow = settings.shadows; bm.receiveShadow = true;
    bm.computeBoundingSphere();
    group.add(bm);
  }

  return { group, colliders };
}

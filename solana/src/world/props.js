// Mobilier urbain : lampadaires (avec cônes de lumière), feux tricolores dynamiques,
// bancs, poubelles, bouches d'incendie, garde-corps, mobilier de plage, balises aériennes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { XS, ZS, LAMP_OFF, LAMP_STEP, LAMP_H, LAND, BEACH_X0, CURB_H, HALF_ROAD, beachHeight, shoreX } from './layout.js';
import { G, lampLighting } from '../render/patches.js';
import { rng } from '../util/noise.js';

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(1, 1, 1), tmpV = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

function inst(geo, mat, list, { shadow = true, colors = null } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach((t, i) => m.setMatrixAt(i, t));
  m.count = list.length;
  if (colors) colors.forEach((c, i) => m.setColorAt(i, c));
  m.castShadow = shadow; m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}
function mat4(x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) {
  tmpQ.setFromAxisAngle(UP, ry);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQ, new THREE.Vector3(sx, sy, sz));
}

export function signalPhase(i, j, time) {
  const off = ((i * 7 + j * 13) % 10) * 3;
  const t = (time + off) % 32;
  // axe z (routes verticales) puis axe x
  const z = t < 13 ? 'g' : t < 16 ? 'y' : 'r';
  const x = t < 16 ? 'r' : t < 29 ? 'g' : t < 32 ? 'y' : 'r';
  return { z, x };
}

export function buildProps(T, settings, blocks) {
  const group = new THREE.Group();
  group.name = 'props';
  const colliders = [];
  const r = rng(99);
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.45, metalness: 0.85 });
  lampLighting(metal);
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5, metalness: 0.6 });
  lampLighting(darkMetal);

  // ---------------- Lampadaires
  const lamps = [];
  const addLamp = (hx, hz, dirx, dirz) => {
    // tête en (hx, hz) ; le mât est 1,1 m en retrait côté trottoir
    const px = hx + dirx * 1.1, pz = hz + dirz * 1.1;
    lamps.push({ hx, hz, px, pz, ry: Math.atan2(-dirz, dirx) });
    colliders.push({ x: px, z: pz, r: 0.25 });
  };
  for (const X of XS) {
    for (const sd of [-1, 1]) {
      for (let z = ZS[0] + LAMP_STEP / 2; z < ZS[ZS.length - 1]; z += LAMP_STEP) addLamp(X + sd * LAMP_OFF, z, sd, 0);
    }
  }
  for (const Z of ZS) {
    for (const sd of [-1, 1]) {
      for (let x = XS[0] + LAMP_STEP / 2; x < XS[XS.length - 1]; x += LAMP_STEP) addLamp(x, Z + sd * LAMP_OFF, 0, sd);
    }
  }
  {
    const pole = new THREE.CylinderGeometry(0.07, 0.12, LAMP_H, 8);
    pole.translate(0, LAMP_H / 2, 0);
    const base = new THREE.CylinderGeometry(0.2, 0.24, 0.7, 8); base.translate(0, 0.35, 0);
    const arm = new THREE.CylinderGeometry(0.045, 0.05, 1.35, 6); arm.rotateZ(Math.PI / 2 - 0.12); arm.translate(-0.6, LAMP_H - 0.05, 0);
    const head = new THREE.BoxGeometry(0.75, 0.16, 0.34); head.translate(-1.15, LAMP_H - 0.12, 0);
    const poleGeo = mergeGeometries([pole, base, arm, head]);
    const lens = new THREE.BoxGeometry(0.62, 0.03, 0.26); lens.translate(-1.15, LAMP_H - 0.215, 0);
    const pm = [], lm = [];
    for (const l of lamps) {
      // le modèle a la tête vers -x local : on oriente vers la route
      const m = mat4(l.px, CURB_H, l.pz, l.ry);
      pm.push(m); lm.push(m);
    }
    group.add(inst(poleGeo, metal, pm));
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffe0b0 });
    group.add(inst(lens, lensMat, lm, { shadow: false }));
    // cônes de lumière volumétrique (brume nocturne)
    let coneMat = null;
    if (settings.preset === 'ultra' || settings.preset === 'high') {
      const cone = new THREE.CylinderGeometry(0.3, 3.8, LAMP_H - 0.3, 20, 1, true);
      cone.translate(-1.15, (LAMP_H - 0.3) / 2, 0);
      coneMat = new THREE.ShaderMaterial({
        uniforms: { uI: { value: 0 } },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying float vH;
          void main(){ vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0);
          vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); vH = position.y / ${(LAMP_H - 0.3).toFixed(2)};
          gl_Position = projectionMatrix * viewMatrix * wp; }`,
        fragmentShader: `uniform float uI; varying vec3 vN; varying vec3 vV; varying float vH;
          void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float g = mix(0.15, 1.0, vH);
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * f * g * uI * 0.05, 1.0); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const cm = inst(cone, coneMat, lm, { shadow: false });
      cm.castShadow = false; cm.receiveShadow = false;
      cm.renderOrder = 3;
      group.add(cm);
    }
    group.userData.lamp = { lensMat, coneMat };
  }

  // ---------------- Feux tricolores
  const heads = [];
  for (let i = 0; i < XS.length; i++) {
    for (let j = 0; j < ZS.length; j++) {
      const X = XS[i], Z = ZS[j];
      const approaches = [];
      if (j > 0) approaches.push([0, 1, 'z']);              // vers +z
      if (j < ZS.length - 1) approaches.push([0, -1, 'z']);
      if (i > 0) approaches.push([1, 0, 'x']);
      if (i < XS.length - 1) approaches.push([-1, 0, 'x']);
      for (const [dx, dz, axis] of approaches) {
        const rx = -dz, rz = dx; // droite = (-dz, dx)
        const px = X - dx * 9.2 + rx * 8.8, pz = Z - dz * 9.2 + rz * 8.8;
        heads.push({ i, j, axis, px, pz, ry: Math.atan2(dz, -dx), dx, dz, rx, rz });
        colliders.push({ x: px, z: pz, r: 0.3 });
      }
    }
  }
  const sig = { heads, meshes: [] };
  {
    const pole = new THREE.CylinderGeometry(0.1, 0.13, 6.2, 8); pole.translate(0, 3.1, 0);
    const arm = new THREE.CylinderGeometry(0.06, 0.08, 5.2, 6); arm.rotateX(Math.PI / 2); arm.translate(0, 6.0, -2.6);
    const housing = new THREE.BoxGeometry(0.36, 1.05, 0.3); housing.translate(0, 5.4, -4.2);
    const visorG = [];
    for (let k = 0; k < 3; k++) { const v = new THREE.BoxGeometry(0.2, 0.04, 0.3); v.translate(-0.27, 5.9 - k * 0.34, -4.2); visorG.push(v); }
    const geo = mergeGeometries([pole, arm, housing, ...visorG]);
    // matrices : modèle orienté vers +z local (lentilles vers l'automobiliste) ; bras vers -z (au-dessus des voies)
    // repère local : x = sens de circulation, z = droite ; le bras (-z) passe au-dessus des voies
    const ms = heads.map((h) => {
      const m = new THREE.Matrix4();
      m.makeBasis(new THREE.Vector3(h.dx, 0, h.dz), UP, new THREE.Vector3(h.rx, 0, h.rz));
      m.setPosition(h.px, CURB_H, h.pz);
      return m;
    });
    group.add(inst(geo, darkMetal, ms));
    const lensGeo = new THREE.CircleGeometry(0.12, 14);
    const colorsOn = [new THREE.Color(5, 0.15, 0.08), new THREE.Color(5, 2.4, 0.1), new THREE.Color(0.2, 5, 1.6)];
    const lensMats = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0xffffff }));
    for (let k = 0; k < 3; k++) {
      const g = lensGeo.clone();
      // les lentilles sont sur la face du boîtier tournée vers l'automobiliste (après rotation -90°: +x local)
      g.rotateY(-Math.PI / 2);
      g.translate(-0.185, 5.74 - k * 0.34, -4.2);
      const im = inst(g, lensMats[k], ms, { shadow: false, colors: ms.map(() => new THREE.Color(0.05, 0.05, 0.05)) });
      im.castShadow = false;
      group.add(im);
      sig.meshes.push(im);
    }
    sig.colorsOn = colorsOn;
  }

  // ---------------- Mobilier de promenade : bancs, poubelles, garde-corps
  const benchM = [], binM = [], hydM = [];
  for (let z = LAND.minZ + 10; z < LAND.maxZ - 10; z += 22) {
    benchM.push(mat4(BEACH_X0 - 3, CURB_H, z, Math.PI / 2));
    if (r() < 0.5) binM.push(mat4(BEACH_X0 - 3, CURB_H, z + 3));
    benchM.push(mat4(LAND.minX + 6, CURB_H, z + 11, -Math.PI / 2));
  }
  for (let i = 0; i < XS.length; i++) for (let j = 0; j < ZS.length; j++) {
    if (r() < 0.35) { const x = XS[i] + 8.6, z = ZS[j] + 8.6; hydM.push(mat4(x, CURB_H, z)); colliders.push({ x, z, r: 0.25 }); }
  }
  {
    const seat = new THREE.BoxGeometry(1.8, 0.07, 0.5); seat.translate(0, 0.45, 0);
    const back = new THREE.BoxGeometry(1.8, 0.45, 0.06); back.rotateX(-0.2); back.translate(0, 0.75, -0.25);
    const legs = []; for (const x of [-0.8, 0.8]) { const l = new THREE.BoxGeometry(0.08, 0.45, 0.5); l.translate(x, 0.22, 0); legs.push(l); }
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.7 });
    lampLighting(wood);
    group.add(inst(mergeGeometries([seat, back]), wood, benchM));
    group.add(inst(mergeGeometries(legs), darkMetal, benchM));
    const bin = new THREE.CylinderGeometry(0.28, 0.25, 0.95, 12); bin.translate(0, 0.48, 0);
    group.add(inst(bin, new THREE.MeshStandardMaterial({ color: 0x2c4a3a, roughness: 0.5, metalness: 0.5 }), binM));
    const hy = mergeGeometries([new THREE.CylinderGeometry(0.13, 0.15, 0.6, 10).translate(0, 0.3, 0), new THREE.SphereGeometry(0.14, 10, 6).translate(0, 0.62, 0), new THREE.CylinderGeometry(0.05, 0.05, 0.45, 6).rotateZ(Math.PI / 2).translate(0, 0.42, 0)]);
    const hyMat = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.45, metalness: 0.2 });
    lampLighting(hyMat);
    group.add(inst(hy, hyMat, hydM));
  }
  {
    // garde-corps des quais
    const posts = [], rails = [];
    const addRail = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 2.2);
      const ry = Math.atan2(-(z1 - z0), x1 - x0);
      for (let k = 0; k <= n; k++) { const t = k / n; posts.push(mat4(x0 + (x1 - x0) * t, CURB_H, z0 + (z1 - z0) * t)); }
      rails.push(mat4((x0 + x1) / 2, CURB_H, (z0 + z1) / 2, ry, len, 1, 1));
    };
    addRail(LAND.minX + 0.3, LAND.minZ + 0.3, LAND.minX + 0.3, LAND.maxZ - 0.3);
    addRail(LAND.minX + 0.3, LAND.minZ + 0.3, BEACH_X0 - 0.3, LAND.minZ + 0.3);
    addRail(LAND.minX + 0.3, LAND.maxZ - 0.3, BEACH_X0 - 0.3, LAND.maxZ - 0.3);
    const post = new THREE.CylinderGeometry(0.035, 0.035, 1.05, 6); post.translate(0, 0.52, 0);
    const rail = mergeGeometries([new THREE.BoxGeometry(1, 0.06, 0.06).translate(0, 1.05, 0), new THREE.BoxGeometry(1, 0.03, 0.03).translate(0, 0.55, 0)]);
    const steel = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.25, metalness: 1 });
    group.add(inst(post, steel, posts, { shadow: false }));
    group.add(inst(rail, steel, rails, { shadow: false }));
  }

  // ---------------- Plage : parasols, transats, postes de secours
  {
    const umbM = [], umbC = [], loungM = [];
    const cols = ['#e8414f', '#f7f3ea', '#1f7fbf', '#f2b33a', '#2aa39a', '#ff7aa8'].map((c) => new THREE.Color(c));
    for (let z = LAND.minZ + 30; z < LAND.maxZ - 30; z += 9 + r() * 10) {
      if (r() < 0.25) continue;
      const xs = shoreX(z);
      const x = BEACH_X0 + 22 + r() * (xs - BEACH_X0 - 40);
      const y = beachHeight(x, z);
      umbM.push(mat4(x, y, z, r() * 6, 1, 1, 1));
      umbC.push(cols[(r() * cols.length) | 0]);
      for (const o of [-1.1, 1.1]) loungM.push(mat4(x + 1.6, beachHeight(x + 1.6, z + o), z + o, Math.PI / 2 + (r() - 0.5) * 0.3));
    }
    const canopy = new THREE.ConeGeometry(1.5, 0.55, 12, 1, true); canopy.translate(0, 2.35, 0);
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
    group.add(inst(canopy, umbMat, umbM, { colors: umbC }));
    const stick = new THREE.CylinderGeometry(0.025, 0.03, 2.5, 6); stick.translate(0, 1.2, 0);
    group.add(inst(stick, new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.4 }), umbM));
    const lounger = mergeGeometries([new THREE.BoxGeometry(0.62, 0.06, 1.3).translate(0, 0.3, 0.2), new THREE.BoxGeometry(0.62, 0.06, 0.65).rotateX(0.7).translate(0, 0.5, -0.65)]);
    group.add(inst(lounger, new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 }), loungM));
    // postes de secours colorés sur pilotis
    const towerM = [], towerC = [];
    const tc = ['#f6b3c8', '#9fe0d8', '#ffd66b', '#b9c8ff', '#ff9e7a'].map((c) => new THREE.Color(c));
    for (let k = 0; k < 6; k++) {
      const z = LAND.minZ + 110 + k * 210, x = shoreX(z) - 28;
      towerM.push(mat4(x, beachHeight(x, z), z, Math.PI / 2));
      towerC.push(tc[k % tc.length]);
      colliders.push({ x, z, r: 2 });
    }
    const hut = mergeGeometries([
      new THREE.BoxGeometry(3, 2.2, 2.6).translate(0, 3.4, 0),
      new THREE.BoxGeometry(3.6, 0.15, 3.2).translate(0, 4.6, 0),
      new THREE.BoxGeometry(3.4, 0.12, 4).translate(0, 2.25, 0.4),
      new THREE.BoxGeometry(1, 0.08, 2.8).rotateX(-0.6).translate(0, 1.2, 2.8),
    ]);
    const hutMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
    group.add(inst(hut, hutMat, towerM, { colors: towerC }));
    const stilts = [];
    for (const [x, z] of [[-1.3, -1.1], [1.3, -1.1], [-1.3, 1.1], [1.3, 1.1]]) stilts.push(new THREE.CylinderGeometry(0.09, 0.09, 2.3, 6).translate(x, 1.15, z));
    group.add(inst(mergeGeometries(stilts), new THREE.MeshStandardMaterial({ color: 0xdedad2, roughness: 0.6 }), towerM));
  }

  return {
    group, colliders, signals: sig, lamps,
    update(time, night, lampI) {
      const ld = group.userData.lamp;
      ld.lensMat.color.setRGB(1, 0.86, 0.66).multiplyScalar(0.35 + lampI * 9);
      if (ld.coneMat) ld.coneMat.uniforms.uI.value = lampI;
      // feux : mise à jour des couleurs d'instance selon la phase de chaque carrefour
      const off = new THREE.Color(0.05, 0.045, 0.04);
      const meshes = sig.meshes;
      for (let h = 0; h < heads.length; h++) {
        const hd = heads[h];
        const ph = signalPhase(hd.i, hd.j, time)[hd.axis];
        const k = ph === 'r' ? 0 : ph === 'y' ? 1 : 2;
        for (let c = 0; c < 3; c++) meshes[c].setColorAt(h, c === k ? sig.colorsOn[c] : off);
      }
      for (const m of meshes) m.instanceColor.needsUpdate = true;
    },
  };
}

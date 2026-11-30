// Modèles de voitures procéduraux : carrosserie sculptée (profil extrudé + déformations),
// vitrages, habitacle, optiques, jantes détaillées. Repère local : avant = +x, droite = +z.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const MODEL_SPECS = {
  coupe: { L: 4.55, W: 1.96, wheelR: 0.35, wheelW: 0.28, wb: 2.68, fo: 0.95, gc: 0.13, belt: 0.86, roof: 1.22, nose: 0.6, deck: 0.92, cabF: 0.72, cabR: -1.35, ws: 1.05, rs: 0.95, gw: 0.8 },
  sedan: { L: 4.85, W: 1.86, wheelR: 0.33, wheelW: 0.24, wb: 2.85, fo: 0.95, gc: 0.15, belt: 0.95, roof: 1.45, nose: 0.72, deck: 1.0, cabF: 0.95, cabR: -1.45, ws: 0.85, rs: 0.65, gw: 0.84 },
  suv: { L: 4.8, W: 1.97, wheelR: 0.38, wheelW: 0.26, wb: 2.86, fo: 0.92, gc: 0.22, belt: 1.12, roof: 1.75, nose: 0.92, deck: 1.15, cabF: 0.95, cabR: -2.05, ws: 0.62, rs: 0.18, gw: 0.86 },
  taxi: { L: 4.85, W: 1.86, wheelR: 0.33, wheelW: 0.24, wb: 2.85, fo: 0.95, gc: 0.15, belt: 0.95, roof: 1.45, nose: 0.72, deck: 1.0, cabF: 0.95, cabR: -1.45, ws: 0.85, rs: 0.65, gw: 0.84, taxi: true },
};

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

function bodyGeometry(s) {
  const xF = s.L / 2, xR = -s.L / 2;
  const wf = xF - s.fo, wr = wf - s.wb;
  const ra = s.wheelR + 0.1;
  const gc = s.gc + 0.05;
  const alpha = Math.asin(Math.min(0.95, (s.wheelR - gc) / ra));
  const sh = new THREE.Shape();
  sh.moveTo(xR + 0.2, gc);
  sh.lineTo(wr - ra * Math.cos(alpha), gc);
  sh.absarc(wr, s.wheelR, ra, Math.PI + alpha, -alpha, true);
  sh.lineTo(wf - ra * Math.cos(alpha), gc);
  sh.absarc(wf, s.wheelR, ra, Math.PI + alpha, -alpha, true);
  sh.lineTo(xF - 0.28, gc);
  sh.quadraticCurveTo(xF - 0.02, gc, xF - 0.02, gc + 0.22);
  sh.lineTo(xF, s.nose - 0.12);
  sh.quadraticCurveTo(xF, s.nose, xF - 0.18, s.nose + 0.01);
  sh.quadraticCurveTo(s.cabF + 0.55, s.belt - 0.03, s.cabF, s.belt);
  sh.lineTo(s.cabR, s.belt + 0.01);
  sh.quadraticCurveTo(xR + 0.25, s.deck + 0.03, xR + 0.1, s.deck);
  sh.quadraticCurveTo(xR - 0.02, s.deck - 0.02, xR - 0.02, s.deck - 0.2);
  sh.lineTo(xR, gc + 0.22);
  sh.quadraticCurveTo(xR, gc, xR + 0.2, gc);
  const bevel = 0.11;
  const depth = s.W - 2 * bevel;
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.06, bevelSegments: 5, curveSegments: 18, steps: 1 });
  g.translate(0, 0, -depth / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const sx = Math.abs(x) / (s.L / 2);
    // galbe des flancs (tumblehome), effilement avant/arrière en plan
    z *= 1 - 0.07 * smooth(s.belt - 0.3, s.belt + 0.02, y);
    z *= 1 - 0.09 * smooth(0.72, 1.02, sx);
    z *= 1 - 0.035 * smooth(gc + 0.25, gc, y);
    // capot légèrement bombé
    if (y > s.nose - 0.15 && x > s.cabF) y += 0.03 * (1 - Math.pow(z / (s.W / 2), 2));
    p.setXYZ(i, x, y, z);
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

function greenhouse(s) {
  const sh = new THREE.Shape();
  const y0 = s.belt - 0.03;
  sh.moveTo(s.cabR, y0);
  sh.quadraticCurveTo(s.cabR + s.rs * 0.55, s.roof - 0.02, s.cabR + s.rs, s.roof);
  sh.lineTo(s.cabF - s.ws, s.roof);
  sh.quadraticCurveTo(s.cabF - s.ws * 0.4, s.roof - 0.03, s.cabF, y0);
  sh.lineTo(s.cabR, y0);
  const W = s.W * s.gw;
  const bevel = 0.05;
  const g = new THREE.ExtrudeGeometry(sh, { depth: W - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.03, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -(W - 2 * bevel) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = smooth(y0, s.roof, y);
    p.setZ(i, p.getZ(i) * (1 - 0.2 * t));
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

function roofPanel(s) {
  const sh = new THREE.Shape();
  const xa = s.cabR + s.rs * 0.8, xb = s.cabF - s.ws * 0.88;
  sh.moveTo(xa, s.roof - 0.05);
  sh.quadraticCurveTo(xa + 0.08, s.roof + 0.012, xa + 0.25, s.roof + 0.014);
  sh.lineTo(xb - 0.25, s.roof + 0.014);
  sh.quadraticCurveTo(xb - 0.08, s.roof + 0.012, xb, s.roof - 0.05);
  sh.lineTo(xa, s.roof - 0.05);
  const W = s.W * s.gw * 0.8 + 0.02;
  const g = new THREE.ExtrudeGeometry(sh, { depth: W - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.02, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -(W - 0.08) / 2);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
const clean = (g) => { const a = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(a.attributes)) if (k !== 'position' && k !== 'normal') a.deleteAttribute(k); return a; };
const merge = (list) => mergeGeometries(list.map(clean));

export function buildCarModel(name) {
  const s = MODEL_SPECS[name];
  const xF = s.L / 2, xR = -s.L / 2;
  const wf = xF - s.fo, wr = wf - s.wb;
  const hw = s.W / 2;
  const parts = {};
  parts.paint = merge([
    bodyGeometry(s), roofPanel(s),
    // rétroviseurs
    box(0.2, 0.12, 0.2, s.cabF - 0.2, s.belt + 0.1, hw * 0.93), box(0.2, 0.12, 0.2, s.cabF - 0.2, s.belt + 0.1, -hw * 0.93),
  ]);
  parts.glass = merge([greenhouse(s)]);
  // montants (B) noirs, calandre, bas de caisse, diffuseur, entourages
  parts.trim = merge([
    box(0.1, s.roof - s.belt - 0.06, s.W * s.gw * 0.9 + 0.01, (s.cabF + s.cabR) / 2 - 0.1, (s.roof + s.belt) / 2, 0),
    box(0.06, 0.2, s.W * 0.55, xF - 0.02, s.gc + 0.35, 0),
    box(0.08, 0.14, s.W * 0.78, xF - 0.06, s.gc + 0.14, 0),
    box(0.06, 0.16, s.W * 0.72, xR + 0.03, s.gc + 0.14, 0),
    box(s.wb - 2 * s.wheelR - 0.25, 0.08, 0.05, (wf + wr) / 2, s.gc + 0.08, hw - 0.02),
    box(s.wb - 2 * s.wheelR - 0.25, 0.08, 0.05, (wf + wr) / 2, s.gc + 0.08, -hw + 0.02),
  ]);
  // habitacle (vu à travers les vitres)
  const seats = [];
  for (const zz of [-0.4, 0.4]) {
    seats.push(box(0.55, 0.14, 0.5, s.cabF - 1.35, s.belt - 0.35, zz), box(0.12, 0.62, 0.5, s.cabF - 1.65, s.belt - 0.05, zz, 0, 0, 0.2));
  }
  seats.push(box(1.0, 0.14, 1.3, s.cabR + 0.6, s.belt - 0.32, 0), box(0.12, 0.55, 1.3, s.cabR + 0.15, s.belt - 0.05, 0, 0, 0, 0.25));
  const wheel = new THREE.TorusGeometry(0.18, 0.025, 6, 18); wheel.rotateY(Math.PI / 2); wheel.rotateZ(0.5); wheel.translate(s.cabF - 0.85, s.belt + 0.05, -0.4);
  seats.push(wheel, box(0.5, 0.2, s.W * 0.82, s.cabF - 0.35, s.belt - 0.05, 0));
  parts.interior = merge(seats);
  // optiques
  const hl = [];
  for (const zz of [-1, 1]) {
    hl.push(box(0.18, 0.09, 0.42, xF - 0.1, s.nose - 0.1, zz * (hw - 0.32), 0, zz * 0.25, -0.35));
  }
  parts.headlight = merge(hl);
  parts.taillight = merge([
    box(0.05, 0.07, s.W * 0.76, xR + 0.02, s.deck - 0.13, 0),
    box(0.08, 0.12, 0.3, xR + 0.05, s.deck - 0.15, hw - 0.3), box(0.08, 0.12, 0.3, xR + 0.05, s.deck - 0.15, -hw + 0.3),
  ]);
  parts.chrome = merge([
    box(0.02, 0.12, 0.5, xR + 0.01, s.gc + 0.32, 0), // plaque (support)
    new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10).rotateZ(Math.PI / 2).translate(xR + 0.02, s.gc + 0.1, 0.45),
    new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10).rotateZ(Math.PI / 2).translate(xR + 0.02, s.gc + 0.1, -0.45),
  ]);
  parts.plate = merge([box(0.015, 0.11, 0.48, xR - 0.01, s.gc + 0.32, 0), box(0.015, 0.11, 0.48, xF + 0.005, s.gc + 0.22, 0)]);
  if (s.taxi) {
    parts.taxiSign = merge([box(0.35, 0.14, 0.75, (s.cabF - s.ws + s.cabR + s.rs) / 2, s.roof + 0.09, 0)]);
  }
  const wheels = [
    { x: wf, z: hw - s.wheelW / 2 - 0.04, front: true, side: 1 },
    { x: wf, z: -(hw - s.wheelW / 2 - 0.04), front: true, side: -1 },
    { x: wr, z: hw - s.wheelW / 2 - 0.04, front: false, side: 1 },
    { x: wr, z: -(hw - s.wheelW / 2 - 0.04), front: false, side: -1 },
  ];
  return { name, spec: s, parts, wheels };
}

// Roue unitaire (rayon 1, largeur 1) : pneu tourné + jante à 5 branches + disque/étrier
export function buildWheelGeometry() {
  const R = 1, Ri = 0.66, w = 1;
  const pts = [
    new THREE.Vector2(Ri, -w / 2), new THREE.Vector2(R - 0.12, -w / 2), new THREE.Vector2(R - 0.03, -w / 2 + 0.07),
    new THREE.Vector2(R, -w / 2 + 0.2), new THREE.Vector2(R, w / 2 - 0.2), new THREE.Vector2(R - 0.03, w / 2 - 0.07),
    new THREE.Vector2(R - 0.12, w / 2), new THREE.Vector2(Ri, w / 2),
  ];
  const tire = new THREE.LatheGeometry(pts, 40);
  tire.rotateX(Math.PI / 2);
  // jante : fût, voile, branches, moyeu
  const rimParts = [];
  const barrel = new THREE.CylinderGeometry(Ri, Ri, w * 0.9, 32, 1, true); barrel.rotateX(Math.PI / 2);
  rimParts.push(barrel);
  const lip = new THREE.TorusGeometry(Ri - 0.02, 0.035, 6, 36); lip.translate(0, 0, w * 0.42);
  rimParts.push(lip);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    for (const off of [-0.09, 0.09]) {
      const sp = new THREE.BoxGeometry(0.09, Ri * 0.84, 0.08);
      sp.translate(0, Ri * 0.46, 0);
      sp.rotateZ(a + off);
      sp.translate(0, 0, w * 0.33);
      rimParts.push(sp);
    }
  }
  const hub = new THREE.CylinderGeometry(0.17, 0.2, 0.12, 16); hub.rotateX(Math.PI / 2); hub.translate(0, 0, w * 0.35);
  rimParts.push(hub);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.6;
    const nut = new THREE.CylinderGeometry(0.03, 0.03, 0.06, 6); nut.rotateX(Math.PI / 2); nut.translate(Math.cos(a) * 0.1, Math.sin(a) * 0.1, w * 0.42);
    rimParts.push(nut);
  }
  const disc = new THREE.CylinderGeometry(Ri * 0.84, Ri * 0.84, 0.08, 28); disc.rotateX(Math.PI / 2); disc.translate(0, 0, 0.05);
  const rim = merge(rimParts);
  const brake = merge([disc]);
  return { tire: clean(tire), rim, brake };
}

export function carMaterials(envMap = null) {
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.25,
  });
  if (envMap) paint.envMap = envMap;
  return {
    paint,
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1014, metalness: 0.1, roughness: 0.02, transparent: true, opacity: 0.62, envMapIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.0, depthWrite: true }),
    trim: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.45, metalness: 0.3 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.85 }),
    headlight: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    taillight: new THREE.MeshBasicMaterial({ color: 0xff2010 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 1 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.5 }),
    taxiSign: new THREE.MeshBasicMaterial({ color: 0xfff2b0 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.88, metalness: 0 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.18, metalness: 1 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x55565a, roughness: 0.35, metalness: 0.9 }),
  };
}

export const PAINTS = ['#c81d25', '#0b3d91', '#111214', '#f4f4f2', '#8a8d91', '#1f6f5c', '#d9a21b', '#5b2a86', '#2b2f36', '#b0b4b8', '#7b1e1e', '#e05a1f', '#15467a', '#ececec', '#3c3f44'];

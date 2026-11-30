// Trafic : voitures IA (voies, carrefours, feux, distances de sécurité) et voitures garées,
// rendues par instanciation (quelques dizaines d'appels de dessin pour toute la circulation).
import * as THREE from 'three';
import { XS, ZS, isParkingSegment, CURB_H } from '../world/layout.js';
import { buildCarModel, buildWheelGeometry, carMaterials, PAINTS, MODEL_SPECS } from './carModels.js';
import { signalPhase } from '../world/props.js';
import { lampLighting, G } from '../render/patches.js';
import { rng } from '../util/noise.js';

const MODEL_NAMES = ['sedan', 'coupe', 'suv', 'taxi'];
const SEG_START = 11.4;
const PART_KEYS = ['paint', 'glass', 'trim', 'interior', 'headlight', 'taillight', 'chrome', 'plate', 'taxiSign'];

const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

export class Traffic {
  constructor(T, settings, mats) {
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    this.settings = settings;
    this.r = rng(4242);
    this.cars = [];
    this.parked = [];
    this.models = MODEL_NAMES.map((n) => buildCarModel(n));
    this.mats = mats || carMaterials();
    lampLighting(this.mats.paint);
    lampLighting(this.mats.rim);
    this.wheelGeo = buildWheelGeometry();
    this.time = 0;

    // capacité par modèle
    const nMoving = settings.traffic, nParked = settings.parked;
    this.planParked(nParked);
    const total = nMoving + this.parkedPlan.length;
    this.capacity = this.models.map(() => Math.ceil(total * 0.6) + 4);
    this.slots = this.models.map(() => 0);
    this.inst = this.models.map((m, mi) => {
      const meshes = {};
      for (const k of PART_KEYS) {
        if (!m.parts[k]) continue;
        const im = new THREE.InstancedMesh(m.parts[k], this.mats[k], this.capacity[mi]);
        im.count = 0;
        im.castShadow = k === 'paint' || k === 'trim';
        im.receiveShadow = k !== 'headlight' && k !== 'taillight';
        im.frustumCulled = false;
        if (k === 'paint' || k === 'taillight') im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity[mi] * 3).fill(1), 3);
        meshes[k] = im;
        this.group.add(im);
      }
      return meshes;
    });
    const wcap = this.capacity.reduce((a, b) => a + b, 0) * 4;
    this.wheels = {};
    for (const k of ['tire', 'rim', 'brake']) {
      const im = new THREE.InstancedMesh(this.wheelGeo[k], this.mats[k], wcap);
      im.count = 0; im.castShadow = k === 'tire'; im.receiveShadow = true; im.frustumCulled = false;
      this.wheels[k] = im;
      this.group.add(im);
    }
    // ombres de contact (toujours) et halos de phares au sol (nuit)
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobMat = new THREE.MeshBasicMaterial({ map: T.blob, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4 });
    this.blobs = new THREE.InstancedMesh(quad, this.blobMat, wcap / 4);
    this.blobs.count = 0; this.blobs.frustumCulled = false; this.blobs.renderOrder = 1;
    this.group.add(this.blobs);
    const pool = new THREE.BufferGeometry();
    pool.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5], 3));
    pool.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
    pool.setIndex([0, 2, 1, 0, 3, 2]);
    this.poolMat = new THREE.MeshBasicMaterial({ map: T.headPool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff1dc, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 });
    this.pools = new THREE.InstancedMesh(pool, this.poolMat, nMoving);
    this.pools.count = 0; this.pools.frustumCulled = false; this.pools.renderOrder = 2;
    this.group.add(this.pools);

    this.spawnParked();
    for (let i = 0; i < nMoving; i++) this.spawnMoving(i);
    this.writeStatic();
  }

  newCar(modelIndex) {
    const mi = modelIndex;
    const slot = this.slots[mi]++;
    const color = new THREE.Color(this.models[mi].spec.taxi ? '#f2c31b' : PAINTS[Math.floor(this.r() * PAINTS.length)]);
    const car = { mi, slot, x: 0, z: 0, y: 0, heading: 0, speed: 0, wheelRot: 0, brake: false, color, steer: 0, spec: this.models[mi].spec };
    const im = this.inst[mi];
    im.paint.setColorAt(slot, color);
    for (const k in im) im[k].count = Math.max(im[k].count, slot + 1);
    return car;
  }

  planParked(n) {
    const plan = [];
    const r = this.r;
    const segs = [];
    for (let i = 0; i < XS.length; i++) for (let j = 0; j < ZS.length - 1; j++) if (isParkingSegment('z', ZS[j], ZS[j + 1], XS[i])) segs.push({ ax: 'z', i, j });
    for (let j = 0; j < ZS.length; j++) for (let i = 0; i < XS.length - 1; i++) if (isParkingSegment('x', XS[i], XS[i + 1], ZS[j])) segs.push({ ax: 'x', i, j });
    this.parkingSet = new Set(segs.map((s) => `${s.ax}${s.i}_${s.j}`));
    let guard = 0;
    while (plan.length < n && guard++ < n * 8 && segs.length) {
      const sg = segs[Math.floor(r() * segs.length)];
      const dirSign = r() < 0.5 ? 1 : -1;
      const along = 16 + Math.floor(r() * 10) * 7.2;
      let x, z, heading;
      if (sg.ax === 'z') {
        const za = ZS[sg.j], X = XS[sg.i];
        const zz = dirSign > 0 ? za + along : ZS[sg.j + 1] - along;
        // côté droit selon le sens : +z → x-, -z → x+
        x = X + (dirSign > 0 ? -6.0 : 6.0); z = zz; heading = dirSign > 0 ? -Math.PI / 2 : Math.PI / 2;
      } else {
        const xa = XS[sg.i], Z = ZS[sg.j];
        const xx = dirSign > 0 ? xa + along : XS[sg.i + 1] - along;
        x = xx; z = Z + (dirSign > 0 ? 6.0 : -6.0); heading = dirSign > 0 ? 0 : Math.PI;
      }
      if (plan.some((p) => Math.hypot(p.x - x, p.z - z) < 6.5)) continue;
      plan.push({ x, z, heading: heading + (r() - 0.5) * 0.04 });
    }
    this.parkedPlan = plan;
  }

  spawnParked() {
    for (const p of this.parkedPlan) {
      const mi = Math.floor(this.r() * 3); // pas de taxis garés
      const c = this.newCar(mi);
      c.x = p.x; c.z = p.z; c.heading = p.heading; c.parked = true;
      c.wheelRot = this.r() * 6;
      this.parked.push(c);
    }
  }

  spawnMoving(k) {
    const r = this.r;
    const mi = r() < 0.15 ? 3 : Math.floor(r() * 3);
    const c = this.newCar(mi);
    for (let tries = 0; tries < 50; tries++) {
      const vertical = r() < 0.5;
      let i, j, di, dj;
      if (vertical) { i = Math.floor(r() * XS.length); j = Math.floor(r() * (ZS.length - 1)); di = 0; dj = 1; if (r() < 0.5) { j += 1; dj = -1; } }
      else { j = Math.floor(r() * ZS.length); i = Math.floor(r() * (XS.length - 1)); di = 1; dj = 0; if (r() < 0.5) { i += 1; di = -1; } }
      this.setSegment(c, i, j, di, dj, null);
      c.s = 4 + r() * (c.segLen - 8);
      this.placeOnSegment(c);
      if (!this.cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 12)) break;
    }
    c.speed = 8;
    c.cruise = 10 + r() * 5;
    this.cars.push(c);
  }

  segKey(i, j, di, dj) {
    if (di === 0) return `z${i}_${Math.min(j, j + dj)}`;
    return `x${Math.min(i, i + di)}_${j}`;
  }

  setSegment(c, i, j, di, dj, laneHint) {
    c.i = i; c.j = j; c.di = di; c.dj = dj;
    const parking = this.parkingSet.has(this.segKey(i, j, di, dj));
    c.lane = parking ? 1.75 : (laneHint ?? (this.r() < 0.5 ? 1.75 : 5.1));
    const A = { x: XS[i], z: ZS[j] }, B = { x: XS[i + di], z: ZS[j + dj] };
    c.A = A; c.B = B;
    c.segLen = Math.hypot(B.x - A.x, B.z - A.z) - 2 * SEG_START;
    c.s = 0;
    c.state = 'seg';
  }

  placeOnSegment(c) {
    const dx = c.di, dz = c.dj;
    const rx = -dz, rz = dx;
    c.x = c.A.x + dx * (SEG_START + c.s) + rx * c.lane;
    c.z = c.A.z + dz * (SEG_START + c.s) + rz * c.lane;
    c.heading = Math.atan2(-dz, dx);
  }

  chooseTurn(c) {
    const bi = c.i + c.di, bj = c.j + c.dj;
    const opts = [];
    const dirs = [[c.di, c.dj, 0.5], [-c.dj, c.di, 0.25], [c.dj, -c.di, 0.25]]; // tout droit, droite, gauche
    for (const [di, dj, w] of dirs) {
      const ni = bi + di, nj = bj + dj;
      if (ni >= 0 && ni < XS.length && nj >= 0 && nj < ZS.length) opts.push([di, dj, w]);
    }
    let t = this.r() * opts.reduce((a, o) => a + o[2], 0);
    for (const o of opts) { t -= o[2]; if (t <= 0) return o; }
    return opts[0];
  }

  startTurn(c) {
    const [di, dj] = this.chooseTurn(c);
    const B = c.B;
    const r1x = -c.dj, r1z = c.di, r2x = -dj, r2z = di;
    const bi = c.i + c.di, bj = c.j + c.dj;
    const parking = this.parkingSet.has(this.segKey(bi, bj, di, dj));
    const straight = di === c.di && dj === c.dj;
    const right = di === -c.dj && dj === c.di;
    let lane2 = parking ? 1.75 : (straight ? c.lane : right ? 5.1 : 1.75);
    const p0 = { x: B.x - c.di * SEG_START + r1x * c.lane, z: B.z - c.dj * SEG_START + r1z * c.lane };
    const p2 = { x: B.x + di * SEG_START + r2x * lane2, z: B.z + dj * SEG_START + r2z * lane2 };
    let p1;
    if (straight) p1 = { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
    else {
      // intersection des deux droites de voie
      const t = ((p2.x - p0.x) * dj - (p2.z - p0.z) * di) / (c.di * dj - c.dj * di);
      p1 = { x: p0.x + c.di * t, z: p0.z + c.dj * t };
    }
    c.curve = { p0, p1, p2, len: bezLen(p0, p1, p2) };
    c.next = { i: bi, j: bj, di, dj, lane: lane2 };
    c.state = 'turn';
    c.t = 0;
  }

  // recycle les voitures trop loin du joueur : la circulation reste dense autour de lui
  recycle(focus) {
    if (!focus) return;
    this.recycleI = ((this.recycleI || 0) + 1) % Math.max(1, this.cars.length);
    for (let n = 0; n < 4; n++) {
      const c = this.cars[(this.recycleI + n * 7) % this.cars.length];
      if (!c || Math.hypot(c.x - focus.x, c.z - focus.z) < 380) continue;
      for (let tries = 0; tries < 20; tries++) {
        const vertical = this.r() < 0.5;
        let i, j, di, dj;
        if (vertical) { i = nearestIdx(XS, focus.x + (this.r() - 0.5) * 500); j = Math.min(ZS.length - 2, nearestIdx(ZS, focus.z + (this.r() - 0.5) * 500)); di = 0; dj = 1; if (this.r() < 0.5) { j += 1; dj = -1; } }
        else { j = nearestIdx(ZS, focus.z + (this.r() - 0.5) * 500); i = Math.min(XS.length - 2, nearestIdx(XS, focus.x + (this.r() - 0.5) * 500)); di = 1; dj = 0; if (this.r() < 0.5) { i += 1; di = -1; } }
        this.setSegment(c, i, j, di, dj, null);
        c.s = 3 + this.r() * (c.segLen - 6);
        this.placeOnSegment(c);
        const d = Math.hypot(c.x - focus.x, c.z - focus.z);
        if (d > 90 && d < 340 && !this.cars.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 10)) break;
      }
      c.speed = c.cruise * 0.8; c.hit = false; c.alarmed = false; c.cruise = 10 + this.r() * 5; c.stuck = 0;
    }
  }

  update(dt, time, player, focus) {
    this.time = time;
    this.recycle(focus);
    const cars = this.cars;
    for (const c of cars) {
      const fx = Math.cos(c.heading), fz = -Math.sin(c.heading);
      if (c.hit && !c.alarmed) { c.alarmed = true; c.cruise = 0; this.onAlarm?.(c); }
      let target = c.state === 'turn' ? Math.min(c.cruise, c.next.di === c.di && c.next.dj === c.dj ? c.cruise : 6.5) : c.cruise;
      // feux tricolores
      if (c.state === 'seg') {
        const remain = c.segLen - c.s;
        if (remain < 45) {
          const ph = signalPhase(c.i + c.di, c.j + c.dj, time)[c.di === 0 ? 'z' : 'x'];
          if (ph === 'r' || (ph === 'y' && remain > 6)) target = Math.min(target, Math.sqrt(2 * 4.5 * Math.max(0, remain - 0.6)));
        }
        if (remain < 25) target = Math.min(target, Math.max(7, target));
      }
      // véhicule devant (IA, voitures garées proches, joueur)
      let gapMin = 1e9;
      const check = (o) => {
        const wx = o.x - c.x, wz = o.z - c.z;
        const along = wx * fx + wz * fz;
        if (along <= 0 || along > 40) return;
        const lat = Math.abs(-wx * fz + wz * fx);
        if (lat > 1.7) return;
        gapMin = Math.min(gapMin, along - 5.2);
      };
      for (const o of cars) if (o !== c) check(o);
      if (player) for (const pl of player) if (pl) check(pl);
      if (gapMin < 1e8) {
        if (c.stuck > 10) gapMin = 1e9; // déblocage
        else target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, gapMin - 1.5)));
      }
      const prev = c.speed;
      const dv = target - c.speed;
      c.speed += Math.max(-7 * dt, Math.min(2.6 * dt, dv));
      if (c.speed < 0) c.speed = 0;
      c.brake = c.speed < prev - 0.01 || c.speed < 0.3;
      c.stuck = c.speed < 0.2 ? (c.stuck || 0) + dt : 0;
      if (c.stuck > 14) c.stuck = 0;
      const ds = c.speed * dt;
      c.wheelRot += ds / c.spec.wheelR;
      if (c.state === 'seg') {
        c.s += ds;
        if (c.s >= c.segLen) { c.s = c.segLen; this.placeOnSegment(c); this.startTurn(c); }
        else this.placeOnSegment(c);
      } else {
        const cv = c.curve;
        c.t += ds / cv.len;
        if (c.t >= 1) {
          const n = c.next;
          this.setSegment(c, n.i, n.j, n.di, n.dj, n.lane);
          this.placeOnSegment(c);
        } else {
          const t = c.t, u = 1 - t;
          c.x = u * u * cv.p0.x + 2 * u * t * cv.p1.x + t * t * cv.p2.x;
          c.z = u * u * cv.p0.z + 2 * u * t * cv.p1.z + t * t * cv.p2.z;
          const tx = 2 * u * (cv.p1.x - cv.p0.x) + 2 * t * (cv.p2.x - cv.p1.x);
          const tz = 2 * u * (cv.p1.z - cv.p0.z) + 2 * t * (cv.p2.z - cv.p1.z);
          const nh = Math.atan2(-tz, tx);
          let dh = nh - c.heading; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
          c.steer = THREE.MathUtils.clamp(dh / Math.max(dt, 1e-3) * 0.08, -0.5, 0.5);
          c.heading = nh;
        }
      }
      if (c.state === 'seg') c.steer *= 0.9;
    }
    this.writeMoving();
    const night = G.uNight.value;
    this.mats.headlight.color.setScalar(0.7 + night * 7);
    this.mats.taillight.color.setRGB(1, 0.12, 0.06).multiplyScalar(0.7 + night * 2.2);
    if (this.mats.taxiSign) this.mats.taxiSign.color.setRGB(1, 0.92, 0.6).multiplyScalar(0.8 + night * 3);
    this.poolMat.opacity = night * 0.55;
    this.pools.visible = night > 0.02;
  }

  writeCar(c, wIndex) {
    const im = this.inst[c.mi];
    _q.setFromAxisAngle(UP, c.heading);
    _w.compose(_v.set(c.x, c.y || 0, c.z), _q, _s.set(1, 1, 1));
    for (const k in im) im[k].setMatrixAt(c.slot, _w);
    if (im.taillight) {
      const k = c.brake && !c.parked ? 3.5 : c.parked ? 0.25 : 1;
      im.taillight.setColorAt(c.slot, _tc.setRGB(k, k, k));
    }
    // roues
    const sp = c.spec;
    for (let w = 0; w < 4; w++) {
      const wh = this.models[c.mi].wheels[w];
      const steer = wh.front ? c.steer : 0;
      _e.set(0, steer + (wh.side < 0 ? Math.PI : 0), 0, 'YXZ');
      _q.setFromEuler(_e);
      const spin = new THREE.Quaternion().setFromAxisAngle(_zAxis, wh.side > 0 ? -c.wheelRot : c.wheelRot);
      _q.multiply(spin);
      _m.compose(_v.set(wh.x, sp.wheelR, wh.z), _q, _s.set(sp.wheelR, sp.wheelR, sp.wheelW));
      _m.premultiply(_w);
      const idx = wIndex * 4 + w;
      this.wheels.tire.setMatrixAt(idx, _m);
      this.wheels.rim.setMatrixAt(idx, _m);
      // disque sans rotation
      _q.setFromEuler(_e);
      _m.compose(_v.set(wh.x, sp.wheelR, wh.z), _q, _s.set(sp.wheelR, sp.wheelR, sp.wheelW));
      _m.premultiply(_w);
      this.wheels.brake.setMatrixAt(idx, _m);
    }
    // ombre de contact
    _q.setFromAxisAngle(UP, c.heading);
    _m.compose(_v.set(c.x, (c.y || 0) + 0.03, c.z), _q, _s.set(sp.L * 1.15, 1, sp.W * 1.35));
    this.blobs.setMatrixAt(wIndex, _m);
  }

  writeStatic() {
    let n = 0;
    for (const c of this.parked) this.writeCar(c, n++);
    this.staticCount = n;
    this.writeMoving();
  }

  writeMoving() {
    let n = this.staticCount;
    let p = 0;
    for (const c of this.cars) {
      this.writeCar(c, n++);
      _q.setFromAxisAngle(UP, c.heading);
      _m.compose(_v.set(c.x + Math.cos(c.heading) * (c.spec.L / 2 - 0.2), 0.035, c.z - Math.sin(c.heading) * (c.spec.L / 2 - 0.2)), _q, _s.set(16, 1, 7));
      this.pools.setMatrixAt(p++, _m);
    }
    for (const k of ['tire', 'rim', 'brake']) { this.wheels[k].count = n * 4; this.wheels[k].instanceMatrix.needsUpdate = true; }
    this.blobs.count = n; this.blobs.instanceMatrix.needsUpdate = true;
    this.pools.count = p; this.pools.instanceMatrix.needsUpdate = true;
    for (const im of this.inst) for (const k in im) {
      im[k].instanceMatrix.needsUpdate = true;
      if (im[k].instanceColor) im[k].instanceColor.needsUpdate = true;
    }
  }

  // obstacles pour la physique du joueur
  obstacles() { return [this.cars, this.parked]; }
}

const _zAxis = new THREE.Vector3(0, 0, 1);
const _tc = new THREE.Color();

function nearestIdx(arr, v) { let b = 0; for (let k = 1; k < arr.length; k++) if (Math.abs(arr[k] - v) < Math.abs(arr[b] - v)) b = k; return b; }

function bezLen(a, b, c) {
  let len = 0, px = a.x, pz = a.z;
  for (let i = 1; i <= 12; i++) {
    const t = i / 12, u = 1 - t;
    const x = u * u * a.x + 2 * u * t * b.x + t * t * c.x, z = u * u * a.z + 2 * u * t * b.z + t * t * c.z;
    len += Math.hypot(x - px, z - pz); px = x; pz = z;
  }
  return Math.max(1, len);
}

export { MODEL_SPECS };

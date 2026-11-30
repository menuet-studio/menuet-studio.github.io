// Piétons (PNJ) instanciés : marchent sur les trottoirs autour des îlots, fuient en cas de coups de feu,
// tombent s'ils sont percutés par une voiture, se relèvent puis reprennent leur route.
import * as THREE from 'three';
import { CURB_H } from '../world/layout.js';
import { lampLighting } from '../render/patches.js';
import { rng } from '../util/noise.js';

const SHIRTS = ['#f2efe9', '#1c1d21', '#c2342f', '#2f5d8a', '#e9c46a', '#5e8c61', '#ff8fab', '#7b5ea7', '#f4a261', '#9aa5b1', '#3d5a80', '#ffffff', '#b5838d'];
const PANTS = ['#2a3446', '#1b1b1d', '#5b7fae', '#c8b89a', '#3e4a3d', '#6d6875', '#e8e3d8'];
const SKIN = ['#f1c7a5', '#d9a07a', '#b07a55', '#8d5a3b', '#5e3a24', '#e8b48f'];
const HAIR = ['#141110', '#3b2516', '#6b4a2b', '#c9a26a', '#1b1210', '#8a8a8a'];

export class Crowd {
  constructor(scene, blocks, count, audio) {
    this.audio = audio;
    this.r = rng(777);
    this.blocks = blocks.filter((b) => b.type !== 'park' || true);
    const N = this.N = count;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0 });
    lampLighting(mat);
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
    const mk = (geo, m, n) => {
      const im = new THREE.InstancedMesh(geo, m, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      scene.add(im);
      return im;
    };
    const torso = new THREE.CapsuleGeometry(0.17, 0.34, 4, 10); torso.scale(1.1, 1, 0.68); torso.translate(0, 1.27, 0);
    const head = new THREE.SphereGeometry(0.105, 14, 10); head.scale(0.92, 1.12, 1); head.translate(0, 1.66, 0);
    const hair = new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); hair.scale(0.95, 1.12, 1.05); hair.translate(0, 1.672, -0.005);
    const leg = new THREE.CapsuleGeometry(0.068, 0.72, 4, 8); leg.translate(0, -0.43, 0);
    const shoe = new THREE.BoxGeometry(0.1, 0.07, 0.25); shoe.translate(0, -0.86, 0.05);
    const arm = new THREE.CapsuleGeometry(0.045, 0.52, 4, 8); arm.translate(0, -0.3, 0);
    this.torso = mk(torso, mat, N);
    this.head = mk(head, skinMat, N);
    this.hair = mk(hair, mat, N);
    this.legs = mk(leg, mat, N * 2);
    this.shoes = mk(shoe, mat, N * 2);
    this.arms = mk(arm, skinMat, N * 2);
    this.peds = [];
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const r = this.r;
      const p = { i, speed: 1.05 + r() * 0.55, dir: r() < 0.5 ? 1 : -1, phase: r() * 6, h: 0.9 + r() * 0.18, state: 'walk', t: 0, x: 0, z: 0, heading: 0 };
      this.place(p, null);
      this.torso.setColorAt(i, c.set(SHIRTS[(r() * SHIRTS.length) | 0]));
      const skin = c.set(SKIN[(r() * SKIN.length) | 0]).clone();
      this.head.setColorAt(i, skin);
      this.hair.setColorAt(i, c.set(HAIR[(r() * HAIR.length) | 0]));
      const pc = new THREE.Color(PANTS[(r() * PANTS.length) | 0]);
      const sc = new THREE.Color(r() < 0.6 ? '#f2f2ee' : '#222');
      for (const k of [0, 1]) { this.legs.setColorAt(i * 2 + k, pc); this.arms.setColorAt(i * 2 + k, skin); this.shoes.setColorAt(i * 2 + k, sc); }
      this.peds.push(p);
    }
    for (const im of [this.torso, this.head, this.hair, this.legs, this.arms, this.shoes]) im.instanceColor.needsUpdate = true;
    this.m = new THREE.Matrix4(); this.m2 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1); this.e = new THREE.Euler();
  }

  // place un piéton sur le trottoir d'un îlot (près du joueur si focus fourni)
  place(p, focus) {
    const r = this.r;
    let b;
    for (let k = 0; k < 30; k++) {
      b = this.blocks[(r() * this.blocks.length) | 0];
      if (!focus) break;
      const d = Math.hypot(b.cx - focus.x, b.cz - focus.z);
      if (d < 260 && d > 40) break;
    }
    const inset = 2.2;
    p.b = { x0: b.x0 + inset, x1: b.x1 - inset, z0: b.z0 + inset, z1: b.z1 - inset };
    p.per = 2 * (p.b.x1 - p.b.x0) + 2 * (p.b.z1 - p.b.z0);
    p.s = r() * p.per;
    p.lane = (r() - 0.5) * 1.6;
    p.state = 'walk';
  }

  posOn(p) {
    const b = p.b, w = b.x1 - b.x0, h = b.z1 - b.z0;
    let s = ((p.s % p.per) + p.per) % p.per;
    let x, z, dx, dz;
    if (s < w) { x = b.x0 + s; z = b.z0; dx = 1; dz = 0; }
    else if ((s -= w) < h) { x = b.x1; z = b.z0 + s; dx = 0; dz = 1; }
    else if ((s -= h) < w) { x = b.x1 - s; z = b.z1; dx = -1; dz = 0; }
    else { s -= w; x = b.x0; z = b.z1 - s; dx = 0; dz = -1; }
    // décalage latéral (pour ne pas marcher tous sur la même ligne)
    x += -dz * p.lane; z += dx * p.lane;
    return { x, z, dx: dx * p.dir, dz: dz * p.dir };
  }

  panic(at, radius = 70) {
    for (const p of this.peds) {
      if (p.state === 'down') continue;
      if (Math.hypot(p.x - at.x, p.z - at.z) < radius) { p.state = 'flee'; p.t = 8 + this.r() * 4; }
    }
  }

  update(dt, focus, cars) {
    const { m, m2, q, v, s, e } = this;
    for (const p of this.peds) {
      // recyclage autour du joueur
      if (Math.hypot(p.x - focus.x, p.z - focus.z) > 300 && p.state !== 'down') { this.place(p, focus); }
      if (p.state === 'down') {
        p.t -= dt;
        if (p.t < 0) { p.state = 'walk'; }
      } else {
        const fleeing = p.state === 'flee';
        if (fleeing) { p.t -= dt; if (p.t < 0) p.state = 'walk'; }
        const sp = fleeing ? 4.6 : p.speed;
        p.s += sp * dt * p.dir;
        p.phase += dt * (fleeing ? 11 : 5.5 + p.speed);
        const o = this.posOn(p);
        p.x = o.x; p.z = o.z;
        p.heading = Math.atan2(o.dx, o.dz);
        // percuté par une voiture ?
        for (const c of cars) {
          if (!c) continue;
          const sp2 = Math.abs(c.speed || 0);
          if (sp2 < 3) continue;
          if (Math.hypot(c.x - p.x, c.z - p.z) < 1.6) {
            p.state = 'down'; p.t = 7; p.fallYaw = Math.atan2(p.x - c.x, p.z - c.z);
            this.audio?.crash(0.35);
            this.panic(p, 30);
            break;
          }
        }
      }
      // matrices
      const visible = Math.hypot(p.x - focus.x, p.z - focus.z) < 220;
      const k = p.h;
      if (p.state === 'down') {
        e.set(-Math.PI / 2, p.fallYaw, 0, 'YXZ'); q.setFromEuler(e);
        m.compose(v.set(p.x, CURB_H + 0.18, p.z), q, s.set(k, k, k));
      } else {
        q.setFromAxisAngle(this.v.set(0, 1, 0), p.heading);
        const bob = Math.abs(Math.cos(p.phase)) * 0.03;
        m.compose(v.set(p.x, CURB_H + bob, p.z), q, s.set(visible ? k : 0, visible ? k : 0, visible ? k : 0));
      }
      this.torso.setMatrixAt(p.i, m); this.head.setMatrixAt(p.i, m); this.hair.setMatrixAt(p.i, m);
      const swing = p.state === 'down' ? 0.2 : Math.sin(p.phase) * (p.state === 'flee' ? 0.8 : 0.45);
      for (const side of [0, 1]) {
        const sg = side ? 1 : -1;
        e.set(swing * sg, 0, 0); q.setFromEuler(e);
        m2.compose(v.set(sg * 0.095, 0.93, 0), q, s.set(1, 1, 1)); m2.premultiply(m);
        this.legs.setMatrixAt(p.i * 2 + side, m2); this.shoes.setMatrixAt(p.i * 2 + side, m2);
        e.set(-swing * sg * 0.9 - (p.state === 'flee' ? 0.4 : 0), 0, sg * 0.08); q.setFromEuler(e);
        m2.compose(v.set(sg * 0.22, 1.47, 0), q, s.set(1, 1, 1)); m2.premultiply(m);
        this.arms.setMatrixAt(p.i * 2 + side, m2);
      }
    }
    for (const im of [this.torso, this.head, this.hair, this.legs, this.arms, this.shoes]) im.instanceMatrix.needsUpdate = true;
  }
}

// Personnages jouables (Mounir, Hanady) : corps articulé, vêtements, cheveux,
// animation procédurale de marche / course / respiration, évènements de pas.
import * as THREE from 'three';

export const CHARACTERS = {
  mounir: {
    name: 'Mounir', color: '#3fe0ff', height: 1.8, skin: '#8d5a3b', hair: '#141110', top: '#16171a', topSleeve: 'short', pants: '#2a3446', shoes: '#efefea', beard: true, build: 1.08, hairStyle: 'short',
  },
  hanady: {
    name: 'Hanady', color: '#ff4f8b', height: 1.68, skin: '#b07a55', hair: '#1b1210', top: '#f2ede6', topSleeve: 'none', pants: '#5b7fae', shoes: '#ffffff', beard: false, build: 0.9, hairStyle: 'long',
  },
};

function mat(color, rough = 0.8, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra }); }
function capsule(r, len, m) { const g = new THREE.CapsuleGeometry(r, len, 6, 14); const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; return mesh; }

export class Human {
  constructor(key) {
    const c = CHARACTERS[key];
    this.key = key; this.def = c;
    const k = c.height / 1.8, b = c.build;
    const skin = mat(c.skin, 0.55), top = mat(c.top, 0.85), pants = mat(c.pants, 0.9), shoe = mat(c.shoes, 0.6), hair = mat(c.hair, 0.65);
    this.root = new THREE.Group();
    const body = this.body = new THREE.Group();
    this.root.add(body);
    body.scale.setScalar(k);

    // bassin, torse
    this.hips = new THREE.Group(); this.hips.position.y = 0.96; body.add(this.hips);
    const pelvis = capsule(0.14 * b, 0.12, pants); pelvis.rotation.z = Math.PI / 2; pelvis.scale.set(1, 1, 0.8); this.hips.add(pelvis);
    this.spine = new THREE.Group(); this.spine.position.y = 0.06; this.hips.add(this.spine);
    const torso = capsule(0.16 * b, 0.32, top); torso.position.y = 0.27; torso.scale.set(1.12, 1, 0.68); this.spine.add(torso);
    if (key === 'hanady') { const chest = capsule(0.12, 0.08, top); chest.rotation.z = Math.PI / 2; chest.position.set(0, 0.36, 0.06); chest.scale.set(1, 1, 0.9); this.spine.add(chest); }
    const neck = capsule(0.05, 0.08, skin); neck.position.y = 0.55; this.spine.add(neck);
    this.head = new THREE.Group(); this.head.position.y = 0.66; this.spine.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 18), skin); skull.scale.set(0.92, 1.12, 1.0); skull.castShadow = true; this.head.add(skull);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 8), skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, -0.005, 0.105); this.head.add(nose);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), mat('#111', 0.2)); eye.position.set(s * 0.035, 0.025, 0.093); this.head.add(eye);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin); ear.scale.set(0.5, 1, 0.8); ear.position.set(s * 0.098, 0.005, 0); this.head.add(ear);
    }
    // cheveux
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    cap.scale.set(0.95, 1.12, 1.05); cap.position.y = 0.012; cap.rotation.x = -0.25; cap.castShadow = true; this.head.add(cap);
    if (c.hairStyle === 'long') {
      const back = capsule(0.085, 0.2, hair); back.position.set(0, -0.1, -0.06); back.scale.set(1.15, 1, 0.6); this.head.add(back);
      const tail = capsule(0.04, 0.22, hair); tail.position.set(0, -0.2, -0.11); tail.rotation.x = 0.3; this.head.add(tail);
      this.tail = tail;
    }
    if (c.beard) {
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.32), hair);
      beard.scale.set(0.9, 1.05, 1.02); beard.position.y = -0.01; this.head.add(beard);
    }

    // bras
    this.arms = [-1, 1].map((s) => {
      const sh = new THREE.Group(); sh.position.set(s * 0.21 * b, 0.47, 0); this.spine.add(sh);
      const upper = capsule(0.048 * b, 0.22, c.topSleeve === 'none' ? skin : top); upper.position.y = -0.14; sh.add(upper);
      if (c.topSleeve === 'none') { const strap = capsule(0.05 * b, 0.02, top); strap.position.y = 0.0; sh.add(strap); }
      const el = new THREE.Group(); el.position.y = -0.28; sh.add(el);
      const fore = capsule(0.04, 0.2, skin); fore.position.y = -0.13; el.add(fore);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), skin); hand.scale.set(0.7, 1.2, 0.5); hand.position.y = -0.28; hand.castShadow = true; el.add(hand);
      return { sh, el, s };
    });
    // jambes
    this.legs = [-1, 1].map((s) => {
      const hp = new THREE.Group(); hp.position.set(s * 0.095 * b, -0.02, 0); this.hips.add(hp);
      const thigh = capsule(0.072 * b, 0.32, pants); thigh.position.y = -0.22; hp.add(thigh);
      const kn = new THREE.Group(); kn.position.y = -0.45; hp.add(kn);
      const shin = capsule(0.055, 0.32, pants); shin.position.y = -0.21; kn.add(shin);
      const ft = new THREE.Group(); ft.position.y = -0.44; kn.add(ft);
      const shoeM = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.26), shoe); shoeM.position.set(0, -0.02, 0.05); shoeM.castShadow = true; ft.add(shoeM);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.025, 0.27), mat('#d8d4cc', 0.9)); sole.position.set(0, -0.055, 0.05); ft.add(sole);
      return { hp, kn, ft, s };
    });
    // ombre de contact
    this.phase = 0; this.lastStep = 0; this.t = 0;
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0; this.heading = 0; this.speed = 0; this.grounded = true;
    this.onStep = null;
  }

  place(x, z, y, heading = 0) { this.x = x; this.z = z; this.y = y; this.heading = heading; this.sync(); }
  sync() { this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.heading; }

  // anime selon la vitesse (m/s)
  animate(dt, speed, airborne = false) {
    this.t += dt;
    const run = Math.min(1, Math.max(0, (speed - 2.2) / 2.5));
    const moving = speed > 0.15;
    const freq = moving ? 1.65 + speed * 0.33 : 0;
    const prev = Math.sin(this.phase);
    this.phase += dt * freq * Math.PI;
    const s = Math.sin(this.phase), cph = Math.cos(this.phase);
    const amp = moving ? 0.38 + run * 0.4 : 0;
    // pas : passage par zéro du cycle
    if (moving && !airborne && Math.sign(s) !== Math.sign(prev)) this.onStep?.(run);
    const breathe = Math.sin(this.t * 1.7) * 0.012;
    this.hips.position.y = 0.96 - (moving ? Math.abs(cph) * (0.03 + run * 0.04) : 0) + breathe * 0.3;
    this.spine.rotation.x = moving ? 0.06 + run * 0.16 : 0.02 + breathe;
    this.spine.rotation.y = moving ? s * 0.08 : 0;
    this.head.rotation.y = moving ? -s * 0.06 : Math.sin(this.t * 0.4) * 0.25;
    for (const L of this.legs) {
      const p = s * L.s;
      L.hp.rotation.x = airborne ? -0.5 : -p * amp;
      L.kn.rotation.x = airborne ? 0.9 : (moving ? Math.max(0, Math.sin(this.phase * 1 + (L.s > 0 ? 0 : Math.PI) - 0.6)) * (0.55 + run * 0.7) : 0.02);
      L.ft.rotation.x = moving ? -p * 0.2 : 0;
    }
    for (const A of this.arms) {
      const p = -s * A.s;
      A.sh.rotation.x = moving ? -p * (0.35 + run * 0.4) : Math.sin(this.t * 1.7) * 0.02;
      A.sh.rotation.z = A.s * (0.08 + run * 0.06);
      A.el.rotation.x = -(moving ? 0.25 + run * 1.0 + Math.max(0, p) * 0.3 : 0.12);
    }
    if (this.tail) this.tail.rotation.x = 0.3 + (moving ? Math.abs(cph) * 0.25 * (1 + run) : 0);
    this.speed = speed;
  }
}

// Contrôle des personnages : marche/course/saut, entrer/sortir de voiture, changement de personnage,
// visée et tir, compagnon qui suit, sons de pas selon la surface.
import * as THREE from 'three';
import { Human } from '../characters/human.js';
import { SkinnedHuman, hasCharacterAssets } from '../characters/skinned.js';
import { pistolMesh } from './weapon.js';
import { groundHeight, BEACH_X0, SEA_Y, shoreX } from '../world/layout.js';

const surfaceAt = (x, z, blocks) => {
  if (x > BEACH_X0 + 0.5) return 'sand';
  for (const b of blocks) if (b.type === 'park' && x > b.x0 + 4.5 && x < b.x1 - 4.5 && z > b.z0 + 4.5 && z < b.z1 - 4.5) return 'grass';
  return 'concrete';
};

export class Controller {
  constructor({ scene, player, world, audio, weapon, blocks, ui }) {
    Object.assign(this, { scene, player, world, audio, weapon, blocks, ui });
    const mk = (k) => (hasCharacterAssets() ? new SkinnedHuman(k) : new Human(k));
    this.chars = { mounir: mk('mounir'), hanady: mk('hanady') };
    this.aimDir = new THREE.Vector3(0, 0, 1);
    for (const c of Object.values(this.chars)) {
      scene.add(c.root);
      c.inCar = false; c.follow = false; c.vx = 0; c.vz = 0;
      c.onStep = (run) => {
        const d = this.activeChar === c ? 0 : c.root.position.distanceTo(this.listener());
        if (d < 30) this.audio.step(surfaceAt(c.x, c.z, this.blocks), run, 1 / (1 + d / 6));
      };
    }
    // Mounir commence au volant ; Hanady attend sur la promenade
    this.active = 'mounir';
    this.chars.mounir.inCar = true; this.chars.mounir.root.visible = false;
    this.chars.hanady.place(421, -170, groundHeight(421, -170), -Math.PI / 2);
    // pistolet dans la main droite (bras côté -x du personnage)
    this.gun = pistolMesh();
    this.gunOwner = null;
    this.weaponUnlocked = false;
    this.aiming = false;
    this.camYaw = Math.PI; this.camPitch = 0.15; this.camDist = 3.4;
    this.camPos = new THREE.Vector3();
    this.engineOn = true;
  }

  get activeChar() { return this.chars[this.active]; }
  get other() { return this.chars[this.active === 'mounir' ? 'hanady' : 'mounir']; }
  get driving() { return this.activeChar.inCar; }
  listener() { return this.driving ? this.player.root.position : this.activeChar.root.position; }
  position() { return this.driving ? this.player.root.position : this.activeChar.root.position; }

  attachGun(c) {
    if (this.gunOwner === c) return;
    this.gun.removeFromParent();
    const hand = c.arms[0].el; // bras droit
    hand.add(this.gun);
    if (c.skinned) { this.gun.position.set(0.0, 0.09, 0.025); this.gun.rotation.set(-Math.PI / 2, 0, 0); }
    else { this.gun.position.set(0, -0.3, 0.02); this.gun.rotation.set(Math.PI / 2, 0, 0); }
    this.gunOwner = c;
  }

  // -------------------------------------------------- voiture
  toggleCar() {
    const c = this.activeChar, p = this.player;
    if (c.inCar) {
      if (Math.abs(p.speed) > 4) { this.ui.toast('Ralentis pour sortir'); return; }
      // sortie côté conducteur (gauche = -droite)
      const rx = Math.sin(p.heading), rz = Math.cos(p.heading);
      const side = -1;
      c.inCar = false;
      c.place(p.x + rx * side * 1.6, p.z + rz * side * 1.6, groundHeight(p.x + rx * side * 1.6, p.z + rz * side * 1.6), p.heading + Math.PI / 2 + Math.PI);
      c.root.visible = true;
      this.audio.doorOpen(); setTimeout(() => this.audio.doorClose(), 650);
      this.camYaw = c.heading + Math.PI;
      this.engineOn = false;
      // le passager descend aussi
      const o = this.other;
      if (o.inCar) {
        o.inCar = false; o.follow = true;
        o.place(p.x - rx * side * 1.6, p.z - rz * side * 1.6, groundHeight(p.x - rx * side * 1.6, p.z - rz * side * 1.6), p.heading);
        o.root.visible = true;
        setTimeout(() => { this.audio.doorOpen(); setTimeout(() => this.audio.doorClose(), 600); }, 250);
      }
      if (this.weapon.drawn) this.attachGun(c);
    } else {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 4) { this.ui.toast('Approche-toi de la voiture'); return; }
      c.inCar = true; c.root.visible = false;
      this.audio.doorOpen(); setTimeout(() => this.audio.doorClose(), 700);
      setTimeout(() => { this.audio.engineStart(); this.engineOn = true; }, 1100);
      if (this.weapon.drawn) { this.weapon.drawn = false; this.gun.removeFromParent(); this.gunOwner = null; }
      const o = this.other;
      if (o.follow && Math.hypot(o.x - p.x, o.z - p.z) < 25) {
        setTimeout(() => { o.inCar = true; o.root.visible = false; o.follow = false; this.audio.doorClose(); }, 900);
      }
    }
  }

  switchChar() {
    const o = this.other;
    if (o.inCar && this.activeChar.inCar) { this.active = this.active === 'mounir' ? 'hanady' : 'mounir'; this.ui.toast(`${this.activeChar.def.name} prend le volant`); return; }
    if (o.inCar && !this.activeChar.inCar) { this.ui.toast(`${o.def.name} est dans la voiture`); }
    const prev = this.activeChar;
    this.active = this.active === 'mounir' ? 'hanady' : 'mounir';
    prev.follow = !prev.inCar && Math.hypot(prev.x - this.activeChar.x, prev.z - this.activeChar.z) < 20;
    this.activeChar.follow = false;
    if (this.weapon.drawn && !this.activeChar.inCar) this.attachGun(this.activeChar);
    this.ui.toast(`Tu joues ${this.activeChar.def.name}`);
    this.ui.character(this.activeChar.def);
    this.audio.ui();
  }

  pickup() {
    const h = this.chars.hanady;
    h.follow = false;
    // Hanady marche vers la voiture puis monte
    h.walkTo = { x: this.player.x, z: this.player.z, then: () => { h.inCar = true; h.root.visible = false; this.audio.doorOpen(); setTimeout(() => this.audio.doorClose(), 600); } };
  }

  // -------------------------------------------------- tir
  fire(camera) {
    if (!this.weapon.drawn || this.driving) return;
    const c = this.activeChar;
    const origin = camera.position.clone();
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    // le personnage se tourne vers la cible
    c.heading = Math.atan2(dir.x, dir.z);
    c.sync();
    c.root.updateMatrixWorld(true);
    const muzzle = this.gun.localToWorld(this.gun.userData.muzzle.clone());
    const hit = this.weapon.fire(origin, dir, muzzle, this.world);
    if (hit?.car && !hit.car.alarmed) {
      hit.car.hit = true;
      this.audio.alarm(hit.p.distanceTo(c.root.position));
    }
    this.recoil = 1;
  }

  // -------------------------------------------------- mise à jour à pied
  update(dt, inp, camera) {
    this.weapon.update(dt);
    for (const c of Object.values(this.chars)) {
      if (c.inCar) continue;
      if (c === this.activeChar) this.updateActive(c, dt, inp);
      else this.updateNpc(c, dt);
    }
  }

  moveChar(c, vx, vz, dt) {
    let nx = c.x + vx * dt, nz = c.z + vz * dt;
    const hit = this.world.collide(nx, nz, c.heading, { W: 0.6, L: 0.6 }, c);
    if (hit) { nx = hit.x; nz = hit.z; }
    const carHit = this.world.carAt({ x: nx, y: c.y + 0.8, z: nz }, [this.player]);
    if (carHit) { nx = c.x; nz = c.z; }
    const gh = groundHeight(nx, nz);
    if (gh < SEA_Y - 1.2) { nx = c.x; nz = c.z; } // pas de baignade en eau profonde
    c.x = nx; c.z = nz;
    return groundHeight(c.x, c.z);
  }

  updateActive(c, dt, inp) {
    // déplacement relatif à la caméra
    const f = inp.moveY, s = -inp.moveX;
    const run = inp.boost && !this.aiming;
    const spd = this.aiming ? 1.6 : run ? 6.2 : 2.1;
    const fx = Math.sin(this.camYaw + Math.PI), fz = Math.cos(this.camYaw + Math.PI);
    let mx = fx * f - fz * s, mz = fz * f + fx * s;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const tvx = mx * spd, tvz = mz * spd;
    const k = 1 - Math.exp(-dt * (c.grounded ? 10 : 1.5));
    c.vx += (tvx - c.vx) * k; c.vz += (tvz - c.vz) * k;
    const sp = Math.hypot(c.vx, c.vz);
    if (this.aiming) c.heading = this.camYaw + Math.PI;
    else if (sp > 0.3) {
      const target = Math.atan2(c.vx, c.vz);
      let dh = target - c.heading; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      c.heading += dh * Math.min(1, dt * 10);
    }
    const gh = this.moveChar(c, c.vx, c.vz, dt);
    // saut / gravité
    if (inp.jump && c.grounded) { c.vy = 4.6; c.grounded = false; this.audio.jump(); }
    c.vy -= 13 * dt;
    c.y += c.vy * dt;
    if (c.y <= gh) {
      if (!c.grounded && c.vy < -3) this.audio.land(surfaceAt(c.x, c.z, this.blocks));
      c.y = c.y < gh - 0.3 ? gh : Math.max(c.y, gh); c.vy = 0; c.grounded = true;
      c.y += (gh - c.y) * Math.min(1, dt * 20);
    }
    c.sync();
    c.animate(dt, sp, !c.grounded);
    this.poseAim(c, dt);
  }

  poseAim(c, dt) {
    if (this.gunOwner !== c || !this.weapon.drawn) return;
    const rc = this.recoil = Math.max(0, (this.recoil || 0) - dt * 8);
    if (c.skinned) { if (this.aiming) c.aimPose(this.aimDir, rc); return; }
    const arm = c.arms[0];
    if (this.aiming) {
      arm.sh.rotation.set(-Math.PI / 2 + this.camPitch * 0.9 - rc * 0.25, 0, -0.12);
      arm.el.rotation.set(-0.05, 0, 0);
      const l = c.arms[1];
      l.sh.rotation.set(-1.3 + this.camPitch * 0.9, 0, 0.55); l.el.rotation.set(-0.5, 0, 0);
    } else {
      arm.sh.rotation.x = Math.min(arm.sh.rotation.x, -0.15);
      arm.el.rotation.x = -0.55;
    }
  }

  updateNpc(c, dt) {
    let tx = null, tz = null;
    if (c.walkTo) { tx = c.walkTo.x; tz = c.walkTo.z; }
    else if (c.follow) {
      const a = this.activeChar;
      if (!a.inCar) { tx = a.x; tz = a.z; }
    }
    let sp = 0;
    if (tx !== null) {
      const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
      const stop = c.walkTo ? 2.0 : 2.4;
      if (d > stop) {
        sp = d > 8 ? 5.5 : 2.0;
        c.heading = Math.atan2(dx, dz);
        const gh = this.moveChar(c, dx / d * sp, dz / d * sp, dt);
        c.y += (gh - c.y) * Math.min(1, dt * 12);
        if (d > 60 && !c.walkTo) { c.x = tx - dx / d * 3; c.z = tz - dz / d * 3; }
      } else if (c.walkTo) { const t = c.walkTo.then; c.walkTo = null; t?.(); }
    }
    c.sync();
    c.animate(dt, sp, false);
  }

  // -------------------------------------------------- caméra à pied (épaule)
  camera(cam, dt) {
    const c = this.activeChar;
    const dist = this.aiming ? 1.6 : this.camDist;
    const yaw = this.camYaw, pitch = this.camPitch;
    const shoulder = this.aiming ? 0.55 : 0.35;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const head = new THREE.Vector3(c.x, c.y + (this.aiming ? 1.55 : 1.5), c.z);
    const desired = new THREE.Vector3(
      head.x + Math.sin(yaw) * Math.cos(pitch) * dist + rx * shoulder,
      head.y + Math.sin(pitch) * dist,
      head.z + Math.cos(yaw) * Math.cos(pitch) * dist + rz * shoulder,
    );
    for (let k = 0; k < 6; k++) {
      if (!this.world.collide(desired.x, desired.z, 0, { W: 0.4, L: 0.4 }, null, true)) break;
      desired.lerp(head, 0.25);
    }
    if (this.camPos.lengthSq() === 0) this.camPos.copy(desired);
    this.camPos.lerp(desired, 1 - Math.exp(-dt * 14));
    cam.position.copy(this.camPos);
    const look = new THREE.Vector3(desired.x - Math.sin(yaw) * Math.cos(pitch) * 10, desired.y - Math.sin(pitch) * 10, desired.z - Math.cos(yaw) * Math.cos(pitch) * 10);
    cam.lookAt(look);
    cam.getWorldDirection(this.aimDir);
    const fov = this.aiming ? 42 : 60;
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 10);
    cam.updateProjectionMatrix();
  }

  shoreDist() { const p = this.position(); return Math.abs(p.x - shoreX(p.z)); }
}

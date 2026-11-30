// Voiture du joueur : physique arcade (adhérence, dérapage au frein à main, suspensions),
// phares réels (projecteurs), reflets dynamiques de la ville sur la carrosserie (cube map).
import * as THREE from 'three';
import { buildCarModel, buildWheelGeometry, carMaterials } from './carModels.js';
import { groundHeight, SEA_Y, LAND, BEACH_X0 } from '../world/layout.js';
import { lampLighting, G } from '../render/patches.js';

export class PlayerCar {
  constructor(scene, renderer, settings, T) {
    this.settings = settings;
    this.model = buildCarModel('coupe');
    const s = this.spec = this.model.spec;
    this.mats = carMaterials();
    this.mats.paint.color.set('#b3121f');
    this.mats.paint.metalness = 0.6; this.mats.paint.roughness = 0.28;
    lampLighting(this.mats.paint);
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    for (const [k, g] of Object.entries(this.model.parts)) {
      const m = new THREE.Mesh(g, this.mats[k]);
      m.castShadow = k === 'paint' || k === 'trim' || k === 'interior';
      m.receiveShadow = true;
      this.body.add(m);
    }
    const wg = buildWheelGeometry();
    this.wheels = this.model.wheels.map((w) => {
      const pivot = new THREE.Group();
      pivot.position.set(w.x, s.wheelR, w.z);
      const flip = new THREE.Group();
      if (w.side < 0) flip.rotation.y = Math.PI;
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(wg.tire, this.mats.tire); tire.castShadow = true;
      const rim = new THREE.Mesh(wg.rim, this.mats.rim); rim.castShadow = true;
      spin.add(tire, rim);
      spin.scale.set(s.wheelR, s.wheelR, s.wheelW);
      const brake = new THREE.Mesh(wg.brake, this.mats.brake);
      brake.scale.set(s.wheelR, s.wheelR, s.wheelW);
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.1), new THREE.MeshStandardMaterial({ color: 0xd21f1f, roughness: 0.35, metalness: 0.3 }));
      caliper.position.set(-0.12, 0.12, 0.02);
      flip.add(spin, brake, caliper);
      pivot.add(flip);
      this.root.add(pivot);
      return { ...w, pivot, spin };
    });
    // ombre de contact
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.blob, transparent: true, depthWrite: false, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -4 }));
    blob.scale.set(s.L * 1.15, 1, s.W * 1.4);
    blob.position.y = 0.03;
    blob.renderOrder = 1;
    this.root.add(blob);
    this.blob = blob;

    // phares : deux vrais projecteurs qui éclairent la route et la ville
    this.spots = [];
    for (const zz of [-0.62, 0.62]) {
      const sp = new THREE.SpotLight(0xfff2e0, 0, 90, 0.42, 0.55, 1.6);
      sp.position.set(s.L / 2 - 0.1, s.nose - 0.1, zz);
      sp.target.position.set(s.L / 2 + 20, -1.5, zz * 1.5);
      this.root.add(sp, sp.target);
      this.spots.push(sp);
    }
    this.tailGlow = new THREE.PointLight(0xff2010, 0, 6, 2);
    this.tailGlow.position.set(-s.L / 2 - 0.6, s.deck - 0.2, 0);
    this.root.add(this.tailGlow);
    scene.add(this.root);

    // reflets dynamiques (cube camera) : la ville se reflète réellement sur la peinture
    this.cubeRT = null;
    this.cubeCam = null;
    this.setReflections(renderer, scene, settings);

    // état physique
    this.y = 0; this.vx = 0; this.vz = 0; this.yaw = 0;
    this.speed = 0; this.steer = 0; this.wheelRot = 0;
    this.pitch = 0; this.roll = 0; this.pitchV = 0; this.rollV = 0;
    this.headlights = true;
    this.frame = 0;
    this.x = 372; this.z = -201.75; this.heading = Math.PI; // avenue face au soleil couchant, cap à l'ouest
  }

  // remplace la carrosserie procédurale par le modèle glTF détaillé
  useHero(hero, renderer, scene) {
    for (const ch of [...this.body.children]) this.body.remove(ch);
    for (const w of this.wheels) w.pivot.removeFromParent();
    this.body.add(hero.root);
    this.hero = hero;
    const d = hero.dims;
    this.spec = { ...this.spec, L: d.x, W: Math.min(d.z, 2.05), roof: d.y, belt: d.y * 0.62, wheelR: hero.wheelR, nose: d.y * 0.45, deck: d.y * 0.6 };
    this.wheels = hero.wheels.map((w) => ({ front: w.front, side: 1, pivot: w.steer, spin: w.spin }));
    for (const sp of this.spots) { sp.position.set(d.x / 2 - 0.15, d.y * 0.42, sp.position.z); sp.target.position.set(d.x / 2 + 20, -1.5, sp.position.z * 1.5); }
    this.blob.scale.set(d.x * 1.1, 1, d.z * 1.25);
    // reflets dynamiques sur les peintures du modèle
    this.mats.paint = hero.paints[0] || this.mats.paint;
    this.heroPaints = hero.paints;
    for (const m of hero.paints) { m.color.set('#a3101c'); m.clearcoat = 1; m.clearcoatRoughness = 0.03; }
    this.setReflections(renderer, scene, this.settings);
  }

  setReflections(renderer, scene, settings) {
    if (this.cubeRT) { this.cubeRT.dispose(); this.cubeRT = null; }
    if (settings.carReflections) {
      this.cubeRT = new THREE.WebGLCubeRenderTarget(settings.cubeSize, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      this.cubeCam = new THREE.CubeCamera(0.5, 900, this.cubeRT);
      this.mats.paint.envMap = this.cubeRT.texture;
      this.mats.glass.envMap = this.cubeRT.texture;
      if (this.hero) { for (const m of this.hero.paints) { m.envMap = this.cubeRT.texture; m.needsUpdate = true; } this.hero.glass.envMap = this.cubeRT.texture; this.hero.glass.needsUpdate = true; }
      this.mats.rim.envMap = this.cubeRT.texture;
      this.mats.chrome.envMap = this.cubeRT.texture;
    } else {
      this.cubeCam = null;
      for (const k of ['paint', 'glass', 'rim', 'chrome']) this.mats[k].envMap = null;
      if (this.hero) { for (const m of this.hero.paints) { m.envMap = null; m.needsUpdate = true; } this.hero.glass.envMap = null; }
    }
    for (const k of ['paint', 'glass', 'rim', 'chrome']) this.mats[k].needsUpdate = true;
  }

  updateReflections(renderer, scene) {
    if (!this.cubeCam) return;
    if (this.frame++ % this.settings.cubeEvery !== 0) return;
    this.root.visible = false;
    this.cubeCam.position.set(this.x, this.y + 0.9, this.z);
    this.cubeCam.update(renderer, scene);
    this.root.visible = true;
  }

  update(dt, input, world) {
    const s = this.spec;
    const fx = Math.cos(this.heading), fz = -Math.sin(this.heading);
    const rx = Math.sin(this.heading), rz = Math.cos(this.heading);
    let vF = this.vx * fx + this.vz * fz;
    let vL = this.vx * rx + this.vz * rz;
    const throttle = input.throttle, brake = input.brake, hand = input.handbrake;
    const boost = input.boost ? 1.45 : 1;
    // moteur / freins
    const maxV = 68 * (input.boost ? 1.15 : 1);
    let acc = 0;
    if (throttle > 0) acc += (vF < 0 ? 22 : 13.5 * boost * (1 - Math.min(1, Math.max(0, vF) / maxV) ** 1.6)) * throttle;
    if (brake > 0) acc -= vF > 0.5 ? 24 * brake : (vF > -14 ? 8 * brake : 0);
    acc -= vF * 0.012 * Math.abs(vF) * 0.1 + vF * 0.05; // traînée aéro + roulement
    if (hand) acc -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 6);
    const ground = groundHeight(this.x, this.z);
    const onSand = this.x > BEACH_X0 + 1;
    if (onSand) acc -= vF * 0.6;
    vF += acc * dt;
    // direction (moins de braquage à haute vitesse)
    const steerTarget = input.steer * (0.62 / (1 + Math.abs(vF) * 0.035));
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 9);
    const wb = s.wb;
    let yawRate = (vF * Math.tan(this.steer)) / wb;
    // adhérence latérale (dérapage au frein à main)
    const grip = hand ? 1.6 : onSand ? 6 : 11;
    vL -= vL * Math.min(1, grip * dt);
    if (hand) yawRate *= 1.35;
    // inertie de lacet
    this.yaw += (yawRate - this.yaw) * Math.min(1, dt * (hand ? 3 : 10));
    this.heading += this.yaw * dt;
    const nfx = Math.cos(this.heading), nfz = -Math.sin(this.heading);
    const nrx = Math.sin(this.heading), nrz = Math.cos(this.heading);
    this.vx = nfx * vF + nrx * vL;
    this.vz = nfz * vF + nrz * vL;
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;

    // collisions (bâtiments, mobilier, voitures)
    const hit = world.collide(nx, nz, this.heading, s, this);
    if (hit) {
      nx = hit.x; nz = hit.z;
      const dot = this.vx * hit.nx + this.vz * hit.nz;
      if (dot < 0) {
        this.vx -= dot * hit.nx * 1.35; this.vz -= dot * hit.nz * 1.35;
        this.vx *= 0.7; this.vz *= 0.7;
        this.shake = Math.min(1, Math.abs(dot) / 15);
        if (Math.abs(dot) > 2.5) this.onImpact?.(Math.abs(dot));
      }
    }
    // limites de la carte : le quai ne se franchit pas, l'eau ralentit
    if (nx < LAND.minX + 1.5) { nx = LAND.minX + 1.5; this.vx = Math.abs(this.vx) * 0.3; }
    if (nz < LAND.minZ + 1.5 && nx < BEACH_X0) { nz = LAND.minZ + 1.5; this.vz = Math.abs(this.vz) * 0.3; }
    if (nz > LAND.maxZ - 1.5 && nx < BEACH_X0) { nz = LAND.maxZ - 1.5; this.vz = -Math.abs(this.vz) * 0.3; }
    if (nz < LAND.minZ - 3) { nz = LAND.minZ - 3; this.vz = Math.abs(this.vz) * 0.3; }
    if (nz > LAND.maxZ + 3) { nz = LAND.maxZ + 3; this.vz = -Math.abs(this.vz) * 0.3; }
    this.x = nx; this.z = nz;
    const gh = groundHeight(this.x, this.z);
    if (gh < SEA_Y - 0.5) { this.vx *= 0.9; this.vz *= 0.9; }
    if (this.x > 600) { this.x = 600; this.vx = -Math.abs(this.vx) * 0.2; }
    const prevY = this.y;
    this.y += (Math.max(gh, SEA_Y - 0.6) - this.y) * Math.min(1, dt * 14);
    this.speed = vF;
    this.slip = Math.abs(vL) + (hand ? Math.abs(vF) * 0.15 : 0);
    this.wheelRot += (vF * dt) / s.wheelR * (hand ? 0.2 : 1);

    // suspensions (tangage/roulis amortis)
    const longAcc = acc, latAcc = vF * this.yaw;
    const tp = THREE.MathUtils.clamp(longAcc * 0.0024, -0.045, 0.035);
    const tr = THREE.MathUtils.clamp(latAcc * 0.0045, -0.07, 0.07);
    this.pitchV += ((tp - this.pitch) * 90 - this.pitchV * 11) * dt;
    this.rollV += ((tr - this.roll) * 90 - this.rollV * 11) * dt;
    this.pitch += this.pitchV * dt; this.roll += this.rollV * dt;
    const bump = (this.y - prevY) * 2;
    this.pitchV += bump * 3;

    // transformations
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.set(0, this.heading, 0);
    this.body.rotation.set(this.roll, 0, this.pitch, 'YXZ');
    this.body.position.y = 0;
    for (const w of this.wheels) {
      w.pivot.rotation.y = w.front ? this.steer : 0;
      // rotation de roue : côté droit (+z) tourne autour de -z
      w.spin.rotation.z = w.side > 0 ? -this.wheelRot : this.wheelRot;
    }
    // feux
    const night = G.uNight.value;
    const on = this.headlights ? 1 : 0;
    for (const sp of this.spots) sp.intensity = on * (night * 900 + 30);
    this.mats.headlight.color.setScalar(on ? 1.5 + night * 9 : 0.4);
    if (this.hero) {
      for (const m of this.hero.lights.head) m.emissiveIntensity = on ? 2 + night * 10 : 0.2;
      for (const m of this.hero.lights.brake) m.emissiveIntensity = (brake > 0 && vF > 0.5) ? 14 : (0.8 + night * 3) * on;
    }
    const braking = brake > 0 && vF > 0.5;
    this.mats.taillight.color.setRGB(1, 0.1, 0.05).multiplyScalar(braking ? 6 : (0.6 + night * 2.2 * on));
    this.tailGlow.intensity = braking ? 1.2 : 0;
  }
}

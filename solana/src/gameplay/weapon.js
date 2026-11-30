// Pistolet : modèle 3D, visée, tir (lancer de rayon sur la ville), flash de bouche, traçante,
// étincelles et poussière, impacts sur les murs, munitions et rechargement.
import * as THREE from 'three';
import { groundHeight, SEA_Y } from '../world/layout.js';

export function pistolMesh() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.35, metalness: 0.9 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.7, metalness: 0.1 });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.035, 0.19), steel); slide.position.set(0, 0.03, 0.07);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.16), poly); frame.position.set(0, 0.0, 0.06);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.045), poly); grip.position.set(0, -0.05, 0.0); grip.rotation.x = -0.25;
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.005, 6, 12, Math.PI), poly); guard.rotation.y = Math.PI / 2; guard.position.set(0, -0.012, 0.04);
  for (const m of [slide, frame, grip, guard]) { m.castShadow = true; g.add(m); }
  g.userData.muzzle = new THREE.Vector3(0, 0.03, 0.17);
  return g;
}

export class Weapon {
  constructor(scene, audio, T) {
    this.scene = scene; this.audio = audio;
    this.drawn = false; this.mag = 12; this.magSize = 12; this.reserve = 84;
    this.cool = 0; this.reloading = 0;
    // flash de bouche
    this.flashLight = new THREE.PointLight(0xffb060, 0, 14, 2);
    scene.add(this.flashLight);
    const fc = document.createElement('canvas'); fc.width = fc.height = 128;
    const x = fc.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.2, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
    x.fillStyle = gr; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 22 : 64; x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
    x.fill();
    const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: ftex, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(6, 4, 2) }));
    this.flash.scale.setScalar(0.45); this.flash.visible = false;
    scene.add(this.flash);
    // traçante
    this.tracerGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    this.tracer = new THREE.Line(this.tracerGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(5, 3.5, 1.5), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }));
    this.tracer.frustumCulled = false; this.tracer.visible = false;
    scene.add(this.tracer);
    // particules (étincelles + poussière)
    const N = 400;
    this.pN = N; this.pi = 0;
    this.pPos = new Float32Array(N * 3); this.pVel = new Float32Array(N * 3); this.pLife = new Float32Array(N); this.pCol = new Float32Array(N * 3);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.parts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.parts.frustumCulled = false;
    scene.add(this.parts);
    // impacts de balles (décalcomanies)
    const hc = document.createElement('canvas'); hc.width = hc.height = 64;
    const h = hc.getContext('2d');
    const hg = h.createRadialGradient(32, 32, 0, 32, 32, 30);
    hg.addColorStop(0, 'rgba(10,8,6,1)'); hg.addColorStop(0.25, 'rgba(25,22,20,0.9)'); hg.addColorStop(0.6, 'rgba(60,55,50,0.35)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
    h.fillStyle = hg; h.fillRect(0, 0, 64, 64);
    const htex = new THREE.CanvasTexture(hc); htex.colorSpace = THREE.SRGBColorSpace;
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshStandardMaterial({ map: htex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }), 80);
    this.holes.count = 0; this.holeI = 0; this.holes.frustumCulled = false;
    scene.add(this.holes);
    this.flashT = 0;
  }

  toggle() {
    this.drawn = !this.drawn;
    if (this.drawn) this.audio.gunDraw(); else this.audio.gunHolster();
    return this.drawn;
  }

  reload() {
    if (this.reloading > 0 || this.mag === this.magSize || this.reserve <= 0) return false;
    this.reloading = 1.3;
    this.audio.reload();
    return true;
  }

  // origine & direction en coordonnées monde ; world = { static collide, cars }
  fire(origin, dir, muzzle, world) {
    if (this.cool > 0 || this.reloading > 0) return null;
    if (this.mag <= 0) { this.audio.dryFire(); this.cool = 0.25; return null; }
    this.mag--; this.cool = 0.16;
    this.audio.gunShot(0);
    this.flashT = 0.05;
    this.flash.position.copy(muzzle); this.flash.visible = true; this.flash.material.rotation = Math.random() * 6;
    this.flashLight.position.copy(muzzle); this.flashLight.intensity = 60;
    // dispersion légère
    const d = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.008, (Math.random() - 0.5) * 0.008, (Math.random() - 0.5) * 0.008)).normalize();
    const hit = this.trace(origin, d, world);
    const end = hit ? hit.p : origin.clone().addScaledVector(d, 220);
    const a = this.tracerGeo.attributes.position;
    a.setXYZ(0, muzzle.x, muzzle.y, muzzle.z); a.setXYZ(1, end.x, end.y, end.z); a.needsUpdate = true;
    this.tracer.visible = true;
    if (hit) {
      const dist = origin.distanceTo(hit.p);
      this.audio.impact(hit.kind, dist);
      this.spawn(hit.p, hit.n, hit.kind);
      if (hit.kind !== 'water' && hit.kind !== 'glass') this.decal(hit.p, hit.n);
    }
    // douille éjectée (particule chaude)
    this.emit(muzzle, new THREE.Vector3(-dir.z * 2 + (Math.random() - 0.5), 2.5, dir.x * 2), [1.6, 1.1, 0.4], 0.9);
    return hit;
  }

  // lancer de rayon par pas : sol, eau, bâtiments, mobilier, voitures
  trace(o, d, world) {
    const p = new THREE.Vector3();
    let prev = o.clone();
    for (let t = 0.6; t < 220; t += t < 30 ? 0.2 : 0.5) {
      p.copy(o).addScaledVector(d, t);
      const gh = groundHeight(p.x, p.z);
      if (p.y < SEA_Y && gh < SEA_Y) return { p: p.clone().setY(SEA_Y), n: new THREE.Vector3(0, 1, 0), kind: 'water' };
      if (p.y <= gh) return { p: p.clone().setY(gh + 0.01), n: new THREE.Vector3(0, 1, 0), kind: 'concrete' };
      const car = world.carAt(p);
      if (car) { car.hit = true; return { p: p.clone(), n: d.clone().negate(), kind: p.y > (car.spec.belt || 0.9) ? 'glass' : 'metal', car }; }
      const c = world.staticAt(p);
      if (c) {
        // normale approximative : face de la boîte la plus proche
        let n = new THREE.Vector3(-d.x, 0, -d.z).normalize();
        if (c.x0 !== undefined) {
          const m = [p.x - c.x0, c.x1 - p.x, p.z - c.z0, c.z1 - p.z];
          const k = m.indexOf(Math.min(...m));
          n = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1)][k];
          p.copy(prev);
        }
        return { p: p.clone(), n, kind: c.x0 !== undefined ? 'concrete' : 'metal' };
      }
      prev.copy(p);
    }
    return null;
  }

  emit(p, v, col, life) {
    const i = this.pi = (this.pi + 1) % this.pN;
    this.pPos.set([p.x, p.y, p.z], i * 3); this.pVel.set([v.x, v.y, v.z], i * 3); this.pCol.set(col, i * 3); this.pLife[i] = life;
  }

  spawn(p, n, kind) {
    const sparks = kind === 'metal' || kind === 'concrete';
    for (let k = 0; k < (sparks ? 16 : 10); k++) {
      const v = new THREE.Vector3(n.x + (Math.random() - 0.5) * 1.6, n.y + Math.random() * 1.2, n.z + (Math.random() - 0.5) * 1.6).multiplyScalar(2 + Math.random() * 5);
      const hot = kind === 'metal' || Math.random() < 0.35;
      const col = kind === 'water' ? [0.6, 0.7, 0.8] : hot ? [4, 2.2, 0.6] : [0.5, 0.45, 0.4];
      this.emit(p, v, col, 0.25 + Math.random() * 0.5);
    }
  }

  decal(p, n) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const s = 0.7 + Math.random() * 0.6;
    m.compose(p.clone().addScaledVector(n, 0.02), q, new THREE.Vector3(s, s, s));
    this.holes.setMatrixAt(this.holeI, m);
    this.holeI = (this.holeI + 1) % 80;
    this.holes.count = Math.max(this.holes.count, this.holeI);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    this.cool = Math.max(0, this.cool - dt);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) { const n = Math.min(this.magSize - this.mag, this.reserve); this.mag += n; this.reserve -= n; }
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.visible = false; this.tracer.visible = false; } }
    this.flashLight.intensity *= Math.exp(-dt * 40);
    const P = this.pPos, V = this.pVel, L = this.pLife, C = this.pCol;
    for (let i = 0; i < this.pN; i++) {
      if (L[i] <= 0) continue;
      L[i] -= dt;
      V[i * 3 + 1] -= 9.8 * dt;
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
      if (L[i] <= 0) { P[i * 3 + 1] = -1000; C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 0; }
      else { C[i * 3] *= 0.97; C[i * 3 + 1] *= 0.95; C[i * 3 + 2] *= 0.93; }
    }
    this.parts.geometry.attributes.position.needsUpdate = true;
    this.parts.geometry.attributes.color.needsUpdate = true;
  }
}

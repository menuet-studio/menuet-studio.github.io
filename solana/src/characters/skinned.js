// Personnages 3D animés (squelette + animations idle/marche/course), visée par cinématique inverse simple.
// Modèles : « Michelle » (Mixamo, exemples three.js), avatar Ready Player Me (exemples three.js),
// animations du modèle « Soldier » (Mixamo, exemples three.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skClone, retargetClip } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS } from './human.js';

let assets = null;

export async function loadCharacterAssets(base, onProgress) {
  const L = new GLTFLoader();
  const [anim, hanady, mounir] = await Promise.all([
    L.loadAsync(base + 'anims.glb'), L.loadAsync(base + 'hanady.glb'), L.loadAsync(base + 'mounir.glb'),
  ]);
  onProgress?.(1);
  // teint de peau de Hanady : texture recolorée (peau claire / mate)
  try {
    const tex = await new THREE.TextureLoader().loadAsync(base + 'hanady_skin.png');
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
    hanady.scene.traverse((o) => { if (o.isMesh && o.material?.map) { tex.wrapS = o.material.map.wrapS; tex.wrapT = o.material.map.wrapT; o.material.map = tex; o.material.needsUpdate = true; } });
  } catch (e) { /* texture d'origine conservée */ }
  const src = anim.scene.getObjectByProperty('type', 'SkinnedMesh');
  // transfert des animations Mixamo vers chaque squelette (cuisson sur une copie, rotations seules)
  const bake = (gltf, prefix) => {
    const copy = skClone(gltf.scene);
    let tgt = null; copy.traverse((o) => { if (!tgt && o.isSkinnedMesh) tgt = o; });
    const names = {};
    tgt.skeleton.bones.forEach((b) => { names[b.name] = prefix + b.name.replace(/^mixamorig/, ''); });
    const hip = tgt.skeleton.bones.find((b) => /Hips$/.test(b.name)).name;
    const out = {};
    for (const [k, n] of [['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run']]) {
      const clip = anim.animations.find((c) => c.name === n);
      const rc = retargetClip(tgt, src, clip, { names, hip, fps: 30, useFirstFramePosition: true });
      rc.tracks = rc.tracks.filter((t) => t.name.endsWith('.quaternion'));
      rc.tracks.forEach((t) => { t.name = t.name.replace(/^\.bones\[([^\]]+)\]/, '$1'); });
      rc.name = k;
      out[k] = rc;
    }
    return out;
  };
  assets = {
    hanady: { scene: hanady.scene, clips: bake(hanady, 'mixamorig') },
    mounir: { scene: mounir.scene, clips: bake(mounir, 'mixamorig') },
  };
  return assets;
}

export function hasCharacterAssets() { return !!assets; }

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class SkinnedHuman {
  constructor(key, cloneIt = false) {
    const a = assets[key];
    const def = this.def = CHARACTERS[key];
    this.key = key; this.skinned = true;
    const model = cloneIt ? skClone(a.scene) : a.scene;
    this.root = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(model);
    this.root.add(inner);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const k = def.height / Math.max(0.5, box.max.y - box.min.y);
    inner.scale.setScalar(k);
    inner.position.y = -box.min.y * k;
    inner.rotation.y = Math.PI; // les animations transférées regardent vers -z
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        if (o.material) { o.material.envMapIntensity = 0.8; if (o.material.roughness !== undefined) o.material.roughness = Math.max(0.35, o.material.roughness); }
      }
    });
    const bone = (n) => { let b = null; model.traverse((o) => { if (!b && o.isBone && o.name.replace(/^mixamorig:?/, '') === n) b = o; }); return b; };
    this.bones = { rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'), lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'), spine: bone('Spine1') };
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const [n, clip] of Object.entries(a.clips)) {
      const act = this.mixer.clipAction(clip);
      act.play(); act.setEffectiveWeight(n === 'idle' ? 1 : 0);
      this.actions[n] = act;
    }
    // interface compatible avec Human (attache du pistolet sur la main droite)
    const handProxy = new THREE.Group();
    if (this.bones.rHand) {
      this.bones.rHand.add(handProxy);
      this.bones.rHand.updateMatrixWorld(true);
      const ws = this.bones.rHand.getWorldScale(new THREE.Vector3());
      handProxy.scale.setScalar(1 / ws.x);
    }
    this.arms = [{ el: handProxy, sh: new THREE.Group() }, { el: new THREE.Group(), sh: new THREE.Group() }];
    this.gunInHand = true;
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0; this.heading = 0; this.speed = 0; this.grounded = true;
    this.lastCycle = 0; this.onStep = null; this.t = 0;
  }

  place(x, z, y, heading = 0) { this.x = x; this.z = z; this.y = y; this.heading = heading; this.sync(); }
  sync() { this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.heading; }

  animate(dt, speed, airborne = false) {
    this.t += dt;
    const walkW = THREE.MathUtils.clamp(speed / 1.6, 0, 1) * (1 - THREE.MathUtils.clamp((speed - 2.4) / 2.2, 0, 1));
    const runW = THREE.MathUtils.clamp((speed - 2.4) / 2.2, 0, 1);
    const idleW = Math.max(0, 1 - walkW - runW);
    const A = this.actions;
    A.idle.setEffectiveWeight(idleW); A.walk.setEffectiveWeight(walkW); A.run.setEffectiveWeight(runW);
    // vitesse de lecture calée sur la vitesse réelle (pieds qui ne glissent pas)
    A.walk.timeScale = speed > 0.1 ? THREE.MathUtils.clamp(speed / 1.5, 0.6, 1.6) : 1;
    A.run.timeScale = speed > 0.1 ? THREE.MathUtils.clamp(speed / 5.2, 0.7, 1.4) : 1;
    this.mixer.update(airborne ? dt * 0.3 : dt);
    // pas : 2 par cycle de l'animation dominante
    const act = runW > walkW ? A.run : A.walk;
    const cyc = (act.time / act.getClip().duration) * 2;
    if (speed > 0.3 && !airborne && Math.floor(cyc) !== Math.floor(this.lastCycle)) this.onStep?.(runW);
    this.lastCycle = cyc;
    this.speed = speed;
  }

  // oriente un segment de bras (os -> enfant) vers une direction monde
  pointBone(b, child, dirWorld) {
    if (!b || !child) return;
    b.updateMatrixWorld(true);
    const p0 = b.getWorldPosition(_v), p1 = child.getWorldPosition(_v2);
    const cur = p1.sub(p0).normalize();
    _q.setFromUnitVectors(cur, dirWorld);
    const wq = b.getWorldQuaternion(_q2);
    const target = _q.multiply(wq);
    const parentQ = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(parentQ.multiply(target));
    b.updateMatrixWorld(true);
  }

  // pose de visée à deux mains (après l'animation)
  aimPose(dir, recoil = 0) {
    const B = this.bones;
    const d = dir.clone();
    d.y += recoil * 0.12;
    d.normalize();
    this.pointBone(B.rArm, B.rFore, d);
    this.pointBone(B.rFore, B.rHand, d);
    const left = d.clone().add(new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(-0.25)).normalize();
    this.pointBone(B.lArm, B.lFore, left);
    this.pointBone(B.lFore, B.lHand, d);
  }
}

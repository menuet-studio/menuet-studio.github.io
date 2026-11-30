// Chargement de la voiture détaillée (glTF « Car Concept », CC BY 4.0 — Eric Chadwick / DGG, d'après un modèle CC0 d'Unity Fan).
// Le modèle est réorienté (avant = +x, haut = +y), les logos sont retirés, les roues reçoivent des pivots.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export async function loadHeroCar(url, onProgress) {
  const gltf = await new GLTFLoader().loadAsync(url, (e) => e.total && onProgress?.(e.loaded / e.total));
  const model = gltf.scene;
  const outer = new THREE.Group();
  const upFix = new THREE.Group();
  upFix.add(model);
  outer.add(upFix);

  // repérage des axes : le plus long = longueur, le plus court = hauteur
  model.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const axes = [['x', size.x], ['y', size.y], ['z', size.z]].sort((a, b) => a[1] - b[1]);
  const upAxis = axes[0][0], lenAxis = axes[2][0];
  if (upAxis === 'z') upFix.rotation.x = -Math.PI / 2;
  else if (upAxis === 'x') upFix.rotation.z = Math.PI / 2;
  outer.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(upFix);
  // longueur sur x
  const s2 = box.getSize(new THREE.Vector3());
  if (s2.z > s2.x) upFix.rotation.y = 0, outer.rotation.y = Math.PI / 2;
  outer.updateMatrixWorld(true);

  // l'avant = côté des phares
  let head = null;
  model.traverse((o) => { if (!head && /Headlight/i.test(o.name)) head = o; });
  const final = new THREE.Group();
  final.add(outer);
  final.updateMatrixWorld(true);
  if (head) {
    const hc = new THREE.Box3().setFromObject(head).getCenter(new THREE.Vector3());
    const bc = new THREE.Box3().setFromObject(outer).getCenter(new THREE.Vector3());
    if (hc.x < bc.x) outer.rotation.y += Math.PI;
  }
  final.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(outer);
  const c = box.getCenter(new THREE.Vector3());
  outer.position.set(-c.x, -box.min.y, -c.z);
  final.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(final);
  const dims = box.getSize(new THREE.Vector3());

  // matériaux : retire les logos, remplace la transmission (coûteuse) par un verre teinté
  let logoTex = null;
  model.traverse((o) => { if (o.isMesh && o.material?.name === 'License') logoTex = o.material.map; });
  const paints = [];
  const lights = { head: [], brake: [], signal: [] };
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d10, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.7, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 1.8 });
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const fix = (m) => {
      if (!m) return m;
      if (logoTex && m.emissiveMap === logoTex) { m.emissiveMap = null; m.emissive.setRGB(0, 0, 0); }
      if (m.name === 'License') { m.map = null; m.color.set(0xf1f1ea); }
      if (m.name === 'Glass' || m.transmission > 0) return glass;
      if (/^Paint 1/.test(m.name)) paints.push(m);
      if (m.name === 'Headlight') lights.head.push(m);
      if (m.name === 'Brakelight') lights.brake.push(m);
      if (m.name === 'Signallight') lights.signal.push(m);
      if (m.isMeshStandardMaterial) m.envMapIntensity = 1.2;
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });

  // roues : pivot de braquage (axe vertical) + pivot de rotation (axe latéral)
  const wheels = [];
  const wheelNodes = [];
  model.traverse((o) => { if (/^Wheel(Front|Rear)(L|R)$/.test(o.name)) wheelNodes.push(o); });
  for (const w of wheelNodes) {
    const wb = new THREE.Box3().setFromObject(w);
    const wc = wb.getCenter(new THREE.Vector3());
    const r = wb.getSize(new THREE.Vector3()).y / 2;
    // centre dans le repère final, puis réparentage sous des pivots placés au centre
    const steer = new THREE.Group();
    const spin = new THREE.Group();
    steer.position.copy(wc);
    final.add(steer);
    steer.add(spin);
    // conserve la transformation monde de la roue
    final.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(spin.matrixWorld).invert();
    const m = new THREE.Matrix4().multiplyMatrices(inv, w.matrixWorld);
    w.removeFromParent();
    m.decompose(w.position, w.quaternion, w.scale);
    spin.add(w);
    // les disques/étriers ne tournent pas : on les sort du pivot de rotation
    for (const ch of [...w.children]) {
      if (/Brake(Pad)/i.test(ch.name)) {
        const mm = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(steer.matrixWorld).invert(), ch.matrixWorld);
        ch.removeFromParent(); mm.decompose(ch.position, ch.quaternion, ch.scale); steer.add(ch);
      }
    }
    wheels.push({ steer, spin, front: /Front/.test(w.name), side: wc.z > 0 ? 1 : -1, r });
  }
  const wheelR = wheels.length ? wheels[0].r : 0.36;
  return { root: final, wheels, paints, lights, glass, dims, wheelR };
}

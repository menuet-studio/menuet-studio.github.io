// Solana Bay — point d'entrée : rendu, monde, boucle de jeu, caméra, réglages.
import * as THREE from 'three';
import { PRESETS, RESOLUTIONS, detectPreset, loadSettings, saveSettings, makeSettings } from './settings.js';
import { TEX, tick } from './util/tex.js';
import { groundTextures, frondTexture, trunkTextures, leafClusterTexture } from './world/textures.js';
import { blocks as makeBlocks, promenades, XS, ZS } from './world/layout.js';
import { buildGround } from './world/ground.js';
import { buildCity, setRoofTextures } from './world/buildings.js';
import { buildOcean } from './world/ocean.js';
import { SkySystem } from './world/sky.js';
import { buildVegetation } from './world/vegetation.js';
import { vegetationSpots } from './world/placement.js';
import { buildProps } from './world/props.js';
import { CollisionWorld } from './world/collision.js';
import { Traffic } from './vehicles/traffic.js';
import { PlayerCar } from './vehicles/player.js';
import { Post } from './render/post.js';
import { G } from './render/patches.js';
import { Input } from './ui/input.js';
import { buildMenu } from './ui/menu.js';
import { loadHeroCar } from './vehicles/heroCar.js';
import { Audio } from './audio.js';
import { Weapon } from './gameplay/weapon.js';
import { Controller } from './gameplay/controller.js';
import { Story } from './gameplay/story.js';
import { Crowd } from './characters/crowd.js';
import { loadCharacterAssets } from './characters/skinned.js';
import { Minimap } from './ui/minimap.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const bar = $('bar'), status = $('status');
const progress = (msg, f) => { status.textContent = msg; bar.style.width = `${Math.round(f * 100)}%`; };

async function main() {
  // ---------------- Moteur de rendu
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
  } catch (e) {
    status.textContent = 'WebGL2 est indisponible dans ce navigateur. Activez l’accélération matérielle puis rechargez la page.';
    return;
  }
  const detected = detectPreset(renderer);
  let settings = loadSettings() || makeSettings(detected.preset);
  // complète les anciens réglages avec les nouvelles clés éventuelles
  settings = { ...PRESETS[settings.preset], ...settings };
  $('gpu').textContent = `GPU : ${detected.gpu || 'inconnu'} · préréglage ${PRESETS[settings.preset].label}`;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = settings.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  TEX.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const S = settings.texSize;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.25, 9000);
  camera.position.set(420, 6, 80);

  // ---------------- Construction du monde
  progress('Textures du sol', 0.04); await tick();
  const T = await groundTextures(S);
  setRoofTextures(T);
  progress('Végétation', 0.18); await tick();
  T.frond = frondTexture(Math.min(1024, S));
  T.trunk = trunkTextures(Math.min(1024, S));
  T.leaves = [leafClusterTexture(Math.min(512, S / 2), 0), leafClusterTexture(Math.min(512, S / 2), 1)];

  const blocks = makeBlocks();
  const proms = promenades();
  progress('Ciel et lumière', 0.22); await tick();
  const sky = new SkySystem(renderer, scene, settings);

  const city = await buildCity(blocks, S, progress);
  scene.add(city.group);
  progress('Rues et plage', 0.68); await tick();
  const ground = buildGround(T, blocks, proms);
  scene.add(ground.group);
  progress('Océan', 0.74); await tick();
  const ocean = buildOcean(T, settings.oceanSeg);
  scene.add(ocean.mesh);
  progress('Mobilier urbain', 0.78); await tick();
  const props = buildProps(T, settings, blocks);
  scene.add(props.group);
  progress('Palmiers et arbres', 0.82); await tick();
  const spots = vegetationSpots(blocks, city.treeSpots, settings);
  const veg = buildVegetation(T, spots, settings);
  scene.add(veg.group);

  // balises aériennes clignotantes des gratte-ciel
  const avMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  const av = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 8, 6), avMat, Math.max(1, city.aviation.length));
  city.aviation.forEach((p, i) => av.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
  av.count = city.aviation.length;
  av.computeBoundingSphere();
  scene.add(av);

  progress('Circulation', 0.88); await tick();
  const traffic = new Traffic(T, settings);
  scene.add(traffic.group);
  const player = new PlayerCar(scene, renderer, settings, T);

  const world = new CollisionWorld();
  world.addAll(city.colliders);
  world.addAll(props.colliders);
  world.addAll(veg.colliders);
  world.dynamic = [...traffic.obstacles(), [player]];

  progress('Voiture détaillée', 0.9); await tick();
  try {
    const hero = await loadHeroCar('assets/models/carconcept.glb', (f) => progress('Voiture détaillée', 0.9 + f * 0.03));
    player.useHero(hero, renderer, scene);
  } catch (e) { console.warn('Modèle de voiture indisponible, carrosserie procédurale conservée', e); }

  progress('Personnages', 0.93); await tick();
  try { await loadCharacterAssets('assets/models/'); } catch (e) { console.warn('Personnages 3D indisponibles', e); }

  // ---------------- Interface de jeu (sous-titres, objectifs, bandeaux)
  const ui = {
    toast: (m) => toast(m),
    subtitle(name, color, text) { $('subs').innerHTML = name ? `<b style="color:${color}">${name} :</b>${text}` : ''; },
    objective(t) { const o = $('objective'); o.classList.toggle('hidden', !t); if (t) o.textContent = t; },
    banner(small, big) { const b = $('banner'); b.querySelector('small').textContent = small; b.querySelector('b').textContent = big; b.classList.add('on'); clearTimeout(ui._bt); ui._bt = setTimeout(() => b.classList.remove('on'), 3600); },
    character(def) { $('charBadge').innerHTML = `<span style="color:${def.color}">●</span> ${def.name.toUpperCase()}`; },
  };
  const audio = new Audio();
  const weapon = new Weapon(scene, audio, T);
  const ctl = new Controller({ scene, player, world, audio, weapon, blocks, ui });
  world.dynamic.push(Object.values(ctl.chars).map((c) => Object.assign(c, { spec: { L: 0.5, W: 0.5, roof: 1.8 } })));
  const story = new Story(scene, ui, audio);
  const crowd = new Crowd(scene, blocks, settings.peds ?? 80, audio);
  const minimap = new Minimap(blocks);
  player.onImpact = (f) => audio.crash(Math.min(1, f / 14));

  progress('Compilation des shaders', 0.93); await tick();
  const post = new Post(renderer, scene, camera);
  let pixelRatio = 1;
  const computePR = () => {
    const native = Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio);
    const res = settings.resolution;
    if (res === 'native') return Math.min(window.devicePixelRatio || 1, 3);
    if (res === 'auto') return dyn.pr ?? native;
    const target = parseInt(res, 10);
    return Math.max(0.3, Math.min(3, target / innerHeight));
  };
  const dyn = { pr: null, acc: 0, n: 0, t: 0, cool: 0 };
  const resize = () => {
    pixelRatio = computePR();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    if (post.composer) post.setSize(innerWidth, innerHeight, pixelRatio);
  };
  pixelRatio = computePR();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  post.build(settings, innerWidth, innerHeight, pixelRatio);
  addEventListener('resize', resize);

  // précompilation (évite les saccades au premier affichage)
  sky.update(0, player.root.position, camera);
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  progress('Prêt', 1);

  // ---------------- Interface
  const input = new Input(canvas);
  const hud = $('hud'), fpsEl = $('fps'), spd = $('spd'), gear = $('gear'), clock = $('clock'), toastEl = $('toast');
  let toastT = 0;
  const toast = (m) => { toastEl.textContent = m; toastEl.classList.add('on'); toastT = 2.2; };
  let paused = true;
  const menu = buildMenu({
    get settings() { return settings; },
    sky, detected,
    apply(next, opts = {}) {
      const prev = settings;
      settings = { ...next };
      saveSettings(settings);
      const rebuild = prev.texSize !== settings.texSize || prev.traffic !== settings.traffic || prev.parked !== settings.parked ||
        prev.palms !== settings.palms || prev.trees !== settings.trees || prev.oceanSeg !== settings.oceanSeg;
      if (rebuild) { status.textContent = 'Reconstruction de la ville…'; location.reload(); return; }
      // ombres
      if (prev.shadows !== settings.shadows || prev.shadowMap !== settings.shadowMap || prev.shadowRange !== settings.shadowRange || prev.shadowSoft !== settings.shadowSoft) {
        renderer.shadowMap.enabled = settings.shadows;
        sky.settings = settings;
        sky.configureShadows(settings);
        scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
      }
      sky.settings = settings;
      sky.overlayUniforms.uClouds.value = settings.clouds ? 1 : 0;
      sky.forceEnv = true;
      player.settings = settings;
      if (prev.carReflections !== settings.carReflections || prev.cubeSize !== settings.cubeSize) player.setReflections(renderer, scene, settings);
      if (prev.msaa !== settings.msaa || prev.bloom !== settings.bloom || prev.ao !== settings.ao || prev.smaa !== settings.smaa) {
        pixelRatio = computePR();
        post.build(settings, innerWidth, innerHeight, pixelRatio);
      }
      if (prev.resolution !== settings.resolution || prev.maxPixelRatio !== settings.maxPixelRatio) { dyn.pr = null; resize(); }
      fpsEl.classList.toggle('hidden', !settings.showFps);
    },
    resume() { setPaused(false); },
  });
  const setPaused = (p) => {
    paused = p;
    $('menu').classList.toggle('hidden', !p);
    if (p) menu.refresh();
  };

  const boot = $('boot');
  $('startBtn').classList.remove('hidden');
  $('status').textContent = `Ville générée · ${renderer.info.render.triangles ? '' : ''}${PRESETS[settings.preset].label} · ${blocks.length} îlots`;
  const start = () => {
    audio.start();
    audio.engineStart();
    input.lockEnabled = true;
    ui.character(ctl.activeChar.def);
    setTimeout(() => story.start(), 1500);
    boot.classList.add('fade');
    setTimeout(() => boot.classList.add('hidden'), 900);
    hud.classList.remove('hidden');
    fpsEl.classList.toggle('hidden', !settings.showFps);
    paused = false;
    input.enableTouch();
  };
  $('startBtn').addEventListener('click', start, { once: true });
  addEventListener('keydown', (e) => { if (e.code === 'Enter' && !boot.classList.contains('fade')) start(); });

  // ---------------- Caméra
  const cam = { mode: 0, yawOff: 0, pitchOff: 0.12, dist: 7.2, lastDrag: 0, photo: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), cine: 0, cineSeed: 0 };
  cam.pos.set(player.x + 10, 3, player.z + 10);
  const modes = ['Caméra poursuite', 'Caméra capot', 'Caméra cinématique'];
  input.onKey = (code) => {
    if (code === 'KeyM' && boot.classList.contains('fade') && !paused) { minimap.toggle(); return; }
    if (code === 'Escape') { if (!boot.classList.contains('fade')) return; setPaused(!paused); return; }
    if (paused) return;
    if (code === 'KeyC') { cam.mode = (cam.mode + 1) % 3; toast(modes[cam.mode]); }
    if (code === 'KeyH') { player.headlights = !player.headlights; toast(player.headlights ? 'Phares allumés' : 'Phares éteints'); }
    if (code === 'KeyT') { sky.speed = sky.speed > 0.1 ? 1 / 60 : 0.5; toast(sky.speed > 0.1 ? 'Temps accéléré ×30' : 'Temps normal'); }
    if (code === 'KeyF') { settings.showFps = !settings.showFps; saveSettings(settings); fpsEl.classList.toggle('hidden', !settings.showFps); }
    if (code === 'KeyE') { ctl.toggleCar(); return; }
    if (code === 'Tab') { ctl.switchChar(); return; }
    if (code === 'KeyX') {
      if (ctl.driving) { toast('Descends de la voiture pour sortir l’arme'); return; }
      if (!ctl.weaponUnlocked) { toast('Pas d’arme pour le moment'); return; }
      if (weapon.toggle()) ctl.attachGun(ctl.activeChar); else { ctl.gun.removeFromParent(); ctl.gunOwner = null; }
      return;
    }
    if (code === 'KeyR' && !ctl.driving) { if (weapon.drawn) weapon.reload(); return; }
    if (code === 'KeyR') { player.vx = player.vz = 0; player.x = XS[XS.length - 1] + 1.75; player.z = 40; player.heading = Math.PI / 2; toast('Voiture replacée'); }
    if (code === 'KeyP') {
      cam.photo = !cam.photo;
      post.setPhoto(cam.photo, cam.dist);
      $('photoUi').classList.toggle('hidden', !cam.photo);
      $('hint').classList.toggle('hidden', cam.photo);
      $('speedo').classList.toggle('hidden', cam.photo);
      if (cam.photo) { cam.yawOff = 0.6; cam.pitchOff = 0.05; }
    }
    if (code === 'BracketRight' || code === 'Period') { sky.hour = (sky.hour + 1) % 24; sky.forceEnv = true; }
    if (code === 'BracketLeft' || code === 'Comma') { sky.hour = (sky.hour + 23) % 24; sky.forceEnv = true; }
  };
  input.onFire = () => { if (!paused) { const was = weapon.mag; ctl.fire(camera); if (weapon.drawn && was > 0) crowd.panic(ctl.position(), 90); } };
  input.onPadTrigger = () => { if (!ctl.driving && weapon.drawn) input.onFire(); };
  input.onPad = () => toast('Manette connectée');
  addEventListener('gamepadconnected', () => toast('Manette connectée'));
  input.onDrag = (dx, dy) => {
    if (!ctl.driving && !cam.photo) { ctl.camYaw -= dx * 0.0035; ctl.camPitch = THREE.MathUtils.clamp(ctl.camPitch + dy * 0.003, -0.6, 0.9); return; } cam.yawOff -= dx * 0.005; cam.pitchOff = THREE.MathUtils.clamp(cam.pitchOff + dy * 0.004, -0.15, 1.2); cam.lastDrag = performance.now(); };
  input.onWheel = (d) => { cam.dist = THREE.MathUtils.clamp(cam.dist * (1 + d * 0.001), 3.5, 30); if (cam.photo) post.setPhoto(true, cam.dist); };

  const tmpV = new THREE.Vector3(), look = new THREE.Vector3();
  function updateCamera(dt) {
    const p = player;
    const fwd = tmpV.set(Math.cos(p.heading), 0, -Math.sin(p.heading));
    const speed = Math.abs(p.speed);
    if (cam.mode === 1 && !cam.photo) {
      // capot
      const h = new THREE.Vector3(0.1, 1.12, 0).applyEuler(new THREE.Euler(p.roll, p.heading, p.pitch, 'YXZ')).add(p.root.position);
      camera.position.copy(h);
      look.copy(h).addScaledVector(fwd, 20); look.y -= 0.6;
      camera.lookAt(look);
      camera.fov = 66 + speed * 0.12;
    } else if (cam.mode === 2 && !cam.photo) {
      cam.cine += dt;
      if (cam.cine > 7) { cam.cine = 0; cam.cineSeed++; }
      const a = cam.cineSeed * 2.1 + cam.cine * 0.12;
      const rad = 7 + (cam.cineSeed % 3) * 3;
      const hgt = [0.5, 1.4, 4.5][cam.cineSeed % 3];
      camera.position.set(p.x + Math.cos(a) * rad, p.y + hgt, p.z + Math.sin(a) * rad);
      look.set(p.x, p.y + 0.8, p.z);
      camera.lookAt(look);
      camera.fov = 38;
    } else {
      // poursuite : ressort amorti + recentrage automatique derrière la voiture
      if (!cam.photo && performance.now() - cam.lastDrag > 1800) {
        cam.yawOff *= Math.exp(-dt * 2.2);
        cam.pitchOff += (0.12 - cam.pitchOff) * (1 - Math.exp(-dt * 2));
      }
      const yaw = p.heading + Math.PI + cam.yawOff + (cam.photo ? 0 : -p.yaw * 0.12);
      const dist = cam.dist + (cam.photo ? 0 : speed * 0.035);
      const desired = new THREE.Vector3(
        p.x + Math.cos(yaw) * Math.cos(cam.pitchOff) * dist,
        p.y + 1.25 + Math.sin(cam.pitchOff) * dist + 0.6,
        p.z - Math.sin(yaw) * Math.cos(cam.pitchOff) * dist,
      );
      // évite que la caméra entre dans un bâtiment
      for (let k = 0; k < 6; k++) {
        if (!world.collide(desired.x, desired.z, 0, { W: 0.6, L: 0.6 }, null, true)) break;
        desired.lerp(new THREE.Vector3(p.x, desired.y, p.z), 0.25);
      }
      const k = cam.photo ? 1 : 1 - Math.exp(-dt * 7);
      cam.pos.lerp(desired, k);
      camera.position.copy(cam.pos);
      look.set(p.x, p.y + 1.0, p.z).addScaledVector(fwd, cam.photo ? 0 : 2.5);
      camera.lookAt(look);
      camera.fov = cam.photo ? 40 : 58 + Math.min(16, speed * 0.22);
    }
    // vibrations lors d'un choc
    if (p.shake > 0.01) {
      camera.position.x += (Math.random() - 0.5) * p.shake * 0.3;
      camera.position.y += (Math.random() - 0.5) * p.shake * 0.3;
      p.shake *= Math.exp(-dt * 6);
    }
    camera.updateProjectionMatrix();
  }

  // ---------------- Boucle
  const clockT = new THREE.Clock();
  let time = 0, fpsAcc = 0, fpsN = 0, fpsShow = 0, fpsT = 0, worst = 0;
  const frameTimes = [];
  function frame() {
    requestAnimationFrame(frame);
    let dt = clockT.getDelta();
    const rawDt = dt;
    dt = Math.min(dt, 1 / 20);
    if (!paused && !cam.photo) {
      time += dt;
      const inp = input.read(dt);
      ctl.aiming = !ctl.driving && weapon.drawn && inp.aim;
      const idle = { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false };
      player.update(dt, ctl.driving ? inp : idle, world);
      ctl.update(dt, inp, camera);
      const peds = Object.values(ctl.chars).filter((c) => !c.inCar);
      traffic.update(dt, time, [player, ...peds], ctl.position());
      story.update(dt, { position: () => ctl.position(), inCar: () => ctl.driving, onStep: (action) => {
        if (action === 'pickup') ctl.pickup();
        if (action === 'weapon') { ctl.weaponUnlocked = true; setTimeout(() => toast('Pistolet récupéré : X pour le sortir'), 4000); }
      } });
      audio.horn(ctl.driving && (input.keys.has('KeyG') || input.padHorn));
      crowd.update(dt, ctl.position(), [player, ...traffic.cars]);
      audio.update(dt, { inCar: ctl.driving, engineOn: ctl.engineOn, speed: player.speed, throttle: ctl.driving ? inp.throttle : 0, handbrake: inp.handbrake, slip: player.slip || 0,
        shoreDist: ctl.shoreDist(), night: sky.night });
      sky.update(dt, ctl.position(), camera);
    } else {
      sky.update(0, player.root.position, camera);
    }
    G.uTime.value = time;
    const cdt = rawDt > 0.2 ? 0.016 : Math.min(rawDt, 0.05);
    if (!ctl.driving && !cam.photo) ctl.camera(camera, cdt); else updateCamera(cdt);
    $('cross').classList.toggle('hidden', !(weapon.drawn && !ctl.driving));
    $('ammo').classList.toggle('hidden', !(weapon.drawn && !ctl.driving));
    if (weapon.drawn) $('ammo').innerHTML = weapon.reloading > 0 ? 'RECHARGEMENT…' : `${weapon.mag}<small> / ${weapon.reserve}</small>`;
    $('speedo').classList.toggle('hidden', !ctl.driving || cam.photo);
    if (!paused) {
      const cd = new THREE.Vector3(); camera.getWorldDirection(cd);
      const psi = Math.atan2(-cd.z, cd.x);
      const st = story.current;
      const blips = [];
      const hn = ctl.chars.hanady, mo = ctl.chars.mounir;
      const other = ctl.active === 'mounir' ? hn : mo;
      if (!other.inCar) blips.push({ x: other.x, z: other.z, color: other.def.color, label: other.def.name });
      if (!ctl.driving) blips.push({ x: player.x, z: player.z, color: '#5fd3ff', r: 5, label: 'Voiture' });
      if (st && story.marker.visible) blips.push({ x: st.target.x, z: st.target.z, color: '#ffd23f', shape: 'star', label: 'Objectif' });
      minimap.draw({ pos: ctl.position(), angle: psi - Math.PI / 2, target: st && story.marker.visible ? st.target : null, blips, speed: Math.abs(player.speed) });
    }
    ocean.update(camera);
    const night = sky.night;
    city.update(night, time);
    props.update(time, night, G.uLampI.value);
    avMat.color.setRGB(1, 0.08, 0.05).multiplyScalar(Math.sin(time * 3.1) > 0.55 ? 3 + night * 9 : 0.15);
    renderer.toneMappingExposure = sky.exposure;
    if (settings.carReflections) player.updateReflections(renderer, scene);
    post.setSun(sky.sunDir, camera, sky.key.color);
    renderer.info.reset();
    post.render(rawDt, night);

    // compteur FPS + statistiques
    fpsAcc += rawDt; fpsN++; worst = Math.max(worst, rawDt);
    if (fpsAcc > 0.5) {
      const fps = fpsN / fpsAcc;
      fpsShow = fps;
      if (settings.showFps) {
        const w = Math.round(innerWidth * pixelRatio), h = Math.round(innerHeight * pixelRatio);
        const info = renderer.info.render;
        fpsEl.innerHTML = `<b style="color:${fps >= 55 ? 'var(--ok)' : fps >= 30 ? '#ffd36b' : '#ff6b6b'}">${fps.toFixed(0)}</b> FPS · ${(1000 * fpsAcc / fpsN).toFixed(1)} ms
          <div class="row"><span>Pire image</span><span>${(worst * 1000).toFixed(1)} ms</span></div>
          <div class="row"><span>Résolution</span><span>${w}×${h}</span></div>
          <div class="row"><span>Échelle</span><span>${(pixelRatio * 100).toFixed(0)} %${settings.resolution === 'auto' ? ' auto' : ''}</span></div>
          <div class="row"><span>Préréglage</span><span>${PRESETS[settings.preset]?.label || 'PERSO'}</span></div>
          <div class="row"><span>Draw calls</span><span>${info.calls}</span></div>
          <div class="row"><span>Triangles</span><span>${(info.triangles / 1e6).toFixed(2)} M</span></div>`;
      }
      fpsAcc = 0; fpsN = 0; worst = 0;
    }
    // résolution dynamique : vise 60 i/s, de 50 % à la densité native
    if (settings.resolution === 'auto' && !paused) {
      dyn.acc += rawDt; dyn.n++; dyn.cool -= rawDt;
      if (dyn.acc > 1.2 && dyn.cool <= 0) {
        const avg = dyn.acc / dyn.n;
        const maxPR = Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio);
        const cur = dyn.pr ?? maxPR;
        let next = cur;
        if (avg > 1 / 52) next = Math.max(0.5, cur * 0.88);
        else if (avg < 1 / 59 && cur < maxPR) next = Math.min(maxPR, cur * 1.08);
        if (Math.abs(next - cur) > 0.01) { dyn.pr = next; resize(); dyn.cool = 2; }
        dyn.acc = 0; dyn.n = 0;
      }
    }
    // HUD
    if (!paused) {
      const kmh = Math.abs(player.speed) * 3.6;
      spd.textContent = kmh.toFixed(0);
      gear.textContent = player.speed < -0.5 ? 'R' : kmh < 1 ? 'N' : String(Math.min(6, 1 + Math.floor(kmh / 38)));
      const hh = Math.floor(sky.hour), mm = Math.floor((sky.hour - hh) * 60);
      clock.innerHTML = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}<small>${sky.night > 0.5 ? 'NUIT' : sky.sunDir.y < 0.3 ? 'CRÉPUSCULE' : 'JOUR'}</small>`;
    }
    if (toastT > 0) { toastT -= rawDt; if (toastT <= 0) toastEl.classList.remove('on'); }
  }
  frame();
  window.__solana = { ctl, renderer, scene, camera, sky, player, traffic, settings: () => settings, post };
}

main().catch((e) => {
  console.error(e);
  status.textContent = 'Erreur : ' + (e && e.message ? e.message : e);
});

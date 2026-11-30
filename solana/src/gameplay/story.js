// Mode histoire — Chapitre 1 : « Soleil couchant ». Histoire originale de Mounir et Hanady.
import * as THREE from 'three';
import { shoreX, beachHeight, BEACH_X0, LAND, CURB_H } from '../world/layout.js';

const SPEAKER = { M: ['Mounir', '#3fe0ff'], H: ['Hanady', '#ff4f8b'] };

export function chapterOne() {
  const towerZ = LAND.minZ + 110 + 3 * 210;
  return [
    {
      title: 'Le rendez-vous',
      intro: [['M', 'Hanady m’attend sur la promenade, devant l’hôtel. Ce soir, tout change.']],
      objective: 'Va chercher Hanady sur la promenade du front de mer',
      target: { x: 421, z: -170 }, radius: 9, need: 'car',
      done: [
        ['H', 'T’es en retard, Mounir.'],
        ['M', 'Le boulevard, à cette heure-ci… Tu sais comment c’est.'],
        ['H', 'Le type de la marina veut nous voir avant la nuit. Il a du travail pour nous.'],
      ],
      action: 'pickup',
    },
    {
      title: 'Ciel de feu',
      objective: 'Conduis jusqu’à la marina, sur le quai ouest',
      target: { x: -628, z: 150 }, radius: 14, need: 'car',
      done: [
        ['H', 'Regarde ce ciel… On dirait que la ville brûle.'],
        ['M', 'Personne. Il nous a posé un lapin ?'],
        ['H', 'Ou il nous observe. Descends, on va voir à pied.'],
      ],
    },
    {
      title: 'Le quai',
      objective: 'Sors de la voiture [E] et inspecte le bout du quai',
      target: { x: -650, z: 205 }, radius: 3.5, need: 'foot',
      done: [
        ['M', 'Une enveloppe… et une clé de casier.'],
        ['H', 'Casier 24, sur la plage. Il veut qu’on fasse le sale boulot à sa place.'],
        ['M', 'Prends le pistolet dans la boîte à gants. On ne sait jamais.'],
      ],
      action: 'weapon',
    },
    {
      title: 'Casier 24',
      objective: 'Rejoins le poste de secours sur la plage (en voiture ou à pied)',
      target: { x: shoreX(towerZ) - 28, z: towerZ + 4 }, radius: 7, need: 'any',
      done: [
        ['H', 'C’est vide. Quelqu’un est passé avant nous.'],
        ['M', 'Alors on a un problème… et peut-être une chance.'],
        ['H', 'Allez, on rentre. Demain, on retrouve ce type.'],
      ],
      action: 'end',
    },
  ];
}

export class Story {
  constructor(scene, ui, audio) {
    this.scene = scene; this.ui = ui; this.audio = audio;
    this.steps = chapterOne();
    this.i = -1; this.queue = []; this.subT = 0; this.waiting = false;
    // balise de mission : colonne lumineuse + anneau au sol
    const g = new THREE.Group();
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 60, 32, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uT; varying vec2 vUv; void main(){ float a = pow(1.0 - vUv.y, 2.5) * (0.55 + 0.25 * sin(uT * 3.0 - vUv.y * 20.0)); gl_FragColor = vec4(vec3(1.0, 0.75, 0.25) * a * 1.4, a); }',
    }));
    col.position.y = 30;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.35, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 0.6), transparent: true, opacity: 0.9, depthWrite: false }));
    ring.position.y = 0.06;
    g.add(col, ring);
    g.visible = false;
    scene.add(g);
    this.marker = g; this.colMat = col.material; this.ring = ring;
  }

  start() { this.next(); }

  say(lines) { for (const l of lines) this.queue.push(l); }

  next() {
    this.i++;
    const s = this.steps[this.i];
    if (!s) { this.marker.visible = false; this.ui.objective(null); return; }
    if (s.intro) this.say(s.intro);
    this.ui.banner(`MISSION ${this.i + 1}`, s.title);
    this.ui.objective(s.objective);
    const y = s.target.x > BEACH_X0 ? beachHeight(s.target.x, s.target.z) : CURB_H;
    this.marker.position.set(s.target.x, y, s.target.z);
    this.marker.scale.setScalar(s.radius / 3);
    this.marker.visible = true;
    this.waiting = false;
  }

  get current() { return this.steps[this.i]; }

  update(dt, ctx) {
    this.colMat.uniforms.uT.value += dt;
    this.ring.rotation.y += dt;
    // sous-titres
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) this.ui.subtitle(null); }
    if (this.subT <= 0 && this.queue.length) {
      const [who, text] = this.queue.shift();
      const [name, color] = SPEAKER[who];
      this.ui.subtitle(name, color, text);
      this.subT = 2.2 + text.length * 0.045;
    }
    const s = this.current;
    if (!s || this.waiting) return;
    const p = ctx.position();
    const d = Math.hypot(p.x - s.target.x, p.z - s.target.z);
    // la colonne lumineuse s'efface quand on est tout près (ne masque plus les personnages)
    this.marker.children[0].visible = d > 14;
    const okMode = s.need === 'any' || (s.need === 'car' ? ctx.inCar() : !ctx.inCar());
    if (d < s.radius && okMode) {
      this.waiting = true;
      this.marker.visible = false;
      this.audio.mission();
      this.say(s.done);
      ctx.onStep(s.action, this.i);
      const wait = s.done.reduce((a, [, t]) => a + 2.2 + t.length * 0.045, 0);
      setTimeout(() => {
        if (s.action === 'end') { this.ui.banner('FIN DU CHAPITRE 1', 'Soleil couchant — à suivre'); this.ui.objective('Balade libre : explore Solana Bay'); this.i++; return; }
        this.next();
      }, Math.min(wait * 1000, 9000));
    }
  }
}

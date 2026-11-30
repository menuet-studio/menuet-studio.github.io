// Moteur audio entièrement synthétisé (Web Audio) : aucun fichier, tout est généré en temps réel.
// Pas selon la surface, moteur, pneus, portières, klaxon, chocs, pistolet (tir, écho urbain, douilles,
// rechargement), impacts, ambiances (vagues, vent, ville, mouettes, grillons).

export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.8;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    // réverbération (réponse impulsionnelle générée) + écho urbain
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.4, 2.6);
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.5;
    this.reverb.connect(this.revGain).connect(this.master);
    this.echo = ctx.createDelay(1.0); this.echo.delayTime.value = 0.23;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 1800;
    this.echo.connect(elp).connect(fb).connect(this.echo);
    this.echoOut = ctx.createGain(); this.echoOut.gain.value = 0.5;
    elp.connect(this.echoOut).connect(this.master);
    this.noise = this.noiseBuffer(2);
    this.brown = this.noiseBuffer(4, true);
    this.enabled = true;
    this.buildLoops();
  }

  impulse(seconds, decay) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return b;
  }

  noiseBuffer(seconds, brown = false) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }

  // ---------- primitives
  burst({ type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.002, decay = 0.1, delay = 0, rev = 0, echo = 0, sweep = 0, buffer = null }) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buffer || this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + attack + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(this.master);
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s).connect(this.reverb); }
    if (echo) { const s = ctx.createGain(); s.gain.value = echo; g.connect(s).connect(this.echo); }
    src.start(t, Math.random() * 1.5);
    src.stop(t + attack + decay + 0.05);
  }

  tone({ freq = 440, to = null, type = 'sine', gain = 0.3, attack = 0.005, decay = 0.2, delay = 0, rev = 0 }) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(this.master);
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s).connect(this.reverb); }
    o.start(t); o.stop(t + attack + decay + 0.05);
  }

  click(delay = 0, freq = 4200, gain = 0.35) { this.burst({ freq, q: 6, gain, decay: 0.018, delay }); this.tone({ freq: freq * 0.6, gain: gain * 0.3, decay: 0.02, delay, type: 'square' }); }

  // ---------- personnage
  step(surface = 'concrete', run = 0, vol = 1) {
    const v = (0.22 + run * 0.18) * vol;
    if (surface === 'sand') {
      this.burst({ type: 'lowpass', freq: 700 + Math.random() * 300, gain: v * 0.9, attack: 0.01, decay: 0.16 });
      this.burst({ type: 'bandpass', freq: 3000, q: 0.8, gain: v * 0.12, attack: 0.01, decay: 0.1, delay: 0.02 });
    } else if (surface === 'grass') {
      this.burst({ type: 'bandpass', freq: 1400 + Math.random() * 500, q: 0.7, gain: v * 0.6, attack: 0.008, decay: 0.12 });
    } else if (surface === 'wood') {
      this.tone({ freq: 160 + Math.random() * 30, gain: v * 0.8, decay: 0.08 });
      this.burst({ freq: 900, q: 2, gain: v * 0.4, decay: 0.05 });
    } else {
      // talon puis semelle sur béton
      this.tone({ freq: 95 + Math.random() * 25, gain: v * 0.9, decay: 0.05 });
      this.burst({ type: 'bandpass', freq: 2200 + Math.random() * 900, q: 1.4, gain: v * 0.75, decay: 0.045, rev: 0.12 });
      this.burst({ type: 'highpass', freq: 3500, gain: v * 0.2, decay: 0.06, delay: 0.035 });
    }
  }
  jump() { this.burst({ type: 'bandpass', freq: 700, q: 0.6, gain: 0.12, attack: 0.03, decay: 0.15 }); }
  land(surface) { this.tone({ freq: 70, gain: 0.5, decay: 0.12 }); this.step(surface, 1, 1.4); }
  cloth() { this.burst({ type: 'bandpass', freq: 900, q: 0.5, gain: 0.12, attack: 0.04, decay: 0.18, sweep: 2 }); }

  // ---------- voiture
  doorOpen() { this.click(0, 2600, 0.4); this.burst({ type: 'bandpass', freq: 600, q: 1, gain: 0.15, attack: 0.05, decay: 0.25, delay: 0.04 }); }
  doorClose() {
    this.tone({ freq: 62, gain: 0.8, decay: 0.22 });
    this.burst({ type: 'lowpass', freq: 700, gain: 0.6, decay: 0.2, rev: 0.25 });
    this.click(0.02, 3200, 0.25);
  }
  engineStart() {
    // démarreur puis allumage
    for (let i = 0; i < 6; i++) this.tone({ freq: 38 + i * 3, type: 'sawtooth', gain: 0.12, decay: 0.07, delay: i * 0.08 });
    this.burst({ type: 'lowpass', freq: 300, gain: 0.5, decay: 0.4, delay: 0.5 });
    this.engineKick = 0.55;
  }
  horn(on) {
    if (!this.enabled) return;
    this.hornG.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.01);
  }
  crash(force) {
    const g = Math.min(1, force);
    this.burst({ type: 'lowpass', freq: 1400, gain: 0.9 * g, decay: 0.45, rev: 0.4 });
    this.tone({ freq: 55, gain: 0.9 * g, decay: 0.3 });
    for (const f of [430, 755, 1190, 1630]) this.tone({ freq: f * (0.9 + Math.random() * 0.2), gain: 0.06 * g, decay: 0.5 + Math.random() * 0.4, rev: 0.3 });
    if (g > 0.5) for (let i = 0; i < 7; i++) this.burst({ type: 'highpass', freq: 5000 + Math.random() * 3000, gain: 0.12, decay: 0.05, delay: 0.05 + Math.random() * 0.35 });
  }
  alarm(dist = 10) {
    const v = Math.max(0.02, 0.35 / (1 + dist / 15));
    for (let i = 0; i < 12; i++) this.tone({ freq: i % 2 ? 950 : 720, type: 'square', gain: v, decay: 0.24, delay: i * 0.27, rev: 0.3 });
  }

  // ---------- pistolet
  gunDraw() { this.cloth(); this.click(0.18, 3800, 0.4); this.click(0.27, 2500, 0.35); }
  gunHolster() { this.click(0, 2400, 0.3); this.cloth(); }
  gunShot(dist = 0) {
    const v = 1 / (1 + dist / 25);
    // claquement supersonique + souffle + basse + écho entre les immeubles
    this.burst({ type: 'highpass', freq: 1200, gain: 1.0 * v, attack: 0.001, decay: 0.07, echo: 0.6, rev: 0.7 });
    this.burst({ type: 'lowpass', freq: 2500, gain: 0.9 * v, attack: 0.001, decay: 0.22, sweep: 0.2, echo: 0.5, rev: 0.6 });
    this.tone({ freq: 160, to: 38, gain: 0.95 * v, attack: 0.001, decay: 0.2 });
    // douille qui tinte au sol
    if (dist < 2) for (let i = 0; i < 3; i++) this.tone({ freq: 5200 + Math.random() * 1800, gain: 0.05 / (i + 1), decay: 0.06, delay: 0.42 + i * 0.09 + Math.random() * 0.03 });
  }
  dryFire() { this.click(0, 3000, 0.45); }
  reload() {
    this.click(0, 2000, 0.4);                         // éjection du chargeur
    this.burst({ freq: 1200, q: 2, gain: 0.15, decay: 0.12, delay: 0.08, sweep: 0.6 });
    this.tone({ freq: 3000, gain: 0.04, decay: 0.05, delay: 0.55 });
    this.click(0.75, 1700, 0.55);                     // nouveau chargeur
    this.click(1.05, 3600, 0.4); this.click(1.15, 2600, 0.5); // culasse
  }
  impact(kind = 'concrete', dist = 10) {
    const v = 0.6 / (1 + dist / 20);
    if (kind === 'metal') {
      for (const f of [900, 1430, 2210]) this.tone({ freq: f * (0.9 + Math.random() * 0.2), gain: v * 0.25, decay: 0.25, rev: 0.2 });
      this.burst({ freq: 3000, q: 3, gain: v * 0.4, decay: 0.05 });
    } else if (kind === 'glass') {
      for (let i = 0; i < 8; i++) this.burst({ type: 'highpass', freq: 4000 + Math.random() * 4000, gain: v * 0.4, decay: 0.05, delay: Math.random() * 0.3 });
    } else if (kind === 'water') {
      this.burst({ type: 'lowpass', freq: 900, gain: v, decay: 0.2, sweep: 0.4 });
    } else {
      this.burst({ type: 'bandpass', freq: 1500, q: 1, gain: v, decay: 0.06 });
      this.burst({ type: 'lowpass', freq: 900, gain: v * 0.4, decay: 0.18, delay: 0.03 });
      if (Math.random() < 0.35) this.tone({ freq: 2600, to: 1100, gain: v * 0.25, decay: 0.3, delay: 0.02 }); // ricochet
    }
  }
  ui() { this.tone({ freq: 880, gain: 0.08, decay: 0.06 }); }
  mission() { [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, type: 'triangle', gain: 0.12, decay: 0.35, delay: i * 0.11, rev: 0.4 })); }

  // ---------- boucles continues
  loopNoise(buffer, type, freq, q = 1) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(f).connect(g).connect(this.master);
    s.start();
    return { f, g };
  }

  buildLoops() {
    const ctx = this.ctx;
    // moteur : deux oscillateurs + distorsion + filtre
    this.eng = {};
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const o3 = ctx.createOscillator(); o3.type = 'sine';
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(512); for (let i = 0; i < 512; i++) { const x = i / 256 - 1; curve[i] = Math.tanh(x * 3); }
    ws.curve = curve;
    const mix = ctx.createGain(); mix.gain.value = 0.25;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 3;
    const g = ctx.createGain(); g.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    o1.connect(mix); o2.connect(g2).connect(mix); o3.connect(mix);
    mix.connect(ws).connect(lp).connect(g).connect(this.master);
    o1.start(); o2.start(); o3.start();
    Object.assign(this.eng, { o1, o2, o3, lp, g });
    this.intake = this.loopNoise(this.noise, 'bandpass', 500, 1.5);
    this.screech = this.loopNoise(this.noise, 'bandpass', 2900, 9);
    this.wind = this.loopNoise(this.noise, 'bandpass', 500, 0.4);
    this.waves = this.loopNoise(this.brown, 'lowpass', 700, 0.3);
    this.city = this.loopNoise(this.brown, 'lowpass', 220, 0.5);
    this.rolling = this.loopNoise(this.brown, 'lowpass', 160, 0.7);
    // klaxon (deux notes)
    this.hornG = ctx.createGain(); this.hornG.gain.value = 0;
    const hl = ctx.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 2200;
    for (const f of [415, 523]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(hl); o.start(); }
    hl.connect(this.hornG).connect(this.master);
    this.engineKick = 0;
    this.nextBird = 2; this.nextCricket = 1;
  }

  update(dt, s) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const ramp = (param, v, tc = 0.05) => param.setTargetAtTime(v, t, tc);
    // moteur : régime simulé à partir de la vitesse et du rapport
    const inCar = s.inCar && s.engineOn;
    const kmh = Math.abs(s.speed) * 3.6;
    const gear = Math.min(6, 1 + Math.floor(kmh / 38));
    const inGear = (kmh - (gear - 1) * 38) / 38;
    let rpm = inCar ? 850 + inGear * 4200 + s.throttle * 900 + (gear === 1 ? kmh * 30 : 0) : 0;
    if (s.handbrake && s.throttle > 0) rpm = 5500;
    this.engineKick = Math.max(0, this.engineKick - dt);
    rpm += this.engineKick * 3000;
    const f = rpm / 60 * 2; // 4 cylindres : 2 explosions par tour
    if (inCar) {
      ramp(this.eng.o1.frequency, f, 0.04); ramp(this.eng.o2.frequency, f * 0.5, 0.04); ramp(this.eng.o3.frequency, f * 0.25, 0.04);
      ramp(this.eng.lp.frequency, 300 + rpm * 0.35 + s.throttle * 900, 0.05);
      ramp(this.eng.g.gain, 0.1 + s.throttle * 0.16 + rpm / 60000, 0.06);
      ramp(this.intake.g.gain, 0.03 + s.throttle * 0.07, 0.05); ramp(this.intake.f.frequency, 300 + rpm * 0.25, 0.05);
      ramp(this.rolling.g.gain, Math.min(0.35, kmh / 250), 0.1);
    } else {
      ramp(this.eng.g.gain, 0, 0.15); ramp(this.intake.g.gain, 0, 0.15); ramp(this.rolling.g.gain, 0, 0.2);
    }
    ramp(this.screech.g.gain, inCar ? Math.min(0.3, Math.max(0, s.slip - 2.5) * 0.04) : 0, 0.04);
    ramp(this.screech.f.frequency, 2500 + Math.random() * 600, 0.02);
    ramp(this.wind.g.gain, Math.min(0.3, 0.015 + kmh / 500), 0.2);
    ramp(this.wind.f.frequency, 300 + kmh * 6, 0.2);
    // vagues : houle lente, volume selon la distance au rivage
    const wv = Math.max(0, 1 - s.shoreDist / 260);
    const swell = 0.55 + 0.45 * Math.sin(t * 0.55) * Math.sin(t * 0.21 + 1);
    ramp(this.waves.g.gain, 0.02 + wv * 0.45 * swell, 0.3);
    ramp(this.waves.f.frequency, 400 + swell * 900, 0.3);
    ramp(this.city.g.gain, 0.08 + (1 - wv) * 0.12, 0.5);
    // mouettes le jour, grillons la nuit
    this.nextBird -= dt; this.nextCricket -= dt;
    if (this.nextBird < 0) {
      this.nextBird = 4 + Math.random() * 9;
      if (s.night < 0.4 && wv > 0.2) {
        const base = 1400 + Math.random() * 600;
        for (let i = 0; i < 2 + Math.random() * 3; i++) this.tone({ freq: base, to: base * 0.62, type: 'triangle', gain: 0.035 * wv, attack: 0.02, decay: 0.22, delay: i * 0.3, rev: 0.5 });
      }
    }
    if (this.nextCricket < 0) {
      this.nextCricket = 0.4 + Math.random() * 0.8;
      if (s.night > 0.5) for (let i = 0; i < 3; i++) this.tone({ freq: 4400 + Math.random() * 300, gain: 0.012, decay: 0.03, delay: i * 0.06 });
    }
  }
}

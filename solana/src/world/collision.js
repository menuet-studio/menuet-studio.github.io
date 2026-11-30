// Collisions simples : grille spatiale de boîtes (bâtiments) et de cercles (poteaux, arbres, voitures).
const CELL = 24;

export class CollisionWorld {
  constructor() { this.grid = new Map(); this.dynamic = []; }
  key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  add(c) {
    const box = c.r === undefined;
    const x0 = box ? c.x0 : c.x - c.r, x1 = box ? c.x1 : c.x + c.r, z0 = box ? c.z0 : c.z - c.r, z1 = box ? c.z1 : c.z + c.r;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = this.key(i, j);
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(c);
      }
    }
  }
  addAll(list) { for (const c of list) this.add(c); }

  // résout la position de la voiture (2 cercles) ; renvoie la correction et la normale
  collide(x, z, heading, spec, self, staticOnly = false) {
    const fx = Math.cos(heading), fz = -Math.sin(heading);
    const r = spec.W / 2;
    const off = spec.L / 2 - r;
    let px = 0, pz = 0, hit = false;
    const seen = new Set();
    for (const s of [-off, 0, off]) {
      const cx = x + fx * s + px, cz = z + fz * s + pz;
      const i0 = Math.floor((cx - r) / CELL), i1 = Math.floor((cx + r) / CELL), j0 = Math.floor((cz - r) / CELL), j1 = Math.floor((cz + r) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const l = this.grid.get(this.key(i, j));
        if (!l) continue;
        for (const c of l) {
          if (seen.has(c)) continue;
          let dx, dz, d, rr;
          if (c.r === undefined) {
            const qx = Math.max(c.x0, Math.min(cx, c.x1)), qz = Math.max(c.z0, Math.min(cz, c.z1));
            dx = cx - qx; dz = cz - qz; d = Math.hypot(dx, dz); rr = r;
            if (d === 0) { // centre à l'intérieur : sortie par le côté le plus proche
              const m = [cx - c.x0, c.x1 - cx, cz - c.z0, c.z1 - cz];
              const k = m.indexOf(Math.min(...m));
              dx = [-1, 1, 0, 0][k]; dz = [0, 0, -1, 1][k]; d = 1e-3; rr = r + m[k];
            }
          } else { dx = cx - c.x; dz = cz - c.z; d = Math.hypot(dx, dz); rr = r + c.r; }
          if (d < rr) {
            const push = rr - d;
            const nx = dx / (d || 1), nz = dz / (d || 1);
            px += nx * push; pz += nz * push; hit = true;
            seen.add(c);
          }
        }
      }
      // voitures
      if (!staticOnly) for (const list of this.dynamic) for (const o of list) {
        if (o === self) continue;
        const ofx = Math.cos(o.heading), ofz = -Math.sin(o.heading);
        const or = o.spec.W / 2, oo = o.spec.L / 2 - or;
        for (const t of [-oo, 0, oo]) {
          const ox = o.x + ofx * t, oz = o.z + ofz * t;
          const dx = cx - ox, dz = cz - oz, d = Math.hypot(dx, dz);
          if (d < r + or && d > 1e-4) {
            const push = r + or - d;
            px += (dx / d) * push; pz += (dz / d) * push; hit = true;
          }
        }
      }
    }
    if (!hit) return null;
    const l = Math.hypot(px, pz) || 1;
    return { x: x + px, z: z + pz, nx: px / l, nz: pz / l };
  }

  // point dans un obstacle statique (pour les tirs)
  staticAt(p) {
    const l = this.grid.get(this.key(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    if (!l) return null;
    for (const c of l) {
      if (c.r === undefined) {
        if (p.x > c.x0 && p.x < c.x1 && p.z > c.z0 && p.z < c.z1 && p.y < (c.h ?? 300)) return c;
      } else if (p.y < (c.h ?? 7.5) && (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r) return c;
    }
    return null;
  }
  // point dans une voiture (boîte orientée)
  carAt(p, extra = []) {
    for (const list of [...this.dynamic, extra]) for (const o of list) {
      const dx = p.x - o.x, dz = p.z - o.z;
      if (dx * dx + dz * dz > 9) continue;
      const fx = Math.cos(o.heading), fz = -Math.sin(o.heading);
      const lx = dx * fx + dz * fz, lz = -dx * fz + dz * fx;
      const y = p.y - (o.y || 0);
      if (Math.abs(lx) < o.spec.L / 2 && Math.abs(lz) < o.spec.W / 2 && y > 0.15 && y < (o.spec.roof || 1.4)) return o;
    }
    return null;
  }
}

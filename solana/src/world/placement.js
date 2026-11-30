// Emplacements de la végétation : alignements de palmiers, arbres d'alignement, parcs.
import { XS, ZS, LAND, BEACH_X0, CURB_H, LAMP_STEP, beachHeight, shoreX, DOWNTOWN } from './layout.js';
import { rng } from '../util/noise.js';

export function vegetationSpots(blocks, extraTrees, settings) {
  const r = rng(808);
  const palms = [], trees = [], bushes = [];
  const keep = (k) => r() < k;
  // promenade du front de mer : double rangée de palmiers
  for (let z = LAND.minZ + 8; z < LAND.maxZ - 8; z += 12) {
    if (keep(settings.palms)) palms.push([BEACH_X0 - 9 + (r() - 0.5), z + (r() - 0.5) * 2]);
    if (keep(settings.palms)) palms.push([BEACH_X0 - 22 + (r() - 0.5), z + 6 + (r() - 0.5) * 2]);
  }
  // sur la plage, bosquets
  for (let k = 0; k < 110; k++) {
    if (!keep(settings.palms)) continue;
    const z = LAND.minZ + 20 + r() * (LAND.maxZ - LAND.minZ - 40);
    const x = BEACH_X0 + 6 + r() * 14;
    palms.push([x, z, beachHeight(x, z)]);
  }
  // quais ouest/nord/sud
  for (let z = LAND.minZ + 10; z < LAND.maxZ - 10; z += 16) if (keep(settings.palms * 0.8)) palms.push([LAND.minX + 12, z]);
  for (let x = LAND.minX + 20; x < BEACH_X0 - 20; x += 18) {
    if (keep(settings.palms * 0.7)) palms.push([x, LAND.minZ + 12]);
    if (keep(settings.palms * 0.7)) palms.push([x, LAND.maxZ - 12]);
  }
  // arbres d'alignement et palmiers urbains, entre les lampadaires
  for (const b of blocks) {
    const nearBeach = b.type === 'beachfront';
    const isTree = b.type === 'residential' || b.type === 'midtown';
    if (b.type === 'park') {
      // parc : arbres en grappes, haies en bordure, palmiers le long des allées
      for (let k = 0; k < 42; k++) {
        if (!keep(settings.trees)) continue;
        const x = b.x0 + 9 + r() * (b.x1 - b.x0 - 18), z = b.z0 + 9 + r() * (b.z1 - b.z0 - 18);
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
        trees.push([x, z]);
      }
      for (let t = b.x0 + 8; t < b.x1 - 8; t += 3.2) { bushes.push([t, b.z0 + 6]); bushes.push([t, b.z1 - 6]); }
      for (let t = b.z0 + 8; t < b.z1 - 8; t += 3.2) { bushes.push([b.x0 + 6, t]); bushes.push([b.x1 - 6, t]); }
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      for (let t = b.z0 + 10; t < b.z1 - 10; t += 9) { palms.push([cx - 3.6, t]); palms.push([cx + 3.6, t]); }
      continue;
    }
    const lush = true;
    const off = 2.6; // depuis le bord du trottoir
    const sides = [
      (t) => [b.x0 + off, t], (t) => [b.x1 - off, t],
    ];
    for (let t = b.z0 + 12; t < b.z1 - 10; t += LAMP_STEP / 2) {
      for (const f of sides) {
        const p = f(t);
        if (nearBeach || b.type === 'downtown' || r() < 0.55) { if (keep(settings.palms)) palms.push(p); }
        else if (keep(settings.trees)) trees.push(p);
        // haies basses au pied des bâtiments
        if (keep(settings.trees * 0.7)) bushes.push([p[0] + (f === sides[0] ? 1.6 : -1.6), p[1] + 4]);
      }
    }
    for (let t = b.x0 + 12; t < b.x1 - 10; t += LAMP_STEP / 2) {
      for (const p of [[t, b.z0 + off], [t, b.z1 - off]]) {
        if (nearBeach || b.type === 'downtown' || r() < 0.55) { if (keep(settings.palms)) palms.push(p); }
        else if (keep(settings.trees)) trees.push(p);
        if (keep(settings.trees * 0.7)) bushes.push([p[0] + 4, p[1] + (p[1] < (b.z0 + b.z1) / 2 ? 1.6 : -1.6)]);
      }
    }
  }
  for (const p of extraTrees) if (keep(settings.trees)) (r() < 0.35 ? palms : trees).push(p);
  for (let k = 0; k < extraTrees.length; k++) if (keep(settings.trees * 0.6)) { const p = extraTrees[k]; bushes.push([p[0] + (r() - 0.5) * 5, p[1] + (r() - 0.5) * 5]); }
  return { palms, trees, bushes };
}

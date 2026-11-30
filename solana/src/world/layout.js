// Plan de la ville : grille de routes, îlots, plage, niveau de la mer.
import { rng } from '../util/noise.js';

export const HALF_ROAD = 7;        // demi-largeur de chaussée (2 voies par sens)
export const CURB_H = 0.16;        // hauteur de trottoir
export const SIDEWALK = 4.5;       // largeur de trottoir avant les bâtiments
export const SEA_Y = -1.35;
export const STEP = 100;
export const XS = []; for (let x = -600; x <= 400; x += STEP) XS.push(x);
export const ZS = []; for (let z = -600; z <= 600; z += STEP) ZS.push(z);
export const LAND = { minX: -660, maxX: 446, minZ: -660, maxZ: 660 };
export const BEACH_X0 = 446;
export const LAMP_OFF = 8.3;       // distance du lampadaire à l'axe de la route
export const LAMP_STEP = 25;
export const LAMP_H = 7.6;
export const DOWNTOWN = { x: -120, z: -40 };

export function shoreX(z) {
  return 532 + 13 * Math.sin(z * 0.0105) + 6 * Math.sin(z * 0.027 + 1.3);
}

// Hauteur du sable / fond marin à l'est
export function beachHeight(x, z) {
  const xs = shoreX(z);
  const x0 = BEACH_X0 + 4;
  if (x <= x0) return CURB_H - 0.02;
  if (x < xs) {
    const t = (x - x0) / (xs - x0);
    return (CURB_H - 0.02) - (CURB_H - 0.02 - SEA_Y) * Math.pow(t, 1.25) + 0.12 * Math.sin(x * 0.21 + z * 0.05) * t * (1 - t);
  }
  return Math.max(SEA_Y - 9, SEA_Y - (x - xs) * 0.05 - 0.0006 * (x - xs) * (x - xs));
}

// Les îlots (blocs entre routes)
export function blocks() {
  const list = [];
  for (let i = 0; i < XS.length - 1; i++) {
    for (let j = 0; j < ZS.length - 1; j++) {
      const x0 = XS[i] + HALF_ROAD, x1 = XS[i + 1] - HALF_ROAD;
      const z0 = ZS[j] + HALF_ROAD, z1 = ZS[j + 1] - HALF_ROAD;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const d = Math.hypot(cx - DOWNTOWN.x, (cz - DOWNTOWN.z) * 1.1);
      let type = 'residential';
      if (i === XS.length - 2) type = 'beachfront';
      else if (cx === -150 && (cz === 50 || cz === 150)) type = 'park';
      else if (cx === 250 && cz === -250) type = 'park';
      else if (d < 270) type = 'downtown';
      else if (d < 470) type = 'midtown';
      list.push({ i, j, x0, x1, z0, z1, cx, cz, d, type, seed: (i * 131 + j * 977 + 7) >>> 0 });
    }
  }
  return list;
}

// Bandes de promenade en périphérie (sans bâtiments)
export function promenades() {
  const L = LAND;
  return [
    { x0: L.minX, x1: XS[0] - HALF_ROAD, z0: L.minZ, z1: L.maxZ, side: 'w' },
    { x0: XS[XS.length - 1] + HALF_ROAD, x1: L.maxX, z0: L.minZ, z1: L.maxZ, side: 'e' },
    { x0: XS[0] - HALF_ROAD, x1: XS[XS.length - 1] + HALF_ROAD, z0: L.minZ, z1: ZS[0] - HALF_ROAD, side: 'n' },
    { x0: XS[0] - HALF_ROAD, x1: XS[XS.length - 1] + HALF_ROAD, z0: ZS[ZS.length - 1] + HALF_ROAD, z1: L.maxZ, side: 's' },
  ];
}

// Segments de route où les voitures sont garées (voie extérieure)
export function isParkingSegment(axis, a, b, fixed) {
  // axis 'x' : route horizontale (z = fixed) entre x=a et x=b ; 'z' : route verticale
  const mid = axis === 'x' ? { x: (a + b) / 2, z: fixed } : { x: fixed, z: (a + b) / 2 };
  if (axis === 'z' && fixed === XS[XS.length - 1]) return false; // boulevard
  const d = Math.hypot(mid.x - DOWNTOWN.x, mid.z - DOWNTOWN.z);
  const r = rng(Math.floor(mid.x * 7 + mid.z * 13 + 99999))();
  return d > 230 && r < 0.6;
}

// Hauteur du sol sous un point (pour la voiture)
export function groundHeight(x, z) {
  if (x > BEACH_X0) return beachHeight(x, z);
  if (x < LAND.minX || z < LAND.minZ || z > LAND.maxZ) return SEA_Y - 6;
  // sur la chaussée ?
  const rx = nearest(XS, x), rz = nearest(ZS, z);
  const onX = Math.abs(x - rx) < HALF_ROAD && z > ZS[0] - HALF_ROAD && z < ZS[ZS.length - 1] + HALF_ROAD;
  const onZ = Math.abs(z - rz) < HALF_ROAD && x > XS[0] - HALF_ROAD && x < XS[XS.length - 1] + HALF_ROAD;
  if (onX || onZ) return 0;
  return CURB_H;
}

export function nearest(arr, v) {
  let best = arr[0], bd = Infinity;
  for (const a of arr) { const d = Math.abs(a - v); if (d < bd) { bd = d; best = a; } }
  return best;
}

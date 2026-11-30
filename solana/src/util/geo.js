// Constructeur de géométrie fusionnée (prismes, quads) avec attributs personnalisés.
import * as THREE from 'three';

export class GeoBuilder {
  constructor({ color = false, seed = false } = {}) {
    this.p = []; this.n = []; this.uv = []; this.c = color ? [] : null; this.s = seed ? [] : null;
    this.col = [1, 1, 1]; this.seed = 0;
  }
  get count() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, u, v) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v);
    if (this.c) this.c.push(this.col[0], this.col[1], this.col[2]);
    if (this.s) this.s.push(this.seed);
  }
  // quad a,b,c,d (chacun [x,y,z,u,v]) avec normale n ; l'orientation est corrigée automatiquement
  quad(a, b, c, d, n) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    const tri = flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
    for (const v of tri) this.vert(v[0], v[1], v[2], n[0], n[1], n[2], v[3], v[4]);
  }
  tri(a, b, c, n) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    const t = flip ? [a, c, b] : [a, b, c];
    for (const v of t) this.vert(v[0], v[1], v[2], n[0], n[1], n[2], v[3], v[4]);
  }
  // Faces latérales d'un prisme convexe (pts en xz), UV en mètres / tuile
  prismSides(pts, y0, y1, { tileW = 1, tileH = 1, u0 = 0, v0 = 0, vBase = y0, smooth = false, inward = false } = {}) {
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[1]; }
    cx /= pts.length; cz /= pts.length;
    let per = 0;
    const N = pts.length;
    const fn = [];
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[(i + 1) % N];
      let nx = b[1] - a[1], nz = -(b[0] - a[0]);
      const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      if (nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      if (inward) { nx = -nx; nz = -nz; }
      fn.push([nx, nz]);
    }
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[(i + 1) % N];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ua = u0 + per / tileW, ub = u0 + (per + len) / tileW;
      const va = v0 + (y0 - vBase) / tileH, vb = v0 + (y1 - vBase) / tileH;
      per += len;
      const n = fn[i];
      if (!smooth) {
        this.quad([a[0], y0, a[1], ua, va], [b[0], y0, b[1], ub, va], [b[0], y1, b[1], ub, vb], [a[0], y1, a[1], ua, vb], [n[0], 0, n[1]]);
      } else {
        const pa = fn[(i - 1 + N) % N], pb = fn[(i + 1) % N];
        const na = norm2(n[0] + pa[0], n[1] + pa[1]), nb = norm2(n[0] + pb[0], n[1] + pb[1]);
        // ordre CCW depuis l'extérieur
        const verts = [[a[0], y0, a[1], ua, va, na], [b[0], y0, b[1], ub, va, nb], [b[0], y1, b[1], ub, vb, nb], [a[0], y1, a[1], ua, vb, na]];
        const v0 = verts[0], v1 = verts[1], v2 = verts[2];
        const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]], e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const flip = cr[0] * n[0] + cr[2] * n[1] < 0;
        const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const k of order) { const v = verts[k]; this.vert(v[0], v[1], v[2], v[5][0], 0, v[5][1], v[3], v[4]); }
      }
    }
    return per;
  }
  // Couvercle horizontal (polygone convexe), UV monde
  cap(pts, y, up = true, uvScale = 0.1) {
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[1]; }
    cx /= pts.length; cz /= pts.length;
    const n = [0, up ? 1 : -1, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      this.tri([cx, y, cz, cx * uvScale, cz * uvScale], [a[0], y, a[1], a[0] * uvScale, a[1] * uvScale], [b[0], y, b[1], b[0] * uvScale, b[1] * uvScale], n);
    }
  }
  // Anneau horizontal entre deux polygones de même nombre de sommets
  ring(outer, inner, y, uvScale = 0.1) {
    const n = [0, 1, 0];
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      const a = outer[i], b = outer[j], c = inner[j], d = inner[i];
      this.quad([a[0], y, a[1], a[0] * uvScale, a[1] * uvScale], [b[0], y, b[1], b[0] * uvScale, b[1] * uvScale],
        [c[0], y, c[1], c[0] * uvScale, c[1] * uvScale], [d[0], y, d[1], d[0] * uvScale, d[1] * uvScale], n);
    }
  }
  box(x0, y0, z0, x1, y1, z1, uvScale = 1) {
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    this.prismSides(pts, y0, y1, { tileW: 1 / uvScale, tileH: 1 / uvScale });
    this.cap(pts, y1, true, uvScale);
    this.cap(pts, y0, false, uvScale);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.s) g.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.s, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

function norm2(x, z) { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; }

// Polygones de base
export function rectPts(x0, z0, x1, z1) { return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; }
export function chamferPts(x0, z0, x1, z1, c) {
  return [[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]];
}
export function ellipsePts(cx, cz, rx, rz, n = 20) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]); }
  return out;
}
export function insetPts(pts, d) {
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cz += p[1]; }
  cx /= pts.length; cz /= pts.length;
  // approximation : rapprochement vers le centre (formes convexes quasi régulières)
  return pts.map(([x, z]) => {
    const dx = x - cx, dz = z - cz;
    const sx = Math.abs(dx) > 1e-6 ? Math.max(0, Math.abs(dx) - d) / Math.abs(dx) : 1;
    const sz = Math.abs(dz) > 1e-6 ? Math.max(0, Math.abs(dz) - d) / Math.abs(dz) : 1;
    return [cx + dx * sx, cz + dz * sz];
  });
}

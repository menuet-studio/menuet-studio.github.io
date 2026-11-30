// Mini-carte (radar tournant) + carte plein écran, avec itinéraire GPS le long des routes.
import { XS, ZS, LAND, BEACH_X0, HALF_ROAD, shoreX } from '../world/layout.js';

const MAP_PX = 2;          // pixels par mètre de la carte pré-rendue (÷ échelle)
const SCALE = 0.5;         // la carte de base est rendue à 0,5 px/m puis zoomée
const W0 = -900, Z0 = -900, SPAN = 1800;

export class Minimap {
  constructor(blocks) {
    this.blocks = blocks;
    this.canvas = document.getElementById('minimap');
    this.ctx = this.canvas.getContext('2d');
    this.big = document.getElementById('bigmap');
    this.bigCtx = this.big.getContext('2d');
    this.base = this.render();
    this.route = null; this.routeKey = '';
    this.open = false;
  }

  render() {
    const px = SPAN * SCALE;
    const c = document.createElement('canvas'); c.width = c.height = px;
    const g = c.getContext('2d');
    const X = (x) => (x - W0) * SCALE, Z = (z) => (z - Z0) * SCALE;
    g.fillStyle = '#1d4e68'; g.fillRect(0, 0, px, px);           // mer
    // plage
    g.fillStyle = '#c8a873';
    g.beginPath(); g.moveTo(X(BEACH_X0), Z(LAND.minZ));
    for (let z = LAND.minZ; z <= LAND.maxZ; z += 20) g.lineTo(X(shoreX(z)), Z(z));
    g.lineTo(X(BEACH_X0), Z(LAND.maxZ)); g.closePath(); g.fill();
    // terre (trottoirs/îlots)
    g.fillStyle = '#4a4f58'; g.fillRect(X(LAND.minX), Z(LAND.minZ), (BEACH_X0 - LAND.minX) * SCALE, (LAND.maxZ - LAND.minZ) * SCALE);
    for (const b of this.blocks) {
      g.fillStyle = b.type === 'park' ? '#3f7a45' : b.type === 'downtown' ? '#5d6470' : b.type === 'beachfront' ? '#6f6a73' : '#585e68';
      g.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * SCALE, (b.z1 - b.z0) * SCALE);
    }
    // routes
    g.strokeStyle = '#d9dce2'; g.lineWidth = HALF_ROAD * 2 * SCALE * 0.75; g.lineCap = 'square';
    for (const x of XS) { g.beginPath(); g.moveTo(X(x), Z(ZS[0])); g.lineTo(X(x), Z(ZS[ZS.length - 1])); g.stroke(); }
    for (const z of ZS) { g.beginPath(); g.moveTo(X(XS[0]), Z(z)); g.lineTo(X(XS[XS.length - 1]), Z(z)); g.stroke(); }
    return c;
  }

  // itinéraire : du carrefour le plus proche au carrefour le plus proche de la cible (en L par la grille)
  computeRoute(from, to) {
    const ni = (arr, v) => { let b = 0; for (let k = 1; k < arr.length; k++) if (Math.abs(arr[k] - v) < Math.abs(arr[b] - v)) b = k; return b; };
    const a = { i: ni(XS, from.x), j: ni(ZS, from.z) }, b = { i: ni(XS, to.x), j: ni(ZS, to.z) };
    const pts = [[from.x, from.z], [XS[a.i], ZS[a.j]]];
    // privilégie le boulevard/l'axe le plus long d'abord
    pts.push([XS[b.i], ZS[a.j]]);
    pts.push([XS[b.i], ZS[b.j]]);
    pts.push([to.x, to.z]);
    return pts;
  }

  toggle() { this.open = !this.open; this.big.parentElement.classList.toggle('hidden', !this.open); }

  draw(state) {
    const { pos, angle: A, target, blips } = state;
    // route
    if (target) {
      const key = `${Math.round(pos.x / 25)}_${Math.round(pos.z / 25)}_${target.x}_${target.z}`;
      if (key !== this.routeKey) { this.route = this.computeRoute(pos, target); this.routeKey = key; }
    } else this.route = null;

    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    const zoom = (state.speed > 20 ? 1.6 : 2.4) * (w / 240);
    c.save();
    c.clearRect(0, 0, w, h);
    c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#1d4e68'; c.fillRect(0, 0, w, h);
    c.translate(w / 2, h / 2 + h * 0.12);
    // le haut de la carte = direction du regard
    c.rotate(A);
    c.scale(zoom, zoom);
    c.translate(-(pos.x - W0) * SCALE, -(pos.z - Z0) * SCALE);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.base, 0, 0);
    this.drawRoute(c, 1 / zoom);
    c.restore();
    // blips (positionnés dans le repère tourné, bornés au bord)
    const toScreen = (x, z) => {
      const dx = (x - pos.x) * SCALE * zoom, dz = (z - pos.z) * SCALE * zoom;
      const a = A;
      let sx = dx * Math.cos(a) - dz * Math.sin(a), sy = dx * Math.sin(a) + dz * Math.cos(a);
      sy += h * 0.12;
      const r = Math.hypot(sx, sy), max = w / 2 - 10;
      if (r > max) { sx *= max / r; sy *= max / r; }
      return [w / 2 + sx, h / 2 + sy];
    };
    for (const b of blips) {
      const [x, y] = toScreen(b.x, b.z);
      c.fillStyle = b.color; c.strokeStyle = '#000a'; c.lineWidth = 2;
      c.beginPath();
      if (b.shape === 'star') { star(c, x, y, 7); } else c.arc(x, y, b.r || 5, 0, Math.PI * 2);
      c.fill(); c.stroke();
    }
    // joueur (flèche)
    const px = w / 2, py = h / 2 + h * 0.12;
    c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(px, py - 9); c.lineTo(px + 6.5, py + 7); c.lineTo(px, py + 3.5); c.lineTo(px - 6.5, py + 7); c.closePath(); c.fill(); c.stroke();
    // anneau + N
    c.strokeStyle = '#ffffff55'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#fff'; c.font = '700 13px "Barlow Condensed", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const ang = Math.atan2(-Math.cos(A), Math.sin(A));
    c.fillText('N', w / 2 + Math.cos(ang) * (w / 2 - 14), h / 2 + Math.sin(ang) * (h / 2 - 14));
    if (this.open) this.drawBig(state);
  }

  drawRoute(c, px) {
    if (!this.route) return;
    c.strokeStyle = '#b45cff'; c.lineWidth = 7 * px * 2.4; c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath();
    this.route.forEach(([x, z], k) => { const X = (x - W0) * SCALE, Z = (z - Z0) * SCALE; k ? c.lineTo(X, Z) : c.moveTo(X, Z); });
    c.stroke();
  }

  drawBig(state) {
    const c = this.bigCtx, s = this.big.width / this.base.width;
    c.clearRect(0, 0, this.big.width, this.big.height);
    c.save(); c.scale(s, s); c.drawImage(this.base, 0, 0); this.drawRoute(c, 1 / s * 0.4); c.restore();
    const P = (x, z) => [(x - W0) * SCALE * s, (z - Z0) * SCALE * s];
    for (const b of state.blips) { const [x, y] = P(b.x, b.z); c.fillStyle = b.color; c.beginPath(); if (b.shape === 'star') star(c, x, y, 10); else c.arc(x, y, 7, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#000'; c.stroke(); if (b.label) { c.fillStyle = '#fff'; c.font = '600 15px Barlow, sans-serif'; c.fillText(b.label, x + 11, y + 5); } }
    const [x, y] = P(state.pos.x, state.pos.z);
    c.save(); c.translate(x, y); c.rotate(-state.angle);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -12); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath(); c.fill(); c.strokeStyle = '#000'; c.stroke();
    c.restore();
  }
}

function star(c, x, y, r) {
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath();
}

export { MAP_PX };

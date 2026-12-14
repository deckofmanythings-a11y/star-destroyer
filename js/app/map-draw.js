// Drawing a battle map on a canvas: terrain, unit tokens, effects. Used by the planner's stage maps
// and by the tactical battle view (map-view.js). Top-down, no camera: the cinematic view comes later
// and will draw the same things through a camera transform.
import { deployCols } from '../data/maps.js';

export const ARM_COLOR = { infantry: '#e6ecf2', fighter: '#8fc7ff', armor: '#c9a25a', hero: '#ff3550' };
export const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const LEFT_SPACE = 1.6;      // room, in tiles, for the flagship beside a Space Battle map

// Size a canvas for a w x h map at `cell` CSS pixels a tile. -> metrics { cell, ox, oy, W, H, cw, ch }
export function fit(canvas, W, H, cell, theater) {
  const left = theater === 'space' ? Math.round(cell * LEFT_SPACE) : 0, pad = 6;
  const cw = left + W * cell + pad * 2, ch = H * cell + pad * 2, dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, cell, ox: left + pad, oy: pad, W, H, cw, ch, left };
}
// The largest tile size (CSS px) at which a W-wide map fits in `width`, between min and max. The large maps of map
// engine 9 (up to 30 x 18) pass a smaller min so the whole field fits a phone; text on tokens is dropped below 14 px.
export const cellFor = (width, W, theater, max = 84, min = 18) => Math.max(min, Math.min(max, Math.floor((width - 12) / (W + (theater === 'space' ? LEFT_SPACE : 0)))));
// Canvas-relative CSS point -> tile [c, r], or null outside the map.
export function tileAt(m, x, y) {
  const c = Math.floor((x - m.ox) / m.cell), r = Math.floor((y - m.oy) / m.cell);
  return c >= 0 && r >= 0 && c < m.W && r < m.H ? [c, r] : null;
}
const cx = (m, c) => m.ox + (c + 0.5) * m.cell, cy = (m, r) => m.oy + (r + 0.5) * m.cell;

const GROUND = { ground: ['#14110c', '#1a1610'], objective: ['#0c1016', '#11161e'], covert: ['#120a0e', '#180d12'], space: ['#04060a', '#04060a'], aboard: ['#161b22', '#1b2129'] };
// The terrain. opts: { zone: shade the Captain's deploy columns, pick: [c,r] highlighted tile }
export function drawTerrain(m, rows, theater, opts = {}) {
  const { g, cell } = m, pal = GROUND[theater] || GROUND.ground, space = theater === 'space', ship = theater === 'aboard';
  g.clearRect(0, 0, m.cw, m.ch);
  if (space && m.left && !opts.flagship) drawFlagship(m);          // opts.flagship: the real one is on the map (engine 9)
  for (let r = 0; r < m.H; r++) for (let c = 0; c < m.W; c++) {
    const ch = rows[r][c], x = m.ox + c * cell, y = m.oy + r * cell;
    g.fillStyle = pal[(c + r) % 2]; g.fillRect(x, y, cell, cell);
    if (ship) { g.strokeStyle = 'rgba(120,140,160,.12)'; g.lineWidth = 1; g.strokeRect(x + 2.5, y + 2.5, cell - 5, cell - 5); }   // deck plates
    if (ch === '=') { g.fillStyle = '#2a2f36'; g.fillRect(x, y + cell * 0.3, cell, cell * 0.4); g.fillStyle = '#5d6b7a'; g.fillRect(x + cell * 0.35, y + cell * 0.48, cell * 0.3, cell * 0.04); }
    else if (ch === '~') { g.fillStyle = 'rgba(201,162,90,.35)'; for (let k = 0; k < 6; k++) g.fillRect(x + cell * (0.15 + 0.14 * k), y + cell * (0.25 + ((k * 7) % 5) * 0.12), cell * 0.07, cell * 0.07); }
    else if (ch === 'c') { g.fillStyle = 'rgba(90,208,138,.16)'; g.fillRect(x + 2, y + 2, cell - 4, cell - 4); g.strokeStyle = 'rgba(90,208,138,.6)'; g.lineWidth = 1.5; g.strokeRect(x + cell * 0.2, y + cell * 0.62, cell * 0.6, cell * 0.2); }
    else if (ch === 'h') { g.fillStyle = 'rgba(240,192,74,.10)'; g.fillRect(x + 2, y + 2, cell - 4, cell - 4); g.strokeStyle = 'rgba(240,192,74,.6)'; g.lineWidth = 1.5; g.beginPath(); for (const k of [0.3, 0.5]) { g.moveTo(x + cell * 0.25, y + cell * (k + 0.2)); g.lineTo(x + cell * 0.5, y + cell * k); g.lineTo(x + cell * 0.75, y + cell * (k + 0.2)); } g.stroke(); }
    else if (ch === '#') {
      if (ship) {                                                                    // a bulkhead: grey steel, a lit seam
        g.fillStyle = '#39424d'; g.fillRect(x, y, cell, cell); g.fillStyle = '#4a5562'; g.fillRect(x, y, cell, cell * 0.18);
        g.fillStyle = 'rgba(143,199,255,.35)'; g.fillRect(x + cell * 0.2, y + cell * 0.55, cell * 0.6, Math.max(1, cell * 0.04));
      } else if (space) { g.fillStyle = '#3a4756'; g.beginPath(); g.arc(x + cell / 2, y + cell / 2, cell * 0.36, 0, 7); g.fill(); g.fillStyle = '#2a3542'; g.beginPath(); g.arc(x + cell * 0.42, y + cell * 0.44, cell * 0.12, 0, 7); g.fill(); }
      else { g.fillStyle = '#2a3542'; g.fillRect(x, y, cell, cell); g.strokeStyle = '#3a4756'; g.lineWidth = 1; g.beginPath(); for (let k = -1; k < 2; k++) { g.moveTo(x + cell * (0.5 * k), y + cell); g.lineTo(x + cell * (0.5 * k + 1), y); } g.save(); g.rect(x, y, cell, cell); g.clip(); g.stroke(); g.restore(); }
    } else if (ch === 'O') { g.strokeStyle = '#e0263f'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + cell / 2, y + cell * 0.14); g.lineTo(x + cell * 0.86, y + cell / 2); g.lineTo(x + cell / 2, y + cell * 0.86); g.lineTo(x + cell * 0.14, y + cell / 2); g.closePath(); g.stroke(); }
    if (space) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + ((c * 37 + r * 91) % 97) / 97 * cell, y + ((c * 53 + r * 29) % 89) / 89 * cell, 1, 1); }
  }
  if (opts.zone) { g.fillStyle = 'rgba(143,199,255,.09)'; g.fillRect(m.ox, m.oy, deployCols(m.W) * cell, m.H * cell); g.strokeStyle = 'rgba(143,199,255,.5)'; g.lineWidth = 1; g.setLineDash([4, 4]); g.strokeRect(m.ox + 0.5, m.oy + 0.5, deployCols(m.W) * cell, m.H * cell - 1); g.setLineDash([]); }
  g.strokeStyle = 'rgba(143,199,255,.10)'; g.lineWidth = 1; g.beginPath();
  for (let c = 0; c <= m.W; c++) { g.moveTo(m.ox + c * cell + 0.5, m.oy); g.lineTo(m.ox + c * cell + 0.5, m.oy + m.H * cell); }
  for (let r = 0; r <= m.H; r++) { g.moveTo(m.ox, m.oy + r * cell + 0.5); g.lineTo(m.ox + m.W * cell, m.oy + r * cell + 0.5); }
  g.stroke();
  if (opts.pick) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(m.ox + opts.pick[0] * cell + 1, m.oy + opts.pick[1] * cell + 1, cell - 2, cell - 2); }
}
// The Captain's flagship, off the left edge of a Space Battle, when it is not in the fight. Cosmetic: it is not in play.
function drawFlagship(m) {
  const { g, cell } = m, h = m.H * cell, x0 = 4, x1 = m.left - 2, mid = m.oy + h / 2;
  g.fillStyle = '#1b2430'; g.strokeStyle = '#5d6b7a'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x1, mid); g.lineTo(x0, mid - h * 0.34); g.lineTo(x0, mid + h * 0.34); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#2a3542'; g.fillRect(x0 + 2, mid - h * 0.07, (x1 - x0) * 0.3, h * 0.14);
  g.strokeStyle = 'rgba(143,199,255,.5)'; g.beginPath(); g.moveTo(x0 + 4, mid); g.lineTo(x1 - 8, mid); g.stroke();
}
// One unit token.
//   u = { x, y (tile coordinates of its front tile, fractions allowed), f, side: 'p'|'e', short, color, big, alive, size, hp (0..100), hid, dead, sel, flash (0..1), hit (0..1),
//         len (tiles long, default 2 when big), ang (facing in radians, overrides f while a turn is animated), cap (a capital ship: drawn as a hull),
//         vlen (a capital ship's length to scale, in tiles: the hull is drawn this long, its stern overhanging the len tiles in play) }
export function drawUnit(m, u) {
  const { g, cell } = m;
  if (u.dead) return;
  const X = cx(m, u.x), Y = cy(m, u.y), R = cell * 0.38, d = u.ang !== undefined ? [Math.cos(u.ang), Math.sin(u.ang)] : DIR[u.f || 0];
  const len = u.big ? u.len || 2 : 1, back = (len - 1) * cell;                           // a long unit runs back from its front tile
  const hullBack = u.cap && u.vlen > len ? (u.vlen - 1) * cell : back, wide = u.cap && u.vlen > len ? 1.25 : 0.78;
  g.save();
  if (u.hid) g.globalAlpha = u.side === 'p' ? 0.55 : 0.8;
  if (hullBack > back) {                                                                 // the tiles really in play, under an oversized hull
    g.fillStyle = u.side === 'p' ? 'rgba(143,199,255,.10)' : 'rgba(255,84,104,.10)';
    const bx = X - d[0] * back, by = Y - d[1] * back;
    g.fillRect(Math.min(X, bx) - cell / 2, Math.min(Y, by) - cell / 2, Math.abs(X - bx) + cell, Math.abs(Y - by) + cell);
  }
  const body = () => {
    g.beginPath();
    if (u.cap) {                                                                         // a hull: blunt stern, pointed bow
      const bx = X - d[0] * hullBack, by = Y - d[1] * hullBack, w = R * wide, nx = -d[1] * w, ny = d[0] * w;
      g.moveTo(X + d[0] * R * 1.1, Y + d[1] * R * 1.1);
      g.lineTo(X + nx - d[0] * R * 0.2, Y + ny - d[1] * R * 0.2); g.lineTo(bx + nx - d[0] * R * 0.85, by + ny - d[1] * R * 0.85);
      g.lineTo(bx - nx - d[0] * R * 0.85, by - ny - d[1] * R * 0.85); g.lineTo(X - nx - d[0] * R * 0.2, Y - ny - d[1] * R * 0.2); g.closePath();
    } else if (u.big) { const bx = X - d[0] * back, by = Y - d[1] * back, x0 = Math.min(X, bx) - R, y0 = Math.min(Y, by) - R; g.roundRect(x0, y0, Math.abs(X - bx) + 2 * R, Math.abs(Y - by) + 2 * R, R); }
    else g.arc(X, Y, R, 0, 7);
  };
  body(); g.fillStyle = u.side === 'p' ? '#0d1520' : '#1a0d10'; g.fill();
  if (u.hit > 0) { body(); g.fillStyle = `rgba(255,84,104,${0.55 * u.hit})`; g.fill(); }
  if (u.flash > 0) { body(); g.fillStyle = `rgba(255,255,255,${0.5 * u.flash})`; g.fill(); }
  body(); g.lineWidth = u.sel ? 3.5 : 2; g.strokeStyle = u.sel ? '#fff' : u.color; g.globalAlpha *= u.sel ? 1 : 0.45; g.stroke(); g.globalAlpha = u.hid ? (u.side === 'p' ? 0.55 : 0.8) : 1;
  if (!u.big && !u.cap && !(u.hid && u.side === 'e')) {                                  // strength: the bright part of the ring
    const frac = Math.max(0, Math.min(1, u.alive / u.size));
    g.beginPath(); g.arc(X, Y, R, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.lineWidth = 3; g.strokeStyle = u.color; g.stroke();
  }
  if (u.img && u.img.complete && u.img.naturalWidth && !u.big && !(u.hid && u.side === 'e') && cell * (m.zoom || 1) >= 70) {   // close enough to see a face
    const iw = u.img.naturalWidth, ih = u.img.naturalHeight, s = Math.min(iw, ih);
    g.save(); g.beginPath(); g.arc(X, Y, R - 2, 0, 7); g.clip(); g.globalAlpha *= 0.55;
    g.drawImage(u.img, (iw - s) / 2, 0, s, s, X - R, Y - R, 2 * R, 2 * R); g.restore();
  }
  if (u.side === 'e' && u.hid) { g.fillStyle = '#8a97a6'; g.font = `700 ${Math.round(cell * 0.4)}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', X, Y + 1); g.restore(); return; }
  // Facing: a wedge on the rim.
  g.fillStyle = u.color; g.beginPath();
  g.moveTo(X + d[0] * (R + cell * 0.1), Y + d[1] * (R + cell * 0.1));
  g.lineTo(X + d[0] * (R - 1) - d[1] * cell * 0.09, Y + d[1] * (R - 1) + d[0] * cell * 0.09);
  g.lineTo(X + d[0] * (R - 1) + d[1] * cell * 0.09, Y + d[1] * (R - 1) - d[0] * cell * 0.09);
  g.closePath(); g.fill();
  const tx = X - d[0] * back / 2, ty = Y - d[1] * back / 2;
  if (cell < 14) { if (u.big || u.size === 1) { const w = cell * 0.6; g.fillStyle = u.color; g.fillRect(tx - w / 2, ty + R - 2, w * Math.max(0, u.hp) / 100, 2); } g.restore(); return; }   // too small for text
  const fs = Math.max(8, Math.round(cell * (u.short.length > 4 ? 0.2 : u.short.length > 3 ? 0.24 : 0.28)));
  g.fillStyle = '#e8eef4'; g.font = `700 ${fs}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(u.short, tx, ty - (cell >= 40 ? cell * 0.06 : 0));
  if (cell >= 40) { g.fillStyle = u.color; g.font = `600 ${Math.round(cell * 0.17)}px Rajdhani, sans-serif`; g.fillText(u.size > 1 ? `${u.alive}/${u.size}` : `${u.hp}%`, tx, ty + cell * 0.17); }
  if (u.big || u.size === 1) {                                                           // single big things: a health bar instead of a ring
    const w = cell * 0.6; g.fillStyle = '#2a3542'; g.fillRect(tx - w / 2, ty + R - 4, w, 3); g.fillStyle = u.color; g.fillRect(tx - w / 2, ty + R - 4, w * Math.max(0, u.hp) / 100, 3);
  }
  g.restore();
}
// Effects. Each is drawn at progress k (0..1).
export function drawTracer(m, a, b, k, color) {
  const { g } = m, x0 = cx(m, a[0]), y0 = cy(m, a[1]), x1 = cx(m, b[0]), y1 = cy(m, b[1]);
  const h = Math.min(1, k * 2.2), tl = Math.max(0, h - 0.35);
  g.save(); g.globalAlpha = 1 - Math.max(0, k - 0.6) / 0.4; g.strokeStyle = color; g.lineWidth = 2.5; g.shadowColor = color; g.shadowBlur = 8;
  g.beginPath(); g.moveTo(x0 + (x1 - x0) * tl, y0 + (y1 - y0) * tl); g.lineTo(x0 + (x1 - x0) * h, y0 + (y1 - y0) * h); g.stroke(); g.restore();
}
// A jump to hyperspace: the ship stretches into a streak along its facing d ([dx, dy]) and is gone.
export function drawStreak(m, at, d, k, color) {
  const { g, cell } = m, x0 = cx(m, at[0]), y0 = cy(m, at[1]), far = cell * 40;
  const head = Math.min(1, k * 1.6) * far, tail = Math.max(0, k * 1.6 - 0.35) * far;
  g.save(); g.globalAlpha = 1 - Math.max(0, k - 0.5) * 2; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 10; g.lineCap = 'round';
  for (const [w, off] of [[3, 0], [1.2, -0.12], [1.2, 0.12]]) {
    const nx = -d[1] * cell * off, ny = d[0] * cell * off;
    g.lineWidth = w; g.beginPath(); g.moveTo(x0 + nx + d[0] * tail, y0 + ny + d[1] * tail); g.lineTo(x0 + nx + d[0] * head, y0 + ny + d[1] * head); g.stroke();
  }
  g.restore();
}
export function drawBlast(m, tiles, k, color) {
  const { g, cell } = m;
  g.save(); g.globalAlpha = (1 - k) * 0.75; g.fillStyle = color;
  for (const [c, r] of tiles) g.fillRect(m.ox + c * cell, m.oy + r * cell, cell, cell);
  g.restore();
}
export function drawFloat(m, at, text, k, color) {
  const { g, cell } = m;
  g.save(); g.globalAlpha = 1 - k * k; g.fillStyle = color; g.font = `700 ${Math.max(11, Math.round(cell * 0.26))}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, cx(m, at[0]), cy(m, at[1]) - cell * (0.45 + 0.4 * k)); g.restore();
}

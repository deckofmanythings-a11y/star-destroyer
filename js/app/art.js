// Blueprint line art shown behind cards and on the Flagship screen.
// The drawings are traced from reference images by tools/trace-art.py into art-data.js: add an
// image and an entry to art-ref/refs.json, run the tool, and the art appears wherever that id is used.
// A subject with no traced drawing simply shows no art. Characters (troopers, officers) use a
// photograph reduced to black and blue instead of a drawing.
import { TRACED, PHOTOS } from './art-data.js';
import { ITEM_BY_ID } from '../data/gear.js';
import { kitWorn, takesKits } from '../game/kits.js';

const stroke = (w, o = 1) => `fill="none" stroke="currentColor" stroke-width="${w}" stroke-opacity="${o}" stroke-linejoin="round" vector-effect="non-scaling-stroke"`;
// One view: tone fills, panel lines, dark structures, then the outline on top.
const draw = (v) => v.line
  ? `<path d="${v.outline}" fill="currentColor" fill-opacity=".10"/><path d="${v.detail}" fill="currentColor" fill-opacity=".9" fill-rule="evenodd"/>`
  : `<path d="${v.outline}" fill="currentColor" fill-opacity=".10"/><path d="${v.major}" fill="currentColor" fill-opacity=".28" fill-rule="evenodd"/>
  <path d="${v.detail}" ${stroke(0.6, 0.7)}/><path d="${v.major}" ${stroke(0.9)}/><path d="${v.outline}" ${stroke(1.4)}/>`;

export const hasArt = (id) => !!TRACED[id] || !!PHOTOS[id];
// The drawing for an id as a card background. view: which view to use (default: top, else the first).
export function artFor(id, cls = '', view = null) {
  const ph = PHOTOS[id];                                    // characters: a black-and-blue photograph, not a drawing
  if (ph) return `<img class="art photo ${cls}" src="${ph.src}" width="${ph.w}" height="${ph.h}" alt="" aria-hidden="true" loading="lazy">`;
  const t = TRACED[id]; if (!t) return '';
  const v = t[view] || t.top || t.main || Object.values(t)[0];
  return `<svg class="art ${cls}" viewBox="0 0 ${v.w} ${v.h}" preserveAspectRatio="xMaxYMid meet" aria-hidden="true">${draw(v)}</svg>`;
}
export const unitArt = (type) => artFor(type, 'a-unit');
// A unit in the force: infantry wearing an environment kit show that kit's trooper (art id = the kit's
// item id, e.g. kit_arctic) when there is art for it; everyone else shows their own type.
export const unitArtId = (u) => { const k = takesKits(u) && kitWorn(u); return k && hasArt(k.base) ? k.base : u.type; };
export const unitArtOf = (u) => artFor(unitArtId(u), 'a-unit');
export const hullArt = (id) => artFor(id, 'a-hull', 'top');
export const heroArt = (id) => artFor(id, 'a-hero');
export const itemArt = (it) => { const base = ITEM_BY_ID[it && it.base]; return base ? artFor(base.id, 'a-item') : ''; };

// A full blueprint sheet: grid, up to three views (top, side, front), the length, and a title block.
// info = { title, maker?, length?, lines?: [text...] }
export function blueprintSheet(id, info) {
  const t = TRACED[id]; if (!t) return '';
  const W = 1500, H = 760;
  // Fit a view into a box, centered.
  const place = (v, x, y, w, h) => { const s = Math.min(w / v.w, h / v.h); return { s, x: x + (w - v.w * s) / 2, y: y + (h - v.h * s) / 2, w: v.w * s, h: v.h * s }; };
  const put = (v, p) => `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${p.s.toFixed(4)})">${draw(v)}</g>`;
  const label = (text, x, y) => `<text x="${x}" y="${y}">${text}</text>`;
  const top = t.top || t.main || Object.values(t)[0];
  const multi = t.side && t.front;
  const two = !multi && t.front && top !== t.front;         // a side view and a bow view, no plan
  const pTop = multi ? place(top, 400, 262, 1066, 440) : two ? place(top, 400, 150, 1066, 470) : place(top, 60, 60, W - 120, H - 240);
  let body = put(top, pTop) + label(t.top ? 'PLAN VIEW' : two ? 'SIDE ELEVATION' : 'ELEVATION', multi || two ? 400 : 60, multi ? 258 : two ? 140 : 50);
  if (two) { const pFront = place(t.front, 34, 60, 330, 220); body += put(t.front, pFront) + label('BOW ELEVATION', 34, 36); }
  if (multi) {
    const pSide = place(t.side, 400, 44, 1066, 190), pFront = place(t.front, 34, 60, 330, 220);
    body += put(t.side, pSide) + label('SIDE ELEVATION', 400, 36) + put(t.front, pFront) + label('BOW ELEVATION', 34, 36);
  }
  if (info.length) {
    const x1 = pTop.x, x2 = pTop.x + pTop.w, y = Math.min(H - 26, pTop.y + pTop.h + 24);
    body += `<path d="M${x1},${y}H${x2}M${x1},${y - 8}V${y + 8}M${x2},${y - 8}V${y + 8}M${x1},${y}l10,-4v8zM${x2},${y}l-10,-4v8z" ${stroke(0.8, 0.8)}/>
      <text x="${(x1 + x2) / 2}" y="${y - 7}" text-anchor="middle">LENGTH OVERALL  ${info.length.toUpperCase()}</text>`;
  }
  const rows = [info.maker, ...(info.lines || [])].filter(Boolean).slice(0, 3);
  const bx = 30, by = multi || two ? 560 : H - 30 - (48 + rows.length * 38), bw = 330;
  body += `<path d="M${bx},${by}h${bw}v${48 + rows.length * 38}h${-bw}z${rows.map((r, i) => `M${bx},${by + 48 + i * 38}h${bw}`).join('')}" ${stroke(1)} fill="#0a1a2c"/>
    <text x="${bx + 10}" y="${by + 32}" font-size="22" font-weight="700">${info.title.toUpperCase()}</text>${rows.map((r, i) => label(r.toUpperCase(), bx + 10, by + 48 + i * 38 + 26)).join('')}`;
  return `<svg class="sheet" viewBox="0 0 ${W} ${H}" font-family="Rajdhani, sans-serif" font-size="15" fill="currentColor" letter-spacing="1.5" role="img" aria-label="${info.title} blueprint">
    <defs><pattern id="bp1" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20,0H0V20" fill="none" stroke="currentColor" stroke-opacity=".10"/></pattern>
    <pattern id="bp2" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="url(#bp1)"/><path d="M100,0H0V100" fill="none" stroke="currentColor" stroke-opacity=".22"/></pattern></defs>
    <rect width="${W}" height="${H}" fill="url(#bp2)"/><rect x="10" y="10" width="${W - 20}" height="${H - 20}" ${stroke(1.2)}/>${body}</svg>`;
}

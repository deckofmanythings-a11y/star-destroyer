// The director: turns a map battle's log (engine/battle-map.js) into a shot list before playback
// starts. See docs/MAP-COMBAT.md, section 7. It reads the whole log first, which is what lets it
// frame a moment before it happens.
//
// Pure and renderer-independent: no DOM, no canvas. The 2D client (map-view.js) plays the list
// through a canvas transform; a Unity client would map each shot's `style` to a virtual camera.
//
//   direct(events) -> { shots: [shot...], byEvent: { eventIndex: shot }, quiet: { turnEventIndex: true } }
//   shot = { i,            index of the log event the shot starts on (never a beat)
//            k, w,         the beat it is for, and its weight ('wide' / 0 for the return to general action)
//            style,        'wide' | 'push' | 'cut' | 'high' | 'track' | 'punch' | 'whip' | 'low' | 'orbit' | 'pull'
//            frame,        [[c, r]...] tiles that must be in view ([] = the whole field)
//            follow,       [side, unitIndex] to keep centered, or null
//            dur,          how long the shot is held, ms at 1x
//            cut,          true: the camera jumps; false: it eases
//            slow,         playback rate for the shot's first event (0.35 = slow motion), or 0
//            shake, bars,  screen shake 0..1, letterbox
//            cue }         a name for the sound that goes with it

// Nominal length of each log event, ms at 1x. The playback uses the same numbers.
export const T = { stage: 1700, turn: 260, step: 150, turnTo: 320, shot: 430, sup: 900, reveal: 380, arrive: 320, hold: 500, withdraw: 1500, stall: 1500, breakoff: 1500, stageEnd: 1700, crippled: 1800, flee: 520, timeup: 1500, noBoard: 1600, hangarLost: 420 };
export const MIN_CUT_MS = 1500;

// Engine 9 adds two beats: 'crippled' (the flagship's hull is gone) and 'flee' (an enemy jumps to hyperspace).
const STYLE = { open: 'push', contact: 'cut', orbital: 'high', strafe: 'track', wipe: 'punch', officer: 'punch', flank: 'cut', reveal: 'whip', overwatch: 'cut', walker: 'low', objective: 'push', laststand: 'orbit', breakthrough: 'track', end: 'pull', crippled: 'punch', flee: 'whip' };
const SLOW = { officer: 0.3, laststand: 0.55, wipe: 0.5, crippled: 0.4 };
const SHAKE = { orbital: 1, strafe: 0.5, walker: 0.35, wipe: 0.3, officer: 0.4, crippled: 1 };
const BARS = { orbital: 1, strafe: 1, officer: 1, laststand: 1, objective: 1, crippled: 1 };
const holdFor = (w) => 1500 + Math.max(0, w - 4) * 180;
const lengthOf = (e) => (e.t === 'move' ? e.path.length * T.step : T[e.t] || 0);

export function direct(events) {
  const shots = [], quiet = {};
  const pos = { p: {}, e: {} };                           // where every unit stands, as the log goes by
  let t = 0, cur = null, lastCut = -1e9, W = 10, H = 6;
  let slowKinds = {}, slowThisTurn = false, turnAt = -1, turnBeats = 0;
  const closeTurn = () => { if (turnAt >= 0 && !turnBeats) quiet[turnAt] = true; turnAt = -1; };
  const inMap = ([c, r]) => [Math.max(0, Math.min(W - 1, c)), Math.max(0, Math.min(H - 1, r))];

  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.t === 'beat') continue;
    if (e.t === 'stage') {
      closeTurn();
      W = e.w; H = e.h; pos.p = {}; pos.e = {}; slowKinds = {};
      for (const x of e.p) pos.p[x.u] = [x.c, x.r];
      if (e.flag) pos.p[e.flag.u] = [e.flag.c, e.flag.r];
      e.e.forEach((x, idx) => { pos.e[idx] = [x.c, x.r]; });
      const zone = e.p.length ? e.p.map(x => [x.c, x.r]) : [[0, (H - 1) >> 1]];
      cur = { i, k: 'open', w: 6, style: 'push', frame: zone, follow: null, dur: T.stage + 1400, cut: true, slow: 0, shake: 0, bars: false, cue: e.theater === 'space' ? 'launch' : 'open' };
      cur.end = t + cur.dur; shots.push(cur); lastCut = t;
      t += lengthOf(e); continue;
    }
    if (e.t === 'turn') { closeTurn(); turnAt = i; turnBeats = 0; slowThisTurn = false; }
    else if (e.t === 'arrive') pos[e.s][e.u] = [e.c, e.r];

    // The beats this event set off (the engine logs them straight after it).
    const beats = [];
    for (let j = i + 1; j < events.length && events[j].t === 'beat'; j++) if (events[j].k !== 'open') beats.push(events[j]);
    if (beats.length) {
      turnBeats++;
      let top = beats[0];
      for (const b of beats) if (b.w > top.w) top = b;
      const frame = [];
      for (const b of beats) { frame.push(inMap(b.at)); for (const [s, u] of b.who) if (pos[s][u]) frame.push(pos[s][u]); }
      if (e.t === 'move') for (const p of e.path) frame.push(p);
      if (e.t === 'sup') for (const p of e.tiles) frame.push(inMap(p));
      const kind = top.k;
      let slow = SLOW[kind] || 0;
      if (slow && (slowThisTurn || slowKinds[kind])) slow = 0;
      const merge = cur && cur.k !== 'wide' && t - lastCut < MIN_CUT_MS;
      const ignore = !merge && cur && cur.k !== 'wide' && t < cur.end && top.w < cur.w;
      if (!ignore) {
        if (slow) { slowThisTurn = true; slowKinds[kind] = true; }
        const follow = (kind === 'breakthrough' || kind === 'flank') && e.t === 'move' ? [e.s, e.u] : null;
        const s = merge
          ? { i, k: top.w > cur.w ? kind : cur.k, w: Math.max(cur.w, top.w), style: cur.style === 'push' ? 'cut' : cur.style, frame: cur.frame.concat(frame), follow: null, dur: holdFor(Math.max(cur.w, top.w)), cut: false, slow, shake: SHAKE[kind] || 0, bars: !!(cur.bars || BARS[kind]), cue: kind }
          : { i, k: kind, w: top.w, style: STYLE[kind] || 'cut', frame, follow, dur: holdFor(top.w), cut: kind !== 'objective' && kind !== 'breakthrough' && kind !== 'end', slow, shake: SHAKE[kind] || 0, bars: !!BARS[kind], cue: kind };
        s.end = Math.max(merge ? cur.end : 0, t + s.dur);
        if (!merge) lastCut = t;
        shots.push(s); cur = s;
      }
    } else if (e.t === 'stageEnd' || e.t === 'withdraw' || e.t === 'stall' || e.t === 'breakoff' || e.t === 'timeup') {
      cur = { i, k: 'result', w: 10, style: 'pull', frame: [], follow: null, dur: T[e.t], cut: false, slow: 0, shake: 0, bars: false, cue: e.t === 'stageEnd' ? e.r : e.t, end: t + T[e.t] };
      shots.push(cur);
    } else if (cur && cur.k !== 'wide' && t >= cur.end) {
      cur = { i, k: 'wide', w: 0, style: 'wide', frame: [], follow: null, dur: 0, cut: false, slow: 0, shake: 0, bars: false, cue: null, end: t };
      shots.push(cur);
    }
    if (e.t === 'move' && e.path.length) pos[e.s][e.u] = e.path[e.path.length - 1];
    if (e.t === 'stageEnd') closeTurn();
    t += lengthOf(e);
  }
  closeTurn();
  const byEvent = {};
  for (const s of shots) { delete s.end; byEvent[s.i] = s; }
  return { shots, byEvent, quiet };
}

# Traces reference images into the blueprint line art the game shows behind cards.
#   python tools/trace-art.py
# Reads art-ref/refs.json, writes js/app/art-data.js. Needs opencv-python and numpy.
# Works best on clean renders or drawings on a white (or plain light) background, one orthographic
# view per crop box. Each view becomes three layers of SVG path data:
#   outline  the silhouette        major  the dark structures        detail  panel lines from tone bands
import cv2, numpy as np, json, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
REF = os.path.join(ROOT, 'art-ref')
S = 3                                   # work at 3x so traced lines come out smooth
TARGET = 1000                           # every view is scaled so its longer side is about this many units

def paths(binary, min_area, eps, k, mode=cv2.RETR_LIST):
    cs, _ = cv2.findContours(binary, mode, cv2.CHAIN_APPROX_NONE)
    out = []
    for c in cs:
        if cv2.contourArea(c) < min_area: continue
        a = cv2.approxPolyDP(c, eps, True)
        if len(a) < 3: continue
        out.append('M' + 'L'.join(f'{p[0][0]*k:.1f},{p[0][1]*k:.1f}' for p in a) + 'Z')
    return ''.join(out)

def trace(img, tol=16, ink_t=90, dbg=None, cut=None, chan=None, fill=False):
    # Normalise the size first so thresholds and minimum areas mean the same for every reference.
    h0, w0 = img.shape[:2]
    f = TARGET * S / max(h0, w0)
    c = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC if f > 1 else cv2.INTER_AREA)
    g = c[..., chan].copy() if chan is not None else cv2.cvtColor(c, cv2.COLOR_BGR2GRAY)   # chan: judge by one color channel (white lines on a colored, gridded page)
    bg = int(np.median(np.concatenate([g[0], g[-1], g[:, 0], g[:, -1]])))      # background tone from the border
    m = (np.abs(g.astype(int) - bg) > tol).astype(np.uint8) * 255
    if cut:                                                 # a photograph: find the subject inside the box with GrabCut
        gm = np.zeros(c.shape[:2], np.uint8)
        rect = tuple(int(v * f) for v in (cut[0], cut[1], cut[2] - cut[0], cut[3] - cut[1]))
        small = cv2.resize(c, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        gs = np.zeros(small.shape[:2], np.uint8)
        cv2.grabCut(small, gs, tuple(max(1, v // 4) for v in rect), np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64), 8, cv2.GC_INIT_WITH_RECT)
        m = cv2.resize(((gs == 1) | (gs == 3)).astype(np.uint8) * 255, (c.shape[1], c.shape[0]), interpolation=cv2.INTER_LINEAR)
        m = (m > 127).astype(np.uint8) * 255
        bg = 255 if np.median(g[m > 0]) < 128 else 0        # tones are judged against the far end from the subject
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    if fill:                                                # a hull drawn as a thin outline: everything inside the outline is the subject
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); cv2.drawContours(m, cs, -1, 255, -1)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n < 2: raise SystemExit('nothing found against the background')
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))                           # the subject: drops captions and watermarks
    sil = ((lab == big) * 255).astype(np.uint8)
    x, y, w, h = st[big, cv2.CC_STAT_LEFT], st[big, cv2.CC_STAT_TOP], st[big, cv2.CC_STAT_WIDTH], st[big, cv2.CC_STAT_HEIGHT]
    pad = 4 * S
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(g.shape[1], x + w + pad), min(g.shape[0], y + h + pad)
    g, sil = g[y0:y1, x0:x1], sil[y0:y1, x0:x1]
    gb = cv2.medianBlur(cv2.bilateralFilter(g, 11, 50, 11), 9)
    k = 1 / S
    # Line drawings (dark lines on a light page) are mostly background inside the subject: keep the
    # ink as it is instead of looking for tone bands.
    ink = ((np.abs(g.astype(int) - bg) > ink_t) & (sil > 0)).astype(np.uint8) * 255
    if dbg: cv2.imwrite(dbg, np.hstack([sil, ink]))
    if np.median(np.abs(gb[sil > 0].astype(int) - bg)) < 24:
        solid = sil.copy(); cs, _ = cv2.findContours(sil, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); cv2.drawContours(solid, cs, -1, 255, -1)
        return {'w': round(g.shape[1] * k), 'h': round(g.shape[0] * k), 'line': 1,
                'outline': paths(solid, 400 * S, 1.2 * S, k, cv2.RETR_EXTERNAL), 'major': '', 'detail': paths(ink, 6 * S * S, 0.5 * S, k, cv2.RETR_CCOMP)}
    inside = gb[sil > 0]
    lo, hi = np.percentile(inside, 5), np.percentile(inside, 95)
    band = lambda t: cv2.morphologyEx(((gb < lo + (hi - lo) * t) & (sil > 0)).astype(np.uint8) * 255, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return {
        'w': round(g.shape[1] * k), 'h': round(g.shape[0] * k),
        'outline': paths(sil, 400 * S, 1.2 * S, k, cv2.RETR_EXTERNAL),
        'major': paths(band(0.22), 60 * S * S, 0.9 * S, k),
        'detail': ''.join(paths(band(t), 45 * S * S, 0.8 * S, k) for t in (0.42, 0.6, 0.76, 0.9)),
    }

# Characters are not traced: the photograph is reduced to the game's black-and-blue scheme and saved
# as an image (img/art/<id>.webp) that fades out toward its left edge, to sit behind a card.
DARK, BLUE = np.array([22, 12, 4], float), np.array([255, 208, 143], float)       # BGR
def duotone(img, key):
    h0, w0 = img.shape[:2]
    f = min(1, 640 / max(h0, w0))
    c = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_AREA) if f < 1 else img
    g = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4)).apply(cv2.cvtColor(c, cv2.COLOR_BGR2GRAY)).astype(float)
    lo, hi = np.percentile(g, 2), np.percentile(g, 98)
    t = np.clip((g - lo) / max(1, hi - lo), 0, 1) ** 1.15
    out = np.zeros((*g.shape, 4), np.uint8)
    out[..., :3] = (DARK + (BLUE - DARK) * t[..., None]).astype(np.uint8)
    out[..., 3] = (np.clip(np.linspace(0, 1, g.shape[1]) / 0.4, 0, 1) * 255).astype(np.uint8)[None, :]
    os.makedirs(os.path.join(ROOT, 'img', 'art'), exist_ok=True)
    cv2.imwrite(os.path.join(ROOT, 'img', 'art', key + '.webp'), out, [cv2.IMWRITE_WEBP_QUALITY, 82])
    return {'src': f'img/art/{key}.webp', 'w': int(g.shape[1]), 'h': int(g.shape[0])}

refs = json.load(open(os.path.join(REF, 'refs.json')))
photos = {}
# Any image in art-ref named after an id (tie_ln.png, at_at.jpg ...) is traced as one view without an entry.
for fn in sorted(os.listdir(REF)):
    key, ext = os.path.splitext(fn)
    if ext.lower() in ('.png', '.jpg', '.jpeg', '.webp', '.avif') and key not in refs and not any(isinstance(r, dict) and os.path.splitext(r.get('file', ''))[0].lower() == key.lower() for r in refs.values()):
        refs[key] = {'file': fn}
out = {}
only = set(sys.argv[1:])                                 # trace only these ids; keep the rest as they are
old = {}
if only:
    t = open(os.path.join(ROOT, 'js', 'app', 'art-data.js')).read().split(chr(10))[1]; old = json.loads(t[t.index('{'):t.rindex('}') + 1])
for key, r in refs.items():
    if key.startswith('_') or not isinstance(r, dict) or r.get('skip'): continue
    if not os.path.exists(os.path.join(REF, r['file'])):   # same name, another image format
        stem = os.path.splitext(r['file'])[0].lower()
        alt = [fn for fn in os.listdir(REF) if os.path.splitext(fn)[0].lower() == stem and os.path.splitext(fn)[1].lower() in ('.png', '.jpg', '.jpeg', '.webp', '.avif')]
        if alt: r['file'] = alt[0]
    img = cv2.imread(os.path.join(REF, r['file']), cv2.IMREAD_UNCHANGED)
    if img is None:                                         # formats OpenCV cannot read (AVIF): go through Pillow
        try:
            from PIL import Image
            img = cv2.cvtColor(np.array(Image.open(os.path.join(REF, r['file'])).convert('RGBA')), cv2.COLOR_RGBA2BGRA)
        except Exception as e:
            print('MISSING', r['file'], e)
            if only and old.get(key): out[key] = old[key]      # keep the drawing we already have
            continue
    if img.ndim == 2: img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if img.shape[2] == 4:                                   # transparent background: put it on white
        a = img[..., 3:4].astype(float) / 255
        img = (img[..., :3] * a + 255 * (1 - a)).astype(np.uint8)
    paper = np.median(img.reshape(-1, img.shape[2]), axis=0).astype(np.uint8)   # the page tone (most of any reference is page)
    for b in r.get('erase', []):                            # paint out label leader lines and captions
        img[b[1]:b[3], b[0]:b[2]] = paper
    if r.get('rotate'):                                    # straighten a crooked scan: degrees, counterclockwise positive
        hh, ww = img.shape[:2]
        M = cv2.getRotationMatrix2D((ww / 2, hh / 2), r['rotate'], 1)
        img = cv2.warpAffine(img, M, (ww, hh), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=tuple(int(c) for c in paper))
        if os.environ.get('TRACE_DEBUG'): cv2.imwrite(os.path.join(REF, '_preview', key + '_rot.png'), img)
    if r.get('photo'):
        b = (r.get('views') or {}).get('main') or [0, 0, img.shape[1], img.shape[0]]
        photos[key] = duotone(img[b[1]:b[3], b[0]:b[2]], key); print(key, 'photo', photos[key]); continue
    if only and key not in only: out[key] = old.get(key); continue
    views = r.get('views') or {'main': [0, 0, img.shape[1], img.shape[0]]}
    CH = {'b': 0, 'g': 1, 'r': 2}
    crop = lambda name, b: np.ascontiguousarray(np.rot90(img[b[1]:b[3], b[0]:b[2]], (r.get('turn') or {}).get(name, 0) // 90))
    out[key] = {name: trace(crop(name, b), r.get('tol', 16), r.get('ink', 90), os.path.join(REF, '_preview', f'{key}_{name}_dbg.png') if os.environ.get('TRACE_DEBUG') else None, (r.get('cut') or {}).get(name), CH.get(r.get('chan')), bool(r.get('fill'))) for name, b in views.items()}
    print(key, {n: (v['w'], v['h'], (len(v['outline']) + len(v['major']) + len(v['detail'])) // 1024) for n, v in out[key].items()}, '(w, h, KB)')
with open(os.path.join(ROOT, 'js', 'app', 'art-data.js'), 'w', newline='\n') as f:
    f.write('// GENERATED by tools/trace-art.py from art-ref/refs.json. Do not edit by hand.\n')
    f.write('export const TRACED = ' + json.dumps({k: v for k, v in out.items() if v}, separators=(',', ':')) + ';\n')
    f.write('// Characters: photographs reduced to black and blue (img/art).\n')
    f.write('export const PHOTOS = ' + json.dumps(photos, separators=(',', ':')) + ';\n')

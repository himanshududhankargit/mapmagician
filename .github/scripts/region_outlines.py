"""Region outlines for the lock layer (PlanLocks): one smooth, approximate outline per paid region, where
neighbouring regions meet on the same line (owner 2026-12-05: "can we draw a smooth joining polygon let it
be approximate but adjoining regions should joing properly").

AUTOMATIC since 2026-12-08 (owner: "load the tap to unlock boundary automatically ... without update"):
.github/workflows/build-overview.yml runs this on every d1.bin publish and weekly, from the mapmagician-main
root, and commits both files beside d1.bin; the apps download data/region-outlines-app.json (bundled copy
as the fallback), the website data/region-outlines.json (maps-locks.js). By hand, same commands:

    python .github/scripts/region_outlines.py --strict --skip-unchanged          # data/region-outlines-app.json
    python .github/scripts/region_outlines.py --web --strict --skip-unchanged    # data/region-outlines.json

  --d1 PATH            plan list (default data/database/d1.bin)
  --out PATH           output (defaults above)
  --colours-from PATH  colours kept for the regions it lists (default: the app's file as it was before this
                       run). Only regions not in it are coloured afresh, against their fixed neighbours, so a
                       new region never recolours an old one, and the website matches the apps.
  --strict             exit 2, writing nothing, on: no regions, a sheet point outside its region's outline, or
                       a region of the previous file missing (unless --allow-removed: a region really retired).
                       The apps trust this file over their bundled copy, so a bad build must not go out.
  --skip-unchanged     do nothing when the output's "input" (hash of this script, the rule, every sheet's key,
                       product and kml, and the kept colours) is already that of this run.
Writes `changed=true|false` to $GITHUB_OUTPUT when run in Actions.

The grid is fixed to ANCHOR (today's origin), growing only by whole cells, so a new region far away never
shifts the grid under the old ones: their outlines stay byte-identical unless their own sheets change.
The iPhone project's scripts/region_outlines.py copies the published app file into both apps' bundles.

--web: the website gives an overlapped point to the SMALLEST sheet holding it (findDpEntryAtPoint: least
bounding-box area in degrees), the app to the first in key order; on the 2026-12-05 d1 the two differ on
0.16 % of the plan area (~52 km2: strips along Pune's edge, NAINA / Panvel 13 km2, PMRDA / Satara 6 km2),
so each gets the file of its own rule, or an outline would claim land the site's paywall gives another
region. The website's copy takes each region's colour from the app's copy (--colours-from, default the
app's file when it exists), so one region looks the same on both.

How (all in Web Mercator, so the smoothing looks even on screen):
 1. Every d1 sheet is painted onto one grid of CELL metres, in reverse key order, so where sheets overlap a
    cell belongs to the FIRST sheet in key order: the app's own rule for which region a point is in
    (PlanOverlayController.plan(at:), PlanLayer.parse sorts the keys). --web: biggest box first, so the
    smallest sheet wins (the website's rule). Sheets without a productPurchaseID
    are painted as "free" (they hold their ground but get no outline).
 2. Gaps: the painted area is closed with a disc of CLOSE metres, and every cell the closing added goes to
    the nearest painted region - thin gaps and slivers between neighbours are shared out, so both sides
    meet; wide unplanned land stays empty.
 3. Smooth: each region's cells are blurred (Gaussian, SIGMA cells) against the strongest other label
    (another region, free, or nothing); its outline is where the two are equal (marching squares). Two
    neighbours' fields are the same with the sign flipped, so their shared edge is the same line.
 4. Simplified (Douglas-Peucker, SIMPLIFY cells), tiny islands and holes dropped.
 5. Colours (owner 2026-12-05: "Colour can repeat but adjacent should have contrast"): regions that touch
    (within TOUCH) get colours as far apart as the palette allows (CIEDE2000, CONTRAST wanted), never the
    same; regions whose nearest-region areas touch (a district of scattered towns and the one whose towns
    lie between them) are kept apart in colour where they can be; any other two may share. DSatur start,
    then recolouring one region at a time while the total penalty drops. Fixed per region, the same on
    every device.
 6. Check: a point inside every paid sheet must fall inside the outline of the region the app gives it
    (--web: the website's rule). A sheet smaller than MIN_AREA cells (TTC Kamothe MIDC, 80 x 95 m inside
    Panvel) cannot show on its own and is skipped.

Output: {"v":1, "cell":m, "sheets":n, "input":hash, "regions":{key:{"c":colour, "r":[[lng*1e5, lat*1e5, ...],
...]}}} - rings are filled even-odd (holes included as rings). No timestamp: the same input gives the same
bytes, so the weekly run commits nothing.
"""
import argparse
import hashlib
import json
import math
import os
import sys
import time

import cv2
import numpy as np
from scipy import ndimage
from skimage import measure
from shapely.geometry import LineString, Point

CELL = 150.0        # grid cell, Mercator metres (~140 m on the ground at 18-20 N)
CLOSE = 600.0       # closing radius: gaps up to ~1.2 km between painted cells are shared out
SIGMA = 1.6         # smoothing, cells (~240 m)
SIMPLIFY = 0.12     # Douglas-Peucker tolerance, cells (~18 m) - small, so neighbours' lines stay together
MIN_AREA = 6.0      # islands / holes smaller than this (cells^2, ~0.13 km2) are dropped
COARSE = 1500.0     # grid for the colour neighbours (nearest-region areas), metres
TOUCH = 3000.0      # regions this close (metres) count as touching: their colours must contrast
CONTRAST = 45.0     # wanted CIEDE2000 between touching regions' colours
# RegionOutlines.rgb in the app, same order: yellow, cyan, orange, white, pink, lavender, blue.
PALETTE = ['FFEA00', '00E5FF', 'FF9100', 'FFFFFF', 'FF4081', 'B388FF', '448AFF']
COLOURS = 7

R = 6378137.0
# Grid origin (Mercator metres: left edge, top edge) of the 2026-12-08 build; the grid only ever grows from it
# by whole cells (see main).
ANCHOR_X0 = 8090641.740260943
ANCHOR_Y1 = 2472473.309655848


def merc(lng, lat):
    lat = max(-85.0, min(85.0, lat))
    return R * math.radians(lng), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def unmerc(x, y):
    return math.degrees(x / R), math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2)


def key_of(pid):
    k = (pid or '').strip().lower()
    return k[:-3] if k.endswith('gst') else k


def parse_kml(kml):
    rings, cur = [], []
    for tok in (kml or '').split():
        if 'close' in tok.lower():
            if len(cur) >= 3:
                rings.append(cur)
            cur = []
            continue
        p = tok.split(',')
        if len(p) < 2:
            continue
        try:
            cur.append((float(p[0]), float(p[1])))
        except ValueError:
            continue
    if len(cur) >= 3:
        rings.append(cur)
    return rings


REPO = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
APP_OUT = os.path.join(REPO, 'data', 'region-outlines-app.json')
WEB_OUT = os.path.join(REPO, 'data', 'region-outlines.json')


def read_json(path):
    try:
        with open(path, encoding='utf-8') as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def set_output(changed):
    gh = os.environ.get('GITHUB_OUTPUT')
    if gh:
        with open(gh, 'a') as fh:
            fh.write(f'changed={"true" if changed else "false"}\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--web', action='store_true', help="the website's rule (smallest sheet wins)")
    ap.add_argument('--d1', default=os.path.join(REPO, 'data', 'database', 'd1.bin'))
    ap.add_argument('--out')
    ap.add_argument('--colours-from')
    ap.add_argument('--strict', action='store_true')
    ap.add_argument('--allow-removed', action='store_true')
    ap.add_argument('--skip-unchanged', action='store_true')
    a = ap.parse_args()
    web, src = a.web, a.d1
    out = a.out or (WEB_OUT if web else APP_OUT)
    prev = read_json(out)                     # the file as it is now, before this run
    colours_from = a.colours_from or APP_OUT
    seed = read_json(colours_from)
    given = {k: v['c'] for k, v in ((seed or {}).get('regions') or {}).items() if isinstance(v.get('c'), int)}
    print('rule:', 'website (smallest sheet wins)' if web else 'app (first sheet in key order wins)')
    print(f'  colours kept for {len(given)} regions from {colours_from}' if given else '  no colours kept: all fresh')
    t0 = time.time()
    d1 = json.load(open(src, encoding='utf-8'))

    # What this build depends on: the script, the rule, every sheet's key / product / kml, the kept colours.
    h = hashlib.sha256()
    h.update(open(os.path.abspath(__file__), 'rb').read())
    h.update(b'web' if web else b'app')
    for k in sorted(d1):
        e = d1[k]
        if isinstance(e, dict) and e.get('link'):
            h.update(json.dumps([k, e.get('productPurchaseID'), e.get('kml')]).encode())
    if os.path.abspath(colours_from) != os.path.abspath(out):     # the app file seeds itself: not an input
        h.update(json.dumps(sorted(given.items())).encode())
    input_hash = h.hexdigest()[:16]
    if a.skip_unchanged and prev and prev.get('input') == input_hash:
        print(f'unchanged (input {input_hash}): {out} kept')
        set_output(False)
        return

    # Sheets in key order (the app's order); label 1 = free, 2.. = regions.
    keys = []
    sheets = []
    for k in sorted(d1):
        e = d1[k]
        if not isinstance(e, dict) or not e.get('link'):
            continue
        rings = parse_kml(e.get('kml'))
        if not rings:
            continue
        rk = key_of(e.get('productPurchaseID'))
        if rk and rk not in keys:
            keys.append(rk)
        lons = [p[0] for r in rings for p in r]
        lats = [p[1] for r in rings for p in r]
        box = (max(lats) - min(lats)) * (max(lons) - min(lons))      # the website's "area" (degrees)
        sheets.append((k, rk, [[merc(lng, lat) for lng, lat in r] for r in rings], box))
    # The winner of an overlap comes first: key order (app) or smallest box (website, stable on ties).
    if web:
        sheets.sort(key=lambda s: s[3])
    label_of = {k: i + 2 for i, k in enumerate(keys)}
    print(f'{len(sheets)} sheets, {len(keys)} regions')

    xs = [p[0] for s in sheets for r in s[2] for p in r]
    ys = [p[1] for s in sheets for r in s[2] for p in r]
    pad = CLOSE * 2 + CELL * 12
    # Anchored: grow left / up from ANCHOR by whole cells only, so every old cell keeps its place.
    x0 = ANCHOR_X0 - CELL * math.ceil(max(0.0, ANCHOR_X0 - (min(xs) - pad)) / CELL - 1e-9)
    y1 = ANCHOR_Y1 + CELL * math.ceil(max(0.0, (max(ys) + pad) - ANCHOR_Y1) / CELL - 1e-9)
    W = int(math.ceil((max(xs) + pad - x0) / CELL))
    H = int(math.ceil((y1 - (min(ys) - pad)) / CELL))
    print(f'grid {W} x {H} = {W * H / 1e6:.1f} M cells')

    def to_px(pts):
        return np.array([[(x - x0) / CELL, (y1 - y) / CELL] for x, y in pts], dtype=np.float64)

    # 1. Paint, last key first so the first key wins (cv2 fills at 1/16 px precision with shift=4).
    lab = np.zeros((H, W), np.int16)
    for k, rk, rings, _ in reversed(sheets):
        val = label_of[rk] if rk else 1
        polys = [np.round(to_px(r) * 16).astype(np.int32) for r in rings]
        # Rings of one sheet are a union (PlanLayer.contains: any ring), not even-odd.
        for p in polys:
            cv2.fillPoly(lab, [p], int(val), lineType=cv2.LINE_8, shift=4)
    print(f'painted {time.time() - t0:.1f}s')

    # 2. Close the painted area and hand the added cells to the nearest painted cell's label.
    painted = (lab > 0).astype(np.uint8)
    r = int(round(CLOSE / CELL))
    kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    closed = cv2.morphologyEx(painted, cv2.MORPH_CLOSE, kern)
    add = (closed > 0) & (painted == 0)
    if add.any():
        # Nearest painted cell per added cell, by distance transform with pixel labels.
        _, near = cv2.distanceTransformWithLabels(1 - painted, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        by_index = lab[painted > 0]            # the painted cells' labels, in the row-major order cv2 numbers them
        lab[add] = by_index[near[add] - 1]
    del painted, closed, add
    print(f'gaps shared out {time.time() - t0:.1f}s')

    # 3-4. Smooth outline per region, in its own crop.
    regions = {}
    m = int(math.ceil(SIGMA * 4)) + 3
    boxes = ndimage.find_objects(lab)          # index v-1 -> slices of label v
    for rk in keys:
        v = label_of[rk]
        sl = boxes[v - 1] if v - 1 < len(boxes) else None
        if sl is None:
            continue
        r0, r1 = max(0, sl[0].start - m), min(H, sl[0].stop + m)
        c0, c1 = max(0, sl[1].start - m), min(W, sl[1].stop + m)
        crop = lab[r0:r1, c0:c1]
        blur = lambda mask: cv2.GaussianBlur(mask.astype(np.float32), (0, 0), SIGMA, borderType=cv2.BORDER_CONSTANT)
        mine = blur(crop == v)
        other = blur(crop == 0)            # outside every plan counts as "other" too
        for o in np.unique(crop):
            if o != v and o != 0:
                other = np.maximum(other, blur(crop == o))
        f = mine - other
        f = np.pad(f, 1, constant_values=-1.0)       # closed contours at the crop's edge
        rings = []
        for cnt in measure.find_contours(f, 0.0):
            if len(cnt) < 4:
                continue
            ls = LineString(cnt[:, ::-1]).simplify(SIMPLIFY, preserve_topology=False)
            pts = np.array(ls.coords)
            if len(pts) < 4:
                continue
            area = 0.5 * abs(np.dot(pts[:, 0], np.roll(pts[:, 1], 1)) - np.dot(pts[:, 1], np.roll(pts[:, 0], 1)))
            if area < MIN_AREA:
                continue
            flat = []
            for cx, cy in pts[:-1] if np.allclose(pts[0], pts[-1]) else pts:
                lng, lat = unmerc(x0 + (c0 + cx - 1) * CELL, y1 - (r0 + cy - 1) * CELL)
                flat += [round(lng * 1e5), round(lat * 1e5)]
            rings.append(flat)
        if rings:
            regions[rk] = {'r': rings, '_v': v, '_box': (r0, r1, c0, c1)}
    print(f'outlines {time.time() - t0:.1f}s')

    # 5. Colours. Neighbours = regions whose nearest-region areas touch (on a coarse grid, paid cells as the
    # seeds), so a district made of scattered towns still neighbours the district whose towns sit between
    # them. DSatur; among the colours its neighbours don't use, the one whose nearest holder is furthest away.
    f = int(round(COARSE / CELL))
    hc, wc = H // f, W // f
    coarse = lab[:hc * f, :wc * f].reshape(hc, f, wc, f)
    seed = np.zeros((hc, wc), np.int16)
    for v in sorted({label_of[k] for k in regions}):
        seed[(coarse == v).any(axis=(1, 3))] = v          # a coarse cell holding any of the region's cells
    paid = (seed > 0).astype(np.uint8)
    _, near = cv2.distanceTransformWithLabels(1 - paid, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    vor = seed[paid > 0][near - 1]
    v2k = {label_of[k]: k for k in regions}
    adj = {k: set() for k in regions}
    for a, b in ((vor[:, 1:], vor[:, :-1]), (vor[1:, :], vor[:-1, :])):
        diff = a != b
        for x, y in set(zip(a[diff].tolist(), b[diff].tolist())):
            if x in v2k and y in v2k:
                adj[v2k[x]].add(v2k[y]); adj[v2k[y]].add(v2k[x])
    # Distance (km) between two regions: nearest coarse cells.
    pts = {k: np.argwhere(seed == label_of[k]).astype(np.float32) for k in regions}
    dts = {}
    def gap(a, b):
        pa = pts[a]
        if not len(pa) or not len(pts[b]):
            return 1e9
        if b not in dts:
            dts[b] = cv2.distanceTransform((seed != label_of[b]).astype(np.uint8), cv2.DIST_L2, 5)
        return float(dts[b][pa[:, 0].astype(int), pa[:, 1].astype(int)].min()) * COARSE / 1000
    dist_cache = {}
    def dist(a, b):
        key = (a, b) if a < b else (b, a)
        if key not in dist_cache:
            dist_cache[key] = gap(*key)
        return dist_cache[key]
    # Touching = within TOUCH of each other on the fine grid.
    touch_px = int(math.ceil(TOUCH / CELL))
    tk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * touch_px + 1, 2 * touch_px + 1))
    touch = {k: set() for k in regions}
    for k, reg in regions.items():
        r0, r1, c0, c1 = reg['_box']
        r0, r1 = max(0, r0 - touch_px), min(H, r1 + touch_px)
        c0, c1 = max(0, c0 - touch_px), min(W, c1 + touch_px)
        crop = lab[r0:r1, c0:c1]
        grown = cv2.dilate((crop == reg['_v']).astype(np.uint8), tk) > 0
        for o in np.unique(crop[grown]):
            if o in v2k and v2k[o] != k:
                touch[k].add(v2k[o]); touch[v2k[o]].add(k)
    from skimage.color import rgb2lab, deltaE_ciede2000
    labs = [rgb2lab(np.array([[[int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]]]))[0, 0] for h in PALETTE]
    de = [[float(deltaE_ciede2000(labs[i], labs[j])) for j in range(COLOURS)] for i in range(COLOURS)]

    def penalty(k, c, colour):
        p = 0.0
        for n in touch[k]:
            if n in colour:
                p += 1e6 if colour[n] == c else max(0.0, CONTRAST - de[c][colour[n]]) ** 2
        for n in adj[k] - touch[k]:
            if colour.get(n) == c:
                p += 400.0
        return p

    colour = {k: given[k] for k in regions if k in given}
    kept = set(colour)
    while len(colour) < len(regions):
        k = max((k for k in regions if k not in colour),
                key=lambda k: (len({colour[n] for n in touch[k] | adj[k] if n in colour}), len(touch[k]), len(adj[k]), k))
        def nearest_same(c):
            return min((dist(k, o) for o, oc in colour.items() if oc == c), default=1e9)
        colour[k] = min(range(COLOURS), key=lambda c: (penalty(k, c, colour), -nearest_same(c), c))
    for _ in range(50):                       # one region at a time, while it helps
        changed = False
        for k in sorted(regions):
            if k in kept:
                continue
            cur = penalty(k, colour[k], colour)
            c = min(range(COLOURS), key=lambda c: (penalty(k, c, colour), c != colour[k], c))
            if c != colour[k] and penalty(k, c, colour) < cur - 1e-9:
                colour[k] = c; changed = True
        if not changed:
            break
    fresh = sorted(set(regions) - kept)
    print(f'  colours: {len(kept)} kept, {len(fresh)} chosen now ' + ', '.join(f'{k}={colour[k]}' for k in fresh))
    pairs = sorted((de[colour[a]][colour[b]], a, b) for a in regions for b in touch[a] if a < b)
    print(f'  touching pairs: {len(pairs)}, weakest contrast ' +
          ', '.join(f'{a}/{b} {d:.0f}' for d, a, b in pairs[:4]))
    same = [(a, b) for a in regions for b in adj[a] if a < b and colour[a] == colour[b]]
    print(f'  nearest-area neighbours sharing a colour: {len(same)} {same[:6]}')
    closest = min(((dist(a, b), a, b) for a in regions for b in regions if a < b and colour[a] == colour[b]),
                  default=None)
    if closest:
        print(f'  closest two regions in one colour: {closest[1]} / {closest[2]}, {closest[0]:.0f} km')

    # 6. Check: a point inside every paid sheet, given its region by the app's rule (first sheet in key
    # order holding it), must be inside that region's outline - catches dropped islands and order slips.
    def inside_rings(px, py, rings):
        n = 0
        for flat in rings:
            xs_, ys_ = np.array(flat[0::2]) / 1e5, np.array(flat[1::2]) / 1e5
            x2, y2 = np.roll(xs_, 1), np.roll(ys_, 1)
            cross = ((ys_ > py) != (y2 > py)) & (px < (x2 - xs_) * (py - ys_) / np.where(y2 == ys_, 1e-12, y2 - ys_) + xs_)
            n += int(cross.sum())
        return n % 2 == 1
    def in_ring(pt, ring):                    # ring: [(lng, lat)], ray casting
        xs_, ys_ = ring[:, 0], ring[:, 1]
        x2, y2 = np.roll(xs_, 1), np.roll(ys_, 1)
        cross = ((ys_ > pt[1]) != (y2 > pt[1])) &             (pt[0] < (x2 - xs_) * (pt[1] - ys_) / np.where(y2 == ys_, 1e-12, y2 - ys_) + xs_)
        return int(cross.sum()) % 2 == 1
    def m2(rings):                            # a sheet's area, Mercator m2 (shoelace, rings summed)
        return sum(abs(sum(x0_ * y1_ - x1_ * y0_ for (x0_, y0_), (x1_, y1_) in zip(r, r[1:] + r[:1]))) / 2 for r in rings)
    ll_sheets = [(rk, [np.array([unmerc(x, y) for x, y in r]) for r in rings], m2(rings)) for _, rk, rings, _ in sheets]
    tiny = MIN_AREA * CELL * CELL             # a sheet smaller than the smallest island kept cannot show on its own
    misses = []
    for rk, rings, _ in ll_sheets:
        if not rk:
            continue
        ring = rings[0]
        lo, hi = ring.min(axis=0), ring.max(axis=0)
        pt = next(((lo[0] + (hi[0] - lo[0]) * (j + .5) / 9, lo[1] + (hi[1] - lo[1]) * (i + .5) / 9)
                   for i in range(9) for j in range(9)
                   if in_ring((lo[0] + (hi[0] - lo[0]) * (j + .5) / 9, lo[1] + (hi[1] - lo[1]) * (i + .5) / 9), ring)),
                  None)
        if not pt:
            continue
        hit = next(((k2, a2) for k2, rs, a2 in ll_sheets if any(in_ring(pt, r) for r in rs)), (None, 0))
        owner = hit[0]
        if hit[1] < tiny:                     # e.g. TTC Kamothe MIDC, 80 x 95 m inside Panvel (web rule)
            continue
        if owner and owner in regions and not inside_rings(pt[0], pt[1], regions[owner]['r']):
            # Within ~2 cells of the line is the smoothing's normal error; further out is a lost piece.
            edge = min(LineString(np.array(r).reshape(-1, 2) / 1e5).distance(Point(pt)) for r in regions[owner]['r'])
            if edge * 111e3 > 2 * CELL:
                misses.append((owner, round(pt[1], 4), round(pt[0], 4), f'{edge * 111e3:.0f} m'))
    print(f'  check: {len(misses)} sheet points more than {2 * CELL:.0f} m outside their region outline' + (f' {misses[:8]}' if misses else ''))

    removed = sorted(set(((prev or {}).get('regions') or {})) - set(regions))
    problems = []
    if not regions:
        problems.append('no regions at all (d1.bin unreadable?)')
    if misses:
        problems.append(f'{len(misses)} sheet points outside their region outline {misses[:8]}')
    if removed and not a.allow_removed:
        problems.append(f'regions in the previous file but not now: {removed} (--allow-removed if retired)')
    if problems:
        for p in problems:
            print('PROBLEM:', p)
        if a.strict:
            print(f'NOT written: {out} keeps the previous build')
            sys.exit(2)

    doc = {'v': 1, 'cell': CELL, 'sheets': len(sheets), 'input': input_hash,
           'regions': {k: {'c': colour[k], 'r': regions[k]['r']} for k in sorted(regions)}}
    text = json.dumps(doc, separators=(',', ':'))
    old_text = open(out, encoding='utf-8').read() if os.path.exists(out) else None
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    tmp = out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        fh.write(text)
    os.replace(tmp, out)
    pts = sum(len(r) // 2 for k in regions for r in regions[k]['r'])
    added = sorted(set(regions) - set(((prev or {}).get('regions') or {})))
    print(f'{len(regions)} regions (new: {added or "none"}), {pts} points, {os.path.getsize(out) / 1024:.0f} KB'
          f' -> {out}  ({time.time() - t0:.1f}s)')
    set_output(text != old_text)
    for k in sorted(regions, key=lambda k: -len(adj[k]))[:8]:
        print(f'  {k:32s} colour {colour[k]}  neighbours {sorted(adj[k])}')


if __name__ == '__main__':
    main()

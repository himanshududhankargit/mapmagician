/* maps1-locks.js — locked regions: smooth coloured outlines with a quiet "Click to unlock" label (staging;
   loaded by maps1-app.js once the plans are in, as maps1-support.js / maps1-annotations.js are loaded on
   demand).

   The iPhone app's look (PlanLocks.swift + RegionOutlines.swift, TestFlight 26) brought to the website. Owner
   2026-12-05: "can we draw a smooth joining polygon let it be approximate but adjoining regions should joing
   properly and display the click to unlock diagonally on the region", "i need the lock to be less intrusive
   than conveying pay me", "different regions should have different colour and when zoomed in the text should
   fit propertly within the view and when clocked unlock region", "Try to fit within the bounds ... still don't
   go outside the region. So it will get small as zoom out", "Let the LABLE sharing with region. Coolour can
   repeat but adjacent should have contrast, hatch the region that's fine, for pmrda we can have small lables
   within view and region", then "lets try this on the website maps1". It replaces the round lock signs.

   Outlines: data/region-outlines.json, made from d1 by the iPhone project's scripts/region_outlines.py --web
   (the website's own overlap rule, the smallest sheet wins as in findDpEntryAtPoint; each region's colour
   as in the app's copy, regions that touch in contrasting colours). Rebuild it when d1 gets a new paid region
   or a region's sheets change: a region missing from it shows neither outline nor label (the plan, the
   paywall and the Unlock button work as before). Drawn up to zoom 14 as canvas tiles in the overlay pane,
   always above the plan tiles: inside each locked region a band of its colour along the edge, a thin dark
   line on the edge, and a faint "/" hatch (?lockhatch=0: none, to compare).

   Label: the region's name, then a padlock and "Click to unlock" ("Tap" on a touch screen), in the region's
   colour with a dark halo; diagonal (rising unless the part clearly falls; flat only when that fits a quarter
   bigger); always WHOLLY inside the region's part in view and inside the bars and the button column, 18 px
   down to 3 px as the region gets small on screen, none below 3 px (small towns far out show only their
   outline); one per region, on the part taking the biggest, nearest the middle; but a region covering 15 % or
   more of the view (PMRDA round an owned Pune, or seen from inside) gets small 12 px labels spread over it, on
   a 240 × 200 px staggered grid fixed to the map (wider on a big screen: about eight to a view). A label that would cover another is left out (biggest
   first). Clicking a label opens that region's Unlock dialog, and so does a click anywhere inside the region's
   drawn outline (owner 2026-12-06: "make it open on tapping the region polygon so they can just tap inside and
   pay"; the iPhone does the same), with a pointer cursor over it on a desktop: zoom 14 and out only (where the
   outline is drawn), not while Measure or an Annotate tool holds the map, not on a click that only closes a
   selected measurement, and a double click still just zooms (the dialog waits 300 ms for it).

   Hidden while Download Map frames (body.dlmap-capturing; the export draws its own canvas from the plan tiles,
   so neither can reach the file), with the plan layer off or old maps shown, before this visitor's purchases
   are known (no flash over owned regions), and in embed / demo pages. Labels let clicks through while Measure
   or an Annotate tool is in use. ?lockdebug=1 logs the work to the console. */
(function () {
    'use strict';

    // Yellow, cyan, orange, white, pink, lavender, blue: RegionOutlines.rgb on the iPhone, the same order (the
    // file's colour numbers). Light and bright for satellite and the plans' zone colours; none is green, which
    // means owned.
    var RGB = ['#FFEA00', '#00E5FF', '#FF9100', '#FFFFFF', '#FF4081', '#B388FF', '#448AFF'];
    var MAX_ZOOM = 14;                   // outlines are ~100 m accurate: from 15 the plan shows the edge
    // Kept clear: the search bar and tool chips (top), the button column (right), the status bar (bottom).
    var INSET = { top: 96, right: 64, bottom: 56, left: 16 };
    var SIZES = [18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5.5, 5, 4.5, 4, 3.5, 3];
    // Spread labels: 12 px on a 240 × 200 px staggered grid (the iPhone's), widened on a big screen so a
    // view holds about eight (a 1400 px window had 21 round an owned Pune: too busy).
    var SPREAD_SIZE = 12, SPREAD_DX = 240, SPREAD_DY = 200, SPREAD_SHARE = 0.15, SPREAD_MAX = 8;
    var REF = 20;                        // labels are laid out at 20 px and scaled (no tiny font sizes)
    var FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    // Material "lock" (24 × 24): the body spans x 4–20, y 1–22.
    var LOCK_PATH = 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM12 17c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z';
    var HATCH = !/[?&]lockhatch=0/.test(location.search);
    var DEBUG = /[?&]lockdebug=1/.test(location.search);

    var outlines = null;                 // key → { key, c, rings: [Float64Array x,y world 0..1], boxes, box }
    var loading = false;
    var locked = [];                     // [{ key, district, outline, name }], by key
    var lockedKeys = '';
    var layer = null;                    // the outline tiles (OverlayView)
    var markers = [];
    var icons = {};
    var variantCache = {};
    // How much bigger than SIZES the labels are drawn (owner 2026-12-06: "on pc check my browser its almost
    // good but can be 10% larger"; "about 20% larger on small screen"): 1.1 in a window 600 px or more both
    // ways (a computer, a tablet), 1.2 on a phone. Every size grows, the spread labels' 12 and their grid with
    // them, so the name stays above "Click / Tap to unlock" and a label that has to fit a small region still
    // shrinks to fit. The iPhone and Android apps: 1.5 on a big screen, 1.2 on a phone.
    var labelScale = 1.2;
    function sizeFactor(w, h) { return Math.min(w, h) >= 600 ? 1.1 : 1.2; }
    var generation = 0, lastSig = '', clickable = true;
    var shownLabels = [];                // what refresh() last put up: { key, x, y, size, angle } (container px)

    function log() { if (DEBUG) console.log.apply(console, ['[locks]'].concat([].slice.call(arguments))); }

    function onMap() { return typeof map !== 'undefined' && map && map.getDiv; }

    function ready() {
        if (!onMap() || !outlines) return false;
        if (typeof isEmbedMode !== 'undefined' && isEmbedMode) return false;
        if (typeof isDemoMode !== 'undefined' && isDemoMode) return false;
        if (typeof _entitlementsKnown !== 'undefined' && !_entitlementsKnown) return false;
        if (typeof isDPLayerVisible !== 'undefined' && !isDPLayerVisible) return false;
        if (typeof isShowingOldMaps !== 'undefined' && isShowingOldMaps) return false;
        if (!dpLayerData || !dpLayerData.length || typeof menuDataLoaded === 'undefined' || !menuDataLoaded) return false;
        if (document.body.classList.contains('dlmap-capturing')) return false;
        return true;
    }

    // Measure or an Annotate tool holds the map: the labels let clicks through.
    function busy() {
        try {
            if (typeof measureMode !== 'undefined' && measureMode) return true;
            if (window.mmAnnotations && typeof window.mmAnnotations.busyTool === 'function' &&
                window.mmAnnotations.busyTool()) return true;
        } catch (e) {}
        return false;
    }

    // ---- Web Mercator: x, y in 0..1 over the whole world, y down ----------------------------------------
    function world(lat, lng) {
        var s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
        return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
    }

    function latLngOf(x, y) {
        var lat = (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) * 180 / Math.PI;
        return new google.maps.LatLng(lat, x * 360 - 180);
    }

    function disjoint(b, x0, y0, x1, y1) { return b.x1 < x0 || b.x0 > x1 || b.y1 < y0 || b.y0 > y1; }

    // ---- the outline file ------------------------------------------------------------------------------
    function load() {
        if (outlines || loading) return;
        loading = true;
        var v = typeof APP_VERSION !== 'undefined' ? APP_VERSION : '';
        // dpplans.com is a separate build without data/: fetch from mapmagician.in there (it allows any
        // origin), the same switch as LAYER_JSON_BASE in the app.
        var base = (typeof ON_DPPLANS !== 'undefined' && ON_DPPLANS) ? 'https://www.mapmagician.in/' : '';
        fetch(base + 'data/region-outlines.json?v=' + v)
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(function (doc) {
                var t0 = performance.now(), out = {}, points = 0;
                Object.keys(doc.regions || {}).forEach(function (key) {
                    var o = doc.regions[key], rings = [], boxes = [];
                    var box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
                    (o.r || []).forEach(function (flat) {
                        var n = flat.length >> 1;
                        if (n < 3) return;
                        var pts = new Float64Array(n * 2);
                        var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
                        for (var i = 0; i < n; i++) {
                            var p = world(flat[2 * i + 1] / 1e5, flat[2 * i] / 1e5);
                            pts[2 * i] = p.x; pts[2 * i + 1] = p.y;
                            if (p.x < b.x0) b.x0 = p.x; if (p.x > b.x1) b.x1 = p.x;
                            if (p.y < b.y0) b.y0 = p.y; if (p.y > b.y1) b.y1 = p.y;
                        }
                        points += n;
                        rings.push(pts); boxes.push(b);
                        box.x0 = Math.min(box.x0, b.x0); box.y0 = Math.min(box.y0, b.y0);
                        box.x1 = Math.max(box.x1, b.x1); box.y1 = Math.max(box.y1, b.y1);
                    });
                    if (rings.length) out[key] = { key: key, c: (o.c | 0) % RGB.length, rings: rings, boxes: boxes, box: box };
                });
                outlines = out;
                log(Object.keys(out).length + ' outlines, ' + points + ' points, ' + Math.round(performance.now() - t0) + ' ms');
                lastSig = '';
                tick();
            })
            .catch(function (e) {
                loading = false;
                console.warn('[locks] region outlines not loaded', e);
            });
    }

    // Each outlined region this visitor does not own, with its menu entry (for the dialog and the name).
    function computeLocked() {
        var list = [];
        Object.keys(outlines).sort().forEach(function (key) {
            var d = findDistrictByPurchaseId(key);
            if (!d || !d.productPurchaseID || hasPurchase(d.productPurchaseID)) return;
            var name = String(d.districtName || key).split(' (')[0].trim();
            list.push({ key: key, district: d, outline: outlines[key], name: name });
        });
        return list;
    }

    // ---- the outline tiles -------------------------------------------------------------------------------
    function rgba(hex, a) {
        return 'rgba(' + parseInt(hex.substr(1, 2), 16) + ',' + parseInt(hex.substr(3, 2), 16) + ',' +
               parseInt(hex.substr(5, 2), 16) + ',' + a + ')';
    }

    // One 256 px tile at `s` canvas pixels per px, as RegionOutlineLayer.tileFor on the iPhone: per region
    // that reaches it, clipped to the region (even-odd), the hatch, then the band (a stroke twice as wide
    // keeps its inner half), then the dark edge line over it. Null when nothing is in it.
    function renderTile(x, y, z, regions, s) {
        var n = Math.pow(2, z), size = Math.round(256 * s), k = size * n;
        var x0 = x / n, y0 = y / n, x1 = (x + 1) / n, y1 = (y + 1) / n;
        var band = 3 * s, edge = 1 * s, m = (band + edge) / k;
        var hits = regions.filter(function (r) { return !disjoint(r.box, x0 - m, y0 - m, x1 + m, y1 + m); });
        if (!hits.length) return null;
        var canvas = null, ctx = null;
        hits.forEach(function (r) {
            var path = new Path2D(), any = false;
            r.rings.forEach(function (pts, ri) {
                if (disjoint(r.boxes[ri], x0 - m, y0 - m, x1 + m, y1 + m)) return;
                path.moveTo((pts[0] - x0) * k, (pts[1] - y0) * k);
                for (var i = 2; i < pts.length; i += 2) path.lineTo((pts[i] - x0) * k, (pts[i + 1] - y0) * k);
                path.closePath();
                any = true;
            });
            if (!any) return;
            if (!canvas) {
                canvas = document.createElement('canvas');
                canvas.width = size; canvas.height = size;
                canvas.style.position = 'absolute';
                canvas.style.pointerEvents = 'none';
                ctx = canvas.getContext('2d');
            }
            var col = RGB[r.c];
            ctx.save();
            ctx.clip(path, 'evenodd');
            if (HATCH) {
                // "/" lines X + Y = m·gap in this zoom's whole-world pixels, so they run on across tiles.
                var gap = 12 * s, base = (x + y) * size, l = gap - (base % gap);
                ctx.beginPath();
                while (l < 2 * size + gap) {
                    ctx.moveTo(l + gap, -gap);
                    ctx.lineTo(-gap, l + gap);
                    l += gap;
                }
                ctx.strokeStyle = rgba(col, 0.26);
                ctx.lineWidth = s;
                ctx.stroke();
            }
            ctx.strokeStyle = rgba(col, 0.9);
            ctx.lineWidth = 2 * band;
            ctx.lineJoin = 'round';
            ctx.stroke(path);
            ctx.restore();
            ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.lineWidth = edge;
            ctx.lineJoin = 'round';
            ctx.stroke(path);
        });
        return canvas;
    }

    // The tiles live in the overlay pane (above every plan tile layer, which the map keeps adding as it
    // moves). Each draw places them through the map's own projection, so they follow a zoom animation too
    // (see VillageBoundaryOverlayClass: a cached world → screen shift drifts while the pane is scaled).
    function makeLayer() {
        var L = function () {
            this.div = null;
            this.cache = new Map();          // 'z/x/y' → canvas or null, oldest first
            this.regions = [];
            this.scale = Math.min(2, window.devicePixelRatio || 1);
        };
        L.prototype = Object.create(google.maps.OverlayView.prototype);
        L.prototype.constructor = L;
        L.prototype.onAdd = function () {
            var d = document.createElement('div');
            d.style.position = 'absolute';
            d.style.left = '0'; d.style.top = '0';
            d.style.pointerEvents = 'none';
            this.div = d;
            this.getPanes().overlayLayer.appendChild(d);
        };
        // A dropped tile's canvas is emptied at once (width 0): Safari counts every canvas against one
        // memory budget and frees a detached one only slowly.
        L.prototype.dropAll = function () {
            this.cache.forEach(function (cv) { if (cv) { if (cv.parentNode) cv.parentNode.removeChild(cv); cv.width = 0; cv.height = 0; } });
            this.cache.clear();
        };
        L.prototype.onRemove = function () {
            this.dropAll();
            if (this.div && this.div.parentNode) this.div.parentNode.removeChild(this.div);
            this.div = null;
        };
        L.prototype.setRegions = function (list) {
            this.regions = list;
            this.dropAll();
            this.draw();
        };
        L.prototype.draw = function () {
            if (!this.div) return;
            var proj = this.getProjection(), m = this.getMap();
            if (!proj || !m) return;
            var z = Math.round(m.getZoom()), b = m.getBounds(), shown = new Set(), need = new Set(), drawn = 0, t0 = performance.now();
            if (z <= MAX_ZOOM && b && this.regions.length) {
                var n = Math.pow(2, z), ne = b.getNorthEast(), sw = b.getSouthWest();
                var a = world(ne.lat(), sw.lng()), c = world(sw.lat(), ne.lng());
                var tx0 = Math.max(0, Math.floor(a.x * n) - 1), tx1 = Math.min(n - 1, Math.floor(c.x * n) + 1);
                var ty0 = Math.max(0, Math.floor(a.y * n) - 1), ty1 = Math.min(n - 1, Math.floor(c.y * n) + 1);
                if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 600) {
                    for (var ty = ty0; ty <= ty1; ty++) {
                        for (var tx = tx0; tx <= tx1; tx++) {
                            var id = z + '/' + tx + '/' + ty, cv = this.cache.get(id);
                            need.add(id);
                            if (cv === undefined) { cv = renderTile(tx, ty, z, this.regions, this.scale); drawn++; }
                            else this.cache.delete(id);
                            this.cache.set(id, cv);                       // newest last
                            if (!cv) continue;
                            var p = proj.fromLatLngToDivPixel(latLngOf(tx / n, ty / n));
                            var q = proj.fromLatLngToDivPixel(latLngOf((tx + 1) / n, (ty + 1) / n));
                            cv.style.left = p.x + 'px'; cv.style.top = p.y + 'px';
                            cv.style.width = (q.x - p.x) + 'px'; cv.style.height = (q.y - p.y) + 'px';
                            if (cv.parentNode !== this.div) this.div.appendChild(cv);
                            shown.add(cv);
                        }
                    }
                }
            }
            var kids = this.div.children;
            for (var i = kids.length - 1; i >= 0; i--) if (!shown.has(kids[i])) this.div.removeChild(kids[i]);
            // Keep the tiles of this view and the last 16 others (empty ones cost nothing) for panning back.
            var it = this.cache.keys();
            while (this.cache.size > need.size + 16) {
                var k = it.next().value;
                if (k === undefined) break;
                if (need.has(k)) continue;
                var old = this.cache.get(k);
                this.cache.delete(k);
                if (old) { old.width = 0; old.height = 0; }
            }
            if (drawn && DEBUG) log('tiles z' + z + ': ' + drawn + ' drawn, ' + shown.size + ' shown, ' + Math.round(performance.now() - t0) + ' ms');
        };
        return new L();
    }

    function showLayer(on) {
        if (!layer) {
            if (!on) return;
            layer = makeLayer();
        }
        if (on && layer.getMap() !== map) layer.setMap(map);
        if (!on && layer.getMap()) layer.setMap(null);
    }

    // ---- label sizes and picture -----------------------------------------------------------------------
    function halo(s) { return Math.min(2.5, Math.max(0.4, s * 0.19)); }
    function margin(s) { return Math.min(4, Math.max(0.5, s * 0.25)); }

    // "Click to unlock" wherever a mouse or trackpad is at hand (a PC, a touch-screen laptop, an iPad with a
    // trackpad), "Tap to unlock" on a touch-only phone or tablet (owner 2026-12-06: "should be click to unlock if
    // it's on pc or using mouse"). The primary pointer alone said "Tap" on a touch-screen laptop. Re-drawn when
    // a mouse is plugged in or out (mouseQuery change, in start()).
    var mouseQuery = window.matchMedia ? window.matchMedia('(any-pointer: fine)') : null;
    function action() {
        return !mouseQuery || mouseQuery.matches ? 'Click to unlock' : 'Tap to unlock';
    }

    var measureCtx = null;
    function textWidth(text, weight, px) {
        if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
        measureCtx.font = weight + ' ' + px + 'px ' + FAMILY;
        return measureCtx.measureText(text).width;
    }

    // The block at REF px: the name line (semibold) and the action line (padlock + medium text, 72 %).
    function layout(name) {
        var s2 = REF * 0.72, lockH = s2 * 0.85, lockW = lockH * 16 / 21, act = action();
        var wa = textWidth(act, 500, s2);
        return { w1: textWidth(name, 600, REF), w2: lockW + 0.22 * s2 + wa, s2: s2, lockH: lockH, lockW: lockW, action: act };
    }

    // Every size, biggest first: width × height of the whole block, halo included, unrotated.
    function variants(name) {
        if (variantCache[name]) return variantCache[name];
        var L = layout(name);
        var list = SIZES.map(function (s) {
            s *= labelScale;
            var k = s / REF, h = halo(s);
            return { size: s, width: Math.ceil(Math.max(L.w1, L.w2) * k + 2 * h),
                     height: Math.ceil((1.2 * REF + 1.2 * L.s2) * k + 2 * h) };
        });
        variantCache[name] = list;
        return list;
    }

    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // The label turned by `angle` (radians, clockwise), as an SVG: text in the region's colour over a dark
    // round-joined stroke (the halo). Returns the icon and its click outline (the turned block).
    function icon(name, colour, v, angle) {
        var deg = Math.round(angle * 180 / Math.PI);
        var id = name + '|' + colour + '|' + v.size + '|' + deg;
        if (icons[id]) return icons[id];
        var a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        var W = Math.ceil(Math.abs(v.width * ca) + Math.abs(v.height * sa)) + 2;
        var H = Math.ceil(Math.abs(v.width * sa) + Math.abs(v.height * ca)) + 2;
        var L = layout(name), k = v.size / REF;
        var bh = v.height / k, hr = halo(v.size) / k;
        var y1 = -bh / 2 + hr + 0.6 * REF, y2 = -bh / 2 + hr + 1.2 * REF + 0.6 * L.s2;
        var lx = -L.w2 / 2, ink = RGB[colour], dark = 'rgba(0,0,0,0.72)';
        var ls = L.lockH / 21;
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
            '<g transform="translate(' + (W / 2) + ' ' + (H / 2) + ') rotate(' + deg + ') scale(' + k.toFixed(4) + ')" ' +
            'font-family="' + FAMILY.replace(/'/g, '') + '" fill="' + ink + '" stroke="' + dark + '" ' +
            'stroke-linejoin="round" paint-order="stroke">' +
            '<text x="0" y="' + y1.toFixed(2) + '" text-anchor="middle" dominant-baseline="central" font-size="' + REF +
            '" font-weight="600" stroke-width="' + (2 * hr).toFixed(2) + '">' + esc(name) + '</text>' +
            '<g transform="translate(' + lx.toFixed(2) + ' ' + (y2 - L.lockH / 2 - 0.06 * L.s2).toFixed(2) + ') scale(' + ls.toFixed(4) + ') translate(-4 -1)">' +
            '<path d="' + LOCK_PATH + '" stroke-width="' + (2 * hr / ls).toFixed(2) + '"/></g>' +
            '<text x="' + (lx + L.lockW + 0.22 * L.s2).toFixed(2) + '" y="' + y2.toFixed(2) + '" dominant-baseline="central" ' +
            'font-size="' + L.s2.toFixed(2) + '" font-weight="500" stroke-width="' + (2 * hr).toFixed(2) + '">' + esc(L.action) + '</text>' +
            '</g></svg>';
        var shape = corners({ x: W / 2, y: H / 2 }, v.width, v.height, a)
            .reduce(function (o, p) { o.push(Math.round(p.x), Math.round(p.y)); return o; }, []);
        icons[id] = { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg), w: W, h: H, shape: shape };
        return icons[id];
    }

    // ---- where labels go (LockLabel.place on the iPhone) -------------------------------------------------
    // regions: [{ key, rings: [Float64Array screen x,y], variants }]; area: the clear part of the view;
    // anchor: the view's top-left in this zoom's whole-world px (the spread labels' grid is fixed to the map).
    function place(regions, area, anchor) {
        var middle = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
        var found = [];
        regions.forEach(function (region) {
            var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            region.rings.forEach(function (r) {
                for (var i = 0; i < r.length; i += 2) {
                    if (r[i] < minX) minX = r[i]; if (r[i] > maxX) maxX = r[i];
                    if (r[i + 1] < minY) minY = r[i + 1]; if (r[i + 1] > maxY) maxY = r[i + 1];
                }
            });
            var sx0 = Math.max(minX, area.x), sy0 = Math.max(minY, area.y);
            var sx1 = Math.min(maxX, area.x + area.w), sy1 = Math.min(maxY, area.y + area.h);
            if (sx1 - sx0 < 4 || sy1 - sy0 < 4) return;
            var sub = { x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0 };
            var cell = Math.min(4, Math.max(1, Math.sqrt(sub.w * sub.h / 5000)));
            var gw = Math.ceil(sub.w / cell), gh = Math.ceil(sub.h / cell);
            var inside = raster(region.rings, sub, cell, gw, gh);
            var cc = components(inside, gw, gh);
            if (!cc.comps.length) return;
            var depth = chamfer(inside, gw, gh);
            var covered = 0;
            cc.comps.forEach(function (c) { covered += c.cells.length; });
            covered *= cell * cell;
            var vi = -1;
            for (var i = 0; i < region.variants.length; i++) if (region.variants[i].size <= SPREAD_SIZE * labelScale + 0.01) { vi = i; break; }
            if (covered >= SPREAD_SHARE * area.w * area.h && vi >= 0) {
                var spread = spreadOut(region, vi, sub, cell, gw, gh, cc.labels, depth, anchor, area);
                log('spread ' + region.key + ' covers ' + Math.round(covered / (area.w * area.h) * 100) + ' % of the view, ' + spread.length + ' labels');
                if (spread.length >= 2) {
                    spread.forEach(function (p) { found.push({ p: p, rank: region.variants[vi].size }); });
                    return;
                }
            }
            // Its biggest parts (up to six): the one taking the biggest label wins, ties to the bigger part.
            var best = null;
            cc.comps.slice(0, 6).forEach(function (comp) {
                var grid = { sub: sub, cell: cell, gw: gw, gh: gh, labels: cc.labels, id: comp.id, depth: depth };
                var p = fit(region, comp, grid, middle);
                if (p && (!best || region.variants[p.variant].size > best.size)) best = { p: p, size: region.variants[p.variant].size };
            });
            if (best) found.push({ p: best.p, rank: best.size });
        });
        found.sort(function (a, b) { return b.rank - a.rank; });
        var taken = [], out = [];
        found.forEach(function (f) {
            var p = f.p, v = p.region.variants[p.variant];
            var box = corners(p, v.width + 2, v.height + 2, p.angle);
            for (var i = 0; i < taken.length; i++) if (overlaps(taken[i], box)) return;
            taken.push(box);
            out.push(p);
        });
        return out;
    }

    // Offsets tried round a grid spot, nearest first: rings of 8 at 20, 40, 60 and 80 px.
    var NUDGES = (function () {
        var out = [[0, 0]];
        [20, 40, 60, 80].forEach(function (r) {
            for (var k = 0; k < 8; k++) out.push([r * Math.cos(k * Math.PI / 4), r * Math.sin(k * Math.PI / 4)]);
        });
        return out;
    })();

    // Small labels on a staggered grid fixed to the map, each on its spot or the nearest place round it
    // where it lies wholly inside the region (rising diagonal first).
    function spreadOut(region, vi, sub, cell, gw, gh, labels, depth, anchor, area) {
        var v = region.variants[vi];
        var grow = Math.max(1, Math.sqrt(area.w * area.h / (SPREAD_MAX * SPREAD_DX * SPREAD_DY)));
        var DX = SPREAD_DX * grow * labelScale, DY = SPREAD_DY * grow * labelScale;
        var w = v.width + 2 * margin(v.size), h = v.height + 2 * margin(v.size);
        var angles = [-30, -22, -38, 30, 22, 38].map(function (d) { return d * Math.PI / 180; });
        var out = [];
        var r0 = Math.floor((sub.y + anchor.y) / DY), r1 = Math.ceil((sub.y + sub.h + anchor.y) / DY);
        for (var r = r0; r <= r1; r++) {
            var y = r * DY - anchor.y;
            var shift = ((r % 2) + 2) % 2 === 0 ? 0 : DX / 2;
            var c0 = Math.floor((sub.x + anchor.x - shift) / DX), c1 = Math.ceil((sub.x + sub.w + anchor.x - shift) / DX);
            for (var c = c0; c <= c1; c++) {
                var sx = c * DX + shift - anchor.x;
                for (var t = 0; t < NUDGES.length; t++) {
                    var px = sx + NUDGES[t][0], py = y + NUDGES[t][1];
                    var gx = Math.floor((px - sub.x) / cell), gy = Math.floor((py - sub.y) / cell);
                    if (gx < 0 || gy < 0 || gx >= gw || gy >= gh || labels[gy * gw + gx] === 0) continue;
                    var grid = { sub: sub, cell: cell, gw: gw, gh: gh, labels: labels, id: labels[gy * gw + gx], depth: depth };
                    var found = -1;
                    for (var ai = 0; ai < angles.length; ai++) if (boxInside(px, py, w, h, angles[ai], grid)) { found = ai; break; }
                    if (found >= 0) {
                        out.push({ region: region, x: px, y: py, angle: angles[found], variant: vi });
                        break;
                    }
                }
            }
        }
        return out;
    }

    function inGrid(g, x, y) {
        var gx = Math.floor((x - g.sub.x) / g.cell), gy = Math.floor((y - g.sub.y) / g.cell);
        if (gx < 0 || gy < 0 || gx >= g.gw || gy >= g.gh) return false;
        return g.labels[gy * g.gw + gx] === g.id;
    }

    function centreOf(g, i) {
        return { x: g.sub.x + ((i % g.gw) + 0.5) * g.cell, y: g.sub.y + (Math.floor(i / g.gw) + 0.5) * g.cell };
    }

    // The biggest label that fits wholly inside the part, diagonal (±22–38°, along the part's long side), or
    // flat when that fits a quarter bigger; of the spots for that size, the one nearest the view's middle.
    function fit(region, comp, g, middle) {
        var cells = comp.cells, n = cells.length, sx = 0, sy = 0, i, c;
        for (i = 0; i < n; i++) { c = centreOf(g, cells[i]); sx += c.x; sy += c.y; }
        var mx = sx / n, my = sy / n, cxx = 0, cyy = 0, cxy = 0;
        for (i = 0; i < n; i++) {
            c = centreOf(g, cells[i]);
            cxx += (c.x - mx) * (c.x - mx); cyy += (c.y - my) * (c.y - my); cxy += (c.x - mx) * (c.y - my);
        }
        var axis = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
        var spread = Math.sqrt(Math.max(0, (cxx - cyy) * (cxx - cyy) + 4 * cxy * cxy));
        var long = (cxx + cyy + spread) / Math.max(1e-6, cxx + cyy - spread);
        var sign = axis > 15 * Math.PI / 180 && long > 1.8 ? 1 : -1;
        var diagonal = [30, 22, 38, -30, -22, -38].map(function (d) { return sign * d * Math.PI / 180; });

        // Candidate centres: the deepest cells, spread out (up to 40 px apart, at most 40).
        var spacing = Math.min(40, Math.max(2 * g.cell, Math.sqrt(n) * g.cell / 6));
        var sorted = Array.prototype.slice.call(cells).sort(function (a, b) { return g.depth[b] - g.depth[a]; });
        var cand = [];
        for (i = 0; i < sorted.length && cand.length < 40; i++) {
            c = centreOf(g, sorted[i]);
            var near = false;
            for (var j = 0; j < cand.length; j++) if (Math.hypot(cand[j].x - c.x, cand[j].y - c.y) < spacing) { near = true; break; }
            if (!near) cand.push({ x: c.x, y: c.y, depth: g.depth[sorted[i]] / 3 * g.cell });
        }
        function search(angles, atLeast) {
            for (var vi = 0; vi < region.variants.length; vi++) {
                var v = region.variants[vi];
                if (v.size < atLeast) break;
                var w = v.width + 2 * margin(v.size), h = v.height + 2 * margin(v.size), best = null;
                for (var ci = 0; ci < cand.length; ci++) {
                    var p = cand[ci];
                    if (p.depth < h / 2 - g.cell) break;                 // deepest first: none deeper
                    var d = Math.hypot(p.x - middle.x, p.y - middle.y);
                    if (best && d >= best.d) continue;
                    for (var ai = 0; ai < angles.length; ai++) {
                        if (boxInside(p.x, p.y, w, h, angles[ai], g)) { best = { x: p.x, y: p.y, a: angles[ai], d: d }; break; }
                    }
                }
                if (best) return { region: region, x: best.x, y: best.y, angle: best.a, variant: vi };
            }
            return null;
        }
        var slanted = search(diagonal, 0);
        var slantedSize = slanted ? region.variants[slanted.variant].size : 0;
        return search([0], slantedSize * 1.25 + 0.01) || slanted;
    }

    // Every point of the turned box (corners first, then a grid one cell apart) on the part.
    function boxInside(cx, cy, w, h, a, g) {
        var ux = Math.cos(a), uy = Math.sin(a);
        function ok(u, v) { return inGrid(g, cx + u * ux - v * uy, cy + u * uy + v * ux); }
        if (!ok(-w / 2, -h / 2) || !ok(w / 2, -h / 2) || !ok(w / 2, h / 2) || !ok(-w / 2, h / 2)) return false;
        var nu = Math.max(1, Math.ceil(w / g.cell)), nv = Math.max(1, Math.ceil(h / g.cell));
        for (var j = 0; j <= nv; j++) {
            var v = -h / 2 + h * j / nv;
            for (var i = 0; i <= nu; i++) if (!ok(-w / 2 + w * i / nu, v)) return false;
        }
        return true;
    }

    function corners(c, w, h, a) {
        var ux = Math.cos(a), uy = Math.sin(a);
        return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(function (q) {
            return { x: c.x + q[0] * ux - q[1] * uy, y: c.y + q[0] * uy + q[1] * ux };
        });
    }

    // Two convex quadrilaterals overlap (separating axis test).
    function overlaps(p, q) {
        var polys = [p, q];
        for (var k = 0; k < 2; k++) {
            var poly = polys[k];
            for (var i = 0; i < poly.length; i++) {
                var a = poly[i], b = poly[(i + 1) % poly.length], nx = -(b.y - a.y), ny = b.x - a.x;
                var pmin = Infinity, pmax = -Infinity, qmin = Infinity, qmax = -Infinity;
                p.forEach(function (t) { var d = t.x * nx + t.y * ny; if (d < pmin) pmin = d; if (d > pmax) pmax = d; });
                q.forEach(function (t) { var d = t.x * nx + t.y * ny; if (d < qmin) qmin = d; if (d > qmax) qmax = d; });
                if (pmax < qmin || qmax < pmin) return false;
            }
        }
        return true;
    }

    // ---- grid work ---------------------------------------------------------------------------------------
    var rasterCanvas = null, rasterCtx = null;
    // The region on a grid over `sub` (cell × cell px), filled even-odd: 1 inside.
    function raster(rings, sub, cell, gw, gh) {
        if (!rasterCanvas) {
            rasterCanvas = document.createElement('canvas');
            rasterCanvas.width = 64; rasterCanvas.height = 64;
        }
        if (rasterCanvas.width < gw || rasterCanvas.height < gh) {
            rasterCanvas.width = Math.max(rasterCanvas.width, gw);
            rasterCanvas.height = Math.max(rasterCanvas.height, gh);
            rasterCtx = null;
        }
        if (!rasterCtx) rasterCtx = rasterCanvas.getContext('2d', { willReadFrequently: true });
        var ctx = rasterCtx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, gw, gh);
        ctx.setTransform(1 / cell, 0, 0, 1 / cell, -sub.x / cell, -sub.y / cell);
        ctx.beginPath();
        rings.forEach(function (r) {
            if (r.length < 6) return;
            ctx.moveTo(r[0], r[1]);
            for (var i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]);
            ctx.closePath();
        });
        ctx.fillStyle = '#000';
        ctx.fill('evenodd');
        var data = ctx.getImageData(0, 0, gw, gh).data, inside = new Uint8Array(gw * gh);
        for (var i = 0; i < inside.length; i++) inside[i] = data[i * 4 + 3] > 127 ? 1 : 0;
        return inside;
    }

    // Joined-up parts (4-neighbour), biggest first; labels holds each cell's part id (0 = outside).
    function components(inside, gw, gh) {
        var labels = new Int32Array(gw * gh), comps = [], stack = new Int32Array(gw * gh);
        for (var start = 0; start < inside.length; start++) {
            if (!inside[start] || labels[start]) continue;
            var id = comps.length + 1, cells = [], top = 0;
            labels[start] = id;
            stack[top++] = start;
            while (top) {
                var i = stack[--top], x = i % gw, y = (i - x) / gw;
                cells.push(i);
                if (x > 0 && inside[i - 1] && !labels[i - 1]) { labels[i - 1] = id; stack[top++] = i - 1; }
                if (x < gw - 1 && inside[i + 1] && !labels[i + 1]) { labels[i + 1] = id; stack[top++] = i + 1; }
                if (y > 0 && inside[i - gw] && !labels[i - gw]) { labels[i - gw] = id; stack[top++] = i - gw; }
                if (y < gh - 1 && inside[i + gw] && !labels[i + gw]) { labels[i + gw] = id; stack[top++] = i + gw; }
            }
            comps.push({ id: id, cells: cells });
        }
        comps.sort(function (a, b) { return b.cells.length - a.cells.length; });
        return { labels: labels, comps: comps };
    }

    // Chamfer (3-4) distance of every inside cell to the nearest outside cell or the grid's edge, in thirds
    // of a cell.
    function chamfer(inside, gw, gh) {
        var d = new Int32Array(gw * gh), BIG = 1 << 28, x, y, i;
        for (i = 0; i < d.length; i++) d[i] = inside[i] ? BIG : 0;
        function at(x, y) { return (x < 0 || y < 0 || x >= gw || y >= gh) ? 0 : d[y * gw + x]; }
        for (y = 0; y < gh; y++) {
            for (x = 0; x < gw; x++) {
                i = y * gw + x;
                if (!d[i]) continue;
                d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
            }
        }
        for (y = gh - 1; y >= 0; y--) {
            for (x = gw - 1; x >= 0; x--) {
                i = y * gw + x;
                if (!d[i]) continue;
                d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
            }
        }
        return d;
    }

    // ---- the labels on the map ---------------------------------------------------------------------------
    function clearMarkers() {
        markers.forEach(function (m) { m.setMap(null); });
        markers = [];
        shownLabels = [];
    }

    function refresh() {
        var gen = ++generation;
        if (!ready()) { clearMarkers(); showLayer(false); return; }
        showLayer(locked.length > 0);
        if (!locked.length) { clearMarkers(); return; }
        var proj = layer && layer.getProjection();
        if (!proj) { setTimeout(function () { if (gen === generation) refresh(); }, 200); return; }
        var div = map.getDiv(), W = div.clientWidth, H = div.clientHeight;
        var area = { x: INSET.left, y: INSET.top, w: W - INSET.left - INSET.right, h: H - INSET.top - INSET.bottom };
        if (area.w < 60 || area.h < 60) { clearMarkers(); return; }
        var factor = sizeFactor(W, H);
        if (factor !== labelScale) { labelScale = factor; variantCache = {}; icons = {}; }   // new sizes
        var t0 = performance.now();
        var z = map.getZoom(), scale = 256 * Math.pow(2, z);
        var tl = proj.fromContainerPixelToLatLng(new google.maps.Point(0, 0));
        if (!tl) { clearMarkers(); return; }
        var o = world(tl.lat(), tl.lng()), ox = o.x * scale, oy = o.y * scale;
        var vx0 = ox / scale, vy0 = oy / scale, vx1 = (ox + W) / scale, vy1 = (oy + H) / scale;
        // Each locked region in view, its rings on screen by plain arithmetic (no per-point projection).
        var regions = [];
        locked.forEach(function (L) {
            var ol = L.outline;
            if (disjoint(ol.box, vx0, vy0, vx1, vy1)) return;
            var rings = [];
            ol.rings.forEach(function (pts, ri) {
                if (disjoint(ol.boxes[ri], vx0, vy0, vx1, vy1)) return;
                var s = new Float64Array(pts.length);
                for (var i = 0; i < pts.length; i += 2) { s[i] = pts[i] * scale - ox; s[i + 1] = pts[i + 1] * scale - oy; }
                rings.push(s);
            });
            if (rings.length) regions.push({ key: L.key, L: L, rings: rings, variants: variants(L.name) });
        });
        var placed = place(regions, area, { x: ox, y: oy });
        clearMarkers();
        shownLabels = placed.map(function (p) {
            return { key: p.region.key, x: Math.round(p.x), y: Math.round(p.y),
                     size: p.region.variants[p.variant].size, angle: Math.round(p.angle * 180 / Math.PI) };
        });
        clickable = !busy();
        placed.forEach(function (p) {
            var L = p.region.L, v = p.region.variants[p.variant];
            var ic = icon(L.name, L.outline.c, v, p.angle);
            var marker = new google.maps.Marker({
                position: proj.fromContainerPixelToLatLng(new google.maps.Point(p.x, p.y)),
                map: map,
                icon: { url: ic.url, size: new google.maps.Size(ic.w, ic.h),
                        scaledSize: new google.maps.Size(ic.w, ic.h),
                        anchor: new google.maps.Point(ic.w / 2, ic.h / 2) },
                shape: { type: 'poly', coords: ic.shape },
                title: 'Unlock ' + (L.district.districtName || L.name),
                zIndex: 900,                    // under the village markers (1000)
                clickable: clickable,
                cursor: 'pointer'
            });
            marker.addListener('click', function () {
                if (busy()) return;
                showZoomRestrictionDialog(L.district);
            });
            markers.push(marker);
        });
        log(regions.length + ' regions in view, ' + placed.length + ' labels (' +
            placed.map(function (p) { return p.region.key + ' ' + p.region.variants[p.variant].size + 'px'; }).join(', ') +
            '), ' + Math.round(performance.now() - t0) + ' ms');
    }

    // ---- clicking inside a locked region ------------------------------------------------------------------
    // The locked region whose drawn outline holds this point (even-odd over its rings, as drawn), or null.
    function regionAt(latLng) {
        if (!latLng || !ready() || !locked.length || !layer || !layer.getMap()) return null;
        if (Math.round(map.getZoom()) > MAX_ZOOM) return null;
        var p = world(latLng.lat(), latLng.lng());
        for (var i = 0; i < locked.length; i++) {
            var ol = locked[i].outline;
            if (disjoint(ol.box, p.x, p.y, p.x, p.y)) continue;
            var inside = false;
            for (var r = 0; r < ol.rings.length; r++) {
                if (disjoint(ol.boxes[r], p.x, p.y, p.x, p.y)) continue;
                var pts = ol.rings[r], n = pts.length >> 1;
                for (var a = 0, c = n - 1; a < n; c = a++) {
                    var xa = pts[2 * a], ya = pts[2 * a + 1], xc = pts[2 * c], yc = pts[2 * c + 1];
                    if ((ya > p.y) !== (yc > p.y) && p.x < (xc - xa) * (p.y - ya) / (yc - ya) + xa) inside = !inside;
                }
            }
            if (inside) return locked[i];
        }
        return null;
    }

    // A press that begins with a saved measurement selected (or its vertex handle up) is the click that
    // closes it (maps1-app.js clears it on the same click, before this sees it): no dialog on top.
    var closing = false;
    function notePress() {
        try {
            closing = (typeof selectedMeasureId !== 'undefined' && selectedMeasureId !== null) ||
                      (typeof activeVertexHandle !== 'undefined' && !!activeVertexHandle);
        } catch (e) { closing = false; }
    }

    var pendingOpen = null;
    function cancelOpen() { if (pendingOpen) { clearTimeout(pendingOpen); pendingOpen = null; } }

    function onMapClick(e) {
        cancelOpen();
        if (!e || !e.latLng || e.placeId || closing || busy()) return;   // a Google place keeps its own card
        var L = regionAt(e.latLng);
        if (!L) return;
        log('click inside ' + L.key);
        // A double click (zoom) sends a click first: wait for the second one, a zoom or a drag.
        pendingOpen = setTimeout(function () {
            pendingOpen = null;
            if (!busy()) showZoomRestrictionDialog(L.district);
        }, 300);
    }

    // Desktop: a pointer (hand) cursor over a locked region says it can be clicked. Left alone while a tool
    // holds the map (it sets its own crosshair).
    var handOn = false, hoverAt = null, hoverFrame = 0;
    function onMouseMove(e) {
        hoverAt = e && e.latLng;
        if (hoverFrame) return;
        hoverFrame = requestAnimationFrame(function () {
            hoverFrame = 0;
            if (busy()) { handOn = false; return; }
            var want = !!regionAt(hoverAt);
            if (want !== handOn) { handOn = want; map.setOptions({ draggableCursor: want ? 'pointer' : null }); }
        });
    }
    function onMouseOut() {
        if (handOn && !busy()) map.setOptions({ draggableCursor: null });
        handOn = false;
    }

    // ---- triggers ----------------------------------------------------------------------------------------
    // The map settling re-places the labels. Things that change without moving the map (purchases arriving
    // or lapsing, sign-in, the plans or region names landing, the plan layer toggled, Download framing,
    // Measure / Annotate) are caught by a cheap state signature every 700 ms.
    function signature() {
        var s = [];
        try { s.push(typeof _activePurchaseKeys === 'function' ? _activePurchaseKeys() : ''); } catch (e) { s.push(''); }
        s.push(ready() ? 1 : 0, outlines ? 1 : 0, dpLayerData ? dpLayerData.length : 0,
               typeof currentUser !== 'undefined' && currentUser ? currentUser.uid : '');
        return s.join('|');
    }

    function tick() {
        var sig = signature();
        if (sig !== lastSig) {
            lastSig = sig;
            if (ready()) {
                locked = computeLocked();
                var keys = locked.map(function (L) { return L.key; }).join(',');
                if (keys !== lockedKeys) {
                    lockedKeys = keys;
                    showLayer(locked.length > 0);
                    if (layer) layer.setRegions(locked.map(function (L) { return L.outline; }));
                    log(locked.length + ' locked regions with outlines');
                }
            }
            refresh();
            return;
        }
        var want = !busy();
        if (want !== clickable) {
            clickable = want;
            markers.forEach(function (m) { m.setClickable(want); });
        }
    }

    function start() {
        if (!onMap() || typeof google === 'undefined' || !google.maps || !google.maps.OverlayView) {
            setTimeout(start, 300);
            return;
        }
        map.addListener('idle', function () { if (layer && layer.getMap()) layer.draw(); refresh(); });
        // While the map moves, newly uncovered tiles are drawn on the next frame (the map does not always
        // ask the overlay to draw during a drag).
        var pending = false;
        map.addListener('bounds_changed', function () {
            if (pending || !layer || !layer.getMap()) return;
            pending = true;
            requestAnimationFrame(function () { pending = false; if (layer && layer.getMap()) layer.draw(); });
        });
        map.addListener('click', onMapClick);
        map.addListener('dblclick', cancelOpen);
        map.addListener('dragstart', cancelOpen);
        map.addListener('zoom_changed', cancelOpen);
        map.addListener('mousemove', onMouseMove);
        map.addListener('mouseout', onMouseOut);
        map.getDiv().addEventListener('pointerdown', notePress, true);
        if (mouseQuery) {
            var relabel = function () { variantCache = {}; icons = {}; refresh(); };   // new text, new sizes
            if (mouseQuery.addEventListener) mouseQuery.addEventListener('change', relabel);
            else if (mouseQuery.addListener) mouseQuery.addListener(relabel);
        }
        load();
        setInterval(tick, 700);
    }

    window.mmLocks = {
        refresh: refresh,
        palette: RGB,
        labels: function () { return shownLabels.slice(); },          // for tests and the console
        locked: function () { return locked.map(function (L) { return L.key; }); },
        regionAt: function (lat, lng) { var L = regionAt(new google.maps.LatLng(lat, lng)); return L ? L.key : null; },
        // The box round a region's main piece (its biggest outline ring), { south, west, north, east }, or
        // null: a region row in the search frames the region with it (maps1-app.js frameRegion). The main
        // piece, not every piece: "Pune (Updated …)" also holds Baramati and Indapur, and the box round
        // all three is mostly land outside the plan.
        bounds: function (key) {
            var o = outlines && outlines[key];
            if (!o || !o.boxes.length) return null;
            var b = o.boxes.reduce(function (best, x) {
                return (x.x1 - x.x0) * (x.y1 - x.y0) > (best.x1 - best.x0) * (best.y1 - best.y0) ? x : best;
            });
            var sw = latLngOf(b.x0, b.y1), ne = latLngOf(b.x1, b.y0);
            return { south: sw.lat(), west: sw.lng(), north: ne.lat(), east: ne.lng() };
        }
    };
    start();
})();

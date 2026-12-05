/* maps1-locks.js — lock signs on locked plan regions (staging; loaded by maps1-app.js once the
   plans are in, as maps1-support.js / maps1-annotations.js are loaded on demand).

   Owner 2026-12-05: "the lock icons for the regions which are nearby should be contrasty and
   different" → "also design lock icon for the website first in maps1". The iPhone app has had lock
   signs since 2026-12-05 (PlanLocks.swift); this is the same idea, with the new look, for the web.

   A padlock with the region's name under it on every LOCKED region in view (a plan region this
   visitor does not own; never on a free sheet, never where there is no plan). Worked out each time
   the map settles: points sampled over the view (a grid about 110 px apart, plus a point inside
   every sheet in view so a small town still counts) are given their region by the site's own rule
   (findDpEntryAtPoint, as the hover tooltip); the locked ones are grouped per region into joined-up
   parts (a region running on across the view is one part; its separate towns are parts of their
   own), and each part gets one sign on the sampled point nearest its middle where the whole sign
   fits on screen (else where it sticks out least), so the sign sits on that region and inside the
   view. A sign that would overlap a bigger part's is left out. Tapping a sign opens that region's Unlock dialog (showZoomRestrictionDialog, as the floating
   Unlock button).

   Look: a solid disc in the region's colour with a white ring and a thin dark outer edge (it reads on
   satellite and on every plan zone colour), the padlock and the name in dark or white ink, whichever
   reads on that fill (at least 5:1). One colour per region, so the parts of one region read as one;
   two regions in view never share a colour. No green: green means owned (hover tooltip, status bar).

   Hidden while Download Map frames (body.dlmap-capturing; the export draws its own canvas from tiles,
   so a sign can never reach the file), with the plan layer off or old maps shown, before this
   visitor's purchases are known (no flash of locks over owned regions), and in embed / demo pages.
   Not tappable while Measure or an Annotate tool is in use, so those taps reach the map. */
(function () {
    'use strict';

    // Yellow, navy, red, cyan, purple, white, near-black, pink. Every pair is far apart in lightness
    // or hue (CIE76 ΔE ≥ 47); ink is the text and padlock colour: contrast 5.1:1 (purple) to 16:1.
    var PALETTE = [
        { fill: '#FFD600', ink: '#212121' },
        { fill: '#1A237E', ink: '#FFFFFF' },
        { fill: '#D50000', ink: '#FFFFFF' },
        { fill: '#00E5FF', ink: '#212121' },
        { fill: '#AA00FF', ink: '#FFFFFF' },
        { fill: '#FFFFFF', ink: '#212121' },
        { fill: '#212121', ink: '#FFFFFF' },
        { fill: '#FF80AB', ink: '#212121' }
    ];
    var CELL = 110;                // px between sampled points
    // Kept clear: the search bar and tool chips (top), the button column (right), the status bar.
    var INSET = { top: 96, right: 64, bottom: 56, left: 16 };
    var FONT = "600 12px 'Segoe UI', Roboto, Arial, sans-serif";
    var LOCK_PATH = 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM12 17c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z';
    var DISC_CY = 17;              // the disc's centre in the icon: the point the sign stands on
    var SIGN_H = DISC_CY + 15 + 3 + 18 + 2;    // disc, gap, name pill, edge

    var markers = [];              // { marker, key, district, box }
    var icons = {};                // 'key#colour' → { url, w, h }
    var remembered = {};           // key → colour index, kept while the region is free in view
    var anchorCache = new WeakMap();   // sheet → { lat, lng } inside it, or null
    var projOverlay = null;
    var generation = 0;
    var lastSig = '';
    var clickable = true;

    function onMap() { return typeof map !== 'undefined' && map && map.getDiv; }

    function ready() {
        if (!onMap()) return false;
        if (typeof isEmbedMode !== 'undefined' && isEmbedMode) return false;
        if (typeof isDemoMode !== 'undefined' && isDemoMode) return false;
        if (typeof _entitlementsKnown !== 'undefined' && !_entitlementsKnown) return false;
        if (typeof isDPLayerVisible !== 'undefined' && !isDPLayerVisible) return false;
        if (typeof isShowingOldMaps !== 'undefined' && isShowingOldMaps) return false;
        if (!dpLayerData || !dpLayerData.length || typeof menuDataLoaded === 'undefined' || !menuDataLoaded) return false;
        if (document.body.classList.contains('dlmap-capturing')) return false;
        return true;
    }

    // Measure or an Annotate tool holds the map: the signs let taps through.
    function busy() {
        try {
            if (typeof measureMode !== 'undefined' && measureMode) return true;
            if (window.mmAnnotations && typeof window.mmAnnotations.busyTool === 'function' &&
                window.mmAnnotations.busyTool()) return true;
        } catch (e) {}
        return false;
    }

    function projection() {
        if (!projOverlay) {
            projOverlay = new google.maps.OverlayView();
            projOverlay.onAdd = function () {};
            projOverlay.draw = function () {};
            projOverlay.onRemove = function () {};
            projOverlay.setMap(map);
        }
        return projOverlay.getProjection();
    }

    function regionKey(pid) { return String(pid || '').toLowerCase().replace(/gst$/, ''); }

    function shortName(name) {
        var s = String(name || '').split('(')[0].split('/')[0].trim();
        return s.length > 18 ? s.substring(0, 16) + '..' : s;
    }

    // A point inside the sheet: its box's centre when that is on it, else the first of a 7 × 7 grid
    // over the box that is (null for a sheet without a usable outline).
    function insidePoint(sheet) {
        if (anchorCache.has(sheet)) return anchorCache.get(sheet);
        var b = sheet.bbox, poly = sheet.polygon, out = null;
        if (b && poly && poly.length > 2) {
            var c = { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2 };
            if (pointInPolygon(c, poly)) out = c;
            for (var i = 0; !out && i < 7; i++) {
                for (var j = 0; j < 7; j++) {
                    var p = { lat: b.minLat + (b.maxLat - b.minLat) * (i + 0.5) / 7,
                              lng: b.minLng + (b.maxLng - b.minLng) * (j + 0.5) / 7 };
                    if (pointInPolygon(p, poly)) { out = p; break; }
                }
            }
        }
        anchorCache.set(sheet, out);
        return out;
    }

    // ---- colours -----------------------------------------------------------------------------
    // A fixed index from the key's letters (FNV-1a, as PlanLockColours.preferred on the iPhone).
    function preferred(key) {
        var h = 2166136261;
        for (var i = 0; i < key.length; i++) {
            h ^= key.charCodeAt(i) & 0xFF;
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h % PALETTE.length;
    }

    // keys: biggest part first; at[key]: where that region's signs are on screen. A region keeps its
    // colour while no earlier one holds it; one coming into view takes its preferred colour or, when
    // that is taken, the first free one. More regions in view than colours (zoomed far out): a
    // region repeats the colour whose holders are furthest from it, never its neighbour's.
    function assignColours(keys, at) {
        var out = {}, used = {};
        keys.forEach(function (k) {
            var c = remembered[k];
            if (c !== undefined && !used[c]) { out[k] = c; used[c] = true; }
        });
        keys.forEach(function (k) {
            if (out[k] !== undefined) return;
            var p = preferred(k), c = -1;
            if (!used[p]) c = p;
            for (var i = 0; c < 0 && i < PALETTE.length; i++) if (!used[i]) c = i;
            if (c < 0) c = furthestColour(k, out, at);
            out[k] = c; used[c] = true; remembered[k] = c;
        });
        return out;
    }

    function furthestColour(k, out, at) {
        var best = 0, bestD = -1;
        for (var i = 0; i < PALETTE.length; i++) {
            var d = Infinity;
            Object.keys(out).forEach(function (o) {
                if (out[o] !== i) return;
                at[o].forEach(function (q) {
                    at[k].forEach(function (p) { d = Math.min(d, Math.hypot(p.x - q.x, p.y - q.y)); });
                });
            });
            if (d > bestD) { bestD = d; best = i; }
        }
        return best;
    }

    // ---- the sign ------------------------------------------------------------------------------
    var measureCtx = null;
    function textWidth(s) {
        if (!measureCtx) { measureCtx = document.createElement('canvas').getContext('2d'); }
        measureCtx.font = FONT;
        return measureCtx.measureText(s).width;
    }

    function esc(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function signWidth(name) { return Math.max(36, Math.ceil(textWidth(name)) + 20); }

    function icon(key, name, colour) {
        var id = key + '#' + colour;
        if (icons[id]) return icons[id];
        var pal = PALETTE[colour];
        var pillW = Math.ceil(textWidth(name)) + 16, pillH = 18;
        var w = signWidth(name), h = SIGN_H;
        var cx = w / 2, py = DISC_CY + 15 + 3, px = (w - pillW) / 2;
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
            // disc: dark outer edge, white ring, solid fill
            '<circle cx="' + cx + '" cy="' + DISC_CY + '" r="15.5" fill="rgba(0,0,0,0.55)"/>' +
            '<circle cx="' + cx + '" cy="' + DISC_CY + '" r="14.5" fill="#FFFFFF"/>' +
            '<circle cx="' + cx + '" cy="' + DISC_CY + '" r="12.3" fill="' + pal.fill + '"/>' +
            '<g transform="translate(' + (cx - 8) + ' ' + (DISC_CY - 8.5) + ') scale(0.6667)">' +
            '<path fill="' + pal.ink + '" d="' + LOCK_PATH + '"/></g>' +
            // name pill: the same edge, ring and fill
            '<rect x="' + (px - 1) + '" y="' + (py - 1) + '" width="' + (pillW + 2) + '" height="' + (pillH + 2) + '" rx="' + (pillH / 2 + 1) + '" fill="rgba(0,0,0,0.55)"/>' +
            '<rect x="' + px + '" y="' + py + '" width="' + pillW + '" height="' + pillH + '" rx="' + (pillH / 2) + '" fill="#FFFFFF"/>' +
            '<rect x="' + (px + 1.5) + '" y="' + (py + 1.5) + '" width="' + (pillW - 3) + '" height="' + (pillH - 3) + '" rx="' + (pillH / 2 - 1.5) + '" fill="' + pal.fill + '"/>' +
            '<text x="' + cx + '" y="' + (py + pillH / 2 + 4.2) + '" text-anchor="middle" fill="' + pal.ink + '" ' +
            'font-family="Segoe UI, Roboto, Arial, sans-serif" font-size="12" font-weight="600">' + esc(name) + '</text>' +
            '</svg>';
        icons[id] = { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg), w: w, h: h };
        return icons[id];
    }

    // ---- placing -------------------------------------------------------------------------------
    function clear() {
        markers.forEach(function (m) { m.marker.setMap(null); });
        markers = [];
    }

    function refresh() {
        var gen = ++generation;
        if (!ready()) { clear(); return; }
        var proj = projection();
        if (!proj) { setTimeout(function () { if (gen === generation) refresh(); }, 200); return; }
        var div = map.getDiv(), W = div.clientWidth, H = div.clientHeight;
        var area = { x: INSET.left, y: INSET.top, w: W - INSET.left - INSET.right, h: H - INSET.top - INSET.bottom };
        if (area.w < 40 || area.h < 40) { clear(); return; }

        var samples = [];
        var cols = Math.max(3, Math.round(area.w / CELL)), rows = Math.max(3, Math.round(area.h / CELL));
        for (var r = 0; r < rows; r++) {
            for (var c = 0; c < cols; c++) {
                var sx = area.x + area.w * (c + 0.5) / cols, sy = area.y + area.h * (r + 0.5) / rows;
                var ll = proj.fromContainerPixelToLatLng(new google.maps.Point(sx, sy));
                if (ll) samples.push({ x: sx, y: sy, lat: ll.lat(), lng: ll.lng() });
            }
        }
        // A point inside every sheet in view, so a town smaller than the grid still gets its sign.
        var bounds = map.getBounds();
        if (bounds) {
            var ne = bounds.getNorthEast(), sw = bounds.getSouthWest();
            var n = ne.lat(), s = sw.lat(), e = ne.lng(), wl = sw.lng();
            var sheets = [];
            dpLayerData.forEach(function (t) {
                var list = t.isMerged && t.subSheets ? t.subSheets : [t];
                list.forEach(function (sh) {
                    var b = sh.bbox;
                    if (b && b.maxLat >= s && b.minLat <= n && b.maxLng >= wl && b.minLng <= e) sheets.push(sh);
                });
            });
            if (sheets.length <= 3000) {           // all ~600 sheets: ~20 ms of lookups (2026-12-05)
                sheets.forEach(function (sh) {
                    var a = insidePoint(sh);
                    if (!a) return;
                    var pt = proj.fromLatLngToContainerPixel(new google.maps.LatLng(a.lat, a.lng));
                    if (pt && pt.x >= area.x && pt.x <= area.x + area.w && pt.y >= area.y && pt.y <= area.y + area.h) {
                        samples.push({ x: pt.x, y: pt.y, lat: a.lat, lng: a.lng });
                    }
                });
            }
        }

        var hits = [];
        samples.forEach(function (p) {
            var hit = findDpEntryAtPoint({ lat: p.lat, lng: p.lng });
            if (!hit || !hit.entry || !hit.entry.productPurchaseID) return;      // no plan / a free sheet
            var pid = hit.district.productPurchaseID;
            if (!pid || hasPurchase(pid)) return;                                  // owned
            hits.push({ key: regionKey(pid), district: hit.district, x: p.x, y: p.y, lat: p.lat, lng: p.lng });
        });
        // How far (px) the sign would stick out of the clear area: the screen, less the bars and the
        // button column. 0 = it fits.
        function overflow(h) {
            var half = signWidth(shortName(h.district.districtName)) / 2, top = h.y - DISC_CY;
            return Math.max(0, 4 - (h.x - half)) + Math.max(0, h.x + half - (W - INSET.right)) +
                Math.max(0, INSET.top - 10 - top) + Math.max(0, top + SIGN_H - (H - INSET.bottom));
        }
        place(parts(hits, 1.5 * Math.max(area.w / cols, area.h / rows), overflow));
    }

    // Hits grouped per region into parts: two hits of one region closer than `link` (1.5 grid steps,
    // so grid neighbours and diagonals join) are in the same part, and so is everything joined to
    // them. A region that runs on across the view is one part with one sign, however big the screen;
    // its separate towns are parts of their own. Biggest first; each part's sign on its hit nearest
    // the part's middle (a hit, so on the region even when the part is C-shaped) among the hits where
    // the whole sign fits on screen; a part with no such hit (a sliver of a region at the screen's
    // edge, a long name on a phone) still gets its sign, on the hit where it sticks out least: a locked
    // region in view always shows its lock (owner 2026-12-05).
    function parts(hits, link, overflow) {
        var parent = hits.map(function (_, i) { return i; });
        function root(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
        for (var i = 0; i < hits.length; i++) {
            for (var j = i + 1; j < hits.length; j++) {
                var a = hits[i], b = hits[j];
                if (a.key === b.key && Math.hypot(a.x - b.x, a.y - b.y) < link) parent[root(j)] = root(i);
            }
        }
        var byRoot = {}, groups = [];
        hits.forEach(function (h, i) {
            var r = root(i);
            if (!byRoot[r]) { byRoot[r] = { members: [] }; groups.push(byRoot[r]); }
            byRoot[r].members.push(h);
        });
        return groups.map(function (g) {
            var n = g.members.length, mx = 0, my = 0;
            g.members.forEach(function (m) { mx += m.x; my += m.y; });
            mx /= n; my /= n;
            var best = g.members[0], bd = Infinity;
            g.members.forEach(function (m) {
                var o = overflow(m), d = Math.hypot(m.x - mx, m.y - my) + (o > 0 ? 1e6 + o * 1e3 : 0);
                if (d < bd) { bd = d; best = m; }
            });
            return { hit: best, size: n };
        }).sort(function (a, b) { return b.size - a.size; });
    }

    // First which signs fit (biggest part first, none overlapping), then colours for the regions
    // that are actually shown: a region whose sign was left out must not use up a colour.
    function place(list) {
        clear();
        var taken = [], shown = [], keys = [], at = {};
        list.forEach(function (p) {
            var hit = p.hit;
            var name = shortName(hit.district.districtName);
            var w = signWidth(name);
            var box = { x0: hit.x - w / 2 - 4, y0: hit.y - DISC_CY - 4, x1: hit.x + w / 2 + 4, y1: hit.y - DISC_CY + SIGN_H + 4 };
            for (var i = 0; i < taken.length; i++) {
                var t = taken[i];
                if (box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0) return;
            }
            taken.push(box);
            shown.push({ hit: hit, name: name });
            if (keys.indexOf(hit.key) < 0) { keys.push(hit.key); at[hit.key] = []; }
            at[hit.key].push({ x: hit.x, y: hit.y });
        });
        var colourOf = assignColours(keys, at);
        clickable = !busy();
        shown.forEach(function (s) {
            var hit = s.hit;
            var ic = icon(hit.key, s.name, colourOf[hit.key]);
            var marker = new google.maps.Marker({
                position: { lat: hit.lat, lng: hit.lng },
                map: map,
                icon: { url: ic.url, size: new google.maps.Size(ic.w, ic.h),
                        scaledSize: new google.maps.Size(ic.w, ic.h),
                        anchor: new google.maps.Point(ic.w / 2, DISC_CY) },
                title: 'Unlock ' + (hit.district.districtName || s.name),
                zIndex: 900,               // under the village markers (1000)
                clickable: clickable,
                cursor: 'pointer'
            });
            var district = hit.district;
            marker.addListener('click', function () {
                if (busy()) return;
                showZoomRestrictionDialog(district);
            });
            markers.push({ marker: marker, key: hit.key });
        });
    }

    // ---- triggers ------------------------------------------------------------------------------
    // The map settling re-places the signs. Things that change without moving the map (purchases
    // arriving or lapsing, sign-in, the plans or region names landing, the plan layer toggled,
    // Download framing, Measure / Annotate) are caught by a cheap state signature every 700 ms.
    function signature() {
        var s = [];
        try { s.push(typeof _activePurchaseKeys === 'function' ? _activePurchaseKeys() : ''); } catch (e) { s.push(''); }
        s.push(ready() ? 1 : 0, dpLayerData ? dpLayerData.length : 0,
               typeof currentUser !== 'undefined' && currentUser ? currentUser.uid : '');
        return s.join('|');
    }

    function tick() {
        var sig = signature();
        if (sig !== lastSig) { lastSig = sig; refresh(); return; }
        var want = !busy();
        if (want !== clickable) {
            clickable = want;
            markers.forEach(function (m) { m.marker.setClickable(want); });
        }
    }

    function start() {
        if (!onMap()) { setTimeout(start, 300); return; }
        map.addListener('idle', refresh);
        lastSig = signature();
        refresh();
        setInterval(tick, 700);
    }

    window.mmLocks = { refresh: refresh, palette: PALETTE };
    start();
})();

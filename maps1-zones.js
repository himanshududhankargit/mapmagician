/* maps1-zones.js — Pune airport height zones (staging; loaded by maps1-app.js once the plans are in, as
   maps1-locks.js is).

   PMRDA's colour-coded zoning map (CCZM) round Pune airport (Lohgaon, "P" zones) and NDA (Khadakwasla, "N"
   zones), the layer CalCall shows from its PMRDA pack: each zone a coloured line with its height limit in the
   middle ("P2 · 637 m", "P1 · NOC from IAF"). Twin of the Android app's AirportZones.kt and the iPhone's
   AirportZones.swift. Owner 2026-12-06: "we have this funnel zone recently downloaded from the PMRDA vector
   drawings please overlap this as vector on the map and overlay on higher zindex check it's in the aws", "Can't
   we load it from the aws directly", "funnel zone should be on all 3 platforms", "it should work in the layer of
   village boundary layer".

   Data: one 10 KB zip on AWS beside the district boundaries, GEOJSON_BASE_PATH + 'pune_airport_cczm.zip'
   (s3://www.mapdata.com/dpplans/0geojson_dontUnzip/), fetched with the tile cookie the first time the view
   touches the zones' area at zoom 10+ (the three apps read the same file).

   Part of the Village Boundary layer: shown while that checkbox is on (isVillageBoundaryEnabled), and Download
   Map draws it on the sheet after the boundaries (drawOnSheet). Lines 3 px in the zone's colour, above every plan
   tile and under Measure (998+); biggest zone first, so on an edge two zones share the inner one's colour shows.
   Labels as CalCall's: bold 12 px white with a 2 px dark halo at the zone's label point, full size when the box
   fits the zone's inscribed circle (90 %), else shrunk until it does, left out below 55 %. Nothing here takes a
   click. ?zonesdebug=1 logs to the console. */
(function () {
    'use strict';

    var FILE = 'pune_airport_cczm.zip';
    var MIN_ZOOM = 10;
    var AREA = { s: 18.13, n: 18.86, w: 73.38, e: 74.16 };   // the zones' extent, a little wider
    var Z_BASE = 100;
    var LABEL_PX = 12, HALO_PX = 2, FIT = 0.9, MIN_SCALE = 0.55;
    var EARTH = 40075016.686;
    var FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    var DEBUG = /[?&]zonesdebug=1/.test(location.search);

    var zones = null;              // [{ label, color, width, rings: [[{lat,lng}]], labelAt: {lat,lng}, radius }]
    var lines = [];                // google.maps.Polyline
    var labelLayer = null;
    var loading = false, lastFail = 0;
    var measureCtx = document.createElement('canvas').getContext('2d');

    function log() { if (DEBUG) console.log.apply(console, ['[zones]'].concat([].slice.call(arguments))); }
    function enabled() { return typeof isVillageBoundaryEnabled === 'undefined' || !!isVillageBoundaryEnabled; }

    function parse(text) {
        var fc = JSON.parse(text), out = [];
        (fc.features || []).forEach(function (f, i) {
            var p = f.properties || {}, g = f.geometry || {};
            var polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
            var rings = [];
            polys.forEach(function (poly) {
                poly.forEach(function (ring) {
                    if (ring.length < 2) return;
                    var pts = ring.map(function (c) { return { lat: c[1], lng: c[0] }; });
                    var a = pts[0], b = pts[pts.length - 1];
                    if (a.lat !== b.lat || a.lng !== b.lng) pts.push(a);
                    rings.push(pts);
                });
            });
            if (!p.label_at || !p.color) return;
            out.push({ order: typeof p.order === 'number' ? p.order : i, label: p.label || '', color: p.color,
                       width: p.width_dp || 3, rings: rings,
                       labelAt: { lat: p.label_at[1], lng: p.label_at[0] }, radius: p.label_radius_m || 0 });
        });
        return out.sort(function (a, b) { return a.order - b.order; });
    }

    function load() {
        if (zones || loading || Date.now() - lastFail < 60000) return;
        loading = true;
        fetch(GEOJSON_BASE_PATH + FILE, { credentials: 'include' })
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
            .then(function (blob) {
                if (typeof JSZip === 'undefined') throw new Error('JSZip not loaded yet');
                return JSZip.loadAsync(blob);
            })
            .then(function (zip) {
                var name = Object.keys(zip.files).filter(function (n) { return /\.geojson$/i.test(n); })[0];
                if (!name) throw new Error('no geojson in the zip');
                return zip.files[name].async('string');
            })
            .then(function (text) {
                zones = parse(text);
                loading = false;
                log('loaded', zones.length, 'zones');
                build();
                apply();
            })
            .catch(function (e) {
                loading = false;
                lastFail = Date.now();
                console.warn('airport zones not loaded:', e && e.message);
            });
    }

    function build() {
        lines.forEach(function (l) { l.setMap(null); });
        lines = [];
        zones.forEach(function (z, i) {
            z.rings.forEach(function (ring) {
                lines.push(new google.maps.Polyline({
                    path: ring, strokeColor: z.color, strokeOpacity: 1, strokeWeight: z.width,
                    zIndex: Z_BASE + i, clickable: false, map: null
                }));
            });
        });
        labelLayer = new LabelLayer();
    }

    // CalCall's fit: the label box (text + halo) against the zone's inscribed circle at this zoom.
    function fitScale(z, zoom) {
        if (!z.label || z.radius <= 0) return 0;
        measureCtx.font = 'bold ' + LABEL_PX + 'px ' + FONT_FAMILY;
        var m = measureCtx.measureText(z.label);
        var w = m.width + HALO_PX * 2;
        var h = ((m.fontBoundingBoxAscent || LABEL_PX * 0.93) + (m.fontBoundingBoxDescent || LABEL_PX * 0.24)) + HALO_PX * 2;
        var half = Math.sqrt(w * w + h * h) / 2;
        var mPerPx = EARTH * Math.cos(z.labelAt.lat * Math.PI / 180) / (256 * Math.pow(2, zoom));
        var room = z.radius / mPerPx * FIT;
        var s = half <= room ? 1 : room / half;
        return s >= MIN_SCALE ? s : 0;
    }

    var LabelLayer = function () {
        this.divs = [];
        this.setMap(map);
    };
    LabelLayer.prototype = new google.maps.OverlayView();
    LabelLayer.prototype.onAdd = function () {
        var pane = this.getPanes().overlayLayer, self = this;
        zones.forEach(function (z) {
            var d = document.createElement('div');
            d.textContent = z.label;
            d.style.cssText = 'position:absolute;white-space:nowrap;pointer-events:none;color:#fff;font-weight:700;' +
                'font-family:' + FONT_FAMILY + ';transform:translate(-50%,-50%);line-height:1.15;';
            pane.appendChild(d);
            self.divs.push(d);
        });
    };
    LabelLayer.prototype.draw = function () {
        var proj = this.getProjection(), zoom = map.getZoom(), show = enabled() && zoom >= MIN_ZOOM;
        if (!proj) return;
        for (var i = 0; i < zones.length; i++) {
            var z = zones[i], d = this.divs[i];
            if (!d) continue;
            var s = show ? fitScale(z, zoom) : 0;
            if (!s) { d.style.display = 'none'; continue; }
            var p = proj.fromLatLngToDivPixel(new google.maps.LatLng(z.labelAt.lat, z.labelAt.lng));
            var px = LABEL_PX * s, halo = Math.max(0.5, HALO_PX * s / 2);
            d.style.display = '';
            d.style.left = p.x + 'px';
            d.style.top = p.y + 'px';
            d.style.fontSize = px + 'px';
            d.style.textShadow = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1.4], [0, 1.4], [-1.4, 0], [1.4, 0]]
                .map(function (o) { return (o[0] * halo) + 'px ' + (o[1] * halo) + 'px 0 #000'; }).join(',');
        }
    };
    LabelLayer.prototype.onRemove = function () {
        this.divs.forEach(function (d) { if (d.parentNode) d.parentNode.removeChild(d); });
        this.divs = [];
    };

    function inArea() {
        var b = map.getBounds();
        if (!b) return false;
        var ne = b.getNorthEast(), sw = b.getSouthWest();
        return sw.lat() <= AREA.n && ne.lat() >= AREA.s && sw.lng() <= AREA.e && ne.lng() >= AREA.w;
    }

    // Lines and labels on or off with the Village Boundary checkbox and the zoom.
    function apply() {
        if (!zones) {
            if (enabled() && map.getZoom() >= MIN_ZOOM && inArea()) load();
            return;
        }
        var on = enabled() && map.getZoom() >= MIN_ZOOM;
        lines.forEach(function (l) {
            if (on && l.getMap() !== map) l.setMap(map);
            if (!on && l.getMap()) l.setMap(null);
        });
        if (labelLayer) labelLayer.draw();
    }

    // Download Map: the zones on the sheet, after the village boundaries and under the measurements, when the
    // map showed them (same switch and zoom). Same projection and stroke scaling as _dlmapDrawVillageBoundaries.
    function drawOnSheet(ctx, rect, geo, fit) {
        if (!zones || !enabled() || geo.cz < MIN_ZOOM) return;
        var worldSize = 256 * Math.pow(2, rect.z);
        function px(lat, lng) {
            var sinY = Math.min(Math.max(Math.sin(lat * Math.PI / 180), -0.9999), 0.9999);
            return {
                x: fit.dx + ((lng + 180) / 360 * worldSize - rect.left) * fit.scale,
                y: fit.dy + ((0.5 - Math.log((1 + sinY) / (1 - sinY)) / (4 * Math.PI)) * worldSize - rect.top) * fit.scale
            };
        }
        var mapH = document.getElementById('map').clientHeight || geo.hCss;
        var k = Math.pow(2, rect.z - geo.cz) * fit.scale * ((geo.hCss || mapH) / mapH);
        ctx.save();
        ctx.beginPath();
        ctx.rect(fit.dx, fit.dy, rect.w * fit.scale, rect.h * fit.scale);
        ctx.clip();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        zones.forEach(function (z) {
            ctx.strokeStyle = z.color;
            ctx.lineWidth = Math.max(2, z.width * k);
            ctx.beginPath();
            z.rings.forEach(function (ring) {
                var a = px(ring[0].lat, ring[0].lng);
                ctx.moveTo(a.x, a.y);
                for (var i = 1; i < ring.length; i++) { var p = px(ring[i].lat, ring[i].lng); ctx.lineTo(p.x, p.y); }
            });
            ctx.stroke();
        });
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        zones.forEach(function (z) {
            var s = fitScale(z, Math.floor(geo.cz));
            if (!s) return;
            var p = px(z.labelAt.lat, z.labelAt.lng);
            ctx.font = 'bold ' + (LABEL_PX * s * k) + 'px ' + FONT_FAMILY;
            ctx.lineWidth = HALO_PX * s * k;
            ctx.strokeStyle = '#000';
            ctx.strokeText(z.label, p.x, p.y);
            ctx.fillStyle = '#fff';
            ctx.fillText(z.label, p.x, p.y);
        });
        ctx.restore();
    }

    function start() {
        map.addListener('idle', apply);
        var cb = document.getElementById('village-boundary-layer');
        if (cb) cb.addEventListener('change', function () { setTimeout(apply, 0); });
        apply();
    }

    window.mmZones = {
        refresh: apply,
        drawOnSheet: drawOnSheet,
        loaded: function () { return zones ? zones.length : 0; }
    };
    start();
})();

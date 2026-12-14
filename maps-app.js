        // Global embed mode flag (checked before auth/session logic)
        const isEmbedMode = new URLSearchParams(window.location.search).get('embed') === '1';

        /* ================= DEMO MODE ========================================
           "The actual site, with only one region to explore."

           A URL FLAG, not a forked page (mirroring isEmbedMode above). A fork of
           this file would be ~700 KB of parallel code that has to be kept in step
           with every future change here, and the first thing to drift silently
           would be the paywall.

           What the flag does:
             - the DP layer is reduced to ONE record; village and old-DP are dropped
             - that record's link is repointed at the public /demo/d1/ prefix, so no
               purchase, no CloudFront entitlement and no mmp-token district are
               involved at any point
             - it is given a SYNTHETIC productPurchaseID. 🛑 The real record is
               'osmanabaddistrict', which covers 41 folders including Tuljapur —
               unlocking THAT would hand over the entire paid district. The
               synthetic id is also unique, so _mergeByProductPurchaseID skips it
               (counts.get(pid) === 1) and urlPrefix_ stays a plain concat of
               tileBaseUrl + link rather than the merged-entry path, which sets
               urlPrefix_ = '' and would serve no tiles at all.
             - seeding activePurchases with that id makes all ~30
               hasPurchase(district.productPurchaseID) call sites resolve true, so
               full zoom and no paywall come for free with zero call-site edits.
             - Download Map is hidden, and a real (non-anonymous) sign-in is required.
        */
        const isDemoMode  = new URLSearchParams(window.location.search).get('demo') === '1';
        const DEMO_FOLDER = 'AlurOsmanabadRegionalPlanEarthTileQgisTM';
        const DEMO_PID    = 'demoalur';
        const DEMO_VIEW   = { lat: 17.698973, lng: 76.418839, zoom: 13 };
        // Extent of the ACTUAL z18 tile pyramid, not the export's doc.kml (which
        // describes only the single z11 tile and is ~4x too large).
        const DEMO_PLAN   = { west: 76.385193, east: 76.452484, south: 17.654491, north: 17.743455 };
        // Obfuscation, NOT security: the browser must request the URL, so it is
        // always visible in DevTools. It buys only that the string is not greppable
        // in source and the folder is not named after the region.
        const DEMO_LINK   = '/' + atob('ZGVtbw==') + '/' + atob('ZDE=') + '/';

        function _demoFilterLayer(data, label) {
            if (label !== 'Development Plan') return {};      // no villages, no old DP
            const out = {};
            for (const k in data) {
                if (!data.hasOwnProperty(k)) continue;
                const it = data[k];
                if (!it || !it.link || it.link.indexOf(DEMO_FOLDER) === -1) continue;
                // The live record carries NO MinZoom/MaxZoom, so processLayerData
                // would default it to 0-22 while the demo pyramid stops at 18 —
                // the paywall-free zoom then runs to 21 over blank space. Pin the
                // real extent so CanvasMapType returns an empty tile above it and
                // checkOverlayZoomLimit can say so.
                out[k] = Object.assign({}, it, {
                    link: DEMO_LINK, productPurchaseID: DEMO_PID,
                    MinZoom: 11, minZoom: 11, MaxZoom: 18, maxZoom: 18
                });
            }
            return out;
        }

        // Far-future expiry: there is no purchase behind the demo, so nothing
        // should ever expire it mid-session.
        function _demoSeedPurchase() {
            if (!isDemoMode) return;
            activePurchases.set(DEMO_PID, { expiry: Date.now() + 31536000000, plan: 'demo', refunded: false });
        }

        function _demoInitMap() {
            document.body.classList.add('demo-mode');
            _demoSeedPurchase();

            // Pan lock. strictBounds means the VIEWPORT itself can never leave the
            // box, so there is no empty space to wander into and no camera bounce
            // after the fact. Padded slightly so the plan's own boundary is visible
            // rather than clipped flush against the viewport edge.
            const PAD = 0.04;
            const dLng = (DEMO_PLAN.east - DEMO_PLAN.west) * PAD;
            const dLat = (DEMO_PLAN.north - DEMO_PLAN.south) * PAD;
            // 🛑 strictBounds is FALSE, and that is what makes pinch-zoom work.
            // With strictBounds:true the whole VIEWPORT must fit inside the box. This
            // plan is only ~7x10 km, so at anything below ~z13 the viewport is larger
            // than the restriction and the constraint is unsatisfiable — Google then
            // fights every zoom gesture, and two-finger zoom simply does nothing.
            // strictBounds:false restricts the CENTRE instead, which cannot conflict
            // with a zoom level, so gestures are free between minZoom and maxZoom.
            // Panning is still locked to the region (the centre can never leave the
            // box) and minZoom stops anyone zooming out to the rest of the country;
            // the only thing given up is that a little surrounding area is visible at
            // the edges, which is a fair price for a map that responds to your hands.
            map.setOptions({
                restriction: {
                    latLngBounds: {
                        west:  DEMO_PLAN.west  - dLng, east:  DEMO_PLAN.east  + dLng,
                        south: DEMO_PLAN.south - dLat, north: DEMO_PLAN.north + dLat
                    },
                    strictBounds: false
                },
                minZoom: 12
            });

            // 🛑 Raise the zoom ceiling NOW, synchronously, not on the next idle.
            // The map is constructed with maxZoom: MAX_FREE_ZOOM (14) because the
            // paywall owns that cap, and it is only lifted from the zoom-check path
            // that runs on idle. In demo mode the plan is "owned" from the first
            // frame, so that window served no purpose — it just meant the map opened
            // at, or near, its own ceiling and pinch-to-zoom-in did nothing at all
            // until the user zoomed OUT far enough to trigger a check that raised it.
            // Reported on both mobile and desktop; it reads as broken gesture support.
            //
            // Must go through setMapMaxZoom, not map.setOptions directly: the helper
            // early-returns on _currentMaxZoom === z, so writing the option behind its
            // back would leave that cache stale and make the next real call a no-op.
            setMapMaxZoom(18);

            // "You are pushing the wall." Testing whether the viewport TOUCHES the
            // bounds is useless — at the minimum zoom that is permanently true and
            // the toast would fire forever. Watch instead for the centre being
            // FROZEN while drag events keep arriving: that only happens when Google
            // is actively refusing the movement.
            // Coach tip for the opacity slider — the one control whose purpose is not
            // self-evident from its icon. Shown once on entry, then gone. It is
            // pointer-events:none for its whole life, so it can never intercept a tap
            // on the slider it is describing, and it carries no close button: a
            // dismiss affordance on a 3-second element is more friction than the
            // element itself.
            // Way out. Dropping the query string returns to THIS build's normal map
            // (maps1.html from staging, maps.html from live), so the exit can never
            // bounce a tester from staging into production.
            const _dExit = document.getElementById('demo-exit');
            if (_dExit) _dExit.onclick = () => { location.href = location.pathname; };

            const _dTip = document.getElementById('demo-tip');
            if (_dTip) {
                _dTip.style.display = 'block';
                setTimeout(() => _dTip.classList.add('show'), 700);
                setTimeout(() => {
                    _dTip.classList.remove('show');
                    setTimeout(() => { _dTip.style.display = 'none'; }, 400);
                }, 3700);
            }

            let _dLastKey = null, _dStuck = 0, _dTimer = null;
            function _demoToast(msg) {
                const t = document.getElementById('zoom-info-toast');
                const x = document.getElementById('zoom-info-toast-text');
                if (!t || !x) return;
                x.textContent = msg;
                t.classList.add('show');
                clearTimeout(_dTimer);
                _dTimer = setTimeout(() => t.classList.remove('show'), 2600);
            }
            map.addListener('dragstart', () => { _dLastKey = null; _dStuck = 0; });
            map.addListener('drag', () => {
                const c = map.getCenter();
                if (!c) return;
                const k = c.lat().toFixed(7) + ',' + c.lng().toFixed(7);
                if (k === _dLastKey) {
                    if (++_dStuck === 3) _demoToast('Demo mode — only this region is available');
                } else { _dStuck = 0; }
                _dLastKey = k;
            });
        }

        function _demoRequireLogin() {
            const desc = document.getElementById('auth-dialog-desc');
            if (desc) desc.textContent = 'Sign in with your Google account to explore the demo region.';
            const wl = document.getElementById('auth-dialog-weblabel');
            if (wl) wl.style.display = 'none';
            // No "Not now". Everywhere else that button returns you to a usable map;
            // in demo mode there is nothing to return TO, so a dismissible dialog
            // would just strand the visitor on a locked, empty screen.
            const cancel = document.getElementById('auth-dialog-cancel');
            if (cancel) cancel.style.display = 'none';
            const ov = document.getElementById('auth-dialog-overlay');
            if (ov) ov.classList.add('open');
        }

        // App version stamp — rendered into the Settings panel header so we can confirm at a
        // glance that the freshly-deployed JS (not a stale cached copy) is the one running.
        // Global build counter (like Android versionCode): +1 on EVERY push; only the file
        // actually deployed in that push gets the new number. maps1 (staging) and maps (live)
        // therefore hold the build number of their own most recent deploy. A staging (maps1) bump
        // = higher of live maps-app.js and staging maps1-app.js, + 1, so the counter stays globally
        // monotonic across both files. Both at 015 -> max(015,015)+1 = this staging push is 016
        // (single-session: per-browser localStorage id, no false "active on another device" kicks). Next -> 017.
        // 034 = staging push of the Download Map port (live=033, staging=031 -> max+1).
        // 035 = follow-up staging push (dlmap z-index/toast polish) — +1 on EVERY push.
        // 036 = dlmap paywall fix: downloads skip unpurchased villages (mirror on-screen filter).
        // 037 = dlmap satellite basemap (Esri World Imagery, CORS-open, attribution drawn).
        // 038 = dlmap two-phase (cheap low-res preview, full tiles only after pay) +
        //       Settings→Downloads regeneration history (expires with the pass).
        // 039 = downloads history moved under My Purchases; plan-tied records only, last 10.
        // 040 = REAL BILLING (createDownloadOrder/confirmDownloadPayment, price from
        //       appConfig/pricing/download_map, default ₹59) + expandable history w/ expiry.
        // 041 = download credits (shared Android downloadCredits node, server-consumed)
        //       + saved-maps note in the dialog.
        // 042 = "Capture Area" viewfinder before download (box capture, zoom+3 sharpness).
        // 043 = viewfinder bar above the bottom nav (z-index + raised position).
        // 044 = Proceed/Cancel anchored INSIDE the capture box (always visible).
        // 045 = post-payment processing states (confirm gap + image compose/encode).
        // 046 = Download Map pill moved to first position in the toolbar.
        // 048 = unowned-district warning before capture + unlock pill hidden in capture mode.
        // 050 = Download Map dialog redesigned per Claude Design 1b (two-column receipt).
        // 052 = mobile bottom sheet per Claude Design 2a (width-responsive) + Share removed.
        // 054 = wording: "Subscription / Active Plan" (plain "plan" collides with development plan).
        // 056 = vibrate on Download tap + "Processing" pulsing-dots busy state on the CTA.
        // 058 = saved confirmation: green Downloads-folder banner + CTA "✓ Saved" → "Download again".
        // 060 = wide-screen dialog fix (.zoom-dialog.dlmapd out-specifies the 400px base cap)
        //       + first-run explainer with sample sheet and "Don't show again".
        // 062 = Proceed/Cancel bar moved just below the capture box (outside it).
        // 064 = geodetic scale bar drawn bottom-right of the map window on the sheet.
        // 066 = "Add scale bar" option in the dialog, checked by default.
        // 069 = "Don't show this again" on the download explainer actually decides: the dialog
        //       reappears on every tap unless the box is ticked (it was suppressed after one
        //       showing per page load regardless, which made the checkbox do nothing).
        // 071 = Annotate feature (Android annotations/ package port): text / markers /
        //       areas / roads in a LAZY-LOADED maps-annotations.js (fetched on first
        //       Annotate tap — zero start-time cost), with capture-viewfinder
        //       ground-overlay stand-ins and annotation drawing on the export stitch.
        // 072 = Annotate desktop polish (dialogs dock LEFT over a click-through
        //       backdrop, marker icons drag-and-drop onto the map, inline Add under
        //       the tapped icon, × close everywhere) + download region-label
        //       fallback (_dlmapRegionFromSources: paid downloads name their region
        //       even when findDistrictAtCenter answers null).
        // 074 = version renumber only: 072 was stamped while a parallel promotion
        //       took live to 073, so staging re-stamps at max(073,072)+1 to keep the
        //       counter monotonic. No behaviour change vs 072.
        // 075 = region editor Fill/Border tabs actually switch (the port never
        //       attached their click listeners — clicking Border only text-selected
        //       it) + user-select:none on the panel controls.
        // 076 = marker picker's inline Add works: the cell's drag handler captured
        //       the pointer on ANY press inside the cell, retargeting the click to
        //       the cell — presses starting on the Add button are now exempt.
        // 077 = My-annotations fab above the Layers fab expanding into a non-modal
        //       dock (Android layers-sheet counterpart); restack drag fixed
        //       (document-level listeners — setPointerCapture died when insertBefore
        //       moved the row); ‹ Back from Marker/Text dialogs to the annotate
        //       sheet; global undo/redo (50 snapshots, dock buttons + Ctrl+Z/Y);
        //       drag-an-icon hides the dialog mid-drag, touch lifts via press-hold.
        // 078 = markers are named AFTER they land on the map (picker has no name
        //       field for new pins; edit keeps it) + the dialogs' × is sticky so
        //       it survives scrolling the 40-type grid.
        // 079 = Annotate shows "Opening…" while the lazy JS downloads and swallows
        //       double taps (they used to stack two copies of the sheet); openSheet
        //       is idempotent; dock toggle debounced 350ms.
        // 080 = previous annotations are OFFERED on first use ("Load your previous
        //       annotations?" — declining keeps them loadable from the panel), and
        //       double-clicking an annotation no longer stacks its options sheet.
        // 081 = floating ↶↷ undo/redo bar bottom-left whenever there is history to
        //       act on (not only inside the dock) + road names sit on an opaque
        //       road-coloured pill so the dashed centre line can't strike through.
        // 082 = viewfinder +/- zoom buttons: tap = 0.15 fractional nudge, hold =
        //       smooth glide (wheel/pinch only step whole zooms — too coarse to
        //       frame a capture precisely).
        // 083 = the annotate sheet's "N on this map" line is live (loading the
        //       previous annotations while the sheet was open kept showing 0) +
        //       the dialogs' bottom button row (‹ Back / Add) is sticky like the ×,
        //       so it stays visible however far the marker grid is scrolled.
        // 084 = viewfinder +/- actually zooms: this is a RASTER map, so fractional
        //       setZoom was silently rounded back until isFractionalZoomEnabled is
        //       on — enabled for the framing session only, snapped+restored on
        //       close; Proceed reads the exact zoom first and the capture rect
        //       carries the fractional cz (fetch zooms gz/pz stay integer).
        // 085 = annotations render at FINAL-SHEET resolution: they moved from the
        //       stitch pass into _dlmapComposeFinal (drawOnSheet), re-rendering the
        //       artwork for the true on-sheet size — stitch-drawn markers blurred
        //       whenever the compose upscaled (gz capped at MAX_ZOOM_FOR_DP).
        // 086 = the text-placement Done/Cancel bar (and the road drawing bar) sits
        //       ABOVE the bottom controls row on every screen — it was pinned 26px
        //       from the map's bottom edge, underneath the slider/Browse row.
        // 087 = smooth layer restacking: the dragged row follows the pointer with a
        //       lifted look, displaced rows FLIP-slide into their new slots, and the
        //       drop settles with a short ease instead of an instant rebuild.
        // 089 = picker icons lift ONLY via press-and-hold unless the pointer is a
        //       real mouse — browsers reporting an empty pointerType were treated
        //       as mouse and dragged instantly on touch; hold raised to 450ms.
        //       (088 was claimed by a parallel live-pair change.)
        // 090 = road-drawing red dots get the full vertex treatment (drag to move,
        //       tap for the orange move disc + × delete — Android parity); the
        //       region/road EDITORS already had it via showVertexHandle.
        // 091 = rename dialogs commit reliably: OK button (was Save), Enter key
        //       saves, existing text pre-selected — the owner typed a name and
        //       fumbled to save it.
        // 092 = placed markers no longer drag on touch: a swipe starting on a pin
        //       pans the map, and a 450ms LONG PRESS raises the orange move disc
        //       (+ × delete) to reposition it. Mouse keeps direct dragging; the
        //       options menu gains "Move this marker" on touch.
        // 095/096 = a long press (or Move) on a marker left it drawn as the
        //       measure-vertex orange dot: the host's showVertexHandle restyles
        //       the marker and hideVertexHandle 'restores' another dot, neither
        //       knowing about a pin's own artwork. The annotations module now
        //       remembers the real icon and puts it back after both.
        // 101/102 = only ONE annotate tool may own the map: starting a second is
        //       refused with a "finish what you started" notice instead of silently
        //       tearing the first down (a child of the owner's had the road, the
        //       region AND the text surface live at once).
        // 105/106 = three mobile fixes (103/104 shipped one of them half-right). (a) The 095/096 pin-icon restore never ran:
        //       showVertexHandle's first act is to call hideVertexHandle, so the
        //       wrapper consumed the pending restore before the host had even
        //       restyled the pin — it is now registered AFTER the call returns, so
        //       a long-pressed marker keeps its own artwork. (b) Dragging an icon
        //       out of Add marker died on touch: Android Chrome answers the same
        //       press-and-hold with a text selection, whose pointercancel killed
        //       the lift (it buzzed, then nothing) — the grid cells are
        //       user-select:none now. (c) The redundant "Name & colour" row is gone
        //       from the annotation menu; both editors already own those settings.
        //       105/106 also stops the new restore from discarding the PREVIOUS
        //       pin's pending one — long-pressing two markers in a row left the
        //       first stranded as an orange dot.
        // 107/108 = press-and-hold drag out of Add marker actually works on
        //       Android. Root cause was NOT the hold timing: a non-passive touchmove
        //       listener registered inside pointerdown is IGNORED for the gesture in
        //       flight, because Chrome decides at touchstart whether the touch can be
        //       scrolled off the main thread. preventDefault returned silently, the
        //       grid scrolled, and the scroll cancelled the pointer stream. The
        //       blocker is now registered on the dialog at build time; the drag
        //       listens on document (the cell sits inside a hidden dialog and can
        //       lose pointer capture); and a cancelled stream no longer drops the
        //       icon -- the dialog stays aside and the next tap on the map places it.
        //       Selection is off across the whole annotation UI (inputs excepted):
        //       making only the cell unselectable just moved Chrome's long-press
        //       selection onto the heading. Undo/redo now use the owner's Font
        //       Awesome arrow, mirrored across the vertical axis for undo.
        // 109/110 = "the move handle appears but the marker will not move" (mobile).
        //       The host disc is a 20px target built for measure vertices, and its
        //       drag rides on document listeners registered inside touchstart --
        //       reliable with a mouse, a coin-toss under a fingertip. While the
        //       handle is up the PIN ITSELF is now draggable, so the finger moves the
        //       marker directly via Google's own (well-tested) marker dragging; the
        //       disc stays as the precise alternative and the handle now travels with
        //       the pin during a native drag. Ordinary touch dragging is still off,
        //       so a swipe across a pin still pans the map.
        // 111/112 = a long press now HANDS THE PIN TO THE FINGER instead of raising
        //       the disc. 110's fix could not work: Google's marker dragging only
        //       latches at touchstart, so a marker made draggable 450ms into a press
        //       ignores the finger already on it -- you had to lift and press again.
        //       The carry is driven from raw pointer events in maps-annotations.js
        //       (startPinCarry), with the map frozen for its duration. A hold that
        //       has travelled >12px is still a pan; the disc lives on in the options
        //       sheet. Verified on a device via maps1 before promotion.
        // 113 = three annotation fixes. (1) Finishing a marked region now ASKS FOR
        //       ITS NAME, the way a finished road and a dropped marker already do;
        //       blank is still allowed. (2) "Move label" was DEAD: the placement
        //       surface is guarded by busyToolLabel(), and the region editor holding
        //       the map made its own hand-off look like a second tool grabbing it
        //       ("You are still editing a region"). A hand-off now bypasses that
        //       guard, and an empty caption offers a name instead of refusing.
        //       (3) Annotations are CLIPPED to the map image on the exported sheet --
        //       a corner or marker outside the captured rectangle used to paint over
        //       the printed margin and title block.
        // 114 = the caption placement handles wear real SVG icons (rotate / drag /
        //       resize) instead of the font glyphs ↻ ⤢ ✜, which the phone drew from
        //       whichever fallback font it had, at that font's baseline -- off-centre
        //       in the circle, one of them an emoji. They were also 2px off the
        //       corner they mark: the 2px ring sat OUTSIDE the 34px box, so a 38px
        //       circle was centred as if it were 34. HANDLE_PX now feeds both the
        //       CSS and the maths, and the move disc darkened to #E64A19 (white on
        //       #FF5722 was ~3:1).
        // 115 = those handles 20% smaller -- 38px circle to 30px, 20px icon to 16px.
        //       Only HANDLE_PX and the svg rule move; positionHandles reads the
        //       constant, so the circles stay centred on their corners by itself.
        // 116 = 113-115 promoted to live, verified on a device via maps1 first.
        // 117/118 = a download records WHERE it was taken: the capture box centre and the
        //       on-screen zoom go to createDownloadOrder / logDownloadOutcome, and the
        //       admin panel's Downloads tab shows them (tap = open in Google Maps).
        //       Until now a sale said only which district, so "this is the wrong area"
        //       could not be checked against what the customer actually captured.
        // 119/120 = village boundaries now appear in a downloaded sheet. They are a canvas
        //       OverlayView on screen, never tiles, so the stitch never contained them and
        //       every download came out without them. Drawn in _dlmapComposeFinal under the
        //       annotations, honouring the layer toggle and MIN_ZOOM_FOR_GEOJSON.
        // 129 = "New regions" bottom sheet — port of the Android NewRegionsSheetController.
        //       A published region used to appear in silence; now a d4/d2 version bump is
        //       diffed against the previous localStorage copy and the additions are
        //       announced, grouped by region, tap to fly there.
        // 130 = new-regions sheet moved to the bottom-LEFT (the right is .fab-stack's)
        //       and Dismiss now hides it completely.
        //       🛑 THE REAL LESSON OF THIS BUILD: 129 was pushed THREE times without a
        //       bump. maps-newregions.js is fetched as '...?v=' + APP_VERSION, so the
        //       2nd and 3rd deploys landed at origin behind a cache key no browser
        //       would request again — the fixes were live and invisible. Verifying with
        //       a throwaway '?probe=' key proves origin has the bytes and proves
        //       NOTHING about what a browser gets. +1 on EVERY push, lazy files
        //       included; they ride this constant.
        // 131 = staging build with the preview data off.
        // 132 = PROMOTION of that build to live: the "new regions" sheet ships.
        // 134 = cookie-write hardening (staging-verified as 133): session cookies
        //       (no expires= — clock-skew immunity) + write-then-readback with a
        //       visible "cookies blocked" banner instead of a silently blank map
        //       storming 403s.
        // 136 = PROMOTION of staging 135: send a stable device id with the cookie
        //       call, so the sign-in device row the backend records (GISUserDevices,
        //       shown as a chip in the Android admin panel) is keyed per BROWSER
        //       instead of per User-Agent. A UA key mis-counts twice — two browsers
        //       sharing a UA collapse into one row, and a Chrome 151→152 update makes
        //       one browser look like a second device. NOT 135: live takes
        //       max(maps, maps1) + 1 on every push, promotions included.
        // 138 = PROMOTION of staging 137: a paid download survives the tab that bought
        //       it. The re-download entry is written when the PAYMENT clears rather than
        //       when the file saves, and Settings -> Downloads is seeded from the server
        //       (getPurchaseStatus.downloads, newest 10 within 7 days), so a render that
        //       dies — or a payment whose Razorpay callback never fires — still leaves
        //       a Get button. 6 of 37 paid downloads went silent in the 6 days to
        //       2026-08-20 and every one was unrecoverable, because the only record of
        //       the purchase lived in the localStorage of the tab that died. NOT 137:
        //       live takes max(maps, maps1) + 1, promotions included.
        // 139 = Demo Mode. A "DEMO MODE" pill (Claude Design 1b) in the unlock
        //       modal header opens demo.html — a standalone page showing ONE free
        //       watermarked plan (Alur, Tal. Umarga) from the public /demo/d1/
        //       CloudFront behavior. Separate page on purpose: it loads no Firebase,
        //       Razorpay or layer metadata, so it CANNOT reach paid tiles by any
        //       code path, and it opens instantly instead of pulling 2.6 MB of d*.bin.
        // 140 = Demo Mode is now the REAL app behind a ?demo=1 flag, not a separate
        //       page. Same interface, opacity slider, legends and annotations —
        //       the DP layer is filtered to ONE record, repointed at the public
        //       /demo/d1/ tiles, given a synthetic pid so the paywall sees it as
        //       owned, pan-locked to its own bbox, Download hidden, sign-in
        //       required. The standalone demo-app.js from 139 is deleted: a second
        //       map implementation could only drift from this one.
        // 141 = demo mode no longer shows "No Map Data Available". With one region
        //       and a pan lock, that dialog can only fire in a corner of the bbox
        //       outside the plan polygon — and it offers "Browse Available Regions",
        //       which is meaningless when there is exactly one.
        //       Also makes the demo sign-in a REAL gate: an anonymous session (which
        //       maps.html creates on every visit, per-origin) used to satisfy `user`
        //       in onAuthStateChanged and walk the visitor straight in, and the
        //       dialog's "Not now" made it dismissable anyway.
        // 142 = demo: two-finger zoom fixed, and a 3-second coach tip for the opacity
        //       slider. The zoom bug was strictBounds:true on a ~7x10 km box — below
        //       ~z13 the viewport cannot fit inside the restriction, so Google fought
        //       every pinch. Now centre-restricted with a minZoom floor instead.
        // 143 = demo: the search field is replaced by a banner naming the region, and
        //       an "Exit Demo" button returns to the normal map. Searching for a place
        //       is meaningless when the whole page is one region, and until now there
        //       was no way back out of demo mode short of editing the URL.
        // 144 = "Try Demo" moved out of the unlock modal's header and down beside
        //       "Not now". As a small pill in the top-left it was easy to miss, and it
        //       sat next to nothing a visitor was deciding about; the dismiss row is
        //       the moment they choose to walk away, which is the last chance to offer
        //       a look first. Outlined so it reads as an alternative to leaving rather
        //       than as a third thing competing with the two paid CTAs.
        // 145 = demo: zoom worked only after zooming out and back in. The map is built
        //       with maxZoom MAX_FREE_ZOOM (14) and the demo opened at zoom 14 — i.e.
        //       exactly at its own ceiling — so pinch-in was a no-op until the idle
        //       zoom-check happened to raise the cap. Now raised synchronously in
        //       _demoInitMap, and the demo opens at 13 so there is headroom regardless.
        // 146 = "Try Demo" and "Not now" centred as a pair on one line. Previously
        //       Try Demo was pinned left and Not now stretched across the remaining
        //       width, so the two read as unrelated. Centred together they read as two
        //       options at a single decision, with Try Demo first in reading order.
        // 147 = demo tiles were cached and then immediately thrown away. Every folder
        //       regex required a /dpplans/ segment, but demo tiles live at /demo/d1/,
        //       so _tileFolderFromUrl returned '' and _computeAllowedTileFolders never
        //       listed the demo folder — revokeTilesNotInFolderSet then deleted every
        //       demo tile above z14 on each purchase-status refresh. Hence "tiles
        //       aren't cached" and "tiles sometimes don't load when I zoom".
        // 149 = "I paid, the map won't open, it works if I refresh." A failed layer
        //       fetch was indistinguishable from a successful empty one: every caller
        //       did `if (!data) { xDataLoaded = true; return; }` and never retried, so
        //       one transient blip gave a whole session ZERO regions — no district
        //       resolves, the purchase never matches, zoom stays pinned at 14. Now
        //       retried up to 3x with backoff, with an honest banner if it truly fails,
        //       and a throw in the handler body can no longer disarm the zoom gate.
        // 150 = PROMOTION of the layer-fetch retry (149) to live. NOT 149: live takes
        //       max(maps, maps1) + 1, promotions included. This is the fix for the
        //       recurring "I paid, the map won't open, it works if I refresh" tickets:
        //       a failed layer fetch was recorded as a successful EMPTY one, so a single
        //       transient blip gave that session zero regions and the customer's own
        //       district never resolved.
        // 155 = PROMOTION of the support rework (154) to live. Contact Support now
        //       re-reads entitlement from the server before deciding, offers the real
        //       fix (purchase re-fetch + edge token re-issue + tile reload) to customers
        //       whose pass IS live, and requires a payment screenshot from those with no
        //       record. The whole dialog, markup included, moved to the LAZY
        //       maps-support.js — so the initial payload SHRANK despite the new feature.
        // 158 = BACKPORT (not a full promotion) of two guards from staging 157; the
        //       progress strip and pan toast in 157 stay on maps1 until they are proven.
        //       Overlays were being added to the map TWICE and the copy could never be
        //       removed. loadTileOverlay pushed a cached overlay unconditionally, and
        //       unloadTileOverlay removes with indexOf() — first occurrence only. The
        //       guard against that is dpTileStatus, but a layer refetch reallocates it
        //       all-false while dpOverlays still holds the live overlays, so the unload
        //       branch is skipped and every visible overlay is pushed again. The trigger
        //       is ordinary: the appConfig/dataVersions listener calls refetch() on EVERY
        //       layer publish, so each publish doubled the overlay stack for every open
        //       map, and a second publish tripled it — until the user reloaded.
        //       Confirmed on live 155 in the console: onMap 2 -> 4, unique 2.
        //       Also guards the worker result handler on results.X.length ===
        //       XLayerData.length: decisions[] is indexed positionally, so a result
        //       computed against a replaced array addresses the wrong records.
        // 163 = PROMOTION of staged layer loading (162) to live. The map no longer
        //       waits for all of d1.bin before it can draw anything: a ~6.6 KB index
        //       names every region's bounding boxes, the viewport picks the ones it
        //       needs, and only those per-region chunks are fetched (~26 KB for the
        //       opening view against 1,078 KB). The full d1.bin still downloads in the
        //       background and takes over the moment it lands, so every entitlement,
        //       export and eviction path still sees a COMPLETE layer — dpFast is its own
        //       layer type and never touches dpLayerData/dpDataLoaded.
        //       Also: the fast path no longer waits on the RTDB dataVersions read, which
        //       was costing 1.41s before a single layer byte was requested (measured
        //       4581ms -> 3169ms); a bottom progress strip reports the real byte
        //       percentage of the d1.bin stream; a toast names a region still arriving;
        //       and layer fetches dropped cache:'no-store', which had disabled the HTTP
        //       cache entirely for users whose ~3.8 MB localStorage write fails on quota.
        //       Verified on a real phone on mobile data before promotion.
        // 166 = PROMOTION of 165. Two things. (a) The download progress now also
        //       shows on the SPLASH, not just the bottom strip: the splash sits at
        //       z-index 99999 and does not lift until ~1500ms after the CloudFront
        //       cookie call plus a 500ms fade, so on anything faster than 3G the whole
        //       d1.bin download starts AND finishes underneath it - confirmed on a real
        //       phone on 4G, where everything worked but the bar was never seen.
        //       (b) A download now records how many annotations were baked into it.
        //       The Annotate tool has no export of its own (verified: no <a download>,
        //       no toBlob, no share, no fetch anywhere in maps-annotations.js) - its
        //       artwork reaches a customer ONLY through a paid Map Download, so this is
        //       the only signal that says whether Annotate helps earn a sale. Rides the
        //       existing logDownloadOutcome call; the Admin Panel's Downloads tab shows
        //       it as an 'annotated · N' chip.
        // 168 = PORT of the download-dialog sharpness hint from staging 167. The
        //       "Press & hold to check sharpness" pill was position:absolute inside
        //       #dlmap-preview-wrap, so it sat ON the map sheet and hid a strip of it
        //       exactly where a customer is trying to judge the thing they are about
        //       to pay for. It now sits above the preview box as a static teal chip.
        //       HTML/CSS only — this file is unchanged apart from the stamp, so live
        //       is NOT inheriting staging's number: max(166, 167) + 1.
        // 170 = PROMOTION of the missing-tile fix (staging 169) to live. NOT 169:
        //       live takes max(168, 169) + 1. loadTileWithCache returned null for
        //       every non-200, and both call sites read null as "retry as a plain
        //       <img>" — so a 404 was requested TWICE. Measured 2026-08-27/29/31:
        //       404s were 46-50% of all CloudFront traffic and browsers asked for
        //       ~72k distinct missing tiles ~398k times a day (5.55x each, the
        //       per-URL histogram piled onto EVEN counts). Successful tiles on the
        //       same path repeat 1.09x because a 200 is cached in IndexedDB.
        //       A TILE_ABSENT sentinel now separates "server says it is not there"
        //       from "the fetch failed", plus an in-memory negative cache. The
        //       403/stale-cookie path is untouched — a negative cache there would
        //       survive a purchase and lock a paying customer out.
        // 173 = PROMOTION of the adaptive tile cache + new-regions FAB fix (172). NOT 172:
        //       live takes max(170, 172) + 1. (a) The IndexedDB tile cap was a flat 500 MB,
        //       almost exactly ONE heavy day — the busiest genuine customer measured
        //       409 MB on 09 Sep — so the cap was reached, eviction trimmed to 400 MB,
        //       and revisiting an area viewed an hour earlier re-downloaded it. The cap is
        //       now a 1 GB CEILING sized down at runtime to half of
        //       navigator.storage.estimate().quota, because the real limit is per-device
        //       (Chrome ~60% of disk, Firefox ~2 GB, iOS Safari ~1 GB). Half, not all: the
        //       geojson DB, SW caches and localStorage share that budget. Also fixes
        //       _tileCacheBytes being incremented BEFORE the IDB transaction committed —
        //       a rejected write (quota) inflated the counter, which at a 1 GB cap would
        //       evict real tiles chasing bytes that were never stored.
        //       (b) The unlock FAB (z-index 2500) rendered ON TOP of the new-regions sheet
        //       (2100). Hidden via body.mmnr-open while the sheet is up, mirroring the
        //       existing body.dlmap-capturing rule rather than lowering the FAB out of the
        //       dialog band. Both verified on maps1 (172) before promotion.
        // 175 = PROMOTION of 174 to live. "No Map Data Available": Try Demo did nothing
        //       and the X would not close it. Both handlers were wired inside
        //       showZoomRestrictionDialog only, so a session whose first dialog was the
        //       no-data variant (zoom in over an area with no plan) had never attached
        //       them; only "Not now" worked. Now wireZoomRestrictShared(), called by both.
        // 181 = PROMOTION of the zoom-ceiling work (176-180) to live. A blank MinZoom/
        //       MaxZoom defaulted to 0-22, so the map dispatched z19-22 over pyramids that
        //       stop at 18 - 9,109 guaranteed 404s a day, 99% of them browsers, and blank
        //       space where the user expected detail. Blank now means the PUBLISHED 11-18
        //       range, and the ceiling is enforced inside setMapMaxZoom itself, because the
        //       zoom_changed handlers re-assert a blanket 21 on every tick and overrode any
        //       cap set anywhere else - that was the overshoot-then-snap-back. The ceiling
        //       comes from the SHEET under the cursor, never the merged district max:
        //       districtsolapur merges to 20 because of one Mangalwedha sheet, which is why
        //       Solapur outer could pass 18.
        //       A folder deeper than 18 MUST carry MaxZoom in its record or it is clipped.
        //       Survey of 2026-09-20: 31 records still need MaxZoom (Alandi Corporation 21,
        //       Paithan inner 20, Sangli Gaothan 21...) and 10 need MinZoom (three
        //       PMRDA/Satara folders start at 8). 882 of 924 blanks are genuinely 11-18.
        // 195 = Video tutorial (youtu.be/y02IQpR2GLo). "Watch tutorial" pill between
        //       Try Demo and Not now in the unlock dialog plays the video IN PLACE of the
        //       plan cards (Back to plans restores them); Settings -> Support gets a
        //       "Video tutorial" entry opening it in a pop-up. Iframe built on click,
        //       destroyed on every close path (MutationObserver on .open).
        // 196 = The "Watch tutorial" pill now TOGGLES: while the video shows it turns
        //       green and reads "View plans". The separate "Back to plans" link above
        //       the player is gone - one control, in the pinned row that never scrolls.
        // 198 = District bounds index (districtBboxes) now loads from the CDN file
        //       data/database/d5.bin via getCachedOrFetchLayer, versioned by layer_bbox,
        //       instead of reading the RTDB node on every visit without a warm cache.
        //       RTDB stays as the fallback if the file cannot be fetched.
        // 199 = 198 fix: getCachedOrFetchLayer resolves null on a failed fetch instead of
        //       rejecting, so d5 unavailable now reaches the RTDB fallback (was: empty index
        //       for the whole session). Caught by blocking d5 in Edge before promotion.
        // 201 = Zoomed-out overview: below zoom 11 the map showed bare satellite with no
        //       sign that plans exist. One merged, blurry z8-10 pyramid of every web plan
        //       (scripts/build-overview-tiles.py, manifest data/coverage/overview.json) now
        //       draws under the plan layers. Manifest fetched only on the first zoom-out.
        // 203 = Download Map: the free re-download ("Get" under Settings -> Downloads)
        //       worked signed out — history is per-browser localStorage and nothing on that
        //       path checked sign-in. Rows now carry the owner's email; the list and
        //       _dlmapRegenerate show/allow only the signed-in account's own rows.
        //       Download Map now needs sign-in BEFORE the viewfinder/preview (was: only at
        //       Pay); signing in from that prompt resumes straight into the viewfinder.
        //       Fix: the Pay button stayed on "Processing…" after the sign-in prompt, a
        //       cancelled checkout or a payment error (busy-off never restored the label).
        // 205 = New tutorial video (Oct 2026), two cuts: a phone held upright gets the 9:16
        //       cut (youtu.be/qbSxuKb0UfE), every other screen the 16:9 cut
        //       (youtu.be/UO_Rqp_J1nw). Replaces y02IQpR2GLo in the unlock dialog's
        //       "Watch tutorial" and Settings -> "Video tutorial" (now "4 min"). The tall
        //       player is capped to the screen height. Pop-up heading follows the domain.
        // 207 = Contact Support refuses a message that says nothing (a customer sent "." on
        //       2026-10-15). Needs 10+ letters/digits (any script), 3+ letters, 4+ different
        //       characters; on Send it shows a red note under the box instead of an alert, and
        //       the Send button is never disabled. Same rule enforced by sendSupportRequest.
        //       Staged as maps-support.js (the live page keeps maps-support.js).
        // 209 = Confirm the region before paying. A customer wanting Palghar/Vasai-Virar
        //       subscribed to Osmanabad/Dharashiv (2026-10-16) — the region was in the title,
        //       the sign-in prompt and Razorpay, and nobody read it. Subscribe / 7-Day now
        //       open a confirm step in the plan cards' place, themed on the owner's mockup
        //       "B - Region hero": the region large in a dark-teal card (fitted to two lines,
        //       "(Updated ...)" on its own line), what the pass covers, price, and "Confirm &
        //       pay" - the only button that starts checkout. "Change region" opens the Regions
        //       browser. The Regions-list Buy badges open this paywall instead of paying.
        // 210 = 209 fix: with the footer hidden during the confirm step, the Try Demo / Watch
        //       tutorial / Not now row sat on the dialog's very bottom edge on phones. It now
        //       gets its own bottom padding (and the safe-area inset) and a divider above.
        // 220 = Razorpay checkout.js preloaded (price dialog / alongside createOrder) by one
        //       shared loadRazorpay(), so the payment window opens without a second wait.
        // 221 = 220 re-keyed: 220 was pushed twice (APP_VERSION fixed on the 2nd), so
        //       browsers that pinned the first ?v=220 kept showing 219.
        // 222 = order servers woken ({ warmup: true }) when the price dialog opens, so the
        //       3-4 s cold boot of createOrder / createSubscription is over before Pay.
        // 226 = Splash handoff "Mascot keeps watch". When the map is ready the words and the
        //       white card fade and the mascot glides from the card into a small white badge
        //       above the left end of the bottom bar (#mm-badge), where it stays. Decorative:
        //       no tap, pointer-events:none, z-index 990 so every bar, sheet and dialog covers
        //       it; hidden in embed/demo, while measuring, while capturing a download and
        //       under the new-regions sheet. Only the mascot moves (a transform). The badge's
        //       only motion is a one-shot blink every ~9 s from a timer, never a CSS loop.
        //       Returning visitors (no splash) get a fade-in. Reduced motion = old fade.
        // 227 = The mascot lands in the search bar's left end instead of the bottom-left
        //       corner, so it takes no map space on phones (owner, 2026-10-24). Its slot is
        //       always laid out, so nothing shifts when it lands; hidden in demo mode.
        // 229 = "Works on your phone" sheet: every Google Play link first explains that the
        //       website works in any phone browser with the same Google login and that the
        //       Android app is a separate purchase (real captures of this site in a phone
        //       frame, QR on a computer); "I still want the Android app" goes on to the store.
        //       New "Phone or iPhone?" hint card beside the Android / Windows ones. On a phone
        //       the price dialog now scrolls as a whole with only Try Demo / Not now pinned
        //       (the pinned footer had hidden the Subscribe buttons on 360-390px phones).
        // 230 = The sheet shows on EVERY Google Play tap (229 skipped it after "I still want the
        //       Android app", which read as "worked once"); on Android that link opens the Play
        //       Store app via intent:// in the same tab instead of stacking play.google.com tabs.
        //       "Install it as a web app" button on Android phones (browser install prompt, else
        //       menu steps). iPhone: no Android-app card or link, no install offer.
        // 232 = Signed-out customers can find their way back (a buyer signed in on a phone, the
        //       computer was signed out, and its paywall gave no sign of it: "my purchase is lost").
        //       Paywall: an orange "Not signed in · Sign in" pill in the header, in place of the
        //       region line that only repeated the title (+9px, Contact Support still fits). Signed
        //       out by another device: the dialog says the purchases are safe and offers "Use on this
        //       computer instead" (takes the session back, no popup); after "Stay signed out" the
        //       top-bar button turns orange ("Signed out · Sign in"; an orange circle with a dot on a
        //       phone) and the pill names the account, masked. A deliberate sign-out forgets it.
        // 233 = Google's sign-in screen names our site: authDomain is login.dpplans.com on
        //       dpplans.com and login.mapmagician.in on mapmagician.in (maps1.html firebaseConfig),
        //       not sodium-hour-256110.firebaseapp.com.
        // 234 = Signed in: the paywall header shows "Signed in as <email>" (a calm chip) in place of
        //       the repeated region line (owner's idea, 2026-11-15); a tap opens Google's account
        //       chooser. The pill/chip is one line always, so the header height never changes.
        // 235-238 = Google account sheet (One Tap over FedCM) instead of the sign-in window, with a
        //       "Opening Google sign-in…" card and a ?signindebug=1 panel. REMOVED in 239 on the
        //       owner's call (2026-11-15): unreliable (Google hides the sheet after it is closed and
        //       doesn't tell the page; the paywall pill kept falling back to a new window).
        // 239 = Same code as 234: Sign in = the Google sign-in window everywhere (via
        //       login.dpplans.com / login.mapmagician.in, "continue to MapMagician").
        // 241 = A page load no longer asks getCloudFrontCookies for a new token when the jar's
        //       token was issued to this same user under 2 h ago (it still expires 3 h after
        //       issue, and the 1-min tick still renews it 15 min early). The first purchase
        //       fetch then re-issues if the token's districts differ from what the user owns.
        //       Logs 2026-11-24: half of all web issuances repeated one under 2 h old.
        // 243 = Download Map prints saved Measure Length / Measure Area results (line, area,
        //       vertex dots, distance and area labels) — they showed in the capture box but
        //       were never drawn on the sheet (owner report 2026-12-01). And Download Map
        //       refuses to open while a road / region / text / measurement is unfinished
        //       ("You are still drawing a road — tap Done (or Cancel) first"): an unfinished
        //       drawing also showed in the box and was missing from the sheet. Staging loads
        //       maps-annotations.js (exposes busyTool()); promotion copies it to
        //       maps-annotations.js and keeps live's sc.src = 'maps-annotations.js'.
        // 245 = Locked regions, the iPhone app's look (owner 2026-12-05: "can we draw a smooth joining
        //       polygon ... display the click to unlock diagonally on the region", "i need the lock to
        //       be less intrusive than conveying pay me", then "lets try this on the website maps1"):
        //       each locked plan region gets a smooth outline (a band of its colour inside the edge,
        //       a faint hatch; regions that touch in contrasting colours) up to zoom 14, and a quiet
        //       "Click to unlock" label in its colour, always wholly inside it, shrinking as you zoom
        //       out; PMRDA-size regions get several small ones. Click = Unlock dialog. All of it is in
        //       maps-locks.js + data/region-outlines.json, loaded once the plans are in (_loadLocks).
        //       Promotion copies it to maps-locks.js and keeps live's sc.src = 'maps-locks.js'.
        // 246 = On dpplans.com (a separate build with no data/ folder) the outlines are fetched from
        //       www.mapmagician.in, as LAYER_JSON_BASE does: 245 got a 404 there and drew nothing.
        // 247 = data/region-outlines.json rebuilt after the owner made Pune and PMRDA continuous (2026-12-05:
        //       Saswad + Lonavla town plans -> PMRDA, PMRDA's Khadakwasla sheet -> Pune); new ?v= so it reloads.
        // 248 = A click / tap anywhere inside a locked region's drawn outline opens its Unlock dialog, as its
        //       label does (owner 2026-12-06, the iPhone the same); a hand cursor over it on a desktop.
        // 249 = live maps (the promotion of 245-248).
        // 250 = The labels say "Click to unlock" wherever a mouse or trackpad is at hand (any-pointer: fine: a PC,
        //       a touch-screen laptop, an iPad with a trackpad), "Tap to unlock" on touch only (owner 2026-12-06);
        //       re-drawn when a mouse is plugged in or out.
        // 251 = live maps (the promotion of 250).
        // 252 = The locked-region labels 10 % bigger in a window 600 px or more both ways (a computer), 20 % on
        //       a phone (owner 2026-12-06: "on pc check my browser its almost good but can be 10% larger").
        // 253 = live maps (the promotion of 252).
        // 254 = A region row in the search (PMRDA (Draft), Pune (Updated 05/11/2026)) frames the region on the
        //       map, zoom 10-13 (16 owned), centred where the plan reads that region (owner 2026-12-06: "they
        //       show up in search but on click does not move to map"); the places list beside it on a computer.
        // 256 = Pune airport height zones (PMRDA CCZM, lines + "P2 · 637 m" labels) on the map, part of the
        //       Village Boundary layer and printed by Download Map: maps-zones.js, data from AWS
        //       dpplans/0geojson_dontUnzip/pune_airport_cczm.zip (owner 2026-12-06: "funnel zone should be on
        //       all 3 platforms"; the Android and iPhone apps the same).
        // 258 = The apps' new theme (owner's mock-ups 2026-12-06, owner 2026-12-08: "website should be online
        //       with those"): Look tokens in maps1.html :root; lavender region browser with white 22px cards,
        //       green owned card + "Web Pass · N left" chip, Choose Village rows; paywall with lavender head,
        //       white plan cards, pill buttons, bottom card on phones; white rounded-square map buttons;
        //       neutral disclaimer (CSS only - its "I Agree" hash is unchanged), sign-in/out, support and
        //       premium-white Settings. Look only: texts, ids, prices and flow unchanged.
        // 259 = Theme follow-ups: Annotate chooser in the Look (coloured tool tiles, white row cards;
        //       maps-annotations.js tags it .ann-chooser + data-tool); Settings DP links no longer drawn as
        //       cards; region-mismatch / base-plan / village dialogs on the new head (blue icon tile, blue
        //       pill); confirm step's button blue; region chips one line; side-panel shadow only while open.
        // 260 = iPhone app linked (App Store): Unlock + village footers show a separate-purchase note and
        //       the iPhone / Android app cards together; "Web access only" warnings name the iPhone app;
        //       App Store rows in Settings > Get the App and the Install dialog.
        // 261 = Owner 2026-12-08: no separate-purchase note row in those footers; an App Store link now
        //       opens the "Works on your phone" sheet first, like a Play link, and the sheet names the
        //       app that was tapped ("The iPhone app is a separate purchase" + "I still want the iPhone app").
        // 262 = Owner 2026-12-08: those footers slide again (one card at a time on phones), Android then
        //       iPhone; the iPhone card replaces the Windows one.
        // 263 = "Works on your phone" sheet on dpplans.com says DPplans.com / www.dpplans.com and its QR
        //       opens https://www.dpplans.com/maps (switch in maps1.html's ON_DPPLANS block).
        // 264 = LIVE: promote staging 263 - the apps' new theme (258-259), iPhone app linked beside Android
        //       (260-262), 'Works on your phone' sheet names dpplans.com there (263).
        // 265 = Owner 2026-12-12: "Load Old Maps" shows on the FIRST visit after an old plan is published (a
        //       returning visitor got it only on the next page load: the button's polygons kept the saved
        //       list), and it carries the old plan's own name: the sheet's new buttonName column in
        //       oldDPPlanGIS, e.g. "Load Bengaluru 2015"; blank = "Load Old Maps". It also stays while the
        //       old plans are shown, as in the apps, so there is always a way back.
        // 266 = LIVE: promote staging 265.
        // 267 = Bought on one computer, locked on another (owner 2026-12-14). Contact Support tapped while
        //       signed out: the sign-in prompt says "Already bought Pune? Sign in ... and it will unlock
        //       here", and after it an owner sees "Pune is unlocked - it was locked because you were not
        //       signed in on this computer" instead of the support form. Paywall pill: "Already bought?
        //       Sign in" (same single line, same height). The paywall never shows or stays open for a
        //       region the signed-in account owns, and "Not now" on that prompt goes back to the paywall
        //       (the map used to stay frozen).
        // 268 = Phone Back on the support form or that sign-in prompt, then "Not now" on the paywall, left the
        //       website: the Back press's history entry is now counted (dialog observer in maps1.html).
        // 269 = Owner 2026-12-14: Contact Support was below the visible part of the paywall on phones; it is
        //       now in the pinned Try Demo / Not now row, and the title drops "(Updated ...)" to save a line.
        //       Support > Billing lists your own regions first, marked "Purchased"; Next on one says it was
        //       locked because you were not signed in, and to check it on the map before writing.
        // 270 = A reopened tab could show an old page with the new script (owner's phone 2026-12-14: "Ver -269"
        //       on a page from before 260, so Contact Support was still hidden). It now repairs itself, below.
        //       Test: scripts/test_old_page_new_script.py.
        // 271 = Support: "View the map" / "Close & view the map" move the map to that region's first place, zoom 16.
        // 272 = LIVE: promote staging 267-271.
        // 273 = Support > Billing: "Are these the same region?" (Pune / PMRDA) no longer skips the payment
        //       screenshot; every choice now goes through one route (showBillingStep in maps-support.js).
        //       Test: scripts/test_support_billing.py.
        // 274 = LIVE: promote staging 273.
        var APP_VERSION = '274';

        // An old PAGE with this newer script: Chrome reopens a tab from its own saved copy of the page
        // without asking the website, and sw.js (no-store) never updates that copy. Its script tag then
        // names an older ?v=, for which the website sends the current file. So: save the page afresh and
        // load it again, once. On dpplans.com the saved copy is also renewed after each new version.
        (function () {
            const m = /([^\/?]+)\?v=(\d+)/.exec((document.currentScript || {}).src || '');
            if (!m) return;
            const url = location.href.split('#')[0];
            const savePage = () => fetch(url, { cache: 'reload' }).then(r => r.ok ? r.text() : '');
            // Until a reopened tab has finished loading, Chrome answers even 'reload' from its saved copy.
            const afterLoad = (fn, ms) => document.readyState === 'complete' ? setTimeout(fn, ms)
                : window.addEventListener('load', () => setTimeout(fn, ms));
            if (Number(m[2]) < Number(APP_VERSION)) {
                let last;
                try {
                    last = Number(sessionStorage.getItem('mm_page_fix')) || 0;
                    sessionStorage.setItem('mm_page_fix', String(Date.now()));
                } catch (e) { last = Date.now(); }
                if (Date.now() - last < 60e3) return;   // never twice in a row
                afterLoad(() => savePage().then(async (html) => {
                    if (!html.includes(m[1] + '?v=' + APP_VERSION)) return;   // the website has no newer page yet
                    try {
                        for (const k of await caches.keys()) await (await caches.open(k)).delete(url, { ignoreSearch: true });
                    } catch (e) {}
                    location.reload();
                }).catch(() => {}), 0);
            } else if (navigator.serviceWorker && navigator.serviceWorker.controller && !/\.html$/.test(location.pathname)) {
                // (.html pages are kept by sw.js itself, stamped with their age: leave those alone.)
                afterLoad(() => {
                    const mark = APP_VERSION + ' ' + url;
                    try {
                        if (localStorage.getItem('mm_page_saved') === mark) return;
                        savePage().then(html => { if (html) localStorage.setItem('mm_page_saved', mark); }).catch(() => {});
                    } catch (e) {}
                }, 5000);
            }
        })();

        // --- Auth & Payment ---
        const googleProvider = new firebase.auth.GoogleAuthProvider();
        googleProvider.setCustomParameters({ prompt: 'select_account' });
        const functions = firebase.app().functions('asia-south1');
        let currentUser = null;
        const ADMIN_EMAIL = "himanshududhankar@gmail.com";
        const activePurchases = new Map(); // productId → { expiry, plan }
        const cachedPricing = new Map();   // productId → price (pre-fetched at startup)
        const activeSubscriptions = new Map(); // productId → subscription metadata from GISWebSubscriptions
        const cachedSubPricing = new Map(); // productId → { weeklyPrice } (pre-fetched at startup)
        let cachedIdToken = null; // Firebase ID token for tile proxy auth
        let pendingPurchase = null; // { productId, regionName } — set when buy clicked before login
        let pendingVillageAfterDP = null; // villageItem — set when village needs DP purchase first
        let pendingSupportOpen = null; // {district, returnToPaywall} — set when support clicked before login
        let currentSessionId = null;  // Single-session enforcement
        let sessionListenerRef = null; // Firebase .on() ref for session changes
        var purchaseListenerRef = null; // Firebase .on() ref for realtime purchase updates

        // Anonymous sign-in is handled in onAuthStateChanged (after session restoration)

        // Auth dialog button handlers
        document.getElementById('auth-dialog-signin').addEventListener('click', () => {
            document.getElementById('auth-dialog-overlay').classList.remove('open');
            triggerGoogleSignIn();
        });
        document.getElementById('auth-dialog-cancel').addEventListener('click', () => {
            document.getElementById('auth-dialog-overlay').classList.remove('open');
            pendingPurchase = null;
            supportSignInAbandoned();
        });

        // Contact Support was tapped while signed out and the sign-in was not finished ("Not now", or
        // the Google popup closed). Coming from the paywall, go back to it: the paywall switches the map
        // off while it is open, so just closing the prompt left the map frozen.
        function supportSignInAbandoned() {
            const ps = pendingSupportOpen;
            pendingSupportOpen = null;
            if (!ps || !ps.returnToPaywall) return;
            if (ps.district) showZoomRestrictionDialog(ps.district);
            else enableMapInteraction();
        }

        // Floating button click — dynamic: sign-in or unlock region
        var _floatingBtnMode = 'signin'; // 'signin' or 'unlock'
        var _floatingBtnDistrict = null;
        document.getElementById('floating-signin-btn').addEventListener('click', function() {
            if (_floatingBtnMode === 'unlock' && _floatingBtnDistrict) {
                // Show paywall dialog — it handles sign-in internally via buyRegion/subscribeRegion
                showZoomRestrictionDialog(_floatingBtnDistrict);
            } else {
                triggerGoogleSignIn();
            }
        });

        // Trigger sign-in via Firebase popup (works on all domains without extra OAuth config)
        // True only between the user starting a sign-in and the auth listener seeing it.
        // A session RESTORED on page load never sets it — see the account overlay below.
        var _userSignInInProgress = false;
        // When a signed-out visitor signed in on this page (0 = was already signed in, or only switched
        // account). Contact Support then knows why a region they own was locked a moment ago.
        var _signedInAt = 0;
        function triggerGoogleSignIn() {
            _userSignInInProgress = true;
            const wasSignedOut = !currentUser || currentUser.isAnonymous;
            firebase.auth().signInWithPopup(googleProvider).then(() => {
                _signedInAt = wasSignedOut ? Date.now() : 0;
            }).catch(err => {
                _userSignInInProgress = false;
                console.error('Login failed:', err);
                if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
                    alert('Sign-in could not be completed. Please try again.');
                }
                // cancelled-popup-request = a second popup replaced this one, so a sign-in is still open.
                if (err.code !== 'auth/cancelled-popup-request') supportSignInAbandoned();
            });
        }

        // Auth state listener
        firebase.auth().onAuthStateChanged(user => {
            // Downloads history is account-scoped — redraw it for whoever is now signed in.
            try { _dlmapRenderHistory(); } catch (e) {}
            // In embed mode, skip all auth UI/session/purchase logic — just load tiles
            if (isEmbedMode) {
                currentUser = user;
                if (!user) {
                    firebase.auth().signInAnonymously().catch(function() {});
                } else {
                    _issueCfCookiesForUser(user);
                }
                if (user) _setEntitlementsKnown(); // embed has no purchase logic to wait for
                return;
            }

            // 🛑 DEMO MODE: a REAL account is required before anything renders.
            // Checking `user` alone is not enough — maps.html signs every visitor
            // in ANONYMOUSLY to fetch CloudFront cookies, and that session persists
            // per-origin, so anyone who has opened the normal map arrives here
            // already "signed in" and walks straight into the demo without ever
            // being asked. Returning here also stops the layer/purchase/session
            // machinery from running behind the dialog.
            if (isDemoMode && (!user || user.isAnonymous)) {
                currentUser = user;
                _demoRequireLogin();
                return;
            }

            currentUser = user;
            const profileBtn = document.getElementById('profile-btn');
            const profileIcon = document.getElementById('profile-btn-icon');

            const profileSvg = document.getElementById('profile-btn-svg');

            // Floating button — will be updated by updateRegionStatus() on next idle
            // For immediate feedback: hide if signed in (updateRegionStatus will show unlock if needed)
            var floatingSignin = document.getElementById('floating-signin-btn');
            if (floatingSignin) {
                if (user && !user.isAnonymous) floatingSignin.style.display = 'none';
                else floatingSignin.style.display = 'flex';
            }
            // Update settings panel account section
            var settingsSignedOut = document.getElementById('settings-signed-out');
            var settingsSignedIn = document.getElementById('settings-signed-in');
            if (user && !user.isAnonymous) {
                settingsSignedOut.style.display = 'none';
                settingsSignedIn.style.display = 'block';
                document.getElementById('settings-user-email').textContent = user.email || '';
            } else {
                settingsSignedOut.style.display = 'block';
                settingsSignedIn.style.display = 'none';
            }
            // Preview already open (signed in from the Pay prompt, or a session that began
            // before this build): its credits were read signed out — re-read and redraw.
            if (user && !user.isAnonymous && _dlmapSession && _dlmapSession.phase === 'preview') {
                var _dlS = _dlmapSession;
                _dlmapFetchCredits().then(function(c) {
                    if (_dlmapSession !== _dlS || _dlS.running) return;
                    _dlS.credits = c;
                    if (!document.getElementById('dlmap-pay-btn').classList.contains('busy')) _dlmapRefreshPayButton();
                });
            }
            // Download Map was tapped signed out — resume it now that they're signed in.
            if (user && !user.isAnonymous && _dlmapResumeAt && Date.now() - _dlmapResumeAt < 5 * 60e3) {
                _dlmapResumeAt = 0;
                setTimeout(function() { try { startDownloadMapFlow(); } catch (e) {} }, 300);
            }

            if (user && !user.isAnonymous) {
                // Signed in again: the "signed out by another device" note has done its job.
                forgetSignedOutAccount();
                // Google-signed-in user — show avatar or initial
                profileBtn.classList.add('signed-in');
                profileSvg.style.display = 'none';
                if (user.photoURL) {
                    profileIcon.textContent = '';
                    const avatarImg = document.createElement('img');
                    avatarImg.src = user.photoURL;
                    avatarImg.referrerPolicy = 'no-referrer';
                    profileIcon.appendChild(avatarImg);
                    profileBtn.style.background = 'none';
                } else {
                    profileIcon.textContent = user.displayName ? user.displayName.charAt(0) : 'U';
                    profileBtn.style.background = '#e8f5e9';
                    profileBtn.style.color = '#2E7D32';
                    profileIcon.style.fontSize = '14px';
                }
                profileBtn.title = user.displayName || user.email;
                _issueCfCookiesForUser(user);
                if (user.email) registerSession(user.email);

                // Realtime listener: re-fetch when purchases change server-side (admin refund, webhook, etc.)
                var emailKey = user.email.replace(/\./g, ',');

                // Analytics: tag the signed-in user + domain-derived props
                try {
                    var emailDomain = (user.email.split('@')[1] || '').toLowerCase();
                    mmAnalytics.setUserId(emailKey);
                    mmAnalytics.setUserProperties({
                        auth_method: 'google',
                        email_domain: emailDomain
                    });
                    mmAnalytics.clarityTag('auth', 'google');
                    mmAnalytics.clarityTag('email_domain', emailDomain);
                } catch (e) {}
                if (purchaseListenerRef) purchaseListenerRef.off();
                purchaseListenerRef = firebase.database().ref('GISWebOneTimePurchases/' + emailKey);
                var purchaseListenerSkipFirst = true; // Skip the initial .on() callback
                purchaseListenerRef.on('value', function() {
                    if (purchaseListenerSkipFirst) { purchaseListenerSkipFirst = false; return; }
                    // Data changed server-side (webhook write, another device, admin override).
                    // fetchPurchaseStatus re-issues the mmp-token and rebuilds the DP overlays
                    // when the entitlement set actually changed — see syncEdgeToEntitlements.
                    fetchPurchaseStatus(true).then(function() {
                        updateRegionStatus();
                    });
                    fetchSubscriptionStatus();
                    fetchPurchaseHistory();
                });

                // Modal "Loading your account..." while purchases load — but only when the
                // user just signed in, or something is waiting to resume on the result (a
                // purchase or support form started before login). A session restored on a
                // page reload used to get it too: a ~1 s modal over a map that was already
                // usable. The startup paywall re-check waits on _entitlementsKnown instead.
                const authLoadingOverlay = document.getElementById('payment-loading-overlay');
                const showAccountLoading = _userSignInInProgress || !!pendingPurchase || !!pendingSupportOpen;
                _userSignInInProgress = false;
                if (showAccountLoading) {
                    document.getElementById('payment-loading-text').textContent = 'Loading your account...';
                    document.getElementById('payment-loading-sub').textContent = user.email || '';
                    authLoadingOverlay.classList.add('open');
                }

                // Fire-and-forget: delete this user's expired purchases server-side.
                // Bounded to the caller's own emailKey; runs once per session.
                if (!window.__cleanupFiredThisSession) {
                    window.__cleanupFiredThisSession = true;
                    functions.httpsCallable('cleanupMyExpiredPurchases')()
                        .catch(function(err) { console.warn('Self-cleanup failed:', err && err.message); });
                }

                // Wait for purchases to load, THEN resume pending actions
                fetchVillagePurchases(); // also load village purchase status
                fetchSubscriptionStatus(); // load subscription metadata
                fetchPurchaseHistory(); // load purchase history for sidebar
                fetchPurchaseStatus(true).then(function() {
                    _setEntitlementsKnown();
                    authLoadingOverlay.classList.remove('open');
                    // Reset overlay text for future payment use
                    document.getElementById('payment-loading-text').textContent = 'Preparing your payment...';
                    document.getElementById('payment-loading-sub').textContent = '7-Day Pass';

                    // Resume pending purchase after purchases are loaded
                    if (pendingPurchase) {
                        const pp = pendingPurchase;
                        pendingPurchase = null;
                        if (pp.purchaseType === 'village') {
                            buyVillage(pp.villageName);
                        } else if (pp.purchaseType === 'subscription') {
                            subscribeRegion(pp.productId, pp.regionName);
                        } else {
                            buyRegion(pp.productId, pp.regionName);
                        }
                    }
                    // Resume pending support form
                    if (pendingSupportOpen) {
                        const ps = pendingSupportOpen;
                        pendingSupportOpen = null;
                        openSupportForm(ps.district, ps.returnToPaywall, true);
                    }
                }).catch(function() {
                    _setEntitlementsKnown();
                    authLoadingOverlay.classList.remove('open');
                    document.getElementById('payment-loading-text').textContent = 'Preparing your payment...';
                    document.getElementById('payment-loading-sub').textContent = '7-Day Pass';
                });
            } else if (user && user.isAnonymous) {
                // Anonymous user — fetch cookies first, then load tiles
                profileBtn.classList.remove('signed-in');
                profileSvg.style.display = '';
                profileIcon.innerHTML = '';
                profileIcon.textContent = 'Sign In';
                profileBtn.style.background = '#e3f2fd';
                profileBtn.style.color = '#1976D2';
                profileBtn.title = 'Sign in';
                villagePurchases.clear();
                clearAllLayersOfType(villageOverlays);
                villageTileStatus = Array(villageLayerData.length).fill(false);
                updateVillageMarkerStyles();
                try {
                    mmAnalytics.setUserProperties({ auth_method: 'anonymous' });
                    mmAnalytics.clarityTag('auth', 'anonymous');
                } catch (e) {}
                _issueCfCookiesForUser(user);
                _setEntitlementsKnown(); // anonymous web visitors hold no purchases
            } else {
                profileBtn.classList.remove('signed-in');
                profileSvg.style.display = '';
                profileIcon.innerHTML = '';
                profileIcon.textContent = 'Sign In';
                profileBtn.style.background = '#e3f2fd';
                profileBtn.style.color = '#1976D2';
                profileBtn.title = 'Sign in';
                activePurchases.clear();
                _demoSeedPurchase();
                activeSubscriptions.clear();
                villagePurchases.clear();
                cachedIdToken = null;
                clearSession();
                // Hide purchases and close settings panel if open
                var purchSec = document.getElementById('settings-purchases-section');
                if (purchSec) purchSec.style.display = 'none';
                var sp = document.getElementById('settings-panel');
                var so = document.getElementById('settings-overlay');
                if (sp) sp.classList.remove('open');
                if (so) so.classList.remove('open');
                // Detach pricing listener to prevent unnecessary reads
                if (typeof pricingListenerRef !== 'undefined') pricingListenerRef.off();
                if (typeof subPricingRef !== 'undefined') subPricingRef.off();
                // Clear village tiles (don't load tiles yet — signInAnonymously will trigger cookie fetch + tile load)
                clearAllLayersOfType(villageOverlays);
                villageTileStatus = Array(villageLayerData.length).fill(false);
                updateVillageMarkerStyles();

                // Clear CloudFront cookies on sign-out
                cfCookiesReady = false;
                try { localStorage.removeItem(CF_META_KEY); } catch (e) {}
                document.cookie = `CloudFront-Policy=; domain=${COOKIE_DOMAIN}; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
                document.cookie = `CloudFront-Signature=; domain=${COOKIE_DOMAIN}; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
                document.cookie = `CloudFront-Key-Pair-Id=; domain=${COOKIE_DOMAIN}; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
                document.cookie = `mmp-token=; domain=${COOKIE_DOMAIN}; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;

                // Demo mode asks for a real account instead. An anonymous session
                // satisfies every signed-in check in this file, so signing in
                // anonymously here would walk the visitor straight past the gate.
                if (isDemoMode) {
                    _demoRequireLogin();
                } else {
                    // Sign in anonymously for free tile access
                    firebase.auth().signInAnonymously().catch(err => {
                        console.error('Anonymous sign-in failed:', err);
                    });
                }
            }
        });

        // Fetch CloudFront signed cookies after login, with auto-refresh
        let cfCookieRefreshTimer = null;
        let _cfCookieInFlight = null;   // single-flight: concurrent callers share one request
        let _cfGrantedPids = null;      // productIds granted by the token currently in the jar

        function _sleep(ms) {
            return new Promise(function(r) { setTimeout(r, ms); });
        }

        // Re-arm the pre-expiry auto-refresh. Deliberately OUTSIDE the fetch try/catch:
        // if the timer is only armed on success, one failed refresh silently ends
        // auto-refresh for the whole session.
        function scheduleCfCookieRefresh(expiresAt) {
            if (cfCookieRefreshTimer) clearTimeout(cfCookieRefreshTimer);
            const refreshIn = expiresAt
                ? expiresAt - Date.now() - 3600000   // 1 hour before expiry
                : 300000;                            // fetch failed outright — try again in 5 min
            cfCookieRefreshTimer = setTimeout(function() {
                fetchCloudFrontCookies();
            }, Math.max(60000, refreshIn));
        }

        // Shown when the browser refuses our cookie writes — tiles cannot work without
        // cookies, so name the cause instead of leaving a silently blank map that
        // hammers 403s (one such client sent 15k requests in 8 minutes, all wasted).
        function showCookiesBlockedBanner() {
            if (document.getElementById('mm-cookies-blocked')) return;
            var b = document.createElement('div');
            b.id = 'mm-cookies-blocked';
            b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:100000;background:#b91c1c;color:#fff;padding:10px 16px;font:14px "Segoe UI",Roboto,Arial,sans-serif;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);';
            b.textContent = 'Map tiles cannot load because your browser is blocking cookies. Please allow cookies for this site, then reload the page.';
            document.body.appendChild(b);
        }
        function hideCookiesBlockedBanner() {
            var b = document.getElementById('mm-cookies-blocked');
            if (b) b.remove();
        }

        function writeCfCookies(data) {
            // Session cookies — deliberately NO expires= attribute. CloudFront enforces
            // the real expiry from its OWN clock via the signed policy, so the attribute
            // buys nothing and silently loses users: a device clock ahead of the server
            // by more than the TTL makes the server-derived expires= already-past, and
            // the browser drops the cookie at write time. Confirmed 2026-08-14: sessions
            // 403ing on every tile from the very first request, some across 13 separate
            // visits, while the backend issued cookies to them successfully each time.
            document.cookie = `CloudFront-Policy=${data['CloudFront-Policy']}; domain=${COOKIE_DOMAIN}; path=/; secure; samesite=none`;
            document.cookie = `CloudFront-Signature=${data['CloudFront-Signature']}; domain=${COOKIE_DOMAIN}; path=/; secure; samesite=none`;
            document.cookie = `CloudFront-Key-Pair-Id=${data['CloudFront-Key-Pair-Id']}; domain=${COOKIE_DOMAIN}; path=/; secure; samesite=none`;
            if (data['mmp-token']) {
                document.cookie = `mmp-token=${data['mmp-token']}; domain=${COOKIE_DOMAIN}; path=/; secure; samesite=none`;
            }
            // Server tells us which productIds actually made it into the token, so callers
            // can assert the district they just paid for is really in there.
            _cfGrantedPids = Array.isArray(data.grantedPids) ? data.grantedPids : null;
            // Read back what we just wrote. document.cookie is a SILENT no-op when the
            // browser blocks cookies; without this check the map "unlocks" and every
            // tile 403s forever. Key-Pair-Id is always set and the shortest of the four,
            // so its presence is the cheapest proof the jar accepted the writes.
            const ok = document.cookie.indexOf('CloudFront-Key-Pair-Id=') !== -1;
            // Remember WHEN these were written, by the device's own clock, so the next
            // page load can reuse them (see _tryReuseCfCookies). Deliberately not the
            // server's expiresAt: a device clock that disagrees with the server's is the
            // exact failure the no-expires= note above describes.
            _cfWrittenAtMem = ok ? Date.now() : 0;   // expiry tracking works without storage
            try {
                // sub: whose token this is (null for a pre-auth write, which has none), so a
                // later page load can tell whether the jar was issued to the same user.
                if (ok) localStorage.setItem(CF_META_KEY, JSON.stringify({
                    at: _cfWrittenAtMem, pids: _cfGrantedPids, sub: _mmpTokenSub(data['mmp-token'])
                }));
                else localStorage.removeItem(CF_META_KEY);
            } catch (e) { /* storage blocked: reuse simply never happens */ }
            return ok;
        }

        // ── Fast start: reuse the cookies already in the jar ─────────────────────────
        // Every page load used to wait for getCloudFrontCookies (p50 ~1.0 s, p90 ~2.0 s,
        // measured 2026-09-23) before requesting a single tile, even when the cookies
        // from the previous load were still valid. They are session cookies, so they
        // survive a reload for as long as the browser session lives.
        //
        // This changes NOTHING about access: the browser attaches whatever is in the jar
        // to every tile request anyway, and the edge (signed policy + mmp-token) decides.
        // Reuse only moves the first tile request earlier. Since 241 the background issuance
        // runs only when the jar's token is not this user's or may be stale - see
        // _issueCfCookiesForUser.
        const CF_META_KEY = 'mm_cf_meta';
        const CF_REUSE_MAX_AGE_MS = 2 * 3600000;   // well inside the ~3 h token lifetime
        let _cfReusedPids;                          // undefined = this load did not reuse

        // Splash timing. It used to lift a FIXED 1.5 s after tiles unlocked, then fade for
        // 0.5 s — sized for when unlocking itself came late. With cookie reuse, tiles
        // unlock ~0.3 s into a reload, so that fixed wait became most of the visible load.
        // Now: lift once the basemap has drawn, plus a short grace so the first plan tiles
        // (requested ~0.15 s after unlock) land under it rather than popping in after.
        // SPLASH_MAX_WAIT_MS keeps the old 1.5 s as a ceiling if tilesloaded never fires.
        const SPLASH_PLAN_GRACE_MS = 250;
        const SPLASH_MAX_WAIT_MS = 1500;
        var _basemapDrawn = false;
        var _splashLifting = false;

        // --- Search-bar mascot (#mm-badge, staging 227) ----------------------------
        // The splash mascot glides into a slot at the left end of the search bar and stays.
        // It is decorative (no tap); see the #mm-badge markup comment in the HTML.
        var _mmBadgeTimer = null;
        function _mmBadgeAllowed() { return !isEmbedMode && !isDemoMode; }
        function _mmReducedMotion() {
            return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        }
        // A one-shot class every 7-11 s, never an infinite CSS loop: a looping animation
        // would keep repainting the badge for the whole session.
        function _mmBadgeBlinkLater() {
            if (_mmBadgeTimer) return;
            _mmBadgeTimer = setTimeout(function() {
                _mmBadgeTimer = null;
                var b = document.getElementById('mm-badge');
                if (!b) return;
                if (!document.hidden) b.classList.add('mm-blink');
                _mmBadgeBlinkLater();
            }, 7000 + Math.random() * 4000);
        }
        function _mmBadgeStart() {
            var b = document.getElementById('mm-badge');
            if (!b || b.dataset.mmStarted) return;
            b.dataset.mmStarted = '1';
            b.classList.remove('mm-wait');
            b.addEventListener('animationend', function() { b.classList.remove('mm-blink'); });
            if (_mmBadgeAllowed() && !_mmReducedMotion()) _mmBadgeBlinkLater();
        }
        // Glide the splash mascot into the search-bar slot. Returns false, and the caller
        // uses the plain fade, when the slot is not laid out, motion is reduced, or the
        // browser lacks the Web Animations API. The path is a curve (mostly sideways first,
        // then up into the bar), sampled into keyframes because a CSS transition can only
        // move in a straight line.
        function _mmFlyToBadge(ls, done) {
            var wrap = ls.querySelector('.mm-mark-wrap'), b = document.getElementById('mm-badge');
            if (!wrap || !b || !wrap.animate || !_mmBadgeAllowed() || _mmReducedMotion()) return false;
            var art0 = wrap.querySelector('svg'), art1 = b.querySelector('svg');
            if (!art0 || !art1) return false;
            var r0 = art0.getBoundingClientRect(), r1 = art1.getBoundingClientRect();
            if (!r0.width || !r1.width) return false;
            var x0 = r0.left + r0.width / 2, y0 = r0.top + r0.height / 2;
            var x1 = r1.left + r1.width / 2, y1 = r1.top + r1.height / 2;
            var cx = x0 + (x1 - x0) * 0.7, cy = y0 + (y1 - y0) * 0.25;
            var s1 = r1.width / r0.width, kf = [];
            for (var i = 0; i <= 18; i++) {
                var t = i / 18, u = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, v = 1 - u;
                var dx = v * v * x0 + 2 * v * u * cx + u * u * x1 - x0;
                var dy = v * v * y0 + 2 * v * u * cy + u * u * y1 - y0;
                kf.push({ offset: t, transform: 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + (1 + (s1 - 1) * u).toFixed(4) + ')' });
            }
            b.classList.add('mm-wait');        // the flying mascot stands in for it until it lands
            ls.style.pointerEvents = 'none';   // taps reach the map from the first frame
            ls.classList.add('mm-handoff');
            setTimeout(function() { ls.classList.add('mm-arrive'); }, 680);
            var landedOnce = false;
            function land() {
                if (landedOnce) return;
                landedOnce = true;
                _mmBadgeStart();
                done();
            }
            var anim = wrap.animate(kf, { duration: 600, delay: 200, easing: 'linear', fill: 'forwards' });
            anim.onfinish = land;
            setTimeout(land, 1300);   // a hidden tab can hold the animation back; never strand the splash
            return true;
        }

        function _liftSplash() {
            if (_splashLifting) return;
            _splashLifting = true;
            // The mascot handoff starts at once. Its CSS holds the banner and backdrop for
            // the same 250 ms grace, so the first plan tiles still land underneath them.
            var lsNow = document.getElementById('app-loading-screen');
            if (lsNow && lsNow.style.display !== 'none' && _mmFlyToBadge(lsNow, function() {
                // display:none, never remove(): the banner stays the LCP candidate.
                lsNow.style.display = 'none';
                if (typeof window._showDisclaimer === 'function') window._showDisclaimer();
            })) return;
            setTimeout(function() {
                var ls = document.getElementById('app-loading-screen');
                if (!ls || ls.style.display === 'none') {
                    // Skipped up front by the inline check in the HTML: the disclaimer
                    // still belongs at this moment, when the map is actually drawn.
                    if (window.__splashSkipped && typeof window._showDisclaimer === 'function') window._showDisclaimer();
                    _mmBadgeStart();
                    return;
                }
                ls.style.transition = 'opacity 0.3s ease';
                ls.style.opacity = '0';
                setTimeout(function() {
                    // display:none instead of remove() — keeps splash banner
                    // as the LCP candidate so PageSpeed reports LCP at first
                    // paint (~1.4s) rather than at element-removal time (~7s).
                    ls.style.display = 'none';
                    ls.style.pointerEvents = 'none';
                    if (typeof window._showDisclaimer === 'function') window._showDisclaimer();
                    _mmBadgeStart();
                }, 300);
            }, SPLASH_PLAN_GRACE_MS);
        }

        function _markCfReady() {
            if (cfCookiesReady) return;
            cfCookiesReady = true;
            // Layer data already fetching in parallel — now cookies are set, trigger tile load
            loadTilesBasedOnViewport();
            if (_basemapDrawn) _liftSplash();
            else setTimeout(_liftSplash, SPLASH_MAX_WAIT_MS);
        }

        function _tryReuseCfCookies() {
            if (cfCookiesReady || isDemoMode) return false;
            try {
                const jar = document.cookie;
                if (jar.indexOf('CloudFront-Key-Pair-Id=') === -1
                    || jar.indexOf('CloudFront-Policy=') === -1
                    || jar.indexOf('CloudFront-Signature=') === -1) return false;
                const meta = JSON.parse(localStorage.getItem(CF_META_KEY) || 'null');
                if (!meta || typeof meta.at !== 'number') return false;
                const age = Date.now() - meta.at;
                // A negative age means the clock moved backwards since the write; trust nothing.
                if (age < 0 || age > CF_REUSE_MAX_AGE_MS) return false;
                _cfReusedPids = Array.isArray(meta.pids) ? meta.pids : null;
                _cfGrantedPids = _cfReusedPids;
                _cfWrittenAtMem = meta.at;
            } catch (e) {
                return false;
            }
            _markCfReady();
            return true;
        }

        // ── Pre-auth cookies: first visits no longer wait for sign-in ────────────────
        // With nothing in the jar to reuse, tiles used to wait for three calls IN SERIES:
        // anonymous sign-up (~1.0 s) -> the SDK's account lookup (~0.8 s) -> issuance
        // (~0.5 s). getCloudFrontCookies now also answers an unauthenticated
        // {preauth: true} call with the three policy cookies — exactly what any anonymous
        // visitor is given today, and NO mmp-token, so zoom >= 15 stays gated at the edge.
        // It is sent the moment this script runs, in parallel with sign-in.
        //
        // The signed-in issuance always has the last word: if it has already written, the
        // pre-auth answer is dropped; if it lands later it overwrites, and because this is
        // treated like a reuse (_cfReusedPids = []), _afterReusedCookiesRefreshed rebuilds
        // the DP overlays when the real token grants districts.
        const CF_FUNCTION_URL = 'https://asia-south1-sodium-hour-256110.cloudfunctions.net/getCloudFrontCookies';
        let _cfAuthedWritten = false;   // set once a signed-in issuance has written the jar

        function _cfReusableNow() {
            try {
                const jar = document.cookie;
                if (jar.indexOf('CloudFront-Key-Pair-Id=') === -1 || jar.indexOf('CloudFront-Policy=') === -1
                    || jar.indexOf('CloudFront-Signature=') === -1) return false;
                const meta = JSON.parse(localStorage.getItem(CF_META_KEY) || 'null');
                const age = meta && typeof meta.at === 'number' ? Date.now() - meta.at : -1;
                return age >= 0 && age <= CF_REUSE_MAX_AGE_MS;
            } catch (e) { return false; }
        }

        (function _startPreauthCookies() {
            if (isDemoMode) return;             // demo must not load anything before a real sign-in
            if (_cfReusableNow()) return;       // initMap will reuse the jar instead
            let body;
            try {
                body = JSON.stringify({ data: { preauth: true, tileHost: typeof TILE_HOST === 'string' ? TILE_HOST : '' } });
            } catch (e) { return; }
            fetch(CF_FUNCTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(j) {
                    const d = j && j.result;
                    if (!d || d.preauth !== true) return;
                    if (cfCookiesReady || _cfAuthedWritten) return;   // the real issuance won the race
                    if (!writeCfCookies(d)) return;                   // cookies blocked: normal path shows the banner
                    _cfReusedPids = [];
                    _markCfReady();
                })
                .catch(function() { /* no pre-auth = today's behaviour */ });
        })();

        // The background issuance after a reuse landed. If the fresh token grants a
        // different district set, DP overlays may be holding tiles fetched under the old
        // one (blank 403s for a district just bought, or real tiles for one that lapsed),
        // so tear them down exactly as syncEdgeToEntitlements does. Either way re-run the
        // viewport pass: the auth listener clears village overlays on its way through.
        function _afterReusedCookiesRefreshed() {
            if (_cfReusedPids === undefined) return;
            const before = _cfReusedPids;
            _cfReusedPids = undefined;
            const norm = function(a) { return Array.isArray(a) ? a.slice().sort().join('|') : '?'; };
            if (norm(before) !== norm(_cfGrantedPids)) {
                clearAllLayersOfType(dpOverlays);
                dpTileStatus = Array(dpLayerData.length).fill(false);
            }
            loadTilesBasedOnViewport();
        }

        // ── Load-time issuance: skipped when the jar already holds this user's token ──
        // The auth listener used to call getCloudFrontCookies on every page load, even right
        // after reusing the jar: on 2026-11-24 half of all web issuances came within 2 h of
        // the same user's previous one (Rs ~4/day of Cloud Run CPU, with the Android repeats).
        // Skipping it changes nothing about access:
        //  - the jar's cookies and mmp-token still expire 3 h after THEIR issuance (the edge
        //    enforces that), and the 1-min tick and the timer below still renew them in time;
        //  - the server's checks (ban list, entitlements) still run at every issuance. A token
        //    already handed out was always usable until it expired, asked again or not.
        // What it must never do is keep a token that no longer fits the user, so the jar is
        // kept only when:
        //  - a real issuance (not pre-auth) wrote it for THIS uid (its `sub`, saved in
        //    mm_cf_meta), and the mmp-token cookie is still in the jar;
        //  - it is under CF_REUSE_MAX_AGE_MS old by the device clock (the reuse test);
        //  - and, signed in, the first purchase fetch finds the token's districts equal to
        //    what the user owns (_cfTokenMatchesPurchases). A purchase on another device, an
        //    admin grant, a lapse or a refund since then re-issues at once.
        // Sign-in, sign-out, purchases, renewals and 403 heals still issue exactly as before.
        // Signed-in EMBED callers always issue: embed runs no purchase fetch to check against.
        let _cfIssueSkipped = false;   // this load kept the jar's token instead of issuing

        function _mmpTokenSub(token) {
            try {
                const part = String(token || '').split('.')[1];
                if (!part) return null;
                const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
                return claims && typeof claims.sub === 'string' ? claims.sub : null;
            } catch (e) { return null; }
        }

        // mm_cf_meta when the jar holds a usable token issued to `user`, else null.
        function _cfJarIssuedTo(user) {
            if (!user || isDemoMode) return null;
            try {
                const jar = document.cookie;
                if (jar.indexOf('CloudFront-Key-Pair-Id=') === -1 || jar.indexOf('CloudFront-Policy=') === -1
                    || jar.indexOf('CloudFront-Signature=') === -1 || jar.indexOf('mmp-token=') === -1) return null;
                const meta = JSON.parse(localStorage.getItem(CF_META_KEY) || 'null');
                if (!meta || typeof meta.at !== 'number' || !meta.sub || meta.sub !== user.uid) return null;
                const age = Date.now() - meta.at;
                if (age < 0 || age > CF_REUSE_MAX_AGE_MS) return null;
                return meta;
            } catch (e) { return null; }
        }

        function _issueCfCookiesForUser(user) {
            if (isEmbedMode && user && !user.isAnonymous) return fetchCloudFrontCookies();
            const meta = _cfJarIssuedTo(user);
            // The auth listener can beat initMap: reuse the jar here, or issue if that fails.
            if (!meta || (!cfCookiesReady && !_tryReuseCfCookies())) return fetchCloudFrontCookies();
            if (_cfCookieInFlight) return _cfCookieInFlight;
            _cfIssueSkipped = true;
            // Another tab may have renewed the shared jar since initMap reused it.
            _cfGrantedPids = Array.isArray(meta.pids) ? meta.pids : null;
            _cfWrittenAtMem = meta.at;
            // What the skipped issuance would have done on landing:
            fetchLayerData();
            scheduleCfCookieRefresh(meta.at + CF_TTL_MS);   // device-clock expiry; the tick backs it up
            if (_cfReusedPids !== undefined) _afterReusedCookiesRefreshed();
            else loadTilesBasedOnViewport();
            return Promise.resolve(true);
        }

        // Does the token kept by _issueCfCookiesForUser grant exactly what the user owns?
        // getPurchaseStatus and the token's grantedPids come from the same rows, so any
        // difference means it is stale. A false "no" only costs one issuance.
        function _cfTokenMatchesPurchases() {
            if (!Array.isArray(_cfGrantedPids)) return false;
            const owned = [];
            activePurchases.forEach(function(v, pid) { if (!v.refunded) owned.push(pid); });
            return owned.sort().join('|') === _cfGrantedPids.slice().sort().join('|');
        }

        // ── Expiry: never let the page sit on dead cookies ───────────────────────────
        // The CloudFront policy and the mmp-token both expire 3 h after issuance, and an
        // expired policy is refused for EVERY tile, free zooms included. Two things made
        // that reachable, and cookie reuse widens it:
        //  - scheduleCfCookieRefresh is a setTimeout keyed to the SERVER's expiresAt. Timers
        //    stall while a laptop or phone sleeps, so a tab that sleeps past the 3 h mark
        //    wakes on dead cookies with the refresh still pending.
        //  - healStaleTokenFor only answers 403s at zoom > 14 on owned folders. A 403 on a
        //    free tile was never healed at all — the map just went blank.
        // So: track age by the DEVICE clock from the moment we wrote the cookies, and check
        // it on a cheap 1-minute tick (which fires promptly after wake), on tab return, on
        // reconnect and on a back/forward-cache restore. Checking is local and free; only a
        // cookie that is actually due costs one getCloudFrontCookies call.
        const CF_TTL_MS = 3 * 3600000;            // lifetime set by getCloudFrontCookies
        const CF_REFRESH_AHEAD_MS = 15 * 60000;   // renew this long before it lapses
        const CF_EXPIRED_RETRY_MS = 5 * 60000;    // back-off after a failed renewal
        var _cfWrittenAtMem = 0;                  // device-clock write time of the jar's cookies
        var _cfEnsureNotBefore = 0;

        function _cfWrittenAt() {
            let at = _cfWrittenAtMem;
            try {
                // Another tab may have renewed the shared jar since; its write time is newer.
                const m = JSON.parse(localStorage.getItem(CF_META_KEY) || 'null');
                if (m && typeof m.at === 'number' && m.at > at) at = m.at;
            } catch (e) {}
            return at;
        }

        // Tile layers may be holding blanks fetched with the dead cookies. 403s are never
        // cached (IndexedDB stores only 200s; _absentTiles only 404s), so dropping the
        // overlays and re-running the viewport pass re-requests exactly those tiles.
        function _rebuildTileOverlays() {
            clearAllLayersOfType(dpOverlays);
            dpTileStatus = Array(dpLayerData.length).fill(false);
            clearAllLayersOfType(oldDPOverlays);
            oldDPTileStatus = Array(oldDPLayerData.length).fill(false);
            clearAllLayersOfType(villageOverlays);
            villageTileStatus = Array(villageLayerData.length).fill(false);
            loadTilesBasedOnViewport();
        }

        function _ensureFreshCfCookies() {
            if (!cfCookiesReady || _cfCookieInFlight) return;
            if (Date.now() < _cfEnsureNotBefore) return;
            const at = _cfWrittenAt();
            if (!at) return;
            const age = Date.now() - at;
            // age < 0: the device clock moved backwards since the write — trust nothing.
            if (age >= 0 && age < CF_TTL_MS - CF_REFRESH_AHEAD_MS) return;
            const expired = age < 0 || age >= CF_TTL_MS;
            fetchCloudFrontCookies().then(function(ok) {
                if (!ok) { _cfEnsureNotBefore = Date.now() + CF_EXPIRED_RETRY_MS; return; }
                if (expired) _rebuildTileOverlays();
            });
        }

        setInterval(_ensureFreshCfCookies, 60000);
        document.addEventListener('visibilitychange', function() {
            if (document.visibilityState === 'visible') _ensureFreshCfCookies();
        });
        window.addEventListener('online', _ensureFreshCfCookies);
        window.addEventListener('pageshow', function(e) { if (e.persisted) _ensureFreshCfCookies(); });

        // Backstop for anything the clock cannot see (cookies dropped by the browser, a
        // clock changed by hand): a 403 at zoom <= 14 is NEVER the paywall — free tiles are
        // served to any valid cookie — so it can only mean the cookies are bad. Same
        // budget discipline as healStaleTokenFor: this must never approach per-tile.
        const COOKIE_HEAL_COOLDOWN_MS = 60000;
        const COOKIE_HEAL_MAX_PER_SESSION = 5;
        let _cookieHealLastAt = 0;
        let _cookieHealCount = 0;
        function healExpiredCookies() {
            if (!cfCookiesReady) return Promise.resolve(false);   // not issued yet: nothing to heal
            if (_cfCookieInFlight) return _cfCookieInFlight;       // ride a renewal already running
            if (_cookieHealCount >= COOKIE_HEAL_MAX_PER_SESSION) return Promise.resolve(false);
            if (Date.now() - _cookieHealLastAt < COOKIE_HEAL_COOLDOWN_MS) return Promise.resolve(false);
            _cookieHealLastAt = Date.now();
            _cookieHealCount++;
            console.warn('403 on a free-zoom tile — CloudFront cookies look expired, renewing');
            return fetchCloudFrontCookies().then(function(ok) {
                // Tiles that already failed before this renewal are blank, not queued —
                // re-request them. Deferred so the tile that triggered us retries first.
                if (ok) setTimeout(_rebuildTileOverlays, 0);
                return ok;
            });
        }

        // Issues a fresh CloudFront cookie + mmp-token pair. Resolves TRUE only when a new
        // token was written; never throws. The previous version swallowed every error and
        // always resolved, so `await fetchCloudFrontCookies()` reported success even when
        // the token was never issued — and the caller then unlocked the map over tiles the
        // edge was still 403ing.
        //
        // The mmp-token freezes the caller's purchased districts at issuance time, so ANY
        // entitlement change must be followed by a call to this. Otherwise the edge keeps
        // rejecting zoom>14 tiles the user has already paid for until they reload the page.
        //
        // expectPid: a productId the caller just bought. If the issued token doesn't grant
        // it, the entitlement write likely wasn't visible to the function yet — retry.
        function fetchCloudFrontCookies(expectPid) {
            // Single-flight. Without this, the un-awaited call fired on page load can land
            // AFTER a post-purchase call and overwrite the fresh token with the stale one.
            if (_cfCookieInFlight) return _cfCookieInFlight;
            const done = function() { _cfCookieInFlight = null; };
            _cfCookieInFlight = _fetchCloudFrontCookiesOnce(expectPid).then(
                function(ok) { done(); return ok; },
                function() { done(); return false; }
            );
            return _cfCookieInFlight;
        }

        // Device descriptor sent with every cookie issuance so the admin panel can
        // show WHERE a customer signs in from (Admin Panel -> device chip on the card).
        // Deliberately minimal: the server already parses browser + OS out of the real
        // User-Agent header, which the browser sends anyway. What it CANNOT derive is a
        // stable identity for this browser — without one, every 3h refresh would look
        // like a brand-new device. mm_session_id is exactly that id and already exists
        // for single-session enforcement, so reuse it rather than minting a second one.
        function deviceDescriptor() {
            try {
                var d = { id: getDeviceSessionId() };
                if (window.screen && screen.width) {
                    d.screen = screen.width + 'x' + screen.height;
                }
                try { d.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
                // Nothing else is worth sending. In particular do NOT send
                // navigator.userAgentData.platform as `os`: the server prefers a
                // client-declared value, and UA-CH gives a bare "Windows" where the
                // UA string yields "Windows 10/11" — sending it makes the label worse.
                return d;
            } catch (e) {
                return {};
            }
        }

        async function _fetchCloudFrontCookiesOnce(expectPid) {
            // Start layer data fetch immediately — it only needs auth, not cookies
            fetchLayerData();
            var als = document.getElementById('app-loading-status');
            // Not after a cookie reuse: tiles are already loading, and this call is only
            // a background refresh — the splash must not claim we are still connecting.
            if (als && !cfCookiesReady) als.textContent = 'Connecting to tile server...';

            const RETRY_DELAYS_MS = [0, 1000, 3000, 8000];
            let data = null;
            for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
                if (RETRY_DELAYS_MS[attempt]) await _sleep(RETRY_DELAYS_MS[attempt]);
                try {
                    const getCloudFrontCookies = functions.httpsCallable('getCloudFrontCookies');
                    // Pass our tile host explicitly: the function otherwise infers it from the
                    // Origin header, which some browsers omit — and the wrong host yields a
                    // signed policy that CloudFront rejects for EVERY tile, free ones included.
                    const result = await getCloudFrontCookies({
                        tileHost: typeof TILE_HOST === 'string' ? TILE_HOST : '',
                        device: deviceDescriptor()
                    });
                    data = result.data;
                    if (!writeCfCookies(data)) {
                        // The browser refused the cookie write (blocked by a setting or
                        // extension). Re-issuing cannot help, so don't burn the remaining
                        // retries: name the cause and halt tile loading instead of letting
                        // a blank map storm 403s.
                        cfCookiesReady = false;
                        showCookiesBlockedBanner();
                        scheduleCfCookieRefresh(null); // re-check in 5 min in case they unblock
                        return false;
                    }
                    hideCookiesBlockedBanner();
                    _cfAuthedWritten = true;   // a late pre-auth answer must not overwrite this

                    if (expectPid && Array.isArray(data.grantedPids)
                        && data.grantedPids.indexOf(expectPid) === -1
                        && attempt < RETRY_DELAYS_MS.length - 1) {
                        // Purchase is committed on our side but the token doesn't grant it —
                        // the entitlement write hasn't propagated. Back off and ask again.
                        console.warn('mmp-token missing just-purchased "' + expectPid + '" — retrying');
                        data = null;
                        continue;
                    }
                    break;
                } catch (err) {
                    if (err && err.code === 'permission-denied') {
                        scheduleCfCookieRefresh(null);
                        return false;
                    }
                    console.error('Failed to fetch CloudFront cookies (attempt ' + (attempt + 1) + '):', err);
                }
            }

            scheduleCfCookieRefresh(data ? data.expiresAt : null);
            if (!data) return false;

            if (!cfCookiesReady) _markCfReady();
            else _afterReusedCookiesRefreshed();
            return true;
        }

        // Profile button click (sign in / sign out)
        document.getElementById('profile-btn').addEventListener('click', () => {
            if (currentUser && !currentUser.isAnonymous) {
                document.getElementById('signout-dialog-email').textContent = currentUser.email;
                document.getElementById('signout-dialog-overlay').classList.add('open');
            } else {
                var acct = signedOutAccount();
                document.getElementById('auth-dialog-desc').textContent = acct
                    ? 'This account was used on another device, so this one was signed out. Your purchases are safe. Sign in with ' + acct + ' to use them here (this signs out the other device).'
                    : 'Sign in with your Google account to access premium maps, save purchases, and sync across devices.';
                document.getElementById('auth-dialog-weblabel').style.display = 'block';
                document.getElementById('auth-dialog-overlay').classList.add('open');
            }
        });
        document.getElementById('signout-dialog-confirm').addEventListener('click', () => {
            document.getElementById('signout-dialog-overlay').classList.remove('open');
            forgetSignedOutAccount(); // chosen sign-out: nothing to point them back to
            firebase.auth().signOut();
        });
        document.getElementById('signout-dialog-cancel').addEventListener('click', () => {
            document.getElementById('signout-dialog-overlay').classList.remove('open');
        });

        // --- Single-session enforcement ---
        // Stable per-browser session id (persisted in localStorage). All tabs/reloads of the SAME
        // browser reuse it -> they write the same value to GISWebActiveSessions, so the realtime
        // listener sees no change and no tab kicks another. A different browser/device has its own
        // localStorage -> different id -> it overwrites the node and the old browser is signed out
        // (intended single-session). localStorage is per-origin and never synced across devices, so
        // the id can't be shared device-to-device. Falls back to a per-load random id if localStorage
        // is unavailable (e.g. private mode), degrading to the old behaviour.
        function getDeviceSessionId() {
            var KEY = 'mm_session_id';
            try {
                var existing = localStorage.getItem(KEY);
                if (existing) return existing;
            } catch (e) {}
            var fresh = (typeof crypto !== 'undefined' && crypto.randomUUID)
                ? crypto.randomUUID()
                : (Date.now() + '-' + Math.random().toString(36).slice(2));
            try { localStorage.setItem(KEY, fresh); } catch (e) {}
            return fresh;
        }

        // reclaim = "Use on this computer instead" from the signed-out dialog: same write, but it
        // is not a new login, so it skips the login event.
        function registerSession(email, reclaim) {
            const emailKey = email.replace(/\./g, ',');
            currentSessionId = getDeviceSessionId();
            if (!reclaim) { try { mmAnalytics.event('login', { method: 'google' }); } catch (e) {} }
            const ref = firebase.database().ref('GISWebActiveSessions/' + emailKey);

            // Detach previous listener if any
            if (sessionListenerRef) sessionListenerRef.off();
            sessionListenerRef = ref;

            // Write our sessionId FIRST, then listen for changes
            // This prevents the listener from firing with the old value before set() completes
            ref.set(currentSessionId).then(function() {
                ref.on('value', function(snap) {
                    const val = snap.val();
                    if (val && val !== currentSessionId && currentUser && !currentUser.isAnonymous) {
                        // Another session superseded this one
                        ref.off();
                        sessionListenerRef = null;
                        showSessionExpiredDialog();
                    }
                });
            });
        }

        function clearSession() {
            if (sessionListenerRef) { sessionListenerRef.off(); sessionListenerRef = null; }
            if (purchaseListenerRef) { purchaseListenerRef.off(); purchaseListenerRef = null; }
            currentSessionId = null;
        }

        // --- Signed out by another device (232) ---
        // A buyer signed in on a phone, the computer was signed out, and the computer's paywall
        // gave no sign of it, so they thought the purchase was lost. Now the dialog says the
        // purchases are safe and can take the session back; after "Stay signed out" this browser
        // remembers WHICH account it was (masked, so a shared computer doesn't show the address)
        // and the paywall pill + top-bar button say "Signed out". Only this involuntary sign-out
        // is remembered: any real sign-in, or a chosen sign-out, forgets it. 30-day life.
        function maskEmail(email) {
            var e = String(email || ''), at = e.indexOf('@');
            return at < 1 ? '' : e.charAt(0) + '••••••' + e.slice(at);
        }
        function rememberSignedOutAccount(email) {
            var m = maskEmail(email);
            if (!m) return;
            try { localStorage.setItem('mm_signed_out_acct', JSON.stringify({ m: m, t: Date.now() })); } catch (e) {}
        }
        function forgetSignedOutAccount() {
            try { localStorage.removeItem('mm_signed_out_acct'); } catch (e) {}
        }
        function signedOutAccount() {
            try {
                var o = JSON.parse(localStorage.getItem('mm_signed_out_acct') || 'null');
                if (o && o.m && Date.now() - (o.t || 0) < 30 * 864e5) return o.m;
            } catch (e) {}
            return '';
        }
        // "this computer" / "this phone" in the dialog. A tablet gets "device".
        function deviceWord() {
            try {
                if (window.matchMedia('(pointer: coarse)').matches)
                    return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'device';
            } catch (e) {}
            return 'computer';
        }

        function showSessionExpiredDialog() {
            var email = currentUser && !currentUser.isAnonymous ? currentUser.email : '';
            rememberSignedOutAccount(email);
            var word = deviceWord();
            document.querySelectorAll('#session-expired-overlay .se-device').forEach(function (s) { s.textContent = word; });
            document.getElementById('session-expired-email').textContent = email || '';
            document.getElementById('session-expired-acct').style.display = email ? '' : 'none';
            document.getElementById('session-expired-overlay').classList.add('open');
            try { mmAnalytics.event('session_superseded', {}); } catch (e) {}
        }

        // "Use on this computer instead": this browser is still signed in (only "Stay signed out"
        // signs it out), so taking the session back is the same one write as a login. The other
        // device's listener sees the change and gets this dialog in turn. No Google popup.
        document.getElementById('session-expired-reclaim').addEventListener('click', function() {
            document.getElementById('session-expired-overlay').classList.remove('open');
            if (currentUser && !currentUser.isAnonymous && currentUser.email) {
                forgetSignedOutAccount();
                registerSession(currentUser.email, true);
                try { mmAnalytics.event('session_reclaimed', {}); } catch (e) {}
            } else {
                triggerGoogleSignIn();
            }
        });
        document.getElementById('session-expired-ok').addEventListener('click', function() {
            document.getElementById('session-expired-overlay').classList.remove('open');
            try { mmAnalytics.event('session_stay_signed_out', {}); } catch (e) {}
            firebase.auth().signOut(); // the account stays remembered (see above)
        });

        // Top-bar button while signed out by another device: orange "Signed out · Sign in" (CSS
        // .pb-signed-out; a circle with a dot on a phone). Runs after the main auth listener,
        // which resets the button to the plain "Sign In" first.
        function applyProfileSignedOutLook() {
            var btn = document.getElementById('profile-btn');
            if (!btn) return;
            var acct = (currentUser && !currentUser.isAnonymous) ? '' : signedOutAccount();
            btn.classList.toggle('pb-signed-out', !!acct);
            if (acct) {
                document.getElementById('profile-btn-icon').textContent = 'Signed out · Sign in';
                btn.title = 'Signed out — sign in as ' + acct;
            }
        }
        firebase.auth().onAuthStateChanged(function () {
            applyProfileSignedOutLook();
            updatePaywallSignin();
        });

        // Load purchase status via Cloud Function (DB paths hidden server-side)
        function loadPurchaseStatus(email) {
            fetchPurchaseStatus();
        }

        let lastFetchTime = 0;
        const FETCH_COOLDOWN_MS = 30000; // Don't re-fetch within 30 seconds

        // Re-check purchase + subscription status when user returns to the tab
        document.addEventListener('visibilitychange', function() {
            if (document.visibilityState !== 'visible') return;
            if (!currentUser || currentUser.isAnonymous) return;
            // Snapshot current state to compare after fetch. The DP side (token refresh +
            // overlay rebuild) is handled inside fetchPurchaseStatus; what's left here is
            // the village layer, which is not edge-gated and so needs no token.
            var prevKeys = _activePurchaseKeys();
            var prevVillageKeys = Array.from(villagePurchases.keys()).sort().join(',');
            Promise.all([
                fetchPurchaseStatus(true),
                fetchVillagePurchases(),
                fetchSubscriptionStatus(),
                fetchPurchaseHistory()
            ]).then(function() {
                var newKeys = _activePurchaseKeys();
                var newVillageKeys = Array.from(villagePurchases.keys()).sort().join(',');
                if (newKeys !== prevKeys || newVillageKeys !== prevVillageKeys) {
                    // Purchase data changed — reload tiles + update UI
                    clearAllLayersOfType(villageOverlays);
                    villageTileStatus = Array(villageLayerData.length).fill(false);
                    loadTilesBasedOnViewport();
                    updateVillageMarkerStyles();
                    updateRegionStatus();
                }
            });
        });

        // Stable signature of the current entitlement set — used to detect changes.
        function _activePurchaseKeys() {
            return Array.from(activePurchases.entries()).map(function(e) {
                return e[0] + ':' + (e[1].refunded ? 'R' : e[1].expiry);
            }).sort().join(',');
        }

        let _fetchingPurchases = null;   // in-flight promise, shared by concurrent callers
        let _purchaseSyncPrimed = false; // first successful fetch is the session baseline

        function fetchPurchaseStatus(force, expectPid) {
            if (!currentUser || currentUser.isAnonymous) return Promise.resolve();
            const now = Date.now();
            if (!force && now - lastFetchTime < FETCH_COOLDOWN_MS) return Promise.resolve();
            // Concurrent callers share the in-flight request rather than getting an
            // immediate do-nothing resolve. The activation poll, the realtime purchase
            // listener and the visibility handler all race here, and the old guard made
            // `await fetchPurchaseStatus(true)` a silent no-op for whichever lost.
            if (_fetchingPurchases) return _fetchingPurchases;
            lastFetchTime = now;
            const done = function() { _fetchingPurchases = null; };
            _fetchingPurchases = _fetchPurchaseStatusOnce(force, expectPid).then(done, done);
            return _fetchingPurchases;
        }

        async function _fetchPurchaseStatusOnce(force, expectPid) {
            const prevKeys = _activePurchaseKeys();
            try {
                const getPurchaseStatus = functions.httpsCallable('getPurchaseStatus');
                const { data } = await getPurchaseStatus();
                activePurchases.clear();
                _demoSeedPurchase();
                Object.entries(data.purchases || {}).forEach(([productId, val]) => {
                    // Handle both old format (number) and new format ({expiry, plan})
                    if (typeof val === 'object' && val) {
                        activePurchases.set(productId, { expiry: val.expiry, plan: val.plan || '', refunded: val.refunded || false });
                    } else {
                        activePurchases.set(productId, { expiry: val, plan: '' });
                    }
                });
                // Re-download entries this browser never learned about. Costs nothing extra:
                // the same call already ran, and the server bounds it to the newest 10.
                _dlmapHistoryMergeServer(data.downloads);
                refreshSidebarIfOpen();
                // Evict cached tiles for districts the user no longer has access
                // to (refunds, expiries). Free tiles and still-purchased districts
                // are preserved. Fire-and-forget — cache correctness is eventually
                // consistent with purchase state.
                revokeTilesNotInFolderSet(_computeAllowedTileFolders());

                const changed = _activePurchaseKeys() !== prevKeys;
                // Belt-and-braces for the buyer: if the token in the jar still doesn't grant
                // the district they just paid for, re-sync even when the purchase set looks
                // unchanged — e.g. the realtime listener already recorded the purchase (so
                // `changed` is false for this call) but its token refresh failed.
                const tokenLacksExpected = !!expectPid && hasPurchase(expectPid)
                    && Array.isArray(_cfGrantedPids) && _cfGrantedPids.indexOf(expectPid) === -1;
                if (!_purchaseSyncPrimed) {
                    // Baseline for this session. The auth path normally issues a token that
                    // reflects these purchases, so there is nothing to re-sync yet - unless it
                    // kept an older token from the jar (_issueCfCookiesForUser) that no longer
                    // matches them.
                    _purchaseSyncPrimed = true;
                    if (_cfIssueSkipped && !_cfTokenMatchesPurchases()) {
                        console.log('Kept mmp-token does not match purchases - re-issuing');
                        await syncEdgeToEntitlements(expectPid);
                    }
                } else if (changed || tokenLacksExpected) {
                    await syncEdgeToEntitlements(expectPid);
                }

                // Only re-enable map and force re-check after an actual purchase (force=true),
                // not on routine region-change polls which would cause spurious unlock toasts
                if (force) {
                    checkAndReenableMap();
                    closePaywallIfOwned();
                    lastCheckedRegionId = null;
                    stickyTile = null;
                    stickyDistrict = null;
                    checkRegionOnMove();
                }
            } catch (e) {
                console.error('Failed to fetch purchase status:', e);
            }
        }

        // The CloudFront edge reads entitlements from the mmp-token, NOT from the database.
        // So whenever the purchase set changes — a webhook write picked up by the realtime
        // listener, a purchase made on another device, a subscription that activated after
        // the checkout poll gave up — the token must be re-issued, or the user ends up with
        // an unlocked zoom over tiles the edge is still 403ing. That is the "I paid but the
        // map is still locked until I reload" bug.
        async function syncEdgeToEntitlements(expectPid) {
            await fetchCloudFrontCookies(expectPid);
            // Tear the DP overlays down too. They may already hold blank 403 tiles fetched
            // with the previous token, and loadTilesBasedOnViewport() will not re-request
            // tiles for a layer it believes is already loaded.
            clearAllLayersOfType(dpOverlays);
            dpTileStatus = Array(dpLayerData.length).fill(false);
            loadTilesBasedOnViewport();
        }

        // Razorpay checkout.js, loaded once and shared. Started early (when the
        // price dialog opens, and alongside createOrder) so the ~100 KB script is
        // already here by the time the order comes back, instead of downloading
        // only after it. A failed load (offline / ad blocker) is forgotten so the
        // next tap retries.
        var _razorpayLoad = null;
        function loadRazorpay(errMsg) {
            if (typeof Razorpay !== 'undefined') return Promise.resolve();
            if (!_razorpayLoad) {
                _razorpayLoad = new Promise(function(resolve, reject) {
                    var s = document.createElement('script');
                    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
                    s.async = true;
                    s.onload = resolve;
                    s.onerror = function() {
                        _razorpayLoad = null;
                        s.remove();
                        reject(new Error('Could not load payment gateway.'));
                    };
                    document.head.appendChild(s);
                });
            }
            return _razorpayLoad.catch(function() {
                throw new Error(errMsg || 'Could not load payment gateway.');
            });
        }

        // Wake the order servers while the price dialog is open. createOrder /
        // createSubscription sleep between the rare purchases and need ~3-4 s to boot,
        // which used to land after the Pay tap. { warmup: true } is answered at once
        // and touches no data. At most once per 5 min per page; never retried.
        var _paymentWarmAt = 0;
        function warmPaymentServers() {
            if (isDemoMode || Date.now() - _paymentWarmAt < 5 * 60 * 1000) return;
            _paymentWarmAt = Date.now();
            ['createOrder', 'createSubscription'].forEach(function(name) {
                try { functions.httpsCallable(name)({ warmup: true }).catch(function() {}); } catch (e) {}
            });
        }

        // --- Subscription status ---
        async function fetchSubscriptionStatus() {
            if (!currentUser || currentUser.isAnonymous) {
                activeSubscriptions.clear();
                try { updateGraceRenewBanner(); } catch (e) { /* non-fatal */ }
                return;
            }
            try {
                var getSubscriptionStatus = functions.httpsCallable('getSubscriptionStatus');
                var result = await getSubscriptionStatus();
                activeSubscriptions.clear();
                Object.entries(result.data.subscriptions || {}).forEach(function(e) {
                    activeSubscriptions.set(e[0], e[1]);
                });
            } catch (e) {
                console.error('Failed to fetch subscription status:', e);
            }
            try { updateGraceRenewBanner(); } catch (e) { /* non-fatal */ }
        }

        // Show a banner above #bottom-bar when any subscription is in the 3-day grace
        // window. Renew button reuses the same flow as the My Purchases panel's Renew
        // button. Dismiss is in-memory only — reloading the page brings the banner back
        // so users keep being reminded.
        var _graceBannerDismissed = false;
        function updateGraceRenewBanner() {
            var banner = document.getElementById('grace-renew-banner');
            if (!banner) return;
            if (!currentUser || currentUser.isAnonymous) {
                banner.style.display = 'none';
                return;
            }
            if (_graceBannerDismissed) {
                banner.style.display = 'none';
                return;
            }
            var graceSub = null, gracePid = null, graceName = null;
            activeSubscriptions.forEach(function(sub, pid) {
                if (graceSub) return;
                // Show the Renew banner for grace, halted OR pending — i.e.
                // any state the backend treats as recoverable by paying the
                // outstanding invoice (mirrors `recoverable` in
                // getSubscriptionRenewInvoice). A halted sub clears the grace
                // flags, so a grace-only check would never surface it.
                var needsRenew = sub && (
                    (sub.graceAppliedThisCycle && Number(sub.graceExpiry || 0) > Date.now())
                    || sub.status === 'halted'
                    || sub.status === 'pending');
                if (needsRenew) {
                    var district = (typeof findDistrictByPurchaseId === 'function')
                        ? findDistrictByPurchaseId(pid) : null;
                    graceSub = sub;
                    gracePid = pid;
                    // Use full district name so banner + Razorpay Checkout match the
                    // name shown in the My Purchases row.
                    graceName = district ? district.districtName : pid;
                }
            });
            if (!graceSub) {
                banner.style.display = 'none';
                return;
            }
            var regionEl = document.getElementById('grace-renew-banner-region');
            if (regionEl) regionEl.textContent = graceName;
            var bb = document.getElementById('bottom-bar');
            // 8px gap above bottom bar so the pill visually floats rather than touches.
            banner.style.bottom = ((bb ? bb.offsetHeight : 56) + 8) + 'px';
            banner.style.display = 'flex';

            var renewBtn = document.getElementById('grace-renew-banner-btn');
            if (renewBtn) {
                renewBtn.onclick = function() {
                    renewRegionSubscription(gracePid, graceName);
                };
            }
            var dismissBtn = document.getElementById('grace-renew-banner-dismiss');
            if (dismissBtn) {
                dismissBtn.onclick = function() {
                    _graceBannerDismissed = true;
                    banner.style.display = 'none';
                };
            }
        }

        var purchaseHistory = []; // Array of history entries from Firebase

        async function fetchPurchaseHistory() {
            if (!currentUser || currentUser.isAnonymous) { purchaseHistory = []; return; }
            try {
                var getPurchaseHistory = functions.httpsCallable('getPurchaseHistory');
                var result = await getPurchaseHistory();
                purchaseHistory = result.data.history || [];
            } catch (e) {
                console.error('Failed to fetch purchase history:', e);
            }
        }

        // --- Region confusion helpers -------------------------------------
        // These live in the APP, not in the lazy support module: the PAYWALL calls
        // ownedConfusionPartner() when an unpaid user zooms past the free limit, long
        // before support is ever opened. Moving them into the module made that call a
        // ReferenceError, which swallowed showZoomRestrictionDialog() and meant NO
        // paywall appeared at all. maps-support.js reads them from the shared script
        // scope, the same way it reads hasPurchase().
        // Regions that users routinely confuse with each other: distinct regions within the
        // same area where a pass for one does NOT unlock the other. Extend as more surface.
        const REGION_CONFUSION_GROUPS = [
            { area: 'Pune District', members: ['punedpplan', 'pmrda_plan'] },
        ];
        function normPid(pid) {
            return String(pid || '').toLowerCase().replace(/gst$/, '');
        }
        // Given a productPurchaseID, return { partners, area } from any confusion group it belongs to.
        function confusionPartners(pid) {
            const n = normPid(pid);
            const out = [];
            let area = '';
            REGION_CONFUSION_GROUPS.forEach(function (group) {
                const norm = group.members.map(normPid);
                if (norm.indexOf(n) !== -1) {
                    area = group.area || '';
                    group.members.forEach(function (g, i) { if (norm[i] !== n) out.push(g); });
                }
            });
            return { partners: out, area: area };
        }
        // User is viewing `accessedPid` (a region they do NOT own). If they own a
        // confused-partner region (e.g. own Pune while zooming into PMRDA), return
        // that owned partner's display info so we can surface the clearance dialog.
        // Returns null when no owned partner applies.
        function ownedConfusionPartner(accessedPid) {
            if (!accessedPid || hasPurchase(accessedPid)) return null;
            const conf = confusionPartners(accessedPid);
            for (let i = 0; i < conf.partners.length; i++) {
                if (hasPurchase(conf.partners[i])) {
                    const pm = findDistrictByPurchaseId(conf.partners[i]);
                    return {
                        ownedPid:  conf.partners[i],
                        ownedName: pm ? pm.districtName : conf.partners[i],
                        area:      conf.area || ''
                    };
                }
            }
            return null;
        }

        // --- Support form (LAZY) ---------------------------------------------
        // The whole dialog — guided billing flow, entitlement re-check, access
        // refresh, screenshot attachment — lives in maps-support.js and is fetched
        // only when someone actually asks for support. It rides ?v=APP_VERSION like
        // the other lazy modules, so a version bump invalidates it in lockstep.
        //
        // The anonymous check stays INSIDE the module with the rest of
        // openSupportForm rather than being duplicated here: one function, one
        // place. A signed-out tap costs one small fetch before the sign-in prompt.
        var _supportLoading = null;
        var _supportOpening = false;
        function loadSupport() {
            if (window.mmSupport) return Promise.resolve(window.mmSupport);
            if (_supportLoading) return _supportLoading;
            _supportLoading = new Promise(function (resolve, reject) {
                var sc = document.createElement('script');
                sc.src = 'maps-support.js?v=' + APP_VERSION;
                sc.onload = function () {
                    if (window.mmSupport) resolve(window.mmSupport);
                    else { _supportLoading = null; reject(new Error('support init failed')); }
                };
                sc.onerror = function () { _supportLoading = null; reject(new Error('support load failed')); };
                document.head.appendChild(sc);
            });
            return _supportLoading;
        }

        // Outlines + labels on locked regions (maps-locks.js, see APP_VERSION 245). Loaded once the plans
        // are in; it watches the map and the purchase state itself. A failed load only costs the signs.
        // maps-zones.js: Pune airport height zones, part of the Village Boundary layer; it watches the view
        // and fetches its 10 KB file only near Pune at zoom 10+.
        var _zonesLoading = false;
        function _loadZones() {
            if (_zonesLoading || window.mmZones || isEmbedMode || isDemoMode) return;
            _zonesLoading = true;
            var sc = document.createElement('script');
            sc.src = 'maps-zones.js?v=' + APP_VERSION;
            sc.onerror = function () { _zonesLoading = false; };
            document.head.appendChild(sc);
        }
        var _locksLoading = false;
        function _loadLocks() {
            if (_locksLoading || window.mmLocks || isEmbedMode || isDemoMode) return;
            _locksLoading = true;
            var sc = document.createElement('script');
            sc.src = 'maps-locks.js?v=' + APP_VERSION;
            sc.onerror = function () { _locksLoading = false; };
            document.head.appendChild(sc);
        }

        // Every support entry point still calls this, unchanged, from four places.
        // Re-entrancy guard: while the module downloads a second tap must not queue
        // a second open() and stack two copies of the dialog.
        // justSignedIn: resuming a tap made while signed out (see the module's "is unlocked" step).
        function openSupportForm(district, returnToPaywall, justSignedIn) {
            if (window.mmSupport) { window.mmSupport.open(district, returnToPaywall, justSignedIn); return; }
            if (_supportOpening) return;
            _supportOpening = true;
            loadSupport().then(function (m) {
                _supportOpening = false;
                m.open(district, returnToPaywall, justSignedIn);
            }).catch(function (e) {
                _supportOpening = false;
                console.error('support load failed:', e);
                alert('Could not open the support form — please check your connection and try again.');
                if (returnToPaywall) enableMapInteraction(); // the paywall had switched the map off
            });
        }

        // Placeholder -- set by initSidebar once sidebar is ready
        var refreshSidebarIfOpen = function() {};
        var openRegionsBrowser = function() {};

        // Re-enable map if current district becomes purchased
        function checkAndReenableMap() {
            if (!currentUser || currentUser.isAnonymous) return;
            const district = findDistrictAtCenter();
            if (district && hasPurchase(district.productPurchaseID)) {
                setMapMaxZoom(21);
                enableMapInteraction();
                document.getElementById('zoom-restrict-overlay').classList.remove('open');
                updateRegionStatus();
                showUnlockToast(district.districtName);
            } else {
                setMapMaxZoom(MAX_FREE_ZOOM);
            }
        }

        // An owner must never be left looking at the price of their own region. checkAndReenableMap
        // looks only at the region at the map centre; the paywall can be open for another one (a lock
        // label, the Regions list) when its sign-in pill is used. _pdSigninWanted = the plan cards are
        // showing (the "no map data" dialog shares this overlay).
        function closePaywallIfOwned() {
            const overlay = document.getElementById('zoom-restrict-overlay');
            const d = lastRestrictedDistrict;
            if (!overlay.classList.contains('open') || !_pdSigninWanted) return;
            if (!d || !hasPurchase(d.productPurchaseID)) return;
            overlay.classList.remove('open');
            enableMapInteraction();
            showUnlockToast(d.districtName);
        }

        // Find matching entry in activePurchases (exact match only, with normalization)
        function findPurchaseEntry(productId) {
            if (!productId) return null;
            const pid = productId.toLowerCase().replace(/gst$/, '');
            const pidNoPrefix = pid.replace(/^district/, '');
            return activePurchases.get(pid) ||
                   activePurchases.get('district' + pid) ||
                   activePurchases.get(pidNoPrefix) ||
                   null;
        }

        // Check if a product is purchased (excludes refunded entries)
        function hasPurchase(productId) {
            var entry = findPurchaseEntry(productId);
            return entry !== null && !entry.refunded;
        }

        // Check Firebase DB directly for a purchase entry (handles mobile→web sync lag,
        // just-issued admin overrides, and cross-device purchases). Mirrors the
        // three-source filter in getPurchaseStatus/getActiveProductIntIds — if any
        // source has a live entry, we consider it an unlock.
        // skipBackgroundSync: when true (passed only by the zoom paywall re-check), the
        // fire-and-forget fetchPurchaseStatus(true) below is NOT run on a hit. That server
        // re-fetch can, while the server's getPurchaseStatus is still lagging RTDB, clear
        // and repopulate activePurchases WITHOUT the just-confirmed entry and re-clamp zoom
        // to 14 — a brief snap right after this fresh client read unlocked the map. We already
        // cached the entry (activePurchases.set) and refreshed the edge token, so the re-fetch
        // is redundant here; other callers keep it (default false). Safety unchanged: we only
        // reach this on a non-refunded, unexpired, authoritative grant.
        async function checkFirebasePurchaseEntry(productId, skipBackgroundSync) {
            if (!currentUser || currentUser.isAnonymous || !currentUser.email || !productId) return false;
            try {
                const emailKey = currentUser.email.replace(/\./g, ',');
                const now = Date.now();
                const [webSnap, overrideSnap, androidSnap] = await Promise.all([
                    firebase.database().ref('GISWebOneTimePurchases/' + emailKey + '/' + productId).once('value'),
                    firebase.database().ref('overrideGISMaharashtra/' + emailKey + '/districts/' + productId).once('value'),
                    firebase.database().ref('GISAPPOneTimePurchase/' + emailKey + '/' + productId).once('value'),
                ]);

                var entry = null;

                var webRaw = webSnap.val();
                if (webRaw) {
                    var webExp = typeof webRaw === 'number' ? webRaw : (webRaw.expiry || 0);
                    // Default empty/missing/number-format plan to 'web' and accept it —
                    // matches the server getPurchaseStatus, which treats a web node with no
                    // plan as 'web'. The old `webPlan !== ''` guard wrongly refused those,
                    // so the re-check could fail to rescue a genuinely-owned legacy entry.
                    var webPlan = (typeof webRaw === 'object') ? (webRaw.plan || 'web') : 'web';
                    var webRef = (typeof webRaw === 'object') ? (webRaw.refunded === true) : false;
                    if (!webRef && webExp > now && webPlan !== 'onetime') {
                        entry = { expiry: webExp, plan: webPlan };
                    }
                }

                if (!entry) {
                    var ovRaw = overrideSnap.val();
                    if (ovRaw && ovRaw.expiry) {
                        var ovExp = new Date(ovRaw.expiry).getTime();
                        if (ovExp > now) entry = { expiry: ovExp, plan: 'override' };
                    }
                }

                if (!entry) {
                    var aRaw = androidSnap.val();
                    if (aRaw) {
                        var aExp = typeof aRaw === 'number' ? aRaw : (aRaw.expiry || 0);
                        var aPlan = (typeof aRaw === 'object') ? (aRaw.plan || '') : '';
                        var aRef = (typeof aRaw === 'object') ? (aRaw.refunded === true) : false;
                        if (!aRef && aExp > now && aPlan !== 'onetime' && aPlan !== '') {
                            entry = { expiry: aExp, plan: aPlan };
                        }
                    }
                }

                // NOTE: active subscriptions need no separate read here — the
                // subscription.charged/confirm flow writes the granted expiry through to
                // GISWebOneTimePurchases with plan:"subscription" (functions/index.js:1717),
                // so the web read above already catches them. The only uncovered case is the
                // 3-day renewing bridge with a stale local cache, which self-heals via the
                // purchase listener; not worth an extra per-paywall read.
                if (!entry) return false;

                // Valid entry found — update in-memory cache and refresh mmp-token so
                // the edge gate lets the newly-allowed district's tiles through.
                activePurchases.set(productId, entry);
                // Await the cookie refresh — otherwise the caller will re-trigger tile
                // loads before the new JWT is installed, and tiles 403 at the edge.
                try { await fetchCloudFrontCookies(); } catch (e) { /* non-fatal; fall back to TTL-based refresh */ }
                // Full sync in background (covers other purchases + keeps activePurchases honest).
                // Skipped for the zoom paywall re-check (see skipBackgroundSync above) to avoid a
                // lagging-server re-clamp right after this read unlocked the map; other sync
                // triggers (auth, region change, tab focus, realtime listener) keep it honest.
                if (!skipBackgroundSync) fetchPurchaseStatus(true);
                return true;
            } catch (e) {
                console.error('checkFirebasePurchaseEntry error:', e);
                return false;
            }
        }

        // Get plan type for a purchased product
        function getPurchasePlan(productId) {
            const entry = findPurchaseEntry(productId);
            return entry ? (entry.plan || '') : '';
        }

        // Get expiry for a purchased product
        function getPurchaseExpiry(productId) {
            const entry = findPurchaseEntry(productId);
            return entry ? (entry.expiry || 0) : 0;
        }

        function calcDaysLeft(expiry) {
            var ms = Math.max(0, expiry - Date.now());
            var d = Math.floor(ms / 86400000);
            var h = Math.floor((ms % 86400000) / 3600000);
            var m = Math.floor((ms % 3600000) / 60000);
            if (d > 0) return d + 'd ' + h + 'h';
            if (h > 0) return h + 'h ' + m + 'm';
            return m + 'm';
        }

        function formatSubscriptionCountdown(expiry, status) {
            if (!expiry || expiry - Date.now() <= 0) return 'Expired';
            var date = new Date(expiry).toLocaleDateString('en-GB', {
                day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata'
            });
            var verb = (status && status !== 'active') ? 'Expires on ' : 'Renews on ';
            return verb + date;
        }

        // Buy a 7-day pass
        async function buyRegion(productId, regionName) {
            try {
                mmAnalytics.event('select_item', {
                    item_id: productId,
                    item_name: regionName,
                    item_category: 'dp_7day'
                });
            } catch (e) {}
            if (!currentUser || currentUser.isAnonymous) {
                // Show login dialog — store purchase intent so we can resume after sign-in
                pendingPurchase = { productId, regionName };
                document.getElementById('auth-dialog-desc').textContent =
                    'Sign in with your Google account to purchase the 7-Day Pass for ' + regionName + '.';
                document.getElementById('auth-dialog-weblabel').style.display = 'block';
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }

            // Silent-unlock if already owned (e.g. pendingPurchase resumed after
            // login over a region the account already purchased on another device).
            // fetchPurchaseStatus(true) ran in the auth listener before this
            // re-trigger, so activePurchases is fresh — no need to call createOrder.
            if (hasPurchase(productId)) {
                document.getElementById('zoom-restrict-overlay').classList.remove('open');
                setMapMaxZoom(21);
                enableMapInteraction();
                showUnlockToast(regionName);
                try { await fetchCloudFrontCookies(); } catch (e) {}
                clearAllLayersOfType(dpOverlays);
                dpTileStatus = Array(dpLayerData.length).fill(false);
                loadTilesBasedOnViewport();
                lastCheckedRegionId = null;
                stickyTile = null;
                stickyDistrict = null;
                return;
            }

            // Show loading overlay
            const loadingOverlay = document.getElementById('payment-loading-overlay');
            document.getElementById('payment-loading-sub').textContent = '7-Day Pass: ' + regionName;
            loadingOverlay.classList.add('open');

            try {
                loadRazorpay().catch(function() {});
                const createOrder = functions.httpsCallable('createOrder');
                const { data } = await createOrder({ productId, regionName });

                // Hide loading before Razorpay opens
                loadingOverlay.classList.remove('open');

                const options = {
                    key: 'rzp_live_SXr1BKnoysSo9r',
                    order_id: data.orderId,
                    amount: data.amount,
                    currency: data.currency || 'INR',
                    name: 'Development Plans (GIS)',
                    description: 'Web only (not Android) — 7-Day Pass: ' + regionName,
                    prefill: {
                        email: currentUser.email,
                        name: currentUser.displayName || ''
                    },
                    // Lock the checkout email to the signed-in account. Editable, it let a buyer type another address (pay_TqKiUqCMPJnn0x, 2026-10-21: bought on patilrajlaxmi105@, receipt filed under mahadevrao90@), so Razorpay search and the support card showed the payment on the wrong account.
                    readonly: { email: true },
                    theme: { color: '#008577' },
                    handler: async function(response) {
                        updateStatus('Payment successful! Activating...');
                        try {
                            // Instantly verify and activate — no webhook wait
                            const confirmPayment = functions.httpsCallable('confirmPayment');
                            await confirmPayment({
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_signature: response.razorpay_signature,
                                productId: productId,
                                regionName: regionName
                            });
                            try {
                                mmAnalytics.event('purchase', {
                                    transaction_id: response.razorpay_payment_id,
                                    value: (data.amount || 0) / 100,
                                    currency: data.currency || 'INR',
                                    items: [{ item_id: productId, item_name: regionName, item_category: 'dp_7day' }]
                                });
                                mmAnalytics.clarityTag('plan', 'paid');
                            } catch (e) {}
                            // Passing productId makes fetchPurchaseStatus re-issue the
                            // mmp-token, assert the new district is actually in it, and
                            // rebuild the DP overlays — otherwise zoom 15+ tiles would 403
                            // at the edge until the user reloaded the page.
                            await fetchPurchaseStatus(true, productId);
                            enableMapInteraction();
                            document.getElementById('zoom-restrict-overlay').classList.remove('open');
                            setMapMaxZoom(21); // unlock zoom after purchase
                            lastCheckedRegionId = null; // force re-evaluate
                            stickyTile = null;
                            stickyDistrict = null;
                            // Clear the paywall re-check debounce so an immediate re-zoom after
                            // paying always does a fresh read instead of being skipped for ~2s.
                            _lastFirebaseCheckPid = null;
                            updateStatus('Region activated!');
                            // If a village purchase was pending, show village dialog now
                            if (pendingVillageAfterDP) {
                                var villageToShow = pendingVillageAfterDP;
                                pendingVillageAfterDP = null;
                                setTimeout(function() {
                                    showVillagePurchaseDialog(villageToShow);
                                }, 500);
                            }
                        } catch (e) {
                            console.error('Confirm payment error:', e);
                            // Fallback: wait for webhook
                            setTimeout(() => fetchPurchaseStatus(true), 3000);
                            setTimeout(() => fetchPurchaseStatus(true), 8000);
                        }
                    },
                    modal: {
                        ondismiss: function() {
                            updateStatus('Payment cancelled');
                            pendingVillageAfterDP = null;
                        }
                    }
                };

                await loadRazorpay('Could not load payment gateway. Please check your internet connection or disable ad blocker.');
                try {
                    mmAnalytics.event('begin_checkout', {
                        currency: data.currency || 'INR',
                        value: (data.amount || 0) / 100,
                        items: [{ item_id: productId, item_name: regionName, item_category: 'dp_7day' }]
                    });
                } catch (e) {}
                const rzp = new Razorpay(options);
                try {
                    rzp.on('payment.failed', function(resp) {
                        var err = (resp && resp.error) || {};
                        mmAnalytics.event('payment_failed', {
                            item_id: productId,
                            item_category: 'dp_7day',
                            code: String(err.code || '').slice(0, 60),
                            reason: String(err.reason || err.description || '').slice(0, 120)
                        });
                    });
                } catch (e) {}
                rzp.open();
            } catch (error) {
                loadingOverlay.classList.remove('open');
                console.error('Purchase error:', error);
                // Firebase JS SDK 8.x callable wraps HttpsError codes as
                // "functions/<code>" on the client — match both forms.
                var ecode = (error && error.code) || '';
                if (ecode === 'already-exists' || ecode === 'functions/already-exists') {
                    // Already purchased — unlock the region and close paywall
                    await fetchPurchaseStatus(true);
                    setMapMaxZoom(21);
                    enableMapInteraction();
                    document.getElementById('zoom-restrict-overlay').classList.remove('open');
                    showUnlockToast(regionName);
                } else {
                    alert('Payment error: ' + (error.message || error.code || JSON.stringify(error)));
                }
                updateStatus('Payment failed');
            }
        }

        // Subscribe to a weekly auto-renewing plan
        async function subscribeRegion(productId, regionName) {
            try {
                mmAnalytics.event('select_item', {
                    item_id: productId,
                    item_name: regionName,
                    item_category: 'subscription'
                });
            } catch (e) {}
            if (!currentUser || currentUser.isAnonymous) {
                pendingPurchase = { productId, regionName, purchaseType: 'subscription' };
                document.getElementById('auth-dialog-desc').textContent =
                    'Sign in with your Google account to subscribe to ' + regionName + '.';
                document.getElementById('auth-dialog-weblabel').style.display = 'block';
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }

            // Silent-unlock if already active (one-time or subscription) — same
            // post-login resume case as buyRegion. hasPurchase covers both plan
            // types (see this function's own existing use at line below).
            if (hasPurchase(productId)) {
                document.getElementById('zoom-restrict-overlay').classList.remove('open');
                setMapMaxZoom(21);
                enableMapInteraction();
                showUnlockToast(regionName);
                try { await fetchCloudFrontCookies(); } catch (e) {}
                clearAllLayersOfType(dpOverlays);
                dpTileStatus = Array(dpLayerData.length).fill(false);
                loadTilesBasedOnViewport();
                lastCheckedRegionId = null;
                stickyTile = null;
                stickyDistrict = null;
                return;
            }

            var loadingOverlay = document.getElementById('payment-loading-overlay');
            var subUnit = (cachedSubPricing.get('default') || {}).periodUnit || 'week';
            var subUnitLabel = subUnit === 'day' ? 'Daily' : subUnit === 'week' ? 'Weekly' : subUnit === 'month' ? 'Monthly' : subUnit;
            document.getElementById('payment-loading-sub').textContent = subUnitLabel + ' Subscription: ' + regionName;
            loadingOverlay.classList.add('open');

            try {
                loadRazorpay().catch(function() {});
                var createSubscription = functions.httpsCallable('createSubscription');
                var result = await createSubscription({ productId: productId, regionName: regionName });

                loadingOverlay.classList.remove('open');

                // Customer already has a halted/pending subscription for this
                // region — resume it by paying the outstanding invoice instead
                // of creating a duplicate. renewRegionSubscription opens the
                // Razorpay invoice checkout; subscription.charged reactivates
                // the SAME subscription.
                if (result.data && result.data.action === 'recover') {
                    return renewRegionSubscription(productId, regionName);
                }

                var subscriptionId = result.data.subscriptionId;

                // Poll for webhook confirmation — don't trust Razorpay UI result
                // quiet: a background check after a cancelled checkout — no overlay, no
                // "being processed" message; it only unlocks if a late UPI payment lands.
                // slow: the second, background phase. UPI AutoPay can take longer than the first 3 min
                // (3 of ~250 subscriptions on 2026-10-10..24 activated 3.5-7 min after payment); the page
                // used to stop there with "refresh in a minute" and the customer wrote in while still locked.
                // Now it keeps checking every 20 s for up to 15 more min (45 calls at most) and unlocks itself.
                function pollForSubscriptionActivation(pid, subId, attempts, maxAttempts, quiet, slow) {
                    if (attempts >= maxAttempts) {
                        if (quiet) return;
                        loadingOverlay.classList.remove('open');
                        if (!slow) {
                            updateStatus('Subscription is being processed. The map will unlock by itself in a few minutes.');
                            pollForSubscriptionActivation(pid, subId, 0, 45, false, true);
                            return;
                        }
                        updateStatus('Subscription is still being processed. Please refresh in a few minutes, or contact support if it stays locked.');
                        return;
                    }
                    setTimeout(async function() {
                        // A failed fetch must not end the chain: that left the overlay up for good.
                        try { await fetchPurchaseStatus(true, pid); } catch (e) {}
                        if (hasPurchase(pid)) {
                            // Webhook confirmed — subscription is active
                            try {
                                mmAnalytics.event('purchase', {
                                    transaction_id: subId,
                                    currency: 'INR',
                                    items: [{ item_id: pid, item_name: regionName, item_category: 'subscription' }]
                                });
                                mmAnalytics.clarityTag('plan', 'paid');
                            } catch (e) {}
                            await fetchSubscriptionStatus();
                            // The mmp-token refresh + DP overlay rebuild already happened
                            // inside the fetchPurchaseStatus(true, pid) call above, which
                            // saw the entitlement appear. Nothing to redo here.
                            enableMapInteraction();
                            document.getElementById('zoom-restrict-overlay').classList.remove('open');
                            setMapMaxZoom(21);
                            lastCheckedRegionId = null;
                            stickyTile = null;
                            stickyDistrict = null;
                            loadingOverlay.classList.remove('open');
                            updateStatus('Subscription active!');
                        } else {
                            pollForSubscriptionActivation(pid, subId, attempts + 1, maxAttempts, quiet, slow);
                        }
                    }, slow ? 20000 : 3000); // every 3 s, then every 20 s in the slow phase
                }

                var options = {
                    key: 'rzp_live_SXr1BKnoysSo9r',
                    subscription_id: subscriptionId,
                    name: 'Development Plans (GIS)',
                    description: 'Web only (not Android) — ' + subUnitLabel + ' Subscription: ' + regionName,
                    prefill: {
                        email: currentUser.email,
                        name: currentUser.displayName || ''
                    },
                    // Checkout email locked to the signed-in account (see the 7-Day Pass checkout).
                    readonly: { email: true },
                    theme: { color: '#008577' },
                    handler: async function(response) {
                        // Payment went through Razorpay UI — show processing.
                        document.getElementById('payment-loading-text').textContent = 'Processing subscription...';
                        document.getElementById('payment-loading-sub').textContent = regionName;
                        loadingOverlay.classList.add('open');
                        updateStatus('Processing subscription...');
                        // Primary path: call confirmSubscription directly so
                        // access syncs even if the Razorpay webhook is delayed
                        // or rejected. The function is idempotent, so if the
                        // webhook already ran this is a cheap no-op.
                        try {
                            var confirmSub = functions.httpsCallable('confirmSubscription');
                            await confirmSub({ subscriptionId: subscriptionId, productId: productId });
                        } catch (e) {
                            // Expected when Razorpay hasn't flipped status to
                            // "active" yet (UPI AutoPay can lag a few seconds
                            // between authorization and first charge). Polling
                            // below waits for the webhook in that case.
                            console.warn('confirmSubscription fallback:', e && (e.message || e.code) || e);
                        }
                        // 60 x 3s = 3 minutes. UPI AutoPay mandates routinely take 1-2 min
                        // between authorization and subscription.activated; the old 10-attempt
                        // (30s) budget expired first and abandoned the only path that refreshed
                        // the edge token, leaving paying customers on a blank premium map.
                        pollForSubscriptionActivation(productId, subscriptionId, 0, 60);
                    },
                    modal: {
                        ondismiss: async function() {
                            // User closed Razorpay modal — payment may still have gone through.
                            document.getElementById('payment-loading-text').textContent = 'Checking payment status...';
                            document.getElementById('payment-loading-sub').textContent = regionName;
                            loadingOverlay.classList.add('open');
                            updateStatus('Checking payment status...');
                            try {
                                var confirmSub = functions.httpsCallable('confirmSubscription');
                                await confirmSub({ subscriptionId: subscriptionId, productId: productId });
                            } catch (e) {
                                console.warn('confirmSubscription (ondismiss) fallback:', e && (e.message || e.code) || e);
                                // "Status: created" = nothing was authorised, i.e. a plain cancel:
                                // close the overlay now instead of blocking the map for a minute.
                                // ("authenticated" = UPI mandate approved, charge pending -> keep waiting.)
                                if (/failed-precondition/.test(String(e && e.code)) && /Status: created\b/.test(String(e && e.message))) {
                                    loadingOverlay.classList.remove('open');
                                    updateStatus('Payment cancelled');
                                    pollForSubscriptionActivation(productId, subscriptionId, 0, 20, true);
                                    return;
                                }
                            }
                            pollForSubscriptionActivation(productId, subscriptionId, 0, 20);
                        }
                    }
                };

                await loadRazorpay();
                try {
                    mmAnalytics.event('begin_checkout', {
                        currency: 'INR',
                        items: [{ item_id: productId, item_name: regionName, item_category: 'subscription' }]
                    });
                } catch (e) {}
                var rzp = new Razorpay(options);
                try {
                    rzp.on('payment.failed', function(resp) {
                        var err = (resp && resp.error) || {};
                        mmAnalytics.event('payment_failed', {
                            item_id: productId,
                            item_category: 'subscription',
                            code: String(err.code || '').slice(0, 60),
                            reason: String(err.reason || err.description || '').slice(0, 120)
                        });
                    });
                } catch (e) {}
                rzp.open();
            } catch (error) {
                loadingOverlay.classList.remove('open');
                console.error('Subscription error:', error);
                var ecode = (error && error.code) || '';
                if (ecode === 'already-exists' || ecode === 'functions/already-exists') {
                    await fetchPurchaseStatus(true);
                    if (hasPurchase(productId)) {
                        setMapMaxZoom(21);
                        enableMapInteraction();
                        document.getElementById('zoom-restrict-overlay').classList.remove('open');
                        showUnlockToast(regionName);
                    }
                } else {
                    alert('Subscription error: ' + (error.message || error.code || JSON.stringify(error)));
                }
                updateStatus('');
            }
        }

        // Cancel a weekly subscription — show professional confirmation dialog
        function cancelRegionSubscription(productId, regionName) {
            var overlay = document.getElementById('cancel-sub-overlay');
            document.getElementById('cancel-sub-region').textContent = regionName;

            var accessLine = document.getElementById('cancel-sub-access-line');
            if (accessLine) {
                var sub = activeSubscriptions.get(productId);
                var purchase = activePurchases.get(productId);
                var accessUntil = (sub && sub.currentPeriodEnd) || (purchase && purchase.expiry) || 0;
                if (accessUntil) {
                    var dateStr = new Date(accessUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                    accessLine.textContent = 'Your access will continue till ' + dateStr + ' even if cancelled';
                } else {
                    accessLine.textContent = 'Your access continues until the current period ends';
                }
            }

            // Replace buttons to remove old listeners
            var confirmBtn = document.getElementById('cancel-sub-confirm');
            var newConfirm = confirmBtn.cloneNode(true);
            newConfirm.id = 'cancel-sub-confirm';
            confirmBtn.parentNode.replaceChild(newConfirm, confirmBtn);

            var keepBtn = document.getElementById('cancel-sub-keep');
            var newKeep = keepBtn.cloneNode(true);
            newKeep.id = 'cancel-sub-keep';
            keepBtn.parentNode.replaceChild(newKeep, keepBtn);

            newKeep.addEventListener('click', function() {
                overlay.classList.remove('open');
            });

            newConfirm.addEventListener('click', async function() {
                // Hide cancel dialog, show loading overlay
                overlay.classList.remove('open');
                var loadingOverlay = document.getElementById('payment-loading-overlay');
                document.getElementById('payment-loading-text').textContent = 'Cancelling subscription...';
                document.getElementById('payment-loading-sub').textContent = regionName;
                loadingOverlay.classList.add('open');
                try {
                    var cancel = functions.httpsCallable('cancelSubscription');
                    var result = await cancel({ productId: productId });
                    await fetchSubscriptionStatus();
                    loadingOverlay.classList.remove('open');
                    var accessUntil = result.data.accessUntil;
                    var dateStr = accessUntil ? new Date(accessUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'end of period';
                    renderSettingsPurchases();
                    updateStatus('Subscription cancelled — access until ' + dateStr);
                } catch (e) {
                    loadingOverlay.classList.remove('open');
                    console.error('Cancel subscription error:', e);
                    alert('Failed to cancel: ' + (e.message || e.code || 'Unknown error'));
                }
            });

            overlay.classList.add('open');
        }

        // Manual retry for a subscription in the 3-day grace window after an
        // Autopay charge failure. Fetches the open Razorpay invoice via a
        // server callable, then opens Razorpay Checkout against that invoice.
        // On success, the subscription.charged webhook clears grace and extends
        // the period; we just poll fetchSubscriptionStatus a couple of times.
        async function renewRegionSubscription(productId, regionName) {
            if (!currentUser || currentUser.isAnonymous) {
                alert('Please sign in to renew.');
                return;
            }
            var loadingOverlay = document.getElementById('payment-loading-overlay');
            document.getElementById('payment-loading-text').textContent = 'Preparing renewal...';
            document.getElementById('payment-loading-sub').textContent = regionName;
            loadingOverlay.classList.add('open');
            try {
                var getInvoice = functions.httpsCallable('getSubscriptionRenewInvoice');
                loadRazorpay().catch(function() {});
                var result = await getInvoice({ productId: productId });
                var inv = result.data;
                if (inv && inv.lapsed) {
                    // Failed cycle is too old to revive fairly (server-side
                    // withinReviveWindow). Fall back to the fresh-subscribe flow:
                    // createSubscription cancels the dead sub and creates a new
                    // one anchored to today, so the customer gets a full week.
                    loadingOverlay.classList.remove('open');
                    return subscribeRegion(productId, regionName);
                }
                if (!inv || !inv.invoiceId) {
                    loadingOverlay.classList.remove('open');
                    alert('Could not find a pending invoice to renew. Please refresh.');
                    return;
                }

                await loadRazorpay();

                var options = {
                    key: 'rzp_live_SXr1BKnoysSo9r',
                    invoice_id: inv.invoiceId,
                    name: 'Development Plans (GIS)',
                    description: 'Web only (not Android) — Renew subscription: ' + regionName,
                    prefill: {
                        email: currentUser.email,
                        name: currentUser.displayName || ''
                    },
                    // Checkout email locked to the signed-in account (see the 7-Day Pass checkout).
                    readonly: { email: true },
                    theme: { color: '#008577' },
                    handler: async function(response) {
                        document.getElementById('payment-loading-text').textContent = 'Confirming renewal...';
                        // Webhook flips status to active and clears grace flags.
                        setTimeout(function() {
                            fetchSubscriptionStatus().then(function() {
                                renderSettingsPurchases();
                                loadingOverlay.classList.remove('open');
                            });
                        }, 3000);
                        setTimeout(function() {
                            fetchSubscriptionStatus().then(renderSettingsPurchases);
                        }, 8000);
                    },
                    modal: {
                        ondismiss: function() {
                            // User closed the modal — payment may still have gone through.
                            setTimeout(function() {
                                fetchSubscriptionStatus().then(function() {
                                    renderSettingsPurchases();
                                    loadingOverlay.classList.remove('open');
                                });
                            }, 2000);
                        }
                    }
                };
                loadingOverlay.classList.remove('open');
                new Razorpay(options).open();
            } catch (e) {
                loadingOverlay.classList.remove('open');
                var msg = (e && (e.message || e.code)) || 'Could not start renewal.';
                alert('Renew failed: ' + msg);
                console.error('renewRegionSubscription:', e);
            }
        }

        // Debounce for checkFirebasePurchaseEntry — prevents rapid DB reads on zoom
        let _lastFirebaseCheckPid = null;
        let _lastFirebaseCheckTime = 0;

        // Global variables
        let map;
        let markers = [];
        let currentOpacity = 0.5;

        // Zoom restriction
        // Region detection now uses tile polygon boundaries from dpLayerData
        let zoomBypassActive = false; // true when programmatic zoom should skip restriction
        let mapInteractionDisabled = false;
        let lastRestrictedDistrict = null; // remember district for unlock button
        let lastCheckedRegionId = null; // cache to skip re-processing same region
        let lastToastedRegionId = null; // prevent repeated toasts when tiles oscillate
        let stickyTile = null;          // last detected tile — prevents false region switches during zoom
        let stickyDistrict = null;      // district result paired with stickyTile
        // productPurchaseID of the region currently under the cursor (the zoom focus),
        // or null. Maintained by the hover handlers (which already resolve the focus
        // region every move/refresh) so the CENTER-based zoom-ceiling logic can keep
        // zoom unlocked when the user points at a region they OWN even though the
        // crosshair sits on an unowned neighbour. See the wheel pre-unlock + checkRegionOnMove.
        let _cursorFocusPid = null;
        let lastRegionCenterLat = 0;   // center when region was last detected
        let lastRegionCenterLng = 0;   // used to distinguish zoom from pan
        let bannerDismissedForRegion = null; // track dismissed region to avoid re-showing
        let dialogTriggeredByRegionEntry = false; // distinguish region-entry vs zoom triggers
        const MAX_FREE_ZOOM = 14;

        // Guarded wrapper — avoids redundant map.setOptions({maxZoom}) calls during
        // continuous wheel/pinch zoom. Each setOptions triggers a sync map state
        // recompile, so calling it 30x per gesture with the same value causes jank.
        let _currentMaxZoom = null;
        // The cap the entitlement/paywall paths asked for (21 when a plan is in view,
        // MAX_FREE_ZOOM otherwise), remembered so the overlay clamp in
        // checkOverlayZoomLimit can lower it over a shallow pyramid and hand it straight
        // back when the user leaves. fromOverlay = "this is the clamp talking", which must
        // never overwrite what the entitlement path wants.
        let _entitlementMaxZoom = null;
        // Set by initMap once the layer helpers exist: returns the deepest tile zoom that
        // exists under the cursor (else under the centre), or -1 when nothing is known yet.
        let _tileCeilingFn = null;
        let _lastCursorPoint = null;
        function setMapMaxZoom(z, fromOverlay) {
            if (!fromOverlay) {
                _entitlementMaxZoom = z;
                // 🛑 THE TILE CEILING IS ENFORCED HERE, not at the call sites. The
                // zoom_changed handlers re-assert a blanket 21 on EVERY tick ("let the
                // owned-region zoom through"), which overrode any cap applied elsewhere and
                // produced the overshoot-then-snap-back. Capping centrally means no call
                // site can raise the camera above tiles that exist. This only ever LOWERS z,
                // so the paywall ceilings (14) and the demo ceiling (18) are untouched.
                if (_tileCeilingFn) {
                    const t = _tileCeilingFn();
                    if (typeof t === 'number' && t >= 0 && t < z) z = t;
                }
            }
            if (_currentMaxZoom === z) return;
            _currentMaxZoom = z;
            map.setOptions({ maxZoom: z });
        }

        // Guards for the locked-region zoom_changed branch. Previously each zoom tick
        // queued a fresh addListenerOnce('idle',...) and re-scanned all district
        // polygons; a 30-tick gesture queued 30 handlers that all fired at gesture end.
        let _pendingLockedIdle = false;

        // Village-boundary geojson (ported from Android pipeline)
        const MIN_ZOOM_FOR_GEOJSON = 12;
        // CloudFront-hosted zips. Folder name is an upload-pipeline marker,
        // not a file-format hint — contents are still .zip, unzipped client-side.
        // Served through signed cookies — same auth as tiles.
        const GEOJSON_BASE_PATH = `https://${TILE_HOST}/dpplans/0geojson_dontUnzip/`;
        const GEOJSON_MAX_CONCURRENT_DOWNLOADS = 3;

        // Solapur decorative overlay (labels, TP scheme dashed polygons, archaeological
        // magenta buffer lines) — ported from Android Constants.kt. Quadratic ease-out
        // fade: drops fast right after z12 so labels get out of the way for the overview,
        // then slows asymptotically to a near-invisible floor at z16. Fully hidden at
        // z17 and above so high-zoom DP tile detail isn't obscured.
        //   z ≤ 12          → 100% opaque
        //   z 12 → 17       → ease-out 1.00 → ~0.18 (steep early, gentle late)
        //   z ≥ 17          → hidden
        const SOLAPUR_FADE_MIN_ZOOM = 12;   // at/below this zoom labels are fully opaque
        const SOLAPUR_HIDE_ZOOM     = 17;   // at/above this zoom labels are hidden
        const SOLAPUR_HIDE_OPACITY  = 0.15; // floor opacity that the ease-out approaches

        // Low-memory device gate — skip heavy GeoJSON + Solapur overlays on < 8 GB devices.
        // navigator.deviceMemory is Chrome/Edge/Opera/Samsung Internet (covers most
        // Android traffic). Returns GiB rounded to nearest power-of-two bucket
        // (0.25, 0.5, 1, 2, 4, 8). Undefined on Firefox/Safari → treated as capable.
        const IS_LOW_MEMORY_DEVICE = (navigator.deviceMemory || 8) < 8;
        let isVillageBoundaryEnabled = !IS_LOW_MEMORY_DEVICE;

        // ---------- District bounds index (CDN file d5.bin, localStorage-cached) ----------
        // Source of truth is Firebase RTDB node `districtBboxes`, populated by the
        // districtBboxPublisher AWS Lambda whenever a zip is uploaded/deleted to
        // s3://www.mapdata.com/dpplans/0geojson_dontUnzip/. The auto-publish pipeline
        // mirrors that node to data/database/d5.bin (+.gz), exactly like d1-d4, and bumps
        // appConfig/dataVersions/layer_bbox once the file is live.
        //
        // It used to be read straight from RTDB, and the web SDK keeps no disk copy of
        // RTDB data (unlike the Android app's persistence), so every visit without a warm
        // cache -- a third of map loads on 2026-09-28: new visitors, in-app browsers,
        // crawlers -- downloaded the whole node from the database. Now those visits pull
        // the CDN file through getCachedOrFetchLayer, the same path as the layers, and
        // RTDB is read only if the file cannot be fetched at all.
        //
        // ⚠️ Keyed on `layer_bbox`, NOT `layer_district_bbox`: the Lambda bumps the latter the
        // moment it writes RTDB, before d5.bin is rebuilt, so a browser would cache the old
        // file under the new version. The pipeline bumps `layer_bbox` only once d5.bin is live.
        //
        // Kept as `let` so the synchronous localStorage seed populates entries
        // before the first viewport check on warm-cache loads. On cold cache
        // the array starts empty; first call to _doLoadGeoJsonForViewport awaits
        // loadDistrictBboxIndex() to guarantee data before iterating.
        const DISTRICT_BBOX_CACHE_KEY = 'layer_bbox';
        const DISTRICT_BBOX_VERSION_KEY = 'layer_bbox';
        const DISTRICT_BBOX_FILE = 'd5';
        let GEOJSON_DISTRICT_INDEX = [];
        let _districtBboxLoadPromise = null;

        // The node (as published, or as read from RTDB) -> the compact array the viewport
        // code iterates. Keys in RTDB order (integer-like first, then lexical), which is the
        // order the old snapshot.forEach produced.
        function _bboxIndexFromNode(node) {
            const out = [];
            if (!node || typeof node !== 'object') return out;
            const isInt = (k) => /^-?\d{1,10}$/.test(k);
            const keys = Object.keys(node).sort((a, b) => {
                if (isInt(a) && isInt(b)) return Number(a) - Number(b);
                if (isInt(a)) return -1;
                if (isInt(b)) return 1;
                return a < b ? -1 : a > b ? 1 : 0;
            });
            for (const key of keys) {
                const v = node[key];
                const b = v && v.bbox;
                if (!b || typeof b.north !== 'number') continue;
                const fileName = v.fileName || (key + '.zip');
                out.push({
                    name: v.name || key,
                    file: fileName.replace(/\.zip$/i, ''),
                    n: b.north, s: b.south, e: b.east, w: b.west,
                });
            }
            return out;
        }

        (function _seedDistrictBboxFromCache() {
            try {
                // The pre-d5 cache held the converted array under another key; drop it.
                localStorage.removeItem('layer_district_bbox');
                const raw = localStorage.getItem(DISTRICT_BBOX_CACHE_KEY);
                if (!raw) return;
                const parsed = JSON.parse(raw);
                if (parsed && parsed.d) GEOJSON_DISTRICT_INDEX = _bboxIndexFromNode(parsed.d);
            } catch (e) { /* ignore */ }
        })();

        function _refetchDistrictBbox() {
            _districtBboxLoadPromise = null;
            loadDistrictBboxIndex();
        }

        function loadDistrictBboxIndex() {
            if (_districtBboxLoadPromise) return _districtBboxLoadPromise;
            _districtBboxLoadPromise = getCachedOrFetchLayer(
                DISTRICT_BBOX_CACHE_KEY, DISTRICT_BBOX_FILE, DISTRICT_BBOX_VERSION_KEY, _refetchDistrictBbox)
                .then(function(node) {
                    // getCachedOrFetchLayer never rejects: a failed fetch resolves to null
                    // (see the warning under it). Treat that as unavailable, or a cold visit
                    // would keep an empty index for the whole session and never fall back.
                    if (!node) throw new Error(DISTRICT_BBOX_FILE + ' fetch failed');
                    const fresh = _bboxIndexFromNode(node);
                    if (fresh.length) GEOJSON_DISTRICT_INDEX = fresh;
                    console.log('[districtBbox] ' + fresh.length + ' districts from ' + DISTRICT_BBOX_FILE);
                    return GEOJSON_DISTRICT_INDEX;
                })
                .catch(async function(e) {
                    // CDN file unreachable (network, or not yet published): the old RTDB read,
                    // so district boundaries never go dark because of the file.
                    console.warn('[districtBbox] ' + DISTRICT_BBOX_FILE + ' unavailable, reading RTDB:', e && e.message);
                    try {
                        const snap = await firebase.database().ref('districtBboxes').once('value');
                        const fresh = _bboxIndexFromNode(snap.val());
                        if (fresh.length) GEOJSON_DISTRICT_INDEX = fresh;
                    } catch (e2) {
                        console.warn('[districtBbox] RTDB read failed:', e2 && e2.message);
                    }
                    _districtBboxLoadPromise = null;   // let the next caller retry the file
                    return GEOJSON_DISTRICT_INDEX;
                });
            return _districtBboxLoadPromise;
        }

        // Kick off the load in the background. Synchronous seed above already populated
        // GEOJSON_DISTRICT_INDEX from cache for warm loads; this resolves the cold-cache
        // case before the first viewport intersection runs (also enforced by an await in
        // _doLoadGeoJsonForViewport).
        // 🛑 Deferred, not called inline: getCachedOrFetchLayer reads consts declared much
        // further down this file (LAYER_JSON_BASE, _layerFetchers, _inFlightLayerFetches),
        // which are in their temporal dead zone until the script finishes evaluating.
        setTimeout(loadDistrictBboxIndex, 0);
        // 15-color palette — high contrast, no greys/white/black. Fully opaque so
        // boundaries stay visible on satellite + busy basemaps; prior 0.39 alpha
        // washed out against dense imagery.
        const GEOJSON_DISTRICT_COLORS = [
            'rgba(0,0,255,1)',        'rgba(255,0,0,1)',        'rgba(0,128,0,1)',
            'rgba(255,165,0,1)',      'rgba(128,0,128,1)',      'rgba(255,0,255,1)',
            'rgba(0,255,255,1)',      'rgba(255,255,0,1)',      'rgba(165,42,42,1)',
            'rgba(0,100,0,1)',        'rgba(255,20,147,1)',     'rgba(0,0,139,1)',
            'rgba(255,69,0,1)',       'rgba(75,0,130,1)',       'rgba(0,191,255,1)'
        ];
        let _nextDistrictColorIndex = 0;

        // ===== Measurement State =====
        let measureMode = null;           // null | 'length' | 'area'
        let measurePoints = [];           // Array of {lat, lng}
        let measureMarkers = [];          // google.maps.Marker for vertex dots
        let measurePolyline = null;       // google.maps.Polyline (length mode)
        let measurePolygon = null;        // google.maps.Polygon (area mode)
        let measureLabels = [];           // MeasureLabelOverlay instances
        let measureClickListener = null;  // google.maps.MapsEventListener
        let savedMeasurements = [];       // Persisted measurement objects
        let savedMeasureOverlays = [];    // {id, shapes:[], markers:[], labels:[]}
        let selectedMeasureId = null;     // Currently selected saved measurement
        let measureDeleteIW = null;       // InfoWindow for delete button
        let MeasureLabelOverlay = null;   // Class, assigned in initMap after API loads
        let VertexHandleOverlay = null;   // Class, assigned in initMap after API loads
        let activeVertexHandle = null;    // Current visible vertex handle overlay
        let magnifierMap = null;          // Secondary map for magnifier loupe
        let magnifierVisible = false;
        let projHelper = null;            // OverlayView for lat/lng → screen pixel conversion

        function showMagnifier(latLng) {
            if (!magnifierMap) {
                magnifierMap = new google.maps.Map(document.getElementById('magnifier-map'), {
                    center: latLng,
                    zoom: Math.min(map.getZoom() + 3, 21),
                    mapTypeId: map.getMapTypeId(),
                    disableDefaultUI: true,
                    gestureHandling: 'none',
                    keyboardShortcuts: false
                });
            }
            magnifierMap.setMapTypeId(map.getMapTypeId());
            magnifierMap.setZoom(Math.min(map.getZoom() + 3, 21));
            magnifierMap.setCenter(latLng);
            document.getElementById('magnifier').style.display = 'block';
            magnifierVisible = true;
            positionMagnifier(latLng);
        }

        function moveMagnifier(latLng) {
            if (!magnifierVisible || !magnifierMap) return;
            magnifierMap.setCenter(latLng);
            positionMagnifier(latLng);
        }

        function positionMagnifier(latLng) {
            if (!projHelper || !projHelper.getProjection()) return;
            const containerPx = projHelper.getProjection().fromLatLngToContainerPixel(latLng);
            if (!containerPx) return;
            const mapRect = map.getDiv().getBoundingClientRect();
            const sx = mapRect.left + containerPx.x;
            const sy = mapRect.top + containerPx.y;
            const mag = document.getElementById('magnifier');
            const magW = 120;
            // Position above the touch point; if too close to top, show below
            let top = sy - magW - 30;
            if (top < 0) top = sy + 30;
            mag.style.left = (sx - magW / 2) + 'px';
            mag.style.top = top + 'px';
        }

        function hideMagnifier() {
            document.getElementById('magnifier').style.display = 'none';
            magnifierVisible = false;
        }

        // Haversine distance in meters
        function haversineDistance(p1, p2) {
            const R = 6371000;
            const dLat = (p2.lat - p1.lat) * Math.PI / 180;
            const dLng = (p2.lng - p1.lng) * Math.PI / 180;
            const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                      Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) *
                      Math.sin(dLng / 2) * Math.sin(dLng / 2);
            return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        }

        // Spherical polygon area in square meters
        function sphericalPolygonArea(points) {
            const R = 6371000;
            const rad = Math.PI / 180;
            const n = points.length;
            if (n < 3) return 0;
            let sum = 0;
            for (let i = 0; i < n; i++) {
                const p1 = points[i];
                const p2 = points[(i + 1) % n];
                sum += (p2.lng - p1.lng) * rad *
                       (2 + Math.sin(p1.lat * rad) + Math.sin(p2.lat * rad));
            }
            return Math.abs(sum * R * R / 2);
        }

        function formatDistance(meters, unit) {
            switch (unit) {
                case 'ft': return (meters * 3.28084).toFixed(1) + ' ft';
                case 'km': return (meters / 1000).toFixed(3) + ' km';
                default:   return meters.toFixed(1) + ' m';
            }
        }

        function formatArea(sqMeters, unit) {
            switch (unit) {
                case 'hectare': return (sqMeters / 10000).toFixed(3) + ' ha';
                case 'acre':    return (sqMeters / 4046.856).toFixed(3) + ' ac';
                default:        return sqMeters.toFixed(1) + ' sq m';
            }
        }

        function getTotalDistance(points) {
            let total = 0;
            for (let i = 0; i < points.length - 1; i++) {
                total += haversineDistance(points[i], points[i + 1]);
            }
            return total;
        }

        function getMidpoint(p1, p2) {
            return { lat: (p1.lat + p2.lat) / 2, lng: (p1.lng + p2.lng) / 2 };
        }

        // ===== Vertex Handle (move + delete popup) =====

        function showVertexHandle(marker, callbacks) {
            // callbacks: { onMove(latLng), onMoveEnd(), onDelete() }
            hideVertexHandle();
            activeVertexHandle = new VertexHandleOverlay(marker, callbacks, map);
            // Highlight the vertex
            marker.setIcon({
                path: google.maps.SymbolPath.CIRCLE,
                scale: 10, fillColor: '#FF5722', fillOpacity: 1,
                strokeColor: '#fff', strokeWeight: 3
            });
            activeVertexHandle._origIcon = marker.getIcon();
        }

        function hideVertexHandle() {
            if (!activeVertexHandle) return;
            // Restore vertex icon
            const m = activeVertexHandle._marker;
            if (m && m.getMap()) {
                const isSaved = activeVertexHandle._isSaved;
                const color = isSaved ? '#008577' : '#FF6D00';
                m.setIcon({
                    path: google.maps.SymbolPath.CIRCLE,
                    scale: isSaved ? 7 : 8, fillColor: color, fillOpacity: 1,
                    strokeColor: '#fff', strokeWeight: 2
                });
            }
            activeVertexHandle.setMap(null);
            activeVertexHandle = null;
        }

        function deleteInProgressVertex(idx) {
            hideVertexHandle();
            if (measurePoints.length <= 1) {
                // If only 1 point, just remove it
                measurePoints.splice(idx, 1);
                const removed = measureMarkers.splice(idx, 1);
                removed.forEach(m => m.setMap(null));
            } else {
                measurePoints.splice(idx, 1);
                const removed = measureMarkers.splice(idx, 1);
                removed.forEach(m => m.setMap(null));
            }
            // Reindex remaining markers
            measureMarkers.forEach(function(m, i) { m._ptIndex = i; });
            updateMeasureVisuals();
        }

        function deleteSavedVertex(measId, idx) {
            hideVertexHandle();
            const m = savedMeasurements.find(function(x) { return x.id === measId; });
            if (!m) return;
            const minPts = m.type === 'area' ? 3 : 2;
            if (m.points.length <= minPts) {
                // Too few points — delete entire measurement
                deleteMeasurement(measId);
                return;
            }
            m.points.splice(idx, 1);
            // Remove old overlays and re-render
            const ov = savedMeasureOverlays.find(function(o) { return o.id === measId; });
            if (ov) {
                ov.shapes.forEach(function(s) { s.setMap(null); });
                ov.markers.forEach(function(mk) { mk.setMap(null); });
                ov.labels.forEach(function(l) { l.setMap(null); });
            }
            savedMeasureOverlays = savedMeasureOverlays.filter(function(o) { return o.id !== measId; });
            renderSavedMeasurement(m);
            try {
                localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
            } catch (e) { /* ignore */ }
            updateStatus('Vertex removed');
        }

        // ===== Core Measurement Functions =====

        function startMeasureMode(mode) {
            if (measureMode) stopMeasureMode(false);
            hideVertexHandle();
            deselectMeasurement();
            measureMode = mode;
            measurePoints = [];
            measureMarkers = [];
            measureLabels = [];
            measurePolyline = null;
            measurePolygon = null;

            // Activate pill button
            document.getElementById('btn-measure-length').classList.toggle('active', mode === 'length');
            document.getElementById('btn-measure-area').classList.toggle('active', mode === 'area');

            // Show toolbar
            document.getElementById('measure-toolbar').classList.add('active');
            document.getElementById('measure-info').classList.add('active');
            document.getElementById('measure-info').textContent = mode === 'length' ? '0 m' : '0 sq m';
            document.getElementById('measure-status').textContent = 'Tap to place points';
            document.getElementById('measure-done').disabled = true;

            // Show correct unit selector
            document.getElementById('measure-unit-length').style.display = mode === 'length' ? '' : 'none';
            document.getElementById('measure-unit-area').style.display = mode === 'area' ? '' : 'none';

            // Map interaction
            map.setOptions({ disableDoubleClickZoom: true, draggableCursor: 'crosshair' });
            measureClickListener = map.addListener('click', onMeasureClick);
        }

        function onMeasureClick(event) {
            const pt = { lat: event.latLng.lat(), lng: event.latLng.lng() };
            measurePoints.push(pt);
            const idx = measurePoints.length - 1;

            // Create vertex marker (draggable + tap to show handle)
            const marker = new google.maps.Marker({
                position: event.latLng,
                map: map,
                icon: {
                    path: google.maps.SymbolPath.CIRCLE,
                    scale: 8, fillColor: '#FF6D00', fillOpacity: 1,
                    strokeColor: '#fff', strokeWeight: 2
                },
                zIndex: 1000, clickable: true, draggable: true
            });
            marker._ptIndex = idx;
            marker.addListener('dragstart', function() {
                showMagnifier(marker.getPosition());
            });
            marker.addListener('drag', function() {
                measurePoints[marker._ptIndex] = { lat: marker.getPosition().lat(), lng: marker.getPosition().lng() };
                updateMeasureVisuals();
                moveMagnifier(marker.getPosition());
                if (activeVertexHandle && activeVertexHandle._marker === marker) activeVertexHandle.draw();
            });
            marker.addListener('dragend', function() {
                hideMagnifier();
            });
            marker.addListener('click', function() {
                showVertexHandle(marker, {
                    isSaved: false,
                    onMove: function(latLng) {
                        measurePoints[marker._ptIndex] = { lat: latLng.lat(), lng: latLng.lng() };
                        updateMeasureVisuals();
                    },
                    onMoveEnd: function() {},
                    onDelete: function() {
                        deleteInProgressVertex(marker._ptIndex);
                    }
                });
            });
            measureMarkers.push(marker);
            updateMeasureVisuals();
        }

        function updateMeasureVisuals() {
            const pts = measurePoints;
            const isArea = measureMode === 'area';
            const unitEl = isArea
                ? document.getElementById('measure-unit-area')
                : document.getElementById('measure-unit-length');
            const unit = unitEl.value;

            // Remove old polyline/polygon
            if (measurePolyline) { measurePolyline.setMap(null); measurePolyline = null; }
            if (measurePolygon) { measurePolygon.setMap(null); measurePolygon = null; }

            // Remove old labels
            measureLabels.forEach(l => l.setMap(null));
            measureLabels = [];

            if (pts.length >= 2) {
                const path = pts.map(p => ({ lat: p.lat, lng: p.lng }));

                if (isArea && pts.length >= 3) {
                    measurePolygon = new google.maps.Polygon({
                        paths: path, map: map,
                        strokeColor: '#FF6D00', strokeOpacity: 1, strokeWeight: 3,
                        fillColor: '#FF6D00', fillOpacity: 0.15, zIndex: 999, clickable: false
                    });
                } else {
                    measurePolyline = new google.maps.Polyline({
                        path: path, map: map,
                        strokeColor: '#FF6D00', strokeOpacity: 1, strokeWeight: 3,
                        zIndex: 999, clickable: false
                    });
                }

                // Segment labels
                const segCount = isArea && pts.length >= 3 ? pts.length : pts.length - 1;
                for (let i = 0; i < segCount; i++) {
                    const p1 = pts[i];
                    const p2 = pts[(i + 1) % pts.length];
                    const dist = haversineDistance(p1, p2);
                    const mid = getMidpoint(p1, p2);
                    const text = isArea ? formatDistance(dist, 'm') : formatDistance(dist, unit);
                    const lbl = new MeasureLabelOverlay(
                        new google.maps.LatLng(mid.lat, mid.lng), text, map
                    );
                    measureLabels.push(lbl);
                }
            }

            // Update info display
            const infoEl = document.getElementById('measure-info');
            if (isArea) {
                if (pts.length >= 3) {
                    infoEl.textContent = formatArea(sphericalPolygonArea(pts), unit);
                } else {
                    infoEl.textContent = '0 sq m';
                }
            } else {
                infoEl.textContent = formatDistance(getTotalDistance(pts), unit);
            }

            // Update status text
            const statusEl = document.getElementById('measure-status');
            if (pts.length === 0) statusEl.textContent = 'Tap to place points';
            else if (pts.length === 1) statusEl.textContent = 'Tap next point';
            else statusEl.textContent = pts.length + ' points';

            // Enable/disable done button
            const minPts = isArea ? 3 : 2;
            document.getElementById('measure-done').disabled = pts.length < minPts;
        }

        function clearMeasureOverlays() {
            measureMarkers.forEach(m => m.setMap(null));
            measureMarkers = [];
            if (measurePolyline) { measurePolyline.setMap(null); measurePolyline = null; }
            if (measurePolygon) { measurePolygon.setMap(null); measurePolygon = null; }
            measureLabels.forEach(l => l.setMap(null));
            measureLabels = [];
        }

        function stopMeasureMode(save) {
            if (!measureMode) return;
            hideVertexHandle();

            // Remove click listener
            if (measureClickListener) {
                google.maps.event.removeListener(measureClickListener);
                measureClickListener = null;
            }

            // Save if requested
            if (save) {
                const minPts = measureMode === 'area' ? 3 : 2;
                if (measurePoints.length >= minPts) {
                    saveMeasurement();
                }
            }

            // Clear in-progress overlays
            clearMeasureOverlays();

            // Reset map options
            map.setOptions({ disableDoubleClickZoom: false, draggableCursor: null });

            // Hide UI
            document.getElementById('measure-toolbar').classList.remove('active');
            document.getElementById('measure-info').classList.remove('active');
            document.getElementById('btn-measure-length').classList.remove('active');
            document.getElementById('btn-measure-area').classList.remove('active');

            measureMode = null;
            measurePoints = [];
        }

        // ===== Persistence =====

        function saveMeasurement() {
            const unitEl = measureMode === 'area'
                ? document.getElementById('measure-unit-area')
                : document.getElementById('measure-unit-length');
            const m = {
                id: Date.now(),
                type: measureMode,
                points: measurePoints.map(p => ({ lat: p.lat, lng: p.lng })),
                unit: unitEl.value
            };
            savedMeasurements.push(m);
            try {
                localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
            } catch (e) { /* localStorage full */ }
            renderSavedMeasurement(m);
            updateClearMeasurementsButton();
            updateStatus('Measurement saved');
        }

        function loadSavedMeasurements() {
            try {
                const json = localStorage.getItem('gis_measurements');
                if (!json) return;
                savedMeasurements = JSON.parse(json);
                savedMeasurements.forEach(m => renderSavedMeasurement(m));
            } catch (e) {
                savedMeasurements = [];
            }
            updateClearMeasurementsButton();
        }

        function renderSavedMeasurement(m) {
            const color = '#008577';
            const overlays = { id: m.id, shapes: [], markers: [], labels: [] };

            // Build shapes and labels
            rebuildSavedShapesAndLabels(m, overlays, color);

            // Vertex markers (draggable + tap to show move handle + delete)
            m.points.forEach(function(p, idx) {
                const marker = new google.maps.Marker({
                    position: { lat: p.lat, lng: p.lng }, map: map,
                    icon: {
                        path: google.maps.SymbolPath.CIRCLE,
                        scale: 7, fillColor: color, fillOpacity: 1,
                        strokeColor: '#fff', strokeWeight: 2
                    },
                    zIndex: 1000, clickable: true, draggable: true, cursor: 'grab'
                });
                marker._ptIndex = idx;
                marker._measId = m.id;
                marker.addListener('dragstart', function() {
                    showMagnifier(marker.getPosition());
                });
                marker.addListener('drag', function() {
                    m.points[idx] = { lat: marker.getPosition().lat(), lng: marker.getPosition().lng() };
                    overlays.shapes.forEach(function(s) { s.setMap(null); });
                    overlays.labels.forEach(function(l) { l.setMap(null); });
                    overlays.shapes = [];
                    overlays.labels = [];
                    rebuildSavedShapesAndLabels(m, overlays, color);
                    moveMagnifier(marker.getPosition());
                    if (activeVertexHandle && activeVertexHandle._marker === marker) activeVertexHandle.draw();
                });
                marker.addListener('dragend', function() {
                    hideMagnifier();
                    try {
                        localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
                    } catch (e) { /* ignore */ }
                });
                marker.addListener('click', function() {
                    showVertexHandle(marker, {
                        isSaved: true,
                        onMove: function(latLng) {
                            m.points[idx] = { lat: latLng.lat(), lng: latLng.lng() };
                            overlays.shapes.forEach(function(s) { s.setMap(null); });
                            overlays.labels.forEach(function(l) { l.setMap(null); });
                            overlays.shapes = [];
                            overlays.labels = [];
                            rebuildSavedShapesAndLabels(m, overlays, color);
                        },
                        onMoveEnd: function() {
                            try {
                                localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
                            } catch (e) { /* ignore */ }
                        },
                        onDelete: function() {
                            deleteSavedVertex(m.id, idx);
                        }
                    });
                });
                overlays.markers.push(marker);
            });

            savedMeasureOverlays.push(overlays);
        }

        function rebuildSavedShapesAndLabels(m, overlays, color) {
            const path = m.points.map(p => ({ lat: p.lat, lng: p.lng }));

            if (m.type === 'area' && m.points.length >= 3) {
                const polygon = new google.maps.Polygon({
                    paths: path, map: map,
                    strokeColor: color, strokeOpacity: 1, strokeWeight: 3,
                    fillColor: color, fillOpacity: 0.15, zIndex: 998, clickable: true
                });
                polygon.addListener('click', function(e) { selectMeasurement(m.id, e.latLng); });
                overlays.shapes.push(polygon);

                // Segment labels for all edges
                for (let i = 0; i < m.points.length; i++) {
                    const p1 = m.points[i];
                    const p2 = m.points[(i + 1) % m.points.length];
                    const dist = haversineDistance(p1, p2);
                    const mid = getMidpoint(p1, p2);
                    const lbl = new MeasureLabelOverlay(
                        new google.maps.LatLng(mid.lat, mid.lng),
                        formatDistance(dist, 'm'), map
                    );
                    overlays.labels.push(lbl);
                }

                // Area label at centroid
                const centroid = { lat: 0, lng: 0 };
                m.points.forEach(p => { centroid.lat += p.lat; centroid.lng += p.lng; });
                centroid.lat /= m.points.length;
                centroid.lng /= m.points.length;
                const areaLabel = new MeasureLabelOverlay(
                    new google.maps.LatLng(centroid.lat, centroid.lng),
                    formatArea(sphericalPolygonArea(m.points), m.unit), map
                );
                overlays.labels.push(areaLabel);
            } else if (m.type === 'length' && m.points.length >= 2) {
                const polyline = new google.maps.Polyline({
                    path: path, map: map,
                    strokeColor: color, strokeOpacity: 1, strokeWeight: 3,
                    zIndex: 998, clickable: true
                });
                polyline.addListener('click', function(e) { selectMeasurement(m.id, e.latLng); });
                overlays.shapes.push(polyline);

                // Segment labels
                for (let i = 0; i < m.points.length - 1; i++) {
                    const p1 = m.points[i];
                    const p2 = m.points[i + 1];
                    const dist = haversineDistance(p1, p2);
                    const mid = getMidpoint(p1, p2);
                    const lbl = new MeasureLabelOverlay(
                        new google.maps.LatLng(mid.lat, mid.lng),
                        formatDistance(dist, m.unit), map
                    );
                    overlays.labels.push(lbl);
                }

                // Total distance label at last point
                const totalDist = getTotalDistance(m.points);
                const lastPt = m.points[m.points.length - 1];
                const totalLabel = new MeasureLabelOverlay(
                    new google.maps.LatLng(lastPt.lat, lastPt.lng),
                    'Total: ' + formatDistance(totalDist, m.unit), map
                );
                overlays.labels.push(totalLabel);
            }
        }

        function selectMeasurement(id, latLng) {
            // If already selected, deselect
            if (selectedMeasureId === id) { deselectMeasurement(); return; }
            deselectMeasurement();
            selectedMeasureId = id;

            // Highlight the shape
            const ov = savedMeasureOverlays.find(o => o.id === id);
            if (ov) {
                ov.shapes.forEach(s => s.setOptions({ strokeWeight: 6 }));
            }

            // Show delete InfoWindow
            if (measureDeleteIW) measureDeleteIW.close();
            measureDeleteIW = new google.maps.InfoWindow({
                content: '<button id="meas-del-btn" style="background:#f44336;color:#fff;border:none;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:12px;font-weight:600;">Delete</button>',
                position: latLng, disableAutoPan: true
            });
            measureDeleteIW.open(map);
            google.maps.event.addListenerOnce(measureDeleteIW, 'domready', function() {
                document.getElementById('meas-del-btn').addEventListener('click', function() {
                    deleteMeasurement(id);
                });
            });
            google.maps.event.addListenerOnce(measureDeleteIW, 'closeclick', function() {
                deselectMeasurement();
            });
        }

        function deselectMeasurement() {
            if (selectedMeasureId !== null) {
                const ov = savedMeasureOverlays.find(o => o.id === selectedMeasureId);
                if (ov) ov.shapes.forEach(s => s.setOptions({ strokeWeight: 3 }));
            }
            selectedMeasureId = null;
            if (measureDeleteIW) { measureDeleteIW.close(); measureDeleteIW = null; }
        }

        function deleteMeasurement(id) {
            // Remove overlays from map
            const ov = savedMeasureOverlays.find(o => o.id === id);
            if (ov) {
                ov.shapes.forEach(s => s.setMap(null));
                ov.markers.forEach(m => m.setMap(null));
                ov.labels.forEach(l => l.setMap(null));
            }
            savedMeasureOverlays = savedMeasureOverlays.filter(o => o.id !== id);
            savedMeasurements = savedMeasurements.filter(m => m.id !== id);
            try {
                localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
            } catch (e) { /* ignore */ }
            deselectMeasurement();
            updateClearMeasurementsButton();
            updateStatus('Measurement deleted');
        }

        function clearMeasurementsByType(type) {
            deselectMeasurement();
            hideVertexHandle();
            var idsToRemove = new Set();
            savedMeasurements.forEach(function(m) { if (m.type === type) idsToRemove.add(m.id); });
            savedMeasureOverlays.forEach(function(ov) {
                if (!idsToRemove.has(ov.id)) return;
                ov.shapes.forEach(function(s) { s.setMap(null); });
                ov.markers.forEach(function(m) { m.setMap(null); });
                ov.labels.forEach(function(l) { l.setMap(null); });
            });
            savedMeasureOverlays = savedMeasureOverlays.filter(function(ov) { return !idsToRemove.has(ov.id); });
            savedMeasurements = savedMeasurements.filter(function(m) { return m.type !== type; });
            try {
                if (savedMeasurements.length > 0) {
                    localStorage.setItem('gis_measurements', JSON.stringify(savedMeasurements));
                } else {
                    localStorage.removeItem('gis_measurements');
                }
            } catch (e) {}
            updateClearMeasurementsButton();
        }

        function updateClearMeasurementsButton() {
            var hasArea = savedMeasurements.some(function(m) { return m.type === 'area'; });
            var hasLength = savedMeasurements.some(function(m) { return m.type === 'length'; });
            var ax = document.getElementById('clear-area-x');
            var lx = document.getElementById('clear-length-x');
            if (ax) ax.style.display = hasArea ? 'inline-block' : 'none';
            if (lx) lx.style.display = hasLength ? 'inline-block' : 'none';
        }

        // Point-in-polygon test (ray casting) — used on main thread for region detection
        function pointInPolygon(point, polygon) {
            let inside = false;
            for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                const xi = polygon[i].lng, yi = polygon[i].lat;
                const xj = polygon[j].lng, yj = polygon[j].lat;
                const intersect = ((yi > point.lat) !== (yj > point.lat)) &&
                    (point.lng < (xj - xi) * (point.lat - yi) / (yj - yi) + xi);
                if (intersect) inside = !inside;
            }
            return inside;
        }

        function findVillageAtCenter() {
            if (!map || !isVillageLayerVisible || villageLayerData.length === 0) return null;
            var c = map.getCenter();
            var center = { lat: c.lat(), lng: c.lng() };
            for (var i = 0; i < villageLayerData.length; i++) {
                var item = villageLayerData[i];
                if (!item.polygon) continue;
                // Bbox prefilter — cheap reject for the ~99% of villages the center
                // isn't inside. pointInPolygon over ~400 village rings was the
                // dominant main-thread cost during fast zoom/pan gestures.
                var b = item.bbox;
                if (b && (center.lat < b.minLat || center.lat > b.maxLat ||
                          center.lng < b.minLng || center.lng > b.maxLng)) continue;
                if (pointInPolygon(center, item.polygon)) return item;
            }
            return null;
        }

        // Gesture-level memoization — mirrors findDistrictAtCenterCached. Zoom
        // and pan listeners call findVillageAtCenter multiple times per tick;
        // cache by center+zoom rounded to ~10 m so real pans invalidate fast.
        let _villageCache = { key: null, value: null };
        function findVillageAtCenterCached() {
            if (!map) return null;
            const c = map.getCenter();
            const key = c.lat().toFixed(4) + ',' + c.lng().toFixed(4) + '@' + map.getZoom();
            if (_villageCache.key === key) return _villageCache.value;
            const v = findVillageAtCenter();
            _villageCache = { key: key, value: v };
            return v;
        }

        // PERF (maps10 fix #2): merged dpLayerData entries store a 4-corner
        // rectangle as their .polygon (covering the union bbox of all
        // sub-sheets), which is too permissive for the main-thread
        // "which region am I in?" check. This helper looks at the actual
        // sub-sheet polygons for merged entries and returns both the
        // inside-flag and the SMALLEST matching sub-sheet's bbox area for
        // tie-breaking. Un-merged entries are unchanged.
        function _checkLayerEntryAtPoint(entry, point) {
            if (!entry || !entry.polygon) return { inside: false, area: Infinity };
            if (!entry.isMerged) {
                if (!pointInPolygon(point, entry.polygon)) return { inside: false, area: Infinity };
                var bb = entry.bbox;
                var area = bb ? (bb.maxLat - bb.minLat) * (bb.maxLng - bb.minLng) : Infinity;
                return { inside: true, area: area,
                         maxZoom: (typeof entry.maxZoom === 'number') ? entry.maxZoom : null };
            }
            // Merged: walk sub-sheets, find the smallest one whose REAL
            // polygon contains the point. The merged rectangle is ignored.
            if (!entry.subSheets) return { inside: false, area: Infinity };
            var bestArea = Infinity;
            // maxZoom of the SMALLEST sub-sheet containing the point. A merged district
            // keeps the deepest sheet's maxZoom at the top level (districtsolapur = 20,
            // from MangalwedhaDraft2025), which is the whole district, not this spot.
            var bestMax = null;
            for (var i = 0; i < entry.subSheets.length; i++) {
                var sub = entry.subSheets[i];
                if (!sub.polygon) continue;
                var sb = sub.bbox;
                if (sb && (point.lat < sb.minLat || point.lat > sb.maxLat ||
                           point.lng < sb.minLng || point.lng > sb.maxLng)) continue;
                if (!pointInPolygon(point, sub.polygon)) continue;
                var sba = sb ? (sb.maxLat - sb.minLat) * (sb.maxLng - sb.minLng) : Infinity;
                if (sba < bestArea) {
                    bestArea = sba;
                    bestMax = (typeof sub.maxZoom === 'number') ? sub.maxZoom : null;
                }
            }
            return { inside: bestArea !== Infinity, area: bestArea, maxZoom: bestMax };
        }

        // Phase 1: returns an array of candidate indices into `layerArray`
        // for `point`. With a Flatbush index registered via _buildLayerIndex,
        // this returns only entries whose bbox contains the point — typically
        // <10 hits out of 100–500 entries. Without the index, returns the
        // full range so the caller's behavior is unchanged.
        function _candidateIndicesAtPoint(layerArray, point) {
            if (!layerArray || layerArray.length === 0) return [];
            var meta = _layerIndexMeta.get(layerArray);
            if (meta) {
                var hits = meta.index.search(point.lng, point.lat, point.lng, point.lat);
                var map = meta.idxMap;
                var out = new Array(hits.length);
                for (var j = 0; j < hits.length; j++) out[j] = map[hits[j]];
                return out;
            }
            var all = new Array(layerArray.length);
            for (var i = 0; i < layerArray.length; i++) all[i] = i;
            return all;
        }

        function findDistrictAtCenter() {
            if (!map) return null;
            const c = map.getCenter();
            const center = { lat: c.lat(), lng: c.lng() };

            // Use tile polygon boundaries from dpLayerData, then look up district name via menuGIS
            // When multiple tiles overlap at boundaries, prefer the smallest (most specific) tile
            if (dpLayerData.length > 0) {
                // Seed with sticky tile (if it still contains center) to prevent
                // false switches to LARGER polygons during zoom drift.
                // Smaller (more specific) polygons will still override below.
                let bestMatch = null;
                let bestArea = Infinity;
                let bestTile = null;
                if (stickyTile) {
                    var stickyCheck = _checkLayerEntryAtPoint(stickyTile, center);
                    if (stickyCheck.inside) {
                        bestMatch = stickyDistrict;
                        bestArea = stickyCheck.area;
                        bestTile = stickyTile;
                    }
                }
                // Phase 1: narrow to entries whose bbox covers center via the
                // Flatbush index. Falls back to a full scan when no index.
                var dpcCands = _candidateIndicesAtPoint(dpLayerData, center);
                for (var dpci = 0; dpci < dpcCands.length; dpci++) {
                    const tile = dpLayerData[dpcCands[dpci]];
                    if (tile === bestTile) continue; // skip sticky tile, already seeded
                    var check = _checkLayerEntryAtPoint(tile, center);
                    if (check.inside) {
                        const area = check.area;
                        if (area >= bestArea) continue;
                        // Try productPurchaseID first (from Firebase dpURLlink data)
                        let district = findDistrictByPurchaseId(tile.productPurchaseID);
                        // Fallback: try tile.id (Firebase key)
                        if (!district) district = findDistrictByPurchaseId(tile.id);
                        // Fallback: try link path parts (e.g. "/mumbai/dp" → try "mumbai", "dp")
                        if (!district && tile.link) {
                            const parts = tile.link.replace(/^\/|\/$/g, '').split('/');
                            for (const part of parts) {
                                district = findDistrictByPurchaseId(part);
                                if (district) break;
                            }
                        }
                        if (district) {
                            bestMatch = district;
                            bestArea = area;
                            bestTile = tile;
                        }
                    }
                }
                if (bestMatch) {
                    stickyTile = bestTile;
                    stickyDistrict = bestMatch;
                    return bestMatch;
                }
            }

            stickyTile = null;
            stickyDistrict = null;
            return null;
        }

        // Pure point -> DP region lookup for the hover region-name tooltip. Mirrors
        // the smallest-area selection of findDistrictAtCenter but deliberately does
        // NOT read or mutate stickyTile/stickyDistrict — that sticky state belongs
        // to the center-based zoom paywall and must stay isolated from hover.
        // Returns { entry, district } or null. References the live dpLayerData
        // binding each call so a mid-session layer refresh stays correct.
        function findDpEntryAtPoint(point) {
            if (!point || !dpLayerData || dpLayerData.length === 0) return null;
            let bestEntry = null, bestDistrict = null, bestArea = Infinity;
            const cands = _candidateIndicesAtPoint(dpLayerData, point);
            for (let i = 0; i < cands.length; i++) {
                const tile = dpLayerData[cands[i]];
                const check = _checkLayerEntryAtPoint(tile, point);
                if (!check.inside || check.area >= bestArea) continue;
                // Same district-resolution fallback chain as findDistrictAtCenter.
                let district = findDistrictByPurchaseId(tile.productPurchaseID);
                if (!district) district = findDistrictByPurchaseId(tile.id);
                if (!district && tile.link) {
                    const parts = tile.link.replace(/^\/|\/$/g, '').split('/');
                    for (const part of parts) { district = findDistrictByPurchaseId(part); if (district) break; }
                }
                if (!district) continue;
                bestEntry = tile; bestDistrict = district; bestArea = check.area;
            }
            return bestEntry ? { entry: bestEntry, district: bestDistrict } : null;
        }

        // Gesture-level memoization of findDistrictAtCenter. zoom_changed and
        // center_changed (via checkRegionOnMove) both call this, plus the idle
        // re-check at the end of a locked gesture — that's 3+ full polygon scans
        // per tick on the main thread. Cache is keyed on center+zoom rounded to
        // ~10 m so real pans invalidate it immediately.
        let _districtCache = { key: null, value: null };
        function findDistrictAtCenterCached() {
            if (!map) return null;
            const c = map.getCenter();
            const key = c.lat().toFixed(4) + ',' + c.lng().toFixed(4) + '@' + map.getZoom();
            if (_districtCache.key === key) return _districtCache.value;
            const v = findDistrictAtCenter();
            _districtCache = { key: key, value: v };
            return v;
        }

        // Look up a productPurchaseID in menuData to get district name and purchase info
        function findDistrictByPurchaseId(purchaseId) {
            if (!purchaseId) return null;
            const pid = purchaseId.toLowerCase().replace(/gst$/, '');
            const pidNoPrefix = pid.replace(/^district/, '');

            // Pass 1: Strict matching (exact or prefix-stripped equality)
            for (const item of menuData) {
                if (!item.productPurchaseID) continue;
                const itemPid = item.productPurchaseID.toLowerCase().replace(/gst$/, '');
                const itemPidNoPrefix = itemPid.replace(/^district/, '');
                if (itemPid === pid || itemPidNoPrefix === pidNoPrefix) {
                    return { productPurchaseID: item.productPurchaseID, districtName: item.district || item.state };
                }
            }

            return null;
        }

        // --- Legend (ported from the Android app's "Legends" bottom sheet) ---
        // Android bundles three static legend PNGs and chooses between them with a
        // 3-way `when` on the product id, defaulting to Maharashtra for everything
        // else (viewMapOnlyWithGPS.kt updateLegend). We key on the same two product
        // ids, but the catch-all falls back on the region's STATE instead of blindly
        // serving the Maharashtra sheet — captioning a Karnataka or Telangana plan
        // with Maharashtra's land-use colours would be actively misleading in a
        // planning tool. A region we have no legend for says so.
        //
        // Note the id is normalised with the same `gst$` strip used everywhere else:
        // Android's own updateLegend compares against the BARE ids while the value it
        // is handed has always been gst-suffixed, which is why its Hyderabad and
        // Bengaluru legends are effectively unreachable on device. Don't copy that.
        const LEGEND_ART = {
            maharashtra: { src: 'AssetsGIS/legends/legend-maharashtra.webp', tall: true,
                           alt: 'Maharashtra Development Plan legend' },
            hyderabad:   { src: 'AssetsGIS/legends/legend-hyderabad.webp',   tall: true,
                           alt: 'Hyderabad HMDA master plan legend' },
            bengaluru:   { src: 'AssetsGIS/legends/legend-bengaluru.webp',   tall: false,
                           alt: 'Bengaluru Revised Master Plan legend' }
        };
        // Exact product-id overrides — mirrors Android's Constants.kt.
        const LEGEND_BY_PID = { 'hyderabad_new': 'hyderabad', 'bengaluru': 'bengaluru' };
        // Fallback keyed on the region's state (prefix match, lower-cased). Karnataka
        // plans outside Bengaluru (e.g. Vijayapura) use the same statewide KTCP zoning
        // convention as the BDA sheet.
        const LEGEND_BY_STATE = { 'maharashtra': 'maharashtra', 'karnataka': 'bengaluru' };

        let _legendMountedKey;   // legend art currently in the DOM (undefined = nothing rendered yet)
        let _legendOpen = false;

        // Which legend applies to the region under the map centre, or null if none.
        // Centre-based, matching Android, where the sheet reflects whatever plan the
        // camera is sitting on rather than a user-picked layer.
        function resolveLegendKey(district) {
            if (!district) return null;
            const pid = String(district.productPurchaseID || '').toLowerCase().replace(/gst$/, '');
            if (LEGEND_BY_PID[pid]) return LEGEND_BY_PID[pid];
            let state = '';
            for (let i = 0; i < menuData.length; i++) {
                const mp = String(menuData[i].productPurchaseID || '').toLowerCase().replace(/gst$/, '');
                if (mp === pid) { state = String(menuData[i].state || '').toLowerCase(); break; }
            }
            for (const s in LEGEND_BY_STATE) {
                if (state.indexOf(s) === 0) return LEGEND_BY_STATE[s];
            }
            return null;
        }

        // Paints the panel for the current map centre. Cheap to call repeatedly — the
        // artwork is only re-mounted when the applicable legend actually changes, so
        // panning within one region doesn't restart the image decode or lose scroll.
        function renderLegend() {
            const body = document.getElementById('legend-body');
            const nameEl = document.getElementById('legend-region-name');
            if (!body) return;
            // Opened during a cold start, before the region catalog has landed. Say so
            // rather than claiming there's no plan here, and leave _legendMountedKey
            // unset so the next call — from fetchMenuLayerData or the next map idle —
            // repaints for real.
            if (!menuData || menuData.length === 0) {
                if (nameEl) nameEl.textContent = '';
                body.innerHTML = '<div class="legend-empty">Loading regions…</div>';
                _legendMountedKey = undefined;
                return;
            }
            const district = findDistrictAtCenterCached();
            const key = resolveLegendKey(district);
            if (nameEl) {
                nameEl.textContent = district ? (district.districtName || '') : 'No plan under map centre';
            }
            if (key === _legendMountedKey) return;
            _legendMountedKey = key;
            if (!key) {
                body.innerHTML = '<div class="legend-empty">' + (district
                    ? 'A legend for this region has not been published yet.'
                    : 'Move the map over a Development Plan region to see its legend.') + '</div>';
                return;
            }
            // src is assigned on first mount, so the artwork costs nothing to the
            // users who never open the panel.
            const art = LEGEND_ART[key];
            const img = document.createElement('img');
            img.src = art.src;
            img.alt = art.alt;
            img.decoding = 'async';
            if (art.tall) img.className = 'legend-tall';
            // These are dense reference charts squeezed into a 320px column; linking
            // the artwork to itself hands the reader the browser's own pinch-zoom
            // instead of us reimplementing one.
            const link = document.createElement('a');
            link.className = 'legend-art';
            link.href = art.src;
            link.target = '_blank';
            link.rel = 'noopener';
            link.title = 'Open full size';
            link.appendChild(img);
            const hint = document.createElement('div');
            hint.className = 'legend-fullsize-hint';
            hint.textContent = 'Tap the legend to open it full size';
            body.innerHTML = '';
            body.appendChild(link);
            body.appendChild(hint);
            body.scrollTop = 0;
        }

        // Called from the map idle handler so the open panel tracks the map as the
        // user pans — the drawer sits beside a still-usable map on desktop, unlike
        // the Android sheet which snapshots its legend at open time.
        function updateLegendPanel() {
            if (_legendOpen) renderLegend();
        }

        function disableMapInteraction() {
            mapInteractionDisabled = true;
            if (map) map.setOptions({ draggable: false, scrollwheel: false, disableDoubleClickZoom: true, zoomControl: false, gestureHandling: 'none' });
        }

        function enableMapInteraction() {
            mapInteractionDisabled = false;
            if (map) map.setOptions({ draggable: true, scrollwheel: true, disableDoubleClickZoom: false, zoomControl: true, gestureHandling: 'greedy' });
        }

        // Leaving the paywall steps the map back below the free ceiling — but only when
        // the paywall's zoom clamp put it there. Opened from the Regions list (209) the
        // map can sit at zoom 7, and "back to 13" would zoom INTO wherever it was.
        function paywallZoomBack(withBypass) {
            if (!map || map.getZoom() < MAX_FREE_ZOOM) return;
            // A lock label (maps-locks.js, 245) opens this dialog for ANY locked region in view, also
            // while the centre is on a region this visitor owns (or a free sheet) at zoom 15+: closing
            // it must not drop them out of their own plan. Only a locked centre steps back.
            var c = map.getCenter(), hit = c ? findDpEntryAtPoint({ lat: c.lat(), lng: c.lng() }) : null;
            if (hit && (!hit.entry.productPurchaseID || hasPurchase(hit.district.productPurchaseID))) return;
            if (withBypass) {
                zoomBypassActive = true;
                google.maps.event.addListenerOnce(map, 'idle', () => { zoomBypassActive = false; });
            }
            smoothZoomTo(MAX_FREE_ZOOM - 1);
        }

        // Run fn once the history traversal that a closing dialog / Regions browser
        // starts has LANDED (its popstate), so a dialog opened next pushes a clean
        // entry instead of racing it. Register BEFORE the close. Falls back after
        // 500 ms when nothing was history-tracked. Same handoff as the mismatch dialog.
        function afterHistorySettles(fn) {
            var done = false;
            function run() {
                if (done) return;
                done = true;
                window.removeEventListener('popstate', onPop);
                fn();
            }
            function onPop() { setTimeout(run, 0); }
            window.addEventListener('popstate', onPop);
            setTimeout(run, 500);
        }

        function showZoomRestrictionDialog(district) {
            loadRazorpay().catch(function() {});
            warmPaymentServers();
            const overlay = document.getElementById('zoom-restrict-overlay');
            const title = document.getElementById('zoom-restrict-title');
            const desc = document.getElementById('zoom-restrict-desc');
            const regionInfo = document.getElementById('zoom-restrict-region');
            const actionBtn = document.getElementById('zoom-restrict-action');
            const priceEl = document.getElementById('zoom-price-amount');

            lastRestrictedDistrict = district;
            // Every open starts on the plan cards, never on a review step left from before.
            hidePlanConfirm();

            // Restore cards + support (may have been changed by showNoDataDialog)
            document.getElementById('zoom-restrict-support').style.display = '';
            document.getElementById('pd-plan-tabs').style.display = '';
            // Restore the web-only notice + amber styling (showNoDataDialog strips them)
            document.getElementById('zoom-restrict-weblabel').style.display = 'block';
            var infoBox = document.getElementById('zoom-restrict-info');
            infoBox.style.background = '#fff8e1';
            infoBox.style.borderLeft = '3px solid #f9a825';
            infoBox.style.padding = '12px 14px';
            desc.style.color = '';
            // Drop the redundant "Access high-resolution…" line in the purchase dialog
            // (it duplicates the title). showNoDataDialog re-shows this shared span.
            desc.style.display = 'none';

            if (district) {
                // The name sits in its own span: the confirm step flies it from here into
                // its region card (flyRegionName).
                title.textContent = 'Web Unlock ';
                var titleRegion = document.createElement('span');
                titleRegion.id = 'zoom-restrict-title-region';
                titleRegion.textContent = plainRegionName(district.districtName);
                title.appendChild(titleRegion);
                // Names like "Osmanabad/Dharashiv Region" already end in the word.
                regionInfo.textContent = /\bregion$/i.test(district.districtName) ? district.districtName : district.districtName + ' Region';
                regionInfo.style.display = 'block';
            } else {
                title.textContent = 'Web Unlock Premium Maps';
                regionInfo.style.display = 'none';
            }
            // Signed out: the sign-in pill takes the region line's place (232).
            regionInfo.dataset.hasRegion = district ? '1' : '';
            _pdSigninWanted = true;
            updatePaywallSignin();

            // Display one-time price
            var pid = district ? district.productPurchaseID : 'default';
            var price = cachedPricing.get(pid) || cachedPricing.get('default') || null;
            if (price) {
                priceEl.textContent = '\u20B9' + price;
            } else {
                priceEl.textContent = '...';
                var priceCheck = setInterval(function() {
                    var p = cachedPricing.get(pid) || cachedPricing.get('default');
                    if (p) { priceEl.textContent = '\u20B9' + p; clearInterval(priceCheck); }
                }, 500);
                setTimeout(function() { clearInterval(priceCheck); }, 10000);
            }

            // Display subscription price
            var subPriceEl = document.getElementById('zoom-sub-price-amount');
            var subPricing = cachedSubPricing.get(pid) || cachedSubPricing.get('default') || null;
            var subPrice = subPricing ? (subPricing.weeklyPrice || subPricing) : null;
            if (subPrice) {
                subPriceEl.textContent = '\u20B9' + subPrice;
            } else {
                subPriceEl.textContent = '...';
                var subCheck = setInterval(function() {
                    var sp = cachedSubPricing.get(pid) || cachedSubPricing.get('default');
                    var spv = sp ? (sp.weeklyPrice || sp) : null;
                    if (spv) { subPriceEl.textContent = '\u20B9' + spv; clearInterval(subCheck); }
                }, 500);
                setTimeout(function() { clearInterval(subCheck); }, 10000);
            }

            disableMapInteraction();

            // Replace one-time button to remove old listeners
            const newBtn = actionBtn.cloneNode(true);
            newBtn.id = 'zoom-restrict-action';
            newBtn.style.background = '#2196F3';
            actionBtn.parentNode.replaceChild(newBtn, actionBtn);

            // The plan buttons only open the review step (209); its main button runs the
            // purchase below. With no region there is nothing to confirm.
            const buyNow = () => {
                overlay.classList.remove('open');
                enableMapInteraction();
                paywallZoomBack(false);
                setTimeout(() => {
                    if (district) buyRegion(district.productPurchaseID, district.districtName);
                    else openRegionsBrowser();
                }, 300);
            };
            newBtn.addEventListener('click', () => {
                if (!district) { buyNow(); return; }
                showPlanConfirm({ kind: 'onetime', regionName: district.districtName, onConfirm: buyNow });
            });

            // Replace subscribe button to remove old listeners
            var subActionBtn = document.getElementById('zoom-restrict-sub-action');
            var newSubBtn = subActionBtn.cloneNode(true);
            newSubBtn.id = 'zoom-restrict-sub-action';
            newSubBtn.style.background = '#4CAF50';
            subActionBtn.parentNode.replaceChild(newSubBtn, subActionBtn);

            // If the user already has a halted/pending/grace subscription for
            // this region, tapping subscribe RECOVERS (renews) the SAME
            // subscription rather than creating a new one (createSubscription
            // returns action:"recover"). Label the button to match the Renew
            // banner / My Purchases wording so the user knows it's a renewal.
            var existingSub = activeSubscriptions.get(pid);
            var subRecoverable = !!(existingSub && (
                existingSub.status === 'halted'
                || existingSub.status === 'pending'
                || (existingSub.graceAppliedThisCycle && Number(existingSub.graceExpiry || 0) > Date.now())));
            // The clone carries the previous open's label, so reset it both ways — a
            // Renew label must not stick to the next, non-recoverable region.
            newSubBtn.textContent = subRecoverable ? 'Renew Subscription' : 'Subscribe Now';

            const subscribeNow = () => {
                overlay.classList.remove('open');
                enableMapInteraction();
                paywallZoomBack(false);
                setTimeout(() => {
                    if (district) subscribeRegion(district.productPurchaseID, district.districtName);
                    else openRegionsBrowser();
                }, 300);
            };
            newSubBtn.addEventListener('click', () => {
                if (!district) { subscribeNow(); return; }
                showPlanConfirm({ kind: subRecoverable ? 'renew' : 'sub', regionName: district.districtName, onConfirm: subscribeNow });
            });

            // A clean Cancel first: showNoDataDialog ADDS a click listener to this button (zoom back to
            // 13) that nothing removed, so once that dialog had been seen every later paywall Cancel also
            // zoomed out, even over a region the visitor owns (found with the lock signs, 245, which open
            // this dialog at any zoom). Its Browse button goes too.
            var staleCancel = document.getElementById('zoom-restrict-cancel');
            staleCancel.parentNode.replaceChild(staleCancel.cloneNode(true), staleCancel);
            var staleBrowse = document.getElementById('nodata-browse-btn');
            if (staleBrowse) staleBrowse.remove();
            document.getElementById('zoom-restrict-cancel').onclick = () => {
                overlay.classList.remove('open');
                enableMapInteraction();
                paywallZoomBack(true);
            };

            // "Change" next to the region on the review step: leave like Not now, then
            // open the Regions browser once the paywall's history entry has been popped,
            // so the browser's own pushState can't race it (see showRegionMismatchDialog).
            document.getElementById('pd-review-change').onclick = () => {
                try { mmAnalytics.event('paywall_change_region', { item_id: district ? district.productPurchaseID : '' }); } catch (e) {}
                afterHistorySettles(() => openRegionsBrowser());
                overlay.classList.remove('open');
                enableMapInteraction();
                paywallZoomBack(true);
            };

            wireZoomRestrictShared();

            document.getElementById('zoom-restrict-support').onclick = () => {
                overlay.classList.remove('open');
                // A Buy tap left over from an unfinished sign-in must not start a payment after this one.
                pendingPurchase = null;
                openSupportForm(district, true); // asks a signed-out visitor to sign in first
            };

            overlay.classList.add('open');
            fitHeaderTitle();

            // Peek animation: briefly show second card on small screens
            var pdScroll = document.getElementById('pd-cards-scroll');
            if (pdScroll && window.innerWidth <= 520) {
                pdScroll.scrollLeft = 0;
                var peekCancelled = false;
                var cancelPeek = function() { peekCancelled = true; pdScroll.removeEventListener('touchstart', cancelPeek); };
                pdScroll.addEventListener('touchstart', cancelPeek, { once: true });
                setTimeout(function() {
                    if (peekCancelled) return;
                    pdScroll.scrollTo({ left: pdScroll.scrollWidth - pdScroll.clientWidth, behavior: 'smooth' });
                    setTimeout(function() {
                        if (peekCancelled) return;
                        pdScroll.scrollTo({ left: 0, behavior: 'smooth' });
                        pdScroll.removeEventListener('touchstart', cancelPeek);
                    }, 800);
                }, 500);
            }

            // App hints (Phone or iPhone? / Android app / Windows app): see initAppHintCarousel.
            initAppHintCarousel(document.getElementById('pd-app-hints-scroll'),
                document.getElementById('pd-app-hint-dots'), overlay, 'pd-app-hint-i');
        }

        // App-store hint strip under the price dialogs (paywall + village). One card at a time
        // on a phone (auto-advances every 3 s, dots), side by side where they fit. 229: three
        // cards now and a touch phone hides the Windows one, so the scroll stops and the dots
        // are built from the cards actually shown instead of the old hard-wired pair. Each open
        // starts one card further on (sessionStorage), as the old Android/Windows swap did.
        function initAppHintCarousel(scrollEl, dotsEl, overlay, storeKey) {
            if (!scrollEl) return;
            if (scrollEl._mmHintStop) scrollEl._mmHintStop();   // reopened: drop the old timer
            if (dotsEl) dotsEl.textContent = '';
            var cards = Array.prototype.filter.call(scrollEl.children, function (c) { return c.offsetParent !== null; });
            if (!cards.length) return;
            var maxX = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
            var stops = [];
            cards.forEach(function (c) {
                var x = Math.min(c.offsetLeft - cards[0].offsetLeft, maxX);
                if (!stops.length || x - stops[stops.length - 1] > 4) stops.push(x);
            });
            if (stops.length < 2) return;                          // everything fits: no cycling
            var timer = null;
            function nearest() {
                var x = scrollEl.scrollLeft, best = 0;
                for (var i = 1; i < stops.length; i++) {
                    if (Math.abs(stops[i] - x) < Math.abs(stops[best] - x)) best = i;
                }
                return best;
            }
            function paint() {
                if (!dotsEl) return;
                var on = nearest();
                Array.prototype.forEach.call(dotsEl.children, function (d, i) {
                    d.classList.toggle('pd-app-hint-dot-active', i === on);
                });
            }
            function go(i, instant) { scrollEl.scrollTo({ left: stops[i], behavior: instant ? 'auto' : 'smooth' }); }
            function stop() { if (timer) { clearInterval(timer); timer = null; } }
            if (dotsEl) stops.forEach(function (_, i) {
                var d = document.createElement('span');
                d.className = 'pd-app-hint-dot';
                d.addEventListener('click', function () { stop(); go(i); });
                dotsEl.appendChild(d);
            });
            var start = 0;
            try {
                start = (parseInt(sessionStorage.getItem(storeKey), 10) + 1) % stops.length || 0;
                sessionStorage.setItem(storeKey, String(start));
            } catch (e) {}
            go(start, true);
            paint();
            timer = setInterval(function () {
                if (!overlay.classList.contains('open')) { stop(); return; }
                go((nearest() + 1) % stops.length);
            }, 3000);
            scrollEl.addEventListener('scroll', paint, { passive: true });
            scrollEl.addEventListener('touchstart', stop, { passive: true });
            scrollEl._mmHintStop = function () {
                stop();
                scrollEl.removeEventListener('scroll', paint);
                scrollEl.removeEventListener('touchstart', stop);
            };
        }

        // "Works on your phone" sheet (229-230) - the why is on #mweb-overlay in maps1.html.
        // Every Google Play link carries data-android-app: a plain click on one opens the sheet
        // instead of the store, EVERY time (229 let later clicks skip it for the session, which
        // read as "it only worked once"). "I still want the Android app" opens the Play Store
        // APP on Android through intent:// in the same tab - 229's play.google.com new-tab link
        // stacked up browser tabs and Chrome does not reliably hand a second new tab to the
        // store app. Elsewhere it stays a normal web link. A ctrl/middle click on a Play link
        // (new tab) always goes straight through.
        // 230: "Install it as a web app" on Android phones: the browser's own install prompt when
        // it has offered one (deferredInstallPrompt, captured in maps1.html), else the menu
        // steps. Not offered on iPhone: a home-screen app there has its own storage (signed
        // out) and the Google sign-in popup is untested in it. iPhone also gets no Android-app
        // card or link (html.mm-ios).
        // GA4: mweb_open / mweb_use_website / mweb_still_android / mweb_install {result}.
        (function () {
            var ua = navigator.userAgent || '';
            var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            var isAndroid = /Android/i.test(ua);
            if (isIOS) document.documentElement.classList.add('mm-ios');
            var ov = document.getElementById('mweb-overlay');
            if (!ov) return;
            var PLAY_INTENT = 'intent://details?id=com.himanshu.gis#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=' +
                encodeURIComponent('https://play.google.com/store/apps/details?id=com.himanshu.gis&hl=en_IN') + ';end';
            function onPhone() {
                return /Android|iPhone|iPad|iPod/i.test(ua) ||
                    !!(window.matchMedia && matchMedia('(pointer: coarse) and (max-width: 900px)').matches);
            }
            function installedApp() {
                try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; }
            }
            function track(name, params) { try { mmAnalytics.event(name, params || {}); } catch (e) {} }
            var inst = document.getElementById('mweb-install');
            var instSub = document.getElementById('mweb-install-sub');
            var instBtn = document.getElementById('mweb-install-btn');
            var INSTALL_SUB = instSub ? instSub.innerHTML : '';
            function resetInstall() {
                if (!inst) return;
                inst.hidden = isIOS || !onPhone() || installedApp();
                inst.classList.remove('mweb-install-done');
                instSub.innerHTML = INSTALL_SUB;
                instBtn.hidden = false;
            }
            // 261: platform = 'ios' (an App Store link), 'android' (a Play link) or '' (data-mweb-open):
            // the sheet's warning and its "I still want the ... app" link name that app.
            function openSheet(fromPlay, where, platform) {
                resetInstall();
                ov.classList.toggle('mweb-for-ios', platform === 'ios');
                ov.classList.toggle('mweb-for-android', platform === 'android');
                Array.prototype.forEach.call(ov.querySelectorAll('img[data-src]'), function (im) {
                    im.src = im.getAttribute('data-src');
                    im.removeAttribute('data-src');
                });
                ov.classList.toggle('mweb-on-phone', onPhone());
                ov.classList.toggle('mweb-from-play', fromPlay);
                // Restart the phone's 10 s story from its first frame on every open.
                var ph = ov.querySelector('.mweb-phone');
                if (ph) { ph.classList.remove('mweb-run'); void ph.offsetWidth; ph.classList.add('mweb-run'); }
                ov.classList.add('open');
                track('mweb_open', { source: platform === 'ios' ? 'appstore_link' : (fromPlay ? 'play_link' : 'hint_card'), where: where });
            }
            function closeSheet() { ov.classList.remove('open'); }
            document.addEventListener('click', function (e) {
                var t = e.target && e.target.closest ? e.target.closest('[data-mweb-open], a[data-android-app], a[data-ios-app]') : null;
                if (!t) return;
                var host = t.closest('.zoom-dialog-overlay, .auth-dialog-overlay');
                var where = host ? host.id : 'settings';
                if (t.hasAttribute('data-mweb-open')) { e.preventDefault(); openSheet(false, where, ''); return; }
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openSheet(true, where, t.hasAttribute('data-ios-app') ? 'ios' : 'android');
            });
            document.getElementById('mweb-close').addEventListener('click', closeSheet);
            document.getElementById('mweb-continue').addEventListener('click', function () {
                track('mweb_use_website', {});
                closeSheet();
            });
            document.getElementById('mweb-play').addEventListener('click', function (e) {
                track('mweb_still_android', {});
                if (isAndroid) {
                    // Same tab, so no pile of play.google.com tabs. The sheet closes a moment
                    // later: closing pops a history entry, which must not cancel the hand-off.
                    e.preventDefault();
                    window.location.href = PLAY_INTENT;
                    setTimeout(closeSheet, 1200);
                } else {
                    setTimeout(closeSheet, 0);
                }
            });
            var appStoreLink = document.getElementById('mweb-appstore');
            if (appStoreLink) appStoreLink.addEventListener('click', function () {
                track('mweb_still_iphone', {});
                setTimeout(closeSheet, 0);
            });
            if (instBtn) instBtn.addEventListener('click', async function () {
                var p = (typeof deferredInstallPrompt !== 'undefined') ? deferredInstallPrompt : null;
                if (p) {
                    deferredInstallPrompt = null;              // a prompt can be shown only once
                    try {
                        p.prompt();
                        var choice = await p.userChoice;
                        var outcome = choice && choice.outcome;
                        track('mweb_install', { result: outcome || 'unknown' });
                        if (outcome === 'accepted') {
                            inst.classList.add('mweb-install-done');
                            instSub.textContent = 'Installed \u2014 open MapMagician from your home screen.';
                            instBtn.hidden = true;
                        }
                        return;
                    } catch (err) {}
                }
                // No prompt from the browser (already offered and dismissed, not eligible yet, or
                // a browser without one): the menu route always works.
                track('mweb_install', { result: 'manual' });
                instSub.innerHTML = 'Open the browser menu <b>&#8942;</b> and tap <b>Install app</b> or <b>Add to Home screen</b>.';
                instBtn.hidden = true;
            });
            ov.addEventListener('click', function (e) { if (e.target === ov) closeSheet(); });
        })();

        // Friendly "you own a different region of this pair" clearance dialog.
        // Shown before the paywall when the user owns a confused-partner region
        // (e.g. owns Pune, zooming into PMRDA). Primary CTA hands off to the
        // normal purchase paywall for the accessed region.
        function showRegionMismatchDialog(district, owned) {
            const overlay = document.getElementById('region-mismatch-overlay');
            const titleEl = document.getElementById('region-mismatch-title');
            const ownedEl = document.getElementById('region-mismatch-owned');
            const unlockBtn = document.getElementById('region-mismatch-unlock');

            const accessedName = (district && district.districtName) ? district.districtName : 'this region';
            titleEl.textContent = accessedName + ' is a separate region';
            ownedEl.textContent = owned.ownedName;
            // Fill every accessed-region placeholder (green transition note + amber row).
            overlay.querySelectorAll('.region-mismatch-accessed').forEach(function (el) {
                el.textContent = accessedName;
            });
            unlockBtn.textContent = 'Unlock ' + accessedName;

            disableMapInteraction();

            // Replace the unlock button to drop any stale listeners from a prior open.
            const newUnlock = unlockBtn.cloneNode(true);
            unlockBtn.parentNode.replaceChild(newUnlock, unlockBtn);
            newUnlock.addEventListener('click', () => {
                // Hand off to the paywall WITHOUT corrupting the back-button history
                // stack. The dismiss observer (maps.html) pushes one history entry per
                // open dialog and calls history.back() when a dialog closes. If we close
                // THIS dialog and open the paywall in the same tick, the close's async
                // history.back() races the open's synchronous pushState, so the paywall
                // is left without a clean live history entry. Its buttons — Not now AND
                // 7-day / Subscribe (which also hand off to Razorpay's own history push)
                // — then run history.back() against a stale stack and the tab navigates
                // away / closes. It's intermittent because it depends on popstate timing,
                // so a fixed setTimeout only narrows the race instead of closing it.
                //
                // Deterministic fix: close THIS dialog, wait for its history.back() to
                // actually LAND (the popstate it fires), and only THEN open the paywall
                // so it pushes its own clean entry from maps.html.
                var handedOff = false;
                function openPaywall() {
                    if (handedOff) return;
                    handedOff = true;
                    window.removeEventListener('popstate', onPop);
                    showZoomRestrictionDialog(district);
                }
                function onPop() { setTimeout(openPaywall, 0); }
                window.addEventListener('popstate', onPop);
                overlay.classList.remove('open');   // observer fires history.back() → popstate
                // Fallback: if no popstate arrives (e.g. dialog wasn't history-tracked), still open.
                setTimeout(openPaywall, 500);
            });

            document.getElementById('region-mismatch-cancel').onclick = () => {
                overlay.classList.remove('open');
                enableMapInteraction();
                zoomBypassActive = true;
                smoothZoomTo(MAX_FREE_ZOOM - 1);
                google.maps.event.addListenerOnce(map, 'idle', () => { zoomBypassActive = false; });
            };

            overlay.classList.add('open');
        }

        // Wired by BOTH variants of the zoom-restrict overlay: the purchase dialog
        // (showZoomRestrictionDialog) and "No Map Data Available" (showNoDataDialog).
        // Until 174 this lived inside showZoomRestrictionDialog only, so a session whose
        // FIRST dialog was the no-data one had a dead Try Demo and a dead X — neither
        // button had ever been given a handler, and "Not now" was the only way out.
        // Idempotent: plain onclick assignment, safe to call on every show.
        function wireZoomRestrictShared() {
            // Red Mac-style close (X) in the header — same dismiss as "Not now". Looked
            // up by id at click time on purpose: showNoDataDialog swaps the cancel
            // button for a clone that keeps the id.
            var _zrClose = document.getElementById('zoom-restrict-close');
            if (_zrClose) _zrClose.onclick = () => document.getElementById('zoom-restrict-cancel').click();

            // "Try Demo" pill (Claude Design 1b) -> this page in demo mode, new tab.
            // Self-referential on purpose: from maps1.html this opens maps1.html?demo=1
            // and from maps.html it opens maps.html?demo=1, so staging can never
            // hand a tester the live build (or the reverse) through this button.
            var _zrDemo = document.getElementById('zoom-restrict-demo');
            if (_zrDemo) _zrDemo.onclick = () => window.open(location.pathname + '?demo=1', '_blank', 'noopener');

            // "Watch tutorial" pill -> the video plays in place of the plan cards; the
            // same pill ("View plans" while the video shows) brings the cards back.
            var _zrVideo = document.getElementById('zoom-restrict-video');
            if (_zrVideo) _zrVideo.onclick = function () {
                var wrap = document.getElementById('pd-video-wrap');
                if (wrap && !wrap.hidden) hidePlanVideo(); else showPlanVideo();
            };
        }

        // --- Tutorial video (staging 195) ---
        // The iframe is CREATED on click and DESTROYED on close, never preloaded: opening
        // the unlock dialog or Settings costs zero YouTube bytes, and closing by any
        // route (X, Not now, Back, a purchase, Android back) cannot leave audio playing
        // behind the map. youtube-nocookie keeps YouTube cookies off until playback.
        // Two cuts of the same tutorial (205): a portrait screen — a phone held upright —
        // gets the 9:16 cut, everything else the 16:9 one. Decided when the player opens.
        var TUTORIAL_VIDEO_WIDE = 'UO_Rqp_J1nw';
        var TUTORIAL_VIDEO_TALL = 'qbSxuKb0UfE';
        function tutorialIsTall() {
            return window.innerHeight > window.innerWidth;
        }
        function tutorialHeading() {
            return /dpplans/i.test(location.hostname) ? 'How to use dpplans.com' : 'How to use MapMagician';
        }
        function tutorialEmbed(startSec, tall) {
            var f = document.createElement('iframe');
            f.src = 'https://www.youtube-nocookie.com/embed/' + (tall ? TUTORIAL_VIDEO_TALL : TUTORIAL_VIDEO_WIDE) +
                '?autoplay=1&rel=0&playsinline=1' + (startSec ? '&start=' + startSec : '');
            f.title = tutorialHeading();
            f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
            f.allowFullscreen = true;
            return f;
        }

        // In the unlock dialog the player takes the plan cards' place. The cards'
        // previous inline display is remembered rather than assumed, because the
        // no-data variant of this dialog hides them itself.
        var _pdVideoPrevDisplay = null;
        function showPlanVideo() {
            var wrap = document.getElementById('pd-video-wrap');
            var frame = document.getElementById('pd-video-frame');
            var tabs = document.getElementById('pd-plan-tabs');
            if (!wrap || !frame) return;
            if (!frame.firstChild) {
                var tall = tutorialIsTall();
                frame.classList.toggle('tv-tall', tall);
                frame.appendChild(tutorialEmbed(0, tall));
            }
            hidePlanConfirm();
            if (tabs && _pdVideoPrevDisplay === null) {
                _pdVideoPrevDisplay = tabs.style.display;
                tabs.style.display = 'none';
            }
            wrap.hidden = false;
            var btn = document.getElementById('zoom-restrict-video');
            if (btn) { btn.classList.add('pd-showing-video'); btn.title = 'Back to the plans'; }
            var ov = document.getElementById('zoom-restrict-overlay');
            if (ov) ov.classList.add('pd-video-mode');
            try { wrap.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        }
        function hidePlanVideo() {
            var wrap = document.getElementById('pd-video-wrap');
            var frame = document.getElementById('pd-video-frame');
            var tabs = document.getElementById('pd-plan-tabs');
            var btn = document.getElementById('zoom-restrict-video');
            if (btn) { btn.classList.remove('pd-showing-video'); btn.title = 'Watch a 4-minute video tutorial'; }
            var ov = document.getElementById('zoom-restrict-overlay');
            // Guarded like hidePlanConfirm: the overlay's class observer calls this, and an
            // unconditional remove re-fires it forever, freezing the page on every close.
            if (ov && ov.classList.contains('pd-video-mode')) ov.classList.remove('pd-video-mode');
            if (frame) frame.innerHTML = '';
            if (wrap) wrap.hidden = true;
            if (tabs && _pdVideoPrevDisplay !== null) tabs.style.display = _pdVideoPrevDisplay;
            _pdVideoPrevDisplay = null;
        }
        // --- Confirm step (staging 209) ---
        // A plan button no longer starts payment. It opens this step in the plan cards' place
        // (.pd-reviewing on the overlay), naming the REGION in a large hero, and only its
        // "Confirm & pay" launches checkout. Region names come from RTDB, so every text goes
        // in through textContent.
        var _pdConfirmAction = null;
        var REVIEW_PERIODS = {
            day:   { plan: 'Daily Web Pass',   every: 'every day' },
            week:  { plan: 'Weekly Web Pass',  every: 'every 7 days' },
            month: { plan: 'Monthly Web Pass', every: 'every month' }
        };
        // "Aurangabad/Chatrapati Sambhaji Nagar (updated)" -> main "Aurangabad",
        // alt "Chatrapati Sambhaji Nagar", qual "Updated". Only a slash BETWEEN WORDS splits,
        // never the one in a date like "Pune (Updated 16/10/2025)".
        function splitRegionName(name) {
            var s = String(name || '').trim(), qual = '', alt = '';
            var q = s.match(/^(.*\S)\s*\(([^()]+)\)$/);
            if (q) { s = q[1]; qual = q[2].trim(); qual = qual.charAt(0).toUpperCase() + qual.slice(1); }
            var a = s.match(/^(.*?[^\d\s])\s*\/\s*([^\d\s].*)$/);
            if (a) { s = a[1]; alt = a[2]; }
            return { main: s, alt: alt, qual: qual };
        }
        // "Pune (Updated 05/11/2026)" -> "Pune": for the paywall title, where the date took a second line
        // on a phone, and for sentences (maps-support.js). The confirm step still shows the date.
        function plainRegionName(name) {
            return String(name || '').replace(/\s*\(updated[^)]*\)\s*$/i, '');
        }
        // Start large and step down until the name sits on two lines, so even the 46-character
        // names ("Kharghar / Panvel Municipal Corporation Raigad") fit a phone. Needs the
        // element visible to measure.
        function fitRegionName() {
            var el = document.getElementById('pd-review-region');
            if (!el || !el.offsetParent) return;
            var phone = window.matchMedia && window.matchMedia('(max-width: 600px)').matches;
            var size = phone ? 32 : 40, min = phone ? 22 : 26;
            el.style.fontSize = size + 'px';
            while (size > min && el.offsetHeight > size * 1.1 * 2 + 4) {
                size -= 2;
                el.style.fontSize = size + 'px';
            }
        }
        // Play the opening beat: start as large as the card allows (widest line vs the
        // card's width, capped at 1.4x) and settle to the fitted size. A long name that
        // already fills the card barely grows, so it is never clipped.
        function popRegionName() {
            var el = document.getElementById('pd-review-region');
            if (!el || !el.offsetParent) return;
            var r = document.createRange();
            r.selectNodeContents(el);
            var widest = r.getBoundingClientRect().width;
            var s = widest > 0 ? Math.min(1.4, Math.max(1.06, (el.clientWidth - 8) / widest)) : 1.25;
            el.style.setProperty('--pdr-pop', s.toFixed(3));
            el.classList.remove('pdr-pop');
            void el.offsetWidth; // restart the animation on every open
            el.classList.add('pdr-pop');
        }
        // The plan dialog's own title ("Web Unlock <region>") gets the same treatment: long
        // names step down from 20px until the title sits on two lines (floor 15px).
        function fitHeaderTitle() {
            var el = document.getElementById('zoom-restrict-title');
            if (!el || !el.offsetParent) return;
            var size = 20;
            el.style.fontSize = size + 'px';
            while (size > 15 && el.offsetHeight > size * 1.3 * 2 + 4) {
                size -= 1;
                el.style.fontSize = size + 'px';
            }
        }
        // Shared-element move (Material style): the region name leaves the step-1 title and
        // lands in the confirm card, overshooting to the card's pop size before settling. A
        // fixed-position copy does the flying so the card's rounded clip can't cut it; the
        // real name stays hidden until it lands. No source (or reduced motion) -> the pop.
        var _pdFlight = null;
        function endRegionFlight() {
            if (!_pdFlight) return;
            var f = _pdFlight;
            _pdFlight = null;
            try { f.anim.cancel(); } catch (e) {}
            if (f.clone.parentNode) f.clone.parentNode.removeChild(f.clone);
            f.el.style.visibility = '';
        }
        function flyRegionName(srcRect) {
            var el = document.getElementById('pd-review-region');
            endRegionFlight();
            var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (!el || !el.offsetParent || !srcRect || !srcRect.width || !el.animate || reduce) { popRegionName(); return; }
            el.classList.remove('pdr-pop');
            var dst = el.getBoundingClientRect();
            var r = document.createRange();
            r.selectNodeContents(el);
            var text = r.getBoundingClientRect();
            if (!text.width) { popRegionName(); return; }
            // Overshoot: as large as the card's width allows, and less for a tall (multi-line)
            // name so its peak doesn't touch the Change pill below.
            var pop = Math.min(1.25, 1 + 14 / text.height, Math.max(1, (el.clientWidth - 8) / text.width));
            var s = Math.min(srcRect.width / text.width, srcRect.height / text.height);
            var dx = (srcRect.left + srcRect.width / 2) - (dst.left + dst.width / 2);
            var dy = (srcRect.top + srcRect.height / 2) - (dst.top + dst.height / 2);
            var clone = el.cloneNode(true);
            clone.removeAttribute('id');
            clone.className = 'pdr-fly';
            clone.setAttribute('aria-hidden', 'true');
            clone.style.cssText = 'left:' + dst.left + 'px;top:' + dst.top + 'px;width:' + dst.width + 'px;font-size:' + el.style.fontSize + ';';
            document.body.appendChild(clone);
            el.style.visibility = 'hidden';
            var anim = clone.animate([
                { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + s + ')', easing: 'cubic-bezier(0.3, 0, 0, 1)' },
                { transform: 'scale(' + pop + ')', offset: 0.6, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
                { transform: 'none' }
            ], { duration: 950, fill: 'both' });
            _pdFlight = { anim: anim, clone: clone, el: el };
            anim.onfinish = endRegionFlight;
        }
        window.addEventListener('resize', function () {
            var box = document.getElementById('pd-review');
            if (box && !box.hidden) { endRegionFlight(); fitRegionName(); }
            var ov = document.getElementById('zoom-restrict-overlay');
            if (ov && ov.classList.contains('open')) fitHeaderTitle();
        });
        function showPlanConfirm(opts) {
            var ov = document.getElementById('zoom-restrict-overlay');
            var box = document.getElementById('pd-review');
            if (!ov || !box) { opts.onConfirm(); return; }
            hidePlanVideo();
            var set = function (id, text) { document.getElementById(id).textContent = text; };
            var oneTime = opts.kind === 'onetime';

            var parts = splitRegionName(opts.regionName);
            var nameEl = document.getElementById('pd-review-region');
            nameEl.textContent = parts.main;
            if (parts.alt) {
                var alt = document.createElement('span');
                alt.className = 'pdr-alt';
                alt.textContent = ' / ' + parts.alt;
                nameEl.appendChild(alt);
            }
            var qualEl = document.getElementById('pd-review-region-qual');
            qualEl.textContent = parts.qual;
            qualEl.hidden = !parts.qual;
            set('pd-review-region-2', String(opts.regionName).replace(/([^\d\s])\s*\/\s*(?=[^\d\s])/g, '$1 / '));

            // The price is read off the card the user just tapped, so this step can never
            // disagree with it ("..." while pricing is still loading is shown as-is).
            var shown = document.getElementById(oneTime ? 'zoom-price-amount' : 'zoom-sub-price-amount').textContent.trim();
            var n = Number(shown.replace(/[^\d.]/g, ''));
            var price = n > 0 ? '₹' + n.toLocaleString('en-IN') : shown;
            var unit = document.createElement('small');
            if (oneTime) {
                set('pd-review-plan', '7-Day Web Pass');
                unit.textContent = 'one-time';
                set('pd-review-terms', 'One-time payment · No auto-renewal');
                set('pd-review-go-label', 'Confirm & pay ' + price);
            } else {
                // Same period source as subscribeRegion's checkout description; appConfig
                // stores it capitalised ("Week"), so normalise before the lookup.
                var u = String((cachedSubPricing.get('default') || {}).periodUnit || 'week').toLowerCase();
                var p = REVIEW_PERIODS[u] || { plan: 'Web Pass', every: 'every ' + u };
                set('pd-review-plan', p.plan);
                unit.textContent = '/ ' + u;
                set('pd-review-terms', 'Auto-renews ' + p.every + ' · Cancel anytime');
                set('pd-review-go-label', (opts.kind === 'renew' ? 'Confirm & renew ' : 'Confirm & pay ') + price);
            }
            var priceEl = document.getElementById('pd-review-price');
            priceEl.textContent = price;
            priceEl.appendChild(unit);
            updateReviewAccount();

            _pdConfirmAction = opts.onConfirm;
            // Where the name sits in the step-1 title, measured BEFORE the header swaps.
            var srcEl = document.getElementById('zoom-restrict-title-region');
            var srcRect = srcEl && srcEl.offsetParent ? srcEl.getBoundingClientRect() : null;
            ov.classList.add('pd-reviewing');
            box.hidden = false;
            fitRegionName();
            // On a short phone the step is taller than the dialog's scroll area: show its top
            // (the region) rather than whichever edge is nearest.
            var scroller = box.closest('.pd-body');
            // 229: on a phone the whole dialog scrolls and the body no longer clips.
            if (scroller && getComputedStyle(scroller).overflowY === 'visible') scroller = box.closest('.zoom-dialog');
            var fits = !scroller || box.offsetHeight <= scroller.clientHeight;
            try { box.scrollIntoView({ block: fits ? 'nearest' : 'start' }); } catch (e) {}
            try { document.getElementById('pd-review-go').focus({ preventScroll: true }); } catch (e) {}
            flyRegionName(srcRect);
        }
        // Name the account the pass will land on. A buyer with two Google accounts paid on
        // patilrajlaxmi105@ and then asked, signed in as mahadevrao90@, why the map was locked
        // (2026-10-21) — nothing on our side or Razorpay's said which account was buying.
        // Re-run on every auth change, so a switch made from here shows the new account.
        function updateReviewAccount() {
            var box = document.getElementById('pd-review-account');
            if (!box) return;
            var text = document.getElementById('pd-review-account-text');
            var sw = document.getElementById('pd-review-account-switch');
            text.textContent = '';
            if (currentUser && !currentUser.isAnonymous && currentUser.email) {
                text.appendChild(document.createTextNode('Pass will be added to'));
                var who = document.createElement('strong');
                who.textContent = currentUser.email;
                text.appendChild(who);
                sw.hidden = false;
            } else {
                text.textContent = 'You’ll sign in with Google next — the pass goes to that account.';
                sw.hidden = true;
            }
            box.hidden = false;
        }
        (function () {
            var sw = document.getElementById('pd-review-account-switch');
            // Straight from the tap: the sign-in popup must open inside the user gesture.
            if (sw) sw.onclick = function () {
                try { mmAnalytics.event('paywall_switch_account', {}); } catch (e) {}
                triggerGoogleSignIn();
            };
            firebase.auth().onAuthStateChanged(function () { updateReviewAccount(); });
        })();
        // Paywall sign-in pill (232). While signed out it takes the region line's place in the
        // header (that line only repeats the title), so the dialog grows ~9px and Contact Support
        // still fits on a phone. A tap opens Google sign-in straight from the gesture; after it,
        // fetchPurchaseStatus(true) -> checkAndReenableMap() closes the paywall when the account
        // owns this region, and this puts the region line back when it doesn't.
        // 234: signed in, the same spot shows "Signed in as <email>" (class is-in): the paywall only
        // shows to an account that doesn't own the region, so naming it answers "why is it
        // locked?" for buyers with two Google accounts. A tap there opens Google's account chooser.
        var _pdSigninWanted = false; // true while the plan cards show (not the no-data dialog)
        function updatePaywallSignin() {
            var row = document.getElementById('pd-signin-row');
            var region = document.getElementById('zoom-restrict-region');
            var pill = document.getElementById('pd-signin-pill');
            if (!row || !region || !pill) return;
            var email = (currentUser && !currentUser.isAnonymous) ? (currentUser.email || '') : '';
            var signedOut = !currentUser || currentUser.isAnonymous;
            var show = _pdSigninWanted && (signedOut || !!email) && !isEmbedMode && !isDemoMode;
            row.hidden = !show;
            if (show) {
                var text = document.getElementById('pd-signin-pill-text');
                pill.classList.toggle('is-in', !signedOut);
                if (!signedOut) {
                    text.textContent = 'Signed in as ' + email;
                    pill.title = 'Use a different Google account';
                } else {
                    var acct = signedOutAccount();
                    text.textContent = acct ? 'Signed out · Sign in as ' + acct : 'Already bought? Sign in';
                    pill.title = 'Sign in with Google';
                }
            }
            region.style.display = (!show && region.dataset.hasRegion === '1') ? 'block' : 'none';
        }
        document.getElementById('pd-signin-pill').addEventListener('click', function () {
            var signedIn = !!(currentUser && !currentUser.isAnonymous);
            try {
                if (signedIn) mmAnalytics.event('paywall_switch_account', { from: 'header' });
                else mmAnalytics.event('paywall_signin_tap', { remembered: signedOutAccount() ? 1 : 0 });
            } catch (e) {}
            triggerGoogleSignIn(); // select_account: lets a signed-in buyer pick another account
        });
        function hidePlanConfirm() {
            var ov = document.getElementById('zoom-restrict-overlay');
            var box = document.getElementById('pd-review');
            _pdConfirmAction = null;
            endRegionFlight();
            if (box) box.hidden = true;
            // Guarded: the overlay's class MutationObserver below calls this, and an
            // unconditional classList.remove still writes the attribute and re-fires it.
            if (ov && ov.classList.contains('pd-reviewing')) ov.classList.remove('pd-reviewing');
        }
        (function () {
            var go = document.getElementById('pd-review-go');
            var back = document.getElementById('pd-review-back');
            if (go) go.onclick = function () {
                var act = _pdConfirmAction;
                hidePlanConfirm();
                if (act) act();
            };
            if (back) back.onclick = function () {
                try { mmAnalytics.event('paywall_confirm_back', { item_id: lastRestrictedDistrict ? lastRestrictedDistrict.productPurchaseID : '' }); } catch (e) {}
                hidePlanConfirm();
            };
        })();

        // Every close path ends in removing .open (there are ~10 of them), so watch the
        // class instead of patching each one.
        (function () {
            var ov = document.getElementById('zoom-restrict-overlay');
            if (!ov || typeof MutationObserver === 'undefined') return;
            new MutationObserver(function () {
                if (!ov.classList.contains('open')) { hidePlanVideo(); hidePlanConfirm(); }
            }).observe(ov, { attributes: true, attributeFilter: ['class'] });
        })();

        // Settings -> "Video tutorial": the same video in its own pop-up.
        function openTutorialVideo() {
            var ov = document.getElementById('tutorial-video-overlay');
            var frame = document.getElementById('tutorial-video-frame');
            if (!ov || !frame) return;
            if (!frame.firstChild) {
                var tall = tutorialIsTall();
                frame.classList.toggle('tv-tall', tall);
                ov.classList.toggle('tv-tall-mode', tall);
                frame.appendChild(tutorialEmbed(0, tall));
            }
            var head = document.getElementById('tutorial-video-title');
            if (head) head.textContent = tutorialHeading();
            ov.classList.add('open');
        }
        function closeTutorialVideo() {
            var ov = document.getElementById('tutorial-video-overlay');
            var frame = document.getElementById('tutorial-video-frame');
            if (ov) ov.classList.remove('open');
            if (frame) frame.innerHTML = '';
        }
        (function () {
            var ov = document.getElementById('tutorial-video-overlay');
            var x = document.getElementById('tutorial-video-close');
            if (x) x.onclick = closeTutorialVideo;
            if (ov) ov.addEventListener('click', function (e) { if (e.target === ov) closeTutorialVideo(); });
        })();

        function showNoDataDialog() {
            // Guarded at the source as well as at the caller above: this dialog offers
            // "Browse Available Regions", which is meaningless when the whole point of
            // the page is that there is exactly one region.
            if (isDemoMode) return;
            wireZoomRestrictShared();
            hidePlanConfirm();
            const overlay = document.getElementById('zoom-restrict-overlay');
            const title = document.getElementById('zoom-restrict-title');
            const desc = document.getElementById('zoom-restrict-desc');
            const regionInfo = document.getElementById('zoom-restrict-region');
            const supportBtn = document.getElementById('zoom-restrict-support');

            title.textContent = 'No Map Data Available';
            title.style.fontSize = '';  // drop a long region name's fitted size
            desc.style.display = '';  // re-show shared span (purchase dialog hides it)
            desc.textContent = 'There are no development plan maps available for this area. Browse available regions to explore maps.';
            // Hide the web-only purchase notice + amber styling — irrelevant on the no-data dialog
            document.getElementById('zoom-restrict-weblabel').style.display = 'none';
            var infoBox = document.getElementById('zoom-restrict-info');
            infoBox.style.background = 'none';
            infoBox.style.borderLeft = 'none';
            infoBox.style.padding = '0';
            desc.style.color = '#666';
            regionInfo.style.display = 'none';
            regionInfo.dataset.hasRegion = '';
            _pdSigninWanted = false; // no plans here, so no sign-in pill (232)
            updatePaywallSignin();
            supportBtn.style.display = 'none';
            document.getElementById('zoom-restrict-price').style.display = 'none';
            // Hide plan cards carousel
            document.getElementById('pd-plan-tabs').style.display = 'none';

            // Close sidebar if open so dialog is visible
            if (document.getElementById('sidebar-panel').classList.contains('open')) {
                document.getElementById('sidebar-panel').classList.remove('open');
                document.getElementById('sidebar-overlay').classList.remove('open');
            }

            disableMapInteraction();

            // Remove any previous browse button
            var oldBrowse = document.getElementById('nodata-browse-btn');
            if (oldBrowse) oldBrowse.remove();

            // Insert Browse button before cancel (outside the hidden cards)
            var cancelBtn = document.getElementById('zoom-restrict-cancel');
            var browseBtn = document.createElement('button');
            browseBtn.id = 'nodata-browse-btn';
            browseBtn.textContent = 'Browse Available Regions';
            browseBtn.className = 'pd-cta';
            browseBtn.style.cssText = 'margin-bottom:8px;';
            cancelBtn.parentNode.insertBefore(browseBtn, cancelBtn);

            browseBtn.addEventListener('click', function() {
                overlay.classList.remove('open');
                enableMapInteraction();
                supportBtn.style.display = '';
                browseBtn.remove();
                zoomBypassActive = true;
                smoothZoomTo(MAX_FREE_ZOOM - 1);
                google.maps.event.addListenerOnce(map, 'idle', function() { zoomBypassActive = false; });
                setTimeout(function() { openRegionsBrowser(); }, 0);
            });

            var newCancel = cancelBtn.cloneNode(true);
            newCancel.id = 'zoom-restrict-cancel';
            cancelBtn.parentNode.replaceChild(newCancel, cancelBtn);
            newCancel.addEventListener('click', function() {
                overlay.classList.remove('open');
                enableMapInteraction();
                supportBtn.style.display = '';
                browseBtn.remove();
                zoomBypassActive = true;
                smoothZoomTo(MAX_FREE_ZOOM - 1);
                google.maps.event.addListenerOnce(map, 'idle', function() { zoomBypassActive = false; });
            });

            overlay.classList.add('open');
        }

        let unlockToastTimer = null;
        function showUnlockToast(regionName) {
            if (isEmbedMode) return;
            const toast = document.getElementById('unlock-toast');
            document.getElementById('unlock-toast-text').textContent = regionName + ' — Premium unlocked';
            toast.classList.add('show');
            if (unlockToastTimer) clearTimeout(unlockToastTimer);
            unlockToastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
        }

        function updateRegionStatus() {
            const el = document.getElementById('region-status');
            const planEl = document.getElementById('region-plan-status');
            const district = findDistrictAtCenter();
            if (district) {
                el.style.display = 'inline';
                el.textContent = district.districtName;
                if (hasPurchase(district.productPurchaseID)) {
                    const plan = getPurchasePlan(district.productPurchaseID);
                    const sub = activeSubscriptions.get(district.productPurchaseID);
                    var planLabel;
                    if (plan === 'subscription' && sub) {
                        var periodLabel = (!sub.currentPeriodStart || !sub.currentPeriodEnd) ? 'Weekly' : (function() { var d = Math.round((sub.currentPeriodEnd - sub.currentPeriodStart) / 86400000); return d <= 1 ? 'Daily' : d <= 7 ? 'Weekly' : d <= 31 ? 'Monthly' : d + '-Day'; })();
                        planLabel = sub.status === 'cancelled' ? 'Sub (Cancelling)' : periodLabel + ' Sub';
                    } else if (plan === 'professional') {
                        planLabel = 'Mobile + Web';
                    } else if (plan === 'web') {
                        planLabel = 'Web Only';
                    } else if (plan === 'override') {
                        planLabel = 'Override';
                    } else {
                        planLabel = 'Active';
                    }
                    el.className = 'region-status subscribed';
                    planEl.style.display = 'inline';
                    planEl.className = 'region-status subscribed';
                    planEl.textContent = planLabel;
                } else {
                    el.className = 'region-status not-subscribed';
                    planEl.style.display = 'inline';
                    planEl.className = 'region-status not-subscribed';
                    planEl.textContent = 'Not Subscribed';
                }
            } else {
                el.style.display = 'none';
                planEl.style.display = 'none';
            }

            // Update floating button: unlock region vs sign-in
            var fab = document.getElementById('floating-signin-btn');
            var fabIcon = document.getElementById('floating-btn-icon');
            var fabText = document.getElementById('floating-btn-text');
            if (fab && fabIcon && fabText) {
                var signedIn = currentUser && !currentUser.isAnonymous;
                var lockSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="#E65100"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM12 17c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>';
                var googleSvg = '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#34A853" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#FBBC05" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

                if (district && !hasPurchase(district.productPurchaseID)) {
                    // In unpurchased region — show unlock button
                    var shortName = district.districtName.split('(')[0].split('/')[0].trim();
                    if (shortName.length > 18) shortName = shortName.substring(0, 16) + '..';
                    _floatingBtnMode = 'unlock';
                    _floatingBtnDistrict = district;
                    fabIcon.innerHTML = lockSvg;
                    fabText.textContent = 'Unlock ' + shortName;
                    fab.style.background = '#FFF3E0';
                    fab.style.borderColor = '#FFB74D';
                    fab.style.color = '#E65100';
                    fab.style.display = 'flex';
                } else if (!signedIn) {
                    // Not in a region or purchased — show sign-in
                    _floatingBtnMode = 'signin';
                    _floatingBtnDistrict = null;
                    fabIcon.innerHTML = googleSvg;
                    fabText.textContent = 'Sign in with Google';
                    fab.style.background = '#fff';
                    fab.style.borderColor = '#dadce0';
                    fab.style.color = '#333';
                    fab.style.display = 'flex';
                } else {
                    // Signed in + purchased or no region — hide
                    fab.style.display = 'none';
                }
            }

            return district;
        }

        // Region detection on camera move — locks/unlocks zoom based on purchase status
        function checkRegionOnMove() {
            if (zoomBypassActive || mapInteractionDisabled) return;

            const district = findDistrictAtCenterCached();
            const regionId = district ? district.productPurchaseID : null;

            // When no tiles are loaded at center (null), don't treat as a region change —
            // tiles may just be loading/unloading during zoom. Keep previous zoom state.
            if (!district) return;

            const regionChanged = (regionId !== lastCheckedRegionId);

            // If the region appears to have changed, verify the center actually moved (panning).
            // During zoom-only, tiles load/unload causing false region changes
            // (e.g., small region's tile unloads, larger purchased tile takes over).
            if (regionChanged && lastCheckedRegionId !== null) {
                const c = map.getCenter();
                const dl = Math.abs(c.lat() - lastRegionCenterLat);
                const dn = Math.abs(c.lng() - lastRegionCenterLng);
                if (dl < 0.005 && dn < 0.005) {
                    // Center barely moved (~500m) — this is a zoom, not a pan.
                    // Don't switch regions based on tile loading artifacts.
                    return;
                }
            }

            // Keep reference position fresh while staying in the same region,
            // so the zoom-distance guard above always compares against a recent position.
            // Without this, cumulative zoom drift defeats the guard for small polygons.
            if (!regionChanged) {
                const c = map.getCenter();
                lastRegionCenterLat = c.lat();
                lastRegionCenterLng = c.lng();
            }

            if (regionChanged) {
                lastCheckedRegionId = regionId;
                bannerDismissedForRegion = null;
                const c = map.getCenter();
                lastRegionCenterLat = c.lat();
                lastRegionCenterLng = c.lng();
                // Poll purchase status on region change (only for Google-signed-in users)
                if (currentUser && !currentUser.isAnonymous) fetchPurchaseStatus();
                // Update bottom bar immediately on region change so it stays in sync
                updateRegionStatus();
            }

            const overlay = document.getElementById('zoom-restrict-overlay');

            if (hasPurchase(district.productPurchaseID)) {
                // Purchased region — unlock zoom, dismiss dialog, show confirmation
                setMapMaxZoom(21);
                if (regionChanged && dialogTriggeredByRegionEntry && overlay.classList.contains('open')) {
                    overlay.classList.remove('open');
                    enableMapInteraction();
                }
                if (regionChanged && regionId !== lastToastedRegionId) {
                    lastToastedRegionId = regionId;
                    showUnlockToast(district.districtName);
                }
                return;
            }

            // Crosshair is on an unpurchased region — but if the cursor is hovering a region
            // the user OWNS (zooming into an owned corner while the crosshair sits on an
            // unowned neighbour), keep zoom unlocked so this center-based clamp doesn't yank
            // the owned-region zoom back to the free limit. Mirrors the wheel pre-unlock; the
            // zoom_changed handler still paywalls if the cursor focus is itself unowned at >14.
            if (_cursorFocusPid && hasPurchase(_cursorFocusPid)) {
                setMapMaxZoom(21);
                return;
            }

            // Unpurchased region — always enforce zoom lock
            lastToastedRegionId = null;
            setMapMaxZoom(MAX_FREE_ZOOM);
        }

        // Layer visibility and data
        var cfCookiesReady = false; // Gate tile loading until CloudFront cookies are set
        var tilesInitiated = false; // Gate GeoJSON until tiles have started loading
        var layerDataFetched = false; // Prevent duplicate fetchLayerData() calls
        let isDPLayerVisible = true;
        let isVillageLayerVisible = true;
        let isShowingOldMaps = false;
        let oldDPDataAvailable = false;

        // Layer data by type
        let dpLayerData = [];
        let villageLayerData = [];
        let oldDPLayerData = [];

        // Village markers & purchase state
        let villageMarkers = new Map();      // villageName → google.maps.Marker
        let villagePurchases = new Map();    // villageName → { expiry, plan }
        let villageDataByName = new Map();   // villageName → villageLayerData item (for lookup)

        // Layer tracking
        let dpOverlays = new Map();
        let villageOverlays = new Map();
        let oldDPOverlays = new Map();

        // ---- STAGED LAYER LOADING: the `dpFast` layer ------------------------------
        // d1.bin is 1.02 MB gz and nothing DP can paint until all of it lands, but the
        // opening Mumbai viewport intersects only 2 of its 536 records. So a ~6.6 KB
        // routing index plus those 2 region chunks (~26 KB) is fetched first and drawn
        // as its OWN layer type, while the full d1.bin keeps downloading in parallel
        // exactly as before. When it lands it takes over and dpFast is torn down.
        //
        // 🛑 dpFast is a SEPARATE layer type, never a partial dpLayerData. That is not
        // stylistic: considerLayer requires dpDataLoaded to render, so partial data in
        // dpLayerData would either paint nothing (flag false) or arm the paywall, the
        // download export and the tile-cache eviction against an incomplete layer
        // (flag true). There is no safe setting of that flag. Keeping it separate makes
        // cache poisoning, false paywall locks and blank paid exports structurally
        // impossible rather than merely avoided — dpLayerData/dpDataLoaded are never
        // touched here, and tileCache keys are namespaced `dpFast_` so no id can collide.
        //
        // Chunks are whole REGIONS (one productPurchaseID each), never part of one:
        // _mergeByProductPurchaseID folds per-pid, so a whole-pid subset merges
        // field-for-field identically to the full file. A split region would produce a
        // too-small union bbox and read as absent.
        let dpFastLayerData = [];
        let dpFastTileStatus = [];
        let dpFastOverlays = new Map();
        let dpFastDataLoaded = false;
        let _fastIdx = null;                 // parsed d1-idx.bin, or null if unavailable
        const _fastLoadedChunks = new Map(); // pid → raw record object
        const _fastInFlight = new Set();     // pids currently being fetched
        let _fastAbort = null;               // aborts every chunk fetch when d1.bin lands
        let _fastDisabled = false;           // set by a kill switch or any failure

        // PERF (maps9): tile-cancellation glue. Iterates every CanvasMapType
        // currently on the map and aborts every Image fetch belonging to a
        // zoom level that isn't `currentZoom`.
        let _mmLastSeenZoom = -1;
        function _mmCancelStaleZoomTiles(currentZoom) {
            const all = [dpOverlays, villageOverlays, oldDPOverlays, dpFastOverlays];
            for (let i = 0; i < all.length; i++) {
                const m = all[i];
                if (!m || typeof m.forEach !== 'function') continue;
                m.forEach(function(overlay) {
                    if (overlay && typeof overlay.cancelTilesNotAtZoom === 'function') {
                        overlay.cancelTilesNotAtZoom(currentZoom);
                    }
                });
            }
        }

        // Tile loading status tracking
        let dpTileStatus = [];
        let villageTileStatus = [];
        let oldDPTileStatus = [];

        // Generation counter -- increments on every viewport change.
        // Stale results from old generations are discarded (like Android coroutine job cancellation).
        let currentGeneration = 0;

        // Layer load status
        let dpDataLoaded = false;
        let villageDataLoaded = false;
        let oldDPDataLoaded = false;

        // Constants from your Android app
        const DEVELOPMENT_PLAN = "Development Plan";
        const VILLAGE_PLAN = "Village Plans";
        const OLD_DP_PLAN = "Old Development Plan";

        const DP_URL_DATABASE_NAME = "d1";
        const VILLAGE_URL_DATABASE_NAME = "d2";
        const OLD_DP_URL_DATABASE_NAME = "d3";
        const MENU_URL_DATABASE_NAME = "d4";
        // dpplans.com Cloudflare Pages build doesn't ship data/database/ — fetch from mapmagician.in.
        const LAYER_JSON_BASE = ON_DPPLANS ? "https://www.mapmagician.in/data/database" : "data/database";

        // Map settings
        const MAX_ZOOM_FOR_DP = 18;
        const MIN_ZOOM_FOR_DP = 11;
        const MAX_ZOOM_FOR_VILLAGEMAP = 18;
        const MIN_ZOOM_FOR_VILLAGEMAP = 11;
        const MAX_ZOOM_FOR_OLD_DP = 18;
        const MIN_ZOOM_FOR_OLD_DP = 11;
        
        // tileProxyUrl removed — tiles served directly from CloudFront with signed cookies
        const tileBaseUrl = `https://${TILE_HOST}`;

        // ---------- Tile cache: IndexedDB (byte-level persistent cache) ----------
        // Stores PNG blobs keyed by full URL so repeat views bypass CloudFront.
        // Revocation: on fetchPurchaseStatus(), evict tiles whose folder is no
        // longer in the caller's active-purchase set (zoom > 14 only).
        // Graceful degradation: if IDB or cross-origin fetch fails, callers fall
        // back to a direct img.src assignment — same behavior as pre-cache.
        const TILE_DB_NAME = 'mapmagician_tiles';
        const TILE_DB_VERSION = 1;
        // 1 GB (was 500 MB until 2026-09-09). 500 MB was almost exactly ONE heavy day:
        // measured 09 Sep, the busiest genuine customer pulled 409 MB, so the cap was being
        // reached and eviction then trimmed to 400 MB -- meaning a user who revisited an area
        // they had viewed an hour earlier re-downloaded it. That thrash inflates BOTH their
        // bandwidth and their request count, and it is self-amplifying on exactly the users
        // who cost the most to serve. Tiles are keyed by full URL and a plan revision ships
        // under a NEW folder name, so a larger cache cannot serve a stale revision.
        // A FIXED cap is the wrong shape: the real ceiling is the browser's per-origin quota,
        // which is per-device and wildly different -- Chrome allows up to ~60% of total disk,
        // Firefox roughly 2 GB per site, and iOS Safari around 1 GB with 7-day eviction of
        // storage for sites that are not installed. So these are a CEILING, sized down at
        // runtime by _sizeTileCache() to whatever this device actually permits.
        //
        // HALF the quota, not all of it: mapmagician_geojson, the service-worker caches and
        // localStorage share the same budget, and filling it with tiles would start evicting
        // those instead -- trading a tile re-download for a layer re-download, which is worse.
        let TILE_CACHE_MAX_BYTES = 1024 * 1024 * 1024;   // ceiling, lowered per device below
        let TILE_CACHE_EVICT_TO = 820 * 1024 * 1024;     // ~80% of the cap, as before
        const TILE_CACHE_FLOOR = 100 * 1024 * 1024;      // never shrink below this
        let _tileCacheSized = false;
        let _tileDBPromise = null;
        let _tileCacheBytes = 0;
        let _tileCacheBytesInitialized = false;

        function openTileDB() {
            if (_tileDBPromise) return _tileDBPromise;
            _tileDBPromise = new Promise(function(resolve, reject) {
                const req = indexedDB.open(TILE_DB_NAME, TILE_DB_VERSION);
                req.onupgradeneeded = function(e) {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains('tiles')) {
                        const store = db.createObjectStore('tiles', { keyPath: 'url' });
                        store.createIndex('by_cachedAt', 'cachedAt', { unique: false });
                        store.createIndex('by_folder', 'folder', { unique: false });
                    }
                };
                req.onsuccess = function() { resolve(req.result); };
                req.onerror = function() { reject(req.error); };
            }).catch(function(err) {
                _tileDBPromise = null;
                throw err;
            });
            return _tileDBPromise;
        }

        /**
         * Ask the browser what it will actually store, once per session, and size the cache to
         * half of it. Everything here is best-effort: a browser without navigator.storage (or one
         * that reports no quota) simply keeps the 1 GB ceiling, which is the previous behaviour.
         *
         * Deliberately NOT calling navigator.storage.persist(): it prompts the user in some
         * browsers, and a permission dialog on map load is a worse trade than an evictable cache.
         */
        async function _sizeTileCache() {
            if (_tileCacheSized) return;
            _tileCacheSized = true;
            try {
                if (!navigator.storage || !navigator.storage.estimate) return;
                const est = await navigator.storage.estimate();
                if (!est || !est.quota) return;
                const half = Math.floor(est.quota * 0.5);
                TILE_CACHE_MAX_BYTES = Math.max(TILE_CACHE_FLOOR,
                    Math.min(TILE_CACHE_MAX_BYTES, half));
                TILE_CACHE_EVICT_TO = Math.floor(TILE_CACHE_MAX_BYTES * 0.8);
                console.log('[tiles] cache cap ' + Math.round(TILE_CACHE_MAX_BYTES / 1048576) +
                    ' MB (browser quota ' + Math.round(est.quota / 1048576) + ' MB, in use ' +
                    Math.round((est.usage || 0) / 1048576) + ' MB)');
            } catch (e) { /* keep the ceiling */ }
        }

        async function _initTileCacheBytes() {
            if (_tileCacheBytesInitialized) return;
            try {
                const db = await openTileDB();
                const store = db.transaction(['tiles'], 'readonly').objectStore('tiles');
                await new Promise(function(resolve) {
                    let total = 0;
                    const cur = store.openCursor();
                    cur.onsuccess = function(e) {
                        const c = e.target.result;
                        if (c) { total += (c.value.size || 0); c.continue(); }
                        else { _tileCacheBytes = total; _tileCacheBytesInitialized = true; resolve(); }
                    };
                    cur.onerror = function() { resolve(); };
                });
            } catch (e) { /* IDB unavailable; stay at 0 */ }
        }

        async function getTileFromDB(url) {
            try {
                const db = await openTileDB();
                const store = db.transaction(['tiles'], 'readonly').objectStore('tiles');
                return await new Promise(function(resolve) {
                    const req = store.get(url);
                    req.onsuccess = function() { resolve(req.result || null); };
                    req.onerror = function() { resolve(null); };
                });
            } catch (e) { return null; }
        }

        async function putTileInDB(record) {
            try {
                await _sizeTileCache();
                await _initTileCacheBytes();
                const db = await openTileDB();
                const tx = db.transaction(['tiles'], 'readwrite');
                tx.objectStore('tiles').put(record);
                await new Promise(function(resolve, reject) {
                    tx.oncomplete = resolve;
                    tx.onerror = function() { reject(tx.error); };
                });
                // Count the bytes only once the write has actually COMMITTED. Incrementing
                // before the await meant a rejected write (QuotaExceededError, which the
                // catch below swallows) still inflated the counter. At a 1 GB cap on a
                // browser whose real quota is smaller, that drift would push the counter
                // past the cap and evict genuinely-cached tiles to chase bytes that were
                // never stored.
                _tileCacheBytes += record.size;
                if (_tileCacheBytes > TILE_CACHE_MAX_BYTES) _evictOldestTiles();
            } catch (e) { /* opportunistic — swallow */ }
        }

        async function _evictOldestTiles() {
            try {
                const db = await openTileDB();
                const store = db.transaction(['tiles'], 'readwrite').objectStore('tiles');
                const index = store.index('by_cachedAt');
                await new Promise(function(resolve) {
                    const cur = index.openCursor();
                    cur.onsuccess = function(e) {
                        const c = e.target.result;
                        if (!c || _tileCacheBytes <= TILE_CACHE_EVICT_TO) return resolve();
                        _tileCacheBytes -= (c.value.size || 0);
                        c.delete();
                        c.continue();
                    };
                    cur.onerror = function() { resolve(); };
                });
            } catch (e) {}
        }

        async function revokeTilesNotInFolderSet(allowedFolders) {
            try {
                const db = await openTileDB();
                const store = db.transaction(['tiles'], 'readwrite').objectStore('tiles');
                let freed = 0;
                await new Promise(function(resolve) {
                    const cur = store.openCursor();
                    cur.onsuccess = function(e) {
                        const c = e.target.result;
                        if (!c) return resolve();
                        const v = c.value;
                        if (v.zoom > 14 && !allowedFolders.has(v.folder)) {
                            freed += (v.size || 0);
                            c.delete();
                        }
                        c.continue();
                    };
                    cur.onerror = function() { resolve(); };
                });
                _tileCacheBytes = Math.max(0, _tileCacheBytes - freed);
            } catch (e) {}
        }

        // The alternation matters: demo-mode tiles live at /demo/d1/z/x/y.png, with no
        // dpplans segment at all. Without it this returned '' for every demo tile, they
        // were stored in IndexedDB under folder '', and revokeTilesNotInFolderSet then
        // deleted every one of them above z14 on the next purchase-status refresh —
        // which is why the demo appeared not to cache and tiles blinked out on zoom.
        // /demo/d1/ and /demo/d1/17/x/y.png both yield 'd1', so put and revoke agree.
        function _tileFolderFromUrl(url) {
            const m = url.match(/\/(?:dpplans|demo)\/([^/]+)\//);
            return m ? m[1] : '';
        }

        // Walk layer data and return folders the user currently has access to.
        // Free layers (no productPurchaseID) are always included so cached free
        // tiles never get evicted on purchase-status refresh. Premium folders are
        // only included when activePurchases has a live entry for their pid.
        function _computeAllowedTileFolders() {
            const allowed = new Set();
            const layers = [
                typeof dpLayerData === 'undefined' ? [] : dpLayerData,
                typeof villageLayerData === 'undefined' ? [] : villageLayerData,
                typeof oldDPLayerData === 'undefined' ? [] : oldDPLayerData,
                // The staged fast-path layer MUST be listed. This set decides which
                // cached tile folders survive revokeTilesNotInFolderSet, so a folder
                // missing from it has its cached z>14 tiles DELETED — tiles the user
                // paid for. Including dpFast can only ADD folders, so eviction removes
                // less and the stale-token self-heal recognises more; it is strictly
                // safer, never looser. Without it, a 403 on a fast-path tile in the
                // first seconds of a cold load could not self-heal.
                typeof dpFastLayerData === 'undefined' ? [] : dpFastLayerData
            ];
            for (let li = 0; li < layers.length; li++) {
                const arr = layers[li] || [];
                for (let i = 0; i < arr.length; i++) {
                    const d = arr[i];
                    if (!d) continue;
                    const pid = d.productPurchaseID;
                    const isFree = !pid;
                    const isLive = pid && typeof hasPurchase === 'function' && hasPurchase(pid);
                    if (!isFree && !isLive) continue;
                    const m = (d.link || '').match(/\/(?:dpplans|demo)\/([^/]+)\/?/);
                    if (m) allowed.add(m[1]);
                    if (d.subSheets) {
                        for (let si = 0; si < d.subSheets.length; si++) {
                            const sub = d.subSheets[si] || {};
                            // A merged (multi-sheet) district carries link:'' at the top level
                            // and the real paths on its sub-sheets, which the merge writes as
                            // `link` (see the subSheets.push in processLayerData) — NOT
                            // `urlPrefix`. Reading only urlPrefix silently dropped every
                            // multi-sheet district from this set, so their paid tiles were
                            // evicted on each purchase refresh and the stale-token self-heal
                            // could never recognise them as owned.
                            const sm = (sub.link || sub.urlPrefix || '').match(/\/(?:dpplans|demo)\/([^/]+)\/?/);
                            if (sm) allowed.add(sm[1]);
                        }
                    }
                }
            }
            return allowed;
        }

        // Stale-token self-heal. The mmp-token freezes entitlements at issuance, so a 403
        // on a tile we BELIEVE we own means the edge is still holding a token minted before
        // the purchase. That disagreement is the only reliable signal we have, so we key off
        // it: re-issue the token once and retry the tile. This is the backstop for any
        // stale-token path not covered by syncEdgeToEntitlements.
        //
        // Strictly rate-limited. A backend call per tile is what made the old serveTile proxy
        // cost ~Rs.1000 in 3 days, so this must never approach per-tile: it only fires on the
        // client/edge DISAGREEMENT (panning into a district we don't own 403s legitimately and
        // triggers nothing), at most once a minute, a few times a session.
        const TOKEN_HEAL_COOLDOWN_MS = 60000;
        const TOKEN_HEAL_MAX_PER_SESSION = 3;
        let _tokenHealLastAt = 0;
        let _tokenHealCount = 0;
        function healStaleTokenFor(url) {
            const folder = _tileFolderFromUrl(url);
            if (!folder) return Promise.resolve(false);                     // not an edge-gated tile
            if (!_computeAllowedTileFolders().has(folder)) {
                return Promise.resolve(false);                              // we don't own it — 403 is correct
            }
            // A refresh from another 403 in the same batch is already running — ride it
            // instead of counting a second heal.
            if (_cfCookieInFlight) return _cfCookieInFlight;
            if (_tokenHealCount >= TOKEN_HEAL_MAX_PER_SESSION) return Promise.resolve(false);
            if (Date.now() - _tokenHealLastAt < TOKEN_HEAL_COOLDOWN_MS) return Promise.resolve(false);
            _tokenHealLastAt = Date.now();
            _tokenHealCount++;
            console.warn('403 on owned tile folder "' + folder + '" — refreshing stale mmp-token');
            return fetchCloudFrontCookies();
        }

        // Returned when the SERVER has definitively answered 404 — the tile does
        // not exist. Distinct from null, which means "the fetch path failed, a
        // plain <img> retry is still worth it". Callers MUST test for this BEFORE
        // the truthy `if (blobUrl)` branch: it is an object, so reaching that
        // branch would assign img.src = [object Object] and fire a request at our
        // own origin for every missing tile.
        //
        // WHY (2026-09-01, AWS bill): every miss used to cost TWO CloudFront
        // requests — the fetch() below 404s, returns null, and the caller then
        // re-requests the identical URL via img.src. Measured over 2026-08-31:
        // browsers made 445,013 requests for 76,369 distinct missing tiles (5.8x
        // each, and the per-URL histogram is dominated by EVEN counts — the
        // signature of the double request). 404s were 49.4% of all CloudFront
        // traffic. Successful tiles on the same code path repeat only 1.09x,
        // because a 200 lands in IndexedDB and is served as a blob.
        const TILE_ABSENT = Object.freeze({ absent: true });

        // Missing tiles are re-requested every time the user pans back over them,
        // so remember them. Deliberately IN MEMORY ONLY, never persisted: a region
        // whose tiles reach S3 *after* its RTDB link goes live would otherwise stay
        // dark for that user long after the tiles arrived (the Kanchad failure
        // mode). A page reload clears it. Capped so a long panning session cannot
        // grow it without bound.
        const _absentTiles = new Set();
        const ABSENT_TILES_MAX = 20000;

        // Returns a blob URL for the tile (cached or freshly fetched), TILE_ABSENT
        // if the server says it does not exist, or null on any other failure.
        // Caller uses null as the signal to fall back to a direct img.src = url
        // assignment (pre-cache behavior). Each call attempts independently — a
        // transient failure does not disable the cache for future tiles.
        // ── Tile coverage index ──────────────────────────────────────────────────────
        // Built by scripts/build-coverage.py from real S3 listings: for each tile folder,
        // a bitmap of which squares of a z13 grid hold tiles (dilated one square).
        // ~20% of tile requests were 404s on the empty corners of irregular plans; the
        // polygon test cannot see those because the polygon covers them. With this, the
        // map never asks. Every tile the index names as absent was CHECKED against a real
        // day of CloudFront logs: zero served tiles would have been hidden.
        //
        // 🛑 FAIL-OPEN, like the builder. Anything the index does not positively say is
        // absent is requested exactly as before: index not loaded yet, fetch failed,
        // folder not in it (new uploads), zoom below the index zoom, or the file older
        // than COVERAGE_MAX_AGE_MS (a pyramid re-uploaded with a larger extent must not
        // stay hidden forever — regenerate the index before it expires).
        const COVERAGE_URL = LAYER_JSON_BASE.replace(/\/database$/, '/coverage') + '/cov.json.gz';
        const COVERAGE_MAX_AGE_MS = 35 * 24 * 3600000;
        const COVERAGE_TILE_RE = /\/(?:[^/]+\/)?dpplans\/(.+)\/(\d+)\/(\d+)\/(\d+)\.png(?:[?#]|$)/;
        let _coverage = null;   // { folders: { key: {z,x,y,w,h,b} } }, b decoded lazily

        (function _loadCoverage() {
            try {
                if (new URLSearchParams(location.search).get('cov') === '0') return;   // kill switch for testing
                if (typeof DecompressionStream === 'undefined') return;
            } catch (e) { return; }
            fetch(COVERAGE_URL, { cache: 'default' })
                .then(function(r) {
                    if (!r.ok || !r.body) return null;
                    return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
                })
                .then(function(doc) {
                    if (!doc || doc.v !== 2 || !doc.folders || !doc.generatedAt || !(doc.exactMax > 0)) return;
                    const age = Date.now() - Date.parse(doc.generatedAt);
                    if (!(age >= 0 && age < COVERAGE_MAX_AGE_MS)) return;   // stale: ask for everything
                    _coverage = doc;
                })
                .catch(function() { /* no index = today's behaviour */ });
        })();

        function _coverageSaysAbsent(url) {
            if (!_coverage) return false;
            const m = COVERAGE_TILE_RE.exec(url);
            if (!m) return false;
            const e = _coverage.folders[m[1]];
            if (!e) return false;
            // 🛑 Mirrors absent() in the builder EXACTLY — that is the function the zero-false-
            // block check was run against. Change one, change both, and re-run the check.
            let z = +m[2], x = +m[3], y = +m[4];
            if (z < e.zmin || z > e.zmax) return true;    // outside the pyramid's zoom range
            const xm = _coverage.exactMax;
            if (z > xm) { const s = z - xm; x = x >> s; y = y >> s; z = xm; }   // judge by ancestor
            const g = e.zs[z];
            if (!g) return true;                           // no tiles at this zoom at all
            if (x < g.x || x >= g.x + g.w || y < g.y || y >= g.y + g.h) return true;
            if (!g._bits) {
                try {
                    const raw = atob(g.b);
                    const bits = new Uint8Array(raw.length);
                    for (let i = 0; i < raw.length; i++) bits[i] = raw.charCodeAt(i);
                    g._bits = bits;
                } catch (err) { _coverage.folders[m[1]] = undefined; return false; }   // corrupt entry: ask
            }
            const i = (y - g.y) * g.w + (x - g.x);
            return !((g._bits[i >> 3] >> (i & 7)) & 1);
        }

        // Trust, but verify: 1 in COVERAGE_PROBE_EVERY tiles the index calls absent is fetched
        // anyway. If one of those exists, the index is stale for that folder (tiles added to
        // an existing pyramid after it was built) — stop trusting it for that folder at once.
        // Costs ~3% of the saving; turns a stale index from "region dark until the next
        // rebuild" into "one extra request, then self-healed".
        const COVERAGE_PROBE_EVERY = 32;
        let _coverageProbeN = 0;

        async function loadTileWithCache(url, zoom) {
            if (_absentTiles.has(url)) return TILE_ABSENT;
            let covProbe = false;
            if (_coverageSaysAbsent(url)) {
                if (++_coverageProbeN % COVERAGE_PROBE_EVERY !== 0) return TILE_ABSENT;
                covProbe = true;
            }
            if (covProbe) {
                // Probe outside the cache path so its answer is only used for the verdict.
                try {
                    const r = await fetch(url, { credentials: 'include' });
                    if (r.status === 200 || r.status === 403) {
                        // 200: the tile exists. 403: it may exist behind the paywall — either
                        // way the index cannot be shown to be right, so drop it for this folder.
                        const m = COVERAGE_TILE_RE.exec(url);
                        if (m && _coverage) {
                            _coverage.folders[m[1]] = undefined;
                            console.warn('coverage index stale for "' + m[1] + '" — ignoring it for this folder');
                        }
                        if (r.status === 200) {
                            const blob = await r.blob();
                            return URL.createObjectURL(blob);
                        }
                        return null;
                    }
                } catch (e) { /* network: keep the index's verdict */ }
                return TILE_ABSENT;
            }
            const cached = await getTileFromDB(url);
            if (cached && cached.blob) {
                try { return URL.createObjectURL(cached.blob); }
                catch (e) { return null; }
            }
            try {
                let resp = await fetch(url, { credentials: 'include' });
                if (resp.status === 403) {
                    // zoom > 14: possibly a stale mmp-token on an owned district.
                    // zoom <= 14: free tiles, so only an expired/missing cookie can 403.
                    const healed = zoom > 14 ? await healStaleTokenFor(url) : await healExpiredCookies();
                    if (healed) resp = await fetch(url, { credentials: 'include' });
                }
                // 404 is the server's final answer — re-requesting it is pure cost.
                // 403 deliberately still falls through to `return null` and the
                // img.src retry below: that is the paywall/stale-cookie path, and a
                // negative cache there would survive a purchase and lock a paying
                // customer out.
                if (resp.status === 404) {
                    if (_absentTiles.size < ABSENT_TILES_MAX) _absentTiles.add(url);
                    return TILE_ABSENT;
                }
                if (resp.status !== 200) return null;
                const blob = await resp.blob();
                const folder = _tileFolderFromUrl(url);
                putTileInDB({
                    url: url,
                    blob: blob,
                    size: blob.size,
                    folder: folder,
                    zoom: zoom,
                    cachedAt: Date.now()
                });
                return URL.createObjectURL(blob);
            } catch (e) {
                return null;
            }
        }

        // ---------- Village-boundary GeoJSON: IndexedDB wrapper ----------
        // Mirrors the Android Room schema (districts + villages). Polygons are stored
        // inline on each village record (IDB has no JOINs) — one getAll per district.
        const GEOJSON_DB_NAME = 'mapmagician_geojson';
        const GEOJSON_DB_VERSION = 2;
        let _geojsonDBPromise = null;
        function openGeoJsonDB() {
            if (_geojsonDBPromise) return _geojsonDBPromise;
            _geojsonDBPromise = new Promise((resolve, reject) => {
                const req = indexedDB.open(GEOJSON_DB_NAME, GEOJSON_DB_VERSION);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains('districts')) {
                        db.createObjectStore('districts', { keyPath: 'name' });
                    }
                    if (!db.objectStoreNames.contains('villages')) {
                        const store = db.createObjectStore('villages', { keyPath: 'id', autoIncrement: true });
                        store.createIndex('by_district', 'districtName', { unique: false });
                    }
                    if (!db.objectStoreNames.contains('icons')) {
                        db.createObjectStore('icons', { keyPath: 'name' });
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
            return _geojsonDBPromise;
        }
        function _idbTx(db, stores, mode) {
            const tx = db.transaction(stores, mode);
            return { tx, ...Object.fromEntries(stores.map(s => [s, tx.objectStore(s)])) };
        }
        function _idbReq(req) {
            return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
        }
        async function putDistrict(record) {
            const db = await openGeoJsonDB();
            const { tx, districts } = _idbTx(db, ['districts'], 'readwrite');
            districts.put(record);
            return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
        }
        async function getDistrict(name) {
            const db = await openGeoJsonDB();
            const { districts } = _idbTx(db, ['districts'], 'readonly');
            return _idbReq(districts.get(name));
        }
        async function putVillages(districtName, villageRecords) {
            const db = await openGeoJsonDB();
            const { tx, villages } = _idbTx(db, ['villages'], 'readwrite');
            // Clear existing villages for this district first (fresh load)
            const index = villages.index('by_district');
            const cursorReq = index.openCursor(IDBKeyRange.only(districtName));
            await new Promise((resolve, reject) => {
                cursorReq.onsuccess = (e) => {
                    const c = e.target.result;
                    if (c) { c.delete(); c.continue(); } else resolve();
                };
                cursorReq.onerror = () => reject(cursorReq.error);
            });
            for (const v of villageRecords) villages.add({ ...v, districtName });
            return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
        }
        async function getVillagesForDistrict(districtName) {
            const db = await openGeoJsonDB();
            const { villages } = _idbTx(db, ['villages'], 'readonly');
            return _idbReq(villages.index('by_district').getAll(IDBKeyRange.only(districtName)));
        }
        async function deleteDistrict(name) {
            const db = await openGeoJsonDB();
            const { tx, districts, villages } = _idbTx(db, ['districts', 'villages'], 'readwrite');
            districts.delete(name);
            const cursorReq = villages.index('by_district').openCursor(IDBKeyRange.only(name));
            cursorReq.onsuccess = (e) => { const c = e.target.result; if (c) { c.delete(); c.continue(); } };
            return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
        }
        async function getAllDistricts() {
            const db = await openGeoJsonDB();
            const { districts } = _idbTx(db, ['districts'], 'readonly');
            return _idbReq(districts.getAll());
        }

        // ---------- loadDistrictGeoJson: download → extract → parse → persist ----------
        // Mirrors Android's downloadAndUnzipGeoJsonFile + GeoJsonToDatabaseConverter.
        const _geojsonInFlight = new Map();          // dedup concurrent loads for same district
        let _geojsonSemaphoreAvail = GEOJSON_MAX_CONCURRENT_DOWNLOADS;
        const _geojsonSemaphoreQueue = [];
        function _geojsonAcquire() {
            if (_geojsonSemaphoreAvail > 0) { _geojsonSemaphoreAvail--; return Promise.resolve(); }
            return new Promise(resolve => _geojsonSemaphoreQueue.push(resolve));
        }
        function _geojsonRelease() {
            const next = _geojsonSemaphoreQueue.shift();
            if (next) next(); else _geojsonSemaphoreAvail++;
        }
        function _districtFileName(districtName) {
            return districtName.toLowerCase().replace(/\s+/g, '_');
        }
        function _ringToLatLngs(ring) {
            // GeoJSON is [lng, lat]; Google Maps wants {lat, lng}
            const out = new Array(ring.length);
            for (let i = 0; i < ring.length; i++) {
                out[i] = { lat: ring[i][1], lng: ring[i][0] };
            }
            return out;
        }
        function _computeBboxFromRings(rings) {
            let n = -Infinity, s = Infinity, e = -Infinity, w = Infinity;
            for (const ring of rings) {
                for (const pt of ring) {
                    if (pt.lat > n) n = pt.lat;
                    if (pt.lat < s) s = pt.lat;
                    if (pt.lng > e) e = pt.lng;
                    if (pt.lng < w) w = pt.lng;
                }
            }
            return { n, s, e, w };
        }
        function _parseGeoJsonFeature(feat) {
            const props = feat.properties || {};
            const villageName = props.VILLAGE || props.NAME || props.village || 'Unknown';
            const talukaName = props.TALUKA || props.TEHSIL || props.taluka || '';
            const geom = feat.geometry;
            if (!geom) return null;
            const rings = [];                         // outer rings only (skip holes)
            if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && geom.coordinates.length > 0) {
                rings.push(_ringToLatLngs(geom.coordinates[0]));
            } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
                for (const poly of geom.coordinates) {
                    if (Array.isArray(poly) && poly.length > 0) rings.push(_ringToLatLngs(poly[0]));
                }
            } else {
                return null;
            }
            if (rings.length === 0) return null;
            const bounds = _computeBboxFromRings(rings);
            return {
                villageName, talukaName,
                centerLat: (bounds.n + bounds.s) / 2,
                centerLng: (bounds.e + bounds.w) / 2,
                bounds,
                polygons: rings
            };
        }
        // ---------- Geojson Web Worker (maps8: maps7 canvas overlay + maps6 worker) ----------
        // Multi-part Pune was the remaining bottleneck: many sub-region zips, each
        // requiring main-thread fetch + JSZip + JSON.parse + feature parsing, all
        // gated through a semaphore that capped concurrency to 3. This worker moves
        // ALL of that off the main thread. Multiple postMessage calls run in parallel
        // inside the worker (each onmessage is its own async chain), so the browser's
        // HTTP/2 limits become the real bound — no main-thread blocking, no semaphore.
        const _geojsonWorkerCode = `
            importScripts('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');

            function _ringToLatLngs(ring) {
                const out = new Array(ring.length);
                for (let i = 0; i < ring.length; i++) {
                    out[i] = { lat: ring[i][1], lng: ring[i][0] };
                }
                return out;
            }
            function _computeBboxFromRings(rings) {
                let n = -Infinity, s = Infinity, e = -Infinity, w = Infinity;
                for (const ring of rings) {
                    for (const pt of ring) {
                        if (pt.lat > n) n = pt.lat;
                        if (pt.lat < s) s = pt.lat;
                        if (pt.lng > e) e = pt.lng;
                        if (pt.lng < w) w = pt.lng;
                    }
                }
                return { n: n, s: s, e: e, w: w };
            }
            function _parseGeoJsonFeature(feat) {
                const props = feat.properties || {};
                const villageName = props.VILLAGE || props.NAME || props.village || 'Unknown';
                const talukaName = props.TALUKA || props.TEHSIL || props.taluka || '';
                const geom = feat.geometry;
                if (!geom) return null;
                const rings = [];
                if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && geom.coordinates.length > 0) {
                    rings.push(_ringToLatLngs(geom.coordinates[0]));
                } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
                    for (const poly of geom.coordinates) {
                        if (Array.isArray(poly) && poly.length > 0) rings.push(_ringToLatLngs(poly[0]));
                    }
                } else {
                    return null;
                }
                if (rings.length === 0) return null;
                const bounds = _computeBboxFromRings(rings);
                return {
                    villageName: villageName,
                    talukaName: talukaName,
                    centerLat: (bounds.n + bounds.s) / 2,
                    centerLng: (bounds.e + bounds.w) / 2,
                    bounds: bounds,
                    polygons: rings
                };
            }

            self.onmessage = async function(e) {
                const msg = e.data;
                const requestId = msg.requestId;
                try {
                    const res = await fetch(msg.url, { credentials: 'include' });
                    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + msg.url);
                    const blob = await res.blob();
                    const zip = await JSZip.loadAsync(blob);
                    const entry = Object.values(zip.files).find(function(f) { return !f.dir && f.name.toLowerCase().endsWith('.geojson'); });
                    if (!entry) throw new Error('No .geojson file inside ' + msg.districtName);
                    const text = await entry.async('string');
                    const geojson = JSON.parse(text);
                    const features = (geojson && geojson.features) || [];
                    const villageRecords = [];
                    let dn = -Infinity, ds = Infinity, de = -Infinity, dw = Infinity;
                    for (let i = 0; i < features.length; i++) {
                        const rec = _parseGeoJsonFeature(features[i]);
                        if (rec) {
                            villageRecords.push(rec);
                            if (rec.bounds.n > dn) dn = rec.bounds.n;
                            if (rec.bounds.s < ds) ds = rec.bounds.s;
                            if (rec.bounds.e > de) de = rec.bounds.e;
                            if (rec.bounds.w < dw) dw = rec.bounds.w;
                        }
                    }
                    self.postMessage({
                        requestId: requestId,
                        ok: true,
                        villageRecords: villageRecords,
                        districtBounds: { n: dn, s: ds, e: de, w: dw }
                    });
                } catch (err) {
                    self.postMessage({
                        requestId: requestId,
                        ok: false,
                        error: String((err && err.message) || err)
                    });
                }
            };
        `;
        const _geojsonWorker = new Worker(URL.createObjectURL(new Blob([_geojsonWorkerCode], { type: 'application/javascript' })));
        const _geojsonWorkerPending = new Map(); // requestId -> { resolve, reject }
        let _geojsonWorkerNextId = 1;
        _geojsonWorker.onmessage = function(e) {
            const data = e.data || {};
            const pending = _geojsonWorkerPending.get(data.requestId);
            if (!pending) return;
            _geojsonWorkerPending.delete(data.requestId);
            if (data.ok) {
                pending.resolve({ villageRecords: data.villageRecords, districtBounds: data.districtBounds });
            } else {
                pending.reject(new Error(data.error || 'geojson worker failed'));
            }
        };
        _geojsonWorker.onerror = function(e) {
            console.error('[geojson worker] error:', (e && (e.message || e.filename)) || e);
        };
        function _runGeojsonWorker(districtName, url) {
            const requestId = _geojsonWorkerNextId++;
            return new Promise(function(resolve, reject) {
                _geojsonWorkerPending.set(requestId, { resolve: resolve, reject: reject });
                _geojsonWorker.postMessage({ requestId: requestId, districtName: districtName, url: url });
            });
        }

        async function loadDistrictGeoJson(districtName) {
            if (!districtName) throw new Error('districtName required');
            // Cache hit → load from IDB
            const existing = await getDistrict(districtName);
            if (existing) {
                const villages = await getVillagesForDistrict(districtName);
                if (villages && villages.length > 0) {
                    return villages;
                }
            }
            // Dedup in-flight
            if (_geojsonInFlight.has(districtName)) return _geojsonInFlight.get(districtName);
            const p = (async () => {
                // PERF (maps8): semaphore acquire/release REMOVED. The worker handles
                // its own concurrency, and the browser already caps HTTP/2 streams
                // per origin. The 3-deep semaphore was forcing multi-part Pune
                // sub-regions into sequential batches of 3, which was the dominant
                // remaining cost. Now all sub-regions start fetching at once.
                try {
                    const fileName = _districtFileName(districtName);
                    // CloudFront-hosted zip. URL is already absolute; worker
                    // fetches with credentials to pass signed-cookie check.
                    const url = GEOJSON_BASE_PATH + fileName + '.zip';
                    // PERF (maps8): fetch + JSZip + JSON.parse + _parseGeoJsonFeature
                    // loop run inside _geojsonWorker. Main thread stays responsive
                    // even when 5+ Pune sub-regions are loading in parallel.
                    const result = await _runGeojsonWorker(districtName, url);
                    const villageRecords = result.villageRecords;
                    const districtBounds = result.districtBounds;
                    await putVillages(districtName, villageRecords);
                    await putDistrict({
                        name: districtName,
                        bounds: districtBounds,
                        featureCount: villageRecords.length,
                        downloadedAt: Date.now()
                    });
                    // Re-read to get records with their auto-generated IDs
                    return await getVillagesForDistrict(districtName);
                } finally {
                    _geojsonInFlight.delete(districtName);
                }
            })();
            _geojsonInFlight.set(districtName, p);
            return p;
        }


        // ---------- Multi-district viewport rendering (mirrors Android GeoJsonOverlayManager) ----------
        // Each visible district gets its own color from GEOJSON_DISTRICT_COLORS.
        // Map<file, {districtName, villages[], colorIndex, polylineMap: Map (kept empty in maps7), loading}>
        const renderedDistricts = new Map();

        // PERF (maps7): single canvas-backed OverlayView replaces thousands of
        // google.maps.Polyline. The class itself is defined inside initMap so
        // google.maps.OverlayView is loaded by then; this is the reference the
        // rest of the geojson code uses to trigger redraws when data changes.
        let villageBoundaryOverlay = null;

        function _bboxIntersectsViewport(bounds, ne, sw) {
            // bounds: {n,s,e,w}; ne/sw are LatLng
            return bounds.s <= ne.lat() && bounds.n >= sw.lat() &&
                   bounds.w <= ne.lng() && bounds.e >= sw.lng();
        }
        function _removeAllVillagePolylines() {
            // PERF (maps7): no per-village Polylines to tear down — just clear
            // the data Map and let the canvas overlay redraw an empty viewport.
            renderedDistricts.clear();
            if (villageBoundaryOverlay) villageBoundaryOverlay.requestRedraw();
        }
        function clearDistrictVillages() {
            _removeAllVillagePolylines();
        }
        function updateVillagePolylines() {
            // PERF (maps7): per-village google.maps.Polyline replaced by a
            // single VillageBoundaryOverlay (canvas). Google Maps already calls
            // the overlay's draw() automatically on every pan/zoom; this
            // function only needs to nudge the canvas when the underlying
            // renderedDistricts data changed (e.g. after an async district
            // load completes or the user toggled the boundary layer).
            if (villageBoundaryOverlay) villageBoundaryOverlay.requestRedraw();
        }

        // ---------- Solapur decorative overlay (labels + TP scheme + archaeological) ----------
        // Loaded lazily the first time the Solapur district bounds intersect the viewport.
        // Data file: data/solapur_overlay.json (ported from Android Constants.kt).
        let solapurOverlayLoadStarted = false;
        let solapurOverlayLoaded = false;
        const solapurLabelOverlays = []; // google.maps.GroundOverlay instances
        const solapurTpSchemeLines = [];

        function _parseKmlPolyline(kmlString) {
            // Accepts "lng,lat,0 lng,lat,0 ..." or "lng,lat lng,lat ...". Returns [{lat,lng},...].
            const tokens = kmlString.trim().split(/\s+/);
            const path = [];
            for (let i = 0; i < tokens.length; i++) {
                const parts = tokens[i].split(',');
                if (parts.length < 2) continue;
                const lng = parseFloat(parts[0]);
                const lat = parseFloat(parts[1]);
                if (!isNaN(lat) && !isNaN(lng)) path.push({ lat: lat, lng: lng });
            }
            return path;
        }

        // Builds ONE google.maps.GroundOverlay containing all Solapur village labels
        // pre-rendered into a single canvas. Collapsing 26 overlays to 1 is what makes
        // Solapur zoom smooth — each GroundOverlay costs a CSS transform reproject per
        // frame of the zoom animation, and 26 of them compound noticeably.
        //
        // Text drawing (font, stroke, padding, line height, baseline formula, rotation
        // direction) matches the Android source of truth byte-for-byte, just translated
        // to consolidated-canvas coordinates via a per-label design-unit → pixel factor.
        function buildSolapurLabelsConsolidatedOverlay(labels) {
            if (!labels || !labels.length) return null;

            // 1. Label center bbox, padded by the widest label's extent.
            let minLat = Infinity, maxLat = -Infinity;
            let minLng = Infinity, maxLng = -Infinity;
            let maxLabelMeters = 0;
            labels.forEach(function(l) {
                if (l.lat < minLat) minLat = l.lat;
                if (l.lat > maxLat) maxLat = l.lat;
                if (l.lng < minLng) minLng = l.lng;
                if (l.lng > maxLng) maxLng = l.lng;
                const w = 1500 * (l.scale || 1);
                if (w > maxLabelMeters) maxLabelMeters = w;
            });
            const latMid = (minLat + maxLat) / 2;
            const mPerDegLat = 111320;
            const mPerDegLng = 111320 * Math.cos(latMid * Math.PI / 180);
            const padLat = maxLabelMeters / mPerDegLat;
            const padLng = maxLabelMeters / mPerDegLng;
            minLat -= padLat; maxLat += padLat;
            minLng -= padLng; maxLng += padLng;
            const bboxW_m = (maxLng - minLng) * mPerDegLng;
            const bboxH_m = (maxLat - minLat) * mPerDegLat;

            // 2. Canvas sized so the longer side = 4096 px (~5 m/px at ~20 km bbox).
            const MAX_SIDE_PX = 4096;
            let canvasW, canvasH;
            if (bboxW_m >= bboxH_m) {
                canvasW = MAX_SIDE_PX;
                canvasH = Math.max(2, Math.round(MAX_SIDE_PX * bboxH_m / bboxW_m));
            } else {
                canvasH = MAX_SIDE_PX;
                canvasW = Math.max(2, Math.round(MAX_SIDE_PX * bboxW_m / bboxH_m));
            }
            const pxPerMeter = canvasW / bboxW_m;

            const canvas = document.createElement('canvas');
            canvas.width = canvasW;
            canvas.height = canvasH;
            const ctx = canvas.getContext('2d');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#000000';
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;

            // 3. Draw each label at its world position, rotated in-place.
            const FONT_SIZE = 100;
            const LINE_H = 120;
            const PAD_X = 24;
            const PAD_Y = 20;

            labels.forEach(function(lbl) {
                const text = String(lbl.text || '');
                const lines = text.split('\n');
                const maxChars = lines.reduce(function(m, l) { return Math.max(m, l.length); }, 0);
                const vbW = Math.max(160, Math.round(maxChars * FONT_SIZE * 0.58) + PAD_X * 2);
                const vbH = lines.length * LINE_H + PAD_Y * 2;
                const widthMeters = 1500 * (lbl.scale || 1);

                // design unit → meter = widthMeters / vbW; meter → canvas px = pxPerMeter.
                const designToPx = (widthMeters / vbW) * pxPerMeter;

                const cx_m = (lbl.lng - minLng) * mPerDegLng;
                const cy_m = (maxLat - lbl.lat) * mPerDegLat;
                const cx_px = cx_m * pxPerMeter;
                const cy_px = cy_m * pxPerMeter;

                ctx.save();
                ctx.translate(cx_px, cy_px);
                if (lbl.rotation) ctx.rotate(lbl.rotation * Math.PI / 180);

                ctx.font = '700 ' + (FONT_SIZE * designToPx) + 'px sans-serif';
                ctx.lineWidth = FONT_SIZE * 0.22 * designToPx;

                for (let i = 0; i < lines.length; i++) {
                    const yDesign = (PAD_Y + LINE_H * (i + 0.82)) - vbH / 2;
                    const y = yDesign * designToPx;
                    ctx.strokeText(lines[i], 0, y);
                    ctx.fillText(lines[i], 0, y);
                }

                ctx.restore();
            });

            const dataUrl = canvas.toDataURL('image/png');
            const bounds = { north: maxLat, south: minLat, east: maxLng, west: minLng };
            return new google.maps.GroundOverlay(dataUrl, bounds, {
                clickable: false,
                opacity: 1
            });
        }

        // Bump when data/solapur_overlay.json changes — invalidates the localStorage cache.
        const SOLAPUR_OVERLAY_CACHE_KEY = 'solapur_overlay_v1';

        async function loadSolapurOverlayIfNeeded() {
            if (solapurOverlayLoadStarted || !map) return;
            solapurOverlayLoadStarted = true;
            try {
                let data = null;
                try {
                    const raw = localStorage.getItem(SOLAPUR_OVERLAY_CACHE_KEY);
                    if (raw) data = JSON.parse(raw);
                } catch (e) { /* ignore corrupt cache */ }
                if (!data) {
                    const resp = await fetch('data/solapur_overlay.json');
                    if (!resp.ok) throw new Error('HTTP ' + resp.status);
                    data = await resp.json();
                    try {
                        localStorage.setItem(SOLAPUR_OVERLAY_CACHE_KEY, JSON.stringify(data));
                    } catch (e) { /* quota */ }
                }

                // 1. Labels → ONE consolidated google.maps.GroundOverlay (all 26 villages
                //    pre-rendered into a single canvas — see buildSolapurLabelsConsolidatedOverlay
                //    above for why 26→1 is what makes Solapur zoom smooth).
                if ((data.labels || []).length) {
                    const ov = buildSolapurLabelsConsolidatedOverlay(data.labels);
                    if (ov) {
                        ov.setMap(map);
                        solapurLabelOverlays.push(ov);
                    }
                }

                // 2. TP Scheme boundaries → thin solid white polylines.
                // (Was: repeated SVG symbol "dash" icons at 16px repeat — Google Maps had
                // to reposition thousands of symbol instances every zoom frame, which was
                // the main cause of Solapur zoom lag.)
                (data.tpSchemeKml || []).forEach(function(kml) {
                    const path = _parseKmlPolyline(kml);
                    if (path.length < 2) return;
                    const pl = new google.maps.Polyline({
                        path: path,
                        strokeColor: '#FFFFFF',
                        strokeOpacity: 0.85,
                        strokeWeight: 2,
                        clickable: false,
                        zIndex: 20000,
                        map: map
                    });
                    solapurTpSchemeLines.push(pl);
                });

                solapurOverlayLoaded = true;
                updateSolapurLabelOpacity(map.getZoom());
            } catch (e) {
                console.warn('Solapur overlay load failed:', e);
                solapurOverlayLoadStarted = false; // allow a future retry
            }
        }

        function updateSolapurLabelOpacity(zoom) {
            if (!solapurOverlayLoaded) return;
            let opacity;
            if (zoom >= SOLAPUR_HIDE_ZOOM) {
                opacity = 0;
            } else if (zoom <= SOLAPUR_FADE_MIN_ZOOM) {
                opacity = 1;
            } else {
                // Quadratic ease-out: opacity = HIDE + (1 - HIDE) * (1 - t)^2
                // Steep slope near t=0 (z just past 12), flat slope near t=1 (z near 18).
                const t = (zoom - SOLAPUR_FADE_MIN_ZOOM) / (SOLAPUR_HIDE_ZOOM - SOLAPUR_FADE_MIN_ZOOM);
                const u = 1 - t;
                opacity = SOLAPUR_HIDE_OPACITY + (1 - SOLAPUR_HIDE_OPACITY) * u * u;
            }
            for (let i = 0; i < solapurLabelOverlays.length; i++) {
                solapurLabelOverlays[i].setOpacity(opacity);
            }
        }

        function maybeLoadSolapurOverlay() {
            if (!isVillageBoundaryEnabled) return;
            if (solapurOverlayLoadStarted || !map) return;
            const vp = map.getBounds();
            if (!vp) return;
            const sd = GEOJSON_DISTRICT_INDEX.find(function(d) { return d.file === 'solapur'; });
            if (!sd) return;
            const vpN = vp.getNorthEast().lat(), vpS = vp.getSouthWest().lat();
            const vpE = vp.getNorthEast().lng(), vpW = vp.getSouthWest().lng();
            if (sd.s <= vpN && sd.n >= vpS && sd.w <= vpE && sd.e >= vpW) {
                loadSolapurOverlayIfNeeded();
            }
        }

        // ---------- Viewport-based district loading ----------
        let _geojsonViewportDebounce = null;
        function loadGeoJsonForViewport() {
            if (!isVillageBoundaryEnabled) return;
            if (!map) return;
            if (!tilesInitiated) return; // Defer GeoJSON until tiles are initiated
            if (map.getZoom() < MIN_ZOOM_FOR_GEOJSON) {
                if (renderedDistricts.size > 0) _removeAllVillagePolylines();
                return;
            }
            clearTimeout(_geojsonViewportDebounce);
            _geojsonViewportDebounce = setTimeout(_doLoadGeoJsonForViewport, 150);
        }
        async function _doLoadGeoJsonForViewport() {
            if (!map) return;
            if (map.getZoom() < MIN_ZOOM_FOR_GEOJSON) return;
            // Defensive: cold-cache loads may not have GEOJSON_DISTRICT_INDEX
            // populated yet. Loader is idempotent, so this is a no-op once warm.
            if (GEOJSON_DISTRICT_INDEX.length === 0) await loadDistrictBboxIndex();
            const vp = map.getBounds();
            if (!vp) return;
            const vpN = vp.getNorthEast().lat(), vpS = vp.getSouthWest().lat();
            const vpE = vp.getNorthEast().lng(), vpW = vp.getSouthWest().lng();

            // 1. Find districts whose bounds intersect the viewport
            const visibleFiles = new Set();
            for (const d of GEOJSON_DISTRICT_INDEX) {
                if (d.s <= vpN && d.n >= vpS && d.w <= vpE && d.e >= vpW) {
                    visibleFiles.add(d.file);
                }
            }

            // 2. Remove districts no longer in viewport
            for (const [file, entry] of renderedDistricts) {
                if (!visibleFiles.has(file)) {
                    for (const arr of entry.polylineMap.values()) {
                        for (const pl of arr) pl.setMap(null);
                    }
                    renderedDistricts.delete(file);
                }
            }

            // 3. Download & render newly visible districts
            for (const file of visibleFiles) {
                if (renderedDistricts.has(file)) continue;
                const idx = GEOJSON_DISTRICT_INDEX.find(d => d.file === file);
                const name = idx ? idx.name : file;
                renderedDistricts.set(file, {
                    districtName: name, villages: [], colorIndex: 0,
                    polylineMap: new Map(), loading: true
                });
                _loadAndRenderDistrict(file, name);
            }
        }
        async function _loadAndRenderDistrict(file, districtName) {
            try {
                const villages = await loadDistrictGeoJson(file);
                // Assign color: check IDB for existing, else use next in sequence
                const distRec = await getDistrict(file);
                let colorIndex;
                if (distRec && typeof distRec.colorIndex === 'number') {
                    colorIndex = distRec.colorIndex;
                } else {
                    colorIndex = _nextDistrictColorIndex;
                    _nextDistrictColorIndex = (_nextDistrictColorIndex + 1) % GEOJSON_DISTRICT_COLORS.length;
                    // Persist colorIndex
                    if (distRec) {
                        distRec.colorIndex = colorIndex;
                        await putDistrict(distRec);
                    }
                }
                // Check if still in renderedDistricts (user may have panned away)
                const entry = renderedDistricts.get(file);
                if (!entry) return;
                entry.villages = villages;
                entry.colorIndex = colorIndex;
                entry.loading = false;
                updateVillagePolylines();
            } catch (e) {
                console.warn('[geojson] load failed for', file, '—', e.message);
                renderedDistricts.delete(file);
            }
        }

        // Get reference to Firebase database
        const database = firebase.database();

        // Debounce: wait 200ms after last viewport change (matches Android's 200ms debounce)
        let debounceTimeout = null;

        function debouncedLoadTiles() {
            if (debounceTimeout) clearTimeout(debounceTimeout);
            debounceTimeout = setTimeout(() => {
                loadTilesBasedOnViewport();
                debounceTimeout = null;
            }, 200);
        }

        // --- Web Worker: all polygon math runs off the main thread ---
        // Resolve the Flatbush URL relative to the document, then bake it into
        // the worker source as a JSON-escaped literal so importScripts inside
        // the blob worker can pull it from the page's origin. If Flatbush
        // fails to load (CSP, offline, etc.) the worker silently falls back
        // to a linear scan — same behavior as before Phase 1.
        const _flatbushUrlForWorker = new URL('AssetsGIS/flatbush.js', location.href).href;
        const workerCode = `
            try { importScripts(${JSON.stringify(_flatbushUrlForWorker)}); } catch (e) { /* fallback: linear scan */ }

            function pointInPolygon(point, polygon) {
                let inside = false;
                for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                    const xi = polygon[i].lng, yi = polygon[i].lat;
                    const xj = polygon[j].lng, yj = polygon[j].lat;
                    const intersect = ((yi > point.lat) !== (yj > point.lat)) &&
                        (point.lng < (xj - xi) * (point.lat - yi) / (yj - yi) + xi);
                    if (intersect) inside = !inside;
                }
                return inside;
            }

            function isAnyVertexInView(polygon, vp) {
                for (let i = 0; i < polygon.length; i++) {
                    const v = polygon[i];
                    if (v.lat >= vp.minLat && v.lat <= vp.maxLat &&
                        v.lng >= vp.minLng && v.lng <= vp.maxLng) return true;
                }
                return false;
            }

            function lineSegmentsIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
                if (Math.max(x1,x2) < Math.min(x3,x4) || Math.max(x3,x4) < Math.min(x1,x2) ||
                    Math.max(y1,y2) < Math.min(y3,y4) || Math.max(y3,y4) < Math.min(y1,y2)) return false;
                const det = (x2-x1)*(y4-y3) - (x4-x3)*(y2-y1);
                if (Math.abs(det) < 1e-10) return false;
                const t = ((x3-x1)*(y4-y3) - (x4-x3)*(y3-y1)) / det;
                // BUGFIX: the u numerator used (x2-x3) where Cramer's rule needs
                // (x3-x1). Wrong u => segments that genuinely cross were reported
                // as non-crossing ~13% of the time, so a polygon edge slicing the
                // viewport (or a tile) was missed. See _lineSegsIntersect below.
                const u = ((x3-x1)*(y2-y1) - (y3-y1)*(x2-x1)) / det;
                return t >= 0 && t <= 1 && u >= 0 && u <= 1;
            }

            function doesPolygonIntersectBounds(polygon, vp) {
                const bl = [
                    { x1:vp.minLat,y1:vp.minLng,x2:vp.maxLat,y2:vp.minLng },
                    { x1:vp.maxLat,y1:vp.minLng,x2:vp.maxLat,y2:vp.maxLng },
                    { x1:vp.maxLat,y1:vp.maxLng,x2:vp.minLat,y2:vp.maxLng },
                    { x1:vp.minLat,y1:vp.maxLng,x2:vp.minLat,y2:vp.minLng }
                ];
                for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                    const s = polygon[j], e = polygon[i];
                    const eMinLat = s.lat < e.lat ? s.lat : e.lat;
                    const eMaxLat = s.lat > e.lat ? s.lat : e.lat;
                    const eMinLng = s.lng < e.lng ? s.lng : e.lng;
                    const eMaxLng = s.lng > e.lng ? s.lng : e.lng;
                    if (eMinLat > vp.maxLat || eMaxLat < vp.minLat ||
                        eMinLng > vp.maxLng || eMaxLng < vp.minLng) continue;
                    for (const b of bl) {
                        if (lineSegmentsIntersect(s.lat,s.lng,e.lat,e.lng,b.x1,b.y1,b.x2,b.y2)) return true;
                    }
                }
                return pointInPolygon({lat:(vp.minLat+vp.maxLat)/2, lng:(vp.minLng+vp.maxLng)/2}, polygon);
            }

            function shouldLoadTile(layerDef, currentZoom, centerPoint, vp, zoomLimits) {
                const minZoom = layerDef.minZoom || zoomLimits[0];
                const maxZoom = layerDef.maxZoom || zoomLimits[1];
                if (currentZoom < minZoom || currentZoom > maxZoom) return false;
                const bbox = layerDef.bbox;
                if (bbox && (bbox.minLat > vp.maxLat || bbox.maxLat < vp.minLat ||
                    bbox.minLng > vp.maxLng || bbox.maxLng < vp.minLng)) return false;
                const polygon = layerDef.polygon;
                if (!polygon) return false;
                return pointInPolygon(centerPoint, polygon) ||
                    isAnyVertexInView(polygon, vp) ||
                    doesPolygonIntersectBounds(polygon, vp);
            }

            // Layer data is cached inside the worker to avoid structured-cloning
            // the full ~576 KB village polygon set on every 200 ms pan. Main thread
            // pushes data once via { kind:'loadLayer' } (and again if the backing
            // array reference changes — e.g. a cache-version refetch). Subsequent
            // 'compute' messages carry only viewport + active types.
            //
            // Phase 1: loadLayer may also carry a Flatbush index (indexBuffer +
            // indexIdxMap) — when present we use index.search to narrow the
            // compute loop from O(N) to O(log N + K). Absent index → linear scan.
            const layerCache = {};

            self.onmessage = function(e) {
                const msg = e.data;
                if (msg.kind === 'loadLayer') {
                    const cached = { data: msg.data, index: null, idxMap: null };
                    if (msg.indexBuffer && msg.indexIdxMap && typeof Flatbush !== 'undefined') {
                        try {
                            cached.index = Flatbush.from(msg.indexBuffer);
                            cached.idxMap = new Int32Array(msg.indexIdxMap);
                        } catch (err) { /* fallback to linear scan */ }
                    }
                    layerCache[msg.type] = cached;
                    return;
                }
                // kind: 'compute'
                const { generation, activeTypes, currentZoom, centerPoint, vp } = msg;
                const results = {};
                for (let k = 0; k < activeTypes.length; k++) {
                    const at = activeTypes[k];
                    const cached = layerCache[at.type];
                    if (!cached) continue;
                    const data = cached.data;
                    const decisions = new Array(data.length);
                    for (let i = 0; i < data.length; i++) decisions[i] = false;
                    if (cached.index) {
                        const hits = cached.index.search(vp.minLng, vp.minLat, vp.maxLng, vp.maxLat);
                        const map = cached.idxMap;
                        for (let h = 0; h < hits.length; h++) {
                            const i = map[hits[h]];
                            decisions[i] = shouldLoadTile(data[i], currentZoom, centerPoint, vp, at.zoomLimits);
                        }
                    } else {
                        for (let i = 0; i < data.length; i++) {
                            decisions[i] = shouldLoadTile(data[i], currentZoom, centerPoint, vp, at.zoomLimits);
                        }
                    }
                    results[at.type] = decisions;
                }
                self.postMessage({ generation, results });
            };
        `;
        const tileWorker = new Worker(URL.createObjectURL(new Blob([workerCode], { type: 'application/javascript' })));

        // Tracks which array reference has already been pushed to the worker's
        // layerCache. Identity comparison — a cache-version refetch assigns a
        // fresh array to dpLayerData/villageLayerData/oldDPLayerData, which
        // triggers an automatic resend on the next loadTilesBasedOnViewport.
        const _workerSentRefs = { dp: null, village: null, oldDP: null, dpFast: null };

        // Zoom limits per layer type
        const ZOOM_LIMITS = {
            dp: [MIN_ZOOM_FOR_DP, MAX_ZOOM_FOR_DP],
            village: [MIN_ZOOM_FOR_VILLAGEMAP, MAX_ZOOM_FOR_VILLAGEMAP],
            oldDP: [MIN_ZOOM_FOR_OLD_DP, MAX_ZOOM_FOR_OLD_DP],
            // dpFast draws the same records as dp, so it must obey the same range —
            // a different one would make the staged copy appear at zooms the real
            // layer never renders at, which would then blink out at the handover.
            dpFast: [MIN_ZOOM_FOR_DP, MAX_ZOOM_FOR_DP]
        };

        // Analytics: track how long each DP district has been continuously visible.
        // Emit `district_viewed` once per district per session after >=3s of continuous visibility.
        var _mmDistrictVisibleSince = {}; // id -> firstSeenTs
        var _mmDistrictReported = {};     // id -> true (once-per-session)
        function _mmTrackDistrictVisibility(decisions, layerData) {
            try {
                var now = Date.now();
                var seen = {};
                for (var i = 0; i < decisions.length; i++) {
                    if (decisions[i] && layerData[i]) {
                        var id = layerData[i].id;
                        seen[id] = true;
                        if (!_mmDistrictVisibleSince[id]) _mmDistrictVisibleSince[id] = now;
                        if (!_mmDistrictReported[id] && (now - _mmDistrictVisibleSince[id]) >= 3000) {
                            _mmDistrictReported[id] = true;
                            mmAnalytics.event('district_viewed', {
                                district_id: String(id).slice(0, 60),
                                pid: String(layerData[i].productPurchaseID || '').slice(0, 60)
                            });
                        }
                    }
                }
                // Reset visibility timer for districts that left viewport
                for (var k in _mmDistrictVisibleSince) {
                    if (!seen[k]) delete _mmDistrictVisibleSince[k];
                }
            } catch (e) {}
        }

        // Worker sends results back -- apply on main thread (fast: just show/hide overlays)
        tileWorker.onmessage = function(e) {
            const { generation, results } = e.data;

            // CANCEL stale results: if user has zoomed/panned since, discard
            if (generation !== currentGeneration) return;

            // `decisions` is indexed POSITIONALLY into the layer array, so a result
            // computed against a previous array is not merely stale — it addresses the
            // wrong records. The generation counter already covers pan/zoom, but a layer
            // array can also be REPLACED underneath an in-flight compute (a publish
            // refetch, or the staged fast-path handoff). A length mismatch is the cheap
            // structural proof that the two no longer correspond; drop the result and let
            // the next loadTilesBasedOnViewport() recompute against the current array.
            const fits = (arr, layer) => Array.isArray(arr) && arr.length === layer.length;

            // Analytics: track DP-district visibility (the primary product context)
            if (fits(results.dp, dpLayerData)) _mmTrackDistrictVisibility(results.dp, dpLayerData);

            // Apply decisions for each layer
            if (fits(results.dp, dpLayerData)) applyTileDecisions(results.dp, dpLayerData, dpTileStatus, dpOverlays, "dp");
            if (fits(results.village, villageLayerData)) {
                // Only load village tiles for purchased villages
                var filteredVillage = results.village.map(function(show, i) {
                    if (!show) return false;
                    var vName = villageLayerData[i] && villageLayerData[i].villageName;
                    return vName && hasVillagePurchase(vName);
                });
                applyTileDecisions(filteredVillage, villageLayerData, villageTileStatus, villageOverlays, "village");
            }
            if (fits(results.oldDP, oldDPLayerData)) applyTileDecisions(results.oldDP, oldDPLayerData, oldDPTileStatus, oldDPOverlays, "oldDP");
            // Staged fast path. Deliberately NOT passed to _mmTrackDistrictVisibility:
            // the same district is about to be drawn again by the real `dp` layer, and
            // counting both would double every district_viewed event.
            if (fits(results.dpFast, dpFastLayerData)) applyTileDecisions(results.dpFast, dpFastLayerData, dpFastTileStatus, dpFastOverlays, "dpFast");
        };

        function applyTileDecisions(decisions, layerData, tileStatus, overlayMap, layerType) {
            // Unload first (frees HTTP connections for new tiles)
            for (let i = 0; i < decisions.length; i++) {
                if (!decisions[i] && tileStatus[i]) {
                    unloadTileOverlay(layerData[i].id, overlayMap);
                    tileStatus[i] = false;
                }
            }
            // Then load
            for (let i = 0; i < decisions.length; i++) {
                if (decisions[i] && !tileStatus[i]) {
                    loadTileOverlay(layerData[i], layerType, overlayMap);
                    tileStatus[i] = true;
                }
            }
        }
        
        // Initialize the map when the Google Maps API is loaded
        function initMap() {
            var als = document.getElementById('app-loading-status');
            if (als) als.textContent = 'Initializing map...';
            updateStatus("Initializing map...");

            // Restore color counter from any previously-cached districts
            getAllDistricts().then(all => {
                if (all && all.length > 0) {
                    let maxIdx = -1;
                    for (const d of all) {
                        if (typeof d.colorIndex === 'number' && d.colorIndex > maxIdx) maxIdx = d.colorIndex;
                    }
                    if (maxIdx >= 0) _nextDistrictColorIndex = (maxIdx + 1) % GEOJSON_DISTRICT_COLORS.length;
                }
            }).catch(() => {});

            // URL parameter support for embedding and deep-linking
            const urlParams = new URLSearchParams(window.location.search);
            const paramLat = parseFloat(urlParams.get('lat'));
            const paramLng = parseFloat(urlParams.get('lng'));
            const paramZoom = parseInt(urlParams.get('zoom'), 10);

            // Last-position memory: restore center + zoom from the previous session.
            // URL params win over this (explicit deep-link), which in turn wins over the
            // hardcoded Mumbai default.
            const LAST_MAP_POS_KEY = 'mm_lastMapPosition_v1';
            let savedLat = NaN, savedLng = NaN, savedZoom = NaN;
            try {
                const raw = localStorage.getItem(LAST_MAP_POS_KEY);
                if (raw) {
                    const p = JSON.parse(raw);
                    if (p && typeof p.lat === 'number' && typeof p.lng === 'number' && typeof p.zoom === 'number'
                        && p.lat >= -90 && p.lat <= 90
                        && p.lng >= -180 && p.lng <= 180
                        && p.zoom >= 0 && p.zoom <= 24) {
                        savedLat = p.lat; savedLng = p.lng; savedZoom = p.zoom;
                    }
                }
            } catch (e) { /* localStorage unavailable or JSON parse failed — fall through */ }

            // Demo mode ignores the saved/param camera entirely — the whole page
            // is one region, so restoring a previous position elsewhere would open
            // on empty space inside the lock.
            const initLat = isDemoMode ? DEMO_VIEW.lat : (!isNaN(paramLat) ? paramLat : (!isNaN(savedLat) ? savedLat : 18.93742));
            const initLng = isDemoMode ? DEMO_VIEW.lng : (!isNaN(paramLng) ? paramLng : (!isNaN(savedLng) ? savedLng : 72.82810));
            const initZoom = isDemoMode ? DEMO_VIEW.zoom : (!isNaN(paramZoom) ? paramZoom : (!isNaN(savedZoom) ? savedZoom : 13));

            if (isEmbedMode) {
                document.body.classList.add('embed-mode');
            }

            // TODO: Migrate google.maps.Marker → AdvancedMarkerElement when Google fixes Vector+HYBRID CORS issue.
            // As of 2026-04, Vector maps + HYBRID mapType causes 403 CORS errors on satellite tiles (webgl.js).
            // Map ID: '205cba59b6ab439c17e54bd1' (created in Cloud Console, ready to use)
            // Migration checklist:
            //   1. Add mapId to Map constructor, add 'marker' to libraries, set isFractionalZoomEnabled:false
            //   2. Replace all new google.maps.Marker(...) with new google.maps.marker.AdvancedMarkerElement(...)
            //   3. icon → content (DOM element), draggable → gmpDraggable, addListener → addEventListener(gmp-*)
            //   4. .setPosition() → .position=, .getPosition() → .position, .setMap(null) → .map=null
            //   5. .setIcon() → .content=, getVillageMarkerIcon must return DOM element not {url,scaledSize,anchor}
            //   6. Test: satellite tiles load without CORS errors, all markers render, drag/click events work
            map = new google.maps.Map(document.getElementById('map'), {
                center: { lat: initLat, lng: initLng },
                zoom: initZoom,
                mapTypeId: google.maps.MapTypeId.HYBRID,
                streetViewControl: false,
                mapTypeControl: false,
                zoomControl: !isEmbedMode,
                zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_CENTER },
                fullscreenControl: false,
                gestureHandling: isEmbedMode ? 'none' : 'greedy',
                // Suppress Google's POI hit-testing and icon rendering — we don't use
                // place clicks, and it's a documented pan-jank source on low-end Android.
                clickableIcons: false,
                maxZoom: MAX_FREE_ZOOM
            });
            // The splash lifts on this (see _liftSplash). It is one-shot and fires only
            // once, so record it: tiles may be unlocked before OR after the basemap draws.
            google.maps.event.addListenerOnce(map, 'tilesloaded', function() {
                _basemapDrawn = true;
                if (cfCookiesReady) _liftSplash();
            });

            if (isDemoMode) _demoInitMap();

            // Safety: if tiles haven't initiated after 15s, unblock GeoJSON anyway
            setTimeout(function() {
                if (!tilesInitiated) {
                    tilesInitiated = true;
                    loadGeoJsonForViewport();
                }
            }, 15000);

            // Replace native right-click menu on map with a custom "Copy coordinates" menu.
            // Also closes the right-click -> Save image as... path for tile imagery.
            (function setupMapContextMenu() {
                var menuEl   = document.getElementById('map-ctx-menu');
                var coordEl  = document.getElementById('map-ctx-menu-coord');
                var copyBtn  = document.getElementById('map-ctx-menu-copy');
                var shareBtn = document.getElementById('map-ctx-menu-share');
                var currentCoord = '';
                var currentLat = 0, currentLng = 0;

                function hideMenu() { menuEl.classList.remove('visible'); }
                function showMenuAt(clientX, clientY, latLng) {
                    currentLat = latLng.lat();
                    currentLng = latLng.lng();
                    currentCoord = currentLat.toFixed(5) + ', ' + currentLng.toFixed(5);
                    coordEl.textContent = currentCoord;
                    // Clamp to viewport so the menu is never clipped off-screen.
                    menuEl.style.left = Math.min(clientX, window.innerWidth  - 220) + 'px';
                    menuEl.style.top  = Math.min(clientY, window.innerHeight - 120) + 'px';
                    menuEl.classList.add('visible');
                }

                // Google Maps 'contextmenu' event gives us latLng + the underlying DOM event.
                map.addListener('contextmenu', function(e) {
                    if (e.domEvent) e.domEvent.preventDefault();
                    showMenuAt(e.domEvent.clientX, e.domEvent.clientY, e.latLng);
                });

                // Copy to clipboard. navigator.clipboard requires https or localhost.
                copyBtn.addEventListener('click', function() {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(currentCoord).catch(function(){});
                    } else {
                        // Fallback for older browsers / non-secure contexts.
                        var ta = document.createElement('textarea');
                        ta.value = currentCoord;
                        document.body.appendChild(ta);
                        ta.select();
                        try { document.execCommand('copy'); } catch (err) {}
                        document.body.removeChild(ta);
                    }
                    hideMenu();
                });

                // Share location — opens OS-native share sheet on Android/iOS/Windows where
                // supported (navigator.share), falls back to clipboard + toast otherwise.
                // URL format is the same one maps.html already parses on load
                // (?lat=X&lng=Y&zoom=Z), so the recipient opens straight to this spot.
                function showShareToast(text) {
                    var toast = document.getElementById('unlock-toast');
                    var toastText = document.getElementById('unlock-toast-text');
                    if (!toast || !toastText) return;
                    toastText.textContent = text;
                    toast.classList.add('show');
                    setTimeout(function(){ toast.classList.remove('show'); }, 2400);
                }
                function buildShareUrl() {
                    var zoom = (typeof map !== 'undefined' && map.getZoom) ? map.getZoom() : 15;
                    var base = window.location.origin + window.location.pathname;
                    return base + '?lat=' + currentLat.toFixed(6) + '&lng=' + currentLng.toFixed(6) + '&zoom=' + zoom;
                }
                shareBtn.addEventListener('click', function() {
                    hideMenu();
                    var url = buildShareUrl();
                    var shareData = {
                        title: 'MapMagician — shared location',
                        text: 'Location on MapMagician: ' + currentCoord,
                        url: url
                    };
                    if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
                        navigator.share(shareData).catch(function(){ /* user cancelled or share failed */ });
                    } else if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(url).then(function(){
                            showShareToast('Link copied to clipboard');
                        }).catch(function(){
                            showShareToast('Copy failed');
                        });
                    } else {
                        var ta = document.createElement('textarea');
                        ta.value = url;
                        document.body.appendChild(ta);
                        ta.select();
                        try {
                            document.execCommand('copy');
                            showShareToast('Link copied to clipboard');
                        } catch (err) {
                            showShareToast('Unable to copy');
                        }
                        document.body.removeChild(ta);
                    }
                });

                // Dismiss menu on any outside click or Escape.
                document.addEventListener('click', function(e) {
                    if (!menuEl.contains(e.target)) hideMenu();
                });
                document.addEventListener('keydown', function(e) {
                    if (e.key === 'Escape') hideMenu();
                });
                map.addListener('dragstart', hideMenu);
                map.addListener('zoom_changed', hideMenu);
            })();

            // Suppress native context menu on the magnifier loupe (transient, no custom menu needed).
            var magEl = document.getElementById('magnifier-map');
            if (magEl) magEl.addEventListener('contextmenu', function(e) { e.preventDefault(); });

            // Block drag-to-desktop on tile images in both containers.
            ['map', 'magnifier-map'].forEach(function(id) {
                var el = document.getElementById(id);
                if (el) el.addEventListener('dragstart', function(e) { e.preventDefault(); });
            });

            // Block Ctrl+S / Cmd+S keystroke. Does NOT block File menu -> Save As.
            window.addEventListener('keydown', function(e) {
                if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            }, true);

            // Global contextmenu block: suppresses native browser menu ("Save Page As...",
            // "Save Image As...") on every element. Text inputs are whitelisted so users
            // can still right-click paste. The map has its own custom "Copy coordinates"
            // menu handled via map.addListener('contextmenu') above.
            document.addEventListener('contextmenu', function(e) {
                var t = e.target;
                if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
                    return; // allow native menu on editable fields
                }
                e.preventDefault();
            });

            // Places Autocomplete (New API)
            // Google Places — new API (Place class)

            // Analytics: map_ready (first idle) + debounced map_pan on subsequent idles
            var _mmMapReady = false;
            var _mmLastCenter = null;
            var _mmLastZoom = null;
            var _mmPanDebounce = null;
            function _mmDistanceKm(a, b) {
                if (!a || !b) return 0;
                var R = 6371;
                var dLat = (b.lat - a.lat) * Math.PI / 180;
                var dLng = (b.lng - a.lng) * Math.PI / 180;
                var s1 = Math.sin(dLat/2), s2 = Math.sin(dLng/2);
                var h = s1*s1 + Math.cos(a.lat*Math.PI/180) * Math.cos(b.lat*Math.PI/180) * s2*s2;
                return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
            }
            // Single debounced handler for all viewport changes
            map.addListener('idle', function() {
                const z = map.getZoom();
                const c = map.getCenter();
                document.getElementById('zoom-level').textContent = `Z=${z}`;
                document.getElementById('center-coord').textContent =
                    `${c.lat().toFixed(5)}, ${c.lng().toFixed(5)}`;
                // Analytics: map_ready (once) + throttled map_pan (2s debounce)
                try {
                    if (!_mmMapReady) {
                        _mmMapReady = true;
                        mmAnalytics.event('map_ready', { zoom: z });
                        // Set initial state for village boundary toggle
                        var _vbCheckbox = document.getElementById('village-boundary-layer');
                        if (_vbCheckbox) _vbCheckbox.checked = isVillageBoundaryEnabled;
                    }
                    var curr = { lat: c.lat(), lng: c.lng() };
                    var prev = _mmLastCenter;
                    _mmLastCenter = curr;
                    if (_mmPanDebounce) clearTimeout(_mmPanDebounce);
                    _mmPanDebounce = setTimeout(function() {
                        var dist = _mmDistanceKm(prev, curr);
                        if (dist > 0.05) {
                            mmAnalytics.event('map_pan', {
                                distance_km: Math.round(dist * 100) / 100,
                                zoom: z,
                                lat: Math.round(curr.lat * 1000) / 1000,
                                lng: Math.round(curr.lng * 1000) / 1000
                            });
                        }
                    }, 2000);
                } catch (e) {}
                debouncedLoadTiles();
                // Pull in any region the new viewport needs but hasn't got yet, and
                // re-render as soon as it lands (no second pan required). No-op once
                // the monolith has arrived.
                try { _fastEnsureViewportChunks(); } catch (e) {}
                // Tell the user a blank area is still downloading, not uncovered.
                _maybeToastRegionLoading(z);
                // Update region subscription status in bottom bar
                updateRegionStatus();
                // Show/hide old maps button based on current region
                updateOldMapsButtonVisibility();
                // Keep an open legend panel in sync with the region under the centre
                updateLegendPanel();
                // Warn user when current zoom exceeds the maxZoom of every active overlay covering the center
                checkOverlayZoomLimit(z, c);
                // PERF (perf #2 of next round): updateVillagePolylines() removed
                // from the per-idle path. Google Maps already calls
                // VillageBoundaryOverlay.draw() automatically on every viewport
                // change, and the function's only effect was to call
                // requestRedraw() — which manually re-fires the same draw().
                // We were drawing the canvas TWICE per pan. The function still
                // exists and is still called from _loadAndRenderDistrict.then
                // when new district data lands (where Google Maps wouldn't know
                // to redraw on its own).
                // Primary geojson loader: geocode current center → fetch district zip
                loadGeoJsonForViewport();
                // Show/hide village markers based on zoom
                updateVillageMarkerVisibility();
                // Lazy-load Solapur decorative overlay when its bounds come into view
                maybeLoadSolapurOverlay();
                // Keep Solapur label opacity in sync with current zoom
                updateSolapurLabelOpacity(z);
                // Show/hide village boundary toggle based on district availability
                var _vbToggle = document.getElementById('village-boundary-toggle');
                if (_vbToggle) {
                    var _hasGeoJson = false;
                    var _vp = map.getBounds();
                    if (_vp && z >= MIN_ZOOM_FOR_GEOJSON) {
                        var _vpN = _vp.getNorthEast().lat(), _vpS = _vp.getSouthWest().lat();
                        var _vpE = _vp.getNorthEast().lng(), _vpW = _vp.getSouthWest().lng();
                        for (var _di = 0; _di < GEOJSON_DISTRICT_INDEX.length; _di++) {
                            var _dd = GEOJSON_DISTRICT_INDEX[_di];
                            if (_dd.s <= _vpN && _dd.n >= _vpS && _dd.w <= _vpE && _dd.e >= _vpW) {
                                _hasGeoJson = true; break;
                            }
                        }
                    }
                    _vbToggle.style.display = _hasGeoJson ? '' : 'none';
                }
                // Persist last map position so the next visit opens at the same spot
                try {
                    localStorage.setItem(LAST_MAP_POS_KEY, JSON.stringify({
                        lat: c.lat(), lng: c.lng(), zoom: z
                    }));
                } catch (e) { /* quota exceeded / storage disabled — ignore */ }
            });
            map.addListener('bounds_changed', debouncedLoadTiles);

            // --- Hover region-name tooltip (desktop only) ---
            // At every zoom level, hovering a DP region shows a
            // cursor-following tooltip with the region name (no map highlight):
            // green for purchased, orange with a lock for unpurchased. Isolated from
            // the center-based paywall: writes only the _hover* vars below, never
            // sticky/district-cache state. mousemove never fires on touch, so mobile
            // is unaffected.
            let _hoverTooltipEl = null, _lastHoverPid = null;
            let _hoverRaf = 0, _hoverPendingEvt = null;
            // Last cursor screen position + over-map flag, so we can re-detect the
            // region under a stationary cursor while the map glides after a fling.
            let _lastClientX = 0, _lastClientY = 0, _cursorOverMap = false;
            let _hoverProjOverlay = null, _hoverRefreshRaf = 0;

            // True only for a real pointing device. Touch screens and emulated mobile
            // viewports report `(hover: none)`, and a cursor-following tooltip with no
            // cursor has nowhere to go — see _showHoverTooltip.
            function _hoverCapable() {
                try {
                    return !(window.matchMedia && window.matchMedia('(hover: none)').matches);
                } catch (e) { return true; }
            }
            function _ensureHoverTooltip() {
                if (_hoverTooltipEl) return _hoverTooltipEl;
                _hoverTooltipEl = document.createElement('div');
                _hoverTooltipEl.className = 'dp-hover-tooltip';
                document.body.appendChild(_hoverTooltipEl);
                return _hoverTooltipEl;
            }
            function _clearHover() {
                if (_hoverTooltipEl) _hoverTooltipEl.style.display = 'none';
                _lastHoverPid = null;
                _cursorFocusPid = null; // cursor is over no DP region / left the map
            }
            function _positionHoverTooltip(cx, cy) {
                const el = _ensureHoverTooltip();
                let x = cx + 14, y = cy + 16;
                const w = el.offsetWidth || 160, h = el.offsetHeight || 28;
                if (x + w > window.innerWidth)  x = cx - w - 14;
                if (y + h > window.innerHeight) y = cy - h - 16;
                el.style.left = x + 'px';
                el.style.top = y + 'px';
            }
            function _processHoverMove() {
                _hoverRaf = 0;
                const e = _hoverPendingEvt; _hoverPendingEvt = null;
                if (!e || !map) return;
                if (!e.latLng) { _clearHover(); return; }
                const point = { lat: e.latLng.lat(), lng: e.latLng.lng() };
                // Keep the zoom ceiling on the sheet under the CURSOR, before any gesture
                // starts — a wheel-zoom zooms toward the cursor, so that is the point that
                // decides the ceiling. setMapMaxZoom re-reads this on every later call.
                _lastCursorPoint = point;
                if (!zoomBypassActive && !mapInteractionDisabled) _applyTileZoomCap(point);
                const hit = findDpEntryAtPoint(point);
                if (!hit) { _clearHover(); return; }
                const pid = hit.district.productPurchaseID;
                _cursorFocusPid = pid; // keep the zoom-ceiling logic in sync with the cursor
                if (pid !== _lastHoverPid) _showHoverTooltip(hit.district, pid);
                if (e.domEvent) _positionHoverTooltip(e.domEvent.clientX, e.domEvent.clientY);
            }
            // Set the tooltip text + colour for a region (text/colour change only on
            // region transition, guarded by the pid check at each call site).
            function _showHoverTooltip(district, pid) {
                _lastHoverPid = pid;
                // 🛑 Touch devices have no cursor, so a "cursor-following" tooltip has
                // nothing to follow: it was rendering at the CSS default left:0/top:0,
                // i.e. pinned to the top-left corner over the search box, showing the
                // region name a second time (the bottom bar already names it). Emulated
                // mobile viewports hit this too. Desktop pointers are unaffected.
                if (!_hoverCapable()) return;
                const purchased = hasPurchase(pid);
                const name = district.districtName || '';
                const tip = _ensureHoverTooltip();
                tip.textContent = purchased ? name : ('🔒 ' + name); // 🔒 for locked
                tip.classList.toggle('purchased', purchased);
                tip.classList.toggle('locked', !purchased);
                tip.style.display = 'block';
            }
            // A bare OverlayView solely to expose the MapCanvasProjection, so we can
            // convert the last cursor pixel back to a lat/lng without a mouse move.
            function _ensureProjOverlay() {
                if (_hoverProjOverlay) return _hoverProjOverlay;
                _hoverProjOverlay = new google.maps.OverlayView();
                _hoverProjOverlay.onAdd = function() {};
                _hoverProjOverlay.draw = function() {};
                _hoverProjOverlay.onRemove = function() {};
                _hoverProjOverlay.setMap(map);
                return _hoverProjOverlay;
            }
            // Re-detect the region under the (possibly stationary) cursor. Drives the
            // post-fling update: as the map glides/settles, the geo-point under the
            // fixed cursor pixel changes, so we reproject and refresh the label.
            function _refreshHoverAtCursor() {
                _hoverRefreshRaf = 0;
                if (!_cursorOverMap || !map) return;
                const proj = _ensureProjOverlay().getProjection();
                if (!proj) return;
                const rect = map.getDiv().getBoundingClientRect();
                const ll = proj.fromContainerPixelToLatLng(
                    new google.maps.Point(_lastClientX - rect.left, _lastClientY - rect.top));
                if (!ll) return;
                const hit = findDpEntryAtPoint({ lat: ll.lat(), lng: ll.lng() });
                if (!hit) { _clearHover(); return; }
                const pid = hit.district.productPurchaseID;
                _cursorFocusPid = pid; // keep the zoom-ceiling logic in sync with the cursor
                if (pid !== _lastHoverPid) _showHoverTooltip(hit.district, pid);
                // This path has no mouse event, so nothing else would ever place the
                // element: shown straight from its CSS default it lands at left:0/top:0,
                // the top-left corner. Position it at the last known cursor pixel.
                _positionHoverTooltip(_lastClientX, _lastClientY);
            }
            // The zoom-focus point: where a wheel / double-click zoom is anchored. Google
            // pins scroll & dblclick zoom under the cursor, so the live cursor latLng IS the
            // focus. Returns {lat,lng} when the cursor is reliably over the map, else null —
            // mobile pinch (no cursor) and +/- buttons / programmatic zoom are center-anchored,
            // so the paywall falls back to map.getCenter() in that case. Reuses the same
            // cursor pixel (_lastClientX/Y) + projection overlay the hover tooltip uses, so the
            // paywall judges the exact region the hover label is already naming under the cursor.
            function getZoomFocusPoint() {
                if (!_cursorOverMap || !map) return null;
                const proj = _ensureProjOverlay().getProjection();
                if (!proj) return null;
                const rect = map.getDiv().getBoundingClientRect();
                const x = _lastClientX - rect.left, y = _lastClientY - rect.top;
                if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null; // stale / off-map
                const ll = proj.fromContainerPixelToLatLng(new google.maps.Point(x, y));
                return ll ? { lat: ll.lat(), lng: ll.lng() } : null;
            }
            // Paywall region detection that honours the zoom-FOCUS point (the cursor) rather
            // than the map center. Google anchors scroll-wheel / double-click zoom under the
            // cursor, so a zoom into a screen corner drifts the center onto a NEIGHBOURING
            // district — the old center-based lookup then charged for the wrong region (zoom
            // into Thane, asked to pay for Mira-Bhayandar). Detecting at the focus point judges
            // the region the user actually zoomed INTO and also removes the boundary flicker
            // (a symptom of that same center drift). Falls back to the center-based,
            // sticky-stabilised path when there is no reliable focus point — mobile pinch (no
            // cursor) and +/- buttons / programmatic zoom are center-anchored anyway. Lives in
            // this (hover) scope so it can reach getZoomFocusPoint; findDpEntryAtPoint,
            // findDistrictAtCenterCached and stickyTile/stickyDistrict are visible from the
            // enclosing scope.
            function findDistrictAtFocusOrCenter() {
                const fp = getZoomFocusPoint();
                if (fp) {
                    const hit = findDpEntryAtPoint(fp);
                    if (hit) {
                        // Keep sticky aligned with the focus result so the region-mismatch
                        // dialog, bottom-bar status and the post-unlock reset all agree.
                        stickyTile = hit.entry;
                        stickyDistrict = hit.district;
                        return hit.district;
                    }
                    // Focus hit no DP polygon (cursor over a gap/sea): fall through to center
                    // so we don't spuriously flash "No Data" — that's data-vs-nodata, not the
                    // owned-vs-unpurchased boundary the strict focus policy governs.
                }
                return findDistrictAtCenterCached();
            }
            function _scheduleHoverRefresh() {
                if (!_hoverRefreshRaf) _hoverRefreshRaf = requestAnimationFrame(_refreshHoverAtCursor);
            }
            map.addListener('mousemove', function(e) {
                // Tooltip follows every raw move (cheap); region recompute is rAF-throttled.
                if (_lastHoverPid && e.domEvent) _positionHoverTooltip(e.domEvent.clientX, e.domEvent.clientY);
                _hoverPendingEvt = e;
                if (!_hoverRaf) _hoverRaf = requestAnimationFrame(_processHoverMove);
            });
            // Google Maps' 'mousemove' stops firing during a drag-pan, which would
            // freeze the tooltip in place. The raw DOM mousemove still fires; the
            // grabbed geo-point is pinned under the cursor while panning, so the
            // region name stays valid and we only need to keep repositioning.
            map.getDiv().addEventListener('mousemove', function(e) {
                _lastClientX = e.clientX; _lastClientY = e.clientY; _cursorOverMap = true;
                if (_lastHoverPid) _positionHoverTooltip(e.clientX, e.clientY);
            });
            map.getDiv().addEventListener('mouseleave', function() {
                _cursorOverMap = false;
                _clearHover();
            });
            // Wheel pre-unlock — breaks the maxZoom deadlock. When the crosshair is on an
            // unowned region the center-based logic clamps maxZoom to MAX_FREE_ZOOM, which
            // then blocks ALL zoom-in past 14 — even into a region the user owns sitting in
            // a screen corner. Google anchors wheel zoom under the cursor, so if the user is
            // scrolling to zoom IN over a region they own, lift the ceiling FIRST (capture
            // phase, before Google reads maxZoom for this tick) so the owned-region zoom can
            // proceed. Premium tiles stay gated at the CloudFront edge, so this leaks nothing.
            map.getDiv().addEventListener('wheel', function(e) {
                if (e.deltaY >= 0) return;                          // zoom-IN only
                if (mapInteractionDisabled || zoomBypassActive) return;
                if (!map || map.getZoom() < MAX_FREE_ZOOM) return;  // below the gate, already free
                // The wheel event's own client coords are the freshest zoom anchor.
                _lastClientX = e.clientX; _lastClientY = e.clientY; _cursorOverMap = true;
                const focus = getZoomFocusPoint();
                if (!focus) return;
                const hit = findDpEntryAtPoint(focus);
                if (hit && hasPurchase(hit.district.productPurchaseID)) {
                    _cursorFocusPid = hit.district.productPurchaseID;
                    setMapMaxZoom(21);                              // let the owned-region zoom through
                }
            }, { passive: true, capture: true });
            // After a fling the map keeps gliding while the cursor sits still, so no
            // mousemove fires; re-detect the region under the cursor as the camera
            // moves (rAF-throttled) and once it settles.
            map.addListener('bounds_changed', _scheduleHoverRefresh);
            map.addListener('idle', _refreshHoverAtCursor);
            // Warm up the projection overlay now so it's ready before the first fling.
            _ensureProjOverlay();

            // Region detection on camera move (throttled 300ms, like Android)
            let lastRegionCheckTime = 0;
            map.addListener('center_changed', function() {
                const now = Date.now();
                if (now - lastRegionCheckTime < 300) return;
                lastRegionCheckTime = now;
                checkRegionOnMove();
            });

            // Analytics: map_zoom — debounced 1.5s so rapid scroll-wheel zoom fires once
            var _mmZoomDebounce = null;
            map.addListener('zoom_changed', function() {
                try {
                    var zNow = map.getZoom();
                    if (_mmZoomDebounce) clearTimeout(_mmZoomDebounce);
                    _mmZoomDebounce = setTimeout(function() {
                        var prev = _mmLastZoom;
                        _mmLastZoom = zNow;
                        mmAnalytics.event('map_zoom', {
                            from: prev || 0,
                            to: zNow,
                            bucket: zNow > 14 ? 'premium' : 'free'
                        });
                    }, 1500);
                } catch (e) {}
            });
            // Zoomed-out overview (201): fetched the first time the view drops below the
            // plans' own minimum zoom — including a saved/deep-link zoom below it.
            map.addListener('zoom_changed', _overviewMaybeLoad);
            _overviewMaybeLoad();
            // Show purchase dialog when user hits zoom 14 in unpurchased region, hide when they zoom out
            map.addListener('zoom_changed', function() {
                // Fade Solapur decorative labels smoothly as the zoom changes
                updateSolapurLabelOpacity(map.getZoom());
                if (zoomBypassActive || mapInteractionDisabled) return;
                // Don't make any access decision until layer data is loaded —
                // otherwise a cold reload at a saved premium zoom flashes the
                // "No Map Data Available" dialog while MahaGIS.json is still landing.
                // If the monolith is still being deferred behind the fast path, the user
                // reaching for zoom is exactly the signal to stop deferring: entitlement
                // cannot be judged without it, and a paying customer must never sit at
                // the free ceiling waiting on an optimisation.
                if (!dpDataLoaded) _startDpMonolith('zoom-intent');
                if (!dpDataLoaded || !villageDataLoaded) return;
                const z = map.getZoom();
                const overlay = document.getElementById('zoom-restrict-overlay');
                const district = findDistrictAtFocusOrCenter();

                if (isDemoMode && z >= MAX_FREE_ZOOM && !district) {
                    // Demo mode has exactly ONE region by construction and the camera is
                    // already pan-locked to its bbox — so "no district here" can only mean
                    // a corner of that bbox falling outside the plan's own (irregular)
                    // polygon. A modal there is pure noise: the visitor has done nothing
                    // wrong and there is no other region for them to browse to. Let them
                    // zoom and see empty basemap, which is the honest answer.
                    setMapMaxZoom(18);
                    return;
                }

                if (z >= MAX_FREE_ZOOM && !district) {
                    // Check if we're in a village area — allow zoom for village purchase via markers
                    var villageHere = findVillageAtCenterCached();
                    if (villageHere) {
                        // In village area — unlock zoom so user can see markers and purchase.
                        // Uniform 21 ceiling (same as purchased-region paths) so each plan can be
                        // zoomed to its own DB MaxZoom; per-link tile gating in CanvasMapType.getTile
                        // stops actual tile fetches above each sheet's max (Solapur central → 19).
                        setMapMaxZoom(21);
                        return;
                    }
                    // At zoom limit but no tile data here — lock zoom and show "no data" message
                    setMapMaxZoom(MAX_FREE_ZOOM);
                    dialogTriggeredByRegionEntry = true;
                    showNoDataDialog();
                } else if (z >= MAX_FREE_ZOOM && district && !hasPurchase(district.productPurchaseID)) {
                    // Clamp zoom so the in-flight wheel/pinch animation stops cleanly at 14.
                    setMapMaxZoom(MAX_FREE_ZOOM);
                    dialogTriggeredByRegionEntry = true;

                    // Defer the dialog until the camera animation settles at 14. zoom_changed
                    // fires on the input tick with the target zoom, but the visual animation
                    // takes another ~150–300 ms — showing the dialog now would catch the map
                    // mid-flight and make it look like the paywall appeared at zoom 13.
                    // Guarded so only one idle listener is queued per gesture, not per tick.
                    if (!_pendingLockedIdle) {
                        _pendingLockedIdle = true;
                        google.maps.event.addListenerOnce(map, 'idle', function() {
                            _pendingLockedIdle = false;
                            if (map.getZoom() < MAX_FREE_ZOOM) return;
                            var stillLocked = findDistrictAtFocusOrCenter();
                            if (!stillLocked) return;
                            if (hasPurchase(stillLocked.productPurchaseID)) return;
                            var pid = stillLocked.productPurchaseID;

                            // Show the paywall IMMEDIATELY — no network wait, so it never feels
                            // laggy. If the user owns a confused-partner region (owns Pune, zooming
                            // into PMRDA), clear up the confusion first, then the paywall.
                            var owned = ownedConfusionPartner(pid);
                            if (owned) {
                                showRegionMismatchDialog(stillLocked, owned);
                            } else {
                                showZoomRestrictionDialog(stillLocked);
                            }

                            // Then re-check Firebase fresh in the BACKGROUND and auto-dismiss the
                            // paywall if the user actually owns this region. The local hasPurchase()
                            // cache can lag a just-completed purchase (the server getPurchaseStatus
                            // that fills it races RTDB replication on its own backend connection), so
                            // confirm against Firebase directly — a client read is fresher than the
                            // server function. This only ever ADDS an unlock; a genuine non-owner
                            // keeps the paywall, so it can never wrongly grant access.
                            //
                            // READS KEPT MINIMAL — at most one check per 2s per region (debounced),
                            // and none at all for an owner whose cache is already synced (returned
                            // above). Each check reads only this user's own nodes for this one pid.
                            var nowMs = Date.now();
                            if (pid === _lastFirebaseCheckPid && nowMs - _lastFirebaseCheckTime <= 2000) return;
                            _lastFirebaseCheckPid = pid;
                            _lastFirebaseCheckTime = nowMs;
                            // skipBackgroundSync=true: this is the lag-rescue path, so don't let the
                            // redundant server re-fetch re-clamp zoom right after we unlock.
                            checkFirebasePurchaseEntry(pid, true).then(function(ownedFresh) {
                                if (!ownedFresh) return;                     // genuinely not owned — paywall stays
                                if (map.getZoom() < MAX_FREE_ZOOM) return;  // user zoomed out meanwhile
                                var ov = document.getElementById('zoom-restrict-overlay');
                                if (ov && ov.classList.contains('open')) {
                                    ov.classList.remove('open');
                                    enableMapInteraction();
                                }
                                setMapMaxZoom(21);
                                showUnlockToast(stillLocked.districtName);
                                lastCheckedRegionId = null;
                                stickyTile = null;
                                stickyDistrict = null;
                                checkRegionOnMove();
                            }).catch(function() { /* network failed — paywall stays, the correct default */ });
                        });
                    }
                } else if (z < MAX_FREE_ZOOM && overlay.classList.contains('open')) {
                    // Zoomed out — auto-dismiss dialog
                    overlay.classList.remove('open');
                    enableMapInteraction();
                } else if (z < MAX_FREE_ZOOM) {
                    // Zoomed out — also dismiss the region-mismatch clearance dialog if open
                    var mmOverlay = document.getElementById('region-mismatch-overlay');
                    if (mmOverlay && mmOverlay.classList.contains('open')) {
                        mmOverlay.classList.remove('open');
                        enableMapInteraction();
                    }
                }
            });

            // ----- Zoom-exceeds-overlay-max warning toast -----
            // Fires when user's zoom is higher than the maxZoom of every overlay covering the map center.
            // Suppressed while user stays at/above the same threshold; re-fires on new threshold or when they re-exceed.
            let _lastZoomToastMax = null;
            let _zoomToastTimer = null;
            function showZoomMaxToast(currentZoom, overlayMax) {
                const toast = document.getElementById('zoom-info-toast');
                const text = document.getElementById('zoom-info-toast-text');
                if (!toast || !text) return;
                text.textContent = 'No data available at zoom ' + currentZoom + ' — max zoom here is ' + overlayMax;
                toast.classList.add('show');
                clearTimeout(_zoomToastTimer);
                _zoomToastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
            }
            // Deepest tile zoom that actually EXISTS at a point, across every visible layer.
            // -1 when no layer covers it. For a merged district this reports the SHEET under
            // the point (see _checkLayerEntryAtPoint), never the district-wide maximum —
            // districtsolapur merges to 20 because of one Mangalwedha sheet.
            function _tileMaxZoomAtPoint(point) {
                let best = -1;
                const sources = [];
                if (isDPLayerVisible && !isShowingOldMaps && typeof dpLayerData !== 'undefined' && dpLayerData.length) sources.push(dpLayerData);
                if (isShowingOldMaps && typeof oldDPLayerData !== 'undefined' && oldDPLayerData.length) sources.push(oldDPLayerData);
                if (isVillageLayerVisible && typeof villageLayerData !== 'undefined' && villageLayerData.length) sources.push(villageLayerData);
                for (const arr of sources) {
                    const idxs = (typeof _candidateIndicesAtPoint === 'function') ? _candidateIndicesAtPoint(arr, point) : null;
                    const n = idxs ? idxs.length : arr.length;
                    for (let k = 0; k < n; k++) {
                        const ov = arr[idxs ? idxs[k] : k];
                        if (!ov) continue;
                        const bb = ov.bbox;
                        if (!bb) continue;
                        if (point.lat < bb.minLat || point.lat > bb.maxLat ||
                            point.lng < bb.minLng || point.lng > bb.maxLng) continue;
                        const ovCheck = _checkLayerEntryAtPoint(ov, point);
                        if (!ovCheck.inside) continue;
                        const m = (typeof ovCheck.maxZoom === 'number') ? ovCheck.maxZoom
                                : (typeof ov.maxZoom === 'number') ? ov.maxZoom : 18;
                        if (m > best) best = m;
                    }
                }
                return best;
            }

            // Hold Google's own maxZoom at the deepest tile that exists under `point`, so a
            // wheel or pinch simply STOPS there.
            // 🛑 Applying this on `idle` alone is what made the map overshoot to 19 and snap
            // back to 18: idle fires AFTER the gesture. The cap has to be in place BEFORE it,
            // which is why the hover handler calls this on every cursor move (a wheel-zoom
            // zooms toward the cursor, so the cursor is the point that matters).
            function _applyTileZoomCap(point) {
                const base = (_entitlementMaxZoom === null) ? 21 : _entitlementMaxZoom;
                let m = point ? _tileMaxZoomAtPoint(point) : -1;
                if (m < 0 && map) {   // nothing under the cursor — fall back to the centre
                    const c = map.getCenter();
                    if (c) m = _tileMaxZoomAtPoint({ lat: c.lat(), lng: c.lng() });
                }
                setMapMaxZoom(m < 0 ? base : Math.min(base, m), true);
            }
            // Hand the ceiling to setMapMaxZoom, which lives in the outer scope.
            _tileCeilingFn = function() {
                let p = _lastCursorPoint;
                if (!p && map) { const c = map.getCenter(); if (c) p = { lat: c.lat(), lng: c.lng() }; }
                return p ? _tileMaxZoomAtPoint(p) : -1;
            };
            // Centre-based pass, kept for touch (no mousemove) and for programmatic moves.
            function checkOverlayZoomLimit(z, centerLatLng) {
                if (zoomBypassActive || mapInteractionDisabled) return;
                if (!centerLatLng) return;
                _lastZoomToastMax = null;
                _applyTileZoomCap({ lat: centerLatLng.lat(), lng: centerLatLng.lng() });
            }

            // Projection helper for converting LatLng to screen pixels (magnifier)
            projHelper = new google.maps.OverlayView();
            projHelper.draw = function() {};
            projHelper.setMap(map);

            // Define MeasureLabelOverlay (needs google.maps.OverlayView which loads with the API)
            MeasureLabelOverlay = class extends google.maps.OverlayView {
                constructor(position, text, mapInstance) {
                    super();
                    this._position = position;
                    this._text = text;
                    this._div = null;
                    this.setMap(mapInstance);
                }
                onAdd() {
                    this._div = document.createElement('div');
                    this._div.className = 'measure-label';
                    this._div.textContent = this._text;
                    this.getPanes().floatPane.appendChild(this._div);
                }
                draw() {
                    const proj = this.getProjection();
                    if (!proj) return;
                    const pos = proj.fromLatLngToDivPixel(this._position);
                    if (pos && this._div) {
                        this._div.style.left = pos.x + 'px';
                        this._div.style.top = pos.y + 'px';
                    }
                }
                onRemove() {
                    if (this._div && this._div.parentNode) {
                        this._div.parentNode.removeChild(this._div);
                        this._div = null;
                    }
                }
            };

            // PERF (maps7): single canvas-backed OverlayView for ALL village
            // boundaries. Replaces ~3000 google.maps.Polyline objects per district
            // with one <canvas> + one draw() loop. Eliminates the multi-second
            // pan stall observed when Pune's geojson was overlaid.
            const VillageBoundaryOverlayClass = class extends google.maps.OverlayView {
                constructor() {
                    super();
                    this._canvas = null;
                }
                onAdd() {
                    const c = document.createElement('canvas');
                    c.style.position = 'absolute';
                    c.style.pointerEvents = 'none';
                    c.style.left = '0';
                    c.style.top = '0';
                    this._canvas = c;
                    this.getPanes().overlayLayer.appendChild(c);
                }
                onRemove() {
                    if (this._canvas && this._canvas.parentNode) {
                        this._canvas.parentNode.removeChild(this._canvas);
                    }
                    this._canvas = null;
                }
                requestRedraw() {
                    // Force a draw() outside of Google Maps' usual viewport-change
                    // schedule (e.g. when district data lands async).
                    if (this._canvas) this.draw();
                }
                draw() {
                    // PERF (perf #12 v2 REVERTED): tried caching projected
                    // vertices in WORLD pixel space (manual mercator) and
                    // applying a per-draw world->div translation delta.
                    // Worked on pure pans but caused boundaries to "shift then
                    // snap" during zoom animations. Root cause: Google Maps'
                    // zoom animation appears to apply a CSS transform to the
                    // OverlayView pane during the transition, which is not a
                    // pure translation. A single-reference-point delta can't
                    // capture a CSS scale, so the cached coords don't line up
                    // with the visually-animating tiles until the animation
                    // settles. The original un-cached path doesn't have this
                    // issue because proj.fromLatLngToDivPixel is reactive to
                    // the in-progress animation state.
                    //
                    // For now: re-project every visible vertex per draw via
                    // the native projection. Costs ~2500 native crossings per
                    // pan but stays correct under all conditions including
                    // zoom animations.
                    if (!this._canvas) return;
                    const proj = this.getProjection();
                    if (!proj) return;
                    const m = this.getMap();
                    if (!m) return;
                    const bounds = m.getBounds();
                    if (!bounds) return;
                    const zoom = m.getZoom();

                    // Below MIN_ZOOM_FOR_GEOJSON or no data → empty canvas
                    if (zoom < MIN_ZOOM_FOR_GEOJSON || renderedDistricts.size === 0) {
                        if (this._canvas.width !== 0) {
                            this._canvas.width = 0;
                            this._canvas.height = 0;
                        }
                        return;
                    }

                    const ne = bounds.getNorthEast();
                    const sw = bounds.getSouthWest();
                    const nePx = proj.fromLatLngToDivPixel(ne);
                    const swPx = proj.fromLatLngToDivPixel(sw);
                    if (!nePx || !swPx) return;

                    const w = Math.max(1, Math.ceil(nePx.x - swPx.x));
                    const h = Math.max(1, Math.ceil(swPx.y - nePx.y));

                    // Resize-and-clear (writing width clears the canvas)
                    if (this._canvas.width !== w) this._canvas.width = w;
                    if (this._canvas.height !== h) this._canvas.height = h;
                    this._canvas.style.left = swPx.x + 'px';
                    this._canvas.style.top = nePx.y + 'px';
                    this._canvas.style.width = w + 'px';
                    this._canvas.style.height = h + 'px';

                    const ctx = this._canvas.getContext('2d');
                    ctx.clearRect(0, 0, w, h);
                    ctx.lineWidth = 2;
                    ctx.lineJoin = 'round';
                    ctx.lineCap = 'round';

                    const vpN = ne.lat();
                    const vpS = sw.lat();
                    const vpE = ne.lng();
                    const vpW = sw.lng();
                    const offX = swPx.x;
                    const offY = nePx.y;

                    for (const entry of renderedDistricts.values()) {
                        if (entry.loading || !entry.villages || entry.villages.length === 0) continue;
                        ctx.strokeStyle = GEOJSON_DISTRICT_COLORS[entry.colorIndex % GEOJSON_DISTRICT_COLORS.length];
                        ctx.beginPath();
                        let pathHas = false;

                        for (let vi = 0; vi < entry.villages.length; vi++) {
                            const v = entry.villages[vi];
                            const vb = v.bounds;
                            if (!vb) continue;
                            // Cheap bbox cull — skip villages outside viewport
                            if (vb.s > vpN || vb.n < vpS || vb.w > vpE || vb.e < vpW) continue;

                            const polys = v.polygons;
                            if (!polys) continue;
                            for (let pi = 0; pi < polys.length; pi++) {
                                const ring = polys[pi];
                                if (!ring || ring.length < 2) continue;
                                const first = proj.fromLatLngToDivPixel(ring[0]);
                                if (!first) continue;
                                ctx.moveTo(first.x - offX, first.y - offY);
                                for (let i = 1; i < ring.length; i++) {
                                    const p = proj.fromLatLngToDivPixel(ring[i]);
                                    if (!p) continue;
                                    ctx.lineTo(p.x - offX, p.y - offY);
                                }
                                // Close ring back to first vertex
                                ctx.lineTo(first.x - offX, first.y - offY);
                                pathHas = true;
                            }
                        }
                        if (pathHas) ctx.stroke();
                    }
                }
            };
            villageBoundaryOverlay = new VillageBoundaryOverlayClass();
            villageBoundaryOverlay.setMap(map);

            // Define VertexHandleOverlay (move handle + delete button above a vertex)
            VertexHandleOverlay = class extends google.maps.OverlayView {
                constructor(marker, callbacks, mapInstance) {
                    super();
                    this._marker = marker;
                    this._callbacks = callbacks;
                    this._isSaved = callbacks.isSaved;
                    this._div = null;
                    this._dragging = false;
                    this.setMap(mapInstance);
                }
                onAdd() {
                    const self = this;
                    this._div = document.createElement('div');
                    this._div.className = 'vertex-handle-container';

                    // Move handle (orange circle with cross arrows SVG)
                    const moveBtn = document.createElement('div');
                    moveBtn.className = 'vertex-move-handle';
                    moveBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><polyline points="8,7 12,3 16,7"/><polyline points="8,17 12,21 16,17"/><polyline points="7,8 3,12 7,16"/><polyline points="17,8 21,12 17,16"/></svg>';

                    // Delete button (red × circle)
                    const delBtn = document.createElement('div');
                    delBtn.className = 'vertex-del-btn';
                    delBtn.textContent = '\u00D7';
                    delBtn.addEventListener('click', function(e) {
                        e.stopPropagation();
                        self._callbacks.onDelete();
                    });
                    delBtn.addEventListener('touchend', function(e) {
                        e.stopPropagation();
                        e.preventDefault();
                        self._callbacks.onDelete();
                    });

                    this._div.appendChild(moveBtn);
                    this._div.appendChild(delBtn);

                    // --- Drag handling on move handle ---
                    let startX, startY, startLatLng;

                    const onDragStart = function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        self._dragging = true;
                        const touch = e.touches ? e.touches[0] : e;
                        startX = touch.clientX;
                        startY = touch.clientY;
                        startLatLng = self._marker.getPosition();
                        map.setOptions({ gestureHandling: 'none' });
                        moveBtn.style.background = '#E64A19';
                        showMagnifier(startLatLng);
                        document.addEventListener('mousemove', onDragMove);
                        document.addEventListener('mouseup', onDragEnd);
                        document.addEventListener('touchmove', onDragMove, { passive: false });
                        document.addEventListener('touchend', onDragEnd);
                    };

                    const onDragMove = function(e) {
                        if (!self._dragging) return;
                        e.preventDefault();
                        const touch = e.touches ? e.touches[0] : e;
                        const dx = touch.clientX - startX;
                        const dy = touch.clientY - startY;
                        const proj = self.getProjection();
                        if (!proj) return;
                        const startPx = proj.fromLatLngToDivPixel(startLatLng);
                        const newPx = new google.maps.Point(startPx.x + dx, startPx.y + dy);
                        const newLatLng = proj.fromDivPixelToLatLng(newPx);
                        self._marker.setPosition(newLatLng);
                        self._callbacks.onMove(newLatLng);
                        self.draw();
                        moveMagnifier(newLatLng);
                    };

                    const onDragEnd = function() {
                        if (!self._dragging) return;
                        self._dragging = false;
                        map.setOptions({ gestureHandling: 'greedy' });
                        moveBtn.style.background = '#FF5722';
                        hideMagnifier();
                        document.removeEventListener('mousemove', onDragMove);
                        document.removeEventListener('mouseup', onDragEnd);
                        document.removeEventListener('touchmove', onDragMove);
                        document.removeEventListener('touchend', onDragEnd);
                        self._callbacks.onMoveEnd();
                    };

                    moveBtn.addEventListener('mousedown', onDragStart);
                    moveBtn.addEventListener('touchstart', onDragStart, { passive: false });

                    this.getPanes().floatPane.appendChild(this._div);
                }
                draw() {
                    const proj = this.getProjection();
                    if (!proj || !this._div) return;
                    const pos = proj.fromLatLngToDivPixel(this._marker.getPosition());
                    if (pos) {
                        this._div.style.left = pos.x + 'px';
                        this._div.style.top = pos.y + 'px';
                    }
                }
                onRemove() {
                    if (this._div && this._div.parentNode) {
                        this._div.parentNode.removeChild(this._div);
                        this._div = null;
                    }
                }
            };

            // Load saved measurements from localStorage
            loadSavedMeasurements();

            // Initialize UI event listeners
            initUIEvents();

            // "New regions" sheet — wires its own controls and shows anything left
            // pending from a previous session. Silent when there is nothing to say.
            initNewRegionsSheet();

            // Pre-fetch all pricing so purchase dialog opens instantly
            var pricingListenerRef = firebase.database().ref('appConfig/pricing');
            pricingListenerRef.on('value', function(snap) {
                cachedPricing.clear();
                var data = snap.val() || {};
                Object.entries(data).forEach(function(e) { cachedPricing.set(e[0], e[1]); });
            });

            // Pre-fetch subscription plan pricing
            var subPricingRef = firebase.database().ref('appConfig/subscriptionPlans');
            subPricingRef.on('value', function(snap) {
                cachedSubPricing.clear();
                var data = snap.val() || {};
                Object.entries(data).forEach(function(e) { cachedSubPricing.set(e[0], e[1]); });
                // Update subscription card labels from config
                var defaultPlan = data['default'] || {};
                var unit = defaultPlan.periodUnit || 'week';
                var unitLabel = unit === 'day' ? 'Daily' : unit === 'week' ? 'Weekly' : unit === 'month' ? 'Monthly' : unit;
                var el = document.getElementById('pd-sub-card-name');
                if (el) el.innerHTML = unitLabel + '<br>Subscription';
                var pl = document.getElementById('pd-sub-period-label');
                if (pl) pl.textContent = '/ ' + unit;
                var bl = document.getElementById('pd-sub-benefit-cost');
                if (bl) bl.textContent = '\u2713 Lower ' + unit + 'ly cost';
            });

            // Start layer data NOW rather than after sign-in + cookie issuance, which cost
            // ~2 s on a cold load (measured 2026-09-23). It used to be deferred "so tile
            // overlays are not created before cookies exist" — that guarantee does not
            // depend on the deferral: overlays are only ever created from
            // loadTilesBasedOnViewport(), which returns early until cfCookiesReady, and
            // the layer files plus appConfig/dataVersions are public reads.
            // Demo mode keeps the old order: it must not load anything until a real
            // sign-in, and its auth branch returns before issuing cookies.
            if (!isDemoMode) {
                fetchLayerData();
                _tryReuseCfCookies();
                // Pre-auth cookies may have landed before the map existed, in which case
                // _markCfReady's tile pass returned early on !map. Run it now.
                if (cfCookiesReady) loadTilesBasedOnViewport();
            }

            // Load sidebar navigation from Firebase. The sidebar is hidden until the
            // user opens it, so its Firebase fetch + DOM build can wait — we yield it
            // to requestIdleCallback to keep the main thread responsive during init.
            (window.requestIdleCallback || function(cb) { return setTimeout(cb, 1500); })(function() {
                initSidebar();
            });
        }

        // --- Left Sidebar: region navigation (catalog from d4.bin, was menuGIS RTDB) ---
        const ICON_BASE_PRELOAD = `https://${TILE_HOST}/dpplans/0imagesGIS/`;
        let menuData = []; // all items from Firebase
        let stateList = []; // unique states for the rail
        let sidebarHistory = []; // breadcrumb: [{level, title, items}]
        let menuDataLoaded = false; // true once the region catalog (d4.bin) is parsed
        let regionBrowserAwaitingData = false; // browser opened before menu data was ready

        function initSidebar() {
            const sidebarPanel = document.getElementById('sidebar-panel');
            const sidebarOverlay = document.getElementById('sidebar-overlay');
            const sidebarList = document.getElementById('sidebar-list');
            const sidebarTitle = document.getElementById('sidebar-title');
            const sidebarSearch = document.getElementById('sidebar-search');

            // Wire up browse button immediately (openRegionsBrowser is a stub until data loads)
            document.getElementById('btn-access-regions').addEventListener('click', function() {
                openRegionsBrowser();
            });

            function processMenuData(rawData) {
                menuData = [];
                for (const key in rawData) {
                    if (rawData.hasOwnProperty(key)) {
                        const item = rawData[key];
                        menuData.push({
                            id: key,
                            state: item.state || '',
                            district: item.district || '',
                            villagesJSON: item.villagesJSON || '',
                            iconState: item.iconState || '',
                            iconVillage: item.iconVillage || '',
                            productPurchaseID: item.productPurchaseID || ''
                        });
                    }
                }
            }

            function buildAfterMenuData() {
                // Build unique states list
                const stateMap = new Map();
                menuData.forEach(item => {
                    if (!item.state) return;
                    if (!stateMap.has(item.state)) {
                        stateMap.set(item.state, { name: item.state, count: 0, icon: item.iconState });
                    }
                    if (item.district) {
                        stateMap.get(item.state).count++;
                    } else {
                        const vCount = item.villagesJSON ? item.villagesJSON.split('\n').filter(l => l.includes('=')).length : 0;
                        stateMap.get(item.state).count += vCount;
                    }
                });

                stateList = Array.from(stateMap.values());
                preloadRegionIcons();
            }

            // Preload region icons into browser cache using Image objects (no CORS issues)
            function preloadRegionIcons() {
                var iconNames = new Set();
                menuData.forEach(function(item) {
                    if (item.iconState) iconNames.add(item.iconState);
                    if (item.iconVillage) iconNames.add(item.iconVillage);
                });
                iconNames.forEach(function(name) {
                    var img = new Image();
                    img.src = ICON_BASE_PRELOAD + name + '.png';
                });
            }

            // Region catalog loads from the static, browser-cacheable d4.bin
            // (published from the menuGIS RTDB node) via the same version-gated
            // getCachedOrFetchLayer path as the d1/d2/d3 layers — no full menuGIS
            // RTDB read on every page load. Warm loads return the localStorage copy
            // synchronously; cold loads / version bumps fetch d4.bin. Live edits are
            // picked up automatically: a bump to appConfig/dataVersions/layer_menu
            // re-runs this fetcher via the registered refetch callback.
            function fetchMenuLayerData() {
                getCachedOrFetchLayer('layer_menu', MENU_URL_DATABASE_NAME, 'layer_menu', fetchMenuLayerData)
                    .then(function(data) {
                        if (!data) return; // cold + not-yet-published: leave the loading state up
                        processMenuData(data);
                        buildAfterMenuData();
                        menuDataLoaded = true;
                        // A legend panel opened during the cold-start window is showing
                        // "Loading regions…" — repaint it now that the catalog is here,
                        // since nothing else guarantees another map idle.
                        updateLegendPanel();
                        // If the user opened the region browser before data arrived, fill it in
                        // now, reusing the single history entry the loading view already pushed.
                        if (regionBrowserAwaitingData && regionBrowser.classList.contains('open')) {
                            regionBrowserAwaitingData = false;
                            var items = buildStateItems();
                            regionHistory = [{ title: 'All Regions', items: items, type: 'state' }];
                            regionTitle.textContent = 'All Regions';
                            regionSearch.value = '';
                            renderRegionGrid(items, 'state');
                        }
                    });
            }
            // One-time cleanup of the old RTDB-era menu cache (key 'menu_regions').
            // The new path caches under 'layer_menu'; drop the stale ~200 KB copy.
            try { localStorage.removeItem('menu_regions'); } catch (e) {}
            fetchMenuLayerData();

            // Background-prefetch village layer (d2.bin) so the top search bar can
            // surface MahaVillage entries even when the village toggle is off.
            (window.requestIdleCallback || function(cb) { return setTimeout(cb, 3000); })(function() {
                if (!villageDataLoaded) fetchVillageLayerData();
            }, { timeout: 3000 });

            // ===== Fullscreen Region Browser =====
            const regionBrowser = document.getElementById('region-browser');
            const regionGrid = document.getElementById('region-grid');
            const regionTitle = document.getElementById('region-browser-title');
            const regionSearch = document.getElementById('region-browser-search');
            let regionHistory = []; // [{title, items, type}]
            const ICON_BASE = `https://${TILE_HOST}/dpplans/0imagesGIS/`;

            function buildStateItems() {
                return stateList.map(function(st) {
                    var districtCount = menuData.filter(function(m) { return m.state === st.name && m.district; }).length;
                    var locationCount = 0;
                    menuData.filter(function(m) { return m.state === st.name; }).forEach(function(m) {
                        locationCount += countVillages(m.villagesJSON);
                    });
                    var sub = districtCount > 0
                        ? districtCount + ' districts'
                        : locationCount + ' locations';
                    // For states without sub-districts, attach productPurchaseID so badge renders
                    var pid = '';
                    if (districtCount === 0) {
                        var stateEntry = menuData.find(function(m) { return m.state === st.name && !m.district; });
                        if (stateEntry) pid = stateEntry.productPurchaseID;
                    }
                    return { name: st.name, sub: sub, icon: st.icon, hasChildren: true, productPurchaseID: pid };
                });
            }

            openRegionsBrowser = function() {
                regionHistory = [];
                // Cold cache: the region catalog (d4.bin) hasn't parsed yet. Show a small
                // loading state and let fetchMenuLayerData populate it when it resolves.
                if (!menuDataLoaded) {
                    regionBrowserAwaitingData = true;
                    regionTitle.textContent = 'All Regions';
                    regionSearch.value = '';
                    regionGrid.innerHTML = '<div style="grid-column:1/-1;padding:48px 16px;text-align:center;color:#888;font-size:14px;">Loading regions…</div>';
                    regionBrowser.classList.add('open');
                    history.pushState({ regionBrowser: true, depth: 1 }, '');
                    return;
                }
                regionBrowserAwaitingData = false;
                pushRegionLevel('All Regions', buildStateItems(), 'state');
                regionBrowser.classList.add('open');
            };

            var regionBrowserClosing = false;
            function closeRegionBrowser() {
                regionBrowser.classList.remove('open');
                var depth = regionHistory.length;
                regionHistory = [];
                // Go back in browser history to clean up pushed states
                if (depth > 0) {
                    regionBrowserClosing = true;
                    history.go(-depth);
                    setTimeout(function() { regionBrowserClosing = false; }, 300);
                }
            }

            function pushRegionLevel(title, items, type) {
                regionHistory.push({ title: title, items: items, type: type });
                regionTitle.textContent = title;
                regionSearch.value = '';
                renderRegionGrid(items, type);
                // Push browser history state so device back button navigates within the menu
                history.pushState({ regionBrowser: true, depth: regionHistory.length }, '');
            }

            function popRegionLevel() {
                if (regionHistory.length <= 1) { closeRegionBrowser(); return; }
                history.back(); // triggers popstate which handles the actual UI update
            }

            function renderRegionGrid(items, type) {
                regionGrid.innerHTML = '';

                // Show install/share buttons only on first page (state level)
                var actionsWrap = document.getElementById('sidebar-actions-wrap');
                if (actionsWrap) {
                    actionsWrap.style.display = (type === 'state') ? 'flex' : 'none';
                }

                // Villages: horizontal list rows (icon left, name + coords right)
                if (type === 'village') {
                    regionGrid.style.gridTemplateColumns = '1fr';
                    regionGrid.style.maxWidth = '500px';
                    var highlightTerm = regionHistory[regionHistory.length - 1].highlightTerm || '';
                    items.forEach(function(item) {
                        var isHighlighted = highlightTerm && item.name.toLowerCase().includes(highlightTerm.toLowerCase());
                        // 258: the apps' Choose Village row (pin tile, name, chevron; the search match light blue).
                        var el = document.createElement('div');
                        el.className = 'rb-row' + (isHighlighted ? ' hit' : '');
                        el.innerHTML =
                            '<div class="rb-row-tile"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg></div>' +
                            '<div class="rb-row-text">' +
                            '<div class="rb-row-name">' + item.name + '</div>' +
                            (item.sub ? '<div class="rb-row-sub">' + item.sub + '</div>' : '') + '</div>' +
                            '<svg class="rb-row-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
                        el.addEventListener('click', function() {
                            var currentEntry = regionHistory[regionHistory.length - 1];
                            goToLocation(item.lat, item.lng, item.name, currentEntry.productPurchaseID || '');
                            closeRegionBrowser();
                        });
                        regionGrid.appendChild(el);
                        if (isHighlighted) {
                            setTimeout(function() { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 100);
                        }
                    });
                    return;
                }

                // Grid for states / districts
                regionGrid.style.gridTemplateColumns = '';
                regionGrid.style.maxWidth = '';

                // Add "Go to Location" card at top of state-level grid
                if (type === 'state') {
                    var goCard = document.createElement('div');
                    goCard.className = 'region-card';
                    goCard.innerHTML =
                        '<div class="region-card-placeholder">' +
                        '<svg width="84" height="84" viewBox="0 0 469.333 469.333" fill="#1F6FF2"><path d="M234.667,149.333c-47.147,0 -85.333,38.187 -85.333,85.333S187.52,320 234.667,320S320,281.813 320,234.667S281.813,149.333 234.667,149.333zM425.387,213.333C415.573,124.373 344.96,53.76 256,43.947V0h-42.667v43.947C124.373,53.76 53.76,124.373 43.947,213.333H0V256h43.947c9.813,88.96 80.427,159.573 169.387,169.387v43.947H256v-43.947C344.96,415.573 415.573,344.96 425.387,256h43.947v-42.667H425.387L425.387,213.333zM234.667,384c-82.453,0 -149.333,-66.88 -149.333,-149.333s66.88,-149.333 149.333,-149.333S384,152.213 384,234.667S317.12,384 234.667,384z"/></svg>' +
                        '</div>' +
                        '<div class="region-card-body"><div class="region-card-name">Go to Location</div></div>';
                    goCard.addEventListener('click', function() {
                        closeRegionBrowser();
                        setTimeout(function() {
                            document.getElementById('coord-dialog-overlay').classList.add('open');
                        }, 350);
                    });
                    regionGrid.appendChild(goCard);
                }

                items.forEach(function(item) {
                    var card = document.createElement('div');
                    card.className = 'region-card';

                    // Badge + purchased border
                    var badgeHtml = '';
                    var isPurchased = false;
                    if ((type === 'district' || type === 'state') && item.productPurchaseID) {
                        if (hasPurchase(item.productPurchaseID)) {
                            isPurchased = true;
                            var exp = getPurchaseExpiry(item.productPurchaseID);
                            var plan = getPurchasePlan(item.productPurchaseID);
                            if (plan === 'subscription') {
                                var cardSub = activeSubscriptions.get(item.productPurchaseID);
                                badgeHtml = '<div class="region-card-badge purchased">Subscription &middot; ' + formatSubscriptionCountdown(exp, cardSub && cardSub.status) + '</div>';
                            } else {
                                var days = calcDaysLeft(exp);
                                var planTag = plan === 'professional' ? 'Pro' : plan === 'web' ? 'Web' : plan === 'override' ? 'Override' : '7 Day';
                                badgeHtml = '<div class="region-card-badge purchased">' + planTag + ' Pass &middot; ' + days + ' left</div>';
                            }
                            card.classList.add('has-purchase');
                        } else {
                            badgeHtml = '<div class="region-card-badge buy" data-pid="' + item.productPurchaseID + '" data-name="' + item.name + '">Buy</div>';
                        }
                    }

                    // Icon — served from browser cache (preloaded during init)
                    var iconName = item.icon || '';
                    var safeChar = item.name.charAt(0).replace(/'/g, '');

                    card.innerHTML = badgeHtml +
                        '<div class="region-card-body">' +
                        '<div class="region-card-name">' + item.name + '</div>' +
                        (item.sub ? '<div class="region-card-sub">' + item.sub + '</div>' : '') +
                        '</div>';

                    if (iconName) {
                        var img = document.createElement('img');
                        img.className = 'region-card-img';
                        img.onerror = function() {
                            var ph = document.createElement('div');
                            ph.className = 'region-card-placeholder';
                            ph.textContent = safeChar;
                            this.parentNode.replaceChild(ph, this);
                        };
                        img.src = ICON_BASE + iconName + '.png';
                        card.insertBefore(img, card.firstChild);
                    } else {
                        var ph = document.createElement('div');
                        ph.className = 'region-card-placeholder';
                        ph.textContent = safeChar;
                        card.insertBefore(ph, card.firstChild);
                    }

                    // Buy badge click
                    // 209: opens the paywall (plan cards + region confirm) instead of paying
                    // directly — in a list, a tap on the neighbouring row buys the wrong region.
                    // The browser sits above the paywall (z 3500 vs 3000), so close it first and
                    // let its history unwind before the paywall pushes its own entry.
                    var buyBadge = card.querySelector('.region-card-badge.buy');
                    if (buyBadge) {
                        buyBadge.addEventListener('click', function(e) {
                            e.stopPropagation();
                            var target = { productPurchaseID: buyBadge.dataset.pid, districtName: buyBadge.dataset.name };
                            afterHistorySettles(function() { showZoomRestrictionDialog(target); });
                            closeRegionBrowser();
                        });
                    }

                    // Card click
                    card.addEventListener('click', function() {
                        if (type === 'state') {
                            openStateInBrowser(item.name);
                        } else if (type === 'district') {
                            openDistrictVillages(item.name, item.villagesJSON, item.productPurchaseID, item.matchedVillage || '');
                        }
                    });

                    regionGrid.appendChild(card);
                });
            }

            function openStateInBrowser(stateName) {
                var districts = menuData.filter(function(m) { return m.state === stateName && m.district; })
                    .sort(function(a, b) { return a.district.localeCompare(b.district); });
                var stateItem = menuData.find(function(m) { return m.state === stateName && !m.district; });

                if (districts.length === 1) {
                    // Single district — skip straight to its villages
                    openDistrictVillages(districts[0].district, districts[0].villagesJSON, districts[0].productPurchaseID);
                } else if (districts.length > 1) {
                    var items = districts.map(function(d) {
                        return {
                            name: d.district,
                            sub: countVillages(d.villagesJSON) + ' locations',
                            icon: d.iconVillage,
                            hasChildren: true,
                            villagesJSON: d.villagesJSON,
                            productPurchaseID: d.productPurchaseID
                        };
                    });
                    pushRegionLevel(stateName, items, 'district');
                } else if (stateItem && stateItem.villagesJSON) {
                    openDistrictVillages(stateName, stateItem.villagesJSON, stateItem.productPurchaseID);
                }
            }

            function openDistrictVillages(title, villagesJSON, productPurchaseID, highlightTerm) {
                var locations = parseVillagesJSON(villagesJSON);
                // Single village — go directly to map
                if (locations.length === 1 && !highlightTerm) {
                    goToLocation(locations[0].lat, locations[0].lng, locations[0].name, productPurchaseID || '');
                    closeRegionBrowser();
                    return;
                }
                var items = locations.map(function(loc) {
                    return { name: loc.name, sub: loc.lat.toFixed(4) + ', ' + loc.lng.toFixed(4), lat: loc.lat, lng: loc.lng };
                });
                var level = { title: title, items: items, type: 'village', productPurchaseID: productPurchaseID || '', highlightTerm: highlightTerm || '' };
                regionHistory.push(level);
                history.pushState({ regionBrowser: true, depth: regionHistory.length }, '');
                regionTitle.textContent = title;
                regionSearch.value = '';
                renderRegionGrid(items, 'village');
            }

            // Browser controls
            document.getElementById('region-browser-back').addEventListener('click', popRegionLevel);
            document.getElementById('region-browser-close').addEventListener('click', closeRegionBrowser);
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && regionBrowser.classList.contains('open')) {
                    e.preventDefault();
                    popRegionLevel();
                }
            });

            // Handle device back button (popstate) — navigate within region browser
            window.addEventListener('popstate', function(e) {
                if (regionBrowserClosing) return; // ignore popstate during cleanup
                if (regionBrowser.classList.contains('open')) {
                    if (regionHistory.length <= 1) {
                        regionBrowser.classList.remove('open');
                        regionHistory = [];
                    } else {
                        regionHistory.pop();
                        var prev = regionHistory[regionHistory.length - 1];
                        regionTitle.textContent = prev.title;
                        regionSearch.value = '';
                        renderRegionGrid(prev.items, prev.type);
                    }
                }
            });

            // Search in browser — deep search into villages for district level
            regionSearch.addEventListener('input', function() {
                var q = this.value.trim().toLowerCase();
                var current = regionHistory[regionHistory.length - 1];
                if (!current) return;
                if (!q) { renderRegionGrid(current.items, current.type); return; }

                if (current.type === 'district') {
                    // Search district names AND villages inside each district
                    var results = [];
                    current.items.forEach(function(item) {
                        if (item.name.toLowerCase().includes(q)) {
                            results.push(item);
                            return;
                        }
                        if (item.villagesJSON) {
                            var matched = [];
                            item.villagesJSON.split('\n').forEach(function(line) {
                                var parts = line.split('=');
                                if (parts.length === 2 && parts[0].trim().toLowerCase().includes(q)) {
                                    matched.push(parts[0].trim());
                                }
                            });
                            if (matched.length > 0) {
                                var clone = {};
                                for (var k in item) clone[k] = item[k];
                                clone.matchedVillage = matched[0];
                                clone.sub = 'Contains: ' + matched.slice(0, 2).join(', ') + (matched.length > 2 ? ' +' + (matched.length - 2) + ' more' : '');
                                results.push(clone);
                            }
                        }
                    });
                    renderRegionGrid(results, current.type);
                } else {
                    var filtered = current.items.filter(function(item) {
                        return item.name.toLowerCase().includes(q);
                    });
                    renderRegionGrid(filtered, current.type);
                }
            });

            function openState(stateName) {
                const districts = menuData.filter(m => m.state === stateName && m.district);
                const stateItem = menuData.find(m => m.state === stateName && !m.district);

                if (districts.length > 0) {
                    // Has districts -- show district list
                    const items = districts.map(d => ({
                        name: d.district,
                        sub: countVillages(d.villagesJSON) + ' locations',
                        hasChildren: true,
                        villagesJSON: d.villagesJSON,
                        productPurchaseID: d.productPurchaseID
                    }));
                    showSidebarLevel(stateName, items, 'district');
                } else if (stateItem && stateItem.villagesJSON) {
                    // No districts -- show villages directly
                    showVillages(stateName, stateItem.villagesJSON, null, stateItem.productPurchaseID);
                }
                openSidebar();
            }

            function showSidebarLevel(title, items, type) {
                sidebarTitle.textContent = title;
                sidebarSearch.value = '';
                sidebarHistory.push({ title, items, type });
                renderSidebarList(items, type);
            }

            function showVillages(title, villagesJSON, highlightTerm, productPurchaseID) {
                const locations = parseVillagesJSON(villagesJSON);
                const items = locations.map(loc => ({
                    name: loc.name,
                    sub: loc.lat.toFixed(4) + ', ' + loc.lng.toFixed(4),
                    hasChildren: false,
                    lat: loc.lat, lng: loc.lng
                }));
                showSidebarLevel(title, items, 'village');
                // Store productPurchaseID on history entry for village click handler
                sidebarHistory[sidebarHistory.length - 1].productPurchaseID = productPurchaseID || '';

                // Scroll to and highlight the matched village
                if (highlightTerm) {
                    const q = highlightTerm.toLowerCase();
                    const btns = sidebarList.querySelectorAll('.sidebar-list-item');
                    btns.forEach(btn => {
                        const name = btn.querySelector('.sidebar-list-name');
                        if (name && name.textContent.toLowerCase().includes(q)) {
                            btn.style.background = '#e8f5e9';
                            btn.style.borderLeft = '3px solid #2E7D32';
                            // Highlight the match text
                            name.innerHTML = name.textContent.replace(
                                new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'),
                                '<mark style="background:#fff3cd;border-radius:2px;padding:0 2px">$1</mark>'
                            );
                            btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }
                    });
                }
            }

            function renderSidebarList(items, type, searchTerm) {
                sidebarList.innerHTML = '';
                items.forEach(item => {
                    const btn = document.createElement('button');
                    btn.className = 'sidebar-list-item';

                    // Purchase badge for districts
                    let badge = '';
                    if ((type === 'district' || type === 'state') && item.productPurchaseID) {
                        if (hasPurchase(item.productPurchaseID)) {
                            const expiry = getPurchaseExpiry(item.productPurchaseID);
                            const plan = getPurchasePlan(item.productPurchaseID);
                            if (plan === 'subscription') {
                                const listSub = activeSubscriptions.get(item.productPurchaseID);
                                badge = '<span style="font-size:9px;background:#4CAF50;color:#fff;padding:1px 6px;border-radius:8px;margin-left:auto;flex-shrink:0" title="Subscriptions renew at the start of the day">Sub \u00b7 ' + formatSubscriptionCountdown(expiry, listSub && listSub.status) + '</span>';
                            } else {
                                const daysLeft = calcDaysLeft(expiry);
                                const planTag = plan === 'professional' ? 'Pro' : plan === 'web' ? 'Web' : plan === 'override' ? 'Override' : '7 Day';
                                badge = '<span style="font-size:9px;background:#4CAF50;color:#fff;padding:1px 6px;border-radius:8px;margin-left:auto;flex-shrink:0">' + planTag + ' \u00b7 ' + daysLeft + ' left</span>';
                            }
                        } else {
                            badge = '<span style="font-size:9px;background:#FF9800;color:#fff;padding:1px 6px;border-radius:8px;margin-left:auto;flex-shrink:0;cursor:pointer" class="buy-badge" data-pid="' + item.productPurchaseID + '" data-name="' + item.name + '">Buy 7-Day Pass</span>';
                        }
                    }

                    btn.innerHTML = `
                        <div class="sidebar-list-icon">${item.name.charAt(0)}</div>
                        <div class="sidebar-list-text">
                            <div class="sidebar-list-name">${item.name}</div>
                            <div class="sidebar-list-sub">${item.sub || ''}</div>
                        </div>
                        ${badge}
                        ${item.hasChildren ? '<span class="sidebar-list-arrow">&#8250;</span>' : ''}
                    `;

                    // Buy badge click (stop propagation so it doesn't drill into district).
                    // 209: opens the paywall so the region is confirmed before paying; the
                    // sidebar (z 2500) stays open underneath, so Not now returns to the list.
                    const buyBadge = btn.querySelector('.buy-badge');
                    if (buyBadge) {
                        buyBadge.addEventListener('click', (e) => {
                            e.stopPropagation();
                            showZoomRestrictionDialog({ productPurchaseID: buyBadge.dataset.pid, districtName: buyBadge.dataset.name });
                        });
                    }

                    btn.addEventListener('click', () => {
                        if (type === 'state') {
                            openState(item.name);
                        } else if (type === 'district') {
                            const currentQuery = sidebarSearch.value.trim();
                            showVillages(item.name, item.villagesJSON, currentQuery || null, item.productPurchaseID);
                        } else if (type === 'village') {
                            const currentEntry = sidebarHistory[sidebarHistory.length - 1];
                            goToLocation(item.lat, item.lng, item.name, currentEntry?.productPurchaseID);
                            closeSidebar();
                        }
                    });
                    sidebarList.appendChild(btn);
                });
            }

            function parseVillagesJSON(json) {
                if (!json) return [];
                return json.split('\n').map(line => {
                    const parts = line.split('=');
                    if (parts.length !== 2) return null;
                    const name = parts[0].trim();
                    const coords = parts[1].trim().split(',');
                    if (coords.length < 2) return null;
                    const lat = parseFloat(coords[0]);
                    const lng = parseFloat(coords[1]);
                    if (isNaN(lat) || isNaN(lng)) return null;
                    return { name, lat, lng };
                }).filter(Boolean);
            }

            function countVillages(json) {
                if (!json) return 0;
                return json.split('\n').filter(l => l.includes('=')).length;
            }

            function goToLocation(lat, lng, name, districtProductId) {
                zoomBypassActive = true;
                if (districtProductId && hasPurchase(districtProductId)) {
                    setMapMaxZoom(21);
                }
                map.panTo({ lat, lng });
                var targetZoom = (districtProductId && hasPurchase(districtProductId)) ? 15 : MAX_FREE_ZOOM - 1;
                smoothZoomTo(targetZoom);
                google.maps.event.addListenerOnce(map, 'idle', () => { zoomBypassActive = false; });
                updateStatus('Zoomed to ' + name);
            }

            // A region row in the search ("PMRDA (Draft)", "Pune (Updated 05/11/2026)") frames the region: the
            // box round its outline's main piece (maps-locks.js), else round its places. Owner 2026-12-06:
            // "they show up in search but on click does not move to map". The map's centre stays on the
            // region (the status and the Unlock button read the plan under the centre): when the middle of
            // the box is another plan (PMRDA's is Pune city), it moves to the region's place nearest to it.
            // A region not owned stops below MAX_FREE_ZOOM, so the pick never opens the paywall; one point
            // opens like a place. sidePad: room kept free on both sides for the places panel. False when
            // there is nothing to frame.
            function frameRegion(item, sidePad) {
                var pid = item.productPurchaseID || '';
                var name = item.district || item.state || '';
                var places = parseVillagesJSON(item.villagesJSON);
                var b = (pid && window.mmLocks && mmLocks.bounds) ? mmLocks.bounds(pid) : null;
                if (!b) {
                    if (!places.length) return false;
                    b = { south: 90, west: 180, north: -90, east: -180 };
                    places.forEach(function (p) {
                        b.south = Math.min(b.south, p.lat); b.north = Math.max(b.north, p.lat);
                        b.west = Math.min(b.west, p.lng); b.east = Math.max(b.east, p.lng);
                    });
                }
                var centre = { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 };
                if (b.north - b.south < 0.002 && b.east - b.west < 0.002) {
                    goToLocation(centre.lat, centre.lng, name, pid);
                    return true;
                }
                var inRegion = function (p) {
                    var hit = findDpEntryAtPoint(p);
                    return !!hit && hit.district.productPurchaseID === pid;
                };
                if (pid && dpLayerData && dpLayerData.length && !inRegion(centre)) {
                    var near = places.slice().sort(function (p, q) {
                        return Math.hypot(p.lat - centre.lat, p.lng - centre.lng) - Math.hypot(q.lat - centre.lat, q.lng - centre.lng);
                    }).filter(inRegion)[0];
                    if (near) centre = { lat: near.lat, lng: near.lng };
                }
                // The deepest whole zoom that shows the box, Web Mercator: 256 px per world at zoom 0.
                var y = function (lat) { var t = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + t) / (1 - t)) / (4 * Math.PI); };
                var div = map.getDiv();
                var w = Math.max(100, div.clientWidth - 2 * (40 + (sidePad || 0)));
                var h = Math.max(100, div.clientHeight - 220);       // the top bar and chips, the bottom bar
                var dx = (b.east - b.west) / 360 * 256, dy = (y(b.south) - y(b.north)) * 256;
                var fit = Math.floor(Math.log2(Math.min(w / dx, h / dy)));
                var cap = (pid && hasPurchase(pid)) ? 16 : MAX_FREE_ZOOM - 1;
                zoomBypassActive = true;
                map.setCenter(centre);
                // Never further out than 10, where the plans still draw (all of PMRDA in a phone browser is
                // zoom 8: its outline and no plan).
                map.setZoom(Math.min(cap, Math.max(10, fit)));
                google.maps.event.addListenerOnce(map, 'idle', function () { zoomBypassActive = false; });
                updateStatus('Zoomed to ' + name);
                return true;
            }

            // Expose to other outer-scope closures (e.g. renderSettingsPurchases
            // inside initUIEvents) that need to parse village JSON and pan the
            // map. Both functions are nested inside initSidebar() so they'd
            // otherwise be trapped in this closure and unreachable from sibling
            // init functions. See commit bcdf952 for the caller.
            window.parseVillagesJSON = parseVillagesJSON;
            window.goToLocation = goToLocation;

            function openSidebar() {
                // The "new regions" sheet sits bottom-LEFT on desktop, so this drawer
                // would land on top of it. Hidden, not dismissed — the announcement
                // survives and returns on the next load.
                nrHideSheet();
                sidebarPanel.classList.add('open');
                sidebarOverlay.classList.add('open');
            }

            function closeSidebar() {
                sidebarPanel.classList.remove('open');
                sidebarOverlay.classList.remove('open');
                sidebarHistory = [];
            }

            // Sidebar back button
            document.getElementById('sidebar-back').addEventListener('click', () => {
                if (sidebarHistory.length > 1) {
                    sidebarHistory.pop();
                    const prev = sidebarHistory[sidebarHistory.length - 1];
                    sidebarTitle.textContent = prev.title;
                    sidebarSearch.value = '';
                    renderSidebarList(prev.items, prev.type);
                } else {
                    closeSidebar();
                }
            });

            // Sidebar overlay close
            sidebarOverlay.addEventListener('click', closeSidebar);


            // Sidebar search filter -- also searches inside villagesJSON for district-level items
            sidebarSearch.addEventListener('input', function() {
                const q = this.value.trim().toLowerCase();
                const current = sidebarHistory[sidebarHistory.length - 1];
                if (!current) return;

                if (!q) {
                    renderSidebarList(current.items, current.type);
                    return;
                }

                if (current.type === 'state') {
                    // Search state names
                    const filtered = current.items.filter(item => item.name.toLowerCase().includes(q));
                    renderSidebarList(filtered, current.type);
                } else if (current.type === 'district') {
                    // Search district names AND villages inside each district
                    const results = [];
                    current.items.forEach(item => {
                        if (item.name.toLowerCase().includes(q)) {
                            results.push(item);
                            return;
                        }
                        // Search villages inside this district
                        if (item.villagesJSON) {
                            const matchedVillages = [];
                            item.villagesJSON.split('\n').forEach(line => {
                                const parts = line.split('=');
                                if (parts.length !== 2) return;
                                const vName = parts[0].trim();
                                if (vName.toLowerCase().includes(q)) matchedVillages.push(vName);
                            });
                            if (matchedVillages.length > 0) {
                                results.push({
                                    ...item,
                                    sub: 'Contains: ' + matchedVillages.slice(0, 3).join(', ') +
                                         (matchedVillages.length > 3 ? ' +' + (matchedVillages.length - 3) + ' more' : '')
                                });
                            }
                        }
                    });
                    renderSidebarList(results, current.type);
                } else {
                    const filtered = current.items.filter(item =>
                        item.name.toLowerCase().includes(q) ||
                        (item.sub && item.sub.toLowerCase().includes(q))
                    );
                    renderSidebarList(filtered, current.type);
                }
            });

            // --- Top search bar: search through all Firebase locations ---
            const searchInput = document.getElementById('search-input');
            const searchResultsEl = document.getElementById('search-results');
            let searchDebounce = null;
            let searchActiveIndex = -1;

            function updateSearchHighlight() {
                const items = searchResultsEl.querySelectorAll('.search-result-item');
                items.forEach((it, i) => {
                    const active = i === searchActiveIndex;
                    it.classList.toggle('active', active);
                    if (active) it.scrollIntoView({ block: 'nearest' });
                });
            }

            // Native X (clear) button on <input type="search"> fires 'input', not
            // 'keyup'. Catch that path so clearing reopens the recents view
            // instead of leaving the previous results onscreen.
            searchInput.addEventListener('input', function() {
                if (this.value.trim() === '') {
                    clearTimeout(searchDebounce);
                    renderSearchChipsView();
                }
            });

            // Use keyup (not input) -- Google Places SearchBox can suppress input events
            searchInput.addEventListener('keyup', function(e) {
                if (e && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape')) return;
                clearTimeout(searchDebounce);
                const q = this.value.trim().toLowerCase();
                if (q.length < 2) {
                    // Empty/short input → show recent-pick chips (or close panel if no history)
                    renderSearchChipsView();
                    return;
                }
                // Run search if we have data OR if this looks like coordinates
                if (menuData.length === 0 && !detectCoordsInQuery(q)) {
                    searchResultsEl.classList.remove('open');
                    return;
                }
                searchDebounce = setTimeout(() => searchMenuData(q), 150);
            });

            searchInput.addEventListener('keydown', function(e) {
                if (!searchResultsEl.classList.contains('open')) return;
                const items = searchResultsEl.querySelectorAll('.search-result-item');
                if (items.length === 0) return;
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    searchActiveIndex = (searchActiveIndex + 1) % items.length;
                    updateSearchHighlight();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    searchActiveIndex = (searchActiveIndex - 1 + items.length) % items.length;
                    updateSearchHighlight();
                } else if (e.key === 'Enter') {
                    if (searchActiveIndex >= 0 && searchActiveIndex < items.length) {
                        e.preventDefault();
                        items[searchActiveIndex].click();
                    }
                } else if (e.key === 'Escape') {
                    searchResultsEl.classList.remove('open');
                    searchActiveIndex = -1;
                }
            });

            searchInput.addEventListener('focus', function() {
                const q = this.value.trim().toLowerCase();
                if (q.length >= 2 && menuData.length > 0) {
                    searchMenuData(q);
                } else {
                    // Open chip view on focus when the input is empty so the user
                    // can re-open a recent pick with one tap.
                    renderSearchChipsView();
                }
            });

            // Close results when clicking outside
            document.addEventListener('click', function(e) {
                if (!searchResultsEl.contains(e.target) && e.target !== searchInput) {
                    searchResultsEl.classList.remove('open');
                }
            });

            // === Search picks: localStorage-backed click history + counts ===
            // Shape: { recent: [{name, lat, lng, type, productPurchaseID, bbox, addedAt} x8 MRU],
            //          counts: { "<name>": clickCount } }
            // Recent chips show when the search input is empty/focused.
            // Counts boost matching results in the ranked list.
            const SEARCH_PICKS_KEY = 'gis_search_picks';
            const SEARCH_PICKS_MAX_RECENT = 8;
            const SEARCH_PICKS_MAX_COUNTS = 200;
            let _searchPicks = null;

            function loadSearchPicks() {
                if (_searchPicks) return _searchPicks;
                try {
                    const raw = localStorage.getItem(SEARCH_PICKS_KEY);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (parsed && Array.isArray(parsed.recent) && parsed.counts && typeof parsed.counts === 'object') {
                            _searchPicks = parsed;
                            return _searchPicks;
                        }
                    }
                } catch (e) { /* corrupt → reset */ }
                _searchPicks = { recent: [], counts: {} };
                return _searchPicks;
            }

            function saveSearchPicks() {
                try { localStorage.setItem(SEARCH_PICKS_KEY, JSON.stringify(_searchPicks)); }
                catch (e) { /* quota — drop silently */ }
            }

            function recordSearchPick(r) {
                // Only track navigable picks (have lat/lng). District/state picks open
                // sidebars, not navigations, and chips can't easily replay that flow.
                if (!r || !r.name) return;
                if (r.type !== 'coord' && r.type !== 'village' && r.type !== 'villagePlan') return;
                if (r.lat == null || r.lng == null) return;
                const picks = loadSearchPicks();
                picks.counts[r.name] = (picks.counts[r.name] || 0) + 1;
                // Cap counts dict: keep top-N by count, drop the rest
                const keys = Object.keys(picks.counts);
                if (keys.length > SEARCH_PICKS_MAX_COUNTS) {
                    const sorted = keys.sort((a, b) => picks.counts[b] - picks.counts[a]);
                    const trimmed = {};
                    sorted.slice(0, Math.floor(SEARCH_PICKS_MAX_COUNTS / 2)).forEach(k => {
                        trimmed[k] = picks.counts[k];
                    });
                    picks.counts = trimmed;
                }
                const slim = {
                    name: r.name,
                    type: r.type,
                    lat: r.lat, lng: r.lng,
                    productPurchaseID: r.productPurchaseID || (r.item && r.item.productPurchaseID) || '',
                    bbox: r.bbox || null,
                    addedAt: Date.now()
                };
                picks.recent = [slim, ...picks.recent.filter(x => x.name !== r.name)].slice(0, SEARCH_PICKS_MAX_RECENT);
                saveSearchPicks();
            }

            function invokeSearchPick(r) {
                if (r.type === 'coord') {
                    goToCoordinate(r.lat, r.lng, r.name);
                } else if (r.type === 'village' || r.type === 'villagePlan') {
                    goToLocation(r.lat, r.lng, r.name, r.productPurchaseID || '');
                    if (r.bbox && r.type === 'villagePlan') {
                        const b = new google.maps.LatLngBounds(
                            { lat: r.bbox.minLat, lng: r.bbox.minLng },
                            { lat: r.bbox.maxLat, lng: r.bbox.maxLng }
                        );
                        map.fitBounds(b);
                    }
                }
            }

            function renderSearchChipsView() {
                const picks = loadSearchPicks();
                if (!picks.recent.length) {
                    searchResultsEl.classList.remove('open');
                    return;
                }
                searchResultsEl.innerHTML = '';
                searchActiveIndex = -1;

                const header = document.createElement('div');
                header.className = 'search-result-header';
                header.style.display = 'flex';
                header.style.alignItems = 'center';
                const title = document.createElement('span');
                title.textContent = 'Recent';
                title.style.flex = '1';
                header.appendChild(title);
                const clearBtn = document.createElement('button');
                clearBtn.className = 'search-chip-clear';
                clearBtn.textContent = 'Clear';
                clearBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    _searchPicks = { recent: [], counts: {} };
                    saveSearchPicks();
                    searchResultsEl.classList.remove('open');
                });
                header.appendChild(clearBtn);
                searchResultsEl.appendChild(header);

                const row = document.createElement('div');
                row.className = 'search-chip-row';
                picks.recent.forEach(r => {
                    const chip = document.createElement('button');
                    chip.className = 'search-chip';
                    chip.title = r.name;
                    chip.textContent = r.name;
                    chip.addEventListener('click', () => {
                        recordSearchPick(r);
                        invokeSearchPick(r);
                        searchResultsEl.classList.remove('open');
                        searchInput.value = r.name;
                    });
                    row.appendChild(chip);
                });
                searchResultsEl.appendChild(row);
                searchResultsEl.classList.add('open');
            }

            function searchMenuData(query) {
                const results = [];
                const addedStates = new Set();
                const addedDistricts = new Set();
                const addedVillageNames = new Set(); // dedup gate for MahaVillage pass

                // Auto-detect coordinates in the query and surface a direct "Go to" result at the top
                const coordHit = detectCoordsInQuery(query);
                if (coordHit) {
                    results.push({
                        name: coordHit.label,
                        path: 'Go to these coordinates',
                        type: 'coord',
                        lat: coordHit.lat,
                        lng: coordHit.lng
                    });
                }

                menuData.forEach(item => {
                    const state = item.state || '';
                    const district = item.district || '';

                    // Check state name match (deduplicate)
                    if (state.toLowerCase().includes(query) && !addedStates.has(state)) {
                        addedStates.add(state);
                        results.push({
                            name: state,
                            path: 'State',
                            type: 'state',
                            item: item
                        });
                    }

                    // Check district name match (deduplicate)
                    if (district && district.toLowerCase().includes(query) && !addedDistricts.has(state + district)) {
                        addedDistricts.add(state + district);
                        results.push({
                            name: district,
                            path: state,
                            type: 'district',
                            item: item
                        });
                    }

                    // Search through all villages/sub-locations
                    if (item.villagesJSON) {
                        item.villagesJSON.split('\n').forEach(line => {
                            const parts = line.split('=');
                            if (parts.length !== 2) return;
                            const villageName = parts[0].trim();
                            if (villageName.toLowerCase().includes(query)) {
                                const coords = parts[1].trim().split(',');
                                const lat = parseFloat(coords[0]);
                                const lng = parseFloat(coords[1]);
                                if (isNaN(lat) || isNaN(lng)) return;
                                const pathParts = [state];
                                if (district) pathParts.push(district);
                                // Headlines: curated top-of-district entries lack the
                                // ", Tal: <district>" suffix that real village lines have.
                                // They rank above villages within the same district hit.
                                const isHeadline = !villageName.includes(', Tal: ');
                                results.push({
                                    name: villageName,
                                    path: pathParts.join(' > ') + '  •  Found inside',
                                    type: 'village',
                                    lat: lat, lng: lng,
                                    isHeadline: isHeadline,
                                    item: item
                                });
                                addedVillageNames.add(villageName.toLowerCase());
                            }
                        });
                    }
                });

                // Second pass: surface MahaVillage (d2.bin) entries that aren't
                // already covered by menuGIS' villagesJSON. These carry a real
                // productPurchaseID + polygon bbox, so clicking can fitBounds and
                // open the purchase context. menuGIS wins on duplicates.
                // getVillageCenter falls back to polygon centroid when the entry's
                // pre-computed latLng field is empty — common in d2.bin.
                if (villageLayerData && villageLayerData.length > 0) {
                    villageLayerData.forEach(entry => {
                        const vName = entry.villageName || '';
                        if (!vName) return;
                        const vLower = vName.toLowerCase();
                        if (!vLower.includes(query)) return;
                        if (addedVillageNames.has(vLower)) return;
                        const center = getVillageCenter(entry);
                        if (!center) return;
                        addedVillageNames.add(vLower);
                        results.push({
                            name: vName,
                            path: 'Village Plan',
                            type: 'villagePlan',
                            lat: center.lat, lng: center.lng,
                            bbox: entry.bbox || null,
                            productPurchaseID: entry.productPurchaseID || '',
                            item: entry
                        });
                    });
                }

                // Sort priority:
                //   1. type bucket (coord → village → villagePlan → district → state)
                //   2. within bucket: curated headline rows first (only applies to 'village')
                //   3. within tier: user's personal pick count, most-clicked first
                //   4. stable insertion order (Array.sort is stable on V8/SpiderMonkey)
                const pickCounts = loadSearchPicks().counts;
                results.sort((a, b) => {
                    const order = { coord: -1, village: 0, villagePlan: 1, district: 2, state: 3 };
                    const typeOrder = (order[a.type] || 0) - (order[b.type] || 0);
                    if (typeOrder !== 0) return typeOrder;
                    const aHead = a.isHeadline ? 1 : 0;
                    const bHead = b.isHeadline ? 1 : 0;
                    if (aHead !== bHead) return bHead - aHead;
                    const aCount = pickCounts[a.name] || 0;
                    const bCount = pickCounts[b.name] || 0;
                    if (aCount !== bCount) return bCount - aCount;
                    return 0;
                });

                renderSearchResults(results.slice(0, 20), query);
            }

            function renderSearchResults(results, query) {
                searchResultsEl.innerHTML = '';
                searchActiveIndex = -1;

                if (results.length > 0) {
                    const header = document.createElement('div');
                    header.className = 'search-result-header';
                    header.textContent = 'Locations from plans';
                    searchResultsEl.appendChild(header);

                    results.forEach(r => {
                        const btn = document.createElement('button');
                        btn.className = 'search-result-item';
                        const highlighted = r.name.replace(
                            new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'),
                            '<mark>$1</mark>'
                        );
                        const icon = r.type === 'coord' ? '🎯' : r.type === 'village' ? '📍' : r.type === 'villagePlan' ? '🏘️' : r.type === 'district' ? '🏘' : '🗺';
                        // Coord result shouldn't get query highlighting (the name is formatted coords, not a text match)
                        const nameHtml = r.type === 'coord' ? r.name : highlighted;
                        btn.innerHTML = `
                            <div class="search-result-icon">${icon}</div>
                            <div class="search-result-text">
                                <div class="search-result-name">${nameHtml}</div>
                                <div class="search-result-path">${r.path}</div>
                            </div>
                        `;
                        btn.addEventListener('click', () => {
                            recordSearchPick(r);
                            if (r.type === 'coord') {
                                goToCoordinate(r.lat, r.lng, r.name);
                            } else if (r.type === 'village' && r.lat && r.lng) {
                                const pid = r.item ? r.item.productPurchaseID : '';
                                goToLocation(r.lat, r.lng, r.name, pid);
                            } else if (r.type === 'villagePlan' && r.lat && r.lng) {
                                // goToLocation first so it sets zoomBypassActive + purchase
                                // context + status text, then fitBounds frames the polygon
                                // footprint as the final framing.
                                goToLocation(r.lat, r.lng, r.name, r.productPurchaseID || '');
                                if (r.bbox) {
                                    const b = new google.maps.LatLngBounds(
                                        { lat: r.bbox.minLat, lng: r.bbox.minLng },
                                        { lat: r.bbox.maxLat, lng: r.bbox.maxLng }
                                    );
                                    map.fitBounds(b);
                                }
                            } else if (r.item) {
                                if (r.type === 'district' && r.item.villagesJSON) {
                                    // The map frames the region; on a computer its places list opens beside it
                                    // (on a phone the panel would cover the region just framed).
                                    const wide = window.innerWidth >= 700;
                                    const framed = frameRegion(r.item, wide ? 320 : 0);
                                    if (wide || !framed) {
                                        showVillages(r.item.district || r.item.state, r.item.villagesJSON, null, r.item.productPurchaseID);
                                        openSidebar();
                                    }
                                } else {
                                    openState(r.item.state);
                                }
                            }
                            searchResultsEl.classList.remove('open');
                            searchInput.value = r.name;
                        });
                        searchResultsEl.appendChild(btn);
                    });
                }

                // Always show "Search on Google Maps" fallback at the bottom
                const fallback = document.createElement('button');
                fallback.className = 'search-result-item';
                fallback.style.borderTop = '1px solid #eee';
                const fallbackIcon = document.createElement('div');
                fallbackIcon.className = 'search-result-icon';
                fallbackIcon.textContent = '🔍';
                const fallbackText = document.createElement('div');
                fallbackText.className = 'search-result-text';
                const fallbackName = document.createElement('div');
                fallbackName.className = 'search-result-name';
                fallbackName.innerHTML = 'Search "<strong></strong>" on Google Maps';
                fallbackName.querySelector('strong').textContent = query;
                const fallbackPath = document.createElement('div');
                fallbackPath.className = 'search-result-path';
                fallbackPath.textContent = results.length === 0 ? 'No saved locations found' : 'Can\'t find your place?';
                fallbackText.appendChild(fallbackName);
                fallbackText.appendChild(fallbackPath);
                fallback.appendChild(fallbackIcon);
                fallback.appendChild(fallbackText);
                fallback.addEventListener('click', () => {
                    searchResultsEl.classList.remove('open');
                    searchGooglePlaces(query);
                });
                searchResultsEl.appendChild(fallback);
                searchResultsEl.classList.add('open');
            }

            async function searchGooglePlaces(query) {
                updateStatus('Searching Google Maps...');
                try {
                    const { Place } = await google.maps.importLibrary('places');
                    const request = {
                        textQuery: query + ' India',
                        fields: ['displayName', 'location'],
                        maxResultCount: 1
                    };
                    const { places } = await Place.searchByText(request);
                    if (places && places.length > 0) {
                        const place = places[0];
                        markers.forEach(m => m.setMap(null));
                        markers = [];
                        const marker = new google.maps.Marker({
                            map: map,
                            title: place.displayName,
                            position: place.location
                        });
                        markers.push(marker);
                        zoomBypassActive = true;
                        map.setCenter(place.location);
                        map.setZoom(MAX_FREE_ZOOM - 1);
                        google.maps.event.addListenerOnce(map, 'idle', () => { zoomBypassActive = false; });
                        searchInput.value = place.displayName;
                        updateStatus('Found: ' + place.displayName);
                    } else {
                        updateStatus('No results found for "' + query + '"');
                    }
                } catch (e) {
                    console.error('Places search error:', e);
                    updateStatus('Search failed. Please try again.');
                }
            }

            // Wire up real-time sidebar refresh for purchase updates
            refreshSidebarIfOpen = function() {
                if (sidebarHistory.length > 0 && sidebarPanel.classList.contains('open')) {
                    const current = sidebarHistory[sidebarHistory.length - 1];
                    renderSidebarList(current.items, current.type);
                }
            };
        }

        // ---------------- Coordinate parsers (shared by dialog + search auto-detect) ----------------

        // Parse one lat or lng expressed in DMS-like form.
        // Accepts: "18.5204" | "18 31 13.4 N" | "18°31'13.4\"N" | "-18 31 13.4" | "N 18 31 13.4"
        // Returns the signed decimal degree value, or null if unparseable / out of DMS ranges.
        function parseDMSValue(raw) {
            if (raw == null) return null;
            const s = String(raw).trim();
            if (!s) return null;
            const dirMatch = s.match(/[NSEWnsew]/);
            const dir = dirMatch ? dirMatch[0].toUpperCase() : null;
            // Replace symbols/letters with spaces, then tokenize numbers (keep minus signs).
            const cleaned = s.replace(/[°'"dms\u00B0NSEWnsew,]/g, ' ').replace(/\s+/g, ' ').trim();
            if (!cleaned) return null;
            const tokens = cleaned.split(' ').filter(Boolean);
            const nums = tokens.map(t => parseFloat(t)).filter(n => !isNaN(n));
            if (nums.length === 0) return null;
            const deg = nums[0];
            const min = nums.length > 1 ? nums[1] : 0;
            const sec = nums.length > 2 ? nums[2] : 0;
            if (min < 0 || min >= 60) return null;
            if (sec < 0 || sec >= 60) return null;
            const negative = deg < 0;
            let val = Math.abs(deg) + min / 60 + sec / 3600;
            if (negative) val = -val;
            if (dir === 'S' || dir === 'W') val = -Math.abs(val);
            else if (dir === 'N' || dir === 'E') val = Math.abs(val);
            return val;
        }

        // WGS84 UTM -> Lat/Lng (ported from androidGISProject/UTMConverter.kt)
        function utmToLatLng(zone, hemisphere, easting, northing) {
            const a = 6378137.0;
            const f = 1.0 / 298.257223563;
            const b = a * (1 - f);
            const e = Math.sqrt(1 - (b * b) / (a * a));
            const e2 = e * e;
            const ep2 = e2 / (1 - e2);
            const k0 = 0.9996;

            const x = easting - 500000.0;
            let y = northing;
            if (hemisphere === 'S') y -= 10000000.0;

            const lon0 = (zone - 1) * 6 - 180 + 3;
            const lon0Rad = lon0 * Math.PI / 180;

            const M = y / k0;
            const mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
            const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

            const phi1 = mu
                + (3 * e1 / 2 - 27 * e1 * e1 * e1 / 32) * Math.sin(2 * mu)
                + (21 * e1 * e1 / 16 - 55 * e1 * e1 * e1 * e1 / 32) * Math.sin(4 * mu)
                + (151 * e1 * e1 * e1 / 96) * Math.sin(6 * mu)
                + (1097 * e1 * e1 * e1 * e1 / 512) * Math.sin(8 * mu);

            const sinPhi1 = Math.sin(phi1);
            const cosPhi1 = Math.cos(phi1);
            const tanPhi1 = Math.tan(phi1);
            const N1 = a / Math.sqrt(1 - e2 * sinPhi1 * sinPhi1);
            const T1 = tanPhi1 * tanPhi1;
            const C1 = ep2 * cosPhi1 * cosPhi1;
            const R1 = a * (1 - e2) / Math.pow(1 - e2 * sinPhi1 * sinPhi1, 1.5);
            const D = x / (N1 * k0);

            const lat = phi1 - (N1 * tanPhi1 / R1) * (D * D / 2
                - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4) / 24
                + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6) / 720);

            const lng = lon0Rad + (D - (1 + 2 * T1 + C1) * Math.pow(D, 3) / 6
                + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5) / 120) / cosPhi1;

            return { lat: lat * 180 / Math.PI, lng: lng * 180 / Math.PI };
        }

        // Detect coordinates inside a free-form search query.
        // Returns {lat,lng,label} if the whole query is a coord pair, else null.
        function detectCoordsInQuery(q) {
            if (!q) return null;
            const s = q.trim();
            if (!s) return null;

            // 1) Pure decimal pair: "18.5204, 73.8567" or "18.52 73.86" or "-18.5, -73.8"
            const decMatch = s.match(/^(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)$/);
            if (decMatch) {
                const lat = parseFloat(decMatch[1]);
                const lng = parseFloat(decMatch[2]);
                if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    return { lat: lat, lng: lng, label: lat.toFixed(6) + ', ' + lng.toFixed(6) };
                }
            }

            // 2) DMS pair: contains °'" or N/S + E/W letters and at least two numbers each side.
            if (/[°'"]/.test(s) || (/[NSns]/.test(s) && /[EWew]/.test(s))) {
                // Split into two halves. Try comma first; otherwise split at E/W boundary or N/S boundary.
                let halves = null;
                if (s.includes(',')) {
                    halves = s.split(',', 2);
                } else {
                    // Split after N/S direction letter
                    const m = s.match(/^(.+?[NSns])\s+(.+)$/);
                    if (m) halves = [m[1], m[2]];
                }
                if (halves && halves.length === 2) {
                    const lat = parseDMSValue(halves[0]);
                    const lng = parseDMSValue(halves[1]);
                    if (lat !== null && lng !== null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                        return { lat: lat, lng: lng, label: lat.toFixed(6) + ', ' + lng.toFixed(6) };
                    }
                }
            }

            return null;
        }

        // Navigate the map to a coordinate (reuses goToLocation behaviour).
        function goToCoordinate(lat, lng, label) {
            if (typeof goToLocation === 'function') {
                goToLocation(lat, lng, label || (lat.toFixed(6) + ', ' + lng.toFixed(6)), '');
            } else if (typeof map !== 'undefined' && map) {
                map.setCenter({ lat: lat, lng: lng });
                map.setZoom(15);
            }
            // Drop a marker at the destination for visual reference
            if (typeof markers !== 'undefined' && typeof google !== 'undefined') {
                try {
                    markers.forEach(m => m.setMap(null));
                    markers.length = 0;
                    const mk = new google.maps.Marker({ map: map, position: { lat: lat, lng: lng }, title: label });
                    markers.push(mk);
                } catch (e) { /* marker is optional */ }
            }
        }

        function initUIEvents() {
            // Map type control
            document.getElementById('map-type').addEventListener('change', function() {
                map.setMapTypeId(this.value);
            });

            // Home button — back to MapMagician landing page.
            // mapmagician.in keeps the original marketing-index behavior. Every other
            // host (dpplans.com in production, localhost during local dpplans-seo testing)
            // goes to /home/, the regions-browser landing.
            document.getElementById('btn-home').addEventListener('click', () => {
                var onMapMagician = location.hostname.indexOf('mapmagician.in') !== -1;
                window.location.href = onMapMagician ? 'index.html' : '/home/';
            });

            // ---------------- Go to Coordinates dialog ----------------
            const coordOverlay = document.getElementById('coord-dialog-overlay');
            const coordErr = document.getElementById('coord-error');
            const coordTabs = coordOverlay.querySelectorAll('.coord-tab');
            const coordPanels = {
                decimal: document.getElementById('coord-panel-decimal'),
                dms: document.getElementById('coord-panel-dms'),
                utm: document.getElementById('coord-panel-utm')
            };
            let activeCoordTab = 'decimal';

            function setCoordTab(name) {
                if (!coordPanels[name]) return;
                activeCoordTab = name;
                coordTabs.forEach(t => t.classList.toggle('active', t.dataset.coordTab === name));
                Object.keys(coordPanels).forEach(k => { coordPanels[k].style.display = (k === name) ? 'flex' : 'none'; });
                coordErr.textContent = '';
            }

            function openCoordDialog(preselectTab, prefill) {
                coordErr.textContent = '';
                if (preselectTab) setCoordTab(preselectTab);
                if (prefill) {
                    if (prefill.decLat != null) document.getElementById('coord-dec-lat').value = prefill.decLat;
                    if (prefill.decLng != null) document.getElementById('coord-dec-lng').value = prefill.decLng;
                }
                coordOverlay.classList.add('open');
                // Focus first input of active panel
                setTimeout(() => {
                    const panel = coordPanels[activeCoordTab];
                    const first = panel && panel.querySelector('input');
                    if (first) first.focus();
                }, 50);
            }

            function closeCoordDialog() {
                coordOverlay.classList.remove('open');
                coordErr.textContent = '';
            }

            window.openCoordDialog = openCoordDialog; // exposed for search dropdown

            coordTabs.forEach(t => t.addEventListener('click', () => setCoordTab(t.dataset.coordTab)));

            // Wire DMS N/S and E/W toggle buttons (only one active per group)
            coordOverlay.querySelectorAll('.coord-dir-toggle').forEach(group => {
                group.querySelectorAll('.coord-dir-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        group.querySelectorAll('.coord-dir-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                    });
                });
            });

            document.getElementById('coord-btn-search').addEventListener('click', () => openCoordDialog('decimal'));
            document.getElementById('coord-cancel').addEventListener('click', closeCoordDialog);
            coordOverlay.addEventListener('click', (e) => { if (e.target === coordOverlay) closeCoordDialog(); });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && coordOverlay.classList.contains('open')) closeCoordDialog();
            });

            function submitCoordDialog() {
                coordErr.textContent = '';
                let lat = null, lng = null;
                if (activeCoordTab === 'decimal') {
                    const latStr = document.getElementById('coord-dec-lat').value.trim();
                    const lngStr = document.getElementById('coord-dec-lng').value.trim();
                    // Allow the user to paste "lat, lng" into the lat field
                    if (latStr && !lngStr && /[,\s]/.test(latStr)) {
                        const parts = latStr.split(/[,\s]+/).filter(Boolean);
                        if (parts.length >= 2) {
                            lat = parseFloat(parts[0]); lng = parseFloat(parts[1]);
                        }
                    } else {
                        lat = parseFloat(latStr); lng = parseFloat(lngStr);
                    }
                    if (isNaN(lat) || isNaN(lng)) { coordErr.textContent = 'Enter valid decimal numbers.'; return; }
                    if (lat < -90 || lat > 90) { coordErr.textContent = 'Latitude must be between -90 and 90.'; return; }
                    if (lng < -180 || lng > 180) { coordErr.textContent = 'Longitude must be between -180 and 180.'; return; }
                } else if (activeCoordTab === 'dms') {
                    const latDeg = document.getElementById('coord-dms-lat-deg').value.trim();
                    const latMin = document.getElementById('coord-dms-lat-min').value.trim();
                    const latSec = document.getElementById('coord-dms-lat-sec').value.trim();
                    const lngDeg = document.getElementById('coord-dms-lng-deg').value.trim();
                    const lngMin = document.getElementById('coord-dms-lng-min').value.trim();
                    const lngSec = document.getElementById('coord-dms-lng-sec').value.trim();
                    const latDirBtn = coordOverlay.querySelector('.coord-dir-toggle[data-dir-group="lat"] .coord-dir-btn.active');
                    const lngDirBtn = coordOverlay.querySelector('.coord-dir-toggle[data-dir-group="lng"] .coord-dir-btn.active');
                    if (!latDeg) { coordErr.textContent = 'Enter latitude degrees.'; return; }
                    if (!lngDeg) { coordErr.textContent = 'Enter longitude degrees.'; return; }
                    const latDir = latDirBtn ? latDirBtn.dataset.dir : 'N';
                    const lngDir = lngDirBtn ? lngDirBtn.dataset.dir : 'E';
                    lat = parseDMSValue(latDeg + ' ' + (latMin || '0') + ' ' + (latSec || '0') + ' ' + latDir);
                    lng = parseDMSValue(lngDeg + ' ' + (lngMin || '0') + ' ' + (lngSec || '0') + ' ' + lngDir);
                    if (lat === null || lng === null) { coordErr.textContent = 'Enter valid DMS values (min/sec 0-59).'; return; }
                    if (lat < -90 || lat > 90) { coordErr.textContent = 'Latitude out of range (0-90).'; return; }
                    if (lng < -180 || lng > 180) { coordErr.textContent = 'Longitude out of range (0-180).'; return; }
                } else if (activeCoordTab === 'utm') {
                    const zone = parseInt(document.getElementById('coord-utm-zone').value, 10);
                    const hemi = document.getElementById('coord-utm-hemi').value;
                    const easting = parseFloat(document.getElementById('coord-utm-easting').value);
                    const northing = parseFloat(document.getElementById('coord-utm-northing').value);
                    if (isNaN(zone) || zone < 1 || zone > 60) { coordErr.textContent = 'Zone must be between 1 and 60.'; return; }
                    if (hemi !== 'N' && hemi !== 'S') { coordErr.textContent = 'Select hemisphere (N or S).'; return; }
                    if (isNaN(easting) || easting < 100000 || easting > 900000) { coordErr.textContent = 'Easting must be 100000 – 900000.'; return; }
                    if (isNaN(northing) || northing < 0 || northing > 10000000) { coordErr.textContent = 'Northing must be 0 – 10000000.'; return; }
                    const res = utmToLatLng(zone, hemi, easting, northing);
                    lat = res.lat; lng = res.lng;
                    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) { coordErr.textContent = 'Converted coordinate is out of range.'; return; }
                }
                goToCoordinate(lat, lng, lat.toFixed(6) + ', ' + lng.toFixed(6));
                closeCoordDialog();
            }

            document.getElementById('coord-go').addEventListener('click', submitCoordDialog);
            // Enter key inside any input submits
            coordOverlay.querySelectorAll('input').forEach(inp => {
                inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitCoordDialog(); } });
            });

            // Layer panel open/close
            // Settings panel open/close
            const settingsPanel = document.getElementById('settings-panel');
            const settingsOverlay = document.getElementById('settings-overlay');
            function makeExpandableGroup(title, color, count, items) {
                var wrap = document.createElement('div');
                wrap.style.cssText = 'margin-bottom:8px;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;';

                var header = document.createElement('div');
                header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#fafafa;cursor:pointer;user-select:none;';
                header.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">' +
                    '<span style="font-size:12px;font-weight:700;color:' + color + ';text-transform:uppercase;letter-spacing:0.5px;">' + title + '</span>' +
                    '<span style="font-size:11px;background:#e0e0e0;color:#555;padding:1px 6px;border-radius:8px;">' + count + '</span></div>' +
                    '<span class="expand-arrow" style="font-size:14px;color:#999;transition:transform 0.2s;">&#9660;</span>';

                var body = document.createElement('div');
                body.style.cssText = 'display:none;padding:6px 8px 8px;';

                if (items.length === 0) {
                    body.innerHTML = '<div style="font-size:12px;color:#999;padding:4px 4px;">No active purchases</div>';
                } else {
                    items.forEach(function(item) {
                        var row = document.createElement('div');
                        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#f5f5f5;border-radius:8px;margin-bottom:4px;font-size:13px;';
                        row.innerHTML = item.html;
                        // Optional row click: navigate the map to the purchased region.
                        // Skips the click if the user actually tapped an interactive
                        // element inside (e.g. the subscription Cancel button).
                        if (typeof item.onClick === 'function') {
                            row.style.cursor = 'pointer';
                            row.addEventListener('click', function(e) {
                                if (e.target && e.target.closest && e.target.closest('button')) return;
                                item.onClick();
                            });
                        }
                        body.appendChild(row);
                    });
                }

                header.addEventListener('click', function() {
                    var isOpen = body.style.display !== 'none';
                    body.style.display = isOpen ? 'none' : 'block';
                    header.querySelector('.expand-arrow').style.transform = isOpen ? '' : 'rotate(180deg)';
                });

                wrap.appendChild(header);
                wrap.appendChild(body);
                return wrap;
            }

            window.makeExpandableGroup = makeExpandableGroup;   // reused by the Downloaded Maps list
            window.renderSettingsPurchases = renderSettingsPurchases;
            function renderSettingsPurchases() {
                var section = document.getElementById('settings-purchases-section');
                var subDiv = document.getElementById('settings-sub-purchases');
                var dpDiv = document.getElementById('settings-dp-purchases');
                var androidDiv = document.getElementById('settings-android-purchases');
                var villDiv = document.getElementById('settings-village-purchases');

                if (!currentUser || currentUser.isAnonymous) {
                    section.style.display = 'none';
                    return;
                }

                subDiv.innerHTML = '';
                dpDiv.innerHTML = '';
                androidDiv.innerHTML = '';
                villDiv.innerHTML = '';

                function calcDaysLeft(expiry) {
                    var ms = Math.max(0, expiry - Date.now());
                    var d = Math.floor(ms / 86400000);
                    var h = Math.floor((ms % 86400000) / 3600000);
                    var m = Math.floor((ms % 3600000) / 60000);
                    if (d > 0) return d + 'd ' + h + 'h';
                    if (h > 0) return h + 'h ' + m + 'm';
                    return m + 'm';
                }

                // Navigate the map to the centre of a purchased district / region.
                // Uses the first village in the district's villagesJSON as the
                // representative centre, then lets goToLocation() handle the pan/zoom.
                function goToPurchasedRegion(pid) {
                    if (!pid || !menuData || menuData.length === 0) return false;
                    var want = pid.toLowerCase().replace(/gst$/, '');
                    var wantNoPrefix = want.replace(/^district/, '');
                    for (var i = 0; i < menuData.length; i++) {
                        var m = menuData[i];
                        if (!m.productPurchaseID) continue;
                        var mpid = m.productPurchaseID.toLowerCase().replace(/gst$/, '');
                        var mpidNoPrefix = mpid.replace(/^district/, '');
                        if (mpid === want || mpidNoPrefix === wantNoPrefix) {
                            var villages = parseVillagesJSON(m.villagesJSON);
                            if (villages.length > 0) {
                                var centre = villages[0];
                                closeSettingsPanel();
                                goToLocation(centre.lat, centre.lng, m.district || m.state || 'Region', m.productPurchaseID);
                                return true;
                            }
                            break;
                        }
                    }
                    return false;
                }

                // Navigate the map to a purchased village by its name.
                function goToPurchasedVillage(vName) {
                    if (!vName) return false;
                    var item = villageDataByName && villageDataByName.get(vName);
                    if (!item && typeof villageLayerData !== 'undefined' && villageLayerData) {
                        for (var i = 0; i < villageLayerData.length; i++) {
                            if (villageLayerData[i] && villageLayerData[i].villageName === vName) {
                                item = villageLayerData[i];
                                break;
                            }
                        }
                    }
                    if (item) {
                        var centre = getVillageCenter(item);
                        if (centre) {
                            closeSettingsPanel();
                            goToLocation(centre.lat, centre.lng, vName, '');
                            return true;
                        }
                    }
                    return false;
                }

                // Split purchases into categories
                var subItems = [];
                var dpItems = [];
                var androidItems = [];

                activePurchases.forEach(function(val, pid) {
                    var district = findDistrictByPurchaseId(pid);
                    var name = district ? district.districtName : pid;

                    // Capture pid for the onClick closure.
                    var regionPid = pid;
                    var gotoHandler = function() { goToPurchasedRegion(regionPid); };

                    // Refunded entry — show with badge, no days left
                    if (val.refunded) {
                        var planLabel = val.plan === 'subscription' ? 'Subscription' : val.plan === 'professional' ? 'Pro Pass' : val.plan === 'web' ? 'Web Pass' : val.plan === 'override' ? 'Override' : '7-Day Pass';
                        var targetArr = val.plan === 'subscription' ? subItems : val.plan === 'professional' ? androidItems : dpItems;
                        targetArr.push({
                            _order: 9, // refunded always sinks to the bottom of its group
                            html: '<div style="flex:1;min-width:0;">' +
                                '<div style="font-weight:600;color:#999;text-decoration:line-through;">' + name + '</div>' +
                                '<div style="font-size:11px;color:#888;">' + planLabel + '</div>' +
                            '</div>' +
                            '<span style="font-size:10px;font-weight:600;color:#c62828;background:#FFEBEE;padding:2px 8px;border-radius:4px;">Refunded</span>',
                            onClick: gotoHandler
                        });
                        return;
                    }

                    var daysLeft = calcDaysLeft(val.expiry);
                    var daysColor = (val.expiry - Date.now()) < 86400000 ? '#c62828' : '#2E7D32';

                    if (val.plan === 'subscription') {
                        // Subscription — show status + cancel button
                        var sub = activeSubscriptions.get(pid);
                        var status = sub ? sub.status : 'active';
                        if (status === 'paused') status = 'cancelled'; // paused subs are treated as ended (backend collapses them too)
                        var statusColor = status === 'active' ? '#2E7D32' : status === 'cancelled' ? '#c62828' : '#EF6C00';
                        var statusLabel = status === 'active' ? 'Active' : status === 'cancelled' ? 'Cancelled' : status === 'halted' ? 'Payment Failed' : status.charAt(0).toUpperCase() + status.slice(1);

                        var inGrace = !!(sub && sub.graceAppliedThisCycle
                            && Number(sub.graceExpiry || 0) > Date.now());
                        // Renew is offered for any recoverable state (grace /
                        // halted / pending), matching the backend gate.
                        var needsRenew = inGrace || status === 'halted' || status === 'pending';

                        var btns = [];
                        if (needsRenew) {
                            btns.push('<button onclick="renewRegionSubscription(\'' + pid + '\', \'' + name.replace(/'/g, "\\'") + '\')" ' +
                                'style="padding:3px 10px;font-size:10px;font-weight:600;border:1px solid #2E7D32;color:#fff;background:#2E7D32;border-radius:4px;cursor:pointer;">Renew</button>');
                        }
                        if (status === 'active' || needsRenew) {
                            btns.push('<button onclick="cancelRegionSubscription(\'' + pid + '\', \'' + name.replace(/'/g, "\\'") + '\')" ' +
                                'style="padding:3px 10px;font-size:10px;font-weight:600;border:1px solid #c62828;color:#c62828;background:none;border-radius:4px;cursor:pointer;">Cancel</button>');
                        }
                        var cancelBtn = btns.length
                            ? '<div style="display:flex;gap:6px;margin-top:4px;">' + btns.join('') + '</div>'
                            : '';

                        // Ordering within Subscriptions: healthy first, terminal last
                        var statusOrder = status === 'active' ? 0 :
                                          status === 'halted' ? 1 :
                                          status === 'paused' ? 2 :
                                          status === 'completed' ? 4 :
                                          status === 'cancelled' ? 5 : 3;

                        subItems.push({
                            _order: statusOrder,
                            html: '<div style="flex:1;min-width:0;">' +
                                '<div style="font-weight:600;color:#333;">' + name + '</div>' +
                                '<div style="display:flex;align-items:center;gap:6px;margin-top:2px;">' +
                                    '<span style="font-size:10px;font-weight:600;color:#fff;background:' + statusColor + ';padding:1px 6px;border-radius:4px;">' + statusLabel + '</span>' +
                                    '<span style="font-size:11px;color:#888;">' + (function() { if (!sub || !sub.currentPeriodStart || !sub.currentPeriodEnd) return 'Weekly'; var days = Math.round((sub.currentPeriodEnd - sub.currentPeriodStart) / 86400000); return days <= 1 ? 'Daily' : days <= 7 ? 'Weekly' : days <= 31 ? 'Monthly' : days + '-Day'; })() + '</span>' +
                                '</div>' +
                                cancelBtn +
                            '</div>' +
                            '<span style="font-size:11px;font-weight:600;color:' + daysColor + ';" title="Subscriptions renew at the start of the day">' + formatSubscriptionCountdown(val.expiry, sub && sub.status) + '</span>',
                            onClick: gotoHandler
                        });
                    } else if (val.plan === 'professional') {
                        androidItems.push({
                            html: '<div style="flex:1;min-width:0;"><div style="font-weight:600;color:#333;">' + name + '</div><div style="font-size:11px;color:#888;">Pro Pass</div></div>' +
                                '<span style="font-size:11px;font-weight:600;color:' + daysColor + ';">' + daysLeft + ' left</span>',
                            onClick: gotoHandler
                        });
                    } else if (val.plan === 'web') {
                        dpItems.push({
                            html: '<div style="flex:1;min-width:0;"><div style="font-weight:600;color:#333;">' + name + '</div><div style="font-size:11px;color:#888;">Web Pass</div></div>' +
                                '<span style="font-size:11px;font-weight:600;color:' + daysColor + ';">' + daysLeft + ' left</span>',
                            onClick: gotoHandler
                        });
                    } else if (val.plan === 'override') {
                        dpItems.push({
                            html: '<div style="flex:1;min-width:0;"><div style="font-weight:600;color:#333;">' + name + '</div><div style="font-size:11px;color:#888;">Override</div></div>' +
                                '<span style="font-size:11px;font-weight:600;color:' + daysColor + ';">' + daysLeft + ' left</span>',
                            onClick: gotoHandler
                        });
                    } else {
                        // Default: 7-Day Pass (empty plan or unknown)
                        dpItems.push({
                            html: '<div style="flex:1;min-width:0;"><div style="font-weight:600;color:#333;">' + name + '</div><div style="font-size:11px;color:#888;">7-Day Pass</div></div>' +
                                '<span style="font-size:11px;font-weight:600;color:' + daysColor + ';">' + daysLeft + ' left</span>',
                            onClick: gotoHandler
                        });
                    }
                });

                // Recoverable subscriptions with NO purchase entry — a halted
                // sub's mirror gets expiry-revoked then deleted by
                // cleanupMyExpiredPurchases, so it never appears via
                // activePurchases above and the Subscriptions group would be
                // empty. Synthesize a row (status + Renew/Cancel) for any
                // recoverable sub (halted/pending/grace) that has no purchase
                // entry, so the customer can still see and renew it.
                activeSubscriptions.forEach(function(sub, pid) {
                    if (!sub || activePurchases.has(pid)) return;
                    var sStatus = sub.status;
                    var sInGrace = !!(sub.graceAppliedThisCycle
                        && Number(sub.graceExpiry || 0) > Date.now());
                    var sNeedsRenew = sInGrace || sStatus === 'halted' || sStatus === 'pending';
                    if (!sNeedsRenew) return;
                    var sDistrict = findDistrictByPurchaseId(pid);
                    var sName = sDistrict ? sDistrict.districtName : pid;
                    var sPid = pid;
                    var sNameEsc = sName.replace(/'/g, "\\'");
                    var sLabel = sStatus === 'halted' ? 'Payment Failed'
                        : sStatus === 'pending' ? 'Payment Pending'
                        : sStatus.charAt(0).toUpperCase() + sStatus.slice(1);
                    var sBtns = '<button onclick="renewRegionSubscription(\'' + sPid + '\', \'' + sNameEsc + '\')" '
                        + 'style="padding:3px 10px;font-size:10px;font-weight:600;border:1px solid #2E7D32;color:#fff;background:#2E7D32;border-radius:4px;cursor:pointer;">Renew</button>'
                        + '<button onclick="cancelRegionSubscription(\'' + sPid + '\', \'' + sNameEsc + '\')" '
                        + 'style="padding:3px 10px;font-size:10px;font-weight:600;border:1px solid #c62828;color:#c62828;background:none;border-radius:4px;cursor:pointer;">Cancel</button>';
                    subItems.push({
                        _order: sStatus === 'halted' ? 1 : 3,
                        html: '<div style="flex:1;min-width:0;">'
                            + '<div style="font-weight:600;color:#333;">' + sName + '</div>'
                            + '<div style="display:flex;align-items:center;gap:6px;margin-top:2px;">'
                            + '<span style="font-size:10px;font-weight:600;color:#fff;background:#EF6C00;padding:1px 6px;border-radius:4px;">' + sLabel + '</span>'
                            + '<span style="font-size:11px;color:#888;">Weekly</span>'
                            + '</div>'
                            + '<div style="display:flex;gap:6px;margin-top:4px;">' + sBtns + '</div>'
                            + '</div>',
                        onClick: function() { goToPurchasedRegion(sPid); }
                    });
                });

                // Stable sort each group so active entries rise to the top and
                // terminal states (cancelled, refunded) sink to the bottom.
                // Items pushed without _order default to 0 (treated as active).
                var byOrder = function(a, b) { return (a._order || 0) - (b._order || 0); };
                subItems.sort(byOrder);
                dpItems.sort(byOrder);
                androidItems.sort(byOrder);

                // Subscriptions group
                if (subItems.length > 0) {
                    subDiv.appendChild(makeExpandableGroup('Subscriptions', '#6A1B9A', subItems.length, subItems));
                }

                // Web / 7-Day Pass group
                if (dpItems.length > 0) {
                    dpDiv.appendChild(makeExpandableGroup('7-Day Pass', '#00796B', dpItems.length, dpItems));
                }

                // Android / Pro purchases
                if (androidItems.length > 0) {
                    androidDiv.appendChild(makeExpandableGroup('Android Purchases', '#E65100', androidItems.length, androidItems));
                }

                // Village purchases
                var villItems = [];
                villagePurchases.forEach(function(val, vName) {
                    var daysLeft = calcDaysLeft(val.expiry);
                    var capturedName = vName;
                    villItems.push({
                        html: '<div style="font-weight:600;color:#333;">' + vName + '</div>' +
                            '<span style="font-size:11px;font-weight:600;color:' + ((val.expiry - Date.now()) < 86400000 ? '#c62828' : '#2E7D32') + ';">' + daysLeft + ' left</span>',
                        onClick: function() { goToPurchasedVillage(capturedName); }
                    });
                });
                villDiv.appendChild(makeExpandableGroup('Village Add-On Plans', '#1565C0', villItems.length, villItems));

                section.style.display = 'block';
                document.getElementById('settings-no-purchases').style.display = 'none';
            }

            // ── Purchase History ──
            var histDiv = document.getElementById('settings-purchase-history');
            histDiv.innerHTML = '';
            if (purchaseHistory.length > 0) {
                var histItems = [];
                var dateFmt = function(ts) {
                    if (!ts) return '';
                    var d = new Date(ts);
                    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                };
                purchaseHistory.forEach(function(h) {
                    var eventLabel, badgeColor, badgeBg;
                    switch (h.event) {
                        case 'purchase': eventLabel = 'Purchased'; badgeColor = '#2E7D32'; badgeBg = '#E8F5E9'; break;
                        case 'subscription_started': eventLabel = 'Subscribed'; badgeColor = '#6A1B9A'; badgeBg = '#F3E5F5'; break;
                        case 'cancelled': eventLabel = 'Cancelled'; badgeColor = '#E65100'; badgeBg = '#FFF3E0'; break;
                        case 'refund': eventLabel = 'Refunded'; badgeColor = '#c62828'; badgeBg = '#FFEBEE'; break;
                        default: eventLabel = h.event || 'Unknown'; badgeColor = '#666'; badgeBg = '#F5F5F5';
                    }
                    // A Map Download is a one-off file, NOT a region pass. Now that the
                    // record carries the readable district name, "Purchased · Pune" would
                    // read exactly like a 7-day pass — so label the badge for what it is.
                    if (h.plan === 'download_map' || h.plan === 'download_credit' || h.plan === 'download_free') {
                        eventLabel = (h.plan === 'download_credit') ? 'Download (credit)' : 'Map download';
                        badgeColor = '#0277BD'; badgeBg = '#E1F5FE';
                    }
                    var name = h.regionName || h.productId || '';
                    var amountStr = h.amount ? ' — ₹' + h.amount : '';
                    histItems.push({
                        html: '<div style="display:flex;align-items:center;gap:8px;">' +
                            '<span style="font-size:10px;font-weight:600;color:' + badgeColor + ';background:' + badgeBg + ';padding:2px 8px;border-radius:4px;">' + eventLabel + '</span>' +
                            '<span style="font-weight:600;color:#333;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + name + '</span>' +
                        '</div>' +
                        '<div style="font-size:11px;color:#888;margin-top:2px;">' + dateFmt(h.timestamp) + amountStr + '</div>'
                    });
                });
                histDiv.appendChild(makeExpandableGroup('Purchase History', '#78909C', histItems.length, histItems));
                section.style.display = 'block';
            }

            document.getElementById('btn-settings').addEventListener('click', function() {
                settingsPanel.classList.add('open');
                settingsOverlay.classList.add('open');
                renderSettingsPurchases();
                // Hide floating sign-in button while settings is open
                var fsb = document.getElementById('floating-signin-btn');
                if (fsb) fsb.style.display = 'none';
            });

            // Plan card carousel: update dots + arrow visibility on scroll
            var pdScroll = document.getElementById('pd-cards-scroll');
            if (pdScroll) {
                pdScroll.addEventListener('scroll', function() {
                    var scrollLeft = pdScroll.scrollLeft;
                    var cardWidth = pdScroll.querySelector('.pd-plan-card')?.offsetWidth || 260;
                    var idx = Math.round(scrollLeft / (cardWidth + 12));
                    var dot0 = document.getElementById('pd-dot-0');
                    var dot1 = document.getElementById('pd-dot-1');
                    if (dot0 && dot1) {
                        dot0.className = idx === 0 ? 'pd-dot pd-dot-active' : 'pd-dot';
                        dot1.className = idx >= 1 ? 'pd-dot pd-dot-active' : 'pd-dot';
                    }
                });
            }
            function closeSettingsPanel() {
                settingsPanel.classList.remove('open');
                settingsOverlay.classList.remove('open');
                // Restore floating sign-in button if not signed in
                var fsb = document.getElementById('floating-signin-btn');
                if (fsb && (!currentUser || currentUser.isAnonymous)) fsb.style.display = 'flex';
            }
            document.getElementById('settings-panel-close').addEventListener('click', closeSettingsPanel);
            settingsOverlay.addEventListener('click', closeSettingsPanel);
            // Settings panel account buttons
            document.getElementById('settings-signin-btn').addEventListener('click', function() {
                closeSettingsPanel();
                triggerGoogleSignIn();
            });
            document.getElementById('settings-signout-btn').addEventListener('click', function() {
                closeSettingsPanel();
                document.getElementById('signout-dialog-overlay').classList.add('open');
            });

            document.getElementById('settings-share-btn').addEventListener('click', function() {
                var shareData = {
                    title: 'Development Plan GIS - MapMagician',
                    text: 'View development plan maps overlaid on satellite imagery.',
                    url: 'https://maps.mapmagician.in'
                };
                if (navigator.share) {
                    navigator.share(shareData).catch(function() {});
                } else if (navigator.clipboard) {
                    navigator.clipboard.writeText(shareData.url).then(function() {
                        alert('Link copied to clipboard!');
                    });
                }
                closeSettingsPanel();
            });
            document.getElementById('settings-install-btn').addEventListener('click', function() {
                closeSettingsPanel();
                openInstallInfo();
            });

            // Stamp the running JS version into the Settings header (see APP_VERSION above).
            var _verEl = document.getElementById('settings-version');
            if (_verEl) _verEl.textContent = ': Ver -' + APP_VERSION;

            document.getElementById('settings-video-tutorial').addEventListener('click', function() {
                closeSettingsPanel();
                openTutorialVideo();
            });
            document.getElementById('settings-contact-support').addEventListener('click', function() {
                closeSettingsPanel();
                openSupportForm(null, false);
            });
            document.getElementById('settings-clear-cache').addEventListener('click', function() {
                closeSettingsPanel();
                Promise.all([
                    caches.keys().then(function(names) {
                        return Promise.all(names.map(function(n) { return caches.delete(n); }));
                    }),
                    navigator.serviceWorker.getRegistrations().then(function(regs) {
                        return Promise.all(regs.map(function(r) { return r.unregister(); }));
                    }),
                    new Promise(function(resolve) {
                        var req = indexedDB.deleteDatabase('mapmagician_geojson');
                        req.onsuccess = resolve; req.onerror = resolve; req.onblocked = resolve;
                    }),
                    new Promise(function(resolve) {
                        var req = indexedDB.deleteDatabase('mapmagician_tiles');
                        req.onsuccess = resolve; req.onerror = resolve; req.onblocked = resolve;
                    }),
                    new Promise(function(resolve) {
                        try {
                            localStorage.removeItem('layer_dp');
                            localStorage.removeItem('layer_village');
                            localStorage.removeItem('layer_olddp');
                            localStorage.removeItem('solapur_overlay_v1');
                            localStorage.removeItem('layer_district_bbox');
                            // Stale entry from removed reverseGeocodeDistrict path —
                            // sweep on existing users so the key doesn't linger.
                            localStorage.removeItem('geocoder_cache');
                        } catch(e) {}
                        resolve();
                    })
                ]).then(function() {
                    alert('Cache cleared! The page will reload.');
                    location.reload(true);
                }).catch(function() {
                    alert('Cache cleared! The page will reload.');
                    location.reload(true);
                });
            });

            // Layer panel open/close
            const layerPanel = document.getElementById('layer-panel');
            const layerOverlay = document.getElementById('layer-overlay');
            document.getElementById('btn-layers').addEventListener('click', function() {
                layerPanel.classList.add('open');
                layerOverlay.classList.add('open');
            });
            function closeLayerPanel() {
                layerPanel.classList.remove('open');
                layerOverlay.classList.remove('open');
            }
            document.getElementById('layer-panel-close').addEventListener('click', closeLayerPanel);
            layerOverlay.addEventListener('click', closeLayerPanel);

            // Legend panel open/close. The pill toggles, matching the other stateful
            // pills (.pill-btn.active), while the X and the dimmer only close.
            const legendPanel = document.getElementById('legend-panel');
            const legendBtn = document.getElementById('btn-legend');
            function openLegendPanel() {
                _legendOpen = true;
                // Only one bottom sheet at a time, as on Android. Hidden, not
                // dismissed — the announcement survives and returns on the next load.
                nrHideSheet();
                renderLegend();             // paint before the slide-in, not after
                legendPanel.classList.add('open');
                legendBtn.classList.add('active');
                try { mmAnalytics.event('legend_open', { legend: _legendMountedKey || 'none' }); } catch (e) {}
            }
            function closeLegendPanel() {
                _legendOpen = false;
                legendPanel.classList.remove('open');
                legendBtn.classList.remove('active');
            }
            legendBtn.addEventListener('click', function() {
                if (_legendOpen) closeLegendPanel(); else openLegendPanel();
            });
            document.getElementById('legend-panel-close').addEventListener('click', closeLegendPanel);
            // With no dimmer to click away on, Esc is the desktop escape hatch
            // (mobile has swipe-down and Back).
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && _legendOpen) closeLegendPanel();
            });

            // Swipe-down-to-dismiss on the mobile bottom sheet, mirroring the Android
            // sheet where any downward drag snaps it straight to hidden. Bound to the
            // grabber only, so a drag never fights the scrolling legend image below it.
            // On desktop the grabber is display:none and this is dead weight.
            (function wireLegendSheetDrag() {
                const grabber = document.getElementById('legend-grabber');
                if (!grabber || !window.PointerEvent) return;
                let startY = 0, dy = 0, dragging = false;
                grabber.addEventListener('pointerdown', function(e) {
                    dragging = true; startY = e.clientY; dy = 0;
                    legendPanel.classList.add('dragging');
                    try { grabber.setPointerCapture(e.pointerId); } catch (err) {}
                });
                grabber.addEventListener('pointermove', function(e) {
                    if (!dragging) return;
                    dy = Math.max(0, e.clientY - startY);   // down only; no rubber-banding up
                    legendPanel.style.transform = 'translateY(' + dy + 'px)';
                });
                function endLegendDrag() {
                    if (!dragging) return;
                    dragging = false;
                    legendPanel.classList.remove('dragging');
                    legendPanel.style.transform = '';       // hand control back to the CSS class
                    if (dy > 60) closeLegendPanel();
                }
                grabber.addEventListener('pointerup', endLegendDrag);
                grabber.addEventListener('pointercancel', endLegendDrag);
            })();

            // --- Download Map (Android plan-download port; logic lives after CanvasMapType) ---
            // Every tap gets the explainer (sample sheet + what the output is) until the user
            // ticks "Don't show again" — only that tick suppresses it. The in-page flag mirrors
            // the stored one so the choice still holds for the session if localStorage throws;
            // it must NOT be set merely because the dialog was shown, or the checkbox becomes
            // a no-op and the explainer appears exactly once per load either way.
            var DLMAP_INTRO_KEY = 'mm_dlmap_intro_seen';
            var _dlmapIntroDismissed = false;
            document.getElementById('btn-download-map').addEventListener('click', function() {
                try { mmAnalytics.event('download_map_open', {}); } catch (e) {}
                var seen = _dlmapIntroDismissed;
                try { seen = seen || localStorage.getItem(DLMAP_INTRO_KEY) === '1'; } catch (e) {}
                if (!seen) {
                    var img = document.getElementById('dlmap-intro-sample');
                    if (!img.src) img.src = img.getAttribute('data-src');   // lazy — first open only
                    document.getElementById('dlmap-intro-overlay').classList.add('open');
                    return;
                }
                startDownloadMapFlow();
            });
            document.getElementById('dlmap-intro-cancel').addEventListener('click', function() {
                document.getElementById('dlmap-intro-overlay').classList.remove('open');
            });
            document.getElementById('dlmap-intro-continue').addEventListener('click', function() {
                if (document.getElementById('dlmap-intro-dontshow').checked) {
                    _dlmapIntroDismissed = true;
                    try { localStorage.setItem(DLMAP_INTRO_KEY, '1'); } catch (e) {}
                }
                document.getElementById('dlmap-intro-overlay').classList.remove('open');
                startDownloadMapFlow();
            });
            document.getElementById('dlmap-vf-proceed').addEventListener('click', _dlmapProceedCapture);
            document.getElementById('dlmap-vf-cancel').addEventListener('click', _dlmapCloseViewfinder);
            // Viewfinder +/- : tap = 0.15-zoom nudge, HOLD = smooth glide. Uses
            // fractional setZoom — wheel/pinch move in whole steps, which is why
            // framing felt imprecise. Capture itself still rounds (cz stays int).
            function _dlmapHoldZoom(btnId, dir) {
                var zbtn = document.getElementById(btnId);
                if (!zbtn) return;
                var timer = null;
                function step(dz) {
                    var z = Math.max(3, Math.min(21, map.getZoom() + dz));
                    map.setZoom(z);
                }
                function stop() { if (timer) { clearInterval(timer); timer = null; } }
                zbtn.addEventListener('pointerdown', function (e) {
                    e.preventDefault();
                    zbtn.setPointerCapture(e.pointerId);
                    step(dir * 0.15);
                    timer = setInterval(function () { step(dir * 0.07); }, 60);
                });
                zbtn.addEventListener('pointerup', stop);
                zbtn.addEventListener('pointercancel', stop);
                zbtn.addEventListener('lostpointercapture', stop);
            }
            _dlmapHoldZoom('dlmap-zoom-in', 1);
            _dlmapHoldZoom('dlmap-zoom-out', -1);
            // Annotate — the whole feature lives in maps-annotations.js, fetched on
            // the FIRST tap only (lazy: start time is untouched). ?v= rides the app
            // version so a deploy invalidates it in lockstep with this file.
            var _annLoading = null;
            function loadAnnotations() {
                if (window.mmAnnotations) return Promise.resolve(window.mmAnnotations);
                if (_annLoading) return _annLoading;
                _annLoading = new Promise(function (resolve, reject) {
                    var sc = document.createElement('script');
                    sc.src = 'maps-annotations.js?v=' + APP_VERSION;
                    sc.onload = function () {
                        if (window.mmAnnotations) resolve(window.mmAnnotations);
                        else { _annLoading = null; reject(new Error('annotations init failed')); }
                    };
                    sc.onerror = function () { _annLoading = null; reject(new Error('annotations load failed')); };
                    document.head.appendChild(sc);
                });
                return _annLoading;
            }
            // While the lazy JS downloads the button says so and further taps are
            // swallowed — a double tap used to queue openSheet twice and stack
            // two copies of the dialog.
            var _annOpening = false;
            function _annRun(btn, busyLabel, action) {
                if (_annOpening) return;
                var loaded = !!window.mmAnnotations;
                if (!loaded) {
                    _annOpening = true;
                    btn.disabled = true;
                    if (busyLabel) btn.textContent = busyLabel;
                    btn.style.opacity = '0.6';
                }
                function restore() {
                    _annOpening = false;
                    btn.disabled = false;
                    if (busyLabel) btn.textContent = 'Annotate';
                    btn.style.opacity = '';
                }
                loadAnnotations().then(function (m) {
                    restore();
                    action(m);
                }).catch(function (e) {
                    restore();
                    console.error('annotate load failed:', e);
                    _dlmapToast('Could not load the annotate tools — check your connection');
                });
            }
            var _annBtn = document.getElementById('btn-annotate');
            if (_annBtn) _annBtn.addEventListener('click', function () {
                try { mmAnalytics.event('annotate_open', {}); } catch (e) {}
                _annRun(_annBtn, 'Opening…', function (m) { m.openSheet(); });
            });
            // My-annotations fab (above the Layers fab): expands the annotation
            // layers dock, same lazy module.
            var _annLayersBtn = document.getElementById('btn-my-annotations');
            if (_annLayersBtn) _annLayersBtn.addEventListener('click', function () {
                try { mmAnalytics.event('annotate_layers_open', {}); } catch (e) {}
                _annRun(_annLayersBtn, null, function (m) { m.toggleLayersDock(); });
            });
            document.getElementById('dlmap-unowned-cancel').addEventListener('click', function() {
                document.getElementById('dlmap-unowned-overlay').classList.remove('open');
            });
            document.getElementById('dlmap-unowned-continue').addEventListener('click', function() {
                document.getElementById('dlmap-unowned-overlay').classList.remove('open');
                _dlmapUnownedWarned = true;   // one warning per viewfinder session
                try { mmAnalytics.event('download_map_basic_chosen', { pid: _dlmapUnownedPid }); } catch (e) {}
                _dlmapProceedCapture();
            });
            // "View plans": abandon the capture and hand over to the normal paywall for
            // the first unowned sheet. The viewfinder must close too — leaving it up
            // behind the purchase dialog strands the camera in fractional-zoom mode.
            document.getElementById('dlmap-unowned-plans').addEventListener('click', function() {
                document.getElementById('dlmap-unowned-overlay').classList.remove('open');
                _dlmapCloseViewfinder();
                var d = _dlmapUnownedPid ? findDistrictByPurchaseId(_dlmapUnownedPid) : null;
                if (d && d.productPurchaseID) showZoomRestrictionDialog(d);
                else _dlmapToast('Open Browse Regions to see the plans for this area');
                try { mmAnalytics.event('download_map_view_plans', { pid: _dlmapUnownedPid }); } catch (e) {}
            });
            document.getElementById('dlmap-progress-cancel').addEventListener('click', function() {
                if (_dlmapSession && _dlmapSession.abortCtrl) _dlmapSession.abortCtrl.abort();
                document.getElementById('dlmap-progress-overlay').classList.remove('open');
            });
            let _dlmapCaptionTimer = null;
            document.getElementById('dlmap-caption').addEventListener('input', function() {
                clearTimeout(_dlmapCaptionTimer);
                _dlmapCaptionTimer = setTimeout(_dlmapRenderPreview, 300);
            });
            document.getElementById('dlmap-scalebar-opt').addEventListener('change', function() {
                _dlmapRenderPreview();          // recompose from the kept stitch — cheap
            });
            // Sharpness loupe: press-and-hold (instant with a mouse) anywhere on the
            // preview shows the true pixels of the paid file at that spot, and follows
            // the pointer while held. Until a patch lands the loupe magnifies the
            // preview itself, so it always answers instantly and the sharp pixels
            // paint over when ready (fetched on demand by _dlmapBuildSamplePatch).
            (function() {
                var wrap = document.getElementById('dlmap-preview-wrap');
                var loupe = document.getElementById('dlmap-loupe');
                var cnv = document.getElementById('dlmap-loupe-canvas');
                var lab = document.getElementById('dlmap-loupe-label');
                if (!wrap || !loupe || !cnv || !lab) return;
                var active = false, holdTimer = null, fetchTimer = null, lastEv = null, downX = 0, downY = 0;
                function hide() {
                    active = false;
                    clearTimeout(holdTimer); holdTimer = null;
                    clearTimeout(fetchTimer); fetchTimer = null;
                    loupe.style.display = 'none';
                }
                _dlmapLoupeHide = hide;
                // Pointer position -> sheet px (clamped into the map window) + img-local px.
                function sheetPoint(ev) {
                    var s = _dlmapSession;
                    if (!s || !s.sample) return null;
                    var r = document.getElementById('dlmap-preview-img').getBoundingClientRect();
                    if (!r.width || !r.height) return null;
                    var sp = s.sample;
                    return {
                        rx: ev.clientX - r.left, ry: ev.clientY - r.top, imgW: r.width, imgH: r.height,
                        x: Math.max(sp.dx, Math.min((ev.clientX - r.left) / r.width * DLMAP_TEMPLATE_W,
                                                    sp.dx + sp.rect.w * sp.scale)),
                        y: Math.max(sp.dy, Math.min((ev.clientY - r.top) / r.height * DLMAP_TEMPLATE_H,
                                                    sp.dy + sp.rect.h * sp.scale))
                    };
                }
                function draw(s, pt) {
                    var sp = s.sample, w = cnv.width, h = cnv.height;
                    var ctx = cnv.getContext('2d');
                    var vx = pt.x - w / 2, vy = pt.y - h / 2;
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, w, h);
                    // Base layer: the preview sheet's own pixels at 1:1 (same sheet-px
                    // space as the patches, so swapping them in is apples-to-apples).
                    if (s.finalCanvas) ctx.drawImage(s.finalCanvas, vx, vy, w, h, 0, 0, w, h);
                    var sharp = false;
                    for (var i = 0; i < sp.patches.length; i++) {
                        var p = sp.patches[i];
                        var ix0 = Math.max(vx, p.sheetX), iy0 = Math.max(vy, p.sheetY);
                        var ix1 = Math.min(vx + w, p.sheetX + p.canvas.width);
                        var iy1 = Math.min(vy + h, p.sheetY + p.canvas.height);
                        if (ix1 <= ix0 || iy1 <= iy0) continue;
                        ctx.drawImage(p.canvas, ix0 - p.sheetX, iy0 - p.sheetY, ix1 - ix0, iy1 - iy0,
                                      ix0 - vx, iy0 - vy, ix1 - ix0, iy1 - iy0);
                        if (pt.x >= p.sheetX && pt.x <= p.sheetX + p.canvas.width &&
                            pt.y >= p.sheetY && pt.y <= p.sheetY + p.canvas.height) sharp = true;
                    }
                    var k = _dlmapSampleKeyAt(sp, sp.rect.left + (pt.x - sp.dx) / sp.scale,
                                                  sp.rect.top + (pt.y - sp.dy) / sp.scale).key;
                    lab.textContent = sharp ? 'Actual sharpness of your download'
                        : sp.pending[k] ? 'Loading true detail…'
                        : sp.failed[k] ? 'No plan detail at this spot'
                        : sp.jobsUsed >= DLMAP_SAMPLE_SESSION_JOBS ? 'Sample limit reached — preview quality'
                        : 'Loading true detail…';
                }
                function place(pt) {
                    var half = (loupe.offsetWidth || 240) / 2;
                    var lx = Math.max(half, Math.min(pt.rx, pt.imgW - half));
                    var ly = pt.ry - (half + 46);              // float above the finger
                    if (ly < half + 4) ly = pt.ry + half + 46; // near the top edge: flip below
                    loupe.style.left = lx + 'px';
                    loupe.style.top = Math.max(half, Math.min(ly, pt.imgH - half)) + 'px';
                }
                function update(ev) {
                    var s = _dlmapSession;
                    if (!active || !s || s.phase !== 'preview' || !s.sample) return;
                    var pt = sheetPoint(ev);
                    if (!pt) return;
                    place(pt);
                    draw(s, pt);
                }
                function requestPatchAt(ev) {
                    var s = _dlmapSession;
                    if (!active || !s || !s.sample) return;
                    var pt = sheetPoint(ev);
                    if (!pt) return;
                    var sp = s.sample;
                    var pr = _dlmapBuildSamplePatch(s, sp.rect.left + (pt.x - sp.dx) / sp.scale,
                                                       sp.rect.top + (pt.y - sp.dy) / sp.scale);
                    if (pr && typeof pr.then === 'function') pr.then(function() {
                        if (active && lastEv) update(lastEv);  // sharp pixels paint in when ready
                    });
                }
                function activate(ev) {
                    active = true;
                    loupe.style.display = 'block';
                    update(ev);
                    requestPatchAt(ev);
                }
                wrap.addEventListener('pointerdown', function(ev) {
                    var s = _dlmapSession;
                    if (!s || s.phase !== 'preview' || !s.sample) return;
                    lastEv = ev; downX = ev.clientX; downY = ev.clientY;
                    if (ev.pointerType === 'mouse') { activate(ev); ev.preventDefault(); }
                    // Touch: require a real hold, so a plain swipe still scrolls the dialog.
                    else holdTimer = setTimeout(function() { holdTimer = null; if (lastEv) activate(lastEv); }, 260);
                });
                wrap.addEventListener('pointermove', function(ev) {
                    lastEv = ev;
                    if (holdTimer && (Math.abs(ev.clientX - downX) > 12 || Math.abs(ev.clientY - downY) > 12)) {
                        clearTimeout(holdTimer); holdTimer = null;    // it became a scroll, not a hold
                    }
                    if (active) {
                        update(ev);
                        // Fetch only when the finger pauses, not per pixel of movement.
                        clearTimeout(fetchTimer);
                        fetchTimer = setTimeout(function() { if (lastEv) requestPatchAt(lastEv); }, 180);
                    }
                });
                wrap.addEventListener('pointerup', hide);
                wrap.addEventListener('pointercancel', hide);
                wrap.addEventListener('pointerleave', hide);
                // Once the loupe is up, finger drags move IT — not the dialog scroll.
                wrap.addEventListener('touchmove', function(ev) { if (active) ev.preventDefault(); }, { passive: false });
                // Long-press must pop the loupe, not the image-save context menu.
                wrap.addEventListener('contextmenu', function(ev) { ev.preventDefault(); });
            })();
            document.getElementById('dlmap-cancel-btn').addEventListener('click', _dlmapCloseDialog);
            document.getElementById('dlmap-pay-btn').addEventListener('click', function() {
                var s = _dlmapSession;
                if (!s || s.running) return;
                try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) {}
                if (s.phase === 'preview') {
                    // Payment sits HERE — before any full-quality tile is fetched, so an
                    // unpaid preview only ever costs the low-res tile set. The button
                    // locks into "Processing…" until the checkout/next stage takes over.
                    _dlmapSetPayBusy(true);
                    _dlmapStartPayment();
                    return;
                }
                if (!s.blob) return;              // 'final': re-save the already-rendered file
                var a = document.createElement('a');
                a.href = s.previewUrl;
                a.download = _dlmapFileName();
                document.body.appendChild(a);
                a.click();
                a.remove();
                _dlmapFlashSaved();
                _dlmapToast('Saved to your Downloads folder');
            });
            _dlmapRenderHistory();
            document.getElementById('btn-settings').addEventListener('click', _dlmapRenderHistory);
            // Get/delete buttons live inside re-rendered innerHTML — delegate on the container.
            document.getElementById('dlmap-history-list').addEventListener('click', function(e) {
                var t = e.target;
                if (!t || !t.getAttribute) return;
                var regenTs = t.getAttribute('data-dlmap-regen');
                var delTs = t.getAttribute('data-dlmap-del');
                if (delTs) {
                    _dlmapHistoryWrite(_dlmapHistoryList().filter(function(r) { return String(r.ts) !== delTs; }));
                    _dlmapRenderHistory();
                    return;
                }
                if (regenTs) {
                    var rec = _dlmapHistoryMine().filter(function(r) { return String(r.ts) === regenTs; })[0];
                    if (rec) _dlmapRegenerate(rec);
                }
            });

            // GPS button — continuous location tracking (3-state: off → following → tracking → off)
            let gpsWatchId = null;
            let gpsMarker = null;
            let gpsAccuracyCircle = null;
            let gpsHeadingMarker = null;
            let gpsFollowing = false;   // true = auto-center map on updates
            let gpsPanListener = null;  // listener to detect user pan
            const gpsBtn = document.getElementById('btn-gps');

            function setGpsButtonState(state) {
                gpsBtn.classList.remove('gps-following', 'gps-tracking');
                if (state === 'following') gpsBtn.classList.add('gps-following');
                else if (state === 'tracking') gpsBtn.classList.add('gps-tracking');
            }

            function stopGpsTracking() {
                if (gpsWatchId !== null) {
                    navigator.geolocation.clearWatch(gpsWatchId);
                    gpsWatchId = null;
                }
                if (gpsMarker) { gpsMarker.setMap(null); gpsMarker = null; }
                if (gpsAccuracyCircle) { gpsAccuracyCircle.setMap(null); gpsAccuracyCircle = null; }
                if (gpsHeadingMarker) { gpsHeadingMarker.setMap(null); gpsHeadingMarker = null; }
                if (gpsPanListener) { google.maps.event.removeListener(gpsPanListener); gpsPanListener = null; }
                gpsFollowing = false;
                setGpsButtonState('off');
            }

            let gpsToastTimer = null;
            function showGpsToast(text, color) {
                const toast = document.getElementById('unlock-toast');
                const icon = toast.querySelector('svg');
                document.getElementById('unlock-toast-text').textContent = text;
                toast.style.background = color || '#2E7D32';
                toast.classList.add('show');
                if (gpsToastTimer) clearTimeout(gpsToastTimer);
                gpsToastTimer = setTimeout(function() { toast.classList.remove('show'); }, 3000);
            }

            function startGpsTracking() {
                gpsFollowing = true;
                setGpsButtonState('following');
                showGpsToast('Locating...', '#1976D2');

                // Detect user pan to switch from following → tracking
                gpsPanListener = map.addListener('dragstart', function() {
                    if (gpsWatchId !== null && gpsFollowing) {
                        gpsFollowing = false;
                        setGpsButtonState('tracking');
                    }
                });

                gpsWatchId = navigator.geolocation.watchPosition(function(pos) {
                    const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                    const accuracy = pos.coords.accuracy;
                    const heading = pos.coords.heading;

                    if (!gpsMarker) {
                        // First fix — create blue dot + accuracy circle
                        gpsMarker = new google.maps.Marker({
                            position: loc, map: map,
                            icon: {
                                path: google.maps.SymbolPath.CIRCLE,
                                scale: 8,
                                fillColor: '#4285F4', fillOpacity: 1,
                                strokeColor: '#fff', strokeWeight: 3
                            },
                            zIndex: 2000, clickable: false,
                            title: 'My Location'
                        });
                        gpsAccuracyCircle = new google.maps.Circle({
                            map: map, center: loc,
                            radius: accuracy,
                            fillColor: '#4285F4', fillOpacity: 0.1,
                            strokeColor: '#4285F4', strokeOpacity: 0.25, strokeWeight: 1,
                            clickable: false, zIndex: 1
                        });
                        map.setCenter(loc);
                        // Check if the located region is purchased before zooming past free limit
                        var locDistrict = findDistrictAtCenter();
                        var regionPurchased = locDistrict && hasPurchase(locDistrict.productPurchaseID);
                        if (regionPurchased) {
                            if (map.getZoom() < 16) map.setZoom(17);
                        } else {
                            if (map.getZoom() < MAX_FREE_ZOOM - 1) map.setZoom(MAX_FREE_ZOOM - 1);
                        }
                        showGpsToast('Location found', '#2E7D32');
                    } else {
                        gpsMarker.setPosition(loc);
                        gpsAccuracyCircle.setCenter(loc);
                        gpsAccuracyCircle.setRadius(accuracy);
                    }

                    // Heading indicator (cone/arrow)
                    if (heading !== null && !isNaN(heading) && heading >= 0) {
                        if (!gpsHeadingMarker) {
                            gpsHeadingMarker = new google.maps.Marker({
                                position: loc, map: map,
                                icon: {
                                    path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                                    scale: 5,
                                    fillColor: '#4285F4', fillOpacity: 0.7,
                                    strokeColor: '#fff', strokeWeight: 1,
                                    rotation: heading,
                                    anchor: new google.maps.Point(0, 5)
                                },
                                zIndex: 1999, clickable: false
                            });
                        } else {
                            gpsHeadingMarker.setPosition(loc);
                            const icon = gpsHeadingMarker.getIcon();
                            icon.rotation = heading;
                            gpsHeadingMarker.setIcon(icon);
                        }
                    }

                    if (gpsFollowing) map.setCenter(loc);

                }, function(err) {
                    showGpsToast('Location access denied', '#C62828');
                    stopGpsTracking();
                }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 });
            }

            gpsBtn.addEventListener('click', function() {
                if (!navigator.geolocation) { updateStatus("Geolocation not supported"); return; }

                if (gpsWatchId !== null && gpsFollowing) {
                    // Following → switch to tracking only
                    gpsFollowing = false;
                    setGpsButtonState('tracking');
                    showGpsToast('Tracking location', '#1565C0');
                } else if (gpsWatchId !== null && !gpsFollowing) {
                    // Tracking → stop
                    stopGpsTracking();
                    showGpsToast('GPS tracking stopped', '#555');
                } else {
                    // Off → start following
                    startGpsTracking();
                }
            });

            // Fullscreen button
            document.getElementById('btn-fullscreen').addEventListener('click', function() {
                if (document.fullscreenElement) {
                    document.exitFullscreen();
                } else {
                    document.documentElement.requestFullscreen();
                }
            });
            document.addEventListener('fullscreenchange', function() {
                const icon = document.getElementById('fullscreen-icon');
                if (document.fullscreenElement) {
                    icon.innerHTML = '<polyline points="4,14 4,20 10,20"/><polyline points="20,10 20,4 14,4"/><polyline points="14,20 20,20 20,14"/><polyline points="10,4 4,4 4,10"/>';
                } else {
                    icon.innerHTML = '<polyline points="15,3 21,3 21,9"/><polyline points="9,21 3,21 3,15"/><polyline points="21,15 21,21 15,21"/><polyline points="3,9 3,3 9,3"/>';
                }
            });

            // Add-On Maps button
            document.getElementById('btn-addon-maps').addEventListener('click', function() {
                showAddonMapsPanel();
            });

            // Old Maps toggle -- switches between new DP and old DP (mutual exclusion)
            document.getElementById('btn-old-maps').addEventListener('click', function() {
                isShowingOldMaps = !isShowingOldMaps;
                updateOldMapsButtonVisibility();   // its words (and it stays while the old plans are on)
                this.classList.toggle('active', isShowingOldMaps);

                // Clear both DP tile sets
                clearAllLayersOfType(dpOverlays);
                clearAllLayersOfType(oldDPOverlays);
                dpTileStatus = Array(dpLayerData.length).fill(false);
                oldDPTileStatus = Array(oldDPLayerData.length).fill(false);

                if (isDPLayerVisible) loadTilesBasedOnViewport();
                _overviewRefresh();
                _overviewMaybeLoad();
            });

            // DP layer toggle -- controls whichever DP set is currently active
            document.getElementById('dp-layer').addEventListener('change', function() {
                isDPLayerVisible = this.checked;
                clearAllLayersOfType(dpOverlays);
                clearAllLayersOfType(oldDPOverlays);
                dpTileStatus = Array(dpLayerData.length).fill(false);
                oldDPTileStatus = Array(oldDPLayerData.length).fill(false);
                if (isDPLayerVisible) {
                    if (isShowingOldMaps) {
                        if (!oldDPDataLoaded) fetchOldDPLayerData();
                        else loadTilesBasedOnViewport();
                    } else {
                        // Route through _startDpMonolith so this respects (and cancels)
                        // the deferral rather than racing the ceiling timer.
                        if (!dpDataLoaded) _startDpMonolith('old-maps-toggle');
                        else loadTilesBasedOnViewport();
                    }
                }
                _overviewRefresh();
                _overviewMaybeLoad();
            });

            document.getElementById('village-layer').addEventListener('change', function() {
                isVillageLayerVisible = this.checked;
                clearAllLayersOfType(villageOverlays);
                if (isVillageLayerVisible) {
                    if (!villageDataLoaded) fetchVillageLayerData();
                    else { villageTileStatus = Array(villageLayerData.length).fill(false); loadTilesBasedOnViewport(); }
                    if (villageDataByName.size === 0 && villageLayerData.length > 0) createVillageMarkers();
                    fetchVillagePurchases();
                    updateVillageMarkerVisibility();
                } else {
                    villageMarkers.forEach(function(m) { m.setMap(null); });
                    updateAddonButtonVisibility();
                }
            });

            document.getElementById('village-boundary-layer').addEventListener('change', function() {
                isVillageBoundaryEnabled = this.checked;
                if (isVillageBoundaryEnabled) {
                    loadGeoJsonForViewport();
                    maybeLoadSolapurOverlay();
                } else {
                    _removeAllVillagePolylines();
                    solapurLabelOverlays.forEach(function(ov) { ov.setMap(null); });
                    solapurLabelOverlays = [];
                    solapurTpSchemeLines.forEach(function(pl) { pl.setMap(null); });
                    solapurTpSchemeLines = [];
                    solapurOverlayLoadStarted = false;
                    solapurOverlayLoaded = false;
                }
            });

            // Sync opacity sliders (layer panel + info strip)
            const opacityPanel = document.getElementById('opacity-slider');
            const opacityInfo = document.getElementById('info-opacity-slider');
            const opacityValue = document.getElementById('opacity-value');
            const opacityLabel = document.getElementById('opacity-strip-label');

            function applyOpacity(value) {
                currentOpacity = value / 100;
                opacityValue.textContent = value + '%';
                opacityLabel.textContent = value + '%';
                opacityPanel.value = value;
                opacityInfo.value = value;
                updateOverlayOpacity(dpOverlays, currentOpacity);
                updateOverlayOpacity(villageOverlays, currentOpacity);
                updateOverlayOpacity(oldDPOverlays, currentOpacity);
                if (_overviewMapType) _overviewMapType.setOpacity(currentOpacity);
            }
            opacityPanel.addEventListener('input', function() { applyOpacity(this.value); });
            opacityInfo.addEventListener('input', function() { applyOpacity(this.value); });

            // Copy coordinates on click
            document.getElementById('center-coord').addEventListener('click', function() {
                if (navigator.clipboard && this.textContent !== '--') {
                    navigator.clipboard.writeText(this.textContent);
                    updateStatus("Coordinates copied");
                }
            });

            // ===== Compass (mobile only) =====
            (function setupCompass() {
                var btn = document.getElementById('btn-compass');
                if (!btn) return;
                var overlay = document.getElementById('compass-overlay');
                var closeBtn = document.getElementById('compass-close');
                var dial = document.getElementById('compass-dial');
                var ball = document.getElementById('level-ball');
                var cardEl = document.getElementById('compass-card');
                var degEl = document.getElementById('compass-deg');
                var permBanner = document.getElementById('compass-perm-banner');
                var permBtn = document.getElementById('compass-perm-btn');
                var noSensorMsg = document.getElementById('compass-no-sensor');
                var listenerActive = false;

                // Generate 72 tick marks on the dial (every 5°) with three tiers:
                // cardinal (0/90/180/270) longest + thickest, major (every 30°)
                // medium, minor (every 5°) thin and dimmed. Deferred to idle so the
                // 72 SVG appends don't add to TBT on mobile — ticks aren't visible
                // until the user taps the compass button.
                (window.requestIdleCallback || function(cb) { return setTimeout(cb, 1500); })(function buildTicks() {
                    var ticksGroup = document.getElementById('compass-ticks');
                    if (!ticksGroup || ticksGroup.childNodes.length > 0) return;
                    var svgNs = 'http://www.w3.org/2000/svg';
                    for (var deg = 0; deg < 360; deg += 5) {
                        var isCardinal = (deg % 90 === 0);
                        var isMajor = (deg % 30 === 0);
                        var y2, sw, color, op;
                        if (isCardinal) { y2 = 24; sw = 2; color = '#E4ECF2'; op = 1; }
                        else if (isMajor) { y2 = 22; sw = 1.2; color = '#B0BEC5'; op = 0.95; }
                        else { y2 = 16; sw = 0.6; color = '#5B6E7F'; op = 0.7; }
                        var line = document.createElementNS(svgNs, 'line');
                        line.setAttribute('x1', '100');
                        line.setAttribute('y1', '10');
                        line.setAttribute('x2', '100');
                        line.setAttribute('y2', String(y2));
                        line.setAttribute('stroke', color);
                        line.setAttribute('stroke-width', String(sw));
                        line.setAttribute('opacity', String(op));
                        line.setAttribute('transform', 'rotate(' + deg + ' 100 100)');
                        ticksGroup.appendChild(line);
                    }
                });

                // Smoothing pipeline (two stages):
                // 1. Event-time: circular mean of the last N raw samples to kill spikes
                //    and high-frequency jitter before they reach the filter.
                // 2. rAF loop: dead-zone + exponential tween for the "slowly follow" feel.
                var BUF_SIZE = 4;
                var headingBuf = [];
                var gammaBuf = [];
                var betaBuf = [];
                var rawHeading = null, smoothHeading = null;
                var rawGamma = 0, rawBeta = 0, smoothGamma = 0, smoothBeta = 0;
                var rafId = 0;
                var lastDisplayedDeg = -1;
                var lastDisplayedCard = '';

                function circularMean(buf) {
                    var sx = 0, sy = 0;
                    for (var i = 0; i < buf.length; i++) {
                        var r = buf[i] * Math.PI / 180;
                        sx += Math.cos(r); sy += Math.sin(r);
                    }
                    return (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
                }
                function linearMean(buf) {
                    if (!buf.length) return 0;
                    var s = 0;
                    for (var i = 0; i < buf.length; i++) s += buf[i];
                    return s / buf.length;
                }

                function cardinalFrom(h) {
                    var cards = ['N','NE','E','SE','S','SW','W','NW','N'];
                    return cards[Math.round(h / 45) % 8];
                }

                // Heading noise floor — sub-this-degree jitter is treated as stationary.
                // Dial also "slowly follows" (small lerp) so the UI lags behind the phone
                // and catches up smoothly instead of tracking every sample.
                var HEADING_DEAD_ZONE = 1.0;  // degrees
                var TILT_DEAD_ZONE = 0.6;
                var HEADING_LERP = 0.08;
                var TILT_LERP = 0.12;

                function animate() {
                    rafId = 0;
                    if (rawHeading === null) return;
                    if (smoothHeading === null) smoothHeading = rawHeading;

                    // Shortest angular distance between smoothed and raw
                    var diffH = ((rawHeading - smoothHeading + 540) % 360) - 180;
                    var diffG = rawGamma - smoothGamma;
                    var diffB = rawBeta - smoothBeta;

                    // Dead-zone: don't move if the raw sample is within noise range.
                    var applyH = (Math.abs(diffH) < HEADING_DEAD_ZONE) ? 0 : diffH;
                    var applyG = (Math.abs(diffG) < TILT_DEAD_ZONE) ? 0 : diffG;
                    var applyB = (Math.abs(diffB) < TILT_DEAD_ZONE) ? 0 : diffB;

                    smoothHeading = (smoothHeading + applyH * HEADING_LERP + 360) % 360;
                    smoothGamma = smoothGamma + applyG * TILT_LERP;
                    smoothBeta = smoothBeta + applyB * TILT_LERP;

                    // Paint — only if anything actually moved this frame.
                    if (applyH !== 0) {
                        dial.setAttribute('transform', 'rotate(' + (-smoothHeading).toFixed(2) + ' 100 100)');
                    }
                    if (applyG !== 0 || applyB !== 0) {
                        var bx = Math.max(-20, Math.min(20, smoothGamma)) / 20 * 22;
                        var by = Math.max(-20, Math.min(20, smoothBeta)) / 20 * 22;
                        ball.setAttribute('cx', (100 + bx).toFixed(2));
                        ball.setAttribute('cy', (100 + by).toFixed(2));
                    }

                    // Text — only when rounded degree actually changes
                    var deg = Math.round(smoothHeading);
                    if (deg !== lastDisplayedDeg) {
                        lastDisplayedDeg = deg;
                        degEl.textContent = deg + '°';
                        var card = cardinalFrom(smoothHeading);
                        if (card !== lastDisplayedCard) {
                            lastDisplayedCard = card;
                            cardEl.textContent = card;
                        }
                    }

                    // Settle once everything is inside its dead zone — no more frames until
                    // a new sensor event nudges us outside it.
                    var settled = Math.abs(diffH) < HEADING_DEAD_ZONE
                        && Math.abs(diffG) < TILT_DEAD_ZONE
                        && Math.abs(diffB) < TILT_DEAD_ZONE;
                    if (listenerActive && !settled) {
                        rafId = requestAnimationFrame(animate);
                    }
                }

                function onOrient(e) {
                    // Only trust true-north absolute readings. On Android we were
                    // listening to both 'deviceorientationabsolute' (absolute) and
                    // 'deviceorientation' (often relative) — mixing them poisoned
                    // the buffer and produced wrong headings plus extra flicker.
                    var heading = null;
                    var isAbsolute = (e.type === 'deviceorientationabsolute') || (e.absolute === true);
                    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) {
                        heading = e.webkitCompassHeading; // iOS: already CW from true north
                    } else if (isAbsolute && e.alpha !== null && e.alpha !== undefined) {
                        // Android absolute: alpha is CCW from magnetic north.
                        // Subtract screen orientation so landscape mode stays correct.
                        var screenAngle = 0;
                        if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
                            screenAngle = window.screen.orientation.angle;
                        } else if (typeof window.orientation === 'number') {
                            screenAngle = window.orientation;
                        }
                        heading = (360 - e.alpha - screenAngle + 720) % 360;
                    }
                    if (heading === null) return; // reject non-absolute events

                    headingBuf.push(heading);
                    if (headingBuf.length > BUF_SIZE) headingBuf.shift();
                    rawHeading = circularMean(headingBuf);

                    if (typeof e.gamma === 'number') {
                        gammaBuf.push(e.gamma);
                        if (gammaBuf.length > BUF_SIZE) gammaBuf.shift();
                        rawGamma = linearMean(gammaBuf);
                    }
                    if (typeof e.beta === 'number') {
                        betaBuf.push(e.beta);
                        if (betaBuf.length > BUF_SIZE) betaBuf.shift();
                        rawBeta = linearMean(betaBuf);
                    }
                    if (rafId === 0) rafId = requestAnimationFrame(animate);
                }

                function startListening() {
                    if (listenerActive) return;
                    rawHeading = null; smoothHeading = null;
                    rawGamma = 0; rawBeta = 0;
                    smoothGamma = 0; smoothBeta = 0;
                    headingBuf = []; gammaBuf = []; betaBuf = [];
                    lastDisplayedDeg = -1; lastDisplayedCard = '';
                    window.addEventListener('deviceorientationabsolute', onOrient, true);
                    window.addEventListener('deviceorientation', onOrient, true);
                    listenerActive = true;
                }
                function stopListening() {
                    window.removeEventListener('deviceorientationabsolute', onOrient, true);
                    window.removeEventListener('deviceorientation', onOrient, true);
                    listenerActive = false;
                    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
                }

                function requestIosPerm() {
                    DeviceOrientationEvent.requestPermission().then(function(resp) {
                        if (resp === 'granted') {
                            permBanner.style.display = 'none';
                            startListening();
                        } else {
                            cardEl.textContent = '—';
                            degEl.textContent = 'denied';
                        }
                    }).catch(function() {
                        noSensorMsg.style.display = 'block';
                    });
                }

                // Force the compass overlay into fullscreen + portrait so the user can't
                // rotate the phone mid-use. The rotated-screen heading math is too
                // device-dependent to fix reliably; locking sidesteps the issue.
                // Both APIs are best-effort: if a browser refuses fullscreen or the
                // orientation lock, we silently fall back to "compass works in whatever
                // orientation the user holds the phone".
                function lockCompassToPortrait() {
                    var fsReq = overlay.requestFullscreen
                        || overlay.webkitRequestFullscreen
                        || overlay.mozRequestFullScreen
                        || overlay.msRequestFullscreen;
                    if (!fsReq) {
                        // No fullscreen support — try the lock standalone (works on installed PWAs)
                        if (window.screen && screen.orientation && screen.orientation.lock) {
                            try { screen.orientation.lock('portrait').catch(function() {}); }
                            catch (e) { /* sync throw on unsupported, ignore */ }
                        }
                        return;
                    }
                    try {
                        Promise.resolve(fsReq.call(overlay)).then(function() {
                            if (window.screen && screen.orientation && screen.orientation.lock) {
                                return screen.orientation.lock('portrait');
                            }
                        }).catch(function() { /* fullscreen denied or lock unsupported — no-op */ });
                    } catch (e) { /* ignore */ }
                }

                function unlockCompassOrientation() {
                    if (window.screen && screen.orientation && screen.orientation.unlock) {
                        try { screen.orientation.unlock(); } catch (e) {}
                    }
                    var inFs = document.fullscreenElement
                        || document.webkitFullscreenElement
                        || document.mozFullScreenElement
                        || document.msFullscreenElement;
                    if (!inFs) return;
                    var fsExit = document.exitFullscreen
                        || document.webkitExitFullscreen
                        || document.mozCancelFullScreen
                        || document.msExitFullscreen;
                    if (fsExit) {
                        try {
                            var p = fsExit.call(document);
                            if (p && p.catch) p.catch(function() {});
                        } catch (e) {}
                    }
                }

                btn.addEventListener('click', function() {
                    overlay.classList.add('open');
                    permBanner.style.display = 'none';
                    noSensorMsg.style.display = 'none';
                    // Lock to portrait synchronously inside the user-gesture handler.
                    // Must run before any await/then chain so the gesture is still active.
                    lockCompassToPortrait();
                    if (typeof DeviceOrientationEvent === 'undefined') {
                        noSensorMsg.style.display = 'block';
                        return;
                    }
                    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
                        // iOS 13+: needs user-gesture-triggered permission request
                        permBanner.style.display = 'block';
                    } else {
                        startListening();
                    }
                });
                permBtn.addEventListener('click', requestIosPerm);
                closeBtn.addEventListener('click', function() {
                    overlay.classList.remove('open');
                    stopListening();
                    unlockCompassOrientation();
                });
                // Back button on mobile exits fullscreen first (browser default),
                // leaving compass open. Auto-close compass when fullscreen exits.
                document.addEventListener('fullscreenchange', function() {
                    if (!document.fullscreenElement && !document.webkitFullscreenElement && overlay.classList.contains('open')) {
                        overlay.classList.remove('open');
                        stopListening();
                    }
                });
            })();

            // ===== Measurement event listeners =====
            document.getElementById('btn-measure-length').addEventListener('click', function() {
                if (measureMode === 'length') { stopMeasureMode(false); return; }
                startMeasureMode('length');
            });
            document.getElementById('btn-measure-area').addEventListener('click', function() {
                if (measureMode === 'area') { stopMeasureMode(false); return; }
                startMeasureMode('area');
            });
            document.getElementById('measure-undo').addEventListener('click', function() {
                if (measurePoints.length === 0) return;
                measurePoints.pop();
                const last = measureMarkers.pop();
                if (last) last.setMap(null);
                updateMeasureVisuals();
            });
            document.getElementById('measure-done').addEventListener('click', function() {
                const minPts = measureMode === 'area' ? 3 : 2;
                if (measurePoints.length < minPts) return;
                stopMeasureMode(true);
            });
            document.getElementById('measure-cancel').addEventListener('click', function() {
                stopMeasureMode(false);
            });
            var _clearMeasureType = null;
            var _clearDialog = document.getElementById('clear-measure-dialog-overlay');
            var _clearText = document.getElementById('clear-measure-dialog-text');
            document.getElementById('clear-area-x').addEventListener('click', function(e) {
                e.stopPropagation();
                _clearMeasureType = 'area';
                _clearText.textContent = 'Clear all area measurements?';
                _clearDialog.classList.add('open');
            });
            document.getElementById('clear-length-x').addEventListener('click', function(e) {
                e.stopPropagation();
                _clearMeasureType = 'length';
                _clearText.textContent = 'Clear all length measurements?';
                _clearDialog.classList.add('open');
            });
            document.getElementById('clear-measure-confirm').addEventListener('click', function() {
                if (_clearMeasureType) clearMeasurementsByType(_clearMeasureType);
                _clearMeasureType = null;
                _clearDialog.classList.remove('open');
            });
            document.getElementById('clear-measure-cancel').addEventListener('click', function() {
                _clearMeasureType = null;
                _clearDialog.classList.remove('open');
            });
            document.getElementById('measure-unit-length').addEventListener('change', function() {
                if (measureMode === 'length') updateMeasureVisuals();
            });
            document.getElementById('measure-unit-area').addEventListener('change', function() {
                if (measureMode === 'area') updateMeasureVisuals();
            });

            // Deselect saved measurement / hide vertex handle when clicking empty map
            map.addListener('click', function() {
                if (activeVertexHandle && !measureMode) {
                    hideVertexHandle();
                }
                if (selectedMeasureId !== null && !measureMode) {
                    deselectMeasurement();
                }
                if (markers.length > 0 && !measureMode) {
                    markers.forEach(m => m.setMap(null));
                    markers.length = 0;
                }
            });
        }

        function clearAllLayersOfType(overlayMap) {
            if (!map) { overlayMap.clear(); return; }
            const allOverlays = map.overlayMapTypes.getArray();
            const overlaysToRemove = [];

            overlayMap.forEach((overlay, key) => {
                if (overlay) {
                    overlaysToRemove.push(overlay);
                    for (const [cacheKey, cachedOverlay] of tileCache) {
                        if (cachedOverlay === overlay) { tileCache.delete(cacheKey); break; }
                    }
                }
            });

            for (let i = allOverlays.length - 1; i >= 0; i--) {
                if (overlaysToRemove.includes(allOverlays[i])) {
                    map.overlayMapTypes.removeAt(i);
                }
            }

            overlayMap.clear();
        }

        function updateOverlayOpacity(overlayMap, opacity) {
            overlayMap.forEach((overlay) => {
                if (overlay) overlay.setOpacity(opacity);
            });
        }

        const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

        function getCachedData(cacheKey) {
            try {
                const cached = localStorage.getItem(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (Date.now() - parsed.timestamp < CACHE_TTL) return parsed.data;
                }
            } catch (e) { /* ignore corrupt cache */ }
            return null;
        }

        function setCachedData(cacheKey, data) {
            try {
                localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data }));
            } catch (e) { /* localStorage full or unavailable */ }
        }

        // --- Deferred monolith ------------------------------------------------------
        // Once the staged fast path can paint the visible region from a ~16 KB chunk,
        // d1.bin is no longer on the critical path — and on a slow connection those two
        // fetches were COMPETING for the same pipe, so the 1.05 MB actively delayed the
        // 26 KB that makes the map usable. Hold it back until the fast path has painted,
        // or a hard ceiling, whichever comes first.
        //
        // 🛑 It is only ever DEFERRED, never skipped. dpDataLoaded gates the zoom
        // paywall, the download export and tile-folder eviction, so the monolith must
        // always arrive: the ceiling below, and _startDpMonolith('zoom') from the
        // paywall gate, are what guarantee a paying customer is never left waiting on it.
        const DP_MONOLITH_CEILING_MS = 2500;
        let _monolithStarted = false;
        function _startDpMonolith(reason) {
            if (_monolithStarted || !isDPLayerVisible) return;
            _monolithStarted = true;
            try { console.log('[fast] monolith start:', reason); } catch (e) {}
            fetchDPLayerData();
        }

        function fetchLayerData() {
            if (layerDataFetched) return;
            layerDataFetched = true;
            // Staged fast path. It is an accelerator only — it never gates or replaces
            // the monolith, it just earns it a couple of seconds of quiet.
            try { _fastBootstrap(); } catch (e) { _fastDisabled = true; }
            if (isDPLayerVisible) {
                if (_fastDisabled) {
                    // No fast path (kill switch, demo, warm cache, or it already failed):
                    // nothing else will paint, so there is nothing to defer for.
                    _startDpMonolith('no-fast-path');
                } else {
                    setTimeout(function () { _startDpMonolith('ceiling'); }, DP_MONOLITH_CEILING_MS);
                }
            }
            // Always fetch old DP to check availability (shows button if data exists)
            fetchOldDPLayerData();
            // Village metadata is ~576 KB and only used at zoom >= MIN_ZOOM_FOR_VILLAGEMAP
            // (11). Defer to browser idle so the base map can paint and DP tiles can
            // start downloading first. maybeRerunZoomCheck() inside fetchVillageLayerData
            // re-fires zoom_changed when data lands, so a cold-reload at a high zoom
            // still unlocks correctly.
            var deferVillage = function() {
                if (isVillageLayerVisible && !villageDataLoaded) fetchVillageLayerData();
            };
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(deferVillage, { timeout: 2000 });
            } else {
                setTimeout(deferVillage, 500);
            }
        }

        // ================= STAGED LAYER LOADING — the fast path ==================
        // Fetch a ~6.6 KB routing index, pick the regions overlapping the opening
        // viewport, fetch only those chunks, and draw them as `dpFast` while the full
        // d1.bin keeps downloading untouched in parallel.
        //
        // 🛑 SAFETY CONTRACT: every step here fails SILENTLY into today's behaviour.
        // The monolith fetch is already in flight and is never gated on any of this,
        // so a missing index, a 404 chunk, a signature mismatch or a thrown parse all
        // just set _fastDisabled and leave the app behaving exactly as it does now.
        // Nothing below may ever touch dpLayerData, dpDataLoaded, or localStorage.
        const FAST_IDX_NAME = 'd1-idx';
        const FAST_CHUNK_DIR = 'd1';
        const FAST_MAX_CHUNKS = 4;                 // per batch
        const FAST_MAX_RAW_BYTES = 400 * 1024;     // ~150 KB on the wire at ~38% gzip
        const FAST_VIEWPORT_PAD = 0.35;            // grow the box so a small pan doesn't refetch
        // Last-seen layer_dp version, so the fast path can build its URLs without waiting
        // on the RTDB dataVersions read (see the note in _fastBootstrap).
        const FAST_VER_KEY = 'mm_fast_dp_ver';
        let _fastVParam = '0';
        let _fastToastTimer = null;
        let _fastToastLast = 0;

        // Mirrors initMap's camera priority (URL params → saved position → the Mumbai
        // default at 18.93742/72.82810 z13), because the Maps API callback may not have
        // fired yet when this runs and we still need to know what the user will see.
        function _fastInitialCamera() {
            try {
                const p = new URLSearchParams(window.location.search);
                const la = parseFloat(p.get('lat')), ln = parseFloat(p.get('lng')), z = parseInt(p.get('zoom'), 10);
                if (!isNaN(la) && !isNaN(ln)) return { lat: la, lng: ln, zoom: isNaN(z) ? 13 : z };
            } catch (e) {}
            try {
                const sv = JSON.parse(localStorage.getItem('mm_lastMapPosition_v1') || 'null');
                if (sv && !isNaN(sv.lat) && !isNaN(sv.lng)) return { lat: sv.lat, lng: sv.lng, zoom: sv.zoom || 13 };
            } catch (e) {}
            return { lat: 18.93742, lng: 72.82810, zoom: 13 };
        }

        // Padded {s,w,n,e} for the current view. Prefers the live map; falls back to a
        // Mercator estimate from the camera above when the map isn't built yet.
        function _fastViewportBox() {
            try {
                if (map && typeof map.getBounds === 'function') {
                    const b = map.getBounds();
                    if (b) {
                        const ne = b.getNorthEast(), sw = b.getSouthWest();
                        let s = sw.lat(), n = ne.lat(), w = sw.lng(), e = ne.lng();
                        const pLat = (n - s) * FAST_VIEWPORT_PAD, pLng = (e - w) * FAST_VIEWPORT_PAD;
                        return { s: s - pLat, n: n + pLat, w: w - pLng, e: e + pLng, zoom: map.getZoom() };
                    }
                }
            } catch (e) {}
            const cam = _fastInitialCamera();
            const worldPx = 256 * Math.pow(2, cam.zoom);
            const degPerPx = 360 / worldPx;
            const wPx = Math.max(320, window.innerWidth || 412);
            const hPx = Math.max(320, window.innerHeight || 780);
            const halfLng = (wPx / 2) * degPerPx * (1 + FAST_VIEWPORT_PAD);
            const halfLat = (hPx / 2) * degPerPx * Math.cos(cam.lat * Math.PI / 180) * (1 + FAST_VIEWPORT_PAD);
            return { s: cam.lat - halfLat, n: cam.lat + halfLat, w: cam.lng - halfLng, e: cam.lng + halfLng, zoom: cam.zoom };
        }

        // Regions whose bboxes intersect the box, largest overlap first, capped by
        // count and bytes so a zoomed-out view can't pull the whole dataset in pieces
        // (which would be slower than just waiting for the monolith).
        function _fastPickRegions(box) {
            if (!_fastIdx || !_fastIdx.c) return [];
            const scored = [];
            for (const pid in _fastIdx.c) {
                const meta = _fastIdx.c[pid];
                if (!meta || !meta.b || !meta.b.length) continue;
                let best = 0;
                for (let i = 0; i < meta.b.length; i++) {
                    const b = meta.b[i];             // [south, west, north, east]
                    if (b[2] < box.s || b[0] > box.n || b[3] < box.w || b[1] > box.e) continue;
                    const ov = (Math.min(b[2], box.n) - Math.max(b[0], box.s))
                             * (Math.min(b[3], box.e) - Math.max(b[1], box.w));
                    if (ov > best) best = ov;
                }
                if (best > 0) scored.push({ pid: pid, ov: best, n: meta.n || 0 });
            }
            scored.sort(function (a, b) { return b.ov - a.ov; });
            const out = [];
            let bytes = 0;
            for (const s of scored) {
                if (out.length >= FAST_MAX_CHUNKS) break;
                if (out.length && bytes + s.n > FAST_MAX_RAW_BYTES) break;
                out.push(s.pid);
                bytes += s.n;
            }
            return out;
        }

        function _fastToastPending() {
            if (_fastToastTimer) return;
            // 400 ms delay, cancelled the moment the fetch resolves — a chunk that
            // arrives quickly should produce no toast at all, or it flashes on every pan.
            _fastToastTimer = setTimeout(function () {
                _fastToastTimer = null;
                const now = Date.now();
                if (now - _fastToastLast < 8000) return;
                _fastToastLast = now;
                _dlmapToast('Fetching region data…');
            }, 400);
        }
        function _fastToastCancel() {
            if (_fastToastTimer) { clearTimeout(_fastToastTimer); _fastToastTimer = null; }
        }

        // Remove every dpFast overlay and free its cache namespace.
        function _fastDropOverlays() {
            try {
                const ids = [];
                dpFastOverlays.forEach(function (ov, id) { ids.push(id); });
                for (const id of ids) unloadTileOverlay(id, dpFastOverlays);
            } catch (e) {}
            dpFastOverlays.clear();
            dpFastTileStatus = [];
            // Purge the dpFast_ tileCache namespace. Without this, every dpFast
            // CanvasMapType and its layerDef (full polygons) is retained for the life
            // of the session, which also pins the _subIndexMeta WeakMap entries.
            try {
                const stale = [];
                tileCache.forEach(function (v, k) { if (String(k).indexOf('dpFast_') === 0) stale.push(k); });
                for (const k of stale) tileCache.delete(k);
            } catch (e) {}
            _workerSentRefs.dpFast = null;
        }

        // Rebuild from scratch on every batch — never grow in place. considerLayer
        // resends to the worker only when the ARRAY IDENTITY changes, and
        // applyTileDecisions indexes decisions positionally, so an in-place push would
        // desynchronise both. Rebuilding a handful of regions is cheap and the tiles
        // are already cached, so there is nothing to gain from being clever here.
        function _fastRebuild() {
            _fastDropOverlays();
            const merged = {};
            let any = false;
            _fastLoadedChunks.forEach(function (recs) {
                for (const k in recs) { merged[k] = recs[k]; any = true; }
            });
            if (!any) { dpFastLayerData = []; dpFastDataLoaded = false; return; }
            try {
                dpFastLayerData = applyLayerData(merged, "Development Plan", true);
            } catch (e) {
                console.warn('[fast] rebuild failed:', e && e.message);
                _fastDisabled = true; dpFastLayerData = []; dpFastDataLoaded = false; return;
            }
            dpFastTileStatus = Array(dpFastLayerData.length).fill(false);
            dpFastDataLoaded = true;
            loadTilesBasedOnViewport();
            // The visible region is now drawn, so the pipe is free: release the monolith.
            // Deferring past this point would only delay the paywall arming.
            _startDpMonolith('fast-painted');
        }

        // Called once the real d1.bin has landed and been applied.
        function _fastTeardown() {
            if (_fastAbort) { try { _fastAbort.abort(); } catch (e) {} _fastAbort = null; }
            _fastToastCancel();
            // Clear the flag FIRST so considerLayer stops including dpFast immediately.
            dpFastDataLoaded = false;
            _fastDropOverlays();
            dpFastLayerData = [];
            _fastLoadedChunks.clear();
            _fastInFlight.clear();
        }

        function _fastFetchRegions(pids) {
            if (!pids.length || _fastDisabled || dpDataLoaded) return;
            for (const p of pids) _fastInFlight.add(p);
            _fastToastPending();
            const opts = { cache: 'default' };
            if (_fastAbort) opts.signal = _fastAbort.signal;
            Promise.all(pids.map(function (pid) {
                const url = LAYER_JSON_BASE + '/' + FAST_CHUNK_DIR + '/' + pid + '.bin?v=' + _fastVParam;
                return fetch(url, opts)
                    .then(function (r) { if (!r.ok) throw new Error(pid + ' ' + r.status); return r.json(); })
                    .then(function (j) {
                        // The signature is the whole consistency mechanism: index and
                        // chunks ride one atomic commit, so a mismatch means the CDN
                        // served a stale copy of one of them. Skip that region — the
                        // monolith already carries it — rather than drawing stale data.
                        const want = _fastIdx && _fastIdx.c[pid] && _fastIdx.c[pid].s;
                        if (!j || !j.d || (want && j.s !== want)) throw new Error(pid + ' sig');
                        _fastLoadedChunks.set(pid, j.d);
                    })
                    .catch(function (e) {
                        if (!(e && e.name === 'AbortError')) console.warn('[fast] chunk skipped:', e && e.message);
                    })
                    .then(function () { _fastInFlight.delete(pid); });
            })).then(function () {
                _fastToastCancel();
                if (_fastDisabled || dpDataLoaded) return;   // monolith won the race
                if (_fastLoadedChunks.size) _fastRebuild();
            });
        }

        // Fetch whatever the current viewport needs and hasn't got. Safe to call on
        // every idle: it is a no-op once the monolith has landed.
        function _fastEnsureViewportChunks() {
            if (_fastDisabled || dpDataLoaded || !_fastIdx) return;
            const box = _fastViewportBox();
            if (!box || box.zoom < MIN_ZOOM_FOR_DP) return;
            const want = _fastPickRegions(box);
            const missing = want.filter(function (p) {
                return !_fastLoadedChunks.has(p) && !_fastInFlight.has(p);
            });
            if (missing.length) _fastFetchRegions(missing);
        }

        function _fastBootstrap() {
            try {
                if (new URLSearchParams(window.location.search).get('fast') === '0') { _fastDisabled = true; return; }
            } catch (e) {}
            if (typeof isDemoMode !== 'undefined' && isDemoMode) { _fastDisabled = true; return; }
            // A warm localStorage cache makes getCachedOrFetchLayer resolve synchronously,
            // so the monolith is already in hand and this would be pure wasted egress.
            try { if (localStorage.getItem('layer_dp')) { _fastDisabled = true; return; } } catch (e) {}

            // Remote kill switch, read in PARALLEL so it never delays first paint.
            // appConfig/features/fastLayer === false disables without a deploy.
            try {
                firebase.database().ref('appConfig/features/fastLayer').once('value')
                    .then(function (s) { if (s.val() === false) { _fastDisabled = true; _fastTeardown(); } })
                    .catch(function () {});
            } catch (e) {}

            // 🛑 Do NOT await loadDataVersions() here. Measured on a real cold load, that
            // RTDB read cost 1.3 s (3.27 s -> 4.58 s) before a single layer byte was even
            // requested — larger than the download it is guarding. It exists only to build
            // a ?v= cache-buster, which this path does not need for correctness: the
            // index and every chunk carry a content `sig` from ONE atomic commit, so any
            // skew is detected and that region is skipped.
            //
            // So use the version we saw LAST time, kept in localStorage, and start
            // immediately. Worst case after a publish the persisted version is stale, we
            // fetch the previous generation of the index AND its chunks — consistent with
            // each other, since they shared a commit — and render one-version-old polygons
            // for the couple of seconds until the monolith (which does use the live
            // version) replaces them. That is the same staleness the localStorage layer
            // cache already tolerates.
            try {
                const cachedV = localStorage.getItem(FAST_VER_KEY);
                if (cachedV) _fastVParam = encodeURIComponent(cachedV);
            } catch (e) {}

            // Refresh the stored version for NEXT load, off the critical path.
            loadDataVersions().then(function (versions) {
                const v = versions ? versions['layer_dp'] : null;
                try { localStorage.setItem(FAST_VER_KEY, v == null ? '0' : String(v)); } catch (e) {}
            }).catch(function () {});

            if (typeof AbortController === 'function') _fastAbort = new AbortController();
            const opts = { cache: 'default' };
            if (_fastAbort) opts.signal = _fastAbort.signal;
            fetch(LAYER_JSON_BASE + '/' + FAST_IDX_NAME + '.bin?v=' + _fastVParam, opts)
                .then(function (r) { if (!r.ok) throw new Error('idx ' + r.status); return r.json(); })
                .then(function (idx) {
                    if (!idx || idx.v !== 1 || !idx.c) throw new Error('idx shape');
                    if (_fastDisabled || dpDataLoaded) return;
                    _fastIdx = idx;
                    _fastEnsureViewportChunks();
                })
                .catch(function (e) {
                    if (e && e.name === 'AbortError') return;   // monolith won; not a failure
                    _fastDisabled = true;
                    console.warn('[fast] disabled:', e && e.message);
                    // Nothing will paint the region now, so stop holding the monolith back.
                    _startDpMonolith('fast-failed');
                });
        }

        function applyLayerData(data, label, shouldMerge) {
            if (isDemoMode) data = _demoFilterLayer(data, label);
            const processed = processLayerData(data);
            // PERF (maps10 fix #5): the productPurchaseID merge only applies
            // to DP/oldDP layers. Villages have their own productPurchaseIDs
            // but each village entry is independent and the marker/addon code
            // depends on per-entry villageName/latLng fields the merge clears.
            const result = shouldMerge ? _mergeByProductPurchaseID(processed) : processed;
            // Phase 1: register a Flatbush spatial index in _layerIndexMeta
            // so per-pan / per-tile viewport queries skip the linear scan
            // over all entries. Also registers a sub-sheet index per merged
            // entry in _subIndexMeta (consumed by CanvasMapType.getTile).
            // Safe no-op if Flatbush failed to load.
            _buildLayerIndex(result);
            return result;
        }

        // =====================================================================
        // "New regions" announcement — thin host half.
        //
        // A published region used to appear in complete silence: the layer file
        // re-downloads, the polygons are simply there, and the only way to find one
        // was to pan over it by chance. The feature that announces them is a port of
        // the Android NewRegionsSheetController + LayerAdditionsStore, and it lives
        // ENTIRELY in maps-newregions.js — diff, persistence, CSS, markup and sheet.
        //
        // LAZY, like Annotate. Nothing here parses at page start. The module is
        // fetched only when there is genuinely something to announce, which is the
        // rare case: either a diffed layer just refetched after a version bump and we
        // still hold the copy that preceded it, or a previous session left an
        // announcement in localStorage. A first-ever visit never loads it — there is
        // no baseline to diff against, so nothing could be announced anyway.
        //
        // What HAS to stay in this file is the baseline stash: getCachedOrFetchLayer
        // destroys the previous cache entry before the replacement lands, and that
        // entry is the only record of what the browser had before the publish.
        // =====================================================================

        // Only the two layers the module actually diffs. d1/d3 are deliberately not
        // diffed (one d1 entry is a map SHEET, not a region — Nagpur Metropolitan
        // alone is thirty-odd of them), and a d1 baseline is ~2.6 MB held for nothing.
        const NR_DIFFED_LAYERS = { layer_menu: 1, layer_village: 1 };
        const NR_PENDING_KEY = 'mm_new_regions_pending';

        // The previous published copy of a diffed layer, held only from the moment
        // its cache entry is dropped until the replacement lands.
        const _layerBaselines = {};

        function _stashLayerBaseline(cacheKey, known) {
            if (!NR_DIFFED_LAYERS[cacheKey]) return;
            if (known !== undefined) { _layerBaselines[cacheKey] = known; return; }
            try {
                const raw = localStorage.getItem(cacheKey);
                if (!raw) return;
                const parsed = JSON.parse(raw);
                if (parsed && parsed.d) _layerBaselines[cacheKey] = parsed.d;
            } catch (e) { /* corrupt cache: no baseline, so nothing is announced */ }
        }

        // ?v= rides the app version so a deploy invalidates it in lockstep with this
        // file, exactly as loadAnnotations does.
        let _nrLoading = null;
        function loadNewRegions() {
            if (window.mmNewRegions) return Promise.resolve(window.mmNewRegions);
            if (_nrLoading) return _nrLoading;
            _nrLoading = new Promise(function (resolve, reject) {
                const sc = document.createElement('script');
                sc.src = 'maps-newregions.js?v=' + APP_VERSION;
                sc.onload = function () {
                    if (window.mmNewRegions) resolve(window.mmNewRegions);
                    else { _nrLoading = null; reject(new Error('newregions init failed')); }
                };
                sc.onerror = function () {
                    _nrLoading = null; reject(new Error('newregions load failed'));
                };
                document.head.appendChild(sc);
            });
            return _nrLoading;
        }

        // Called from getCachedOrFetchLayer once a version-bumped layer has been
        // refetched, with the copy this browser held beforehand.
        function nrRunLayerDiff(cacheKey, previous, fresh) {
            if (!previous || !fresh || !NR_DIFFED_LAYERS[cacheKey]) return;
            loadNewRegions()
                .then(function (nr) { nr.runLayerDiff(cacheKey, previous, fresh); })
                // An announcement is a nicety; never let it break a layer load.
                .catch(function (e) { console.warn('[newregions] unavailable:', e && e.message); });
        }

        // Only one bottom sheet at a time, as on Android. Hidden, not dismissed —
        // the announcement survives and returns on the next load. A no-op until the
        // module has loaded, which is correct: nothing is on screen to hide.
        function nrHideSheet() {
            if (window.mmNewRegions) window.mmNewRegions.hide();
        }

        // ##################################################################
        // 🛑 PREVIEW — MUST STAY false. Only ever true while deliberately reviewing
        //    the sheet on maps1, and turned back off before that build is promoted.
        //
        // Plants an announcement on EVERY load so the sheet can be reviewed without
        // waiting for a real publish, and shows it a second or so after the map
        // settles. Android carries the same hook (SHOW_DEMO_REGIONS) and warns that
        // it ships if left on; the difference here is that it lives in the staging
        // file, and mmNewRegions.demo() adds " · preview" to the subtitle while it is
        // on, so a stray visitor to maps1.html cannot mistake planted regions for a
        // real update.
        //
        // It writes ONLY to this browser's localStorage — no RTDB, no layer file, no
        // purchase state. The coordinates are real, so tapping a row genuinely flies
        // the camera and the whole flow can be checked end to end.
        //
        // With this false, the sheet behaves normally: silent unless a d4/d2 version
        // bump actually added something, or a previous session left an announcement.
        //
        // To test the REAL path without a redeploy, switch the preview off in the
        // console — otherwise the planted announcement races the genuine one:
        //     localStorage.setItem('mm_nr_demo', 'off')      // real path
        //     localStorage.removeItem('mm_nr_demo')          // preview again
        // ##################################################################
        const NR_DEMO_ON_LOAD = false;

        // Anything left pending from a previous session (the bump landed while the
        // tab was shut). One localStorage read decides whether the module is worth
        // fetching at all. A diff that lands later in THIS session comes in through
        // nrRunLayerDiff instead.
        function initNewRegionsSheet() {
            let demoOff = false;
            try { demoOff = localStorage.getItem('mm_nr_demo') === 'off'; } catch (e) {}
            if (NR_DEMO_ON_LOAD && !demoOff) {
                // Wait for the map to settle first — the sheet is an announcement, not
                // a splash, and racing it against the map's own first paint would make
                // a preview look worse than the real thing ever does.
                setTimeout(function () {
                    loadNewRegions()
                        .then(function (nr) { nr.demo(); })
                        .catch(function (e) {
                            console.warn('[newregions] unavailable:', e && e.message);
                        });
                }, 2500);
                return;
            }
            let pending = null;
            try { pending = localStorage.getItem(NR_PENDING_KEY); } catch (e) { return; }
            if (!pending) return;
            loadNewRegions()
                .then(function (nr) { nr.scheduleReveal(); })
                .catch(function (e) { console.warn('[newregions] unavailable:', e && e.message); });
        }

        // --- Layer-registry cache with live version-stamp listener ---
        // Attaches .on('value') to appConfig/dataVersions on first call and keeps
        // the listener alive for the session. First callback resolves the ready
        // promise. Subsequent callbacks diff incoming vs previous versions — for
        // each key that changed, the matching registered fetcher is re-run, which
        // clears its localStorage cache entry and re-pulls fresh data, updating
        // the map in place without a page reload.
        let _currentDataVersions = null;
        let _dataVersionsReady = null;
        const _layerFetchers = {}; // versionKey -> { cacheKey, refetch }
        const _inFlightLayerFetches = {}; // cacheKey -> Promise (dedupe racing callers)

        function loadDataVersions() {
            if (_dataVersionsReady) return _dataVersionsReady;
            _dataVersionsReady = new Promise(resolve => {
                let firstCallback = true;
                database.ref('appConfig/dataVersions').on('value', snap => {
                    const incoming = snap.val() || {};
                    const prev = _currentDataVersions || {};
                    _currentDataVersions = incoming;
                    if (firstCallback) {
                        firstCallback = false;
                        resolve(incoming);
                        return;
                    }
                    const allKeys = new Set([...Object.keys(prev), ...Object.keys(incoming)]);
                    allKeys.forEach(k => {
                        if (prev[k] !== incoming[k] && _layerFetchers[k]) {
                            // Stash the copy we are about to drop — it is the baseline
                            // the "new regions" diff needs, and removeItem destroys it.
                            _stashLayerBaseline(_layerFetchers[k].cacheKey);
                            try { localStorage.removeItem(_layerFetchers[k].cacheKey); } catch (e) {}
                            _layerFetchers[k].refetch();
                        }
                    });
                }, err => {
                    console.warn('dataVersions listener failed:', err);
                    if (firstCallback) { firstCallback = false; _currentDataVersions = {}; resolve({}); }
                });
            });
            return _dataVersionsReady;
        }

        // Returns a Promise<data>. Uses localStorage cache if its version matches the
        // live version under appConfig/dataVersions/{versionKey}. If the version node
        // doesn't exist yet (both undefined), that still counts as a match — data is
        // cached indefinitely until the admin bumps the version in Firebase console
        // (which the live listener above will detect and auto-refetch) or hits the
        // manual Refresh button.
        // `onProgress(fraction, readBytes, totalBytes)` is OPTIONAL and is only ever passed
        // by the DP layer (d1 — 1.02 MB gz, two thirds of the cold payload and the only one
        // worth drawing a bar for). fraction is null when the transfer size cannot be known,
        // meaning "show an indeterminate strip". Called with 1 exactly once on success.
        function getCachedOrFetchLayer(cacheKey, dbPath, versionKey, refetch, onProgress) {
            if (refetch) _layerFetchers[versionKey] = { cacheKey: cacheKey, refetch: refetch };

            // Synchronous cache read — return stale data instantly, verify in background.
            let cached = null;
            try {
                const raw = localStorage.getItem(cacheKey);
                if (raw) cached = JSON.parse(raw);
            } catch (e) { /* ignore corrupt cache */ }

            if (cached && cached.d) {
                loadDataVersions().then(versions => {
                    const liveVersion = versions[versionKey];
                    const normLive = liveVersion === undefined ? null : liveVersion;
                    const normCached = cached.v === undefined ? null : cached.v;
                    if (normLive !== normCached) {
                        // Same reason as the listener above: keep the copy we are
                        // dropping so the "new regions" diff has a baseline. Handed
                        // the already-parsed object rather than re-reading the string.
                        _stashLayerBaseline(cacheKey, cached.d);
                        try { localStorage.removeItem(cacheKey); } catch (e) {}
                        if (refetch) refetch();
                    }
                }).catch(() => { /* offline: keep stale data, don't refetch */ });
                return Promise.resolve(cached.d);
            }

            if (_inFlightLayerFetches[cacheKey]) {
                return _inFlightLayerFetches[cacheKey];
            }

            const p = loadDataVersions().then(versions => {
                const liveVersion = versions[versionKey];
                const vParam = encodeURIComponent(liveVersion == null ? '0' : String(liveVersion));
                const baseUrl = LAYER_JSON_BASE + '/' + dbPath + '.bin';
                const gzUrl = baseUrl + '.gz?v=' + vParam;
                const plainUrl = baseUrl + '?v=' + vParam;

                // The ?v= above already guarantees freshness — a version bump mints a NEW
                // URL — so `no-store` bought nothing and cost us the browser cache entirely.
                // That is expensive on iOS/Safari, where d1+d2+d3+d4 (~3.8 MB of JSON)
                // exceeds the 5 MB localStorage quota: the setItem below fails silently (see
                // its `catch (e) { /* quota */ }`), so those users re-download the full
                // 1.35 MB on EVERY load with no cache of any kind to fall back on.
                // The service worker is network-first, so this cannot serve stale data while
                // online — it only makes a repeat load cheap.
                const CACHE_MODE = 'default';

                // Byte-accurate progress, with COMPRESSED bytes on both sides of the ratio:
                // Content-Length reports the compressed size, and the .gz path counts r.body
                // BEFORE gunzipping, so numerator and denominator agree.
                // 🛑 The plain .bin path cannot be measured this way. Cloudflare serves it
                // with Content-Encoding: gzip and the browser inflates it transparently, so
                // the body reader yields ~2.84 MB against a ~1.08 MB Content-Length — a
                // "263%" bar. That path reports indeterminate (null) instead of lying.
                const useProgress = typeof onProgress === 'function' && typeof TransformStream === 'function';
                const report = (f, r, t) => { try { onProgress(f, r, t); } catch (e) {} };
                const countBytes = (res) => {
                    let total = parseInt(res.headers.get('content-length') || '', 10);
                    if (!(total > 0)) total = 0;
                    let read = 0;
                    return res.body.pipeThrough(new TransformStream({
                        transform(chunk, controller) {
                            read += chunk.byteLength;
                            // Never report 1 here — completion is signalled only once the
                            // JSON has actually parsed, so the strip cannot sit at 100%
                            // while the main thread is still busy.
                            report(total ? Math.min(0.999, read / total) : null, read, total);
                            controller.enqueue(chunk);
                        }
                    }));
                };

                // Prefer the gzipped twin and gunzip via DecompressionStream. Besides the
                // marginal byte saving, this path is what makes an honest progress bar
                // possible at all (see above). On any failure (no support, 404 on the .gz
                // twin, decode error) fall back to the canonical .bin — keeps old browsers
                // and partial-publish states working.
                const fetchPlain = () => fetch(plainUrl, { cache: CACHE_MODE })
                    .then(r => {
                        if (!r.ok) throw new Error('layer fetch ' + dbPath + ' -> ' + r.status);
                        if (useProgress) report(null, 0, 0);   // indeterminate
                        return r.json();
                    });
                const canGunzip = typeof DecompressionStream !== 'undefined';
                const fetchData = canGunzip
                    ? fetch(gzUrl, { cache: CACHE_MODE })
                        .then(r => {
                            if (!r.ok) throw new Error('gz ' + r.status);
                            if (!r.body) throw new Error('gz no-body');
                            const body = useProgress ? countBytes(r) : r.body;
                            return new Response(body.pipeThrough(new DecompressionStream('gzip'))).json();
                        })
                        .catch(err => {
                            console.warn('[layer] gz fallback for', dbPath, err && err.message);
                            return fetchPlain();
                        })
                    : fetchPlain();
                return fetchData
                    .then(data => {
                        // Completion is reported only now — after the bytes are in AND the
                        // JSON has parsed — so 100% means "usable", not "downloaded".
                        if (useProgress) report(1, 0, 0);
                        if (data) {
                            try {
                                localStorage.setItem(cacheKey, JSON.stringify({
                                    v: liveVersion === undefined ? null : liveVersion,
                                    d: data
                                }));
                            } catch (e) { /* quota */ }
                            // Announce what this publish added, against the copy the
                            // browser held before the bump. A cold load has no stashed
                            // baseline, so a first visit is silent by construction.
                            if (_layerBaselines[cacheKey]) {
                                const previous = _layerBaselines[cacheKey];
                                delete _layerBaselines[cacheKey];
                                nrRunLayerDiff(cacheKey, previous, data);
                            }
                        }
                        return data;
                    });
            })
            .catch(err => {
                console.error('[layer] fetch failed for', dbPath, err);
                // -1 means "this attempt failed". The caller decides what to show: a retry
                // is usually already queued (see _retryLayerFetch below), so the strip
                // should say so rather than vanish as if the data had arrived.
                if (typeof onProgress === 'function') { try { onProgress(-1, 0, 0); } catch (e) {} }
                return null;
            })
            .then(result => {
                delete _inFlightLayerFetches[cacheKey];
                return result;
            });
            _inFlightLayerFetches[cacheKey] = p;
            return p;
        }

        // 🛑 A FAILED LAYER FETCH USED TO LOOK EXACTLY LIKE "THIS REGION HAS NO MAPS".
        // getCachedOrFetchLayer catches its own errors and resolves to null, and every
        // caller then did `if (!data) { xDataLoaded = true; return; }` — i.e. it recorded
        // the layer as successfully loaded with ZERO regions, and never tried again.
        //
        // One transient blip (the RTDB dataVersions read, the .bin.gz, the .bin, a flaky
        // mobile network) therefore produced a whole session with no regions at all:
        // findDistrictAtCenter finds nothing, so a paying customer's own district doesn't
        // resolve, the zoom stays pinned at MAX_FREE_ZOOM, and they get "No Map Data
        // Available" — while the database, the purchase and the mmp-token are all correct.
        // Reloading fixes it because the second fetch succeeds. That is precisely the
        // "I paid, the map won't open, it works if I refresh" report.
        //
        // Only a COLD cache reaches here: getCachedOrFetchLayer returns a localStorage
        // copy synchronously when it has one, so this costs returning users nothing.
        const LAYER_FETCH_MAX_TRIES = 3;
        const _layerFetchTries = { dp: 0, village: 0, oldDP: 0 };

        function _retryLayerFetch(key, fn) {
            if (++_layerFetchTries[key] >= LAYER_FETCH_MAX_TRIES) return false;
            setTimeout(fn, 1200 * _layerFetchTries[key]);   // 1.2s, 2.4s
            return true;
        }

        function _showLayerFailBanner() {
            var el = document.getElementById('layer-fail-banner');
            if (el) el.classList.add('show');
        }

        // ---- DP layer download progress strip -------------------------------------
        // Driven by getCachedOrFetchLayer's onProgress callback. Contract:
        //   0..0.999  determinate, show the percentage
        //   null      indeterminate (transfer size unknowable — plain .bin fallback)
        //   1         done: hold briefly at 100% so the bar doesn't just vanish, then hide
        //   -1        this attempt failed; a retry may already be queued
        // A warm localStorage cache resolves synchronously and never calls this at all,
        // so returning users never see the strip.
        var _dpProgressShown = false;
        var _dpProgressHideTimer = null;
        // Mirror the same progress onto the SPLASH, which is where the user is actually
        // looking for most of a normal load: it sits at z-index 99999 and does not lift
        // until ~2s after the CloudFront cookie call, so on anything faster than 3G the
        // whole d1.bin download happens underneath it and the bottom strip is never seen.
        // Silently no-ops once the splash is gone, and on maps.html builds that predate
        // the markup.
        function _splashProgress(label, pct) {
            var screen = document.getElementById('app-loading-screen');
            if (!screen || screen.style.display === 'none') return;
            var status = document.getElementById('app-loading-status');
            if (status && label) status.textContent = label;
            var track = document.getElementById('splash-progress-track');
            var bar = document.getElementById('splash-progress-bar');
            if (!track || !bar) return;
            if (pct == null) { track.style.display = 'none'; return; }
            track.style.display = 'block';
            bar.style.width = Math.max(2, Math.round(pct)) + '%';
        }

        function _dpProgress(fraction) {
            var strip = document.getElementById('dp-progress-strip');
            var textEl = document.getElementById('dp-progress-text');
            var barEl = document.getElementById('dp-progress-bar');
            if (!strip || !textEl || !barEl) return;

            if (!_dpProgressShown) {
                _dpProgressShown = true;
                var bb = document.getElementById('bottom-bar');
                // Same 8px float above the bottom bar as #grace-renew-banner.
                strip.style.bottom = ((bb ? bb.offsetHeight : 56) + 8) + 'px';
                strip.style.display = 'flex';
                // Next frame, so the opacity transition actually runs instead of the
                // element appearing already-opaque.
                requestAnimationFrame(function () { strip.style.opacity = '1'; });
            }

            var hide = function (delay) {
                clearTimeout(_dpProgressHideTimer);
                _dpProgressHideTimer = setTimeout(function () {
                    strip.style.opacity = '0';
                    setTimeout(function () { strip.style.display = 'none'; }, 300);
                }, delay);
            };

            if (fraction === -1) {
                textEl.textContent = 'Region information didn’t load — retrying…';
                barEl.classList.add('indeterminate');
                _splashProgress('Region information didn’t load — retrying…', null);
                return;
            }
            if (fraction === 1) {
                barEl.classList.remove('indeterminate');
                barEl.style.width = '100%';
                textEl.textContent = 'Regions ready';
                _splashProgress('Regions ready', 100);
                hide(700);
                return;
            }
            if (fraction === null || !isFinite(fraction)) {
                textEl.textContent = 'Fetching region information…';
                barEl.classList.add('indeterminate');
                _splashProgress('Fetching region information…', null);
                return;
            }
            barEl.classList.remove('indeterminate');
            var pct = Math.round(fraction * 100);
            barEl.style.width = Math.max(2, pct) + '%';
            textEl.textContent = 'Fetching region information… ' + pct + '%';
            _splashProgress('Fetching region information… ' + pct + '%', pct);
        }

        // "Fetching region data…" when the user pans before the DP layer has landed.
        // Without this, a region that simply hasn't downloaded yet is indistinguishable
        // from one we don't cover — the map is just empty either way.
        // Phase 1 has no per-region knowledge (the layer is either in or it isn't), so
        // this fires only on a genuine user move: never on the first idle, where
        // #dp-progress-strip is already saying the same thing.
        var _regionToastLast = 0;
        var _regionToastSeenIdle = false;
        function _maybeToastRegionLoading(zoom) {
            var firstIdle = !_regionToastSeenIdle;
            _regionToastSeenIdle = true;
            if (firstIdle) return;                              // initial settle, not a pan
            if (dpDataLoaded) return;                           // everything is present
            // When the fast path is running it owns this message, and its version is
            // region-accurate: it speaks only when the panned-to region genuinely
            // isn't loaded, instead of on every pan during the download.
            if (_fastIdx && !_fastDisabled) return;
            if (zoom < MIN_ZOOM_FOR_DP) return;                 // no DP overlay expected here
            var now = Date.now();
            if (now - _regionToastLast < 8000) return;          // don't nag on every pan
            _regionToastLast = now;
            _dlmapToast('Fetching region data…');
        }

        // How long after page start does the DP layer actually become usable? Recorded
        // now, BEFORE the staged fast path exists, so the staged version has a real
        // monolith-only control to be measured against rather than a remembered figure.
        // `cold` separates the case that matters — a first visit paying the full 1.02 MB —
        // from a warm localStorage hit, which resolves synchronously and is ~0 ms.
        var _dpReadyReported = false;
        var _dpWasCold = false;
        function _reportDpReady(ok) {
            if (_dpReadyReported) return;
            _dpReadyReported = true;
            try {
                mmAnalytics.event('dp_data_ready', {
                    ms: Math.round(performance.now()),
                    ok: ok ? 1 : 0,
                    cold: _dpWasCold ? 1 : 0,
                    records: (dpLayerData && dpLayerData.length) || 0
                });
            } catch (e) {}
        }

        function fetchDPLayerData() {
            try { _dpWasCold = !localStorage.getItem('layer_dp'); } catch (e) { _dpWasCold = true; }
            getCachedOrFetchLayer('layer_dp', DP_URL_DATABASE_NAME, 'layer_dp', fetchDPLayerData, _dpProgress).then(data => {
                if (!data) {
                    // Retry before declaring the layer empty — see the note above.
                    if (_retryLayerFetch('dp', fetchDPLayerData)) return;
                    dpDataLoaded = true;          // give up: unblock the gate so the UI can speak
                    _showLayerFailBanner();
                    _reportDpReady(false);
                    // The monolith gave up, so nothing will ever replace the staged
                    // overlays. Drop them rather than leaving a partial map that looks
                    // complete — the fail banner is now the honest state.
                    try { _fastTeardown(); } catch (e) {}
                    return;
                }
                dpLayerData = applyLayerData(data, "Development Plan", true);
                dpTileStatus = Array(dpLayerData.length).fill(false);
                stickyTile = null;
                stickyDistrict = null;
                dpDataLoaded = true;
                _reportDpReady(true);
                loadTilesBasedOnViewport();
                _loadLocks();
                _loadZones();
                // Hand over double-buffered: the real dp overlays were just pushed
                // above, so drop the staged ones on the NEXT frame. Tearing down first
                // would blink the region out and back in.
                if (dpFastDataLoaded) {
                    // 🛑 rAF alone is not enough: it NEVER FIRES IN A BACKGROUND TAB.
                    // A map opened via middle-click / "open in new tab", or one the user
                    // switched away from mid-load, would never tear the staged layer down —
                    // leaving its overlays on the map double-drawing every region the real
                    // layer also draws, and leaking dpFastLayerData for the session.
                    // Verified: in a hidden tab rAF did not fire within 1200 ms.
                    // Race a timeout against it; _fastTeardown is idempotent, and in a
                    // visible tab rAF wins at ~16 ms so the double-buffered handover
                    // (real overlays pushed before staged ones are removed) is preserved.
                    let _handoverDone = false;
                    const _fastHandover = function () {
                        if (_handoverDone) return;
                        _handoverDone = true;
                        try { _fastTeardown(); } catch (e) {}
                    };
                    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(_fastHandover);
                    setTimeout(_fastHandover, 250);
                }
                // If village markers were created before DP data arrived, isInsideDPRegion
                // returned false for every village and markers leaked into DP regions.
                // Re-create now that dpLayerData is populated so the filter applies.
                if (isVillageLayerVisible && villageLayerData.length > 0) {
                    createVillageMarkers();
                }
                maybeRerunZoomCheck();
            }).catch(error => {
                // applyLayerData/parseKML throwing here would leave dpDataLoaded false,
                // and BOTH the zoom_changed gate and maybeRerunZoomCheck() early-return
                // on that flag — so the map would stay capped at MAX_FREE_ZOOM for the
                // rest of the session with no paywall and no error shown. Never leave
                // the gate permanently disarmed.
                console.error("Error fetching DP data:", error);
                dpDataLoaded = true;
                _showLayerFailBanner();
                _reportDpReady(false);
                // Same reason as the !data branch: nothing will replace these now.
                try { _fastTeardown(); } catch (e) {}
                maybeRerunZoomCheck();
            });
        }

        function fetchVillageLayerData() {
            getCachedOrFetchLayer('layer_village', VILLAGE_URL_DATABASE_NAME, 'layer_village', fetchVillageLayerData).then(data => {
                if (!data) {
                    if (_retryLayerFetch('village', fetchVillageLayerData)) return;
                    villageDataLoaded = true;
                    _showLayerFailBanner();
                    return;
                }
                villageLayerData = applyLayerData(data, "Village Plan");
                villageTileStatus = Array(villageLayerData.length).fill(false);
                villageDataLoaded = true;
                loadTilesBasedOnViewport();
                if (isVillageLayerVisible && villageMarkers.size === 0) createVillageMarkers();
                maybeRerunZoomCheck();
            }).catch(error => {
                console.error("Error fetching Village data:", error);
                villageDataLoaded = true;
                _showLayerFailBanner();
                maybeRerunZoomCheck();
            });
        }

        // After a layer fetcher completes, if both DP and village data are now
        // loaded AND the user is already at a premium zoom from a restored
        // position, re-dispatch zoom_changed so the listener can correctly
        // decide whether to show the access dialog or unlock tiles.
        // Layer data now starts at initMap, before sign-in resolves (see the note there),
        // so it can land before this visitor's purchases are known. Judging a restored
        // premium zoom at that moment would clamp a paying customer to 14 and flash the
        // paywall until getPurchaseStatus answered. Hold the startup re-check until the
        // auth listener says entitlements are known, and let it re-run it then.
        var _entitlementsKnown = false;
        function _setEntitlementsKnown() {
            if (_entitlementsKnown) return;
            _entitlementsKnown = true;
            maybeRerunZoomCheck();
        }

        function maybeRerunZoomCheck() {
            if (!_entitlementsKnown) return;
            if (!dpDataLoaded || !villageDataLoaded) return;
            if (!map) return;
            try {
                if (map.getZoom() >= MAX_FREE_ZOOM) {
                    google.maps.event.trigger(map, 'zoom_changed');
                }
            } catch (e) { /* ignore */ }
        }

        // Show "Load Old Maps" when the crosshair is inside an oldDPPlanGIS polygon (or the old plans are on)
        let oldDPGISPolygons = []; // parsed polygons from oldDPPlanGIS, each with its buttonName
        let oldDPGISLoaded = false;

        // Filled by fetchOldDPLayerData, so a list published since the last visit reaches the button too.
        // (Until 2026-12-12 a separate one-time load filled it from the saved copy: a returning visitor got
        // the button of a newly published old plan only on the NEXT page load.)
        function setOldMapsRegions(data) {
            const polygons = [];
            for (const key in data) {
                const item = data[key];
                if (!item || !item.kml) continue;
                try {
                    const polygon = parseKML(item.kml);
                    if (!polygon) continue;
                    polygon.buttonName = String(item.buttonName || '').trim();
                    polygons.push(polygon);
                } catch (e) { /* skip bad entries */ }
            }
            oldDPGISPolygons = polygons;
            oldDPGISLoaded = true;
        }

        function updateOldMapsButtonVisibility() {
            const btn = document.getElementById('btn-old-maps');
            if (!oldDPGISLoaded || oldDPGISPolygons.length === 0) {
                btn.style.display = 'none';
                return;
            }
            if (!map) return;
            const c = map.getCenter();
            const center = { lat: c.lat(), lng: c.lng() };
            const here = oldDPGISPolygons.filter(polygon => pointInPolygon(center, polygon.outer));
            // The old plan's own name for the button (sheet oldDPPlanGIS, column buttonName), else the usual one.
            const named = here.find(polygon => polygon.buttonName);
            btn.textContent = isShowingOldMaps ? 'Load New Maps' : (named ? named.buttonName : 'Load Old Maps');
            btn.style.display = here.length || isShowingOldMaps ? '' : 'none';
        }

        function fetchOldDPLayerData() {
            function onOldDPReady() {
                if (oldDPLayerData.length === 0) return;
                oldDPDataAvailable = true;
                updateOldMapsButtonVisibility();
                if (isShowingOldMaps && isDPLayerVisible) loadTilesBasedOnViewport();
            }

            getCachedOrFetchLayer('layer_olddp', OLD_DP_URL_DATABASE_NAME, 'layer_olddp', fetchOldDPLayerData).then(data => {
                if (!data) {
                    oldDPDataLoaded = true;
                    localStorage.removeItem('layer_olddp');
                    oldDPLayerData = [];
                    updateOldMapsButtonVisibility();
                    return;
                }
                setOldMapsRegions(data);
                oldDPLayerData = applyLayerData(data, "Old Development Plan", true);
                oldDPTileStatus = Array(oldDPLayerData.length).fill(false);
                oldDPDataLoaded = true;
                onOldDPReady();
            }).catch(error => console.error("Error fetching Old DP data:", error));
        }

        function computeBBox(polygon) {
            if (!polygon || polygon.length === 0) return null;
            let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
            for (const v of polygon) {
                if (v.lat < minLat) minLat = v.lat;
                if (v.lat > maxLat) maxLat = v.lat;
                if (v.lng < minLng) minLng = v.lng;
                if (v.lng > maxLng) maxLng = v.lng;
            }
            return { minLat, maxLat, minLng, maxLng };
        }

        // --- Village marker helpers ---
        function calculatePolygonCenter(polygon) {
            if (!polygon || polygon.length === 0) return null;
            let latSum = 0, lngSum = 0;
            for (const v of polygon) { latSum += v.lat; lngSum += v.lng; }
            return { lat: latSum / polygon.length, lng: lngSum / polygon.length };
        }

        function getVillageCenter(layerItem) {
            if (layerItem.latLng) {
                const parts = layerItem.latLng.split(',');
                if (parts.length >= 2) {
                    const lat = parseFloat(parts[0].trim());
                    const lng = parseFloat(parts[1].trim());
                    if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
                }
            }
            return calculatePolygonCenter(layerItem.polygon);
        }

        // Check if a point is inside any DP plan polygon
        function isInsideDPRegion(center) {
            if (!dpLayerData || dpLayerData.length === 0) return false;
            var pt = { lat: center.lat, lng: center.lng };
            // PERF (maps10 fix #6): use _checkLayerEntryAtPoint so merged
            // entries walk their actual sub-sheet polygons instead of the
            // 4-corner union rectangle. Without this, every village near a
            // merged DP region (e.g. Pune) gets a false-positive "inside DP"
            // and createVillageMarkers skips it — so no marker shows up.
            // Phase 1: candidate list is index-narrowed when available.
            var cands = _candidateIndicesAtPoint(dpLayerData, pt);
            for (var i = 0; i < cands.length; i++) {
                if (_checkLayerEntryAtPoint(dpLayerData[cands[i]], pt).inside) return true;
            }
            return false;
        }

        // Find the DP region's productPurchaseID for a village (spatial lookup like Android)
        function getDPProductIdForVillage(villageItem) {
            var center = getVillageCenter(villageItem);
            if (!center) return null;
            var pt = { lat: center.lat, lng: center.lng };

            // Check current DP polygons (merged-entry safe via _checkLayerEntryAtPoint)
            // Phase 1: candidate list is index-narrowed when available.
            if (dpLayerData && dpLayerData.length > 0) {
                var dpCands = _candidateIndicesAtPoint(dpLayerData, pt);
                for (var i = 0; i < dpCands.length; i++) {
                    var dp = dpLayerData[dpCands[i]];
                    if (_checkLayerEntryAtPoint(dp, pt).inside) {
                        return dp.productPurchaseID || null;
                    }
                }
            }

            // Check old DP polygons (like Android's oldDPPolygonArraylist)
            if (typeof oldDPLayerData !== 'undefined' && oldDPLayerData && oldDPLayerData.length > 0) {
                var oldCands = _candidateIndicesAtPoint(oldDPLayerData, pt);
                for (var j = 0; j < oldCands.length; j++) {
                    var od = oldDPLayerData[oldCands[j]];
                    if (_checkLayerEntryAtPoint(od, pt).inside) {
                        return od.productPurchaseID || null;
                    }
                }
            }

            // Fallback: if village is known to be inside a DP region (from isInsideDPRegion check
            // used for marker visibility), try matching via menuGIS data
            if (villageItem.productPurchaseID) {
                // Check if any menuGIS district name partially matches the productPurchaseID
                for (var k = 0; k < menuData.length; k++) {
                    if (!menuData[k].productPurchaseID) continue;
                    var menuPid = menuData[k].productPurchaseID.toLowerCase().replace(/gst$/, '');
                    var villagePid = villageItem.productPurchaseID.toLowerCase().replace(/gst$/, '');
                    if (menuPid === villagePid || menuPid === 'district' + villagePid || 'district' + menuPid === villagePid) {
                        return menuData[k].productPurchaseID;
                    }
                }
            }

            // Last resort: if isInsideDPRegion says yes but we can't find the product ID,
            // return a truthy placeholder so the base plan dialog still shows
            if (isInsideDPRegion(pt)) {
                return '__dp_region_unknown__';
            }

            return null;
        }

        function getVillageMarkerIcon(villageName, isPurchased) {
            var bgColor = isPurchased ? '%234CAF50' : '%23FFFFFF';
            var borderColor = isPurchased ? '%232E7D32' : '%23999999';
            var textColor = isPurchased ? '%23FFFFFF' : '%23333333';
            var subColor = isPurchased ? '%23C8E6C9' : '%23999999';
            var displayName = villageName.length > 20 ? villageName.substring(0, 20) + '...' : villageName;

            // Sub text: time remaining (matches settings-bar format) or "Click to purchase"
            var subText = '';
            if (isPurchased) {
                var entry = villagePurchases.get(villageName);
                if (entry) {
                    subText = calcDaysLeft(entry.expiry) + ' left';
                }
            } else {
                subText = 'Click to purchase';
            }

            var charWidth = 6.5;
            var padding = 16;
            var nameWidth = Math.ceil(displayName.length * charWidth + padding * 2);
            var subWidth = Math.ceil(subText.length * 5.5 + padding * 2);
            var width = Math.max(nameWidth, subWidth, 50);
            var height = 40;
            var arrowH = 8;
            var totalH = height + arrowH;
            var rx = 12;
            var cx = width / 2;

            var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + totalH + '">' +
                '<rect x="1" y="1" width="' + (width - 2) + '" height="' + (height - 2) + '" rx="' + rx + '" ' +
                'fill="' + bgColor + '" stroke="' + borderColor + '" stroke-width="1.5"/>' +
                '<polygon points="' + (cx - 5) + ',' + (height - 1) + ' ' + (cx + 5) + ',' + (height - 1) + ' ' + cx + ',' + totalH + '" ' +
                'fill="' + bgColor + '" stroke="' + borderColor + '" stroke-width="1.5" stroke-linejoin="round"/>' +
                '<line x1="' + (cx - 4) + '" y1="' + (height - 1) + '" x2="' + (cx + 4) + '" y2="' + (height - 1) + '" stroke="' + bgColor + '" stroke-width="2"/>' +
                '<text x="' + cx + '" y="16" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="bold" fill="' + textColor + '">' +
                displayName.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</text>' +
                '<text x="' + cx + '" y="30" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" fill="' + subColor + '">' +
                subText + '</text></svg>';

            return {
                url: 'data:image/svg+xml;charset=UTF-8,' + svg,
                scaledSize: new google.maps.Size(width, totalH),
                anchor: new google.maps.Point(cx, totalH)
            };
        }

        function hasVillagePurchase(villageName) {
            const entry = villagePurchases.get(villageName);
            return entry && entry.expiry > Date.now();
        }

        async function fetchVillagePurchases() {
            if (!currentUser || currentUser.isAnonymous || !currentUser.email) return;
            try {
                const emailKey = currentUser.email.replace(/\./g, ',');
                const snap = await firebase.database()
                    .ref('GISWebVillagePurchases/' + emailKey)
                    .once('value');
                const data = snap.val() || {};
                villagePurchases.clear();
                Object.entries(data).forEach(function(entry) {
                    var vName = entry[0], raw = entry[1];
                    var expiry = typeof raw === 'number' ? raw : (raw && raw.expiry ? raw.expiry : 0);
                    if (expiry > Date.now()) {
                        villagePurchases.set(vName, { expiry: expiry, plan: raw.plan || 'village_plan' });
                    }
                });
                updateVillageMarkerStyles();
            } catch (e) {
                console.error('Failed to fetch village purchases:', e);
            }
        }

        function createVillageMarkers() {
            // Clear existing markers
            villageMarkers.forEach(function(marker) { marker.setMap(null); });
            villageMarkers.clear();
            populateVillageDataLookup();

            // Create markers ONLY for villages outside DP plan regions
            villageLayerData.forEach(function(item) {
                if (!item.villageName) return;
                var center = getVillageCenter(item);
                if (!center) return;
                // Skip villages inside DP regions — those are accessed via addon panel
                if (isInsideDPRegion(center)) return;

                var isPurchased = hasVillagePurchase(item.villageName);
                var marker = new google.maps.Marker({
                    position: center,
                    map: null, // controlled by updateVillageMarkerVisibility
                    title: item.villageName,
                    icon: getVillageMarkerIcon(item.villageName, isPurchased),
                    zIndex: 1000
                });
                marker.addListener('click', (function(villageItem) {
                    return function() { onVillageMarkerClick(villageItem); };
                })(item));
                villageMarkers.set(item.villageName, marker);
            });

            updateVillageMarkerVisibility();
        }

        function getVillagesInView() {
            if (!map || !isVillageLayerVisible || villageLayerData.length === 0) return [];
            var zoom = map.getZoom();
            if (zoom < MIN_ZOOM_FOR_VILLAGE_MARKERS) return [];
            var bounds = map.getBounds();
            if (!bounds) return [];
            // PERF (perf #11): bbox prefilter on cached numeric centers. No
            // google.maps.LatLng allocation, no bounds.contains call, no
            // getVillageCenter polygon walk. ~50–100x faster on Pune at z13.
            var ne = bounds.getNorthEast();
            var sw = bounds.getSouthWest();
            var minLat = sw.lat(), maxLat = ne.lat();
            var minLng = sw.lng(), maxLng = ne.lng();
            var result = [];
            for (var i = 0; i < villageLayerData.length; i++) {
                var item = villageLayerData[i];
                if (!item.villageName) continue;
                var lat = item._centerLat;
                var lng = item._centerLng;
                if (lat == null || lng == null) continue;
                if (lat < minLat || lat > maxLat || lng < minLng || lng > maxLng) continue;
                result.push(item);
            }
            return result;
        }

        function updateAddonButtonVisibility() {
            var btn = document.getElementById('btn-addon-maps');
            if (!btn) return;
            var inView = getVillagesInView();
            if (inView.length > 0) {
                btn.textContent = inView.length + ' Add-On Maps';
                btn.style.display = '';
            } else {
                btn.style.display = 'none';
            }
        }

        // Smooth zoom — steps one level at a time for animated effect
        function smoothZoomTo(targetZoom) {
            if (!map) return;
            var current = map.getZoom();
            if (current === targetZoom) return;
            var step = targetZoom > current ? 1 : -1;
            var listener = google.maps.event.addListener(map, 'idle', function() {
                var z = map.getZoom();
                if ((step > 0 && z >= targetZoom) || (step < 0 && z <= targetZoom)) {
                    google.maps.event.removeListener(listener);
                    return;
                }
                map.setZoom(z + step);
            });
            map.setZoom(current + step);
        }

        function zoomToVillage(villageItem) {
            var center = getVillageCenter(villageItem);
            if (!center) return;
            zoomBypassActive = true;
            map.panTo(center);
            smoothZoomTo(17);
            google.maps.event.addListenerOnce(map, 'idle', function() { zoomBypassActive = false; });
        }

        function showAddonMapsPanel() {
            var overlay = document.getElementById('addon-panel-overlay');
            var titleEl = document.getElementById('addon-panel-title');
            var listEl = document.getElementById('addon-panel-list');
            var searchEl = document.getElementById('addon-panel-search');

            var inView = getVillagesInView();
            var inViewNames = new Set(inView.map(function(v) { return v.villageName; }));
            // All villages with names for search
            var allVillages = villageLayerData.filter(function(v) { return !!v.villageName; });
            titleEl.textContent = inView.length + ' Add-On Maps in view';
            searchEl.value = '';

            function renderList(query) {
                listEl.innerHTML = '';
                var source, isSearching = false;
                if (query) {
                    // When searching, search ALL villages
                    isSearching = true;
                    var q = query.toLowerCase();
                    source = allVillages.filter(function(v) { return v.villageName.toLowerCase().indexOf(q) >= 0; });
                } else {
                    // No search — show only in-view villages
                    source = inView;
                }
                var filtered = source;
                // Sort: purchased first, then alphabetical
                filtered.sort(function(a, b) {
                    var ap = hasVillagePurchase(a.villageName) ? 0 : 1;
                    var bp = hasVillagePurchase(b.villageName) ? 0 : 1;
                    if (ap !== bp) return ap - bp;
                    return a.villageName.localeCompare(b.villageName);
                });

                if (filtered.length === 0) {
                    listEl.innerHTML = '<div style="padding:24px;text-align:center;color:#999;font-size:13px;">No villages found</div>';
                    return;
                }

                filtered.forEach(function(item) {
                    var isPurchased = hasVillagePurchase(item.villageName);
                    var itemDPPid = getDPProductIdForVillage(item);
                    var hasDPPass = itemDPPid ? hasPurchase(itemDPPid) : true; // true if not in any DP region
                    var badge = '';
                    if (isPurchased) {
                        var entry = villagePurchases.get(item.villageName);
                        var daysLeft = Math.ceil((entry.expiry - Date.now()) / (24 * 60 * 60 * 1000));
                        badge = '<span style="font-size:11px;background:#E8F5E9;color:#2E7D32;padding:2px 8px;border-radius:10px;font-weight:600;">Purchased \u2014 ' + daysLeft + 'd</span>';
                    } else if (!hasDPPass) {
                        badge = '<span style="font-size:11px;background:#FFF3E0;color:#E65100;padding:2px 8px;border-radius:10px;font-weight:600;">Region Required</span>';
                    } else {
                        badge = '<span style="font-size:11px;background:#E3F2FD;color:#1565C0;padding:2px 8px;border-radius:10px;font-weight:600;cursor:pointer;">Purchase</span>';
                    }

                    var inViewChip = '';
                    if (isSearching && inViewNames.has(item.villageName)) {
                        inViewChip = '<span style="font-size:9px;background:#E8F5E9;color:#2E7D32;padding:1px 5px;border-radius:6px;margin-right:6px;">In View</span>';
                    }

                    var row = document.createElement('div');
                    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 16px;cursor:pointer;border-bottom:1px solid #f0f0f0;';
                    row.innerHTML = '<span style="font-size:13px;font-weight:500;color:#333;flex:1;margin-right:8px;">' +
                        item.villageName.replace(/&/g,'&amp;').replace(/</g,'&lt;') + '</span>' + inViewChip + badge;

                    row.addEventListener('mouseenter', function() { this.style.background = '#f5f5f5'; });
                    row.addEventListener('mouseleave', function() { this.style.background = ''; });

                    row.addEventListener('click', (function(villageItem) {
                        return function() {
                            overlay.classList.remove('open');
                            // Delay so the back-button history cleanup from addon panel
                            // close completes before the next dialog opens
                            setTimeout(function() {
                                onVillageMarkerClick(villageItem);
                            }, 300);
                        };
                    })(item));

                    listEl.appendChild(row);
                });
            }

            renderList('');

            // Wire search
            searchEl.oninput = function() { renderList(this.value.trim()); };

            // Close handler
            document.getElementById('addon-panel-close').onclick = function() {
                overlay.classList.remove('open');
            };

            overlay.classList.add('open');
        }

        var MIN_ZOOM_FOR_VILLAGE_MARKERS = 13;

        // Populate villageDataByName without creating map markers
        // Villages are browsed/purchased only via the Add-On Maps panel
        function populateVillageDataLookup() {
            villageDataByName.clear();
            villageLayerData.forEach(function(item) {
                if (item.villageName) villageDataByName.set(item.villageName, item);
            });
            updateAddonButtonVisibility();
        }

        // PERF (perf #11): track which markers are currently attached to the
        // map so updateVillageMarkerVisibility can skip the no-op setMap
        // calls. Pans within the same visible-village set become near-free.
        var _currentlyVisibleVillageMarkers = new Set();

        function updateVillageMarkerVisibility() {
            var zoom = map ? map.getZoom() : 0;
            var shouldShow = isVillageLayerVisible && zoom >= MIN_ZOOM_FOR_VILLAGE_MARKERS;

            if (!shouldShow) {
                // Hide whatever's currently shown
                if (_currentlyVisibleVillageMarkers.size > 0) {
                    _currentlyVisibleVillageMarkers.forEach(function(name) {
                        var m = villageMarkers.get(name);
                        if (m) m.setMap(null);
                    });
                    _currentlyVisibleVillageMarkers.clear();
                }
                updateAddonButtonVisibility();
                return;
            }

            // Compute the new visible set via the same bbox prefilter as
            // getVillagesInView. Uses the cached numeric centers populated by
            // processLayerData — no LatLng allocations, no getVillageCenter calls.
            var bounds = map.getBounds();
            if (!bounds) return;
            var ne = bounds.getNorthEast(), sw = bounds.getSouthWest();
            var minLat = sw.lat(), maxLat = ne.lat();
            var minLng = sw.lng(), maxLng = ne.lng();

            var newVisible = new Set();
            villageMarkers.forEach(function(marker, name) {
                var item = villageDataByName.get(name);
                if (!item) return;
                var lat = item._centerLat;
                var lng = item._centerLng;
                if (lat == null || lng == null) return;
                if (lat < minLat || lat > maxLat || lng < minLng || lng > maxLng) return;
                newVisible.add(name);
            });

            // Diff: only setMap for markers that actually changed visibility
            _currentlyVisibleVillageMarkers.forEach(function(name) {
                if (!newVisible.has(name)) {
                    var m = villageMarkers.get(name);
                    if (m) m.setMap(null);
                }
            });
            newVisible.forEach(function(name) {
                if (!_currentlyVisibleVillageMarkers.has(name)) {
                    var m = villageMarkers.get(name);
                    if (m) m.setMap(map);
                }
            });
            _currentlyVisibleVillageMarkers = newVisible;

            updateAddonButtonVisibility();
        }

        function updateVillageMarkerStyles() {
            villageMarkers.forEach(function(marker, villageName) {
                var isPurchased = hasVillagePurchase(villageName);
                marker.setIcon(getVillageMarkerIcon(villageName, isPurchased));
            });
        }

        function onVillageMarkerClick(villageItem) {
            var villageName = villageItem.villageName;

            if (hasVillagePurchase(villageName)) {
                // Already purchased — zoom to village at 17
                zoomToVillage(villageItem);
                updateStatus(villageName + ' — purchased');
                return;
            }

            // Check if DP region is purchased first (spatial lookup)
            var dpProductId = getDPProductIdForVillage(villageItem);
            if (dpProductId && !hasPurchase(dpProductId)) {
                // Don't zoom — just show the base plan dialog
                // Zooming would trigger the zoom_changed paywall simultaneously
                pendingVillageAfterDP = villageItem;
                var district = findDistrictByPurchaseId(dpProductId);
                // Fallback: try findDistrictAtCenter for the name
                if (!district) district = findDistrictAtCenter();
                var regionName = district ? district.districtName : 'this region';
                var districtObj = district || { productPurchaseID: dpProductId, districtName: regionName };
                showBasePlanRequiredDialog(villageItem.villageName, regionName, districtObj);
                return;
            }

            // DP is purchased (or no DP) — move to village and show purchase dialog
            var center = getVillageCenter(villageItem);
            if (center) {
                zoomBypassActive = true;
                map.panTo(center);
                if (map.getZoom() < 15) smoothZoomTo(15);
                google.maps.event.addListenerOnce(map, 'idle', function() { zoomBypassActive = false; });
            }
            showVillagePurchaseDialog(villageItem);
        }

        function showBasePlanRequiredDialog(villageName, regionName, districtObj) {
            var overlay = document.getElementById('baseplan-required-overlay');
            document.getElementById('baseplan-title').textContent = 'Subscribe to ' + regionName;
            document.getElementById('baseplan-desc').textContent = 'The village plan add-on for ' + villageName + ' requires the ' + regionName + ' Development Plan base plan to be purchased first.';

            // Replace button to clear old listeners
            var subscribeBtn = document.getElementById('baseplan-subscribe-btn');
            var newBtn = subscribeBtn.cloneNode(true);
            newBtn.id = 'baseplan-subscribe-btn';
            newBtn.textContent = 'Subscribe to ' + regionName;
            subscribeBtn.parentNode.replaceChild(newBtn, subscribeBtn);

            newBtn.addEventListener('click', function() {
                overlay.classList.remove('open');
                // Delay so the back-button history cleanup from baseplan dialog
                // close completes before the zoom-restrict dialog opens
                setTimeout(function() {
                    showZoomRestrictionDialog(districtObj);
                }, 300);
            });

            document.getElementById('baseplan-cancel-btn').onclick = function() {
                overlay.classList.remove('open');
                pendingVillageAfterDP = null;
                // Also dismiss any zoom-restrict dialog that might be underneath
                document.getElementById('zoom-restrict-overlay').classList.remove('open');
                enableMapInteraction();
            };

            overlay.classList.add('open');
        }

        function showVillagePurchaseDialog(villageItem) {
            var overlay = document.getElementById('village-purchase-overlay');
            var title = document.getElementById('village-purchase-title');
            var desc = document.getElementById('village-purchase-desc');
            var priceEl = document.getElementById('village-price-amount');
            var actionBtn = document.getElementById('village-purchase-action');

            title.textContent = villageItem.villageName;
            desc.textContent = 'Unlock the village plan map for ' + villageItem.villageName + '. Full access for 7 days.';

            // Get village plan price from pre-fetched pricing cache
            var price = cachedPricing.get('villagePlanDefault') || cachedPricing.get('default') || null;
            if (price) {
                priceEl.textContent = '\u20B9' + price;
            } else {
                priceEl.textContent = 'Loading...';
                var priceCheck = setInterval(function() {
                    var p = cachedPricing.get('villagePlanDefault') || cachedPricing.get('default');
                    if (p) { priceEl.textContent = '\u20B9' + p; clearInterval(priceCheck); }
                }, 500);
                setTimeout(function() { clearInterval(priceCheck); }, 10000);
            }

            // Replace button to clear old listeners
            var newBtn = actionBtn.cloneNode(true);
            newBtn.id = 'village-purchase-action';
            actionBtn.parentNode.replaceChild(newBtn, actionBtn);

            newBtn.addEventListener('click', function() {
                overlay.classList.remove('open');
                setTimeout(function() {
                    buyVillage(villageItem.villageName);
                }, 300);
            });

            document.getElementById('village-purchase-cancel').onclick = function() {
                overlay.classList.remove('open');
            };

            document.getElementById('village-support-btn').onclick = function() {
                overlay.classList.remove('open');
                openSupportForm(null, false);
            };

            overlay.classList.add('open');

            // App hints (Phone or iPhone? / Android app / Windows app): see initAppHintCarousel.
            initAppHintCarousel(document.getElementById('village-app-hints-scroll'),
                document.getElementById('village-app-hint-dots'), overlay, 'village-app-hint-i');
        }

        async function buyVillage(villageName) {
            if (!currentUser || currentUser.isAnonymous) {
                pendingPurchase = { villageName: villageName, purchaseType: 'village' };
                document.getElementById('auth-dialog-desc').textContent =
                    'Sign in with your Google account to purchase the village plan for ' + villageName + '.';
                document.getElementById('auth-dialog-weblabel').style.display = 'block';
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }

            // Silent-unlock if already active — post-login resume over an
            // already-purchased village should show the toast, not re-prompt payment.
            if (hasVillagePurchase(villageName)) {
                showUnlockToast(villageName);
                updateVillageMarkerStyles();
                var vItem = villageDataByName.get(villageName);
                if (vItem) zoomToVillage(vItem);
                return;
            }

            var loadingOverlay = document.getElementById('payment-loading-overlay');
            document.getElementById('payment-loading-sub').textContent = 'Village Plan: ' + villageName;
            loadingOverlay.classList.add('open');

            try {
                loadRazorpay().catch(function() {});
                var createOrder = functions.httpsCallable('createOrder');
                var result = await createOrder({
                    productId: 'villagePlanDefault',
                    regionName: villageName,
                    purchaseType: 'village',
                    villageName: villageName
                });
                var data = result.data;

                loadingOverlay.classList.remove('open');

                var options = {
                    key: 'rzp_live_SXr1BKnoysSo9r',
                    order_id: data.orderId,
                    amount: data.amount,
                    currency: data.currency || 'INR',
                    name: 'Village Plan (GIS)',
                    description: 'Web only (not Android) — 7-Day Pass: ' + villageName,
                    prefill: { email: currentUser.email, name: currentUser.displayName || '' },
                    // Checkout email locked to the signed-in account (see the 7-Day Pass checkout).
                    readonly: { email: true },
                    theme: { color: '#1565C0' },
                    handler: async function(response) {
                        updateStatus('Payment successful! Activating...');
                        try {
                            var confirmPayment = functions.httpsCallable('confirmPayment');
                            await confirmPayment({
                                razorpay_payment_id: response.razorpay_payment_id,
                                razorpay_order_id: response.razorpay_order_id,
                                razorpay_signature: response.razorpay_signature,
                                productId: 'villagePlanDefault',
                                regionName: villageName,
                                purchaseType: 'village',
                                villageName: villageName
                            });
                            try {
                                mmAnalytics.event('purchase', {
                                    transaction_id: response.razorpay_payment_id,
                                    value: (data.amount || 0) / 100,
                                    currency: data.currency || 'INR',
                                    items: [{ item_id: 'villagePlanDefault', item_name: villageName, item_category: 'village' }]
                                });
                                mmAnalytics.clarityTag('plan', 'paid');
                            } catch (e) {}
                            await fetchVillagePurchases();
                            // Reload village tiles
                            clearAllLayersOfType(villageOverlays);
                            villageTileStatus = Array(villageLayerData.length).fill(false);
                            loadTilesBasedOnViewport();
                            updateAddonButtonVisibility();
                            // Zoom to the purchased village at level 17
                            var vItem = villageDataByName.get(villageName);
                            if (vItem) zoomToVillage(vItem);
                            updateStatus('Village plan activated for ' + villageName + '!');
                        } catch (e) {
                            console.error('Confirm payment error:', e);
                            setTimeout(function() { fetchVillagePurchases(); }, 3000);
                        }
                    },
                    modal: {
                        ondismiss: function() { updateStatus('Payment cancelled'); }
                    }
                };

                await loadRazorpay();
                try {
                    mmAnalytics.event('begin_checkout', {
                        currency: data.currency || 'INR',
                        value: (data.amount || 0) / 100,
                        items: [{ item_id: 'villagePlanDefault', item_name: villageName, item_category: 'village' }]
                    });
                } catch (e) {}
                var rzp = new Razorpay(options);
                try {
                    rzp.on('payment.failed', function(resp) {
                        var err = (resp && resp.error) || {};
                        mmAnalytics.event('payment_failed', {
                            item_id: 'villagePlanDefault',
                            item_category: 'village',
                            code: String(err.code || '').slice(0, 60),
                            reason: String(err.reason || err.description || '').slice(0, 120)
                        });
                    });
                } catch (e) {}
                rzp.open();
            } catch (error) {
                loadingOverlay.classList.remove('open');
                var ecode = (error && error.code) || '';
                if (ecode === 'already-exists' || ecode === 'functions/already-exists') {
                    await fetchVillagePurchases();
                    updateVillageMarkerStyles();
                    showUnlockToast(villageName);
                } else {
                    alert('Payment error: ' + (error.message || JSON.stringify(error)));
                    updateStatus('Payment failed');
                }
            }
        }

        function processLayerData(data) {
            const result = [];

            for (const key in data) {
                if (data.hasOwnProperty(key)) {
                    const item = data[key];

                    if (item && item.kml && item.link) {
                        try {
                            const parsed = parseKML(item.kml);
                            const polygon = parsed ? parsed.outer : null;
                            const holes = parsed ? parsed.holes : [];

                            const entry = {
                                id: key,
                                link: item.link,
                                kml: item.kml,
                                polygon: polygon,
                                holes: holes,
                                bbox: computeBBox(polygon),
                                // Tiles are published over 11-18 by default, and a pyramid that
                                // goes deeper says so in MaxZoom. Defaulting a blank record to
                                // 0-22 is what let the worker dispatch z19-22 over pyramids that
                                // stop at 18 — 9,109 guaranteed 404s a day, 99% of them browsers
                                // (measured 2026-09-19), plus a blank screen where the user
                                // expected detail.
                                // 🛑 A folder deeper than 18 MUST carry MaxZoom in its record or
                                // this default clips it. Blank-but-deeper on 2026-09-20:
                                // Paithan inner 20 / outer 19, AlandiCorporation 21, Chakan 19,
                                // Sheet1PuneOuterDP 19 — fill those before promoting.
                                minZoom: parseInt(item.MinZoom || item.minZoom) || 11,
                                maxZoom: parseInt(item.MaxZoom || item.maxZoom) || 18,
                                zIndex: parseFloat(item.ZIndex || item.zIndex) || 0,
                                productPurchaseID: item.productPurchaseID || '',
                                villageName: item.VillageName || '',
                                latLng: item.LatitudeAndLongitude || ''
                            };

                            // PERF (perf #11): pre-compute the village center as
                            // plain numbers so getVillagesInView and
                            // updateVillageMarkerVisibility can do a 4-comparison
                            // bbox prefilter on every pan instead of allocating
                            // a google.maps.LatLng + calling bounds.contains per
                            // village. Only meaningful for village entries
                            // (DP/oldDP have empty villageName).
                            if (entry.villageName) {
                                const c = getVillageCenter(entry);
                                if (c) {
                                    entry._centerLat = c.lat;
                                    entry._centerLng = c.lng;
                                }
                            }

                            result.push(entry);
                        } catch (error) {
                            console.warn(`Error processing data item ${key}:`, error);
                        }
                    }
                }
            }

            // PERF (maps10): productPurchaseID merge moved into applyLayerData
            // and gated by a shouldMerge flag — DP/oldDP get merged, villages
            // do NOT (the village marker/addon code depends on per-entry
            // villageName/latLng fields the merge clears). See maps10 fix #5.
            return result;
        }

        function _mergeByProductPurchaseID(entries) {
            // 1. Count entries per productPurchaseID
            const counts = new Map();
            for (let i = 0; i < entries.length; i++) {
                const pid = entries[i].productPurchaseID;
                if (!pid) continue;
                counts.set(pid, (counts.get(pid) || 0) + 1);
            }

            // 2. Collect entries that need merging (any pid with count > 1)
            const groups = new Map();
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                const pid = e.productPurchaseID;
                if (!pid || counts.get(pid) === 1) continue;
                if (!groups.has(pid)) groups.set(pid, []);
                groups.get(pid).push(e);
            }

            if (groups.size === 0) return entries;  // nothing to merge

            // 3. Build one merged virtual entry per group
            const mergedByPid = new Map();
            groups.forEach(function(group, pid) {
                let n = -Infinity, s = Infinity, e = -Infinity, w = Infinity;
                let minZ = Infinity, maxZ = -Infinity;
                let zIdxMax = -Infinity;
                const subSheets = [];
                for (let i = 0; i < group.length; i++) {
                    const sub = group[i];
                    if (sub.bbox) {
                        if (sub.bbox.maxLat > n) n = sub.bbox.maxLat;
                        if (sub.bbox.minLat < s) s = sub.bbox.minLat;
                        if (sub.bbox.maxLng > e) e = sub.bbox.maxLng;
                        if (sub.bbox.minLng < w) w = sub.bbox.minLng;
                    }
                    if (typeof sub.minZoom === 'number' && sub.minZoom < minZ) minZ = sub.minZoom;
                    if (typeof sub.maxZoom === 'number' && sub.maxZoom > maxZ) maxZ = sub.maxZoom;
                    if (typeof sub.zIndex === 'number' && sub.zIndex > zIdxMax) zIdxMax = sub.zIndex;
                    subSheets.push({
                        id: sub.id,
                        link: sub.link,
                        polygon: sub.polygon,
                        holes: sub.holes || [],
                        bbox: sub.bbox,
                        minZoom: sub.minZoom,
                        maxZoom: sub.maxZoom,
                        zIndex: sub.zIndex
                    });
                }
                const mergedBbox = { minLat: s, maxLat: n, minLng: w, maxLng: e };
                // Polygon = bbox rectangle (4 corners). Rough but sufficient for
                // worker visibility tests + findDistrictAtCenter; per-tile
                // accuracy is enforced inside CanvasMapType.getTile.
                const mergedPolygon = [
                    { lat: s, lng: w },
                    { lat: n, lng: w },
                    { lat: n, lng: e },
                    { lat: s, lng: e }
                ];
                mergedByPid.set(pid, {
                    id: 'merged_' + pid,
                    link: '',
                    kml: '',
                    polygon: mergedPolygon,
                    bbox: mergedBbox,
                    minZoom: minZ === Infinity ? 0 : minZ,
                    maxZoom: maxZ === -Infinity ? 22 : maxZ,
                    zIndex: zIdxMax === -Infinity ? 0 : zIdxMax,
                    productPurchaseID: pid,
                    villageName: '',
                    latLng: '',
                    isMerged: true,
                    subSheets: subSheets
                });
            });

            // 4. Walk the original array, emit ungrouped entries as-is and
            //    emit each merged entry once at the position of its first
            //    sub-sheet so layering order is roughly preserved.
            const out = [];
            const emittedPids = new Set();
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                const pid = e.productPurchaseID;
                if (!pid || counts.get(pid) === 1) {
                    out.push(e);
                    continue;
                }
                if (emittedPids.has(pid)) continue;
                emittedPids.add(pid);
                out.push(mergedByPid.get(pid));
            }
            return out;
        }

        // Phase 1 spatial index — Flatbush bbox tree per layer array so that
        // isInsideDPRegion / getDPProductIdForVillage / findDistrictAtCenter
        // and the tile-visibility worker can stop linear-scanning 100–500
        // entries on every pan. Each merged entry also gets a sub-sheet
        // Flatbush consumed by CanvasMapType.getTile. Coordinates: x = lng,
        // y = lat.
        //
        // Side-channel via WeakMap (NOT expando properties on the arrays /
        // entries): the layer array is shipped to the tile worker via
        // postMessage, which structured-clones it. Flatbush instances hold
        // non-cloneable typed-array constructor refs (Float64Array etc.), so
        // attaching them as expando properties triggers DataCloneError.
        // WeakMap keeps them main-thread-only.
        const _layerIndexMeta = new WeakMap();  // layer array -> { index, indexBuffer, idxMap }
        const _subIndexMeta = new WeakMap();    // merged entry -> { index, idxMap }

        function _buildLayerIndex(entries) {
            if (!entries || entries.length === 0) return entries;
            if (typeof Flatbush === 'undefined') return entries;

            let nIndexable = 0;
            for (let i = 0; i < entries.length; i++) {
                if (entries[i] && entries[i].bbox) nIndexable++;
            }
            if (nIndexable === 0) return entries;

            const fb = new Flatbush(nIndexable);
            const idxMap = new Int32Array(nIndexable);
            let j = 0;
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                const b = e && e.bbox;
                if (!b) continue;
                fb.add(b.minLng, b.minLat, b.maxLng, b.maxLat);
                idxMap[j++] = i;

                // Sub-sheet index for merged entries.
                if (e.isMerged && Array.isArray(e.subSheets) && e.subSheets.length > 0) {
                    const subs = e.subSheets;
                    let nSub = 0;
                    for (let k = 0; k < subs.length; k++) if (subs[k] && subs[k].bbox) nSub++;
                    if (nSub > 0) {
                        const sfb = new Flatbush(nSub);
                        const subMap = new Int32Array(nSub);
                        let m = 0;
                        for (let k = 0; k < subs.length; k++) {
                            const sb = subs[k] && subs[k].bbox;
                            if (!sb) continue;
                            sfb.add(sb.minLng, sb.minLat, sb.maxLng, sb.maxLat);
                            subMap[m++] = k;
                        }
                        sfb.finish();
                        _subIndexMeta.set(e, { index: sfb, idxMap: subMap });
                    }
                }
            }
            fb.finish();
            _layerIndexMeta.set(entries, { index: fb, indexBuffer: fb.data, idxMap: idxMap });
            return entries;
        }

        function parseKML(kml) {
            if (!kml) return null;

            try {
                // KML format: "lng,lat,0 lng,lat,0 ... close lng,lat,0 ..."
                // The `close` keyword marks the end of one ring and the start
                // of the next. The first ring is the outer boundary; every
                // subsequent ring is a hole inside the outer (donut/polygon-
                // with-holes semantic). E.g. Solapur NonCongested = whole DP
                // outer + close + central congested area (drawn as a hole).
                const coordinates = kml.trim().split(" ");
                const rings = [];
                let current = [];

                for (const coord of coordinates) {
                    if (coord.includes("close")) {
                        if (current.length > 0) { rings.push(current); current = []; }
                        continue;
                    }
                    const parts = coord.replace(',0', '').split(',');
                    if (parts.length >= 2) {
                        try {
                            const lng = parseFloat(parts[0]);
                            const lat = parseFloat(parts[1]);
                            if (!isNaN(lat) && !isNaN(lng)) current.push({ lat, lng });
                        } catch (e) {
                            console.warn("Error parsing coordinate:", coord, e);
                        }
                    }
                }
                if (current.length > 0) rings.push(current);

                if (rings.length === 0 || rings[0].length <= 2) return null;
                return { outer: rings[0], holes: rings.slice(1).filter(r => r.length > 2) };
            } catch (error) {
                console.error("Error parsing KML:", error);
                return null;
            }
        }

        function loadTilesBasedOnViewport() {
            if (!map) return;
            if (!cfCookiesReady) return; // Don't request tile images before cookies are set
            const currentBounds = map.getBounds();
            if (!currentBounds) return;

            // Increment generation -- any in-flight worker results from older generations will be discarded
            currentGeneration++;

            const currentZoom = map.getZoom();

            // PERF (maps9): cancel every tile fetch that's not at the current
            // zoom across all DP/village/oldDP overlays. Stops bandwidth + decode
            // races between stale-zoom and new-zoom requests when the user
            // zooms 11 -> 12 -> 13 in quick succession.
            if (currentZoom !== _mmLastSeenZoom) {
                _mmLastSeenZoom = currentZoom;
                _mmCancelStaleZoomTiles(currentZoom);
            }
            const center = map.getCenter();
            const centerPoint = { lat: center.lat(), lng: center.lng() };
            const vp = {
                minLat: currentBounds.getSouthWest().lat(),
                maxLat: currentBounds.getNorthEast().lat(),
                minLng: currentBounds.getSouthWest().lng(),
                maxLng: currentBounds.getNorthEast().lng()
            };

            // Build list of visible layers to send to worker. The full polygon
            // data is cached inside the worker (see `layerCache` above) and only
            // resent when the main-thread array reference changes, e.g. after a
            // cache-version refetch. This keeps the per-pan message tiny.
            //
            // Zoom-gate: if the current zoom is outside a layer's range, skip
            // it entirely — no clone, no worker work, and existing overlays stay
            // put (they honor their own zMin_/zMax_ so no tiles render anyway).
            const activeTypes = [];
            const zl = ZOOM_LIMITS;

            function considerLayer(type, data, dataLoaded, visible, limits) {
                if (!visible || !dataLoaded || !data || !data.length) return;
                if (currentZoom < limits[0] || currentZoom > limits[1]) return;
                if (_workerSentRefs[type] !== data) {
                    const msg = { kind: 'loadLayer', type: type, data: data };
                    const transfer = [];
                    // Phase 1: ship the Flatbush index alongside the data. We
                    // slice the index ArrayBuffer + copy the idxMap so the
                    // main thread's Flatbush instance keeps working after the
                    // transfer detaches the worker-side buffers. Sidecar via
                    // _layerIndexMeta (NOT array expandos) — see comment by
                    // _buildLayerIndex for why.
                    const meta = _layerIndexMeta.get(data);
                    if (meta) {
                        msg.indexBuffer = meta.indexBuffer.slice(0);
                        msg.indexIdxMap = new Int32Array(meta.idxMap).buffer;
                        transfer.push(msg.indexBuffer, msg.indexIdxMap);
                    }
                    tileWorker.postMessage(msg, transfer);
                    _workerSentRefs[type] = data;
                }
                activeTypes.push({ type: type, zoomLimits: limits });
            }

            // DP: show new OR old, never both (controlled by isShowingOldMaps toggle)
            considerLayer('dp', dpLayerData, dpDataLoaded, isDPLayerVisible && !isShowingOldMaps, zl.dp);
            // Staged fast path — the `&& !dpDataLoaded` is what makes the handover
            // automatic and race-free: the instant the real layer lands, dpFast drops
            // out of activeTypes on the very next compute with no explicit coordination.
            considerLayer('dpFast', dpFastLayerData, dpFastDataLoaded && !dpDataLoaded, isDPLayerVisible && !isShowingOldMaps, zl.dpFast);
            considerLayer('oldDP', oldDPLayerData, oldDPDataLoaded, isDPLayerVisible && isShowingOldMaps, zl.oldDP);
            considerLayer('village', villageLayerData, villageDataLoaded, isVillageLayerVisible, zl.village);

            if (activeTypes.length === 0) return;

            // First time tiles have data ready — unblock deferred GeoJSON loading.
            // Village-boundary geojson zips are up to ~2 MB per district and parsing
            // them on the main thread competes with the first tile paint; defer to
            // browser idle so the map pixels land first.
            if (!tilesInitiated) {
                tilesInitiated = true;
                if (typeof window.requestIdleCallback === 'function') {
                    window.requestIdleCallback(function() { loadGeoJsonForViewport(); }, { timeout: 2000 });
                } else {
                    setTimeout(loadGeoJsonForViewport, 300);
                }
            }

            // Send to Web Worker -- polygon math runs in background thread
            tileWorker.postMessage({ kind: 'compute', generation: currentGeneration, activeTypes: activeTypes, currentZoom: currentZoom, centerPoint: centerPoint, vp: vp });
        }

        // Initialize a cache for tile loading
        const tileCache = new Map();

        // Custom MapType that renders tiles to <canvas> via off-DOM Image objects.
        // Why: native ImageMapType uses <img src=tile.png> which gets scraped by
        // Ctrl+S / File->Save As (browser refetches every <img src> into _files/).
        // Off-DOM Images are never in the DOM tree, so Save As can't see them;
        // canvas pixel data is runtime-only, so saved pages show blank tiles.
        // No CORS needed -- tainted canvas still displays, we just can't read pixels.
        // PERF (maps10): tile coord -> tile-center lat/lng (Web Mercator).
        // Used by CanvasMapType.getTile for merged-entry sub-sheet dispatch.
        function _tileCoordToCenterLatLng(x, y, z) {
            var n = Math.pow(2, z);
            var lng = ((x + 0.5) / n) * 360 - 180;
            var latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / n)));
            return { lat: latRad * 180 / Math.PI, lng: lng };
        }

        // PERF (perf #12 v2 REVERTED): _latLngToWorldPx removed. The world-pixel
        // vertex cache caused boundaries to shift during Google Maps' zoom
        // animations because the animation appears to use a CSS transform
        // (not a pure translation) that a single-reference-point delta
        // calculation can't capture. Reverted to the un-cached projection
        // path in VillageBoundaryOverlay.draw().

        // PERF (maps10 fix): full tile bbox in lat/lng. Needed because a tile
        // can straddle a sub-sheet boundary — its CENTER might be outside a
        // sub-sheet polygon while half its pixels are still inside. We use
        // bbox intersection instead of point-in-polygon to dispatch.
        function _tileCoordToBoundsLatLng(x, y, z) {
            var n = Math.pow(2, z);
            var minLng = (x / n) * 360 - 180;
            var maxLng = ((x + 1) / n) * 360 - 180;
            var maxLatRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n)));
            var minLatRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n)));
            return {
                minLat: minLatRad * 180 / Math.PI,
                maxLat: maxLatRad * 180 / Math.PI,
                minLng: minLng,
                maxLng: maxLng
            };
        }

        // A KML boundary is a hand-drawn approximation of where a scanned DP
        // sheet's tile pyramid actually ends — the two do not agree to the
        // metre, so real tiles sit slightly OUTSIDE the polygon in places. The
        // dispatch tests therefore run against a tile box grown by
        // TILE_EDGE_TOLERANCE on each side. The asymmetry is the whole point:
        // over-fetching costs one 404 (img.onerror already leaves that layer
        // blank, and the PNGs composite), while under-fetching is a visible
        // hole in a paid map.
        //
        // 0.15 is measured, not guessed. Sweeping the tolerance over z16-18 at
        // the Thane/Mumbai Eastern Suburbs border and probing every affected
        // tile against S3 (159 tiles) gave, for the tile/layer pairs whose
        // decision actually changes:
        //     tol    real tiles shown   wasted 404s   new holes vs live
        //     live         4                 16            baseline
        //     0%          41                  1            4   <- exact test alone regresses
        //     10%         45                 47            1
        //     15%         46                 63            0   <- chosen
        //     25%         47                104            0
        // 15% is the smallest margin with zero regressions; 25% buys one more
        // tile for 41 more wasted requests. Note these are CDN 404s, never
        // backend invocations — the no-function-per-tile rule is unaffected.
        var TILE_EDGE_TOLERANCE = 0.15;

        function _padTileBounds(tb) {
            var dLat = (tb.maxLat - tb.minLat) * TILE_EDGE_TOLERANCE;
            var dLng = (tb.maxLng - tb.minLng) * TILE_EDGE_TOLERANCE;
            return {
                minLat: tb.minLat - dLat, maxLat: tb.maxLat + dLat,
                minLng: tb.minLng - dLng, maxLng: tb.maxLng + dLng
            };
        }

        function _lineSegsIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
            if (Math.max(x1, x2) < Math.min(x3, x4) || Math.max(x3, x4) < Math.min(x1, x2) ||
                Math.max(y1, y2) < Math.min(y3, y4) || Math.max(y3, y4) < Math.min(y1, y2)) return false;
            var det = (x2 - x1) * (y4 - y3) - (x4 - x3) * (y2 - y1);
            if (Math.abs(det) < 1e-10) return false;
            var t = ((x3 - x1) * (y4 - y3) - (x4 - x3) * (y3 - y1)) / det;
            // BUGFIX (2026-08-01): the u numerator read (x2 - x3) where Cramer's
            // rule needs (x3 - x1). t (position along the polygon edge) was right,
            // so the miss only showed up in u — "does the crossing land ON the tile
            // edge" — and it answered NO for ~13% of pairs that really do cross.
            // Net effect: a tile sliced by a long polygon edge between two distant
            // vertices failed all three tests in _polygonCoversTile and was never
            // fetched, leaving blank rectangles exactly along KML boundaries
            // (reported at 19.18456,72.95295 — Thane/Mumbai Eastern Suburbs).
            // Verified against a brute-force sampler: old formula wrong on 16% of
            // cases, this one on 0.45% (near-tangent only).
            var u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / det;
            return t >= 0 && t <= 1 && u >= 0 && u <= 1;
        }

        // True if the polygon covers any part of the tile bbox tb. The third
        // (edge-vs-edge) check is what the old per-tile code missed: at z>=17
        // a tile (~150m wide) is often sliced by a polygon edge between two
        // distant vertices, so center-outside + no-vertex-inside was wrongly
        // rejecting valid edge tiles, leaving sharp blank rectangles along
        // district boundaries.
        function _polygonCoversTile(poly, tb) {
            if (!poly || poly.length === 0) return false;
            var cLat = (tb.minLat + tb.maxLat) / 2;
            var cLng = (tb.minLng + tb.maxLng) / 2;
            if (pointInPolygon({ lat: cLat, lng: cLng }, poly)) return true;
            for (var i = 0; i < poly.length; i++) {
                var pv = poly[i];
                if (pv.lat >= tb.minLat && pv.lat <= tb.maxLat &&
                    pv.lng >= tb.minLng && pv.lng <= tb.maxLng) return true;
            }
            var edges = [
                [tb.minLat, tb.minLng, tb.maxLat, tb.minLng],
                [tb.maxLat, tb.minLng, tb.maxLat, tb.maxLng],
                [tb.maxLat, tb.maxLng, tb.minLat, tb.maxLng],
                [tb.minLat, tb.maxLng, tb.minLat, tb.minLng]
            ];
            for (var j = 0, k = poly.length - 1; j < poly.length; k = j++) {
                var s = poly[k], e = poly[j];
                for (var ei = 0; ei < 4; ei++) {
                    var b = edges[ei];
                    if (_lineSegsIntersect(s.lat, s.lng, e.lat, e.lng, b[0], b[1], b[2], b[3])) return true;
                }
            }
            return false;
        }

        function CanvasMapType(layerDef, layerType, opacity) {
            this.tileSize = new google.maps.Size(256, 256);
            this.maxZoom = 22;
            this.minZoom = 0;
            this.name = layerType + '_' + layerDef.id;
            this.layerDef = layerDef;
            this.layerType = layerType;
            this.opacity_ = opacity;
            this.tiles_ = new Set();
            // PERF (maps9): per-zoom tile registry so we can explicitly cancel
            // every in-flight fetch for a zoom level that's no longer current.
            // Google Maps' own releaseTile fires lazily during zoom transitions
            // and leaves orphan fetches racing the new-zoom requests.
            this._tilesByZoom = Object.create(null);

            // Resolve layer-specific zoom bounds (mirrors old ImageMapType logic).
            var def = layerDef;
            switch (layerType) {
                case "dp":      this.zMin_ = def.minZoom || MIN_ZOOM_FOR_DP;         this.zMax_ = def.maxZoom || MAX_ZOOM_FOR_DP;         break;
                case "village": this.zMin_ = def.minZoom || MIN_ZOOM_FOR_VILLAGEMAP; this.zMax_ = def.maxZoom || MAX_ZOOM_FOR_VILLAGEMAP; break;
                case "oldDP":   this.zMin_ = def.minZoom || MIN_ZOOM_FOR_OLD_DP;     this.zMax_ = def.maxZoom || MAX_ZOOM_FOR_OLD_DP;     break;
                default:        this.zMin_ = 0; this.zMax_ = 22;
            }

            // PERF (maps10): merged entries store their sub-sheet URLs +
            // polygons separately. Each tile request dispatches to the
            // matching sub-sheet via a point-in-polygon check on the tile
            // center. urlPrefix_ stays empty for merged entries.
            if (def.isMerged && def.subSheets && def.subSheets.length > 0) {
                this._merged = true;
                this._subSheets = def.subSheets.map(function(sub) {
                    // Strip stray CR/LF/tab + trim: link values can carry an
                    // invisible trailing newline from copy-paste (Keep/txt).
                    // The real tiles live at the clean path, so the request URL
                    // must match it byte-for-byte (also keeps the edge-gate hash
                    // in sync — see generateTileFolderMap.js folder-key normalize).
                    var lk = (sub.link || '').replace(/[\r\n\t]/g, '').trim();
                    return {
                        bbox: sub.bbox,
                        polygon: sub.polygon,
                        holes: sub.holes || [],
                        minZoom: sub.minZoom,
                        maxZoom: sub.maxZoom,
                        zIndex: (typeof sub.zIndex === 'number') ? sub.zIndex : 0,
                        urlPrefix: tileBaseUrl + (lk.endsWith('/') ? lk : lk + '/')
                    };
                });
                // Phase 1: carry over the Flatbush sub-sheet index registered
                // by _buildLayerIndex (sidecar WeakMap keyed by the merged
                // entry — see _subIndexMeta). getTile uses it to skip the
                // linear scan when the merged entry has many sub-sheets.
                // May be undefined if Flatbush didn't load or no sub-sheet
                // had a bbox — getTile falls back to the linear loop then.
                var _smeta = _subIndexMeta.get(def);
                this._subFlatbush = _smeta ? _smeta.index : null;
                this._subFlatbushIdxMap = _smeta ? _smeta.idxMap : null;
                this.urlPrefix_ = '';
            } else {
                this._merged = false;
                this._subSheets = null;
                // Build tile URL prefix once. Strip stray CR/LF/tab + trim
                // (see merged-sheet note above) so a pasted-in newline can't
                // desync the request path from where the tiles actually live.
                var link = (def.link || '').replace(/[\r\n\t]/g, '').trim();
                this.urlPrefix_ = tileBaseUrl + (link.endsWith('/') ? link : link + '/');
            }
        }

        CanvasMapType.prototype.getTile = function(tileCoord, zoom, ownerDocument) {
            var div = ownerDocument.createElement('div');
            div.style.width = '256px';
            div.style.height = '256px';
            div.style.opacity = this.opacity_;

            // Zoom out of range: return empty div (matches old getTileUrl returning null).
            if (zoom < this.zMin_ || zoom > this.zMax_) return div;

            var canvas = ownerDocument.createElement('canvas');
            canvas.width = 256;
            canvas.height = 256;
            canvas.style.width = '256px';
            canvas.style.height = '256px';
            canvas.style.display = 'block';
            div.appendChild(canvas);
            var ctx = canvas.getContext('2d');

            var _mmLayerType = this.layerType;
            var _mmPid = (this.layerDef && this.layerDef.productPurchaseID) || '';

            // PERF (maps10 fix #4): for merged entries, the tile may be covered
            // by MULTIPLE overlapping sub-sheets. Picking just one and 404-ing
            // the rest leaves "loading in parts" gaps in overlap zones (which
            // only resolve at very high zoom because then a tile fits inside a
            // single sub-sheet). Fix: fetch from EVERY sub-sheet whose bbox
            // overlaps the tile, and drawImage each one as it lands. PNG tiles
            // have transparent pixels where each sub-sheet doesn't have data,
            // so layering them composites correctly into a union.
            //
            // Cost: ~1-3 fetches per tile in overlap zones, ~1 fetch elsewhere.
            // Compared to the original un-merged ~50 overlays × every tile,
            // still a 10x+ improvement.
            if (this._merged) {
                var tb = _tileCoordToBoundsLatLng(tileCoord.x, tileCoord.y, zoom);
                // Coverage/dispatch tests use the tolerance-grown box (see
                // _padTileBounds). The HOLE test below deliberately keeps the
                // exact tb — a padded box would start punching donut holes into
                // neighbouring tiles that do have data.
                var tbP = _padTileBounds(tb);
                var matches = [];
                // Phase 1: narrow the sub-sheet iteration via the Flatbush
                // index built in _buildLayerIndex. For merged entries with
                // many sub-sheets, this drops the per-tile cost from O(N) to
                // O(log N + K) where K = sub-sheets actually overlapping the
                // tile bbox. Fallback path: index missing → original linear
                // scan, identical semantics.
                var _candIdxs = null;
                if (this._subFlatbush) {
                    var _hits = this._subFlatbush.search(tbP.minLng, tbP.minLat, tbP.maxLng, tbP.maxLat);
                    var _imap = this._subFlatbushIdxMap;
                    _candIdxs = new Array(_hits.length);
                    for (var _ci = 0; _ci < _hits.length; _ci++) _candIdxs[_ci] = _imap[_hits[_ci]];
                }
                var _candN = _candIdxs ? _candIdxs.length : this._subSheets.length;
                for (var _si = 0; _si < _candN; _si++) {
                    var si = _candIdxs ? _candIdxs[_si] : _si;
                    var sub = this._subSheets[si];
                    if (typeof sub.minZoom === 'number' && zoom < sub.minZoom) continue;
                    if (typeof sub.maxZoom === 'number' && zoom > sub.maxZoom) continue;
                    var sb = sub.bbox;
                    if (!sb) continue;
                    // Bbox overlap test (rectangles intersect) — fast reject.
                    if (tbP.maxLat < sb.minLat || tbP.minLat > sb.maxLat ||
                        tbP.maxLng < sb.minLng || tbP.minLng > sb.maxLng) continue;
                    // Polygon test — bbox overlap is necessary but not sufficient
                    // when sub-sheets sit inside one another (e.g. a city-centre
                    // congested-area polygon nested inside a non-congested
                    // polygon sharing the same productPurchaseID). Without this
                    // we fetch tiles for the inner sheet across its bbox
                    // rectangle and 404 most of them. Cheap two-step test:
                    // tile centre inside polygon, or any polygon vertex inside
                    // the tile bbox.
                    var poly = sub.polygon;
                    if (poly && poly.length > 0) {
                        if (!_polygonCoversTile(poly, tbP)) continue;

                        // Donut semantic: if the tile's centre sits inside any
                        // hole AND no hole vertex lies in the tile bbox, the
                        // tile is fully inside the hole and has no data — skip.
                        // (If a hole vertex IS in the tile bbox, the tile
                        // straddles the hole boundary so partial data exists.)
                        var holes = sub.holes;
                        if (holes && holes.length > 0) {
                            var cLat = (tb.minLat + tb.maxLat) / 2;
                            var cLng = (tb.minLng + tb.maxLng) / 2;
                            var inHole = false;
                            for (var hi = 0; hi < holes.length && !inHole; hi++) {
                                var hole = holes[hi];
                                if (!hole || hole.length < 3) continue;
                                if (!pointInPolygon({ lat: cLat, lng: cLng }, hole)) continue;
                                var holeVertexInTile = false;
                                for (var hvi = 0; hvi < hole.length; hvi++) {
                                    var hv = hole[hvi];
                                    if (hv.lat >= tb.minLat && hv.lat <= tb.maxLat &&
                                        hv.lng >= tb.minLng && hv.lng <= tb.maxLng) {
                                        holeVertexInTile = true;
                                        break;
                                    }
                                }
                                if (!holeVertexInTile) inHole = true;
                            }
                            if (inHole) continue;
                        }
                    }
                    matches.push(sub);
                }

                if (matches.length === 0) {
                    return div;   // no coverage, blank tile
                }

                var imgs = new Array(matches.length);
                var loadState = new Array(matches.length);
                var firedAnalytics = false;
                // Composite sub-sheets in zIndex order, NOT network load order, so
                // a higher-zIndex sheet that overlaps a lower one it sits inside
                // (e.g. KhargharRaigad z=50000 nested in PanvelDevelopmentPlan z=0)
                // stays painted on top instead of being overwritten by whichever
                // tile happens to finish loading last. Clear + redraw all loaded
                // sub-sheets on each onload — cheap at 256x256 with ~1-3 sheets.
                function repaintMerged() {
                    if (!div.parentNode) return;
                    var order = [];
                    for (var k = 0; k < matches.length; k++) {
                        var im = imgs[k];
                        if (loadState[k] && im && im.complete && im.naturalWidth > 0) order.push(k);
                    }
                    order.sort(function(a, b) {
                        var za = (typeof matches[a].zIndex === 'number') ? matches[a].zIndex : 0;
                        var zb = (typeof matches[b].zIndex === 'number') ? matches[b].zIndex : 0;
                        return za !== zb ? za - zb : a - b;
                    });
                    ctx.clearRect(0, 0, 256, 256);
                    for (var oi = 0; oi < order.length; oi++) {
                        try { ctx.drawImage(imgs[order[oi]], 0, 0, 256, 256); } catch (e) {}
                    }
                }
                for (var mi = 0; mi < matches.length; mi++) {
                    (function(sub, idx) {
                        var img = new Image();
                        img.onload = function() {
                            loadState[idx] = true;
                            repaintMerged();
                            if (!firedAnalytics && Math.random() < 0.05) {
                                firedAnalytics = true;
                                try {
                                    mmAnalytics.event('tile_loaded', {
                                        layer_type: _mmLayerType,
                                        zoom: zoom,
                                        bucket: zoom > 14 ? 'premium' : 'free',
                                        pid: _mmPid
                                    });
                                } catch (e) {}
                            }
                        };
                        img.onerror = function() {
                            /* 404/auth — sub-sheet doesn't actually cover this tile, leave that layer blank */
                        };
                        var subUrl = sub.urlPrefix + zoom + '/' + tileCoord.x + '/' + tileCoord.y + '.png';
                        loadTileWithCache(subUrl, zoom).then(function(blobUrl) {
                            // MUST precede the truthy test — see TILE_ABSENT.
                            if (blobUrl === TILE_ABSENT) {
                                if (img.onerror) img.onerror();
                                return;
                            }
                            if (blobUrl) {
                                var origOnload = img.onload;
                                var origOnerror = img.onerror;
                                img._mmBlobUrl = blobUrl;
                                img.onload = function() {
                                    if (origOnload) origOnload.call(img);
                                    if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
                                };
                                img.onerror = function() {
                                    if (origOnerror) origOnerror.call(img);
                                    if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
                                };
                                img.src = blobUrl;
                            } else {
                                img.src = subUrl;
                            }
                        }).catch(function() { img.src = subUrl; });
                        imgs[idx] = img;
                    })(matches[mi], mi);
                }
                div._tileImgs = imgs;
                div._tileZoom = zoom;
                this.tiles_.add(div);
                if (!this._tilesByZoom[zoom]) this._tilesByZoom[zoom] = new Set();
                this._tilesByZoom[zoom].add(div);
                return div;
            }

            // PERF: per-tile polygon containment for un-merged layers.
            // Mirrors the merged path above, for the case where two
            // un-merged layers nest (e.g. a small KML entirely inside a
            // larger KML with a different productPurchaseID). Without
            // this, every tile in the viewport that overlaps the
            // layer's bbox is fetched, including tiles whose 256x256
            // footprint sits entirely outside the layer's polygon.
            var _ldef = this.layerDef;
            if (_ldef && _ldef.polygon && _ldef.polygon.length > 0) {
                var tbU = _tileCoordToBoundsLatLng(tileCoord.x, tileCoord.y, zoom);
                var tbUP = _padTileBounds(tbU);   // see merged path above
                var sbU = _ldef.bbox;
                if (sbU && (tbUP.maxLat < sbU.minLat || tbUP.minLat > sbU.maxLat ||
                    tbUP.maxLng < sbU.minLng || tbUP.minLng > sbU.maxLng)) {
                    return div;
                }
                if (!_polygonCoversTile(_ldef.polygon, tbUP)) return div;

                // Donut semantic — see merged path above.
                var holesU = _ldef.holes;
                if (holesU && holesU.length > 0) {
                    var cLatU = (tbU.minLat + tbU.maxLat) / 2;
                    var cLngU = (tbU.minLng + tbU.maxLng) / 2;
                    var inHoleU = false;
                    for (var hiU = 0; hiU < holesU.length && !inHoleU; hiU++) {
                        var holeU = holesU[hiU];
                        if (!holeU || holeU.length < 3) continue;
                        if (!pointInPolygon({ lat: cLatU, lng: cLngU }, holeU)) continue;
                        var holeVertexInTileU = false;
                        for (var hvU = 0; hvU < holeU.length; hvU++) {
                            var pvHU = holeU[hvU];
                            if (pvHU.lat >= tbU.minLat && pvHU.lat <= tbU.maxLat &&
                                pvHU.lng >= tbU.minLng && pvHU.lng <= tbU.maxLng) {
                                holeVertexInTileU = true;
                                break;
                            }
                        }
                        if (!holeVertexInTileU) inHoleU = true;
                    }
                    if (inHoleU) return div;
                }
            }

            // Un-merged path: single Image fetch (unchanged from maps9).
            var img = new Image();
            img.onload = function() {
                // Tile may have been released while loading -- skip if detached.
                if (div.parentNode) ctx.drawImage(img, 0, 0, 256, 256);
                // Analytics: 5% sample of successful tile loads to cap GA4 event volume
                if (Math.random() < 0.05) {
                    try {
                        mmAnalytics.event('tile_loaded', {
                            layer_type: _mmLayerType,
                            zoom: zoom,
                            bucket: zoom > 14 ? 'premium' : 'free',
                            pid: _mmPid
                        });
                    } catch (e) {}
                }
            };
            img.onerror = function() {
                /* 404/auth -- leave tile blank */
                try {
                    mmAnalytics.event('tile_load_failure', {
                        layer_type: _mmLayerType,
                        zoom: zoom,
                        bucket: zoom > 14 ? 'premium' : 'free',
                        pid: _mmPid
                    });
                } catch (e) {}
            };
            var tileUrl = this.urlPrefix_ + zoom + '/' + tileCoord.x + '/' + tileCoord.y + '.png';
            loadTileWithCache(tileUrl, zoom).then(function(blobUrl) {
                // MUST precede the truthy test — see TILE_ABSENT.
                if (blobUrl === TILE_ABSENT) {
                    if (img.onerror) img.onerror();
                    return;
                }
                if (blobUrl) {
                    var origOnload = img.onload;
                    var origOnerror = img.onerror;
                    img._mmBlobUrl = blobUrl;
                    img.onload = function() {
                        if (origOnload) origOnload.call(img);
                        if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
                    };
                    img.onerror = function() {
                        if (origOnerror) origOnerror.call(img);
                        if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
                    };
                    img.src = blobUrl;
                } else {
                    img.src = tileUrl;
                }
            }).catch(function() { img.src = tileUrl; });

            div._tileImg = img;
            div._tileZoom = zoom;
            this.tiles_.add(div);
            // Register in the per-zoom bucket so cancelTilesNotAtZoom can find it.
            if (!this._tilesByZoom[zoom]) this._tilesByZoom[zoom] = new Set();
            this._tilesByZoom[zoom].add(div);
            return div;
        };

        // Helper: cancel all in-flight Image fetches owned by a tile div.
        // Handles both single-image (un-merged) and multi-image (merged maps10) cases.
        function _abortTileImages(tile) {
            var img = tile && tile._tileImg;
            if (img) {
                if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
                img.onload = null;
                img.onerror = null;
                img.src = '';
                tile._tileImg = null;
            }
            var imgs = tile && tile._tileImgs;
            if (imgs) {
                for (var i = 0; i < imgs.length; i++) {
                    var im = imgs[i];
                    if (im) {
                        if (im._mmBlobUrl) { try { URL.revokeObjectURL(im._mmBlobUrl); } catch (e) {} im._mmBlobUrl = null; }
                        im.onload = null;
                        im.onerror = null;
                        im.src = '';
                    }
                }
                tile._tileImgs = null;
            }
        }

        CanvasMapType.prototype.releaseTile = function(tile) {
            this.tiles_.delete(tile);
            // Drop from the per-zoom bucket too.
            if (tile && tile._tileZoom != null && this._tilesByZoom[tile._tileZoom]) {
                this._tilesByZoom[tile._tileZoom].delete(tile);
            }
            _abortTileImages(tile);
        };

        // PERF (maps9): on zoom change we explicitly tear down every tile
        // belonging to a zoom level that isn't the current one. Google Maps
        // calls releaseTile lazily during zoom transitions; without this,
        // dozens of stale-zoom Image fetches keep streaming bytes and racing
        // the new-zoom requests for HTTP connections + decode time.
        CanvasMapType.prototype.cancelTilesNotAtZoom = function(currentZoom) {
            for (var z in this._tilesByZoom) {
                if (parseInt(z, 10) === currentZoom) continue;
                var bucket = this._tilesByZoom[z];
                if (!bucket) continue;
                bucket.forEach(function(tile) {
                    _abortTileImages(tile);
                });
                bucket.clear();
            }
        };

        CanvasMapType.prototype.setOpacity = function(opacity) {
            this.opacity_ = opacity;
            this.tiles_.forEach(function(div) { div.style.opacity = opacity; });
        };

        // ==================== Zoomed-out overview (z8-10) ====================
        // Below a plan's own MinZoom (11 for almost every sheet) the map showed bare
        // satellite, with nothing to say the plans exist. scripts/build-overview-tiles.py
        // merges every web plan's z11 tiles into ONE blurry pyramid for z8-10 and lists
        // the tiles it wrote in data/coverage/overview.json; this layer draws it under
        // the plan layers. One merged pyramid rather than "draw each plan's z11 tiles at
        // 10": the web plans are ~500 small folders, so that costs 450-900 requests per
        // screen at z8-9 (measured 2026-09-29) against ~10-30 here.
        //
        // 🛑 Only tiles NAMED in the manifest are requested: CloudFront caches a 404 on
        // this distribution for ~100 years, and every build lives under its own id path.
        // The manifest is fetched on the first zoom below the plans' minimum, so sessions
        // that never zoom out pay nothing. No manifest / fetch failed = no overview, the
        // behaviour before 201.
        const OVERVIEW_URL = LAYER_JSON_BASE.replace(/\/database$/, '/coverage') + '/overview.json';
        let _overview = null;           // { prefix, zmin, zmax, has: Set of 'z/x/y' }
        let _overviewState = 0;         // 0 not loaded, 1 loading, 2 ready, 3 failed
        let _overviewMapType = null;

        // Mirrors what it summarises: the current DP plans. Old maps have no overview.
        function _overviewWanted() {
            return isDPLayerVisible && !isShowingOldMaps && !isDemoMode;
        }

        function OverviewMapType() {
            this.tileSize = new google.maps.Size(256, 256);
            this.maxZoom = 22;
            this.minZoom = 0;
            this.name = 'overview';
            this.tiles_ = new Set();
        }

        OverviewMapType.prototype.getTile = function(tileCoord, zoom, ownerDocument) {
            var div = ownerDocument.createElement('div');
            div.style.width = '256px';
            div.style.height = '256px';
            div.style.opacity = currentOpacity;
            var ov = _overview;
            if (!ov || zoom < ov.zmin || zoom > ov.zmax || !_overviewWanted()) return div;
            var n = 1 << zoom;
            var key = zoom + '/' + (((tileCoord.x % n) + n) % n) + '/' + tileCoord.y;
            if (!ov.has.has(key)) return div;

            var canvas = ownerDocument.createElement('canvas');
            canvas.width = 256;
            canvas.height = 256;
            canvas.style.width = '256px';
            canvas.style.height = '256px';
            canvas.style.display = 'block';
            div.appendChild(canvas);
            var ctx = canvas.getContext('2d');
            var img = new Image();
            img.onload = function() {
                if (div.parentNode) ctx.drawImage(img, 0, 0, 256, 256);
                if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
            };
            img.onerror = function() {
                if (img._mmBlobUrl) { try { URL.revokeObjectURL(img._mmBlobUrl); } catch (e) {} img._mmBlobUrl = null; }
            };
            var url = tileBaseUrl + ov.prefix + '/' + key + '.png';
            loadTileWithCache(url, zoom).then(function(blobUrl) {
                if (blobUrl === TILE_ABSENT) return;   // MUST precede the truthy test — see TILE_ABSENT
                if (div._tileImg !== img) {            // released while loading
                    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} }
                    return;
                }
                if (blobUrl) { img._mmBlobUrl = blobUrl; img.src = blobUrl; }
                else img.src = url;
            }).catch(function() { if (div._tileImg === img) img.src = url; });

            div._tileImg = img;
            this.tiles_.add(div);
            return div;
        };

        OverviewMapType.prototype.releaseTile = function(tile) {
            this.tiles_.delete(tile);
            _abortTileImages(tile);
        };

        OverviewMapType.prototype.setOpacity = function(opacity) {
            this.tiles_.forEach(function(div) { div.style.opacity = opacity; });
        };

        // Kept at index 0 so every plan layer paints over it. Re-inserting is also how a
        // visibility toggle takes effect: Google Maps only calls getTile again for a
        // map type that was removed and added back.
        function _overviewRefresh() {
            if (!map || !_overviewMapType) return;
            var i = map.overlayMapTypes.getArray().indexOf(_overviewMapType);
            if (i !== -1) map.overlayMapTypes.removeAt(i);
            if (_overviewWanted()) map.overlayMapTypes.insertAt(0, _overviewMapType);
        }

        function _overviewMaybeLoad() {
            if (_overviewState !== 0 || !map || !_overviewWanted()) return;
            if (!(map.getZoom() < MIN_ZOOM_FOR_DP)) return;
            _overviewState = 1;
            fetch(OVERVIEW_URL, { cache: 'default' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(doc) {
                    if (!doc || doc.v !== 1 || typeof doc.prefix !== 'string' || !doc.tiles ||
                        !(doc.zmin >= 0) || !(doc.zmax >= doc.zmin)) { _overviewState = 3; return; }
                    var has = new Set();
                    Object.keys(doc.tiles).forEach(function(z) {
                        (doc.tiles[z] || []).forEach(function(t) { has.add(z + '/' + t[0] + '/' + t[1]); });
                    });
                    _overview = { prefix: doc.prefix, zmin: doc.zmin, zmax: doc.zmax, has: has };
                    _overviewMapType = new OverviewMapType();
                    _overviewState = 2;
                    _overviewRefresh();
                })
                .catch(function() { _overviewState = 3; });
        }

        // ==================== Download Map (Android plan-download port) ====================
        // Port of the Android app's "Download Map": Android snapshots the live GoogleMap 3
        // times and pastes the crop into a pre-rendered 3557x2515 print template
        // (viewMapOnlyWithGPS.kt createFinalBitmap :2393 / createFinalBitmapWithCaption :2425).
        // A browser cannot snapshot the WebGL map canvas, so the web version rebuilds the
        // capture by fetching our own CDN plan tiles and stitching them on an offscreen
        // canvas — which also means the Google basemap cannot appear: plan tiles composite
        // over white, like a printed plan document.
        //
        // Capture rect: centered on the map center, height = viewport height, width =
        // height x the template map-window aspect (2905/2165). On a landscape desktop that
        // is essentially the visible viewport; on a portrait phone it extends past the
        // screen edges — the tile-stitch equivalent of Android's 3-screen pan capture.
        // Tiles are fetched one zoom deeper than the view (capped at 18) for print sharpness.

        var DLMAP_TEMPLATE_W = 3557, DLMAP_TEMPLATE_H = 2515;
        var DLMAP_MAP_LEFT = 120, DLMAP_MAP_TOP = 120, DLMAP_MAP_RIGHT = 3025, DLMAP_MAP_BOTTOM = 2285;
        var DLMAP_ASPECT = (DLMAP_MAP_RIGHT - DLMAP_MAP_LEFT) / (DLMAP_MAP_BOTTOM - DLMAP_MAP_TOP); // ~1.3418
        var DLMAP_DEFAULT_CAPTION = 'Part Development Plan';
        var DLMAP_MAX_TILE_FETCHES = 700;
        var DLMAP_MAX_CANVAS_PX = 4096 * 4096;   // iOS Safari canvas-area ceiling
        // Sharpness loupe: a tiny centre patch fetched at the FINAL zoom so the preview
        // can prove what the paid file will look like. Hard-capped — it must stay a
        // rounding error next to the paid render's tile bill, and the tiles land in the
        // IDB cache so a buyer's final render reuses them (near-zero marginal egress).
        var DLMAP_SAMPLE_SPAN_PX = 512;          // world px per loupe patch (2x2 tiles typical)
        var DLMAP_SAMPLE_MAX_JOBS = 30;          // per patch: plan + basemap; over this, skip
        var DLMAP_SAMPLE_SESSION_JOBS = 90;      // per session: total sample tiles, hard cap
        var DLMAP_FETCH_CONCURRENCY = 6;
        // Free satellite basemap under the plan tiles (Google's map cannot be exported —
        // no CORS, no web snapshot API, and scraping it breaks ToS). Esri World Imagery
        // is CORS-open (ACAO:*) and tile-addressable, so it stitches at FULL resolution.
        // NOTE Esri's path order is z/y/x. Attribution is drawn into the output — required.
        // Set to null to disable the basemap (plan tiles on plain white again).
        var DLMAP_BASEMAP_URL = function(z, x, y) {
            return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + y + '/' + x;
        };
        var DLMAP_BASEMAP_ATTRIB = 'Imagery © Esri, Maxar, Earthstar Geographics';
        var _dlmapSession = null;                // one download at a time
        var _dlmapTemplateCache = {};            // name -> Promise<HTMLImageElement>
        var _dlmapLoupeHide = null;              // set by the loupe wiring; hides the overlay

        // ---- DOWNLOAD BILLING -------------------------------------------------------
        // A consumable charge per download (like Android's "screenshot" product), NOT a
        // region entitlement. Price lives in appConfig/pricing/download_map (set from
        // the admin panel); absent = ₹59 server-side, 0 = free. The server creates and
        // verifies the order (createDownloadOrder / confirmDownloadPayment) — the client
        // never decides the amount. Regeneration of an already-paid download is free.
        function _dlmapPrice() {
            var p = cachedPricing.get('download_map');
            return (typeof p === 'number') ? p : 59;
        }
        // Admin-granted free-download credits — SAME node the Android app uses
        // (downloadCredits/{emailKey}); readable by the owning user, decrement-only
        // by rules. Display is client-read; consumption is server-side in
        // createDownloadOrder, so this can only ever under-promise.
        async function _dlmapFetchCredits() {
            try {
                var user = firebase.auth().currentUser;
                if (!user || user.isAnonymous || !user.email) return null;
                var snap = await firebase.database()
                    .ref('downloadCredits/' + user.email.replace(/\./g, ',')).once('value');
                var c = snap.val();
                if (!c) return null;
                var bal = Number(c.balance || 0);
                var usable = bal > 0 && (c.permanent === true || Number(c.expiry || 0) > Date.now());
                return { balance: bal, usable: usable };
            } catch (e) { return null; }
        }
        // The browser saves the file silently, so the dialog must say it happened:
        // green banner under the preview + CTA pops to "✓ Saved to Downloads", then
        // relaxes to "Download again". Without this the tap looks like it did nothing.
        var _dlmapSavedTimer = null;
        function _dlmapFlashSaved() {
            document.getElementById('dlmap-saved-note').classList.add('show');
            var btn = document.getElementById('dlmap-pay-btn');
            var label = document.getElementById('dlmap-pay-label');
            btn.classList.remove('saved');
            void btn.offsetWidth;                 // restart the pop animation on re-saves
            btn.classList.add('saved');
            label.textContent = '✓ Saved to Downloads';
            if (_dlmapSavedTimer) clearTimeout(_dlmapSavedTimer);
            _dlmapSavedTimer = setTimeout(function() {
                btn.classList.remove('saved');
                if (_dlmapSession && _dlmapSession.phase === 'final') label.textContent = 'Download again';
            }, 2200);
        }
        // CTA busy state: "Processing" + three pulsing dots, button locked. Cleared by
        // _dlmapShowDialog's label reset or explicitly on early exits/cancel paths.
        function _dlmapSetPayBusy(busy) {
            var btn = document.getElementById('dlmap-pay-btn');
            if (busy) {
                btn.classList.add('busy');
                document.getElementById('dlmap-pay-label').innerHTML =
                    'Processing <span class="dlmapd-dots"><span></span><span></span><span></span></span>';
            } else {
                btn.classList.remove('busy');
                _dlmapRefreshPayButton();
            }
        }
        // Price + CTA label from the current session (price, credits, phase). Label lives
        // in a span — setting textContent on the button itself would destroy the design-1b
        // download icon beside it.
        function _dlmapRefreshPayButton() {
            var s = _dlmapSession;
            if (!s) return;
            document.getElementById('dlmap-pay-btn').classList.remove('busy');
            var price = _dlmapPrice();
            var credit = s.credits && s.credits.usable;
            var priceText =
                s.phase !== 'preview' ? 'Paid'
                : credit ? '1 credit (' + s.credits.balance + ' available)'
                : (price >= 1 ? '₹' + price + ' per download' : 'FREE');
            // Two price spans: the desktop receipt rail and the mobile sticky footer.
            document.querySelectorAll('.dlmap-price-value').forEach(function(el) {
                el.textContent = priceText;
            });
            document.getElementById('dlmap-pay-label').textContent =
                s.phase !== 'preview' ? 'Download'
                : credit ? 'Use 1 credit & Download'
                : (price >= 1 ? 'Pay ₹' + price + ' & Download' : 'Download');
        }

        // Where this sheet was captured: the centre of the capture box and the on-screen
        // zoom, taken from the session's own `geo` (the same numbers the render used, so
        // it is the captured area — not wherever the map has drifted to since). Sent with
        // the sale so the admin panel can point at the plot; the region name alone only
        // narrows a download to a whole city.
        //
        // Returns {} when the session has no usable centre, and the caller then sends
        // nothing — a 0,0 fallback would record a real place in the Atlantic.
        function _dlmapCaptureGeo(s) {
            var g = (s && s.geo) || {};
            var lat = Number(g.lat), lng = Number(g.lng), z = Number(g.cz);
            if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) return {};
            return {
                lat: Math.round(lat * 1e6) / 1e6,          // ~0.1 m; finer is noise
                lng: Math.round(lng * 1e6) / 1e6,
                zoom: isFinite(z) ? Math.round(z * 100) / 100 : null
            };
        }

        // ---- Download outcome reporting --------------------------------------------
        // The money is taken BEFORE the full-quality render, so "paid" and "got the
        // file" are two separate facts and the server only ever knew the first. This
        // reports the second (logDownloadOutcome) so the admin panel can answer "did
        // this ₹59 download actually reach the customer, and for which region?" and
        // the money-at-risk reconciler can flag the ones that didn't.
        //
        // Fire-and-forget by design: reporting must never block or fail the file the
        // customer already paid for. Reported at most once per session (`outcomeCtx`
        // is only set on a session that was charged/credited, so a free Regenerate
        // never logs anything).
        function _dlmapReportOutcome(s, status, reason, unloading) {
            if (!s || !s.outcomeCtx || s.outcomeReported) return;
            s.outcomeReported = true;
            var ctx = s.outcomeCtx;
            var payload = {
                status: status,
                reason: String(reason || '').slice(0, 200),
                paymentId: ctx.paymentId || '',
                viaCredit: !!ctx.viaCredit,
                districtPid: ctx.districtPid || '',
                districtName: ctx.districtName || ''
            };
            // Only when we actually have one — the server records an absent capture point
            // as "not recorded" rather than inventing coordinates, and so must we.
            if (typeof ctx.lat === 'number') {
                payload.lat = ctx.lat; payload.lng = ctx.lng; payload.zoom = ctx.zoom;
            }
            // Same rule for the annotation count: send it only when the compose actually
            // ran and counted, so the server can keep "not reported" (null) distinct from
            // "reported, and there were none" (0). A 'failed' report before the compose
            // has no count and must not claim zero.
            if (typeof s.annotations === 'number') payload.annotations = s.annotations;
            // The page is going away: the SDK's XHR would be killed mid-flight, so post
            // to the same callable endpoint with keepalive, which the browser is
            // required to let finish after unload. The token has to be the one cached
            // at payment time — getIdToken() is async and will not resolve during
            // unload. Server-side, a late 'failed' can never overwrite a 'delivered'.
            if (unloading && ctx.idToken) {
                try {
                    fetch('https://asia-south1-sodium-hour-256110.cloudfunctions.net/logDownloadOutcome', {
                        method: 'POST', keepalive: true, mode: 'cors',
                        headers: { 'Content-Type': 'application/json',
                                   'Authorization': 'Bearer ' + ctx.idToken },
                        body: JSON.stringify({ data: payload })
                    }).catch(function() {});
                } catch (e) {}
                return;
            }
            try {
                functions.httpsCallable('logDownloadOutcome')(payload)
                    .catch(function(e) { console.error('logDownloadOutcome failed:', e); });
            } catch (e) { console.error('logDownloadOutcome failed:', e); }
        }

        // The money is taken BEFORE the full-quality render, so closing the tab in
        // between leaves a charge with no evidence either way — invisible until the
        // nightly reconciler, and even then only as "we don't know". Reporting it as
        // it happens turns that into a known failure with a reason.
        //
        // pagehide ONLY, deliberately: visibilitychange also fires when a phone user
        // merely switches apps, and a render that goes on to succeed must not be
        // recorded as a failure. This shrinks the silent set rather than eliminating
        // it — an OS-killed background tab still reports nothing, which is what the
        // hourly server-side watch is for.
        window.addEventListener('pagehide', function() {
            var s = _dlmapSession;
            if (!s || !s.outcomeCtx || s.outcomeReported) return;
            _dlmapReportOutcome(s, 'failed', 'tab closed before the map was saved', true);
        });

        async function _dlmapStartPayment() {
            var s = _dlmapSession;
            if (!s || s.phase !== 'preview' || s.running) return;
            var user = firebase.auth().currentUser;
            if (!user || user.isAnonymous || !user.email) {
                _dlmapSetPayBusy(false);
                _dlmapToast('Sign in to download this map');
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }
            try {
                // Grab the ID token NOW, while we can await it. The pagehide reporter
                // runs during unload where getIdToken() will never resolve, and a
                // token minted here is good for an hour against a render that takes
                // seconds. Failure is non-fatal: it only costs the unload report.
                var idToken = '';
                try { idToken = await user.getIdToken(); } catch (e) {}
                loadRazorpay().catch(function() {});
                var createDownloadOrder = functions.httpsCallable('createDownloadOrder');
                // districtName rides along so every server-side record (ledger, delivery
                // receipt, outcome event) carries a region a human can read, instead of
                // just the raw productPurchaseID. The capture point rides with it for the
                // same reason, one level finer: which plot, not just which city.
                var cap = _dlmapCaptureGeo(s);
                // The FRAMING rides along too (box height + fetch zoom). The capture point
                // says where the sheet sat; these two say how big it was, and together they
                // are everything needed to rebuild the file later. Sent at ORDER time on
                // purpose: the server's copy must not depend on this tab still being alive
                // after payment. 0 = not recorded (the server stores null, never a guess).
                var resp = (await createDownloadOrder({
                    districtPid: s.districtPid || '',
                    districtName: s.districtName || '',
                    lat: cap.lat, lng: cap.lng, zoom: cap.zoom,
                    hCss: (s.geo && s.geo.hCss) || 0, gz: s.gz || 0
                })).data || {};
                var region = { districtPid: s.districtPid || '', districtName: s.districtName || '',
                               idToken: idToken,
                               lat: cap.lat, lng: cap.lng, zoom: cap.zoom };
                if (resp.viaCredit) {
                    _dlmapToast('1 credit used — ' + (resp.creditsLeft || 0) + ' left');
                    s.outcomeCtx = { viaCredit: true, districtPid: region.districtPid,
                                     districtName: region.districtName, idToken: idToken,
                                     lat: cap.lat, lng: cap.lng, zoom: cap.zoom };
                    _dlmapFinalizeDownload();
                    return;
                }
                if (resp.free) {                                        // admin set price 0
                    s.outcomeCtx = region;
                    _dlmapFinalizeDownload();
                    return;
                }
                await loadRazorpay('checkout blocked');
                try {
                    mmAnalytics.event('begin_checkout', {
                        currency: resp.currency || 'INR', value: (resp.amount || 0) / 100,
                        items: [{ item_id: 'download_map', item_name: s.districtName || 'Map download', item_category: 'download_map' }]
                    });
                } catch (e) {}
                var rzp = new Razorpay({
                    key: 'rzp_live_SXr1BKnoysSo9r',
                    amount: resp.amount,
                    currency: resp.currency,
                    order_id: resp.orderId,
                    name: 'Map Magician',
                    description: 'Map download' + (s.districtName ? ' — ' + s.districtName : ''),
                    prefill: { email: user.email },
                    // Checkout email locked to the signed-in account (see the 7-Day Pass checkout).
                    readonly: { email: true },
                    handler: function(response) {
                        (async function() {
                            // Cover the gap between checkout closing and the tile fetch:
                            // the confirm call below can take a few seconds and used to
                            // show nothing at all.
                            document.getElementById('dlmap-progress-text').textContent =
                                'Payment received — processing your map…';
                            document.getElementById('dlmap-progress-overlay').classList.add('open');
                            // Two confirm attempts; then deliver regardless. The payment IS
                            // taken at this point — a flaky confirm call must not withhold
                            // the file. An unrecorded delivery is caught by the money-at-risk
                            // reconciler (it checks GISWebDownloadPurchases), never lost.
                            var confirmDownloadPayment = functions.httpsCallable('confirmDownloadPayment');
                            for (var attempt = 0; attempt < 2; attempt++) {
                                try {
                                    await confirmDownloadPayment({
                                        razorpay_payment_id: response.razorpay_payment_id,
                                        razorpay_order_id: response.razorpay_order_id,
                                        razorpay_signature: response.razorpay_signature
                                    });
                                    break;
                                } catch (e) {
                                    console.error('confirmDownloadPayment attempt ' + (attempt + 1) + ' failed:', e);
                                    if (attempt === 0) await new Promise(function(r) { setTimeout(r, 2000); });
                                }
                            }
                            try {
                                mmAnalytics.event('purchase', {
                                    transaction_id: response.razorpay_payment_id,
                                    value: (resp.amount || 0) / 100, currency: resp.currency || 'INR',
                                    items: [{ item_id: 'download_map', item_category: 'download_map' }]
                                });
                            } catch (e) {}
                            s.outcomeCtx = {
                                paymentId: response.razorpay_payment_id,
                                districtPid: region.districtPid, districtName: region.districtName,
                                idToken: idToken,
                                lat: region.lat, lng: region.lng, zoom: region.zoom
                            };
                            _dlmapFinalizeDownload();
                        })();
                    },
                    modal: { ondismiss: function() { _dlmapSetPayBusy(false); _dlmapToast('Payment cancelled'); } }
                });
                try {
                    rzp.on('payment.failed', function(r) {
                        var err = (r && r.error) || {};
                        mmAnalytics.event('payment_failed', {
                            item_id: 'download_map', item_category: 'download_map',
                            code: String(err.code || '').slice(0, 60),
                            reason: String(err.reason || err.description || '').slice(0, 120)
                        });
                    });
                } catch (e) {}
                rzp.open();
            } catch (e) {
                console.error('Download payment error:', e);
                _dlmapSetPayBusy(false);
                _dlmapToast('Could not start payment — try again');
            }
        }

        function _dlmapToast(text) {
            // showShareToast is closure-scoped inside the ctx-menu wiring; own copy here.
            var toast = document.getElementById('unlock-toast');
            toast.style.background = '';        // clear any inline color a GPS toast left behind
            document.getElementById('unlock-toast-text').textContent = text;
            toast.classList.add('show');
            setTimeout(function() { toast.classList.remove('show'); }, 2600);
        }

        // Web Mercator: world is 256 * 2^z px wide at integer zoom z.
        function _dlmapLatLngToWorldPx(lat, lng, z) {
            var scale = 256 * Math.pow(2, z);
            var sinY = Math.min(Math.max(Math.sin(lat * Math.PI / 180), -0.9999), 0.9999);
            return { x: (lng + 180) / 360 * scale,
                     y: (0.5 - Math.log((1 + sinY) / (1 - sinY)) / (4 * Math.PI)) * scale };
        }
        function _dlmapWorldPxToLatLng(x, y, z) {
            var scale = 256 * Math.pow(2, z);
            var latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / scale)));
            return { lat: latRad * 180 / Math.PI, lng: x / scale * 360 - 180 };
        }

        // Capture rect at fetch zoom gz, parametrized on the viewing geometry so a saved
        // download can be regenerated later with identical framing regardless of the
        // current map position or screen. Whole-pixel origin keeps tile placement integer.
        function _dlmapComputeCaptureRectFrom(gz, cz, hCss, lat, lng) {
            var capH = Math.round(hCss * Math.pow(2, gz - cz));
            var capW = Math.round(capH * DLMAP_ASPECT);
            var cp = _dlmapLatLngToWorldPx(lat, lng, gz);
            var left = Math.round(cp.x - capW / 2), top = Math.round(cp.y - capH / 2);
            var r = { z: gz, left: left, top: top, w: capW, h: capH,
                      tx0: Math.floor(left / 256), ty0: Math.floor(top / 256),
                      tx1: Math.floor((left + capW - 1) / 256), ty1: Math.floor((top + capH - 1) / 256) };
            var nw = _dlmapWorldPxToLatLng(left, top, gz);
            var se = _dlmapWorldPxToLatLng(left + capW, top + capH, gz);
            r.llBounds = { minLat: se.lat, maxLat: nw.lat, minLng: nw.lng, maxLng: se.lng }; // y grows south
            return r;
        }

        function _dlmapUrlPrefix(link) {
            // Mirrors the CanvasMapType URL normalization above.
            var lk = (link || '').replace(/[\r\n\t]/g, '').trim();
            return tileBaseUrl + (lk.endsWith('/') ? lk : lk + '/');
        }

        function _dlmapBoxesOverlap(a, b) {
            return !(a.maxLat < b.minLat || a.minLat > b.maxLat || a.maxLng < b.minLng || a.minLng > b.maxLng);
        }

        // Standalone copy of the donut-hole test in CanvasMapType.getTile (uses the EXACT
        // tile bounds, not padded — a tile fully inside a hole has no data).
        function _dlmapTileInHole(holes, tb) {
            if (!holes || holes.length === 0) return false;
            var cLat = (tb.minLat + tb.maxLat) / 2, cLng = (tb.minLng + tb.maxLng) / 2;
            for (var hi = 0; hi < holes.length; hi++) {
                var hole = holes[hi];
                if (!hole || hole.length < 3) continue;
                if (!pointInPolygon({ lat: cLat, lng: cLng }, hole)) continue;
                var holeVertexInTile = false;
                for (var hvi = 0; hvi < hole.length; hvi++) {
                    var hv = hole[hvi];
                    if (hv.lat >= tb.minLat && hv.lat <= tb.maxLat &&
                        hv.lng >= tb.minLng && hv.lng <= tb.maxLng) { holeVertexInTile = true; break; }
                }
                if (!holeVertexInTile) return true;
            }
            return false;
        }

        // Flat list of paintable sheets currently ON SCREEN whose bbox meets the capture
        // rect. Gating mirrors considerLayer in loadTilesBasedOnViewport; zoom resolution
        // mirrors the CanvasMapType ctor. Merged records contribute their subSheets.
        function _dlmapCollectSources(cz, rectLL) {
            var out = [], order = 0;
            function push(link, polygon, holes, bbox, zMin, zMax, zIndex, rec) {
                if (!link) return;
                if (cz < zMin || cz > zMax) return;                     // not visible on screen
                if (bbox && !_dlmapBoxesOverlap(bbox, rectLL)) return;  // record-level fast reject
                out.push({ link: link, polygon: polygon, holes: holes || [], bbox: bbox,
                           zMin: zMin, zMax: zMax, zIndex: zIndex || 0, order: order++,
                           // Owning record's identity, carried only for the region-label
                           // fallback in _dlmapRegionFromSources. Sub-sheets inherit it
                           // from the merged parent — a sub-sheet is never sold separately.
                           pid: (rec && rec.productPurchaseID) || '',
                           vname: (rec && rec.villageName) || '' });
            }
            function addAll(data, defMin, defMax, recordFilter) {
                for (var i = 0; i < data.length; i++) {
                    var d = data[i];
                    if (!d) continue;
                    if (recordFilter && !recordFilter(d)) continue;
                    if (d.isMerged && d.subSheets) {
                        for (var s = 0; s < d.subSheets.length; s++) {
                            var sub = d.subSheets[s];
                            push(sub.link, sub.polygon, sub.holes, sub.bbox,
                                 sub.minZoom || defMin, sub.maxZoom || defMax, sub.zIndex, d);
                        }
                    } else {
                        push(d.link, d.polygon, d.holes, d.bbox,
                             d.minZoom || defMin, d.maxZoom || defMax, d.zIndex, d);
                    }
                }
            }
            var zl = ZOOM_LIMITS;
            if (isDPLayerVisible && !isShowingOldMaps && dpDataLoaded && cz >= zl.dp[0] && cz <= zl.dp[1])
                addAll(dpLayerData, MIN_ZOOM_FOR_DP, MAX_ZOOM_FOR_DP);
            if (isDPLayerVisible && isShowingOldMaps && oldDPDataLoaded && cz >= zl.oldDP[0] && cz <= zl.oldDP[1])
                addAll(oldDPLayerData, MIN_ZOOM_FOR_OLD_DP, MAX_ZOOM_FOR_OLD_DP);
            if (isVillageLayerVisible && villageDataLoaded && cz >= zl.village[0] && cz <= zl.village[1])
                // Same rule as the on-screen village path (tileWorker.onmessage): a village
                // record renders ONLY when purchased. This is load-bearing for the paywall —
                // /VillagePlans/ tiles are NOT gated at the CloudFront edge, so unlike DP
                // districts (which 403 to white), unpurchased village tiles would download
                // fine and leak into the export.
                addAll(villageLayerData, MIN_ZOOM_FOR_VILLAGEMAP, MAX_ZOOM_FOR_VILLAGEMAP,
                       function(d) { return d.villageName && hasVillagePurchase(d.villageName); });
            return out;
        }

        // Region label of LAST RESORT for the download records (order notes, delivery
        // receipt, ledger, outcome event). The normal source is findDistrictAtCenter,
        // which answers null more often than it looks: it scans dpLayerData ONLY and
        // then needs a menuGIS (d4.bin) hit on top. So an old-DP sheet, a village-only
        // box, a centre sitting in a polygon hole or just outside the edge of the sheet
        // the box overlaps, or a session where d4.bin never parsed (fetchMenuLayerData
        // returns silently and menuData stays []) all produced a paid download the admin
        // panel could only label "(region not recorded)" — pay_TNa4fuhi50YA0Q reached
        // Razorpay with districtPid:"" that way on 2026-08-09.
        //
        // The sheets we are about to FETCH always know which record they came from, so
        // fall back to whichever one contributes the most tiles to this capture. This
        // deliberately does NOT widen findDistrictAtCenter: that function drives the
        // zoom paywall and the sticky-tile state, and changing what it matches would
        // change what is free.
        function _dlmapRegionFromSources(sources, jobs) {
            if (!sources || !sources.length || !jobs || !jobs.length) return null;
            var counts = {}, bestOrder = null, bestN = 0;
            for (var i = 0; i < jobs.length; i++) {
                var o = jobs[i].order;
                counts[o] = (counts[o] || 0) + 1;
                if (counts[o] > bestN) { bestN = counts[o]; bestOrder = o; }
            }
            var src = null;
            for (var s = 0; s < sources.length; s++) {
                if (sources[s].order === bestOrder) { src = sources[s]; break; }
            }
            if (!src) return null;
            // A village sheet carries no productPurchaseID — its identity IS the name.
            if (!src.pid) return src.vname ? { productPurchaseID: '', districtName: src.vname } : null;
            // Prefer the catalog's human name; the raw id alone still answers
            // "which region was this?", which is the whole point of the field.
            return findDistrictByPurchaseId(src.pid) ||
                   { productPurchaseID: src.pid, districtName: '' };
        }

        // Is this sheet's premium (z15+) tile actually fetchable for this user?
        // Mirrors _computeAllowedTileFolders: no productPurchaseID => free sheet,
        // nothing to buy. Village sheets never reach here unowned (_dlmapCollectSources
        // filters them) and /VillagePlans/ is not edge-gated in any case.
        function _dlmapSourceOwned(s) {
            if (!s.pid) return true;                                  // free sheet
            if (!/(^|\/)dpplans\//.test(s.link || '')) return true;   // not an edge-gated path
            return hasPurchase(s.pid);
        }

        // Human names of the gated sheets in the current frame that are NOT owned.
        // Drives the pre-flight consent dialog and the framing quality chip.
        //
        // This replaces findDistrictAtCenterCached as the warning's source of truth:
        // that function scans dpLayerData and then needs a menuGIS hit on top, so it
        // answers null for old-DP sheets, polygon holes, frame edges and unparsed
        // d4.bin — and it only ever describes the CENTRE, so a frame straddling an
        // owned district and an unowned neighbour warned about neither.
        //
        // The rect is built at or below MAX_FREE_ZOOM deliberately: coverage is the
        // only question here, and at that zoom the entitlement clamp in
        // _dlmapEnumerateJobs cannot fire, so no unowned sheet can be skipped out of
        // the answer. `precise` pays for a job enumeration (a bbox can overlap the
        // frame while the sheet's polygon covers no tile in it); the chip skips it,
        // since an over-warn in a chip costs nothing. Pure math — nothing is fetched.
        function _dlmapUnownedNames(cz, hCss, precise) {
            if (!map) return [];
            var c = map.getCenter();
            if (!c) return [];
            var rect = _dlmapComputeCaptureRectFrom(
                Math.min(Math.round(cz), MAX_FREE_ZOOM), cz,
                hCss || document.getElementById('map').clientHeight, c.lat(), c.lng());
            var srcs = _dlmapCollectSources(cz, rect.llBounds);
            if (precise) {
                var used = {}, jobs = _dlmapEnumerateJobs(rect, srcs);
                for (var j = 0; j < jobs.length; j++) used[jobs[j].order] = 1;
                srcs = srcs.filter(function(s) { return used[s.order]; });
            }
            var out = [], seen = {};
            for (var i = 0; i < srcs.length; i++) {
                var s = srcs[i];
                if (!s.pid || seen[s.pid] || _dlmapSourceOwned(s)) continue;
                seen[s.pid] = 1;
                var rec = findDistrictByPurchaseId(s.pid);
                out.push({ pid: s.pid, name: (rec && rec.districtName) || s.pid });
            }
            return out;
        }
        // The sheet "View plans" should open — first unowned sheet of the last warning.
        var _dlmapUnownedPid = '';

        // One fetch job per (source, tile). Uses the same PADDED coverage test as
        // CanvasMapType.getTile (TILE_EDGE_TOLERANCE) — without it the boundary-hole
        // bug the tolerance exists for would reappear in downloads.
        function _dlmapEnumerateJobs(rect, sources) {
            var jobs = [];
            for (var si = 0; si < sources.length; si++) {
                var s = sources[si];
                // Per-sheet clamp into [zMin, zMax]: a sheet's tiles only exist in its own
                // zoom range. Above rect.z (low-res preview below the sheet's minimum) the
                // 256px tile is drawn scaled DOWN; below rect.z it is scaled UP as before.
                var fz = Math.min(rect.z, s.zMax);
                if (typeof s.zMin === 'number' && fz < s.zMin) fz = Math.min(s.zMin, s.zMax);
                // ENTITLEMENT CLAMP. The capture digs up to 3 zooms past the screen for
                // print sharpness, but an unowned district is capped at MAX_FREE_ZOOM on
                // screen — so the download used to request z15+ tiles the CloudFront gate
                // 403s, and _dlmapFetchAll left every one of them WHITE. The customer paid
                // and received a blank sheet (see the 2026-08-11 report). Fetch the free
                // tile instead and let the existing fz<rect.z path scale it up: a COMPLETE
                // sheet at free detail, which is exactly what they can already see.
                // Premium sharpness still needs the plan — that upsell is unchanged.
                if (fz > MAX_FREE_ZOOM && !_dlmapSourceOwned(s)) {
                    // A sheet that only exists above the free line has nothing to offer
                    // unowned: skip it rather than spend requests on guaranteed 403s.
                    if (typeof s.zMin === 'number' && s.zMin > MAX_FREE_ZOOM) continue;
                    fz = Math.min(MAX_FREE_ZOOM, s.zMax);
                }
                var sizePx = fz <= rect.z ? (256 << (rect.z - fz))
                                          : Math.max(1, 256 >> (fz - rect.z));
                var prefix = _dlmapUrlPrefix(s.link);
                var tx0 = Math.floor(rect.left / sizePx), tx1 = Math.floor((rect.left + rect.w - 1) / sizePx);
                var ty0 = Math.floor(rect.top / sizePx),  ty1 = Math.floor((rect.top + rect.h - 1) / sizePx);
                for (var ty = ty0; ty <= ty1; ty++) {
                    for (var tx = tx0; tx <= tx1; tx++) {
                        var tb = _tileCoordToBoundsLatLng(tx, ty, fz);
                        var tbP = _padTileBounds(tb);
                        if (s.bbox && !_dlmapBoxesOverlap(tbP, s.bbox)) continue;
                        if (s.polygon && s.polygon.length > 0 && !_polygonCoversTile(s.polygon, tbP)) continue;
                        if (_dlmapTileInHole(s.holes, tb)) continue;
                        jobs.push({ url: prefix + fz + '/' + tx + '/' + ty + '.png',
                                    z: fz, x: tx, y: ty, sizePx: sizePx,
                                    zIndex: s.zIndex, order: s.order, bmp: null });
                    }
                }
            }
            return jobs;
        }

        // Every tile of the capture rect (no polygon filter — the basemap fills the whole
        // frame). isBase => drawn first at full alpha, fetched WITHOUT credentials (ACAO:*
        // forbids credentialed requests, and third parties must never see our cookies),
        // never IDB-cached, and failures don't count as "unavailable".
        function _dlmapBasemapJobs(rect) {
            if (!DLMAP_BASEMAP_URL) return [];
            var jobs = [];
            for (var ty = rect.ty0; ty <= rect.ty1; ty++) {
                for (var tx = rect.tx0; tx <= rect.tx1; tx++) {
                    jobs.push({ url: DLMAP_BASEMAP_URL(rect.z, tx, ty),
                                z: rect.z, x: tx, y: ty, sizePx: 256,
                                zIndex: -1e9, order: -1, bmp: null, isBase: true });
                }
            }
            return jobs;
        }

        // Fetch every job, 6 at a time. Reuses the IDB tile cache (read + write).
        // 403 / network error => tile stays white, counted. 404 => off-sheet, normal,
        // silent. Returns the missing count.
        async function _dlmapFetchAll(jobs, signal, onProgress) {
            var done = 0, missing = 0, next = 0, healed = false;
            async function worker() {
                while (next < jobs.length && !signal.aborted) {
                    var job = jobs[next++];
                    try {
                        var blob = null;
                        var cached = job.isBase ? null : await getTileFromDB(job.url);
                        if (cached && cached.blob) {
                            blob = cached.blob;
                        } else {
                            var resp = await fetch(job.url,
                                job.isBase ? { signal: signal }
                                           : { credentials: 'include', signal: signal });
                            // With the entitlement clamp in _dlmapEnumerateJobs an unowned
                            // sheet never requests a gated tile, so a 403 here means the
                            // edge is holding an mmp-token minted before the purchase —
                            // the same stale-token case loadTileWithCache heals. Heal ONCE
                            // per run and retry: healStaleTokenFor no-ops for folders we
                            // do not own and keeps its own 3-per-session / 60s budget, so
                            // this cannot approach a per-tile backend call.
                            if (resp.status === 403 && !job.isBase && !healed) {
                                healed = true;
                                if (await healStaleTokenFor(job.url)) {
                                    resp = await fetch(job.url, { credentials: 'include', signal: signal });
                                }
                            }
                            if (resp.status === 200) {
                                blob = await resp.blob();
                                if (!job.isBase) {
                                    putTileInDB({ url: job.url, blob: blob, size: blob.size,
                                                  folder: _tileFolderFromUrl(job.url), zoom: job.z,
                                                  cachedAt: Date.now() });
                                }
                            } else if (resp.status === 403 && !job.isBase) {
                                missing++;
                            }
                            // 404: no tile at these coords — expected off-sheet, skip silently.
                        }
                        if (blob) job.bmp = await createImageBitmap(blob);
                    } catch (e) {
                        if (signal.aborted) return;
                        if (!job.isBase) missing++;
                    }
                    done++;
                    onProgress(done, jobs.length);
                }
            }
            var workers = [];
            for (var i = 0; i < DLMAP_FETCH_CONCURRENCY; i++) workers.push(worker());
            await Promise.all(workers);
            return missing;
        }

        // Stitch canvas: whole tile grid at rect.z, white-filled (JPEG flattens alpha to
        // BLACK, so paint white first), sheets drawn in zIndex order (stable by source
        // order — same semantics as repaintMerged) at the on-screen opacity.
        function _dlmapStitch(rect, jobs) {
            var cw = (rect.tx1 - rect.tx0 + 1) * 256, ch = (rect.ty1 - rect.ty0 + 1) * 256;
            var canvas = document.createElement('canvas');
            canvas.width = cw; canvas.height = ch;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, cw, ch);
            rect.ox = rect.tx0 * 256; rect.oy = rect.ty0 * 256;
            jobs.sort(function(a, b) { return a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.order - b.order; });
            rect.baseDrawn = 0;
            for (var i = 0; i < jobs.length; i++) {
                var j = jobs[i];
                if (!j.bmp) continue;
                // basemap at full strength; plan tiles mirror the opacity slider
                ctx.globalAlpha = j.isBase ? 1 : currentOpacity;
                if (j.isBase) rect.baseDrawn++;
                // x*sizePx and ox are integers -> whole-pixel placement, no 1px seams
                ctx.drawImage(j.bmp, j.x * j.sizePx - rect.ox, j.y * j.sizePx - rect.oy, j.sizePx, j.sizePx);
            }
            ctx.globalAlpha = 1;
            return canvas;
        }

        // Port of createFinalBitmap (kt:2393) + createFinalBitmapWithCaption (kt:2425):
        // contain-fit the capture into the template's map window, centered; caption
        // white-out + text only when the user changed the default (Android parity —
        // the template carries its own printed caption otherwise).
        // Village boundaries onto the sheet. On screen these are a canvas OverlayView
        // (VillageBoundaryOverlayClass), NOT tiles — so the tile stitch never contained
        // them and every download came out missing the boundaries the customer could
        // plainly see on the map. Same reason annotations are drawn here rather than on
        // the stitch: vector artwork belongs at final-sheet resolution.
        //
        // Mirrors the on-screen rules instead of always drawing, so the sheet shows
        // boundaries exactly when the map did: the layer toggle and MIN_ZOOM_FOR_GEOJSON
        // both apply. `renderedDistricts` holds only viewport-loaded districts and every
        // ring is culled against the capture rect, so a Regenerate taken from elsewhere
        // on the map can only OMIT boundaries — it can never draw a different district's.
        function _dlmapDrawVillageBoundaries(ctx, rect, geo, fit) {
            if (!isVillageBoundaryEnabled) return;
            if (geo.cz < MIN_ZOOM_FOR_GEOJSON) return;
            if (!renderedDistricts.size) return;
            // Same Web-Mercator mapping the annotation layer uses (maps-annotations.js
            // drawOnSheet) — one projection for all vector artwork on the sheet.
            var worldSize = 256 * Math.pow(2, rect.z);
            function px(lat, lng) {
                var sinY = Math.min(Math.max(Math.sin(lat * Math.PI / 180), -0.9999), 0.9999);
                return {
                    x: fit.dx + ((lng + 180) / 360 * worldSize - rect.left) * fit.scale,
                    y: fit.dy + ((0.5 - Math.log((1 + sinY) / (1 - sinY)) / (4 * Math.PI)) * worldSize - rect.top) * fit.scale
                };
            }
            // Screen-space weight, scaled the way annotation strokes are, so the two
            // kinds of line on one sheet never disagree about how heavy 2px should be.
            var mapH = document.getElementById('map').clientHeight || geo.hCss;
            var k = Math.pow(2, rect.z - geo.cz) * fit.scale * ((geo.hCss || mapH) / mapH);
            var b = rect.llBounds;
            ctx.save();
            // Rings run far past the captured area and the compose contain-fits that
            // area into the template, so unclipped strokes paint over the printed
            // margin, the title block and the scale bar.
            ctx.beginPath();
            ctx.rect(fit.dx, fit.dy, rect.w * fit.scale, rect.h * fit.scale);
            ctx.clip();
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.lineWidth = Math.max(2, 2 * k);          // 2px on screen; never sub-pixel here
            renderedDistricts.forEach(function(entry) {
                if (entry.loading || !entry.villages || !entry.villages.length) return;
                ctx.strokeStyle = GEOJSON_DISTRICT_COLORS[entry.colorIndex % GEOJSON_DISTRICT_COLORS.length];
                ctx.beginPath();
                var drew = false;
                for (var vi = 0; vi < entry.villages.length; vi++) {
                    var vb = entry.villages[vi].bounds;
                    if (!vb) continue;
                    if (vb.s > b.maxLat || vb.n < b.minLat || vb.w > b.maxLng || vb.e < b.minLng) continue;
                    var rings = entry.villages[vi].polygons || [];
                    for (var pi = 0; pi < rings.length; pi++) {
                        var ring = rings[pi];
                        if (!ring || ring.length < 2) continue;
                        var first = px(ring[0].lat, ring[0].lng);
                        ctx.moveTo(first.x, first.y);
                        for (var i = 1; i < ring.length; i++) {
                            var p = px(ring[i].lat, ring[i].lng);
                            ctx.lineTo(p.x, p.y);
                        }
                        ctx.lineTo(first.x, first.y);     // close the ring, as the overlay does
                        drew = true;
                    }
                }
                if (drew) ctx.stroke();
            });
            ctx.restore();
        }

        // Saved Measure Length / Measure Area results onto the sheet. Like the village
        // boundaries these are host map objects (Polyline / Polygon / vertex Markers /
        // MeasureLabelOverlay), not tiles, so the stitch never contained them: the teal
        // line and area showed inside the capture box and the sheet came out without
        // them (owner report 2026-12-01: "pin is appearing in screenshot but not the
        // line or the polygon"). Android's TileStitchExporter has always drawn its
        // measurements. Only SAVED measurements print — startDownloadMapFlow refuses
        // to open while one is still being drawn, so nothing half-made is dropped
        // silently. Look mirrors rebuildSavedShapesAndLabels + .measure-label; sizes
        // are screen px scaled by the same k as the annotations and village boundaries.
        function _dlmapDrawMeasurements(ctx, rect, geo, fit) {
            if (!savedMeasurements || !savedMeasurements.length) return;
            var worldSize = 256 * Math.pow(2, rect.z);
            function px(p) {
                var sinY = Math.min(Math.max(Math.sin(p.lat * Math.PI / 180), -0.9999), 0.9999);
                return {
                    x: fit.dx + ((p.lng + 180) / 360 * worldSize - rect.left) * fit.scale,
                    y: fit.dy + ((0.5 - Math.log((1 + sinY) / (1 - sinY)) / (4 * Math.PI)) * worldSize - rect.top) * fit.scale
                };
            }
            var mapH = document.getElementById('map').clientHeight || geo.hCss;
            var k = Math.pow(2, rect.z - geo.cz) * fit.scale * ((geo.hCss || mapH) / mapH);
            if (!isFinite(k) || k <= 0) return;
            var COLOR = '#008577';                       // saved-measurement teal (renderSavedMeasurement)
            var b = rect.llBounds;
            var shapes = [], labels = [];
            savedMeasurements.forEach(function(m) {
                var pts = (m.points || []).filter(function(p) {
                    return p && isFinite(p.lat) && isFinite(p.lng);
                });
                var isArea = m.type === 'area' && pts.length >= 3;
                var isLength = m.type === 'length' && pts.length >= 2;
                if (!isArea && !isLength) return;
                if (b) {
                    var s = 90, n = -90, w = 180, e = -180;
                    pts.forEach(function(p) {
                        s = Math.min(s, p.lat); n = Math.max(n, p.lat);
                        w = Math.min(w, p.lng); e = Math.max(e, p.lng);
                    });
                    if (s > b.maxLat || n < b.minLat || w > b.maxLng || e < b.minLng) return;
                }
                shapes.push({ pts: pts, closed: isArea });
                if (isArea) {
                    for (var i = 0; i < pts.length; i++) {
                        var q = pts[(i + 1) % pts.length];
                        labels.push({ at: getMidpoint(pts[i], q), text: formatDistance(haversineDistance(pts[i], q), 'm') });
                    }
                    var c = { lat: 0, lng: 0 };
                    pts.forEach(function(p) { c.lat += p.lat; c.lng += p.lng; });
                    c.lat /= pts.length; c.lng /= pts.length;
                    labels.push({ at: c, text: formatArea(sphericalPolygonArea(pts), m.unit) });
                } else {
                    for (var j = 0; j < pts.length - 1; j++) {
                        labels.push({ at: getMidpoint(pts[j], pts[j + 1]), text: formatDistance(haversineDistance(pts[j], pts[j + 1]), m.unit) });
                    }
                    labels.push({ at: pts[pts.length - 1], text: 'Total: ' + formatDistance(getTotalDistance(pts), m.unit) });
                }
            });
            if (!shapes.length) return;
            ctx.save();
            // Same clip as every other vector pass: geometry runs past the captured
            // area and must never paint over the margin, title block or scale bar.
            ctx.beginPath();
            ctx.rect(fit.dx, fit.dy, rect.w * fit.scale, rect.h * fit.scale);
            ctx.clip();
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            // 1. Lines and areas (screen: 3px teal stroke, area fill at 15%).
            shapes.forEach(function(sh) {
                ctx.beginPath();
                sh.pts.forEach(function(p, i) {
                    var q = px(p);
                    if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
                });
                if (sh.closed) {
                    ctx.closePath();
                    ctx.fillStyle = 'rgba(0,133,119,0.15)';
                    ctx.fill();
                }
                ctx.strokeStyle = COLOR;
                ctx.lineWidth = 3 * k;
                ctx.stroke();
            });
            // 2. Vertex dots (screen: SymbolPath.CIRCLE scale 7, white 2px ring).
            ctx.fillStyle = COLOR;
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2 * k;
            shapes.forEach(function(sh) {
                sh.pts.forEach(function(p) {
                    var q = px(p);
                    ctx.beginPath();
                    ctx.arc(q.x, q.y, 7 * k, 0, 2 * Math.PI);
                    ctx.fill();
                    ctx.stroke();
                });
            });
            // 3. Distance / area labels on top, as the floatPane puts them on screen
            //    (.measure-label: white 92% box, 11px 600 #333, 2px 6px padding,
            //    4px corners, soft drop shadow, centred on the point).
            var fs = 11 * k, padX = 6 * k, padY = 2 * k, r = 4 * k;
            var family = "'Segoe UI', Roboto, Arial, sans-serif";
            try { family = getComputedStyle(document.body).fontFamily || family; } catch (e) {}
            ctx.font = '600 ' + fs + 'px ' + family;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            labels.forEach(function(l) {
                var q = px(l.at);
                var w = ctx.measureText(l.text).width + 2 * padX;
                var h = fs * 1.3 + 2 * padY;
                var x0 = q.x - w / 2, y0 = q.y - h / 2;
                ctx.save();
                ctx.shadowColor = 'rgba(0,0,0,0.25)';
                ctx.shadowBlur = 3 * k;
                ctx.shadowOffsetY = 1 * k;
                ctx.fillStyle = 'rgba(255,255,255,0.92)';
                ctx.beginPath();
                ctx.moveTo(x0 + r, y0);
                ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
                ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
                ctx.arcTo(x0, y0 + h, x0, y0, r);
                ctx.arcTo(x0, y0, x0 + w, y0, r);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
                ctx.fillStyle = '#333333';
                ctx.fillText(l.text, q.x, q.y);
            });
            ctx.restore();
        }

        function _dlmapComposeFinal(tmpl, stitch, rect, caption, geo) {
            var c = document.createElement('canvas');
            c.width = DLMAP_TEMPLATE_W; c.height = DLMAP_TEMPLATE_H;
            var ctx = c.getContext('2d');
            ctx.drawImage(tmpl, 0, 0);
            var areaW = DLMAP_MAP_RIGHT - DLMAP_MAP_LEFT, areaH = DLMAP_MAP_BOTTOM - DLMAP_MAP_TOP;
            var scale = Math.min(areaW / rect.w, areaH / rect.h);
            var dw = rect.w * scale, dh = rect.h * scale;
            var dx = DLMAP_MAP_LEFT + (areaW - dw) / 2, dy = DLMAP_MAP_TOP + (areaH - dh) / 2;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(stitch, rect.left - rect.ox, rect.top - rect.oy, rect.w, rect.h, dx, dy, dw, dh);
            // Village boundaries UNDER the user's own annotations — their marks are the
            // point of the sheet and must never be buried by a boundary line.
            if (geo) {
                try {
                    _dlmapDrawVillageBoundaries(ctx, rect, geo, { dx: dx, dy: dy, scale: scale });
                } catch (e) { console.error('village boundary draw failed:', e); }
                // The airport zones belong to the boundary layer: same switch, drawn right after it.
                try {
                    if (window.mmZones) window.mmZones.drawOnSheet(ctx, rect, geo, { dx: dx, dy: dy, scale: scale });
                } catch (e) { console.error('airport zones draw failed:', e); }
                // Saved measurements over the boundaries, under the annotations.
                try {
                    _dlmapDrawMeasurements(ctx, rect, geo, { dx: dx, dy: dy, scale: scale });
                } catch (e) { console.error('measurement draw failed:', e); }
            }
            // User annotations, drawn HERE at final-sheet resolution: the artwork is
            // re-rendered for the true on-sheet size (the stitch pass blurred it
            // whenever the compose upscaled). Failure must never cost the sheet.
            if (window.mmAnnotations && geo) {
                try {
                    window.mmAnnotations.drawOnSheet(ctx, rect, geo, { dx: dx, dy: dy, scale: scale });
                } catch (e) { console.error('annotation draw failed:', e); }
            }
            if (caption && caption !== DLMAP_DEFAULT_CAPTION) {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(122, 2290, 3022 - 122, 2394 - 2290);       // kt white-out rect
                var size = 62;                                           // kt: 62px, shrink-to-fit below
                ctx.fillStyle = '#000000';
                ctx.textAlign = 'right';
                ctx.textBaseline = 'alphabetic';
                ctx.font = 'bold ' + size + 'px sans-serif';
                while (ctx.measureText(caption).width > 2850 && size > 24) {
                    size -= 2;
                    ctx.font = 'bold ' + size + 'px sans-serif';
                }
                ctx.fillText(caption, 2972, 2362.67);                    // kt: x=3022-50, y=2290+52+62/3
            }
            if (rect.baseDrawn) {
                // Required imagery attribution, bottom-right inside the map window.
                ctx.font = '22px sans-serif';
                ctx.textAlign = 'right';
                ctx.textBaseline = 'alphabetic';
                ctx.lineWidth = 4;
                ctx.strokeStyle = 'rgba(255,255,255,0.85)';
                ctx.strokeText(DLMAP_BASEMAP_ATTRIB, DLMAP_MAP_RIGHT - 14, DLMAP_MAP_BOTTOM - 14);
                ctx.fillStyle = '#333333';
                ctx.fillText(DLMAP_BASEMAP_ATTRIB, DLMAP_MAP_RIGHT - 14, DLMAP_MAP_BOTTOM - 14);
            }
            if (document.getElementById('dlmap-scalebar-opt').checked) {
                _dlmapDrawScaleBar(ctx, rect, scale);
            }
            return c;
        }

        // Graphic scale bar, bottom-right of the map window (above the imagery
        // attribution line). A BAR stays truthful however the sheet is scaled or
        // printed, unlike a 1:N ratio which only holds at exact A4 size. Works for
        // the low-res preview too: mpp is derived from THAT compose's rect.z and
        // fit, so the bar lands identically on preview and final.
        function _dlmapDrawScaleBar(ctx, rect, fit) {
            var midLat = (rect.llBounds.minLat + rect.llBounds.maxLat) / 2;
            // metres per FINAL-canvas px = Web-Mercator ground resolution at rect.z / contain-fit
            var mpp = 156543.03392 * Math.cos(midLat * Math.PI / 180) / Math.pow(2, rect.z) / fit;
            var steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
            var dist = steps[0];
            for (var i = 0; i < steps.length; i++) {          // longest round distance ≤ ~520px
                if (steps[i] / mpp <= 520) dist = steps[i]; else break;
            }
            var barW = dist / mpp;
            if (barW < 120) return;                            // degenerate — skip, never mislead
            // Surveyor's checkerboard style (owner's reference): two alternating rows,
            // quarter divisions, values at 0 / half / full, unit word after the bar.
            var km = dist > 1000;
            var unit = km ? 'Kilometers' : 'Meters';
            var lab0 = '0';
            var labHalf = String(km ? dist / 2000 : dist / 2);
            var labFull = String(km ? dist / 1000 : dist);
            ctx.save();
            ctx.font = 'bold 26px sans-serif';
            ctx.textBaseline = 'alphabetic';
            var wHalf = ctx.measureText(labHalf).width;
            var wFull = ctx.measureText(labFull).width;
            var wUnit = ctx.measureText(unit).width;
            // right-anchor the whole assembly (bar + full label overhang + unit word)
            var x1 = DLMAP_MAP_RIGHT - 24 - wUnit - 14 - Math.ceil(wFull / 2);
            var x0 = x1 - barW;
            var rowH = 10, barH = rowH * 2;
            var y1 = DLMAP_MAP_BOTTOM - 52, y0 = y1 - barH;    // clears the 22px attribution below
            ctx.fillStyle = 'rgba(255,255,255,0.8)';           // legibility chip behind everything
            ctx.fillRect(x0 - 24, y0 - 44, (DLMAP_MAP_RIGHT - 12) - (x0 - 24), (y1 + 10) - (y0 - 44));
            var q = barW / 4;
            for (var s = 0; s < 4; s++) {
                for (var r = 0; r < 2; r++) {                  // checkerboard: rows inverted
                    ctx.fillStyle = (s + r) % 2 === 0 ? '#000000' : '#FFFFFF';
                    ctx.fillRect(x0 + q * s, y0 + rowH * r, q, rowH);
                }
            }
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#000000';
            ctx.strokeRect(x0, y0, barW, barH);
            ctx.fillStyle = '#000000';
            ctx.textAlign = 'center';
            ctx.fillText(lab0, x0, y0 - 10);
            ctx.fillText(labHalf, x0 + barW / 2, y0 - 10);
            ctx.fillText(labFull, x1, y0 - 10);
            ctx.textAlign = 'left';                            // unit beside the bar, on its centreline
            ctx.fillText(unit, x1 + Math.ceil(wFull / 2) + 14, y1 - 2);
            ctx.restore();
        }

        function _dlmapPickTemplateName() {
            var d = findDistrictAtCenterCached();
            var pid = ((d && d.productPurchaseID) || '').toLowerCase().replace(/gst$/, '');
            if (pid === 'hyderabad_new') return 'hydrabad.jpg';
            if (pid === 'bengaluru') return 'benglurutemplate.jpg';
            return 'template.jpg';
        }

        function _dlmapLoadTemplate(name) {
            // Lazy: templates (~180 KB each) only load when the feature is used; memoized.
            if (!_dlmapTemplateCache[name]) {
                _dlmapTemplateCache[name] = new Promise(function(resolve, reject) {
                    var img = new Image();
                    img.onload = function() { resolve(img); };
                    img.onerror = function() { delete _dlmapTemplateCache[name]; reject(new Error('template ' + name)); };
                    img.src = 'AssetsGIS/templates/' + name;             // same-origin, no canvas taint
                });
            }
            return _dlmapTemplateCache[name];
        }

        function _dlmapCleanupJobs(jobs) {
            for (var i = 0; i < jobs.length; i++) {
                var b = jobs[i].bmp;
                if (b) { try { b.close(); } catch (e) {} jobs[i].bmp = null; }
            }
        }

        // Shared render pipeline: enumerate + fetch + stitch the capture area of `geo` at
        // `fetchZoom`, driving the progress overlay. Returns {rect, stitch, missing},
        // {empty:true} when no plan sheets are in the area, or null when aborted.
        async function _dlmapRender(geo, fetchZoom, ctrl, label) {
            var rect = _dlmapComputeCaptureRectFrom(fetchZoom, geo.cz, geo.hCss, geo.lat, geo.lng);
            var jobs = _dlmapEnumerateJobs(rect, _dlmapCollectSources(geo.cz, rect.llBounds));
            if (jobs.length === 0) return { empty: true };
            jobs = _dlmapBasemapJobs(rect).concat(jobs);
            var overlay = document.getElementById('dlmap-progress-overlay');
            var txt = document.getElementById('dlmap-progress-text');
            txt.textContent = label + ' 0 / ' + jobs.length;
            overlay.classList.add('open');
            try {
                var missing = await _dlmapFetchAll(jobs, ctrl.signal, function(d, t) {
                    txt.textContent = label + ' ' + d + ' / ' + t;
                });
                if (ctrl.signal.aborted) return null;
                txt.textContent = 'Rendering…';
                // NOTE: user annotations are NOT drawn here. They are drawn in
                // _dlmapComposeFinal at final-sheet resolution — drawing them on
                // the stitch blurred them whenever the compose step upscaled
                // (gz capped at MAX_ZOOM_FOR_DP makes the stitch smaller than the
                // template window). The artwork is re-rendered for the sheet.
                return { rect: rect, stitch: _dlmapStitch(rect, jobs), missing: missing };
            } finally {
                overlay.classList.remove('open');
                _dlmapCleanupJobs(jobs);                                  // bitmaps only live until the stitch
            }
        }

        // ---- Sharpness loupe sample -------------------------------------------------
        // Press-and-hold anywhere on the preview shows the TRUE pixels of the paid file
        // at that spot: small patches are fetched ON DEMAND at the FINAL fetch zoom (the
        // same gz the paid render will use) and composed at the final-sheet scale —
        // byte-for-byte what the paid JPEG will carry there (vector overlays excepted).
        // Budgeted hard: DLMAP_SAMPLE_MAX_JOBS per patch and DLMAP_SAMPLE_SESSION_JOBS
        // per session, and every tile lands in the IDB cache where the paid render
        // reuses it — a buyer's sample egress rounds to zero. Any failure just means
        // that spot keeps showing preview pixels; the purchase flow is never blocked.
        // The entitlement clamp in _dlmapEnumerateJobs applies unchanged, so an unowned
        // district's loupe honestly shows the free-zoom detail its file would contain.
        function _dlmapSampleInit(s) {
            // Identical inputs to _dlmapFinalizeDownload's render, so zoom + scale
            // match the paid file exactly.
            var rect = _dlmapComputeCaptureRectFrom(s.gz, s.geo.cz, s.geo.hCss, s.geo.lat, s.geo.lng);
            var areaW = DLMAP_MAP_RIGHT - DLMAP_MAP_LEFT, areaH = DLMAP_MAP_BOTTOM - DLMAP_MAP_TOP;
            var scale = Math.min(areaW / rect.w, areaH / rect.h);     // _dlmapComposeFinal's contain-fit
            // The 1024/scale term caps a composed patch at ~1024px on a side — scale
            // can exceed 1 when the user frames already deep in the zoom.
            var span = Math.floor(Math.min(DLMAP_SAMPLE_SPAN_PX, rect.w, rect.h, Math.ceil(1024 / scale)));
            if (span < 64) return;
            s.sampleCtrl = new AbortController();
            s.sample = { rect: rect, scale: scale, span: span,
                         dx: DLMAP_MAP_LEFT + (areaW - rect.w * scale) / 2,
                         dy: DLMAP_MAP_TOP + (areaH - rect.h * scale) / 2,
                         patches: [], pending: {}, failed: {}, jobsUsed: 0 };
            // Seed the centre so the first hold usually answers instantly.
            _dlmapBuildSamplePatch(s, rect.left + rect.w / 2, rect.top + rect.h / 2);
        }

        // Snap a world-px point to its patch slot: a half-span grid, clamped inside the
        // capture rect, so nearby presses share one patch instead of minting overlaps.
        function _dlmapSampleKeyAt(sp, wx, wy) {
            var half = sp.span / 2;
            var left = Math.round((wx - half) / half) * half;
            var top = Math.round((wy - half) / half) * half;
            left = Math.max(sp.rect.left, Math.min(left, sp.rect.left + sp.rect.w - sp.span));
            top = Math.max(sp.rect.top, Math.min(top, sp.rect.top + sp.rect.h - sp.span));
            return { key: left + '_' + top, left: left, top: top };
        }

        // Build (or return) the sample patch containing world-px point (wx, wy) at the
        // final zoom. Returns the finished patch, a Promise of it, or null (no sheet
        // here / budget spent / previous failure).
        function _dlmapBuildSamplePatch(s, wx, wy) {
            var sp = s.sample;
            if (!sp || !s.sampleCtrl) return null;
            var slot = _dlmapSampleKeyAt(sp, wx, wy);
            var key = slot.key, left = slot.left, top = slot.top, span = sp.span, rect = sp.rect;
            for (var i = 0; i < sp.patches.length; i++)
                if (sp.patches[i].key === key) return sp.patches[i];
            if (sp.pending[key]) return sp.pending[key];
            if (sp.failed[key] || sp.jobsUsed >= DLMAP_SAMPLE_SESSION_JOBS) return null;
            var mini = { z: rect.z, left: left, top: top, w: span, h: span,
                         tx0: Math.floor(left / 256), ty0: Math.floor(top / 256),
                         tx1: Math.floor((left + span - 1) / 256), ty1: Math.floor((top + span - 1) / 256) };
            var nw = _dlmapWorldPxToLatLng(left, top, rect.z);
            var se = _dlmapWorldPxToLatLng(left + span, top + span, rect.z);
            mini.llBounds = { minLat: se.lat, maxLat: nw.lat, minLng: nw.lng, maxLng: se.lng };
            var jobs = _dlmapEnumerateJobs(mini, _dlmapCollectSources(s.geo.cz, mini.llBounds));
            if (jobs.length === 0) { sp.failed[key] = 1; return null; }   // no plan sheet here
            jobs = _dlmapBasemapJobs(mini).concat(jobs);
            if (jobs.length > DLMAP_SAMPLE_MAX_JOBS) { sp.failed[key] = 1; return null; }
            sp.jobsUsed += jobs.length;
            var ctrl = s.sampleCtrl;
            sp.pending[key] = (async function() {
                try {
                    var stitch;
                    try {
                        await _dlmapFetchAll(jobs, ctrl.signal, function() {});
                        if (ctrl.signal.aborted || _dlmapSession !== s) return null;
                        stitch = _dlmapStitch(mini, jobs);
                    } finally {
                        _dlmapCleanupJobs(jobs);
                    }
                    var out = document.createElement('canvas');
                    out.width = Math.max(1, Math.round(span * sp.scale));
                    out.height = Math.max(1, Math.round(span * sp.scale));
                    var ctx = out.getContext('2d');
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, out.width, out.height);
                    ctx.drawImage(stitch, mini.left - mini.ox, mini.top - mini.oy, span, span,
                                  0, 0, out.width, out.height);
                    var patch = { key: key, canvas: out,
                                  sheetX: sp.dx + (left - rect.left) * sp.scale,
                                  sheetY: sp.dy + (top - rect.top) * sp.scale };
                    sp.patches.push(patch);
                    return patch;
                } catch (e) {
                    sp.failed[key] = 1;               // silent — that spot keeps preview pixels
                    return null;
                } finally {
                    delete sp.pending[key];
                }
            })();
            return sp.pending[key];
        }

        function _dlmapShowDialog() {
            var s = _dlmapSession;
            if (!s) return;
            // One continuous flow: the progress overlay stays up ("Preparing image…")
            // until the image is actually ready, then swaps straight to the dialog.
            // The user never sees a stale preview or an empty dialog.
            var progress = document.getElementById('dlmap-progress-overlay');
            document.getElementById('dlmap-progress-text').textContent = 'Preparing image…';
            progress.classList.add('open');
            var note = document.getElementById('dlmap-missing-note');
            note.style.display = s.missing ? '' : 'none';
            if (s.missing) note.textContent = s.missing + ' tile(s) unavailable — shown as white areas';
            document.getElementById('dlmap-quality-note').textContent = s.phase === 'preview'
                ? (s.sample
                    ? 'Preview quality — press & hold anywhere on the image to see the true sharpness of your download.'
                    : 'Preview quality — the downloaded file is rendered in full resolution.')
                : 'Full resolution.';
            if (_dlmapLoupeHide) _dlmapLoupeHide();
            document.getElementById('dlmap-sample-hint').style.display =
                (s.phase === 'preview' && s.sample) ? '' : 'none';    // post-pay preview IS full res
            document.getElementById('dlmap-caption').value = s.caption || DLMAP_DEFAULT_CAPTION;
            document.getElementById('dlmap-scalebar-opt').checked = true;   // default ON each session
            // Also clears any "Processing…" busy state and last run's saved banner.
            document.getElementById('dlmap-saved-note').classList.remove('show');
            document.getElementById('dlmap-pay-btn').classList.remove('saved');
            _dlmapRefreshPayButton();
            _dlmapRenderPreview(function() {
                progress.classList.remove('open');
                document.getElementById('dlmap-preview-overlay').classList.add('open');
            });
        }

        var _dlmapUnownedWarned = false;
        var _dlmapChipListeners = [];

        // Live quality chip (GIS-app star tiers): stars from the zoom the capture will
        // fetch at, plus a lock state when the district at centre isn't owned (its
        // premium z15+ tiles would 403). Updates on zoom AND pan while framing.
        function _dlmapUpdateQualityChip() {
            var chip = document.getElementById('dlmap-quality-chip');
            if (!chip || !map) return;
            var cz = Math.round(map.getZoom());
            var boxEl = document.getElementById('dlmap-viewfinder-box');
            // Cheap (bbox-level) answer — this fires on every zoom_changed AND idle
            // while framing, so it must not enumerate tiles.
            var locked = _dlmapUnownedNames(map.getZoom(),
                             boxEl ? boxEl.offsetHeight : 0, false).length > 0;
            // An unowned sheet is fetched at MAX_FREE_ZOOM, so the stars have to
            // describe the detail that will land in the FILE, not the zoom on screen.
            var ez = locked ? Math.min(cz, MAX_FREE_ZOOM) : cz;
            var stars, label;
            if (ez >= 15)      { stars = '★★★★'; label = 'Best quality'; }
            else if (ez >= 14) { stars = '★★★☆'; label = 'Good quality'; }
            else if (ez >= 13) { stars = '★★☆☆'; label = 'OK quality'; }
            else               { stars = '★☆☆☆'; label = 'Low quality — zoom in'; }
            chip.classList.toggle('locked', locked);
            chip.textContent = locked
                ? '🔒 Free detail · ' + stars + ' ' + label + ' — unlock for full sharpness'
                : stars + ' ' + label + ' at this zoom';
        }

        function _dlmapCloseViewfinder() {
            document.getElementById('dlmap-viewfinder').style.display = 'none';
            document.body.classList.remove('dlmap-capturing');
            // Back to the app's integer-zoom world. Proceed reads the exact
            // fractional zoom BEFORE calling this, so the framing is not lost.
            try {
                map.setOptions({ isFractionalZoomEnabled: false });
                map.setZoom(Math.round(map.getZoom()));
            } catch (e) {}
            _dlmapChipListeners.forEach(function(l) { try { l.remove(); } catch (e) {} });
            _dlmapChipListeners = [];
            // Restore live annotations (drops the to-scale stand-ins) — must run
            // before any capture starts, and on plain Cancel.
            if (window.mmAnnotations) { try { window.mmAnnotations.endCapturePreview(); } catch (e) {} }
        }

        // Set when Download Map was tapped signed out: the sign-in popup opens, and a
        // sign-in within 5 minutes walks straight into the viewfinder (onAuthStateChanged).
        // What still holds the map, in words, or null. The Annotate module knows every
        // tool (its own and the host's measure mode); before it has been loaded only a
        // measurement can be in progress.
        function _dlmapBusyTool() {
            try {
                if (window.mmAnnotations && typeof window.mmAnnotations.busyTool === 'function') {
                    return window.mmAnnotations.busyTool();
                }
            } catch (e) {}
            if (measureMode) return measureMode === 'area' ? 'measuring an area' : 'measuring a length';
            return null;
        }

        var _dlmapResumeAt = 0;
        function startDownloadMapFlow() {
            if (_dlmapSession && _dlmapSession.running) return;           // re-entry guard
            if (!map) return;
            // An unfinished drawing never reaches the sheet: a road or region still being
            // drawn (Done not tapped) is not in the annotation layer yet, and a measurement
            // is only printed once saved — but both kept showing inside the capture box,
            // so the download silently came out without them (2026-12-01). The measure
            // tool's map-click listener also stayed live under the viewfinder, adding a
            // point at every tap while framing. Same rule the Annotate tools already
            // follow: one tool at a time, finish or cancel the first.
            var busy = _dlmapBusyTool();
            if (busy) {
                _dlmapToast('You are still ' + busy + ' — tap Done (or Cancel) first');
                return;
            }
            // A real account is required BEFORE any framing or preview, not just at the
            // Pay button: credits, history and the delivery record are all per account,
            // and a signed-out preview read as "the download is broken" to customers.
            if (!_dlmapAccountKey()) {
                _dlmapResumeAt = Date.now();
                _dlmapToast('Sign in to download a map');
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }
            _dlmapResumeAt = 0;
            // "Capture Area" viewfinder first (same UX as the Android apps): the user
            // frames the region in a template-ratio box, then Proceed captures exactly
            // that box. Map gestures pass through the dimmer (pointer-events:none).
            // body class hides the floating unlock/sign-in pill for the duration —
            // a camera-idle updater keeps re-showing it, so CSS !important wins.
            _dlmapUnownedWarned = false;
            document.body.classList.add('dlmap-capturing');
            document.getElementById('dlmap-viewfinder').style.display = '';
            // Fractional zoom ON for the framing session: this is a RASTER map, and
            // with isFractionalZoomEnabled=false (raster default) setZoom(z+0.15)
            // rounds straight back to the integer — the +/- buttons did nothing.
            // Restored (and snapped) in _dlmapCloseViewfinder.
            try { map.setOptions({ isFractionalZoomEnabled: true }); } catch (e) {}
            _dlmapUpdateQualityChip();
            _dlmapChipListeners = [
                map.addListener('zoom_changed', _dlmapUpdateQualityChip),
                map.addListener('idle', _dlmapUpdateQualityChip)
            ];
            // Annotations: screen-space stamps (pins, road names) hand over to
            // ground-pinned stand-ins sized for the sheet, rebuilt as the camera
            // settles — so the box previews exactly what the download will carry.
            if (window.mmAnnotations) {
                try { window.mmAnnotations.beginCapturePreview(); } catch (e) {}
                _dlmapChipListeners.push(map.addListener('idle', function() {
                    try { window.mmAnnotations.refreshCapturePreview(); } catch (e) {}
                }));
            }
        }

        async function _dlmapProceedCapture() {
            var boxEl = document.getElementById('dlmap-viewfinder-box');
            var boxH = boxEl ? boxEl.offsetHeight : 0;
            // GIS-app-style pre-flight consent: an unowned sheet is fetched at free
            // detail (see the entitlement clamp in _dlmapEnumerateJobs), so the file is
            // complete but not print-sharp — say so BEFORE any capture or charge, since
            // the cheap preview renders in the free zone and cannot show the difference.
            // Must also run BEFORE _dlmapCloseViewfinder below: closing snaps the camera
            // to integer zoom and drops the box, so a "Download anyway" re-entry would
            // silently reframe the capture.
            if (!_dlmapUnownedWarned) {
                var unowned = _dlmapUnownedNames(map.getZoom(), boxH, true);
                if (unowned.length) {
                    _dlmapUnownedPid = unowned[0].pid;
                    var _unNames = unowned.map(function(u) { return u.name; }).join(' · ');
                    var _unEl = document.getElementById('dlmap-unowned-district');
                    _unEl.textContent = _unNames;
                    // The 5a chip is one nowrap line with an ellipsis, so several unowned
                    // sheets in one frame would truncate silently — keep the full list
                    // reachable on hover/long-press instead of losing the names.
                    _unEl.title = _unNames;
                    document.getElementById('dlmap-unowned-overlay').classList.add('open');
                    return;   // viewfinder stays up behind the dialog
                }
            }
            // Read the EXACT (possibly fractional — see the +/- buttons) framing
            // before _dlmapCloseViewfinder snaps the camera back to integer zoom.
            var cz = map.getZoom();
            var czInt = Math.round(cz);
            var c = map.getCenter();
            _dlmapCloseViewfinder();
            if (_dlmapSession && _dlmapSession.running) return;
            if (!map) return;
            if (!cfCookiesReady) {
                _dlmapToast('Connecting to tile server…');
                if (!(await fetchCloudFrontCookies())) { _dlmapToast('Tile server not ready — try again'); return; }
            }
            // The box is centred over the full-viewport map, so the map centre IS the
            // box centre; its CSS height drives the capture rect (regen records store
            // it, so a saved boxed download reproduces identically).
            var geo = { cz: cz, hCss: boxH > 0 ? boxH : document.getElementById('map').clientHeight,
                        lat: c.lat(), lng: c.lng() };

            // Pick the FINAL fetch zoom up front (this loop only enumerates, fetches
            // nothing) so the preview promises exactly what the paid render delivers.
            // The box is much smaller than the viewport, so dig up to 3 zooms deeper
            // for print sharpness — the cap loop walks back down when it's too much.
            // Fetch zooms (gz/pz) are tile-pyramid levels and stay INTEGER; only the
            // viewing zoom cz may be fractional, and the rect math handles that.
            var gz = Math.min(czInt + 3, MAX_ZOOM_FOR_DP);
            var rect, jobs, baseJobs, canvasPx, srcs;
            for (;;) {
                rect = _dlmapComputeCaptureRectFrom(gz, cz, geo.hCss, geo.lat, geo.lng);
                canvasPx = (rect.tx1 - rect.tx0 + 1) * 256 * (rect.ty1 - rect.ty0 + 1) * 256;
                srcs = _dlmapCollectSources(cz, rect.llBounds);
                jobs = _dlmapEnumerateJobs(rect, srcs);
                baseJobs = jobs.length ? _dlmapBasemapJobs(rect) : [];
                if ((jobs.length + baseJobs.length <= DLMAP_MAX_TILE_FETCHES && canvasPx <= DLMAP_MAX_CANVAS_PX) || gz <= czInt) break;
                gz--;                                                     // too big — drop a zoom and retry
            }
            if (jobs.length === 0) { _dlmapToast('No plan layers here — move over a development plan'); return; }
            if (jobs.length + baseJobs.length > DLMAP_MAX_TILE_FETCHES || canvasPx > DLMAP_MAX_CANVAS_PX) {
                _dlmapToast('Area too large to download here'); return;
            }

            // PREVIEW at one zoom BELOW the screen: ~1/16th the tiles (and CDN egress)
            // of the final render. Full-quality tiles are fetched only after payment —
            // see _dlmapFinalizeDownload.
            var pz = Math.max(czInt - 1, MIN_ZOOM_FOR_DP);
            var ctrl = new AbortController();
            _dlmapSession = { running: true, abortCtrl: ctrl, phase: 'preview' };
            try {
                var tmplName = _dlmapPickTemplateName();
                // Fallback only — findDistrictAtCenterCached stays the primary answer.
                var d = findDistrictAtCenterCached() || _dlmapRegionFromSources(srcs, jobs);
                var creditsPromise = _dlmapFetchCredits();
                var res = await _dlmapRender(geo, pz, ctrl, 'Preparing preview');
                if (!res) { _dlmapSession = null; return; }               // aborted
                if (res.empty) { _dlmapToast('No plan layers here — move over a development plan'); _dlmapSession = null; return; }
                var tmpl = await _dlmapLoadTemplate(tmplName);
                _dlmapSession = { running: false, phase: 'preview', geo: geo, gz: gz,
                                  stitch: res.stitch, rect: res.rect, tmpl: tmpl, tmplName: tmplName,
                                  districtName: (d && d.districtName) || '',
                                  districtPid: (d && d.productPurchaseID) || '',
                                  missing: res.missing,
                                  credits: await creditsPromise };
                _dlmapSampleInit(_dlmapSession);           // loupe geometry + centre-seed prefetch
                _dlmapShowDialog();
                try { mmAnalytics.event('download_map_preview', { zoom: cz }); } catch (e) {}
            } catch (e) {
                if (!ctrl.signal.aborted) _dlmapToast('Could not create map — try again');
                _dlmapSession = null;
            }
        }

        // Runs AFTER payment clears (test mode: instantly). This is where the real CDN
        // egress is spent: full-quality tiles are fetched, the final image is rendered,
        // the file download fires, and the parameters are saved for regeneration.
        async function _dlmapFinalizeDownload() {
            var s = _dlmapSession;
            if (!s || s.phase !== 'preview' || s.running) return;
            s.caption = document.getElementById('dlmap-caption').value.trim() || DLMAP_DEFAULT_CAPTION;
            // Save the re-download entry HERE, before a single tile is fetched. The money is
            // already gone by this line (paid, credit or free all funnel through it) and
            // everything needed to rebuild the sheet is known. It used to be written only
            // after the blob saved, which meant the safety net existed only for the
            // downloads that never needed it: a tab killed mid-render left the customer
            // with a charge and no way to retry. Called again after the save to pick up a
            // caption edit — the second call updates, it does not duplicate.
            _dlmapHistoryAdd(s);
            if (s.sampleCtrl) { try { s.sampleCtrl.abort(); } catch (e) {} }   // loupe sample still inflight
            document.getElementById('dlmap-preview-overlay').classList.remove('open');
            var ctrl = new AbortController();
            s.running = true;
            s.abortCtrl = ctrl;
            try {
                var res = await _dlmapRender(s.geo, s.gz, ctrl, 'Fetching full-quality tiles');
                if (!res || res.empty) {
                    _dlmapReportOutcome(s, 'failed', res ? 'no tiles rendered' : 'render returned nothing');
                    _dlmapSession = null;
                    return;
                }
                s.running = false;
                s.phase = 'final';
                s.stitch = res.stitch;
                s.rect = res.rect;
                s.missing = res.missing;
                s.pendingDownload = true;         // the toBlob callback fires the download
                _dlmapShowDialog();
            } catch (e) {
                if (!ctrl.signal.aborted) _dlmapToast('Could not create map — try again');
                // An abort is the user cancelling, not a delivery failure.
                if (!ctrl.signal.aborted) _dlmapReportOutcome(s, 'failed', (e && e.message) || 'render error');
                _dlmapSession = null;
            }
        }

        // ---- Download history: the paid parameters, not the pixels ------------------
        // Failsafe: a paid download is re-renderable from its stored coordinates until
        // the pass expires (Settings → Downloads → Regenerate). localStorage, this
        // browser only — the image itself is never stored, only how to rebuild it.
        var DLMAP_HISTORY_KEY = 'mm_dlmap_history';
        function _dlmapHistoryList() {
            var list = [];
            try { list = JSON.parse(localStorage.getItem(DLMAP_HISTORY_KEY) || '[]'); } catch (e) {}
            if (!Array.isArray(list)) list = [];
            var now = Date.now();
            return list.filter(function(r) { return r && r.geo && (!r.expiry || r.expiry > now); });
        }
        // Whose download a history row is. localStorage is per BROWSER, not per account,
        // so without this a signed-out visitor (or the next person on a shared PC) saw the
        // previous customer's paid downloads under Settings and could re-render them with
        // "Get" — no sign-in was checked anywhere on that path. '' = nobody signed in.
        function _dlmapAccountKey() {
            var u = firebase.auth().currentUser;
            return (u && !u.isAnonymous && u.email) ? u.email.toLowerCase() : '';
        }
        // The rows the signed-in account may see and re-download. Rows written before
        // the owner stamp (build 203) carry none and expire within 7 days; they show for
        // any signed-in account, never for a signed-out one.
        function _dlmapHistoryMine() {
            var me = _dlmapAccountKey();
            if (!me) return [];
            return _dlmapHistoryList().filter(function(r) { return !r.owner || r.owner === me; });
        }
        function _dlmapHistoryWrite(list) {
            try { localStorage.setItem(DLMAP_HISTORY_KEY, JSON.stringify(list.slice(0, 10))); } catch (e) {}
        }
        function _dlmapHistoryAdd(s) {
            // EVERY paid download is saved, owned or not. This used to require an active
            // purchase, on the reasoning that a regen without entitlement "could never
            // fetch premium tiles anyway" — true, but it meant an unowned-region buyer
            // paid the same Rs.59 and got no re-download safety net at all. Since the
            // entitlement clamp in _dlmapEnumerateJobs, a regen re-fetches at whatever
            // the user is entitled to TODAY: full detail while the plan is live, free
            // detail after it lapses, never a white sheet and never a premium leak.
            var expiry = Date.now() + 7 * 864e5;              // fallback: one 7-day pass
            var entry = findPurchaseEntry(s.districtPid);
            if (entry && entry.expiry) {
                var e = typeof entry.expiry === 'number' ? entry.expiry : Date.parse(entry.expiry);
                if (isFinite(e) && e > Date.now()) expiry = e;
            }
            var list = _dlmapHistoryList();
            // Called twice per download by design (payment clears, then file saves). The
            // second call UPDATES the entry rather than appending: a duplicate row would
            // read as two purchases of the same sheet. Only the caption can change between
            // the two — it is editable in the final dialog.
            if (s.dlHistTs) {
                for (var hi = 0; hi < list.length; hi++) {
                    if (list[hi].ts === s.dlHistTs) { list[hi].caption = s.caption; break; }
                }
                _dlmapHistoryWrite(list);
                _dlmapRenderHistory();
                return;
            }
            s.dlHistTs = Date.now();
            // The payment id is what lets the server-seeded copy of this same download
            // recognise itself and stay out (see _dlmapHistoryMergeServer) — a local entry
            // knows the caption and exact framing, so it must always win.
            list.unshift({ ts: s.dlHistTs, geo: s.geo, gz: s.gz, caption: s.caption,
                           tmpl: s.tmplName, district: s.districtName || '',
                           pid: s.districtPid || '',
                           pay: (s.outcomeCtx && s.outcomeCtx.paymentId) || '',
                           owner: _dlmapAccountKey(),
                           expiry: expiry });
            _dlmapHistoryWrite(list);
            _dlmapRenderHistory();
        }
        // Fold the server's copy of a customer's paid downloads into the local list.
        // The local list is this browser's localStorage and is written only by a session
        // that got as far as paying HERE, so it is empty in exactly the cases that matter:
        // a tab killed mid-render, a payment whose Razorpay callback never fired (the
        // charge still lands — the webhook records it), a purchase made on another device,
        // a cleared cache. Additive and idempotent: an entry already held locally wins,
        // because it knows the caption and the exact framing the server's copy may not.
        // A record with no capture point cannot be rebuilt, so it is skipped rather than
        // shown as a button that fails.
        function _dlmapHistoryMergeServer(rows) {
            if (!Array.isArray(rows) || !rows.length) return;
            var list = _dlmapHistoryList();
            var seen = {};
            list.forEach(function(r) { if (r.pay) seen[r.pay] = true; });
            // Entries saved by a build BEFORE 137 carry no payment id, so the server's copy
            // of that same download cannot be recognised by id and would land as a second
            // row for one purchase. Match those by region + purchase time instead, and claim
            // each local row only once — a customer who genuinely bought the same sheet
            // twice in one sitting (it happens; that is what a failed download looks like)
            // must keep both rows.
            var claimed = {};
            function alreadyLocal(r) {
                for (var li = 0; li < list.length; li++) {
                    var L = list[li];
                    if (L.pay || claimed[li]) continue;
                    if ((L.pid || '') !== (r.districtPid || '')) continue;
                    if (Math.abs(L.ts - (Number(r.purchasedAt) || 0)) > 6e5) continue;   // 10 min
                    claimed[li] = true;
                    return true;
                }
                return false;
            }
            var added = 0;
            rows.forEach(function(r) {
                if (!r || !r.paymentId || seen[r.paymentId]) return;
                if (alreadyLocal(r)) return;
                if (typeof r.lat !== 'number' || typeof r.lng !== 'number' || !r.zoom) return;
                var ts = Number(r.purchasedAt) || 0;
                // Same 7-day window a locally-saved entry gets. Anything older has already
                // aged out of the list and re-adding it would resurrect expired rows.
                if (!ts || Date.now() - ts > 7 * 864e5) return;
                list.push({ ts: ts,
                            geo: { cz: r.zoom, hCss: r.hCss || 0, lat: r.lat, lng: r.lng },
                            gz: r.gz || 0, caption: '', tmpl: '',
                            district: r.districtName || '', pid: r.districtPid || '',
                            pay: r.paymentId, owner: _dlmapAccountKey(),
                            expiry: ts + 7 * 864e5 });
                added++;
            });
            if (!added) return;
            list.sort(function(a, b) { return b.ts - a.ts; });
            _dlmapHistoryWrite(list);
            _dlmapRenderHistory();
        }

        // The fetch zoom a fresh capture at this framing would have chosen: dig up to 3
        // zooms past the screen, then walk back down until the tile count and canvas area
        // fit the same budget _dlmapOpenPreview enforces. Enumeration only — nothing is
        // fetched. Returns 0 when there is nothing to render or the area will not fit, so
        // a recovered entry can never quietly spend 700 tiles of egress on a blank sheet.
        // Kept in step with the loop in _dlmapOpenPreview; if that budget changes, both move.
        function _dlmapResolveGz(geo) {
            var czInt = Math.round(geo.cz);
            var gz = Math.min(czInt + 3, MAX_ZOOM_FOR_DP);
            for (;;) {
                var rect = _dlmapComputeCaptureRectFrom(gz, geo.cz, geo.hCss, geo.lat, geo.lng);
                var canvasPx = (rect.tx1 - rect.tx0 + 1) * 256 * (rect.ty1 - rect.ty0 + 1) * 256;
                var jobs = _dlmapEnumerateJobs(rect, _dlmapCollectSources(geo.cz, rect.llBounds));
                if (!jobs.length) return 0;
                var baseJobs = _dlmapBasemapJobs(rect);
                var fits = jobs.length + baseJobs.length <= DLMAP_MAX_TILE_FETCHES
                           && canvasPx <= DLMAP_MAX_CANVAS_PX;
                if (fits) return gz;
                if (gz <= czInt) return 0;
                gz--;
            }
        }

        function _dlmapEscape(t) {
            return String(t == null ? '' : t).replace(/[&<>"']/g, function(c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
            });
        }
        function _dlmapRenderHistory() {
            var box = document.getElementById('dlmap-history-list');
            var empty = document.getElementById('dlmap-history-empty');
            if (!box || !empty) return;
            var list = _dlmapHistoryList();
            _dlmapHistoryWrite(list);                         // persist expiry pruning
            // Re-download is tied to the RECORD's own window (_dlmapHistoryList already
            // prunes on r.expiry), not to a live plan: the user paid for these exact
            // coordinates. Entitlement is re-evaluated at render time by the clamp in
            // _dlmapEnumerateJobs, so a lapsed pass silently degrades to free detail —
            // a tampered localStorage can only ever buy back detail the user could
            // already see on screen.
            var usable = _dlmapHistoryMine();
            box.innerHTML = '';
            empty.style.display = usable.length ? 'none' : '';
            if (!usable.length) return;
            // Same expandable-group chrome as the purchase lists above it.
            var items = usable.map(function(rec) {
                var dt = new Date(rec.ts), ex = new Date(rec.expiry);
                return { html:
                    '<div style="flex:1;min-width:0;">' +
                        '<div style="font-weight:600;color:#333;">' + _dlmapEscape(rec.district || rec.caption || 'Map') + '</div>' +
                        '<div style="font-size:11px;color:#757575;">' + dt.toLocaleDateString() + ' • ' + _dlmapEscape(rec.caption || '') + '</div>' +
                        '<div style="font-size:11px;color:#2E7D32;">Free re-download till ' + ex.toLocaleDateString() + '</div>' +
                    '</div>' +
                    '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">' +
                        '<button data-dlmap-regen="' + rec.ts + '" style="padding:6px 10px;border:1px solid #2E7D32;border-radius:6px;background:#fff;color:#2E7D32;font-size:12px;cursor:pointer;font-family:inherit;">Get</button>' +
                        '<button data-dlmap-del="' + rec.ts + '" style="padding:6px 8px;border:none;background:none;color:#999;font-size:13px;cursor:pointer;">&#10005;</button>' +
                    '</div>' };
            });
            if (typeof window.makeExpandableGroup === 'function') {
                box.appendChild(window.makeExpandableGroup('Downloaded Maps', '#00838F', items.length, items));
            }
        }
        // Re-render a paid download from its stored parameters. No charge and no new
        // history record — the user already paid for these coordinates. Layer toggles
        // and entitlements are TODAY's: the entitlement clamp in _dlmapEnumerateJobs
        // re-fetches each sheet at whatever the user is entitled to now, so a pass that
        // lapsed since the purchase degrades the sheet to free detail instead of the
        // white holes this path used to hand back (it replayed the stored gz blindly).
        async function _dlmapRegenerate(rec) {
            if (_dlmapSession && _dlmapSession.running) return;
            // Same rule as the Pay button: no download of any kind without a signed-in
            // account, and only that account's own rows (the list is filtered too; this
            // guards a stale list rendered before a sign-out).
            var me = _dlmapAccountKey();
            if (!me || (rec.owner && rec.owner !== me)) {
                _dlmapToast('Sign in to download this map');
                document.getElementById('auth-dialog-overlay').classList.add('open');
                return;
            }
            if (rec.pid && !hasPurchase(rec.pid)) {          // pass lapsed since the purchase
                _dlmapToast('Your plan for this region has ended — re-rendering at free detail');
            }
            if (!cfCookiesReady) {
                _dlmapToast('Connecting to tile server…');
                if (!(await fetchCloudFrontCookies())) { _dlmapToast('Tile server not ready — try again'); return; }
            }
            var closeBtn = document.getElementById('settings-panel-close');
            if (closeBtn) closeBtn.click();
            // A server-seeded entry carries the capture point but not always the framing:
            // hCss/gz are only recorded from build 137, so every download bought before it
            // arrives here with neither. Fall back to what the original render would have
            // used — the current map height, and the budgeted fetch zoom — rather than
            // refusing to rebuild. Resolved BEFORE a session is opened so an early return
            // cannot strand _dlmapSession in the running state.
            var rGeo = rec.geo, rGz = rec.gz;
            if (!rGeo.hCss) {
                rGeo = { cz: rGeo.cz, hCss: document.getElementById('map').clientHeight,
                         lat: rGeo.lat, lng: rGeo.lng };
            }
            if (!rGz) {
                rGz = _dlmapResolveGz(rGeo);
                if (!rGz) { _dlmapToast('Could not rebuild this map — try from the map instead'); return; }
            }
            var ctrl = new AbortController();
            _dlmapSession = { running: true, abortCtrl: ctrl, phase: 'regen' };
            try {
                var res = await _dlmapRender(rGeo, rGz, ctrl, 'Regenerating map');
                if (!res) { _dlmapSession = null; return; }
                if (res.empty) { _dlmapToast('Nothing to render — check layer toggles'); _dlmapSession = null; return; }
                var tmpl = await _dlmapLoadTemplate(rec.tmpl || 'template.jpg');
                _dlmapSession = { running: false, phase: 'final', regen: true, geo: rGeo, gz: rGz,
                                  stitch: res.stitch, rect: res.rect, tmpl: tmpl, tmplName: rec.tmpl,
                                  districtName: rec.district || '', missing: res.missing,
                                  caption: rec.caption, pendingDownload: true };
                _dlmapShowDialog();
                try { mmAnalytics.event('download_map_regen', {}); } catch (e) {}
            } catch (e) {
                if (!ctrl.signal.aborted) _dlmapToast('Could not create map — try again');
                _dlmapSession = null;
            }
        }

        // Re-composite on caption edit — cheap, the stitch canvas is already built.
        // ONE JPEG encode backs the preview <img>, the download anchor, and Share.
        function _dlmapRenderPreview(onReady) {
            var s = _dlmapSession;
            if (!s || !s.stitch) return;
            // Compose + JPEG-encode of the full sheet takes a moment — mask the image
            // with a processing note until the fresh blob lands (covers caption edits
            // while the dialog is already open).
            var procNote = document.getElementById('dlmap-img-processing');
            procNote.style.display = 'flex';
            var caption = document.getElementById('dlmap-caption').value.trim() || DLMAP_DEFAULT_CAPTION;
            s.caption = caption;
            // How many annotations are about to be baked into this sheet. Mirrors the
            // exact guard _dlmapComposeFinal uses (`window.mmAnnotations && geo`), so
            // the number reported is what actually got DRAWN, not what happens to be
            // sitting in the annotation store. This is the only signal that says
            // whether the Annotate tool contributed to a sale — Annotate has no export
            // of its own, so its artwork reaches a user only through this download.
            try {
                s.annotations = (s.geo && window.mmAnnotations
                    && typeof window.mmAnnotations.count === 'function')
                    ? window.mmAnnotations.count() : 0;
            } catch (e) { s.annotations = 0; }
            s.finalCanvas = _dlmapComposeFinal(s.tmpl, s.stitch, s.rect, caption, s.geo);
            s.finalCanvas.toBlob(function(blob) {
                procNote.style.display = 'none';
                if (!blob || _dlmapSession !== s) {
                    // No blob = the JPEG encode failed (typically memory on a very large
                    // sheet) and the customer gets nothing despite having paid. A session
                    // swap just means they moved on — not a delivery failure.
                    if (!blob && s.pendingDownload) _dlmapReportOutcome(s, 'failed', 'image encode failed');
                    document.getElementById('dlmap-progress-overlay').classList.remove('open');
                    return;
                }
                if (s.previewUrl) { try { URL.revokeObjectURL(s.previewUrl); } catch (e) {} }
                s.blob = blob;
                s.previewUrl = URL.createObjectURL(blob);
                document.getElementById('dlmap-preview-img').src = s.previewUrl;
                if (s.pendingDownload) {          // finalize/regenerate: fire the file save now
                    s.pendingDownload = false;
                    var a = document.createElement('a');
                    a.href = s.previewUrl;
                    a.download = _dlmapFileName();
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    _dlmapFlashSaved();
                    _dlmapToast('Saved to your Downloads folder');
                    if (!s.regen) _dlmapHistoryAdd(s);
                    // The file is now on the customer's disk — this is the only point in
                    // the flow where "delivered" is actually true.
                    _dlmapReportOutcome(s, 'delivered', '');
                    try { mmAnalytics.event('download_map_saved', { missing: s.missing || 0 }); } catch (e) {}
                }
                if (typeof onReady === 'function') onReady();
            }, 'image/jpeg', 1.0);
        }

        function _dlmapFileName() {
            var d = new Date();
            function p(n) { return String(n).padStart(2, '0'); }
            return 'MapMagician_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_'
                 + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.jpg';
        }

        function _dlmapCloseDialog() {
            // Also fired by the Back button via data-dismiss -> #dlmap-cancel-btn.click()
            document.getElementById('dlmap-preview-overlay').classList.remove('open');
            var s = _dlmapSession;
            _dlmapSession = null;
            if (_dlmapLoupeHide) _dlmapLoupeHide();
            document.getElementById('dlmap-sample-hint').style.display = 'none';
            if (s) {
                if (s.sampleCtrl) { try { s.sampleCtrl.abort(); } catch (e) {} }
                var url = s.previewUrl;
                if (url) setTimeout(function() { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
                s.stitch = null; s.finalCanvas = null; s.blob = null; s.tmpl = null;   // free the big canvases
                s.sample = null;
            }
            document.getElementById('dlmap-preview-img').removeAttribute('src');
        }
        // ==================== end Download Map ====================

        function loadTileOverlay(layerDef, layerType, overlayMap) {
            try {
                const cacheKey = `${layerType}_${layerDef.id}`;
                if (tileCache.has(cacheKey)) {
                    const cachedOverlay = tileCache.get(cacheKey);

                    // Re-add cached overlay to map (browser HTTP cache avoids re-downloading tiles)
                    cachedOverlay.setOpacity(currentOpacity);
                    // 🛑 Guard against pushing the SAME overlay twice. unloadTileOverlay
                    // removes by indexOf(), which only ever finds the FIRST occurrence — so a
                    // duplicate is permanently unremovable and keeps painting tiles forever.
                    // The gap this closes: a mid-session publish fires the dataVersions
                    // listener -> refetch() -> fetchDPLayerData assigns a fresh dpTileStatus
                    // of all-false while dpOverlays still holds live overlays. The unload
                    // branch in applyTileDecisions needs tileStatus[i] true, so nothing
                    // unloads, and every visible overlay gets pushed a second time.
                    const liveOverlays = map.overlayMapTypes.getArray();
                    if (liveOverlays.indexOf(cachedOverlay) === -1) {
                        map.overlayMapTypes.push(cachedOverlay);
                    }
                    overlayMap.set(layerDef.id, cachedOverlay);

                    return cachedOverlay;
                }
                
                // Canvas-rendered tiles: tiles paint to <canvas> via off-DOM Image.
                // Defeats Ctrl+S / File->Save As scraping (no <img src> in DOM to harvest,
                // canvas pixels are runtime-only). Browser auto-sends signed cookies.
                const customMapType = new CanvasMapType(layerDef, layerType, currentOpacity);

                // Set the zIndex
                customMapType.zIndex = layerDef.zIndex || 0;
                
                // Add to map
                map.overlayMapTypes.push(customMapType);
                
                // Store reference
                overlayMap.set(layerDef.id, customMapType);
                
                // Add to cache
                tileCache.set(cacheKey, customMapType);
                
                return customMapType;
            } catch (error) {
                console.error(`Error creating tile overlay for ${layerType} layer ${layerDef.id}:`, error);
                return null;
            }
        }

        function unloadTileOverlay(layerId, overlayMap) {
            const overlay = overlayMap.get(layerId);
            if (!overlay) return;

            // Actually remove from map -- this cancels in-flight HTTP tile requests
            // (frees bandwidth for new tiles at the current zoom level)
            const allOverlays = map.overlayMapTypes.getArray();
            const idx = allOverlays.indexOf(overlay);
            if (idx !== -1) map.overlayMapTypes.removeAt(idx);

            // Keep in overlayMap for tracking, keep in tileCache for fast re-add
            overlayMap.delete(layerId);
        }

        function updateStatus(message) {
            const statusElement = document.getElementById('status-indicator');
            if (statusElement) {
                statusElement.textContent = message;
                clearTimeout(window.statusTimeout);
                window.statusTimeout = setTimeout(() => {
                    if (statusElement.textContent === message) {
                        statusElement.textContent = 'Ready';
                    }
                }, 2000);
            }
        }

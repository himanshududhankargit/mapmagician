/**
 * Build dpplans-seo/data/regions.json from:
 *   - Firebase RTDB `menuGIS` (fetched live at build time — public read; no auth needed)
 *   - ../data/database/d1.bin (Maharashtra DP tile metadata, JSON — sibling in mapmagician-main)
 *   - ../data/database/d3.bin (legacy DP tile metadata, JSON)
 *
 * Output: data/regions.json — the single source of truth for static-site generation.
 * Run with `npm run build:regions`. Build fails loudly if RTDB is unreachable —
 * Cloudflare Pages keeps the previous successful deploy live, so dpplans.com stays up.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
// dpplans-seo lives inside mapmagician-main, so d1/d3 are one level up.
const MM_ROOT = path.resolve(ROOT, '..');
const MENU_GIS_URL = 'https://sodium-hour-256110.firebaseio.com/menuGIS.json';
const D1_PATH = path.join(MM_ROOT, 'data', 'database', 'd1.bin');
const D3_PATH = path.join(MM_ROOT, 'data', 'database', 'd3.bin');
const OUT_PATH = path.join(ROOT, 'data', 'regions.json');

const ICON_BASE = 'https://tiles.mapmagician.in/dpplans/0imagesGIS/';
// Brand-consistent canonical: keep users on dpplans.com. We use the explicit `.html`
// suffix so local static servers (python -m http.server) resolve the file correctly.
// Cloudflare Pages serves /maps.html identically whether requested with or without the
// extension, so production behavior is unchanged.
const MAPS_CANONICAL = 'https://dpplans.com/maps.html';

// menuGIS `state` is occasionally a label rather than a real state (e.g. Hyderabad's
// row carries "Hyderabad HMDA Periphery (Draft)"). That string surfaces as a state
// heading on /home/ and in breadcrumbs, which reads as junk and weakens the page.
// Normalize known offenders to the actual state so grouping + crumbs are clean.
const STATE_ALIASES = {
  'hyderabad hmda periphery (draft)': 'Telangana',
  'hyderabad hmda periphery': 'Telangana',
};
function normalizeState(raw) {
  const s = String(raw || '').trim();
  return STATE_ALIASES[s.toLowerCase()] || s;
}

// Public-facing region name overrides. menuGIS stores the in-app menu label
// (e.g. "Beed Region"), but the SEO page should target the bare search term
// ("Beed") for the H1, slug, title and FAQ prose. Keyed on the lowercased,
// parenthetical-stripped name; applied inside cleanDisplayName.
const DISPLAY_NAME_ALIASES = {
  'beed region': 'Beed',
  // menuGIS renamed Nanded's row "Nanded Waghala Municipal Corporation" -> "Nanded Region" (2026-12-17); the
  // owner wants the site page called "Nanded District Plans": that is its pageTitle (region-content.ts); the
  // short name stays "Nanded" because sub-pages say "<short> district". Slug nanded-dp-plan; the two earlier
  // URLs 301 here (postbuild-copy.js RENAMED_REGIONS).
  'nanded region': 'Nanded',
};

// Canonical overrides for specific messy sub-location names whose raw villagesJSON value
// would otherwise produce a long/misspelled display name + URL slug (e.g. composite
// "A/B, Tal: X" municipal-corporation rows). Matched against the raw name; `name` sets
// BOTH the display name and the slug. Keep this list tiny and specific.
//
// `slug` (optional) PINS the URL independently of `name`. Use it when menuGIS RENAMES a
// row that already has a curated, indexed page: the slug is derived from the row name, so
// a rename silently moves the URL and the old one 404s while its curated entry in
// sublocation-content.ts goes orphan (noindex + dropped from the sitemap). Pinning keeps
// the indexed URL and its link equity while the visible H1/title still follow `name`.
// A pinned row still consumes its NATURAL slug's dedupe counter, so sibling rows keep the
// -2/-3 suffixes they already have indexed.
const LOCATION_ALIASES = [
  // --- PMC 9 merged villages, Draft DP 2026 (menuGIS rows "<Village> (Draft DP 2026 - 9
  // merged villages)", appended AFTER the existing Pune rows on 2026-11-09) ---
  // Without these the bracket is stripped and each row becomes a second "Lohegaon" /
  // "Dhayari" … page at a -2 URL. The name sets the H1 and the slug
  // (/pune-dp-plan/lohegaon-draft-dp-2026/ etc.). Anchored on the bracket so the existing
  // bare "Lohegaon", "Dhayari", "Shivane" … rows are never matched.
  { test: /^lohegaon\s*\(draft dp 2026/i, name: 'Lohegaon Draft DP 2026' },
  { test: /^undri\s*\(draft dp 2026/i, name: 'Undri Draft DP 2026' },
  { test: /^shivane\s*\(draft dp 2026/i, name: 'Shivane Draft DP 2026' },
  { test: /^uttamnagar\s*\(draft dp 2026/i, name: 'Uttamnagar Draft DP 2026' },
  { test: /^dhayari\s*\(draft dp 2026/i, name: 'Dhayari Draft DP 2026' },
  { test: /^ambegaon bk\s*\(draft dp 2026/i, name: 'Ambegaon Bk Draft DP 2026' },
  { test: /^ambegaon kh\s*\(draft dp 2026/i, name: 'Ambegaon Kh Draft DP 2026' },
  { test: /^mundhwa keshav nagar\s*\(draft dp 2026/i, name: 'Mundhwa (Keshav Nagar) Draft DP 2026' },
  { test: /^hadapsar sade satra nali\s*\(draft dp 2026/i, name: 'Hadapsar (Sade Satra Nali) Draft DP 2026' },
  { test: /kalyan.*dombi.*muncipal/i, name: 'Kalyan-Dombivli' },
  { test: /buvanagiri|bhuvanagiri|bhongir/i, name: 'Bhongir' },
  { test: /medchal/i, name: 'Medchal' },
  { test: /jejuri/i, name: 'Jejuri' },
  { test: /koradi/i, name: 'Koradi' },
  { test: /kasba badnera/i, name: 'Badnera' },
  { test: /kasbe ghodbandar/i, name: 'Ghodbunder' },
  // Pune (PMC) localities whose raw menuGIS rows carry a "Tal: Haveli" suffix — collapse to
  // the bare locality so the URL/H1 is "/pune-dp-plan/kharadi/" not "…/kharadi-tal-haveli/".
  // These are curated, high-search SEO pages (see sublocation-content.ts).
  { test: /^kharadi\b/i, name: 'Kharadi' },
  { test: /^katraj\b/i, name: 'Katraj' },
  // --- Pinned slugs: menuGIS renamed these rows, all three had curated indexed pages ---
  // "Ahmednagar City (part)" -> "Ahilyanagar Municipal Corporation 2026" (2026 DP upload).
  // Keep /ahmednagar-dp-plan/ahmednagar-city/ and surface the new district name in the H1.
  { test: /^ahilyanagar municipal corporation/i, name: 'Ahilyanagar (Ahmednagar) City', slug: 'ahmednagar-city' },
  // "Paithan" -> "Paithan Tal : Aurangabad". Matched narrowly: were the row ever renamed
  // back to a bare "Paithan" it would slug to `paithan` on its own anyway.
  { test: /^paithan\s+tal\b/i, name: 'Paithan', slug: 'paithan' },
  // The bare "Umarga" row was dropped; the M Cl row is the same town.
  { test: /^umarga\s*\(m\s*cl\)/i, name: 'Umarga', slug: 'umarga' },
  // New in the 2026 Ahilyanagar upload — alias only to keep the URL short (no page yet).
  { test: /^jamkhed\b/i, name: 'Jamkhed' },
  // "Jalgaon" -> "Jalgaon City Municipal Corporation (Draft 2026)" (Draft DP 2026 upload,
  // 2026-12-17). Keep /jalgaon-region-dp-plan/jalgaon/ (indexed, curated entry).
  { test: /^jalgaon city municipal corporation/i, name: 'Jalgaon City', slug: 'jalgaon' },
  // Sangli, renamed in menuGIS ~2026-10-20 when the town DPs were re-uploaded: "Miraj" ->
  // "Miraj (Sangli-Miraj-Kupwad Municipal Corporation), Sangli", "Jath" -> "Jath Municipal
  // Council, Sangli", etc. The six curated pages (miraj, jath, ashta, islampur, tasgaon,
  // vita) 404'd for two months (GSC 2026-12-17). Anchored on the full new wording so the
  // village rows "Jat, Tal: Jath", "Miraj, Tal: Miraj", "Uran Islampur Muncipal corporation,
  // Tal: Walwa" … never match.
  { test: /^miraj\s*\(sangli-miraj-kupwad municipal corporation\)/i, name: 'Miraj', slug: 'miraj' },
  { test: /^kupwad\s*\(sangli-miraj-kupwad municipal corporation\)/i, name: 'Kupwad', slug: 'kupwad' },
  { test: /^jath municipal council\b/i, name: 'Jath Municipal Council', slug: 'jath' },
  { test: /^ashta municipal council\b/i, name: 'Ashta Municipal Council', slug: 'ashta' },
  { test: /^uran islampur municipal council\b/i, name: 'Uran Islampur Municipal Council', slug: 'islampur' },
  { test: /^tasgaon municipal council\b/i, name: 'Tasgaon Municipal Council', slug: 'tasgaon' },
  { test: /^vita municipal council\b/i, name: 'Vita Municipal Council', slug: 'vita' },
];
function locationAlias(rawName) {
  const s = String(rawName || '');
  for (const a of LOCATION_ALIASES) if (a.test.test(s)) return a;
  return null;
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

async function fetchMenuGIS() {
  const r = await fetch(MENU_GIS_URL);
  if (!r.ok) throw new Error(`menuGIS fetch failed: ${r.status} ${r.statusText}`);
  const data = await r.json();
  if (!data || typeof data !== 'object') throw new Error('menuGIS fetch returned non-object');
  return data;
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Strip parentheticals and dates from menu names.
// "Pune (Updated 16/10/2025)" -> "Pune"
// "Ahmednagar / Ahilyanagar (Part) (new maps)" -> "Ahmednagar / Ahilyanagar"
// "Solapur (Update 31-01-2026)" -> "Solapur"
function cleanDisplayName(raw) {
  const cleaned = String(raw || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return DISPLAY_NAME_ALIASES[cleaned.toLowerCase()] || cleaned;
}

// Pick a single short city name suitable for slug + H1 short form.
// "Ahmednagar / Ahilyanagar" -> "Ahmednagar"
// "Pune–Mumbai – MSRDC Corridor" -> "Pune-Mumbai MSRDC"
function shortCityName(cleaned) {
  let s = cleaned.split(/[/]/)[0].trim();
  s = s.replace(/–|—/g, '-');
  return s;
}

// Slug pattern: <short>-dp-plan unless name already mentions "MSRDC", "NAINA",
// "PMRDA" (corridors / regional plans get -plan or -region suffix).
function buildSlug(cleaned) {
  const lower = cleaned.toLowerCase();
  const base = slugify(shortCityName(cleaned));
  if (!base) return '';
  if (lower.includes('msrdc') || lower.includes('corridor')) {
    const trimmed = base.replace(/-?(msrdc|corridor)/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return `${trimmed || base}-msrdc-corridor`;
  }
  if (lower.includes('naina')) return 'naina-development-plan';
  if (lower.includes('pmrda')) return 'pmrda-development-plan';
  if (lower.includes('regional plan')) return `${base}-regional-plan`;
  return `${base}-dp-plan`;
}

// Some villagesJSON rows aren't real places — they're polygon/classification labels
// ("Reserved Forest", "Tank Water Limit", "Sea Sand, Mud & Rocks"), placeholder tokens
// ("GAP", "URBAN", "null"), or blank. They must never become (even noindex) pages.
const NON_PLACE_EXACT = new Set([
  'null', 'undefined', 'gap', 'urban', 'top', 'cantonment', 'core area', 'hyderabad core area',
]);
const NON_PLACE_CONTAINS = ['reserved forest', 'protected forest', 'tank water limit', 'sea sand'];
function isNonPlace(rawName) {
  // Normalize exactly like the display name (strips "/", ", Tal: X", parens, brackets),
  // so labels like "GAP, Tal: Haveli" or "null, Tal: Pen" are caught. cleanLocationDisplayName
  // is a hoisted function declaration, so calling it here (before its definition) is fine.
  const clean = cleanLocationDisplayName(rawName).toLowerCase();
  if (!clean) return true;
  if (NON_PLACE_EXACT.has(clean)) return true;
  return NON_PLACE_CONTAINS.some(s => clean.includes(s));
}

// Parse "Name = lat, lng" lines from villagesJSON.
function parseVillages(blob) {
  if (!blob) return [];
  const out = [];
  for (const raw of String(blob).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || !line.includes('=')) continue;
    const [namePart, coordPart] = line.split('=');
    if (!coordPart) continue;
    const m = coordPart.trim().match(/(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)/);
    if (!m) continue;
    const lat = parseFloat(m[1]);
    const lng = parseFloat(m[3]);
    if (!isFinite(lat) || !isFinite(lng)) continue;
    const name = namePart.trim();
    if (isNonPlace(name)) continue;   // drop null/blank/junk-label rows
    out.push({ name, lat, lng });
  }
  return out;
}

// Source village names have noisy suffixes — drafts dates, ward classifiers, tehsil
// pointers, composite "A/B" forms. Strip them for the user-facing title/H1; the slug
// still keeps the longer form so disambiguation survives.
//   "Pandharpur (Draft 2025)"                              -> "Pandharpur"
//   "Akkalkot (Rural), Tal: Akkalkot"                      -> "Akkalkot"
//   "Chandrapur (MCI)/Deoli Gowindpur tukum (Chandrapur)"  -> "Chandrapur"
function cleanLocationDisplayName(raw) {
  let s = String(raw || '');
  s = s.split('/')[0];
  s = s.split(/,\s*Tal[:.]/i)[0];
  s = s.replace(/\([^)]*\)/g, '');     // balanced parentheticals
  s = s.replace(/[()\[\]{}]/g, '');    // residual stray brackets so titles read clean
  s = s.replace(/\s+/g, ' ').trim();
  return s || String(raw || '').trim();
}

// Sub-location slug: strip parens, slugify, dedupe within the region with -2/-3 suffix.
// Skip villages whose slug would equal the region's shortName slug — those would just
// duplicate the parent district page (e.g. Bengaluru region has only 1 village "Bengaluru").
function attachVillageSlugs(region) {
  const regionShortSlug = slugify(region.shortName);
  const seen = new Map(); // baseSlug -> count
  const taken = new Set(); // every slug already emitted in this region
  for (const v of region.villages) {
    const alias = locationAlias(v.name);
    v.displayName = (alias && alias.name) || cleanLocationDisplayName(v.name);
    // A pinned alias (one carrying `slug`) must NOT change the natural slug the row would
    // otherwise get — that natural slug is what drives the dedupe counter, and shifting it
    // would renumber the row's siblings and 404 their URLs too.
    const natural = String(v.name).replace(/\([^)]*\)/g, '').trim() || v.name;
    const cleaned = alias && !alias.slug ? alias.name : natural;
    const base = slugify(cleaned);
    if (!base) { v.slug = ''; v.skipPage = true; continue; }
    if (base === regionShortSlug) { v.slug = base; v.skipPage = true; continue; }
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    const naturalSlug = count === 1 ? base : `${base}-${count}`;
    // A pinned slug is only honoured while it is still free, and the natural slug is then
    // re-checked too: either can collide if menuGIS grows a row that claims the other's
    // name. Two villages sharing a slug is a duplicate generateStaticParams entry, which
    // breaks the build, so the loser falls through to the next free -N suffix.
    const pinned = alias && alias.slug;
    let slug = pinned && !taken.has(pinned) ? pinned : naturalSlug;
    for (let n = count; taken.has(slug); n++) slug = `${base}-${n + 1}`;
    v.slug = slug;
    taken.add(slug);
    v.skipPage = false;
  }
}

// Compass bearing helper for templated sub-location prose ("about 38 km north-east of …").
function bearingLabel(from, to) {
  const toRad = x => x * Math.PI / 180;
  const toDeg = x => x * 180 / Math.PI;
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(toRad(to.lat));
  const x = Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat)) -
            Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(dLng);
  const brng = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return dirs[Math.round(brng / 45) % 8];
}

// KML in d1/d3 entries is a single string of "lng,lat,alt lng,lat,alt ..." pairs.
// Compute centroid (mean lat/lng) and bbox from all polygons sharing a productPurchaseID.
function aggregateKml(rawTiles) {
  const byPid = new Map(); // pid -> { sumLat, sumLng, count, west, east, south, north, minZ, maxZ }
  for (const key of Object.keys(rawTiles)) {
    const t = rawTiles[key];
    const pid = (t.productPurchaseID || '').toLowerCase();
    if (!pid) continue;
    if (!t.kml) continue;
    let bucket = byPid.get(pid);
    if (!bucket) {
      bucket = { sumLat: 0, sumLng: 0, count: 0, west: 180, east: -180, south: 90, north: -90, minZ: 99, maxZ: 0 };
      byPid.set(pid, bucket);
    }
    const minZ = parseInt(t.MinZoom, 10);
    const maxZ = parseInt(t.MaxZoom, 10);
    if (isFinite(minZ)) bucket.minZ = Math.min(bucket.minZ, minZ);
    if (isFinite(maxZ)) bucket.maxZ = Math.max(bucket.maxZ, maxZ);
    for (const triplet of t.kml.split(/\s+/)) {
      const parts = triplet.split(',');
      if (parts.length < 2) continue;
      const lng = parseFloat(parts[0]);
      const lat = parseFloat(parts[1]);
      if (!isFinite(lat) || !isFinite(lng)) continue;
      bucket.sumLat += lat;
      bucket.sumLng += lng;
      bucket.count++;
      if (lng < bucket.west) bucket.west = lng;
      if (lng > bucket.east) bucket.east = lng;
      if (lat < bucket.south) bucket.south = lat;
      if (lat > bucket.north) bucket.north = lat;
    }
  }
  const result = {};
  for (const [pid, b] of byPid) {
    if (!b.count) continue;
    result[pid] = {
      lat: +(b.sumLat / b.count).toFixed(6),
      lng: +(b.sumLng / b.count).toFixed(6),
      bbox: [b.west, b.south, b.east, b.north].map(v => +v.toFixed(6)),
      // Initial sentinel values (99 / 0) mean the source rows had blank zoom fields.
      minZoom: b.minZ < 99 ? b.minZ : null,
      maxZoom: b.maxZ > 0 ? b.maxZ : null,
    };
  }
  return result;
}

function haversineKm(a, b) {
  const R = 6371;
  const toRad = x => x * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function pickZoom(maxZoom) {
  if (!maxZoom) return 12;
  if (maxZoom >= 18) return 13;
  if (maxZoom >= 16) return 12;
  return 11;
}

// Always open the map at the FIRST sub-location at zoom 13 — that's almost always the
// region's city core (e.g. "Ahmednagar City (part)" for Ahmednagar, "Pune" for Pune).
// maps.html line 3257 sets MAX_FREE_ZOOM=14 and the paywall fires at `z >= MAX_FREE_ZOOM`,
// so zoom 13 stays strictly below the threshold — a click never triggers the paywall.
// Fall back to the polygon centroid only when the region has no sub-locations indexed.
function pickFocalPoint(shortName, villages, centroid) {
  if (villages && villages.length > 0) {
    const v = villages[0];
    return { lat: v.lat, lng: v.lng, source: 'village:' + v.name, zoom: 13 };
  }
  if (centroid) {
    return { lat: centroid.lat, lng: centroid.lng, source: 'centroid', zoom: 13 };
  }
  return null;
}

function buildFullMapUrl(focal) {
  if (!focal) return MAPS_CANONICAL;
  return `${MAPS_CANONICAL}?lat=${focal.lat}&lng=${focal.lng}&zoom=${focal.zoom}`;
}

// `embed=1` strips chrome (search, toolbar, FABs, disclaimer, sign-in) — see maps.html
// lines 829-839 (`body.embed-mode` rules) and 1764-1765 (disclaimer skip).
function buildEmbedUrl(focal) {
  if (!focal) return `${MAPS_CANONICAL}?embed=1`;
  return `${MAPS_CANONICAL}?lat=${focal.lat}&lng=${focal.lng}&zoom=${focal.zoom}&embed=1`;
}

function buildFaqs(region) {
  const city = region.shortName;
  const stateName = region.state;
  const isDraft = /draft/i.test(region.rawDistrictName);
  const villagesCount = region.villages.length;
  const items = [
    {
      q: `Where can I view the ${city} Development Plan online?`,
      a: `You can view the ${region.displayName} DP map on Map Magician’s interactive viewer. The plan is overlaid on satellite imagery so you can identify zones, reservations and road lines for any plot in ${city}${stateName ? `, ${stateName}` : ''}.`,
    },
    {
      q: `Is the ${city} DP map official?`,
      a: region.sourceLink
        ? `The published Development Plan referenced here mirrors the source documents from ${stateName ? stateName + ' ' : ''}Town Planning. The official PDFs are linked from the source: ${region.sourceLink}`
        : `The Development Plan referenced here mirrors the latest publication from the local planning authority for ${city}.`,
    },
    {
      q: `Can I see specific villages or sectors inside ${city}?`,
      a: villagesCount === 1
        ? `Yes — ${region.villages[0].name} is indexed inside ${city} and can be opened directly from the search bar on the map. Zoom in from there to inspect any locality or survey number the plan covers.`
        : villagesCount > 0
        ? `Yes — ${villagesCount} sub-locations are indexed inside ${city}, including ${region.villages.slice(0, 4).map(v => v.name).join(', ')} and more. Each can be opened directly from the search bar on the map.`
        : `Yes — zoom into the ${city} region on the map to inspect any locality, sector or survey number covered by the Development Plan.`,
    },
    {
      q: `Is access free?`,
      a: `Browsing the ${city} region is free up to zoom level 14. High-detail (zoom 15–${region.centroid && region.centroid.maxZoom ? region.centroid.maxZoom : 18}) imagery is unlocked with a 7-day access pass. ${isDraft ? 'Note: this plan is currently a draft publication.' : ''}`.trim(),
    },
    {
      q: `What devices does the ${city} DP viewer work on?`,
      a: `The viewer runs in any modern browser — desktop, tablet, or mobile. There is also a native Android app.`,
    },
  ];
  return items;
}

function buildFeatures(region) {
  const city = region.shortName;
  return [
    `Interactive zoom and pan over the entire ${city} Development Plan area`,
    `Satellite + DP overlay so plot boundaries align with on-ground features`,
    `Search by survey number, village or landmark inside ${city}`,
    `Measure distances and areas directly on the ${city} map`,
    `Mobile-friendly — view ${city} DP zones on the go`,
    region.villages.length > 0
      ? `${region.villages.length} indexed sub-location${region.villages.length === 1 ? '' : 's'} inside ${city}`
      : `Latest published ${city} DP boundaries`,
  ];
}

async function main() {
  const menu = await fetchMenuGIS();
  console.log(`fetched menuGIS from RTDB: ${Object.keys(menu).length} entries`);
  const d1 = readJson(D1_PATH);
  const d3 = readJson(D3_PATH);
  const centroids = { ...aggregateKml(d1), ...aggregateKml(d3) };

  const regions = [];
  for (const key of Object.keys(menu)) {
    const row = menu[key];
    if (!row || !row.productPurchaseID) continue;

    const cleaned = cleanDisplayName(row.district || row.state);
    if (!cleaned) continue;
    const shortName = shortCityName(cleaned);
    const slug = buildSlug(cleaned);
    if (!slug) continue;

    const pid = String(row.productPurchaseID).toLowerCase();
    const centroid = centroids[pid] || centroids[pid.replace(/gst$/, '')] || null;

    regions.push({
      slug,
      productPurchaseID: row.productPurchaseID,
      menuKey: key,
      displayName: cleaned,
      rawDistrictName: row.district || '',
      shortName,
      state: normalizeState(row.state),
      iconUrl: row.iconVillage ? `${ICON_BASE}${row.iconVillage}.png` : (row.iconState ? `${ICON_BASE}${row.iconState}.png` : null),
      stateIconUrl: row.iconState ? `${ICON_BASE}${row.iconState}.png` : null,
      centroid: centroid ? { lat: centroid.lat, lng: centroid.lng, minZoom: centroid.minZoom, maxZoom: centroid.maxZoom } : null,
      bbox: centroid ? centroid.bbox : null,
      villages: parseVillages(row.villagesJSON),
      sourceLink: row.links || '',
      price: row.price || '',
      // focal: the actual point we open the map at — prefer the village named after the
      // region (e.g. "Ahmednagar City (part)" for Ahmednagar) over the polygon centroid.
      focal: null,
      fullMapUrl: '',
      embedUrl: '',
    });
  }

  // Compute nearby regions (up to 5) within the same state.
  for (const r of regions) {
    if (!r.centroid) { r.nearby = []; continue; }
    const ranked = regions
      .filter(x => x.slug !== r.slug && x.state === r.state && x.centroid)
      .map(x => ({ slug: x.slug, displayName: x.displayName, shortName: x.shortName, distanceKm: +haversineKm(r.centroid, x.centroid).toFixed(1) }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 5);
    r.nearby = ranked;
  }

  // Resolve the focal point per region (village named after region > polygon centroid)
  // and rebuild the embed/full URLs from it.
  for (const r of regions) {
    r.focal = pickFocalPoint(r.shortName, r.villages, r.centroid);
    r.fullMapUrl = buildFullMapUrl(r.focal);
    r.embedUrl = buildEmbedUrl(r.focal);
  }

  // Sub-location slugs + distance/bearing from the region's district HQ.
  // Used by the nested /<region>/<loc>/ static pages.
  for (const r of regions) {
    attachVillageSlugs(r);
    if (r.centroid) {
      for (const v of r.villages) {
        v.distanceFromHqKm = +haversineKm({ lat: v.lat, lng: v.lng }, r.centroid).toFixed(1);
        v.bearingFromHq = bearingLabel(r.centroid, v);
      }
    }
  }

  // Attach prebuilt content blocks last, so they can reference final fields.
  for (const r of regions) {
    r.faqs = buildFaqs(r);
    r.features = buildFeatures(r);
  }

  // Stable sort: state, then displayName.
  regions.sort((a, b) => (a.state || '').localeCompare(b.state || '') || a.displayName.localeCompare(b.displayName));

  // Detect duplicate region slugs, fail loudly so we never ship two pages on the same URL.
  const seen = new Map();
  for (const r of regions) {
    if (seen.has(r.slug)) {
      throw new Error(`Duplicate slug "${r.slug}": ${seen.get(r.slug)} vs ${r.menuKey}`);
    }
    seen.set(r.slug, r.menuKey);
  }

  // Same guard for (region, loc) sub-location pairs — also fail loudly.
  const seenPair = new Map();
  let subLocationCount = 0;
  for (const r of regions) {
    for (const v of r.villages) {
      if (!v.slug || v.skipPage) continue;
      const key = `${r.slug}/${v.slug}`;
      if (seenPair.has(key)) {
        throw new Error(`Duplicate sub-location slug "${key}": ${seenPair.get(key)} vs ${v.name}`);
      }
      seenPair.set(key, v.name);
      subLocationCount++;
    }
  }
  console.log(`indexed ${subLocationCount} sub-location pages across ${regions.length} regions`);

  // Compare against the committed regions.json (ignoring generatedAt) so unchanged data
  // doesn't cause a no-op file rewrite — keeps Cloudflare deploys idempotent and makes
  // a true content change easy to spot in logs.
  const newPayload = { count: regions.length, regions };
  const newCanonical = JSON.stringify(newPayload);
  let unchanged = false;
  if (fs.existsSync(OUT_PATH)) {
    try {
      const prev = readJson(OUT_PATH);
      const prevCanonical = JSON.stringify({ count: prev.count, regions: prev.regions });
      unchanged = prevCanonical === newCanonical;
    } catch (e) {
      console.warn('could not read existing regions.json, will rewrite:', e.message);
    }
  }

  if (unchanged) {
    console.log(`regions unchanged (${regions.length} entries) — skipping write to ${path.relative(ROOT, OUT_PATH)}`);
    return;
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), ...newPayload }, null, 2));
  console.log(`wrote ${regions.length} regions to ${path.relative(ROOT, OUT_PATH)}`);
  console.log('sample slugs:', regions.slice(0, 8).map(r => r.slug).join(', '));
}

main().catch(err => {
  console.error('build-regions failed:', err);
  process.exit(1);
});

/**
 * Real <lastmod> dates for out/sitemap.xml.
 *
 * Why: app/sitemap.ts stamps every URL with the build time, so all ~230 URLs claimed
 * "changed today" on every deploy. Google ignores lastmod once it sees it is not
 * accurate, which costs new and updated pages their crawl priority (GSC 2026-12-17:
 * the PMC Draft DP 2026 village pages sat "Discovered - currently not indexed",
 * never crawled, five weeks after launch).
 *
 * How: hash each page's VISIBLE content (title, meta description, body text; scripts,
 * styles and attributes left out, so Next's build ids and chunk hashes don't count) and
 * compare it with data/sitemap-lastmod.json. Same hash -> keep the recorded date; new
 * or changed page -> today's date (UTC).
 *
 * The record is written back only by LOCAL builds (`npx next build && node
 * scripts/postbuild-copy.js`); commit data/sitemap-lastmod.json with the content change.
 * Cloudflare Pages builds (CF_PAGES=1) only read it, so a change that reaches the site
 * without a local build (e.g. a menuGIS edit changing a region's village list) shows
 * the deploy date until the next local build records it - still true, never stale.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function visibleText(html) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const desc = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const body = html
    .replace(/<head\b[\s\S]*?<\/head>/i, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
    // Site-wide footer: its "© <current year>" would re-date every page on the first build of a year.
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return [title, desc, body].join('\n').replace(/\s+/g, ' ').trim();
}

function fileForUrl(outDir, url) {
  const p = new URL(url).pathname; // "/", "/pune-dp-plan/", "/pune-dp-plan/lohegaon/"
  const rel = p.replace(/^\/+/, '');
  const candidates = [
    path.join(outDir, rel, 'index.html'),
    path.join(outDir, rel.replace(/\/$/, '') + '.html'),
  ];
  return candidates.find(f => fs.existsSync(f)) || null;
}

function stampSitemapLastmod({ root, outDir }) {
  const sitemapPath = path.join(outDir, 'sitemap.xml');
  const statePath = path.join(root, 'data', 'sitemap-lastmod.json');
  if (!fs.existsSync(sitemapPath)) {
    console.warn('sitemap-lastmod: no out/sitemap.xml - skipped');
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
  const next = {};
  let kept = 0, changed = 0, missing = 0;

  const xml = fs.readFileSync(sitemapPath, 'utf8');
  const stamped = xml.replace(/<url>([\s\S]*?)<\/url>/g, (block, inner) => {
    const loc = (inner.match(/<loc>([^<]+)<\/loc>/) || [])[1];
    if (!loc) return block;
    const file = fileForUrl(outDir, loc);
    let lastmod = today;
    if (!file) {
      missing++;
    } else {
      const hash = crypto.createHash('sha1').update(visibleText(fs.readFileSync(file, 'utf8'))).digest('hex');
      const prev = state[loc];
      if (prev && prev.hash === hash) { lastmod = prev.lastmod; kept++; } else { changed++; }
      next[loc] = { hash, lastmod };
    }
    const withDate = /<lastmod>[^<]*<\/lastmod>/.test(inner)
      ? inner.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${lastmod}</lastmod>`)
      : inner.replace(/(<\/loc>)/, `$1\n<lastmod>${lastmod}</lastmod>`);
    return `<url>${withDate}</url>`;
  });
  fs.writeFileSync(sitemapPath, stamped);

  if (process.env.CF_PAGES === '1') {
    console.log(`sitemap-lastmod: ${kept} kept, ${changed} new/changed (dated ${today}), ${missing} without a file; record not written (Cloudflare build)`);
    return;
  }
  const sorted = Object.fromEntries(Object.keys(next).sort().map(k => [k, next[k]]));
  fs.writeFileSync(statePath, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`sitemap-lastmod: ${kept} kept, ${changed} new/changed (dated ${today}), ${missing} without a file; wrote data/sitemap-lastmod.json`);
}

module.exports = { stampSitemapLastmod, visibleText };

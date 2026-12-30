import type { Metadata } from 'next';
import Link from 'next/link';
import { Fragment } from 'react';
import { notFound } from 'next/navigation';
import { allRegions, regionBySlug } from '@/lib/regions';
import { regionContentBySlug } from '@/data/region-content';
import { municipalCorporation } from '@/data/municipal-corporations';
import { isCuratedSubLocation } from '@/data/sublocation-content';
import { DOWNLOAD, SITE, type RegionFaq } from '@/lib/site';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { Faq } from '@/components/Faq';
import { NewsCards } from '@/components/NewsCards';
import { JsonLd } from '@/components/JsonLd';
import { MapEmbed } from '@/components/MapEmbed';
import { DownloadSheet, downloadFaqs } from '@/components/DownloadSheet';

type Props = { params: { slug: string } };

// The three regions that together make up the Greater Mumbai (MCGM) DP 2034. Each gets a
// side-card up to the hand-authored hub at /mumbai-dp-2034/, which owns the head term.
const MUMBAI_DP_2034_PARTS = [
  'mumbai-internal-island-city-dp-plan',
  'mumbai-western-suburbs-dp-plan',
  'mumbai-eastern-suburbs-dp-plan',
];

export function generateStaticParams() {
  return allRegions().map(r => ({ slug: r.slug }));
}

export function generateMetadata({ params }: Props): Metadata {
  const region = regionBySlug(params.slug);
  if (!region) return {};
  const content = regionContentBySlug(params.slug);
  // "download" is in the default title because Google autocomplete for this niche is
  // dominated by download intent ("<city> development plan map pdf download"), and these
  // region pages are what already rank for the city term. Curated regions with their own
  // pageTitle keep it — those were written against specific GSC queries.
  const title = content?.pageTitle ?? `${region.shortName} Development Plan Map — view online & download`;
  const description = content?.description ?? `View the ${region.displayName} Development Plan online and download any part of it as a print-ready A4 map sheet. Interactive DP overlay over satellite imagery, ${region.villages.length === 1 ? '1 sub-location' : `${region.villages.length || 'all'} sub-locations`} indexed${region.state ? `, covering ${region.state}` : ''}.`;
  const url = `${SITE.origin}/${region.slug}/`;
  const og = region.iconUrl
    ? [{ url: region.iconUrl, width: 1200, height: 630, alt: `${region.shortName} DP Plan` }]
    : undefined;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      url,
      title,
      description,
      siteName: SITE.name,
      images: og,
    },
    twitter: { card: 'summary_large_image', title, description, images: og?.map(i => i.url) },
    keywords: content?.keywords ?? [
      `${region.shortName} DP plan`,
      `${region.shortName} Development Plan`,
      `${region.shortName} DP map online`,
      `${region.shortName} development plan map pdf download`,
      `${region.shortName} DP plan download`,
      `${region.shortName} zoning map`,
      `${region.state} DP map`,
      'GIS map India',
    ],
  };
}

export default function RegionPage({ params }: Props) {
  const region = regionBySlug(params.slug);
  if (!region) notFound();

  const regionContent = regionContentBySlug(params.slug);
  // "Master Plan" regions (Karnataka, Telangana) set planTerm / planName in
  // data/region-content.ts; everyone else keeps "Development Plan" / "DP".
  const term = regionContent?.planTerm ?? 'Development Plan';
  const short = regionContent?.planTerm ?? 'DP';
  const planName = regionContent?.planName ?? `${region.shortName} ${term}`;
  const planNameLong = regionContent?.planName ?? `${region.displayName} ${term}`;
  const features = regionContent?.planTerm
    ? region.features.map(f => f.replace(/Development Plan|\bDP\b/g, term))
    : region.features;
  // Municipal-corporation targeting: when this region's plan covers a real municipal
  // corporation, front-load a corporation-specific FAQ (visible + FAQPage JSON-LD) so the
  // page ranks for "<City> Municipal Corporation development plan" searches.
  const corp = municipalCorporation(params.slug);
  const corpFaq: RegionFaq[] = corp
    ? [{
        q: `Is this the ${corp.name} Development Plan?`,
        a: `Yes — this page covers the sanctioned Development Plan (DP) for the ${corp.name}${corp.abbr ? ` (${corp.abbr})` : ''} area${region.state ? `, ${region.state}` : ''}. The DP overlay shows land-use zones, reservations and road / road-widening lines across the municipal corporation limits — pan or search any survey number, locality or landmark to read its designated zone before relying on it.`,
      }]
    : [];
  // Download questions go last in the accordion (the "where do I view this" intent still
  // leads) but they are inside the same FAQPage JSON-LD, which is what earns the
  // "can I download the <city> DP map" rich result.
  const faqs: RegionFaq[] = [
    ...corpFaq,
    ...(regionContent?.faqs ?? []),
    ...(regionContent?.replaceGeneratedFaqs ? [] : region.faqs),
    ...downloadFaqs(region.shortName, `the ${planNameLong}`, regionContent?.planTerm),
  ];
  // Curated (indexable) sub-locations — surfaced prominently and the ONLY ones we
  // internally link, so Google's crawl budget concentrates on pages worth indexing
  // instead of being spread across the thin noindex long tail.
  const curatedVillages = region.villages.filter(
    v => v.slug && !v.skipPage && isCuratedSubLocation(region.slug, v.slug),
  );
  const url = `${SITE.origin}/${region.slug}/`;
  const breadcrumbs = [
    { label: 'Regions', href: '/home/' },
    ...(region.state ? [{ label: region.state }] : []),
    { label: region.shortName },
  ];

  const graph: object[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'Place',
      '@id': url + '#place',
      name: planName,
      url,
      description: `Interactive ${term} map for ${region.displayName}.`,
      ...(region.state
        ? { containedInPlace: { '@type': 'AdministrativeArea', name: region.state, addressCountry: 'IN' } }
        : {}),
      ...(region.centroid
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: region.centroid.lat,
              longitude: region.centroid.lng,
              addressCountry: 'IN',
            },
          }
        : {}),
      ...(region.bbox
        ? {
            hasMap: region.fullMapUrl,
            geoWithin: {
              '@type': 'GeoShape',
              box: `${region.bbox[1]} ${region.bbox[0]} ${region.bbox[3]} ${region.bbox[2]}`,
            },
          }
        : { hasMap: region.fullMapUrl }),
      image: region.iconUrl ?? undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      // Visible UI breadcrumb still shows Regions › State › Region, but the structured
      // data drops the intermediate state crumb — there's no /<state>/ landing page to
      // point `item` at, and Google flags intermediate ListItems missing `item` as
      // invalid ("Missing field 'item'").
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Regions', item: SITE.origin + '/home/' },
        { '@type': 'ListItem', position: 2, name: region.shortName, item: url },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map(f => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
  ];

  const showcaseCaption = `Live preview of the ${planName}${region.state ? `, ${region.state}` : ''}`;

  return (
    <>
      <JsonLd data={graph} />

      <header className="region-header">
        <div className="container">
          <Breadcrumbs items={breadcrumbs} />
          <div className="top-row">
            <div className="icon-large">
              {region.iconUrl ? (
                // lazy = no automatic <head> preload: these district icons are ~65 KB
                // PNGs drawn at 50px, and must not compete with the hero (LCP) image.
                <img src={region.iconUrl} alt="" width={50} height={50} loading="lazy" decoding="async" />
              ) : (
                <span aria-hidden="true">▦</span>
              )}
            </div>
            <div>
              <h1>{regionContent?.pageTitle ?? `${region.shortName} Development Plan Map — view online & download`}</h1>
              <p className="summary">
                Interactive {term} viewer for <strong>{region.displayName}</strong>
                {region.state ? `, ${region.state}` : ''}. The {short} overlay aligns with satellite imagery so you
                can identify zones, reservations, and road lines for any plot.
              </p>
            </div>
          </div>
        </div>
      </header>

      <MapEmbed
        title={region.shortName}
        fullMapUrl={region.fullMapUrl}
        caption={showcaseCaption}
      />

      <div className="region-cta-row">
        <div className="container row">
          <div className="meta">
            <b>{region.shortName}</b> · {region.villages.length > 0 ? `${region.villages.length} sub-location${region.villages.length === 1 ? '' : 's'} indexed` : term}
            {region.state ? ` · ${region.state}` : ''}
          </div>
          <a className="btn btn-primary" href={region.fullMapUrl} target="_blank" rel="noopener">
            Open {region.shortName} on full map →
          </a>
        </div>
      </div>

      <div className="container region-body">
        <div>
          <section className="card text-block">
            <h2>About the {planName}</h2>
            <p>
              The {planNameLong} defines land-use zones, road alignments, reservations and
              proposed amenities across {region.shortName}{region.state ? `, ${region.state}` : ''}. DPPlans renders
              the published plan as an interactive overlay on satellite imagery — pan, zoom, search by survey number
              or village, and measure distances directly on the map.
            </p>
            {region.villages.length > 0 && (
              <p>
                Sub-locations indexed inside {region.shortName} include{' '}
                <strong>
                  {region.villages.slice(0, 8).map(v => v.name).join(', ')}
                  {region.villages.length > 8 ? ` and ${region.villages.length - 8} more` : ''}
                </strong>
                . Each one can be opened directly from the search bar on the full map.
              </p>
            )}
            <p>
              Free up to zoom level 14. High-detail tile layers (zoom 15 and beyond) unlock with a 7-day access pass
              for the {region.shortName} region.
            </p>
            {corp && (
              <p>
                This page also covers the{' '}
                <strong>{corp.name}{corp.abbr ? ` (${corp.abbr})` : ''} Development Plan</strong> — the statutory DP
                for the {corp.name} area{region.state ? `, ${region.state}` : ''}, with land-use zones, reservations
                and road lines drawn to the corporation limits.
              </p>
            )}
          </section>

          {regionContent && (
            <section className="card region-plan-details">
              <h2>{planName} — key details</h2>
              {regionContent.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {regionContent.quickFacts.length > 0 && (
                <>
                  <h3>Plan at a glance</h3>
                  <dl className="region-quick-facts">
                    {regionContent.quickFacts.map((f, i) => (
                      <Fragment key={i}>
                        <dt>{f.label}</dt>
                        <dd>{f.value}</dd>
                      </Fragment>
                    ))}
                  </dl>
                </>
              )}
            </section>
          )}

          {regionContent?.spotlight && (
            <section className="card region-plan-details region-spotlight" id={regionContent.spotlight.id}>
              <h2>{regionContent.spotlight.heading}</h2>
              {regionContent.spotlight.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {regionContent.spotlight.updates && regionContent.spotlight.updates.length > 0 && (
                <>
                  <h3>Latest updates</h3>
                  <ul className="region-updates">
                    {regionContent.spotlight.updates.map((u, i) => (
                      <li key={i}>
                        <strong>{u.date}</strong> — {u.text}
                        {u.href && (
                          <>
                            {' '}(<a href={u.href} target="_blank" rel="noopener nofollow">{u.source ?? 'source'}</a>)
                          </>
                        )}
                        {!u.href && u.source && ` (${u.source})`}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {regionContent.spotlight.news && <NewsCards items={regionContent.spotlight.news} />}
              {regionContent.spotlight.links.length > 0 && (
                <>
                  <h3>{regionContent.spotlight.linksHeading ?? 'Pages in this plan'}</h3>
                  <ul className="see-also">
                    {regionContent.spotlight.links.map(l => (
                      <li key={l.href}>
                        <Link href={l.href}>{l.label} →</Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          <DownloadSheet
            placeName={region.shortName}
            planName={`the ${planNameLong}`}
            mapUrl={region.fullMapUrl}
            planTerm={regionContent?.planTerm}
          />

          {curatedVillages.length > 0 && (
            <section className="card sublocations notable-areas">
              <h2>Notable areas in {region.shortName}</h2>
              <p className="aux-text">
                Detailed Development Plan pages for the most-searched towns and municipal-corporation areas
                inside {region.shortName}.
              </p>
              <ul className="sublocation-list">
                {curatedVillages.map((v, i) => (
                  <li key={i}>
                    <Link className="name" href={`/${region.slug}/${v.slug}/`}>{v.displayName || v.name}</Link>
                    <a
                      className="btn btn-primary btn-sm"
                      href={`${SITE.fullMap}?lat=${v.lat}&lng=${v.lng}&zoom=13`}
                      target="_blank"
                      rel="noopener"
                      aria-label={`Open ${v.name} on the full map`}
                    >
                      Open map
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {region.villages.length > 0 && (
            <section className="card sublocations">
              <h2>Sub-locations in {region.shortName}</h2>
              <p className="aux-text">
                Each location below opens the full {region.shortName} map zoomed straight to that point.
              </p>
              <ul className="sublocation-list">
                {region.villages.map((v, i) => (
                  <li key={i}>
                    {v.slug && !v.skipPage && isCuratedSubLocation(region.slug, v.slug) ? (
                      <Link className="name" href={`/${region.slug}/${v.slug}/`}>{v.displayName || v.name}</Link>
                    ) : (
                      <span className="name">{v.displayName || v.name}</span>
                    )}
                    <a
                      className="btn btn-primary btn-sm"
                      href={`${SITE.fullMap}?lat=${v.lat}&lng=${v.lng}&zoom=13`}
                      target="_blank"
                      rel="noopener"
                      aria-label={`Open ${v.name} on the full map`}
                    >
                      Open map
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                        <polyline points="15 3 21 3 21 9" />
                        <line x1="10" y1="14" x2="21" y2="3" />
                      </svg>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card features">
            <h2>What you get on the {region.shortName} map</h2>
            <ul>
              {features.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </section>

          <Faq items={faqs} />
        </div>

        <aside>
          <div className="side-card">
            <h3>Open the full app</h3>
            <p className="aux">
              The full {region.shortName} viewer includes measurement tools, search, and an overlay-toggle panel.
              Disclaimer and sign-in run on the app — first visit only.
            </p>
            <a className="btn btn-white btn-block" href={region.fullMapUrl} target="_blank" rel="noopener">
              Launch interactive map →
            </a>
          </div>

          <div className="side-card">
            <h3>Download a printable sheet</h3>
            <p className="aux">
              Pick any area on the {region.shortName} map and download it as a print-ready A4 sheet —
              {' '}{short} overlay on satellite imagery, with a scale bar and north arrow.
            </p>
            <Link className="btn btn-white btn-block" href={DOWNLOAD.hubPath}>
              How map downloads work →
            </Link>
          </div>

          <div className="side-card">
            <h3>Get the apps</h3>
            <div className="pd-mobile-hint">
              <picture>
                <source srcSet="/AssetsGIS/image-1.webp" type="image/webp" />
                <img className="pd-app-icon" src="/AssetsGIS/image-1.png" alt="MapMagician app icon" width={36} height={36} loading="lazy" decoding="async" />
              </picture>
              <div className="pd-mobile-hint-text">
                <strong>Prefer mobile?</strong>Get the Android app for on-the-go access.
              </div>
              <a className="pd-play-btn" href="https://play.google.com/store/apps/details?id=com.himanshu.gis&hl=en_IN" target="_blank" rel="noopener">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="#1B5E20" aria-hidden="true"><path d="M3.609 1.814L13.792 12 3.61 22.186a.996.996 0 01-.61-.92V2.734a1 1 0 01.609-.92zm10.89 10.893l2.302 2.302-10.937 6.333 8.635-8.635zm3.199-3.2l2.807 1.626a1 1 0 010 1.734l-2.808 1.626L15.206 12l2.492-2.493zM5.864 2.658L16.8 8.99l-2.302 2.302-8.634-8.634z" /></svg>
                Google Play
              </a>
            </div>
            <div className="pd-mobile-hint">
              <picture>
                <source srcSet="/AssetsGIS/image-1.webp" type="image/webp" />
                <img className="pd-app-icon" src="/AssetsGIS/image-1.png" alt="MapMagician app icon" width={36} height={36} loading="lazy" decoding="async" />
              </picture>
              <div className="pd-mobile-hint-text">
                <strong>Want desktop app?</strong>Get MapMagician from the Microsoft Store.
              </div>
              <a className="pd-play-btn pd-ms-btn" href="https://apps.microsoft.com/detail/9PNZDK3DQPL0?hl=en-us&gl=IN&ocid=pdpshare" target="_blank" rel="noopener">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="#0078D4" aria-hidden="true"><path d="M1 1h10v10H1zm12 0h10v10H13zM1 13h10v10H1zm12 0h10v10H13z" /></svg>
                Microsoft Store
              </a>
            </div>
          </div>

          {region.nearby.length > 0 && (
            <div className="side-card">
              <h3>Nearby regions</h3>
              <ul>
                {region.nearby.map(n => (
                  <li key={n.slug}>
                    <Link href={`/${n.slug}/`}>{n.shortName}</Link>
                    <span className="km">{n.distanceKm} km</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {region.slug.endsWith('-msrdc-corridor') && (
            <div className="side-card">
              <h3>MSRDC corridors</h3>
              <p className="aux">
                This is one of the Maharashtra State Road Development Corporation (MSRDC) corridor Development Plans.
                See all three corridors and how MSRDC plans them on one page.
              </p>
              <Link className="btn btn-white btn-block" href="/msrdc-development-plan/">
                All MSRDC Development Plans →
              </Link>
            </div>
          )}

          {MUMBAI_DP_2034_PARTS.includes(region.slug) && (
            <div className="side-card">
              <h3>Greater Mumbai DP 2034</h3>
              <p className="aux">
                This is one of the three parts of the MCGM (BMC) Development Plan 2034 — Island City, Western
                Suburbs and Eastern Suburbs. See the whole plan and all three sections on one page.
              </p>
              <Link className="btn btn-white btn-block" href="/mumbai-dp-2034/">
                Mumbai DP 2034 →
              </Link>
            </div>
          )}

          {region.slug === 'ahmednagar-dp-plan' && (
            <div className="side-card">
              <h3>Draft DP 2026</h3>
              <p className="aux">
                AMC published its revised draft Development Plan on 10 September 2026: 479 reservations and 18 map
                sheets, all now on the map. Objections closed on 9 October 2026, with about 850 filed.
              </p>
              <Link className="btn btn-white btn-block" href="/ahilyanagar-draft-development-plan-2026/">
                Ahilyanagar Draft DP 2026 →
              </Link>
            </div>
          )}

          {region.slug === 'pune-dp-plan' && (
            <div className="side-card">
              <h3>Twin city: PCMC</h3>
              <p className="aux">
                Pimpri-Chinchwad is planned by a separate corporation (PCMC), not PMC. View its own Draft Development
                Plan 2025 — Bhosari, Chinchwad, Akurdi, Nigdi and Wakad — on the dedicated page.
              </p>
              <Link className="btn btn-white btn-block" href="/pcmc-development-plan/">
                PCMC Development Plan →
              </Link>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

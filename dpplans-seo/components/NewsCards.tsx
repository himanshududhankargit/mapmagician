import type { RegionNews } from '@/data/region-content';

// Press coverage as cards: the article's preview image, date and paper, headline and a
// one-line summary. The whole card links to the article.
export function NewsCards({ items, heading = 'In the news' }: { items: RegionNews[]; heading?: string }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3>{heading}</h3>
      <ul className="news-cards">
        {items.map(n => (
          <li key={n.url}>
            <a className="news-card" href={n.url} target="_blank" rel="noopener">
              {n.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={n.image} alt="" width={160} height={90} loading="lazy" decoding="async" />
              )}
              <span className="news-body">
                <span className="news-meta">{n.date} · {n.outlet}</span>
                <span className="news-title">{n.title}</span>
                <span className="news-summary">{n.summary}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

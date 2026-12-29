/**
 * Links on a site's own 404 or 410 page that look like the page asked for:
 * gabcrew.com/privacy is a 404 whose footer links to /legal/privacy.
 */

const MAX_SUGGESTIONS = 3;
// Half the words of the two slugs combined: "privacy" matches "privacy-policy",
// while "best-scraping-tools" does not match a "/tools" link in the menu.
const MIN_OVERLAP = 0.5;

const siteOf = (u) => u.hostname.replace(/^www\./, '');
const pathOf = (u) => u.pathname.replace(/\/+$/, '').toLowerCase();

/** The words of the last path segment; none when it has no letters (an id or a page number). */
function slugWords(u) {
  let slug = pathOf(u).split('/').pop();
  try { slug = decodeURIComponent(slug); } catch { /* keep the encoded form */ }
  slug = slug.replace(/\.[a-z0-9]{2,5}$/, '');
  return /\p{L}/u.test(slug) ? new Set(slug.split(/[-_\s]+/).filter(Boolean)) : new Set();
}

/**
 * @param {string} requestedUrl - the URL the caller asked for
 * @param {{ href: string }[]} links - absolute links from the error page
 * @returns {string[]} same-site matches, closest first; empty when none is close
 */
export function suggestUrls(requestedUrl, links) {
  const requested = new URL(requestedUrl);
  const wanted = slugWords(requested);
  if (!wanted.size) return [];

  const scores = new Map();
  for (const { href } of links) {
    const link = new URL(href);
    if (!/^https?:$/.test(link.protocol) || siteOf(link) !== siteOf(requested) || pathOf(link) === pathOf(requested)) continue;
    const words = slugWords(link);
    const shared = [...words].filter((w) => wanted.has(w)).length;
    const score = shared / (words.size + wanted.size - shared);
    link.hash = '';
    if (score >= MIN_OVERLAP) scores.set(link.href, score);
  }
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, MAX_SUGGESTIONS).map(([href]) => href);
}

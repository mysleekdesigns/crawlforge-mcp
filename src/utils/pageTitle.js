/**
 * Document title from a cheerio root.
 *
 * A bare `$('title')` also matches inline `<svg><title>` elements in the body,
 * and cheerio's `.text()` concatenates every match: roc-lang.org came back as
 * "Roc — a fast, friendly, functional languageGitHubYouTubeTwitter..." in the
 * R17 sweep (2026-09-04), the same defect extract_metadata fixed for MDN on
 * 2026-08-26. Read the head title first and fall back to the first `<title>`
 * anywhere for fragments without a head.
 *
 * Inner whitespace is collapsed to one space: books.toscrape.com's category
 * titles carry the newlines and indentation of the template ("\n    Mystery |
 * Books to Scrape - Sandbox\n"), and the same page's metadata title read
 * differently from the tool's own (live test 2026-12-21).
 *
 * @param {import('cheerio').CheerioAPI} $
 * @returns {string} normalised title or ''
 */
export function pageTitle($) {
  const read = (selector) => $(selector).first().text().replace(/\s+/g, ' ').trim();
  return read('head > title') || read('title');
}

export default pageTitle;

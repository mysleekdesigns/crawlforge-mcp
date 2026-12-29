/**
 * Which links on a 404 page count as similar to the URL asked for.
 *
 * Run: node --test --test-force-exit tests/unit/suggestedUrls.test.js
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestUrls } from '../../src/tools/scrape/_suggestedUrls.js';

const suggest = (url, ...hrefs) => suggestUrls(url, hrefs.map((href) => ({ href })));

test('closest first, at most three, one entry per page', () => {
  assert.deepEqual(
    suggest('https://a.com/privacy', 'https://a.com/privacy-policy', 'https://a.com/legal/privacy', 'https://a.com/legal/privacy#cookies',
      'https://a.com/privacy.html', 'https://a.com/privacy-notice'),
    ['https://a.com/legal/privacy', 'https://a.com/privacy.html', 'https://a.com/privacy-policy']
  );
});

test('www and the bare domain are one site; other hosts and schemes are not', () => {
  assert.deepEqual(
    suggest('https://a.com/privacy', 'https://www.a.com/legal/privacy', 'https://b.com/privacy', 'https://a.com.evil.com/privacy', 'mailto:privacy@a.com'),
    ['https://www.a.com/legal/privacy']
  );
});

test('the failed URL itself and loosely related links are left out', () => {
  assert.deepEqual(suggest('https://a.com/privacy', 'https://a.com/privacy/', 'https://a.com/privacy?lang=es', 'https://a.com/'), []);
  assert.deepEqual(suggest('https://a.com/blog/best-scraping-tools', 'https://a.com/tools', 'https://a.com/blog'), []);
});

test('a URL with no words in its last segment gets no suggestion', () => {
  assert.deepEqual(suggest('https://a.com/', 'https://a.com/about'), []);
  assert.deepEqual(suggest('https://a.com/item/123', 'https://a.com/page/123'), []);
});

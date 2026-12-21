/**
 * Fix plan 6.1 and 6.2: max_inline_chars bounds the whole truncated response,
 * and a json-only scrape_with_actions result keeps `extracted` inline.
 *
 * Run: CRAWLFORGE_CREATOR_SECRET= CACHE_ENABLE_DISK=false node --test tests/unit/inlineBudget.test.js
 *
 * Live test 2026-12-21: a quotes.toscrape.com /scroll chain at
 * max_inline_chars: 3000 came back as 4,131 chars, because the preview took
 * the whole budget and the kept fields, the hint and `_cost` came on top.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ResultStore } from '../../src/core/ResultStore.js';
import { applyInlineThreshold, escapedPrefix, COST_BLOCK_RESERVE } from '../../src/server/inlineThreshold.js';
import { makeWithAuth } from '../../src/server/withAuth.js';
import { setResultStoreForTests } from '../../src/core/ResultStore.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crawlforge-inline-budget-'));
const store = new ResultStore({ baseDir: dir });
after(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const env = {};
const sentLength = (shaped) => JSON.stringify(shaped, null, 2).length + COST_BLOCK_RESERVE;

const quote = (i) => `"The world as we have created it is a process of our thinking." by Albert Einstein #${i} (about) Tags: change deep-thoughts thinking world`;

/** A scrape_with_actions result shaped like the /scroll chain, with the Phase 1 and 4 warnings. */
function scrollResult() {
  const markdown = Array.from({ length: 100 }, (_, i) => quote(i)).join('\n\n');
  return {
    success: true,
    url: 'https://quotes.toscrape.com/scroll',
    finalUrl: 'https://quotes.toscrape.com/scroll',
    title: 'Quotes to Scrape',
    content: { markdown, text: markdown, json: { title: 'Quotes to Scrape', contentCapturedAt: 'final', actionSummary: { total: 4, successful: 4, failed: 0 } } },
    actionResults: Array.from({ length: 4 }, (_, i) => ({ id: `action_${i}`, type: i % 2 ? 'wait' : 'scroll', success: true, executionTime: 1200 + i, navigated: false, result: { scrolled: true, y: i * 1000 } })),
    navigations: [{ url: 'https://quotes.toscrape.com/scroll', status: 200, trigger: 'initial' }],
    metadata: { attempts: 1, engine: 'chromium' },
    warnings: [
      'browserOptions.viewportWidth/viewportHeight were not applied: camoufox sizes its window from its own fingerprint. Set browserOptions.engine:"chromium" for a fixed viewport.',
      'action 2 (scroll): the page height did not change; the page may have loaded everything already.',
      'stealthMode: the chain ran without a proxy; a site that blocks datacenter addresses will still block it.'
    ]
  };
}

for (const max of [1000, 3000, 20000]) {
  test(`at max_inline_chars ${max} the shaped response is within the cap, or says why it is not`, () => {
    const result = scrollResult();
    const out = applyInlineThreshold('scrape_with_actions', result, { max_inline_chars: max }, { store, env });
    assert.equal(out.stored, true);
    const shaped = out.result;
    const view = result.content.markdown;
    assert.ok(view.startsWith(shaped.preview), 'the preview is a prefix of the stored view');
    assert.deepEqual(shaped.warnings.slice(0, 3), result.warnings, 'the result\'s own warnings are kept');
    if (shaped.preview === '') {
      assert.match(shaped.warnings.at(-1), /the preview is empty, as the fields kept inline fill max_inline_chars/);
    } else {
      assert.ok(sentLength(shaped) <= max, `${sentLength(shaped)} chars sent, over ${max}`);
      assert.match(shaped.warnings.at(-1), new RegExp(`preview holds the first ${shaped.preview.length} chars`));
    }
    if (max >= 3000) assert.ok(shaped.preview.length > 0, `at ${max} there is room for a preview`);
  });
}

test('through withAuth, the text sent with its real _cost block is within the cap', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crawlforge-inline-budget-auth-'));
  const tempStore = new ResultStore({ baseDir: tempDir });
  setResultStoreForTests(tempStore);
  try {
    const auth = {
      isCreatorMode: () => false,
      getToolCost: () => 5,
      checkCredits: async () => true,
      // As long as the real notes run (AuthManager.projectCost).
      projectCost: () => ({ projected: 5, note: 'Lower-bound estimate. deep_research cost grows with source count (50 max URLs).' }),
      reportUsage: async () => {}
    };
    const withAuth = makeWithAuth({ authManager: auth, logger: { info() {}, warn() {}, error() {}, debug() {} } });
    const result = scrollResult();
    for (const max of [3000, 20000]) {
      const handler = withAuth('scrape_with_actions', async () => ({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }));
      const sent = await handler({ url: result.url, actions: [], max_inline_chars: max });
      const body = JSON.parse(sent.content[0].text);
      assert.equal(body.truncated, true);
      assert.ok(sent.content[0].text.length <= max, `${sent.content[0].text.length} chars sent at ${max}`);
    }
  } finally {
    setResultStoreForTests(null);
    tempStore.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('over the budget, content fields go largest first, then keep fields from the end; each is named with its json_path', () => {
  const result = {
    ...scrollResult(),
    content: {
      markdown: 'x'.repeat(20000),
      links: Array.from({ length: 12 }, (_, i) => `https://quotes.toscrape.com/page/${i}/`),
      json: { title: 'Quotes' }
    },
    navigations: Array.from({ length: 6 }, (_, i) => ({ url: `https://quotes.toscrape.com/page/${i}/`, status: 200, trigger: 'click' }))
  };
  const out = applyInlineThreshold('scrape_with_actions', result, { max_inline_chars: 3000 }, { store, env });
  const shaped = out.result;
  assert.ok(sentLength(shaped) <= 3000, `${sentLength(shaped)} chars sent`);
  const hint = shaped.warnings.at(-1);
  const leftOut = hint.match(/left out to fit, read each with json_path: ([^;]+?) and the full result/)[1];
  // content.links is the largest content field, so it goes before content.json.
  assert.ok(leftOut.startsWith('"content.links"'), leftOut);
  assert.equal('links' in (shaped.content ?? {}), false);
  // The stored result still holds every field the hint names.
  for (const name of leftOut.match(/"[^"]+"/g).map((quoted) => quoted.slice(1, -1))) {
    assert.ok(name.split('.').reduce((node, key) => node?.[key], store.get(shaped.result_handle).payload) !== undefined, name);
  }
});

test('actionResults is slimmed before it is dropped', () => {
  const result = { ...scrollResult(), content: { markdown: 'x'.repeat(20000) } };
  result.actionResults = Array.from({ length: 4 }, (_, i) => ({ id: `action_${i}`, type: 'snapshot', success: true, result: { tree: '- link "Next" [ref=@e1]\n'.repeat(8) } }));
  const out = applyInlineThreshold('scrape_with_actions', result, { max_inline_chars: 3000 }, { store, env });
  const shaped = out.result;
  assert.ok(sentLength(shaped) <= 3000);
  assert.deepEqual(shaped.actionResults, result.actionResults.map(({ result: _r, ...rest }) => rest));
  assert.match(shaped.warnings.at(-1), /actionResults kept without each action's result/);
});

test('at max_inline_chars 1000 the hint, handle and _cost reserve fill the budget: nothing kept is dropped, the preview is empty', () => {
  const result = { success: true, operation: 'read', blocked: { vendor: 'datadome' }, content: { markdown: 'y'.repeat(5000) } };
  const out = applyInlineThreshold('browser_session', result, { operation: 'read', max_inline_chars: 1000 }, { store, env });
  assert.deepEqual(out.result.blocked, { vendor: 'datadome' });
  assert.equal(out.result.preview, '');
  assert.match(out.result.warnings.at(-1), /the preview is empty/);
  assert.doesNotMatch(out.result.warnings.at(-1), /left out to fit/);
});

test('escapedPrefix: counts JSON escapes and never splits a surrogate pair', () => {
  assert.equal(escapedPrefix('abcdef', 5), 'abc');
  assert.equal(escapedPrefix('a"b"c', 5), 'a"', '" costs two');
  assert.equal(escapedPrefix('a\nb', 4), 'a', 'a newline costs two');
  assert.equal(escapedPrefix('\u0001x', 7), '', 'a control character costs six');
  assert.equal(escapedPrefix('a😀b', 4), 'a', 'the pair does not fit, so neither half is taken');
  assert.equal(escapedPrefix('a😀b', 5), 'a😀');
  for (const text of ['plain', 'q"u"o"t"e', 'line\nbreak\ttab', 'emoji 😀😀 end']) {
    for (let budget = 2; budget < 40; budget++) {
      const prefix = escapedPrefix(text, budget);
      assert.ok(JSON.stringify(prefix).length <= budget);
      assert.ok(text.startsWith(prefix));
    }
  }
});

// 6.2: a json-only result read its text view as the whole pretty-printed JSON,
// and lost `extracted` to the quarter-budget cap once the page text made
// content.json large.
test('6.2: json-only without selectors reads content.json.finalContent.text as the text view', () => {
  const text = 'Ada Lovelace was an English mathematician. '.repeat(300);
  const result = { success: true, url: 'https://en.wikipedia.org/wiki/Ada_Lovelace', content: { json: { title: 'Ada Lovelace', contentCapturedAt: 'final', actionSummary: { total: 1 }, finalContent: { text, textSource: 'main' } } } };
  const out = applyInlineThreshold('scrape_with_actions', result, { max_inline_chars: 3000 }, { store, env });
  assert.equal(out.result.view, 'text');
  assert.equal(out.result.view_path, 'content.json.finalContent.text');
  assert.ok(text.startsWith(out.result.preview) && out.result.preview.length > 0);
  assert.ok(sentLength(out.result) <= 3000);
});

test('6.2: with selectors, content.json.extracted stays inline when content.json is too large to keep whole', () => {
  const extracted = { h1: 'Ada Lovelace', lead: 'Augusta Ada King, Countess of Lovelace' };
  const metadata = { description: 'd'.repeat(2000), keywords: Array.from({ length: 50 }, (_, i) => `keyword ${i}`) };
  const result = { success: true, url: 'https://en.wikipedia.org/wiki/Ada_Lovelace', content: { json: { title: 'Ada Lovelace', extracted, metadata, contentCapturedAt: 'final', actionSummary: { total: 1 } } }, navigations: [{ url: 'https://en.wikipedia.org/wiki/Ada_Lovelace', status: 200 }] };
  const out = applyInlineThreshold('scrape_with_actions', result, { max_inline_chars: 3000 }, { store, env });
  assert.equal(out.stored, true);
  assert.deepEqual(out.result.content.json, { extracted });
  assert.match(out.result.warnings.at(-1), /content\.json\.extracted(, \w+)* kept inline/);
  assert.ok(sentLength(out.result) <= 3000);
  assert.deepEqual(result.content.json.extracted, extracted, 'the stored result is not changed');
  assert.ok('metadata' in result.content.json);
});

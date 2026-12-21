/**
 * scrape_with_actions fix plan, Phase 4.1: a failed chain returns the page it
 * failed on, never a plain re-fetch of the start URL.
 * Run: node --test --test-force-exit tests/unit/tools/scrapeWithActionsFailurePath.test.js
 *
 *   - the executor's failure return carries finalHtml, finalUrl and
 *     finalFormValues from the live page, read before the error screenshot;
 *   - a gate refusal (the page is already emptied) reads nothing;
 *   - a page whose content() hangs costs at most about 3 s;
 *   - the tool runs extraction and selectors over that page, makes no
 *     url-only extractContent call, and says contentCapturedAt "failure".
 *
 * Real Chromium against a local fixture server (skips without the binary).
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { ActionExecutor } = await import('../../../src/core/ActionExecutor.js');
const ExtractContentTool = (await import('../../../src/tools/extract/extractContent.js')).default;

let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
} catch {
  browser = null;
}

const PAGES = {
  '/start': `<html><head><title>Start</title></head><body>
<a id="next" href="/account">Account</a>
<a id="private" href="/private">Private</a>
</body></html>`,
  '/account': `<html><head><title>Account</title></head><body>
<h1>Welcome back</h1><p class="status">Logout</p>
<input name="note" value="">
</body></html>`,
  '/private': '<html><body><h1>Disallowed by robots.txt</h1></body></html>',
  // Searching draws the site's bot page, on a path robots.txt disallows.
  '/search': `<html><head><title>Search</title></head><body>
<a id="search" href="/private/bot?q=x">Search</a>
<p id="later">later</p>
</body></html>`
};

const server = http.createServer((req, res) => {
  if (req.url === '/robots.txt') {
    res.setHeader('content-type', 'text/plain');
    res.end('User-agent: *\nDisallow: /private\n');
    return;
  }
  res.setHeader('content-type', 'text/html');
  if (req.url.startsWith('/private/bot')) {
    res.statusCode = 418;
    res.end('<html><body>bot page</body></html>');
    return;
  }
  res.end(PAGES[req.url] || '<html><body>not a fixture</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
if (browser) executor.browserProcessor.initializePage = async () => browser.newPage();

after(async () => {
  if (browser) await browser.close();
  server.close();
  await executor.destroy().catch(() => {});
  await executor.browserProcessor.localizationManager?.cleanup().catch(() => {});
});

const click = (selector) => ({ type: 'click', selector, retries: 0 });
const neverAppears = { type: 'wait', selector: '#never-xyz', timeout: 500, retries: 0 };

/** Record each captureState call by its `what`, passing through to the real one. */
function spyCaptures(override) {
  const calls = [];
  const original = executor.captureState;
  executor.captureState = function (page, options, what) {
    calls.push(what);
    return override?.(what) ?? original.call(this, page, options, what);
  };
  return { calls, restore: () => { executor.captureState = original; } };
}

describe('4.1 a failed chain returns the page it failed on', { skip: !browser && 'Chromium not installed' }, () => {
  test('the executor carries the live page and the URL it moved to', async () => {
    const result = await executor.executeActionChain(`${BASE}/start`, {
      actions: [click('#next'), { type: 'type', selector: 'input[name=note]', text: 'abc', retries: 0 }, neverAppears]
    });

    assert.equal(result.success, false);
    assert.equal(result.finalUrl, `${BASE}/account`);
    assert.match(result.finalHtml, /Welcome back/);
    assert.equal(result.navigationStatus, 200);
    assert.ok(result.finalFormValues.some((f) => f.value === 'abc'), 'what was typed is read from the live page');
  });

  test('a gate refusal reads nothing from the emptied page', async () => {
    const spy = spyCaptures();
    try {
      const result = await executor.executeActionChain(`${BASE}/start`, { actions: [click('#private')] });
      assert.equal(result.success, false);
      assert.match(result.error, /robots/i);
      assert.equal(result.finalHtml, undefined);
      assert.deepEqual(spy.calls.filter((w) => /failure/.test(w)), [], 'no capture after a gate refusal');
    } finally {
      spy.restore();
    }
  });

  test('a page that hangs on content() costs at most about 3 s', async () => {
    const spy = spyCaptures((what) => (/failure/.test(what) ? new Promise(() => {}) : undefined));
    try {
      const started = Date.now();
      const result = await executor.executeActionChain(`${BASE}/start`, { actions: [neverAppears] });
      const spent = Date.now() - started;
      assert.equal(result.success, false);
      assert.equal(result.finalHtml, undefined);
      assert.ok(spent < 3000 + 2500, `returned in ${spent} ms`);
    } finally {
      spy.restore();
    }
  });

  test('the tool extracts from the failed page and never re-fetches the start URL', async () => {
    const extractContentTool = new ExtractContentTool();
    const calls = [];
    const original = extractContentTool.execute.bind(extractContentTool);
    extractContentTool.execute = (args) => { calls.push(args); return original(args); };
    const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool, enableLogging: false });

    const result = await tool.execute({
      url: `${BASE}/start`,
      actions: [click('#next'), neverAppears],
      formats: ['json', 'text'],
      extractionOptions: { selectors: { status: '.status' } }
    });

    assert.equal(result.success, false);
    assert.equal(result.finalUrl, `${BASE}/account`);
    assert.match(result.content.text, /Logout/);
    assert.equal(result.content.json.extracted.status, 'Logout');
    assert.equal(result.content.json.contentCapturedAt, 'failure');
    assert.ok(calls.length > 0 && calls.every((c) => typeof c.html === 'string'), 'extractContent only ever ran over captured html');
    await extractContentTool.browserProcessor?.localizationManager?.cleanup().catch(() => {});
  });

  test('a page that could not be read gives empty content and no network call', async () => {
    const extractContentTool = new ExtractContentTool();
    let calls = 0;
    extractContentTool.execute = async () => { calls++; return { content: {} }; };
    const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool, enableLogging: false });

    const result = await tool.execute({ url: `${BASE}/start`, actions: [click('#private')], formats: ['json', 'text'] });

    assert.equal(result.success, false);
    assert.equal(calls, 0);
    assert.equal(result.content.text, '');
    assert.equal(result.content.json.contentCapturedAt, 'none');
  });

  test('a chain that succeeds says contentCapturedAt "final"', async () => {
    const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool: new ExtractContentTool(), enableLogging: false });
    const result = await tool.execute({ url: `${BASE}/start`, actions: [click('#next')], formats: ['json'] });
    assert.equal(result.success, true, result.error);
    assert.equal(result.content.json.contentCapturedAt, 'final');
  });
});

describe('4.4 a move onto the site\'s error page is reported, not called a robots refusal', { skip: !browser && 'Chromium not installed' }, () => {
  const search = { type: 'click', selector: '#search', retries: 0 };

  test('the move gets a navigation entry with its trigger and status; the click is the failed action', async () => {
    const result = await executor.executeActionChain(`${BASE}/search`, {
      actions: [search, { type: 'click', selector: '#later', retries: 0 }],
      continueOnError: true,
      retryChain: 2
    });

    assert.equal(result.success, false, 'continueOnError does not run actions on the emptied page');
    assert.equal(result.results.length, 1, 'the chain stopped at the search');
    assert.equal(result.results[0].type, 'click');
    assert.equal(result.results[0].success, false);
    assert.match(result.results[0].error, /robots/i);
    assert.match(result.results[0].error, /The site answered HTTP 418: its own error or bot page\./);
    assert.equal(result.results[0].navigated, true);
    const move = result.navigations.at(-1);
    assert.equal(move.trigger, 'click');
    assert.equal(move.httpStatus, 418);
    assert.match(move.url, /\/private\/bot\?q=x$/);
    assert.equal(result.attempts.length, 1, 'a gate refusal is never replayed');
  });

  test('a browser session still gets the refusal thrown', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`${BASE}/search`);
      page.__crawlforgeGatedUrl = page.url();
      await assert.rejects(
        executor.executeActionsOnPage(page, [search]),
        (error) => error.code === 'ROBOTS_DISALLOWED' && !/HTTP 418/.test(error.message)
      );
    } finally {
      await page.close();
    }
  });
});

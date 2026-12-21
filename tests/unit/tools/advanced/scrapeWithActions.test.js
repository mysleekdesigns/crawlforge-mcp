/**
 * Unit tests: scrapeWithActions tool (real module — src/tools/advanced/ScrapeWithActionsTool.js)
 * Run: node --test tests/unit/tools/advanced/scrapeWithActions.test.js
 *
 * ScrapeWithActionsTool accepts an `actionExecutor` via constructor injection
 * (the seam the tool itself provides for testing without launching a real
 * browser), so these tests exercise the real tool end-to-end with a fake
 * ActionExecutor. extractFinalContent uses the real ExtractContentTool
 * against chainResult.finalHtml, which needs no network either (see
 * tests/unit/tools/extract/extractContent.test.js).
 *
 * See tests/unit/scrapeWithActionsRecording.test.js for the recording/replay
 * feature and the captureIntermediateStates fix reproduction tests.
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Local-loopback allowlist so ActionExecutor's real SSRF pre-flight
// (assertUrlAllowed, exercised by the browser-lifecycle tests below) doesn't
// need real DNS/network. Must be set before the first (transitive) import of
// src/constants/config.js — see tests/unit/phase3-leaks.test.js for the same
// pattern — hence the dynamic imports below instead of static top-of-file ones.
process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { ActionExecutor } = await import('../../../../src/core/ActionExecutor.js');
const { createActionQueue } = await import('../../../../src/core/browser/actionQueue.js');

function makeFakeChainResult(actions, overrides = {}) {
  const now = Date.now();
  return {
    success: true,
    results: actions.map((a, i) => ({ id: `action_${i}`, type: a.type, success: true, executionTime: 5, timestamp: now + i, description: a.description })),
    capturedStates: [],
    screenshots: [],
    finalHtml: '<html><head><title>Result Page</title></head><body><h1>Result Page</h1><p>Done.</p></body></html>',
    finalUrl: 'https://example.com',
    metadata: { finalUrl: 'https://example.com' },
    ...overrides
  };
}

function makeFakeExecutor({ onExecute } = {}) {
  return {
    executeActionChain: async (url, chainConfig, browserOptions) => {
      const actions = chainConfig.actions;
      if (onExecute) return onExecute(url, chainConfig, browserOptions);
      return makeFakeChainResult(actions);
    },
    getStats: () => ({}),
    destroy: async () => {}
  };
}

const CLICK_ACTION = { type: 'click', selector: '#btn', continueOnError: false, retries: 0, captureAfter: false, clickCount: 1, delay: 0, force: false, button: 'left' };
const WAIT_ACTION = { type: 'wait', duration: 100, continueOnError: false, retries: 0, captureAfter: false };

describe('scrapeWithActions tool (real module)', () => {
  let tool;

  beforeEach(() => {
    tool = new ScrapeWithActionsTool({ actionExecutor: makeFakeExecutor(), enableLogging: false });
  });

  test('extractionOptions.selectors are run over the post-action DOM and returned in json.extracted', async () => {
    const finalHtml = '<html><body><nav>Menu</nav><div class="example"><h3>Add/Remove Elements</h3>' +
      '<button onclick="addElement()">Add Element</button><div id="elements">' +
      '<button class="added-manually">Delete</button><button class="added-manually">Delete</button></div></div>' +
      '<div id="page-footer">Powered by Elemental Selenium</div></body></html>';
    tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({ onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml, finalUrl: url }) }),
      enableLogging: false
    });
    const result = await tool.execute({
      url: 'https://example.com/add_remove',
      actions: [CLICK_ACTION],
      formats: ['json', 'text'],
      captureScreenshots: false,
      extractionOptions: { selectors: { deleteButtons: '.added-manually', heading: 'h3', missing: '#nope' } }
    });
    assert.equal(result.success, true, result.error);
    const extracted = result.content.json.extracted;
    assert.deepEqual(extracted.deleteButtons, ['Delete', 'Delete']);
    assert.equal(extracted.heading, 'Add/Remove Elements');
    assert.equal(extracted.missing, null);
    assert.equal(result.content.json.finalContent, undefined, 'with selectors the extraction is the answer, once (fix plan 5.5)');
    // Readability reduced this tiny page to its footer; the text format must
    // still show what the actions produced.
    assert.match(result.content.text, /Add Element/);
    assert.match(result.content.text, /Delete/);
  });

  test('a normal article keeps its Readability text (no body fallback) and no extracted block', async () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) => `<p>Paragraph ${i} of a long article body with enough words to count as real content for the reader.</p>`).join('');
    const finalHtml = `<html><body><nav>Home About Contact</nav><article><h1>Long Article</h1>${paragraphs}</article><footer>Footer</footer></body></html>`;
    tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({ onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml, finalUrl: url }) }),
      enableLogging: false
    });
    const result = await tool.execute({ url: 'https://example.com/article', actions: [WAIT_ACTION], formats: ['json', 'text'], captureScreenshots: false });
    assert.equal(result.success, true, result.error);
    assert.equal(result.content.json.extracted, undefined);
    assert.equal(result.content.json.finalContent.textSource, 'main', 'a page with real main content is not replaced by body text');
    assert.match(result.content.text, /Paragraph 11/);
  });

  test('formats:["json"] alone gets the whole body when Readability kept one card (fix plan 1.5)', async () => {
    const cards = Array.from({ length: 20 }, (_, i) => `<article class="product"><h3>Book ${i}</h3><p>£${10 + i}.00</p><button>Add to basket</button></article>`).join('');
    const finalHtml = `<html><body><section>${cards}</section></body></html>`;
    tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({ onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml, finalUrl: url }) }),
      // Readability's pick on books.toscrape.com: one card.
      extractContentTool: { execute: async () => ({ success: true, content: { text: 'Book 0 £10.00 Add to basket' }, metadata: {}, extractionMethod: 'readability' }) },
      enableLogging: false
    });
    const result = await tool.execute({ url: 'https://example.com/books', actions: [WAIT_ACTION], formats: ['json'] });
    assert.equal(result.success, true, result.error);
    const finalContent = result.content.json.finalContent;
    assert.equal(finalContent.textSource, 'body');
    assert.equal(finalContent.text.match(/Add to basket/g).length, 20);
  });

  test('a successful chain with failed actions names them in warnings (fix plan 1.8)', async () => {
    tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({
        onExecute: (url, chain) => {
          const result = makeFakeChainResult(chain.actions, { finalUrl: url });
          result.results[0] = { ...result.results[0], success: false, error: 'refused' };
          result.results[1] = { ...result.results[1], success: false, error: 'refused' };
          return result;
        }
      }),
      enableLogging: false
    });
    const result = await tool.execute({
      url: 'https://example.com/',
      actions: [
        { type: 'navigate', url: 'https://example.com/a', continueOnError: true },
        { type: 'navigate', url: 'https://example.com/b', continueOnError: true },
        WAIT_ACTION
      ]
    });
    assert.equal(result.success, true, result.error);
    assert.deepEqual(result.warnings, [
      '2 of 3 actions failed and the chain went on: actionResults[0] navigate, actionResults[1] navigate'
    ]);
  });

  test('constructor wires the injected actionExecutor (no browser launched)', () => {
    assert.ok(tool.actionExecutor);
    assert.ok(tool.extractContentTool, 'a real ExtractContentTool is constructed by default');
  });

  test('happy path — click and wait actions complete successfully', async () => {
    const result = await tool.execute({
      url: 'https://example.com',
      actions: [CLICK_ACTION, WAIT_ACTION]
    });
    assert.equal(result.success, true);
    assert.equal(result.url, 'https://example.com');
    assert.equal(result.totalActions, 2);
    assert.equal(result.successfulActions, 2);
    assert.equal(result.failedActions, 0);
    assert.ok(result.content.json || result.content.text || result.content.html, 'some content format should be present');
  });

  test('a failed action is reported in actionResults without throwing', async () => {
    const executor = makeFakeExecutor({
      onExecute: (url, chainConfig) => {
        const results = chainConfig.actions.map((a, i) => ({
          id: `action_${i}`, type: a.type, success: i !== 0, executionTime: 5, timestamp: Date.now(), error: i === 0 ? 'selector not found' : undefined
        }));
        return makeFakeChainResult(chainConfig.actions, { results, success: false, error: 'selector not found' });
      }
    });
    const failTool = new ScrapeWithActionsTool({ actionExecutor: executor, enableLogging: false });
    const result = await failTool.execute({ url: 'https://example.com', actions: [CLICK_ACTION, WAIT_ACTION] });
    assert.equal(result.failedActions, 1);
    assert.equal(result.actionResults[0].error, 'selector not found');
  });

  test('missing url fails Zod validation and rejects', async () => {
    await assert.rejects(() => tool.execute({ actions: [WAIT_ACTION] }));
  });

  test('missing actions (without replayRecording) rejects with a clear message', async () => {
    await assert.rejects(() => tool.execute({ url: 'https://example.com' }), /actions is required/);
  });

  test('invalid URL rejects', async () => {
    await assert.rejects(() => tool.execute({ url: 'not-valid', actions: [WAIT_ACTION] }));
  });

  test('executor error propagates as a thrown error', async () => {
    const errExecutor = { executeActionChain: async () => { throw new Error('Browser crashed'); }, getStats: () => ({}), destroy: async () => {} };
    const errTool = new ScrapeWithActionsTool({ actionExecutor: errExecutor, enableLogging: false });
    await assert.rejects(() => errTool.execute({ url: 'https://example.com', actions: [WAIT_ACTION] }), /Browser crashed/);
  });

  test('a call over the concurrency limit waits for a slot instead of being refused', async () => {
    let releaseFirst;
    let calls = 0;
    const blockingExecutor = makeFakeExecutor({
      onExecute: async (url, chainConfig) => {
        if (++calls === 1) await new Promise((resolve) => { releaseFirst = resolve; });
        return makeFakeChainResult(chainConfig.actions);
      }
    });
    const limitedTool = new ScrapeWithActionsTool({
      actionExecutor: blockingExecutor,
      enableLogging: false,
      actionQueue: createActionQueue({ concurrency: 1, timeoutMs: 5_000 })
    });

    const firstCall = limitedTool.execute({ url: 'https://example.com', actions: [WAIT_ACTION] });
    await new Promise((r) => setTimeout(r, 10));
    const secondCall = limitedTool.execute({ url: 'https://example.com', actions: [WAIT_ACTION] });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calls, 1, 'the second chain must not start while the only slot is held');

    releaseFirst();
    const [first, second] = await Promise.all([firstCall, secondCall]);
    assert.equal(first.success, true);
    assert.equal(second.success, true);
    assert.ok(first.queued_ms < 10, `first call should not have queued (${first.queued_ms} ms)`);
    assert.ok(second.queued_ms >= 25, `second call should report its wait (${second.queued_ms} ms)`);
  });

  test('a call that waits past the queue timeout fails naming the queue depth', async () => {
    let releaseFirst;
    const blockingExecutor = makeFakeExecutor({
      onExecute: async (url, chainConfig) => {
        await new Promise((resolve) => { releaseFirst = resolve; });
        return makeFakeChainResult(chainConfig.actions);
      }
    });
    const limitedTool = new ScrapeWithActionsTool({
      actionExecutor: blockingExecutor,
      enableLogging: false,
      actionQueue: createActionQueue({ concurrency: 1, timeoutMs: 30 })
    });

    const firstCall = limitedTool.execute({ url: 'https://example.com', actions: [WAIT_ACTION] });
    await new Promise((r) => setTimeout(r, 5));
    await assert.rejects(
      () => limitedTool.execute({ url: 'https://example.com', actions: [WAIT_ACTION] }),
      /waiting for a browser slot: 1 running, 1 queued \(CRAWLFORGE_MAX_ACTION_SESSIONS=1\)/
    );

    releaseFirst();
    await firstCall;
  });

  test('processActionResults maps raw results to a stable public shape', () => {
    const raw = [{ id: 'a1', type: 'click', success: true, description: 'Click button', executionTime: 12, timestamp: 111, error: undefined, result: { ok: true }, recovered: false }];
    const mapped = tool.processActionResults(raw);
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].id, 'a1');
    assert.equal(mapped[0].type, 'click');
    assert.equal(mapped[0].success, true);
    assert.equal(mapped[0].executionTime, 12);
  });
});

/**
 * All tests above fully stub out ActionExecutor.executeActionChain (via
 * makeFakeExecutor), which is the intended seam for testing
 * ScrapeWithActionsTool without a real browser — but it also means a
 * failure between page creation and page.goto() resolving never exercises
 * the REAL cleanup code in ActionExecutor.initializePage
 * (src/core/ActionExecutor.js): a leaked page/context on every failed
 * navigation would be entirely invisible to this file. The tests below
 * construct a real ActionExecutor and fake only the one seam Playwright
 * itself would occupy (browserProcessor.initializePage), so a page.goto()
 * rejection runs through the tool's actual try/catch/finally cleanup —
 * matching the pattern used in tests/unit/phase3-leaks.test.js.
 */
/**
 * Scroll action x/y absolute coordinates (live-tested defect): a scroll action
 * given {"type":"scroll","x":0,"y":500} silently scrolled the default 100px —
 * the schemas only defined direction/distance/toElement, so Zod stripped x/y
 * and the executor fell back to the defaults. The CLI guide documents the
 * x/y form, so it must be SUPPORTED: absolute window.scrollTo(x, y) taking
 * precedence over direction/distance. No browser needed — the page object is
 * mocked; the real ActionExecutor/schemas run.
 */
describe('scroll action x/y absolute coordinates', () => {
  function makeScrollPage(calls) {
    return {
      evaluate: async (fn, args) => {
        calls.push({ method: 'evaluate', args });
        // Run the in-page function against a stubbed window to verify it
        // actually issues window.scrollTo with the given coordinates.
        const savedWindow = globalThis.window;
        globalThis.window = { scrollTo: (x, y) => calls.push({ method: 'scrollTo', x, y }) };
        try { fn(args); } finally {
          if (savedWindow === undefined) delete globalThis.window;
          else globalThis.window = savedWindow;
        }
      },
      mouse: { wheel: async (dx, dy) => calls.push({ method: 'wheel', dx, dy }) },
      // Mirrors what the executor actually calls now: page.locator(sel).first().
      // The old stub answered waitForSelector() with a scrollIntoView() method,
      // an API Playwright does not have — which is how the real scroll-to-element
      // TypeError stayed invisible to this suite.
      locator: () => ({
        first: () => ({ hover: async () => {}, scrollIntoViewIfNeeded: async () => {} })
      }),
      url: () => 'https://example.com'
    };
  }

  async function withExecutor(fn) {
    const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
    try {
      return await fn(executor);
    } finally {
      await executor.destroy();
      await executor.browserProcessor.localizationManager?.cleanup();
    }
  }

  test('x/y scrolls via window.scrollTo and reports the effective target', async () => {
    await withExecutor(async (executor) => {
      const calls = [];
      const page = makeScrollPage(calls);
      const result = await executor.executeScrollAction(page, { type: 'scroll', x: 0, y: 500 });

      assert.deepEqual(result, { scrolledTo: { x: 0, y: 500 }, mode: 'absolute' });
      assert.ok(calls.some(c => c.method === 'scrollTo' && c.x === 0 && c.y === 500), 'window.scrollTo(0, 500) must be issued in-page');
      assert.ok(!calls.some(c => c.method === 'wheel'), 'mouse.wheel (relative delta) must not be used for absolute x/y');
    });
  });

  test('x/y takes precedence over direction/distance when both are present', async () => {
    await withExecutor(async (executor) => {
      const calls = [];
      const page = makeScrollPage(calls);
      const result = await executor.executeScrollAction(page, { type: 'scroll', direction: 'down', distance: 100, y: 800 });

      assert.deepEqual(result.scrolledTo, { x: 0, y: 800 }, 'missing axis defaults to 0');
      assert.ok(!calls.some(c => c.method === 'wheel'), 'direction/distance must be ignored when x/y is present');
    });
  });

  test('direction/distance behavior is unchanged when x/y is absent', async () => {
    await withExecutor(async (executor) => {
      const calls = [];
      const page = makeScrollPage(calls);
      const result = await executor.executeScrollAction(page, { type: 'scroll', direction: 'down', distance: 250 });

      assert.deepEqual(calls, [{ method: 'wheel', dx: 0, dy: 250 }]);
      assert.equal(result.direction, 'down');
      assert.equal(result.distance, 250);
    });
  });

  test('executeActionInternal validates and executes a scroll action carrying x/y', async () => {
    await withExecutor(async (executor) => {
      const calls = [];
      const page = makeScrollPage(calls);
      const actionResult = await executor.executeActionInternal(page, { type: 'scroll', x: 0, y: 500 }, { id: 'chain_test' });

      assert.equal(actionResult.success, true, `schema must accept x/y (got error: ${actionResult.error})`);
      assert.deepEqual(actionResult.result.scrolledTo, { x: 0, y: 500 });
    });
  });

  test('tool-level Zod schema no longer strips x/y from scroll actions (defect reproduction)', async () => {
    let receivedActions;
    const executor = makeFakeExecutor({
      onExecute: (url, chainConfig) => {
        receivedActions = chainConfig.actions;
        return makeFakeChainResult(chainConfig.actions);
      }
    });
    const xyTool = new ScrapeWithActionsTool({ actionExecutor: executor, enableLogging: false });
    const result = await xyTool.execute({
      url: 'https://example.com',
      actions: [{ type: 'scroll', x: 0, y: 500 }]
    });

    assert.equal(result.success, true);
    const scroll = receivedActions.find(a => a.type === 'scroll');
    assert.equal(scroll.x, 0, 'x must survive tool-level validation');
    assert.equal(scroll.y, 500, 'y must survive tool-level validation');
  });

  test('recorder round-trips x/y on scroll actions', async () => {
    const { buildRecordedEntry, recordedEntryToAction } = await import('../../../../src/tools/advanced/scrapeWithActions/recorder.js');
    const entry = buildRecordedEntry({ type: 'scroll', x: 0, y: 500 }, 42);
    assert.equal(entry.x, 0);
    assert.equal(entry.y, 500);
    const action = recordedEntryToAction(entry);
    assert.deepEqual(action, { type: 'scroll', x: 0, y: 500 });
  });
});

describe('ActionExecutor browser lifecycle (real module — src/core/ActionExecutor.js)', () => {
  function makeFakePage({ closeTracker }) {
    const fakeContext = { close: async () => { closeTracker.contextClosed = true; closeTracker.count++; } };
    return {
      goto: async () => { throw new Error('net::ERR_CONNECTION_REFUSED'); },
      url: () => 'http://127.0.0.1/phase4-fake-page',
      content: async () => '<html></html>',
      close: async () => { closeTracker.pageClosed = true; closeTracker.count++; },
      context: () => fakeContext
    };
  }

  test('initializePage closes both the page and its owning context when page.goto() rejects', async () => {
    const executor = new ActionExecutor({ enableScreenshotOnError: false, defaultTimeout: 500 });
    const closeTracker = { pageClosed: false, contextClosed: false, count: 0 };
    executor.browserProcessor.initializePage = async () => makeFakePage({ closeTracker });

    try {
      await assert.rejects(
        () => executor.initializePage('http://127.0.0.1/phase4-fake-page', {}),
        /ERR_CONNECTION_REFUSED/
      );
      assert.equal(closeTracker.pageClosed, true, 'page.close() must be awaited when page.goto() rejects');
      assert.equal(closeTracker.contextClosed, true, 'the owning context.close() must be awaited when page.goto() rejects');
    } finally {
      await executor.destroy();
      // BrowserProcessor's constructor eagerly creates a LocalizationManager
      // whose health-check timers aren't torn down by executor.destroy() —
      // see the "bonus finding" describe block in tests/unit/phase3-leaks.test.js.
      await executor.browserProcessor.localizationManager?.cleanup();
    }
  });

  test('executeActionChain (real chain path) reports the goto failure and still closes page+context exactly once each', async () => {
    const executor = new ActionExecutor({ enableScreenshotOnError: false, defaultTimeout: 500 });
    const closeTracker = { pageClosed: false, contextClosed: false, count: 0 };
    executor.browserProcessor.initializePage = async () => makeFakePage({ closeTracker });

    try {
      // executeActionChain catches errors internally and resolves with
      // success:false (it never rejects) — see its outer try/catch, which
      // is why ScrapeWithActionsTool's fakes above return { success: false }
      // rather than throwing for a failed chain.
      const result = await executor.executeActionChain(
        'http://127.0.0.1/phase4-fake-page',
        { actions: [{ type: 'wait', duration: 10 }] }
      );
      assert.equal(result.success, false);
      assert.match(result.error, /ERR_CONNECTION_REFUSED/);
      // initializePage's own catch already closed page+context before
      // rethrowing; executeActionChain's outer finally only closes `page` if
      // it was assigned (which only happens on success), so this must be
      // exactly 2 (page once, context once) — not 4 (double-close) or 0 (leak).
      assert.equal(closeTracker.count, 2, 'page and context must each be closed exactly once, not leaked or double-closed');
    } finally {
      await executor.destroy();
      await executor.browserProcessor.localizationManager?.cleanup();
    }
  });
});

describe('scrapeWithActions — a rendered data table survives the markdown and text formats', () => {
  // coinmarketcap.com/currencies/bitcoin/historical-data/ (2026-09-04): the
  // action chain waited for the table to render, and the markdown/text formats
  // then dropped it — Readability keeps the FAQ block and the table is not in
  // its candidate. Same defect, same fixture as extractContent.test.js.
  const SP500_URL = 'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies';
  const sp500Html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../scrape/fixtures/sp500-condensed.html'), 'utf8');

  test('the post-action page keeps its table in both formats', async () => {
    const tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({ onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml: sp500Html, finalUrl: url }) }),
      enableLogging: false
    });
    const result = await tool.execute({ url: SP500_URL, actions: [WAIT_ACTION], formats: ['markdown', 'text'], captureScreenshots: false });
    assert.equal(result.success, true, result.error);
    assert.match(result.content.markdown, /^\|\s*\[MMM\]\([^)]+\)\s*\|/m, "3M's row renders as a pipe-table row");
    assert.match(result.content.text, /MMM \| 3M/, 'text keeps the row with its cells delimited');
  });
});

describe('scrapeWithActions — extractionOptions.selectors keep table structure', () => {
  // coinmarketcap.com/currencies/bitcoin/historical-data/ (2026-09-04): a
  // `table` selector came back as one string with every cell run together —
  // "DateOpen*HighLowClose**VolumeMarket CapSep 03, 2026$77,300.17…" — which
  // is what cheerio's .text() does. Rows and cells need delimiters.
  const HISTORY_HTML = `<html><body><nav>Menu</nav><div id="wrap"><h2>Bitcoin Price History</h2>
<table><thead><tr><th>Date</th><th>Open*</th><th>High</th></tr></thead>
<tbody><tr><td>Sep 03, 2026</td><td>$77,300.17</td><td>$82,262.21</td></tr>
<tr><td>Sep 02, 2026</td><td>$77,402.14</td><td>$77,737.55</td></tr></tbody></table>
<p>* Earliest data in range</p></div></body></html>`;

  function toolWith(finalHtml) {
    return new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({ onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml, finalUrl: url }) }),
      enableLogging: false
    });
  }

  test('a table, a row, and an element wrapping a table are delimited; other selectors are unchanged', async () => {
    const result = await toolWith(HISTORY_HTML).execute({
      url: 'https://example.com/history',
      actions: [WAIT_ACTION],
      formats: ['json'],
      captureScreenshots: false,
      extractionOptions: { selectors: { table: 'table', body: 'tbody', firstRow: 'tbody tr:first-child', wrapper: '#wrap', dates: 'tbody td:first-child', heading: 'h2' } }
    });
    assert.equal(result.success, true, result.error);
    const x = result.content.json.extracted;
    assert.equal(x.table, 'Date | Open* | High\nSep 03, 2026 | $77,300.17 | $82,262.21\nSep 02, 2026 | $77,402.14 | $77,737.55');
    assert.equal(x.body, 'Sep 03, 2026 | $77,300.17 | $82,262.21\nSep 02, 2026 | $77,402.14 | $77,737.55', 'a row group renders only its own rows');
    assert.equal(x.firstRow, 'Sep 03, 2026 | $77,300.17 | $82,262.21');
    assert.equal(x.wrapper, 'Bitcoin Price History\nDate | Open* | High\nSep 03, 2026 | $77,300.17 | $82,262.21\nSep 02, 2026 | $77,402.14 | $77,737.55\n* Earliest data in range');
    assert.deepEqual(x.dates, ['Sep 03, 2026', 'Sep 02, 2026'], 'a multi-match selector still returns an array of cell strings');
    assert.equal(x.heading, 'Bitcoin Price History');
  });
});

// Fix plan 1.3 (SCRAPE_WITH_ACTIONS_FIX_PLAN): clicking a radio sets the
// `.checked` property, which page.content() never serializes, so `:checked`
// matched the HTML defaults, not what the actions did (httpbin /forms/post).
describe('scrapeWithActions — :checked and option:checked reflect the live form state', () => {
  const FORM_HTML = `<html><body><form>
<input name="custname" value="">
<input type="radio" name="size" value="small" checked>
<input type="radio" name="size" value="medium">
<input type="checkbox" name="topping" value="bacon" checked>
<input type="checkbox" name="topping" value="onion">
<select name="drink"><option value="tea" selected>Tea</option><option value="coffee">Coffee</option></select>
</form></body></html>`;
  // What the live page reported after clicking size=medium, topping=onion,
  // unticking bacon and choosing coffee.
  const LIVE = [
    { tag: 'input', value: 'Ada' },
    { tag: 'input', value: 'small', checked: false },
    { tag: 'input', value: 'medium', checked: true },
    { tag: 'input', value: 'bacon', checked: false },
    { tag: 'input', value: 'onion', checked: true },
    { tag: 'select', value: 'coffee', selected: [1] }
  ];
  const SELECTORS = {
    sizeChecked: 'input[name=size]:checked@value',
    toppingChecked: 'input[name=topping][checked]@value',
    drink: 'select[name=drink] option:checked@value',
    name: 'input[name=custname]@value'
  };

  async function run(finalFormValues) {
    const tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({
        onExecute: (url, chain) => makeFakeChainResult(chain.actions, { finalHtml: FORM_HTML, finalUrl: url, finalFormValues })
      }),
      enableLogging: false
    });
    const result = await tool.execute({
      url: 'https://example.com/form',
      actions: [WAIT_ACTION],
      formats: ['json'],
      extractionOptions: { selectors: SELECTORS }
    });
    assert.equal(result.success, true, result.error);
    return result.content.json.extracted;
  }

  test('the state after the actions, not the HTML defaults', async () => {
    const x = await run(LIVE);
    assert.equal(x.sizeChecked, 'medium');
    assert.equal(x.toppingChecked, 'onion');
    assert.equal(x.drink, 'coffee');
    assert.equal(x.name, 'Ada');
  });

  test('a control-count mismatch leaves the HTML defaults alone', async () => {
    const x = await run(LIVE.slice(0, 5));
    assert.equal(x.sizeChecked, 'small');
    assert.equal(x.toppingChecked, 'bacon');
    assert.equal(x.drink, 'tea');
  });
});

// Phase 0 (ACTIONS_EMBEDDED_STATE_FIX_PLAN 0.1 / 0.3): the chain config the
// tool hands the executor, and the per-attempt report it passes back. The
// executor is stubbed, so `attempt`/`attempts` come from the stub, not from
// ActionExecutor.
describe('Phase 0 — retries off by default, screenshotOnError forwarded, attempts reported', () => {
  function captureChain(overrides) {
    let seen;
    const tool = new ScrapeWithActionsTool({
      actionExecutor: makeFakeExecutor({
        onExecute: (url, chain) => { seen = chain; return makeFakeChainResult(chain.actions, overrides); }
      }),
      enableLogging: false
    });
    return { tool, chain: () => seen };
  }

  test('maxRetries defaults to 0, so a failed chain is not replayed at double cost', async () => {
    const { tool, chain } = captureChain();
    await tool.execute({ url: 'https://example.com', actions: [WAIT_ACTION], captureScreenshots: false });
    assert.equal(chain().retryChain, 0);
  });

  test('screenshotOnError:false reaches the chain config', async () => {
    const { tool, chain } = captureChain();
    await tool.execute({ url: 'https://example.com', actions: [WAIT_ACTION], captureScreenshots: false, screenshotOnError: false });
    assert.equal(chain().screenshotOnError, false);
  });

  test('attempt and attempts pass through, each attempt as a summary', async () => {
    const now = Date.now();
    const first = [{ id: 'a1', type: 'wait', success: false, error: 'timeout', executionTime: 5, timestamp: now, result: { raw: true } }];
    const second = [{ id: 'a2', type: 'wait', success: true, executionTime: 5, timestamp: now + 1, result: {} }];
    const { tool } = captureChain({
      results: second,
      attempt: 2,
      attempts: [
        { attempt: 1, success: false, error: 'timeout', results: first },
        { attempt: 2, success: true, results: second }
      ]
    });
    const result = await tool.execute({ url: 'https://example.com', actions: [WAIT_ACTION], captureScreenshots: false, maxRetries: 1 });
    assert.equal(result.attempt, 2);
    assert.equal(result.attempts.length, 2);
    assert.deepEqual(result.attempts[0], {
      attempt: 1, success: false, error: 'timeout', actionsExecuted: 1, successfulActions: 0, failedActions: 1,
      failedAction: { index: 0, type: 'wait', error: 'timeout' } // fix plan 4.11
    });
    assert.deepEqual(result.attempts[1], { attempt: 2, success: true, actionsExecuted: 1, successfulActions: 1, failedActions: 0 });
    assert.equal(result.actionResults[0].id, 'a2', 'the reported attempt\'s action results are in actionResults');
  });

  // R24 4.4: every attempt carried a copy of its action results, so the
  // reported attempt's came back twice — once here, once in actionResults.
  test('action results appear once, in actionResults, never again under attempts', async () => {
    const { tool } = captureChain();
    const result = await tool.execute({ url: 'https://example.com', actions: [WAIT_ACTION], captureScreenshots: false });
    assert.equal(result.attempt, 1);
    assert.equal(result.attempts.length, 1);
    assert.equal('results' in result.attempts[0], false);
    assert.equal(result.attempts[0].actionsExecuted, 1);
    assert.equal(result.actionResults.length, 1);
  });
});

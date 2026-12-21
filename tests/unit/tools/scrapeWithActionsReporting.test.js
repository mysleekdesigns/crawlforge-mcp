/**
 * scrape_with_actions fix plan, Phase 4.7-4.11: what the chain did is
 * reported.
 * Run: node --test --test-force-exit tests/unit/tools/scrapeWithActionsReporting.test.js
 *
 *   - 4.7 a click waited out for Crawl-delay carries pacedMs; the gate's
 *     warnings (a respect_robots override) reach `warnings`;
 *   - 4.8 navigations[0] and navigate entries carry `ms`;
 *   - 4.9 navigate entries carry trigger "navigate";
 *   - 4.10 attempts[] agrees with a failing verdict;
 *   - 4.11 each failed attempt names its failing action.
 *
 * Real Chromium against a local fixture server for 4.7-4.9 (skips without
 * the binary); stub executors for 4.10 and 4.11.
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { ActionExecutor } = await import('../../../src/core/ActionExecutor.js');
const { _resetHostRateLimiter } = await import('../../../src/utils/hostRateLimiter.js');
const { _resetRobotsGate } = await import('../../../src/utils/robotsGate.js');

let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
} catch {
  browser = null;
}

const PAGES = {
  '/start': '<html><head><title>Start</title></head><body><a id="next" href="/two">Two</a></body></html>',
  '/two': '<html><head><title>Two</title></head><body><p id="x">two</p></body></html>',
  '/private': '<html><head><title>Private</title></head><body><p id="x">private</p></body></html>'
};
const server = http.createServer((req, res) => {
  if (req.url === '/robots.txt') {
    res.setHeader('content-type', 'text/plain');
    res.end('User-agent: *\nCrawl-delay: 1\nDisallow: /private\n');
    return;
  }
  res.setHeader('content-type', 'text/html');
  res.end(PAGES[req.url] || '<html><body>not a fixture</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
if (browser) executor.browserProcessor.initializePage = async () => browser.newPage();
const stubExtract = { execute: async ({ html }) => ({ content: { text: html ? 'page' : '' } }) };

after(async () => {
  if (browser) await browser.close();
  server.close();
  await executor.destroy().catch(() => {});
  await executor.browserProcessor.localizationManager?.cleanup().catch(() => {});
});

describe('4.7-4.9 pacing, gate warnings and navigation entries', { skip: !browser && 'Chromium not installed' }, () => {
  test('a click waited out for Crawl-delay carries pacedMs; a wait carries none', async () => {
    _resetHostRateLimiter();
    _resetRobotsGate();
    const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool: stubExtract, enableLogging: false });
    const result = await tool.execute({
      url: `${BASE}/start`,
      actions: [{ type: 'wait', duration: 10 }, { type: 'click', selector: '#next', retries: 0 }],
      formats: ['text']
    });
    assert.equal(result.success, true, result.error);
    assert.equal(result.actionResults[0].pacedMs, undefined);
    assert.ok(result.actionResults[1].pacedMs >= 700, `paced ${result.actionResults[1].pacedMs} ms`);
  });

  test('a respect_robots override is reported in warnings', async () => {
    const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool: stubExtract, enableLogging: false });
    const result = await tool.execute({
      url: `${BASE}/private`, actions: [{ type: 'wait', duration: 10 }], formats: ['text'], respect_robots: false
    });
    assert.equal(result.success, true, result.error);
    assert.ok(result.warnings?.some((w) => /respect_robots was disabled/.test(w)), JSON.stringify(result.warnings));
  });

  test('the initial load and a navigate carry ms; the navigate carries its trigger', async () => {
    const result = await executor.executeActionChain(`${BASE}/start`, {
      actions: [{ type: 'navigate', url: `${BASE}/two`, retries: 0 }]
    });
    assert.equal(result.success, true, result.error);
    assert.equal(typeof result.navigations[0].ms, 'number');
    assert.equal(result.navigations[0].trigger, undefined, 'index 0 is the only entry without a trigger');
    assert.equal(result.navigations[1].trigger, 'navigate');
    assert.equal(typeof result.navigations[1].ms, 'number');
  });
});

/** A tool over a stub executor that returns `chainResult`. */
function stubTool(chainResult) {
  const actionExecutor = { executeActionChain: async () => chainResult };
  const queue = { run: (fn) => fn() };
  return new ScrapeWithActionsTool({ actionExecutor, extractContentTool: stubExtract, actionQueue: queue, enableLogging: false });
}

describe('4.10-4.11 attempts', () => {
  test('a chain that ran every action onto a DataDome page: attempts[0] says it failed, and why', async () => {
    const tool = stubTool({
      success: true,
      url: 'https://shop.example/',
      finalUrl: 'https://shop.example/',
      finalHtml: '<html><head><title>shop.example</title></head><body><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe></body></html>',
      navigationStatus: 403,
      results: [{ type: 'wait', success: true }],
      navigations: [{ url: 'https://shop.example/', finalUrl: 'https://shop.example/', httpStatus: 403 }],
      attempts: [{ attempt: 1, success: true, results: [{ type: 'wait', success: true }] }],
      screenshots: []
    });
    const result = await tool.execute({ url: 'https://shop.example/', actions: [{ type: 'wait', duration: 10 }] });
    assert.equal(result.success, false);
    assert.equal(result.attempts[0].success, false);
    assert.equal(result.attempts[0].blocked?.vendor, 'datadome');
    assert.equal(typeof result.attempts[0].error, 'string');
  });

  test('each failed attempt names the action that stopped it', async () => {
    const miss = { type: 'wait', success: false, error: 'wait on selector "#never": timed out' };
    const tool = stubTool({
      success: false,
      url: 'https://books.example/',
      error: 'Action failed: wait on selector "#never": timed out',
      results: [{ type: 'click', success: true }, miss],
      navigations: [],
      attempt: 2,
      attempts: [
        { attempt: 1, success: false, error: 'x', results: [{ type: 'click', success: true }, miss] },
        { attempt: 2, success: false, error: 'x', results: [{ type: 'click', success: true }, miss] }
      ],
      screenshots: []
    });
    const result = await tool.execute({ url: 'https://books.example/', actions: [{ type: 'wait', duration: 10 }], maxRetries: 1 });
    assert.equal(result.attempts.length, 2);
    for (const attempt of result.attempts) {
      assert.deepEqual(attempt.failedAction, { index: 1, type: 'wait', error: miss.error });
    }
  });

  test('a successful attempt names no failed action', async () => {
    const tool = stubTool({
      success: true,
      url: 'https://ok.example/',
      finalHtml: '<html><head><title>OK</title></head><body><p>a real page with enough text to read as the page</p></body></html>',
      navigationStatus: 200,
      results: [{ type: 'wait', success: true }],
      navigations: [],
      attempts: [{ attempt: 1, success: true, results: [{ type: 'wait', success: true }] }],
      screenshots: []
    });
    const result = await tool.execute({ url: 'https://ok.example/', actions: [{ type: 'wait', duration: 10 }] });
    assert.equal(result.success, true, result.error);
    assert.equal(result.attempts[0].failedAction, undefined);
  });
});

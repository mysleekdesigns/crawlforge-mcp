/**
 * scrape_with_actions fix plan, Phase 4.5: a chain stops before its first
 * action when the initial load is a wall or an HTTP error, unless
 * continueOnError asks for the actions anyway.
 * Run: node --test --test-force-exit tests/unit/actionExecutorInitialNavHalt.test.js
 *
 * Real Chromium against a local fixture server (skips without the binary).
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ActionExecutor } = await import('../../src/core/ActionExecutor.js');

let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
} catch {
  browser = null;
}

const DATADOME = '<iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe>';
const ROUTES = {
  '/forbidden': [403, '<html><head><title>Forbidden</title></head><body><p id="x">Access denied</p></body></html>'],
  '/walled': [200, `<html><head><title>example</title></head><body>${DATADOME}<p id="x">x</p></body></html>`],
  '/ok': [200, '<html><head><title>OK</title></head><body><p id="x">hello</p></body></html>'],
  // A challenge served as 403 that reloads into the page inside the wall-grace window.
  '/challenge': [403, `<html><head><title>example</title></head><body>${DATADOME}
<script>setTimeout(() => location.replace('/ok'), 300)</script></body></html>`]
};

let requests = [];
const server = http.createServer((req, res) => {
  requests.push(req.url);
  if (req.url === '/robots.txt') { res.end(''); return; }
  const [status, body] = ROUTES[req.url] || [404, 'not a fixture'];
  res.writeHead(status, { 'content-type': 'text/html' });
  res.end(body);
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

const readX = { type: 'wait', selector: '#x', timeout: 2000, retries: 0 };
const chain = (extra = {}) => ({ actions: [readX], stopOnUnusableInitialLoad: true, ...extra });

describe('4.5 an unusable initial load stops the chain', { skip: !browser && 'Chromium not installed' }, () => {
  test('a 403 stops it before any action runs', async () => {
    const result = await executor.executeActionChain(`${BASE}/forbidden`, chain());
    assert.equal(result.success, false);
    assert.match(result.error, /The initial page load answered HTTP 403/);
    assert.equal(result.results.length, 0);
    assert.equal(result.navigationStatus, 403);
    assert.match(result.finalHtml, /Access denied/, 'the page is still returned (4.1)');
  });

  test('continueOnError runs the actions anyway', async () => {
    const result = await executor.executeActionChain(`${BASE}/forbidden`, chain({ continueOnError: true }));
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].success, true);
  });

  test('a named wall on a 200 stops it', async () => {
    const result = await executor.executeActionChain(`${BASE}/walled`, chain());
    assert.equal(result.success, false);
    assert.match(result.error, /reached a datadome bot wall/);
    assert.equal(result.results.length, 0);
  });

  test('a 200 page runs', async () => {
    const result = await executor.executeActionChain(`${BASE}/ok`, chain());
    assert.equal(result.success, true, result.error);
    assert.equal(result.results.length, 1);
  });

  test('a 403 challenge that reloads into the page within the grace window runs', async () => {
    const result = await executor.executeActionChain(`${BASE}/challenge`, chain());
    assert.equal(result.success, true, result.error);
    assert.equal(result.navigations[0].blocked, undefined);
    assert.equal(result.navigationStatus, 200, 'the status was re-read after the reload');
  });

  test('the chain is not replayed with retryChain', async () => {
    requests = [];
    const result = await executor.executeActionChain(`${BASE}/forbidden`, chain({ retryChain: 2 }));
    assert.equal(result.success, false);
    assert.equal(requests.filter((u) => u === '/forbidden').length, 1, 'loaded once');
  });

  test('without the flag (scrape\'s renders) a 403 page is still read', async () => {
    const result = await executor.executeActionChain(`${BASE}/forbidden`, { actions: [readX] });
    assert.equal(result.success, true, result.error);
  });
});

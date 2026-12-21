/**
 * Unit tests: the human-behaviour simulator is scoped to stealth pages.
 * Run: node --test --test-force-exit tests/unit/core/actionExecutorHumanScope.test.js
 *
 * Fix plan 1.1 (SCRAPE_WITH_ACTIONS_FIX_PLAN.md). The stealth manager keeps
 * its simulator from the first stealth chain (or stealth_mode call) until
 * cleanup, and ActionExecutor used to read it off the manager for every
 * click, type and scroll. So after one stealth call, every plain chain on the
 * shared executor got simulated input: a below-the-fold link clicked at a
 * point outside the window (no navigation), and ~190 ms/char typing.
 *
 * Real Chromium against a local server; skips when Chromium isn't installed.
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ActionExecutor } = await import('../../../src/core/ActionExecutor.js');
const { HumanBehaviorSimulator } = await import('../../../src/utils/HumanBehaviorSimulator.js');

let chromium;
let browser = null;
try {
  ({ chromium } = await import('playwright'));
  browser = await chromium.launch();
} catch {
  browser = null; // no browser binary available: the whole file skips
}

const PAGES = {
  // The link sits below a 2000 px spacer, outside a 720 px viewport.
  '/list': `<html><body style="margin:0">
<div style="height:2000px">spacer</div>
<a id="next" href="/page2">Next</a>
<input id="q" oninput="echo.textContent = this.value"><div id="echo"></div>
</body></html>`,
  '/page2': '<html><body><h1 id="page2marker">Page Two</h1></body></html>'
};

const server = http.createServer((req, res) => {
  if (req.url === '/robots.txt') {
    res.setHeader('content-type', 'text/plain');
    res.end('User-agent: *\nAllow: /\n');
    return;
  }
  res.setHeader('content-type', 'text/html');
  res.end(PAGES[req.url] || '<html><body>not a fixture</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  if (browser) await browser.close();
  server.close();
});

/** A simulator whose every method records the call and does nothing. */
function spySimulator() {
  const calls = [];
  const sim = {};
  for (const name of ['simulateClick', 'simulateTyping', 'simulateScroll', 'simulateReadingTime', 'simulateIdlePeriod']) {
    sim[name] = async () => { calls.push(name); };
  }
  sim.calls = calls;
  return sim;
}

/**
 * Real ActionExecutor with the browser-launch seam replaced and a stand-in
 * stealth manager holding `simulator`, as a stealth_mode call leaves it.
 */
async function withExecutor(simulator, fn) {
  const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
  executor.browserProcessor.initializePage = async () => browser.newPage({ viewport: { width: 1280, height: 720 } });
  executor.browserProcessor.releaseStealthPage = async (page) => { await page.close().catch(() => {}); };
  executor.browserProcessor.stealthManager = {
    humanBehaviorSimulator: simulator,
    initializeHumanBehaviorSimulator: async () => simulator,
    bypassCloudflareChallenge: async () => {},
    handleRecaptcha: async () => {},
    simulateRealisticMouseMovements: async () => {},
    simulateNaturalScrolling: async () => {}
  };
  try {
    return await fn(executor);
  } finally {
    await executor.destroy().catch(() => {});
    await executor.browserProcessor.localizationManager?.cleanup().catch(() => {});
  }
}

const STEALTH = { stealthMode: { enabled: true } };
const CLICK_NEXT = [
  { type: 'click', selector: '#next', retries: 0 },
  { type: 'wait', selector: '#page2marker', condition: 'visible', timeout: 5000 }
];

describe('1.1: the simulator stays on stealth pages', { skip: !browser && 'Chromium not installed' }, () => {
  test('a plain chain after a stealth chain uses standard input', async () => {
    const sim = spySimulator();
    await withExecutor(sim, async (executor) => {
      // The stealth chain does use the simulator (the spy never clicks, so
      // nothing navigates and the wait is left out).
      const stealth = await executor.executeActionChain(`${BASE}/list`, {
        actions: [{ type: 'click', selector: '#next', retries: 0 }]
      }, STEALTH);
      assert.equal(stealth.success, true, stealth.error);
      assert.deepEqual(sim.calls, ['simulateClick']);
      sim.calls.length = 0;

      const plain = await executor.executeActionChain(`${BASE}/list`, { actions: CLICK_NEXT });
      assert.equal(plain.success, true, plain.error);
      assert.deepEqual(sim.calls, [], 'the plain chain never touched the simulator');
      const moved = plain.navigations.find((n) => n.trigger === 'click');
      assert.ok(moved, 'navigations: ' + JSON.stringify(plain.navigations));
      assert.match(moved.finalUrl || moved.url, /\/page2$/);
    });
  });

  test('a simulator left on the manager (stealth_mode) does not slow plain typing', async () => {
    const sim = spySimulator();
    await withExecutor(sim, async (executor) => {
      const started = Date.now();
      const result = await executor.executeActionChain(`${BASE}/list`, {
        actions: [{ type: 'type', selector: '#q', text: 'sixteen-chars-ok' }]
      });
      const elapsed = Date.now() - started;
      assert.equal(result.success, true, result.error);
      assert.deepEqual(sim.calls, []);
      const typeMs = result.results[0].duration ?? result.results[0].executionTime ?? elapsed;
      assert.ok(typeMs < 1000, 'type took ' + typeMs + 'ms');
    });
  });

  test('position or force on a stealth page takes the locator click', async () => {
    const sim = spySimulator();
    await withExecutor(sim, async (executor) => {
      const result = await executor.executeActionChain(`${BASE}/list`, {
        actions: [{ type: 'click', selector: '#next', force: true, retries: 0 }, CLICK_NEXT[1]]
      }, STEALTH);
      assert.equal(result.success, true, result.error);
      assert.deepEqual(sim.calls, []);
    });
  });

  test('a stealth chain with the real simulator reaches the off-screen link', async () => {
    const sim = new HumanBehaviorSimulator();
    await withExecutor(sim, async (executor) => {
      const result = await executor.executeActionChain(`${BASE}/list`, { actions: CLICK_NEXT }, STEALTH);
      assert.equal(result.success, true, result.error);
      assert.ok(result.navigations.some((n) => n.trigger === 'click'), JSON.stringify(result.navigations));
    });
  });
});

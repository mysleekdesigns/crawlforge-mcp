/**
 * scrape_with_actions fix plan, 7.2: JavaScript dialogs are answered and
 * reported. Run: node --test --test-force-exit tests/unit/tools/scrapeWithActionsDialogs.test.js
 *
 *   - alert, confirm and prompt raised by clicks are dismissed and recorded as
 *     `dialogs` on the action that raised them ({type, message, handled});
 *   - a beforeunload guard is accepted, so a link click still navigates;
 *   - a dialog raised while the page loads goes on navigations[0];
 *   - a message is cut to 500 characters;
 *   - browser_session act reports them the same way.
 *
 * Real Chromium against a local fixture server (skips without the binary).
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { BrowserSessionTool } = await import('../../../src/tools/advanced/BrowserSessionTool.js');
const { BrowserSessionStore } = await import('../../../src/core/browser/SessionStore.js');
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
  // the-internet's /javascript_alerts, in short.
  '/alerts': `<html><head><title>Alerts</title></head><body>
<button id="alert" onclick="alert('I am a JS Alert'); result.textContent = 'alerted'">Alert</button>
<button id="confirm" onclick="result.textContent = 'You clicked: ' + (confirm('I am a JS Confirm') ? 'Ok' : 'Cancel')">Confirm</button>
<button id="prompt" onclick="result.textContent = 'You entered: ' + prompt('I am a JS prompt')">Prompt</button>
<button id="long" onclick="alert('x'.repeat(800))">Long</button>
<p id="result"></p>
</body></html>`,
  '/guard': `<html><head><title>Editor</title></head><body>
<a id="away" href="/away">Leave</a>
<script>window.addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = ''; });</script>
</body></html>`,
  '/away': '<html><head><title>Away</title></head><body><h1>Left the editor</h1></body></html>',
  '/onload': '<html><head><title>Hello</title></head><body><h1>Loaded</h1><script>alert(\'hello on load\')</script></body></html>'
};

const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(PAGES[req.url] || '<html><body>not a fixture</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
if (browser) executor.browserProcessor.initializePage = async () => browser.newPage();
const extractContentTool = new ExtractContentTool();
const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool, enableLogging: false });

after(async () => {
  if (browser) await browser.close();
  server.close();
  await executor.destroy().catch(() => {});
  await executor.browserProcessor.localizationManager?.cleanup().catch(() => {});
  await extractContentTool.browserProcessor?.localizationManager?.cleanup().catch(() => {});
});

const click = (selector) => ({ type: 'click', selector, retries: 0 });

describe('7.2 JavaScript dialogs', { skip: !browser && 'Chromium not installed' }, () => {
  test('alert, confirm and prompt are dismissed and named on the action that raised them', async () => {
    const result = await tool.execute({
      url: `${BASE}/alerts`,
      actions: [click('#alert'), click('#confirm'), click('#prompt'), { type: 'wait', duration: 50 }],
      formats: ['text']
    });
    assert.equal(result.success, true, result.error);
    assert.deepEqual(result.actionResults.slice(0, 3).map((r) => r.dialogs), [
      [{ type: 'alert', message: 'I am a JS Alert', handled: 'dismissed' }],
      [{ type: 'confirm', message: 'I am a JS Confirm', handled: 'dismissed' }],
      [{ type: 'prompt', message: 'I am a JS prompt', handled: 'dismissed' }]
    ]);
    assert.equal(result.actionResults[3].dialogs, undefined);
    assert.match(result.content.text, /You entered: null/);
  });

  test('a beforeunload guard is accepted, so the link click still navigates', async () => {
    const result = await tool.execute({ url: `${BASE}/guard`, actions: [click('#away')], formats: ['text'] });
    assert.equal(result.success, true, result.error);
    assert.equal(result.finalUrl, `${BASE}/away`);
    assert.match(result.content.text, /Left the editor/);
    assert.equal(result.actionResults[0].navigated, true);
    assert.deepEqual(result.actionResults[0].dialogs?.map((d) => [d.type, d.handled]), [['beforeunload', 'accepted']]);
  });

  test('a dialog raised while the page loads goes on the initial navigation', async () => {
    const result = await tool.execute({ url: `${BASE}/onload`, actions: [{ type: 'wait', duration: 50 }], formats: ['text'] });
    assert.equal(result.success, true, result.error);
    assert.deepEqual(result.navigations[0].dialogs, [{ type: 'alert', message: 'hello on load', handled: 'dismissed' }]);
    assert.match(result.content.text, /Loaded/);
  });

  test('a long message is cut to 500 characters', async () => {
    const result = await tool.execute({ url: `${BASE}/alerts`, actions: [click('#long')], formats: ['text'] });
    assert.equal(result.actionResults[0].dialogs[0].message.length, 500);
  });

  test('browser_session act reports the dialogs its actions raised', async () => {
    const store = new BrowserSessionStore();
    const session = new BrowserSessionTool({ store, actionExecutor: executor, extractContentTool, enableLogging: false });
    try {
      const opened = await session.execute({ operation: 'open', url: `${BASE}/alerts` });
      const acted = await session.execute({ operation: 'act', session_id: opened.sessionId, actions: [click('#confirm')] });
      assert.deepEqual(acted.actionResults[0].dialogs, [{ type: 'confirm', message: 'I am a JS Confirm', handled: 'dismissed' }]);
      const closed = await session.execute({ operation: 'close', session_id: opened.sessionId });
      assert.equal(closed.success, true);
    } finally {
      await store.destroy();
    }
  });
});

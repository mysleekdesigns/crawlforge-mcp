/**
 * scrape_with_actions fix plan, Phase 4.6: what the chain would be refused in
 * its browser slot is refused before it takes one.
 * Run: node --test --test-force-exit tests/unit/scrapeWithActionsPreflight.test.js
 *
 * A recording stub queue counts run() calls: an SSRF target, a URL robots.txt
 * disallows, a blocklisted host and an executeJavaScript chain never reach it;
 * respect_robots:false and a server set not to respect robots do. The
 * pre-check reuses the cached robots.txt and writes no compliance event.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;
delete process.env.ALLOW_JAVASCRIPT_EXECUTION;

const { ScrapeWithActionsTool } = await import('../../src/tools/advanced/ScrapeWithActionsTool.js');
const { browserPreflightCheck, browserPreflight, _resetRobotsGate, _robotsFetchCount } = await import('../../src/utils/robotsGate.js');
const { _setBlockedHostsForTests } = await import('../../src/utils/hostBlocklist.js');
const { setComplianceAuditSink, _resetComplianceAudit } = await import('../../src/utils/complianceAudit.js');
const { _resetHostRateLimiter } = await import('../../src/utils/hostRateLimiter.js');
const { config } = await import('../../src/constants/config.js');

const server = http.createServer((req, res) => {
  if (req.url === '/robots.txt') {
    res.setHeader('content-type', 'text/plain');
    res.end('User-agent: *\nDisallow: /private\n');
    return;
  }
  res.setHeader('content-type', 'text/html');
  res.end('<html><body><p>page</p></body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

after(() => server.close());

/** A queue that records run() and never launches a browser. */
function makeTool() {
  const queue = { runs: 0, run(fn) { this.runs++; return fn(); } };
  const actionExecutor = {
    executeActionChain: async (url) => ({ success: true, url, results: [], navigations: [], attempts: [], screenshots: [] })
  };
  const extractContentTool = { execute: async () => ({ content: {} }) };
  const tool = new ScrapeWithActionsTool({ actionExecutor, extractContentTool, actionQueue: queue, enableLogging: false });
  return { tool, queue };
}

const wait = [{ type: 'wait', duration: 10 }];

describe('4.6 refusals before the queue', () => {
  beforeEach(() => {
    _resetRobotsGate();
    _resetHostRateLimiter?.();
  });

  test('an SSRF target never takes a slot', async () => {
    const { tool, queue } = makeTool();
    const started = Date.now();
    const result = await tool.execute({ url: 'http://169.254.169.254/latest/meta-data/', actions: wait });
    assert.equal(queue.runs, 0);
    assert.equal(result.success, false);
    assert.match(result.error, /SSRF Protection/);
    assert.equal(result.queued_ms, 0);
    assert.ok(Date.now() - started < 1000);
  });

  test('a URL robots.txt disallows never takes a slot', async () => {
    const { tool, queue } = makeTool();
    const result = await tool.execute({ url: `${BASE}/private`, actions: wait });
    assert.equal(queue.runs, 0);
    assert.equal(result.success, false);
    assert.match(result.error, /robots\.txt/);
    assert.deepEqual(result.actionResults, []);
    assert.equal(result.queued_ms, 0);
  });

  test('a blocklisted host never takes a slot', async () => {
    _setBlockedHostsForTests(['127.0.0.1']);
    try {
      const { tool, queue } = makeTool();
      const result = await tool.execute({ url: `${BASE}/`, actions: wait });
      assert.equal(queue.runs, 0);
      assert.match(result.error, /blocklist/i);
    } finally {
      _setBlockedHostsForTests(null);
    }
  });

  test('an executeJavaScript chain is refused when JavaScript is off', async () => {
    const { tool, queue } = makeTool();
    const result = await tool.execute({ url: `${BASE}/`, actions: [{ type: 'executeJavaScript', script: '1' }] });
    assert.equal(queue.runs, 0);
    assert.match(result.error, /JavaScript execution is disabled/);
    assert.deepEqual(result.screenshots, [], 'no page, so no error screenshot');
    assert.deepEqual(result.navigations, []);
  });

  test('an executeJavaScript action that may fail is let through', async () => {
    const { tool, queue } = makeTool();
    await tool.execute({ url: `${BASE}/`, actions: [{ type: 'executeJavaScript', script: '1', continueOnError: true }] });
    assert.equal(queue.runs, 1);
  });

  test('respect_robots:false takes a slot', async () => {
    const { tool, queue } = makeTool();
    await tool.execute({ url: `${BASE}/private`, actions: wait, respect_robots: false });
    assert.equal(queue.runs, 1);
  });

  test('a server set not to respect robots takes a slot', async () => {
    const saved = config.crawling.respectRobots;
    config.crawling.respectRobots = false;
    try {
      const { tool, queue } = makeTool();
      await tool.execute({ url: `${BASE}/private`, actions: wait });
      assert.equal(queue.runs, 1);
    } finally {
      config.crawling.respectRobots = saved;
    }
  });

  test('the pre-check and the in-slot gate fetch robots.txt once between them', async () => {
    const before = _robotsFetchCount();
    await browserPreflightCheck(`${BASE}/`);
    await browserPreflight(`${BASE}/`, { tool: 'scrape_with_actions' });
    assert.equal(_robotsFetchCount() - before, 1);
  });

  test('the pre-check writes no compliance event', async () => {
    const rows = [];
    setComplianceAuditSink((row) => rows.push(row));
    try {
      await browserPreflightCheck(`${BASE}/private`, { respectRobots: false });
      await browserPreflightCheck(`${BASE}/`);
      assert.deepEqual(rows, []);
    } finally {
      _resetComplianceAudit();
    }
  });
});

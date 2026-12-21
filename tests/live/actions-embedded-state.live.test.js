/**
 * Live regression harness for scrape_with_actions and extract_embedded_state
 * (ACTIONS_EMBEDDED_STATE_FIX_PLAN.md, Phase 6): the 2026-09-29 review battery,
 * re-run against what Phases 0–5 fixed; plus extract_links and extract_text
 * (Part 2, Phase E5) against what Phases E1–E3 fixed.
 *
 * Run by hand, never in CI (it needs the network, Chromium and Camoufox):
 *
 *   CRAWLFORGE_LIVE=1 node --test --test-force-exit tests/live/actions-embedded-state.live.test.js
 *
 * Without CRAWLFORGE_LIVE=1 every case is skipped. CI runs only tests/unit, so
 * this file is never picked up there either way.
 *
 * Every call goes over real MCP stdio (SDK Client + StdioClientTransport
 * spawning this repo's server.js), not execute(): the screenshot strip and the
 * output-schema check live in server.js and only this path exercises them.
 * The server gets CACHE_ENABLE_DISK=false so a cached response cannot pass for
 * a live one, and the creator secret from the gitignored .env so the run
 * spends no credits.
 *
 * Each case asserts the success flag, an elapsed-time ceiling, that no
 * screenshot base64 came back inline, and for embedded state the `found`
 * names. A target that is down, slow to load, rate-limited or newly walled is
 * a SKIP, not a FAIL; only a violated assertion fails.
 *
 * The extract_links + extract_text cases (fix plan Phase E5) run each target
 * through both tools on both surfaces: MCP over the same stdio client, and
 * REST with POST ${CRAWLFORGE_REST_URL}/api/v1/tools/<tool> (default
 * https://www.crawlforge.dev) carrying CRAWLFORGE_API_KEY from .env as a
 * Bearer token. The REST cases spend real production credits (about 20 for
 * the set: 1 per page, 6 per ecosia escalation, 0 for a failure), one call
 * each and no retries, and skip when CRAWLFORGE_API_KEY is unset. Run only
 * them with:
 *
 *   CRAWLFORGE_LIVE=1 node --test --test-force-exit --test-name-pattern='extract_(links|text)' tests/live/actions-embedded-state.live.test.js
 *
 * The "fix plan 2026-12-21 repro chains" block (SCRAPE_WITH_ACTIONS_FIX_PLAN.md,
 * Phase 8) re-runs that day's live test chains against what Phases 1 and 3-7
 * fixed. All MCP, no credits. Run only them with:
 *
 *   CRAWLFORGE_LIVE=1 node --test --test-force-exit --test-name-pattern='fix plan 2026-12-21' tests/live/actions-embedded-state.live.test.js
 *
 * Compliance: every call takes the default robots-respecting path (bing.com's
 * /search is disallowed for CrawlForge, so that case asserts the refusal), the
 * cases run one at a time, and the logins are the sites' published demo
 * credentials.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Client } from '@modelcontextprotocol/client';

const REPO = resolve(import.meta.dirname, '..', '..');
const LIVE = process.env.CRAWLFORGE_LIVE === '1';
const THE_INTERNET = 'https://the-internet.herokuapp.com';
// the-internet's Heroku host intermittently holds a request for 30 s (plain
// Playwright and curl hit it too, 2026-10-03), and a login is two page loads.
// The ceiling there allows two stalled loads; the timing regressions are
// asserted per action instead.
const SLOW_HOST = 75000;

/** Down, throttled, slow or walled targets: not a regression. */
const TRANSIENT =
  /timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|\b(403|429|500|502|503|504)\b|too many requests|service unavailable|rate limit|bot wall|served a challenge page/i;

/** A JPEG or PNG screenshot that escaped the resource strip (Phase 0.4). */
const INLINE_SCREENSHOT = /(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]{500,}/;

let client;

/**
 * One tools/call. Returns { r, text, ms, isError }; skips the test when the
 * target, not the tool, is what failed, unless `skipTargetFailures` is false
 * (the extract cases judge those themselves). Asserts the ceiling and the
 * absence of inline screenshot bytes on every call.
 */
async function call(t, name, args, ceilingMs, { skipTargetFailures = true } = {}) {
  const started = Date.now();
  let result;
  try {
    result = await client.callTool({ name, arguments: args }, { timeout: ceilingMs + 60000 });
  } catch (error) {
    if (TRANSIENT.test(error.message)) return t.skip(`target unavailable: ${error.message.slice(0, 160)}`);
    throw error;
  }
  const ms = Date.now() - started;
  const text = result.content?.[0]?.text ?? '';
  let r = result.structuredContent;
  if (!r) {
    try { r = JSON.parse(text); } catch { r = null; }
  }

  // A fetch the target refused, or a chain whose page never loaded, says
  // nothing about the tool. A chain's own action timeouts are not in this set:
  // they are what several cases assert, and their text ("Timeout 3000ms
  // exceeded") would otherwise match TRANSIENT; a chain whose page failed to
  // load is caught by pageFailure instead.
  const actionFailure = /^Action failed:/.test(r?.error || '');
  const fetchFailure = result.isError && !actionFailure && !/robots\.txt/.test(text) && TRANSIENT.test(text);
  const pageFailure = r?.success === false &&
    (/page\.goto|net::ERR_/.test(r.error || '') || [429, 500, 502, 503, 504].includes(r.httpStatus));
  if (skipTargetFailures && (fetchFailure || pageFailure)) {
    return t.skip(`target unavailable: ${(r?.error || text).slice(0, 160)}`);
  }

  assert.ok(!INLINE_SCREENSHOT.test(text), 'screenshot base64 came back inline');
  assert.ok(ms <= ceilingMs, `took ${ms} ms, ceiling ${ceilingMs} ms`);
  return { r, text, ms, isError: !!result.isError };
}

const foundNames = (r) => (r?.found || []).map((f) => f.name);

/** The pre-fetch gate's refusals (the website's REFUSAL_CODES): compliance, not a regression. */
const REST_REFUSALS = new Set(['ROBOTS_DISALLOWED', 'CRAWL_DELAY', 'HOST_BLOCKED', 'HOST_BACKOFF']);

/** What a success carried, for the run's diagnostics. */
const extracted = (d) =>
  (d?.links ? `${d.links.length} links` : `${d?.text?.length ?? 0} chars`) +
  (d?.escalated !== undefined ? `, escalated=${d.escalated}${d.stealth ? ` via ${d.stealth.engine}` : ''}` : '');

/**
 * One call to an extract tool on one surface, as { ok, data, error, vendor,
 * refused, down } for the cases to judge: `vendor` names a wall, `refused` is
 * a robots or gate refusal, `down` a target that timed out, could not be
 * reached or answered 429/5xx. MCP goes over the stdio client (creator mode,
 * no credits); REST spends production credits, one call, no retry.
 */
async function extractCall(t, surface, tool, args, ceilingMs) {
  if (surface === 'MCP') {
    const res = await call(t, tool, args, ceilingMs, { skipTargetFailures: false });
    if (!res) return null;
    const firstLine = res.text.split('\n')[0];
    t.diagnostic(`MCP ${res.isError ? `error: ${firstLine.slice(0, 200)}` : `ok ${extracted(res.r)}`}, ${res.ms} ms`);
    return {
      ok: !res.isError,
      data: res.r,
      error: res.text,
      vendor: res.r?.blocked?.vendor ?? firstLine.match(/: ([\w-]+) served a challenge page/)?.[1],
      refused: /robots\.txt/.test(firstLine),
      down: res.isError && TRANSIENT.test(firstLine) && !/served a challenge page/.test(firstLine)
    };
  }

  if (!process.env.CRAWLFORGE_API_KEY) return t.skip('CRAWLFORGE_API_KEY not set: no REST call');
  const started = Date.now();
  let response;
  try {
    // Read here, not at load: `before` loads .env.
    const restUrl = process.env.CRAWLFORGE_REST_URL ?? 'https://www.crawlforge.dev';
    response = await fetch(`${restUrl}/api/v1/tools/${tool}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.CRAWLFORGE_API_KEY}` },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(ceilingMs + 60000)
    });
  } catch (error) {
    return t.skip(`REST unreachable: ${error.message.slice(0, 160)}`);
  }
  const body = await response.json().catch(() => ({}));
  const ms = Date.now() - started;
  const code = body.error?.code;
  t.diagnostic(
    `REST ${response.status}${code ? ` ${code}: ${body.error.message?.slice(0, 160)}` : ` ${extracted(body.data)}`}` +
    `${body.blocked ? ` blocked.vendor=${body.blocked.vendor}` : ''}, ${body.credits_used ?? 0} credits, ${ms} ms`
  );
  assert.ok(ms <= ceilingMs, `took ${ms} ms, ceiling ${ceilingMs} ms`);
  return {
    ok: response.status === 200 && body.success === true,
    data: body.data,
    error: `HTTP ${response.status} ${code}: ${body.error?.message}`,
    status: response.status,
    code,
    vendor: body.blocked?.vendor,
    refused: REST_REFUSALS.has(code),
    down: code === 'FETCH_FAILED' || code === 'FETCH_TIMEOUT' ||
      (code === 'UPSTREAM_HTTP' && [429, 500, 502, 503, 504].includes(response.status))
  };
}

/** A success holds what the tool extracts: at least `minLinks` links, or text. */
function assertExtracted(tool, data, minLinks = 1) {
  if (tool === 'extract_links') {
    assert.ok(Array.isArray(data?.links), 'no links array');
    assert.ok(data.links.length >= minLinks, `${data.links.length} links`);
  } else {
    assert.ok(data?.text?.trim().length > 0, 'no text');
  }
}

describe('scrape_with_actions + extract_embedded_state, live', { skip: LIVE ? false : 'set CRAWLFORGE_LIVE=1 to run' }, () => {
  before(async () => {
    dotenv.config({ path: resolve(REPO, '.env'), quiet: true });
    if (!process.env.CRAWLFORGE_CREATOR_SECRET) {
      throw new Error('CRAWLFORGE_CREATOR_SECRET missing from .env — the harness would spend credits');
    }
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['server.js'],
      cwd: REPO,
      env: { ...process.env, CACHE_ENABLE_DISK: 'false' },
      stderr: 'pipe'
    });
    client = new Client({ name: 'actions-embedded-state-live', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);
  });

  after(async () => {
    await client?.close();
  });

  describe('scrape_with_actions', () => {
    test('the-internet login', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: `${THE_INTERNET}/login`,
        formats: ['text'],
        actions: [
          { type: 'type', selector: '#username', text: 'tomsmith' },
          { type: 'type', selector: '#password', text: 'SuperSecretPassword!' },
          { type: 'click', selector: 'button[type="submit"]' },
          { type: 'wait', selector: '#flash' }
        ]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.match(res.r.content.text, /You logged into a secure area/);
      assert.match(res.r.finalUrl, /\/secure$/);
      assert.ok(!res.text.includes('SuperSecretPassword!'), 'the typed password came back (3.1)');
    });

    test('a click on a missing selector fails once, inside its timeout (0.1)', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.saucedemo.com/',
        formats: ['text'],
        actions: [{ type: 'click', selector: '#never-there', timeout: 4000 }]
      }, 30000);
      if (!res) return;
      assert.equal(res.r.success, false);
      assert.equal(res.r.attempts.length, 1, 'maxRetries defaults to 0');
      const click = res.r.actionResults.find((a) => a.type === 'click');
      assert.ok(click.executionTime < 6000, `click took ${click.executionTime} ms (20.8 s before Phase 0)`);
    });

    test('the-internet dynamic loading: click, then wait for the rendered element', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: `${THE_INTERNET}/dynamic_loading/2`,
        formats: ['text'],
        actions: [
          { type: 'click', selector: '#start button' },
          { type: 'wait', selector: '#finish', condition: 'visible' }
        ]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.match(res.r.content.text, /Hello World!/);
    });

    test('the-internet hovers: the caption shows on hover', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: `${THE_INTERNET}/hovers`,
        formats: ['text'],
        actions: [
          { type: 'hover', selector: '.figure' },
          { type: 'wait', selector: '.figcaption', condition: 'visible' }
        ]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
    });

    test('the-internet iframe: the snapshot lists the controls inside the frame (2.2)', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: `${THE_INTERNET}/iframe`,
        formats: ['text'],
        actions: [{ type: 'snapshot' }]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      const snap = res.r.actionResults[0].result;
      assert.equal(snap.source, 'aria');
      assert.match(snap.tree, /\[button\] "Bold"/);
    });

    test('the-internet shadowdom: snapshot runs and the slotted text is read', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: `${THE_INTERNET}/shadowdom`,
        formats: ['text'],
        actions: [{ type: 'snapshot', interactiveOnly: false }]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.equal(res.r.actionResults[0].result.source, 'aria');
      assert.match(res.r.content.text, /In a list!/);
    });

    test('saucedemo login reaches the inventory; a jpeg screenshot is published as a resource', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.saucedemo.com/',
        formats: ['text'],
        actions: [
          { type: 'type', selector: '#user-name', text: 'standard_user' },
          { type: 'type', selector: '#password', text: 'secret_sauce' },
          { type: 'click', selector: '#login-button' },
          { type: 'wait', selector: '.inventory_list' },
          { type: 'screenshot', format: 'jpeg', quality: 50 }
        ]
      }, 30000);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.match(res.r.content.text, /Sauce Labs Backpack/);
      assert.match(res.r.screenshots?.[0]?.resourceUri ?? '', /^crawlforge:\/\/screenshot\//);
    });

    test('quotes.toscrape infinite scroll loads a second page', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://quotes.toscrape.com/scroll',
        formats: ['text'],
        actions: [
          { type: 'wait', selector: '.quote' },
          { type: 'scroll', direction: 'down', distance: 5000 },
          { type: 'wait', selector: '.quote:nth-of-type(11)', timeout: 10000 }
        ]
      }, 30000);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
    });

    test('scrapingcourse load-more button adds products', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.scrapingcourse.com/button-click',
        formats: ['text'],
        actions: [
          { type: 'click', selector: '#load-more-btn' },
          { type: 'wait', selector: '.product-item:nth-of-type(13)', timeout: 10000 }
        ]
      }, 30000);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
    });

    test('bing search: the move to /search is refused by robots.txt', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.bing.com/',
        formats: ['text'],
        actions: [
          { type: 'type', selector: '#sb_form_q', text: 'playwright aria snapshot' },
          { type: 'press', key: 'Enter' },
          { type: 'wait', selector: '#b_results' }
        ]
      }, 30000);
      if (!res) return;
      assert.equal(res.isError, true, 'a robots refusal is an error result (not charged)');
      assert.equal(res.r.success, false);
      assert.match(res.r.error, /robots\.txt on www\.bing\.com disallows/);
    });

    test('theguardian: a ref taken before a navigate is refused as stale', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.theguardian.com/international',
        formats: ['text'],
        actions: [
          { type: 'snapshot' },
          { type: 'navigate', url: 'https://www.theguardian.com/world' },
          { type: 'click', selector: '@e3' }
        ]
      }, 45000);
      if (!res) return;
      assert.equal(res.r.success, false);
      assert.match(res.r.error, /Stale element ref @e3/);
      // The page text takes the result over 40,000 chars, and the over-cap
      // shape keeps only scalars, so the counts stand in for actionResults.
      assert.equal(res.r.successfulActions, 2, 'snapshot and navigate succeeded');
    });

    test('ecosia on the stealth browser, consent rejected: passes or names the wall', async (t) => {
      const res = await call(t, 'scrape_with_actions', {
        url: 'https://www.ecosia.org/',
        formats: ['text'],
        browserOptions: { stealth: true, consent: 'reject' },
        actions: [{ type: 'snapshot' }]
      }, 60000);
      if (!res) return;
      if (res.r.blocked) {
        // Never success:true on a wall (Phase 5).
        assert.equal(res.r.success, false);
        assert.ok(res.r.blocked.vendor, 'a wall is reported with its vendor');
        return t.skip(`walled by ${res.r.blocked.vendor} on ${res.r.engine}`);
      }
      assert.equal(res.r.success, true, res.r.error);
      const tree = res.r.actionResults[0].result.tree;
      assert.match(tree, /\[textbox\] "Search the web/);
      assert.doesNotMatch(tree, /Accept all/, 'the consent banner was answered before the snapshot');
    });
  });

  // SCRAPE_WITH_ACTIONS_FIX_PLAN.md Phase 8: the 2026-12-21 repro chains,
  // asserting what Phases 1 and 3-7 fixed. Order matters in the first case:
  // the stealth chain runs before the plain one in the same server process.
  describe('scrape_with_actions, fix plan 2026-12-21 repro chains', () => {
    const Q = 'https://quotes.toscrape.com';
    const EMAIL = 'ada.lovelace@example.com';
    const PHONE = '+1 555 123 4567';
    const QUOTES_LOGIN = {
      fields: [{ selector: '#username', value: 'tester' }, { selector: '#password', value: 'cf-live-secret-pw' }],
      submitSelector: 'input[type=submit]'
    };
    const swa = (t, args, ceilingMs = 45000) => call(t, 'scrape_with_actions', args, ceilingMs);

    test('quotes /js/: a stealth chain, then a plain one, both click through to page 2 (1.1)', async (t) => {
      const chain = {
        url: `${Q}/js/`,
        formats: ['json'],
        extractionOptions: { selectors: { next: 'li.next a@href' } },
        actions: [
          { type: 'wait', selector: 'li.next a', condition: 'visible' },
          { type: 'click', selector: 'li.next a' },
          { type: 'wait', selector: 'li.previous a', condition: 'visible', timeout: 10000 }
        ]
      };
      const stealth = await swa(t, { ...chain, browserOptions: { stealth: true, engine: 'chromium' } }, 60000);
      if (!stealth) return;
      if (stealth.r.blocked) return t.skip(`stealth chain walled by ${stealth.r.blocked.vendor}`);
      const plain = await swa(t, chain);
      if (!plain) return;
      for (const [label, res] of [['stealth', stealth], ['plain', plain]]) {
        assert.equal(res.r.success, true, `${label}: ${res.r.error}`);
        assert.match(res.r.finalUrl, /\/js\/page\/2\/$/, label);
        assert.ok(res.r.navigations.some((n) => n.trigger === 'click'), `${label}: no click navigation`);
      }
      // The leaked simulator typed about 190 ms per character; a plain type is fast.
      const typed = await swa(t, {
        url: `${Q}/login`,
        actions: [{ type: 'type', selector: '#username', text: 'sixteen-chars-ok' }]
      });
      if (!typed) return;
      assert.equal(typed.r.success, true, typed.r.error);
      assert.ok(typed.r.actionResults[0].executionTime < 1000, `typing took ${typed.r.actionResults[0].executionTime} ms`);
    });

    test('Hacker News: the More link reaches page 2; the crawl-delay wait is reported (1.1, 4.7)', async (t) => {
      const res = await swa(t, {
        url: 'https://news.ycombinator.com/',
        formats: ['json'],
        extractionOptions: { selectors: { more: 'a.morelink@href' } },
        actions: [{ type: 'wait', duration: 100 }, { type: 'click', selector: 'a.morelink', retries: 0 }]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.match(res.r.finalUrl, /[?&]p=2\b/);
      const paced = res.r.actionResults.reduce((ms, a) => ms + (a.pacedMs || 0), 0);
      t.diagnostic(`pacedMs ${paced}`);
      if (paced > 0) {
        assert.ok((res.r.warnings || []).some((w) => /crawl delay/.test(w)), 'a paced chain names the crawl delay');
      }
    });

    test('the-internet login, wrong password: the reload is a second navigation (1.2)', async (t) => {
      const res = await swa(t, {
        url: `${THE_INTERNET}/login`,
        formats: ['json'],
        extractionOptions: { selectors: { flash: '#flash' } },
        actions: [
          { type: 'type', selector: '#username', text: 'tomsmith' },
          { type: 'type', selector: '#password', text: 'wrong-password' },
          { type: 'click', selector: 'button[type=submit]' }
        ]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.equal(res.r.navigations.length, 2);
      assert.equal(res.r.navigations[1].trigger, 'click');
      assert.match(res.r.content.json.extracted.flash, /Your password is invalid/);
    });

    test('quotes formAutoFill login reaches / with no field values in the result (1.1, 3.1)', async (t) => {
      const res = await swa(t, {
        url: `${Q}/login`,
        formats: ['text'],
        actions: [{ type: 'wait', duration: 200 }],
        formAutoFill: QUOTES_LOGIN
      });
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.equal(res.r.finalUrl, `${Q}/`);
      assert.match(res.r.content.text, /Logout/);
      assert.ok(!res.text.includes('cf-live-secret-pw'), 'a formAutoFill value came back');
    });

    test('quotes formAutoFill login, then a missing wait: the failure shows the page it failed on (4.1)', async (t) => {
      const res = await swa(t, {
        url: `${Q}/login`,
        formats: ['json', 'text'],
        extractionOptions: { selectors: { logout: 'a[href="/logout"]' } },
        // In a chain of waits only, formAutoFill goes after the waits (5.8);
        // the scroll puts the fill first, so the wait fails on the logged-in page.
        actions: [
          { type: 'scroll', direction: 'down', amount: 200 },
          { type: 'wait', selector: '#never-xyz', timeout: 3000, retries: 0 }
        ],
        formAutoFill: QUOTES_LOGIN
      });
      if (!res) return;
      assert.equal(res.r.success, false);
      assert.equal(res.r.finalUrl, `${Q}/`);
      assert.match(res.r.content.text, /Logout/);
      assert.match(res.r.content.json.extracted.logout, /Logout/);
      assert.equal(res.r.content.json.contentCapturedAt, 'failure');
    });

    test('httpbin form: radio and checkbox state reach selectors; typed text is not echoed (1.3, 3.1)', async (t) => {
      const res = await swa(t, {
        url: 'https://httpbin.org/forms/post',
        formats: ['json'],
        extractionOptions: {
          selectors: { sizeChecked: 'input[name=size]:checked@value', toppingChecked: 'input[name=topping]:checked@value' }
        },
        actions: [
          { type: 'type', selector: 'input[name=custname]', text: 'hunter2pass' },
          { type: 'click', selector: 'input[name=size][value=medium]' },
          { type: 'click', selector: 'input[name=topping][value=onion]' }
        ]
      });
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.deepEqual(res.r.content.json.extracted, { sizeChecked: 'medium', toppingChecked: 'onion' });
      assert.equal(res.r.actionResults[0].result.typedChars, 11);
      assert.ok(!res.text.includes('hunter2pass'), 'the typed text came back');
    });

    test('httpbin form echo: a submitted radio and checkbox reach /post', async (t) => {
      const res = await swa(t, {
        url: 'https://httpbin.org/forms/post',
        formats: ['text'],
        actions: [
          { type: 'click', selector: 'input[name=size][value=medium]' },
          { type: 'click', selector: 'input[name=topping][value=onion]' },
          { type: 'click', selector: 'form button' },
          { type: 'wait', selector: 'pre', timeout: 15000 }
        ]
      });
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.match(res.r.finalUrl, /\/post$/);
      assert.match(res.r.content.text, /"size":\s*"medium"/);
      assert.match(res.r.content.text, /"topping":\s*"onion"/);
    });

    test('type into an h3 fails fast and names it (3.2)', async (t) => {
      const res = await swa(t, {
        url: `${THE_INTERNET}/dropdown`,
        actions: [{ type: 'type', selector: 'h3', text: 'nope' }]
      }, SLOW_HOST);
      if (!res) return;
      assert.equal(res.r.success, false);
      const typed = res.r.actionResults[0];
      assert.match(typed.error, /h3/i);
      assert.ok(typed.executionTime < 1000, `type took ${typed.executionTime} ms`);
      // The not_editable step, not the selector or stealth one.
      assert.match(res.r.next_step || '', /cannot take text/);
    });

    test('Wikipedia search through a snapshot ref (5.6)', async (t) => {
      const url = 'https://en.wikipedia.org/wiki/Main_Page';
      const snap = await swa(t, { url, actions: [{ type: 'snapshot', maxNodes: 20 }] });
      if (!snap) return;
      assert.equal(snap.r.success, true, snap.r.error);
      const line = snap.r.actionResults[0].result.tree.split('\n')
        .find((l) => /\[(searchbox|combobox|textbox)\] "Search Wikipedia/.test(l));
      assert.ok(line, 'no search box in the first 20 snapshot nodes');
      const ref = line.match(/@e\d+/)[0];
      const res = await swa(t, {
        url,
        formats: ['json'],
        extractionOptions: { selectors: { heading: '#firstHeading' } },
        actions: [
          { type: 'snapshot', maxNodes: 20 },
          { type: 'type', selector: ref, text: 'Ada Lovelace', retries: 0 },
          { type: 'press', key: 'Enter' },
          { type: 'wait', selector: '#firstHeading', timeout: 15000 }
        ]
      });
      if (!res) return;
      if (res.r.success === false && /replaced after the snapshot/.test(res.r.error || '')) {
        // The plan's other accepted outcome: the stale-ref error, which tells the caller to re-snapshot.
        assert.match(res.r.next_step || '', /snapshot/);
        return t.diagnostic(`stale ref ${ref}: ${res.r.error.slice(0, 160)}`);
      }
      assert.equal(res.r.success, true, res.r.error);
      assert.equal(res.r.content.json.extracted.heading, 'Ada Lovelace');
    });

    for (const [engine, browserOptions] of [
      ['Chromium', { consent: 'reject' }],
      ['camoufox', { stealth: true, engine: 'camoufox', consent: 'reject' }]
    ]) {
      test(`the Guardian, consent "reject" on ${engine}: the Sourcepoint wall is opted out`, async (t) => {
        const res = await swa(t, {
          url: 'https://www.theguardian.com/international',
          formats: ['json'],
          extractionOptions: { selectors: { h1: 'h1' }, includeLinks: false },
          browserOptions,
          actions: [{ type: 'wait', duration: 500 }]
        }, 60000);
        if (!res) return;
        if (res.r.blocked) return t.skip(`walled by ${res.r.blocked.vendor} on ${res.r.engine}`);
        assert.equal(res.r.success, true, res.r.error);
        // Sourcepoint shows the wall by region: none served is not a regression.
        if (res.r.consent?.action === 'none') return t.skip('no consent wall was served to this IP');
        assert.match(res.r.consent?.cmp || '', /sourcepoint/i, JSON.stringify(res.r.consent));
        assert.equal(res.r.consent.action, 'optOut', JSON.stringify(res.r.consent));
      });
    }

    test('Amazon search on stealth Chromium returns the results page (site dependent)', async (t) => {
      const res = await swa(t, {
        url: 'https://www.amazon.com/s?k=usb+c+cable',
        formats: ['text'],
        browserOptions: { stealth: true, engine: 'chromium' },
        actions: [{ type: 'wait', duration: 1500 }],
        max_inline_chars: 500000
      }, 60000);
      if (!res) return;
      if (res.r.blocked) return t.skip(`walled by ${res.r.blocked.vendor} on ${res.r.engine}`);
      assert.equal(res.r.success, true, res.r.error);
      assert.equal(res.r.navigations[0].httpStatus, 200);
      assert.ok(res.r.content.text.length > 5000, `${res.r.content.text.length} chars of text`);
    });

    test('GitHub search: refused by robots.txt before the browser queue (4.6)', async (t) => {
      const res = await swa(t, {
        url: 'https://github.com/search?q=crawlforge',
        actions: [{ type: 'wait', duration: 100 }]
      }, 5000);
      if (!res) return;
      assert.equal(res.isError, true);
      assert.equal(res.r.success, false);
      assert.match(res.r.error, /robots\.txt/);
      assert.equal(res.r.queued_ms, 0);
    });

    test('executeJavaScript: refused before the queue, with no page load and the do-not-retry step (1.7, 4.6)', async (t) => {
      const res = await swa(t, {
        url: 'https://example.com/',
        actions: [{ type: 'executeJavaScript', script: 'document.title' }]
      }, 5000);
      if (!res) return;
      assert.equal(res.r.success, false);
      assert.equal(res.r.queued_ms, 0);
      assert.ok(!res.r.screenshots?.length, 'an error screenshot was taken');
      assert.ok(!res.r.navigations?.length, 'the page was loaded');
      assert.match(res.r.next_step, /turned off on this server/);
    });

    test('redact_pii on the httpbin form: no raw email or phone inline or through read_result (3.3)', async (t) => {
      const res = await swa(t, {
        url: 'https://httpbin.org/forms/post',
        formats: ['json'],
        extractionOptions: {
          selectors: { email: 'input[name=custemail]@value', tel: 'input[name=custtel]@value', comments: 'textarea@value' }
        },
        actions: [
          { type: 'type', selector: 'input[name=custemail]', text: EMAIL },
          { type: 'type', selector: 'input[name=custtel]', text: PHONE },
          { type: 'type', selector: 'textarea[name=comments]', text: `call ${PHONE} or mail ${EMAIL}` }
        ],
        redact_pii: true,
        max_inline_chars: 1000
      });
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.ok(res.r.redaction?.count > 0, 'nothing was redacted');
      const leaks = (text) => [EMAIL, PHONE].filter((v) => text.includes(v));
      assert.deepEqual(leaks(res.text), [], 'inline');
      if (!res.r.result_handle) return;
      for (const path of ['content.json', 'actionResults']) {
        const read = await call(t, 'read_result', { handle: res.r.result_handle, operation: 'json_path', path }, 15000);
        if (!read) return;
        assert.equal(read.isError, false, read.text.slice(0, 200));
        assert.deepEqual(leaks(read.text), [], `read_result ${path}`);
      }
    });

    test('quotes /scroll at max_inline_chars 3000: the response fits, navigations stay inline (6.1)', async (t) => {
      const res = await swa(t, {
        url: `${Q}/scroll`,
        actions: [
          { type: 'scroll', direction: 'down', amount: 3000 }, { type: 'wait', duration: 1200 },
          { type: 'scroll', direction: 'down', amount: 3000 }, { type: 'wait', duration: 1200 }
        ],
        max_inline_chars: 3000
      });
      if (!res) return;
      assert.equal(res.r.success, true, res.r.error);
      assert.ok(res.text.length <= 3000, `${res.text.length} chars sent`);
      assert.equal(res.r.truncated, true);
      assert.ok(Array.isArray(res.r.navigations), 'navigations not inline');
      assert.ok(Array.isArray(res.r.actionResults), 'actionResults not inline');
      const read = await call(t, 'read_result', { handle: res.r.result_handle, operation: 'json_path', path: 'navigations' }, 15000);
      if (!read) return;
      assert.equal(read.isError, false, read.text.slice(0, 200));
      assert.deepEqual(read.r.value, res.r.navigations);
    });
  });

  describe('extract_embedded_state', () => {
    // keys_only keeps each response small; `found` is the assertion.
    const CASES = [
      ['ticketmaster', 'https://www.ticketmaster.com/discover/concerts', ['next_data']],
      ['nike', 'https://www.nike.com/w/mens-shoes-nik1zy7ok', ['next_data']],
      ['nextjs.org (RSC rows)', 'https://nextjs.org/', ['next_f', 'data_rows']],
      ['tiktok', 'https://www.tiktok.com/explore', ['json_scripts']],
      ['github', 'https://github.com/vercel/next.js', ['json_scripts']],
      ['remix', 'https://remix.run/', ['json_scripts']],
      ['angular', 'https://angular.dev/', ['json_scripts']],
      ['svelte.dev (SvelteKit)', 'https://svelte.dev/', ['sveltekit_data']]
    ];

    for (const [label, url, expected] of CASES) {
      test(`${label}: found ${expected.join(', ')}`, async (t) => {
        const res = await call(t, 'extract_embedded_state', { url, keys_only: true }, 30000);
        if (!res) return;
        assert.equal(res.isError, false, res.text.slice(0, 300));
        const names = foundNames(res.r);
        for (const name of expected) assert.ok(names.includes(name), `found: ${names.join(', ') || 'none'}`);
      });
    }

    test('coinmarketcap: path resolves to the live price', async (t) => {
      const res = await call(t, 'extract_embedded_state', {
        url: 'https://coinmarketcap.com/currencies/bitcoin/',
        path: 'next_data.props.pageProps.detailRes.detail.statistics.price'
      }, 30000);
      if (!res) return;
      assert.deepEqual(foundNames(res.r), ['next_data']);
      assert.equal(typeof res.r.data, 'number');
      assert.ok(res.r.data > 0);
    });

    test('nuxt.com: __NUXT_DATA__ decoded to objects (4.1)', async (t) => {
      const res = await call(t, 'extract_embedded_state', { url: 'https://nuxt.com/', path: 'nuxt_data.state' }, 30000);
      if (!res) return;
      assert.ok(foundNames(res.r).includes('nuxt_data'));
      assert.equal(typeof res.r.data, 'object');
      assert.ok(res.r.data && !Array.isArray(res.r.data), 'state is an object, not a devalue index array');
    });

    test('producthunt: an over-cap result is a preview within max_inline_chars (3.1)', async (t) => {
      const res = await call(t, 'extract_embedded_state', { url: 'https://www.producthunt.com/', max_inline_chars: 3000 }, 30000);
      if (!res) return;
      const names = foundNames(res.r);
      for (const name of ['next_f', 'apollo_ssr_transport']) assert.ok(names.includes(name), `found: ${names.join(', ')}`);
      assert.ok(res.r.result_handle, 'the full result is kept under a handle');
      // The limit is in characters of the result's compact JSON. The text on
      // the wire is pretty-printed, and _cost is added by the billing wrapper
      // after the result was shaped, so neither counts.
      const inline = JSON.stringify({ ...res.r, _cost: undefined }).length;
      assert.ok(inline <= 3000, `inline result is ${inline} chars`);
    });

    test('youtube watch page: ytInitialData and the player response, plain fetch (4.2)', async (t) => {
      const res = await call(t, 'extract_embedded_state', {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        path: 'yt_initial_player_response.videoDetails.title'
      }, 30000);
      if (!res) return;
      const names = foundNames(res.r);
      for (const name of ['yt_initial_data', 'yt_initial_player_response']) assert.ok(names.includes(name), `found: ${names.join(', ')}`);
      assert.match(res.r.data, /Never Gonna Give You Up/);
    });
  });

  describe('extract_links + extract_text, MCP and REST (Phase E5)', () => {
    // An httpstat.us instance (robots.txt 404) that holds the response for
    // `sleep` ms, up to 30 s. httpbin's /delay stops at 10 s, inside the 15 s
    // ladder timeout since Phase E2, so it no longer times out.
    const SLOW_URL = 'https://tools-httpstatus.pickup-services.com/200?sleep=25000';
    const PDF_URL = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

    /** A page the plain fetch reads: down, refused or newly walled is a skip. */
    const expectPage = (minLinks) => (tool) => (t, o) => {
      if (!o.ok && (o.refused || o.down || o.vendor)) return t.skip(`target unavailable: ${o.error.slice(0, 160)}`);
      assert.ok(o.ok, o.error);
      assertExtracted(tool, o.data, minLinks);
    };

    const CASES = [
      // example.com's page has had no <a> since 2026-10 at the latest: an
      // empty links array is the right answer there.
      ['example.com', { url: 'https://example.com/' }, 30000, expectPage(0)],
      // Its 341 links (2026-12) are over the 40,000-char default inline limit.
      ['wikipedia', { url: 'https://en.wikipedia.org/wiki/Web_scraping', max_inline_chars: 200000 }, 30000, expectPage(1)],
      ['bbc news', { url: 'https://www.bbc.com/news' }, 30000, expectPage(1)],
      // walmart answered this network a 444 F5 page before (E1) and a 200
      // since, so the block is never required: content, or a named wall.
      ['walmart: content or a named block', { url: 'https://www.walmart.com/' }, 30000, (tool) => (t, o) => {
        if (o.ok) return assertExtracted(tool, o.data);
        if (o.vendor) return t.diagnostic(`named block: ${o.vendor}`);
        if (o.refused || o.down) return t.skip(`target unavailable: ${o.error.slice(0, 160)}`);
        assert.fail(`neither content nor a named block: ${o.error.slice(0, 300)}`);
      }],
      ['ecosia escalate:true returns the page', { url: 'https://www.ecosia.org/', escalate: true }, 60000, (tool) => (t, o) => {
        if (!o.ok && (o.refused || o.down || o.vendor)) return t.skip(`still walled or down after escalation: ${o.error.slice(0, 160)}`);
        assert.ok(o.ok, o.error);
        assertExtracted(tool, o.data);
        assert.equal(typeof o.data.escalated, 'boolean', 'a caller who asked to escalate is told whether it ran');
      }],
      ['a PDF is UNSUPPORTED_CONTENT_TYPE', { url: PDF_URL }, 30000, () => (t, o, surface) => {
        if (o.refused || o.down) return t.skip(`target unavailable: ${o.error.slice(0, 160)}`);
        assert.equal(o.ok, false);
        assert.match(o.error, /UNSUPPORTED_CONTENT_TYPE/);
        if (surface === 'REST') assert.equal(o.status, 415);
      }],
      ['a slow host times out at 15 s', { url: SLOW_URL }, 40000, () => (t, o, surface) => {
        if (o.refused) return t.skip(o.error.slice(0, 160));
        assert.equal(o.ok, false, 'the host answered inside the 15 s timeout');
        if (surface === 'REST') {
          if (o.code !== 'FETCH_TIMEOUT' && o.down) return t.skip(`target unavailable: ${o.error.slice(0, 160)}`);
          assert.equal(o.status, 504, o.error);
          assert.equal(o.code, 'FETCH_TIMEOUT');
        } else {
          if (!/timeout/i.test(o.error) && o.down) return t.skip(`target unavailable: ${o.error.slice(0, 160)}`);
          assert.match(o.error, /Request timeout after 15000ms/);
        }
      }]
    ];

    for (const [label, args, ceilingMs, judge] of CASES) {
      for (const tool of ['extract_links', 'extract_text']) {
        for (const surface of ['MCP', 'REST']) {
          test(`${tool} ${label} (${surface})`, async (t) => {
            const o = await extractCall(t, surface, tool, args, ceilingMs);
            if (!o) return;
            judge(tool)(t, o, surface);
          });
        }
      }
    }
  });
});

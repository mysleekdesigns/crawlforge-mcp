/**
 * Unit tests for src/server/fallbackHints.js and its withAuth wiring.
 *
 * Run: node --test tests/unit/fallbackHints.test.js
 *
 * Contract: every error result carries a "Next step:" hint naming the tool
 * to try next; success results are untouched; every billed tool has a hint.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASS_HINTS, FALLBACK_HINTS, SCRAPE_ESCALATED_HINT, appendFallbackHint, classifyError } from '../../src/server/fallbackHints.js';
import { makeWithAuth } from '../../src/server/withAuth.js';
import { markPreflightRefusal, requestContext } from '../../src/server/requestContext.js';

process.env.DATAFORSEO_LOGIN = process.env.DATAFORSEO_LOGIN || 'test';
process.env.DATAFORSEO_PASSWORD = process.env.DATAFORSEO_PASSWORD || 'test';
const { default: AuthManager } = await import('../../src/core/AuthManager.js');

const TOOLS = [
  'fetch_url', 'extract_text', 'extract_links', 'extract_metadata', 'extract_embedded_state',
  'scrape_structured', 'search_web', 'serp_rank', 'reddit_search', 'crawl_deep', 'map_site',
  'extract_content', 'process_document', 'summarize_content', 'analyze_content',
  'extract_structured', 'extract_with_llm', 'list_ollama_models', 'batch_scrape',
  'get_batch_results', 'read_result', 'scrape_with_actions', 'browser_session', 'deep_research',
  'scrape', 'agent', 'track_changes', 'generate_llms_txt', 'stealth_mode', 'localization',
  'scrape_template'
];

test('every registered tool has a fallback hint, and no hint is orphaned', () => {
  for (const t of TOOLS) assert.ok(FALLBACK_HINTS[t], `missing hint for ${t}`);
  for (const t of Object.keys(FALLBACK_HINTS)) assert.ok(TOOLS.includes(t), `hint for unknown tool ${t}`);
  assert.equal(Object.keys(FALLBACK_HINTS).length, 31);
});

const PARAM_TOKENS = new Set(['link_id', 'web_discovery', 'create_baseline', 'pdf_url', 'get_supported_countries']);

test('every hint names a real tool or parameter change (no dead references)', () => {
  const named = new Set(TOOLS);
  for (const [tool, hint] of Object.entries(FALLBACK_HINTS)) {
    const refs = hint.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
    for (const ref of refs) {
      if (PARAM_TOKENS.has(ref)) continue;
      assert.ok(named.has(ref), `${tool} hint references unknown tool "${ref}"`);
    }
  }
});

// R24 2.1: localization applies nothing to later calls, so its hint names the
// parameters that carry the values instead of "after configure_country".
test('the localization hint names real parameters and promises no persistence', () => {
  assert.match(FALLBACK_HINTS.localization, /applies none/);
  assert.match(FALLBACK_HINTS.localization, /fetch_url headers/);
  assert.match(FALLBACK_HINTS.localization, /stealthConfig:\{locale, timezone\}/);
  assert.doesNotMatch(FALLBACK_HINTS.localization, /after configure_country/);
  assert.doesNotMatch(SCRAPE_ESCALATED_HINT, /set a country/);
});

test('plain-text error gets a trailing Next step line', () => {
  const r = { content: [{ type: 'text', text: 'Scrape failed: 403' }], isError: true };
  appendFallbackHint('scrape', r);
  assert.match(r.content[0].text, /^Scrape failed: 403\nNext step: After a 403/);
});

test('JSON error gets a next_step field and stays valid JSON', () => {
  const r = { content: [{ type: 'text', text: JSON.stringify({ error: 'x' }) }], isError: true };
  appendFallbackHint('fetch_url', r);
  const parsed = JSON.parse(r.content[0].text);
  assert.equal(parsed.error, 'x');
  assert.equal(parsed.next_step, FALLBACK_HINTS.fetch_url);
});

test('success results, unknown tools and non-text content are untouched', () => {
  const ok = { content: [{ type: 'text', text: 'fine' }] };
  appendFallbackHint('scrape', ok);
  assert.equal(ok.content[0].text, 'fine');

  const unknown = { content: [{ type: 'text', text: 'boom' }], isError: true };
  appendFallbackHint('not_a_tool', unknown);
  assert.equal(unknown.content[0].text, 'boom');

  const image = { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }], isError: true };
  appendFallbackHint('scrape', image);
  assert.equal(image.content[0].type, 'image');
});

test('appending twice does not duplicate the hint', () => {
  const r = { content: [{ type: 'text', text: 'boom' }], isError: true };
  appendFallbackHint('map_site', r);
  appendFallbackHint('map_site', r);
  assert.equal(r.content[0].text.split('Next step:').length, 2);
});

test('withAuth appends the hint to a handler error result, not to success', async () => {
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const auth = {
    isCreatorMode: () => true,
    getToolCost: () => 0,
    checkCredits: async () => true,
    projectCost: () => ({ projected: 0, note: 'test' }),
    reportUsage: async () => {}
  };
  const withAuth = makeWithAuth({ authManager: auth, logger });

  const failing = withAuth('reddit_search', async () => ({
    // Not "timeout": that is a classified error with its own hint (R24 4.1).
    content: [{ type: 'text', text: 'Reddit search failed: HTTP 502' }], isError: true
  }));
  const failed = await failing({ query: 'x' });
  assert.match(failed.content[0].text, /Next step: Add subreddit or author/);

  const passing = withAuth('reddit_search', async () => ({
    content: [{ type: 'text', text: 'rows' }]
  }));
  const passed = await passing({ query: 'x' });
  assert.equal(passed.content[0].text, 'rows');
});

// Phase 3 (3.4): a scrape that already escalated must not be told to try the
// tool that has just failed.
test('an escalated scrape failure gets the second-stage hint, not stealth_mode', () => {
  const r = {
    content: [{ type: 'text', text: JSON.stringify({ success: false, escalated: true, error: 'blocked' }) }],
    isError: true
  };
  appendFallbackHint('scrape', r);
  const parsed = JSON.parse(r.content[0].text);
  assert.equal(parsed.next_step, SCRAPE_ESCALATED_HINT);
  // localization returns values only (R24 2.1): the hint must not send the
  // model there to "set a country".
  assert.match(parsed.next_step, /localization does not change/);
  assert.match(parsed.next_step, /residential proxies, which CrawlForge does not offer/);
  assert.doesNotMatch(parsed.next_step, /use stealth_mode/);
});

test('escalated:false and an un-escalated scrape still get the ordinary hint', () => {
  for (const body of [{ escalated: false, error: 'blocked' }, { error: 'blocked' }]) {
    const r = { content: [{ type: 'text', text: JSON.stringify(body) }], isError: true };
    appendFallbackHint('scrape', r);
    assert.equal(JSON.parse(r.content[0].text).next_step, FALLBACK_HINTS.scrape);
  }
});

test('escalated:true on another tool changes nothing', () => {
  const r = { content: [{ type: 'text', text: JSON.stringify({ escalated: true }) }], isError: true };
  appendFallbackHint('map_site', r);
  assert.equal(JSON.parse(r.content[0].text).next_step, FALLBACK_HINTS.map_site);
});

test('cost table and hint table cover the same tools', () => {
  for (const t of TOOLS) assert.ok(AuthManager.getToolCost(t) >= 1, `${t} has no cost`);
});

// R24 4.1: an error every tool would hit the same way gets its class's hint,
// not the tool's generic one (which named a tool that fails the same way).
// The texts are the ones the live stdio repro returned.
describe('error-class hints', () => {
  const ROBOTS = 'robots.txt on www.google.com disallows this path for CrawlForge. Pass respect_robots: false to fetch it anyway — that override is recorded against your API key and is your decision to make.';
  const textError = (text) => ({ content: [{ type: 'text', text }], isError: true });
  const hintOf = (tool, result) => {
    appendFallbackHint(tool, result);
    const text = result.content[0].text;
    try { return JSON.parse(text).next_step; } catch { return text.split('\nNext step: ')[1]; }
  };

  test('a robots refusal is told no tool will fetch it, not to try stealth_mode', () => {
    for (const [tool, text] of [
      ['scrape', `Scrape failed: scrape: fetch failed for https://www.google.com/search?q=x: ${ROBOTS}`],
      ['stealth_mode', `Stealth mode operation failed: ${ROBOTS}`],
      ['fetch_url', `Failed to fetch URL: ${ROBOTS}`]
    ]) {
      const hint = hintOf(tool, textError(text));
      assert.equal(hint, CLASS_HINTS.robots(tool));
      assert.match(hint, /no CrawlForge tool will fetch it/);
      assert.match(hint, /do not retry with another tool/);
      assert.match(hint, /explicit decision, recorded against their API key, so do not set it on your own/);
      assert.doesNotMatch(hint, /use stealth_mode|try stealth_mode/);
    }
  });

  test('a robots refusal on a tool without respect_robots offers no override', () => {
    const hint = hintOf('generate_llms_txt', textError('robots.txt on a.com disallows CrawlForge for the whole site'));
    assert.match(hint, /This tool has no override/);
    assert.doesNotMatch(hint, /respect_robots/);
  });

  test('the robots class comes from the compliance gate flag too', () => {
    requestContext.run({ preflightRefusal: 'ROBOTS_DISALLOWED' }, () => {
      assert.equal(classifyError(null, 'Crawl failed').cls, 'robots');
    });
    assert.equal(classifyError({ code: 'ROBOTS_DISALLOWED', error: 'refused' }, '').cls, 'robots');
    assert.equal(classifyError({ code: 'HOST_BLOCKED', error: 'refused' }, '').cls, 'host_blocked');
  });

  // Phase 3 (3.1): a redirect onto another host's disallowing robots.txt is a wall.
  test('a redirect onto a wall host is told it is a block and pointed at stealth_mode, not respect_robots', () => {
    const BLOCK = 'https://www.federalregister.gov/d/2026-1 redirects to https://unblock.federalregister.gov/, a different host whose robots.txt disallows this crawler: the site sends crawlers there instead of the page, so this is a block, not a robots rule on the page. respect_robots: false would fetch that page, not the one asked for.';
    const hint = hintOf('scrape', textError(`Scrape failed: scrape: fetch failed for https://www.federalregister.gov/d/2026-1: ${BLOCK}`));
    assert.equal(hint, CLASS_HINTS.blocked('scrape'));
    assert.match(hint, /bot wall, not a robots\.txt rule/);
    assert.match(hint, /stealth_mode operation:"scrape"/);
    assert.doesNotMatch(hint, /do not set it on your own|respect_robots:false is the only override/);

    // A browser tool already was the browser: no stealth_mode step.
    const browserHint = hintOf('stealth_mode', textError(`Stealth mode operation failed: ${BLOCK}`));
    assert.equal(browserHint, CLASS_HINTS.blocked('stealth_mode'));
    assert.doesNotMatch(browserHint, /Use stealth_mode/);

    assert.equal(classifyError({ code: 'BLOCKED', error: 'refused' }, '').cls, 'blocked');
    requestContext.run({ preflightRefusal: 'BLOCKED' }, () => {
      assert.equal(classifyError(null, 'Crawl failed').cls, 'blocked');
    });
  });

  test('an SSRF block is told every tool refuses it, not to use stealth', () => {
    for (const [tool, text] of [
      ['fetch_url', "Failed to fetch URL: SSRF Protection: blocked hostname '127.0.0.1'"],
      ['scrape', "Scrape failed: scrape: fetch failed for http://127.0.0.1/: SSRF Protection: blocked hostname '127.0.0.1'"]
    ]) {
      const hint = hintOf(tool, textError(text));
      assert.equal(hint, CLASS_HINTS.ssrf());
      assert.match(hint, /every CrawlForge tool refuses/);
      assert.doesNotMatch(hint, /stealth_mode/);
    }
    assert.equal(classifyError({ code: 'SSRF_BLOCKED', error: 'x' }, '').cls, 'ssrf');
  });

  // Live sweep 10-20 (1.4): local Stage 1 lets private networks through, so the
  // hint may only claim what the active mode refuses.
  test('the SSRF hint names what the active mode refuses', () => {
    const prev = process.env.SSRF_STRICT;
    try {
      delete process.env.SSRF_STRICT;
      const stage1 = CLASS_HINTS.ssrf();
      process.env.SSRF_STRICT = 'true';
      const strict = CLASS_HINTS.ssrf();
      assert.notEqual(stage1, strict);
      for (const hint of [stage1, strict]) assert.match(hint, /loopback, link-local.* cloud metadata/);
      assert.match(stage1, /private-network addresses are allowed unless SSRF_STRICT=true/);
      assert.doesNotMatch(stage1, /refuses.*a private network/);
      assert.match(strict, /or a private network\), which every CrawlForge tool refuses/);
    } finally {
      if (prev === undefined) delete process.env.SSRF_STRICT;
      else process.env.SSRF_STRICT = prev;
    }
  });

  test('a 404 is told the URL does not exist and to find the right one', () => {
    const body = { success: false, status: 404, error: 'answered with an error page' };
    assert.equal(hintOf('scrape', textError(JSON.stringify(body))), CLASS_HINTS.not_found());
    assert.equal(hintOf('extract_text', textError('Failed to extract text: Target answered HTTP 404')), CLASS_HINTS.not_found());
    assert.equal(classifyError(null, 'getaddrinfo ENOTFOUND nope.invalid').cls, 'not_found');
    assert.equal(classifyError(null, 'getaddrinfo EAI_AGAIN a.com'), null, 'a transient DNS failure is not a 404');
    assert.match(CLASS_HINTS.not_found(), /map_site .* search_web/);
  });

  test('a 404 with a similar link on the error page names that link', () => {
    const body = { success: false, status: 404, error: 'answered with an error page', suggested_urls: ['https://a.com/legal/privacy', 'https://a.com/privacy-policy'] };
    const hint = hintOf('scrape', textError(JSON.stringify(body)));
    assert.match(hint, /links to https:\/\/a\.com\/legal\/privacy, which may be/);
    assert.match(hint, /map_site .* search_web/);
  });

  test('a timeout is told to retry once with a longer timeout', () => {
    assert.equal(hintOf('fetch_url', textError('Failed to fetch URL: Request timeout after 1500ms')), CLASS_HINTS.timeout());
    assert.equal(classifyError(null, 'page.goto: Timeout 30000ms exceeded.').cls, 'timeout');
    // A selector that never appeared is a selector problem, not a slow site (R25 3.2).
    assert.equal(classifyError({ error: 'Action failed: locator.waitFor: Timeout 1500ms exceeded.' }, '').cls, 'selector');
  });

  test('type on a heading is a not_editable class, never stealth_mode (fix plan 3.2)', () => {
    const err = 'Action failed: type on "h3": the element is a <h3>, not a text field. Take a snapshot and use a [textbox]/[searchbox] ref, or use click/select';
    const hint = hintOf('scrape_with_actions', textError(JSON.stringify({ success: false, error: err })));
    assert.equal(hint, CLASS_HINTS.not_editable('scrape_with_actions'));
    assert.match(hint, /do not retry it or switch to stealth_mode/);
    assert.equal(hintOf('browser_session', textError(err)), CLASS_HINTS.not_editable('browser_session'));
  });

  test('a ref the page replaced is a stale_ref class with the re-snapshot fix (fix plan 5.6)', () => {
    const err = 'Action failed: Element ref @e4 named an element the page replaced after the snapshot; take a new snapshot, or use a CSS selector.';
    const chain = hintOf('scrape_with_actions', textError(JSON.stringify({ success: false, error: err })));
    assert.equal(chain, CLASS_HINTS.stale_ref('scrape_with_actions'));
    assert.match(chain, /\{type:"snapshot"\} action just before/);
    assert.doesNotMatch(chain, /stealth_mode|longer timeout/);
    const session = hintOf('browser_session', textError(err));
    assert.equal(session, CLASS_HINTS.stale_ref('browser_session'));
    assert.match(session, /Take a new snapshot/);
  });

  test('the disabled executeJavaScript says do not retry, on both browser tools (fix plan 1.7)', () => {
    const msg = 'JavaScript execution is disabled for security reasons. Set ALLOW_JAVASCRIPT_EXECUTION=true to enable.';
    for (const tool of ['scrape_with_actions', 'browser_session']) {
      const hint = hintOf(tool, textError(JSON.stringify({ success: false, error: `Action failed: ${msg}` })));
      assert.equal(hint, CLASS_HINTS.js_disabled());
    }
    // Beside a wait that timed out, the refusal still decides the class.
    assert.equal(classifyError({ error: `${msg}\nlocator.waitFor: Timeout 1500ms exceeded.` }, '').cls, 'js_disabled');
    assert.match(CLASS_HINTS.js_disabled(), /do not retry/);
  });

  test('a validation error names the parameter and says not to switch tools', () => {
    const zod = 'Content analysis failed: [\n  {\n    "expected": "number",\n    "code": "invalid_type",\n    "path": [\n      "options",\n      "maxTopics"\n    ],\n    "message": "Invalid input: expected number, received string"\n  }\n]';
    const hint = hintOf('analyze_content', { content: [{ type: 'text', text: JSON.stringify({ success: false, error: zod }) }] });
    assert.equal(hint, 'The input was rejected: fix options.maxTopics as the error describes and call analyze_content again. Do not switch tools for this.');
    assert.equal(hintOf('process_document', textError('Source parameter is required')), CLASS_HINTS.validation('process_document', []));
    // A refine()'s "custom" issue (scrape_with_actions, a wait action with nothing to wait for).
    const custom = '[\n  {\n    "code": "custom",\n    "path": [\n      "actions",\n      0\n    ],\n    "message": "Wait action requires duration/milliseconds/timeout, selector, or text"\n  }\n]';
    assert.deepEqual(classifyError({ success: false, error: custom }, ''), { cls: 'validation', params: ['actions.0'] });
  });

  test('an unclassified error still gets the tool hint; a named next step and the escalated hint still win', () => {
    assert.equal(hintOf('fetch_url', textError('Failed to fetch URL: HTTP 500')), FALLBACK_HINTS.fetch_url);
    const own = textError(`Failed: ${ROBOTS}\nNext step: use reddit_search`);
    appendFallbackHint('fetch_url', own);
    assert.equal(own.content[0].text.match(/Next step:/g).length, 1);
    const escalated = textError(JSON.stringify({ success: false, escalated: true, error: 'Request timeout' }));
    assert.equal(hintOf('scrape', escalated), SCRAPE_ESCALATED_HINT);
  });

  test('every class hint names only real tools or parameters', () => {
    // create_context: the stealth_mode operation the unknown_context hint names.
    const named = new Set([...TOOLS, 'respect_robots', 'create_context']);
    for (const make of Object.values(CLASS_HINTS)) {
      for (const tool of ['scrape', 'search_web']) {
        for (const ref of make(tool, []).match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) {
          assert.ok(named.has(ref), `class hint references unknown "${ref}"`);
        }
      }
    }
  });
});

// R24 4.1: these six returned success:false with no isError, so withAuth never
// appended a hint. The bodies are the live stdio repro's. R25 0.1: they were
// also billed in full; a failure is now flagged isError and charged nothing.
describe('success:false bodies without isError get a hint and are charged nothing', () => {
  const SSRF = "SSRF Protection: blocked hostname '127.0.0.1'";
  const BODIES = {
    extract_structured: { success: false, url: 'http://127.0.0.1/', data: {}, error: `Structured extraction failed: ${SSRF}`, validation: { valid: false, errors: [SSRF] } },
    extract_with_llm: { success: false, error: `Failed to fetch content: ${SSRF}` },
    process_document: { success: false, error: `Document processing failed: Failed to load PDF: Failed to download PDF from URL: ${SSRF}` },
    analyze_content: { success: false, error: 'Content analysis failed: [{"code": "invalid_type", "path": ["options", "maxTopics"], "message": "Invalid input: expected number, received string"}]' },
    summarize_content: { success: false, error: 'Content summarization failed: [{"code": "invalid_value", "path": ["options", "summaryLength"], "message": "Invalid option"}]' },
    track_changes: { success: false, error: 'Failed to fetch content: HTTP 404: Not Found' }
  };

  function billingAuth(toolCost) {
    const reportCalls = [];
    return {
      reportCalls,
      isCreatorMode: () => false,
      getToolCost: () => toolCost,
      checkCredits: async () => true,
      projectCost: () => ({ projected: toolCost, note: 'test' }),
      reportUsage: async (...args) => { reportCalls.push(args); }
    };
  }
  const logger = { info() {}, warn() {}, error() {}, debug() {} };

  for (const [tool, body] of Object.entries(BODIES)) {
    test(`${tool}: a hint lands, isError is set, and the call is charged nothing`, async () => {
      const auth = billingAuth(4);
      const withAuth = makeWithAuth({ authManager: auth, logger });
      const handler = withAuth(tool, async () => ({ content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] }));
      const result = await handler({});
      assert.equal(result.isError, true, 'the failure is flagged for the client');
      const parsed = JSON.parse(result.content[0].text);
      assert.equal(typeof parsed.next_step, 'string');
      assert.ok(parsed.next_step.length > 20);
      assert.equal(parsed._cost.actual, 0);
      assert.deepEqual(auth.reportCalls, []);
    });
  }

  test('a success:true body and a nested success:false are untouched', async () => {
    const withAuth = makeWithAuth({ authManager: billingAuth(2), logger });
    for (const body of [{ success: true, data: 1 }, { success: true, results: [{ success: false, error: 'x' }] }]) {
      const result = await withAuth('batch_scrape', async () => ({ content: [{ type: 'text', text: JSON.stringify(body) }] }))({});
      assert.equal('next_step' in JSON.parse(result.content[0].text), false);
    }
  });

  test('an isError result and a robots refusal are both charged nothing', async () => {
    const auth = billingAuth(4);
    const withAuth = makeWithAuth({ authManager: auth, logger });
    await withAuth('fetch_url', async () => ({ content: [{ type: 'text', text: 'Failed to fetch URL: Request timeout after 1500ms' }], isError: true }))({});
    const refused = await withAuth('fetch_url', async () => {
      markPreflightRefusal('ROBOTS_DISALLOWED');
      return { content: [{ type: 'text', text: 'Failed to fetch URL: robots.txt on a.com disallows this path for CrawlForge.' }], isError: true };
    })({});
    assert.deepEqual(auth.reportCalls, []);
    assert.match(refused.content[0].text, /Next step: robots\.txt on this site disallows/);
  });
});

// ── fix plan 4.3: a chain that ended on a wall or an HTTP error ─────────────
describe('scrape_with_actions wall and HTTP-error hints', () => {
  const chainFailure = (body, params) => {
    const result = { content: [{ type: 'text', text: JSON.stringify({ success: false, ...body }) }] };
    appendFallbackHint('scrape_with_actions', result, params);
    return JSON.parse(result.content[0].text).next_step;
  };
  const WAIT_ERROR = 'wait on selector "#results": locator.waitFor: Timeout 5000ms exceeded.';

  test('datadome on camoufox: names the vendor, the other engine, the proxy; never stealth_mode as a step', () => {
    const hint = chainFailure(
      { error: WAIT_ERROR, engine: 'camoufox', httpStatus: 403, blocked: { vendor: 'datadome', evidence: 'x' } },
      { browserOptions: { stealth: true, engine: 'camoufox' } }
    );
    assert.match(hint, /datadome bot wall \(HTTP 403\)/);
    assert.match(hint, /browserOptions\.engine:"chromium"/);
    assert.match(hint, /proxyRotation/);
    assert.match(hint, /Do not call stealth_mode/);
    assert.doesNotMatch(hint, /scrape formats|Check the selector|respect_robots/);
  });

  test('a non-stealth chain on a wall is told to run with stealth', () => {
    const hint = chainFailure(
      { error: WAIT_ERROR, engine: 'chromium', blocked: { vendor: 'cloudflare', evidence: 'x' } },
      { browserOptions: {} }
    );
    assert.match(hint, /cloudflare bot wall/);
    assert.match(hint, /browserOptions\.stealth:true/);
    assert.doesNotMatch(hint, /respect_robots|Check the selector/);
  });

  test('a vendor-less 403 on the last navigation is an http_error', () => {
    const hint = chainFailure({
      error: WAIT_ERROR,
      engine: 'chromium',
      navigations: [{ url: 'https://a.example/', finalUrl: 'https://a.example/', httpStatus: 403 }]
    }, {});
    assert.equal(hint, CLASS_HINTS.http_error('scrape_with_actions', { status: 403, stealth: false, engine: 'chromium' }));
    assert.match(hint, /HTTP 403/);
  });

  test('429 and 5xx get their own wording', () => {
    assert.match(chainFailure({ error: WAIT_ERROR, httpStatus: 429 }, {}), /rate-limiting/);
    assert.match(chainFailure({ error: WAIT_ERROR, httpStatus: 503 }, {}), /HTTP 503: a server error/);
  });

  test('a 404 stays not_found', () => {
    assert.equal(chainFailure({ error: WAIT_ERROR, httpStatus: 404 }, {}), CLASS_HINTS.not_found());
  });

  test('an SSRF body keeps its class over a wall', () => {
    const hint = chainFailure({
      error: 'SSRF Protection: blocked internal address',
      blocked: { vendor: 'datadome', evidence: 'x' }
    }, {});
    assert.equal(hint, CLASS_HINTS.ssrf());
  });

  test('a selector miss on a 200 page keeps the selector hint', () => {
    const hint = chainFailure({ error: WAIT_ERROR, httpStatus: 200, navigations: [{ httpStatus: 200 }] }, {});
    assert.equal(hint, CLASS_HINTS.selector('scrape_with_actions'));
  });

  // ── fix plan 5.7: the selector hint reads the chain ──
  const START = 'https://example.com/login';
  const nav = (url, extra = {}) => ({ url, finalUrl: url, httpStatus: 200, ...extra });

  test('5.7 detached: the element was re-rendered mid-action', () => {
    const error = 'click on "#save": locator.click: Timeout 5000ms exceeded. (the element was detached from the DOM: the page re-rendered it)';
    const hint = chainFailure({ error, navigations: [nav(START)],
      actionResults: [{ type: 'click', success: false, error }] }, {});
    assert.equal(hint, CLASS_HINTS.selector_detached('scrape_with_actions'));
    assert.match(hint, /re-rendered the element/);
  });

  test('5.7 no_navigation: the click before the failed wait loaded no page', () => {
    const hint = chainFailure({ error: WAIT_ERROR, navigations: [nav(START)], actionResults: [
      { type: 'type', success: true }, { type: 'click', success: true, navigated: false }, { type: 'wait', success: false, error: WAIT_ERROR }
    ] }, {});
    assert.equal(hint, CLASS_HINTS.selector_no_navigation('scrape_with_actions', { index: 1, type: 'click' }));
    assert.match(hint, /actionResults\[1\]/);
  });

  test('5.7 a click that reloaded the same URL (navigated: true) is not no_navigation', () => {
    const hint = chainFailure({ error: WAIT_ERROR, navigations: [nav(START), nav(START, { trigger: 'click' })], actionResults: [
      { type: 'click', success: true, navigated: true }, { type: 'wait', success: false, error: WAIT_ERROR }
    ] }, {});
    assert.equal(hint, CLASS_HINTS.selector('scrape_with_actions'));
  });

  test('5.7 moved_away: an action moved the page somewhere else', () => {
    const hint = chainFailure({ error: WAIT_ERROR,
      navigations: [nav(START), nav('https://example.com/account', { trigger: 'click' })],
      actionResults: [{ type: 'click', success: true, navigated: true }, { type: 'wait', success: false, error: WAIT_ERROR }] }, {});
    assert.equal(hint, CLASS_HINTS.selector_moved_away('scrape_with_actions', { url: 'https://example.com/account' }));
  });

  test('5.7 a navigate action is not moved_away', () => {
    const hint = chainFailure({ error: WAIT_ERROR,
      navigations: [nav(START), nav('https://example.com/other', { trigger: 'navigate' })],
      actionResults: [{ type: 'navigate', success: true }, { type: 'wait', success: false, error: WAIT_ERROR }] }, {});
    assert.equal(hint, CLASS_HINTS.selector('scrape_with_actions'));
  });

  test('5.7 a wall still beats a refined selector class', () => {
    const hint = chainFailure({ error: WAIT_ERROR, httpStatus: 403, blocked: { vendor: 'datadome' },
      navigations: [nav(START), nav('https://example.com/x', { trigger: 'click' })],
      actionResults: [{ type: 'click', success: true, navigated: true }, { type: 'wait', success: false, error: WAIT_ERROR }] }, {});
    assert.match(hint, /datadome bot wall/);
  });

  test('scrape is unchanged by a blocked body', () => {
    const result = { content: [{ type: 'text', text: JSON.stringify({ success: false, error: 'fetch failed', httpStatus: 403, blocked: { vendor: 'datadome' } }) }] };
    appendFallbackHint('scrape', result, { browserOptions: { stealth: true } });
    assert.equal(JSON.parse(result.content[0].text).next_step, FALLBACK_HINTS.scrape);
  });
});

// ── fix plan 4.4: a move onto the site's error page ─────────────────────────
describe('scrape_with_actions moved_to_error vs robots', () => {
  const ROBOTS_MOVE = 'Action failed: click on selector "#search": The page moved from https://a.example/ to https://a.example/private/bot, and robots.txt on a.example disallows that path for CrawlForge. The site answered HTTP 418: its own error or bot page.';
  const hint = (navigations, params = {}) => {
    const result = { content: [{ type: 'text', text: JSON.stringify({ success: false, error: ROBOTS_MOVE, engine: 'chromium', navigations }) }] };
    appendFallbackHint('scrape_with_actions', result, params);
    return JSON.parse(result.content[0].text).next_step;
  };

  test('an action-triggered move onto a 418 is moved_to_error', () => {
    const next = hint([
      { url: 'https://a.example/', finalUrl: 'https://a.example/', httpStatus: 200 },
      { url: 'https://a.example/private/bot', finalUrl: 'https://a.example/private/bot', httpStatus: 418, trigger: 'click' }
    ]);
    assert.equal(next, CLASS_HINTS.moved_to_error('scrape_with_actions', { status: 418, stealth: false, engine: 'chromium' }));
    assert.match(next, /not a robots rule on the page you asked for/);
    assert.match(next, /browserOptions\.stealth:true/);
  });

  test('a refused move onto a 200 page keeps the robots hint', () => {
    const next = hint([
      { url: 'https://a.example/', finalUrl: 'https://a.example/', httpStatus: 200 },
      { url: 'https://a.example/private', finalUrl: 'https://a.example/private', httpStatus: 200, trigger: 'click' }
    ]);
    assert.equal(next, CLASS_HINTS.robots('scrape_with_actions'));
  });

  test('the initial load (no trigger) keeps the robots hint', () => {
    assert.equal(hint([{ url: 'https://a.example/', finalUrl: 'https://a.example/', httpStatus: 418 }]), CLASS_HINTS.robots('scrape_with_actions'));
  });
});

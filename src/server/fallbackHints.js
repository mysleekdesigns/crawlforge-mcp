/**
 * fallbackHints — one sentence appended to every error result naming the
 * tool (or parameter change) to try next.
 *
 * Why: invocation logs (2026-09) show that after a failure the model's most
 * common move is the same tool with the same params. The hint gives it a
 * better move than a retry, and the server `instructions` tell it to follow
 * the hint. Text errors get a trailing "Next step:" line; JSON errors get a
 * `next_step` field. Applied by withAuth, so no tool handler needs to know.
 * An error every tool would hit the same way (robots, SSRF, 404, timeout,
 * bad input) gets its class's hint instead of the tool's (CLASS_HINTS).
 */

import { preflightRefusal } from './requestContext.js';
import { failure } from './errorText.js';

export const FALLBACK_HINTS = Object.freeze({
  fetch_url: 'For a JS-rendered page or an empty shell use scrape; after a 403/429/CAPTCHA/challenge page use stealth_mode operation:"scrape". Do not repeat the same fetch_url call.',
  extract_text: 'After a 403/429/444/challenge page call extract_text again with escalate:true (projected 6, charged 1 if the plain fetch gets through); for a JS-rendered page use scrape formats:["markdown"]; for a PDF use process_document.',
  extract_links: 'After a 403/429/444/challenge page call extract_links again with escalate:true (projected 6, charged 1 if the plain fetch gets through); for a JS-rendered page use scrape formats:["links"]; for a whole site use map_site.',
  extract_metadata: 'Use scrape formats:["metadata"]; after a 403/429/challenge page use stealth_mode operation:"scrape".',
  extract_content: 'Use scrape formats:["markdown"] (same clean output, renders more pages); after a 403/429/challenge page use stealth_mode operation:"scrape".',
  extract_embedded_state: 'Call again without `path` to see the top-level keys, or use scrape formats:["markdown"] if the page has no framework payload.',
  scrape_structured: 'Check the selectors against scrape formats:["html"] output, or use extract_structured when the markup varies.',
  search_web: 'Shorten the query or drop the filters; for Reddit use reddit_search. Fall back to the client\'s built-in search only if CrawlForge is out of credits.',
  serp_rank: 'configured:false means DataForSEO is not set up - do not retry; approximate visibility with search_web and a site: filter.',
  reddit_search: 'Add subreddit or author to query the archive directly, or set source:"web_discovery" for a Reddit-wide keyword search; a thread needs mode:"thread" with the post\'s url or link_id.',
  crawl_deep: 'Use map_site for the URL list alone, or batch_scrape when you already have the URLs.',
  map_site: 'Use crawl_deep with extract_content:false to discover URLs by following links when there is no sitemap.',
  batch_scrape: 'For an async job poll get_batch_results with the batchId; scrape one of the URLs alone to diagnose a per-URL failure.',
  get_batch_results: 'A batchId that is gone cannot be recovered - the error says why when the server knows; run batch_scrape again only if the results are still needed.',
  read_result: 'A handle that is gone cannot be recovered - the error says why (expired after 1 hour, evicted by the per-process size budget, unreadable, or unknown to this server process, e.g. after a restart); run the original tool again only if the result is still needed.',
  process_document: 'For an HTML page use scrape formats:["markdown"]; sourceType:"pdf_url" needs a URL that serves a PDF.',
  summarize_content: 'Pass the text itself (e.g. markdown from a scrape result), not a URL.',
  analyze_content: 'Pass the text itself (e.g. markdown from a scrape result), not a URL.',
  extract_structured: 'Use scrape_structured with known selectors, or extract_with_llm with provider:"openai"/"anthropic" if no local model is available.',
  extract_with_llm: 'If Ollama is unreachable pass provider:"openai" or "anthropic" with a key, or use extract_structured (CSS fallback needs no LLM).',
  list_ollama_models: 'Ollama is not reachable - use extract_with_llm with provider:"openai"/"anthropic", or extract_structured.',
  scrape_with_actions: 'Check the selector against scrape formats:["html"] output; for a one-shot render of a blocked page use stealth_mode operation:"scrape".',
  browser_session: 'A session that expired or was closed cannot be reused - start again with operation:"open". If a ref missed, take another snapshot first: navigation invalidates refs. For a chain that needs no session, use scrape_with_actions.',
  deep_research: 'Use agent for a shorter answer, or search_web followed by scrape on the sources that matter.',
  scrape: 'After a 403/429/CAPTCHA/challenge page or an empty shell use stealth_mode operation:"scrape"; if the content needs a click or login use scrape_with_actions.',
  agent: 'Use deep_research for exhaustive sourcing, or search_web followed by scrape on the sources that matter.',
  track_changes: 'compare needs an existing baseline - run operation:"create_baseline" for this URL first; for a one-off read use scrape.',
  generate_llms_txt: 'Run map_site first to confirm the site is crawlable.',
  stealth_mode: 'Use scrape_with_actions with browserOptions.stealth:true for a click/scroll/wait chain. Do not retry the same URL with fetch_url or scrape - they are weaker.',
  localization: 'localization returns settings and applies none - pass them yourself: fetch_url headers:{"Accept-Language": ...}, or stealth_mode operation:"scrape" with stealthConfig:{locale, timezone}. countryCode must be one of the codes operation:"get_supported_countries" lists.',
  scrape_template: 'Use template:"list" to see valid template ids, template:"auto" to pick from the URL, or scrape for a site without a template.'
});

/**
 * The second-stage hint (Phase 3, 3.4). A `scrape` or `extract_embedded_state`
 * that came back `escalated: true` has ALREADY run the stealth browser on this URL, so the
 * ordinary hint would send the model back to a tool that has just failed.
 * What is left is final for CrawlForge: a region-specific block answers to the
 * exit IP, which `localization` does not change (it returns locale values and
 * routes nothing), and an Akamai-style TLS-level wall is beaten with
 * residential proxies, which CrawlForge does not offer.
 */
export const SCRAPE_ESCALATED_HINT =
  'The stealth browser has already run on this URL (escalate:true) - do not call stealth_mode or repeat this call. ' +
  'The block is final here: a regional block follows the exit IP, which localization does not change, and ' +
  'a TLS-level wall needs residential proxies, which CrawlForge does not offer. Get the content from another source.';

/** The tools whose escalate:true runs the stealth stage itself (Phase 3; extract_embedded_state since plan Phase 3.2; extract_text and extract_links since Phase E2). */
const ESCALATING_TOOLS = new Set(['scrape', 'extract_embedded_state', 'extract_text', 'extract_links']);

/** The tools that take a top-level `respect_robots` (their registered inputSchema). */
const ROBOTS_OVERRIDE_TOOLS = new Set([
  'batch_scrape', 'browser_session', 'crawl_deep', 'extract_content', 'extract_embedded_state',
  'extract_links', 'extract_metadata', 'extract_structured', 'extract_text', 'extract_with_llm',
  'fetch_url', 'map_site', 'process_document', 'scrape', 'scrape_structured', 'scrape_template',
  'scrape_with_actions', 'stealth_mode', 'track_changes'
]);

/** The tools that load the page in a browser, so stealth_mode is no step up. */
const BROWSER_TOOLS = new Set(['browser_session', 'scrape_with_actions', 'stealth_mode']);

/**
 * Hints keyed on the error class (R24 4.1). The tool's generic hint names
 * the tool to try after a block, which is the wrong move for an error that
 * every tool would hit the same way: a robots refusal, an SSRF block, a URL
 * that does not exist. None of these may steer the model past a refusal.
 */
export const CLASS_HINTS = Object.freeze({
  robots: (tool) =>
    'robots.txt on this site disallows this URL for CrawlForge, and no CrawlForge tool will fetch it - ' +
    'stealth_mode and the browser tools honour the same robots.txt, so do not retry with another tool. ' +
    (ROBOTS_OVERRIDE_TOOLS.has(tool)
      ? 'respect_robots:false is the only override: it is your user\'s explicit decision, recorded against their API key, so do not set it on your own. Otherwise get the content from another source.'
      : 'This tool has no override; get the content from another source.'),
  // A redirect onto another host whose robots.txt disallows us: a bot wall
  // (federalregister.gov -> unblock.federalregister.gov), not a robots rule on
  // the page, so respect_robots:false is not the way through.
  blocked: (tool) =>
    'The site redirected CrawlForge to a different host instead of serving the page - a bot wall, not a robots.txt rule on the page - so respect_robots:false would only fetch the wall page. ' +
    (BROWSER_TOOLS.has(tool)
      ? 'A browser was redirected there too; get the content from another source.'
      : 'Use stealth_mode operation:"scrape" on the original URL: a browser may be served the page. If it meets the same redirect, get the content from another source.'),
  host_blocked: () =>
    'This host is on CrawlForge\'s permanent blocklist (a site-owner opt-out). No CrawlForge tool will fetch it and there is no override - get the content from another source.',
  // Names what the active mode refuses (ssrfGuard.js): local Stage 1 lets private networks through.
  ssrf: () =>
    (process.env.SSRF_STRICT === 'true'
      ? 'The URL points at a private or internal address (localhost/loopback, link-local, cloud metadata, or a private network), which every CrawlForge tool refuses. '
      : 'The URL points at an internal address (localhost/loopback, link-local, or cloud metadata), which every CrawlForge tool refuses; private-network addresses are allowed unless SSRF_STRICT=true is set, which refuses them too. ') +
    'Do not retry it with this or any other tool; use a public URL.',
  not_found: () =>
    'The URL does not exist (HTTP 404, or the host does not resolve). Check it for typos, or find the right one with map_site on the site or search_web. Retrying it, or switching to stealth_mode, will not help.',
  // scrape found a similar link on the site's own error page (_suggestedUrls.js).
  not_found_suggested: (tool, { url }) =>
    `The URL does not exist. The site's error page links to ${url}, which may be the page you want. ` +
    'If it is not, find the right one with map_site on the site or search_web. Retrying the same URL, or switching to stealth_mode, will not help.',
  model_not_pulled: () =>
    'The named Ollama model is not installed: pull it (the error gives the command), or call again without `model` so an installed one is picked; list_ollama_models lists them.',
  refused: () =>
    'The host refused the connection: nothing is listening on that port, or the server is down. Check the URL and port; retrying right away, or switching to stealth_mode or another tool, will not help.',
  timeout: () =>
    'The request timed out. Retry once with a longer timeout or less work (fewer pages, URLs or actions); if it times out again, the site is too slow from here - do not keep retrying.',
  validation: (tool, params) =>
    `The input was rejected: fix ${params.length ? params.join(', ') : 'the parameter the error names'} as the error describes and call ${tool} again. Do not switch tools for this.`,
  // R25 3.2/3.3: these were told the site was slow (a click) or to escalate (extract_text).
  selector: (tool) =>
    'Nothing on the page matched the selector (absent, hidden, or not actionable in time) - a selector problem, not a slow site, so do not retry with a longer timeout. ' +
    (tool === 'browser_session'
      ? 'Take another snapshot and act on its refs: navigation invalidates them.'
      : 'Check the selectors against scrape formats:["html"] output, or use extract_structured when the markup varies.'),
  // A scrape_with_actions selector failure read against the chain (fix plan
  // 5.7): what happened before the failed action says more than the selector.
  selector_detached: () =>
    'The selector matched, but the page re-rendered the element while the action ran - not a missing selector, and not a slow site. ' +
    'Add a wait for the re-rendered element (or a short duration wait) before the action, then run the chain again.',
  selector_no_navigation: (tool, { index, type }) =>
    `The ${type} before the failed action (actionResults[${index}]) did not load a new page (navigated: false), so the selector was looked for on the page it started on. ` +
    `If that ${type} was meant to open a page or submit a form, it did not: check its selector, or wait for what it should show. A longer timeout will not help.`,
  selector_moved_away: (tool, { url }) =>
    `An action moved the page to ${url} (see navigations), and the selector was looked for there, not on the page it was written for. ` +
    'Write the selector for the page the chain reached, or add a navigate back before the action.',
  // The selector matched, but what it matched cannot take text: a stealth
  // browser would match the same element.
  not_editable: (tool) =>
    'The selector matched an element that cannot take text (a heading, a link, a disabled or read-only field) - do not retry it or switch to stealth_mode. ' +
    (tool === 'browser_session'
      ? 'Take a snapshot and type into a [textbox] or [searchbox] ref, or use click/select.'
      : 'Start the chain with {type:"snapshot"} and type into a [textbox] or [searchbox] ref, or use click/select.'),
  // The page swapped the ref's element out and nothing took its place (5.6).
  stale_ref: (tool) =>
    'The page replaced the element the ref named after the snapshot, so retrying the same ref will not find it. ' +
    (tool === 'browser_session'
      ? 'Take a new snapshot and act on its refs, or use a CSS selector.'
      : 'Put a {type:"snapshot"} action just before the one that uses the ref, or use a CSS selector.'),
  // A server-wide switch, not a page problem: every retry is refused the same way.
  js_disabled: () =>
    'executeJavaScript is turned off on this server and refused on every call - do not retry it. ' +
    'Read values with extractionOptions.selectors (append @attr for an attribute), or use extract_embedded_state for a framework payload.',
  // scrape_with_actions ended on a wall or an HTTP error page (fix plan 4.3):
  // the selector and the site's speed are beside the point, and robots.txt
  // has nothing to do with it.
  wall: (tool, { vendor, status, stealth, engine }) =>
    `The chain ended on a${vendor ? ` ${vendor}` : ''} bot wall${status ? ` (HTTP ${status})` : ''}, not the page - not a selector problem, so do not retry the same chain. ` +
    chainBlockAdvice(stealth, engine),
  http_error: (tool, { status, stealth, engine }) =>
    (status === 429
      ? 'The site answered HTTP 429: it is rate-limiting this address. Wait before trying again, and do not loop. '
      : status >= 500
        ? `The site answered HTTP ${status}: a server error, often a bot block served as an error page. `
        : `The site answered HTTP ${status}: it refused the page. `) +
    'This is not a selector problem. ' + chainBlockAdvice(stealth, engine),
  // An action moved the page onto a disallowed path the site uses for its
  // error or bot page (DuckDuckGo's 418, fix plan 4.4): the page asked for
  // was allowed, so the robots override is no way through.
  moved_to_error: (tool, { status, stealth, engine }) =>
    `An action moved the page onto the site's own error or bot page (HTTP ${status}), on a path robots.txt disallows: ` +
    'a bot block, not a robots rule on the page you asked for, so respect_robots:false would only load the error page. ' +
    chainBlockAdvice(stealth, engine),
  unknown_context: () =>
    'That contextId is not open in this server process (never created, already cleaned up, or lost on a restart). Run stealth_mode operation:"create_context" first and pass the contextId it returns.'
});

/**
 * What a blocked scrape_with_actions chain can still try. Without stealth,
 * the stealth browser; with it, the other engine once, then the caller's own
 * proxy - stealth_mode runs the same two engines, so it is no step up.
 */
function chainBlockAdvice(stealth, engine) {
  if (!stealth) return 'Run the chain again with browserOptions.stealth:true.';
  const other = engine === 'camoufox' ? 'chromium' : 'camoufox';
  return 'Do not call stealth_mode: it runs the same engines. ' +
    `Try the other engine once (browserOptions.engine:"${other}"); ` +
    'for a block on the network address, route the chain through your own residential proxy with browserOptions.proxyRotation (Chromium only); ' +
    'otherwise get the content from another source.';
}

/** classifyError classes a wall or HTTP error never overrides (fix plan 4.3). */
const CHAIN_FAILURE_YIELDS_TO = new Set(['ssrf', 'host_blocked', 'blocked', 'validation', 'robots']);

/**
 * The class of a failed scrape_with_actions chain from where it ended: a
 * named wall (top level, or on the last navigation) or an HTTP error status.
 * A 404 stays not_found. Null when the page it ended on was neither.
 *
 * @returns {{ cls: 'wall'|'http_error'|'not_found', params: object } | null}
 */
export function classifyChainFailure(parsed, params = {}) {
  if (!parsed || typeof parsed !== 'object') return null;
  const last = Array.isArray(parsed.navigations) ? parsed.navigations.at(-1) : null;
  const blocked = parsed.blocked || last?.blocked;
  const status = typeof parsed.httpStatus === 'number' ? parsed.httpStatus
    : typeof last?.httpStatus === 'number' ? last.httpStatus : null;
  const context = {
    vendor: blocked?.vendor ?? null,
    status,
    stealth: params?.browserOptions?.stealth === true,
    engine: parsed.engine ?? params?.browserOptions?.engine ?? null
  };
  if (blocked) return { cls: 'wall', params: context };
  if (status === 404) return { cls: 'not_found', params: context };
  if (status !== null && status >= 400) return { cls: 'http_error', params: context };
  return null;
}

// ActionExecutor's DETACHED_MARKER, which actionErrorMessage appends (fix plan 1.6).
const DETACHED = /the element was detached from the DOM: the page re-rendered it/;

/**
 * A scrape_with_actions selector failure, read against the chain (fix plan
 * 5.7): the element was re-rendered mid-action; the click or press before the
 * failed action loaded no page; or an action moved the page away from where
 * the chain began (`navigate` entries do not count: the caller moved it on
 * purpose). Null when none applies, and the plain selector hint stands.
 *
 * @returns {{ cls: 'selector_detached'|'selector_no_navigation'|'selector_moved_away', params: object } | null}
 */
export function refineSelectorFailure(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const results = Array.isArray(parsed.actionResults) ? parsed.actionResults : [];
  const failedIndex = results.findLastIndex((r) => r?.success === false);
  const errors = [parsed.error, results[failedIndex]?.error].filter((e) => typeof e === 'string');
  if (errors.some((e) => DETACHED.test(e))) return { cls: 'selector_detached', params: {} };
  for (let i = failedIndex - 1; i >= 0; i--) {
    const r = results[i];
    if (r?.type !== 'click' && r?.type !== 'press') continue;
    if (r.navigated === false) return { cls: 'selector_no_navigation', params: { index: i, type: r.type } };
    break;
  }
  const where = (n) => n?.finalUrl || n?.url;
  const moves = (Array.isArray(parsed.navigations) ? parsed.navigations : []).filter((n) => n && n.trigger !== 'navigate');
  if (moves.length > 1 && where(moves.at(-1)) && where(moves.at(-1)) !== where(moves[0])) {
    return { cls: 'selector_moved_away', params: { url: where(moves.at(-1)) } };
  }
  return null;
}

/**
 * A robots refusal of a move an action made onto an HTTP error page: the last
 * navigation has a `trigger` (an action caused it) and a status of 400 or
 * more. Null otherwise, and the robots hint stands.
 */
function movedToErrorPage(parsed, params = {}) {
  const last = Array.isArray(parsed?.navigations) ? parsed.navigations.at(-1) : null;
  if (!last?.trigger || !(last.httpStatus >= 400)) return null;
  return {
    status: last.httpStatus,
    stealth: params?.browserOptions?.stealth === true,
    engine: parsed.engine ?? params?.browserOptions?.engine ?? null
  };
}

/** The strings that describe what went wrong: the error fields, or the whole text. */
export function errorStrings(parsed, text) {
  if (!parsed) return [text];
  const out = [parsed.error, parsed.message, parsed.details, parsed.error?.message];
  if (Array.isArray(parsed.errors)) out.push(...parsed.errors);
  return out.filter((s) => typeof s === 'string');
}

/** `"path": ["options", "maxTopics"]` in a ZodError dump -> "options.maxTopics" */
function zodPaths(text) {
  const paths = [];
  for (const m of text.matchAll(/"path":\s*\[([^\]]*)\]/g)) {
    const parts = [...m[1].matchAll(/"([^"]*)"|(\d+)/g)].map((p) => p[1] ?? p[2]);
    if (parts.length && !paths.includes(parts.join('.'))) paths.push(parts.join('.'));
  }
  return paths.slice(0, 3);
}

/**
 * The class of a failure, from an explicit code in the body, the compliance
 * gate's refusal flag, the body's HTTP status, then well-known message
 * patterns; null when none applies (the tool's generic hint stands).
 *
 * @returns {{ cls: string, params?: string[] } | null}
 */
export function classifyError(parsed, text) {
  const codes = [parsed?.code, parsed?.error_code, parsed?.error?.code].filter(Boolean);
  const refusal = preflightRefusal();
  const msg = errorStrings(parsed, text).join('\n');
  const status = parsed?.status ?? parsed?.statusCode;

  if (codes.includes('SSRF_BLOCKED') || refusal === 'SSRF_BLOCKED' || /\bSSRF Protection\b/.test(msg)) return { cls: 'ssrf' };
  // A redirect onto another host's disallowing robots.txt (robotsGate.js RedirectBlockedError) is a wall, not robots.
  if (codes.includes('BLOCKED') || refusal === 'BLOCKED' || /a different host whose robots\.txt disallows this crawler/.test(msg)) return { cls: 'blocked' };
  if (codes.includes('ROBOTS_DISALLOWED') || refusal === 'ROBOTS_DISALLOWED' || /robots\.txt on \S+ disallows/.test(msg)) return { cls: 'robots' };
  if (codes.includes('HOST_BLOCKED') || refusal === 'HOST_BLOCKED' || /permanent blocklist/.test(msg)) return { cls: 'host_blocked' };
  if (status === 404 || /\bHTTP 404\b|\b404 Not Found\b|\bENOTFOUND\b/i.test(msg)) return { cls: 'not_found' };
  // "Could not reach <url> (connect ECONNREFUSED 1.2.3.4:9)": after ssrf, so a refused private address stays ssrf.
  if (/\bECONNREFUSED\b/.test(msg)) return { cls: 'refused' };
  // "url is required for scrape operation" (stealth_mode, localization): the name is the parameter.
  const missing = msg.match(/\b([a-z][A-Za-z_]*) is required for (?:\w+ )?operation\b/);
  // Before timeout: a schema message may mention a `timeout` parameter.
  if (missing || /ZodError|"code":\s*"(?:invalid_[a-z_]+|too_small|too_big|unrecognized_keys|custom)"|\bInvalid (?:input|option|enum value|arguments?)\b|\bvalidation (?:failed|error)\b|\bparameter is required\b/i.test(msg)) {
    return { cls: 'validation', params: missing ? [missing[1]] : zodPaths(msg) };
  }
  if (/\bContext not found\b/.test(msg)) return { cls: 'unknown_context' };
  // extract_with_llm: 'Ollama model "x" is not pulled. Run: "ollama pull x"' - Ollama is up, the model is missing.
  if (/\bOllama model "[^"]*" is not pulled\b/.test(msg)) return { cls: 'model_not_pulled' };
  if (/, not a text field\b/.test(msg)) return { cls: 'not_editable' };
  if (/named an element the page replaced after the snapshot/.test(msg)) return { cls: 'stale_ref' };
  // Before timeout and selector: the refusal can sit beside a failed wait.
  if (/JavaScript execution is disabled/.test(msg)) return { cls: 'js_disabled' };
  const timedOut = /\btime[ds]? ?out\b|\bTimeout \d+ ?ms exceeded|\bETIMEDOUT\b|aborted due to timeout/i.test(msg);
  // A selector that matched nothing is a selector problem, not a slow site.
  // Playwright's "Call log: waiting for locator(...)" is stripped before this
  // runs (errorText.js), but the API prefix of an element wait stays:
  // "locator.click: Timeout 4000ms exceeded."
  if (/\bNo elements? (?:found|matched) (?:for )?selector\b/i.test(msg) ||
      (timedOut && /\b(?:locator|elementHandle)\.\w+:|\bwaitForSelector\b|waiting for (?:locator|selector)/i.test(msg))) {
    return { cls: 'selector' };
  }
  // Any other wait (page.waitForFunction for a text wait) is the tool hint's.
  if (timedOut && !/waiting for (?:locator|selector)|waitFor/i.test(msg)) return { cls: 'timeout' };
  return null;
}

/** The hint for this result: the second-stage hint after an escalation, the error class's, else the tool's. */
function hintFor(toolName, parsed, text, params) {
  if (toolName === 'scrape' && parsed?.suggested_urls?.length) {
    return CLASS_HINTS.not_found_suggested(toolName, { url: parsed.suggested_urls[0] });
  }
  if (ESCALATING_TOOLS.has(toolName) && parsed?.escalated === true) return SCRAPE_ESCALATED_HINT;
  const c = classifyError(parsed, text);
  if (toolName === 'scrape_with_actions' && c?.cls === 'robots') {
    const moved = movedToErrorPage(parsed, params);
    if (moved) return CLASS_HINTS.moved_to_error(toolName, moved);
  }
  if (toolName === 'scrape_with_actions' && !CHAIN_FAILURE_YIELDS_TO.has(c?.cls)) {
    const chain = classifyChainFailure(parsed, params);
    if (chain) return CLASS_HINTS[chain.cls](toolName, chain.params);
  }
  if (toolName === 'scrape_with_actions' && c?.cls === 'selector') {
    const refined = refineSelectorFailure(parsed);
    if (refined) return CLASS_HINTS[refined.cls](toolName, refined.params);
  }
  return c ? CLASS_HINTS[c.cls](toolName, c.params) : FALLBACK_HINTS[toolName];
}

/** The next step a failed result carries once appendFallbackHint has run. */
export function nextStepOf(result) {
  const parsed = failure(result)?.parsed;
  return parsed ? parsed.next_step : result?.content?.[0]?.text?.match(/\nNext step: ([\s\S]+)$/)?.[1];
}

/**
 * Append the hint for `toolName` to a failed result in place: `isError: true`,
 * or a JSON body with `success: false` (several tools return that without the
 * flag). No-op for success results, unknown tools, non-text content, or a
 * hint already present. `params` (the call's input) picks the wording for a
 * blocked scrape_with_actions chain.
 */
export function appendFallbackHint(toolName, result, params) {
  if (!FALLBACK_HINTS[toolName]) return result;
  // Parsed first: which hint a `scrape` failure gets depends on whether the
  // body says the escalation already ran.
  const failed = failure(result);
  if (!failed) return result;
  const first = result.content[0];
  const { parsed } = failed;

  // An error that already names its next step — a reddit.com refusal points
  // at reddit_search — keeps it: the tool's generic hint would contradict it.
  if (parsed?.next_step || /\bNext step:/.test(first.text)) return result;
  const hint = hintFor(toolName, parsed, first.text, params);
  if (!hint || first.text.includes(hint)) return result;
  if (parsed) {
    parsed.next_step = hint;
    first.text = JSON.stringify(parsed, null, 2);
    // Clients that show structuredContent never see the text copy (R25 0.2).
    if (result.structuredContent && typeof result.structuredContent === 'object') {
      result.structuredContent.next_step = hint;
    }
    return result;
  }
  first.text = `${first.text}\nNext step: ${hint}`;
  return result;
}

/**
 * BrowserSessionTool — `browser_session`: one browser page the caller keeps
 * across several tool calls, driven by an `operation` enum.
 *
 * `scrape_with_actions` is one-shot and blind: the agent has to name up to 20
 * actions up front, guessing selectors for a page it has never seen, and the
 * browser closes when the call returns. A session inverts that loop — open,
 * look (`snapshot`), act on the refs the snapshot handed back, look again —
 * and one login is paid for once instead of once per call.
 *
 * Everything here is assembled from parts that already exist, deliberately:
 *   - `ActionExecutor.initializePage()` is the `open` primitive, SSRF guard and
 *     robots gate included, and `executeActionsOnPage()` runs actions against a
 *     page it does not own (the `navigate` action re-gates every hop itself).
 *   - Element refs live in a page-scoped WeakMap in core/browser/snapshot.js, so
 *     a session that keeps its page keeps its refs across calls for free, and
 *     loses them exactly when it should — on navigation.
 *   - `BrowserSessionStore` holds the sessions, the two TTL clocks and the caps.
 *   - `ExtractContentTool` turns the live DOM into the requested formats.
 *
 * Ownership is a tenant boundary, not a nicety — see ownerId() for what that
 * means for the hosted REST path, which is served only to a request carrying a
 * per-user owner token and refused to any other.
 */

import { z } from 'zod';
import { load } from 'cheerio';
import { absoluteUrls } from 'crawlforge-extractors';
import { createHash } from 'node:crypto';

import ActionExecutor from '../../core/ActionExecutor.js';
import ExtractContentTool from '../extract/extractContent.js';
import BrowserSessionStore, {
  TTL_MIN_MS,
  TTL_MAX_MS,
  ACTIVITY_TTL_MIN_MS,
  ACTIVITY_TTL_MAX_MS
} from '../../core/browser/SessionStore.js';
import { captureSnapshot } from '../../core/browser/snapshot.js';
import authManager from '../../core/AuthManager.js';
import { isCreatorModeVerified } from '../../core/creatorMode.js';
import { internalOwnerToken, isInternalRequest } from '../../server/requestContext.js';
import { isRemoteTransport } from '../../utils/remoteMode.js';
import { htmlToMarkdown } from '../../utils/htmlToMarkdown.js';
import { stealthDocumentVerdict } from '../../utils/stealthVerdict.js';
import { resolveStealthEngine } from '../../core/StealthBrowserManager.js';
import { actionQueue as sharedActionQueue } from '../../core/browser/actionQueue.js';

const SECOND = 1000;

/** The prefix that marks an owner id derived from a hosted REST owner token. */
const REST_OWNER_PREFIX = 'rest:';

/**
 * A hosted REST customer may hold ONE session at a time, where a stdio install
 * keeps the store's default of three.
 *
 * Arithmetic, not caution. On Render MAX_BROWSER_CONTEXTS=6, so
 * DEFAULT_MAX_SESSIONS_TOTAL is floor(6/2) = 3 for the WHOLE box while
 * DEFAULT_MAX_SESSIONS_PER_OWNER is 3 — meaning one REST customer opening three
 * sessions occupies the entire hosted session capacity, and every other paying
 * customer is refused until those sessions age out, up to ten minutes later.
 * Capping REST owners at one lets three distinct customers work at once.
 *
 * stdio and self-hosted installs keep the three: there the process IS the
 * customer, the box is theirs, and there is nobody else to lock out.
 */
const REST_MAX_SESSIONS_PER_OWNER = 1;

/**
 * The action array is `scrape_with_actions`' own, passed through untouched:
 * ActionExecutor validates each action against its own union as it runs it, and
 * a fourth copy of that union here could only drift from the three that exist.
 *
 * The two fields below are not decoration. ActionExecutor parses each action but
 * discards the parsed value, so an action that arrives without them keeps the
 * undefined it came with — and `action.retries > 0` is the gate on error
 * recovery, `action.continueOnError` the per-action failure policy. These are
 * the same defaults ScrapeWithActionsTool's schema stamps.
 */
const SessionActionSchema = z.object({
  type: z.string(),
  continueOnError: z.boolean().default(false),
  retries: z.number().min(0).max(5).default(1),
  // The third default ActionExecutor declares and then throws away. It is read
  // only by executeJavaScript, where `action.returnResult ? result : undefined`
  // decides whether the script's return value survives at all — so without it
  // stamped here every executeJavaScript in a session succeeded and handed back
  // nothing, while the same action through scrape_with_actions (which keeps its
  // parsed value) returned the data. Harmless on the action types that ignore it.
  returnResult: z.boolean().default(true)
}).passthrough();

const BrowserSessionSchema = z.object({
  operation: z.enum(['open', 'snapshot', 'act', 'read', 'screenshot', 'close', 'list']),
  session_id: z.string().optional(),

  // open. ttl/activity_ttl are seconds, as Firecrawl's are, so anyone arriving
  // from their docs reads the same numbers; the store works in milliseconds.
  url: z.string().url().optional(),
  stealth: z.boolean().default(false),
  // Which stealth engine the session runs on. Only meaningful with stealth:true
  // — the standard pool is Chromium and camoufox exists only on the stealth
  // path — so "camoufox" without stealth is refused rather than quietly
  // downgraded (see openSession).
  engine: z.enum(['auto', 'chromium', 'camoufox', 'playwright']).default('auto'),
  ttl: z.number().min(TTL_MIN_MS / SECOND).max(TTL_MAX_MS / SECOND).optional(),
  activity_ttl: z.number().min(ACTIVITY_TTL_MIN_MS / SECOND).max(ACTIVITY_TTL_MAX_MS / SECOND).optional(),
  viewport: z.object({
    width: z.number().min(800).max(1920),
    height: z.number().min(600).max(1080)
  }).optional(),
  timeout: z.number().min(10000).max(120000).default(30000),

  // Applies to the call it is sent on: on `open` to the first load, on `act` to
  // every navigate in that call, and on any call to wherever the page has moved
  // since it was last checked (a click, a form, a script). It is never
  // remembered by the session, so an override has to be repeated as
  // deliberately as it was made. A URL that passed is not asked about again.
  respect_robots: z.boolean().optional(),

  // snapshot
  interactive_only: z.boolean().default(true),
  max_nodes: z.number().min(1).max(1000).optional(),

  // act
  actions: z.array(SessionActionSchema).min(1).max(20).optional(),
  continue_on_error: z.boolean().default(false),

  // read
  formats: z.array(z.enum(['markdown', 'html', 'text', 'json'])).default(['markdown']),
  // false (the default here, unlike `scrape`) reads the whole page. A session
  // is opened on app pages, listings and results, where Readability's single
  // "main" block left out a whole quote and an author name (R24).
  onlyMainContent: z.boolean().default(false),

  // screenshot
  full_page: z.boolean().default(false),
  format: z.enum(['png', 'jpeg']).default('png'),
  quality: z.number().min(0).max(100).default(80),
  selector: z.string().optional()
});

/** A refusal a caller (and a test) can match on by code rather than by prose. */
function refuse(code, message) {
  const error = new Error(message);
  error.name = 'BrowserSessionRefusal';
  error.code = code;
  return error;
}

/**
 * The session fields every operation echoes back, in the same shape a store
 * list row carries. Read it after touch() so the idle clock is the fresh one.
 */
function sessionInfo(session) {
  return {
    sessionId: session.id,
    url: session.url,
    stealth: session.stealth,
    // Which engine actually ran, read off the page BrowserProcessor stamped —
    // not the engine that was asked for. With engine:"auto" those differ
    // whenever camoufox is not installed, and the whole point of a resolved
    // engine is that the caller can see which one it got.
    ...(session.page?.__crawlforgeEngine ? { engine: session.page.__crawlforgeEngine } : {}),
    expiresAt: session.createdAt + session.ttlMs,
    idleExpiresAt: session.lastUsedAt + session.activityTtlMs
  };
}

/**
 * The verdict fields a result carries when there is something to say about the
 * document — the same names `scrape` and `scrape_with_actions` publish.
 */
function verdictFields(verdict) {
  return {
    ...(Number.isInteger(verdict.status) ? { httpStatus: verdict.status } : {}),
    ...(verdict.blocked ? { blocked: verdict.blocked } : {})
  };
}

/**
 * `scrape_with_actions` publishes an executeJavaScript action's return value as
 * a flat `jsResult` beside the nested one (processActionResults); a session's
 * `act` returned the nested shape alone, so the same action read differently
 * depending on which tool ran it. Same hoist, same field name.
 */
function withJsResult(result) {
  if (result?.type !== 'executeJavaScript' || !result.result) return result;
  return { ...result, jsResult: result.result.result };
}

/**
 * A screenshot action's image travels once, in `screenshots[]`, which the
 * server publishes as crawlforge://screenshot/{actionId} — the action's id.
 * Its copy in the action result is replaced by that URI, as scrape_with_actions
 * does: left in, the same base64 came back inline beside the resource (R24).
 */
function withoutScreenshotData(result) {
  if (result?.type !== 'screenshot' || typeof result.result?.data !== 'string') return result;
  const { data, ...rest } = result.result;
  return { ...result, result: { ...rest, resourceUri: `crawlforge://screenshot/${result.id}` } };
}

/**
 * The gate's warnings — a respect_robots override, a crawl-delay note — are
 * what the shared parameter description promises the caller gets back
 * ("returns a warning in the response"). `scrape` publishes them through
 * unifiedScrape; the browser path dropped them on the floor, so a session that
 * overrode robots.txt was told nothing at all (R23, 2026-09-13).
 *
 * Last navigation wins, the same rule `__crawlforgeNavigation` follows: the
 * warnings describe the hop the caller just made, not every hop of the session.
 */
function gateWarningFields(page) {
  return warningFields(page?.__crawlforgeGateWarnings);
}

/** The same `warnings` field, for a list that is not only the gate's. */
function warningFields(warnings) {
  return warnings?.length ? { warnings } : {};
}

export class BrowserSessionTool {
  constructor(options = {}) {
    const {
      actionExecutor = null,
      extractContentTool = null,
      store = null,
      storeOptions = {},
      enableLogging = true,
      // The process-wide browser-slot limiter shared with scrape_with_actions.
      // Injectable for tests only.
      actionQueue = sharedActionQueue
    } = options;

    // An injected executor belongs to whoever built it (server.js hands us
    // scrape_with_actions'), and destroying it would take that tool's browser
    // down with ours. Only an executor we made ourselves is ours to destroy.
    this._ownsExecutor = !actionExecutor;
    this.actionExecutor = actionExecutor || new ActionExecutor({ enableLogging });
    this.extractContentTool = extractContentTool || new ExtractContentTool();
    this.storeOptions = storeOptions;
    this.store = store || new BrowserSessionStore(storeOptions);
    this.actionQueue = actionQueue;
  }

  async execute(params) {
    const validated = BrowserSessionSchema.parse(params);
    const ownerId = this.ownerId();

    switch (validated.operation) {
      case 'open': return await this.openSession(validated, ownerId);
      case 'snapshot': return await this.snapshotSession(validated, ownerId);
      case 'act': return await this.actOnSession(validated, ownerId);
      case 'read': return await this.readSession(validated, ownerId);
      case 'screenshot': return await this.screenshotSession(validated, ownerId);
      case 'close': return await this.closeSession(validated, ownerId);
      case 'list': return this.listSessions(ownerId);
    }
  }

  /**
   * Who the caller is — the identity every session is bound to and every
   * lookup is scoped by.
   *
   * On the hosted REST path the shared secret is not an identity. The website's
   * proxy authenticates to this server with a single X-Internal-Secret
   * (`authenticateRequest` in src/server/transports/streamableHttp.js), so
   * every REST customer arrives as the same internal caller; binding a session
   * to THAT would put all of them inside one tenant, where any customer could
   * name any other customer's session id and be handed their logged-in browser.
   * The per-user owner token is the missing half: the proxy derives it per end
   * user and sends it on X-CrawlForge-Owner, the transport honours it only on a
   * request that already proved the secret, and it lands here as the tenant key.
   *
   * NO FALLBACK WHEN IT IS ABSENT, DELIBERATELY — do not "tidy" the refusal
   * below into a default owner. It is what makes the two repos safe to deploy
   * in either order: an old server ignores the new header, a new server meets
   * an old website that sends none, and in both cases sessions are refused
   * rather than silently collapsing into one shared tenant. A missing owner is
   * a missing tenant boundary, and the honest answer to that is "no session".
   *
   * Everywhere else the install is the tenant: over stdio, and over self-hosted
   * HTTP authenticated with the install's API key or an OAuth token, the same
   * configured key stands behind every request. Its digest is the owner id; the
   * key itself never leaves this method.
   */
  ownerId() {
    if (isInternalRequest()) {
      const ownerToken = internalOwnerToken();
      if (ownerToken) return `${REST_OWNER_PREFIX}${ownerToken}`;

      throw refuse(
        'SESSIONS_NOT_AVAILABLE_OVER_REST',
        'browser_session could not be opened over the CrawlForge REST API: the API proxy ' +
        'authenticated as a shared internal caller without saying which customer this request ' +
        'belongs to, so a session id could not be bound to the account that opened it. That is ' +
        'usually a version skew mid-deploy — try again shortly. Meanwhile, use ' +
        'scrape_with_actions for a one-shot interaction chain, or run the CrawlForge MCP ' +
        'server locally (stdio) where sessions work normally.'
      );
    }

    const apiKey = authManager.getConfig()?.apiKey;
    return apiKey
      ? `key:${createHash('sha256').update(apiKey).digest('hex').slice(0, 16)}`
      : 'local';
  }

  /**
   * The session this operation names, or the same "session not found" an
   * unknown id gets. The store raises one error for unknown, wrong-owner and
   * expired alike, which is what keeps ids non-enumerable — never answer a
   * wrong owner with "forbidden".
   */
  requireSession(params, ownerId) {
    if (!params.session_id) {
      throw new Error(
        `operation "${params.operation}" requires session_id — the id returned by operation:"open".`
      );
    }
    return this.store.get(params.session_id, ownerId);
  }

  async openSession(params, ownerId) {
    if (!params.url) {
      throw new Error('operation "open" requires a url to load the session on.');
    }

    // camoufox is the stealth browser's Firefox engine; the plain session runs
    // on the shared Chromium pool, where there is nothing to switch. Refusing
    // beats opening a session on the engine the caller did not ask for and
    // saying so in a warning nobody reads. "auto"/"chromium"/"playwright" need
    // no refusal: Chromium is what they would have got.
    if (!params.stealth && params.engine === 'camoufox') {
      throw refuse(
        'ENGINE_NEEDS_STEALTH',
        'engine:"camoufox" requires stealth:true — the Firefox anti-detect engine exists only on ' +
        'the stealth path. Open with stealth:true, or drop engine to use the standard Chromium browser.'
      );
    }

    const browserOptions = {
      headless: true,
      viewportWidth: params.viewport?.width,
      viewportHeight: params.viewport?.height,
      timeout: params.timeout,
      respectRobots: params.respect_robots,
      tool: 'browser_session'
    };
    // Resolved here rather than downstream so an "auto" that lands on Chromium
    // because camoufox is absent can be said out loud in this call's result.
    let engineWarning = null;
    if (params.stealth) {
      const resolved = await resolveStealthEngine(params.engine);
      engineWarning = resolved.fallbackWarning;
      browserOptions.stealthMode = { enabled: true, engine: resolved.engine };
    }

    // initializePage runs the SSRF guard, then the blocklist/robots gate, and
    // only then creates a page and navigates — closing the page itself if any
    // of that fails. That is the whole of 2.5's gating on `open`, which is why
    // this is not page.goto() behind a gate written here.
    //
    // Page creation and the first navigation take a slot from the browser
    // budget scrape_with_actions draws on, so a burst of opens queues behind
    // (and alongside) action chains instead of piling onto the box. The slot is
    // released as soon as the page is up — a live session must NOT hold it for
    // its TTL, or three open sessions would starve every scrape_with_actions
    // call for up to an hour. How many sessions may stay open is the store's
    // per-owner and total caps below, which still refuse rather than queue.
    const page = await this.actionQueue.run(
      () => this.actionExecutor.initializePage(params.url, browserOptions),
      { label: 'browser_session open' }
    );
    const releasePage = this.releaser(page, params.stealth);

    let session;
    try {
      // The load was gated; a script may have moved the page on since.
      await this.actionExecutor.assertPageAllowed(page, browserOptions);
      session = this.store.create({
        ownerId,
        page,
        releasePage,
        url: page.url(),
        stealth: params.stealth,
        ttlMs: params.ttl === undefined ? undefined : params.ttl * SECOND,
        activityTtlMs: params.activity_ttl === undefined ? undefined : params.activity_ttl * SECOND,
        // undefined for every other owner, which leaves the store's own cap in
        // force — the override exists for the hosted box alone.
        maxPerOwner: ownerId.startsWith(REST_OWNER_PREFIX) ? REST_MAX_SESSIONS_PER_OWNER : undefined
      });
    } catch (error) {
      // A cap refusal, or a page the gate refused, arrives with a live page in
      // hand. Give it back before rethrowing, or the refused call leaks the
      // context it just pinned.
      await releasePage();
      throw error;
    }

    // The session opened; whether the document it landed on is the page is a
    // separate question. g2.com answered `open` with a DataDome 403 whose body
    // was empty, and this returned success:true with no status at all, while
    // `scrape` on the same URL named the vendor and the 403 — the same fault
    // R18 found in scrape_with_actions (2026-09-04), in the one browser tool
    // that never learned the lesson.
    const verdict = await this.pageVerdict(page, { stealth: params.stealth });

    return {
      success: verdict.success,
      operation: 'open',
      ...sessionInfo(session),
      ...verdictFields(verdict),
      // One warnings array: the engine fallback rides with the gate's, or it
      // would overwrite them (both spread a `warnings` key).
      ...warningFields([...(engineWarning ? [engineWarning] : []), ...(page?.__crawlforgeGateWarnings || [])]),
      // The page is a wall, but the session behind it is real and holds a
      // browser context — say so, or a caller reading only `success` abandons
      // it to its TTL instead of closing it or acting through the challenge.
      ...(verdict.error
        ? { error: `${verdict.error} The session is open as ${session.id}: act on it, or close it.` }
        : {})
    };
  }

  /**
   * What the session's page currently is: the page, a bot wall, an HTTP error
   * page, or an error placeholder. One helper, shared with `scrape` and
   * `scrape_with_actions`, so all three name a block identically instead of
   * this tool staying silent about it.
   *
   * `allowEmpty` because a session is routinely opened on an app shell that
   * only paints after the actions the caller is about to send — an empty
   * document is a normal starting state here, not a failure. A real wall still
   * fails on its challenge signature or its HTTP status, which is what the
   * empty-document rule would have caught anyway.
   *
   * Never throws. A verdict is a diagnosis; a page that cannot be read for one
   * (closed, mid-navigation) must not fail the operation being diagnosed.
   */
  async pageVerdict(page, { stealth = false, ...known } = {}) {
    try {
      const title = known.title !== undefined ? known.title : await page.title();
      const html = known.html !== undefined ? known.html : await page.content();
      const text = known.text !== undefined
        ? known.text
        : await page.evaluate(() => document.body?.innerText || '');

      return stealthDocumentVerdict(
        { url: page.url(), title, text, html, status: page.__crawlforgeNavigation?.status ?? null },
        // The verdict's messages name whatever fetched the document, and its
        // default is the stealth browser. A plain session is not that, and
        // telling someone "the stealth browser did not pass it" when they never
        // asked for stealth hides the one retry that might work.
        { allowEmpty: true, fetcher: stealth ? 'the stealth browser session' : 'the browser session' }
      );
    } catch {
      return { success: true, status: null };
    }
  }

  /**
   * Read from a session's page once the URL it stands on has passed the gate.
   *
   * A session's page outlives the call that loaded it, and between calls it
   * can go anywhere: the last `act` clicked a link, or a script redirected.
   * ActionExecutor.readGated holds it to the SSRF guard and the blocklist/
   * robots gate on both sides of the read, with this call's `respect_robots`.
   */
  readPage(session, params, read) {
    return this.actionExecutor.readGated(
      session.page,
      { respectRobots: params.respect_robots, tool: 'browser_session' },
      read
    );
  }

  async snapshotSession(params, ownerId) {
    const session = this.requireSession(params, ownerId);

    const snapshot = await this.readPage(session, params, () => captureSnapshot(session.page, {
      interactiveOnly: params.interactive_only,
      maxNodes: params.max_nodes
    }));

    this.store.touch(session, session.page.url());
    return { success: true, operation: 'snapshot', ...sessionInfo(session), snapshot };
  }

  async actOnSession(params, ownerId) {
    if (!params.actions?.length) {
      throw new Error('operation "act" requires an actions array.');
    }
    const session = this.requireSession(params, ownerId);

    // D6: arbitrary JavaScript in a browser on OUR infrastructure is a
    // materially different act from the same JavaScript in a browser on the
    // caller's own laptop. Over stdio or loopback the caller is the local user
    // and executeJavaScriptAction's own ALLOW_JAVASCRIPT_EXECUTION flag is the
    // control; served to a network, it is refused outright. Creator mode is the
    // maintainer's own box, so it keeps the local answer.
    if (params.actions.some((action) => action.type === 'executeJavaScript') &&
        isRemoteTransport() && !isCreatorModeVerified()) {
      throw refuse(
        'JS_EXECUTION_REFUSED_REMOTE',
        'executeJavaScript is refused in a browser session on a remotely-served CrawlForge ' +
        'instance: the script would run in a browser on the server, not on your machine. ' +
        'Use the click / type / select / press actions, or run the MCP server locally over stdio.'
      );
    }

    // Every `navigate` in here re-runs the SSRF guard and the blocklist/robots
    // gate inside executeNavigateAction, and every action is bracketed by the
    // same check on wherever the page has moved (executeGatedAction) — the
    // reason the gate is not repeated here. A long-lived session is a
    // repeatable navigation primitive, so those checks are what stop it
    // becoming an SSRF hop.
    const result = await this.actionExecutor.executeActionsOnPage(session.page, params.actions, {
      continueOnError: params.continue_on_error,
      timeout: params.timeout,
      browserOptions: { respectRobots: params.respect_robots, tool: 'browser_session' }
    });

    this.store.touch(session, result.finalUrl);
    return {
      success: result.success,
      operation: 'act',
      ...sessionInfo(session),
      // The status of the last navigation this chain made, if it made one —
      // a `navigate` action onto a 404 or a wall is otherwise invisible.
      ...(Number.isInteger(session.page.__crawlforgeNavigation?.status)
        ? { httpStatus: session.page.__crawlforgeNavigation.status }
        : {}),
      ...gateWarningFields(session.page),
      error: result.error,
      actionResults: result.results.map(withJsResult).map(withoutScreenshotData),
      screenshots: result.screenshots,
      ...(result.capturedStates.length > 0 ? { capturedStates: result.capturedStates } : {}),
      stats: result.stats
    };
  }

  async readSession(params, ownerId) {
    const session = this.requireSession(params, ownerId);
    const { url, html } = await this.readPage(session, params, async () => ({
      url: session.page.url(),
      html: await session.page.content()
    }));

    const options = {};
    if (params.formats.includes('markdown')) options.outputFormat = 'markdown';
    if (params.formats.includes('html')) options.includeRawHTML = true;

    // The live post-action DOM is already in hand, so extract_content is handed
    // that rather than the url: a re-fetch would arrive without the session's
    // cookies and before everything the session has clicked, which is the whole
    // point of having one.
    const extracted = await this.extractContentTool.execute({ url, html, options });

    // The whole page unless main content was asked for: the body's text with
    // what is never rendered removed — the same strip scrape_with_actions does.
    let text = extracted.content?.text || '';
    if (!params.onlyMainContent) {
      const $ = load(html);
      $('script, style, noscript, template, noframes').remove();
      // A frame page has a <frameset> where the body would be.
      text = $('body, frameset').first().text().replace(/\s+/g, ' ').trim();
    }

    const content = {};
    if (params.formats.includes('text')) {
      content.text = text;
    }
    if (params.formats.includes('html')) {
      content.html = extracted.content?.html || html;
    }
    if (params.formats.includes('markdown')) {
      // Readability finds no article on most app pages, and then no markdown is
      // produced at all (R20, 2026-09-07). Convert the DOM we hold instead of
      // handing back a placeholder. The raw DOM carries no base URL, so its
      // links are resolved against the page first: HN's "item?id=…" hrefs came
      // back relative and unusable (R25, 2026-10-19).
      let markdown = params.onlyMainContent && extracted.content?.markdown;
      if (!markdown) {
        const $page = load(html);
        absoluteUrls($page, url);
        markdown = htmlToMarkdown($page.html());
      }
      content.markdown = markdown;
    }
    if (params.formats.includes('json')) {
      content.json = {
        title: extracted.title ?? null,
        metadata: extracted.metadata || {},
        structuredData: extracted.structuredData
      };
    }

    // Read is where the content is actually handed over, so it is the last
    // place a wall can be named before a caller treats it as the page: g2.com
    // came back here as the single word "g2.com" with success:true. The
    // document is already in hand, so this costs no extra page work.
    const verdict = await this.pageVerdict(session.page, {
      stealth: session.stealth,
      title: extracted.title ?? '',
      text,
      html
    });

    this.store.touch(session, url);
    return {
      success: verdict.success,
      operation: 'read',
      ...sessionInfo(session),
      ...verdictFields(verdict),
      ...(verdict.error ? { error: verdict.error } : {}),
      title: extracted.title ?? null,
      extractionMethod: params.onlyMainContent ? extracted.extractionMethod : 'full_page',
      content
    };
  }

  async screenshotSession(params, ownerId) {
    const session = this.requireSession(params, ownerId);

    const shot = await this.readPage(session, params, () => this.actionExecutor.captureScreenshot(session.page, {
      fullPage: params.full_page,
      format: params.format,
      quality: params.quality,
      selector: params.selector
    }));

    this.store.touch(session, session.page.url());
    // The actionId is what lets the server publish the image as a
    // crawlforge://screenshot/{actionId} resource and drop the base64 from the
    // result — a full-page PNG inline is megabytes (R21, 2026-09-09).
    return {
      success: true,
      operation: 'screenshot',
      ...sessionInfo(session),
      screenshot: { actionId: this.actionExecutor.generateActionId(), ...shot }
    };
  }

  async closeSession(params, ownerId) {
    if (!params.session_id) {
      throw new Error('operation "close" requires session_id.');
    }
    await this.store.close(params.session_id, ownerId);
    return { success: true, operation: 'close', sessionId: params.session_id, closed: true };
  }

  listSessions(ownerId) {
    const sessions = this.store.list(ownerId).map(({ id, ...rest }) => ({ sessionId: id, ...rest }));
    return { success: true, operation: 'list', count: sessions.length, sessions };
  }

  /**
   * How a page goes back: the closure the store calls on close, on expiry and
   * at shutdown.
   *
   * Copied from executeActionChain's `finally`, and the halves are not
   * interchangeable. A stealth page goes through the manager so its pooled
   * context slot is freed as well as the renderer; a standard page must also
   * close the BrowserContext createPage() gave it, because nothing else tracks
   * that one. Getting this wrong pins a context until the process dies, which
   * on the 2 GB Render box is an outage rather than a leak.
   */
  releaser(page, stealth) {
    return async () => {
      if (stealth) {
        await this.actionExecutor.browserProcessor.releaseStealthPage(page);
        return;
      }
      const context = page.context();
      try { await page.close(); } catch (_) { /* ignore close errors */ }
      try { await context.close(); } catch (_) { /* ignore close errors */ }
    };
  }

  /**
   * Close every live session, leaving the tool able to open more.
   *
   * This is the half the stealth-cleanup lever needs: `stealth_mode`
   * operation:"cleanup" tears down the stealth browser, so every page a stealth
   * session is holding dies with it and those sessions have to go too — but the
   * tool itself must still work afterwards. The store is replaced rather than
   * reused because destroy() also stops its sweep timer, and an injected store
   * is replaced along with the rest.
   */
  async cleanup() {
    await this.store.destroy();
    this.store = new BrowserSessionStore(this.storeOptions);
  }

  /**
   * Process exit: close the sessions, then the browser — but only if the
   * executor is ours. Sessions always close here; that is why this tool is in
   * server.js's shutdown list even when it shares another tool's executor.
   */
  async destroy() {
    await this.store.destroy();
    if (this._ownsExecutor) await this.actionExecutor.destroy();
  }
}

export default BrowserSessionTool;

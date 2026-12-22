/**
 * reddit_search tool
 *
 * Searches Reddit posts and comments, or reads a full comment thread.
 *
 * reddit.com hard-blocks non-browser clients (403 on fetch, stealth browsers
 * included — the block is IP/TLS-reputation based), so this tool never touches
 * reddit.com. It queries the two community-run Reddit archives instead:
 *
 * - Arctic Shift (https://arctic-shift.photon-reddit.com) — near-real-time
 *   ingestion, comment trees, richer endpoints. Constraint from its API docs:
 *   keyword search (`query`/`body`) only works when scoped to a subreddit,
 *   author, or post — NOT across all of Reddit.
 * - PullPush (https://api.pullpush.io) — Pushshift-compatible, supports
 *   cross-subreddit full-text search, but has known post-2023 archive gaps
 *   and recurring outages.
 *
 * Routing: Arctic Shift first, PullPush second. A scoped search queries
 * Arctic Shift and, if that fails, PullPush. An unscoped keyword search finds
 * posts through a site-restricted web search and reads them — or searches
 * their comments — in Arctic Shift by id, then falls back to PullPush's own
 * full-text search. Thread mode is Arctic Shift only. PullPush has refused
 * automated clients since August 2026, so the fallback usually reports that
 * refusal; it stays second for whenever it answers again. Both archives are
 * free and need no credentials.
 *
 * Optional official-API path: if the user sets REDDIT_CLIENT_ID and
 * REDDIT_CLIENT_SECRET (their own Reddit app), posts/thread requests can read
 * Reddit's official Data API (live scores, complete comment trees) on their own
 * free quota, preferred in `auto` mode with the archives as fallback. Absent
 * those vars — the default — this tool never touches reddit.com. Comment
 * full-text search and date-range filters always use the archives (the official
 * API supports neither). See adapters/redditOfficialApi.js and
 * docs/reddit-access-and-oauth.md.
 */

import { z } from 'zod';
import {
  normalizePost,
  normalizeComment,
  normalizeTreeNodes,
  countTree,
  stripIdPrefix,
  stripNamePrefix,
} from './redditNormalize.js';
import { RedditOfficialApiAdapter } from './adapters/redditOfficialApi.js';
import { SearchProviderFactory } from './adapters/searchProviderFactory.js';
import { identityHeaders } from '../../utils/fetchIdentity.js';
import { isRedditUrl, redditSearchCallFor } from '../../utils/redditHosts.js';

const ARCTIC_SHIFT_BASE = 'https://arctic-shift.photon-reddit.com';
const PULLPUSH_BASE = 'https://api.pullpush.io';

/**
 * Identify ourselves. Verified live: Arctic Shift throttles UA-less clients
 * into a shared bucket (422 "Timeout. Maybe slow down a bit" while curl got
 * 200 for the same URL); with a descriptive UA it answers instantly. The
 * canonical identity is descriptive, so the archives get the same one
 * everything else sends.
 */
const ARCHIVE_IDENTITY = identityHeaders();

const RedditSearchSchema = z.object({
  query: z.string().min(1).optional(),
  subreddit: z.string().min(1).optional(),
  author: z.string().min(1).optional(),
  mode: z.enum(['posts', 'comments', 'thread']).optional().default('posts'),
  link_id: z.string().min(1).optional(), // post ID — required for thread mode
  id: z.string().min(1).optional(), // alias of link_id — a search result's id passed straight back
  url: z.string().min(1).optional(), // post permalink or redd.it link — alternative to link_id
  after: z.string().min(1).optional(),
  before: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional().default(25),
  sort: z.enum(['asc', 'desc']).optional().default('desc'),
  source: z.enum(['auto', 'arctic_shift', 'pullpush', 'reddit_api', 'web_discovery']).optional().default('auto'),
});

/**
 * PullPush (Pushshift schema) wants epoch seconds for after/before. Pass
 * through epoch and offset forms ("7d"); convert ISO dates. Arctic Shift
 * accepts all of these natively, so this is only used on the PullPush path.
 */
function toEpochSeconds(value) {
  if (/^\d+$/.test(value) || /^\d+[a-z]+$/i.test(value)) return value;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new Error(`Unparseable date "${value}" — use ISO 8601, epoch seconds, or an offset like "7d"`);
  }
  return String(Math.floor(ms / 1000));
}

/**
 * The search's whole budget: MCP clients commonly give a call 60s. Every wait
 * and every archive request is cut to it, and each source leaves
 * FALLBACK_RESERVE_MS for every source still to be tried.
 */
const SEARCH_BUDGET_MS = 50000;
const FALLBACK_RESERVE_MS = 5000;

/** What to do after every source failed a scoped search or a thread read, from why the first archive did. */
function unavailableNextStep(v, primaryError) {
  if (primaryError?.refused) {
    return 'The archive refused the request itself. Fix the parameter its message names; sending the same call again will not help.';
  }
  if (primaryError?.shed && v.query && v.after) {
    return 'Pass a narrower after (7d, 3d, 1d), or drop query to list the newest posts in the scope. ' +
      'This failure is not an empty result: matching posts may exist.';
  }
  return 'The Reddit archive is overloaded or down, which is usually temporary. Wait a minute, then send this same call again' +
    (v.after ? ' with the same after: moving it forward would skip the posts this call did not return' : '') +
    '. This failure is not an empty result: matching posts may exist.';
}

export class RedditSearchTool {
  constructor(options = {}) {
    // Overridable for tests / self-hosted mirrors.
    this.arcticBaseUrl = options.arcticBaseUrl || ARCTIC_SHIFT_BASE;
    this.pullpushBaseUrl = options.pullpushBaseUrl || PULLPUSH_BASE;
    // Community services with no SLA — generous but bounded.
    this.timeoutMs = options.timeoutMs ?? (Number(process.env.REDDIT_SEARCH_TIMEOUT_MS) || 30000);
    // Pause before the first retry of an archive that is overloaded or
    // failing, and between narrower windows; later retries wait longer.
    this.retryDelayMs = options.retryDelayMs ?? 2000;
    this.retryDelaysMs = [this.retryDelayMs, this.retryDelayMs * 2.5, this.retryDelayMs * 4];

    // Optional official-API path. When the user supplies THEIR OWN Reddit app
    // credentials, reddit_search can read Reddit's own API (live, authoritative)
    // instead of the archives. Absent (the default), the tool is unchanged.
    this.redditClientId = options.redditClientId || process.env.REDDIT_CLIENT_ID || null;
    this.redditClientSecret = options.redditClientSecret || process.env.REDDIT_CLIENT_SECRET || null;
    this.officialConfigured = Boolean(this.redditClientId && this.redditClientSecret);
    // Lazily constructed on first official-path use; overridable for tests.
    this._officialAdapter = options.officialAdapter || null;

    // Web discovery serves the one shape Arctic Shift cannot: a keyword search
    // across all of Reddit, which it requires a subreddit or author scope for.
    this.searchAdapter = options.searchAdapter || null;
    this.searchApiKey = options.searchApiKey || null;
    this.searchApiBaseUrl = options.searchApiBaseUrl || null;
  }

  /** The web-search adapter used to discover posts, built once on first use. */
  #search() {
    if (!this.searchAdapter) {
      this.searchAdapter = SearchProviderFactory.createAdapter(this.searchApiKey, {
        apiBaseUrl: this.searchApiBaseUrl,
      });
    }
    return this.searchAdapter;
  }

  /** The official-API adapter, built once from the configured credentials. */
  #official() {
    if (!this._officialAdapter) {
      this._officialAdapter = new RedditOfficialApiAdapter(
        this.redditClientId,
        this.redditClientSecret,
        { timeoutMs: this.timeoutMs },
      );
    }
    return this._officialAdapter;
  }

  async execute(params) {
    const v = RedditSearchSchema.parse(params);

    // The post may be named by link_id, by id (what a result carries), or by
    // its permalink; everything downstream reads v.link_id.
    let urlId;
    if (v.url) {
      const call = isRedditUrl(v.url) ? redditSearchCallFor(v.url) : {};
      if (call.mode !== 'thread' || !call.link_id) {
        throw new Error('url does not name a Reddit post — pass a post permalink (reddit.com/r/<sub>/comments/<id>/…) or a redd.it/<id> link');
      }
      urlId = call.link_id;
    }
    v.link_id = v.link_id ?? v.id ?? urlId;

    // Cross-field validation zod can't express per-mode.
    if (v.mode === 'thread') {
      if (!v.link_id) throw new Error('thread mode requires link_id or id (the post ID, e.g. "1twm1zh" or "t3_1twm1zh"), or url (the post\'s permalink)');
    } else if (!v.query && !v.subreddit && !v.author && !(v.mode === 'comments' && v.link_id)) {
      throw new Error(`${v.mode} mode requires at least one of: query, subreddit, author${v.mode === 'comments' ? ', link_id' : ''}`);
    }

    const subreddit = stripNamePrefix(v.subreddit);
    const author = stripNamePrefix(v.author);
    // Arctic Shift keyword search must be scoped (its documented constraint).
    const scoped = Boolean(subreddit || author || (v.mode === 'comments' && v.link_id));
    const arcticPossible = v.mode === 'thread' || !v.query || scoped;
    // The official API serves posts search/listings and thread reads. It has no
    // comment full-text search, so `comments` mode always uses the archives.
    const officialPossible = this.officialConfigured && (v.mode === 'thread' || v.mode === 'posts');

    // A Reddit-wide keyword search can be discovered through a web search and
    // then read out of the archive by ID — posts directly, comments by
    // searching each discovered post's comments for the keywords.
    const discoveryPossible = v.mode !== 'thread' && Boolean(v.query) && !scoped;

    let order; // backends to try, in order
    if (v.source === 'web_discovery') {
      if (!discoveryPossible) {
        throw new Error('web_discovery only serves unscoped keyword searches (posts or comments) — it finds posts through a web search and then reads them from the archive');
      }
      order = ['web_discovery'];
    } else if (v.source === 'reddit_api') {
      if (!this.officialConfigured) {
        throw new Error('source:"reddit_api" needs Reddit app credentials — set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET. Reddit stopped issuing new app credentials without an approval ticket on 2025-11-11, so this needs an existing app or an approved request (see docs/reddit-access-and-oauth.md). Without it, drop source and auto reads the community archives');
      }
      if (v.mode === 'comments') {
        throw new Error('the official Reddit API has no comment full-text search — use comments mode with source:"arctic_shift" (scoped) or "web_discovery" (unscoped), or read a whole thread with mode:"thread"');
      }
      order = ['reddit_api'];
    } else if (v.source === 'arctic_shift') {
      if (!arcticPossible) {
        throw new Error('Arctic Shift cannot keyword-search across all of Reddit — add a subreddit or author scope, or drop source so auto routes the query to web_discovery');
      }
      order = ['arctic_shift'];
    } else if (v.source === 'pullpush') {
      if (v.mode === 'thread') throw new Error('thread mode requires Arctic Shift (source:"pullpush" only supports posts/comments search)');
      order = ['pullpush'];
    } else {
      // auto: prefer the user's own official API (live, authoritative) when it
      // can serve this request, then the community archives — Arctic Shift
      // first, PullPush second (owner's call, 2026-09-10). PullPush has refused
      // automated clients since August 2026 — 429 "This website does not
      // provide free scraping resources for agents", or a Cloudflare 403
      // challenge — so the fallback usually reports that
      // refusal after the real Arctic Shift error, and answers when PullPush
      // is serving again. Thread mode has no second source.
      const archives = v.mode === 'thread' ? ['arctic_shift']
        : arcticPossible ? ['arctic_shift', 'pullpush']
        : discoveryPossible ? ['web_discovery', 'pullpush']
        : [];
      order = officialPossible ? ['reddit_api', ...archives] : archives;
    }

    const errors = [];
    let archiveFailure; // why the first community archive failed
    const startedAt = Date.now();
    for (const [index, source] of order.entries()) {
      const deadline = startedAt + SEARCH_BUDGET_MS - FALLBACK_RESERVE_MS * (order.length - 1 - index);
      try {
        let result;
        if (source === 'reddit_api') {
          result = v.mode === 'thread'
            ? await this.#official().getThread(v)
            : await this.#official().searchPosts(v, { subreddit, author });
        } else if (source === 'web_discovery') {
          result = await this.#searchWebDiscovery(v, deadline);
        } else if (source === 'arctic_shift') {
          result = await this.#searchArcticShift(v, { subreddit, author }, deadline);
        } else {
          result = await this.#searchPullPush(v, { subreddit, author }, deadline);
        }
        // A PullPush fallback that finds nothing proves nothing (it has gaps),
        // so it must not read as "no posts". Arctic Shift's own empty answer,
        // after the official API failed, still counts.
        if (errors.length > 0 && source === 'pullpush' && result.count === 0) {
          throw new Error('found nothing, which does not prove there is nothing');
        }
        if (errors.length > 0) result.fallback_used = `primary source failed (${errors[0]}), fell back to ${source}`;
        return result;
      } catch (error) {
        if (source !== 'reddit_api') archiveFailure ??= error;
        errors.push(`${source}: ${error.message}`);
      }
    }
    // Arctic Shift requires a scope (verified live: HTTP 400 without one), so an
    // unscoped query that got this far has exhausted its only route.
    const hint = order.includes('web_discovery')
      ? ' Tip: add a subreddit or author filter to search the Arctic Shift archive directly.'
      : '';
    // The tool's generic hint ("Add subreddit or author") fits only a search
    // that has neither; appendFallbackHint keeps a step named here.
    const nextStep = v.mode === 'thread' || scoped
      ? `\nNext step: ${unavailableNextStep(v, archiveFailure)}`
      : '';
    throw new Error(`All Reddit sources failed — ${errors.join('; ')}.${hint}${nextStep}`);
  }

  /**
   * Reddit-wide keyword search, in two steps: find matching posts with a
   * site-restricted web search, then read them out of the Arctic Shift archive
   * by ID — the posts themselves, or (comments mode) each post's comments that
   * match the keywords. Arctic Shift cannot keyword-search across all of
   * Reddit and reddit.com blocks scrapers, so discovery has to come from
   * somewhere else — but what comes back are real archive rows, the same shape
   * a scoped search returns, not scraped search-engine snippets.
   */
  async #searchWebDiscovery(v, deadline) {
    let found;
    try {
      found = await this.#search().search({
        query: `site:reddit.com ${v.query}`,
        num: Math.min(Math.max(v.limit, 1), 10), // one call caps at 10 results
        start: 1,
      });
    } catch (error) {
      throw new Error(`web search failed: ${error.message}`);
    }

    // /r/<sub>/comments/<id>/<slug> is the only Reddit URL shape naming a post.
    const ids = [];
    for (const item of found?.items ?? []) {
      const id = /\/comments\/([a-z0-9]+)/i.exec(item?.link ?? item?.url ?? '')?.[1];
      if (id && !ids.includes(id)) ids.push(id);
    }

    const notes = [
      v.mode === 'comments'
        ? 'Reddit-wide comment search: posts were found with a site-restricted web search, then each post\'s comments were searched for the keywords in the Arctic Shift archive, in post relevance order.'
        : 'Reddit-wide keyword search: posts were found with a site-restricted web search, then read from the Arctic Shift archive by ID.',
      'Results are ordered by web-search relevance, not by score or date.',
      'Arctic Shift cannot keyword-search across all of Reddit — scope the search to a subreddit or author to query the archive directly.',
    ];
    if (v.after || v.before) {
      // Silently dropping a date filter would return results the caller
      // believes were filtered.
      notes.push('after/before were NOT applied: discovery runs through a web search, which cannot filter by post date. Scope the search to a subreddit or author to use date filters.');
    }

    const envelope = {
      source: 'web_discovery', mode: v.mode,
      query: v.query ?? null, subreddit: null, author: null,
    };
    if (ids.length === 0) {
      return { ...envelope, count: 0, results: [], notes, checkedAt: new Date().toISOString() };
    }

    if (v.mode === 'comments') {
      // Arctic Shift's body search needs a scope, and link_id is one: search
      // the discovered posts in relevance order until `limit` comments are in
      // hand. A post whose search fails is skipped and counted, so one
      // throttled request does not discard the others' results.
      const results = [];
      const skipped = [];
      let postsSearched = 0;
      for (const id of ids) {
        if (results.length >= v.limit) break;
        try {
          const data = await this.#get(`${this.arcticBaseUrl}/api/comments/search`, {
            link_id: id,
            body: v.query,
            limit: String(v.limit - results.length),
            sort: v.sort,
          }, deadline, { retries: 1 });
          postsSearched++;
          const rows = Array.isArray(data.data) ? data.data : [];
          results.push(...rows.map(normalizeComment));
        } catch (error) {
          skipped.push(`${id}: ${error.message}`);
        }
      }
      if (postsSearched === 0) {
        throw new Error(`comment search failed for every discovered post — ${skipped.join('; ')}`);
      }
      if (skipped.length > 0) {
        notes.push(`${skipped.length} discovered post(s) could not be searched: ${skipped.join('; ')}`);
      }
      return {
        ...envelope, count: results.length, results,
        discovered: ids.length, posts_searched: postsSearched,
        notes, checkedAt: new Date().toISOString(),
      };
    }

    const data = await this.#get(`${this.arcticBaseUrl}/api/posts/ids`, {
      ids: ids.slice(0, v.limit).join(','),
    }, deadline);
    const rows = Array.isArray(data.data) ? data.data : [];
    // Restore the web-search ordering; the archive answers in its own order.
    const byId = new Map(rows.map(row => [stripIdPrefix(String(row.id ?? '')), row]));
    const ordered = ids.map(id => byId.get(id)).filter(Boolean);

    return {
      ...envelope, count: ordered.length, results: ordered.map(normalizePost),
      discovered: ids.length,
      notes, checkedAt: new Date().toISOString(),
    };
  }

  async #searchArcticShift(v, { subreddit, author }, deadline) {
    const notes = [
      'Data from the Arctic Shift community archive (arctic-shift.photon-reddit.com), not reddit.com (which blocks scrapers).',
      'Scores and comment counts of content less than ~36h old may read 0/1 — the archive captures content the moment it is posted.',
    ];

    if (v.mode === 'thread') {
      const id = stripIdPrefix(v.link_id);
      const postData = await this.#get(`${this.arcticBaseUrl}/api/posts/ids`, { ids: id }, deadline);
      const post = postData.data?.[0] ? normalizePost(postData.data[0]) : null;
      const treeData = await this.#get(`${this.arcticBaseUrl}/api/comments/tree`, {
        link_id: `t3_${id}`,
        limit: String(v.limit),
      }, deadline);
      const comments = normalizeTreeNodes(treeData.data);
      return {
        source: 'arctic_shift', mode: 'thread', link_id: id,
        post, comments, ...countTree(comments),
        notes, checkedAt: new Date().toISOString(),
      };
    }

    const query = {
      limit: String(v.limit),
      sort: v.sort,
      ...(subreddit && { subreddit }),
      ...(author && { author }),
      ...(v.after && { after: v.after }),
      ...(v.before && { before: v.before }),
    };
    let path;
    if (v.mode === 'posts') {
      path = '/api/posts/search';
      if (v.query) query.query = v.query; // searches title + selftext
    } else {
      path = '/api/comments/search';
      if (v.query) query.body = v.query;
      if (v.link_id) query.link_id = stripIdPrefix(v.link_id);
    }
    let data;
    let windowApplied = null;
    try {
      // A keyword search that times out is too heavy for its window, so it is
      // retried once and then narrowed; a listing is only being throttled,
      // and gets every retry.
      data = await this.#get(`${this.arcticBaseUrl}${path}`, query, deadline, v.query ? { shedRetries: 1 } : {});
    } catch (error) {
      // Arctic Shift sheds a scoped keyword search over its whole history
      // with the same 422 "Timeout. Maybe slow down a bit" it uses for
      // throttling (observed live 2026-08-30: r/webdev comments body=react
      // failed unbounded and at 7d, answered at 3d; 2026-09-01: an
      // r/selfhosted posts search failed unbounded and answered at 7d). When
      // the caller set no window, narrow it step by step rather than hand the
      // caller the 422. Thread mode returned above, so both remaining modes
      // (posts, comments) narrow.
      const narrowable = Boolean(v.query) && !v.after;
      if (!error.shed || !narrowable) {
        // The caller's window is respected, so the 422 is theirs to act on —
        // but the generic hint ("add subreddit or author") is useless on a
        // search that is already scoped (R20: r/aviation "737 MAX" after=30d).
        if (error.shed && v.query && v.after) {
          throw Object.assign(new Error(
            `${error.message} — Arctic Shift timed out searching your after=${v.after} window. ` +
            'Pass a narrower after (7d, 3d, 1d), drop the query to list the newest posts in the scope, or read one post with mode:"thread" and link_id.'
          ), { shed: true });
        }
        throw error;
      }
      let lastError = error;
      const tried = ['full history'];
      for (const window of ['7d', '3d', '1d']) {
        if (Date.now() + this.retryDelayMs >= deadline) break;
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
        try {
          data = await this.#getOnce(`${this.arcticBaseUrl}${path}?${new URLSearchParams({ ...query, after: window })}`, deadline);
          windowApplied = window;
          break;
        } catch (retryError) {
          lastError = retryError;
          if (!retryError.shed) throw retryError;
          tried.push(window);
        }
      }
      if (!data) {
        throw new Error(
          `${lastError.message} — Arctic Shift timed out at every window tried (${tried.join(', ')}), ` +
          'so its search is under load right now. Retry later, pass a narrower after/before, or scope to one post with link_id.'
        );
      }
      notes.push(`Arctic Shift timed out searching the full history; results are limited to the last ${windowApplied}. Pass after/before to choose the window.`);
    }
    const rows = Array.isArray(data.data) ? data.data : [];
    const results = v.mode === 'posts' ? rows.map(normalizePost) : rows.map(normalizeComment);
    // Arctic Shift ANDs every term: "Toyota Camry 2026 out the door price paid"
    // found nothing in r/askcarsales while "Camry OTD" found eight (R18).
    if (results.length === 0 && v.query && v.query.trim().split(/\s+/).length > 4) {
      notes.push(
        `Arctic Shift matches every word of the query, so a long natural-language query (${v.query.trim().split(/\s+/).length} words) usually finds nothing. Retry with two or three keywords.`
      );
    }
    return {
      source: 'arctic_shift', mode: v.mode,
      query: v.query ?? null, subreddit: subreddit ?? null, author: author ?? null,
      count: results.length, results,
      ...(windowApplied && { window_applied: windowApplied }),
      notes, checkedAt: new Date().toISOString(),
    };
  }

  async #searchPullPush(v, { subreddit, author }, deadline) {
    if (v.mode === 'thread') throw new Error('thread mode is Arctic Shift only');
    const notes = [
      'Data from the PullPush community archive (api.pullpush.io), not reddit.com (which blocks scrapers).',
      'PullPush has known gaps in its post-2023 archive — an empty result does not prove the content does not exist.',
    ];
    const query = {
      size: String(v.limit),
      sort: v.sort,
      sort_type: 'created_utc',
      ...(v.query && { q: v.query }),
      ...(subreddit && { subreddit }),
      ...(author && { author }),
      ...(v.after && { after: toEpochSeconds(v.after) }),
      ...(v.before && { before: toEpochSeconds(v.before) }),
    };
    if (v.mode === 'comments' && v.link_id) query.link_id = stripIdPrefix(v.link_id);
    const path = v.mode === 'posts' ? '/reddit/search/submission/' : '/reddit/search/comment/';
    const data = await this.#get(`${this.pullpushBaseUrl}${path}`, query, deadline);
    if (data.error) throw new Error(`PullPush error: ${data.error}`);
    const rows = Array.isArray(data.data) ? data.data : [];
    const results = v.mode === 'posts' ? rows.map(normalizePost) : rows.map(normalizeComment);
    return {
      source: 'pullpush', mode: v.mode,
      query: v.query ?? null, subreddit: subreddit ?? null, author: author ?? null,
      count: results.length, results,
      notes, checkedAt: new Date().toISOString(),
    };
  }

  /**
   * GET with bounded retries: both archives shed load transiently (PullPush
   * 429s at ~15 req/min; Arctic Shift answers 422 "Timeout. Maybe slow down a
   * bit" under per-IP pressure, or a 500 "Technical difficulties"). A retry
   * waits longer each time, until `deadline`. `shedRetries` caps the retries
   * of a 422 "Timeout", which a keyword search also gets for being too heavy.
   *
   * A thrown error may carry `retryable`, `shed` (that 422) or `refused` (a
   * 4xx on the request itself).
   */
  async #get(base, queryParams, deadline, { retries = this.retryDelaysMs.length, shedRetries = retries } = {}) {
    const url = `${base}?${new URLSearchParams(queryParams)}`;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#getOnce(url, deadline);
      } catch (error) {
        const delay = this.retryDelaysMs[attempt];
        if (!error.retryable || attempt >= (error.shed ? shedRetries : retries)) throw error;
        if (Date.now() + delay >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  async #getOnce(url, deadline) {
    const timeoutMs = Math.max(1, Math.min(this.timeoutMs, deadline - Date.now()));
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', ...ARCHIVE_IDENTITY },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        throw new Error(`request timed out after ${timeoutMs}ms`);
      }
      throw new Error(`network error: ${error.message}`);
    }
    if (response.status === 429) {
      const reset = response.headers?.get?.('x-ratelimit-reset');
      // PullPush's 429 body states its actual policy ("does not provide free
      // scraping resources for agents...") — pass that through verbatim. That
      // policy refusal is not a transient throttle: retrying it only spends the
      // delay, which matters now that PullPush is the automatic second source.
      let detail = '';
      try { detail = (await response.json())?.error ?? ''; } catch { /* no body */ }
      throw Object.assign(
        new Error(`rate limited (429)${reset ? `, retry in ${reset}s` : ''}${detail ? ` — ${detail}` : ''}`),
        { retryable: !/does not provide free scraping/i.test(detail) },
      );
    }
    if (!response.ok) {
      // Both archives put the real reason in the body (e.g. Arctic Shift's
      // throttle/parameter complaints) — surface it, bounded.
      let detail = '';
      try {
        const body = await response.text();
        // A web page (PullPush's Cloudflare challenge) says nothing the status does not.
        let msg = /^\s*</.test(body) ? '' : body.slice(0, 200);
        try { msg = JSON.parse(body)?.error || msg; } catch { /* non-JSON body — use it raw */ }
        detail = msg ? `: ${msg}` : '';
      } catch { /* unreadable body — status alone will have to do */ }
      const shed = response.status === 422 && /timeout|slow down/i.test(detail);
      throw Object.assign(
        new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${detail}`),
        {
          retryable: shed || response.status >= 500,
          shed,
          refused: !shed && (response.status === 400 || response.status === 422),
        },
      );
    }
    return response.json();
  }
}

export default RedditSearchTool;

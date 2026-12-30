/**
 * withAuth — wraps a tool handler with authentication, credit tracking,
 * structured invocation logging (audit phase A2), and observability
 * (OpenTelemetry spans + Prometheus counters) added in v3.2.0.
 *
 * Contract:
 *   - resolves toolCost once per call; every tool is metered (no free tier),
 *     so a valid API key is required for every invocation
 *   - try/finally guarantees a single `tool invocation` log line per call
 *   - log payload: { toolName, paramHash, durationMs, outcome, creditCost, creatorMode,
 *     internal, runId, client, source, urlKey, cache } — runId is per server process
 *     (CRAWLFORGE_RUN_ID overrides), client is "<name>/<version>" from initialize,
 *     source ∈ { 'client' | 'test' | 'harness' | 'eval' }, urlKey is a hash of the
 *     canonical URL (never the URL itself), cache ∈ { 'hit' | 'miss' | 'bypass' | null }
 *   - outcome ∈ { 'success' | 'error' | 'insufficient_credits' | 'input_required' }
 *   - an `input_required` return (Phase 4.4) is a round trip, not an answer: the
 *     handler did no work, so it is billed NOTHING and reports no usage. The
 *     SDK re-enters the handler with the reply and the terminal entry bills
 *     once, so a confirmation costs exactly what the call always cost (G4).
 *   - a failed call (an isError result, a JSON body with success:false, or a
 *     throw) is charged NOTHING: failures are free. It is reported at 0 credits
 *     with a masked reason (failureReport.js), off the response path
 *   - a call whose every page fetch was served from the page cache
 *     (src/core/pageCache.js) costs at most 1 credit (D1), says so in `cache`
 *     and `_cost.projection_note`, and logs `cache: 'hit'`
 *   - error results get a "Next step:" hint naming the tool to try next
 *     (src/server/fallbackHints.js) so a failure is not followed by a blind retry
 *   - emits an OTel span via src/observability/tracing.js (no-op if disabled)
 *   - increments Prometheus counters via src/observability/metrics.js (if registry passed)
 */

import { createHash, randomUUID } from 'node:crypto';
import { isInputRequiredResult } from '@modelcontextprotocol/server';
import { recordToolInvocation } from '../observability/tracing.js';
import { isInternalRequest, pageCacheSummary, reportedActualCost, requestContext, servingServer } from './requestContext.js';
import { appendFallbackHint, nextStepOf } from './fallbackHints.js';
import { failure, normalizeErrorResult } from './errorText.js';
import { describeFailure } from './failureReport.js';
import { CACHE_BLOCK_RESERVE, COST_BLOCK_RESERVE, INLINE_THRESHOLD_TOOLS, applyInlineThreshold } from './inlineThreshold.js';
import { redactionApplies, redactionSurcharge, runRedactionStage } from './redaction.js';
import { getResultStore } from '../core/ResultStore.js';
import { canonicalUrl } from '../utils/canonicalUrl.js';

// One id per server process; over stdio that is one client session.
const PROCESS_RUN_ID = randomUUID().slice(0, 8);
const LOG_SOURCES = new Set(['harness', 'eval']);
// A cache hit costs at most this much (D1). agent is left out: its price pays
// for searches and model steps the page cache does not cover.
const CACHE_HIT_CREDITS = 1;
const CACHE_HIT_EXCLUDED = new Set(['agent']);

/** Who made this call: a test run, a named harness, or a real client. */
function logSource() {
  if (process.env.NODE_ENV === 'test') return 'test';
  const declared = process.env.CRAWLFORGE_LOG_SOURCE;
  return LOG_SOURCES.has(declared) ? declared : 'client';
}

/** First 12 hex chars of sha256(canonical URL); null when there is no single URL. */
export function urlKey(url) {
  const canonical = canonicalUrl(url);
  return canonical ? createHash('sha256').update(canonical).digest('hex').slice(0, 12) : null;
}

/**
 * "<name>/<version>" from the client's initialize. Over HTTP each session (or
 * 2026-era request) is served by its own clone, stamped on the request context.
 */
function clientLabel(mcpServer) {
  try {
    const info = (servingServer() ?? mcpServer)?.server?.getClientVersion?.();
    return info?.name ? `${info.name}/${info.version ?? ''}` : null;
  } catch {
    return null;
  }
}

/**
 * Replace an over-threshold JSON text result (and its structuredContent, if
 * any) with the shaped preview + handle. Non-JSON text is left alone.
 */
function shapeLargeResult(toolName, result, params) {
  if (!result || !Array.isArray(result.content) || result.content[0]?.type !== 'text') return;
  let parsed;
  try { parsed = JSON.parse(result.content[0].text); } catch { return; }
  // A call that went through the page cache also gets a `cache` block after shaping.
  const reserve = COST_BLOCK_RESERVE + (pageCacheSummary() ? CACHE_BLOCK_RESERVE : 0);
  const { result: shaped, stored } = applyInlineThreshold(toolName, parsed, params, { store: getResultStore(), reserve });
  if (!stored) return;
  result.content[0].text = JSON.stringify(shaped, null, 2);
  if (result.structuredContent) result.structuredContent = shaped;
}

/**
 * Redact the result's page text in place (Phase 5, 5.3). Runs BEFORE
 * shapeLargeResult: a result stored unredacted would be served straight back
 * out by read_result, which is the hole redact_pii exists to close.
 *
 * @returns {Promise<boolean>} whether a model pass actually completed
 */
async function redactResult(toolName, result, params, mcpServer, failed) {
  if (!result || !Array.isArray(result.content) || result.content[0]?.type !== 'text') return false;
  let parsed;
  try { parsed = JSON.parse(result.content[0].text); } catch { return false; }
  const { redacted, modelRan } = await runRedactionStage(toolName, parsed, params, { mcpServer, failed });
  if (!redacted) return false;
  result.content[0].text = JSON.stringify(parsed, null, 2);
  if (result.structuredContent) result.structuredContent = parsed;
  return modelRan;
}

/** The one line a cache hit adds to the result (plan 1.6). */
export function cacheHitLine(ageMs) {
  return `Served from a copy of this page fetched ${Math.round((ageMs ?? 0) / 1000)} s ago in this session (pass maxAge: 0 for a fresh fetch).`;
}

export function hashParams(params) {
  try {
    return createHash('sha256').update(JSON.stringify(params ?? {})).digest('hex').slice(0, 12);
  } catch {
    return 'unhashable';
  }
}

/**
 * @param {object} deps
 * @param {object} deps.authManager
 * @param {object} deps.logger
 * @param {object} [deps.metrics]  — optional Prometheus registry (see src/observability/metrics.js)
 */
export function makeWithAuth({ authManager, logger, metrics = null, mcpServer = null }) {
  return function withAuth(toolName, handler) {
    const invoke = async (params, ctx) => {
      const startTime = Date.now();
      const paramHash = hashParams(params);
      const creatorMode = authManager.isCreatorMode();
      // Internal = a request from the website REST proxy (see requestContext).
      // Billing-exempt like creator mode — the website already checked and
      // charged the end user's credits — but auth still happened per-request.
      const internal = isInternalRequest();
      const billingExempt = creatorMode || internal;
      const creditCost = billingExempt ? 0 : authManager.getToolCost(toolName, params);
      // redact_pii's model pass runs at this seam, AFTER the handler, so the
      // handler's own setActualCost report cannot know about it. Split the
      // projection: the tool prices its own work, and the model surcharge is
      // added back only when a model actually completed (G4).
      const redactionCost = billingExempt ? 0 : Math.min(redactionSurcharge(toolName, params), creditCost);
      const toolCost = creditCost - redactionCost;
      let redactionModelRan = false;
      let outcome = 'pending';
      let thrown = null;
      let handlerRan = false;
      // A handler may report a lower spend (setActualCost). The projection is
      // the ceiling the caller saw before the call, so a report can only ever
      // lower the charge, never raise it.
      // A page served from the cache costs CACHE_HIT_CREDITS in place of the
      // tool's base price (D1). Only the base price is discounted: surcharges
      // for work that still ran on the cached page (scrape's query and model
      // formats) are still charged.
      let cacheHitPrice = false;
      const cacheHitDiscount = Math.max(0, authManager.getToolCost(toolName, {}) - CACHE_HIT_CREDITS);
      const billable = () => {
        const reported = reportedActualCost();
        let spent = reported == null ? toolCost : Math.min(reported, toolCost);
        if (cacheHitPrice) spent = Math.max(Math.min(spent, CACHE_HIT_CREDITS), spent - cacheHitDiscount);
        return spent + (redactionModelRan ? redactionCost : 0);
      };

      // Not awaited: the caller does not wait for a log line.
      const reportFailure = (parsed, text, nextStep) => {
        if (billingExempt) return;
        try {
          authManager.reportFailure(toolName, params, describeFailure(parsed, text, params, nextStep), Date.now() - startTime);
        } catch { /* never break the request path */ }
      };

      try {
        // billingExempt covers creator mode and authenticated internal-proxy
        // requests (the website REST layer has already checked AND charged the
        // end user's credits before forwarding — checking the static key's
        // balance here would gate users on an unrelated account).
        if (!billingExempt) {
          const hasCredits = await authManager.checkCredits(creditCost, ctx);
          // The low-credit warning asks as a round trip (Phase 4.4). Nothing has
          // run, so this costs nothing and reports no usage; the SDK re-enters
          // with the answer.
          if (isInputRequiredResult(hasCredits)) {
            outcome = 'input_required';
            return hasCredits;
          }
          if (!hasCredits) {
            outcome = 'insufficient_credits';
            return {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  error: 'Insufficient credits',
                  message: `This operation requires ${creditCost} credits. Please upgrade your plan at https://www.crawlforge.dev/pricing`,
                  creditsRequired: creditCost
                }, null, 2)
              }],
              isError: true
            };
          }
        }

        handlerRan = true;
        const result = await handler(params, ctx);

        // Phase 4.4: a multi-round-trip handler answers `input_required` when it
        // needs the user before it can start. Nothing was fetched, so nothing is
        // owed: no charge, no usage report, and none of the result stages below
        // (there is no result yet to redact, shape or price). The SDK gathers the
        // answer and re-enters this same wrapper; whichever entry finally returns
        // a real result is the one that bills, exactly once. Without this branch
        // an `input_required` is not `isError`, so it books as a success and
        // bills in full on every round — up to eight — for a call that did no
        // work, and a declined confirmation bills too (G4).
        if (isInputRequiredResult(result)) {
          outcome = 'input_required';
          return result;
        }

        // Tools catch their own failures and return { isError:true } rather than
        // throwing (the shared pattern in server.js), and several return a JSON
        // body with success:false and no flag at all (R25 0.1). Both are an
        // ERROR outcome: charged nothing, logged and metered as an error. The
        // flag is set on the second kind too, so the client sees an error and
        // the SDK skips outputSchema validation of a failure body.
        const isErrorResult = result?.isError === true || failure(result) !== null;
        if (isErrorResult) result.isError = true;
        outcome = isErrorResult ? 'error' : 'success';

        // Phase 5 (5.3): redact_pii scrubs the page text this call returns.
        // It runs BEFORE the inline-threshold stage below, so what gets
        // stored — and what read_result later serves — is already redacted.
        // Internal (website REST proxy) requests are redacted too: the text
        // is the same text, and the website has no copy of it to scrub.
        // A failure body is redacted as well, regex pass only: a failed
        // scrape_with_actions chain returns the page it failed on (fix plan
        // 4.2), and a failed call is charged nothing, model pass included.
        if (redactionApplies(toolName, params)) {
          try {
            redactionModelRan = await redactResult(toolName, result, params, mcpServer, isErrorResult);
          } catch {
            /* redaction must never break the request path */
          }
        }

        // Phase 2: a result over max_inline_chars is stored and returned as
        // a preview plus a result_handle for read_result. Internal (website
        // REST proxy) requests are left whole — the website applies its own
        // threshold with its own store. Failure bodies too: one can carry
        // the whole page the chain failed on (fix plan 4.2).
        if (!internal && toolName in INLINE_THRESHOLD_TOOLS) {
          try { shapeLargeResult(toolName, result, params); } catch { /* shaping must never break the request path */ }
        }

        const cache = isErrorResult ? null : pageCacheSummary();
        cacheHitPrice = cache?.state === 'hit' && !CACHE_HIT_EXCLUDED.has(toolName);

        // Failures are free, as the website promises. A pre-flight refusal that
        // sank the call is one of them; a multi-URL tool that skipped one
        // disallowed URL and still returned a result is a success and bills.
        const charge = creditCost === 0 || isErrorResult ? 0 : billable();

        // D3.5: Surface cost transparency in all tool responses. For internal
        // proxy requests the meaningful balance is the end user's, which only
        // the website knows — report null rather than the static key's cache.
        // Creator mode has no balance: null, since outputSchema rejects Infinity.
        try {
          const projection = authManager.projectCost(toolName, params);
          const remainingCredits = creatorMode || internal
            ? null
            : (authManager.creditCache ? [...authManager.creditCache.values()][0] ?? null : null);
          const costMeta = {
            projected: creditCost,
            actual: creatorMode ? 0 : charge,
            remaining_credits: remainingCredits,
            projection_note: cacheHitPrice && charge > 0
              ? `${projection.note} Served from this session's page cache: charged ${charge} instead of ${creditCost}.`
              : projection.note
          };
          // 1.6: say where the page came from, and on a hit that a fresh fetch is one parameter away.
          const cacheMeta = cache && {
            ...cache,
            ...(cache.state === 'hit' ? { note: cacheHitLine(cache.ageMs) } : {})
          };

          // Inject _cost into the first text content item if it's JSON
          if (result && Array.isArray(result.content) && result.content[0]?.type === 'text') {
            try {
              const parsed = JSON.parse(result.content[0].text);
              parsed._cost = costMeta;
              if (cacheMeta) parsed.cache = cacheMeta;
              result.content[0].text = JSON.stringify(parsed, null, 2);
            } catch {
              // Not JSON: the hit line goes on the end of the text instead.
              if (cacheMeta?.note) result.content[0].text += `\n${cacheMeta.note}`;
            }
          }
          // ...and into structuredContent, which is all some clients show (R25 0.2).
          if (result?.structuredContent && typeof result.structuredContent === 'object') {
            result.structuredContent._cost = costMeta;
            if (cacheMeta) result.structuredContent.cache = cacheMeta;
          }
        } catch {
          // Cost injection must never break the request path
        }

        // Selection hint: tell the model what to try instead of the same call,
        // after stripping ANSI codes, call logs and doubled prefixes from the
        // error text (R24 4.5). Neither touches the charge, settled above.
        try {
          normalizeErrorResult(result);
        } catch { /* never break the request path */ }
        // Read before the hint, which is our own text and is reported apart.
        const failedBody = failure(result)?.parsed ?? null;
        const failedText = result?.content?.[0]?.text ?? '';
        try {
          appendFallbackHint(toolName, result, params);
        } catch { /* never break the request path */ }
        if (isErrorResult) reportFailure(failedBody, failedText, nextStepOf(result));

        // creditCost === 0 means a genuinely free call (e.g. serp_rank when
        // DataForSEO is unconfigured — a no-op). Emit NO usage event at all so
        // the backend has nothing to (re-)price; reporting 0 would still create
        // a serp_rank record the backend could recompute to full cost. The
        // same goes for a handler that reported a 0 spend.
        if (!creatorMode && charge > 0) {
          await authManager.reportUsage(toolName, charge, params, 200, Date.now() - startTime);
        }

        return result;
      } catch (error) {
        // A throw is a failure, and failures are free. A throw from the credit
        // check ran no tool, so it is not a tool failure to log.
        outcome = 'error';
        thrown = error;
        if (handlerRan) {
          reportFailure({ code: error?.code, message: String(error?.message ?? error) }, '');
        }
        throw error;
      } finally {
        const durationMs = Date.now() - startTime;
        logger.info('tool invocation', {
          toolName,
          paramHash,
          durationMs,
          outcome,
          creditCost,
          creatorMode,
          internal,
          runId: process.env.CRAWLFORGE_RUN_ID || PROCESS_RUN_ID,
          client: clientLabel(mcpServer),
          source: logSource(),
          urlKey: urlKey(params?.url),
          cache: pageCacheSummary()?.state ?? null
        });

        // Prometheus (no-op unless registry was supplied)
        if (metrics) {
          try {
            metrics.incCounter('crawlforge_tool_requests_total', { tool: toolName, outcome });
            if (outcome === 'error') {
              metrics.incCounter('crawlforge_tool_errors_total', {
                tool: toolName,
                error_class: thrown?.name ?? 'Error'
              });
            }
            metrics.observeHistogram('crawlforge_tool_duration_ms', { tool: toolName }, durationMs);
            if (outcome === 'success' && creditCost > 0) {
              metrics.incCounter('crawlforge_credits_consumed_total', { tool: toolName }, creditCost);
            }
          } catch {
            // metrics must never break the request path
          }
        }

        // OpenTelemetry (no-op when OTEL_SDK_DISABLED !== 'false')
        recordToolInvocation(toolName, {
          duration_ms: durationMs,
          outcome,
          credit_cost: creditCost,
          creator_mode: creatorMode,
          internal
        }, thrown);
      }
    };

    // Every invocation runs in its own context so the compliance gate can stamp
    // a refusal where the billing decision can see it. Any outer store (the
    // HTTP transport's `internal` flag, the serving McpServer) is spread in,
    // not replaced — and stdio callers, who have no transport-provided store,
    // get one here.
    //
    // `ctx` is the SDK's per-request context (v2 calls a tool callback with
    // `(args, ctx)`). It is passed straight through to the handler; existing
    // 1-arity handlers ignore it. Its request id is stamped on the context so a
    // server-to-client request sent from inside the tool can ride the same
    // stream as this call — see servingRequestId() in requestContext.js.
    return async (params, ctx) => requestContext.run(
      {
        ...(requestContext.getStore() ?? {}),
        preflightRefusal: null,
        actualCost: null,
        pageCache: null,
        servingRequestId: ctx?.mcpReq?.id
      },
      () => invoke(params, ctx)
    );
  };
}

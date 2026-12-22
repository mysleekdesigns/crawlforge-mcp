/**
 * Authentication and Credit Management for CrawlForge MCP Server
 * Handles API key validation, credit tracking, and usage reporting
 */

// Using native fetch (Node.js 18+)
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { isCreatorModeVerified } from './creatorMode.js';
import { resolveApiEndpoint } from './endpointGuard.js';
import { logger } from '../utils/Logger.js';
import { maskSecrets, maskLocalPaths, maskUrlSecrets } from '../utils/secretMask.js';
import { scrapeFormatSurcharge } from '../tools/scrape/formats.js';
import { scrapeEscalationSurcharge } from '../tools/scrape/escalation.js';
import { agentEscalationSurcharge } from '../tools/agent/escalation.js';
import { searchQueryCount } from '../tools/search/batchSearch.js';
import { redactionSurcharge, REDACT_PII_MODEL_CREDITS } from '../server/redaction.js';
// Stamped on every usage report so support can tell which client version
// made a call; it read '3.0.3' from 3.0.3 to 5.6.10 (the website stores it
// per record from its Phase 1.3 on).
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
// D1.4: Elicitation for low-credit warnings (lazy import to avoid circular dep)
let _ElicitationHelper = null;
function getElicitationHelper() {
  if (!_ElicitationHelper) {
    // Dynamic import to avoid circular dependency at module load time
    return null; // Will be set via setElicitation() from server.js
  }
  return _ElicitationHelper;
}

class AuthManager {
  constructor() {
    this.apiEndpoint = resolveApiEndpoint(process.env.CRAWLFORGE_API_URL || 'https://www.crawlforge.dev');
    this.configPath = path.join(process.env.HOME || process.env.USERPROFILE, '.crawlforge', 'config.json');
    this.pendingUsagePath = path.join(process.env.HOME || process.env.USERPROFILE, '.crawlforge', 'pending-usage.json');
    this.config = null;
    this.creditCache = new Map();
    this.lastCreditCheck = null;
    this.lastSuccessfulCreditCheck = new Map();
    this.CREDIT_CHECK_INTERVAL = 15000;
    this.initialized = false;
    // D2.1: simple async mutex to prevent concurrent reportUsage calls from
    // double-decrementing the credit cache before the backend ack arrives.
    this._usageQueue = Promise.resolve();
    // D1.4: Elicitation helper for low-credit warnings
    this._elicitation = null;
    // NOTE: Don't read creator mode in constructor - it's set dynamically in server.js
  }

  /**
   * D1.4: Set elicitation helper for low-credit warnings.
   * @param {object} elicitation - ElicitationHelper instance
   */
  setElicitation(elicitation) {
    this._elicitation = elicitation;
  }

  /**
   * Check if running in creator mode (unlimited access, no API required)
   * Uses module-scoped verified flag from server.js - cannot be bypassed via env vars
   */
  isCreatorMode() {
    return isCreatorModeVerified();
  }

  /**
   * Initialize the auth manager and load stored config
   *
   * Audit phase 5: re-validate the stored API key against the backend at startup.
   * If the backend explicitly reports the key as revoked/invalid, we throw —
   * the server must refuse to start rather than silently run with a dead key.
   * Network failures are tolerated (we already have a cached config and the
   * fail-closed credit check from audit phase 2 handles runtime revocation).
   */
  async initialize() {
    if (this.initialized) return;

    // Skip config loading in creator mode
    if (this.isCreatorMode()) {
      // Status → stderr; stdout is reserved for MCP JSON-RPC / CLI --json output.
      console.error('🚀 Creator Mode Active - Unlimited Access Enabled');
      this.initialized = true;
      return;
    }

    try {
      await this.loadConfig();
      this.initialized = true;
    } catch (error) {
      console.error('No existing CrawlForge configuration found. Run setup to configure.');
      this.initialized = true;
    }

    // Phase 5: re-validate cached API key with backend. Refuse to start if revoked.
    if (this.config?.apiKey && process.env.CRAWLFORGE_SKIP_STARTUP_VALIDATION !== 'true') {
      const validation = await this.validateApiKey(this.config.apiKey);
      if (!validation.valid) {
        const lower = (validation.error || '').toLowerCase();
        const isExplicitReject =
          lower.includes('invalid') ||
          lower.includes('revoked') ||
          lower.includes('not found') ||
          lower.includes('expired') ||
          lower.includes('unauthorized');
        if (isExplicitReject) {
          const rejectErr = new Error(
            `CrawlForge API key rejected by backend at startup: ${validation.error}. ` +
            `Run \`npm run setup\` with a current key, or set CRAWLFORGE_SKIP_STARTUP_VALIDATION=true to bypass.`
          );
          logger.error('Startup API key validation rejected by backend', rejectErr, {
            backendError: validation.error
          });
          throw rejectErr;
        }
        // Connection error — tolerate, log, continue. Runtime credit check will fail closed.
        logger.warn('Startup API key validation skipped (backend unreachable)', {
          error: validation.error
        });
      } else {
        logger.info('Startup API key validation OK', {
          userId: validation.userId,
          creditsRemaining: validation.creditsRemaining
        });
      }
    }

    try {
      await this._flushPendingUsage();
    } catch {
      // Best-effort flush — do not block startup
    }
  }

  /**
   * Load configuration from disk
   */
  async loadConfig() {
    try {
      const configData = await fs.readFile(this.configPath, 'utf-8');
      this.config = JSON.parse(configData);
      
      // Validate config structure
      if (!this.config.apiKey || !this.config.userId) {
        throw new Error('Invalid configuration');
      }
    } catch (error) {
      this.config = null;
      throw error;
    }
  }

  /**
   * Save configuration to disk
   */
  async saveConfig(apiKey, userId, email) {
    const config = {
      apiKey,
      userId,
      email,
      createdAt: new Date().toISOString(),
      version: '1.0.0'
    };

    // Create config directory if it doesn't exist
    const configDir = path.dirname(this.configPath);
    await fs.mkdir(configDir, { recursive: true });
    
    // Save config with owner-only permissions (contains API key)
    await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    this.config = config;
  }

  /**
   * Setup wizard for first-time users
   */
  async runSetup(apiKey) {
    console.error('🔧 Setting up CrawlForge MCP Server...\n');

    if (!apiKey) {
      console.error('❌ API key is required for setup');
      console.error('Get your API key from: https://www.crawlforge.dev/dashboard/api-keys');
      return false;
    }

    // Validate API key with backend
    const validation = await this.validateApiKey(apiKey);

    if (!validation.valid) {
      console.error(`❌ Invalid API key: ${validation.error}`);
      return false;
    }

    // Save configuration
    await this.saveConfig(apiKey, validation.userId, validation.email);

    console.error('✅ Setup complete!');
    console.error(`📧 Account: ${validation.email}`);
    console.error(`💳 Credits remaining: ${validation.creditsRemaining}`);
    console.error(`📦 Plan: ${validation.planId}`);

    return true;
  }

  /**
   * Validate API key with backend
   */
  async validateApiKey(apiKey) {
    try {
      const response = await fetch(`${this.apiEndpoint}/api/v1/auth/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey
        }
      });

      if (!response.ok) {
        const error = await response.json();
        return {
          valid: false,
          error: error.message || 'Invalid API key'
        };
      }

      const data = await response.json();
      return {
        valid: true,
        userId: data.userId,
        email: data.email,
        creditsRemaining: data.creditsRemaining,
        planId: data.planId
      };
    } catch (error) {
      return {
        valid: false,
        error: `Connection error: ${error.message}`
      };
    }
  }

  /**
   * Check if user has enough credits for a tool.
   *
   * @param {number} estimatedCredits
   * @param {object} [ctx] the SDK per-request context, so the low-credit
   *   warning can ask as a multi-round-trip step (Phase 4.4).
   * @returns {Promise<boolean|object>} `true`/`false` as before, or an
   *   `input_required` result the caller must RETURN verbatim — `withAuth`
   *   detects it, bills nothing and lets the SDK gather the answer.
   */
  async checkCredits(estimatedCredits = 1, ctx) {
    // Creator mode has unlimited credits
    if (this.isCreatorMode()) {
      return true;
    }

    if (!this.config) {
      throw new Error('CrawlForge not configured. Run setup first.');
    }

    // Use cached credits if recent
    const now = Date.now();
    if (this.lastCreditCheck && (now - this.lastCreditCheck) < this.CREDIT_CHECK_INTERVAL) {
      const cached = this.creditCache.get(this.config.userId);
      if (cached !== undefined) {
        return cached >= estimatedCredits;
      }
    }

    // Fetch current credits from backend
    try {
      const response = await fetch(`${this.apiEndpoint}/api/v1/credits`, {
        headers: {
          'X-API-Key': this.config.apiKey
        },
        signal: AbortSignal.timeout(5000)
      });

      if (response.ok) {
        const data = await response.json();
        this.creditCache.set(this.config.userId, data.creditsRemaining);
        this.lastCreditCheck = now;
        this.lastSuccessfulCreditCheck.set(this.config.userId, now);

        // D1.4: If credits are close to running out, elicit confirmation instead
        // of hard-failing. Phase 4.4: the ask is a round trip now — `ask` hands
        // an `input_required` result back to withAuth, which returns it unbilled
        // and is re-entered here with the answer. A client that cannot be asked
        // still proceeds, which is what the inline helper did.
        if (data.creditsRemaining < estimatedCredits) {
          if (this._elicitation) {
            const gate = this._elicitation.confirm(
              ctx,
              'credits:low',
              `Low credits: ${data.creditsRemaining} remaining, this tool needs ~${estimatedCredits}. Proceed anyway?`,
              {
                credits_remaining: data.creditsRemaining,
                credits_needed: estimatedCredits,
                note: 'Top up at https://www.crawlforge.dev/dashboard',
              }
            );
            if (gate.status === 'ask') return gate.result;
            return gate.status === 'proceed'; // confirmed (or unaskable) — let tool attempt it
          }
          return false; // no elicitation — standard hard-fail behavior
        }

        return data.creditsRemaining >= estimatedCredits;
      }

      // Non-OK response: distinguish an invalid/revoked key from a transient
      // backend problem so callers don't tell a locked-out user to buy credits.
      if (response.status === 401 || response.status === 403) {
        let message = 'API key is invalid or has been revoked.';
        try {
          const errBody = await response.json();
          if (errBody?.message) message = errBody.message;
        } catch {
          // body not JSON / unreadable — keep default message
        }
        const invalidKeyError = new Error(
          `CrawlForge API key rejected (${response.status}): ${message} Run \`npm run setup\` with a current key.`
        );
        invalidKeyError.code = 'CRAWLFORGE_KEY_INVALID';
        throw invalidKeyError;
      }

      // Other non-OK statuses (5xx etc.) — treat like a network failure below.
      throw new Error(`CrawlForge backend returned ${response.status} while checking credits.`);
    } catch (error) {
      if (error?.code === 'CRAWLFORGE_KEY_INVALID') {
        throw error;
      }

      console.error('Failed to check credits:', error.message);

      const lastOk = this.lastSuccessfulCreditCheck.get(this.config.userId) ?? 0;
      const withinGrace = Date.now() - lastOk < 30_000;
      const cached = this.creditCache.get(this.config.userId);
      if (withinGrace && cached !== undefined && cached >= estimatedCredits) return true;
      throw new Error('Unable to verify credits. Please check your connection and try again.');
    }
  }

  /**
   * Report usage to backend for credit deduction
   */
  async reportUsage(tool, creditsUsed, requestData = {}, responseStatus = 200, processingTime = 0) {
    // Skip usage reporting in creator mode
    if (this.isCreatorMode()) {
      return;
    }

    if (!this.config) {
      return; // Silently skip if not configured
    }

    // D2.1: serialize via promise queue so concurrent tool calls do not race
    // on creditCache and double-decrement before the backend ack arrives.
    this._usageQueue = this._usageQueue.then(() =>
      this._reportUsageOnce(tool, creditsUsed, requestData, responseStatus, processingTime)
    );
    return this._usageQueue;
  }

  async _reportUsageOnce(tool, creditsUsed, requestData = {}, responseStatus = 200, processingTime = 0) {
    const userId = this.config.userId;

    // Decrement only inside the serialized task -- no concurrent races
    const cached = this.creditCache.get(userId);
    if (cached !== undefined) {
      this.creditCache.set(userId, Math.max(0, cached - creditsUsed));
    }

    // Audit phase A2: every usage report gets a request ID and idempotency key
    // so retries (in-memory or via pending-usage.json) are safe to replay.
    const requestId = randomUUID();
    const idempotencyKey = randomUUID();

    const payload = {
      tool,
      creditsUsed,
      // Never send raw tool params to the backend — they can carry third-party
      // API keys, auth headers, or webhook secrets. Mask before it leaves the process.
      // Credentials inside URLs, and local file paths too: they name the customer's clients and folders.
      requestData: maskLocalPaths(maskUrlSecrets(maskSecrets(requestData))),
      responseStatus,
      processingTime,
      timestamp: new Date().toISOString(),
      requestId,
      idempotencyKey,
      version: PACKAGE_VERSION
    };

    try {
      const response = await fetch(`${this.apiEndpoint}/api/v1/usage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.apiKey,
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        throw new Error(`Usage report rejected by backend: HTTP ${response.status}`);
      }

      await this._flushPendingUsage();
    } catch (error) {
      // Log but don't throw - usage reporting should not break tool execution
      logger.error('Failed to report usage; queued for retry', error, {
        tool,
        creditsUsed,
        requestId,
        idempotencyKey
      });
      await this._appendPendingUsage({
        toolName: tool,
        creditsUsed,
        userId,
        timestamp: payload.timestamp,
        requestId,
        idempotencyKey
      });
    }
  }

  /**
   * Log a failed call: 0 credits, the masked params and why it failed
   * (src/server/failureReport.js). Best effort: nothing is owed, so a report
   * that does not arrive is dropped, never queued to disk or retried.
   */
  async reportFailure(tool, requestData, failure, processingTime) {
    if (this.isCreatorMode() || !this.config) return;
    try {
      const response = await fetch(`${this.apiEndpoint}/api/v1/usage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.apiKey
        },
        body: JSON.stringify({
          tool,
          creditsUsed: 0,
          requestData: { ...maskLocalPaths(maskUrlSecrets(maskSecrets(requestData))), ...failure },
          responseStatus: 500,
          processingTime,
          timestamp: new Date().toISOString(),
          version: PACKAGE_VERSION
        }),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      logger.debug('Failed call not logged', { tool, error: error.message });
    }
  }

  async _appendPendingUsage(entry) {
    try {
      const configDir = path.dirname(this.pendingUsagePath);
      await fs.mkdir(configDir, { recursive: true });

      let entries = [];
      try {
        const raw = await fs.readFile(this.pendingUsagePath, 'utf-8');
        entries = JSON.parse(raw);
      } catch {
        // File absent or corrupt — start fresh
      }

      // Audit phase A2: stamp every pending entry with a request ID and idempotency key
      // so the backend (when it ships support) can dedupe, and so we can log dropped
      // entries by ID when the flush retry path fails permanently.
      const stamped = {
        requestId: entry.requestId || randomUUID(),
        idempotencyKey: entry.idempotencyKey || randomUUID(),
        ...entry
      };

      entries.push(stamped);

      // Cap at 1 MB — drop oldest entries until serialized size fits
      let serialized = JSON.stringify(entries);
      const dropped = [];
      while (serialized.length > 1_048_576 && entries.length > 1) {
        dropped.push(entries.shift());
        serialized = JSON.stringify(entries);
      }
      if (dropped.length > 0) {
        logger.warn('Pending usage queue truncated to 1 MB cap', {
          droppedCount: dropped.length,
          droppedIds: dropped.map(d => d.requestId).filter(Boolean)
        });
      }

      await fs.writeFile(this.pendingUsagePath, serialized, { mode: 0o600 });
    } catch (error) {
      logger.error('Failed to append pending usage', error, {
        toolName: entry?.toolName,
        requestId: entry?.requestId
      });
    }
  }

  async _flushPendingUsage() {
    if (!this.config) return;

    let entries;
    try {
      const raw = await fs.readFile(this.pendingUsagePath, 'utf-8');
      entries = JSON.parse(raw);
    } catch (err) {
      // ENOENT is normal (nothing pending). Anything else is corruption — log it.
      if (err && err.code !== 'ENOENT') {
        logger.warn('Pending usage file unreadable; treating as empty', {
          error: err.message,
          path: this.pendingUsagePath
        });
      }
      return;
    }

    if (!Array.isArray(entries) || entries.length === 0) return;

    const remaining = [];
    const flushedIds = [];
    const failedIds = [];
    for (const entry of entries) {
      try {
        const idempotencyKey = entry.idempotencyKey || randomUUID();
        const response = await fetch(`${this.apiEndpoint}/api/v1/usage`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.config.apiKey,
            'Idempotency-Key': idempotencyKey
          },
          body: JSON.stringify({
            tool: entry.toolName,
            creditsUsed: entry.creditsUsed,
            timestamp: entry.timestamp,
            requestId: entry.requestId,
            idempotencyKey,
            version: PACKAGE_VERSION
          }),
          signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) {
          throw new Error(`Usage report rejected by backend: HTTP ${response.status}`);
        }
        flushedIds.push(entry.requestId);
      } catch (err) {
        failedIds.push(entry.requestId);
        remaining.push(entry);
      }
    }

    if (flushedIds.length > 0) {
      logger.info('Flushed pending usage entries', {
        count: flushedIds.length,
        requestIds: flushedIds.filter(Boolean)
      });
    }
    if (failedIds.length > 0) {
      logger.warn('Pending usage entries failed to flush; retained for next attempt', {
        count: failedIds.length,
        requestIds: failedIds.filter(Boolean)
      });
    }

    try {
      if (remaining.length === 0) {
        await fs.unlink(this.pendingUsagePath);
      } else {
        await fs.writeFile(this.pendingUsagePath, JSON.stringify(remaining), { mode: 0o600 });
      }
    } catch (error) {
      logger.error('Failed to update pending usage file', error, {
        path: this.pendingUsagePath
      });
    }
  }

  /**
   * Get credit cost for a tool.
   *
   * Every tool is metered and requires an API key — there is no free tier.
   * This table is the single source of truth shared with the backend
   * (crawlforge-website/src/lib/credits.ts TOOL_CREDIT_COSTS).
   *
   * @param {string} tool
   * @param {object} [params] — the call's params; only consulted by the tools
   *   whose cost depends on what was asked for (see stealth_mode below)
   */
  getToolCost(tool, params) {
    const costs = {
      // 1 credit
      fetch_url: 1,
      extract_text: 1,
      extract_links: 1,
      extract_metadata: 1,
      scrape_template: 1,
      list_ollama_models: 1,
      get_batch_results: 1, // retrieval of an already-paid batch job
      read_result: 1, // reads a stored result an earlier call already paid for

      // 2 credits
      scrape_structured: 2,
      extract_content: 2,
      map_site: 2,
      process_document: 2,
      localization: 2,
      scrape: 2,
      extract_embedded_state: 2,
      reddit_search: 5, // a Reddit-wide search spends a web search to discover posts, same as search_web

      // 3 credits
      track_changes: 3,
      analyze_content: 3,
      extract_structured: 3,
      extract_with_llm: 3,
      browser_session: 3, // ceiling — `open`'s price; the schedule is per operation below

      // 4 credits
      summarize_content: 4,
      crawl_deep: 4,

      // 5 credits
      stealth_mode: 5,
      scrape_with_actions: 5,
      batch_scrape: 5,
      search_web: 5,
      serp_rank: 5,
      generate_llms_txt: 5,

      // 8 credits
      agent: 8, // projectCost() scales with maxUrls

      // 10 credits
      deep_research: 10
    };

    // serp_rank calls DataForSEO, billed to the user's OWN DataForSEO account
    // (separate from CrawlForge credits). When DataForSEO isn't configured the
    // tool short-circuits to a no-op { configured:false } result — never charge
    // CrawlForge credits for that. (Backend note: crawlforge-website's
    // TOOL_CREDIT_COSTS must also carry serp_rank:5; if the backend re-derives
    // cost server-side it cannot see this install's DATAFORSEO_* env, so the
    // free-when-unconfigured guarantee is enforced client-side here.)
    if (tool === 'serp_rank' && !(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD)) {
      return 0;
    }

    // stealth_mode bills per operation, and only some of its operations launch
    // a browser. At a flat 5 the ordinary create_context → create_page →
    // cleanup sequence cost 15 credits to render one page. Browser work keeps
    // the published price; the bookkeeping operations, which touch no browser,
    // cost 1. An unknown or absent operation falls through to the flat 5 — the
    // published price is the ceiling, never the floor.
    if (tool === 'stealth_mode') {
      const bookkeepingOps = new Set(['configure', 'get_stats', 'cleanup']);
      if (bookkeepingOps.has(params?.operation)) return 1;
    }

    // browser_session bills per operation for the same reason: one session is
    // many calls, and a flat price would charge the ceiling for every cheap
    // one. `open` launches a browser and navigates, so it costs more than a
    // `scrape` (2); `read` extracts content and is priced with `scrape`;
    // `snapshot`, `act` and `screenshot` are one injected script or one action
    // batch against a page that is already open. `close` and `list` are
    // bookkeeping but still cost 1 — nothing here runs for free. An unknown or
    // absent operation falls through to the flat 3: the published price is the
    // ceiling, never the floor.
    if (tool === 'browser_session') {
      const operationCosts = new Map([
        ['open', 3],
        ['snapshot', 1],
        ['act', 1],
        ['read', 2],
        ['screenshot', 1],
        ['close', 1],
        ['list', 1]
      ]);
      // redact_pii's model pass applies to snapshot, act and read (fix plan 3.4).
      if (operationCosts.has(params?.operation)) {
        return operationCosts.get(params.operation) + redactionSurcharge(tool, params);
      }
    }

    // localize_search with a query runs a real web search through the same
    // adapter search_web uses, so it is priced as one rather than undercutting it.
    if (tool === 'localization' && params?.operation === 'localize_search' && params?.searchParams?.query) {
      return costs.search_web;
    }

    // redact_pii's regex pass is free; its opt-in model pass adds 3 once per
    // call, on every tool that offers the param. The rule lives with the
    // schema that declares it (src/server/redaction.js).
    const redaction = redactionSurcharge(tool, params);

    // The query-scoped formats (highlights, question) add 1 once per call,
    // and mode:"model" adds 3 once; escalate:true adds the stealth browser's
    // own 5, since that is the ceiling the call may reach. The base price in
    // the table is what the backend sees. Both rules live with the schemas
    // that declare the params.
    if (tool === 'scrape') {
      const { query, model } = scrapeFormatSurcharge(params?.formats);
      return costs.scrape + query + model + scrapeEscalationSurcharge(params?.escalate) + redaction;
    }

    // extract_embedded_state's escalate:true (plan Phase 3.2) is scrape's
    // second stage on the same terms: the projection carries the stealth
    // browser's 5, and the tool reports 2 when the plain fetch sufficed.
    if (tool === 'extract_embedded_state') {
      return costs.extract_embedded_state + scrapeEscalationSurcharge(params?.escalate) + redaction;
    }

    // extract_text and extract_links (fix plan Phase E2) run the same ladder:
    // projected 1+5 when escalating, charged 1 when the plain fetch sufficed.
    if (tool === 'extract_text' || tool === 'extract_links') {
      return costs[tool] + scrapeEscalationSurcharge(params?.escalate) + redaction;
    }

    // search_web's batch form (5.1) runs one backend search per query, so it
    // is priced as that many search_web calls. The count rule lives with the
    // schema that declares `queries` (src/tools/search/batchSearch.js).
    if (tool === 'search_web') {
      return costs.search_web * searchQueryCount(params?.queries) + redaction;
    }

    // agent retries a walled page in the stealth browser automatically, at
    // most AGENT_MAX_ESCALATIONS times a run, 5 each. The projection is that
    // ceiling; the tool reports what actually ran (setActualCost), so a run
    // with no retry still costs 8. The rule lives in tools/agent/escalation.js.
    if (tool === 'agent') {
      return costs.agent + agentEscalationSurcharge(params) + redaction;
    }

    return (costs[tool] ?? 1) + redaction;
  }

  /**
   * D3.5: Project the cost of calling a tool with given params.
   *
   * Returns a lower-bound estimate.  Dynamic tools (deep_research, crawl_deep)
   * have variable costs that depend on runtime behaviour (e.g. how many URLs
   * get fetched).  The projection is a MINIMUM — actual cost may be higher.
   * Accuracy caveats are documented in each tool description.
   *
   * @param {string} toolName
   * @param {object} params
   * @returns {{ projected: number, note: string }}
   */
  projectCost(toolName, params) {
    const base = this.getToolCost(toolName, params);

    // Override for tools whose cost scales with params
    let projected = base;
    let note = 'Fixed cost per invocation.';

    switch (toolName) {
      case 'batch_scrape': {
        const urlCount = Array.isArray(params?.urls) ? params.urls.length : 1;
        projected = Math.max(base, Math.ceil(urlCount / 10));
        note = `Estimated from ${urlCount} URLs. Actual may be higher for slow/large pages.`;
        break;
      }
      case 'deep_research': {
        const maxUrls = params?.maxUrls || params?.options?.maxUrls || 20;
        projected = Math.max(base, Math.ceil(maxUrls / 5) + base);
        note = `Lower-bound estimate. deep_research cost grows with source count (${maxUrls} max URLs).`;
        break;
      }
      case 'crawl_deep': {
        const maxPages = params?.max_pages || params?.maxPages || params?.options?.maxPages || 10;
        projected = Math.max(base, Math.ceil(maxPages / 20) * base);
        note = `Lower-bound estimate. crawl_deep cost grows with page count (${maxPages} max).`;
        break;
      }
      case 'search_web': {
        const queryCount = searchQueryCount(params?.queries);
        note = queryCount > 1
          ? `5 per query, ${queryCount} queries — exactly what ${queryCount} separate calls cost. A query that fails before it reaches a backend is not billed.`
          : 'Fixed cost per invocation.';
        break;
      }
      case 'extract_with_llm':
        // Only the cloud providers bill you; the default runs on local Ollama.
        if (params?.provider === 'openai' || params?.provider === 'anthropic') {
          note = 'External LLM API call billed by your LLM provider, separate from the credit cost.';
        }
        break;
      case 'stealth_mode':
        note = projected === 1
          ? 'Bookkeeping operation — launches no browser.'
          : 'Browser operation. configure/get_stats/cleanup cost 1 credit each.';
        break;
      case 'browser_session':
        note = `Priced per operation: open 3, read 2, snapshot/act/screenshot/close/list 1. This call's list price is ${projected}.`;
        break;
      case 'serp_rank':
        note = projected === 0
          ? 'DataForSEO not configured — no-op, no credits charged. Set DATAFORSEO_LOGIN/PASSWORD to enable.'
          : 'DataForSEO SERP API (~US$0.002 per 10 results of depth — $0.004 at the default depth 20) billed to your own DataForSEO account, separate from the credit cost.';
        break;
      case 'scrape': {
        projected = base;
        note = 'Base 2; a highlights or question format adds 1 once per call, mode:"model" adds 3 once (charged at the extractive price when no LLM route exists). ' +
          'escalate:true adds 5 for the stealth browser it may need — the projection is the ceiling, and the actual charge drops back to the base when the plain fetch succeeded and no escalation ran. ' +
          'json format may incur external LLM cost (billed by your provider).';
        break;
      }
      case 'extract_embedded_state':
        note = params?.escalate === true
          ? 'Base 2; escalate:true adds 5 for the stealth browser it may need - the projection is the ceiling, and the actual charge drops back to 2 when the plain fetch succeeded and no escalation ran.'
          : 'Fixed cost per invocation.';
        break;
      case 'extract_text':
      case 'extract_links':
        note = params?.escalate === true
          ? 'Base 1; escalate:true adds 5 for the stealth browser it may need - the projection is the ceiling, and the actual charge drops back to 1 when the plain fetch succeeded and no escalation ran.'
          : 'Fixed cost per invocation.';
        break;
      case 'agent': {
        const agentUrls = params?.maxUrls || 10;
        const isPro = params?.model === 'pro';
        projected = Math.max(base, base + Math.ceil(agentUrls / 5) + (isPro ? 5 : 0));
        note = `Lower-bound estimate. Scales with maxUrls (${agentUrls}).${isPro ? ' pro model adds deep-research cost.' : ' Includes the ceiling for automatic stealth retries of walled pages (5 each, at most 2 a run); the actual charge drops by 5 for each retry that did not run or did not get the page.'} External LLM billed separately.`;
        break;
      }
      default:
        note = 'Fixed cost per invocation.';
    }

    // redact_pii applies to nine different tools, so its note is appended
    // rather than owned by any one case.
    if (redactionSurcharge(toolName, params) > 0) {
      note += ` redact_pii mode:"model" adds ${REDACT_PII_MODEL_CREDITS} once for the PERSON/LOCATION pass; the charge drops back when no LLM route answered.`;
    }

    // Creator mode bills nothing, so withAuth reports _cost.projected and
    // actual as 0; the note must not read as a charge next to them (6.10).
    if (this.isCreatorMode()) {
      note += ` This install is not billed (creator mode): the figures above are list prices, and _cost.projected and actual are 0.`;
    }

    return { projected, note };
  }

  /**
   * Check if authenticated
   */
  isAuthenticated() {
    // Creator mode is always authenticated
    if (this.isCreatorMode()) {
      return true;
    }
    return this.config !== null && this.config.apiKey !== undefined;
  }

  /**
   * Get current configuration
   */
  getConfig() {
    return this.config;
  }

  /**
   * Clear stored configuration
   */
  async clearConfig() {
    try {
      await fs.unlink(this.configPath);
      this.config = null;
      this.creditCache.clear();
      console.error('Configuration cleared.');
    } catch (error) {
      console.error('Failed to clear configuration:', error.message);
    }
  }
}

// Export singleton instance
export default new AuthManager();
/**
 * ScrapeWithActionsTool - Execute action chains before scraping with result collection
 * Features: action chains, form interactions, intermediate state capture, error recovery
 */

import { z } from 'zod';
import { EventEmitter } from 'events';
import ActionExecutor, { JS_DISABLED_MESSAGE } from '../../core/ActionExecutor.js';
import { assertUrlAllowed } from '../../utils/ssrfGuard.js';
import { browserPreflightCheck } from '../../utils/robotsGate.js';
import { load } from 'cheerio';
import { flattenText, absoluteUrls } from 'crawlforge-extractors';

// Import existing tool for content extraction
import ExtractContentTool from '../extract/extractContent.js';
import { stealthDocumentVerdict } from '../../utils/stealthVerdict.js';
import { elementText } from '../../utils/elementText.js';
import { parseFieldSpec } from '../basic/scrapeStructured.js';
import { pageTitle } from '../../utils/pageTitle.js';
import { spliceFrames, framesHtml, framesText } from '../../core/browser/frames.js';
import { htmlToMarkdown } from '../../utils/htmlToMarkdown.js';
import { resolveStealthEngine, redactProxyEntry, assertProxyEngineAllowed } from '../../core/StealthBrowserManager.js';
import { actionQueue as sharedActionQueue } from '../../core/browser/actionQueue.js';

// Recording / replay helpers
import {
  validateRecordingName,
  saveRecording,
  loadRecording,
  listRecordings,
  buildRecordedEntry,
  recordedEntryToAction
} from './scrapeWithActions/recorder.js';

// metadata.browserOptions echoes the merged options, and a proxy entry carries
// its password.
function redactProxyCredentials(browserOptions) {
  const proxies = browserOptions.proxyRotation?.proxies;
  if (!proxies) return browserOptions;
  return {
    ...browserOptions,
    proxyRotation: {
      ...browserOptions.proxyRotation,
      proxies: proxies.map(redactProxyEntry)
    }
  };
}

// Action schemas (re-using from ActionExecutor but with tool-specific additions)
const BaseActionSchema = z.object({
  type: z.string(),
  timeout: z.number().optional(),
  description: z.string().optional(),
  continueOnError: z.boolean().default(false),
  // Kept in step with ActionExecutor's BaseActionSchema: this schema runs
  // first and stamps a value onto every action, so a 0 here would switch
  // error recovery back off for every call that comes through this tool.
  retries: z.number().min(0).max(5).default(1), // recovery strategies to try
  captureAfter: z.boolean().default(false) // Capture content after this action
});

const WaitActionSchema = BaseActionSchema.extend({
  type: z.literal('wait'),
  duration: z.number().min(0).max(30000).optional(),
  selector: z.string().optional(),
  condition: z.enum(['visible', 'hidden', 'enabled', 'disabled', 'stable']).optional(),
  text: z.string().optional()
});

const ClickActionSchema = BaseActionSchema.extend({
  type: z.literal('click'),
  selector: z.string(),
  button: z.enum(['left', 'right', 'middle']).default('left'),
  clickCount: z.number().min(1).max(3).default(1),
  delay: z.number().min(0).max(1000).default(0),
  force: z.boolean().default(false),
  position: z.object({
    x: z.number(),
    y: z.number()
  }).optional()
});

const TypeActionSchema = BaseActionSchema.extend({
  type: z.literal('type'),
  selector: z.string(),
  text: z.string(),
  delay: z.number().min(0).max(1000).default(0),
  clear: z.boolean().default(false)
});

const PressActionSchema = BaseActionSchema.extend({
  type: z.literal('press'),
  key: z.string(),
  modifiers: z.array(z.enum(['Alt', 'Control', 'Meta', 'Shift'])).default([]),
  selector: z.string().optional()
});

const ScrollActionSchema = BaseActionSchema.extend({
  type: z.literal('scroll'),
  selector: z.string().optional(),
  direction: z.enum(['up', 'down', 'left', 'right']).default('down'),
  distance: z.number().min(0).default(100),
  smooth: z.boolean().default(true),
  toElement: z.string().optional(),
  // Absolute scroll-to coordinates (window.scrollTo). When present they take
  // precedence over direction/distance — see ActionExecutor's ScrollActionSchema.
  x: z.number().min(0).optional(),
  y: z.number().min(0).optional()
});

const SelectActionSchema = BaseActionSchema.extend({
  type: z.literal('select'),
  selector: z.string(),
  // A plain string matches an <option> by value OR label — see ActionExecutor's
  // SelectActionSchema.
  value: z.string().optional(),
  values: z.array(z.string()).optional()
}).refine(data => data.value !== undefined || (data.values && data.values.length > 0), {
  message: 'Select action requires value or values'
});

const HoverActionSchema = BaseActionSchema.extend({
  type: z.literal('hover'),
  selector: z.string(),
  force: z.boolean().default(false),
  position: z.object({
    x: z.number(),
    y: z.number()
  }).optional()
});

const NavigateActionSchema = BaseActionSchema.extend({
  type: z.literal('navigate'),
  url: z.string().url(),
  waitUntil: z.enum(['load', 'domcontentloaded', 'networkidle', 'commit']).optional()
});

const ScreenshotActionSchema = BaseActionSchema.extend({
  type: z.literal('screenshot'),
  selector: z.string().optional(),
  fullPage: z.boolean().default(false),
  quality: z.number().min(0).max(100).default(80),
  format: z.enum(['png', 'jpeg']).default('png')
});

const ExecuteJavaScriptActionSchema = BaseActionSchema.extend({
  type: z.literal('executeJavaScript'),
  script: z.string(),
  args: z.array(z.any()).default([]),
  returnResult: z.boolean().default(true)
});

// camelCase fields, matching ActionExecutor's SnapshotActionSchema - this
// union runs first, so a mismatch here rejects the action before it gets there.
const SnapshotActionSchema = BaseActionSchema.extend({
  type: z.literal('snapshot'),
  interactiveOnly: z.boolean().default(true),
  maxNodes: z.number().min(1).max(1000).optional()
});

const ActionSchema = z.union([
  WaitActionSchema,
  ClickActionSchema,
  TypeActionSchema,
  PressActionSchema,
  ScrollActionSchema,
  SelectActionSchema,
  HoverActionSchema,
  NavigateActionSchema,
  ScreenshotActionSchema,
  ExecuteJavaScriptActionSchema,
  SnapshotActionSchema
]);

// Form field schema for auto-fill
const FormFieldSchema = z.object({
  selector: z.string(),
  value: z.string(),
  type: z.enum(['text', 'select', 'checkbox', 'radio', 'file']).default('text'),
  waitAfter: z.number().min(0).max(5000).default(100)
});

// Main scrape with actions schema
const ScrapeWithActionsSchema = z.object({
  url: z.string().url(),
  actions: z.array(ActionSchema).min(1).max(20).optional(),

  // Output formats
  formats: z.array(z.enum(['markdown', 'html', 'json', 'text'])).default(['json']),

  // Intermediate state capture
  captureIntermediateStates: z.boolean().default(false),

  // Form auto-fill — structured shape ({fields:[{selector,value,...}], submitSelector, waitAfterSubmit}).
  // A flat z.record(string) of selector→value is still accepted for backward compatibility.
  formAutoFill: z.union([
    z.object({
      fields: z.array(FormFieldSchema),
      submitSelector: z.string().optional(),
      waitAfterSubmit: z.number().min(0).max(30000).default(2000)
    }),
    z.record(z.string())
  ]).optional(),

  // Browser options
  browserOptions: z.object({
    headless: z.boolean().default(true),
    userAgent: z.string().optional(),
    viewportWidth: z.number().min(800).max(1920).default(1280),
    viewportHeight: z.number().min(600).max(1080).default(720),
    timeout: z.number().min(10000).max(120000).default(30000),
    // Run the chain in the stealth browser (StealthBrowserManager) instead of
    // the standard pool. executeSession turns this into the stealthMode object
    // ActionExecutor/BrowserProcessor read.
    stealth: z.boolean().default(false),
    // Which stealth engine the chain runs on. Only meaningful with stealth:true
    // — the standard pool is Chromium and camoufox exists only on the stealth
    // path — so "camoufox" without stealth is refused rather than quietly
    // downgraded (see executeSession).
    engine: z.enum(['auto', 'chromium', 'camoufox', 'playwright']).default('auto'),
    // Answer a cookie/consent wall (autoconsent) after the initial load and
    // after each navigate action: "reject" opts out, "accept" opts in. Off by
    // default so a chain that clicks the banner itself keeps working.
    consent: z.enum(['off', 'reject', 'accept']).default('off'),
    // The caller's own proxies for a stealth chain — the shape and parsing of
    // stealth_mode's stealthConfig.proxyRotation. Refused without stealth:true
    // (see executeSession); CrawlForge supplies none.
    proxyRotation: z.object({
      enabled: z.boolean().default(false),
      proxies: z.array(z.string()).optional(),
      rotationInterval: z.number().default(300000)
    }).optional()
  }).optional(),

  // Content extraction options
  extractionOptions: z.object({
    // A field is "css", "css@attr" or {selector, multiple: true} (always an
    // array), as in scrape_structured (fix plan 5.4).
    selectors: z.record(z.union([
      z.string(),
      z.object({ selector: z.string(), multiple: z.boolean().optional() })
    ])).optional(),
    includeMetadata: z.boolean().default(true),
    includeLinks: z.boolean().default(true),
    includeImages: z.boolean().default(true)
  }).optional(),

  // Per-request robots.txt override (G5). Undefined leaves the configured
  // default in force; false is honoured, warned about and audited by the gate.
  respect_robots: z.boolean().optional(),

  // Error handling
  continueOnActionError: z.boolean().default(false),
  maxRetries: z.number().min(0).max(3).default(0),
  screenshotOnError: z.boolean().default(true),

  // ── Recording / replay ──────────────────────────────────────────────────
  // record: true  → execute actions AND persist them as a named recording.
  record: z.boolean().default(false),
  // recordingName: required when record=true; also used to name the saved file.
  recordingName: z.string().optional(),
  // replayRecording: load a saved recording by name and execute it.
  //   Special value "__list__" returns the list of available recordings instead.
  replayRecording: z.string().optional()
}).refine(
  (data) => {
    // actions is required unless replayRecording is set
    if (!data.replayRecording && (!data.actions || data.actions.length === 0)) {
      return false;
    }
    return true;
  },
  { message: 'actions is required when replayRecording is not set' }
).refine(
  (data) => {
    // recordingName is required when record=true
    if (data.record && !data.recordingName) {
      return false;
    }
    return true;
  },
  { message: 'recordingName is required when record is true' }
);

/**
 * Write the live checkbox/radio `checked` and select `selected` state onto the
 * serialized copy, matched by position and tag as `@value` is. When the
 * control counts differ (a control added or removed between the two reads)
 * the copy is left as it is: a shifted mapping would mark the wrong boxes.
 */
function syncFormState($, controls, formValues) {
  if (!Array.isArray(formValues) || formValues.length !== controls.length) return;
  if (!controls.every((el, i) => formValues[i]?.tag === el.name)) return;
  controls.forEach((el, i) => {
    const live = formValues[i];
    if (typeof live.checked === 'boolean') {
      if (live.checked) $(el).attr('checked', 'checked');
      else $(el).removeAttr('checked');
    } else if (Array.isArray(live.selected)) {
      $(el).find('option').each((j, option) => {
        if (live.selected.includes(j)) $(option).attr('selected', 'selected');
        else $(option).removeAttr('selected');
      });
    }
  });
}

/**
 * A captured page's text from its HTML (`script`, `style` and the never
 * rendered elements already removed), rooted at `<body>`, or at
 * `<frameset>` on a frame page, which has no body.
 * @param {import('cheerio').CheerioAPI} $
 * @returns {string}
 */
function bodyFlatText($) {
  return flattenText($, $('body, frameset').first());
}

export class ScrapeWithActionsTool extends EventEmitter {
  constructor(options = {}) {
    super();
    
    const {
      actionExecutor = null,
      extractContentTool = null,
      enableLogging = true,
      enableCaching = false,
      // The process-wide browser-slot limiter shared with browser_session open.
      // Injectable for tests only; CRAWLFORGE_MAX_ACTION_SESSIONS sizes it.
      actionQueue = sharedActionQueue,
      defaultBrowserOptions = {
        viewportWidth: 1280,
        viewportHeight: 720,
        headless: true,
        timeout: 30000
      },
      screenshotPath = './screenshots'
    } = options;

    this.actionExecutor = actionExecutor || new ActionExecutor({
      enableLogging,
      enableScreenshotOnError: true,
      screenshotPath
    });
    
    this.extractContentTool = extractContentTool || new ExtractContentTool();
    this.enableLogging = enableLogging;
    this.enableCaching = enableCaching;
    this.actionQueue = actionQueue;
    this.defaultBrowserOptions = defaultBrowserOptions;

    // Active sessions tracking
    this.activeSessions = new Map();
    this.sessionResults = new Map();
    
    // Statistics
    this.stats = {
      totalSessions: 0,
      successfulSessions: 0,
      failedSessions: 0,
      totalActions: 0,
      successfulActions: 0,
      failedActions: 0,
      averageSessionTime: 0,
      averageActionsPerSession: 0,
      lastUpdated: Date.now()
    };
  }

  async execute(params) {
    try {
      // ── __list__ shortcut — resolve before full schema parse ─────────────
      if (params.replayRecording === '__list__') {
        const recordings = await listRecordings();
        return { success: true, recordings };
      }

      // ── Validate recordingName if provided (path-traversal guard) ─────────
      if (params.recordingName) {
        validateRecordingName(params.recordingName);
      }
      if (params.replayRecording && params.replayRecording !== '__list__') {
        validateRecordingName(params.replayRecording);
      }

      const validated = ScrapeWithActionsSchema.parse(params);
      // Whether the caller set the viewport, read before the schema filled in
      // 1280x720: camoufox ignores it, and only a caller who asked is told
      // (fix plan 5.9).
      validated.callerSetViewport = ['viewportWidth', 'viewportHeight']
        .some((key) => params.browserOptions?.[key] !== undefined);

      // ── Replay mode — load saved recording and substitute actions ─────────
      if (validated.replayRecording) {
        const recording = await loadRecording(validated.replayRecording);
        validated.actions = recording.recordedActions.map(recordedEntryToAction);
        this.log('info', `Replaying recording "${validated.replayRecording}" with ${validated.actions.length} actions on ${validated.url}`);
      }

      this.stats.totalSessions++;
      const sessionId = this.generateSessionId();

      // What would be refused inside the slot anyway is refused before taking
      // one (fix plan 4.6): a GitHub search URL waited its turn in the queue
      // and launched a browser only to be told robots.txt disallows it.
      const refusal = await this.preflightRefusal(validated, sessionId);
      if (refusal) return refusal;

      const enqueuedAt = Date.now();

      if (this.enableLogging) {
        console.error(`Starting scrape session ${sessionId} with ${validated.actions.length} actions on ${validated.url}`);
      }

      // The whole chain runs inside a slot of the shared browser budget. Over
      // the limit a call waits for one rather than being refused, and fails
      // only after CRAWLFORGE_ACTION_QUEUE_TIMEOUT_MS with the queue depth.
      return await this.actionQueue.run(
        () => this.runSession(sessionId, validated, enqueuedAt),
        { label: 'scrape_with_actions' }
      );

    } catch (error) {
      this.log('error', `Scrape with actions failed: ${error.message}`);
      throw new Error(`Scrape with actions failed: ${error.message}`);
    }
  }

  /**
   * The refusals the chain would meet in its slot, asked before it takes one:
   * the SSRF guard, the blocklist and robots.txt on the start URL, and an
   * executeJavaScript action that would stop the chain on a server where it
   * is turned off. Each comes back as the failure body the chain would have
   * returned, with nothing run and `queued_ms: 0`; null when none applies.
   * The in-slot checks still run (DNS rebinding, the page moving).
   */
  async preflightRefusal(validated, sessionId) {
    try {
      await assertUrlAllowed(validated.url, { resolveDns: true });
      await browserPreflightCheck(validated.url, { respectRobots: validated.respect_robots });
      if (process.env.ALLOW_JAVASCRIPT_EXECUTION !== 'true' && !validated.continueOnActionError &&
          validated.actions.some((action) => action.type === 'executeJavaScript' && !action.continueOnError)) {
        throw new Error(JS_DISABLED_MESSAGE);
      }
      return null;
    } catch (error) {
      this.stats.failedSessions++;
      return {
        success: false,
        sessionId,
        url: validated.url,
        finalUrl: validated.url,
        executionTime: 0,
        error: error.message,
        navigations: [],
        actionResults: [],
        attempt: 0,
        attempts: [],
        totalActions: validated.actions.length,
        successfulActions: 0,
        failedActions: 0,
        actionsExecuted: 0,
        content: {},
        screenshots: [],
        queued_ms: 0
      };
    }
  }

  async runSession(sessionId, validated, enqueuedAt) {
    // The clock starts once the slot is held, so executionTime and the
    // recording's timings measure the run, not the wait before it.
    const startTime = Date.now();
    const queuedMs = startTime - enqueuedAt;

    // Create session context
    const sessionContext = {
      id: sessionId,
      url: validated.url,
      startTime,
      params: validated,
      states: [],
      screenshots: [],
      actionResults: [],
      errors: [],
      status: 'initializing'
    };

    this.activeSessions.set(sessionId, sessionContext);
    this.emit('sessionStarted', sessionContext);

    try {
      const result = await this.executeSession(sessionContext);
      result.queued_ms = queuedMs;

      this.stats.successfulSessions++;
      this.stats.totalActions += validated.actions.length;
      this.stats.successfulActions += result.actionResults.filter(r => r.success).length;
      this.stats.failedActions += result.actionResults.filter(r => !r.success).length;
      
      const executionTime = Date.now() - startTime;
      this.updateAverageSessionTime(executionTime);
      this.updateAverageActionsPerSession(validated.actions.length);
      this.updateStats();

      if (this.enableCaching) {
        this.sessionResults.set(sessionId, {
          result,
          timestamp: Date.now(),
          ttl: 3600000
        });
      }

      this.activeSessions.delete(sessionId);
      this.emit('sessionCompleted', result);

      return result;

    } catch (error) {
      this.stats.failedSessions++;
      this.activeSessions.delete(sessionId);
      this.emit('sessionFailed', { sessionId, url: validated.url, error });
      throw error;
    }
  }

  async executeSession(sessionContext) {
    const { params } = sessionContext;
    sessionContext.status = 'running';

    // Merge browser options
    const browserOptions = {
      ...this.defaultBrowserOptions,
      ...params.browserOptions
    };

    // `stealth: true` is the caller-facing switch; everything downstream reads
    // browserOptions.stealthMode.
    //
    // The engine is resolved here, not downstream, so an "auto" that lands on
    // Chromium because camoufox is absent can be reported in this call's
    // result instead of disappearing.
    const warnings = [];
    if (browserOptions.stealth) {
      const resolved = await resolveStealthEngine(browserOptions.engine);
      // Refused on the engine that will run, before the chain starts.
      assertProxyEngineAllowed(resolved.engine, browserOptions);
      browserOptions.stealthMode = { enabled: true, engine: resolved.engine };
      if (resolved.fallbackWarning) warnings.push(resolved.fallbackWarning);
      if (resolved.engine === 'camoufox' && params.callerSetViewport) {
        warnings.push(
          'browserOptions.viewportWidth/viewportHeight were not applied: camoufox sizes its window from its own ' +
          'fingerprint. Set browserOptions.engine:"chromium" for a fixed viewport.'
        );
      }
    } else if (browserOptions.engine === 'camoufox') {
      // camoufox is the stealth browser's Firefox engine; a non-stealth chain
      // runs on the shared Chromium pool, where there is nothing to switch.
      // Refusing beats running the chain on the engine the caller did not ask
      // for. "auto"/"chromium"/"playwright" need no refusal: Chromium is what
      // they would have got.
      throw new Error(
        'browserOptions.engine:"camoufox" requires browserOptions.stealth:true — the Firefox ' +
        'anti-detect engine exists only on the stealth path. Set stealth:true, or drop engine ' +
        'to use the standard Chromium browser.'
      );
    }
    if (browserOptions.proxyRotation?.enabled && !browserOptions.stealth) {
      // Only the stealth browser takes a proxy; the standard pool would run
      // the chain from this server's own address while the caller believes
      // it is proxied.
      throw new Error(
        'browserOptions.proxyRotation requires browserOptions.stealth:true — only the stealth ' +
        'browser routes through a proxy. Set stealth:true, or drop proxyRotation.'
      );
    }

    // The robots override rides with the browser options so ActionExecutor's
    // gate sees it on the initial load and on every `navigate` action.
    browserOptions.respectRobots = params.respect_robots;

    // Build action chain with form auto-fill if provided
    let actionChain = [...params.actions];

    if (params.formAutoFill) {
      actionChain = this.insertFormAutoFillActions(actionChain, params.formAutoFill);
    }

    // Add capture actions if intermediate states requested
    if (params.captureIntermediateStates) {
      actionChain = this.insertCaptureActions(actionChain);
    }

    // Execute action chain
    const chainResult = await this.actionExecutor.executeActionChain(
      params.url,
      {
        actions: actionChain,
        continueOnError: params.continueOnActionError,
        timeout: browserOptions.timeout || 30000,
        retryChain: params.maxRetries,
        screenshotOnError: params.screenshotOnError,
        stopOnUnusableInitialLoad: true,
        metadata: {
          sessionId: sessionContext.id,
          originalActionCount: params.actions.length,
          formAutoFill: !!params.formAutoFill
        }
      },
      browserOptions
    );

    sessionContext.actionResults = chainResult.results;
    sessionContext.screenshots = chainResult.screenshots || [];

    // ── Recording mode — persist actions after successful execution ─────────
    let savedRecordingPath;
    if (params.record && params.recordingName) {
      const sessionStartTime = sessionContext.startTime;
      const recordedActions = actionChain.map((action, index) => {
        // Use actual result timing if available, otherwise estimate from index
        const result = (chainResult.results || [])[index];
        const tMs = result?.timestamp
          ? result.timestamp - sessionStartTime
          : index * 100; // fallback estimate
        return buildRecordedEntry(action, tMs);
      });

      try {
        savedRecordingPath = await saveRecording(params.recordingName, recordedActions, {
          originalUrl: params.url
        });
        this.log('info', `Recording saved: ${savedRecordingPath}`);
      } catch (err) {
        this.log('warn', `Failed to save recording: ${err.message}`);
      }
    }

    // Process action results
    const actionResults = this.processActionResults(chainResult.results);
    // Every attempt the executor made (retryChain > 0 replays the whole
    // chain), as a summary; `attempt` is the one whose results are reported
    // in actionResults. Each attempt used to carry its own copy of the action
    // results, so the reported attempt's came back twice (R24 4.4).
    const attempts = (chainResult.attempts || [
      { attempt: 1, success: chainResult.success, error: chainResult.error, results: chainResult.results }
    ]).map(({ results = [], ...a }) => {
      // The action that stopped a failed attempt (fix plan 4.11), so a retry
      // that failed the same way says so without its whole results array.
      const failedIndex = a.success ? -1 : results.findLastIndex((r) => !r.success);
      return {
        ...a,
        actionsExecuted: results.length,
        successfulActions: results.filter((r) => r.success).length,
        failedActions: results.filter((r) => !r.success).length,
        ...(failedIndex >= 0 ? {
          failedAction: { index: failedIndex, type: results[failedIndex].type, error: results[failedIndex].error }
        } : {})
      };
    });
    const intermediateStates = params.captureIntermediateStates ?
      await this.extractIntermediateStates(chainResult.capturedStates || [], params) : [];

    // The live page captured by ActionExecutor: after the last action, or
    // where the chain failed. Never a fresh fetch.
    const finalContent = await this.extractFinalContent(params, chainResult);

    // Generate different formats
    const content = this.generateFormats(finalContent, params.formats, {
      actionResults,
      intermediateStates,
      extractionOptions: params.extractionOptions,
      // Which page the content is: "final" after every action, "failure"
      // where the chain stopped, "none" when no page could be read.
      contentCapturedAt: !chainResult.finalHtml ? 'none' : chainResult.success ? 'final' : 'failure'
    });

    const executionTime = Date.now() - sessionContext.startTime;

    // The chain ran; whether the document it ended on is the page is a
    // separate question. A bot wall, an HTTP error page or an error-titled
    // placeholder is named as such (R18, 2026-09-04: tesla.com's Akamai
    // denial completed every action and reported success).
    const verdict = stealthDocumentVerdict({
      url: chainResult?.finalUrl || params.url,
      title: finalContent?.title || finalContent?.metadata?.title || '',
      text: finalContent?.content?.text || '',
      html: chainResult?.finalHtml || '',
      status: chainResult?.navigationStatus ?? null
    }, { allowEmpty: true, fetcher: browserOptions.stealthMode?.enabled ? 'the stealth browser' : 'the browser' });

    // The initial load is not bounded by browserOptions.timeout: stealth
    // challenge handling runs after the navigation (fix plan 4.8).
    const initialMs = chainResult.navigations?.[0]?.ms;
    const navigationTimeout = browserOptions.timeout || 30000;
    if (initialMs > navigationTimeout) {
      warnings.push(
        `The initial load took ${initialMs} ms, over browserOptions.timeout (${navigationTimeout} ms): ` +
        'stealth challenge handling runs after the navigation and is not bounded by that timeout.'
      );
    }

    // The robots gate's own notices (a respect_robots override, a long
    // Crawl-delay), which this tool used to drop (fix plan 4.7).
    for (const warning of chainResult.gateWarnings || []) {
      if (!warnings.includes(warning)) warnings.push(warning);
    }

    // Same-origin frames whose documents are not in the content (fix plan
    // 7.1); cross-origin frames are left out by design and not named.
    const framesLeftOut = chainResult.finalFramesLeftOut || [];
    if (framesLeftOut.length) {
      const named = framesLeftOut.slice(0, 3).map(({ url, reason }) => `${url} (${reason})`);
      warnings.push(
        `${framesLeftOut.length} same-origin frame${framesLeftOut.length === 1 ? ' was' : 's were'} left out of ` +
        'text, markdown and selectors: ' + named.join('; ') + (framesLeftOut.length > 3 ? '; ...' : '')
      );
    }

    const success = chainResult.success && verdict.success;
    // attempts[] agrees with the verdict (fix plan 4.10): a chain that ran
    // every action and ended on a wall did not succeed on that attempt either.
    const lastAttempt = attempts.at(-1);
    if (!success && lastAttempt) {
      lastAttempt.success = false;
      lastAttempt.error = lastAttempt.error || chainResult.error || verdict.error;
      if (verdict.blocked) lastAttempt.blocked = verdict.blocked;
    }
    // continueOnError lets a chain succeed past failed actions; say so where
    // the caller looks first, not only in actionResults (fix plan 1.8).
    const failedIndexes = actionResults.flatMap((r, i) => (r.success ? [] : [i]));
    if (success && failedIndexes.length > 0) {
      const named = failedIndexes.slice(0, 5).map((i) => `actionResults[${i}] ${actionResults[i].type}`);
      warnings.push(
        `${failedIndexes.length} of ${actionResults.length} actions failed and the chain went on: ` +
        named.join(', ') + (failedIndexes.length > 5 ? ', ...' : '')
      );
    }

    return {
      success,
      sessionId: sessionContext.id,
      url: params.url,
      // Where the chain ended: a click, a form submit or a redirect moves the
      // page without a navigate action, and `url` stays the one asked for.
      finalUrl: chainResult.finalUrl || chainResult.navigations?.at(-1)?.finalUrl || params.url,
      executionTime,

      // Include error message if action chain failed
      error: chainResult.error || verdict.error || undefined,
      ...(verdict.blocked ? { blocked: verdict.blocked } : {}),
      ...(verdict.status !== null ? { httpStatus: verdict.status } : {}),
      // The engine the chain actually ran on, and anything to say about how it
      // was chosen (an "auto" that fell back to Chromium says so here).
      engine: browserOptions.stealthMode?.engine || 'chromium',
      ...(warnings.length ? { warnings } : {}),
      // The landing page's consent result; each navigate action's own is on
      // its result. Absent when consent handling is off.
      ...(chainResult.consent ? { consent: chainResult.consent } : {}),
      // Every navigation of the reported attempt — [0] the initial load, then
      // each navigate action and each action that moved the page (`trigger`
      // names its type) — with its status and any wall it reached.
      navigations: chainResult.navigations || [],

      actionResults,
      attempt: chainResult.attempt ?? attempts.length,
      attempts,
      // The chain that was run — the caller's actions plus the fills, waits
      // and submit formAutoFill adds — so it is the denominator of the three
      // counts below; counting only the caller's own read "1 of 11".
      totalActions: actionChain.length,
      successfulActions: actionResults.filter(r => r.success).length,
      failedActions: actionResults.filter(r => !r.success).length,
      actionsExecuted: actionResults.length, // Total executed (for validation)

      content,

      intermediateStates: params.captureIntermediateStates ? intermediateStates : undefined,
      screenshots: sessionContext.screenshots,

      // Form auto-fill flag (for tests/validation)
      formAutoFillApplied: !!params.formAutoFill,

      // Recording fields
      recordingSaved: params.record ? !!savedRecordingPath : undefined,
      recordingPath: savedRecordingPath || undefined,
      replayedFrom: params.replayRecording || undefined,

      metadata: {
        browserOptions: redactProxyCredentials(browserOptions),
        formAutoFillApplied: !!params.formAutoFill,
        intermediateStatesCount: intermediateStates.length,
        screenshotsCount: sessionContext.screenshots.length,
        finalUrl: chainResult?.finalUrl,
        timestamp: Date.now()
      },

      stats: {
        sessionTime: executionTime,
        averageActionTime: actionResults.length > 0 ?
          actionResults.reduce((sum, r) => sum + (r.executionTime || 0), 0) / actionResults.length : 0,
        errorRecoveryCount: actionResults.filter(r => r.recovered).length
      }
    };
  }

  insertFormAutoFillActions(actions, formAutoFill) {
    const fillActions = [];

    if (Array.isArray(formAutoFill.fields)) {
      // Structured shape: { fields: [{selector, value, type, waitAfter}], submitSelector, waitAfterSubmit }
      for (const field of formAutoFill.fields) {
        // Each field type is filled the way that control is: typing into a
        // radio, a checkbox or a <select> "succeeds" and changes nothing, so
        // the form was posted without them and nothing failed (R24). `check`
        // also carries the types nothing can fill ("file"), which it refuses.
        const fill = field.type === 'text'
          ? { type: 'type', text: field.value }
          : field.type === 'select'
            ? { type: 'select', value: field.value }
            : { type: 'check', value: field.value, fieldType: field.type };
        fillActions.push({
          ...fill,
          selector: field.selector,
          description: `Auto-fill field: ${field.selector}`,
          continueOnError: true,
          retries: 1
        });
        if (field.waitAfter) {
          fillActions.push({ type: 'wait', duration: field.waitAfter });
        }
      }
    } else {
      // Backward-compatible flat shape: { selector: value, ... }
      for (const [selector, value] of Object.entries(formAutoFill)) {
        if (selector === 'submitSelector' || selector === 'waitAfterSubmit' || selector === 'fields') {
          continue; // Skip special keys
        }
        fillActions.push({
          type: 'type',
          selector,
          text: value,
          description: `Auto-fill field: ${selector}`,
          continueOnError: true,
          retries: 1
        });
      }
    }

    // Add submit action if specified
    if (formAutoFill.submitSelector) {
      fillActions.push({
        type: 'click',
        selector: formAutoFill.submitSelector,
        description: 'Auto-submit form',
        continueOnError: false,
        retries: 2
      });

      // Add wait after submit if specified
      const waitTime = parseInt(formAutoFill.waitAfterSubmit) || 2000;
      fillActions.push({
        type: 'wait',
        duration: waitTime,
        description: 'Wait after form submission'
      });
    }

    // After the leading waits and before the first other action. Starting at
    // 0 put the fill first in a chain of waits only, so it ran before the
    // wait for the form it fills (fix plan 5.8).
    let insertIndex = actions.length;
    for (let i = 0; i < actions.length; i++) {
      if (actions[i].type !== 'wait') {
        insertIndex = i;
        break;
      }
    }

    return [
      ...actions.slice(0, insertIndex),
      ...fillActions,
      ...actions.slice(insertIndex)
    ];
  }

  insertCaptureActions(actions) {
    // Mark actions for native capture (page.content()/page.url() in
    // ActionExecutor) instead of injecting synthetic executeJavaScript
    // actions — avoids depending on ALLOW_JAVASCRIPT_EXECUTION (off by
    // default) and keeps action/failure counts matching the user's own
    // actions rather than being inflated by injected steps. Every action is
    // marked: capturing only after click/type/press returned 3 states for a
    // 9-action chain against a flag documented as "after each action" (R24).
    return actions.map(action => ({ ...action, captureAfter: true }));
  }

  processActionResults(rawResults) {
    return rawResults.map(result => ({
      id: result.id,
      type: result.type,
      success: result.success,
      description: result.description,
      executionTime: result.executionTime,
      timestamp: result.timestamp,
      error: result.error,
      result: result.result,
      recovered: result.recovered,
      recoveryStrategy: result.recoveryStrategy,
      // click/press/select/check/type: whether the action loaded a document.
      navigated: result.navigated,
      // click/press/select/check: ms waited for the host's Crawl-delay first.
      pacedMs: result.pacedMs,
      // JavaScript dialogs the action raised, and how each was answered.
      dialogs: result.dialogs,
      jsResult: result.type === 'executeJavaScript' && result.result ? result.result.result : undefined
    }));
  }

  async extractIntermediateStates(capturedStates, params) {
    const states = [];

    for (const stateData of capturedStates) {
      try {
        // Same-origin frames placed in the page (fix plan 7.1).
        const frames = stateData.frames || [];
        const $ = spliceFrames(stateData.html, frames, { tagControls: true });
        // Never rendered as text — the same strip the batch worker does (R15).
        $('script, style, noscript, template, noframes').remove();

        const state = {
          capturePoint: stateData.afterActionIndex + 1,
          url: stateData.url,
          title: pageTitle($),
          timestamp: stateData.timestamp,
          content: {}
        };

        if (params.formats.includes('text')) {
          // The rendered text (hidden nodes left out), else the HTML flattened.
          state.content.text = framesText(stateData.text, frames) ?? bodyFlatText($);
        }

        if (params.formats.includes('html')) {
          state.content.html = stateData.html;
        }

        if (params.formats.includes('json')) {
          state.content.json = {
            title: state.title,
            headings: this.extractHeadings($),
            ...(params.extractionOptions?.includeLinks !== false ? { links: this.extractLinks($) } : {})
          };
        }

        if (params.extractionOptions?.selectors) {
          state.content.extracted = this.extractWithSelectors($, params.extractionOptions.selectors, stateData.formValues, frames);
        }

        states.push(state);
      } catch (error) {
        this.log('warn', `Failed to process intermediate state: ${error.message}`);
      }
    }

    return states;
  }

  async extractFinalContent(params, chainResult = null) {
    try {
      // extractContent's own option names (fix plan 5.2): includeLinks,
      // includeImages and customSelectors were passed here and dropped by its
      // schema. Markdown is built below from Readability's article HTML, so
      // links can be made absolute and images and links left out on request.
      const wantMarkdown = params.formats?.includes('markdown');
      const options = {
        extractMetadata: params.extractionOptions?.includeMetadata !== false,
        ...(wantMarkdown ? { includeCleanedHTML: true } : {})
      };

      // The live page the chain ended on: after its last action, or where it
      // failed (fix plan 4.1). With no page captured there is nothing to
      // report, and re-fetching the start URL over plain HTTP would pass off
      // the pre-action page as the result, so no network call is made.
      if (!chainResult?.finalHtml) {
        return { success: false, content: {}, metadata: {} };
      }
      // Same-origin and about:blank frame documents, placed in a reading copy
      // of the page for Readability, markdown and selectors (fix plan 7.1);
      // the html format stays the main document.
      const frames = chainResult.finalFrames || [];
      const readingHtml = framesHtml(chainResult.finalHtml, frames);
      const extractResult = await this.extractContentTool.execute({
        url: chainResult.finalUrl || params.url,
        html: readingHtml,
        options
      });

      // extractContent never honoured customSelectors, so extractionOptions.
      // selectors only ever surfaced inside captureIntermediateStates. Run them
      // over the post-action DOM here, the one place every caller reads. The
      // readable-vs-body text choice below runs for every format: json alone
      // carries the text too, and on a list page it returned one Readability
      // card out of twenty (live test 2026-12-21).
      if (chainResult?.finalHtml) {
        const $ = spliceFrames(chainResult.finalHtml, frames, { tagControls: true });
        // Never rendered as text — the same strip the batch worker does (R15).
        $('script, style, noscript, template, noframes').remove();
        extractResult.content = extractResult.content || {};
        if (params.extractionOptions?.selectors) {
          extractResult.content.extracted = this.extractWithSelectors($, params.extractionOptions.selectors, chainResult.finalFormValues, frames);
        }
        // Readability picks a "main" block and drops form controls; on a small
        // post-action page (a demo form, a results panel) that leaves the
        // footer alone, or a page minus the very buttons the actions produced.
        // A short readable result means it found nothing substantial, so hand
        // back the whole (equally short) body text instead. So does a page
        // whose Readability article was not its main content (a landing or
        // list page): the whole page, as browser_session read returns it,
        // rather than the boilerplate-removal guess — that read kept all 10
        // of quotes.toscrape.com's quotes where this text lost 3 (2026-10-20).
        const readable = extractResult.content.text || '';
        // The rendered text, as the page showed it: a hidden "Loading..." is
        // not in it (fix plan 5.1). The flattened HTML when it could not be read.
        // Each frame's text follows under a [frame: url] line.
        const bodyText = framesText(chainResult.finalText, frames) ?? bodyFlatText($);
        const notMainContent = extractResult.extractionMethod && extractResult.extractionMethod !== 'readability';
        if ((readable.length < 300 || notMainContent) && bodyText.length > readable.length) {
          extractResult.content.text = bodyText;
          extractResult.content.textSource = 'body';
        }
      }

      // Markdown from the same source as the text: Readability's article
      // when it was the main content, otherwise the whole post-action page.
      // extractContent hands back text alone when Readability finds no
      // article, and support.southwest.com's JS-shell help centre came back
      // as the "Content not available" placeholder, reported as success (R20,
      // 2026-09-07).
      if (chainResult?.finalHtml) {
        extractResult.content = extractResult.content || {};
        const { cleanedHTML } = extractResult.content;
        delete extractResult.content.cleanedHTML;
        if (wantMarkdown) {
          const fromArticle = cleanedHTML && extractResult.extractionMethod === 'readability' &&
            extractResult.content.textSource !== 'body';
          const markdown = this.pageMarkdown(fromArticle ? cleanedHTML : readingHtml,
            chainResult.finalUrl || params.url, params.extractionOptions);
          if (markdown) {
            extractResult.content.markdown = markdown;
            if (!fromArticle) extractResult.content.markdownSource = 'body';
          }
        }
        if (params.formats?.includes('html') && !extractResult.content.html) {
          extractResult.content.html = chainResult.finalHtml;
        }
      }

      return extractResult;
    } catch (error) {
      this.log('warn', `Final content extraction failed: ${error.message}`);
      return {
        success: false,
        error: error.message,
        content: {},
        metadata: {}
      };
    }
  }

  /**
   * Markdown of a captured page or article: links and image sources made
   * absolute against the page URL, images dropped when `includeImages` is
   * false and links unwrapped to their text when `includeLinks` is false.
   * @param {string} html
   * @param {string} pageUrl
   * @param {{ includeImages?: boolean, includeLinks?: boolean }} [extractionOptions]
   * @returns {string}
   */
  pageMarkdown(html, pageUrl, extractionOptions = {}) {
    const $ = load(html);
    absoluteUrls($, pageUrl);
    if (extractionOptions.includeImages === false) $('img, picture').remove();
    if (extractionOptions.includeLinks === false) {
      $('a').each((_, el) => { $(el).replaceWith($(el).contents()); });
    }
    return htmlToMarkdown($.html());
  }

  generateFormats(finalContent, formats, additionalData) {
    const content = {};

    if (formats.includes('json')) {
      // One shape (fix plan 5.5, OD3): each value once. `extracted` lives here
      // only (it was also inside finalContent), and finalContent carries the
      // text alone, never the markdown or html the other formats return; with
      // selectors the extraction is the answer, and the text is left out.
      const page = finalContent.content || {};
      const options = additionalData.extractionOptions || {};
      content.json = {
        title: finalContent.title ?? null,
        ...(options.selectors && page.extracted ? { extracted: page.extracted } : {}),
        ...(options.includeMetadata !== false ? { metadata: finalContent.metadata || {} } : {}),
        contentCapturedAt: additionalData.contentCapturedAt,
        actionSummary: {
          totalActions: additionalData.actionResults.length,
          successfulActions: additionalData.actionResults.filter(r => r.success).length,
          failedActions: additionalData.actionResults.filter(r => !r.success).length,
          actions: additionalData.actionResults.map(r => ({
            type: r.type,
            success: r.success,
            description: r.description,
            executionTime: r.executionTime
          }))
        },
        ...(options.selectors ? {} : {
          finalContent: { text: page.text || '', textSource: page.textSource || 'main' }
        })
      };
    }

    if (formats.includes('html')) {
      content.html = finalContent.content?.html || '';
    }

    if (formats.includes('text')) {
      content.text = finalContent.content?.text || '';
    }

    if (formats.includes('markdown')) {
      content.markdown = finalContent.content?.markdown || 'Content not available in markdown format';
    }

    return content;
  }

  extractHeadings($) {
    const headings = [];
    $('h1, h2, h3, h4, h5, h6').each((_, el) => {
      headings.push({
        level: parseInt(el.name.substring(1)),
        text: $(el).text().trim(),
        id: $(el).attr('id') || null
      });
    });
    return headings;
  }

  extractLinks($) {
    const links = [];
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      const text = $(el).text().trim();
      
      if (href && text) {
        links.push({
          href,
          text,
          title: $(el).attr('title') || null
        });
      }
    });
    return links;
  }

  /**
   * Run `extractionOptions.selectors` over a captured page. A selector may end
   * in `@attr` to read that attribute instead of the text, as in
   * scrape_structured; `{selector, multiple: true}` always gives an array
   * (`[]` for no match), where a bare selector gives null, one value or an
   * array by how many elements matched. `@value` on an input, textarea or select reads what the
   * control holds now — typed or selected — from `formValues` (captured from
   * the live page, in document order); every other `@attr` reads the
   * attribute as the page's HTML has it. Checkbox, radio and option state
   * from `formValues` is written onto this copy first, so `:checked`,
   * `[checked]` and `option:checked` reflect what the actions did; the live
   * page is never touched. A frame's controls (fix plan 7.1) carry
   * `data-cf-v="k:i"` from spliceFrames and map to `frames[k - 1].formValues`
   * by that position; the main document's controls carry none and map by
   * position as before.
   */
  extractWithSelectors($, selectors, formValues = [], frames = []) {
    const extracted = {};
    const controls = $('input, textarea, select').not('[data-cf-v]').toArray();
    syncFormState($, controls, formValues);
    frames.forEach((frame, k) => {
      syncFormState($, $(`[data-cf-v^="${k + 1}:"]`).toArray(), frame.formValues);
    });

    const liveValue = (el) => {
      const tag = $(el).attr('data-cf-v');
      if (!tag) return formValues[controls.indexOf(el)];
      const [k, i] = tag.split(':').map(Number);
      return frames[k - 1]?.formValues?.[i];
    };
    const read = (el, attribute) => {
      if (!attribute) return elementText($, el);
      if (attribute === 'value') {
        const live = liveValue(el);
        if (live?.tag === el.name) return live.value;
      }
      return $(el).attr(attribute) ?? null;
    };

    for (const [key, field] of Object.entries(selectors)) {
      const { raw, selector, attribute, multiple } = parseFieldSpec(field);
      try {
        const elements = $(selector);
        
        // elementText keeps table structure (one line per row, cells joined
        // by " | "); cheerio's .text() ran CoinMarketCap's history table into
        // "DateOpen*HighLowClose**…" (2026-09-04).
        if (multiple) {
          extracted[key] = elements.toArray().map((el) => read(el, attribute));
        } else if (elements.length === 0) {
          extracted[key] = null;
        } else if (elements.length === 1) {
          extracted[key] = read(elements.get(0), attribute);
        } else {
          // Not .map().get(), which drops the nulls an absent attribute gives.
          extracted[key] = elements.toArray().map((el) => read(el, attribute));
        }
      } catch (error) {
        extracted[key] = { error: `Invalid selector: ${raw}` };
      }
    }

    return extracted;
  }

  generateSessionId() {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  updateAverageSessionTime(sessionTime) {
    const currentAverage = this.stats.averageSessionTime;
    const completedSessions = this.stats.successfulSessions + this.stats.failedSessions;
    
    if (completedSessions === 1) {
      this.stats.averageSessionTime = sessionTime;
    } else {
      this.stats.averageSessionTime = 
        ((currentAverage * (completedSessions - 1)) + sessionTime) / completedSessions;
    }
  }

  updateAverageActionsPerSession(actionCount) {
    const currentAverage = this.stats.averageActionsPerSession;
    const totalSessions = this.stats.totalSessions;
    
    if (totalSessions === 1) {
      this.stats.averageActionsPerSession = actionCount;
    } else {
      this.stats.averageActionsPerSession = 
        ((currentAverage * (totalSessions - 1)) + actionCount) / totalSessions;
    }
  }

  updateStats() {
    this.stats.lastUpdated = Date.now();
  }

  log(level, message) {
    if (this.enableLogging) {
      console.error(`[ScrapeWithActionsTool:${level.toUpperCase()}] ${message}`);
    }
  }

  getStats() {
    return {
      ...this.stats,
      activeSessions: this.activeSessions.size,
      cachedResults: this.sessionResults.size,
      actionExecutorStats: this.actionExecutor ? this.actionExecutor.getStats() : null
    };
  }

  async destroy() {
    this.activeSessions.clear();
    this.sessionResults.clear();

    if (this.actionExecutor) {
      await this.actionExecutor.destroy();
    }

    this.removeAllListeners();
    this.emit('destroyed');
  }
}

export default ScrapeWithActionsTool;
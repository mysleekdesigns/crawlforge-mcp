/**
 * unifiedScrape — single-fetch, multi-format scraping tool.
 *
 * One call, one fetch.  formats[] drives what is returned.
 * Mirrors the output shape of ScrapeWithActionsTool.generateFormats():
 *   content.html, content.rawHtml, content.text, content.markdown,
 *   content.links, content.metadata, content.screenshots, content.json
 * plus the query-scoped formats (Phase 1): content.highlights for
 * {type:"highlights"} and content.answer for {type:"question"}, both built
 * from the markdown this same call produces, verbatim with offsets into it.
 *
 * onlyMainContent maps to Readability boilerplate removal (same as extractContent).
 * Partial success: per-format warnings[] never fail the whole call.
 */

import { z } from 'zod';
import { load } from 'cheerio';
import { segmentUnits, rankUnits } from 'crawlforge-extractors';
import { stealthDocumentVerdict as documentVerdict } from '../../utils/stealthVerdict.js';
import {
  SCRAPE_STRING_FORMATS, JsonFormatSchema, HighlightsFormatSchema, QuestionFormatSchema, FormatSchema,
  oneOfEachQueryFormat, ONE_OF_EACH_QUERY_FORMAT_MESSAGE,
  scrapeFormatSurcharge
} from './formats.js';
import { SCRAPE_ESCALATION_SHAPE, SCRAPE_ESCALATION_CREDITS, aBrowserMightPass } from './escalation.js';
import { suggestUrls } from './_suggestedUrls.js';
import { toPublicUnit, parseChosenIndexes, groundingCheck, headingUnits, NOT_IN_EVIDENCE } from './_highlights.js';
import { setActualCost } from '../../server/requestContext.js';
import { fenceUntrusted } from '../../utils/untrustedContent.js';
import { fetchAndParse } from '../extract/_fetchAndParse.js';
import { fetchErrorMessage } from '../../utils/fetchError.js';
import { extractMainContent, isThinMainContent, keepPageHeading, MAX_READABILITY_ELEMENTS } from './_mainContent.js';
import { htmlToMarkdown } from '../../utils/htmlToMarkdown.js';
import { stripHiddenFromDom } from '../../utils/hiddenContent.js';
import { extractBlockText } from '../basic/extractText.js';
import { pageTitle } from '../../utils/pageTitle.js';
import { MAX_AGE_PARAM } from '../../utils/maxAgeParam.js';
import { noteHostBlocked, clearHostBlocked, getHostBlock } from '../../utils/hostRateLimiter.js';

// ── Schema ────────────────────────────────────────────────────────────────────

export { SCRAPE_STRING_FORMATS, JsonFormatSchema, HighlightsFormatSchema, QuestionFormatSchema, FormatSchema };
export { SCRAPE_ESCALATION_SHAPE, SCRAPE_ESCALATION_CREDITS };

/** scrape's base price, as AuthManager's table spells it. */
const SCRAPE_BASE_CREDITS = 2;

// Above this, a markdown result is the whole page in the context window;
// the warning names the format that returns only the matching units (1.4).
const OVERSIZED_MARKDOWN_CHARS = 40000;
// How many extractive units a question's answer rests on.
const QUESTION_EVIDENCE_UNITS = 5;
// How long the json format waits for its model before failing with an error
// that says so; MCP clients commonly give a whole call 60 s.
export const JSON_TIMEOUT_MS = 60000;

const isQueryFormat = (fmt) => Boolean(fmt) && typeof fmt === 'object' && (fmt.type === 'highlights' || fmt.type === 'question');

// ── Question evidence support (R25 1.4) ──────────────────────────────────────
// A ranked unit is not support for an answer by being ranked: before
// crawlforge-extractors 1.18.0 the ranker scored link URLs, and Wikipedia's
// reference list answered "Who created Python…?" with citation titles — as
// grounded:true. These checks read only the units this call returns, so they
// hold with any extractors version.
const EVIDENCE_LINK = /(!?)\[((?:\\.|[^[\]\\])*)\]\((?:\\.|[^()\\\s]|\([^()\s]*\))*(?:\s+"(?:\\.|[^"\\])*")?\)/g;
const REFERENCE_HEADING = /^(?:(?:references?|notes?|citations?|sources?|footnotes?|bibliography|works cited)(?:\s*(?:,|&|and)\s*|\s*$))+$/i;
// Words any question shares with any page; they show no unit answers it.
const QUESTION_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into', 'about',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'has', 'have', 'had', 'can', 'could',
  'will', 'would', 'should', 'may', 'might', 'it', 'its', 'this', 'that', 'these', 'those', 'there', 'their', 'they',
  'he', 'she', 'his', 'her', 'i', 'you', 'we', 'my', 'your', 'our', 'me', 'us', 'them', 'any', 'some', 'not', 'no',
  'who', 'whom', 'whose', 'what', 'which', 'when', 'where', 'why', 'how', 'many', 'much'
]);
// crawlforge-extractors' word runs: a CJK run and any other run never merge.
const CJK_CHAR = '[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}]';
const QUESTION_TOKEN = new RegExp(`(?:(?=${CJK_CHAR})[\\p{L}\\p{N}])+|(?:(?!${CJK_CHAR})[\\p{L}\\p{N}\\p{M}])+`, 'gu');
const CJK_RUN = new RegExp(`^${CJK_CHAR}`, 'u');

/** A unit's text as a reader sees it: link labels without URLs, no citation markers. */
function visibleEvidenceText(text) {
  let out = String(text ?? '');
  for (let pass = 0; pass < 2 && out.includes(']('); pass++) {
    out = out.replace(EVIDENCE_LINK, (match, _bang, label) => (/\]\(#cite_(?:note|ref)/.test(match) ? ' ' : label));
  }
  return out.toLowerCase();
}

/** An entry of a references-type list: under such a heading, or carrying a Wikipedia back-link. */
function isReferenceUnit(unit) {
  if (/\]\(#cite_ref/.test(String(unit.text ?? ''))) return true;
  return typeof unit.heading === 'string' && REFERENCE_HEADING.test(unit.heading.trim());
}

/**
 * The question's content terms, stemmed lightly ("released" → "releas") so a
 * substring test finds their inflections; a CJK run becomes bigrams.
 */
function questionTerms(question) {
  const terms = new Set();
  for (const [run] of String(question ?? '').toLowerCase().matchAll(QUESTION_TOKEN)) {
    if (CJK_RUN.test(run)) {
      const chars = Array.from(run);
      if (chars.length === 1) terms.add(run);
      for (let i = 0; i + 1 < chars.length; i++) terms.add(chars[i] + chars[i + 1]);
    } else if (!QUESTION_STOPWORDS.has(run)) {
      terms.add(run.length > 4 ? run.replace(/(?:ing|ed|es|s)$/, '').replace(/(.{4,})e$/, '$1') : run);
    }
  }
  return [...terms];
}

/**
 * Whether the ranked evidence can ground an answer: some unit outside a
 * reference list whose visible text (or heading) holds a content term of the
 * question. Returns the reason when it cannot.
 * @param {Array<{ text: string, heading?: string | null }>} evidence
 * @param {string} question
 * @returns {{ supported: boolean, reason?: string }}
 */
export function evidenceSupport(evidence, question) {
  if (evidence.length === 0) return { supported: false };
  const body = evidence.filter((unit) => !isReferenceUnit(unit));
  if (body.length === 0) {
    return { supported: false, reason: 'every evidence unit is a reference-list entry (References, Notes, Citations or Sources)' };
  }
  const terms = questionTerms(question);
  if (terms.length === 0) return { supported: true };
  const holds = body.some((unit) => {
    const visible = `${visibleEvidenceText(unit.text)}\n${visibleEvidenceText(unit.heading)}`;
    return terms.some((term) => visible.includes(term));
  });
  return holds
    ? { supported: true }
    : { supported: false, reason: 'no evidence unit outside a reference list contains a term of the question in its visible text' };
}

// The six public fields in tools/list order, each carrying the description
// the client sees. server.js spreads this with COMPLIANCE_PARAMS instead of
// keeping its own copy (Phase 0, 0.3).
export const SCRAPE_INPUT_SHAPE = {
  url: z.string().url().describe('The URL to scrape'),
  formats: z.array(FormatSchema).min(1)
    .refine(oneOfEachQueryFormat, ONE_OF_EACH_QUERY_FORMAT_MESSAGE)
    .optional().default(['markdown']).describe('Formats to return (default: ["markdown"]); at most one highlights and one question format per call'),
  onlyMainContent: z.boolean().optional().default(true).describe('Strip boilerplate via Readability (default: true)'),
  // Pass-through to fetchAndParse
  timeoutMs: z.number().min(1000).max(60000).optional().default(15000).describe('Fetch timeout in ms'),
  // Optional, additive: only consulted when 'branding' / 'screenshot' is requested.
  brandingOptions: z.object({
    fetchLinkedCss: z.boolean().optional().default(true).describe('Fetch linked stylesheets for richer color/font extraction'),
    maxStylesheets: z.number().min(0).max(20).optional().default(10).describe('Max linked stylesheets to fetch'),
    computeStyles: z.boolean().optional().default(true).describe('Render the page and read computed styles for colour roles, buttons and type (default: true; false keeps branding to the HTML and CSS)'),
    rawVariables: z.boolean().optional().default(false).describe('Also return every CSS custom property as found, under cssVariables (large on design-system sites)'),
    dtcg: z.boolean().optional().default(false).describe('Also return the tokens as W3C Design Tokens (DTCG 2025.10) JSON, under dtcg')
  }).optional().describe('Options for the "branding" format'),
  screenshotOptions: z.object({
    fullPage: z.boolean().optional().default(false).describe('Capture the full scrollable page'),
    format: z.enum(['png', 'jpeg']).optional().default('png'),
    quality: z.number().min(0).max(100).optional().describe('JPEG quality (jpeg only)')
  }).optional().describe('Options for the "screenshot" format'),
  // Opt-in second stage (Phase 3): the plain fetch still runs first.
  ...SCRAPE_ESCALATION_SHAPE
};

export const UnifiedScrapeSchema = z.object({
  ...SCRAPE_INPUT_SHAPE,
  // Remove content a browser would not paint (screen-reader-only labels,
  // state-gated theme badges) before deriving any format. "linked" also fetches
  // the page's stylesheets, which is what resolves class-driven display:none;
  // "inline" uses only the document's own <style> blocks and costs no requests.
  resolveHiddenContent: z.enum(['linked', 'inline', 'off']).optional().default('linked'),
  // Compliance overrides, per request: identify as yourself for a target you
  // have your own agreement with, and take responsibility for ignoring robots.
  user_agent: z.string().optional(),
  respect_robots: z.boolean().optional(),
  ...MAX_AGE_PARAM
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Extract links from a loaded cheerio $ and the page URL.
 * @param {import('cheerio').CheerioAPI} $
 * @param {string} pageUrl - final URL of the fetched page (used for origin comparison)
 * @param {string} [docBaseUrl] - resolution base for relative hrefs; defaults to pageUrl.
 *   Pass the resolved <base href> here when the document declares one.
 */
function extractLinksFromDom($, pageUrl, docBaseUrl) {
  const links = [];
  const seen = new Set();
  let pageOrigin = '';
  try { pageOrigin = new URL(pageUrl).origin; } catch { /* ignore */ }
  const resolveBase = docBaseUrl || pageUrl;

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    const text = $(el).text().trim();
    if (!href) return;
    if (href.startsWith('#')) return;
    try {
      const resolved = new URL(href, resolveBase);
      if (['javascript:', 'data:', 'vbscript:'].includes(resolved.protocol)) return;
      const absoluteUrl = resolved.toString();
      const isExternal = new URL(absoluteUrl).origin !== pageOrigin;
      if (!seen.has(absoluteUrl)) {
        seen.add(absoluteUrl);
        links.push({ href: absoluteUrl, text, is_external: isExternal, original_href: href });
      }
    } catch { /* skip invalid */ }
  });

  return {
    links,
    total_count: links.length,
    internal_count: links.filter(l => !l.is_external).length,
    external_count: links.filter(l => l.is_external).length
  };
}

/**
 * Extract metadata from a loaded cheerio $.
 */
function extractMetadataFromDom($, pageUrl) {
  // JSON-LD
  const jsonLd = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try { const raw = $(el).html(); if (raw) jsonLd.push(JSON.parse(raw)); } catch { /* skip */ }
  });

  // Microdata
  const microdata = [];
  $('[itemscope]').each((_, el) => {
    const $el = $(el);
    const item = { type: $el.attr('itemtype') || null, properties: {} };
    $el.find('[itemprop]').each((_, prop) => {
      const $prop = $(prop);
      const name = $prop.attr('itemprop');
      if (!name) return;
      const tag = ($prop.get(0).tagName || '').toLowerCase();
      let value;
      if (tag === 'meta') value = $prop.attr('content');
      else if (tag === 'a' || tag === 'link') value = $prop.attr('href');
      else if (tag === 'img') value = $prop.attr('src');
      else if (tag === 'time') value = $prop.attr('datetime') || $prop.text().trim();
      else value = $prop.text().trim();
      if (value) {
        if (!item.properties[name]) item.properties[name] = [];
        item.properties[name].push(value);
      }
    });
    microdata.push(item);
  });

  // The document's own <title> wins: a site-wide og:title placed ahead of the
  // page's one made every Caddy docs page "Caddy - The Ultimate Server with
  // Automatic HTTPS" (R24). og:title stays under og_tags.title.
  const title =
    pageTitle($) ||
    $('meta[property="og:title"]').attr('content') ||
    $('h1').first().text().trim() || '';

  const ogTags = {};
  $('meta[property^="og:"]').each((_, el) => {
    const property = $(el).attr('property');
    const content = $(el).attr('content');
    if (property && content) ogTags[property.replace('og:', '')] = content;
  });

  const twitterTags = {};
  $('meta[name^="twitter:"]').each((_, el) => {
    const name = $(el).attr('name');
    const content = $(el).attr('content');
    if (name && content) twitterTags[name.replace('twitter:', '')] = content;
  });

  return {
    title,
    description: $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '',
    keywords: ($('meta[name="keywords"]').attr('content') || '').split(',').map(k => k.trim()).filter(Boolean),
    canonical_url: $('link[rel="canonical"]').attr('href') || '',
    author: $('meta[name="author"]').attr('content') || '',
    robots: $('meta[name="robots"]').attr('content') || '',
    viewport: $('meta[name="viewport"]').attr('content') || '',
    og_tags: ogTags,
    twitter_tags: twitterTags,
    json_ld: jsonLd,
    microdata,
    url: pageUrl
  };
}

// ── Tool class ────────────────────────────────────────────────────────────────

export class UnifiedScrapeTool {
  constructor(options = {}) {
    this._extractWithLlm = null;
    this._extractWithLlmConfig = options.llmConfig || {};
    // Optional shared ActionExecutor (injected from server.js so we reuse the
    // existing browser pool rather than spinning up a second one).
    this._actionExecutor = options.actionExecutor || null;
    // Optional escalation stage (Phase 3), injected from server.js the same
    // way. The tool module must never import StealthBrowserManager itself:
    // that would pull a browser dependency into every unit test that loads
    // `scrape`. Signature:
    //   ({ url, engine, respectRobots }) =>
    //     { html, url, title, text, status, engine, warnings? }
    // The injected function owns the compliance gate (robots + blocklist) and
    // the engine-name mapping, exactly as the stealth_mode tool does.
    this._escalateScrape = options.escalateScrape || null;
    // Overridable so a test need not wait out the real bound.
    this._jsonTimeoutMs = options.jsonTimeoutMs ?? JSON_TIMEOUT_MS;
    this._mcpServer = null;
  }

  /** Wire the MCP server so the mode:"model" step can fall back to client sampling. */
  setMcpServer(mcpServer) {
    this._mcpServer = mcpServer;
  }

  /**
   * One completion through the SamplingClient chain (Ollama → server keys →
   * MCP sampling); throws when no route exists. Page text must already be
   * fenced by the caller.
   */
  async _complete(prompt, options) {
    const { SamplingClient } = await import('../../core/SamplingClient.js');
    return new SamplingClient({ mcpServer: this._mcpServer }).complete(prompt, options);
  }

  /**
   * mode:"model" for highlights: the model picks which of the extractive
   * candidates to keep; it never writes text. Returns the chosen units in
   * extractive order, or the extractive top `limit` when the reply does not
   * name any candidate.
   */
  async _chooseHighlights(candidates, query, limit, warnings) {
    const listing = candidates.map((unit, index) => `[${index}] ${unit.text}`).join('\n');
    const { text } = await this._complete(
      `${fenceUntrusted(listing, 'numbered page excerpts')}\nQuery: ${query}\n` +
      `Reply with the numbers of the ${limit} excerpts most relevant to the query.`,
      {
        maxTokens: Math.max(64, limit * 4),
        systemPrompt: 'You choose which numbered excerpts from a web page answer a query. ' +
          'Reply with the numbers only, comma-separated, most relevant first. Do not write anything else.'
      }
    );
    const chosen = parseChosenIndexes(text, candidates.length, limit);
    if (chosen.length === 0) {
      warnings.push('highlights: the model named no candidate; the extractive order is returned');
      return candidates.slice(0, limit);
    }
    return chosen.sort((a, b) => a - b).map((index) => candidates[index]);
  }

  /** mode:"model" for question: an answer written from the fenced evidence alone. */
  async _answerQuestion(evidence, question) {
    const { text } = await this._complete(
      `${fenceUntrusted(evidence.map((unit) => unit.text).join('\n'), 'page evidence')}\nQuestion: ${question}\n` +
      `Answer from the evidence only; if the evidence does not say, reply ${NOT_IN_EVIDENCE}. Reply with the answer only.`,
      {
        maxTokens: 256,
        systemPrompt: 'You answer a question from evidence quoted from a web page. Use only the evidence. ' +
          `If the evidence does not contain the answer, reply exactly ${NOT_IN_EVIDENCE} and nothing else. Reply with the answer only, no preamble.`
      }
    );
    // A model may wrap the sentinel in punctuation or quotes.
    const answer = text.trim();
    return answer.replace(/[^A-Z_]/g, '') === NOT_IN_EVIDENCE ? NOT_IN_EVIDENCE : answer;
  }

  /** Lazy-load ExtractWithLlm to avoid pulling in heavy deps unless needed. */
  async _getExtractWithLlm() {
    if (!this._extractWithLlm) {
      const { ExtractWithLlm } = await import('../extract/extractWithLlm.js');
      this._extractWithLlm = new ExtractWithLlm(this._extractWithLlmConfig);
    }
    return this._extractWithLlm;
  }

  /** Lazy-load an ActionExecutor only when a screenshot or computed branding is requested. */
  async _getActionExecutor() {
    if (!this._actionExecutor) {
      const { default: ActionExecutor } = await import('../../core/ActionExecutor.js');
      this._actionExecutor = new ActionExecutor({ enableLogging: false });
    }
    return this._actionExecutor;
  }

  /**
   * One browser render of `url`: the screenshot action when `screenshot` is
   * set, and branding's computed-style probe when `probe` is.
   */
  async _render(url, { screenshot, probe }) {
    const exec = await this._getActionExecutor();
    const pageProbe = probe ? (await import('./_brandingComputed.js')).brandingProbe : undefined;
    return exec.executeActionChain(
      url,
      {
        actions: screenshot ? [{
          type: 'screenshot',
          fullPage: screenshot.fullPage ?? false,
          format: screenshot.format ?? 'png',
          ...(screenshot.quality != null ? { quality: screenshot.quality } : {})
        }] : []
      },
      { headless: true, timeout: 30000, ...(pageProbe ? { pageProbe } : {}) }
    );
  }

  /**
   * Execute a unified scrape.
   * @param {object} params - UnifiedScrapeSchema-compatible input
   * @returns {Promise<object>}
   */
  async execute(params) {
    const validated = UnifiedScrapeSchema.parse(params);
    const { url, formats, onlyMainContent, timeoutMs, brandingOptions, screenshotOptions, resolveHiddenContent } = validated;

    // The gate's warnings (e.g. a respect_robots override) travel with the
    // per-format ones, so the caller sees the decision in the response.
    const warnings = [];
    // Whether a model completed for a mode:"model" format, and whether the
    // stealth stage ran; the surcharge for each is charged only then.
    let modelUsed = false;
    let escalationRan = false;
    let stealthEngine = null;

    // One charge computation for every return path (3.2). The projection is
    // the ceiling a caller saw before the call, so each stage that did not
    // run only ever lowers the bill (G4): the model surcharge when nothing
    // completed, the escalation surcharge when the plain fetch sufficed.
    const surcharge = scrapeFormatSurcharge(formats);
    const reportCost = () => setActualCost(
      SCRAPE_BASE_CREDITS +
      surcharge.query +
      (modelUsed ? surcharge.model : 0) +
      (escalationRan ? SCRAPE_ESCALATION_CREDITS : 0)
    );

    // Opt-in second stage (Phase 3): the plain fetch runs first and the
    // stealth browser only follows a blocked verdict.
    const escalate = validated.escalate === true;
    // 3.3: a host that walled us within the last 24 hours (0.6's memory) has
    // a doomed plain fetch ahead of it. Read ONLY when escalating — an
    // ordinary scrape must behave exactly as it did before.
    const remembered = escalate ? getHostBlock(url) : null;

    // Single fetch
    let html, $, fetchWarnings, status, title, verdict;
    let finalUrl = url;
    if (remembered) {
      warnings.push(
        `escalate: ${remembered.vendor || 'a bot wall'} walled this host within the last 24 hours; the plain fetch was skipped and the stealth browser ran first`
      );
    } else {
      try {
        ({ html, $, finalUrl, warnings: fetchWarnings, status } = await fetchAndParse(url, {
          timeoutMs,
          userAgent: validated.user_agent,
          respectRobots: validated.respect_robots,
          maxAge: validated.maxAge,
          tool: 'scrape',
          stripTags: [], // we handle boilerplate ourselves
          // A real wall reaches a plain fetch as a 403 with the challenge in
          // the body; the verdict below needs that body and the status.
          errorDocuments: true
        }));
      } catch (err) {
        throw new Error(`scrape: fetch failed for ${url}: ${fetchErrorMessage(err, url)}`);
      }
      warnings.push(...fetchWarnings);

      // A bot wall, an HTTP error page, an empty shell or an error placeholder
      // arrives with a title and prose of its own; reported as a successful
      // scrape it hid the block for three rounds (producthunt.com, R10 Q1 →
      // R15). The stealth path has named these since 5.6.2; this path never
      // looked, and threw away every non-2xx body before it could (Phase 0,
      // 0.1). Scripts stay in $ for the rawHtml and metadata formats,
      // so the text is measured on a copy without them — the vendor tables
      // count the characters a reader would see, as the browser path does.
      // Nothing below runs on a failed verdict: a screenshot would launch a
      // browser on the wall and branding would fetch its stylesheets.
      title = pageTitle($);
      const $visible = load(html);
      $visible('script, style, noscript, template').remove();
      verdict = documentVerdict(
        { url: finalUrl, title, text: $visible('body').text(), html, status },
        { fetcher: 'a plain fetch', rendered: false, contentReturned: false }
      );
      // Host memory (0.6): remember the vendor that walled this host, keyed by
      // the URL the caller passed as well as the final one when a redirect
      // moved hosts, since a later call looks it up by what it was given.
      const hosts = [finalUrl, url];
      if (verdict.blocked) {
        for (const h of hosts) noteHostBlocked(h, verdict.blocked.vendor);
      } else if (verdict.success) {
        for (const h of hosts) clearHostBlocked(h);
      }
    }

    // ── Escalation (Phase 3) ─────────────────────────────────────────────
    // Opt-in, and second by construction: the plain fetch above has already
    // run and only a blocked verdict gets here (G1 — never start with
    // stealth). The stage reuses the compliance gate and the browser
    // `stealth_mode` already drives, plus the impit TLS try (Phase 7) before it.
    // The vendor the plain fetch hit, or the one this host is remembered for
    // when that fetch was skipped.
    const vendorDetected = remembered ? (remembered.vendor ?? null) : (verdict?.blocked?.vendor ?? null);
    // Set when the stage was asked for and could not run at all; it is the
    // only thing left to report when the plain fetch was skipped as well.
    let escalationError = null;

    // Only a failure a browser could plausibly change is worth the second
    // stage: a wall or a bare 403/429, or a page that failed with a 2xx (an
    // empty shell renders). A 404 or a 5xx escalates nothing — see
    // aBrowserMightPass.
    if (escalate && (remembered || (!verdict.success && aBrowserMightPass(verdict, status)))) {
      if (!this._escalateScrape) {
        escalationError = 'no stealth stage is wired into this server build';
        warnings.push(`escalate: ${escalationError}`);
      } else {
        try {
          const stealth = await this._escalateScrape({
            url: remembered ? url : finalUrl,
            engine: validated.escalate_engine,
            respectRobots: validated.respect_robots
          });
          escalationRan = true;
          stealthEngine = stealth.engine || validated.escalate_engine;
          if (Array.isArray(stealth.warnings)) warnings.push(...stealth.warnings);

          // The stealth render replaces the document every format below is
          // built from, so an escalated page goes through the SAME formats
          // loop a plain fetch does — highlights and question included.
          html = stealth.html || '';
          finalUrl = stealth.url || finalUrl;
          status = stealth.status ?? null;
          $ = load(html);
          title = stealth.title || pageTitle($);
          const $rendered = load(html);
          $rendered('script, style, noscript, template').remove();
          // Re-run the verdict on what the browser rendered: a wall that
          // survives the stealth pass must not come back as a success.
          verdict = documentVerdict(
            { url: finalUrl, title, text: stealth.text || $rendered('body').text(), html, status },
            { waitedMs: stealth.gracedMs || 0, fetcher: 'the stealth browser', rendered: true, contentReturned: false }
          );
          // Escalation fires on ANY failed verdict, not only a named vendor —
          // an empty shell and an error placeholder are exactly the cases a
          // browser fixes — so the wording must not call every one a block.
          warnings.push(
            `escalate: the plain fetch ${vendorDetected ? `was blocked by ${vendorDetected}` : 'did not return the page'}; ` +
            `${stealthEngine === 'impit' ? 'a Chrome TLS handshake (impit, honest User-Agent)' : `the ${stealthEngine} stealth browser`} ${verdict.success ? 'returned it' : 'did not get it either'}`
          );
          // The host memory is deliberately left alone here. It records what
          // a PLAIN fetch met, which is what 3.3 reads before deciding to
          // skip one; a stealth success says nothing about that, and only a
          // clean plain fetch clears the entry (0.6).
        } catch (err) {
          // The gate refuses a disallowed URL by throwing, after stamping
          // markPreflightRefusal('ROBOTS_DISALLOWED') on the request context.
          // That flag makes withAuth bill the WHOLE call zero — plain fetch
          // included — which is the intended outcome: we never rendered the
          // page we were refused. Caught here so a refusal is a warning on
          // the verdict we already have rather than a throw out of the tool.
          escalationError = err.message;
          warnings.push(`escalate: the stealth retry did not run — ${escalationError}`);
        }
      }
    }

    // `escalated` is reported only to a caller who asked to escalate: a call
    // that never asked keeps exactly the result shape it had before.
    const escalationFields = escalate
      ? {
        escalated: escalationRan,
        ...(escalationRan ? { stealth: { engine: stealthEngine, vendor_detected: vendorDetected } } : {})
      }
      : {};

    // Resolve <base href> once per document (if present) so link resolution
    // matches how a browser would navigate, instead of always using finalUrl.
    let docBaseUrl = finalUrl;
    try {
      const baseHref = $('base[href]').first().attr('href');
      if (baseHref) docBaseUrl = new URL(baseHref, finalUrl).toString();
    } catch { /* ignore invalid <base href>, fall back to finalUrl */ }

    if (!verdict || !verdict.success) {
      reportCost();
      const suggestedUrls = verdict && !verdict.blocked && (status === 404 || status === 410)
        ? suggestUrls(url, extractLinksFromDom($, finalUrl, docBaseUrl).links)
        : [];
      return {
        success: false,
        url: finalUrl,
        // A stealth render reports no status when nothing navigated, and a
        // skipped plain fetch reports none at all.
        ...(typeof status === 'number' ? { status } : {}),
        title,
        error: verdict
          ? verdict.error
          : `The plain fetch was skipped because ${vendorDetected || 'a bot wall'} walled this host within the last 24 hours, and the stealth retry did not run: ${escalationError}`,
        ...(verdict?.blocked ? { blocked: verdict.blocked } : {}),
        ...(suggestedUrls.length ? { suggested_urls: suggestedUrls } : {}),
        ...escalationFields,
        content: {},
        warnings: warnings.length > 0 ? warnings : undefined
      };
    }

    // For onlyMainContent: extract main-content html via Readability once
    let mainHtml = null;
    function getMainHtml() {
      if (mainHtml !== null) return mainHtml;
      const main = extractMainContent(html, finalUrl);
      mainHtml = main.html ?? html;
      if (main.tooLarge) {
        warnings.push(
          `mainContent: the page has more than ${MAX_READABILITY_ELEMENTS.toLocaleString('en-US')} elements, too many for main-content extraction; the whole page is used instead`
        );
      }
      if (main.tablesRecovered > 0) {
        warnings.push(
          `mainContent: re-attached ${main.tablesRecovered} data table(s) that main-content extraction had dropped`
        );
      }
      // A thin article on a landing page is not the main content (gnome.org
      // came back as ~150 of 1,666 visible characters, R16): use the page.
      const thin = main.html ? isThinMainContent(main.html, html) : null;
      if (thin) {
        mainHtml = html;
        warnings.push(
          `mainContent: main-content extraction kept ${thin.kept} of ${thin.visible} visible characters; the whole page is used instead`
        );
      } else if (main.html) {
        mainHtml = keepPageHeading(mainHtml, $);
      }
      return mainHtml;
    }

    // The markdown format and the query-scoped formats read the same string,
    // produced once, so a highlight's offset always indexes what `markdown`
    // returned at this call's onlyMainContent.
    let markdown = null;
    function getMarkdown() {
      if (markdown === null) {
        markdown = onlyMainContent ? htmlToMarkdown(getMainHtml()) : htmlToMarkdown($.html('body') || html);
      }
      return markdown;
    }
    let units = null;
    function getUnits() {
      if (units === null) units = segmentUnits(getMarkdown());
      return units;
    }
    const content = {};

    // Kept for the rawHtml format, which must survive the strip below.
    const pristineHtml = html;

    // Remove content a browser would not paint, before any format is derived.
    // Every format reads from $ or html — and the json path takes
    // $('body').text() directly — so stripping once here is what keeps
    // screen-reader-only labels and state-gated theme badges out of
    // extraction. A Shopify Dawn storefront ships "Sale"/"Sold out" badges
    // unconditionally and hides them in component CSS; left in, they made
    // extraction report "Sold out" for a product with 100 units in stock.
    if (resolveHiddenContent !== 'off') {
      try {
        let css = '';
        if (resolveHiddenContent === 'linked') {
          const { collectCssSources } = await import('./_brandingExtractor.js');
          const collected = await collectCssSources($, docBaseUrl, {
            fetchLinkedCss: true,
            // Themes split visibility rules across many component sheets — the
            // rule hiding Shopify's sold-out badge sits at index 12 of 38 on a
            // stock Dawn storefront, so a cap of 10 silently misses it.
            maxStylesheets: 20,
            // Only sheets a screen render applies unconditionally: a
            // media="print" sheet hid every screen element of irs.gov's
            // tax-bracket page and left the print logo (R21, 2026-09-09).
            media: 'unconditional-screen',
            // stripHiddenFromDom reads style="" per element; folded into
            // universal rules they hid the whole page (R21).
            inlineStyles: false
          });
          css = collected.cssText || '';
        }
        const { removed } = stripHiddenFromDom($, { css });
        // Formats that read the raw string need the cleaned markup too.
        if (removed > 0) html = $.html();
      } catch (err) {
        warnings.push(`hiddenContent: ${err.message}`);
      }
    }

    // One browser render serves both formats that need one: the screenshot,
    // and branding's computed styles, which ride along on the same page load.
    const wantsComputed = formats.includes('branding') && brandingOptions?.computeStyles !== false;
    let render = null;
    const renderOnce = () => (render ??= this._render(finalUrl, {
      screenshot: formats.includes('screenshot') ? (screenshotOptions ?? {}) : null,
      probe: wantsComputed
    }));

    for (const fmt of formats) {
      // JSON format object
      if (fmt && typeof fmt === 'object' && fmt.type === 'json') {
        try {
          const extractWithLlm = await this._getExtractWithLlm();
          // Script and template bodies are never rendered, but $('body').text()
          // includes them — on a Shopify storefront that was 179KB of
          // JavaScript, more than the page's real text, and it carried the
          // very "Sold out" strings the strip had just removed from the DOM.
          const { load } = await import('cheerio');
          const $visible = load(html);
          $visible('script, style, noscript, template').remove();
          const pageText = $visible('body').text().replace(/\s+/g, ' ').trim();
          // Main content first, then the whole page: Readability drops the page
          // chrome, and racket-lang.org states its version there — shown the
          // main content alone, the model answered "Racket" for a version the
          // page gives as 9.3 (R14). The article still leads.
          const text = onlyMainContent
            ? `${htmlToMarkdown(getMainHtml())}\n\n${pageText}`
            : pageText;
          // A long page is up to 50,000 characters of prompt and, on an
          // empty first reply, a second call: a 36,000-character page failed
          // only after ~80 s (R24). The wait is bounded, and running out of
          // it is a clear error rather than a client-side timeout. Running out
          // also aborts the model request, which otherwise kept Ollama busy
          // until its own 120 s bound.
          let timer;
          const controller = new AbortController();
          const result = await Promise.race([
            extractWithLlm.execute({
              content: text,
              prompt: fmt.prompt || 'Extract structured data from this page content.',
              schema: fmt.schema,
              provider: 'auto',
              signal: controller.signal
            }),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                reject(new Error(
                  `extraction did not finish within ${this._jsonTimeoutMs / 1000} s on ${text.length} characters of page text; ` +
                  'ask for {type:"highlights", query} to get only the relevant part, or call extract_with_llm with a shorter excerpt as content'
                ));
                controller.abort();
              }, this._jsonTimeoutMs);
            })
          ]).finally(() => clearTimeout(timer));
          content.json = result.success ? result.data : { error: result.error };
          if (!result.success) {
            warnings.push(`json: extraction failed — ${result.error}`);
          } else {
            // extract_with_llm reports these but does not fail on them, and
            // dropping them here is what let schema-violating output — and
            // silently clipped input on long pages — reach callers looking
            // like a clean extraction.
            if (result.valid === false) {
              warnings.push(
                `json: output did not match the requested schema — ${(result.validationErrors || []).join('; ')}`
              );
            }
            if (result.input_truncated) {
              warnings.push(
                `json: page text was truncated from ${result.original_length} chars before extraction; ` +
                'fields appearing late in the page may be missing'
              );
            }
          }
        } catch (err) {
          content.json = { error: err.message };
          warnings.push(`json: ${err.message}`);
        }
        continue;
      }

      // Query-scoped formats (Phase 1): verbatim units of this call's
      // markdown, ranked against the query. mode:"model" lets a model choose
      // among (highlights) or answer from (question) those units; when no
      // LLM route exists the extractive result stands and the model
      // surcharge is dropped below. An empty match is a warning, not an error.
      if (isQueryFormat(fmt)) {
        const modelUnavailable = (label) =>
          warnings.push(`${label}: mode "model" was unavailable (no Ollama, API key or client sampling); the extractive result is returned at the extractive price`);
        try {
          if (fmt.type === 'highlights') {
            let chosen = rankUnits(getUnits(), fmt.query, { maxUnits: fmt.max_highlights });
            if (fmt.mode === 'model' && chosen.length > 0) {
              const candidates = rankUnits(getUnits(), fmt.query, { maxUnits: fmt.max_highlights * 3 });
              if (candidates.length > fmt.max_highlights) {
                try {
                  chosen = await this._chooseHighlights(candidates, fmt.query, fmt.max_highlights, warnings);
                  modelUsed = true;
                } catch {
                  modelUnavailable('highlights');
                }
              } else {
                warnings.push('highlights: no more candidates than max_highlights, so the model had nothing to choose; charged at the extractive price');
              }
            }
            content.highlights = chosen.map(toPublicUnit);
            if (chosen.length === 0) warnings.push(`highlights: no sentence, table row or code block matched "${fmt.query}"`);
          } else {
            // Headings are candidates too: a value printed as a heading is
            // in no sentence (3.3).
            const candidates = [...getUnits(), ...headingUnits(getMarkdown(), getUnits())]
              .sort((a, b) => a.offset - b.offset);
            const evidence = rankUnits(candidates, fmt.question, { maxUnits: QUESTION_EVIDENCE_UNITS });
            const evidenceText = evidence.map((unit) => unit.text).join('\n');
            let text = evidenceText;
            // An empty answer rests on nothing, so it is never grounded; nor
            // does one resting on reference-list entries or link URLs alone.
            const support = evidenceSupport(evidence, fmt.question);
            if (support.reason) warnings.push(`question: ${support.reason}; grounded: false`);
            let grounded = support.supported;
            if (fmt.mode === 'model' && evidence.length > 0) {
              try {
                text = await this._answerQuestion(evidence, fmt.question);
                modelUsed = true;
                if (text === NOT_IN_EVIDENCE) {
                  text = '';
                  grounded = false;
                  warnings.push('question: the model found no answer in the evidence; grounded: false');
                } else {
                  const check = groundingCheck(text, evidenceText, fmt.question);
                  grounded = check.grounded && support.supported;
                  if (!grounded) {
                    warnings.push(`question: the model's answer has ${check.unbacked.length} token(s) not found in the evidence or the question (${check.unbacked.join(', ')}); grounded: false`);
                  }
                }
              } catch {
                modelUnavailable('question');
              }
            }
            content.answer = { text, grounded, evidence: evidence.map(toPublicUnit) };
            if (evidence.length === 0) warnings.push(`question: no sentence, table row or code block matched "${fmt.question}", nor any heading; grounded: false`);
          }
        } catch (err) {
          if (fmt.type === 'highlights') content.highlights = [];
          else content.answer = { text: '', grounded: false, evidence: [] };
          warnings.push(`${fmt.type}: ${err.message}`);
        }
        continue;
      }

      // String formats
      switch (fmt) {
        case 'markdown':
          try {
            content.markdown = getMarkdown();
          } catch (err) {
            content.markdown = '';
            warnings.push(`markdown: ${err.message}`);
          }
          break;

        case 'html':
          try {
            content.html = onlyMainContent ? getMainHtml() : $.html('body') || html;
          } catch (err) {
            content.html = '';
            warnings.push(`html: ${err.message}`);
          }
          break;

        case 'rawHtml':
          // Deliberately the untouched response body: "raw" must not reflect
          // the hidden-content strip that rewrites `html` for other formats.
          content.rawHtml = pristineHtml;
          break;

        case 'text':
          try {
            const { load } = await import('cheerio');
            // cheerio parses a <noscript> body as raw text, so left in it
            // reaches `text` as literal tags (lemonde.fr's challenge page,
            // 2026-10-03); extract_text and the markdown format drop it too.
            if (onlyMainContent) {
              // Plain text from Readability main content via cheerio
              const $main = load(getMainHtml());
              $main('script, style, noscript').remove();
              content.text = extractBlockText($main);
            } else {
              // Strip script/style on a clone, not the shared $, so other
              // formats reading $ later aren't affected by format ordering.
              const $clone = load($.html());
              $clone('script, style, noscript').remove();
              content.text = extractBlockText($clone);
            }
          } catch (err) {
            content.text = '';
            warnings.push(`text: ${err.message}`);
          }
          break;

        case 'links':
          try {
            content.links = extractLinksFromDom($, finalUrl, docBaseUrl);
          } catch (err) {
            content.links = { links: [], total_count: 0, internal_count: 0, external_count: 0 };
            warnings.push(`links: ${err.message}`);
          }
          break;

        case 'metadata':
          try {
            content.metadata = extractMetadataFromDom($, finalUrl);
          } catch (err) {
            content.metadata = {};
            warnings.push(`metadata: ${err.message}`);
          }
          break;

        case 'branding':
          try {
            let computed = null;
            if (wantsComputed) {
              const unavailable = (why) => warnings.push(`branding: computed styles unavailable — ${why}; roles are inferred from CSS variable names`);
              if (escalationRan) {
                // A plain render would read the wall the stealth stage got past.
                unavailable('this page needed the stealth browser');
              } else {
                try {
                  const r = await renderOnce();
                  if (r?.navigationStatus >= 400) unavailable(`the render got HTTP ${r.navigationStatus}`);
                  else if (r?.probe) computed = r.probe;
                  else unavailable(r?.probeError || r?.error || 'the render returned nothing');
                } catch (err) {
                  unavailable(err.message);
                }
              }
            }
            const { extractBranding } = await import('./_brandingExtractor.js');
            const branding = await extractBranding($, finalUrl, {
              fetchLinkedCss: brandingOptions?.fetchLinkedCss ?? true,
              maxStylesheets: brandingOptions?.maxStylesheets ?? 10,
              computed,
              rawVariables: brandingOptions?.rawVariables ?? false,
              dtcg: brandingOptions?.dtcg ?? false
            });
            if (Array.isArray(branding.warnings)) {
              warnings.push(...branding.warnings);
              delete branding.warnings;
            }
            content.branding = branding;
          } catch (err) {
            content.branding = {};
            warnings.push(`branding: ${err.message}`);
          }
          break;

        case 'screenshot':
          // Opt-in browser path: only launched when 'screenshot' is requested.
          try {
            const r = await renderOnce();
            content.screenshots = Array.isArray(r?.screenshots) ? r.screenshots : [];
            if (r?.success === false) {
              warnings.push(`screenshot: ${r.error || 'capture failed'}`);
            } else if (content.screenshots.length === 0) {
              warnings.push('screenshot: capture produced no image');
            }
          } catch (err) {
            content.screenshots = [];
            warnings.push(`screenshot: ${err.message}`);
          }
          break;

        default:
          warnings.push(`unknown format: ${String(fmt)}`);
      }
    }

    const queryScoped = formats.some(isQueryFormat);
    if (queryScoped && !formats.includes('markdown')) {
      warnings.push('offsets index the "markdown" format of this call (same onlyMainContent); add "markdown" to formats to quote with a locator');
    }
    // A success with nothing in it must say so: the caller otherwise cannot
    // tell an empty page from a scrape that lost the content.
    if (typeof content.markdown === 'string' && content.markdown.trim() === '' && !warnings.some((w) => w.startsWith('markdown:'))) {
      warnings.push(
        'markdown: the page produced no markdown' +
        (onlyMainContent ? '; retry with onlyMainContent:false if main-content extraction dropped it, or' : ';') +
        ' use escalate:true if the page is rendered by JavaScript'
      );
    }
    if (!queryScoped && typeof content.markdown === 'string' && content.markdown.length > OVERSIZED_MARKDOWN_CHARS) {
      warnings.push(`markdown: ${content.markdown.length} characters; ask for {type:"highlights", query} (1 extra credit, no model) to get only the matching sentences, table rows and code blocks`);
    }
    // What this call actually spent: the model step and the escalation each
    // drop out when they did not run (withAuth clamps to the projection
    // either way, so this can only lower the charge).
    reportCost();

    return {
      success: true,
      url: finalUrl,
      ...escalationFields,
      content,
      warnings: warnings.length > 0 ? warnings : undefined
    };
  }
}

export default UnifiedScrapeTool;

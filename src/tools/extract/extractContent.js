/**
 * Extract Content MCP Tool
 * Enhanced content extraction with main content detection and readability features
 */

import { z } from 'zod';
import { ContentProcessor } from '../../core/processing/ContentProcessor.js';
import { BrowserProcessor } from '../../core/processing/BrowserProcessor.js';
import { HTMLCleaner, ContentQualityAssessor } from '../../utils/contentUtils.js';
import { htmlToMarkdown } from '../../utils/htmlToMarkdown.js'; // D3.1
import { isThinMainContent } from '../scrape/_mainContent.js';
import { safeFetch } from '../../utils/ssrfGuard.js';
import { preflightFetch } from '../../utils/robotsGate.js';
import { noteRetryAfter } from '../../utils/hostRateLimiter.js';
import { readBody, flattenText } from 'crawlforge-extractors';
import { load } from 'cheerio';
import { elementText } from '../../utils/elementText.js';
import { config as appConfig } from '../../constants/config.js';

// The candidates ContentProcessor.extractFallbackContent tries, in its order.
const FALLBACK_SELECTORS = [
  'main', 'article', '[role="main"]', '.main-content', '.content',
  '.post-content', '.entry-content', '#content', '#main'
];

/**
 * Text of an HTML fragment, one line per block element. Readability's
 * textContent and cheerio's .text() join blocks with no separator: Paul
 * Graham's "July 2023<br><br>If you collected" came back as "July 2023If you
 * collected" (R24 3.1). A table reads one line per row, cells joined by " | ",
 * as the tables ContentProcessor re-attaches always have.
 * @param {import('cheerio').CheerioAPI} $
 * @param {import('cheerio').Cheerio<any>} [$root] default `<body>`
 * @returns {string}
 */
function blockText($, $root = $('body')) {
  const $copy = $root.clone();
  $copy.find('table')
    .filter((_, table) => $(table).parents('table').length === 0)
    .each((_, table) => {
      const $rows = $('<div></div>');
      for (const line of elementText($, table).split('\n')) $rows.append($('<div></div>').text(line));
      $(table).replaceWith($rows);
    });
  return flattenText($, $copy);
}

/**
 * The boilerplate-removal fallback's text: the element
 * ContentProcessor.extractFallbackContent reads, read by blockText.
 * @param {string} html
 * @returns {string}
 */
function fallbackText(html) {
  const $ = load(html);
  $('script, style, template, noscript, noframes, nav, header, footer, aside, .advertisement, .ads, .social-share').remove();
  const $main = FALLBACK_SELECTORS.map((selector) => $(selector).first()).find(($el) => $el.length > 0);
  return ($main && blockText($, $main)) || blockText($);
}

const UNRENDERED = 'template, noscript, noframes';

/**
 * The page without the elements a browser never renders as text. A
 * `<template>` holding a `<style>` came back in the text as
 * "p { color: white; ..." (the-internet /shadowdom, live test 2026-12-21),
 * and a frame page's `<noframes>` read "Frames are not rendering.".
 * @param {string} html
 * @returns {string} the same string when there is nothing to remove
 */
function stripUnrendered(html) {
  if (!/<(?:template|noscript|noframes)\b/i.test(html)) return html;
  const $ = load(html);
  $(UNRENDERED).remove();
  return $.html();
}

const ExtractContentSchema = z.object({
  url: z.string().url(),
  // Pre-rendered HTML to process directly instead of fetching `url` (e.g. a
  // post-action page from scrape_with_actions, or a stealth-browser render in
  // deep_research). Without this field Zod stripped it and the tool always
  // re-fetched the URL — silently defeating any pre-fetched-HTML caller.
  html: z.string().optional(),
  respect_robots: z.boolean().optional(),
  user_agent: z.string().optional(),
  options: z.object({
    // Content extraction options
    useReadability: z.boolean().default(true),
    extractStructuredData: z.boolean().default(true),
    calculateReadabilityScore: z.boolean().default(true),
    preserveImageInfo: z.boolean().default(true),
    extractMetadata: z.boolean().default(true),
    
    // Browser rendering options
    requiresJavaScript: z.boolean().optional(),
    waitForSelector: z.string().optional(),
    waitForTimeout: z.number().min(0).max(30000).default(5000),
    
    // Quality assessment options
    assessContentQuality: z.boolean().default(true),
    minContentLength: z.number().min(0).default(100),
    
    // Output options
    includeRawHTML: z.boolean().default(false),
    includeCleanedHTML: z.boolean().default(false),
    outputFormat: z.enum(['text', 'markdown', 'structured']).default('structured')
  }).optional().prefault({})
});

const ExtractContentResult = z.object({
  url: z.string(),
  title: z.string().nullable(),
  content: z.object({
    text: z.string(),
    html: z.string().optional(),
    markdown: z.string().optional()
  }),
  metadata: z.object({
    title: z.string().nullable(),
    description: z.string().nullable(),
    author: z.string().nullable(),
    published: z.string().nullable(),
    language: z.string().nullable(),
    canonical: z.string().nullable(),
    openGraph: z.record(z.string()).optional(),
    twitterCard: z.record(z.string()).optional()
  }).optional(),
  readability: z.object({
    title: z.string().nullable(),
    length: z.number(),
    excerpt: z.string().nullable(),
    byline: z.string().nullable(),
    siteName: z.string().nullable(),
    lang: z.string().nullable()
  }).optional(),
  readabilityScore: z.object({
    score: z.number(),
    level: z.string(),
    sentences: z.number(),
    words: z.number(),
    characters: z.number(),
    avgWordsPerSentence: z.number(),
    avgCharsPerWord: z.number()
  }).optional(),
  structuredData: z.object({
    jsonLd: z.array(z.any()),
    microdata: z.array(z.any()),
    schemaOrg: z.array(z.any())
  }).optional(),
  images: z.array(z.object({
    src: z.string(),
    alt: z.string().nullable(),
    title: z.string().nullable(),
    width: z.string().nullable(),
    height: z.string().nullable()
  })).optional(),
  qualityAssessment: z.object({
    isValid: z.boolean(),
    score: z.number(),
    reasons: z.array(z.string()),
    metrics: z.record(z.any())
  }).optional(),
  extractedAt: z.string(),
  processingTime: z.number(),
  success: z.boolean(),
  error: z.string().optional()
});

export class ExtractContentTool {
  constructor() {
    this.contentProcessor = new ContentProcessor();
    this.browserProcessor = new BrowserProcessor();
  }

  /**
   * Get tool definition for MCP server
   * @returns {Object} Tool definition
   */
  getDefinition() {
    return {
      name: 'extract_content',
      description: 'Extract and analyze main content from web pages with enhanced readability detection, structured data extraction, and content quality assessment.',
      inputSchema: ExtractContentSchema
    };
  }

  /**
   * Execute content extraction
   * @param {Object} params - Extraction parameters
   * @returns {Promise<Object>} Extraction result
   */
  async execute(params) {
    const startTime = Date.now();
    
    try {
      const validated = ExtractContentSchema.parse(params);
      const { url, html: providedHtml, options, respect_robots, user_agent } = validated;

      const result = {
        url,
        extractedAt: new Date().toISOString(),
        success: false,
        processingTime: 0
      };

      // Step 1: Fetch content (with or without JavaScript rendering).
      // If pre-rendered HTML is supplied (e.g. post-action page from
      // scrape_with_actions), use it directly and skip the network fetch.
      let html, pageTitle;
      if (providedHtml) {
        html = providedHtml;
        pageTitle = this.extractTitleFromHTML(html);
      } else {
      // Robots gate before either fetch path — the browser render is a request
      // to the target too.
      const gate = await preflightFetch(url, {
        respectRobots: respect_robots,
        userAgent: user_agent,
        tool: 'extract_content'
      });
      if (gate.warnings.length > 0) result.warnings = gate.warnings;

      const shouldUseJavaScript = options.requiresJavaScript || await this.shouldUseJavaScript(url);

      if (shouldUseJavaScript) {
        console.error('Using browser rendering for JavaScript content...');
        const browserResult = await this.browserProcessor.processURL({
          url,
          options: {
            waitForSelector: options.waitForSelector,
            waitForTimeout: options.waitForTimeout,
            enableJavaScript: true,
            enableImages: options.preserveImageInfo,
            captureScreenshot: false
          }
        }, gate);

        if (!browserResult.success) {
          throw new Error(`Browser processing failed: ${browserResult.error}`);
        }

        html = browserResult.html;
        pageTitle = browserResult.title;
      } else {
        // Simple HTTP fetch
        const response = await safeFetch(url, {
          headers: { ...gate.headers },
          onRedirect: gate.onRedirect,
          signal: AbortSignal.timeout(15000)
        });

        if (!response.ok) {
          if (response.status === 429 || response.status === 503) {
            noteRetryAfter(url, response.headers.get('retry-after'));
          }
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        // readBody decodes with the body's real charset; response.text() is
        // UTF-8-only and mangled Shift_JIS pages (R17, 2026-09-04).
        html = await readBody(response, { maxBytes: appConfig.fetch.maxBodySize });
        pageTitle = this.extractTitleFromHTML(html);
      }
      }

      result.title = pageTitle;
      // What the text is read from; `html` stays the page as fetched, for
      // includeRawHTML.
      const textHtml = stripUnrendered(html);

      // Step 2: Process content with ContentProcessor
      const processingResult = await this.contentProcessor.processContent({
        html: textHtml,
        url,
        options: {
          extractStructuredData: options.extractStructuredData,
          calculateReadabilityScore: options.calculateReadabilityScore,
          removeBoilerplate: options.useReadability,
          preserveImageInfo: options.preserveImageInfo,
          extractMetadata: options.extractMetadata
        }
      });

      // Step 3: Extract and format content.
      // Readability keeps one dense block; on a landing page that is a
      // fraction of the visible text (libreoffice.org came back as its
      // 509-character "Welcome" box at confidence 0.9, R16). A thin article
      // is handed to the boilerplate-removal fallback and named as such.
      const thin = processingResult.readability
        ? isThinMainContent(processingResult.readability.content, textHtml)
        : null;
      if (thin) {
        processingResult.fallback_content = this.contentProcessor.extractFallbackContent(textHtml);
      }
      if (processingResult.readability && !thin) {
        // Readability's article HTML and its textContent are a second and a
        // third copy of content.text (R24 4.4: about five times the text in
        // all). The HTML is still there on request, as includeCleanedHTML.
        const { content: _articleHtml, textContent: _articleText, ...readability } = processingResult.readability;
        result.readability = readability;
        result.content = {
          text: blockText(load(processingResult.readability.content)),
        };
        result.extractionMethod = 'readability';
        result.confidence = 0.9;
        result.finalUrl = url;
        if (processingResult.readability.tablesRecovered > 0) {
          (result.warnings ||= []).push(
            `mainContent: re-attached ${processingResult.readability.tablesRecovered} data table(s) that main-content extraction had dropped`
          );
        }

        // Convert to markdown if requested
        if (options.outputFormat === 'markdown') {
          result.content.markdown = this.convertToMarkdown(processingResult.readability.content);
        }
      } else if (processingResult.fallback_content) {
        result.content = {
          text: fallbackText(textHtml)
        };
        result.extractionMethod = 'fallback_boilerplate_removal';
        result.fallback_reason = thin
          ? `Readability kept only ${thin.kept} of ${thin.visible} visible characters (a landing page, not an article); used boilerplate-removal fallback`
          : 'Readability did not detect an article; used boilerplate-removal fallback';
        result.confidence = 0.5;
        result.finalUrl = url;
      } else {
        // Last resort: extract text from HTML
        result.content = {
          text: HTMLCleaner.extractTextWithFormatting(textHtml, {
            preserveLineBreaks: true,
            preserveParagraphs: true,
            includeLinks: false,
            includeImageAlt: true
          })
        };
        result.extractionMethod = 'raw_body_text';
        result.fallback_reason = 'Neither Readability nor boilerplate-removal yielded content; extracted raw body text';
        result.confidence = 0.2;
        result.finalUrl = url;
      }

      // Include HTML if requested
      if (options.includeRawHTML) {
        result.content.html = html;
      }
      if (options.includeCleanedHTML && processingResult.readability) {
        result.content.cleanedHTML = processingResult.readability.content;
      }

      // Step 4: Add readability score
      if (processingResult.readability_score) {
        result.readabilityScore = processingResult.readability_score;
      }

      // Step 5: Add metadata
      if (processingResult.metadata) {
        result.metadata = processingResult.metadata;
      }

      // Step 6: Add structured data
      if (processingResult.structured_data) {
        result.structuredData = processingResult.structured_data;
      }

      // Step 7: Add image information. srcset lists every rendition of an
      // image; src and alt say what it is.
      if (processingResult.images) {
        result.images = processingResult.images.map(({ srcset: _srcset, ...image }) => image);
      }

      // Step 8: Assess content quality
      if (options.assessContentQuality) {
        result.qualityAssessment = ContentQualityAssessor.assessContentQuality(
          result.content.text,
          { minLength: options.minContentLength }
        );
      }

      result.processingTime = Date.now() - startTime;
      result.success = true;

      return result;

    } catch (error) {
      return {
        url: params.url || 'unknown',
        extractedAt: new Date().toISOString(),
        success: false,
        error: `Content extraction failed: ${error.message}`,
        processingTime: Date.now() - startTime,
        content: { text: '' }
      };
    }
  }

  /**
   * Determine if JavaScript rendering is needed
   * @param {string} url - URL to analyze
   * @returns {Promise<boolean>} - Whether JavaScript is needed
   */
  async shouldUseJavaScript(url) {
    // Simple heuristics for determining if JavaScript is needed. Strip the
    // fragment first: an ordinary document anchor (e.g. #install) isn't a
    // signal for client-side routing, and anchoring the path pattern to full
    // segments avoids false positives like "/apple" or "/spaces".
    const urlWithoutFragment = url.split('#')[0];
    const jsIndicators = [
      /\/(app|spa|dashboard|admin)(\/|$)/,
      /\.(js|jsx|ts|tsx)$/
    ];

    return jsIndicators.some(pattern => pattern.test(urlWithoutFragment));
  }

  /**
   * Extract title from HTML using simple parsing
   * @param {string} html - HTML content
   * @returns {string|null} - Extracted title
   */
  extractTitleFromHTML(html) {
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    // Decode entities: MDN's <table> page is titled "&lt;table&gt; ...".
    // Inner whitespace collapsed, as pageTitle does; an empty title is null.
    const title = titleMatch ? load(titleMatch[1], null, false).root().text().replace(/\s+/g, ' ').trim() : '';
    return title || null;
  }

  /**
   * Convert HTML content to Markdown using Turndown (D3.1).
   * @param {string} html
   * @returns {string}
   */
  convertToMarkdown(html) {
    return htmlToMarkdown(html);
  }

  /**
   * Clean up resources
   * @returns {Promise<void>}
   */
  async cleanup() {
    if (this.browserProcessor) {
      await this.browserProcessor.cleanup();
    }
  }
}

export default ExtractContentTool;

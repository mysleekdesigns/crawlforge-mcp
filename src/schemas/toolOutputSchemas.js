/**
 * toolOutputSchemas — MCP `outputSchema` shapes for structured tool results (Phase 6).
 *
 * Each entry is a plain zod RAW SHAPE (an object of validators), not a
 * z.object(shape) — callers wrap it themselves (see src/server/registerTool.js).
 *
 * These are documentation/discovery schemas for MCP clients, not runtime
 * enforcement: the SDK validates a tool's `structuredContent` against its
 * outputSchema on every successful call, so every field here must be
 * `.optional()` (every top-level key, and every nested object uses
 * `.passthrough()`) to guarantee a legitimate result can never fail
 * validation. Shapes are derived directly from the object each tool actually
 * returns (see server.js registrations + the tool source files under
 * src/tools/).
 */

import { z } from 'zod';
import { SCRAPE_STRING_FORMATS, SCRAPE_OBJECT_FORMATS } from '../tools/scrape/formats.js';

// `_cost` and `next_step` are injected by withAuth into both the JSON-text copy
// of the result and structuredContent (R25 0.2), so every shape declares them.
const costShape = z.object({
  projected: z.number().optional().describe('Credits projected for this call before execution'),
  actual: z.number().optional().describe('Credits actually charged (0 in creator mode, and 0 for a failed call)'),
  remaining_credits: z.number().nullable().optional().describe('Credits remaining on the account after this call, if known'),
  projection_note: z.string().optional().describe('Human-readable note about how the cost was projected')
}).passthrough().optional().describe('Cost-transparency metadata (D3.5): what this call was projected to cost and what it was charged');

// `cache` is injected the same way when the call fetched through the page
// cache (REPEAT_CALL_REDUCTION_PLAN 1.6).
const cacheShape = z.object({
  state: z.enum(['hit', 'miss', 'bypass']).optional().describe('hit: every page came from this session\'s copy; bypass: fetched fresh on request (maxAge 0) or not cacheable; miss: fetched'),
  fetchedAt: z.string().nullable().optional().describe('When the oldest page used was fetched (ISO 8601)'),
  ageMs: z.number().nullable().optional().describe('Age of that copy in ms'),
  note: z.string().optional().describe('Hits only: how old the copy is and how to force a fresh fetch')
}).passthrough().optional().describe('Page cache: whether this call reused a copy of the page fetched earlier in the session');

const nextStepShape = z.string().optional().describe('Failed calls only: the tool or fix to try next');

// ── result handles (Phase 2) ────────────────────────────────────────────────

// A result over max_inline_chars comes back as a preview plus a handle for
// read_result; these fields describe that shape wherever it can appear.
const resultHandleShape = {
  preview: z.string().optional().describe('The start of the view named by view_path (or of the pretty-printed JSON), as much as fits with the rest of the response within max_inline_chars'),
  result_handle: z.string().optional().describe('Handle for read_result; the full result is kept 1 hour'),
  total_chars: z.number().optional().describe('Length of the full view in characters'),
  view: z.enum(['text', 'json']).optional().describe('Whether preview and read_result offsets index a text field or the pretty-printed JSON'),
  view_path: z.string().nullable().optional().describe('Dotted path of the text field the view was cut from; null for the JSON view'),
  truncated: z.boolean().optional().describe('True when the inline result is a preview'),
  expires_at: z.string().optional().describe('When the stored result is dropped (ISO 8601)')
};

// ── redact_pii (Phase 5, 5.3) ───────────────────────────────────────────────

// What the redaction stage reports back on every tool that offers redact_pii.
const redactionShape = z.object({
  entities: z.record(z.number()).optional().describe('How many spans were replaced, by entity class; a class with no hits is omitted'),
  count: z.number().optional().describe('Total spans replaced'),
  mode: z.enum(['fast', 'model']).optional().describe('"fast" is the free regex pass; "model" added an Ollama NER pass for PERSON and LOCATION'),
  model_ran: z.boolean().optional().describe('mode "model" only: whether a model actually answered. False means no LLM route existed and the model surcharge was not charged')
}).passthrough().optional().describe('Present when redact_pii was set: what was redacted from the text of this result');

// ── scrape ──────────────────────────────────────────────────────────────────

const scrapeLinkShape = z.object({
  href: z.string().optional(),
  text: z.string().optional(),
  is_external: z.boolean().optional(),
  original_href: z.string().optional()
}).passthrough();

const scrapeLinksShape = z.object({
  links: z.array(scrapeLinkShape).optional(),
  total_count: z.number().optional(),
  internal_count: z.number().optional(),
  external_count: z.number().optional()
}).passthrough();

const scrapeMetadataShape = z.object({
  title: z.string().optional().describe('The document <title>; og:title, then the first H1, only when the page has none. og:title itself is og_tags.title'),
  description: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  canonical_url: z.string().optional(),
  author: z.string().optional(),
  robots: z.string().optional(),
  viewport: z.string().optional(),
  og_tags: z.record(z.unknown()).optional(),
  twitter_tags: z.record(z.unknown()).optional(),
  json_ld: z.array(z.unknown()).optional(),
  microdata: z.array(z.unknown()).optional(),
  url: z.string().optional()
}).passthrough();

// A sentence, table row or fenced code block returned verbatim by the
// highlights and question formats; `offset`/`length` index the `markdown`
// format of the same call.
const scrapeHighlightUnitShape = z.object({
  text: z.string().optional().describe('Verbatim page text: markdown.slice(offset, offset + length) === text'),
  kind: z.enum(['sentence', 'table_row', 'code_block', 'heading']).optional().describe('"heading" occurs only in question evidence'),
  offset: z.number().optional().describe('JS string index into the markdown format of this call'),
  length: z.number().optional(),
  score: z.number().optional().describe('BM25 relevance to the query, higher is better')
}).passthrough();

// One content key per string format `scrape` accepts (the "screenshot"
// format fills `screenshots`), plus one per object format: `json` for
// {type:"json"}, `highlights` for {type:"highlights"}, `answer` for
// {type:"question"}. Checked against the format lists the input schema is
// built from, so a format added to formats.js without a shape here fails at
// load instead of shipping a schema that does not describe the result (0.3).
const scrapeFormatShapes = {
  markdown: z.string().optional(),
  html: z.string().optional(),
  rawHtml: z.string().optional(),
  text: z.string().optional(),
  links: scrapeLinksShape.optional(),
  metadata: scrapeMetadataShape.optional(),
  branding: z.record(z.unknown()).optional().describe('Brand style: colour roles, button components and type (computed or inferred), logo, fonts and grouped design tokens'),
  screenshots: z.array(z.object({}).passthrough()).optional().describe('Present for the "screenshot" format; each item carries a resourceUri once published'),
  json: z.unknown().optional().describe('Result of the {type:"json"} format (LLM-structured extraction)'),
  highlights: z.array(scrapeHighlightUnitShape).optional().describe('Result of the {type:"highlights"} format: the units matching the query, best first, verbatim with offsets'),
  answer: z.object({
    text: z.string().optional().describe('Extractive mode: the evidence texts joined; model mode: the model\'s answer'),
    grounded: z.boolean().optional().describe('False when no unit matched (text is empty) or, in model mode, when the model found no answer in the evidence (text is empty) or used a number or proper noun that appears in neither the evidence nor the question'),
    evidence: z.array(scrapeHighlightUnitShape).optional().describe('The units the answer rests on, verbatim with offsets')
  }).passthrough().optional().describe('Result of the {type:"question"} format')
};
const scrapeContentKey = (format) => ({ screenshot: 'screenshots', question: 'answer' }[format] ?? format);
for (const format of [...SCRAPE_STRING_FORMATS, ...SCRAPE_OBJECT_FORMATS]) {
  if (!scrapeFormatShapes[scrapeContentKey(format)]) {
    throw new Error(`toolOutputSchemas: scrape format "${format}" has no output shape`);
  }
}

const scrapeShape = {
  success: z.boolean().optional().describe('Whether the scrape completed'),
  url: z.string().optional().describe('Final URL after redirects'),
  status: z.number().optional().describe('HTTP status of the fetch; present when success is false'),
  title: z.string().optional().describe('Document title; present when success is false'),
  error: z.string().optional().describe('Why success is false: a challenge page, an empty shell or an error placeholder was served instead of the content'),
  blocked: z.object({
    vendor: z.string().optional(),
    evidence: z.string().optional()
  }).passthrough().optional().describe('Present when a bot-defence vendor served a challenge page; the fallback hint names the tool to try next'),
  suggested_urls: z.array(z.string()).optional().describe('Present on a 404 or 410 whose error page links to similar URLs on the same site: up to 3, closest first, not fetched or checked'),
  escalated: z.boolean().optional().describe('Present only when escalate:true was passed: whether the blocked plain fetch was retried in the stealth browser. False means the plain fetch sufficed and the call is charged at the base price'),
  stealth: z.object({
    engine: z.string().optional(),
    vendor_detected: z.string().nullable().optional()
  }).passthrough().optional().describe('Present when escalated is true: the stealth engine that ran ("impit" when the Chrome TLS handshake got the page without a browser), and the bot-defence vendor the plain fetch hit (null when the block named none)'),
  content: z.object(scrapeFormatShapes).passthrough().optional().describe('One key per requested format'),
  warnings: z.array(z.string()).optional().describe('Per-format warnings; partial success never fails the whole call'),
  redaction: redactionShape,
  ...resultHandleShape,
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── map_site ────────────────────────────────────────────────────────────────

const mapSiteShape = {
  base_url: z.string().optional(),
  total_urls: z.number().optional(),
  urls: z.union([
    z.array(z.string()),
    z.record(z.array(z.string()))
  ]).optional().describe('Flat array of URLs, or grouped-by-path object when group_by_path=true (default)'),
  metadata: z.record(z.unknown()).optional().describe('Per-URL metadata when include_metadata=true'),
  site_map: z.object({
    root: z.number().optional().describe('How many URLs are the site root itself'),
    sections: z.record(z.object({
      count: z.number().optional().describe('URLs under this first path segment'),
      subsections: z.record(z.number()).optional().describe('URLs per second path segment')
    }).passthrough()).optional().describe('Counts by first path segment; the URLs themselves are in `urls`'),
    depth_levels: z.record(z.number()).optional().describe('URLs per path depth')
  }).passthrough().optional().describe('The shape of the site as counts; `urls` is the one list of URLs'),
  statistics: z.object({
    total_urls: z.number().optional(),
    unique_paths: z.number().optional(),
    file_extensions: z.record(z.number()).optional(),
    query_parameters: z.number().optional(),
    secure_urls: z.number().optional(),
    max_depth: z.number().optional(),
    average_depth: z.number().optional(),
    url_lengths: z.object({
      min: z.number().nullable().optional(),
      max: z.number().optional(),
      average: z.number().optional()
    }).passthrough().optional()
  }).passthrough().optional(),
  domain_filter_config: z.unknown().nullable().optional(),
  filter_stats: z.unknown().nullable().optional(),
  ranked_urls: z.array(z.object({
    url: z.string().optional(),
    score: z.number().optional()
  }).passthrough()).optional().describe('Present only when the `search` param was set'),
  warnings: z.array(z.string()).optional().describe('Present when the map is partial, e.g. the start page could not be read and the URLs come from the sitemap only, or when the result is over max_inline_chars'),
  ...resultHandleShape,
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── serp_rank ───────────────────────────────────────────────────────────────

const serpRankResultShape = z.object({
  position: z.number().nullable().optional(),
  rankAbsolute: z.number().nullable().optional(),
  domain: z.string().optional(),
  url: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  snippet: z.string().nullable().optional()
}).passthrough();

const serpRankShape = {
  configured: z.boolean().optional().describe('False when DATAFORSEO_LOGIN/PASSWORD are unset — no rank was fabricated'),
  keyword: z.string().optional(),
  target: z.string().optional().describe('Host the SERP was matched against: a URL target is reduced to its host, and any page on it or its subdomains counts'),
  note: z.string().optional().describe('Present when configured=false, explains how to enable'),
  found: z.boolean().optional().describe('Whether the target appeared anywhere in the scanned SERP'),
  position: z.number().nullable().optional().describe('Best (lowest) organic rank; null = not within top `depth`'),
  rankAbsolute: z.number().nullable().optional(),
  url: z.string().nullable().optional().describe('URL of the target\'s best-ranking result'),
  title: z.string().nullable().optional(),
  allPositions: z.array(serpRankResultShape).optional().describe('Every position the target holds on this SERP'),
  results: z.array(serpRankResultShape).optional().describe('Top organic competitors as Google actually ranks them (capped)'),
  location: z.unknown().optional(),
  device: z.string().optional(),
  depthScanned: z.number().optional(),
  organicResults: z.number().optional(),
  seResultsCount: z.number().optional(),
  checkUrl: z.string().optional().describe('Link to view the real SERP on DataForSEO'),
  cost: z.number().optional().describe('USD charged by DataForSEO for this lookup (separate from CrawlForge credits)'),
  checkedAt: z.string().optional(),
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── reddit_search ───────────────────────────────────────────────────────────

const redditPostShape = z.object({
  id: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  subreddit: z.string().nullable().optional(),
  created_utc: z.number().nullable().optional(),
  created_iso: z.string().nullable().optional(),
  score: z.number().nullable().optional(),
  num_comments: z.number().nullable().optional(),
  selftext: z.string().nullable().optional(),
  selftext_truncated: z.boolean().optional(),
  url: z.string().nullable().optional(),
  permalink: z.string().nullable().optional().describe('Full reddit.com URL of the post')
}).passthrough();

const redditCommentShape = z.object({
  id: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  subreddit: z.string().nullable().optional(),
  created_utc: z.number().nullable().optional(),
  created_iso: z.string().nullable().optional(),
  score: z.number().nullable().optional(),
  body: z.string().nullable().optional(),
  body_truncated: z.boolean().optional(),
  link_id: z.string().nullable().optional(),
  parent_id: z.string().nullable().optional(),
  permalink: z.string().nullable().optional()
}).passthrough();

const redditSearchShape = {
  source: z.enum(['arctic_shift', 'pullpush', 'web_discovery']).optional().describe('Which backend served this result — an archive, or web discovery (site-restricted web search hydrated from the archive) for Reddit-wide keyword search'),
  mode: z.string().optional(),
  query: z.string().nullable().optional(),
  subreddit: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  link_id: z.string().optional().describe('Present in thread mode'),
  count: z.number().optional(),
  results: z.array(z.union([redditPostShape, redditCommentShape])).optional().describe('posts/comments modes'),
  discovered: z.number().optional().describe('web_discovery: how many post ids the site-restricted web search surfaced before archive hydration'),
  posts_searched: z.number().optional().describe('web_discovery comments mode: how many discovered posts had their comments searched before limit was reached'),
  window_applied: z.string().optional().describe('arctic_shift comments mode: the after-window ("7d"/"3d"/"1d") the search was narrowed to after the full-history search timed out; absent when the caller set after or no narrowing was needed'),
  post: redditPostShape.nullable().optional().describe('thread mode: the post itself'),
  comments: z.array(z.unknown()).optional().describe('thread mode: nested comment tree ({...comment, replies:[...]}); a collapsed branch appears as a {more_count, more_ids} stub, where more_count is how many comments it hides, replies included, and more_ids lists only the hidden direct replies, so more_ids can be shorter than more_count'),
  comment_count: z.number().optional().describe('thread mode: comments in `comments` at every depth, stubs excluded; at most limit'),
  comments_collapsed: z.number().optional().describe('thread mode: the sum of every stub\'s more_count, i.e. comments the source holds for this thread that the response leaves out. comment_count + comments_collapsed is what the source holds; post.num_comments is Reddit\'s own total from when the post was read, so it can be higher (deleted, removed or not yet archived comments) or lower (comments made after that read)'),
  fallback_used: z.string().optional().describe('Present when the primary archive failed and the fallback served the result'),
  notes: z.array(z.string()).optional().describe('Data-provenance caveats (archive freshness, coverage gaps)'),
  checkedAt: z.string().optional(),
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── search_web ──────────────────────────────────────────────────────────────

const searchWebResultShape = z.object({
  title: z.string().optional(),
  link: z.string().optional(),
  snippet: z.string().optional(),
  displayLink: z.string().optional(),
  formattedUrl: z.string().optional(),
  htmlSnippet: z.string().optional(),
  pagemap: z.record(z.unknown()).optional(),
  metadata: z.record(z.unknown()).optional()
}).passthrough();

// The batch form (5.1): one entry per query, in the order they were given.
// Each carries the same fields a single-query call returns, plus the query
// itself — or `error` when that one query failed and the others did not.
const searchWebBatchEntryShape = z.object({
  query: z.string().optional(),
  error: z.string().optional().describe('Present when this query failed; the other queries in the batch are unaffected'),
  results: z.array(searchWebResultShape).optional()
}).passthrough();

const searchWebShape = {
  query: z.string().optional(),
  queries: z.array(z.string()).optional().describe('Batch form: the queries that ran, in order'),
  count: z.number().optional().describe('Batch form: how many queries ran'),
  results_by_query: z.array(searchWebBatchEntryShape).optional().describe('Batch form: one entry per query, in order'),
  effective_query: z.string().optional().describe('Present when query expansion changed the query actually used'),
  expanded_queries: z.array(z.string()).optional().describe('Present only when the original query returned nothing: the queries searched, in order - the original, then its expanded form'),
  results: z.array(searchWebResultShape).optional(),
  total_results: z.union([z.string(), z.number()]).nullable().optional().describe('The backend\'s total match count; null when it reports none (Brave Search API)'),
  search_time: z.number().optional(),
  offset: z.number().optional(),
  limit: z.number().optional(),
  next_offset: z.number().optional().describe('The offset to pass for the next page. Duplicates removed from this page are replaced from further down the provider\'s results, so it can be larger than offset + limit. For provider "searxng", offsets count items in SearXNG\'s result list'),
  cached: z.boolean().optional(),
  provider: z.object({
    name: z.string().optional(),
    backend: z.string().optional(),
    note: z.string().optional(),
    instanceUrl: z.string().nullable().optional()
  }).passthrough().optional(),
  localization: z.object({
    applied: z.boolean().optional(),
    countryCode: z.string().optional(),
    language: z.string().optional(),
    searchDomain: z.string().optional(),
    geoTargeting: z.boolean().optional()
  }).passthrough().nullable().optional(),
  processing: z.object({
    ranking: z.record(z.unknown()).nullable().optional(),
    deduplication: z.record(z.unknown()).nullable().optional(),
    query_expansion: z.record(z.unknown()).nullable().optional().describe('{original_query, used_query, search_attempts} when the original query returned nothing and its expanded form was searched too; null otherwise'),
    localization_applied: z.boolean().optional()
  }).passthrough().optional(),
  redaction: redactionShape,
  warnings: z.array(z.string()).optional().describe('Notes on this result; over max_inline_chars, where the full result is kept and how to read it'),
  ...resultHandleShape,
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── extract_structured ───────────────────────────────────────────────────────

const extractStructuredShape = {
  success: z.boolean().optional().describe('False when the extraction errored, or a required field came back missing, empty, or in the wrong shape'),
  url: z.string().optional(),
  data: z.record(z.unknown()).optional().describe('Extracted fields matching the requested schema; every requested field is present, null when not found'),
  missing_fields: z.array(z.string()).optional().describe('Requested schema fields no extraction method found on the page; each is present in data as null'),
  extraction_method: z.string().optional().describe('"llm" | "css_fallback" | "keyword_fallback" | "none"'),
  provider: z.string().optional().describe('LLM provider that produced the data ("ollama" | "openai" | "anthropic"); present when extraction_method is "llm"'),
  model: z.string().optional().describe('Model that produced the data, e.g. "gemma3:12b"; present when extraction_method is "llm"'),
  confidence: z.number().optional().describe('0-1: method and validation, scaled by the share of requested fields filled and, for "llm", the share of short string values found in the page'),
  schema_used: z.record(z.unknown()).optional(),
  processingTime: z.number().optional(),
  error: z.string().optional(),
  validation: z.object({
    valid: z.boolean().optional(),
    errors: z.array(z.string()).optional()
  }).passthrough().optional(),
  extractionNotes: z.array(z.string()).optional(),
  provenance: z.object({
    enabled: z.boolean().optional().describe('Whether the numeric provenance guard ran'),
    verified: z.number().optional().describe('Numeric values found literally in the page source'),
    nulled: z.number().optional().describe('Values replaced with null: numbers the source does not contain, and string fields whose value cannot be what the field names'),
    unverified: z.array(z.object({
      path: z.string().optional().describe('Path to the field, e.g. configurations[2].price'),
      value: z.unknown().optional().describe('The value that was removed'),
      reason: z.string().optional().describe('"not_found_in_source" | "not_a_version" (a version field with no number, e.g. "latest") | "not_an_identifier" (a sku/isbn/gtin/upc/ean/mpn field holding a phrase)')
    }).passthrough()).optional(),
    skipped: z.string().optional().describe('"empty_source" when there was nothing to check against')
  }).passthrough().optional(),
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── crawl_deep ────────────────────────────────────────────────────────────────

const crawlDeepPageShape = z.object({
  url: z.string().optional(),
  depth: z.number().optional(),
  title: z.string().optional(),
  links_count: z.number().optional(),
  content_length: z.number().optional(),
  timestamp: z.union([z.string(), z.number()]).optional(),
  content: z.string().optional(),
  truncated: z.boolean().optional(),
  metadata: z.unknown().optional()
}).passthrough();

const crawlDeepShape = {
  success: z.boolean().optional().describe('False only when the crawl was cancelled via elicitation decline'),
  error: z.string().optional(),
  url: z.string().optional(),
  crawl_depth: z.number().optional(),
  pages_attempted: z.number().optional().describe('URLs the crawl tried: pages_crawled + error_count'),
  pages_crawled: z.number().optional().describe('Pages fetched and returned in results'),
  pages_found: z.number().optional().describe('Same as pages_crawled; kept for existing clients'),
  error_count: z.number().optional().describe('URLs that failed; one entry each in errors[]'),
  duration_ms: z.number().optional(),
  pages_per_second: z.number().optional(),
  results: z.array(crawlDeepPageShape).optional(),
  errors: z.array(z.unknown()).optional(),
  stats: z.unknown().optional(),
  site_structure: z.object({
    total_pages: z.number().optional().describe('Equals pages_crawled; failed URLs are not counted'),
    depth_distribution: z.record(z.number()).optional()
      .describe('Pages per crawl depth (links from the start URL)'),
    path_depth_distribution: z.record(z.number()).optional()
      .describe('Pages per URL path-segment depth'),
    path_patterns: z.record(z.number()).optional(),
    file_types: z.record(z.number()).optional(),
    subdomains: z.array(z.string()).optional()
  }).passthrough().optional(),
  domain_filter_config: z.unknown().nullable().optional(),
  link_analysis: z.unknown().nullable().optional(),
  session: z.object({
    enabled: z.boolean().optional(),
    cookies_captured: z.number().optional()
  }).passthrough().optional(),
  crawled_at: z.string().optional().describe('When the pages were actually fetched (ISO 8601)'),
  cached: z.boolean().optional().describe('True when this response was replayed from an earlier crawl rather than crawled now; crawled_at gives its age'),
  redaction: redactionShape,
  warnings: z.array(z.string()).optional().describe('Notes on this result; over max_inline_chars, where the full result is kept and how to read it'),
  ...resultHandleShape,
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── read_result ───────────────────────────────────────────────────────────────

const readResultMatchShape = z.object({
  offset: z.number().optional().describe('Index of the match in the view'),
  length: z.number().optional(),
  context_offset: z.number().optional().describe('Index of the first character of context in the view'),
  context: z.string().optional().describe('Verbatim text around the match: view.slice(context_offset, context_offset + context.length)')
}).passthrough();

const readResultShape = {
  handle: z.string().optional(),
  tool: z.string().optional().describe('The tool that produced the stored result'),
  operation: z.enum(['slice', 'search', 'lines', 'json_path']).optional(),
  view: z.enum(['text', 'json']).optional(),
  view_path: z.string().nullable().optional(),
  total_chars: z.number().optional().describe('Length of the full view'),
  expires_at: z.string().optional(),
  offset: z.number().optional().describe('slice: first character returned'),
  length: z.number().optional().describe('slice: characters returned'),
  text: z.string().optional().describe('slice: verbatim view.slice(offset, offset + length)'),
  has_more: z.boolean().optional().describe('slice/lines: more follows the returned range'),
  query: z.string().optional(),
  matches: z.array(readResultMatchShape).optional().describe('search: matches with 200 chars of context each side'),
  total_matches: z.number().optional(),
  first_line: z.number().optional(),
  line_count: z.number().optional(),
  total_lines: z.number().optional(),
  char_offset: z.number().optional().describe('lines: view offset of the first returned line'),
  lines: z.array(z.string()).optional(),
  path: z.string().optional(),
  value: z.unknown().optional().describe('json_path: the subtree; null with a preview when it is over max_inline_chars'),
  value_chars: z.number().optional(),
  preview: z.string().optional(),
  truncated: z.boolean().optional().describe('search: more matches than returned; json_path: value replaced by a preview'),
  warnings: z.array(z.string()).optional(),
  _cost: costShape,
  cache: cacheShape,
  next_step: nextStepShape
};

// ── Export ────────────────────────────────────────────────────────────────────

export const OUTPUT_SCHEMAS = {
  scrape: scrapeShape,
  map_site: mapSiteShape,
  serp_rank: serpRankShape,
  reddit_search: redditSearchShape,
  search_web: searchWebShape,
  extract_structured: extractStructuredShape,
  crawl_deep: crawlDeepShape,
  read_result: readResultShape
};

export default OUTPUT_SCHEMAS;

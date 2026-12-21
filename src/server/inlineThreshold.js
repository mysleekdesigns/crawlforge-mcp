/**
 * inlineThreshold — the one declaration (G5) of `max_inline_chars` and of
 * the rule that turns an oversized tool result into a preview plus a
 * result_handle for read_result (Phase 2).
 *
 * Applied by withAuth after a successful handler run and before `_cost`
 * injection, for the tools listed in INLINE_THRESHOLD_TOOLS only. Internal
 * (website REST proxy) requests are never shaped here — the website applies
 * its own threshold with its own store.
 */

import { z } from 'zod';

export const DEFAULT_MAX_INLINE_CHARS = 40000;

export const MAX_INLINE_CHARS_PARAM = {
  max_inline_chars: z.number().int().min(1000).max(10_000_000).optional().describe("Largest result to return inline, in characters of its JSON. Over it, the call returns a preview plus a result_handle for read_result instead of the whole result (default 40,000; env CRAWLFORGE_MAX_INLINE_CHARS)")
};

/**
 * Per-tool rule. `textPaths` are dotted paths tried in order; the first one
 * holding a string becomes the text view the preview and read_result work
 * on. An empty list means the pretty-printed JSON is the view. `keep` names
 * top-level fields carried inline past the scalar filter (keepNamedFields).
 * `contentKey` names the object whose small fields other than the view stay
 * inline (keepSmallContentFields; default `content`, where every text path is
 * left out). `when` gates on params.
 * extract_embedded_state has a shape of its own (shapeEmbeddedState below).
 */
/** The browser_session operations that hand back content worth shaping. */
export const BROWSER_SESSION_CONTENT_OPERATIONS = new Set(['snapshot', 'act', 'read']);

/**
 * The track_changes operations that return a list, a report or a diff; the
 * others return one baseline or one monitor's id and stay whole. compare was
 * left out until a Hacker News compare with max_inline_chars:4000 came back
 * as about 15 KB inline (live sweep 4.2, 2026-10-20).
 */
const TRACK_CHANGES_SHAPED_OPERATIONS = new Set([
  'compare', 'get_history', 'export_history', 'list_scheduled_monitors', 'get_dashboard', 'generate_trend_report'
]);

export const INLINE_THRESHOLD_TOOLS = Object.freeze({
  scrape: { textPaths: ['content.markdown', 'content.text', 'content.html', 'content.rawHtml'], truncate: true },
  // The headers object is what a status/header check asked for; the scalar
  // filter dropped it from every truncated result (live sweep 6.9).
  fetch_url: { textPaths: ['body'], truncate: true, keep: ['headers'] },
  extract_content: { textPaths: ['content.markdown', 'content.text', 'content.html', 'content.cleanedHTML'], truncate: true },
  crawl_deep: { textPaths: [], truncate: true },
  batch_scrape: { textPaths: [], truncate: true },
  // A page of 25 markdown results is the same payload batch_scrape shapes;
  // an async job's page came back as 111 KB whole (R20, 2026-09-07).
  get_batch_results: { textPaths: [], truncate: true },
  stealth_mode: { textPaths: ['content.markdown', 'content.text', 'content.html'], truncate: true, when: (params) => params?.operation === 'scrape' },
  // `keep` names the reports that stay inline past the scalar filter
  // (keepNamedFields): a walled Guardian chain over 40,000 chars lost
  // `blocked`, `navigations` and every action's outcome (2026-10-03). A
  // json-only result reads its page text from content.json.finalContent.text,
  // and keeps the selectors' `extracted` values inline (fix plan 6.2). The
  // REST route (scrape_with_actions/route.ts) names the same two lists.
  scrape_with_actions: {
    textPaths: ['content.markdown', 'content.text', 'content.html', 'content.json.finalContent.text'],
    truncate: true,
    keep: ['error', 'blocked', 'content.json.extracted', 'consent', 'navigations', 'actionResults']
  },
  // `read` hands back the same content shape scrape_with_actions does, and was
  // the one content-returning tool with no cap: a read of the World War II
  // article returned 541,308 characters inline where scrape returned 42,259
  // (2026-09-12). The operations, the paths and their order are the REST
  // route's (src/app/api/v1/tools/browser_session/route.ts, CONTENT_OPERATIONS)
  // so the same call is shaped the same way whichever surface serves it; the
  // other four return a session id and an expiry and must not be shaped.
  browser_session: {
    textPaths: ['content.markdown', 'content.text', 'content.html', 'snapshot.tree'],
    truncate: true,
    keep: ['error', 'blocked', 'actionResults'],
    when: (params) => BROWSER_SESSION_CONTENT_OPERATIONS.has(params?.operation)
  },
  process_document: { textPaths: ['content.text'], truncate: true },
  deep_research: { textPaths: [], truncate: true },
  // Truncated since plan Phase 3.1: returned whole, producthunt.com and
  // zappos.com overflowed the client. Shaped by shapeEmbeddedState, which never
  // cuts inside a JSON value.
  extract_embedded_state: { textPaths: [], truncate: true },
  // The eight below had no cap at all (R24 4.3): a Shopify collection came
  // back from scrape_template as 124 KB inline. Each keeps the small reports
  // that say what the result is; the list itself is read with json_path.
  extract_links: { textPaths: [], truncate: true, keep: ['blocked', 'stealth'] },
  extract_metadata: { textPaths: [], truncate: true, keep: ['keywords', 'og_tags', 'twitter_tags', 'json_ld_type_counts'] },
  search_web: { textPaths: [], truncate: true, keep: ['queries', 'provider'] },
  scrape_template: { textPaths: [], truncate: true },
  map_site: { textPaths: [], truncate: true, keep: ['site_map', 'statistics'] },
  // A prose answer is the text view; a structured or missing one leaves the
  // JSON view, and the sources stay inline when they fit. `reason` too: a
  // degraded run's reason runs past the 200 characters kept unasked, and a
  // degraded:true with no reason says nothing (R25 follow-up, 2026-10-20).
  agent: { textPaths: ['answer'], truncate: true, keep: ['reason', 'evidence', 'search_results', 'provenance'] },
  // llms-full.txt is the large file and the view; llms.txt stays inline under
  // `files` when it fits. A json_path names either with brackets, e.g.
  // files["llms.txt"] (the key holds a ".").
  generate_llms_txt: {
    textPaths: ['files.llms-full.txt', 'files.llms.txt'],
    truncate: true,
    contentKey: 'files',
    keep: ['analysisStats', 'recommendations']
  },
  // A compare keeps what says whether and how the page changed; the diff
  // itself (details) is read with json_path. `operation` defaults to compare.
  track_changes: {
    textPaths: ['export.csv'],
    truncate: true,
    keep: ['pagination', 'timespan', 'summary', 'metrics', 'alerts', 'snapshot'],
    when: (params) => TRACK_CHANGES_SHAPED_OPERATIONS.has(params?.operation ?? 'compare')
  }
});

/** param -> env (an int of at least 1,000) -> default. */
export function resolveMaxInlineChars(params, env = process.env) {
  const fromParam = params?.max_inline_chars;
  if (Number.isInteger(fromParam) && fromParam >= 1000) return fromParam;
  const fromEnv = Number.parseInt(env?.CRAWLFORGE_MAX_INLINE_CHARS ?? '', 10);
  if (Number.isInteger(fromEnv) && fromEnv >= 1000) return fromEnv;
  return DEFAULT_MAX_INLINE_CHARS;
}

/**
 * Read a dotted path ("content.markdown") off an object; undefined when absent.
 * A key may hold dots itself ("files.llms.txt" is files["llms.txt"]): at each
 * level the longest run of segments that names an own key is taken.
 */
export function readDottedPath(object, dotted) {
  const segments = dotted.split('.');
  let current = object;
  let i = 0;
  while (i < segments.length) {
    if (current === null || typeof current !== 'object') return undefined;
    let j = segments.length;
    while (j > i + 1 && !Object.hasOwn(current, segments.slice(i, j).join('.'))) j--;
    current = current[segments.slice(i, j).join('.')];
    i = j;
  }
  return current;
}

/**
 * The text a preview and read_result operate on: the first configured path
 * holding a string, else the pretty-printed JSON of the whole result.
 * @returns {{ view: 'text'|'json', view_path: string|null, text: string }}
 */
export function resultTextView(resultObject, textPaths = []) {
  for (const path of textPaths) {
    const value = readDottedPath(resultObject, path);
    if (typeof value === 'string') return { view: 'text', view_path: path, text: value };
  }
  return { view: 'json', view_path: null, text: JSON.stringify(resultObject, null, 2) };
}

/**
 * The non-text fields of `content` small enough to stay inline: everything
 * except the text views (markdown, text, html, …) up to a quarter of the
 * inline budget each. Null when there is nothing to keep. `contentKey` is the
 * name `content` has in the result (generate_llms_txt's is `files`).
 */
export function keepSmallContentFields(content, textPaths = [], maxInline = DEFAULT_MAX_INLINE_CHARS, contentKey = 'content') {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return null;
  const prefix = `${contentKey}.`;
  const textLeaves = new Set(
    textPaths.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length))
  );
  const cap = Math.max(1000, Math.floor(maxInline / 4));
  const kept = {};
  for (const [key, value] of Object.entries(content)) {
    if (textLeaves.has(key) || value === undefined) continue;
    if (typeof value === 'string' && value.length > cap) continue;
    if (typeof value === 'object' && value !== null && JSON.stringify(value).length > cap) continue;
    kept[key] = value;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

/**
 * The fields a tool names in `keep`, each carried inline when its JSON fits a
 * quarter of the inline budget. A name may be a dotted path
 * ("content.json.extracted"); `kept` is keyed by the name as given, and
 * placeAt puts it back at its path. An actionResults list over that keeps
 * every entry without its `result` (a snapshot tree, an extracted value), so
 * which action ran and whether it worked stays inline.
 * @returns {{ kept: object|null, partial: string[], dropped: string[] }}
 */
export function keepNamedFields(resultObject, keys = [], maxInline = DEFAULT_MAX_INLINE_CHARS) {
  const cap = Math.max(1000, Math.floor(maxInline / 4));
  const kept = {};
  const partial = [];
  const dropped = [];
  for (const key of keys) {
    const value = readDottedPath(resultObject, key);
    if (value === undefined) continue;
    if (JSON.stringify(value).length <= cap) {
      kept[key] = value;
      continue;
    }
    if (key === 'actionResults' && Array.isArray(value)) {
      const slim = slimActionResults(value);
      if (JSON.stringify(slim).length <= cap) {
        kept[key] = slim;
        partial.push(key);
        continue;
      }
    }
    dropped.push(key);
  }
  return { kept: Object.keys(kept).length > 0 ? kept : null, partial, dropped };
}

/** The actionResults list without each entry's `result`. */
function slimActionResults(list) {
  return list.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const { result: _result, ...rest } = entry;
    return rest;
  });
}

/**
 * Set `value` at a dotted path of `target`, copying each object on the way so
 * nothing shared with the stored result is changed.
 */
function placeAt(target, dotted, value) {
  const keys = dotted.split('.');
  let node = target;
  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    node[key] = next !== null && typeof next === 'object' && !Array.isArray(next) ? { ...next } : {};
    node = node[key];
  }
  node[keys.at(-1)] = value;
}

/**
 * The longest prefix of `text` whose JSON-string form, quotes included, fits
 * in `budget` characters. A surrogate pair is never split.
 */
export function escapedPrefix(text, budget) {
  let used = 2;
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    const pair = code >= 0xd800 && code <= 0xdbff && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
    const cost = pair ? 2 : JSON.stringify(text[i]).length - 2;
    if (used + cost > budget) break;
    used += cost;
    i += pair ? 2 : 1;
  }
  return text.slice(0, i);
}

/**
 * Fit a truncated result into max_inline_chars, measured the way it is sent
 * (`measure`: the server's pretty JSON plus the `_cost` reserve). The envelope
 * is built without the preview first; while it is over the budget the largest
 * kept content field goes, then the named keep fields from the end of the keep
 * list (a whole actionResults list is slimmed before it goes). The preview
 * gets what is left: whole lines of a json view, an escaped-length prefix of a
 * text view, so it stays a prefix of the stored view. With nothing left it is
 * empty, and the hint says so. When even an envelope with every kept field
 * gone is over the budget (the hint, the handle and the `_cost` reserve
 * already fill max_inline_chars: 1000), nothing is dropped: dropping could
 * not bring it under, and the fields say what happened.
 *
 * @param {object} parts
 * @param {object} parts.base the scalars and the redaction report
 * @param {object|null} parts.contentFields keepSmallContentFields' result
 * @param {string} parts.contentKey
 * @param {string[]} parts.keep the tool's keep list, in order
 * @param {{kept: object|null, partial: string[], dropped: string[]}} parts.named
 * @param {{view: string, text: string}} parts.textView
 * @param {object} parts.tail result_handle .. expires_at, in order
 * @param {object[]} parts.warnings the result's own warnings
 * @param {(state: object) => string} parts.hintFor the hint for a state
 * @param {number} parts.maxInline
 * @param {(shaped: object) => number} parts.measure
 * @returns {object} the shaped result
 */
export function fitToBudget({ base, contentFields, contentKey, keep = [], named, textView, tail, warnings, hintFor, maxInline, measure }) {
  const content = { ...(contentFields ?? {}) };
  const kept = new Map(keep.filter((key) => named.kept && Object.hasOwn(named.kept, key)).map((key) => [key, named.kept[key]]));
  const partial = new Set(named.partial);
  const leftOut = [...named.dropped];

  const assemble = (preview, previewLength, empty) => {
    const shaped = { ...base };
    if (Object.keys(content).length > 0) shaped[contentKey] = { ...content };
    for (const [key, value] of kept) {
      // A field under a content field kept whole is already there.
      if (key.startsWith(`${contentKey}.`) && Object.hasOwn(content, key.split('.')[1])) continue;
      placeAt(shaped, key, value);
    }
    const state = { previewLength, empty, kept: [...kept.keys()], partial: [...partial], content: Object.keys(content), leftOut };
    return { ...shaped, preview, ...tail, warnings: [...warnings, hintFor(state)] };
  };

  // The hint states the preview's length; count it at its largest.
  const digits = String(textView.text.length);
  const size = (empty) => measure(assemble('', digits, empty));
  const shrink = (empty) => {
    while (size(empty) > maxInline) {
      const contentKeys = Object.keys(content);
      if (contentKeys.length > 0) {
        const largest = contentKeys.reduce((a, b) => (JSON.stringify(content[b]).length > JSON.stringify(content[a]).length ? b : a));
        delete content[largest];
        leftOut.push(`${contentKey}.${largest}`);
        continue;
      }
      const last = [...kept.keys()].at(-1);
      if (last === undefined) return;
      const value = kept.get(last);
      if (last === 'actionResults' && Array.isArray(value) && !partial.has(last)) {
        kept.set(last, slimActionResults(value));
        partial.add(last);
        continue;
      }
      kept.delete(last);
      partial.delete(last);
      leftOut.push(last);
    }
  };
  const previewIn = (empty) => {
    const room = maxInline - size(empty) + 2; // size() counted the empty preview's quotes
    if (room <= 2) return '';
    return textView.view === 'json' ? wholeLinePreview(textView.text, room) : escapedPrefix(textView.text, room);
  };

  const floor = () => {
    // Every field gone, and named in the hint as left out.
    const saved = { content: { ...content }, kept: new Map(kept), leftOut: leftOut.length };
    leftOut.push(...Object.keys(content).map((key) => `${contentKey}.${key}`), ...kept.keys());
    for (const key of Object.keys(content)) delete content[key];
    kept.clear();
    const smallest = size(true);
    Object.assign(content, saved.content);
    for (const [key, value] of saved.kept) kept.set(key, value);
    leftOut.length = saved.leftOut;
    return smallest;
  };
  if (floor() > maxInline) return assemble('', '0', true);

  shrink(false);
  const preview = previewIn(false);
  if (preview === '') {
    shrink(true);
    return assemble('', '0', true);
  }
  return assemble(preview, String(preview.length), false);
}

// generate_llms_txt's warnings are {type, message} objects; they are kept too.
function warningsOf(resultObject) {
  return Array.isArray(resultObject.warnings)
    ? resultObject.warnings.filter((w) => typeof w === 'string' || (w !== null && typeof w === 'object'))
    : [];
}

/**
 * @param {string} toolName
 * @param {object} resultObject — the parsed JSON result
 * @param {object} params — the tool params (max_inline_chars, url, operation)
 * @param {{ store: import('../core/ResultStore.js').ResultStore, env?: object, reserve?: number }} deps
 * @returns {{ result: object, stored: boolean }}
 */
export function applyInlineThreshold(toolName, resultObject, params, { store, env = process.env, reserve = COST_BLOCK_RESERVE }) {
  const unchanged = { result: resultObject, stored: false };
  const config = INLINE_THRESHOLD_TOOLS[toolName];
  if (!config || (config.when && !config.when(params))) return unchanged;
  if (!resultObject || typeof resultObject !== 'object' || Array.isArray(resultObject)) return unchanged;

  const maxInline = resolveMaxInlineChars(params, env);
  const json = JSON.stringify(resultObject);
  if (json.length <= maxInline) return unchanged;

  const { view, view_path, text } = resultTextView(resultObject, config.textPaths);

  let handle;
  try {
    handle = store.put(toolName, resultObject, {
      meta: { view, view_path, url: resultObject.url ?? params?.url ?? null }
    });
  } catch {
    return {
      result: { ...resultObject, warnings: [...warningsOf(resultObject), 'result could not be stored; returned inline'] },
      stored: false
    };
  }

  const expires_at = new Date(Date.now() + store.ttlMs).toISOString();
  const viewDesc = view === 'text' ? `the ${view_path} text` : 'the pretty-printed JSON';
  const readWith = 'read it with read_result (1 credit) - operation "search" (query), "slice" (offset, length), "lines" or "json_path" (path) - and do not fetch the page again';

  if (toolName === 'extract_embedded_state') {
    return { result: shapeEmbeddedState(resultObject, { json, text, maxInline, handle, expires_at, readWith, reserve }), stored: true };
  }

  // Under `content` every text format is left to read_result; under a named
  // contentKey (generate_llms_txt's `files`) only the view is, so the short
  // llms.txt stays inline beside a preview of llms-full.txt.
  const contentKey = config.contentKey ?? 'content';
  const contentFields = keepSmallContentFields(resultObject[contentKey], config.contentKey ? [view_path] : config.textPaths, maxInline, contentKey);
  const named = keepNamedFields(resultObject, config.keep, maxInline);

  const base = {};
  for (const [key, value] of Object.entries(resultObject)) {
    if (key === 'warnings') continue;
    if (value === null || typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.length <= 200)) {
      base[key] = value;
    }
  }
  // redact_pii's report is an object, so the scalar filter above drops it —
  // and the caller was charged for it. Carry it through like warnings.
  if (resultObject.redaction && typeof resultObject.redaction === 'object') {
    base.redaction = resultObject.redaction;
  }
  // The query-scoped formats live beside the page text under `content`
  // (highlights, answer, json, metadata, links). They are the small, exact
  // answer the caller paid for, and truncating the markdown must not drop
  // them: an nhs.uk scrape with highlights and a question came back as a
  // markdown preview and nothing else (R21, 2026-09-09). Every non-text
  // `content` field that fits a quarter of the inline budget is kept, as far
  // as the budget allows (fitToBudget).
  const hintFor = ({ previewLength, empty, kept, partial, content, leftOut }) => {
    const keptNames = [
      ...kept.filter((key) => !partial.includes(key) && !(key.startsWith(`${contentKey}.`) && content.includes(key.split('.')[1]))),
      ...content.map((key) => `${contentKey}.${key}`)
    ];
    const keptDesc = [
      keptNames.length > 0 ? `; ${keptNames.join(', ')} kept inline` : '',
      partial.includes('actionResults') ? '; actionResults kept without each action\'s result (json_path "actionResults[<i>].result" reads one)' : '',
      leftOut.length > 0 ? `; left out to fit, read each with json_path: ${leftOut.map((key) => `"${key}"`).join(', ')}` : ''
    ].join('');
    const previewDesc = empty
      ? `the preview is empty, as the fields kept inline fill max_inline_chars (${text.length} chars of ${viewDesc} in total)`
      : `preview holds the first ${previewLength} chars of ${viewDesc} (${text.length} chars in total)`;
    return `Result is ${json.length} chars as JSON, over the inline limit of ${maxInline}; ${previewDesc}${keptDesc} and the full result is kept for 1 hour under result_handle ${handle}: ${readWith}.`;
  };

  const shaped = fitToBudget({
    base,
    contentFields,
    contentKey,
    keep: config.keep,
    named,
    textView: { view, text },
    tail: { result_handle: handle, total_chars: text.length, view, view_path, truncated: true, expires_at },
    warnings: warningsOf(resultObject),
    hintFor,
    maxInline,
    // Sent pretty-printed, with the `_cost` block withAuth adds after shaping.
    measure: (candidate) => JSON.stringify(candidate, null, 2).length + reserve
  });
  return { result: shaped, stored: true };
}

/**
 * Room for the `_cost` block withAuth adds to the text after shaping:
 * pretty-printed, projected/actual/remaining_credits and the projection
 * note, whose longest form for extract_embedded_state (escalate:true) is
 * about 200 chars, about 340 in all.
 */
export const COST_BLOCK_RESERVE = 400;

/**
 * Extra room when the call went through the page cache: the `cache` block
 * with its hit note (~250 chars) and the longer projection note (~70 chars).
 * withAuth passes it only then, so other calls keep their preview budget.
 */
export const CACHE_BLOCK_RESERVE = 350;

/** Object.keys(data) for a plain object, "array(<n>)" for an array, null otherwise. */
export function embeddedDataKeys(data) {
  if (Array.isArray(data)) return `array(${data.length})`;
  if (data !== null && typeof data === 'object') return Object.keys(data);
  return null;
}

/**
 * The longest run of whole lines from the start of `text` whose JSON-string
 * form fits in `budget` characters. A line that does not fit ends the preview,
 * so it never stops inside a value; with a budget too small for the first
 * line it is empty.
 */
export function wholeLinePreview(text, budget) {
  const room = budget - 2; // the string's own quotes
  let used = 0;
  let end = 0;
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf('\n', start);
    const stop = newline === -1 ? text.length : newline;
    // A line's escaped length, plus the escaped newline that joins it to the last.
    const cost = JSON.stringify(text.slice(start, stop)).length - 2 + (end > 0 ? 2 : 0);
    if (used + cost > room) break;
    used += cost;
    end = stop;
    start = stop + 1;
  }
  return text.slice(0, end);
}

/**
 * extract_embedded_state over the limit (plan Phase 3.1). What stays inline is
 * everything that says what the page carries — url, path, bytes, the whole
 * `found` list, data_keys, the escalation report and window_state's list —
 * then a preview of the pretty-printed JSON cut at a line boundary. The
 * preview gets whatever max_inline_chars leaves after the rest, measured the
 * way withAuth sends it — pretty-printed, with COST_BLOCK_RESERVE held back
 * for the `_cost` block it adds after shaping — so the text the client
 * receives stays within the limit whenever the rest fits. The full result is
 * under the handle for read_result json_path. The REST route shapes it the
 * same way, measured as the compact JSON it sends; keep the two in step.
 */
function shapeEmbeddedState(resultObject, { json, text, maxInline, handle, expires_at, readWith, reserve = COST_BLOCK_RESERVE }) {
  const dataKeys = embeddedDataKeys(resultObject.data);
  const firstKey = Array.isArray(dataKeys) && dataKeys.length > 0 ? dataKeys[0] : null;
  const example = firstKey && /^[A-Za-z_$][\w$]*$/.test(firstKey) ? ` Read one payload with operation "json_path", path "data.${firstKey}".` : '';
  const hint = `Result is ${json.length} chars as JSON, over the inline limit of ${maxInline}; preview holds the pretty-printed JSON up to the last whole line that fits (${text.length} chars in total), data_keys lists the top-level keys of data, and the full result is kept for 1 hour under result_handle ${handle}: ${readWith}.${example} Or re-run with path, or keys_only:true, to ask for less.`;

  const shaped = {};
  for (const key of ['url', 'path', 'bytes', 'found']) {
    if (key in resultObject) shaped[key] = resultObject[key];
  }
  shaped.data_keys = dataKeys;
  if ('escalated' in resultObject) shaped.escalated = resultObject.escalated;
  if (resultObject.stealth) shaped.stealth = resultObject.stealth;
  if (resultObject.window_state && typeof resultObject.window_state === 'object') {
    shaped.window_state = { note: resultObject.window_state.note, found: resultObject.window_state.found };
  }
  const tail = {
    result_handle: handle,
    total_chars: text.length,
    view: 'json',
    view_path: null,
    truncated: true,
    expires_at,
    warnings: [...warningsOf(resultObject), hint]
  };
  // The preview's value is one line of the pretty-printed text and escapes
  // the same way there as in compact JSON; `""` is its empty value's quotes.
  const envelope = JSON.stringify({ ...shaped, preview: '', ...tail }, null, 2).length + reserve;
  const preview = wholeLinePreview(text, Math.max(0, maxInline - envelope + 2));
  return { ...shaped, preview, ...tail };
}

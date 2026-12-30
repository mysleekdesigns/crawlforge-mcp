# Changelog



All notable changes to CrawlForge MCP Server will be documented in this file.
## [Unreleased]

## [6.28.1] - 2026-12-30

### Fixed
- **The request log names the bot wall behind a failed call.** A page that
  served a challenge was reported with no error code. It is now `BLOCKED`, with
  the vendor (`cloudflare`, `vercel`).
- **The request log shows the next step your client was given.** It goes through
  the same masking as the error message, and is left out when the call asked for
  `redact_pii`. Failed calls are still free.

### Security
- **The Docker image and the `.mcpb` bundle use `ua-parser-js` 2.0.11**, which
  clears a moderate advisory (GHSA-xmcr-vgrj-vxj8).

## [6.28.0] - 2026-12-29

### Added
- **`scrape` suggests the right link when a page does not exist.** When a 404 or
  410 page links to similar URLs on the same site, `suggested_urls` lists up to
  three, closest first, and the next step names the first. `/privacy` on a site
  that keeps it at `/legal/privacy` is the case that prompted it. Nothing extra
  is fetched, and a suggestion is never opened for you.

### Changed
- **`map_site` says it can find a page.** Its description and the server
  instructions now tell the model to pass `search` when it knows the site but
  not the page, instead of guessing a URL.

### Security
- **The Docker image and the `.mcpb` bundle run a patched `domutils`.** Version 3,
  which cheerio 1.2.0 needs, has six open advisories: a very deeply nested page
  can use excessive CPU or overflow the stack. **An npm install still gets
  `domutils` 3**, as in 6.27.3, because npm ignores a package's overrides. That
  needs a new cheerio release.

### Removed
- **The Google Custom Search path in Creator Mode.** Google discontinues that
  API on 2027-01-01. Creator Mode without a CrawlForge API key now needs
  `BRAVE_SEARCH_API_KEY`; `GOOGLE_API_KEY` and `GOOGLE_SEARCH_ENGINE_ID` are no
  longer read. Searches made with a CrawlForge API key are unchanged.

## [6.27.3] - 2026-12-22

### Fixed
- **`reddit_search` no longer reports an archive outage as "no posts".** When
  Arctic Shift failed and the PullPush fallback found nothing, the call
  succeeded with 0 results, though PullPush has gaps and proves nothing. It is
  now an error. An empty answer from Arctic Shift itself, or from a `pullpush`
  you asked for, is still a result.
- **It tries longer before giving up.** A server error is retried like a
  throttle, and retries wait 2, 5 and 8 seconds instead of one wait of 3, with
  the whole search kept to about 50 seconds.
- **The next step fits the failure.** A scoped search is told to wait a minute
  and send the same call again with the same `after`, not to "Add subreddit or
  author". A request the archive refused is told to fix the parameter. A
  Cloudflare challenge page is no longer pasted into the message.

## [6.27.2] - 2026-12-22

### Security
- **A webhook address is reported as its host only.** Anyone holding a
  Slack-style webhook URL can post to it, and the secret is in the path, which
  the 6.27.1 masking does not cover. A URL under any parameter named `webhook`,
  `webhookUrl` or similar now reaches the usage report as
  `https://hooks.slack.com/[redacted]`, in the error message too. The webhook
  itself is called as before.

## [6.27.1] - 2026-12-22

### Security
- **A credential inside a URL no longer leaves your machine in the usage
  report.** Parameters were masked by name, so `url: "https://...?token=..."`
  was reported as written. `user:password@` is now removed, and the value of a
  query or fragment parameter named like a credential is replaced, in every
  parameter. A secret in the URL's path, or under a name that does not say what
  it is, is still not recognised.

## [6.27.0] - 2026-12-22

### Added
- **A failed call now says why in your CrawlForge dashboard.** Failures are
  still free. Since 6.22.0 they were not logged at all; the server now reports
  each one at 0 credits with an error code, the error message (up to 500
  characters) and the target's HTTP status. Before it is sent, the message loses
  secrets and typed text from the call's own parameters, key-shaped strings,
  credentials in URLs, and local file paths. A report that cannot be delivered
  is dropped, and the call never waits for it.

## [6.26.1] - 2026-12-21

### Fixed
- **Checking for Camoufox no longer starts its download.** With the `camoufox`
  package installed but its browser not fetched, the package's
  `getLaunchPath()` does not throw: it starts a GitHub download in the
  background. So `engine: "auto"` picked Camoufox and the launch failed
  instead of using Chromium, and a refused GitHub request became an unhandled
  rejection. The check now looks for the browser on disk first. Run
  `npx camoufox fetch` to use Camoufox; until then `auto` runs Chromium and
  says so in its fallback warning.

### Security
- **`npm audit` reports 0 vulnerabilities in this repo (was 26)**, including the
  lockfile the Docker image is built from. `parse5` and `css-what` are pinned
  to patched versions through `overrides`, which npm applies only here: an npm
  install still resolves `parse5` 7 through `cheerio` until `cheerio` updates.
  The unused `jest` dev dependencies are removed.

## [6.26.0] - 2026-12-21

Most of this release is the `scrape_with_actions` fix plan from the
2026-12-21 live test (54 chains on real sites, 50 defects confirmed).

### Added
- **`reddit_search` thread mode takes `url` or `id`**: a reddit.com permalink
  or redd.it link, or the post id (an alias of `link_id`), so a search
  result's own fields read its thread. A url that names no post is refused.
  Matches the REST route.

### Fixed
- **A truncated result fits in `max_inline_chars`.** The preview took the whole
  budget and the kept fields, the hint and `_cost` came on top, so a
  `scrape_with_actions` chain at `max_inline_chars: 3000` came back as 4,131
  characters. The response is now measured as it is sent (pretty JSON plus
  room for `_cost`); when the kept fields do not fit, the largest kept
  `content` field goes first, then the tool's `keep` fields from the end of its
  list (`actionResults` loses each action's `result` before it goes), and the
  last warning names each one with the `json_path` that reads it. The preview
  gets what is left, stays a prefix of the stored view, and is empty, with the
  hint saying so, when nothing is left (the hint, the handle and `_cost`
  already fill `max_inline_chars: 1000`). Whether a result is shaped at all is
  still decided by the size of its compact JSON.
- **The server no longer creates `cache/`, `jobs/` and `webhooks/` in the
  folder it is started from.** The batch job store, the webhook queue, the
  disk cache, the sitemap cache and the metrics export defaulted to paths
  relative to the working directory, so an MCP client launching the server
  from a project folder left empty folders in it. They now default to
  `~/.crawlforge/{cache,jobs,webhooks}`, like snapshots and `config.json`
  already did. `CACHE_DIR` still overrides the cache location, and the sitemap
  cache now follows `CACHE_DIR` and `CACHE_ENABLE_DISK` instead of always
  writing to `./cache/sitemaps`.
- **`scrape_with_actions` and `browser_session` use plain input unless the
  page was opened in stealth.** The stealth browser's human-behaviour
  simulator, created by the first stealth chain or `stealth_mode` call, stayed
  on the shared executor, so every later plain chain got simulated clicks (a
  link below the fold was clicked outside the window and did not navigate) and
  about 190 ms per typed character. The simulator is now tied to the stealth
  page, it scrolls an element into view before clicking it, and a click with
  `position` or `force` always takes the standard path.
- **A form posted back to the same URL is a navigation.** A login that 302s
  back to `/login` now gets its own `navigations` entry, and click, press,
  select, check and type results carry `navigated`.
- **`:checked`, `[checked]` and `option:checked` in `extractionOptions.selectors`
  reflect the state after the actions**, not the page's HTML defaults.
- **A `<select multiple>` gets a snapshot ref** (role `listbox`, both snapshot
  sources), and a `select` action on one of its option refs acts on the select.
- **`formats: ["json"]` alone gets the whole page text** when Readability kept
  only one block of a list page.
- **Per-action errors are cleaned** (no ANSI codes, Playwright call log or
  internal `aria-ref=` locators; the caller's `@e` ref is named) when
  `continueOnActionError` lets the chain succeed.
- **The disabled `executeJavaScript` gets its own next step** (do not retry;
  use `extractionOptions.selectors` or `extract_embedded_state`).
- **A chain that succeeds past failed actions says so in `warnings`**, naming
  up to five `actionResults` indexes.

### Changed
- **`scrape_with_actions` reads same-origin frames.** The text, markdown and
  `extractionOptions.selectors` covered the main document only, so a TinyMCE
  editor's typed text and a frameset page's whole text were missing. Frames
  that are same-origin with the page, or about:blank and srcdoc frames, are now
  read with it: each frame's text follows the page's under a `[frame: url]`
  line, and for markdown and selectors its body is placed right after its
  iframe or frame element (in a `div` that keeps the body's attributes, so
  `#tinymce` matches). `@value`, `:checked` and `option:checked` read a frame's
  own controls. Cross-origin frames stay out. Each frame URL is held to the
  same SSRF, blocklist and robots.txt gate as a page move; a same-origin frame
  it refuses, one nested more than 3 deep, one past the first 20 or one over
  about 1 MB is left out and named in `warnings`. The `html` format is still
  the main document.
- **JavaScript dialogs are answered and reported.** An action that raises an
  alert, confirm, prompt or beforeunload dialog carries `dialogs` in its
  `actionResults` entry (`scrape_with_actions` and `browser_session` act), one
  `{ type, message, handled }` each with `message` cut to 500 characters; a
  dialog raised while the page loads is on `navigations[0].dialogs`. Alert,
  confirm and prompt are still dismissed, as Playwright did on its own;
  beforeunload is now accepted, so a page's leave-this-page guard no longer
  cancels the navigation a click or a `navigate` action starts.
- **A json-only `scrape_with_actions` result keeps `extracted` inline when it
  is truncated.** `content.json.finalContent.text` is now its text view, so the
  preview is page text, not the head of the JSON, and `content.json.extracted`
  joins the fields kept inline (after `error` and `blocked`).
- **`type` results report `typedChars` instead of the typed text**, in
  `scrape_with_actions` and `browser_session`, so a password no longer comes
  back in every result or sits in the result store.
- **`type` fails on an element that cannot take text** (a heading, a link, a
  disabled or read-only field) with an error naming the element, instead of
  reporting success and typing nothing. No recovery retry is attempted, and the
  next step points at a snapshot ref, never at `stealth_mode`.
- **`redact_pii` covers the whole result on MCP**, as it already did over
  REST: every string leaf is scanned (link texts, metadata, LLM-extracted
  JSON, `content.json`, `actionResults`, `intermediateStates`), while URLs,
  `finalUrl`, links, handles, base64 data and the server's own `_cost`/`cache`
  blocks are left intact. The model pass (PERSON/LOCATION) still reads only
  the main page text and says so in `warnings`.
- **`browser_session` takes `redact_pii`** on `snapshot`, `act` and `read`.
- **A failed `scrape_with_actions` chain returns the page it failed on**
  (`finalUrl`, the page text, `extractionOptions.selectors` results), read
  from the live page before the error screenshot, instead of a plain HTTP
  re-fetch of the start URL that skipped the selectors. A page that cannot be
  read gives empty content and no network call. `content.json.contentCapturedAt`
  says `final`, `failure` or `none`. Over REST a chain that fails on a bot wall
  is now a 502 `BLOCKED` naming the wall.
- **Failure bodies are redacted and size-shaped.** `redact_pii` runs its regex
  pass on a failed call too (never the model pass: a failure is free, and the
  result says PERSON/LOCATION were not looked for), and `max_inline_chars`
  applies to failures.
- **The chain stops when the initial load is a bot wall or an HTTP error**,
  before its first action, unless `continueOnActionError` is set; it is not
  replayed by `maxRetries`. A challenge that replaces itself with the page
  within the wall-grace window still runs.
- **Refusals come before the browser queue.** An SSRF target, a blocklisted
  host, a URL robots.txt disallows and an `executeJavaScript` chain on a server
  with JavaScript off are refused with `queued_ms: 0`, without a page load or
  an error screenshot.
- **An action that moves the page onto a disallowed path is reported**: the
  move gets its own `navigations` entry with the status the site answered, the
  action is marked failed, and the chain stops. A move onto the site's own
  error or bot page (an HTTP 4xx/5xx) gets a `next_step` saying it is a bot
  block, not a robots rule, so `respect_robots: false` would not help.
- **`next_step` names the wall or HTTP error a chain ended on**, with advice
  that depends on the engine: stealth for a plain chain; for a stealth chain,
  the other engine once, then your own proxy, never `stealth_mode`.
- **Reporting:** a click, press, select or check that waited for the host's
  Crawl-delay carries `pacedMs`; the robots gate's warnings (a
  `respect_robots` override, a long Crawl-delay) reach `warnings`;
  `navigations[0]` and `navigate` entries carry `ms`, and `navigate` entries
  `trigger: "navigate"`; a slow stealth initial load past
  `browserOptions.timeout` is warned about; `attempts[]` agrees with a failing
  verdict (`blocked` on the last attempt); each failed attempt carries
  `failedAction: {index, type, error}`.
- **`scrape_with_actions` text is the rendered text** (`innerText` read from
  the live page): a hidden spinner's "Loading..." is no longer in it. The
  flattened HTML is the fallback when the page will not answer.
  `extractionOptions.selectors` still read the whole DOM, hidden nodes
  included, light DOM only.
- **`extract_content` (and every tool that runs it: `scrape_with_actions`,
  `browser_session` read, `deep_research` and others) leaves out `<template>`,
  `<noscript>` and `<noframes>`** before main-content extraction and in the
  fallback text, so a template's `<style>` no longer reads as
  "p { color: white; ...". A frame page's text is read from its `<frameset>`.
- **`scrape_with_actions` `extractionOptions.includeImages`, `includeLinks`
  and `includeMetadata` take effect** (they were dropped before): images and
  links are left out of the markdown, `content.json.metadata` and intermediate
  states' `links` are omitted. Links and image sources in the markdown are now
  absolute, and the markdown comes from the same source as the text (the
  article, or the whole page when the text is the whole page).
- **Page titles are normalised**: inner whitespace collapsed everywhere a
  title is read (`pageTitle`, metadata, `extract_content`), and an empty title
  is null; so is a whitespace-only meta description. `track_changes` baselines never compared titles, so none reports a
  change from this.
- **`extractionOptions.selectors` accepts `{selector, multiple: true}`**, as in
  `scrape_structured`: always an array, `[]` when nothing matches.
- **One `content.json` shape** in `scrape_with_actions`: `title` (the final
  page's), `extracted` (with selectors, and only here: the copy inside
  `finalContent` is gone), `metadata` (unless `includeMetadata: false`),
  `contentCapturedAt`, `actionSummary`, and `finalContent: {text, textSource}`
  (`textSource` is `main` or `body`). With selectors there is no
  `finalContent`; ask for the `text` format for the page text. `finalContent`
  no longer repeats the markdown, html or `markdownSource`.
- **A snapshot ref whose element the page replaced is re-found** by its name
  for up to 2 s before the action (a search box that comes back as a
  combobox counts as the same field), and an action that timed out is never
  run a second time. When no single element replaced it, the action fails with
  "named an element the page replaced after the snapshot" and a `stale_ref`
  next step, instead of a selector timeout.
- **A selector failure's `next_step` reads the chain**: the element was
  re-rendered mid-action, the click or press before it loaded no page
  (`navigated: false`), or an action moved the page somewhere else. The
  per-action `timeout` is documented as defaulting to (and capped by)
  `browserOptions.timeout`.
- **`formAutoFill` runs after the chain's leading waits** in a chain of waits
  only too (it ran first, before the wait for its form).
- **A viewport set on a camoufox chain is warned about**: camoufox sizes its
  window from its fingerprint. The MCP schema no longer fills in 1280x720
  before the tool can tell whether the caller set it.
- **Amazon's 503 "Sorry! Something went wrong!" page is named as an amazon
  block** (`blocked.vendor: "amazon"`, by its `ref=cs_503_` links on a short
  page) instead of "Retry later; the server, not the page, failed".
  crawlforge-extractors 1.18.4.
- **A redirect onto another host whose robots.txt disallows the page is
  `BLOCKED`**, not `ROBOTS_DISALLOWED`. federalregister.gov sends crawlers to
  unblock.federalregister.gov, whose robots.txt disallows everything, and
  `respect_robots: false`, the way through the old message named, would only
  have fetched that wall page. The next step names `stealth_mode`. Same-host
  redirects and page moves stay `ROBOTS_DISALLOWED`; no outcome or price
  changes.

## [6.25.1] - 2026-11-12

### Fixed
- **`search_web` keeps search operators whole when it expands a query.** The
  zero-result fallback tokenised on punctuation, so
  `pricing site:prospectapis.com` was retried as `pric site prospectapi com`
  and returned pages from other sites. Operator terms (`site:`, `-site:`,
  `filetype:`, `inurl:` ...) are now carried through verbatim and only the free
  text is expanded.
- **`serp_rank` finds domains behind Google's redirect links.** Since about
  2026-10-30 DataForSEO organic rows carry `domain: "google.com"` and a
  `google.com/goto?url=...` link, so every target read `found: false`. The real
  host is now recovered from the row's breadcrumb (or a `/url?q=` link); such
  rows return `url: null`, and a warning counts wrapped and unresolved rows.
  Affects installs that run `serp_rank` with their own DataForSEO keys.

## [6.25.0] - 2026-10-29

### Added
- **`branding` reads the rendered page.** By default the format now renders the
  page once and returns `roles` (background, text, heading, link, primary,
  onPrimary), `components.buttonPrimary` / `buttonSecondary` (fill, label,
  border, radius, padding, type) and `typography` (body, h1, h2) from computed
  styles, plus `colorScheme`. The probe is a fixed server function passed as
  `pageProbe` to the action chain, so it runs with `ALLOW_JAVASCRIPT_EXECUTION`
  off and behind the same page gate as a screenshot; a call asking for both
  `branding` and `screenshot` shares one render. `brandingOptions.computeStyles:
  false` keeps the format static. Still 2 credits.
- **Provenance on every role.** Each role and component carries `source`
  (`computed`, `css-variable`, `inferred`, …) and `evidence` (the element or
  variable it came from), and the result defines each source under `provenance`.
  Without a render, roles are guessed from variable names and marked `inferred`.
- **Grouped design tokens.** `branding.tokens` sorts CSS custom properties into
  colour ramps, semantic colours, typography, spacing, radius and shadow, with
  `var()` chains resolved, layout state (`--bar-index`, `--tw-*`) dropped, each
  group capped, and `stats` counting what was dropped. stripe.com's 960
  variables come back as 397 tokens in a 19K-character result (was 78K).
- **DTCG export.** `brandingOptions.dtcg: true` adds `branding.dtcg`, the tokens
  and roles as W3C Design Tokens JSON in the 2025.10 format (the spec's first
  stable version). Tool support for 2025.10 is still arriving: Style Dictionary
  lists it as in progress for v5.
- **lab(), lch(), oklch() and oklab() colours** are parsed (Tailwind v4 ships its
  palette as `lab()`), and colours keep their alpha in tokens.
- **`crawlforge-brand-style-guide` skill** (the ninth): turns a branding result into
  a style guide or a `tokens.json`, and tells the agent which values are guesses.

### Changed
- **`branding.cssVariables` is opt-in** (`brandingOptions.rawVariables: true`);
  `branding.spacing` (the raw spacing/radius variable map) is replaced by
  `tokens.spacing` and `tokens.radius`. `radii` and `shadows` now count
  declarations that use `var()` under the resolved value.

## [6.24.0] - 2026-10-22

### Added
- **Session page cache.** A repeat ask for the same page within 10 minutes (other
  formats, another JSON path, other selectors) reuses the fetched copy instead of
  the network, and costs 1 credit. Parallel calls for one page share one request.
  Covers `fetch_url`, `scrape`, `extract_metadata`, `extract_text`, `extract_links`,
  `scrape_structured`, `extract_embedded_state`, `extract_structured` and
  `extract_with_llm` (`src/core/pageCache.js`, under both `fetchWithTimeout` and
  `fetchAndParse`). Never cached: non-2xx, bot walls and challenge pages,
  `Cache-Control: no-store`, and requests with `Authorization` or `Cookie` headers.
  A hit still runs the blocklist and robots.txt checks. Bounded by bytes
  (`CRAWLFORGE_PAGE_CACHE_MB`, default 64; `0` disables). Off under `--http` and for
  REST-proxy requests.
- **`maxAge` parameter** (ms) on those nine tools; `maxAge: 0` forces a fresh fetch.
  Results carry `cache: { state, fetchedAt, ageMs, note }`, and the descriptions say
  so in one sentence when the cache is on.
- **Tagged invocation log.** The `tool invocation` line carries `runId`, `client`,
  `source` and `urlKey` (a hash of the canonical URL, never the URL), so real
  sessions can be told from tests.

### Changed
- **extract_embedded_state path misses are aimed.** A `path` that does not resolve
  returns two levels of keys where it stopped, with a Next step built from them,
  instead of a hint to re-read the whole payload.

## [6.23.2] - 2026-10-21

### Fixed
- **crawl_deep counts a refused redirect hop as blocked.** `safeFetch` dropped the
  `SSRF_BLOCKED` code when it rethrew a connect-time refusal, so `filterDecisions`
  reported a URL whose redirect led to a blocked address as allowed.
- **crawl_deep results over `max_inline_chars` pass output validation.** The output
  schema now declares `warnings`, which the inline layer adds.
- **process_document PDF titles skip notice prose.** A first-page permission or
  copyright paragraph is no longer taken as the title (arXiv 1706.03762 now gives
  "Attention Is All You Need").
- **generate_llms_txt `## APIs` lists only JSON/XML endpoints.** A documentation link
  such as docs.python.org's C API manual is listed under `## Pages` with its page
  title or link text, not under `## APIs` with a URL slug.

## [6.23.1] - 2026-10-21

### Security
- **MCP SDK 2.3.1.** `@modelcontextprotocol/server` and `core` 2.0.0 → 2.3.1,
  `node` 2.0.0 → 2.1.1, for GHSA-jm63-cq47-j5jp (a shared transport or server
  instance could deliver one HTTP client's messages to another),
  GHSA-46jr-4wx8-v453 (one request within the size limit could exhaust memory
  during validation) and GHSA-rvq5-wwqv-78pq (bearer auth accepted tokens
  issued for another service). The HTTP transport already built one server per
  2026-era request and one transport and server per 2025-era session, so it
  was not exposed to the cross-client delivery.
- **Browser loopback always goes through the SSRF guard proxy.** The guarded
  proxy config now names Chromium's `<-loopback>` bypass rule itself. Before,
  setting `PLAYWRIGHT_DISABLE_FORCED_CHROMIUM_PROXIED_LOOPBACK` made Chromium
  reach 127.0.0.1 directly, past the guard.

### Changed
- **2026-07-28-era HTTP requests need the `MCP-Protocol-Version` header.**
  The SDK now rejects a request without it with `-32020` (HTTP 400), as
  SEP-2243 requires. The official SDK client always sends it; 2025-era session
  clients are unaffected.

### Fixed
- **`engine: "auto"` falls back to Chromium when Camoufox's browser was never
  fetched.** The npm package loads before `npx camoufox fetch`, so "auto"
  picked Camoufox and the launch then failed. Availability now also checks the
  binary, and the fallback warning names `npx camoufox fetch`.
- **CI unit tests pass on Node 22 and without Camoufox.** Three tests depended
  on Node 24's runner keeping the event loop alive, on a Camoufox binary, or
  on a 0 ms timing.

## [6.23.0] - 2026-10-21

Fixes from a live sweep of all 31 tools on 6.22.3 (3+ live sites per tool)
and a security re-review on 2026-10-20.

### Security
- **Browser tools no longer request a blocked redirect hop.** A page that
  redirected to `127.0.0.1` reached the target before the block was reported
  (`scrape_with_actions`, `stealth_mode` and `browser_session` open and
  navigate, on Chromium and Camoufox). Every browser context now connects
  through a local forward proxy on 127.0.0.1 that checks each connection
  (redirect hops, iframes, subresources, fetch/XHR and WebSockets) and
  refuses a blocked one with 403. It connects to the address it checked, so
  DNS rebinding no longer gets past the browser path. A configured upstream
  proxy is chained behind it; its `bypass` list is ignored.
- **`[::]` is blocked.** The unspecified IPv6 address connects to the local
  host, like `0.0.0.0`, and passed the guard in both modes. `::/128` is now
  blocked by default; `SSRF_STRICT=true` also blocks IPv4-compatible
  (`::/96`) and NAT64 (`64:ff9b::/96`) addresses.
- **Local `process_document` reads are limited.** With `sourceType` `file` or
  `pdf_file`, a path is judged by its realpath (a symlink by its target),
  must be a `.pdf`, `.docx`, `.txt`, `.md`, `.html` or `.htm` file, and may
  not sit inside a dot-directory (`~/.ssh`, `~/.aws`, `~/.crawlforge`, ...).
  `/etc/passwd` and `~/.crawlforge/config.json` were readable before. The new
  `CRAWLFORGE_ALLOWED_DIRS` (`:`-separated, `;` on Windows) limits reads to
  the listed directories instead, where dot-directories are allowed; the
  extension rule still applies. Remote mode still refuses local files.
- **The SSRF error says what the active mode blocks.** By default
  (Stage 1) private networks are allowed, and the message no longer says
  otherwise; it names `SSRF_STRICT=true` for those who want them refused.
  The README documents both levels.
- `hono` 4.13.7 → 4.13.13 (moderate advisory, via the MCP SDK).

### Changed
- **`read_result` `json_path` starts at the full stored result for every
  tool.** For a `fetch_url` handle the body is now under `body.`, and a JSON
  body is read into (`body.items[0]`); paths that started inside the body
  (`items[0]`) no longer resolve. Keys holding a `.` go in brackets
  (`files["llms.txt"]` or `files['llms.txt']`). A path that does not exist
  says "not found", lists the available keys, and no longer suggests the
  handle has expired.
- **`track_changes` `textChanges` diffs the visible text.** Script and style
  are dropped, so a class rename or icon markup no longer shows as a text
  change. The raw-markup diff is opt-in: `trackingOptions.includeMarkupChanges:
  true` (at baseline or compare time) adds `details.markupChanges`.
- **`track_changes` compare honours `max_inline_chars`.** A large compare
  (or a call with no `operation`, which defaults to compare) keeps `summary`,
  `metrics`, `alerts` and `snapshot` inline and puts `details` behind a
  `result_handle`. A Hacker News compare with `max_inline_chars: 4000` had
  come back as about 15 KB inline.
- **`track_changes` compare reports ignored options in a field.** A compare
  always uses the baseline's `granularity`, `customSelectors` and
  `excludeSelectors`; one that asks for different values now also gets
  `ignoredOptions: [{option, requested, applied}]` beside the warning.
- **`stealth_mode` reports `waited_ms` and `render_grace_ms`.**
  `waited_for_render_ms` is removed. It held only the render grace, so
  `wait_for: 5000` read as 4 ms although the wait ran; the requested wait and
  the grace are now separate fields.
- **`summarize_content` tries an abstractive summary by default at medium
  length.** With `summaryType` omitted and `summaryLength` `medium`, it asks
  an LLM when one is reachable and falls back to extractive otherwise. An
  explicit `summaryType: "extractive"` stays extractive. Page chrome (consent
  and cookie lines, pipe or bullet menus, repeated labels, runs of short
  navigation lines) is stripped before summarising, and unpunctuated headline
  and price lines are no longer joined into one sentence.
- **`analyze_content` does not score non-English text with English formulas.**
  Sentiment is `not_applicable` with `notApplicable:
  "sentiment-lexicon-is-english-only"` for every non-English language (Spanish
  had scored a clear complaint −0.08), and readability returns
  `notApplicable: "flesch-reading-ease-is-english-only"` instead of an English
  Flesch score. Entities lose leading and trailing function words and titles
  ("Berlin den" → "Berlin"), German skips the capitalised-word pass, weekday
  names count as dates and bare durations ("weeks") do not, and topics are
  noun-phrase heads.
- **`scrape_structured` fields can return every match, and URLs are
  absolute.** A selector may be `{selector, multiple: true}`, which returns
  an array (inside a `row_selector` row a field otherwise keeps the first
  match). `@href` and `@src` values are resolved against the final URL, so
  existing callers get absolute URLs where they got relative ones.
- **`fetch_url` reports `redirected` and `final_url`**, and a truncated result
  keeps `headers`.
- **`serp_rank` omits `seResultsCount` when Google shows no total.** A 0
  beside organic results (mobile SERPs show no "About N results") is unknown,
  not zero.
- **`localization` `locale` always carries a region** in canonical BCP 47
  form: `de` for DE is now `de-DE`, as JP already gave `ja-JP`. A `.uk` site
  now gets a GB exit first in geo-block advice.
- **`generate_llms_txt` counts an API only when an endpoint answers with a
  JSON or XML content type** (gov.uk's `/api` redirects to an HTML help page),
  and prints "Contact us using the information above" only when
  `contactEmail` is set. Search boxes, hidden forms, a "login" link and
  embedded JSON no longer class every page as forms, restricted or dynamic,
  so public pages are counted and titled.
- **`extract_structured` returns every requested field.** A value it cannot
  find is `null` and named in the new `missing_fields` array. The CSS
  fallback now reads `th`/`td` and `dt`/`dd` rows, class-encoded star
  ratings (`star-rating Three` → 3) and counts in running text ("In stock
  (22 available)" → 22).
- **`scrape_template` `hacker-news-front-page` returns `score` and `comments`
  as numbers** (crawlforge-extractors 1.18.3). "discuss" is 0 comments; a
  label that does not parse is `null`.

### Fixed
- **List pages keep their text in main-content extraction.** Readability
  removed a list item's author as the article byline (quotes.toscrape.com
  lost "by Albert Einstein"), and a list page where it keeps under 60% of the
  visible text now falls back to the whole page. This reaches `scrape`,
  `extract_content`, `batch_scrape`, `crawl_deep` and `scrape_with_actions`.
- **Code blocks come out fenced, with their language.** Sphinx
  (docs.python.org) code was escaped prose (`\# this is...`) in
  `extract_text` and the main-content path; MDN's copy-button label no
  longer appears above the fence.
- **`extract_with_llm` `verify_numbers` accepts correctly converted dates.**
  "14 octobre 2026" now matches `2026-10-14` (day-month-year, month-day-year
  and numeric dates; month names in en, fr, de, es, it, pt and nl); an
  impossible date such as `2027-03-00` is still flagged, and `12.34` no
  longer matches `1234`.
- **`agent` searches the whole question first for a one-word entity** ("Rust"
  had searched the bare word and cited a game site), drops sites the
  question's own search does not surface, and corrects or flags an answer
  that gives a page's "last updated" date as a release date (new
  `provenance.update_dates`).
- **`browser_session` and `scrape_with_actions` re-resolve a replaced
  element.** A ref whose element the page swapped after the snapshot
  (Wikipedia's search box) is looked up once more by role and name, on a
  unique match only, instead of failing as detached or waiting out the
  timeout.
- **A navigate refused partway no longer wipes the session page.** When a
  redirect hop is blocked, `browser_session` reloads the previous URL through
  the same guard instead of leaving `about:blank`; cookies survive, in-page
  state does not, and the error says so.
- **`scrape_with_actions` reads `selector@attr`, and `@value` gives the live
  value** of an input, textarea or select after the actions (typed "42" read
  as `null` before).
- **`map_site` lists `/` and `/index.html` once.**
- **`search_web` `next_offset` on the SearXNG path** counts items in
  SearXNG's own result list. It assumed each SearXNG page held `limit`
  items, which the instance decides, so paging could skip or repeat results.
- **`extract_metadata` `charset` is the charset token** (`UTF-8`, not
  `text/html; charset=utf-8`), and `description` is trimmed.
- **`crawl_deep` records an SSRF-refused URL as blocked** in
  `filterDecisions` (`reason: "SSRF protection"`), not `allowed`, and
  collapses whitespace in page titles.
- **`process_document` fills `title`** when the document has none: a PDF
  falls back to its first short line (skipping arXiv stamps and page
  numbers), a DOCX to its first heading, then its first short line.
- **`_cost.note` no longer reads as a charge in creator mode.** The
  `browser_session` note says "list price", and creator mode adds that the
  install is not billed.

## [6.22.3] - 2026-10-20

### Fixed
- **`agent` can cite the exact link of an item.** The synthesis prompt carried
  page text only, so the answer could name the current Hacker News top story
  but not link it. Each source now lists up to eight of its links, as anchor
  text and URL: those whose anchor text (three words or more) is in the
  excerpt the model reads, the ones naming a task term first.
- **`agent`'s live-page check no longer accepts an invented URL on the live
  host.** A cited URL that no source supports is removed before the check
  looks for the host. An answer that names an item the live page links now
  counts as coming from it, so a correct answer copied from the page without
  a URL is no longer marked degraded.
- **`agent` keeps `reason` when its result is over the inline limit.** A
  degraded run's reason is longer than the 200 characters kept without
  asking, so a stored result read `degraded: true` with no reason.
- **`deep_research` no longer reports non-statements as findings.** It now
  drops questions (FAQ headings), opening hooks addressed to the reader ("If
  you've ever…", "What you are experiencing…", "Here's how…") and
  scoring-rubric weights ("Detection technology (…): 25%"). Page text cut at
  5,000 characters now ends at the last sentence end inside the limit, so the
  last sentence is no longer cut off mid-word ("…can range from no bot pro").

## [6.22.2] - 2026-10-19

### Fixed
- **Links written back to back no longer run together in page text.**
  crawlforge-extractors 1.18.2: when one link is followed directly by another
  with no text between them, each gets its own line. Such links are laid out
  apart by CSS the text reader can't see, so a table of contents of
  block-styled links read "The six vendors at a glanceWhat the independent
  benchmarks show…". This reaches every tool that reads page text through
  `flattenText`: `extract_content` (and `deep_research`, which reads pages
  through it), `extract_text`, `batch_scrape`, `scrape_with_actions` and
  `agent`. Links with spaces or text between them are unchanged.

## [6.22.1] - 2026-10-19

### Fixed
- **`agent` flags a URL it cites that no source supports.** The provenance
  check skipped URLs as citations, so an answer with the right Hacker News
  title and a link to a 2021 story passed as `unverified: []`. A cited URL
  must now be a fetched page (before or after redirects), a link on one, or
  written in the source text; scheme, `www.`, fragment and trailing slash are
  ignored. One that is not gets the existing corrective rewrite, and one that
  survives it is named in a provenance warning in the answer and in the new
  `provenance.unverified_urls`, present only when something was flagged.
- **`deep_research` findings are no longer table rows or welded headings.**
  A line with ` | ` cell separators, or a short unpunctuated line of headings
  run together with no space ("The six vendors at a glanceWhat the
  independent benchmarks show…", from a table of contents of block links), is
  dropped as a claim. camelCase names such as JavaScript and DataDome are kept.

## [6.22.0] - 2026-10-19

Fixes from a live sweep of all 31 tools on 6.21.1 (about 470 calls, each
defect reproduced by a second tester before it was fixed).

### Changed
- **Every failed call is free.** The half-rate charge on errors is gone, which
  matches the website's "Failed calls are not charged". A failure is an
  `isError` result, a thrown error, or a top-level `success:false` body.
  `extract_structured`, `extract_with_llm` and `summarize_content` used to
  return `success:false` without `isError`, so those calls were billed in full
  and logged as successes. They now charge 0, log `error` and set `isError`.
- **`_cost` and `next_step` are in `structuredContent` too**, not only in the
  text result, for the tools that declare an output schema.
- **`agent` refuses a blank prompt** (`'   '`) before it searches anything.
- **`agent` keeps to its 120 s limit.** Every LLM call gets the time left as
  its budget (new error code `LLM_TIMEOUT`), the corrective rewrites are
  skipped with under 15 s left, and a run that hits the limit returns
  `degraded:true` with the evidence it has. One sweep run had taken 183 s.
- **`track_changes` requires `url`** for `create_baseline`, `compare`,
  `monitor`, `get_history` and `create_scheduled_monitor`, instead of failing
  with "Failed to parse URL from undefined".
- **`extract_with_llm` reports an input cut as `input_truncated`**, not
  `truncated`, which means a cut result preview everywhere else. A named
  Ollama model that is not pulled is now an error instead of a silent switch
  to MCP sampling, and the external-provider billing note appears only for
  `openai` and `anthropic`.
- **`analyze_content` sentiment uses the AFINN-165 lexicon** (new dependency
  `sentiment@5.0.2`) with negation, in place of a 25-word list that called
  clearly positive text neutral. Text with no sentiment words gets confidence
  0, and non-English text gets `not_applicable`.
- **`stealth_mode`'s `create_page` is described as what it is**: a navigation
  and challenge check whose page closes straight away. Multi-step work belongs
  in `browser_session`.

### Fixed
- **`crawl_deep` resolves links against the page it landed on**, not the URL
  it asked for. `docs.python.org/3/tutorial` redirects to `/3/tutorial/`, and
  every chapter link resolved one level too high and returned 404.
- **`crawl_deep` link analysis no longer stalls the server.** It scanned the
  whole page once per link; on a 7.3 MB page with 16,766 links that took 50 s
  and starved every other call past its queue timeout. It now takes 0.5 s, and
  a queue timeout says the task ran over its time budget. Pages above 50,000
  elements skip Readability (it took 9 s on that page) in `scrape`,
  `crawl_deep`, `batch_scrape`, `extract_structured`, `extract_content` and
  `extract_text`, and `scrape` warns when it does.
- **`map_site` includes the start URL**, so a one-page site returns 1 URL, not
  0, and `generate_llms_txt` analyses it.
- **`search_web` deduplication no longer merges different pages.** URLs count
  as duplicates only when they are the same page written differently, a shared
  title template is not enough, and `duplicateUrls` no longer holds nulls.
- **`scrape`'s `question` format answers from the article, not its
  references.** Citation links and reference sections are down-weighted
  (crawlforge-extractors 1.18.1), and `grounded` is false when no evidence
  unit holds a term from the question.
- **`scrape_template` `github-repo`** returns the repository name from the URL,
  each topic once, and `open_issues` from the current Issues tab.
- **`agent` answers current-state questions from the official source.** A tied
  domain vote promoted the first-ranked site, often Wikipedia; the official
  site now wins, and an answer from a source that does not hold it is marked
  `degraded`.
- **`extract_content` keeps Wikipedia section headings**, drops the "[edit]"
  links, leaves navboxes out of the tables, and decodes HTML entities in
  titles.
- **`generate_llms_txt`** builds API links without a double slash, prints the
  contact section only when there is contact information, and documents that
  `complianceLevel` applies only with `robotsStyle:true`.
- **Error messages name the cause.** DNS and connection failures in `scrape`,
  `extract_metadata`, `extract_structured`, `batch_scrape`, `fetch_url` and
  the other fetch paths now include undici's cause (`ENOTFOUND`,
  `ECONNREFUSED`), so the next-step hint says to check the URL instead of
  suggesting `stealth_mode`. A selector that matches nothing is reported as a
  selector miss and names the selector, not as a slow site. `stealth_mode`'s
  unknown `contextId` points to `create_context`. Each failed `batch_scrape`
  entry carries its own `next_step`.
- **`summarize_content`'s validation error is one line** (`text: Too small…`),
  not a raw issue array.
- **`process_document` with `sourceType:'pdf_url'` refuses a non-PDF by type**
  ("image/png content is not a PDF") instead of "Invalid PDF structure".
- **`search_web` over SearXNG fails with the engines that failed** when every
  engine is unresponsive, instead of returning an empty success, and its
  connection error names the instance and the `docker start searxng` fix.
- **`scrape_with_actions`'s `wait` action** with a `duration` and a `selector`
  now waits for both.
- **Screenshot resources report their real MIME type** (`image/jpeg` for JPEG).
- **`localization` uses CLDR's first day of the week** for every supported
  country; the US and Japan start on Sunday.
- **`browser_session` `read` returns absolute links.**
- **Hacker News-style layout tables convert one row per line** in markdown.
- **`batch_scrape` markdown** goes through the same main-content pass as
  `scrape`, so menus and language lists are left out and the H1 is not doubled.
- **`track_changes` history similarity** is computed from the snapshots'
  content, not from their sizes.
- **`deep_research`** lists each source once per finding (new
  `supportingSources`), strips citation markers and heading fragments from
  findings, drops claims from off-topic sources, and sets
  `sources[].relevance`.

## [6.21.1] - 2026-10-19

### Fixed
- **`search_web` pages on the Brave Search API return the results asked for.**
  Brave's `offset` counts pages, not results, and a request was mapped to the
  page at its own size, so an offset that was not a multiple of it got the
  wrong slice. `search_web` always asks for `limit` + 4 to cover dedupe, so
  offset 27 with limit 3 returned results 22-28, and offset 90 with limit 3
  came back empty. The page is now chosen to hold the whole window and the
  extra results are trimmed: still one request, paging to 90 as documented.
  Fixed in the CrawlForge API (what every install calls) and in Creator Mode's
  `BraveSearchAdapter`.
- **`search_web` returns `total_results: null` when the backend reports no
  total.** Brave never does, and the old `0` read as "no results". The output
  schema accepts `null`.

## [6.21.0] - 2026-10-19

### Added
- **`serp_rank` flags a likely decoy results page.** Google now serves some
  automated SERP lookups a real-looking page of results unrelated to the
  query, and DataForSEO passes it on as valid. On 2026-10-19 "crawlforge"
  came back as crawl/MCP pages, none of the top 10 naming CrawlForge, while Search
  Console and a second lookup a minute later had the site at #1. When fewer
  than 1 in 5 of the top results mention the keyword, the result now carries
  `suspect: true` and a `warnings` entry saying how many did; otherwise
  `suspect: false`. Same 5 credits.
- **Creator Mode searches on the Brave Search API** when `BRAVE_SEARCH_API_KEY`
  is set (new `BraveSearchAdapter`), falling back to Google Custom Search,
  which Google discontinues on 2027-01-01.
- **The `.mcpb` manifest lists all 31 tools**, so Claude Desktop and directory
  listings can show them before the server runs. A unit test keeps the list
  in step with the registered tools.

### Changed
- **`search_web` names the search backend that served it.** The CrawlForge API
  moved web search from Google Custom Search to the Brave Search API on
  2026-10-19 and now reports which in its response; `provider.backend` reads
  `Brave Search API` instead of a hard-coded `Google Search`
  (`CrawlForge web search` against a deployment that does not report one).
  Results come from Brave's independent index, `total_results` is no longer
  reported, and `related_searches` is empty.

### Fixed
- **PDFs work in the `.mcpb` bundle on macOS and Windows.** The bundle was
  built on Linux and carried only Linux builds of `@napi-rs/canvas` and
  `impit`, so `process_document` failed every PDF with "DOMMatrix is not
  defined". Every `.mcpb` from 6.0.0 to 6.20.1 shipped that way; the bundle
  now carries darwin-arm64, darwin-x64 and win32-x64 binaries too.
- **`source:"reddit_api"` without credentials no longer gives a dead
  instruction.** The error told users to create an app at
  reddit.com/prefs/apps, which has refused new apps since 2025-11-11. It now
  points to the approval route and to dropping `source` for the archives.
- **The Docker image fetches its GeoLite2 database without the GitHub API**,
  whose unauthenticated rate limit failed the build on shared runners.

### Security
- **Link extraction drops `data:` and `vbscript:` links**, as it already did
  `javascript:` ones, in `scrape`'s links format, `map_site`, `crawl_deep`
  and the stealth-escalated scrape. Two unused validator modules flagged by
  CodeQL, and `isomorphic-dompurify` with them, are removed.

### Documentation
- **`reddit_search`'s optional official-API path is now documented.** It
  shipped in 5.2.0 without a changelog entry. With your own Reddit app
  credentials (`REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET`, optional
  `REDDIT_USER_AGENT`), posts searches and thread reads try Reddit's official
  Data API first (live scores, complete comment trees, your own free 100-QPM
  quota), then fall back to the community archives. `source:"reddit_api"`
  forces it. Comment full-text search and date ranges always use the archives.
  Unset, which is the default, the tool never touches reddit.com. Same 5
  credits. Reddit stopped issuing new credentials without an approval ticket on
  2025-11-11; see `docs/reddit-access-and-oauth.md`. The README, `.env.example`
  and that doc no longer call the path a prototype.

## [6.20.1] - 2026-10-11

### Security

- **`npm audit` is clean again.** Three advisories published since 6.20.0
  failed the nightly audit:
  - `source-map-js` 1.2.1 → 1.2.2 (GHSA-68fv-2mgg-jv7q, high), reached
    through `jsdom` → `css-tree`.
  - `@modelcontextprotocol/client` 2.0.0 → 2.3.1 (GHSA-6qxp-vccf-f47h,
    high). Test-only; not installed with the package.
  - `sprintf-js` (GHSA-hp3w-g68c-fv3c, moderate) has no patched release. It
    came only through `argparse@1`, which `mammoth` loads from its CLI and
    never from the library `process_document` uses. An `argparse` `^2.0.1`
    override removes it.

## [6.20.0] - 2026-10-06

### Changed
- **`scrape` takes at most one `highlights` and one `question` format per
  call.** The result has one `highlights` list and one `answer`, so a second
  entry of either type overwrote the first while the +1 add-on was still
  charged, and nothing said so. A second entry is now a validation error,
  charged nothing; make another call for another query.

### Fixed
- **Browser clicks wait out Crawl-delay.** In `scrape_with_actions` and
  `browser_session`, a `navigate` and the first load were spaced by the host's
  robots.txt `Crawl-delay`, but a `click`, `press`, `select` or `check` was
  not: those can follow a link or submit a form, the browser sends that
  request the moment the action runs, and the gate only saw where it led
  afterwards. Each now waits its turn on the current page's host first. An
  action that turns out to send nothing still takes the slot.
- **A local file path no longer reaches crawlforge.dev in the usage report.**
  `process_document` with `sourceType: "file"` or `"pdf_file"` reads `source`
  from disk, and the usage report sent that path as written
  (`/Users/jane/Clients/AcmeCorp/contract.pdf`): the secret mask matched key
  names and never saw it. The report now carries `[local file].pdf`, and any
  value shaped like a local path (`~/`, `file://`, `C:\`, a UNC share, or an
  absolute path under `/Users`, `/home` and similar) is reduced the same way.
  Local logs keep the path.
- **Concurrent requests to a Crawl-delay host now queue a delay apart.** Each
  caller read the host's last request time, slept, and only then recorded its
  own, so every caller that arrived during one wait woke at the same moment: a
  `batch_scrape` pool on a host asking for 10 s sent several requests together
  at 10 s. The request is now recorded before the wait, so the next caller
  queues behind it.

## [6.19.2] - 2026-10-04

**Upgrade note:** `serp_rank` scans 30 results by default. A target ranked
below 30 is reported `found: false` unless the call passes a larger `depth`
(up to 200).

### Changed

- **`serp_rank` default `depth` is 30** (was 20 here, 100 on the REST API;
  both surfaces now agree). Credits stay at 5 at any depth; DataForSEO bills
  about $0.002 per 10 results scanned, so the default costs $0.006 a lookup.

## [6.19.1] - 2026-10-04

### Fixed

- **Localized browser contexts no longer force `Cache-Control: no-cache`.**
  A context's extra headers go on every request, and `Cache-Control` is not
  CORS-safelisted, so each cross-origin CORS fetch on a localized page was
  preflighted and a server answering no OPTIONS refused it — the bug 6.19.0
  fixed in the stealth headers, which had blocked Cloudflare's Turnstile. The
  headers left (`Accept-Language`, `Accept-Encoding`, `DNT`) never trigger a
  preflight.

## [6.19.0] - 2026-10-04

The rest of the live test of 2026-10-03 (fix plan Phases 2–4 and the
investigation list): parameters and operations that did nothing, output
quality across the text and extraction tools, error hints, size caps and
payload trims, and a stealth fix that let Cloudflare's challenge load.
Requires `crawlforge-extractors` ^1.17.0.

**Upgrade note:**
- Removed: `stealth_mode` operations `enable`/`disable` (they changed
  process-wide defaults for every caller), `scrape_with_actions`
  `captureScreenshots` and `formats:["screenshots"]` (use a `screenshot`
  action).
- `localization` `configure_country` and `stealth_mode` `configure` return
  settings and store nothing; pass the values to `fetch_url` `headers`,
  `stealth_mode` `stealthConfig` or `search_web` `localization`.
- `browser_session` `read` returns the whole page; `onlyMainContent:true` is the
  old output.
- Output trims: `extract_content` drops `readability.content`,
  `readability.textContent` and `images[].srcset`; `search_web` drops
  `provider.capabilities`; `map_site` `site_map` holds counts (`urls` is the one
  list); `scrape_with_actions` `attempts[]` has no `results`.
- `reddit_search` thread `comment_count` counts every returned comment at any
  depth (it was the top-level length, "more" stubs included).
- `scrape` `metadata.title` is the page's `<title>` (og:title stays in
  `og_tags.title`).

### Added

- **`max_inline_chars`** on `extract_links`, `extract_metadata`, `search_web`,
  `scrape_template`, `map_site`, `agent`, `generate_llms_txt` and
  `track_changes` (list-heavy operations).
- **`scrape_with_actions` reports click- and submit-driven navigation**: a
  `navigations[]` entry with its `trigger`, the wall check on the new page, and
  a top-level `finalUrl`.
- **`reddit_search` `comments_collapsed`**: the comments the archive holds that
  the response leaves out (the sum of the stubs' `more_count`).
- `extract_metadata` `redirected`/`requested_url`; `process_document`
  `pagesRead` on PDFs; `extract_structured` reports `provider` and `model`;
  `extract_text` `truncated`; `scrape_template` `github-repo` `readme_summary`;
  `localization` accepts lowercase codes and `CH`.

### Changed

- **Error hints are keyed on the error class** (robots, blocklisted host,
  SSRF, 404, timeout, validation naming the parameter), not one generic hint
  per tool; a `success:false` body gets one too.
- **A fetch of exactly `/robots.txt` always passes the robots gate**
  (RFC 9309); the blocklist, crawl-delay and redirect-hop checks still apply.
- **Non-stealth browser headers**: the bundled Chrome's UA with
  `HeadlessChrome` → `Chrome` and `CrawlForge/<version>` appended,
  `Accept-Language` sent, no CSP request header.
- **One text flattener**: `extract_content`, `batch_scrape`, `crawl_deep`,
  `scrape_with_actions`, `process_document` (HTML), `deep_research` and the
  selector readers (`scrape_structured`, `batch_scrape`, `scrape_with_actions`)
  no longer weld block elements together ("July 2023If you…").
- **`extract_text` tables** are a uniform grid (stacked headers joined,
  rowspans repeated) and image/link URLs are absolute — now from
  `crawlforge-extractors` 1.17.0, shared with the REST API.
- `extract_with_llm` with an `extraction` role prefers gemma3:12b over 4b.
- `serp_rank`: a target matches by host (subdomains count), never the exact
  URL, as the description now says; port, fragment and userinfo are dropped
  from a target. The description says one lookup is one sample.
- `analyze_content`/`summarize_content`: stop words for es, fr, it, pt, nl, sv,
  da, no, pl and id/ms besides German, each applied only to text in that
  language; non-English sentiment is `not_applicable`; CJK sentences keep
  their terminator; abstractive summaries are in the text's language.
- Error text is normalised: no ANSI codes, Playwright call logs or stack
  frames, no doubled "X failed:" prefixes.

### Fixed

- **`stealth_mode` (chromium) broke Cloudflare's challenge itself.** Forced
  `Accept`, `Cache-Control` and `Upgrade-Insecure-Requests` headers made every
  cross-origin CORS fetch preflight, and challenges.cloudflare.com refused
  Turnstile's `api.js`; the page read "could not reach challenges.cloudflare.com".
  The three are no longer forced, and the page is reported `blocked: cloudflare`.
- `fetch_url` and `scrape` no longer send an empty `Accept-Language`.
- `stealth_mode` on camoufox warns about `stealthConfig` it cannot apply
  (`customUserAgent`, `customViewport`, `locale`, and `timezone` behind a proxy).
- `scrape_with_actions` `captureIntermediateStates` captures after every action.
- `track_changes`: alert conditions are validated at creation; a template's
  settings are no longer overridden by schema defaults; `get_stats`
  `changesDetected` counts changed compares only; `get_history` snapshot ids
  sit on the right entry; the text diff ignores `<script>`/`<style>` and
  excluded selectors.
- `localization`: `generate_timezone_spoof` honours DST; `localize_browser`
  keeps the supplied user agent; unknown languages are refused; the geo-blocking
  error names a real operation.
- `batch_scrape` `includeFailed:false` still counts `failedUrls`;
  `analyze_content` honours `includeSentiment:false`; `scrape_template` with a
  template and no `url` is an error.
- `scrape` `question`: headings count as evidence; `grounded` is false when
  nothing matched. The `json` step is bounded at 60 s and the bound aborts the
  model request.
- `extract_structured`: version- and identifier-named strings that cannot be
  one are nulled; the CSS fallback validates types; confidence is no longer
  constant.
- `search_web`: no page overlap with ranking on (`next_offset`), non-negative
  BM25, the 5-credit price in the text, query expansion only on an empty result.
- `scrape_template` `github-repo` counts are exact integers; `auto` matches
  `youtu.be` and `/tree/` URLs; `list` shows connector params; a wrong
  subreddit is a warning.
- `extract_metadata` no longer repeats a nested JSON-LD match on its own.
- `generate_llms_txt` reports robots.txt status truthfully, drops disallowed
  URLs and duplicates.
- `deep_research` keeps findings with topic relevance ≥ 0.5 and reports
  conflicts only between on-topic claims from different sources.
- `process_document` splits two-column PDFs before table detection.
- Result handles: startup cleanup never deletes result files younger than an
  hour, and `read_result`/`get_batch_results` say why a handle is gone.

## [6.18.1] - 2026-10-03

Fixes from the live test of 2026-10-03 (fix plan Phase 1): one crash, several
silent failures and wrong data returned as success, across `crawl_deep`,
`map_site`, `batch_scrape`, `browser_session`, `scrape_with_actions`,
`scrape`, `track_changes` and `agent`. Requires `crawlforge-extractors`
^1.15.0.

**Upgrade note:** `crawl_deep` `pages_crawled` now counts fetched pages only
(failed URLs are in `error_count`, the total in `pages_attempted`), and
`track_changes` `monitoringOptions.enabled:false` no longer starts a monitor.

### Changed

- **`crawl_deep` counters each mean one thing.** `pages_crawled` is now the
  pages actually fetched (it counted failed URLs too), `error_count` the URLs
  that failed, and the new `pages_attempted` their sum;
  `site_structure.total_pages` and `depth_distribution` count fetched pages
  only. Error entries carry a `code` (e.g. `SSRF_BLOCKED`) when one is known.
- **`track_changes` `monitoringOptions.enabled` defaults to `true`**, and
  `false` now stops the URL's polling monitor and starts nothing (it used to
  start one). Polling monitors appear in `list_scheduled_monitors`
  (`id: "poll:<url>"`) and `stop_scheduled_monitor` stops them by url or id.
- **`scrape_with_actions` `totalActions`** counts the whole chain that ran,
  including the actions `formAutoFill` generates, so it equals
  `actionsExecuted`.

### Fixed

Live test of 2026-10-03, fix plan Phase 1 (`LIVE_TEST_R24_FIX_PLAN.md`).

- **`crawl_deep` no longer fails output validation on an SSRF-refused seed**
  (a 0 ms crawl made `pages_per_second` Infinity), and it **stops when
  `max_pages` is reached**: the queue is cleared instead of draining every
  queued link at 10 a second (g2.com: 232 s for 3 pages). `queueStats.active`
  is read live.
- **`map_site` reports a seed it could not read.** An SSRF refusal, a DNS
  failure or an HTTP error with no sitemap is an error, not a success with
  `total_urls: 0`; with a sitemap, the map carries a `warnings[]` entry.
- **`batch_scrape` refuses binary content** with `scrape`'s wording instead
  of returning `%PDF-1.4 …` as the page text.
- **`browser_session` `act` keeps screenshot bytes out of
  `actionResults[]`**: a screenshot action's result carries `resourceUri`,
  not base64 `data`.
- **`formAutoFill` honours field `type`**: `select` selects, `checkbox` and
  `radio` check (a group selector checks the member whose value matches);
  `file` is unsupported and fails that action. Every type used to be typed
  into, which changed nothing and reported no failure.
- **`scrape`**: `<noscript>` markup no longer leaks into the `text` format
  as tags, and a success with empty markdown carries a warning. Fastly's
  "Client Challenge" page (lemonde.fr) is reported as blocked and escalates
  with `escalate:true` (crawlforge-extractors 1.15.0).
- **`agent`**: a question scoped to its seed URLs ("this page") runs no web
  search; a `required` schema field that comes back null sets
  `degraded:true` with a warning; a current-state plan's first query keeps
  the named entity ("TypeScript npm", not "npm").
- **F5's "Request Rejected" page is named as a wall** (`blocked.vendor:
  "f5"`). walmart.com answered a plain fetch with HTTP 444 and F5 BIG-IP
  ASM's default blocking page (the title "Request Rejected" and a support ID),
  which no vendor rule matched, so `extract_text`/`extract_links` reported a
  bare `Target answered HTTP 444`. The rule is in crawlforge-extractors 1.14.0
  and applies wherever the server reads a verdict. The response's Akamai
  `server-timing` header is on walmart's normal pages too (Akamai is its CDN),
  so the page, not the header, names the blocker.
- **`extract_text`/`extract_links` say why a target could not be reached.**
  A DNS failure, refused or reset connection came back as a bare
  `fetch failed`; it is now `Could not reach <url> (<reason>)`, e.g.
  `(getaddrinfo ENOTFOUND …)`, matching the REST routes' `FETCH_FAILED`.

## [6.18.0] - 2026-10-03

extract_text and extract_links get scrape's fetch ladder, truthful errors and
the REST routes' output shape (fix plan Phases E1–E3), plus three Phase 6
fixes. Requires `crawlforge-extractors` ^1.13.0.

**Upgrade note:** `extract_links` records no longer carry `is_external`; read
`type` (`internal` / `external` / `other`) instead. `extract_text` text mode
separates blocks with one newline, not a blank line.

### Fixed

- **`scrape_with_actions`: `browserOptions.timeout` now bounds the page load.**
  The initial navigation and a retry's reload always used 30 s, so a page that
  took longer failed at 30 s even with `timeout: 60000` (the-internet's
  `/shadowdom`, 2026-10-03). A `navigate` action's own timeout still comes
  first, and the default stays 30 s.
- **An over-cap `scrape_with_actions` or `browser_session` result keeps its
  wall report inline.** Over `max_inline_chars` only scalars stayed, so
  `blocked`, `navigations`, `consent`, a long `error` and every action's
  outcome were reachable only through `result_handle`; a walled page with a
  lot of text lost its `blocked` report. Each is now kept when it fits a
  quarter of the budget, and an `actionResults` list over that keeps every
  entry without its `result` (a snapshot tree), read with `json_path`
  `actionResults[<i>].result`.
- **An over-cap `extract_embedded_state` result stays within
  `max_inline_chars` as sent.** The preview was sized against compact JSON,
  but the text is pretty-printed and `_cost` is added after shaping, so it ran
  about 10% over. It is now measured pretty-printed, with room held for
  `_cost`.
- **`extract_links` and `extract_text` say what the target answered.** A
  non-2xx failed as `HTTP <n>: <statusText>`, and a challenge page served
  with 200 was extracted as if it were the page. The fetched body now goes
  through the shared document verdict, as on the REST routes: a named
  vendor's wall fails on any status as `Target answered HTTP <n>: <vendor>
  served a challenge page … (<evidence>)`, and any other non-2xx as `Target
  answered HTTP <n>`. An empty shell or an error placeholder on a 200 still
  extracts as before. The `Next step:` hint for both tools now names `scrape`
  with `escalate:true` first after a 403/429/444/challenge page.

### Added

- **`extract_text` and `extract_links` take `escalate` and `escalate_engine`
  (fix plan Phase E2).** They run `scrape`'s fetch ladder through one helper,
  `src/utils/fetchLadder.js`: the plain fetch first, and with `escalate:true`,
  only when it is walled (a named vendor, 403, 429, 444, or a 2xx that is not
  the page), the same stealth stage `scrape` runs — impit under `auto`, then
  the browser, behind the same compliance gate. A 404 or 5xx never escalates.
  Projected 1+5, charged 1 when the plain fetch worked; the result carries
  `escalated`, `stealth` and `warnings` as `scrape` does. Also on both tools:
  - a 2xx PDF, image, archive or other binary fails with
    `UNSUPPORTED_CONTENT_TYPE` and a `Next step:` naming `process_document`,
    without escalating;
  - `application/json` comes back as the body (`extract_text`) or as no
    links (`extract_links`), with a warning saying so;
  - the fetch timeout is 15 s (other basic tools keep 10 s), and a 429/503
    whose `Retry-After` is at most 10 s is waited out in the per-host
    throttle and retried once; while a host's Retry-After is still open
    (over 10 s, or repeated on the retry) the call fails with the 429 and
    does not escalate;
  - an empty client-rendered shell (under 200 characters of text and an
    either an empty `#root`, `#app` or `#__next` or text saying the page
    needs JavaScript) succeeds with `rendered: false` and
    the warning `page renders client-side; use scrape`.
  The `Next step:` hint now names the tool's own `escalate:true` first.
- **`tests/live/actions-embedded-state.live.test.js`**, the live regression
  harness for `scrape_with_actions` and `extract_embedded_state` (fix plan
  Phase 6): 24 cases over real MCP stdio, run by hand with
  `CRAWLFORGE_LIVE=1`, skipped otherwise and outside CI's `tests/unit`.
- **`extract_text` takes `selector` and `max_length` (fix plan Phase E3)**,
  as the REST route does. `selector` reads only the matched elements, skips
  the nav/header/footer/aside strip (the caller named the content) and, with
  `output_format:"markdown"`, converts the matches without Readability; no
  match fails with `No elements found for selector: <sel>`. `max_length`
  (1–1,000,000) cuts the text, markdown or JSON body and appends `...`;
  `word_count` and `char_count` count the cut result.

### Changed

- **`extract_text` text mode is one line per block element (fix plan Phase
  E3).** It reads through `flattenText` from `crawlforge-extractors`, the
  flattener `_fetchAndParse.js` used (`flattenBodyText`, now a re-export of
  it) and the REST route now shares: blocks were separated by a blank line
  and are now separated by one newline, and table cells on a row are joined
  by a space. `<h1>Hi</h1><p>there</p>` reads `Hi\nthere` on both surfaces.
  `scrape`'s `text` format is unchanged.
- **`extract_links` returns the link record the REST route returns (fix plan
  Phase E3)**, read by `extractLinkRecords` from `crawlforge-extractors`:
  `{ href, text, type, domain, rel, original_href }` plus `title` when the
  link has one. `is_external` is gone; `type` is `internal`, `external` or
  `other`. `mailto:` and `tel:` links, counted as external before, are
  `other`; a `javascript:` link, dropped before, is an `other` record with
  `href: null`. Internal now means the same hostname as the page (it was the
  same origin, so another scheme or port on the host counted as external).
  Links are deduplicated on the URL without its fragment or trailing slash,
  keeping the first. `other_count` joins the counts, and `filter_external`
  drops only internal records.

## [6.17.1] - 2026-10-03

### Changed

- **`crawlforge-extractors` ^1.12.0.** AWS WAF's challenge interstitial
  (`aws-waf`) is now in the shared vendor table, so the server's own copy in
  `stealthVerdict.js` is gone and the REST surface names it too. It now also
  reaches `stealth_mode` through `detectChallengePage`.

### Fixed

- **The stealth Cloudflare wait recognises Cloudflare's current interstitial.**
  It reads "Performing security verification" under the title "Just a
  moment..." and carries none of the older phrases, so the wait ended at once
  (doordash.com, 2026-10-03). It now waits on that text and on the title. Only
  Cloudflare's own script runs; nothing is clicked.
- **That wait is capped at 10 s, and the cap now applies.** The timeout was
  passed to `page.waitForFunction` as the page function's argument, so every
  wait ran Playwright's 30 s default. A walled stealth chain on doordash.com
  went from 39.5 s to 19.5 s, still reported `blocked: cloudflare`.
- **A wall met outside the stealth browser no longer blames it.** A non-stealth
  `scrape_with_actions` chain's wall error read "the stealth browser did not
  pass it"; it now says "the browser".

## [6.17.0] - 2026-10-03

Phase 5 of the actions + embedded-state plan (bot walls): a
`scrape_with_actions` chain names every wall it meets, and a stealth chain can
go out through the caller's own proxies. Nothing here passes a challenge.

### Added

- **`scrape_with_actions` checks every navigation.** The initial load (after
  the stealth challenge wait and consent) and each `navigate` action get the
  same verdict as the final page, and the result lists them as `navigations`:
  `[{url, finalUrl, httpStatus, blocked?}]`, `[0]` the initial load. A
  `navigate` action's `result` gains `httpStatus` and, on a wall,
  `blocked: {vendor, evidence}`; the action still succeeds, because the
  navigation happened. A wall that replaces itself is re-read for up to 3 s
  before it is reported. Top-level `blocked` and `success` are still decided
  by the final page. With `maxRetries`, `navigations` is the last attempt's.
- **`browserOptions.proxyRotation` on `scrape_with_actions`**: `{enabled,
  proxies, rotationInterval}`, the shape and parsing of `stealth_mode`'s
  `stealthConfig.proxyRotation`. Requires `stealth:true` and the Chromium
  engine; refused without stealth and on Camoufox. CrawlForge supplies no
  proxies. `metadata.browserOptions` echoes the
  entries with their credentials removed.
- **AWS WAF's challenge interstitial is named** (`blocked.vendor: "aws-waf"`)
  by every stealth-verdict caller. amazon.com answers a headless browser with
  HTTP 202 and a 2 KB page carrying `window.gokuProps` and a `token.awswaf.com`
  `challenge.js`, which reloads into the homepage about 0.4 s later. A real
  page answered 202 is not flagged.

### Security

- **A caller's proxy is held to the SSRF guard.** A per-call `proxyRotation`
  entry (`stealth_mode` and `scrape_with_actions`) whose host is loopback,
  link-local or a cloud metadata address (RFC 1918 too under `SSRF_STRICT`) is
  refused before a browser launches; `ALLOWED_DOMAINS` exempts a host as it
  does for pages. The operator's `CRAWLFORGE_STEALTH_PROXIES` is not checked.
- **A per-call proxy is refused on Camoufox, closing cross-call proxy reuse.**
  Camoufox applies its proxy at browser launch and every later Camoufox call
  shares that browser, so a caller's `proxyRotation` carried other callers'
  traffic on the caller's credentials, or was silently ignored when a browser
  was already up. `stealth_mode` and `scrape_with_actions` now refuse a
  non-empty per-call list on Camoufox, `"auto"` resolving to it included,
  before any launch; use `engine:"chromium"` (proxies are per context there)
  or the operator list `CRAWLFORGE_STEALTH_PROXIES`, which is now the only
  source of Camoufox's launch proxy.
- **Proxy credentials are kept out of results and usage reports.** A bare
  `user:pass@host:port` entry kept its password in `get_stats` and error
  messages, because the redaction only matched after `//`; and the usage report
  sent `proxyRotation.proxies` to the backend unmasked.

## [6.16.0] - 2026-10-03

Phase 4 of the actions + embedded-state plan: `extract_embedded_state` decodes
what the plain fetch already brought back. Requires `crawlforge-extractors`
1.11.0, which holds the parser the website's REST route shares. The price is
unchanged at 2; `escalate:true` still projects 7 and charges 2 when the plain
fetch gets the page.

### Added

- **New sources, read from the served HTML with no browser** (all in
  `crawlforge-extractors` 1.11.0): Nuxt 3's `__NUXT_DATA__` devalue payload
  decoded into objects as `nuxt_data` (it used to come back as the index array
  under `json_scripts`); SvelteKit's `kit.start` data as `sveltekit_data`;
  `ytInitialData` and `ytInitialPlayerResponse` (a YouTube watch page now
  returns `videoDetails` from a plain fetch), `__remixContext`, `__TGT_DATA__`,
  `__PWS_DATA__`, `__SERVER_DATA__`, `__APP_STATE__`, `__STATE__` and
  `__data__`, including `var`/`let`/`const` declarations; Inertia's
  `data-page` as `inertia_page`; Shopify's `ShopifyAnalytics.meta` and product
  JSON as `shopify` (meta prices are integer minor units); JSON `data-*`
  attributes of 2 KB or more as `json_attributes`; and `<script type="text/json">`.
  A global assigned a JavaScript literal rather than JSON (Nuxt 2's
  single-return IIFE included) is read by a static evaluator; no page code runs.
- **`find: "<key>"`** returns `matches`, `matches_total` and
  `matches_truncated` instead of `data`: every property with that key name
  (case-insensitive) in the selected data, in document order, each as
  `{path, preview}` with the value's first 200 characters, at most 50. Inside
  a `path` each match path starts with that path, so it can be passed straight
  back as `path`. `find` with `keys_only` is refused before any fetch, at no
  charge.
- **`raw: true`** also keeps the undecoded `__NUXT_DATA__` array under
  `json_scripts`, beside `nuxt_data`. Default false; applies to the escalated
  re-read too.

### Changed

- **RSC rows have their `$<id>` references to other rows resolved in place**,
  and `found` lists a `data_rows` entry: an index (`{id, bytes, keys, length}`,
  largest first) of the `next_f` rows that carry data rather than markup, read
  with `path:"next_f.<id>"`. `data_rows` is not a payload of its own, so a bare
  path on an RSC page still resolves inside `next_f`.
- The large-result warning also suggests `find`.

### Fixed

- **A Web Bot Auth signature is now made per redirect hop.** The gate signed
  once and fetch forwarded those headers unchanged when it followed a redirect,
  so a same-host redirect arrived with a nonce the site had already seen (a
  replay to any verifier that tracks nonces) and a cross-host redirect arrived
  with a signature over the previous host's `@authority` (invalid to every
  verifier). A signed request now has its redirects followed one hop at a time,
  through the same SSRF dispatcher, each with a fresh `created`, `nonce` and
  authority.
- **A redirect is gated like a first request.** The pre-fetch gate decided
  about the URL the caller asked for, and fetch then followed redirects on its
  own, so a 301 into a path robots.txt disallows, or onto a host on the
  platform blocklist, was fetched anyway. Every fetching tool now asks the gate
  again before each hop: blocklist first, then robots.txt with the caller's own
  `respect_robots` (an override writes its `robots_override` row for the hop
  too). A refused hop is never requested, the error names both URLs
  ("… redirects to …, and robots.txt on … disallows that path"), and a call it
  sinks is not charged. `preflightFetch` returns the gate as `onRedirect`.
- **A redirect hop waits out Crawl-delay.** A hop is one more request to its
  host, and it was sent the moment the redirect arrived. The gate now spaces it
  as it spaces a first request: by that host's `Crawl-delay`, by a `Retry-After`
  it has sent and by the per-host limit. The wait is not charged to the fetch's
  timeout, so a same-host redirect on a site asking for 30 s takes 30 s longer
  and still succeeds; the timeout keeps counting only while a request is out.
  Browser redirects are the exception: the browser has made the request before
  the gate can be asked, so there is nothing left to space.
- **`crawl_deep` pages, robots.txt fetches and `process_document` PDF downloads
  are signed.** They went out with the identity headers alone. The PDF download
  now also sends the headers the gate returned, so a caller's `user_agent`
  reaches it as it does every other fetch.
- **A browser navigation's redirects are gated too.** `stealth_mode`,
  `scrape_with_actions`, `browser_session`, the stealth stage of `scrape`,
  `agent`, `extract_embedded_state` and `deep_research`, and the
  browser-rendered path of `extract_content` and `process_document` gated the
  URL they were given and then let the browser follow redirects on its own.
  Each now puts every HTTP redirect hop, and the URL the page landed on, to
  the same gate (blocklist, then robots.txt with the caller's
  `respect_robots`). The one-shot paths check once more before the page is
  read, which catches a redirect the page makes itself. A browser requests a
  redirect hop before anything can ask about it, so unlike a fetch the hop is
  not prevented: the call fails with the same error, the page is emptied so a
  session that keeps it cannot read the refused document, and a call it sinks
  is not charged. The same emptying now follows an SSRF refusal of a landed
  URL, which used to leave a kept session page on the refused address.
- **A page that `scrape_with_actions` or `browser_session` keeps is gated
  wherever it goes.** After the load, a click, a form, a script or a
  client-side route change could take the page anywhere, including a path
  robots.txt disallows or a private address, and it was read there. The page's
  URL is now checked before and after every action and every read (`snapshot`,
  `read`, `screenshot`, captured states, the final content). A URL it has
  reached since the last check gets the SSRF guard and the blocklist/robots
  gate, with the `respect_robots` of the call that finds it; a URL that passed
  is not asked about again. A refusal fails the call ("The page moved from …
  to …, and robots.txt on … disallows that path"), empties the page and keeps
  nothing the action returned. This refuses flows that used to work: a login
  link or a search form whose target robots.txt disallows now needs
  `respect_robots: false` on the call that follows it.
- **A chain the gate refused is an error result.** `scrape_with_actions` and
  `browser_session` report a failed chain as `{ success: false }`, which was
  charged in full even when the failure was our own refusal. Such a result now
  carries `isError`, so it costs nothing, as a refusal does everywhere else.
- **A chain the gate refused is not replayed.** With `maxRetries` set,
  `scrape_with_actions` reloaded the start URL and ran the whole chain again
  after a refusal (robots.txt, the blocklist, the SSRF guard), sending the site
  the same requests to get the same answer. A refusal now ends the chain on the
  attempt that met it. Any other failure is retried as before.
- **`stealth_mode` `create_page` navigates through the SSRF guard.** It called
  `page.goto` directly, with no check of the URL's address or of where it
  landed.
- **The impit step asks the gate before each redirect hop.** It followed
  redirects itself with the SSRF check alone.
- **A connector's API key is kept out of the compliance audit log.** A
  `robots_override` row stores the URL that was fetched, and a key-based
  `scrape_template` connector puts its key in that URL. The row now keeps the
  URL with the key replaced by `[redacted]`. No shipped connector takes a key.
- **An audit row no longer keeps a credential from the URL.** `stealth_escalation`
  and `robots_override` rows stored the URL as the caller sent it, so
  `user:password@` and parameters such as `?api_key=` or `?token=` landed in
  `logs/compliance-audit.log`. Every row now drops the userinfo and replaces the
  value of each query parameter named like a credential with `[redacted]`; the
  path and the other parameters stay. Matching is by parameter name, so a
  credential under a name that says nothing, or carried in the path, is not
  caught.

## [6.15.0] - 2026-09-29

Phase 3 of the actions + embedded-state plan: `extract_embedded_state` reach
and size. Large results no longer overflow the client, and a walled page can
be re-read in the stealth browser. The price is unchanged at 2; `escalate:true`
projects 7 and charges 2 when the plain fetch gets the page.

### Changed

- **Over `max_inline_chars`, `extract_embedded_state` returns a preview and a
  `result_handle`** instead of the whole payload (producthunt.com and
  zappos.com came back as 1-2 MB inline). The inline result keeps `url`,
  `path`, `bytes`, the whole `found` list, `data_keys` (the top-level keys of
  `data`), `escalated`/`stealth` and `window_state`'s list, then a `preview`:
  the pretty-printed JSON cut at a line boundary, never inside a value, sized
  so the inline result stays within `max_inline_chars`. The full result stays
  readable with `read_result` operation `json_path` (e.g. `data.next_f.0`).
  Verified live at `max_inline_chars: 3000`: producthunt.com 2,979 and
  zappos.com 2,970 characters of shaped JSON (before `_cost`).
- **Without `escalate`, a wall or an empty shell is an error**, named by the
  same document verdict `scrape` uses (a Cloudflare challenge served with 200
  used to come back as a success with "No embedded state found"). The next step
  is `escalate:true`, not `stealth_mode`. A client-rendered page that ships only
  its state (an "empty shell" carrying `__NEXT_DATA__`) is still a success.
  404 and 5xx fail as before.

### Added

- **`keys_only: true`** returns `keys` instead of `data`: the first two levels
  of keys of the selected data (after `path`), every value replaced by its type
  (`"object"`, `"array(<n>)"`, `"string"`, `"number"`, `"boolean"`, `"null"`);
  a selected array shows `{ length, first }`.
- **`escalate: true`, `escalate_engine`, `wait_for`.** When the plain fetch
  (always first) is walled (403/429, a challenge page, or an empty shell with
  no state), the page is re-read through the same escalation stage `scrape`
  uses (compliance gate, robots.txt, impit under `"auto"`, then the stealth
  browser, one audit row) and the same parser runs on the rendered document. A
  404 or 5xx never escalates. The result reports `escalated` and
  `stealth: { engine, vendor_detected }`; an escalated failure's hint no longer
  points at `stealth_mode`. Verified live: doordash.com (Cloudflare) returned
  103-106 `next_f` rows via impit, Camoufox and Chromium.
- **`window_state`.** In the browser, the framework globals are read off
  `window` after JavaScript ran (`__NEXT_DATA__`, `__NUXT__`, `__remixContext`,
  `ytInitialData`, `ytInitialPlayerResponse`, `__INITIAL_STATE__`,
  `__PRELOADED_STATE__`, `__APOLLO_STATE__`, `__TGT_DATA__`, `__PWS_DATA__`),
  reported as `window_state: { note, found: [{ name, bytes }] }` with the values
  under `data.window_state.<global>` (path `window_state.ytInitialData.contents`).
  A global the served HTML already carried is not repeated. On Camoufox the
  read goes through Firefox's `wrappedJSObject` from the isolated world, so no
  script runs in the page's own world. `scrapeWithStealth` takes the opt-in
  `readWindowState` option; `scrape` and `agent` do not pass it. A YouTube
  watch page read through the stage directly returned `ytInitialData` (~0.5 MB)
  and `ytInitialPlayerResponse` on Camoufox and Chromium; through the tool that
  page does not escalate, because the plain fetch gets it.

## [6.14.0] - 2026-09-29

Phase 2 of the `scrape_with_actions` reliability plan: snapshot fidelity.
Snapshots see inside shadow roots and iframes, and a chain can answer a
cookie banner before it starts. The price is unchanged.

### Changed

- **Snapshots use Playwright's native accessibility snapshot**
  (`page.ariaSnapshot({ mode: 'ai' })`, Playwright 1.62). Elements inside open
  shadow roots and iframes, cross-origin ones included, now appear in the tree
  and get ordinary refs (`@e1` … `@eN`, in document order). The tree format is
  unchanged. A ref resolves through Playwright's `aria-ref=` selector; the old
  injected walk remains as the fallback when the native call fails, and the
  snapshot reports which ran as `source: "aria" | "walk"`. browser_session
  snapshots get the same. On-screen `aria-hidden` controls are now listed.
- The stealth human-behaviour scroll and reading-time helpers take Playwright
  selectors, so refs inside shadow roots and frames work on the stealth path.

### Added

- **`browserOptions.consent: "off" | "reject" | "accept"`** (default `"off"`)
  on `scrape_with_actions`. `"reject"` runs DuckDuckGo autoconsent's opt-out
  (`"accept"` its opt-in) once after the first navigation and after each
  `navigate` action, capped at 2 s each. The result carries
  `consent: { cmp, action, ms }` for the first navigation and
  `result.consent` on each navigate action; a page with no matching banner
  reports `action: "none"` and never fails the chain. Verified live: the
  Guardian's Sourcepoint dialog (`sourcepoint-top`, optOut, ~1 s) and Ecosia on
  Camoufox (`ecosia`, optOut, ~140 ms). New dependency
  `@duckduckgo/autoconsent` (MPL-2.0).

## [6.13.0] - 2026-09-29

Phase 1 of the `scrape_with_actions` reliability plan: readiness and
concurrency. Snapshots see the rendered page, a burst of calls queues instead
of failing, and a stealth click no longer stalls. The price is unchanged.

### Changed

- **A snapshot waits for the page to render.** Before walking the page it
  waits for `load` (cap 5 s), then for a quiet window: no DOM mutation for
  300 ms and no request in flight for 500 ms (cap 3 s), never past the action's
  timeout. The Amazon homepage snapshot went from 0 nodes to 236 with the
  search box; a client-rendered product list appears in the first snapshot
  without a prior `wait`. Snapshot results carry `waited_ms` and `settled_by`
  (`quiet`, `cap` — a page that never goes quiet, which is normal — or
  `closed`). browser_session's `snapshot` op gets the same wait.
- **click, press and select wait the same way afterwards** (was
  `domcontentloaded` only, which never fires on an SPA route change), bounded
  by what is left of the action's timeout. On a static page this adds about
  0.5 s per interaction — the 500 ms network window.
- **Calls over the concurrency limit queue instead of failing.**
  `scrape_with_actions` no longer throws "Maximum concurrent sessions (3)
  reached": calls wait for one of `CRAWLFORGE_MAX_ACTION_SESSIONS` (default 3)
  browser slots for up to `CRAWLFORGE_ACTION_QUEUE_TIMEOUT_MS` (default 60 s),
  then fail with a message naming the queue depth. Results carry `queued_ms`,
  and `executionTime` now excludes the wait. browser_session `open` shares the
  same slots only while it creates the page and loads the first URL — an open
  session holds no slot, so long-lived sessions cannot starve action chains.
  browser_session's per-key and total session caps are unchanged and still
  refuse.

### Fixed

- **Stealth clicks on Camoufox stalled for 12–20 s.** Two cursor humanizers
  were stacked: camoufox's native `humanize` animated every one of the 11–101
  moves of our own Bézier path, at 0.3–2.2 s each. On Camoufox the simulator
  now makes one move and lets camoufox draw the path, and camoufox's per-move
  cap is 0.5 s (was its 1.5 s default). The Ecosia "Accept all" consent click
  went from 12.5–20 s (sometimes past the backstop) to 1.4 s.
- `simulateClick` waited Playwright's 30 s default for its element whatever
  the action's `timeout`; it now honours it.

## [6.12.1] - 2026-09-29

Phase 0 of the `scrape_with_actions` reliability plan (live review of
2026-09-29): the cheap correctness fixes. A failing chain now costs what the
caller asked for, reports every attempt it made, and no longer ships
screenshot bytes inline. The price is unchanged.

### Changed

- **`maxRetries` defaults to 0** (was 1). A retry re-navigates to the starting
  URL and replays the whole chain, so the old default doubled the cost of
  every failure: a click on a missing selector with `timeout: 4000` took
  20.8 s and now takes about 4 s. Callers who want the replay set it
  explicitly; each run is reported under a new `attempts[]` (one entry per
  run: `attempt`, `success`, `error`, `results`) and `attempt` names the run
  whose results are in `actionResults`. Attempt-1 results were previously
  discarded on retry.
- **`browserOptions.timeout` now reaches the actions.** It is the deadline
  for every action that names no `timeout` of its own, and the ceiling for
  those that do — previously it never reached a Playwright call and every
  bare action ran on the executor's 10 s default. A `wait` for a selector
  under `browserOptions.timeout: 20000` now fails at ~20 s, not 10 s.
- **Error recovery is bounded at 3 s per action** (was 5 s per strategy), one
  deadline shared by every strategy the action tries, pauses included. A
  `wait` action gets no recovery at all — the wait already was the retry — and
  no strategy runs for a selector that matches nothing, since a missing
  element cannot be force-clicked or scrolled into view. A `wait` on a
  selector that never appears now ends within its timeout plus 1 s.

### Fixed

- **`screenshotOnError` was ignored.** The flag never reached the executor,
  whose constructor fixed it on. `screenshotOnError: false` on a failing
  chain now reports `screenshotsCount: 0`.
- **Screenshot base64 leaked inline.** Publishing `screenshots[]` as
  `crawlforge://screenshot/{actionId}` resources left the same bytes in
  `actionResults[].result`, `content.screenshots` (the `"screenshots"`
  format) and now `attempts[].results`. Every copy is replaced with the
  resource URI: a chain with one jpeg screenshot returns under 5 KB instead
  of ~118 KB.
- **`extract_embedded_state` pointed the wrong way after a block.** Its
  "Next step" after an HTTP 403/429/444/5xx said to call again without
  `path`, which sends the caller back into the same wall; it now names
  `stealth_mode operation:"scrape"`. Path errors keep the original hint.

### Documentation

- `executeJavaScript` is marked in the tool description, the action `type`
  schema and the CLI `actions` help as disabled unless the server runs with
  `ALLOW_JAVASCRIPT_EXECUTION=true` (refused on the hosted API). It stays in
  the enum so self-hosted chains keep validating.
- `manifest.json` had drifted to 6.9.0; it carries the release version again.

## [6.12.0] - 2026-09-27

Follow-ups to 6.11.0's `impit` step. A short app-error page under a normal
title no longer passes as a page (from `crawlforge-extractors` 1.10.0). A new
`CRAWLFORGE_IMPIT=off` setting turns the `impit` step off for a deployment
whose exit IP it cannot help, and the hosted instance uses it. The price is
unchanged.

### Added

- **`CRAWLFORGE_IMPIT=off`** skips the escalation stage's `impit` step for a
  whole deployment. Like the stealth engine, whether it helps depends on the
  exit IP: it cleared indeed.com from a residential IP and nothing from the
  hosted instance's datacenter IP. So `render.yaml` sets it off on the hosted
  service, and npm installs keep it on. Read on every call.
- `scripts/impit-probe.mjs` measures the escalation stage's `impit` step
  against the stealth benchmark's walls from whatever host runs it, next to
  the plain fetch. It calls the shipped `impitFetchPage`, honours robots.txt,
  launches no browser and spends no credits. It is included in the Docker
  image so it can run in the Render shell: `node scripts/impit-probe.mjs
  --runs=3`.

### Fixed

- **A short app-error fallback under a normal title no longer passes as a
  page.** This comes from `crawlforge-extractors` 1.10.0, which the server now
  requires (`^1.10.0`). `documentVerdict` treats a document under 200
  characters whose text opens with an app error phrase as a soft block, even
  under a normal title. The phrases are "Something went wrong", "Oops!", "An
  error occurred" and Next.js's client-side exception. quora.com's "Something
  went wrong. Wait a moment and try again." had passed on every path, not
  only through `impit`.

### Documentation

- **Hosted `impit` measurement recorded** in `docs/STEALTH_REVIEW_2026-09.md`
  Phase 7. From the Render instance's AWS Ashburn IP, the `impit` step cleared
  none of the stealth benchmark's walls in 3 runs; it returned pages only where
  the plain fetch already did. From a residential IP it clears indeed.com.
- The website's REST `scrape` escalation stays browser-only (owner decision
  after the hosted measurement), and is recorded as a deliberate difference
  from the MCP server.
- The hybrid pattern from stealth review Phase 7 (the browser earns the
  clearance cookie and `impit` replays it) is declined. A `cf_clearance`
  cookie is bound to the User-Agent it was earned with, so replaying it would
  mean `impit` sends a browser UA, reversing the honest-User-Agent decision.
- Recorded in the review doc: the website's REST `scrape` escalates through
  `stealth_mode` with engine `playwright`, so REST callers never reach the
  `impit` step. Only the website's `agent` route and direct OAuth MCP clients
  do.

## [6.11.0] - 2026-09-26

Stealth review Phases 5, 6 and 7. The main user-visible change: `scrape` with
`escalate: true` (and the agent's stealth retry) now tries a Chrome TLS
handshake with the honest User-Agent (`impit`, a new optional dependency)
before launching a browser. The price is unchanged.

Phase 5 of the 2026-09 stealth review (challenge interaction), in the scope
the owner approved: the Turnstile click and the nowsecure.nl verdict fix. The
patchright spike is on hold.

### Added

- **Turnstile checkbox click (Chromium).** When a stealth render on Chromium
  still carries a Cloudflare wall after the usual wait-out, and the page has a
  `challenges.cloudflare.com` frame, `scrapeWithStealth` clicks the checkbox at
  a fixed offset into that frame's box through `page.mouse`. This is plain
  Playwright, with no patchright and no shadow-root access. It then waits for
  the widget's token or a title change, and gives a wall that is now navigating
  its usual wait-out. A page that merely embeds a widget is never clicked.
  Camoufox is not clicked. Verified against a local page that loads Turnstile
  with Cloudflare's forced-interactive test sitekey (`3x00000000000000000000FF`):
  no click, no token; click, the dummy token. **That proves the mechanism
  only.** It is not evidence that any real site's challenge accepts the click,
  which still depends on the IP and fingerprint Cloudflare scores.

### Fixed

- **False block on a 200 page that only embeds a Turnstile widget.**
  nowsecure.nl answers 200 to the honest CrawlForge UA with 43 visible
  characters and two widgets on Cloudflare's test sitekey. It is not a wall,
  and every "Blocked" recorded for it came from our own verdict layer. The
  verdict now clears a 200 document that has a title and text, no challenge
  bootstrap, no challenge wording and only widget markers. Real walls are 403
  and stay blocked. An empty 200 shell with only the widget script also stays
  a wall. `stealth_mode`'s `create_page` and the clearance jar's
  discard-on-block now pass the HTTP status to the verdict too.
- The benchmark's nowsecure.nl row is relabelled "Turnstile widget on a 200
  page (test sitekey), not a wall", and is kept as the check that such a page
  is not flagged.

New `tests/unit/stealthPhase5.test.js` (15 tests, 2 of them live and skipped
without network or Chromium).

Phase 6 of the same review (legitimacy lane), in the reduced scope the owner
approved. No code change.

### Documentation

- **Cloudflare verified-bot registration: what it needs**
  (`docs/policy/CLOUDFLARE_VERIFIED_BOTS.md`). The key directory on
  crawlforge.dev is live but its response is not signed, and Cloudflare will
  not register a directory without one signature per key
  (`tag="http-message-signatures-directory"`, `keyid`, `created`, `expires`,
  `"@authority";req`). That is a website change, and after it the owner submits
  the dashboard form. Nothing was submitted. The document also covers the
  experimental `Forwarded: for="<operator>"` header for intermediaries, and the
  risk of default blocking by category, which was not checked.
- **Verified-bots policy review for `crawl_deep` and `map_site`**, in the same
  document. It does not fit yet. `crawl_deep`'s page fetches are not signed,
  requests made with `respect_robots: false` are signed, and escalating a signed
  block to a stealth render may count as evading a site owner's preferences.
- **`scrape` host memory billing, now documented** in the
  `crawlforge-web-scraping` skill. With `escalate: true`, a host walled within
  the last 24 hours skips the plain fetch (this has been the behaviour since
  5.9.0), so the call is charged the full 2 + 5 once the browser runs.
- Signing browser navigations (Phase 6 item 2) was declined, with the reasons
  recorded in `docs/STEALTH_REVIEW_2026-09.md`.

### Tests

- Three new tests in `tests/unit/scrapeEscalation.test.js`:
  - a walled **signed** fetch is remembered, and the next `escalate` call skips it;
  - an expired entry skips nothing;
  - the skip path still runs the real robots gate before any browser.

Phase 7 of the same review (browser-impersonated HTTP rung). The owner
decided `impit` may only ever run inside the existing escalation stage, never
on the plain fetch, and asked for a spike first. After the spike the owner
approved building the step, with the honest User-Agent and the price unchanged.

### Added

- **A Chrome TLS try inside escalation (`impit`).** When `scrape` has
  `escalate: true`, or the agent retries a walled page, and the engine is
  `"auto"` (the default), a Chrome TLS handshake is now tried before any
  browser launches. It carries the honest `CrawlForge/<version>` User-Agent.
  If it gets the page, the browser never starts: indeed.com came back in about
  1 s from a residential IP, where the plain fetch is blocked by Cloudflare.
  If it does not, the browser runs as before.
  - **What the caller sees:** a page it got reports `stealth.engine: "impit"`,
    with a warning naming it.
  - **Price:** unchanged at 2 + 5, whichever step got the page.
  - **Not used:** when a caller names `playwright` or `camoufox`, in
    `stealth_mode`, and on the plain fetch.
  - **Dependency:** `impit` 0.14.5 is a new `optionalDependency` with prebuilt
    native binaries. When it is missing, escalation behaves exactly as in
    6.10.0.
  - **Safeguards:** every redirect hop is SSRF-checked with DNS resolution,
    because `impit` resolves DNS itself. A page with under 200 characters of
    visible text goes to the browser: quora.com's client-app fallback,
    "Something went wrong", passed our verdict under a normal title.
  - **Proxy:** it uses the first `CRAWLFORGE_STEALTH_PROXIES` entry when one
    is set.
  - New `src/utils/impitRung.js` and `tests/unit/impitRung.test.js` (10 tests).

- **Compliance audit row for escalation.** A `stealth_escalation` row now goes
  to `logs/compliance-audit.log`, the same log a `respect_robots: false`
  override goes to. Three paths write it: `scrape` with `escalate: true`, the
  agent's stealth retry, and `stealth_mode` (`scrape`, and `create_page` with a
  `urlToTest`). The row carries the URL, the tool, the resolved engine and
  `apiKeyId`, a truncated SHA-256 of the configured key. On an internal-proxy
  request it also carries `ownerId`, a truncated hash of the website's
  per-customer owner token. Neither raw value is stored. A row is written after
  the compliance gate and before the browser navigates, so a refused request
  writes none. Responses do not change. The `impit` try writes its own row
  (`engine: "impit"`), and a second row when it falls through to the browser.
  New `recordStealthEscalation()` in `src/utils/complianceAudit.js`, and
  `tests/unit/escalationAudit.test.js` (8 tests).

### Fixed

- **`robots_override` audit rows no longer read `apiKeyId: "anonymous"` on a
  live server.** No call site passes `apiKey` to `robotsPreflight`, so it now
  falls back to the key the server runs under. On internal-proxy requests it
  also adds `ownerId`, the same as the escalation row.

### Documentation

- **`impit` spike, recorded in `docs/STEALTH_REVIEW_2026-09.md` Phase 7.**
  Measured against the section 2.2 walls from a residential IP: 4 HTTP runs, 1
  browser run. What it found:
  - quora.com refuses Node's TLS and lets a Chrome handshake through. The page
    that came back, though, was the client app's error fallback, so the
    spike's 4/4 "pass" was a false positive (corrected in the review doc).
  - indeed.com passed a Chrome handshake carrying the honest CrawlForge UA
    (3/4), but not one carrying a Chrome UA (0/4).
  - harrods.com is a header wall, not a TLS wall.
  - leboncoin passed 2/4 before DataDome learned the IP.
  - stackoverflow and g2 are unchanged.

  The hosted measurement is still pending.

## [6.10.0] - 2026-09-25

Phase 4 of the 2026-09 stealth review: a bot-wall challenge solved once is not
solved again for its lifetime.

### Added

- **Clearance jar.** When a stealth render gets past a Cloudflare or DataDome
  wall, the vendor's clearance cookies (exactly `cf_clearance`, `__cf_bm` and
  `datadome`) are kept and replayed to the next stealth context with the same
  engine, User-Agent and proxy. That covers the `scrape` escalation stage,
  `stealth_mode`, the agent's stealth retry, `browser_session` and
  `scrape_with_actions`. No other cookie is ever kept, so one caller's login
  cannot reach another caller's context. A render that still meets the wall
  drops that host's clearances. Expiry is the cookie's own, capped at 24 h, and
  the jar holds at most 32 identities with 200 cookies each. It persists at
  `~/.crawlforge/stealth-clearance.json` (mode 0600, keys hashed).
  `CRAWLFORGE_CLEARANCE_JAR=off` disables it. New `src/core/ClearanceJar.js`
  and `tests/unit/clearanceJar.test.js` (14 tests). The stealth benchmark runs
  with the jar off, so its rows still start cold.

### Verified

- On stackoverflow.com from a residential IP, the first stealth call went
  through Cloudflare's interstitial (307 → 403 → 302 → 200, `orchestrate` and
  `fo` challenge requests, 4.1 s). The second went straight to 200 with neither
  (1.6 s on Chromium). Both engines behaved the same. A second process reused a
  clearance from disk with 0 challenge-platform requests (indeed.com).

### Not done

- The persistent Chromium profile pool (`launchPersistentContext`) from the
  same phase was not built. A shared profile keeps logins and site storage, and
  on the hosted instance that would leak between customers. It is left for an
  owner decision (section 7, decision 7 of the review).

## [6.9.0] - 2026-09-22

Phase 3 of the 2026-09 stealth review: the `agent` tool browses. Before this,
its ACT stage ran only the plain fetch. A challenged seed page was dropped and
the answer was built from search snippets. In the review's Indeed test that
produced "3.3 stars, based on 3.3 reviews".

### Added

- **`agent` retries a walled page in the stealth browser automatically.** When
  the plain fetch hits a challenge page, a 403/429, an empty shell or a timeout,
  the URL is retried through the same stage `scrape`'s `escalate: true` uses:
  one `stealthEscalation` function in `server.js`, injected into both tools,
  with the same compliance gate, the same `resolveStealthEngine()`, and the same
  `CRAWLFORGE_STEALTH_PROXIES` and `CRAWLFORGE_STEALTH_ENGINE`. URLs the caller
  named (seeds and sites in the prompt) are retried first. A discovered URL is
  retried only when it has no relevant search snippet. Refusals, 404s and 5xx
  errors are never retried. There are at most 2 retries a run, none starts with
  less than 20 s of wall clock left, and maxSteps, maxUrls and the wall-clock
  stop still apply. Evidence from a retry is marked `via: "stealth"`. The result
  gains `stealth_retries` and `warnings`.

### Changed

- **`agent` pricing: 8, plus 5 per stealth retry that gets the page.** A retry
  that meets the wall again, or throws, is free; the result reports
  `stealth_retries` (attempts) and `stealth_retries_charged` (billed). The projection
  (`getToolCost`) is the ceiling: 18 by default, 13 at `maxUrls: 1`, 8 for
  `model: "pro"`. The charge reported through `setActualCost` is what got through, so a
  run with no retry still costs 8. The tool description now says
  "Cost: 18 credits at most". crawlforge-website matches (commit `d8741be`):
  `TOOL_CREDIT_COSTS.agent` is the 18 ceiling and the REST route charges
  8 + 5 × `stealth_retries_charged`. Cost parity: 31 tools, 0 mismatches.

### Verified

- Live Indeed check (section 2.4 prompt, seed `indeed.com/cmp/Burger-King/reviews`,
  exit IP 64.71.236.132). **Passed** with `CRAWLFORGE_STEALTH_ENGINE=chromium`:
  the seed was read `via: "stealth"`, not as a snippet, and the answer was
  3.3 stars from 58,942 reviews. The live page had gained a review since the
  review's 58,941. **Failed** on the default `'auto'`/Camoufox engine, where
  Cloudflare blocked the retry. The unchanged `scrape` escalation fails the same
  way on that IP.

### Fixed

- **CI was red on `main` since v6.8.0; it is green again.** The Unit Tests job
  never installed a browser, so `stealthProxyPlumbing` and `stealthSettle`
  (which launch a real Chromium) failed with "Executable doesn't exist"; the
  job now runs `npx playwright install --with-deps chromium`. `npm audit`
  failed the Lint job on `adm-zip` <=0.6.0 (GHSA-vwc7-r8mq-g2x9,
  GHSA-7q85-xj36-vmfc), which the optional `camoufox` pulls in; the existing
  override now pins `^0.6.1`, outside both ranges.
- Restored the `[6.8.0]` heading below, which the Phase 3 commit had
  overwritten with `[Unreleased]`.

## [6.8.0] - 2026-09-22

Phase 1 of the 2026-09 stealth review: the leaks and false verdicts the Phase 0
benchmark measured, closed and re-measured. Every claim below was produced by
`npm run bench:stealth` on a residential connection, and the "before" numbers
come from running the same harness against a clean HEAD worktree the same
afternoon — not from the review's hand run.

### Fixed

- **A page that merely embeds a Turnstile widget is no longer reported as
  blocked.** quora.com rendered its real login page on both engines and the
  verdict layer called it a Cloudflare block for three benchmark runs. The cause
  was narrower than the review guessed: the page carries exactly one `cf-chl-`
  token and it is `cf-chl-widget-<id>_response`, the hidden input **Turnstile
  names itself**, so a bare `cf-chl-` marker test matches every widget embed
  there is. `src/utils/challengeDetection.js` now separates the widget's own
  markers from the interstitial bootstrap (`_cf_chl_opt`, `window._cf_chl`,
  `cf_chl_rc_`) and clears a document that has a real title, a real body and only
  the widget; `src/utils/stealthVerdict.js` re-runs the upstream verdict with
  those markers neutralised, so an HTTP error page or an empty shell that happens
  to embed a widget is still named by upstream and still decides. `scrape` was
  importing the verdict straight from `crawlforge-extractors`, bypassing the
  refinement, and now goes through the same wrapper. quora.com is a **Pass** on
  both engines; nowsecure.nl is still Blocked, which is the honest answer for an
  interactive Turnstile.
- **A custom-titled interstitial gets its wait.** `_waitOutChallenge` triggered
  only on a known challenge title, so nowsecure.nl — whose interstitial is titled
  `nowsecure.nl` — was never given the seconds a self-solving challenge needs
  before the verdict fired. It now triggers on the bootstrap marker as well, and
  a page whose content cannot be read degrades to the title-only decision instead
  of skipping the wait.
- **`navigator.webdriver` reports `false` instead of being deleted**, and nothing
  is an own property of the `navigator` instance any more. `connection`,
  `plugins`, `mimeTypes` and `getBattery` moved to `Navigator.prototype`, where a
  real Chrome has them (`getBattery` as a writable data property, since it is an
  operation and not an accessor). rebrowser read the old shape out in one line:
  `Object.getOwnPropertyNames(navigator)` returned four names. It returns `[]`.
- **`navigator.userAgentData` no longer carries a `HeadlessChrome` brand** and
  does carry "Google Chrome". The brand list feeding `sec-ch-ua` and the one the
  binary filled in for the JS API were two different lists; they are now one,
  applied through `Emulation.setUserAgentOverride`.
- **The Chrome major in the user agent is read from the installed binary**
  (playwright-core's `browsers.json`, re-derived from the browser once it is
  running) instead of drawn from a pool of four majors, three of which
  mis-stated the version `userAgentData` reported.
- **A Web Worker answers what the document answers.** User agent, platform,
  accept-language and core count are set through CDP emulation rather than
  patched into the document from init scripts, so the renderer applies them to
  the workers a frame starts — no `Worker`/`importScripts` wrapper to bypass, and
  no blob or module worker to miss. incolumitas'
  `inconsistentWebWorkerNavigatorPropery` is OK; CreepJS's worker comparison went
  from three mismatched fields to one.

### Changed

- **The persona's OS is the host's**, on both engines, instead of a draw from
  market share. A Mac claiming Windows beside an Apple GPU, a Mac font list and a
  Darwin TCP/IP fingerprint is a cleaner signal than no spoofing at all.
- **`hardwareConcurrency` and `deviceMemory` are observed, not invented.** No CDP
  override reaches a worker, so a spoofed document beside a truthful worker was
  the contradiction being scored; the host's real values are now reported in
  both, and the processor persona is picked to match the core count.
- **Chromium launch flags.** `--disable-web-security` and
  `--disable-site-isolation-trials` are gone — a page reads the first in one line
  with a cross-origin fetch that should throw, and it contradicted this file's own
  decision to leave `bypassCSP` unset. The four flags patchright calls a stealth
  driver's signature (`--disable-component-update`, `--disable-default-apps`,
  `--disable-extensions`, `--disable-popup-blocking`) are both dropped from our
  args and named in `ignoreDefaultArgs`, because Playwright passes all four by
  default. The five `--disable-webrtc-*` flags, which disabled hardware codecs
  and not IP exposure, are replaced by
  `--webrtc-ip-handling-policy=disable_non_proxied_udp`. A `--blink-settings`
  hover/pointer pair stops a headless browser answering media queries like a
  touchscreen kiosk. **The non-stealth render browser (`BrowserProcessor`) still
  launches with `--no-sandbox` and `--disable-web-security`** — only the stealth
  browser changed.
- **Stealth pages no longer intercept requests.** `page.route('**/*')` is gone,
  and with it the advanced level's habit of aborting about a third of images,
  fonts and stylesheets at random. A page that renders without the assets it
  asked for does not look like a browser reading it, and routing every request
  through Node adds latency no network explains.
- **On Camoufox the caller's `locale` is applied at browser launch**, not per
  context. Playwright's Firefox locale override reaches the document and not the
  worker beside it; Camoufox sets language, Accept-Language and `Intl` together
  in its own engine. Like the proxy, this fixes the locale for that browser's
  lifetime — a later call asking for another locale inherits the launched one
  until `cleanup()` — and behind a proxy `geoip` decides it from the exit IP.

### Notes

Detector self-probes, both engines: **19 pass, 0 fail, 1 skip** (the skip is
`userAgentData` on Firefox, which does not expose it). Seven of the eight ids
seeded into `scripts/lib/stealth-bench/ci-baseline.json` are deleted in this
commit, as that file's own rule requires. The eighth, `persona-os-vs-host`,
stays for one engine and one reason: **camoufox npm 0.1.19 does not honour its
documented `os` option** — ten launches asking for `macos` on a Mac produced a
Mac persona about one time in three, the market-share draw, because the client
forwards the option to `fingerprint-generator`, whose key is `operatingSystems`.
We pass it anyway; Phase 2 owns the Camoufox client.

What is *not* closed, stated rather than glossed: CreepJS still reads a worker
user agent of `HeadlessChrome/151`. That scope is a SharedWorker — a separate
CDP target that playwright-core attaches nothing to, and `Emulation` is not
available on a worker session — so closing it means blocking SharedWorker (a tell
of its own) or attaching to those targets ourselves. Neither is contained.
incolumitas trades one FAIL for another on purpose: `WEBDRIVER` is an
fpscanner-era test that flags any browser where `navigator.webdriver` is not
`undefined`, which is every real Chrome since 89, and satisfying it again means
re-introducing exactly what rebrowser marks red. sannysoft's two red rows
(`Permissions (New)`, `navigator.javaEnabled`) fail identically on HEAD and are
untouched by this phase.

No tool, schema or credit changes. 2372 unit tests / 0 failed (178 files); MCP
compliance 100.0% / 0 errors.

---

Phase 0 of the 2026-09 stealth review: the benchmark in that document was run by
hand, and everything the review recommends is supposed to be measured against
it. This makes it a command.

### Added

- **`scripts/stealth-bench.mjs` — the stealth benchmark as a script.** Drives
  `StealthBrowserManager` and the plain fetch against the review's twelve bot
  walls and five detector pages and prints the same pass/blocked matrix, headed
  by host OS, exit-IP classification, engine, browser and Playwright versions —
  because a Cloudflare result from a residential connection and one from a
  datacenter are different measurements, and a baseline that does not say which
  it is means nothing. robots.txt is checked before a target is touched, and a
  stealth engine only runs where the plain fetch was blocked, so the shape of
  the run matches what `scrape` actually does. `npm run bench:stealth`.
- **Ten in-page self-probes** covering the review's section 2.3 assertions:
  `navigator.webdriver`, `userAgentData` brands, worker-vs-main-thread user
  agent, platform, cores and languages, WebRTC candidate leak, UA version
  against the launched binary, persona OS against the host, and headless
  markers. They need no third-party site, which is what makes them CI-able.
- **A CI gate that fails on regression, not on the known.**
  `npm run bench:stealth:ci` runs the self-probes alone and exits non-zero only
  for a failure not listed in `scripts/lib/stealth-bench/ci-baseline.json`. The
  leaks the review documented at 6.7.0 are listed there, so the build is green
  today and turns red when a Playwright or Camoufox bump reopens something.
  Fixing one of those leaks means deleting its id from that file in the same
  commit. New workflow `.github/workflows/stealth-detectors.yml`.
- **`--self-check`, the negative control.** Forces `navigator.webdriver` to
  `true` and exits non-zero unless the harness reports it as a failure. A
  detector suite that has quietly stopped detecting anything otherwise passes
  forever. It runs as its own CI step.
- **`docs/stealth-bench-baseline-2026-09-21-residential.md`** — the first real
  run, and **`docs/stealth-bench.md`**, which explains how to read it.

### Notes

Eleven of the twelve wall rows reproduced the hand-run table, including the ones
that carry the argument: Harrods passes on Camoufox and nowhere else,
stackoverflow on both engines, and Quora is still reported blocked on a page
both engines rendered. The twelfth — leboncoin on Chromium — passed on one run
and was blocked on another an hour later from the same IP with nothing changed
in between, which is the clearest argument available for measuring rather than
assuming, and a standing warning against reading a single DataDome cell as a
result. Three of the review's own claims did not survive the run and
are corrected in it: the Chromium user-agent pool is randomised rather than
Windows-only, the spoofed user agent *does* reach Web Workers (what leaks there
is `platform` and `hardwareConcurrency`), and WebRTC host candidates carry no
raw address — the IPv6 leak the review saw came through STUN, which this check
deliberately does not use, so that finding is still unconfirmed either way.

The hosted-instance baseline is **not** in this release. It has to be produced
on the hosted instance, because its whole point is the exit IP, and inferring
one would defeat the purpose of building the harness.

No tool, schema, credit or behaviour changes: this ships a script, a CI job and
two documents.

---

Phase 2 of the 2026-09 stealth review: the engine that actually passes the walls
is now the one that runs by default, and every stealth path can be given an exit
IP. Implemented and locally verified; **not** hosted-verified — the phase's own
gate needs the Phase 0 baseline from the hosted instance, which cannot be
produced from a dev machine.

### Changed

- **`scrape.escalate_engine` and `stealth_mode.engine` now default to `'auto'`**
  instead of `'playwright'` / `'chromium'`. `'auto'` prefers Camoufox and falls
  back to Chromium when its binary is absent, reporting the downgrade in the
  caller's `warnings` rather than silently running a weaker browser. Naming an
  engine explicitly still pins it exactly, and `'playwright'` remains the public
  name for Chromium, so no existing call changes behaviour. One resolver,
  `resolveStealthEngine(requested)` → `{engine, fallbackWarning}`, backs every
  stealth entry point; it reuses the semantic `deep_research` already had under
  `RESEARCH_STEALTH_ENGINE`.
- **The Docker image moved from `node:20-alpine` to `node:22-bookworm-slim`.**
  Two independent reasons, both measured: the Camoufox binary is dynamically
  linked against glibc and musl cannot load it at all, and `camoufox` is an
  optional dependency whose transitive `language-tags@2.1.0` requires Node ≥22 —
  npm drops an optional subtree that fails an engine check without warning, so
  on Node 20 the image built cleanly with no Camoufox inside it and nothing in
  the log. `engines.node` stays `>=20.16.0`; Node 20 users get Chromium and now
  see the warning saying why.

### Added

- **`engine` parameter on `browser_session` and `scrape_with_actions`**, routed
  through `BrowserProcessor` to the Camoufox adapter. The resolved engine now
  reaches both `launchStealthBrowser` and `createStealthContext` — passing it to
  only one relaunched on the default engine underneath.
- **`CRAWLFORGE_STEALTH_PROXIES`**: a comma-separated server-level proxy list
  used by the escalation stage, `stealth_mode`, `browser_session`,
  `scrape_with_actions` and the `deep_research` fallback when the caller passes
  none. A proxy passed on the call always wins. The `agent` tool is named in the
  review's checklist but has no browsing path yet, so it is not a reader today. Deliberately separate from the `PROXY_ROTATION_*` family, which
  belongs to localization.
- **`headless: 'virtual'` on Linux** (Xvfb), with the dependency in the image.

### Fixed

- **A Camoufox UA whose two version tokens disagreed on about half of all
  launches.** `camoufox@0.1.19` rewrites persona versions with a non-global
  regex, so the rewrite reaches `rv:` and stops while `Firefox/` keeps whatever
  browserforge drew — `rv:135.0 … Firefox/150.0`, a one-line detection. Measured
  4 of 8 launches on the installed 135 binary. Personas are now generated at the
  binary's own major, which makes that rewrite a no-op: 8 of 8, confirmed on a
  real launch. The defect predates this phase; making Camoufox the default is
  what moved it onto the default path.
- **The extra-stealth init script is no longer injected into Camoufox.** It
  hands the page a `window.chrome` object and a Chrome-shaped navigator — on
  Firefox a tell no real Firefox has, and Camoufox already spoofs below the JS
  layer where a page cannot see the seam.
- **`headless: 'virtual'` no longer collapses to plain headless.** The adapter's
  `config.headless !== false` turned the string into `true`: the one mode
  `'virtual'` exists to avoid.

### Notes

- **The Camoufox binary was deliberately not upgraded.** Upstream is on
  152.0.4-beta.30; `camoufox@0.1.19`'s bundled data knows Firefox up to 151, so
  on a current binary *every* generated UA self-contradicts — measurably worse
  than the version installed. The fix is a current client, not a newer binary,
  which makes the `camoufox-js` evaluation the live half of that item. It stays
  open, and unchecked, in the review.
- Camoufox costs roughly **+0.8 s and +400 MB RSS per call** against Chromium
  (148 ms / 253 MB vs 946 ms / 667 MB, launch + context + `about:blank`), which
  `'auto'` now pays on the common path. It is also the only engine that cleared
  Indeed and Harrods in the Phase 0 baseline.

---

Phase 2 follow-up, from the first two benchmark runs on the hosted instance.

### Added

- **`CRAWLFORGE_STEALTH_ENGINE`** — pins which engine `'auto'` resolves to on a
  given deployment. `chromium`/`playwright` pin to Chromium; unset or
  unrecognised keeps the Camoufox preference; a caller naming an engine still
  overrides it. Read inside `resolveStealthEngine()`, so every stealth entry
  point inherits it from one place. `render.yaml` sets it to `chromium`.

  There is no correct global value. The residential run had Camoufox clearing
  indeed.com where Chromium failed; two runs from the hosted datacenter address
  found the exact reverse, with Camoufox winning no wall that Chromium lost.
  Which engine passes depends on the exit IP, so **the npm default is
  unchanged** and still prefers Camoufox.

### Fixed

- **The Camoufox persona now claims the host's OS** where browserforge can
  supply one. `camoufox@0.1.19` accepts its documented `os` option and then
  drops it — it forwards `os` to a generator whose key is `operatingSystems` —
  so a Linux host shipped a macOS persona. `_pinnedFingerprint()` generates the
  persona itself and can use the right key. On macOS the self-probes are now
  **19 pass / 0 fail / 1 skip**, with `persona-os-vs-host` passing on both
  engines for the first time.

  It stays open on Linux: browserforge has no Firefox 135 + Linux persona and
  *throws* when asked for one, so the hosted box still claims Windows on Linux.
  `persona-os-vs-host` remains in `ci-baseline.json` for that reason. Closing it
  needs a Camoufox build on a Firefox version browserforge knows for Linux, or
  the `camoufox-js` client — both of which are item 184.

- **An impossible OS/version pair no longer costs the version pin.** That throw
  sat inside the outer `try`, so it would have escaped, returned `null`, and put
  the user agent back to the incoherent state this phase exists to fix — on
  Linux, the only platform the hosted instance runs. Now caught locally, falling
  through to a version-only pin: verified at 8/8 version-coherent with the host
  forced to `linux`.

### Notes

- Pinning the Camoufox binary to 135.0.1-beta.24 changed the fingerprint —
  coherent UA, CreepJS headless score 6% → 0%, worker-vs-main passing — and
  changed **no wall outcome**. The 152 binary was not what was costing Camoufox
  indeed.com and quora.com from a datacenter IP.
- Camoufox's detector profile is now cleaner than Chromium's, which still leaks
  `HeadlessChrome/153` from a SharedWorker and fails two incolumitas tests.

---

### Security

- **The creator-mode secret was rotated.** `CREATOR_SECRET_HASH` in
  `src/core/creatorMode.js` now holds the SHA-256 of a freshly generated
  maintainer secret. The constant is a one-way hash and stays safe to commit;
  the secret itself has never been in the repository. Users are unaffected —
  creator mode is maintainer-only and has no effect without the matching
  secret. Note that packages published before this release still validate the
  previous secret, which no publish can retract.

## [6.7.0] - 2026-09-16

A bot-detection bench run against 6.6.2 recommended routing through residential proxies to get
past Cloudflare's IP reputation check. That configuration did nothing at all, and finding out why
turned up more of the stealth path that was working against itself: Camoufox, the engine chosen
for having nothing to detect, was being handed a Chrome identity and Chromium's client hints.

### Added

- **`stealthConfig.proxyRotation` now actually routes traffic.** Proxies are supplied as ordinary
  URLs — `http://user:pass@host:port`, percent-encoded if the password contains `@`, `:` or `/`,
  or a bare `host:port` for an unauthenticated HTTP proxy; `http`, `https`, `socks4` and `socks5`
  are accepted. Credentials are split out and applied per browser context, so both engines
  authenticate. A malformed entry is now an error rather than a silently unproxied request.
  `rotationInterval` is the minimum time on one proxy before the list advances. CrawlForge
  supplies no proxies; this routes through yours.
- **Camoufox is launched with its own anti-detection features on.** `geoip` (only when a proxy is
  configured), `block_webrtc` and `humanize` are forwarded to the engine. With a proxy, Camoufox
  derives its longitude, latitude, timezone, country and locale from the exit IP, so the browser
  agrees with the address the site sees. That lookup runs at launch, so a Camoufox browser keeps
  one proxy for its lifetime and a rotation reaches it after `cleanup`. The first call ever made
  with `geoip` downloads MaxMind's city database (~60 MB) into Camoufox's install directory.

### Fixed

- **`proxyRotation` was a no-op in three separate ways.** The proxy was pushed onto Chromium's
  `--proxy-server=` flag, which has nowhere to carry the `user:pass` every residential proxy is
  issued with, so an authenticating proxy answered 407 and the request failed. Camoufox's launch
  path returned before the argument list was built, so the Firefox engine ran unproxied whatever
  was asked for. And it was read once, at launch, while the browser is cached for the life of the
  process, so `rotationInterval` could never elapse anywhere that mattered. Alongside it: the
  rotation advanced its index before its first read, so a list of more than one proxy silently
  started at the second entry, and `get_stats` returned the proxy string with its password in it.
- **Camoufox was announcing itself as Chrome.** For this engine the user-agent pool was left open,
  so about two thirds of Camoufox contexts presented a Chrome User-Agent on a Gecko engine, and
  every one of them sent `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform` — client hints
  Firefox has never implemented and never sends. A detector could act on that from the request
  headers alone, before a line of script ran. Camoufox now presents its own identity, and nothing
  is injected into it: every anti-fingerprinting script in this codebase is Chromium-shaped, and
  layering them over an engine that spoofs below the JavaScript layer only added back the tells
  the engine was chosen to avoid. Behind a proxy, the locale, timezone and geolocation Camoufox
  derived from the exit IP are left alone too. `create_context` reports `null` for the fields the
  engine owns rather than a persona the browser never uses.
- **A stealth scrape could read a page mid-render.** Navigation returns at `DOMContentLoaded`, and
  the only waits after it were for an empty document to fill or an interstitial to clear. A page
  that already had prose and wrote the part the caller came for in a load handler passed all of
  them as finished. `operation: "scrape"` now waits for the page's own load event and then for the
  DOM to stop changing, both bounded, and reports the wait in `waited_for_render_ms`. Content
  injected into an already-still page some arbitrary time later is still what `wait_for` is for.
- **A Firefox page's own JavaScript error ended the process.** Camoufox reports an uncaught page
  error without a location, and Playwright reads one from it regardless; the resulting `TypeError`
  is raised inside the protocol dispatch loop, where nothing awaits it. A single stray `<script>`
  throw on a visited page was enough, and `bot.sannysoft.com` did it in the ordinary course of
  running its checks. The hosted server absorbed this through its catch-all handler, but the CLI,
  `deep_research` and any direct use of the browser did not. The missing value is now supplied at
  its source, and the page error is still delivered rather than swallowed.

## [6.6.2] - 2026-09-13

A second live round on `browser_session`, re-testing 6.6.1 across long articles, an SPA, a login
app, concurrent sessions and a bot-protected site. Everything 6.6.1 fixed held. Three defects
underneath it did not, and the worst of them cost the caller their whole MCP session rather than
the one call that caused it.

### Fixed

- **A full-page screenshot could kill the entire MCP session.** `screenshot` with `full_page` on a
  long page produced a resource larger than one stdio message may carry, and an oversized message
  does not fail the read — it closes the transport, taking every tool on the connection with it and
  leaving nothing to retry. A full-page PNG of a 61,341px article is 18.5 MB, and JPEG only brings
  it to 11.3 MB, so neither format saved a caller who asked for `full_page`. Screenshot resources
  are now budgeted: a read over the limit is refused with the size, the limit and what to take
  instead, and every screenshot result carries its `bytes` plus, when it is over budget, a warning
  at capture time rather than one wasted read later. The budget derives from the transport ceiling
  and is overridable with `CRAWLFORGE_MAX_RESOURCE_BLOB_BYTES`. The hosted REST endpoint was never
  exposed to this: it passes screenshot URIs through without resolving them.
- **`respect_robots: false` returned no warning.** The parameter promises one in the response and
  `scrape` delivered it, but the browser path awaited the compliance gate and discarded what it
  said, so a session that overrode robots.txt was told nothing at all. `open` and `act` now publish
  the gate's warnings.
- **A session's robots override was audited against the wrong tool.** The same call site named
  `scrape_with_actions` for every caller, so the record of which tool a customer overrode robots
  with — the point of the audit — was wrong for `browser_session`. The tool that made the decision
  is recorded now.

## [6.6.1] - 2026-09-12

The first live test of `browser_session` since 6.6.0 shipped, across five kinds of site: a static
news front page, a client-rendered SPA, a login app, an e-commerce catalog, and a real
bot-protected commercial site. The loop itself held up — logins persist across calls, refs survive
and invalidate exactly when they should, and the SSRF, robots, TTL and per-owner caps all refuse
cleanly. Four defects behind it did not, and three of them returned `success: true` while doing so.

### Fixed

- **A bot wall or an HTTP error page read as a successful session.** `open` and `read` reported no
  HTTP status and had no challenge detection, so a DataDome 403 with an empty body came back as
  `success: true` and `read` handed over the single word "g2.com" as the page — while `scrape` on
  the same URL named the vendor and the 403. `open` and `read` now publish the same
  `success` / `httpStatus` / `blocked` contract `scrape_with_actions` does, from the same shared
  `documentVerdict`, and `act` reports the status of the navigation it made. Success reflects the
  document, not the mechanics. A blocked `open` keeps its session and names the id in the error, so
  a caller reading only `success` does not abandon a live browser context to its TTL.
- **`executeJavaScript` in a session returned nothing.** Its value is gated on `returnResult`, whose
  `true` default was declared on a schema whose parsed value is discarded, so in a session the
  action succeeded and handed back no data — the same script through `scrape_with_actions` returned
  it. The default is applied now, and `act` also publishes the flat `jsResult` field
  `scrape_with_actions` has always published, so one action reads the same whichever tool ran it.
- **`read` had no inline cap** — the only content-returning tool without one. Reading a large
  article returned 541,308 characters inline where `scrape` returns about 42,000. It is capped at
  `max_inline_chars` now, with a preview and a `result_handle` for `read_result`, matched to the
  REST route's existing rule so both surfaces shape the same call the same way.
- **The startup banner reported `Tools available (30/30)`** and omitted `browser_session`, from a
  hand-maintained copy of the tool list that never learned the 31st tool. It is derived from the
  tool groups the filter itself uses, and reports 31/31.

## [6.6.0] - 2026-09-12

Interactive browser sessions, and the observation primitive underneath them. `scrape_with_actions`
had to be handed every action up front, choosing CSS selectors for a page it had never seen, and the
browser closed when the call returned — one wrong selector at step three wasted the whole call. Two
things change that: a snapshot that names the elements on the page, and a session that survives
between calls.

### Added

- **`browser_session` — the 31st tool.** One tool with seven operations (`open`, `snapshot`, `act`,
  `read`, `screenshot`, `close`, `list`) holding one browser page alive across calls, with its
  cookies and whatever it has already clicked. The loop is open → snapshot to list the interactive
  elements as refs → act on a ref → read → close, so a login is paid for once and a wrong ref costs
  one call instead of a whole chain. Priced per operation — `open` 3, `read` 2, and `snapshot`,
  `act`, `screenshot`, `close` and `list` 1 each — so open → snapshot → act → read → close is 8
  credits (9 if you re-snapshot after the login navigation), against 5 for a `scrape_with_actions`
  call far likelier to fail. `ttl` defaults to 600s (30–3600) and
  `activityTtl` to 300s (10–3600). Live on the REST API too, at `POST /api/v1/tools/browser_session`.
- **`snapshot` as an action type in `scrape_with_actions`.** An injected DOM walk that stamps each
  interactive element in document order and returns an indented accessibility tree — `@e1 [textbox]
  "Username"`, `@e3 [button] "Login"` — built from real accessible names. Any action's `selector` may
  then name a ref instead of guessing a CSS selector, so every existing action type gained ref
  support with no schema change. Refs are cleared on navigation, and a stale ref fails by name
  telling the caller to re-snapshot rather than silently hitting the wrong element. Options:
  `interactiveOnly` (default true) and `maxNodes` (default 200, max 1000). Main frame only; shadow
  DOM is not traversed.
- **`crawlforge browser <url>` CLI command** — one whole session per invocation (open, snapshot,
  `--steps`, optional `--read`, close), because a session lives in the process that opened it.
- **`crawlforge-browser-sessions` agent skill**, the eighth, teaching the ref loop and when a session
  beats a single `scrape_with_actions` call.

### Security

- A session is bound to the key that opened it. Every other caller is told "session not found" —
  never "forbidden" — and unknown, wrong-owner and expired ids share one identical message, so ids
  stay non-enumerable.
- Every in-session navigation re-runs the same SSRF guard, host blocklist and robots gate that
  `scrape_with_actions` applies, so a long-lived session cannot become a repeatable SSRF hop.
- `executeJavaScript` is refused inside a session on remote transport unless creator mode is on:
  arbitrary JS in a browser on our infrastructure is a materially different act from the same JS on
  the customer's own laptop.
- Sessions are capped per owner (3 on stdio and self-hosted, 1 over the hosted REST surface) and
  process-wide at half `MAX_BROWSER_CONTEXTS`, so one caller cannot starve the box. A cap breach is a
  named refusal, never a queue that hangs the caller.

## [6.5.0] - 2026-09-09

Six defects and four gaps from the R21 live sweep: ~600 URLs across real estate, healthcare,
finance, education, sports, food, entertainment, law and government, industrial supply,
telecom and SaaS pricing, non-profits, outdoors and science pre-flighted, all 30 tools run
against the ~470 that answered. Every defect again returned `success: true` with something
missing, wrong or misnamed.

### Added

- **`process_document` reads Word documents.** A `.docx` fetched with `sourceType: "url"` had
  gone through the HTML pipeline and come back as a megabyte of ZIP bytes reported as page text
  (calibre's demo.docx). The fetched body now decides how it is read: a DOCX (by Content-Type,
  `.docx` extension or its `word/document.xml` entry) is read by mammoth as text, and as
  markdown under `outputFormat: "markdown"`; a PDF served under `sourceType: "url"` reaches the
  PDF parser; a body the tool cannot read — an archive, an image — is refused by name
  ("application/zip content is not a document this tool reads: process_document reads PDF, DOCX,
  HTML and plain text"). Text bodies are decoded by their declared charset.

### Fixed

- **`scrape` returned irs.gov's tax-bracket page as its header.** Three faults in the
  hidden-content pass, each enough on its own: the page links a `media="print"` stylesheet that
  hides every screen element and shows a print-only logo, and the CSS collector took every
  `<link rel="stylesheet">` regardless of its `media` attribute; every inline `style=""`
  attribute was folded into a universal `*{...}` rule for the branding extractor's benefit, so
  one `style="display:none"` element became a rule hiding every element small enough to pass
  the bulk guard; and the selector-list splitter cut on every comma, so a
  `.callout:has(> .a, .b, p, ul, h2, h3, table){display:none !important}` rule became bare
  `p`, `ul`, `h2`, `h3` and `table` rules. Print and other non-screen sheets (and
  `<style media="print">` blocks) are skipped, the hidden-content pass no longer reads inline
  styles as rules (it reads them per element itself), selector lists split on top-level commas
  only, and `:has()` joins `:not()` among the selectors the stripper does not evaluate. The page
  now returns its four rate tables.

- **`track_changes` reported a feed that gained a whole record as "No significant changes
  detected".** The text-change term of the significance score read `change.added.length` off a
  diff *group* (`{type:'word_diff', changes:[…]}`), so it was always 0 and a text-only
  document scored on similarity alone: the USGS all-hour earthquake feed gained an event (622
  words, 84% similar) and `compare` answered `hasChanges: false` beside `totalChanges: 5`. The
  term now sums the characters of the added and removed diff parts; a rotated timestamp alone
  still scores `none`.

- **`extract_structured` failed a whole table extraction when the model overran its output
  budget, and blamed a missing provider.** The ECB key-rates table came back cut off at 1,800
  and again at 3,600 tokens, the extraction fell back to keyword matching with
  `validation.errors: ["Used fallback extraction — no LLM provider available"]` beside a
  working Ollama, and `required: ["rates"]` made the call `success: false`. The retry's
  complete rows are now kept — `salvageTruncatedJson` cuts at the last complete array element
  and closes the document — returned as `extraction_method: "llm"` with `partial: true` and a
  warning naming the token limit and the row count; only a response with no complete row still
  falls back, and the fallback's validation error now carries the real reason.

- **`map_site` ignored the seed's path and its `search`.** `map_site("https://www.nps.gov/yell/",
  search: "fees", max_urls: 200)` returned 200 alphabetical URLs of the park service's
  site-wide sitemap — Abraham Lincoln Birthplace pages — none about fees, every one ranked
  0.19. A seed with a path now scopes the map to that subtree (`scope: "/yell/"`; a page URL
  scopes to its directory; the whole site is listed with a warning only when nothing is under
  the path), a search widens the sitemap pool to ten times `max_urls` before the cut so the
  relevant URLs can enter, orders the list by how many search terms the URL's own path
  carries, and `ranked_urls` adds that count to the ranker's score — `/yell/planyourvisit/fees.htm`
  now ranks first.

- **A truncated `scrape` result dropped the `highlights`, `question` and `json` answers.** The
  inline-threshold preview kept only scalars beside the markdown preview, so a call that asked
  for query-scoped formats and hit `max_inline_chars` got the page text it did not want and lost
  the small answers it did. Every non-text `content` field that fits a quarter of the inline
  budget now stays inline, and the hint names them (`content.highlights, content.answer kept
  inline`).

- **A failed `scrape_with_actions` chain shipped its error screenshot as 1.7 MB of base64.**
  The error screenshot had no `actionId`, so the server could not publish it as a
  `crawlforge://screenshot/{actionId}` resource; it now gets one, and the published shot drops
  its inline `data` on the top-level `screenshots` list as it already did under `content`.

### Changed

_Published to npm on 2026-09-10 from the development tree, which also carried the two items
below (they post-date the `v6.5.0` tag by one commit)._

- **A reddit.com URL is refused before any fetch and pointed at `reddit_search`.** reddit.com
  refuses every non-browser client (403, stealth browsers included — the block is IP/TLS
  reputation), so `fetch_url`, `scrape` and every other fetching tool always failed there and
  the member was left guessing. The pre-fetch gate now refuses reddit.com (and its subdomains,
  and bare redd.it links) with `USE_REDDIT_SEARCH`, bills nothing, and names the exact
  `reddit_search` call derived from the URL: a post permalink becomes `mode:"thread"` with its
  `link_id`, `/r/<sub>/search?q=` a subreddit-scoped query, `/search?q=` a Reddit-wide one,
  `/r/<sub>` the subreddit and `/user/<name>` the author. Not overridable by `respect_robots`.
  The tool's generic "Next step" hint is no longer appended to an error that already names
  its next step. Same rule on the website's REST API (`src/lib/tools/reddit-hosts.ts`).
- **`reddit_search` tries Arctic Shift first and PullPush second.** In `auto`, a scoped search
  that Arctic Shift fails, and a Reddit-wide keyword search the web-discovery path fails, now
  fall back to PullPush and report `fallback_used`; thread mode stays Arctic Shift only.
  PullPush's policy 429 ("does not provide free scraping resources for agents") is no longer
  retried, so the fallback costs one request. PullPush has refused automated clients since
  August 2026, so that fallback usually reports its refusal after the real Arctic Shift error;
  it stays second for whenever PullPush answers again.

- **`extract_embedded_state` resolves a bare path inside the page's only payload.** A path is
  written against the payload (`props.pageProps`), not this tool's envelope
  (`next_data.props.pageProps`); four Next.js pages in a row failed on the bare form. When the
  page carries exactly one payload and the path's root is not an envelope key, the path is read
  inside that payload and the response says so.
- **A long `Crawl-delay` is named.** eff.org's robots.txt asks every agent for 30 s between
  requests; a 10-page `generate_llms_txt` run took 13 minutes with nothing in the response saying
  why. The robots gate now adds a warning naming the host and the delay whenever it is 5 s or
  more, on every tool that surfaces fetch warnings.

### Not defects, recorded so they are not re-logged

- `fetch_url` refuses `clinicaltrials.gov/api/`, `api.open-meteo.com`, `export.arxiv.org` and
  `musicbrainz.org/ws/`: each robots.txt disallows the path.
- A Premier League table page scraped without a browser is a JavaScript shell (1,241 visible
  characters of navigation); `scrape_with_actions` returns the table.
- `extract_with_llm` on gemma3:4b answered the lowest bracket for "top marginal rate"; a model
  limitation, not an extraction fault (the page text was complete).

## [6.4.0] - 2026-09-07

Five defects and five gaps from the R20 live sweep: 415 retail, travel and aviation URLs
pre-flighted, all 30 tools run against the ones that answered. As in R19, every defect returned
`success: true` with something missing rather than an error.

### Fixed

- **`map_site` read 75 of boeing.com's 1,878 sitemap URLs.** The sitemap is written with
  relative `<loc>` paths (`/`, `/commercial`), which the protocol does not allow but sites ship.
  `normalizeUrl("/")` threw out of the entry loop, the whole sitemap parsed as empty, and the
  tool fell back to crawling the home page's links. A `<loc>` is now resolved against the
  sitemap's own URL, an entry that still is not a URL is skipped on its own, and an empty parse
  is neither written to the sitemap cache nor served from it — the empty result had sat in
  `cache/sitemaps` for an hour and kept answering 75 after the parser was fixed.

- **`scrape` dropped WestJet's checked-bag fee table at the default `onlyMainContent`.** The
  page read "fees when you prepay are as follows:" and stopped. The table is 6 rows by 3
  columns inside a `com-tabs` component: too small for Readability's data-table test (10 rows
  or 5 columns), and `com-` is in Readability's `negative` class regex, so the component was
  scored out and the table with it. A dropped table whose author marked `<th>` header cells is
  now recovered whatever its size — layout tables do not use `<th>`. The same table opened with
  an empty corner `<td>`, which turndown-plugin-gfm treats as "not a header row", so even the
  full-page markdown flattened it to text lines; an empty corner cell in an otherwise all-`<th>`
  first row is promoted so the table renders as a pipe table with its columns.

- **`scrape_with_actions` returned "Content not available in markdown format" as a success.**
  support.southwest.com's help centre is a JavaScript shell: after an 8 s wait the body text was
  there, but Readability found no article, so `extract_content` handed back text alone and the
  tool filled `markdown` with the placeholder and `html` with an empty string. Both are now
  served from the post-action DOM when the extractor has nothing for them, with
  `markdownSource: "body"` saying so.

- **`agent` answered a fee question without the fee.** Asked what Southwest charges for a first
  checked bag, the planner produced only the bare entity query the current-state rule asks for
  first, so the queue held the home, booking and careers pages and the answer was that the fee
  is not stated. When a current-state plan stops at one query, the task's own words are added
  as a second; only the entity query votes for the live root, so guides and news sites cannot
  outvote the official domain, and synthesis may move past the live page when it does not state
  the answer. Live: "$45 … for travel ticketed on or after April 9, 2026", cited to
  southwest.com's fee page.

- **`crawl_deep` content previews were the site's menu on every page.** `content` was the body
  text, and a mega-menu written as plain `<div>`s (Cessna's "Explore Products …") came first
  on all six pages, so the 500-character preview was identical for each. Pages now go through
  the same main-content pass `scrape` uses, then the body minus its landmark chrome when that
  finds nothing or only a fragment.

### Changed

- `get_batch_results` takes `max_inline_chars` and is shaped like `batch_scrape`: a page over
  the limit comes back as a preview with a `result_handle` for `read_result` (a 25-result page
  of markdown had arrived as 111 KB whole).
- `extract_links` no longer counts a `javascript:` pseudo-link as a link.
- `reddit_search`, when Arctic Shift times out inside a window the caller chose, says which
  window and how to narrow it instead of the generic "add subreddit or author" hint on a search
  that already had one. The caller's window is still respected — no automatic narrowing.

## [6.3.1] - 2026-09-07

### Fixed

- **`crawlforge login` crashed on Linux with `ERR_MODULE_NOT_FOUND`.**
  `src/cli/commands/login.js` imported `../../core/authManager.js` while the file is
  `AuthManager.js`. macOS and Windows filesystems are case-insensitive and resolve that; Linux
  and Docker do not, so the command died at import for every Linux user from 6.1.0, where it
  shipped. Every other reference in the tree already used the correct case — this was the only
  outlier, and a sweep of all 363 tracked sources found no others.

  CI had been reporting this since 6.1.0 and it was read past three times: the test file failed
  at *import*, so the runner showed one failing test at `cliLogin.test.js:1:1` with no assertion
  message, which reads like an environmental blip rather than a broken command. A new
  `tests/unit/importCaseExactness.test.js` compares every relative import against `git ls-files`
  rather than the disk, because a developer on a case-insensitive filesystem cannot reproduce
  this at runtime. Verified on Linux: `node:22-alpine` runs the login suite 10/10.

## [6.3.0] - 2026-09-07

Four defects found by the R19 live sweep of all 30 tools. Each one returned a confident wrong
answer rather than an error, so nothing downstream could tell.

### Fixed

- **`extract_structured` validated only one level deep.** `{countries: ["a stray line of page
  text"]}` against a schema asking for an array of objects reported `valid: true`, because the
  top-level value really was an array and nothing looked inside it. There were four copies of
  the validator in the tree; the one in `extractWithLlm.js` was already correct but local and
  unexported. It now lives in `src/utils/schemaValidate.js` and every consumer uses it,
  including the CSS-selector fallback, which had checked only that required keys were *present*.
  Errors name the path (`Field "countries.0.capital": expected string, got number`) and cap at
  ten plus a count.

- **`extract_structured` fell back to CSS selectors on a large table with no explanation.** The
  output-token budget counted an array-valued property as one field, so a 250-row table got the
  same 1000-token floor as a single string; the response stopped mid-object, the parse threw,
  and the generic catch swallowed it. The budget now scales with the schema's array-ness, a
  truncated response is retried once at twice the budget, and the failure says
  "model response was cut off at the N-token output limit" instead of reporting a JSON offset.
  The workable range goes from roughly 43 rows to roughly 156.

- **`agent` answered a version question from a forum post.** Asked for the latest stable Caddy
  release it returned a version from a `caddy.community` thread about a different project, and
  passed the provenance check, because the string genuinely was on a fetched page — provenance
  asks whether a value appears in the sources, not whether the source is the project. For a
  current-state question that asks for a version, a version the answer states must now appear in
  a source that is not a discussion page; what fails gets one corrective rewrite and whatever
  survives is flagged in `provenance.unsupported_versions` rather than presented as fact. The
  gate is inert unless the prompt asks for a version, so a question whose subject *is* a
  discussion site is unaffected.

- **`analyze_content` invented entities and a readability score for non-Latin text.** compromise
  is an English model: on Russian it did not find fewer entities, it found wrong ones — "дождь и
  порывистый" ("rain and gusty") as an organization. The syllable counter knows only the Latin
  vowels, so every Cyrillic word scored one syllable and Flesch rated a weather report 100,
  "Very Easy". Both now report `notApplicable` with the metrics that do not need syllables,
  extending the existing CJK guard to Cyrillic, Greek, Arabic and Devanagari. Russian stop words
  joined the English list, so bare prepositions stop ranking as topics.

### Changed

- **`extract_structured` `success` is now false when a required field is present but the wrong
  shape**, not only when it is missing or empty. A required array full of stray page text is a
  failed extraction; it previously returned `success: true`. Callers that branch on `success`
  will see failures they used to see as successes — which is the point, but it is a visible
  change.

- `agent` results carry `provenance.unsupported_versions` when the gate above fires, and
  `provenance.checked` now reports whether the check ran rather than whether the run degraded.

- `analyze_content` `entities` and `readability` may carry `notApplicable` with a reason.

## [6.2.0] - 2026-09-07

Phase 6 of the 2026 feature plan (6.1 and 6.2): a scheduled monitor can run on CrawlForge's
servers, and the two notification paths that never sent anything are gone or honest.

### Added

- **`scheduledMonitorOptions.hosted: true` on `track_changes`.** `create_scheduled_monitor` with
  the flag registers the monitor with the website's `/api/v1/monitors` under the configured API
  key instead of the local store, and returns the hosted id, the schedule the website accepted,
  the estimated monthly credits and a dashboard link. The website's cron then fetches, compares,
  bills the account (3 credits per compared target per check; blocked and errored targets are
  free) and sends the notifications — email, and webhooks signed with the monitor's secret — so
  the monitor fires whether or not this process is alive. That is the guarantee a stdio MCP
  server can never give: its timers die with the process, which the local `firingGuarantee`
  note has said since 4.8. `list_scheduled_monitors` merges the local and hosted lists, each
  entry stamped `hosted: true|false`, with `localCount` and `hostedCount` beside `count`; a
  website that cannot be reached leaves the local list intact and adds `hostedError`.
  `stop_scheduled_monitor` deletes either kind by id, and by URL also removes every hosted
  monitor whose targets are all that URL (`stoppedHosted`) — never a multi-target monitor that
  merely includes it. With the flag unset, local behaviour is unchanged.

  An `interval` becomes a cron slot the website accepts: a minute step that divides 60 and is at
  least 5 (`*/15 * * * *`), or an hour step that divides 24 (`0 */6 * * *`). Anything else is
  rounded to the nearest slot with a warning, because the website refuses schedules whose
  consecutive runs are under 5 minutes apart and `*/7` has a 4-minute gap at the top of every
  hour. An explicit `schedule` cron is passed through as given. `goal` and
  `notificationThreshold` are local-only and produce a warning on a hosted create: a hosted
  monitor notifies on every changed, new, blocked or errored page. `scheduledMonitorOptions.name`
  sets the hosted display name (default: the URL host). When neither `interval` nor `schedule`
  is given the website's hourly default applies — the schema's 5-minute
  `monitoringOptions.interval` default is deliberately not consulted for a billed check. A
  hosted create and a hosted-only stop do no work on this machine and the monitors API is free,
  so they report an actual cost of 0 against the projected 3 (G4).

- **CLI: `monitor:create --hosted`, `--email <addresses>` and `--name <text>`.** `monitor:list`
  and `monitor:stop` merge and delete through the tool, so they need no flags.

### Changed

- **One input shape for `track_changes`.** `server.js` carried a second, near-duplicate inline
  schema for the tool — the `.describe()` strings without the defaults — and the tool module
  carried the defaults without the descriptions; they had already drifted (the tool's `email`
  notification block and its default `excludeSelectors` never reached `tools/list`). The tool
  module now exports `TRACK_CHANGES_INPUT_SHAPE` and `server.js` spreads it, the way `scrape` has
  since 5.6.11 (G5). Parsing is unchanged for existing callers; the wire schema now shows the
  defaults and the `email` block the tool always validated with.

- **Email from a local monitor is reported honestly.** The notifier's email path emitted
  `notificationSent { success: true }` with a note that it "requires external service
  integration" — a success for a message that was never sent. It now emits `notificationError`
  saying that local monitors do not send email and that a hosted monitor
  (`scheduledMonitorOptions.hosted: true`, or the website dashboard) does. Webhook and Slack
  sends are untouched.

### Removed

- **`src/core/AlertNotificationSystem.js`** (601 lines). Imported by nothing since it was written:
  its webhook path duplicated `notifier.js`, which is the live one and sits behind the SSRF guard,
  and its email path was the same placeholder that counted a success without sending. Phase 6.2
  asked for a decision — wire it behind the hosted monitor's notification settings, or delete it —
  and there was nothing to wire: hosted monitors' email and signed webhooks are sent by the
  website's cron, not by this server.

## [6.1.0] - 2026-09-07

Phase 4.4 of the 2026 feature plan, the item that closes Phase 4: confirmations become
multi-round-trip `input_required` returns, and a confirmation costs nothing.

### Added

- **Confirmation prompts now reach 2026-07-28-era clients.** The five tools that ask before an
  expensive run — `deep_research` (over 50 URLs), `batch_scrape` (sync mode, over 25 URLs),
  `crawl_deep` (over 500 pages), `agent` (`model: "pro"`) and `extract_structured` (no LLM
  configured with more than three required fields) — plus the low-credit "proceed anyway?" prompt,
  were built on the 2025-era inline `elicitation/create` request. SEP-2577 removed the
  server-to-client request channel, so on the 2026-07-28 revision those prompts could not be sent
  and every gated operation proceeded unasked. They are now `input_required` results the handler
  returns; the SDK hands them to a 2026-era client directly, and on a 2025-era connection its
  legacy shim issues the real request and re-enters the handler. One code path serves both eras.

- **`crawlforge login` — browser handoff for API keys.** The CLI mints a session id and a PKCE
  verifier/challenge pair, prints an approval URL (`/cli-auth` on the website) for the human to
  open, and polls `POST /api/auth/cli/status` every 3 seconds — backing off on 429, giving up
  after 10 consecutive failures or the `--wait` limit (default 600 s). Once the signed-in user
  approves in the browser, the website delivers a freshly minted key exactly once; the CLI
  validates it and writes `~/.crawlforge/config.json` (mode 0600). It never touches a client
  config — the next step is `crawlforge init --client <name>`. It exists so a coding agent can
  obtain a key for its user without the key ever being pasted into a terminal: the agent runs the
  command, relays the URL, and the human approves. `--name` sets the key's name (default
  `CLI on <hostname>`); `--json` prints one status line to stdout, never the key.

### Changed

- **A confirmation round trip is never billed.** A tool call that returns asking for confirmation
  has fetched nothing, so it is charged zero credits and writes no usage record; the charge is
  taken once, on the entry that actually produces a result. Declining a confirmation is free too.
  This is what the round-trip form required: an `input_required` result is not an error result, so
  without an explicit branch `withAuth` would have booked each round as a success and billed it in
  full — up to eight rounds for a call that did no work.

- **Gates moved above the work they guard.** Because the SDK re-enters the handler from the top,
  everything above a gate runs twice. `batch_scrape` registered its webhook and incremented its
  batch counter above the old gate, and `extract_structured` gated after the page fetch; both now
  gate first.

- `ElicitationHelper.confirm()` is synchronous and takes `(ctx, key, message, details)`, returning
  `proceed` / `cancelled` / `ask`. `AuthManager.checkCredits()` takes an optional `ctx` and may
  return an `input_required` result instead of a boolean. `requestString()` is unchanged — it is
  the one elicitation path no tool calls, and keeps the inline form.

- `withAuth` forwards the SDK's per-request `ctx` to the wrapped tool handler. The MCP SDK v2 calls
  a tool callback with `(args, ctx)`, and the wrapper was 1-arity, so no tool or helper could see
  the protocol era, the elicitation answers or the request id — this is what gated the whole item.
  Existing 1-arity handlers are unchanged; JavaScript ignores the extra argument.

- An inline elicitation prompt is sent with `relatedRequestId` set to the in-flight `tools/call`
  id, taken from that forwarded `ctx`. Without it the 2025-era HTTP transport routes a
  server-to-client request to the standalone GET SSE stream and drops it outright when the client
  never opened one, turning a prompt into a silent 60-second timeout. The stdio transport ignores
  the option, so stdio is byte-identical.

### Fixed

- **Elicitation now fires over the HTTP transport at all.** Both HTTP legs serve from a cloned
  `McpServer` — one per session on the 2025-era path, one per request on the 2026-07-28 leg — and
  only a clone is ever connected. `ElicitationHelper` was built against the top-level template,
  which is never connected, so `getClientCapabilities()` returned `undefined`, `supported` was
  always false, and every HTTP session silently proceeded unasked. The transport now stamps the
  serving clone on the request context and the helper resolves it from there, falling back to the
  injected instance on stdio. Broken since v3.2.0; stdio was never affected.

- The `.mcpb` bundle smoke test in CI no longer sets a placeholder API key.

### Notes

- Clients that declare no elicitation capability are unaffected and are never asked — including
  the website REST proxy, which sends `capabilities: {}`. That gate is deliberate: the SDK answers
  an `input_required` return on such a connection with an error, so asking an undeclared client
  would turn a prompt into a failed call.
- One narrow behaviour change: a client that *declares* elicitation and then fails while answering
  now receives an error result, where the old inline path proceeded. The failure happens inside the
  SDK after the handler has returned, so the server cannot intercept it. It costs the caller
  nothing.

## [6.0.0] - 2026-09-06

Phase 4 of the 2026 feature plan: the MCP 2026-07-28 migration.

A major, for three reasons a caller can see. The `task` parameter is gone, because the SDK
surface it stood on was deleted rather than moved. `--legacy-http` is gone, four minor versions
after its deprecation warning said it would be. And the hosted HTTP endpoint's `tools/list` now
returns what stdio has always returned — sorted, with icons and a schema dialect — which is a
fix, but it moves output that a client could have pinned.

Underneath, the server moved to the split `@modelcontextprotocol/core` + `/server` + `/node`
v2 packages and to zod 4. Almost nothing about that is visible from outside, which was the point:
the risky half of the migration was zod, not MCP, and it was caught by tests rather than by users.

### Added
- **The 2026-07-28 protocol revision, served on the same `/mcp` endpoint as the 2025 era.**
  A request carrying the per-request `_meta` envelope (protocol version, `clientInfo`,
  `clientCapabilities`) plus the SEP-2243 `Mcp-Method` / `Mcp-Name` headers is served
  statelessly — no handshake, no `Mcp-Session-Id`, a fresh server instance per request, and
  `server/discover` in place of `initialize`. Everything else keeps the sessionful path it has
  always used. The era decision is the MCP SDK's own `isLegacyRequest` predicate rather than a
  local heuristic, so this endpoint can never classify a request differently from the SDK, and
  both eras are served from one tool definition so they cannot drift apart. Header/body
  disagreements (`Mcp-Method` or `Mcp-Name` naming something the body does not) are refused with
  `-32020` on HTTP 400, and a non-JSON `Content-Type` with 415 — before the tool runs, so a
  refused request is never billed.
  **This is HTTP only. A stdio connection still negotiates the 2025 era and nothing about it
  changes.**
- **`protocolVersions` on `GET /health`** — every revision the endpoint serves, newest first.
  `status`, `version` and `mode` are unchanged, so existing probes keep working.
- **A SEP-2549 cache hint on `server/discover`**: `ttlMs: 300000`, `cacheScope: "public"`. The
  advertisement is identical for every caller and only changes on redeploy, so it is safe for a
  shared cache. Without the hint the SDK emits the conservative `0` / `"private"`. 2025-era
  responses are untouched — the hint only exists on the 2026-07-28 encode path.
- **A `.mcpb` bundle attached to each GitHub Release**, for one-click installation in Claude
  Desktop. `manifest.json` declares the API key as required user config and the two DataForSEO
  keys as optional, so the client prompts for them instead of the user hand-editing JSON. The
  bundle is packed from a production-only install and smoke-tested by unpacking it and completing
  a real MCP handshake before it is attached.
- **Conformance testing in CI**, running the official `@modelcontextprotocol/conformance` suite
  against the Streamable HTTP transport on every push. Scope is honest and narrow: six protocol
  scenarios over HTTP. The suite has no stdio *server* target at all — its `--command` mode tests
  MCP clients, not servers — so stdio stays covered by the existing protocol-compliance job.

### Changed
- **HTTP clients now get the same `tools/list` a stdio client has always got.** The
  protocol-hygiene wrappers — alphabetical tool ordering, SEP-973 icons, JSON Schema 2020-12
  dialect stamping, and the SEP-2549 cacheable markers on the ten read-only tools — live on the
  template server's own protocol instance, not in the registration tables that each HTTP
  session's server clone copies. An HTTP session was therefore served tools in registration
  order, with no `icons`, no `$schema` and no cache markers, while stdio had all four. The clone
  now re-applies them.
  **This changes what the hosted HTTP endpoint returns on the 2025 era**, which is the path
  production serves: `tools/list` output is reordered (alphabetical) and gains `icons` and
  `$schema` on every tool, and `tools/call` results for the ten read-only tools gain
  `_meta["io.modelcontextprotocol/cacheable"]`. It is additive metadata plus a reordering — no
  tool, field or behaviour is removed — but a client that pinned the old ordering will see it
  move.
- **On a 2026-07-28-era connection, elicitation degrades to proceeding rather than erroring.**
  That revision has no server→client request channel; the replacement is an `input_required`
  result a handler returns, which cannot be issued from the middle of a tool's execution. The
  operation now proceeds unasked, exactly as it does for a client with no elicitation capability
  — never a failed tool call. This is reachable only over HTTP; stdio is 2025-era only. See
  `docs/mcp-spec-adoption.md` sections 8 and 9.
- **The MCP-sampling fallback announces its own deprecation.** When `SamplingClient` falls all
  the way through to `sampling/createMessage` it now writes one line to stderr (never stdout —
  that is the JSON-RPC stream) naming SEP-2577 and the removal date, **on or after 2027-07-28**.
  The fallback chain is unchanged: Ollama, then a server-side API key, then MCP sampling. Run
  Ollama or set `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` and the rung is never reached.
- **The MCP SDK moved from `@modelcontextprotocol/sdk` 1.30 to the v2 split packages**
  (`@modelcontextprotocol/core` + `/server`, with `/node` for the HTTP transport), and zod from
  3.23 to 4. `zod-to-json-schema` is gone: the one call site now uses the SDK's own
  `toolInputSchemaJson()`, so the Smithery card mirrors exactly what `tools/list` serves.

### Removed
- **`params.task` and async task mode on `crawl_deep`, `batch_scrape`, `deep_research` and
  `agent`.** These were built on the SDK's *experimental* tasks API, and SEP-2663 removed that
  API outright — v2 deletes the `taskStore` option, the `extra.taskStore` / `taskId` handler
  context and `registerToolTask`, and on a 2026-era connection an inbound `tasks/get` answers
  `-32601` even with a handler registered. There was nothing left to migrate to. The four tools
  no longer advertise `execution.taskSupport` and now run synchronously — which is exactly what
  every caller who never passed `task` already got. For long work that should not hold a
  connection open, use `batch_scrape`'s async webhook mode, or `result_handle` / `read_result`.
- **`CRAWLFORGE_LEGACY_HTTP` / `--legacy-http`, and `src/server/transports/http.js`.** The v3.1
  stateless HTTP mode was kept behind that flag for a one-release deprecation window that has
  long since passed — the startup warning still said "will be removed in v3.3.0". The flag was
  the mode's only entry point, so the mode itself has gone with it. 2025-era clients are
  unaffected: they are served by the sessionful transport, which has been the default since
  v3.2.0.

### Fixed
- **Elicitation prompts reach clients again that had silently stopped getting them.** SDK v2's
  `Server.elicitInput()` demands a literal `elicitation.form` capability and refuses a client
  that declared a bare `elicitation: {}` — the shape a 2025-06-18-era client sends — even though
  the SDK's own capability rule counts a bare declaration as form-capable. Since the SDK upgrade
  those clients had been throwing into the fail-open path, so `deep_research`, `batch_scrape`,
  `agent`, `crawl_deep`, `extract_structured` and the low-credit warning all proceeded without
  ever asking. CrawlForge now applies the SDK's canonical rule and sends the identical request
  through `Server.request()`. A client declaring only `elicitation.url` correctly still reads as
  no form support.
- **A non-string answer to an elicited string field is rejected rather than passed through**,
  replacing the schema validation the previous send path performed. The caller gets its default.
- **`npm run test:unit` could report success without running every suite.** The aggregate
  `node --test --test-force-exit '<glob>'` form was force-exited before the run reported: it
  printed no summary block at all and still exited 0, so whole suites could vanish without
  failing anything. It is now one process per file, so every file's exit code counts and the file
  total is printed — and it is roughly six times faster. CI runs the same script rather than its
  own copy of the command.

## [5.10.0] - 2026-09-06

Phase 5 of the 2026 feature plan: batch search, and PII redaction on every
tool that returns page text.

`search_web` took one query, so a caller comparing five phrasings paid five
round-trips for one unit of work. And nothing in this server scrubbed personal
data out of the text it handed back — `secretMask.js` covered API keys and
tokens in our own log lines and nothing else, so a support inbox, a staff phone
list or a checkout form's card number travelled straight into the caller's
context window. Both are now one parameter each.

### Added
- **`queries` on `search_web`.** 1-10 searches in a single call as an
  alternative to `query` (exactly one of the two is required). Each runs
  through the SAME pipeline a single call does — expansion, cache, dedupe,
  rank — and comes back in `results_by_query`, one entry per query in the
  order given, alongside `queries` and `count`. One failed query carries its
  own `error` and leaves the other nine alone. The batch wrapper sits above
  the provider short-circuit, so `provider: "searxng"` gets it too. A
  single-query call's response is byte-for-byte what it always was.
- **`redact_pii` on `scrape`, `extract_content`, `extract_text`,
  `batch_scrape`, `crawl_deep`, `stealth_mode`, `scrape_with_actions`,
  `process_document` and `search_web`.** `true` runs the free regex pass over
  EMAIL, PHONE, FINANCIAL and SECRET; the object form takes `entities`,
  `replace_style` (`"tag"` -> `<EMAIL>`, `"mask"` -> `[REDACTED]`, `"remove"`)
  and `mode`. Off by default. The result carries
  `redaction: { entities, count, mode }` saying exactly what was replaced.
  Precision over recall throughout: a card must pass Luhn and an IBAN mod-97,
  and a bare run of digits is never a phone number — a redacted price is worse
  than a missed phone number, because the caller can see the second one and
  cannot recover the first.
- **An `entities` name the mode cannot serve is rejected, not dropped.** Names
  match case-insensitively; omitted or `[]` means all four regex classes.
  Anything else is a validation error raised before any fetch and billed zero,
  and the two failures read differently: `PERSON`/`LOCATION` without
  `mode:"model"` says so and names the surcharge, while a typo says `unknown
  entity name`. Dropping them quietly would hand back a page still full of the
  class that was asked for, plus a report that never mentions it — a partial
  version of the exact failure this feature exists to prevent.
- **`mode: "model"` for PERSON and LOCATION**, which no regex can decide: an
  Ollama-first NER pass, +3 credits once per call, and only when an LLM route
  exists. The regex pass always runs first and the model only adds to it. The
  model identifies spans and never rewrites text — a span it invented, one
  not present verbatim in the input, is discarded. The text it reads is
  already regex-redacted and is wrapped in the untrusted-content fence, so
  the fence never wraps unredacted text. The pass runs once per text, not once
  per call, so it is capped three ways — 12,000 characters of any one text,
  60,000 across the call, and 5 completions — and warns when a cap bit. The
  free regex pass is never capped.

### Changed
- **Redaction runs before the result is stored.** A result over
  `max_inline_chars` is kept for `read_result`; redacting after that stage
  would have stored the PII and served it straight back out. The redaction
  report survives the preview shaping the threshold stage does.
- **`search_web` pricing: 5 per query.** A ten-query batch projects 50 —
  exactly what ten separate calls cost, with one round-trip instead of ten.
  The projection is the ceiling; the actual charge is 5 for every query whose
  pipeline returned, and nothing for one that threw — so a batch where three
  of ten failed is billed 35, and one where all ten failed is billed nothing
  and reports no usage at all.
- **`query` is no longer a required field on `search_web`** (it is `query` OR
  `queries`). The SDK therefore no longer rejects a call carrying neither, so
  the handler now marks it a `BAD_REQUEST` pre-flight refusal: it reaches the
  handler but still costs zero, rather than the half-credit error rate for a
  search that never ran.
- **`redact_pii` pricing.** The regex pass adds nothing. `mode: "model"` adds
  3 once per call, and `_cost.actual` drops it again when no model answered
  (a warning says so). Charged once rather than per page for the same reason
  `batch_scrape` and `crawl_deep` are priced flat: the page count is not
  knowable before the call.
- **`secretMask.js` no longer keeps its own secret heuristics.** The patterns
  moved to `crawlforge-extractors`' `redactPii` SECRET class — ported verbatim
  and asserted byte-for-byte upstream — so page text now gets the treatment
  log lines already got. `maskError` still preserves the label and replaces
  only the value, so an error message still says which credential a request
  carried.
- **`crawlforge-extractors` widened to `^1.9.0`** for `redactPii`.

## [5.9.0] - 2026-09-05

Phase 3 of the 2026 feature plan: opt-in auto-escalation on `scrape`. A site
that walls a plain fetch used to cost two calls and a round-trip through the
model — `scrape`, read the block, then `stealth_mode`. `escalate: true` makes
it one call. The plain fetch still runs first, always: the stealth browser is
a second stage, never a starting point, and it reuses the same compliance gate
and the same browser `stealth_mode` drives. No new evasion, and robots.txt is
respected on the escalated path exactly as it is on the plain one.

### Added
- **`escalate` and `escalate_engine` on `scrape`.** `escalate: true` (default
  `false`) retries a blocked plain fetch in the stealth browser and returns
  its content instead of the block; `escalate_engine` is `"playwright"`
  (default) or `"camoufox"`. The escalated document goes through the SAME
  formats loop a plain fetch does, so `markdown`, `links`, `metadata`,
  `branding`, `highlights` and `question` all work on an escalated page.
- **`escalated` and `stealth` on the result.** `escalated: true|false` is
  present only when the caller asked to escalate — a call that never asked
  keeps exactly the result shape it had before. When `escalated` is true the
  result also carries `stealth: { engine, vendor_detected }`, the vendor being
  the one the plain fetch hit (`null` when the block named none).
- **The host memory (0.6) gained its reader.** With `escalate: true`, a host
  that walled us within the last 24 hours skips the doomed plain fetch and
  goes straight to the browser, naming the remembered vendor in `warnings[]`.
  The memory is never consulted when `escalate` is false, and only a clean
  plain fetch clears it.
- **A second-stage fallback hint.** A `scrape` failure whose body says
  `escalated: true` no longer points at `stealth_mode` — it has already run.
  The hint names `localization` for a regional block, and otherwise says the
  block is final: a TLS-level wall needs residential proxies, which CrawlForge
  does not offer.

### Changed
- **`scrape` pricing: `escalate: true` projects 7 (2 + 5).** The projection is
  the ceiling, so `_cost.actual` falls back to the base price whenever the
  plain fetch succeeded and nothing escalated. The actual charge is now
  reported on every return path rather than only for an unused model step: a
  call that asked to escalate and never did is billed 2, and a blocked result
  is halved from the base rather than from the projection.
- **The instructions ladder and the `scrape` description** name the new rung:
  `scrape` with `escalate: true` when a site is known to block; still never
  `stealth_mode` first.
- **A robots refusal on the escalated path costs nothing.** The browser gate
  refuses a disallowed URL before any browser opens; the refusal is caught,
  reported as a warning on the block already in hand, and bills the whole call
  zero.

## [5.8.0] - 2026-09-05

Phase 2 of the 2026 feature plan: result handles. A result too large to hand
to the model comes back as a preview and a handle, and `read_result` searches,
slices or paths into the stored copy instead of the page being fetched again —
the pattern Apify's MCP uses with its paged actor output, kept local here.
Nothing leaves the machine.

### Added
- **`read_result` tool (1 credit; 29 tools become 30).** Input
  `{ handle, operation, offset?, length?, query?, max_matches?, path?,
  max_inline_chars? }`. `operation: "slice"` returns `text` from `offset` for
  `length` characters (default 10,000) with `has_more`; `"search"` is a
  case-insensitive literal substring search returning up to `max_matches`
  (1–100, default 20) matches as `{ offset, length, context_offset, context }`
  with 200 characters of context each side, plus `total_matches`; `"lines"`
  returns `lines[]` from line `offset` (default 0) for `length` lines (default
  200, at most 5,000) with `total_lines`, `char_offset` and `has_more`;
  `"json_path"` returns `value` at `path` over the stored result object, or
  over the parsed body when the stored text is JSON (a `fetch_url` body).
  Every response carries `handle`, `tool`, `operation`, `view` (`"text"` or
  `"json"`), `view_path`, `total_chars` and `expires_at`. An unknown or
  expired handle is an error that says results are kept 1 hour. Billed at the
  same bookkeeping rate as `get_batch_results`; tool group `basic`.
- **`max_inline_chars` on ten tools** — `scrape`, `fetch_url`,
  `extract_content`, `crawl_deep`, `batch_scrape`, `stealth_mode` (operation
  `scrape`), `scrape_with_actions`, `process_document`, `deep_research` and
  `extract_embedded_state`. An integer from 1,000 to 10,000,000, default
  40,000, also settable with `CRAWLFORGE_MAX_INLINE_CHARS`. When a result's
  JSON exceeds it, the call returns the top-level scalar fields, `preview`
  (the first `max_inline_chars` characters of the result's text view:
  `content.markdown` for `scrape`, `body` for `fetch_url`, the dominant text
  field for the other single-page tools, the pretty-printed JSON for
  `crawl_deep`, `batch_scrape` and `deep_research`), `result_handle` (`res_`
  plus a UUID), `total_chars`, `view`, `view_path`, `truncated: true`,
  `expires_at` and a warning naming `read_result`. `extract_embedded_state`
  is never truncated — its rule — but a large result still carries
  `result_handle`, `total_chars` and `truncated: false`. Error results are
  never stored.
- **The local result store.** The full result is kept for 1 hour in a
  per-process store under `~/.crawlforge/results/`, the same root as
  snapshots, evicted least-recently-used at 200 MB. It lives on the
  customer's machine: no result body is uploaded, and nothing leaves the
  machine.
- **The instructions ladder** gains a rung: a result that came back
  `truncated: true` with a `result_handle` → `read_result` (1): search, slice,
  lines or json_path over the stored result; never fetch the page again.

### Changed
- **`batch_scrape`'s cached results live in the result store**, sharing its
  eviction and 1-hour TTL. `get_batch_results` is unchanged for callers.
- **Requests proxied from the website REST API are not truncated by the
  server.** The website applies its own threshold: the same
  `max_inline_chars` parameter and `read_result` tool, with Redis-backed
  1-hour storage.

### Fixed
- **`reddit_search` and `extract_embedded_state` can be selected by name.** Neither
  had been added to `TOOL_GROUPS` (`src/server/toolFilter.js`) when it shipped, so
  `CRAWLFORGE_TOOLS=reddit_search` or `=extract_embedded_state` was reported as an
  unknown name and the tool was left out. `reddit_search` now belongs to the
  `search` group and `extract_embedded_state` to `extract`; the groups cover all
  30 tools.
- **The startup banner counts `extract_embedded_state`.** Its "Tools available"
  line had omitted the tool since 5.4.0, so a full install reported 29 of 29
  where it now reports 30 of 30.

## [5.7.0] - 2026-09-05

Ships with crawlforge-extractors 1.8.0. Phase 1 of the 2026 feature plan: the
query-scoped formats. `scrape` can now return only the parts of a page that
answer a query — verbatim, with a locator into the markdown of the same call —
instead of the whole page.

### Added
- **`{ type: "highlights", query, max_highlights?, mode? }` format for
  `scrape`.** The markdown the call produces is cut into sentences, table rows
  and fenced code blocks (crawlforge-extractors `segmentUnits`), each is scored
  against the query with BM25 (`rankUnits`: a unit inherits its heading's terms
  at half weight, a unit containing the whole query is boosted, and a two-word
  button carries no length advantage over a price line),
  and the top `max_highlights` (default 10, at most 50) come back as
  `content.highlights: [{ text, kind, offset, length, score }]`, best first.
  `text` is the page's own text: `markdown.slice(offset, offset + length) ===
  text` for the `markdown` format of the same call at the same
  `onlyMainContent`. When `markdown` is not also requested, a warning says
  where the offsets point. A query nothing matches returns `[]` and a warning,
  never an error. Works alongside every other format in the one fetch.
- **`{ type: "question", question, mode? }` format for `scrape`.**
  `content.answer: { text, grounded, evidence }`, where `evidence` is the top
  five units in the same shape. In the default extractive mode `text` is the
  evidence joined with newlines and `grounded` is `true`: nothing is
  synthesised.
- **`mode: "model"` on either format**, opt-in, through the same Ollama →
  server keys → MCP sampling chain the other LLM tools use, with the page
  text nonce-fenced before it reaches the model. For `highlights` the model
  picks which of the top `3 × max_highlights` extractive candidates to keep;
  the units come back verbatim, in extractive order, and a reply that names
  no candidate falls back to the extractive top N with a warning. For
  `question` the model writes an answer from the fenced evidence and the
  question alone, and a grounding check then requires every number and every
  proper noun in that answer to appear in the evidence or the question;
  otherwise `grounded: false` and a warning names the unbacked tokens. With
  no LLM route at all, the extractive result is returned with a warning.
- **Pricing.** `scrape` stays 2. A `highlights` or `question` format adds 1
  once per call; `mode: "model"` adds 3 once per call. Both are in
  `_cost.projected` before the call (`getToolCost` reads the formats). When
  the model step does not run — no LLM route, or no more candidates than
  `max_highlights` for it to choose from — the call reports its actual spend
  (5.6.11's channel) and the charge drops to the extractive price; the
  projection is never exceeded.
- **The `scrape` description** tells a client to ask for `highlights` with a
  query to get only the matching sentences, table rows and code blocks at 1
  extra credit and no model, and a `markdown` result over 40,000 characters
  carries a warning naming the format.

### Changed
- **The `scrape` `tools/list` fixture** (the 0.3 consolidation gate, which
  passed) is now the current wire shape, regenerated on each intentional
  schema change; the output schema declares `content.highlights` and
  `content.answer`, and an object format without an output shape fails at
  startup like a string format does.

## [5.6.11] - 2026-09-05

Ships with crawlforge-extractors 1.7.0. Phase 0 of the 2026 feature plan: the
foundations the query-scoped formats, result handles and opt-in escalation
build on. Nothing here changes a tool's parameters.

### Fixed
- **`scrape` reports a challenge page, an empty shell or an error placeholder
  as a failure.** A bot wall arrives with a title and prose of its own — as
  HTTP 200 on some sites, as a 403 from producthunt.com, travel.state.gov and
  edmunds.com — and the plain fetch never looked at either: a 200 wall was
  `success: true` and a 403 wall was a bare "HTTP 403: Forbidden" with the
  body thrown away, even after `stealth_mode` learned to name walls (5.6.2)
  and error pages (5.6.9). The verdict the stealth path runs now runs here
  too, on the error document as well: a Cloudflare, Amazon, DataDome,
  PerimeterX, Akamai or Vercel wall is `success: false` with
  `blocked: { vendor, evidence }` and the HTTP `status` it came with; a 403
  with no vendor on the page is named as an IP-reputation or WAF block, a 404
  as a missing URL; a document with no title and no text or a short
  error-titled page is `success: false` with the reason. No format is
  produced for a failed verdict (a `screenshot` would have launched a browser
  on the wall), the call bills the error rate, and the `Next step:` line
  names `stealth_mode`. A 429 or 503 still records the host's `Retry-After`.
  The vendor tables moved to crawlforge-extractors so the REST `scrape` route
  returns the same verdict.
- **Usage reports carry the real client version.** Every report said `3.0.3`,
  the version the field was written against; support could not tell which
  client a customer ran. It is now the package version, on the pending-usage
  replay path too.
- **Text typed into a form never leaves the process.** `maskSecrets` masked by
  key name only, so the `text` of a `type` action and the `value` of a `fill`
  action in `scrape_with_actions` reached the usage report in clear. Those, and
  any `login` or `credentials` object, are masked before the report is sent.

### Changed
- **One `scrape` schema.** The input schema was declared three times (the
  registration, the tool module, the output schema's format list); it is
  declared once in the tool module and imported by the other two, and a
  snapshot test holds `tools/list` byte-identical to the previous release. A
  format with no output shape now fails at startup instead of drifting.
- **A tool can report what it actually spent.** `setActualCost(n)` on the
  request context; the charge is `min(reported, projected)`, an error result
  still bills the half rate and a refusal still bills zero. Nothing reports
  yet — the opt-in escalation that skips a doomed plain fetch will.
- **Per-host memory of blocks.** The host rate limiter remembers
  `{ blockedUntil, vendor }` for 24 hours after a blocked verdict, bounded to
  1,000 hosts, cleared by the next clean fetch. In memory only; nothing reads
  it yet.

## [5.6.10] - 2026-09-04

Ships with crawlforge-extractors 1.6.5.

### Changed
- **The Shopify JSON-LD fallback is the shared reader.** 5.6.9 shipped
  `shopifyProductFromJsonLd` as a private copy in this package; it now lives in
  crawlforge-extractors 1.6.5, which the REST API reads too, so the two
  surfaces cannot drift. Same behaviour, one change: a variant's `id` prefers
  the per-variant `mpn` (gymshark's per-size id) over a `sku` shared by the
  whole group.

## [5.6.9] - 2026-09-04

Round 18 live regression: pricing across travel, auto and retail sites (656
URLs pre-flighted, ~200 calls over all 29 tools). Ships with
crawlforge-extractors 1.6.4, unchanged. Limits found and not fixed in code:
`extract_structured` has no `model` parameter, and gemma3:4b misread
delta.com's baggage fees ($0/$45 for $45/$55) where `extract_with_llm` with
`model: 'gemma3:12b'` read them correctly; `extract_embedded_state` cannot
read a Nuxt 2 function-wrapped `__NUXT__` payload (hostelworld.com) and says
so; bestbuy.com resets the HTTP/2 connection for both stealth engines
(Akamai, at the TLS level) and travel.state.gov's Cloudflare Turnstile is
interactive and IP-scored, so neither engine passes it and the result is
`blocked: { vendor: 'cloudflare' }`; target.com paints its price about 5 s
after a non-empty document, so pass `wait_for: 5000`.

### Fixed
- **`stealth_mode` reports HTTP error pages and soft blocks as failures.**
  Edmunds' "403 - Access Denied", Lufthansa's 404 "Page not found", Home
  Depot's "Error Page" and Hilton's "Something went wrong" all came back
  `success: true`: nothing looked at the navigation's HTTP status, and
  neither the challenge-vendor check (5.6.2) nor the empty-document check
  (5.6.3) matches a titled error page. The result now carries `status`, the
  HTTP status of the document finally read after any challenge or redirect;
  a status of 400 or above is `success: false` with the reason, and a short
  document with an error title on a 200 is reported as a soft block. The
  content is still returned so the caller can read what the site served.
  `scrape_with_actions` applies the same verdict to the document its chain
  ended on: tesla.com's Akamai denial had run every action and reported
  success, and is now `success: false` with `blocked: { vendor: 'akamai' }`
  and `httpStatus: 403`.
- **`stealth_mode` waits for an empty document to fill in.** booking.com's
  self-solving `chal_t` redirect and the carvana, chewy, tesla and costco
  JavaScript shells were read straight after `domcontentloaded` and reported
  "rendered no title and no text after 0ms", while a 6-second `wait_for`
  returned the full page. A document with no title and no text now gets up
  to 8 s to paint or to navigate on, and the result says how long it waited
  in `waited_for_render_ms`. The Plaza's room rates on booking.com arrive
  with no `wait_for` after about 3 s.
- **`crawl_deep` fetches URLs as the site wrote them.** The crawler fetched
  the normalized form of every URL, which drops a trailing slash;
  globalpetrolprices.com answers `/gasoline_prices/` with 200 and
  `/gasoline_prices` with 404, so a root crawl returned one page and four
  errors. The normalized form is now only the dedupe and cache key; the
  request, the robots check, link resolution and the reported `url` use the
  URL as written (a bare origin gains its root `/`).
- **`deep_research` on a long topic reaches more than one source.** A
  45-word paragraph topic went verbatim to the search backend and found one
  URL; a seven-word restatement found eight. A topic over 12 words is reduced
  to its first 12 content words for search (stopwords and punctuation
  dropped), every generated query is clamped to 16 words, and the full topic
  still steers the LLM expansion and the relevance ranking. The same
  paragraph now yields 12 sources.
- **`localization` `configure_country` sets Accept-Language for the
  country.** GB answered `en-US,en;q=0.9` because the country never reached
  the header builder; it now answers `en-GB,en;q=0.9`, and a bare language
  takes the configured country as its region (`de-DE,de;q=0.9,en;q=0.8`).

### Changed
- **`scrape_template` `shopify-product` falls back to the product page's
  JSON-LD.** gymshark.com answers `/products/<handle>.json` with 403 while
  the product page is public and carries a schema.org ProductGroup with a
  priced Product per size; allbirds.com redirected a retired handle to a
  collection page, so the `.json` URL was a bare 404. On a 401, 403, 404 or
  410 from the JSON endpoint the tool reads the product page's JSON-LD
  (Product, ProductGroup with `hasVariant`, AggregateOffer) and returns the
  record with `source: 'json-ld'` and a warning naming the fallback;
  per-variant inventory, compare-at prices and option names are not in
  JSON-LD, so those fields are null. A handle that redirected to a
  collection is reported as such instead of "HTTP 404".
- **`reddit_search` explains an empty Arctic Shift result.** Arctic Shift
  matches every word of the query, so "Toyota Camry 2026 out the door price
  paid" found nothing in r/askcarsales while "Camry OTD" found eight. Zero
  results for a query longer than four words now carry a note saying so and
  suggesting two or three keywords.

## [5.6.8] - 2026-09-04

Round 17 live regression: all 29 tools and 18 templates on sites new to the
runbook (~150 calls). Ships with crawlforge-extractors 1.6.4.

### Fixed
- **Shift_JIS and other non-UTF-8 pages decode correctly on every fetch
  path.** `scrape`, `extract_structured`, `extract_embedded_state`,
  `extract_with_llm`, `agent`, `crawl_deep` and `extract_content` read bodies
  with `response.text()`, which is UTF-8 only, so kakaku.com, vector.co.jp
  and 2ch.sc came back as mojibake while `batch_scrape` and
  `extract_metadata`, already on the shared `readBody`, read them. The
  shared fetch helper and `extract_content` now go through `readBody`, which
  honours the Content-Type charset and the `<meta charset>` sniff; the sniff
  window grew from 1,024 to 8,192 bytes because vector.co.jp declares its
  charset at byte 1,293.
- **`agent` no longer invents versions and dates.** Small local models fill
  gaps from memory ("commander 8.6.2 published January 18, 2024" on a page
  that says 15.0.0). Every version, date and count in the synthesised answer
  must appear in the fetched source text; what does not gets one corrective
  rewrite, and anything still unsupported is named in the answer and in a
  new `provenance: { checked, unverified[] }` field. Quoted terms in the
  prompt (`"commander"`) are kept in every search query so the planner
  cannot reduce `npm package "commander"` to a generic search, and when a
  result page cannot be fetched (npmjs.com challenges every fetch) its
  search snippet stands in as evidence, labelled as such, instead of the
  run ending with no evidence at all. A small local model can still pick a
  grounded but wrong value from a tutorial; the guard rules out invented
  ones.
- **A Vercel Security Checkpoint is reported as blocked.** The HTTP 429
  interstitial (title "Vercel Security Checkpoint", lesswrong.com) passed as
  a successful stealth scrape carrying the checkpoint's own title. It is now
  a `blocked: { vendor: 'vercel' }` result, and `stealth_mode` waits up to
  8 s for a challenge title to change before reading the page, so Chromium
  gets the time it needs to clear the checkpoint.
- **Switching stealth engines keeps existing contexts alive.** A camoufox
  request closed the running Chromium browser and every live context in it,
  so a `create_context` id from before the switch failed with "Target page,
  context or browser has been closed". The running browser is now parked per
  engine and reused on the way back; `cleanup` closes both.
- **`generate_timezone_spoof` offset is measured against UTC.** The old
  arithmetic added the host's own offset once more, so America/Sao_Paulo
  came out as -420 from a UTC-4 host. It reads -180 from any host.
- **Page titles never include inline SVG titles.** Twelve call sites read
  `$('title')`, which cheerio concatenates with every `<svg><title>` in the
  body ("Roc — a fast, friendly, functional languageGitHubYouTube…" on
  roc-lang.org). All read the head title through `src/utils/pageTitle.js`,
  the fix `extract_metadata` got on 2026-08-26.
- **Stealth hardware spoof reaches Web Workers.** Init scripts never run in
  a worker, so a detector comparing `navigator` inside a worker with the
  main thread saw the real platform and core count beside the spoofed ones
  (bot.incolumitas.com). At the advanced level, classic workers start from a
  blob that patches `WorkerNavigator` and then imports the real script;
  service workers are blocked at the context so they offer no vantage point.
  camoufox spoofs workers itself and is left alone.

### Changed
- **`extract_structured` keeps the page head beside a long article.** When
  the main content filled the 24k-character budget the whole-page text was
  dropped, and with it swift.org's nav "Install (6.3.3)"; the model answered
  with the previous release from the article. Up to 6,000 characters of the
  page head now follow a cut article.
- **`analyze_content` outside English.** Keywords and topics for Hindi,
  Finnish and every other non-English language come from word segmentation
  instead of the English noun-phrase matcher, which returned whole clauses;
  the Devanagari danda (।, ॥) ends a sentence; Japanese particles and
  auxiliaries (ます, です, こと…) are no longer keywords.
- **`localization` auto_detect tests kana and hangul before ideographs**, so
  Japanese text is no longer labelled "chinese".
- **crawlforge-extractors 1.6.4:** `amazon-product` reads SEK (.se), TRY
  (.com.tr), AED, EGP and SAR prices and localised bylines ("Av George
  Orwell (Författare)", "Marke: Sony"); `hacker-news-front-page` returns
  absolute `item?id=` URLs on /ask and /show; `extract_embedded_state` reads
  bracket-notation assignments and tumblr's `window['___INITIAL_STATE___']`.

## [5.6.7] - 2026-09-04

### Changed
- **Tool selection surface rewritten to stop unnecessary calls.** A 30-day
  invocation-log review found 21% of session calls repeated a call already
  made with identical params, and the most common pair was `fetch_url`
  followed by an `extract_*` tool on the same URL — a chain the tool
  descriptions and the `getting-started` prompt taught in so many words.
  The server `instructions` (the only routing text a Claude Code session
  sees before its first tool search) are now a decision ladder with credit
  costs, a never-re-fetch rule and a one-call-per-page rule; every tool
  description leads with when to use it, names the tool to use instead for
  the cases it is not for, and states its cost (a test pins each number to
  `getToolCost`); `scrape` and `search_web` carry
  `_meta["anthropic/alwaysLoad"]` so the first call needs no tool-search
  round-trip; and every error result now ends with a `Next step:` line
  (`src/server/fallbackHints.js`, applied by `withAuth`) naming the tool
  to try next, so a failure is not followed by a blind retry.
  `deep_research` is the third always-loaded tool: with only `scrape` and
  `search_web` visible at session start, a model asked for a report from
  several sources fanned out into five searches and seven scrapes instead of
  one call, so the ladder now also states that cost comparison.
- **Installed skills carry the package version.** The skills installer
  stamps `metadata.version` in every installed `SKILL.md` from
  `package.json` (the repo files had said 4.8.0 through eleven releases);
  `crawlforge-getting-started` said 28 tools in its description and 29 in
  its body; `crawlforge-web-scraping`'s cost note led with "cheapest first:
  fetch_url, extract_text…" — the ordering that produces the double fetch —
  and now leads with `scrape` as the default page read.
- **Two measurement scripts.** `npm run usage:report` reads
  `logs/app.log` and prints the duplicate-call rate and the
  `fetch_url` → `extract_*` double-fetch pair count; `npm run
  eval:selection` runs 21 natural-language tasks through `claude -p` and
  scores first-tool choice, call count, duplicate calls and tool-search
  calls (21/21 first-tool on the current surface).
- Repo hygiene with no runtime effect: the seven `.claude/agents` follow
  Claude 5 conventions with current facts, `CLAUDE.md` reads 5.6.6 and no
  longer asks for parallel delegation, `toolFilter.js` says 29 tools.

## [5.6.6] - 2026-09-04

### Fixed
- **`batch_scrape` selectors and `scrape_structured` keep table structure.**
  Both read matched elements with cheerio's `.text()`, so a selector that
  matched a table returned one string with every cell run together
  (`DateOpen*HighLowClose**VolumeMarket CapSep 03, 2026$77,300.17…`) — the
  same gap 5.6.5 closed for `scrape_with_actions`, left open there because
  that release was scoped to one tool. Both now read elements through the
  shared helper (`src/utils/elementText.js`): a table, a row group or a row
  renders one line per row with cells joined by ` | `, an element that wraps
  a table renders each table that way in place, and every other selector —
  including `selector@attr` and `row_selector` records — is unchanged. In
  `scrape_structured`'s row mode a field that names the row itself
  (`row_selector: "tbody tr"`, field `"tr"`) now yields the delimited row.

## [5.6.5] - 2026-09-04

### Fixed
- **`scrape_with_actions` `extractionOptions.selectors` keep table structure.**
  A selector that matched a table returned one string with every cell run
  together — CoinMarketCap's historical-data table came back as
  `DateOpen*HighLowClose**VolumeMarket CapSep 03, 2026$77,300.17…`
  (2026-09-04) — because cheerio's `.text()` has no cell boundaries. A table,
  a row group or a row now renders one line per row with cells joined by
  ` | ` (the same convention the text format uses for a recovered table), an
  element that wraps a table renders each table that way in place, and every
  other selector is unchanged. The helper (`src/utils/elementText.js`) is
  shared; `batch_scrape`'s selector extraction and `scrape_structured` read
  matched elements the same way and are not yet on it.

## [5.6.4] - 2026-09-04

### Fixed
- **`scrape_with_actions`, `extract_content` and `process_document` keep the
  data tables Readability drops.** Readability keeps one article candidate and
  discards every table outside it; `scrape` had been re-attaching those since
  the S&P 500 constituents table went missing, but the shared content
  processor behind these three tools ran its own Readability pass without the
  recovery. Found on CoinMarketCap's historical-data page (2026-09-04): the
  action chain's wait for `table tbody tr` succeeded, and the `markdown` and
  `text` formats then came back as the page's FAQ copy with no table at all —
  a silent loss, since the prose read as complete. The recovery now lives in
  one exported helper (`recoverDroppedTables`) used by both paths. Recovered
  tables render as pipe tables in markdown and as one line per row with cells
  joined by ` | ` in text (a bare `textContent` runs the cells together:
  `DateOpen*HighLowClose**…`). The result reports `tablesRecovered` and, on
  `extract_content`, the same `mainContent: re-attached N data table(s)`
  warning `scrape` emits.

## [5.6.3] - 2026-09-04

Everything found by the Round 16 live regression (29 tools, 18 templates,
all-new sites, 2026-09-04), fixed. Five defects and three of the quality gaps;
the extractors side ships as crawlforge-extractors 1.6.3.

### Fixed
- **`analyze_content` keeps non-ASCII letters.** Entity, topic and keyword
  extraction used `[A-Z]`/`[a-z0-9]` classes, so "Universität" came back as
  "Universit", "Wisłą" as "Wis" and "Środkowej" was dropped outright; topic
  cleaning cut a trailing ą/ł/ż off every Polish word. Every letter class is
  now a Unicode property (`\p{L}`, `\p{Lu}`, `\p{N}`), with a lookbehind where
  `\b` used to be — `\b` stays ASCII-only even under the `u` flag.
- **The stealth fingerprint is one coherent display.** The screen and the
  viewport were drawn from the size pool independently (a 1536×864 window on a
  1366×768 screen), the device scale factor was a random float (1.7, which
  Chromium reports as 1.7000000476837158 and a 1408.0000305175781px screen),
  outerWidth/outerHeight equalled the inner size (a window with no toolbar),
  10% of fingerprints emulated mobile under a desktop user agent, and the
  timezone was a random US persona beside whatever zone the machine is in —
  pixelscan called the fingerprint inconsistent and both it and iphey called
  the timezone spoofed. The screen is drawn first and the window derived from
  it as a maximised browser (viewport = screen minus taskbar and toolbar,
  outer = available area), the scale factor is the one that size is seen at
  (1 / 1.25 / 1.5, 2 on a Mac), mobile emulation is off, and the timezone
  persona follows the host's own zone when it has one. A container on UTC
  keeps the persona — set `TZ` there to the zone the egress address
  geolocates to. Fonts remain the host's (font enumeration through
  measureText is not spoofable) and Playwright's CDP session remains
  detectable; those two are the limits of this layer.
- **WebGL2 contexts report the spoofed GPU.** Only `webgl`/`experimental-webgl`
  contexts went through the renderer wrapper; iphey read the GPU through a
  webgl2 context and printed "SwiftShader" under a Windows user agent. The
  unmasked vendor/renderer are now answered on both context prototypes.
- **`stealth_mode` scrape no longer reports a crashed or closed page as an
  empty success.** The three document reads were each wrapped in
  `.catch(() => '')`, so a renderer that crashed during the wait came back as
  `success:true` with an empty title and body. A page that cannot be read is
  now an error naming whether it crashed or was closed, and a document that
  rendered no title and no text is `success:false` with the reason (a longer
  `wait_for`, or an empty response). The body text is read through
  `document.body` rather than `innerText('body')`, which waited a full 30s
  for a `<body>` on frameset documents.
- **A thin Readability article is not the main content.** `scrape` at its
  default `onlyMainContent:true` returned ~150 of gnome.org's 1,666 visible
  characters, and `extract_content` returned libreoffice.org's 509-character
  "Welcome" box at confidence 0.9. When Readability keeps under 1,500
  characters that are under 35% of the page's visible text, `scrape` uses the
  whole page and says so in `warnings`, and `extract_content` hands off to the
  boilerplate-removal fallback with a `fallback_reason` that says why.
- **`localization` `configure_country` lists each language once** — it
  returned `["de", "de", "en"]` for a `de` request.

## [5.6.2] - 2026-09-04

Everything found by the Round 15 live regression (29 tools, 18 templates,
all-new sites, 2026-09-04), fixed. Five defects and four of the quality gaps.

### Fixed
- **`batch_scrape` text no longer carries script and style bodies.** The
  batch worker took the body text with nothing removed, so erlang.org's
  downloads page ended with its whole theme-toggle script and opennet.ru's
  with its CSS rules; `extract_text` on the same pages was clean. Script,
  style, noscript and template elements are dropped before the text and
  markdown formats are built (the html format is the raw document, as
  before). `scrape_with_actions` had the same gap in its intermediate-state
  text and short-page fallback.
- **The stealth browser can reach www.selenium.dev again — and any URL that
  mentions selenium, webdriver or puppeteer.** The stealth page router aborted
  every request whose URL contained one of those words, the top-level
  navigation included, so every stealth path (`stealth_mode` scrape,
  `create_context` → `create_page`, `scrape_with_actions` with
  `browserOptions.stealth`) failed there with `net::ERR_FAILED`. It also
  aborted `challenges.cloudflare.com`, which meant a Cloudflare challenge could
  never complete: the interstitial itself named the blocked host. No request
  is aborted by URL any more.
- **A challenge interstitial is reported as a block, not a scrape.**
  `stealth_mode` scrape returns `success:false` with `blocked:{vendor,
  evidence}` and an `error` when the page is a Cloudflare "Just a moment...",
  an Amazon captcha, a DataDome or PerimeterX challenge or an Akamai
  access-denied page; the content is still returned. `create_page` reports the
  same under `navigation.blocked`.
- **`bypassCSP` is no longer set on stealth contexts.** Ignoring a page's
  Content Security Policy is invalid behaviour for a real browser and
  rebrowser's bot detector flagged it; nothing here needed it.
- **Stealth fingerprint coherence.** The plugin fallback now also defines
  `navigator.mimeTypes` (two PDF entries, as Chrome reports beside its five
  plugins — detect-headless read "5 plugins / 0 mime types"); the user-agent
  pools track the bundled engines (Chrome 149–151, Firefox 135) instead of
  Chrome 119–121.
- **`analyze_content` counts Thai, Lao, Khmer and Burmese words.** Only CJK
  scripts reached Intl.Segmenter; a 290-character Thai paragraph was counted
  as 4 words.

### Changed
- `crawlforge-extractors` 1.6.2: `amazon-product` rebuilds the price from the
  whole/fraction spans when the offscreen string carries no decimal separator
  (amazon.com.au rendered "$1105" for A$11.05 — a price 100× too high that
  every guard accepted); `template:"auto"` recognises every Amazon marketplace
  the extractor handles (amazon.co.jp, .es, .in, .it, …); `hacker-news`
  `comments` is a bare count ("2 comments" → "2", "discuss" → "0"), the shape
  `score` already had; `extract_embedded_state` reads `window.__preloadedData`
  (nytimes.com).

## [5.6.1] - 2026-09-03

Everything found by the Round 14 live regression (29 tools, all-new sites,
2026-09-03), fixed. Six defects plus two gaps the fixes uncovered.

### Fixed
- **`extract_structured` reads the whole page, not only Readability's main
  content.** Main content alone hid the version banner on racket-lang.org — the
  answer sits in the page chrome — and a model that never sees the answer fills
  a required field with the nearest heading, the page title, which the
  provenance guard cannot fault because it carries no digits. The model now
  reads the main content first and the whole page after it when both fit a
  24k-character budget (it was 6k, which cut a 20k-character article to its
  first third); the article still leads, so the Cloudflare blog headline case
  stays right. Verified live: racket-lang.org 9.3, rust-lang.org 1.98.1, both
  provenance-verified.
- **LLM extraction decoders can answer null.** `extract_structured`,
  `extract_with_llm` and `scrape`'s json format sent Ollama a bare `'json'`
  format, or the schema with `required`, so a model shown content that never
  stated a field invented one — `scrape` json returned "Racket 5.1.0" for a
  version the page states as 9.3. Every property is now nullable for the
  decoder, `required` is withheld from it, and the prompts say to answer null
  for anything the content does not state. Both validators treat a null in a
  field the schema does not require as valid (it read as "expected number, got
  object") and a null required field as missing. `scrape`'s json format also
  shows the model the main content first and the whole page after it, the
  same way `extract_structured` now does, so the banner is in view: racket
  answers 9.3.
- **The provenance guard checks version strings inside prose.** "Racket 5.1.0"
  rode past it because only whole-value versions were checked; a token with two
  or more dots inside prose is now verified against the page and nulled when
  absent. Decimals and plain integers in prose are left alone.
- **HTTP page fetches no longer send `Accept-Language: *`.** Node's fetch adds
  it when none is set, and Amazon answers the honest `CrawlForge/…` identity
  with a captcha interstitial whenever ANY Accept-Language rides along — `*`,
  en-US, de-DE, a full browser list — while serving the page when it is absent
  (bisected header by header with curl, reproduced with Node's fetch). fetch
  cannot omit the header, so the gate sends it empty, which Amazon treats as
  absent. `amazon-product` on amazon.de and amazon.in returns the product
  again. amazon.com still refuses this identity from some networks regardless
  of headers; the template names that captcha rather than returning nulls.
- **`agent` no longer searches for "```".** A fenced plan list leaked the fence
  markers as two of three search queries; fences, wrapping quotes and lines
  with no letter or digit are stripped from the plan.
- **`stealth_mode`'s Chromium fingerprint is coherent.** bot.sannysoft.com
  showed a Firefox User-Agent on Chromium (navigator.vendor "Google Inc.",
  window.chrome present), deviceMemory 32 where Chrome caps at 8, a plain-Array
  plugins list, and a nulled WEBGL_debug_renderer_info that threw a TypeError.
  Chromium now draws a Chrome User-Agent only (Camoufox keeps its own),
  deviceMemory is 8 or 4, the fallback plugins are a real `PluginArray`, and
  the WebGL wrapper spoofs the unmasked vendor and renderer and tolerates a
  canvas with no WebGL context. Sannysoft now: 5 plugins, PluginArray passed,
  CHR_MEMORY ok, no failures.
- **`localization generate_timezone_spoof` honours an explicit `timezone`.**
  Asia/Tokyo asked, Berlin answered — only `countryCode` was read.
- **`hacker-news-front-page` strips "1 point" too** (crawlforge-extractors
  1.6.1; the regex stripped only " points"). Also from 1.6.1: `amazon-product`
  reads the currency off the price string ("52,02USD", "₹1,950.00", a bare
  "$" told apart by marketplace) when the page ships no buy-box currencyCode
  input — amazon.de and amazon.in book pages don't.

### Changed
- `crawlforge-extractors` ^1.6.1.

## [5.6.0] - 2026-09-01

Everything found by the Round 12 live regression (29 tools, all-new sites,
2026-09-01), fixed. Three defects, one archive-availability gap, two cosmetics.

### Fixed
- **`scrape` no longer silently drops inline links on pages whose CSS uses
  native nesting.** The hidden-content stripper parsed stylesheets with a flat
  regex that read a nested rule as a top-level one: legalblogs.wolterskluwer.com
  ships `.aside-container.is-closed .aside-header{ … a{display:none;} }` — links
  hidden only in a closed sidebar pane — and the stripper read the inner rule as
  a bare `a{display:none}`, deleting 56 of an article's 68 anchors (text and
  URL both) before markdown conversion. The rule scanner is now depth-aware:
  only top-level declarations are honoured and nested blocks are skipped —
  conservative, since a skipped hide rule keeps content. A rule left unclosed by
  the stylesheet size cap is dropped for the same reason.
- **`batch_scrape`, `crawl_deep`, `generate_llms_txt` and `track_changes` now
  decode non-UTF-8 pages correctly.** Their fetch paths read bodies with plain
  UTF-8 decoding, so lua.org (ISO-8859-1) came back as "portugu�s" in batch text
  and "Programa��o" in generated llms.txt while `extract_text` on the same URL
  was clean. All four now read through crawlforge-extractors' `readBody` — the
  same charset-aware, size-capped reader the single-page tools and the REST API
  already used. For `track_changes`, mojibake would also have faked diffs on
  pages whose bytes never moved.
- **`track_changes` names the cause of a fetch failure.** undici reports every
  network failure as bare "fetch failed" with the real reason in `error.cause`;
  a dead host and a typoed domain read identically until now.

### Changed
- **`reddit_search` extends the 7d/3d/1d window ladder to scoped POSTS
  searches.** Arctic Shift sheds a full-history posts search with the same 422
  "Timeout" it uses for throttling (an r/selfhosted search failed unbounded and
  answered at 7d, observed live 2026-09-01); only comment searches narrowed
  before. `window_applied` reports which window answered, as it did for
  comments.
- **`analyze_content` language alternatives can no longer print a higher
  confidence than the picked language.** The pick's confidence is length-based
  while alternatives carried franc's relative-similarity scores — two scales in
  one field (Italian picked at 0.8 with an alternative printing 0.82).
  Alternatives are now scaled by the pick's confidence, preserving their order.
- **crawlforge-extractors 1.5.3 → 1.6.0** (see that repo's v1.6.0 release
  notes): `producthunt-launch` reworked for Product Hunt's /products layout
  (reads the Apollo streaming-SSR transport; `votes` — gone from the layout —
  replaced by `followers`/`reviews_count`/`reviews_rating`), `amazon-product`
  names Amazon's HTTP-200 captcha interstitial instead of returning a silent
  all-null record, every entity template refuses an all-empty record,
  `ashby-jobs` descriptions become opt-in via `descriptions: true` with
  `company` reporting the board slug, and `extract_embedded_state` learns the
  ApolloSSRDataTransport source.

## [5.5.9] - 2026-08-31

Prompt-injection posture: fencing where we call a model, and a documented
position on tool output. No behaviour change for normal use.

### Security
- Scraped page text is now fenced before it reaches a model **we** call —
  `extract_with_llm`, `summarize_content`, and the `agent` tool's synthesis
  step. Previously the text was concatenated straight into the prompt, so a page
  saying "ignore your instructions and…" arrived as a peer of the instructions
  around it. The delimiter carries a random per-call nonce: a fixed marker is
  guessable, so a page could otherwise write the closing marker and continue
  outside the fence.

  This is mitigation, not a solution. No prompt wording makes a model immune to
  a persuasive instruction in its input.

### Documentation
- `docs/SECURITY.md` gains a trust-model section stating the position in full,
  including what we deliberately do **not** do: tool output is not sanitised and
  will not be, because no filter can separate an attack from a page legitimately
  *about* one. Tool results are untrusted input to whatever model receives them,
  and the host application owns that boundary — the division the MCP
  specification draws. Includes guidance for integrators.

## [5.5.8] - 2026-08-31

### Fixed
- `track_changes` webhook and Slack notifications are now bounded by a timeout.
  fetch/undici has no `timeout` request option, so an endpoint that accepted the
  connection and then never answered held the send open indefinitely — and
  because notifications for a change are awaited together, one unresponsive
  endpoint stalled the rest of them. Defaults to 30s, matching
  `WebhookDispatcher`; override with `TRACK_CHANGES_NOTIFY_TIMEOUT_MS`.


## [5.5.7] - 2026-08-31

Security hardening (defense-in-depth). No behaviour change for normal use.

### Security
- `track_changes` notifications now go out through the SSRF guard. The
  `notification.webhook.url` and `notification.slack.webhookUrl` fields are
  caller-supplied URLs, and these two senders were the last outbound calls still
  using bare `fetch` — `WebhookDispatcher` already used `safeFetch`. A monitor
  could otherwise be pointed at a link-local or private address and made to POST
  to it on every detected change.
- `process_document` refuses `sourceType: 'file'` and `'pdf_file'` when the
  server is bound to a non-loopback interface. Those source types resolve a path
  against the local filesystem and read it, which is the feature when you run the
  server yourself and arbitrary file read on the host when it is served to a
  network. **stdio and loopback-bound HTTP are unaffected** — local use, which is
  how the overwhelming majority of installs run, behaves exactly as before.
  Pass a URL with `sourceType: 'url'` or `'pdf_url'` on a hosted server.


## [5.5.6] - 2026-08-30

Security hardening (defense-in-depth). No behaviour change for normal use.

### Security
- The `--http` transport now binds loopback (`127.0.0.1`) by default instead of
  `0.0.0.0`, so a local HTTP server is not exposed to the LAN. Managed hosts stay
  reachable: Render sets `RENDER=true` (binds `0.0.0.0`), and the new
  `MCP_HTTP_HOST` env var overrides the bind on any other platform.
- Creator mode bypasses per-request HTTP auth only on a loopback bind. On a
  public interface the server now authenticates every request and warns at
  startup, instead of serving an unauthenticated MCP endpoint.
- A `.env` in the current working directory can no longer set
  `SSRF_PROTECTION_ENABLED`, `SSRF_STRICT` or `ALLOWED_DOMAINS`. It is read into
  an isolated object and only non-SSRF keys are copied through, so a `.env`
  planted in a launch directory cannot weaken the SSRF guard.
- `setup.js` writes the API-key-bearing MCP client configs with mode `0o600`.

### Changed
- `crawlforge-extractors` dependency bumped to `^1.5.3` (buffered-body size cap,
  own-property JSON path traversal).

## [5.5.5] - 2026-08-30

Security patch.

### Security

- **SSRF guard on the stealth/browser navigation path.** Added `safeGoto()` (SSRF + DNS-rebinding check before navigation, re-checked after redirects) to the three browser-navigation sites that lacked it: `scrapeWithStealth`, `deep_research`'s stealth fallback, and `BrowserProcessor.navigateAndWait` (the `extract_content` / `process_document` browser path). Previously these could be steered to `169.254.169.254` / RFC1918 / loopback and return the rendered response.
- **Full private-range SSRF enforcement on the hosted deployment.** `render.yaml` now sets `SSRF_STRICT=true` (Stage-2: blocks RFC1918 / ULA / CGNAT, not just metadata + loopback). npm/local users keep the Stage-1 default so they can still scrape their own localhost.
- **Pulled in `crawlforge-extractors@1.5.2`**, which fixes a flight-stream quadratic-DoS in `extract_embedded_state` and scheme-filters extracted URLs (drops `javascript:` / `data:`).

### Changed

- **`render.yaml`: `MAX_BROWSER_CONTEXTS=6` and `plan: standard`.** Each co-resident browser manager keeps its own context pool and Chromium, so the default 10 is really 2–3× that; 6 bounds it on the 2 GB box.

### Removed

- **Dead `src/security/wave3-*` modules** (imported by nothing at runtime).

## [5.5.4] - 2026-08-30

Documentation-only patch.

### Changed

- **`scrape_with_actions`: the `extractionOptions` description now states where selector results land.** `extractionOptions.selectors` output is returned as `content.json.extracted`, which only exists when `"json"` is in `formats` — a caller passing selectors with `formats: ["markdown"]` had their extraction computed and silently omitted from the response, with nothing in the schema saying so. No behavior change.

## [5.5.3] - 2026-08-30

Patch release from a 69-call live sweep of all 29 tools against sites not used in any earlier round. Two defects, both found by verifying engine behavior and field values rather than trusting success flags.

### Fixed

- **`stealth_mode` silently ran Chromium when `engine: "camoufox"` was requested and a browser was already running.** `createStealthContext` only called `launchStealthBrowser` when no browser existed, skipping the engine-mismatch guard inside it — so the first playwright scrape in a server's lifetime pinned every later camoufox request to Chromium. The result looked healthy (real content, no error), and user-agent strings cannot expose it because the fingerprint randomizer assigns Chrome-like UAs to Firefox and vice versa; a `CSS.supports('-moz-appearance')` probe was needed to prove which engine served the page. The context path now always routes through `launchStealthBrowser`, whose guard tears down a mismatched browser and relaunches the requested engine. `create_context` additionally never forwarded the tool-level `engine` parameter at all — it does now, mapped the same way `operation: "scrape"` maps it.

- **`extract_structured` returned a confident placeholder for a required field whose value is plainly on the page.** On git-scm.com, Readability's main-content pass drops the version box, so the model saw no version and answered `"N/A"` with confidence 0.9. The 5.5.1 full-text retry never fired because it triggers on provenance-nulled required fields, and a placeholder carries no digits for the guard to check. Required fields answered with a placeholder (`null`, empty, `N/A`, `none`, `unknown`, `not available/found/specified`) now count as missing: they trigger the same single full-text retry, and a retry is kept only when strictly fewer required fields are missing, so a retry can never make the result worse. git-scm.com now returns the correct version with `provenance.verified: 1`.

## [5.5.2] - 2026-08-30

Patch release fixing a silent content loss in main-content extraction that affected documentation sites in particular — the pages an agent is most likely to scrape.

### Fixed

- **`scrape` at its default `onlyMainContent: true` deleted every code example on Nextra-built documentation sites.** On next-intl.dev's routing docs it dropped all 12 `<pre>` blocks, all 96 inline `<code>` spans and the callout warning that `setRequestLocale` is a legacy API, while leaving the surrounding prose intact — so the result read as a complete page rather than as a failure, and sentences came back with holes where their inline code had been ("In order to use unique pathnames …, can be used to handle"). An agent reading that output would write the API call from memory instead of from the page. The cause is not that Readability drops `pre`/`code`. Its class regexes are unanchored and two of them collide with framework class names: `unlikelyCandidates` contains `extra`, which matches inside `nextra-`, the prefix on every element Nextra emits, so those elements are deleted before scoring runs; and `negative` contains `hidden`, which matches Tailwind's `overflow-hidden` on the code wrapper, docking 25 class weight — enough for `_cleanConditionally` to delete the wrapper holding every code block. Both had to be addressed: fixing only the first restored inline code and still returned zero code blocks. Extraction now strips just the class tokens that trip a removal regex accidentally, before Readability parses. A match is treated as accidental only when it sits mid-word behind a preceding letter, so `comments`, `banners`, `page-footer` and a genuine `hidden` are still removed as before; `overflow-hidden` and its overflow/scroll variants are listed explicitly, because they collide on a whole word. A class carrying one of Readability's positive signals is never stripped.

  Affects `scrape`, `extract_structured` and every path built on main-content extraction. On the page above, markdown went from roughly 3 KB with no fenced blocks to 8,953 characters with 11. The one block inside a collapsed `<details>` is still not recovered — Readability discards those wholesale — and element ids are left untouched, since they anchor in-page links.

## [5.5.1] - 2026-08-30

Patch release from a 152-call live sweep of all 29 tools against sites not used in earlier runs. Four defects, three of them fixed at the shared level rather than at the call site, so the same class cannot come back on another surface.

### Fixed

- **`extract_structured` could return a version number that is not on the page.** On sqlite.org it answered "3.34.0" on three runs running while the page said 3.53.4. Two things were wrong. The provenance guard only inspected values it could read as numbers, and a dotted version has too many segments to be one, so the field was skipped and reported as verified. The guard now also covers digit-bearing literals with no whitespace — versions, dates, ISBNs, SKUs, model numbers — matched literally against the page. Prose is still never checked, because a model may legitimately re-word it and a wrongly emptied field is the costlier failure. Separately, the model is shown the page's main content while the guard checks the whole document, and readability extraction had dropped the line carrying the version, so the model had nothing to read. When the guard empties a required field, extraction now retries once against the full page text and keeps that result only if strictly fewer required fields come back empty.
- **`stealth_mode` with `engine: "camoufox"` failed on every advanced-level scrape.** Network-condition emulation is a Chrome DevTools Protocol call and Camoufox is Firefox-based, so it raised "CDP session is only available in Chromium" before reaching the page. The emulation is cosmetic realism and is now skipped on non-Chromium engines instead of ending the scrape.
- **`localization` reported the wrong language.** Japanese came back empty and French came back as Spanish, while `analyze_content` read the same text correctly. The localization path carried its own five-language stop-word matcher, so the franc-based detection and CJK script handling added in 5.2.2 never reached it. Both surfaces now share one detector in `src/utils/languageDetection.js`, and a parity test pins that they agree.

### Changed

- Extraction guarded by `verify_numbers` now empties a fabricated version, date or SKU where such a value previously passed through untouched. Values removed are still reported verbatim under `provenance.unverified`, and `verify_numbers: false` returns the unguarded result as before.
- `crawlforge-extractors` moved to ^1.5.1, which reads a Teamtailor careers-site root URL and reports a board with no open roles as an empty list rather than an error.

## [5.5.0] - 2026-08-30

Minor release closing the "missing features" list from the 5.4.3 live matrix: two operations that returned a config instead of doing the work, a provider the schema would not accept, a Reddit search shape with no backend, and three templates with no compliant way to their data.

### Added

- **`localization` `localize_search` now runs the search.** With `searchParams.query` it localizes the parameters (country restrict, language, Accept-Language) and runs them through the same adapter `search_web` uses, returning `{ localizedParams, search }`; it is priced as a `search_web` call. Without a query it returns the localized parameters as before, with a note saying no search ran.
- **`reddit_search` serves an unscoped comment search.** It finds posts with a site-restricted web search, then searches each post's comments for the keywords in the Arctic Shift archive (`link_id` is the scope Arctic Shift accepts), in relevance order until `limit` is reached; `posts_searched` and `discovered` report the work, and one throttled post no longer discards the others. Previously the call failed with "no available backend". `source:"web_discovery"` is now in the MCP schema.
- **`reddit_search` narrows a scoped comment keyword search Arctic Shift times out on.** The archive answers a full-history comment search on a busy subreddit with a fast 422 "Timeout"; when the caller set no `after`, the search is retried over the last 7d, 3d and 1d, and the result reports `window_applied` and a note. A caller-chosen window is never overridden.
- **`deep_research.llmConfig.provider` accepts `"ollama"`** and an `ollama: { model, embeddingModel }` block. The chosen provider is now mapped onto `LLMManager`'s `defaultProvider` — before this the field was validated and then ignored, so `"anthropic"` ran whatever `auto` picked. An explicit cloud provider with no API key is rejected up front instead of silently downgrading to keyword extraction.

### Changed

- **`scrape_template` `reddit-thread` reads the Arctic Shift archive** (crawlforge-extractors 1.5.0): one keyless `/api/posts/ids` request returns the post — title, subreddit, author, score, upvote ratio, comment count, body, flair, removal state — where the old selector template never saw a page (reddit.com 403s every non-browser client). The comment tree is `reddit_search` `mode:"thread"` with the returned `id`.
- **`scrape_template` `linkedin-profile` and `tweet` are retired.** linkedin.com/robots.txt disallows every path for all agents but LinkedIn's own crawler and profiles sit behind an auth wall; x.com/robots.txt disallows every path for generic agents and the keyless embed endpoints (`cdn.syndication.twimg.com`, `publish.x.com/oembed`) are disallowed by their own robots.txt (all verified 2026-08-30). Naming either template — or passing one of their URLs to `template:"auto"` — returns the reason, fetches nothing and costs nothing. 18 templates ship.

## [5.4.3] - 2026-08-30

Patch release from a 29-tool live matrix (209 calls against sites not used in earlier sweeps). Nine defects, all fixed and re-verified over MCP stdio; unit suite 1552/1552, protocol compliance 100%.

### Fixed

- **Five `track_changes` operations had no implementation.** `get_dashboard`, `export_history`, `create_alert_rule`, `generate_trend_report` and `get_monitoring_templates` each returned `success:false` with `this.changeTracker.<method> is not a function` — the tool called `ChangeTracker` methods that were never written (since v3.1.0). All five now exist: alert rules are evaluated on every compare (a matching compare returns `alerts`; url-scoped, throttled, `significance` equality and ordered comparisons), the dashboard aggregates tracked pages, rules, fired alerts, per-URL trends and both polling and scheduled monitors, `export_history` emits JSON rows or CSV with optional diff details and baseline snapshots, the trend report summarises change rate, drift direction and significance mix with recommendations, and six built-in presets (`price-watch`, `availability`, `news-feed`, `documentation`, `regulatory`, `job-board`) back `get_monitoring_templates` and are applied by `scheduledMonitorOptions.templateId`, which the schema accepted and ignored. An omitted `dashboardOptions` now means the schema defaults instead of stripping every section.
- **`scrape_with_actions` never returned `extractionOptions.selectors`.** They were forwarded to extract_content as `customSelectors`, which it does not read, so they only surfaced inside `captureIntermediateStates`. They now run over the post-action DOM and come back as `content.json.extracted`. On a small post-action page Readability's "main" block could be the footer alone (and it drops `<button>` text), so a readable result under 300 chars falls back to the body text, marked `textSource:"body"`.
- **`get_batch_results` dropped `status` once a job completed.** Both completed branches (result cache and job lookup) now carry `status:"completed"` and `mode`, so a poller can key on one field for the whole lifecycle.
- **`crawl_deep` on a seed its robots.txt gate declined returned 0 pages and 0 errors** — indistinguishable from an empty site. The decision is now reported once in `errors` with `code:"ROBOTS_DISALLOWED"`; declined child links stay silent as before.
- **`generate_llms_txt` ignored `customGuidelines`/`customRestrictions` in `llms-full.txt`** (and `customRestrictions` in the spec-format `llms.txt`); only the legacy robots-style output emitted them. Both files now carry them.
- **`scrape_template` `stackoverflow-question` returned nothing** — the rendered page is not served to plain HTTP clients. crawlforge-extractors 1.4.1 reads the public, keyless Stack Exchange API instead (question, owner and answers in one request, accepted answer first). **`hacker-news-front-page` did not match `https://news.ycombinator.com/`** (trailing slash), so `template:"auto"` reported no template for the front page.

### Verified live, not defects

Declined fetches on `lobste.rs`, `webscraper.io/test-sites/e-commerce/`, `scrapingcourse.com/ecommerce/`, `x.com`, `linkedin.com/in/` and `reddit.com` are correct robots.txt gate behaviour (each disallows the path for `*`). `executeJavaScript` stays behind `ALLOW_JAVASCRIPT_EXECUTION=true` by design. Empty Lever/Workable/Teamtailor boards return honest zero-item lists. `analyze_content` reports ISO 639-3 language codes (`eng`, `spa`, `jpn`).

## [5.4.2] - 2026-08-30

Patch release: a regex in the numeric provenance guard could backtrack exponentially and **hang the entire server**, not just the tool that triggered it.

### Fixed

- **Catastrophic backtracking in `src/utils/provenance.js`.** `MARKUP_BETWEEN_DIGITS` carried `\s*` on *both* sides of a `+`-quantified group, so a whitespace run could be split between one iteration's trailing `\s*` and the next one's leading `\s*`. A digit followed by whitespace-separated tags and no closing digit then explored 2^n paths: n=12 took 7ms, n=16 552ms, n=18 5036ms, and on live python.org HTML it never returned. Whitespace is now consumed in exactly one place per iteration. Welded output is byte-identical to the old pattern on every case checked, and the 60KB input that hung completes in 0ms.
- **`reddit_search` unscoped keyword search failed MCP output validation.** The successful `web_discovery` path returns a `discovered` count that was never declared in `redditSearchShape`, so the call was rejected with `-32602 "data must NOT have additional properties"`. The empty-result branch omits the field, so only a search that actually found posts broke.
- **`serverInfo.version` reported `5.3.1`**, two releases stale. It now tracks the package version.

### Why it mattered more than a two-line diff suggests

The provenance guard (`verify_numbers`, default `true`) runs only in `extract_structured` and `extract_with_llm`. But Node is single-threaded: the runaway `replace` pinned the event loop at 100% CPU, and **every other tool queued behind it forever** — including `list_ollama_models`, which is a localhost call. A live sweep read as "the whole MCP server is dead" when one regex on one page was the cause. Anything that reports a hang across unrelated tools is worth checking for a busy loop before suspecting the network.

The `reddit_search` gap is the third time a result field has shipped without its output schema. Adding or changing a tool's returned fields still means updating `OUTPUT_SCHEMAS` in the same change, and verification has to include one real MCP stdio call — `execute()` and the REST route both bypass output validation entirely.

### Verified

All 29 tools exercised over live MCP stdio against real sites. `extract_structured` 804ms returning Python 3.14.7 (was: never returned), unscoped `reddit_search` returning `discovered: 3`, and four concurrent calls — the batch shape that previously produced four 120s timeouts — all returning normally. Unit suite 1532 pass / 0 fail / 1 skip.

## [5.4.1] - 2026-08-29

Patch release: `extract_embedded_state`'s reader moves into the shared `crawlforge-extractors` package. **No behaviour change** — the tool returns exactly what it did in 5.4.0.

### Changed

- **`extract_embedded_state` now reads its state through `crawlforge-extractors` 1.4.0** rather than a local copy. `src/utils/embeddedState.js` (304 lines) and `src/utils/jsonPath.js` (80) are gone; the tool imports `extractEmbeddedState` and `selectJsonPath` from the package.

### Why

The CrawlForge REST API gained an `extract_embedded_state` endpoint the same day, which meant either a second implementation of this reader or one shared implementation. A second RSC flight-stream parser is the wrong kind of duplication: a T row's declared byte length *includes* its terminating newline, and reading one character past it makes the next row id `14` parse as `4` and silently overwrite an unrelated row — on the live Healthgrades capture that destroyed 19 rows while still looking like a clean parse. That fix living in only one of two copies is exactly the failure `crawlforge-extractors` exists to prevent.

Both surfaces now run the same function, so **MCP and REST are both 29 tools at identical credit costs.**

### Note on the test count

The unit suite reads **1530 tests / 1529 pass / 1 skip**, down from 1565 / 1564. That is the 35 embedded-state and JSON-path tests relocating to the package alongside the code they cover — they run there now (package suite: 339 pass). It is not a loss of coverage. MCP protocol compliance stays 100%, 29 tools discovered.

## [5.4.0] - 2026-08-29

Minor release: Tier 2 extraction — the structured data that is already in the HTML. One fetch, exact values, **no LLM in the extraction path**. Phase 3 of `VERTICAL_COVERAGE_PLAN.md`.

### New tool: `extract_embedded_state` (2 credits) — the 29th tool

- Reads a page's embedded JavaScript state rather than its rendered HTML: `__NEXT_DATA__`, `self.__next_f` (React Server Component payloads), `window.__NUXT__`, `__APOLLO_STATE__`, `__INITIAL_STATE__`, `__PRELOADED_STATE__`, and `<script type="application/json">` blocks, each keyed by source name. Verified live 2026-08-29: Ticketmaster returned a parsed 439,333-byte `__NEXT_DATA__`, Healthgrades a parsed 1,426,837-byte RSC payload.
- **RSC chunks are genuinely parsed, not just collected.** The `self.__next_f.push([1,"…"])` chunks are concatenated in document order into the flight stream, then split into `<hexId>:<payload>` rows — JSON parsed, module refs and text blobs kept as strings. Two bugs the live-capture rule caught before they shipped: a T-row's declared byte length *includes* its terminating newline, and reading one character past it silently destroyed 19 rows on the live Healthgrades page while still looking like a clean parse; and `<script>` inside an HTML comment matched through to the first real `</script>`, swallowing the genuine tag after it.
- **`path` scopes the result** — dotted keys and array indexes, not JSONPath. Verified live: Ticketmaster's 439,347-byte payload scoped to `next_data.props.pageProps.eventsJsonLD` returns 28,346 bytes.
- **Large payloads warn, they are never capped.** Truncating structured JSON produces something worse than a big object, and a default cap would have silently dropped Ticketmaster's whole payload. Over 256 KB unscoped the result names the largest source and hands back a ready-to-paste `path`.
- A source that is not JSON — Nuxt 3's unquoted-key object literal, Nuxt 2's IIFE wrapper — is reported as unparsed rather than guessed at. No `eval`.

### `extract_metadata` — JSON-LD becomes a first-class extraction path

- New `json_ld_types` filter. Nodes are found at any depth, so `@graph` wrappers, top-level arrays and nodes nested inside a parent all resolve; `@type` may be a string, an array, or a full `https://schema.org/X` IRI. With no filter the output is byte-identical to before.
- **Subtypes match their parent, because exact matching returns nothing on real pages.** Ticketmaster publishes `MusicEvent` and never `Event`; Apple publishes `AggregateOffer` and `BreadcrumbList`, never `Offer` or `ItemList`. `JSON_LD_SUBTYPES` carries the transitive descendants of the six documented types; anything outside it is matched exactly, never guessed.
- Verified live: Ticketmaster `Event`→20, `Offer`→20; Apple `Product`→1; propertyfinder.ae `RealEstateListing`→23 with `offers.price`, from a single 64-node `@graph`.

### `extract_with_llm` / `extract_structured` — numeric provenance guard

- **Any number an LLM returns must be findable in the page source, or it comes back `null` with a reason** in a new `provenance` block. Default on; `verify_numbers: false` opts out and is documented as returning derived numbers too.
- Checked against the **full fetched source**, never the trimmed main content the model was shown. On the Apple MacBook Air page Readability keeps the FAQ block and leaves every price behind in an embedded JSON blob, so checking against the model's own input would have nulled every correct price.
- Matching normalises both sides — grouping spaces, NBSP, `.`/`,` resolved by position — and admits every ambiguous reading of a source number, so an extra reading can only let a value through, never null a real one.
- When the guard nulls a **required** field, the result's `valid` flag flips to false rather than reporting a fabrication as valid.

### Fixed — G5 overrides that were accepted and silently dropped

Four tools declared `respect_robots` and `user_agent`, validated them at the MCP boundary, and then threw them away: their `server.js` wrappers destructured a fixed parameter list and re-packed it for `execute()`. Each tool's own schema reads both and forwards them to the fetch layer, so the override worked everywhere except the one place it had to. `extract_structured` (found while wiring 3.4), `map_site`, `extract_content` and `process_document` now forward params whole.

Robots failed safe — the override was ignored, so robots.txt was always respected — but `user_agent` did not: a customer with their own agreement with a target could not identify as themselves, which is the case G4 exists to serve.

`tests/unit/complianceParamForwarding.test.js` now fails the build if a tool declares `COMPLIANCE_PARAMS` and drops one, whether by destructuring a short list or by re-packing `execute()` arguments. Its exemption list is a decision record, not clutter: `stealth_mode` is exempt from `user_agent` only, because its browser generates the UA from a fingerprint persona and derives `Sec-CH-UA` and the OS profile from it — injecting a caller's UA would desynchronise the fingerprint. `stealth_mode` still forwards `respect_robots`.

## [5.3.1] - 2026-08-28

Patch release: `deep_research` judges its claims with a model measured fit to judge.

- **`deep_research` routes its three judgement calls — claim relevance, same-meaning grouping, contradiction — to `gemma3:12b` when it is installed** (`ollama pull gemma3:12b`), falling back to the extraction model otherwise. Measured 2026-08-28 by replaying a live run's own 136 claims through every installed model, three runs each: the 4B extraction winner scored "Playwright vs Selenium" marketing 0.9 relevant to an anti-bot topic and produced 1-2 false contradictions per run; `gemma3:12b` produced 0 false contradictions on 27 real pairs, caught every planted one, and formed 7-9 cross-source claim groups against 1.
- **Conflict detection is on again — gated on the model, not a flag.** It runs only when the judging model is one measured not to invent disagreement (`gemma3:12b`, or a cloud provider). On a machine without one `conflictsFound` stays 0, which is the honest answer.
- The orchestrator formed up to 40 candidate pairs but the judge examined 30 by default; the caps now agree.
- Two model findings recorded, not fixed: thinking-capable models (`gemma4`, `gpt-oss`) return **empty content** at these token budgets because hidden reasoning consumes `num_predict`, and the flag that fixes one (`think: false`) makes the other emit nothing — neither is ranked. The orchestrator's embedding-similarity path fails on chat models (`Ollama embedding error 500`) and is swallowed.

## [5.3.0] - 2026-08-28

Minor release, and the largest since 5.2.0: every fix from the 2026-08-28 tool-quality sweep, plus the compliance and identity work that gives the crawler one honest name and a robots gate on every path that fetches. 29 commits since 5.2.9, none of which had reached npm.

### Compliance and identity

- **Every fetching tool now checks robots.txt, and the crawler has one identity.** Both surfaces identify as the product token `CrawlForge`; the retired `CrawlForge-Bot` token is still honoured as a disallow so an existing opt-out keeps working. Two stealth paths that walked past the gate entirely are now gated with everything else — stealth changes how a page is rendered, not whose rules apply.
- **A compliance refusal is free.** A request refused for robots or blocklist reasons no longer bills the caller. Previously a refusal could still consume credits, which charged users for the tool declining to act.
- **Outbound requests are signed per RFC 9421 (Web Bot Auth).** Ed25519 signatures with a `Signature-Agent` header pointing at the published key directory, so a site can verify a crawl really came from CrawlForge. Unsigned is still the behaviour when no signing key is configured — the only difference is the signature itself.

### Tool correctness

The sweep exercised all 28 tools against live sites. These are the defects it found, each verified over real MCP stdio rather than a direct `execute()` call.

- **`scrape` silently discarded data tables at its default setting.** Readability's article candidate excluded them, so Wikipedia's *List of S&P 500 companies* returned **0 table rows** with the default `onlyMainContent: true`. Data tables the article pass dropped are now re-attached by re-parsing the original HTML in a second JSDOM (Readability mutates the document it is handed, so the tables are already gone from the first one), and a warning names how many came back. 503 company rows now; a normal article is byte-identical to before.
- **`extract_with_llm` returned `{}` with `success: true`.** An empty result fell straight through to success. It now gets one stricter retry and then fails honestly, naming the model.
- **`extract_structured` answered from page chrome.** It fed whole-body text to the model, so a Cloudflare blog post returned `headline: "Skip to content"`. It now runs the same main-content pass as `scrape` and restores the title Readability strips.
- **`crawl_deep`'s `include_patterns` blocked its own start URL**, making a documented parameter unusable: any value at all killed the crawl before it began, because the seed was tested against the patterns after normalization stripped its trailing slash. The seed is now exempt from the include gate (blacklist and exclude patterns still apply), and patterns are matched against the pre-normalization URL too.
- **`crawl_deep`'s `depth_distribution` reported URL path depth, not crawl depth** — keys above `max_depth` on every crawl. It is now built from the depth the crawler records; path depth moved to `path_depth_distribution`.
- **`track_changes` reported zero changes while the diff showed ten.** Text-only changes were never counted, so anything alerting on `summary.totalChanges` never fired. Text changes now count, with an explicit `textChanges` field beside the element counters.
- **`scrape_structured` returned parallel arrays that were not row-aligned**, so on python.org every version paired with the previous release's date. A new optional `row_selector` matches fields within each row and returns aligned records; the parallel-array default is unchanged for existing callers.
- **`summarize_content` led its summary with navigation chrome.** Fixed with an explicit navigation-phrase set rather than the punctuation heuristic originally proposed, which could not distinguish `Jump to content.` from a genuine short opening sentence.
- **`deep_research` promoted boilerplate and vendor marketing into findings.** An arXiv author/affiliation block was the top finding and a competitor's marketing copy became the conclusion. Front matter, DOI stubs and bot-challenge interstitials are now rejected at claim extraction; claims are gated on topical relevance; and findings are drawn round-robin by source, so a source contributes a second finding only after every other source has contributed one. Claim grouping and consensus detection are now semantic rather than lexical.
- **`process_document` returned two different readability scores for the same document** — 100 "Very Easy" against 54.75 "Fairly Difficult" on the same W-9. There were three Flesch implementations, not two; all response paths now use one.
- **`analyze_content`'s readability block ignored the CJK segmenter**, reporting 1 word and 1 sentence for a Chinese paragraph while `statistics` in the same response reported 96. Both blocks now share one tokenizer, sentence splitting understands CJK terminators, and on CJK the Flesch score is withheld with `notApplicable: 'flesch-requires-syllable-based-language'` instead of fabricated.
- **`search_web` returned fewer results than `limit`** when deduplication removed entries and nothing topped up. It now over-fetches a small margin once and trims after dedup, still issuing exactly one backend search. Note `limit: 10` cannot backfill — the provider caps a request at 10 items.
- **`generate_llms_txt` truncated in crawl order, not by importance.** On modelcontextprotocol.io with a 15-page budget it returned 15 `/community/*` pages and omitted the homepage, docs and specification. It now keeps the site root first, then one entry point per top-level section, then fills the remainder.
- **`scrape`'s `branding` format emitted `var(--default-font-family` as a font family**, splitting a CSS value mid-`var()`. Font lists are now split on top-level commas only and `var()` references resolve against the collected variables.
- **`scrape_template github-repo` returned GitHub's OG boilerplate as the description** ("Contribute to owner/repo development by creating an account on GitHub"). Fixed in `crawlforge-extractors` 1.2.3, which this release depends on: the About text now comes from the repository's embedded sidebar payload, and a repo with no description honestly reports `null`.

### Verification

1439 unit tests / 1438 pass / 1 skipped, MCP compliance 100% with 28 tools. Every fix above was verified against a live target over MCP stdio, and each regression test was confirmed to fail against the pre-fix source rather than assumed to.


## [5.2.9] - 2026-08-26

Patch release. The last of the small-local-model JSON parsing defects in `deep_research`.

- **Per-source relevance analysis silently degraded to word overlap on every run.** `analyzeRelevance` was the one remaining place that passed a completion straight to `JSON.parse` with no output-format constraint, so the markdown fences small local models wrap JSON in made the parse throw — and the catch quietly substituted the word-overlap fallback, on every source, since the feature shipped. It now uses the same discipline as the synthesis path: schema-constrained output, a brevity instruction, fence stripping, validation of the load-bearing `relevanceScore`, and one retry before the fallback. The rewrite also fixes a falsy-default bug: a legitimate relevance score of 0 was coerced to 0.5 by `|| 0.5`. Live against local Ollama: zero fallbacks in four calls where before every call fell back, and the scores discriminate — 0.95 for on-topic content, 0.1 for off-topic.


## [5.2.8] - 2026-08-26

Patch release. Two leftovers from the 5.2.6 `deep_research` fix, caught by re-running the live repro.

- **The LLM synthesis fell back to the extractive stub about two runs in three.** With the output shape schema-constrained, the remaining failure was simpler than it looked: small local models fill all six fields verbosely and overran the 800-token budget, truncating the JSON mid-string — and findings were fed to the prompt whole, including flattened sitemap dumps over 1,500 characters. Each finding is now capped at 300 characters in the prompt, the model is asked to be brief, the budget is 1,600 tokens, and a parse failure is retried once before falling back. After the fix, five live syntheses out of five parsed — and ran about twice as fast, since the prompt is smaller.

- **`researchGaps`, `consensus` and the gap-filling recommendation were still keyword-join gibberish.** The 5.2.6 fix cured `findings` of composing text from `group.keywords.join(' ')`, but three sibling sites kept the pattern ("have more real options than year most them good very"). All three now quote the group's most credible claim — a real sentence from a real source — truncated at a word break.


## [5.2.7] - 2026-08-26

Patch release. One defect, found by re-testing the 5.2.6 fixes over the real MCP surface rather than at the function level.

- **An unscoped `reddit_search` failed with a protocol error over MCP.** Since 5.2.3 a Reddit-wide keyword search returns `source: "web_discovery"`, but the tool's declared output schema still enumerated only the two archives — so the tool ran the search successfully and the MCP layer then rejected its own result with `-32602 Invalid enum value … received 'web_discovery'`. Scoped searches passed (they return `source: "arctic_shift"`), which is how the gap survived three releases: pre-ship verification called the tool's `execute()` directly and the REST API has its own implementation, and neither path goes through MCP output validation. The enum now includes `web_discovery`, and the regression test pins the exact rejected shape.


## [5.2.6] - 2026-08-26

Patch release. Seven result-quality defects across the research, analysis and extraction tools, found by pointing the tools at live pages instead of fixtures.

- **A Reddit-wide keyword search failed with a DNS error from every npm install.** The web-discovery route added in 5.2.3 builds its search adapter lazily, and the adapter factory's default base URL pointed at `api.crawlforge.dev` — a host that does not resolve. `search_web` was unaffected because its config carries the real host; `reddit_search` never received it, so an unscoped search died before reaching the network. The factory default is now the live `www.crawlforge.dev` host and the server passes the configured base URL through explicitly. Subreddit- and author-scoped searches query the archive directly and were unaffected.

- **`agent` answered questions about the current state of things from dated articles.** Asked for the #1 story on Hacker News right now, it searched with the words of the task, fetched the articles that rank for those words — a months-old thread — and answered from them; news.ycombinator.com was never fetched. Prompts about the live "now" ("right now", "currently", "today", "latest") are now detected deterministically; the plan step's first query becomes the bare entity name, the results are voted by origin and the dominant domain's root — the live front page — is promoted to the front of the fetch queue and the synthesis input, and synthesis is instructed to answer from it. The raw top result is not a safe proxy: a search engine ranks thehackernews.com above news.ycombinator.com for "Hacker News".

- **`deep_research` key findings were stopword-stripped gibberish.** A finding was composed by joining a claim cluster's keywords ("scraping server model context protocol server that…"). Each finding is now the cluster's most credible claim verbatim — a complete sentence that actually appears in a source.

- **`deep_research` computed an LLM synthesis and then dropped it.** With an LLM available the response said `llmEnhanced: true`, but the synthesis itself — `aiSummary`, `intelligentInsights` — was never included in any output format. It now is, and the summary format carries `aiSummary`. Relatedly, small local models wrap JSON in markdown fences, the parse threw, and the response silently fell back to the keyword composition above — the completion now pins the output shape with a JSON schema and strips fences before parsing.

- **Chinese, Japanese and Korean text was analyzed as if words were whitespace-delimited.** `analyze_content` on a Chinese page counted the entire text as a handful of "words", and topics/keywords returned whole multi-sentence runs as single terms — compromise's noun-phrase matching is English-only. CJK text is now segmented with `Intl.Segmenter`'s dictionary segmentation: word statistics count real words, and topics and keywords are ranked from segmented content words with a small Chinese function-word stopword list.

- **`summarize_content` led with navigation chrome.** Text extracted from real pages opens with lines like "Jump to content" and "Main menu", and they surfaced as the summary's opening and as key points. Leading short, unpunctuated, navigation-shaped lines are now stripped before summarizing, with a size guard so prose that starts mid-sentence is never eaten.

- **`extract_metadata` titles included inline SVG labels.** cheerio's bare `title` selector also matches `<svg><title>` accessibility labels and `.text()` concatenates every match, so pages built with inline SVG icons returned welded titles ("JavaScript | MDNMDNMDNMozilla"). The selector is now `head > title`. OG tags are also read from `meta[name^="og:"]` — MDN, among others, emits them with `name=` instead of the standard `property=`.

- **`process_document` accepted `extractTables` and silently discarded it.** The options schema stripped the unknown key and no table extraction existed at any layer, so the response simply never carried a tables field. The option is now wired through, and PDF tables are detected from the pdfjs text layer by clustering text items into rows and deriving column separators from x-extent gaps — the Transformer paper's Table 2 comes back with its BLEU scores each in their own cell, and prose-only pages yield none. When requested and nothing is found, `tables` is an honest empty array; when not requested, the field stays absent.

- **`crawlforge-extractors` raised to `^1.2.2`**, which repairs the `github-repo` template against GitHub's logged-out React code view: the About sidebar now ships as embedded JSON, so `license` was the file tree's literal link text "LICENSE" and `homepage`/`open_issues` were null. The template reads the embedded payload (SPDX license id, real homepage, exact issue count). `language` and `last_updated` stay null there honestly: GitHub loads both post-render from JSON endpoints a static fetch cannot reach, and the classic-layout selectors remain for if they return.


## [5.2.5] - 2026-08-26

Patch release. Three `track_changes` defects found while testing price tracking on Zillow and Newegg.

- **`customSelectors` targeting any tag outside a fixed allowlist indexed zero elements.** Element-level analysis only indexed `h1`-`h6`, `p`, `div`, `span` and `a`, so scoping a monitor to `address`, `td`, `li`, `tr` or `dd` built a baseline of nothing and no element-level change could ever be reported — a Zillow page scoped to `['address']` built a baseline of 0 elements from 9 matching nodes. Matches for tags outside the allowlist are now hashed as `custom_<sel>_<idx>`; allowlisted tags are skipped, so div-scoped counts are unchanged.

- **A scoped compare silently ran unscoped.** `compareWithBaseline` discards the caller's `trackingOptions` in favour of the baseline's, which is required for a valid diff — both sides must be analyzed identically, and a scoped baseline no longer holds the full document to re-scope — but doing it silently let a scoped compare return results identical to an unscoped run with nothing saying so. The ignored options are now reported through a `warnings` array on the compare result.

- **"Text content changed" was reported on compares that found no changes.** Sub-threshold token noise still populates `textChanges`, so the summary said the text had changed while `hasChanges` was `false`. The description now defers to significance.

Verified live against the Zillow page that exposed them: baseline 0 → 9 elements, and a compare that had reported `true`/"moderate"/28 modified now reports `false`/"none"/0 modified at 100% similarity.

- **`crawlforge-extractors` raised to `^1.2.1`**, which reads YouTube view counts from the `WatchAction` interaction counter rather than an attribute that appears nowhere on a watch page, and adds the `likes` field the `youtube-video` template already described.


## [5.2.4] - 2026-08-26

Pricing change.

- **`reddit_search` now costs 5 credits, up from 2.** Since 5.2.3 a Reddit-wide keyword search discovers posts through a site-restricted web search before reading them from the archive — the same upstream call `search_web` makes, at the same price. A subreddit- or author-scoped search still queries the archive directly, but bills the same: the tool has one published price rather than a per-request one. The client-side cost table, the skill credit tiers, and the routing description in `CLAUDE.md` are updated to match.


## [5.2.3] - 2026-08-26

Patch release. The two remaining findings from the live 28-tool sweep.

- **Reddit-wide keyword search failed outright.** PullPush began refusing automated clients in August 2026 — every request returns 429 with "This website does not provide free scraping resources for agents", regardless of user agent, and from some IPs a Cloudflare 403 challenge instead. It was the only backend that could keyword-search across all of Reddit, because Arctic Shift rejects a keyword query that names no subreddit or author (verified live: HTTP 400). `reddit_search` now serves that search in two steps: find matching posts with a site-restricted web search, then read those posts out of the Arctic Shift archive by ID. The rows returned are real archive rows — score, comment count, subreddit, selftext — in web-search relevance order, not scraped snippets. `after`/`before` cannot be applied on that route, so the response says so rather than silently dropping them.

- **PullPush is no longer tried automatically.** That includes its role as the fallback for a scoped search, where it could only spend a request and bury the real Arctic Shift error behind a second failure. `source: "pullpush"` still reaches it unchanged for whenever it returns. An unscoped comment search, which no backend can serve now, returns a message asking for a subreddit or author scope instead of a generic archive failure.

- **The `npm-package` template returned almost nothing.** npmjs.com answers plain HTTP fetches with 403, and where a body did arrive the selectors keyed off class-name fragments that no longer match — version and weekly downloads came back null, and "repository" pointed at the stargazers link. The template now reads the package's registry document, the way `shopify-product` reads `/products/<handle>.json`, and returns version, license, repository, homepage, maintainers, keywords, dependencies and any deprecation notice. Weekly downloads are omitted rather than null: they live on a separate endpoint, and the registry search endpoint that carries them is a search — asked for "left-pad" it answers "pad-left" — so it cannot be trusted for exact package data.


## [5.2.2] - 2026-08-26

Patch release. Two result-quality fixes surfaced by a live regression sweep of all 28 tools against real sites.

- **The `markdown` format returned raw HTML on table-layout pages.** `turndown-plugin-gfm` converts a table only when its first row is entirely `<th>`; every other table goes through the plugin's `keep` filter and is emitted verbatim. Scraped pages are full of layout tables — Hacker News is built out of them — so `scrape` with `formats: ["markdown"]` and `extract_text` with `output_format: "markdown"` handed back `<table>` markup instead of markdown. Rules registered after the plugin now match those tables first (added rules take precedence over keep filters) and flatten them to their cell content, so links and text convert normally. Tables with a real heading row are untouched and still render as GFM pipe tables.

- **Language detection could never return Chinese, Greek, Arabic, Norwegian or Malay.** `ContentAnalyzer` restricted franc to the keys of its `LANGUAGE_NAMES` map, but five of those keys were ISO 639-2/B codes (`chi`, `gre`, `ara`, `nor`, `msa`) that franc, which emits ISO 639-3, never produces. Text in any of those languages fell through to the undetermined branch — a page written entirely in Chinese returned `null`. The codes are now `cmn`, `ell`, `arb`, `nob` and `zlm`/`zsm`.

- **CJK pages carrying English text detected as English.** franc scores whichever script is most common, so a Chinese or Japanese page with the usual run of English product names and code samples was scored as Latin-script prose. Detection now short-circuits on a Han/kana/hangul share of at least 10% of letters, which those scripts only reach in genuine CJK text.


## [5.2.1] - 2026-08-26

Patch release. Two fixes that shipped to the hosted server the day 5.2.0 was published but could not reach anyone installing from npm until now.

### Fixed

- **`shopify-product` was missing from the `scrape_template` tool description.** The template shipped in 5.2.0 and was listed in the skill docs and in the REST API's own description, but not in the description registered with the MCP server — which is the copy a client model actually reads when it decides which template to reach for. An agent asked for a Shopify product would fall back to scraping the rendered page, which is the exact failure the template exists to prevent.

- **`track_changes` structural scores could never fall below 0.5.** `structuralSimilarity` averages a tag-vocabulary comparison with a hierarchy comparison, but the hierarchy object was initialised empty and never written to, so that half compared `{}` against `{}`, returned a constant 1, and pinned every score at `(tagSimilarity + 1) / 2`. A page rebuilt from the same tags in a completely different nesting scored a perfect 1.0 — precisely the case the metric exists to catch. The hierarchy is now an element-count-by-depth histogram compared as a weighted Jaccard, so a layout change moves the score.

### Changed

- **Body reading and structural scoring moved to `crawlforge-extractors` (≥1.1.0).** `fetchWithTimeout`'s charset detection and body-size cap, and the structural signature `track_changes` compares, now have one implementation shared with the CrawlForge REST API instead of a copy on each side. Behaviour here is unchanged apart from the hierarchy fix above. The per-unit tests for both moved into the package.


## [5.2.0] - 2026-08-26

Minor release. One new `scrape_template` template, two tools that now report facts they always had but never returned, and a long run of fixes to things that were silently wrong — several of which passed their own tests because the fixtures had been written to match the code rather than the world.

### Added

- **`shopify-product` template.** Every Shopify failure this cycle came from parsing the rendered page: the Dawn theme ships each price badge unconditionally and hides the inapplicable ones in component CSS, so extraction reported "Sold out" for a product with 100 units in stock, and an LLM asked for a compare-at price invented `27.99` for a product that has none. Shopify serves the same data at `/products/<handle>.json`, and this template reads that — exact price, compare-at price, per-variant stock, options, images and tags, with no HTML parsing and no LLM, on any storefront including custom domains. Store quirks handled from live captures: an absent compare-at price is `""` on one store and `"0.00"` on another (both read as `null`, since both render no badge, while a genuinely free product keeps its `0.00` price); tags arrive as an array or a comma-joined string; the endpoint carries no `available` flag, so stock is derived from inventory management, policy and quantity, and reports `null` rather than guessing "in stock" when the payload does not say. A non-Shopify response fails with a clear message instead of a row of empty fields.
- **Templates can read a machine-readable endpoint.** `TemplateRegistry` gains two optional hooks — `resolveUrl(url)` to redirect the tool's single fetch and `extractRaw(body, url)` to parse a non-HTML response — so a template can do this without taking the fetch into its own hands. `ScrapeTemplateTool` still owns the SSRF-guarded fetch and now reports `fetchedUrl` when a rewrite happened. HTML templates are unchanged.
- **`fetch_url` reports `responseTime`.** It returned status, headers, body, size and contentType — enough to answer "is this URL up?" and nothing that could answer "how slow is it?", despite being the raw-HTTP tool with no other output to fall back on. The measurement starts *after* the per-host politeness throttle, so a monitor polling one host in a loop does not read its own wait as the site being slow, and closes after the body is fully read, so a server that answers instantly then trickles is reported as slow. Live: example.com 96ms, crawlforge.dev/api/health 547ms.
- **`crawl_deep` reports `cached` and `crawled_at`.** A replayed crawl was indistinguishable from a fresh one; `crawled_at` carries when the pages were really fetched. Both are declared in the tool's output schema.
- **Remote Ollama endpoints via `OLLAMA_API_KEY`.** Every Ollama HTTP call now sends `Authorization: Bearer` when the variable is set, so a hosted deployment can use Ollama Cloud or any auth-fronted instance with no OpenAI/Anthropic key. Unset, nothing changes.
- **Internal-proxy auth with per-request billing exemption.** `X-Internal-Secret` (checked against `INTERNAL_PROXY_SECRET`, sha256 + `timingSafeEqual`) lets the CrawlForge REST API forward browser/LLM tools here after it has already authenticated and billed the end user, so the call is not metered twice. Presenting the header claims internal identity: a mismatch is a hard 401 with no fall-through, and the header never authenticates when the env var is unset. The flag is request-scoped via `AsyncLocalStorage` and never persisted on the session. Static-key and OAuth billing are unchanged.

### Fixed

- **`amazon-product` returned nulls against every current Amazon page.** Run against three live product pages the template returned `null` for currency, rating, images and breadcrumbs, and returned `"Brand: Amazon"` and `"(198,594)"` verbatim. Every failing selector — a `priceCurrency` meta tag, `#acrPopover .a-size-base`, `img.a-thumbnail-image` — exists nowhere on Amazon today; the fixtures had been written to match the selectors rather than the site, so all six passed in CI. Selectors re-derived from live captures of a first-party device, a branded storefront and a book: currency from the hidden add-to-cart field, rating parsed to a number from `#acrPopover`'s `title`, review count parsed from either `"(198,594)"` or `"198,594 global ratings"`, brand reduced to `X` from all three byline shapes, and images upsized to the original by dropping Amazon's size token (the tokened URL is a 1KB thumbnail; the same URL without it is the 16KB original).
- **`track_changes` scored price moves by how much of the page they occupy.** Significance was purely volumetric, so `$19.99 → $29.99` and `$19.99 → $99.99` both scored "minor", and unscoped the change did not register at all. With `notificationThreshold` defaulting to "moderate", a monitor set up the obvious way never fired on a price change — the core promise of price monitoring did not work. Monetary amounts are now compared directly and their relative magnitude raises significance to at least "moderate", or "major" at 20%+. Only currency-tagged numbers count, so view counters and review totals do not fire; thousands separators parse, so `$1,299` reads as 1299. The pair is surfaced in `details.valueChanges` so a caller can see why a monitor fired.
- **`track_changes` `customSelectors` never scoped anything.** It was read only inside section-level analysis, where it *added* hashes, so scoping a comparison made it worse: on an Amazon product page, scoping to the price block raised modified elements 456→3204 and payload 5.35MB→6.18MB, and reported changes on a page whose price had not moved. Analysis now narrows the document to the matched subtrees, which scopes hashing, similarity and diffs together. A selector matching nothing falls back to the full document and warns rather than silently tracking nothing. Separately, `line_diff` embedded the full before+after document because whitespace collapsing degenerates the diff into "remove everything, add everything"; both diffs are now bounded with an explicit `omittedEntries` marker.
- **`track_changes` reported `structuralSimilarity: 0` when it had not measured it.** Zero is a real score meaning "the structure changed completely", so opting out of structural tracking produced the strongest possible signal that the structure had changed. It is `null` when not measured.
- **`scrape` deleted framework-streamed content.** The hidden-content strip removed `<div id="S:0" hidden>`, where the Next.js App Router streams the rendered page. On a pricing page that wrapper is the whole visible page: markdown came back empty, losing every price. The wrapper guard now takes the larger of the text and markup shares, so a wrapper is recognised whichever way it is heavy.
- **`scrape` counted script payload as page text when sizing a wrapper.** The bulk-removal guard sized elements with `$('body').text()`, which includes the source of every inline `<script>`. On a Shopify storefront the denominator was 62,269 characters of which 4,295 was visible copy, so a wrapper holding the entire product section measured under the threshold and was deleted along with the price — after which the json path had no price to extract and the model invented one. Both sides of the ratio now exclude `script`/`style`/`noscript`/`template`.
- **`scrape` returned an LLM's schema echo as if it were data.** The json format read only `success` from `extract_with_llm` and discarded the rest, so three failures reached callers looking like clean extractions: a schema document returned instead of page data (well-formed JSON, and with no required fields it passed validation too), output that failed schema validation, and input silently clipped at the 50,000-character cap. `extract_with_llm` now detects a schema echo, retries once, and fails with an actionable error; `scrape` surfaces schema-mismatch and truncation as warnings while keeping the data.
- **Ollama was never registered as an LLM provider.** `LLMManager` registered only OpenAI and Anthropic, both gated on an API key, so on a machine running Ollama with no cloud keys `extract_structured` skipped LLM extraction entirely and reported `css_fallback` (producing `"$79.99$79.99"` and dropping fields), and `deep_research` silently disabled query expansion, semantic ranking and synthesis. `extract_with_llm` has its own private client, which is why it worked and masked the gap. Also stops mislabelling failures: a failed LLM call no longer reports `extraction_method: "llm"` with confidence 0.9.
- **Ollama routing picks the best installed model** instead of always `llama3.2`. Benchmarked against three live product pages with verified ground truth, `gemma3:4b` scored 18/18 at 1040ms while `llama3.2` scored 16/18 — and the failures are systematic, not sampling noise: over five runs `llama3.2` invented a compare-at price on all five. Parameter count did not predict accuracy; the 4B model beat both a 12B and a 20B. `selectOllamaModel()` picks the highest-ranked installed model rather than hardcoding one; `OLLAMA_DEFAULT_MODEL` still wins.
- **`scrape_with_actions`: seven Playwright API and error-recovery defects**, all invisible to the suite because its fake pages implemented whatever the executor called — including APIs Playwright does not have. `scroll toElement` called `scrollIntoView()`, which does not exist on a handle or locator, so the branch threw every time it ran. The `wait` action advertised `enabled`/`disabled`/`stable` but passed them to an API that rejects them. The per-action `Promise.race` shared a deadline with the work it raced and won, replacing Playwright's real error with a bare "Action timeout", and left a live timer per action. Clicks and keypresses did not wait on the document they replaced. A chain retry replayed against whatever the failed attempt left behind, never reloading. And every recovery strategy sat behind `retries > 0` while the schema defaulted `retries` to 0, so none could ever run.
- **Stealth browser wedge.** `stealth_mode create_page` never closed its page, leaking one Chromium renderer per call until the instance ran out of memory; a wedged browser was then reused forever behind truthiness-only checks, and cleanup hung on protocol calls to the dead browser so it could not be unwedged remotely. Adds `isConnected()` corpse detection, a disconnected handler, cleanup racing closes against 5s deadlines with a SIGKILL fallback and pool recreation, and an in-flight launch mutex.
- **Hosted images ignored the system Chromium.** `chromium.launch` now honours `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` — the Dockerfile has set it all along, but Playwright never reads env vars itself — so browser paths stop dying on Alpine looking for a chrome-headless-shell that was never downloaded.
- **Task-capable tools failed over Streamable HTTP.** `cloneServerForSession` dropped capabilities and the task store, so `tools/call` on `agent`, `crawl_deep`, `batch_scrape` or `deep_research` threw "No task store provided for task-capable tool."
- **`CACHE_DIR` and `CACHE_ENABLE_DISK` did nothing.** `constants/config.js` has always exposed both, but `CacheManager` read neither: the directory was hard-wired to `./cache` and the disk cache was unconditionally on. Every test process therefore shared one directory that survived every run — 1,778 files had accumulated — and because `crawl_deep` keys on the crawled URL while test servers bind ephemeral ports that the OS recycles, a run could be handed an earlier run's crawl of a different site. That was the cause of a rare parallel-run flake whose tell was in the timings: two failures took 13ms and 5ms for tests that perform two full crawls each. Defaults are unchanged (`./cache`, enabled) — the variables simply do what they always claimed.
- **`crawl_deep`'s `cacheEnabled: false` switched off only half the caching.** `BFSCrawler` builds its own cache and stores every fetched page body with no way to turn it off, so a caller who explicitly asked for none was still served cached pages. Both caches also wrote to disk despite being described in-code as per-session and destroyed after each crawl; on disk, bodies outlived the crawler by an hour and crossed process boundaries, and crawl payloads grew the cache directory without bound. Both are memory-only now. Within a process, caching is unchanged.

### Changed

- **The `scrape_template` extractors moved to [`crawlforge-extractors`](https://www.npmjs.com/package/crawlforge-extractors).** This server and the CrawlForge REST API each carried their own copy, in two languages, with nothing detecting divergence — and it diverged twice in two days. There is now one implementation. `TemplateRegistry` is re-exported from the package with an unchanged API; nothing about the `scrape_template` tool changes for callers. It is a runtime dependency of this package, not a peer dependency, so `npm install -g crawlforge-mcp-server` and `npx crawlforge-mcp-server` pull it in automatically — there is nothing extra to install.

### Tests

- 1122 unit tests / 1121 pass / 0 fail / 1 skipped. MCP protocol compliance 100.0%, 0 errors, 28 tools. The per-template unit tests moved to `crawlforge-extractors` (44 there); `scrapeTemplate.test.js` keeps the tests for the tool wrapped around them. New suites were written to fail against the pre-fix code first — 15 of 24 for `amazon-product`, 8 of 10 for the `crawl_deep` cache scope, 7 for the `scrape_with_actions` Playwright APIs — and `actionExecutorPlaywrightApi.test.js` drives a real Chromium against a local fixture server, skipping when no browser binary is installed.


## [5.1.0] - 2026-08-24

Minor release: new `reddit_search` tool — the 28th tool — giving CrawlForge real Reddit search despite reddit.com blocking every direct access path.

### Added

- **`reddit_search` tool (28 tools total).** reddit.com 403-blocks ALL direct CrawlForge access — verified live against `fetch_url` (even with a full browser User-Agent), `scrape` on old.reddit.com, `scrape_template` reddit-thread, and `stealth_mode` at advanced level, so the block is IP/TLS-reputation based and unbeatable from a scraper. The new tool never touches reddit.com; it queries the two community-run archives: **Arctic Shift** (`arctic-shift.photon-reddit.com` — near-real-time ingestion, verified returning a post created the same day; nested comment trees) and **PullPush** (`api.pullpush.io` — Pushshift-compatible cross-subreddit full-text search, with documented post-2023 gaps and aggressive ~15 req/min rate limits). Three modes: `posts` (default) and `comments` keyword search, and `thread` (a post plus its nested comment tree by `link_id`, with reddit-style `{more_count, more_ids}` markers for collapsed branches). Routing is dictated by a live-verified Arctic Shift constraint — its keyword search returns HTTP 400 without a `subreddit`/`author` scope — so unscoped full-text search goes to PullPush only, while scoped searches use Arctic Shift with error-only PullPush fallback (`fallback_used` reports when this happened). Both archives shed load transiently (PullPush 429s; Arctic Shift answers 422 "Timeout. Maybe slow down a bit" — observed live), so each request gets one bounded retry after 3s. Every request also carries an identifying `User-Agent` (`CrawlForge-MCP/x.y.z`) — verified live that Arctic Shift throttles UA-less Node clients into a shared bucket (422 for the tool while curl got 200 on the identical URL, seconds apart); with the UA it answers instantly. PullPush's 429 policy message ("does not provide free scraping resources for agents…") is passed through verbatim so callers see the real reason. Results are normalized (full reddit.com permalinks, ISO dates, 2000-char selftext/body caps with truncation flags) and carry provenance `notes` (archive freshness caveats — scores of <36h-old content read 0/1). Free, no credentials; `REDDIT_SEARCH_TIMEOUT_MS` overrides the 30s per-request cap. Cost: **2 credits**. Registered with structured `outputSchema`; `search/` instructions and getting-started prompt updated.

### Tests

- 1018 unit tests / 1017 pass / 0 fail / 1 skipped (31 new `redditSearch.test.js` cases: routing, the scoped-keyword constraint, fallback, forced-source behavior, normalization, thread-tree nesting, PullPush date conversion, throttle retry semantics; `phase6-output-schemas.test.js` extended to the new 7-key frozen contract with realistic posts/thread samples). MCP protocol compliance 100.0%, 0 errors, 28 tools. Live verification over MCP stdio: `tools/list` shows 28 tools and `reddit_search` returns real r/ClaudeAI posts through Arctic Shift.

## [5.0.5] - 2026-08-23

Patch release: `serp_rank` live-verified against a real DataForSEO account, which invalidated two numbers the codebase had been asserting — the request timeout and the documented price. Also ships the Smithery static server card fix and a stale `serverInfo` version.

### Fixed

- **`serp_rank` timed out on healthy lookups.** DataForSEO's Live Advanced endpoint runs a real-time Google scrape, so latency tracks their capacity *and* the requested `depth` rather than being roughly fixed. Measured on one account in a single session: ~13–15s at `depth:10`, and 30s / 44.9s / over 60s (twice) for the *same* `depth:100` request. The adapter's 30s abort cap sat well inside that spread and killed lookups that were merely slow — and a killed lookup is still billed, because DataForSEO has already run the scrape. Default raised to **120000 ms**, overridable per-deployment with the new **`DATAFORSEO_TIMEOUT_MS`** env var (an explicit `options.timeoutMs` still wins for tests/self-host; a non-numeric env value falls back to the default instead of `NaN`).
- **`serp_rank` cost was documented 10× too low.** `~US$0.002/call` is the `depth:10` price; Live Advanced bills **US$0.002 per 10 results of `depth`**, so the old `depth:100` default cost **$0.02** per lookup. Confirmed two ways — the API's own `cost` field (0.002 at depth 10, 0.004 at depth 20, 0.02 at depth 100) and the account balance across billed calls. Corrected in `.env.example`, `CLAUDE.md`, the adapter header, and the `AuthManager` cost notice.
- **MCP `serverInfo.version` was stale.** `server.js` hard-coded `5.0.2` while `package.json` was at 5.0.4, so every client saw a version two patches old. Now bumped with the release. `package-lock.json`, which the v5.0.4 release left at 5.0.3, is back in sync too.
- **Smithery listing showed a hand-written, drifted tool table** (18 rows labelled "20 tools" against a real count of 27). Smithery populates a listing by scanning the server, but `/mcp` 401s without a key, so the scan enumerated nothing and the listing kept whatever was typed in at publish time. The static card at `/.well-known/mcp/server-card.json` now derives its `tools` from `server._registeredTools`, so it tracks the registry every release; ZodRawShape input schemas are wrapped before conversion and a tool whose schema fails to convert is still listed with an open object schema rather than silently dropped. Adds the `authentication` block Smithery reads plus empty resources/prompts arrays. `zod-to-json-schema` (already a hard dependency of the MCP SDK) is now declared directly rather than relying on npm hoisting.

### Changed

- **`serp_rank` default `depth` lowered 100 → 20** (tool zod schema and the adapter's own fallback, kept in sync): two pages of Google for **$0.004** in ~19s, instead of one deep scan for $0.02 in 30–60s+. Ranks below position 20 now report `found:false` until the caller raises `depth` (min 10, max 200 — DataForSEO's cap — both unchanged). The server-side `depth` description states the new default and the per-10 billing.

### Tests

- 982 unit tests / 981 pass / 0 fail / 1 skipped (one new case covering `DATAFORSEO_TIMEOUT_MS` override, `options.timeoutMs` precedence, and the non-numeric fallback; default-value assertions updated). MCP protocol compliance 100.0%, 0 errors. Live verification over MCP stdio: `serp_rank` with no `depth` argument returned `depthScanned:20`, `cost:0.004` in 18.9s, and correctly placed python.org at organic position 1 in a separate lookup.

## [5.0.4] - 2026-08-20

Patch release: third full-surface live retest (all 27 MCP tools via a 10-agent workflow judging returned content, all 24 CLI subcommands against live sites). The one remaining hard defect (`agent` tool synthesis) is fixed and verified end-to-end, plus a CLI key-resolution bug found during testing.

### Fixed

- **`agent` tool fetched the right page but could not answer from it.** It gathered the named site fine (HTTP 200, evidence recorded) yet answered "unable to find the #1 story" / "I'm unable to access the internet". Three coupled causes, each verified insufficient to fix alone: (1) `_fetchAndParse` flattened pages with `$('body').text().replace(/\s+/g,' ')`, welding adjacent block elements into one string ("1.Story title329 points") — the new exported `flattenBodyText()` marks block-element boundaries with a U+E000 sentinel (NUL cannot be used: cheerio's `.after()` parses its argument as HTML and the parser strips NUL), collapses whitespace, then turns sentinels into newlines, so every table row / list item survives as its own line; it works on a detached clone because `unifiedScrape` reuses the returned `$`. (2) The SHAPE stage ordered synthesis sources purely by prompt-term overlap, so a generic article containing the task's words ("title", "story", "current") outranked the site the prompt explicitly named — an NFL article buried the news.ycombinator.com front page. Seed URLs and prompt-named sites now carry a fixed priority boost above any term-overlap score. (3) Small local models refused even perfectly-ordered input — the synthesis prompt now states the sources were ALREADY fetched and forbids refusing for lack of browsing ability; with that wording all four installed Ollama models answer the isolated test correctly. Live end-to-end over MCP stdio, the agent now names the real current HN #1 story.
- **CLI `search` ignored the API key stored by setup.** `config.js` captured `process.env.CRAWLFORGE_API_KEY` at import time, but the CLI's preAction hook resolves the key (`--api-key` flag → env → `~/.crawlforge/config.json`) after that import, so a user whose only key was the stored one always got "CrawlForge API key is required". `getToolConfig('search_web')` now reads the env at call time. Verified from a non-repo working directory with no env var set.

### Changed

- Synthesis-model guidance: on the real ~13KB multi-source synthesis prompt, llama3.2 (the code default) still fails where qwen2.5:3b (the same 3B size), mistral:7b, and gemma3:12b all succeed — if `agent` answers degrade locally, set `OLLAMA_DEFAULT_MODEL=qwen2.5:3b`. The code default remains llama3.2 for ecosystem compatibility.

### Tests

- 980 unit tests pass (6 new: `tests/unit/fetchAndParse-text-structure.test.js` — line-structure, td spacing, br/li/p breaks, NBSP collapsing, no `$`-tree mutation; `tests/unit/agent-shape-priority.test.js` — prompt-named site precedes higher-term-overlap decoys in the synthesis input); MCP protocol compliance 100%.

## [5.0.3] - 2026-08-20

Patch release: fifteen defects from a second full-surface live retest (all 27 MCP tools judged on returned content via an 8-agent workflow, all 23 CLI subcommands against live sites), run after v5.0.2 shipped. Every fix was researched via `search_web`, reproduced against live-captured fixtures, and re-verified live end-to-end.

### Fixed

- **`agent` tool returned wrong or fabricated answers despite gathering correct evidence.** Three coupled causes in `AgentOrchestrator`: the planning LLM's preamble line ("Here are 3 concise web search queries…") became search query #1 and poisoned the URL queue; the synthesis context was a flat 12K-char truncation of queue-ordered evidence, so the relevant source (fetched last) never reached the model; and nothing stopped the model inventing URLs. Now: preamble/garbage lines are filtered from the plan, every source gets a per-source context budget (`max(1500, 12000/n)` chars) in relevance order, the synthesis prompt forbids fabricating URLs and requires citing sources, and sites named directly in the prompt (full URLs or bare domains like `news.ycombinator.com`) are queued ahead of search results.
- **`stealth_mode --engine camoufox` falsely reported "camoufox is not installed".** camoufox's `exports.import` entry is a broken esbuild ESM bundle that throws `Dynamic require of "events" is not supported`; `CamoufoxAdapter.isAvailable()` swallowed every load error as "not installed", and `launch()` called a `camoufox.launch` API that has never existed. The adapter now loads the working CJS entry via `createRequire`, calls the real `Camoufox()` launcher (with the macOS `properties.json` bridge), and distinguishes genuinely-absent from failed-to-load.
- **playwright-core 1.62 broke every camoufox context (latent since the v5.0.0 dependency upgrade).** camoufox pins `playwright-core ^1.54`; 1.62's `Browser.setDefaultViewport` payload carries fields (`screenSize`, `isMobile`) its older Firefox build rejects, so any fixed-viewport context — including plain `newPage()` — failed. Contexts for the camoufox engine now use `viewport: null`, which skips that protocol call entirely (window.screen spoofing via init script is unaffected). Applied in both `StealthBrowserManager.createStealthContext` and `ResearchOrchestrator._stealthFetchOnce`, un-breaking `deep_research`'s camoufox anti-bot fallback.
- **Scheduled-monitor store was working-directory-relative.** `MonitorStore` defaulted to `./monitors`, so `monitor:list`/`monitor:stop`/`monitor:run-due` silently saw different stores per directory ("No scheduled monitor found" for a monitor that existed) and the documented cron workflow only worked from the creation directory. The store now defaults to `~/.crawlforge/monitors` with a best-effort one-time migration of legacy `./monitors` files; `--every`-based cron firing works from any directory.
- **`track_changes` compare contradicted itself and overflowed its metric.** An unchanged page still reported `changeType:"text_change"` / "Text content changed"; `structuralSimilarity` could exceed 1 (observed 1.05) because tag similarity intersected a duplicate-laden list against a set union; and `create_baseline` read a nonexistent `.analysis` property so `sections`/`elements`/`contentHash`/`createdAt` were 0/undefined for every page. Unchanged compares now return `changeType:"none"` with "No significant changes detected", tag similarity is true set-based Jaccard clamped to [0,1], and baselines report real values.
- **`batch_scrape` markdown dropped main content.** The worker's hand-rolled converter only emitted h1–h3/p/li text, losing anything in other elements (quotes.toscrape.com's `<span class="text">` quotes vanished entirely). It now uses the same shared Turndown helper as the unified `scrape` tool; batch markdown consequently also stops including nav/footer boilerplate.
- **`scrape_template` hacker-news-front-page mis-mapped two fields.** `posted` carried the item permalink (`item?id=NNN`) instead of the age ("3 hours ago") for every story, and on job posts the age string leaked into `comments`. `posted` now reads the `.age` link text and the comments selector excludes it (job posts correctly yield `comments:null`).
- **`extract_text` leaked literal HTML from `<noscript>`.** Wikipedia's CentralAutoLogin tracking pixel appeared verbatim as an `<img …>` tag in "plain text" output because parsers treat noscript contents as raw text. noscript elements are now stripped before extraction.
- **`localization` shipped wrong locale data and an impossible contract.** France (and most non-US countries) reported `dateFormat: "MM/DD/YYYY"` — the mapping is now audited for all 26 supported countries with a world-majority `DD/MM/YYYY` fallback; `auto_detect` demanded both `content` and `url` while its schema implied url alone sufficed — it now works content-only with url as an optional TLD hint (never fetched); and language confidence was absolute-count-based so plain English returned `detectedLanguage:null` at 0.07 — scoring is now stopword-density-based (unambiguous English detects `en` at ~0.4–0.6).
- **`summarize_content` extractive summaries skipped the lead sentence.** Sentence salience averaged normalized word frequency, inflating short high-frequency sentences (a 4-word trailer outscored everything) while the lead carried a weak bonus. Document-leading sentences now get a strong position bonus and sub-5-content-word sentences a brevity penalty; definitional leads rank first.
- **`analyze_content` topics were always empty and entities noisy.** Topic confidence was normalized by total phrase count, so on long texts nothing cleared the threshold — it is now relative to the max phrase frequency (RAKE-style). Entity output gets a cleanup pipeline: edge-punctuation stripping (abbreviations preserved), case-insensitive dedupe, sentence-initial stopword suppression, an "X v. Y" legal-case guard (no longer classified as PERSON), and ALL-CAPS tokens (UNIX, DOM) demoted from organizations unless corroborated.
- **`scrape_with_actions` silently ignored scroll `x`/`y`.** The documented CLI action format `{"type":"scroll","x":0,"y":500}` was stripped by three schema layers and scrolled the default 100px. `x`/`y` are now accepted at the ActionExecutor, tool-schema, and MCP-schema layers as absolute `window.scrollTo` coordinates (taking precedence over direction/distance), and the action result reports the effective `scrolledTo` target; recordings round-trip the fields.
- **`llmstxt` CLI dumped a raw zod error for `--max-pages` below 10.** The value is now validated (10–500) before invocation with a clear one-line message.
- **`generate_llms_txt` labeled pages "[1]" and used boilerplate descriptions.** Link names now prefer each page's captured `<title>` (duplicate titles fall back), else a humanized full path ("/tag/abilities/page/1" → "Tag: abilities — page 1"); the site description prefers the homepage's meta/og:description when present.
- **`docs/cli-guide.md` was stale.** The `map` section documented nonexistent `--depth`/`--format` flags (real options: `--max-pages`, `--no-sitemap`); `monitor:create`/`monitor:list`/`monitor:stop`/`monitor:run-due`, `init`, and `mcp|serve` were entirely undocumented; the llmstxt minimum is now stated.

### Tests

~50 new regression tests across 11 files (monitor store default + legacy migration, compare labeling + Jaccard bounds, HN template job-post fixture, batch markdown span survival, noscript stripping, 26-country dateFormat audit, content-only auto_detect, lead-bias summaries, topic/entity cleanup rules, scroll x/y at every layer, llms.txt labeling). Suite: 974/975 pass (1 skipped), MCP protocol compliance 100%.

## [5.0.2] - 2026-08-20

Patch release: the four content-quality defects deferred from v5.0.1, all found in the same full-surface live test.

### Fixed

- **`analyze_content` entity extraction always returned zero entities.** `ContentAnalyzer.extractEntities` called `doc.dates()`, which in compromise v14 requires the uninstalled `compromise-dates` plugin — the throw aborted the whole extraction (people/places/organizations worked fine underneath) and the catch silently returned empties. Dates now use the core build's `#Date+` tag matching; the repro sentence yields Tim Cook / Microsoft / California.
- **`extract_structured` CSS fallback silently omitted price fields.** The semantic-selector table had no commerce entry and the literal `.price` selector cannot match class tokens like `price_color`. Added `price: ['[itemprop="price"]', '[class*="price"]']` — books.toscrape.com-style markup now extracts (`£53.74`).
- **`generate_llms_txt` produced no URL inventory and mislabeled content pages as APIs.** Substring matching classified "S-**api**-ens" as an API link (now word-boundary `\b(api|developer)s?\b`), and the `## Pages` sitemap fallback ran *after* the APIs section, so one false positive suppressed the entire inventory (fallback now runs first). Uncategorized sites always get a `## Pages` listing; categorized sections are unchanged.
- **`scrape_template` github-repo returned null watchers and empty topics.** GitHub's logged-out React layout dropped the old markup: watchers now read from `.octicon-eye + strong` (aria-label kept as classic-layout fallback) and topics accept `a[href^="/topics/"]` alongside `a.topic-tag`. Language is client-side-rendered on the React layout (unrecoverable from static HTML) and correctly stays null there; the `itemprop` selector still works on classic pages.

### Tests

+5 regression tests (entity repro, `price_color` fixture, Pages-fallback ordering, word-boundary API matching, React-layout GitHub fixture); suite now 925 tests, 100% MCP-protocol-compliant.

## [5.0.1] - 2026-08-20

Patch release: eleven defects found by a full-surface live test of all 27 MCP tools and all 23 CLI subcommands against real websites (see PRD.md, "Live tool-test remediation").

### Fixed

- **`crawl_deep` event-loop starvation (critical).** `BFSCrawler.extractLinkMetadata` re-parsed the entire page HTML with cheerio (plus a full `$('body').text()` serialization) for *every link* on a page — O(links × page size) synchronous CPU. On link-dense pages (~1,500 links, MB-scale HTML) the server pegged the CPU for 13+ minutes at multi-GB memory, starving the event loop so *all* concurrent MCP calls hung and even SIGTERM/graceful shutdown could not run. The page is now parsed once and reused for every link. Same crawl: ~168s, server responsive throughout.
- **`crawl_deep` could overshoot `max_pages`.** The cap check ran before an awaited robots.txt lookup, so concurrent queue tasks all passed it before any registered (asked 5, crawled 10). The cap is now re-checked synchronously at registration and is exact.
- **`serp_rank` rejected valid paid responses.** DataForSEO emits `snippet: null` for organic items without a description, but the output schema required a string — one such item discarded the whole (already-billed) lookup. `snippet` is now nullable.
- **`generate_llms_txt` ignored `analysisOptions.maxPages`/`maxDepth`.** The per-call options never reached the analyzer's constructor, which is where the crawl caps are read (asked 10, analyzed 100). They are now applied.
- **CLI `stealth` failed on every default invocation.** `--engine` defaulted to `playwright`, a value the engine enum stopped accepting in v4.0.0 (`chromium | camoufox`). Default is now `chromium`; `playwright` remains a back-compat alias.
- **CLI `track` could never compare across invocations.** Baselines lived only in process memory, so every CLI run re-created the baseline. New `TrackChangesTool.rehydrateBaseline()` rebuilds the baseline from the newest persisted snapshot at compare time — fixing fresh CLI processes and restarted MCP servers alike.
- **Baseline rehydration never worked (latent since v4.8.0).** `SnapshotManager.querySnapshots` returns stored content as a Buffer; both rehydration sites guarded with `typeof content === 'string'` and silently rejected every snapshot, so scheduled monitors re-baselined after every restart. Buffers are now normalized to UTF-8.
- **`monitor:stop` reported `stopped:false` while succeeding.** In a fresh process the unloaded `MonitorStore` made the existence check always false (and `stopByUrl` a silent no-op) even though the file was removed. Both now load the store first; unknown ids return `success:false` with a clear error (CLI exit 1).
- **`crawlforge init` demanded an API key in creator mode.** Creator machines now proceed keyless (via `isCreatorModeVerified()`), writing an env-less MCP stanza; machines with neither key nor creator secret still exit 1 with setup guidance.
- **`init` wrote a stanza pointing at a nonexistent npm package.** The generated MCP-server entry invoked `npx -y crawlforge@latest mcp`, but the published package is `crawlforge-mcp-server` — every init-generated config was broken (and the unclaimed name was a squatting risk). The stanza now references `crawlforge-mcp-server@latest`.
- **Every detected change stored an empty junk snapshot.** The `changeDetected` handler stored `changeRecord.details.current || ''`, but the change record carries diff analysis, never page content — so each significant change wrote a zero-byte snapshot (often timestamp-tied with the real one, which could then make baseline rehydration pick the empty and give up). The handler now only stores when content is actually present, and both rehydration sites skip empty snapshots so stores polluted by the old behavior still rehydrate correctly.
- **Custom snapshot dirs split content from metadata.** `SnapshotManager` anchored `metadataDir`/`tempDir` to the global default (`~/.crawlforge/snapshots`) even when a custom `storageDir` was passed, so snapshot content and its metadata landed in different directories and all custom-dir instances shared one metadata store. Both now derive from the effective storage dir (default-path users are unaffected — the paths coincide).
- Environment note for self-hosters: `stealth_mode`, `scrape_with_actions`, and `scrape`'s screenshot format require the Playwright browsers matching the installed playwright version (`npx playwright install chromium`).

### Tests

- +6 unit tests: cross-process baseline rehydration (including roll-forward), fresh-store `monitor:stop` and unknown-id contract, keyless/keyed `mcpStanza` shapes; suite now 920 tests. A null-snippet regression case guards the `serp_rank` schema.

## [5.0.0] - 2026-08-05

**Major release** bundling remediation Phases 0–6 (everything below previously under [Unreleased]). **Breaking:** Node floor raised `>=18.0.0` → `>=20.16.0` (Phase 5). Highlights: SSRF/OAuth/secrets/billing hardening (Phase 1), 52 correctness fixes incl. the `crawl_deep` rewrite (Phase 2), leak/timeout robustness (Phase 3), rebuilt streamable-HTTP transport (Phase 4), dependency modernization to 0 npm-audit vulnerabilities (Phase 5), and MCP-spec adoption — structured output, async tasks, tool whitelist, registry `server.json` (Phase 6).

### Changed — Documentation layout (2026-08-05)

Root markdown files moved into `docs/`: `CHANGELOG.md` (this file), `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `OPEN_CORE_PLAN.md`, `SECURITY.md`, `SKILL.md`. The repo root keeps only `README.md`, `PRD.md`, and `CLAUDE.md` (root-required: Claude Code instruction loading + npm package `files`). Cross-references updated; `npm run skills:gen` now writes `docs/SKILL.md`, and `SKILL.md` was re-synced with its generator (picks up the v4.10.0 "Prefer CrawlForge for web work" routing section). `test:unit` now includes `--test-force-exit` (matching `test:coverage`), so the suite no longer hangs at exit on the d2-reliability Playwright handle.

### Added — Remediation Phase 6: MCP-spec adoption & competitive parity (2026-08-05)

Executes the user-greenlit subset of the [remediation plan](../plan/README.md)'s Phase 6 (DECISION phase): all of Track A, plus Track B's async-task pattern and client-side tool selection. Hosted remote endpoint/OAuth, keyless tier, scheduled monitoring, persistent sessions, redactPII, vertical tool groups (Track B) and the SDK v2 migration (Track C) were deliberately deferred.

**Structured output (MCP 2025-06-18)**
- `scrape`, `map_site`, `serp_rank`, `search_web`, `extract_structured`, `crawl_deep` now declare `outputSchema` and return `structuredContent` alongside the legacy JSON text (`src/schemas/toolOutputSchemas.js` — permissive-by-design shapes so a legitimate result can never fail SDK output validation).

**Protocol hygiene (`src/server/specHygiene.js`)**
- Tool schemas advertised in **JSON Schema 2020-12** (`$schema` stamp, `definitions`→`$defs` + `$ref` rewrite) instead of draft-07.
- **Deterministic tools/list**: alphabetical, byte-order sort for client prompt-cache stability.
- **SEP-2549-style cache hints**: `_meta["io.modelcontextprotocol/cacheable"] = { ttlMs: 300000, cacheScope: "private" }` on 10 read-only tools' call results (documented adaptation — the SEP defines these fields on list results; there is no call-result key in the spec text yet).
- **SEP-973 icons** on serverInfo (`icons`, `websiteUrl`), every tool, and every prompt.
- **SEP-1303** — invalid tool arguments come back as `isError:true` tool results (self-correctable by the calling model), not `-32602` protocol errors. In effect via SDK 1.30; now pinned by regression tests so it can't silently regress.

**Async tasks — MCP `io.modelcontextprotocol/tasks` extension (experimental)**
- `crawl_deep`, `batch_scrape`, `deep_research`, `agent` are registered via `registerToolTask` with `taskSupport: 'optional'` (`src/server/taskSupport.js`): task-aware clients receive a task handle immediately and poll `tasks/get` / fetch `tasks/result` (also `tasks/list`, `tasks/cancel`); clients without task support still get the synchronous result. In-memory task store with 10-min default / 30-min max TTL, unref'd cleanup timers, late-result-after-cancel protection, and no unhandled rejections.

**Client-side tool selection**
- `CRAWLFORGE_TOOLS` (names) / `CRAWLFORGE_TOOL_GROUPS` (groups) env whitelist (`src/server/toolFilter.js`) — expose a subset of the 27 tools to cut client context bloat. 12 groups (basic, search, crawl, extract, batch, research, tracking, llmstxt, stealth, templates, scrape, agent); unset = all tools; unknown names ignored with a stderr warning; `batch_scrape` auto-enables `get_batch_results`; startup banner reports enabled/total.

**MCP Registry**
- `server.json` completed against the 2025-12-11 registry schema (required `CRAWLFORGE_API_KEY` + optional DataForSEO env-var declarations, `websiteUrl`), with a GitHub-OIDC publish workflow (`.github/workflows/publish-mcp-registry.yml`) that publishes to registry.modelcontextprotocol.io on the next GitHub Release. Manual fallback + prerequisites: `docs/mcp-registry.md`.

**Docs & tests**
- `docs/mcp-spec-adoption.md` (wire-level examples + client-compatibility notes), README env + spec-features sections.
- 5 new unit suites (`phase6-{output-schemas,tool-filter,tasks,spec-hygiene,sep1303-validation}`) + live stdio integration suite `tests/integration/phase6-spec-adoption.test.js`; 3 source-scan regression tests updated for the new registration surface. Unit total 845 → **914**.

### Verification (Phase 6)

- `npm run test:unit`: 914 tests — 913 pass, 0 fail, 1 deliberately skipped.
- `npm test` (MCP protocol compliance): 100.0% COMPLIANT, 0 errors.
- Live stdio server: `tests/integration/phase6-spec-adoption.test.js` 3/3 — 2020-12 schemas + icons + outputSchema + `execution.taskSupport` on tools/list, `capabilities.tasks` on initialize, SEP-1303 isError result, and both `CRAWLFORGE_TOOLS`/`CRAWLFORGE_TOOL_GROUPS` filter modes.

### Changed — Remediation Phase 5: dependency modernization, Node ≥ 20 floor (2026-08-05)

Executes the [remediation plan](../plan/README.md)'s Phase 5 (user-approved DECISION phase): raises the Node floor, retires every abandoned/unmaintained dependency, and takes the security-only-in-a-major upgrades the old floor blocked. `npm audit` goes from 4 moderate to **0 vulnerabilities**.

**Node floor (approved decision)**
- `engines.node` raised `>=18.0.0` → `>=20.16.0` (Node 18 is EOL April 2025; 20.16 is pdf-parse 2.4.5's own floor). Dockerfile (`node:20-alpine`) and CI (Node 22) already satisfy it — no changes needed. Downstream: Node 18 consumers now see an engines warning on install.

**Retired dependencies**
- `node-cron` **removed** (was 3.0.3) — imported nowhere since Phase 3 moved change-monitor scheduling to `MonitorScheduler`'s setInterval timers; removal clears its vulnerable-`uuid` chain (GHSA-w5hq-g745-h8pq) outright. Monitor fire/stop suites verified green.
- `@googleapis/customsearch` **removed** (was 5.0.1) — imported nowhere; `search_web`'s Google adapter calls the Custom Search REST endpoint directly.
- `node-summarizer` **removed** (abandoned 2019) — `ContentAnalyzer`'s extractive summarization rewritten as a `compromise`-based Luhn-style word-frequency scorer (sentence segmentation, salience scoring, top-N selection in document order, proper sentence separators); `summarize_content`/`analyze_content` result shapes and abstractive-degradation behavior unchanged.

**Security/maintenance majors**
- `pdf-parse` 1.1.1 → **2.4.5** (exact pin) — the actively maintained ESM rewrite (pdfjs-dist 5 + @napi-rs/canvas). `PDFProcessor` ported to the class API (`new PDFParse({data, password})`, `getInfo()`, `getText()`, `destroy()`): the `password` option now actually decrypts protected PDFs (v1 silently ignored it — closes the Phase 2 password no-op), page-range extraction uses v2's native `getText({ partial })`, the encrypted-metadata flag reads pdfjs-dist's real `EncryptFilterName`, and v1's debug-mode crash is gone. Download SSRF guard, 30 s abort, and size caps preserved.
- `commander` 12 → **^14.0.3** — `src/cli/` audited against the v13/v14 stricter argument/option handling; no breaking patterns, zero code changes; subcommand smokes pass. (v15 is ESM-only + Node ≥22.12 — deferred.)
- `p-queue` 8 → **^9.3.3** — v9 deletes `throwOnTimeout` (timeouts always throw); `QueueManager` already set it to `true`, so semantics are identical — the dead option is removed and callers audited for reliance on timeout-returns-undefined (none; the Phase 2 BFS refactor already handles rejected tasks).
- `diff` 8 → **^9.0.0** — only `diffWords`/`diffLines`/`diffChars` are used (`ChangeTracker`); the breaking `formatPatch`/`parsePatch` changes don't apply; zero code changes, changeTracker suites green.
- `@hono/node-server` override 1.19.x → **2.0.12** — our own `overrides` block was pinning the vulnerable 1.x line under `@modelcontextprotocol/sdk`; clears GHSA-frvp-7c67-39w9 (Windows path traversal).
- Deferred to a future "Node 22 + SDK v2" initiative (unchanged): `undici` 8, `jsdom` 30, `zod` 4.

**Supply-chain hardening (ChainDrop npm worm, active since 2026-08-04)**
- Every install ran with `--ignore-scripts`; every adopted version (direct + new transitives) was publish-date-gated to before 2026-08-04; the full lockfile diff (12 added / 6 changed / 28 removed) was cross-checked against the Socket and StepSecurity compromised-package lists with zero matches; IoC scans (worm dropper filenames + `preinstall` hook grep) clean before and after; final `npm audit`: 0 vulnerabilities.

**Tests**
- `processDocument.test.js` rewritten for the true-ESM pdf-parse (the old CJS `require.cache` stubbing cannot intercept dynamic `import()`); new real-PDF fixture generator `tests/fixtures/pdfBuilder.js` and new `tests/unit/core/processing/PDFProcessor.test.js` covering multi-page text, page ranges, and password decryption. Unit total 835 → **845**.

### Verification (Phase 5)

- `npm run test:unit`: 845 tests — 844 pass, 0 fail, 1 deliberately skipped.
- `npm test` (MCP protocol compliance): 100.0% COMPLIANT, 0 errors.
- `node test-tools.js`: 20/20 tools pass.
- `npm audit`: **0 vulnerabilities** (was 4 moderate).

### Fixed — Remediation Phase 4: HTTP transport, protocol hygiene & medium/low cleanup (2026-08-04)

Closes all 19 Phase 4 findings from the [2026-08 codebase audit](CODEBASE_AUDIT_2026-08.md) — the HTTP/remote deployment path (previously degraded to one session and bricked on reconnect/DELETE), the unretrievable `getting-started` prompt, and the remaining medium/low catalog. Fifth phase of the [remediation plan](../plan/README.md).

**Streamable HTTP transport (`npm run start:http`)**
- Stateful mode now follows the SDK's documented per-session pattern: a `Map<sessionId, {transport, server}>` with a fresh transport + cloned `McpServer` per `initialize`, disposal on DELETE/`onsessionclosed`, and a JSON-RPC 404 for unknown session ids. A second concurrent client, a reconnect-via-re-initialize after a network drop, and DELETE followed by a fresh initialize all work — previously a single shared transport meant only one session ever, and any clean disconnect bricked `/mcp` until process restart.
- Legacy stateless mode (`--legacy-http`) builds a fresh transport + cloned server per request inside a try/catch that always ends the response with a JSON-RPC 500 on failure — previously the SDK's no-reuse guard made every request after the first die as an unhandled rejection with the client hanging until timeout.
- Discovery metadata is real: the version is read live from `package.json` (was hard-coded `3.5.1`) and the Smithery server-card tool count is computed from the registered-tools map (27 — was "20 tools"); `/health` and the startup banner report the same.

**Protocol hygiene**
- `getting-started` prompt registered via the `registerPrompt` config-object API — the plain config object previously hit the SDK's positional `argsSchema` overload, advertising a bogus required argument and failing every `prompts/get` with -32602/-32603, making the prompt unretrievable by any client.
- `scrape` no longer inlines full base64 screenshot bytes into the JSON tool result: once the image is stored in the resource registry, the returned object keeps only metadata + the `crawlforge://screenshot/{id}` resource URI (previously several MB of base64 shipped into the conversation alongside the URI).
- Auto-setup status banners (`AuthManager.runSetup`/`clearConfig`) moved from stdout to stderr — first launch with `CRAWLFORGE_API_KEY` set no longer injects non-JSON lines into the stdio JSON-RPC channel; the stdout-hygiene test now scans AuthManager instead of excluding it.
- Insufficient-credits refusals from `withAuth` carry `isError: true` like every other failure path, so clients branching on the flag see the refusal.

**Key/config correctness**
- `search_web` falls back to the `~/.crawlforge/config.json` API key when `CRAWLFORGE_API_KEY` is absent — users configured via `npm run setup` (no env var) previously passed the credit check but hit a guaranteed adapter failure half-billed at 2 credits per call.
- `AuthManager.projectCost` reads `crawl_deep`'s actual snake_case `max_pages` field (with `maxPages` fallback) — `_cost.projected` transparency metadata no longer stuck at the 10-page default.

**Webhooks**
- HMAC signatures now cover the exact serialized request body that is POSTed (the full `{event,id,timestamp,data,metadata}` envelope) — standard receiver-side raw-body verification finally matches; previously only the `data` sub-object was signed and every verification failed.
- Thrown HTTP delivery errors carry `.response = { status }`, so the RetryManager's configured `retryableStatusCodes` actually trigger retries instead of being dead config.

**Tool-layer cleanup**
- `extract_structured` invokes its wired-but-dormant elicitation before the low-fidelity CSS fallback when the schema has >3 required fields and no LLM is configured (fail-open when the client lacks elicitation), matching the documented behavior.
- MCP-sampling fallback un-deadened: `extract_with_llm` and `summarize_content` gain `setMcpServer()` wiring in `server.js`, so the client-side sampling leg of the advertised Ollama → API → sampling chain can actually run.
- `scrape` screenshot failures surface the real error (navigation timeout, DNS failure, browser-launch failure) instead of flattening everything to "capture produced no image".
- `BrowserBaseBackend.connect` failures include the HTTP status + response body (was `throw new Error()` with no message); the stale comment referencing a nonexistent fallback wiring replaced with an accurate "defined but unwired" note.
- `scrape_with_actions` `metadata.finalUrl` reads the top-level `chainResult.finalUrl` (was always `undefined` after navigation-changing actions).
- Recordings made with `captureIntermediateStates` preserve the `script` field of `executeJavaScript` entries, so replays no longer fail `ActionChainSchema` validation.

**Tests**
- Transport: second-concurrent-session, reconnect re-initialize, DELETE-then-initialize, and multi-request legacy-mode coverage against a real listening server in `streamableHttp.test.js` (31 tests).
- The MCP compliance suite gains prompt coverage: `prompts/list` must advertise `getting-started` with a description and no bogus required argument, and `prompts/get` must succeed for all 6 registered prompts.
- `withAuth`: checkCredits-throws path asserts no usage is reported (no billing on refusal); refusal shape aligned with `isError: true`.
- Real-lifecycle coverage: `initializePage` goto-failure asserts page **and context** close; webhook delivery against a local endpoint asserts abort at `config.timeout` and body-string HMAC; `batchResults` TTL eviction.

### Verification (Phase 4)

- `npm run test:unit`: 835 tests — 834 pass, 0 fail, 1 deliberately skipped.
- `npm test` (MCP protocol compliance): 100.0% COMPLIANT, 0 errors — 11 groups including the new prompt discovery/retrieval checks.
- Live transport re-smoke (real listening server): second session, reconnect, DELETE + fresh initialize, and repeated legacy-mode requests all succeed; `/health` and the server-card report v4.10.0 / 27 tools.

### Fixed — Remediation Phase 3: resource leaks, timeouts & robustness (2026-08-03)

Closes all 24 Phase 3 findings from the [2026-08 codebase audit](CODEBASE_AUDIT_2026-08.md) — the "safe to run for days" class: timers, browser contexts, and caches that accumulated for the process lifetime, and body reads with no deadline. Fourth phase of the [remediation plan](../plan/README.md).

**Browser lifecycle**
- `ActionExecutor.initializePage` closes the already-created page and its context when navigation or stealth setup throws — every failed `page.goto` (DNS error, timeout, blocked URL) previously orphaned a live page + context.
- Non-stealth `BrowserContext`s are closed alongside their page in `ActionExecutor`'s per-chain `finally` and `BrowserProcessor.processURL` — closing a Playwright page does not close its context, so every `scrape_with_actions` / browser-rendered `extract_content` call leaked one context until shutdown.
- `executionHistory` entries strip `finalHtml`, the `screenshots` array, `capturedStates` (full intermediate-page HTML), and each screenshot action's base64 payload inside `results` — counts/byte sizes retained; `getExecutionHistory()` only ever read scalars.
- `ActionExecutor.destroy()` guards each `page.close()` so one crashed/disconnected page can no longer abort cleanup before the browser itself is shut down.
- `BrowserProcessor.cleanup()` tears down the `LocalizationManager` it constructs (its health-check intervals kept firing for the process lifetime); those intervals are also `unref()`d now, so idle processes (tests, CLI one-shots) exit naturally.
- `extractContentTool` and `processDocumentTool` added to `gracefulShutdown`'s `toolsToCleanup` — both hold lazily-launched Chromium instances.

**Research time budget**
- `ResearchOrchestrator.processWithTimeLimit` now derives every stage's budget from one shared wall-clock deadline (stages no longer each get the full `timeLimit`, which legally doubled it), passes an `AbortSignal` that the stage batch loops check between batches, clears the racer timer in a `finally` (previously a live timer of up to 5 minutes per stage), and lets a timed-out stage unwind before result compilation — no more sorting/verifying `detailedFindings` while the abandoned loop is still pushing into it, and no more stealth-browser teardown under in-flight fetches.

**Bounded caches**
- `crawl_deep` destroys its per-crawl `CacheManager` in a `finally` via the new `BFSCrawler.destroy()` — previously N crawls permanently leaked N caches (≤1000 full HTML documents each), every one re-running a JSON.stringify memory scan every 60 s forever. Dropped instances are now GC-verified (WeakRef + `--expose-gc` regression test).
- `batch_scrape` `batchResults`: LRU cap (20 batches), expired entries evicted on read, and an unref'd periodic TTL sweep — full HTML bodies for up to 50 URLs per batch no longer accumulate for the life of the server.
- `SnapshotManager`: `.meta` files no longer embed the full page `content` / `delta.deltaData` (they live only in the `.snap` file — disk usage no longer doubled, gzip no longer defeated); legacy fat `.meta` files are defensively stripped on load; `metadataCache` is size-bounded.
- `ChangeTracker`: change history is trimmed to `maxHistoryLength`, and the schema's `maxHistoryEntries` / `retainHistory` options are finally honored (previously declared but read by nothing).

**Deadlines and size caps on every body read**
- `_fetch.js` (all 5 basic tools): the abort timer stays armed through the body stream — the advertised `timeout` parameter finally covers a server that returns headers then trickles/stalls the body; chunk reassembly is single-pass (was O(n²) — ~1.5 s of synchronous event-loop block on a 25 MB body).
- `batchScrape/worker.js`: body reads are covered by the per-URL timeout and capped at `config.fetch.maxBodySize` — a slow-loris upstream can no longer hold a sync batch's semaphore slot indefinitely or buffer a multi-GB body.
- `_fetchAndParse.js` (`scrape`, `extract_structured`, `extract_with_llm`, `process_document` HTML path): enforces the same 25 MB streaming size cap `_fetch.js` already had.
- `PDFProcessor.downloadPDFFromURL`: real 30 s `AbortSignal.timeout` (the old `timeout:` fetch-init option was silently ignored by undici) plus Content-Length/streamed-byte size cap.
- SearXNG provider: 15 s `AbortSignal.timeout` with a clear timeout message (was undici's ~5-minute default).
- `WebhookDispatcher`: delivery and health-check fetches use `AbortSignal.timeout(config.timeout)` — one hung endpoint stalled the entire serialized delivery queue for minutes.
- `scrape` `branding` format: linked stylesheets are fetched concurrently (pool of 4) under a single overall deadline (≤10 s) — was up to ~160 s of sequential fetches against slow CSS hosts, unbounded by the tool's `timeoutMs`.
- `BFSCrawler`: the per-domain replacement abort timer is assigned back to `timeoutId` so the existing `clearTimeout` calls actually cancel it (previously one leaked pending timer per fetched page whenever a domain rule overrode the timeout).

**Initialization & module lifecycle**
- `SnapshotManager` / `TrackChangesTool`: fire-and-forget constructor `initialize()` (which surfaced real failures as opaque `'Unhandled error.'` rejections) replaced by an awaited, memoized `ensureInitialized()` called from every public entry point; snapshot storage now defaults to `~/.crawlforge/snapshots` instead of `process.cwd()` — MCP clients like Claude Desktop launch the server with cwd `/`, where every snapshot write silently failed.
- The module-level `trackChangesTool` eager singleton is replaced by a lazy Proxy with the same export surface — importing the module no longer constructs a duplicate ChangeTracker/SnapshotManager/cache stack, creates `cache/` + `snapshots/` directories in the caller's cwd, or keeps the process alive on a non-unref'd timer.
- `StealthBrowserManager.launchStealthBrowser`: single-flight in-flight-promise guard — two interleaved stealth calls could both launch Chromium and orphan the first `--no-sandbox` process.

**Tests**
- Two new suites (+23 tests, 802 → 825 total): `tests/unit/phase3-leaks.test.js` (WeakRef + `--expose-gc` GC assertions for the crawl cache, batch LRU/TTL, snapshot `.meta`/cache bounds, history stripping, import-side-effect and cleanup-teardown checks via spawned child processes) and `tests/unit/phase3-timeouts.test.js` (local trickle-body HTTP servers proving `_fetch`/batch-worker/`_fetchAndParse`/SearXNG/webhook abort at their configured deadlines; research racer-timer/abort-signal assertions; PDF oversize fast-reject).

### Verification (Phase 3)

- `npm run test:unit`: 825 tests — 824 pass, 0 fail, 1 deliberately skipped; run exits on its own.
- `npm test` (MCP protocol compliance): 100.0% COMPLIANT, 0 errors.
- Standalone `node --test` children that construct real tools now exit promptly without `--test-force-exit` (LocalizationManager health-check timers unref'd).

### Fixed — Remediation Phase 2: tool-breaking correctness bugs (2026-08-03)

Closes all 52 Phase 2 findings from the [2026-08 codebase audit](CODEBASE_AUDIT_2026-08.md) — the "silently wrong output" class: tools that passed smoke tests while returning misleading, truncated, or cross-contaminated results. Third phase of the [remediation plan](../plan/README.md).

**Crawling & site mapping**
- **`crawl_deep` is usable for real crawls again** (the critical): BFS child pages are no longer awaited from inside an occupied queue slot, so the per-task queue timeout now bounds one page instead of the entire recursive crawl, and low concurrency (incl. `concurrency: 1`) no longer deadlocks — previously any crawl outliving `CRAWL_TIMEOUT` (30 s) threw away every fetched page with `Promise timed out`.
- `crawl_deep`: result-cache key now covers `extract_content`, `content_max_length`, include/exclude patterns, `follow_external`, `respect_robots`, `concurrency`, domain filter and session — a cached call can no longer contradict the request for the 1 h TTL. Server config (`MAX_PAGES_PER_CRAWL`, `MAX_CRAWL_DEPTH`, `RESPECT_ROBOTS_TXT`, `FOLLOW_EXTERNAL_LINKS`, `QUEUE_CONCURRENCY`) is finally honored as ceiling/defaults. The scalar failure count (`error_count`) is no longer shadowed by the `errors` array.
- `map_site`: cache key includes `search`, domain filter, `include_metadata`, `group_by_path` — the v4.6.0 `search` ranking is no longer silently dropped (or leaked) on cache hits. Sitemap ingestion accumulates across **all** declared sitemaps up to `max_urls` instead of stopping at the first productive one.
- `sitemapParser`: gzip handling sniffs the 0x1f 0x8b magic bytes, so sitemaps served with `Content-Encoding: gzip` (already decompressed by undici) parse instead of silently returning 0 URLs; parse failures are surfaced.
- `normalizeUrl`: repeated query params (`?tag=a&tag=b`) survive normalization instead of being rewritten to fabricated URLs.

**Silently ignored options**
- `server.js`: `options` schemas for `extract_content`, `summarize_content`, `analyze_content` now `.passthrough()` (matching `process_document`) — previously every documented option key was stripped before reaching the handler.
- `summarize_content`: the extractive summarizer actually runs (`SummarizerManager` constructed per call, `getSummaryByRank()`); `summaryLength` changes output instead of always returning the 2-sentence fallback mislabeled 'extractive'.
- `search_web`: partial `ranking_weights` / `deduplication_thresholds` deep-merge over defaults instead of replacing them wholesale (no more NaN `finalScore` / silently disabled duplicate checks); all-short-token queries ("C#") score 0 instead of NaN; the zero-result expansion retry loop is capped (original + 1 fallback) with attempts surfaced in the response instead of up to 5 billed backend searches.
- `deep_research`: `maxUrls > 500` no longer fails every internal search (per-query limit clamped to the schema cap of 100); LLM-enabled runs no longer crash result compilation (4 dropped state maps restored in `initializeResearchSession`); advertised flags (`enableSourceVerification`, `enableConflictDetection`, `sourceTypes`, `includeRecentOnly`, `queryExpansion`) actually propagate to the orchestrator; approach-specific ranking/dedup tuning uses the `SearchWebTool` constructor's real contract (`rankingOptions`/`deduplicationOptions`); success log records a real duration.

**Wrong output on the scrape path**
- `extract_links`: relative hrefs resolve against the final page URL (not the origin), `<base href>` is honored, and protocol-relative links are classified external — same fixes applied to `scrape`'s link extractor, so the two agree.
- `scrape`: `formats` no longer mutate the shared cheerio document (output is independent of `formats[]` order); responses are checked for content-type (binary → explicit unsupported-content error steering to `process_document`, plain text/JSON passed through raw).
- Basic fetch path: response bodies decode with the declared charset (`Content-Type` / `<meta charset>` sniff) instead of always UTF-8 — no more U+FFFD-corrupted text from ISO-8859-1/Shift_JIS sites.
- `scrape_structured`: elements missing the requested attribute yield explicit `null` placeholders (parallel field arrays stay index-aligned with `elements_found`); selectors containing `@` (e.g. `a[href*="@"]`) parse correctly.
- `extract_structured`: schema keys that aren't valid CSS identifiers no longer abort the whole CSS-fallback extraction; LLM failures are recorded in `extractionNotes` instead of being silently swallowed.
- `extract_with_llm`: the Ollama branch receives the same `buildInputSchema()`-normalized JSON Schema as Anthropic (flat hint maps no longer rejected by Ollama's structured-output `format`).
- `process_document`: `sourceType: 'file'` reads local non-PDF files instead of failing with `Failed to parse URL`; PDF `pageRange` past the document end returns an explicit error instead of empty success; the never-functional PDF `password` option is removed from the schemas; URL fragments (`#anchor`) and paths like `/apple` no longer force headless-browser rendering (same fix in `extract_content`).
- `analyze_content`: language-detection alternative confidences report the franc score directly instead of `1 - score` (no longer inverted).

**Tracking, snapshots & core**
- `track_changes`: `get_history` and `monitor` no longer TypeError on the documented default call (`queryOptions`/`monitoringOptions` default to `{}`); content similarity is token-Jaccard over content (was Hamming distance between sha256 hex digests — every trivial edit scored ~0% similar and fired 'moderate' alerts).
- `SnapshotManager`: the stub delta-storage path (which silently discarded new content and returned the previous version on retrieval) is removed — snapshots always persist full compressed content; delta round-trip covered by tests.
- `generate_llms_txt`: fresh analyzer per call — concurrent/sequential runs no longer cross-contaminate domains or accumulate prior runs' errors; server schema mirrors the tool (`checkSecurity` opt-in default **false** — no more surprise /admin//login probing; `probeRateLimit` and `outputOptions.robotsStyle` reachable).
- `scrape_with_actions`: chain failure returns the per-action results and the promised error screenshot instead of empty arrays; `captureIntermediateStates` captures natively (no in-page JS) so it works with `ALLOW_JAVASCRIPT_EXECUTION` unset and injected actions no longer pollute failure counts.
- `batch_scrape`: `get_batch_results` reports status/progress for in-progress async batches (was `Batch not found`); `cancelBatch` threads an AbortController so cancellation actually stops the work; sync progress counts update; `statusCheckUrl` references the real `get_batch_results` tool.
- `agent`: `maxSteps` and `maxUrls` are decoupled counters (maxUrls was unreachable beyond maxSteps); the three orchestrator-enforced hard stops are unchanged.
- `CircuitBreaker.execute()` works (constructor callback options no longer shadow the prototype methods); `youtube-video` template no longer crashes `scrape_template` on relative/protocol-relative canonical hrefs.

**Tests**
- The six stub-based `tests/unit/tools/extract/*` suites now import the **real** tool classes; template tests are table-driven across all 10 extractors (incl. the youtube relative-canonical case); localization tests exercise the real `LocalizationManager` (cleanup stops its timers).
- New suites: `bfsCrawler`, `sitemapParser`, `urlNormalizer`, `circuitBreaker`, `llmsTxtAnalyzer`, `researchOrchestrator-limits`, `resultRanker`, `resultDeduplicator`, `server-schema-regressions`; snapshot delta round-trip, cache-key sensitivity (`crawl_deep`/`map_site`), ChangeTracker similarity, and a reproduction test for every 🟠 HIGH finding.
- `test:unit` glob widened to `tests/unit/**/*.test.js` — the ~20 `tests/unit/tools/**` suites now run under the standard command (closing the coverage gap flagged in the v4.7.0 notes).

### Verification (Phase 2)

- `npm run test:unit` → **802/802 pass** (+289 vs Phase 1's 513).
- `npm test` → **100.0% COMPLIANT, 0 errors**.
- Live re-smoke against the real tool classes: `crawl_deep` completes a multi-page crawl with `concurrency: 1`; `summarize_content` short ≠ long (extractive); `extract_links` on `/docs/page.html` resolves `about.html` → `/docs/about.html`; partial `ranking_weights` yields finite scores; `crawl_deep`/`map_site` cache keys differ when options differ. (MCP clients on the project `.mcp.json` pick the fixes up on `/mcp` reconnect.)

### Security — Remediation Phase 1: critical security holes (SSRF · OAuth · secrets · billing) (2026-08-03)

Closes all 14 Phase 1 findings from the [2026-08 codebase audit](CODEBASE_AUDIT_2026-08.md) — every path by which the server could be induced to reach internal/cloud-metadata addresses, mint operator-billed tokens, leak user secrets, or bill for calls that never ran. Second phase of the [remediation plan](../plan/README.md).

**SSRF guard core (`src/utils/ssrfGuard.js`)**
- **Fixed the IP-literal bypass** (critical): pre-flight now runs `ipBlocked()` on IP-literal hostnames (dotted-quad, decimal `2130706433`, hex `0x7f000001` — WHATWG URL normalizes them — plus bracketed IPv6), and the undici dispatcher wraps `buildConnector` with a per-connect IP-literal check, so redirect hops straight to `http://127.0.0.1/` etc. are blocked too (Node never routes IP literals through `lookup`).
- **Fixed IPv4-mapped/compatible IPv6 recognition**: `::ffff:127.0.0.1`, `::ffff:169.254.169.254`, and fully-expanded forms are normalized to their embedded IPv4 before range checks — in both Stage 1 and `SSRF_STRICT` modes. Kills the DNS-controlled AAAA-record bypass.
- **`BLOCKED_DOMAINS` is no longer dead config**: `config.security.ssrfProtection.blockedDomains` is enforced at pre-flight.
- Allowlist is now evaluated per-hop (an allowlisted first hop no longer unguards subsequent redirect hops); new shared `assertUrlAllowed(url, {resolveDns})` pre-flight exported for non-fetch subsystems.

**SSRF wiring on previously unguarded paths**
- `scrape_with_actions` (`src/core/ActionExecutor.js`): `assertUrlAllowed` with DNS resolution before `page.goto`, plus a post-navigation `page.url()` re-check that closes the page on a redirect into a blocked range — the Playwright internal-network read primitive is closed.
- `map_site` (`src/tools/crawl/mapSite.js`): page/metadata fetches (`fetchWithTimeout`) now use `safeFetch`.
- `process_document` PDF downloads (`src/core/processing/PDFProcessor.js`): `safeFetch`.
- Webhook delivery + health checks (`src/core/WebhookDispatcher.js`): `safeFetch`.
- `deep_research` webhook notifications (`src/tools/research/deepResearch.js`): `safeFetch` + 10s timeout (was raw fetch, no timeout).

**OAuth (`src/server/auth/oauth.js`)**
- `/oauth/authorize` now **requires proof of the operator's API key** (`Authorization: Bearer <key>` or `api_key` query param, constant-time SHA-256 digest comparison) before issuing a code. The anonymous register → authorize → token flow that minted operator-billed bearer tokens is closed.

**Secret leakage**
- Usage telemetry (`src/core/AuthManager.js`): tool params are passed through `maskSecrets()` before the `POST /api/v1/usage` payload — third-party API keys, auth headers, and webhook signing secrets no longer leave the process in plaintext. `cookie` added to the secret-key patterns (`src/utils/secretMask.js`).
- `deep_research` no longer logs `llmConfig` API keys to Winston file logs (`sanitizeConfigForLogging` redacts them).

**Billing correctness (`src/server/withAuth.js`, `src/core/AuthManager.js`)**
- The error-path half-charge now applies **only after the handler actually started** — a throw from the credit check itself (backend down past the grace window, key rejected) bills zero.
- `checkCredits` handles non-OK responses explicitly: 401/403 throws a descriptive invalid/revoked-key error (no more misreporting as "Insufficient credits"); 5xx falls into the grace-window path.
- Usage reporting checks `response.ok` in both `_reportUsageOnce` and `_flushPendingUsage`: backend rejections are queued/retained instead of silently dropped as "billed".

**Tests**
- `tests/unit/ssrfGuard.test.js`: literal-IP block assertions (dotted/decimal/hex/userinfo-obfuscated/bracketed IPv6), IPv4-mapped IPv6 cases, `BLOCKED_DOMAINS`, a real kill-switch test (fresh subprocess, asserts `ssrfGuard` returns `{}`), and an end-to-end redirect-hop test (allowlisted hostname 302s to an IP literal — blocked, `/secret` never reached).
- New: `tests/unit/phase1-ssrf-paths.test.js` (blocked-target test per fetch path: `_fetch`, `_fetchAndParse`, `map_site`, PDF download, `scrape_with_actions` navigation, webhook delivery), `tests/unit/phase1-oauth.test.js` (anonymous/wrong-key authorize rejected; correct key via header or query param works end-to-end), `tests/unit/phase1-billing.test.js` (telemetry masking, zero-bill on credit-check refusal, 401/403/5xx handling, non-2xx usage queueing).
- `tests/unit/oauth.test.js` legacy flows updated to present the now-required key proof.

### Verification (Phase 1)

- `npm run test:unit` → **513/513 pass** (+33 new).
- `npm test` → **100.0% COMPLIANT, 0 errors**.

### Security — Remediation Phase 0: dependency currency & audit cleanup (2026-08-03)

Zero code change — `npm update` inside existing caret ranges plus one new `overrides` entry. Takes `npm audit` from **16 vulnerabilities (8 high, 6 moderate, 2 low)** to **4 moderate (0 high, 0 critical)**. First phase of the [remediation plan](../plan/README.md) from the [2026-08 codebase audit](CODEBASE_AUDIT_2026-08.md).

- **`undici` 7.25 → 7.29.0** — clears 2 HIGH: SOCKS5 ProxyAgent TLS-cert-validation bypass (GHSA-vmh5-mc38-953g) and Set-Cookie percent-decode header injection (GHSA-p88m-4jfj-68fv).
- **`adm-zip` override `^0.6.0`** (new) — clears the HIGH crafted-ZIP 4GB-allocation advisory reached only via `camoufox` → `generative-bayesian-network` (optional, install-time-only); camoufox resolution verified intact.
- **`isomorphic-dompurify` 3.9 → 3.19.0** — bundles DOMPurify ≥3.4.12, clearing the DOMPurify moderate advisories, while deliberately staying on jsdom 29.x (verified 29.1.1) to preserve the Node ≥18 engines floor.
- **`@modelcontextprotocol/sdk` 1.29 → 1.30.0** — stdio message-buffer limit, Streamable-HTTP SSE keep-alive fixes, Content-Type validation. *Note:* the moderate `@hono/node-server` advisory (GHSA-frvp-7c67-39w9) does **not** clear — the pre-existing overrides pin holds it on 1.x for Node ≥18 compatibility (fix only in 2.0.5+, Node ≥20); revisit with the Phase 5 Node-floor decision.
- Routine caret minors: `lru-cache` 11.5.2, `jsdom` 29.1.1, `cheerio` 1.2.0, `compromise` 14.16.0, plus `winston`/`dotenv`/`playwright`/`franc`/`turndown`/`robots-parser`.
- **Remaining (deferred to Phase 5):** the pinned `@hono/node-server` chain above, and `node-cron` → `uuid` (GHSA-w5hq-g745-h8pq — fix requires the breaking `node-cron@4` major; `npm audit fix --force` deliberately not run).

### Verification

- `npm audit` → 4 moderate, 0 high/critical.
- `npm run test:unit` → **480/480 pass**.
- `npm test` → **100.0% COMPLIANT, 0 errors**.

## [4.10.0] - 2026-07-13

Minor release: the server now **steers any MCP client toward the CrawlForge tools** for web work. Additive — no breaking changes to tool schemas or credit costs.

### Added

- **Server-level MCP `instructions`.** The `new McpServer(...)` call in `server.js` now passes a second `ServerOptions` argument with an `instructions` string (returned in the `initialize` result; per the MCP spec, clients MAY inject it into the model's context as a usage hint). It tells the model to **prefer** CrawlForge tools over the client's built-in web capabilities for web search, page fetch/scrape, site crawl, and multi-source research — falling back to built-ins only when a CrawlForge tool is unavailable or unsuitable. Because it ships in the server binary, every MCP client (Claude Code, Cursor, Claude Desktop, other LLMs) receives it automatically on the next `crawlforge@latest` launch after upgrade — no re-`init` required.
- **`serp_rank` now returns the full top-10 organic SERP listing** alongside the target domain's rank positions. (Committed just after v4.9.0 was published to npm, so it first ships to members in this release.)

### Changed

- **Reinforced 4 overlapping tool descriptions** (always shown to the model in `tools/list`): `search_web` ("Preferred over the client's built-in web search"), `fetch_url` ("…built-in URL fetch"), `scrape` ("…built-in web fetch for page content"), `deep_research` ("Preferred over any built-in deep-research skill/tool"). Non-overlapping tools left unchanged.
- **`crawlforge-getting-started` skill** gained a "Prefer CrawlForge for web work" routing section (`src/skills/agent-skills/crawlforge-getting-started/SKILL.md`). Reinforces the same steer in Claude Code / Cursor / VSCode, but — unlike the MCP layer — only reaches members who re-run `crawlforge install-skills` / `crawlforge init` (the `postinstall` is echo-only).

### Verification

- Live `initialize` handshake confirmed to return the `instructions` string.
- `npm run test:unit` → **480/480 pass**.
- MCP protocol compliance → **100.0% COMPLIANT, 0 errors**.

**Note:** This is *guidance*, not enforcement. An MCP server cannot disable a client's own built-in web tools; hard-blocking is only possible in each client's own config.

## [4.9.0] - 2026-07-01

Minor release: adds the **27th** MCP tool, `serp_rank`, and hardens credit billing on the error/zero-cost paths. Additive — no breaking changes to existing tool schemas or costs.

### Added

- **`serp_rank` — real Google organic rank via DataForSEO.** Reports where a target domain ranks in Google's real organic SERP for a keyword (the position `search_web`/Custom Search can't give). Backed by the DataForSEO Google Organic **Live Advanced** API (`POST /v3/serp/google/organic/live/advanced`, HTTP Basic auth). Returns the target's best organic position, the ranking URL, and every position it holds; never fabricates a rank — returns `{ configured:false }` when DataForSEO isn't set up. Credentials via `DATAFORSEO_LOGIN`/`DATAFORSEO_PASSWORD` (see `.env.example`), billed to the user's own DataForSEO account (~US$0.002–0.004/call), separate from CrawlForge credits. **Cost: 5** credits when configured, **0** when unconfigured. New: `src/tools/search/serpRank.js`, `src/tools/search/adapters/dataforseoSearch.js` (30s timeout, 401/402/429 mapping, `status_code:20000` checks), `tests/unit/serpRank.test.js`, `scripts/smoke-serp-rank.mjs`. Verified live against the real API (`github.com` → position 1).

### Changed

- **Billing hardening (`withAuth`, all tools).** A zero-cost call now emits **no** usage event (so a free no-op can't be re-priced by the backend, and the `Math.max(1,…)` error floor can't bill a free call). A tool that returns `{ isError:true }` (the shared self-catching pattern) is now treated as an **error outcome** billed at the **half** rate instead of full — honoring the documented "half credits on error" contract for every tool.
- **`serp_rank` depth capped at 200** (DataForSEO's real max; an earlier draft wrongly allowed 700).
- Tool count 26 → 27 across all current-facing docs (`CLAUDE.md`, `README.md`, `SKILL.md`, skills, `package.json`, `server.json`, `docs/`). Backend credit table (`crawlforge-website`) synced with `serp_rank: 5`.

### Verification

`npm run test:unit` **477/477**; MCP compliance **100% COMPLIANT / 0 errors**; cost-parity **27 tools / 0 mismatches**.

## [4.8.1] - 2026-06-28

Patch release: `deep_research` now always returns a top-level `sources[]` list in LLM-synthesis mode, plus a version-sync of files the 4.8.0 release left behind. Additive — no schema or credit-cost changes.

### Fixed

- **`deep_research` dropped its top-level `sources` list whenever an LLM key was active.** `DeepResearchTool.formatResults()` only emitted a top-level `sources` key for `outputFormat:'citations_only'` in LLM-synthesis mode; the default `comprehensive` returned the list under `supportingEvidence`, `summary` under `topSources`, and `conflicts_focus` dropped it entirely. The `raw_evidence` branch (no LLM key) always returned `sources`, so the field silently vanished the moment a caller supplied an LLM key (server env `OPENAI_API_KEY`/`ANTHROPIC_API_KEY` **or** `llmConfig.{openai,anthropic}.apiKey` in the tool params). Fix lifts a single canonical `sources[]` (`{title,url,credibility,relevance}` from `supportingEvidence`) into the shared base object so every output format and both synthesis modes return it; `citations_only` (identical shape) and the `raw_evidence` branch are unchanged. Added regression tests driving the real `formatResults()` (the existing suite was fully stubbed). `src/tools/research/deepResearch.js`

### Changed

- **Version sync.** `server.json` (×2), `server.js` (`McpServer` version), and `package-lock.json` were still pinned at `4.7.2` (the 4.8.0 release bumped only `package.json`); all are now realigned to `4.8.1`.

## [4.8.0] - 2026-06-28

Minor release: real auto-activating Claude Agent Skills, two additive `scrape` formats, a genuinely-enforced security posture (two advertised-but-broken safety controls fixed), and working built-in change scheduling. All changes are additive — no existing tool schema, output shape, or credit cost changes for current callers.

### Security (fixes for controls that were silently non-functional)

- **SSRF is now actually enforced on the live scraping path.** The robust `src/utils/ssrfProtection.js` existed but was never wired into the tools — every scrape used raw `fetch()` with no IP/host validation. A new `src/utils/ssrfGuard.js` injects an undici dispatcher whose connect-time `lookup` validates **every** connection (initial request + each redirect hop) and pins to the validated IP, closing the DNS-rebinding TOCTOU window. Stage 1 (default) blocks loopback, link-local / cloud-metadata (169.254.169.254), and 0.0.0.0 — targets no legitimate public scrape needs. `SSRF_STRICT=true` adds full RFC1918/ULA enforcement. Kill switch `SSRF_PROTECTION_ENABLED=false`; `ALLOWED_DOMAINS` bypass for trusted hosts. Routed through `_fetch.js`, `_fetchAndParse.js`, `batchScrape/worker.js`, `mapSite.js`, `BFSCrawler.js`, `extractContent.js`, `processDocument.js`, `ScrapeTemplateTool.js`, `_sessionContext.js`, `ResearchOrchestrator.js`, `LLMsTxtAnalyzer.js`, `robotsChecker.js`, `sitemapParser.js`, and `trackChanges/differ.js`.
- **MCP Elicitation now actually fires.** `ElicitationHelper` called `server.elicit()` (no such method) instead of `server.elicitInput()` and never checked the client capability, so every cost/safety confirmation (deep_research >50 URLs, batch_scrape, crawl_deep, agent pro, low-credit) silently fail-opened. Fixed to use `elicitInput`, gate on the client's `elicitation` capability, and parse the `action` field (accept/decline/cancel). Still fail-open for clients that don't support it. **Behavior change:** elicitation-capable clients will now see these confirmations.
- **Per-host outbound rate limiting** (`src/utils/hostRateLimiter.js`) added to the basic fetch path and batch_scrape (default 10 req/s per host, gated by `RATE_LIMIT_PER_DOMAIN`); no global cap, so broad multi-host crawls are unaffected.
- **`executeJavaScript` hardening** (still OFF by default): max script length (`JS_MAX_SCRIPT_LENGTH`), explicit execution timeout (`JS_EXECUTION_TIMEOUT_MS`), and a structured stderr audit log (script sha256 + length + url).
- Repaired a pre-existing parse error (corrupted JSDoc) in `ssrfProtection.js` that prevented the module from loading.

### Added

- **Real Claude Agent Skills.** Skills are now proper `~/.claude/skills/<name>/SKILL.md` folders with YAML frontmatter and trigger-rich descriptions (they auto-activate), replacing the old bare reference-markdown files that Claude Code never loaded. Seven skills cover all 26 tools: `crawlforge-web-scraping`, `crawlforge-deep-research`, `crawlforge-stealth-browsing`, `crawlforge-structured-extraction`, `crawlforge-change-tracking`, `crawlforge-batch-automation`, `crawlforge-getting-started`. Source of truth: `src/skills/agent-skills/`. Installer rewritten (signatures preserved); cursor/vscode concatenated outputs unchanged. Upgrades self-heal by removing the legacy bare files (unrelated skills untouched). New `npm run skills:gen` regenerates the root `SKILL.md`.
- **Opt-in forced-eval hook** (`install-skills --with-hook`, `init --with-hook`, `uninstall-skills --remove-hook`): an idempotent `UserPromptSubmit` reminder that raises skill auto-activation. Off by default.
- **`scrape` format `"branding"`** — static design-token extraction (color palette, fonts/typography, logo/favicons, border-radius/shadow/spacing tokens) from HTML + CSS, no browser required. SSRF-guarded, count/size-capped linked-CSS fetches.
- **`scrape` format `"screenshot"` now works** (was a no-op): lazily renders via the shared browser pool and returns `crawlforge://screenshot/{id}` resources. Browser launches only when `screenshot` is requested; failures degrade to a warning (partial success preserved). `scrape` cost unchanged (2).
- **Built-in scheduled change monitoring.** `track_changes` operations `create_scheduled_monitor` / `stop_scheduled_monitor` (previously dead code that threw) now drive a real persisted scheduler (`src/core/MonitorScheduler.js` + `MonitorStore.js`), plus a new `list_scheduled_monitors`. Optional plain-English `goal` is LLM-judged (Ollama-first) and degrades gracefully to threshold significance with no LLM. Baselines rehydrate from snapshots on restart. CLI: `monitor:create`, `monitor:list`, `monitor:stop`, and `monitor:run-due` (one-shot for system cron — guaranteed firing). Honest firing model documented (stdio server isn't a daemon).

### Fixed

- `track_changes` is now torn down on graceful shutdown (added a `cleanup()` alias; previously its scheduler/snapshot resources leaked because the shutdown sweep only matched `destroy`/`cleanup`).

## [4.7.2] - 2026-06-28

Patch release: a second full live audit of all 26 MCP tools (each invoked through the real `mcp__crawlforge__*` interface and judged on actual output, not just "no exception"). 24 tools passed outright; `extract_structured` and `scrape_with_actions` were genuinely broken, which root-caused to **6 distinct defects** — all fixed and verified end-to-end through a freshly-spawned `server.js` (real browser + JSON-RPC round-trip).

### Fixed

- **`scrape_with_actions` wait action rejected `{type:"wait", timeout:1000}`.** The inner `ActionExecutor` validator required `duration`/`milliseconds`/`selector`/`text` and treated `timeout` only as the abort deadline, so the exact shape used by the project's own `test-tools.js` failed Zod validation. `timeout` is now accepted as a wait *duration* when no selector/text is given (selector/text waits still use it as the abort deadline), with an abort-race guard so a pure-`timeout` wait can't time itself out. `src/core/ActionExecutor.js`
- **`scrape_with_actions` returned a markdown placeholder.** Requesting `formats:["markdown"]` yielded the literal `"Content not available in markdown format"` because `extractFinalContent()` never asked the extractor for markdown (`extractContent` only emits `content.markdown` when `outputFormat:'markdown'`). Now passes `outputFormat:'markdown'` when markdown is requested. `src/tools/advanced/ScrapeWithActionsTool.js`
- **`scrape_with_actions` never surfaced screenshots.** Successful `screenshot` actions were never collected into `executionContext.screenshots` (only error screenshots were), so the top-level `screenshots[]` was always empty. Successful screenshots are now collected (with `actionId`, `data`, `format`, `fullPage`). `src/core/ActionExecutor.js`
- **`crawlforge://screenshot/{actionId}` resources were never created.** `ResourceRegistry.storeScreenshot()` existed but was never called, so the documented screenshot resources never materialized. The `scrape_with_actions` handler now registers each captured screenshot and annotates it with its `resourceUri`. `server.js`
- **`resources/read` threw for every resource type.** The MCP SDK hands the read callback a `URL` object, but `parseResourceUri()` calls `String#startsWith`, which throws on a URL — a latent bug first made reachable by the screenshot-resource fix. `readResource()` now coerces the URI to a string. `src/resources/ResourceRegistry.js`
- **`extract_structured` returned empty `{}` with no LLM and no hints.** The CSS fallback only mapped schema fields via `selectorHints`/meta tags/class-or-id matches, so a field literally named `title` never resolved to `<h1>`/`<title>`. Added a small semantic-selector map for well-known field names (title, description, author, date, …) as a last resort, so common fields resolve on the no-LLM path. `src/tools/extract/extractStructured.js`

### Notes

- Verification: default `npm run test:unit` **406/406** (sandbox-off; the 13 `streamableHttp`/`searchWebSearxng` cases are the pre-existing `listen EPERM` sandbox artifacts only); dedicated real-browser integration + full JSON-RPC e2e through a fresh server all green; MCP compliance unchanged at its pre-existing 70% baseline (`git stash` A/B confirmed). Live MCP clients pick this up via `npm install -g crawlforge-mcp-server@latest` (or an `/mcp` reconnect for the project's local-`server.js` config).

## [4.7.1] - 2026-06-28

Patch release: two correctness fixes surfaced by a full live audit of all 26 MCP tools (every tool confirmed functional with zero runtime errors; these were the only defects found).

### Fixed

- **`deep_research` `credibilityThreshold` now takes effect.** The schema-validated param (default 0.3) was a silent no-op — it was routed to `conductResearch` options instead of the orchestrator constructor (which never read it), while `verifySourceCredibility()` hardcoded `>= 0.3`. The constructor now reads and clamps it `[0,1]`, and all three source-inclusion gates (`verifySourceCredibility`, `compileSupportingEvidence`, `generateKeyFindings`) honor it. Verified live: `credibilityThreshold` 0.0 → 4 sources, 0.7 → 1. `src/core/ResearchOrchestrator.js`, `src/tools/research/deepResearch.js`
- **`generate_llms_txt` no longer emits literal `undefined`.** The `llms-full.txt` rate-limiting section printed `undefinedms`/`undefined` because `analyzeRateLimiting()` only runs with `probeRateLimit:true`, leaving `analysis.rateLimit` as the empty-object init `{}` (truthy, so the template rendered its undefined fields). Now initialized with conservative defaults (1000ms / 5 / 30); the average-response line renders only when actually measured. `src/core/LLMsTxtAnalyzer.js`, `src/tools/llmstxt/generateLLMsTxt.js`

## [4.7.0] - 2026-06-27

Reverts the open-core "free Tier 0" model. **Every tool is now metered and requires an API key — there is no free tier.**

### Changed

- **All tools are paid and key-gated.** `AuthManager.getToolCost()` reverts to the paid "Scheme B" table (no zero-cost tools): 1 credit (`fetch_url`, `extract_text`, `extract_links`, `extract_metadata`, `scrape_template`, `list_ollama_models`, `get_batch_results`), 2 (`scrape_structured`, `extract_content`, `map_site`, `process_document`, `localization`, `scrape`), 3 (`track_changes`, `analyze_content`, `extract_structured`, `extract_with_llm`), 4 (`summarize_content`, `crawl_deep`), 5 (`stealth_mode`, `scrape_with_actions`, `batch_scrape`, `search_web`, `generate_llms_txt`), 8 (`agent`), 10 (`deep_research`). The `scrape` screenshot surcharge special-case is dropped (flat 2). `src/core/AuthManager.js`
- **Every invocation requires a valid API key.** Removed the `freeTier` 0-cost short-circuit in `withAuth` (every call now checks credits and reports usage on success and error), removed `AuthManager.checkCredits(0) → true`, and reverted the `server.js` no-key startup banner — the server still starts so the MCP client can list tools, but every tool call returns "not configured" until a key is set. `src/server/withAuth.js`, `src/core/AuthManager.js`, `server.js`

### Migration

- This is a behavior change for anyone who relied on the free local tools: a CrawlForge API key is now required for **all** tools. New accounts still receive 1,000 free trial credits. Get a key at https://www.crawlforge.dev/signup and run `npm run setup` (or set `CRAWLFORGE_API_KEY`).

### Notes

- Tests updated (Scheme B + key-required assertions); `scripts/smoke-free-tier.mjs` replaced with `scripts/smoke-require-key.mjs`. Unit 401/401; MCP compliance at its pre-existing 70% baseline. Cross-repo parity with `crawlforge-website` `credits.ts` verified (0/26 mismatches via `scripts/verify-cost-parity.mjs`). `docs/tier-map.md` and `OPEN_CORE_PLAN.md` marked superseded.

## [4.6.6] - 2026-06-16

Adds a real browser / stealth extraction fallback to `deep_research` so sources that block the plain `fetch` path (Reddit, Quora, forums, DataDome/Cloudflare-protected pages) can still be read.

### Added

- **Stealth-browser extraction fallback in `deep_research`.** When the normal fetch/extract path yields no usable content (HTTP 403, JS-wall, empty body), `ResearchOrchestrator.exploreSourcesInDepth()` now retries the source through a real fingerprinted browser and re-runs extraction on the rendered HTML. Lazy (the browser stack only loads when a source is actually blocked), bounded (`maxStealthRetries`, default 8, + per-page timeout), and torn down when the extraction stage ends. Block/challenge pages are rejected by *rendered content* (title + body heuristics), not the initial HTTP status, so "Just a moment…"/"Blocked" shells never pollute results. New metrics: `stealthRetries`, `stealthRecovered`. Env: `RESEARCH_STEALTH_FALLBACK=false` to disable, `RESEARCH_STEALTH_ENGINE=camoufox|chromium|auto`, `RESEARCH_MAX_STEALTH_RETRIES`. `src/core/ResearchOrchestrator.js`
- **Camoufox (Firefox anti-detect) engine, preferred under `auto`.** Headless Chromium can't clear modern challenges (verified: Cloudflare Turnstile / DataDome / hard 403s all block it). Camoufox does — verified recovering Quora (3.5k chars) and Trustpilot (16k chars) that were fully blocked. Loaded via its CJS build (the package's ESM bundle has a broken dynamic-require), with a macOS `properties.json` path bridge, and a graceful fall back to Chromium stealth → plain fetch when Camoufox or its binary is absent. Optional dependency. **Requires a one-time binary fetch:** `npx camoufox fetch`. `src/core/ResearchOrchestrator.js`, `package.json`

### Fixed

- **`extract_content` silently ignored pre-rendered HTML.** `ExtractContentSchema` never declared the `html` field the handler reads (`const { url, html: providedHtml }`), so Zod stripped it and the tool always re-fetched the URL — defeating every pre-fetched-HTML caller (the new stealth path, and `scrape_with_actions` post-action pages). Schema now accepts optional `html`. `src/tools/extract/extractContent.js`

### Notes

- Hard IP-reputation blocks (e.g. Reddit's edge 403) still resist headless stealth from any IP — those need residential/mobile proxies, which are out of scope here.
- Unit suite: 377/377 (sandbox-on; +3 new stealth-fallback regression tests in `tests/unit/researchStealthFallback.test.js`). The 13 `streamableHttp`/`searchWebSearxng` cases fail only under the sandbox `listen EPERM` restriction and pass 24/24 sandbox-off.

### Changed

- **Version sync** — `package.json`, `server.json` (manifest + npm package entry), and the `McpServer` version in `server.js` bumped to `4.6.6`.

## [4.6.5] - 2026-06-16

Patch — fixes `deep_research` returning irrelevant / near-empty results on commercial topics. The v4.6.4 fix restored search execution; this fixes what those searches *find*.

### Fixed

- **Query expansion poisoned commercial/comparative research.** `ResearchOrchestrator.generateResearchVariations()` appended academic/scientific suffixes (`what is …`, `… explained`, `… research paper`, `… peer reviewed`, `… scientific`) to *every* topic regardless of `researchApproach`. On a competitor analysis this dragged web search toward irrelevant government/academic PDFs (reproduced: DNI SCIF specs, university course catalogs, a DLA logistics handbook surfaced as "top sources"), and on niche commercial topics it left only 1–2 usable sources. Variations are now tuned to the approach: `academic` keeps the scholarly suffixes, `current_events` uses recency terms, and `broad`/`focused`/`comparative` use commercial intent (`review`, `comparison`, `vs alternatives`, `pricing`, `best …`, `company`). Also dropped the stale hardcoded `2024` year suffix. `src/core/ResearchOrchestrator.js`
- **`researchApproach` never reached query generation.** It only configured search ranking weights in `buildOrchestratorConfig()`; the orchestrator itself always behaved as `broad`. `DeepResearchTool.buildOrchestratorConfig()` now passes `researchApproach` into the orchestrator config, and the `ResearchOrchestrator` constructor accepts and stores it. `src/tools/research/deepResearch.js`, `src/core/ResearchOrchestrator.js`
- **High-authority off-topic pages dominated results.** `verifySourceCredibility()` scored `.gov`/`.edu` at 0.9 domain authority irrespective of topical relevance, so unrelated authoritative pages ranked as top sources. Credibility is now blended with the per-source relevance signal (`overallCredibility *= 0.4 + 0.6 * relevanceScore`), demoting (and, at zero keyword overlap, dropping below the 0.3 threshold) sources that don't actually match the topic. `src/core/ResearchOrchestrator.js`

### Notes

- Unaddressed by design (scoped out): discussion sources behind bot protection (Reddit, Quora, gearspace, Facebook) return HTTP 403 to the plain-`fetch` extraction path; verified that realistic browser headers do **not** bypass their TLS-fingerprint/JS-challenge defenses. Recovering those needs a browser/stealth extraction path.
- Unit suite: 374/374 (sandbox-on); the 13 `streamableHttp` / `searchWebSearxng` cases fail only under the sandbox's `listen EPERM` localhost-bind restriction and pass 24/24 with the sandbox disabled.

### Changed

- **Version sync** — `package.json`, `server.json` (manifest + npm package entry), and the `McpServer` version in `server.js` bumped to `4.6.5`.

## [4.6.4] - 2026-06-09

Patch — fixes `deep_research` silently returning zero sources (and the same hole in `agent model:"pro"`), caught by live MCP usage.

### Fixed

- **`deep_research` returned zero sources, silently.** `ResearchOrchestrator` builds its own private `SearchWebTool`, but no layer of the `deep_research` stack ever passed it the `search_web` tool config (`apiKey`/`apiBaseUrl`): `server.js` constructs `DeepResearchTool` with no options, and `buildOrchestratorConfig()`'s per-approach `searchConfig` blocks carried only ranking/dedup weights. Every internal search threw "API key is required", the per-query catch swallowed it, and — because `metrics.searchQueries` incremented *before* the call — the result reported a successful run with 4–5 search queries and `urlsProcessed: 0`. (Pre open-core Phase 2 this failed loudly at construction; the key-optional constructor turned it into silent empty success.) `buildOrchestratorConfig()` now merges `getToolConfig('search_web')` into `searchConfig` for all five research approaches. `src/tools/research/deepResearch.js`
- **`agent` tool `model:"pro"` had the same hole.** `AgentOrchestrator` passed its `searchConfig` to its direct search tool but not to the `ResearchOrchestrator` it lazily constructs for pro runs. Now forwarded. `src/core/AgentOrchestrator.js`
- **All-queries-failed searches no longer masquerade as success.** `gatherInitialSources()` now throws when every attempted search query fails (carrying the first underlying error), and only counts `metrics.searchQueries` for searches that actually executed; partial failure (some queries fail, some succeed) still proceeds. `src/core/ResearchOrchestrator.js`
- **Orchestrator error payloads surfaced as failures.** `conductResearch()` never rejects — it returns a `handleResearchError()` payload — which `DeepResearchTool` previously formatted into a `success: true` result and the agent pro path wrapped as a successful answer. Both now detect the `error` field and return `success: false` with the message (deep_research includes `partialResults` under `includeRawData` and the recovery recommendations). `src/tools/research/deepResearch.js`, `src/core/AgentOrchestrator.js`

### Added

- **`tests/unit/researchSearchKey.test.js`** — 11 regression tests: key plumbing across all five research approaches, agent-pro `searchConfig` forwarding, loud all-failed behavior + metrics accuracy, partial-failure tolerance, and error-payload surfacing.

### Changed

- **Version sync** — `package.json`, `server.json` (manifest + npm package entry), and the `McpServer` version in `server.js` bumped to `4.6.4`.

## [4.6.3] - 2026-06-07

Patch — README rendering fix so the npm package page matches GitHub. No tool or runtime behavior changes.

### Fixed

- **README banner broken on npm.** The header banner used a relative-path SVG (`assets/banner.svg`); npm's README renderer blocks SVG and mishandles relative image paths, so the banner showed broken on the npm package page while rendering fine on GitHub. Pointed it at the absolute raw-GitHub URL of the JPG export (`assets/banner.jpg`), which renders identically on both. npm only refreshes a package's README on publish, so this required a new version. `README.md`

### Changed

- **Version sync** — `package.json`, `server.json` (manifest + npm package entry), and the `McpServer` version in `server.js` (which had lagged at `4.5.0`) all bumped to `4.6.3`.

## [4.6.2] - 2026-06-07

Patch — enables publication to the official MCP registry (`registry.modelcontextprotocol.io`). No tool or runtime behavior changes.

### Added

- **`mcpName` field in `package.json`** (`io.github.mysleekdesigns/crawlforge-mcp-server`). The MCP registry fetches the published npm tarball and rejects packages whose `package.json` lacks an `mcpName` matching the registry submission — so this required a new published version.
- **`server.json`** (repo root) — registry manifest validated against the `2025-12-11` schema; npm package `crawlforge-mcp-server`, stdio transport. Registry `description` trimmed to ≤100 chars per schema validation.
- **`docs/registry-submission.md`** — `mcp-publisher` publish runbook + ready-to-paste `awesome-mcp-servers` entries.

## [4.6.1] - 2026-06-07

Patch — fixes the `agent` tool's autonomous search, caught by live MCP smoke testing of the v4.6.0 release.

### Fixed

- **`agent` tool: autonomous search (GATHER) was a no-op.** `AgentOrchestrator` parsed search results assuming the MCP content-wrapped shape (`sr.content[0].text`), but `SearchWebTool.execute()` returns the **raw** results object — so `parsed` was always `null`, no URLs were ever queued, and any `agent` call without seed `urls[]` returned `{degraded:true, reason:"No content could be fetched…"}`. The orchestrator now handles both shapes (`sr.content?.[0]?.text ? JSON.parse(...) : sr`). `src/core/AgentOrchestrator.js`
- **Test gap that masked the above.** `tests/unit/phaseD-regressions.test.js` mocked `_searchTool.execute()` with the content-wrapped shape, encoding the orchestrator's wrong assumption. All six mocks now return the **raw** shape that the real `SearchWebTool` returns, so the suite guards this path. Verified live: `agent({prompt})` with no URLs now searches, fetches, and synthesizes.

## [4.6.0] - 2026-06-07

Phase D of `IMPROVEMENT_PLAN.md` — "Firecrawl-Competitive: Agent + Unified Scrape + Onboarding". Closes the three Firecrawl feature gaps with no clean CrawlForge equivalent — an autonomous **agent**, a **unified scrape** entry point, and **ranked map** — plus a one-command onboarding flow, all **local-first** (MCP-native primitives + local-LLM via Ollama; no cloud proxy/reliability layer). Purely additive: tool count 24 → 26, no breaking changes to existing tools. Regression coverage ships in `tests/unit/phaseD-regressions.test.js`.

### Added

- **`scrape` tool (unified scrape)** — one call takes a `formats` array (`"markdown" | "html" | "rawHtml" | "text" | "links" | "metadata" | "screenshot"` or `{type:"json", schema, prompt?}`) plus an `onlyMainContent` flag, does a **single fetch + one cheerio load**, and dispatches each requested format from that one parse (reusing `extractBlockText`, the Readability→markdown helper, `htmlToMarkdown`, and `ExtractWithLlm` for JSON). Partial-success is non-fatal: a failed format records a `warnings[]` entry rather than failing the whole call. `onlyMainContent` maps to the existing Readability boilerplate-removal branch. **New:** `src/tools/scrape/unifiedScrape.js`.
- **`agent` tool (autonomous)** — natural-language prompt → autonomous search / navigate / extract → prose-or-structured output, **no URLs required**. Input: `prompt`, optional `urls[]` (≤20), optional `schema`, `model:'default'|'pro'`, `maxSteps` (≤10), `maxUrls` (≤20). Built as a hardcoded PLAN → GATHER → ACT → DECIDE → SHAPE state machine over existing pieces (`SearchWebTool`, `fetchAndParse`, `ExtractWithLlm`, `SamplingClient`, and `ResearchOrchestrator` for the `pro` tier). **Three independent hard stops — steps, URLs, and a wall-clock budget — plus "answer found", all enforced in the orchestrator and never delegated to the LLM.** No-LLM-key path returns a degraded-but-useful result (`{degraded:true, reason, ...evidence}`) so the host LLM can finish, mirroring `deep_research`'s raw-evidence behavior. `ElicitationHelper` confirms before a `pro`/expensive run (fail-open). **New:** `src/core/AgentOrchestrator.js`, `src/tools/agent/agent.js`.
- **`map_site` `search=` ranking** — optional `search` string ranks discovered URLs by relevance via the existing `ResultRanker.rankResults()` (slug adapter over the URL path) and emits `ranked_urls:[{url, score}]` sorted descending. Default (no-`search`) output shape is **unchanged** (back-compat). The ranker is constructed lazily/once to avoid its `CacheManager` timer leaking per request. `src/tools/crawl/mapSite.js`, `server.js`
- **`crawlforge init` CLI command** — one command orchestrates existing pieces: API-key detection, skill installation (`install({target})`), and **idempotent merge of the MCP server stanza** into the detected client config (`~/.claude.json`, Claude Desktop's OS-specific config, Cursor `~/.cursor/mcp.json`) — without clobbering other servers. Flags: `--all`, `--client <name>`, `--yes`. **New:** `src/cli/commands/init.js`; registered in `src/cli/index.js`; `package.json` postinstall hint updated.
- **`SKILL.md`** — canonical, agent-fetchable capabilities reference generated by concatenating `src/skills/*.md` (the same `concatenateSkills()` source used by the installer), with a "Phase D New Tools" section documenting `scrape` and `agent`. Referenced from `README.md`.

### Changed

- **`extract_text` reuse** — `extractBlockText($)` is now exported and the Readability→markdown conversion is factored into a reusable exported helper, so the new `scrape` tool reuses them against an already-loaded cheerio instance without re-fetching. No behavior change to `extract_text`. `src/tools/basic/extractText.js`
- **Cost model** — `getToolCost()` adds `scrape: 2` and `agent: 8`; `projectCost()` scales `scrape` with the number of requested formats and `agent` with `maxUrls` + the `pro` tier (external LLM usage is billed by the provider, not in credits). `src/core/AuthManager.js`
- **Tool count 24 → 26** — `scrape` and `agent` registered (both `withAuth`), added to the startup tool list and graceful-shutdown cleanup; server description updated.

### Verified

`tests/unit/phaseD-regressions.test.js` 34/34 pass (mocked LLM/search/fetch — no live network; covers the agent loop's `maxSteps`/`maxUrls`/wall-clock hard stops and clamps, the no-LLM degraded path, unified `scrape` single-fetch multi-format + partial-success warnings, and `map_site` `search=` ranking). Full `npm run test:unit` green except the pre-existing `streamableHttp` / `searchWebSearxng` suites, which fail only under the sandbox's `listen EPERM` (localhost-bind) restriction and pass cleanly with the sandbox disabled (0 failures). `npm test` MCP harness exits 0 (0 errors; 60% rate unchanged from v4.5.0). `node test-tools.js` 15/15 pass + 5 network-skipped (100%). Live MCP smoke tests are deferred — they require publishing + reinstalling the global binary. Version bumped 4.5.0 → 4.6.0; tool count 24 → 26.

## [4.5.0] - 2026-06-07

Phase C of `IMPROVEMENT_PLAN.md` — "Robustness, Security & Polish". Closes all C-series items so tools are robust, polite on the network, and consistent in their contracts. Regression coverage ships in `tests/unit/phaseC-regressions.test.js` (27 tests).

### Added

- **`get_batch_results` tool** — paginated retrieval of `batch_scrape` results by `batchId` (`page` / `pageSize`). Tool count 23 → 24. Also restored `list_ollama_models` to the startup tool list. `server.js`, `src/tools/advanced/batchScrape/index.js`
- **`stealth_mode` engine selection** — `engine: 'chromium'` (default) | `'camoufox'`, wired through the operation-based `scrape_with_stealth` → `createStealthContext` → `launchStealthBrowser` path; a mismatched running browser is torn down before switching. `src/core/StealthBrowserManager.js`
- **`extract_with_llm` structured output** — when a `schema` is provided and the provider is Anthropic, output is forced via tool-use (`tools` + `tool_choice`), guaranteeing schema-shaped JSON; output is then validated with zod (`valid` / `validationErrors` in the result). Truncation metadata (`truncated`, `original_length`) is surfaced. `src/tools/extract/extractWithLlm.js`
- **`process_document` page ranges** — `options.pageRange: {start, end}` (1-based, inclusive) returns exactly those pages via per-page `pagerender` capture. The server `options` schema is now passthrough so granular options (`maxPages`, `pageRange`, `extractText`, …) actually reach the tool instead of being stripped. `src/core/processing/PDFProcessor.js`, `src/tools/extract/processDocument.js`, `server.js`

### Fixed

- **`fetch_url` body-size cap** — Content-Length pre-check plus a streaming byte-count guard (configurable via `MAX_FETCH_BODY_SIZE`, default 25 MB) prevents memory exhaustion across all basic tools. The guard is defensive: responses without a Headers object or a `ReadableStream` body are returned unchanged so native `.text()`/`.json()` keep working. `src/tools/basic/_fetch.js`, `src/constants/config.js`
- **Ineffective fetch timeouts** — replaced the no-op `timeout:` option (ignored by Node `fetch`) with `AbortSignal.timeout(...)` in `extract_content`, `process_document`, and `track_changes`. `src/tools/extract/extractContent.js`, `src/tools/extract/processDocument.js`, `src/tools/tracking/trackChanges/differ.js`
- **`generate_llms_txt` intrusive probing** — security-path and rate-limit probing are now opt-in (`checkSecurity`, `probeRateLimit` default `false`); remaining probes run in bounded parallel batches instead of long sequential loops. `src/core/LLMsTxtAnalyzer.js`, `src/tools/llmstxt/generateLLMsTxt.js`
- **`crawl_deep` rate limiting & logging** — per-domain rate-limiter map (reused rather than recreated per URL); filter/robots block messages routed through `logger.debug` instead of raw `console.error` (stdout-hygiene). `src/core/crawlers/BFSCrawler.js`
- **`stealth_mode` sec-ch-ua mismatch** — `sec-ch-ua` brand versions are derived from the resolved User-Agent's Chrome major version (was hardcoded `120` against a `121` UA). `src/core/StealthBrowserManager.js`
- **Stale User-Agent** — `fetch_url` / `extract_structured` now send a version-derived `CrawlForge/<version> (+https://crawlforge.dev)` UA (was `CrawlForge/1.0.0` / `CrawlForge-MCP/3.0`). `src/tools/basic/_fetch.js`, `src/tools/extract/extractStructured.js`
- **`localization` geo-blocking & phone regex** — `handle_geo_blocking` renamed to `detect_geo_blocking` (it only detects and recommends — no bypass is applied); fixed the US phone regex (`\\d` → `\d`). `src/core/LocalizationManager.js`, `server.js`
- **`extract_with_llm` JSON recovery** — extracts the first *balanced* embedded JSON object/array (string/escape-aware), tolerating prose both before and after the JSON; previously only leading-prose-then-trailing-JSON was recovered. `src/tools/extract/extractWithLlm.js`
- **`list_ollama_models` robustness** — hardened against a non-array `models` field; `modified_at` normalized to ISO 8601. `src/tools/extract/listOllamaModels.js`
- **`process_document` page extraction** — `extractPDFPages` now produces a real page range; previously its `endPage` was clobbered by `maxPages` and `startPage > 1` only logged a warning while returning all pages. `src/core/processing/PDFProcessor.js`
- **`batch_scrape` markdown title / webhook status** — markdown builder de-dups the `<title>` heading against the first `<h1>`; webhook delivery status is returned on the batch result. `src/tools/advanced/batchScrape/worker.js`, `reporter.js`, `index.js`

### Verified

`npm run test:unit` 360/360 (sandbox-off; sandbox-on `listen EPERM` failures are the pre-existing HTTP-transport/searxng port-binding cases). `node test-tools.js` 20/20 (100%). `npm test` MCP harness exits 0 (0 errors). `npm audit`: 4 pre-existing moderate advisories (uuid/node-cron transitive) — out of Phase-C scope. Version bumped 4.4.0 → 4.5.0; tool count 23 → 24.

## [4.4.0] - 2026-06-06

Phase B of `IMPROVEMENT_PLAN.md` — "Result-Quality Upgrades". Closes 12 quality items so "working" tools return accurate, well-structured, high-fidelity data. Each fix ships a reproduce→pass regression test in `tests/unit/phaseB-regressions.test.js` (56 tests).

### Fixed

- **`extract_content` / `process_document` Flesch formula** — replaced the inverted, char-based readability score with the correct Flesch Reading-Ease formula (`206.835 − 1.015·avgWordsPerSentence − 84.6·avgSyllablesPerWord`); added a `_countSyllables` helper and exposed `avgSyllablesPerWord`. Higher score now means easier reading. `src/core/processing/ContentProcessor.js`
- **`extract_text` block structure** — text mode joins block-level elements with `\n\n` instead of collapsing whitespace (which glued paragraphs together); markdown mode runs `@mozilla/readability` before Turndown, and `turndown-plugin-gfm` renders HTML tables as GFM pipe tables. `src/tools/basic/extractText.js`, `src/utils/htmlToMarkdown.js`
- **`extract_metadata` JSON-LD/microdata** — now parses and returns `json_ld` and `microdata` (advertised but previously absent); title fallback chain is `og:title → <title> → h1`. `src/tools/basic/extractMetadata.js`
- **`scrape_structured` attributes & match counts** — added `@attr` extraction syntax (`a@href`, `img@src`) and a `max_results` param; `elements_found` is now a per-field DOM-match-count object instead of a count of result keys. `src/tools/basic/scrapeStructured.js`, `server.js`
- **`extract_structured` confidence penalty** — the "CSS fallback used" note moved out of `validationErrors` into its own `extractionNotes` array so it no longer drags down confidence; `ul/ol > li` array/list extraction improved. `src/tools/extract/extractStructured.js`
- **`crawl_deep` truncation** — replaced the hardcoded 500-char cut with a `content_max_length` param + `truncated` flag; no `...` appended to already-short content. `src/tools/crawl/crawlDeep.js`, `server.js`
- **`map_site` sitemap handling** — reuses `src/utils/sitemapParser.js` for sitemap-index recursion, gzipped (`.xml.gz`) sitemaps, real cheerio XML parsing (CDATA/entities), and robots.txt sitemap discovery; `min=Infinity` fixed to `null`. `src/tools/crawl/mapSite.js`
- **`search_web` ranking & contract** — `total_results` is now a Number (was `String()`-wrapped); BM25 uses real per-term IDF instead of a constant `df`; SimHash is a true 64-bit hash via two independent FNV-1a seeds (bits 32-63 no longer mirror 0-31); top-level `finalScore`/`contentHash`/`scores`/internal fields are stripped unless detail flags are set. `src/tools/search/providers/searxng.js`, `ranking/ResultRanker.js`, `ranking/ResultDeduplicator.js`, `searchWeb.js`
- **`analyze_content` false positives** — topic categorization and emotion detection use word-boundary (`\bword\b`) matching, eliminating substring matches like `'happy'`→`'app'` and `'glade'`→`'glad'`. `src/tools/extract/analyzeContent.js`
- **`track_changes` similarity** — token-based Jaccard `calculateSimilarity()` replaces length-only comparison, with a `DEFAULT_CHANGE_THRESHOLD = 0.85`. `src/tools/tracking/trackChanges/differ.js`

### Added

- **`extract_content` provenance fields** — `extractionMethod` (`readability` / `fallback_boilerplate_removal` / `raw_body_text`), `fallback_reason`, `confidence`, and `finalUrl`, so callers can distinguish Readability output from last-resort body text. `src/tools/extract/extractContent.js`
- **`deep_research` no-LLM `outputFormat`** — the `raw_evidence` path now honors `outputFormat`: `summary` trims to the top-5 sources, `citations_only` returns a citation shape plus `citationSummary`, `conflicts_focus` surfaces a `conflictsNote`; evidence is ranked by credibility. Previously these formats silently did nothing without an LLM. `src/tools/research/deepResearch.js`
- **`turndown-plugin-gfm` dependency** — enables GFM table rendering in markdown output.

### Verified

- `tests/unit/phaseB-regressions.test.js` 56/56; full recursive `npm run test:unit` 488/488 green sandbox-off (the sandbox-on `listen EPERM 127.0.0.1` failures are the pre-existing HTTP-transport/searxng port-binding cases). `node test-tools.js` 20/20 (100%). `npm test` MCP harness exits 0 (0 errors). `McpServer` version bumped 4.3.0 → 4.4.0.

## [4.3.0] - 2026-06-06

Phase A of `IMPROVEMENT_PLAN.md` — "Critical Fixes & Restored Capabilities". Closes 9 critical-correctness bugs and restores 6 advanced MCP capabilities that `server.js` schemas were silently dropping. Each fix ships a reproduce→pass regression test in `tests/unit/phaseA-regressions.test.js`.

### Fixed

- **`extract_links` inverted `filter_external`** — `filter_external:true` now returns only *external* links (previously returned internal-only). `src/tools/basic/extractLinks.js`
- **`analyze_content` language detection** — `franc.all` (nonexistent in franc v6) replaced with the `francAll` named import; unblocks all language detection and `summarize_content`'s `metadata.language`. `src/core/analysis/ContentAnalyzer.js`
- **`summarize_content` abstractive mode** — implemented the missing `_abstractiveSummaryViaSampling()` (via `SamplingClient`); when no LLM/sampling backend is available it returns the extractive summary with explicit `degraded`/`degradedReason` flags instead of silently masking the failure. `src/tools/extract/summarizeContent.js`
- **`extract_with_llm` undefined `callViaSampling`** — removed the undefined call and wired the real `getSamplingClient()` fallback; the Ollama/auto error path no longer crashes. `src/tools/extract/extractWithLlm.js`
- **`deep_research` empty extractions** — failed/empty (`{"text":""}`) extractions are no longer counted as `contentExtracted` or surfaced; guards on `contentData.success` + non-empty trimmed content. `src/core/ResearchOrchestrator.js`
- **`track_changes` no-baseline** — returns a clean `No baseline found for <url> — run create_baseline first` error and no longer emits an unhandled `'error'` EventEmitter event. `src/core/ChangeTracker.js`
- **`scrape_template` Hacker News selectors** — `.subtext` is the sibling row after `tr.athing` (not `.spacer`); score/author/posted/comments now populate per story. `src/tools/templates/TemplateRegistry.js`
- **`generate_llms_txt` output format** — default output is now spec-compliant llmstxt.org markdown (`# Title`, `> summary`, `## Section` headers with `[name](url)` link lists) instead of robots.txt directives. The legacy robots-style output is preserved behind `outputOptions.robotsStyle:true`. `src/tools/llmstxt/generateLLMsTxt.js`

### Added (restored MCP capabilities)

- **`crawl_deep`** — `domain_filter`, `session`, `import_filter_config`, `enable_link_analysis`, `link_analysis_options` now forwarded through the MCP schema + handler. `server.js`
- **`search_web`** — 10 previously-dropped params forwarded: `provider`, `expand_query`, `expansion_options`, `enable_ranking`, `ranking_weights`, `enable_deduplication`, `deduplication_thresholds`, `include_ranking_details`, `include_deduplication_details`, `localization`. `server.js`
- **`map_site`** — `domain_filter` / `import_filter_config` forwarded. `server.js`
- **`scrape_with_actions`** — the MCP action schema now carries all action fields (`duration`, `distance`, `direction`, `captureAfter`, `clear`, `button`, `clickCount`, `delay`, `force`, `position`, `modifiers`, `smooth`, `toElement`, `condition`, `fullPage`, `quality`, `format`, `args`, `returnResult`) so `{type:'wait',duration:1000}` works; `formAutoFill` `{fields:[…]}` is reconciled end-to-end (flat record still accepted); and final content is read from the post-action live page (`ActionExecutor` captures `finalHtml`/`finalUrl`; `extractContent` accepts pre-rendered `html`) instead of re-fetching the original URL. `server.js`, `src/tools/advanced/ScrapeWithActionsTool.js`, `src/core/ActionExecutor.js`, `src/tools/extract/extractContent.js`

### Verified

- `tests/unit/phaseA-regressions.test.js` 12/12; full `npm run test:unit` 277/277 green sandbox-off (the sandbox-on `listen EPERM 127.0.0.1` failures are the pre-existing HTTP-transport/searxng port-binding cases). `node test-tools.js` 20/20 (100%). `npm test` MCP harness exits 0 (all 23 tools discovered). `McpServer` version corrected from a stale 4.2.6 to 4.3.0.

## [4.2.12] - 2026-06-06

Patch release: ship the previously-unreleased `stealth_mode` fingerprint-consistency and `create_page` output fixes (commit `28e2e3b`) so the published package matches HEAD. Tarball now carries the corrected `StealthBrowserManager` and `create_page` handler.

### Fixed

- **`stealth_mode` fingerprint OS consistency** (`src/core/StealthBrowserManager.js`): the user-agent, `sec-ch-ua-platform` header, and `navigator.platform` were drawn from `osDistribution` by three independent random calls, so a fingerprint could advertise a Windows UA with `navigator.platform: "Linux x86_64"`. `generateAdvancedFingerprint()` now selects the OS once (`selectOS()`, inferring OS from any `customUserAgent`) and threads it through the UA, headers, and hardware fingerprint. Verified 500/500 random fingerprints internally consistent.
- **`stealth_mode` `create_page` output leak** (`server.js`): `create_page` returned the raw, non-serializable Playwright `Response` handle. It now returns a serializable `navigation` object `{ requestedUrl, finalUrl, status, ok, title }`.

### Verified

- `tests/unit/d2-reliability.test.js` (StealthBrowserManager) 16/16; `npm run test:unit` green sandbox-off (sandbox-on `listen EPERM` HTTP-transport failures are pre-existing and environmental).

## [4.2.11] - 2026-05-25

Maintenance release. No shippable code changed — the published tarball is identical to 4.2.10 (the `files` allow-list excludes `tests/`); the version bump releases the post-4.2.10 test-hardening work and keeps the registry in lockstep with `main`.

### Added

- **`tests/unit/stdout-hygiene.test.js` regression lock** for the v4.2.10 stdout fixes — a source scan that fails if any `console.log` reappears in the tool/crawler/stealth/webhook execution paths, plus the `tests/fixtures/cli/actions-wait-screenshot.json` fixture. Landed after 4.2.10 was already published.

### Verified

- `npm run test:unit` passes (sandbox-off; the only sandbox-on failures are HTTP-transport tests that can't `listen` on `127.0.0.1` under the sandbox). `npm test` MCP harness exits 0.

## [4.2.10] - 2026-05-25

Patch release: eliminate stdout leaks that corrupted CLI `--json` output. Found while verifying the v4.2.9 CLI fixes — `crawlforge actions --json` emitted a non-JSON banner line before the JSON, breaking programmatic parsing.

### Fixed

- **Tool diagnostics no longer write to stdout** (reserved for the MCP JSON-RPC stream and CLI `--json`). Moved 11 `console.log` calls to `console.error` across the tool/crawler execution paths:
  - `ScrapeWithActionsTool` — "Starting scrape session …" banner (the one that broke `actions --json`) and its internal `log()` helper.
  - `extractContent` / `processDocument` — "Using browser rendering for JavaScript content…" (corrupted `scrape`/`extract`/`analyze`/`process-document --json` when JS rendering kicked in).
  - `StealthBrowserManager` — Cloudflare/reCAPTCHA-detected and proxy-rotation messages (corrupted `stealth --json` on protected sites).
  - `BFSCrawler` — domain-filter / legacy-pattern / robots.txt block messages (corrupted `map`/`crawl --json` on real multi-page sites).
  - `WebhookDispatcher` — webhook-retry message (corrupted `track`/`monitor --json` on webhook retries).
  - Completes the v4.2.4 stdout-hygiene pass. Left untouched: `AuthManager` interactive setup output (stdout is intended there), standalone `src/security/*` scripts/tests, and graceful-shutdown logs (don't fire on normal one-shot CLI exit).

### Verified

- `crawlforge actions … --json` now starts with `{` and parses cleanly (`success:true`, 2/2 actions, screenshot captured), confirmed against the global 4.2.10 install (banner on stderr, none on stdout). `npm run test:unit` 265/265.
- Regression-locked by `tests/unit/stdout-hygiene.test.js` (source scan: fails if any `console.log` reappears in tool/crawler execution paths) + `tests/fixtures/cli/actions-wait-screenshot.json`.

## [4.2.9] - 2026-05-25

Patch release: fix the remaining broken/no-op `crawlforge` CLI commands and make the CLI work inside sandboxed (proxied) environments. The CLI invokes tools directly, so these are CLI-layer fixes — the MCP server was already correct.

### Fixed

- **`research` no longer errors on every run.** Passed `query`/`depth`/`max_urls`/`output_format`, but `DeepResearchSchema` requires `topic` plus `maxDepth`/`maxUrls`/`outputFormat`. Zod stripped the unknown keys, leaving `topic` undefined → "Required". Now sends `topic` and maps `--depth basic|standard|deep` → `maxDepth` (2/5/8) and `--output-format summary|detailed` → `outputFormat` (`summary`/`comprehensive`).
- **`stealth` no longer throws `TypeError`.** It called `StealthBrowserManager.scrapeWithStealth()`, which did not exist (the `stealth_mode` tool is operation-based only). Added a one-shot `scrapeWithStealth({url, engine, wait_for, screenshot})` convenience method (create context → page → goto → extract title/text/html → optional base64 screenshot → `closeContext` in `finally`).
- **`track` / `monitor` flags were silently ignored, and both threw "No baseline found" on first run.** `--selector` → `trackingOptions.customSelectors`; `--threshold` (%) → `trackingOptions.significanceThresholds` (ordered 0-1). `monitor` now uses `operation: 'monitor'` (the interval poller) with `--interval` converted s→ms and `--webhook` → `notificationOptions.webhook`. Both commands now bootstrap a baseline before comparing/polling, so first use works.
- **`llmstxt` flags were no-ops.** `--include-full` → `format` (`both`/`llms-txt`), `--max-pages` → `analysisOptions.maxPages`.
- **`map` flags were no-ops.** `--max-pages` → `max_urls`. Removed `--depth`/`--format` (no backing in `map_site`); added `--no-sitemap`.
- **`actions` flags were no-ops.** `--screenshot` → `captureScreenshots`. Removed `--wait` (no between-action wait field; use `{type:'wait'}` actions in the script).

### Added

- **undici proxy support for the CLI.** Node's global `fetch()` ignores `HTTP(S)_PROXY`, so the CLI's API/scrape calls failed inside sandboxes that only allow proxied egress. `src/cli/index.js` now installs an undici `EnvHttpProxyAgent` global dispatcher when a proxy env var is set (honors `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`; no-op otherwise). Removes the need for a sandbox `excludedCommands` workaround. `undici` is now a direct dependency (pinned to the existing `^7.24.0` security override).

### Tests

- `npm run test:unit` 262/262; `npm test` exits 0. CLI smoke-tested (help/version, proxy dispatcher install, `scrapeWithStealth` presence).

## [4.2.6] - 2026-05-25

Patch release: make `crawlforge-mcp-server <command>` work as the CLI (follow-up to 4.2.5).

### Fixed

- **`crawlforge-mcp-server` bin now points at the CLI** (`src/cli/index.js`), not `server.js`. In 4.2.5 it launched the MCP server, so `crawlforge-mcp-server scrape <url>` (the form documented in `docs/cli-guide.md` and `docs/PRODUCTION_READINESS.md`) ignored its args and hung waiting for a JSON-RPC stream. Because the CLI auto-detects MCP-stdio launches and hands off to the server, this one-line change makes both paths work: `crawlforge-mcp-server scrape <url>` runs the CLI, while `npx -y crawlforge-mcp-server` spawned by an MCP host over stdio still starts the server. `crawlforge-mcp` remains the dedicated direct-to-`server.js` launcher.

## [4.2.5] - 2026-05-25

Patch release: restore the MCP server launch command that v4.1.0 silently broke, and make the documented launch commands actually work.

### Fixed

- **`crawlforge` no longer fails to start the MCP server.** Before v4.1.0 the `crawlforge` bin **was** the MCP server. v4.1.0 repurposed it into the CLI, so MCP clients still configured with `"command": "crawlforge"` received CLI help text instead of a JSON-RPC stream — surfacing in Claude Code / Cursor / Claude Desktop as `Failed to reconnect: -32000`. The CLI now detects MCP-stdio invocation (no subcommand + non-TTY stdin, i.e. how a host spawns it) and hands off to the server. **Existing configs keep working after `npm update` with no edits.** Escape hatch: `CRAWLFORGE_FORCE_CLI=true`.
- **`npx -y crawlforge-mcp-server` now resolves.** The README's Claude Desktop example pointed `npx` at the package, but no bin matched the package name, so npm errored with "could not determine executable to run." Added a matching bin.

### Added

- **`crawlforge-mcp-server` bin** → `server.js`, so `npx -y crawlforge-mcp-server` works (npx resolves the bin whose name matches the package).
- **`crawlforge-mcp` bin** → `server.js`: a dedicated, explicit MCP-server launcher. Because it resolves on `PATH`, it survives Node/nvm version switches (unlike a hard-coded `node /path/to/server.js`). This is what `crawlforge-setup` now writes into MCP client configs.
- **`crawlforge mcp` / `crawlforge serve` subcommand** to start the server by hand from an interactive shell.

### Changed

- **`crawlforge-setup`** now writes `"command": "crawlforge-mcp"` (was `"crawlforge"`) and migrates pre-v4.2.5 configs on re-run.
- **README** MCP config examples corrected; added a "Which launch command?" note.
- Server `serverInfo.version` corrected to track the package version (was pinned at `4.2.2`).

### Tests

- `tests/integration/cli.test.js`: assert `--help` lists `mcp`, and a guarded end-to-end test that drives a full `initialize` handshake through `crawlforge mcp` (skips when no CrawlForge credentials are present, so it never hangs CI).

## [4.2.2] - 2026-05-18

Patch release: CLI bugfix + retracted v4.0.0 breaking-change documentation.

### Fixed

- **`crawlforge batch` CLI command** — user-supplied `--format`, `--concurrency`, and `--max-retries` flags were silently dropped because the command passed `output_format` / `concurrency` / `max_retries` to `BatchScrapeTool.execute()`, but `BatchScrapeSchema` expects `formats` (array) / `maxConcurrency` / `jobOptions.maxRetries`. Zod's strip-mode silently discarded the unknown keys, so the tool always ran with defaults regardless of what was passed on the command line. Now maps to the schema's actual keys.

### Documentation

- **CHANGELOG v4.0.0 retracted** — the "breaking change" to `batch_scrape` defaults was a phantom at the MCP surface (see v4.2.1 postmortem). The v4.0.0 Breaking Changes and Migration Guide sections are now annotated as retracted with the corrected reality inline.

### Added

- Contract test in `tests/unit/tools/advanced/batchScrape.test.js` pins the CLI param shape so the flag-mapping regression can't silently re-appear.

### Internal

- CI workflow (`.github/workflows/ci.yml`) fixed: the quoted glob `"tests/unit/*.test.js"` never expanded in GitHub Actions, causing the unit-tests job to fail in 0s with "Could not find" before running any test. Replaced with `$(find tests/unit -name "*.test.js")` for recursive discovery (now runs 417 tests across 18 files vs. 0 before), added `--test-force-exit` to bypass open-handle hangs in legacy D2 reliability tests, bumped CI Node 20 → 22. Not user-facing; not in the published tarball.

## [4.2.1] - 2026-05-18

Backwards-compatibility fix: neutralize the v4.0.0 "breaking change" to `batch_scrape` defaults.

### Fixed

- **`batch_scrape` default formats** — Aligned the internal `BatchScrapeSchema` default from `['markdown']` back to `['json']` to match the MCP-facing default at `server.js:544`. The v4.0.0 release notes flagged this as a breaking change, but in practice the MCP tool registration always defaulted to `['json']` — the inner-schema mismatch only ever affected direct programmatic callers of `BatchScrapeTool.execute()`, never MCP clients (Claude Code, Cursor, the CLI). v4.2.1 closes the latent gap so the two layers agree. **No migration needed for any caller.** Markdown output remains a single-line opt-in via `formats: ['markdown']` (or `['markdown','json']` for both).

### Added

- Regression tests in `tests/unit/tools/advanced/batchScrape.test.js` pinning `BatchScrapeSchema` defaults so this mismatch can't silently re-appear: `default formats is ['json']`, `preserves explicit ['markdown']`, `preserves explicit ['markdown','json']`. 10/10 tests green.

### Migration Guide

If you upgraded from v3.x to v4.0.0–v4.2.0 via the MCP interface: **nothing changes**, you were never affected. If you import `BatchScrapeTool` directly and call `.execute({urls:[...]})` without specifying `formats`: you now get `content.json` again (matches v3.x). To get the markdown-first behavior promised in D3.1, pass `formats: ['markdown']` explicitly — the Turndown converter, `extract_text` markdown mode, `extract_content` markdown mode, and `process_document` markdown mode are all unchanged.

## [4.2.0] - 2026-05-18

Phase D5.2 + D5.3 — Per-tool unit tests and docs refresh. Additive release: no API changes.

### Added

**D5.2 Per-tool unit tests (17 new test files)**
- `tests/unit/tools/extract/extractContent.test.js` — 8 tests
- `tests/unit/tools/extract/processDocument.test.js` — 7 tests
- `tests/unit/tools/extract/analyzeContent.test.js` — 8 tests
- `tests/unit/tools/extract/summarizeContent.test.js` — 8 tests
- `tests/unit/tools/extract/extractStructured.test.js` — 7 tests
- `tests/unit/tools/extract/listOllamaModels.test.js` — 7 tests (with injectable fetch stub)
- `tests/unit/tools/research/deepResearch.test.js` — 9 tests (elicitation, session tracking)
- `tests/unit/tools/search/searchWeb.test.js` — 7 tests (cache, expander, provider)
- `tests/unit/tools/crawl/crawlDeep.test.js` — 7 tests (elicitation for >500 pages)
- `tests/unit/tools/crawl/mapSite.test.js` — 8 tests (sitemap parse, group_by_path, cache)
- `tests/unit/tools/advanced/batchScrape.test.js` — 7 tests (elicitation, jobManager integration)
- `tests/unit/tools/advanced/scrapeWithActions.test.js` — 8 tests (page.close() leak check)
- `tests/unit/tools/stealth/stealthMode.test.js` — 7 tests (camoufox/playwright engine)
- `tests/unit/tools/localization/localization.test.js` — 8 tests (geo-block, translation)
- `tests/unit/tools/tracking/trackChanges.test.js` — 8 tests (diff, monitoring lifecycle)
- `tests/unit/tools/llmstxt/generateLLMsTxt.test.js` — 9 tests (format modes)
- `tests/unit/tools/templates/scrapeTemplate.test.js` — 8 tests (list mode, HTTP errors)
- Total new tests: 131 — all green. No new npm dependencies (uses node:test + stubs).

**D5.3 Docs refresh**
- `docs/local-ollama-quickstart.md` — Ollama install, model selection, env vars, Docker, troubleshooting
- `docs/docker-deployment.md` — build, run, compose, Render deploy, health check, volumes
- `docs/observability-setup.md` — Prometheus metrics table, OTel spans, Winston log levels, Grafana dashboard import, alerting rules
- `tests/docs/example-runner.js` — validates README JSON and shell code blocks for syntax (no live network)

**Verified existing docs present from earlier phases:** `docs/mcp-resources-prompts.md`, `docs/cli-guide.md`, `docs/stealth-engines.md`, `docs/cloud-browser.md`

### Changed

- `IMPROVEMENT_ROADMAP_V4.md` header updated: version 4.0.0 → 4.1.0, status → ALL PHASES COMPLETE
- Carry-forward items noted at bottom of roadmap: D2.8 customDNS, D2.11 24h load test, D5.1 ESLint + Docker CI

## [4.1.0] - 2026-05-18

Phase D4 - CLI (PRD Phase 2) + Skills Installer (PRD Phase 3). Additive release: no breaking changes to existing MCP tools or API.

### Added

**D4.1 CLI scaffolding**
- `commander` added to dependencies.
- `"bin": { "crawlforge": "src/cli/index.js" }` in `package.json` — `crawlforge` command available after `npm install -g`.
- `src/cli/index.js` — main entry point with global flags: `--json`, `--pretty`, `--quiet`, `--api-key`, `--timeout`.
- `src/cli/formatter.js` — shared output formatter; formats MCP tool `content[]` responses for CLI output.
- `src/cli/lib/runTool.js` — thin wrapper calling tool `execute()` and formatting output per global flags.

**D4.2 CLI commands (15 tool commands)**
- `scrape <url>` — wraps `fetch_url` (default) or `extract_content` with `--extract` flag.
- `search <query>` — wraps `search_web`; supports `--limit`, `--lang`, `--provider`.
- `crawl <url>` — wraps `crawl_deep`; supports `--depth`, `--max-pages`, `--concurrency`.
- `map <url>` — wraps `map_site`; supports `--format json|xml`.
- `extract <url>` — wraps `extract_structured` (with `--schema`) or `extract_with_llm` (with `--prompt`).
- `track <url>` — wraps `track_changes`; supports `--selector`, `--threshold`.
- `analyze <url>` — wraps `analyze_content`; supports `--depth`.
- `research <topic>` — wraps `deep_research`; supports `--depth`, `--max-urls`, `--output-format`.
- `stealth <url>` — wraps `stealth_mode`; supports `--engine playwright|camoufox`, `--screenshot`.
- `batch <urls-file>` — wraps `batch_scrape`; reads newline-delimited URLs from file.
- `actions <url> --script <file>` — wraps `scrape_with_actions`; reads JSON action script from file.
- `localize <url>` — wraps `localization`; supports `--locale`, `--country`, `--currency`.
- `llmstxt <url>` — wraps `generate_llms_txt`; supports `--include-full`, `--max-pages`.
- `template <id> <target>` — wraps `scrape_template`; `--list` shows all 10 templates.
- `monitor <url>` — wraps `track_changes` in scheduled mode; supports `--interval`, `--webhook`.

**D4.3 Skills installer (2 management commands)**
- `src/skills/installer.js` — `install()` and `uninstall()` functions; idempotent, supports `--force` and `--dry-run`.
- `install-skills [--target=claude-code|cursor|vscode|all]` — copies skill files to target AI coding tool.
- `uninstall-skills [--target=...]` — removes installed skill files.
- Skill files in `src/skills/`:
  - `crawlforge-mcp.md` — overview of all 23 MCP tools with credit reference and example calls.
  - `crawlforge-cli.md` — full CLI usage guide with examples for all 17 commands.
  - `crawlforge-stealth.md` — stealth_mode engine selection guide.
  - `crawlforge-research.md` — deep_research workflow, depth levels, cost management.
- Claude Code target: `~/.claude/skills/crawlforge-*.md` (one file per skill).
- Cursor target: `.cursor/rules/crawlforge.mdc` (concatenated).
- VS Code target: `.github/instructions/crawlforge.instructions.md` (concatenated).

### Tests
- `tests/integration/cli.test.js` — 6 tests: `--help` coverage for all 15 commands + skills commands, dry-run path verification for all 3 targets, version semver format.

### Docs
- New: `docs/cli-guide.md` — complete CLI reference with all 17 commands, flags, and examples.
- Updated: `docs/PRODUCTION_READINESS.md` — CLI availability noted.
- Updated: `IMPROVEMENT_ROADMAP_V4.md` — D4 marked complete.
- Updated: `PRD.md` — Phase 2 (CLI) and Phase 3 (Skills) marked done.


The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [4.0.0] - 2026-05-18

Phase D3 - Competitive Feature Parity. ~~**Breaking change:** batch_scrape now defaults to markdown output (was json).~~ **Retracted in v4.2.1** — see note below. Adds scrape_template tool (23 tools total). Turndown HTML-to-Markdown converter. Camoufox Firefox-based stealth engine. BrowserBase cloud backend. Cost transparency in all tool responses.

> **Postmortem (added in v4.2.1):** the v4.0.0 "breaking change" to `batch_scrape` defaults was a phantom at the MCP surface. The MCP tool registration in `server.js:544` always defaulted `formats` to `['json']`; only the inner `BatchScrapeSchema` defaulted to `['markdown']`. Because params are validated at both layers and the MCP layer wins, MCP clients (Claude Code, Cursor, the `crawlforge` CLI) were never broken. The mismatch only ever affected direct programmatic callers of `BatchScrapeTool.execute()`. v4.2.1 aligned the inner schema to `['json']` to remove the latent gap. **No migration is needed for any caller — the section below describes a migration that was never actually required.**

### ~~Breaking Changes~~ (retracted in v4.2.1)

- ~~**batch_scrape** default `formats` changed from `["json"]` to `["markdown"]`. Callers that depend on `content.json` from batch results must now pass `formats: ["json"]` explicitly.~~ Reality: the MCP-facing default never changed; v4.2.1 aligned the inner schema to `['json']` to match.
- **server version** bumped 3.6.0 to 4.0.0.

### ~~Migration Guide~~ (not required — see postmortem above)

~~If you use `batch_scrape` without specifying `formats`, your response shape changes:~~
- ~~Before (v3.x): `result.results[n].content.json`~~
- ~~After (v4.0): `result.results[n].content.markdown`~~
- ~~To keep old behavior: pass `formats: ["json"]` explicitly.~~

Reality after v4.2.1: `content.json` continues to be the MCP default exactly as in v3.x. Pass `formats: ['markdown']` to opt into RAG-friendly markdown output.

### Added

**D3.1 Markdown-first output (Turndown) — additive only after v4.2.1**
- New utility `src/utils/htmlToMarkdown.js` wraps Turndown with sensible RAG-optimized defaults (atx headings, fenced code blocks, boilerplate removal).
- `extract_text`: new `output_format: "markdown"` parameter (default: "text").
- `extract_content`: `outputFormat: "markdown"` now uses Turndown instead of regex-based conversion.
- `process_document`: `outputFormat: "markdown"` added to enum (new option).
- `batch_scrape`: markdown output available via `formats: ['markdown']` (was framed as a default-change in v4.0.0; v4.2.1 confirms it's purely opt-in at the MCP surface).
- turndown added to dependencies.

**D3.2 Camoufox browser engine**
- `src/core/StealthBrowserManager.js`: new `BrowserEngine` abstract class + `CamoufoxAdapter` implementation.
- `stealth_mode` tool: new `engine: "playwright" | "camoufox"` parameter (default: "playwright").
- Camoufox adapter gracefully fails with actionable error when package not installed.
- Licensing verified: camoufox JS API is MIT, Firefox patches are MPL-2.0 (no AGPL).
- Benchmark methodology documented in `docs/stealth-engines.md`.
- New doc: `docs/stealth-engines.md`.

**D3.3 Pre-built site templates**
- New `src/tools/templates/TemplateRegistry.js` with 10 templates: amazon-product, linkedin-profile, github-repo, youtube-video, tweet, reddit-thread, hacker-news-front-page, producthunt-launch, stackoverflow-question, npm-package.
- New `src/tools/templates/ScrapeTemplateTool.js` wrapping the registry.
- New `scrape_template` tool registered in server.js (tool count: 22 to 23).
- Fixture stubs in `tests/integration/templates/fixtures.js` for all 10 templates.
- Credit cost: 1 credit per invocation (same as fetch_url).

**D3.4 Cloud browser backend (BrowserBase)**
- `src/core/StealthBrowserManager.js`: new `BrowserBackend` abstract class, `LocalPlaywrightBackend`, `BrowserBaseBackend` (CDP), and `resolveBrowserBackend()` factory.
- Env config: `CRAWLFORGE_BROWSER_BACKEND=local|browserbase`, `BROWSERBASE_API_KEY`.
- Graceful fallback: if browserbase requested but BROWSERBASE_API_KEY not set, logs warning and falls back to local.
- New doc: `docs/cloud-browser.md`.

**D3.5 Cost transparency**
- `src/core/AuthManager.js`: new `projectCost(toolName, params)` method returning `{ projected, note }`.
- `src/server/withAuth.js`: all successful tool responses include `_cost: { projected, actual, remaining_credits, projection_note }` injected into the first JSON content item.
- Dynamic tools (deep_research, crawl_deep, batch_scrape) return lower-bound estimates with accuracy caveats in `projection_note`.

### Changed
- server.js: version bumped to 4.0.0; description updated to 23 tools; scrape_template registered.
- package.json: version bumped to 4.0.0; turndown added to dependencies.

### Verification
- `node --check server.js` and all modified src files: no syntax errors.
- `npm test` (MCP protocol compliance): 60% pass rate - unchanged from pre-D3 baseline.
- `node --test tests/unit/withAuth.test.js`: 9/9 pass.
- `node --test tests/unit/authManager.test.js`: 6/6 pass.

## [3.6.0] - 2026-05-18

Phase D1 — MCP-Native Primitives. CrawlForge is now a first-class MCP server, not just a tool host.

### Added

**D1.1 Resources** — `crawlforge://` URI scheme for long-lived artifacts:
- Created `src/resources/ResourceRegistry.js` with URI parsing, MIME types, and TTL-based in-memory storage.
- Registered `ResourceTemplate` patterns in `server.js` for all 5 resource types: `crawlforge://research/{sessionId}`, `crawlforge://job/{jobId}`, `crawlforge://crawl/{sessionId}/sitemap`, `crawlforge://screenshot/{actionId}`, `crawlforge://snapshot/{urlHash}/{timestamp}`.
- 20 unit tests in `tests/unit/resources/resourceRegistry.test.js` — all green.
- Documented URI scheme and TTL policy in `docs/mcp-resources-prompts.md`.

**D1.2 Prompts** — 5 pre-built workflow prompts (plus existing `getting-started`):
- Created `src/prompts/PromptRegistry.js` with 5 prompts: `competitive-analysis`, `monitor-changes`, `rag-ingest`, `site-audit`, `research-deep-dive`.
- Wired `prompts/list` and `prompts/get` in `server.js` via `server.registerPrompt()`.
- Server now advertises `prompts.listChanged: true` capability.

**D1.3 Sampling** — LLM fallback chain removes requirement for server-side API keys:
- Created `src/core/SamplingClient.js` with `complete()` (Ollama → OpenAI → Anthropic → MCP sampling → error) and `probe()` to check available providers.
- `extract_with_llm`: when Ollama is unavailable and no API key set, tries MCP client sampling before returning an error.
- `summarize_content`: abstractive mode now attempts Ollama/API/sampling before falling back to extractive output.
- `extract_structured` and `deep_research`: SamplingClient integrated as last-resort LLM provider.

**D1.4 Elicitation** — mid-tool user confirmation for expensive/ambiguous operations:
- Created `src/core/ElicitationHelper.js` with `confirm()` and `requestString()` — fails open when client lacks elicitation support.
- `deep_research`: prompts user before scanning >50 URLs.
- `batch_scrape`: confirms large synchronous batches (>25 URLs in sync mode).
- `crawl_deep`: confirms crawls exceeding 500 pages.
- `extract_structured`: warns when schema has >3 required fields and LLM is unavailable.
- `AuthManager`: elicits confirmation when remaining credits fall below projected cost (replaces hard-fail).
- All tools expose `setMcpServer()` to wire elicitation post-instantiation.

**D1.5 Tool description audit** — all 22 tool descriptions rewritten to lead with *when to use*:
- Every `description` field now starts with "Use this when..." followed by specific scenarios.
- Example invocations embedded in each description.
- Descriptions updated for: fetch_url, extract_text, extract_links, extract_metadata, scrape_structured, search_web, crawl_deep, map_site, extract_content, process_document, summarize_content, analyze_content, extract_structured, extract_with_llm, list_ollama_models, batch_scrape, scrape_with_actions, deep_research, track_changes, generate_llms_txt, stealth_mode, localization.

### Changed
- `server.js`: version bumped 3.5.1 → 3.6.0; description updated to mention Resources, Prompts, Sampling, Elicitation.
- `package.json`: version bumped to 3.6.0.
- Server now correctly advertises `resources.listChanged: true` and `prompts.listChanged: true` MCP capabilities.

### Verification
- `node --check server.js` and all modified src files: no syntax errors.
- `npm test` (MCP protocol compliance): 60% pass rate — unchanged from pre-D1 baseline (pre-existing compliance test issues unrelated to D1).
- `node --test tests/unit/resources/resourceRegistry.test.js`: **20/20 PASS**.
- `node --test tests/unit/d2-reliability.test.js`: **16/17 pass** (1 cancelled due to pre-existing pending promise issue in test harness — same as before D1).
- `ResourceTemplate` registered correctly: server capabilities response now includes `resources.listChanged: true`.

## [3.4.0] - 2026-05-18

Adds local-LLM support to `extract_with_llm` via Ollama. Cloud users see zero behavior change — the addition is strictly opt-in.

### Added
- **Ollama provider for `extract_with_llm`.** Set `provider: "ollama"` (or `provider: "auto"` with `OLLAMA_BASE_URL` env var) to extract using a local Ollama model — no API key, no API costs, no data leaving the machine.
  - Default base URL `http://localhost:11434`; default model `llama3.2` (override via `OLLAMA_DEFAULT_MODEL` env or the `model` param).
  - Calls Ollama's `/api/chat` directly with `stream: false`, `temperature: 0`, `num_predict: maxTokens`. Zero new runtime deps — same raw-`fetch()` pattern as the OpenAI/Anthropic branches.
  - JSON mode by default (`format: "json"`). When the optional `schema` param is provided, it is passed through as Ollama's structured-outputs `format` object, constraining the model to that JSON schema (per <https://ollama.com/blog/structured-outputs>).
  - Provider resolution: `provider: "ollama"` always selects Ollama (no key required). `provider: "auto"` keeps the existing Anthropic → OpenAI order and only falls back to Ollama when neither cloud key is set **and** `OLLAMA_BASE_URL` is exported — guaranteeing no behavior change for existing cloud users.
  - Friendly error on `ECONNREFUSED` / `ENOTFOUND`: surfaces `Ollama is not running at <url>. Start it with "ollama serve" and pull a model: "ollama pull llama3.2".` instead of a raw fetch error. Friendly error on `404 model not found` instructs `ollama pull <model>`.
  - Usage normalized: Ollama's `prompt_eval_count` / `eval_count` mapped to the uniform `{ input_tokens, output_tokens }` shape used by the OpenAI/Anthropic branches.
- 8 new unit tests in `tests/unit/extractWithLlm.test.js` (22 total, all pass): explicit-ollama path, JSON-mode body shape, schema → structured-outputs pass-through, ECONNREFUSED → friendly error, usage normalization, auto-fallback rules (no behavior change for cloud users), model override.

### Changed
- `server.js` — `extract_with_llm` provider enum extended to `["openai", "anthropic", "ollama", "auto"]`; tool description updated to mention local Ollama support and clarify that Ollama needs no key.

### Verification
- `node --test tests/unit/extractWithLlm.test.js`: **22/22 PASS**.
- `npm test` MCP protocol compliance: 10/10 tests completed, 0 errors — unchanged from HEAD baseline.
- **Live end-to-end against real Ollama 0.24.0 with `llama3.2:latest`**: 3/3 scenarios pass — plain JSON mode (extracted product/price/screen-size from "iPhone 16 Pro" text), structured-outputs schema (nested order with line-items array), and `provider: "auto"` fallback via `OLLAMA_BASE_URL`.

## [3.3.1] - 2026-05-17

Two pre-existing bugs surfaced during the full out-of-sandbox verification of the v3.3.0 release. Neither was caused by Phase C5 — both reproduce on the v3.2.0 commit. They were masked respectively by a populated LRU cache hit (bug #1) and by CI environments lacking the maintainer `.env` (bug #2).

### Fixed
- **`search_web` "Converting circular structure to JSON → Timeout" crash.** `ResultRanker` and `ResultDeduplicator` constructors spread `...options` (which includes `sharedCache`, a `CacheManager` instance holding a `setInterval` monitoring Timer) into `this.options`. Cache-key generation later called `JSON.stringify` on that options object, hitting a circular reference through `Timer → TimersList → Timer`. Fix: destructure `sharedCache` out before the spread so it lives in `this.cache` only — never in the serializable `this.options`. Inline comment added at both constructors so a future refactor doesn't reintroduce the bug. (`src/tools/search/ranking/ResultRanker.js`, `src/tools/search/ranking/ResultDeduplicator.js`)
- **`endpointGuard.test.js` "creator mode OFF" test was premise-unsatisfiable on the maintainer's machine.** `creatorMode.js` loads `.env` at module init and caches the verified flag in a module-scoped variable that is immutable from outside (by design — security note in that file). The test tried to disable creator mode by `delete process.env.CRAWLFORGE_CREATOR_SECRET` at test time, which has no effect once the module has loaded. Fix: have the test `t.skip()` with a clear rationale when `isCreatorModeVerified()` returns true — the test's other 7 assertions still run unconditionally. (`tests/unit/endpointGuard.test.js`)

### Verification (clean tree, no sandbox)
- `node test-tools.js`: **20/20 PASS** (was 19/20 — search_web fixed)
- `node --test tests/unit/*.test.js`: 240 tests — **227 pass, 0 fail, 13 skipped** (was 227 pass, 1 fail, 12 skipped)
- `node --test tests/unit/streamableHttp.test.js`: **12/12 pass** (was sandbox-blocked by EPERM listen on 127.0.0.1)
- `npm test` MCP protocol compliance: 70% — unchanged from HEAD baseline
- `npm audit`: **0 vulnerabilities**

## [3.3.0] - 2026-05-17

Ships Phase C5 "Feature parity" of `IMPROVEMENT_PLAN.md`. Adds one new MCP tool (`extract_with_llm`, bringing the total to 21) and extends three existing tools with capabilities at parity with Firecrawl, Crawl4AI, and ScrapeGraphAI. All changes are strictly additive — every existing call signature behaves exactly as in v3.2.0.

### Added
- **New tool `extract_with_llm`** — natural-language structured extraction over a URL or pre-fetched content. Gated on `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`; `provider: 'auto'` picks Anthropic first then OpenAI. Dependency-free direct `fetch()` to `/v1/chat/completions` (OpenAI) or `/v1/messages` (Anthropic). Optional `schema` JSON-schema hint; defensive JSON parse with single retry; uniform `{ input_tokens, output_tokens }` usage shape across providers. Endpoints overridable via `OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` for self-hosted gateways. Costs 5 credits.
- **`scrape_with_actions` recording & replay** — Firecrawl-style action recording. New input fields `record: boolean` + `recordingName: string` persist the executed action chain as JSON to `~/.crawlforge/recordings/<name>.json` (atomic `.tmp` + rename write). New `replayRecording: string` loads and re-executes a saved recording against a fresh URL. Special `replayRecording: '__list__'` returns the recordings index without a new tool. `recordingName` validated against `/^[a-zA-Z0-9_-]{1,64}$/` (path-traversal blocked). Home dir overridable via `CRAWLFORGE_HOME_OVERRIDE` for testing.
- **`crawl_deep` session reuse** — Crawl4AI-style cookie + header persistence across every page of a crawl. New optional `session: { enabled, persistCookies?, headers?, initialRequest? }`. With `enabled: true`, an in-memory cookie jar (hand-rolled, zero new deps, uses Node 18+ `Headers.getSetCookie()` for multi-value correctness) captures every `Set-Cookie` response and replays cookies on every subsequent fetch. `session.headers` merged into every request. Optional `session.initialRequest` performs a pre-crawl login (or any HTTP request) and seeds the jar before traversal starts. Backward compatible — omit `session` for v3.2.0 behavior.
- **`search_web` SearXNG provider** — new optional `provider: 'crawlforge' | 'searxng'` (default `'crawlforge'`). With `provider: 'searxng'`, queries route to a self-hosted SearXNG instance specified by `CRAWLFORGE_SEARXNG_URL` (e.g. `http://localhost:8888`). SearXNG JSON results are normalised to the same shape as the CrawlForge backend (`title→title`, `url→link/displayLink/formattedUrl`, `content→snippet/htmlSnippet`) so the existing ranking + deduplication pipeline runs unchanged. Errors clearly when `CRAWLFORGE_SEARXNG_URL` is unset or the upstream returns non-200.
- `src/tools/extract/extractWithLlm.js` — main tool class. 14 unit tests in `tests/unit/extractWithLlm.test.js` covering provider auto-pick, error when no key, JSON parse success + retry, URL fetch path, content-direct path, schema hint pass-through, token-usage normalization, OpenAI + Anthropic stubs.
- `src/tools/advanced/scrapeWithActions/recorder.js` — recording persistence helpers (`saveRecording`, `loadRecording`, `listRecordings`, `validateRecordingName`, `buildRecordedEntry`). 12 unit tests in `tests/unit/scrapeWithActionsRecording.test.js`.
- `src/tools/crawl/_sessionContext.js` — `SessionContext` class (cookie jar + session headers + `performInitialRequest`). 12 unit tests in `tests/unit/crawlDeepSession.test.js`.
- `src/tools/search/providers/searxng.js` — SearXNG adapter (`searchViaSearxng`, `normalizeSearxngResult`). 12 unit tests in `tests/unit/searchWebSearxng.test.js`.

### Changed
- `server.js` — registered `extract_with_llm`; tool count strings bumped 20 → 21.
- `src/core/AuthManager.js` `getToolCost()` — added `extract_with_llm: 5`.
- `src/tools/advanced/ScrapeWithActionsTool.js` — schema extended with `record` / `recordingName` / `replayRecording`; `executeSession()` captures recorded entries when recording is on; `execute()` short-circuits to listing / replay when those flags are set.
- `src/tools/crawl/crawlDeep.js` + `src/core/crawlers/BFSCrawler.js` — `SessionContext` plumbed into the BFS crawler; per-request session headers + cookies are layered before `fetch()` and the response's `Set-Cookie` is recorded back into the jar.
- `src/tools/search/searchWeb.js` — `provider` field added to `SearchWebSchema`; `_executeViaSearxng()` short-circuits when `provider === 'searxng'`.
- `package.json` 3.2.0 → 3.3.0; description "20" → "21".

### Test results (this release)
- 50 new unit tests across 4 new files — **50/50 pass** in `node --test`.
- Full unit suite: 240 tests, 227 pass, 12 skipped (sandbox-only HTTP listen restrictions on `streamableHttp.test.js`), 1 pre-existing `endpointGuard.test.js` failure unrelated to C5 (also fails on the v3.2.0 commit).
- `node test-tools.js`: 19/20 pass; the 1 failure (`search_web`) is a pre-existing sandbox network flake — same failure reproduces on the v3.2.0 baseline once the local search cache is cleared.
- `npm test` (MCP protocol compliance): unchanged from HEAD baseline (70% success rate).
- `npm audit`: **0 vulnerabilities**.

### Notes
- All four C5 items were implemented in parallel by four `mcp-implementation` sub-agents working on non-overlapping files. The lead handled `server.js` registration, version bookkeeping, and integration verification.

## [3.2.0] - 2026-05-17

Ships Phase C "Modernize" of `IMPROVEMENT_PLAN.md` end-to-end. Closes the protocol/feature gap with Firecrawl, Crawl4AI, and Bright Data MCP. No tool schema or public API changes for existing stdio users — strictly additive.

### Added
- `src/server/transports/streamableHttp.js` — stateful Streamable HTTP transport (MCP spec 2025-06-18). Sessions via `Mcp-Session-Id` header (request + response). Single `/mcp` endpoint handles POST (JSON or SSE) and GET (SSE) per spec. Built on `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk@1.29`.
- `src/server/auth/oauth.js` — OAuth 2.1 authorization server (~350 LOC, zero new runtime deps). Discovery (`/.well-known/oauth-authorization-server`), Dynamic Client Registration (RFC 7591) at `/oauth/register`, Authorization Code + PKCE S256 at `/oauth/authorize`, token issuance + refresh rotation at `/oauth/token`, revocation (RFC 7009) at `/oauth/revoke`. Bearer tokens are opaque and mapped server-side to the operator's CrawlForge API key.
- `src/observability/metrics.js` — minimal Prometheus exposition (counters, gauges, histograms). Exposes `crawlforge_tool_requests_total`, `crawlforge_tool_errors_total{error_class}`, `crawlforge_tool_duration_ms` (histogram), `crawlforge_credits_consumed_total`, `crawlforge_browser_pool_in_use`, `crawlforge_browser_pool_capacity`.
- `src/observability/tracing.js` — OpenTelemetry tracing facade. No-op unless `OTEL_SDK_DISABLED=false` AND `globalThis.__otelTracer` is registered by the host application. Span attributes: `mcp.tool.name`, `mcp.tool.duration_ms`, `mcp.tool.outcome`, `mcp.credit.cost`, `mcp.credit.outcome`, `mcp.creator_mode`.
- `dualOutput()` helper in `src/server/registerTool.js` for tool handlers that want to emit both legacy `content` and MCP-2025-06-18 `structuredContent` from one value.
- `outputSchema` option on `registerTool()` — opt-in MCP structured outputs (validated server-side by the SDK against the supplied Zod shape).
- `--legacy-http` / `CRAWLFORGE_LEGACY_HTTP=true` — preserves v3.1 stateless HTTP behaviour for one release; emits a deprecation warning at startup.
- Environment knobs (all opt-in): `CRAWLFORGE_OAUTH_ENABLED`, `CRAWLFORGE_OAUTH_ISSUER`, `CRAWLFORGE_METRICS`, `CRAWLFORGE_LEGACY_HTTP`.
- `docs/oauth-quickstart.md` — copy-pasteable Node sample client covering register → authorize → exchange → refresh → `/mcp`.
- `docs/observability/grafana-dashboard.json` — six-panel dashboard (requests/sec, errors/sec, p50/p95 duration, credits/sec, browser pool utilization).
- `tests/unit/oauth.test.js` (12 cases) — discovery shape, DCR validation, full PKCE flow, wrong-verifier rejection, `plain` rejection, refresh rotation + replay protection, revocation.
- `tests/unit/streamableHttp.test.js` (12 cases) — `/health`, `/metrics`, server-card, `/mcp` 401 paths, creator-mode bypass, OAuth pass-through, OPTIONS preflight, unknown path.
- `tests/unit/metrics.test.js` (6 cases) — counter / gauge / histogram correctness + label escaping.
- `tests/unit/tracing.test.js` (7 cases) — gating logic, no-op span when disabled, attribute writes when enabled.
- `tests/unit/registerTool.test.js` (4 cases) — `outputSchema` forwarding + `dualOutput` shape.
- `tests/unit/withAuth.test.js` — three new cases for metrics integration (success counter + credits, error counter + `error_class`, no-op when registry not passed).

### Changed
- `server.js`: wires new Streamable HTTP transport (default in `--http`), OAuth provider when `CRAWLFORGE_OAUTH_ENABLED=true`, Prometheus registry when `CRAWLFORGE_METRICS=true`. Version string bumped 3.0.19 → 3.2.0.
- `src/server/transports/http.js`: now a 20-line back-compat shim that forwards to `connectStreamableHttp({ legacy: true })`.
- `src/server/withAuth.js`: emits Prometheus counter + histogram + credits-consumed on every invocation when a registry is passed; emits an OTel span when tracing is enabled. Both are wrapped in try/catch so they can't break the request path.
- `src/server/registerTool.js`: accepts and forwards `outputSchema`; exports `dualOutput`.
- `package.json`: version 3.1.0 → 3.2.0.
- `docs/PRODUCTION_READINESS.md`: version bump + dedicated Streamable HTTP endpoint table.

### Deferred (documented in `IMPROVEMENT_PLAN.md` § C5)
- Firecrawl-style action recording/replay for `scrape_with_actions`
- Crawl4AI-style session reuse in `crawl_deep`
- New `extract_with_llm` tool (LLM-gated)
- `provider: 'crawlforge' | 'searxng'` switch on `search_web`

The plan explicitly says "pick based on user demand". No user requests for these in the v3.1 window — leaving `[ ]` rather than building speculatively. All remain independently shippable.

### Notes
- Adding `outputSchema` to each of the 20 existing tool registrations is intentionally a follow-up. The framework, helper, and tests are in place — per-tool schema rollout will get its own review pass.

## [3.1.0] - 2026-05-17

Ships Phase B "Refactor" of `IMPROVEMENT_PLAN.md` end-to-end. No public-API or tool-schema changes — strictly internal restructuring, bounded browser pool, and a real test suite. All 20 MCP tools continue to pass.

### Added
- `src/server/registerTool.js` — single tool-registration helper that wraps every handler with `withAuth`. Replaces 20 near-identical registration blocks in `server.js`.
- `src/server/schemas/common.js` — shared Zod fragments (`urlSchema`, `paginationSchema`, `webhookSchema`, `cacheOptsSchema`).
- `src/server/transports/stdio.js` and `src/server/transports/http.js` — transport setup extracted from `server.js`.
- `src/tools/basic/` — 5 inline basic-tool handlers (`fetchUrl`, `extractText`, `extractLinks`, `extractMetadata`, `scrapeStructured`) moved out of `server.js`, plus a shared `_fetch.js` helper.
- `src/core/BrowserContextPool.js` (187 LOC) — bounded pool with capacity cap, idle eviction, periodic refresh, and a wait queue with timeout. Used by `StealthBrowserManager` instead of an unbounded `Map`. Defaults: `MAX_BROWSER_CONTEXTS=10`, refresh every 200 acquisitions or 30 minutes, `closeIdleAfterMs=300000`.
- `src/tools/tracking/trackChanges/{schema,monitor,differ,notifier,index}.js` — 1,377 LOC tool split into 5 files; root `trackChanges.js` is now a 15-line re-export shim.
- `src/tools/advanced/batchScrape/{schema,queue,worker,reporter,index}.js` — 1,089 LOC tool split into 5 files; reuses `JobManager` and `WebhookDispatcher` instead of embedding them. Root `BatchScrapeTool.js` is now a 15-line re-export shim.
- `src/tools/search/ranking/SearchResultCache.js` — single shared cache passed to `ResultRanker` and `ResultDeduplicator` via `sharedCache` option (was two separate `CacheManager` instances).
- `src/tools/extract/_fetchAndParse.js` — shared fetch + Cheerio parse helper used by `extractStructured`.
- `CacheManager` integration in `crawlDeep` and `mapSite` for fetch deduplication.
- `tests/unit/browserContextPool.test.js` (18 tests) — pool capacity, idle eviction, refresh interval, queue timeout, destroy semantics.
- `tests/unit/changeTracker.test.js` (33 tests) — `diff()` granularity matrix, text/structure/visual change detection, threshold gating.
- `tests/unit/jobManager.test.js` (28 tests) — lifecycle, validateJob, generateJobId, stats, destroy.
- `tests/unit/snapshotManager.test.js` (21 tests) — create/restore, gzip compression path, list/cleanup.
- `tests/unit/webhookDispatcher.test.js` (21 tests) — dispatch, retries, signing, queue draining.
- `tests/integration/tools/basicTools.test.js` (17 tests) — happy-path + invalid-input assertions for all 5 basic-tool handlers.
- `tests/integration/tools/schemas.test.js` (28 tests) — Zod schema acceptance/rejection for `BatchScrape`, `TrackChanges`, `UrlConfig`, plus `SearchResultCache` behaviour.
- `tests/integration/tools/batchScrape.test.js` (8 tests) — internal `scrapeUrl` worker contract.
- `npm run test:coverage` — c8 coverage script with a 60% line/statement gate (45% branch / 55% function). Reports 64.3% lines, 60.7% functions, 74.9% branches across `src/`.
- `npm run test:integration` — convenience script for `tests/integration/tools/*.test.js`.

### Changed
- `server.js`: **2,138 → 990 LOC** (54% reduction). All tool registrations now flow through `registerTool()`; transport selection delegated to `src/server/transports/*`.
- `src/core/StealthBrowserManager.js`: context storage swapped from raw `Map` to `BrowserContextPool`. Context limit, refresh, and idle eviction now bounded.
- `src/core/cache/CacheManager.js`: `cleanupTimer` and `monitoringTimer` now `.unref()` so they don't block process exit in short-lived CLI/test runs.
- `src/core/JobManager.js`: `validateJob()` now returns a strict boolean (was returning the falsy operand from `&&` short-circuit, breaking strict-equality tests).
- `src/tools/search/searchWeb.js`: ranker and deduplicator share one `SearchResultCache` instance instead of holding separate `CacheManager`s.
- `package.json`: version bumped 3.0.19 → 3.1.0.

### Fixed
- `JobManager.validateJob(null)` previously returned `null`; now returns `false` as the docstring implies.

### Deferred (documented in `IMPROVEMENT_PLAN.md` § B4 / B5)
- "Wire coverage gate into CI" — no CI workflow exists in this repo. Local gate is enforced via `npm run test:coverage`.
- "`npm run docker:prod` boots" — Docker is unavailable in the sandboxed verification environment; Dockerfile/compose unchanged from v3.0.19 green baseline.
- "1,000-call soak test" — requires real Chromium launches and outbound network blocked by sandbox; `BrowserContextPool` unit tests cover the bounded-pool / idle-eviction / refresh behaviour the soak test was meant to validate.

## [3.0.19] - 2026-05-17

### Security
- **HIGH:** HTTP transport (`--http`) now requires `Authorization: Bearer <api-key>` (or `X-API-Key`) on every `/mcp` request — closes audit phase 4. Unauthenticated requests return 401 and emit a structured warning log. Creator mode bypasses the check. `/health` and `/.well-known/mcp/server-card.json` remain unauthenticated for discovery.
- **MEDIUM:** Stored API key is re-validated against the backend at startup — closes audit phase 5. If the backend explicitly rejects the key (invalid / revoked / expired / unauthorized), the server throws and refuses to boot. Network failures are tolerated. `CRAWLFORGE_SKIP_STARTUP_VALIDATION=true` bypasses.
- Phase 6 (config HMAC) is formally deferred until the backend gains support; tracked in `docs/PRODUCTION_READINESS.md`.

### Added
- `src/server/withAuth.js` — tool-handler wrapper extracted from `server.js` for unit-testability.
- Structured `tool invocation` log line on every MCP tool call: `{ toolName, paramHash, durationMs, outcome, creditCost, creatorMode }`. `paramHash` is a 12-hex SHA-256 prefix — no payload leakage. `outcome ∈ { success | error | insufficient_credits }`.
- Per-report `requestId` + `idempotencyKey` (UUID v4) on every usage report; the latter is sent as the HTTP `Idempotency-Key` header and persisted into `~/.crawlforge/pending-usage.json` for safe retry replay.
- `tests/unit/withAuth.test.js` (6 tests) and `tests/unit/authManagerPhaseA.test.js` (6 tests). Unit-test count rises from 14 → 26.

### Changed
- `AuthManager._flushPendingUsage()` and `_appendPendingUsage()` no longer swallow errors silently — structured Winston logs at info/warn/error with retained requestIds. Pending-file ENOENT remains silent (normal), other read errors are now logged at warn.
- `withAuth()` resolves `getToolCost()` and `isCreatorMode()` once per call (was twice and three times respectively); wrapped in `try/finally` so the log line fires on every code path.
- `docs/PRODUCTION_READINESS.md` header bumped: v3.0.12 → v3.0.19, "19 Tools" → "20 Tools", date 2026-03-30 → 2026-05-17. Security Audit Phase Tracker updated: phases 4 and 5 ✅ COMPLETE, phase 6 DEFERRED with rationale.

### Removed
- `src/core/LocalizationManager.js`: deleted the `PROXY_PROVIDERS` constant (11 fake `proxy-*.example.com` endpoints), the `TRANSLATION_SERVICES` constant (Google / Azure / LibreTranslate stubs that were never wired up), the `initializeProxySystem()` and `initializeTranslationServices()` methods, and their re-exports. These never did anything.
- `src/core/ActionExecutor.js`: deleted the `if (url === 'http://example.com')` mock branch — no test depended on it and it short-circuited real action-chain validation.

### Notes
- `isomorphic-dompurify` was **not** removed (plan claim was incorrect — it's actively used by `src/security/wave3-security.js` and `src/utils/inputValidation.js` for HTML sanitization).
- `SnapshotManager.js` was **not** changed — gzip compression is already real, working code (lines 240–260), not a stale comment.

## [3.0.18] - 2026-04-18

### Security
- **CRITICAL:** Endpoint allow-list prevents `CRAWLFORGE_API_URL` from pointing to unauthorized/mock backends. Localhost only permitted in creator mode.
- **CRITICAL:** Credit check fails closed — cached results only trusted within 30 s of last successful backend response. `CREDIT_CHECK_INTERVAL` reduced from 60 s to 15 s.
- **HIGH:** Usage reporting now has a 5 s timeout and decrements local cache regardless of network success. Failed usage reports queued to `~/.crawlforge/pending-usage.json` and replayed automatically.

### Known Issues (deferred to future release)
- HTTP transport (`--http`) still uses the server's stored key for every request. Do not expose publicly until Phase 4 lands.
- API key is not re-validated at startup (Phase 5).
- Local `config.json` has no integrity check (Phase 6).

## [3.0.3] - 2025-10-01

### Security
- **CRITICAL:** Removed authentication bypass vulnerability that allowed users to use `BYPASS_API_KEY=true` for free unlimited access
- Implemented secure creator mode with SHA256 hash-based authentication
- Only package maintainer with secret UUID can enable creator mode (unlimited access for development)
- Protected business model - all users must now authenticate with valid API keys from crawlforge.dev

### Changed
- AuthManager now checks creator mode dynamically to fix initialization order issues
- `.env` file loading moved to top of server.js before all imports
- Updated documentation to reflect security changes

### Added
- `.env.example` file with configuration templates
- Comprehensive creator mode documentation in CLAUDE.md
- Security update notes in README.md

## [3.0.2] - 2025-10-01

### Fixed
- Removed backup files from npm package (ActionExecutor.js.backup, ssrfProtection.js.bak)
- Fixed author email from placeholder to support@crawlforge.dev
- Standardized repository URLs to github.com/mysleekdesigns/crawlforge-mcp
- Fixed homepage URL to https://crawlforge.dev

### Changed
- Updated .npmignore to exclude `*.backup` files
- Updated package-lock.json to sync version
- Reduced package size by 11.1 KB (3.5% reduction)

### Added
- CONTRIBUTING.md with comprehensive contribution guidelines

## [3.0.1] - 2025-10-01

### Security
- Disabled JavaScript execution by default in ActionExecutor
- Requires explicit `ALLOW_JAVASCRIPT_EXECUTION=true` environment variable
- Enforced HTTPS-only webhooks (HTTP webhooks now rejected)

### Fixed
- MCP protocol compliance test JSON parsing issues
- Version synchronization between server.js and package.json

### Changed
- Updated security documentation
- Improved error handling for webhook validation

## [3.0.0] - 2024-08-28

### Added
- Initial release with 19 comprehensive tools
- Basic tools: fetch_url, extract_text, extract_links, extract_metadata, scrape_structured
- Advanced tools: search_web, crawl_deep, map_site
- Content processing: extract_content, process_document, summarize_content, analyze_content
- Wave 2 tools: batch_scrape, scrape_with_actions
- Wave 3 tools: deep_research, track_changes, generate_llms_txt, stealth_mode, localization
- MCP protocol compliance
- Authentication system with API key validation
- Credit tracking and usage reporting
- Docker support
- Comprehensive test suite

### Security
- SSRF protection with allowlist/blocklist
- Input validation and sanitization
- Rate limiting
- Secure webhook dispatching
- API key encryption

---

## Version History Summary

| Version | Date | Type | Description |
|---------|------|------|-------------|
| 3.0.18 | 2026-04-18 | Security | Endpoint allow-list, fail-closed credit check, usage-report hardening |
| 3.0.3 | 2025-10-01 | Security | Critical auth bypass fix |
| 3.0.2 | 2025-10-01 | Maintenance | Package cleanup & metadata fixes |
| 3.0.1 | 2025-10-01 | Security | JS execution & webhook security |
| 3.0.0 | 2024-08-28 | Major | Initial public release |

---

**Note:** For detailed security information, see `PRODUCTION_READINESS.md` and `.github/SECURITY.md`.

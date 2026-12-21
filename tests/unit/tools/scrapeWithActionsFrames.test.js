/**
 * scrape_with_actions fix plan, 7.1 (OD7): same-origin and about:blank frame
 * documents join text, markdown and selectors; cross-origin frames stay out.
 * Run: node --test --test-force-exit tests/unit/tools/scrapeWithActionsFrames.test.js
 *
 *   - splicing: a frame's body goes right after its iframe/frame element with
 *     the body's attributes, a frame inside a frame goes into its parent, a
 *     parent that counts its frame elements differently gets it at the end,
 *     and a frameset becomes a div in the HTML handed to Readability/markdown;
 *   - @value and :checked map to a frame's own controls (data-cf-v);
 *   - live (real Chromium, local fixtures): an iframe editor's text, nested
 *     framesets, srcdoc and script-written about:blank frames, a cross-origin
 *     frame left out silently, a robots-refused frame and a page with more
 *     than 20 frames left out with a warning; the html format stays the main
 *     document.
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { load } from 'cheerio';

process.env.ALLOWED_DOMAINS = '127.0.0.1,localhost';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { ActionExecutor } = await import('../../../src/core/ActionExecutor.js');
const { spliceFrames, framesHtml, framesText } = await import('../../../src/core/browser/frames.js');
const ExtractContentTool = (await import('../../../src/tools/extract/extractContent.js')).default;

let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
} catch {
  browser = null;
}

const frame = (over) => ({ path: [0], slot: 0, slots: 1, url: 'https://a.test/f', html: '', text: '', formValues: [], ...over });

const server = http.createServer((req, res) => {
  const port = server.address().port;
  if (req.url === '/robots.txt') {
    res.setHeader('content-type', 'text/plain');
    res.end('User-agent: *\nDisallow: /private\n');
    return;
  }
  const pages = {
    '/editor': '<html><head><title>Editor</title></head><body><h1>Editor page</h1><iframe id="ed" src="/editor-body"></iframe><p>After the editor</p><input name="main" value="m"></body></html>',
    '/editor-body': `<html><body id="tinymce" class="mce-content-body" contenteditable="true"><p>Your content goes here.</p>
<input name="f" value=""><input type="checkbox" name="c">
<script>document.querySelector('[name=f]').value = 'typed in frame'; document.querySelector('[name=c]').checked = true;
document.body.insertAdjacentHTML('beforeend', '<p>Typed text</p>');</script></body></html>`,
    '/nested': '<html><frameset rows="50%,50%"><frame src="/nested-top"><frame src="/frame/BOTTOM"><noframes>Frames are not rendering.</noframes></frameset></html>',
    '/nested-top': '<html><frameset cols="33%,33%,33%"><frame src="/frame/LEFT"><frame src="/frame/MIDDLE"><frame src="/frame/RIGHT"></frameset></html>',
    '/srcdoc': `<html><body><h1>Inline frames</h1><iframe srcdoc="<p>From srcdoc</p>"></iframe><iframe id="b"></iframe>
<script>document.getElementById('b').contentDocument.body.innerHTML = '<p>Written blank</p>';</script></body></html>`,
    '/cross': `<html><body><h1>Cross</h1><iframe src="http://localhost:${port}/frame/ELSEWHERE"></iframe></body></html>`,
    '/refused': '<html><body><h1>Refused</h1><iframe src="/private/frame"></iframe></body></html>',
    '/private/frame': '<html><body><p>secret frame</p></body></html>',
    '/many': `<html><body>${Array.from({ length: 21 }, (_, i) => `<iframe srcdoc="<p>frame ${i + 1}</p>"></iframe>`).join('')}</body></html>`
  };
  res.setHeader('content-type', 'text/html');
  if (req.url.startsWith('/frame/')) {
    res.end(`<html><body><p>${req.url.slice('/frame/'.length)}</p></body></html>`);
    return;
  }
  res.end(pages[req.url] || '<html><body>not a fixture</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

const executor = new ActionExecutor({ enableLogging: false, enableScreenshotOnError: false });
if (browser) executor.browserProcessor.initializePage = async () => browser.newPage();
const extractContentTool = new ExtractContentTool();
const tool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool, enableLogging: false });

after(async () => {
  if (browser) await browser.close();
  server.close();
  await executor.destroy().catch(() => {});
  await executor.browserProcessor.localizationManager?.cleanup().catch(() => {});
  await extractContentTool.browserProcessor?.localizationManager?.cleanup().catch(() => {});
});

const pause = { type: 'wait', duration: 300 };
const run = (path, extra = {}) => tool.execute({ url: `${BASE}${path}`, actions: [pause], formats: ['text', 'markdown'], ...extra });

describe('7.1 frame documents in a live capture', { skip: !browser && 'Chromium not installed' }, () => {
  test('an iframe editor: its text, markdown and selectors, the html format still the main document', async () => {
    const result = await run('/editor', {
      formats: ['text', 'markdown', 'html', 'json'],
      extractionOptions: {
        selectors: { editorBody: '#tinymce', f: 'input[name=f]@value', c: 'input[name=c]:checked@name', main: 'input[name=main]@value' }
      }
    });
    assert.equal(result.success, true, result.error);
    assert.match(result.content.text, new RegExp(`Editor page[\\s\\S]*\\[frame: ${BASE}/editor-body\\]\\nYour content goes here\\.\\nTyped text`));
    assert.match(result.content.markdown, /Typed text/);
    assert.match(result.content.json.extracted.editorBody, /Typed text/);
    assert.equal(result.content.json.extracted.f, 'typed in frame');
    assert.equal(result.content.json.extracted.c, 'c');
    assert.equal(result.content.json.extracted.main, 'm');
    assert.doesNotMatch(result.content.html, /Typed text/);
    assert.equal(result.warnings, undefined);
  });

  test('an intermediate state carries its frames too', async () => {
    const result = await tool.execute({
      url: `${BASE}/editor`,
      actions: [{ ...pause, captureAfter: true }],
      formats: ['text'],
      captureIntermediateStates: true
    });
    assert.equal(result.success, true, result.error);
    assert.match(result.intermediateStates[0].content.text, /\[frame: [^\]]+\/editor-body\]\nYour content goes here\.\nTyped text/);
  });

  test('nested framesets: every frame\'s text, in document order', async () => {
    const result = await run('/nested');
    assert.equal(result.success, true, result.error);
    assert.match(result.content.text, /LEFT[\s\S]*MIDDLE[\s\S]*RIGHT[\s\S]*BOTTOM/);
    assert.match(result.content.markdown, /LEFT[\s\S]*BOTTOM/);
    assert.doesNotMatch(result.content.markdown, /Frames are not rendering/);
  });

  test('srcdoc and script-written about:blank frames are read', async () => {
    const result = await run('/srcdoc', { formats: ['text', 'json'], extractionOptions: { selectors: { paragraphs: 'p' } } });
    assert.equal(result.success, true, result.error);
    assert.match(result.content.text, /\[frame: about:srcdoc\]\nFrom srcdoc/);
    assert.match(result.content.text, /\[frame: about:blank\]\nWritten blank/);
    assert.deepEqual(result.content.json.extracted.paragraphs, ['From srcdoc', 'Written blank']);
  });

  test('a cross-origin frame stays out and is not named', async () => {
    const result = await run('/cross');
    assert.equal(result.success, true, result.error);
    assert.doesNotMatch(result.content.text, /ELSEWHERE/);
    assert.equal(result.warnings, undefined);
  });

  test('a same-origin frame robots.txt disallows is left out and named', async () => {
    const result = await run('/refused');
    assert.equal(result.success, true, result.error);
    assert.doesNotMatch(result.content.text, /secret frame/);
    assert.ok(result.warnings?.some((w) => /1 same-origin frame was left out/.test(w) && w.includes('/private/frame')), JSON.stringify(result.warnings));
  });

  test('past 20 frames the rest are left out and named', async () => {
    const result = await run('/many');
    assert.equal(result.success, true, result.error);
    assert.match(result.content.text, /frame 20/);
    assert.doesNotMatch(result.content.text, /frame 21/);
    assert.ok(result.warnings?.some((w) => /more than 20 frames/.test(w)), JSON.stringify(result.warnings));
  });
});

describe('7.1 splicing frame documents into the page', () => {
  test('a frame body goes after its iframe, keeping the body\'s attributes', () => {
    const $ = spliceFrames('<html><body><h1>Main</h1><iframe id="ed"></iframe><p>After</p></body></html>', [
      frame({ html: '<html><body id="tinymce" class="mce"><p>Typed text</p></body></html>' })
    ]);
    assert.equal($('#tinymce').text(), 'Typed text');
    assert.equal($('#tinymce').attr('data-cf-frame'), 'https://a.test/f');
    assert.equal($('iframe#ed').next().attr('id'), 'tinymce');
    assert.equal($('#tinymce').next().text(), 'After');
  });

  test('a frame inside a frame goes into its parent, both in document order', () => {
    const $ = spliceFrames('<html><body><iframe></iframe><iframe></iframe></body></html>', [
      frame({ path: [0], slot: 0, slots: 2, url: 'u0', html: '<body><p>zero</p><iframe></iframe></body>' }),
      frame({ path: [0, 0], slot: 0, slots: 1, url: 'u00', html: '<body><p>inner</p></body>' }),
      frame({ path: [1], slot: 1, slots: 2, url: 'u1', html: '<body><p>one</p></body>' })
    ]);
    assert.equal($('[data-cf-frame="u0"] [data-cf-frame="u00"]').text(), 'inner');
    assert.deepEqual($('[data-cf-frame]').toArray().map((el) => $(el).attr('data-cf-frame')), ['u0', 'u00', 'u1']);
  });

  test('a parent that counts its frame elements differently gets the frame at the end', () => {
    const $ = spliceFrames('<html><body><iframe></iframe><p>last</p></body></html>', [
      frame({ slots: 2, slot: 1, html: '<body><p>moved</p></body>' })
    ]);
    assert.equal($('body').children().last().text(), 'moved');
  });

  test('a frameset becomes a div in the HTML for Readability and markdown, its frames kept', () => {
    const html = framesHtml('<html><head></head><frameset cols="50%,50%"><frame src="/l"><frame src="/r"></frameset></html>', [
      frame({ slot: 0, slots: 2, url: '/l', html: '<body><p>LEFT</p></body>' }),
      frame({ path: [1], slot: 1, slots: 2, url: '/r', html: '<body><p>RIGHT</p></body>' })
    ]);
    const $ = load(html);
    assert.match($('body').text(), /LEFT[\s\S]*RIGHT/);
  });

  test('no frames: the main document unchanged', () => {
    const html = '<html><body><p>x</p></body></html>';
    assert.equal(framesHtml(html, []), html);
  });

  test('frame text follows under [frame: url] lines; null stays null', () => {
    assert.equal(framesText('Main', [frame({ url: 'u1', text: 'one' }), frame({ url: 'u2', text: '' })]), 'Main\n[frame: u1]\none');
    assert.equal(framesText('', [frame({ url: 'u1', text: 'one' })]), '[frame: u1]\none');
    assert.equal(framesText(null, [frame({ text: 'one' })]), null);
  });

  test('@value and :checked read a frame\'s own controls, the main document\'s by position as before', () => {
    const tool = new ScrapeWithActionsTool({ enableLogging: false });
    const frames = [frame({
      html: '<body><input name="f" value=""><input type="checkbox" name="c"></body>',
      formValues: [{ tag: 'input', value: 'typed in frame' }, { tag: 'input', value: 'on', checked: true }]
    })];
    const $ = spliceFrames('<html><body><input name="m" value=""><iframe></iframe><input name="n" value=""></body></html>', frames, { tagControls: true });
    const extracted = tool.extractWithSelectors($, {
      m: 'input[name=m]@value', n: 'input[name=n]@value', f: 'input[name=f]@value', c: 'input[name=c]:checked@name'
    }, [{ tag: 'input', value: 'main typed' }, { tag: 'input', value: 'second' }], frames);
    assert.deepEqual(extracted, { m: 'main typed', n: 'second', f: 'typed in frame', c: 'c' });
  });
});

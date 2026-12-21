/**
 * scrape_with_actions fix plan, Phase 5: content shape and fidelity.
 * Run: node --test --test-force-exit tests/unit/tools/scrapeWithActionsContentShape.test.js
 *
 *   5.1 the text is the rendered text: a hidden "Loading..." is not in it, a
 *       <template>'s style is not in Readability's text, a frame page's
 *       <noframes> is not in it, and a page that will not run the read falls
 *       back to the flattened HTML.
 *   5.2 includeImages, includeLinks and includeMetadata take effect; links in
 *       markdown are absolute.
 *   5.4 a selector may be {selector, multiple: true}: always an array.
 *   5.5 one content.json shape: title, extracted once, metadata, contentCapturedAt,
 *       actionSummary, and finalContent {text, textSource} without selectors.
 *
 * Real Chromium against a local fixture server (skips without the binary).
 */

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.ALLOWED_DOMAINS = '127.0.0.1';
delete process.env.SSRF_PROTECTION_ENABLED;

const { ScrapeWithActionsTool } = await import('../../../src/tools/advanced/ScrapeWithActionsTool.js');
const { ActionExecutor } = await import('../../../src/core/ActionExecutor.js');
const ExtractContentTool = (await import('../../../src/tools/extract/extractContent.js')).default;

let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch();
} catch {
  browser = null;
}

const ARTICLE = Array.from({ length: 8 }, (_, i) =>
  `<p>Paragraph ${i + 1} of the article, long enough that Readability treats the page as one, with a few more words in every sentence so the block is dense.</p>`
).join('\n');

const PAGES = {
  // the-internet's dynamic_loading/2 after the load: the spinner is hidden.
  '/loaded': `<html><head><title>Dynamic</title></head><body>
<button id="start">Start</button>
<div id="loading" style="display:none">Loading...</div>
<div id="finish"><h4>Hello World!</h4></div>
</body></html>`,
  '/frames': `<html><head><title>Frames</title></head>
<frameset cols="50%,50%"><frame src="/loaded"><frame src="/loaded">
<noframes>Frames are not rendering.</noframes></frameset></html>`,
  '/catalogue/page-1.html': `<html><head><title>Catalogue</title><meta name="description" content="All books"></head><body>
<h1>All products</h1>
<article><a href="../book/1.html"><img src="../media/cover.jpg" alt="Cover one"></a><h3><a href="../book/1.html">A Light in the Attic</a></h3><p>£51.77</p></article>
<article><a href="../book/2.html"><img src="../media/cover2.jpg" alt="Cover two"></a><h3><a href="../book/2.html">Tipping the Velvet</a></h3><p>£53.74</p></article>
</body></html>`,
  '/list': `<html><head><title>
    Mystery |   Books to Scrape - Sandbox
</title></head><body><ul>${Array.from({ length: 70 }, (_, i) =>
    `<li>Item ${i + 1}: a line of catalogue copy long enough to weigh more than the envelope around it</li>`).join('')}</ul></body></html>`,
  '/docs/short': '<html><body><p>Short: <a href="../x.html">X</a> <img src="y.png" alt="Y"></p></body></html>',
  '/blog/post': `<html><head><title>Post</title></head><body><nav><a href="/">Home</a></nav>
<article><h1>An article</h1>${ARTICLE}<p>See <a href="./related">the related post</a> and <img src="fig.png" alt="figure">.</p></article></body></html>`
};

const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(PAGES[req.url] || '<html><body>not a fixture</body></html>');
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

const pause = { type: 'wait', duration: 50 };

describe('5.1 the text is the rendered text', () => {
  test('a hidden node is not in the final or the intermediate text', { skip: !browser && 'Chromium not installed' }, async () => {
    const result = await tool.execute({
      url: `${BASE}/loaded`,
      actions: [pause],
      formats: ['text', 'json'],
      captureIntermediateStates: true
    });

    assert.equal(result.success, true, result.error);
    assert.match(result.content.text, /Hello World!/);
    assert.doesNotMatch(result.content.text, /Loading\.\.\./);
    assert.equal(result.content.json.finalContent.textSource, 'body');
    assert.doesNotMatch(result.intermediateStates[0].content.text, /Loading\.\.\./);
    assert.match(result.intermediateStates[0].content.text, /Hello World!/);
  });

  test('a frame page\'s <noframes> is not in the text', { skip: !browser && 'Chromium not installed' }, async () => {
    const result = await tool.execute({ url: `${BASE}/frames`, actions: [pause], formats: ['text'] });
    assert.equal(result.success, true, result.error);
    assert.doesNotMatch(result.content.text, /Frames are not rendering/);
  });

  test('a page that will not run the read: the HTML is flattened, unrendered elements left out', async () => {
    const page = {
      content: async () => '<html><body><h1>Shown</h1><noframes>Frames are not rendering.</noframes><template><p>tpl</p></template></body></html>',
      url: () => 'https://example.com/',
      evaluate: async () => { throw new Error('Execution context was destroyed'); }
    };
    const assertPageAllowed = executor.assertPageAllowed;
    executor.assertPageAllowed = async () => {};
    try {
      const state = await executor.captureState(page, {}, 'test');
      assert.equal(state.text, null);
      assert.deepEqual(state.formValues, []);
      assert.match(state.html, /Shown/);

      const fallback = await tool.extractFinalContent({ formats: ['text'] }, { finalHtml: state.html, finalText: state.text, finalUrl: state.url });
      assert.match(fallback.content.text, /Shown/);
      assert.doesNotMatch(fallback.content.text, /Frames are not rendering|tpl/);
    } finally {
      executor.assertPageAllowed = assertPageAllowed;
    }
  });

  test('a <template>\'s style is not in Readability\'s text or the fallback text', async () => {
    const withTemplate = `<html><head><title>Article</title></head><body>
<template id="my-paragraph"><style>p { color: white; background-color: #666; }</style><p><slot>My default text</slot></p></template>
<noscript>Please enable JavaScript</noscript>
<article><h1>An article</h1>${ARTICLE}</article></body></html>`;
    const readable = await extractContentTool.execute({ url: 'https://example.com/a', html: withTemplate });
    assert.equal(readable.extractionMethod, 'readability');
    assert.match(readable.content.text, /Paragraph 8/);
    assert.doesNotMatch(readable.content.text, /color: white|My default text|enable JavaScript/);

    const shell = await extractContentTool.execute({
      url: 'https://example.com/b',
      html: '<html><body><template><style>p { color: white }</style></template><main><p>Short page.</p></main></body></html>'
    });
    assert.doesNotMatch(shell.content.text, /color: white/);
  });
});

describe('5.2 includeImages, includeLinks and includeMetadata take effect', { skip: !browser && 'Chromium not installed' }, () => {
  const url = `${BASE}/catalogue/page-1.html`;

  test('links and image sources in markdown are absolute by default', async () => {
    const result = await tool.execute({ url, actions: [pause], formats: ['markdown', 'json'] });
    assert.equal(result.success, true, result.error);
    assert.match(result.content.markdown, new RegExp(`\\]\\(${BASE}/book/1\\.html`));
    assert.match(result.content.markdown, new RegExp(`!\\[Cover one\\]\\(${BASE}/media/cover\\.jpg`));
    assert.doesNotMatch(result.content.markdown, /\]\(\.\.\//);
    assert.ok('metadata' in result.content.json);
  });

  test('a short page: links and images absolute', async () => {
    const result = await tool.execute({ url: `${BASE}/docs/short`, actions: [pause], formats: ['markdown', 'json'] });
    assert.equal(result.success, true, result.error);
    assert.match(result.content.markdown, new RegExp(`\\[X\\]\\(${BASE}/x\\.html\\)`));
    assert.match(result.content.markdown, new RegExp(`!\\[Y\\]\\(${BASE}/docs/y\\.png\\)`));
  });

  test('no article: the whole page\'s markdown, links and images absolute', async () => {
    const noArticle = { execute: async () => ({ extractionMethod: 'fallback_boilerplate_removal', content: { text: '' } }) };
    const bodyTool = new ScrapeWithActionsTool({ actionExecutor: executor, extractContentTool: noArticle, enableLogging: false });
    const finalContent = await bodyTool.extractFinalContent({ formats: ['markdown'] }, {
      finalHtml: '<html><body><p>Short: <a href="../x.html">X</a> <img src="y.png" alt="Y"></p></body></html>',
      finalText: 'Short: X',
      finalUrl: 'https://example.com/docs/page'
    });
    assert.equal(finalContent.content.markdownSource, 'body');
    assert.match(finalContent.content.markdown, /\[X\]\(https:\/\/example\.com\/x\.html\)/);
    assert.match(finalContent.content.markdown, /!\[Y\]\(https:\/\/example\.com\/docs\/y\.png\)/);
  });

  test('all three off: no links, no images, no metadata key, no intermediate links', async () => {
    const result = await tool.execute({
      url,
      actions: [pause],
      formats: ['markdown', 'json'],
      captureIntermediateStates: true,
      extractionOptions: { includeImages: false, includeLinks: false, includeMetadata: false }
    });
    assert.equal(result.success, true, result.error);
    assert.doesNotMatch(result.content.markdown, /\]\(/);
    assert.doesNotMatch(result.content.markdown, /!\[/);
    assert.match(result.content.markdown, /A Light in the Attic/);
    assert.equal('metadata' in result.content.json, false);
    assert.equal('links' in result.intermediateStates[0].content.json, false);
  });

  test('an article\'s markdown comes from Readability with absolute links', async () => {
    const result = await tool.execute({ url: `${BASE}/blog/post`, actions: [pause], formats: ['markdown', 'json'] });
    assert.equal(result.success, true, result.error);
    assert.doesNotMatch(result.content.markdown, /\[Home\]/, 'from the article, not the whole page with its nav');
    assert.match(result.content.markdown, new RegExp(`\\(${BASE}/blog/related\\)`));
    assert.match(result.content.markdown, new RegExp(`\\(${BASE}/blog/fig\\.png\\)`));
    assert.deepEqual(Object.keys(result.content.json.finalContent), ['text', 'textSource']);
  });
});

describe('5.4 {selector, multiple: true} in selectors', { skip: !browser && 'Chromium not installed' }, () => {
  test('multiple always returns an array; a bare selector keeps its shape', async () => {
    const result = await tool.execute({
      url: `${BASE}/loaded`,
      actions: [pause],
      formats: ['json'],
      extractionOptions: {
        selectors: {
          msg: { selector: '#finish h4', multiple: true },
          none: { selector: '#absent', multiple: true },
          attr: { selector: 'button@id', multiple: true },
          single: '#finish h4',
          plain: { selector: '#finish h4' }
        }
      }
    });
    assert.equal(result.success, true, result.error);
    const { extracted } = result.content.json;
    assert.deepEqual(extracted.msg, ['Hello World!']);
    assert.deepEqual(extracted.none, []);
    assert.deepEqual(extracted.attr, ['start']);
    assert.equal(extracted.single, 'Hello World!');
    assert.equal(extracted.plain, 'Hello World!');
  });
});

describe('5.5 one content.json shape', { skip: !browser && 'Chromium not installed' }, () => {
  const url = `${BASE}/list`;

  test('json plus selectors: extracted once, no finalContent; the title normalised (5.3)', async () => {
    const result = await tool.execute({ url, actions: [pause], formats: ['json'], extractionOptions: { selectors: { items: 'li' } } });
    assert.equal(result.success, true, result.error);
    const json = result.content.json;
    assert.deepEqual(Object.keys(json), ['title', 'extracted', 'metadata', 'contentCapturedAt', 'actionSummary']);
    assert.equal(json.title, 'Mystery | Books to Scrape - Sandbox');
    assert.equal(json.metadata.title, json.title, 'the metadata title reads the same');
    assert.equal(json.extracted.items.length, 70);
    assert.equal(JSON.stringify(json).split('Item 70:').length - 1, 1, 'the extraction appears once');
    const size = JSON.stringify(json).length;
    const own = JSON.stringify(json.extracted).length;
    assert.ok(size < own * 1.1, `content.json is ${size} chars for a ${own}-char extraction`);
  });

  test('json alone: finalContent has the text, and there is no extracted', async () => {
    const result = await tool.execute({ url, actions: [pause], formats: ['json'] });
    const json = result.content.json;
    assert.equal('extracted' in json, false);
    assert.deepEqual(Object.keys(json.finalContent), ['text', 'textSource']);
    assert.match(json.finalContent.text, /Item 70:/);
    assert.equal(json.contentCapturedAt, 'final');
  });

  test('all formats: no copies inside finalContent', async () => {
    const result = await tool.execute({ url, actions: [pause], formats: ['json', 'markdown', 'html', 'text'] });
    const { finalContent } = result.content.json;
    assert.deepEqual(Object.keys(finalContent), ['text', 'textSource']);
    assert.match(result.content.markdown, /Item 70:/);
    assert.match(result.content.html, /Item 70:/);
    assert.equal(result.content.text, finalContent.text);
  });

  test('selectors with text in formats: the text is at content.text, not in content.json', async () => {
    const result = await tool.execute({ url, actions: [pause], formats: ['json', 'text'], extractionOptions: { selectors: { first: 'li' } } });
    assert.equal(result.content.json.finalContent, undefined);
    assert.match(result.content.text, /Item 1:/);
  });
});

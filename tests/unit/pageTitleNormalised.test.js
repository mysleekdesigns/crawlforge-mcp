/**
 * scrape_with_actions fix plan 5.3: titles are normalised the same way
 * everywhere (inner whitespace collapsed, an empty title is null where the
 * caller reports null), and a baseline taken before the change reports no
 * title change.
 * Run: node --test tests/unit/pageTitleNormalised.test.js
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';
import { pageTitle } from '../../src/utils/pageTitle.js';
import { ContentProcessor } from '../../src/core/processing/ContentProcessor.js';
import { ChangeTracker } from '../../src/core/ChangeTracker.js';

const ExtractContentTool = (await import('../../src/tools/extract/extractContent.js')).default;

// books.toscrape.com's category page title, as its template writes it.
const RAW_TITLE = '\n    Mystery | Books to Scrape - Sandbox\n';
const TITLE = 'Mystery | Books to Scrape - Sandbox';
const page = (title) => `<html><head><title>${title}</title></head><body><h1>Mystery</h1><p>Twenty books.</p></body></html>`;

test('pageTitle collapses inner whitespace', () => {
  assert.equal(pageTitle(load(page(RAW_TITLE))), TITLE);
  assert.equal(pageTitle(load(page('A\n\t  B'))), 'A B');
});

test('the metadata title and extract_content\'s title read the same', () => {
  const processor = new ContentProcessor();
  assert.equal(processor.extractMetadata(page(RAW_TITLE)).title, TITLE);
  const tool = new ExtractContentTool();
  assert.equal(tool.extractTitleFromHTML(page(RAW_TITLE)), TITLE);
});

test('an empty or whitespace-only title is null', () => {
  const processor = new ContentProcessor();
  assert.equal(processor.extractMetadata(page('   \n  ')).title, null);
  const tool = new ExtractContentTool();
  assert.equal(tool.extractTitleFromHTML(page('   \n  ')), null);
});

test('a whitespace-only meta description is null; a real one is collapsed', () => {
  const processor = new ContentProcessor();
  const withDescription = (d) => `<html><head><title>T</title><meta name="description" content="${d}"></head><body></body></html>`;
  assert.equal(processor.extractMetadata(withDescription('\n    \n')).description, null);
  assert.equal(processor.extractMetadata(withDescription('  All\n   books  ')).description, 'All books');
});

test('a baseline stored with the raw title reports no change for the same page', async () => {
  const tracker = new ChangeTracker();
  const url = 'https://example.com/title-normalised';
  await tracker.createBaseline(url, page(RAW_TITLE), {});
  // As a baseline stored before the change has it: the title unnormalised.
  const [baseline] = tracker.snapshots.get(url);
  assert.equal(baseline.analysis.metadata.title, TITLE);
  baseline.analysis.metadata.title = RAW_TITLE;
  const result = await tracker.compareWithBaseline(url, page(RAW_TITLE), {});
  assert.equal(result.hasChanges, false);
  assert.equal(result.significance, 'none');
});

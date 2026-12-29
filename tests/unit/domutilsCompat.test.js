/**
 * cheerio runs on vendor/domutils-compat (domutils 4.1.2 plus isTag) until it
 * ships a release without the domutils 3 advisories. domutils 3 overflows the
 * stack on the deep page below; plain domutils 4 throws on every selector.
 *
 * Run: node --test --test-force-exit tests/unit/domutilsCompat.test.js
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'cheerio';

test('selectors work', () => {
  const $ = load('<ul><li class="a">1</li><li>2</li></ul>');
  assert.equal($('ul > li:not(.a)').text(), '2');
  assert.equal($('li:first').next().closest('ul').find('li').length, 2);
});

test('reading the text of a 20,000-level page does not overflow the stack', () => {
  const $ = load('<r>' + '<a>'.repeat(20000) + 'deep' + '</a>'.repeat(20000) + '</r>', { xml: true });
  assert.equal($('r').text(), 'deep');
});

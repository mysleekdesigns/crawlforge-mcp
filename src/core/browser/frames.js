/**
 * Frame documents in a captured page (fix plan 7.1, OD7).
 *
 * page.content() serializes the main document only: an iframe's or a frame's
 * document is not in it, so a TinyMCE editor's typed text and a frameset
 * page's whole text were missing from text, markdown and selectors (live test
 * 2026-12-21, the-internet /iframe and /nested_frames). ActionExecutor reads
 * the same-origin and about:blank frames beside the main document; these
 * helpers place what it read into a reading copy of the page. The `html`
 * format stays the main document as the page serialized it.
 *
 * A frame as captured: `{ path, slot, slots, url, html, text, formValues }`.
 * `path` is the slot of each frame element from the top document down (a
 * frame inside the first iframe of the page, in that frame's third iframe, is
 * [0, 2]); `slot` is the last of them and `slots` how many iframe and frame
 * elements its parent document had, so a parent whose serialized copy counts
 * differently is not given the frame in the wrong place.
 */

import { load } from 'cheerio';

/** The iframe and frame elements of a document, in document order. */
export const FRAME_ELEMENTS = 'iframe, frame';

const FORM_CONTROLS = 'input, textarea, select';

const samePath = (a, b) => a.length === b.length && a.every((slot, i) => slot === b[i]);

/**
 * The page with each frame's body placed right after its iframe or frame
 * element, in a `<div data-cf-frame="url">` that carries the frame body's own
 * attributes (so the editor body `#tinymce` still matches). A frame inside a
 * frame goes into its parent's copy first. A frame whose parent was not read,
 * or whose parent counts its frame elements differently, goes at the end of
 * the page. With `tagControls`, each form control of frame k (1-based) gets
 * `data-cf-v="k:i"`, its position in that frame's own document, so its live
 * value still maps after the documents are mixed; the main document's
 * controls stay untagged and map by position, as before.
 * @param {string} html - the main document
 * @param {Array<Object>} frames - as captured, parents before their children
 * @param {{ tagControls?: boolean }} [options]
 * @returns {import('cheerio').CheerioAPI} framesets left in place
 */
export function spliceFrames(html, frames = [], { tagControls = false } = {}) {
  const $ = load(html);
  if (!frames.length) return $;
  const docs = frames.map((frame, k) => {
    const $frame = load(frame.html || '');
    if (tagControls) {
      $frame(FORM_CONTROLS).each((i, el) => { $frame(el).attr('data-cf-v', `${k + 1}:${i}`); });
    }
    return $frame;
  });
  const parentOf = (frame) => {
    const parentPath = frame.path.slice(0, -1);
    if (!parentPath.length) return $;
    const k = frames.findIndex((other) => samePath(other.path, parentPath));
    return k >= 0 ? docs[k] : null;
  };
  // Deepest first: a frame's own frames are inside it before it moves.
  const order = frames.map((_, k) => k).sort((a, b) => frames[b].path.length - frames[a].path.length);
  for (const k of order) {
    const frame = frames[k];
    const $frame = docs[k];
    const $parent = parentOf(frame) ?? $;
    const body = $frame('body').first();
    const wrapper = $parent('<div></div>');
    if (body.length) {
      wrapper.attr(body.attr() || {});
      wrapper.append(body.contents());
    } else {
      wrapper.append($frame('frameset').first());
    }
    wrapper.attr('data-cf-frame', frame.url || '');
    const slots = $parent(FRAME_ELEMENTS).toArray();
    const element = $parent === parentOf(frame) && slots.length === frame.slots ? slots[frame.slot] : undefined;
    if (element) $parent(element).after(wrapper);
    else ($parent('body').first().length ? $parent('body').first() : $parent.root()).append(wrapper);
  }
  return $;
}

/**
 * The page as HTML with its frames placed in it, for Readability and
 * markdown, `<noframes>` left out. Each frameset becomes a div, since a frameset holds no div and an
 * HTML parser drops what was placed in one. The main document unchanged when
 * no frame was read.
 * @param {string} html
 * @param {Array<Object>} frames
 * @returns {string}
 */
export function framesHtml(html, frames = []) {
  if (!frames.length) return html;
  const $ = spliceFrames(html, frames);
  // Shown only where frames are not, and these were read as frames.
  $('noframes').remove();
  $('frameset').each((_, el) => { el.name = 'div'; });
  return $.html();
}

/**
 * The page's rendered text with each frame's text after it, under a
 * `[frame: url]` line, in document order. null when the main document's text
 * could not be read (the caller flattens the spliced HTML instead).
 * @param {string|null} text
 * @param {Array<Object>} frames
 * @returns {string|null}
 */
export function framesText(text, frames = []) {
  if (typeof text !== 'string') return null;
  return [text, ...frames.filter((frame) => frame.text).map((frame) => `[frame: ${frame.url}]\n${frame.text}`)]
    .filter(Boolean)
    .join('\n');
}

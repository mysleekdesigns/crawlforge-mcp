/**
 * A failed call is reported at 0 credits with a masked reason.
 *
 * Run: node --test --test-force-exit tests/unit/failureReport.test.js
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWithAuth } from '../../src/server/withAuth.js';
import { describeFailure } from '../../src/server/failureReport.js';
import { markPreflightRefusal, requestContext } from '../../src/server/requestContext.js';

function setup({ creatorMode = false, checkCredits = async () => true } = {}) {
  const failures = [];
  const charges = [];
  const authManager = {
    isCreatorMode: () => creatorMode,
    getToolCost: () => 2,
    checkCredits,
    projectCost: () => ({ projected: 2, note: 'test' }),
    reportUsage: async (...args) => { charges.push(args); },
    reportFailure: async (tool, params, failure) => { failures.push({ tool, params, failure }); }
  };
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  return { failures, charges, withAuth: makeWithAuth({ authManager, logger }) };
}

const failed = (text) => async () => ({ content: [{ type: 'text', text }], isError: true });
const message = (text, params = {}) => describeFailure(null, text, params).error_message;

test('a returned error is reported once, with code, message and target status, and no charge', async () => {
  const ctx = setup();
  const params = { url: 'https://shop.io/a' };
  await ctx.withAuth('scrape', failed('{"error":"HTTP 404 Not Found","status":404}'))(params);
  assert.deepEqual(ctx.charges, []);
  const { next_step: nextStep, ...failure } = ctx.failures[0].failure;
  assert.equal(ctx.failures.length, 1);
  assert.deepEqual({ ...ctx.failures[0], failure }, {
    tool: 'scrape',
    params,
    failure: { error_code: 'TARGET_HTTP_ERROR', error_message: 'HTTP 404 Not Found', target_status: 404 }
  }, 'the message is without our own Next step hint');
  assert.match(nextStep, /does not exist/);
});

test('a bot wall is reported with its code, vendor and the next step the caller got', async () => {
  const ctx = setup();
  const body = { success: false, status: 429, error: 'vercel served a challenge page', blocked: { vendor: 'vercel', evidence: 'title' } };
  const result = await ctx.withAuth('scrape', async () => ({ content: [{ type: 'text', text: JSON.stringify(body) }] }))({});
  const { failure } = ctx.failures[0];
  assert.equal(failure.error_code, 'BLOCKED');
  assert.equal(failure.blocked_vendor, 'vercel');
  assert.equal(failure.target_status, 429);
  assert.ok(failure.next_step);
  assert.equal(failure.next_step, JSON.parse(result.content[0].text).next_step.slice(0, 500));
});

test('a plain-text failure reports its next step apart from the message', async () => {
  const ctx = setup();
  await ctx.withAuth('scrape', failed('robots.txt on a.io disallows this path'))({});
  const { failure } = ctx.failures[0];
  assert.equal(failure.error_message, 'robots.txt on a.io disallows this path');
  assert.ok(failure.next_step);
  assert.doesNotMatch(failure.next_step, /^Next step:/);
});

test('the next step is masked, and withheld with redact_pii', () => {
  const step = 'Read https://bob:pw12@a.io/x instead';
  assert.equal(describeFailure(null, 'x', {}, step).next_step, 'Read https://a.io/x instead');
  assert.equal(describeFailure(null, 'x', { redact_pii: true }, step).next_step, undefined);
});

test('a success:false body and a throw are reported too', async () => {
  const ctx = setup();
  await ctx.withAuth('extract_structured', async () => ({
    content: [{ type: 'text', text: '{"success":false,"error":"fetch failed"}' }]
  }))({});
  await assert.rejects(ctx.withAuth('crawl_deep', async () => {
    throw Object.assign(new Error('boom'), { code: 'EBOOM' });
  })({}));
  assert.deepEqual(ctx.failures.map(({ failure: { next_step: _step, ...rest } }) => rest), [
    { error_message: 'fetch failed' },
    { error_code: 'EBOOM', error_message: 'boom' }
  ]);
});

test('a refusal carries its code', async () => {
  const ctx = setup();
  await ctx.withAuth('scrape', async () => {
    markPreflightRefusal('HOST_BLOCKED');
    return { content: [{ type: 'text', text: '{"error":"refused"}' }], isError: true };
  })({});
  assert.equal(ctx.failures[0].failure.error_code, 'HOST_BLOCKED');
});

test('nothing is reported for a success, creator mode, a website request, or a refused credit check', async () => {
  const ok = setup();
  await ok.withAuth('scrape', async () => ({ content: [{ type: 'text', text: '{"a":1}' }] }))({});
  const creator = setup({ creatorMode: true });
  await creator.withAuth('scrape', failed('x'))({});
  const internal = setup();
  await requestContext.run({ internal: true }, () => internal.withAuth('scrape', failed('x'))({}));
  const broke = setup({ checkCredits: async () => { throw new Error('Unable to verify credits'); } });
  await assert.rejects(broke.withAuth('scrape', failed('x'))({}));
  for (const ctx of [ok, creator, internal, broke]) assert.deepEqual(ctx.failures, []);
});

test('the message is withheld when the call asked for redact_pii', async () => {
  const ctx = setup();
  await assert.rejects(ctx.withAuth('scrape', async () => { throw new Error('jane@shop.io'); })({ redact_pii: true }));
  assert.deepEqual(ctx.failures[0].failure, {});
});

test('the message drops secrets and typed text from the params', () => {
  const params = {
    llmConfig: { openai: { apiKey: 'not-key-shaped' } },
    actions: [{ type: 'type', selector: '#p', text: 'hunter2!' }]
  };
  const out = message('rejected not-key-shaped after typing hunter2! in #p', params);
  assert.doesNotMatch(out, /not-key-shaped|hunter2/);
  assert.match(out, /#p/);
});

test('the message drops URL credentials and keeps the URL path', () => {
  const out = message('Could not load https://bob:pw12@shop.io/home/a?page=2&token=abc');
  assert.equal(out, 'Could not load https://shop.io/home/a?page=2&token=[redacted]');
});

test('the message cuts a webhook address from the params to its host', () => {
  const url = 'http://hooks.slack.com/services/T0/B0/xyz';
  const out = message(`Webhook URLs must use HTTPS. Received: ${url}`, { url: 'https://shop.io/a', webhook: { url } });
  assert.equal(out, 'Webhook URLs must use HTTPS. Received: http://hooks.slack.com/[redacted]');
});

test('the message drops local paths, spaces included', () => {
  assert.equal(message("ENOENT: no such file, open '/Users/jane/Acme Corp/contract.pdf'"), "ENOENT: no such file, open '[local file].pdf'");
  assert.equal(message('File not found: /home/jane/Acme Corp/contract.pdf'), 'File not found: [local file]');
  assert.equal(message('File not found: C:\\Clients\\Acme\\a.pdf'), 'File not found: [local file]');
  assert.doesNotMatch(message('Not found: clients/acme.pdf', { source: 'clients/acme.pdf', sourceType: 'pdf_file' }), /acme/);
});

test('the message is capped at 500 characters', () => {
  assert.equal(message('word '.repeat(400)).length, 500);
});

test('both usage reports leave URL credentials out, nested ones included', async (t) => {
  const { default: authManager } = await import('../../src/core/AuthManager.js');
  if (authManager.isCreatorMode()) return t.skip('creator mode');
  const saved = { fetch: global.fetch, config: authManager.config, flush: authManager._flushPendingUsage };
  const bodies = [];
  authManager.config = { userId: 'u', apiKey: 'k' };
  authManager._flushPendingUsage = async () => {};
  global.fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true }; };
  const params = { url: 'https://a.io/x?token=SEKRET1&page=2', urls: [{ url: 'https://bob:SEKRET2@b.io/' }], prompt: 'read https://c.io/?sig=SEKRET3 now', webhook: { url: 'https://hooks.slack.com/services/T0/B0/SEKRET4', events: ['batch_failed'] }, notificationOptions: { slack: { webhookUrl: 'https://bob:pw@d.io?k=SEKRET5' } } };
  const before = structuredClone(params);
  try {
    await authManager.reportUsage('scrape', 2, params);
    await authManager.reportFailure('scrape', params, {}, 5);
  } finally {
    global.fetch = saved.fetch;
    authManager.config = saved.config;
    authManager._flushPendingUsage = saved.flush;
  }
  assert.equal(bodies.length, 2);
  for (const { requestData } of bodies) {
    assert.deepEqual(requestData, {
      url: 'https://a.io/x?token=[redacted]&page=2',
      urls: [{ url: 'https://b.io/' }],
      prompt: 'read https://c.io/?sig=[redacted] now',
      webhook: { url: 'https://hooks.slack.com/[redacted]', events: ['batch_failed'] },
      notificationOptions: { slack: { webhookUrl: 'https://d.io/[redacted]' } }
    });
  }
  assert.deepEqual(params, before);
});

test('reportFailure sends 0 credits and masked params once, and queues nothing when it fails', async (t) => {
  const { default: authManager } = await import('../../src/core/AuthManager.js');
  if (authManager.isCreatorMode()) return t.skip('creator mode');
  const saved = { fetch: global.fetch, config: authManager.config, append: authManager._appendPendingUsage };
  const bodies = [];
  let queued = 0;
  authManager.config = { userId: 'u', apiKey: 'k' };
  authManager._appendPendingUsage = async () => { queued++; };
  global.fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); throw new Error('offline'); };
  try {
    await authManager.reportFailure('scrape', { url: 'https://a.io', apiKey: 'supersecret1' }, { error_message: 'x' }, 5);
  } finally {
    global.fetch = saved.fetch;
    authManager.config = saved.config;
    authManager._appendPendingUsage = saved.append;
  }
  assert.equal(bodies.length, 1);
  assert.equal(queued, 0);
  assert.equal(bodies[0].creditsUsed, 0);
  assert.equal(bodies[0].responseStatus, 500);
  assert.equal(bodies[0].requestData.error_message, 'x');
  assert.doesNotMatch(JSON.stringify(bodies[0]), /supersecret1/);
});

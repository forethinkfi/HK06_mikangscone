const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createUsage } = require('../electron/usage');
const { usageRoute } = require('../server/usage');

test('consent, persisted notes and real changes yield only the three expected events', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'peekit-usage-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const sent = [];
  const tracker = createUsage({ origin: 'https://example.org', profile,
    post: async (url, options) => { assert.equal(url.pathname, '/usage'); sent.push(JSON.parse(options.body)); } });
  const state = { settings: {}, notes: [{ id: 'old', text: 'private' }] };
  tracker.observe(state, true);
  tracker.petChanged();
  assert.equal(sent.length, 0);
  state.settings.usageStats = true;
  tracker.observe(state, false);
  state.notes.push({ id: 'new', text: '  ' });
  tracker.observe(state, false);
  state.notes[1].text = 'private';
  tracker.observe(state, false);
  tracker.observe(state, false);
  tracker.petChanged();
  state.settings.usageStats = false;
  tracker.observe(state, false);
  tracker.petChanged();
  assert.deepEqual(sent.map(e => e.name), ['desktop_app_open', 'memo_written', 'pet_changed']);
  assert.equal(new Set(sent.map(e => e.client)).size, 1);
  assert.deepEqual(Object.keys(sent[1]).sort(), ['client', 'name', 'session']);
  for (const [key, value] of Object.entries({ GA4_MEASUREMENT_ID: 'G-TEST', GA4_API_SECRET: 'test-only' })) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
  const forwarded = [];
  async function deliver(data) {
    let status;
    await usageRoute(Readable.from([Buffer.from(JSON.stringify(data))]), code => { status = code; },
      async (url, opts) => { assert.equal(url.searchParams.get('api_secret'), 'test-only'); forwarded.push(JSON.parse(opts.body)); return { ok: true }; });
    return status;
  }
  for (const event of sent) assert.equal(await deliver({ ...event, text: 'private' }), 200);
  assert.equal(await deliver({ ...sent[0], name: 'unapproved' }), 400);
  assert.deepEqual(forwarded.map(data => data.events[0].name), sent.map(e => e.name));
  assert.ok(!JSON.stringify(forwarded).includes('private'));
});

test('alarm, sticker, character and tutorial changes send only allowed, content-free params', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'peekit-usage-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const sent = [];
  const tracker = createUsage({ origin: 'https://example.org', profile, post: async (_url, options) => { sent.push(JSON.parse(options.body)); } });
  const state = { settings: { usageStats: true, character: 'mono-cat' },
    notes: [{ id: 'a', text: '비밀 메모', events: [{ id: 'e0', alarm: true }], stickers: [{ id: 's0', type: 'star' }] }] };
  tracker.observe(state, true);                       // 기존 알람·스티커·캐릭터는 기억만 한다
  state.notes[0].events.push({ id: 'e1', alarm: true, deadline: true }, { id: 'e2', alarm: false });
  state.notes[0].stickers.push({ id: 's1', type: 'photo' });
  state.settings.character = 'pastel-octopus';
  state.tutorial = { startedAt: 1000, done: {} };
  tracker.observe(state, false);
  state.notes[0].events[1].fired = true;
  state.notes[0].events[1].done = true;
  state.tutorial.done = { memo: 2000, alarm: 3000 };
  tracker.observe(state, false);
  tracker.observe(state, false);                      // 같은 상태를 다시 저장해도 중복되지 않는다
  state.tutorial.skippedAt = 61000; state.tutorial.skippedStep = 'sticker';
  tracker.observe(state, false);
  const named = sent.filter(e => e.name !== 'desktop_app_open').map(e => [e.name, e.params]);
  assert.deepEqual(named, [
    ['alarm_created', { alarm_kind: 'deadline' }],
    ['sticker_added', { sticker_type: 'photo' }],
    ['character_changed', { character: 'pastel-octopus' }],
    ['tutorial_start', undefined],
    ['alarm_fired', undefined],
    ['alarm_done', undefined],
    ['tutorial_step', { step: 'memo', step_index: 1 }],
    ['tutorial_step', { step: 'alarm', step_index: 2 }],
    ['tutorial_skip', { step: 'sticker', steps_done: 2 }],
  ]);
  assert.ok(!JSON.stringify(sent).includes('비밀'));

  for (const [key, value] of Object.entries({ GA4_MEASUREMENT_ID: 'G-TEST', GA4_API_SECRET: 'test-only' })) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
  const forwarded = [];
  const deliver = async data => {
    let status;
    await usageRoute(Readable.from([Buffer.from(JSON.stringify(data))]), code => { status = code; },
      async (_url, opts) => { forwarded.push(JSON.parse(opts.body)); return { ok: true }; });
    return status;
  };
  for (const event of sent) assert.equal(await deliver(event), 200);
  const base = { client: sent[0].client, session: sent[0].session };
  assert.equal(await deliver({ ...base, name: 'sticker_added', params: { sticker_type: 'secret text' } }), 400);
  assert.equal(await deliver({ ...base, name: 'alarm_fired', params: { note: '비밀' } }), 400);
  assert.equal(await deliver({ ...base, name: 'tutorial_step', params: { step: 'memo', step_index: 99 } }), 400);
  assert.deepEqual(forwarded.find(f => f.events[0].name === 'tutorial_step').events[0].params.step, 'memo');
});

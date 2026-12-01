const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// 사용 통계: 사용자가 설정에서 "사용 통계 공유"를 켰을 때만 보낸다.
// 메모 내용·제목·사진은 절대 보내지 않고, 이벤트 이름과 정해진 값(종류·단계 이름 등)만 보낸다.
// 허용 목록은 server/usage.js와 같아야 한다.
const TUTORIAL_STEPS = ['memo', 'alarm', 'sticker', 'character', 'find'];
const safeId = value => (typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value) ? value : 'other');

function createUsage({ origin, profile, post = fetch }) {
  let endpoint;
  try {
    const url = new URL('/usage', origin);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')) endpoint = url;
  } catch { /* Collection stays off until a server is configured. */ }
  let client, enabled = false, launched = false, character;
  const session = Math.floor(Date.now() / 1000);
  const written = new Set(), alarms = new Set(), fired = new Set(), doneAlarms = new Set(), stickers = new Set();
  const tutorial = { started: 0, steps: new Set(), completed: 0, skipped: 0 };
  const hasText = n => [n.title, n.text].some(value => typeof value === 'string' && value.trim());
  function track(name, params) {
    if (!enabled || !endpoint) return;
    try {
      if (!client) {
        const file = path.join(profile, 'usage-id');
        if (fs.existsSync(file)) client = fs.readFileSync(file, 'utf8').trim();
        if (!/^[0-9a-f-]{36}$/.test(client || '')) {
          const id = randomUUID();
          fs.writeFileSync(file, id, { mode: 0o600 });
          client = id;
        }
      }
      const body = { client, session, name };
      if (params) body.params = params;
      void post(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
    } catch { /* Analytics must never interrupt a local action. */ }
  }
  // 처음 본 항목은 기억만 하고(baseline), 그 뒤에 새로 생긴 것만 이벤트로 보낸다.
  function seen(set, key, baseline, send) {
    if (!key || set.has(key)) return;
    set.add(key);
    if (!baseline) send();
  }
  function observeTutorial(t, baseline) {
    if (!t || typeof t !== 'object' || !Number.isFinite(t.startedAt)) return;
    if (t.startedAt !== tutorial.started) {
      // 튜토리얼을 다시 시작하면 단계 기록도 새로 센다.
      Object.assign(tutorial, { started: t.startedAt, completed: 0, skipped: 0 });
      tutorial.steps.clear();
      if (!baseline) track('tutorial_start');
    }
    const done = t.done && typeof t.done === 'object' ? t.done : {};
    TUTORIAL_STEPS.forEach((step, index) => {
      if (done[step]) seen(tutorial.steps, step, baseline, () => track('tutorial_step', { step, step_index: index + 1 }));
    });
    if (Number.isFinite(t.completedAt) && !tutorial.completed) {
      tutorial.completed = t.completedAt;
      if (!baseline) track('tutorial_complete', { duration_sec: Math.max(0, Math.min(86400, Math.round((t.completedAt - t.startedAt) / 1000))) });
    }
    if (Number.isFinite(t.skippedAt) && !tutorial.skipped) {
      tutorial.skipped = t.skippedAt;
      if (!baseline) track('tutorial_skip', { step: TUTORIAL_STEPS.includes(t.skippedStep) ? t.skippedStep : 'other', steps_done: tutorial.steps.size });
    }
  }
  function observe(state, baseline) {
    enabled = state?.settings?.usageStats === true;
    if (enabled && !launched) { launched = true; track('desktop_app_open'); }
    for (const item of Array.isArray(state?.trash) ? state.trash : []) if (item?.note?.id) written.add(item.note.id);
    for (const note of Array.isArray(state?.notes) ? state.notes : []) {
      if (!note?.id) continue;
      if (!written.has(note.id) && hasText(note)) seen(written, note.id, baseline, () => track('memo_written'));
      for (const e of Array.isArray(note.events) ? note.events : []) {
        if (!e?.id || !e.alarm) continue;
        seen(alarms, e.id, baseline, () => track('alarm_created', { alarm_kind: e.repeat === 'daily' || e.repeat === 'weekly' ? 'repeat' : e.deadline ? 'deadline' : 'normal' }));
        if (e.fired && !e.missed) seen(fired, e.id, baseline, () => track('alarm_fired'));
        if (e.done) seen(doneAlarms, e.id, baseline, () => track('alarm_done'));
      }
      for (const st of Array.isArray(note.stickers) ? note.stickers : []) {
        if (st?.id) seen(stickers, st.id, baseline, () => track('sticker_added', { sticker_type: st.type === 'photo' ? 'photo' : 'stamp' }));
      }
    }
    const next = state?.settings?.character;
    if (typeof next === 'string') {
      if (character !== undefined && next !== character && !baseline) track('character_changed', { character: safeId(next) });
      character = next;
    }
    observeTutorial(state?.tutorial, baseline);
  }
  return { observe, petChanged: () => track('pet_changed') };
}

module.exports = { createUsage, TUTORIAL_STEPS };

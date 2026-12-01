// 앱이 보낼 수 있는 이벤트와 매개변수 허용 목록. 목록에 없는 이름이나 값은 거절한다.
// 메모 내용 같은 자유 텍스트가 GA4로 새지 않도록 값은 정해진 선택지·짧은 영문 id·작은 정수만 받는다.
const STEPS = ['memo', 'alarm', 'sticker', 'character', 'find', 'other'];
const enumOf = list => value => list.includes(value);
const intIn = (min, max) => value => Number.isSafeInteger(value) && value >= min && value <= max;
const shortId = value => typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value);
const events = {
  desktop_app_open: {},
  memo_written: {},
  pet_changed: {},
  alarm_created: { alarm_kind: enumOf(['normal', 'deadline', 'repeat']) },
  alarm_fired: {},
  alarm_done: {},
  sticker_added: { sticker_type: enumOf(['stamp', 'photo']) },
  character_changed: { character: shortId },
  tutorial_start: {},
  tutorial_step: { step: enumOf(STEPS), step_index: intIn(1, 10) },
  tutorial_complete: { duration_sec: intIn(0, 86400) },
  tutorial_skip: { step: enumOf(STEPS), steps_done: intIn(0, 10) },
};

function validParams(name, params) {
  if (params === undefined) return {};
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const schema = events[name], out = {};
  for (const [key, value] of Object.entries(params)) {
    if (!schema[key] || !schema[key](value)) return null;
    out[key] = value;
  }
  return out;
}

async function usageRoute(req, send, provider) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512) return send(413, { ok: false });
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); } catch {}
  const params = Object.hasOwn(events, data?.name ?? '') ? validParams(data.name, data.params) : null;
  if (!params || typeof data.client !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.client) ||
      !Number.isSafeInteger(data.session) || data.session <= 0) return send(400, { ok: false });
  const { GA4_MEASUREMENT_ID, GA4_API_SECRET } = process.env;
  if (!GA4_MEASUREMENT_ID || !GA4_API_SECRET) return send(503, { ok: false });
  const url = new URL('https://www.google-analytics.com/mp/collect');
  url.searchParams.set('measurement_id', GA4_MEASUREMENT_ID);
  url.searchParams.set('api_secret', GA4_API_SECRET);
  const result = await provider(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: data.client, events: [{ name: data.name, params: { ...params, session_id: data.session, engagement_time_msec: 1 } }] }) });
  return send(result.ok ? 200 : 502, { ok: result.ok });
}

module.exports = { usageRoute, events };

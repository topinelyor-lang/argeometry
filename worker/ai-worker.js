// Сервер ИИ-сканера ARgeometry (Cloudflare Worker).
//
// Сканер присылает кадр (полосу из рамки или фото страницы), сервер спрашивает Gemini, а если тот занят или
// не ответил — Groq, и возвращает JSON: какое тело и какие числа задачи. Проверяет ответ уже приложение (app/ai.js).
//
// Ключи — только в секретах воркера (gemini и groq; годятся и имена GEMINI_KEY, GROQ_KEY). В браузер и в репозиторий они не попадают.
// Подсказки и модели сервер берёт с сайта (app/ai-config.json, раз в минуту), поэтому их можно менять без нового деплоя.
// Запросы принимаются только со страниц приложения; с одного адреса — не больше PER_MIN в минуту.

const SITE = 'https://topinelyor-lang.github.io';
const CONFIG_URL = SITE + '/argeometry/ai-config.json';
const ORIGINS = [SITE, 'http://localhost:8765', 'http://127.0.0.1:8765'];
const MAX_IMAGE = 4000000;   // символов base64, около 3 МБ
const PER_MIN = 30;
const CODE = 3;                                  // версия кода: видна по адресу сервера, так легко понять, что задеплоено
const BUDGET = { strip: 22000, page: 55000 };    // сколько всего ждать ответа ИИ (сканер ждёт 25 и 60 с)

const KEY = { gemini: ['gemini', 'GEMINI_KEY'], groq: ['groq', 'GROQ_KEY'] };
const keyOf = (env, name) => (KEY[name] || []).map(k => String(env[k] ?? '').trim()).find(Boolean) || '';

// ---------- настройки с сайта ----------
let cfg = null, cfgAt = 0;
async function config(env) {
  if (cfg && Date.now() - cfgAt < 60000) return cfg;
  try {
    const r = await fetch((env.CONFIG_URL || CONFIG_URL) + '?m=' + Math.floor(Date.now() / 60000), { cf: { cacheTtl: 60 } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    cfg = build(await r.json());
    cfgAt = Date.now();
  } catch (e) {
    if (!cfg) throw e;          // сайт недоступен — работаем на прошлых настройках
  }
  return cfg;
}
// Подсказки хранятся строками-массивами с подстановками {{LIST}} и {{RULES}} — так их удобно править.
function build(c) {
  const lines = v => Array.isArray(v) ? v.join('\n') : String(v || '');
  const list = (c.catalog || []).map(([k, n, f]) => `${k} — ${n}: ${f}`).join('\n');
  const rules = lines(c.rules).replace('{{LIST}}', list);
  const prompts = {};
  for (const [mode, p] of Object.entries(c.prompts || {})) prompts[mode] = lines(p).replace('{{RULES}}', rules);
  return { prompts, providers: c.providers || [] };
}

// ---------- защита от чужих и от потока запросов ----------
const seen = new Map();
function tooMany(ip) {
  const m = Math.floor(Date.now() / 60000), e = seen.get(ip);
  if (!e || e.m !== m) { if (seen.size > 5000) seen.clear(); seen.set(ip, { m, n: 1 }); return false; }
  return ++e.n > PER_MIN;
}
const headers = origin => ({
  'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin',
});
const reply = (body, status, h = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...h } });

// ---------- провайдеры ----------
async function post(url, hdrs, body, timeout) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdrs }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || j.message || 'HTTP ' + r.status), { status: r.status });
  return j;
}

const CALL = {
  async gemini(key, model, prompt, image, mime, p, extra, timeout) {
    const hdrs = { 'x-goog-api-key': key, ...(p.headers || {}) };
    if ((p.api || 'interactions') === 'interactions') {
      const j = await post('https://generativelanguage.googleapis.com/v1beta/interactions', hdrs, {
        model,
        input: [{ type: 'text', text: prompt }, { type: 'image', data: image, mime_type: mime }],
        response_format: { type: 'text', mime_type: 'application/json' },
        ...extra,
      }, timeout);
      if (typeof j.output_text === 'string' && j.output_text.trim()) return j.output_text;
      const outs = Array.isArray(j.outputs) ? j.outputs : [];
      const t = outs.filter(o => o && o.type === 'text').map(o => typeof o.text === 'string' ? o.text : (o.content || []).map(c => c.text || '').join('')).join('');
      if (t.trim()) return t;
      throw new Error('empty');
    }
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, hdrs, {
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: image } }] }],
      generationConfig: { responseMimeType: 'application/json' },
      ...extra,
    }, timeout);
    const t = (j.candidates?.[0]?.content?.parts || []).filter(x => !x.thought && typeof x.text === 'string').map(x => x.text).join('');
    if (t.trim()) return t;
    throw new Error('empty');
  },

  async groq(key, model, prompt, image, mime, p, extra, timeout) {
    const j = await post('https://api.groq.com/openai/v1/chat/completions', { Authorization: 'Bearer ' + key }, {
      model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${image}` } }] }],
      response_format: { type: 'json_object' },
      ...extra,
    }, timeout);
    const t = j.choices?.[0]?.message?.content;
    if (typeof t === 'string' && t.trim()) return t;
    throw new Error('empty');
  },
};

// Ответ модели → объект. Модели иногда оборачивают JSON в ```json … ``` или добавляют слова вокруг.
function parse(text) {
  const s = String(text).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  try { const o = JSON.parse(s); if (o && typeof o === 'object') return o; } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { const o = JSON.parse(s.slice(a, b + 1)); if (o && typeof o === 'object') return o; }
  throw new Error('invalid_json');
}

// Слияние настроек: вложенные объекты (generation_config) дополняются, а не заменяются.
function merge(...xs) {
  const out = {};
  for (const x of xs) for (const [k, v] of Object.entries(x || {}))
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? merge(out[k], v) : v;
  return out;
}
// Модель в настройках — строка или { id, extra, byMode, timeout }. timeout — число или { strip, page }.
const modelOf = x => typeof x === 'string' ? { id: x } : x || {};
const timeoutOf = (t, mode) => typeof t === 'number' ? t : t?.[mode];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = ORIGINS.concat(String(env.EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean));
    if (req.method === 'GET' && !origin) return reply({ ok: true, service: 'argeometry-ai', code: CODE, providers: Object.keys(KEY).filter(n => keyOf(env, n)) }, 200);
    if (!allowed.includes(origin)) return reply({ ok: false, error: 'forbidden' }, 403);
    const h = headers(origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return reply({ ok: false, error: 'method' }, 405, h);
    if (tooMany(req.headers.get('CF-Connecting-IP') || '?')) return reply({ ok: false, error: 'rate' }, 429, h);

    let body;
    try { body = await req.json(); } catch { return reply({ ok: false, error: 'bad_request' }, 400, h); }
    const { mode, image, mime = 'image/jpeg', provider, model: only } = body || {};
    if (!['strip', 'page'].includes(mode) || typeof image !== 'string' || !image || image.length > MAX_IMAGE
      || !/^image\/(jpeg|png|webp)$/.test(mime) || !/^[A-Za-z0-9+/]+=*$/.test(image))
      return reply({ ok: false, error: 'bad_request' }, 400, h);

    let c;
    try { c = await config(env); } catch { return reply({ ok: false, error: 'config' }, 502, h); }
    const prompt = c.prompts[mode];
    if (!prompt) return reply({ ok: false, error: 'config' }, 502, h);

    // По порядку из настроек. provider и model в запросе — для проверочной страницы: выбрать можно лишь из настроенных.
    let list = c.providers.filter(p => CALL[p.name] && keyOf(env, p.name));
    if (provider) list = list.filter(p => p.name === provider);
    const tried = [], start = Date.now();
    for (const p of list) {
      for (const m of (p.models || []).map(modelOf)) {
        if (!m.id || (only && m.id !== only)) continue;
        const left = BUDGET[mode] - (Date.now() - start);
        if (left < 1500) break;
        const timeout = Math.min(timeoutOf(m.timeout ?? p.timeout, mode) || 20000, left);
        const extra = merge(p.extra, p.byMode?.[mode], m.extra, m.byMode?.[mode]);
        const t0 = Date.now();
        try {
          const data = parse(await CALL[p.name](keyOf(env, p.name), m.id, prompt, image, mime, p, extra, timeout));
          return reply({ ok: true, provider: p.name, model: m.id, ms: Date.now() - t0, data, tried }, 200, h);
        } catch (e) {
          const status = e.status || 0;
          tried.push({ provider: p.name, model: m.id, status, error: String(e.message || e).slice(0, 200), ms: Date.now() - t0 });
          if (status === 401 || status === 403) break;   // ключ не подходит — дальше другой провайдер
          // занята, нет такой модели, не успела, ответила не JSON — пробуем следующую модель
        }
      }
    }
    const busy = tried.some(t => t.status === 429 || t.status === 503);   // все заняты — сканер подождёт
    return reply({ ok: false, error: busy ? 'busy' : list.length ? 'upstream' : 'no_provider', tried }, busy ? 429 : 502, h);
  },
};

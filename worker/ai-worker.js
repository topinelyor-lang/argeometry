// Сервер ИИ-сканера ARgeometry (Cloudflare Worker).
//
// Сканер присылает кадр (полосу из рамки или фото страницы), сервер спрашивает Gemini, а если тот занят или
// не ответил — Groq, и возвращает JSON: какое тело и какие числа задачи. Проверяет ответ уже приложение (app/ai.js).
//
// Ключи — только в секретах воркера (GEMINI_KEY, GROQ_KEY). В браузер и в репозиторий они не попадают.
// Подсказки и модели сервер берёт с сайта (app/ai-config.json), поэтому их можно менять без нового деплоя.
// Запросы принимаются только со страниц приложения; с одного адреса — не больше PER_MIN в минуту.

const SITE = 'https://topinelyor-lang.github.io';
const CONFIG_URL = SITE + '/argeometry/ai-config.json';
const ORIGINS = [SITE, 'http://localhost:8765', 'http://127.0.0.1:8765'];
const MAX_IMAGE = 4000000;   // символов base64, около 3 МБ
const PER_MIN = 30;

const KEY = { gemini: 'GEMINI_KEY', groq: 'GROQ_KEY' };

// ---------- настройки с сайта ----------
let cfg = null, cfgAt = 0;
async function config(env) {
  if (cfg && Date.now() - cfgAt < 300000) return cfg;
  try {
    const r = await fetch(env.CONFIG_URL || CONFIG_URL, { cf: { cacheTtl: 300 } });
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
  async gemini(key, model, prompt, image, mime, p, extra) {
    const hdrs = { 'x-goog-api-key': key, ...(p.headers || {}) };
    if ((p.api || 'interactions') === 'interactions') {
      const j = await post('https://generativelanguage.googleapis.com/v1beta/interactions', hdrs, {
        model,
        input: [{ type: 'text', text: prompt }, { type: 'image', data: image, mime_type: mime }],
        response_format: { type: 'text', mime_type: 'application/json' },
        ...extra,
      }, p.timeout || 20000);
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
    }, p.timeout || 20000);
    const t = (j.candidates?.[0]?.content?.parts || []).filter(x => !x.thought && typeof x.text === 'string').map(x => x.text).join('');
    if (t.trim()) return t;
    throw new Error('empty');
  },

  async groq(key, model, prompt, image, mime, p, extra) {
    const j = await post('https://api.groq.com/openai/v1/chat/completions', { Authorization: 'Bearer ' + key }, {
      model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${image}` } }] }],
      response_format: { type: 'json_object' },
      ...extra,
    }, p.timeout || 20000);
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

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = ORIGINS.concat(String(env.EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean));
    if (req.method === 'GET' && !origin) return reply({ ok: true, service: 'argeometry-ai', providers: Object.keys(KEY).filter(n => env[KEY[n]]) }, 200);
    if (!allowed.includes(origin)) return reply({ ok: false, error: 'forbidden' }, 403);
    const h = headers(origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return reply({ ok: false, error: 'method' }, 405, h);
    if (tooMany(req.headers.get('CF-Connecting-IP') || '?')) return reply({ ok: false, error: 'rate' }, 429, h);

    let body;
    try { body = await req.json(); } catch { return reply({ ok: false, error: 'bad_request' }, 400, h); }
    const { mode, image, mime = 'image/jpeg', provider } = body || {};
    if (!['strip', 'page'].includes(mode) || typeof image !== 'string' || !image || image.length > MAX_IMAGE
      || !/^image\/(jpeg|png|webp)$/.test(mime) || !/^[A-Za-z0-9+/]+=*$/.test(image))
      return reply({ ok: false, error: 'bad_request' }, 400, h);

    let c;
    try { c = await config(env); } catch { return reply({ ok: false, error: 'config' }, 502, h); }
    const prompt = c.prompts[mode];
    if (!prompt) return reply({ ok: false, error: 'config' }, 502, h);

    // По порядку из настроек; provider в запросе — только для проверочной страницы, выбрать можно лишь из настроенных.
    let list = c.providers.filter(p => CALL[p.name] && env[KEY[p.name]]);
    if (provider) list = list.filter(p => p.name === provider);
    const tried = [];
    for (const p of list) {
      const extra = { ...(p.extra || {}), ...(p.byMode?.[mode] || {}) };
      for (const model of p.models || []) {
        const t0 = Date.now();
        try {
          const data = parse(await CALL[p.name](env[KEY[p.name]], model, prompt, image, mime, p, extra));
          return reply({ ok: true, provider: p.name, model, ms: Date.now() - t0, data, tried }, 200, h);
        } catch (e) {
          const status = e.status || 0;
          tried.push({ provider: p.name, model, status, error: String(e.message || e).slice(0, 200), ms: Date.now() - t0 });
          if (status === 404 || (status === 400 && /model/i.test(e.message))) continue;   // такой модели нет — следующая модель
          break;                                                                            // занят, ключ, сбой — следующий провайдер
        }
      }
    }
    const busy = tried.some(t => t.status === 429);
    return reply({ ok: false, error: busy ? 'busy' : list.length ? 'upstream' : 'no_provider', tried }, busy ? 429 : 502, h);
  },
};

// Распознавание кадра через ИИ. Кадр уходит на наш сервер (worker/ai-worker.js на Cloudflare), тот спрашивает модели
// из ai-config.json (сейчас Groq), и отвечает JSON: какое тело и какие числа задачи. Ключи ИИ есть только на сервере.
// Подсказки для ИИ и список тел с формулами — в ai-config.json, сервер берёт их оттуда.
//
// Пока адрес сервера не задан или сервер не отвечает, сканер читает сам — Tesseract'ом в телефоне.
// Ответ принимаем, только если такое тело есть в списке и числа похожи на размеры, — придумать фигуру по мутному пятну ИИ не может.
{
const TB = () => window.TEXTBOOK;

// Адрес сервера ИИ (его даёт Cloudflare после деплоя, вида https://….workers.dev). Пусто — ИИ выключен.
// Для проверки другого сервера на своём телефоне: localStorage['argeometry-ai'] = адрес, или 'off', чтобы выключить ИИ.
const SERVER = 'https://argeometry-ai.elyorbaxtiyorovgithub.workers.dev/';
const ENDPOINT = (() => { try { const v = localStorage.getItem('argeometry-ai'); return v == null ? SERVER : v === 'off' ? '' : v; } catch { return SERVER; } })();

// Тела, которые ИИ может назвать (те же ключи, что в ai-config.json).
const KEYS = new Set(['cube', 'box', 'slant', 'prism4', 'prism3', 'prism', 'pyramid', 'pyr3', 'tetra', 'octa', 'dodeca', 'icosa',
  'cylinder', 'cone', 'frustum', 'sphere', 'torus', 'ellipsoid', 'parab', 'hyper']);

const API = { readStrip, readPage };
function get() { return Promise.resolve(ENDPOINT ? API : null); }

// Картинка → base64 без префикса data:.
function b64(blob) {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
}

// Фото с камеры телефона бывает 12 Мп и 5 МБ: столько ИИ не нужно, а отправка по мобильному интернету долгая.
async function shrink(blob, long = 2000) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, long / Math.max(bmp.width, bmp.height));
  if (k === 1 && blob.size < 2.5e6 && /jpeg|png|webp/.test(blob.type)) { bmp.close?.(); return blob; }
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9));
}

// Один запрос к серверу. Ошибки — объектом {code}: cancelled, timeout, network, busy, rate, upstream, invalid_json…
async function ask(mode, blob, { signal, provider, timeout = 30000 } = {}) {
  const image = await b64(blob);
  const t = AbortSignal.timeout(timeout);
  const sig = signal && AbortSignal.any ? AbortSignal.any([signal, t]) : (signal || t);
  let r;
  try {
    r = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: sig,
      body: JSON.stringify({ mode, image, mime: blob.type || 'image/jpeg', ...(provider ? { provider } : {}) }) });
  } catch (e) {
    throw { code: signal?.aborted ? 'cancelled' : t.aborted ? 'timeout' : 'network' };
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw { code: j?.error || 'http_' + r.status, status: r.status, tried: j?.tried };
  return j;      // { data, provider, model, ms }
}

// Число, которое похоже на размер в сантиметрах.
const num = v => { const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; return Number.isFinite(n) && n > 0 && n < 10000 ? n : null; };
function quants(q) {
  const out = { c: {} };
  if (!q || typeof q !== 'object') return out;
  for (const k of ['edge', 'side', 'h', 'l', 'r', 'D']) { const v = num(q[k]); if (v != null) out[k] = v; }
  // ИИ иногда пишет привычные буквы: a — сторона основания (у куба — ребро), R — радиус, d — диаметр.
  if (out.side == null && out.edge == null && num(q.a) != null) out.side = num(q.a);
  if (out.r == null && num(q.R) != null) out.r = num(q.R);
  if (out.D == null && num(q.d) != null) out.D = num(q.d);
  const pair = (v, n) => Array.isArray(v) && v.length === n && v.every(x => num(x) != null) ? v.map(num) : null;
  const RR = pair(q.RR, 2), abc = pair(q.abc, 3);
  if (RR) out.RR = RR[0] >= RR[1] ? RR : [RR[1], RR[0]];
  if (abc) out.abc = abc;
  return out;
}

// Числа задачи принимаем, только если они есть в той строке, которую ИИ прочитал. В рамку попадают и соседние
// строки, и ИИ бывает, что берёт числа из задачи ниже: тогда у формулы «S = 4πR²» оказался бы чужой радиус.
function ownNumbers(q, read) {
  const seen = new Set((read.match(/\d+(?:[.,]\d+)?/g) || []).map(x => parseFloat(x.replace(',', '.'))));
  const out = { c: {} };
  for (const [k, v] of Object.entries(q)) {
    if (k === 'c') continue;
    if (Array.isArray(v) ? v.every(x => seen.has(x)) : seen.has(v)) out[k] = v;
  }
  return out;
}

// Ответ ИИ → находка в том же виде, что даёт разбор текста Tesseract'а (TEXTBOOK.analyze).
function toHit(o, y = 0.5) {
  if (!o || typeof o !== 'object' || !KEYS.has(o.key)) return null;
  const b = TB().byKey[o.key];
  if (!b) return null;
  const full = String(o.read ?? '').replace(/\s+/g, ' ').trim();
  const pr = TB().params(o.key, ownNumbers(quants(o.q), full));
  const read = full.slice(0, 160);
  // Номер задачи — только если он есть в прочитанной строке, а не в соседней.
  const t = o.task != null ? String(o.task).trim() : '';
  const task = /^\d{1,4}[а-я]?$/i.test(t) && new RegExp(`(^|[^\\d])${t}([^\\d]|$)`, 'i').test(full) ? t : '';
  const pos = Number.isFinite(+o.y) ? Math.min(1, Math.max(0, +o.y)) : y;
  return { key: o.key, name: b.name, p: pr?.p, note: pr?.note || '', task, ev: new Set([`ИИ прочитал «${read}»`]), pos, fpos: pos, read };
}

// Узкая полоса из рамки живого сканера → одна находка или null.
async function readStrip(blob, signal, provider) {
  const j = await ask('strip', blob, { signal, provider, timeout: 25000 });
  return { hit: toHit(j.data), read: String(j.data?.read ?? ''), via: j.provider, model: j.model, ms: j.ms, data: j.data };
}

// Фото страницы → все находки сверху вниз.
async function readPage(blob, signal, provider) {
  const j = await ask('page', await shrink(blob), { signal, provider, timeout: 60000 });
  const items = Array.isArray(j.data?.items) ? j.data.items : [];
  const seen = new Set(), hits = [];
  for (const it of items) {
    const h = toHit(it);
    if (!h) continue;
    const id = h.key + JSON.stringify(h.p || {}) + h.task;
    if (!seen.has(id)) { seen.add(id); hits.push(h); }
  }
  return { hits: hits.sort((a, b) => a.pos - b.pos), read: items.map(it => String(it?.read ?? '')).filter(Boolean).join('\n'), via: j.provider };
}

// Что сказать ученику, если ИИ не ответил. off — сервер недоступен, дальше читаем сами; pause — ИИ перегружен.
function why(e) {
  switch (e?.code) {
    case 'cancelled': return { msg: '' };
    case 'network': case 'timeout': case 'forbidden': case 'no_provider': case 'config': case 'bad_request': case 'http_404':
      return { msg: navigator.onLine ? 'Сервер ИИ не отвечает — дальше сканер читает сам.' : 'Нет интернета — дальше сканер читает сам.', off: true };
    case 'busy': case 'rate': return { msg: 'ИИ сейчас перегружен. Подождите немного или нажмите «Спросить ИИ».', pause: true };
    case 'invalid_json': return { msg: 'ИИ ответил непонятно. Наведите рамку ещё раз.' };
    default: return { msg: 'ИИ сейчас не ответил. Наведите рамку ещё раз или нажмите «Спросить ИИ».' };
  }
}

window.AI = { get, readStrip, readPage, toHit, why, ask, ENDPOINT };
}

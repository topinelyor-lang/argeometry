// «Формула → фигура»: библиотека формул, правка формулы, параметры, сканер QR-карточек.
// Фигура строится в браузере (formula-core.js) и показывается тем же <model-viewer>, что и остальные тела.
// AR — через WebXR (Chrome на Android): модель собрана на лету, поэтому Scene Viewer её открыть не может.
{
const FC = window.FORMULA_CORE, CARDS = window.FORMULA_CARDS, TYPES = window.FORMULA_TYPES;
const C = window.CONTENT, M = window.MODELS;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = FC.fmt;
const byId = Object.fromEntries(CARDS.map(c => [c.id, c]));
const PREFIX = { rev: 'f(x) =', impl: '', graph: 'z =' };
const KEYS = [['²', '²'], ['³', '³'], ['^', 'xⁿ'], ['√(', '√'], ['π', 'π'], ['|', '| |'], ['≤', '≤'], ['≥', '≥'], [' и ', 'и'], ['(', '('], [')', ')'], ['·', '·']];
const SYNTAX = [
  'Степень: x^2 или x², x^n. Корень: √(…) или sqrt(…). Модуль: |x|. Число π: π или pi.',
  'Знак умножения можно не писать: 2x, πr², 3(x + 1).',
  'Функции: sin, cos, tg, √, abs, exp, ln, min, max.',
  'Неравенства: ≤ (или <=), ≥, <, >. Между ними «и» (пересечение) или «или» (объединение).',
  'Новая буква (например, k) сама становится параметром с ползунком.',
  'Дробная часть пишется через точку: 2.5.',
];

M.formula = { custom: true, thumb: '<svg viewBox="0 0 100 100" aria-hidden="true"><path class="h" d="M12 88H92M12 88V8"/><path class="v" d="M12 72C26 18 40 18 50 48S74 86 90 22"/><path class="x" d="M62 14 78 30M78 14 62 30"/></svg>' };
C.groups.push({ title: 'Конструктор', items: ['formula'] });
C.bodies.formula = {
  name: 'Формула → фигура',
  lead: 'Наведите камеру на формулу или задачу в учебнике — фигура появится прямо в камере и встанет на стол в AR. Можно выбрать формулу из списка или отсканировать карточку с QR-кодом.',
  dims: 'размеры как в формуле, 1 единица = 1 см',
  get formulas() { const c = cardOf(); return c?.exact ? Object.entries(c.exact).map(([k, [f]]) => [k === 'V' ? 'Объём' : 'Площадь', f]) : [['Формула', FC.pretty(F.f || '')]]; },
  facts: [],
  render: tab => renderStudy(tab),
  quiz: [
    ['Какое тело задаёт неравенство x² + y² + z² ≤ 25?', ['куб', 'шар радиуса 5', 'шар радиуса 25', 'цилиндр'], 1, 'x² + y² + z² — квадрат расстояния до начала координат, оно не больше 5² = 25.'],
    ['Прямую y = 3 (x от 0 до 10) вращают вокруг оси x. Что получится?', ['конус', 'цилиндр с r = 3 и h = 10', 'шар', 'круг'], 1, 'Каждая точка прямой рисует окружность радиуса 3, а длина отрезка — высота.'],
    ['Какое тело задаёт |x| + |y| + |z| ≤ 1?', ['куб', 'октаэдр', 'тетраэдр', 'шар'], 1, 'В каждом октанте это x + y + z ≤ 1 — тетраэдр, а восемь тетраэдров дают октаэдр.'],
    ['Что означает «и» между двумя неравенствами?', ['объединение тел', 'пересечение тел', 'разность тел', 'ничего'], 1, 'Точка должна удовлетворять обоим неравенствам сразу, то есть лежать в обоих телах.'],
    ['Почему объём тела вращения равен π·∫f(x)²dx?', ['так договорились', 'тело — сумма тонких дисков площадью π·f(x)²', 'это площадь кривой', 'это длина кривой'], 1, 'Сечение тела плоскостью x = const — круг радиуса f(x), его площадь π·f(x)².'],
  ],
};

const F = { card: null, type: null, f: '', a: '0', b: '1', Lexpr: null, Lauto: true, L: 15, params: {}, meta: {}, shown: [],
  seq: 0, url: null, built: null, flash: '', focus: 'fxF' };

function cardOf() { return F.card ? byId[F.card] : null; }
const cardF = c => FC.stripPrefix(c.type, c.f).trim();
function pristine() {
  const c = cardOf();
  return !!c && cardF(c) === F.f.trim() && (c.type !== 'rev' || (c.a === F.a.trim() && c.b === F.b.trim()));
}

function load(c) {
  Object.assign(F, { card: c.id, type: c.type, f: cardF(c), a: c.a || '0', b: c.b || '1', Lexpr: c.L || null, Lauto: true, params: {}, meta: {} });
  for (const [k, label, v, min, max, step, unit] of c.params) { F.params[k] = v; F.meta[k] = { label, min, max, step, unit }; }
}

function fromQuery(q) {
  const u = new URLSearchParams(q || '');
  const c = byId[u.get('c')];
  if (c) load(c);
  else if (u.get('f') && FC.VARS[u.get('t')]) {
    Object.assign(F, { card: null, type: u.get('t'), a: '0', b: '10', Lexpr: null, Lauto: true, params: {}, meta: {} });
  } else if (!F.type) load(byId.sphere);
  else return false;
  if (u.has('f')) F.f = FC.stripPrefix(F.type, u.get('f')).trim();
  if (u.has('a')) F.a = u.get('a');
  if (u.has('b')) F.b = u.get('b');
  for (const [k, v] of u) if (k.startsWith('p.') && Number.isFinite(+v)) F.params[k.slice(2)] = +v;
  if (u.has('L') && +u.get('L') > 0) { F.L = +u.get('L'); F.Lauto = false; }
  return true;
}

function toQuery() {
  const u = new URLSearchParams(), c = cardOf();
  if (c) u.set('c', c.id); else u.set('t', F.type);
  if (!c || cardF(c) !== F.f.trim()) u.set('f', F.f.trim());
  if (F.type === 'rev' && (!c || c.a !== F.a || c.b !== F.b)) { u.set('a', F.a); u.set('b', F.b); }
  const defs = c ? Object.fromEntries(c.params.map(p => [p[0], p[2]])) : {};
  for (const k of F.shown) if (defs[k] !== F.params[k]) u.set('p.' + k, F.params[k]);
  if (!F.Lauto) u.set('L', F.L);
  return u.toString();
}

// Параметры — все свободные буквы формулы и границ. Новая буква получает ползунок.
function syncParams() {
  const vars = FC.VARS[F.type], srcs = [FC.stripPrefix(F.type, F.f)];
  if (F.type === 'rev') srcs.push(F.a, F.b);
  if (F.Lauto && F.Lexpr) srcs.push(F.Lexpr);
  const names = [];
  for (const s of srcs) for (const n of FC.freeNames(s, s === srcs[0] ? vars : [])) if (!names.includes(n)) names.push(n);
  const bad = names.find(n => ['x', 'y', 'z'].includes(n));
  if (bad) throw new FC.FormulaError(F.type === 'rev' ? `В f(x) есть только переменная x, а «${bad}» — нет` : F.type === 'graph' ? `В z = f(x, y) нет переменной «${bad}»` : `«${bad}» нельзя использовать в границах`);
  for (const n of names) if (!(n in F.params)) { F.params[n] = 5; F.meta[n] = { label: `Параметр ${n}`, min: 0, max: 30, step: 0.5, unit: '' }; }
  const order = Object.keys(F.meta).filter(k => names.includes(k));
  const shown = order.concat(names.filter(n => !order.includes(n)));
  if (shown.join() !== F.shown.join()) { F.shown = shown; renderParams(); }
}

function autoL() {
  if (F.Lexpr) return FC.evalConst(F.Lexpr, F.params);
  return F.L || (F.type === 'graph' ? 10 : 15);
}

// ---------- построение ----------
let tDraft = 0, tFull = 0;
function schedule() {
  clearTimeout(tDraft); clearTimeout(tFull);
  tDraft = setTimeout(() => rebuild(false, false), 90);
  tFull = setTimeout(() => rebuild(true, false), 550);
}

function title() {
  const c = cardOf();
  return pristine() ? c.name : c ? `${c.name} (изменена)` : 'Своя формула';
}

function formulaLine() {
  if (F.type === 'rev') return `f(x) = ${FC.pretty(F.f)}, x от ${FC.pretty(F.a)} до ${FC.pretty(F.b)}`;
  return (F.type === 'graph' ? 'z = ' : '') + FC.pretty(F.f);
}

function paramLine() {
  const ps = F.shown.map(k => `${k} = ${fmt(F.params[k], 2)}${F.meta[k]?.unit ? ' ' + F.meta[k].unit : ''}`);
  if (F.type === 'graph') ps.push(`x и y от −${fmt(F.L)} до ${fmt(F.L)} см`);
  return ps.join(' · ');
}

function exactRows() {
  const c = cardOf();
  if (!pristine() || !c.exact) return [];
  return Object.entries(c.exact).map(([k, [f, fn]]) => [k, f, fn(F.params)]);
}

function plateLines(info) {
  const lines = [[formulaLine(), 'formula']];
  const pl = paramLine();
  if (pl) lines.push([pl, 'muted']);
  const ex = Object.fromEntries(exactRows().map(([k, f, v]) => [k, [f, v]]));
  if (info.vol != null) {
    lines.push([`V ≈ ${fmt(info.vol)} см³`, 'key']);
    if (ex.V) lines.push([`${ex.V[0]}${ex.V[0].includes(',') ? ' →' : ' ='} ${fmt(ex.V[1])} см³`, 'text']);
    else if (F.type === 'rev') lines.push([`π·∫f(x)²dx = ${fmt(info.integral)} см³`, 'text']);
  } else lines.push([`Площадь поверхности ≈ ${fmt(info.area)} см²`, 'key']);
  lines.push([info.scale < 1 ? `Модель уменьшена в ${fmt(1 / info.scale)} раза, чтобы поместиться на столе` : 'Масштаб 1 : 1 — единица формулы = 1 см', 'muted']);
  return lines;
}

function viewOf(res) { return window.ARGEO.S.look.info && res.viewInfo ? { ...res.viewInfo, wide: true } : res.view; }

async function rebuild(quality, fresh) {
  const seq = ++F.seq;
  let res;
  try {
    syncParams();
    if (F.type !== 'rev') { if (F.Lauto) F.L = autoL(); syncL(); }
    res = await FC.build({ type: F.type, f: F.f, a: F.a, b: F.b, L: F.L, params: { ...F.params }, title: title(), lines: plateLines }, quality);
  } catch (e) {
    if (seq !== F.seq) return;
    if (!(e instanceof FC.FormulaError)) console.error(e);
    showError(e instanceof FC.FormulaError ? e.message : `Не получилось построить фигуру: ${e.message}`);
    return;
  }
  if (seq !== F.seq || $('fx').hidden) return;
  showError('');
  const url = URL.createObjectURL(new Blob([res.glb], { type: 'model/gltf-binary' }));
  const old = F.url;
  F.url = url; F.built = res;
  window.ARGEO.showModel(url, viewOf(res), fresh);
  if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
  const sz = res.info.size.map(v => fmt(v)).join(' × ');
  C.bodies.formula.dims = res.info.scale < 1 ? `уменьшена в ${fmt(1 / res.info.scale)} раза` : `${sz} см`;
  renderOut(res.info);
  window.ARGEO.updateAR();
  if (quality) {
    history.replaceState(null, '', '#formula?' + toQuery());
    $('fxCard').href = 'cards.html#' + toQuery();
    if (window.ARGEO.S.tab !== 'quiz') window.ARGEO.renderPanel();
  }
}

function showError(msg) {
  const el = $('fxErr');
  el.textContent = msg;
  el.hidden = !msg;
  $('fxF').setAttribute('aria-invalid', msg ? 'true' : 'false');
}

function renderOut(info) {
  const rows = [], ex = exactRows();
  if (info.vol != null) {
    rows.push(['Объём (по сетке)', `${fmt(info.vol)} см³`]);
    const v = ex.find(r => r[0] === 'V');
    if (v) rows.push([`По формуле ${v[1]}`, `${fmt(v[2])} см³`, v[2] > 0 ? `расхождение ${fmt(Math.abs(info.vol - v[2]) / v[2] * 100, 2)}%` : '']);
    else if (F.type === 'rev') rows.push(['По формуле V = π·∫f(x)²dx', `${fmt(info.integral)} см³`]);
  }
  rows.push([info.vol != null ? 'Площадь поверхности (по сетке)' : 'Площадь поверхности', `${fmt(info.area)} см²`]);
  const s = ex.find(r => r[0] === 'S');
  if (s) rows.push([`По формуле ${s[1]}`, `${fmt(s[2])} см²`]);
  rows.push(['Размеры (ширина × глубина × высота)', `${info.size.map(v => fmt(v)).join(' × ')} см`]);
  $('fxOut').innerHTML = (F.flash ? `<p class="fx-flash">${esc(F.flash)}</p>` : '') +
    `<div class="fx-rows">${rows.map(([t, v, note]) => `<div><span>${esc(t)}</span><b>${esc(v)}</b>${note ? `<i>${esc(note)}</i>` : ''}</div>`).join('')}</div>` +
    (info.warn.length ? `<ul class="fx-warn">${info.warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
}

// ---------- форма ----------
function renderForm() {
  const c = cardOf(), t = TYPES[F.type];
  $('fx').innerHTML =
    `<div class="fx-act fx-top"><button type="button" class="fx-scan" id="fxBook">Сканировать учебник</button>` +
    `<button type="button" class="fx-btn" id="fxScan">QR-карточка</button></div>` +
    `<div class="fx-lib">${Object.entries(TYPES).map(([k, ty]) => `<div class="fx-g"><h3>${esc(ty.title)} <small>${esc(ty.short)}</small></h3><div class="fx-chips">` +
      CARDS.filter(x => x.type === k).map(x => `<button type="button" data-card="${x.id}" aria-pressed="${x.id === F.card}">${esc(x.name)}</button>`).join('') + '</div></div>').join('')}</div>` +
    `<div class="fx-form">` +
      `<p class="fx-type"><b>${esc(t.title)}:</b> ${esc(t.short)}${c ? ` · <button type="button" class="fx-link" id="fxReset">вернуть формулу «${esc(c.name)}»</button>` : ''}</p>` +
      `<label class="fx-line" for="fxF">${PREFIX[F.type] ? `<span>${PREFIX[F.type]}</span>` : ''}<input id="fxF" value="${esc(F.f)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="fxErr" aria-label="Формула"></label>` +
      (F.type === 'rev' ? `<div class="fx-range"><label>x от <input id="fxA" value="${esc(F.a)}" autocomplete="off" spellcheck="false"></label><label>до <input id="fxB" value="${esc(F.b)}" autocomplete="off" spellcheck="false"></label></div>` : '') +
      `<div class="fx-keys" aria-label="Символы">${KEYS.map(([ins, label]) => `<button type="button" data-ins="${esc(ins)}" aria-label="Вставить ${esc(label)}">${esc(label)}</button>`).join('')}</div>` +
      `<p class="fx-err" id="fxErr" role="alert" hidden></p>` +
      `<div class="fx-params" id="fxParams"></div>` +
    `</div>` +
    `<div class="fx-out" id="fxOut" aria-live="polite"></div>` +
    `<div class="fx-act"><a class="fx-btn" id="fxCard" href="cards.html" target="_blank" rel="noopener">Карточка этой формулы</a>` +
    `<a class="fx-btn" href="cards.html" target="_blank" rel="noopener">Все карточки для печати</a></div>`;
  F.shown = [];
}

function renderParams() {
  const box = $('fxParams');
  if (!box) return;
  const L = F.type === 'rev' ? '' : `<label class="fx-p"><span>${F.type === 'graph' ? 'x и y от −L до L' : 'Область: от −L до L'}${F.Lauto ? ' (авто)' : ''}</span>` +
    `<input type="range" id="fxL" min="2" max="40" step="0.5" value="${F.L}"><output id="fxLo">${fmt(F.L)} см</output></label>`;
  box.innerHTML = F.shown.map(k => {
    const m = F.meta[k], v = F.params[k];
    const lo = Math.min(m.min, v), hi = Math.max(m.max, v);
    return `<label class="fx-p"><span>${esc(m.label)}</span><input type="range" data-p="${k}" min="${lo}" max="${hi}" step="${m.step}" value="${v}">` +
      `<output>${k} = ${fmt(v, 2)}${m.unit ? ' ' + m.unit : ''}</output></label>`;
  }).join('') + L;
}

function syncL() {
  const el = $('fxL');
  if (!el) return;
  el.value = F.L;
  $('fxLo').textContent = `${fmt(F.L)} см`;
}

function insert(text) {
  const el = $(F.focus) || $('fxF'), s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? s;
  el.value = el.value.slice(0, s) + text + el.value.slice(e);
  el.focus();
  el.setSelectionRange(s + text.length, s + text.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function pickCard(id) {
  load(byId[id]);
  F.flash = '';
  renderForm();
  rebuild(true, true);
}

$('fx').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.card) pickCard(b.dataset.card);
  else if (b.dataset.ins != null) insert(b.dataset.ins);
  else if (b.id === 'fxReset') pickCard(F.card);
  else if (b.id === 'fxScan') openScanner();
  else if (b.id === 'fxBook') window.LIVE.open();
});
$('fx').addEventListener('focusin', e => { if (['fxF', 'fxA', 'fxB'].includes(e.target.id)) F.focus = e.target.id; });
$('fx').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'fxF') F.f = t.value;
  else if (t.id === 'fxA') F.a = t.value;
  else if (t.id === 'fxB') F.b = t.value;
  else if (t.id === 'fxL') { F.L = +t.value; F.Lauto = false; $('fxLo').textContent = `${fmt(F.L)} см`; t.previousElementSibling.textContent = F.type === 'graph' ? 'x и y от −L до L' : 'Область: от −L до L'; }
  else if (t.dataset.p) {
    const k = t.dataset.p, m = F.meta[k];
    F.params[k] = +t.value;
    t.nextElementSibling.textContent = `${k} = ${fmt(+t.value, 2)}${m.unit ? ' ' + m.unit : ''}`;
  } else return;
  F.flash = '';
  schedule();
});

// ---------- сканер QR-карточек ----------
const SC = { stream: null, timer: 0, det: null };

async function openScanner() {
  const dlg = $('scan'), msg = $('scanMsg');
  if (!dlg.open) dlg.showModal();
  msg.textContent = 'Включаю камеру…';
  if (!('BarcodeDetector' in window)) {
    msg.textContent = 'Этот браузер не умеет читать QR-коды. Сканер работает в Chrome на Android. Ещё можно навести обычную камеру телефона на карточку: откроется эта страница с формулой.';
    return;
  }
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats?.();
    if (formats && !formats.includes('qr_code')) throw Object.assign(new Error('qr'), { name: 'NoQR' });
    SC.det = new window.BarcodeDetector({ formats: ['qr_code'] });
    SC.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) {
    msg.textContent = e.name === 'NotAllowedError' ? 'Нет доступа к камере. Разрешите камеру для этого сайта и нажмите «Сканировать карточку» ещё раз.'
      : e.name === 'NoQR' ? 'На этом устройстве распознавание QR-кодов недоступно.' : 'Камера недоступна на этом устройстве.';
    return;
  }
  if (!dlg.open) { stopScanner(); return; }
  const v = $('scanVideo');
  v.srcObject = SC.stream;
  await v.play().catch(() => {});
  msg.textContent = 'Наведите камеру на QR-код карточки.';
  const tick = async () => {
    if (!SC.stream) return;
    try {
      for (const code of await SC.det.detect(v)) if (useCode(code.rawValue)) return;
    } catch { /* кадр ещё не готов */ }
    SC.timer = setTimeout(tick, 180);
  };
  tick();
}

function stopScanner() {
  clearTimeout(SC.timer);
  SC.stream?.getTracks().forEach(t => t.stop());
  SC.stream = null;
  const v = $('scanVideo');
  if (v) v.srcObject = null;
}

function useCode(text) {
  const i = String(text).indexOf('#formula');
  if (i < 0) { $('scanMsg').textContent = 'Это не карточка ARgeometry. Наведите камеру на QR-код с карточки.'; return false; }
  stopScanner();
  $('scan').close();
  navigator.vibrate?.(60);
  go(text.slice(i).split('?')[1] || '', () => `Карточка распознана: «${title()}». Нажмите «Смотреть в AR», чтобы поставить фигуру на стол.`);
  return true;
}

// Открыть формулу с сообщением над результатом (после сканера карточки или учебника).
function go(q, flash) {
  fromQuery(q);
  F.flash = typeof flash === 'function' ? flash() : flash || '';
  showViewer();
  if (location.hash.split('?')[0] !== '#formula') { location.hash = '#formula?' + q; return; }   // переход в раздел — откроет select()
  renderForm();
  rebuild(true, true);
}
// Фигура по карточке с другими числами — для живого сканера: строится отдельно, конструктор на странице не трогает.
async function buildCard(id, over, quality) {
  const c = byId[id];
  const params = Object.assign(Object.fromEntries(c.params.map(p => [p[0], p[2]])), over);
  const exact = c.exact ? Object.entries(c.exact).map(([k, [f, fn]]) => [k, f, fn(params)]) : [];
  const pline = c.params.map(([k, , , , , , unit]) => `${k} = ${fmt(params[k], 2)}${unit ? ' ' + unit : ''}`).join(' · ');
  const lines = info => {
    const out = [[FC.pretty(cardF(c)), 'formula'], [pline, 'muted']];
    for (const [k, f, v] of exact) out.push([`${f} ≈ ${fmt(v)} ${k === 'V' ? 'см³' : 'см²'}`, k === 'V' ? 'key' : 'text']);
    if (!exact.length && info.vol != null) out.push([`V ≈ ${fmt(info.vol)} см³`, 'key']);
    out.push([info.scale < 1 ? `Модель уменьшена в ${fmt(1 / info.scale)} раза, чтобы поместиться на столе` : 'Масштаб 1 : 1 — единица формулы = 1 см', 'muted']);
    return out;
  };
  const L = c.L ? FC.evalConst(c.L, params) : 15;
  const res = await FC.build({ type: c.type, f: cardF(c), a: c.a || '0', b: c.b || '1', L, params, title: c.name, lines }, quality);
  return { ...res, exact, name: c.name };
}

// После сканера — сразу к фигуре и кнопке «Смотреть в AR», а не к низу страницы, где была кнопка.
function showViewer() { setTimeout(() => document.querySelector('.vwrap')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); }

$('scanClose').addEventListener('click', () => $('scan').close());
$('scan').addEventListener('close', stopScanner);

// ---------- учебная панель ----------
function renderStudy(tab) {
  const c = cardOf(), t = TYPES[F.type], same = pristine();
  if (tab === 'theory') {
    let h = same ? `<p>${esc(c.explain)}</p>` : `<p>Это ваша формула: ${esc(formulaLine())}.</p>`;
    h += `<h3>${esc(t.title)}</h3><p>${esc(t.help)}</p><p>${esc(t.volume)}</p>`;
    if (same && c.exact) h += `<h3>Формулы</h3><ul class="formulas">${Object.entries(c.exact).map(([k, [f]]) =>
      `<li><span>${k === 'V' ? 'Объём' : 'Площадь поверхности'}</span><b>${esc(f)}</b></li>`).join('')}</ul>`;
    if (c?.facts?.length) h += `<h3>Интересно</h3><ul class="facts">${c.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`;
    h += `<h3>Как писать формулы</h3><ul class="facts">${SYNTAX.map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
    return h;
  }
  const info = F.built?.info;
  if (!info) return '<p>Фигура ещё строится…</p>';
  const rows = [['Формула', formulaLine()], ...F.shown.map(k => [F.meta[k].label, `${fmt(F.params[k], 2)} ${F.meta[k].unit}`])];
  if (info.vol != null) rows.push(['Объём по сетке', `${fmt(info.vol)} см³`]);
  for (const [k, f, v] of exactRows()) rows.push([`${k === 'V' ? 'Объём' : 'Площадь'} по формуле ${f}`, `${fmt(v)} ${k === 'V' ? 'см³' : 'см²'}`]);
  rows.push(['Площадь поверхности по сетке', `${fmt(info.area)} см²`]);
  if (info.N) rows.push(['Сетка', `${info.N}³ ячеек`]);
  return `<div class="calc-out">${rows.map(([a, b]) => `<div><span>${esc(a)}</span><b class="fx-val">${esc(b)}</b></div>`).join('')}</div>` +
    '<p class="ratio">Объём по сетке — это сумма маленьких пирамид от начала координат до каждого треугольника поверхности.</p>';
}

window.FORMULA = {
  open(query) {
    fromQuery(query);
    $('fx').hidden = false;
    $('mv').setAttribute('ar-modes', 'webxr quick-look');
    renderForm();
    rebuild(true, true);
  },
  close() {
    if ($('fx').hidden) return;
    $('fx').hidden = true;
    $('mv').setAttribute('ar-modes', 'webxr scene-viewer quick-look');
    clearTimeout(tDraft); clearTimeout(tFull);
    F.seq++;
    stopScanner();
  },
  reframe() { if (F.built) window.ARGEO.showModel(F.url, viewOf(F.built), true); },
  useCode,                                  // то же, что делает сканер с прочитанным QR-кодом
  go,
  buildCard,
  showViewer,
};
}

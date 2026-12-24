// ARgeometry: каталог тел, 3D/AR-просмотр (model-viewer), развёртки, сечения, теория, калькулятор и тесты.
{
const C = window.CONTENT, M = window.MODELS;
const $ = id => document.getElementById(id);
const mv = $('mv');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (x, d = 2) => Number.isFinite(x) ? x.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—';
const UNIT = { 0: '°', 1: 'см', 2: 'см²', 3: 'см³' };
const ROUND = ['cylinder', 'cone', 'sphere'];
const IDS = C.groups.flatMap(g => g.items);
// Где модели лежат не рядом со страницей (например, как ассеты артефакта), assets.js сопоставляет путь и адрес.
const url = p => (window.ASSET_URLS && window.ASSET_URLS[p]) || p;
const store = {
  get(k, d) { try { const v = localStorage.getItem('argeo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('argeo.' + k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};
const VOL = {
  pyr3: ['Три равные пирамиды, у каждой V = ⅓·a³', 'Общая вершина A₁, основание — грань куба (a²), высота — ребро a. Сдвиньте ползунок, чтобы раздвинуть пирамиды.'],
  cone: ['V конуса = ⅓ · V цилиндра', 'Конус вписан в цилиндр с тем же основанием и высотой. Три таких конуса воды как раз заполнят цилиндр.'],
  sphere: ['V шара = ⅔ · V цилиндра', 'Шар вписан в цилиндр с радиусом r и высотой 2r. Это теорема Архимеда.'],
};

const S = { id: null, mode: 'body', fam: 0, frame: 0, src: '', tab: store.get('tab', 'theory'), timer: null, xr: false,
  look: { labels: true, edges: true, transp: true, extra: false, dims: true, info: true, axes: true, ftransp: false } };

// ---------- каталог ----------
function renderCatalog() {
  const best = store.get('quiz', {});
  $('catalog').innerHTML = C.groups.map(g => `<div class="group"><h2>${esc(g.title)}</h2>${g.items.map(id =>
    `<a class="card" href="#${id}"${id === S.id ? ' aria-current="page"' : ''}>${M[id].thumb}<span>${esc(C.bodies[id].name)}</span>` +
    `${best[id] >= 0.75 ? '<i class="done" title="Тест пройден">✓</i>' : ''}</a>`).join('')}</div>`).join('');
  const passed = IDS.filter(id => best[id] >= 0.75).length;
  $('score').textContent = `Тесты пройдены: ${passed} из ${IDS.length}`;
}

// ---------- режимы ----------
function modesFor(id) {
  const m = M[id];
  if (m.scenes) return m.scenes.map((s, i) => ({ key: 'scene' + i, label: s.title }));
  return [{ key: 'body', label: 'Тело' }].concat(m.net ? [{ key: 'net', label: 'Развёртка' }] : [], m.sections ? [{ key: 'sections', label: 'Сечения' }] : []);
}

// Адрес вида #formula?c=torus: до «?» — раздел, после — настройки раздела.
function select(raw) {
  const first = !raw;
  let [id, query] = String(raw).split('?');
  if (!C.bodies[id]) id = 'cube';
  stop();
  document.documentElement.classList.toggle('lab-on', !!window.LABS?.[id]);
  S.id = id;
  const b = C.bodies[id];
  $('title').textContent = b.name;
  $('lead').textContent = b.lead;
  document.title = `${b.name} — ARgeometry`;
  renderCatalog();
  if (window.LABS?.[id]) {                  // задачи по шагам (labs.js)
    window.FORMULA?.close();
    $('modes').innerHTML = '';
    $('scrub').hidden = true;
    S.mode = 'lab';
    renderToggles();
    window.LAB.open(id, query);
  } else if (M[id].custom) {                // «Формула → фигура»: модель строится в браузере (formula-ui.js)
    window.LAB?.close();
    $('modes').innerHTML = '';
    $('scrub').hidden = true;
    S.mode = 'formula';
    renderToggles();
    window.FORMULA.open(query);
  } else {
    window.FORMULA?.close();
    window.LAB?.close();
    const modes = modesFor(id);
    $('modes').innerHTML = modes.map(m => `<button role="tab" type="button" data-mode="${m.key}">${esc(m.label)}</button>`).join('');
    setMode(modes[0].key);
  }
  renderPanel();
  const card = document.querySelector('.card[aria-current]'), cat = $('catalog');
  if (card && !first && cat.scrollWidth > cat.clientWidth) cat.scrollTo({ left: card.offsetLeft - cat.offsetLeft - 16 });
}

function setMode(key) {
  stop();
  S.mode = key;
  for (const btn of $('modes').children) btn.setAttribute('aria-selected', btn.dataset.mode === key);
  renderToggles();
  if (key === 'body') {
    $('scrub').hidden = true;
    showModel(M[S.id].body.src, viewOf(M[S.id].body), true);
  } else {
    $('scrub').hidden = false;
    setFamily(0);
  }
}

function frameSet() {
  const m = M[S.id];
  if (S.mode === 'net') return { frames: m.net.frames.map(src => ({ src })), view: m.net.view, viewInfo: m.net.viewInfo };
  if (S.mode === 'sections') return m.sections[S.fam];
  const s = m.scenes[+S.mode.slice(5)];
  return { frames: s.frames.map(src => ({ src })), view: s.view, viewInfo: s.viewInfo, scene: s.id };
}

function setFamily(i) {
  stop();
  S.fam = i;
  const fams = S.mode === 'sections' ? M[S.id].sections : [];
  $('fams').innerHTML = fams.map((f, k) => `<button role="tab" type="button" data-fam="${k}" aria-selected="${k === i}">${esc(f.title)}</button>`).join('');
  const fs = frameSet(), n = fs.frames.length;
  $('frame').max = n - 1;
  $('frame').closest('.slide').hidden = n < 2;
  for (const f of fs.frames) fetch(url(f.src)).catch(() => {});
  setFrame(S.mode === 'sections' ? Math.floor((n - 1) / 2) : 0, true);
}

function setFrame(k, fresh) {
  const fs = frameSet(), n = fs.frames.length;
  k = Math.max(0, Math.min(n - 1, k));
  S.frame = k;
  $('frame').value = k;
  const fr = fs.frames[k], b = C.bodies[S.id];
  if (S.mode === 'sections') {
    $('frameLabel').textContent = fr.label;
    $('readout').innerHTML = `Сечение: <b>${esc(fr.shape)}</b> · S ≈ ${fmt(fr.area, 1)} см²`;
    $('hint').textContent = `${fs.hint} Размер модели: ${b.dims}.`;
  } else if (S.mode === 'net') {
    $('frameLabel').textContent = k === 0 ? 'развёртка' : k === n - 1 ? 'тело' : `${Math.round(k / (n - 1) * 100)}%`;
    $('readout').textContent = k === 0 ? 'Развёртка лежит на плоскости' : k === n - 1 ? 'Развёртка сложилась в тело' : 'Грани поворачиваются вокруг общих рёбер';
    $('hint').textContent = b.net || '';
  } else {
    $('frameLabel').textContent = n > 1 ? (k === 0 ? 'вместе' : `${Math.round(k / (n - 1) * 100)}%`) : '';
    [$('readout').textContent, $('hint').textContent] = VOL[fs.scene];
  }
  showModel(fr.src, viewOf(fs), fresh);
}

// С табличкой камера отъезжает, чтобы в кадр попали и тело, и табличка.
// Подписи и табличка доходят до края кадра, поэтому с ними камера не подходит так близко (wide).
function viewOf(set) {
  return S.look.info && set.viewInfo ? { ...set.viewInfo, wide: true } : set.view || null;
}

// ---------- просмотр ----------
function attr(name, value) { mv.setAttribute(name, value); }

function showModel(src, view, fresh) {
  if (view) {
    // угол обзора 30° задан по вертикали; в узком (портретном) окне по горизонтали он меньше
    const asp = mv.clientWidth / Math.max(1, mv.clientHeight);
    const half = Math.atan(Math.tan(Math.PI / 12) * Math.min(1, asp));
    const r = view.radius / Math.sin(half) * (view.wide ? 1 : 0.85);
    attr('field-of-view', '30deg');
    attr('camera-target', view.target.map(v => v + 'm').join(' '));
    attr('min-camera-orbit', `auto auto ${(r * 0.35).toFixed(3)}m`);
    attr('max-camera-orbit', `auto auto ${(r * 2.2).toFixed(3)}m`);
    // табличка стоит справа от тела, поэтому с ней смотрим слева-спереди, чтобы она не заслоняла тело
    const az = S.look.info ? -28 : 30;
    if (fresh || !mv.getCameraOrbit) attr('camera-orbit', `${az}deg ${S.mode === 'net' ? 48 : S.mode === 'body' ? 66 : 62}deg ${r.toFixed(3)}m`);
    else { const o = mv.getCameraOrbit(); attr('camera-orbit', `${o.theta}rad ${o.phi}rad ${o.radius}m`); }
  } else {
    attr('field-of-view', 'auto');
    attr('camera-target', 'auto auto auto');
    attr('min-camera-orbit', 'auto auto auto');
    attr('max-camera-orbit', 'auto auto auto');
    attr('camera-orbit', '30deg 72deg 118%');
  }
  if (S.src !== src) { S.src = src; attr('src', url(src)); } else applyLook(false);
  if (fresh) mv.jumpCameraToGoal?.();
  renderHotspots();
}

function renderHotspots() {
  if (S.mode === 'lab') return;             // подписи ставит scene3.js
  mv.querySelectorAll('.hs').forEach(e => e.remove());
  if (S.mode !== 'body' || !S.look.labels) return;
  (M[S.id].body.hotspots || []).forEach((h, i) => {
    const d = document.createElement('div');
    d.className = 'hs';
    d.slot = 'hotspot-' + i;
    d.dataset.position = h.p.map(v => v + 'm').join(' ');
    d.textContent = h.t;
    mv.appendChild(d);
  });
}

function renderToggles() {
  const m = M[S.id], b = C.bodies[S.id];
  const items = S.mode === 'lab' ? [] : S.mode === 'formula' ? [['info', 'Табличка'], ['axes', 'Оси'], ['ftransp', 'Прозрачность']] : S.mode !== 'body' ? [['info', 'Табличка']] : [
    ...(m.body.hotspots?.length ? [['labels', 'Подписи']] : []),
    ...(m.body.dims ? [['dims', 'Размеры']] : []),
    ['info', 'Табличка'],
    ['edges', ROUND.includes(S.id) ? 'Контур' : 'Рёбра'],
    ['transp', 'Прозрачность'],
    ...(m.body.extra ? [['extra', b.extraName || 'Отрезки']] : []),
  ];
  $('toggles').innerHTML = items.map(([k, l]) =>
    `<label><input type="checkbox" id="look-${k}" data-look="${k}"${S.look[k] ? ' checked' : ''}>${esc(l)}</label>`).join('');
}

function setAlpha(mat, a) {
  const pbr = mat.pbrMetallicRoughness, c = pbr.baseColorFactor;
  pbr.setBaseColorFactor([c[0], c[1], c[2], a]);
  mat.setAlphaMode(a < 0.999 ? 'BLEND' : 'OPAQUE');
}

// Табличка и подписи размеров — картинки со скруглёнными углами: видимые рисуются с маской по альфе.
function setCard(mat, on) {
  const pbr = mat.pbrMetallicRoughness, c = pbr.baseColorFactor;
  pbr.setBaseColorFactor([c[0], c[1], c[2], on ? 1 : 0]);
  mat.setAlphaMode(on ? 'MASK' : 'BLEND');
}

// Подписи в 3D — это HTML-метки; запечённые в модель буквы включаются только для AR.
function applyLook(forAR) {
  const model = mv.model;
  if (S.mode === 'lab') { window.SCENE.paint(); return; }
  if (!model) return;
  for (const mat of model.materials) {
    if (mat.name === 'labels') setAlpha(mat, forAR && S.look.labels ? 1 : 0);
    else if (mat.name === 'info') setCard(mat, S.look.info);
    else if (mat.name === 'dimtext') setCard(mat, S.look.dims);
    else if (mat.name === 'dims') setAlpha(mat, S.look.dims ? 1 : 0);
    else if (S.mode === 'formula') {
      if (mat.name.startsWith('axis')) setAlpha(mat, S.look.axes ? 1 : 0);
      else if (mat.name === 'axestext') setCard(mat, S.look.axes);
      else if (mat.name === 'body') setAlpha(mat, S.look.ftransp ? 0.55 : 1);
    } else if (S.mode !== 'body') continue;
    else if (mat.name === 'edges') setAlpha(mat, S.look.edges ? 1 : 0);
    else if (mat.name === 'extra') setAlpha(mat, S.look.extra ? 1 : 0);
    else if (mat.name === 'body') setAlpha(mat, S.look.transp ? 0.5 : 1);
  }
}

function updateAR() {
  const ok = !!mv.canActivateAR;
  $('arBtn').hidden = !ok;
  $('arNote').textContent = ok
    ? `В AR модель стоит в натуральную величину: ${C.bodies[S.id].dims}. ${S.mode === 'lab' ? 'Шаги решения листаются кнопками прямо в AR.' : S.look.info ? 'Рядом стоит табличка с формулами.' : ''}`
    : S.mode === 'formula' || S.mode === 'lab'
    ? 'AR для фигур по формуле работает в Chrome на Android с ARCore: откройте сайт по прямой ссылке и нажмите «Смотреть в AR». Здесь фигуру можно вращать мышью или пальцем.'
    : 'AR открывается на телефоне: откройте приложение по прямой ссылке в Safari на iPhone или в Chrome на Android и нажмите «Смотреть в AR». Здесь модель можно вращать мышью или пальцем.';
}

async function enterAR() {
  stop();
  applyLook(true);
  try { await mv.activateAR(); } catch { /* AR недоступен */ }
  setTimeout(() => { if (!S.xr) applyLook(false); }, 1200);
}

// ---------- анимация ----------
function play() {
  if (S.timer) { stop(); return; }
  const n = frameSet().frames.length;
  if (n < 2) return;
  let k = S.frame >= n - 1 ? 0 : S.frame;
  $('play').textContent = '❚❚';
  $('play').setAttribute('aria-label', 'Пауза');
  setFrame(k);
  S.timer = setInterval(() => { k += 1; if (k >= n) stop(); else setFrame(k); }, 520);
}

function stop() {
  if (S.timer) clearInterval(S.timer);
  S.timer = null;
  $('play').textContent = '▶';
  $('play').setAttribute('aria-label', 'Проиграть');
}

// ---------- учебная панель ----------
function renderPanel() {
  $('tab-calc').hidden = !!window.LABS?.[S.id];
  if (window.LABS?.[S.id] && S.tab === 'calc') S.tab = 'theory';
  for (const btn of document.querySelectorAll('.tabs button')) btn.setAttribute('aria-selected', btn.dataset.tab === S.tab);
  const b = C.bodies[S.id];
  let h = '';
  if (b.render && S.tab !== 'quiz') {     // у конструктора своя теория и расчёт
    h = b.render(S.tab);
  } else if (S.tab === 'theory') {
    h += `<p>${esc(b.def)}</p>`;
    if (b.vef) {
      const [v, e, f] = b.vef;
      h += `<div class="vef"><div><b>${v}</b><span>вершин</span></div><div><b>${e}</b><span>рёбер</span></div><div><b>${f}</b><span>граней</span></div></div>` +
        `<p class="euler">Формула Эйлера: <b>В − Р + Г = ${v} − ${e} + ${f} = ${v - e + f}</b></p>`;
    }
    if (b.formulas.length) h += `<h3>Формулы</h3><ul class="formulas">${b.formulas.map(([t, f]) => `<li><span>${esc(t)}</span><b>${esc(f)}</b></li>`).join('')}</ul>`;
    h += `<h3>Интересно</h3><ul class="facts">${b.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`;
  } else if (S.tab === 'calc') {
    const saved = store.get('calc.' + S.id, {});
    h += `<div class="calc-in">${b.inputs.map(([k, l, d]) => `<label for="in-${S.id}-${k}">${esc(l)}, см` +
      `<input id="in-${S.id}-${k}" data-k="${k}" type="number" inputmode="decimal" min="0" step="0.1" value="${esc(saved[k] ?? d)}"></label>`).join('')}</div>` +
      `<div class="calc-out" id="calcOut"></div>${b.ratio ? `<p class="ratio">${esc(b.ratio)}</p>` : ''}`;
  } else {
    S.answers = [];
    h += b.quiz.map(([q, opts], i) => `<div class="q"><p>${i + 1}. ${esc(q)}</p><div class="opts">${opts.map((o, j) =>
      `<button type="button" data-q="${i}" data-o="${j}">${esc(o)}</button>`).join('')}</div><p class="why" id="why${i}" hidden></p></div>`).join('') +
      '<div class="result" id="qres" hidden></div>';
  }
  $('panel').innerHTML = h;
  if (S.tab === 'calc' && !b.render) updateCalc();
}

function updateCalc() {
  const b = C.bodies[S.id], v = {};
  for (const inp of $('panel').querySelectorAll('input[data-k]')) v[inp.dataset.k] = parseFloat(String(inp.value).replace(',', '.'));
  store.set('calc.' + S.id, v);
  const bad = Object.values(v).some(x => !(x > 0));
  $('calcOut').innerHTML = bad ? '<div><span>Введите положительные числа</span></div>' : b.calc(v).map(([t, f, val, p]) =>
    `<div><span>${esc(t)}</span><code>${esc(f)}${Number.isFinite(val) ? ' =' : ''}</code><b>${Number.isFinite(val) ? `${fmt(val)} ${UNIT[p]}` : '—'}</b></div>`).join('');
}

function answer(i, j) {
  const b = C.bodies[S.id], [, , right, why] = b.quiz[i];
  if (S.answers[i] != null) return;
  S.answers[i] = j === right;
  const box = $('panel').querySelectorAll('.q')[i];
  box.querySelectorAll('button').forEach((btn, k) => {
    btn.disabled = true;
    if (k === right) btn.classList.add('right');
    else if (k === j) btn.classList.add('wrong');
  });
  const w = $('why' + i);
  w.textContent = (j === right ? 'Верно. ' : 'Неверно. ') + why;
  w.hidden = false;
  const done = S.answers.filter(a => a != null).length;
  if (done === b.quiz.length) {
    const score = S.answers.filter(Boolean).length, share = score / b.quiz.length;
    const best = store.get('quiz', {});
    best[S.id] = Math.max(best[S.id] || 0, share);
    store.set('quiz', best);
    renderCatalog();
    const r = $('qres');
    r.innerHTML = `<span>Результат: <b>${score} из ${b.quiz.length}</b></span><span>${share >= 0.75 ? 'Тема засчитана ✓' : 'Для зачёта нужно 75% верных ответов'}</span><button type="button" id="retry">Пройти заново</button>`;
    r.hidden = false;
  }
}

// ---------- события ----------
$('modes').addEventListener('click', e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m && m !== S.mode) setMode(m); });
$('fams').addEventListener('click', e => { const f = e.target.closest('[data-fam]')?.dataset.fam; if (f != null) setFamily(+f); });
$('frame').addEventListener('input', e => { stop(); setFrame(+e.target.value); });
$('play').addEventListener('click', play);
$('arBtn').addEventListener('click', enterAR);
$('toggles').addEventListener('change', e => {
  const k = e.target.dataset.look;
  if (!k) return;
  S.look[k] = e.target.checked;
  if (k === 'info') {                       // табличка меняет кадр
    if (S.mode === 'formula') window.FORMULA.reframe();
    else if (S.mode === 'body') showModel(S.src, viewOf(M[S.id].body), true);
    else setFrame(S.frame, true);
  }
  applyLook(false);
  renderHotspots();
});
document.querySelector('.tabs').addEventListener('click', e => {
  const t = e.target.closest('[data-tab]')?.dataset.tab;
  if (!t) return;
  S.tab = t;
  store.set('tab', t);
  renderPanel();
});
$('panel').addEventListener('input', e => { if (e.target.dataset.k) updateCalc(); });
$('panel').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.id === 'retry') renderPanel();
  else if (btn.dataset.q != null) answer(+btn.dataset.q, +btn.dataset.o);
});
mv.addEventListener('load', () => { applyLook(false); updateAR(); });
mv.addEventListener('error', () => {
  $('progress').style.opacity = 0;
  $('arNote').textContent = 'Модель не загрузилась. Проверьте интернет и обновите страницу.';
});
mv.addEventListener('progress', e => {
  const p = e.detail.totalProgress, bar = $('progress');
  bar.style.width = p * 100 + '%';
  bar.style.opacity = p >= 1 ? 0 : 1;
});
mv.addEventListener('ar-status', e => {
  S.xr = e.detail.status === 'session-started';
  if (e.detail.status === 'not-presenting') applyLook(false);
});
addEventListener('hashchange', () => select(location.hash.slice(1)));
addEventListener('claude:export', e => e.detail.setRows?.('#panel', C.groups.flatMap(g => g.items.map(id => ({
  'Раздел': g.title, 'Тело': C.bodies[id].name, 'Формулы': C.bodies[id].formulas.map(f => f.join(': ')).join('; ') })))));

window.ARGEO = { S, showModel, renderPanel, updateAR };
updateAR();
select(location.hash.slice(1));
$('topScan').addEventListener('click', () => window.LIVE.open());
}

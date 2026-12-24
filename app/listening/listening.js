// Аудирование: тесты в формате IELTS и CEFR, записи VOA с пропусками, аудиокниги LibriVox.
// Данные — в data/, озвучка тестов — в audio/. Ответы и результаты хранятся только в этом браузере.
(() => {
const $ = id => document.getElementById(id), main = $('main'), au = $('au');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pl = (n, a, b, c) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d > 1 && d < 5 && (h < 12 || h > 14) ? b : c; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('listen.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('listen.' + k, JSON.stringify(v)); } catch { /* приватный режим */ } } };
const cache = {}, load = p => (cache[p] ||= fetch('data/' + p + '?v=1').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { delete cache[p]; throw e; }));
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const mins = s => `${Math.max(1, Math.round(s / 60))} мин`;

// ---------- проигрыватель ----------
const P = { lock: false, onend: null, title: '' };
function play(src, title, { lock = false, at = 0, auto = false, onend = null } = {}) {
  Object.assign(P, { lock, onend, title }); $('player').hidden = false; $('player').classList.toggle('lock', lock);
  for (const id of ['b10', 'f10', 'sp']) $(id).hidden = lock;
  if (au.dataset.src !== src) { au.dataset.src = src; au.src = src; au.playbackRate = lock ? 1 : store.get('rate', 1); }
  $('pt').textContent = title; $('ps').textContent = '';
  if (at) { const go = () => { au.currentTime = at; }; if (au.readyState) go(); else au.addEventListener('loadedmetadata', go, { once: true }); }
  if (auto) au.play().catch(() => {}); tick();
}
function stop() { au.pause(); au.removeAttribute('src'); delete au.dataset.src; $('player').hidden = true; P.onend = null; }
function tick() { const d = au.duration || 0, t = au.currentTime || 0; $('fill').style.width = d ? t / d * 100 + '%' : 0; $('seek').setAttribute('aria-valuenow', d ? Math.round(t / d * 100) : 0); if (d) $('ps').textContent = `${time(t)} / ${time(d)}`; $('pp').textContent = au.paused ? '▶' : '❚❚'; $('pp').setAttribute('aria-label', au.paused ? 'Слушать' : 'Пауза'); $('sp').textContent = `${String(au.playbackRate).replace('.', ',')}×`; }
for (const e of ['timeupdate', 'play', 'pause', 'loadedmetadata', 'ratechange']) au.addEventListener(e, tick);
au.addEventListener('ended', () => P.onend?.());
au.addEventListener('error', () => { if (au.dataset.src) $('ps').textContent = 'Запись не загрузилась. Проверьте интернет и нажмите ещё раз.'; });
au.addEventListener('waiting', () => { $('ps').textContent = 'Загружаю…'; });
$('pp').addEventListener('click', () => { if (au.error) { const t = au.currentTime; au.load(); au.currentTime = t; } au.paused ? au.play().catch(() => {}) : au.pause(); });
const jump = d => { if (!P.lock) au.currentTime = Math.max(0, Math.min(au.duration || 0, au.currentTime + d)); };
$('b10').addEventListener('click', () => jump(-10)); $('f10').addEventListener('click', () => jump(10));
$('sp').addEventListener('click', () => { const R = [1, 1.25, 0.75, 0.9], r = R[(R.indexOf(au.playbackRate) + 1) % R.length]; au.playbackRate = r; store.set('rate', r); });
$('seek').addEventListener('pointerdown', e => { if (P.lock || !au.duration) return; const r = $('seek').getBoundingClientRect(), go = x => { au.currentTime = Math.max(0, Math.min(1, (x - r.left) / r.width)) * au.duration; }; go(e.clientX); const mv = v => go(v.clientX), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); });
$('seek').addEventListener('keydown', e => { if (e.key === 'ArrowLeft') jump(-5); else if (e.key === 'ArrowRight') jump(5); });

// ---------- уровни ----------
const BAND = [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [6, 3.5], [4, 3], [0, 2.5]];
const EXAM = {
  ielts: { name: 'IELTS', q: 40, plays: 1, grade: n => ['Примерный балл', String(BAND.find(b => n >= b[0])[1]).replace('.', ',')], lead: 'Четыре части, 40 вопросов, около 30 минут. На экзамене запись звучит один раз, сложность растёт от бытового разговора к лекции.' },
  cefr: { name: 'CEFR', q: 35, plays: 2, grade: n => ['Примерный уровень', n >= 28 ? 'C1' : n >= 18 ? 'B2' : n >= 10 ? 'B1' : 'ниже B1'], lead: 'Формат узбекского сертификата (multilevel): шесть частей, 35 вопросов, уровни от B1 до C1. Каждую запись здесь можно слушать дважды. Формат сверен по подготовительным сайтам: официальная страница агентства была недоступна.' },
};

// ---------- список тестов ----------
async function pageExam(ex) {
  const all = (await load('tests.json')).filter(t => t.exam === ex), E = EXAM[ex], res = store.get('res', {});
  main.innerHTML = `<h1>${ex === 'ielts' ? 'Тесты в формате IELTS' : 'Тесты в формате CEFR'}</h1><p class="lead">${esc(E.lead)}</p><ul class="list">${all.map((t, i) => { const r = res[t.id]; return `<li><a class="row" href="#t/${t.id}"><span class="no">${i + 1}</span><span><b>${esc(t.title)}</b><small>${t.parts.length} ${pl(t.parts.length, 'часть', 'части', 'частей')}, ${E.q} вопросов, ${mins(t.parts.reduce((a, p) => a + p.sec, 0) * E.plays)}</small></span><span class="res">${r ? `${r.n} из ${E.q}` : ''}</span></a></li>`; }).join('')}</ul>` +
    `<h2 class="sec">Отдельные части</h2><p class="muted">Когда нет времени на весь тест.</p>${Array.from({ length: all[0]?.parts.length || 0 }, (_, k) => `<h3 class="sec">Часть ${k + 1}</h3><div class="chips">${all.map((t, i) => `<button type="button" data-part="${t.id}/${k + 1}" title="${esc(t.parts[k].topic)}">Тест ${i + 1}</button>`).join('')}</div>`).join('')}`;
}

// ---------- тест ----------
const T = { t: null, mode: '', part: 0, ans: {}, done: {}, one: 0, plays: 0, all: false };
const items = p => p.blocks.flatMap(b => b.type === 'gap' ? Object.entries(b.answers).map(([n, a]) => ({ n: +n, a, gap: true })) : b.q.map(q => ({ n: q.n, a: [q.a], b, q })));
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/^\s*(?:the|a|an)\s+/, '').replace(/[^a-z0-9]/g, '');
const right = (it, v) => !!v && it.a.some(a => norm(a) === norm(v));
const partSrc = (t, p) => `audio/${t.id}-${p.n}.mp3`;
async function pageTest(id, one) {
  const t = await load(`tests/${id}.json`), E = EXAM[t.exam], r = store.get('res', {})[id];
  Object.assign(T, { t, mode: '', part: one ? one - 1 : 0, ans: {}, done: {}, one: one || 0, all: false }); stop();
  if (one) { start('train'); return; }
  main.innerHTML = `<p><a href="#${t.exam}">Все тесты ${E.name}</a></p><h1>${esc(t.title)}</h1><p class="lead">${t.parts.map(p => esc(p.topic)).join(' · ')}</p>${r ? `<p>Лучший результат: <b>${r.n} из ${E.q}</b>, ${E.grade(r.n)[0].toLowerCase()} ${E.grade(r.n)[1]}.</p>` : ''}` +
    `<div class="mode"><button type="button" data-start="exam"><b>Как на экзамене</b><span>Запись идёт без остановок, ${E.plays === 1 ? 'каждая часть один раз' : 'каждая часть два раза'}. Ответы и текст в конце.</span></button><button type="button" data-start="train"><b>Тренировка</b><span>Можно останавливать, перематывать, замедлять и проверять каждую часть сразу.</span></button></div>`;
}
function start(mode) { T.mode = mode; T.plays = 0; draw(); cue(mode === 'exam'); }
function cue(auto) { const p = T.t.parts[T.part], E = EXAM[T.t.exam]; play(partSrc(T.t, p), `Часть ${p.n}: ${p.topic}`, { lock: T.mode === 'exam', auto, onend: T.mode === 'exam' ? next : null }); if (T.mode === 'exam' && E.plays > 1) $('pt').textContent = `Часть ${p.n}, прослушивание ${T.plays + 1} из ${E.plays}`; }
function next() { const E = EXAM[T.t.exam]; T.plays++; if (T.plays < E.plays) { au.currentTime = 0; $('pt').textContent = `Часть ${T.t.parts[T.part].n}, прослушивание ${T.plays + 1} из ${E.plays}`; au.play(); return; }
  T.plays = 0; if (T.part < T.t.parts.length - 1) { T.part++; draw(); cue(true); scrollTo(0, 0); } else { $('player').hidden = true; const s = $('sub'); s?.scrollIntoView({ block: 'center' }); s?.focus(); } }
const gap = (n, a, done) => { const v = T.ans[n] || '', ok = right({ a }, v); return `<span class="g"><i>${n}</i><input data-n="${n}" value="${esc(v)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Вопрос ${n}"${done ? ` class="${ok ? 'ok' : 'no'}" readonly` : ''}></span>`; };
function why(p, n, a, ok) { const w = p.why[n]; return `<span class="fb">${ok ? '' : `Ответ ${n}: <b>${esc(a)}</b>. `}${w ? `<q>${esc(w)}</q> <button type="button" data-hear="${p.n}/${n}">Послушать</button>` : ''}</span>`; }
function svgMap(m) {
  const C = { water: ['#9fd4ef', '#1d5f86'], green: ['#dcefcf', '#3d6b25'], building: ['#d9d9e6', '#33364f'], road: ['#c9ccd6', '#33364f'], path: ['#eadfc4', '#6b5730'] };
  const it = m.items.map(i => `<rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" rx="${i.k === 'water' && i.w < i.h * 3 && i.h < i.w * 3 ? 18 : 3}" fill="${(C[i.k] || C.building)[0]}"/>`);
  // подпись ставим туда, где её не пересекают другая дорога, река или кружок с буквой
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1], pts = Object.values(m.letters);
  const names = m.items.map((i, n) => { if (!i.label) return ''; const tall = i.h > i.w * 1.6, len = i.label.length * 7 + 8, B = m.items.filter((o, k) => k !== n && o.k !== 'green').map(o => [o.x, o.y, o.x + o.w, o.y + o.h]); let best = null;
    for (const f of [0.5, 0.25, 0.75, 0.35, 0.65, 0.15, 0.85]) { const cx = tall ? i.x + i.w / 2 : i.x + Math.max(len / 2, Math.min(i.w - len / 2, i.w * f)), cy = tall ? i.y + Math.max(len / 2, Math.min(i.h - len / 2, i.h * f)) : i.y + i.h / 2, q = tall ? [cx - 8, cy - len / 2, cx + 8, cy + len / 2] : [cx - len / 2, cy - 8, cx + len / 2, cy + 8], bad = B.filter(b => hit(q, b)).length * 2 + pts.filter(p => hit(q, [p[0] - 12, p[1] - 12, p[0] + 12, p[1] + 12])).length; if (!best || bad < best.bad) best = { bad, cx, cy }; if (!bad) break; }
    return `<text x="${best.cx}" y="${best.cy}" fill="${(C[i.k] || C.building)[1]}" font-size="12" font-weight="600" text-anchor="middle" dominant-baseline="central"${tall ? ` transform="rotate(-90 ${best.cx} ${best.cy})"` : ''}>${esc(i.label)}</text>`; });
  const L = Object.entries(m.letters).map(([k, [x, y]]) => `<g><circle cx="${x}" cy="${y}" r="12.5" fill="#fff" stroke="#12152b" stroke-width="2"/><text x="${x}" y="${y + 0.5}" font-size="14" font-weight="700" fill="#12152b" text-anchor="middle" dominant-baseline="central">${k}</text></g>`);
  const [yx, yy] = m.you || [-99, -99], left = yx > m.w * 0.62;
  return `<svg class="map" viewBox="0 0 ${m.w} ${m.h}" role="img" aria-label="План местности с буквами ${Object.keys(m.letters).join(', ')}" font-family="Golos Text,sans-serif">${it.join('')}${names.join('')}${L.join('')}<path d="M${yx} ${yy - 9}l7 13h-14z" fill="#d4341f"/><text x="${yx + (left ? -11 : 11)}" y="${yy - 1}" font-size="12" font-weight="700" fill="#b3261a" text-anchor="${left ? 'end' : 'start'}" dominant-baseline="central" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(m.youLabel || 'You are here')}</text>${m.north ? `<g transform="translate(${m.w - 18} 22)"><path d="M0-14l6 14h-12z" fill="#12152b"/><text y="11" font-size="12" font-weight="700" text-anchor="middle" fill="#12152b">N</text></g>` : ''}</svg>`;
}
function block(p, b, done) {
  let h = `<p class="instr" lang="en">${esc(b.instr)}</p>`; const ok = it => right(it, T.ans[it.n]);
  if (b.type === 'gap') { h += b.title ? `<p class="ttl">${esc(b.title)}</p>` : ''; for (const l of b.lines) { const hd = l.startsWith('# '), li = l.startsWith('•'), ns = [...l.matchAll(/\{(\d+)\}/g)].map(m => m[1]); h += `<div class="gl${hd ? ' h' : li ? ' li' : ''}">${esc(hd ? l.slice(2) : l).replace(/\{(\d+)\}/g, (_, n) => gap(n, b.answers[n], done))}${done ? ns.map(n => why(p, n, b.answers[n][0], right({ a: b.answers[n] }, T.ans[n]))).join('') : ''}</div>`; } }
  else if (b.type === 'mc') h += b.q.map(q => `<fieldset class="q"><legend><i>${q.n}</i>${esc(q.t)}</legend><div class="o">${q.o.map((o, i) => { const L = 'ABCDEFG'[i], on = T.ans[q.n] === L; return `<label class="${done ? (L === q.a ? 'ok' : on ? 'no' : '') : ''}"><input type="radio" name="q${q.n}" data-n="${q.n}" value="${L}"${on ? ' checked' : ''}${done ? ' disabled' : ''}><b>${L}</b><span>${esc(o)}</span></label>`; }).join('')}</div>${done ? why(p, q.n, q.a, T.ans[q.n] === q.a) : ''}</fieldset>`).join('');
  else { const O = b.type === 'map' ? Object.keys(b.map.letters) : Object.keys(b.options); h += b.type === 'map' ? svgMap(b.map) : `<ul class="box">${O.map(k => `<li><b>${k}</b>${esc(b.options[k])}</li>`).join('')}</ul>`;
    h += b.q.map(q => `<div class="m"><i>${q.n}</i><span>${esc(q.t)}</span><select data-n="${q.n}" aria-label="Вопрос ${q.n}: ${esc(q.t)}"${done ? ` disabled class="${T.ans[q.n] === q.a ? 'ok' : 'no'}"` : ''}><option value="">…</option>${O.map(k => `<option${T.ans[q.n] === k ? ' selected' : ''}>${k}</option>`).join('')}</select></div>${done ? why(p, q.n, q.a, T.ans[q.n] === q.a) : ''}`).join(''); }
  return `<div class="blk" lang="en">${h}</div>`;
}
function script(p) { const V = Object.keys(p.voices), quotes = Object.values(p.why); return `<details class="txt"><summary class="lnk">Текст записи</summary><div lang="en">${p.audio.filter(l => l[0] !== 'pause').map(([s, x]) => { let h = esc(x); for (const q of quotes) if (x.includes(q)) h = h.replace(esc(q), `<mark>${esc(q)}</mark>`); return `<p>${s === '@' ? '<b>·</b> ' : V.length > 1 && T.t.exam + p.n !== 'cefr3' ? `<b>${s}:</b> ` : ''}${h}</p>`; }).join('')}</div></details>`; }
function draw() {
  const { t, mode } = T, E = EXAM[t.exam], p = t.parts[T.part], done = !!T.done[p.n], q = t.parts.flatMap(items), fin = T.all;
  let sc = ''; if (fin) { const n = q.filter(i => right(i, T.ans[i.n])).length, g = E.grade(n); sc = `<div class="score"><div><b>${n} из ${E.q}</b>правильных ответов</div><div><b>${g[1]}</b>${g[0].toLowerCase()}</div></div>`; }
  const pn = items(p), got = done ? pn.filter(i => right(i, T.ans[i.n])).length : 0;
  main.innerHTML = `<p><a href="#${t.exam}">Все тесты ${E.name}</a></p><h1>${esc(T.one ? p.topic : t.title)}</h1>${sc}` +
    (T.one ? '' : `<div class="chips" role="group" aria-label="Часть теста">${t.parts.map((x, i) => `<button type="button" data-go="${i}" aria-pressed="${i === T.part}"${T.done[x.n] ? ' class="good"' : ''}>Часть ${x.n}${T.done[x.n] ? ` · ${items(x).filter(k => right(k, T.ans[k.n])).length}/${items(x).length}` : ''}</button>`).join('')}</div>`) +
    `<section class="part"><h2>Часть ${p.n}</h2><p class="ctx" lang="en">${esc(p.context)}</p>${p.blocks.map(b => block(p, b, done)).join('')}` +
    (done ? `<p><b>${got} из ${pn.length}</b> в этой части.</p>${script(p)}` : '') +
    `<div class="acts">${mode === 'exam' && !fin ? `<button type="button" class="btn pri" id="sub">Сдать тест</button>` : ''}${mode === 'train' && !done ? `<button type="button" class="btn pri" id="chk">Проверить часть</button>` : ''}${mode === 'train' && done && !T.one && T.part < t.parts.length - 1 ? `<button type="button" class="btn pri" data-go="${T.part + 1}">Следующая часть</button>` : ''}${done ? `<button type="button" class="btn" id="again">${fin && mode === 'exam' ? 'Пройти заново' : 'Ещё раз'}</button>` : ''}</div></section>`;
}
function finish() { T.all = true; for (const p of T.t.parts) T.done[p.n] = 1; const n = T.t.parts.flatMap(items).filter(i => right(i, T.ans[i.n])).length, r = store.get('res', {}); if (!r[T.t.id] || n > r[T.t.id].n) { r[T.t.id] = { n, d: new Date().toISOString().slice(0, 10) }; store.set('res', r); } }

// ---------- записи VOA ----------
const V = { all: null, q: '', c: '', n: 30, it: null, seed: 1, ans: {}, show: false };
async function pageVoa() {
  V.all ||= await load('voa.json'); const cats = V.all.cats, done = store.get('voa', {});
  main.innerHTML = `<h1>Записи с текстом</h1><p class="lead">${V.all.items.length.toLocaleString('ru-RU')} ${pl(V.all.items.length, 'запись', 'записи', 'записей')} Voice of America Learning English: диктор читает чуть медленнее обычного. К каждой есть полный текст и упражнение на пропущенные слова.</p><div class="find"><input id="vq" type="search" placeholder="Поиск по-английски: food, space, music" aria-label="Поиск" value="${esc(V.q)}"><select id="vc" aria-label="Тема"><option value="">Все темы</option>${cats.map((c, i) => `<option value="${i}"${V.c === String(i) ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div><div id="vl"></div>`;
  listVoa(done);
}
const HARD = ['проще', 'средне', 'сложнее'];
function listVoa(done = store.get('voa', {})) {
  const k = V.q.toLowerCase().trim(), L = V.all.items.filter(i => (!k || i[1].toLowerCase().includes(k)) && (V.c === '' || i[2] === +V.c));
  $('vl').innerHTML = L.length ? `<p class="muted">Найдено: ${L.length}</p><ul class="list">${L.slice(0, V.n).map(i => `<li><a class="row" href="#v/${i[0]}"><span class="no" aria-hidden="true">♪</span><span><b lang="en">${esc(i[1])}</b><small>${esc(V.all.cats[i[2]])}, около ${mins(i[4] / 125 * 60)}, ${HARD[i[5]]}</small></span><span class="res">${done[i[0]] ? done[i[0]] : ''}</span></a></li>`).join('')}</ul>${L.length > V.n ? '<div class="acts"><button type="button" class="btn" id="more">Показать ещё</button></div>' : ''}` : '<p>Ничего не нашлось. Попробуйте другое слово или тему.</p>';
}
const STOP = new Set('about above after again also another around because been before being below between both could does doing down during each even ever every from have having here hers himself into itself just like made make many more most much must myself need never only other over people really said same says shall should some such than that their them then there these they thing things this those through under until upon very want were what when where which while whom whose will with within without would your yours yourself today english learning story'.split(' '));
function gaps(paras) {      // слова для пропусков: равномерно по тексту, без имён, не чаще одного на предложение
  let s = V.seed * 7919 + V.it[0]; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, W = []; let k = 0;
  paras.forEach((p, i) => { for (const m of p.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) { k++; const w = m[0], prev = p.slice(Math.max(0, m.index - 2), m.index); if (/^[a-z]{5,11}$/.test(w) && !STOP.has(w) && !/["“(]/.test(prev)) W.push({ i, at: m.index, w, k }); } });
  const total = Math.max(1, k), want = Math.max(6, Math.min(15, Math.round(total / 38))), step = total / want, out = []; for (let g = 0; g < want; g++) { const c = W.filter(x => x.k >= g * step + 3 && x.k < (g + 1) * step - 4 && !out.some(o => o.w === x.w)); if (c.length) out.push(c[Math.floor(rnd() * c.length)]); }
  return out;
}
async function pageRec(id) {
  V.all ||= await load('voa.json'); const it = V.all.items.find(i => String(i[0]) === id); if (!it) { location.hash = '#voa'; return; }
  const d = (await load(`voa/${it[6]}.json`))[id]; Object.assign(V, { it, d, seed: 1, ans: {}, show: false }); V.g = gaps(d.x); drawRec();
  play('https://voa-audio.voanews.eu/' + it[3], it[1]);
}
function drawRec() {
  const { it, d, g, show } = V; let n = 0;
  const body = d.x.map((p, i) => { const L = g.filter(x => x.i === i).sort((a, b) => a.at - b.at); let o = 0, h = ''; for (const x of L) { const v = V.ans[n] || '', ok = norm(v) === norm(x.w); h += esc(p.slice(o, x.at)); h += show ? `<span class="g"><input value="${esc(v)}" readonly class="${ok ? 'ok' : 'no'}" aria-label="Пропуск ${n + 1}">${ok ? '' : `<b>${esc(x.w)}</b>`}</span>` : `<span class="g"><i>${n + 1}</i><input data-v="${n}" value="${esc(v)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Пропуск ${n + 1}"></span>`; o = x.at + x.w.length; n++; } return `<p>${h}${esc(p.slice(o))}</p>`; }).join('');
  const got = g.filter((x, i) => norm(V.ans[i]) === norm(x.w)).length;
  main.innerHTML = `<p><a href="#voa">Все записи</a></p><h1 lang="en">${esc(it[1])}</h1><p class="lead">Слушайте и вписывайте пропущенные слова. ${g.length} ${pl(g.length, 'пропуск', 'пропуска', 'пропусков')}.</p>${show ? `<div class="score"><div><b>${got} из ${g.length}</b>${pl(g.length, 'слово', 'слова', 'слов')} верно</div></div>` : ''}<div class="txt fill" lang="en">${body}</div><div class="acts">${show ? '<button type="button" class="btn pri" id="vnew">Другие пропуски</button>' : '<button type="button" class="btn pri" id="vchk">Проверить</button>'}</div>` +
    (d.w?.length ? `<h2 class="sec">Слова из записи</h2><div class="voc" lang="en">${d.w.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : '') + `<p class="muted">Источник: <a href="https://learningenglish.voanews.com/a/${it[0]}.html" target="_blank" rel="noopener">learningenglish.voanews.com</a></p>`;
}

// ---------- аудиокниги ----------
async function pageBooks() { const B = await load('books.json'); main.innerHTML = `<h1>Аудиокниги</h1><p class="lead">${B.length} ${pl(B.length, 'книга', 'книги', 'книг')}, ${B.reduce((a, b) => a + b.n, 0).toLocaleString('ru-RU')} глав. Живая речь без упрощений, поэтому подходит с уровня B2. Начните с коротких сказок.</p><ul class="list">${B.map(b => `<li><a class="row" href="#b/${b.id}"><span class="no" aria-hidden="true">♪</span><span><b lang="en">${esc(b.t)}</b><small>${esc(b.by)}, ${b.n} ${pl(b.n, 'глава', 'главы', 'глав')}, ${b.h < 1 ? mins(b.h * 3600) : `${Math.round(b.h)} ч`}</small></span><span></span></a></li>`).join('')}</ul>`; }
async function pageBook(id) { const b = await load(`books/${id}.json`), last = store.get('book.' + id, -1); main.innerHTML = `<p><a href="#books">Все книги</a></p><h1 lang="en">${esc(b.t)}</h1><p class="lead">${esc(b.by)}. Запись LibriVox, <a href="https://archive.org/details/${esc(id)}" target="_blank" rel="noopener">страница книги</a>.</p><ul class="list">${b.tr.map((x, i) => `<li><button type="button" class="row" data-tr="${i}"><span class="no">${i + 1}</span><span><b lang="en">${esc(x[1])}</b><small>${x[2] ? mins(x[2]) : ''}${i === last ? ', слушали последней' : ''}</small></span><span aria-hidden="true">▶</span></button></li>`).join('')}</ul>`; T.book = b; }
function track(i) { const b = T.book, x = b.tr[i]; if (!x) return; store.set('book.' + b.id, i); play(`https://archive.org/download/${b.id}/${encodeURIComponent(x[0])}`, x[1], { auto: true, onend: () => track(i + 1) }); }

// ---------- события ----------
main.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.start) start(d.start); else if (d.part) location.hash = '#t/' + d.part;
  else if (d.go != null) { T.part = +d.go; draw(); if (T.mode === 'train' || T.all) cue(false); scrollTo(0, 0); }
  else if (b.id === 'chk') { T.done[T.t.parts[T.part].n] = 1; au.pause(); if (!T.one && T.t.parts.every(p => T.done[p.n])) finish(); draw(); scrollTo(0, 0); }
  else if (b.id === 'sub') { const left = T.t.parts.flatMap(items).filter(i => !T.ans[i.n]).length; if (left && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = `Без ответа: ${left}. Сдать всё равно`; return; } finish(); T.mode = 'train'; T.part = 0; draw(); cue(false); scrollTo(0, 0); }
  else if (b.id === 'again') { if (T.one || !T.all) { const p = T.t.parts[T.part]; delete T.done[p.n]; for (const i of items(p)) delete T.ans[i.n]; draw(); cue(false); scrollTo(0, 0); } else pageTest(T.t.id); }
  else if (d.hear) { const [pn, n] = d.hear.split('/'), p = T.t.parts.find(x => x.n === +pn), i = p.audio.findIndex(l => l[1]?.includes?.(p.why[n])), m = p.marks?.find(x => x[0] === i); play(partSrc(T.t, p), `Часть ${p.n}: ${p.topic}`, { at: Math.max(0.1, (m?.[1] || 0) - 0.4), auto: true }); }
  else if (b.id === 'more') { V.n += 40; listVoa(); }
  else if (b.id === 'vchk') { V.show = true; const got = V.g.filter((x, i) => norm(V.ans[i]) === norm(x.w)).length, r = store.get('voa', {}); r[V.it[0]] = `${got} из ${V.g.length}`; store.set('voa', r); drawRec(); scrollTo(0, 0); }
  else if (b.id === 'vnew') { V.seed++; V.ans = {}; V.show = false; V.g = gaps(V.d.x); drawRec(); scrollTo(0, 0); }
  else if (d.tr) track(+d.tr);
});
main.addEventListener('input', e => { const t = e.target; if (t.dataset.n) T.ans[t.dataset.n] = t.value; else if (t.dataset.v) V.ans[t.dataset.v] = t.value; else if (t.id === 'vq') { V.q = t.value; V.n = 30; listVoa(); } });
main.addEventListener('change', e => { const t = e.target; if (t.dataset.n) T.ans[t.dataset.n] = t.value; else if (t.id === 'vc') { V.c = t.value; V.n = 30; listVoa(); } });
main.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return; const I = [...main.querySelectorAll('input[data-n]:not([type=radio]),input[data-v]')], k = I.indexOf(e.target); if (k >= 0) { e.preventDefault(); I[k + 1]?.focus(); } });
async function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'ielts', [k, id, x] = h.split('/'); stop();
  for (const a of $('tabs').children) { const s = a.getAttribute('href').slice(1), on = s === k || (k === 't' && id?.startsWith(s)) || (k === 'v' && s === 'voa') || (k === 'b' && s === 'books'); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  try { if (k === 't') await pageTest(id, +x || 0); else if (k === 'v') await pageRec(id); else if (k === 'b') await pageBook(id); else if (k === 'voa') await pageVoa(); else if (k === 'books') await pageBooks(); else await pageExam(k === 'cefr' ? 'cefr' : 'ielts'); }
  catch (e) { console.error(e); main.innerHTML = '<h1>Не загрузилось</h1><p>Проверьте интернет и обновите страницу.</p>'; }
  document.title = `${main.querySelector('h1')?.textContent || 'Listening'} — Listening`; scrollTo(0, 0);
}
addEventListener('hashchange', route); route();
window.LISTEN = { svgMap, T, V, P, right, norm, gaps, items, EXAM };
})();

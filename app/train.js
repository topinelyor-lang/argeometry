// Тренажёр: случайные задачи по темам, где на экзаменах теряют больше всего баллов. Условие стоит моделью (и в AR),
// ответ проверяется сразу, решение раскрывается по шагам. Слабые темы выпадают чаще.
(() => {
const { TASKS, num, ex, esc } = window.APPLIED, LAB = window.LAB, G = window.GEO, C = window.CONTENT, M = window.MODELS, $ = id => document.getElementById(id), box = $('lab');
const R = Math.random, pick = a => a[Math.floor(R() * a.length)], int = (a, b) => a + Math.floor(R() * (b - a + 1));
const KEY = 'argeo.train', load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, save = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
const applied = (t, p) => ({ text: TASKS[t].text(p), ans: TASKS[t].ans(p), scene: () => TASKS[t].scene(p) });
const TRI = [[3, 4, 5], [5, 12, 13], [8, 15, 17], [6, 8, 10], [9, 12, 15]];
const solve = (key, p, q, text, k = 1, extra = {}) => { const s = window.SOLVE.sceneOf(key, p, q, extra); return { text, ans: s.v / k, scene: () => window.SOLVE.sceneOf(key, p, q, extra) }; };
const PI = Math.PI;
const TOPICS = {
  water: ['Вода и погружение', () => { const t = pick(['pour', 'sink', 'cone']); if (t === 'pour') { const n = pick([2, 3, 4]); return applied(t, { n, h: n * n * int(1, n === 4 ? 2 : 4) }); } if (t === 'cone') return applied(t, { v: int(2, 9) * 10, n: pick([2, 2, 3]) }); const h = pick([10, 12, 15, 20]); return applied(t, { h, V: h * int(10, 30) * 10, d: int(2, 6) }); }],
  scale: ['Во сколько раз?', () => { const n = int(2, 5), q = pick(['V', 'S', 'inv']), b = pick(['cube', 'ball', 'cone', 'cyl']), a = applied('scale', { n, b }); if (q === 'V') return a; const who = { cube: 'рёбра куба', ball: 'радиус шара', cone: 'размеры конуса', cyl: 'размеры цилиндра' }[b]; return q === 'S' ? { ...a, text: `Все ${who} увеличили ${window.APPLIED.times(n)}.`.replace('Все радиус', 'Радиус') + ' Во сколько раз увеличилась площадь поверхности?', ans: n * n } : { ...a, text: `Объём ${{ cube: 'куба', ball: 'шара', cone: 'конуса', cyl: 'цилиндра' }[b]} увеличился ${window.APPLIED.times(n ** 3)}, форма осталась прежней. Во сколько раз увеличились его размеры?`, ans: n }; }],
  compose: ['Составное тело', () => { const a = int(5, 10), c = int(4, 8); return applied('notch', { a, b: int(2, 6), c, m: int(1, a - 2), n: int(1, c - 2), q: pick(['V', 'S']) }); }],
  round: ['Цилиндр, конус, шар', () => pick([
    () => { const r = int(2, 9), h = int(3, 12); return solve('cylinder', { r, h }, 'S', `Радиус основания цилиндра ${r} см, высота ${h} см. Найдите площадь полной поверхности и разделите её на π.`, PI); },
    () => { const r = int(2, 6), h = 3 * int(1, 5); return solve('cone', { r, h }, 'V', `Радиус основания конуса ${r} см, высота ${h} см. Найдите объём и разделите его на π.`, PI); },
    () => { const [r, h, l] = pick(TRI); return solve('cone', { r, h }, 'Sb', `Радиус основания конуса ${r} см, высота ${h} см. Найдите площадь боковой поверхности и разделите её на π.`, PI); },
    () => { const D = 2 * int(2, 9); return solve('sphere', { R: D / 2 }, 'S', `Диаметр шара ${D} см. Найдите площадь поверхности шара и разделите её на π.`, PI, { D: 1 }); },
    () => { const R0 = 3 * int(1, 3); return solve('sphere', { R: R0 }, 'V', `Радиус шара ${R0} см. Найдите объём шара и разделите его на π.`, PI); }])()],
  triangle: ['Найти нужный треугольник', () => pick([
    () => { const [r, h] = pick(TRI); return solve('cone', { r, h }, 'l', `Радиус основания конуса ${r} см, высота ${h} см. Найдите образующую.`); },
    () => { const [r, h, l] = pick(TRI); return { ...solve('cone', { r, h }, 'V', `Образующая конуса ${l} см, радиус основания ${r} см. Найдите объём и разделите его на π.`, PI, { l: 1 }) }; },
    () => { const [m, h, l] = pick(TRI); return solve('pyramid', { a: 2 * m, h }, 'm', `Сторона основания правильной четырёхугольной пирамиды ${2 * m} см, высота ${h} см. Найдите апофему.`); },
    () => { const [a, b, c] = pick([[2, 3, 6], [1, 2, 2], [4, 4, 7], [2, 6, 9], [3, 4, 12], [6, 6, 7]]); return solve('box', { a, b, c }, 'd', `Измерения прямоугольного параллелепипеда ${a}, ${b} и ${c} см. Найдите его диагональ.`); }])()],
  poly: ['Призма и пирамида', () => pick([
    () => { const a = int(2, 9), h = int(3, 12); return solve('prism4', { a, h }, 'S', `Сторона основания правильной четырёхугольной призмы ${a} см, высота ${h} см. Найдите площадь полной поверхности в см².`); },
    () => { const a = int(3, 9), h = 3 * int(1, 4); return solve('pyramid', { a, h }, 'V', `Сторона основания правильной четырёхугольной пирамиды ${a} см, высота ${h} см. Найдите объём в см³.`); },
    () => { const [m, h] = pick([[3, 4], [6, 8], [5, 12], [9, 12]]); return solve('pyramid', { a: 2 * m, h }, 'S', `Сторона основания правильной четырёхугольной пирамиды ${2 * m} см, высота ${h} см. Найдите площадь полной поверхности в см².`); },
    () => { const a = int(2, 8), h = int(3, 12); return solve('prism6', { a, h }, 'Sb', `Сторона основания правильной шестиугольной призмы ${a} см, боковое ребро ${h} см. Найдите площадь боковой поверхности в см².`); }])()],
  angle: ['Углы', () => { const [key, kind, a, b, name] = pick([['cube', 'll', 'AB₁', 'BC₁', 'прямыми AB₁ и BC₁'], ['cube', 'll', 'AC', 'B₁D₁', 'прямыми AC и B₁D₁'], ['cube', 'lp', 'AB₁', 'ABC', 'прямой AB₁ и плоскостью ABC'], ['cube', 'll', 'A₁B', 'AC', 'прямыми A₁B и AC'], ['cube', 'lp', 'A₁D', 'ABB₁', 'прямой A₁D и плоскостью ABB₁'], ['tetra', 'll', 'SA', 'BC', 'прямыми SA и BC'], ['cube', 'pp', 'ABC₁', 'ABC', 'плоскостями ABC₁ и ABC'], ['cube', 'll', 'AC₁', 'BD', 'прямыми AC₁ и BD']]);
    const s = G.solid(key, { a: 6 }), mk = () => LAB.solveA(s, kind, LAB.split(a), LAB.split(b)), r = mk(); return { text: `${key === 'cube' ? 'В кубе ABCDA₁B₁C₁D₁' : 'В правильном тетраэдре SABC'} найдите угол между ${name}. Ответ дайте в градусах.`, ans: r.value, scene: () => { const q = mk(); return { items: [...LAB.bodyItems(s), ...q.items], labels: [...LAB.vertLabels(s), ...q.labels], size: s.size, focus: Object.values(s.V), steps: q.steps }; } }; }],
  section: ['Сечения', () => { for (;;) { const s = G.solid(pick(['cube', 'pyr4', 'prism3', 'pyr3'])), e = s.edges.slice().sort(() => R() - 0.5).slice(0, 3), t = G.trace(s, e.map(([a, b], i) => ({ name: 'MNK'[i], p: G.v.mid(s.V[a], s.V[b]) }))); if (t.error || !t.ok || t.steps.length < 4) continue;
    return { text: `${s.name}. Точки M, N и K — середины рёбер ${e.map(x => x.join('')).join(', ')}. Сколько сторон у сечения плоскостью MNK?`, ans: t.sec.pts.length, scene: () => window.LAB.traceScene(s, t, e.map(([a, b], i) => ({ n: 'MNK'[i], p: G.v.mid(s.V[a], s.V[b]) }))) }; } }],
};
M.train = { custom: true, thumb: '<svg viewBox="0 0 100 100" aria-hidden="true"><path class="v" d="M20 14H80V86H20Z"/><path class="x" d="M32 34 38 40 50 27M32 56 38 62 50 49"/><path class="h" d="M58 34H70M58 56H70M32 74H70"/></svg>' };
C.bodies.train = {
  name: 'Тренажёр к экзамену', lead: 'Случайные задачи по темам, на которых теряют больше всего баллов. Не получилось — откройте решение по шагам и поставьте его на стол.', dims: 'размеры как в задаче',
  def: 'Темы подобраны по отчётам экзаменаторов: вода и погружение, сечения, масштаб, формулы тел вращения, поиск прямоугольного треугольника. Слабые темы выпадают чаще.', formulas: [], facts: ['Десять задач в день — около четверти часа.', 'Если ответ неверный, сначала посмотрите на модель, потом открывайте шаги.'], quiz: [['Что делать первым в задаче по стереометрии?', ['подставлять числа', 'сделать чертёж и найти, что дано', 'искать ответ', 'умножить всё'], 1, 'Большинство ошибок появляется ещё до вычислений: неверно прочитано условие или чертёж.'], ['В ответе просят «разделите на π». Объём равен 96π. Что писать?', ['96π', '301,59', '96', '0,96'], 2, 'После деления на π остаётся 96.'], ['Радиус дан в сантиметрах, высота в метрах. Что сначала?', ['сразу подставить', 'привести к одной единице', 'сложить', 'поделить'], 1, 'Иначе ответ ошибётся в 100 раз.']], calc: null,
};
const T = { topic: 'mix', cur: null, step: 0, state: 'ask', val: '', run: 0 };
const stat = () => load().t || {};
function next() {
  const st = stat(); let k = T.topic;
  if (k === 'mix') { const w = Object.keys(TOPICS).map(x => { const [ok = 0, n = 0] = st[x] || []; return [x, 1 + 2 * (1 - (ok + 1) / (n + 2))]; }); let q = R() * w.reduce((a, b) => a + b[1], 0); k = w.find(([, v]) => (q -= v) <= 0)[0]; }
  T.cur = { k, ...TOPICS[k][1]() }; Object.assign(T, { step: 0, state: 'ask', val: '' });
  const sc = T.cur.scene(); T.cur.steps = sc.steps; window.SCENE.show({ ...sc, onStep: n => { if (T.step !== n) { T.step = n; if (T.state !== 'ask') steps(); } } }, { fresh: true }); window.SCENE.lock(true); draw();
}
function check() {
  const v = parseFloat(String(T.val).replace(',', '.').replace(/[^\d.\-]/g, '')); if (!Number.isFinite(v)) return;
  const ok = Math.abs(v - T.cur.ans) <= Math.max(0.011, Math.abs(T.cur.ans) * 0.002), d = load(), t = d.t || {}, [a = 0, n = 0] = t[T.cur.k] || []; t[T.cur.k] = [a + ok, n + 1]; d.t = t; d.n = (d.n || 0) + 1; d.ok = (d.ok || 0) + ok; save(d);
  T.state = ok ? 'ok' : 'no'; T.run = ok ? T.run + 1 : 0; window.SCENE.lock(false); draw();
}
function steps() { const el = $('labSteps'); if (el) el.innerHTML = LAB.stepsHTML(T.cur.steps, T.step); }
function draw() {
  const d = load(), c = T.cur, st = stat(), weak = Object.entries(st).filter(([, [ok, n]]) => n >= 2 && ok / n < 0.7).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
  box.innerHTML = `<div class="lab-top"><span>Решено: <b>${d.ok || 0}</b> из ${d.n || 0}</span><span>Подряд верно: <b>${T.run}</b></span></div><p class="lab-task">${esc(c.text)}</p>` +
    (T.state === 'ask' ? `<form class="lab-ans" id="trForm"><input id="trIn" inputmode="decimal" autocomplete="off" placeholder="Ваш ответ" aria-label="Ваш ответ"><button type="submit" class="fx-scan">Проверить</button></form><div class="fx-act"><button type="button" class="fx-btn" data-give="1">Не знаю, показать решение</button></div>`
      : `<p class="lab-res ${T.state === 'ok' ? 'ok' : 'no'}" role="status">${T.state === 'ok' ? 'Верно' : T.state === 'no' ? `Неверно. Ваш ответ ${esc(T.val)}, правильный — ${ex(c.ans)}` : `Ответ: ${ex(c.ans)}`}</p><div class="fx-act"><button type="button" class="fx-scan" data-next="1">Следующая задача</button></div><div id="labSteps"></div>`) +
    `<details class="fx-form"><summary>Темы и результаты</summary><div class="fx-chips"><button type="button" data-topic="mix" aria-pressed="${T.topic === 'mix'}">Все темы</button>${Object.entries(TOPICS).map(([k, [n]]) => `<button type="button" data-topic="${k}" aria-pressed="${k === T.topic}">${esc(n)}</button>`).join('')}</div>` +
    `${Object.keys(st).length ? `<ul class="lab-topics">${Object.entries(TOPICS).filter(([k]) => st[k]).map(([k, [n]]) => `<li><span>${esc(n)}</span><i>${st[k][0]} из ${st[k][1]}</i></li>`).join('')}</ul>` : ''}${weak.length ? `<p class="hint">Повторите: ${weak.slice(0, 2).map(([k]) => esc(TOPICS[k][0].toLowerCase())).join(', ')}.</p>` : ''}</details>`;
  if (T.state !== 'ask') steps();
  $('trForm')?.addEventListener('submit', e => { e.preventDefault(); T.val = $('trIn').value; check(); });
}
window.LABS.train = {
  open(q) { const k = new URLSearchParams(q || '').get('topic'); if (TOPICS[k]) T.topic = k; history.replaceState(null, '', '#train' + (T.topic === 'mix' ? '' : '?topic=' + T.topic)); next(); },
  click(b) { const d = b.dataset; if (d.next) next(); else if (d.give) { T.state = 'give'; T.run = 0; window.SCENE.lock(false); draw(); } else if (d.topic) { T.topic = d.topic; history.replaceState(null, '', '#train' + (d.topic === 'mix' ? '' : '?topic=' + d.topic)); next(); } else if (d.go) window.SCENE.go(T.step + +d.go); },
  input() {},
};
window.TRAIN = { TOPICS };
})();

// Лаборатории задач: «Сечение по трём точкам» и «Углы и расстояния».
// Ученик задаёт тело и точки (касанием модели или кнопками), а решение раскрывается по шагам — в окне и в AR.
(() => {
const G = window.GEO, { add, sub, mul, dot, cross, len, unit, dist, mid, same } = G.v, C = window.CONTENT, M = window.MODELS;
const $ = id => document.getElementById(id), box = $('lab'), mv = $('mv');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (x, d = 2) => (Math.abs(x) < 1e-9 ? 0 : x).toLocaleString('ru-RU', { maximumFractionDigits: d });
const ex = (x, d = 2) => { const n = G.nice(x); return n == null ? num(x, d) : n; };            // точно, если получается: 5√3
const both = (x, u = '') => { const n = G.nice(x), a = num(x); return (n && n !== a && /[√/]/.test(n) ? `${n} ≈ ${a}` : a) + u; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('argeo.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('argeo.' + k, JSON.stringify(v)); } catch {} } };
window.LABS = {};
let ownOpen = false;
const keepOpen = () => $('labOwn').addEventListener('toggle', e => { ownOpen = e.target.open; });

// ---------- общее ----------
const bodyItems = (s, alpha = 0.16) => {
  const pos = [], idx = []; for (const f of s.faces) { const b = pos.length / 3; f.forEach(v => pos.push(...s.V[v])); for (let i = 1; i + 1 < f.length; i++) idx.push(b, b + i, b + i + 1); }
  return [{ kind: 'body', mesh: { pos, idx }, alpha }, { kind: 'edge', line: s.edges.map(([a, b]) => [s.V[a], s.V[b]]), r: 0.8 }];
};
const vertLabels = s => Object.entries(s.V).map(([t, p]) => ({ t, p: add(p, mul(unit(sub(p, s.c)), s.size * 0.06)) }));
const solidChips = (cur, keys) => `<div class="fx-chips" role="group" aria-label="Тело">${keys.map(k => `<button type="button" data-solid="${k}" aria-pressed="${k === cur}">${esc(G.SOLIDS[k].name)}</button>`).join('')}</div>`;
const sliders = s => `<div class="fx-params">${G.SOLIDS[s.key].params.map(([k, l]) => `<label class="fx-p"><span>${esc(l)}</span><input type="range" data-par="${k}" min="1" max="30" step="1" value="${s.p[k]}"><output>${k} = ${num(s.p[k])} см</output></label>`).join('')}</div>`;
function stepsHTML(steps, n, locked) {
  return `<div class="lab-steps"><div class="lab-nav"><button type="button" class="fx-btn" data-go="-1"${n ? '' : ' disabled'}>Назад</button><b>${n ? `Шаг ${n} из ${steps.length}` : `Решение: ${steps.length} ${plural(steps.length, 'шаг', 'шага', 'шагов')}`}</b><button type="button" class="fx-scan" data-go="1"${n >= steps.length || locked ? ' disabled' : ''}>Дальше</button></div>` +
    `<ol reversed>${steps.slice(0, n).map((s, i) => `<li data-n="${i + 1}"${i === n - 1 ? ' class="now" aria-current="step"' : ''}><p>${esc(s.text)}</p>${s.math ? `<p class="lab-math">${esc(s.math)}</p>` : ''}${s.why ? `<details${i === n - 1 ? ' open' : ''}><summary>Почему</summary>${esc(s.why)}</details>` : ''}</li>`).reverse().join('')}</ol></div>`;
}
const plural = (n, a, b, c) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d > 1 && d < 5 && (h < 12 || h > 14) ? b : c; };
const svg = d => `<svg viewBox="0 0 100 100" aria-hidden="true">${d}</svg>`;

// ================= Сечение по трём точкам =================
M.section3 = { custom: true, thumb: svg('<path class="v" d="M20 34 58 34 58 80 20 80Z M20 34 42 16 80 16 58 34 M80 16V62L58 80"/><path class="x" d="M39 34 20 60 38 80 69 71 80 40 61 16Z"/>') };
C.bodies.section3 = {
  name: 'Сечение по трём точкам', lead: 'Поставьте точки M, N и K на рёбрах — приложение построит сечение по шагам, как в тетради. Шаги можно листать прямо в AR.', dims: 'размеры как в задаче',
  def: 'Сечение многогранника плоскостью — многоугольник, стороны которого лежат на гранях. Чтобы построить его, находим по очереди отрезки, по которым плоскость пересекает грани.',
  formulas: [['Две точки в одной грани', 'соединяем'], ['Параллельные грани', 'параллельные стороны'], ['Нет второй точки', 'продолжаем до ребра']],
  facts: ['Сторон у сечения не больше, чем граней у тела: у куба — не больше шести, у треугольной пирамиды — не больше четырёх.', 'Соединять можно только точки, лежащие в одной грани. Отрезок между точками разных граней идёт внутри тела и стороной сечения не бывает — это самая частая ошибка.',
    'Если точка нужна, а её нет, продолжите сторону сечения и ребро, лежащие в одной плоскости: их пересечение даёт новую точку.'],
  quiz: [
    ['Можно ли соединить две точки сечения, лежащие в разных гранях?', ['да, всегда', 'нет, отрезок пройдёт внутри тела', 'только в кубе', 'только в пирамиде'], 1, 'Сторона сечения лежит на грани, поэтому обе её точки должны быть в одной грани.'],
    ['Плоскость пересекает две параллельные грани куба. Как расположены эти стороны сечения?', ['перпендикулярны', 'параллельны', 'пересекаются', 'как угодно'], 1, 'Плоскость пересекает две параллельные плоскости по параллельным прямым.'],
    ['Сколько сторон НЕ может быть у сечения куба?', ['3', '5', '6', '7'], 3, 'Граней шесть, и на каждой не больше одной стороны сечения.'],
    ['Что такое след секущей плоскости?', ['центр сечения', 'прямая, по которой она пересекает плоскость основания', 'самая длинная сторона', 'проекция вершины'], 1, 'Через след находят точки на продолжениях рёбер основания.'],
    ['M, N, K — середины рёбер AB, CC₁ и A₁D₁ куба. Что в сечении?', ['треугольник', 'квадрат', 'пятиугольник', 'правильный шестиугольник'], 3, 'Плоскость проходит через центр куба перпендикулярно диагонали и пересекает все шесть граней.']],
  calc: null,
};
const P = { s: null, pts: [], act: 0, step: 0, res: null, guess: null };
const SNAP = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
const KEYS3 = ['cube', 'box', 'prism3', 'prism6', 'pyr3', 'pyr4', 'pyr6'];
const EX = { cube: [['AB', 0.5], ['CC₁', 0.5], ['A₁D₁', 0.5]], box: [['AA₁', 0.7], ['BC', 0.5], ['CC₁', 0.25]], prism3: [['AA₁', 0.5], ['BC', 0.5], ['B₁C₁', 0.25]], prism6: [['AA₁', 0.5], ['BC', 0.5], ['DD₁', 0.75]], pyr3: [['SA', 0.5], ['SB', 0.33], ['BC', 0.75]], pyr4: [['SA', 0.5], ['SB', 0.3], ['SC', 0.5]], pyr6: [['SA', 0.5], ['SC', 0.5], ['SD', 0.25]] };
const edgeName = e => e.join('');
const ends = (s, name) => s.edges.find(e => edgeName(e) === name) || null;
const ptPos = (s, q) => { const [a, b] = ends(s, q.e); return mid(s.V[a], s.V[b], q.t); };
const where = q => { const s = P.s, [a, b] = ends(s, q.e), k = q.t; if (k < 1e-6) return `вершина ${a}`; if (k > 1 - 1e-6) return `вершина ${b}`; if (Math.abs(k - 0.5) < 1e-6) return `середина ребра ${q.e}`; const f = [[1, 2], [2, 1], [1, 3], [3, 1], [1, 4], [4, 1], [2, 3], [3, 2]].find(([m, n]) => Math.abs(k - m / (m + n)) < 0.004); return `на ребре ${q.e}, ${f ? `${a}${q.n} : ${q.n}${b} = ${f[0]} : ${f[1]}` : `${a}${q.n} = ${num(k * dist(s.V[a], s.V[b]), 1)} см`}`; };

function solve3(fresh) {
  const g = P.pts.map(q => ({ name: q.n, p: ptPos(P.s, q) }));
  const dup = g.some((a, i) => g.some((b, j) => j > i && same(a.p, b.p, 1e-4)));
  P.res = dup ? { error: 'Две точки совпали. Сдвиньте одну из них.' } : G.trace(P.s, g);
  P.step = 0; P.guess = null; draw3(fresh); render3();
  history.replaceState(null, '', '#section3?' + query3());
}
function query3() { const u = new URLSearchParams({ s: P.s.key }); for (const [k, v] of Object.entries(P.s.p)) u.set(k, v); for (const q of P.pts) u.set(q.n, `${q.e}.${Math.round(q.t * 1000)}`); return u.toString(); }
// Сцена построения: данные точки, затем по шагам стороны сечения и вспомогательные линии.
function traceScene(s, r, pts) {
  const items = bodyItems(s), ls = vertLabels(s), focus = Object.values(s.V).slice(), off = p => add(p, mul(unit(add(sub(p, s.c), [1e-6, 0, 0])), s.size * 0.05));
  pts.forEach(q => { items.push({ kind: 'dot', dot: q.p, color: '#ff5a4e', r: 1.2 }); ls.push({ t: q.n, p: off(q.p), cls: 'x' }); });
  if (r && !r.error) r.steps.forEach((st, i) => { const n = i + 1;
    for (const [a, b, k] of st.segs) { items.push({ step: n, kind: k === 'edge' ? 'aux' : k, line: [[a, b]], dash: k !== 'side', r: k === 'side' ? 1.7 : 0.9 }); if (k !== 'side') focus.push(...[a, b].filter(p => dist(p, s.c) < s.size * 2.2)); }
    for (const p of st.pts) { items.push({ step: n, kind: p.aux ? 'aux' : 'side', dot: p.p }); ls.push({ step: n, t: p.name, p: off(p.p), cls: p.aux ? 'aux' : 'x' }); }
    if (st.fill) items.push({ step: n, kind: 'fill', poly: r.sec.pts.map(q => q.p), alpha: 0.72 }); });
  return { items, labels: ls, size: s.size, focus, steps: r?.steps || [] };
}
function draw3(fresh) {
  window.SCENE.show({ ...traceScene(P.s, P.res, P.pts.map(q => ({ n: q.n, p: ptPos(P.s, q) }))), onStep: n => { if (P.step !== n) { P.step = n; renderSteps3(); } } }, { step: P.step, fresh });
}
function guessHTML() {
  const r = P.res; if (!r || r.error) return ''; const max = Math.min(6, P.s.faces.length), opt = Array.from({ length: max - 2 }, (_, i) => i + 3), n = r.sec.pts.length;
  if (P.guess == null) return `<div class="lab-guess"><p>Сначала угадайте: сколько сторон будет у сечения?</p><div class="fx-chips">${opt.map(k => `<button type="button" data-guess="${k}">${k}</button>`).join('')}<button type="button" data-guess="0">Не знаю</button></div></div>`;
  return P.step >= r.steps.length ? `<p class="lab-guess done">${P.guess === n ? 'Вы угадали.' : P.guess ? `Вы ответили ${P.guess}, а сторон ${n}.` : ''} Сечение: <b>${esc(r.sec.names.join(''))}</b> — ${esc(r.sec.name)}, S ≈ <b>${num(r.sec.area)} см²</b></p>` : `<p class="lab-guess">${P.guess ? `Ваш ответ: ${P.guess}. ` : ''}Проверим построением.</p>`;
}
function renderSteps3() { const el = $('labSteps'); if (!el) return; const r = P.res; el.innerHTML = r?.error ? `<p class="fx-err">${esc(r.error)}</p>` : guessHTML() + stepsHTML(r.steps, P.step, P.guess == null) + (r.ok ? '' : '<p class="hint">Для этих точек построение получается очень длинным, поэтому часть шагов пропущена. Готовое сечение верное.</p>'); }
function render3() {
  const s = P.s, names = s.edges.map(edgeName).sort();
  box.innerHTML = `<div id="labSteps"></div><div class="fx-act"><button type="button" class="fx-btn" data-rnd="1">Случайная задача</button></div>` +
    `<details class="fx-form" id="labOwn"${ownOpen ? ' open' : ''}><summary>Своя задача: тело и точки</summary>${solidChips(s.key, KEYS3)}${sliders(s)}<p class="fx-type"><b>Точки.</b> Выберите точку и коснитесь ребра на модели или настройте здесь.</p>${P.pts.map((q, i) => `<div class="lab-pt${i === P.act ? ' on' : ''}"><button type="button" data-act="${i}" aria-pressed="${i === P.act}">${q.n}</button><label>ребро <select data-edge="${i}">${names.map(n => `<option${n === q.e ? ' selected' : ''}>${n}</option>`).join('')}</select></label><input type="range" min="0" max="1000" step="10" value="${Math.round(q.t * 1000)}" data-t="${i}" aria-label="Положение точки ${q.n}"><small id="labW${i}">${esc(where(q))}</small></div>`).join('')}</details>`;
  keepOpen(); renderSteps3();
}
function setSolid3(key, p, pts) { P.s = G.solid(key, p); P.pts = (pts || EX[key]).map(([e, t], i) => ({ n: 'MNK'[i], e, t })); P.act = 0; }
function random3() {
  for (let k = 0; k < 60; k++) { const E = P.s.edges.map(edgeName), pts = [0, 1, 2].map(() => [E[Math.floor(Math.random() * E.length)], [0.5, 0.5, 1 / 3, 2 / 3, 0.25, 0.75][Math.floor(Math.random() * 6)]]); if (new Set(pts.map(q => q[0])).size < 3) continue;
    const r = G.trace(P.s, pts.map(([e, t], i) => ({ name: 'MNK'[i], p: ptPos(P.s, { e, t }) }))); if (!r.error && r.ok && r.sec.pts.length >= 4 && r.steps.length >= 4) { P.pts = pts.map(([e, t], i) => ({ n: 'MNK'[i], e, t })); break; } }
  P.act = 0; solve3(false);
}
// Касание модели → ближайшая точка ребра.
let down = null;
mv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, Date.now()]; });
mv.addEventListener('pointerup', e => {
  if (!down || !window.SCENE.active || cur !== 'section3' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8 || Date.now() - down[2] > 500 || e.target.closest?.('.arsteps')) return;
  const hit = mv.positionAndNormalFromPoint?.(e.clientX, e.clientY); if (!hit) return;
  const k = window.SCENE.k, p = [hit.position.x / k, -hit.position.z / k, hit.position.y / k], s = P.s; let best = null;
  for (const e2 of s.edges) { const n = edgeName(e2), [a, b] = ends(s, n), A = s.V[a], d = sub(s.V[b], A), t = Math.max(0, Math.min(1, dot(sub(p, A), d) / dot(d, d))), q = dist(p, add(A, mul(d, t))); if (!best || q < best.q) best = { q, n, t }; }
  if (best.q > s.size * 0.16) return; const sn = SNAP.find(v => Math.abs(v - best.t) < 0.045);
  Object.assign(P.pts[P.act], { e: best.n, t: sn ?? best.t }); P.act = (P.act + 1) % 3; solve3(false);
});
window.LABS.section3 = {
  open(q) { const u = new URLSearchParams(q || ''), key = G.SOLIDS[u.get('s')] && KEYS3.includes(u.get('s')) ? u.get('s') : P.s?.key || 'cube';
    if (u.has('s') || !P.s) { const par = Object.fromEntries(G.SOLIDS[key].params.map(([k]) => [k, +u.get(k)])); setSolid3(key, par); for (const x of P.pts) { const v = u.get(x.n)?.match(/^(.+)\.(\d+)$/); if (v && ends(P.s, v[1])) { x.e = v[1]; x.t = Math.min(1, +v[2] / 1000); } } }
    solve3(true); },
  click(b) { if (b.dataset.solid) { setSolid3(b.dataset.solid); solve3(true); } else if (b.dataset.act) { P.act = +b.dataset.act; render3(); } else if (b.dataset.rnd) random3(); else if (b.dataset.guess != null) { P.guess = +b.dataset.guess; renderSteps3(); } else if (b.dataset.go) window.SCENE.go(P.step + +b.dataset.go); },
  input(t) { if (t.dataset.par) { t.nextElementSibling.textContent = `${t.dataset.par} = ${t.value} см`; P.s = G.solid(P.s.key, { ...P.s.p, [t.dataset.par]: +t.value }); later(() => solve3(true)); } else if (t.dataset.t) { const i = +t.dataset.t, v = +t.value / 1000, sn = SNAP.find(x => Math.abs(x - v) < 0.012); P.pts[i].t = sn ?? v; $('labW' + i).textContent = where(P.pts[i]); later(() => solve3(false)); } },
  change(t) { if (t.dataset.edge) { P.pts[+t.dataset.edge].e = t.value; solve3(false); } },
};
let timer = 0; const later = f => { clearTimeout(timer); timer = setTimeout(f, 250); };

// ================= Углы и расстояния =================
const KINDS = { ll: ['Угол между прямыми', 2, 2], lp: ['Угол между прямой и плоскостью', 2, 3], pp: ['Угол между плоскостями', 3, 3], dp: ['Расстояние от точки до плоскости', 1, 3], dl: ['Расстояние между скрещивающимися прямыми', 2, 2] };
M.angles = { custom: true, thumb: svg('<path class="v" d="M14 78H86L64 52H34Z"/><path class="x" d="M30 72 70 20M30 72 68 66"/><path class="h" d="M70 20 68 66"/>') };
C.bodies.angles = {
  name: 'Углы и расстояния', lead: 'Угол между прямой и плоскостью, расстояние между скрещивающимися прямыми и другие задачи второй части: сначала видно, что ищем, потом — как считать.', dims: 'размеры как в задаче',
  def: 'Угол и расстояние в пространстве всегда сводят к плоской картинке: находят прямоугольный треугольник или считают координатами. Здесь показаны оба способа: перпендикуляр на модели и формула рядом.',
  formulas: [['Прямая и прямая', 'cos φ = |a·b| / (|a|·|b|)'], ['Прямая и плоскость', 'sin φ = |a·n| / (|a|·|n|)'], ['Плоскость и плоскость', 'cos φ = |n₁·n₂| / (|n₁|·|n₂|)'], ['Точка и плоскость', 'd = |Ax₀+By₀+Cz₀+D| / |n|'], ['Скрещивающиеся прямые', 'd = |AC·n| / |n|, n = a×b']],
  facts: ['Угол между прямой и плоскостью считают через синус, а между прямыми и между плоскостями — через косинус. Это путают чаще всего.', 'Угол между прямой и плоскостью — это угол между прямой и её проекцией, поэтому он не больше 90°.', 'Расстояние между скрещивающимися прямыми — длина их общего перпендикуляра, он всего один.'],
  quiz: [
    ['Что такое угол между прямой и плоскостью?', ['угол с любой прямой плоскости', 'угол с нормалью', 'угол между прямой и её проекцией на плоскость', 'всегда 90°'], 2, 'Проекция даёт наименьший из углов между прямой и прямыми плоскости.'],
    ['Какую функцию даёт формула |a·n|/(|a|·|n|) для прямой и плоскости?', ['синус', 'косинус', 'тангенс', 'котангенс'], 0, 'Формула находит косинус угла с нормалью, а он равен синусу угла с плоскостью.'],
    ['Как называется отрезок, равный расстоянию между скрещивающимися прямыми?', ['медиана', 'апофема', 'общий перпендикуляр', 'след'], 2, 'Он перпендикулярен обеим прямым.'],
    ['Угол между прямыми AB₁ и BC₁ в кубе равен…', ['45°', '60°', '90°', '30°'], 1, 'AD₁ ∥ BC₁, а треугольник AB₁D₁ равносторонний: все стороны — диагонали граней.']],
  calc: null,
};
const Q = { s: null, kind: 'lp', a: ['A', 'B₁'], b: ['A', 'B', 'C'], act: 0, step: 0, res: null };
const EXA = [['cube', 'll', 'AB₁', 'BC₁'], ['cube', 'lp', 'AC₁', 'ABC'], ['cube', 'dl', 'AB₁', 'BC₁'], ['cube', 'dp', 'A', 'A₁BD'], ['cube', 'pp', 'A₁BD', 'ABC'], ['pyr4', 'lp', 'SA', 'ABC'], ['pyr4', 'pp', 'SAB', 'ABC'], ['pyr4', 'dl', 'SA', 'BD'], ['prism3', 'll', 'AB₁', 'BC₁'], ['prism6', 'dp', 'A', 'BB₁C'], ['tetra', 'dl', 'SA', 'BC'], ['tetra', 'pp', 'SAB', 'ABC']];
const KEYSA = ['cube', 'box', 'prism3', 'prism6', 'pyr3', 'pyr4', 'pyr6', 'tetra'];
const split = t => (t.match(/[A-FS]₁?/g) || []);
const v3 = a => `(${a.map(x => ex(x)).join('; ')})`;
const scaleInt = n => { const m = Math.max(...n.map(Math.abs)); let k = n.map(x => x / m); for (const q of [1, 2, 3, 4, 5, 6, 8, 10, 12]) if (k.every(x => Math.abs(x * q - Math.round(x * q)) < 1e-7)) return k.map(x => Math.round(x * q) || 0); return k.map(x => (Math.abs(x) < 1e-9 ? 0 : x)); };
const right = (o, a, b, r) => { const u = mul(unit(sub(a, o)), r), v = mul(unit(sub(b, o)), r); return [[add(o, u), add(add(o, u), v)], [add(add(o, u), v), add(o, v)]]; };
const arc = (o, a, b, r) => { const u = unit(sub(a, o)), w = unit(sub(b, o)), c = Math.max(-1, Math.min(1, dot(u, w))), t = Math.acos(c); if (t < 1e-3 || t > 3.14) return null; const v = unit(sub(w, mul(u, c))); return Array.from({ length: 17 }, (_, i) => add(o, add(mul(u, r * Math.cos(t * i / 16)), mul(v, r * Math.sin(t * i / 16))))); };

function solveA(s, kind, a, b) {
  const [title, na, nb] = KINDS[kind], A = a.map(v => s.V[v]), B = b.map(v => s.V[v]), ta = a.join(''), tb = b.join('');
  if (A.length !== na || B.length !== nb || [...A, ...B].some(p => !p)) return { error: `Нужно выбрать: ${na === 1 ? 'точку' : na === 2 ? 'две вершины прямой' : 'три вершины плоскости'} и ${nb === 2 ? 'две вершины прямой' : 'три вершины плоскости'}.` };
  const f = G.frame(s), steps = [], items = [], labels = [], R = s.size, st = (text, math, why, look) => steps.push({ text, math, why, look }), at = () => steps.length;
  const line = (p, q, step, o = {}) => items.push({ step, kind: 'side', line: [[p, q]], r: 1.5, ...o }), poly = (pts, step, color, alpha = 0.4) => items.push({ step, kind: 'fill', poly: pts, color, alpha });
  const dotL = (p, t, step, cls = 'x') => { items.push({ step, kind: 'dot', dot: p, color: '#ff5a4e' }); labels.push({ step, t, p: add(p, mul(unit(add(sub(p, s.c), [1e-6, 0, 0])), R * 0.05)), cls }); };
  const fp = (tri) => { const pl = G.plane3(...tri), sec = pl && G.section(s, pl); return { pl, pts: sec ? sec.pts.map(q => q.p) : tri }; };
  const coords = names => `${[...new Set(names)].map(n => `${n}${v3(f(s.V[n]))}`).join(', ')}`;
  const vec = (p, q) => sub(f(q), f(p)), ntext = (n) => v3(n);
  const planeEq = (tri, nm) => { const [x, y, z] = tri.map(f), n = scaleInt(cross(sub(y, x), sub(z, x))), d = -dot(n, x); return { n, d, text: `n = ${ntext(n)}` }; };
  const eqText = (n, d) => { const t = [['x', n[0]], ['y', n[1]], ['z', n[2]], ['', d]].filter(([, k]) => Math.abs(k) > 1e-9).map(([v, k], i) => `${k < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''}${v && Math.abs(Math.abs(k) - 1) < 1e-9 ? '' : ex(Math.abs(k))}${v}`).join(''); return `${t} = 0`; };
  const sq = n => `√(${n.filter(x => Math.abs(x) > 1e-9).map(x => (Number.isInteger(+x.toFixed(9)) ? `${num(Math.abs(x))}²` : `(${ex(Math.abs(x))})²`)).join(' + ') || '0'})`;
  const why0 = 'Начало координат — вершина A, ось x идёт по AB, ось z — вверх. Так у большинства вершин нули в координатах.';
  const axes = step => { const o = s.V.A, x = unit(sub(s.V.B, o)), z = [0, 0, 1], y0 = cross(z, x), y = mul(y0, dot(y0, sub(s.c, o)) < 0 ? -1 : 1); for (const [d, c] of [[x, '#e24032'], [y, '#169c5b'], [z, '#2448d6']]) items.push({ step, kind: 'axis' + c.slice(1, 3), color: c, arrow: [o, add(o, mul(d, R * 0.45))] }); };
  let answer, ans;
  if (kind === 'll' || kind === 'dl') {
    const u = sub(A[1], A[0]), w = sub(B[1], B[0]), cp = G.lines2(...A, ...B);
    if (same(cross(u, w), [0, 0, 0], 1e-6) && kind === 'dl') return { error: 'Эти прямые параллельны. Выберите скрещивающиеся.' };
    if (kind === 'dl' && cp.dist < 1e-6) return { error: 'Эти прямые пересекаются, расстояние между ними 0. Выберите скрещивающиеся.' };
    st(`Выделяем прямые ${ta} и ${tb}.${cp.dist > 1e-6 && !cp.parallel ? ' Они скрещиваются: не пересекаются и не параллельны.' : ''}`); line(...A, 1, { color: '#e24032' }); line(...B, 1, { color: '#2448d6', kind: 'side2' });
    const U = vec(...A), W = vec(...B);
    if (kind === 'll') {
      if (cp.dist > 1e-6) { const q = add(A[0], w), k = add(A[0], mul(w, dot(u, w) < 0 ? -1 : 1)); st(`Переносим ${tb} параллельно в точку ${a[0]}: угол от этого не меняется.`, '', 'Угол между скрещивающимися прямыми — это угол между параллельными им пересекающимися прямыми.', cross(u, w)); line(A[0], k, 2, { color: '#2448d6', dash: true, kind: 'aux' }); const c = arc(A[0], A[1], k, R * 0.22); if (c) items.push({ step: 2, kind: 'mark', arc: c, r: 1.3 }); }
      else { const o = cp.p, far = L => dist(L[0], o) > dist(L[1], o) ? L[0] : L[1], pa = far(A), pb = far(B), k = dot(sub(pa, o), sub(pb, o)) < 0 ? add(o, mul(sub(pb, o), -1)) : pb, c = arc(o, pa, k, R * 0.2); if (c) items.push({ step: 1, kind: 'mark', arc: c, r: 1.3 }); }
      st('Вводим координаты и находим векторы.', `${coords([...a, ...b])}. ${ta} = ${v3(U)}, ${tb} = ${v3(W)}`, why0); axes(at());
      const co = Math.abs(dot(U, W)) / (len(U) * len(W)), ph = G.deg(Math.acos(Math.min(1, co)));
      st('Подставляем в формулу косинуса.', `cos φ = |a·b| / (|a|·|b|) = ${ex(Math.abs(dot(U, W)))} / (${ex(len(U))} · ${ex(len(W))}) = ${both(co)}`, 'Модуль нужен, потому что угол между прямыми — острый или прямой.');
      ans = ph; answer = angText(ph, 'arccos', co); st(`Ответ: угол между ${ta} и ${tb} равен ${answer}.`);
    } else {
      const n = scaleInt(cross(U, W)), AC = vec(A[0], B[0]), d = Math.abs(dot(AC, n)) / len(n);
      st('Расстояние — длина общего перпендикуляра: он перпендикулярен обеим прямым.', '', 'Из всех отрезков между точками двух скрещивающихся прямых общий перпендикуляр самый короткий.', add(unit(u), mul(unit(w), dot(u, w) < 0 ? -0.6 : 0.6)));
      const nmP = 'P', nmQ = 'Q'; for (const [p, l] of [[cp.p, A], [cp.q, B]]) { const t = dot(sub(p, l[0]), sub(l[1], l[0])) / dot(sub(l[1], l[0]), sub(l[1], l[0])); if (t < -1e-6 || t > 1 + 1e-6) line(t < 0 ? l[0] : l[1], p, 2, { kind: 'aux', dash: true, r: 0.9 }); }
      line(cp.p, cp.q, 2, { kind: 'mark', r: 2 }); dotL(cp.p, nmP, 2); dotL(cp.q, nmQ, 2); const rr = Math.min(R * 0.07, cp.dist * 0.35);
      for (const [p, l, q] of [[cp.p, A, cp.q], [cp.q, B, cp.p]]) { const e = dist(l[0], p) > dist(l[1], p) ? l[0] : l[1]; items.push({ step: 2, kind: 'mark', line: right(p, e, q, rr), r: 0.8 }); }
      st('Вводим координаты и находим векторы.', `${coords([...a, ...b])}. ${ta} = ${v3(U)}, ${tb} = ${v3(W)}, ${a[0]}${b[0]} = ${v3(AC)}`, why0); axes(at());
      st('Находим вектор n, перпендикулярный обеим прямым.', `n = ${ta} × ${tb}, берём пропорциональный: n = ${ntext(n)}`, 'Проверка: скалярные произведения n с обоими векторами равны нулю. Длина n не важна, важно направление.');
      st('Проецируем отрезок между прямыми на направление n.', `d = |${a[0]}${b[0]}·n| / |n| = ${ex(Math.abs(dot(AC, n)))} / ${sq(n)} = ${both(d)}`); ans = d; answer = `${both(d)} см`; st(`Ответ: расстояние между ${ta} и ${tb} равно ${answer}.`);
    }
  } else if (kind === 'lp' || kind === 'dp') {
    const pb = fp(B); if (!pb.pl) return { error: 'Три точки плоскости лежат на одной прямой. Выберите другие.' };
    const pt = kind === 'dp' ? A[0] : Math.abs(G.side(pb.pl, A[0])) > Math.abs(G.side(pb.pl, A[1])) ? A[0] : A[1], ptN = kind === 'dp' ? a[0] : pt === A[0] ? a[0] : a[1], other = kind === 'lp' ? (pt === A[0] ? A[1] : A[0]) : null;
    if (Math.abs(G.side(pb.pl, pt)) < 1e-6) return { error: kind === 'dp' ? `Точка ${ta} лежит в плоскости ${tb}: расстояние 0.` : `Прямая ${ta} лежит в плоскости ${tb}: угол 0°.` };
    const H = add(pt, mul(pb.pl.n, -G.side(pb.pl, pt)));
    st(kind === 'dp' ? `Выделяем точку ${ta} и плоскость ${tb}.` : `Выделяем прямую ${ta} и плоскость ${tb}.`); poly(pb.pts, 1, '#ff9d1c', 0.42); if (kind === 'lp') line(...A, 1, { color: '#e24032' }); else dotL(A[0], a[0], 1);
    let O = null; const e = planeEq(B);
    if (kind === 'lp') {
      const u = sub(other, pt); O = G.linePlane(pt, u, pb.pl);
      if (!O) return { error: `Прямая ${ta} параллельна плоскости ${tb}: угол 0°.` };
      const far = dist(O, s.c) > R * 2.5;
      st(`Из точки ${ptN} опускаем перпендикуляр ${ptN}H на плоскость ${tb}. ${far ? '' : 'Отрезок от точки пересечения до H — проекция прямой.'}`, '', 'Угол между прямой и плоскостью — это угол между прямой и её проекцией на эту плоскость.', dist(O, H) > 1e-6 ? cross(sub(pt, H), sub(O, H)) : null);
      line(pt, H, 2, { kind: 'mark', r: 1.4 }); if (dist(H, pt) > 1e-6) dotL(H, 'H', 2, 'ok');
      if (!far) { const on = Object.entries(s.V).find(([, p]) => same(p, O, 1e-5))?.[0]; if (!on) dotL(O, 'O', 2); if (dist(other, O) > 1e-6 && dist(O, pt) > dist(other, pt)) line(other, O, 2, { kind: 'aux', dash: true, r: 0.9 });
        if (dist(O, H) > 1e-6) { line(O, H, 2, { kind: 'proj', r: 1.4 }); const c = arc(O, pt, H, Math.min(R * 0.2, dist(O, H) * 0.6)); if (c) items.push({ step: 2, kind: 'hi', arc: c, r: 1.4 }); items.push({ step: 2, kind: 'mark', line: right(H, pt, O, Math.min(R * 0.07, dist(O, H) * 0.3)), r: 0.8 }); } }
      const U = vec(...A); st('Вводим координаты: нужен вектор прямой и нормаль к плоскости.', `${coords([...a, ...b])}. ${ta} = ${v3(U)}, плоскость ${tb}: ${e.text}`, why0 + ' Нормаль — вектор, перпендикулярный двум векторам плоскости.'); axes(at());
      const si = Math.abs(dot(U, e.n)) / (len(U) * len(e.n)), ph = G.deg(Math.asin(Math.min(1, si)));
      st('Подставляем в формулу синуса.', `sin φ = |a·n| / (|a|·|n|) = ${ex(Math.abs(dot(U, e.n)))} / (${ex(len(U))} · ${ex(len(e.n))}) = ${both(si)}`, 'Именно синус: формула даёт косинус угла с нормалью, а нужный угол дополняет его до 90°.');
      ans = ph; answer = angText(ph, 'arcsin', si); st(`Ответ: угол между ${ta} и плоскостью ${tb} равен ${answer}.`);
    } else {
      st(`Опускаем из ${ta} перпендикуляр ${ta}H на плоскость ${tb}. Его длина — искомое расстояние.`, '', 'Перпендикуляр короче любой наклонной.', cross(sub(pt, H), sub(mul(B.reduce(add), 1 / 3), H))); line(pt, H, 2, { kind: 'mark', r: 2 }); dotL(H, 'H', 2, 'ok');
      const inside = s.planes.every(q => G.side(q, H) < 1e-6), g = mul(B.reduce(add), 1 / 3); if (!inside) line(H, g, 2, { kind: 'aux', dash: true, r: 0.8 }); if (dist(g, H) > 1e-3) items.push({ step: 2, kind: 'mark', line: right(H, pt, g, Math.min(R * 0.07, dist(pt, H) * 0.4)), r: 0.8 });
      const p0 = f(pt), val = Math.abs(dot(p0, e.n) + e.d), d = val / len(e.n);
      st('Вводим координаты и пишем уравнение плоскости.', `${coords([...a, ...b])}. ${e.text}, плоскость: ${eqText(e.n, e.d)}`, why0); axes(at());
      st('Подставляем точку в формулу расстояния.', `d = |Ax₀ + By₀ + Cz₀ + D| / |n| = ${ex(val)} / ${sq(e.n)} = ${both(d)}`); ans = d; answer = `${both(d)} см`; st(`Ответ: расстояние от ${ta} до плоскости ${tb} равно ${answer}.`);
    }
  } else {
    const p1 = fp(A), p2 = fp(B); if (!p1.pl || !p2.pl) return { error: 'Три точки плоскости лежат на одной прямой. Выберите другие.' };
    const X = G.planePlane(p1.pl, p2.pl); if (!X) return { error: 'Эти плоскости параллельны: угол 0°.' };
    st(`Выделяем плоскости ${ta} и ${tb}.`); poly(p1.pts, 1, '#ff9d1c', 0.42); poly(p2.pts, 1, '#2eb3c7', 0.42);
    // линия пересечения и перпендикуляры к ней из одной точки
    const pr = p => add(X.a, mul(X.u, dot(sub(p, X.a), X.u))), mean = q => mul(q.reduce(add), 1 / q.length), ends2 = [...p1.pts, ...p2.pts].filter(p => dist(p, pr(p)) < 1e-5), all = [...p1.pts, ...p2.pts].map(p => dot(sub(p, X.a), X.u)), lo = ends2.length > 1 ? ends2.reduce((a, b) => (dot(sub(a, X.a), X.u) < dot(sub(b, X.a), X.u) ? a : b)) : add(X.a, mul(X.u, Math.min(...all))), hi = ends2.length > 1 ? ends2.reduce((a, b) => (dot(sub(a, X.a), X.u) > dot(sub(b, X.a), X.u) ? a : b)) : add(X.a, mul(X.u, Math.max(...all))), O = mid(lo, hi);
    const inP = (pl, pts) => { const m = sub(mean(pts), pr(mean(pts))), d = len(m) > 1e-6 ? unit(m) : unit(cross(pl.n, X.u)); return add(O, mul(d, R * 0.5)); }; let E1 = inP(p1.pl, p1.pts), E2 = inP(p2.pl, p2.pts); if (dot(sub(E1, O), sub(E2, O)) < -1e-9) E2 = add(O, sub(O, E2));
    st('Находим линию пересечения плоскостей и проводим к ней перпендикуляры в каждой из них.', '', 'Угол между плоскостями — это угол между перпендикулярами к линии их пересечения, проведёнными в этих плоскостях.', X.u);
    line(lo, hi, 2, { kind: 'trace', r: 1.8 }); line(O, E1, 2, { color: '#e24032' }); line(O, E2, 2, { color: '#2448d6', kind: 'side2' }); const c = arc(O, E1, E2, R * 0.18); if (c) items.push({ step: 2, kind: 'hi', arc: c, r: 1.4 });
    const n1 = planeEq(A), n2 = planeEq(B); st('Вводим координаты и находим нормали.', `${coords([...a, ...b])}. ${ta}: n₁ = ${ntext(n1.n)}, ${tb}: n₂ = ${ntext(n2.n)}`, why0); axes(at());
    const co = Math.abs(dot(n1.n, n2.n)) / (len(n1.n) * len(n2.n)), ph = G.deg(Math.acos(Math.min(1, co)));
    st('Подставляем в формулу косинуса.', `cos φ = |n₁·n₂| / (|n₁|·|n₂|) = ${ex(Math.abs(dot(n1.n, n2.n)))} / (${ex(len(n1.n))} · ${ex(len(n2.n))}) = ${both(co)}`); ans = ph; answer = angText(ph, 'arccos', co); st(`Ответ: угол между плоскостями ${ta} и ${tb} равен ${answer}.`);
  }
  return { title, steps, items, labels, answer, value: ans };
}
const angText = (ph, fn, v) => { const r = Math.round(ph); if (Math.abs(ph - r) < 1e-6 && [0, 30, 45, 60, 90].includes(r)) return `${r}°`; const n = G.nice(v); return `${n ? `${fn}(${n}) ≈ ` : '≈ '}${num(ph, 1)}°`; };

function runA(fresh) {
  Q.res = solveA(Q.s, Q.kind, Q.a, Q.b); Q.step = 0; const r = Q.res, s = Q.s;
  window.SCENE.show({ items: [...bodyItems(s), ...(r.items || [])], labels: [...vertLabels(s), ...(r.labels || [])], size: s.size, focus: Object.values(s.V), steps: r.steps || [], onStep: n => { if (Q.step !== n) { Q.step = n; renderStepsA(); } } }, { fresh });
  renderA(); history.replaceState(null, '', '#angles?' + new URLSearchParams({ s: s.key, ...s.p, k: Q.kind, p: Q.a.join(''), q: Q.b.join('') }));
}
function renderStepsA() { const el = $('labSteps'); if (el) el.innerHTML = Q.res.error ? `<p class="fx-err">${esc(Q.res.error)}</p>` : stepsHTML(Q.res.steps, Q.step); }
function renderA() {
  const s = Q.s, [, na, nb] = KINDS[Q.kind], what = n => (n === 1 ? 'точка' : n === 2 ? 'прямая' : 'плоскость');
  box.innerHTML = `<div id="labSteps"></div><div class="fx-form"><p class="fx-type"><b>Готовые задачи</b></p><div class="fx-chips">${EXA.map((e, i) => `<button type="button" data-exa="${i}">${esc(exName(e))}</button>`).join('')}</div></div>` +
    `<details class="fx-form" id="labOwn"${ownOpen ? ' open' : ''}><summary>Своя задача</summary>${solidChips(s.key, KEYSA)}${sliders(s)}<div class="fx-chips" role="group" aria-label="Что найти">${Object.entries(KINDS).map(([k, [t]]) => `<button type="button" data-kind="${k}" aria-pressed="${k === Q.kind}">${esc(t)}</button>`).join('')}</div>` +
    `<div class="lab-obj">${[[Q.a, na], [Q.b, nb]].map(([o, n], i) => `<button type="button" data-obj="${i}" aria-pressed="${Q.act === i}"><small>${what(n)}</small><b>${esc(o.join('') || '…')}</b></button>`).join('')}</div>` +
    `<div class="fx-keys" aria-label="Вершины">${Object.keys(s.V).map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}<button type="button" data-v="" aria-label="Стереть">⌫</button></div></details>`;
  keepOpen();
  renderStepsA();
}
const exName = ([k, kind, a, b]) => `${{ cube: 'Куб', box: 'Параллелепипед', prism3: 'Треуг. призма', prism6: 'Шестиуг. призма', pyr4: 'Пирамида', pyr3: 'Треуг. пирамида', pyr6: 'Шестиуг. пирамида', tetra: 'Тетраэдр' }[k]}: ${{ ll: 'угол', lp: 'угол', pp: 'угол', dp: 'расстояние', dl: 'расстояние' }[kind]} ${a} и ${b}`;
window.LABS.angles = {
  open(q) { const u = new URLSearchParams(q || ''); if (u.has('s') && G.SOLIDS[u.get('s')]) { Q.s = G.solid(u.get('s'), Object.fromEntries([...u].map(([k, v]) => [k, +v]))); if (KINDS[u.get('k')]) Q.kind = u.get('k'); Q.a = split(u.get('p') || ''); Q.b = split(u.get('q') || ''); } else if (!Q.s) { Q.s = G.solid('cube', { a: 10 }); Q.a = split('AC₁'); Q.b = split('ABC'); Q.kind = 'lp'; } runA(true); },
  click(b) {
    const d = b.dataset;
    if (d.exa) { const [k, kind, a, c] = EXA[+d.exa]; Q.s = G.solid(k, k === 'cube' || k === 'tetra' ? { a: 10 } : {}); Object.assign(Q, { kind, a: split(a), b: split(c), act: 0 }); runA(true); mv.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    else if (d.solid) { Q.s = G.solid(d.solid); Q.a = Q.a.filter(v => v in Q.s.V); Q.b = Q.b.filter(v => v in Q.s.V); runA(true); }
    else if (d.kind) { Q.kind = d.kind; const [, na, nb] = KINDS[d.kind]; Q.a = Q.a.slice(0, na); Q.b = Q.b.slice(0, nb); Q.act = Q.a.length < na ? 0 : 1; runA(false); }
    else if (d.obj) { Q.act = +d.obj; renderA(); }
    else if (d.v != null) { const o = Q.act ? Q.b : Q.a, n = KINDS[Q.kind][1 + Q.act]; if (!d.v) o.pop(); else { if (o.length >= n) o.length = 0; if (!o.includes(d.v)) o.push(d.v); if (o.length === n && !Q.act && Q.b.length < KINDS[Q.kind][2]) Q.act = 1; } runA(false); }
    else if (d.go) window.SCENE.go(Q.step + +d.go);
  },
  input(t) { if (t.dataset.par) { t.nextElementSibling.textContent = `${t.dataset.par} = ${t.value} см`; Q.s = G.solid(Q.s.key, { ...Q.s.p, [t.dataset.par]: +t.value }); later(() => runA(true)); } },
  change() {},
};

// ---------- условие из сканера ----------
// «В кубе ABCDA₁B₁C₁D₁ точки M, N, K — середины рёбер AB, CC₁, A₁D₁. Постройте сечение…» → адрес лаборатории.
const CYR = { Д: 'D', в: 'B', с: 'C', а: 'A', А: 'A', В: 'B', С: 'C', Е: 'E', К: 'K', М: 'M', Р: 'P', Н: 'H', О: 'O', Т: 'T', Х: 'X' };
function fromText(raw) {
  const t = String(raw || '').replace(/([а-яё]{2})([A-ZА-Я])/g, '$1 $2').replace(/[A-ZА-Я][A-ZА-Я0-9₁вса'’´`|lІI]*/g, w => (/^[АВСДЕКМРНОТХвсаA-Z0-9₁'’´`|lІI]+$/.test(w) && /[A-ZА-Я₁].*[A-ZА-Я₁]|^.$/.test(w) ? [...w].map((c, i) => (i && /[1'’´`|lІI]/.test(c) ? '₁' : CYR[c] || c)).join('') : w)).replace(/₁(?=[а-яё])/g, '₁ ').replace(/([A-Z₁])и(?![а-яё])/g, '$1 и ').replace(/(^|[^а-яё])и(?=[A-Z])/g, '$1и ').replace(/\s+/g, ' '), l = t.toLowerCase().replace(/ё/g, 'е');
  const kind = [[/тетраэдр/, 'tetra'], [/куб(?![а-я]{3})/, 'cube'], [/шестиугольн\S* призм/, 'prism6'], [/треугольн\S* призм/, 'prism3'], [/четыр\S*угольн\S* призм|параллелепипед/, 'box'], [/шестиугольн\S* пирамид/, 'pyr6'], [/четыр\S*угольн\S* пирамид|пирамид\S* sabcd(?!e)/, 'pyr4'], [/треугольн\S* пирамид|пирамид\S* sabc(?!d)/, 'pyr3']].find(([re]) => re.test(l))?.[1];
  if (!kind) return null; const NM = '[\\d]+(?:[.,]\\d+)?', n = re => { const m = re.exec(l); return m ? parseFloat(m[1].replace(',', '.')) : 0; }, seg = nm => n(new RegExp(nm.toLowerCase() + '\\s*=\\s*(' + NM + ')'));
  // Вершины без индексов в призме и кубе подозрительны: «AB и BC» — соседние рёбра, такого не спрашивают.
  const all = n(new RegExp('(?:все(?:х)? (?:его |ее )?ребр\\S*|все (?:его |ее )?ребра)[^.\\d]{0,25}?(' + NM + ')')), edge = n(new RegExp('ребр\\S*[^.\\d]{0,25}?(' + NM + ')')), sd = n(new RegExp('сторон\\S* основани\\S*[^.\\d]{0,25}?(' + NM + ')')), hh = n(new RegExp('высот\\S*[^.\\d]{0,25}?(' + NM + ')')), lat = n(new RegExp('боков\\S* ребр\\S*[^.\\d]{0,25}?(' + NM + ')')), p = {};
  if (kind === 'cube' || kind === 'tetra') p.a = seg('AB') || all || edge || 0; else if (kind === 'box') { p.a = seg('AB') || sd || all; p.b = seg('AD') || seg('BC') || sd || all; p.c = seg('AA₁') || lat || hh || all; }
  else if (kind.startsWith('prism')) { p.a = sd || all || seg('AB'); p.h = lat || hh || seg('AA₁') || all; } else { p.a = sd || all || seg('AB'); const R = p.a * ({ pyr4: 1 / Math.SQRT2, pyr3: 1 / Math.sqrt(3), pyr6: 1 })[kind], b = lat || (all && kind !== 'pyr6' ? all : 0) || seg('SA'); p.h = hh || (b > R ? Math.sqrt(b * b - R * R) : 0); }
  for (const k of Object.keys(p)) if (!(p[k] > 0)) delete p[k]; const s = G.solid(kind, p), V = '((?:[A-FS]₁?){2,8})', vs = x => split(x).filter(v => v in s.V);
  const go = (k, a, b, title) => { const [, na, nb] = KINDS[k], A = vs(a).slice(0, na), B = vs(b).slice(0, nb); return A.length === na && B.length === nb && !solveA(s, k, A, B).error && !trivial(k, A, B) ? { route: '#angles?' + new URLSearchParams({ s: kind, ...s.p, k, p: A.join(''), q: B.join('') }), name: k === 'dp' ? `Расстояние от ${A.join('')} до плоскости ${B.join('')}` : k === 'pp' ? `Угол между плоскостями ${A.join('')} и ${B.join('')}` : `${title} ${A.join('')} и ${nb === 3 ? 'плоскостью ' : ''}${B.join('')}`, key: kind } : null; };
  let m = new RegExp('угл?о?л?\\S* (?:\\S{2,6} )?(?:скрещивающимися )?прям\\S+ ' + V + ',? и (?:прямой )?(плоскост\\S+ )?(?:грани |основания )?' + V).exec(t); if (m) return go(m[2] ? 'lp' : 'll', m[1], m[3], 'Угол между');
  m = new RegExp('угл?о?л?\\S* (?:\\S{2,6} )?плоскостью (?:грани |основания )?' + V + ' и прямой ' + V).exec(t); if (m) return go('lp', m[2], m[1], 'Угол между');
  m = new RegExp('угл?о?л?\\S* (?:\\S{2,6} )?плоскост\\S+ (?:граней |грани )?' + V + ' и (?:плоскостью )?' + V).exec(t); if (m) return go('pp', m[1], m[2], 'Угол между');
  m = new RegExp('асстояние от (?:точки |вершины )?([A-FS]₁?) до плоскости (?:грани |основания )?' + V).exec(t); if (m) return go('dp', m[1], m[2], 'Расстояние между');
  m = new RegExp('асстояние (?:\\S{2,6} )?(?:скрещивающимися )?прямыми ' + V + ' и ' + V).exec(t); if (m) return go('dl', m[1], m[2], 'Расстояние между');
  if (!/сечени|плоскост/.test(l) || !KEYS3.includes(kind)) return null;
  const isEdge = (a, b) => s.edges.some(e => e.includes(a) && e.includes(b)), E = s.edges.map(edgeName), byV = v => { const e = s.edges.find(x => x.includes(v)); return e && [edgeName(e), e[0] === v ? 0 : 1]; }, pts = []; m = new RegExp('середин\\S* (?:ребер |ребра |рёбер |сторон\\S* |боковых р[её]бер |отрезков )?((?:(?:[A-FS]₁?){2}(?:,? (?:и )?|,|$)?)+)').exec(t.replace(/([A-FS]₁?)([A-FS])\?/g, (w, a, b) => (isEdge(a, b) ? `${a}${b}, ` : isEdge(a, b + '₁') ? `${a}${b}₁ ` : w)).replace(/ ,|, ,/g, ',').replace(/, +/g, ', '));
  if (m) for (const x of m[1].match(/(?:[A-FS]₁?){2}/g) || []) { const [a, b] = split(x), e = E.find(q => { const [c, d] = ends(s, q); return (c === a && d === b) || (c === b && d === a); }); if (e) pts.push([e, 0.5]); }
  const tv = /(?:вершин\S*|точк\S*) ((?:[A-FS]₁?(?![A-Z₁])(?:, | и )?)+)/.exec(t); if (tv && pts.length < 3) for (const v of split(tv[1])) if (v in s.V && pts.length < 3) pts.push(byV(v));
  if (pts.length !== 3) return null; const g = pts.map(([e, k], i) => ({ name: 'MNK'[i], p: ptOf(s, e, k) })), r = G.trace(s, g); if (r.error) return null;
  return { route: '#section3?' + new URLSearchParams({ s: kind, ...s.p, ...Object.fromEntries(pts.map(([e, k], i) => ['MNK'[i], `${e}.${k * 1000}`])) }), name: `Сечение: ${s.name.toLowerCase()}`, key: kind };
}
// Рёбра одной грани основания и сама плоскость основания: скорее всего, сканер потерял индекс «₁», — не решаем чужую задачу.
const trivial = (k, a, b) => ![...a, ...b].some(v => v.includes('₁') || v === 'S') || (k === 'pp' && a.join() === b.join());
const ptOf = (s, e, k) => { const [a, b] = ends(s, e); return mid(s.V[a], s.V[b], k); };

// ---------- включение раздела ----------
let cur = null;
box.addEventListener('click', e => { const b = e.target.closest('button'); if (b && cur) window.LABS[cur].click(b); });
box.addEventListener('input', e => cur && window.LABS[cur].input(e.target));
box.addEventListener('change', e => cur && window.LABS[cur].change?.(e.target));
window.LAB = {
  open(id, q) { cur = id; box.hidden = false; window.LABS[id].open(q); },
  close() { cur = null; box.hidden = true; box.innerHTML = ''; window.SCENE.hide(); },
  traceScene, solveA, split, fromText, KEYS3, KEYSA, plural, stepsHTML, get cur() { return cur; }, box, bodyItems, vertLabels,
};
})();

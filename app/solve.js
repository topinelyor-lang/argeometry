// «Решение по шагам»: задача с числами (из сканера или своя) → дано, что найти, формула, подстановка, ответ.
// Каждый шаг подсвечивает на модели то, о чём говорит: радиус, образующую, основание, боковую поверхность.
(() => {
const G = window.GEO, { add, sub, mul, unit, dist, mid } = G.v, C = window.CONTENT, M = window.MODELS, LAB = window.LAB;
const $ = id => document.getElementById(id), box = $('lab');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (x, d = 2) => x.toLocaleString('ru-RU', { maximumFractionDigits: d });
const ex = x => G.nice(x) ?? num(x);
const val = (x, u) => { const n = G.nice(x), a = num(x); return `${n && /[√/]/.test(n) ? `${n} ≈ ${a}` : a} ${u}`; };
const pi = (k, u) => { const n = G.nice(k); return `${n === '1' || n === '1/1' ? '' : n ?? num(k)}π ≈ ${num(k * Math.PI)} ${u}`.replace(/^([\d]*√?\d*)\/(\d+)π/, '$1π/$2'); };
const r3 = Math.sqrt(3);

// ---------- тела ----------
// q — что умеем находить; f(p) → { значение, шаги }. Шаг: [текст, формула, почему, слой].
const P2 = Math.PI, sq = '²';
const B = {
  cylinder: { name: 'Цилиндр', p: [['r', 'радиус r', 5], ['h', 'высота h', 12]], q: ['V', 'Sb', 'S', 'D'], round: 1 },
  cone: { name: 'Конус', p: [['r', 'радиус r', 6], ['h', 'высота h', 8]], q: ['V', 'Sb', 'S', 'l'], round: 1 },
  sphere: { name: 'Шар', p: [['R', 'радиус R', 5]], q: ['V', 'S'], round: 1 },
  frustum: { name: 'Усечённый конус', p: [['R', 'радиус R', 6], ['r', 'радиус r', 3], ['h', 'высота h', 4]], q: ['V', 'Sb', 'S', 'l'], round: 1 },
  cube: { name: 'Куб', p: [['a', 'ребро a', 4]], q: ['V', 'S', 'd'], solid: p => ['cube', { a: p.a }] },
  box: { name: 'Прямоугольный параллелепипед', p: [['a', 'a', 3], ['b', 'b', 4], ['c', 'c', 5]], q: ['V', 'S', 'd'], solid: p => ['box', p] },
  prism3: { name: 'Правильная треугольная призма', p: [['a', 'сторона a', 6], ['h', 'высота h', 10]], q: ['V', 'Sb', 'S'], solid: p => ['prism3', p] },
  prism4: { name: 'Правильная четырёхугольная призма', p: [['a', 'сторона a', 3], ['h', 'высота h', 10]], q: ['V', 'Sb', 'S', 'd'], solid: p => ['box', { a: p.a, b: p.a, c: p.h }] },
  prism6: { name: 'Правильная шестиугольная призма', p: [['a', 'сторона a', 4], ['h', 'высота h', 10]], q: ['V', 'Sb', 'S'], solid: p => ['prism6', p] },
  pyramid: { name: 'Правильная четырёхугольная пирамида', p: [['a', 'сторона a', 6], ['h', 'высота h', 4]], q: ['V', 'Sb', 'S', 'm', 'b'], solid: p => ['pyr4', p] },
  pyr3: { name: 'Правильная треугольная пирамида', p: [['a', 'сторона a', 6], ['h', 'высота h', 8]], q: ['V', 'Sb', 'S', 'm', 'b'], solid: p => ['pyr3', p] },
  tetra: { name: 'Правильный тетраэдр', p: [['a', 'ребро a', 6]], q: ['V', 'S', 'H'], solid: p => ['tetra', p] },
};
const ASK = { V: 'Объём', S: 'Площадь полной поверхности', Sb: 'Площадь боковой поверхности', D: 'Диагональ осевого сечения', l: 'Образующая', d: 'Диагональ', m: 'Апофема', b: 'Боковое ребро', H: 'Высота' };

// Слой → что рисуем. Полигоны многогранников берём из GEO, тела вращения строим сами.
function layers(key, p) {
  const b = B[key], L = {}, labels = [], items = [];
  if (b.solid) {
    const s = G.solid(...b.solid(p)), V = s.V, O = [0, 0, 0], n = s.faces[0].length; items.push(...LAB.bodyItems(s)); labels.push(...LAB.vertLabels(s));
    L.base = [{ poly: s.faces[0].map(v => V[v]), color: '#ffcf33', alpha: 0.75, kind: 'hi' }];
    L.side = s.faces.slice(s.kind === 'prism' ? 2 : 1).map(f => ({ poly: f.map(v => V[v]), color: '#ff5a4e', alpha: 0.45, kind: 'fill' }));
    L.all = s.faces.map(f => ({ poly: f.map(v => V[v]), color: '#ff5a4e', alpha: 0.45, kind: 'fill' }));
    L.a = [{ line: [[V.A, V.B]], color: '#e24032', r: 2, kind: 'side' }]; L.labels = { a: { t: 'a', p: mid(V.A, V.B) } };
    if (s.kind === 'prism') { L.h = [{ line: [[V.A, V['A₁']]], color: '#169c5b', r: 2, kind: 'mark' }]; L.labels.h = { t: 'h', p: mid(V.A, V['A₁']) }; if (n === 4) { L.d1 = [{ line: [[V.A, V.C]], color: '#7a5cff', r: 1.6, kind: 'aux' }]; L.d = [{ line: [[V.A, V['C₁']]], color: '#e24032', r: 2, kind: 'side' }, { line: [[V.C, V['C₁']]], color: '#169c5b', r: 1.6, kind: 'mark' }, { poly: [V.A, V.C, V['C₁']], color: '#ffcf33', alpha: 0.45, kind: 'hi' }]; } if (key === 'box') { L.labels.a = { t: 'a', p: mid(V.A, V.B) }; L.abc = [{ line: [[V.A, V.B]], color: '#e24032', r: 2, kind: 'side' }, { line: [[V.A, V.D]], color: '#2448d6', r: 2, kind: 'side2' }, { line: [[V.A, V['A₁']]], color: '#169c5b', r: 2, kind: 'mark' }]; } }
    else { const K = mid(V.A, V.B); L.h = [{ line: [[V.S, O]], color: '#169c5b', r: 2, kind: 'mark' }]; L.labels.h = { t: 'h', p: mid(V.S, O) }; L.m = [{ line: [[V.S, K]], color: '#e24032', r: 2, kind: 'side' }, { line: [[O, K]], color: '#2448d6', r: 1.6, kind: 'side2' }, { line: [[V.S, O]], color: '#169c5b', r: 1.6, kind: 'mark' }, { poly: [V.S, O, K], color: '#ffcf33', alpha: 0.5, kind: 'hi' }]; L.labels.m = { t: 'm', p: mid(V.S, K) };
      L.b = [{ line: [[V.S, V.A]], color: '#e24032', r: 2, kind: 'side' }, { line: [[O, V.A]], color: '#2448d6', r: 1.6, kind: 'side2' }, { line: [[V.S, O]], color: '#169c5b', r: 1.6, kind: 'mark' }, { poly: [V.S, O, V.A], color: '#ffcf33', alpha: 0.5, kind: 'hi' }]; }
    return { items, labels, L, size: s.size, focus: Object.values(V) };
  }
  const N = 64, ring = (r, z) => Array.from({ length: N }, (_, i) => [r * Math.cos(2 * P2 * i / N), r * Math.sin(2 * P2 * i / N), z]), loop = R => R.map((q, i) => [q, R[(i + 1) % N]]);
  const band = (A, D) => { const pos = [], idx = []; for (const R of [A, D]) for (const q of R) pos.push(...q); for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(i, j, N + j, i, N + j, N + i); } return { pos, idx }; };
  const ORG = [0, 0, 0];
  if (key === 'sphere') {
    const R = p.R, c = [0, 0, R], pos = [], idx = [], m = 24; for (let i = 0; i <= m; i++) for (let j = 0; j < N; j++) { const t = P2 * i / m, f = 2 * P2 * j / N; pos.push(R * Math.sin(t) * Math.cos(f), R * Math.sin(t) * Math.sin(f), R + R * Math.cos(t)); } for (let i = 0; i < m; i++) for (let j = 0; j < N; j++) { const q = (j + 1) % N, a = i * N + j, b2 = i * N + q; idx.push(a, a + N, b2 + N, a, b2 + N, b2); }
    items.push({ kind: 'body', mesh: { pos, idx }, alpha: 0.3 }, { kind: 'edge', line: loop(ring(R, R)), r: 0.7 }); L.r = [{ line: [[c, [R, 0, R]]], color: '#e24032', r: 2, kind: 'side' }]; L.all = [{ mesh: { pos, idx }, color: '#ff5a4e', alpha: 0.45, kind: 'fill' }]; L.labels = { r: { t: 'R', p: [R / 2, 0, R] } };
    return { items, labels, L, size: 2 * R, focus: [[-R, -R, 0], [R, R, 2 * R]] };
  }
  const lo = key === 'frustum' ? p.R : p.r, hiR = key === 'cone' ? 0 : key === 'frustum' ? p.r : p.r, h = p.h, A = ring(lo, 0), D = ring(Math.max(hiR, 1e-6), h), lat = band(A, D), top = [0, 0, h];
  const cap = { pos: [], idx: [] }; for (const [R, z] of [[A, 0], ...(hiR ? [[D, h]] : [])]) { const o = cap.pos.length / 3; cap.pos.push(0, 0, z); R.forEach(q => cap.pos.push(...q)); for (let i = 0; i < N; i++) cap.idx.push(o, o + 1 + i, o + 1 + (i + 1) % N); }
  items.push({ kind: 'body', mesh: lat, alpha: 0.24 }, { kind: 'body', mesh: cap, alpha: 0.24 }, { kind: 'edge', line: [...loop(A), ...(hiR ? loop(D) : [])], r: 0.8 });
  L.base = [{ poly: A, color: '#ffcf33', alpha: 0.75, kind: 'hi' }]; L.side = [{ mesh: lat, color: '#ff5a4e', alpha: 0.45, kind: 'fill' }]; L.all = [{ mesh: lat, color: '#ff5a4e', alpha: 0.45, kind: 'fill' }, { mesh: cap, color: '#ffcf33', alpha: 0.6, kind: 'hi' }];
  L.r = [{ line: [[ORG, [lo, 0, 0]]], color: '#e24032', r: 2, kind: 'side' }, ...(key === 'frustum' ? [{ line: [[top, [hiR, 0, h]]], color: '#2448d6', r: 2, kind: 'side2' }] : [])]; L.h = [{ line: [[ORG, top]], color: '#169c5b', r: 2, kind: 'mark' }];
  const T = [Math.max(hiR, 0), 0, h], E = [lo, 0, 0], F = [hiR, 0, 0]; L.l = [{ line: [[T, E]], color: '#7a5cff', r: 2, kind: 'aux' }, { line: [[T, F]], color: '#169c5b', r: 1.6, kind: 'mark' }, { line: [[F, E]], color: '#e24032', r: 1.6, kind: 'side' }, { poly: [T, F, E], color: '#ffcf33', alpha: 0.5, kind: 'hi' }];
  if (key === 'cylinder') { const Z = [-lo, 0, 0]; L.D = [{ poly: [Z, E, T, [-lo, 0, h]], color: '#ffcf33', alpha: 0.45, kind: 'hi' }, { line: [[Z, T]], color: '#7a5cff', r: 2, kind: 'aux' }]; }
  L.labels = { r: { t: key === 'frustum' ? 'R' : 'r', p: [lo / 2, 0, 0] }, h: { t: 'h', p: [0, 0, h / 2] }, l: { t: 'l', p: mid(T, E) } };
  return { items, labels, L, size: Math.max(2 * Math.max(lo, hiR), h), focus: [[-lo, -lo, 0], [lo, lo, h]] };
}

const TRI = 'Все стороны основания равны, поэтому его площадь — площадь правильного треугольника.', PYTH = 'Прямоугольный треугольник на модели: работает теорема Пифагора.';
const HALF = 'Объём пирамиды и конуса втрое меньше объёма призмы и цилиндра с тем же основанием и высотой.';
function plan(key, p, q, extra = {}) {
  const S = [], st = (t, m, w, l) => S.push([t, m, w, l]); let ans = '', v = 0; const { r, h, R, a } = p, e2 = x => `${num(x)}${sq}`;
  const l = key === 'cone' ? Math.hypot(r, h) : key === 'frustum' ? Math.hypot(R - r, h) : 0;
  const needL = () => { if (extra.l && key === 'cone') st(`Образующая дана: l = ${ex(l)} см.`, '', '', 'l'); else st('Находим образующую l.', key === 'cone' ? `l = √(r² + h²) = √(${e2(r)} + ${e2(h)}) = ${ex(l)}` : `l = √((R − r)² + h²) = √(${e2(R - r)} + ${e2(h)}) = ${ex(l)}`, PYTH, 'l'); };
  const needH = () => { if (extra.l && key === 'cone') st('Высота не дана: находим её через образующую.', `h = √(l² − r²) = √(${ex(l * l)} − ${e2(r)}) = ${ex(h)}`, PYTH, 'l'); };
  const done = (x, isPi, u) => { v = isPi ? x * P2 : x; ans = isPi ? pi(x, u) : val(x, u); st(`Ответ: ${ans}.`, '', '', q === 'V' || q === 'S' ? 'all' : null); };
  const so = { prism3: r3 / 4 * a * a, pyr3: r3 / 4 * a * a, prism4: a * a, pyramid: a * a, prism6: 1.5 * r3 * a * a, tetra: r3 / 4 * a * a }[key], n = { prism3: 3, pyr3: 3, prism4: 4, pyramid: 4, prism6: 6 }[key];
  const base = () => st('Находим площадь основания.', { prism3: `Sосн = a²√3/4 = ${e2(a)}·√3/4 = ${ex(so)} см²`, prism4: `Sосн = a² = ${e2(a)} = ${ex(so)} см²`, prism6: `Sосн = 6·a²√3/4 = 6·${e2(a)}·√3/4 = ${ex(so)} см²` }[key === 'pyr3' || key === 'tetra' ? 'prism3' : key === 'pyramid' ? 'prism4' : key], key === 'prism6' ? 'Правильный шестиугольник состоит из шести правильных треугольников.' : n === 3 || key === 'tetra' ? TRI : '', 'base');
  const rin = key === 'pyramid' ? a / 2 : a / (2 * r3), rout = key === 'pyramid' ? a / Math.SQRT2 : a / r3, m = Math.hypot(h || 0, rin);
  const needM = () => st('Находим апофему m — высоту боковой грани.', `m = √(h² + ${key === 'pyramid' ? '(a/2)²' : '(a√3/6)²'}) = √(${e2(h)} + ${ex(rin * rin)}) = ${ex(m)} см`, `Катеты: высота пирамиды и отрезок от центра основания до середины стороны, он равен ${key === 'pyramid' ? 'a/2' : 'a√3/6'}. ${PYTH}`, 'm');
  switch (key + '.' + q) {
    case 'cylinder.V': st('Объём цилиндра — площадь основания на высоту.', 'V = πr²h', '', 'base'); st('Подставляем числа.', `V = π·${e2(r)}·${num(h)} = ${num(r * r * h)}π`, '', 'h'); done(r * r * h, 1, 'см³'); break;
    case 'cylinder.Sb': st('Боковая поверхность разворачивается в прямоугольник со сторонами 2πr и h.', 'Sбок = 2πrh', 'Сторона 2πr — длина окружности основания.', 'side'); st('Подставляем числа.', `Sбок = 2π·${num(r)}·${num(h)} = ${num(2 * r * h)}π`, '', 'h'); done(2 * r * h, 1, 'см²'); break;
    case 'cylinder.S': st('Полная поверхность — боковая и два основания.', 'S = 2πrh + 2πr² = 2πr(r + h)', 'Частая ошибка — взять только одно основание.', 'all'); st('Подставляем числа.', `S = 2π·${num(r)}·(${num(r)} + ${num(h)}) = ${num(2 * r * (r + h))}π`, '', 'r'); done(2 * r * (r + h), 1, 'см²'); break;
    case 'cylinder.D': st('Осевое сечение — прямоугольник 2r на h.', `стороны ${num(2 * r)} и ${num(h)} см`, '', 'D'); st('Его диагональ — по теореме Пифагора.', `d = √((2r)² + h²) = √(${e2(2 * r)} + ${e2(h)}) = ${ex(Math.hypot(2 * r, h))}`, PYTH, 'D'); done(Math.hypot(2 * r, h), 0, 'см'); break;
    case 'cone.V': needH(); st('Объём конуса — треть произведения площади основания на высоту.', 'V = ⅓·πr²h', HALF, 'base'); st('Подставляем числа.', `V = ⅓·π·${e2(r)}·${ex(h)} = ${ex(r * r * h / 3)}π`, 'Не забудьте ⅓: это самая частая потеря в задачах на конус.', 'h'); done(r * r * h / 3, 1, 'см³'); break;
    case 'cone.Sb': needL(); st('Боковая поверхность конуса.', `Sбок = πrl = π·${num(r)}·${ex(l)} = ${ex(r * l)}π`, 'В формуле стоит образующая l, а не высота h.', 'side'); done(r * l, 1, 'см²'); break;
    case 'cone.S': needL(); st('Полная поверхность — боковая и одно основание.', `S = πrl + πr² = πr(l + r) = π·${num(r)}·(${ex(l)} + ${num(r)})`, 'У конуса одно основание.', 'all'); done(r * (l + r), 1, 'см²'); break;
    case 'cone.l': case 'frustum.l': needL(); done(l, 0, 'см'); break;
    case 'sphere.V': st('Объём шара.', 'V = 4/3·πR³', '', 'r'); if (extra.D) st('Дан диаметр, а в формуле радиус.', `R = D/2 = ${num(2 * R)}/2 = ${num(R)} см`, 'Подставить диаметр вместо радиуса — ошибка в 8 раз.', 'r'); st('Подставляем числа.', `V = 4/3·π·${num(R)}³ = ${ex(4 / 3 * R ** 3)}π`, '', 'all'); done(4 / 3 * R ** 3, 1, 'см³'); break;
    case 'sphere.S': st('Площадь поверхности шара — четыре площади большого круга.', 'S = 4πR²', '', 'all'); if (extra.D) st('Дан диаметр, а в формуле радиус.', `R = D/2 = ${num(2 * R)}/2 = ${num(R)} см`, 'Подставить диаметр вместо радиуса — ошибка в 4 раза.', 'r'); st('Подставляем числа.', `S = 4π·${e2(R)} = ${num(4 * R * R)}π`, '', 'r'); done(4 * R * R, 1, 'см²'); break;
    case 'frustum.V': st('Объём усечённого конуса.', 'V = ⅓·πh(R² + Rr + r²)', 'Это большой конус без отрезанного маленького.', 'base'); st('Подставляем числа.', `V = ⅓·π·${num(h)}·(${e2(R)} + ${num(R)}·${num(r)} + ${e2(r)}) = ${ex(h * (R * R + R * r + r * r) / 3)}π`, 'Среднее слагаемое — произведение Rr, без двойки.', 'h'); done(h * (R * R + R * r + r * r) / 3, 1, 'см³'); break;
    case 'frustum.Sb': needL(); st('Боковая поверхность.', `Sбок = π(R + r)l = π·(${num(R)} + ${num(r)})·${ex(l)} = ${ex((R + r) * l)}π`, '', 'side'); done((R + r) * l, 1, 'см²'); break;
    case 'frustum.S': needL(); st('Полная поверхность — боковая и два разных основания.', `S = π((R + r)l + R² + r²) = π(${ex((R + r) * l)} + ${num(R * R)} + ${num(r * r)})`, '', 'all'); done((R + r) * l + R * R + r * r, 1, 'см²'); break;
    case 'cube.V': st('Объём куба — ребро в кубе.', `V = a³ = ${num(a)}³ = ${num(a ** 3)}`, 'Если ребро вырастет вдвое, объём вырастет в 2³ = 8 раз.', 'a'); done(a ** 3, 0, 'см³'); break;
    case 'cube.S': st('У куба шесть одинаковых граней-квадратов.', `S = 6a² = 6·${e2(a)} = ${num(6 * a * a)}`, '', 'all'); done(6 * a * a, 0, 'см²'); break;
    case 'cube.d': st('Сначала диагональ основания.', `AC = √(a² + a²) = ${ex(a * Math.SQRT2)} см`, PYTH, 'd1'); st('Затем диагональ куба из треугольника ACC₁.', `d = √(AC² + CC₁²) = √(${num(2 * a * a)} + ${num(a * a)}) = ${ex(a * r3)}`, PYTH, 'd'); done(a * r3, 0, 'см'); break;
    case 'box.V': st('Объём параллелепипеда — произведение трёх измерений.', `V = abc = ${num(a)}·${num(p.b)}·${num(p.c)} = ${num(a * p.b * p.c)}`, '', 'abc'); done(a * p.b * p.c, 0, 'см³'); break;
    case 'box.S': st('Шесть граней: три пары одинаковых прямоугольников.', `S = 2(ab + bc + ac) = 2(${num(a * p.b)} + ${num(p.b * p.c)} + ${num(a * p.c)})`, '', 'all'); done(2 * (a * p.b + p.b * p.c + a * p.c), 0, 'см²'); break;
    case 'box.d': { const d1 = Math.hypot(a, p.b), d = Math.hypot(d1, p.c); st('Сначала диагональ основания.', `AC = √(a² + b²) = √(${e2(a)} + ${e2(p.b)}) = ${ex(d1)} см`, PYTH, 'd1'); st('Затем диагональ параллелепипеда из треугольника ACC₁.', `d = √(a² + b² + c²) = √(${num(a * a)} + ${num(p.b ** 2)} + ${num(p.c ** 2)}) = ${ex(d)}`, PYTH, 'd'); done(d, 0, 'см'); break; }
    case 'prism4.d': { const d1 = a * Math.SQRT2, d = Math.hypot(d1, h); st('Сначала диагональ основания.', `AC = a√2 = ${ex(d1)} см`, PYTH, 'd1'); st('Затем диагональ призмы из треугольника ACC₁.', `d = √(AC² + h²) = √(${num(2 * a * a)} + ${e2(h)}) = ${ex(d)}`, PYTH, 'd'); done(d, 0, 'см'); break; }
    case 'prism3.V': case 'prism4.V': case 'prism6.V': base(); st('Умножаем на высоту.', `V = Sосн·h = ${ex(so)}·${num(h)}`, '', 'h'); done(so * h, 0, 'см³'); break;
    case 'prism3.Sb': case 'prism4.Sb': case 'prism6.Sb': st('Боковая поверхность — периметр основания на высоту.', `Sбок = P·h = ${n}·${num(a)}·${num(h)} = ${num(n * a * h)}`, `Боковых граней ${n}, каждая — прямоугольник a на h.`, 'side'); done(n * a * h, 0, 'см²'); break;
    case 'prism3.S': case 'prism4.S': case 'prism6.S': st('Боковая поверхность — периметр основания на высоту.', `Sбок = ${n}·${num(a)}·${num(h)} = ${num(n * a * h)} см²`, '', 'side'); base(); st('Полная поверхность — боковая и два основания.', `S = Sбок + 2Sосн = ${num(n * a * h)} + 2·${ex(so)}`, 'Оснований у призмы два.', 'all'); done(n * a * h + 2 * so, 0, 'см²'); break;
    case 'pyramid.V': case 'pyr3.V': base(); st('Объём пирамиды — треть произведения площади основания на высоту.', `V = ⅓·Sосн·h = ⅓·${ex(so)}·${num(h)}`, HALF, 'h'); done(so * h / 3, 0, 'см³'); break;
    case 'pyramid.m': case 'pyr3.m': needM(); done(m, 0, 'см'); break;
    case 'pyramid.b': case 'pyr3.b': { const b = Math.hypot(h, rout); st('Боковое ребро находим из треугольника с высотой и отрезком от центра до вершины основания.', `OA = ${key === 'pyramid' ? 'a√2/2' : 'a√3/3'} = ${ex(rout)} см`, '', 'b'); st('По теореме Пифагора.', `SA = √(h² + OA²) = √(${e2(h)} + ${ex(rout * rout)}) = ${ex(b)}`, PYTH, 'b'); done(b, 0, 'см'); break; }
    case 'pyramid.Sb': case 'pyr3.Sb': needM(); st('Боковая поверхность — половина периметра на апофему.', `Sбок = ½·P·m = ½·${num(n * a)}·${ex(m)}`, 'В формуле апофема m, а не высота пирамиды h: их часто путают.', 'side'); done(n * a * m / 2, 0, 'см²'); break;
    case 'pyramid.S': case 'pyr3.S': needM(); st('Боковая поверхность — половина периметра на апофему.', `Sбок = ½·${num(n * a)}·${ex(m)} = ${ex(n * a * m / 2)} см²`, 'В формуле апофема m, а не высота пирамиды h.', 'side'); base(); st('Складываем.', `S = Sбок + Sосн = ${ex(n * a * m / 2)} + ${ex(so)}`, 'Основание у пирамиды одно.', 'all'); done(n * a * m / 2 + so, 0, 'см²'); break;
    case 'tetra.V': base(); st('Высота тетраэдра.', `h = a√6/3 = ${ex(a * Math.sqrt(6) / 3)} см`, '', 'h'); st('Объём.', `V = ⅓·Sосн·h = a³√2/12 = ${num(a ** 3)}·√2/12`, HALF, 'all'); done(a ** 3 * Math.SQRT2 / 12, 0, 'см³'); break;
    case 'tetra.S': st('Четыре одинаковых правильных треугольника.', `S = 4·a²√3/4 = a²√3 = ${num(a * a)}√3`, '', 'all'); done(a * a * r3, 0, 'см²'); break;
    case 'tetra.H': st('Высота падает в центр основания.', `OA = a√3/3 = ${ex(a / r3)} см`, '', 'b'); st('По теореме Пифагора.', `h = √(a² − OA²) = √(${num(a * a)} − ${ex(a * a / 3)}) = ${ex(a * Math.sqrt(6) / 3)}`, PYTH, 'h'); done(a * Math.sqrt(6) / 3, 0, 'см'); break;
    default: return null;
  }
  return { steps: S.map(([text, math, why, layer]) => ({ text, math, why, layer })), ans, v };
}
// Готовая сцена: у шага видно только его слой (последний слой остаётся до ответа).
function sceneOf(key, p, q, extra) {
  const pl = plan(key, p, q, extra); if (!pl) return null; const g = layers(key, p), items = g.items.slice(), labels = g.labels.slice(); let vis = ['a', 'r', 'h'].filter(k => g.L[k]);
  for (const k of vis) { if (g.L.labels[k]) labels.push({ ...g.L.labels[k], cls: 'x' }); for (const it of g.L[k]) items.push({ ...it, step: 0, until: 0, kind: 'g' + it.kind }); }
  pl.steps.forEach((s, i) => { for (const it of g.L[s.layer] || []) items.push({ ...it, step: i + 1, until: i + 1 }); if (s.layer && !['a', 'r', 'h'].includes(s.layer) && g.L.labels[s.layer]) labels.push({ ...g.L.labels[s.layer], step: i + 1, until: i + 1, cls: 'ok' }); });
  return { ...pl, items, labels, size: g.size, focus: g.focus };
}

// ================= экран «Решение по шагам» =================
M.solve = { custom: true, thumb: '<svg viewBox="0 0 100 100" aria-hidden="true"><path class="v" d="M50 12 18 76M50 12 82 76M18 76Q50 94 82 76"/><path class="h" d="M18 76Q50 58 82 76M50 12V76"/><path class="x" d="M50 76H82"/></svg>' };
C.bodies.solve = {
  name: 'Решение по шагам', lead: 'Введите числа из задачи или наведите сканер на условие: формула, подстановка и ответ, а на модели подсвечено то, о чём идёт речь.', dims: 'размеры как в задаче',
  def: 'Почти любая задача на объём и поверхность решается в четыре шага: понять, что дано и что найти; найти недостающий отрезок по теореме Пифагора; подставить в формулу; проверить единицы.',
  formulas: [['Призма, цилиндр', 'V = Sосн·h'], ['Пирамида, конус', 'V = ⅓·Sосн·h'], ['Шар', 'V = 4/3·πR³'], ['Подобные тела', 'S₁/S₂ = k², V₁/V₂ = k³']],
  facts: ['1 литр = 1 дм³ = 1000 см³. Перед подстановкой приведите все размеры к одной единице.', 'В боковой поверхности конуса и пирамиды стоят образующая и апофема, а не высота.', 'Если все размеры тела увеличить в 3 раза, поверхность вырастет в 9 раз, а объём — в 27.'],
  quiz: [
    ['Дан диаметр шара 10 см. Что подставлять в 4/3·πR³?', ['10', '5', '20', '100'], 1, 'В формуле радиус, он вдвое меньше диаметра.'],
    ['Что стоит в формуле боковой поверхности конуса πr·…?', ['высота h', 'диаметр', 'образующая l', 'объём'], 2, 'Sбок = πrl.'],
    ['Все рёбра пирамиды увеличили в 2 раза. Объём вырос…', ['в 2 раза', 'в 4 раза', 'в 6 раз', 'в 8 раз'], 3, 'Объёмы подобных тел относятся как k³ = 8.'],
    ['Сколько см³ в одном литре?', ['10', '100', '1000', '10 000'], 2, '1 л = 1 дм³ = 10·10·10 см³.']],
  calc: null,
};
const Z = { key: 'cone', p: { r: 6, h: 8 }, q: 'V', step: 0, res: null, extra: {}, note: '' };
let timer = 0;
function run(fresh) {
  Z.res = sceneOf(Z.key, Z.p, Z.q, Z.extra); Z.step = 0;
  window.SCENE.show({ ...Z.res, onStep: n => { if (Z.step !== n) { Z.step = n; steps(); } } }, { fresh }); draw();
  history.replaceState(null, '', '#solve?' + new URLSearchParams({ b: Z.key, ...Z.p, q: Z.q, ...(Z.extra.l ? { el: 1 } : {}), ...(Z.extra.D ? { eD: 1 } : {}) }));
}
function steps() { const el = $('labSteps'); if (el) el.innerHTML = LAB.stepsHTML(Z.res.steps, Z.step); }
function draw() {
  const b = B[Z.key];
  box.innerHTML = `${Z.note ? `<p class="fx-flash">${esc(Z.note)}</p>` : ''}<div class="fx-form"><p class="lab-task">${esc(b.name)}: ${b.p.map(([k]) => `${k} = ${ex(Z.p[k])} см`).join(', ')}. Найти:</p><div class="fx-chips" role="group" aria-label="Что найти">${b.q.map(k => `<button type="button" data-q="${k}" aria-pressed="${k === Z.q}">${ASK[k]}</button>`).join('')}</div></div><div id="labSteps"></div>` +
    `<details class="fx-form"${open ? ' open' : ''} id="slvOwn"><summary>Другая задача</summary><div class="fx-chips">${Object.entries(B).map(([k, x]) => `<button type="button" data-b="${k}" aria-pressed="${k === Z.key}">${esc(x.name)}</button>`).join('')}</div><div class="calc-in">${b.p.map(([k, l]) => `<label>${esc(l)}, см<input data-p="${k}" type="number" inputmode="decimal" min="0" step="0.1" value="${+Z.p[k].toFixed(3)}"></label>`).join('')}</div></details>`;
  $('slvOwn').addEventListener('toggle', e => { open = e.target.open; }); steps();
}
let open = false;
window.LABS.solve = {
  open(s) { const u = new URLSearchParams(s || ''), b = B[u.get('b')]; if (b) { Z.key = u.get('b'); Z.p = Object.fromEntries(b.p.map(([k, , d]) => [k, +u.get(k) > 0 ? +u.get(k) : d])); Z.q = b.q.includes(u.get('q')) ? u.get('q') : 'V'; Z.extra = { l: u.has('el'), D: u.has('eD') }; } run(true); },
  click(b) { const d = b.dataset; if (d.q) { Z.q = d.q; run(false); } else if (d.b) { Z.key = d.b; Z.p = Object.fromEntries(B[d.b].p.map(([k, , v]) => [k, v])); Z.extra = {}; Z.note = ''; if (!B[d.b].q.includes(Z.q)) Z.q = 'V'; run(true); } else if (d.go) window.SCENE.go(Z.step + +d.go); },
  input(t) { if (!t.dataset.p) return; const v = parseFloat(String(t.value).replace(',', '.')); if (!(v > 0) || v > 1000) return; Z.p[t.dataset.p] = v; Z.extra = {}; Z.note = ''; if (Z.key === 'frustum' && Z.p.r >= Z.p.R) return; clearTimeout(timer); const k = t.dataset.p; timer = setTimeout(() => { run(true); const i = box.querySelector(`[data-p="${k}"]`); if (i) { i.focus(); } }, 700); },
};
// Находка сканера → адрес решения. text — условие, по нему понимаем, что просят найти.
const FROM = { cylinder: p => p, cone: p => p, sphere: p => p, frustum: p => p, cube: p => ({ a: 2 * p.a }), box: p => p, prism4: p => ({ a: p.a, h: p.c }), prism3: p => p, prism: p => p, pyramid: p => p, pyr3: p => p };
function ask(t) {
  t = String(t || '').toLowerCase().replace(/ё/g, 'е'); const m = /(?:найд|вычисл|определ|чему\s+рав|сколько)[\s\S]{0,140}/.exec(t); const s = m ? m[0] : '';
  return /объ[её]?м/.test(s) ? 'V' : /боков\S*\s+поверхн|поверхн\S*\s+боков/.test(s) ? 'Sb' : /поверхн/.test(s) ? 'S' : /апофем/.test(s) ? 'm' : /образующ/.test(s) ? 'l' : /диагонал/.test(s) ? 'd' : /боков\S*\s+ребр/.test(s) ? 'b' : '';
}
function route(h, text) { const key = h.key === 'prism' ? 'prism3' : h.key; if (!h.p || !B[key] || !FROM[h.key]) return null; const p = FROM[h.key](h.p), q = ask(text), u = new URLSearchParams({ b: key, ...p, q: B[key].q.includes(q) ? q : 'V' }); if (/образующ/.test(h.note || '')) u.set('el', 1); return '#solve?' + u; }
window.SOLVE = { plan, sceneOf, B, ASK, route, ask, note(t) { Z.note = t; } };
})();

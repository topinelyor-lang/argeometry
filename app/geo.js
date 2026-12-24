// Геометрическое ядро задач: многогранники с именами вершин, сечение по трём точкам с построением по шагам
// (как в тетради: соединить, параллельная прямая, след), углы и расстояния. Только математика, без экрана.
// Координаты в сантиметрах: x вправо, y от зрителя, z вверх, основание лежит на z = 0.
(() => {
const EPS = 1e-7;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a), unit = a => mul(a, 1 / len(a)), dist = (a, b) => len(sub(a, b));
const mid = (a, b, t = 0.5) => add(mul(a, 1 - t), mul(b, t)), same = (a, b, e = 1e-6) => dist(a, b) < e;
const r2 = Math.SQRT2, r3 = Math.sqrt(3);

// ---------- тела ----------
// faces — вершины грани по порядку; первая грань всегда основание, у призм вторая — верхнее основание.
const SOLIDS = {
  cube: { name: 'Куб', params: [['a', 'ребро', 10]], make: ({ a }) => box(a, a, a) },
  box: { name: 'Прямоугольный параллелепипед', params: [['a', 'AB', 12], ['b', 'AD', 8], ['c', 'AA₁', 10]], make: ({ a, b, c }) => box(a, b, c) },
  prism3: { name: 'Правильная треугольная призма', params: [['a', 'сторона основания', 10], ['h', 'боковое ребро', 12]], make: ({ a, h }) => prism(ngon(3, a / r3, -150), h) },
  prism6: { name: 'Правильная шестиугольная призма', params: [['a', 'сторона основания', 6], ['h', 'боковое ребро', 10]], make: ({ a, h }) => prism(ngon(6, a, -120), h) },
  pyr4: { name: 'Правильная четырёхугольная пирамида', params: [['a', 'сторона основания', 10], ['h', 'высота', 10]], make: ({ a, h }) => pyramid([[-a / 2, -a / 2, 0], [a / 2, -a / 2, 0], [a / 2, a / 2, 0], [-a / 2, a / 2, 0]], h) },
  pyr3: { name: 'Правильная треугольная пирамида', params: [['a', 'сторона основания', 10], ['h', 'высота', 10]], make: ({ a, h }) => pyramid(ngon(3, a / r3, -150), h) },
  pyr6: { name: 'Правильная шестиугольная пирамида', params: [['a', 'сторона основания', 6], ['h', 'высота', 10]], make: ({ a, h }) => pyramid(ngon(6, a, -120), h) },
  tetra: { name: 'Правильный тетраэдр', params: [['a', 'ребро', 10]], make: ({ a }) => ({ ...pyramid(ngon(3, a / r3, -150), a * Math.sqrt(2 / 3)), names: null }) },
};
const L = 'ABCDEF';
function ngon(n, R, start) { return Array.from({ length: n }, (_, i) => { const t = (start + 360 * i / n) * Math.PI / 180; return [R * Math.cos(t), R * Math.sin(t), 0]; }); }
function box(a, b, c) { return prism([[-a / 2, -b / 2, 0], [a / 2, -b / 2, 0], [a / 2, b / 2, 0], [-a / 2, b / 2, 0]], c); }
function prism(base, h) {
  const n = base.length, V = {}, id = i => L[i], up = i => L[i] + '₁';
  base.forEach((p, i) => { V[id(i)] = p; V[up(i)] = [p[0], p[1], h]; });
  const lo = base.map((_, i) => id(i)), hi = base.map((_, i) => up(i));
  return { kind: 'prism', V, faces: [lo, hi, ...base.map((_, i) => (i < n - 1 ? [id(i), id(i + 1), up(i + 1), up(i)] : [id(0), id(i), up(i), up(0)]))], dir: [0, 0, 1], center: [0, 0, 0], h };
}
function pyramid(base, h) {
  const n = base.length, V = {}; base.forEach((p, i) => { V[L[i]] = p; }); V.S = [0, 0, h];
  return { kind: 'pyramid', V, faces: [base.map((_, i) => L[i]), ...base.map((_, i) => (i < n - 1 ? ['S', L[i], L[i + 1]] : ['S', L[0], L[i]]))], apex: V.S, center: [0, 0, 0], h };
}
function solid(key, params) {
  const d = SOLIDS[key], p = Object.fromEntries(d.params.map(([k, , v]) => [k, params?.[k] > 0 ? +params[k] : v])), s = d.make(p);
  s.key = key; s.name = d.name; s.p = p; s.c = mul(Object.values(s.V).reduce(add), 1 / Object.keys(s.V).length);
  s.planes = s.faces.map(f => { const [a, b, c] = f.map(v => s.V[v]); let n = unit(cross(sub(b, a), sub(c, a))); if (dot(n, sub(a, s.c)) < 0) n = mul(n, -1); return { n, d: dot(n, a), name: f.join('') }; });
  const seen = new Set(); s.edges = [];
  for (const f of s.faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = [a, b].sort().join('|'); if (!seen.has(k)) { seen.add(k); const e = [a, b].sort(); s.edges.push(e[1] === 'S' ? e.reverse() : e); } });
  s.size = Math.max(...[0, 1, 2].map(k => Math.max(...Object.values(s.V).map(v => v[k])) - Math.min(...Object.values(s.V).map(v => v[k]))));
  return s;
}

// ---------- плоскость, прямая ----------
function plane3(a, b, c) { const n = cross(sub(b, a), sub(c, a)); if (len(n) < 1e-6) return null; const u = unit(n); return { n: u, d: dot(u, a) }; }
const side = (pl, p) => dot(pl.n, p) - pl.d, on = (pl, p, e = 1e-6) => Math.abs(side(pl, p)) < e;
function linePlane(a, dir, pl) { const k = dot(pl.n, dir); if (Math.abs(k) < 1e-9) return null; return add(a, mul(dir, (pl.d - dot(pl.n, a)) / k)); }
function planePlane(p, q) {
  const dir = cross(p.n, q.n); if (len(dir) < 1e-9) return null;
  const u = unit(dir), a = mul(add(mul(cross(q.n, dir), p.d), mul(cross(dir, p.n), q.d)), 1 / dot(dir, dir)); return { a, u };
}
function lineLine(a, u, b, v) {          // точка пересечения прямых в одной плоскости
  const w = sub(b, a), c = cross(u, v), k = dot(c, c); if (k < 1e-12) return null;
  const p = add(a, mul(u, dot(cross(w, v), c) / k)); return dist(p, add(b, mul(v, dot(sub(p, b), v) / dot(v, v)))) < 1e-5 ? p : null;
}

// ---------- сечение ----------
function section(s, pl) {
  const pts = [], put = (p, e) => { if (!pts.some(q => same(q.p, p))) pts.push({ p, e }); };
  for (const [a, b] of s.edges) {
    const A = s.V[a], B = s.V[b], x = side(pl, A), y = side(pl, B);
    if (Math.abs(x) < 1e-6) put(A, a); if (Math.abs(y) < 1e-6) put(B, b);
    if (Math.abs(x) >= 1e-6 && Math.abs(y) >= 1e-6 && x * y < 0) put(mid(A, B, x / (x - y)), a + b);
  }
  if (pts.length < 3) return null;
  const c = mul(pts.map(q => q.p).reduce(add), 1 / pts.length), u = unit(sub(pts[0].p, c)), v = cross(pl.n, u);
  pts.sort((q, r) => Math.atan2(dot(sub(q.p, c), v), dot(sub(q.p, c), u)) - Math.atan2(dot(sub(r.p, c), v), dot(sub(r.p, c), u)));
  let S = [0, 0, 0]; pts.forEach((q, i) => { S = add(S, cross(sub(q.p, c), sub(pts[(i + 1) % pts.length].p, c))); });
  return { pts, area: len(S) / 2, name: polyName(pts.map(q => q.p)), c };
}
function polyName(P) {
  const n = P.length, e = P.map((p, i) => sub(P[(i + 1) % n], p)), l = e.map(len), eq = (a, b) => Math.abs(a - b) < 1e-4 * Math.max(a, b), par = (a, b) => len(cross(unit(a), unit(b))) < 1e-5, right = (a, b) => Math.abs(dot(unit(a), unit(b))) < 1e-5;
  if (n === 3) return l.every(x => eq(x, l[0])) ? 'правильный треугольник' : eq(l[0], l[1]) || eq(l[1], l[2]) || eq(l[0], l[2]) ? 'равнобедренный треугольник' : [0, 1, 2].some(i => right(e[i], e[(i + 1) % 3])) ? 'прямоугольный треугольник' : 'треугольник';
  if (n === 4) {
    const p1 = par(e[0], e[2]), p2 = par(e[1], e[3]), ang = right(e[0], e[1]), all = l.every(x => eq(x, l[0]));
    if (p1 && p2) return ang && all ? 'квадрат' : ang ? 'прямоугольник' : all ? 'ромб' : 'параллелограмм';
    return p1 || p2 ? (eq(p1 ? l[1] : l[0], p1 ? l[3] : l[2]) ? 'равнобокая трапеция' : 'трапеция') : 'четырёхугольник';
  }
  const reg = l.every(x => eq(x, l[0])) && e.every((x, i) => eq(dot(x, e[(i + 1) % n]) + 1e3, dot(e[0], e[1]) + 1e3));
  return (reg ? 'правильный ' : '') + ({ 5: 'пятиугольник', 6: 'шестиугольник', 7: 'семиугольник', 8: 'восьмиугольник' }[n] || `${n}-угольник`);
}

// Построение сечения по шагам. given: [{ name, p }] — три точки на рёбрах (или в вершинах).
// Шаг: { text, why, pts: [{name, p, aux}], segs: [[p, q, kind]] }, kind: side — сторона сечения, aux — вспомогательная линия, edge — продолжение ребра.
function trace(s, given) {
  const pl = plane3(...given.map(g => g.p)); if (!pl) return { error: 'Три точки лежат на одной прямой: через них проходит бесконечно много плоскостей. Сдвиньте одну точку.' };
  for (const f of s.planes) if (Math.abs(Math.abs(dot(f.n, pl.n)) - 1) < 1e-9 && Math.abs(side(pl, mul(f.n, f.d))) < 1e-6) return { error: `Все три точки лежат в грани ${f.name}: плоскость совпадает с гранью. Возьмите одну точку на другом ребре.` };
  const sec = section(s, pl); if (!sec) return { error: 'Плоскость только касается тела. Сдвиньте точки.' };
  const NF = s.faces.length, names = 'PQRTEFGHUVW'.split('').filter(c => !(c in s.V) && !given.some(g => g.name === c)), auxNames = ['X', 'Y', 'Z', 'X₂', 'Y₂', 'Z₂', 'X₃', 'Y₃', 'Z₃'];
  const known = [], steps = [], lines = Array(NF).fill(null);       // lines[f] — прямая пересечения с плоскостью грани, если построена
  const facesOf = p => s.planes.map((f, i) => (on(f, p) ? i : -1)).filter(i => i >= 0);
  const inFace = (i, p) => s.planes.every(f => side(f, p) < 1e-6) && on(s.planes[i], p);
  const find = p => known.find(k => same(k.p, p, 1e-5));
  const learn = (p, name, aux) => { let k = find(p); if (k) return k; const v = Object.keys(s.V).find(n => same(s.V[n], p, 1e-5)); k = { p, name: name || v || (aux ? auxNames.shift() : names.shift()) || '•', aux: !!aux, faces: facesOf(p) }; known.push(k); return k; };
  given.forEach(g => learn(g.p, g.name));
  const F = i => s.faces[i].join(''), nm = (a, b) => a.name + b.name;
  const edgeOf = p => { const e = s.edges.find(([a, b]) => { const A = s.V[a], B = s.V[b]; return Math.abs(dist(A, p) + dist(p, B) - dist(A, B)) < 1e-6; }); return e ? e.join('') : ''; };
  // откуда грань видна лучше всего: почти прямо, чуть сверху
  const face = i => { const n = s.planes[i].n; return Math.abs(n[2]) > 0.99 ? [0.25, -0.45, 1] : add(n, [n[1] * 0.35, -n[0] * 0.35, 0.45]); };
  // сторона сечения в грани i на прямой (a, u); вернёт новые точки на рёбрах
  const sideIn = (i, a, u) => {
    let lo = -1e9, hi = 1e9;
    s.planes.forEach((f, j) => { if (j === i) return; const k = dot(f.n, u), c = f.d - dot(f.n, a); if (Math.abs(k) < 1e-10) { if (c < -1e-7) lo = 1e10; return; } const t = c / k; if (k > 0) hi = Math.min(hi, t); else lo = Math.max(lo, t); });
    return hi - lo > 1e-6 ? [add(a, mul(u, lo)), add(a, mul(u, hi))] : null;
  };
  const setLine = (i, a, u, text, why, extra = {}) => {
    lines[i] = { a, u }; const st = { text, why, pts: extra.pts || [], segs: extra.segs || [], look: face(i) }, S2 = sideIn(i, a, u);
    if (S2) { const [p, q] = S2, had = [find(p), find(q)], k = [learn(p), learn(q)]; const fresh = k.filter((x, j) => !had[j]);
      st.segs.push([p, q, 'side']); st.pts.push(...fresh); st.side = nm(...k);
      st.text = text.replace('{side}', st.side).replace('{new}', fresh.length === 2 ? ` Она пересекает рёбра ${edgeOf(fresh[0].p)} и ${edgeOf(fresh[1].p)} в точках ${fresh[0].name} и ${fresh[1].name}.` : fresh.length ? ` Она пересекает ребро ${edgeOf(fresh[0].p)} в точке ${fresh[0].name}.` : ''); }
    else st.text = text.replace('{side}', 'эта прямая').replace('{new}', '');
    steps.push(st); return st;
  };
  const doneAll = () => sec.pts.every((q, i) => { const r = sec.pts[(i + 1) % sec.pts.length]; return s.planes.some((f, j) => lines[j] && on(f, q.p, 1e-5) && on(f, r.p, 1e-5)); });
  // 1. две точки в одной грани
  const connect = () => { for (let i = 0; i < NF; i++) { if (lines[i]) continue; const k = known.filter(x => x.faces.includes(i)); for (let a = 0; a < k.length; a++) for (let b = a + 1; b < k.length; b++) if (!same(k[a].p, k[b].p, 1e-5)) {
      const real = !k[a].aux && !k[b].aux, S2 = sideIn(i, k[a].p, unit(sub(k[b].p, k[a].p)));
      if (!S2) { lines[i] = { a: k[a].p, u: unit(sub(k[b].p, k[a].p)) }; continue; }
      setLine(i, k[a].p, unit(sub(k[b].p, k[a].p)), real ? `Точки ${k[a].name} и ${k[b].name} лежат в одной грани ${F(i)}. Соединяем их: {side} — сторона сечения.{new}` : `Точки ${k[a].name} и ${k[b].name} лежат в плоскости грани ${F(i)}. Проводим через них прямую: {side} — сторона сечения.{new}`,
        'Если две точки прямой лежат в плоскости, то вся прямая лежит в этой плоскости.', { segs: real ? [] : [[k[a].p, k[b].p, 'aux']] }); return true; } } return false; };
  // 2. параллельные грани
  const parallel = () => { for (let i = 0; i < NF; i++) if (lines[i] && sideIn(i, lines[i].a, lines[i].u)) for (let j = 0; j < NF; j++) if (!lines[j] && dot(s.planes[i].n, s.planes[j].n) < -1 + 1e-9) { const k = known.find(x => x.faces.includes(j) && !x.aux); if (!k) continue; const S2 = sideIn(j, k.p, lines[i].u); if (!S2) continue;
      const S1 = sideIn(i, lines[i].a, lines[i].u), nn = S1.map(p => find(p)?.name || '').join('');
      setLine(j, k.p, lines[i].u, `Грани ${F(i)} и ${F(j)} параллельны. Через точку ${k.name} проводим прямую, параллельную ${nn}: {side} — сторона сечения.{new}`, 'Плоскость пересекает две параллельные плоскости по параллельным прямым.'); return true; } return false; };
  // 3. продолжаем сторону до пересечения с продолжением ребра
  const extend = () => { let best = null; for (let i = 0; i < NF; i++) if (lines[i]) for (let j = 0; j < NF; j++) { if (lines[j] || i === j) continue; const e = planePlane(s.planes[i], s.planes[j]); if (!e) continue; const X = lineLine(lines[i].a, lines[i].u, e.a, e.u); if (!X || find(X)) continue; const ed = s.edges.some(([a, b]) => s.faces[i].includes(a) && s.faces[i].includes(b) && s.faces[j].includes(a) && s.faces[j].includes(b)), k = known.find(x => x.faces.includes(j) && !same(x.p, X, 1e-5)); if (!k && !(j === 0 && ed)) continue; const useful = j === 0 || sec.pts.filter(q => on(s.planes[j], q.p, 1e-5)).length >= 2; const cost = dist(X, s.c) + (useful ? 0 : 1e6) + (ed ? 0 : 1e5) + (k ? 0 : s.size * 2); if (!best || cost < best.cost) best = { cost, i, j, X, e }; }
    if (!best || best.cost > 1e6) return false; const { i, j, X } = best, ed = s.edges.find(([a, b]) => s.faces[i].includes(a) && s.faces[i].includes(b) && s.faces[j].includes(a) && s.faces[j].includes(b)), S1 = sideIn(i, lines[i].a, lines[i].u), k = learn(X, null, true);
    const from = S1 ? S1.slice().sort((a, b) => dist(a, X) - dist(b, X)) : null, segs = []; if (from) segs.push([from[0], X, 'aux']); if (ed) { const E = ed.map(v => s.V[v]).sort((a, b) => dist(a, X) - dist(b, X)); segs.push([E[0], X, 'edge']); }
    steps.push({ text: `Продолжаем ${S1 ? S1.map(p => find(p)?.name || '').join('') : 'след'} и ${ed ? `ребро ${ed.join('')}` : `линию пересечения граней ${F(i)} и ${F(j)}`} до пересечения в точке ${k.name}.`, why: `Обе прямые лежат в плоскости ${F(i)}. Точка ${k.name} принадлежит и секущей плоскости, и плоскости ${F(j)}.`, pts: [k], segs });
    return true; };
  // прямая сечения параллельна плоскости грани — в этой грани проводим ей параллельную
  const parallel2 = () => { for (let j = 0; j < NF; j++) { if (lines[j]) continue; for (const k of known.filter(x => x.faces.includes(j))) for (let a = 0; a < known.length; a++) for (let b = a + 1; b < known.length; b++) { const P = known[a], Q = known[b]; if (P.aux || Q.aux || P === k || Q === k) continue; const u = unit(sub(Q.p, P.p)); if (Math.abs(dot(u, s.planes[j].n)) > 1e-7 || !sideIn(j, k.p, u)) continue;
      setLine(j, k.p, u, `Прямая ${nm(P, Q)} параллельна плоскости грани ${F(j)}. Через точку ${k.name} проводим прямую, параллельную ${nm(P, Q)}: {side} — сторона сечения.{new}`, 'Если плоскость проходит через прямую, параллельную другой плоскости, то пересекает эту плоскость по параллельной прямой.'); return true; } } return false; };
  // 4. след на плоскости основания: пересекаем прямую через две точки с её проекцией
  const proj = p => s.kind === 'prism' ? [p[0], p[1], 0] : (Math.abs(p[2] - s.h) < 1e-9 ? null : linePlane(s.apex, sub(p, s.apex), s.planes[0]));
  const base = () => { if (lines[0]) return false; const k = known.filter(x => !x.aux); for (let a = 0; a < k.length; a++) for (let b = a + 1; b < k.length; b++) { const P = k[a], Q = k[b], p = proj(P.p), q = proj(Q.p); if (!p || !q || same(p, q)) continue; const X = linePlane(P.p, sub(Q.p, P.p), s.planes[0]); if (!X || find(X) || dist(X, s.c) > 12 * s.size) continue;
      const x = learn(X, null, true), segs = [[P.p, X, 'aux'], [Q.p, X, 'aux'], [same(p, P.p) ? q : p, X, 'aux'], [q, X, 'aux']], pr = [];
      if (!same(p, P.p)) { segs.push([P.p, p, 'proj']); pr.push(P.name); } if (!same(q, Q.p)) { segs.push([Q.p, q, 'proj']); pr.push(Q.name); }
      steps.push({ text: `Точки ${P.name} и ${Q.name} не лежат в одной грани. Проецируем ${pr.join(' и ')} на основание ${s.kind === 'prism' ? '(вдоль боковых рёбер)' : '(лучами из вершины S)'} и продолжаем ${nm(P, Q)} до пересечения с её проекцией: точка ${x.name}.`, why: `${x.name} лежит и в секущей плоскости, и в плоскости основания. Через такие точки проходит след — прямая, по которой секущая плоскость пересекает основание.`, pts: [x], segs }); return true; } return false; };
  const baseLine = () => { if (lines[0]) return false; const k = known.filter(x => x.faces.includes(0)); if (k.length < 2) return false; const [A, B] = k, u = unit(sub(B.p, A.p)); lines[0] = { a: A.p, u }; const S2 = sideIn(0, A.p, u); if (S2) { lines[0] = null; return false; }
    steps.push({ text: `Проводим след ${nm(A, B)}: по этой прямой секущая плоскость пересекает плоскость основания.`, why: 'Две плоскости пересекаются по прямой, а прямую задают две точки.', pts: [], segs: [[A.p, B.p, 'trace']] }); return true; };
  for (let g = 0; g < 40 && !doneAll(); g++) if (!(connect() || parallel() || parallel2() || extend() || baseLine() || base())) break;
  const ok = doneAll(), vn = sec.pts.map(q => find(q.p)?.name || learn(q.p).name);
  steps.push({ text: `Готово: сечение ${vn.join('')} — ${sec.name}.`, why: `В нём ${sec.pts.length} ${sec.pts.length < 5 ? 'стороны' : 'сторон'}: каждая лежит в своей грани.`, pts: [], segs: [], fill: true, look: pl.n });
  return { pl, sec: { ...sec, names: vn }, steps, ok };
}

// ---------- углы и расстояния ----------
const deg = x => x * 180 / Math.PI;
// Число покрасивее: 8,66 → 5√3, 0,816 → √6/3.
function nice(x) {
  if (!Number.isFinite(x)) return null; const sg = x < 0 ? '−' : ''; x = Math.abs(x); if (x < 1e-9) return '0';
  for (let q = 1; q <= 36; q++) {
    const N = x * x * q * q, n = Math.round(N); if (n < 1 || n > 4e6 || Math.abs(N - n) > 1e-8 * Math.max(1, N)) continue;
    let k = 1, r = n; for (let d = 2; d * d <= r; d++) while (r % (d * d) === 0) { r /= d * d; k *= d; }
    if (r > 999) continue; const g = gcd(k, q), a = k / g, b = q / g, top = r === 1 ? `${a}` : `${a === 1 ? '' : a}√${r}`; return sg + (b === 1 ? top : `${top}/${b}`);
  }
  return null;
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
// Координатный метод: начало в вершине A, ось x вдоль AB, z вверх.
function frame(s) { const A = s.V.A, x = unit(sub(s.V.B, A)), z = [0, 0, 1], y = cross(z, x), sg = dot(y, sub(s.c, A)) < 0 ? -1 : 1; const Y = mul(y, sg); return p => { const v = sub(p, A); return [dot(v, x), dot(v, Y), v[2]].map(c => (Math.abs(c) < 1e-9 ? 0 : c)); }; }
function lines2(a, b, c, d) {            // общий перпендикуляр двух прямых
  const u = sub(b, a), v = sub(d, c), w = sub(a, c), A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w), k = A * C - B * B;
  if (k < 1e-9) { const f = add(c, mul(v, dot(sub(a, c), v) / C)); return { p: a, q: f, dist: dist(a, f), parallel: true }; }
  const p = add(a, mul(u, (B * E - C * D) / k)), q = add(c, mul(v, (A * E - B * D) / k)); return { p, q, dist: dist(p, q), parallel: false };
}
const angLines = (u, v) => deg(Math.acos(Math.min(1, Math.abs(dot(u, v)) / (len(u) * len(v)))));
const angLinePlane = (u, n) => deg(Math.asin(Math.min(1, Math.abs(dot(u, n)) / (len(u) * len(n)))));
const angPlanes = (n, m) => deg(Math.acos(Math.min(1, Math.abs(dot(n, m)) / (len(n) * len(m)))));

window.GEO = { SOLIDS, solid, section, trace, plane3, planePlane, linePlane, lineLine, lines2, angLines, angLinePlane, angPlanes, nice, frame, side, on, polyName, deg,
  v: { add, sub, mul, dot, cross, len, unit, dist, mid, same } };
})();

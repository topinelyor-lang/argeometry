// ARgeometry: фигура по формуле прямо в браузере.
// Разбор формулы (без eval), построение сетки трёх видов и сборка GLB с табличкой для AR.
//   rev   — тело вращения: кривая y = f(x) вращается вокруг оси x (в AR ось стоит вертикально);
//   impl  — тело по неравенству F(x, y, z) ≤ 0, например x² + y² + z² ≤ R² (поверхность — surface nets);
//   graph — поверхность z = f(x, y).
// Единицы формулы — сантиметры: шар с R = 10 в AR имеет диаметр 20 см.
(() => {
class FormulaError extends Error {}

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, tg: Math.tan, cot: x => 1 / Math.tan(x), ctg: x => 1 / Math.tan(x),
  asin: Math.asin, arcsin: Math.asin, acos: Math.acos, arccos: Math.acos, atan: Math.atan, arctg: Math.atan, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sh: Math.sinh, ch: Math.cosh, th: Math.tanh,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, lg: Math.log10,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, sgn: Math.sign,
  min: Math.min, max: Math.max, pow: Math.pow,
};
const ARITY = { min: [2, 9], max: [2, 9], pow: [2, 2] };
const CONSTS = { pi: Math.PI, e: Math.E };
const AND = new Set(['и', 'and', '&', '&&']), OR = new Set(['или', 'or']);
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

function normalize(s) {
  return String(s)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, m => '^' + [...m].map(c => SUP.indexOf(c)).join(''))
    .replace(/ⁿ/g, '^n').replace(/[−–—]/g, '-').replace(/[·×∙⋅]/g, '*').replace(/÷/g, '/')
    .replace(/≤|=</g, '<=').replace(/≥|=>/g, '>=').replace(/π/g, ' pi ').replace(/√/g, ' √ ');
}

// Формула для показа: x^2 → x², sqrt( → √(, * → ·, <= → ≤.
function pretty(s) {
  return normalize(s)
    .replace(/\^\((\d+)\)|\^(\d+)/g, (_, a, b) => [...(a || b)].map(d => SUP[d]).join(''))
    .replace(/\^n\b/g, 'ⁿ').replace(/sqrt\s*\(/g, '√(').replace(/\s*√\s*/g, '√').replace(/\bpi\b/g, 'π').replace(/\s*\*\s*/g, '·')
    .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/(\S)\s*-\s*/g, '$1 − ').replace(/^\s*-\s*/, '−')
    .replace(/\s*([+≤≥<>=])\s*/g, ' $1 ').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
}

function tokenize(src) {
  const s = normalize(src), out = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if (/\s/.test(s[i])) { i++; continue; }
    if ((m = /^(\d+(\.\d+)?|\.\d+)/.exec(rest))) out.push({ t: 'num', v: parseFloat(m[0]) });
    else if ((m = /^[A-Za-zА-Яа-яЁё_]+/.exec(rest))) out.push({ t: 'id', v: m[0] });
    else if ((m = /^(<=|>=|&&|[-+*/^(),|<>=&√;])/.exec(rest))) out.push({ t: 'op', v: m[0] });
    else throw new FormulaError(`Непонятный символ «${s[i]}»`);
    i += m[0].length;
  }
  out.push({ t: 'end', v: '' });
  return out;
}

// Имена в формуле, которых нет среди переменных и функций: из них получаются параметры (a, h, R…).
function freeNames(src, vars) {
  const names = new Set();
  for (const tk of tokenize(src)) {
    if (tk.t !== 'id' || FUNCS[tk.v] || CONSTS[tk.v] || AND.has(tk.v) || OR.has(tk.v) || vars.includes(tk.v)) continue;
    for (const part of splitName(tk.v, vars, null)) if (!vars.includes(part) && !FUNCS[part] && !CONSTS[part]) names.add(part);
  }
  return [...names];
}

// «xy» → x·y, «sinx» → sin x, «pir» → π·r. Параметры — только латинские буквы.
function splitName(name, vars, params) {
  const known = n => vars.includes(n) || CONSTS[n] !== undefined || FUNCS[n] || (params ? n in params : /^[A-Za-z]$/.test(n));
  if (known(name)) return [name];
  for (let k = name.length - 1; k >= 1; k--) {
    const head = name.slice(0, k);
    if ((FUNCS[head] || CONSTS[head] !== undefined) && name.length > k) {
      const tail = splitName(name.slice(k), vars, params);
      if (tail) return [head, ...tail];
    }
  }
  if (/^[A-Za-z]+$/.test(name) && [...name].every(known)) return [...name];
  if (/[А-Яа-яЁё]/.test(name)) throw new FormulaError(`Слово «${name}» непонятно. Между неравенствами пишите «и» или «или».`);
  return null;
}

// Возвращает { fn(env), field }: field = true, если это неравенство (значение ≤ 0 — внутри тела).
function compile(src, vars, params) {
  const tk = tokenize(src);
  let p = 0, absDepth = 0;
  const peek = () => tk[p], next = () => tk[p++];
  const isOp = v => tk[p].t === 'op' && tk[p].v === v;
  const isWord = set => tk[p].t === 'id' && set.has(tk[p].v);
  const expect = v => { if (!isOp(v)) throw new FormulaError(v === ')' ? 'Не хватает закрывающей скобки «)»' : `Ожидалось «${v}»`); p++; };
  const value = n => { if (n.field) throw new FormulaError('Неравенство нельзя использовать внутри выражения'); return n.fn; };

  function logic() {
    let a = conj();
    while (isWord(OR)) { p++; const b = conj(); a = join(a, b, 'или', Math.min); }
    return a;
  }
  function conj() {
    let a = cmp();
    while (isWord(AND) || isOp('&') || isOp('&&')) { p++; const b = cmp(); a = join(a, b, 'и', Math.max); }
    return a;
  }
  function join(a, b, word, how) {
    if (!a.field || !b.field) throw new FormulaError(`«${word}» соединяет неравенства, например x² + y² ≤ 25 и |z| ≤ 3`);
    const f = a.fn, g = b.fn;
    return { fn: v => how(f(v), g(v)), field: true };
  }
  function cmp() {
    const parts = [sum()], ops = [];
    while (['<=', '>=', '<', '>', '='].includes(peek().v) && peek().t === 'op') { ops.push(next().v); parts.push(sum()); }
    if (!ops.length) return parts[0];
    const fields = ops.map((op, i) => {
      const l = value(parts[i]), r = value(parts[i + 1]);
      return op === '>=' || op === '>' ? v => r(v) - l(v) : v => l(v) - r(v);
    });
    return { fn: fields.length === 1 ? fields[0] : v => Math.max(...fields.map(f => f(v))), field: true };
  }
  function sum() {
    let a = term();
    while (isOp('+') || isOp('-')) {
      const op = next().v, f = value(a), g = value(term());
      a = { fn: op === '+' ? v => f(v) + g(v) : v => f(v) - g(v) };
    }
    return a;
  }
  function startsFactor() {
    const t = peek();
    if (t.t === 'num') return true;
    if (t.t === 'id') return !AND.has(t.v) && !OR.has(t.v);
    return t.t === 'op' && (t.v === '(' || t.v === '√' || (t.v === '|' && absDepth === 0));
  }
  function term() {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = next().v, f = value(a), g = value(unary());
        a = { fn: op === '*' ? v => f(v) * g(v) : v => f(v) / g(v) };
      } else if (startsFactor()) {
        const f = value(a), g = value(unary());
        a = { fn: v => f(v) * g(v) };
      } else return a;
    }
  }
  function unary() {
    if (isOp('-')) { p++; const f = value(unary()); return { fn: v => -f(v) }; }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power() {
    const base = primary();
    if (!isOp('^')) return base;
    p++;
    const f = value(base), g = value(unary());
    return { fn: v => Math.pow(f(v), g(v)) };
  }
  function call(name) {
    const fn = FUNCS[name], [lo, hi] = ARITY[name] || [1, 1];
    let args;
    if (isOp('(')) {
      p++;
      args = [value(sum())];
      while (isOp(',') || isOp(';')) { p++; args.push(value(sum())); }
      expect(')');
    } else args = [value(power())];
    if (args.length < lo || args.length > hi) throw new FormulaError(`${name}: нужно ${lo === hi ? lo : `от ${lo}`} ${lo === 1 && hi === 1 ? 'число' : 'чисел'} в скобках`);
    if (args.length === 1) { const a = args[0]; return { fn: v => fn(a(v)) }; }
    return { fn: v => fn(...args.map(a => a(v))) };
  }
  function primary() {
    const t = next();
    if (t.t === 'num') { const c = t.v; return { fn: () => c }; }
    if (t.t === 'op' && t.v === '(') { const n = logic(); expect(')'); return n; }
    if (t.t === 'op' && t.v === '|') {
      absDepth++;
      const f = value(sum());
      absDepth--;
      if (!isOp('|')) throw new FormulaError('Модуль не закрыт: не хватает «|»');
      p++;
      return { fn: v => Math.abs(f(v)) };
    }
    if (t.t === 'op' && t.v === '√') { const f = value(power()); return { fn: v => Math.sqrt(f(v)) }; }
    if (t.t === 'id') {
      if (AND.has(t.v) || OR.has(t.v)) throw new FormulaError(`Перед «${t.v}» должно стоять неравенство`);
      const parts = splitName(t.v, vars, params);
      if (!parts) throw new FormulaError(`Неизвестное имя «${t.v}». Можно: ${vars.join(', ')}${Object.keys(params).length ? ', ' + Object.keys(params).join(', ') : ''}, функции sin, cos, sqrt…`);
      const nodes = [];
      for (let i = 0; i < parts.length; i++) {
        const n = parts[i];
        if (FUNCS[n]) {
          if (i < parts.length - 1) {          // sinx: функция берёт остаток имени
            const rest = parts.slice(i + 1).map(m => CONSTS[m] !== undefined ? (() => CONSTS[m]) : (v => v[m]));
            const f = FUNCS[n];
            nodes.push({ fn: v => f(rest.reduce((acc, g) => acc * g(v), 1)) });
            break;
          }
          nodes.push(call(n));
        } else if (CONSTS[n] !== undefined) { const c = CONSTS[n]; nodes.push({ fn: () => c }); } else nodes.push({ fn: v => v[n] });
      }
      if (nodes.length === 1) return nodes[0];
      const fs = nodes.map(n => n.fn);
      return { fn: v => fs.reduce((acc, f) => acc * f(v), 1) };
    }
    if (t.t === 'end') throw new FormulaError('Формула оборвалась: чего-то не хватает в конце');
    if (t.v === ',') throw new FormulaError('Дробную часть пишите через точку: 2.5');
    throw new FormulaError(`Лишний знак «${t.v}»`);
  }

  if (tk.length === 1) throw new FormulaError('Введите формулу');
  const root = logic();
  if (peek().t !== 'end') {
    const t = peek();
    throw new FormulaError(t.v === ')' ? 'Лишняя закрывающая скобка «)»' : t.v === ',' ? 'Дробную часть пишите через точку: 2.5' : `Не понял, что значит «${t.v}» здесь`);
  }
  return root;
}

// Готовое выражение без x, y, z: границы отрезка, размер области.
function evalConst(src, params) {
  const n = compile(src, [], params);
  if (n.field) throw new FormulaError('Здесь нужно число, а не неравенство');
  const v = n.fn(params);
  if (!Number.isFinite(v)) throw new FormulaError(`«${src}» не даёт числа`);
  return v;
}

// ---------- сетки (координаты формулы: x вправо, y от зрителя, z вверх; единица — 1 см) ----------
class Mesh {
  constructor() { this.pos = []; this.idx = []; }
  v(x, y, z) { this.pos.push(x, y, z); return this.pos.length / 3 - 1; }
  t(a, b, c) { this.idx.push(a, b, c); }
}

function revolve(fn, env, a, b, quality) {
  const n = quality ? 220 : 90, m = quality ? 96 : 48, rs = [], xs = [];
  let bad = 0;
  for (let i = 0; i <= n; i++) {
    const x = a + (b - a) * i / n;
    env.x = x;
    let r = fn(env);
    if (!Number.isFinite(r)) { r = 0; bad++; }
    xs.push(x); rs.push(Math.abs(r));
  }
  const M = new Mesh(), ring = [];
  const cs = [], sn = [];
  for (let j = 0; j < m; j++) { cs.push(Math.cos(2 * Math.PI * j / m)); sn.push(Math.sin(2 * Math.PI * j / m)); }
  for (let i = 0; i <= n; i++) ring.push(cs.map((c, j) => M.v(rs[i] * c, rs[i] * sn[j], xs[i])));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const j1 = (j + 1) % m, p = ring[i], q = ring[i + 1];
    M.t(p[j], p[j1], q[j1]); M.t(p[j], q[j1], q[j]);
  }
  for (const [i, up] of [[0, false], [n, true]]) {           // донышко и крышка — свои вершины, чтобы нормали были плоскими
    if (rs[i] < 1e-9) continue;
    const c = M.v(0, 0, xs[i]), rim = cs.map((cc, j) => M.v(rs[i] * cc, rs[i] * sn[j], xs[i]));
    for (let j = 0; j < m; j++) { const j1 = (j + 1) % m; if (up) M.t(c, rim[j], rim[j1]); else M.t(c, rim[j1], rim[j]); }
  }
  const profile = xs.map((x, i) => [rs[i], 0, x]);
  return { mesh: M, bad, profile, maxR: Math.max(...rs) };
}

function implicit(fn, env, L, quality) {
  const N = quality ? 64 : 34, n1 = N + 1, h = 2 * L / N;
  const val = new Float64Array(n1 * n1 * n1);
  let inside = 0, bad = 0;
  for (let k = 0; k <= N; k++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    env.x = -L + i * h; env.y = -L + j * h; env.z = -L + k * h;
    let f = fn(env);
    if (Number.isNaN(f)) { f = 1; bad++; }
    if (i === 0 || j === 0 || k === 0 || i === N || j === N || k === N) { if (f <= 0) inside = -1; f = Math.max(f, 1e-9); } // граница области — снаружи, сетка замкнута
    else if (f <= 0 && inside >= 0) inside = 1;
    val[i + n1 * (j + n1 * k)] = f;
  }
  const at = (i, j, k) => val[i + n1 * (j + n1 * k)];
  const M = new Mesh(), cell = new Int32Array(N * N * N).fill(-1);
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let neg = 0;
    for (let c = 0; c < 8; c++) { const o = corner[c]; cv[c] = at(i + o[0], j + o[1], k + o[2]); if (cv[c] <= 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of edges) {
      if ((cv[a] <= 0) === (cv[b] <= 0)) continue;
      const t = cv[a] / (cv[a] - cv[b]), oa = corner[a], ob = corner[b];
      sx += oa[0] + t * (ob[0] - oa[0]); sy += oa[1] + t * (ob[1] - oa[1]); sz += oa[2] + t * (ob[2] - oa[2]); cnt++;
    }
    cell[i + N * (j + N * k)] = M.v(-L + (i + sx / cnt) * h, -L + (j + sy / cnt) * h, -L + (k + sz / cnt) * h);
  }
  const C = (i, j, k) => cell[i + N * (j + N * k)];
  const quad = (a, b, c, d, flip) => { if (flip) { M.t(a, c, b); M.t(a, d, c); } else { M.t(a, b, c); M.t(a, c, d); } };
  for (let k = 1; k < N; k++) for (let j = 1; j < N; j++) for (let i = 0; i < N; i++) {      // рёбра вдоль x
    const a = at(i, j, k) <= 0, b = at(i + 1, j, k) <= 0;
    if (a !== b) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !a);
  }
  for (let k = 1; k < N; k++) for (let j = 0; j < N; j++) for (let i = 1; i < N; i++) {      // вдоль y
    const a = at(i, j, k) <= 0, b = at(i, j + 1, k) <= 0;
    if (a !== b) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !a);
  }
  for (let k = 0; k < N; k++) for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {      // вдоль z
    const a = at(i, j, k) <= 0, b = at(i, j, k + 1) <= 0;
    if (a !== b) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !a);
  }
  return { mesh: M, bad, N, cut: inside < 0 };
}

function graph(fn, env, L, quality) {
  const n = quality ? 140 : 60, zmax = 3 * L, M = new Mesh(), id = [];
  let bad = 0, clipped = 0;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    env.x = -L + 2 * L * i / n; env.y = -L + 2 * L * j / n;
    let z = fn(env);
    if (!Number.isFinite(z)) { bad++; id.push(-1); continue; }
    if (Math.abs(z) > zmax) { clipped++; z = Math.sign(z) * zmax; }
    id.push(M.v(env.x, env.y, z));
  }
  const I = (i, j) => id[i + (n + 1) * j];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = I(i, j), b = I(i + 1, j), c = I(i + 1, j + 1), d = I(i, j + 1);
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    M.t(a, b, c); M.t(a, c, d);
  }
  return { mesh: M, bad, clipped };
}

function measure(M) {
  const P = M.pos, I = M.idx;
  let vol = 0, area = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = P[a], ay = P[a + 1], az = P[a + 2], bx = P[b] - ax, by = P[b + 1] - ay, bz = P[b + 2] - az;
    const cx = P[c] - ax, cy = P[c + 1] - ay, cz = P[c + 2] - az;
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    area += Math.hypot(nx, ny, nz) / 2;
    vol += (ax * nx + ay * ny + az * nz) / 6;
  }
  return { vol, area };
}

function flip(M) { for (let t = 0; t < M.idx.length; t += 3) { const x = M.idx[t + 1]; M.idx[t + 1] = M.idx[t + 2]; M.idx[t + 2] = x; } }

function normals(pos, idx) {
  const N = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const bx = pos[b] - pos[a], by = pos[b + 1] - pos[a + 1], bz = pos[b + 2] - pos[a + 2];
    const cx = pos[c] - pos[a], cy = pos[c + 1] - pos[a + 1], cz = pos[c + 2] - pos[a + 2];
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; }
  }
  for (let v = 0; v < N.length; v += 3) {
    const l = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1;
    N[v] /= l; N[v + 1] /= l; N[v + 2] /= l;
  }
  return N;
}

// Трубка вдоль ломаной (оси, кривая-образующая) и наконечник-конус.
function tube(M, pts, r, sides = 8) {
  const rings = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    let t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
    const tl = Math.hypot(...t) || 1; t = t.map(x => x / tl);
    const ref = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let u = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
    const ul = Math.hypot(...u); u = u.map(x => x / ul);
    const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const ring = [];
    for (let s = 0; s < sides; s++) {
      const a = 2 * Math.PI * s / sides, c = Math.cos(a) * r, d = Math.sin(a) * r;
      ring.push(M.v(p[0] + u[0] * c + w[0] * d, p[1] + u[1] * c + w[1] * d, p[2] + u[2] * c + w[2] * d));
    }
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides, A = rings[i], B = rings[i + 1];
    M.t(A[s], A[s1], B[s1]); M.t(A[s], B[s1], B[s]);
  }
}

function arrow(M, tip, dir, len, r, sides = 12) {
  const ref = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u = [dir[1] * ref[2] - dir[2] * ref[1], dir[2] * ref[0] - dir[0] * ref[2], dir[0] * ref[1] - dir[1] * ref[0]];
  const ul = Math.hypot(...u); u = u.map(x => x / ul);
  const w = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
  const base = tip.map((x, i) => x - dir[i] * len), apex = M.v(...tip), c = M.v(...base), rim = [];
  for (let s = 0; s < sides; s++) {
    const a = 2 * Math.PI * s / sides, cc = Math.cos(a) * r, d = Math.sin(a) * r;
    rim.push(M.v(base[0] + u[0] * cc + w[0] * d, base[1] + u[1] * cc + w[1] * d, base[2] + u[2] * cc + w[2] * d));
  }
  for (let s = 0; s < sides; s++) { const s1 = (s + 1) % sides; M.t(rim[s], rim[s1], apex); M.t(c, rim[s1], rim[s]); }
}

// ---------- табличка и подписи осей (картинка на canvas) ----------
const INK = '#12152b', BLUE = '#2448d6', CORAL = '#e24032', MUTED = '#464c64';
const AXIS = { x: '#e24032', y: '#169c5b', z: '#12152b' };
const PLATE = [1024, 512], TILE = 128;

function fitFont(ctx, text, size, weight, width) {
  for (; size > 18; size -= 2) {
    ctx.font = `${weight} ${size}px "Golos Text", system-ui, sans-serif`;
    if (ctx.measureText(text).width <= width) return size;
  }
  return size;
}

function wrap(ctx, text, width) {
  const words = String(text).split(' '), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= width || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const STYLE = { text: [40, 600, INK], key: [44, 700, INK], formula: [52, 700, CORAL], muted: [32, 500, MUTED] };

async function atlas(title, lines, axes) {
  const cv = document.createElement('canvas');
  cv.width = PLATE[0]; cv.height = PLATE[1] + TILE;
  const ctx = cv.getContext('2d');
  await document.fonts?.ready;
  // табличка
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#c9d3f5'; ctx.lineWidth = 6;
  roundRect(ctx, 4, 4, PLATE[0] - 9, PLATE[1] - 9, 44); ctx.fill(); ctx.stroke();
  ctx.fillStyle = BLUE; roundRect(ctx, 26, 44, 10, PLATE[1] - 88, 5); ctx.fill();
  const x0 = 62, inner = PLATE[0] - x0 - 40;
  let y = 32;
  ctx.textBaseline = 'top';
  const ts = fitFont(ctx, title, 60, 700, inner);
  ctx.fillStyle = BLUE; ctx.fillText(title, x0, y);
  y += ts * 1.3;
  const rows = [];
  for (const [text, kind] of lines) {
    const [size, weight, color] = STYLE[kind];
    ctx.font = `${weight} ${size}px "Golos Text", system-ui, sans-serif`;
    for (const part of wrap(ctx, text, inner)) rows.push([part, size, weight, color]);
  }
  const need = rows.reduce((s, r) => s + r[1] * 1.3, 0), k = Math.min(1.2, (PLATE[1] - 32 - y) / need);
  for (const [text, size, weight, color] of rows) {
    fitFont(ctx, text, Math.max(18, Math.floor(size * k)), weight, inner);
    ctx.fillStyle = color; ctx.fillText(text, x0, y);
    y += size * k * 1.3;
  }
  // подписи осей: кружки с буквой
  axes.forEach((name, i) => {
    const cx = i * TILE + TILE / 2, cy = PLATE[1] + TILE / 2;
    ctx.beginPath(); ctx.arc(cx, cy, TILE / 2 - 6, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 8; ctx.strokeStyle = AXIS[name[0]] || INK; ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${name.length > 1 ? 40 : 70}px "Golos Text", system-ui, sans-serif`;
    ctx.fillText(name, cx, cy + 3);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  });
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), W: cv.width, H: cv.height, canvas: cv };
}

// Прямоугольник лицом к зрителю (−y), откинутый назад: 90° — стоит, 0° — лежит. Углы: лн, пн, пв, лв.
function card(c, w, h, elevDeg) {
  const e = elevDeg * Math.PI / 180, uy = Math.cos(e) * h / 2, uz = Math.sin(e) * h / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [c[0] + sx * w / 2, c[1] + sy * uy, c[2] + sy * uz]);
}

// ---------- GLB ----------
const lin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexLin = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));

function writeGLB(prims, materials, png) {
  const chunks = [], views = [], accessors = [];
  let off = 0;
  const add = (bytes, target) => {
    const pad = (4 - (off % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); off += pad; }
    views.push(Object.assign({ buffer: 0, byteOffset: off, byteLength: bytes.byteLength }, target ? { target } : {}));
    chunks.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); off += bytes.byteLength;
    return views.length - 1;
  };
  const acc = (arr, type, ctype, target, mm) => {
    const a = { bufferView: add(arr, target), componentType: ctype, count: arr.length / ({ VEC3: 3, VEC2: 2, SCALAR: 1 })[type], type };
    if (mm) { a.min = mm[0]; a.max = mm[1]; }
    accessors.push(a);
    return accessors.length - 1;
  };
  const json = { asset: { version: '2.0', generator: 'ARgeometry formula builder' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors, bufferViews: views, buffers: [] };
  if (png) {
    json.images = [{ bufferView: add(png), mimeType: 'image/png' }];
    json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }];
    json.textures = [{ sampler: 0, source: 0 }];
  }
  // только материалы, у которых есть геометрия: пустые model-viewer не загружает, и их нельзя менять
  prims = prims.filter(pr => pr.idx.length);
  const used = [...new Set(prims.map(pr => pr.mat))], remap = new Map(used.map((m, i) => [m, i]));
  materials = used.map(i => materials[i]);
  prims = prims.map(pr => ({ ...pr, mat: remap.get(pr.mat) }));
  for (const m of materials) {
    const mat = { name: m.name, pbrMetallicRoughness: { baseColorFactor: m.color || [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: m.rough ?? 0.55 } };
    if (m.tex) {
      mat.pbrMetallicRoughness.baseColorTexture = { index: 0 };
      mat.emissiveTexture = { index: 0 }; mat.emissiveFactor = [0.55, 0.55, 0.55];
      mat.alphaMode = 'MASK'; mat.alphaCutoff = 0.5;
    }
    if (m.double) mat.doubleSided = true;
    json.materials.push(mat);
  }
  for (const pr of prims) {
    const pos = pr.pos, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
    const attributes = { POSITION: acc(pos, 'VEC3', 5126, 34962, [mn, mx]), NORMAL: acc(pr.nor, 'VEC3', 5126, 34962) };
    if (pr.uv) attributes.TEXCOORD_0 = acc(pr.uv, 'VEC2', 5126, 34962);
    json.meshes.push({ name: pr.name, primitives: [{ attributes, indices: acc(pr.idx, 'SCALAR', 5125, 34963), material: pr.mat, mode: 4 }] });
    json.nodes.push({ name: pr.name, mesh: json.meshes.length - 1 });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  const padTo4 = n => (n + 3) & ~3;
  const binLen = padTo4(off);
  json.buffers.push({ byteLength: binLen });
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jl = padTo4(jsonBytes.length);
  const out = new Uint8Array(12 + 8 + jl + 8 + binLen), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true);
  out.fill(0x20, 20, 20 + jl); out.set(jsonBytes, 20);
  dv.setUint32(20 + jl, binLen, true); dv.setUint32(24 + jl, 0x004E4942, true);
  let o = 28 + jl;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  jsonBytes = null;
  return out;
}

// ---------- всё вместе ----------
const VARS = { rev: ['x'], impl: ['x', 'y', 'z'], graph: ['x', 'y'] };

function stripPrefix(type, s) {
  if (type === 'rev') return s.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=/, '');
  if (type === 'graph') return s.replace(/^\s*(z|f\s*\(\s*x\s*[,;]\s*y\s*\))\s*=/, '');
  return s;
}

// spec: { type, f, a, b, L, params, title, lines } → { glb, info, view, viewInfo }
async function build(spec, quality) {
  const { type, params } = spec, vars = VARS[type];
  const src = stripPrefix(type, spec.f);
  const node = compile(src, vars, params);
  if (type === 'impl' && !node.field) throw new FormulaError('Нужно неравенство, например x² + y² + z² ≤ R²');
  if (type !== 'impl' && node.field) throw new FormulaError(type === 'rev' ? 'Здесь нужна функция f(x), без знаков ≤ и =' : 'Здесь нужна функция z = f(x, y), без знаков ≤');
  const env = Object.assign({ x: 0, y: 0, z: 0 }, params);
  const info = { warn: [] };
  let body, extra = [];
  if (type === 'rev') {
    const a = evalConst(spec.a, params), b = evalConst(spec.b, params);
    if (!(b > a)) throw new FormulaError('Нужно, чтобы «от» было меньше, чем «до»');
    const r = revolve(node.fn, env, a, b, quality);
    if (r.bad) info.warn.push(`В ${r.bad} точках f(x) не определена, там радиус 0`);
    if (r.maxR < 1e-6) throw new FormulaError('f(x) везде равна 0: вращать нечего');
    body = r.mesh;
    extra = [{ kind: 'profile', pts: r.profile }];
    info.axisRange = [a, b];
    // объём по формуле V = π∫f² dx (Симпсон)
    const n = 400, h = (b - a) / n;
    let s = 0;
    for (let i = 0; i <= n; i++) { env.x = a + i * h; const f = node.fn(env); const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2; s += w * (Number.isFinite(f) ? f * f : 0); }
    info.integral = Math.PI * s * h / 3;
  } else if (type === 'impl') {
    const L = spec.L;
    const r = implicit(node.fn, env, L, quality);
    if (!r.mesh.idx.length) throw new FormulaError(`Внутри области ±${fmt(L)} см нет ни одной точки, где неравенство выполняется`);
    if (r.cut) info.warn.push('Тело не помещается в область и обрезано её стенками: увеличьте область');
    body = r.mesh; info.N = r.N;
  } else {
    const r = graph(node.fn, env, spec.L, quality);
    if (!r.mesh.idx.length) throw new FormulaError('Функция нигде не определена в этой области');
    if (r.bad) info.warn.push(`В ${r.bad} точках f(x, y) не определена: там дырки`);
    if (r.clipped) info.warn.push('Слишком высокие значения срезаны');
    body = r.mesh;
  }
  const mm = measure(body);
  if (type !== 'graph' && mm.vol < 0) { flip(body); mm.vol = -mm.vol; }
  info.vol = type === 'graph' ? null : mm.vol;
  info.area = mm.area;

  // габариты формулы и сдвиг: центр по x, y, низ на столе
  const P = body.pos;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
  info.size = hi.map((v, k) => v - lo[k]);
  const ext = Math.max(...info.size);
  const scale = ext > 50 ? 40 / ext : 1;                  // больше полуметра — уменьшаем до 40 см
  info.scale = scale;
  const shift = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]];
  const toM = p => [(p[0] + shift[0]) * scale / 100, (p[1] + shift[1]) * scale / 100, (p[2] + shift[2]) * scale / 100];

  // оси через начало координат формулы (у тела вращения: ось вращения x вертикально и ось y вправо)
  const axesMesh = { x: new Mesh(), y: new Mesh(), z: new Mesh() }, labels = [];
  const margin = 0.12 * ext + 1, rr = 0.0014, head = 0.012;
  const axisDefs = type === 'rev'
    ? [['z', 'x', [0, 0, Math.min(lo[2], 0)], [0, 0, Math.max(hi[2], 0) + margin]],
      ['x', 'y', [0, 0, 0], [Math.max(hi[0], 0) + margin, 0, 0]]]
    : [['x', 'x', [Math.min(lo[0], 0) - margin, 0, 0], [Math.max(hi[0], 0) + margin, 0, 0]],
      ['y', 'y', [0, Math.min(lo[1], 0) - margin, 0], [0, Math.max(hi[1], 0) + margin, 0]],
      ['z', 'z', [0, 0, Math.min(lo[2], 0)], [0, 0, Math.max(hi[2], 0) + margin]]];      // ось z не уходит под стол
  const axisColor = type === 'rev' ? { z: 'x', x: 'y' } : { x: 'x', y: 'y', z: 'z' };
  for (const [dirKey, name, from, to] of axisDefs) {
    const A = toM(from), B = toM(to), d = B.map((v, i) => v - A[i]), l = Math.hypot(...d), u = d.map(v => v / l);
    const M = axesMesh[axisColor[dirKey]];
    tube(M, [A, B.map((v, i) => v - u[i] * head * 0.9)], rr);
    arrow(M, B, u, head, rr * 3.2);
    labels.push({ name, at: B.map((v, i) => v + u[i] * 0.018 + (dirKey === 'z' ? 0 : i === 2 ? 0.012 : 0)) });
  }
  const profile = new Mesh();
  for (const e of extra) if (e.kind === 'profile') tube(profile, e.pts.map(p => toM([p[0] + 0.15, p[1] - 0.15, p[2]])), 0.0016, 6);

  // табличка справа от сцены
  const sceneM = [];
  for (let i = 0; i < P.length; i += 3) sceneM.push(toM([P[i], P[i + 1], P[i + 2]]));
  for (const M of Object.values(axesMesh)) for (let i = 0; i < M.pos.length; i += 3) sceneM.push([M.pos[i], M.pos[i + 1], M.pos[i + 2]]);
  let xmax = -Infinity, ymin = Infinity;
  for (const q of sceneM) { if (q[0] > xmax) xmax = q[0]; if (q[1] < ymin) ymin = q[1]; }
  const pw = 0.24, ph = 0.12, el = 70 * Math.PI / 180;
  const plateC = [xmax + 0.04 + pw / 2, ymin + 0.01 + ph / 2 * Math.cos(el), 0.004 + ph / 2 * Math.sin(el)];
  const plateQ = card(plateC, pw, ph, 70);
  const at = await atlas(spec.title, spec.lines(info), labels.map(l => l.name));
  const vTop = PLATE[1] / at.H;
  const quads = [{ q: plateQ, uv: [0, 0, 1, vTop], mat: 'info' }];
  labels.forEach((l, i) => quads.push({ q: card(l.at, 0.026, 0.026, 90), uv: [i * TILE / at.W, vTop, (i + 1) * TILE / at.W, 1], mat: 'axestext' }));

  // сборка: формула (z вверх) → glTF (y вверх): (x, y, z) → (x, z, −y)
  const gl = arr => { const out = new Float32Array(arr.length); for (let i = 0; i < arr.length; i += 3) { out[i] = arr[i]; out[i + 1] = arr[i + 2]; out[i + 2] = -arr[i + 1]; } return out; };
  const bodyM = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) { const q = toM([P[i], P[i + 1], P[i + 2]]); bodyM.set(q, i); }
  const prim = (name, pos, idx, mat) => { const p = gl(pos), I = Uint32Array.from(idx); return { name, pos: p, nor: normals(p, I), idx: I, mat }; };
  const mats = [
    { name: 'body', color: [...hexLin(type === 'graph' ? '#2eb3c7' : '#2954ee'), 1], double: type === 'graph' },
    { name: 'profile', color: [...hexLin('#ff5a4e'), 1] },
    { name: 'axisx', color: [...hexLin(AXIS.x), 1] }, { name: 'axisy', color: [...hexLin(AXIS.y), 1] }, { name: 'axisz', color: [...hexLin(AXIS.z), 1] },
    { name: 'info', tex: true, rough: 0.9 }, { name: 'axestext', tex: true, rough: 0.9 },
  ];
  const prims = [
    prim('body', bodyM, body.idx, 0), prim('profile', Float32Array.from(profile.pos), profile.idx, 1),
    prim('axisx', Float32Array.from(axesMesh.x.pos), axesMesh.x.idx, 2), prim('axisy', Float32Array.from(axesMesh.y.pos), axesMesh.y.idx, 3),
    prim('axisz', Float32Array.from(axesMesh.z.pos), axesMesh.z.idx, 4),
  ];
  for (const name of ['info', 'axestext']) {
    const qs = quads.filter(q => q.mat === name), pos = [], uv = [], idx = [];
    qs.forEach(({ q, uv: [u0, v0, u1, v1] }, k) => {
      q.forEach(p => pos.push(...p));
      uv.push(u0, v1, u1, v1, u1, v0, u0, v0);
      idx.push(4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3);
    });
    // карточки смотрят на зрителя: нормаль (0, cos e, sin e) в glTF, e — наклон карточки
    const p = gl(pos), I = Uint32Array.from(idx), nor = new Float32Array(p.length);
    const e = name === 'info' ? el : Math.PI / 2;
    for (let i = 0; i < nor.length; i += 3) { nor[i + 1] = Math.cos(e); nor[i + 2] = Math.sin(e); }
    prims.push({ name, pos: p, nor, uv: Float32Array.from(uv), idx: I, mat: name === 'info' ? 5 : 6 });
  }
  const glb = writeGLB(prims, mats, at.png);

  // кадр для камеры (в метрах glTF)
  const sphere = pts => {
    const lo2 = [Infinity, Infinity, Infinity], hi2 = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let k = 0; k < 3; k++) { lo2[k] = Math.min(lo2[k], p[k]); hi2[k] = Math.max(hi2[k], p[k]); }
    const c = lo2.map((v, k) => (v + hi2[k]) / 2);
    let r = 0;
    for (const p of pts) r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
    return { target: [c[0], c[2], -c[1]].map(v => +v.toFixed(4)), radius: +r.toFixed(4) };
  };
  const sample = sceneM.filter((_, i) => i % Math.max(1, Math.floor(sceneM.length / 4000)) === 0);
  return { glb, info, view: sphere(sample), viewInfo: sphere(sample.concat(plateQ)), atlas: at.canvas };
}

const fmt = (x, d = 1) => Number.isFinite(x) ? x.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—';

// Гамма-функция (Ланцош) — для объёма суперэллипсоида.
function gamma(z) {
  const g = 7, C = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = C[0];
  for (let i = 1; i < g + 2; i++) x += C[i] / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

window.FORMULA_CORE = { FormulaError, compile, evalConst, freeNames, pretty, normalize, build, fmt, gamma, VARS, stripPrefix,
  kit: { Mesh, tube, arrow, normals, writeGLB, hexLin } };
})();

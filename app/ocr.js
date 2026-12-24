// Сканер без облака: строки читает маленькая модель PP-OCRv5 прямо в телефоне (app/ocr, 7,9 МБ), а формулу мы не верим
// ей на слово: сравниваем прочитанное со всеми формулами списка и берём ту, что лучше объясняет картинку.
// Дроби в два этажа читаем по частям. Не уверены — молчим: лучше ещё кадр, чем чужая фигура.
{
const TB = () => window.TEXTBOOK;

// ---------- модель (в отдельном потоке, ocr-worker.js) ----------
let worker = null, ready = null, dict = [], nid = 0;
const wait = new Map();
function call(msg, move = []) {
  return new Promise((ok, no) => { const id = ++nid; wait.set(id, [ok, no]); worker.postMessage({ id, ...msg }, move); });
}
function load() {
  return ready ||= (async () => {
    worker = new Worker('ocr-worker.js?v=1', { type: 'module' });
    worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); if (w) data.err ? w[1](new Error(data.err)) : w[0](data); };
    worker.onerror = e => { for (const [, no] of wait.values()) no(new Error(e.message || 'worker')); wait.clear(); };
    const r = await call({ op: 'load', base: new URL('ocr/', document.baseURI).href });
    const lines = r.dict.replace(/\r/g, '').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    dict = ['', ...lines, ' '];
  })().catch(e => { worker?.terminate(); worker = ready = null; throw e; });
}
// Строка (canvas) → вероятности знаков по кадрам, T×C.
async function rec(cv) {
  const H = 48, W = Math.min(2400, Math.max(48, Math.round(cv.width * H / cv.height)));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, W, H);
  const p = g.getImageData(0, 0, W, H).data, n = H * W, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = p[4 * i + 2 - k] / 127.5 - 1;
  return call({ op: 'rec', x, W, H }, [x.buffer]);
}
function gray(cv) {
  const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height), g = new Float32Array(cv.width * cv.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d.data[4 * i] + 0.587 * d.data[4 * i + 1] + 0.114 * d.data[4 * i + 2];
  return { w: cv.width, h: cv.height, g };
}

// ---------- выравнивание, строки ----------
// «Чернила»: темнее местного фона, шум сглажен. Работает и на тёмных тенях, и на зерне слабой камеры.
function ink(cv, inv = false) {
  const { w, h, g } = gray(cv), I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += inv ? 255 - g[y * w + x] : g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + r; } }
  const box = (x, y, rx, ry) => { const x0 = Math.max(0, x - rx), x1 = Math.min(w, x + rx + 1), y0 = Math.max(0, y - ry), y1 = Math.min(h, y + ry + 1); return (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); };
  const e = new Float32Array(w * h), R = Math.min(60, Math.max(10, Math.round(h * 0.4)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) e[y * w + x] = Math.max(0, box(x, y, R, R) - box(x, y, 1, 0) );
  return { w, h, e };
}
// Угол наклона строк: при верном угле ряды с текстом и пустые ряды различаются сильнее всего.
function skew(cv, inv = false, max = 0.06) {
  const { w, h, e } = ink(cv, inv), B = 12, cols = Math.ceil(w / B), s = new Float32Array(cols * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s[y * cols + (x / B | 0)] += e[y * w + x];
  let best = 0, bs = -1; const res = [];
  for (let k = -Math.round(max / 0.002); k <= Math.round(max / 0.002); k++) {
    const a = k * 0.002, p = new Float32Array(h), n = new Float32Array(h);
    for (let c = 0; c < cols; c++) { const d = ((c + 0.5) * B - w / 2) * a, d0 = Math.floor(d), f = d - d0; for (let y = 0; y < h; y++) { const y0 = y + d0; if (y0 >= 0 && y0 + 1 < h) { p[y] += s[y0 * cols + c] * (1 - f) + s[(y0 + 1) * cols + c] * f; n[y]++; } } }
    let q = 0, c2 = 0; for (let y = 1; y < h; y++) if (n[y] > cols * 0.6 && n[y - 1] > cols * 0.6) { const d = p[y] / n[y] - p[y - 1] / n[y - 1]; q += d * d; c2++; }
    const v = c2 > h * 0.4 ? q / c2 : 0; res.push(v); if (v > bs) { bs = v; best = a; }
  }
  const zero = res[Math.round(max / 0.002)];
  return bs > zero * 1.05 ? best : 0;
}
function level(cv, a, { padY = 0 } = {}) {
  if (Math.abs(a) < 0.001 && !padY) return cv;
  const extra = Math.ceil(Math.abs(a) * cv.width / 2) + padY, c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height + 2 * extra; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  const d = gray(cv).g.sort(), m = Math.round(d[d.length >> 1]); g.fillStyle = `rgb(${m},${m},${m})`; g.fillRect(0, 0, c.width, c.height);
  g.setTransform(1, -a, 0, 1, 0, a * cv.width / 2 + extra); g.drawImage(cv, 0, 0); return c;
}
// Строки ровной полосы: пики профиля чернил.
function rows(cv, inv = false) {
  const { w, h, e } = ink(cv, inv), p = new Float32Array(h);
  // Короткая строка («A₁C и BD.») занимает малую часть ширины: берём и самый тёмный кусок ряда, а не только среднее.
  const K = w > h * 2.5 ? 5 : 1; for (let y = 0; y < h; y++) { let all = 0, top = 0; for (let k = 0; k < K; k++) { let s = 0; const a = Math.floor(w * k / K), b = Math.floor(w * (k + 1) / K); for (let x = a; x < b; x++) s += e[y * w + x]; all += s; top = Math.max(top, s / (b - a)); } p[y] = Math.max(all / w, top * 0.6); }
  const sm = p.map((_, y) => ((p[y - 1] ?? p[y]) + 2 * p[y] + (p[y + 1] ?? p[y])) / 4), hi = Math.max(...sm), sorted = [...sm].sort((a, b) => a - b), lo = sorted[Math.floor(h * 0.1)], th = lo + (hi - lo) * 0.22, out = [];
  let st = -1;
  for (let y = 0; y <= h; y++) { const on = y < h && sm[y] > th; if (on && st < 0) st = y; if (!on && st >= 0) { if (y - st >= 6) out.push({ y0: st, y1: y }); st = -1; } }
  return out;
}

// ---------- дроби ----------
// Дроби в два этажа: находим дробную черту, верх и низ читаем отдельно и склеиваем в «верх/низ».
// цвет бумаги рядом с вырезаемым куском — им закрашиваем поля
function paper(cv, x0, y0, x1, y1) {
  const x = Math.max(0, Math.min(cv.width - 1, x0)), y = Math.max(0, Math.min(cv.height - 1, y0)), w = Math.max(1, Math.min(cv.width, x1) - x), h = Math.max(1, Math.min(cv.height, y1) - y);
  const p = cv.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h).data, g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * p[4 * i] + 0.587 * p[4 * i + 1] + 0.114 * p[4 * i + 2];
  g.sort(); return g[Math.floor(g.length * 0.75)];
}
function crop(cv, x0, y0, x1, y1, pad = 0) {
  x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
  const c = document.createElement('canvas'); c.width = Math.max(4, x1 - x0 + 2 * pad); c.height = Math.max(4, y1 - y0); const g = c.getContext('2d');
  const m = paper(cv, x0, y0, x1, y1); g.fillStyle = `rgb(${m},${m},${m})`; g.fillRect(0, 0, c.width, c.height);
  const sx = Math.max(0, x0), sy = Math.max(0, y0), ex = Math.min(cv.width, x1), ey = Math.min(cv.height, y1); if (ex > sx && ey > sy) g.drawImage(cv, sx, sy, ex - sx, ey - sy, sx - x0 + pad, sy - y0, ex - sx, ey - sy); return c;
}
function analyse(cv, inv = false) {
  const { w, h, e } = ink(cv, inv), s = e.slice().sort(), top = s[Math.floor(s.length * 0.985)] || 1, on = new Uint8Array(w * h);
  for (let i = 0; i < e.length; i++) on[i] = e[i] > top * 0.42 ? 1 : 0;
  // связные пятна → высота букв
  const lab = new Int32Array(w * h), comps = []; for (let i = 0; i < on.length; i++) if (on[i] && !lab[i]) { const st = [i], c = { x0: w, x1: 0, y0: h, y1: 0, n: 0 }; lab[i] = comps.length + 1; while (st.length) { const k = st.pop(), x = k % w, y = k / w | 0; c.n++; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && on[Y * w + X] && !lab[Y * w + X]) { lab[Y * w + X] = comps.length + 1; st.push(Y * w + X); } } } comps.push(c); }
  const big = comps.filter(c => c.n >= 6 && c.y1 - c.y0 >= 3), hs = big.filter(c => (c.y1 - c.y0) * 2 > c.x1 - c.x0 && c.y1 - c.y0 >= 5).map(c => c.y1 - c.y0 + 1).sort((a, b) => a - b), em = (hs[Math.floor((hs.length - 1) * 0.55)] || h * 0.5) / 0.6;
  for (let i = big.length - 1; i >= 0; i--) if ((big[i].x1 - big[i].x0 > em * 5 && big[i].y1 - big[i].y0 < em * 0.4) || (big[i].y1 - big[i].y0 > em * 4 && big[i].x1 - big[i].x0 < em * 0.4)) big.splice(i, 1);      // линии таблиц
  return { w, h, e, top, on, comps, big, em, y0: Math.min(h, ...big.map(c => c.y0)), y1: Math.max(0, ...big.map(c => c.y1)), x0: Math.min(w, ...big.map(c => c.x0)), x1: Math.max(0, ...big.map(c => c.x1)) };
}
// Горизонтальные черты, у которых и сверху, и снизу есть знаки. Черту ищем как «хребет»: в среднем по отрезку она темнее рядов над и под ней —
// так она видна и на размытом кадре, где слилась с цифрами.
function bars(A) {
  const { w, h, e, top, em } = A, Lw = Math.max(3, Math.round(em * 0.3)), g = Math.max(2, Math.round(em * 0.13)), H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w + (Lw >> 1); x++) { if (x < w) s += e[y * w + x]; if (x - Lw >= 0) s -= e[y * w + x - Lw]; const c = x - (Lw >> 1); if (c >= 0 && c < w) H[y * w + c] = s / Lw; } }
  const cand = [], at = (y, x) => (y < 0 || y >= h ? 0 : H[y * w + x]);
  for (let y = Math.round(em * 0.45); y < h - em * 0.35; y++) { let st = -1, sum = 0, miss = 0; for (let x = 0; x <= w; x++) {
    const v = x < w ? at(y, x) : 0, r = v - Math.max(at(y - g, x), at(y + g, x)), hit = x < w && v > top * 0.3 && r > v * 0.22;
    if (hit) { if (st < 0) { st = x; sum = 0; } sum += r; miss = 0; } else if (st >= 0 && (++miss > em * 0.08 || x === w)) { cand.push({ y, x0: st, x1: x - miss, sum }); st = -1; miss = 0; } } }
  const lo = top * 0.28, tall = (x0, x1, y0, y1) => { let a = h, b = -1, cols = 0; y0 = Math.max(0, y0); y1 = Math.min(h - 1, y1); for (let y = y0; y <= y1; y++) { let m = 0; for (let x = x0; x <= x1; x++) m = Math.max(m, e[y * w + x]); if (m > lo) { a = Math.min(a, y); b = Math.max(b, y); } } for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (e[y * w + x] > lo) { cols++; break; } return { H: b - a + 1, cols: cols / (x1 - x0 + 1), a, b }; };
  const good = [];
  for (const r of cand) {
    let pk = 0; for (let x = r.x0; x <= r.x1; x++) pk += Math.max(e[r.y * w + x], r.y ? e[(r.y - 1) * w + x] : 0, r.y + 1 < h ? e[(r.y + 1) * w + x] : 0); pk /= r.x1 - r.x0 + 1;
    const row = x => Math.max(e[r.y * w + x], r.y ? e[(r.y - 1) * w + x] : 0, r.y + 1 < h ? e[(r.y + 1) * w + x] : 0);
    let x0 = r.x0, x1 = r.x1; while (x0 > 0 && row(x0 - 1) > pk * 0.5 && r.x0 - x0 < em * 0.5) x0--; while (x1 < w - 1 && row(x1 + 1) > pk * 0.5 && x1 - r.x1 < em * 0.5) x1++;
    const L = x1 - x0 + 1; if (L < em * 0.44 || L > em * 7) continue;
    if ((x0 > 0 && row(x0 - 1) > pk * 0.5) || (x1 < w - 1 && row(x1 + 1) > pk * 0.5)) continue;      // черта тянется дальше — это линия таблицы
    const up = tall(x0, x1, r.y - Math.round(em * 1.2), r.y - g), dn = tall(x0, x1, r.y + g, r.y + Math.round(em * 1.1));
    if (up.H < em * 0.47 || dn.H < em * 0.47 || up.cols < 0.28 || dn.cols < 0.28) continue;
    if (r.y - up.b > em * 0.7 || dn.a - r.y > em * 0.7) continue;      // тире в тексте: соседние строки от него далеко
    // сбоку от числителя и знаменателя пусто; если буквы идут и слева, и справа — это соседняя строка текста, а не дробь
    const side = (ya, yb, xa, xb) => { let n = 0, c = 0; for (let x = Math.max(0, Math.round(xa)); x < Math.min(w, xb); x++) { n++; for (let y = Math.max(0, Math.round(ya)); y <= Math.min(h - 1, yb); y++) if (e[y * w + x] > lo) { c++; break; } } return n ? c / n : 0; };
    const crowd = (ya, yb) => side(ya, yb, x0 - em * 0.9, x0 - em * 0.15) > 0.35 && side(ya, yb, x1 + em * 0.15, x1 + em * 0.9) > 0.35;
    if (crowd(up.a, up.a + up.H * 0.45) || crowd(dn.b - dn.H * 0.45, dn.b)) continue;
    good.push({ y: r.y, x0, x1, L, up, dn, sum: r.sum });
  }
  good.sort((a, b) => b.sum - a.sum); const keep = []; for (const r of good) if (!keep.some(k => Math.min(k.x1, r.x1) - Math.max(k.x0, r.x0) > -em * 0.1)) keep.push(r);
  return keep.sort((a, b) => a.x0 - b.x0);
}
function join(parts) {
  const C = parts.find(p => p.p).C, T = parts.reduce((a, p) => a + (p.p ? p.T : 3), 0), p = new Float32Array(T * C), slash = dict.indexOf('/'); let t = 0;
  for (const q of parts) { if (q.p) { p.set(q.p.subarray ? q.p.subarray(0, q.T * C) : q.p, t * C); t += q.T; } else { p[t * C] = 1; p[(t + 1) * C + slash] = 1; p[(t + 2) * C] = 1; t += 3; } }
  return { p, T, C };
}
async function read2d(cv, A = analyse(cv)) {
  const B = bars(A), { em } = A; if (!B.length) return { bars: [], em, r: null };
  const parts = []; let x = Math.max(0, A.x0 - em * 0.25); const m = em * 0.06;
  const piece = async (x0, y0, x1, y1) => { const c = crop(cv, x0, y0, x1, y1, Math.round(em * 0.2)); parts.push(await rec(c)); };
  for (const b of B) {
    if (b.x0 - x > em * 0.22) await piece(x, b.y - em * 0.85, b.x0 - m, b.y + em * 0.62);
    await piece(b.x0 - m, Math.max(0, b.up.a - em * 0.14), b.x1 + m, b.y - em * 0.05); parts.push({}); await piece(b.x0 - m, b.y + em * 0.06, b.x1 + m, Math.min(cv.height, b.dn.b + em * 0.16)); x = b.x1 + m;
  }
  if (A.x1 - x > em * 0.2) { const b = B[B.length - 1]; await piece(x, b.y - em * 0.85, Math.min(cv.width, A.x1 + em * 0.25), b.y + em * 0.62); }
  return { bars: B, em, r: join(parts) };
}

// строка без лишних полей: текст занимает почти всю высоту — модель читает его крупнее
function tight(cv, A, pad) { return A.big.length ? crop(cv, A.x0 - A.em * 0.25, A.y0 - A.em * pad, A.x1 + A.em * 0.25, A.y1 + A.em * pad) : cv; }
// Высокий знак между «=» и следующей буквой, который модель пропустила: значок «⅓» (в её алфавите его нет). Ширина в долях кегля, 0 — ничего нет.
function skipped(cv, A, r, pad) {
  const seq = []; let last = -1; for (let t = 0; t < r.T; t++) { let b = 0, m = -1; for (let k = 0; k < r.C; k++) { const v = r.p[t * r.C + k]; if (v > m) { m = v; b = k; } } if (b && b !== last) seq.push([dict[b], t]); last = b; }
  const q = seq.findIndex(([c]) => c === '='), nx = q >= 0 && seq.slice(q + 1).find(([c]) => /[a-zа-яπ0-9]/i.test(c)); if (!nx) return 0;
  const X0 = A.x0 - A.em * 0.25, W = A.x1 - A.x0 + A.em * 0.5, at = t => X0 + (t + 0.5) / r.T * W, { w, h, e, top, em } = A;
  let a = Math.round(at(seq[q][1]) + em * 0.38), b = Math.round(at(nx[1]) - em * 0.12); let runs = [], st = -1;
  for (let x = a; x <= b + 1; x++) { let y0 = h, y1 = -1; if (x <= b && x >= 0 && x < w) for (let y = 0; y < h; y++) if (e[y * w + x] > top * 0.3) { y0 = Math.min(y0, y); y1 = y; } const on = y1 >= 0; if (on) { if (st < 0) { st = x; runs.push([x, x, y0, y1]); } const z = runs[runs.length - 1]; z[1] = x; z[2] = Math.min(z[2], y0); z[3] = Math.max(z[3], y1); } else st = -1; }
  const tall = runs.filter(z => z[3] - z[2] > em * 0.45); return tall.length ? { w: (tall[tall.length - 1][1] - tall[0][0] + 1) / em, h: (Math.max(...tall.map(z => z[3])) - Math.min(...tall.map(z => z[2]))) / em } : 0;
}
const THIRD = { 'V = a²h': 'V = ⅓·a²h', 'V = πr²h': 'V = ⅓·πr²h', 'V = Sосн·h': 'V = ⅓·Sосн·h' };
async function read(cv, rhs = false) {
  const A = analyse(cv), one = [await rec(tight(cv, A, 0.12)), await rec(tight(cv, A, 0.32))]; let m = match(one, rhs ? RHS : LIST); const y = await read2d(cv, A);
  const base = { one, em: A.em, bars: y.bars.length, two: false };
  if (y.r) { const m2 = match([y.r], rhs ? RHS : LIST); if (m2.loss <= m.loss + 0.5) return done({ ...m2, ...base, r2: y.r, two: true }); if (m.loss > 0.25 && m.margin < 6) base.unsure = true; }
  if (THIRD[m.name] || THIRD[m.second]) { const g = skipped(cv, A, one[0]); if (g && g.w > 0.6) { const name = THIRD[m.name] ? m.name : m.second, t = LIST.find(l => l[1] === THIRD[name]); return done({ ...m, ...base, key: t[0], name: t[1], third: g.w, thirdH: g.h, unsure: base.unsure || g.h > 1.35 }); } }
  return done({ ...m, ...base });
}
// Показываем фигуру, только если формула хорошо объясняет картинку и заметно лучше формул других тел.
const done = m => ({ ...m, sure: !m.unsure && m.loss < 0.9 && (m.third ? true : m.margin > 1.0) });
// Складываем несколько кадров видео: сдвигаем каждый до совпадения с первым, среднее убирает зерно.
function stack(cvs) {
  const G = cvs.map(gray), { w, h } = G[0], sum = new Float32Array(w * h), n = new Float32Array(w * h), inks = cvs.map(c => ink(c).e);
  const prof = (e, ax) => { const p = new Float32Array(ax ? w : h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[ax ? x : y] += e[y * w + x]; return p; };
  const P = inks.map(e => [prof(e, 1), prof(e, 0)]);
  const shift = (a, b, R) => { let bs = -1e18, bd = 0; for (let d = -R; d <= R; d++) { let s = 0, c = 0; for (let i = 0; i < a.length; i++) if (i + d >= 0 && i + d < b.length) { s -= (a[i] - b[i + d]) ** 2; c++; } s /= c; if (s > bs) { bs = s; bd = d; } } return bd; };
  G.forEach((g, k) => { let dx = k ? shift(P[0][0], P[k][0], 14) : 0, dy = k ? shift(P[0][1], P[k][1], 10) : 0;
    if (k) { let best = 1e18, bx = dx, by = dy; for (let ey = dy - 1; ey <= dy + 1; ey++) for (let ex = dx - 1; ex <= dx + 1; ex++) { let s = 0, c = 0; for (let y = 12; y < h - 12; y += 1) for (let x = 16; x < w - 16; x += 2) { const Y = y + ey, X = x + ex; if (Y >= 0 && Y < h && X >= 0 && X < w) { s += (inks[0][y * w + x] - inks[k][Y * w + X]) ** 2; c++; } } s /= c; if (s < best) { best = s; bx = ex; by = ey; } } dx = bx; dy = by; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const Y = y + dy, X = x + dx; if (Y >= 0 && Y < h && X >= 0 && X < w) { sum[y * w + x] += g.g[Y * w + X]; n[y * w + x]++; } } });
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), d = x.createImageData(w, h); for (let i = 0; i < sum.length; i++) { d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = sum[i] / n[i]; d.data[4 * i + 3] = 255; } x.putImageData(d, 0, 0); return c;
}

// ---------- список формул ----------
// Сравнение прочитанной строки со всеми формулами списка: для каждой считаем, насколько хорошо она объясняет
// картинку (CTC-выравнивание по вероятностям модели), и берём лучшую. Знаки, которые на размытом кадре
// неотличимы, объединены в классы; степень может совсем пропасть — со штрафом.
const CLS = {
  V: 'VvУ', S: 'S$Ss5§Ѕ', d: 'd', l: 'l1I|iІ!', a: 'aаàáâä@', b: 'bЬьб6', c: 'cсС', h: 'hһнhn', r: 'rгг', R: 'RЯ', x: 'xхХ', y: 'yуУ', z: 'z2', k: 'kк', P: 'PРр', m: 'mм', H: 'HНн',
  'π': 'πпnтmлtг', '√': '√Vv/\\✓', '²': "²2'^°*\"³’`˝?ª", '³': "³3'^°*\"²’`˝?ª", '=': '=', '+': '+t†', '(': '([{', ')': ')]}', '/': '/|\\1l', '⅓': '⅓½%X⅔¼/3', '½': '½⅓%¼/', '−': '-−–—',
  'о': 'оocОO0', 'с': 'сcСC', 'н': 'нhHНn', 'б': 'б6Б', 'к': 'кkK', 'п': 'пnπ', 'л': 'л', 'и': 'иu', 'ц': 'ц',
};
for (const d of '0123456789') CLS[d] ??= d;
CLS['1'] = '1lI|'; CLS['2'] = '2Zz'; CLS['3'] = '3зЗ'; CLS['6'] = '6б'; CLS['4'] = '4'; CLS['0'] = '0оo';
const SEP = " ·.,-•∙⋅:;_'`";                       // пробелы и знаки умножения не несут смысла — считаем пропуском
const OPT = { '²': 1.6, '³': 1.6, '(': 2.2, ')': 2.0, '√': 2.6 };  // штраф за пропавший знак
let idx = null;
function index() { if (idx) return idx; const at = new Map(); dict.forEach((ch, i) => { if (!at.has(ch)) at.set(ch, i); }); idx = { at, sep: [...SEP].map(ch => at.get(ch)).filter(i => i > 0), cls: {} }; return idx; }
function resetIndex() { idx = null; }
const classOf = ch => { const I = index(); return I.cls[ch] ??= [...new Set([...(CLS[ch] || ch)].map((c, k) => [I.at.get(c), k === 0 || c === ch ? 1 : 0.8]).filter(([i]) => i > 0).map(([i, w]) => i + ':' + w))].map(s => s.split(':').map(Number)); };
// логарифмы вероятностей классов по кадрам — считаем один раз на картинку
function lattice(r) {
  const I = index(), blank = new Float64Array(r.T), best = new Float64Array(r.T), memo = new Map();
  for (let t = 0; t < r.T; t++) { let b = r.p[t * r.C]; for (const i of I.sep) b += r.p[t * r.C + i]; blank[t] = Math.log(b + 1e-4); let m = 0; for (let k = 0; k < r.C; k++) m = Math.max(m, r.p[t * r.C + k]); best[t] = Math.log(Math.max(m, b) + 1e-4); }
  const get = ch => { let v = memo.get(ch); if (!v) { v = new Float64Array(r.T); const cl = classOf(ch); for (let t = 0; t < r.T; t++) { let s = 0; for (const [i, w] of cl) s += w * r.p[t * r.C + i]; v[t] = Math.log(Math.min(1, s) + 1e-4); } memo.set(ch, v); } return v; };
  return { T: r.T, blank, get, best: best.reduce((a, b) => a + b, 0) };
}
// Витерби по цепочке blank, c1, blank, c2 … ; необязательный знак можно пропустить со штрафом
function align(L, str) {
  const s = [...str.replace(/[\s·]/g, '')], N = s.length, S = 2 * N + 1, E = s.map(L.get), NEG = -1e9;
  let a = new Float64Array(S).fill(NEG), b = new Float64Array(S);
  const start = v => { v[0] = L.blank[0]; let pen = 0; for (let i = 0; i < N; i++) { v[2 * i + 1] = E[i][0] - pen; if (OPT[s[i]] == null) break; pen += OPT[s[i]]; } };
  start(a);
  for (let t = 1; t < L.T; t++) {
    b.fill(NEG);
    for (let j = 0; j < S; j++) {
      let m = a[j]; if (j > 0) m = Math.max(m, a[j - 1]);
      if (j & 1) {
        const i = (j - 1) / 2;
        if (i > 0 && s[i] !== s[i - 1]) m = Math.max(m, a[j - 2]);
        let pen = 0; for (let k = i - 1; k >= 0 && OPT[s[k]] != null; k--) { pen += OPT[s[k]]; m = Math.max(m, a[2 * k] - pen); if (k > 0) m = Math.max(m, a[2 * k - 1] - pen); }
      }
      b[j] = m + (j & 1 ? E[(j - 1) / 2][t] : L.blank[t]);
    }
    [a, b] = [b, a];
  }
  let end = Math.max(a[S - 1], N ? a[S - 2] : NEG), pen = 0;
  for (let k = N - 1; k >= 0 && OPT[s[k]] != null; k--) { pen += OPT[s[k]]; end = Math.max(end, a[2 * k] - pen, k > 0 ? a[2 * k - 1] - pen : NEG); }
  return end;
}
// [ключ, как показать, варианты записи…]
const LIST = [
  ['cube', 'V = a³'], ['cube', 'S = 6a²'], ['cube', 'd = a√3'],
  ['box', 'V = abc'], ['box', 'S = 2(ab + bc + ac)', 'S=2(ab+ac+bc)'], ['box', 'd = √(a² + b² + c²)', 'd²=a²+b²+c²'],
  ['prism', 'V = Sосн·h', 'V=Sh'], ['prism', 'Sбок = Pосн·h', 'Sбок=Ph'], ['prism', 'S = Sбок + 2Sосн', 'S=2Sосн+Sбок'],
  ['prism4', 'V = a²h'], ['prism4', 'S = 2a² + 4ah'],
  ['prism3', 'V = √3/4·a²h', 'V=(√3/4)a²h', 'V=a²h√3/4', 'V=a²√3/4h'], ['prism3', 'S = √3/2·a² + 3ah', 'S=(√3/2)a²+3ah', 'S=a²√3/2+3ah'], ['prism3', 'Sбок = 3ah'],
  ['pyramid', 'V = ⅓·a²h', 'V=1/3a²h', 'V=a²h/3'], ['pyramid', 'V = ⅓·Sосн·h', 'V=1/3Sоснh', 'V=⅓Sh', 'V=1/3Sh'], ['pyramid', 'l = √(h² + (a/2)²)', 'l=√(h²+a²/4)'], ['pyramid', 'S = a² + 2al'], ['pyramid', 'Sбок = 2al'],
  ['pyr3', 'V = √3/12·a²h', 'V=(√3/12)a²h', 'V=a²h√3/12'],
  ['tetra', 'V = a³√2/12', 'V=√2/12a³', 'V=(√2/12)a³'], ['tetra', 'S = a²√3', 'S=√3a²'], ['tetra', 'h = a√6/3'],
  ['octa', 'V = a³√2/3', 'V=√2/3a³', 'V=(√2/3)a³'], ['octa', 'S = 2√3·a²', 'S=2a²√3'],
  ['dodeca', 'V = (15 + 7√5)/4·a³'], ['icosa', 'S = 5√3·a²', 'S=5a²√3'], ['icosa', 'V = 5(3 + √5)/12·a³'],
  ['cylinder', 'V = πr²h', 'V=πR²h', 'V=πR²H'], ['cylinder', 'Sбок = 2πrh', 'S=2πrh', 'Sбок=2πRh'], ['cylinder', 'S = 2πr(r + h)', 'S=2πR(R+h)', 'S=2πr²+2πrh'],
  ['cone', 'V = ⅓·πr²h', 'V=1/3πr²h', 'V=πr²h/3', 'V=1/3πR²h', 'V=⅓πR²h'], ['cone', 'l = √(r² + h²)', 'l=√(h²+r²)', 'l=√(R²+h²)'], ['cone', 'Sбок = πrl', 'S=πrl', 'Sбок=πRl'], ['cone', 'S = πr(r + l)', 'S=πr(l+r)', 'S=πR(R+l)', 'S=πr²+πrl'],
  ['frustum', 'V = ⅓·πh(R² + Rr + r²)', 'V=1/3πh(R²+Rr+r²)', 'V=πh/3(R²+Rr+r²)', 'V=⅓πh(R²+r²+Rr)', 'V=1/3πh(R²+r²+Rr)'], ['frustum', 'Sбок = π(R + r)l', 'Sбок=πl(R+r)'],
  ['sphere', 'V = 4/3·πR³', 'V=4/3πr³', 'V=4πR³/3'], ['sphere', 'S = 4πR²', 'S=4πr²'], ['sphere', 'x² + y² + z² = R²'],
  ['torus', 'V = 2π²Rr²'], ['torus', 'S = 4π²Rr'], ['ellipsoid', 'V = 4/3·πabc'], ['ellipsoid', 'x²/a² + y²/b² + z²/c² = 1'],
  // не тела: нужны, чтобы плоская формула не притянулась к ближайшему телу
  ...['S = πr²', 'S=πR²', 'C = 2πr', 'C=2πR', 'c² = a² + b²', 'a²=b²+c²', 'S = ½·a·h', 'S=1/2ah', 'S = ab', 'S = ah', 'S = a²', 'P = 2(a + b)', 'P = 4a', 'P=a+b+c', 'y = kx + b', 'y = x²', 'S = ½·d₁·d₂', 'S=(a+b)/2h', 'S=1/2(a+b)h', 'S=½absinγ', 'a²+b²=c²', 'S=√3/4a²', 'S=a²√3/4', 'h=a√3/2', 'd=a√2', 'V=S/t', 'S=vt', 'F=ma', 'D=b²-4ac', 'sin²x+cos²x=1', 'x=1', 'x²+y²=R²'].map(f => [null, f]),
];
// Формулы с карточек самого приложения (в них a — половина ребра).
LIST.push(['cube', 'V = (2a)³ = 8a³', 'V=8a³', 'V=(2a)³'], ['cube', 'S = 6·(2a)² = 24a²', 'S=24a²'], ['pyramid', 'S = a² + 2a·√(h² + a²/4)'], ['pyr3', 'S = √3/4·a² + 3/2·a·√(h² + a²/12)'],
  ['octa', 'V = 4/3·a³'], ['octa', 'S = 4√3·a²'], ['dodeca', 'S = 3√(25 + 10√5)·a²'], ['torus', '(√(x² + y²) − R)² + z² ≤ r²'], ['tetra', 'V = a³/(6√2)'],
  ['prism', 'V = S·h', 'V=SH'], ['prism4', 'V = a²·H'], ['cylinder', 'V = π·R²·H', 'V=πR²h'], ['cone', 'V = ⅓·π·R²·H', 'V=1/3πR²H'], ['cylinder', 'V = πd²/4·h', 'V=πd²h/4'], ['sphere', 'V = πd³/6', 'V=1/6πd³'], ['sphere', 'S = πd²']);
// То же без левой части: «V = S·h = πr²h» — вторая половина равенства.
const RHS = LIST.map(([k, ...f]) => Object.assign([k, ...f.map(x => x.slice(x.indexOf('='))).filter(x => x.length > 2)], { show: f[0] })).filter(l => l.length > 1 && l[1].length > 3 && !/^=\s*(ah|ab|vt|x²)$/.test(l[1]));
function match(rs, list = LIST) {   // rs — одно или несколько чтений одной строки: их оценки складываются
  const Ls = (Array.isArray(rs) ? rs : [rs]).map(lattice), K = Ls.length, best = Ls.reduce((a, L) => a + L.best, 0) / K, out = [];
  for (const l of list) { const [key, name, ...alt] = l; let b = -1e9; for (const f of [name, ...alt]) b = Math.max(b, Ls.reduce((a, L) => a + align(L, f), 0) / K); out.push({ key, name: l.show || name, s: b }); }
  out.sort((a, b) => b.s - a.s);
  const top = out[0], other = out.find(o => o.key !== top.key), n = [...top.name.replace(/[\s·]/g, '')].length;
  return { ...top, loss: (best - top.s) / n, margin: top.s - other.s, second: other.name, top3: out.slice(0, 3).map(o => `${o.name} ${(best - o.s).toFixed(1)}`) };
}

// ---------- строка: знаки, слова, исправления ----------
function chars(r) {
  const seq = []; let last = -1;
  for (let t = 0; t < r.T; t++) {
    let b = 0, m = -1; for (let k = 0; k < r.C; k++) { const v = r.p[t * r.C + k]; if (v > m) { m = v; b = k; } }
    if (b && b !== last) seq.push({ c: dict[b], t, m }); else if (b && m > seq[seq.length - 1].m) Object.assign(seq[seq.length - 1], { t, m });
    last = b;
  }
  // Цифра перед «см», прочитанная буквой («8 см» → «в см»): спрашиваем модель, на какую цифру это похоже больше всего.
  // Ни одна явно не лучше — ставим «?», и число не попадёт в задачу. То же с цифрой, в которой модель не уверена.
  // «S» и «C» в названиях вершин: перепутать их — решить чужую задачу. Нет уверенности — «?».
  const at = s => [...s].map(q => dict.indexOf(q)).filter(k => k > 0), SS = at('SЅs$'), CC = at('CСcс'), sum = (t, ks) => { let q = 0; for (let i = Math.max(0, t - 1); i <= Math.min(r.T - 1, t + 1); i++) q = Math.max(q, ks.reduce((a, k) => a + r.p[i * r.C + k], 0)); return q; };
  seq.forEach((s, i) => { if (/[SЅCС]/.test(s.c) && /[A-ZА-Я]/.test((seq[i + 1]?.c || '') + (seq[i - 1]?.c || ''))) { const a = sum(s.t, SS), b = sum(s.t, CC); if (Math.min(a, b) > 0.35 * Math.max(a, b)) s.c = '?'; } });
  const digits = [...'0123456789'].map(d => dict.indexOf(d));
  seq.forEach((s, i) => {
    let j = i + 1; while (seq[j]?.c === ' ') j++;
    const unit = /^[смд]$/i.test(seq[j]?.c || '') && /^[мm]$/i.test(seq[j + 1]?.c || ''), prev = seq[i - 1]?.c || ' ';
    // «10 см» → «1 см»: ноль модель заметила, но не написала. Лучше без числа, чем с чужим.
    if (unit && /\d/.test(s.c)) { let lost = 0; for (let t = s.t + 2; t < seq[j].t - 1; t++) lost = Math.max(lost, digits.reduce((a, k) => a + r.p[t * r.C + k], 0)); if (lost > 0.04) { s.c = '?'; return; } }
    if (!unit || !(/[вбзо]/i.test(s.c) && !/[а-яё0-9]/i.test(prev) || /\d/.test(s.c) && s.m < 0.5)) return;
    const v = digits.map((k, d) => { let q = 0; for (let t = Math.max(0, s.t - 1); t <= Math.min(r.T - 1, s.t + 1); t++) q = Math.max(q, r.p[t * r.C + k]); return [q, d]; }).sort((a, b) => b[0] - a[0]);
    s.c = v[0][0] > 3 * v[1][0] && v[0][0] > 0.002 ? String(v[0][1]) : '?';
  });
  return seq;
}
// Слова задач, которые должны прочитаться точно: одну-две перепутанные буквы исправляем («тетраздра» → «тетраэдра»).
const VOCAB = new Set(('прямоугольный прямоугольного прямоугольном параллелепипед параллелепипеда параллелепипеде правильный правильная правильной правильного правильную треугольная треугольной треугольную '
  + 'четырехугольная четырехугольной четырехугольную усеченный усеченного усеченном призма призмы призме призму призмой пирамида пирамиды пирамиде пирамиду пирамидой конус конуса конусе конусом цилиндр цилиндра цилиндре цилиндром '
  + 'тетраэдр тетраэдра октаэдр октаэдра додекаэдр додекаэдра икосаэдр икосаэдра эллипсоид эллипсоида параболоид параболоида гиперболоид гиперболоида сфера сферы '
  + 'задача задачи задачу задаче задачам параллелепипеды призмах пирамидах конусы цилиндры сторона стороны стороной основание основания оснований основанием высота высоты высотой высоту радиус радиуса радиусы радиусом диаметр диаметра диаметром образующая образующей образующую измерения апофема апофему апофемы '
  + 'равна равны равно равен найдите вычислите площадь поверхности поверхность полной боковой объем объема диагональ диагонали').split(' '));
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 99;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; }
  return p[b.length];
}
function fix(text) {
  text = text.replace(/([а-яё]{3})(\d)/gi, '$1 $2').replace(/([.,;:])(?=[а-яё]{2})/gi, '$1 ').replace(/(\d\s*)с[ккн](?![а-яё])/gi, '$1см');
  return text.replace(/[а-яё]{5,}/gi, w => {
    const s = w.toLowerCase().replace(/ё/g, 'е');
    if (VOCAB.has(s)) return w;
    const max = s.length >= 13 ? 3 : s.length >= 9 ? 2 : 1;
    let best = 99, to = '', tie = false;
    for (const v of VOCAB) { const d = near(s, v, max); if (d < best) { best = d; to = v; tie = false; } else if (d === best && v.slice(0, 5) !== to.slice(0, 5)) tie = true; }
    return best <= max && !tie ? to : w;
  });
}

// Нижний индекс: «A₁» модель читает как «А», «А,» или «A1». Прописные буквы ниже строки не опускаются, а индекс — да,
// и он выше запятой. Ищем такие знаки по чернилам и ставим «₁» после буквы; непонятно, индекс или запятая, — «?».
const VERT = /[A-FSKMNАВСЕДКМ]/;
function subs(c, seq, T) {
  if (!seq.some((s, i) => VERT.test(s.c) && VERT.test(seq[i + 1]?.c || seq[i - 1]?.c || ''))) return seq;
  const A = analyse(c), hs = A.big.map(q => q.y1 - q.y0 + 1).sort((a, b) => a - b); if (hs.length < 6) return seq;
  const xh = hs[Math.floor(hs.length * 0.45)], on = A.big.filter(q => q.y1 - q.y0 + 1 > xh * 0.8).map(q => q.y1).sort((a, b) => a - b), base = on[Math.floor(on.length * 0.45)], cap = xh * 1.42, { w, h, e, top } = A, dark = (x, y) => y >= 0 && y < h && e[Math.round(y) * w + x] > top * 0.3;
  const runs = []; let cur = null;
  for (let x = 0; x < w; x++) {
    let y = -1; for (let q = Math.round(base + cap * 0.1); q <= base + cap * 0.3; q++) if (dark(x, q)) { y = q; break; }
    if (y < 0) { cur = null; continue; } let a = y, b = y; while (dark(x, a - 1) || dark(x, a - 2)) a--; while (dark(x, b + 1)) b++;
    if (!cur) runs.push(cur = { x0: x, x1: x, a, b }); else { cur.x1 = x; cur.a = Math.min(cur.a, a); cur.b = Math.max(cur.b, b); }
  }
  const out = seq.map(s => ({ ...s })), X = s => (s.t + 0.5) / T * w, ins = [];
  for (const r of runs) {
    const H = (r.b - r.a + 1) / cap, W = (r.x1 - r.x0 + 1) / cap, xm = (r.x0 + r.x1) / 2; if (H > 0.95 || W > 0.5) continue;
    let i = -1; out.forEach((s, k) => { if (VERT.test(s.c) && X(s) < xm - cap * 0.12 && xm - X(s) < cap * 1.15) i = k; }); if (i < 0) continue;
    if (H >= 0.42) ins.push([i, '₁', xm]); else if (H > 0.34) ins.push([i, '?', xm]);
  }
  for (const [i, c1, xm] of ins.sort((a, b) => b[0] - a[0])) { if (out[i + 1] && /[₁?]/.test(out[i + 1].c)) continue; const j = out[i + 1]; if (j && /[1,.lіiI|'’]/.test(j.c) && Math.abs(X(j) - xm) < cap * 0.6) out[i + 1] = { ...j, c: c1 }; else out.splice(i + 1, 0, { ...out[i], c: c1 }); }
  return out;
}

// ---------- полоса или страница ----------
// Светлый текст на тёмном (экран, доска) → тёмный на светлом.
function upright(cv) {
  const s = gray(cv).g.sort(), at = q => s[Math.floor((s.length - 1) * q)], lo = at(0.03), mid = at(0.5), hi = at(0.97);
  if (!(hi - lo > 40 && mid - lo < hi - mid)) return cv;
  const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const g = c.getContext('2d'); g.drawImage(cv, 0, 0);
  g.globalCompositeOperation = 'difference'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return c;
}
const RU = /[а-яё]/i;
// Где в строке стоит формула: знак «=» и то, что к нему примыкает, без слов вокруг («Объём V = πr²h, где…»).
function spans(seq) {
  const out = [], eq = seq.map((s, i) => (s.c === '=' ? i : -1)).filter(i => i >= 0);
  const run = (i, d) => { let k = i, s = ''; while (seq[k] && RU.test(seq[k].c)) { s = d > 0 ? s + seq[k].c : seq[k].c + s; k += d; } return [s, k]; };
  eq.forEach((q, n) => {
    let a = q - 1; while (seq[a]?.c === ' ') a--;
    const [w, k] = run(a, -1);                                   // индекс: «Sбок =», «Sосн =»
    if (w && w.length <= 5) { a = k; if (seq[a]?.c === ' ') a--; }
    let b = q + 1;
    for (; b < seq.length; b++) {
      const c = seq[b].c;
      if (c === '=' || c === '≈' || c === ';' || c === '—' || (c === ',' && !/\d/.test(seq[b + 1]?.c || ''))) break;
      if (RU.test(c)) { const [s, e] = run(b, 1); if (s.length >= 3 && !/^[сc]?[оo]?[сc]?[нh]?$|^[бb6]?[оo]?[кk]$|^осн|^бок|^пол/i.test(s)) break; b = e - 1; }
      if (c === '.' && (b === seq.length - 1 || seq[b + 1]?.c === ' ')) break;
    }
    if (b - q > 1) out.push({ a: Math.max(0, a), q, b: b - 1, rhs: n > 0 && eq[n - 1] >= a - 6 });
  });
  return out;
}
// Одна строка → текст и, если в ней есть формула, само тело. row — { y0, y1, x0?, x1? } в пикселях cv.
async function line(cv, row, formulas = true) {
  const h = row.y1 - row.y0, x0 = Math.max(0, Math.floor((row.x0 ?? 0) - h * 0.5)), x1 = Math.min(cv.width, Math.ceil((row.x1 ?? cv.width) + h * 0.5));
  const pad = h * 0.7, c = crop(cv, x0, Math.max(0, row.y0 - pad), x1, Math.min(cv.height, row.y1 + pad)), r = await rec(c), seq = chars(r);
  const conf = seq.length ? seq.reduce((a, s) => a + s.m, 0) / seq.length : 0, X = t => x0 + (t + 0.5) / r.T * (x1 - x0), out = { y: (row.y0 + row.y1) / 2, seq, conf, text: '', words: [], forms: [] };
  out.text = conf > 0.5 ? fix(subs(c, seq, r.T).map(s => s.c).join('').trim()) : '';
  let w = null;                                                  // слова с местом на картинке — для подсветки
  for (const s of [...seq, { c: ' ' }]) { if (s.c === ' ') { if (w) out.words.push(w); w = null; continue; } w ||= { text: '', confidence: 100, bbox: { x0: X(s.t) - h * 0.4, y0: row.y0, x1: 0, y1: row.y1 } }; w.text += s.c; w.confidence = Math.min(w.confidence, s.m * 100); w.bbox.x1 = X(s.t) + h * 0.4; }
  if (row.joined) { out.text = ''; out.words = []; }
  if (!formulas || row.covered) return out;
  const ru = (seq.map(s => s.c).join('').match(/[а-яё]{4,}/gi) || []).length;
  let list = spans(seq);
  // Короткая строка без слов: смотрим её целиком, даже если «=» потерялся.
  if (!ru && seq.length >= 2 && seq.length < 32) list = [{ whole: true }, ...list.filter(s => s.rhs)];
  for (const s of list) {
    // высоту берём с запасом: у дроби верх и низ выходят за строку
    const a = s.whole ? x0 : X(seq[s.rhs ? s.q : s.a].t) - h * (s.rhs ? 0.35 : 0.75), b = s.whole ? x1 : Math.min(X(seq[s.b].t) + h * 0.8, seq[s.b + 1] ? X(seq[s.b + 1].t) - h * 0.3 : x1);
    const box = tall(cv, row, a, b), m = await read(crop(cv, a, box.y0, b, box.y1), s.rhs);
    if (m) out.forms.push({ ...m, x0: a, x1: b });
  }
  return out;
}
// Полная высота формулы: пятна, которые пересекают строку, вместе с ними — верх и низ дробей. Соседние строки не берём.
function tall(cv, row, xa, xb) {
  const h = row.y1 - row.y0, top = Math.max(0, Math.floor(row.y0 - h * 1.3)), c = crop(cv, Math.max(0, xa), top, Math.min(cv.width, xb), Math.min(cv.height, row.y1 + h * 1.3)), A = analyse(c);
  let y0 = Math.min(row.y0, row.f0 ?? 1e9) - top, y1 = Math.max(row.y1, row.f1 ?? -1) - top; const a0 = y0, a1 = y1;
  for (const k of A.big) { const o = Math.min(k.y1, a1) - Math.max(k.y0, a0); if (o >= Math.min(k.y1 - k.y0, a1 - a0) * 0.15 && k.y1 - k.y0 < h * 3.2) { y0 = Math.min(y0, k.y0); y1 = Math.max(y1, k.y1); } }
  return { y0: Math.max(0, top + y0 - h * 0.12), y1: Math.min(cv.height, top + y1 + h * 0.12) };
}
// Находка по формуле — в том же виде, что даёт разбор текста (TEXTBOOK.analyze).
const toHit = (m, y) => ({ key: m.key, name: TB().byKey[m.key].name, p: null, note: '', task: '', ev: new Set([`формула ${m.name}`]), pos: 2, fpos: y });
const fromWords = h => [...h.ev].some(e => e.startsWith('слово'));

// Полоса из рамки живого сканера. → { data: как у Tesseract (text, words, lines), forms: [{ hit, y, strong }], flat, conf, w, h }
async function readStrip(src) {
  await load();
  let cv = upright(src); const a = skew(cv), H0 = cv.height; cv = level(cv, a);
  const off = (cv.height - H0) / 2, mid = cv.height / 2;
  const rs = joinRows(rows(cv), analyse(cv)).sort((p, q) => Math.abs((p.y0 + p.y1) / 2 - mid) - Math.abs((q.y0 + q.y1) / 2 - mid)).filter((r, i, a) => r.joined || a.slice(0, i).filter(q => !q.joined).length < 5), ls = [];
  for (const [i, r] of rs.entries()) ls.push(await line(cv, r, i < 4));
  ls.sort((p, q) => p.y - q.y);
  const forms = [], fl = [];
  for (const l of ls) for (const m of l.forms) if (m.sure) (m.key ? forms : fl).push({ m, y: (l.y - off) / H0 });
  const lines = ls.filter(l => l.text).map(l => ({ text: l.text, bbox: { y0: l.y - off, y1: l.y - off } }));
  return { data: { text: lines.map(l => l.text).join('\n'), words: ls.flatMap(l => l.words), lines }, w: cv.width, h: H0, off,
    forms: forms.map(({ m, y }) => ({ hit: toHit(m, y), y, strong: m.margin > 2.5 && m.loss < 0.6 })), flat: fl.map(({ m, y }) => ({ name: m.name, y })),
    conf: ls.length ? Math.max(...ls.map(l => l.conf)) : 0, seen: ls.some(l => l.seq.length > 1) };
}
// Тела и задачи из прочитанных слов; формулы из текста не берём — их точнее узнаёт сравнение со списком.
const wordHits = data => TB().analyze([data]).filter(fromWords);

// Дробь в два этажа делит строку на две-три: добавляем к ним общую строку, по дробной черте. Формулу ищем в общей,
// слова — в исходных: если за черту принята перекладина буквы, текст не потеряется.
function joinRows(rs, A) {
  for (const b of bars(A)) {
    const y0 = b.y - A.em * 0.4, y1 = b.y + A.em * 0.3, hit = rs.filter(r => { const m = (r.y0 + r.y1) / 2; return m > b.up.a - 1 && m < b.dn.b + 1 && (r.x0 == null || (r.x0 < b.x1 + A.em * 2 && r.x1 > b.x0 - A.em * 2)); });
    const row = { y0, y1, joined: true, f0: Math.min(b.up.a, ...hit.map(r => r.f0 ?? 1e9)), f1: Math.max(b.dn.b, ...hit.map(r => r.f1 ?? -1)) }; if (hit.length && hit[0].x0 != null) { row.x0 = Math.min(b.x0, ...hit.map(r => r.x0)); row.x1 = Math.max(b.x1, ...hit.map(r => r.x1)); } else if (rs[0]?.x0 != null) continue;
    rs = [...rs.filter(r => !(r.joined && hit.includes(r))), row]; for (const r of hit) r.covered = true;
  }
  return rs;
}
// Строки страницы: буквы, стоящие рядом на одной высоте, — одна строка. Работает и с колонками; рисунки пропускаем.
function pageLines(cv) {
  const A = analyse(cv), em = A.em, cs = A.big.filter(c => c.y1 - c.y0 < em * 3 && c.x1 - c.x0 < em * 12 && c.n >= 8).sort((a, b) => a.x0 - b.x0), ls = [];
  for (const c of cs) {
    const h = c.y1 - c.y0 + 1; let best = null, bg = 1e9;
    for (const l of ls) { const g = c.x0 - l.x1, o = Math.min(c.y1, l.cy + l.hh) - Math.max(c.y0, l.cy - l.hh); if (g < em * 1.6 && g > -em * 1.5 && o > Math.min(h, 2 * l.hh) * 0.4 && g < bg) { best = l; bg = g; } }
    if (!best) ls.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, cy: (c.y0 + c.y1) / 2, hh: Math.max(h, em * 0.45) / 2, n: 1 });
    else { best.x1 = Math.max(best.x1, c.x1); if (h > em * 0.35) { best.cy += ((c.y0 + c.y1) / 2 - best.cy) * 0.15; best.hh += (h / 2 - best.hh) * 0.1; } best.n++; }
  }
  return joinRows(ls.filter(l => l.n >= 2 && l.x1 - l.x0 > em * 1.2).map(l => ({ x0: l.x0, x1: l.x1, y0: l.cy - em * 0.34, y1: l.cy + em * 0.34 })), A).sort((a, b) => a.y0 - b.y0);
}
// Фото страницы → находки сверху вниз. progress(доля).
async function readPage(bmp, progress = () => {}, alive = () => true) {
  await load();
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
  let cv = upright(c); cv = level(cv, skew(cv));
  const rs = pageLines(cv).slice(0, 120), ls = [];
  for (const [i, r] of rs.entries()) { if (!alive()) return null; ls.push(await line(cv, r)); progress((i + 1) / rs.length); }
  const text = ls.map(l => l.text).filter(Boolean).join('\n'), hits = wordHits({ text, words: [] }), fams = new Map(hits.map(h => [h.key, h]));
  for (const l of ls) for (const m of l.forms) if (m.sure && m.key) {
    const h = fams.get(m.key) || hits.find(x => TB().fam(x.key) === TB().fam(m.key) && !(m.key in { prism4: 1, prism3: 1, pyr3: 1, box: 1, frustum: 1 }));
    if (h) h.ev.add(`формула ${m.name}`); else { const n = toHit(m, l.y / cv.height); n.pos = 2; hits.push(n); fams.set(m.key, n); }
  }
  return { hits: hits.sort((p, q) => (p.pos < 2 ? p.pos : p.fpos) - (q.pos < 2 ? q.pos : q.fpos)), text };
}

window.OCR = { load, readStrip, readPage, wordHits, stack, read, get ready() { return !!dict.length; } };
}

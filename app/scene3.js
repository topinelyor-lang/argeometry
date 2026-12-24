// Сцена задачи по шагам: одна GLB-модель, где у каждого шага свои материалы. Шаги включаются прозрачностью,
// поэтому модель не перезагружается — и в окне, и внутри AR (WebXR) шаги листаются сразу.
// Координаты сцены — сантиметры (z вверх), в модели — метры; крупные тела уменьшаются до 26 см.
(() => {
const { Mesh, tube, arrow, normals, writeGLB, hexLin } = window.FORMULA_CORE.kit;
const mv = document.getElementById('mv');
const COLOR = { body: '#2954ee', edge: '#12152b', side: '#e24032', aux: '#7a5cff', proj: '#169c5b', trace: '#ff9d1c', fill: '#ff5a4e', hi: '#ffcf33', dot: '#12152b', mark: '#169c5b' };
const NOW = '#ffb400', dark = () => getComputedStyle(document.body).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches || document.documentElement.dataset.theme === 'dark';
const inAR = () => /started|placed/.test(mv.getAttribute('ar-status') || '');

// items: [{ step, kind, line: [[p, q], …] | poly: [p…] | dot: p | mesh: {pos, idx} | arc: [p…], color, dash, r, alpha }]
//   step — с какого шага видно (0 — всегда); until — до какого шага включительно.
function build(items, size, focus) {
  const all = [], k = (size > 45 ? 26 / size : 1) / 100;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of focus) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  const m = p => [p[0] * k, p[1] * k, p[2] * k], R = size * k * 0.008, mats = [], prims = [], byName = new Map();
  for (const it of items) {
    const M = new Mesh(), r = R * (it.r || 1);
    if (it.line) for (const [a, b] of it.line) {
      const A = m(a), B = m(b);
      if (it.dash) { const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), n = Math.max(1, Math.round(L / (R * 7))); for (let i = 0; i < n; i++) { const t = [i / n, (i + 0.55) / n].map(q => A.map((v, j) => v + (B[j] - v) * q)); tube(M, t, r, 6); } }
      else tube(M, [A, B], r, 8);
    }
    if (it.arc) tube(M, it.arc.map(m), r, 6);
    if (it.arrow) { const A = m(it.arrow[0]), B = m(it.arrow[1]), d = B.map((v, i) => v - A[i]), l = Math.hypot(...d), u = d.map(v => v / l); tube(M, [A, B.map((v, i) => v - u[i] * R * 5)], r, 8); arrow(M, B, u, R * 6, r * 2.6); }
    if (it.dot) ball(M, m(it.dot), R * 2.3 * (it.r || 1));
    if (it.poly) { const P = it.poly.map(m), id = P.map(p => M.v(...p)); for (let i = 1; i + 1 < id.length; i++) M.t(id[0], id[i], id[i + 1]); }
    if (it.mesh) { const p = it.mesh.pos; for (let i = 0; i < p.length; i += 3) M.v(...m([p[i], p[i + 1], p[i + 2]])); M.idx.push(...it.mesh.idx); }
    if (!M.idx.length) continue;
    const name = `${it.step || 0}~${it.until ?? 99}~${it.kind}~${it.dot ? 'd' : it.poly || it.mesh ? 'f' : 'l'}`;
    if (!byName.has(name)) { byName.set(name, mats.length); mats.push({ name, color: [...hexLin(it.color || COLOR[it.kind] || '#12152b'), it.alpha ?? 1], double: !!(it.poly || it.mesh), alpha: it.alpha ?? 1, hex: it.color || COLOR[it.kind] || '#12152b' }); }
    const gl = new Float32Array(M.pos.length); for (let i = 0; i < gl.length; i += 3) { gl[i] = M.pos[i]; gl[i + 1] = M.pos[i + 2]; gl[i + 2] = -M.pos[i + 1]; }
    const I = Uint32Array.from(M.idx); prims.push({ name, pos: gl, nor: normals(gl, I), idx: I, mat: byName.get(name) });
  }
  const c = lo.map((v, i) => (v + hi[i]) / 2 * k), rad = Math.hypot(...hi.map((v, i) => v - lo[i])) / 2 * k;
  return { glb: writeGLB(prims, mats), mats, k, view: { target: [c[0], c[2], -c[1]], radius: rad * 1.12 } };
}
function ball(M, c, r) {
  const n = 8, m = 12, id = [];
  for (let i = 0; i <= n; i++) { const a = Math.PI * i / n, row = []; for (let j = 0; j < m; j++) { const b = 2 * Math.PI * j / m; row.push(M.v(c[0] + r * Math.sin(a) * Math.cos(b), c[1] + r * Math.sin(a) * Math.sin(b), c[2] + r * Math.cos(a))); } id.push(row); }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const q = (j + 1) % m; M.t(id[i][j], id[i + 1][j], id[i + 1][q]); M.t(id[i][j], id[i + 1][q], id[i][q]); }
}

// ---------- показ ----------
const S = { locked: false, url: null, scene: null, labels: [], step: 0, steps: [], onStep: null, active: false };
const lin = h => hexLin(h);
function paint() {
  if (!S.active || !mv.model || !S.scene) return;
  const info = new Map(S.scene.mats.map(m => [m.name, m]));
  for (const mat of mv.model.materials) {
    const d = info.get(mat.name); if (!d) continue;
    const [from, until, kind, form] = mat.name.split('~'), on = S.step >= +from && S.step <= +until, now = +from > 0 && +from === S.step && form === 'l' && kind === 'side';
    const a = on ? d.alpha : 0;
    mat.pbrMetallicRoughness.setBaseColorFactor([...lin(now ? NOW : kind === 'edge' && dark() && !inAR() ? '#aab6ff' : d.hex), a]);
    mat.setAlphaMode(a < 0.999 ? 'BLEND' : 'OPAQUE');
  }
}
function labels() {
  mv.querySelectorAll('.hs').forEach(e => e.remove());
  if (!S.active || !S.scene) return;
  const k = S.scene.k;
  S.labels.forEach((l, i) => {
    if (S.step < (l.step || 0) || S.step > (l.until ?? 99)) return;
    const d = document.createElement('div'); d.className = 'hs ' + (l.cls || ''); d.slot = 'hotspot-t' + i;
    d.dataset.position = `${l.p[0] * k}m ${l.p[2] * k}m ${-l.p[1] * k}m`; d.textContent = l.t; mv.appendChild(d);
  });
}
function show({ items, labels: ls, size, focus, steps, onStep }, { step = 0, fresh = true } = {}) {
  const sc = build(items, size, focus), url = URL.createObjectURL(new Blob([sc.glb], { type: 'model/gltf-binary' })), old = S.url;
  Object.assign(S, { url, scene: sc, labels: ls, steps: steps || [], onStep, locked: false, step: Math.min(step, (steps || []).length), active: true });
  window.ARGEO.showModel(url, sc.view, fresh);
  if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
  go(S.step);
}
// Лучший ракурс шага: look — откуда смотреть (вектор от центра к камере), камера плавно поворачивается сама.
function turn(L) {
  if (!L || inAR() || !mv.getCameraOrbit) return;
  let g = [L[0], L[2], -L[1]]; const l = Math.hypot(...g) || 1; g = g.map(v => v / l); if (g[1] < -0.05) g = g.map(v => -v);
  const o = mv.getCameraOrbit(), th = v => Math.atan2(v[0], v[2]), near = (a, b) => a + Math.round((b - a) / (2 * Math.PI)) * 2 * Math.PI;
  let t = near(th(g), o.theta); if (Math.abs(g[1]) < 0.05) { const t2 = near(th(g.map(v => -v)), o.theta); if (Math.abs(t2 - o.theta) < Math.abs(t - o.theta)) t = t2; }
  const ph = Math.max(0.14, Math.min(1.5, Math.acos(Math.max(-1, Math.min(1, g[1])))));
  mv.cameraOrbit = `${t.toFixed(4)}rad ${ph.toFixed(4)}rad ${o.radius}m`;
}
function go(n) {
  if (S.locked && n > 0) return;
  S.step = Math.max(0, Math.min(S.steps.length, n));
  paint(); labels(); bar();
  if (S.step) turn(S.steps[S.step - 1].look);
  S.onStep?.(S.step);
}
// Панель шагов внутри AR: model-viewer показывает вложенные элементы поверх камеры.
const ui = document.createElement('div');
ui.className = 'arsteps'; ui.innerHTML = '<p id="arText" aria-live="polite"></p><div><button type="button" data-d="-1">Назад</button><span id="arNum"></span><button type="button" data-d="1">Дальше</button></div>';
ui.addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) go(S.step + +b.dataset.d); });
ui.addEventListener('beforexrselect', e => e.preventDefault());
mv.appendChild(ui);
function bar() {
  const n = S.steps.length; ui.hidden = !S.active || !n || S.locked; if (ui.hidden) return;
  ui.querySelector('#arText').textContent = S.step ? S.steps[S.step - 1].text : 'Обойдите фигуру и нажмите «Дальше»: построение пойдёт по шагам.';
  ui.querySelector('#arNum').textContent = `${S.step} / ${n}`;
  const [p, q] = ui.querySelectorAll('button'); p.disabled = S.step === 0; q.disabled = S.step === n;
}
mv.addEventListener('load', () => { if (S.active) { paint(); labels(); bar(); } });
mv.addEventListener('ar-status', () => { if (S.active) paint(); });
function hide() { S.active = false; S.steps = []; ui.hidden = true; mv.querySelectorAll('.hs').forEach(e => e.remove()); }
hide();
// Простые поверхности: кольцевая (цилиндр, конус), диск, шар, коробка. Возвращают { pos, idx }.
const N = 48, TAU = 2 * Math.PI;
const shape = {
  ring: (c, r) => Array.from({ length: N }, (_, i) => [c[0] + r * Math.cos(TAU * i / N), c[1] + r * Math.sin(TAU * i / N), c[2]]),
  loop: R => R.map((q, i) => [q, R[(i + 1) % R.length]]),
  join: (...m) => { const pos = [], idx = []; for (const x of m) { const o = pos.length / 3; pos.push(...x.pos); x.idx.forEach(i => idx.push(i + o)); } return { pos, idx }; },
  wall(c, r0, r1, h) { const pos = [...shape.ring(c, r0), ...shape.ring([c[0], c[1], c[2] + h], r1)].flat(), idx = []; for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(i, j, N + j, i, N + j, N + i); } return { pos, idx }; },
  disc(c, r) { const pos = [...c, ...shape.ring(c, r).flat()], idx = []; for (let i = 0; i < N; i++) idx.push(0, 1 + i, 1 + (i + 1) % N); return { pos, idx }; },
  ball(c, r) { const pos = [], idx = [], m = 20; for (let i = 0; i <= m; i++) for (let j = 0; j < N; j++) { const t = Math.PI * i / m, f = TAU * j / N; pos.push(c[0] + r * Math.sin(t) * Math.cos(f), c[1] + r * Math.sin(t) * Math.sin(f), c[2] + r * Math.cos(t)); } for (let i = 0; i < m; i++) for (let j = 0; j < N; j++) { const q = (j + 1) % N; idx.push(i * N + j, (i + 1) * N + j, (i + 1) * N + q, i * N + j, (i + 1) * N + q, i * N + q); } return { pos, idx }; },
  box(a, b) { const V = [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]], F = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], pos = [], idx = []; for (const f of F) { const o = pos.length / 3; f.forEach(i => pos.push(...V[i])); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); } return { pos, idx }; },
  boxEdges(a, b) { const p = (x, y, z) => [x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]], E = []; for (const [i, j] of [[0, 0], [0, 1], [1, 0], [1, 1]]) E.push([p(0, i, j), p(1, i, j)], [p(i, 0, j), p(i, 1, j)], [p(i, j, 0), p(i, j, 1)]); return E; },
};
window.SCENE = { shape, lock(v) { S.locked = v; bar(); }, show, go, hide, paint, COLOR, get step() { return S.step; }, get active() { return S.active; }, get k() { return S.scene?.k; } };
})();

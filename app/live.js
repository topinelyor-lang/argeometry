// Живой сканер учебника: камера показывает видео, текст в рамке-прицеле читается кадр за кадром прямо в телефоне (ocr.js,
// а если он не загрузился — Tesseract). Не разобрал сам — один раз спрашивает ИИ на нашем сервере, если тот есть.
// Найденная фигура сразу появляется поверх видео. «Поставить на стол» открывает AR с этой фигурой.
// Читаем только рамку, а из того, что в неё попало, берём одно: задачу с числами или то, что ближе к центру рамки.
// Так соседние слова и формулы на странице не сбивают выбор.
{
const $ = id => document.getElementById(id);
const TB = window.TEXTBOOK, C = window.CONTENT, M = window.MODELS;
const assetUrl = p => (window.ASSET_URLS && window.ASSET_URLS[p]) || p;
const fmt = v => window.FORMULA_CORE.fmt(v, 2);
const vid = $('liveVid'), mv = $('liveMv'), marks = $('liveMarks');

const L = { on: false, stream: null, track: null, busy: false, timer: 0, frame: 0, ready: false, xr: false, prev: null,
  shown: null, shownId: '', cand: '', candN: 0, seenAt: 0, seq: 0, blob: null, torch: false, fade: 0,
  pair: false, pairTried: false, motion: 0, thumb: null, watch: 0, movingSince: 0,
  ai: null, aiAuto: false, aiBusy: false, aiCtl: null, sent: null, aiAt: 0,
  ocr: false, shots: [], fails: 0 };

function say(msg) { $('liveMsg').textContent = msg; }
const HINT = 'Наведите рамку на формулу, название тела или задачу';

// ---------- камера ----------
async function camera() {
  try {
    L.stream = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch {
    if (L.on) { close(); TB.open(); }      // нет камеры или нет разрешения — остаётся сканирование по фото
    return false;
  }
  if (!L.on) { stopCamera(); return false; }
  vid.srcObject = L.stream;
  await vid.play().catch(() => {});
  L.thumb = null; L.motion = 0;
  watch(++L.watch);
  L.track = L.stream.getVideoTracks()[0];
  const caps = L.track.getCapabilities?.() || {};
  if (caps.focusMode?.includes('continuous')) L.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  $('liveTorch').hidden = !caps.torch;
  return true;
}
function stopCamera() {
  L.stream?.getTracks().forEach(t => t.stop());
  Object.assign(L, { stream: null, track: null, torch: false });
  vid.srcObject = null;
  $('liveTorch').setAttribute('aria-pressed', 'false');
}

// Прямоугольник рамки в пикселях видео (видео заполняет экран с обрезкой краёв, как object-fit: cover).
function aimInVideo() {
  const vr = vid.getBoundingClientRect(), ar = $('liveAim').getBoundingClientRect(), vw = vid.videoWidth, vh = vid.videoHeight;
  const s = Math.max(vr.width / vw, vr.height / vh), ox = vr.left + (vr.width - vw * s) / 2, oy = vr.top + (vr.height - vh * s) / 2;
  const x = Math.max(0, (ar.left - ox) / s), y = Math.max(0, (ar.top - oy) / s);
  const w = Math.min(vw - x, ar.width / s), h = Math.min(vh - y, ar.height / s);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ar };
}

// Следим за движением камеры по крошечной копии рамки, кадр за кадром. Пока телефон переводят на другую строку,
// кадры смазаны, и распознавать их — только терять время. Дрожание руки соседние кадры почти не меняет:
// на тестах разница около 1 из 255, а сдвиг на строку — 10–16.
const TH = document.createElement('canvas'); TH.width = 64; TH.height = 16;
const thg = TH.getContext('2d', { willReadFrequently: true });
const MOVING = 5;
function watch(id) {
  if (!L.on || id !== L.watch) return;
  if (!document.hidden && !L.xr && vid.readyState >= 2 && vid.videoWidth) {
    const r = aimInVideo();
    if (r.w >= 40 && r.h >= 20) {
      thg.drawImage(vid, r.x, r.y, r.w, r.h, 0, 0, 64, 16);
      const p = thg.getImageData(0, 0, 64, 16).data, y = new Uint8Array(1024);
      let d = 0;
      for (let i = 0; i < 1024; i++) { y[i] = (77 * p[4 * i] + 150 * p[4 * i + 1] + 29 * p[4 * i + 2]) >> 8; if (L.thumb) d += Math.abs(y[i] - L.thumb[i]); }
      L.motion = L.thumb ? d / 1024 : 0;
      L.thumb = y;
    }
  }
  if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(() => watch(id)); else requestAnimationFrame(() => watch(id));
}

// ---------- чтение кадров ----------
async function loop() {
  clearTimeout(L.timer);
  if (!L.on || L.busy) return;
  if (document.hidden || L.xr || !L.stream || vid.readyState < 2 || !vid.videoWidth) { L.timer = setTimeout(loop, 300); return; }
  L.busy = true;
  const seq = L.seq;
  let wait = 0;
  try {
    if (!L.ready && window.OCR) {
      say('Загружаю распознаватель… В первый раз он скачивает около 10 МБ, потом берётся из памяти телефона.');
      try { await window.OCR.load(); L.ocr = L.ready = true; if (!L.shown) say(HINT); } catch (e) { console.error(e); }
      if (!L.on || seq !== L.seq) return;
    }
    if (!L.ready) {
      say('Загружаю распознаватель… В первый раз он скачивает около 7 МБ, потом работает и без интернета.');
      await TB.getWorker(0);
      L.ready = true;
      if (!L.shown) say(HINT);
    }
    // Второй распознаватель: не загрузился (например, телефону не хватило памяти) — читаем одним, как раньше.
    if (!L.ocr && !L.pairTried) { L.pairTried = true; TB.getWorker(1).then(() => { if (L.on) L.pair = true; }, () => {}); }
    // Камеру как раз переводят — ждём, пока она остановится, но не дольше 0,6 с: вдруг это просто сильно дрожит рука.
    if (L.motion > MOVING) {
      L.movingSince ||= Date.now();
      if (Date.now() - L.movingSince < 600) { wait = 30; return; }
    }
    L.movingSince = 0;
    const r = aimInVideo();
    if (r.w < 40 || r.h < 20) { wait = 100; return; }
    if (L.ocr) { wait = await ocrFrame(r, seq); return; }
    const bmp = await createImageBitmap(vid, r.x, r.y, r.w, r.h);
    const long = Math.min(1600, 2 * Math.max(r.w, r.h));
    let img, datas;
    if (L.pair) {
      // Кадр готовим двумя способами, как два прохода фото: что пропустит один, найдёт другой.
      // Оба читаются одновременно, каждый своим распознавателем, — вдвое быстрее, чем по очереди.
      img = TB.prepare(bmp, { long, bin: false });
      const bin = TB.prepare(bmp, { long, bin: true });
      bmp.close?.();
      datas = (await Promise.all([TB.read(img, '6', 0), TB.read(bin, '6', 1)])).map(x => x.data);
    } else {
      // Один распознаватель: те же два способа подготовки по очереди, на соседних кадрах.
      img = TB.prepare(bmp, { long, bin: L.frame++ % 2 === 1 });
      bmp.close?.();
      datas = [(await TB.read(img, '6')).data];
    }
    if (!L.on || seq !== L.seq) return;
    handle(datas, img, r.ar);
  } catch (e) {
    if (!L.on || seq !== L.seq) return;
    console.error(e);
    if (L.pair) { L.pair = false; TB.dropWorker(1); }    // со вторым что-то не так — дальше одним
    else if (!L.ready) say(navigator.onLine ? 'Не получилось запустить распознаватель. Закройте сканер и попробуйте ещё раз.' : 'Для первого запуска нужен интернет: распознаватель ещё не скачан.');
  } finally {
    L.busy = false;
    if (L.on) L.timer = setTimeout(loop, wait);    // распознаватель освободился — сразу следующий кадр
    else TB.dropWorker(1);                          // сканер закрыли, пока читался кадр, — теперь второй не занят
  }
}

// Кадр читает ocr.js. Пока сам ничего не узнал, а рамка стоит на месте, складываем последние кадры в один: зерно слабой
// камеры при этом пропадает. Не помогло четыре раза подряд — спрашиваем ИИ, один раз на строку.
async function ocrFrame(r, seq) {
  const cv = document.createElement('canvas');
  cv.width = r.w; cv.height = r.h;
  cv.getContext('2d', { willReadFrequently: true }).drawImage(vid, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  if (L.thumb && L.view && diff(L.thumb, L.view) > NEW_VIEW) Object.assign(L, { shots: [], fails: 0, view: null, lab: null });
  L.view ||= L.thumb && L.thumb.slice();
  if (L.shots[0] && (L.shots[0].width !== r.w || L.shots[0].height !== r.h)) L.shots = [];
  L.shots.push(cv);
  if (L.shots.length > 6) L.shots.shift();
  const many = L.fails > 0 && L.shots.length >= 3;
  const res = await window.OCR.readStrip(many ? window.OCR.stack(L.shots) : cv);
  if (!L.on || seq !== L.seq) return 0;
  const at = rows([res.data], { height: res.h }), hits = window.OCR.wordHits(res.data);
  for (const f of res.forms) {
    const fam = TB.fam(f.hit.key), same = hits.find(h => TB.fam(h.key) === fam);
    // «V = πr²h» рядом со словом «цилиндр» — одна находка; числа и точное название берём у слов
    if (same) f.hit.ev.forEach(e => same.ev.add(e)); else hits.push(f.hit);
    (at[fam] ||= []).push(f.y);
  }
  const h = pick(hits, at), form = h && res.forms.find(f => f.hit.key === h.key);
  // Ближе всего к центру плоская формула (S = πr²) — тело с соседней строки не подставляем.
  const mid = v => Math.abs(v - 0.5), flat = res.flat.slice().sort((a, b) => mid(a.y) - mid(b.y))[0];
  const near = h ? Math.min(...(at[TB.fam(h.key)] || [0.5]).map(mid)) : 1, plane = flat && mid(flat.y) < near && !h?.p;
  const found = plane ? null : h;
  const lab = window.LAB?.fromText(res.data.text); if (lab && lab.route !== L.lab?.route) { L.lab = lab; if (L.shown) label(L.shown); }
  drawMarks(res.data.words, found, { width: res.w, height: res.h }, r.ar, -res.off);
  if (found) { L.fails = 0; decide(found, form ? form.strong : res.conf > 0.85); return 60; }
  if (plane) { L.fails = 0; if (!L.shown) say(`«${flat.name}» — формула плоской фигуры, объёмного тела у неё нет. Наведите рамку на другую строку.`); return 200; }
  if (res.seen) L.fails++;
  if (!L.shown) say(HINT); else if (Date.now() - L.seenAt > 4000) say('Наведите рамку на другую формулу или задачу — фигура сменится.');
  if (L.fails >= 4 && L.ai && L.aiAuto && !L.aiBusy && L.motion < 2.5 && Date.now() - L.aiAt > 1500 && (!L.sent || diff(L.thumb, L.sent) > NEW_VIEW)) aiSnap();
  return L.fails > 6 ? 500 : 60;      // долго не узнаёт — не греем телефон зря
}
const NEW_VIEW = 8;
function diff(a, b) { let d = 0; for (let i = 0; i < 1024; i++) d += Math.abs(a[i] - b[i]); return d / 1024; }

// ---------- чтение кадров через ИИ (наш сервер → Gemini или Groq) ----------
// Запасной способ: снимок рамки уходит на сервер, только когда телефон сам не разобрал строку или нажали «Спросить ИИ».
// Запрос всегда один, не чаще раза в 1,5 с. Сервер недоступен — сканер просто читает сам.

async function aiSnap() {
  if (!L.on || !L.ai || L.aiBusy || L.xr || !L.stream || vid.readyState < 2 || !vid.videoWidth) return;
  const r = aimInVideo();
  if (r.w < 40 || r.h < 20) return;
  // Рамка с небольшим запасом: строка, на которую навели, целиком.
  const mx = Math.round(r.w * 0.02), my = Math.round(r.h * 0.2);
  const x = Math.max(0, r.x - mx), y = Math.max(0, r.y - my);
  const w = Math.min(vid.videoWidth - x, r.w + 2 * mx), h = Math.min(vid.videoHeight - y, r.h + 2 * my);
  // По бокам — красные стрелки на середину рамки: в полосу попадают и соседние строки, и без меток ИИ читает
  // самую заметную из них (жирную задачу ниже), а не ту, на которую навели.
  const k = Math.max(8, Math.min(18, Math.round(h * 0.12)));
  const cv = document.createElement('canvas');
  cv.width = w + 2 * k; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, h);
  g.drawImage(vid, x, y, w, h, k, 0, w, h);
  const cy = r.y - y + r.h / 2;
  g.fillStyle = '#e0201b';
  g.beginPath(); g.moveTo(1, cy - k * 0.8); g.lineTo(k - 1, cy); g.lineTo(1, cy + k * 0.8); g.fill();
  g.beginPath(); g.moveTo(cv.width - 1, cy - k * 0.8); g.lineTo(cv.width - k + 1, cy); g.lineTo(cv.width - 1, cy + k * 0.8); g.fill();
  Object.assign(L, { aiBusy: true, aiAt: Date.now(), sent: L.thumb && L.thumb.slice() });
  const seq = L.seq, ctl = L.aiCtl = new AbortController();
  $('liveAim').classList.add('busy');
  $('liveSnap').disabled = true;
  say('ИИ читает рамку…');
  try {
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.92));
    const { hit, read } = await window.AI.readStrip(blob, ctl.signal);
    if (!L.on || seq !== L.seq) return;
    if (hit) {
      const id = idOf(hit);
      if (id !== L.shownId) show(hit, id);
      else say('Это та же фигура. Наведите рамку на другую формулу или задачу — фигура сменится.');
    } else {
      const t = read.replace(/\s+/g, ' ').trim().slice(0, 80);
      say(t ? `ИИ прочитал «${t}», но это не формула и не тело из учебника. Наведите рамку на другую строку.`
            : 'ИИ не нашёл в рамке формулы или тела. Наведите рамку точнее на строку.');
    }
  } catch (e) {
    if (!L.on || seq !== L.seq) return;
    console.error(e);
    const w = window.AI.why(e);
    if (w.msg) say(w.msg);
    if (w.off) {                              // сервер недоступен — дальше читаем только сами
      L.ai = null; L.aiAuto = false; $('liveSnap').hidden = true;
    } else if (w.pause) {                     // ИИ перегружен — сами не снимаем 20 с, кнопка работает
      L.aiAuto = false;
      setTimeout(() => { if (L.on && L.ai) L.aiAuto = true; }, 20000);
    }
  } finally {
    L.aiBusy = false;
    $('liveAim').classList.remove('busy');
    $('liveSnap').disabled = false;
  }
}

const hasFormula = h => [...h.ev].some(e => e.startsWith('формула'));
// Где по высоте рамки названо тело или стоит его формула: каждую строку разбираем отдельно (0 — верх рамки, 1 — низ).
function rows(datas, img) {
  const at = {};
  for (const line of datas.flatMap(d => d.lines || [])) {
    const y = (line.bbox.y0 + line.bbox.y1) / 2 / img.height;
    for (const h of TB.analyze([{ text: line.text, words: [] }])) (at[TB.fam(h.key)] ||= []).push(y);
  }
  return at;
}
// Чем ближе к центру рамки, тем вернее это то, на что навели. Задача с числами важнее остального.
function pick(hits, at) {
  const ys = h => at[TB.fam(h.key)] || [h.pos, h.fpos].filter(v => v < 2);
  const dist = h => Math.min(...ys(h).map(v => Math.abs(v - 0.5)), 1);
  const score = h => dist(h) - (h.p ? 0.2 : 0);
  return hits.slice().sort((a, b) => score(a) - score(b))[0] || null;
}

const idOf = h => h.key + JSON.stringify(h.p || {}) + (h.task || '');
const passOf = d => ({ text: d.text, words: d.words });

function handle(datas, img, ar) {
  // Две подготовки кадра читаем вместе, как два прохода фото: «3 смибсм» в одной и «3 см и 6 см» в другой дают числа.
  // С одним распознавателем это соседние кадры: берём только то, что есть в текущем, — камера могла сдвинуться.
  let both;
  if (datas.length > 1) both = TB.analyze(datas.map(passOf));
  else {
    const cur = { ...passOf(datas[0]), at: Date.now() };
    const now = TB.analyze([cur]), fams = new Set(now.map(h => TB.fam(h.key)));
    both = L.prev && cur.at - L.prev.at < 2500 ? TB.analyze([L.prev, cur]).filter(h => fams.has(TB.fam(h.key))) : now;
    L.prev = cur;
  }
  const h = pick(both, rows(datas, img));
  drawMarks(datas[0].words, h, img, ar);
  const agree = !!h && datas.length > 1 && datas.every(d => { const one = pick(TB.analyze([passOf(d)]), rows([d], img)); return one && idOf(one) === idOf(h); });
  if (!h) {
    if (!L.shown) say(HINT);
    else if (Date.now() - L.seenAt > 4000) say('Наведите рамку на другую формулу или задачу — фигура сменится.');
    return;
  }
  decide(h, agree);
}

// Показать ли найденное. agree — прочитано надёжно, второго кадра ждать не нужно.
function decide(h, agree) {
  L.seenAt = Date.now();
  const id = idOf(h);
  // Та же задача, но в этом кадре без чисел — это хуже прочитанный кадр, а не новая фигура.
  const still = L.ocr && L.view && L.shownView === L.view;      // рамка всё ещё на той же строке
  const same = L.shown && L.shown.p && !h.p && (still ? TB.fam(h.key) === TB.fam(L.shown.key) : h.key === L.shown.key && (h.task || '') === (L.shown.task || ''));
  if (id === L.shownId || same) { L.cand = ''; L.candN = 0; return; }
  // Та же фигура с теми же числами, только теперь прочитан номер задачи, — меняем подпись, фигуру не перестраиваем.
  if (L.shown && h.key === L.shown.key && JSON.stringify(h.p) === JSON.stringify(L.shown.p)) {
    if (h.task && h.task !== L.shown.task) { Object.assign(L, { shown: h, shownId: id }); label(h); }
    return;
  }
  // Фигуру показываем (Tesseract — первую сразу), если строка прочитана надёжно. Сменить её можно, если новое прочитано дважды: два кадра подряд
  // или обе подготовки одного кадра, каждая сама по себе, — одна ошибка распознавания не дёргает картинку.
  // Если у той же фигуры появились числа — сразу.
  const better = L.shown && h.key === L.shown.key && h.p && !L.shown.p;
  if (L.cand === id) L.candN++; else { L.cand = id; L.candN = 1; }
  if ((!L.shown && !L.ocr) || better || L.candN >= (still ? 4 : 2) || (agree && !still)) { L.shownView = L.view; show(h, id); }
}

// Подсветка прочитанного: все слова в рамке тонко, слова находки — жёлтым.
function drawMarks(words, h, img, ar, dy = 0) {
  const dpr = devicePixelRatio || 1, W = marks.clientWidth, H = marks.clientHeight;
  if (marks.width !== Math.round(W * dpr) || marks.height !== Math.round(H * dpr)) { marks.width = Math.round(W * dpr); marks.height = Math.round(H * dpr); }
  const g = marks.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const norm = t => t.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9=²³√π]/g, '');
  const keys = h ? [...h.ev].flatMap(e => (e.match(/«(.+)»/)?.[1] || '').split(/\s+/)).map(norm).filter(k => k.length >= 3) : [];
  const sx = ar.width / img.width, sy = ar.height / img.height;
  for (const w of words || []) {
    const t = norm(w.text);
    if (!t || w.confidence < 50) continue;
    const hot = !!h && (keys.some(k => k.startsWith(t.slice(0, 5)) && t.length >= 3) || (!!h.p && /\d/.test(t)) || (hasFormula(h) && t.includes('=')));
    const x = ar.left + w.bbox.x0 * sx, y = ar.top + (w.bbox.y0 + dy) * sy, bw = (w.bbox.x1 - w.bbox.x0) * sx, bh = (w.bbox.y1 - w.bbox.y0) * sy;
    g.beginPath();
    g.roundRect(x - 2, y - 2, bw + 4, bh + 4, 4);
    if (hot) { g.fillStyle = 'rgba(255,207,51,.28)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffcf33'; }
    else { g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.45)'; }
    g.stroke();
  }
  marks.classList.remove('dim');
  clearTimeout(L.fade);
  L.fade = setTimeout(() => marks.classList.add('dim'), 1200);
}

// ---------- фигура поверх видео ----------
async function show(h, id) {
  Object.assign(L, { shown: h, shownId: id, cand: '', candN: 0 });
  const b = TB.byKey[h.key], seq = ++L.seq;
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(30);
  label(h);
  $('liveVals').textContent = '';
  $('liveCard').hidden = false;
  $('liveAR').hidden = true;
  say('Фигура построена по тому, что в рамке. Наведите на другую формулу — она сменится.');
  try {
    if (b.card && (h.p || !b.main)) {
      // Сначала быстрый черновик, чтобы фигура появилась сразу, потом чистовая сетка.
      for (const quality of [false, true]) {
        const res = await window.FORMULA.buildCard(b.card, h.p || {}, quality);
        if (seq !== L.seq) return;
        setSrc(URL.createObjectURL(new Blob([res.glb], { type: 'model/gltf-binary' })), true, res.view, !quality);
        $('liveVals').textContent = res.exact.map(([k, f, v]) => `${f} ≈ ${fmt(v)} ${k === 'V' ? 'см³' : 'см²'}`).join('\n');
      }
    } else {
      setSrc(assetUrl(M[b.main].body.src), false, M[b.main].body.view, true);
      $('liveVals').textContent = (C.bodies[b.main]?.formulas || []).filter(([n]) => /Объём|Полная|Площадь поверхности/.test(n)).map(([, f]) => f).join('\n');
    }
  } catch (e) {
    console.error(e);
    if (seq === L.seq) say('Не получилось построить фигуру. Наведите рамку ещё раз.');
  }
}

// Камеру наводим на само тело: в модели есть ещё табличка и оси, они скрыты, но автоматическая рамка их учла бы.
function label(h) {
  const solve = L.lab || window.TEXTBOOK.targets(h).solve;
  $('liveOpen').textContent = solve ? 'Решить по шагам' : 'Подробнее';
  $('liveOpen').classList.toggle('live-ar', !!solve);
  $('liveName').textContent = L.lab ? L.lab.name : h.name;
  $('liveParams').textContent = [h.p ? TB.paramText(h.p) : '', h.note || '', h.task ? `задача ${h.task}` : ''].filter(Boolean).join(' · ');
}

function setSrc(src, own, view, fresh) {
  const old = L.blob;
  L.blob = own ? src : null;
  if (view) {
    const half = Math.atan(Math.tan(Math.PI / 12) * Math.min(1, mv.clientWidth / Math.max(1, mv.clientHeight)));
    const r = view.radius / Math.sin(half) * 1.35;
    mv.fieldOfView = '30deg';
    mv.cameraTarget = view.target.map(v => v + 'm').join(' ');
    mv.minCameraOrbit = `auto auto ${(r * 0.35).toFixed(3)}m`;
    mv.maxCameraOrbit = `auto auto ${(r * 2.5).toFixed(3)}m`;
    if (fresh) mv.cameraOrbit = `30deg 66deg ${r.toFixed(3)}m`;
  }
  mv.src = src;
  if (fresh) mv.jumpCameraToGoal?.();
  if (old) setTimeout(() => URL.revokeObjectURL(old), 3000);
}

// В камере — тело и размеры; табличка с формулами — только в AR, иначе она закрывает страницу.
function alpha(mat, a) {
  const pbr = mat.pbrMetallicRoughness, c = pbr.baseColorFactor;
  pbr.setBaseColorFactor([c[0], c[1], c[2], a]);
  mat.setAlphaMode(a < 0.999 ? 'BLEND' : 'OPAQUE');
}
function card(mat, on) {
  const pbr = mat.pbrMetallicRoughness, c = pbr.baseColorFactor;
  pbr.setBaseColorFactor([c[0], c[1], c[2], on ? 1 : 0]);
  mat.setAlphaMode(on ? 'MASK' : 'BLEND');
}
function look(forAR) {
  for (const mat of mv.model?.materials || []) {
    const n = mat.name;
    if (n === 'info') card(mat, forAR);
    else if (n === 'dimtext') card(mat, true);
    else if (n === 'axestext') card(mat, false);
    else if (n.startsWith('axis') || n === 'extra') alpha(mat, 0);
    else if (['dims', 'labels', 'edges', 'body'].includes(n)) alpha(mat, 1);
  }
}
mv.addEventListener('load', () => {
  look(L.xr);
  $('liveAR').hidden = !mv.canActivateAR;
});

// ---------- кнопки ----------
async function toAR() {
  if (!mv.canActivateAR) return;
  stopCamera();                 // камеру забирает AR (ARCore), вместе они не работают
  L.xr = true;
  look(true);
  try { await mv.activateAR(); } catch { back(); }
}
async function back() {
  L.xr = false;
  look(false);
  if (L.on && !L.stream && await camera()) loop();
}
mv.addEventListener('ar-status', e => { if (e.detail.status === 'not-presenting' || e.detail.status === 'failed') back(); });

async function torch() {
  if (!L.track) return;
  L.torch = !L.torch;
  await L.track.applyConstraints({ advanced: [{ torch: L.torch }] }).catch(() => { L.torch = false; });
  $('liveTorch').setAttribute('aria-pressed', String(L.torch));
}

function details() {
  const h = L.shown, lab = L.lab;
  if (!h) return;
  close();
  TB.go(lab ? lab.route : TB.targets(h).go, h.name, h.p ? TB.paramText(h.p) : '');
}

async function open() {
  if (L.on) return;
  if (!navigator.mediaDevices?.getUserMedia) { TB.open(); return; }
  Object.assign(L, { on: true, shown: null, shownId: '', cand: '', candN: 0, prev: null, pair: false, pairTried: false, movingSince: 0,
    ai: null, aiAuto: false, aiBusy: false, sent: null, ocr: false, ready: false, shots: [], fails: 0, view: null, shownView: null, lab: null });
  const ai = window.AI ? window.AI.get() : Promise.resolve(null);   // запасной способ, когда сами не разобрали
  $('live').hidden = false;
  $('liveCard').hidden = true;
  mv.removeAttribute('src');
  document.documentElement.classList.add('live-on');
  $('liveSnap').hidden = true;
  say('Включаю камеру…');
  TB.onProgress = m => { if (L.on && !L.ready && /load|initiali/.test(m.status)) say('Загружаю распознаватель… В первый раз он скачивает около 7 МБ, потом работает и без интернета.'); };
  if (!await camera()) return;
  L.ai = await ai.catch(() => null);
  if (!L.on) return;
  if (L.ai) { L.aiAuto = true; $('liveSnap').hidden = false; }
  loop();
}

function close() {
  if (!L.on) return;
  L.on = false;
  L.seq++;
  clearTimeout(L.timer);
  L.aiCtl?.abort();
  L.shots = [];
  stopCamera();
  L.pair = false;
  // Остановленный посреди чтения распознаватель своё задание так и не завершит, поэтому, если кадр ещё читается,
  // второй распознаватель отпускает сам цикл чтения, когда кадр дочитан.
  if (!L.busy) TB.dropWorker(1);
  $('live').hidden = true;
  document.documentElement.classList.remove('live-on');
  marks.getContext('2d').clearRect(0, 0, marks.width, marks.height);
}

$('liveClose').addEventListener('click', close);
$('liveAR').addEventListener('click', toAR);
$('liveOpen').addEventListener('click', details);
$('liveTorch').addEventListener('click', torch);
$('liveSnap').addEventListener('click', () => aiSnap());
$('livePhoto').addEventListener('click', () => { close(); TB.open(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && L.on && !L.xr) close(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && L.on) loop(); });

window.LIVE = { open, close };
}

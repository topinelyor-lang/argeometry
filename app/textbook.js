// Сканер учебника: фото страницы → распознаватель прямо в телефоне (ocr.js) → какие тела и формулы на странице.
// Ничего не нашёл — спрашиваем ИИ на нашем сервере, а если и его нет — читаем Tesseract'ом.
// Формулы распознаются с искажениями (x² → «x?», π → «п»), поэтому мы не читаем их буквально, а узнаём:
// ищем названия тел и известные формулы по шаблонам, а в условиях задач — числа рядом со словами «радиус», «высота»…
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (v, d = 2) => window.FORMULA_CORE.fmt(v, d);
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

// ---------- что ищем ----------
// Слово с русскими окончаниями: границы задаём сами, \b в JS не понимает кириллицу.
const W = src => new RegExp(`(?<![а-я])(?:${src})(?![а-я])`, 'g');
const END = '[а-я]{0,4}';
// Порядок важен: составные названия («усечённый конус») ищутся раньше простых и вырезаются из текста.
const BODIES = [
  { key: 'frustum', name: 'Усечённый конус', words: W(`усеч[её]нн?${END}\\s+конус${END}`), card: 'frustum' },
  { key: 'box', name: 'Прямоугольный параллелепипед', words: W(`прямоугольн${END}\\s+параллелепипед${END}`), card: 'box' },
  { key: 'prism4', name: 'Правильная четырёхугольная призма', words: W(`четыр[её]хугольн${END}\\s+призм${END}`), card: 'box', main: 'prism' },
  { key: 'prism3', name: 'Правильная треугольная призма', words: W(`треугольн${END}\\s+призм${END}`), card: 'prism3', main: 'prism' },
  { key: 'pyr3', name: 'Треугольная пирамида', words: W(`треугольн${END}\\s+пирамид${END}`), card: 'pyr3', main: 'tetra' },
  { key: 'slant', name: 'Параллелепипед', words: W(`параллелепипед${END}`), card: 'slant' },
  { key: 'prism', name: 'Призма', words: W(`призм${END}`), card: 'prism3', main: 'prism' },
  { key: 'pyramid', name: 'Пирамида', words: W(`пирамид${END}`), card: 'pyr4', main: 'pyramid' },
  { key: 'tetra', name: 'Тетраэдр', words: W(`тетраэдр${END}`), main: 'tetra' },
  { key: 'octa', name: 'Октаэдр', words: W(`октаэдр${END}`), card: 'octa', main: 'octa' },
  { key: 'dodeca', name: 'Додекаэдр', words: W(`додекаэдр${END}`), main: 'dodeca' },
  { key: 'icosa', name: 'Икосаэдр', words: W(`икосаэдр${END}`), main: 'icosa' },
  { key: 'cube', name: 'Куб', words: W('куб(?:а|у|ом|е|ы|ов|ам|ами|ах)?'), card: 'cube', main: 'cube' },
  { key: 'cylinder', name: 'Цилиндр', words: W(`цилиндр${END}`), card: 'cyl', main: 'cylinder' },
  { key: 'cone', name: 'Конус', words: W(`конус${END}`), card: 'cone', main: 'cone' },
  { key: 'sphere', name: 'Шар', words: W('шар(?:а|у|ом|е|ы|ов|ам|ами|ах)?|сфер[аыуеойм]{0,3}'), card: 'sphere', main: 'sphere' },
  { key: 'torus', name: 'Тор', words: W('тор(?:а|у|ом|е|ы)?'), card: 'torus' },
  { key: 'ellipsoid', name: 'Эллипсоид', words: W(`эллипсоид${END}`), card: 'ellipsoid' },
  { key: 'parab', name: 'Параболоид', words: W(`параболоид${END}`), card: 'parab' },
  { key: 'hyper', name: 'Гиперболоид', words: W(`гиперболоид${END}`), card: 'hyper' },
];
const byKey = Object.fromEntries(BODIES.map(b => [b.key, b]));
// Семейства: в одной задаче «треугольной призмы … высота призмы» — это одна призма, а не две находки.
const FAMILY = { prism3: 'prism', prism4: 'prism', pyr3: 'pyramid', tetra: 'pyramid', box: 'par', slant: 'par', frustum: 'cone' };
const fam = k => FAMILY[k] || k;

// Формулы ищем в «сплющенном» тексте: латиница, без пробелов и точек умножения, x? и x* → x².
// strong: формула сама по себе указывает на тело; иначе только подтверждает уже найденное слово.
const PI = '[пnлтmπ7]', ROOT = '[v\\\\/√y]', SIX = '[6бв]', BIGR = '[rkbв]';
const FORMULAS = [
  ['cube', 'V = a³', `v=a[3³](?!${ROOT}\\d)`, 1], ['cube', 'S = 6a²', `s=${SIX}a²`, 1], ['cube', 'd = a√3', `[da]=a${ROOT}3`, 1],
  ['box', 'V = abc', 'v=ab[ce]', 1], ['box', 'S = 2(ab + bc + ac)', '2ab\\+\\S{0,3}c\\+2bc|2\\(ab\\+bc\\+ac\\)', 1], ['box', 'd = √(a² + b² + c²)', 'a²\\+b²\\+c²', 1],
  ['cylinder', 'V = πr²h', `v=${PI}r²?h`, 1], ['cylinder', 'S = 2πr(r + h)', `2${PI}r\\(r\\+h\\)`, 1], ['cylinder', 'Sбок = 2πrh', `2${PI}rh`, 1],
  ['cone', 'V = ⅓πr²h', `v=(?:1/?)?3${PI}r²h|${PI}r²h/3`, 1], ['cone', 'Sбок = πrl', `s\\S{0,4}=${PI}r[l1i]`, 1],
  ['sphere', 'V = 4/3·πR³', `v=4/?3${PI}r[3³]`, 1], ['sphere', 'S = 4πR²', `s=4${PI}${BIGR}²?(?![a-z(])`, 1], ['sphere', 'x² + y² + z² = R²', 'x²\\+y²\\+z²[=≤<]', 1],
  ['frustum', 'V = ⅓πh(R² + Rr + r²)', 'r²?\\+rr\\+r', 1], ['torus', 'V = 2π²Rr²', `2${PI}²rr²`, 1], ['ellipsoid', 'x²/a² + y²/b² + z²/c² = 1', 'x²/a²\\+y²/b²', 1],
  ['pyramid', 'V = ⅓·Sосн·h', 'v=(?:1/?)?3s\\S{0,5}h', 0], ['prism', 'V = Sосн·h', 'v=s\\S{0,5}h', 0], ['slant', 'V = Sосн·h', 'v=s\\S{0,5}h', 0],
  ['pyramid', 'S = Sосн + Sбок', 's=s\\S{0,5}\\+[s5]', 0], ['prism', 'S = 2Sосн + Sбок', 's=2s\\S{0,5}\\+[s5]', 0], ['slant', 'S = 2Sосн + Sбок', 's=2s\\S{0,5}\\+[s5]', 0],
].map(([key, pretty, re, strong]) => ({ key, pretty, re: new RegExp(re), strong: !!strong }));

// Формулы, как их пишут в приложении и в учебниках, записаны образцом. Распознаватель путает знаки предсказуемо:
// V → «\», ² → «*», «?» или «3», ⅓ → «%», l → «|» или «1», π → «n» или «1m», √ теряется или становится «/» и «\/»,
// S → «5», «Sбок» → «5_6ok». Поэтому каждый знак образца допускает свои подмены, а цифры и буквы формулы — нет:
// «S = 2√3·a²» (октаэдр) и «S = 5√3·a²» (икосаэдр) остаются разными. Q — корень, который обязан быть, q — может пропасть;
// f — дробная черта, которая может пропасть; H — «h» под корнем, которое читается как «6» или теряется:
// формулу апофемы и образующей и так узнаёт остальное — «+(a/2)²» и «(r² + …».
const TOK = {
  V: '(?:[vy]|\\\\/?)', S: '[s5]{1,2}', B: '[s5]{1,2}_?[б6b][o0]{1,2}k', O: '[s5][o0]c[hk]', '=': '=+',
  a: '[a@]', b: '[bб6ь]', h: '[hп]', R: BIGR, l: '[l|!1i]', z: '[z2]',
  p: '(?:[пnлтmπ7]|1m|tt|nt)', q: '(?:\\\\/|j/|[v\\\\/√yдj]|)', Q: '(?:\\\\/|j/|[v\\\\/√yдj])', H: '[hп6]?', t: '(?:1/?3|%|y)', '^': '[²³23?*°®]{0,2}',
  '/': '[/\\\\[|]', f: '[/\\\\[|]?', '(': '[(\\[{]?', ')': '[)\\]}]?', '+': '\\+', '<': '[≤<=]',
  '0': '[0o]', '1': '[1l|i]', '2': '[2z]', '3': '[3з]', '5': '[5s]', '6': '[6бb]',
};
const shape = t => t.split('').map(ch => TOK[ch] ?? ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
FORMULAS.push(...[
  ['cube', 'V = a³', 'V=a', `[3³°®](?!${ROOT}?\\d|[bб6ьch(])`], ['cube', 'V = (2a)³ = 8a³', 'V=(2a)^=8a'], ['cube', 'S = 6·(2a)² = 24a²', 'S=6(2a)^=24a'],
  ['box', 'V = abc', 'V=abc'], ['box', 'S = 2(ab + bc + ac)', 'S=2(ab+bc+ac'],
  ['prism3', 'V = √3/4·a²h', '=q3/4a^h'], ['prism3', 'S = √3/2·a² + 3ah', 'S=q3/2a^+3ah'], ['prism3', 'Sбок = 3ah', 'B=3ah'],
  ['pyramid', 'V = ⅓·a²h', 'V=ta^h'], ['pyramid', 'l = √(h² + (a/2)²)', '=q(H^+(a/2)'], ['pyramid', 'Sбок = 2al', 'B=2al'],
  ['pyramid', 'S = a² + 2al', 'S=a^+2al'], ['pyramid', 'S = a² + 2a·√(h² + a²/4)', 'S=a^+2aq(h^+a^/4)'],
  ['pyr3', 'V = √3/12·a²h', '=q3/12a^h'], ['pyr3', 'S = √3/4·a² + 3/2·a·√(h² + a²/12)', 'S=q3/4a^+3/2aq(h^+a^/12)'],
  ['tetra', 'S = √3·a²', 'S=Q3a'], ['tetra', 'h = a√6/3', 'h=aQ6/3'], ['tetra', 'V = a³√2/12', 'V=a^Q2/12'],
  ['octa', 'S = 2√3·a²', 'S=2Q3a'], ['octa', 'V = (√2/3)·a³', 'V=(Q2/3)a'], ['octa', 'V = a³√2/3', 'V=a^Q2/3', '(?!\\d)'],
  ['octa', 'V = 4/3·a³', 'V=4/3a', '(?![bб6ьc])'], ['octa', 'S = 4√3·a²', 'S=4Q3a'],
  ['dodeca', 'S = 3√(25 + 10√5)·a²', 'S=3q(25+10q5)a'], ['dodeca', 'V = (15 + 7√5)/4·a³', '(15+7q5)f4'],
  ['icosa', 'S = 5√3·a²', 'S=5Q3a'], ['icosa', 'V = 5(3 + √5)/12·a³', 'V=5(3+q5)f12a'],
  ['cylinder', 'V = πr²h', 'V=pr^h'], ['cylinder', 'Sбок = 2πrh', 'B=2prh'],
  ['cone', 'V = ⅓πr²h', 'V=tpr^h'], ['cone', 'l = √(r² + h²)', 'l=q(r^+H^)'], ['cone', 'S = πr(r + l)', 'S=pr(r+l)'],
  ['sphere', 'V = 4/3·πR³', 'V=(4/3)p', '(?![a@][bб6ьc])'], ['sphere', 'x² + y² + z² = R²', 'x^+y^+z^<R'],
  ['frustum', 'V = ⅓πh(R² + Rr + r²)', '(R^+Rr+r'], ['torus', 'V = 2π²Rr²', 'V=2p^Rr'], ['torus', 'S = 4π²Rr', 'S=4p^Rr'], ['torus', '(√(x² + y²) − R)² + z² ≤ r²', 'y^)R)^+z^<'],
  ['ellipsoid', 'V = 4/3·πabc', 'V=4/3pabc'], ['ellipsoid', 'x²/a² + y²/b² + z²/c² = 1', 'x^fa^+y^fb'],
].map(([key, pretty, t, tail = '']) => ({ key, pretty, re: new RegExp(shape(t) + tail), strong: true })));

const LAT = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', к: 'k', м: 'm', н: 'h', т: 't', ё: 'e', г: 'r' };
const CYR = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м' };
const flat = t => t.toLowerCase().replace(/⅓/g, '1/3').replace(/[а-яё]/g, ch => LAT[ch] ?? ch).replace(/[$§]/g, 's')
  .replace(/([a-z)])[?*’'](?![a-z0-9])/g, '$1²').replace(/[\s·•×.,:;'"`«»\-–—]/g, '');
// Для поиска слов: латинские «двойники» внутри русских слов → кириллица, перенос слова через строку склеиваем.
const words = t => t.toLowerCase().replace(/ё/g, 'е').replace(/([а-я])[-­]\s*\n\s*([а-я])/g, '$1$2')
  .replace(/[a-z]+/g, w => /[а-я]/.test(t) ? w.replace(/[acepoxykm]/g, ch => CYR[ch]) : w);

// Уверенность Tesseract (0–100) для чисел в тексте: мусор с края листа читается как «1» с низкой уверенностью.
function confidence(text, list) {
  const spans = [];
  let at = 0;
  for (const w of list || []) {
    if (!/\d/.test(w.text)) continue;
    const t = w.text.toLowerCase(), i = text.indexOf(t, at);
    if (i < 0 || i - at > 400) continue;
    spans.push([i, i + t.length, w.confidence]);
    at = i + t.length;
  }
  return pos => spans.find(([s, e]) => pos >= s && pos < e)?.[2] ?? 60;
}

// ---------- числа из условий задач ----------
// После единицы может сразу идти «и»: Tesseract склеивает «3 см и 7 см» в «3 сми 7 см».
const N = '(?<![a-zа-зй-я\\\\/√^])(\\d+(?:[.,]\\d+)?)\\s*(?:(мм|см|дм|м)(?![а-зй-я]))?(?!\\s*раз)';
const SEP = '\\s*(?:,|и|;)\\s*(?:и\\s*)?';
const GAPN = '[^\\d=.;:]{0,45}?';   // между словом и числом нет «=» и конца фразы: «ребро куба. d = a√3» — не ребро 3
const UNIT = { мм: 0.1, см: 1, дм: 10, м: 100 };
const num = (v, u) => +v.replace(',', '.') * (UNIT[u] ?? 1);
const Q = [
  ['abc', `(?:измерени|р[её]бр)${END}${GAPN}${N}${SEP}${N}${SEP}${N}`],
  ['RR', `радиус[ыа]?\\s+оснований${GAPN}${N}${SEP}${N}`],
  ['side', `сторон${END}\\s+основани${END}${GAPN}${N}`],
  ['D', `(?<![а-я])диаметр${END}${GAPN}${N}`],
  ['r', `(?<![а-я])радиус${END}${GAPN}${N}`],
  ['h', `(?<![а-я])высот${END}${GAPN}${N}`],
  ['l', `образующ${END}${GAPN}${N}`],
  ['edge', `(?<![а-я])р[её]бр${END}${GAPN}${N}`],
].map(([k, re]) => [k, new RegExp(re, 'd')]);
function quants(t, confAt) {
  const q = { c: {} };
  // Цифра, прочитанная как буква, прямо перед единицей: «3 смибсм» — это «3 см и 6 см». Длина текста не меняется.
  t = t.replace(/(?<=[\d\s,]|и)[бз](?=\s*(?:мм|см|дм)(?![а-зй-я]))/g, ch => (ch === 'б' ? '6' : '3'));
  for (const [k, re] of Q) {
    const m = re.exec(t);
    if (!m) continue;
    q.c[k] = Math.min(...[1, 3, 5].filter(i => m[i] != null).map(i => confAt(m.indices[i][0])));
    if (k === 'abc') q.abc = [num(m[1], m[2]), num(m[3], m[4]), num(m[5], m[6])];
    else if (k === 'RR') q.RR = [num(m[1], m[2]), num(m[3], m[4])].sort((a, b) => b - a);
    else q[k] = num(m[1], m[2]);
  }
  return q;
}

// Числа задачи → параметры карточки конструктора. null, если чисел для этого тела не хватает.
function params(key, q) {
  const rk = q.r != null ? 'r' : 'D', r = q.r ?? (q.D != null ? q.D / 2 : null);
  const hk = q.h != null ? 'h' : 'l', h = q.h ?? (q.l != null && r != null && q.l > r ? Math.sqrt(q.l ** 2 - r ** 2) : null);
  const ak = q.side != null ? 'side' : 'edge', a = q[ak];
  const P = (o, ks, note = '') => Object.values(o).every(v => v > 0 && Number.isFinite(v)) ? { p: o, note, conf: Math.min(100, ...ks.map(k => q.c[k] ?? 60)) } : null;
  switch (key) {
    case 'cylinder': return r != null && h != null ? P({ r, h }, [rk, hk]) : null;
    case 'cone': return r != null && h != null ? P({ r, h }, [rk, hk], q.h == null ? 'высота найдена по образующей: h = √(l² − r²)' : '') : null;
    case 'sphere': return r != null ? P({ R: r }, [rk]) : null;
    case 'frustum': return q.RR && q.h != null ? P({ R: q.RR[0], r: q.RR[1], h: q.h }, ['RR', 'h']) : null;
    case 'cube': { const ek = q.edge != null ? 'edge' : 'side', e = q[ek]; return e != null ? P({ a: e / 2 }, [ek], `ребро ${fmt(e)} см, в формуле a — половина ребра`) : null; }
    case 'box': return q.abc ? P({ a: q.abc[0], b: q.abc[1], c: q.abc[2] }, ['abc']) : null;
    case 'prism4': return a != null && h != null ? P({ a, b: a, c: h }, [ak, hk]) : null;
    case 'prism3': case 'prism': return a != null && h != null ? P({ a, h }, [ak, hk]) : null;
    case 'pyr3': case 'pyramid': return q.side != null && q.h != null ? P({ a: q.side, h: q.h }, ['side', 'h']) : null;
    default: return null;
  }
}
const paramText = p => Object.entries(p).map(([k, v]) => `${k} = ${fmt(v)} см`).join(', ');
// Чем точнее название, тем вероятнее, что оно прочитано верно: «уссчённого конуса» — это всё равно усечённый конус.
const SPEC = { frustum: 2, prism3: 2, prism4: 2, pyr3: 2, box: 2 };

// ---------- разбор текста ----------
// Текст делим на задачи по номерам в начале строки («512. Радиус…»). Тело задачи — первое названное в ней.
// passes: [{ text, words }] — результаты проходов Tesseract; одна и та же задача из разных проходов сводится в одну находку.
function analyze(passes) {
  const hits = new Map(), tasks = new Map();
  const add = (key, id, extra) => {
    const b = byKey[key];
    const h = hits.get(id) || { key, name: b.name, ev: new Set(), pos: 2, fpos: 2, p: null, note: '', task: '', txt: '' };
    if (extra.ev) h.ev.add(extra.ev);
    if (extra.pos != null) h.pos = Math.min(h.pos, extra.pos);
    if (extra.fpos != null) h.fpos = Math.min(h.fpos, extra.fpos);
    for (const k of ['p', 'note', 'task', 'txt']) if (extra[k] && !h[k]) h[k] = extra[k];
    hits.set(id, h);
  };
  for (const [pi, pass] of passes.entries()) {
    const text = words(pass.text), len = Math.max(1, text.length), confAt = confidence(text, pass.words);
    const chunks = [];
    // Номер задачи: «512.», «Задача 12.», «№ 7.». Перед ним бывает мусор с края листа: «1 517. Ребро куба…».
    // «Ответ:» и заголовок «Формула 3.» задачу заканчивают: следующая формула — уже не её условие.
    const re = /(^|\n)\s*(?:(?:формула\s*\d{1,4}\s*[.)]|ответ\s*[:.])|(?:\S{1,2}\s+(?=(?:задача\s*|№\s*)?\d{1,4}\s*[.)]\s))?(?:задача\s*|№\s*)?(\d{1,4})\s*[.)]\s+(?=[а-яa-z(]))/g;
    let m, last = 0, lastNo = '';
    while ((m = re.exec(text))) { chunks.push([last, m.index, lastNo]); last = m.index; lastNo = m[2] || ''; }
    chunks.push([last, text.length, lastNo]);
    // «§ 23. Объёмы тел» — номер параграфа, а не задачи: в задаче что-то просят найти или даны числа с единицами.
    const ASK = /найд|вычисл|определ|докаж|чему\s+равн|сколько|постро|\d\s*(?:мм|см|дм|м)(?![а-зй-я])/;
    for (const [s, e, n] of chunks) {
      let chunk = text.slice(s, e);
      const no = n && ASK.test(chunk) ? n : '';
      const found = [];
      for (const b of BODIES) {
        chunk = chunk.replace(b.words, (w, i) => { found.push({ b, i, w }); return ' '.repeat(w.length); });
      }
      if (!found.length) continue;
      found.sort((x, y) => x.i - y.i);
      const q = quants(text.slice(s, e), i => confAt(s + i));
      const first = found[0], seen = new Set();
      for (const f of found) {
        // В одной задаче «треугольной призмы … высота призмы» — одна призма, а не две.
        if (no) { if (seen.has(fam(f.b.key))) continue; seen.add(fam(f.b.key)); }
        const pos = (s + f.i) / len, ev = `слово «${f.w.trim().replace(/\s+/g, ' ')}»`;
        if (f === first && no) {
          const id = `${no}|${fam(f.b.key)}`;
          if (!tasks.has(id)) tasks.set(id, []);
          tasks.get(id).push({ key: f.b.key, pr: params(f.b.key, q), ev, pos, no, pi, txt: text.slice(s, e) });
        } else if (f === first) {
          const pr = params(f.b.key, q);
          add(f.b.key, pr ? `${f.b.key}|${JSON.stringify(pr.p)}` : f.b.key, { ev, pos, p: pr?.p, note: pr?.note, txt: text.slice(s, e) });
        } else add(f.b.key, f.b.key, { ev, pos });
      }
    }
    const fl = flat(pass.text);
    for (const f of FORMULAS) {
      const fm = fl.match(f.re);
      if (!fm) continue;
      if (f.strong || hits.has(f.key)) add(f.key, f.key, { ev: `формула ${f.pretty}`, fpos: fm.index / Math.max(1, fl.length) });
    }
  }
  // Один проход прочёл «Задача 11.», другой — «Задача 1.»: то же тело на том же месте страницы и ни разу в одном проходе — одна задача.
  // Оставляем номер, который видели чаще, при равенстве — длинный: цифру OCR чаще теряет, чем добавляет.
  const avg = c => c.reduce((s, x) => s + x.pos, 0) / c.length;
  for (const [id, cands] of [...tasks]) {
    if (!tasks.has(id)) continue;
    for (const [id2, c2] of [...tasks]) {
      if (id2 === id || !tasks.has(id2) || fam(cands[0].key) !== fam(c2[0].key) || Math.abs(avg(cands) - avg(c2)) > 0.03) continue;
      if (cands.some(x => c2.some(y => y.pi === x.pi))) continue;
      const [keep, drop] = c2.length > cands.length || (c2.length === cands.length && c2[0].no.length > cands[0].no.length) ? [id2, id] : [id, id2];
      tasks.get(keep).push(...tasks.get(drop).map(c => ({ ...c, no: tasks.get(keep)[0].no })));
      tasks.delete(drop);
      if (drop === id) break;
    }
  }
  // Задача, прочитанная в нескольких проходах: самое точное название тела, затем вариант с числами, затем самые уверенные числа.
  for (const [id, cands] of tasks) {
    const best = cands.slice().sort((a, b) => (SPEC[b.key] || 1) - (SPEC[a.key] || 1) || !!b.pr - !!a.pr || (b.pr?.conf ?? 0) - (a.pr?.conf ?? 0))[0];
    add(best.key, 'task' + id, { p: best.pr?.p, note: best.pr?.note, task: best.no, txt: best.txt });
    for (const c of cands) if (c.key === best.key) add(best.key, 'task' + id, { ev: c.ev, pos: c.pos });
  }
  // Если тело того же семейства уже есть как задача, общий вариант без чисел не нужен: найденную формулу записываем задаче.
  // «Призмы» в заголовке над задачами про правильную призму — это те же задачи.
  // Так же и с числами: один проход не прочёл номер «Задача 11.», но числа те же — это та же задача.
  for (const [id, h] of hits) {
    if (h.task) continue;
    const same = x => x.key === h.key && JSON.stringify(x.p) === JSON.stringify(h.p);
    const ts = h.p ? [...hits.values()].filter(x => x.task && same(x)) : [...hits.values()].filter(x => (x.p || x.task) && fam(x.key) === fam(h.key));
    const t = ts.find(x => x.key === h.key) || ts[0];
    if (!t) continue;
    for (const e of h.ev) if (e.startsWith('формула')) t.ev.add(e);
    hits.delete(id);
  }
  // Порядок — как на странице: по первому слову, а если тело найдено только по формуле — по месту формулы.
  return [...hits.values()].sort((a, b) => (a.pos < 2 ? a.pos : a.fpos) - (b.pos < 2 ? b.pos : b.fpos));
}

// Куда ведёт находка: с числами — в конструктор с этими размерами; без чисел — к готовой модели (сечения, развёртка), если она есть.
function targets(h) {
  const b = byKey[h.key];
  const cardQ = b.card ? 'c=' + b.card + (h.p ? '&' + Object.entries(h.p).map(([k, v]) => `p.${k}=${+v.toFixed(2)}`).join('&') : '') : null;
  const main = b.main && window.MODELS[b.main] ? '#' + b.main : null;
  const solve = window.SOLVE?.route(h, h.txt || h.read);
  if (h.route) return { go: h.route, alt: main, altText: 'Готовая модель', solve: true };
  if (solve) return { go: solve, alt: '#formula?' + cardQ, altText: 'Открыть в конструкторе', solve: true };
  if (h.p && cardQ) return { go: '#formula?' + cardQ, alt: main, altText: 'Готовая модель с сечениями' };
  if (main) return { go: main, alt: cardQ ? '#formula?' + cardQ : null, altText: 'Построить по формуле' };
  return { go: '#formula?' + cardQ, alt: null };
}

// ---------- картинка ----------
async function bitmap(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { return createImageBitmap(blob); }
}
// Два прохода с разной подготовкой: каждый что-то пропускает, вместе находят больше.
const PASSES = [{ long: 2000, bin: false }, { long: 1400, bin: true }];
function prepare(bmp, { long, bin }) {
  const k = Math.min(4, long / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), p = d.data, n = w * h, y = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) y[i] = 0.3 * p[4 * i] + 0.59 * p[4 * i + 1] + 0.11 * p[4 * i + 2];
  // Светлый текст на тёмном фоне (экран в тёмной теме, мел на доске): фона больше всего, и он ближе к тёмному краю.
  // Переворачиваем яркость — распознаватель и порог ниже рассчитаны на тёмный текст по светлому. Бумагу это не трогает.
  {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[y[i]]++;
    const at = q => { let v = 0, acc = 0; while (v < 255 && (acc += hist[v]) < n * q) v++; return v; };
    const lo = at(0.03), mid = at(0.5), hi = at(0.97);
    if (hi - lo > 40 && mid - lo < hi - mid) for (let i = 0; i < n; i++) y[i] = 255 - y[i];
  }
  let out = y;
  if (bin) {
    // Порог по среднему в окрестности: тень от руки и неровный свет не превращаются в чёрные пятна.
    const r = Math.max(8, Math.round(Math.max(w, h) / 50)), S = new Float64Array((w + 1) * (h + 1));
    for (let j = 0; j < h; j++) for (let i = 0, row = 0; i < w; i++) { row += y[j * w + i]; S[(j + 1) * (w + 1) + i + 1] = S[j * (w + 1) + i + 1] + row; }
    out = new Uint8ClampedArray(n);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x0 = Math.max(0, i - r), x1 = Math.min(w, i + r + 1), y0 = Math.max(0, j - r), y1 = Math.min(h, j + r + 1);
      const mean = (S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      out[j * w + i] = y[j * w + i] < mean * 0.86 - 4 ? 0 : 255;
    }
  } else {
    // Растягиваем контраст: серая бумага → белая, серый шрифт → чёрный.
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[y[i]]++;
    let lo = 0, hi = 255, acc = 0;
    while (lo < 255 && (acc += hist[lo]) < n * 0.01) lo++;
    acc = 0;
    while (hi > 0 && (acc += hist[hi]) < n * 0.02) hi--;
    if (hi - lo > 20) { out = new Uint8ClampedArray(n); for (let i = 0; i < n; i++) out[i] = (y[i] - lo) * 255 / (hi - lo); }
  }
  for (let i = 0; i < n; i++) p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = out[i];
  g.putImageData(d, 0, 0);
  return c;
}

// ---------- Tesseract ----------
const T = { workers: [], loading: [], psm: [], onProgress: null, seq: 0, img: null };
function loadScript(src) {
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('script')); document.head.append(s); });
}
// Распознавателей может быть два: живой сканер читает две подготовки одного кадра одновременно, каждую своим.
function getWorker(i = 0) {
  if (T.workers[i]) return Promise.resolve(T.workers[i]);
  if (T.loading[i]) return T.loading[i];
  const p = T.loading[i] = (async () => {
    if (!window.Tesseract) await loadScript(TESS);
    const w = await window.Tesseract.createWorker(['rus', 'eng'], 1, i ? {} : { logger: m => T.onProgress?.(m) });
    if (T.loading[i] !== p) { w.terminate(); throw new Error('dropped'); }   // пока загружался, сканер закрыли
    T.psm[i] = '6';
    return (T.workers[i] = w);
  })().catch(e => { if (T.loading[i] === p) T.loading[i] = null; throw e; });
  return p;
}
// Второй распознаватель нужен только живому сканеру: закрыли его — освобождаем память телефона.
function dropWorker(i) {
  const p = T.loading[i];
  T.workers[i] = T.loading[i] = null;
  p?.then(w => w.terminate(), () => {});
}
// Режим разбора страницы Tesseract: у Tesseract.js по умолчанию 6 (один блок текста). На наших снимках он читает лучше,
// чем автоматический 3: тот теряет куски страницы с колонками. Оставлен параметр, чтобы сравнивать режимы.
async function read(image, psm, i = 0) {
  const worker = await getWorker(i);
  if (T.psm[i] !== psm) { await worker.setParameters({ tessedit_pageseg_mode: psm }); T.psm[i] = psm; }
  return worker.recognize(image);
}

// ---------- окно ----------
function setBar(v) { $('bookBar').style.width = `${Math.round(v * 100)}%`; }
function say(msg) { $('bookMsg').textContent = msg; }

async function scan(blob) {
  const seq = ++T.seq, alive = () => seq === T.seq && $('book').open;
  if (T.img) URL.revokeObjectURL(T.img);
  T.img = URL.createObjectURL(blob);
  $('bookImg').src = T.img;
  $('bookRun').hidden = false;
  $('bookHits').innerHTML = '';
  $('bookText').hidden = true;
  setBar(0.02);
  const texts = [];
  if (window.OCR && await scanOCR(blob, alive)) return;
  if (await window.AI?.get() && await scanAI(blob, alive)) return;   // сервер ИИ недоступен — читаем сами, Tesseract'ом
  try {
    say('Готовлю распознаватель… В первый раз он скачивает около 7 МБ, потом работает и без интернета.');
    let pass = 0;
    T.onProgress = m => {
      if (!alive()) return;
      if (m.status === 'recognizing text') { setBar((pass + m.progress) / PASSES.length); say(pass ? 'Перечитываю страницу ещё раз, чтобы найти больше…' : 'Читаю страницу…'); }
      else if (/load|initiali/.test(m.status) && !pass) say('Загружаю распознаватель…');
    };
    await getWorker();
    const bmp = await bitmap(blob);
    for (; pass < PASSES.length; pass++) {
      if (!alive()) return;
      const { data } = await read(prepare(bmp, PASSES[pass]), '6');
      if (!alive()) return;
      texts.push({ text: data.text, words: data.words });
      showHits(analyze(texts), pass === PASSES.length - 1);
      showText(texts);
    }
    bmp.close?.();
    setBar(1);
  } catch (e) {
    if (!alive()) return;
    console.error(e);
    say(navigator.onLine ? 'Не получилось распознать страницу. Попробуйте ещё раз.' : 'Для первого запуска нужен интернет: распознаватель ещё не скачан.');
  }
}

// Страницу читает модель в телефоне, строка за строкой. false — не загрузилась или ничего не нашла.
async function scanOCR(blob, alive) {
  try {
    say(window.OCR.ready ? 'Читаю страницу…' : 'Готовлю распознаватель… В первый раз он скачивает около 10 МБ, потом берётся из памяти телефона.');
    await window.OCR.load();
    if (!alive()) return true;
    say('Читаю страницу…');
    const bmp = await bitmap(blob), res = await window.OCR.readPage(bmp, v => alive() && setBar(v), alive);
    bmp.close?.();
    if (!alive()) return true;
    const all = withLabs(res.hits, res.text);
    if (!all.length) { setBar(0.02); return false; }
    showHits(all, true);
    $('bookText').hidden = false;
    $('bookText').querySelector('pre').textContent = res.text;
    setBar(1);
    return true;
  } catch (e) { console.error(e); return !alive(); }
}

// Страницу читает ИИ на нашем сервере: одно фото — один запрос, ответ — список тел и задач в том же виде, что у Tesseract.
// false — сервер недоступен, и страницу надо прочитать Tesseract'ом.
async function scanAI(blob, alive) {
  say('ИИ читает страницу… Обычно это 5–20 секунд.');
  let v = 0.05;
  const tick = setInterval(() => { if (alive()) setBar(v = Math.min(0.9, v + (0.9 - v) * 0.06)); }, 500);
  try {
    const { hits, read } = await window.AI.readPage(blob);
    if (!alive()) return true;
    showHits(withLabs(hits, read), true);
    $('bookText').hidden = !read;
    $('bookText').querySelector('pre').textContent = read;
    setBar(1);
  } catch (e) {
    if (!alive()) return true;
    console.error(e);
    const w = window.AI.why(e);
    if (w.off) { setBar(0.02); return false; }
    say(w.msg || 'Не получилось распознать страницу. Попробуйте ещё раз.');
  } finally { clearInterval(tick); }
  return true;
}

// Задачи на сечения, углы и расстояния узнаём по условию (labs.js).
function withLabs(hits, text) {
  const out = hits.slice(); for (const part of String(text || '').split(/\n(?=\s*(?:задача\s*|№\s*)?\d{1,4}\s*[.)])/i)) { const l = window.LAB?.fromText(part); if (l && !out.some(h => h.route === l.route)) out.unshift({ key: { pyr4: 'pyramid', prism6: 'prism' }[l.key] || (byKey[l.key] ? l.key : 'pyramid'), name: l.name, route: l.route, p: null, note: 'построение и решение по шагам', task: '', ev: new Set(['условие задачи']), pos: 0, fpos: 0 }); }
  return out;
}

function showHits(hits, done) {
  const box = $('bookHits');
  if (!hits.length) {
    box.innerHTML = '';
    say(done ? 'Не нашёл знакомых тел и формул. Снимите страницу ровнее и ближе, при хорошем свете, или выберите фигуру в библиотеке.' : 'Читаю страницу…');
    return;
  }
  say(done ? `Нашёл: ${hits.length}. Нажмите на фигуру, чтобы построить её и поставить на стол в AR.` : `Нашёл: ${hits.length}. Перечитываю страницу, чтобы найти больше…`);
  box.innerHTML = `<ul class="book-hits">${hits.map(h => {
    const t = targets(h);
    return `<li><button type="button" class="book-hit" data-go="${esc(t.go)}" data-name="${esc(h.name)}" data-p="${esc(h.p ? paramText(h.p) : '')}">` +
      `<b>${esc(h.name)}</b>${h.p || h.task ? `<span>${esc([h.p ? paramText(h.p) : '', h.task ? `задача ${h.task}` : ''].filter(Boolean).join(' · '))}</span>` : ''}` +
      `${h.note ? `<span>${esc(h.note)}</span>` : ''}<small>Нашёл: ${esc([...h.ev].slice(0, 3).join(', '))}</small></button>` +
      (t.alt && t.alt !== t.go ? `<button type="button" class="fx-link book-alt" data-go="${esc(t.alt)}" data-name="${esc(h.name)}">${esc(t.altText)}</button>` : '') + '</li>';
  }).join('')}</ul>`;
}

function showText(texts) {
  const d = $('bookText');
  d.hidden = false;
  d.querySelector('pre').textContent = texts.map((t, i) => `— проход ${i + 1} —\n${t.text.trim()}`).join('\n\n');
}

function go(target, name, p) {
  if ($('book').open) $('book').close();
  navigator.vibrate?.(40);
  if (target.startsWith('#solve')) window.SOLVE.note(`Из задачи: «${name}»${p ? `, ${p}` : ''}. Проверьте числа по условию.`);
  if (target.startsWith('#formula')) {
    window.FORMULA.go(target.split('?')[1] || '', `Найдено в учебнике: «${name}»${p ? `, ${p}` : ''}. Нажмите «Смотреть в AR», чтобы поставить фигуру на стол.`);
  } else { location.hash = target; window.FORMULA.showViewer(); }
}

function open() {
  const d = $('book');
  if (!d.open) d.showModal();
  (window.OCR ? window.OCR.load() : getWorker()).catch(() => getWorker().catch(() => {}));   // начинаем скачивать распознаватель, пока ученик целится камерой
}

$('bookCam').addEventListener('click', () => $('bookCamIn').click());
$('bookPick').addEventListener('click', () => $('bookFileIn').click());
for (const id of ['bookCamIn', 'bookFileIn']) $(id).addEventListener('change', e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) scan(f); });
$('bookHits').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go, b.dataset.name, b.dataset.p); });
$('bookClose').addEventListener('click', () => $('book').close());
$('book').addEventListener('close', () => { T.seq++; });

window.TEXTBOOK = { open, scan, analyze, flat, targets, go, read, prepare, getWorker, dropWorker, paramText, params, byKey, fam,
  set onProgress(fn) { T.onProgress = fn; } };
}

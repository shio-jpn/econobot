/* 簿記2級 仕訳道場 — 画面に依存しない中身(ブラウザと node の試験の両方で動く)
   1. 問題を作る(論点 + 乱数)  2. 採点とミスの分類  3. 電卓  4. 忘却曲線  5. 受験日からの逆算 */
(function (root) {
  'use strict';
  var DAY = 86400000, B = root.BOKI || (typeof globalThis !== 'undefined' && globalThis.BOKI);
  var SWITCH = new Date(2027, 3, 1).getTime();          // 2027年4月1日から新しい出題区分表

  /* ---------- 1. 問題を作る ---------- */
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(a, f) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(f() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  /* scope: '26' / '27' / 'both'。turn: その論点を何回目に解くか(r.k が順番に回る) */
  function build(p, seed, turn, scope) {
    var f = rng(seed), usedV = false, v = p.v || (scope === 'both' ? (f() < 0.5 ? '26' : '27') : scope), off = Math.floor(rng(hash(p.id))() * 1000);
    var bank = f() < 0.6 ? '普通預金' : '当座預金';
    var r = {
      n: function (lo, hi, st) { return lo + Math.floor(f() * (Math.floor((hi - lo) / st + 1e-9) + 1)) * st; },
      p: function (a) { return a[Math.floor(f() * a.length)]; },
      k: function (n) { return (turn + off) % n; },
      s: function (a) { return shuffle(a, f); }, b: bank
    };
    Object.defineProperty(r, 'v', { get: function () { usedV = true; return v; } });
    var q = p.gen(r);
    q.id = p.id; q.seed = seed; q.turn = turn; q.v = p.v || (usedV ? v : '');
    if (q.type === 'j') {
      q.d = merge(q.d); q.c = merge(q.c);
      var must = []; q.d.concat(q.c).forEach(function (l) { if (must.indexOf(l[0]) < 0) must.push(l[0]); });
      var more = q.x.filter(function (a, i) { return must.indexOf(a) < 0 && q.x.indexOf(a) === i; });
      q.cand = shuffle(must.concat(shuffle(more, f).slice(0, Math.max(4, 9 - must.length))), f);
    }
    if (q.type === 'm') q.f.forEach(function (x) { x[1] = +x[1].toFixed(6); });
    if (q.type === 's') { q.a = q.o[0]; q.o = shuffle(q.o, f); }
    if (q.ans) {   // 総合問題。f = 答える欄だけを並べたもの
      q.f = []; q.type = 'b'; q.pt = p.pt;
      q.ans.forEach(function (s) { s.c.forEach(function (x) { if (!x.o) x.a = +x.a.toFixed(6); if (!x.g) { x.i = q.f.length; q.f.push([x.l, x.a, '', x.o, s.h]); } }); });
      q.js.forEach(function (j) { if (j.d) { j.d = merge(j.d); j.c = merge(j.c); } });
    }
    return q;
  }
  function hash(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function merge(ls) { var o = [], m = {}; ls.forEach(function (l) { if (!l[0]) return; if (m[l[0]]) m[l[0]][1] = +(m[l[0]][1] + (l[1] || 0)).toFixed(6); else { m[l[0]] = [l[0], +(l[1] || 0).toFixed(6)]; o.push(m[l[0]]); } }); return o; }
  function inScope(p, scope) { return !p.v || scope === 'both' || p.v === scope; }
  function scopeOf(st) { return st.exam ? (st.exam >= SWITCH ? '27' : '26') : (st.scope || 'both'); }

  /* ---------- 2. 採点とミスの分類 ----------
     kind: ok / careless(わかっていたのに落とした) / know(科目や貸借がわかっていない) */
  var CTYPE = { period: '月割り・日割り', tax: '税の計算', digit: '桁の間違い', cond: '条件の読み落とし', omit: '入れ忘れ', calc: '計算・写し間違い' };
  function sum(ls) { return ls.reduce(function (s, l) { return s + (l[1] || 0); }, 0); }
  function near(a, b) { return Math.abs(a - b) < 0.005; }
  function typeOfTrap(w) { return /月割り|日割り|月数|1年分|1か月ずれ|か月/.test(w) ? 'period' : /税/.test(w) ? 'tax' : 'cond'; }
  function whyAmount(q, got, want) {                    // 違う金額から、間違え方を推定する
    for (var i = 0; i < q.tr.length; i++) if (near(q.tr[i][0], got) && !near(got, want)) return { t: typeOfTrap(q.tr[i][1]), w: q.tr[i][1] };
    if (!got) return { t: 'omit', w: '金額が入っていません' };
    for (var e = 1; e <= 3; e++) if (near(got, want * Math.pow(10, e)) || near(got * Math.pow(10, e), want)) return { t: 'digit', w: '桁が' + e + 'つ違います' };
    if (near(got, want * 1.1) || near(got * 1.1, want)) return { t: 'tax', w: '税込と税抜を取り違えています' };
    for (var m = 1; m < 12; m++) if (near(got * m / 12, want) || near(want * m / 12, got)) return { t: 'period', w: '月割りの月数を確かめてください' };
    if (Number.isInteger(got) && Number.isInteger(want) && String(got).length === String(want).length && String(got).split('').sort().join() === String(want).split('').sort().join()) return { t: 'calc', w: '数字の順番が入れ替わっています' };
    return { t: 'calc', w: '金額が違います' };
  }
  function grade(q, ans) {
    var why = [];
    if (q.type === 's') return ans === q.a ? { ok: true, kind: 'ok', why: [] } : { ok: false, kind: 'know', why: ['正解は「' + q.a + '」'] };
    if (q.type === 'm') {
      var ts = [], bad = 0;
      q.f.forEach(function (f, i) { if (ans[i] == null || !near(ans[i], f[1])) { bad++; var x = whyAmount(q, ans[i] || 0, f[1]); ts.push(x.t); why.push(f[0] + ': ' + x.w); } });
      if (!bad) return { ok: true, kind: 'ok', why: [] };
      var known = ts.filter(function (t) { return t !== 'calc' && t !== 'omit'; })[0];   // 計算問題は、間違え方が特定できた時だけケアレスとみなす
      return known && bad < Math.max(2, q.f.length) ? { ok: false, kind: 'careless', type: known, why: why } : { ok: false, kind: 'know', why: why };
    }
    var d = merge(ans.d), c = merge(ans.c), key = function (ls) { return ls.map(function (l) { return l[0]; }).sort().join('|'); };
    var same = key(d) === key(q.d) && key(c) === key(q.c);
    if (same) {
      var types = [];
      [[d, q.d, '借方'], [c, q.c, '貸方']].forEach(function (s) { s[1].forEach(function (w) { var g = s[0].filter(function (l) { return l[0] === w[0]; })[0]; if (!near(g[1], w[1])) { var x = whyAmount(q, g[1], w[1]); types.push(x.t); why.push(s[2] + '「' + w[0] + '」: ' + x.w); } }); });
      if (!types.length) return { ok: true, kind: 'ok', why: [] };
      return { ok: false, kind: 'careless', type: types.filter(function (t) { return t !== 'calc'; })[0] || 'calc', why: why };
    }
    if (key(d) === key(q.c) && key(c) === key(q.d)) return { ok: false, kind: 'know', side: true, why: ['借方と貸方が反対です'] };
    var miss = [], extra = [];
    [[d, q.d, '借方'], [c, q.c, '貸方']].forEach(function (s) {
      s[1].forEach(function (w) { if (!s[0].some(function (l) { return l[0] === w[0]; })) miss.push([s[2], w[0]]); });
      s[0].forEach(function (g) { if (!s[1].some(function (l) { return l[0] === g[0]; })) extra.push([s[2], g[0]]); });
    });
    miss.forEach(function (m) { why.push(m[0] + 'に「' + m[1] + '」が必要です'); });
    extra.forEach(function (m) { why.push(m[0] + 'の「' + m[1] + '」は使いません'); });
    // 1行だけ抜けていて貸借も合っていない = 見直せば気づけた
    if (!extra.length && miss.length === 1 && d.length + c.length > 1 && !near(sum(d), sum(c))) return { ok: false, kind: 'careless', type: 'omit', why: why };
    return { ok: false, kind: 'know', why: why };
  }
  /* 総合問題: 欄ごとに採点して点(第2・3問 20点、第4問 16点、第5問 12点)に直す。全部合った時だけ満点 */
  function gradeBig(q, a) {
    var ok = q.f.map(function (f, i) { return a[i] != null && (f[3] ? a[i] === f[1] : near(a[i], f[1])); }), n = ok.filter(Boolean).length;
    return { ok: ok, n: n, s: Math.floor(q.pt * n / q.f.length) };
  }
  /* 総合問題の次の時期: 9割以上で間隔を広げ、届かない時は数日後にもう一度 */
  function nextBig(b, s, pt, now, exam) {
    b = b || { n: 0, iv: 0, h: [] };
    var iv = s >= pt * 0.9 ? Math.min(MAXIVL, b.iv >= 7 ? Math.round(b.iv * 2.2) : 7) : s >= pt * 0.7 ? 5 : 2, due = addDays(startOfDay(now), iv);
    if (exam && exam > now && due >= startOfDay(exam)) due = Math.max(addDays(startOfDay(now), 1), addDays(startOfDay(exam), -2));
    return { n: b.n + 1, iv: iv, due: due, t: now, h: b.h.concat(s).slice(-10) };
  }
  /* 答え合わせの前の見直し。正解かどうかは教えず、自分で気づける形の指摘だけ */
  function precheck(q, ans) {
    var w = [];
    if (q.type === 'm') { if (q.f.some(function (_, i) { return ans[i] == null; })) w.push('まだ入力していない欄があります'); return w; }
    if (q.type !== 'j') return w;
    var a = ans.d.concat(ans.c);
    if (a.some(function (l) { return l[0] && !l[1]; })) w.push('金額が入っていない行があります');
    if (a.some(function (l) { return !l[0] && l[1]; })) w.push('科目が入っていない行があります');
    if (!near(sum(ans.d), sum(ans.c))) w.push('借方と貸方の合計が ' + B.F(Math.abs(sum(ans.d) - sum(ans.c))) + ' 違います');
    return w;
  }

  /* ---------- 3. 電卓 ----------
     式をそのまま計算する(× ÷ が先、かっこ可)。% は「÷100」。途中の小数の誤差は丸める。間違った式は null */
  function calc(s) {
    var t = String(s).replace(/[,\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').match(/\d+\.?\d*|\.\d+|[-+*/()%]/g), i = 0;
    if (!t || t.join('') !== String(s).replace(/[,\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-')) return null;
    function expr() { var x = term(); while (t[i] === '+' || t[i] === '-') { var o = t[i++], y = term(); x = o === '+' ? x + y : x - y; } return x; }
    function term() { var x = post(); while (t[i] === '*' || t[i] === '/') { var o = t[i++], y = post(); if (o === '/' && y === 0) throw 0; x = o === '*' ? x * y : x / y; } return x; }
    function post() { var x = atom(); while (t[i] === '%') { x /= 100; i++; } return x; }
    function atom() {
      var k = t[i++];
      if (k === '(') { var x = expr(); if (t[i] === ')') i++; else if (i < t.length) throw 0; return x; }   // 閉じかっこの付け忘れは許す
      if (k === '-') return -post();
      if (k == null || !/^[\d.]/.test(k)) throw 0;
      return parseFloat(k);
    }
    try { var v = expr(); if (i < t.length || !isFinite(v)) return null; return Math.round(v * 1e6) / 1e6; } catch (e) { return null; }
  }

  /* ---------- 4. 忘却曲線 ----------
     s = 安定度(日): 思い出せる確率が90%に下がるまでの日数 / d = 難しさ(1〜10)。FSRS-5 の公開されている式と既定値(半年英語と同じ)。
     結果 res: 1=わかっていない / 2=まぐれ・ヒントを見た / 3=できた / 4=余裕 / 'c'=ケアレスミス */
  var FW = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
  var MASTER = 21, MAXIVL = 60, AGAIN = 10 * 60000;
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function retr(days, s) { return Math.pow(1 + 19 / 81 * Math.max(0, days) / Math.max(0.1, s), -0.5); }
  function d0(g) { return clamp(FW[4] - Math.exp(FW[5] * (g - 1)) + 1, 1, 10); }
  function nextMem(s0, dd, g, days) {
    if (!s0) return { s: FW[g - 1], d: d0(g) };
    var R = retr(days, s0), s;
    if (days < 0.5) s = s0 * Math.exp(FW[17] * (g - 3 + FW[18]));
    else if (g === 1) s = Math.min(s0, FW[11] * Math.pow(dd, -FW[12]) * (Math.pow(s0 + 1, FW[13]) - 1) * Math.exp(FW[14] * (1 - R)));
    else s = s0 * (1 + Math.exp(FW[8]) * (11 - dd) * Math.pow(s0, -FW[9]) * (Math.exp(FW[10] * (1 - R)) - 1) * (g === 2 ? FW[15] : g === 4 ? FW[16] : 1));
    var d = dd - FW[6] * (g - 3) * (10 - dd) / 9;
    return { s: clamp(s, 0.1, 3650), d: clamp(FW[7] * d0(4) + (1 - FW[7]) * d, 1, 10) };
  }
  function startOfDay(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function addDays(ms, n) { var d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); }
  function newCard(id) { return { id: id, st: 'new', ivl: 0, due: 0, n: 0, s: 0, d: 0, last: 0, miss: 0, cl: 0, h: '' }; }
  function review(card, res, now, exam) {
    var c = Object.assign({}, card), days = c.last ? (now - c.last) / DAY : 0, sameDay = c.last && startOfDay(c.last) === startOfDay(now);
    c.n++; c.h = (c.h + (res === 'c' ? 'c' : res === 1 ? 'x' : res === 2 ? 'o' : 'O')).slice(-8);
    if (res === 'c' || res === 1) {
      // 間違いは、その日のうちに数字を変えてもう一度。戻る間隔は、知識の間違いなら1日、ケアレスなら半分
      if (res === 1) { var m1 = nextMem(c.s, c.d, 1, days); c.s = m1.s; c.d = m1.d; c.miss++; c.back = 1; }
      else { c.cl++; if (!c.s) { c.s = FW[1]; c.d = d0(2); } c.back = c.st === 'again' ? Math.min(c.back || 1, Math.max(1, Math.round(c.ivl / 2))) : Math.max(1, Math.round(c.ivl / 2)); }
      c.ivl = c.back; c.st = 'again'; c.last = now; c.due = now + AGAIN; return c;
    }
    var was = c.st;
    // 同じ日に予定外で解いた分(特訓・模試)は、間隔を伸ばさない。詰め込みで「習得」にしないため
    if (was === 'review' && sameDay) return c;
    var m = nextMem(c.s, c.d, res, days); c.s = m.s; c.d = m.d; c.last = now; c.st = 'review';
    if (was === 'new') c.ivl = res === 4 ? 4 : 1;
    else if (was === 'again') { c.ivl = c.back || 1; }
    else {
      var early = days < card.ivl * 0.8, hi = card.ivl * (res === 2 ? 1.2 : res === 3 ? 3 : 4), lo = res === 2 ? Math.max(1, card.ivl * 0.6) : early ? card.ivl : card.ivl + 1;
      if (res > 2) hi = Math.max(hi, days * 2);
      var f = 1 / (1 + 0.15 * Math.min(4, c.miss + c.cl));   // 何度も落とした論点は、短めに戻す
      c.ivl = Math.round(clamp(res === 2 ? Math.min(m.s, hi) : m.s * f, lo, Math.max(lo, hi)));
      if (early) c.ivl = Math.min(c.ivl, Math.max(card.ivl, Math.round(days * 3)));
    }
    c.ivl = clamp(c.ivl, 1, MAXIVL);
    c.due = addDays(startOfDay(now), c.ivl);
    if (exam && exam > now) {   // 試験日を越える予定は、直前の1週間に散らして、もう一度だけ確かめる
      var lastDay = addDays(startOfDay(exam), -1), room = Math.round((lastDay - startOfDay(now)) / DAY);
      if (c.due > lastDay && room > 7) c.due = addDays(lastDay, -(hash(c.id) % 7));   // 直前の1週間に解けた分は、試験の日まで覚えているので足さない
    }
    return c;
  }
  /* 習得: 間隔が21日以上に育ち、直近3回がすべて自力の正解 */
  function level(c) {
    if (!c || c.st === 'new') return 0;
    if (c.st !== 'review') return 1;
    if (c.ivl >= MASTER && /OOO$/.test(c.h)) return 3;
    return c.ivl >= 7 ? 2 : 1;
  }
  function recallAt(c, t) { return c && c.s ? retr((t - c.last) / DAY, c.s) : 0; }

  /* ---------- 5. 逆算 ----------
     新しい論点は、試験の2週間前までに出し終える。復習がたまっている日は減らす */
  function plan(o) {   // {now, exam, left: 残りの論点, due: 今日の復習, cap}
    var cap = o.cap || 15, days = o.exam ? Math.round((startOfDay(o.exam) - startOfDay(o.now)) / DAY) : null, n, why;
    if (!o.left) return { n: 0, days: days, why: 'すべての論点に手を付けました。復習で習得を増やしましょう' };
    if (days != null && days <= 0) return { n: 0, days: days, why: '受験日を過ぎています。次の受験日を設定してください' };
    if (days == null) { n = Math.min(cap, 8); why = '受験日が未設定なので、1日' + n + '論点の目安で進めます'; }
    else {
      var span = Math.max(1, days - 14); n = Math.ceil(o.left / span);
      why = '残り' + o.left + '論点 ÷ ' + span + '日(試験の2週間前まで)';
      if (n > cap) { why = '試験までの日数に対して論点が多いため、上限の' + cap + '論点で進めます'; n = cap; }
    }
    if (o.due > 60) { n = Math.max(1, Math.round(n / 3)); why += '。復習がたまっているので新しい論点を減らしました'; }
    else if (o.due > 35) { n = Math.max(1, Math.round(n * 0.6)); why += '。復習が多めなので少し減らしました'; }
    return { n: n, days: days, why: why };
  }
  function mix(ids, unitOf) {   // 同じ組が続かないように並べる(見分ける練習になる)
    var rest = ids.slice(), out = [], last = null;
    while (rest.length) { var i = rest.findIndex(function (x) { return unitOf(x) !== last; }); if (i < 0) i = 0; last = unitOf(rest[i]); out.push(rest.splice(i, 1)[0]); }
    return out;
  }
  function coverage(scope) {
    var by = {}; B.list.forEach(function (p) { if (inScope(p, scope)) p.keys.forEach(function (k) { (by[k] = by[k] || []).push(p.id); }); });
    return B.SYL.filter(function (s) { return !s.v || scope === 'both' || s.v === scope; }).map(function (s) { return Object.assign({ ids: by[s.k] || [] }, s); });
  }

  var api = { DAY: DAY, SWITCH: SWITCH, CTYPE: CTYPE, MASTER: MASTER, build: build, grade: grade, precheck: precheck, gradeBig: gradeBig, nextBig: nextBig, calc: calc, newCard: newCard, review: review, level: level, retr: retr, recallAt: recallAt, plan: plan, mix: mix, coverage: coverage, inScope: inScope, scopeOf: scopeOf, startOfDay: startOfDay, addDays: addDays, shuffle: shuffle, sum: sum, merge: merge, hash: hash };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);

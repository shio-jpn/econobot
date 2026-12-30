/* node boki/tests/check.js */
'use strict';
var assert = require('assert'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
['lib', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'syllabus', 'note', 'big', 'big2'].forEach(function (f) { require('../data/' + f + '.js'); });
var B = globalThis.BOKI, C = require('../js/core.js'), n = 0;
function test(name, fn) { fn(); n++; console.log('ok', name); }
var wait = [];
function later(name, fn) { wait.push(fn().then(function () { n++; console.log('ok', name); })); }   // 終わりを待つ試験
var S26 = ['26', '27'];

test('論点: idの重複がなく、組・要点・注意がある', function () {
  var seen = {}; B.list.forEach(function (p) { assert(!seen[p.id], p.id); seen[p.id] = 1; assert(p.title && p.point && p.warn, p.id); assert(B.units.some(function (u) { return u[0] === p.unit; }), p.id); });
});
test('出題区分表: 両年度とも全項目に論点があり、論点の側にも区分表にない項目がない', function () {
  var ks = {}; B.SYL.forEach(function (s) { assert(!ks[s.k], '重複 ' + s.k); ks[s.k] = 1; });
  B.list.forEach(function (p) { p.keys.forEach(function (k) { assert(ks[k], p.id + ' → ' + k); }); });
  S26.forEach(function (v) { var no = C.coverage(v).filter(function (s) { return !s.ids.length; }); assert(!no.length, v + ': ' + no.map(function (s) { return s.k + s.t; }).join(', ')); });
});
var BAN27 = /手形|小切手|リース資産|リース債務|^債権売却損/, BAN26 = /使用権資産|リース負債|売掛債権売却損/;
test('問題: 全論点×両年度×多数の乱数で、貸借一致・正の整数・解答が正解と採点される', function () {
  var cnt = 0;
  B.list.forEach(function (p) {
    S26.forEach(function (v) {
      if (!C.inScope(p, v)) return;
      for (var i = 0; i < 240; i++) {
        var q = C.build(p, i * 7919 + 13, i, v), id = p.id + '/' + v + '/' + i + ' ' + q.t; cnt++;
        assert(q.t && q.s, id); assert(!/NaN|undefined|Infinity|null/.test(q.t + q.s + JSON.stringify(q.tr)), id + q.s);
        assert(!/\d\.\d{3,}/.test(q.t + q.s), '端数 ' + id + q.s);
        if (q.type === 'j') {
          assert(q.d.length && q.c.length, id);
          q.d.concat(q.c).forEach(function (l) { assert(Number.isInteger(l[1]) && l[1] > 0, id + ' ' + l); assert(q.cand.indexOf(l[0]) >= 0, id); });
          assert(C.sum(q.d) === C.sum(q.c), '貸借 ' + id + JSON.stringify([q.d, q.c]));
          assert(new Set(q.cand).size === q.cand.length && q.cand.length >= 6 && q.cand.length <= 12, id + q.cand);
          (v === '27' ? [BAN27] : [BAN26]).forEach(function (re) { q.cand.forEach(function (a) { assert(!re.test(a), '年度に合わない科目 ' + a + ' ' + id); }); });
          assert(C.grade(q, { d: q.d, c: q.c }).ok, id);
          q.cand.forEach(function (a) { assert(a && a.length <= 20, id); });
        } else if (q.type === 'm') { q.f.forEach(function (f) { assert(isFinite(f[1]) && f[1] >= 0 && Number.isInteger(f[1]), id + ' ' + f); }); assert(C.grade(q, q.f.map(function (f) { return f[1]; })).ok, id); }
        else { assert(new Set(q.o).size === q.o.length && q.o.length >= 4, id + q.o); assert(C.grade(q, q.a).ok, id); }
        if (v === '27') assert(!/手形|小切手|ファイナンス・リース/.test(q.t), '2027年度の問題文 ' + id);
        assert(C.build(p, i * 7919 + 13, i, v).t === q.t, '同じ乱数なら同じ問題 ' + id);
      }
    });
  });
  console.log('   ' + B.list.length + '論点 / ' + cnt + '問を確認');
});
test('よくある間違いの金額(tr)が、正解の金額と同じにならない', function () {
  B.list.forEach(function (p) { var bad = 0, all = 0; for (var i = 0; i < 60; i++) { var q = C.build(p, i * 31 + 5, i, p.v || '27'); if (q.type !== 'j') continue; q.tr.forEach(function (t) { all++; assert(isFinite(t[0]), p.id); if (q.d.concat(q.c).every(function (l) { return l[1] === t[0]; })) bad++; }); } assert(!all || bad / all < 0.35, p.id + ' ' + bad + '/' + all); });
});
function find(id) { return B.list.filter(function (p) { return p.id === id; })[0]; }
test('採点: 知識の間違いとケアレスミスを分ける', function () {
  var q = { type: 'j', tr: [[120000, '1年分になっています(月割り忘れ)']], d: [['減価償却費', 60000]], c: [['備品減価償却累計額', 60000]] };
  function g(a, x, b, y) { return C.grade(q, { d: [[a, x]], c: [[b, y]] }); }
  var D = '減価償却費', R = '備品減価償却累計額';
  assert.deepStrictEqual([g(D, 120000, R, 120000).kind, g(D, 120000, R, 120000).type], ['careless', 'period']);
  assert.strictEqual(g(D, 6000, R, 6000).type, 'digit'); assert.strictEqual(g(D, 66000, R, 66000).type, 'tax');
  assert.strictEqual(g(D, 60000, R, 0).type, 'omit'); assert.strictEqual(g(D, 61000, R, 61000).type, 'calc');
  assert.strictEqual(g(R, 60000, D, 60000).kind, 'know'); assert.strictEqual(g(D, 60000, '備品', 60000).kind, 'know');
  assert(C.grade(q, { d: [[D, 40000], [D, 20000], [null, 0]], c: [[R, 60000]] }).ok, '同じ科目を2行に分けても合計が合えば正解');
  var z = { type: 'j', tr: [], d: [['現金', 90], ['支払手数料', 10]], c: [['売上', 100]] };
  assert.strictEqual(C.grade(z, { d: [['現金', 90]], c: [['売上', 100]] }).type, 'omit');
  assert.strictEqual(C.grade(z, { d: [['現金', 100]], c: [['売上', 100]] }).kind, 'know');
  assert.strictEqual(C.precheck(z, { d: [['現金', 90]], c: [['売上', 100]] }).length, 1);
  assert.strictEqual(C.precheck(z, { d: z.d, c: z.c }).length, 0);
});
test('解説: 全論点に「なぜ」があり、選択肢と総合問題に出る科目すべてに意味と左右の言い方がある', function () {
  B.list.forEach(function (p) { assert((B.note[p.id] || '').length >= 60, p.id + ' の解説がない'); });
  assert.strictEqual(Object.keys(B.note).length, B.list.length);
  var see = function (n, w) { var a = B.acc[n]; assert(a && a.m, w + ' ' + n + ' の意味がない'); return a; };
  B.list.concat(B.big).forEach(function (p) { ['26', '27'].forEach(function (v) { for (var i = 0; i < 40; i++) { var q = C.build(p, i * 7919 + 1, i, v);
    (q.cand || []).forEach(function (n) { see(n, p.id); });
    (q.js || [q]).forEach(function (j) { ['d', 'c'].forEach(function (k) { (j[k] || []).forEach(function (l) { assert(see(l[0], p.id)[k], p.id + ' ' + l[0]); }); }); }); } }); });
});
test('解説の計算: 計算問題の答えがすべて式に出ていて、書いてある等式が合っている', function () {
  var ev = function (e) { e = e.replace(/\([^\d(]*\)/g, '').replace(/,(?=\d{3})/g, '').replace(/@/g, '').replace(/個(?=[\s×]|$)/g, '').replace(/(\d+(?:\.\d+)?)%/g, '($1/100)').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim(); return /^[\d(][\d.\s()+\-*\/]*$/.test(e) ? Function('return ' + e)() : null; }, n = 0;
  B.list.forEach(function (p) { ['26', '27'].forEach(function (v) { for (var i = 0; i < 60; i++) { var q = C.build(p, i * 7919 + 11, i, v), flat = q.s.replace(/,/g, '');
    if (q.type === 'm') q.f.forEach(function (f) { assert(flat.indexOf(String(f[1])) >= 0, p.id + ' の解説に「' + f[0] + '」の答え ' + f[1] + ' が出ない: ' + q.s); });
    q.s.split(/。| \/ |、(?!\d)|→|\n/).forEach(function (s) { var was = null; s.split('=').forEach(function (e) { var x = ev(e); if (x !== null && was !== null) { n++; assert(Math.abs(x - was) < 0.51, p.id + ' の式が合わない: ' + s); } was = x; }); });
  } }); });
  assert(n > 5000, '確かめた等式が少ない ' + n);
});
test('電卓', function () {
  [['1+2×3', 7], ['(1+2)×3', 9], ['600,000×3%×8÷12', 12000], ['100÷3×3', 100], ['0.1+0.2', 0.3], ['1200000÷5×9/12', 180000], ['-5+10', 5], ['5×-2', -10], ['(2+3', 5], ['50%', 0.5]].forEach(function (x) { assert.strictEqual(C.calc(x[0]), x[1], x[0]); });
  ['', '1+', '5÷0', '×3', '1..2', 'abc', ')3', '3(4)'].forEach(function (x) { assert.strictEqual(C.calc(x), null, x); });
});
var t0 = new Date(2026, 11, 25, 9).getTime();
test('忘却曲線: 続けて正解すると間隔が伸び、4〜6回で習得になる', function () {
  var c = C.newCard('a01'), t = t0, iv = []; while (C.level(c) < 3 && iv.length < 10) { c = C.review(c, 3, t); iv.push(c.ivl); assert(c.due > t); t = c.due + 9 * 3600000; }
  console.log('   間隔(日) ' + iv.join(' → ')); assert(iv.length >= 4 && iv.length <= 6, iv.join()); assert.strictEqual(iv[0], 1);
});
test('忘却曲線: 間違い・ケアレスはその日のうちに再出題し、習得から外れる', function () {
  var c = C.newCard('a01'), t = t0; for (var i = 0; i < 5; i++) { c = C.review(c, 3, t); t = c.due; } assert.strictEqual(C.level(c), 3);
  var k = C.review(c, 1, t), e = C.review(c, 'c', t); assert(k.due - t < 3600000 && e.due - t < 3600000); assert(C.level(k) < 3 && C.level(e) < 3);
  assert.strictEqual(C.review(k, 3, t + 6e5).ivl, 1); var e2 = C.review(e, 3, t + 6e5); assert(e2.ivl >= 8 && e2.ivl < c.ivl, e2.ivl); assert(C.level(e2) < 3);
  assert.strictEqual(C.review(C.newCard('x'), 'c', t0).due, t0 + 6e5);
});
test('忘却曲線: 同じ日の詰め込みでは間隔が伸びず、試験日を越える予定は試験前に直す', function () {
  var c = C.review(C.newCard('a01'), 3, t0), z = c; for (var i = 0; i < 5; i++) z = C.review(z, 3, t0 + i * 6e5); assert.strictEqual(z.due, c.due); assert.strictEqual(z.ivl, c.ivl);
  B.list.forEach(function (p) {   // 試験の前の1週間に必ず1回。直前の週に解けたら、試験までもう出さない
    var exam = C.addDays(C.startOfDay(t0), 40), t = t0, c = C.newCard(p.id), last = 0, week = 0;
    for (var i = 0; i < 20 && t < exam; i++) { c = C.review(c, 3, t, exam); last = t; if (exam - C.startOfDay(t) <= 7 * C.DAY) week++; t = c.due; }
    assert(exam - C.startOfDay(last) <= 7 * C.DAY, p.id); assert(week === 1, p.id + ' 直前の週に' + week + '回');
  });
});
test('逆算: 試験の2週間前までに配り、上限と復習の渋滞で抑える', function () {
  assert.strictEqual(C.plan({ now: t0, exam: C.addDays(t0, 74), left: 120, due: 0 }).n, 2); assert.strictEqual(C.plan({ now: t0, exam: C.addDays(t0, 16), left: 120, due: 0, cap: 15 }).n, 15);
  assert(C.plan({ now: t0, exam: C.addDays(t0, 34), left: 120, due: 70 }).n <= 2); assert.strictEqual(C.plan({ now: t0, left: 0, due: 0 }).n, 0);
  assert.strictEqual(C.scopeOf({ exam: new Date(2027, 2, 31).getTime() }), '26'); assert.strictEqual(C.scopeOf({ exam: new Date(2027, 3, 1).getTime() }), '27');
});
test('総合問題: 貸借一致・正の整数・仕訳の論点・年度・満点、同じ種なら同じ問題', function () {
  var ids = {}, cnt = 0, bs = function (a) { return a.reduce(function (s, l) { return s + l[1]; }, 0); }; B.list.forEach(function (p) { ids[p.id] = p; });
  assert([2, 3, 4, 5].every(function (k) { return B.big.some(function (g) { return g.q === k; }); }));
  B.big.forEach(function (g) { S26.forEach(function (v) { for (var i = 0; i < 300; i++) {
    var q = C.build(g, i * 7919 + 3, i, v), id = g.id + '/' + v + '/' + i, txt = JSON.stringify([q.t, q.doc, q.ans, q.js]); cnt++;
    assert(!/NaN|undefined|Infinity/.test(txt) && !/\d\.\d{3}/.test(txt), id + ' 端数や空の値'); assert(!(v === '27' ? BAN27 : BAN26).test(txt), id + ' 年度違い ' + (txt.match(v === '27' ? BAN27 : BAN26) || [])[0]);
    assert(Math.abs(q.chk || 0) < 0.01, id + ' 貸借 ' + q.chk); assert(!(q.neg < 0), id + ' マイナス ' + q.neg);
    q.f.forEach(function (f) { assert(f[3] ? f[3].indexOf(f[1]) >= 0 : Number.isInteger(f[1]) && f[1] > 0, id + ' ' + f); });
    q.js.forEach(function (j) { assert(j.d ? j.d.length && j.c.length : j.n, id + j.t); if (j.p) assert(ids[j.p] && C.inScope(ids[j.p], v), id + ' ' + j.p); if (j.d) { assert(bs(j.d) === bs(j.c), id + ' ' + j.t); j.d.concat(j.c).forEach(function (l) { assert(Number.isInteger(l[1]) && l[1] > 0, id + ' ' + l); }); } });
    if (i < 5) { assert.strictEqual(JSON.stringify(C.build(g, i * 7919 + 3, i, v)), JSON.stringify(q), id); var a = q.f.map(function (f) { return f[1]; }); assert.strictEqual(C.gradeBig(q, a).s, g.pt); a[0] = null; assert(C.gradeBig(q, a).s < g.pt); }
  } }); });
  console.log('   ' + B.big.length + '種類 / ' + cnt + '題を確認');
  var b = C.nextBig(null, 20, 20, t0); assert.strictEqual(b.iv, 7); assert(C.nextBig(b, 11, 12, t0).iv > 7); assert.strictEqual(C.nextBig(b, 8, 16, t0).iv, 2); assert(C.nextBig(b, 20, 20, t0, C.addDays(t0, 5)).due < C.addDays(t0, 5));
});
test('画面の部品: index.html と sw.js の部品がそろっている', function () {
  var h = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  (h.match(/(?:src|href)="([^"#:]+)"/g) || []).forEach(function (m) { var f = m.replace(/^\w+="|"$/g, ''); assert(fs.existsSync(path.join(root, f)), f); if (/\.(js|css)$/.test(f)) assert(sw.indexOf("'" + f + "'") > 0, 'sw.js に ' + f); });
  JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8')).icons.forEach(function (i) { assert(fs.existsSync(path.join(root, i.src))); });
  assert.strictEqual(sw === require('../tools/stamp.js')(), true, '中身を変えたら node boki/tools/stamp.js');
});
later('更新: 変わった部品だけを取り、新旧が混ざる時は切り替えない', function () {
  var src = fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), name = src.match(/'(boki2-[0-9a-f]+)'/)[1];
  function run(broken) {   // 前の版は app.js だけが違う。broken = 配信元がまだ古い app.js を返す
    var store = { 'boki2-0': {} }, got = [], on = {};
    function body(f) { return fs.readFileSync(path.join(root, f === './' ? 'index.html' : f)); }
    function box(k) { var o = store[k] = store[k] || {}; return { match: function (f) { return Promise.resolve(o[f] && new Response(o[f])); }, put: function (f, r) { return r.arrayBuffer().then(function (b) { o[f] = b; }); } }; }
    src.match(/SHELL = \[(.*?)\]/)[1].match(/'[^']+'/g).forEach(function (f) { f = f.slice(1, -1); store['boki2-0'][f] = f === 'js/app.js' ? Buffer.from('old') : body(f); });
    var me = { addEventListener: function (k, f) { on[k] = f; }, skipWaiting: function () {} };
    new Function('self', 'caches', 'fetch', 'Request', 'Response', 'crypto', src)(me, { open: function (k) { return Promise.resolve(box(k)); }, keys: function () { return Promise.resolve(Object.keys(store)); } },
      function (r) { var f = r.u.split('?')[0]; got.push(f); return Promise.resolve(new Response(broken ? 'old' : body(f))); }, function (u) { this.u = u; }, Response, require('crypto').webcrypto);
    var job; on.install({ waitUntil: function (p) { job = p; } });
    return job.then(function () { return true; }, function () { return false; }).then(function (ok) { return { ok: ok, got: got, has: !!store[name]['js/app.js'] }; });
  }
  return run(false).then(function (a) { assert.deepStrictEqual(a, { ok: true, got: ['js/app.js'], has: true }); return run(true); }).then(function (b) { assert.strictEqual(b.ok, false); assert.strictEqual(b.has, false); });
});
test('書体: 画面に出る字がすべて入っている(足りない字は端末の書体になり、中国の字形で出ることがある)', function () {
  var have = new Set(fs.readFileSync(path.join(root, 'fonts/chars.txt'), 'utf8')), lack = new Set();
  ['index.html'].concat(['data', 'js'].reduce(function (a, d) { return a.concat(fs.readdirSync(path.join(root, d)).filter(function (f) { return /\.js$/.test(f); }).map(function (f) { return d + '/' + f; })); }, [])).forEach(function (f) { for (var c of fs.readFileSync(path.join(root, f), 'utf8')) if (c >= ' ' && !have.has(c)) lack.add(c); });
  assert(!lack.size, '足りない字 ' + [...lack].join('') + '。boki/tools/fonts.py を実行');
});
test('配色: 文字と地のコントラストが 7:1 以上(WCAG AAA)', function () {
  var css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8'), vars = function (b) { var o = {}; b.replace(/--([\w-]+):(#[0-9a-f]{3,6})/g, function (_, k, v) { o[k] = v.length === 4 ? '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3] : v; }); return o; };
  var light = vars(css.match(/:root\{([^}]+)\}/)[1]), dark = Object.assign({}, light, vars(css.match(/:root\[data-theme="dark"\]\{([^}]+)\}/)[1]));
  var lum = function (h) { var c = [1, 3, 5].map(function (i) { var x = parseInt(h.slice(i, i + 2), 16) / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  var cr = function (a, b) { a = lum(a); b = lum(b); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  [['暗', dark], ['明', light]].forEach(function (t) {
    var v = t[1]; [['ink', 'bg'], ['ink', 'card'], ['ink', 'card2'], ['ink', 'tint'], ['sub', 'bg'], ['sub', 'card'], ['sub', 'card2'], ['accent', 'bg'], ['accent', 'card'], ['red', 'bg'], ['on-navy', 'navy']].forEach(function (p) { var x = cr(v[p[0]], v[p[1]]); assert(x >= 6.95, t[0] + ' ' + p + ' ' + x.toFixed(2)); });
  });
});
Promise.all(wait).then(function () { console.log(n + '件すべて合格'); });

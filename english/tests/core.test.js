/* node english/tests/core.test.js */
var assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
var C = require('../js/core.js');
var ctx = { window: {} }; vm.createContext(ctx);
['words.js', 'examples.js', 'sentences.js', 'passages.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'), ctx); });
var W = ctx.window, D = C.DAY, t0 = new Date('2026-12-01T09:00:00').getTime(), n = 0;
function test(name, fn) { fn(); n++; console.log('ok', name); }

test('単語データ: 重複はまとめ、空や壊れた行は無い', function () {
  var ws = C.parseWords(W.WORD_RAW, W.WORD_STAGES);
  assert(ws.length > 500, ws.length);
  ['I', 'go', 'apple', 'dog', 'happy', 'busy', 'cheap', 'teacher', 'introduce'].forEach(function (x) { assert(!ws.some(function (w) { return w.en === x; }), x + ' は当たり前の語なので入れない'); });
  var ids = new Set(ws.map(function (w) { return w.id; })); assert.strictEqual(ids.size, ws.length);
  ws.forEach(function (w) { assert(w.en && w.ja, JSON.stringify(w)); });
  assert.strictEqual(ws[0].stage, 'D'); ['commute', 'get over', 'put up with'].forEach(function (x) { assert(ws.some(function (w) { return w.en === x; }), x); });
  var tr = ws.find(function (w) { return w.en === 'transfer'; }); assert(/乗り換える/.test(tr.ja) && /異動/.test(tr.ja));
});
test('すべての単語に例文があり、語の部分に [ ] の印がある', function () {
  var ws = C.parseWords(W.WORD_RAW, W.WORD_STAGES), ex = C.parseExamples(W.EXAMPLES_RAW);
  ws.forEach(function (w) { var e = ex[w.en.toLowerCase()]; assert(e, w.en + ' の例文が無い'); assert(/\[.+?\]/.test(e.en), w.en); assert(e.ja, w.en); });
  assert.strictEqual(C.exPlain('I [spilled] coffee.'), 'I spilled coffee.');
  assert.strictEqual(C.exAnswer("I'm going to [take] a few days [off]."), 'take off');
  assert.deepStrictEqual(C.exParts('a [b] c').map(function (p) { return !!p.hit; }), [false, true, false]);
});
test('例文・素材', function () {
  var ss = C.parseSentences(W.SENTENCE_RAW); assert(ss.length >= 90);
  ss.forEach(function (s) { assert(W.GRAMMAR.some(function (g) { return g.id === s.g; }), s.ja); });
  assert(W.PASSAGES.length >= 20); W.PASSAGES.forEach(function (p) { assert.strictEqual(p.chunks.length, 3); });
});
test('間隔反復: 新規 → 1分 → 10分 → 1日 → 伸びる', function () {
  var c = C.newCard('w:a:r', 'r', t0);
  c = C.review(c, 3, t0); assert.strictEqual(c.state, 'learning'); assert.strictEqual(c.due - t0, 10 * 60000);
  c = C.review(c, 3, t0); assert.strictEqual(c.state, 'review'); assert.strictEqual(c.ivl, 1);
  c = C.review(c, 3, t0 + D); assert(c.ivl >= 2 && c.ivl <= 3, c.ivl);
  var prev = c.ivl; c = C.review(c, 3, c.due); assert(c.ivl > prev * 2);
});
test('間隔反復: 忘れたら学び直し、間隔とeaseが下がる', function () {
  var c = { id: 'x', state: 'review', ivl: 20, ease: 2.5, due: t0, reps: 5, lapses: 0, step: 0 };
  var f = C.review(c, 1, t0); assert.strictEqual(f.state, 'relearning'); assert(f.d > 5); assert(f.s < 20); assert.strictEqual(f.lapses, 1);
  f = C.review(f, 3, t0); f = C.review(f, 3, t0); assert.strictEqual(f.state, 'review'); assert(f.ivl >= 1 && f.ivl < 20);
});
test('簡単: 新規なら4日、学び直しなら間隔を少し戻す', function () {
  assert.strictEqual(C.review(C.newCard('a', 'r', t0), 4, t0).ivl, 4);
  var re = { state: 'relearning', ivl: 6, ease: 2.3, step: 0, reps: 3, lapses: 1, due: t0, last: t0 - 60000 };
  assert(C.review(re, 4, t0).ivl <= 4);   // 忘れた語は、長くてもまず4日以内に確かめる
});
test('間違えた回数が多い語ほど、次の復習までが短い', function () {
  assert.strictEqual(C.missFactor(0), 1); assert(C.missFactor(1) < 1); assert(C.missFactor(3) < C.missFactor(1)); assert.strictEqual(C.missFactor(20), 0.4);
  var base = { id: 'x', state: 'review', ivl: 10, ease: 2.5, due: t0, reps: 6, step: 0 };
  var i0 = C.review(Object.assign({}, base, { lapses: 0 }), 3, t0).ivl, i2 = C.review(Object.assign({}, base, { lapses: 2 }), 3, t0).ivl, i5 = C.review(Object.assign({}, base, { lapses: 5 }), 3, t0).ivl;
  assert(i0 > i2 && i2 > i5 && i5 >= 11, [i0, i2, i5]);   // 短くはなるが、「できた」なら前より伸びる
  var n = C.newCard('w:b:r', 'r', t0);
  n = C.review(n, 1, t0); assert.strictEqual(n.lapses, 0);          // 初めて見た語の「もう一度」は数えない
  n = C.review(n, 1, t0); assert.strictEqual(n.lapses, 1);          // 一度見たのに思い出せない
  n = C.review(n, 1, t0); assert.strictEqual(n.lapses, 2); assert(n.d > 5);
  assert(C.review(n, 4, t0).ivl < 4);                               // 何度も間違えた語は「簡単」でも4日より短い
});
test('完全習得は両方向で21日以上', function () {
  var r = { state: 'review', ivl: 30 }, p = { state: 'review', ivl: 10 };
  assert.strictEqual(C.wordLevel(r, p), 2); p.ivl = 21; assert.strictEqual(C.wordLevel(r, p), 3);
  assert.strictEqual(C.wordLevel(null, null), 0); assert.strictEqual(C.wordLevel({ state: 'learning' }), 1);
});
test('逆算: (4000語 − 既知1500語) / 168日 ≒ 15語、遅れは上乗せ、復習の渋滞で減らす', function () {
  assert.strictEqual(C.newPerDay({ day: 0, introduced: 0 }).n, 15);
  assert.strictEqual(C.newPerDay({ day: 0, introduced: 0, plan: { target: 3000, known: 0 } }).n, 18);
  assert.strictEqual(C.newPerDay({ day: 100, introduced: 1000 }).n, 23);
  assert.strictEqual(C.newPerDay({ day: 100, introduced: 0 }).n, 35);
  assert(C.newPerDay({ day: 0, introduced: 0, dueCount: 400 }).n < 10);
  assert.strictEqual(C.newPerDay({ day: 0, introduced: 0, dueCount: 150 }).n, 15);   // ふつうの量の復習では新出を減らさない
  assert.strictEqual(C.newPerDay({ day: 170, introduced: 100 }).n, 0);
  assert.strictEqual(C.newPerDay({ day: 10, introduced: 2500 }).n, 0);
});
test('段階', function () { assert.strictEqual(C.phaseOf(0).index, 0); assert.strictEqual(C.phaseOf(60).index, 2); assert.strictEqual(C.phaseOf(181).index, 5); assert(C.phaseOf(200).done); });
test('文の採点: 短縮形・句読点・大文字を無視', function () {
  assert.strictEqual(C.diffWords("I'm an office worker.", 'i am an office worker').score, 100);
  var d = C.diffWords('I went to Kyoto last month.', 'I go to Kyoto last month');
  assert(d.score >= 75 && d.score < 100); assert.deepStrictEqual(d.words.filter(function (w) { return !w.ok; }).map(function (w) { return w.w; }), ['went']);
  assert.strictEqual(C.bestMatch(['Can I open the window?', 'May I open the window?'], 'may i open the window').score, 100);
  assert.strictEqual(C.gradeFromScore(100), 3); assert.strictEqual(C.gradeFromScore(50), 1);
});
test('CSV', function () {
  var w = C.parseCsv('word,meaning\nsuggest,提案する\n"run out of","〜を切らす"\nconvenient\t便利な\n\n', 'X');
  assert.deepStrictEqual(w.map(function (x) { return x.en; }), ['suggest', 'run out of', 'convenient']);
});
test('表示用の間隔', function () { assert.strictEqual(C.fmtIvl(60000), '1分'); assert.strictEqual(C.fmtIvl(3 * D), '3日'); assert.strictEqual(C.fmtIvl(90 * D), '3か月'); });
test('週5日: 学習日だけで数え、復習の予定日を休みからずらす', function () {
  var off = [0, 6], mon = new Date(2026, 11, 14).getTime();   // 2026-12-14 は月曜
  assert.strictEqual(C.studyDays(mon, mon + 7 * D, off), 5);
  assert.strictEqual(C.studyDays(mon, mon + 14 * D, []), 14);
  assert.strictEqual(C.newPerDay({ day: 0, introduced: 0, remainDays: 120 }).n, 21);
  var fri = mon + 4 * D + 9 * 3600000;
  var a = C.adjustDue({ state: 'review', ivl: 1, due: fri + D, last: fri }, off);       // 土曜 → 月曜
  assert.strictEqual(new Date(a.due).getDay(), 1);
  var wed = mon + 2 * D + 9 * 3600000;
  var b = C.adjustDue({ state: 'review', ivl: 4, due: wed + 4 * D, last: wed }, off);  // 日曜 → 金曜
  assert.strictEqual(new Date(b.due).getDay(), 5);
  var thu = mon + 3 * D + 9 * 3600000;
  var c2 = C.adjustDue({ state: 'review', ivl: 3, due: thu + 2 * D, last: thu }, off); // 土曜、前に寄せると木曜以前 → 金曜
  assert.strictEqual(new Date(c2.due).getDay(), 5);
  var e = { state: 'learning', ivl: 0, due: fri + D, last: fri };
  assert.strictEqual(C.adjustDue(e, off), e);
});
test('単語の答え合わせ: 原形・例文の形・規則変化を、単語だけでも穴埋めでも同じに正解', function () {
  var J = function (b, x, a) { return C.judgeWord(b, x, a).ok; };
  assert(J('oversleep', 'overslept', 'overslept')); assert(J('oversleep', 'overslept', 'oversleep'));
  assert(J('point out', 'pointing out', 'point out')); assert(J('point out', 'pointing out', 'pointing out')); assert(J('point out', '', 'pointed out'));
  assert(J('order in', '', 'ordered in')); assert(J('starving', 'starving', 'Starving'));
  assert(J('carry', '', 'carried')); assert(J('stop', '', 'stopped')); assert(J('make', '', 'making'));
  assert(!J('oversleep', 'overslept', 'sleep')); assert(!J('point out', '', 'point at'));
  assert(C.judgeWord('point out', '', 'point outt').score >= 50);
  var o = C.judgeWord('oversleep', 'overslept', 'overslept', false); assert(o.ok && !o.exact); assert(C.judgeWord('oversleep', 'overslept', 'oversleep', false).exact);
  assert(C.judgeWord('save up', 'saving up', 'saving up', true).exact); o = C.judgeWord('save up', 'saving up', 'save up', true); assert(o.ok && !o.exact);
});
test('自動判定は前回の評価を基準に: 正解はそのまま/上げる、惜しいは1つ下げる、まったく違うはもう一度', function () {
  assert.strictEqual(C.carryGrade(3, 4), 4); assert.strictEqual(C.carryGrade(3, 2), 3); assert.strictEqual(C.carryGrade(4, 3), 4); assert.strictEqual(C.carryGrade(3), 3);
  assert.strictEqual(C.carryGrade(2, 4), 3); assert.strictEqual(C.carryGrade(2, 1), 1); assert.strictEqual(C.carryGrade(1, 4), 1);
});
test('遅れの取り戻し: 予定より遅れた分を約5学習日(1週間)で取り戻す', function () {
  var o = { plan: { target: 3500, known: 1500 }, totalDays: 120, day: 20 };
  var a = C.newPerDay(Object.assign({ introduced: 170, doneDays: 10, remainDays: 110 }, o));   // 予定 167語 → 遅れなし
  assert.strictEqual(a.behind, 0); assert.strictEqual(a.n, 17);
  var b = C.newPerDay(Object.assign({ introduced: 87, doneDays: 10, remainDays: 110 }, o));    // 80語遅れ → 17 + 16 = 33
  assert.strictEqual(b.behind, 80); assert.strictEqual(b.n, 33);
  var c = C.newPerDay(Object.assign({ introduced: 0, doneDays: 30, remainDays: 90 }, o));      // 大きく遅れても上限 35語
  assert.strictEqual(c.n, 35);
});
test('忘却曲線: 安定度の日数で90%、時間とともに下がり、思い出すたびにゆるやかになる', function () {
  assert(Math.abs(C.retr(10, 10) - 0.9) < 1e-6); assert(C.retr(1, 5) > C.retr(3, 5)); assert(C.retr(3, 10) > C.retr(3, 5));
  var t = t0, c = C.newCard('w:a:r', 'r', t), iv = [];
  c = C.review(c, 1, t); t = c.due; c = C.review(c, 3, t); t = c.due; c = C.review(c, 3, t);
  assert.strictEqual(c.ivl, 1);   // 覚えた語は必ず翌日に1回目の復習
  for (var i = 0; i < 6; i++) { var s0 = c.s; t = c.due; c = C.review(c, 3, t); assert(c.s > s0); iv.push(c.ivl); }
  for (i = 1; i < iv.length; i++) assert(iv[i] >= iv[i - 1], iv); assert(iv[5] <= C.MAX_IVL);
  var a = { id: 'x', state: 'review', ivl: 10, s: 10, d: 5, reps: 4, lapses: 0, step: 0, last: t0 - 10 * D, due: t0 };
  assert(C.review(a, 3, t0 + 5 * D).s > C.review(a, 3, t0 - 5 * D).s);   // 忘れかけた頃に思い出すほど強くなる
});
test('その日の確認: 言えたら予定は変えない、忘れていたら学び直し', function () {
  var c = { id: 'x', state: 'review', ivl: 1, s: 1, d: 6, reps: 3, lapses: 0, step: 0, last: t0, due: t0 + D };
  var a = C.review(c, 3, t0 + 6 * 3600000); assert.strictEqual(a.due, c.due); assert.strictEqual(a.ivl, 1);
  assert.strictEqual(C.review(c, 1, t0 + 6 * 3600000).state, 'relearning');
});
test('以前の記録を引き継げる / 学習中のまま日をまたいで言えたら卒業', function () {
  var o = C.review({ id: 'x', state: 'review', ivl: 12.4, ease: 2.2, reps: 5, lapses: 0, step: 0, last: t0 - 12 * D, due: t0 }, 3, t0);
  assert(o.ivl > 12 && o.ivl <= 38 && o.s > 12, JSON.stringify(o));
  var l = C.review({ id: 'x', state: 'learning', ivl: 0, ease: 2.5, reps: 1, lapses: 0, step: 0, last: t0 - D, due: t0 - D }, 3, t0);
  assert.strictEqual(l.state, 'review');
});
test('自分の忘れやすさ: 予測より忘れていれば間隔を短く、記録が少ないうちは変えない', function () {
  assert.strictEqual(C.personalFactor(20, 5, 18), 1); assert(Math.abs(C.personalFactor(300, 270, 270) - 1) < 0.01);
  assert(C.personalFactor(300, 230, 270) < 0.7); assert(C.personalFactor(300, 290, 270) > 1); assert(C.personalFactor(3000, 0, 2700) >= 0.6);
});
test('効率: 日→英で言えたら英→日も先へ、枚数の少ない学習日へならす', function () {
  var r = { id: 'a:r', state: 'review', ivl: 6, s: 6, d: 5, reps: 4, lapses: 0, step: 0, last: t0 - 5 * D, due: t0 + D };
  var c = C.creditRecognition(r, t0); assert(c.due > r.due && c.reps === 4);
  assert.strictEqual(C.creditRecognition(Object.assign({}, r, { last: t0 }), t0), null);
  assert.strictEqual(C.creditRecognition(Object.assign({}, r, { state: 'relearning' }), t0), null); assert.strictEqual(C.creditRecognition(null, t0), null);
  var x = { state: 'review', ivl: 10, last: t0, due: t0 + 10 * D }, day = function (k) { return C.startOfDay(t0 + k * D); }, cnt = {};   // 12/1(火) + 10日 = 12/11(金)
  cnt[day(10)] = 50; cnt[day(9)] = 5;
  assert.strictEqual(C.startOfDay(C.spreadDue(x, [0, 6], cnt).due), day(9));
  for (var i = 3; i < 60; i++) { var y = C.spreadDue({ state: 'review', ivl: i, last: t0, due: t0 + i * D }, [0, 6], {}); assert(!C.isOff(y.due, [0, 6]) && Math.abs(y.due - t0 - i * D) <= 4 * D); }
  assert.strictEqual(C.startOfDay(C.spreadDue({ state: 'review', ivl: 1, last: t0, due: t0 + D }, [0, 6], {}).due), day(1));   // 翌日の復習は動かさない
});
test('瞬間英作文: 初見で言えた文は10分後を省き、使える型は後回し', function () {
  var c = C.newCard('s:1', 's', t0);
  assert.strictEqual(C.review(c, 3, t0).ivl, 1); assert.strictEqual(C.review(c, 4, t0).ivl, 4);
  assert.strictEqual(C.review(c, 1, t0).state, 'learning'); assert.strictEqual(C.review(c, 2, t0).state, 'learning');
  assert.strictEqual(C.review(C.newCard('w', 'r', t0), 3, t0).state, 'learning');   // 単語は今までどおり10分後に確認
  var ss = [1, 1, 1, 1, 1, 1, 2, 2, 3].map(function (g, i) { return { id: 'x' + i, g: g }; }), k = {};
  assert.strictEqual(C.pickSentence(ss, k, 2).id, 'x0');
  for (var i = 0; i < 4; i++) k['x' + i] = { reps: 1, f: 3, b: i };
  assert.strictEqual(C.pickSentence(ss, k, 2).id, 'x6');              // 型1は使える → 型2へ
  k.x3.f = 1; assert.strictEqual(C.pickSentence(ss, k, 2).id, 'x4'); k.x3.f = 3;
  k.x6 = { reps: 1, f: 1, b: 9 }; k.x7 = { reps: 1, f: 1, b: 9 };
  assert.strictEqual(C.pickSentence(ss, k, 2).id, 'x4');              // ほかが終われば残りも出す
  k.x4 = { reps: 1, f: 3, b: 10 }; k.x5 = { reps: 1, f: 3, b: 11 }; assert.strictEqual(C.pickSentence(ss, k, 2), null);
});
test('素材の復習: 聞き取れたら間隔を広げ、聞き取れなければ近いうちにもう一度', function () {
  var a = C.passageNext(null, 2, 5, t0); assert.strictEqual(a.due - t0, D);
  assert.strictEqual(C.passageNext(null, 0, 5, t0).due - t0, 7 * D);
  assert.strictEqual(C.passageNext(a, 0, 2, t0).due - t0, 7 * D); assert.strictEqual(C.passageNext(a, 1, 2, t0).due - t0, 3 * D); assert.strictEqual(C.passageNext(a, 2, 2, t0).due - t0, D);
  assert.strictEqual(C.passageNext({ st: 4 }, 0, 1, t0).due, 0); assert.strictEqual(C.passageNext({ st: 4 }, 1, 1, t0).due - t0, 35 * D);
});
console.log(n + ' tests passed');

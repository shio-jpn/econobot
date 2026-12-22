/* 半年英語 — 画面に依存しない中身(ブラウザと node のテストの両方で動く)
   1. データの読み込み(単語・例文)
   2. 間隔反復(SM-2 を元にした4段階の採点)と「完全習得」の判定
   3. 半年からの逆算(1日の新出語数・復習量・今いる段階)
   4. 文の採点(言った・書いた英語と手本の近さ) */
(function (root) {
  'use strict';
  var DAY = 86400000;

  /* ---------- 1. データ ---------- */
  function parseWords(raw, stages) {
    var out = [], seen = {};
    stages.forEach(function (s) {
      (raw[s.id] || '').split('\n').forEach(function (line) {
        line = line.trim(); if (!line) return;
        var i = line.lastIndexOf(':');            // 英語側に : が無い前提。意味の側は最後の : の後
        if (i <= 0) return;
        var en = line.slice(0, i).trim(), ja = line.slice(i + 1).trim();
        var key = en.toLowerCase();
        if (seen[key]) {                          // 同じ語(fall=落ちる/秋 など)は意味をまとめて1枚に
          if (seen[key].ja.indexOf(ja) < 0) seen[key].ja += ' / ' + ja;
          return;
        }
        seen[key] = { id: 'w:' + key, en: en, ja: ja, stage: s.id };
        out.push(seen[key]);
      });
    });
    return out;
  }
  function parseCsv(text, stage) {               // 「英語,意味」または「英語<TAB>意味」を1行ずつ
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      if (m.length < 2) return;
      var en = m[0].replace(/^"|"$/g, '').trim(), ja = m.slice(1).join(' ').replace(/"/g, '').trim();
      if (!en || !ja || /^(word|english|英語)$/i.test(en)) return;
      out.push({ id: 'w:' + en.toLowerCase(), en: en, ja: ja, stage: stage || 'X' });
    });
    return out;
  }
  function parseSentences(raw) {
    var out = [];
    raw.split('\n').forEach(function (line, n) {
      var p = line.trim().split('|'); if (p.length < 3) return;
      out.push({ id: 's:' + n, g: +p[0], ja: p[1], en: p[2].split(' / ')[0], alt: p[2].split(' / ') });
    });
    return out;
  }

  // 例文: 「単語|例文|訳」。例文の [ ] がその語(活用形を含む)
  function parseExamples(raw) {
    var out = {};
    String(raw || '').split('\n').forEach(function (line) {
      var p = line.trim().split('|'); if (p.length !== 3) return;
      out[p[0].trim().toLowerCase()] = { en: p[1].trim(), ja: p[2].trim() };
    });
    return out;
  }
  function exParts(en) {          // [ ] を目印に、地の文と語の部分に分ける
    var parts = [], re = /\[([^\]]+)\]/g, last = 0, m;
    while ((m = re.exec(en))) { if (m.index > last) parts.push({ t: en.slice(last, m.index) }); parts.push({ t: m[1], hit: true }); last = re.lastIndex; }
    if (last < en.length) parts.push({ t: en.slice(last) });
    return parts;
  }
  function exPlain(en) { return exParts(en).map(function (p) { return p.t; }).join(''); }
  function exAnswer(en) { return exParts(en).filter(function (p) { return p.hit; }).map(function (p) { return p.t; }).join(' '); }

  /* ---------- 2. 間隔反復(忘却曲線にもとづく) ----------
     grade: 1=もう一度(忘れた) 2=難しい 3=できた 4=簡単
     カードごとに記憶の状態を2つ持つ。
       s = 安定度(日): 思い出せる確率が 90% に下がるまでの日数。大きいほど忘却曲線がゆるやか
       d = 難しさ(1〜10)
     t日後に思い出せる確率は R = (1 + 19/81 × t/s)^-0.5 (エビングハウスの忘却曲線を、多数の復習記録に合わせた式。FSRS-5 の公開されている式と既定値)。
     R が 90% に下がる頃に復習を出す。忘れかけた頃に思い出せた時ほど s が大きく伸び、忘れると s は大きく下がる。
     学習中(learning)は 1分→10分。初めて覚えた語は、忘却が最も速い時期なので必ず翌日に1回目の復習を入れる。
     さらに、間違えた回数(lapses)が多い語ほど、次の復習までの間隔を短くする(missFactor)。
       0回 ×1.0 / 1回 ×0.8 / 2回 ×0.67 / 3回 ×0.57 / 4回 ×0.5 … 下限 ×0.4
     初めて見た時(その向きで1回目)の「もう一度」は間違いに数えない(知らなくて当然のため)。 */
  function missFactor(n) { return n > 0 ? Math.max(0.4, 1 / (1 + 0.25 * n)) : 1; }
  var STEPS = [1, 10];                 // 分
  var MASTER_DAYS = 21;                // 両方向で 21日以上の間隔に到達 = 完全習得(3週間あけても思い出せる)
  var MAX_IVL = 90;                    // 半年の計画の中で、覚えた語も必ずもう一度確かめる
  var FW = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function retr(days, s) { return Math.pow(1 + 19 / 81 * Math.max(0, days) / Math.max(0.1, s), -0.5); }
  function d0(g) { return clamp(FW[4] - Math.exp(FW[5] * (g - 1)) + 1, 1, 10); }
  function memOf(card) {               // 以前の方式(間隔 × ease)の記録は、間隔 = 安定度 とみなして引き継ぐ
    if (card.s > 0) return { s: card.s, d: card.d };
    if (!card.reps) return null;
    return { s: Math.max(0.5, card.ivl || 0.5), d: clamp(5 + (2.5 - (card.ease || 2.5)) * 4, 1, 10) };
  }
  function recallNow(card, now) {      // 今、思い出せる見込み(0〜1)
    var m = memOf(card); if (!m) return 0;
    return retr((now - (card.last || now)) / DAY, m.s);
  }
  function nextMem(m, g, days) {
    if (!m) return { s: FW[g - 1], d: d0(g) };
    var R = retr(days, m.s), s;
    if (days < 0.5) s = m.s * Math.exp(FW[17] * (g - 3 + FW[18]));       // 同じ日のうちの復習: 効果は小さい
    else if (g === 1) s = Math.min(m.s, FW[11] * Math.pow(m.d, -FW[12]) * (Math.pow(m.s + 1, FW[13]) - 1) * Math.exp(FW[14] * (1 - R)));
    else s = m.s * (1 + Math.exp(FW[8]) * (11 - m.d) * Math.pow(m.s, -FW[9]) * (Math.exp(FW[10] * (1 - R)) - 1) * (g === 2 ? FW[15] : g === 4 ? FW[16] : 1));
    var d = m.d - FW[6] * (g - 3) * (10 - m.d) / 9;
    return { s: clamp(s, 0.1, 3650), d: clamp(FW[7] * d0(4) + (1 - FW[7]) * d, 1, 10) };
  }
  function newCard(id, dir, now) {
    return { id: id, dir: dir, state: 'new', step: 0, ivl: 0, ease: 2.5, due: now || 0, reps: 0, lapses: 0, last: 0 };
  }
  function review(card, grade, now, k) {   // k: 自分の忘れやすさによる間隔の倍率(personalFactor)。省略時 1
    var c = Object.assign({}, card), rev = card.state === 'review';
    var days = card.last ? Math.max(0, (now - card.last) / DAY) : rev ? card.ivl : 0;
    var m = nextMem(memOf(card), grade, days);
    c.s = m.s; c.d = m.d; c.reps++; c.last = now; k = k || 1;
    if (!rev) {
      if (grade === 1) {
        if (c.state !== 'new' && c.reps > 1) c.lapses = (c.lapses || 0) + 1;   // 一度見たのに思い出せなかった
        c.step = 0; c.due = now + STEPS[0] * 60000; if (c.state === 'new') c.state = 'learning'; return c;
      }
      var f = missFactor(c.lapses) * k;
      if (grade === 2) { c.due = now + STEPS[Math.min(c.step, STEPS.length - 1)] * 60000 * 1.5; if (c.state === 'new') c.state = 'learning'; return c; }
      if (card.state === 'new' && card.dir === 's') {   // 瞬間英作文: 初めて見た文を自力で言えた = その型は使える。10分後の聞き直しだけ省き、翌日の確認は残す(翌日も省くと定着が落ちる)
        c.state = 'review'; c.ivl = grade === 4 ? clamp(Math.round(c.s * k), 1, 4) : 1; c.due = now + c.ivl * DAY; return c;
      }
      c.step++;
      // 卒業: 10分後も言えた時、簡単だった時、または前に見てから半日以上たっても言えた時
      if (grade === 4 || c.step >= STEPS.length || (card.reps > 0 && days >= 0.5)) {
        var top = grade === 4 ? 4 : c.state === 'relearning' || days >= 0.5 ? 3 : 1;   // 覚えたての語は長くあけない(翌日に確認)
        c.state = 'review'; c.ivl = clamp(Math.round(c.s * f), 1, top); c.due = now + c.ivl * DAY;
      } else { if (c.state === 'new') c.state = 'learning'; c.due = now + STEPS[c.step] * 60000; }
      return c;
    }
    if (grade === 1) {
      c.lapses = (c.lapses || 0) + 1; c.ivl = Math.max(1, Math.round(c.s));
      c.state = 'relearning'; c.step = 0; c.due = now + STEPS[0] * 60000; return c;
    }
    // その日のうちの確認(寝る前の復習)で言えた時は、次の予定を変えない
    if (card.last && startOfDay(card.last) === startOfDay(now)) return c;
    var want = c.s * missFactor(c.lapses) * k, lo = card.ivl + (grade === 2 ? 0 : grade === 3 ? 1 : 2), hi = card.ivl * (grade === 2 ? 1.2 : grade === 3 ? 3 : 4);
    if (grade === 2) lo = Math.max(1, card.ivl * missFactor(c.lapses));   // 難しい: ほとんど伸ばさない
    // 予定より遅れて復習したのに言えた時は、あいた日数を基準にしてよい
    if (grade > 2 && days > card.ivl) hi = Math.max(hi, days * 2);
    c.ivl = Math.min(MAX_IVL, Math.round(clamp(want, lo, Math.max(lo, hi))));
    c.due = now + c.ivl * DAY;
    return c;
  }
  /* 自分の忘れやすさ: 実際に思い出せた割合を、忘却曲線の予測と比べ、間隔の倍率を決める。
     n: 復習した枚数 / ok: 思い出せた枚数 / pred: 予測した確率の合計。記録が少ないうちは 1 に近づける */
  function personalFactor(n, ok, pred) {
    if (!n || n < 50) return 1;
    var p = clamp((pred + 45) / (n + 50), 0.5, 0.98), a = clamp((ok + 50 * p) / (n + 50), 0.5, 0.98);
    return clamp((Math.pow(p, -2) - 1) / (Math.pow(a, -2) - 1), 0.6, 1.2);
  }
  function markKnown(card, now) {      // 「もう知っている」: いきなり4日後の確認へ。そこで言えなければ通常の学習に戻る
    var c = Object.assign({}, card);
    c.state = 'review'; c.ivl = 4; c.due = now + 4 * DAY; c.reps++; c.last = now; c.known = true; c.s = 8; c.d = 4;
    return c;
  }
  function preview(card, now, k) {      // 各ボタンを押した時の次回(ボタンに「10分」「3日」と出す)
    return [1, 2, 3, 4].map(function (g) { return Math.max(0, review(card, g, now, k).due - now); });
  }
  function fmtIvl(ms) {
    var m = ms / 60000;
    if (m < 60) return Math.max(1, Math.round(m)) + '分';
    if (m < 1440) return Math.round(m / 60) + '時間';
    var d = m / 1440;
    if (d < 31) return Math.round(d) + '日';
    if (d < 365) return Math.round(d / 30) + 'か月';
    return (d / 365).toFixed(1) + '年';
  }
  // 単語の習得度: 0 未学習 / 1 学習中 / 2 定着中(認識できる) / 3 完全習得(日→英も 21日以上)
  function wordLevel(rec, prod) {
    if (!rec || rec.state === 'new') return 0;
    if (rec.state !== 'review') return 1;
    if (rec.ivl >= MASTER_DAYS && prod && prod.state === 'review' && prod.ivl >= MASTER_DAYS) return 3;
    return 2;
  }

  /* ---------- 3. 半年からの逆算 ----------
     目標語数(既定 3,000語 = 話し言葉の約95%をカバー)を、最後の2週間(仕上げ・新出なし)を除いた日数で割る。
     遅れた日は残りの日に自動で上乗せ、ただし1日の上限(既定35語)と復習の渋滞(期限切れが多い日は新出を減らす)で抑える。 */
  var PLAN = { days: 182, finalDays: 14, target: 4000, known: 1500, maxNew: 35, minNew: 5, reviewCap: 250 };
  function dayIndex(startMs, now) { return Math.floor((startOfDay(now) - startOfDay(startMs)) / DAY); }
  function startOfDay(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function newPerDay(opts) {
    var p = Object.assign({}, PLAN, opts.plan || {});
    var day = opts.day, introduced = opts.introduced, dueCount = opts.dueCount || 0;
    var newDays = p.days - p.finalDays;
    var remainDays = Math.max(1, opts.remainDays != null ? opts.remainDays : newDays - day);   // remainDays: 休みの曜日を除いた、残りの学習日
    var remainWords = Math.max(0, p.target - p.known - introduced);   // 中学英語と当たり前の語(約1,500語)は最初から知っている数に入れる
    if (day >= newDays) return { n: 0, base: 0, behind: 0, reason: '仕上げの期間のため、新しい語は出しません。復習とアウトプットに集中しましょう' };
    var base = Math.ceil(remainWords / remainDays), n = base, behind = 0, reason = '残り' + remainWords + '語 ÷ 残り' + remainDays + (opts.remainDays != null ? '学習日' : '日');
    /* 遅れの取り戻し: 予定のペース(全体 ÷ 新出を出す学習日)で今日までに出ているはずの語数と比べ、
       足りない分は残りの全日数に薄く広げるのではなく、約1週間(CATCH 学習日)で取り戻す */
    if (opts.totalDays && opts.doneDays != null) {
      var pace = (p.target - p.known) / opts.totalDays;
      behind = Math.max(0, Math.round(pace * opts.doneDays) - introduced);
      if (behind > 0) {
        n = Math.max(base, Math.ceil(pace + behind / Math.min(CATCH, remainDays)));
        reason = '予定のペース ' + Math.ceil(pace) + '語 + 遅れ' + behind + '語を約' + Math.min(CATCH, remainDays) + '学習日で取り戻す分';
      }
    }
    n = Math.max(p.minNew, Math.min(p.maxNew, n));
    /* 復習の渋滞: ふだんの復習(新出×8枚)の2倍を超えたら新出を控える。以前は150枚で減らしていたが、
       これは1日17語のふつうの量とほぼ同じで、毎日のように新出が減って遅れの原因になっていた */
    var normal = Math.max(80, Math.ceil(pace0(p, opts)) * 8);
    if (dueCount > normal * 3) { n = Math.max(p.minNew, Math.round(n * 0.4)); reason += '（復習が' + dueCount + '枚たまっているため、まず復習を優先します）'; }
    else if (dueCount > normal * 2) { n = Math.round(n * 0.7); reason += '（復習が多めのため、新しい語を少し控えています）'; }
    if (remainWords === 0) { n = 0; reason = '目標の語数に到達しました。復習で「完全習得」を増やしましょう'; }
    return { n: n, base: base, behind: behind, reason: reason };
  }
  var CATCH = 5;   // 1週間 = 5学習日
  function pace0(p, opts) { return opts.totalDays ? (p.target - p.known) / opts.totalDays : (p.target - p.known) / (p.days - p.finalDays); }
  /* ---------- 休みの曜日(週5日など) ----------
     off: 休みの曜日の配列(0=日 … 6=土)。学習日だけで逆算し、復習の予定日が休みに当たる時は学習日へずらす */
  function isOff(ms, off) { return !!off && off.indexOf(new Date(ms).getDay()) >= 0; }
  function studyDays(fromMs, toMs, off) {   // [from, to) の日のうち、休みでない日の数
    var n = 0, d = startOfDay(fromMs), end = startOfDay(toMs);
    if (!off || !off.length) return Math.max(0, Math.round((end - d) / DAY));
    if (off.length >= 7) return 0;
    for (var x = new Date(d); x.getTime() < end; x.setDate(x.getDate() + 1)) if (!isOff(x.getTime(), off)) n++;
    return n;
  }
  function adjustDue(card, off) {
    // 1日以上あとの復習が休みの日に当たる時: 間隔が短い(3日未満)ものは次の学習日へ、長いものは前の学習日へ寄せる
    // (休み明けに復習がたまらないように。前に寄せても間隔はほぼ同じで、記憶には不利にならない)
    if (!off || !off.length || off.length >= 7 || card.state !== 'review' || !isOff(card.due, off)) return card;
    var c = Object.assign({}, card), back = c.ivl >= 3, d = new Date(c.due);
    var lastDay = startOfDay(c.last || 0);
    for (var i = 0; i < 7 && isOff(d.getTime(), off); i++) {
      d.setDate(d.getDate() + (back ? -1 : 1));
      if (back && startOfDay(d.getTime()) <= lastDay) { back = false; d = new Date(c.due); i = -1; }   // 前に寄せると復習した日以前になる時は後ろへ
    }
    c.due = d.getTime(); return c;
  }
  /* 復習の枚数をならす: 予定日の前後(間隔の約1割、最大4日)で、いちばん枚数の少ない学習日に置く。
     間隔が1割ほど前後しても記憶にはほとんど影響しない。counts: { 日の始まり(ms): 枚数 } */
  function spreadDue(card, off, counts) {
    if (card.state !== 'review' || card.ivl < 3) return adjustDue(card, off);
    var w = Math.min(4, Math.max(1, Math.round(card.ivl * 0.1))), best = null, lastDay = startOfDay(card.last || 0);
    for (var k = -w; k <= w; k++) {
      var d = new Date(card.due); d.setDate(d.getDate() + k);
      var day = startOfDay(d.getTime()); if (isOff(day, off) || day <= lastDay) continue;
      var score = (counts[day] || 0) + Math.abs(k) * 0.5 + (k > 0 ? 0.1 : 0);   // 同じくらいなら予定日に近い方、早い方
      if (!best || score < best.score) best = { score: score, due: d.getTime() };
    }
    return best ? Object.assign({}, card, { due: best.due }) : adjustDue(card, off);
  }
  /* 日→英で言えた語は、意味もわかっている。英→日も復習したものとして予定を先へ送り、同じ語を二度聞かない */
  function creditRecognition(r, now) {
    if (!r || r.state !== 'review' || startOfDay(r.last || 0) === startOfDay(now)) return null;
    var c = review(r, 3, now); c.reps = r.reps; return c;
  }
  /* 瞬間英作文の新しい文の選び方。型ごとに、初めて見た文を自力で言えたか(f: 最初の評価)を見る。
     直近4文をすべて言えた型は「使える型」として後回しにし、まだ言えない型の文に時間を使う(残りの文は、ほかの型が終わってから出す) */
  function patternReady(firsts) { return firsts.length >= 4 && firsts.slice(-4).every(function (g) { return g >= 3; }); }
  function firstGrade(c) { return c.f || (c.lapses || c.state !== 'review' ? 2 : 3); }   // 以前の記録には f が無いので、間違えた回数から推定
  function pickSentence(sents, cards, maxG) {
    var by = {}, pool = sents.filter(function (x) { return !cards[x.id] && x.g <= maxG; });
    sents.forEach(function (x) { var c = cards[x.id]; if (c && c.reps) (by[x.g] = by[x.g] || []).push({ g: firstGrade(c), at: c.b || 0 }); });
    var ready = {}; Object.keys(by).forEach(function (g) { ready[g] = patternReady(by[g].sort(function (a, b) { return a.at - b.at; }).map(function (x) { return x.g; })); });
    return pool.find(function (x) { return !ready[x.g]; }) || pool[0] || null;
  }
  /* 素材の復習: 耳チェックで聞き取れなかった文(weak)の数で、次にいつ聞き直すかを決める。
     すべて聞き取れたら段を飛ばし、半分より多く聞き取れなければ同じ間隔でもう一度。最後の段を終えたら復習は終わり(due なし) */
  var PGAPS = [1, 3, 7, 16, 35];
  function passageNext(prev, weak, total, now) {
    var st = !prev ? (weak ? 0 : 2) : !weak ? prev.st + 2 : weak > total / 2 ? prev.st : prev.st + 1;
    return st >= PGAPS.length ? { st: st, due: 0 } : { st: st, due: now + PGAPS[st] * DAY };
  }
  function estimateReviews(nNew) {     // 定常状態の目安: 1日の復習 ≒ 新出 × 8(2方向で) 。1枚 6〜8秒
    var reviews = nNew * 8; return { reviews: reviews, minutes: Math.round((reviews * 7 + nNew * 20) / 60) };
  }
  // 6か月の段階。週で切る
  var PHASES = [
    { from: 0,   to: 28,  name: '1か月目: 土台づくり（中学文法の型を反射で言えるように）', grammar: [1, 8],  out: '書き写し + 3文日記', speak: 'シャドーイングはゆっくり（0.8倍）', talk: 0 },
    { from: 28,  to: 56,  name: '2か月目: 型を増やす（不定詞から仮定法まで）', grammar: [1, 16], out: '3文日記 → 5文日記', speak: '音読 → シャドーイング（等速）', talk: 0 },
    { from: 56,  to: 91,  name: '3か月目: 混ぜて言う（瞬間英作文の総合）', grammar: [1, 16], out: '5文日記 + 30秒の独り言', speak: 'シャドーイングと、英会話を始める（週2回）', talk: 2 },
    { from: 91,  to: 119, name: '4か月目: かたまりで話す（チャンク）', grammar: [1, 16], out: '1分の独り言（録音して聞き直す）', speak: 'オンライン英会話（週3回）', talk: 3 },
    { from: 119, to: 154, name: '5か月目: 言い直す（素材を自分の言葉で）', grammar: [1, 16], out: 'リテル（素材を見ずに1分で説明する）', speak: 'オンライン英会話（週5回）', talk: 5 },
    { from: 154, to: 182, name: '6か月目: 仕上げ（新出を止めて定着）', grammar: [1, 16], out: '2分スピーチ + 会話の振り返り', speak: 'オンライン英会話（毎日）', talk: 7 }
  ];
  function phaseOf(day) {
    for (var i = 0; i < PHASES.length; i++) if (day < PHASES[i].to) return Object.assign({ index: i }, PHASES[i]);
    return Object.assign({ index: PHASES.length - 1, done: true }, PHASES[PHASES.length - 1]);
  }

  /* ---------- 4. 文の採点 ---------- */
  var CONTRACT = { "i'm": 'i am', "you're": 'you are', "he's": 'he is', "she's": 'she is', "it's": 'it is', "we're": 'we are',
    "they're": 'they are', "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not', "aren't": 'are not',
    "wasn't": 'was not', "can't": 'can not', "cannot": 'can not', "won't": 'will not', "i'll": 'i will', "you'll": 'you will', "i've": 'i have',
    "haven't": 'have not', "wouldn't": 'would not', "what's": 'what is', "that's": 'that is', "there's": 'there is', "let's": 'let us', "i'd": 'i would' };
  function tokens(s) {
    s = String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ');
    var out = [];
    s.split(/\s+/).forEach(function (w) { if (!w) return; (CONTRACT[w] || w).split(' ').forEach(function (x) { out.push(x); }); });
    return out;
  }
  /* 単語の答え合わせ(日→英・穴埋めで同じ基準)。
     原形(例: oversleep)でも、例文の形(overslept)でも、規則的な変化(-s / -ed / -ing など)でも正解にする。
     句(order in, point out など)は、どれか1語の変化を許す。 */
  function inflect(w) {
    var v = [w], c = w.slice(0, -1), last = w.slice(-1), vow = /[aeiou]/;
    v.push(w + 's', w + 'es', w + 'ed', w + 'd', w + 'ing', w + 'er', w + 'est', w + 'ly');
    if (last === 'y' && !vow.test(w.slice(-2, -1))) v.push(c + 'ies', c + 'ied', c + 'ier', c + 'iest', c + 'ily');
    if (last === 'e') v.push(c + 'ing');
    if (/[^aeiou][aeiou][bdgklmnprt]$/.test(w)) v.push(w + last + 'ed', w + last + 'ing', w + last + 'er', w + last + 'est');
    if (/ie$/.test(w)) v.push(w.slice(0, -2) + 'ying');
    return v;
  }
  /* 自動判定は、前回の自分の評価を基準にする(前回「簡単」だった語を、正解したのに「できた」に下げない)
     sug: 今回の答えだけで決めた評価(3以上=正解 / 2=惜しい・形違い / 1=まったく違う)。last: 前回の評価
     正解 → 前回のまま(前回より上なら上げる)。惜しい → 前回から1つ下げる。まったく違う → もう一度 */
  function carryGrade(sug, last) {
    if (!last) return sug;
    if (sug >= 3) return Math.max(sug, last);
    if (sug === 2) return Math.max(1, last - 1);
    return 1;
  }
  function judgeWord(base, exForm, said, cloze) {   // exForm: 例文の形(あれば)。cloze: 穴埋めの問題か
    var b = tokens(String(base).replace(/~|…/g, ' ')), x = exForm ? tokens(String(exForm).replace(/~|…/g, ' ')) : null, a = tokens(said), aj = a.join(' ');
    var ok = aj === b.join(' ') || (x && aj === x.join(' '));
    if (!ok && a.length === b.length) {
      var diff = -1;
      for (var i = 0; i < b.length; i++) if (a[i] !== b[i]) { if (diff >= 0) { diff = -2; break; } diff = i; }
      if (diff >= 0 && inflect(b[diff]).indexOf(a[diff]) >= 0) ok = true;
    }
    var score = ok ? 100 : Math.max(diffWords(b.join(' '), said).score, x ? diffWords(x.join(' '), said).score : 0);
    // exact: 問題が求める形(単語だけの問題は原形、穴埋めは例文の形)と同じか。ok は形が違っても同じ語なら true
    var want = cloze && x ? x : b;
    return { ok: ok, exact: aj === want.join(' '), score: score };
  }
  function diffWords(target, said) {             // 単語単位の最長共通部分列で、手本の語ごとに 合っている/抜けた を返す
    var a = tokens(target), b = tokens(said), n = a.length, m = b.length, dp = [], i, j;
    for (i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var res = [], extra = []; i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { res.push({ w: a[i], ok: true }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { res.push({ w: a[i], ok: false }); i++; }
      else { extra.push(b[j]); j++; }
    }
    for (; i < n; i++) res.push({ w: a[i], ok: false });
    for (; j < m; j++) extra.push(b[j]);
    var lcs = dp[0][0];
    var score = n + m === 0 ? 0 : Math.round(200 * lcs / (n + m));   // 0〜100(手本と言った文の両方に対する一致の割合)
    return { words: res, extra: extra, score: score };
  }
  function bestMatch(alts, said) {
    var best = null;
    alts.forEach(function (t) { var d = diffWords(t, said); if (!best || d.score > best.score) { best = d; best.target = t; } });
    return best;
  }
  function gradeFromScore(score) { return score >= 95 ? 3 : score >= 75 ? 2 : 1; }

  var api = { DAY: DAY, STEPS: STEPS, MASTER_DAYS: MASTER_DAYS, PLAN: PLAN, PHASES: PHASES,
    parseWords: parseWords, parseCsv: parseCsv, judgeWord: judgeWord, carryGrade: carryGrade, parseSentences: parseSentences, parseExamples: parseExamples, exParts: exParts, exPlain: exPlain, exAnswer: exAnswer,
    newCard: newCard, review: review, missFactor: missFactor, retr: retr, recallNow: recallNow, personalFactor: personalFactor, MAX_IVL: MAX_IVL, markKnown: markKnown, preview: preview, fmtIvl: fmtIvl, wordLevel: wordLevel,
    dayIndex: dayIndex, startOfDay: startOfDay, isOff: isOff, studyDays: studyDays, adjustDue: adjustDue, spreadDue: spreadDue, creditRecognition: creditRecognition, patternReady: patternReady, passageNext: passageNext, firstGrade: firstGrade, pickSentence: pickSentence, newPerDay: newPerDay, estimateReviews: estimateReviews, phaseOf: phaseOf,
    tokens: tokens, diffWords: diffWords, bestMatch: bestMatch, gradeFromScore: gradeFromScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(this);

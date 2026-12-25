/* 簿記2級 仕訳道場 — 画面。記録は端末の localStorage(キー boki2-v1)だけに置き、外へは送らない */
(function () {
  'use strict';
  var B = window.BOKI, C = window.Core, KEY = 'boki2-v1', F = B.F;
  var $ = function (id) { return document.getElementById(id); };
  var BIG = {}; B.big.forEach(function (g) { BIG[g.id] = g; });
  var P = {}; B.list.forEach(function (p) { P[p.id] = p; });
  var UN = {}; B.units.forEach(function (u) { UN[u[0]] = u[1]; });
  var S = load(), ses = null, cur = null, inst = null, tick = null;

  /* ---------- 記録 ---------- */
  function blank() { return { v: 1, cards: {}, set: { exam: null, scope: 'both', base: 'known', cap: 15, theme: 'dark', ready: false }, log: {}, mocks: [], mock: null, draft: null, big: {}, bigd: null, bigl: null, ex: null, exl: null }; }
  function fix(o) { var b = blank(); if (!o || typeof o !== 'object' || o.v !== 1 || !o.cards || typeof o.cards !== 'object') return null; Object.keys(b).forEach(function (k) { if (o[k] == null) o[k] = b[k]; }); if (!Array.isArray(o.mocks)) o.mocks = []; o.set = Object.assign(b.set, o.set); return o; }
  function load() { try { return fix(JSON.parse(localStorage.getItem(KEY))) || blank(); } catch (e) { return blank(); } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('保存できませんでした。端末の空き容量を確かめてください'); } }
  function dk(t) { var d = new Date(t || Date.now()); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dayLog(k) { k = k || dk(); return S.log[k] || (S.log[k] = { n: 0, r: 0, ok: 0, c: {}, k: 0, ms: 0, pre: 0 }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(m) { var t = $('toast'); t.textContent = m; t.classList.toggle('hi', !!ses); t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('on'); }, 2600); }
  function md(t) { var d = new Date(t); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function standalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1); }

  /* ---------- 範囲と予定 ---------- */
  function scope() { return C.scopeOf(S.set); }
  function inS() { var s = scope(); return B.list.filter(function (p) { return C.inScope(p, s); }); }
  function card(id) { return S.cards[id] || C.newCard(id); }
  function lvl(id) { return C.level(S.cards[id]); }
  function dueIds(now) { var end = C.addDays(C.startOfDay(now), 1); return inS().filter(function (p) { var c = S.cards[p.id]; return c && c.st !== 'new' && c.due < end; }).map(function (p) { return p.id; }).sort(function (a, b) { return S.cards[a].due - S.cards[b].due; }); }
  /* 新しい論点の順番: 土台・商業・工業を、残りの割合に合わせて混ぜる。「基礎から」なら土台を先に */
  function newIds() {
    var g = [[], [], []];
    inS().forEach(function (p) { if (card(p.id).st === 'new') g[p.unit === 'a' ? 0 : p.unit < 'n' ? 1 : 2].push(p.id); });
    var out = S.set.base === 'new' ? g.shift() : [];
    var tot = g.map(function (a) { return a.length; }), done = tot.map(function () { return 0; }), all = tot.reduce(function (a, b) { return a + b; }, 0);
    for (var i = 0; i < all; i++) { var b = -1; g.forEach(function (a, j) { if (done[j] < tot[j] && (b < 0 || (done[j] + 1) / tot[j] < (done[b] + 1) / tot[b])) b = j; }); out.push(g[b][done[b]++]); }
    return out;
  }
  function today() {
    var now = Date.now(), L = dayLog(), due = dueIds(now), fresh = newIds(), sig = [S.set.exam, S.set.cap, scope()].join();
    if (!L.goal || L.sig !== sig) { L.goal = C.plan({ now: now, exam: S.set.exam, left: fresh.length + L.n, due: due.length, cap: S.set.cap }); L.sig = sig; }
    return { due: due, fresh: fresh.slice(0, Math.max(0, L.goal.n - L.n)), rest: fresh.length, goal: L.goal, L: L };
  }

  /* ---------- 画面の切り替え ---------- */
  var VIEWS = { today: vToday, train: vTrain, mock: vMock, map: vMap, log: vLog };
  function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
  function route() {
    var h = location.hash.slice(1);
    if (h === 'play') { if (ses) return; history.replaceState(null, '', '#today'); h = 'today'; }
    if (ses) { stash(); if (ses.ex) save(); ses = null; cur = null; }
    clearInterval(tick); closeSheet();
    if (!VIEWS[h]) h = 'today';
    $('play').classList.add('hide'); $('home').classList.remove('hide'); $('tabs').classList.toggle('hide', !S.set.ready);
    document.querySelectorAll('nav.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === h); });
    var left = S.set.exam ? Math.round((C.startOfDay(S.set.exam) - C.startOfDay(Date.now())) / C.DAY) : null;
    $('dayLabel').textContent = left == null ? '受験日 未設定' : left > 0 ? '試験まで ' + left + '日' : left === 0 ? '今日が試験日' : '受験日を過ぎました';
    if (S.set.ready) VIEWS[h](); else vStart();
    window.scrollTo(0, 0);
  }
  function draw(html) { $('view').innerHTML = html; }
  function theme() { document.documentElement.dataset.theme = S.set.theme; document.querySelector('meta[name=theme-color]').content = S.set.theme === 'light' ? '#f3ecdd' : '#0a1210'; }

  /* ---------- はじめに ---------- */
  function installCard() {
    if (standalone()) return '';
    var how = isIOS() ? '<ol class="small"><li>Safari の共有ボタン(□に↑)を押す</li><li>「ホーム画面に追加」→「追加」</li><li>ホーム画面の「簿記2級」から開く</li></ol>'
      : inst ? '<button class="btn primary" data-act="install">アプリを入れる</button>'
      : '<ol class="small"><li>Chrome の右上「︙」を押す</li><li>「ホーム画面に追加」または「アプリをインストール」</li><li>ホーム画面の「簿記2級」から開く</li></ol>';
    return '<div class="card"><h2>アプリとして開く</h2><p class="muted">ホーム画面に置くと、全画面で開き、電波がなくても使えます。' + (isIOS() ? '<b>iPhoneでは、Safariとアプリの記録は別々です。先に追加してから始めてください。</b>' : '') + '</p>' + how + '</div>';
  }
  var form = null;
  function examForm() {
    form = form || { exam: S.set.exam ? dk(S.set.exam) : '', scope: S.set.scope, base: S.set.base };
    var seg = function (k, v, t, d) { return '<button data-act="form" data-k="' + k + '" data-v="' + v + '" class="' + (form[k] === v ? 'on' : '') + '"><b>' + t + '</b>' + (d ? '<br><span class="muted small">' + d + '</span>' : '') + '</button>'; };
    return '<label class="f">受験日<input type="date" id="exam" value="' + form.exam + '" min="' + dk() + '"></label>' +
      (form.exam ? '<p class="note">' + (C.scopeOf({ exam: pdate(form.exam) }) === '27' ? '2027年度からの新しい出題区分表で出題します。' : '2026年度の出題区分表(手形・小切手を含む)で出題します。') + '</p>'
        : '<h3>受験日が決まっていない時の範囲</h3><div class="seg">' + seg('scope', 'both', '両方の年度', '2026年度と2027年度の範囲を全部') + seg('scope', '26', '2026年度だけ', '2027年3月31日までの試験') + seg('scope', '27', '2027年度だけ', '2027年4月1日からの試験。手形・小切手なし、新しいリース') + '</div>') +
      '<h3>3級の範囲は?</h3><div class="seg">' + seg('base', 'known', 'だいたい覚えている', '2級と混ぜながら確かめる') + seg('base', 'new', '自信がない', '3級の仕訳を先に固める') + '</div>';
  }
  function pdate(s) { var a = s.split('-'); return new Date(+a[0], a[1] - 1, +a[2]).getTime(); }
  function vStart() {
    draw('<div class="hero"><div class="big" style="font-size:25px">2級の仕訳を、<br>数字が変わっても書ける。</div><p class="sub" style="margin:10px 0 0">' + B.list.length + '論点。解くたびに金額が変わり、忘れる頃にもう一度出ます。電卓は解答欄の中にあります。</p></div>' + installCard() + '<div class="card">' + examForm() + '<button class="btn primary" data-act="start">はじめる</button></div>' +
      '<div class="card"><h2>機種変更した時</h2><button class="btn" data-act="import">記録を読み込む</button></div>');
  }

  /* ---------- 今日 ---------- */
  function counts(ids) { var n = [0, 0, 0, 0]; ids.forEach(function (id) { n[lvl(id)]++; }); return n; }
  function bar(n) { var t = n[0] + n[1] + n[2] + n[3] || 1; return '<div class="bar">' + [3, 2, 1].map(function (i) { return '<i class="l' + i + '" style="width:' + n[i] / t * 100 + '%"></i>'; }).join('') + '</div>'; }
  var LN = ['まだ', '覚え始め', '定着中', '習得'];
  function legend(n) { return '<div class="legend">' + [3, 2, 1, 0].map(function (i) { return '<span><i class="dot l' + i + '"></i>' + LN[i] + ' ' + n[i] + '</span>'; }).join('') + '</div>'; }
  function pct(a, b) { return b ? Math.floor(a / b * 100) + '%' : '0%'; }
  function vToday() {
    var t = today(), n = counts(inS().map(function (p) { return p.id; })), all = n[0] + n[1] + n[2] + n[3], todo = t.due.length + t.fresh.length, L = t.L, h = '';
    var cl = weakest();
    if (S.set.exam && t.goal.days <= 0) h += '<div class="card"><h2>次の受験日を決めましょう</h2><p class="muted">' + t.goal.why + '</p><button class="btn" data-act="settings">受験日を変える</button></div>';
    h += '<div class="hero"><div class="row"><div class="g"><div class="lab">今日の分</div>' + (todo ? '<div class="cnt">' + todo + '<small>問</small></div><div class="sub">復習 ' + t.due.length + '・新しい論点 ' + t.fresh.length + '<br>約' + Math.max(1, Math.round(todo * 1.3)) + '分</div>'
      : '<div class="cnt txt">終わりました</div><div class="sub">' + nextDue() + '</div>') + '</div>' + ring(n, all) + '</div>' +
      (todo ? '<button class="btn primary" data-act="go" data-n="0">' + (L.n + L.r ? '続ける' : 'はじめる') + '</button>' + (todo > 7 ? '<button class="btn" data-act="go" data-n="5">5問だけ</button>' : '') : t.rest ? '<button class="btn" data-act="more">新しい論点をあと5つ進める</button>' : '') + week() + '</div>';
    h += '<div class="card"><h2>習得までの道のり</h2>' + bar(n) + legend(n) + '<p class="muted small">' + t.goal.why + '。</p>' + (L.n + L.r ? '<p class="muted small">今日解いた ' + (L.n + L.r) + '問、正解 ' + pct(L.ok, L.n + L.r) + '</p>' : '') + '</div>';
    if (cl) h += '<div class="card"><h2>最近のケアレスミス</h2><p>いちばん多いのは<b>「' + C.CTYPE[cl.t] + '」</b>(14日間で' + cl.n + '回)</p><p class="muted small">' + TIPS[cl.t] + '</p><button class="btn" data-act="careless">ケアレス特訓</button></div>';
    var bn = Object.keys(S.big).length, xl = exLast();
    if (!todo && all && n[3] / all >= 0.8 && (S.ex || (bn >= 8 && !S.bigd && (!xl || Date.now() - xl.t > 6 * C.DAY)))) h += '<div class="card"><h2>' + (S.ex ? '模試の途中です' : '100点の模試で確かめる') + '</h2><p class="muted">' + (S.ex ? '第1問から第5問までの通しの模試です。' : '第1問から第5問までを90分で通します。まとまった時間のある日に。') + '</p><button class="btn" data-act="' + (S.ex ? 'exhub">続きから' : 'exnew">はじめる') + '</button></div>';
    else if (!todo && all && n[3] / all >= 0.8) h += '<div class="card"><h2>次は総合問題</h2><p class="muted">仕訳の習得が' + pct(n[3], all) + 'になりました。第2問から第5問も始められます。</p><button class="btn" data-act="' + (S.bigd ? 'biggo' : 'bignew') + '" data-id="' + bigNextId() + '">' + (S.bigd ? '続きから' : '1題解く') + '</button></div>';
    draw(h + installCard());
  }
  function ring(n, all) {
    var R = 46, c = 2 * Math.PI * R, acc = n[0] + n[1] + n[2] + n[3] || 1, arc = function (v, col) { return v ? '<circle class="s" cx="52" cy="52" r="' + R + '" style="stroke:' + col + '" stroke-dasharray="' + v / acc * c + ' ' + c + '"/>' : ''; };
    return '<div class="ring" role="img" aria-label="習得 ' + pct(n[3], all) + '"><svg viewBox="0 0 104 104"><circle cx="52" cy="52" r="' + R + '"/>' + arc(n[1] + n[2] + n[3], '#d99a5b') + arc(n[2] + n[3], '#6fb6d6') + arc(n[3], '#8fe8c2') + '</svg><div><b>' + pct(n[3], all) + '</b>習得</div></div>';
  }
  function week() {   // 直近7日。解いた日に「済」の印
    var o = ''; for (var i = 6; i >= 0; i--) { var t = C.addDays(Date.now(), -i), l = S.log[dk(t)], on = l && l.n + l.r; o += '<span>' + (i ? '日月火水木金土'[new Date(t).getDay()] : '今日') + '<i class="' + (on ? 'on' : '') + (i ? '' : ' now') + '">' + (on ? '済' : '') + '</i></span>'; }
    return '<div class="week">' + o + '</div>';
  }
  var TIPS = {
    period: '式に月数を必ず書く。「取得日から決算日まで」を指で数えてから ×月数÷12。', tax: '税込か税抜か、税率は何%かを先に見る。', digit: '入れた後に、下の表示のカンマの位置を問題文と見比べる。',
    cond: '「すでに計上済み」「残額は掛け」「差額補充法」など、金額を変える言葉を先に探す。', omit: '答え合わせの前に、借方と貸方の合計をそろえる。', calc: '問題文の数字はタップで入れる。手で打つと写し間違いが起きます。'
  };
  function weakest(from, to) {
    var s = {}, now = Date.now(); from = from == null ? 14 : from; to = to || 0;
    for (var i = to; i < from; i++) { var l = S.log[dk(C.addDays(now, -i))]; if (l) Object.keys(l.c).forEach(function (k) { s[k] = (s[k] || 0) + l.c[k]; }); }
    if (from !== 14) return s;
    var b = Object.keys(s).sort(function (a, c) { return s[c] - s[a]; })[0]; return b ? { t: b, n: s[b] } : null;
  }
  function nextDue() { var d = inS().map(function (p) { return S.cards[p.id]; }).filter(function (c) { return c && c.due; }).map(function (c) { return c.due; }).sort(function (a, b) { return a - b; })[0]; return d ? '次の復習は' + md(d) + 'です。' : ''; }

  /* ---------- 特訓 ---------- */
  function byWeak(ids) { var now = Date.now(); return ids.slice().sort(function (a, b) { var x = S.cards[a], y = S.cards[b]; return lvl(a) - lvl(b) || (x && y ? C.recallAt(x, now) - C.recallAt(y, now) : 0); }); }
  function weakIds() { return byWeak(inS().filter(function (p) { var c = S.cards[p.id]; return c && c.st !== 'new' && lvl(p.id) < 3 && (c.miss || /[xo]/.test(c.h)); }).map(function (p) { return p.id; })); }
  function clIds() { return inS().filter(function (p) { var c = S.cards[p.id]; return c && c.cl; }).map(function (p) { return p.id; }).sort(function (a, b) { return (/c/.test(S.cards[b].h) - /c/.test(S.cards[a].h)) || S.cards[b].cl - S.cards[a].cl; }); }
  var MARK = { a: '基', b: '商', c: '債', d: '券', e: '固', f: '借', g: '外', h: '引', i: '税', j: '純', k: '決', l: '支', m: '連', n: '費', o: '部', p: '標', q: '工' };
  function mark(u) { return '<span class="mark' + (u >= 'n' ? ' k' : '') + '" aria-hidden="true">' + MARK[u] + '</span>'; }
  function vTrain() {
    var w = weakIds(), c = clIds(), h = '<div class="card"><h2>特訓</h2><p class="muted">予定とは別に解けます。間違えた論点は、今日の分に戻ります。1回10問まで。</p><div class="two"><button class="btn" data-act="weak"' + (w.length ? '' : ' disabled') + '>弱点<br><span class="muted small">' + w.length + '論点</span></button><button class="btn" data-act="careless"' + (c.length ? '' : ' disabled') + '>ケアレス<br><span class="muted small">' + c.length + '論点</span></button></div></div><div class="card"><h2>組を選ぶ</h2>';
    B.units.forEach(function (u) { var ids = inS().filter(function (p) { return p.unit === u[0]; }).map(function (p) { return p.id; }), n = counts(ids); if (ids.length) h += '<button class="item" data-act="unit" data-u="' + u[0] + '">' + mark(u[0]) + '<span class="g">' + u[1] + bar(n) + '</span><span class="n">' + n[3] + '/' + ids.length + '</span></button>'; });
    draw(h + '</div>');
  }

  /* ---------- 模試 ---------- */
  var MOCKSEC = 20 * 60;
  function vMock() {
    var m = S.mock, x = exLast(), h = '<div class="card"><h2>100点の模試</h2><p class="muted">第1問から第5問までを通しで解きます。90分、合格ラインは70点。どの問からでも解けて、途中で中断できます。</p>' + (x ? '<p class="muted small">前回 ' + x.s + '点(' + md(x.t) + ')</p>' : '') +
      (S.ex ? '<button class="btn primary" data-act="exhub">続きから(' + exClock() + ')</button><button class="btn" data-act="exask">新しく始める</button>' : '<button class="btn" data-act="exnew">はじめる</button>') + (S.exl ? '<button class="btn" data-act="exlast">前回の答え合わせを見る</button>' : '') + '</div>';
    h += '<div class="card"><h2>仕訳の模試</h2><p class="muted">商業簿記の仕訳5問と工業簿記の仕訳3問。1問4点、32点満点、目標20分。要点や見直しの注意は出ません。結果は復習の予定に入ります。</p>' +
      (m ? '<button class="btn primary" data-act="mockgo">続きから(' + (m.i + 1) + '問目)</button><button class="btn" data-act="mocknew">新しく始める</button>' : '<button class="btn primary" data-act="mocknew">はじめる</button>') + '</div>';
    if (S.mocks.length) h += '<div class="card"><h2>これまでの結果</h2><table><tr><th>日付</th><th>点</th><th>ケアレス</th><th>時間</th></tr>' + S.mocks.slice(-12).reverse().map(function (x) { return '<tr><td>' + md(x.t) + '</td><td>' + x.s + ' / ' + (x.f ? 100 : 32) + '</td><td>' + x.c + '</td><td>' + mmss(x.u) + '</td></tr>'; }).join('') + '</table></div>';
    draw(h + bigList());
  }
  /* ---------- 総合問題(第2問〜第5問) ----------
     S.big = 問題ごとの成績と次の時期 / S.bigd = 解いている途中 / S.bigl = 最後に解いた答え */
  function readyJ() { var n = counts(inS().map(function (p) { return p.id; })); return n[3] / (n[0] + n[1] + n[2] + n[3] || 1); }
  function bigNextId() {   // 時期が来たもの → まだのもの → 点の低いもの
    var now = Date.now(), last = S.bigl && S.bigl.id, a = B.big.map(function (g) { return g.id; });
    var w = function (id) { var b = S.big[id]; var x = b && b.h[b.h.length - 1] / BIG[id].pt * 20; return (id === last ? 1e6 : 0) + (b ? b.due <= now ? x : 1000 + x : 100); };
    return a.sort(function (x, y) { return w(x) - w(y); })[0];
  }
  var bigOpenQ = 0;
  function bigList() {
    var now = Date.now(), d = S.bigd && BIG[S.bigd.id] ? S.bigd : null, r = readyJ(), h = '<div class="card"><h2>第2問〜第5問の総合問題</h2><p class="muted">資料の数字を押して、解答欄にそのまま入れられます。第2問・第3問は20点、第4問は16点、第5問は12点。毎日の仕訳の予定には入りません。</p>' +
      (r < 0.8 ? '<p class="note">いまは仕訳が先です(習得 ' + pct(r, 1) + ')。仕訳の習得が80%を超えた頃に始めると、進みが速くなります。先に試しても構いません。</p>' : '') +
      (d ? '<button class="btn primary" data-act="biggo">続きから: ' + esc(BIG[d.id].title) + '</button>' : '<button class="btn' + (r < 0.8 ? '' : ' primary') + '" data-act="bignew" data-id="' + bigNextId() + '">おまかせで1題</button>') + (S.bigl && BIG[S.bigl.id] ? '<button class="btn" data-act="biglast">前回の総合問題の答え合わせを見る</button>' : '');
    [[2, '二', '連結・個別論点'], [3, '三', '決算'], [4, '四', '原価計算'], [5, '五', '差異分析・CVP・直接原価']].forEach(function (z) {
      var k = z[0], gs = B.big.filter(function (g) { return g.q === k; }), dn = gs.filter(function (g) { return S.big[g.id]; }).length;
      h += '<details' + (bigOpenQ === k ? ' open' : '') + '><summary data-act="bigq" data-k="' + k + '"><span class="mark' + (k % 2 ? ' k' : '') + '" aria-hidden="true">' + z[1] + '</span><span>第' + k + '問<br><span class="muted small">' + z[2] + '・' + dn + ' / ' + gs.length + '種類</span></span></summary>' + gs.map(function (g) {
        var b = S.big[g.id], s = b && b.h[b.h.length - 1]; return '<button class="item" data-act="bigask" data-id="' + g.id + '"><span class="g">' + esc(g.title) + '<br><span class="muted small">約' + g.min + '分' + (b ? b.due <= now ? '・もう一度解く時期' : '・次は' + md(b.due) : '') + '</span></span><span class="n">' + (b ? s + ' / ' + g.pt : 'まだ') + '</span></button>'; }).join('') + '<div style="height:10px"></div></details>';
    });
    return h + '</div>';
  }
  function bigSheet(id) {
    var g = BIG[id], b = S.big[id];
    sheet('<div class="muted small">第' + g.q + '問・約' + g.min + '分</div><h2>' + esc(g.title) + '</h2><p>' + esc(g.note) + '</p>' + (b ? '<p class="muted small">これまでの点: ' + b.h.join(' → ') + '</p>' : '') + (S.bigd && BIG[S.bigd.id] ? '<p class="warnbox">解いている途中の「' + esc(BIG[S.bigd.id].title) + '」は消えます。</p>' : '') + '<button class="btn primary" data-act="bignew" data-id="' + id + '">新しい数字で解く</button><button class="btn" data-act="fix">やめる</button>');
  }
  function bigSig(q) { return C.hash(JSON.stringify([q.ans, q.doc])); }
  function bigBuild(r) { if (!r || !BIG[r.id]) return null; var q = C.build(BIG[r.id], r.seed, r.turn, r.sc); return bigSig(q) === r.sig ? q : null; }
  function bigNew(id) {
    S.bigd = bigMake(id, scope()); save(); bigOpen();
  }
  function bigMake(id, sc) { var r = { id: id, seed: Math.floor(Math.random() * 1e9), turn: (S.big[id] || { n: 0 }).n, sc: sc, u: 0 }, q = C.build(BIG[id], r.seed, r.turn, sc); r.sig = bigSig(q); r.a = q.f.map(function () { return ''; }); return r; }
  function bigCur(r, q) {
    cur = { p: BIG[r.id], q: q, a: { m: r.a.slice() }, act: q.solo ? null : { i: Math.max(0, r.a.findIndex(function (x, i) { return !x && !q.f[i][3]; })), f: 'v' }, tape: [], tab: q.solo ? 'ans' : 'doc', full: { doc: false, ans: true }, y: { doc: 0, ans: 0 }, g: null };
    paint(true);
  }
  function bigOpen() {
    var r = S.bigd, q = bigBuild(r); closeSheet();
    if (!q) { S.bigd = null; save(); route(); return toast('問題が新しくなったため、途中の解答は使えません。もう一度始めてください'); }
    ses = { mode: 'big', r: r }; go('play'); showPlay();
    bigCur(r, q);
    clearInterval(tick); tick = setInterval(function () { if (document.hidden || !ses || ses.mode !== 'big' || ses.over) return; r.u++; var c = document.querySelector('.ptop .c'); if (c) c.textContent = mmss(r.u) + ' / ' + cur.p.min + '分'; if (r.u % 10 === 0) stash(); }, 1000);
  }
  function bigVal(q, a) { return q.f.map(function (f, i) { return f[3] ? a[i] || null : val(a[i]); }); }
  function paintBig(fresh) {
    var el = $('play'), mid = el.querySelector('.pmid'), q = cur.q, k = cur.act, n = cur.a.m.filter(Boolean).length, h = '';
    if (mid && !fresh) cur.y[cur.on] = mid.scrollTop;
    var turned = cur.on !== cur.tab; cur.on = cur.tab;
    if (mid && !fresh && !turned) {   // 同じ面の入力では、変わった所だけ直す(長い資料を描き直さない)
      mid.querySelectorAll('[data-act=bcell]').forEach(function (b) { var i = +b.dataset.i, v = val(cur.a.m[i]), t = bigAmt(v); b.classList.toggle('on', !!k && k.i === i); if (b.dataset.t !== String(v)) { b.innerHTML = t; b.dataset.t = String(v); } });
      mid.querySelectorAll('[data-act=bopt]').forEach(function (b) { b.classList.toggle('on', cur.a.m[+b.dataset.i] === q.f[+b.dataset.i][3][+b.dataset.j]); });
      el.querySelector('.ptop .bar i').style.width = n / q.f.length * 100 + '%';
      var tabA = el.querySelector('.btabs [data-t=ans]'); if (tabA) tabA.textContent = '解答欄 ' + n + '/' + q.f.length;
      el.querySelector('.pbot').innerHTML = bigPanel();
      return bigSeek(el, mid, false);
    }
    if (cur.tab === 'doc') h = '<p class="qhead">' + badge(q) + '第' + cur.p.q + '問 ' + esc(cur.p.title) + '</p><div class="qt">' + esc(q.t) + '</div>' + q.doc.map(function (d) { return '<div class="card doc"><h2>' + esc(d.h) + '</h2>' + (d.p ? '<p>' + qtext(d.p, true) + '</p>' : '') + (d.tr ? table(d) : '') + '</div>'; }).join('');
    else h = (q.solo ? '<div class="qt">' + esc(q.t) + '</div>' : '') + q.ans.map(function (s) {
      return (s.h ? '<h3 class="bh">' + esc(s.h) + '</h3>' : '') + s.c.map(function (x) {
        if (x.o) return '<div class="tf"><p>' + (q.solo ? (x.i + 1) + '. ' : '') + esc(x.l) + '</p><div class="two">' + x.o.map(function (o, j) { return '<button class="opt' + (cur.a.m[x.i] === o ? ' on' : '') + '" data-act="bopt" data-i="' + x.i + '" data-j="' + j + '">' + esc(o) + '</button>'; }).join('') + '</div></div>';
        if (x.g) return '<div class="mf gv"><span>' + esc(x.l) + '</span><button data-act="num" data-v="' + x.a + '">' + F(x.a) + '</button></div>';
        var v = val(cur.a.m[x.i]); return '<div class="mf' + (x.b ? ' sum' : '') + '"><span>' + esc(x.l) + '</span><button data-act="bcell" data-i="' + x.i + '" class="' + (k && k.i === x.i ? 'on' : '') + '">' + bigAmt(v) + '</button></div>';
      }).join('');
    }).join('');
    el.innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div class="bar"><i class="l3" style="width:' + n / q.f.length * 100 + '%"></i></div><div class="c">' + (ses.ex ? exClock() : mmss(ses.r.u) + ' / ' + cur.p.min + '分') + '</div></div>' +
      (q.solo ? '' : '<div class="btabs"><button data-act="btab" data-t="doc" class="' + (cur.tab === 'doc' ? 'on' : '') + '">資料</button><button data-act="btab" data-t="ans" class="' + (cur.tab === 'ans' ? 'on' : '') + '">解答欄 ' + n + '/' + q.f.length + '</button></div>') +
      '<div class="pmid">' + h + '</div><div class="pbot">' + bigPanel() + '</div>';
    mid = el.querySelector('.pmid'); mid.scrollTop = cur.y[cur.tab];
    bigSeek(el, mid, turned);
  }
  function bigAmt(v) { return v == null ? '<span class="ph muted">金額</span>' : F(v); }
  function bigSeek(el, mid, turned) {   // 選んだ欄を見える所へ
    var on = cur.tab === 'ans' && (cur.moved || turned) && mid.querySelector('.mf .on'); cur.moved = false;
    if (on) { var r = on.getBoundingClientRect(), b = mid.getBoundingClientRect(); if (r.bottom > b.bottom - 50) mid.scrollTop += r.bottom - b.bottom + 60; else if (r.top < b.top + 30) mid.scrollTop -= b.top - r.top + 40; }
    var e = el.querySelector('.disp .e'); if (e) e.scrollLeft = 0;
  }
  function table(d) { var num = d.th.length === 3 && d.th[1] === '勘定科目'; return '<div class="tw"><table class="' + (num ? 'tb' : '') + '"><tr>' + d.th.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr>' + d.tr.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + qtext(x, true) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>'; }
  function bigPanel() {
    var q = cur.q, k = cur.act, n = cur.a.m.filter(Boolean).length, end = ses.ex ? '<button class="btn primary" data-act="exhub">問の一覧へ</button>' : '<button class="btn primary" data-act="bend">採点する</button>';
    if (q.solo) return '<div class="pact" style="grid-template-columns:1fr;margin:0">' + end + '</div>';
    var h = '<div class="now"><button data-act="bmove" data-d="-1" aria-label="前の欄">‹</button><span>' + (k ? (q.f[k.i][4] ? '<small>' + esc(q.f[k.i][4]) + '</small>' : '') + esc(q.f[k.i][0]) : n < q.f.length ? '「有利・不利」などを選んでください' : '全部の欄が埋まりました') + '</span><button data-act="bmove" data-d="1" aria-label="次の欄">›</button></div>';
    var full = cur.full[cur.tab], sw = '<button class="btn" data-act="bkeys">' + (full ? '電卓を小さく' : '数字の電卓') + '</button>';
    if (k) h += disp() + (full ? keypad('00') : minipad());
    return h + (cur.tab === 'ans' ? '<div class="pact">' + sw + end + '</div>' : full ? '<div class="pact" style="grid-template-columns:1fr">' + sw + '</div>' : '');
  }
  function bigEnd() {
    var r = S.bigd, q = cur.q, g = C.gradeBig(q, bigVal(q, cur.a.m)), now = Date.now();
    r.a = cur.a.m; r.t = now; S.big[r.id] = C.nextBig(S.big[r.id], g.s, q.pt, now, S.set.exam); dayLog().ms += r.u * 1000;
    S.bigl = r; S.bigd = null; save(); bigResult(r, q);
  }
  function bigPs(q) { var o = []; q.js.concat(q.ans.reduce(function (a, s) { return a.concat(s.c); }, [])).forEach(function (j) { if (j.p && P[j.p] && C.inScope(P[j.p], scope()) && o.indexOf(j.p) < 0) o.push(j.p); }); return o; }
  function bigResult(r, q) {
    var v = bigVal(q, r.a), g = C.gradeBig(q, v), ng = [], b = S.big[r.id]; ses = { mode: 'big', r: r, over: true }; cur = null; clearInterval(tick); go('play'); showPlay();
    q.ans.forEach(function (s) { var a = []; s.c.forEach(function (x) { var l = x.l.replace(/\(金額だけ\)$|差異の合計は$|差異は$/, function (m) { return m.replace(/は$|\(金額だけ\)/, ''); }); if (!x.g && !x.b && !g.ok[x.i] && a.indexOf(l) < 0) a.push(l); }); if (a.length) ng.push((s.h ? '<b>' + esc(s.h) + '</b> ' : '') + a.map(esc).join('、')); });
    var row = function (x) {
      if (x.g) return ''; var ok = g.ok[x.i], y = v[x.i], f = function (z) { return x.o ? esc(z) : F(z); };
      return '<div class="l' + (ok ? '' : ' ng') + '">' + (ok ? '○ ' : '× ') + esc(x.l) + '<b>' + f(x.a) + (ok ? '' : '<small>解答: ' + (y == null ? 'なし' : f(y)) + '</small>') + '</b>' + (x.w ? '<span class="muted small">' + esc(x.w) + '</span>' : '') + '</div>';
    };
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid"><div class="done" style="padding-top:2vh"><div class="muted">第' + BIG[r.id].q + '問 ' + esc(BIG[r.id].title) + '</div><div class="big">' + g.s + ' / ' + q.pt + '点</div><p class="muted">' + q.f.length + '欄のうち ' + g.n + '欄が正解・' + (r.u ? mmss(r.u) : '通しの模試') + (b ? '・次は' + md(b.due) : '') + '</p></div>' +
      (ng.length && !q.solo ? '<div class="card"><h2>先に見直す欄</h2>' + ng.map(function (x) { return '<p>' + x + '</p>'; }).join('') + '<p class="muted small">合計の欄は、ここが直れば合うことがあります。</p></div>' : '') +
      q.ans.map(function (s) { return '<div class="ans"><h4>' + esc(s.h || '答え') + '</h4>' + s.c.map(row).join('') + '</div>'; }).join('') +
      (q.js.length ? '<div class="card"><h2>' + (BIG[r.id].q > 3 ? '解き方と仕訳' : '1つずつの仕訳') + '</h2>' + q.js.map(function (j) { var t = j.t.split('\n')[0]; return '<details><summary>' + esc(t.length > 34 ? t.slice(0, 33) + '…' : t) + '</summary><div class="ans">' + (j.t.length > 34 ? '<p class="muted small">' + esc(j.t) + '</p>' : '') + (j.d ? jt(j.d, j.c) : '<p>' + esc(j.n) + '</p>') + (j.w ? '<p class="small">' + esc(j.w) + '</p>' : '') + (j.p && P[j.p] && C.inScope(P[j.p], scope()) ? '<button class="btn" data-act="one" data-id="' + j.p + '">' + (j.d ? 'この仕訳を練習する' : 'この論点を練習する') + '</button>' : '') + '</div></details>'; }).join('') + '</div>' : '') +
      (q.doc.length ? '<div class="card"><details><summary>問題の資料</summary>' + q.doc.map(function (d) { return '<h3>' + esc(d.h) + '</h3>' + (d.p ? '<p>' + qtext(d.p, false) + '</p>' : '') + (d.tr ? table(d) : ''); }).join('') + '</details></div>' : '') +
      '<button class="btn primary" data-act="bigps">関係する論点を練習する</button><button class="btn" data-act="close">閉じる</button></div>';
    ses.ps = bigPs(q);
  }
  function mmss(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function mockSet(sc) {   // 商業5問・工業3問
    var used = {}, qs = [];
    function pick(units, n) {
      var pool = C.shuffle(inS().filter(function (p) { return units.indexOf(p.unit) >= 0; }), Math.random);
      for (var pass = 0; pass < 3 && n; pass++) pool.forEach(function (p) {
        if (!n || used[p.id] || (!pass && used[p.unit])) return;
        for (var k = 0; k < 6; k++) { var turn = Math.floor(Math.random() * 60), seed = Math.floor(Math.random() * 1e9); if (C.build(p, seed, turn, sc).type === 'j') { used[p.id] = used[p.unit] = 1; qs.push({ id: p.id, seed: seed, turn: turn }); n--; return; } }
      });
    }
    pick('bcdefghijkl', 5); pick('nopq', 3);
    return { sc: sc, qs: qs, ans: qs.map(function () { return null; }), i: 0, u: 0 };
  }
  function newMock() { S.mock = mockSet(scope()); save(); }
  function openMock() { ses = { mode: 'mock', m: S.mock }; go('play'); showPlay(); mockQ(S.mock.i); clearInterval(tick); tick = setInterval(function () { if (!document.hidden && ses && !ses.over) { ses.m.u++; var c = document.querySelector('.ptop .c'); if (c) { c.textContent = clock(); c.style.color = ses.m.u > MOCKSEC ? 'var(--warn)' : ''; } if (ses.m.u % 10 === 0) save(); } }, 1000); }
  function clock() { var r = MOCKSEC - S.mock.u; return r >= 0 ? '残り ' + mmss(r) : '超過 ' + mmss(-r); }
  function mk() { return ses.ex ? S.ex.j : S.mock; }
  function mockQ(i) { var m = mk(), x = m.qs[i]; m.i = i; ask(P[x.id], C.build(P[x.id], x.seed, x.turn, m.sc), m.ans[i]); }
  function jRes(m) { return m.qs.map(function (x, i) { var q = C.build(P[x.id], x.seed, x.turn, m.sc), a = m.ans[i] || blankAns(q); return { q: q, a: a, g: C.grade(q, core(q, a)) }; }); }
  function jRec(res, now) { var s = 0, c = 0; res.forEach(function (r) { if (r.g.ok) s += 4; if (r.g.kind === 'careless') c++; record(r.q.id, r.g.ok ? 3 : r.g.kind === 'careless' ? 'c' : 1, r.g, 0, now); }); return { s: s, c: c }; }
  function jHtml(res, a, b) { return res.map(function (r, i) { return '<details' + (r.g.ok ? '' : ' open') + '><summary>' + (r.g.ok ? '○' : r.g.kind === 'careless' ? '△' : '×') + ' ' + a + (i + 1) + b + ' ' + esc(P[r.q.id].title) + '</summary>' + '<div class="qt">' + qtext(r.q.t, false) + '</div>' + explain(P[r.q.id], r.q, r.a, r.g) + '</details>'; }).join(''); }
  function mockEnd() {
    var m = S.mock, now = Date.now(), res = jRes(m), t = jRec(res, now), s = t.s, c = t.c;
    dayLog().ms += m.u * 1000; S.mocks.push({ t: now, s: s, c: c, u: m.u }); S.mock = null; save(); ses.over = true; cur = null; clearInterval(tick);
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid"><div class="done" style="padding-top:2vh"><div class="muted">模試の結果</div><div class="big">' + s + ' / 32点</div><p class="muted">' + mmss(m.u) + ' ・ケアレスミス ' + c + '問</p></div>' +
      jHtml(res, '第', '問') + '<button class="btn primary" data-act="close">閉じる</button></div>';
  }

  /* ---------- 100点の模試(第1問〜第5問、90分) ----------
     S.ex = 解いている途中 { j: 仕訳8問, b: 総合問題4題, u: 秒 } / S.exl = 最後の結果。どの問からでも解ける */
  var EXSEC = 90 * 60, EX = [['一', '第1問 仕訳', 20, 0, 5], ['二', '第2問', 20, 0], ['三', '第3問', 20, 1], ['四', '第4問(1) 仕訳', 12, 5, 8], ['四', '第4問(2)', 16, 2], ['五', '第5問', 12, 3]];
  function exClock() { var r = EXSEC - S.ex.u; return r >= 0 ? '残り ' + mmss(r) : '超過 ' + mmss(-r); }
  function jSig(j) { return C.hash(JSON.stringify(j.qs.map(function (x) { return P[x.id] ? C.build(P[x.id], x.seed, x.turn, j.sc) : 0; }))); }
  function exOk(e) { return !!e && !!e.j && !!e.b && e.j.qs.every(function (x) { return P[x.id]; }) && jSig(e.j) === e.sig && e.b.every(bigBuild); }
  function exLast() { return S.mocks.filter(function (x) { return x.f; }).pop(); }
  function exNew() {
    var sc = scope(), j = mockSet(sc), e = { j: j, sig: jSig(j), u: 0 };
    e.b = [2, 3, 4, 5].map(function (k) {   // 解いた回数の少ない種類から。正誤だけの問題(solo)と、本試験では仕訳で出る本社工場会計(sub)は出さない
      var n = function (g) { return S.big[g.id] ? S.big[g.id].n : 0; }, a = B.big.filter(function (g) { return g.q === k && !C.build(g, 1, 0, sc).solo && !C.build(g, 1, 0, sc).sub; }), m = Math.min.apply(null, a.map(n)), g = C.shuffle(a.filter(function (x) { return n(x) === m; }), Math.random)[0];
      return bigMake(g.id, sc);
    });
    S.ex = e; save(); exHub();
  }
  function exStart(x) {
    ses = x; go('play'); showPlay(); clearInterval(tick);
    tick = setInterval(function () { if (document.hidden || !ses || !ses.ex) return; S.ex.u++; var c = document.querySelector('.ptop .c'); if (c) { c.textContent = exClock(); c.style.color = S.ex.u > EXSEC ? 'var(--warn)' : ''; } if (S.ex.u % 10 === 0) { stash(); save(); } }, 1000);
  }
  function exHub() {
    closeSheet();
    if (!exOk(S.ex)) { S.ex = null; save(); go('mock'); return toast('問題が新しくなったため、途中の模試は使えません。もう一度始めてください'); }
    exStart({ mode: 'hub', ex: true }); cur = null;
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div style="flex:1"></div><div class="c">' + exClock() + '</div></div><div class="pmid"><div class="card" style="margin-top:0"><h2>問の一覧</h2><p class="muted">どの問からでも解けます。解答は自動で保存され、あとで直せます。</p>' + EX.map(function (z, i) {
      var c = exCount(i); return '<button class="item" data-act="expart" data-i="' + i + '"><span class="mark' + (i > 2 ? ' k' : '') + '" aria-hidden="true">' + z[0] + '</span><span class="g">' + z[1] + '<br><span class="muted small">' + z[2] + '点' + (z[4] ? '' : '・' + esc(BIG[S.ex.b[z[3]].id].title)) + '</span></span><span class="n">' + (c[0] === c[1] ? '済 ' : '') + c[0] + '/' + c[1] + '</span></button>'; }).join('') + '</div></div><div class="pbot"><button class="btn primary" style="margin:0" data-act="exend">採点する</button></div>';
  }
  function exCount(i) {   // [答えた数, 全部の数]
    var z = EX[i], e = S.ex; if (!z[4]) { var a = e.b[z[3]].a; return [a.filter(Boolean).length, a.length]; }
    return [e.j.ans.slice(z[3], z[4]).filter(function (a) { return a && ['d', 'c'].every(function (s) { return a[s].some(function (l) { return l[0] && l[1]; }); }); }).length, z[4] - z[3]];
  }
  function exPart(i) {
    var z = EX[i], e = S.ex;
    if (z[4]) { exStart({ mode: 'mock', ex: true, lo: z[3], hi: z[4] }); mockQ(e.j.i >= z[3] && e.j.i < z[4] ? e.j.i : z[3]); }
    else { exStart({ mode: 'big', ex: true, r: e.b[z[3]] }); bigCur(ses.r, bigBuild(ses.r)); }
  }
  function exEnd() {
    var e = S.ex, now = Date.now(), t = jRec(jRes(e.j), now), s = t.s; closeSheet();
    e.b.forEach(function (r) { var q = bigBuild(r), g = C.gradeBig(q, bigVal(q, r.a)); s += g.s; S.big[r.id] = C.nextBig(S.big[r.id], g.s, q.pt, now, S.set.exam); });
    dayLog().ms += e.u * 1000; e.t = now; S.mocks.push({ t: now, s: s, c: t.c, u: e.u, f: 1 }); S.exl = e; S.ex = null; save(); exResult();
  }
  function exResult() {
    var e = S.exl; if (!exOk(e)) { S.exl = null; save(); go('mock'); return toast('問題が新しくなったため、前回の結果の中身は見られません'); }
    var res = jRes(e.j), pt = EX.map(function (z) { if (z[4]) return res.slice(z[3], z[4]).filter(function (r) { return r.g.ok; }).length * 4; var r = e.b[z[3]], q = bigBuild(r); return C.gradeBig(q, bigVal(q, r.a)).s; }), s = pt.reduce(function (a, b) { return a + b; }, 0);
    var w = EX.map(function (z, i) { return i; }).sort(function (a, b) { return (EX[b][2] - pt[b]) - (EX[a][2] - pt[a]); }).filter(function (i) { return pt[i] < EX[i][2]; }).slice(0, 2);
    ses = { mode: 'exr', over: true }; cur = null; clearInterval(tick); go('play'); showPlay();
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid"><div class="done" style="padding-top:2vh"><div class="muted">100点の模試</div><div class="big">' + s + ' / 100点</div><p class="muted">' + (s >= 70 ? '合格ラインの70点に届きました' : '合格ラインの70点まで、あと' + (70 - s) + '点') + '<br>' + mmss(e.u) + ' / 90分</p></div>' +
      '<div class="card"><h2>問ごとの点</h2>' + EX.map(function (z, i) { var full = pt[i] === z[2], x = '<span class="g">' + z[1] + (z[4] ? '' : '<br><span class="muted small">' + esc(BIG[e.b[z[3]].id].title) + '</span>') + '<span class="bar"><i class="l3" style="width:' + pt[i] / z[2] * 100 + '%"></i></span></span><span class="n">' + pt[i] + ' / ' + z[2] + '</span>'; return '<button class="item" data-act="exsee" data-i="' + i + '" aria-label="' + z[1] + 'の答え合わせ">' + x + '</button>'; }).join('') + '<p class="muted small">押すと答え合わせが開きます。</p></div>' +
      (w.length ? '<div class="card"><h2>先に直す所</h2><p>' + w.map(function (i) { return z1(i) + '(あと' + (EX[i][2] - pt[i]) + '点)'; }).join('、') + '</p><p class="muted small">落とした点が大きい順です。仕訳の間違いは、今日の復習に入りました。</p></div>' : '') + '<button class="btn primary" data-act="close">閉じる</button></div>';
    function z1(i) { return EX[i][1]; }
  }
  function exSee(i) {
    var z = EX[i], e = S.exl; if (!z[4]) { var r = e.b[z[3]]; bigResult(r, bigBuild(r)); ses.back = true; return; }
    ses = { mode: 'exr', over: true, back: true };
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="結果へ戻る">✕</button></div><div class="pmid"><h2>' + z[1] + '</h2>' + jHtml(jRes(e.j).slice(z[3], z[4]), '', '.') + '<button class="btn primary" data-act="close">結果へ戻る</button></div>';
  }

  /* ---------- 範囲 ---------- */
  function vMap() {
    var cov = C.coverage(scope()), has = cov.filter(function (s) { return s.ids.length; }).length, st = 0, ms = 0, secs = [], h;
    cov.forEach(function (s) { s.l = s.ids.map(lvl); s.m = s.l.length ? Math.min.apply(null, s.l) : 0; s.on = s.l.some(Boolean); if (s.on) st++; if (s.m === 3) ms++; var x = secs[secs.length - 1]; if (!x || x.t !== s.sec) secs.push(x = { t: s.sec, a: [] }); x.a.push(s); });
    var sc = scope();
    h = '<div class="card"><h2>出題区分表</h2><p class="muted small">' + (sc === '26' ? '2027年3月31日までの試験の範囲' : sc === '27' ? '2027年4月1日からの試験の範囲' : '2026年度と2027年度の両方の範囲') + '。3級の範囲も土台として含みます。</p><div class="kpi"><div><b>' + pct(has, cov.length) + '</b><span>カバー率</span></div><div><b>' + pct(st, cov.length) + '</b><span>着手率</span></div><div><b>' + pct(ms, cov.length) + '</b><span>習得率</span></div></div><p class="muted small">カバー率 = 問題がある項目 ÷ 全' + cov.length + '項目。習得率は、項目の論点がすべて習得になった割合です。</p><div class="legend">' + [0, 1, 2, 3].map(function (i) { return '<span><i class="dot l' + i + '"></i>' + LN[i] + '</span>'; }).join('') + '</div></div><div class="card"><h2>地図</h2><p class="muted small">1マスが区分表の1項目です。見出しを押すと中身が開きます。</p>';
    secs.forEach(function (x) { h += '<details><summary>' + esc(x.t) + ' <span class="muted small">' + x.a.filter(function (s) { return s.m === 3; }).length + '/' + x.a.length + '</span></summary><div class="its">' + x.a.map(function (s) { return '<button class="item flat" data-act="syl" data-k="' + s.k + '"><i class="dot l' + (s.m || (s.on ? 1 : 0)) + '"></i><span class="g">' + esc(s.t) + (s.v ? ' <span class="tag y">' + (s.v === '27' ? '2027年度から' : '2026年度まで') + '</span>' : '') + (s.lv === '3' ? ' <span class="muted small">3級</span>' : '') + '</span><span class="n">' + s.ids.length + '</span></button>'; }).join('') + '</div></details><div class="tiles" aria-hidden="true">' + x.a.map(function (s) { return '<i class="l' + (s.m || (s.on ? 1 : 0)) + '"></i>'; }).join('') + '</div>'; });
    draw(h + '</div>');
  }
  function sylSheet(k) {
    var s = C.coverage(scope()).filter(function (x) { return x.k === k; })[0];
    sheet('<h2>' + esc(s.t) + '</h2>' + s.ids.map(function (id) { return '<button class="item" data-act="pat" data-id="' + id + '"><i class="dot l' + lvl(id) + '"></i><span class="g">' + esc(P[id].title) + '</span><span class="n">' + LN[lvl(id)] + '</span></button>'; }).join(''));
  }
  function patSheet(id) {
    var p = P[id], c = card(id);
    sheet('<div class="muted small">' + UN[p.unit] + '</div><h2>' + esc(p.title) + '</h2><p>' + esc(p.point) + '</p><p class="warnbox">' + esc(p.warn) + '</p><p class="muted small">' + (c.n ? c.n + '回解いた・知識の間違い ' + c.miss + '・ケアレス ' + c.cl + (c.due ? '・次は' + md(c.due) : '') : 'まだ解いていません') + '</p><button class="btn primary" data-act="one" data-id="' + id + '">この論点を解く</button>');
  }

  /* ---------- 記録・設定 ---------- */
  function vLog() {
    var now = Date.now(), days = 0, i, l, wk = { a: 0, ok: 0, ms: 0, pre: 0 }, a = weakest(7), b = weakest(14.5, 7), rows = '';
    for (i = S.log[dk()] && dayLog().n + dayLog().r ? 0 : 1; (l = S.log[dk(C.addDays(now, -i))]) && l.n + l.r; i++) days++;
    for (i = 0; i < 7; i++) if ((l = S.log[dk(C.addDays(now, -i))])) { wk.a += l.n + l.r; wk.ok += l.ok; wk.ms += l.ms; wk.pre += l.pre; }
    Object.keys(C.CTYPE).forEach(function (k) { if (a[k] || b[k]) rows += '<tr><td>' + C.CTYPE[k] + '</td><td>' + (b[k] || 0) + '</td><td>' + (a[k] || 0) + '</td></tr>'; });
    draw('<div class="card"><h2>この7日間</h2><div class="kpi"><div><b>' + wk.a + '</b><span>解いた問題</span></div><div><b>' + pct(wk.ok, wk.a) + '</b><span>正解率</span></div><div><b>' + days + '日</b><span>連続</span></div></div><p class="muted small">学習時間 ' + Math.round(wk.ms / 60000) + '分・見直しで直せたミス ' + wk.pre + '回</p></div>' +
      '<div class="card"><h2>ケアレスミスの種類</h2>' + (rows ? '<table><tr><th>種類</th><th>前の7日</th><th>この7日</th></tr>' + rows + '</table>' : '<p class="muted">まだ記録がありません。</p>') + '</div>' +
      '<div class="card"><h2>設定</h2><button class="btn" data-act="settings">受験日と範囲</button><label class="f">1日の新しい論点の上限<select id="cap">' + [5, 10, 15, 20, 30].map(function (n) { return '<option' + (S.set.cap === n ? ' selected' : '') + ' value="' + n + '">' + n + '論点</option>'; }).join('') + '</select></label><label class="f">画面の色<select id="theme"><option value="dark"' + (S.set.theme === 'dark' ? ' selected' : '') + '>暗い</option><option value="light"' + (S.set.theme === 'light' ? ' selected' : '') + '>明るい</option></select></label></div>' +
      '<div class="card"><h2>記録の控え</h2><p class="muted small">記録はこの端末の中だけにあります。機種変更の前に書き出してください。</p><div class="two"><button class="btn" data-act="export">書き出す</button><button class="btn" data-act="import">読み込む</button></div><button class="btn danger" data-act="reset">記録を全部消す</button></div>' + installCard() +
      '<div class="card"><h2>範囲の出典</h2><p class="muted small">日本商工会議所「商工会議所簿記検定試験 出題区分表」。2026年度は2022年4月施行の表、2027年度は2026年7月31日最終制定の表。問題は区分表をもとに作ったもので、過去問ではありません。</p></div>');
  }
  function exportSheet() {
    var t = JSON.stringify(S), name = 'boki2-' + dk() + '.json', f = null; try { f = new File([t], name, { type: 'application/json' }); } catch (e) {}
    var can = f && navigator.canShare && navigator.canShare({ files: [f] });
    sheet('<h2>記録を書き出す</h2><p class="muted">ファイルに保存するか、コピーしてメモなどに貼ってください。</p><button class="btn primary" data-act="xfile">' + (can ? 'ファイルを保存・送る' : 'ファイルを保存') + '</button><button class="btn" data-act="xcopy">コピー</button>');
    exportSheet.f = can ? f : null; exportSheet.t = t; exportSheet.n = name;
  }
  function importSheet() { sheet('<h2>記録を読み込む</h2><p class="muted">いまの記録は、読み込んだ記録に置き換わります。</p><label class="f">ファイル<input type="file" id="ifile" accept=".json,application/json,text/plain"></label><label class="f">または、コピーした記録を貼る<textarea id="itext"></textarea></label><button class="btn primary" data-act="idoit">読み込む</button>'); }
  function doImport(t) { var o = null; try { o = fix(JSON.parse(t)); } catch (e) {} if (!o) return toast('このアプリの記録ではないようです'); S = o; S.set.ready = true; save(); form = null; theme(); closeSheet(); route(); toast('読み込みました(' + Object.keys(S.cards).length + '論点)'); }

  /* ---------- 解く ---------- */
  function showPlay() { $('home').classList.add('hide'); $('tabs').classList.add('hide'); $('play').classList.remove('hide'); }
  function begin(ids, mode) {
    if (!ids.length) return toast('出せる問題がありません');
    ses = { mode: mode, q: ids.slice(), total: ids.length, done: {}, n: 0, ok: 0, c: {}, k: 0, up: 0, t: Date.now() }; go('play'); showPlay(); closeSheet(); next();
  }
  function seedOf(c) { return C.hash(c.id + '/' + c.n + '/' + dk()); }
  function next() {
    if (!ses.q.length) return finish();
    var id = ses.q.shift(), c = card(id), seed = seedOf(c), q = C.build(P[id], seed, c.n, scope()), d = S.draft && S.draft.id === id && S.draft.seed === seed ? S.draft.a : null;
    ses.isNew = c.st === 'new'; ses.teach = ses.isNew && !d; ask(P[id], q, d);
  }
  function blankAns(q) { return q.type === 'j' ? { d: [['', '']], c: [['', '']] } : q.type === 'm' ? { m: q.f.map(function () { return ''; }) } : { s: null }; }
  function ask(p, q, a) {
    cur = { p: p, q: q, a: a ? JSON.parse(JSON.stringify(a)) : blankAns(q), act: q.type === 'j' ? { s: 'd', i: 0, f: 'a' } : q.type === 'm' ? { i: 0, f: 'v' } : null, tape: [], hint: false, t0: Date.now(), g: null, pre: false };
    paint(true);
  }
  function stash() {
    if (!cur || cur.g) return;
    if (ses.mode === 'big') { if (!ses.over) { ses.r.a = cur.a.m; if (!ses.ex) S.bigd = ses.r; save(); } }
    else if (ses.mode === 'mock') { if (!ses.over) { mk().ans[mk().i] = cur.a; save(); } }
    else { S.draft = { id: cur.q.id, seed: cur.q.seed, a: cur.a }; save(); }
  }
  /* 欄には式をそのまま入れておき、値は式から計算する */
  function val(e) { if (!e) return null; return C.calc(e.replace(/[+\-×÷(.]+$/, '')); }
  function core(q, a) {
    if (q.type === 'b') return bigVal(q, a.m);
    if (q.type === 's') return a.s; if (q.type === 'm') return a.m.map(val);
    var f = function (r) { return r.filter(function (l) { return l[0] || l[1]; }).map(function (l) { return [l[0], val(l[1])]; }); };
    return { d: f(a.d), c: f(a.c) };
  }
  function pad() { if (cur.q.type !== 'j') return; ['d', 'c'].forEach(function (s) { var r = cur.a[s], l = r[r.length - 1]; if (l[0] || l[1]) r.push(['', '']); while (r.length > 1 && !r[r.length - 2][0] && !r[r.length - 2][1] && !(cur.act && cur.act.s === s && cur.act.i >= r.length - 1)) r.pop(); }); }
  /* 問題文の数字をタップできるようにする。日付・番号・取得年など、計算に使わない数字は除く */
  function qtext(t, tap) {
    var re = /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?%?/g, out = '', last = 0, m;
    while ((m = re.exec(t))) {
      var b = t.slice(0, m.index), a = t.slice(m.index + m[0].length);
      var skip = !tap || /[第×#A-Za-z]$|#\d+-$|No\.$|No\.\d+-$|\d月$/.test(b) || /^月(?!数|割|額)|^[級分]の?[法品製]|^分の|^級|^-\d|^ドル ?$|^年\d|^か所/.test(a) || (/^日/.test(a) && /月$/.test(b)) || (/^年度/.test(a));
      out += esc(t.slice(last, m.index)) + (skip ? esc(m[0]) : '<button class="num" data-act="num" data-v="' + m[0].replace(/,/g, '') + '">' + m[0] + '</button>'); last = m.index + m[0].length;
    }
    return (out + esc(t.slice(last))).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }
  function badge(q) { return q.v ? '<span class="tag y">' + (q.v === '27' ? '2027年度から' : '2026年度まで') + '</span>' : ''; }
  function top() {
    if (ses.mode === 'mock') return '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div class="bar"><i class="l3" style="width:' + (ses.ex ? (mk().i - ses.lo + 1) / (ses.hi - ses.lo) : (S.mock.i + 1) / S.mock.qs.length) * 100 + '%"></i></div><div class="c">' + (ses.ex ? exClock() : clock()) + '</div></div>';
    var d = Object.keys(ses.done).length; return '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div class="bar"><i class="l3" style="width:' + d / ses.total * 100 + '%"></i></div><div class="c">' + d + ' / ' + ses.total + '</div></div>';
  }
  function paint(fresh) {
    if (ses.mode === 'big') return paintBig(fresh);
    var el = $('play'), mid = el.querySelector('.pmid'), y = fresh || !mid ? 0 : mid.scrollTop, p = cur.p, q = cur.q;
    if (ses.teach) {
      el.innerHTML = top() + '<div class="pmid"><p class="qhead">新しい論点 ・ ' + UN[p.unit] + '</p><div class="card" style="margin-top:0">' + mark(p.unit) + '<div style="height:10px"></div>' + badge(q) + '<div class="big" style="font-size:22px">' + esc(p.title) + '</div><p>' + esc(p.point) + '</p><p class="warnbox"><b>ミスしやすい所</b><br>' + esc(p.warn) + '</p></div></div><div class="pbot"><button class="btn primary" style="margin:0" data-act="teachok">問題を解く</button></div>'; return;
    }
    pad();
    var head = ses.mode === 'mock' ? (ses.ex ? '第' + (ses.lo ? 4 : 1) + '問 仕訳 ' + (mk().i - ses.lo + 1) + ' / ' + (ses.hi - ses.lo) : '第' + (S.mock.i + 1) + '問 / ' + S.mock.qs.length) + ' ・ ' + (p.unit < 'n' ? '商業簿記' : '工業簿記') : (q.type === 'j' ? '仕訳を答えなさい' : q.type === 'm' ? '金額を求めなさい' : '選びなさい');
    var h = '<p class="qhead">' + badge(q) + head + '</p><div class="qt">' + qtext(q.t, !cur.g) + '</div>';
    if (cur.g) { el.innerHTML = top() + '<div class="pmid">' + verdict() + h + explain(p, q, cur.a, cur.g) + '</div>' + after(); el.querySelector('.pmid').scrollTop = 0; return; }
    if (cur.hint) h += '<div class="note">' + esc(p.point) + '</div>';
    el.innerHTML = top() + '<div class="pmid">' + h + slots() + '</div><div class="pbot">' + panel() + '</div>';
    mid = el.querySelector('.pmid'); mid.scrollTop = y;
    var on = mid.querySelector('.cell .on,.mf .on'); if (on && !fresh) { var r = on.getBoundingClientRect(), b = mid.getBoundingClientRect(); if (r.bottom > b.bottom - 6) mid.scrollTop += r.bottom - b.bottom + 10; else if (r.top < b.top) mid.scrollTop -= b.top - r.top + 10; }
    var e = el.querySelector('.disp .e'); if (e) e.scrollLeft = 0;
  }
  function slots() {
    var q = cur.q, a = cur.a, k = cur.act;
    if (q.type === 's') return q.o.map(function (o, i) { return '<button class="opt' + (a.s === o ? ' on' : '') + '" data-act="opt" data-i="' + i + '">' + esc(o) + '</button>'; }).join('');
    if (q.type === 'm') return q.f.map(function (f, i) { var v = val(a.m[i]); return '<div class="mf"><span>' + esc(f[0]) + '</span><button data-act="mcell" data-i="' + i + '" class="' + (k && k.i === i ? 'on' : '') + '">' + (v == null ? '<span class="ph muted">金額</span>' : F(v)) + ' <small class="muted">' + esc(f[2] || '') + '</small></button></div>'; }).join('');
    return '<div class="jr">' + ['d', 'c'].map(function (s) {
      return '<div class="col"><div class="h">' + (s === 'd' ? '借方' : '貸方') + '</div>' + a[s].map(function (l, i) {
        var on = function (f) { return k && k.s === s && k.i === i && k.f === f ? ' on' : ''; }, v = val(l[1]);
        return '<div class="cell"><button class="a' + on('a') + '" data-act="cell" data-s="' + s + '" data-i="' + i + '" data-f="a">' + (l[0] ? esc(l[0]) : '<span class="ph">科目</span>') + '</button><button class="v' + on('v') + '" data-act="cell" data-s="' + s + '" data-i="' + i + '" data-f="v">' + (v == null ? '<span class="ph">金額</span>' : F(v)) + '</button></div>';
      }).join('') + '<div class="tot' + (tot('d') && Math.abs(tot('d') - tot('c')) < 0.005 ? ' bal' : '') + '">合計 <b>' + F(tot(s)) + '</b></div></div>';
    }).join('') + '</div>';
  }
  function tot(s) { return cur.a[s].reduce(function (x, l) { return x + (val(l[1]) || 0); }, 0); }
  function getE() { var k = cur.act; return cur.a.m ? cur.a.m[k.i] : cur.a[k.s][k.i][1]; }
  function setE(e) { var k = cur.act; if (cur.a.m) cur.a.m[k.i] = e; else cur.a[k.s][k.i][1] = e; }
  function show(e) { return e.replace(/\d+(\.\d*)?/g, function (n) { var x = n.split('.'); return x[0].replace(/\B(?=(\d{3})+$)/g, ',') + (x.length > 1 ? '.' + x[1] : ''); }); }
  function disp() {
    var e = getE(), v = val(e), op = /[^\d.]/.test(e);
    var h = '<div class="disp"><span class="e"><bdi>' + esc(op ? show(e) : '') + '</bdi></span><span class="r">' + (v == null ? (e ? '式を確かめて' : '0') : (op ? '= ' : '') + F(v)) + '</span></div>';
    if (cur.tape.length) h += '<div class="tape">' + cur.tape.map(function (n) { return '<button data-act="num" data-v="' + n + '">' + F(n) + '</button>'; }).join('') + '</div>';
    return h;
  }
  function keypad(last) {
    return '<div class="keys">' + ['7', '8', '9', '÷', '⌫', '4', '5', '6', '×', 'C', '1', '2', '3', '−', '(', '0', '000', '.', '+', ')', '%', '=', last].map(function (x) { return '<button class="key' + (/[÷×−+()%=]/.test(x) ? ' op' : /[⌫C差]/.test(x) ? ' fn' : '') + '" data-act="key" data-k="' + x + '"' + (x === '⌫' ? ' aria-label="1文字消す"' : x === 'C' ? ' aria-label="全部消す"' : '') + '>' + x + '</button>'; }).join('') + '<button class="key go" style="grid-column:span 2" data-act="key" data-k="入力">入力</button></div>';
  }
  function minipad() {   // 資料を広く見せる時の形。数字は資料を押して入れる
    return '<div class="keys">' + ['+', '−', '×', '÷', '⌫', '(', ')'].map(function (x) { return '<button class="key ' + (x === '⌫' ? 'fn" aria-label="1文字消す' : 'op') + '" data-act="key" data-k="' + x + '">' + x + '</button>'; }).join('') + (cur.tab === 'doc' ? '<button class="key fn" data-act="bkeys" aria-label="数字の電卓を出す">123</button>' : '<button class="key op" data-act="key" data-k="%">%</button>') + '<button class="key go" style="grid-column:span 2" data-act="key" data-k="入力">入力</button></div>';
  }
  function panel() {
    var q = cur.q, k = cur.act, h = '';
    if (k && k.f === 'a') {
      var sel = cur.a[k.s][k.i][0];
      h = '<div class="side ' + k.s + '"><b>' + (k.s === 'd' ? '借方' : '貸方') + '</b>の科目を選ぶ</div><div class="chips">' + q.cand.map(function (c, i) { return '<button class="chip' + (c === sel ? ' on' : '') + '" data-act="acc" data-i="' + i + '">' + esc(c) + '</button>'; }).join('') + (cur.a[k.s][k.i][0] || cur.a[k.s][k.i][1] ? '<button class="chip" style="color:var(--warn)" data-act="delrow">この行を消す</button>' : '') + '</div>';
    } else if (k) {
      h = disp() + keypad(q.type === 'j' ? '差額' : '00');
    }
    if (ses.mode === 'mock') { var m = mk(), last = m.i === (ses.ex ? ses.hi : m.qs.length) - 1; return h + '<div class="pact two"><button class="btn" data-act="mprev"' + (m.i > (ses.lo || 0) ? '' : ' disabled') + '>前の問題</button><button class="btn primary" data-act="' + (last ? ses.ex ? 'exhub' : 'mend' : 'mnext') + '">' + (last ? ses.ex ? '問の一覧へ' : '採点する' : '次の問題') + '</button></div>'; }
    return h + '<div class="pact"><button class="btn" data-act="hint">' + (cur.hint ? '要点を隠す' : '要点を見る') + '</button><button class="btn primary" data-act="check">答え合わせ</button></div>';
  }
  function press(x) {
    var e = getE();
    if (x === '−') x = '-';
    if (x === '⌫') e = e.slice(0, -1);
    else if (x === 'C') e = '';
    else if (x === '=') { var v = val(e); if (v == null) return; keep(e, v); e = String(v); }
    else if (x === '差額') { var s = cur.act.s, o = s === 'd' ? 'c' : 'd', d = tot(o) - (tot(s) - (val(e) || 0)); if (d <= 0) return toast('差額がありません。反対側の金額を先に入れてください'); e = String(Math.round(d * 1e6) / 1e6); }
    else if (x === '入力') { keep(e, val(e)); return advance(); }
    else if (/^[\d.]+$/.test(x)) {
      var n = (e.match(/[\d.]*$/) || [''])[0]; if (/[%)]$/.test(e)) return toast('先に ＋ − × ÷ を押してください');
      if (x === '.' && n.indexOf('.') >= 0) return; if (n.length + x.length > 13) return;
      if (n === '0' && x !== '.') { e = e.slice(0, -1); if (/^0+$/.test(x)) x = '0'; } else if (!n && /^0+$/.test(x)) x = '0'; else if (!n && x === '.') x = '0.';
      e += x;
    }
    else if (x === '(') { if (/[\d.%)]$/.test(e)) e += '×'; e += '('; }
    else if (x === ')') { if ((e.match(/\(/g) || []).length <= (e.match(/\)/g) || []).length || !/[\d%)]$/.test(e)) return; e += ')'; }
    else if (x === '%') { if (!/[\d)]$/.test(e)) return; e += '%'; }
    else { if (!e || /\($/.test(e)) { if (x !== '-') return; } else if (/[+\-×÷.]$/.test(e)) e = e.slice(0, -1); e += x; }
    setE(e); paint();
  }
  function keep(e, v) { if (v == null || !/[^\d.]/.test(e)) return; cur.tape = [v].concat(cur.tape.filter(function (n) { return n !== v; })).slice(0, 8); }
  function putNum(v) {   // 問題文や途中結果の数字を入れる。直前が数字なら置き換える
    if (cur.q.type === 's') return;
    if (!cur.act) cur.act = cur.a.m ? { i: 0, f: 'v' } : { s: 'd', i: 0, f: 'v' };
    if (cur.act.f === 'a') cur.act.f = 'v';
    var e = getE(); e = /\)$/.test(e) ? e + '×' : e.replace(/[\d.]+%?$/, ''); setE(e + v); paint();
  }
  function isPick(i) { return cur.q.type === 'b' && !!cur.q.f[i][3]; }
  function advance() {
    var k = cur.act;
    if (cur.a.m) { var n = cur.a.m.length, j; cur.moved = true; for (j = 1; j <= n; j++) if (!cur.a.m[(k.i + j) % n] && !isPick((k.i + j) % n)) { cur.act = { i: (k.i + j) % n, f: 'v' }; return paint(); } cur.act = null; return paint(); }
    pad();
    if (!cur.a[k.s][k.i][0]) { cur.act = { s: k.s, i: k.i, f: 'a' }; return paint(); }
    var td = tot('d'), tc = tot('c');
    if (Math.abs(td - tc) < 0.005) cur.act = null;
    else { var s = td > tc ? 'c' : 'd', r = cur.a[s], i = r.findIndex(function (l) { return !l[0] || !l[1]; }); if (i < 0) { r.push(['', '']); i = r.length - 1; } cur.act = { s: s, i: i, f: r[i][0] ? 'v' : 'a' }; }
    paint();
  }
  function check(force) {
    var q = cur.q, a = core(q, cur.a), c = card(q.id);
    if (q.type === 's' && a == null) return toast('1つ選んでください');
    if (q.type === 'j' && !a.d.length && !a.c.length) return toast('仕訳を入れてください');
    if (!force) {
      var w = C.precheck(q, a), again = /c/.test(c.h.slice(-3)) && q.type !== 's';
      if (w.length || again) {
        cur.pre = cur.pre || w.length > 0;
        return sheet('<h2>答え合わせの前に</h2>' + w.map(function (x) { return '<p class="warnbox">' + esc(x) + '</p>'; }).join('') + (again ? '<p class="note"><b>前にケアレスミスをした論点です</b><br>' + esc(cur.p.warn) + '</p>' : '') + '<button class="btn primary" data-act="fix">' + (w.length ? '直す' : 'もう一度見る') + '</button><button class="btn" data-act="force">このまま答え合わせ</button>');
      }
    }
    closeSheet(); cur.g = C.grade(q, a); cur.ms = Math.min(300000, Date.now() - cur.t0); S.draft = null; if (cur.g.ok && cur.pre) dayLog().pre++; save(); paint(true);
  }
  function verdict() {
    var g = cur.g; return '<div class="verdict ' + (g.ok ? 'ok' : g.kind) + '"><span class="seal' + (g.ok ? '' : g.kind === 'careless' ? ' gold' : ' dim') + '" aria-hidden="true">' + (g.ok ? '正' : g.kind === 'careless' ? '惜' : '再') + '</span><div><b>' + (g.ok ? '正解' : g.kind === 'careless' ? 'ケアレスミス: ' + C.CTYPE[g.type] : g.side ? '借方と貸方が逆です' : '不正解') + '</b>' + g.why.map(esc).join('<br>') + (g.kind === 'careless' ? '<br><span class="muted">' + TIPS[g.type] + '</span>' : '') + '</div></div>';
  }
  function jt(d, c, D, X) {   // 仕訳の表。D・X があれば、正解と違う行に色を付ける
    var col = function (r, w, t) { return '<div class="col"><div class="h">' + t + '</div>' + r.map(function (l) { var ng = w && !w.some(function (m) { return m[0] === l[0] && Math.abs(m[1] - (l[1] || 0)) < 0.005; }); return '<div class="l' + (ng ? ' ng' : '') + '">' + esc(l[0] || '(科目なし)') + '<b>' + (l[1] == null ? '(金額なし)' : F(l[1])) + '</b></div>'; }).join('') + '</div>'; };
    return '<div class="jr">' + col(d, D, '借方') + col(c, X, '貸方') + '</div>';
  }
  function explain(p, q, a, g) {
    var h = '', x = core(q, a);
    if (q.type === 'j') { h += '<div class="ans"><h4>正しい仕訳</h4>' + jt(q.d, q.c) + '</div>'; if (!g.ok) h += '<div class="ans"><h4>あなたの解答</h4>' + (x.d.length + x.c.length ? jt(x.d, x.c, q.d, q.c) : '<p>未解答</p>') + '</div>'; }
    else if (q.type === 'm') h += '<div class="ans"><h4>正しい答え</h4>' + q.f.map(function (f, i) { var ok = x[i] != null && Math.abs(x[i] - f[1]) < 0.005; return '<div class="l' + (ok ? '' : ' ng') + '">' + esc(f[0]) + '<b>' + F(f[1]) + esc(f[2] || '') + (ok ? '' : '(解答: ' + (x[i] == null ? 'なし' : F(x[i])) + ')') + '</b></div>'; }).join('') + '</div>';
    else h += q.o.map(function (o) { return '<div class="opt' + (o === q.a ? ' good' : o === x ? ' bad' : '') + '">' + (o === q.a ? '○ ' : o === x ? '× ' : '') + esc(o) + '</div>'; }).join('');
    if (q.s) h += '<div class="ans"><h4>' + (q.type === 's' ? '解説' : '計算と理由') + '</h4><p>' + esc(q.s) + '</p></div>';
    return h + '<div class="ans"><h4>要点: ' + esc(p.title) + '</h4><p>' + esc(p.point) + '</p></div><div class="ans"><h4>ミスしやすい所</h4><p>' + esc(p.warn) + '</p></div>';
  }
  function when(res) { var c = C.review(card(cur.q.id), res, Date.now(), S.set.exam); return Math.max(1, Math.round((C.startOfDay(c.due) - C.startOfDay(Date.now())) / C.DAY)) + '日後'; }
  function after() {
    var g = cur.g;
    if (g.ok && cur.saw && !ses.isNew) return '<div class="pbot"><button class="btn primary" style="margin:0" data-act="res" data-r="2">次へ<br><small>要点を見たので ' + when(2) + '</small></button></div>';
    if (g.ok) return '<div class="pbot"><div class="pact three" style="margin:0"><button class="btn" data-act="res" data-r="2">まぐれ<small>' + when(2) + '</small></button><button class="btn primary" data-act="res" data-r="3">できた<small>' + when(3) + '</small></button><button class="btn" data-act="res" data-r="4">余裕<small>' + when(4) + '</small></button></div></div>';
    return '<div class="pbot"><button class="btn primary" style="margin:0" data-act="res" data-r="' + (g.kind === 'careless' ? 'c' : 1) + '">次へ<br><small style="font-weight:400">このあと、数字を変えてもう一度出します</small></button>' + (cur.q.type === 's' ? '' : '<div style="text-align:center"><button class="link" data-act="res" data-r="' + (g.kind === 'careless' ? 1 : 'c') + '">' + (g.kind === 'careless' ? '本当はわかっていなかった' : 'わかっていた。入力の間違い') + '</button></div>') + '</div>';
  }
  /* 1問の結果を、忘却曲線と今日の記録に入れる */
  function record(id, res, g, ms, now) {
    var c = card(id), L = dayLog(), was = C.level(c);
    if (c.st === 'new') L.n++; else L.r++;
    if (g.ok) L.ok++;
    if (res === 'c') { var t = g.type || 'calc'; L.c[t] = (L.c[t] || 0) + 1; } else if (res === 1) L.k++;
    L.ms += ms; S.cards[id] = C.review(c, res, now, S.set.exam);
    return was < 3 && C.level(S.cards[id]) === 3;
  }
  function result(r) {
    var res = r === 'c' ? 'c' : +r, id = cur.q.id, up = record(id, res, cur.g, cur.ms, Date.now());
    ses.n++; if (cur.g.ok) { ses.ok++; ses.done[id] = 1; } else { if (res === 'c') { var t = cur.g.type || 'calc'; ses.c[t] = (ses.c[t] || 0) + 1; } else ses.k++; ses.q.splice(Math.min(4, ses.q.length), 0, id); }
    if (up) { ses.up++; toast('習得: ' + P[id].title); }
    save(); next();
  }
  function finish() {
    var c = Object.keys(ses.c), t = today(), left = t.due.length + t.fresh.length; cur = null; ses.over = true;
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid"><div class="done"><div class="seal xl" aria-hidden="true">' + (left ? '済' : '皆済') + '</div><div class="big">' + (left ? 'ここまで完了' : '今日の分は完了') + '</div><p class="muted">' + ses.n + '回解いて ' + ses.ok + '回正解' + (ses.up ? '・新しく習得 ' + ses.up + '論点' : '') + '</p></div>' +
      (c.length ? '<div class="card"><h2>今回のケアレスミス</h2>' + c.map(function (k) { return '<p><b>' + C.CTYPE[k] + '</b> ' + ses.c[k] + '回<br><span class="muted small">' + TIPS[k] + '</span></p>'; }).join('') + '</div>' : '') +
      (left ? '<button class="btn primary" data-act="go" data-n="' + (left > 7 ? 5 : 0) + '">続ける(残り' + left + '問)</button>' : '') + '<button class="btn" data-act="close">閉じる</button></div>';
  }

  /* ---------- 下から出る紙 ---------- */
  function sheet(h) { $('sheet').innerHTML = '<div class="in" role="dialog" aria-modal="true">' + h + '</div>'; $('sheet').classList.remove('hide'); }
  function closeSheet() { $('sheet').classList.add('hide'); $('sheet').innerHTML = ''; }

  /* ---------- 操作 ---------- */
  var ACT = {
    form: function (d) { form.exam = $('exam').value; form[d.k] = d.v; reform(); },
    start: function () { applyForm(); S.set.ready = true; save(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); route(); },
    settings: function () { form = null; sheet('<h2>受験日と範囲</h2><div id="ef">' + examForm() + '</div><button class="btn primary" data-act="setsave">保存</button>'); },
    setsave: function () { applyForm(); save(); closeSheet(); route(); toast('保存しました'); },
    install: function () { if (inst) { inst.prompt(); inst = null; } },
    go: function (d) { var t = today(), ids = C.mix(blend(t.due, t.fresh), function (id) { return P[id].unit; }); begin(+d.n ? ids.slice(0, +d.n) : ids, 'today'); },
    more: function () { begin(newIds().slice(0, 5), 'today'); },
    weak: function () { begin(C.mix(weakIds().slice(0, 10), function (id) { return P[id].unit; }), 'train'); },
    careless: function () { begin(C.mix(clIds().slice(0, 10), function (id) { return P[id].unit; }), 'train'); },
    unit: function (d) { begin(byWeak(inS().filter(function (p) { return p.unit === d.u; }).map(function (p) { return p.id; })).slice(0, 10), 'train'); },
    one: function (d) { begin([d.id], 'train'); },
    syl: function (d) { sylSheet(d.k); }, pat: function (d) { patSheet(d.id); },
    mocknew: function () { newMock(); openMock(); }, mockgo: function () { openMock(); },
    mprev: function () { stash(); mockQ(mk().i - 1); }, mnext: function () { stash(); mockQ(mk().i + 1); },
    exnew: function () { exNew(); }, exhub: function () { stash(); exHub(); }, expart: function (d) { exPart(+d.i); }, exlast: function () { exResult(); }, exsee: function (d) { exSee(+d.i); }, exendok: function () { exEnd(); },
    exask: function () { sheet('<h2>新しく始めますか?</h2><p>途中の模試の解答は消えます。</p><button class="btn" data-act="fix">やめる</button><button class="btn danger" data-act="exnew">新しく始める</button>'); },
    exend: function () { var a = EX.map(function (z, i) { var c = exCount(i); return c[0] < c[1] ? '<p>' + z[1] + ' … あと' + (c[1] - c[0]) + (z[4] ? '問' : '欄') + '</p>' : ''; }).join(''); sheet('<h2>採点しますか?</h2>' + (a ? '<p class="muted small">まだ答えていない所</p>' + a : '<p>全部の問に答えています。</p>') + '<button class="btn primary" data-act="exendok">採点する</button><button class="btn" data-act="fix">戻る</button>'); },
    bigq: function (d) { bigOpenQ = bigOpenQ === +d.k ? 0 : +d.k; }, bigask: function (d) { bigSheet(d.id); }, bignew: function (d) { bigNew(d.id); }, biggo: function () { bigOpen(); },
    biglast: function () { var q = bigBuild(S.bigl); if (q) bigResult(S.bigl, q); else { S.bigl = null; save(); route(); toast('問題が新しくなったため、前回の答え合わせは見られません'); } },
    btab: function (d) { cur.tab = d.t; paint(); }, bkeys: function () { cur.full[cur.tab] = !cur.full[cur.tab]; paint(); },
    bopt: function (d) { cur.a.m[+d.i] = cur.q.f[+d.i][3][+d.j]; paint(); },
    bcell: function (d) {   // 式の途中なら、押した欄の金額を式に入れる
      var i = +d.i, k = cur.act, v = val(cur.a.m[i]); if (k && k.i !== i && v != null && /[+\-×÷(]$/.test(getE())) return putNum(String(v));
      if (k) keep(getE(), val(getE())); cur.act = { i: i, f: 'v' }; cur.moved = true; paint();
    },
    bmove: function (d) { var n = cur.q.f.length, k = cur.act; if (k) keep(getE(), val(getE())); var i = k ? k.i : +d.d > 0 ? -1 : n; do i = (i + +d.d + n) % n; while (isPick(i)); cur.act = { i: i, f: 'v' }; cur.moved = true; paint(); },
    bend: function () { stash(); var n = bigVal(cur.q, cur.a.m).filter(function (x) { return x == null; }).length; sheet('<h2>採点しますか?</h2><p>' + (n ? '入っていない欄が' + n + 'あります。' : '全部の欄に入っています。') + '</p><button class="btn primary" data-act="bendok">採点する</button><button class="btn" data-act="fix">戻る</button>'); },
    bendok: function () { closeSheet(); bigEnd(); },
    bigps: function () { begin(C.mix(byWeak(ses.ps).slice(0, 10), function (id) { return P[id].unit; }), 'train'); },
    mend: function () { stash(); var n = S.mock.qs.filter(function (x, i) { var q = C.build(P[x.id], x.seed, x.turn, S.mock.sc), a = S.mock.ans[i]; if (!a) return true; a = core(q, a); return !a.d.length || !a.c.length; }).length; sheet('<h2>採点しますか?</h2><p>' + (n ? '答えていない問題が' + n + '問あります。' : '全問に答えています。') + '</p><button class="btn primary" data-act="mendok">採点する</button><button class="btn" data-act="fix">戻る</button>'); },
    mendok: function () { closeSheet(); mockEnd(); },
    close: function () { if (ses && ses.back) return exResult(); if (ses && ses.ex && ses.mode !== 'hub') { stash(); return exHub(); } if (ses && /^(mock|big|hub)$/.test(ses.mode) && !ses.over) toast('途中まで保存しました'); go(ses && /^(mock|big|hub|exr)$/.test(ses.mode) ? 'mock' : ses && ses.mode === 'train' ? 'train' : 'today'); },
    teachok: function () { ses.teach = false; cur.t0 = Date.now(); paint(true); },
    cell: function (d) { cur.act = { s: d.s, i: +d.i, f: d.f }; paint(); }, mcell: function (d) { cur.act = { i: +d.i, f: 'v' }; paint(); },
    acc: function (d) { var k = cur.act, l = cur.a[k.s][k.i]; l[0] = cur.q.cand[+d.i]; if (l[1]) return advance(); cur.act = { s: k.s, i: k.i, f: 'v' }; paint(); },
    delrow: function () { var k = cur.act; cur.a[k.s].splice(k.i, 1); if (!cur.a[k.s].length) cur.a[k.s].push(['', '']); cur.act = { s: k.s, i: Math.min(k.i, cur.a[k.s].length - 1), f: 'a' }; paint(); },
    opt: function (d) { cur.a.s = cur.q.o[+d.i]; paint(); },
    num: function (d) { putNum(d.v); }, key: function (d) { press(d.k); },
    hint: function () { cur.hint = !cur.hint; cur.saw = true; paint(true); },
    check: function () { check(); }, force: function () { check(true); }, fix: closeSheet, res: function (d) { result(d.r); },
    'export': exportSheet, 'import': importSheet,
    xcopy: function () { (navigator.clipboard ? navigator.clipboard.writeText(exportSheet.t) : Promise.reject()).then(function () { toast('コピーしました'); }, function () { toast('コピーできませんでした。ファイルで保存してください'); }); },
    xfile: function () { if (exportSheet.f) return navigator.share({ files: [exportSheet.f] }).catch(function () {}); var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportSheet.t], { type: 'application/json' })); a.download = exportSheet.n; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); },
    idoit: function () { var f = $('ifile').files[0]; if (f) f.text().then(doImport); else if ($('itext').value.trim()) doImport($('itext').value); else toast('ファイルを選ぶか、記録を貼ってください'); },
    reset: function () { sheet('<h2>記録を全部消しますか?</h2><p>習得の状態、模試と総合問題の結果、設定がすべて消えます。元に戻せません。</p><button class="btn" data-act="fix">やめる</button><button class="btn danger" data-act="resetok">全部消す</button>'); },
    resetok: function () { S = blank(); form = null; save(); theme(); closeSheet(); go('today'); }
  };
  function reform() { var e = $('ef'); if (e) e.innerHTML = examForm(); else vStart(); }
  function applyForm() { var e = $('exam').value; S.set.exam = e ? pdate(e) : null; S.set.scope = form.scope; S.set.base = form.base; form = null; }
  function blend(a, b) { var out = [], i = 0, j = 0, n = a.length + b.length; for (var k = 0; k < n; k++) out.push(j >= b.length || (i < a.length && i / a.length <= j / b.length) ? a[i++] : b[j++]); return out; }
  document.addEventListener('click', function (e) {
    if (e.target === $('sheet')) return closeSheet();
    var b = e.target.closest('[data-act]'); if (b && !b.disabled && ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset);
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'exam') { form.exam = e.target.value; reform(); }
    if (e.target.id === 'cap') { S.set.cap = +e.target.value; save(); }
    if (e.target.id === 'theme') { S.set.theme = e.target.value; save(); theme(); }
  });
  document.addEventListener('keydown', function (e) {   // パソコンで開いた時
    if (!cur || cur.g || ses.teach || !cur.act || cur.act.f !== 'v' || !$('sheet').classList.contains('hide') || e.ctrlKey || e.metaKey) return;
    var k = { '*': '×', '/': '÷', '-': '−', Backspace: '⌫', Enter: '入力', Escape: 'C' }[e.key] || e.key;
    if (/^([\d.+×÷−()%=⌫C]|入力)$/.test(k)) { e.preventDefault(); press(k); }
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); inst = e; if (!ses) route(); });
  window.addEventListener('pagehide', function () { if (ses) { stash(); if (ses.ex) save(); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { if (ses) stash(); } else if (!ses && S.set.ready && $('sheet').classList.contains('hide') && lastDay !== dk()) { lastDay = dk(); route(); } });
  var lastDay = dk();

  theme(); route();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    var had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(function (r) { r.update().catch(function () {}); }).catch(function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (had) { had = false; if (!ses) location.reload(); } });   // 新しい版が届いたら、解いている途中でなければ読み直す
    navigator.serviceWorker.ready.then(function (r) { if (r.active) r.active.postMessage('fill'); }).catch(function () {});
  }
})();

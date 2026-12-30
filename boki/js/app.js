/* 簿記2級 仕訳道場 — 画面。記録は端末の localStorage(キー boki2-v1)だけに置き、外へは送らない */
(function () {
  'use strict';
  var B = window.BOKI, C = window.Core, KEY = 'boki2-v1', F = B.F;
  var $ = function (id) { return document.getElementById(id); };
  var BIG = {}; B.big.forEach(function (g) { BIG[g.id] = g; });
  var P = {}; B.list.forEach(function (p) { P[p.id] = p; });
  var UN = {}; B.units.forEach(function (u) { UN[u[0]] = u[1]; });
  var raw = null, S = load(), ses = null, cur = null, inst = null, tick = null;

  /* ---------- 記録 ---------- */
  function blank() { return { v: 1, cards: {}, set: { exam: null, scope: 'both', base: 'known', cap: 15, theme: 'light', look: 2, ready: false }, log: {}, mocks: [], mock: null, draft: null, big: {}, bigd: null, bigl: null, ex: null, exl: null, pend: null }; }
  function fix(o) { var b = blank(); if (!o || typeof o !== 'object' || o.v !== 1 || !o.cards || typeof o.cards !== 'object') return null; Object.keys(b).forEach(function (k) { if (o[k] == null) o[k] = b[k]; }); if (!Array.isArray(o.mocks)) o.mocks = []; if (!o.set || o.set.look !== 2) o.set = Object.assign({}, o.set, { theme: 'light', look: 2 });   // 紙の見た目に変えた時、一度だけ明るい画面にそろえる
    o.set = Object.assign(b.set, o.set); return o; }
  function load() { try { raw = localStorage.getItem(KEY); return fix(JSON.parse(raw)) || blank(); } catch (e) { return blank(); } }
  /* ブラウザーとホーム画面のアプリなど、2つ同時に開いた時、もう片方が書いた記録を取り込む(古い記録で上書きしない) */
  function sync() { var x = null; try { x = localStorage.getItem(KEY); } catch (e) {} if (x === raw || !x) return false; S = load(); theme(); return true; }
  function save() { try { var x = JSON.stringify(S); localStorage.setItem(KEY, x); raw = x; } catch (e) { toast('保存できませんでした。端末の空き容量を確かめてください'); } }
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
  var VIEWS = { today: vToday, train: vTrain, log: vLog, units: vUnits, big: vBig, map: vMap, set: vSet };
  var UP = { units: ['train', '組を選ぶ'], big: ['train', '総合問題'], map: ['log', '範囲の地図'], set: ['log', '設定'] }, NAME = { today: '今日', train: '練習', log: '記録' }, lastV = '';
  function go(h) { if (location.hash === '#' + h) return route(); if (h === 'play') from = location.hash.slice(1) || 'today'; location.hash = h; }
  var from = null;   // 解く画面に入る前の画面。閉じる時に履歴を戻し、端末の「戻る」を何度も押さずに済むようにする
  function leave(h) { var f = from; from = null; if (f === h) history.back(); else if (location.hash === '#' + h) route(); else location.replace('#' + h); }
  function route() {
    var h = location.hash.slice(1);
    if (h === 'play') { if (ses) return; history.replaceState(null, '', '#today'); h = 'today'; }
    if (h === 'mock') h = 'train';
    if (ses) { stash(); if (ses.ex) save(); settle(); ses = null; cur = null; if (stale) return location.reload(); }
    clearInterval(tick); closeSheet();
    if (!VIEWS[h]) h = 'today';
    var up = UP[h], on = up ? up[0] : h, left = S.set.exam ? Math.round((C.startOfDay(S.set.exam) - C.startOfDay(Date.now())) / C.DAY) : null;
    $('play').classList.add('hide'); $('home').classList.remove('hide'); $('tabs').classList.toggle('hide', !S.set.ready);
    document.querySelectorAll('nav.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === on); });
    $('top').className = 'top' + (up ? ' sub' : '') + (S.set.ready ? '' : ' hide');
    $('top').innerHTML = up ? '<a class="back" href="#' + up[0] + '" aria-label="戻る">‹</a><h1>' + up[1] + '</h1>' : '<h1>' + NAME[h] + '</h1>' + (left == null ? '' : '<button class="hpill" data-act="settings">' + (left > 0 ? '試験まで<b>' + left + '</b>日' : left === 0 ? '今日が試験日' : '受験日を過ぎました') + '</button>');
    $('view').className = up && lastV === up[0] ? 'fwd' : UP[lastV] && UP[lastV][0] === h ? 'bwd' : ''; lastV = h;
    if (S.set.ready) VIEWS[h](); else vStart();
    window.scrollTo(0, 0);
  }

  /* ---------- 動き ----------
     動きを減らす設定の端末では何もしない */
  function still() { return !document.body.animate || matchMedia('(prefers-reduced-motion:reduce)').matches; }
  function anim(el, fr, ms) { if (el && !still()) return el.animate(fr, { duration: ms || 320, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); }
  function fly(el, sel) {   // 押した科目や数字が、解答欄へ飛んでいく
    if (still()) return paint(); var a = el.getBoundingClientRect(), t = el.textContent; paint();
    var to = document.querySelector(sel); if (!to) return; var b = to.getBoundingClientRect(), g = document.createElement('div');
    g.className = 'ghost'; g.textContent = t; g.style.cssText = 'left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px'; document.body.appendChild(g);
    var x = g.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(' + (b.left + b.width / 2 - a.left - a.width / 2) + 'px,' + (b.top + b.height / 2 - a.top - a.height / 2) + 'px) scale(.92)', opacity: .5 }], { duration: 260, easing: 'cubic-bezier(.3,.7,.2,1)' });
    x.onfinish = x.oncancel = function () { g.remove(); }; to.animate([{ opacity: 0 }, { opacity: 0, offset: .7 }, { opacity: 1 }], 300);
  }
  var was = { w: 0, deg: 0 };
  function glide(el) {   // 進み具合の棒と天びんを、前の位置から動かす
    var i = el.querySelector('.ptop .bar i'), w = i ? parseFloat(i.style.width) : 0, b = el.querySelector('.beam'), g = b ? +b.dataset.deg : 0;
    if (i && w !== was.w) anim(i, [{ width: was.w + '%' }, { width: w + '%' }], 450);
    if (b && g !== was.deg && !still()) b.animate([{ transform: 'skewY(' + was.deg + 'deg)' }, { transform: 'skewY(' + (g + (g - was.deg) * .35) + 'deg)', offset: .5 }, { transform: 'skewY(' + g + 'deg)' }], { duration: 480, easing: 'ease-out' });
    was.w = w; was.deg = g;
  }
  function countUp(root) {   // 大きな数字を 0 から数え上げる
    if (still()) return; root.querySelectorAll('[data-up]').forEach(function (e) { var n = +e.dataset.up, t0 = performance.now(); (function f(t) { var k = Math.min(1, Math.max(0, (t - t0) / 600)); e.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1 && e.isConnected) requestAnimationFrame(f); })(t0); });
  }
  function draw(html) { $('view').innerHTML = html; countUp($('view')); }
  function row(act, t, n, sub, x) { return '<button class="item" data-act="' + act + '"' + (x || '') + '><span class="g">' + t + (sub ? '<small>' + sub + '</small>' : '') + '</span><span class="n">' + (n == null ? '' : n) + '</span></button>'; }
  function theme() { document.documentElement.dataset.theme = S.set.theme; document.querySelector('meta[name=theme-color]').content = S.set.theme === 'dark' ? '#171b1f' : '#fcfbf8'; }

  /* ---------- はじめに ---------- */
  function howTo() {
    return '<p class="muted">全画面で開き、電波がなくても使えます。' + (isIOS() ? '<b>Safariとアプリの記録は別々なので、先に追加してから始めてください。</b>' : '') + '</p>' + (!isIOS() && inst ? '<button class="btn" data-act="install">アプリを入れる</button>'
      : '<ol>' + (isIOS() ? '<li>Safari の共有ボタン(□に↑)</li><li>「ホーム画面に追加」</li><li>ホーム画面の「簿記2級」から開く</li>' : '<li>Chrome の右上「︙」</li><li>「ホーム画面に追加」</li><li>ホーム画面の「簿記2級」から開く</li>') + '</ol>');
  }
  var form = null;
  function newForm() { return { exam: S.set.exam ? dk(S.set.exam) : '', scope: S.set.scope, base: S.set.base, step: 0 }; }
  function seg(k, v, t, d) { return '<button data-act="form" data-k="' + k + '" data-v="' + v + '" class="' + (form[k] === v ? 'on' : '') + '">' + t + (d ? '<small>' + d + '</small>' : '') + '</button>'; }
  function examDate() {
    return '<label class="f">受験日<input type="date" id="exam" value="' + form.exam + '" min="' + dk() + '"></label>' + (form.exam ? '<p class="muted small rule">' + (C.scopeOf({ exam: pdate(form.exam) }) === '27' ? '2027年度からの新しい範囲で出題します。' : '2026年度の範囲(手形・小切手を含む)で出題します。') + '</p>'
      : '<p class="muted small">決まっていない時の範囲</p><div class="seg">' + seg('scope', 'both', '両方の年度') + seg('scope', '26', '2026年度', '2027年3月31日まで') + seg('scope', '27', '2027年度', '2027年4月1日から。手形・小切手なし') + '</div>');
  }
  function examForm() { form = form || newForm(); return examDate() + '<p class="muted small" style="margin-top:20px">3級の仕訳</p><div class="seg">' + seg('base', 'known', 'だいたい覚えている') + seg('base', 'new', '自信がない', '先に固めます') + '</div>'; }
  function pdate(s) { var a = s.split('-'); return new Date(+a[0], a[1] - 1, +a[2]).getTime(); }
  function vStart() {   // 1画面に質問は1つ
    form = form || newForm(); var k = form.step;
    draw('<div class="start">' + (k === 0 ? '<div class="cover"><p class="cr">日商簿記2級</p><h1>仕訳道場</h1><p class="sub">数字が変わっても、書ける。<br>忘れる頃に、もう一度。</p><ul class="toc"><li>仕訳<b>' + B.list.length + '論点</b></li><li>総合問題<b>' + B.big.length + '題</b></li><li>出題範囲<b>2026・2027年度</b></li></ul><button class="btn primary" data-act="step" data-k="1">はじめる</button><div class="links">' + (standalone() ? '' : '<button class="link" data-act="howto">ホーム画面に置く</button>') + '<button class="link" data-act="import">前の記録を読み込む</button></div></div>'
      : k === 1 ? '<h1>受験日は?</h1>' + examDate() + '<button class="btn primary" data-act="step" data-k="2">次へ</button><button class="link" data-act="step" data-k="0">戻る</button>'
      : '<h1>3級の仕訳は?</h1><div class="seg"><button data-act="start" data-v="known">だいたい覚えている<small>2級と混ぜて確かめる</small></button><button data-act="start" data-v="new">自信がない<small>3級を先に固める</small></button></div><button class="link" data-act="step" data-k="1">戻る</button>') + '</div>');
  }

  /* ---------- 今日 ---------- */
  function counts(ids) { var n = [0, 0, 0, 0]; ids.forEach(function (id) { n[lvl(id)]++; }); return n; }
  function bar(n) { var t = n[0] + n[1] + n[2] + n[3] || 1; return '<div class="bar">' + [3, 2, 1].map(function (i) { return '<i class="l' + i + '" style="width:' + n[i] / t * 100 + '%"></i>'; }).join('') + '</div>'; }
  var LN = ['まだ', '覚え始め', '定着中', '習得'];
  function legend(n) { return '<div class="legend">' + [3, 2, 1, 0].map(function (i) { return '<span><i class="dot l' + i + '"></i>' + LN[i] + ' ' + n[i] + '</span>'; }).join('') + '</div>'; }
  function pct(a, b) { return b ? Math.floor(a / b * 100) + '%' : '0%'; }
  function vToday() {
    var t = today(), n = counts(inS().map(function (p) { return p.id; })), all = n[0] + n[1] + n[2] + n[3], todo = t.due.length + t.fresh.length, L = t.L, did = L.n + L.r;
    draw('<div class="hero"><p class="fig">' + (todo ? '<b data-up="' + todo + '">' + todo + '</b><span>問</span><small>約' + Math.max(1, Math.round(todo * 1.3)) + '分</small>' : '<b class="txt">完了</b>') + '</p>' + (todo ? '' : '<p class="muted">' + nextDue() + '</p>') +
      (todo ? '<button class="btn primary" data-act="go" data-n="0">' + (did ? '続ける' : 'はじめる') + '</button>' + (todo > 7 ? '<button class="link" data-act="go" data-n="5">5問だけ解く</button>' : '') : t.rest ? '<button class="btn" data-act="more">あと5つ進める</button>' : '') + '</div>' +
      '<button class="item" data-act="nav" data-h="log"><span class="g">習得' + bar(n) + '</span><span class="n">' + n[3] + ' / ' + all + '</span></button>' + nudge(t, todo, all ? n[3] / all : 0));
  }
  function nudge(t, todo, r) {   // 次にすると良いことを、1つだけ
    var bn = Object.keys(S.big).length, xl = exLast(), cl = weakest();
    if (S.set.exam && t.goal.days < 0) return row('settings', '次の受験日を決める');
    if (!todo && r >= 0.8 && (S.ex || (bn >= 8 && !S.bigd && (!xl || Date.now() - xl.t > 6 * C.DAY)))) return row('exsheet', S.ex ? '100点の模試の続き' : '100点の模試で確かめる', '90分');
    if (!todo && r >= 0.8) return row(S.bigd ? 'biggo' : 'bigask', S.bigd ? '総合問題の続き' : '総合問題を1題', '', '', ' data-id="' + bigNextId() + '"');
    if (cl) return row('misses', 'ケアレスミスを直す', '', '「' + C.CTYPE[cl.t] + '」が14日で' + cl.n + '回');
    return standalone() ? '' : row('howto', 'ホーム画面に置く');
  }
  function week() {   // 直近7日。解いた日に印
    var o = '', i; for (i = 6; i >= 0; i--) { var t = C.addDays(Date.now(), -i), l = S.log[dk(t)], on = l && l.n + l.r; o += '<span class="' + (on ? 'on' : '') + (i ? '' : ' now') + '"><i></i>' + '日月火水木金土'[new Date(t).getDay()] + '</span>'; }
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
  function vTrain() {
    var w = weakIds().length, c = clIds().length, x = exLast(), dis = function (n) { return n ? '' : ' disabled'; }, bn = Object.keys(S.big).filter(function (k) { return BIG[k]; }).length;
    draw('<div class="list">' + row('weak', '弱点', w || 'なし', '', dis(w)) + row('careless', 'ケアレスミス', c || 'なし', '', dis(c)) + row('nav', '組を選ぶ', '', '', ' data-h="units"') + '</div><h2>本番の形</h2><div class="list">' +
      row('mocksheet', '仕訳の模試', S.mock ? '途中' : '20分') + row('nav', '総合問題', S.bigd ? '途中' : bn + ' / ' + B.big.length, '第2問〜第5問', ' data-h="big"') + row('exsheet', '100点の模試', S.ex ? '途中' : x ? '前回 ' + x.s + '点' : '90分') + '</div>');
  }
  function vUnits() {
    draw('<div class="list">' + B.units.map(function (u) { var ids = inS().filter(function (p) { return p.unit === u[0]; }).map(function (p) { return p.id; }), n = counts(ids); return ids.length ? '<button class="item" data-act="unit" data-u="' + u[0] + '"><span class="g">' + u[1] + bar(n) + '</span><span class="n">' + n[3] + ' / ' + ids.length + '</span></button>' : ''; }).join('') + '</div>');
  }

  /* ---------- 模試 ---------- */
  var MOCKSEC = 20 * 60;
  function mockSheet() {
    sheet('<h2>仕訳の模試</h2><p class="muted">商業5問と工業3問。32点満点、目標20分。</p>' + (S.mock ? '<button class="btn primary" data-act="mockgo">' + (S.mock.i + 1) + '問目から続ける</button><button class="btn" data-act="mocknew">新しく始める</button>' : '<button class="btn primary" data-act="mocknew">はじめる</button>'));
  }
  function exSheet() {
    sheet('<h2>100点の模試</h2><p class="muted">第1問から第5問まで、90分。70点で合格です。途中で中断できます。</p>' + (S.ex ? '<button class="btn primary" data-act="exhub">続ける(' + exClock() + ')</button><button class="btn" data-act="exask">新しく始める</button>' : '<button class="btn primary" data-act="exnew">はじめる</button>') + (S.exl ? '<button class="link" data-act="exlast">前回の答え合わせ</button>' : ''));
  }
  function mocksSheet() {
    sheet('<h2>模試の結果</h2>' + (S.mocks.length ? '<table><tr><th>日付</th><th>点</th><th>ケアレス</th><th>時間</th></tr>' + S.mocks.slice(-12).reverse().map(function (x) { return '<tr><td>' + md(x.t) + '</td><td>' + x.s + ' / ' + (x.f ? 100 : 32) + '</td><td>' + x.c + '</td><td>' + mmss(x.u) + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">まだありません。</p>'));
  }
  /* ---------- 総合問題(第2問〜第5問) ----------
     S.big = 問題ごとの成績と次の時期 / S.bigd = 解いている途中 / S.bigl = 最後に解いた答え */
  function readyJ() { var n = counts(inS().map(function (p) { return p.id; })); return n[3] / (n[0] + n[1] + n[2] + n[3] || 1); }
  function bigNextId() {   // 時期が来たもの → まだのもの → 点の低いもの
    var now = Date.now(), last = S.bigl && S.bigl.id, a = B.big.map(function (g) { return g.id; });
    var w = function (id) { var b = S.big[id]; var x = b && b.h[b.h.length - 1] / BIG[id].pt * 20; return (id === last ? 1e6 : 0) + (b ? b.due <= now ? x : 1000 + x : 100); };
    return a.sort(function (x, y) { return w(x) - w(y); })[0];
  }
  var bigQ = 2;
  function tabs(act, on, a) { return '<div class="tabset" style="--n:' + a.length + ';--i:' + Math.max(0, a.findIndex(function (x) { return x[0] === on; })) + '"><i></i>' + a.map(function (x) { return '<button data-act="' + act + '" data-t="' + x[0] + '" class="' + (x[0] === on ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>'; }
  function vBig() {
    var d = S.bigd && BIG[S.bigd.id] ? S.bigd : null, r = readyJ();
    draw((d ? row('biggo', esc(BIG[d.id].title), '続ける', '途中の問題') : '') + tabs('bigq', bigQ, [2, 3, 4, 5].map(function (k) { return [k, '第' + k + '問']; })) + '<div class="list" id="bl">' + bigRows() + '</div>' +
      (S.bigl && BIG[S.bigl.id] ? '<button class="link" data-act="biglast">前回の答え合わせ</button>' : '') + (r < 0.8 ? '<p class="muted small" style="text-align:center">仕訳の習得80%が、始める目安です(いま ' + pct(r, 1) + ')</p>' : ''));
  }
  function bigRows() { var now = Date.now(); return B.big.filter(function (g) { return g.q === bigQ; }).map(function (g) { var b = S.big[g.id]; return row('bigask', esc(g.title), b ? b.h[b.h.length - 1] + ' / ' + g.pt : '', b && b.due <= now ? 'もう一度解く時期' : '', ' data-id="' + g.id + '"'); }).join(''); }
  function bigSheet(id) {
    var g = BIG[id], b = S.big[id];
    sheet('<h2>' + esc(g.title) + '</h2><p class="muted">' + esc(g.note) + '<br>第' + g.q + '問・' + g.pt + '点・約' + g.min + '分</p>' + (b ? '<p class="muted small">これまでの点: ' + b.h.join(' → ') + '</p>' : '') + (S.bigd && BIG[S.bigd.id] ? '<p class="warnbox">解いている途中の「' + esc(BIG[S.bigd.id].title) + '」は消えます。</p>' : '') + '<button class="btn primary" data-act="bignew" data-id="' + id + '">解く</button>');
  }
  /* 途中の答えが今も同じ問題のものかを確かめる印。解説の文(s・tr・w)は含めない(文を直しただけで途中の答えが消えないように) */
  function sigOf(x) { return C.hash(JSON.stringify(x, function (k, v) { return k === 's' || k === 'tr' || k === 'w' ? undefined : v; })); }
  function bigSig(q) { return sigOf([q.ans, q.doc]); }
  function bigSame(q, sig) { return bigSig(q) === sig || C.hash(JSON.stringify([q.ans, q.doc])) === sig; }   // 後ろは前の版の印
  function bigBuild(r) { if (!r || !BIG[r.id]) return null; var q = C.build(BIG[r.id], r.seed, r.turn, r.sc); return bigSame(q, r.sig) ? q : null; }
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
      var tabA = el.querySelector('.tabset [data-t=ans]'); if (tabA) tabA.textContent = '解答 ' + n + '/' + q.f.length;
      el.querySelector('.pbot').innerHTML = bigPanel();
      return bigSeek(el, mid, false);
    }
    if (cur.tab === 'doc') h = '<div class="qt">' + badge(q) + esc(q.t) + '</div>' + q.doc.map(function (d) { return '<div class="card doc"><h2>' + esc(d.h) + '</h2>' + (d.p ? '<p>' + qtext(d.p, true) + '</p>' : '') + (d.tr ? table(d) : '') + '</div>'; }).join('');
    else h = (q.solo ? '<div class="qt">' + esc(q.t) + '</div>' : '') + q.ans.map(function (s) {
      return (s.h ? '<h3 class="bh">' + esc(s.h) + '</h3>' : '') + s.c.map(function (x) {
        if (x.o) return '<div class="tf"><p>' + (q.solo ? (x.i + 1) + '. ' : '') + esc(x.l) + '</p><div class="two">' + x.o.map(function (o, j) { return '<button class="opt' + (cur.a.m[x.i] === o ? ' on' : '') + '" data-act="bopt" data-i="' + x.i + '" data-j="' + j + '">' + esc(o) + '</button>'; }).join('') + '</div></div>';
        if (x.g) return '<div class="mf gv"><span>' + esc(x.l) + '</span><button data-act="num" data-v="' + x.a + '">' + F(x.a) + '</button></div>';
        var v = val(cur.a.m[x.i]); return '<div class="mf' + (x.b ? ' sum' : '') + '"><span>' + esc(x.l) + '</span><button data-act="bcell" data-i="' + x.i + '" class="' + (k && k.i === x.i ? 'on' : '') + '">' + bigAmt(v) + '</button></div>';
      }).join('');
    }).join('');
    el.innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div class="bar"><i class="l3" style="width:' + n / q.f.length * 100 + '%"></i></div><div class="c">' + (ses.ex ? exClock() : mmss(ses.r.u) + ' / ' + cur.p.min + '分') + '</div></div>' +
      (q.solo ? '' : tabs('btab', cur.tab, [['doc', '資料'], ['ans', '解答 ' + n + '/' + q.f.length]])) +
      '<div class="pmid">' + h + '</div><div class="pbot">' + bigPanel() + '</div>';
    mid = el.querySelector('.pmid'); mid.scrollTop = cur.y[cur.tab];
    if (turned && !fresh) { var L = cur.tab === 'ans' ? 1 : -1; anim(el.querySelector('.tabset i'), [{ transform: 'translateX(' + (L > 0 ? 0 : 100) + '%)' }, { transform: 'translateX(' + (L > 0 ? 100 : 0) + '%)' }]); anim(mid, [{ transform: 'translateX(' + 36 * L + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260); }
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
    var q = cur.q, k = cur.act, all = cur.a.m.every(Boolean), end = '<button class="btn' + (all ? ' primary' : '') + ' last" data-act="' + (ses.ex ? 'exhub">問の一覧へ' : 'bend">採点する') + '</button>';
    if (q.solo) return end;
    var h = '<div class="now"><button data-act="bmove" data-d="-1" aria-label="前の欄">‹</button><div><span>' + (k ? (q.f[k.i][4] ? esc(q.f[k.i][4]) + '<br>' : '') + '<b>' + esc(q.f[k.i][0]) + '</b>' : all ? '全部入りました' : '残りの欄を選んでください') + '</span>' + (k ? disp() : '') + '</div><button data-act="bmove" data-d="1" aria-label="次の欄">›</button></div>';
    if (k) h += tape() + (cur.full[cur.tab] ? keypad('▾') : minipad());
    return h + (cur.tab === 'ans' && (all || !k || !cur.full.ans) ? end : '');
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
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid">' + score(esc(BIG[r.id].title), g.s, q.pt, (r.u ? mmss(r.u) : '') + (r.u && b ? '・' : '') + (b ? '次は' + md(b.due) : '')) +
      (ng.length && !q.solo ? '<div class="warnbox"><b>先に見直す欄</b>' + ng.map(function (x) { return '<p>' + x + '</p>'; }).join('') + '</div>' : '') +
      q.ans.map(function (s) { return '<div class="ans"><h4>' + esc(s.h || '答え') + '</h4>' + s.c.map(row).join('') + '</div>'; }).join('') +
      (q.js.length ? '<div class="card"><h2>' + (BIG[r.id].q > 3 ? '解き方と仕訳' : '1つずつの仕訳') + '</h2>' + q.js.map(function (j) { var t = j.t.split('\n')[0]; return '<details><summary>' + esc(t.length > 34 ? t.slice(0, 33) + '…' : t) + '</summary><div class="ans">' + (j.t.length > 34 ? '<p class="muted small">' + esc(j.t) + '</p>' : '') + (j.d ? jt(j.d, j.c) : '<p>' + esc(j.n) + '</p>') + (j.w ? '<p class="small">' + esc(j.w) + '</p>' : '') + '<div class="exp">' + (j.d ? '<h5>1行ずつの理由</h5>' + reasons(j.d, j.c) : '') + (B.note[j.p] ? '<h5>なぜそうするのか</h5><p>' + esc(B.note[j.p]) + '</p>' : '') + '</div>' + (j.p && P[j.p] && C.inScope(P[j.p], scope()) ? '<button class="btn" data-act="one" data-id="' + j.p + '">' + (j.d ? 'この仕訳を練習する' : 'この論点を練習する') + '</button>' : '') + '</div></details>'; }).join('') + '</div>' : '') +
      (q.doc.length ? '<div class="card"><details><summary>問題の資料</summary>' + q.doc.map(function (d) { return '<h3>' + esc(d.h) + '</h3>' + (d.p ? '<p>' + qtext(d.p, false) + '</p>' : '') + (d.tr ? table(d) : ''); }).join('') + '</details></div>' : '') +
      '<button class="btn primary" data-act="bigps">関係する論点を練習する</button><button class="btn" data-act="close">閉じる</button></div>';
    ses.ps = bigPs(q);
  }
  function score(t, a, b, sub) { return '<div class="done"><div class="muted">' + t + '</div>' + '<div class="big"><span data-up="' + a + '">' + a + '</span><small> / ' + b + '点</small></div><div class="bar"><i class="l3" style="width:' + a / b * 100 + '%"></i></div>' + '<p class="muted">' + sub + '</p></div>'; }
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
  function openMock() { closeSheet(); ses = { mode: 'mock', m: S.mock }; go('play'); showPlay(); mockQ(S.mock.i); clearInterval(tick); tick = setInterval(function () { if (!document.hidden && ses && !ses.over) { ses.m.u++; var c = document.querySelector('.ptop .c'); if (c) { c.textContent = clock(); c.style.color = ses.m.u > MOCKSEC ? 'var(--warn)' : ''; } if (ses.m.u % 10 === 0) save(); } }, 1000); }
  function clock() { var r = MOCKSEC - S.mock.u; return r >= 0 ? '残り ' + mmss(r) : '超過 ' + mmss(-r); }
  function mk() { return ses.ex ? S.ex.j : S.mock; }
  function mockQ(i) { var m = mk(), x = m.qs[i]; m.i = i; ask(P[x.id], C.build(P[x.id], x.seed, x.turn, m.sc), m.ans[i]); }
  function jRes(m) { return m.qs.map(function (x, i) { var q = C.build(P[x.id], x.seed, x.turn, m.sc), a = m.ans[i] || blankAns(q); return { q: q, a: a, g: C.grade(q, core(q, a)) }; }); }
  function jRec(res, now) { var s = 0, c = 0; res.forEach(function (r) { if (r.g.ok) s += 4; if (r.g.kind === 'careless') c++; record(r.q.id, r.g.ok ? 3 : r.g.kind === 'careless' ? 'c' : 1, r.g, 0, now); }); return { s: s, c: c }; }
  function jHtml(res, a, b) { return res.map(function (r, i) { return '<details' + (r.g.ok ? '' : ' open') + '><summary>' + (r.g.ok ? '○' : r.g.kind === 'careless' ? '△' : '×') + ' ' + a + (i + 1) + b + ' ' + esc(P[r.q.id].title) + '</summary>' + '<div class="qt">' + qtext(r.q.t, false) + '</div>' + explain(P[r.q.id], r.q, r.a, r.g) + '</details>'; }).join(''); }
  function mockEnd() {
    var m = S.mock, now = Date.now(), res = jRes(m), t = jRec(res, now), s = t.s, c = t.c;
    dayLog().ms += m.u * 1000; S.mocks.push({ t: now, s: s, c: c, u: m.u }); S.mock = null; save(); ses.over = true; cur = null; clearInterval(tick);
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid">' + score('仕訳の模試', s, 32, mmss(m.u) + (c ? '・ケアレスミス ' + c + '問' : '')) +
      jHtml(res, '第', '問') + '<button class="btn primary" data-act="close">閉じる</button></div>';
  }

  /* ---------- 100点の模試(第1問〜第5問、90分) ----------
     S.ex = 解いている途中 { j: 仕訳8問, b: 総合問題4題, u: 秒 } / S.exl = 最後の結果。どの問からでも解ける */
  var EXSEC = 90 * 60, EX = [['一', '第1問 仕訳', 20, 0, 5], ['二', '第2問', 20, 0], ['三', '第3問', 20, 1], ['四', '第4問(1) 仕訳', 12, 5, 8], ['四', '第4問(2)', 16, 2], ['五', '第5問', 12, 3]];
  function exClock() { var r = EXSEC - S.ex.u; return r >= 0 ? '残り ' + mmss(r) : '超過 ' + mmss(-r); }
  function jSig(j) { return sigOf(j.qs.map(function (x) { return P[x.id] ? C.build(P[x.id], x.seed, x.turn, j.sc) : 0; })); }
  function exOk(e) { if (e && e.j && e.j.qs && !e.sv && e.j.qs.every(function (x) { return P[x.id]; })) { e.sv = 2; e.sig = jSig(e.j); }   // 前の版で始めた模試を引き継ぐ(問題が同じことは確認済み)
    return !!e && !!e.j && !!e.b && e.j.qs.every(function (x) { return P[x.id]; }) && jSig(e.j) === e.sig && e.b.every(bigBuild); }
  function exLast() { return S.mocks.filter(function (x) { return x.f; }).pop(); }
  function exNew() {
    var sc = scope(), j = mockSet(sc), e = { j: j, sig: jSig(j), sv: 2, u: 0 };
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
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div style="flex:1"></div><div class="c">' + exClock() + '</div></div><div class="pmid"><h2>どの問から?</h2><div class="list">' + EX.map(function (z, i) {
      var c = exCount(i); return '<button class="item" data-act="expart" data-i="' + i + '"><span class="g">' + z[1] + '<small>' + z[2] + '点' + (z[4] ? '' : '・' + esc(BIG[S.ex.b[z[3]].id].title)) + '</small></span><span class="n' + (c[0] === c[1] ? ' ok' : '') + '">' + (c[0] === c[1] ? '済 ' : '') + c[0] + '/' + c[1] + '</span></button>'; }).join('') + '</div></div><div class="pbot"><button class="btn primary" style="margin:0" data-act="exend">採点する</button></div>';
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
    closeSheet(); ses = { mode: 'exr', over: true }; cur = null; clearInterval(tick); go('play'); showPlay();
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid">' + score('100点の模試', s, 100, (s >= 70 ? '合格ラインに届きました' : '合格ラインまで、あと' + (70 - s) + '点') + '<br>' + mmss(e.u) + ' / 90分') +
      '<div class="list">' + EX.map(function (z, i) { var full = pt[i] === z[2], x = '<span class="g">' + z[1] + (z[4] ? '' : '<br><span class="muted small">' + esc(BIG[e.b[z[3]].id].title) + '</span>') + '<span class="bar"><i class="l3" style="width:' + pt[i] / z[2] * 100 + '%"></i></span></span><span class="n">' + pt[i] + ' / ' + z[2] + '</span>'; return '<button class="item" data-act="exsee" data-i="' + i + '" aria-label="' + z[1] + 'の答え合わせ">' + x + '</button>'; }).join('') + '</div>' + (w.length ? '<p class="warnbox"><b>先に直す所</b><br>' + w.map(z1).join('、') + '</p>' : '') + '<button class="btn primary" data-act="close">閉じる</button></div>';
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
    h = '<div class="kpi"><div><b>' + pct(ms, cov.length) + '</b><span>習得</span></div><div><b>' + pct(st, cov.length) + '</b><span>着手</span></div><div><b>' + pct(has, cov.length) + '</b><span>問題あり</span></div></div><p class="muted small">1マスが出題区分表の1項目(全' + cov.length + '項目、' + (sc === '26' ? '2026年度' : sc === '27' ? '2027年度' : '両方の年度') + ')</p>' + legend0() + '<div class="list">';
    secs.forEach(function (x) { h += '<details><summary>' + esc(x.t) + ' <span class="muted small">' + x.a.filter(function (s) { return s.m === 3; }).length + '/' + x.a.length + '</span></summary><div class="its">' + x.a.map(function (s) { return '<button class="item flat" data-act="syl" data-k="' + s.k + '"><i class="dot l' + (s.m || (s.on ? 1 : 0)) + '"></i><span class="g">' + esc(s.t) + (s.v ? ' <span class="tag y">' + (s.v === '27' ? '2027年度から' : '2026年度まで') + '</span>' : '') + (s.lv === '3' ? ' <span class="muted small">3級</span>' : '') + '</span><span class="n">' + s.ids.length + '</span></button>'; }).join('') + '</div></details><div class="tiles" aria-hidden="true">' + x.a.map(function (s) { return '<i class="l' + (s.m || (s.on ? 1 : 0)) + '"></i>'; }).join('') + '</div>'; });
    draw(h + '</div>');
  }
  function legend0() { return '<div class="legend">' + [3, 2, 1, 0].map(function (i) { return '<span><i class="dot l' + i + '"></i>' + LN[i] + '</span>'; }).join('') + '</div>'; }
  function sylSheet(k) {
    var s = C.coverage(scope()).filter(function (x) { return x.k === k; })[0];
    sheet('<h2>' + esc(s.t) + '</h2>' + s.ids.map(function (id) { return '<button class="item" data-act="pat" data-id="' + id + '"><i class="dot l' + lvl(id) + '"></i><span class="g">' + esc(P[id].title) + '</span><span class="n">' + LN[lvl(id)] + '</span></button>'; }).join(''));
  }
  function patSheet(id) {
    var p = P[id], c = card(id);
    sheet('<div class="muted small">' + UN[p.unit] + '</div><h2>' + esc(p.title) + '</h2><p>' + esc(p.point) + '</p><p class="warnbox">' + esc(p.warn) + '</p><p>' + esc(B.note[id]) + '</p><p class="muted small">' + (c.n ? c.n + '回解いた・知識の間違い ' + c.miss + '・ケアレス ' + c.cl + (c.due ? '・次は' + md(c.due) : '') : 'まだ解いていません') + '</p><button class="btn primary" data-act="one" data-id="' + id + '">この論点を解く</button>');
  }

  /* ---------- 記録・設定 ---------- */
  function vLog() {
    var now = Date.now(), days = 0, i, l, wk = { a: 0, ok: 0, ms: 0, pre: 0 };
    for (i = S.log[dk()] && dayLog().n + dayLog().r ? 0 : 1; (l = S.log[dk(C.addDays(now, -i))]) && l.n + l.r; i++) days++;
    for (i = 0; i < 7; i++) if ((l = S.log[dk(C.addDays(now, -i))])) { wk.a += l.n + l.r; wk.ok += l.ok; wk.ms += l.ms; wk.pre += l.pre; }
    var n = counts(inS().map(function (p) { return p.id; }));
    draw('<div class="kpi"><div><b data-up="' + wk.a + '">' + wk.a + '</b><span>この7日の問題</span></div><div><b>' + pct(wk.ok, wk.a) + '</b><span>正解率</span></div><div><b data-up="' + days + '">' + days + '</b><span>日連続</span></div></div>' + week() + bar(n) + legend(n) + '<div class="list" style="margin-top:28px">' +
      row('nav', '範囲の地図', '', '', ' data-h="map"') + row('misses', 'ケアレスミスの傾向') + row('mocks', '模試の結果', S.mocks.length || '') + row('nav', '設定', '', '', ' data-h="set"') + '</div>');
  }
  function missSheet() {
    var cl = weakest(), a = weakest(7), b = weakest(13.5, 7), rows = Object.keys(C.CTYPE).filter(function (k) { return a[k] || b[k]; }).map(function (k) { return '<tr><td>' + C.CTYPE[k] + '</td><td>' + (b[k] || 0) + '</td><td>' + (a[k] || 0) + '</td></tr>'; }).join('');
    sheet('<h2>ケアレスミス</h2>' + (cl ? '<p class="warnbox"><b>' + C.CTYPE[cl.t] + '</b><br>' + TIPS[cl.t] + '</p>' : '') + (rows ? '<table><tr><th>種類</th><th>前の7日</th><th>この7日</th></tr>' + rows + '</table>' : '<p class="muted">まだありません。</p>') + (clIds().length ? '<button class="btn primary" data-act="careless">ミスした論点を解く</button>' : ''));
  }
  function vSet() {
    draw('<div class="list">' + row('settings', '受験日と範囲', S.set.exam ? md(S.set.exam) : '未設定') + '<label class="item"><span class="g">1日の新しい論点</span><select id="cap">' + [5, 10, 15, 20, 30].map(function (n) { return '<option' + (S.set.cap === n ? ' selected' : '') + ' value="' + n + '">' + n + 'まで</option>'; }).join('') + '</select></label><label class="item"><span class="g">画面の色</span><select id="theme"><option value="dark"' + (S.set.theme === 'dark' ? ' selected' : '') + '>暗い</option><option value="light"' + (S.set.theme === 'light' ? ' selected' : '') + '>明るい</option></select></label></div>' +
      '<h2>記録</h2><div class="list">' + row('export', '書き出す', '', '機種変更の前に') + row('import', '読み込む') + row('reset', '全部消す') + '</div>' + (standalone() ? '' : '<div class="list" style="margin-top:28px">' + row('howto', 'ホーム画面に置く') + '</div>') +
      '<p class="muted small" style="margin-top:28px">記録はこの端末の中だけにあります。範囲の出典は、日本商工会議所の出題区分表(2022年4月施行、2026年7月31日最終制定)。問題は区分表をもとに作ったもので、過去問ではありません。</p>');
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
    settle();
    ses = { mode: mode, q: ids.slice(), total: ids.length, done: {}, n: 0, ok: 0, c: {}, k: 0, up: 0, t: Date.now() }; go('play'); showPlay(); closeSheet(); next();
  }
  function seedOf(c) { return C.hash(c.id + '/' + c.n + '/' + dk()); }
  function next() {
    if (!ses.q.length) return finish();
    var id = ses.q.shift(), c = card(id), r = S.draft, d = r && r.id === id && (r.n == null ? r.seed === seedOf(c) : r.n === c.n && r.sc === scope()) ? r.a : null, q = C.build(P[id], d ? r.seed : seedOf(c), c.n, scope());   // 途中の答えがあれば、日付が変わっても同じ数字で続ける
    ses.isNew = c.st === 'new'; ses.teach = ses.isNew && !d; ask(P[id], q, d); if (d && r.saw) cur.saw = true;
  }
  function blankAns(q) { return q.type === 'j' ? { d: [['', '']], c: [['', '']] } : q.type === 'm' ? { m: q.f.map(function () { return ''; }) } : { s: null }; }
  function ask(p, q, a) {
    cur = { p: p, q: q, a: a ? JSON.parse(JSON.stringify(a)) : blankAns(q), act: q.type === 'j' ? { s: 'd', i: 0, f: 'a' } : q.type === 'm' ? { i: 0, f: 'v' } : null, tape: [], t0: Date.now(), g: null, pre: false };
    paint(true);
  }
  function stash() {
    if (!cur || cur.g || ses.teach) return;
    if (ses.mode === 'big') { if (!ses.over) { ses.r.a = cur.a.m; if (!ses.ex) S.bigd = ses.r; save(); } }
    else if (ses.mode === 'mock') { if (!ses.over) { mk().ans[mk().i] = cur.a; save(); } }
    else { S.draft = { id: cur.q.id, seed: cur.q.seed, n: cur.q.turn, sc: scope(), saw: !!cur.saw, a: cur.a }; save(); }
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
    return (out + esc(t.slice(last))).replace(/([¥@]?)(<button class="num"[^>]*>[^<]*<\/button>)([、。」)%]*)/g, function (m, a, b, c) { return a || c ? '<span class="nb">' + m + '</span>' : m; }).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');   // 句読点を行の頭に出さない
  }
  function badge(q) { return q.v ? '<span class="tag y">' + (q.v === '27' ? '2027年度から' : '2026年度まで') + '</span>' : ''; }
  function top() {
    var m = ses.mode === 'mock', d = m ? 0 : Object.keys(ses.done).length, w = m ? (ses.ex ? (mk().i - ses.lo + 1) / (ses.hi - ses.lo) : (S.mock.i + 1) / S.mock.qs.length) : d / ses.total;
    return '<div class="ptop"><button class="x" data-act="close" aria-label="中断する">✕</button><div class="bar"' + (m ? '' : ' role="img" aria-label="' + ses.total + '問中 ' + d + '問"') + '><i class="l3" style="width:' + w * 100 + '%"></i></div>' + (m ? '<div class="c">' + (ses.ex ? exClock() : clock()) + '</div>' : ses.teach || cur.g ? '' : '<button class="x" data-act="hint" aria-label="要点を見る">?</button>') + '</div>';
  }
  function paint(fresh) {
    if (ses.mode === 'big') return paintBig(fresh);
    var el = $('play'), mid = el.querySelector('.pmid'), y = fresh || !mid ? 0 : mid.scrollTop, p = cur.p, q = cur.q;
    if (ses.teach) {
      el.innerHTML = top() + '<div class="pmid teach"><p class="muted">新しい論点 ' + badge(q) + '</p><h1>' + esc(p.title) + '</h1><p>' + esc(p.point) + '</p><p class="warnbox">' + esc(p.warn) + '</p></div><div class="pbot"><button class="btn primary last" data-act="teachok">解いてみる</button></div>'; glide(el); return anim(el.querySelector('.pmid'), IN);
    }
    pad();
    if (cur.g) { el.innerHTML = top() + '<div class="pmid">' + verdict() + explain(p, q, cur.a, cur.g, true) + '</div>' + after(); el.querySelector('.pmid').scrollTop = 0; return glide(el); }
    var h = '<div class="qt"><span class="qno">問' + (ses.mode === 'mock' ? mk().i - (ses.lo || 0) + 1 : Object.keys(ses.done).length + 1) + '</span>' + badge(q) + qtext(q.t, true) + '</div>';
    el.innerHTML = top() + '<div class="pmid">' + h + slots() + '</div><div class="pbot">' + panel() + '</div>';
    mid = el.querySelector('.pmid'); mid.scrollTop = y; if (fresh) { was.deg = 0; anim(mid, IN); } glide(el);
    var on = mid.querySelector('.cell .on,.mf .on'); if (on && !fresh) { var r = on.getBoundingClientRect(), b = mid.getBoundingClientRect(); if (r.bottom > b.bottom - 6) mid.scrollTop += r.bottom - b.bottom + 10; else if (r.top < b.top) mid.scrollTop -= b.top - r.top + 10; }
    var e = el.querySelector('.disp .e'); if (e) e.scrollLeft = 0;
  }
  var IN = [{ transform: 'translateX(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }];
  function slots() {
    var q = cur.q, a = cur.a, k = cur.act;
    if (q.type === 's') return q.o.map(function (o, i) { return '<button class="opt' + (a.s === o ? ' on' : '') + '" data-act="opt" data-i="' + i + '">' + esc(o) + '</button>'; }).join('');
    if (q.type === 'm') return q.f.map(function (f, i) { var v = val(a.m[i]); return '<div class="mf"><span>' + esc(f[0]) + '</span><button data-act="mcell" data-i="' + i + '" class="' + (k && k.i === i ? 'on' : '') + '">' + (v == null ? '<span class="ph muted">金額</span>' : F(v)) + ' <small class="muted">' + esc(f[2] || '') + '</small></button></div>'; }).join('');
    /* 横線が天びん。重い側へわずかに傾き、合うと水平になる */
    var D = tot('d'), K = tot('c'), x = D - K, ok = D && Math.abs(x) < 0.005, deg = ok || Math.abs(x) < 0.005 ? 0 : +(-Math.sign(x) * (.6 + 1 * Math.abs(x) / Math.max(D, K))).toFixed(2);
    return '<div class="jr' + (ok ? ' bal' : '') + '"><div class="beam" data-deg="' + deg + '" style="transform:skewY(' + deg + 'deg)"><b>借方</b><b>貸方</b></div>' + ['d', 'c'].map(function (s) {
      return '<div class="col">' + a[s].map(function (l, i) {
        var on = function (f) { return k && k.s === s && k.i === i && k.f === f ? ' on' : ''; }, v = val(l[1]), at = ' data-act="cell" data-s="' + s + '" data-i="' + i + '" data-f="';
        if (i && !l[0] && !l[1] && !(k && k.s === s && k.i === i)) return '<div class="cell"><button class="add"' + at + 'a" aria-label="行を足す">＋</button></div>';
        return '<div class="cell"><button class="a' + on('a') + '"' + at + 'a">' + (l[0] ? esc(l[0]) : '<span class="ph">科目</span>') + '</button><button class="v' + on('v') + '"' + at + 'v">' + (v == null ? '<span class="ph">金額</span>' : F(v)) + '</button></div>';
      }).join('') + '</div>';
    }).join('') + '</div><p class="diff">' + (ok ? '貸借一致 ' + F(D) : D && K ? '差 ' + F(Math.abs(x)) : '') + '</p>';
  }
  function tot(s) { return cur.a[s].reduce(function (x, l) { return x + (val(l[1]) || 0); }, 0); }
  function getE() { var k = cur.act; return cur.a.m ? cur.a.m[k.i] : cur.a[k.s][k.i][1]; }
  function setE(e) { var k = cur.act; if (cur.a.m) cur.a.m[k.i] = e; else cur.a[k.s][k.i][1] = e; }
  function show(e) { return e.replace(/\d+(\.\d*)?/g, function (n) { var x = n.split('.'); return x[0].replace(/\B(?=(\d{3})+$)/g, ',') + (x.length > 1 ? '.' + x[1] : ''); }); }
  function disp() {
    var e = getE(), v = val(e), op = /[^\d.]/.test(e);
    return '<div class="disp"><span class="e"><bdi>' + esc(op ? show(e) : '') + '</bdi></span><span class="r">' + (v == null ? (e ? '式を確かめて' : '0') : (op ? '= ' : '') + F(v)) + '</span></div>';
  }
  function tape() { return cur.tape.length ? '<div class="tape">' + cur.tape.map(function (n) { return '<button data-act="num" data-v="' + n + '">' + F(n) + '</button>'; }).join('') + '</div>' : ''; }
  var more = false;   // ( ) % などの段を出しているか
  function key(x, c) { return '<button class="key' + (/[÷×−+()%=]/.test(x) ? ' op' : '') + (c || '') + '" data-act="key" data-k="' + x + '"' + (x === '⌫' ? ' aria-label="1文字消す"' : x === 'C' ? ' aria-label="全部消す"' : '') + '>' + x + '</button>'; }
  function fnKeys() { return more ? '<div class="keys six">' + ['(', ')', '%', '.', '=', 'C'].map(function (x) { return key(x); }).join('') + '</div>' : ''; }
  function fnBtn() { return '<button class="key fn' + (more ? ' on' : '') + '" data-act="fn" aria-label="かっこや%を出す">( ) %</button>'; }
  function enter() { return key('入力', ' go'); }
  function keypad(last) {   // last: 差額 / ▾(閉じるキー) / C(全部消す)
    return fnKeys() + '<div class="keys">' + ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '00', '⌫', '+'].map(function (x) { return key(x); }).join('') + fnBtn() + (last === '▾' ? '<button class="key fn" data-act="bkeys" aria-label="電卓を閉じる">閉じる</button>' : key(last, ' fn')) + enter() + '</div>';
  }
  function minipad() {   // 資料を広く見せる時の形。数字は資料を押して入れる
    return fnKeys() + '<div class="keys five">' + ['+', '−', '×', '÷', '⌫'].map(function (x) { return key(x); }).join('') + '</div><div class="keys">' + fnBtn() + '<button class="key fn" data-act="bkeys" aria-label="数字の電卓を出す">123</button>' + enter() + '</div>';
  }
  function ready() { var q = cur.q, a = cur.a; return q.type === 's' ? a.s != null : q.type === 'm' ? a.m.every(Boolean) : tot('d') > 0 && Math.abs(tot('d') - tot('c')) < 0.005; }
  function panel() {
    var q = cur.q, k = cur.act, h = '';
    if (k && k.f === 'a') {
      var sel = cur.a[k.s][k.i][0];
      h = '<div class="side ' + k.s + '">' + (k.s === 'd' ? '借方' : '貸方') + 'の科目' + (sel || cur.a[k.s][k.i][1] ? '<button class="link" data-act="delrow">この行を消す</button>' : '') + '</div><div class="chips">' + q.cand.map(function (c, i) { return '<button class="chip' + (c === sel ? ' on' : '') + '" data-act="acc" data-i="' + i + '">' + esc(c) + '</button>'; }).join('') + '</div>';
    } else if (k) h = disp() + tape() + keypad(q.type === 'j' ? '差額' : 'C');
    if (ses.mode === 'mock') { var m = mk(), last = m.i === (ses.ex ? ses.hi : m.qs.length) - 1; return h + '<div class="pact two"><button class="btn" data-act="mprev"' + (m.i > (ses.lo || 0) ? '' : ' disabled') + '>前へ</button><button class="btn' + (ready() ? ' primary' : '') + '" data-act="' + (last ? ses.ex ? 'exhub' : 'mend' : 'mnext') + '">' + (last ? ses.ex ? '問の一覧へ' : '採点する' : '次へ') + '</button></div>'; }
    return h + (ready() ? '<button class="btn primary last show" data-act="check">答え合わせ</button>' : h ? '' : '<p class="muted" style="text-align:center">' + (q.type === 's' ? '1つ選んでください' : '入れる欄を押してください') + '</p>');   // 貸借が合うまでは出さない。途中で見たい時は「?」から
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
  function putNum(v, el) {   // 問題文や途中結果の数字を入れる。直前が数字なら置き換える
    if (cur.q.type === 's') return;
    if (!cur.act) {   // 欄を選んでいない時は、空いている欄へ。全部入っていれば、入れた答えを書き換えない
      var i = cur.a.m ? cur.a.m.findIndex(function (x, j) { return !x && !isPick(j); }) : -1;
      if (i < 0) return toast('直したい欄を先に押してください'); cur.act = { i: i, f: 'v' };
    }
    if (cur.act.f === 'a') cur.act.f = 'v';
    var e = getE(); e = /\)$/.test(e) ? e + '×' : e.replace(/[\d.]+%?$/, ''); setE(e + v); if (el) fly(el, cur.a.m ? cur.tab === 'doc' ? '.disp .r' : '.mf .on' : '.cell .v.on'); else paint();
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
  /* 答えを見た時点で結果を仮に残す。「次へ」を押さずに閉じても、忘却曲線に入る */
  function settle() { var x = S.pend; if (!x) return; S.pend = null; if (P[x.id] && x.g && x.t) record(x.id, x.r, x.g, x.ms || 0, x.t); save(); }
  function check(force, give) {   // give = 「わからない」。見直しの紙を出さず、わかっていない扱いにする
    var q = cur.q, a = core(q, cur.a), c = card(q.id);
    var none = q.type === 's' ? a == null : q.type === 'j' ? !a.d.length && !a.c.length : a.every(function (x) { return x == null; });
    if (!force && !give && !none) {
      var w = C.precheck(q, a), again = /c/.test(c.h.slice(-3)) && q.type !== 's';
      if (w.length || again) {
        cur.pre = cur.pre || w.length > 0;
        return sheet('<h2>答え合わせの前に</h2>' + w.map(function (x) { return '<p class="warnbox">' + esc(x) + '</p>'; }).join('') + (again ? '<p class="note"><b>前にケアレスミスをした論点です</b><br>' + esc(cur.p.warn) + '</p>' : '') + '<button class="btn primary" data-act="fix">' + (w.length ? '直す' : 'もう一度見る') + '</button><button class="btn" data-act="force">このまま答え合わせ</button>');
      }
    }
    closeSheet(); cur.g = C.grade(q, a); if (give && !cur.g.ok) { cur.g.kind = 'know'; delete cur.g.type; } cur.ms = Math.min(300000, Date.now() - cur.t0); S.draft = null; if (cur.g.ok && cur.pre) dayLog().pre++;
    S.pend = { id: q.id, r: usual(), g: { ok: cur.g.ok, type: cur.g.type }, ms: cur.ms, t: Date.now() }; save(); hold(); paint(true);
  }
  function verdict() {
    var g = cur.g, k = g.ok ? 'ok' : g.kind; return '<div class="verdict ' + k + '"><svg viewBox="0 0 48 48" aria-hidden="true"><path pathLength="1" d="' + (g.ok ? 'M26 5C12 3 4 14 5 26S16 45 27 43 45 32 43 20 34 6 22 6' : k === 'careless' ? 'M24 6 5 41 43 40Z' : 'M9 9 39 40M39 8 8 41') + '"/></svg><b>' + (g.ok ? '正解' : k === 'careless' ? '惜しい' : '不正解') + '</b>' + (k === 'careless' ? '<p>ケアレスミス: ' + C.CTYPE[g.type] + '</p>' : g.side ? '<p>借方と貸方が逆です</p>' : '') + (g.why.length ? '<p>' + g.why.map(esc).join('<br>') + '</p>' : '') + '</div>';
  }
  function jt(d, c, D, X) {   // 仕訳の表。D・X があれば、正解と違う行に色を付ける
    var col = function (r, w) { return '<div class="col">' + r.map(function (l) { var ng = w && !w.some(function (m) { return m[0] === l[0] && Math.abs(m[1] - (l[1] || 0)) < 0.005; }); return '<div class="l' + (ng ? ' ng' : '') + '">' + esc(l[0] || '(科目なし)') + '<b>' + (l[1] == null ? '(金額なし)' : F(l[1])) + '</b></div>'; }).join('') + '</div>'; };
    return '<div class="jr done2"><div class="beam"><b>借方</b><b>貸方</b></div>' + col(d, D) + col(c, X) + '</div>';
  }
  /* ---- 解説の部品(文は data/note.js) ---- */
  function steps(s) { return s.replace(/。(?=[^)」])/g, '。\n'); }
  function means(ns) { return ns.map(function (n) { return '<div class="mean"><b>' + esc(n) + '</b><small>' + B.acc[n].k + '</small><p>' + esc(B.acc[n].m) + '</p></div>'; }).join(''); }
  function reasons(d, c, mine) {   // 仕訳の1行ごとの理由。mine があれば、入っていなかった行に印を付ける
    var seen = {}, one = function (side, k, r) { return r.map(function (l) { var A = B.acc[l[0]], no = mine && !mine[k].some(function (m) { return m[0] === l[0]; }), t = seen[l[0]] ? '' : '<p>' + esc(A.m) + '</p>'; seen[l[0]] = 1; return '<div class="mean"><i>' + side + '</i><b>' + esc(l[0]) + '</b><small>' + A[k] + '</small>' + (no ? '<em>抜けていた行</em>' : '') + t + '</div>'; }).join(''); };
    return one('借方', 'd', d) + one('貸方', 'c', c);
  }
  function lecture(p, q, x, g) {
    var h = '<div class="ans exp"><h4>解説</h4>' + (q.s ? '<h5>' + (q.type === 's' ? 'この問題の答え' : '計算と考え方') + '</h5><p>' + esc(steps(q.s)) + '</p>' : ''), rest = [];
    if (q.type === 'j') {
      var has = function (r, n) { return r.some(function (l) { return l[0] === n; }); }, bad = [], rev = [];
      if (!g.ok) [[x.d, q.d, q.c, '貸方'], [x.c, q.c, q.d, '借方']].forEach(function (s) { s[0].forEach(function (l) { if (!l[0] || !B.acc[l[0]] || has(s[1], l[0])) return; if (has(s[2], l[0])) rev.push('「' + l[0] + '」は' + s[3] + 'に書きます。'); else if (bad.indexOf(l[0]) < 0) bad.push(l[0]); }); });
      if (rev.length) h += '<h5>左右が逆だった科目</h5><p>' + esc(rev.join('\n')) + '</p>';
      if (bad.length) h += '<h5>この取引では使わない科目</h5>' + means(bad);
      h += '<h5>1行ずつの理由</h5>' + reasons(q.d, q.c, g.ok || !(x.d.length + x.c.length) ? null : x);
      rest = q.cand.filter(function (n) { return !has(q.d, n) && !has(q.c, n) && bad.indexOf(n) < 0; });
    } else if (q.type === 's') rest = q.o.filter(function (o) { return B.acc[o]; });
    h += '<h5>なぜそうするのか</h5><p>' + esc(B.note[p.id]) + '</p><h5>覚えること</h5><p>' + esc(p.point) + '</p><p class="warnbox">' + esc(p.warn) + '</p></div>';
    return h + (rest.length ? '<details><summary>' + (q.type === 's' ? '選択肢の科目の意味' : 'ほかの選択肢の科目の意味') + '</summary>' + means(rest) + '</details>' : '');
  }
  function explain(p, q, a, g, full) {
    var h = '', x = core(q, a);
    if (q.type === 'j') { h += '<div class="ans ak"><h4>解答</h4>' + jt(q.d, q.c) + '</div>'; if (!g.ok) h += '<div class="ans you"><h4>あなたの解答</h4>' + (x.d.length + x.c.length ? jt(x.d, x.c, q.d, q.c) : '<p>未解答</p>') + '</div>'; }
    else if (q.type === 'm') h += '<div class="ans"><h4>正しい答え</h4>' + q.f.map(function (f, i) { var ok = x[i] != null && Math.abs(x[i] - f[1]) < 0.005; return '<div class="l' + (ok ? '' : ' ng') + '">' + esc(f[0]) + '<b>' + F(f[1]) + esc(f[2] || '') + (ok ? '' : '(解答: ' + (x[i] == null ? 'なし' : F(x[i])) + ')') + '</b></div>'; }).join('') + '</div>';
    else h += q.o.map(function (o) { return '<div class="opt' + (o === q.a ? ' good' : o === x ? ' bad' : '') + '">' + (o === q.a ? '○ ' : o === x ? '× ' : '') + esc(o) + '</div>'; }).join('');
    return h + lecture(p, q, x, g) + (full ? '<details><summary>問題文</summary><p>' + qtext(q.t, false) + '</p></details>' : '');
  }
  function when(res) { var c = C.review(card(cur.q.id), res, Date.now(), S.set.exam); return Math.max(1, Math.round((C.startOfDay(c.due) - C.startOfDay(Date.now())) / C.DAY)) + '日後'; }
  function usual() { var g = cur.g; return g.ok ? cur.saw && !ses.isNew ? 2 : 3 : g.kind === 'careless' ? 'c' : 1; }   // 「次へ」を押した時の結果
  function after() {
    var g = cur.g;
    if (usual() === 2) return '<div class="pbot"><button class="btn primary last" data-act="res" data-r="2">次へ<small>' + when(2) + 'にもう一度</small></button></div>';
    if (g.ok) return '<div class="pbot"><button class="btn primary last" data-act="res" data-r="3">次へ<small>' + when(3) + 'にもう一度</small></button><div class="links"><button class="link" data-act="res" data-r="2">まぐれだった</button><button class="link" data-act="res" data-r="4">余裕だった</button></div></div>';
    return '<div class="pbot"><button class="btn primary last" data-act="res" data-r="' + (g.kind === 'careless' ? 'c' : 1) + '">次へ<small>数字を変えて、このあともう一度</small></button>' + (cur.q.type === 's' ? '' : '<div class="links"><button class="link" data-act="res" data-r="' + (g.kind === 'careless' ? 1 : 'c') + '">' + (g.kind === 'careless' ? 'わかっていなかった' : '入力の間違いだった') + '</button></div>') + '</div>';
  }
  /* 1問の結果を、忘却曲線と今日の記録に入れる */
  function record(id, res, g, ms, now) {
    var c = card(id), L = dayLog(dk(now)), was = C.level(c);
    if (c.st === 'new') L.n++; else L.r++;
    if (g.ok) L.ok++;
    if (res === 'c') { var t = g.type || 'calc'; L.c[t] = (L.c[t] || 0) + 1; } else if (res === 1) L.k++;
    L.ms += ms; S.cards[id] = C.review(c, res, now, S.set.exam);
    return was < 3 && C.level(S.cards[id]) === 3;
  }
  function result(r) {
    S.pend = null; hold();
    var res = r === 'c' ? 'c' : +r, id = cur.q.id, up = record(id, res, cur.g, cur.ms, Date.now());
    ses.n++; if (cur.g.ok) { ses.ok++; ses.done[id] = 1; } else { if (res === 'c') { var t = cur.g.type || 'calc'; ses.c[t] = (ses.c[t] || 0) + 1; } else ses.k++; ses.q.splice(Math.min(4, ses.q.length), 0, id); }
    if (up) { ses.up++; toast('習得: ' + P[id].title); }
    save(); next();
  }
  function finish() {
    var c = Object.keys(ses.c), t = today(), left = t.due.length + t.fresh.length; cur = null; ses.over = true;
    $('play').innerHTML = '<div class="ptop"><button class="x" data-act="close" aria-label="閉じる">✕</button></div><div class="pmid"><div class="done end"><h1>' + (left ? 'ここまで' : '皆済') + '</h1><p class="muted">' + (left ? '' : '今日の分は完了。') + ses.n + '回中 ' + ses.ok + '回正解' + (ses.up ? '・新しく習得 ' + ses.up : '') + '</p></div>' +
      (c.length ? '<p class="warnbox"><b>' + C.CTYPE[c[0]] + '</b><br>' + TIPS[c[0]] + '</p>' : '') + '</div><div class="pbot">' + (left ? '<button class="btn primary last" data-act="go" data-n="' + (left > 7 ? 5 : 0) + '">続ける<small>残り' + left + '問</small></button><div class="links"><button class="link" data-act="close">閉じる</button></div>' : '<button class="btn primary last" data-act="close">閉じる</button>') + '</div>';
  }

  /* ---------- 下から出る紙 ---------- */
  function sheet(h) { $('sheet').innerHTML = '<div class="in" role="dialog" aria-modal="true">' + h + '</div>'; $('sheet').classList.remove('hide'); }
  function closeSheet() { $('sheet').classList.add('hide'); $('sheet').innerHTML = ''; }

  /* ---------- 操作 ---------- */
  var ACT = {
    form: function (d) { form[d.k] = d.v; reform(); }, step: function (d) { form.step = +d.k; vStart(); },
    nav: function (d) { go(d.h); }, fn: function () { more = !more; paint(); }, howto: function () { sheet('<h2>ホーム画面に置く</h2>' + howTo()); },
    mocksheet: mockSheet, exsheet: exSheet, mocks: mocksSheet, misses: missSheet,
    start: function (d) { form.base = d.v; applyForm(); S.set.ready = true; save(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); route(); },
    settings: function () { form = null; sheet('<h2>受験日</h2><div id="ef">' + examForm() + '</div><button class="btn primary" data-act="setsave">保存</button>'); },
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
    bigq: function (d) { var a = bigQ, t; bigQ = +d.t; if (a === bigQ) return; t = document.querySelector('#view .tabset'); t.style.setProperty('--i', bigQ - 2); t.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', +b.dataset.t === bigQ); }); $('bl').innerHTML = bigRows(); anim($('bl'), [{ transform: 'translateX(' + (bigQ > a ? 36 : -36) + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260); }, bigask: function (d) { bigSheet(d.id); }, bignew: function (d) { bigNew(d.id); }, biggo: function () { bigOpen(); },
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
    close: function () { if (ses && ses.back) return exResult(); if (ses && ses.ex && ses.mode !== 'hub') { stash(); return exHub(); } if (ses && /^(mock|big|hub)$/.test(ses.mode) && !ses.over) toast('途中まで保存しました'); leave(ses && ses.mode === 'big' && !ses.ex ? 'big' : ses && /^(mock|hub|exr)$/.test(ses.mode) ? 'train' : ses && ses.mode === 'train' ? 'train' : 'today'); },
    teachok: function () { ses.teach = false; cur.t0 = Date.now(); paint(true); },
    cell: function (d) { cur.act = { s: d.s, i: +d.i, f: d.f }; paint(); }, mcell: function (d) { cur.act = { i: +d.i, f: 'v' }; paint(); },
    acc: function (d, el) { var k = cur.act, l = cur.a[k.s][k.i]; l[0] = cur.q.cand[+d.i]; if (l[1]) return advance(); cur.act = { s: k.s, i: k.i, f: 'v' }; fly(el, '.cell .a[data-s=' + k.s + '][data-i="' + k.i + '"]'); },
    delrow: function () { var k = cur.act; cur.a[k.s].splice(k.i, 1); if (!cur.a[k.s].length) cur.a[k.s].push(['', '']); cur.act = { s: k.s, i: Math.min(k.i, cur.a[k.s].length - 1), f: 'a' }; paint(); },
    opt: function (d) { cur.a.s = cur.q.o[+d.i]; paint(); },
    num: function (d, el) { putNum(d.v, el); }, key: function (d) { press(d.k); },
    hint: function () { cur.saw = true; sheet('<h2>' + esc(cur.p.title) + '</h2><p>' + esc(cur.p.point) + '</p>' + (ready() ? '' : '<button class="link" data-act="check" data-give="1">わからないので答えを見る</button>')); },
    check: function (d) { check(false, !!d.give); }, force: function () { check(true); }, fix: closeSheet, res: function (d) { result(d.r); },
    'export': exportSheet, 'import': importSheet,
    xcopy: function () { (navigator.clipboard ? navigator.clipboard.writeText(exportSheet.t) : Promise.reject()).then(function () { toast('コピーしました'); }, function () { toast('コピーできませんでした。ファイルで保存してください'); }); },
    xfile: function () { if (exportSheet.f) return navigator.share({ files: [exportSheet.f] }).catch(function () {}); var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportSheet.t], { type: 'application/json' })); a.download = exportSheet.n; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); },
    idoit: function () { var f = $('ifile').files[0]; if (f) f.text().then(doImport); else if ($('itext').value.trim()) doImport($('itext').value); else toast('ファイルを選ぶか、記録を貼ってください'); },
    reset: function () { sheet('<h2>記録を全部消しますか?</h2><p>習得の状態、模試と総合問題の結果、設定がすべて消えます。元に戻せません。</p><button class="btn" data-act="fix">やめる</button><button class="btn danger" data-act="resetok">全部消す</button>'); },
    resetok: function () { S = blank(); form = null; save(); theme(); closeSheet(); go('today'); }
  };
  function reform() { var e = $('ef'); if (e) e.innerHTML = examForm(); else vStart(); }
  function applyForm() { var e = form.exam; S.set.exam = e ? pdate(e) : null; S.set.scope = form.scope; S.set.base = form.base; form = null; }
  function blend(a, b) { var out = [], i = 0, j = 0, n = a.length + b.length; for (var k = 0; k < n; k++) out.push(j >= b.length || (i < a.length && i / a.length <= j / b.length) ? a[i++] : b[j++]); return out; }
  var lock = 0;   // 画面が入れ替わった直後の二度押しで、同じ場所に出た「次へ」まで押さないようにする
  function hold() { lock = Date.now() + 350; }
  document.addEventListener('click', function (e) {
    if (e.target === $('sheet')) return closeSheet();
    var b = e.target.closest('[data-act]'); if (b && b.classList.contains('last') && Date.now() < lock) return;
    if (b && !b.disabled && ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset, b);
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
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); inst = e; });
  window.addEventListener('pagehide', function () { if (ses) { stash(); if (ses.ex) save(); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { if (ses) stash(); } else { renew(); if (!ses && $('sheet').classList.contains('hide')) { if (stale) return location.reload(); if (sync() || lastDay !== dk()) { lastDay = dk(); route(); } } } });
  window.addEventListener('storage', function (e) { if (e.key === KEY && !ses && sync() && $('sheet').classList.contains('hide')) route(); });
  var lastDay = dk(), stale = false, reg = null, seen = Date.now();
  function renew() { if (reg && Date.now() - seen > 30 * 60000) { seen = Date.now(); reg.update().catch(function () {}); } }   // 開いたままの時も、戻ってきたら新しい版を確かめる

  settle(); theme(); route();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    var had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(function (r) { reg = r; r.update().catch(function () {}); }).catch(function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (!had) { had = true; return; } if (!ses && $('sheet').classList.contains('hide')) location.reload(); else stale = true; });   // 新しい版が届いたら読み直す。解いている途中なら、閉じた時に
    navigator.serviceWorker.ready.then(function (r) { if (r.active) r.active.postMessage('fill'); }).catch(function () {});
  }
})();

/* stocks - アプリ本体(ビルド不要の素のJavaScript) */
(function () {
  'use strict';
  var K = window.KABU;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var view = $('#view');
  var DAY = 86400000;

  /* ================= 保存(ブラウザ内) ================= */
  var KEY = 'kabu-dojo-v1';
  var EMPTY = function () { return { done: {}, srs: {}, tests: {}, candle: 'us', last: null, drill: { n: 0, hit: 0, conf: {}, real: { n: 0, hit: 0 }, seen: [] }, notes: {} }; };
  var state = EMPTY();
  try { var raw = localStorage.getItem(KEY); if (raw) Object.assign(state, JSON.parse(raw)); } catch (e) { /* 保存領域が使えなくても動かす */ }
  if (!state.drill) state.drill = EMPTY().drill;
  if (!state.notes) state.notes = {};
  if (!state.usage) state.usage = { since: Date.now(), pages: {}, tabs: {} };   // タブの利用回数(2026-11-30。この端末のブラウザだけに保存)
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* noop */ } }

  /* ================= 小道具 ================= */
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }
  function shuffle(a, r) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor((r || Math.random)() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function yen(n) { return Math.round(n).toLocaleString('ja-JP'); }
  function num(id) { var v = parseFloat(($('#' + id) || {}).value); return isFinite(v) ? v : NaN; }
  function sgn(x, d, u) { return x == null || !isFinite(x) ? '—' : (x > 0 ? '+' : '') + x.toFixed(d) + (u || ''); }
  function cls(x) { return x == null ? '' : x > 0 ? 'up' : x < 0 ? 'down' : ''; }

  /* ================= データの索引 ================= */
  var lessons = [], lessonById = {}, termByName = {}, chartById = {}, traderById = {}, macroById = {}, questions = [];
  K.stages.forEach(function (st, si) {
    st.lessons.forEach(function (l) {
      l.stage = st; l.stageNo = si; l.no = lessons.length; l.level = l.lv || '基礎'; lessons.push(l); lessonById[l.id] = l;
      (l.quiz || []).forEach(function (q, i) { q.id = l.id + '-' + i; q.lesson = l; questions.push(q); });
    });
  });
  K.glossary.forEach(function (g) { termByName[g.name] = g; });
  K.charts.forEach(function (c) { chartById[c.id] = c; });
  K.traders.forEach(function (t) { traderById[t.id] = t; });
  K.macro.forEach(function (m) { macroById[m.id] = m; });

  /* トピックと領域 */
  var areaById = {}, topicById = {};
  K.areas.forEach(function (a) { areaById[a.id] = a; a.topics = []; });
  K.topics.forEach(function (t) {
    topicById[t.id] = t; areaById[t.area].topics.push(t);
    t.items = t.lessons.map(function (id) { return lessonById[id]; }).filter(Boolean);
    t.items.forEach(function (l) { (l.topics = l.topics || []).push(t); if (!l.home) l.home = t; });
  });
  lessons.forEach(function (l) { if (!l.home) { l.home = K.topics[K.topics.length - 1]; l.topics = [l.home]; } l.area = areaById[l.home.area]; });
  var LEVELS = [['基礎', 'base'], ['応用', 'adv'], ['実戦', 'prac'], ['プロ', 'pro']];
  var levelBySlug = {}; LEVELS.forEach(function (x) { levelBySlug[x[1]] = x[0]; });
  function lvTag(l) { var i = LEVELS.map(function (x) { return x[0]; }).indexOf(l.level); return '<span class="lv lv-' + LEVELS[i][1] + '">' + l.level + '</span>'; }

  /* 問題: 確認問題・ケース演習・用語カードを同じ間隔反復に乗せる */
  var qById = {}; questions.forEach(function (q) { qById[q.id] = q; });
  K.cases.forEach(function (c) { c.kind = 'case'; c.area = K.stageArea[c.ch] || 'strategy'; qById[c.id] = c; });
  var termCards = K.glossary.map(function (g) {
    var same = K.glossary.filter(function (x) { return x.cat === g.cat && x !== g; });
    var pick = [], seed = g.name.length * 7 + g.def.length;
    while (pick.length < 3) { var c = same[seed % same.length]; seed = (seed * 31 + 17) % 100003; if (pick.indexOf(c) < 0) pick.push(c); }
    var hide = new RegExp([g.name].concat(g.aka.filter(function (x) { return x.length > 1; })).map(reEsc).join('|'), 'gi');
    return { id: 'term-' + g.name, kind: 'term', term: g, q: '次の説明に当てはまる用語は? 「' + g.def.replace(hide, '○○') + '」', a: [g.name].concat(pick.map(function (x) { return x.name; })), e: g.name + ': ' + g.def };
  });
  termCards.forEach(function (c) { qById[c.id] = c; });
  function areaOfQ(q) { return q.lesson ? q.lesson.area.id : q.kind === 'case' ? q.area : null; }
  function mastery(aid) {
    var ids = Object.keys(qById).filter(function (id) { return areaOfQ(qById[id]) === aid; });
    var sum = 0; ids.forEach(function (id) { if (state.srs[id]) sum += Math.min(4, state.srs[id].box) / 4; });
    return ids.length ? Math.round(sum / ids.length * 100) : 0;
  }
  function doneRateOf(list) { return list.length ? Math.round(list.filter(function (l) { return state.done[l.id]; }).length / list.length * 100) : 0; }
  function areaLessons(aid) { return lessons.filter(function (l) { return l.area.id === aid; }); }
  var RANKS = [[0, '入門'], [10, '初級'], [30, '中級'], [55, '上級'], [80, 'ベテラン級']];
  function overall() {
    var m = 0; K.areas.forEach(function (a) { m += mastery(a.id); }); m = Math.round(m / K.areas.length);
    var tm = 0; termCards.forEach(function (c) { if (state.srs[c.id]) tm += Math.min(4, state.srs[c.id].box) / 4; }); tm = Math.round(tm / termCards.length * 100);
    var score = Math.round(m * 0.75 + tm * 0.25), rank = RANKS[0][1];
    RANKS.forEach(function (r) { if (score >= r[0]) rank = r[1]; });
    return { score: score, rank: rank, terms: tm };
  }

  /* ================= 本文の表示 ================= */
  var NO_LINK = { 'ベース': 1, 'レンジ': 1, '株式': 1, '決算': 1, '金利': 1, 'トレンド': 1, '出来高': 1 };
  var termNames = K.glossary.map(function (g) { return g.name; }).filter(function (n) { return n.length >= 2 && !NO_LINK[n]; }).sort(function (a, b) { return b.length - a.length; });
  var termRe = new RegExp('(' + termNames.map(reEsc).join('|') + ')', 'g');
  function inline(text, seen) {
    return text.split(/(\*\*[^*]+\*\*)/).map(function (part) {
      var bold = /^\*\*[^*]+\*\*$/.test(part);
      if (bold) part = part.slice(2, -2);
      var out = part.split(termRe).map(function (seg, i) {
        if (i % 2 === 0) return esc(seg);
        if (!seen || seen[seg]) return esc(seg);
        seen[seg] = 1;
        return '<button type="button" class="term" data-term="' + esc(seg) + '">' + esc(seg) + '</button>';
      }).join('');
      return bold ? '<strong>' + out + '</strong>' : out;
    }).join('');
  }
  /* 簡易マークアップ → HTML。toc を渡すと見出しに番号付きの id を振り、目次を集める */
  function md(src, toc) {
    var seen = toc ? {} : null, out = [], lines = String(src).split('\n'), i = 0;
    function flush(tag, items) { out.push('<' + tag + '>' + items.map(function (x) { return '<li>' + inline(x, seen) + '</li>'; }).join('') + '</' + tag + '>'); }
    while (i < lines.length) {
      var L = lines[i].trim();
      if (!L) { i++; continue; }
      var m;
      if (L.indexOf('### ') === 0) out.push('<h4>' + inline(L.slice(4)) + '</h4>');
      else if (L.indexOf('## ') === 0) {
        var id = toc ? 'sec-' + (toc.length + 1) : '';
        if (toc) toc.push([id, L.slice(3)]);
        out.push('<h3' + (id ? ' id="' + id + '"' : '') + '>' + inline(L.slice(3)) + '</h3>');
      } else if (L.indexOf('# ') === 0) out.push('<h3>' + inline(L.slice(2)) + '</h3>');
      else if (L.indexOf('> ') === 0) out.push('<p class="note">' + inline(L.slice(2), seen) + '</p>');
      else if (L.indexOf('! ') === 0) out.push('<p class="warn"><span class="warn-label">注意</span>' + inline(L.slice(2), seen) + '</p>');
      else if ((m = /^\{chart:([\w-]+)\}$/.exec(L))) out.push(chartFigure(m[1]));
      else if ((m = /^\{candles:([\w-]+)\}$/.exec(L))) out.push('<figure class="fig"><div class="chart" data-candles="' + m[1] + '"></div></figure>');
      else if (L.charAt(0) === '|') {
        var rows = [];
        while (i < lines.length && lines[i].trim().charAt(0) === '|') {
          var r = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); });
          if (!r.every(function (c) { return /^:?-{2,}:?$/.test(c); })) rows.push(r);
          i++;
        }
        out.push('<div class="table-wrap"><table><thead><tr>' + rows[0].map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.slice(1).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + arrows(inline(c, seen)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
        continue;
      } else if (/^\d+\. /.test(L)) {
        var nums = [];
        while (i < lines.length && /^\d+\. /.test(lines[i].trim())) { nums.push(lines[i].trim().replace(/^\d+\. /, '')); i++; }
        flush('ol', nums); continue;
      } else if (/^[-*] /.test(L)) {
        var items = [];
        while (i < lines.length && /^[-*] /.test(lines[i].trim())) { items.push(lines[i].trim().slice(2)); i++; }
        flush('ul', items); continue;
      } else out.push('<p>' + inline(L, seen) + '</p>');
      i++;
    }
    return out.join('');
  }
  function arrows(h) { return h.replace(/^↑/, '<span class="up">↑</span>').replace(/^↓/, '<span class="down">↓</span>'); }
  function chartFigure(id, plain) {
    var c = chartById[id];
    if (!c) return '';
    return '<figure class="fig"><div class="chart" data-chart="' + id + '"' + (plain ? ' data-plain="1"' : '') + '></div>' +
      (plain ? '' : '<figcaption><a href="#chart-' + id + '">' + esc(c.name) + '</a> — ' + esc(c.what) + '</figcaption>') + '</figure>';
  }
  function drawCharts(root) {
    $$('.chart', root).forEach(function (el) {
      var w = Math.floor(el.clientWidth);
      if (!w) return;
      if (el._draw) el._draw(w);
      else if (el.dataset.chart) el.innerHTML = K.renderChart(chartById[el.dataset.chart] || K.labSeries, Object.assign({ w: w, plain: !!el.dataset.plain }, el._opt || {}));
      else if (el.dataset.candles) el.innerHTML = K.renderCandles(K.candleFigs[el.dataset.candles], w);
    });
  }
  var rz; window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { drawCharts(); }, 150); });

  /* ================= 検索 ================= */
  function kana(s) { return s.replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function norm(s) { return kana(String(s).normalize('NFKC').toLowerCase()); }
  function plain(body) { return body.replace(/\{[\w:-]+\}/g, ' ').replace(/^[#>!|\-\s]+/gm, '').replace(/\*\*/g, '').replace(/\|/g, ' ').replace(/\s+/g, ' '); }
  var docs = [];
  function addDoc(type, title, keys, text, href, extra) {
    text = String(text).normalize('NFKC');
    docs.push(Object.assign({ type: type, title: title, nt: norm(title), nk: norm(keys || ''), text: text, nx: norm(text), href: href }, extra || {}));
  }
  K.glossary.forEach(function (g) { addDoc('term', g.name, g.aka.join(' '), g.def, null, { term: g }); });
  lessons.forEach(function (l) {
    addDoc('lesson', l.t, l.topics.map(function (t) { return t.name; }).join(' ') + ' ' + l.level, l.sum + ' ' + plain(l.body) + ' ' + (l.quiz || []).map(function (q) { return q.q + ' ' + q.e; }).join(' '), '#lesson-' + l.id, { lesson: l });
  });
  K.macro.forEach(function (m) { addDoc('macro', m.title, m.aka, m.chain.join(' → ') + ' ' + m.effects.map(function (e) { return e[0] + ' ' + e[2]; }).join(' ') + ' ' + m.jp + ' ' + m.caveat, '#macro-' + m.id, { macro: m }); });
  K.charts.forEach(function (c) { addDoc('chart', c.name, c.aka + ' ' + c.cat, c.what + ' ' + c.how + ' ' + c.fail, '#chart-' + c.id, { chart: c }); });
  K.traders.forEach(function (t) { addDoc('trader', t.name, t.aka + ' ' + t.style, t.record + ' ' + t.ideas.join(' ') + ' ' + t.takeaway, '#trader-' + t.id, { trader: t }); });
  K.topics.forEach(function (t) { addDoc('topic', t.name, areaById[t.area].name, t.items.map(function (l) { return l.t + ' ' + l.sum; }).join(' '), '#topic-' + t.id, { topic: t }); });
  var syn = {};
  K.glossary.forEach(function (g) { [g.name].concat(g.aka).map(norm).filter(function (x) { return x.length >= 2; }).forEach(function (n) { (syn[n] = syn[n] || []).push(norm(g.name)); }); });
  function expand(tok) { var set = {}; set[tok] = 1; (syn[tok] || []).forEach(function (x) { set[x] = 1; }); return Object.keys(set); }
  function scoreDoc(d, variants) {
    var best = 0;
    variants.forEach(function (v, vi) {
      var s = 0;
      if (d.nt === v) s = 100; else if (d.nt.indexOf(v) === 0) s = 60; else if (d.nt.indexOf(v) >= 0) s = 45;
      if (!s && d.nk.split(' ').indexOf(v) >= 0) s = 55; else if (!s && d.nk.indexOf(v) >= 0) s = 35;
      var p = d.nx.indexOf(v), cnt = 0;
      while (p >= 0 && cnt < 6) { cnt++; p = d.nx.indexOf(v, p + v.length); }
      if (cnt) s += 8 + cnt * 3;
      if (vi > 0) s *= 0.85;
      if (s > best) best = s;
    });
    return best;
  }
  /* 質問文から検索語を取り出す(助詞や疑問の言い回しで区切る) */
  var STOP = /(とは|って|ってなに|ですか|ますか|ください|教えて|知りたい|について|なぜ|どうして|どう|どの|どれ|なに|何|いつ|する|して|した|される|ある|いる|なる|ため|ので|から|まで|より|では|には|とき|時|こと|もの|よう|場合|方法|の|は|が|を|に|で|と|も|や|へ|か|ね|よ)/g;
  function keywords(q) {
    var t = String(q).normalize('NFKC').replace(/[?？!！。、,.「」『』()()・\s]+/g, ' ');
    var parts = t.replace(STOP, ' ').split(/\s+/).filter(function (x) { return x.length >= 2; });
    return parts.length ? parts : t.split(/\s+/).filter(Boolean);
  }
  function search(q) {
    var toks = norm(q).split(/[\s　、,]+/).filter(Boolean);
    if (!toks.length) return { toks: [], hits: [], vars: [] };
    var vars = toks.map(expand);
    function run(needAll) {
      var hits = [];
      docs.forEach(function (d) {
        var total = 0, matched = 0;
        vars.forEach(function (v) { var s = scoreDoc(d, v); if (s) matched++; total += s; });
        if (!matched || (needAll && matched < toks.length)) return;
        if (d.type === 'term') total *= 1.15;
        hits.push({ d: d, s: total * (needAll ? 1 : matched / toks.length) });
      });
      return hits.sort(function (a, b) { return b.s - a.s; });
    }
    var hits = run(true);
    if (!hits.length && toks.length > 1) hits = run(false);
    return { toks: toks, vars: [].concat.apply([], vars), hits: hits };
  }
  K.search = search;
  K.keywords = keywords;
  function snippet(d, vars, len) {
    len = len || 110;
    var pos = -1;
    vars.forEach(function (v) { var p = d.nx.indexOf(v); if (p >= 0 && (pos < 0 || p < pos)) pos = p; });
    var start = Math.max(0, pos - 28), s = d.text.slice(start, start + len);
    return (start > 0 ? '…' : '') + highlight(s, vars) + (start + len < d.text.length ? '…' : '');
  }
  function highlight(s, vars) {
    var n = norm(s), marks = [];
    if (n.length !== s.length) return esc(s);
    vars.forEach(function (v) { var p = n.indexOf(v); while (p >= 0) { marks.push([p, p + v.length]); p = n.indexOf(v, p + v.length); } });
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', at = 0;
    marks.forEach(function (m) { if (m[0] < at) return; out += esc(s.slice(at, m[0])) + '<mark>' + esc(s.slice(m[0], m[1])) + '</mark>'; at = m[1]; });
    return out + esc(s.slice(at));
  }
  var TYPE_LABEL = { term: '用語', topic: 'トピック', lesson: 'レッスン', macro: '因果マップ', chart: 'チャート', trader: 'トレーダー研究' };
  var TYPE_ORDER = ['term', 'topic', 'macro', 'lesson', 'chart', 'trader'];
  var SUGGEST = ['金利', 'CPI', '逆イールド', '円安', '出来高', 'VCP', '損切り', '決算', '期待値', 'オプション', 'テスタ', '片山'];
  var ASK_SUGGEST = ['いま半導体株が動いている理由は?', '逆イールドが解消に向かう時、なぜ警戒が必要なの?', 'CPIが予想より高いと、どの業種が売られやすい?', 'VCPと普通の保ち合いはどう見分ける?', '決算をまたぐか迷った時の判断基準は?', '損切りが続く時、何を見直せばいい?', '円高の日に日本株で強くなりやすい業種は?'];

  function viewSearch(q) {
    var h = '<div class="page-head"><h1>検索</h1><p class="lead">用語・トピック・因果マップ・レッスン・チャート・トレーダー研究をまとめて探します。文章で聞きたい時は「質問」を使ってください。</p></div>';
    if (!q) return h + '<section><h2>よく調べられる言葉</h2><div class="chips">' + SUGGEST.map(function (s) { return '<button type="button" class="chip" data-q="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div></section>';
    var r = search(q);
    h += '<section class="ask-cta"><p>「' + esc(q) + '」について、教材をもとに説明してほしい時は</p><button type="button" class="btn" data-ask="' + esc(q) + '">質問する</button></section>';
    if (!r.hits.length) return h + '<section><p class="empty">「' + esc(q) + '」に一致する内容は見つかりませんでした。短い単語や別の言い方(例: 物価→CPI)で試すか、質問してください。</p></section>';
    h += '<p class="count">「' + esc(q) + '」 ' + r.hits.length + '件</p>';
    var top = r.hits.filter(function (x) { return x.d.type === 'term' && x.s >= 60; })[0];
    if (top) {
      var g = top.d.term;
      h += '<section class="hero-term"><p class="eyebrow">' + esc(g.cat) + 'の用語</p><h2 class="plain-h">' + esc(g.name) + '</h2>' + (g.aka.length ? '<p class="aka">' + esc(g.aka.slice(0, 5).join(' / ')) + '</p>' : '') + '<p>' + esc(g.def) + '</p>' + relChips(g) + '</section>';
    }
    TYPE_ORDER.forEach(function (type) {
      var list = r.hits.filter(function (x) { return x.d.type === type && x !== top; });
      if (!list.length) return;
      var max = type === 'term' ? 8 : 6;
      h += '<section class="results"><h2>' + TYPE_LABEL[type] + ' <span class="n">' + list.length + '</span></h2><ul>' +
        list.slice(0, max).map(function (x) {
          var d = x.d;
          if (type === 'term') return '<li><button type="button" class="res" data-term="' + esc(d.title) + '"><span class="res-t">' + highlight(d.title, r.vars) + '</span><span class="res-s">' + highlight(d.text, r.vars) + '</span></button></li>';
          var sub = type === 'lesson' ? d.lesson.area.name + ' / ' + d.lesson.home.name + ' ・ ' + d.lesson.level : type === 'topic' ? areaById[d.topic.area].name + ' ・ ' + d.topic.items.length + 'レッスン' : type === 'chart' ? d.chart.cat : type === 'trader' ? d.trader.style : d.macro.group;
          return '<li><a class="res" href="' + d.href + '"><span class="res-k">' + esc(sub) + '</span><span class="res-t">' + highlight(d.title, r.vars) + '</span><span class="res-s">' + snippet(d, r.vars) + '</span></a></li>';
        }).join('') + '</ul>' + (list.length > max ? '<p class="more">ほか ' + (list.length - max) + '件</p>' : '') + '</section>';
    });
    return h;
  }
  function relChips(g) {
    var rel = g.rel.filter(function (n) { return termByName[n]; });
    return rel.length ? '<div class="chips"><span class="chips-label">関連</span>' + rel.map(function (n) { return '<button type="button" class="chip" data-q="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div>' : '';
  }
  function openTerm(name) {
    var g = termByName[name];
    if (!g) return;
    var uses = lessons.filter(function (l) { return l.body.indexOf(name) >= 0; }).slice(0, 5);
    $('#sheet-body').innerHTML = '<p class="eyebrow">' + esc(g.cat) + '</p><h2 id="sheet-title">' + esc(g.name) + '</h2>' +
      (g.aka.length ? '<p class="aka">' + esc(g.aka.slice(0, 5).join(' / ')) + '</p>' : '') + '<p>' + esc(g.def) + '</p>' + relChips(g) +
      (uses.length ? '<p class="sheet-sub">この言葉が出てくるレッスン</p><ul class="plain">' + uses.map(function (l) { return '<li><a href="#lesson-' + l.id + '">' + esc(l.t) + '</a></li>'; }).join('') + '</ul>' : '') +
      '<div class="actions"><button type="button" class="btn ghost" data-q="' + esc(g.name) + '">関連する内容をすべて見る</button><button type="button" class="btn ghost" data-ask="' + esc(g.name + 'について、実際の売買でどう使うかも含めて詳しく教えて') + '">もっと詳しく質問する</button></div>';
    $('#sheet').hidden = false;
    $('#sheet-close').focus();
  }
  function openMenu() {
    $('#sheet-body').innerHTML = '<h2 id="sheet-title">メニュー</h2><nav class="menu">' + navHTML(curName) + '</nav>';
    $('#sheet').hidden = false; $('#sheet-close').focus();
  }
  function closeSheet() { $('#sheet').hidden = true; }

  /* ================= 復習(間隔反復) ================= */
  var GAPS = [0, 1, 3, 7, 16, 35];
  function grade(qid, ok) {
    var c = state.srs[qid] || { box: 0 };
    c.box = ok ? Math.min(5, c.box + 1) : 0;
    c.due = Date.now() + (ok ? GAPS[c.box] * DAY : 10 * 60000);
    c.seen = (c.seen || 0) + 1;
    state.srs[qid] = c; save();
  }
  function dueList() { var now = Date.now(); return Object.keys(state.srs).filter(function (id) { return qById[id] && state.srs[id].due <= now; }); }
  function quizHTML(q, idx, total) {
    var opts = shuffle(q.a.map(function (t, i) { return { t: t, ok: i === 0 }; }));
    return '<div class="q" data-qid="' + (q.id || '') + '"><p class="q-n">' + (total ? '問' + (idx + 1) + ' / ' + total : '確認問題') + '</p><p class="q-t">' + esc(q.q) + '</p><div class="q-opts">' +
      opts.map(function (o, i) { return '<button type="button" class="opt" data-ok="' + (o.ok ? 1 : 0) + '"><span class="opt-k">' + 'ABCD'.charAt(i) + '</span>' + esc(o.t) + '</button>'; }).join('') +
      '</div><div class="q-exp" hidden><p><strong class="q-res"></strong> ' + esc(q.e) + '</p></div></div>';
  }
  function answer(btn) {
    var box = btn.closest('.q');
    if (box.dataset.done) return;
    box.dataset.done = 1;
    var ok = btn.dataset.ok === '1';
    $$('.opt', box).forEach(function (b) { b.disabled = true; if (b.dataset.ok === '1') b.classList.add('right'); });
    if (!ok) btn.classList.add('wrong');
    box.querySelector('.q-exp').hidden = false;
    var res = box.querySelector('.q-res'); res.textContent = ok ? '正解。' : '不正解。'; res.className = 'q-res ' + (ok ? 'up' : 'down');
    if (box.dataset.qid) grade(box.dataset.qid, ok);
    box.dispatchEvent(new CustomEvent('answered', { bubbles: true, detail: { ok: ok } }));
  }

  /* ================= 実データ ================= */
  var MK = null, mkReady = false;
  /* 公的統計(FRED)の公表の遅れを、深掘り分析と同じ終値(Yahoo)で補う。画面ごとに日付が食い違わないように(2026-11-28)。
     補った点は series.patched に記録し、指標とチャートに注記を出す */
  var PATCH = [['SP500', 'spx', 'us'], ['NIKKEI225', '^N225', 'jp'], ['DGS10', '^TNX', 'us'], ['VIXCLS', '^VIX', 'us'], ['DEXJPUS', 'JPY=X', 'us'], ['DCOILWTICO', 'CL=F', 'us']];
  function prevWeekday(d) { var t = new Date(d + 'T00:00:00Z'); do { t.setUTCDate(t.getUTCDate() - 1); } while (t.getUTCDay() === 0 || t.getUTCDay() === 6); return t.toISOString().slice(0, 10); }
  function patchMK() {
    if (!MK || !MK.series || !AN || !AN.features || !AN.asof || MK._patched === AN.updated) return;
    MK._patched = AN.updated;
    PATCH.forEach(function (x) {
      var s = MK.series[x[0]], d = AN.asof[x[2]]; if (!s || !s.rows || !s.rows.length || !d) return;
      var last, prev;
      if (x[1] === 'spx') { var lv = AN.strategy && AN.strategy.us && AN.strategy.us.levels; if (!lv) return; last = lv.close; prev = lv.prev; }
      else { var f = AN.features[x[1]]; if (!f || f.stale) return; last = f.last; prev = f.prev; }
      if (last == null) return;
      var end = s.rows[s.rows.length - 1][0]; if (end >= d) return;
      var pd = prevWeekday(d), add = [];
      if (prev != null && pd > end) add.push([pd, prev]);
      add.push([d, last]);
      s.rows = s.rows.concat(add);
      s.patched = { from: end, to: d, n: add.length };
    });
  }
  K.mkt.load().then(function (d) { MK = d; mkReady = true; patchMK(); renderStrip(); if (curName === 'home' || curName === 'market' || curName === 'drill' || curName === 'outlook') route(); });
  var AN = null, anReady = false;
  K.mkt.loadAnalysis().then(function (d) { AN = d; anReady = true; patchMK(); renderStrip(); if (['why', 'data', 'plan', 'outlook', 'home', 'track', 'market', 'news'].indexOf(curName) >= 0) route(); });
  /* 開いたままのページにも毎日のデータ更新を取り込む: 5分ごとと、画面に戻った時に読み直し、
     更新時刻(updated)が変わっていれば電光掲示板と今の画面を描き直す */
  var DATA_PAGES = { home: 1, market: 1, why: 1, data: 1, plan: 1, outlook: 1, track: 1, news: 1 };
  /* ニュース(EconoBot の出力。learn/data/news.json。DESIGN_MERGE.md) */
  var NEWS = null, newsReady = false;
  function loadNews(force) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch('data/news.json' + (force ? '?t=' + Date.now() : '?t=' + Math.floor(Date.now() / 600000))).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) { var ch = d && (!NEWS || d.updated !== NEWS.updated); if (d) NEWS = d; newsReady = true; if (ch && (curName === 'news' || curName === 'home' || curName === 'outlook')) { var y = window.scrollY; route(); window.scrollTo(0, y); } return d; });
  }
  loadNews();
  /* いまの相場(market_now.py → ブランチ market-now。1日5回)。値動き・偏り・報道の突き合わせ */
  var NOW = null, NOW_MAX_H = 9;
  function loadNow() {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    var h = (typeof location !== 'undefined' && location.hostname) || '', m = h.match(/^([^.]+)\.github\.io$/), repo = (location.pathname || '').split('/')[1];
    return fetch((m && repo ? 'https://raw.githubusercontent.com/' + m[1] + '/' + repo + '/market-now/' : 'now-local/') + 'now.json?t=' + Math.floor(Date.now() / 300000))
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) { var ch = d && d.verdict && (!NOW || d.at !== NOW.at); if (ch) NOW = d; if (ch && curName === 'home') { var y = window.scrollY; route(); window.scrollTo(0, y); } return NOW; });
  }
  loadNow();
  function refreshData() {
    if (document.hidden) return;
    loadNow();
    loadNews(true);
    loadHealth();
    Promise.all([K.mkt.load(true), K.mkt.loadAnalysis(true), K.mkt.loadTrack(true)]).then(function (r) {
      var m = r[0], a = r[1], changed = false;
      if (r[2] && (!TRK || JSON.stringify(r[2].summary) !== JSON.stringify(TRK.summary) || r[2].items.length !== TRK.items.length)) { TRK = r[2]; trkReady = true; changed = true; }
      if (m && (!MK || m.updated !== MK.updated)) { MK = m; mkReady = true; changed = true; }
      if (a && (!AN || a.updated !== AN.updated)) { AN = a; anReady = true; changed = true; }
      if (!changed) return;
      patchMK();
      renderStrip();
      var ae = document.activeElement, busy = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);   // 入力中は描き直さない
      if (DATA_PAGES[curName] && !busy) { var y = window.scrollY; route(); window.scrollTo(0, y); }
    });
  }
  if (typeof setInterval === 'function') setInterval(refreshData, 5 * 60 * 1000);
  if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof location !== 'undefined' && /^https:$|^http:$/.test(location.protocol) && /github\.io$|^localhost$/.test(location.hostname)) {
    var hadSW = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.register('sw.js').then(function (r) { if (r && r.update) r.update(); }).catch(function () {});
    // 新しい版のサービスワーカーに切り替わったら、1回だけ読み直して新しい画面を出す(2026-11-29)
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadSW && !reloaded) { reloaded = true; location.reload(); } });
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () { if (!document.hidden) { refreshData(); pushCheck(); } });
  var TRK = null, trkReady = false;
  K.mkt.loadTrack().then(function (d) { TRK = d; trkReady = true; if (curName === 'track') route(); });
  var HEALTH = null;
  function loadHealth() {   // market.js が古い版(loadHealth が無い)でも、アプリ全体を止めない
    if (!K.mkt.loadHealth) return;
    K.mkt.loadHealth().then(function (d) {
      var ch = (d && d.checked) !== (HEALTH && HEALTH.checked);
      HEALTH = d;
      if (ch && curName === 'track') route();
    }).catch(function () {});
  }
  loadHealth();
  /* 2026-12-10: データの点検で異常・注意がある時だけ、記録の画面の先頭に出す(処理は成功しても中身が欠けている時に気づけるように) */
  function healthHTML() {
    if (!HEALTH || HEALTH.status === '正常') return '';
    var xs = HEALTH.items.filter(function (x) { return x.level !== '正常'; });
    return '<section class="notice"><h2>' + ico('shield') + 'データの点検: ' + esc(HEALTH.status) + '<span class="h-r sub">' + esc((HEALTH.checked || '').replace('T', ' ').slice(5, 16)) + '</span></h2><ul>' +
      xs.map(function (x) { return '<li><b>' + esc(x.area) + '</b>(' + esc(x.level) + '): ' + esc(x.text) + '</li>'; }).join('') + '</ul></section>';
  }
  function mkStats(id) { var s = MK && MK.series[id]; return s ? K.mkt.stats(s.rows, s.kind) : null; }
  function fmtLevel(st, kind) { if (!st) return '—'; if (st.kind === 'gauge') return st.last.toFixed(2); if (st.rate) return st.last.toFixed(2) + '%'; return st.last >= 1000 ? st.last.toLocaleString('en-US', { maximumFractionDigits: 0 }) : st.last.toFixed(2); }
  function fmtChg(st, k) { if (!st || st[k] == null) return '—'; if (st.kind === 'gauge') return sgn(st[k], 2); return st.rate ? sgn(st[k] * 100, 0, 'bp') : sgn(st[k], 2, '%'); }
  /* 上部の数値の帯: その日の取得データ(終値と前日比)。主要な6つを常に出し、残りは「すべて表示」で開く */
  var stripKey = '', stripOpen = false;
  function stripLevel(v, unit) { return v == null ? '' : unit === 'bp' ? v.toFixed(2) + '%' : v >= 1000 ? v.toLocaleString('en-US', { minimumFractionDigits: v >= 10000 ? 0 : 2, maximumFractionDigits: v >= 10000 ? 0 : 2 }) : v.toFixed(2); }
  /* 1つの銘柄: 名前・終値・前日比(値幅と率)。値幅は前日の実際の終値との差 */
  function stripItem(name, level, chg, unit, stale, raw) {
    var c = chg == null ? '' : chg > 0 ? 'up' : chg < 0 ? 'down' : '', ch = '';
    if (stale) ch = 'データ遅れ';
    else if (chg != null && unit === 'bp') ch = (chg > 0 ? '+' : chg < 0 ? '−' : '±') + Math.abs(Math.round(chg)) + 'bp';
    else if (chg != null) {
      var diff = raw != null ? raw - raw / (1 + chg / 100) : null, sg = chg > 0 ? '+' : chg < 0 ? '−' : '±';
      ch = (diff != null ? sg + stripLevel(Math.abs(diff)) + ' ' : '') + '(' + sg + Math.abs(chg).toFixed(2) + '%)';
    }
    return '<div class="ms-i"><span class="ms-n">' + esc(name) + '</span><span class="ms-v">' + (level || '—') + '</span><span class="ms-c ' + c + '">' + (ch || '—') + '</span></div>';
  }
  function stripData() {
    var r = MK && K.mkt.regime(MK);
    if (AN && AN.features && AN.asof && (!r || AN.asof.us >= r.date)) {   // 深掘り分析の方が新しい時は、そちらの値(ほかの画面と同じ日付)
      var F = AN.features, S = AN.strategy || {}, d = AN.asof.us, main = [], more = [];
      var mkSame = function (id) { var st = mkStats(id); return st && st.date === d ? st : null; };   // 公的統計がその日まで出ていれば使う
      var feat = function (k, label) {
        var f = F[k]; if (!f) return '';
        var pc = f.unit !== 'bp' && f.prev ? (f.last / f.prev - 1) * 100 : f.c1;   // 前日の実際の終値があれば、それとの差
        return stripItem(label || f.name.replace('(恐怖指数)', ''), k === '1306.T' ? '' : stripLevel(f.last, f.unit), pc, f.unit, f.stale, k === '1306.T' ? null : f.last);
      };
      var sl = S.us && S.us.levels, spx = sl ? sl.close : null, spc = sl && sl.prev ? (sl.close / sl.prev - 1) * 100 : F.SPY && F.SPY.c1;   // 指数そのものの前日の終値から
      if (F.SPY || spx) main.push(stripItem('S&P 500', stripLevel(spx), spc, '%', F.SPY && F.SPY.stale, spx));
      var nq = mkSame('NASDAQCOM'), dj = mkSame('DJIA');
      if (nq) main.push(stripItem('ナスダック', stripLevel(nq.last), nq.d1, '%', false, nq.last));
      main.push(feat('^N225'), feat('^TNX', '米10年債'), feat('JPY=X'), feat('^VIX'));
      if (dj) more.push(stripItem('ダウ平均', stripLevel(dj.last), dj.d1, '%', false, dj.last));
      ['1306.T', '^IRX', 'DX-Y.NYB', 'CL=F', 'GC=F', 'HG=F', 'BTC-USD', '^STOXX50E', '^GDAXI', '^HSI', '000001.SS', '^KS11'].forEach(function (k) { more.push(feat(k, k === '^IRX' ? '米3か月債' : '')); });
      return { head: mdDate(d) + ' 米国' + (AN.asof.jp ? ' ・ ' + mdDate(AN.asof.jp) + ' 日本' : '') + ' の終値', upd: (AN.updated || '').slice(5, 16).replace('-', '/').replace('T', ' '),
        main: main.filter(Boolean), more: more.filter(Boolean) };
    }
    if (!MK) return null;
    var xs = ['SP500', 'NASDAQCOM', 'NIKKEI225', 'DGS10', 'DEXJPUS', 'VIXCLS', 'DJIA', 'DCOILWTICO'].map(function (id) {
      var st = mkStats(id); if (!st) return '';
      return stripItem(MK.series[id].name + ' ' + mdDate(st.date), fmtLevel(st), st.rate ? st.d1 * 100 : st.d1, st.rate ? 'bp' : '%', false, st.rate ? null : st.last);
    }).filter(Boolean);
    return { head: '公的統計(FRED)の最新値', upd: (MK.updated || '').slice(5, 16).replace('-', '/').replace('T', ' '), main: xs.slice(0, 6), more: xs.slice(6) };
  }
  function renderStrip() {
    var el = $('#mstrip'); if (!el) return;
    var d = stripData();
    if (!d || !d.main.length) { el.hidden = true; return; }
    var key = JSON.stringify(d) + stripOpen;
    if (key === stripKey) return;
    stripKey = key;
    el.innerHTML = '<div class="ms-grid">' + d.main.join('') + d.more.join('') + '</div><div class="ms-head"><span>' + esc(d.head) + '</span><span class="ms-upd">更新 ' + esc(d.upd) + '</span></div>';
    el.hidden = false;
  }

  /* ================= AIへの質問 ================= */
  var samplePromise = null, sampleOK = null;
  function getSample() {
    if (!samplePromise) {
      samplePromise = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('sample').catch(function () { return null; }) : Promise.resolve(null);
      samplePromise.then(function (s) { sampleOK = !!s; if (curName === 'ask' || curName === 'home') { var b = $('#ask-mode'); if (b) b.textContent = sampleOK ? 'AIが教材をもとに回答' : '教材から関連する解説を表示'; } });
    }
    return samplePromise;
  }
  getSample();
  var chat = [], asking = null;
  var PREAMBLE = 'あなたは日本株・米国株の両方で長年の実績があるベテラントレーダー兼講師です。学習アプリ「stocks」の利用者の質問に、日本語で答えます。\n' +
    '利用者はある程度の基礎知識がある個人投資家で、副業として高い成績を目指しています。\n' +
    'ルール:\n1. 下の「アプリの教材」の内容を優先して使う。教材にない一般的な知識を使う時は、そう分かるように書く。\n' +
    '2. 不確かな数値や事実は断定しない。現在の市場の数値は「今日の相場データ」にあるものだけを使い、それ以外の最新の値やニュースを推測で書かない。データが無いことは「データが無い」と書く。\n' +
    '3. 特定の銘柄の売買を勧めない。判断の手順、確認すること、具体例(仮の数字と明記)で教える。\n' +
    '4. 構成は「## 結論」「## 理由」「## 具体例」「## 次に確認すること」を基本に、必要なら表(| 区切り)を使う。箇条書きは「- 」で書く。\n' +
    '5. 最後に「## 関連レッスン」として、下の教材リストにあるレッスン名だけを最大3つ挙げる。\n';
  function buildContext(q) {
    var r = search(keywords(q).join(' '));
    var picked = r.hits.filter(function (x) { return x.d.type !== 'topic'; }).slice(0, 6);
    var ctx = picked.map(function (x) {
      var d = x.d, name = (TYPE_LABEL[d.type] || '') + '「' + d.title + '」';
      var body = d.type === 'lesson' ? d.lesson.sum + ' ' + snippetPlain(d, r.vars, 900) : d.text.slice(0, 600);
      return '### ' + name + '\n' + body;
    }).join('\n\n');
    var mk = MK ? '\n\n# 今日の相場データ(公的統計FREDから自動取得)\n' + K.mkt.context(MK) : '\n\n# 今日の相場データ\nこのアプリには今日の相場データがまだ読み込まれていない。';
    return { text: '# アプリの教材(関連する部分の抜粋)\n' + (ctx || '(該当なし)') + mk + nowContext(q), hits: picked };
  }
  function snippetPlain(d, vars, len) {
    var pos = -1; vars.forEach(function (v) { var p = d.nx.indexOf(v); if (p >= 0 && (pos < 0 || p < pos)) pos = p; });
    var start = Math.max(0, pos - 150); return d.text.slice(start, start + len);
  }
  function sendAsk(q) {
    q = String(q || '').trim();
    if (!q || asking) return;
    var ctx = buildContext(q);
    chat.push({ role: 'user', content: q });
    var msg = { role: 'assistant', content: '', related: ctx.hits, pending: true };
    chat.push(msg);
    if (curName !== 'ask') { location.hash = '#ask'; } else renderChat();
    getSample().then(function (sample) {
      if (!sample) { msg.pending = false; msg.fallback = true; renderChat(); return; }
      var hist = chat.slice(0, -1).filter(function (m) { return !m.fallback && !m.error; }).map(function (m) { return { role: m.role, content: m.content }; });
      hist[hist.length - 1] = { role: 'user', content: PREAMBLE + '\n' + ctx.text + '\n\n# 質問\n' + q };
      if (hist[0].role !== 'user') hist.shift();
      hist = hist.reduce(function (acc, m) { var l = acc[acc.length - 1]; if (l && l.role === m.role) l.content += '\n\n' + m.content; else acc.push({ role: m.role, content: m.content }); return acc; }, []);
      asking = new AbortController();
      sample(hist, { modelTier: 'default', cache: false, signal: asking.signal, onText: function (e) { msg.content = e.text; msg.pending = false; paintLast(); } })
        .then(function (res) { msg.content = res.text; msg.truncated = res.truncated; })
        .catch(function (err) { msg.error = err && err.code === 'rate_limited' ? '質問が続いたため、少し時間を置いてからもう一度送ってください。' : err && err.code === 'not_granted' ? 'AIへの質問が許可されていません。教材から関連する解説を表示します。' : 'AIからの回答を受け取れませんでした。'; if (err && err.code === 'not_granted') { sampleOK = false; msg.fallback = true; } if (err && err.text) msg.content = err.text; })
        .then(function () { msg.pending = false; asking = null; renderChat(); });
    });
  }
  function fallbackAnswer(m) {
    var q = chat[chat.indexOf(m) - 1].content, r = search(keywords(q).join(' '));
    var mv = isMoveQ(q), nw = mv ? nowHTML(q) : '';
    if (nw) return '<p class="sub">' + esc(NOW.at.slice(5).replace('-', '/').replace('T', ' ')) + ' 時点の値動きと報道を突き合わせた結果です(1日5回更新)。</p>' + nw + '<p><a href="#why">前回の取引の原因を詳しく見る ›</a></p>';
    var term = r.hits.filter(function (x) { return x.d.type === 'term'; })[0];
    var les = r.hits.filter(function (x) { return x.d.type === 'lesson'; }).slice(0, 3);
    var h = '<p class="sub">AIへの質問は、このページをclaude.aiで開いた時に使えます。ここでは教材から関連する解説を表示します。</p>';
    if (mv) h += '<p class="warn">いまの値動きのデータが古いか、読み込めていないため、値動きの理由は答えられません。<a href="#why">前回の取引の原因 ›</a></p>';
    if (term) h += '<h4>' + esc(term.d.title) + '</h4><p>' + esc(term.d.text) + '</p>';
    les.forEach(function (x) { h += '<h4><a href="' + x.d.href + '">' + esc(x.d.title) + '</a></h4><p>' + snippet(x.d, r.vars, 220) + '</p>'; });
    if (!term && !les.length) h += '<p>教材に一致する内容が見つかりませんでした。短い言葉(例: 「逆イールド」)で検索してみてください。</p>';
    return h;
  }
  function msgHTML(m, i) {
    if (m.role === 'user') return '<div class="msg msg-u"><span class="msg-who">YOU</span><div class="msg-b">' + esc(m.content) + '</div></div>';
    var body = m.pending ? '<p class="typing">考えています…</p>' : m.fallback ? fallbackAnswer(m) : '<div class="prose">' + md(m.content) + '</div>' + (m.truncated ? '<p class="sub">回答が長いため途中で終わっています。「続けて」と送ると続きを聞けます。</p>' : '');
    if (m.error) body += '<p class="warn"><span class="warn-label">エラー</span>' + esc(m.error) + '</p>';
    var rel = (m.related || []).filter(function (x) { return x.d.href; }).slice(0, 4);
    return '<div class="msg msg-a" data-i="' + i + '"><span class="msg-who">DOJO</span><div class="msg-b">' + body +
      (rel.length && !m.pending ? '<div class="msg-rel"><span class="chips-label">教材</span>' + rel.map(function (x) { return '<a class="chip" href="' + x.d.href + '">' + esc(x.d.title) + '</a>'; }).join('') + '</div>' : '') + '</div></div>';
  }
  function paintLast() {
    var box = $('#chat'); if (!box) return;
    var i = chat.length - 1, el = box.querySelector('.msg-a[data-i="' + i + '"] .msg-b');
    if (el) el.innerHTML = '<div class="prose">' + md(chat[i].content) + '</div>';
    var stop = $('#ask-stop'); if (stop) stop.hidden = !asking;
  }
  function renderChat() {
    var box = $('#chat'); if (!box) return;
    box.innerHTML = chat.length ? chat.map(msgHTML).join('') : '<div class="chat-empty"><p>相場・企業分析・チャート・リスク管理など、知りたいことを文章で質問してください。教材の該当部分' + (MK ? 'と今日の相場データ' : '') + 'をもとに答えます。</p><div class="chips">' + ASK_SUGGEST.map(function (s) { return '<button type="button" class="chip" data-ask="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div></div>';
    var last = box.lastElementChild; if (last && chat.length) last.scrollIntoView({ block: 'nearest' });
    var stop = $('#ask-stop'); if (stop) stop.hidden = !asking;
  }
  function viewAsk() {
    return '<div class="page-head"><h1>質問する</h1><p class="lead">分からないことをそのまま聞いてください。アプリの教材' + (MK ? 'と今日の相場データ' : '') + 'を参照して答えます。</p><p class="mode"><span class="dot"></span><span id="ask-mode">' + (sampleOK === false ? '教材から関連する解説を表示' : sampleOK ? 'AIが教材をもとに回答' : '確認中…') + '</span></p></div>' +
      '<section class="chat-panel"><div id="chat" class="chat"></div><form id="ask-form" class="ask-form"><textarea id="ask-in" rows="2" placeholder="例: 決算で窓を開けた株を翌日に買う時、何を確認すればいい?" aria-label="質問"></textarea><div class="ask-actions"><button type="button" class="btn ghost" id="ask-stop" hidden>止める</button><button type="button" class="btn ghost" id="ask-clear">会話をリセット</button><button type="submit" class="btn">送信</button></div></form></section>' +
      '<p class="disclaimer">回答は学習の参考です。AIの回答には誤りが含まれることがあります。売買の判断は、ご自身で確認してから行ってください。</p>';
  }

  /* ================= 画面: ホーム ================= */
  function nextLesson() {
    var last = state.last && lessonById[state.last], pool = last ? last.home.items : [];
    for (var i = 0; i < pool.length; i++) if (!state.done[pool[i].id]) return pool[i];
    for (var j = 0; j < lessons.length; j++) if (!state.done[lessons[j].id]) return lessons[j];
    return null;
  }
  function marketMini() {
    if (!mkReady) return '<p class="sub">読み込み中…</p>';
    if (!MK) return '<p>今日の相場データはまだありません。毎朝、既存のニュースBotが公的統計(FRED)から指数・金利・為替・VIXなどを取得して、この画面に表示します(GitHub Pagesで公開した版で有効になります)。</p><p><a href="#lesson-daily-read">値動きを読み解く手順を先に学ぶ →</a></p>';
    var r = K.mkt.regime(MK), rows = ['SP500', 'NASDAQCOM', 'NIKKEI225', 'DGS10', 'DEXJPUS', 'VIXCLS'].filter(function (id) { return MK.series[id]; });
    return (r ? '<p class="regime-t">' + esc(r.title) + '<span class="sub"> ・ ' + esc(r.date) + '</span></p><p class="sub">' + esc(r.text) + '</p>' : '') +
      '<div class="table-wrap"><table class="num"><tbody>' + rows.map(function (id) { var st = mkStats(id); return '<tr><td>' + esc(MK.series[id].name) + '</td><td>' + fmtLevel(st) + '</td><td class="' + cls(st.d1) + '">' + fmtChg(st, 'd1') + '</td><td class="' + cls(st.d21) + '">' + fmtChg(st, 'd21') + '</td></tr>'; }).join('') + '</tbody></table></div><p><a href="#market">今日の相場を詳しく見る →</a></p>';
  }
  function skillHTML() {
    return '<div class="skill">' + K.areas.map(function (a) {
      var d = doneRateOf(areaLessons(a.id)), m = mastery(a.id);
      return '<a class="skill-row" href="#library-' + a.id + '"><span class="skill-n">' + aico(a.id) + esc(a.name) + '</span><span class="skill-v">読了 ' + d + '% ・ 定着 ' + m + '%</span><span class="meter"><i style="width:' + d + '%"></i><i style="width:' + m + '%"></i></span></a>';
    }).join('') + '</div><p class="legend"><span><i></i>読了</span><span><i class="on"></i>定着(復習で正解を重ねた割合)</span></p>';
  }
  function lessonChart(l) { var m = /\{chart:([\w-]+)\}/.exec(l.body); return m ? chartById[m[1]] : null; }
  /* 領域ごとの棚: 見出しの行と、横に流れる小さなタイル */
  function shelf(a) {
    var ls = areaLessons(a.id), d = ls.filter(function (l) { return state.done[l.id]; }).length, tiles = '', pics = 0;
    var order = ls.filter(function (l) { return !state.done[l.id]; }).concat(ls.filter(function (l) { return state.done[l.id]; }));
    order.slice(0, 12).forEach(function (l) {
      var c = lessonChart(l);
      if (c && pics < 3) { pics++; tiles += '<a class="mini pic" href="#lesson-' + l.id + '" aria-label="' + esc(l.t) + '" data-spark="' + c.id + '"></a>'; }
      tiles += '<a class="mini' + (state.done[l.id] ? ' done' : '') + '" href="#lesson-' + l.id + '"><span>' + esc(l.t) + '</span></a>';
    });
    var next = order.filter(function (l) { return !state.done[l.id]; })[0];
    if (next) tiles += '<a class="mini todo" href="#lesson-' + next.id + '"><span><i class="ring"></i>次は「' + esc(next.t) + '」</span></a>';
    return '<section class="shelf"><a class="shelf-head" href="#library-' + a.id + '">' + aico(a.id) + '<strong>' + esc(a.name) + '</strong><span class="shelf-n">' + d + ' / ' + ls.length + '<i>›</i></span></a><div class="shelf-row">' + tiles + '</div></section>';
  }
  /* ホーム = 今日の市場。学ぶ画面は、わからない時に開く場所 */
  /* ================= ホーム: ニュースアプリ型の紙面(DESIGN_NEWS.md) ================= */
  function agoText(updated) {
    var t = Date.parse((updated || '').length <= 16 ? updated + ':00+09:00' : updated);
    if (!t || isNaN(t)) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    return m < 60 ? m + '分前' : m < 60 * 24 ? Math.round(m / 60) + '時間前' : mdDate(updated.slice(0, 10));
  }
  function nfMeta(ago, cat) { return '<p class="nf-meta">' + (ago ? '<span>' + esc(ago) + '</span><i></i>' : '') + '<span>' + esc(cat) + '</span></p>'; }
  function nfItem(href, thumb, title, ago, cat) {
    return '<li><a href="#' + href + '">' + thumb + '<div class="nf-b"><h3 class="nf-h">' + esc(title) + '</h3>' + nfMeta(ago, cat) + '</div></a></li>';
  }
  function pctS(v) { return v == null ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%'; }
  /* 上のタブ(話題)。下のボタン(画面)とは別の切り口 */
  var TOPICS = [['', 'すべて'], ['us', '米国'], ['jp', '日本'], ['sector', '業種'], ['flow', '需給'], ['rate', '金利・為替'], ['cal', '予定']];
  function newsFeed(an, topic) {
    var c = an.ai && an.ai.chief, ago = agoText(an.updated), F = an.features || {}, S = an.strategy || {}, h = '';
    topic = TOPICS.some(function (t) { return t[0] === topic; }) ? topic : '';
    var rc = c && c.root_cause && c.root_cause.summary;
    // トップ記事(「すべて」の時): S&P 500 の推移を写真の代わりに、見出しと要約(根本の原因の最初の2文)
    if (topic) return topicFeed(an, topic, ago);
    var eve = eveningNow();
    var sum = eve && c.jp && c.jp.summary ? c.jp.summary.split('。').filter(Boolean).slice(0, 2).join('。') + '。' :
      rc ? rc.split('。').filter(Boolean).slice(0, 2).join('。') + '。' : (c && c.us ? firstS(c.us.summary) : '');
    h += '<article class="nf-top"><a href="#why">' + (MK ? '<div class="nf-hero chart" id="hero-chart" aria-label="S&amp;P 500 の半年の推移"></div>' : '') +
      '<h1 class="nf-h1">' + esc(c ? c.headline : '今日の市場') + '</h1>' + (sum ? '<p class="nf-sum">' + esc(sum) + '</p>' : '') + '</a>' + nfMeta(ago, eve ? 'AIの分析(夕方・日本)' : 'AIの分析') + '</article>';
    if (NEWS && NEWS.lead) h += '<section class="brief"><h2>' + ico('doc') + 'トップニュース<a class="h-r" href="#news">ニュース ›</a></h2><p class="why-head">' + esc(NEWS.lead.title) + '</p>' + srcLinks([NEWS.lead]) + '</section>';
    // 要点: 何が起きたか(数字)・どうするか(規則)
    h += '<section class="nf-facts">' + ['us', 'jp'].map(function (m) { return '<p class="what-l">' + dayPill(m, c) + ' <b>' + MKT_NAME[m] + '</b>' + moveNums(m) + '</p>'; }).join('') + '</section>';
    h += pushLine();
    h += nowCard() + gistHTML(an, c) + offhoursHTML();
    h += '<section class="nf-more"><ul class="nf-list">' + feedItems(an, ago).filter(function (x) { return x.main; }).map(function (x) { return x.html; }).join('') + '</ul></section>';
    return h;
  }
  /* 今日の結論(2026-12-22): 理由・今日の向き・5日の予想・どうするか・次の予定を1枚に。前は同じ「待機」が2回並び、
     予想の「上昇」と規則の「待機」のどちらに従うのか、予想がどのくらい当たっているのかが、ホームでは分からなかった */
  /* いまの相場。古い時(9時間より前)は出さない */
  function nowFresh() { return !!(NOW && NOW.verdict && Date.now() - new Date(NOW.at + ':00+09:00').getTime() < NOW_MAX_H * 3600000); }
  function nowT(t) { var d = new Date(t * 1000 + 9 * 3600000).toISOString(); return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) + ' ' + d.slice(11, 16); }
  function nowV(v) { return v == null ? '—' : '<b class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</b>'; }
  function nowTopic(q) {
    var ts = (NOW && NOW.topics) || [];
    for (var i = 0; i < ts.length; i++) { try { if (new RegExp(ts[i].re, 'i').test(q)) return ts[i]; } catch (e) { /* 次の話題へ */ } }
    return null;
  }
  /* 「なぜ下がっているのか」のような、いまの値動きの質問か */
  function isMoveQ(q) { return /なぜ|理由|原因|どうして|何が|いま|今(?!後)|夜間|本日/.test(q) && /下落|下が|下げ|急落|安い|安く|売られ|上昇|上が|上げ|急騰|急伸|高い|高く|買われ|動い|動き|暴落|反落|反発|続落|続伸/.test(q); }
  function nowCauses(tid, full) {
    var cs = (NOW.causes && NOW.causes[tid]) || [];
    if (!cs.length) return '<p class="sub">信頼できる媒体で、結び付く材料はまだ見つかっていません。</p>';
    return cs.slice(0, full ? 4 : 2).map(function (c) {
      var arts = (c.articles || []).slice(0, full ? 4 : 2);
      return '<p><span class="pill ' + (c.level === '理由' ? 'warn' : 'flat') + '">' + esc(c.level) + '</span> <b>' + esc(c.name) + '</b> <span class="sub">' +
        (c.linked ? c.linked_outlets + '社が値動きと結び付けて報道' : c.outlets + '社が報道(値動きとの結び付けは無し)') + '</span></p><ul class="now-a">' + arts.map(function (a) {
          return '<li><a href="' + esc(/^https:/.test(a.url) ? a.url : '#') + '" target="_blank" rel="noopener">' + esc(a.title) + '</a> <span class="sub">' + esc(a.source) + ' ' + nowT(a.t) + '</span></li>'; }).join('') + '</ul>';
    }).join('');
  }
  function nowHTML(q) {
    if (!nowFresh()) return '';
    var tp = (q && nowTopic(q)) || null, tid = tp ? tp.id : NOW.topic, us = NOW.us_open, t = NOW.timing;
    var ix = (NOW.index || []).filter(function (i) { return ['NQ=F', 'ES=F', 'NIY=F'].concat(tid === 'rates' ? ['^TNX'] : tid === 'fx' ? ['JPY=X'] : tid === 'oil' ? ['CL=F'] : []).indexOf(i.sym) >= 0; });
    var rows = ix.map(function (i) { return '<tr><td>' + esc(i.name) + '</td><td>' + (i.bp != null ? '<b>' + sgnN(i.bp, 1, 'bp') + '</b>' : nowV(i.ret)) + '</td><td>' + nowT(i.t) + '</td></tr>'; }).concat((NOW.groups || []).filter(function (g) { return g.items.length; }).map(function (g) {
      var af = g.after != null, ts = af ? Math.max.apply(null, g.items.filter(function (i) { return i.after && i.after.fresh; }).map(function (i) { return i.after.t; })) : g.day_t;
      var note = g.id.indexOf('us_') === 0 ? (us ? '取引中' : af ? '引けの後' : '前回の取引') : '';
      return '<tr><td>' + esc(g.name) + (note ? ' <span class="sub">' + note + '</span>' : '') + '</td><td>' + nowV(af ? g.after : g.day) + '</td><td>' + nowT(ts) + '</td></tr>';
    }));
    var item = function (i) { var a = i.after && i.after.fresh ? i.after : null; return esc(i.name) + ' ' + nowV(a ? a.ret : i.day) + (a && !a.ok ? '<span class="sub">(目安)</span>' : i.after && !a ? '<span class="sub">(通常取引)</span>' : ''); };
    var more = (NOW.groups || []).filter(function (g) { return g.items.length; }).map(function (g) { return '<p><b>' + esc(g.name) + '</b><br>' + g.items.map(item).join('、') + '</p>'; }).join('');
    return '<p class="now-v">' + esc(NOW.verdict.text) + '</p>' +
      (t ? '<p class="sub">ナスダック先物は米国の' + (us ? '取引開始' : '引け') + 'から ' + sgnN(t.total, 2, '%') + '。いちばん動いた1時間は ' + nowT(t.from) + '〜' + nowT(t.to).split(' ')[1] + '(' + sgnN(t.ret, 2, '%') + ')</p>' : '') +
      '<div class="table-wrap"><table class="num now-t"><thead><tr><th></th><th>動き</th><th>時刻</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>' +
      '<h3>報道が挙げる材料' + (tp ? '(' + esc(tp.name) + ')' : '') + '</h3>' + (NOW.causes && NOW.causes[tid] ? nowCauses(tid, !!q) : '<p class="sub">この話題の報道は、定時の集計では探していません。</p>') +
      '<details class="now-d"><summary>銘柄ごとの動きと、確かめられていないこと</summary>' + more + (NOW.gaps || []).map(function (g) { return '<p class="sub">・' + esc(g) + '</p>'; }).join('') + '</details>';
  }
  function nowContext(q) {
    if (!nowFresh() || !isMoveQ(q)) return '';
    return '\n\n# いまの相場(' + NOW.at.replace('T', ' ') + ' 時点。値動きの質問は必ずこれをもとに答え、時刻を添え、level が「背景」の材料を理由と断定せず、gaps も伝える)\n' +
      JSON.stringify({ verdict: NOW.verdict.text, timing: NOW.timing, index: NOW.index, groups: NOW.groups, causes: NOW.causes, gaps: NOW.gaps }).slice(0, 14000);
  }
  function nowCard() {
    var b = nowHTML(''); return b ? '<section class="now"><h2>いまの相場<span class="h-r sub">' + esc(NOW.at.slice(5).replace('-', '/').replace('T', ' ')) + ' 時点</span></h2>' + b + '</section>' : '';
  }
  function dayTrust(hist) { return hist >= 85 ? ['かなり当たる', 'up'] : hist >= 70 ? ['当たりやすい', 'up'] : hist >= 62 ? ['やや当たる', 'flat'] : ['ほぼ五分五分', 'flat']; }
  /* 5日の予想の信頼度。採点が30件に満たないか、毎回「上昇」と答える的中率(過去の検証)を超えていなければ「参考」 */
  function fcTrust(t) {
    var a = t && t.all, b = t && t.bench, base = b && b.us && b.jp ? Math.round((b.us.always_up + b.jp.always_up) / 2) : 45;
    if (!a || !a.n) return { ok: false, text: 'まだ採点がなく、参考程度です' };
    var rec = 'これまで' + a.n + '件中' + a.hit + '件的中(' + a.pct + '%)';
    if (a.pct <= base) return { ok: false, text: rec + '。毎回「上昇」と答えるだけの約' + base + '%にも届いていないので、参考程度です' };
    return { ok: a.n >= 30, text: rec + (a.n < 30 ? '。件数が少なく、まだ参考程度です' : '') };
  }
  function nextEvents() {
    var today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), xs = [];
    ((NEWS && NEWS.outlook) || []).forEach(function (e) { xs.push({ date: e.date, what: e.what, dir: e.pred && e.pred.dir }); });
    ((AN.flow && AN.flow.calendar) || []).forEach(function (e) { xs.push({ date: e.date, what: e.what }); });
    return xs.filter(function (e) { return e.date >= today; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function gistHTML(an, c) {
    var S = an.strategy || {}, T = an.track || {}, rows = [], f = (c && c.forecast) || {};
    var row = function (q, a, href) { rows.push('<div class="gist-r"><dt>' + q + (href ? '<a class="gist-a" href="#' + href + '" aria-label="' + q + 'をくわしく見る">くわしく ›</a>' : '') + '</dt><dd>' + a + '</dd></div>'); };
    var why = c ? ['us', 'jp'].map(function (m) { var x = ((c[m] && c[m].causes) || [])[0]; return x ? '<p><b>' + (m === 'us' ? '米国' : '日本') + '</b> ' + esc(x.title) + '</p>' : ''; }).join('') : '';
    if (why) row('動いた理由', why, 'why');
    var d = T.day || {}, L = d.latest, R = d.recent && d.recent[0];
    if (L) { var tr = dayTrust(L.hist); row('今日の日経', '<p>' + dirPill(L.dir) + ' <span class="pill ' + tr[1] + '">' + tr[0] + '</span></p><p class="sub">先物が前の日の終値より ' + sgnN(L.gap, 2, '%') + '。この差の日は、過去19年で約' + L.hist + '%当たりました</p>', 'outlook'); }
    else if (R) row('今日の日経', '<p>' + esc(mdDate(R.eval_date)) + ' <b class="' + (R.ret1 > 0 ? 'up' : 'down') + '">' + sgnN(R.ret1, 2, '%') + '</b> ・ 朝の予想「' + esc(R.dir) + '」は' + (R.hit ? '的中' : '外れ') + '</p>', 'track');
    var ks = ['us', 'jp'].filter(function (k) { return S[k] && S[k].rule; }), wait = ks.filter(function (k) { return S[k].rule.position !== 100; });
    var ft = fcTrust(T), fm = ['us', 'jp'].filter(function (m) { return f[m]; });
    if (fm.length) row('次の5営業日', '<p>' + fm.map(function (m) { return '<span class="gist-p">' + (m === 'us' ? '米国 ' : '日本 ') + dirPill(f[m].dir) + '</span>'; }).join('') + (ft.ok ? '' : '<span class="pill flat">参考</span>') + '</p><p class="sub">' + esc(ft.text) + '</p>', 'track');
    if (ks.length) {
      var clash = wait.filter(function (k) { return f[k] && f[k].dir === '上昇'; }).length;
      row('どうするか', ks.map(function (k) {
        var v = S[k], inv = v.rule.position === 100, cl = v.caution || {};
        return '<p><b>' + (k === 'us' ? '米国' : '日本') + '</b> <span class="pill ' + (inv ? 'up' : 'down') + '">' + (inv ? '投資' : '待機') + '</span> 注意 <b class="' + (/高/.test(cl.level || '') ? 'down' : 'up') + '">' + esc(cl.level || '—') + '</b>' +
          (v.flip_watch ? ' <b class="hot">月末に「' + (inv ? '待機' : '投資') + '」へ変わる可能性</b>' : '') + '<span class="sub gist-s">' + (inv ? '200日平均より上' : '200日平均まで あと') + (inv ? '(' + sgnN(v.now_vs_200, 2, '%') + ')' : '') + (inv ? '' : gapTo200(v.now_vs_200)) + '</span></p>';
      }).join('') + (clash ? '<p class="sub">予想が「上昇」でも、規則は「待機」です。過去の検証で成績を確かめてあるのは規則のほうなので、規則を優先します</p>' : ''), 'plan');
    }
    var ev = nextEvents()[0];
    if (ev) row('次の予定', '<p><b>' + esc(mdDate(ev.date)) + '</b> ' + esc(ev.what) + (ev.dir ? ' <span class="sub">見立て ' + esc(ev.dir) + '</span>' : '') + '</p>', 'outlook');
    return rows.length ? '<section class="gist"><h2>今日の結論</h2><dl>' + rows.join('') + '</dl></section>' : '';
  }
  function gapTo200(p) { return p == null ? ' —' : p >= 0 ? '。いまは上(' + sgnN(p, 2, '%') + ')、月末に判定' : ' ' + ((1 / (1 + p / 100) - 1) * 100).toFixed(1) + '%'; }
  /* 狭い枠に出す業種の短い名前(4文字で切ると「通信サー」「自動車・」になっていた) */
  var SHORT = { '通信サービス': '通信', '情報通信・サービス': '情報通信', 'エネルギー': 'エネ', 'エネルギー資源': '資源', '生活必需品': '必需品', '一般消費財': '消費財', 'テクノロジー': 'テック', 'ヘルスケア': '医療', '自動車・輸送機': '自動車', '鉄鋼・非鉄': '鉄鋼', '建設・資材': '建設', '商社・卸売': '商社', '金融(除く銀行)': '金融', '運輸・物流': '運輸', '電力・ガス': '電力', '素材・化学': '化学', '電機・精密': '電機' };
  function shortName(n) { return SHORT[n] || String(n).slice(0, 4); }
  function topicFeed(an, topic, ago) {
    var name = TOPICS.filter(function (t) { return t[0] === topic; })[0][1];
    var xs = feedItems(an, ago).filter(function (x) { return x.tags.indexOf(topic) >= 0; });
    return '<section class="nf-topic"><h1 class="nf-h1">' + esc(name) + '</h1>' + nfMeta(ago, xs.length + '本の記事') + '</section>' +
      (xs.length ? '<section class="nf-more"><ul class="nf-list">' + xs.map(function (x) { return x.html; }).join('') + '</ul></section>' : '<section><p class="sub">この話題の記事は今回ありません。</p></section>');
  }
  /* 記事の一覧。tags=話題(上のタブ)、main=「すべて」に出すか */
  function feedItems(an, ago) {
    var c = an.ai && an.ai.chief, F = an.features || {}, S = an.strategy || {}, out = [];
    var add = function (tags, main, html) { out.push({ tags: tags, main: main, html: html }); };
    var fv = (an.ai && an.ai.flow_views) || {}, fl = an.flow || {};
    var NM = { us: '米国', jp: '日本' };
    // 主因(米2・日1は「すべて」に、残りは話題の画面だけ)
    if (c) ['us', 'jp'].forEach(function (m) {
      ((c[m] && c[m].causes) || []).forEach(function (x, i) {
        add([m], i < (m === 'us' ? 2 : 1), nfItem('why', '<div class="nf-th"><b>' + (x.weight || '—') + '%</b><span>' + NM[m] + 'の主因の比重</span></div>', x.title, ago, 'なぜ動いたか ・ ' + NM[m]));
      });
    });
    // 業種の首位と最下位
    ['us', 'jp'].forEach(function (g) {
      var xs = Object.keys(F).map(function (k) { return F[k]; }).filter(function (f) { return f.group === g && f.c1 != null; }).sort(function (a, b) { return b.c1 - a.c1; });
      if (xs.length < 4) return;
      var top = xs[0], bot = xs[xs.length - 1], six = xs.slice(0, 3).concat(xs.slice(-3));
      var th = '<div class="nf-th grid6">' + six.map(function (f) { return '<em style="background:' + heatBg(f.z1) + '"><span>' + esc(shortName(f.name)) + '</span><b>' + pctS(f.c1) + '</b></em>'; }).join('') + '</div>';
      add([g, 'sector'], true, nfItem('data', th, NM[g] + 'は' + top.name + 'が' + pctS(top.c1) + 'で首位、' + bot.name + 'は' + pctS(bot.c1), ago, 'データ ・ ' + NM[g] + 'の業種'));
    });
    // 大きく動いた業種と、その理由(業種の画面だけ)
    ((c && c.sectors) || []).forEach(function (x) {
      var jp = /^日本/.test(x.name);
      add(['sector', jp ? 'jp' : 'us'], false, nfItem('why', '<div class="nf-th"><b>' + esc(x.name.replace(/^(米国|日本)\s*/, '').slice(0, 8)) + '</b><span>' + (jp ? '日本' : '米国') + 'の業種</span></div>', firstS(x.why), ago, 'なぜ動いたか ・ 業種ごとの理由'));
    });
    // 月末の規則
    ['us', 'jp'].forEach(function (k) {
      var v = S[k]; if (!v || !v.rule) return;
      var inv = v.rule.position === 100, cl = v.caution && v.caution.level;
      add([k], false, nfItem('plan', '<div class="nf-th ' + (inv ? 'up' : 'down') + '"><b>' + (inv ? '投資' : '待機') + '</b><span>' + esc(v.name) + ' ・ 月末の規則</span></div>',
        v.name + 'は「' + (inv ? '投資' : '待機') + '」' + (v.flip_watch ? '、このまま月末を迎えると「' + (inv ? '待機' : '投資') + '」に変わる' : '') + (cl ? '。注意の度合いは「' + cl + '」' : ''), ago, '戦略'));
    });
    // 需給
    var op = fl.options, vix = op && op.items && op.items['^VIX'];
    if (vix) add(['flow', 'us'], true, nfItem('data', '<div class="nf-th dark"><b>' + vix.last + '</b><span>VIX ・ 1年の' + vix.pct1y + '%の位置</span></div>',
      '恐怖指数(VIX)は' + vix.last + '。1年の中で低いほうから' + vix.pct1y + '%の位置' + (op.term == null ? '' : op.term > 1 ? 'で、目先の不安が強い形' : 'で、落ち着いた形'), ago, 'データ ・ 需給(オプション)'));
    var vb = fl.volume || {}, v0 = vb[Object.keys(vb)[0]];
    if (v0) add(['flow', 'us'], false, nfItem('data', '<div class="nf-th"><b>' + (v0.dist_days == null ? '—' : v0.dist_days + '日') + '</b><span>' + esc(v0.name) + ' ・ 売り抜けの日(25日)</span></div>',
      fv.volume && fv.volume.read ? firstS(fv.volume.read) : v0.name + 'は「' + v0.phase + '」', ago, 'データ ・ 需給(出来高)'));
    var ih = fl.investor_hist || [], w = ih[ih.length - 1];
    if (w) add(['flow', 'jp'], false, nfItem('data', '<div class="nf-th ' + (w['海外投資家'] > 0 ? 'up' : 'down') + '"><b>' + oku(w['海外投資家']) + '</b><span>海外投資家の差引(週)</span></div>',
      fv.jp && fv.jp.read ? firstS(fv.jp.read) : '海外投資家は' + oku(w['海外投資家']) + 'の' + (w['海外投資家'] > 0 ? '買い越し' : '売り越し'), ago, 'データ ・ 需給(日本の主体別)'));
    var cot = fl.cot || {}, ck = Object.keys(cot).filter(function (k) { return k !== 'ust10'; })[0];
    if (ck) add(['flow'], false, nfItem('data', '<div class="nf-th"><b>' + cot[ck].lev_idx + '</b><span>' + esc(cot[ck].name) + ' ・ 持ち高の偏り(0〜100)</span></div>',
      fv.cot && fv.cot.read ? firstS(fv.cot.read) : cot[ck].name + 'のヘッジファンド等の持ち高は' + sgnN(cot[ck].lev_net, 0, '枚'), ago, 'データ ・ 需給(大口の持ち高)'));
    // 金利・為替・商品
    [['^TNX', '米10年債利回り', 'bp'], ['JPY=X', 'ドル円', ''], ['^IRX', '米3か月債利回り', 'bp'], ['CL=F', 'WTI原油', ''], ['GC=F', '金', '']].forEach(function (x, i) {
      var f = F[x[0]]; if (!f || f.last == null) return;
      var bp = x[2] === 'bp', ch = bp ? (f.c1 > 0 ? '+' : '') + Math.round(f.c1) + 'bp' : pctS(f.c1);
      var lv = bp ? f.last.toFixed(2) + '%' : f.last >= 1000 ? Math.round(f.last).toLocaleString() : f.last.toFixed(2);
      add(['rate'], false, nfItem('data', '<div class="nf-th ' + (f.c1 > 0 ? 'up' : f.c1 < 0 ? 'down' : '') + '"><b>' + lv + '</b><span>' + x[1] + ' ' + ch + '</span></div>',
        x[1] + 'は' + lv + '(前日比 ' + ch + '、5日 ' + (bp ? (f.c5 > 0 ? '+' : '') + Math.round(f.c5 || 0) + 'bp' : pctS(f.c5)) + ')', ago, 'データ ・ 金利・為替・商品'));
    });
    // この先の予想と日程
    var dl = AN && AN.track && AN.track.day && AN.track.day.latest;
    if (dl) add(['cal', 'jp'], false, nfItem('outlook', '<div class="nf-th ' + (dl.gap > 0 ? 'up' : 'down') + '"><b>' + (dl.gap > 0 ? '↗' : '↘') + ' ' + sgnN(dl.gap, 2, '%') + '</b><span>今日の日経平均</span></div>',
      'シカゴの日経平均先物は' + yenR(dl.fut) + '(前の日の終値より ' + sgnN(dl.gap, 2, '%') + ')。今日の日経平均は「' + dl.dir + '」の見込み(過去19年、この差の日は約' + dl.hist + '%当たった)', ago, 'この先 ・ 今日の向き'));
    if (c && c.forecast && (c.forecast.us || c.forecast.jp)) {
      var f = c.forecast, ar = function (d) { return d === '上昇' ? '↗' : d === '下落' ? '↘' : '→'; };
      add(['cal', 'us', 'jp'], false, nfItem('outlook', '<div class="nf-th"><b>' + ar(f.us && f.us.dir) + ' ' + ar(f.jp && f.jp.dir) + '</b><span>5営業日の予想 米・日</span></div>',
        '次の5営業日は' + ['us', 'jp'].filter(function (m) { return f[m]; }).map(function (m) { return MKT_NAME[m] + '「' + f[m].dir + '」'; }).join('・') + 'の予想', ago, 'この先'));
    }
    (fl.calendar || []).forEach(function (e, i) {
      add(['cal'], false, nfItem('outlook', '<div class="nf-th"><b>' + esc(mdDate(e.date)) + '</b><span>あと' + e.days + '日</span></div>', e.what + (e.why ? '。' + firstS(e.why).replace(/。$/, '') : ''), ago, 'この先 ・ 日程'));
    });
    // ニュース(EconoBot の照合済みの要約・主要ニュース・公式の発表)
    var N = NEWS;
    if (N) {
      var nAgo = agoText((N.econ && N.econ.summary_at) || N.updated);
      ((N.econ && N.econ.key_points) || []).forEach(function (k, i) {
        add(['news'], i < 2, nfItem('news', '<div class="nf-th"><b>' + esc(k.category || 'ニュース') + '</b><span>経済ニュース</span></div>', k.text, nAgo, 'ニュース ・ ' + (k.sources && k.sources[0] ? k.sources[0].source : '経済')));
      });
      (N.major || []).forEach(function (m, i) {
        add(['news'], i === 0, nfItem('news', '<div class="nf-th dark"><b>' + esc(m.category || '主要') + '</b><span>主要ニュース</span></div>', m.title || m.text, nAgo, 'ニュース ・ 主要'));
      });
      var fd = (N.official && N.official.feeds) || {};
      Object.keys(fd).forEach(function (k) { (fd[k].items || []).slice(0, 2).forEach(function (it) {
        add(['news'], false, nfItem('news', '<div class="nf-th"><b>' + (k === 'fed' ? 'FRB' : k === 'boj' ? '日銀' : esc(k)) + '</b><span>公式の発表</span></div>', it.title, it.time ? agoText(it.time) : '', '公式 ・ ' + fd[k].name));
      }); });
      ((N.official && N.official.calendar) || []).slice(0, 3).forEach(function (c) {
        add(['news', 'cal', 'us'], false, nfItem('news', '<div class="nf-th"><b>' + esc(mdDate(c.date)) + '</b><span>' + esc(c.src) + '</span></div>', c.what + '(' + mdDate(c.date) + ')', '', '公式の予定'));
      });
    }
    // 銘柄の判断(銘柄検索の一覧から。レバレッジ型を除く)
    loadStockIndex();
    if (SIDX && SIDX.stocks) {
      var pl = SIDX.stocks.filter(function (x) { return (!x.lev || x.lev === 1) && !x.etf && x.score != null; });
      var top = function (lab, m) { return pl.filter(function (x) { return x.label === lab && (!m || x.mkt === m); }).sort(function (a, b) { return lab === '割安' ? b.score - a.score : a.score - b.score; }).slice(0, 3); };
      [['割安', 'up'], ['割高', 'down']].forEach(function (L) {
        var all = top(L[0]);
        if (all.length) add([], true, nfItem('stock', '<div class="nf-th ' + L[1] + '"><b>' + esc(all[0].sym.replace('.T', '')) + '</b><span>今日、' + L[0] + 'と判断</span></div>',
          '今日' + L[0] + 'と判断した主な銘柄: ' + all.map(function (x) { return x.name; }).join('・'), agoText(SIDX.updated), '銘柄検索'));
        ['us', 'jp'].forEach(function (m) {
          top(L[0], m).forEach(function (x) {
            add([m], false, '<li><a href="#stock-' + esc(x.sym) + '"><div class="nf-th ' + L[1] + '"><b>' + esc(x.sym.replace('.T', '')) + '</b><span>' + esc(x.label) + '</span></div><div class="nf-b"><h3 class="nf-h">' + esc(x.name) + 'は「' + esc(x.label) + '」と判断(' + esc(x.sector) + ')</h3>' + nfMeta(agoText(SIDX.updated), '銘柄検索') + '</div></a></li>');
          });
        });
      });
    }
    // 記録
    var mm = an.memory, mt = mm && mm.type_now;
    if (mm && mm.n) add([], true, nfItem('track', '<div class="nf-th dark"><b>' + (mt && mt.streak > 1 ? mt.streak + '件' : mm.n + '件') + '</b><span>' + (mt && mt.type && mt.streak > 1 ? '同じ動きの型が連続' : '分析の記録') + '</span></div>',
      c && c.continuity ? firstS(c.continuity) : (mt && mt.type ? '動きの型「' + mt.type + '」が' + mt.streak + '件続く' : '分析の記録 ' + mm.n + '件'), ago, '記録'));
    return out;
  }
  function viewHome(topic) {
    var r = MK && K.mkt.regime(MK);
    var an = AN && AN.asof && AN.asof.us && (!r || AN.asof.us >= r.date) ? AN : null, c = an && an.ai && an.ai.chief;
    var h = '';
    if (!an && !MK) {
      if (!anReady || !mkReady) return '<section><p class="sub">今日の市場のデータを読み込み中…</p></section>';
      return '<div class="page-head"><h1>今日の市場</h1><p class="lead">毎朝のBotがデータを書き出すと、ここに今日の要点・原因・需給・この先が並びます。</p></div>' + helpBox(['株価指数', 'VIX', '移動平均線'], ['daily-read', 'money-flow'], '相場の読み方を教えてください: ');
    }
    // Claudeのアプリ(Artifact)で開いた時は、公開した時点のデータで止まっているので、毎朝更新される版を案内する
    var live = /(^|\.)github\.io$|^localhost$|^127\.0\.0\.1$/.test(location.hostname || '');
    if (!live && an) h += '<p class="notice">この画面は ' + esc((an.updated || '').slice(5, 16).replace('-', '/').replace('T', ' ')) + ' 時点のデータです。毎朝自動で更新される版は <a href="https://shio-jpn.github.io/econobot/learn/" target="_blank" rel="noopener">shio-jpn.github.io/econobot/learn/</a> で開けます。</p>';
    if (an) h += newsFeed(an, topic);
    else {
      h += '<section class="brief"><h2>' + ico('pulse') + '今日の相場<a class="h-r" href="#market">詳しく ›</a></h2>' + marketMini() + '</section>';
      if (MK) h += '<section class="hero"><div class="chart" id="hero-chart"></div><p class="hero-cap">S&amp;P 500 ・ 半年の推移(公的統計) <a href="#market">指標とチャート ›</a></p></section>';
    }
    h += helpBox(['VIX', '移動平均線', 'ATR', '値がさ株', '逆イールド', '信用倍率'], ['daily-read', 'money-flow', 'pro-flows'], '今日の相場について、分からないところを教えてください: ');
    var nx = nextLesson(), due = dueList().length, ov = overall();
    h += '<section class="practice"><h2>' + ico('target') + '練習<span class="h-r sub">' + ov.rank + ' ・ 定着 ' + ov.score + '%</span></h2><div class="actions"><a class="btn ghost" href="#drill">チャート演習</a>' + (due ? '<a class="btn ghost" href="#review">復習 ' + due + '問</a>' : '') + (nx ? '<a class="btn ghost" href="#lesson-' + nx.id + '">続きを読む: ' + esc(nx.t.split(':')[0]) + '</a>' : '') + '</div></section>';
    h += '<p class="disclaimer">学習と情報提供を目的としたもので、特定の銘柄の売買をすすめるものではありません。分析は推測を含み、将来の値動きを保証しません。投資の判断と結果の責任はご自身にあります。</p>';
    return h;
  }
  function areaGrid() {
    return '<div class="area-grid">' + K.areas.map(function (a) {
      return '<div class="area"><a class="area-h" href="#library-' + a.id + '">' + aico(a.id) + esc(a.name) + '</a><ul>' + a.topics.map(function (t) {
        var d = t.items.filter(function (l) { return state.done[l.id]; }).length;
        return '<li><a href="#topic-' + t.id + '"><span>' + esc(t.name) + '</span><em>' + d + '/' + t.items.length + '</em></a></li>';
      }).join('') + '</ul></div>';
    }).join('') + '</div>';
  }

  /* ================= 画面: ライブラリとトピック ================= */
  function lessonRow(l) {
    return '<li><a href="#lesson-' + l.id + '" class="' + (state.done[l.id] ? 'done' : '') + '"><span class="check" aria-hidden="true">' + (state.done[l.id] ? '✓' : '') + '</span><span class="ll-body"><strong>' + esc(l.t) + ' ' + lvTag(l) + '</strong><span>' + esc(l.sum) + '</span></span><span class="ll-min">' + readMin(l) + '分</span></a></li>';
  }
  function readMin(l) { return Math.max(3, Math.round(plain(l.body).length / 600)); }
  function levelChips(cur) {
    return '<div class="chips"><span class="chips-label">レベル</span><a class="chip' + (!cur ? ' on' : '') + '" href="#library">すべて</a>' + LEVELS.map(function (x) { return '<a class="chip' + (cur === x[1] ? ' on' : '') + '" href="#library-' + x[1] + '">' + x[0] + ' <em>' + lessons.filter(function (l) { return l.level === x[0]; }).length + '</em></a>'; }).join('') + '</div>';
  }
  function viewLibrary(arg) {
    var h = '<div class="page-head"><h1>学ぶ</h1><p class="lead">毎日の分析でわからない言葉や考え方が出てきた時に開く場所です。知りたいことから引けるよう、' + lessons.length + 'のレッスンを' + K.topics.length + 'のトピックに分けています。順番に読む必要はありません。</p>' + levelChips(levelBySlug[arg] ? arg : '') + '</div>';
    if (levelBySlug[arg]) {
      var lv = levelBySlug[arg];
      K.areas.forEach(function (a) {
        var ls = areaLessons(a.id).filter(function (l) { return l.level === lv; });
        if (ls.length) h += '<section><h2>' + esc(a.name) + '</h2><ul class="lesson-list">' + ls.map(lessonRow).join('') + '</ul></section>';
      });
      return h;
    }
    if (!arg) {
      var nx = nextLesson(), due = dueList().length, ov = overall(), started = Object.keys(state.done).length > 0;
      h += '<section class="say"><p>' + (nx ? (started ? '続きは「' + esc(nx.t) + '」。' : 'はじめての人は「' + esc(nx.t) + '」から。') + esc(nx.sum) : '全レッスンを読み終えました。あとは復習と演習で磨きます。') + '</p><div class="actions">' + (nx ? '<a class="btn" href="#lesson-' + nx.id + '">' + (started ? '続きから読む' : '読み始める') + '</a>' : '') + (due ? '<a class="btn ghost" href="#review">復習 ' + due + '問</a>' : '') + '<a class="btn ghost" href="#glossary">用語集</a></div><p class="stamp">' + ov.rank + ' ・ 定着 ' + ov.score + '% ・ 演習 ' + state.drill.n + '回</p></section>';
      h += '<section><h2>' + ico('grid') + '習熟マップ</h2>' + skillHTML() + '</section>';
    }
    var areas = areaById[arg] ? [areaById[arg]] : K.areas;
    areas.forEach(function (a) {
      h += '<section><h2>' + esc(a.name) + '</h2><p class="sub">' + esc(a.note) + '</p><div class="topic-grid">' + a.topics.map(function (t) {
        var d = t.items.filter(function (l) { return state.done[l.id]; }).length;
        var lvs = {}; t.items.forEach(function (l) { lvs[l.level] = 1; });
        return '<a class="topic-card" href="#topic-' + t.id + '"><strong>' + esc(t.name) + '</strong><span class="tc-l">' + t.items.map(function (l) { return esc(l.t); }).join(' / ') + '</span><span class="tc-m">' + Object.keys(lvs).map(function (x) { return lvTag({ level: x }); }).join('') + '<em>' + d + '/' + t.items.length + '</em></span></a>';
      }).join('') + '</div></section>';
    });
    if (areaById[arg]) h += areaTestHTML(arg);
    if (!arg) h += '<section><h2>' + ico('person') + '勝ち残る人に共通する5つの原則<a class="h-r" href="#traders">人物 ›</a></h2><ol class="principles">' + K.principles.map(function (x) { return '<li><strong>' + esc(x[0]) + '</strong><span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ol></section>';
    return h;
  }
  function areaTestHTML(aid) {
    var nCase = K.cases.filter(function (c) { return c.area === aid; }).length, best = state.tests[aid];
    return '<section><h2>' + esc(areaById[aid].name) + 'のテスト</h2><p class="sub">この領域の確認問題' + (nCase ? 'とケース演習' : '') + 'から10問。8問以上で合格。' + (best != null ? ' 最高: ' + best + ' / 10' : '') + '</p><div class="actions"><button type="button" class="btn" data-review="test-' + aid + '">テストを始める</button>' +
      (nCase ? '<button type="button" class="btn ghost" data-review="case-' + aid + '">ケース演習(' + nCase + '問)</button>' : '') + '</div><div id="session"></div></section>';
  }
  function viewTopic(id) {
    var t = topicById[id]; if (!t) return notFound();
    var a = areaById[t.area], inT = {}; t.items.forEach(function (l) { inT[l.id] = 1; });
    var hit = function (x) { return x.lessons.some(function (y) { return inT[y]; }); };
    var macros = K.macro.filter(hit), who = K.traders.filter(hit), body = t.items.map(function (l) { return l.body; }).join('\n'), cs = [];
    K.charts.forEach(function (c) { if (body.indexOf('{chart:' + c.id + '}') >= 0) cs.push(c); });
    var counts = termNames.map(function (n) { return [n, body.split(n).length - 1]; }).filter(function (x) { return x[1] > 1; }).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 16);
    var d = t.items.filter(function (l) { return state.done[l.id]; }).length;
    var h = '<div class="page-head"><p class="crumb"><a href="#library-' + a.id + '">' + esc(a.name) + '</a></p><h1>' + esc(t.name) + '</h1><div class="meter big"><i style="width:' + Math.round(d / t.items.length * 100) + '%"></i></div><p class="sub">' + d + ' / ' + t.items.length + ' 読了 ・ 合計 約' + t.items.reduce(function (s, l) { return s + readMin(l); }, 0) + '分</p></div>';
    h += '<div class="dash"><section class="span-8"><h2>レッスン<span class="h-r">' + t.items.length + '</span></h2><ul class="lesson-list">' + t.items.map(lessonRow).join('') + '</ul></section><div class="span-4 stack">';
    if (counts.length) h += '<section><h2>重要語</h2><div class="chips">' + counts.map(function (x) { return '<button type="button" class="chip" data-term="' + esc(x[0]) + '">' + esc(x[0]) + '</button>'; }).join('') + '</div></section>';
    if (macros.length) h += '<section><h2>因果マップ</h2><ul class="plain">' + macros.map(function (m) { return '<li><a href="#macro-' + m.id + '">' + esc(m.title) + '</a></li>'; }).join('') + '</ul></section>';
    if (who.length) h += '<section><h2>参考にする投資家</h2><ul class="plain">' + who.map(function (x) { return '<li><a href="#trader-' + x.id + '">' + esc(x.name) + '</a> <span class="sub">' + esc(x.style) + '</span></li>'; }).join('') + '</ul></section>';
    h += '<section><h2>質問する</h2><p class="sub">このトピックで分からないことを聞く</p><button type="button" class="btn ghost" data-ask="' + esc(t.name + 'について、プロのトレーダーが実際に見ているポイントを具体例つきで教えて') + '">プロの見方を質問する</button></section></div></div>';
    if (cs.length) h += '<section><h2>このトピックのチャート</h2><div class="chart-grid">' + cs.map(function (c) { return '<a class="chart-card" href="#chart-' + c.id + '"><div class="chart" data-chart="' + c.id + '" data-plain="1"></div><strong>' + esc(c.name) + '</strong></a>'; }).join('') + '</div></section>';
    h += areaTestHTML(a.id);
    return h;
  }

  /* ================= 画面: レッスン ================= */
  function viewLesson(id) {
    var l = lessonById[id];
    if (!l) return notFound();
    state.last = id; save();
    var t = l.home, idx = t.items.indexOf(l), prev = t.items[idx - 1], next = t.items[idx + 1];
    var related = K.macro.filter(function (m) { return m.lessons.indexOf(id) >= 0; });
    var who = K.traders.filter(function (x) { return x.lessons.indexOf(id) >= 0; });
    var toc = [], body = md(l.body, toc);
    var h = '<article class="lesson"><div class="lesson-head"><p class="crumb"><a href="#library-' + l.area.id + '">' + esc(l.area.name) + '</a> / <a href="#topic-' + t.id + '">' + esc(t.name) + '</a> ・ ' + (idx + 1) + ' / ' + t.items.length + '</p>' +
      '<h1>' + esc(l.t) + '</h1><p class="lead">' + esc(l.sum) + '</p><p class="meta">' + lvTag(l) + '<span>約' + readMin(l) + '分</span>' + (state.done[id] ? '<span class="up">読了</span>' : '') + (l.topics.length > 1 ? '<span>ほかのトピック: ' + l.topics.slice(1).map(function (x) { return '<a href="#topic-' + x.id + '">' + esc(x.name) + '</a>'; }).join('、') + '</span>' : '') + '</p></div>';
    h += '<div class="lesson-grid"><div class="lesson-main"><div class="prose">' + body + '</div>';
    if (related.length || who.length) {
      h += '<aside class="card related"><h3>あわせて見る</h3><ul class="plain">' +
        related.map(function (m) { return '<li><span class="res-k">因果マップ</span> <a href="#macro-' + m.id + '">' + esc(m.title) + '</a></li>'; }).join('') +
        who.map(function (x) { return '<li><span class="res-k">トレーダー研究</span> <a href="#trader-' + x.id + '">' + esc(x.name) + '</a></li>'; }).join('') + '</ul></aside>';
    }
    h += '<section class="quiz" id="lesson-quiz" data-lesson="' + id + '"><h2>確認問題<span class="h-r">' + l.quiz.length + '問</span></h2><p class="sub">本文を見返さずに答えてください。全問に答えると読了になり、問題は復習に入ります。</p>' +
      l.quiz.map(function (q, i) { return quizHTML(q, i, l.quiz.length); }).join('') + '<div class="quiz-done" hidden></div></section>';
    h += '<nav class="pager">' + (prev ? '<a href="#lesson-' + prev.id + '">← ' + esc(prev.t) + '</a>' : '<a href="#topic-' + t.id + '">← ' + esc(t.name) + '</a>') + (next ? '<a href="#lesson-' + next.id + '">' + esc(next.t) + ' →</a>' : '<a href="#topic-' + t.id + '">トピックへ戻る →</a>') + '</nav></div>';
    h += '<aside class="toc"><p class="toc-h">目次</p><ol>' + toc.map(function (x) { return '<li><a href="#lesson-' + id + '" data-goto="' + x[0] + '">' + esc(x[1]) + '</a></li>'; }).join('') + '</ol><button type="button" class="btn ghost small" data-ask="' + esc('「' + l.t + '」で、') + '" data-ask-edit="1">このレッスンについて質問</button></aside></div></article>';
    return h;
  }
  function lessonAnswered(sec) {
    var all = $$('.q', sec), done = $$('.q[data-done]', sec);
    if (done.length < all.length) return;
    var id = sec.dataset.lesson, l = lessonById[id], t = l.home, next = t.items[t.items.indexOf(l) + 1];
    state.done[id] = state.done[id] || Date.now(); save();
    var box = sec.querySelector('.quiz-done');
    box.hidden = false;
    box.innerHTML = '<p><strong>読了。</strong> ' + all.length + '問中 ' + Math.max(0, all.length - $$('.opt.wrong', sec).length) + '問正解。間違えた問題はすぐに、正解した問題は明日また出題されます。</p>' +
      (next ? '<a class="btn" href="#lesson-' + next.id + '">次へ: ' + esc(next.t) + '</a>' : '<a class="btn" href="#topic-' + t.id + '">トピックへ戻る</a>');
  }

  /* ================= 画面: 今日の相場 ================= */
  function patchNote() {
    var xs = Object.keys((MK && MK.series) || {}).filter(function (k) { return MK.series[k].patched; });
    return xs.length ? '<p class="notice">公的統計(FRED)の公表が遅れている ' + xs.map(function (k) { return esc(MK.series[k].name) + '(' + esc(mdDate(MK.series[k].patched.from)) + 'まで)'; }).join('・') + ' は、深掘り分析と同じYahooの終値で ' + esc(mdDate(xs.map(function (k) { return MK.series[k].patched.to; }).sort().pop())) + ' まで補っています(公表後に置き換わります)。</p>' : '';
  }
  function viewMarket() {
    var h = '<div class="page-head"><h1>指標とチャート</h1>';
    if (!mkReady) return h + '<p class="lead">読み込み中…</p></div>';
    if (!MK) {
      return h + '<p class="lead">公的統計(FRED)の指数・金利・為替・VIXなどの数値から、今日の値動きの型と、指数のトレンドの状態を表示する画面です。</p></div>' +
        '<section><h2>データがまだありません</h2><p>この画面のデータは、毎朝6時に動く既存のニュースBotが <code>learn/data/market.json</code> として書き出します。GitHub Pagesで公開した版で、Botが一度動いた後から表示されます。</p><p>それまでは、読み解きの手順を先に身につけておきましょう。</p><div class="actions"><a class="btn" href="#lesson-daily-read">今日の値動きを読み解く手順</a><a class="btn ghost" href="#macro">因果マップ</a><a class="btn ghost" href="#drill">チャート演習</a></div></section>';
    }
    var r = K.mkt.regime(MK);
    h += '<p class="lead">データ更新 ' + esc((MK.updated || '').replace('T', ' ').slice(0, 16)) + ' ・ 出典 ' + esc(MK.source || 'FRED') + '。各系列の最新の日付は系列ごとに異なります。</p>' + patchNote() + '</div><div class="dash">';
    if (r) {
      h += '<section class="span-7"><h2>値動きの型(公的統計)<span class="h-r">' + esc(r.date) + '</span></h2>' + (AN && AN.asof && AN.asof.us > r.date ? '<p class="notice">公的統計(FRED)は1日遅れで公表されます。' + esc(mdDate(AN.asof.us)) + 'までの最新の分析は<a href="#why">なぜ動いたか</a>にあります。</p>' : '') + '<p class="regime-t">' + esc(r.title) + '</p><p>' + esc(r.text) + '</p><ul class="facts">' + r.facts.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        (r.notes.length ? '<ul class="plain notes">' + r.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
        '<p class="sub">組み合わせから当てはめた目安です。原因の確定には、材料の時刻と業種ごとの動きで裏を取ります。</p><div class="actions"><a class="btn" href="#outlook">相場の見立て(今後の見通し)を見る</a><button type="button" class="btn" data-ask="今日の相場の動きを、データから読み解いてください。何が効いた可能性が高く、何を確かめるべきか、日本株への影響も含めて。">AIに読み解いてもらう</button>' + r.lessons.map(function (x) { return lessonById[x] ? '<a class="btn ghost" href="#lesson-' + x + '">' + esc(lessonById[x].t) + '</a>' : ''; }).join('') + '</div></section>';
    }
    h += '<section class="span-5"><h2>あなたの3行メモ</h2><p class="sub">何が起きたか / なぜか(仮説) / 何を確かめるか</p><textarea id="mk-note" rows="7" placeholder="何が起きたか: \nなぜか: \n何を確かめるか: ">' + esc(state.notes[r ? r.date : 'x'] || '') + '</textarea><p class="sub" id="mk-note-s">このブラウザに日付ごとに保存されます。</p></section>';
    h += '<section class="span-12"><h2>主要な数値</h2><div class="table-wrap"><table class="num quotes"><thead><tr><th>系列</th><th>日付</th><th>最新</th><th>前日比</th><th>5日</th><th>1か月</th><th>3か月</th><th>状態</th><th>60日</th></tr></thead><tbody>' +
      K.mkt.ORDER.filter(function (id) { return MK.series[id]; }).map(function (id) {
        var s = MK.series[id], st = K.mkt.stats(s.rows, s.kind), v = s.rows.slice(-60).map(function (x) { return x[1]; });
        return '<tr><td>' + esc(s.name) + '</td><td>' + esc(st.date.slice(5)) + '</td><td>' + fmtLevel(st) + '</td><td class="' + cls(st.d1) + '">' + fmtChg(st, 'd1') + '</td><td class="' + cls(st.d5) + '">' + fmtChg(st, 'd5') + '</td><td class="' + cls(st.d21) + '">' + fmtChg(st, 'd21') + '</td><td class="' + cls(st.d63) + '">' + fmtChg(st, 'd63') + '</td><td>' + (st.stage ? '<span class="pill ' + st.stage.cls + '">' + esc(st.stage.name) + '</span>' : '') + '</td><td class="tick-cell">' + K.renderTick(v, 84, 22, v[v.length - 1] >= v[0]) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="sub">金利・スプレッドの変化はベーシスポイント(bp、0.01%)。状態は終値と50日・200日平均から判定した目安。</p></section>';
    ['SP500', 'NASDAQCOM', 'NIKKEI225', 'DJIA', 'DEXJPUS'].filter(function (id) { return MK.series[id] && MK.series[id].rows.length > 60; }).forEach(function (id) {
      var s = MK.series[id], st = K.mkt.stats(s.rows, s.kind);
      h += '<section class="span-6"><h2>' + esc(s.name) + '<span class="h-r">' + esc(st.date) + '</span></h2><div class="chart" data-series="' + id + '"></div><ul class="plain desc">' + K.mkt.describe(st).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>';
    });
    if (MK.headline || (MK.points || []).length) {
      h += '<section class="span-12"><h2>ニュースの要点</h2>' + (MK.headline ? '<p class="regime-t">' + esc(MK.headline) + '</p>' : '') + '<ul>' + (MK.points || []).map(function (p) { return '<li>' + (p.category ? '<span class="pill flat">' + esc(p.category) + '</span> ' : '') + esc(p.text) + '</li>'; }).join('') + '</ul><p class="sub">毎朝のニュースBotがAIで要約した内容です。数値は記事と照合済みのものだけを載せています。</p></section>';
    }
    h += '<section class="span-12"><h2>次に確かめること</h2><ol><li>動き始めた時刻と、経済指標・発言・決算の時刻は合っているか</li><li>どの業種が主導したか(金利に敏感な業種か、景気敏感か、特定の企業か)</li><li>値上がり銘柄数と値下がり銘柄数(相場の幅)は指数と同じ方向か</li><li>主導株は50日平均を守っているか。翌日も同じ方向に続くか</li><li>日本株: 日経平均先物、SOX指数、ドル円の順に確認</li></ol></section></div>';
    return h;
  }
  function drawMarketCharts() {
    $$('[data-series]', view).forEach(function (el) {
      var s = MK.series[el.dataset.series], rows = s.rows.slice(-460), pre = Math.max(0, rows.length - 260);
      el._draw = function (w) { el.innerHTML = K.renderSeries(rows.map(function (x) { return x[1]; }), { w: w, h: 180, pre: pre, mas: [50, 200].filter(function (m) { return s.rows.length > m; }), labels: rows.map(function (x) { return x[0]; }), label: s.name }); };
    });
  }


  /* ================= 画面: 相場の見立て ================= */
  var olAI = { text: '', state: 'idle', err: '' };
  var OL_PREAMBLE = 'あなたはヘッジファンドで20年以上の経験を持つプロのトレーダー兼アナリストです。マイケル・バーリやジム・チェイノスのような空売り筋・懐疑派の視点と、オニールやミネルヴィニのようなトレンドフォローの視点、ドラッケンミラーのようなマクロと流動性の視点、オプション市場の読み方を併せ持っています。\n' +
    '下の「採点結果」と「市場データ」だけを根拠に、今の米国株と日本株の状況を、個人投資家に向けて日本語で詳しく分析し、今後の見通しを立ててください。\n' +
    'ルール:\n1. データに無いニュースや出来事、データに無い最新の数値を作らない。原因はデータから推定できる範囲で「〜の可能性が高い」と書き、事実と推定をはっきり分ける。\n' +
    '2. 結論をあいまいにしない。短期(数日〜2週間)と中期(1〜3か月)それぞれで「上昇が続く/下落が続く/揉み合い」のどれが最も可能性が高いかと、その確率の目安を示す。\n' +
    '3. 次の見出しで書く: 「## 結論」「## なぜ今の株価になっているのか」「## 弱気筋(バーリ・空売り筋)ならこう見る」「## 強気筋ならこう見る」「## チャートから」「## オプション・恐怖指数から」「## シナリオと注目の価格水準」「## 見立てが変わる条件」「## 日本株への影響」「## 個人投資家としての動き方」。\n' +
    '4. 「個人投資家としての動き方」では特定の銘柄を勧めず、投資比率、損切り、待つべき合図など、行動の原則を書く。\n' +
    '5. このデータに含まれない情報(個別企業の決算、出来高、相場の幅、プット・コール・レシオなど)が判断に重要な場合は、「確認すべきこと」として挙げる。\n' +
    '6. 表(| 区切り)と箇条書き(- )を使って読みやすくする。\n';
  function runOutlookAI() {
    if (!MK || olAI.state === 'run') return;
    var o = K.mkt.outlook(MK); if (!o) return;
    olAI = { text: '', state: 'run', err: '' }; paintOutlookAI();
    getSample().then(function (sample) {
      if (!sample) { olAI.state = 'none'; paintOutlookAI(); return; }
      sample(OL_PREAMBLE + '\n' + K.mkt.outlookContext(MK, o), { modelTier: 'complex', cache: true, onText: function (e) { olAI.text = e.text; paintOutlookAI(); } })
        .then(function (r) { olAI.text = r.text; olAI.state = 'done'; })
        .catch(function (err) { olAI.state = 'err'; olAI.err = err && err.code === 'rate_limited' ? '少し時間を置いてからもう一度押してください。' : err && err.code === 'not_granted' ? 'AIの利用が許可されていません。' : 'AIからの回答を受け取れませんでした。'; if (err && err.text) olAI.text = err.text; })
        .then(paintOutlookAI);
    });
  }
  function paintOutlookAI() {
    var el = $('#ol-ai'); if (!el) return;
    if (olAI.state === 'idle') { el.innerHTML = ''; return; }
    if (olAI.state === 'none') { el.innerHTML = '<p class="sub">AIによる解説は、このページをclaude.aiで開いた時に使えます。上の採点と各視点の説明が、同じ材料にもとづく分析です。</p>'; return; }
    el.innerHTML = (olAI.text ? '<div class="prose">' + md(olAI.text) + '</div>' : '<p class="typing">データを読み込んで分析しています…</p>') + (olAI.state === 'err' ? '<p class="warn"><span class="warn-label">エラー</span>' + esc(olAI.err) + '</p>' : '');
  }
  function sigChip(v, label) {
    var c = v >= 0.5 ? 'up' : v <= -0.5 ? 'down' : 'flat', t = v >= 1.5 ? '強気' : v >= 0.5 ? 'やや強気' : v <= -1.5 ? '弱気' : v <= -0.5 ? 'やや弱気' : '中立';
    return '<span class="pill ' + c + '">' + label + ' ' + t + '</span>';
  }
  function verdictBox(v, title) {
    return '<div class="verdict ' + v.cls + '"><p class="v-span">' + title + '(' + v.span + ')</p><p class="v-label">' + esc(v.label) + '</p><div class="v-bar"><i style="width:' + v.up + '%"></i></div><p class="v-p"><span class="up">上昇 ' + v.up + '%</span><span class="down">下落 ' + v.down + '%</span></p></div>';
  }
  var LENS_INFO = [
    ['トレンド', 'オニール / ミネルヴィニ / ワインスタイン', '株価と50日・200日平均の位置と向き。上昇トレンドが崩れるまでは逆らわない。'],
    ['勢いと過熱', '逆張りの投資家', 'RSIと平均線からの離れ具合。行き過ぎは短期の反動を生む。'],
    ['恐怖と保険(オプション市場)', 'オプション市場', 'VIXの水準と、1か月先と3か月先の予想変動率の関係。恐怖のピークは短期の底になりやすい。'],
    ['信用', 'マイケル・バーリ / 空売り筋', '低格付け社債の上乗せ金利。信用市場は株より先に悪化することが多い。'],
    ['金利と金融政策', 'ドラッケンミラー', '長短金利の変化と組み合わせ。FRBに逆らわない。'],
    ['流動性', 'マクロ投資家', 'FRBの総資産と金融環境指数。お金の量と借りやすさ。'],
    ['ドル', 'グローバルマクロ', 'ドル指数。強すぎるドルは世界のリスク資産の重し。']
  ];
  /* 2026-12-21: 今日の日経平均の向き。シカゴの日経平均先物と前の日の終値の差(過去19年で翌日の向きが約78%当たる) */
  function yenR(x) { return x == null ? '—' : Math.round(x).toLocaleString() + '円'; }
  function dayHTML() {
    var d = AN && AN.track && AN.track.day;
    if (!d || (!d.latest && !(d.recent && d.recent.length))) return '';
    var L = d.latest, r = d.recent && d.recent[0], h = '';
    if (L) h += '<p>' + dirPill(L.dir) + ' シカゴの日経平均先物 <strong>' + yenR(L.fut) + '</strong> は、' + esc(mdDate(L.base_date)) + 'の日経平均の終値 ' + yenR(L.base_close) + ' より <strong class="' + (L.gap > 0 ? 'up' : 'down') + '">' + sgnN(L.gap, 2, '%') + '</strong></p>' +
      '<p class="sub">過去19年(2008〜2026年)、先物の差がこの大きさの日は、その日の日経平均の終値の向きが約' + L.hist + '%当たりました(全体では約' + d.hist + '%。差が1%以上なら約9割)。差が小さい日は外れることも多い目安です。</p>';
    else if (r) h += '<p>' + esc(mdDate(r.eval_date)) + 'の日経平均 <strong class="' + (r.ret1 > 0 ? 'up' : 'down') + '">' + sgnN(r.ret1, 2, '%') + '</strong> ・ 朝の予想「' + esc(r.dir) + '」(先物の差 ' + sgnN(r.gap, 2, '%') + ')は <strong>' + (r.hit ? '的中' : '外れ') + '</strong></p><p class="sub">次の予想は明日の朝(日本の取引の前)に出ます。</p>';
    if (d.n) h += '<p class="sub">これまで ' + d.hit + ' / ' + d.n + ' 的中(' + d.pct + '%)</p>';
    return '<section class="brief ai-card"><h2>' + ico('target') + '今日の日経平均の向き<a class="h-r" href="#track">答え合わせ ›</a></h2>' + h + '</section>';
  }
  function dayTrackHTML(s) {
    var d = s && s.day;
    if (!d) return '';
    var rows = (d.recent || []).map(function (x) { return '<tr><td class="l">' + esc(mdDate(x.eval_date)) + '</td><td>' + (x.gap > 0 ? '↗ ' : '↘ ') + sgnN(x.gap, 2, '%') + '</td><td class="' + (x.ret1 > 0 ? 'up' : 'down') + '">' + sgnN(x.ret1, 2, '%') + (x.hit ? ' ○' : ' ×') + '</td></tr>'; }).join('');
    return '<section class="brief"><h2>' + ico('target') + '今日の日経平均の向き(先物から)</h2><div class="kstrip">' + rateTile('これまで', d) + rateTile('先物の差が1%以上', d.big && d.big.n ? {n: d.big.n, hit: d.big.hit, pct: Math.round(100 * d.big.hit / d.big.n)} : null) + '<div class="kv"><span class="kv-n">過去19年の検証</span><strong class="kv-v">' + d.hist + '%</strong><span class="kv-c">4628日</span></div></div>' +
      (rows ? '<div class="table-wrap"><table class="num"><thead><tr><th class="l">日</th><th>先物の差</th><th>日経平均</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="sub">まだ採点した日はありません。</p>') +
      '<p class="sub">○は的中、×は外れ。朝8時、シカゴの日経平均先物(円建て)の最後の値を前の日の日経平均の終値と比べ、上なら「上昇」、下なら「下落」と予想し、その日の終値で採点します。先物には前夜の米国株・為替・夜の間のニュースがまとめて映るため、2008〜2026年の検証では約78%当たりました(前夜のS&amp;P 500の向きだけでは約66%)。</p></section>';
  }
  function aheadHTML() {
    var c = AN && AN.ai && AN.ai.chief, h = dayHTML();
    if (c && c.forecast && (c.forecast.us || c.forecast.jp)) h += '<section class="brief ai-card"><h2>' + ico('target') + '次の5営業日の予想<a class="h-r" href="#track">答え合わせ ›</a></h2><dl class="qa">' + ['us', 'jp'].filter(function (m) { return c.forecast[m]; }).map(function (m) { return '<div><dt>' + MKT_NAME[m] + '</dt><dd><p>' + dirPill(c.forecast[m].dir) + '</p><p>' + fcReason(c.forecast[m]) + '</p>' + fcNote(c.forecast[m]) + '</dd></div>'; }).join('') + '</dl>' + '<p class="notice">' + (fcTrust(AN.track).ok ? '' : '<b>参考</b> ') + esc(fcTrust(AN.track).text) + '。方向より、値幅の予想を備えの目安にしてください。</p>' + (AN.track ? trackMini(AN.track) : '') + '</section>';
    if (c) {
      h += '<section><h2>' + ico('compass') + '見通し(深掘り分析)</h2><div class="dash"><div class="span-6"><h3 class="mini-h">数日〜2週間</h3><p>' + esc(c.outlook_short) + '</p><h3 class="mini-h">1〜3か月</h3><p>' + esc(c.outlook_mid) + '</p></div>' +
        '<div class="span-6">' + (c.change && c.change.length ? '<h3 class="mini-h">見解が変わる条件</h3><ul>' + c.change.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
        (c.watch && c.watch.length ? '<h3 class="mini-h">これから注目するもの</h3><ul class="watch-l">' + c.watch.map(function (x) { return '<li><strong>' + esc(x.what) + '</strong><span class="sub">' + esc(x.why) + '</span></li>'; }).join('') + '</ul>' : '') + '</div></div></section>';
    }
    h += eventOutlookSec();
    var cal = calendarHTML();
    if (cal) h += '<section><h2>' + ico('redo') + '近い日程</h2>' + cal + '</section>';
    return h;
  }
  function viewOutlook() {
    var h = '<div class="page-head"><h1>この先</h1><p class="page-q">この先どうなりやすいか</p><p class="lead">先行きをまとめた画面です。深掘り分析の5営業日の予想と見通し、近い日程、公的統計にもとづく7つの視点の見立て(バーリや空売り筋の懐疑的な目線を含む)。</p></div>';
    h += aheadHTML();
    if (!mkReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    var o = MK && K.mkt.outlook(MK);
    if (!o) {
      return h + '<section><h2>' + ico('pulse') + '7つの視点の見立ては準備中</h2><p>この画面は、毎朝のニュースBotが公的統計(FRED)から書き出す市場データを使います。公開版でBotが一度動いた後から、毎朝自動で見立てが更新されます。</p><div class="actions"><a class="btn" href="#lesson-outlook-method">見立ての作り方を学ぶ</a><a class="btn ghost" href="#lesson-short-sellers">バーリ・空売り筋の思考</a></div></section>' +
        '<section><h2>' + ico('grid') + '使う7つの視点</h2><ul class="lens-list">' + LENS_INFO.map(function (x) { return '<li><strong>' + x[0] + '</strong><span class="sub">' + x[1] + '</span><p>' + x[2] + '</p></li>'; }).join('') + '</ul></section>';
    }
    var reg = K.mkt.regime(MK);
    h += '<section><h2>' + ico('target') + '7つの視点の見立て<span class="h-r">' + esc(o.name) + ' ・ ' + esc(o.date) + '</span></h2><div class="verdicts">' + verdictBox(o.short, '短期') + verdictBox(o.mid, '中期') + '</div>' +
      '<p class="sub">確率は7つの視点の採点から置いた目安です。統計的に厳密な予測ではありません。</p>' + patchNote() + '</section>';
    var top = o.lenses.slice().sort(function (a, b) { return Math.abs(b.mid) + Math.abs(b.short) - Math.abs(a.mid) - Math.abs(a.short); }).filter(function (l) { return l.mid || l.short; }).slice(0, 3);
    var lt = [];
    lt.push(['pos', '今の位置', (reg ? '<p><strong>直近の値動き: ' + esc(reg.title) + '。</strong>' + esc(reg.text) + '</p>' : '') +
      (top.length ? '<p>いま相場を最も強く動かしている要因:</p><ol class="why">' + top.map(function (l) { return '<li><strong>' + esc(l.name) + '</strong>(' + esc(l.who) + ')— ' + esc(l.text) + '</li>'; }).join('') + '</ol>' : '<p>どの視点にも強い材料は出ておらず、相場は方向を探っています。</p>')]);
    lt.push(['bb', '弱気と強気', '<div class="dash"><div class="span-6 bear-card"><h3 class="mini-h down">弱気筋・空売り筋の見立て</h3>' + (o.bear.length ? '<ul>' + o.bear.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p class="sub">いまのデータからは、弱気筋が強く主張できる材料は多くありません。</p>') + '</div>' +
      '<div class="span-6 bull-card"><h3 class="mini-h up">強気筋の見立て</h3>' + (o.bull.length ? '<ul>' + o.bull.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p class="sub">いまのデータからは、強気筋が強く主張できる材料は多くありません。</p>') + '</div></div>']);
    lt.push(['lens', '視点ごとの採点', '<ul class="lens-list">' + o.lenses.map(function (l) {
      return '<li><div class="lens-h"><strong>' + esc(l.name) + '</strong><span class="sub">' + esc(l.who) + '</span><span class="lens-s">' + sigChip(l.short, '短期') + sigChip(l.mid, '中期') + '</span></div><p class="lens-m">' + esc(l.metric) + '</p><p>' + esc(l.text) + '</p>' + (lessonById[l.lesson] ? '<a class="sub" href="#lesson-' + l.lesson + '">考え方: ' + esc(lessonById[l.lesson].t) + ' ›</a>' : '') + '</li>';
    }).join('') + '</ul>']);
    lt.push(['burry', '過熱チェック ' + o.burry.n + '/4', '<ul class="froth">' + o.burry.items.map(function (x) { return '<li class="' + (x[1] ? 'on' : '') + '"><span class="fz">' + (x[1] ? '該当' : '—') + '</span><span>' + esc(x[0]) + '</span><em>' + esc(x[2]) + '</em></li>'; }).join('') + '</ul><p class="sub">3つ以上が重なると、懐疑派が警戒を強める環境。ただし「下がる理由」の蓄積であって、「下がり始めた合図」ではありません。行動はトレンドと信用の変化を待ちます。<a href="#lesson-short-sellers">詳しく</a></p>']);
    lt.push(['scen', 'シナリオと価格', '<ul class="scen">' + o.scenarios.map(function (x) { return '<li><div class="scen-h"><strong class="' + x.cls + '">' + x.name + '</strong><span class="scen-p">' + x.p + '%</span></div><div class="v-bar ' + x.cls + '"><i style="width:' + x.p + '%"></i></div><p>' + esc(x.text) + '</p><p class="sub">確認の条件: ' + esc(x.trigger) + '</p></li>'; }).join('') + '</ul>']);
    lt.push(['chg', '変わる条件', '<ul>' + o.changes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>']);
    if (o.jp) lt.push(['jp', '日本株への影響', '<p>' + esc(o.jp.text) + '</p>']);
    h += '<section><h2>' + ico('grid') + '7つの視点の中身</h2>' + tabs('lens', lt) + '</section>';
    h += '<section class="ai-card"><h2>' + ico('chat') + 'プロのアナリストとしての分析</h2><p class="sub">上の採点と数値を材料に、AIがプロのトレーダー兼アナリストの目線で、原因・弱気筋と強気筋の見方・シナリオ・日本株への影響・動き方まで詳しく書きます。</p><div class="actions"><button type="button" class="btn" id="ol-run">' + (olAI.state === 'done' ? 'もう一度分析する' : '詳しく分析してもらう') + '</button><button type="button" class="btn ghost" data-ask="今日の相場の見立てについて、バーリのような空売り筋が今いちばん警戒しているのは何か、具体的に教えて">質問で深掘りする</button></div><div id="ol-ai"></div></section>';
    h += '<p class="disclaimer">この見立ては公的統計の数値から規則にもとづいて組み立てた学習用の分析で、将来の値動きを保証するものではありません。個別株の決算、出来高、相場の幅、オプションの売買動向は含まれていません。売買の判断はご自身で行ってください。</p>';
    return h;
  }

  /* ================= 画面: なぜ動いたか(深掘り分析) ================= */
  var whyH = 'c1';
  var WHY_ROLES = [['macro', 'マクロ・金利', 'pulse'], ['sector', 'セクター・資金の流れ', 'grid'], ['world', '世界情勢・ニュース', 'flow'], ['bear', '弱気筋(バーリ・空売り筋)', 'shield'], ['bull', '強気筋(トレンド・需給)', 'target'], ['flow', '需給・ポジション', 'person'], ['strategy', '売買戦略とリスク管理', 'shield']];
  function anName(id) {
    if (/^N\d+$/.test(id)) return 'ニュース' + id.slice(1);
    var lb = AN.ai && AN.ai.labels; if (lb && lb[id]) return lb[id];
    var f = AN.features && AN.features[id]; if (f) return f.name;
    var s = (AN.signals || []).filter(function (x) { return x.id === id; })[0]; return s ? s.name : id;
  }
  function evChips(ev) { return ev && ev.length ? '<div class="ev">' + ev.slice(0, 6).map(function (e) { return /^N\d+$/.test(e) ? '<a class="ev-c" href="#why-news" data-news="' + e + '">' + esc(anName(e)) + '</a>' : '<span class="ev-c">' + esc(anName(e)) + '</span>'; }).join('') + '</div>' : ''; }
  /* 2026-12-21: 取引時間外(週末・夜間)の重要ニュース。前回の見解を使い回す朝に、その後に出た出来事をまとめたもの */
  function offhoursHTML() {
    var o = AN && AN.ai && AN.ai.reused_from && AN.ai.offhours;
    if (!o || !o.items || !o.items.length) return '';
    return '<section class="brief ai-card"><h2>' + ico('pulse') + '前回の分析の後に出た重要ニュース<span class="h-r sub">' + esc(o.since.slice(5, 16).replace('-', '/').replace('T', ' ')) + ' 以降</span></h2>' +
      (o.headline ? '<p class="why-head">' + esc(o.headline) + '</p>' : '') +
      '<ol class="nw-kp">' + o.items.map(function (x) {
        return '<li><b>' + esc(x.title) + '</b>' + (x.sectors && x.sectors.length ? ' ' + x.sectors.map(function (t) { return '<span class="pill flat">' + esc(t) + '</span>'; }).join(' ') : '') +
          '<p class="kp-detail">' + esc(x.what) + '</p>' + (x.why ? '<p class="sub"><b>なぜ効くか:</b> ' + esc(x.why) + '</p>' : '') + (x.effect ? '<p class="sub"><b>影響:</b> ' + esc(x.effect) + '</p>' : '') + srcLinks(x.sources) + '</li>';
      }).join('') + '</ol>' + (o.jp_today ? '<p><b>' + (!o.jp_date || o.jp_date === String(o.updated).slice(0, 10) ? '今日の日本株' : '次の日本株の取引(' + esc(mdDate(o.jp_date)) + ')') + ':</b> ' + esc(o.jp_today) + '</p>' : '') +
      '<p class="sub">市場が閉まっている間(週末・夜間)に3社以上が報じた出来事を、AIがまとめました。上の分析の見解は前回の取引のもので、この出来事はまだ入っていません。</p></section>';
  }
  /* 夕方の更新(日本の部分を今日の取引で書き直したもの)が、今表示している日本の数字と同じ日か */
  function eveningNow() {
    var e = AN.ai && AN.ai.evening;
    return !!(e && AN.asof && e.asof_jp === AN.asof.jp && AN.ai.chief);
  }
  function dirPill(d) { return '<span class="pill ' + (d === '上昇' ? 'up' : d === '下落' ? 'down' : 'flat') + '">' + esc(d || 'もみ合い') + '</span>'; }
  function wpct(x, unit) { if (x == null) return '—'; return unit === 'bp' ? (x > 0 ? '+' : '') + Math.round(x) + 'bp' : (x > 0 ? '+' : '') + x.toFixed(2) + '%'; }
  function heatBg(z) { if (z == null) return 'var(--tile)'; var a = Math.min(Math.abs(z) / 2.5, 1) * 0.5 + 0.06; return z >= 0 ? 'rgba(95, 211, 160, ' + a.toFixed(2) + ')' : 'rgba(255, 127, 115, ' + a.toFixed(2) + ')'; }
  function heatGrid(group) {
    var z = 'z' + whyH.slice(1), rs = 'rs' + whyH.slice(1);
    var xs = Object.keys(AN.features).map(function (k) { return AN.features[k]; }).filter(function (f) { return f.group === group; })
      .sort(function (a, b) { return (b[whyH] == null ? -99 : b[whyH]) - (a[whyH] == null ? -99 : a[whyH]); });
    return '<div class="heat">' + xs.map(function (f) {
      return '<div class="heat-t" style="background:' + heatBg(f[z]) + '" title="ふだんの値動きの ' + (f[z] == null ? '—' : Math.abs(f[z]).toFixed(1)) + ' 倍"><span class="heat-n">' + esc(f.name) + '</span><span class="heat-v">' + wpct(f[whyH]) + '</span>' + (f[rs] != null ? '<span class="heat-r">対指数 ' + wpct(f[rs]) + '</span>' : '') + (f.stale && whyH === 'c1' ? '<span class="heat-r">データ遅れ</span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function sigRow(s) {
    var z = s['z' + whyH.slice(1)], v = s[whyH], w = z == null ? 0 : Math.min(Math.abs(z) / 3, 1) * 50;
    return '<li><div class="sig-h"><strong>' + esc(s.name) + '</strong><span class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + wpct(v) + '</span></div>' +
      '<div class="sig-bar"><i class="' + (v >= 0 ? 'pos' : 'neg') + '" style="width:' + w + '%"></i></div><p class="sub">' + esc(s.meaning) + (z != null && Math.abs(z) >= 1.5 ? ' <strong class="hot">ふだんの' + Math.abs(z).toFixed(1) + '倍の動き</strong>' : '') + '</p></li>';
  }
  function crossTable(groups) {
    var xs = Object.keys(AN.features).map(function (k) { return AN.features[k]; }).filter(function (f) { return groups.indexOf(f.group) >= 0 && f.group !== 'us' && f.group !== 'jp'; });
    return '<div class="table-wrap"><table class="num"><thead><tr><th>市場</th><th>水準</th><th>1日</th><th>5日</th><th>20日</th></tr></thead><tbody>' + xs.map(function (f) {
      var lv = f.unit === 'bp' ? f.last.toFixed(2) + '%' : f.last >= 1000 ? Math.round(f.last).toLocaleString('ja-JP') : f.last.toFixed(2);
      return '<tr><td>' + esc(f.name) + '</td><td>' + lv + '</td>' + ['c1', 'c5', 'c20'].map(function (k) { var v = f[k], col = f.group !== 'cross' && f.sym !== 'TLT'; return '<td class="' + (!col ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + wpct(v, f.unit) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  }
  function contribInner(c, title, gapName) {
    if (!c) return '';
    var h = whyH === 'c1' ? 'd1' : 'd5', d = c[h]; if (!d) return '';
    var items = d.items.filter(function (x) { return x.contrib != null && Math.abs(x.contrib) >= 0.01; }).slice(0, 6);
    var mx = Math.max.apply(null, items.map(function (x) { return Math.abs(x.contrib); }).concat([Math.abs(d.gap), 0.01]));
    return '<div class="span-6"><h3 class="mini-h">' + esc(title) + '<span class="sub mini-s">' + (h === 'd1' ? '1日' : '5日') + '</span></h3><p class="sub">' + esc(gapName) + ' <strong class="' + (d.gap > 0 ? 'up' : d.gap < 0 ? 'down' : '') + '">' + (d.gap > 0 ? '+' : '') + d.gap.toFixed(2) + 'pt</strong> のうち、各銘柄の寄与(推定)</p><ul class="sigs">' +
      items.map(function (x) {
        var w = Math.abs(x.contrib) / mx * 50;
        return '<li><div class="sig-h"><strong>' + esc(x.name) + ' <span class="sub">' + wpct(x.ret) + '</span></strong><span class="' + (x.contrib > 0 ? 'up' : 'down') + '">' + (x.contrib > 0 ? '+' : '') + x.contrib.toFixed(2) + 'pt</span></div><div class="sig-bar"><i class="' + (x.contrib >= 0 ? 'pos' : 'neg') + '" style="width:' + w + '%"></i></div></li>';
      }).join('') + '</ul></div>';
  }
  function moversInner() {
    var mv = AN.movers || []; if (!mv.length) return '';
    return '<p class="sub">その日に大きく動いた、時価総額500億ドル以上の米国株(1日)。同じ業種がそろって動いた日は、その業種全体に材料が出ています。</p><div class="table-wrap"><table class="num"><thead><tr><th class="l">銘柄</th><th>騰落</th><th>時価総額</th><th></th></tr></thead><tbody>' +
      mv.map(function (m) { return '<tr><td class="l"><strong>' + esc(m.sym) + '</strong> <span class="sub">' + esc(m.name) + '</span></td><td class="' + (m.chg > 0 ? 'up' : 'down') + '">' + wpct(m.chg) + '</td><td>' + (m.cap_b >= 1000 ? (m.cap_b / 1000).toFixed(1) + '兆' : m.cap_b * 10 + '億') + 'ドル</td><td>' + (m.earnings ? '<span class="pill warn">決算</span>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="sub">小型株の急騰・急落は指数の説明に使えないため外しています。</p>';
  }
  function approxNote() {
    var ap = (AN.quality && AN.quality.approx) || {}, ks = Object.keys(ap);
    return ks.length ? anName(ks[0]) + (ks.length > 1 ? 'など' + ks.length + '銘柄' : '') + 'の ' + ap[ks[0]].map(function (d) { return d.slice(5).replace('-', '/'); }).join('・') + ' は、取得元の日足が空だったため1時間足からの概算です(引けの売買を含まず、わずかにずれることがあります)。' : '';
  }
  function qualityLine() {
    var q = AN.quality; if (!q) return '';
    var st = Object.keys(q.stale || {}), ck = q.checks || [];
    return '<p class="sub dq">米国 ' + esc((q.expected_us || '').slice(5).replace('-', '/')) + ' ・ 日本 ' + esc((q.expected_jp || '').slice(5).replace('-', '/')) + ' の終値 ・ ' +
      (q.missing && q.missing.length ? '取れなかった銘柄 ' + esc(q.missing.join(', ')) + ' ・ ' : '全銘柄取得 ・ ') +
      (st.length ? '遅れ ' + esc(st.join(', ')) + '(1日の値は出していません) ・ ' : '遅れなし ・ ') +
      ck.map(function (c) { return esc(c.name) + 'の照合 ' + (c.ok ? 'OK' : 'ずれあり(' + c.a + ' / ' + c.b + ')'); }).join(' ・ ') + '</p>' +
      (approxNote() ? '<p class="sub dq">' + esc(approxNote()) + '</p>' : '');
  }
  var CH_ICON = { '現象': '①', 'きっかけ': '②', '下地': '③', '増幅': '④', '根本の原因': '⑤' };
  function chainHTML(ch, open) {
    if (!ch || !ch.length) return '';
    return '<details class="chain"' + (open ? ' open' : '') + '><summary>なぜ? を根本までたどる(' + ch.length + '段)</summary><ol class="chain-l">' + ch.map(function (x) {
      return '<li class="k-' + esc(x.kind) + '"><div class="chain-h"><span class="chain-k">' + (CH_ICON[x.kind] || '') + ' ' + esc(x.kind) + '</span><span class="pill ' + (x.status === '推測' ? 'warn' : 'flat') + '">' + esc(x.status) + '</span></div><p>' + esc(x.text) + '</p>' + evChips(x.evidence) + '</li>';
    }).join('') + '</ol></details>';
  }
  /* 2026-12-12: 「なぜ」を重ねた掘り下げ。層(引き金 → 仕組み → 土台 → 環境)ごとに色分けし、下の層ほど長く続く原因 */
  var WHY_NOTE = { '引き金': 'その日の出来事', '仕組み': '売り買いが広がる市場の仕組み', '土台': '経済の構造(利益・資金・金利)', '環境': '政策と大きな流れ' };
  function whyHTML(w) {
    if (!w || !w.length) return '';
    var lay = [];
    w.forEach(function (x) { if (lay.indexOf(x.layer) < 0) lay.push(x.layer); });
    return '<details class="chain why-ladder" open><summary>「なぜ?」を重ねて構造までたどる(' + w.length + '回)</summary>' +
      '<p class="sub">上ほどその日だけの出来事、下ほど長く続く構造です。層: ' + lay.map(function (l) { return esc(l) + '(' + esc(WHY_NOTE[l] || '') + ')'; }).join(' → ') + '</p><ol class="chain-l">' +
      w.map(function (x) {
        return '<li class="why-' + esc(x.layer) + '"><div class="chain-h"><span class="chain-k">' + esc(x.layer) + '</span><span class="pill ' + (x.status === '推測' ? 'warn' : 'flat') + '">' + esc(x.status) + '</span></div>' +
          '<p class="why-q"><b>Q. ' + esc(x.q) + '</b></p><p>' + esc(x.a) + '</p>' + evChips(x.evidence) + '</li>';
      }).join('') + '</ol></details>';
  }
  function typesHTML() {
    var ty = AN.structure && AN.structure.types; if (!ty || !ty.length) return '';
    if (ty.length === 1 && ty[0].type === 'はっきりした型なし') return '<h3 class="mini-h">動きの型<span class="sub mini-s">直近5日・データの判定(AIを使わない計算)</span></h3><p class="sub">はっきりした型はありません。' + esc((ty[0].evidence || [])[0] || '') + '</p>';   // 証拠が弱い日は割合を出さない
    return '<h3 class="mini-h">動きの型<span class="sub mini-s">直近5日・データの判定(AIを使わない計算)</span></h3><ul class="types">' +
      ty.map(function (t) { return '<li><div class="cause-h"><strong>' + esc(t.type) + '</strong><span class="cause-w">' + t.share + '%</span></div><div class="wbar"><i style="width:' + t.share + '%"></i></div><details class="chain"><summary>データの証拠(' + t.evidence.length + '件)</summary><ul class="ev-list">' + t.evidence.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></details></li>'; }).join('') + '</ul>';
  }
  /* 2026-12-11: 主因ごとの裏取り(データの実際の向きとニュースの本文で確かめた結果) */
  function checkNote(k) {
    if (!k || !k.verdict) return '';
    var bad = k.verdict === 'データと食い違い', weak = k.verdict === '根拠が薄い' || k.verdict === 'ニュースだけ';
    return '<p class="sub check-v"><span class="pill ' + (bad ? 'down' : weak ? 'flat' : 'up') + '">裏取り: ' + esc(k.verdict) + '</span>' +
      (k.notes && k.notes.length ? ' ' + k.notes.map(esc).join(' / ') : weak ? ' データで確かめられていない要因です。割り引いて読んでください。' : '') + '</p>' +
      (k.basis ? '<p class="sub check-v">報道と値動きの照合: ' + esc(k.basis) + '</p>' : '');
  }
  function mktInner(m) {
    if (!m) return '';
    var rest = (m.summary || '').slice(firstS(m.summary).length).trim(), seen = {};   // 最初の1文は「今日の要点」に出しているので繰り返さない
    return (rest ? '<p class="mkt-sum">' + esc(rest) + '</p>' : '') + '<ol class="causes">' + (m.causes || []).map(function (c) {
      return '<li><div class="cause-h"><strong>' + esc(c.title) + '</strong><span class="cause-w">' + c.weight + '%</span></div><div class="wbar"><i style="width:' + c.weight + '%"></i></div><p>' + esc(c.explain) + '</p>' + checkNote(c.check) + evChips(c.evidence) + chainHTML(c.chain) + '</li>';
    }).join('') + '</ol>';
  }
  function ruleList(list) {
    return list && list.length ? '<ol class="why">' + list.map(function (r) { return '<li><strong>' + esc(r.title) + '</strong> <span class="pill ' + (r.side === '上昇要因' ? 'up' : r.side === '下落要因' ? 'down' : 'flat') + '">' + esc(r.side) + '</span><br>' + esc(r.text) + '</li>'; }).join('') + '</ol>' : '<p class="sub">ふだんより大きな動きは見つかりませんでした。</p>';
  }

  /* ---------- 市場の画面で共通に使う部品(整理の方針は learn/DESIGN_PROMPT.md) ---------- */
  var TAB = {};
  /* タブ: items = [[id, 名前, 中身のHTML]]。中身が空のものは出さない。開いているタブだけ描く */
  function tabs(key, items) {
    items = items.filter(function (x) { return x && x[2]; });
    if (!items.length) return '';
    var cur = TAB[key]; if (!items.some(function (x) { return x[0] === cur; })) cur = items[0][0];
    return '<div class="tabs" role="tablist">' + items.map(function (x) { var on = x[0] === cur; return '<button type="button" role="tab" aria-selected="' + on + '" data-tab="' + key + ':' + x[0] + '" class="' + (on ? 'on' : '') + '">' + esc(x[1]) + '</button>'; }).join('') +
      '</div><div class="tab-p" role="tabpanel">' + items.filter(function (x) { return x[0] === cur; })[0][2] + '</div>';
  }
  /* 折りたたみ: 詳細の層 */
  function fold(icon, title, sub, body, id) {
    return body ? '<details class="panel fold"' + (id ? ' id="' + id + '"' : '') + '><summary>' + ico(icon) + '<span><strong>' + esc(title) + '</strong>' + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</span></summary><div class="fold-b">' + body + '</div></details>' : '';
  }
  /* 長い段落を文ごとの箇条書きに(読みやすさのため。文はそのまま) */
  function bullets(t) {
    var xs = String(t || '').split('。').map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return x + '。'; });
    return xs.length > 2 ? '<ul class="bl">' + xs.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p>' + esc(t) + '</p>';
  }
  function firstS(t) { if (!t) return ''; var i = t.indexOf('。'); return i < 0 ? t : t.slice(0, i + 1); }
  function mdDate(d) { return d ? d.slice(5).replace('-', '/') : ''; }
  /* 指数ごとの規則の判定の札(需給と戦略の判定を、どの画面でも同じ形で出す) */
  function stratTiles() {
    var S = AN.strategy || {};
    var ks = ['us', 'jp'].filter(function (k) { return S[k] && S[k].rule; });
    if (!ks.length) return '';
    return '<div class="stiles">' + ks.map(function (k) {
      var v = S[k], inv = v.rule.position === 100, c = v.caution || {};
      return '<div class="stile ' + (inv ? 'up' : 'down') + '"><span class="kv-n">' + esc(v.name) + ' ・ 月末の規則</span><strong>' + (inv ? '投資' : '待機') + '</strong>' +
        '<span class="sub">200日平均から ' + sgnN(v.now_vs_200, 2, '%') + (v.flip_watch ? ' ・ <b class="hot">月末に「' + (inv ? '待機' : '投資') + '」へ変わる可能性</b>' : '') + '</span>' +
        '<span class="sub">注意の度合い <b class="' + (/高/.test(c.level) ? 'down' : 'up') + '">' + esc(c.level || '—') + '</b> ・ ' + esc(c.size || '') + '</span></div>';
    }).join('') + '</div>';
  }

  /* ================= 画面: 見立ての答え合わせ ================= */
  var MKT_NAME = { us: 'S&P 500', jp: '日経平均' };
  function rateTile(label, r) {
    return '<div class="kv"><span class="kv-n">' + esc(label) + '</span><strong class="kv-v">' + (r && r.n ? r.pct + '%' : '—') + '</strong><span class="kv-c">' + (r && r.n ? r.hit + ' / ' + r.n + ' 的中' : 'まだ採点なし') + '</span></div>';
  }
  /* 比べる基準: 考えずに毎回同じ答えを出した場合の的中率。予想がこれを上回って初めて見立てに意味がある */
  function baseHTML(s) {
    var b = s && s.baseline, a = s && s.all;
    if (!b || !b.majority || !a || !a.n) return '';
    var mo = b.momentum || {}, edge = b.edge;
    var verdict = a.n < 20 ? '採点がまだ' + a.n + '件なので、差は偶然の範囲です(20件を超えると比べられるようになります)。'
      : edge > 0 ? '予想は基準を' + edge + 'ポイント上回っています。' : edge < 0 ? '予想は基準を' + Math.abs(edge) + 'ポイント下回っています。方向の読みの根拠を見直す時です。' : '予想は基準と同じです。';
    return '<div class="kstrip">' + rateTile('基準: 毎回「上昇」', b.always_up) + rateTile('基準: 毎回「' + b.majority.dir + '」', b.majority) + rateTile('基準: 勢いが続く', mo) + '</div>' +
      '<p class="sub">比べる基準は、考えずに毎回同じ答えを出した場合の的中率です。もみ合いの幅が狭いので、毎回「上昇」でもかなり当たります。予想の的中率がこれを上回って初めて、見立てに意味があると言えます。' + verdict + '</p>';
  }
  /* 2026-12-08: 予想はAIの見立てを過去25年の統計で補正したもの。統計の割合と、補正で変わった時は元の見立てを出す */
  /* 2026-12-10: 値幅の予想(約7割・約9割の確率で入る範囲)。方向より当たる */
  function fmtIdx(v) { return v == null ? '—' : Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 0 }); }
  function rangeNote(f) {
    var r = f && f.range;
    if (!r || r.p68 == null) return '';
    return '<p class="fc-range"><b>値幅の予想</b> 約7割の確率で ' + fmtIdx(r.lo) + '〜' + fmtIdx(r.hi) + '(±' + r.p68 + '%)<span class="sub"> ・ 約9割で ' + fmtIdx(r.lo90) + '〜' + fmtIdx(r.hi90) + '(±' + r.p90 + '%)</span></p>';
  }
  function fcNote(f) {
    if (!f || !f.prior) return rangeNote(f);
    var p = f.prior;
    return rangeNote(f) + '<p class="sub">過去の同じ形の相場(' + esc(p.shape || '') + '、' + p.n + '回)の5営業日後: 上昇 ' + p['上昇'] + '% ・ 下落 ' + p['下落'] + '% ・ もみ合い ' + p['もみ合い'] + '%' +
      (f.ai_dir && f.ai_dir !== f.dir ? '。AIの見立て「' + esc(f.ai_dir) + '」を統計で補正しました' : '') + '</p>';
  }
  function fcReason(f) { return (f.ai_dir && f.ai_dir !== f.dir ? '<span class="sub">AIの見立て「' + esc(f.ai_dir) + '」の根拠: </span>' : '') + esc(f.reason || ''); }
  function aiDirNote(x) { return x.ai_dir && x.ai_dir !== x.dir ? '<span class="sub">(AIの見立ては「' + esc(x.ai_dir) + '」→統計で補正)</span>' : ''; }
  /* 2026-12-10: 過去25年の前向きの検証(毎年その年より前だけで学んで当てた)の成績。今の成績を比べる物差し */
  function benchHTML(s) {
    var b = s && s.bench, rg = s.range || {}, r9 = s.range90 || {};
    if (!b || !b.us) return '';
    return '<h3 class="mini-h">値幅の予想(約7割・約9割の確率で入る範囲)</h3><div class="kstrip">' + rateTile('7割の幅', rg) + rateTile('9割の幅', r9) + '</div>' +
      '<h3 class="mini-h">過去25年の検証での成績(物差し)</h3><div class="table-wrap"><table class="num"><thead><tr><th class="l"></th><th>S&amp;P 500</th><th>日経平均</th></tr></thead><tbody>' +
      [['方向(統計で予想)', 'dir'], ['方向(毎回「上昇」)', 'always_up'], ['値幅 約7割の幅', 'range68'], ['値幅 約9割の幅', 'range90'], ['5回続けて外れる割合', 'miss5']].map(function (r) { return '<tr><td class="l">' + r[0] + '</td><td>' + b.us[r[1]] + '%</td><td>' + b.jp[r[1]] + '%</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="sub">2008〜2026年の毎年を、その年より前のデータだけで予想して採点しました。5営業日後の方向は、VIX・金利・ドル円・200日平均からの距離・他の市場・曜日などをどう組み合わせても、毎回「上昇」と答える約45%を超えられませんでした。方向の予想は5回続けて外れることも4回に1回ほどあります。一方、どのくらい動くか(値幅)はよく当たり、約7割の幅には実際に約7割が入っています。方向は確率の目安として、値幅は備えの目安として使ってください。</p>';
  }
  function trackMini(s) {
    if (!s) return '';
    var a = s.all || {};
    var rg = s.range || {};
    return '<p>' + (a.n ? '方向の的中 <strong>' + a.hit + ' / ' + a.n + '</strong>(' + a.pct + '%)' : 'まだ採点した予想はありません') + (rg.n ? ' ・ 値幅の的中 <strong>' + rg.hit + ' / ' + rg.n + '</strong>' : '') + ' ・ 判定待ち ' + (s.pending || 0) + '件</p>' +
      (s.lessons && s.lessons.length ? '<p class="sub">最新の教訓: ' + esc(s.lessons[0].lesson) + '</p>' : '');
  }
  /* 分析の記録(memory.py が毎回積み上げ、規則で分析した結果。analysis.json の memory) */
  function memoryHTML() {
    var m = AN && AN.memory;
    if (!m || !m.n) return '<section><h2>' + ico('redo') + '分析の記録</h2><p>毎回の分析の要点を1取引日1件で積み上げ、続いている構造・テーマの移り変わり・主導役・前回からの変化を分析します。次の更新から記録が始まります。</p></section>';
    var h = '', tn = m.type_now || {};
    h += '<section class="brief"><h2>' + ico('flow') + '続いている構造<span class="h-r sub">記録 ' + m.n + '件(' + esc(mdDate(m.from)) + '〜' + esc(mdDate(m.to)) + ')</span></h2>' +
      (tn.type ? '<p class="why-head small">動きの型「' + esc(tn.type) + '」が首位で ' + tn.streak + '件続いています</p>' : '') +
      (m.types20 && m.types20.length ? '<h3 class="mini-h">直近' + Math.min(m.n, 20) + '件の動きの型(平均の割合)</h3><ul class="types types-s">' + m.types20.map(function (t) { return '<li><div class="cause-h"><strong>' + esc(t.type) + '</strong><span class="cause-w">' + t.avg + '% ・ ' + t.days + '件</span></div><div class="wbar"><i style="width:' + t.avg + '%"></i></div></li>'; }).join('') + '</ul>' : '') +
      (m.regime_days ? '<p class="sub">今の規則の判定と注意の度合いが続いている件数: ' + Object.keys(m.regime_days).map(function (k) { return MKT_NAME[k] + ' ' + m.regime_days[k] + '件'; }).join(' ・ ') + '</p>' : '') + '</section>';
    if (m.changes && m.changes.length) h += '<section><h2>' + ico('redo') + '前回から変わったこと<span class="h-r sub">' + esc(mdDate(m.prev_date)) + ' → ' + esc(mdDate(m.to)) + '</span></h2><ul>' + m.changes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>';
    var th = (m.themes || []);
    if (th.length) h += '<section><h2>' + ico('chat') + 'テーマの移り変わり</h2><p class="sub">見出し・根本の原因・主因に出た回数(直近10件とその前の10件)。増えているテーマは相場の関心が集まりつつあるもの、続いているテーマは構造になっているものです。</p><div class="table-wrap"><table class="num"><thead><tr><th class="l">テーマ</th><th>直近</th><th>その前</th><th class="l">動き</th></tr></thead><tbody>' +
      th.map(function (x) { return '<tr><td class="l">' + esc(x.theme) + '</td><td>' + x.recent + ' / ' + x.n_recent + '</td><td>' + x.before + '</td><td class="l ' + (/増え|新しく/.test(x.trend) ? 'up' : /減っ|消え/.test(x.trend) ? 'down' : '') + '">' + esc(x.trend) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    var ld = m.leaders || {};
    var ldl = function (g, nm) { var x = ld[g]; if (!x || !x.top || !x.top.length) return ''; return '<div class="span-6"><h3 class="mini-h">' + nm + '</h3><p><span class="up">上位の常連:</span> ' + x.top.map(function (y) { return esc(y[0]) + ' ' + y[1] + '回'; }).join('、') + '</p><p><span class="down">下位の常連:</span> ' + (x.bottom || []).map(function (y) { return esc(y[0]) + ' ' + y[1] + '回'; }).join('、') + '</p></div>'; };
    if (ld.us || ld.jp) h += '<section><h2>' + ico('grid') + '主導役は続いているか<span class="h-r sub">直近10件で上位3・下位3に入った回数</span></h2><div class="dash">' + ldl('us', '米国') + ldl('jp', '日本') + '</div><p class="sub">同じ業種が何度も上位に入るなら続く流れ(構造)、毎回入れ替わるなら一時的な資金の移動と読みます。</p></section>';
    if (m.by_type && m.by_type.length) h += '<section><h2>' + ico('target') + '動きの型ごとの予想の成績</h2><ul>' + m.by_type.map(function (x) { return '<li>' + esc(x.type) + ': ' + x.hit + ' / ' + x.n + ' 的中(' + x.pct + '%)</li>'; }).join('') + '</ul><p class="sub">どんな相場の時に見立てが外れやすいかを示します。外れやすい型の日は、チーフに慎重さを求めます。</p></section>';
    var tl = m.timeline || [];
    if (tl.length) h += '<section><h2>' + ico('doc') + '分析の記録(新しい順)</h2><div class="table-wrap"><table class="num mem-t"><thead><tr><th class="l">日付</th><th class="l">見出し</th><th class="l">動きの型</th><th>S&amp;P 500</th><th>日経平均</th><th class="l">5営業日の予想</th></tr></thead><tbody>' +
      tl.map(function (t) { var f = t.forecast || {}; return '<tr><td class="l">' + esc(mdDate(t.date)) + '</td><td class="l">' + esc(t.headline || '—') + '</td><td class="l">' + esc(t.type || '—') + '</td><td class="' + (t.spy_c1 > 0 ? 'up' : t.spy_c1 < 0 ? 'down' : '') + '">' + sgnN(t.spy_c1, 2, '%') + '</td><td class="' + (t.n225_c1 > 0 ? 'up' : t.n225_c1 < 0 ? 'down' : '') + '">' + sgnN(t.n225_c1, 2, '%') + '</td><td class="l">米 ' + esc(f.us || '—') + ' ・ 日 ' + esc(f.jp || '—') + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    return h;
  }
  function viewTrack() {
    var h = '<div class="page-head"><h1>記録と答え合わせ</h1><p class="page-q">これまでの分析から何が続き、何が変わり、予想は当たったか</p><p class="lead">毎回の分析の要点を1取引日1件で積み上げ、記録全体から「続いている構造」「テーマの移り変わり」「主導役の持続」「前回からの変化」を分析します。チーフが出した次の5営業日の予想は終値で採点し、理由を考察します。どちらも次の分析に渡し、続いている流れが構造的か一時的かを判断させています。</p></div>';
    h += healthHTML();
    if (anReady) h += memoryHTML();
    if (!trkReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    var items = (TRK && TRK.items) || [], s = (TRK && TRK.summary) || {};
    if (!items.length) return h + '<section><h2>' + ico('redo') + 'まだ記録がありません</h2><p>次の分析から予想の保存が始まり、5営業日後に最初の採点が出ます。採点は、5営業日後の終値の騰落が「もみ合いの幅」(ふだんの1日の値動き × √5 × 0.25)を超えたかで判定します。</p></section>';
    var bm = s.by_market || {}, bc = s.by_conf || {};
    h += dayTrackHTML(s);
    h += '<section class="brief"><h2>' + ico('target') + '予想の成績</h2><div class="kstrip">' + rateTile('全体', s.all) + rateTile('米国(S&P 500)', bm.us) + rateTile('日本(日経平均)', bm.jp) + rateTile('直近20件', s.recent20) + rateTile('確信度「高」', bc['高']) + '</div>' +
      (s.ai_only && s.ai_only.n ? '<div class="kstrip">' + rateTile('補正前のAIだけ', s.ai_only) + rateTile('統計だけ', s.prior_only) + (s.carry_only && s.carry_only.n ? rateTile('前夜の米国だけ', s.carry_only) : '') + '</div><p class="sub">12/8から、AIの見立てを過去25年の同じ形の相場の統計で補正して予想にしています。12/15からは、日本の予想で前夜の米国の動きの持ち越し分(S&amp;P 500 × 0.6)が、もみ合いの幅を超えた時はその向きを答えます(過去19年の検証で的中率が上がったため)。12/21からは、シカゴの日経平均先物と前の日の終値の差が、もみ合いの幅を下回った時は「下落」、それ以外は「上昇」と答えます(過去19年の検証で5営業日後の的中が 47% → 53%、19年すべてで上回ったため)。補正前のAIだけ・統計だけ・前夜の米国だけで答えた場合の成績も比べています。</p>' : '') +
      baseHTML(s) + benchHTML(s) +
      (s.kinds && Object.keys(s.kinds).length ? '<p class="sub">結果の内訳: ' + Object.keys(s.kinds).map(function (k) { return esc(k) + ' ' + s.kinds[k]; }).join(' ・ ') + '</p>' : '') + '</section>';
    if (s.lessons && s.lessons.length) h += '<section><h2>' + ico('book') + '次の分析に渡している教訓</h2><ul class="lessons">' + s.lessons.map(function (l) { return '<li><span class="pill ' + (l.hit ? 'up' : 'down') + '">' + (l.hit ? '的中' : '外れ') + '</span> ' + esc(l.lesson) + ' <span class="sub">(' + esc(mdDate(l.date)) + ' ' + esc(MKT_NAME[l.market] || '') + ')</span></li>'; }).join('') + '</ul></section>';
    var pend = items.filter(function (x) { return x.status === 'pending'; }).reverse();
    if (pend.length) h += '<section><h2>' + ico('compass') + '判定待ちの予想<span class="h-r">' + pend.length + '件</span></h2><ul class="track-l">' + pend.map(function (x) {
      return '<li><div class="tr-h"><b>' + esc(mdDate(x.base_date)) + ' ' + esc(MKT_NAME[x.market]) + '</b> 予想 ' + dirPill(x.dir) + aiDirNote(x) + '<span class="sub">確信度 ' + esc(x.confidence || '—') + ' ・ もみ合いの幅 ±' + (x.band == null ? '—' : x.band) + '%' + (x.remaining ? ' ・ あと' + x.remaining + '営業日' : '') + '</span></div>' + rangeNote(x) + (x.reason ? '<p>' + fcReason(x) + '</p>' : '') + '</li>';
    }).join('') + '</ul></section>';
    var ev = items.filter(function (x) { return x.status === 'evaluated'; }).reverse();
    if (ev.length) h += '<section><h2>' + ico('redo') + '採点済み<span class="h-r">' + ev.length + '件</span></h2><ul class="track-l">' + ev.map(function (x) {
      var rf = x.reflection || {};
      return '<li class="' + (x.hit ? 'hit' : 'miss') + '"><div class="tr-h"><span class="pill ' + (x.hit ? 'up' : 'down') + '">' + (x.hit ? '的中' : '外れ') + '</span><b>' + esc(mdDate(x.base_date)) + ' ' + esc(MKT_NAME[x.market]) + '</b> 予想 ' + dirPill(x.dir) + aiDirNote(x) + ' → 実際 ' + dirPill(x.actual) + ' <span class="' + (x.ret5 > 0 ? 'up' : x.ret5 < 0 ? 'down' : '') + '">' + wpct(x.ret5) + '</span><span class="sub">(' + esc(mdDate(x.eval_date)) + 'まで ・ 幅 ±' + x.band + '%)</span></div>' +
        (x.range_hit != null ? '<p class="sub">値幅の予想 ±' + x.range.p68 + '% → ' + (x.range_hit ? '<b class="up">範囲内</b>' : (x.range90_hit ? '約7割の幅を超え、約9割の幅の内' : '<b class="down">約9割の幅も超えた(大きな動き)</b>')) + '</p>' : '') +
        (rf.why ? '<p><strong>' + esc(rf.kind || '考察') + ':</strong> ' + esc(rf.why) + '</p>' : x.reflection_fallback ? '<p class="sub">' + esc(x.reflection_fallback) + '(AIの考察は次の更新で行います)</p>' : '') +
        (rf.missed && rf.missed.length ? '<p class="sub">見落とし: ' + rf.missed.map(esc).join(' / ') + '</p>' : '') +
        (rf.lesson ? '<p class="lesson-line">教訓: ' + esc(rf.lesson) + '</p>' : '') +
        '<details class="chain"><summary>予想の根拠とその5日間のデータ</summary><p>' + esc(x.reason || '') + '</p><p class="sub">その日の見出し: ' + esc(x.headline || '') + '</p><ul class="ev-list">' + Object.keys(x.facts || {}).map(function (k) { var v = x.facts[k]; return '<li>' + esc(k) + ': ' + esc(Array.isArray(v) ? v.join('、') : (v > 0 ? '+' : '') + v) + '</li>'; }).join('') + '</ul></details></li>';
    }).join('') + '</ul></section>';
    h += '<p class="disclaimer">予想は分析の検証のために記録しているもので、売買をすすめるものではありません。採点は終値だけで行い、途中の値動きは考えていません。</p>';
    return h;
  }

  /* 今日の要点(ホームとなぜ動いたかで同じものを出す)。本文の用語は押すと用語集が開く */
  /* 指数の騰落(1日は上部の帯と同じ計算、5日は深掘り分析の特徴量) */
  function moveVals(m) {
    var F = AN.features || {}, S = AN.strategy || {};
    var one = null, five = null;
    if (m === 'us') {
      var sl = S.us && S.us.levels;
      one = sl && sl.prev ? (sl.close / sl.prev - 1) * 100 : F.SPY && F.SPY.c1;
      five = F.SPY && F.SPY.c5;
    } else {
      var f = F['^N225'];
      one = f ? (f.prev ? (f.last / f.prev - 1) * 100 : f.c1) : null;
      five = f && f.c5;
    }
    return [one, five];
  }
  /* その日の動きの札(2026-12-17: 夕方に日経平均 +2.99% の横に朝のAIの「下落」が出ていた)。札は表示している1日の数字から決める */
  function dayPill(m, c) {
    var one = moveVals(m)[0];
    if (one == null) return c ? dirPill(c[m] && c[m].direction) : '';
    return dirPill(one > 0.3 ? '上昇' : one < -0.3 ? '下落' : 'もみ合い');
  }
  function moveNums(m) {
    var v = moveVals(m), one = v[0], five = v[1];
    var cell = function (lab, v) { return v == null ? '' : '<span class="mv"><span class="sub">' + lab + '</span> <b class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%</b></span>'; };
    return cell('1日', one) + cell('5日', five);
  }
  function briefHTML(home) {
    var ai = AN.ai || {}, c = ai.chief, rc = c && c.root_cause && c.root_cause.summary ? c.root_cause : null, seen = {};
    var what = '<div><dt>何が起きたか</dt><dd>' + (c ? ['us', 'jp'].map(function (m) {
      return '<p class="what-l">' + dayPill(m, c) + ' <b>' + MKT_NAME[m] + '</b>' + moveNums(m) + '<br><span>' + inline(firstS(c[m] && c[m].summary), seen) + '</span></p>';
    }).join('') : ruleList((AN.rules && AN.rules.d1 || []).slice(0, 2))) + '</dd></div>';
    if (!home) {   // なぜ動いたかの先頭: 見出しと「何が起きたか」だけ(なぜ・どうするかは下の欄と需給の画面にある)
      return '<section class="brief ai-card"><h2>' + ico('target') + '今日の見出し' + (c ? '<span class="h-r sub">確信度 ' + esc(c.confidence) + '</span>' : '') + '</h2>' +
        (c ? '<p class="why-head">' + esc(c.headline) + '</p>' : '') + '<dl class="qa">' + what + '</dl></section>';
    }
    return '<section class="brief ai-card"><h2>' + ico('target') + '今日の要点' + (c ? '<span class="h-r sub">確信度 ' + esc(c.confidence) + '</span>' : '') + '</h2>' +
      (ai.reused_from ? '<p class="notice">' + (/翌朝/.test(ai.reuse_reason || '') ? '米国の取引日が同じなので、' : 'AIの利用枠が足りなかったため、') + esc(ai.reused_from.slice(5, 16).replace('-', '/').replace('T', ' ')) + ' 時点のAIの見解を表示しています' + (eveningNow() ? '(見出しと日本は' + esc(mdDate(AN.asof.jp)) + 'の取引で夕方に書き直し)' : ai.reused_asof && ai.reused_asof.jp && AN.asof && ai.reused_asof.jp !== AN.asof.jp ? '(日本は' + esc(mdDate(ai.reused_asof.jp)) + 'の終値までの見解)' : '') + '。数値・需給は最新です。</p>' : '') +
      (c ? '<p class="why-head">' + esc(c.headline) + '</p>' : '<p class="notice">今日はAIの分析ができなかったため、データの自動判定を表示しています。</p>') +
      '<dl class="qa">' + what +
      '<div><dt>なぜ</dt><dd>' + (rc ? '<p>' + inline(rc.summary, seen) + ' <a href="#why">根本までたどる ›</a></p>' : ruleList((AN.rules && AN.rules.d5 || []).slice(0, 2))) + '</dd></div>' +
      (stratTiles() ? '<div><dt>どうするか</dt><dd>' + stratTiles() + '<p class="sub"><a href="#plan">戦い方と損切りを見る ›</a></p></dd></div>' : '') +
      '</dl></section>';
  }
  /* わからない時に開く: この画面の言葉(押すと用語集)と、考え方のレッスン */
  function helpBox(terms, lessonIds, ask) {
    var ts = terms.filter(function (t) { return termByName[t]; }), ls = lessonIds.filter(function (id) { return lessonById[id]; });
    return '<section class="help"><h2>' + ico('book') + 'わからない時は<a class="h-r" href="#library">学ぶ ›</a></h2>' +
      (ts.length ? '<div class="chips"><span class="chips-label">この画面の言葉</span>' + ts.map(function (t) { return '<button type="button" class="chip" data-term="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' : '') +
      (ls.length ? '<div class="chips"><span class="chips-label">考え方</span>' + ls.map(function (id) { return '<a class="chip" href="#lesson-' + id + '">' + esc(lessonById[id].t.split(':')[0]) + '</a>'; }).join('') + '</div>' : '') +
      '<div class="chips"><a class="chip" href="#glossary">用語集</a><button type="button" class="chip" data-ask="' + esc(ask) + '">AIに質問する</button></div></section>';
  }
  function viewWhy() {
    var h = '<div class="page-head"><h1>なぜ動いたか</h1><p class="page-q">なぜ今日の株価はこう動いたのか</p><p class="lead">原因の解釈をまとめた画面です。7人のアナリストが分析を重ね、チーフが統合しました。もとになった数字は「データ」、どう動くかは「戦略」、先行きは「この先」にあります。</p></div>';
    if (!anReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    if (!AN) return h + '<section><h2>' + ico('pulse') + 'データを待っています</h2><p>この画面のデータは、毎朝のニュースBotが投稿の後に <code>learn/data/analysis.json</code> として書き出します。公開版でBotが一度動いた後から表示されます。</p><div class="actions"><a class="btn" href="#outlook">相場の見立て</a><a class="btn ghost" href="#lesson-money-flow">セクターの読み方</a></div></section>';
    var ai = AN.ai || {}, c = ai.chief;
    var rc = c && c.root_cause && c.root_cause.summary ? c.root_cause : null;
    // 1. 何が起きたか(見出しと数字)
    h += briefHTML(false);
    h += offhoursHTML();
    // 2. 原因を根本までたどる
    if (rc || typesHTML()) h += '<section class="root-card" id="why-root"><h2>' + ico('flow') + '原因を根本までたどる</h2>' + (rc && eveningNow() ? '<p class="notice">' + esc(mdDate(AN.asof.us)) + ' の米国の取引までの動きの説明です。' + esc(mdDate(AN.asof.jp)) + ' の日本株の理由は、下の「市場ごとの説明」の日本を見てください。</p>' : '') + (rc ? '<p class="why-head small">' + esc(rc.summary) + '</p>' + whyHTML(rc.why) + chainHTML(rc.chain, !(rc.why && rc.why.length)) : '') + typesHTML() + '</section>';
    // 2b. これまでとのつながり(分析の記録)
    var mem = AN.memory;
    if ((c && c.continuity) || (mem && mem.changes && mem.changes.length)) h += '<section><h2>' + ico('redo') + 'これまでとのつながり<a class="h-r" href="#track">記録 ›</a></h2>' + (c && c.continuity ? bullets(c.continuity) : '') +
      (mem && mem.changes && mem.changes.length ? '<h3 class="mini-h">前回(' + esc(mdDate(mem.prev_date)) + ')から変わったこと</h3><ul>' + mem.changes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (mem && mem.type_now && mem.type_now.type ? '<p class="sub">動きの型「' + esc(mem.type_now.type) + '」が首位で ' + mem.type_now.streak + '件続いています(記録 ' + mem.n + '件)。</p>' : '') + '</section>';
    // 3. 市場ごとの説明
    if (c) h += '<section><h2>' + ico('globe') + '市場ごとの説明</h2>' + tabs('mkt', [['us', '米国', mktInner(c.us)], ['jp', '日本', mktInner(c.jp)], ['debate', '強気と弱気', c.debate ? '<p>' + esc(c.debate) + '</p>' : ''], ['sd', '需給の見方', c.supply_demand ? bullets(c.supply_demand) : '']]) + '</section>';
    // 4. 業種ごとの理由
    var secLi = function (x) { return '<li><strong>' + esc(x.name) + '</strong><p>' + esc(x.why) + '</p>' + (x.root ? '<p class="root-line"><span class="chain-k">⑤ 根本の原因</span> ' + esc(x.root) + '</p>' : '') + '</li>'; };
    if (c && c.sectors && c.sectors.length) h += '<section><h2>' + ico('grid') + '業種ごとの理由<a class="h-r" href="#data">数字 ›</a></h2><ul class="sec-why">' + c.sectors.slice(0, 3).map(secLi).join('') + '</ul>' +
      (c.sectors.length > 3 ? '<details class="chain"><summary>ほかの業種(' + (c.sectors.length - 3) + ')</summary><ul class="sec-why">' + c.sectors.slice(3).map(secLi).join('') + '</ul></details>' : '') + '</section>';
    // 4. データで確かめる
    // 6. 詳しく見る
    var passes = ai.passes || {};
    var panels = Object.keys(passes).length ? '<p class="steps">' + (ai.steps || []).map(esc).join(' → ') + '</p><p class="sub">後の人は前の人の分析を読んだうえで、補ったり反論したりしています。</p><div class="panels">' +
      WHY_ROLES.filter(function (r) { return passes[r[0]]; }).map(function (r) {
        var p = passes[r[0]];
        return '<details class="panel ' + r[0] + '"><summary>' + ico(r[2]) + '<span><strong>' + esc(r[1]) + '</strong><span class="sub">' + esc(p.view) + '</span></span></summary><ul class="items">' + (p.items || []).map(function (it) {
          return '<li><div class="cause-h"><strong>' + esc(it.title) + '</strong>' + (it.impact ? '<span class="pill ' + (it.impact === '上昇要因' ? 'up' : it.impact === '下落要因' ? 'down' : 'flat') + '">' + esc(it.impact) + '</span>' : '') + (it.confidence ? '<span class="sub">確信度 ' + esc(it.confidence) + '</span>' : '') + '</div><p>' + esc(it.explain) + '</p>' + evChips(it.evidence) + chainHTML(it.chain) + '</li>';
        }).join('') + '</ul>' + (p.watch && p.watch.length ? '<p class="sub"><strong>注目点:</strong> ' + p.watch.map(esc).join(' / ') + '</p>' : '') + '</details>';
      }).join('') + '</div>' : '';
    var rules = (AN.rules && (AN.rules.d5 || AN.rules.d20)) ? '<p class="sub">上の分析の土台です。ふだんより大きく動いたものだけを、型に当てはめています。</p><h3 class="mini-h">直近5日</h3>' + ruleList(AN.rules.d5) + '<h3 class="mini-h">この1か月(20日)</h3>' + ruleList(AN.rules.d20) : '';
    var nl = ((ai.news) || []).filter(function (l) { return /^N\d+ /.test(l); });
    var nKey = ((ai.coverage || {}).keys || []).length;
    var news = nl.length ? '<p class="sub">根拠の「ニュース○」は、この番号の記事です。重要度の高い順(大きく動いた銘柄に関わるか、何社が報じたか、市場を動かす出来事か)に並べ、「重要」は分析で必ず検討させた出来事です。英語の記事は見出しと概要のまま載せています。</p><ol class="news-list">' + nl.map(function (l) {
      var m = l.match(/^(N\d+) \(([^,]*), ([^)]*)\) (?:\[([^\]]*)\] )?(.*)$/);
      if (!m) return '<li>' + esc(l) + '</li>';
      var key = +m[1].slice(1) <= nKey ? '<span class="pill down">重要</span> ' : '';
      return '<li id="news-' + m[1] + '">' + key + '<span class="ev-c">ニュース' + m[1].slice(1) + '</span> <span class="sub">' + esc(m[2]) + ' ・ ' + esc(m[3]) + (m[4] ? ' ・ ' + esc(m[4]) : '') + '</span><p>' + esc(m[5]) + '</p></li>';
    }).join('') + '</ol>' : '';
    h += '<section><h2>' + ico('book') + '詳しく見る</h2><div class="folds">' +
      fold('chat', 'アナリスト会議', '7つの役割の分析の全文', panels) +
      fold('grid', 'データの自動判定', 'AIを使わない計算', rules) +
      fold('book', '今日の相場から学べること', '', c && c.lesson ? '<p>' + esc(c.lesson) + '</p>' : '') +
      '<div id="why-news-sec">' + fold('book', '分析に使ったニュース(' + nl.length + '件)', '', news) + '</div>' +
      '</div></section>';
    h += helpBox(['VIX', '移動平均線', '値がさ株', 'イールドカーブ', '逆イールド', '騰落レシオ', 'セクター'], ['money-flow', 'daily-read'], '今日の「なぜ動いたか」の分析で分からないところを、初心者にも分かるように説明してください: ');
    h += '<p class="disclaimer">AIの文章は、数字をデータとニュースに照らして確かめ、確かめられない数字を含む文は捨てています(今日は ' + ((ai.dropped || []).length) + ' 文)。それでも分析は推測を含み、将来の値動きを保証するものではありません。売買の判断はご自身で行ってください。更新 ' + esc((AN.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
    return h;
  }

  /* データ(事実)の画面の欄: 価格の動き */
  function priceDataSec() {
    var c = AN.ai && AN.ai.chief, hs = whyH === 'c1' ? '1日' : whyH === 'c5' ? '5日' : '20日';
    var seg = '<div class="seg small" role="group" aria-label="期間">' + [['c1', '1日'], ['c5', '5日'], ['c20', '20日']].map(function (x) { return '<button type="button" data-whyh="' + x[0] + '" class="' + (whyH === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
    var bu = AN.breadth && AN.breadth.us, bj = AN.breadth && AN.breadth.jp, cu = AN.contrib && AN.contrib.us, cj = AN.contrib && AN.contrib.jp;
    var secH = '<h3 class="mini-h">米国(セクターETF)' + (bu ? '<span class="sub mini-s">今日の上昇 ' + bu.up1 + ' / ' + bu.n + ' ・ 50日線の上 ' + bu.above50 + ' / ' + bu.n + '</span>' : '') + '</h3>' + heatGrid('us') +
      '<h3 class="mini-h">日本(TOPIX-17業種のETF)' + (bj ? '<span class="sub mini-s">今日の上昇 ' + bj.up1 + ' / ' + bj.n + ' ・ 50日線の上 ' + bj.above50 + ' / ' + bj.n + '</span>' : '') + '</h3>' + heatGrid('jp') +
      '<p class="sub">色の濃さは「ふだんの値動きの何倍か」。対指数は S&P 500 / TOPIX との差。</p>';
    var conH = (cu || cj) ? '<div class="dash">' + contribInner(cj, '日経平均を動かした値がさ株', '日経平均とTOPIXの差') + contribInner(cu, 'S&P 500を動かした巨大株', '時価総額加重と均等加重の差') + '</div>' : '';
    var sigH = (AN.signals || []).length ? '<ul class="sigs">' + AN.signals.map(sigRow).join('') + '</ul><p class="sub">「買われた側 − 売られた側」の騰落の差。プロは指数より、この差で市場が何を織り込んでいるかを読みます。<a href="#lesson-money-flow">考え方</a></p>' : '';
    var crossH = '<div class="dash"><div class="span-6"><h3 class="mini-h">金利・恐怖指数・商品・為替</h3>' + crossTable(['cross', 'style']) + '</div><div class="span-6"><h3 class="mini-h">世界の株価指数</h3>' + crossTable(['global']) + '</div></div>';
    return '<section><h2>' + ico('grid') + '価格の動き<span class="h-r">' + seg + '</span></h2>' +
      tabs('data', [['sec', 'セクター', secH], ['contrib', '指数を動かした銘柄', conH], ['movers', '大きく動いた大型株', moversInner()], ['flow', 'お金の流れ', sigH], ['cross', '金利・為替・世界', crossH]]) +
      '<p class="sub dq">期間: ' + hs + '(大型株は1日、寄与は1日・5日)</p></section>';
  }

  /* ================= 画面: 需給と戦略 ================= */
  var fsMkt = 'us';
  function fmtN(x, d) { return x == null ? '—' : Number(x).toLocaleString('ja-JP', { maximumFractionDigits: d == null ? 2 : d }); }
  function sgnN(x, d, u) { return x == null ? '—' : (x > 0 ? '+' : '') + fmtN(x, d) + (u || ''); }
  function oku(x) { if (x == null) return '—'; var a = Math.abs(x); return (x > 0 ? '+' : x < 0 ? '−' : '') + (a >= 10000 ? (a / 10000).toFixed(2) + '兆円' : fmtN(a, 0) + '億円'); }
  function idxBar(v, label) {
    return '<div class="ib"><div class="ib-bar"><i style="left:' + v + '%"></i></div><span class="sub">' + label + ' ' + v + '</span></div>';
  }
  function btTable(b) {
    if (!b || !b.all) return '';
    var row = function (name, x) { return x ? '<tr><td class="l">' + name + '<span class="sub"> ' + esc((x.from || '').slice(0, 4)) + '〜' + esc((x.to || '').slice(0, 4)) + '</span></td><td>' + x.rule.cagr + '%</td><td>' + x.hold.cagr + '%</td><td class="up">' + x.rule.mdd + '%</td><td class="down">' + x.hold.mdd + '%</td><td>' + x.rule.sharpe + '</td><td>' + x.hold.sharpe + '</td></tr>' : ''; };
    return '<div class="table-wrap"><table class="num"><thead><tr><th class="l">期間</th><th>年率<br>規則</th><th>年率<br>持ち続け</th><th>最大下落<br>規則</th><th>最大下落<br>持ち続け</th><th>シャープ<br>規則</th><th>シャープ<br>持ち続け</th></tr></thead><tbody>' +
      row('全体', b.all) + row('前半', b.first) + row('後半', b.second) + '</tbody></table></div>';
  }
  /* 指数ごとのタブの中身: 規則の根拠・価格帯・売買の大きさの計算・過去の成績 */
  function stratInner(v) {
    if (!v) return '';
    var r = v.rule || {}, c = v.caution || {}, lv = v.levels || {};
    var parts = Object.keys(c.parts || {}).map(function (k) { var x = c.parts[k]; return '<span class="pill ' + (x > 0 ? 'up' : x < 0 ? 'down' : 'flat') + '">' + esc(k) + (x > 0 ? ' 良好' : x < 0 ? ' 警戒' : ' 中立') + '</span>'; }).join(' ');
    return '<div class="dash"><div class="span-6"><h3 class="mini-h">判定の中身<span class="sub mini-s">' + esc(mdDate(v.date)) + ' の終値</span></h3>' +
      '<p>月末の規則: <strong>' + (r.position === 100 ? '投資(100%)' : '待機(0%)') + '</strong> <span class="sub">' + esc(mdDate(r.decided)) + 'の月末に判定</span></p>' +
      '<p>注意の度合い: <strong class="' + (/高/.test(c.level) ? 'down' : 'up') + '">' + esc(c.level || '—') + '</strong> → 1回の売買は <strong>' + esc(c.size || '—') + '</strong></p><p>' + parts + (c.dist_days != null ? ' <span class="sub">売り抜けの日 ' + c.dist_days + '日(25日間)</span>' : '') + '</p>' +
      '<h3 class="mini-h">売買の大きさの計算</h3><p class="sub">1回で失ってよい額(資金の1%が目安)と損切りの幅(ATRの2倍が目安)から、持てる金額の上限を出します。</p>' +
      '<div class="fs-in"><label>資金(円)<input id="fs-cap" type="number" inputmode="numeric" value="1000000" step="100000"></label><label>1回のリスク(%)<input id="fs-risk" type="number" inputmode="decimal" value="1" step="0.25"></label><label>損切りの幅(ATRの何倍)<input id="fs-k" type="number" inputmode="decimal" value="2" step="0.5"></label></div><div id="fs-out" class="fs-out"></div></div>' +
      '<div class="span-6"><h3 class="mini-h">重要な価格帯</h3><div class="table-wrap"><table class="num"><tbody>' +
      [['終値', lv.close], ['20日線', lv.sma20], ['50日線', lv.sma50], ['200日線', lv.sma200], ['20日の高値 / 安値', fmtN(lv.hi20) + ' / ' + fmtN(lv.lo20)], ['60日の高値 / 安値', fmtN(lv.hi60) + ' / ' + fmtN(lv.lo60)], ['ATR(14日の平均の値幅)', fmtN(lv.atr) + '(' + lv.atr_pct + '%)']]
        .map(function (x) { return '<tr><td class="l">' + x[0] + '</td><td>' + (typeof x[1] === 'string' ? x[1] : fmtN(x[1])) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<details class="chain"><summary>この規則の過去の成績</summary>' + btTable(v.backtest) + '</details></div></div>';
  }
  function fsUpdate() {
    var st = AN && AN.strategy && AN.strategy[fsMkt]; var out = $('#fs-out'); if (!st || !out) return;
    var cap = parseFloat(($('#fs-cap') || {}).value) || 0, risk = parseFloat(($('#fs-risk') || {}).value) || 0, k = parseFloat(($('#fs-k') || {}).value) || 2;
    var stop = st.levels.atr_pct * k, size = stop > 0 ? Math.min(cap, cap * risk / 100 / (stop / 100)) : 0, lev = st.caution && /高/.test(st.caution.level) ? 0.5 : 1;
    out.innerHTML = '<p>損切りの幅: ATRの' + k + '倍 = <strong>' + stop.toFixed(2) + '%</strong>(' + esc(st.name) + 'なら約' + fmtN(st.levels.atr * k, 0) + ')</p>' +
      '<p>1回で失ってよい額: <strong>' + fmtN(cap * risk / 100, 0) + '円</strong></p>' +
      '<p>持てる金額の上限: <strong class="big">' + fmtN(size, 0) + '円</strong>(資金の' + (cap ? Math.round(size / cap * 100) : 0) + '%)</p>' +
      (lev < 1 ? '<p class="warn"><span class="warn-label">注意</span>今は注意の度合いが「' + esc(st.caution.level) + '」のため、プロはこの半分(約' + fmtN(size / 2, 0) + '円)以下に抑えるのが一般的です。</p>' : '');
  }
  function viewPlan() {
    var h = '<div class="page-head"><h1>戦略</h1><p class="page-q">今どう動くか</p><p class="lead">判断をまとめた画面です。月末の規則(投資か待機か)、注意の度合いと1回の売買の大きさ、今の戦い方と損切りの価格。需給の数字は「データ」にあります。</p></div>';
    if (!anReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    var stg = AN && AN.strategy || {};
    if (!AN || !(stg.us || stg.jp)) return h + '<section><h2>' + ico('pulse') + 'データを待っています</h2><p>この画面のデータは、毎朝のBotが深掘り分析と一緒に書き出します。</p><div class="actions"><a class="btn" href="#lesson-pro-flows">需給の読み方を学ぶ</a></div></section>';
    var c = AN.ai && AN.ai.chief, pb = c && c.playbook;
    // 1. 規則の判定
    h += '<section class="brief ai-card"><h2>' + ico('target') + '規則の判定</h2>' + stratTiles() + '</section>';
    // 2. 今の戦い方
    if (pb && pb.stance) h += '<section><h2>' + ico('shield') + '今の戦い方</h2><p>' + esc(pb.stance) + '</p><div class="dash"><div class="span-6 do-box"><h3 class="mini-h up">機能しやすい行動</h3><ul>' + (pb.do || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div><div class="span-6 avoid-box"><h3 class="mini-h down">避けるべき行動</h3><ul>' + (pb.avoid || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div></div>' + (pb.risk ? '<p class="notice"><strong>損切りと考えを変える価格:</strong> ' + esc(pb.risk) + '</p>' : '') + '</section>';
    // 3. 指数ごとの規則と計算
    if (stg.us || stg.jp) {
      TAB.fsm = fsMkt;
      h += '<section><h2>' + ico('tool') + '指数ごとの規則と計算</h2>' + tabs('fsm', [['us', 'S&P 500', stratInner(stg.us)], ['jp', '日経平均', stratInner(stg.jp)]]) + '</section>';
    }
    // 5. 詳しく見る
    var passes = (AN.ai && AN.ai.passes) || {};
    var pf = ['strategy'].filter(function (k) { return passes[k]; });
    var why = '<p>トレンド・売り抜けの日・VIXなどを組み合わせて毎日投資比率を変える規則を過去20年で検証したところ、判定の変更が年18〜46回と多く、米国では前半・後半とも持ち続けに負けました。最も安定していたのは「月末の終値が200日平均の上なら投資、下なら待機」という単純な規則(M.フェイバーが2007年に公表)で、日米・前半後半のすべてで最大の下落を大きく減らしました。数値は過去に合わせて調整していません。売り抜けの日やVIXは、投資比率の切り替えではなく「1回の売買の大きさ」の目安(注意の度合い)として使います。</p><p class="sub">規則に従うと、強い上昇相場では持ち続けより年率が下がることがあります(2017年以降の米国など)。この規則の価値は、大きな下落を避けて退場しないことにあります。<a href="#lesson-pro-flows">考え方</a></p>';
    var anl = pf.map(function (k) {
      var p = passes[k];
      return '<details class="panel"><summary>' + ico(k === 'flow' ? 'person' : 'shield') + '<span><strong>' + esc(p.role) + '</strong><span class="sub">' + esc(p.view) + '</span></span></summary><ul class="items">' + (p.items || []).map(function (it) {
        return '<li><div class="cause-h"><strong>' + esc(it.title) + '</strong>' + (it.impact ? '<span class="pill ' + (it.impact === '上昇要因' ? 'up' : it.impact === '下落要因' ? 'down' : 'flat') + '">' + esc(it.impact) + '</span>' : '') + '</div><p>' + esc(it.explain) + '</p>' + evChips(it.evidence) + chainHTML(it.chain) + '</li>';
      }).join('') + '</ul></details>';
    }).join('');
    h += '<section><h2>' + ico('book') + '詳しく見る</h2><div class="folds">' + fold('book', 'この規則を選んだ理由', '過去20年の検証から', stg.us || stg.jp ? why : '') + fold('chat', '担当アナリストの分析', '売買戦略とリスク管理', anl ? '<div class="panels">' + anl + '</div>' : '') + '</div></section>';
    h += helpBox(['ATR', 'ポジションサイズ', '損切り', '移動平均線', 'フォロースルーデー'], ['pro-flows'], '「戦略」の画面で分からないところを、初心者にも分かるように説明してください: ');
    h += '<p class="disclaimer">規則の成績は過去の検証で、将来の成績を保証するものではありません。売買の判断はご自身で行ってください。更新 ' + esc((AN.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
    return h;
  }

  /* データ(事実)の画面の欄: 需給 */
  function flowDataSec() {
    var fl = AN.flow || {};
    // 4. 需給のデータ
    var op = fl.options || {}, pc = fl.putcall || {}, it = op.items, vb = fl.volume || {}, cot = fl.cot || {}, ih = fl.investor_hist || [], mh = fl.margin_hist || [], cal = fl.calendar || [];
    var opH = it ? '<div class="dash"><div class="span-6"><h3 class="mini-h">恐怖の期間構造</h3>' +
      '<div class="vterm">' + ['^VIX9D', '^VIX', '^VIX3M'].filter(function (k) { return it[k]; }).map(function (k) { var x = it[k]; return '<div class="term-c"><span class="sub">' + esc(x.name) + '</span><strong>' + x.last + '</strong><span class="sub">1年で' + x.pct1y + '%の位置</span></div>'; }).join('<span class="term-a">→</span>') + '</div>' +
      '<p>' + (op.term > 1 ? '<strong class="down">逆転(VIX÷3か月 = ' + op.term + ')</strong>: 目先の急落への備えが先の不安より強い状態。パニックの最中に出やすく、逆転が解消すると落ち着きのサインになります。' : '<strong class="up">順(VIX÷3か月 = ' + op.term + ')</strong>: 平常の形。目先の恐怖より先の不確かさの方が大きく見積もられています。') + '</p>' +
      (op.move1d ? '<p>オプションが織り込むS&amp;P 500の値動き: <strong>1日 ±' + op.move1d + '%・1週間 ±' + op.move1w + '%</strong>(約68%の確率でこの範囲)</p>' : '') + '</div>' +
      '<div class="span-6"><h3 class="mini-h">プット・コール比率(CBOE' + (pc.ok && pc.date ? ' ' + esc(mdDate(pc.date)) + (pc.lag ? '・前の取引日の値' : '') : '') + ')</h3>' + (pc.ok ? '<div class="table-wrap"><table class="num"><tbody><tr><td class="l">個別株</td><td>' + pc.equity + '</td><td class="sub">10日平均 ' + (pc.equity10 || '—') + '</td></tr><tr><td class="l">全体</td><td>' + pc.total + '</td><td class="sub">10日平均 ' + (pc.total10 || '—') + '</td></tr><tr><td class="l">指数</td><td>' + pc.index + '</td><td></td></tr><tr><td class="l">S&amp;P 500</td><td>' + (pc.spx || '—') + '</td><td></td></tr></tbody></table></div><p class="sub">個別株の比率が0.8を超えると悲観の行き過ぎ(逆張りでは買いの合図に近い)、0.5を下回ると楽観の行き過ぎと読まれます。</p>' : '<p class="sub">今日の値はまだ公表されていません。</p>') +
      ['^VIX1D', '^VIX6M', '^VVIX', '^SKEW', '^VXN', '^OVX', '^GVZ', '^VXTLT'].filter(function (k) { return it[k]; }).map(function (k) { var x = it[k]; return '<p><strong>' + esc(x.name) + '</strong> ' + x.last + ' <span class="sub">1年で' + x.pct1y + '%の位置</span></p>'; }).join('') + '</div></div>' : '';
    var vbH = Object.keys(vb).length ? '<div class="table-wrap"><table class="num"><thead><tr><th class="l">指数</th><th class="l">状態(オニール流)</th><th>高値から</th><th>売り抜けの日<br>(25日)</th><th>出来高<br>÷50日平均</th></tr></thead><tbody>' +
      Object.keys(vb).map(function (k) { var v = vb[k]; return '<tr><td class="l">' + esc(v.name) + '</td><td class="l">' + esc(v.phase) + (v.ftd ? '<br><span class="sub">フォロースルー ' + esc(mdDate(v.ftd.date)) + ' ' + sgnN(v.ftd.chg, 2, '%') + '</span>' : '') + '</td><td class="down">' + sgnN(v.drawdown, 1, '%') + '</td><td class="' + (v.dist_days >= 6 ? 'down' : '') + '">' + (v.dist_days == null ? '—' : v.dist_days) + '</td><td>' + (v.ratio50 || '—') + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="sub">売り抜けの日は「0.2%以上下げ、出来高が前日より多い日」。大口の売りの跡とされ、25日間に5〜6日を超えると上昇トレンドが崩れやすくなります。調整局面では、安値から4日目以降に出来高を伴って1.25%以上上げた日(フォロースルー)が、底打ちの最初の確認になります。</p>' : '';
    var cotH = Object.keys(cot).length ? '<p class="sub">' + esc(mdDate((cot.sp || cot[Object.keys(cot)[0]]).date)) + '時点(CFTC、毎週金曜に公表)</p><ul class="cot">' +
      Object.keys(cot).map(function (k) { var v = cot[k]; return '<li><strong>' + esc(v.name) + '</strong><div class="cot-r"><span>ヘッジファンド等 <b class="' + (v.lev_net > 0 ? 'up' : 'down') + '">' + sgnN(v.lev_net, 0, '枚') + '</b> <span class="sub">前週比 ' + sgnN(v.lev_chg, 0) + '</span></span>' + idxBar(v.lev_idx, '3年での偏り') + '</div><div class="cot-r"><span>資産運用会社 <b class="' + (v.am_net > 0 ? 'up' : 'down') + '">' + sgnN(v.am_net, 0, '枚') + '</b> <span class="sub">前週比 ' + sgnN(v.am_chg, 0) + '</span></span>' + idxBar(v.am_idx, '3年での偏り') + '</div></li>'; }).join('') +
      '</ul><p class="sub">偏りは過去3年の最も売り越し(0)〜最も買い越し(100)のどこにいるか。90以上・10以下は持ち高が一方に傾きすぎで、巻き戻されると逆向きに大きく動きやすくなります。円の先物でヘッジファンドが大きく売り越している時は円キャリーが積み上がっている状態で、巻き戻しは円高と日本株安を招きやすいです。米国債の先物のヘッジファンドの大きな売り越しは、大半が裁定取引(ベーシス取引)で、金利の方向への賭けではありません。</p>' : '';
    var names = ['海外投資家', '個人', '信託銀行', '事業法人', '投資信託', '証券会社(自己)'];
    var ihH = ih.length ? '<h3 class="mini-h">投資部門別の売買(東証プライム、差引)</h3><div class="table-wrap"><table class="num"><thead><tr><th class="l">週</th>' + names.map(function (n) { return '<th>' + n + '</th>'; }).join('') + '</tr></thead><tbody>' +
      ih.slice(-6).reverse().map(function (w) { return '<tr><td class="l">' + esc((w.from || '').slice(4, 6) + '/' + (w.from || '').slice(6) + '〜' + (w.to || '').slice(6)) + '</td>' + names.map(function (n) { var x = w[n]; return '<td class="' + (x > 0 ? 'up' : x < 0 ? 'down' : '') + '">' + oku(x) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div><p class="sub">海外投資家は日本株の売買の約6〜7割を占め、相場の方向を左右します。信託銀行は年金の資産配分の調整、事業法人の買いは主に自社株買い、個人は下がると買う逆張りの傾向があります。翌週の木曜に公表。</p>' +
      (mh.length ? '<h3 class="mini-h">信用取引の残高(二市場)</h3><div class="table-wrap"><table class="num"><thead><tr><th class="l">週末</th><th>買い残</th><th>前週比</th><th>売り残</th><th>信用倍率</th></tr></thead><tbody>' +
        mh.slice(-6).reverse().map(function (m) { return '<tr><td class="l">' + esc(m.date.slice(4, 6) + '/' + m.date.slice(6)) + '</td><td>' + oku(m.buy).replace('+', '') + '</td><td class="' + (m.buy_chg > 0 ? 'up' : 'down') + '">' + oku(m.buy_chg) + '</td><td>' + oku(m.sell).replace('+', '') + '</td><td>' + m.ratio + '倍</td></tr>'; }).join('') +
        '</tbody></table></div><p class="sub">信用買い残は将来の売り(返済の売り)の予備軍。買い残が多いまま株価が下がると投げ売りで下げが加速しやすく、大きく減ると「売りの出尽くし」に近づきます。</p>' : '') : '';
    var no = fl.nikkei_options || {}, uo = fl.us_options || {}, um = uo.market || {}, ue = uo.earnings || [];
    var oiH = (no.spot ? '<h3 class="mini-h">日経225オプション<span class="sub mini-s">大阪取引所 ' + esc(mdDate(no.date)) + 'の建玉・日経平均 ' + Math.round(no.spot).toLocaleString() + '円</span></h3>' + optCore(no, '円') : '') +
      (Object.keys(um).length ? '<h3 class="mini-h">米国の主要ETFのオプション<span class="sub mini-s">Nasdaq ' + esc((uo.updated || '').slice(5, 10).replace('-', '/')) + '</span></h3><div class="table-wrap"><table class="num"><thead><tr><th class="l">ETF</th><th>現在</th><th>次の満期の予想変動幅</th><th>プットウォール</th><th>コールウォール</th><th>プット÷コール</th><th>ガンマ</th></tr></thead><tbody>' +
        Object.keys(um).map(function (k) { var v = um[k]; return '<tr><td class="l"><a href="#stock-' + k + '">' + esc(k) + '</a></td><td>' + (v.spot == null ? '—' : v.spot) + '</td><td>' + (v.near ? '±' + v.near.move + '%(' + esc(mdDate(v.near.exp)) + ')' : '—') + '</td><td>' + (v.put_wall == null ? '—' : v.put_wall) + '</td><td>' + (v.call_wall == null ? '—' : v.call_wall) + '</td><td>' + (v.pc_oi == null ? '—' : v.pc_oi) + '</td><td class="' + (v.gex > 0 ? 'up' : 'down') + '">' + (v.gex == null ? '—' : v.gex > 0 ? 'プラス' : 'マイナス') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      (ue.length ? '<h3 class="mini-h">7日以内の決算<span class="sub mini-s">予想変動幅と、過去の決算の日の関連ETFの動き(波及)</span></h3><div class="table-wrap"><table class="num"><thead><tr><th class="l">銘柄</th><th class="l">決算</th><th>予想変動幅</th><th>過去の平均</th><th class="l">関連ETFへの波及</th></tr></thead><tbody>' +
        ue.map(function (e) { return '<tr><td class="l"><a href="#stock-' + e.sym + '">' + esc(e.name) + '</a></td><td class="l">' + esc(mdDate(e.date)) + (e.when ? ' ' + esc(e.when) : '') + '</td><td>' + (e.move ? '±' + e.move + '%' : '—') + '</td><td>' + (e.hist_avg ? '±' + e.hist_avg + '%' : '—') + '</td><td class="l">' + (e.peer_avg ? esc(e.peer) + ' ±' + e.peer_avg + '%(同じ向き ' + e.peer_same + '/' + e.peer_n + ')' : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '');
    if (oiH) opH = (opH || '') + oiH + '<p class="sub">ウォール=建玉がいちばん多い行使価格(下値・上値の目安)。ガンマ=ディーラーの持ち高の推計で、プラスは値動きを抑え、マイナスは増幅しやすい。<a href="#lesson-options-read">オプションの読み方 ›</a></p>';
    var rv = ruleViews(fl);
    return '<section><h2>' + ico('person') + '需給(だれが売り買いしたか)</h2>' + tabs('flowd', [['op', 'オプション', opH && opH + viewsBox('options', rv.options)], ['vol', '出来高', vbH && vbH + viewsBox('volume', rv.volume)], ['cot', '大口の持ち高', cotH && cotH + viewsBox('cot', rv.cot)], ['jp', '日本の主体別', ihH && ihH + viewsBox('jp', rv.jp)]]) + '</section>';
  }
  /* 需給のデータの下: このデータから読めること と、3つの立場の意見。
     AIの文(毎朝、数字を照合済み)があればそれを、無ければ数字から規則で組み立てた文を出す */
  var VIEW_WHO = [['analyst', 'プロのアナリスト', 'だれが・なぜ'], ['trader', 'プロのトレーダー', '数日〜数週の売買'], ['investor', 'プロの投資家', '数か月〜数年の資産配分']];
  function viewsBox(key, rule) {
    var ai = AN && AN.ai && AN.ai.flow_views && AN.ai.flow_views[key], v = ai && ai.read ? ai : rule;
    if (!v || !v.read) return '';
    return '<div class="fviews"><h3 class="mini-h">このデータから読めること<span class="sub mini-s">' + (ai && ai.read ? 'AI(数字はデータと照合済み)' : '数字から規則で判定') + '</span></h3><p>' + esc(v.read) + '</p>' +
      '<ul class="fv-l">' + VIEW_WHO.filter(function (w) { return v[w[0]]; }).map(function (w) {
        return '<li class="fv-' + w[0] + '"><span class="fv-h"><b>' + w[1] + '</b><span class="sub">' + w[2] + '</span></span><p>' + esc(v[w[0]]) + '</p></li>';
      }).join('') + '</ul></div>';
  }
  function ruleViews(fl) {
    var out = {}, op = fl.options || {}, it = op.items || {}, pc = fl.putcall || {}, vb = fl.volume || {}, cot = fl.cot || {}, ih = fl.investor_hist || [], mh = fl.margin_hist || [];
    var vix = it['^VIX'];
    if (vix) {
      var inv = op.term > 1, hi = vix.pct1y >= 80, lo = vix.pct1y <= 20;
      var pcs = pc.ok ? (pc.equity >= 0.8 ? '個別株のプット・コール比率は' + pc.equity + 'と悲観に傾いています。' : pc.equity <= 0.5 ? '個別株のプット・コール比率は' + pc.equity + 'と楽観に傾いています。' : '個別株のプット・コール比率は' + pc.equity + 'で中立の範囲です。') : 'プット・コール比率は今日の値がまだありません。';
      out.options = {
        read: 'VIXは' + vix.last + 'で1年の' + vix.pct1y + '%の位置、期間構造は' + (inv ? '逆転(' + op.term + ')で目先の急落への備えが強い状態' : '順(' + op.term + ')で平常の形') + 'です。' + (op.move1d ? 'オプションは1日 ±' + op.move1d + '%・1週間 ±' + op.move1w + '%の値動きを織り込んでいます。' : '') + pcs,
        analyst: inv ? '期間構造の逆転は、ヘッジの買いが目先に集中している合図です。パニックの最中に出やすく、逆転が解消し始めると売りの一巡に近づきます。' : hi ? 'VIXは高めですが期間構造は順のままで、恐怖は「急落の最中」ではなく「先の不確かさ」として織り込まれています。ヘッジの需要は残り、上値は重くなりやすい局面です。' : lo ? 'VIXが低く、ヘッジがほとんど買われていない状態です。安心が行き過ぎると、小さな悪材料でも値動きが大きくなりやすくなります。' : '恐怖の水準は平常の範囲で、オプション市場は大きな波乱を織り込んでいません。',
        trader: inv ? '逆転の最中に逆張りで買うのは危険です。VIX÷3か月が1を下回り、VIXが前日の高値を超えなくなるのを待ってから、小さく試すのが定石です。' : hi ? '織り込まれた値動きが大きい間は、1回の売買を小さくし、損切りの幅を広めにとります。VIXが下がり始めた日に指数が上がるかを確かめます。' : '値動きの想定は織り込みの範囲(1日 ±' + (op.move1d || '—') + '%)を目安にし、これを大きく超えた日は流れが変わった合図として扱います。',
        investor: hi || inv ? '恐怖が高い時期は、長期では悪くない買い場になりやすい一方、底は事前にわかりません。一度に買わず、数回に分けて買う前提で現金を残します。' : lo ? '恐怖が低い時期はヘッジが安く買えます。持ち高を増やすより、資産配分を見直して偏りを直す時期と考えます。' : '資産配分を大きく変える材料ではありません。決めた比率を保ち、定期的な積み立てを続けます。'
      };
    }
    var vk = Object.keys(vb), v0 = vk.length ? vb[vk[0]] : null;
    if (v0) {
      var dd = v0.dist_days, bad = dd != null && dd >= 6, ftd = v0.ftd;
      out.volume = {
        read: vk.map(function (k) { var x = vb[k]; return x.name + 'は「' + x.phase + '」、高値から' + sgnN(x.drawdown, 1, '%') + (x.dist_days != null ? '、売り抜けの日は25日間で' + x.dist_days + '日' : ''); }).join('。') + '。' + (ftd ? 'フォロースルーは' + mdDate(ftd.date) + 'に出ています。' : '底打ちを確かめるフォロースルーはまだ出ていません。'),
        analyst: bad ? '売り抜けの日が重なっているのは、大口の投資家が上昇の場面で持ち高を減らしてきた跡です。上昇トレンドが崩れやすい状態で、指数の反発も買いの厚みを確かめる必要があります。' : '売り抜けの日は多くなく、大口の売りが続いている形ではありません。出来高を伴って上がる日が増えるかが、買いの厚みを測る目安です。',
        trader: ftd ? 'フォロースルーの後は、その日の安値を割らない限り上昇の試しを続けられます。割り込んだら一度引いて、次の合図を待ちます。' : bad ? '売り抜けの日が多い間は新規の買いを控え、出来高を伴って1.25%以上上げる日(フォロースルー)を待つのがオニール流です。' : '出来高を伴う上昇の日と、出来高を伴う下落の日の数を比べて、どちらが優勢かで売買の大きさを決めます。',
        investor: bad ? '長期の投資家にとっては、天井圏の売り抜けは利益の一部を確定して現金を厚くする合図になり得ます。ただし全部を売る判断は、月末の規則(200日平均)と合わせて行います。' : '出来高の動きだけで長期の配分を変える必要はありません。トレンドの規則(200日平均)を優先します。'
      };
    }
    var ck = Object.keys(cot).filter(function (k) { return k !== 'ust10'; });
    if (ck.length) {
      var ext = ck.filter(function (k) { return cot[k].lev_idx >= 90 || cot[k].lev_idx <= 10; });
      out.cot = {
        read: ck.map(function (k) { var x = cot[k]; return x.name + ': ヘッジファンド等 ' + sgnN(x.lev_net, 0, '枚') + '(偏り' + x.lev_idx + ')'; }).join('、') + '。' + (ext.length ? ext.map(function (k) { return cot[k].name; }).join('・') + 'は3年で見て持ち高が一方に傾きすぎています。' : '3年で見て極端に傾いた持ち高はありません。'),
        analyst: ext.length ? '持ち高が一方に傾きすぎると、反対の材料が出た時に巻き戻しの売買が一斉に起き、値動きが大きくなります。どちらに傾いているか(買い越しか売り越しか)と、前週からの変化の向きを合わせて読みます。' : '大口の持ち高は極端ではなく、巻き戻しで相場が大きく振れる危険は今のところ小さいと読めます。',
        trader: '持ち高は毎週金曜に火曜時点の分が出るため、数日遅れの情報です。偏りが90以上・10以下に達した市場では、逆向きの急な動きに備えて損切りを近めに置きます。',
        investor: '長期の投資家は、持ち高の極端な偏りを「混雑した取引」の警告として使います。人気が集中した資産は比率を上げすぎないようにします。'
      };
    }
    if (ih.length) {
      var w = ih[ih.length - 1], fo = w['海外投資家'], ind = w['個人'], m0 = mh.length ? mh[mh.length - 1] : null;
      out.jp = {
        read: '直近の週の差引は、海外投資家 ' + oku(fo) + '、個人 ' + oku(ind) + '。' + (m0 ? '信用取引の買い残は' + oku(m0.buy).replace('+', '') + '、信用倍率は' + m0.ratio + '倍です。' : ''),
        analyst: fo < 0 ? '海外投資家の売り越しは、日本株の方向を左右する最大の買い手が引いている状態です。円相場や米国株のリスク回避と合わせて読むと、売りの理由が見えます。' : '海外投資家が買い越しており、日本株の下支えになっています。続くかどうかは、円相場と企業の資本政策(自社株買いなど)への評価次第です。',
        trader: (m0 && m0.ratio >= 5 ? '信用倍率が' + m0.ratio + '倍と買い残が多く、下がると返済の売りが出やすい状態です。下げの日は投げ売りの加速に注意します。' : '信用の買い残は過度ではなく、需給の重しは限られています。') + '海外投資家の売買の向きが変わった週を、流れの変化の合図として使います。',
        investor: '主体別の売買は1週間遅れて公表されるため、長期の判断では方向感の確認に使います。海外投資家の売りが続く局面は、分けて買う機会と捉える投資家もいます。'
      };
    }
    return out;
  }
  function calendarHTML(n) {
    var cal = ((AN && AN.flow && AN.flow.calendar) || []).slice(0, n || 99);
    return cal.length ? '<ul class="cal-l">' + cal.map(function (e) { return '<li><span class="cal-d"><b>' + esc(mdDate(e.date)) + '</b><span class="sub">あと' + e.days + '日</span></span><span><strong>' + esc(e.what) + '</strong>' + (e.why ? '<span class="sub">' + esc(e.why) + '</span>' : '') + '</span></li>'; }).join('') + '</ul>' : '';
  }
  /* 指標の発表と株価の見立て(news.json の outlook。event_outlook.py。発表の7日前から。2026-12-04) */
  var PDIR = { '上昇寄り': 'up', '下落寄り': 'down' };
  function olPill(d) { return '<span class="pill ' + (PDIR[d] || 'flat') + '">' + esc(d === 'どちらとも言えない' ? '中立' : d) + '</span>'; }
  function eventOlBody(o) {
    var row = function (k, v) { return v ? '<dt>' + k + '</dt><dd>' + v + '</dd>' : ''; };
    var cons = (o.consensus || []).map(function (c) { return esc(c.label + ' ' + c.text + (c.prev ? '(前回 ' + c.prev + ')' : '')); });
    if (o.news_forecast) cons.push(esc(o.news_forecast) + '(報道)');
    var idx = o.mkt === 'jp' ? '日経平均' : 'S&P 500';
    var sc = o.scen ? ['hi', 'lo'].map(function (k) { var x = o.scen[k]; return esc(x.if) + ' → ' + olPill(x.dir) + '<span class="sub">' + esc(x.why) + '</span>'; }).join('<br>') : '';
    return '<dl class="ol-dl">' + row('予想', cons.join('<br>') || '<span class="sub">まだ出ていません</span>') +
      row('見込み', '<strong>' + esc(o.lean || '') + '</strong>' + ((o.lean_why || []).length ? '<span class="sub">' + esc(o.lean_why.join('。')) + '</span>' : '')) +
      row('結果と株価', sc) + row('見立て', idx + ' ' + olPill(o.pred) + ' <span class="sub">確度 ' + esc(o.conf || '低') + '</span>') +
      row('局面', esc(o.regime_name || '')) + row('見るところ', esc(o.watch || '')) + '</dl>' +
      (o.past ? '<p class="sub">' + esc(o.past) + '</p>' : '');
  }
  function eventOutlookSec() {
    var N = NEWS, ol = (N && N.outlook) || [];
    var lg = ((N && N.event_log) || []).filter(function (e) { return e.result; }).slice(-5).reverse(), sm = (N && N.event_summary) || {};
    if (!ol.length && !lg.length && !((N && N.outlook_later) || []).length) return '';
    var later = (N && N.outlook_later) || [];
    var h = '<section><h2>' + ico('target') + 'この先7日の指標と株価</h2>';
    h += ol.length ? '<div class="folds">' + ol.map(function (o) {
      var br = (o.brief || []).length ? '<ul class="ol-brief">' + o.brief.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '';
      return '<details class="panel fold ol-f"><summary><span class="ol-row"><b>' + esc(mdDate(o.date)) + '</b><span>' + esc(o.what) + '</span>' + olPill(o.pred) + (o.conf === '中' ? '<span class="sub">確度 中</span>' : '') + '</span>' + br + '</summary><div class="fold-b">' + eventOlBody(o) + '</div></details>';
    }).join('') + '</div>' : '<p class="sub">この1週間に主な発表はありません。</p>';
    if (later.length) {
      var byFrom = {};
      later.forEach(function (x) { (byFrom[x.from] = byFrom[x.from] || []).push(x); });
      h += '<p class="sub ol-later">その先: ' + Object.keys(byFrom).sort().slice(0, 4).map(function (k) { return byFrom[k].map(function (x) { return mdDate(x.date) + ' ' + esc(x.what); }).join('・') + '(' + mdDate(k) + 'ごろから見立て)'; }).join(' / ') + '</p>';
    }
    if (lg.length) h += '<h3 class="mini-h">答え合わせ' + (sm.judged ? '(株価の向き ' + sm.judged + '件中 ' + sm.hit + '件' + (sm.lean_judged ? ' ・ 結果の見込み ' + sm.lean_judged + '件中 ' + sm.lean_hit + '件' : '') + ')' : '') + '</h3><ul class="ol-log">' + lg.map(function (e) {
      var r = e.result, ch = r.chg != null ? r.chg : r.spx, mark = r.hit === true ? '○' : r.hit === false ? '×' : '−';
      var res = r.surprise ? '<span class="sub">結果: ' + esc(r.surprise) + (r.actual ? '(' + esc(r.actual) + ')' : '') + ' ・ 見込み「' + esc(e.lean || '') + '」は' + (r.lean_hit ? '当たり' : '外れ') + '</span>' : '';
      return '<li><b>' + mark + '</b> ' + esc(mdDate(e.date)) + ' ' + esc(e.what) + '<span class="sub">見立て ' + esc(e.pred) + ' → ' + esc(r.index || 'S&P 500') + ' ' + pctS(ch) + '</span>' + res + '</li>';
    }).join('') + '</ul>';
    return h + '<p class="sub">発表の1週間前から、局面・流れ・市場予想を重ねて規則で出す目安です(AIは使いません)。</p></section>';
  }
  /* ================= 画面: データ(事実) ================= */
  function viewData() {
    var h = '<div class="page-head"><h1>データ</h1><p class="page-q">今日、実際に何がどれだけ動いたか</p><p class="lead">AIの解釈を入れない、数字だけの画面です。価格の動き(業種・指数を動かした銘柄・お金の流れ・金利や為替)と、需給(オプション・出来高・大口の持ち高・日本の主体別)を毎朝集計します。</p></div>';
    if (!anReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    if (!AN) return h + '<section><h2>' + ico('pulse') + 'データを待っています</h2><p>毎朝のBotがデータを書き出した後に表示されます。</p></section>';
    h += priceDataSec();
    if (AN.flow && Object.keys(AN.flow).length) h += flowDataSec();
    h += '<section><h2>' + ico('pulse') + '長い期間の推移<a class="h-r" href="#market">指標とチャート ›</a></h2><p>金利・為替・指数の数か月〜数年の推移は「指標とチャート」で見られます(公的統計 FRED)。</p></section>';
    h += '<section><h2>' + ico('book') + '詳しく見る</h2><div class="folds">' + fold('shield', 'データの確認', '取得した日付・照合の結果', qualityLine()) + '</div></section>';
    h += helpBox(['VIX', 'ATR', 'セクター', '値がさ株', '騰落レシオ', 'ディストリビューション', '信用倍率'], ['money-flow', 'pro-flows'], '「データ」の画面の数字の読み方を、初心者にも分かるように説明してください: ');
    h += '<p class="disclaimer">数値は公開の統計を自動で集計したものです(CFTCは火曜時点で金曜公表、投資部門別と信用残は前週分)。更新 ' + esc((AN.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
    return h;
  }

  /* ================= 画面: 銘柄検索(割安・割高の判断。DESIGN_STOCK.md) ================= */
  var STOCK_BASE = (function () {
    var h = (typeof location !== 'undefined' && location.hostname) || '', m = h.match(/^([^.]+)\.github\.io$/), repo = (location.pathname || '').split('/')[1];
    return m && repo ? 'https://raw.githubusercontent.com/' + m[1] + '/' + repo + '/stock-data/' : 'stocks-local/';
  })();
  var SIDX = null, sidxP = null, SDOC = {}, stockRange = 252;
  function loadStockIndex() {
    if (!sidxP) sidxP = fetch(STOCK_BASE + 'index.json?t=' + Math.floor(Date.now() / 600000)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) { SIDX = d; if (curName === 'stock' || (curName === 'home' && d)) { var y = window.scrollY; route(); window.scrollTo(0, y); } return d; });
    return sidxP;
  }
  function loadStock(sym) {
    if (SDOC[sym]) return;
    SDOC[sym] = 'loading';
    fetch(STOCK_BASE + 's/' + encodeURIComponent(sym) + '.json?t=' + Math.floor(Date.now() / 600000)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) { SDOC[sym] = d || 'none'; if (curName === 'stock') route(); });
  }
  function normSym(q) {
    q = String(q || '').trim(); if (!q) return '';
    var u = q.toUpperCase().replace(/\s+/g, '').replace(/^([A-Z]+)\.([A-Z])$/, '$1-$2');
    if (/^\d{3}[0-9A-Z]$/.test(u)) u += '.T';   // 東証のコード(285A のような英字入りの新しいコードも)
    if (SIDX && SIDX.stocks) {
      if (SIDX.stocks.some(function (x) { return x.sym === u; })) return u;
      var nq = norm(q), hit = SIDX.stocks.filter(function (x) { return norm(x.name).indexOf(nq) >= 0 || x.en.toUpperCase().indexOf(q.toUpperCase()) >= 0; });   // ひらがな・全角でも引ける
      if (hit.length === 1) return hit[0].sym;
    }
    return u;
  }
  function stockMatches(q) {
    if (!SIDX || !SIDX.stocks) return [];
    q = String(q || '').trim(); if (!q) return [];
    var U = q.normalize('NFKC').toUpperCase(), nq = norm(q);
    var srt = function (s) { return s.split('').sort().join(''); }, SU = U.length >= 3 ? srt(U) : null;   // 文字の入れ違い(LEAS → LAES)も候補に出す
    return SIDX.stocks.filter(function (x) { return x.sym.indexOf(U) === 0 || x.sym.replace('.T', '') === U || norm(x.name).indexOf(nq) >= 0 || x.en.toUpperCase().indexOf(U) >= 0 || (SU && srt(x.sym) === SU); }).slice(0, 8);
  }
  var LABEL_POS = { '割安': 0, 'やや割安': 1, '妥当': 2, 'やや割高': 3, '割高': 4 };
  function labelCls(l) { return /割安/.test(l || '') ? 'up' : /割高/.test(l || '') ? 'down' : ''; }
  function stockChart(px, n) {
    var d = px.slice(-n), W = 640, H = 300, VH = 46, pad = n <= 30 ? 18 : 8;
    if (d.length < 2) return '';
    var cl = d.map(function (r) { return r[4]; }), all = px.map(function (r) { return r[4]; });
    var smaAt = function (k, i) { var j = px.length - d.length + i; if (j + 1 < k) return null; var sum = 0; for (var t = j - k + 1; t <= j; t++) sum += all[t]; return sum / k; };
    var s50 = d.map(function (_, i) { return smaAt(50, i); }), s200 = d.map(function (_, i) { return smaAt(200, i); });
    var vals = cl.concat(s50, s200).filter(function (x) { return x != null; }), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var X = function (i) { return pad + i * (W - pad * 2) / (d.length - 1); }, Y = function (v) { return pad + (hi - v) / (hi - lo || 1) * (H - VH - pad * 2); };
    var line = function (xs) { var p = ''; xs.forEach(function (v, i) { if (v == null) return; p += (p ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }); return p; };
    var vmax = Math.max.apply(null, d.map(function (r) { return r[5] || 0; })) || 1;
    var up = cl[cl.length - 1] >= cl[0];
    var area = line(cl) + 'L' + X(d.length - 1).toFixed(1) + ' ' + (H - VH - pad) + 'L' + X(0).toFixed(1) + ' ' + (H - VH - pad) + 'Z';
    var bars = d.map(function (r, i) { var hgt = (r[5] || 0) / vmax * (VH - 6); return '<rect x="' + (X(i) - 1).toFixed(1) + '" y="' + (H - hgt).toFixed(1) + '" width="2" height="' + hgt.toFixed(1) + '" fill="' + (i && r[4] < d[i - 1][4] ? '#c4122f' : '#0a7d3c') + '" opacity="0.35"/>'; }).join('');
    var ticks = '', last = '', short = d.length <= 30;
    if (short) d.forEach(function (r, i) { if ((i - 1) % 5 === 0 && i < d.length - 1) ticks += '<text x="' + X(i).toFixed(1) + '" y="' + (H - VH - 1) + '" class="sc-t" text-anchor="middle">' + Number(r[0].slice(5, 7)) + '/' + Number(r[0].slice(8, 10)) + '</text>'; });
    else d.forEach(function (r, i) { var m = r[0].slice(0, 7); if (m !== last && i > 3 && i < d.length - 4) { ticks += '<text x="' + X(i).toFixed(1) + '" y="' + (H - VH - 1) + '" class="sc-t">' + Number(r[0].slice(5, 7)) + '月</text>'; } last = m; });
    // 1か月はローソク足(始値・高値・安値・終値)。それより長い期間は終値の線
    var candles = '';
    if (short) {
      var hl = d.map(function (r) { return [r[2] == null ? r[4] : r[2], r[3] == null ? r[4] : r[3]]; });
      lo = Math.min(lo, Math.min.apply(null, hl.map(function (x) { return x[1]; }))); hi = Math.max(hi, Math.max.apply(null, hl.map(function (x) { return x[0]; })));
      var cw = Math.max(3, (W - pad * 2) / d.length * 0.6);
      candles = d.map(function (r, i) {
        var o = r[1] == null ? r[4] : r[1], c = r[4], up2 = c >= o, col = up2 ? '#0a7d3c' : '#c4122f', y1 = Y(Math.max(o, c)), y2 = Y(Math.min(o, c));
        return '<line x1="' + X(i).toFixed(1) + '" x2="' + X(i).toFixed(1) + '" y1="' + Y(hl[i][0]).toFixed(1) + '" y2="' + Y(hl[i][1]).toFixed(1) + '" stroke="' + col + '" stroke-width="1.2"/>' +
          '<rect x="' + (X(i) - cw / 2).toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + Math.max(1, y2 - y1).toFixed(1) + '" fill="' + (up2 ? '#fff' : col) + '" stroke="' + col + '" stroke-width="1.2"/>';
      }).join('');
      area = '';
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="schart" role="img" aria-label="株価の推移">' +
      (area ? '<path d="' + area + '" fill="' + (up ? 'rgba(10,125,60,0.08)' : 'rgba(196,18,47,0.07)') + '"/>' : '') + bars +
      '<path d="' + line(s200) + '" fill="none" stroke="#1d5fa8" stroke-width="1.5" stroke-dasharray="5 4"/>' +
      '<path d="' + line(s50) + '" fill="none" stroke="#8a6100" stroke-width="1.5"/>' +
      (candles || '<path d="' + line(cl) + '" fill="none" stroke="#141414" stroke-width="2"/>') + ticks +
      '<text x="' + (W - pad) + '" y="' + (pad + 10) + '" class="sc-t" text-anchor="end">' + fmtN(hi) + '</text><text x="' + (W - pad) + '" y="' + (H - VH - pad - 4) + '" class="sc-t" text-anchor="end">' + fmtN(lo) + '</text></svg>' +
      '<p class="sc-leg">' + (short ? 'ローソク足(白=上昇・赤=下落) ' : '<span class="lg l-c"></span>終値 ') + '<span class="lg l-50"></span>50日線 <span class="lg l-200"></span>200日線(点線) ・ 下は出来高</p>';
  }
  /* 銘柄の判断の横に、市場全体の状況(月末の規則・注意の度合い・VIX)。個別が割安でも、市場の注意が高ければ売買は小さく */
  function marketLine(d) {
    var S = AN && AN.strategy, v = S && S[d.mkt === 'jp' ? 'jp' : 'us'];
    if (!v || !v.rule) return '';
    var op = AN.flow && AN.flow.options, vix = op && op.items && op.items['^VIX'], c = v.caution || {};
    var hot = /高/.test(c.level || '');
    return '<div class="notice"><strong>市場全体(' + esc(v.name) + ')</strong>: 月末の規則は「' + (v.rule.position === 100 ? '投資' : '待機') + '」、注意の度合いは「' + esc(c.level || '—') + '」(1回の売買の目安: ' + esc(c.size || '—') + ')' +
      (vix ? '、VIX ' + vix.last + '(1年の' + vix.pct1y + '%の位置)' : '') + '。' +
      (hot ? 'この銘柄の判断がどうであれ、市場全体の注意が高い間は、1回の売買を小さくし損切りを近めに置くのが定石です。' : '市場全体の注意は高くありません。') +
      ' <a href="#plan">戦略 ›</a></div>';
  }
  /* 銘柄の判断の答え合わせ: 割安と判断した銘柄は指数を上回ったか、割高は下回ったか(20・60営業日後) */
  /* 判断の規則の検証(過去のデータで、規則が先の騰落を当てたか。backtest_stocks.py が毎月作る) */
  var SBT = null, sbtP = null;
  function loadBacktest() {
    if (!sbtP) sbtP = fetch('data/stock_backtest.json?t=' + Math.floor(Date.now() / 3600000)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) { SBT = d; if (curName === 'stock' && d) { var y = window.scrollY; route(); window.scrollTo(0, y); } return d; });
    return sbtP;
  }
  var FACTOR_NAME = { pe_hist: '自分の過去のPER', ps_hist: '自分の過去のPSR(EV/売上)', peg: 'PEG', pb: '業種と比べたPBR', fcf: 'FCF利回り', ev: '業種と比べたEV/EBITDA', pe_sector: '業種と比べたPER', fwd: '利益の伸びの見込み', pb_hist: '自分の過去のPBR', ev_hist: '自分の過去のEV/EBITDA', growth: '利益の伸びを割り引いたPER', opa: '稼ぐ力(営業利益÷総資産)', accr: '利益の質(利益と現金の差)' };
  function backtestHTML() {
    loadBacktest();
    var b = SBT; if (!b || !b.labels) return '';
    var L = ['割安', 'やや割安', '妥当', 'やや割高', '割高'];
    var lt = '<div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">判断</th><th>件数</th><th>1か月後</th><th>3か月後</th><th>3か月後の的中率</th></tr></thead><tbody>' +
      L.filter(function (l) { return b.labels[l]; }).map(function (l) { var x = b.labels[l], a = x.ex20 || {}, c = x.ex60 || {}; return '<tr><td class="l"><span class="pill ' + labelCls(l) + '">' + l + '</span></td><td>' + (c.n || a.n || 0) + '</td><td class="' + (a.avg > 0 ? 'up' : 'down') + '">' + sgnN(a.avg, 2, '%') + '</td><td class="' + (c.avg > 0 ? 'up' : 'down') + '">' + sgnN(c.avg, 2, '%') + '</td><td>' + (c.hit == null ? '—' : c.hit + '%') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    var fs = Object.keys(b.factors || {}).map(function (k) { var x = (b.factors[k] || {}).ex60 || {}; return [k, x]; }).sort(function (p, q) { return (q[1].spread || -99) - (p[1].spread || -99); });
    var ft = '<div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">要因</th><th>割安側−割高側(3か月後)</th><th>順位相関</th></tr></thead><tbody>' +
      fs.map(function (p) { return '<tr><td class="l">' + esc(FACTOR_NAME[p[0]] || p[0]) + '</td><td class="' + (p[1].spread > 0 ? 'up' : 'down') + '">' + sgnN(p[1].spread, 2, '%') + '</td><td class="sub">' + (p[1].ic == null ? '—' : p[1].ic) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    return '<section><h2>' + ico('chat') + '判断の規則の検証(過去のデータ)</h2>' +
      '<p>過去の各四半期の時点で、その時に分かっていた数字だけでこの規則を動かし、その後の騰落を指数と比べました(' + esc((b.from || '').slice(0, 7).replace('-', '/')) + '〜' + esc((b.to || '').slice(0, 7).replace('-', '/')) + '、' + b.n + '件。数字は決算の発表の後(' + (b.lag_days || 45) + '日後)に分かったものとして扱い、先読みを避けています)。</p>' +
      '<p class="st-sum">結果: <b>1か月後を当てる力はほぼありません</b>。<b>3か月後は弱いながら割安側が優位</b>です(規則の点数と3か月後の指数との差の順位相関 ' + ((b.score_ic || {}).ex60 == null ? '—' : b.score_ic.ex60) + ')。割安・割高の判断は、確率をわずかに傾ける材料であり、これだけで売買を決めるものではありません。</p>' +
      '<h3 class="mini-h">判断ごとの、その後の指数との差(平均)</h3>' + lt +
      '<h3 class="mini-h">要因ごとの効き目</h3>' + ft +
      '<p class="sub">この結果から、効き目の弱かった「業種と比べたPER」「EV/EBITDA」の重みを下げ、逆向きだった「利益の伸びの見込み」を点数から外し、「自分の過去のPSR」「PBR」を重くしました(2026-11-29)。同じ期間で調整したため、見かけより良く見える面があります。毎朝の判断の答え合わせ(上)で、これからの成績を確かめます。毎月作り直します(最終 ' + esc((b.updated || '').slice(0, 10)) + ')。</p></section>';
  }
  function stockTrackHTML(t) {
    if (!t) return '';
    var H = [['h20', '約1か月後(20営業日)'], ['h60', '約3か月後(60営業日)']], L = ['割安', 'やや割安', '妥当', 'やや割高', '割高'];
    var any = H.some(function (x) { return t[x[0]] && Object.keys(t[x[0]]).length; });
    var body = any ? H.map(function (x) {
      var g = t[x[0]] || {};
      if (!Object.keys(g).length) return '<h3 class="mini-h">' + x[1] + '</h3><p class="sub">まだ採点できる記録がありません。</p>';
      return '<h3 class="mini-h">' + x[1] + '</h3><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">判断</th><th>件数</th><th>指数との差(平均)</th><th>的中率</th></tr></thead><tbody>' +
        L.filter(function (l) { return g[l]; }).map(function (l) { var v = g[l]; return '<tr><td class="l"><span class="pill ' + labelCls(l) + '">' + l + '</span></td><td>' + v.n + '</td><td class="' + (v.avg > 0 ? 'up' : v.avg < 0 ? 'down' : '') + '">' + sgnN(v.avg, 2, '%') + '</td><td>' + v.hit + '%</td></tr>'; }).join('') + '</tbody></table></div>';
    }).join('') : '<p>毎朝の判断と終値を記録しています(' + (t.n_days || 0) + '日分、' + esc(mdDate(t.since || '')) + 'から)。判断した日から20営業日たつと、最初の採点が出ます。</p>';
    return '<section><h2>' + ico('redo') + '判断の答え合わせ</h2>' + body + '<p class="sub">割安と判断した銘柄が同じ期間の指数(米国=S&amp;P 500、日本=TOPIX)を上回れば的中、割高と判断した銘柄が下回れば的中。レバレッジ・インバース型は除く。判断の規則を見直す材料にします。</p></section>';
  }
  /* オプションと決算の画面の部品(2026-12-02)。o: options.py の要約、eh: 過去の決算の反応 */
  function optCore(o, unit) {
    if (!o) return '';
    var u = unit || '', f = function (x) { return x == null ? '—' : (+x).toLocaleString('ja-JP', { maximumFractionDigits: 2 }) + u; };
    var mv = (o.moves || []).map(function (m) { return '<tr><td class="l">' + esc(mdDate(m.exp)) + '満期(あと' + m.days + '日)</td><td>±' + m.move + '%</td><td>' + m.iv + '%</td></tr>'; }).join('');
    return (mv ? '<div class="table-wrap"><table class="num"><thead><tr><th class="l">満期</th><th>予想変動幅</th><th>IV(年率)</th></tr></thead><tbody>' + mv + '</tbody></table></div>' : '') +
      '<div class="kstrip">' +
      '<div class="kv"><span class="kv-n">プットウォール(下値の目安)</span><strong class="kv-v">' + f(o.put_wall) + '</strong><span class="kv-c">' + (o.put_wall_oi ? '建玉 ' + o.put_wall_oi.toLocaleString() : '') + '</span></div>' +
      '<div class="kv"><span class="kv-n">コールウォール(上値の目安)</span><strong class="kv-v">' + f(o.call_wall) + '</strong><span class="kv-c">' + (o.call_wall_oi ? '建玉 ' + o.call_wall_oi.toLocaleString() : '') + '</span></div>' +
      '<div class="kv"><span class="kv-n">マックスペイン</span><strong class="kv-v">' + f(o.max_pain) + '</strong><span class="kv-c">' + esc(mdDate(o.main_exp || '')) + '満期</span></div>' +
      '<div class="kv"><span class="kv-n">プット÷コール(建玉)</span><strong class="kv-v">' + (o.pc_oi == null ? '—' : o.pc_oi) + '</strong><span class="kv-c">出来高では ' + (o.pc_vol == null ? '—' : o.pc_vol) + '</span></div>' +
      (o.gex != null ? '<div class="kv"><span class="kv-n">ディーラーのガンマ(推計)</span><strong class="kv-v ' + (o.gex > 0 ? 'up' : 'down') + '">' + (o.gex > 0 ? 'プラス' : 'マイナス') + '</strong><span class="kv-c">' + (o.gamma_flip ? '切り替わり ' + f(o.gamma_flip) : '') + '</span></div>' : '') +
      '</div>';
  }
  function earnHist(eh) {
    if (!eh || !eh.items) return '';
    var pk = Object.keys(eh.peers || {});
    return '<h3 class="mini-h">過去の決算の翌日の動き<span class="sub mini-s">決算日は推定(四半期末から15〜55日後で最も大きく動いた日)</span></h3>' +
      '<p>過去' + eh.n + '回の平均 <strong>±' + eh.avg_abs + '%</strong>(最大 ±' + eh.max_abs + '%、上げた回 ' + eh.up + '/' + eh.n + ')' +
      pk.map(function (k) { var p = eh.peers[k]; return '。同じ日の' + esc(k) + 'は平均 ±' + p.avg_abs + '%(同じ向き ' + p.same_dir + '/' + p.n + '回)'; }).join('') + '</p>' +
      '<div class="table-wrap"><table class="num"><thead><tr><th class="l">日付</th><th>この銘柄</th>' + pk.map(function (k) { return '<th>' + esc(k) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      eh.items.slice().reverse().map(function (x) { return '<tr><td class="l">' + esc(mdDate(x.date)) + '</td><td class="' + (x.chg > 0 ? 'up' : 'down') + '">' + sgnN(x.chg, 2, '%') + '</td>' + pk.map(function (k) { return '<td class="' + (x[k] > 0 ? 'up' : 'down') + '">' + (x[k] == null ? '—' : sgnN(x[k], 2, '%')) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function optSection(d) {
    var o = d.opt, eh = d.earnhist;
    if (!o && !eh) return '';
    var em = o && o.earn_move, cmp = '';
    if (em && eh && eh.avg_abs) cmp = '<p class="notice">決算(' + esc(mdDate(em.earn_date)) + ')をまたぐ満期までにオプションが織り込む動きは <strong>±' + em.move + '%</strong>。過去の決算の平均 ±' + eh.avg_abs + '% の' + o.earn_vs_hist + '倍' +
      (o.earn_vs_hist > 1.2 ? 'で、いつもより大きな動きを見込んでいます。' : o.earn_vs_hist < 0.8 ? 'で、いつもより小さな動きしか見込んでいません(予想外の結果に弱い)。' : 'で、いつもと同じくらいの動きを見込んでいます。') +
      (eh.peer && eh.peers && eh.peers[eh.peer] ? ' 過去の決算の日、' + esc(eh.peer) + 'は平均 ±' + eh.peers[eh.peer].avg_abs + '% 動き、' + eh.peers[eh.peer].n + '回中' + eh.peers[eh.peer].same_dir + '回が同じ向きでした。' : '') + '</p>';
    var rd = (o && o.read) || (eh && eh.read) || [];
    var rdH = rd.length ? '<div class="fviews"><h3 class="mini-h">オプションと決算から読めること<span class="sub mini-s">数字から規則で判定(向きは断定しません)</span></h3><ul class="ev-list">' + rd.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '';
    return '<section><h2>' + ico('target') + 'オプションと決算</h2>' + (rdH || cmp) +
      (o ? '<p class="sub">' + esc((o.updated || '').slice(5, 16).replace('-', '/').replace('T', ' ')) + '時点の建玉と価格(Nasdaq、15分以上遅れ)。ウォールは建玉の多い行使価格で、そこで止まりやすいとされる目安です。必ず止まるわけではありません。</p>' + optCore(o, d.cur === 'JPY' ? '円' : 'ドル') : '<p class="sub">この銘柄のオプションのデータはありません(日本の個別株は無料のデータが無いため)。</p>') +
      earnHist(eh) + '<p class="sub"><a href="#lesson-options-read">オプションの読み方 ›</a></p></section>';
  }
  function viewStock(arg) {
    var h = '<div class="page-head"><h1>銘柄検索</h1><p class="page-q">この銘柄は今、割安か割高か</p>' +
      '<form id="stock-form" class="stock-form" autocomplete="off" role="search"><input id="stock-q" type="search" inputmode="search" placeholder="ティッカー・社名(例: NVDA、7203、キオクシア)" value="' + esc(arg ? arg : '') + '" aria-label="銘柄を検索"><button type="submit" class="btn">調べる</button></form><div id="stock-sug"></div></div>';
    loadStockIndex();
    if (!arg) {
      var ex = ['NVDA', 'AAPL', 'TSLA', '7203.T', '8035.T', 'SOXX', 'SOXL', 'QQQ', 'TQQQ', 'SPY', '1570.T'];
      h += '<section><h2>' + ico('search') + '例</h2><div class="chips">' + ex.map(function (x) { return '<a class="chip" href="#stock-' + x + '">' + x + '</a>'; }).join('') + '</div>';
      if (SIDX && SIDX.stocks) {
        var plain = function (x) { return !x.lev || x.lev === 1; };   // レバレッジ・インバース型は指数の判断なので一覧に入れない
        var cheap = SIDX.stocks.filter(function (x) { return x.label === '割安' && plain(x); }).sort(function (a, b) { return b.score - a.score; }).slice(0, 8);
        var rich = SIDX.stocks.filter(function (x) { return x.label === '割高' && plain(x); }).sort(function (a, b) { return a.score - b.score; }).slice(0, 8);
        var row = function (x) { return '<li><a href="#stock-' + x.sym + '"><b>' + esc(x.sym) + '</b> ' + esc(x.name) + '<span class="sub"> ' + esc(x.sector) + '</span><span class="pill ' + labelCls(x.label) + '">' + esc(x.label) + '</span></a></li>'; };
        h += '<p class="sub">対象は米国と日本の主要な個別株と人気のETF、計 ' + SIDX.n + ' 銘柄(毎朝7:40ごろに更新。最終 ' + esc((SIDX.updated || '').slice(5, 16).replace('-', '/').replace('T', ' ')) + ')。</p></section>' +
          '<div class="dash"><section class="span-6"><h2>' + ico('target') + '今日、割安と判断した銘柄</h2><ul class="slist">' + cheap.map(row).join('') + '</ul></section>' +
          '<section class="span-6"><h2>' + ico('target') + '今日、割高と判断した銘柄</h2><ul class="slist">' + rich.map(row).join('') + '</ul></section></div>' + stockTrackHTML(SIDX.track) + backtestHTML();
      } else h += '<p class="sub">銘柄の一覧を読み込み中…(初回の更新の前は表示されません)</p></section>';
      return h;
    }
    var sym = normSym(arg);
    if (sym !== arg && SIDX) { location.replace('#stock-' + sym); return h; }
    var d = SDOC[sym];
    if (!d) { loadStock(sym); return h + '<section><p class="sub">' + esc(sym) + ' を読み込み中…</p></section>'; }
    if (d === 'loading') return h + '<section><p class="sub">' + esc(sym) + ' を読み込み中…</p></section>';
    if (d === 'none') {
      var sg = stockMatches(arg);
      return h + '<section><h2>' + ico('search') + '「' + esc(arg) + '」は対象の銘柄にありません</h2><p>今は米国(約230)と日本(約190)の各業種の主要な約420銘柄と、人気のETF約30本を毎朝判断しています。' + (sg.length ? '近い候補:' : '') + '</p>' + (sg.length ? '<div class="chips">' + sg.map(function (x) { return '<a class="chip" href="#stock-' + x.sym + '">' + esc(x.sym) + ' ' + esc(x.name) + '</a>'; }).join('') + '</div>' : '') + '</section>';
    }
    var i = d.ind || {}, v = d.val || {}, j = d.judge || {}, sc = d.sec || {}, cur = d.cur === 'JPY' ? '円' : d.cur === 'USD' ? 'ドル' : (d.cur || '');
    // 1. ティッカー
    h += '<section class="st-head"><div class="st-sym">' + esc(d.sym) + '</div><div class="st-name"><b>' + esc(d.name) + '</b><span class="sub">' + esc(d.en) + ' ・ ' + esc(d.exch || '') + ' ・ ' + (d.etf ? 'ETF(' + esc(d.desc || '') + ')' : esc(d.sector)) + '</span></div>' +
      '<div class="st-px"><b>' + fmtN(i.last) + '</b><span class="sub">' + esc(cur) + '</span> <span class="' + (i.chg1 > 0 ? 'up' : i.chg1 < 0 ? 'down' : '') + '">' + pctS(i.chg1) + '</span><span class="sub"> ・ ' + esc(mdDate(i.date)) + 'の終値</span></div>' +
      (d.earn ? '<div class="st-earn' + (d.earn[2] != null && d.earn[2] <= 14 ? ' soon' : '') + '">次の決算 ' + esc(mdDate(d.earn[0])) + (d.earn[1] ? ' ' + esc(d.earn[1]) : '') + (d.earn[2] != null ? '(あと' + d.earn[2] + '日)' : '') + '</div>' : '') + '</section>';
    // 2. チャート
    h += '<section class="st-chart"><div class="seg small" role="group" aria-label="期間">' + [[21, '1か月'], [63, '3か月'], [126, '6か月'], [252, '1年']].map(function (x) { return '<button type="button" data-srange="' + x[0] + '" class="' + (stockRange === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>' + stockChart(d.px || [], stockRange) + '</section>';
    // 3. 割安・割高の判断
    var pos = LABEL_POS[j.label];
    h += '<section class="st-judge"><h2>' + ico('target') + '割安・割高の判断</h2>' + (j.label ? '<p class="st-label ' + labelCls(j.label) + '">' + esc(j.label) + '</p>' +
      '<div class="st-meter" aria-label="割安から割高の目盛り">' + ['割安', 'やや割安', '妥当', 'やや割高', '割高'].map(function (x, k) { return '<span class="' + (k === pos ? 'on ' + labelCls(x) : '') + '">' + x + '</span>'; }).join('') + '</div>' : '<p class="st-label">判断できません</p>') +
      '<p class="sub">確信度 ' + esc(j.conf || '—') + ' ・ 業績から見た値段(時間軸は3か月以上。過去の検証では1か月先を当てる力は見られず、3か月先も弱い。<a href="#stock">検証 ›</a>)。点数 ' + (j.score == null ? '—' : (j.score > 0 ? '+' : '') + j.score) + '(割安側+2〜割高側−2)</p>' +
      '<div class="st-tech"><span class="pill ' + (j.tech && j.tech.trend === '上昇トレンド' ? 'up' : j.tech && j.tech.trend === '下落トレンド' ? 'down' : 'flat') + '">値位置: ' + esc(j.tech ? j.tech.trend : '—') + '</span>' + (j.tech && j.tech.stretch ? '<span class="pill flat">' + esc(j.tech.stretch) + '</span>' : '') + '<span class="sub">' + esc(j.tech ? j.tech.notes.join(' ・ ') : '') + '(買い時かどうかは別の軸。時間軸は数日〜数週)</span></div>' +
      '<p class="st-sum">' + esc(j.summary || '') + '</p>' + marketLine(d) +
      (d.etf && j.label ? '<p class="sub">ETFにはPERの記録が無いため、中身に近い' + (d.basket_n || '') + '銘柄(この一覧の個別株)のPER等から推計しています。</p>' : '') +
      (j.lev ? '<div class="notice"><strong>' + (j.lev.lev < 0 ? 'インバース' : 'レバレッジ') + '型(' + j.lev.lev + '倍)の注意</strong><br>' +
        '毎日の値動きの' + j.lev.lev + '倍を目指すため、長く持つと元の指数の' + j.lev.lev + '倍にはなりません。' +
        (j.lev.drag != null ? '元の指数の変動率 年' + j.lev.vol + '%では、指数が1年横ばいでも約' + Math.round(j.lev.drag) + '%目減りする計算です。' : '') +
        (j.lev.r12m != null && j.lev.under_r12m != null ? '<br>直近1年: このETF ' + pctS(j.lev.r12m) + ' / 元の指数(' + esc(d.under || '') + ') ' + pctS(j.lev.under_r12m) + ' / 単純な' + j.lev.lev + '倍なら ' + pctS(j.lev.ideal) : '') + '</div>' : '') + '</section>';
    // 4. 理由
    var pts = j.parts || [];
    h += '<section><h2>' + ico('chat') + '理由(なぜそう判断したか)</h2><ol class="st-why">' + pts.map(function (p) {
      var sd = p.score == null ? '' : p.score > 0 ? '割安側 +' + p.score : p.score < 0 ? '割高側 ' + p.score : '中立';
      return '<li><div class="cause-h"><strong>' + esc(p.name) + '</strong>' + (sd ? '<span class="pill ' + (p.score > 0 ? 'up' : p.score < 0 ? 'down' : 'flat') + '">' + sd + '</span>' : '') + (p.w ? '<span class="sub">重み ' + p.w + '</span>' : '') + '</div><p>' + esc(p.text) + '</p></li>';
    }).join('') + '</ol>' +
      '<div class="fviews"><ul class="fv-l"><li class="fv-trader"><span class="fv-h"><b>プロのトレーダーなら</b><span class="sub">数日〜数週</span></span><p>' + esc(j.trader || '') + '</p></li>' +
      '<li class="fv-investor"><span class="fv-h"><b>プロの投資家なら</b><span class="sub">数か月〜数年</span></span><p>' + esc(j.investor || '') + '</p></li>' +
      '<li class="fv-analyst"><span class="fv-h"><b>判断が変わる条件</b><span class="sub">ここを見張る</span></span><p>' + (j.changes || []).map(esc).join('。<br>') + (j.changes && j.changes.length ? '。' : '') + '</p></li></ul></div></section>';
    // 4a. オプションと決算(2026-12-02): 予想変動幅・ウォール・ガンマ、過去の決算の反応と関連ETFへの波及
    h += optSection(d);
    // 4b. この銘柄の過去の判断(判断した日から20・60営業日後、指数と比べてどうだったか)
    if (d.past && d.past.length) h += '<section><h2>' + ico('redo') + 'この銘柄の過去の判断</h2><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">判断した日</th><th class="l">判断</th><th>期間</th><th>指数との差</th></tr></thead><tbody>' +
      d.past.slice().reverse().map(function (p) { var ok = /割安/.test(p[2]) ? p[3] > 0 : /割高/.test(p[2]) ? p[3] < 0 : Math.abs(p[3]) < 3; return '<tr><td class="l">' + esc(mdDate(p[0])) + '</td><td class="l"><span class="pill ' + labelCls(p[2]) + '">' + esc(p[2]) + '</span></td><td>' + p[1] + '営業日</td><td class="' + (ok ? 'up' : 'down') + '">' + sgnN(p[3], 1, '%') + (ok ? ' 的中' : ' 外れ') + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    // 5. インジケーター等
    var row = function (k, a, b, c) { return '<tr><td class="l">' + k + '</td><td>' + a + '</td><td class="sub">' + (b || '') + '</td><td class="sub">' + (c || '') + '</td></tr>'; };
    var x = function (n, dd, u) { return n == null ? '—' : fmtN(n, dd) + (u || ''); };
    var mc = v.mcap == null ? '—' : d.cur === 'JPY' ? fmtN(v.mcap / 1e12, 2) + '兆円' : fmtN(v.mcap / 1e9, 1) + '億ドル'.replace('億', '0億').replace('0億ドル', '億ドル');
    if (v.mcap != null && d.cur !== 'JPY') mc = fmtN(v.mcap / 1e8, 0) + '億ドル';
    var tbl = function (title, head, rows) { return '<h3 class="mini-h">' + title + '</h3><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">指標</th><th>この銘柄</th><th>' + head[0] + '</th><th>' + head[1] + '</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'; };
    var memH = d.etf && d.members && d.members.length ? '<h3 class="mini-h">中身の推計に使った銘柄(時価総額の大きい順)</h3><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">銘柄</th><th>比重</th><th>実績PER</th><th>自分の過去</th></tr></thead><tbody>' +
      d.members.map(function (m) { return '<tr><td class="l"><a href="#stock-' + esc(m[0]) + '">' + esc(m[0]) + '</a> ' + esc(m[1]) + '</td><td>' + m[2] + '%</td><td>' + (m[3] == null ? '—' : m[3] + '倍') + '</td><td class="sub">' + (m[4] == null ? '' : '下から' + m[4] + '%') + '</td></tr>'; }).join('') + '</tbody></table></div><p class="sub">比重はこの一覧の中での時価総額の割合で、ETFの実際の組み入れ比率とは違います。</p>' : '';
    if (d.etf) {
      h += '<section><h2>' + ico('grid') + 'インジケーター等</h2>' + memH +
        tbl('中身の値段の高さ(推計)', ['', '読み方'], [row('実績PER', x(v.pe, 1, '倍'), '', '時価総額で加重'), row('予想PER', x(v.fpe, 1, '倍'), '', ''), row('PEG(中央値)', x(v.peg, 2), '', '1未満=成長に比べ割安'),
          row('中身の自分の過去との比較', v.pe_pct == null ? '—' : '下から' + v.pe_pct + '%', '', ''), row('PBR', x(v.pb, 2, '倍'), '', ''), row('EV/EBITDA', x(v.ev_ebitda, 1, '倍'), '', ''), row('EPSの前年比(中央値)', v.eps_yoy == null ? '—' : sgnN(v.eps_yoy, 0, '%'), '', ''), row('分配金の利回り(直近1年)', i.div_yield == null ? '—' : x(i.div_yield, 2, '%'), '', 'このETF')]) +
        tbl('値位置・テクニカル(このETF)', ['', '読み方'], [
          row('52週の高値・安値', x(i.hi52) + ' / ' + x(i.lo52), '', i.pos52 != null ? 'その中の' + Math.round(i.pos52) + '%の位置' : ''), row('高値から', sgnN(i.from_hi, 1, '%'), '', ''),
          row('50日線', x(i.sma50), '', i.d50 != null ? '乖離 ' + sgnN(i.d50, 1, '%') : ''), row('200日線', x(i.sma200), '', (i.d200 != null ? '乖離 ' + sgnN(i.d200, 1, '%') : '') + (i.s200_up == null ? '' : i.s200_up ? ' ・ 上向き' : ' ・ 下向き')),
          row('RSI(14日)', x(i.rsi, 0), '', '70超=買われ過ぎ・30未満=売られ過ぎ'), row('ATR(14日の平均の値幅)', x(i.atr, 2, '%'), '', '損切りの幅の目安は2倍'),
          row('変動率(20日・年率)', x(i.vol20, 0, '%'), '', ''), row('騰落 1か月 / 3か月', sgnN(i.r1m, 1, '%') + ' / ' + sgnN(i.r3m, 1, '%'), '', ''), row('騰落 6か月 / 1年', sgnN(i.r6m, 1, '%') + ' / ' + sgnN(i.r12m, 1, '%'), '', ''),
          row('出来高(50日平均の何倍)', x(i.vratio, 2, '倍'), '', '')]) + '</section>';
      h += '<p class="disclaimer">ETFの値段の高さは、中身に近い個別株(この一覧の銘柄)からの推計です。信託報酬・純資産・実際の組み入れ比率は扱っていません。レバレッジ型・インバース型は短期の売買向けの商品です。特定の銘柄の売買をすすめるものではありません。更新 ' + esc((d.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
      return h;
    }
    h += '<section><h2>' + ico('grid') + 'インジケーター等</h2>' +
      tbl('バリュエーション(値段の高さ)', ['業種の中央値', '自分の過去'], [
        row('実績PER', x(v.pe, 1, '倍'), x(sc.pe, 1, '倍'), v.pe_med ? '中央値 ' + x(v.pe_med, 1, '倍') + (v.pe_pct != null ? ' ・ 下から' + v.pe_pct + '%' : '') : ''),
        row('予想PER', x(v.fpe, 1, '倍'), '', ''), row('PEG', x(v.peg, 2), '', '1未満=成長に比べ割安'),
        row('PBR', x(v.pb, 2, '倍'), x(sc.pb, 2, '倍'), ''), row(v.ps_ev ? 'EV/売上(PSRの代わり)' : 'PSR', x(v.ps, 1, '倍'), x(sc.ps, 1, '倍'), v.ps_pct != null ? '下から' + v.ps_pct + '%' : ''),
        row('EV/EBITDA', x(v.ev_ebitda, 1, '倍'), x(sc.ev_ebitda, 1, '倍'), ''), row('EV/売上', x(v.ev_rev, 1, '倍'), '', ''),
        row('FCF利回り', x(v.fcf_yield, 1, '%'), '', '4%以上=現金の面で割安'), row('配当利回り(直近1年)', i.div_yield == null ? '—' : x(i.div_yield, 2, '%'), '', ''), row('時価総額', mc, '', '')]) +
      (v.adr ? '<p class="sub">ADR(米国で取引される外国株)は決算の通貨と株数の単位が株価と違うため、PER・PBRは計算していません。</p>' : v.derived ? '<p class="sub">PER・PBR・時価総額は、決算の純利益(直近4四半期)・株数・自己資本と今の株価から計算しています(株式分割は調整済み)。予想PER・PEG・売上は今は取れません。</p>' : '') +
      tbl('業績', ['', ''], [row('EPSの前年比(四半期)', v.eps_yoy == null ? '—' : sgnN(v.eps_yoy, 0, '%'), '', ''), row('売上の前年比(四半期)', v.rev_yoy == null ? '—' : sgnN(v.rev_yoy, 0, '%'), '', ''),
        row('EPS(直近4四半期の合計)', x(v.eps_ttm, 2), '', ''), row('純利益率(年間)', x(v.margin, 1, '%'), '', '')]) +
      tbl('値位置・テクニカル', ['', '読み方'], [
        row('52週の高値・安値', x(i.hi52) + ' / ' + x(i.lo52), '', i.pos52 != null ? 'その中の' + Math.round(i.pos52) + '%の位置' : ''),
        row('高値から', sgnN(i.from_hi, 1, '%'), '', ''),
        row('50日線', x(i.sma50), '', i.d50 != null ? '乖離 ' + sgnN(i.d50, 1, '%') : ''), row('200日線', x(i.sma200), '', (i.d200 != null ? '乖離 ' + sgnN(i.d200, 1, '%') : '') + (i.s200_up == null ? '' : i.s200_up ? ' ・ 上向き' : ' ・ 下向き')),
        row('RSI(14日)', x(i.rsi, 0), '', '70超=買われ過ぎ・30未満=売られ過ぎ'), row('MACDのヒストグラム', x(i.macd_hist, 2), '', i.macd_cross ? 'シグナルを' + i.macd_cross : (i.macd_hist > 0 ? '上向きの勢い' : '下向きの勢い')),
        row('ATR(14日の平均の値幅)', x(i.atr, 2, '%'), '', '損切りの幅の目安は2倍'), row('変動率(20日・年率)', x(i.vol20, 0, '%'), '', ''),
        row('騰落 1か月 / 3か月', sgnN(i.r1m, 1, '%') + ' / ' + sgnN(i.r3m, 1, '%'), '', ''), row('騰落 6か月 / 1年', sgnN(i.r6m, 1, '%') + ' / ' + sgnN(i.r12m, 1, '%'), '', ''),
        row('指数との差(3か月)', sgnN(i.rel3m, 1, '%'), '', d.mkt === 'us' ? 'S&P 500(SPY)と比べて' : 'TOPIX(1306)と比べて'), row('出来高(50日平均の何倍)', x(i.vratio, 2, '倍'), '', '')]) +
      tbl('需給', ['', ''], [d.mkt === 'us' ? row('空売りの比率(直近数日の出来高)', d.short_ratio == null ? '取れませんでした' : d.short_ratio + '%', '', 'FINRAの日々の空売り出来高') :
        row('信用買い残・売り残(銘柄別)', '未対応', '', 'JPXの公開形式の都合。市場全体はデータの画面'),
        row('市場全体の需給', '<a href="#data">データ ›</a>', '', 'オプション・出来高・大口の持ち高')]) + '</section>';
    h += '<p class="disclaimer">数値はYahoo Financeの公開データ(日足・バリュエーションの時系列)とFINRAから毎朝自動で集計し、規則にもとづいて判断したものです(AIは使っていません)。アナリストの目標株価・日本株の銘柄別の信用残は扱っていません。特定の銘柄の売買をすすめるものではありません。更新 ' + esc((d.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
    return h;
  }
  /* ================= 画面: ニュース(EconoBot と併合。DESIGN_MERGE.md) ================= */
  var NEWS_SECT = [['stock', '株式市場', 'why'], ['fed', '金融政策', 'outlook'], ['jobs', '雇用・物価', 'data'], ['earnings', '決算・企業', 'stock']];
  var CAT_LINK = { '株式': ['why', 'なぜ動いたか'], '金融政策': ['outlook', 'この先'], '雇用・物価': ['data', 'データ'], '決算': ['stock', '銘柄検索'], '企業': ['stock', '銘柄検索'] };
  function srcLinks(xs) {
    return (xs || []).length ? '<p class="nw-src">出典: ' + xs.map(function (a) { return '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.source || '記事') + (a.time ? ' ' + esc(a.time.slice(5, 16).replace('-', '/').replace('T', ' ')) : '') + '</a>'; }).join(' ・ ') + '</p>' : '';
  }
  function repDate(xs) {   // 出典のうち最も新しい配信日の「11/28の報道」
    var t = (xs || []).map(function (a) { return a.time || ''; }).filter(Boolean).sort().pop();
    return t ? Number(t.slice(5, 7)) + '/' + Number(t.slice(8, 10)) + 'の報道' : '';
  }
  function storyLi(x) {
    return '<li>' + (x.title ? '<strong>' + esc(x.title) + '</strong>' : '') + (x.text ? '<p>' + esc(x.text) + '</p>' : '') +
      (x.why ? '<p class="sub"><b>なぜ:</b> ' + esc(x.why) + '</p>' : '') + (x.effect ? '<p class="sub"><b>影響:</b> ' + esc(x.effect) + '</p>' : '') + srcLinks(x.sources) + '</li>';
  }
  // 「なぜ動いたか」の分析の結論(集めた記事と値動きを突き合わせて、何が本当の原因だったか)。ニュースの更新から1日以内のものだけ
  function whyConclusion(N) {
    var c = AN && AN.ai && AN.ai.ok && AN.ai.chief, rc = c && c.root_cause && c.root_cause.summary;
    if (!rc || !AN.updated || !N.updated) return '';
    if (Math.abs(new Date(N.updated) - new Date(AN.updated)) > 86400000) return '';
    var lead = AN.ai.attribution && AN.ai.attribution.themes && AN.ai.attribution.themes[0];
    return '<p><b>分析の結論(' + (eveningNow() ? esc(mdDate(AN.asof.us)) + ' の米国の取引まで。' : '') + '報道と値動きの照合より):</b> ' + esc(firstS(rc)) + '</p>' +
      (lead ? '<p class="sub">いちばん裏付けのあるテーマ: ' + esc(lead.name) + '(総括記事 ' + lead.wraps + '/' + lead.wraps_total + '本・記事 ' + lead.articles + '本' + (lead.data && lead.data.length ? '・値動き ' + esc(lead.data.slice(0, 2).join('、')) : '') + ')</p>' : '') +
      '<p class="sub"><a href="#why">なぜ動いたか(詳しい分析) ›</a></p>';
  }
  function viewNews() {
    // 中身は EconoBot(株式に関わる経済ニュースを複数の報道機関から日本語で要約)。見た目はアプリのほかの画面と同じ。
    // 指数などの数値は載せない(数値は上の看板・データの画面にある。2026-11-30 Shio)
    var h = '<div class="page-head"><h1>ニュース</h1><p class="page-q">株式に関わる何が報じられたか</p><p class="lead">EconoBot が毎朝、ロイター通信・ブルームバーグ・CNBC・BBC・日本経済新聞・NHK などの記事から株式に関わるニュースを選び、日本語で要点をまとめます。数字は元記事と機械で照合し、合わない文は載せません。</p></div>';
    if (!newsReady) return h + '<section><p class="sub">読み込み中…</p></section>';
    var N = NEWS;
    if (!N) return h + '<section><p>ニュースのデータはまだありません。次の朝の更新(8:00)から表示されます。</p></section>';
    var e = N.econ, M = N.market || {};
    // 同じ出来事の記事は1つにまとめ、出典を並べる(2026-12-12: ブロードコムの記事2本が同じ要約文で2回並んだ)
    // 同じ = 日本語の要約文が同じ、または同じ「動いた銘柄」の記事
    function topMerged(list) {
      var out = [], by = {};
      list.forEach(function (a) {
        var mover = (a.tags || []).filter(function (t) { return t.indexOf('動いた銘柄') === 0; })[0];
        var keys = [a.ja ? 'ja:' + a.ja : '', mover ? 'mv:' + mover : ''].filter(Boolean);
        var hit = keys.map(function (k) { return by[k]; }).filter(Boolean)[0];
        if (hit) { hit.srcs.push(a); keys.forEach(function (k) { by[k] = hit; }); return; }
        var x = Object.assign({}, a, { srcs: [a] });
        out.push(x); keys.forEach(function (k) { by[k] = x; });
      });
      return out;
    }
    // 0. 相場を動かしたニュース(2026-12-11: 大きく動いた銘柄の理由・市場の総括・幅広い話題から集め、重要度の順に機械で選んだもの)
    if ((N.top || []).length) {
      h += '<section class="brief"><h2>' + ico('pulse') + '相場を動かしたニュース</h2><p class="sub">市場全体(株価指数)と大きく動いた業種(半導体など)を伝えた記事を優先し、個別銘柄は業種や市場を動かした例として、重要度の高い順に選んでいます。見出しは報道機関のもの(英語の記事は訳)です。</p><ol class="nw-kp">' +
        topMerged(N.top).map(function (a) {
          var tags = (a.tags || []).map(function (t) { return '<span class="pill down">' + esc(t) + '</span> '; }).join('');
          var body = a.ja ? '<b>' + esc(a.ja) + '</b>' + (a.ja_sub ? '<p class="kp-detail">' + esc(a.ja_sub) + '</p>' : '') + (a.ja === a.title ? '' : '<p class="sub">元記事: ' + esc(a.title) + '</p>')
            : '<b>' + esc(a.title) + '</b>' + (a.desc ? '<p class="kp-detail">' + esc(a.desc) + '</p>' : '');
          return '<li>' + tags + body + srcLinks(a.srcs) + '</li>';
        }).join('') + '</ol></section>';
    }
    // 1. 今日の要点
    if (e) {
      h += '<section class="brief"><h2>' + ico('doc') + '今日の要点<span class="h-r sub">' + esc(agoText(e.summary_at || N.updated)) + '</span></h2>' + (N.lead ? '<p class="why-head">' + esc(N.lead.title) + '</p>' + srcLinks([N.lead]) : e.headline ? '<p class="why-head">' + esc(e.headline) + '</p>' : '') +
        '<p class="sub">見出しと説明は、報道の文をそのまま使っています(AIの作文ではありません)。英語の記事は、英語のまま各社の報道を照らした後に訳しています。</p>' +
        (M.move ? '<p><b>相場の動きの理由(報道より):</b> ' + esc(M.move.text) + '</p>' + srcLinks(M.move.sources) : '') + whyConclusion(N) +
        '<ol class="nw-kp">' + (e.key_points || []).map(function (k) {
          var L = CAT_LINK[k.category];
          return '<li><span class="pill flat">' + esc(k.category || 'その他') + '</span> <b>' + esc(k.text) + '</b>' + (k.detail ? '<p class="kp-detail">' + esc(k.detail) + '</p>' : '') + (k.why ? '<p class="sub">' + (k.detail ? '<b>なぜ・影響:</b> ' : '') + esc(k.why) + '</p>' : '') + srcLinks(k.sources) + (L ? '<p class="sub"><a href="#' + L[0] + '">' + L[1] + ' ›</a></p>' : '') + '</li>';
        }).join('') + '</ol></section>';
    }
    // 2. 分野ごと
    var S = (e && e.sections) || {};
    [['stock', '株式市場', 'why', 'pulse'], ['fed', '金利・FRB', 'outlook', 'compass'], ['jobs', '物価・雇用', 'data', 'grid'], ['earnings', '企業決算', 'stock', 'target']].forEach(function (sc) {
      var xs = S[sc[0]] || [];
      if (!xs.length) return;
      h += '<section><h2>' + ico(sc[3]) + esc(sc[1]) + '<a class="h-r" href="#' + sc[2] + '">関係する画面 ›</a></h2><ul class="nw-l">' + xs.map(storyLi).join('') + '</ul></section>';
    });
    // 3. 主要ニュース
    if (N.major && N.major.length) h += '<section><h2>' + ico('globe') + '主要ニュース</h2><ul class="nw-l">' + N.major.map(function (m) {
      var tags = [].concat(m.area || [], m.category || []).filter(Boolean);
      return '<li>' + tags.map(function (t) { return '<span class="pill flat">' + esc(t) + '</span> '; }).join('') + '<strong>' + esc(m.title || '') + '</strong>' + (m.text ? '<p>' + esc(m.text) + '</p>' : '') +
        ((m.bullets || []).length ? '<ul>' + m.bullets.map(function (b) { return '<li>' + esc(b.text || b) + '</li>'; }).join('') + '</ul>' : '') +
        (m.why_it_matters ? '<p class="sub"><b>私たちへのつながり:</b> ' + esc(m.why_it_matters) + '</p>' : '') + srcLinks(m.sources) + '</li>';
    }).join('') + '</ul></section>';
    // 4. 今後の予定(EconoBot の予定を先に、公式の予定・需給の日程で補う)
    var off = N.official || {}, fd = off.feeds || {};
    var cal = ((e && e.upcoming) || []).map(function (u) { return { date: u.date, what: u.what, sub: '報道から' + (u.sources && u.sources[0] ? '(' + u.sources[0].source + ')' : '') + (u.by === 'weekday' ? ' ・ 日付は記事の曜日と配信日から' : u.by === 'official' ? ' ・ 日付は公式の発表予定から' : '') }; })
      .concat((off.calendar || []).map(function (c) { return { date: c.date, what: c.what, sub: c.src + ' ・ ' + c.time }; }))
      .concat(((AN && AN.flow && AN.flow.calendar) || []).map(function (c) { return { date: c.date, what: c.what, sub: '需給の日程' }; }))
      .filter(function (c) { return c.date && c.what; });
    var norm = function (x) { return String(x).replace(/^\d+月(分)?の?/, '').replace(/^(米国|米|日本)\s*/, '').replace(/[()(）].*$/, '').trim(); };
    var same = function (p, q) { var x = norm(p), y = norm(q); return x && y && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0); };
    cal = cal.filter(function (c, i) { return !cal.some(function (d, j) { return j < i && d.date === c.date && same(d.what, c.what); }); })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (cal.length) h += '<section><h2>' + ico('redo') + '今後の予定</h2><ul class="cal-l">' + cal.slice(0, 14).map(function (c) { return '<li><span class="cal-d"><b>' + esc(mdDate(c.date)) + '</b></span><span><strong>' + esc(c.what) + '</strong><span class="sub">' + esc(c.sub) + '</span></span></li>'; }).join('') + '</ul></section>';
    // 5. 用語
    if ((N.glossary || []).length) h += '<section><h2>' + ico('book') + 'このページに出てきた用語</h2><dl class="nw-gl">' + N.glossary.map(function (g) { return '<dt>' + esc(g[0]) + '</dt><dd>' + esc(g[1]) + '</dd>'; }).join('') + '</dl></section>';
    // 6. 補足と出典
    var A = N.articles || {};
    var offH = Object.keys(fd).length ? Object.keys(fd).map(function (k) {
      return '<h3 class="mini-h">' + esc(fd[k].name) + '</h3><ul class="slist nw-off">' + (fd[k].items || []).map(function (it) { return '<li><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.title) + '<span class="sub"> ' + esc((it.time || '').slice(5, 16).replace('-', '/').replace('T', ' ')) + '</span></a></li>'; }).join('') + '</ul>';
    }).join('') + ((off.errors || []).length ? '<p class="sub">取得できなかったもの: ' + off.errors.map(esc).join('・') + '</p>' : '') : '<p class="sub">取得できませんでした。</p>';
    var artL = function (xs) { return '<ul class="slist nw-off">' + (xs || []).map(function (a) { return '<li><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + (a.ja ? esc(a.ja) + '<span class="sub"> (' + esc(a.title) + ')</span>' : esc(a.title)) + '<span class="sub"> ' + esc(a.source) + ' ' + esc((a.time || '').slice(5, 16).replace('-', '/').replace('T', ' ')) + '</span></a></li>'; }).join('') + '</ul>'; };
    h += '<section><h2>' + ico('book') + '詳しく見る</h2><div class="folds">' + fold('shield', '公式の発表(FRB・日本銀行)', '報道とは別の一次情報', offH) +
      fold('doc', '元記事一覧(' + ((A.econ || []).length + (A.major || []).length) + '本)', '経済・主要ニュースに使った記事', artL((A.econ || []).concat(A.major || []))) + '</div></section>';
    h += '<p class="disclaimer">EconoBot が自動で作成したもので、誤りを含むことがあります。数字は元記事と照合し、合わないものは載せていません。投資判断の根拠にしないでください。更新 ' + esc((N.updated || '').replace('T', ' ').slice(0, 16)) + '</p>';
    return h;
  }

  /* ================= 画面: 使用状況(タブの利用回数。DESIGN_MERGE.md) ================= */
  function countUse(kind, key) {
    var u = state.usage, m = u[kind] || (u[kind] = {}), x = m[key] || (m[key] = { n: 0, first: Date.now(), last: 0 });
    x.n++; x.last = Date.now(); save();
  }
  var USE_NAME = function (k) {
    var p = k.split('-'), base = TITLES[p[0]] || p[0];
    if (p[0] === 'home' && p[1]) { var t = TOPICS.filter(function (x) { return x[0] === p[1]; })[0]; return 'ホーム ・ ' + (t ? t[1] : p[1]); }
    return base;
  };
  function viewUsage() {
    var u = state.usage || { pages: {}, tabs: {} }, days = Math.max(1, Math.round((Date.now() - (u.since || Date.now())) / DAY));
    var rows = function (m, nameFn) {
      var ks = Object.keys(m || {}), tot = ks.reduce(function (a, k) { return a + m[k].n; }, 0) || 1;
      return ks.sort(function (a, b) { return m[a].n - m[b].n; }).map(function (k) {
        var x = m[k], share = x.n * 100 / tot, cand = days >= 14 && share < 2;
        return '<tr class="' + (cand ? 'cand' : '') + '"><td class="l">' + esc(nameFn(k)) + (cand ? ' <span class="pill down">統合の候補</span>' : '') + '</td><td>' + x.n + '</td><td>' + share.toFixed(1) + '%</td><td class="sub">' + (x.last ? new Date(x.last).toLocaleDateString('ja-JP') : '—') + '</td></tr>';
      }).join('');
    };
    var all = Object.keys(NAV).length;
    var unused = [].concat.apply([], NAV.map(function (g) { return g[1].map(function (n) { return n[0]; }); })).filter(function (k) { return k !== 'usage' && !(u.pages || {})[k]; });
    return '<div class="page-head"><h1>使用回数</h1><p class="page-q">どの画面とタブを、どれくらい使っているか</p><p class="lead">この端末のブラウザの中だけで数えています(どこにも送りません)。画面を移った時に1回、画面の中のタブを押した時に1回。記録は ' + days + ' 日分です。使い始めて14日以上たち、全体の2%未満のものに「統合の候補」の印を付けます。</p></div>' +
      '<section><h2>' + ico('grid') + '画面(少ない順)</h2><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">画面</th><th>回数</th><th>割合</th><th>最後に使った日</th></tr></thead><tbody>' + rows(u.pages, USE_NAME) + '</tbody></table></div>' +
      (unused.length ? '<p class="sub">まだ一度も開いていない画面: ' + unused.map(function (k) { return esc(TITLES[k] || k); }).join('・') + '</p>' : '') + '</section>' +
      '<section><h2>' + ico('grid') + '画面の中のタブ(少ない順)</h2><div class="table-wrap"><table class="num st-t"><thead><tr><th class="l">タブ</th><th>回数</th><th>割合</th><th>最後に使った日</th></tr></thead><tbody>' + rows(u.tabs, function (k) { return k.replace(':', ' ・ '); }) + '</tbody></table></div></section>' +
      '<section><h2>' + ico('doc') + '記録を書き出す</h2><p>下のボタンで記録(JSON)をコピーし、Claude に渡すと、使われない画面の整理を相談できます。</p><div class="actions"><button type="button" class="btn" id="usage-copy">記録をコピー</button><button type="button" class="btn ghost" id="usage-reset">記録を消す</button></div><p class="sub" id="usage-msg"></p></section>';
  }

  /* ================= 画面: 通知(2026-12-26) =================
     送るのは GitHub Actions(push.py)。この端末で送り主の鍵と宛先を作り、登録コードを GitHub の Secret に1回だけ貼る。
     サーバーを持たないので、宛先はこの端末と利用者の GitHub の外には出ない。届いたら、端末の中のコードは消す */
  var PKEY = 'kabu-dojo-push', PUSH = { ready: false, sub: null, msg: '', busy: false };
  function pushStore(v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(PKEY) || '{}');
      localStorage.setItem(PKEY, JSON.stringify(v));
    } catch (e) { /* 保存領域が使えなくても動かす */ }
    return v || {};
  }
  function pushEnv() {
    var n = typeof navigator !== 'undefined' ? navigator : {}, ios = /iPhone|iPad|iPod/.test(n.userAgent || '') || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
    var app = !!(n.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
    return { ios: ios, android: /Android/.test(n.userAgent || ''), app: app, ok: !!(n.serviceWorker && window.PushManager && window.Notification && window.crypto && window.crypto.subtle) };
  }
  function pushB64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function pushDraw() { if (curName === 'notify' || curName === 'home') { var y = window.scrollY; route(); window.scrollTo(0, y); } }
  function pushGot(rec) {   // 届いた記録。登録が済んだとわかるので、端末に残した登録コードは消す
    var s = pushStore();
    if (!rec || (s.last && s.last.got >= rec.got)) return false;
    s.last = rec; s.on = true; delete s.code; pushStore(s); return true;
  }
  function pushInit() {
    if (!pushEnv().ok) { PUSH.ready = true; return; }
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.push && pushGot(d.push)) pushDraw();
      if (d.go && /^#[\w-]+$/.test(d.go)) { if (location.hash === d.go) route(); else location.hash = d.go; window.scrollTo(0, 0); refreshData(); }
    });
    pushCheck();
  }
  /* 送る側(push.py)が「登録切れ」と記録した宛先か。端末は登録済みのつもりでも、届かないことがある(2026-12-28) */
  function pushDead() {
    if (!PUSH.sub || !window.crypto || !window.crypto.subtle) return Promise.resolve(false);
    return Promise.all([fetch('../state/push_told.txt?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }),
      window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(PUSH.sub.endpoint))]).then(function (x) {
      var hex = Array.prototype.map.call(new Uint8Array(x[1]), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 16);
      return x[0].split(/\s+/).indexOf(hex) >= 0;
    }).catch(function () { return false; });
  }
  /* 登録がいつ・どう切れたかを、この端末に残す(2026-12-29: 数時間で2回続けて切れ、送る側からは理由が見えなかった)。宛先は書かない */
  function pushLog(what) {
    var L = []; try { L = JSON.parse(localStorage.getItem('kabu-dojo-push-log')) || []; } catch (e) { /* 初めて */ }
    if (what && (!L.length || L[L.length - 1][1] !== what)) {
      L.push([Date.now(), what]); L = L.slice(-12);
      try { localStorage.setItem('kabu-dojo-push-log', JSON.stringify(L)); } catch (e) { /* 保存できない端末 */ }
    }
    return L;
  }
  function pushState(raw, st) {
    if (!st.on) return pushLog().length ? '未登録(端末の記録が消えたか、通知を止めた)' : '';
    if (window.Notification.permission !== 'granted') return '通知の許可が外れている';
    if (!raw) return '許可はあるが、端末から登録が消えている';
    if (st.ep && raw.endpoint !== st.ep) return '端末が別の宛先に変えた';
    return PUSH.dead ? '端末には登録があるが、配信サービスが無効と答えた' : '有効';
  }
  function pushLogView() {
    var L = pushLog(); if (!L.length) return '';
    return '<details class="card"><summary>登録の記録</summary><ul>' + L.slice().reverse().map(function (x) {
      return '<li>' + esc(new Date(x[0]).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + ' ' + esc(x[1]) + '</li>'; }).join('') + '</ul></details>';
  }
  function pushCheck() {
    if (!pushEnv().ok) return Promise.resolve();
    return navigator.serviceWorker.getRegistration().then(function (r) { return r ? r.pushManager.getSubscription() : null; }).then(function (s) {
      var st = pushStore();
      PUSH.sub = s && (!st.ep || st.ep === s.endpoint) ? s : null;   // 端末が宛先を変えていたら、前のコードでは届かない
      return pushDead().then(function (d) { PUSH.dead = d; pushLog(pushState(s, st)); return caches.open('kabutore-push'); }).then(function (c) { return c.match('push-last'); }).then(function (r) { return r ? r.json() : null; }).then(pushGot);
    }).catch(function () {}).then(function () { var first = !PUSH.ready; PUSH.ready = true; if (first || curName === 'notify') pushDraw(); });
  }
  /* 許可 → 鍵を作る → 宛先を作る。許可を聞くのは押した直後でないと iPhone が断るので、必ず最初に行う */
  function pushStart() {
    var W = window.crypto.subtle, reg, pair, pub;
    PUSH.busy = true; PUSH.msg = '';
    return Promise.resolve(window.Notification.requestPermission()).then(function (p) {
      if (p !== 'granted') throw new Error('許可');
      return navigator.serviceWorker.ready;
    }).then(function (r) {
      reg = r; return reg.pushManager.getSubscription();
    }).then(function (old) { return old ? old.unsubscribe() : null; })   // 鍵を作り直すので、前の宛先・コード・受信の記録は使えない
      .then(function () { var s = pushStore(); PUSH.sub = null; pushStore({ on: !!s.on }); return caches.delete('kabutore-push'); })
      .then(function () { return W.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); })
      .then(function (k) { pair = k; return W.exportKey('raw', k.publicKey); })
      .then(function (b) { pub = new Uint8Array(b); return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pub }); })
      .then(function (s) { PUSH.sub = s; PUSH.dead = false; return W.exportKey('jwk', pair.privateKey); })
      .then(function (j) {
        var s = PUSH.sub, o = { d: j.d, e: s.endpoint, p: pushB64(s.getKey('p256dh')), a: pushB64(s.getKey('auth')) };
        pushStore({ code: 'kabu1.' + pushB64(new TextEncoder().encode(JSON.stringify(o))), on: true, ep: s.endpoint, again: !!pushStore().on });
      }).catch(function (e) {
        PUSH.msg = e && e.message === '許可' ? '' : '登録に失敗しました(' + ((e && e.name) || 'エラー') + ')。電波のよい所で、もう一度押してください。';
      }).then(function () { PUSH.busy = false; pushDraw(); });
  }
  function pushStop() {
    return (PUSH.sub ? PUSH.sub.unsubscribe() : Promise.resolve()).then(function () { return caches.delete('kabutore-push'); }).catch(function () {}).then(function () { PUSH.sub = null; pushStore({}); PUSH.msg = 'この端末の通知を止めました。GitHub の PUSH_KEY も消してください(残すと、送れない知らせが Slack に届きます)。'; pushDraw(); });
  }
  function pushRepo() {
    var m = ((typeof location !== 'undefined' && location.hostname) || '').match(/^([^.]+)\.github\.io$/), r = (location.pathname || '').split('/')[1];
    return m && r ? 'https://github.com/' + m[1] + '/' + r + '/settings/secrets/actions' : 'https://github.com/';
  }
  /* ホームの1行: ホーム画面のアプリで未登録の時と、登録が切れた時だけ */
  function pushLine() {
    var v = pushEnv(), s = pushStore();
    if (!PUSH.ready || !v.ok) return '';
    var lost = s.on && (!PUSH.sub || PUSH.dead || window.Notification.permission !== 'granted');
    if (!lost && (s.on || !(v.app || v.android))) return '';   // Android は、ホーム画面に追加しなくても受け取れる
    return '<p class="notice"><a href="#notify">' + (lost ? '通知の登録が切れています。登録し直す ›' : '朝と夕方のトップニュースを通知で受け取る ›') + '</a></p>';
  }
  function viewNotify() {
    var v = pushEnv(), s = pushStore(), h = '<div class="page-head"><h1>通知</h1><p class="lead">朝8:00と夕方17:30の更新の後に、いちばん大事なニュースを1件お届けします</p></div>';
    var sec = function (t, b) { return '<section><h2>' + ico('bell') + t + '</h2>' + b + '</section>'; };
    if (PUSH.msg) h += '<p class="notice">' + esc(PUSH.msg) + '</p>';
    if (v.ios && !v.app) return h + sec('ホーム画面のアプリで開いてください', '<p>iPhone・iPad では、ホーム画面に追加したアプリだけが通知を受け取れます。</p><ol><li>Safari の共有ボタンを押す</li><li>「ホーム画面に追加」を選ぶ</li><li>ホーム画面の「stocks」を開き、メニューの「通知」へ</li></ol>');
    if (!v.ok) return h + sec('この端末では使えません', '<p>' + (v.ios ? 'iOS 16.4 以上で使えます。「設定」→「一般」→「ソフトウェアアップデート」を確かめてください。' : 'このブラウザは通知に対応していません。Chrome で開いてください。') + '</p>');
    if (!PUSH.ready) return h + '<p class="sub">確かめています…</p>';
    if (window.Notification.permission === 'denied') return h + sec('通知が許可されていません', '<p>' + (v.ios ? '端末の「設定」→「通知」→「stocks」で「通知を許可」を入れてから' : v.android ? 'Chrome でこのアプリを開き、アドレスの左の印 →「権限」→「通知」を許可にしてから(「設定」→「アプリ」→「Chrome」の「通知」も入れてください)' : 'ブラウザの設定で、このサイトの通知を許可してから') + '、この画面を開き直してください。</p>') + pushLogView();
    if (PUSH.sub && s.code && !PUSH.dead) {
      var repo = pushRepo(), url = repo + (s.again ? '' : '/new');
      return h + sec('あと1回の貼り付けで完了です', '<ol><li>登録コードをコピーする<div class="actions"><button type="button" class="btn" data-push="copy">登録コードをコピー</button></div></li>' +
        '<li>GitHub の登録画面を開く<div class="actions"><a class="btn ghost" href="' + esc(url) + '" target="_blank" rel="noopener">GitHub を開く</a></div></li>' +
        '<li>' + (s.again ? '一覧の <b>PUSH_KEY</b> の鉛筆を押し(無ければ「New repository secret」で Name に PUSH_KEY)、' : 'Name に <b>PUSH_KEY</b>、') + 'Secret にコードを貼り、緑のボタンを押す</li></ol>' +
        '<p class="sub">コードは、この端末に通知を送るための鍵です。GitHub のこの欄以外(チャットやメモ)には貼らないでください。2台目の端末は Name を PUSH_KEY_2、3台目は PUSH_KEY_3 にします。</p>') +
        sec('届くか確かめる', '<p>貼り付けた後の、次の更新(8:00か17:30)で届きます。届くと、この画面が「届いています」に変わります。</p>' + (v.android ? '<p class="sub">届くのが遅い時は、端末の「設定」→「アプリ」→「Chrome」→「バッテリー」を「制限なし」にしてください。</p>' : '') + pushBtns());
    }
    if (PUSH.sub && s.on && !PUSH.dead) return h + sec(s.last ? '届いています' : '登録済みです', (s.last ? '<p>最後の通知: <b>' + esc(s.last.title) + '</b></p><p class="sub">' + esc(new Date(s.last.got).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + ' に受信</p>' : '') + pushBtns()) + pushLogView();
    return h + sec(s.on ? '登録し直してください' : '通知を受け取る', '<p>' + (s.on ? '通知の登録が切れました。下のボタンを押し、出てきたコードを GitHub に貼ると、また届きます。' : 'ボタンを押すと、端末が通知の許可を聞きます。') + '</p><div class="actions"><button type="button" class="btn" data-push="start"' + (PUSH.busy ? ' disabled' : '') + '>' + (s.on ? '登録し直す' : '通知を許可する') + '</button></div>') + pushLogView();
  }
  function pushBtns() { return '<div class="actions"><button type="button" class="btn ghost" data-push="show">この端末で見本を出す</button><button type="button" class="btn ghost" data-push="start">登録し直す</button><button type="button" class="btn ghost" data-push="stop">通知を止める</button></div>'; }
  function pushClick(b) {
    var k = b.dataset.push;
    if (k === 'start') {
      if (PUSH.sub && !PUSH.dead && pushStore().on && !window.confirm('いまの登録は有効です。登録し直すと、GitHub に新しいコードを貼るまで通知が届かなくなります。続けますか?')) return;
      b.disabled = true; pushLog('「登録」を押した'); pushStart();
    }
    else if (k === 'stop') { pushLog('「通知を止める」を押した'); pushStop(); }
    else if (k === 'show') navigator.serviceWorker.ready.then(function (r) { return r.showNotification('(見本)ここにトップニュースの見出しが出ます', { body: '(見本)ここにトップニュースの見出しが出ます\n日経平均や S&P 500 の動きと、理由の要約が続きます。', icon: 'icon-192.png', badge: 'badge.png', tag: 'kabutore-sample', data: { url: '#notify' } }); }).catch(function () { b.textContent = '出せませんでした'; });
    else if (k === 'copy') {
      var code = pushStore().code || '', done = function (ok) { b.textContent = ok ? 'コピーしました' : 'コピーできませんでした'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); }); else done(false);
    }
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-push]'); if (b) pushClick(b); });

  /* ================= 画面: チャート演習 ================= */
  var drill = null, drillMode = 'pattern', drillOpt = { ma: true, vol: true, rsi: false };
  var CAT_REASONS = { '継続パターン': ['contraction', 'volume', 'trend'], '反転パターン': ['level', 'volume', 'momentum'], '支持・抵抗': ['level', 'volume'], '出来高': ['volume', 'trend'], '移動平均線': ['ma', 'trend'], 'トレンド': ['trend', 'ma'], '下落の形': ['trend', 'level', 'volume'] };
  var DIRS = { up: '上昇', down: '下落', flat: '横ばい' };
  function newDrill() {
    if (drillMode === 'real' && MK) {
      var ids = ['SP500', 'NASDAQCOM', 'NIKKEI225', 'DJIA', 'DEXJPUS'].filter(function (id) { return MK.series[id] && MK.series[id].rows.length > 600; });
      if (ids.length) {
        var sid = ids[Math.floor(Math.random() * ids.length)], c = K.mkt.drillCase(MK.series[sid].rows, Math.random);
        if (c) { drill = { mode: 'real', sid: sid, c: c, ans: c.ans, base: K.mkt.baseRates(MK.series[sid].rows) }; return; }
      }
      drillMode = 'pattern';
    }
    var keys = Object.keys(K.drillCuts).filter(function (k) { return chartById[k] && state.drill.seen.indexOf(k) < 0; });
    if (!keys.length) { state.drill.seen = []; keys = Object.keys(K.drillCuts).filter(function (k) { return chartById[k]; }); }
    var id = keys[Math.floor(Math.random() * keys.length)];
    drill = { mode: 'pattern', id: id, cut: K.drillCuts[id][0], ans: K.drillCuts[id][1], data: K.buildSeries(chartById[id]) };
  }
  function viewDrill() {
    if (!drill) newDrill();
    var d = drill, st = state.drill;
    var h = '<div class="page-head"><h1>チャート演習</h1><p class="lead">右側を隠したチャートを見て、その後の展開・確信度・根拠を答えます。当てることより、根拠と確信度の付け方を鍛える練習です。</p>' +
      '<div class="seg" role="group" aria-label="演習の種類"><button type="button" data-dmode="pattern" class="' + (d.mode === 'pattern' ? 'on' : '') + '">学習用の型</button><button type="button" data-dmode="real" class="' + (d.mode === 'real' ? 'on' : '') + '"' + (MK ? '' : ' disabled title="実データは公開版で毎朝更新されます"') + '>実際の指数(FRED)</button></div></div>';
    h += '<div class="dash"><section class="span-8"><h2>' + (d.mode === 'real' ? esc(MK.series[d.sid].name) + 'の日足(終値)' : '学習用チャート(実在の銘柄ではありません)') + '<span class="h-r">' + (d.mode === 'real' ? '〜 ' + esc(d.c.date) : '') + '</span></h2>' +
      '<div class="seg small" role="group" aria-label="表示"><label><input type="checkbox" id="dr-ma"' + (drillOpt.ma ? ' checked' : '') + '> 移動平均</label>' + (d.mode === 'pattern' ? '<label><input type="checkbox" id="dr-vol"' + (drillOpt.vol ? ' checked' : '') + '> 出来高</label>' : '') + '<label><input type="checkbox" id="dr-rsi"' + (drillOpt.rsi ? ' checked' : '') + '> RSI</label></div>' +
      '<div class="chart" id="drill-chart"></div>' + (d.done ? drillResult() : drillForm()) + '</section>';
    var conf = ['55', '65', '80'].map(function (k) { var c = st.conf[k] || [0, 0]; return '<tr><td>' + k + '%</td><td>' + c[0] + '</td><td>' + (c[0] ? Math.round(c[1] / c[0] * 100) + '%' : '—') + '</td></tr>'; }).join('');
    h += '<section class="span-4"><h2>成績</h2><dl class="kv"><div><dt>演習の回数</dt><dd>' + st.n + '</dd></div><div><dt>的中率</dt><dd>' + (st.n ? Math.round(st.hit / st.n * 100) + '%' : '—') + '</dd></div><div><dt>実データの的中率</dt><dd>' + (st.real.n ? Math.round(st.real.hit / st.real.n * 100) + '%(' + st.real.n + '回)' : '—') + '</dd></div></dl>' +
      '<h3 class="mini-h">確信度ごとの的中率</h3><div class="table-wrap"><table class="num"><thead><tr><th>確信度</th><th>回数</th><th>的中</th></tr></thead><tbody>' + conf + '</tbody></table></div><p class="sub">付けた確信度と実際の的中率が近いほど、自分の判断の精度を正しく把握できています。<a href="#lesson-scenario-thinking">考え方</a></p></section></div>';
    return h;
  }
  function drillForm() {
    var d = drill, dirs = d.mode === 'real' ? ['up', 'flat', 'down'] : ['up', 'down'];
    return '<form id="drill-form" class="drill-form"><fieldset><legend>' + (d.mode === 'real' ? 'この後20営業日の動きは?(±2%以内を横ばい)' : 'この後の展開は?') + '</legend><div class="seg">' + dirs.map(function (x, i) { return '<label class="radio"><input type="radio" name="dr-dir" value="' + x + '"' + (i === 0 ? ' checked' : '') + '> ' + DIRS[x] + '</label>'; }).join('') + '</div></fieldset>' +
      '<fieldset><legend>確信度</legend><div class="seg">' + ['55', '65', '80'].map(function (x, i) { return '<label class="radio"><input type="radio" name="dr-conf" value="' + x + '"' + (i === 0 ? ' checked' : '') + '> ' + x + '%</label>'; }).join('') + '</div></fieldset>' +
      '<fieldset><legend>判断の根拠(複数可)</legend><div class="reasons">' + K.drillReasons.map(function (r) { return '<label><input type="checkbox" name="dr-r" value="' + r[0] + '"> ' + esc(r[1]) + '</label>'; }).join('') + '</div></fieldset>' +
      '<div class="actions"><button type="submit" class="btn">答え合わせ</button><button type="button" class="btn ghost" id="dr-skip">別のチャート</button></div></form>';
  }
  function drillResult() {
    var d = drill, ok = d.guess === d.ans, h = '<div class="drill-res"><p class="res-big ' + (ok ? 'up' : 'down') + '">' + (ok ? '的中' : '外れ') + '<span> あなた: ' + DIRS[d.guess] + '(確信度' + d.conf + '%) / 結果: ' + DIRS[d.ans] + '</span></p>';
    if (d.mode === 'pattern') {
      var c = chartById[d.id], want = CAT_REASONS[c.cat] || ['trend'], names = {}; K.drillReasons.forEach(function (r) { names[r[0]] = r[1]; });
      h += '<h3>' + esc(c.name) + '</h3><p>' + esc(c.what) + '</p><p><strong>使い方:</strong> ' + esc(c.how) + '</p><p><strong>うまくいかない時:</strong> ' + esc(c.fail) + '</p>' +
        '<p class="sub">この形で重視する根拠: ' + want.map(function (k) { return '<span class="pill ' + (d.reasons.indexOf(k) >= 0 ? 'up' : 'flat') + '">' + esc(names[k]) + '</span>'; }).join(' ') + '</p>';
    } else {
      var st = d.c.stats, b = d.base;
      h += '<p>隠していた20営業日の騰落率: <strong class="' + cls(d.c.ret) + '">' + sgn(d.c.ret, 2, '%') + '</strong></p><h3>この時点で読めたこと</h3><ul>' + K.mkt.describe(st).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + (st.stage ? '<li>' + esc(st.stage.name) + '</li>' : '') + '</ul>' +
        '<p class="sub">基準率(この指数で、何も考えずに同じ答えを続けた場合の的中率): 上昇 ' + b.up.toFixed(0) + '% / 横ばい ' + b.flat.toFixed(0) + '% / 下落 ' + b.down.toFixed(0) + '%。自分の的中率がこれを上回って初めて、分析に価値があります。</p>' +
        '<p class="sub">1回の結果は運に大きく左右されます。数十回の的中率で評価してください。</p>';
    }
    return h + '<div class="actions"><button type="button" class="btn" id="dr-next">次のチャート</button><button type="button" class="btn ghost" data-ask="' + esc(drillAskText()) + '">この場面をAIに解説してもらう</button></div></div>';
  }
  function drillAskText() {
    var d = drill;
    if (d.mode === 'pattern') return '学習用チャート「' + chartById[d.id].name + '」の演習で、私は' + DIRS[d.guess] + 'と答え、結果は' + DIRS[d.ans] + 'でした。この形を見分けるポイントと、実際の売買での使い方・失敗する時の見分け方を教えて。';
    return MK.series[d.sid].name + 'の' + d.c.date + '時点のチャート演習です。その時点の状態: ' + K.mkt.describe(d.c.stats).join('、') + '。私は' + DIRS[d.guess] + 'と予想し、実際の20営業日後は' + sgn(d.c.ret, 2, '%') + 'でした。この時点で何に注目すべきだったか教えて。';
  }
  function drawDrill() {
    var el = $('#drill-chart'); if (!el || !drill) return;
    var d = drill;
    if (d.mode === 'pattern') {
      var c = chartById[d.id], data = d.done ? d.data : d.data.slice(0, d.cut + 1);
      el._draw = function (w) { el.innerHTML = K.renderChart(c, { w: w, data: data, plain: !d.done, ma: drillOpt.ma ? (c.ma && c.ma.length ? c.ma : [20]) : [], vol: drillOpt.vol, ind: drillOpt.rsi ? 'rsi' : null }); };
    } else {
      var rows = d.c.win, vals = rows.map(function (x) { return x[1]; }), shown = d.done ? vals : vals.slice(0, d.c.split + 1);
      el._draw = function (w) { el.innerHTML = K.renderSeries(shown, { w: w, pre: d.c.pre, mas: drillOpt.ma ? [20, 50] : [], split: d.done ? d.c.split : null, rsi: drillOpt.rsi, labels: rows.slice(0, shown.length).map(function (x) { return x[0]; }), label: '演習チャート' }); };
    }
    drawCharts(el.parentNode);
  }
  function submitDrill() {
    var f = $('#drill-form'), d = drill;
    d.guess = (f.querySelector('[name="dr-dir"]:checked') || {}).value;
    d.conf = (f.querySelector('[name="dr-conf"]:checked') || {}).value;
    d.reasons = $$('[name="dr-r"]:checked', f).map(function (x) { return x.value; });
    d.done = true;
    var ok = d.guess === d.ans, st = state.drill;
    st.n++; if (ok) st.hit++;
    var c = st.conf[d.conf] || [0, 0]; c[0]++; if (ok) c[1]++; st.conf[d.conf] = c;
    if (d.mode === 'real') { st.real.n++; if (ok) st.real.hit++; } else { st.seen.push(d.id); if (st.seen.length > 12) st.seen.shift(); }
    save(); route();
  }

  /* ================= 画面: 因果マップ・チャート・人物・用語 ================= */
  var DIR = { up: ['↑', '追い風', 'up'], down: ['↓', '逆風', 'down'], mixed: ['→', '状況次第', 'flat'] };
  function viewMacro(id) {
    var h = '<div class="page-head"><h1>因果マップ</h1><p class="lead">「何かが起きると、何がどう動きやすいか」の典型的な連鎖です。必ず「ただし」まで読んでください。相場は期待との差で動くため、教科書どおりにならない場面にこそ理由があります。</p></div>';
    var groups = {};
    K.macro.forEach(function (m) { (groups[m.group] = groups[m.group] || []).push(m); });
    h += '<div class="dash"><section class="span-4"><h2>出来事<span class="h-r">' + K.macro.length + '</span></h2><div class="macro-pick">' + Object.keys(groups).map(function (g) {
      return '<div class="pick-group"><span class="chips-label">' + esc(g) + '</span>' + groups[g].map(function (m) { return '<a class="pick' + (m.id === (id || 'rate-cut') ? ' on' : '') + '" href="#macro-' + m.id + '">' + esc(m.title) + '</a>'; }).join('') + '</div>';
    }).join('') + '</div></section>';
    var m = macroById[id || 'rate-cut'];
    if (m) {
      h += '<section class="span-8 macro-card" id="macro-detail"><h2>' + esc(m.title) + '<span class="h-r">' + esc(m.group) + '</span></h2>' +
        '<ol class="chain">' + m.chain.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ol>' +
        '<h3>動きやすい方向</h3><div class="table-wrap"><table><thead><tr><th>対象</th><th>方向</th><th>理由</th></tr></thead><tbody>' +
        m.effects.map(function (e) { var d = DIR[e[1]]; return '<tr><td>' + esc(e[0]) + '</td><td><span class="pill ' + d[2] + '">' + d[0] + ' ' + d[1] + '</span></td><td>' + esc(e[2]) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        '<h3>日本株では</h3><p>' + esc(m.jp) + '</p><p class="warn"><span class="warn-label">ただし</span>' + esc(m.caveat) + '</p>' +
        '<h3>関連レッスン</h3><ul class="plain">' + m.lessons.filter(function (x) { return lessonById[x]; }).map(function (x) { return '<li><a href="#lesson-' + x + '">' + esc(lessonById[x].t) + '</a></li>'; }).join('') + '</ul>' +
        '<div class="actions"><button type="button" class="btn ghost" data-ask="' + esc('「' + m.title + '」時に、プロのトレーダーは具体的に何を確認して、どう動くか教えて') + '">プロの対応を質問する</button></div></section>';
    }
    return h + '</div>';
  }
  function viewCharts() {
    var h = '<div class="page-head"><h1>チャート図鑑</h1><p class="lead">形と出来高をセットで覚えます。チャートは学習用に作成したもので、実在の銘柄ではありません。</p>' + candleToggle() + '</div>';
    var cats = [];
    K.charts.forEach(function (c) { if (cats.indexOf(c.cat) < 0) cats.push(c.cat); });
    cats.forEach(function (cat) {
      h += '<section><h2>' + esc(cat) + '</h2><div class="chart-grid">' + K.charts.filter(function (c) { return c.cat === cat; }).map(function (c) {
        return '<a class="chart-card" href="#chart-' + c.id + '"><div class="chart" data-chart="' + c.id + '" data-plain="1"></div><strong>' + esc(c.name) + '</strong></a>';
      }).join('') + '</div></section>';
    });
    h += '<section><h2>インジケーター実験室</h2><p class="sub">同じ値動きに指標を重ねて、何が見えるかを確かめます。指標は価格と出来高から計算した二次情報で、必ず遅れます。</p>' +
      '<div class="seg small">' + ['ma1:移動平均(25日)', 'ma2:移動平均(75日)', 'bb:ボリンジャーバンド', 'vol:出来高'].map(function (x) {
        var p = x.split(':'); return '<label><input type="checkbox" id="lab-' + p[0] + '"' + (p[0] === 'ma1' || p[0] === 'vol' ? ' checked' : '') + '> ' + p[1] + '</label>';
      }).join('') + '<label>下段 <select id="lab-ind"><option value="">なし</option><option value="rsi">RSI</option><option value="macd">MACD</option></select></label></div>' +
      '<figure class="fig"><div class="chart" id="lab" data-chart="lab"></div><figcaption id="lab-note"></figcaption></figure></section>';
    return h;
  }
  function candleToggle() {
    return '<div class="seg" role="group" aria-label="ローソク足の色"><span class="chips-label">ローソク足の色</span><button type="button" data-candle="us" class="' + (state.candle === 'us' ? 'on' : '') + '">上昇=緑 / 下落=赤</button><button type="button" data-candle="jp" class="' + (state.candle === 'jp' ? 'on' : '') + '">上昇=赤 / 下落=青</button></div>';
  }
  function labUpdate() {
    var el = $('#lab'); if (!el) return;
    var ma = []; if ($('#lab-ma1').checked) ma.push(25); if ($('#lab-ma2').checked) ma.push(75);
    var ind = $('#lab-ind').value;
    el._opt = { ma: ma, bb: $('#lab-bb').checked, vol: $('#lab-vol').checked, ind: ind || null };
    var notes = [];
    if (ma.length) notes.push('移動平均: 線が上向きで株価がその上にある区間が上昇トレンド。天井圏では線が横ばいになり、株価が線をまたぎ始めます。');
    if (ma.length > 1) notes.push('2本の線の交差は、実際の転換点よりかなり遅れます。');
    if (el._opt.bb) notes.push('ボリンジャーバンド: 横ばいで帯が狭まり、上昇が始まると帯が広がります。');
    if (el._opt.vol) notes.push('出来高: 上放れで増え、天井圏では下げる日の出来高が目立ちます。');
    if (ind === 'rsi') notes.push('RSI: 強い上昇の間は高い水準に張り付きます。70超えだけを理由に売ると早すぎます。');
    if (ind === 'macd') notes.push('MACD: ゼロより上で推移する間は上昇基調。シグナルとの交差には遅れがあります。');
    $('#lab-note').textContent = notes.join(' ');
    drawCharts(el.parentNode);
  }
  function viewChart(id) {
    var c = chartById[id]; if (!c) return notFound();
    var i = K.charts.indexOf(c), prev = K.charts[i - 1], next = K.charts[i + 1];
    var uses = lessons.filter(function (l) { return l.body.indexOf('{chart:' + id + '}') >= 0; });
    return '<article class="lesson"><div class="lesson-head"><p class="crumb"><a href="#charts">チャート図鑑</a> / ' + esc(c.cat) + '</p><h1>' + esc(c.name) + '</h1></div>' +
      '<section><figure class="fig"><div class="chart" data-chart="' + id + '"></div></figure></section>' +
      '<div class="prose card"><h3>何を表しているか</h3><p>' + esc(c.what) + '</p><h3>実績者はどう使うか</h3><p>' + esc(c.how) + '</p><h3>うまくいかない時</h3><p>' + esc(c.fail) + '</p></div>' +
      (uses.length ? '<aside class="card related"><h3>このチャートが出てくるレッスン</h3><ul class="plain">' + uses.map(function (l) { return '<li><a href="#lesson-' + l.id + '">' + esc(l.t) + '</a></li>'; }).join('') + '</ul></aside>' : '') +
      '<nav class="pager">' + (prev ? '<a href="#chart-' + prev.id + '">← ' + esc(prev.name) + '</a>' : '<span></span>') + (next ? '<a href="#chart-' + next.id + '">' + esc(next.name) + ' →</a>' : '<a href="#drill">チャート演習 →</a>') + '</nav></article>';
  }
  function viewTraders() {
    return '<div class="page-head"><h1>トレーダー研究</h1><p class="lead">長年の実績が公表・報道されている投資家に絞り、考え方と取り入れられることをまとめました。経歴や数字は本人の著書・公表・報道に基づく要約です。</p></div>' +
      '<section><h2>共通する5つの原則</h2><ol class="principles">' + K.principles.map(function (x) { return '<li><strong>' + esc(x[0]) + '</strong><span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ol></section>' +
      '<section><h2>人物<span class="h-r">' + K.traders.length + '</span></h2><div class="trader-grid">' + K.traders.map(function (t) {
        return '<a class="trader-card" href="#trader-' + t.id + '"><span class="res-k">' + esc(t.region) + '</span><strong>' + esc(t.name) + '</strong><span>' + esc(t.style) + '</span></a>';
      }).join('') + '</div></section>';
  }
  function viewTrader(id) {
    var t = traderById[id]; if (!t) return notFound();
    return '<article class="lesson"><div class="lesson-head"><p class="crumb"><a href="#traders">トレーダー研究</a> / ' + esc(t.region) + '</p><h1>' + esc(t.name) + '</h1><p class="lead">' + esc(t.style) + '</p></div>' +
      '<div class="prose card"><h3>実績</h3><p>' + esc(t.record) + '</p><h3>考え方</h3><ul>' + t.ideas.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<p class="note"><strong>取り入れること:</strong> ' + esc(t.takeaway) + '</p>' +
      '<h3>関連レッスン</h3><ul>' + t.lessons.filter(function (x) { return lessonById[x]; }).map(function (x) { return '<li><a href="#lesson-' + x + '">' + esc(lessonById[x].t) + '</a></li>'; }).join('') + '</ul>' +
      '<h3>もとにした資料</h3><ul class="sources">' + t.sources.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '<nav class="pager"><a href="#traders">← 一覧へ</a><span></span></nav></article>';
  }
  function viewGlossary() {
    var cats = [];
    K.glossary.forEach(function (g) { if (cats.indexOf(g.cat) < 0) cats.push(g.cat); });
    return '<div class="page-head"><h1>用語集</h1><p class="lead">' + K.glossary.length + '語。上の入力欄から別名(例: 消費者物価指数 → CPI)でも探せます。</p></div>' +
      cats.map(function (cat) {
        return '<section><h2>' + esc(cat) + '<span class="h-r">' + K.glossary.filter(function (g) { return g.cat === cat; }).length + '</span></h2><dl class="gloss">' + K.glossary.filter(function (g) { return g.cat === cat; }).map(function (g) {
          return '<div><dt><button type="button" class="term" data-term="' + esc(g.name) + '">' + esc(g.name) + '</button></dt><dd>' + esc(g.def) + '</dd></div>';
        }).join('') + '</dl></section>';
      }).join('');
  }

  /* ================= 画面: 復習 ================= */
  var session = null;
  function viewReview() {
    var due = dueList(), learned = Object.keys(state.srs).length;
    var h = '<div class="page-head"><h1>復習</h1><p class="lead">正解するたびに 1日 → 3日 → 7日 → 16日 → 35日 と間隔を広げて出題し、間違えると最初に戻ります。</p></div>';
    h += '<section><h2>モード</h2><div class="tiles">' +
      tileB('今日の復習', due.length ? due.length + '問が出題待ち。' : learned ? '今日の分は終わっています。' : 'レッスンの確認問題を解くと、ここに入ります。', due.length ? 'due' : '', true) +
      tileB('ランダム10問', '確認問題 全' + questions.length + '問から出題。', 'random') +
      tileB('ケース演習', '相場の状況を読んで判断を選ぶ。全' + K.cases.length + '問。', 'case') +
      tileB('用語カード', '説明から用語を当てる。全' + termCards.length + '語。', 'term') +
      tileB('チャート当て', '注釈を消したチャートの形の名前を当てる。', 'chart') +
      '<div class="tile"><strong>チャート演習</strong><span>右側を隠したチャートで、その後の展開を考える。</span><a class="btn ghost small" href="#drill">開く</a></div></div></section>';
    h += '<section><h2>領域ごとのテスト</h2><div class="tiles">' + K.areas.map(function (a) { var b = state.tests[a.id]; return '<div class="tile"><strong>' + esc(a.name) + '</strong><span>定着 ' + mastery(a.id) + '%' + (b != null ? ' ・ 最高 ' + b + '/10' : '') + '</span><button type="button" class="btn ghost small" data-review="test-' + a.id + '">テスト</button></div>'; }).join('') + '</div></section>';
    var boxes = [0, 0, 0, 0, 0, 0];
    Object.keys(state.srs).forEach(function (id) { if (qById[id]) boxes[state.srs[id].box]++; });
    if (learned) h += '<section><h2>定着の状況</h2><div class="boxes">' + boxes.map(function (n, i) { return '<div><span class="box-n">' + n + '</span><span class="box-l">' + (i === 0 ? 'やり直し' : GAPS[i] + '日後') + '</span></div>'; }).join('') + '</div></section>';
    return h + '<div id="session"></div>';
  }
  function tileB(t, s, kind, primary) { return '<div class="tile"><strong>' + t + '</strong><span>' + esc(s) + '</span>' + (kind ? '<button type="button" class="btn small' + (primary ? '' : ' ghost') + '" data-review="' + kind + '">始める</button>' : '') + '</div>'; }
  function startSession(kind) {
    var items, wrap = function (q) { return { q: q }; }, arg = kind.split('-').slice(1).join('-');
    var fresh = function (list) { return shuffle(list).sort(function (a, b) { return (state.srs[a.id] ? state.srs[a.id].box + 1 : 0) - (state.srs[b.id] ? state.srs[b.id].box + 1 : 0); }).slice(0, 10); };
    if (kind === 'due') items = shuffle(dueList()).slice(0, 20).map(function (id) { return { q: qById[id] }; });
    else if (kind === 'random') items = shuffle(questions).slice(0, 10).map(wrap);
    else if (kind === 'term') items = shuffle(fresh(termCards)).map(wrap);
    else if (kind.indexOf('case') === 0) items = shuffle(fresh(K.cases.filter(function (c) { return !arg || c.area === arg; }))).map(wrap);
    else if (kind.indexOf('test-') === 0) {
      var pool = questions.filter(function (q) { return q.lesson.area.id === arg; }), cs = shuffle(K.cases.filter(function (c) { return c.area === arg; })).slice(0, 4);
      items = shuffle(cs.concat(shuffle(pool).slice(0, 10 - cs.length))).map(wrap);
    } else {
      var cp = K.charts.filter(function (c) { return c.quiz; });
      items = shuffle(cp).slice(0, 10).map(function (c) {
        var wrong = shuffle(cp.filter(function (x) { return x !== c; })).slice(0, 3).map(function (x) { return x.name; });
        return { chart: c, q: { q: 'このチャートの形は?', a: [c.name].concat(wrong), e: c.what } };
      });
    }
    session = { items: items, i: 0, right: 0, kind: kind };
    showSession();
  }
  function showSession() {
    var box = $('#session'), s = session;
    if (!box || !s) return;
    if (s.i >= s.items.length) {
      var note = '';
      if (s.kind.indexOf('test-') === 0) {
        var tid = s.kind.slice(5), score = Math.round(s.right / s.items.length * 10);
        if (!(state.tests[tid] >= score)) { state.tests[tid] = score; save(); }
        note = score >= 8 ? ' 合格です。' : ' 合格は8問以上。間違えた問題は復習に入りました。';
      }
      box.innerHTML = '<section class="quiz"><h2>結果</h2><p>' + s.items.length + '問中 ' + s.right + '問正解。' + note + '</p><a class="btn" href="' + (location.hash || '#review') + '" data-reload="1">戻る</a></section>';
      session = null; return;
    }
    var it = s.items[s.i], qh = quizHTML(it.q, s.i, s.items.length);
    if (it.chart) qh = qh.replace('<p class="q-t">', '<figure class="fig"><div class="chart" data-chart="' + it.chart.id + '" data-plain="1"></div></figure><p class="q-t">');
    box.innerHTML = '<section class="quiz" id="session-quiz">' + (it.q.lesson ? '<p class="crumb">出典: <a href="#lesson-' + it.q.lesson.id + '">' + esc(it.q.lesson.t) + '</a></p>' : it.q.kind === 'case' ? '<p class="crumb">ケース演習 / ' + esc(areaById[it.q.area].name) + '</p>' : it.q.kind === 'term' ? '<p class="crumb">用語カード / ' + esc(it.q.term.cat) + '</p>' : '') + qh +
      '<div class="quiz-next" hidden><button type="button" class="btn" id="next-q">' + (s.i + 1 < s.items.length ? '次の問題' : '結果を見る') + '</button>' + (it.chart ? ' <a href="#chart-' + it.chart.id + '">解説を見る</a>' : '') + '</div></section>';
    drawCharts(box);
    box.scrollIntoView({ block: 'start' });
  }

  /* ================= 画面: ツール ================= */
  function viewTools() {
    var h = '<div class="page-head"><h1>ツール</h1><p class="lead">知識を判断に変える道具です。</p></div><div class="dash">';
    h += '<section class="span-6 tool" id="tool-size"><h2>ポジションサイズ計算</h2><p class="sub">失ってよい額から株数を逆算します。<a href="#lesson-position-size">考え方</a></p><div class="form">' +
      '<label>市場<select id="ps-mkt"><option value="jp">日本株(100株単位)</option><option value="us">米国株(1株単位)</option></select></label>' +
      field('ps-cap', '資金(円)', 3000000, 10000) + field('ps-risk', '1回の許容リスク(%)', 1, 0.1) + field('ps-entry', '買値', 2000, 0.01, 'ps-unit') + field('ps-stop', '損切り価格', 1880, 0.01, 'ps-unit2') +
      '<label id="ps-fx-wrap" hidden>為替(1ドル=円)<input type="number" id="ps-fx" value="150" step="0.1" inputmode="decimal"></label></div><div class="result" id="ps-out" aria-live="polite"></div></section>';
    h += '<section class="span-6 tool" id="tool-sim"><h2>期待値シミュレーター</h2><p class="sub">乱数で200通りの未来を作り、成績の広がりを見ます。<a href="#lesson-expectancy">考え方</a></p><div class="form">' + field('sim-win', '勝率(%)', 40, 1) + field('sim-rr', '平均利益÷平均損失', 3, 0.1) + field('sim-risk', '1回のリスク(%)', 1, 0.1) + field('sim-n', '取引回数', 100, 10) + '</div>' +
      '<div class="actions"><button type="button" class="btn ghost small" id="sim-run">もう一度試す</button></div><div class="result" id="sim-out" aria-live="polite"></div><figure class="fig"><div class="chart" id="sim-chart"></div><figcaption>細い線は個々の試行(30本)、太い線は中央値。開始時の資産を100とした推移。</figcaption></figure></section>';
    h += '<section class="span-6 tool"><h2>買う前のチェックリスト</h2><ul class="checklist">' + ['相場全体(指数)は上昇トレンドか', '業績の裏付け、または明確な材料があるか', '株価は上昇トレンド(ステージ2)にあるか', '買い場は自分の型に合っているか。飛びつきではないか', '損切り価格を決めたか。買値から8%以内か', '株数は許容リスク(資金の1%前後)から計算したか', '利益目標は損失の2倍以上あるか', '決算発表日を確認したか', '3つのシナリオと確認の条件を書いたか', '買うと同時に損切りの逆指値を入れるか'].map(function (x, i) { return '<li><label><input type="checkbox" id="ck-' + i + '"> ' + x + '</label></li>'; }).join('') + '</ul></section>';
    h += '<section class="span-6 tool"><h2>記録のバックアップ</h2><p class="sub">学習の進み具合・復習の予定・演習の成績・メモは、このブラウザにだけ保存されています。別の端末に移す時は書き出して、移行先で読み込んでください。</p>' +
      '<textarea id="bk" rows="4" spellcheck="false" aria-label="バックアップ用の文字列"></textarea><div class="actions"><button type="button" class="btn ghost small" id="bk-out">書き出す</button><button type="button" class="btn ghost small" id="bk-in">読み込む</button><span id="bk-msg" class="form-msg" role="status"></span></div></section></div>';
    return h;
  }
  function field(id, label, val, step, unitId) { return '<label><span>' + label + (unitId ? '<span id="' + unitId + '"></span>' : '') + '</span><input type="number" id="' + id + '" value="' + val + '" step="' + step + '" inputmode="decimal"></label>'; }
  K.calcSize = function (o) {
    var fx = o.mkt === 'us' ? o.fx : 1, per = Math.abs(o.entry - o.stop) * fx, budget = o.cap * o.risk / 100;
    var lot = o.mkt === 'jp' ? 100 : 1, raw = budget / per, shares = Math.floor(raw / lot) * lot;
    return { budget: budget, per: per, raw: raw, shares: shares, cost: shares * o.entry * fx, loss: shares * per, pct: shares * o.entry * fx / o.cap * 100, stopPct: Math.abs(o.entry - o.stop) / o.entry * 100 };
  };
  function sizeUpdate() {
    var out = $('#ps-out'); if (!out) return;
    var mkt = $('#ps-mkt').value, us = mkt === 'us';
    $('#ps-fx-wrap').hidden = !us;
    $('#ps-unit').textContent = $('#ps-unit2').textContent = us ? '(ドル)' : '(円)';
    var o = { mkt: mkt, cap: num('ps-cap'), risk: num('ps-risk'), entry: num('ps-entry'), stop: num('ps-stop'), fx: num('ps-fx') };
    if (!(o.cap > 0 && o.risk > 0 && o.entry > 0 && o.stop > 0) || (us && !(o.fx > 0))) { out.innerHTML = '<p class="empty">すべての欄に0より大きい数字を入れてください。</p>'; return; }
    if (o.stop >= o.entry) { out.innerHTML = '<p class="empty">買いの計算です。損切り価格は買値より低くしてください。</p>'; return; }
    var r = K.calcSize(o), warn = [];
    if (r.shares === 0) warn.push('この条件では' + (us ? '1株' : '100株') + 'も買えません。損切りを近くできる買い場を待つか、見送ります。');
    if (r.stopPct > 8) warn.push('損切りまで' + r.stopPct.toFixed(1) + '%。8%を超える場合は、買うのが遅い可能性があります。');
    if (r.pct > 25) warn.push('投資額が資金の' + r.pct.toFixed(0) + '%。窓を開けた下落に備え、1銘柄は20〜25%までが目安です。');
    if (o.risk > 2) warn.push('1回のリスクが2%超。連敗時の資産減少が急に大きくなります。');
    out.innerHTML = '<div class="stats"><div><span class="st-n">' + r.shares.toLocaleString() + '<small>株</small></span><span class="st-l">株数</span></div><div><span class="st-n">' + yen(r.cost) + '<small>円</small></span><span class="st-l">投資額(資金の' + r.pct.toFixed(1) + '%)</span></div>' +
      '<div><span class="st-n">' + yen(r.loss) + '<small>円</small></span><span class="st-l">損切り時の損失(上限 ' + yen(r.budget) + '円)</span></div><div><span class="st-n">' + r.stopPct.toFixed(1) + '<small>%</small></span><span class="st-l">損切りまでの幅</span></div></div>' +
      '<p class="calc">' + yen(o.cap) + '円 × ' + o.risk + '% = ' + yen(r.budget) + '円 ÷ 1株あたりの損失 ' + (us ? (o.entry - o.stop).toFixed(2) + 'ドル × ' + o.fx + '円 = ' : '') + yen(r.per) + '円 = ' + r.raw.toFixed(1) + '株' + (us ? '' : ' → 100株単位に切り捨て') + '</p>' +
      warn.map(function (w) { return '<p class="warn"><span class="warn-label">注意</span>' + esc(w) + '</p>'; }).join('');
  }
  K.simulate = function (o, rand) {
    var paths = [], finals = [], dds = [];
    for (var p = 0; p < o.paths; p++) {
      var eq = 100, peak = 100, dd = 0, d = [100];
      for (var i = 0; i < o.n; i++) { eq *= 1 + (rand() < o.win / 100 ? o.rr : -1) * o.risk / 100; if (eq > peak) peak = eq; dd = Math.max(dd, (peak - eq) / peak * 100); d.push(eq); }
      paths.push(d); finals.push(eq); dds.push(dd);
    }
    var med = [];
    for (var k = 0; k <= o.n; k++) { var col = paths.map(function (x) { return x[k]; }).sort(function (a, b) { return a - b; }); med.push(col[Math.floor(col.length / 2)]); }
    finals.sort(function (a, b) { return a - b; }); dds.sort(function (a, b) { return a - b; });
    var q = function (a, f) { return a[Math.min(a.length - 1, Math.floor(a.length * f))]; };
    return { paths: paths, med: med, exp: o.win / 100 * o.rr - (1 - o.win / 100), p5: q(finals, 0.05), p50: q(finals, 0.5), p95: q(finals, 0.95), dd50: q(dds, 0.5), dd95: q(dds, 0.95), lose: finals.filter(function (x) { return x < 100; }).length / finals.length * 100 };
  };
  function simUpdate() {
    var out = $('#sim-out'); if (!out) return;
    var o = { win: num('sim-win'), rr: num('sim-rr'), risk: num('sim-risk'), n: Math.round(num('sim-n')), paths: 200 };
    if (!(o.win >= 0 && o.win <= 100 && o.rr > 0 && o.risk > 0 && o.risk <= 100 && o.n >= 10 && o.n <= 1000)) { out.innerHTML = '<p class="empty">勝率は0〜100、取引回数は10〜1000、その他は0より大きい数字を入れてください。</p>'; return; }
    var r = K.simulate(o, Math.random), be = 100 / (1 + o.rr);
    out.innerHTML = '<div class="stats"><div><span class="st-n ' + (r.exp > 0 ? 'up' : 'down') + '">' + sgn(r.exp, 2) + '<small>R</small></span><span class="st-l">1回あたりの期待値</span></div><div><span class="st-n">' + pct(r.p50) + '</span><span class="st-l">' + o.n + '回後(中央値)</span></div>' +
      '<div><span class="st-n">' + pct(r.p5) + '〜' + pct(r.p95) + '</span><span class="st-l">90%の範囲</span></div><div><span class="st-n">-' + r.dd50.toFixed(0) + '<small>%</small></span><span class="st-l">最大下落(中央値。悪い場合 -' + r.dd95.toFixed(0) + '%)</span></div></div>' +
      '<p class="calc">期待値 = ' + o.win + '% × ' + o.rr + 'R − ' + (100 - o.win) + '% × 1R = ' + r.exp.toFixed(2) + 'R。損をしない勝率は ' + be.toFixed(0) + '%以上。' + o.n + '回後に資産が減っている確率 ' + r.lose.toFixed(0) + '%。</p>' +
      (r.exp <= 0 ? '<p class="warn"><span class="warn-label">注意</span>期待値がゼロ以下です。回数を重ねるほど資産が減ります。</p>' : '') +
      (r.exp > 0 && r.dd95 > 30 ? '<p class="warn"><span class="warn-label">注意</span>運が悪いと30%以上の下落を経験します。1回のリスクを下げると続けやすくなります。</p>' : '');
    var el = $('#sim-chart');
    el._draw = function (w) { var lines = r.paths.slice(0, 30).map(function (d) { return { d: d, cls: 'c-path' }; }); lines.push({ d: r.med, cls: 'c-median' }); el.innerHTML = K.renderLines(lines, w, 230, { base: 100, label: '資産の推移', xlabel: '取引回数 0 → ' + o.n }); };
    drawCharts(el.parentNode);
  }
  function pct(v) { var x = v - 100; return (x >= 0 ? '+' : '') + x.toFixed(0) + '%'; }
  function notFound() { return '<div class="page-head"><h1>ページが見つかりません</h1><p class="lead"><a href="#home">ホームへ戻る</a></p></div>'; }

  /* ================= ナビゲーションとルーティング ================= */
  var NAV = [
    ['今日の市場', [['home', '今日の市場', 'grid'], ['why', 'なぜ動いたか', 'flow'], ['data', 'データ', 'pulse'], ['plan', '戦略', 'shield'], ['outlook', 'この先', 'compass'], ['track', '記録と答え合わせ', 'redo'], ['news', 'ニュース', 'doc'], ['market', '指標とチャート', 'pulse']]],
    ['練習', [['drill', 'チャート演習', 'target'], ['review', '復習', 'redo']]],
    ['わからない時に', [['library', '学ぶ', 'book'], ['glossary', '用語集', 'abc'], ['ask', '質問する', 'chat'], ['search', '検索', 'search'], ['macro', '因果マップ', 'flow'], ['charts', 'チャート図鑑', 'candle'], ['traders', 'トレーダー研究', 'person'], ['tools', 'ツール', 'tool']]],
    ['その他', [['usage', '使用回数', 'grid'], ['notify', '通知', 'bell']]],
  ];
  var ICON = {
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21h4"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    book: '<path d="M5 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5zM19 4h-4a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h4z"/>',
    flow: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="12" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8.5 6.8l7 4M8.5 17.2l7-4"/>',
    candle: '<path d="M7 3v18M17 5v16"/><rect x="4.5" y="7" width="5" height="8" rx="1"/><rect x="14.5" y="9" width="5" height="7" rx="1"/>',
    person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    redo: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5"/>',
    tool: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h2M13.5 12h2M8.5 16h2M13.5 16h2"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    abc: '<path d="M5 6.5h14M5 12h14M5 17.5h9"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5z"/><path d="M9.5 12h5M9.5 15.5h5"/>',
    shield: '<path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    bookmark: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    checkbox: '<rect x="4" y="4" width="14" height="14" rx="3.5"/><path d="M14.5 19.5l2 2 4-4.5"/>'
  };
  var AREA_ICON = { market: 'globe', company: 'doc', chart: 'candle', risk: 'shield', strategy: 'target', base: 'compass' };
  function aico(id) { return '<span class="aico a-' + id + '">' + ico(AREA_ICON[id]) + '</span>'; }
  function ico(name) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICON[name] + '</svg>'; }
  var TITLES = { notify: '通知', home: '今日の市場', market: '指標とチャート', why: 'なぜ動いたか', data: 'データ', plan: '戦略', track: '記録と答え合わせ', outlook: 'この先', search: '検索', stock: '銘柄検索', news: 'ニュース', usage: '使用回数', drill: 'チャート演習', library: '学ぶ', macro: '因果マップ', charts: 'チャート図鑑', traders: 'トレーダー研究', review: '復習', tools: 'ツール', ask: '質問する', glossary: '用語集' };
  var NAV_OF = { track: 'outlook', market: 'data', lesson: 'library', topic: 'library', course: 'library', chart: 'charts', trader: 'traders', search: 'ask' };
  function navHTML(cur) {
    var due = dueList().length;
    return NAV.map(function (g) {
      return '<p class="side-h">' + g[0] + '</p>' + g[1].map(function (n) { return '<a href="#' + n[0] + '"' + (n[0] === cur ? ' aria-current="page"' : '') + '>' + ico(n[2]) + '<span>' + n[1] + '</span>' + (n[0] === 'review' && due ? '<em class="badge">' + due + '</em>' : '') + '</a>'; }).join('');
    }).join('');
  }
  var query = '', curName = '', lastCounted = null;
  /* 分析の画面の先頭に、その画面の欄の目次を置く(押すとその欄へ移る) */
  var JUMP = { why: 1, data: 1, plan: 1, outlook: 1, track: 1, market: 1, news: 1 };
  function jumpNav() {
    var head = view.querySelector('.page-head'); if (!head) return;
    var hs = view.querySelectorAll('#view > section > h2, #view > .dash > section > h2'), items = [];
    for (var i = 0; i < hs.length; i++) {
      var h2 = hs[i], sec = h2.parentNode, cl = h2.cloneNode(true), r = cl.querySelectorAll('.h-r, svg');
      for (var j = 0; j < r.length; j++) r[j].parentNode.removeChild(r[j]);
      var t = (cl.textContent || '').trim();
      if (!t || /わからない時は/.test(t)) continue;
      if (!sec.id) sec.id = 'sec-' + i;
      items.push('<a class="chip" href="#' + curName + '" data-goto="' + sec.id + '">' + esc(t) + '</a>');
    }
    if (items.length < 3) return;
    var nav = document.createElement('nav'); nav.className = 'jump'; nav.setAttribute('aria-label', 'このページの中身');
    nav.innerHTML = '<span class="chips-label">このページの中身</span>' + items.join('');
    head.parentNode.insertBefore(nav, head.nextSibling);
  }
  /* データが古い時(自動更新が止まった・遅れた)の注意。毎朝・毎夕に更新されるので、30時間より古ければ出す */
  var STALE_PAGES = { home: 1, why: 1, data: 1, plan: 1, outlook: 1, track: 1 };
  function staleNotice(name) {
    if (!STALE_PAGES[name] || !AN || !AN.updated) return;
    var t = Date.parse(AN.updated.length <= 16 ? AN.updated + ':00+09:00' : AN.updated);
    if (!t || isNaN(t)) t = Date.parse(AN.updated);
    var hrs = (Date.now() - t) / 3600000, q = AN.quality || {};
    var msg = hrs > 30 ? '最終更新は ' + esc(AN.updated.slice(5, 16).replace('-', '/').replace('T', ' ')) + '(約' + Math.round(hrs) + '時間前)です。自動更新が遅れています。数値と分析は最終更新の時点のものです。' :
      (q.complete === false ? '一部の銘柄のデータが取れていません(データの画面の「データの確認」に詳細)。' : '');
    if (!msg) return;
    var el = document.createElement('p'); el.className = 'notice stale'; el.innerHTML = msg;
    view.insertBefore(el, view.firstChild);
  }
  /* 横に流れるタブに続きがある時は、右端を薄くして合図する */
  function markTabs() {
    var ts = view.querySelectorAll('.tabs');
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      if (t.scrollWidth > t.clientWidth + 4) t.classList.add('more');
      t.onscroll = function () { this.classList.toggle('more', this.scrollLeft + this.clientWidth < this.scrollWidth - 4); };
    }
  }
  function route() {
    var hash = (location.hash || '#home').slice(1), cut = hash.indexOf('-'), name = cut < 0 ? hash : hash.slice(0, cut), arg = cut < 0 ? '' : hash.slice(cut + 1);
    if (name === 'course') { location.replace('#library'); return; }
    if (name === 'flow') { location.replace('#plan'); return; }   // 旧「需給と戦略」: 判断は戦略、需給の数字はデータへ
    var html, prevName = curName;
    curName = name;
    switch (name) {
      case 'home': html = viewHome(arg); break;
      case 'market': html = viewMarket(); break;
      case 'why': html = viewWhy(); break;
      case 'plan': html = viewPlan(); break;
      case 'stock': html = viewStock(decodeURIComponent(arg || '')); break;
      case 'news': html = viewNews(); break;
      case 'usage': html = viewUsage(); break;
      case 'notify': html = viewNotify(); break;
      case 'data': html = viewData(); break;
      case 'track': html = viewTrack(); break;
      case 'outlook': html = viewOutlook(); break;
      case 'drill': html = viewDrill(); break;
      case 'ask': html = viewAsk(); break;
      case 'library': html = viewLibrary(arg); break;
      case 'topic': html = viewTopic(arg); break;
      case 'lesson': html = viewLesson(arg); break;
      case 'macro': html = viewMacro(arg); break;
      case 'charts': html = viewCharts(); break;
      case 'chart': html = viewChart(arg); break;
      case 'traders': html = viewTraders(); break;
      case 'trader': html = viewTrader(arg); break;
      case 'glossary': html = viewGlossary(); break;
      case 'review': html = viewReview(); break;
      case 'tools': html = viewTools(); break;
      case 'search': html = viewSearch(query); break;
      default: html = notFound();
    }
    closeSheet();
    session = null;
    view.innerHTML = html;
    // 利用回数: 画面を移った時だけ1回(自動更新の描き直し・同じ画面の再表示は数えない)
    var useKey = name === 'home' && arg ? 'home-' + arg : name;
    if (location.hash !== lastCounted) { lastCounted = location.hash; if (name !== 'usage') countUse('pages', useKey); }
    if (JUMP[name]) jumpNav();
    staleNotice(name);
    markTabs();
    if (typeof document !== 'undefined') document.title = (name === 'home' ? '' : (TITLES[name] || (name === 'lesson' && lessonById[arg] ? lessonById[arg].t.split(':')[0] : '')) + (name === 'home' ? '' : ' | ')) + 'stocks';
    if (name === 'plan') fsUpdate();
    var nav = NAV_OF[name] || name;
    var BAR = [['home', '今日', 'grid'], ['news', 'ニュース', 'doc'], ['why', 'なぜ', 'flow'], ['stock', '銘柄', 'search'], ['data', 'データ', 'pulse'], ['outlook', 'この先', 'compass']];
    var inBar = BAR.some(function (b) { return b[0] === nav; });
    $('#dock').innerHTML = '<div class="nbar">' + BAR.map(function (n) { return '<a href="#' + n[0] + '"' + (n[0] === nav ? ' aria-current="page"' : '') + '>' + ico(n[2]) + '<span>' + n[1] + '</span></a>'; }).join('') +
      '<button type="button" id="menu-btn2"' + (!inBar ? ' aria-current="page"' : '') + ' aria-label="その他(メニュー)">' + ico('abc') + '<span>その他</span></button></div>';
    var ct = $('#ctabs');
    if (name === 'home') {
      var cur = TOPICS.some(function (t) { return t[0] === arg; }) ? arg : '';
      ct.innerHTML = TOPICS.map(function (t) { return '<a href="#home' + (t[0] ? '-' + t[0] : '') + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '>' + t[1] + '</a>'; }).join('');
      ct.hidden = false;
      var cta = $('#ctabs [aria-current]'); if (cta) ct.scrollLeft = Math.max(0, cta.offsetLeft - 40);
    } else ct.hidden = true;
    var due = dueList().length, badge = $('#due-badge');
    badge.hidden = !due; badge.textContent = due > 99 ? '99+' : due;
    $('#top').classList.toggle('searching', name === 'search');
    $('#top-title').textContent = TITLES[nav] || '今日の市場';
    if (name !== 'search') { $('#q').value = ''; query = ''; }
    document.documentElement.dataset.candle = state.candle;
    if (name === 'charts') labUpdate();
    if (name === 'tools') { sizeUpdate(); simUpdate(); }
    var hero = $('#hero-chart');
    if (hero) hero._draw = function (w) { var src = MK && MK.series.SP500 ? MK.series.SP500.rows.slice(-180).map(function (x) { return x[1]; }) : K.labSeries; hero.innerHTML = K.renderSpark(src, w, Math.round(Math.max(130, Math.min(280, w * 0.36))), true); };
    if (name === 'market' && MK) drawMarketCharts();
    if (name === 'drill') drawDrill();
    if (name === 'outlook') paintOutlookAI();
    if (name === 'ask') renderChat();
    drawCharts(view);
    $$('[data-spark]', view).forEach(function (el) { el.innerHTML = K.renderSpark(chartById[el.dataset.spark], 92, 92); });
    if (name === 'macro' && arg && window.innerWidth < 900) { var det = $('#macro-detail'); if (det) det.scrollIntoView({ block: 'start' }); }
    else if (name !== 'search' && !(name === prevName && (name === 'drill' || name === 'market' || name === 'home' || name === 'outlook'))) window.scrollTo(0, 0);
  }
  function goSearch(q) {
    query = q; $('#q').value = q;
    if (location.hash === '#search') { view.innerHTML = viewSearch(q); } else location.hash = '#search';
  }
  function looksLikeQuestion(q) { return q.length >= 8 && /[?？]|とは|なぜ|どう|教えて|ですか|ますか|違い|方法|べき/.test(q); }

  /* ================= イベント ================= */
  window.addEventListener('hashchange', route);
  var st;
  $('#q').addEventListener('input', function (e) { clearTimeout(st); var v = e.target.value; st = setTimeout(function () { if (v.trim()) goSearch(v.trim()); }, 200); });
  $('#search-form').addEventListener('submit', function (e) {
    e.preventDefault(); clearTimeout(st);
    var v = $('#q').value.trim(); if (!v) return;
    var viaAsk = e.submitter && e.submitter.id === 'ask-btn';
    if (viaAsk || looksLikeQuestion(v)) { $('#q').value = ''; sendAsk(v); } else goSearch(v);
  });
  document.addEventListener('click', function (e) {
    var t = e.target.closest('#ms-toggle,#ol-run,#menu-btn,#menu-btn2,#search-open,#search-close,[data-term],[data-q],[data-ask],[data-goto],.opt,[data-review],#next-q,button[data-candle],[data-dmode],[data-whyh],[data-news],[data-tab],#dr-next,#dr-skip,#sim-run,#sheet-close,#bk-out,#bk-in,[data-reload],#ask-clear,#ask-stop,[data-srange],#usage-copy,#usage-reset');
    if (!t) { if (e.target.id === 'sheet') closeSheet(); return; }
    if (t.id === 'ms-toggle') { stripOpen = !stripOpen; renderStrip(); return; }
    if (t.id === 'ol-run') { runOutlookAI(); return; }
    if (t.id === 'menu-btn' || t.id === 'menu-btn2') { openMenu(); return; }
    if (t.id === 'search-open') { $('#top').classList.add('searching'); $('#q').focus(); return; }
    if (t.id === 'search-close') { $('#top').classList.remove('searching'); $('#q').value = ''; if (location.hash === '#search') { if (history.length > 1) history.back(); else location.hash = '#home'; } return; }
    if (t.dataset.term) { openTerm(t.dataset.term); return; }
    if (t.dataset.q) { closeSheet(); goSearch(t.dataset.q); return; }
    if (t.dataset.ask) {
      closeSheet();
      if (t.dataset.askEdit) { location.hash = '#ask'; setTimeout(function () { var a = $('#ask-in'); if (a) { a.value = t.dataset.ask; a.focus(); } }, 50); return; }
      sendAsk(t.dataset.ask); return;
    }
    if (t.dataset.goto) { e.preventDefault(); var g = document.getElementById(t.dataset.goto); if (g) g.scrollIntoView({ block: 'start' }); return; }
    if (t.classList.contains('opt')) { answer(t); return; }
    if (t.dataset.review) { startSession(t.dataset.review); return; }
    if (t.id === 'next-q') { session.i++; showSession(); return; }
    if (t.dataset.candle) { state.candle = t.dataset.candle; save(); route(); return; }
    if (t.dataset.news) { e.preventDefault(); var sec = document.querySelector('#why-news-sec details'); if (sec) { sec.open = true; var li = document.getElementById('news-' + t.dataset.news); (li || sec).scrollIntoView({ behavior: 'smooth', block: 'center' }); if (li) { li.classList.add('flash'); setTimeout(function () { li.classList.remove('flash'); }, 1600); } } return; }
    if (t.id === 'usage-copy') { var txt = JSON.stringify(state.usage); var msg = $('#usage-msg'); if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { if (msg) msg.textContent = 'コピーしました。'; }, function () { if (msg) msg.textContent = txt; }); else if (msg) msg.textContent = txt; return; }
    if (t.id === 'usage-reset') { if (window.confirm('使用状況の記録を消しますか?')) { state.usage = { since: Date.now(), pages: {}, tabs: {} }; save(); route(); } return; }
    if (t.dataset.tab) { countUse('tabs', t.dataset.tab); var tp = t.dataset.tab.split(':'); TAB[tp[0]] = tp[1]; if (tp[0] === 'fsm') fsMkt = tp[1]; var y2 = window.scrollY; route(); window.scrollTo(0, y2); return; }
    if (t.dataset.srange) { stockRange = +t.dataset.srange; var y2 = window.scrollY; route(); window.scrollTo(0, y2); return; }
    if (t.dataset.whyh) { whyH = t.dataset.whyh; var y = window.scrollY; route(); window.scrollTo(0, y); return; }
    if (t.dataset.dmode) { drillMode = t.dataset.dmode; drill = null; route(); return; }
    if (t.id === 'dr-next' || t.id === 'dr-skip') { drill = null; route(); return; }
    if (t.id === 'sim-run') { simUpdate(); return; }
    if (t.id === 'sheet-close') { closeSheet(); return; }
    if (t.id === 'ask-clear') { if (asking) asking.abort(); chat = []; renderChat(); return; }
    if (t.id === 'ask-stop') { if (asking) asking.abort(); return; }
    if (t.dataset.reload) { e.preventDefault(); route(); return; }
    if (t.id === 'bk-out') { $('#bk').value = JSON.stringify(state); $('#bk').select(); $('#bk-msg').textContent = '書き出しました。全体をコピーして保管してください。'; return; }
    if (t.id === 'bk-in') {
      try {
        var o = JSON.parse($('#bk').value);
        if (!o || typeof o !== 'object' || !o.done || !o.srs) throw new Error('形式');
        state = Object.assign(EMPTY(), { done: o.done, srs: o.srs, tests: o.tests || {}, candle: o.candle === 'jp' ? 'jp' : 'us', last: o.last || null, drill: o.drill || EMPTY().drill, notes: o.notes || {} }); save();
        $('#bk-msg').textContent = '読み込みました。';
      } catch (err) { $('#bk-msg').textContent = '読み込めませんでした。書き出した文字列を全て貼り付けてください。'; }
    }
  });
  document.addEventListener('answered', function (e) {
    var sec = e.target.closest('.quiz'); if (!sec) return;
    if (sec.id === 'lesson-quiz') lessonAnswered(sec);
    else if (session) { if (e.detail.ok) session.right++; sec.querySelector('.quiz-next').hidden = false; $('#next-q').focus(); }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'ask-form') { e.preventDefault(); var a = $('#ask-in'); var v = a.value; a.value = ''; sendAsk(v); }
    else if (e.target.id === 'ask-mini') { e.preventDefault(); sendAsk($('#ask-mini-in').value); }
    else if (e.target.id === 'drill-form') { e.preventDefault(); submitDrill(); }
    else if (e.target.id === 'stock-form') { e.preventDefault(); var q = ($('#stock-q') || {}).value || ''; if (q.trim()) location.hash = '#stock-' + encodeURIComponent(normSym(q)); }
  });
  document.addEventListener('input', function (e) {
    var id = e.target.id || '';
    if (id.indexOf('ps-') === 0) sizeUpdate();
    else if (id.indexOf('fs-') === 0) fsUpdate();
    else if (id.indexOf('sim-') === 0) simUpdate();
    else if (id.indexOf('lab-') === 0) labUpdate();
    else if (id === 'stock-q') {   // 入力中の候補
      var sg = $('#stock-sug'); if (!sg) return;
      var xs = stockMatches(e.target.value);
      sg.innerHTML = xs.length ? '<ul class="slist sug">' + xs.map(function (x) { return '<li><a href="#stock-' + x.sym + '"><b>' + esc(x.sym) + '</b> ' + esc(x.name) + '<span class="sub"> ' + esc(x.en) + '</span>' + (x.label ? '<span class="pill ' + labelCls(x.label) + '">' + (x.lev && x.lev !== 1 ? '指数が' : '') + esc(x.label) + '</span>' : '') + '</a></li>'; }).join('') + '</ul>' : '';
    }
    else if (id === 'mk-note') { var r = MK && K.mkt.regime(MK); if (r) { state.notes[r.date] = e.target.value; save(); } }
  });
  document.addEventListener('change', function (e) {
    var id = e.target.id || '';
    if (id.indexOf('lab-') === 0) labUpdate();
    else if (id.indexOf('dr-') === 0) { drillOpt = { ma: !!($('#dr-ma') || {}).checked, vol: !!($('#dr-vol') || {}).checked, rsi: !!($('#dr-rsi') || {}).checked }; drawDrill(); }
    else if (id === 'ps-mkt') { if (e.target.value === 'us') { $('#ps-entry').value = 100; $('#ps-stop').value = 94; } else { $('#ps-entry').value = 2000; $('#ps-stop').value = 1880; } sizeUpdate(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSheet();
    if (e.key === 'Enter' && e.target.id === 'ask-in' && !e.shiftKey && !e.isComposing) { e.preventDefault(); var v = e.target.value; e.target.value = ''; sendAsk(v); }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#search-open').click(); }
  });

  route();
  pushInit();
})();

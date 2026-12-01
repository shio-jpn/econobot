/* SCOA-A 学習アプリ本体 */
(() => {
  'use strict';
  const BANK = window.SCOA_BANK || [], GEN = window.SCOA_GEN || {};
  const SUBJ = [
    { k: '言語', cls: 'lang', n: 20, d: '語彙・熟語・ことわざ・敬語・文学史' },
    { k: '数理', cls: 'math', n: 25, d: '計算・方程式・割合・速さ・確率・図形' },
    { k: '論理', cls: 'logic', n: 25, d: '命題・推論・集合・サイコロ・暗号' },
    { k: '常識', cls: 'gen', n: 25, d: '社会(歴史・地理・政経・時事)と理科' },
    { k: '英語', cls: 'eng', n: 25, d: '同意語・文法・熟語・発音・ことわざ' },
  ];
  const CLS = Object.fromEntries(SUBJ.map((s) => [s.k, s.cls]));
  const MARK = ['①', '②', '③', '④', '⑤'];
  const PACE = 30; // 本番ペース:1問30秒
  const EXAM_SEC = 60 * 60;

  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    home: svg('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>'),
    history: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>'),
    review: svg('<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>'),
    exam: svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 3h5"/>'),
    settings: svg('<path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>'),
    book: svg('<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 8h6M9 11h4"/>'),
    flask: svg('<path d="M9.5 3.5h5M10.5 3.5v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5.5-9.5v-6"/><path d="M7.5 15h9"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    chev: svg('<path d="M9 6l6 6-6 6"/>'),
    menu: svg('<path d="M5 9h14M5 15h14"/>'),
    言語: svg('<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12h5"/>'),
    数理: svg('<path d="M5 7h5M7.5 4.5v5M14 7h5M5.5 15l4 4M9.5 15l-4 4M14 15.5h5M14 18.5h5"/>'),
    論理: svg('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/><path d="M11 7.5h3.5a2 2 0 0 1 2 2V13M7.5 11v5.5a2 2 0 0 0 2 2H13"/>'),
    常識: svg('<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16"/>'),
    英語: svg('<path d="M4 19l5-14 5 14M6 14h6M17 10v9M17 13.5a2.5 2.5 0 1 1 0 5"/>'),
  };

  /* ---------- 小道具 ---------- */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rnd = (n) => Math.floor(Math.random() * n);
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const dayLabel = (k) => { const [y, m, d] = k.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${m}月${d}日(${WD[dt.getDay()]})`; };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const mmss = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

  const PREF_KEY = 'scoa-a.prefs', P = { goal: 50, old: false, prev: false, recall: false };
  try { Object.assign(P, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { /* 既定値で開始 */ }
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(P)); } catch (e) { /* 保存できなくても動作は続ける */ } };
  /* 定期更新(updates.js)の反映:追加問題は since つきで加え、引退した問題は出題だけ止めて履歴用に残す */
  const idOf = (q) => hash(q.s + '|' + q.q + '|' + (q.fig || '') + '|' + q.ch[0]);
  const UPD = (Array.isArray(window.SCOA_UPDATES) ? window.SCOA_UPDATES : []).filter((u) => u && u.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  const asofLabel = (a) => { const [y, m] = a.split('-').map(Number); return `${y}年${m}月時点`; };
  /* 版の区別:ed のない固定問題は旧版(2026年版)。既定では新規出題・習得率・復習の対象から外す(履歴には残る) */
  BANK.forEach((q) => { q.id = idOf(q); if (!q.ed) q.old = true; else if (q.ed === '2027') q.prev = true; });
  const EDITION = '2027', SEASON = '第2弾'; // 第1弾(ed:'2027')は新規出題から外すが、復習は続ける
  const BY_ID = Object.fromEntries(BANK.map((q) => [q.id, q]));
  UPD.forEach((u) => (u.add || []).forEach((q) => {
    if (!q || !CLS[q.s] || !q.q || !q.e || !Array.isArray(q.ch) || q.ch.length !== 5 || new Set(q.ch).size !== 5) return;
    const b = { s: q.s, c: q.c, q: q.q, ch: q.ch, e: q.asof ? `${q.e}(${asofLabel(q.asof)}の情報)` : q.e, fig: q.fig, since: u.date };
    b.id = idOf(b); if (BY_ID[b.id]) return; BANK.push(b); BY_ID[b.id] = b;
  }));
  UPD.forEach((u) => (u.retire || []).forEach((id) => { if (BY_ID[id]) BY_ID[id].x = true; }));
  let LIVE = [];
  const relive = () => { LIVE = BANK.filter((q) => !q.x && (P.old || !q.old) && (P.prev || !q.prev)); };
  relive();
  const LATEST = UPD.length ? UPD[UPD.length - 1].date : '';

  const TARGET = 80; // 目標:本番で8割

  /* ---------- 保存(端末 + 対応環境ではアカウント) ---------- */
  const KEY = 'scoa-a.v1';
  const Store = {
    days: {}, rev: 0, col: null, cloudIds: new Set(), dirty: new Set(), busy: false, timer: 0, status: 'local', seq: 0,
    load() { try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); if (o && o.days) this.days = o.days; } catch (e) { /* 保存領域が使えない場合は空で開始 */ } },
    saveLocal() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, days: this.days })); return true; } catch (e) { return false; } },
    stamp() { return Date.now() * 10 + (this.seq++ % 10); },
    add(rec) { const k = dayKey(rec.t / 10); (this.days[k] = this.days[k] || []).push(rec); this.rev++; this.saveLocal(); this.dirty.add(k); this.flushSoon(); },
    all() { return Object.keys(this.days).sort().flatMap((k) => this.days[k]); },
    flushSoon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 3000); },
    async flush() {
      if (!this.col || this.busy) return;
      this.busy = true;
      try {
        while (this.dirty.size) {
          const k = this.dirty.values().next().value; this.dirty.delete(k);
          const recs = this.days[k] || [];
          const parts = Math.max(1, Math.ceil(recs.length / 100));
          for (let i = 0; i < parts; i++) { const id = `day-${k}-${i}`; await this.col.doc(id).set({ date: k, part: i, recs: recs.slice(i * 100, i * 100 + 100) }); this.cloudIds.add(id); }
        }
        this.status = 'cloud';
      } catch (e) { this.status = 'clouderr'; }
      this.busy = false;
    },
    async initCloud() {
      try {
        if (!window.claude || !window.claude.use) return;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) return;
        const uid = await user.id(); if (!uid) return;
        const col = db.collection('data/users/' + uid);
        const snap = await col.limit(1000).get();
        const cloud = {};
        snap.docs.forEach((d) => { this.cloudIds.add(d.id); const b = d.data(); if (b && b.date && Array.isArray(b.recs)) cloud[b.date] = (cloud[b.date] || []).concat(JSON.parse(JSON.stringify(b.recs))); });
        new Set([...Object.keys(cloud), ...Object.keys(this.days)]).forEach((k) => {
          const loc = this.days[k] || [], cl = cloud[k] || [], seen = new Set(cl.map((r) => r.t));
          const extra = loc.filter((r) => !seen.has(r.t));
          if (extra.length || (!cl.length && loc.length)) this.dirty.add(k);
          this.days[k] = cl.concat(extra).sort((a, b) => a.t - b.t);
        });
        this.col = col; this.status = 'cloud'; this.rev++; this.saveLocal(); this.flush();
        if (S.view !== 'quiz') render();
      } catch (e) { /* アカウント保存が使えない場合は端末保存のまま */ }
    },
    async clear() {
      this.days = {}; this.rev++; this.dirty.clear(); this.saveLocal();
      if (this.col) { for (const id of [...this.cloudIds]) { try { await this.col.doc(id).delete(); this.cloudIds.delete(id); } catch (e) { /* 次回に再試行 */ } } }
    },
  };

  /* ---------- 集計 ---------- */
  const recKey = (r) => r.id || 'g:' + hash(r.q + (r.f || ''));
  /* 問題ごとの状態:最後の回答、連続正解数、過去に間違えたか */
  let stCache = null, stRev = -1;
  function states() {
    if (stCache && stRev === Store.rev) return stCache;
    const m = new Map();
    Store.all().forEach((r) => {
      if (r.m === 'x' && r.ok) return; // ○×スピードの正解は2択なので定着の判定に使わない(間違いだけ復習に回す)
      const k = recKey(r), s = m.get(k) || { streak: 0, wrong: false, wd: -1 }, dn = dnum(r.t / 10);
      if (!r.ok || r.g) { s.streak = 0; s.wrong = true; s.wd = dn; } // 不正解、または勘で当たった
      else if (s.wd !== dn) s.streak++; // 間違えた当日の解き直しは数えない(翌日以降に思い出せて初めて定着)
      s.r = r; m.set(k, s);
    });
    stCache = m; stRev = Store.rev; return m;
  }
  function latestMap() { const m = new Map(); states().forEach((s, k) => m.set(k, s.r)); return m; }
  const alive = (r) => (r.id ? !!BY_ID[r.id] && !BY_ID[r.id].x && (P.old || !BY_ID[r.id].old) : !!(r.q && r.ch));
  const dnum = (ms) => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
  /* 間隔をあけた復習:間違えた問題は 1→3→7→21→60日後、初回から正解の問題は 14→45→90日後に再出題 */
  const IV_W = [1, 3, 7, 21, 60], IV_C = [1, 14, 45, 90, 90];
  function dueRecs(subj) {
    const today = dnum(Date.now());
    return [...states().values()].filter((s) => (!subj || s.r.s === subj) && alive(s.r) && today - dnum(s.r.t / 10) >= (s.wrong ? IV_W : IV_C)[Math.min(s.streak, 4)]).sort((a, b) => a.r.ok - b.r.ok || a.r.t - b.r.t).map((s) => s.r);
  }
  function weakRecs(subj) { return [...states().values()].filter((s) => s.streak === 0 && (!subj || s.r.s === subj) && alive(s.r)).map((s) => s.r); }
  /* 習得率:固定問題は「最後の回答が正解」、自動生成は分野ごとに「直近3回中2回以上正解」で習得とみなす */
  function mastery(k) {
    const st = states(), fixed = LIVE.filter((b) => b.s === k);
    let got = fixed.filter((b) => { const x = st.get(b.id); return x && x.streak >= 1; }).length, tot = fixed.length;
    const gens = [...new Set((GEN[k] || []).map((g) => g.c))];
    if (gens.length) { const by = {}; Store.all().forEach((r) => { if (r.s === k && !r.id) (by[r.c] = by[r.c] || []).push(r.ok); }); gens.forEach((c) => { tot++; const a = (by[c] || []).slice(-3); if (a.length >= 3 && a.filter(Boolean).length >= 2) got++; }); }
    return { got, tot, p: pct(got, tot) };
  }
  /* 定着の段階:未学習 / 学習中(まだ思い出せていない)/ 定着中(1〜2回)/ 定着(日をあけて3回以上連続で正解) */
  function stages() {
    const st = states(), o = [0, 0, 0, 0];
    LIVE.forEach((b) => { const x = st.get(b.id); o[!x ? 0 : x.streak === 0 ? 1 : x.streak < 3 ? 2 : 3]++; });
    return o;
  }
  /* 模擬試験の成績(採点時にまとめて記録されるので、時刻の近さでひとまとまりにする) */
  function examRuns() {
    const runs = []; let cur = null;
    Store.all().filter((r) => r.m === 'e').forEach((r) => { if (!cur || r.t - cur.last > 100000) { cur = { t: r.t, n: 0, ok: 0, skip: 0 }; runs.push(cur); } cur.last = r.t; cur.n++; if (r.ok) cur.ok++; if (r.u < 0) cur.skip++; });
    return runs.filter((x) => x.n >= 25);
  }
  function overall() { let a = 0, w = 0; SUBJ.forEach((s) => { a += mastery(s.k).p * s.n; w += s.n; }); return Math.round(a / w); }
  function weakCats() {
    const m = new Map();
    Store.all().forEach((r) => { const k = r.s + '|' + r.c, o = m.get(k) || { s: r.s, c: r.c, n: 0, ok: 0, t: 0, tn: 0 }; o.n++; if (r.ok) o.ok++; if (r.d) { o.t += r.d; o.tn++; } m.set(k, o); });
    return [...m.values()].filter((o) => o.n >= 4 && o.ok / o.n < 0.8 && catsOf(o.s).some(([c]) => c === o.c)).sort((a, b) => a.ok / a.n - b.ok / b.n).slice(0, 5);
  }
  /* あそびの要素:経験値とレベル、きょうのミッション、ゲームのベスト記録(すべて履歴から計算するので別保存は不要) */
  const TITLES = ['ルーキー', 'チャレンジャー', 'ランナー', 'エース', 'マスター', 'レジェンド'];
  const xpOf = (r) => (r.ok ? 10 + (r.d && r.d <= 15 ? 5 : 0) : 2);
  function xpInfo() {
    const xp = Store.all().reduce((a, r) => a + xpOf(r), 0); let L = 1; while (xp >= 40 * (L + 1) * L) L++;
    return { xp, L, cur: 40 * L * (L - 1), nxt: 40 * (L + 1) * L, title: TITLES[Math.min(5, Math.floor((L - 1) / 5))] };
  }
  function missions() {
    const t = Store.days[dayKey(Date.now())] || []; let run = 0, best = 0; t.forEach((r) => { run = r.ok ? run + 1 : 0; best = Math.max(best, run); });
    return [{ l: `${P.goal}問解く`, v: Math.min(t.length, P.goal), n: P.goal }, { l: '5問連続で正解する', v: Math.min(best, 5), n: 5 }, { l: 'きょうの復習を終わらせる', v: t.length && !dueRecs().length ? 1 : 0, n: 1 }, { l: 'ゲームに1回挑戦する', v: t.some((r) => r.gm) ? 1 : 0, n: 1 }];
  }
  const bestScore = (g) => Store.all().reduce((a, r) => (r.gm === g && r.sc > a ? r.sc : a), 0);
  const GAME = { ta: { n: '60秒タイムアタック', u: '点', d: '60秒でどこまで取れるか。連続正解で得点アップ、5連続ごとに+5秒' }, sv: { n: 'サバイバル', u: '問', d: '3回間違えたら終了。1問20秒以内に何問正解を続けられるか' }, ox: { n: '○×スピード', u: '問', d: '60秒間、表示された答えが正しいかを○×で判定。2択なので直感でどんどん' } };
  function arcadeBatch() { return shuffle(SUBJ.flatMap((x) => buildSet(x.k, [], 4, 'rand'))); }
  /* ○×スピード:正解か誤答の1つを「答え」として見せ、正しいかどうかを判定させる */
  function oxBatch() { return arcadeBatch().map((q) => ({ ...q, cand: Math.random() < 0.5 ? 0 : 1 + rnd(4) })); }
  function prevMastery() { const st = states(), f = BANK.filter((b) => b.prev && !b.x), got = f.filter((b) => { const x = st.get(b.id); return x && x.streak >= 1; }).length; return { got, tot: f.length, p: pct(got, f.length) }; }
  /* きょうの特集:第2弾の分野を日替わりで1つ取り上げる */
  function feature() {
    const m = new Map(); LIVE.filter((b) => b.ed === '2027s2').forEach((b) => { const k = b.s + '|' + b.c; m.set(k, (m.get(k) || 0) + 1); });
    const ks = [...m.keys()].filter((k) => m.get(k) >= 6).sort(); if (!ks.length) return null;
    const [s, c] = ks[dnum(Date.now()) % ks.length].split('|'), lm = latestMap(), un = LIVE.filter((b) => b.s === s && b.c === c && !lm.has(b.id)).length;
    return { s, c, n: m.get(s + '|' + c), un };
  }
  function subjStat(k) { const rs = Store.all().filter((r) => r.s === k); return { n: rs.length, ok: rs.filter((r) => r.ok).length }; }
  function streak() { let n = 0; const d = new Date(); if (!Store.days[dayKey(d)]) d.setDate(d.getDate() - 1); while ((Store.days[dayKey(d)] || []).length) { n++; d.setDate(d.getDate() - 1); } return n; }

  /* ---------- 出題 ---------- */
  function fromBank(b) { return { s: b.s, c: b.c, id: b.id, q: b.q, ch: b.ch, e: b.e, f: b.fig, nw: !!LATEST && b.since === LATEST, order: shuffle([0, 1, 2, 3, 4]) }; }
  function fromGen(s, g) { for (let i = 0; i < 60; i++) { const r = g.f(); if (r && r.ch && r.ch.length === 5 && new Set(r.ch).size === 5) return { s, c: g.c, q: r.q, ch: r.ch, e: r.e, f: r.fig, order: shuffle([0, 1, 2, 3, 4]) }; } return null; }
  function recToQ(r) {
    if (r.id) { const b = BY_ID[r.id]; return b ? fromBank(b) : null; }
    return r.q && r.ch ? { s: r.s, c: r.c, q: r.q, ch: r.ch, e: r.e, f: r.f, order: shuffle([0, 1, 2, 3, 4]) } : null;
  }
  function catsOf(subj) {
    const m = new Map();
    LIVE.filter((b) => b.s === subj).forEach((b) => m.set(b.c, (m.get(b.c) || 0) + 1));
    (GEN[subj] || []).forEach((g) => { if (!m.has(g.c)) m.set(g.c, '∞'); });
    return [...m.entries()];
  }
  function buildSet(subj, cats, n, order) {
    const inCat = (c) => !cats.length || cats.includes(c);
    let st = LIVE.filter((b) => b.s === subj && inCat(b.c));
    const gens = (GEN[subj] || []).filter((g) => inCat(g.c));
    const last = latestMap();
    const rank = (b) => { const r = last.get(b.id); const state = !r ? 0 : r.ok ? 2 : 1; return order === 'weak' ? [1, 0, 2][state] : order === 'new' ? state : 0; };
    st = shuffle(st).sort((a, b) => rank(a) - rank(b));
    let g = gens.length ? Math.round((n * gens.length * 3) / (gens.length * 3 + st.length)) : 0;
    if (st.length < n - g) g = gens.length ? n - st.length : 0;
    const out = st.slice(0, n - g).map(fromBank);
    let pool = [];
    for (let i = 0; i < g; i++) { if (!pool.length) pool = shuffle(gens); const q = fromGen(subj, pool.pop()); if (q) out.push(q); }
    return shuffle(out);
  }
  function newUnseen() { if (!LATEST) return []; const m = latestMap(); return LIVE.filter((b) => b.since === LATEST && !m.has(b.id)); }
  function dailyMenu() {
    const N = 20, due = dueRecs().slice(0, 15).map(recToQ).filter(Boolean), out = due.slice(), seen = new Set(due.map((q) => q.id).filter(Boolean));
    const order = SUBJ.map((x) => ({ k: x.k, p: mastery(x.k).p })).sort((a, b) => a.p - b.p), rest = N - due.length;
    [0.4, 0.3, 0.3].forEach((w, i) => buildSet(order[i].k, [], Math.ceil(rest * w), 'new').forEach((q) => { if (out.length < N && !(q.id && seen.has(q.id))) { out.push(q); if (q.id) seen.add(q.id); } }));
    return shuffle(out);
  }
  const MINI = [5, 6, 6, 6, 7]; // ミニ模試:本番と同じ比率の30問・15分
  function buildExam(mini) { return SUBJ.flatMap((s, i) => buildSet(s.k, [], mini ? MINI[i] : s.n, 'rand')); }

  /* ---------- 状態 ---------- */
  const S = { view: 'home', sheet: null, note: null, setup: null, quiz: null, result: null, day: null, dayFilter: '', confirm: '', msg: '' };
  let tick = 0;
  function go(v) { S.view = v; S.confirm = ''; S.msg = ''; S.sheet = null; clearInterval(tick); render(); window.scrollTo(0, 0); }

  function startQuiz(qs, mode, title, timed, secs, extra) {
    if (!qs.length) { S.msg = '出題できる問題がありません。'; render(); return; }
    S.quiz = { qs, mode, title, timed, i: 0, picked: null, recs: [], answers: qs.map(() => null), spent: qs.map(() => 0), t0: Date.now(), left: mode === 'exam' ? secs || EXAM_SEC : PACE, total: mode === 'exam' ? secs || EXAM_SEC : 0, open: false, shown: false, combo: 0, maxCombo: 0 };
    Object.assign(S.quiz, extra || {});
    S.view = 'quiz'; S.confirm = ''; render(); window.scrollTo(0, 0); startTimer();
  }
  function startTimer() {
    clearInterval(tick); const z = S.quiz; if (!z) return;
    if (z.mode === 'arcade') {
      if (z.game === 'ta' || z.game === 'ox') { if (!z.end) z.end = Date.now() + 60000; const f = () => { z.left = Math.max(0, Math.ceil((z.end - Date.now()) / 1000)); paintTimer(); if (!z.left && z.picked === null) finishArcade(); }; tick = setInterval(f, 200); f(); }
      else if (z.picked === null) { const end = Date.now() + 20000; z.left = 20; tick = setInterval(() => { z.left = Math.max(0, Math.ceil((end - Date.now()) / 1000)); paintTimer(); if (!z.left) arcadeAnswer(-1); }, 200); }
      paintTimer(); return;
    }
    if (z.mode === 'exam') { const end = Date.now() + z.left * 1000; tick = setInterval(() => { z.left = Math.max(0, Math.round((end - Date.now()) / 1000)); paintTimer(); if (!z.left) finishExam(); }, 500); }
    else if (z.timed && z.picked === null) { z.left = PACE; const end = Date.now() + PACE * 1000; tick = setInterval(() => { z.left = Math.max(0, Math.round((end - Date.now()) / 1000)); paintTimer(); if (!z.left) answer(-1); }, 250); }
    paintTimer();
  }
  function paintTimer() { const el = $('#timer'), z = S.quiz; if (!el || !z) return; el.textContent = z.mode === 'exam' ? mmss(z.left) : z.left + '秒'; if (z.mode === 'arcade' && z.game === 'ta' && el.dataset.b) el.textContent = '+5秒'; el.classList.toggle('hot', z.mode === 'exam' ? z.left <= 300 : z.left <= 10); }
  function lap() { const z = S.quiz; if (!z) return; z.spent[z.i] += (Date.now() - z.t0) / 1000; z.t0 = Date.now(); }
  function mkRec(q, disp, mode, sec) {
    const u = disp < 0 ? -1 : q.order[disp];
    const r = { t: Store.stamp(), s: q.s, c: q.c, u, ok: u === 0, m: mode };
    if (sec >= 1) r.d = Math.min(999, Math.round(sec));
    if (q.id) r.id = q.id; else { r.q = q.q; r.ch = q.ch; r.e = q.e; if (q.f) r.f = q.f; }
    return r;
  }
  /* ○×の記録:disp 1=○ 0=×。誤って「×」とした正解は u=-2、誤って「○」とした誤答はその選択肢の番号 */
  function oxRec(q, disp, sec) {
    const ok = disp >= 0 && (disp === 1) === (q.cand === 0), r = { t: Store.stamp(), s: q.s, c: q.c, u: ok ? 0 : q.cand === 0 ? -2 : q.cand, ok, m: 'x' };
    if (sec >= 1) r.d = Math.min(999, Math.round(sec));
    if (q.id) r.id = q.id; else { r.q = q.q; r.ch = q.ch; r.e = q.e; if (q.f) r.f = q.f; }
    return r;
  }
  function answer(disp) {
    const z = S.quiz; if (!z || z.picked !== null) return;
    clearInterval(tick); z.picked = disp;
    const q = z.qs[z.i];
    lap(); const r = mkRec(q, disp, q.re ? 's' : z.mode === 'review' ? 'r' : 'p', z.spent[z.i]); z.recs.push(r); Store.add(r); z.last = r;
    z.combo = r.ok ? z.combo + 1 : 0; z.maxCombo = Math.max(z.maxCombo, z.combo);
    if (!r.ok && (q.re || 0) < 2) requeue(q);
    render();
    const fb = $('#feedback'); if (fb && fb.scrollIntoView) fb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /* ゲーム(タイムアタック・サバイバル):解説は挟まず、正誤を一瞬見せて自動で次へ進む。間違えた問題は終了後に確認できる */
  function arcadeAnswer(disp) {
    const z = S.quiz; if (!z || z.picked !== null) return;
    z.picked = disp; lap(); const ta = z.game === 'ta', ox = z.game === 'ox', glob = ta || ox, q = z.qs[z.i];
    const r = ox ? oxRec(q, disp, z.spent[z.i]) : mkRec(q, disp, ta ? 't' : 'v', z.spent[z.i]); z.recs.push(r); Store.add(r); z.last = r; z.bonus = false;
    if (r.ok) { z.combo++; z.maxCombo = Math.max(z.maxCombo, z.combo); z.score += ta ? 100 + Math.min(200, 20 * (z.combo - 1)) : 1; if (ta && z.combo % 5 === 0) { z.end += 5000; z.bonus = true; } }
    else { z.combo = 0; if (!glob) z.lives--; }
    if (!glob) clearInterval(tick);
    render(); paintTimer();
    setTimeout(() => {
      if (S.quiz !== z) return;
      if ((!glob && z.lives <= 0) || (glob && Date.now() >= z.end)) return finishArcade();
      if (z.i + 1 >= z.qs.length) { const more = ox ? oxBatch() : arcadeBatch(); z.qs.push(...more); more.forEach(() => { z.spent.push(0); z.answers.push(null); }); }
      z.i++; z.picked = null; z.bonus = false; z.t0 = Date.now(); render(); window.scrollTo(0, 0); startTimer();
    }, r.ok ? 450 : ox ? 1100 : 1300);
  }
  function finishArcade() {
    const z = S.quiz; if (!z) return; clearInterval(tick); z.prevBest = bestScore(z.game);
    if (z.last) { z.last.gm = z.game; z.last.sc = z.score; Store.rev++; Store.saveLocal(); Store.dirty.add(dayKey(z.last.t / 10)); }
    finish();
  }
  /* 間違えた問題を、同じ回の3〜5問あとにもう一度出す(最大2回)。選択肢は並べ替える */
  function requeue(q) {
    const z = S.quiz, at = Math.min(z.qs.length, z.i + 4);
    z.qs.splice(at, 0, { ...q, order: shuffle([0, 1, 2, 3, 4]), re: (q.re || 0) + 1 }); z.spent.splice(at, 0, 0); z.answers.splice(at, 0, null);
  }
  function next() { const z = S.quiz; if (z.i + 1 >= z.qs.length) return finish(); z.i++; z.picked = null; z.shown = false; z.last = null; z.t0 = Date.now(); render(); window.scrollTo(0, 0); startTimer(); }
  function finish() { const z = S.quiz; clearInterval(tick); Store.flush(); S.result = { title: z.title, recs: z.recs, mode: z.mode, total: z.total, used: z.total ? z.total - z.left : 0, game: z.game, score: z.score, prevBest: z.prevBest, maxCombo: z.maxCombo }; S.quiz = null; go('result'); }
  function finishExam() { const z = S.quiz; if (!z) return; clearInterval(tick); lap(); z.qs.forEach((q, i) => { const r = mkRec(q, z.answers[i] === null ? -1 : z.answers[i], 'e', z.spent[i]); z.recs.push(r); Store.add(r); }); finish(); }

  /* ---------- 部品 ---------- */
  const chip = (s) => `<span class="chip ${CLS[s] || ''}">${esc(s)}</span>`;
  const figHtml = (f) => (f ? `<pre class="fig">${esc(f)}</pre>` : '');
  const qText = (t) => esc(t).replace(/\n/g, '<br>');
  function recItem(r, i) {
    const q = r.id ? BY_ID[r.id] : r; if (!q) return '';
    const ch = q.ch, body = ch.map((c, j) => `<li class="${j === 0 ? 'is-ok' : j === r.u ? 'is-ng' : ''}">${esc(c)}${j === 0 ? '<b>正解</b>' : ''}${j === r.u ? '<b>あなたの回答</b>' : ''}</li>`).join('');
    return `<details class="rec ${r.ok ? 'ok' : 'ng'}"><summary><span class="judge">${r.ok ? '○' : '×'}</span><span class="rec-q">${chip(r.s)}<span class="rec-cat">${esc(r.c)}</span>${r.d ? `<span class="rec-cat ${r.d > PACE ? 'slow' : ''}">${r.d}秒</span>` : ''}<span class="rec-t">${esc(q.q)}</span></span></summary>
      <div class="rec-body"><p class="q-text">${qText(q.q)}</p>${figHtml(q.fig || q.f)}<ul class="rec-ch">${body}</ul>${r.u === -1 ? '<p class="note">時間切れ・未回答</p>' : r.u === -2 ? '<p class="note">○×スピードで、正しい答えに「×」をつけました</p>' : ''}<div class="expl"><h4>解説</h4><p>${esc(q.e)}</p></div>${noteLink({ s: r.s, c: r.c, q: q.q, e: q.e, ch: q.ch })}</div></details>`;
  }
  function targetBar(ok, n) { return `<div class="bar target" role="img" aria-label="正答率${pct(ok, n)}%、目標${TARGET}%"><i style="width:${pct(ok, n)}%"></i><u style="left:${TARGET}%"></u></div>`; }
  function scoreBar(ok, n) { return `<div class="bar" role="img" aria-label="正答率${pct(ok, n)}%"><i style="width:${pct(ok, n)}%"></i></div>`; }
  function bySubj(recs) { return SUBJ.map((s) => { const rs = recs.filter((r) => r.s === s.k); return { s, n: rs.length, ok: rs.filter((r) => r.ok).length }; }).filter((x) => x.n); }

  /* ---------- 画面 ---------- */
  function vHome() {
    const now = new Date(), today = Store.days[dayKey(now)] || [], all = Store.all(), tk = today.filter((r) => r.ok).length, due = dueRecs().length, nu = newUnseen().length, ov = overall(), lm = latestMap(), unseenN = LIVE.filter((b) => !lm.has(b.id)).length, lv = xpInfo(), ms = missions(), pm = prevMastery(), ft = feature();
    const strip = []; const d = new Date(); d.setDate(d.getDate() - 13);
    for (let i = 0; i < 14; i++) { const k = dayKey(d), n = (Store.days[k] || []).length; strip.push(`<i class="lv${n === 0 ? 0 : n < 10 ? 1 : n < 30 ? 2 : 3}" title="${dayLabel(k)} ${n}問"></i>`); d.setDate(d.getDate() + 1); }
    const C = 2 * Math.PI * 42, prog = Math.min(1, today.length / P.goal), left = Math.max(0, P.goal - today.length);
    const memo = !all.length ? '右下の「+」を押すと、5教科からおすすめの20問が始まります。教科のカードから分野を選んで解くこともできます。'
      : `${due ? `きょう復習する問題が${due}問あります。` : 'きょう復習する問題はありません。'}${left ? `目標まであと${left}問。` : 'きょうの目標は達成です。'}右下の「+」で、${due ? '復習と新しい問題を混ぜた' : '習得率の低い教科を中心にした'}20問を始められます。`;
    const card = (s) => {
      const m = mastery(s.k), cats = catsOf(s.k), nb = LIVE.filter((b) => b.s === s.k).length;
      return `<section class="card ${s.cls}"><button class="card-head subject-head" data-act="setup" data-s="${s.k}" aria-label="${s.k}の出題設定へ">${IC[s.k]}<b>${s.k}</b><span class="count">${nb ? nb + '問' : '自動生成'}${IC.chev}</span></button>
        <div class="tiles"><button class="tile rate" data-act="setup" data-s="${s.k}"><b>${m.p}%</b><small>習得 ${m.got}/${m.tot}</small></button>${cats.map(([c, n]) => `<button class="tile" data-act="setup" data-s="${s.k}" data-c="${esc(c)}"><span>${esc(c)}</span><small>${n === '∞' ? '自動生成' : n + '問'}</small></button>`).join('')}</div></section>`;
    };
    return `<div class="topbar"><button class="round" data-act="go" data-v="settings" aria-label="設定を開く">${IC.menu}</button><div class="statpill"><span><b>${streak()}</b>日連続</span><span><b>${all.length}</b>問</span></div></div>
    <section class="hero"><p class="hero-label">SCOA-A ${EDITION}年度版 ${SEASON} きょうの学習</p>
      <div class="hero-row"><div class="ring" role="img" aria-label="きょう${today.length}問、目標${P.goal}問"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="ring-bg"/><circle cx="50" cy="50" r="42" class="ring-fg" stroke-dasharray="${(C * prog).toFixed(1)} ${C.toFixed(1)}"/></svg><div class="ring-in"><b>${today.length}</b><span>/ ${P.goal}問</span></div></div>
        <dl class="hero-meta"><div><dt>習得率</dt><dd><b>${ov}%</b><small>目安 ${TARGET}%</small></dd></div><div><dt>きょうの復習</dt><dd><b>${due}</b><small>問</small></dd></div><div><dt>きょうの正答率</dt><dd><b>${today.length ? pct(tk, today.length) + '%' : '—'}</b></dd></div></dl></div>
      <div class="strip" aria-label="直近14日の学習量">${strip.join('')}</div><p class="hero-date">${dayLabel(dayKey(now))} ${pad(now.getHours())}:${pad(now.getMinutes())}</p></section>
    <section class="memo"><p>${memo}</p><small>${SEASON}・未回答の固定問題 ${unseenN}問/習得率は直近で正解できている割合${P.prev ? '' : `/第1弾の到達 ${pm.p}%(復習は続きます)`}</small></section>
    <div class="actions duo"><button class="action" data-act="quick5"><b>サクッと5問</b><small>約3分。すきま時間に</small></button>${ft ? `<button class="action feat" data-act="feat"><b>きょうの特集</b><small>${esc(ft.c)}(${ft.s})${ft.un ? `・未回答${ft.un}問` : ''}</small></button>` : ''}</div>
    <section class="play"><div class="lv"><div class="lv-badge"><small>Lv</small><b>${lv.L}</b></div><div class="lv-main"><b>${lv.title}</b><small>${lv.xp} XP・次のレベルまで${lv.nxt - lv.xp}</small><div class="bar"><i style="width:${pct(lv.xp - lv.cur, lv.nxt - lv.cur)}%"></i></div></div></div>
      <ul class="missions" aria-label="きょうのミッション">${ms.map((m) => `<li class="${m.v >= m.n ? 'done' : ''}"><i></i><span>${m.l}</span><small>${m.n > 1 ? `${m.v} / ${m.n}` : m.v ? '達成' : ''}</small></li>`).join('')}</ul>
      <div class="games">${['ta', 'sv', 'ox'].map((k) => `<button class="game game-${k}" data-act="${k}"><b>${GAME[k].n}</b><small>${bestScore(k) ? `ベスト ${bestScore(k)}${GAME[k].u}` : 'まだ記録なし'}</small></button>`).join('')}</div></section>
    ${nu || due ? `<div class="actions">${due ? `<button class="action" data-act="redo-due" data-s=""><b>きょうの復習をはじめる</b><small>間隔をあけて出し直す${due}問(最大30問ずつ)</small></button>` : ''}${nu ? `<button class="action" data-act="newq"><b>新着問題を解く <span class="chip new">NEW</span></b><small>${dayLabel(LATEST)}の更新で追加・未回答の${nu}問</small></button>` : ''}</div>` : ''}
    ${SUBJ.map(card).join('')}
    <div class="actions"><button class="action" data-act="go" data-v="notes"><b>苦手克服ノート(歴史・理科)</b><small>流れのまとめ・年表・一問一答・公式計算・遺伝の交配表</small></button><button class="action" data-act="examintro"><b>模擬試験</b><small>120問・60分。5教科を本番の配分で</small></button></div>`;
  }
  function vSetup() {
    const u = S.setup, cats = catsOf(u.s), st = LIVE.filter((b) => b.s === u.s).length, hasGen = (GEN[u.s] || []).length;
    const seg = (name, val, items) => `<div class="seg" role="group">${items.map(([v, l]) => `<button class="${String(val) === String(v) ? 'on' : ''}" data-act="set" data-k="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
    return `<header class="top sub"><button class="back" data-act="go" data-v="home" aria-label="ホームへ戻る">←</button><div><p class="eyebrow">${chip(u.s)}</p><h1>${u.s}の出題設定</h1></div></header>
    <p class="lead">固定問題${st}問${hasGen ? '+ 数値が毎回変わる自動生成問題' : ''}。本番は${SUBJ.find((x) => x.k === u.s).n}問前後が出題されます。</p>
    <h3>分野 <small>(選ばなければ全分野)</small></h3>
    <div class="cats">${cats.map(([c, n]) => `<button class="cat ${u.cats.includes(c) ? 'on' : ''}" data-act="cat" data-c="${esc(c)}">${esc(c)}<small>${n}</small></button>`).join('')}</div>
    <h3>問題数</h3>${seg('n', u.n, [[5, '5問'], [10, '10問'], [20, '20問'], [30, '30問']])}
    <h3>出題順</h3>${seg('order', u.order, [['new', '未出題を優先'], ['weak', '苦手を優先'], ['rand', 'ランダム']])}
    <h3>タイマー</h3>${seg('timed', u.timed ? 1 : 0, [[0, 'なし'], [1, '本番ペース(1問30秒)']])}
    ${S.msg ? `<p class="msg">${esc(S.msg)}</p>` : ''}
    <div class="sticky"><button class="primary" data-act="start">${u.n}問をはじめる</button></div>`;
  }
  function vQuiz() {
    const z = S.quiz, q = z.qs[z.i], exam = z.mode === 'exam', arc = z.mode === 'arcade', done = z.picked !== null, sel = exam ? z.answers[z.i] : z.picked;
    const choices = q.order.map((orig, d) => {
      let cls = '';
      if (exam) cls = sel === d ? 'sel' : '';
      else if (done) cls = orig === 0 ? 'ok' : sel === d ? 'ng' : 'dim';
      return `<button class="choice ${cls}" data-act="pick" data-d="${d}" ${!exam && done ? 'disabled' : ''}><span class="oval">${MARK[d]}</span><span class="c-text">${esc(q.ch[orig])}</span></button>`;
    }).join('');
    const isOx = arc && z.game === 'ox';
    const oxUi = isOx ? `<section class="ox-cand"><small>この答えは正しい?</small><b>${esc(q.ch[q.cand])}</b>${done && z.last && !z.last.ok ? `<span>正解:${esc(q.ch[0])}</span>` : ''}</section><div class="ox-btns">${[[1, '○', '正しい'], [0, '×', '違う']].map(([v, m, l]) => { const right = (v === 1) === (q.cand === 0); return `<button class="ox-b ox-${v ? 'o' : 'x'} ${done ? (right ? 'ok' : z.picked === v ? 'ng' : 'dim') : ''}" data-act="pick" data-d="${v}" ${done ? 'disabled' : ''}><b>${m}</b><small>${l}</small></button>`; }).join('')}</div>` : '';
    const ok = done && z.picked >= 0 && q.order[z.picked] === 0;
    const requeued = done && !ok && (q.re || 0) < 2, guessed = z.last && z.last.g;
    const fb = !exam && !arc && done ? `<section id="feedback" class="feedback ${ok ? 'ok' : 'ng'}"><p class="verdict">${ok ? '○ 正解' : z.picked < 0 ? '× 時間切れ' : '× 不正解'}</p><p class="ans">正解:${MARK[q.order.indexOf(0)]} ${esc(q.ch[0])}</p><div class="expl"><h4>解説</h4><p>${esc(q.e)}</p></div>${noteLink(q)}
      ${requeued ? '<p class="hint">解説を読んだら、数問あとにもう一度出します。答えを見ずに思い出せるか試してください。</p>' : ''}
      ${ok ? `<button class="sure ${guessed ? 'on' : ''}" data-act="guess" aria-pressed="${guessed ? 'true' : 'false'}">${guessed ? '復習に回しました(押すと取り消し)' : '自信がなかった・勘で当たった → 復習に回す'}</button>` : ''}</section>` : '';
    const hide = !exam && !arc && !done && P.recall && !z.shown;
    const answered = z.answers.filter((a) => a !== null).length;
    const foot = exam
      ? `<div class="sticky two"><button class="ghost" data-act="prev" ${z.i === 0 ? 'disabled' : ''}>前へ</button>${z.i + 1 < z.qs.length ? '<button class="primary" data-act="enext">次へ</button>' : `<button class="primary" data-act="grade">${S.confirm === 'grade' ? 'もう一度押して採点' : '採点する'}</button>`}</div>`
      : done && !arc ? `<div class="sticky"><button class="primary" data-act="next">${z.i + 1 < z.qs.length ? '次の問題へ' : '結果を見る'}</button></div>` : '';
    return `<header class="quizbar"><button class="back" data-act="quit" aria-label="中断する">${S.confirm === 'quit' ? '中断する?' : '×'}</button>
      ${arc ? `<div class="hud"><span class="hud-score"><b>${z.score}</b><small>${z.game === 'ta' ? '点' : '問正解'}</small></span>${z.game === 'sv' ? `<span class="lives" aria-label="残り${z.lives}回">${[0, 1, 2].map((i) => `<i class="${i < z.lives ? 'on' : ''}"></i>`).join('')}</span>` : ''}${z.combo >= 2 ? `<span class="combo">${z.combo}連続</span>` : ''}${z.bonus ? '<span class="combo bonus">+5秒</span>' : ''}</div>`
      : `<div class="progress"><span>${z.i + 1}<small> / ${z.qs.length}</small>${!exam && z.combo >= 3 ? `<em class="combo">${z.combo}連続正解</em>` : ''}</span><div class="bar"><i style="width:${((z.i + (done ? 1 : 0)) / z.qs.length) * 100}%"></i></div></div>`}
      ${exam || z.timed ? `<span id="timer" class="timer">${exam ? mmss(z.left) : z.left + '秒'}</span>` : '<span class="timer off"></span>'}</header>
    ${exam ? `<p class="exam-info"><span>回答済み ${answered} / ${z.qs.length}</span><span><button class="link" data-act="grid">${z.open ? '一覧を閉じる' : '問題一覧'}</button><button class="link" data-act="grade">${S.confirm === 'grade' ? 'もう一度押して採点' : '終了して採点'}</button></span></p>${z.open ? `<div class="grid">${z.qs.map((_, i) => `<button class="${i === z.i ? 'cur' : ''} ${z.answers[i] !== null ? 'done' : ''}" data-act="jump" data-i="${i}" aria-label="${i + 1}問目${z.answers[i] !== null ? '(回答済み)' : '(未回答)'}">${i + 1}</button>`).join('')}</div>` : ''}` : ''}
    <article class="question"><p class="q-meta">${chip(q.s)}<span>${esc(q.c)}</span>${q.nw ? '<span class="chip new">NEW</span>' : ''}${q.re ? '<span class="chip again">もう一度</span>' : ''}</p><p class="q-text">${qText(q.q)}</p>${figHtml(q.f)}</article>
    ${isOx ? oxUi : hide ? '<div class="recall"><p>まず選択肢を見ずに、答えを頭の中で思い浮かべてください。</p><button class="ghost wide" data-act="show">思い浮かべた → 選択肢を表示</button></div>' : `<div class="choices">${choices}</div>`}${fb}${foot}`;
  }
  function vResult() {
    const r = S.result, ok = r.recs.filter((x) => x.ok).length, n = r.recs.length, ng = n - ok, bs = bySubj(r.recs), tm = r.recs.filter((x) => x.d), avg = tm.length ? Math.round(tm.reduce((a, x) => a + x.d, 0) / tm.length) : 0, slow = tm.filter((x) => x.d > PACE).length, need = Math.ceil((n * TARGET) / 100), skip = r.recs.filter((x) => x.u < 0).length, low = bs.filter((x) => pct(x.ok, x.n) < TARGET);
    const g = r.game ? GAME[r.game] : null, isNew = g && r.score > (r.prevBest || 0), xp = r.recs.reduce((a, x) => a + xpOf(x), 0), lv = xpInfo();
    return `<header class="top"><p class="eyebrow">${esc(r.title)}</p><h1>結果</h1></header>
    ${g ? `<section class="hero game-${r.game} endcard"><p class="hero-label">${g.n}</p><div class="hero-num"><b>${r.score}</b><span>${g.u}</span></div><p class="hero-date">${isNew ? '自己ベスト更新!' : `自己ベスト ${r.prevBest}${g.u}`}・最大${r.maxCombo}連続正解</p></section>` : ''}
    <p class="xpline"><b>+${xp} XP</b><span>Lv${lv.L} ${lv.title}・次のレベルまで${lv.nxt - lv.xp} XP</span></p>
    <section class="score"><div class="score-num"><b>${ok}</b><span>/ ${n}問 正解</span></div>${r.mode === 'exam' ? `<p class="verdict-line ${pct(ok, n) >= TARGET ? 'ok' : 'ng'}">${pct(ok, n) >= TARGET ? `目標の8割(${need}問)に到達しました` : `目標の8割(${need}問)まであと${need - ok}問`}</p>` : ''}<p class="score-rate">正答率 ${pct(ok, n)}%${avg ? `・1問あたり平均${avg}秒(本番の目安は30秒)${slow ? `・30秒を超えた問題 ${slow}問` : ''}` : ''}</p>${r.mode === 'exam' ? targetBar(ok, n) : scoreBar(ok, n)}</section>
    ${r.mode === 'exam' ? `<ul class="tips">${skip ? `<li>未回答が${skip}問ありました。誤答で減点はないので、残り1分になったら空欄をすべて埋めてください。</li>` : ''}${r.total && !skip && r.used < r.total * 0.85 ? `<li>${Math.round(r.used / 60)}分で終えています。余った時間は、飛ばした問題と計算問題の見直しに使えます。</li>` : ''}${slow ? `<li>30秒を超えた問題が${slow}問。迷ったら印をつけて飛ばし、最後に戻る練習をしましょう(「問題一覧」から戻れます)。</li>` : ''}${low.length ? `<li>8割に届いていない教科:${low.map((x) => `${x.s.k}(${pct(x.ok, x.n)}%)`).join('、')}。この教科を優先して復習すると、得点が伸びやすくなります。</li>` : ''}</ul>` : ''}
    ${bs.length > 1 ? `<table class="tbl"><thead><tr><th>教科</th><th>正解</th><th>正答率</th></tr></thead><tbody>${bs.map((x) => `<tr><td>${chip(x.s.k)}</td><td>${x.ok} / ${x.n}</td><td>${pct(x.ok, x.n)}%</td></tr>`).join('')}</tbody></table>` : ''}
    <div class="actions">${ng ? `<button class="action" data-act="retry-result"><b>間違えた${ng}問を解き直す</b><small>正解するまで繰り返すのが近道です</small></button>` : ''}${g ? `<button class="action" data-act="${r.game}"><b>もう一度 ${g.n}</b><small>${g.d}</small></button>` : ''}<button class="action" data-act="go" data-v="home"><b>ホームへ戻る</b><small>この結果はきょうの履歴に保存済みです</small></button></div>
    <h2>解答と解説</h2><div class="recs">${r.recs.map(recItem).join('')}</div>`;
  }
  function vHistory() {
    const keys = Object.keys(Store.days).filter((k) => Store.days[k].length).sort().reverse();
    if (!keys.length) return `<header class="top"><p class="eyebrow">日ごとの記録</p><h1>履歴</h1></header><div class="empty"><p>まだ履歴がありません。</p><p>問題を解くと、その日の記録がここに並び、いつでも解き直せます。</p><button class="primary" data-act="go" data-v="home">教科を選んではじめる</button></div>`;
    return `<header class="top"><p class="eyebrow">日ごとの記録</p><h1>履歴</h1></header>
    <div class="days">${keys.map((k) => { const rs = Store.days[k], ok = rs.filter((r) => r.ok).length; return `<button class="day" data-act="day" data-k="${k}"><span class="day-date">${dayLabel(k)}<small>${k.slice(0, 4)}年</small></span><span class="day-main"><b>${rs.length}問</b><span class="day-chips">${bySubj(rs).map((x) => `<span class="chip ${x.s.cls}">${x.s.k} ${x.n}</span>`).join('')}</span>${scoreBar(ok, rs.length)}</span><span class="s-rate">${pct(ok, rs.length)}<small>%</small></span></button>`; }).join('')}</div>`;
  }
  function vDay() {
    const k = S.day, all = Store.days[k] || [], rs = all.filter((r) => !S.dayFilter || r.s === S.dayFilter), ok = rs.filter((r) => r.ok).length, ng = rs.length - ok;
    const subs = bySubj(all);
    return `<header class="top sub"><button class="back" data-act="go" data-v="history" aria-label="履歴へ戻る">←</button><div><p class="eyebrow">${k.slice(0, 4)}年の履歴</p><h1>${dayLabel(k)}</h1></div></header>
    <div class="cats">${[['', 'すべて']].concat(subs.map((x) => [x.s.k, x.s.k])).map(([v, l]) => `<button class="cat ${S.dayFilter === v ? 'on' : ''}" data-act="dayfilter" data-s="${v}">${l}</button>`).join('')}</div>
    <section class="score small"><div class="score-num"><b>${ok}</b><span>/ ${rs.length}問 正解(${pct(ok, rs.length)}%)</span></div>${scoreBar(ok, rs.length)}</section>
    <div class="actions"><button class="action" data-act="redo-day" data-w="ng" ${ng ? '' : 'disabled'}><b>間違えた${ng}問を解き直す</b><small>この日の×だけをもう一度</small></button><button class="action" data-act="redo-day" data-w="all"><b>この日の全${rs.length}問を解き直す</b><small>同じ問題を、選択肢の並びを変えて出題</small></button></div>
    <h2>解いた問題</h2><div class="recs">${rs.slice().reverse().map(recItem).join('')}</div>`;
  }
  function vReview() {
    const due = dueRecs(), weak = weakRecs(), cs = weakCats(), sg = stages(), tot = sg.reduce((a, b) => a + b, 0) || 1, head = `<header class="top"><p class="eyebrow">忘れかけた頃に、思い出して解く</p><h1>復習</h1></header>`;
    const names = ['未学習', '学習中', '定着中', '定着'];
    const stageBox = `<section class="score"><p class="score-rate">固定問題${tot}問の定着の段階</p><div class="stagebar" role="img" aria-label="${names.map((n, i) => `${n}${sg[i]}問`).join('、')}">${sg.map((v, i) => (v ? `<i class="st${i}" style="flex:${v}"></i>` : '')).join('')}</div><ul class="legend">${names.map((n, i) => `<li><i class="st${i}"></i>${n}<b>${sg[i]}</b></li>`).join('')}</ul><p class="score-rate">「定着」は、日をあけて3回続けて正解できた問題です。勘で当たった問題と、間違えた当日の解き直しは数えません。</p></section>`;
    if (!Store.all().length) return `${head}<div class="empty"><p>まだ復習する問題がありません。</p><p>解いた問題は自動でここに回ります。間違えた問題はその場でもう一度、さらに翌日・3日後・7日後…と間隔をあけて出題します。</p><button class="primary" data-act="quick">おすすめの20問をはじめる</button></div>`;
    return `${head}
    <div class="actions"><button class="action" data-act="redo-due" data-s="" ${due.length ? '' : 'disabled'}><b>きょうの復習 ${due.length}問</b><small>${due.length ? `全教科まとめて(${Math.min(30, due.length)}問を出題)` : 'きょうの分は終わりました'}</small></button></div>
    ${stageBox}
    <div class="subjects">${SUBJ.map((x) => { const n = due.filter((r) => r.s === x.k).length, m = mastery(x.k); return `<button class="subject ${x.cls}" data-act="redo-due" data-s="${x.k}" ${n ? '' : 'disabled'}>${IC[x.k]}<span class="s-main"><b>${x.k}</b><small>習得 ${m.got} / ${m.tot}(${m.p}%)</small>${scoreBar(m.got, m.tot)}</span><span class="s-rate">${n}<small>問</small></span></button>`; }).join('')}</div>
    <h2>弱点分野</h2>
    ${cs.length ? `<div class="subjects">${cs.map((o) => `<button class="subject ${CLS[o.s]}" data-act="weakcat" data-s="${o.s}" data-c="${esc(o.c)}">${IC[o.s]}<span class="s-main"><b>${esc(o.c)}</b><small>${o.s}・${o.n}問回答${o.tn ? `・平均${Math.round(o.t / o.tn)}秒` : ''}・タップで10問</small>${scoreBar(o.ok, o.n)}</span><span class="s-rate">${pct(o.ok, o.n)}<small>%</small></span></button>`).join('')}</div>` : '<p class="lead">4問以上解いた分野のうち、正答率が80%未満のものがここに並びます。いまは該当なしです。</p>'}
    <h2>まだ定着していない問題</h2>${weak.length ? `<div class="recs">${weak.sort((a, b) => b.t - a.t).slice(0, 30).map(recItem).join('')}</div>` : '<p class="lead">学習中の問題はありません。</p>'}`;
  }
  function vExamIntro() {
    const runs = examRuns().slice(-6).reverse();
    return `<header class="top sub"><button class="back" data-act="go" data-v="home" aria-label="ホームへ戻る">←</button><div><p class="eyebrow">本番形式で力を測る</p><h1>模擬試験</h1></div></header>
    <p class="lead">途中では正誤を表示せず、採点後に全問の解答と解説を確認できます。目標は正答率${TARGET}%です。</p>
    <div class="actions"><button class="action" data-act="exam"><b>本番形式 120問・60分</b><small>言語20・数理25・論理25・常識25・英語25。週に1回が目安</small></button>
      <button class="action" data-act="miniexam"><b>ミニ模試 30問・15分</b><small>本番と同じ比率とペース。すきま時間に時間配分を練習</small></button></div>
    <h2>これまでの成績</h2>
    ${runs.length ? `<div class="recs">${runs.map((x) => `<div class="upd"><b>${dayLabel(dayKey(x.t / 10))}<small>${x.n >= 100 ? '本番形式' : 'ミニ模試'}・${x.ok} / ${x.n}問${x.skip ? `・未回答${x.skip}` : ''}</small></b>${targetBar(x.ok, x.n)}<small>正答率 ${pct(x.ok, x.n)}%${pct(x.ok, x.n) >= TARGET ? '・目標到達' : `・目標まであと${Math.ceil((x.n * TARGET) / 100) - x.ok}問`}</small></div>`).join('')}</div>` : '<p class="lead">まだ模擬試験を受けていません。まずはミニ模試で、1問30秒のペースを体験してみましょう。</p>'}
    <h2>当日に8割を取るために</h2>
    <ul class="tips"><li>1問30秒が目安。20秒考えて手が止まったら、印をつけて次へ進む。</li><li>全120問に一度は目を通す。後半に解ける問題を残したまま終わるのが、いちばんの失点です。</li><li>誤答で減点はないので、最後の1分で空欄をすべて埋める。</li><li>計算問題は選択肢を先に見る。概算や一の位だけで絞れることがあります。</li></ul>`;
  }
  function vSettings() {
    const where = Store.status === 'cloud' ? 'アカウントとこの端末の両方に保存中。別の端末で開いても同じ履歴を使えます。' : Store.status === 'clouderr' ? 'アカウントへの保存に失敗しました。履歴はこの端末には保存されています。' : 'この端末のブラウザに保存中。ブラウザのデータを消去すると履歴も消えるため、ときどきバックアップを取ってください。';
    return `<header class="top"><p class="eyebrow">データと出題について</p><h1>設定</h1></header>
    <h2>1日の目標</h2><div class="seg" role="group">${[30, 50, 100, 150].map((v) => `<button class="${P.goal === v ? 'on' : ''}" data-act="set" data-k="goal" data-v="${v}">${v}問</button>`).join('')}</div>
    <p class="lead">ホームの輪がこの問題数で1周します。習得率の目安${TARGET}%は「本番で8割」を見据えた学習の目標で、実際の合格ラインは受験先によって異なります。</p>
    <h2>思い出してから選ぶ</h2><div class="seg" role="group">${[[0, 'オフ'], [1, 'オン']].map(([v, l]) => `<button class="${(P.recall ? 1 : 0) === v ? 'on' : ''}" data-act="set" data-k="recall" data-v="${v}">${l}</button>`).join('')}</div>
    <p class="lead">オンにすると、練習と復習では最初に選択肢を隠し、答えを思い浮かべてから表示します。選択肢から選ぶより手間はかかりますが、記憶に残りやすくなります。模擬試験には影響しません。</p>
    <h2>出題する問題</h2><div class="seg" role="group">${[[0, `${SEASON}だけ`], [1, '第1弾も'], [2, '旧版も']].map(([v, l]) => `<button class="${(P.old ? 2 : P.prev ? 1 : 0) === v ? 'on' : ''}" data-act="set" data-k="ed" data-v="${v}">${l}</button>`).join('')}</div>
    <p class="lead">${SEASON}(${BANK.filter((b) => b.ed === '2027s2').length}問)は、第1弾と答えが重ならない新しい問題セットです。第1弾(${BANK.filter((b) => b.prev).length}問、到達${prevMastery().p}%)は新しく出題しませんが、解いた問題の復習は続きます。「第1弾も」「旧版も」にすると、新規出題と習得率の対象に戻ります。旧版(2026年版、${BANK.filter((b) => b.old).length}問)は「旧版も」のときだけ復習します。</p>
    <h2>履歴の保存先</h2><p class="lead">${where}</p>
    <h2>バックアップ</h2>
    <p class="lead">履歴をテキストにして書き出します。メモアプリなどに貼り付けて保管してください。</p>
    <button class="ghost wide" data-act="export">履歴を書き出す</button>
    <label class="field" for="io">書き出したテキスト / 読み込むテキスト</label>
    <textarea id="io" rows="4" placeholder="ここに書き出されます。読み込むときは、保管したテキストを貼り付けてください。"></textarea>
    <div class="row"><button class="ghost" data-act="copy">コピー</button><button class="ghost" data-act="import">貼り付けたテキストを読み込む</button></div>
    ${S.msg ? `<p class="msg">${esc(S.msg)}</p>` : ''}
    <h2>履歴の消去</h2><button class="danger wide" data-act="wipe">${S.confirm === 'wipe' ? 'もう一度押すとすべて消去します' : 'すべての履歴を消去する'}</button>
    <h2>問題データの更新</h2>
    <p class="lead">約3週間ごとに、最新の時事や出題傾向に合わせて問題を追加・入れ替えます。内容が古くなった問題は出題を止めますが、解いた履歴は残ります。</p>
    ${UPD.length ? `<div class="recs">${UPD.slice().reverse().slice(0, 8).map((u) => `<div class="upd"><b>${dayLabel(u.date)}<small>${u.date.slice(0, 4)}年</small></b><p>${esc(u.note || '')}</p><small>追加${(u.add || []).length}問${(u.retire || []).length ? '・出題停止' + u.retire.length + '問' : ''}</small></div>`).join('')}</div>` : '<p class="lead">まだ更新はありません。</p>'}
    <h2>この学習のしくみ</h2>
    <p class="lead">定着を高めるために、学習研究で効果が繰り返し確認されている方法を取り入れています。</p>
    <ul class="tips"><li><b>思い出す練習</b>:読み返すより、問題を解いて思い出すほうが長く覚えていられます(テスト効果)。</li><li><b>間隔をあけた復習</b>:同じ日にまとめて繰り返すより、日をあけて繰り返すほうが定着します(分散学習)。</li><li><b>できるまで解き直す</b>:間違えた問題は同じ回の数問あとに再出題し、正解できるまで戻ってきます。</li><li><b>種類を混ぜて解く</b>:「きょうのメニュー」は教科と分野を混ぜて出題します(交互学習)。</li><li><b>勘の正解を数えない</b>:自信がなかった正解は復習に回し、定着に数えません。</li></ul>
    <p class="lead">復習の間隔(1・3・7・21日など)や目標${TARGET}%という数値そのものは、このアプリで決めた目安です。</p>
    <h2>SCOA-A の出題について</h2>
    <p class="lead">5分野・120問を60分で解く五肢択一の試験です。1問あたり約30秒。内容は中学〜高校の基礎ですが範囲が広く、速く正確に解く力が問われます。下の配分は参考書などで一般的とされるもので、実施先により異なる場合があります。</p>
    <table class="tbl"><thead><tr><th>教科</th><th>目安</th><th>収録</th></tr></thead><tbody>${SUBJ.map((s) => `<tr><td>${chip(s.k)}</td><td>${s.n}問</td><td>${LIVE.filter((b) => b.s === s.k).length}問${(GEN[s.k] || []).length ? ' + 自動生成' + GEN[s.k].length + '種' : ''}</td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------- 苦手克服ノート(歴史・理科):まとめ・年表・並べ替え・一問一答・公式計算・遺伝 ---------- */
  const NOTES = Array.isArray(window.SCOA_NOTES) ? window.SCOA_NOTES : [];
  const NOTE_BY = Object.fromEntries(NOTES.map((n) => [n.k, n]));
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const plain = (s) => String(s).replace(/\*\*/g, '');
  const yr = (y) => (y < 0 ? `前${-y}年` : `${y}年`);
  const CARD_KEY = 'scoa-a.cards'; let CK = {};
  try { CK = JSON.parse(localStorage.getItem(CARD_KEY) || '{}') || {}; } catch (e) { CK = {}; }
  const saveCK = () => { try { localStorage.setItem(CARD_KEY, JSON.stringify(CK)); } catch (e) { /* 保存できなくても続ける */ } };
  const cardsOf = (n) => n.secs.flatMap((s, si) => s.cards.map(([f, b]) => ({ id: hash(n.k + '|' + f), f, b, si })));
  /* 問題文の年号(「前221年」「1945年」)を取り出す。「以前」「午前」は紀元前と見なさない */
  function yearsIn(t) {
    const out = [], re = /(紀元前|前)?(\d{1,4})年/g; let m;
    while ((m = re.exec(t))) { const pre = t[m.index - 1] || '', neg = m[1] === '紀元前' || (m[1] === '前' && !/[以午直年]/.test(pre)); const y = neg ? -m[2] : +m[2]; if (y < 0 || y >= 50) out.push(y); }
    return out;
  }
  /* 問題に最も関係するまとめの節を探す:年号が時代の範囲に入るか、正解の語が節に出てくるか、キーワードが問題文にあるか */
  function secFor(n, q) {
    const ys = yearsIn(q.q).concat(yearsIn(q.e || '')), ans = q.ch && q.ch[0] ? String(q.ch[0]) : ''; let best = -1, bs = 0;
    n.secs.forEach((s, i) => {
      let sc = 0;
      if (s.y && ys.length) { if (ys[0] >= s.y[0] && ys[0] <= s.y[1]) sc += 10; else if (ys.some((y) => y >= s.y[0] && y <= s.y[1])) sc += 4; }
      const body = plain(s.t + (s.flow || '') + s.pts.join('') + s.cards.map((c) => c.join('')).join(''));
      if (ans.length >= 2 && body.includes(ans)) sc += 6;
      (s.kw || []).forEach((k) => { if (q.q.includes(k)) sc += 2; });
      if (sc > bs) { bs = sc; best = i; }
    });
    return best;
  }
  const noteFor = (q) => { if (!q || q.s !== '常識') return null; const n = NOTES.find((x) => x.cat === q.c); if (!n) return null; const si = secFor(n, q); return si < 0 ? null : { n, si }; };
  const noteLink = (q) => { const t = noteFor(q); return t ? `<button class="nb-link" data-act="sheet" data-k="${esc(t.n.k)}" data-i="${t.si}">${IC.book}<span>ノートで「${esc(t.n.secs[t.si].t)}」を確認</span></button>` : ''; };
  let secCache = { live: null, map: {} };
  function secQs(n, si) {
    if (secCache.live !== LIVE) secCache = { live: LIVE, map: {} };
    if (!secCache.map[n.k]) { const m = n.secs.map(() => []); LIVE.filter((b) => b.s === '常識' && b.c === n.cat).forEach((b) => { const i = secFor(n, b); if (i >= 0) m[i].push(b); }); secCache.map[n.k] = m; }
    return secCache.map[n.k][si] || [];
  }
  function noteAcc(n) { const rs = Store.all().filter((r) => r.s === '常識' && r.c === n.cat); return { n: rs.length, ok: rs.filter((r) => r.ok).length }; }
  const FIG = {
    earth: `<figure class="nb-fig"><svg viewBox="0 0 300 132" role="img" aria-label="地球の内部構造:外側から地殻、マントル、外核(液体)、内核"><circle cx="66" cy="66" r="62" class="e-crust"/><circle cx="66" cy="66" r="58" class="e-mantle"/><circle cx="66" cy="66" r="32" class="e-outer"/><circle cx="66" cy="66" r="15" class="e-inner"/>
      <g class="e-lead"><path d="M118 32H150"/><path d="M108 56H150"/><path d="M90 80H150"/><path d="M74 104H150" transform="translate(0 0)"/></g>
      <g class="e-txt"><text x="156" y="36">地殻(固体・とても薄い)</text><text x="156" y="60">マントル(固体)</text><text x="156" y="84">外核(液体)</text><text x="156" y="108">内核(固体)</text></g></svg></figure>`,
  };

  function newNote(k, si) { const n = NOTE_BY[k]; return { k, tab: 'sum', open: si >= 0 ? si : -1, hide: '', rev: new Set(), ord: null, deck: null, scope: 'todo', fx: -1, tg: '', vals: {}, res: '', g1: 'Aa', g2: 'Aa', b1: 'AO', b2: 'BO', ordOk: 0, ordN: 0, n }; }
  function vNotes() {
    const row = (n) => {
      const a = noteAcc(n), cs = cardsOf(n), kn = cs.filter((c) => CK[c.id]).length, weak = a.n >= 4 && pct(a.ok, a.n) < TARGET;
      const parts = [`まとめ${n.secs.length}`]; if (n.kind === 'hist') parts.push(`年表${n.secs.reduce((x, s) => x + (s.ev || []).length, 0)}`); if (n.fx) parts.push(`公式${n.fx.length}`); if (n.tools) parts.push('遺伝ツール'); parts.push(`カード 覚えた${kn}/${cs.length}`);
      return `<button class="subject gen" data-act="note" data-k="${esc(n.k)}">${n.kind === 'hist' ? IC.book : IC.flask}<span class="s-main"><b>${esc(n.k)}${weak ? ' <span class="chip again">苦手</span>' : ''}</b><small>${parts.join('・')}</small>${scoreBar(kn, cs.length)}</span><span class="s-rate">${a.n ? pct(a.ok, a.n) : '—'}<small>${a.n ? '%' : ''}</small></span></button>`;
    };
    return `<header class="top"><p class="eyebrow">歴史と理科を、流れと仕組みで理解する</p><h1>ノート</h1></header>
    <p class="lead">まとめを読む → 一問一答で思い出す → 問題を解く、の順がおすすめです。右の数字はその分野の問題の正答率、バーは一問一答で覚えたカードの割合です。</p>
    <h2>歴史</h2><div class="subjects">${NOTES.filter((n) => n.kind === 'hist').map(row).join('')}</div>
    <h2>理科</h2><div class="subjects">${NOTES.filter((n) => n.kind === 'sci').map(row).join('')}</div>
    <p class="lead small">問題の解説画面にある「ノートで確認」から、その問題に関係するまとめをすぐ開けます。</p>`;
  }
  function vNote() {
    const st = S.note, n = st.n, tabs = [['sum', 'まとめ']];
    if (n.kind === 'hist') tabs.push(['tl', '年表'], ['ord', '並べ替え']);
    if (n.fx) tabs.push(['fx', '公式計算']);
    if (n.tools) tabs.push(['gen', '遺伝']);
    tabs.push(['card', '一問一答']);
    const a = noteAcc(n);
    const body = { sum: noteSum, tl: noteTl, ord: noteOrd, fx: noteFx, gen: noteGen, card: noteCard }[st.tab](st, n);
    return `<header class="top sub"><button class="back" data-act="go" data-v="notes" aria-label="ノート一覧へ戻る">←</button><div><p class="eyebrow">ノート・常識${a.n ? `・正答率${pct(a.ok, a.n)}%` : ''}</p><h1>${esc(n.k)}</h1></div></header>
    <div class="seg nb-tabs" role="tablist">${tabs.map(([v, l]) => `<button role="tab" class="${st.tab === v ? 'on' : ''}" aria-selected="${st.tab === v}" data-act="ntab" data-v="${v}">${l}</button>`).join('')}</div>
    ${body}
    <div class="actions"><button class="action" data-act="notequiz"><b>${esc(n.k)}の問題を解く</b><small>苦手・未出題を優先して10問(${LIVE.filter((b) => b.s === '常識' && b.c === n.cat).length}問から)</small></button></div>`;
  }
  function noteSum(st, n) {
    const range = (s) => (s.y && s.y[0] > 0 ? `${s.y[0]}〜${s.y[1] >= 2026 ? '' : s.y[1] + '年'}` : '');
    return `<p class="lead">${md(n.lead)}</p>
    <div class="nb-secs">${n.secs.map((s, i) => { const qs = secQs(n, i); return `<details class="nb-sec" id="sec-${i}" ${st.open === i ? 'open' : ''}><summary><span class="nb-no">${i + 1}</span><span class="nb-t"><b>${esc(s.t)}</b>${range(s) ? `<small>${range(s)}</small>` : ''}</span>${IC.chev}</summary>
      <div class="nb-body">${s.flow ? `<div class="nb-flow"><h4>流れをつかむ</h4><p>${md(s.flow)}</p></div>` : ''}${s.fig ? FIG[s.fig] || '' : ''}
        <h4>押さえる要点</h4><ul class="nb-pts">${s.pts.map((p) => `<li>${md(p)}</li>`).join('')}</ul>
        ${qs.length ? `<button class="ghost wide" data-act="notesec" data-i="${i}">この範囲の問題を解く(${Math.min(10, qs.length)}問)</button>` : ''}</div></details>`; }).join('')}</div>
    ${n.tips ? `<h3>解くときのコツ</h3><ul class="tips">${n.tips.map((t) => `<li>${md(t)}</li>`).join('')}</ul>` : ''}`;
  }
  function noteTl(st, n) {
    const modes = [['', 'すべて表示'], ['year', '年を隠す'], ['ev', '出来事を隠す']];
    return `<p class="lead">${st.hide ? '隠れているところを思い出してからタップすると答えが出ます。' : '時代ごとの主な出来事です。「年を隠す」「出来事を隠す」で、思い出す練習ができます。'}</p>
    <div class="seg">${modes.map(([v, l]) => `<button class="${st.hide === v ? 'on' : ''}" data-act="tlhide" data-v="${v}">${l}</button>`).join('')}</div>
    ${n.secs.filter((s) => (s.ev || []).length).map((s) => { const i = n.secs.indexOf(s); return `<section class="nb-tl"><h3>${esc(s.t)}</h3><ol>${s.ev.map(([y, t], j) => { const key = i + '-' + j, open = !st.hide || st.rev.has(key), hy = st.hide === 'year' && !open, he = st.hide === 'ev' && !open; return `<li><button class="tl-row ${hy || he ? 'hid' : ''}" data-act="tlrev" data-key="${key}" ${st.hide && !open ? '' : 'disabled'}><span class="tl-y">${hy ? '?' : yr(y)}</span><span class="tl-t">${he ? 'タップで表示' : esc(t)}</span></button></li>`; }).join('')}</ol></section>`; }).join('')}`;
  }
  function newOrd(n) {
    const all = n.secs.flatMap((s) => s.ev || []).slice().sort((a, b) => a[0] - b[0]);
    for (let tries = 0; tries < 50; tries++) {
      const w = Math.min(all.length, 14), st = rnd(all.length - w + 1), win = shuffle(all.slice(st, st + w)), pick = [], ys = new Set();
      for (const e of win) { if (!ys.has(e[0])) { ys.add(e[0]); pick.push(e); } if (pick.length === 4) break; }
      if (pick.length === 4) return { items: shuffle(pick), picked: [] };
    }
    return { items: shuffle(all.slice(0, 4)), picked: [] };
  }
  function noteOrd(st, n) {
    if (!st.ord) st.ord = newOrd(n);
    const o = st.ord, done = o.picked.length === o.items.length;
    const sorted = o.items.slice().sort((a, b) => a[0] - b[0]), ok = done && o.picked.every((idx, k) => o.items[idx][0] === sorted[k][0]);
    return `<p class="lead">4つの出来事を、<b>古い順</b>にタップしてください。年号を覚えていなくても、原因と結果のつながりから並べられます。</p>
    <p class="nb-score">正解 ${st.ordOk} / ${st.ordN}</p>
    <div class="choices">${o.items.map(([y, t], idx) => { const k = o.picked.indexOf(idx); return `<button class="choice ${k >= 0 ? 'sel' : ''}" data-act="ordpick" data-i="${idx}" ${k >= 0 || done ? 'disabled' : ''}><span class="oval">${k >= 0 ? k + 1 : ''}</span><span class="c-text">${esc(t)}${done ? `<small class="tl-ans">${yr(y)}</small>` : ''}</span></button>`; }).join('')}</div>
    ${done ? `<section class="feedback ${ok ? 'ok' : 'ng'}"><p class="verdict">${ok ? '○ 正しい順番です' : '× 正しい順番はこちら'}</p><ol class="nb-pts">${sorted.map(([y, t]) => `<li><b>${yr(y)}</b> ${esc(t)}</li>`).join('')}</ol></section>
      <div class="sticky"><button class="primary" data-act="ordnext">次の問題</button></div>` : o.picked.length ? '<div class="row"><button class="ghost" data-act="ordundo">1つ戻す</button></div>' : ''}`;
  }
  function deckOf(st, n) { let cs = cardsOf(n); if (st.scope === 'todo') { const t = cs.filter((c) => !CK[c.id]); if (t.length) cs = t; } return { list: shuffle(cs), i: 0, show: false, done: 0 }; }
  function noteCard(st, n) {
    const cs = cardsOf(n), kn = cs.filter((c) => CK[c.id]).length;
    if (!st.deck) st.deck = deckOf(st, n);
    const d = st.deck, c = d.list[d.i];
    const head = `<section class="score"><p class="score-rate">覚えたカード ${kn} / ${cs.length}枚</p>${scoreBar(kn, cs.length)}</section>
    <div class="seg">${[['todo', 'まだ覚えていないカード'], ['all', 'すべてのカード']].map(([v, l]) => `<button class="${st.scope === v ? 'on' : ''}" data-act="cardscope" data-v="${v}">${l}</button>`).join('')}</div>`;
    if (!c) return `${head}<div class="empty"><p>このデッキは終わりです(${d.done}枚)。</p><p>「もう一度」にしたカードは、時間をおいてまた解くと定着します。</p><button class="primary" data-act="cardrestart">もう一度シャッフルして始める</button></div>`;
    return `${head}<section class="nb-card ${d.show ? 'flip' : ''}"><p class="eyebrow">${d.i + 1} / ${d.list.length}・${esc(n.secs[c.si].t)}${CK[c.id] ? '・覚えた' : ''}</p><p class="nb-q">${esc(c.f)}</p>${d.show ? `<p class="nb-a">${esc(c.b)}</p>` : '<p class="nb-hint">答えを頭の中で言ってから、めくってください。</p>'}</section>
    ${d.show ? '<div class="sticky two"><button class="ghost" data-act="cardng">もう一度</button><button class="primary" data-act="cardok">覚えていた</button></div>' : '<div class="sticky"><button class="primary" data-act="cardshow">答えを見る</button></div>'}`;
  }
  const fmtNum = (x) => { if (!isFinite(x)) return null; const ax = Math.abs(x); if (ax !== 0 && (ax >= 1e7 || ax < 1e-3)) { const [m, e] = x.toExponential(3).split('e'); return `${+m}×10^${+e}`; } return String(+x.toFixed(4)); };
  const toNum = (s) => { const t = String(s).trim().replace(/[０-９．－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[−ー]/g, '-').replace(/,/g, ''); return t === '' ? NaN : Number(t); };
  function noteFx(st, n) {
    return `<p class="lead">公式を選び、求めたい量を選んで数値を入れると答えが出ます。問題の数値を入れて、自分の計算と答え合わせに使ってください。</p>
    <div class="nb-fxs">${n.fx.map((f, i) => { const open = st.fx === i, tg = open ? st.tg : ''; return `<section class="nb-fx ${open ? 'open' : ''}"><button class="nb-fx-head" data-act="fxopen" data-i="${i}" aria-expanded="${open}"><b>${esc(f.n)}</b><code>${esc(f.f)}</code></button>
      ${open ? `<div class="nb-fx-body"><p class="eyebrow">求めるもの</p><div class="seg">${Object.keys(f.solve).map((k) => { const v = f.v.find((x) => x[0] === k); return `<button class="${tg === k ? 'on' : ''}" data-act="fxtg" data-v="${k}">${esc(v[1])}</button>`; }).join('')}</div>
        ${f.v.filter((v) => v[0] !== tg).map(([k, l, u]) => `<label class="nb-in"><span>${esc(l)}</span><input id="fx-${k}" inputmode="decimal" autocomplete="off" value="${esc(st.vals[k] ?? '')}" placeholder="数値"><small>${esc(u)}</small></label>`).join('')}
        <button class="primary" data-act="fxcalc">計算する</button>${st.res ? `<p class="nb-res">${st.res}</p>` : ''}</div>` : ''}</section>`; }).join('')}</div>`;
  }
  function punnett(a, b, norm, label) {
    const g1 = a.split(''), g2 = b.split(''), cells = g1.map((x) => g2.map((y) => norm(x, y))), cnt = {};
    cells.flat().forEach((c) => { const l = label(c); cnt[l] = (cnt[l] || 0) + 1; });
    return { table: `<table class="tbl nb-pun"><thead><tr><th></th>${g2.map((y) => `<th>${y}</th>`).join('')}</tr></thead><tbody>${g1.map((x, i) => `<tr><th>${x}</th>${cells[i].map((c) => `<td><b>${c}</b><small>${label(c)}</small></td>`).join('')}</tr>`).join('')}</tbody></table>`, cnt };
  }
  function noteGen(st) {
    const gm = (x, y) => (x === y ? x + y : x < y ? x + y : y + x), gl = (c) => (c.includes('A') ? '顕性' : '潜性');
    const p = punnett(st.g1, st.g2, gm, gl), gt = {}; [...st.g1].forEach((x) => [...st.g2].forEach((y) => { const k = gm(x, y); gt[k] = (gt[k] || 0) + 1; }));
    const am = (x, y) => { const s = [x, y].sort((u, v) => (u === 'O') - (v === 'O') || (u < v ? -1 : 1)); return s.join(''); };
    const al = (c) => (c.includes('A') && c.includes('B') ? 'AB型' : c.includes('A') ? 'A型' : c.includes('B') ? 'B型' : 'O型');
    const q = punnett(st.b1, st.b2, am, al), sel = (key, val, opts) => `<select data-chg="${key}" aria-label="${key}">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const GO = [['AA', 'AA'], ['Aa', 'Aa'], ['aa', 'aa']], BO = [['AA', 'A型(AA)'], ['AO', 'A型(AO)'], ['BB', 'B型(BB)'], ['BO', 'B型(BO)'], ['AB', 'AB型(AB)'], ['OO', 'O型(OO)']];
    const ratio = (o) => Object.entries(o).map(([k, v]) => `${k} ${v * 25}%`).join('・');
    return `<p class="lead">親の遺伝子の組み合わせを選ぶと、子の組み合わせが表(交配表)で分かります。表の4マスはどれも同じ確率(各25%)です。</p>
    <section class="score"><h3>顕性・潜性(メンデルの法則)</h3><p class="score-rate">A が顕性、a が潜性。A を1つでも持てば顕性の形質になります。</p>
      <div class="nb-sel"><label>親1 ${sel('g1', st.g1, GO)}</label><span>×</span><label>親2 ${sel('g2', st.g2, GO)}</label></div>${p.table}
      <p class="nb-res">遺伝子型 ${Object.entries(gt).map(([k, v]) => `${k}:${v}`).join(' ')}/表現型 ${ratio(p.cnt)}</p></section>
    <section class="score"><h3>ABO式血液型</h3><p class="score-rate">A と B はどちらも O に対して顕性で、A と B がそろうと AB型。A型の人は AA か AO のどちらかです。</p>
      <div class="nb-sel"><label>親1 ${sel('b1', st.b1, BO)}</label><span>×</span><label>親2 ${sel('b2', st.b2, BO)}</label></div>${q.table}
      <p class="nb-res">子の血液型 ${ratio(q.cnt)}</p></section>`;
  }
  function sheetHtml() {
    const sh = S.sheet, n = NOTE_BY[sh.k], s = n && n.secs[sh.i]; if (!s) return '';
    return `<div class="sheet-back" data-act="sheetclose"></div><aside class="sheet" role="dialog" aria-modal="true" aria-label="${esc(n.k)}のノート ${esc(s.t)}">
      <div class="sheet-head"><div><p class="eyebrow">${esc(n.k)}のノート</p><h2>${esc(s.t)}</h2></div><button class="round" data-act="sheetclose" aria-label="ノートを閉じる">×</button></div>
      <div class="sheet-body">${s.flow ? `<div class="nb-flow"><h4>流れをつかむ</h4><p>${md(s.flow)}</p></div>` : ''}${s.fig ? FIG[s.fig] || '' : ''}<h4>押さえる要点</h4><ul class="nb-pts">${s.pts.map((p) => `<li>${md(p)}</li>`).join('')}</ul></div>
      <div class="sheet-foot">${S.view === 'quiz' ? '<button class="primary" data-act="sheetclose">問題に戻る</button>' : `<button class="primary" data-act="noteopen" data-k="${esc(n.k)}" data-i="${sh.i}">ノートを開く</button>`}</div></aside>`;
  }

  const VIEWS = { notes: vNotes, note: vNote, home: vHome, setup: vSetup, quiz: vQuiz, result: vResult, history: vHistory, day: vDay, review: vReview, examintro: vExamIntro, settings: vSettings };
  const TABS = [[['home', 'ホーム', 'home'], ['notes', 'ノート', 'book'], ['history', '履歴', 'history']], [['review', '復習', 'review'], ['examintro', '模試', 'exam']]];
  function render() {
    const keep = S.view === 'settings' && $('#io') ? $('#io').value : null;
    $('#app').innerHTML = VIEWS[S.view]() + (S.sheet ? sheetHtml() : '');
    document.body.classList.toggle('sheet-open', !!S.sheet);
    if (keep !== null && $('#io')) $('#io').value = keep;
    const tabOf = { setup: 'home', result: 'home', day: 'history', note: 'notes' }[S.view] || S.view;
    $('#nav').hidden = S.view === 'quiz';
    $('#nav').innerHTML = `<div class="dock">${TABS.map((g) => `<div class="pill">${g.map(([v, l, ic]) => `<button class="${tabOf === v ? 'on' : ''}" data-act="go" data-v="${v}" ${tabOf === v ? 'aria-current="page"' : ''}>${IC[ic]}<span>${l}</span></button>`).join('')}</div>`).join('')}<button class="fab" data-act="quick" aria-label="きょうのメニュー(おすすめの20問)をはじめる">${IC.plus}</button></div>`;
    document.body.classList.toggle('in-quiz', S.view === 'quiz');
  }

  /* ---------- 操作 ---------- */
  const twice = (key, fn) => { if (S.confirm === key) { S.confirm = ''; fn(); } else { S.confirm = key; render(); } };
  const A = {
    go: (d) => go(d.v),
    note: (d) => { S.note = newNote(d.k, d.i !== undefined ? +d.i : -1); go('note'); if (d.i !== undefined) setTimeout(() => { const el = document.getElementById('sec-' + d.i); if (el) el.scrollIntoView({ block: 'start' }); }, 0); },
    ntab: (d) => { const st = S.note; st.tab = d.v; st.res = ''; if (d.v === 'card') st.deck = null; render(); window.scrollTo(0, 0); },
    notequiz: () => { const n = S.note.n; startQuiz(buildSet('常識', [n.cat], 10, 'weak'), 'practice', `常識(${n.cat})`, false); },
    notesec: (d) => { const n = S.note.n, s = n.secs[+d.i]; startQuiz(shuffle(secQs(n, +d.i)).slice(0, 10).map(fromBank), 'practice', `${n.k}(${s.t})`, false); },
    tlhide: (d) => { S.note.hide = d.v; S.note.rev = new Set(); render(); },
    tlrev: (d) => { S.note.rev.add(d.key); render(); },
    ordpick: (d) => { const st = S.note, o = st.ord; if (o.picked.includes(+d.i)) return; o.picked.push(+d.i); if (o.picked.length === o.items.length) { const ys = o.picked.map((i) => o.items[i][0]); st.ordN++; if (ys.every((y, k) => !k || ys[k - 1] <= y)) st.ordOk++; } render(); },
    ordundo: () => { S.note.ord.picked.pop(); render(); },
    ordnext: () => { S.note.ord = newOrd(S.note.n); render(); window.scrollTo(0, 0); },
    cardshow: () => { S.note.deck.show = true; render(); },
    cardok: () => { const d = S.note.deck, c = d.list[d.i]; CK[c.id] = dayKey(Date.now()); saveCK(); d.i++; d.done++; d.show = false; render(); },
    cardng: () => { const d = S.note.deck, c = d.list[d.i]; delete CK[c.id]; saveCK(); d.list.splice(Math.min(d.list.length, d.i + 4), 0, c); d.i++; d.show = false; render(); },
    cardscope: (d) => { S.note.scope = d.v; S.note.deck = deckOf(S.note, S.note.n); render(); },
    cardrestart: () => { S.note.deck = deckOf(S.note, S.note.n); render(); },
    fxopen: (d) => { const st = S.note, i = +d.i; if (st.fx === i) { st.fx = -1; } else { st.fx = i; st.tg = Object.keys(st.n.fx[i].solve)[0]; st.vals = {}; } st.res = ''; render(); },
    fxtg: (d) => { const st = S.note; keepFx(); st.tg = d.v; st.res = ''; render(); },
    fxcalc: () => {
      const st = S.note, f = st.n.fx[st.fx]; keepFx(); const names = f.v.map((v) => v[0]), vals = {};
      const miss = f.v.filter(([k]) => k !== st.tg && !isFinite(vals[k] = toNum(st.vals[k] ?? '')));
      if (miss.length) { st.res = `${miss.map((m) => esc(m[1])).join('・')}を数値で入れてください。`; return render(); }
      let x; try { x = new Function(...names, `return ${f.solve[st.tg]};`)(...names.map((k) => vals[k])); } catch (e) { x = NaN; }
      const out = f.v.find((v) => v[0] === st.tg), t = fmtNum(x);
      st.res = t === null ? 'この値では計算できません(0で割るなど)。' : `${esc(out[1])} = <b>${esc(t)}</b> ${esc(out[2])}<small>${f.v.filter(([k]) => k !== st.tg).map(([k, l, u]) => `${esc(l)} ${esc(fmtNum(vals[k]))}${esc(u)}`).join('、')} を ${esc(f.f)} に当てはめた結果</small>`;
      render();
    },
    sheet: (d) => { S.sheet = { k: d.k, i: +d.i }; render(); },
    sheetclose: () => { S.sheet = null; render(); },
    noteopen: (d) => A.note(d),
    setup: (d) => { S.setup = { s: d.s, cats: d.c ? [d.c] : [], n: 10, order: 'new', timed: false }; go('setup'); },
    quick: () => startQuiz(dailyMenu(), 'practice', 'きょうのメニュー', false),
    cat: (d) => { const c = S.setup.cats, i = c.indexOf(d.c); if (i < 0) c.push(d.c); else c.splice(i, 1); render(); },
    set: (d) => { if (d.k === 'goal') { P.goal = +d.v; savePrefs(); return render(); } if (d.k === 'recall') { P.recall = d.v === '1'; savePrefs(); return render(); } if (d.k === 'ed') { P.prev = d.v !== '0'; P.old = d.v === '2'; savePrefs(); relive(); Store.rev++; return render(); } if (d.k === 'old') { P.old = d.v === '1'; savePrefs(); relive(); Store.rev++; return render(); } const u = S.setup; if (d.k === 'n') u.n = +d.v; else if (d.k === 'timed') u.timed = d.v === '1'; else u.order = d.v; render(); },
    start: () => { const u = S.setup; startQuiz(buildSet(u.s, u.cats, u.n, u.order), 'practice', u.s + (u.cats.length ? '(' + u.cats.join('・') + ')' : ''), u.timed); },
    pick: (d) => { const z = S.quiz; if (z.mode === 'exam') { z.answers[z.i] = z.answers[z.i] === +d.d ? null : +d.d; S.confirm = ''; render(); paintTimer(); } else if (z.mode === 'arcade') arcadeAnswer(+d.d); else answer(+d.d); },
    next, prev: () => { lap(); S.quiz.i--; S.confirm = ''; render(); paintTimer(); window.scrollTo(0, 0); },
    enext: () => { lap(); S.quiz.i++; S.confirm = ''; render(); paintTimer(); window.scrollTo(0, 0); },
    grade: () => twice('grade', finishExam),
    grid: () => { S.quiz.open = !S.quiz.open; render(); paintTimer(); },
    jump: (d) => { lap(); S.quiz.i = +d.i; S.quiz.open = false; S.confirm = ''; render(); paintTimer(); window.scrollTo(0, 0); },
    quit: () => { const z = S.quiz; if (z.mode !== 'exam' && !z.recs.length) return go('home'); twice('quit', () => { if (z.mode === 'exam') { clearInterval(tick); S.quiz = null; go('home'); } else if (z.mode === 'arcade') finishArcade(); else finish(); }); paintTimer(); },
    examintro: () => go('examintro'),
    newq: () => startQuiz(shuffle(newUnseen()).slice(0, 30).map(fromBank), 'practice', '新着問題', false),
    exam: () => startQuiz(buildExam(), 'exam', '模擬試験(120問・60分)', true, EXAM_SEC),
    miniexam: () => startQuiz(buildExam(true), 'exam', 'ミニ模試(30問・15分)', true, 15 * 60),
    ta: () => startQuiz(arcadeBatch(), 'arcade', GAME.ta.n, true, 0, { game: 'ta', score: 0, left: 60 }),
    sv: () => startQuiz(arcadeBatch(), 'arcade', GAME.sv.n, true, 0, { game: 'sv', score: 0, lives: 3, left: 20 }),
    ox: () => startQuiz(oxBatch(), 'arcade', GAME.ox.n, true, 0, { game: 'ox', score: 0, left: 60 }),
    quick5: () => startQuiz(dailyMenu().slice(0, 5), 'practice', 'サクッと5問', false),
    feat: () => { const f = feature(); if (f) startQuiz(buildSet(f.s, [f.c], 10, 'new'), 'practice', `きょうの特集(${f.c})`, false); },
    show: () => { S.quiz.shown = true; render(); paintTimer(); },
    guess: () => { const r = S.quiz && S.quiz.last; if (!r || !r.ok) return; if (r.g) delete r.g; else r.g = 1; Store.rev++; Store.saveLocal(); Store.dirty.add(dayKey(r.t / 10)); Store.flushSoon(); render(); paintTimer(); },
    'retry-result': () => startQuiz(S.result.recs.filter((r) => !r.ok).map(recToQ).filter(Boolean), 'review', '解き直し', false),
    day: (d) => { S.day = d.k; S.dayFilter = ''; go('day'); },
    dayfilter: (d) => { S.dayFilter = d.s; render(); },
    'redo-day': (d) => { const seen = new Set(); const rs = (Store.days[S.day] || []).filter((r) => (!S.dayFilter || r.s === S.dayFilter) && (d.w === 'all' || !r.ok)).filter((r) => { const k = recKey(r); if (seen.has(k)) return false; seen.add(k); return true; }); startQuiz(shuffle(rs.map(recToQ).filter(Boolean)), 'review', dayLabel(S.day) + 'の解き直し', false); },
    'redo-due': (d) => startQuiz(shuffle(dueRecs(d.s).slice(0, 30)).map(recToQ).filter(Boolean), 'review', (d.s || '全教科') + 'の復習', false),
    weakcat: (d) => startQuiz(buildSet(d.s, [d.c], 10, 'weak'), 'practice', `${d.s}(${d.c})`, false),
    export: () => { $('#io').value = JSON.stringify({ app: 'scoa-a', v: 1, days: Store.days }); S.msg = '書き出しました。「コピー」を押して保管してください。'; render(); },
    copy: () => { const el = $('#io'); el.select(); const done = (ok) => { S.msg = ok ? 'コピーしました。' : 'コピーできませんでした。テキストを長押しして手動でコピーしてください。'; render(); }; try { navigator.clipboard.writeText(el.value).then(() => done(true), () => done(false)); } catch (e) { done(false); } },
    import: () => {
      try {
        const o = JSON.parse($('#io').value); if (!o || typeof o.days !== 'object') throw 0; let n = 0;
        Object.keys(o.days).forEach((k) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(o.days[k])) return; const cur = Store.days[k] || [], seen = new Set(cur.map((r) => r.t)); const add = o.days[k].filter((r) => r && typeof r.t === 'number' && typeof r.s === 'string' && !seen.has(r.t)); if (add.length) { Store.days[k] = cur.concat(add).sort((a, b) => a.t - b.t); Store.dirty.add(k); n += add.length; } });
        Store.rev++; Store.saveLocal(); Store.flush(); S.msg = n ? `${n}問分の履歴を読み込みました。` : '新しく読み込む履歴はありませんでした。';
      } catch (e) { S.msg = '読み込めませんでした。書き出したテキスト全体を貼り付けてください。'; }
      render();
    },
    wipe: () => twice('wipe', async () => { await Store.clear(); S.msg = 'すべての履歴を消去しました。'; render(); }),
  };
  document.addEventListener('click', (ev) => { const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return; const f = A[el.dataset.act]; if (f) f(el.dataset); });
  const keepFx = () => { const st = S.note; if (!st || st.fx < 0) return; st.n.fx[st.fx].v.forEach(([k]) => { const el = document.getElementById('fx-' + k); if (el) st.vals[k] = el.value; }); };
  document.addEventListener('change', (ev) => { const el = ev.target.closest('[data-chg]'); if (!el || !S.note) return; S.note[el.dataset.chg] = el.value; render(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && S.sheet) { S.sheet = null; render(); } else if (ev.key === 'Enter' && ev.target.id && ev.target.id.startsWith('fx-')) A.fxcalc(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) Store.flush(); });

  Store.load(); render(); Store.initCloud();
})();

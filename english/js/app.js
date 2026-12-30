/* 半年英語 — 画面
   今日 / 単語(間隔反復) / 瞬間英作文 / 素材(聞く→音読→シャドーイング→書き写し→ディクテーション) / 話す・書く / 計画 */
(function () {
  'use strict';
  var C = window.Core, KEY = 'hantoshi-eigo-v1';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ---------- 保存 ---------- */
  var S = load();
  function blank() {
    return { v: 1, start: C.startOfDay(Date.now()), cards: {}, sent: {}, log: {}, extra: [], mine: [],
      settings: { target: 3500, known: 1500, dataVer: 3, off: [0, 6], rate: 0.9, maxNew: 35, sentNew: 5, theme: '', train: false, mute: false } };
  }
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v) { var b = blank(); s.settings = migrate(Object.assign(b.settings, s.settings || {})); return Object.assign(b, s); } } catch (e) {}
    return blank();
  }
  /* 保存は2か所: この端末(すぐ・オフラインでも)と、claude.ai で開いた時はアカウントのクラウド(本人だけが読める場所)。
     クラウドは 256KB/文書 の上限があるので、カードを8つの束に分け、変わった束だけを1.5秒まとめて書く。 */
  var CAP = {}, cloudDirty = {}, cloudTimer = null, cloudBusy = false, SHARDS = 8;
  function shardOf(id) { var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h) % SHARDS; }
  function migrate(st) {   // 単語のレベルを上げた版(2): 目標 4,000語・既知 1,500語に
    if ((st.dataVer || 1) < 2) { st.target = 4000; st.known = 1500; st.dataVer = 2; }
    // 版3: 週5日(土日は休み)を前提にする。学習日が約7割になるので、既定の目標 4,000語は 3,500語に(1日の負担を今と同じくらいに保つ)
    if (st.dataVer < 3) { if (+st.target === 4000) st.target = 3500; if (!st.off) st.off = [0, 6]; st.dataVer = 3; }
    return st;
  }
  function save(changedIds) {
    S.updated = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    if (!CAP.home) return;
    cloudDirty.core = 1;
    if (changedIds === 'all') { for (var i = 0; i < SHARDS; i++) cloudDirty['c' + i] = 1; }
    else if (changedIds) [].concat(changedIds).forEach(function (id) { cloudDirty['c' + shardOf(id)] = 1; });
    clearTimeout(cloudTimer); cloudTimer = setTimeout(flushCloud, 1500);
  }
  function coreDoc() { var o = {}; Object.keys(S).forEach(function (k) { if (k !== 'cards') o[k] = S[k]; }); return o; }
  function shardDoc(n) { var o = {}; Object.keys(S.cards).forEach(function (k) { if (shardOf(k) === n) o[k] = S.cards[k]; }); return { cards: o }; }
  async function flushCloud() {
    if (cloudBusy) { cloudTimer = setTimeout(flushCloud, 1000); return; }
    cloudBusy = true; var todo = cloudDirty; cloudDirty = {};
    try {
      for (var k in todo) await CAP.home.doc(k === 'core' ? 'core' : 'cards' + k.slice(1)).set(k === 'core' ? coreDoc() : shardDoc(+k.slice(1)));
      setSync('クラウドに保存済み');
    } catch (e) {
      Object.assign(cloudDirty, todo);
      setSync(e && e.code === 'quota_exceeded' ? 'クラウドの容量がいっぱいです' : 'クラウドに保存できませんでした（端末には保存済み）');
    }
    cloudBusy = false;
  }
  function setSync(t) { var el = $('#sync'); if (el) el.textContent = t; }
  async function initCloud() {          // claude.ai で開いた時だけ。ほかの場所(GitHub Pages 等)では何もしない
    if (!window.claude || !window.claude.use) return;
    var all = await Promise.all(['db', 'user', 'dictation', 'tts', 'sample', 'downloads'].map(function (n) { return window.claude.use(n).catch(function () { return null; }); }));
    CAP.dictation = all[2]; CAP.tts = all[3]; CAP.sample = all[4]; CAP.downloads = all[5];
    var db = all[0], user = all[1], uid = user && await user.id().catch(function () { return null; });
    if (db && uid) {
      var home = db.collection('data/users/' + uid);
      try {
        var core = await home.doc('core').get();
        if (core.exists && (core.data().updated || 0) > (S.updated || 0)) {     // クラウドの方が新しい(別の端末で進めた)
          var s = Object.assign(blank(), JSON.parse(JSON.stringify(core.data())));
          s.settings = migrate(Object.assign(blank().settings, s.settings || {})); s.cards = {};
          var parts = await Promise.all(Array.from({ length: SHARDS }, function (_, i) { return home.doc('cards' + i).get(); }));
          parts.forEach(function (p) { if (p.exists) Object.assign(s.cards, p.data().cards || {}); });
          S = s; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
          CAP.home = home; weekdayMigrate();
          buildData(); CAP.home = home; applyTheme(); route(); toast('クラウドの記録を読み込みました');
        } else { CAP.home = home; if (S.updated) save('all'); }
        setSync('クラウドに保存されます');
      } catch (e) { setSync('クラウドに接続できません（端末に保存します）'); }
    }
    if (cur && cur !== 'words') route();   // マイクなどのボタンを出し直す
  }
  /* 終わった時の演出: その日1回だけ。紙吹雪+短い振動。全部終わったら大きいお祝い */
  function celebrate(key, title, sub, big) {
    var log = L(); log.cel = log.cel || {};
    if (log.cel[key]) return false;
    log.cel[key] = 1; save();
    var old = document.querySelector('.cel'); if (old) old.remove();
    var ov = document.createElement('div'); ov.className = 'cel' + (big ? ' big' : '');
    var cols = ['#5cc3a6', '#f2c94c', '#e88a63', '#7aa7ff', '#d98bd9', '#79c27c'], conf = '';
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) for (var i = 0; i < (big ? 90 : 50); i++) {
      conf += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + cols[i % cols.length] + ';animation-delay:' + (Math.random() * 0.5).toFixed(2) + 's;animation-duration:' + (1.6 + Math.random() * 1.4).toFixed(2) + 's;--dx:' + Math.round(Math.random() * 160 - 80) + 'px;--r:' + Math.round(Math.random() * 720) + 'deg"></i>';
    }
    ov.innerHTML = '<div class="conf">' + conf + '</div><div class="celbox"><div class="em">' + (big ? '🏆' : '🎉') + '</div><b>' + esc(title) + '</b>' + (sub ? '<p>' + sub + '</p>' : '') + '<button class="primary">' + (big ? 'やった！' : 'OK') + '</button></div>';
    document.body.appendChild(ov);
    try { if (navigator.vibrate) navigator.vibrate(big ? [60, 60, 60, 60, 160] : [40, 50, 80]); } catch (e) {}
    function close() { if (!ov.parentNode) return; ov.classList.add('out'); setTimeout(function () { ov.remove(); if (!big) celebrateAll(); }, 250); }
    ov.onclick = close; setTimeout(close, big ? 6000 : 3500);
    return true;
  }
  function celebrateAll() {
    var t = todayTasks(); if (!t.length || t.some(function (x) { return !x.done; })) return;
    var n = streak();
    celebrate('all', '今日のメニューがすべて完了しました！', (Math.max(0, today()) + 1) + '日目のメニューをすべて終えました' + (n > 1 ? '。' + n + '日連続' : '') + '<br>この積み重ねが、半年後の会話につながります', true);
  }
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, 2200); }

  /* ---------- データ ---------- */
  var WORDS, WMAP, SENTS, SMAP, EX = {};
  function buildData() {
    WORDS = C.parseWords(window.WORD_RAW, window.WORD_STAGES).concat(S.extra || []).concat((S.mine || []).map(function (m) { return Object.assign({ stage: 'M' }, m); }));
    WMAP = {}; var uniq = [];
    WORDS.forEach(function (w) { if (!WMAP[w.id]) { WMAP[w.id] = w; uniq.push(w); } });
    var D = uniq.filter(function (w) { return w.stage === 'D'; }), P = uniq.filter(function (w) { return w.stage === 'P'; }), mix = [];
    while (D.length || P.length) { mix.push.apply(mix, D.splice(0, 4)); if (P.length) mix.push(P.shift()); }
    WORDS = mix.concat(uniq.filter(function (w) { return w.stage !== 'D' && w.stage !== 'P'; }));
    EX = C.parseExamples(window.EXAMPLES_RAW);
    SENTS = C.parseSentences(window.SENTENCE_RAW); SMAP = {};
    SENTS.forEach(function (s) { SMAP[s.id] = s; });
  }
  buildData();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}   // ブラウザが空き容量の都合で記録を消さないように頼む

  function now() { return Date.now(); }
  function today() { return C.dayIndex(S.start, now()); }
  function dkey(ms) { var d = new Date(ms || now()); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function L() { var k = dkey(); if (!S.log[k]) S.log[k] = { newW: 0, rev: 0, newS: 0, sRev: 0, mat: {}, diary: '', speak: 0, talk: false, ms: 0 }; return S.log[k]; }
  function endOfToday() { return C.startOfDay(now()) + C.DAY - 1; }
  function off() { return S.settings.off || []; }
  function offToday() { return C.isOff(now(), off()); }
  function newEnd() { return C.startOfDay(S.start) + (C.PLAN.days - C.PLAN.finalDays) * C.DAY; }   // 新出を出す最後の日の翌日
  function planEnd() { return C.startOfDay(S.start) + C.PLAN.days * C.DAY; }
  /* 週5日に切り替えた時の1回だけの調整:
     ・素材は今日と同じ文章が出るように、学習日の数え方とのずれを覚えておく(すでにやった素材がもう一度出ないように)
     ・すでに休みの日に予定されている復習を、学習日に寄せる */
  function weekdayMigrate() {
    if (S.settings.pShift != null) return;
    S.settings.pShift = Math.max(0, today()) - C.studyDays(S.start, now(), off());
    Object.keys(S.cards).forEach(function (k) { S.cards[k] = C.adjustDue(S.cards[k], off()); });
    Object.keys(S.sent).forEach(function (k) { S.sent[k] = C.adjustDue(S.sent[k], off()); });
    if (Object.keys(S.cards).length) save('all'); else save();
  }
  weekdayMigrate();
  // 目標の語数は、収録されている語数までにする(収録より多い目標は、どれだけ続けても達成できないため)
  function plan() {
    var k = S.settings.known == null ? 1500 : +S.settings.known;
    return { target: Math.min(+S.settings.target || 3500, k + WORDS.filter(function (w) { return w.stage !== 'M'; }).length), known: k, maxNew: +S.settings.maxNew || 35 };
  }
  function budget() { return C.BUDGET[S.settings.budget] ? +S.settings.budget : 30; }
  function studied(l) { return !!l && (l.rev + l.newW + l.sRev + l.newS > 0 || Object.keys(l.mat || {}).length > 0 || !!l.pr); }
  /* 計画の立て直し: 3学習日以上あいて戻ってきた時(と、この版にした時に1回)、休んだ日数だけ計画を後ろへずらし、休む前の続きから始める。
     遅れを借金として積まない。戻ってから学習を始めるまでは、開いた日を起点に計算し直す(前もって開いても、日数がずれない) */
  function autoReplan() {
    var t = C.startOfDay(now()), k = dkey(), rp = S.rp;
    if (rp && !rp.ok && rp.at !== k && Object.keys(S.log).some(function (x) { return x > rp.last && studied(S.log[x]); })) rp.ok = 1;   // 学習を始めたら、案内は翌日から出さない
    var last = Object.keys(S.log).filter(function (x) { return x <= k && studied(S.log[x]); }).sort().pop();
    if (last === k) { if (!S.settings.planVer) { S.settings.planVer = 2; S.rp = { last: k, at: k, start: S.start, shift: +S.settings.pShift || 0, gap: 0 }; save(); } return; }
    if (rp && rp.last === (last || '')) { if (rp.at === k) return; S.start = rp.start; S.settings.pShift = rp.shift; }   // まだ始めていない: 元に戻して計算し直す
    else {
      var gap0 = last ? C.studyDays(new Date(last + 'T00:00:00').getTime() + 1.5 * C.DAY, t, off()) : 0;
      if (S.settings.planVer && gap0 < 3) return;
      rp = { last: last || '', start: S.start, shift: +S.settings.pShift || 0, keep: false };
    }
    S.settings.planVer = 2; S.rp = rp; rp.at = k; rp.ok = 0; applyReplan(); save();
  }
  function applyReplan() {
    var rp = S.rp, t = C.startOfDay(now()); S.start = rp.start; S.settings.pShift = rp.shift; rp.gap = 0;
    if (!rp.last) { S.start = t; return; }
    var l = new Date(rp.last + 'T00:00:00').getTime(); if (C.startOfDay(l) >= t) return;
    var d0 = Math.max(0, C.studyDays(rp.start, l, off()) + rp.shift), mat = (S.log[rp.last] || {}).mat || {};
    rp.gap = C.studyDays(l + 1.5 * C.DAY, t, off());
    if (!rp.gap) return;
    if (!rp.keep) { var x = new Date(rp.start); x.setDate(x.getDate() + Math.round((t - l) / C.DAY) - 1); S.start = x.getTime(); }   // 休んだ分だけ、終わりの日も後ろへ
    S.settings.pShift = d0 + (Object.keys(mat).length >= 4 ? 1 : 0) - C.studyDays(S.start, t, off());   // 素材は、休む前の続きから
  }
  /* 電車モード: 声を出さず「口パク」で言う前提に切り替える。マイクは使わない。
     音を出さない(イヤホンなし)の時は、自動の発音も止める */
  function train() { return !!S.settings.train; }
  function say(x) { return train() ? '口パクで言います' : x; }

  /* ---------- 音声(読み上げ・聞き取り) ----------
     英語の発音は、claude.ai で開いた時は Claude の声(ネイティブの自然な発音の音声合成)を第一にする。
     端末の声は機種でばらつきが大きい(古い・圧縮版の声は機械的)ので、使う時も高品質の声だけを選ぶ。
     Claude の声は1時間あたりの量に上限があるため、上限に当たった時だけ一時的に端末の声に切り替える。 */
  var synth = window.speechSynthesis, voice = null, ttsCool = 0, ttsDenied = false;
  var GOOD = /(Natural|Neural|Enhanced|Premium|Siri|Google US English|Google UK English|Ava|Zoe|Evan|Nathan|Samantha|Allison|Aria|Jenny|Guy|Serena|Daniel)/i;
  var BAD = /(compact|eSpeak|Fred|Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Kathy|Princess)/i;
  function pickVoice() {
    if (!synth) return;
    var accent = S.settings.accent === 'gb' ? /en[-_]GB/i : /en[-_]US/i;
    var vs = synth.getVoices().filter(function (v) { return /^en[-_]/i.test(v.lang) && !BAD.test(v.name); });
    var score = function (v) { return (accent.test(v.lang) ? 4 : 0) + (GOOD.test(v.name) ? 3 : 0) + (/(Natural|Neural|Enhanced|Premium)/i.test(v.name) ? 3 : 0) + (v.localService ? 0 : 1); };
    vs.sort(function (x, y) { return score(y) - score(x); });
    var chosen = vs.find(function (v) { return v.name === S.settings.devVoice; });
    voice = chosen || vs[0] || null;
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
  function claudeVoice() { return !!CAP.tts && !ttsDenied && S.settings.voiceSrc !== 'device' && Date.now() > ttsCool; }
  var stopGen = 0;   // 止めるたびに増える。続けて読む処理(段落・リピート)は、これが変わったら次の文へ進まない(画面を移った時も止まる)
  function stopAudio() {   // 鳴っていない時に cancel すると、端末によっては音の出力が閉じて、次の頭が小さくなるので、鳴っている時だけ止める
    sayToken++; stopGen++;
    if (synth && (synth.speaking || synth.pending || liveU)) { synth.cancel(); liveU = null; lastCancel = Date.now(); }   // 端末によっては読んでいる最中も speaking が false のままなので、自分で渡した文も見る
    if (CAP.tts) CAP.tts.stop().catch(function () {});
  }
  try { localStorage.removeItem('hantoshi-eigo-apikey'); } catch (e) {}   // 取りやめた API 添削のキーが残っていれば消す
  function clampRate(r) { return Math.max(0.7, Math.min(1.5, r || +S.settings.rate || 0.9)); }
  /* 読み始めが切れる・徐々に大きくなる対策(すべての読み上げで共通)。
     1) 前の読み上げを止めた直後に読むと、Android の Chrome では頭が欠けやすいので、止めた時だけ少し待つ。
     2) しばらく音が出ていないと、イヤホン(特に Bluetooth)やスピーカーが眠っていて、頭が欠けたり徐々に大きくなったりする。
        聞こえないほど小さい音を読み始めと同時に流し始め(待たずにすぐ読む)、読んでいる間と、読み終えて3秒たつまで流し続ける。
        文と文の間や、続けて聞く時も出力が眠らないので、同じ大きさで聞こえる */
  var AC = null, lastAudio = 0, sayToken = 0, lastCancel = 0, busyN = 0, keepOsc = null, keepTimer = 0, liveU = null;
  function keepStop() { try { keepOsc.stop(); } catch (e) {} keepOsc = null; clearInterval(keepTimer); keepTimer = 0; }
  function wakeAudio() {
    return new Promise(function (res) {
      try {
        var A = window.AudioContext || window.webkitAudioContext; if (!A) return res();
        AC = AC || new A(); if (AC.state === 'suspended') AC.resume();
        if (keepOsc) return res();   // 出力は起きたまま
        var o = AC.createOscillator(), g = AC.createGain();
        g.gain.value = 0.0008; o.frequency.value = 30; o.connect(g); g.connect(AC.destination);
        o.start(); keepOsc = o;
        keepTimer = setInterval(function () {   // 何も読んでいない状態が3秒続いたら止める
          var talking = busyN > 0 || (synth && (synth.speaking || synth.pending));
          if (talking) lastAudio = Date.now(); else if (Date.now() - lastAudio > 3000) keepStop();
        }, 500);
        res();
      } catch (e) { res(); }
    });
  }
  document.addEventListener('pointerdown', function () {   // 音の出力は、画面に触れた時でないと使えない端末があるため、最初に触れた時に用意しておく
    try { var A = window.AudioContext || window.webkitAudioContext; if (A) { AC = AC || new A(); if (AC.state === 'suspended') AC.resume(); } } catch (e) {}
  }, { once: true, passive: true });
  function deviceSay(text, lang, rate) {
    return new Promise(function (res) {
      var en = lang === 'en', v = en ? voice : (synth ? synth.getVoices().find(function (x) { return /^ja/i.test(x.lang); }) : null);
      if (!synth || (en && !v)) { if (en && !deviceSay.warned) { deviceSay.warned = true; toast('この端末には英語の音声がありません。「計画 › 設定 › 読み上げ」をご覧ください'); } return res(); }
      var my = ++sayToken, busy = synth.speaking || synth.pending || liveU || Date.now() - lastCancel < 200;   // 止めた直後も「止めた時」として扱う
      if (synth.speaking || synth.pending || liveU) { synth.cancel(); liveU = null; lastCancel = Date.now(); }
      var u = null, done = false, fin = function () { if (!done) { done = true; if (u && liveU === u) liveU = null; busyN = Math.max(0, busyN - 1); lastAudio = Date.now(); res(); } };
      busyN++;
      Promise.all([wakeAudio(), new Promise(function (r) { setTimeout(r, busy ? 200 : 0); })]).then(function () {
        if (my !== sayToken) return fin();   // 待っている間に、別の読み上げが始まった
        u = new SpeechSynthesisUtterance(text); u.lang = en ? (S.settings.accent === 'gb' ? 'en-GB' : 'en-US') : 'ja-JP'; if (v) u.voice = v;
        u.rate = en ? (rate || +S.settings.rate || 0.9) : 1.1;
        u.onend = fin; u.onerror = fin; setTimeout(fin, 4000 + text.length * 250);   // onend が来ない端末の保険
        lastAudio = Date.now(); liveU = u; synth.speak(u);
      });
    });
  }
  // 1つの文・語を読む。言い終わったら resolve(止められた時も resolve。reject しない)
  function sayText(text, lang, rate) {
    var en = lang === 'en';
    text = en ? String(text).replace(/~/g, 'something').replace(/…/g, '') : String(text).replace(/[〜~]/g, '…');
    if (train() && S.settings.mute) return Promise.resolve();
    if (claudeVoice()) {
      busyN++;
      return wakeAudio().then(function () { return CAP.tts.speak(text, { language: en ? 'en' : 'ja', voice: S.settings.cvoice || 'buttery', rate: en ? clampRate(rate) : 1.05 }); }).then(function () { busyN--; lastAudio = Date.now(); }, function (e) {
        busyN--; lastAudio = Date.now();
        var c = e && e.code;
        if (c === 'stopped') return;
        if (c === 'not_granted') { ttsDenied = true; toast('Claude の声がオフになっています（このページの権限）。端末の声で読み上げます'); return S.settings.voiceSrc === 'device' ? deviceSay(text, lang, rate) : undefined; }
        if (c === 'rate_limited') { ttsCool = Date.now() + Math.max(60000, e.retryAfterMs || 0); toast('Claude の声の1時間あたりの上限に達したため、しばらく端末の声で読み上げます'); }
        return deviceSay(text, lang, rate);
      });
    }
    return deviceSay(text, lang, rate);
  }
  function speak(text, rate, onend, auto) {
    if (train() && S.settings.mute) { if (!auto) toast('音を出さない設定になっています（電車モード）。イヤホンをつけたら、設定で切り替えてください'); if (onend) setTimeout(onend, 0); return; }
    sayText(text, 'en', rate).then(function () { if (onend) onend(); });
  }
  // 段落を続けて読む(Claude の声では1回の呼び出しにまとめ、文ごとに onLine で印を動かす)
  function speakLines(lines, rate, onLine, onDone) {
    if (train() && S.settings.mute) { toast('音を出さない設定です（電車モード）'); return; }
    if (claudeVoice()) {
      var off = CAP.tts.onLine(function (e) { onLine(+e.id); });
      busyN++;
      wakeAudio().then(function () { return CAP.tts.speak(lines.map(function (t, i) { return { text: t.trim(), id: String(i), language: 'en' }; }), { voice: S.settings.cvoice || 'buttery', rate: clampRate(rate) }); })
        .then(function () { busyN--; off(); lastAudio = Date.now(); onDone(); }, function (e) { busyN--; lastAudio = Date.now(); off(); if (e && e.code === 'stopped') return onDone(); seq(0); });
      return;
    }
    var g = stopGen;
    function seq(i) { if (i >= lines.length) return onDone(); onLine(i); deviceSay(lines[i], 'en', rate).then(function () { if (lines._stop || g !== stopGen) return; seq(i + 1); }); }
    seq(0);
  }
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function canListen() { return !train() && !!(CAP.dictation || (!window.claude && SR)); }   // claude.ai の中ではブラウザのマイクは使えないので、claude の音声入力だけ
  function listen(opts) {          // 聞き取り。opts.onText(最終文)。戻り値の stop() で止める(claude.ai の音声入力は止めるまで聞き続ける)
    if (CAP.dictation) {
      var D = CAP.dictation, fin = '', began = false, offs = [];
      var end = function (reason) {
        offs.forEach(function (f) { f(); }); offs = [];
        if (reason && !/stopped|viewer_stopped|hidden/.test(reason)) toast(reason === 'not_granted' ? 'マイクが許可されていません。入力で答えてください' : '聞き取りが使えませんでした（' + reason + '）');
        if (opts.onText) opts.onText(fin.trim());
      };
      offs.push(D.onPartial(function (e) { if (opts.onInterim) opts.onInterim((fin + e.text).trim()); }));
      offs.push(D.onFinal(function (e) { fin += e.text; if (opts.onInterim) opts.onInterim(fin.trim()); }));
      offs.push(D.onState(function (e) { if (e.state !== 'idle') began = true; else if (began) end(e.reason); }));
      D.start({ language: 'en' }).catch(function (err) { if (!began) end(err && err.code); });
      return { stop: function () { D.stop().catch(function () {}); } };
    }
    if (!SR || window.claude) { toast('この端末では音声の聞き取りが使えません（Chrome / Safari で使えます）。下の欄に入力してください'); return null; }
    var r = new SR(); r.lang = 'en-US'; r.interimResults = true; r.continuous = !!opts.continuous; r.maxAlternatives = 1;
    var finalText = '';
    r.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' '; else interim += e.results[i][0].transcript;
      }
      if (opts.onInterim) opts.onInterim((finalText + interim).trim());
    };
    r.onerror = function (e) { if (e.error !== 'no-speech' && e.error !== 'aborted') toast('聞き取りのエラー: ' + e.error); };
    r.onend = function () { if (opts.onText) opts.onText(finalText.trim()); };
    try { r.start(); } catch (e) { return null; }
    return r;
  }

  /* ---------- 単語の出題 ---------- */
  function cardsOfWord(w) { return { r: S.cards[w.id + ':r'], p: S.cards[w.id + ':p'] }; }
  function introducedCount() { var n = 0; WORDS.forEach(function (w) { if (w.stage !== 'M' && S.cards[w.id + ':r']) n++; }); return n; }   // 素材の表現などは、計画の語数とは別に足す分なので数えない
  /* 復習は「日」で管理する: 予定日になったら朝から出す(前日の夕方に覚えた語も、翌朝の電車で復習できる)。学習中の 1分・10分後 は時刻どおり */
  function dueAt(c) { return c.state === 'review' ? C.startOfDay(c.due) : c.due; }
  /* 自分の忘れやすさ(直近30日の実測)で、間隔の倍率を決める */
  function recallStats(sent) {
    var o = { n: 0, ok: 0, pred: 0 }, from = dkey(now() - 30 * C.DAY);
    Object.keys(S.log).forEach(function (k) { var l = S.log[k]; if (sent) { var q = l.sq || [0, 0, 0]; l = { rn: q[0], rk: q[1], rp: q[2] }; } if (k >= from && l.rn) { o.n += l.rn; o.ok += l.rk || 0; o.pred += l.rp || 0; } });
    return o;
  }
  /* 予定日を、枚数の少ない日へならす。英→日・日→英・瞬間英作文はそれぞれの束で数える */
  function place(c, deck, cid) {
    var n = {}; Object.keys(deck).forEach(function (k) { var x = deck[k]; if (k !== cid && x.state === 'review') { var d = C.startOfDay(x.due); n[d] = (n[d] || 0) + 1; } });
    return C.spreadDue(c, off(), n);
  }
  function secPerCard(sent) {   // 1枚にかかった実際の秒数(直近30日)。記録が少ないうちは 単語7秒・英作文12秒
    var n = 0, t = 0, from = dkey(now() - 30 * C.DAY);
    Object.keys(S.log).forEach(function (k) { var l = S.log[k]; var a = sent ? l.sn : l.tn; if (k >= from && a) { n += a; t += (sent ? l.ss : l.ts) || 0; } });
    return Math.max(3, Math.min(30, (t + (sent ? 12 : 7) * 30) / (n + 30)));
  }
  function myFactor(sent) { var o = recallStats(sent); return C.personalFactor(o.n, o.ok, o.pred); }
  /* 寝る前の確認: 忘れるのは覚えた当日が最も速い。今日覚えた語を、4時間以上あけてから1回だけ思い出す(予定は変えない。忘れていたら学び直し) */
  function eveningCards() {
    var t = now(), k = dkey();
    return Object.keys(S.cards).map(function (id) { return S.cards[id]; }).filter(function (c) { return c.born === k && !c.chk && c.state === 'review' && t - c.last >= 4 * 3600000 && WMAP[c.id.slice(0, -2)]; });
  }
  /* 同じ語の英→日と日→英(穴埋め)を同じ日に続けて出さない。片方を今日答えたら、もう片方の復習は翌日以降に回す。日→英で言えた時は、英→日の予定も先へ送る(creditRecognition)
     (直前に答えを見た語をもう一度聞いても思い出す練習にならず、二重の判定になるため)。学習中(1分・10分後)のものは回さない */
  function sibling(c) { return S.cards[c.id.slice(0, -1) + (c.dir === 'p' ? 'r' : 'p')]; }
  function buried(c) {
    if (c.state !== 'review') return false;
    var sb = sibling(c); return !!sb && (sb.last || 0) >= C.startOfDay(now());
  }
  function dueCards(limitMs) {
    var out = [];
    Object.keys(S.cards).forEach(function (k) { var c = S.cards[k]; if (c.state !== 'new' && dueAt(c) <= limitMs && WMAP[k.slice(0, -2)] && !buried(c)) out.push(c); });
    // 両方向とも期限の時は、日→英(言える・使える)を先に出す。言えれば意味もわかっているので、英→日は翌日以降に回る
    // その次は、学習中(1分・10分後)→ 間隔の短い語の順。覚えたての語ほど忘却曲線が急で、1日の遅れで失う量が大きいため
    var inn = {}; out.forEach(function (c) { inn[c.id] = 1; });
    function key(c) { return c.dir === 'r' && inn[c.id.slice(0, -1) + 'p'] ? 1 : 0; }
    function step(c) { return c.state !== 'review' && c.last ? 0 : 1; }
    return out.sort(function (a, b) { return (key(a) - key(b)) || (step(a) - step(b)) || (step(a) ? (a.ivl || 0) - (b.ivl || 0) : 0) || (a.due - b.due); });
  }
  function countable(c) { return c.state === 'review' || !c.last; }   // 1日の枚数に数えるもの(1分・10分後の出し直しは数えない)
  function restWords() { return Math.max(0, plan().target - plan().known - introducedCount()); }
  function restDays() { return C.studyDays(now(), newEnd(), off()) + (offToday() ? 1 : 0); }
  /* 予定のペース。計画を立てた時に1回だけ決めて保つ(毎日割り直すと、予備日が後ろへ逃げて終わらないため)。休みが続いて足りなくなった時だけ上げる */
  function paceBase() {
    var rest = restWords() + L().newW, days = restDays(), key = [plan().target, off().join(''), S.start].join('/');
    if (!days || !rest) return 0;
    if (!S.pace || S.pace.key !== key) S.pace = { key: key, n: C.paceWords(rest, days) };
    return Math.max(S.pace.n, Math.ceil(rest / days));
  }
  function paceFor(b) { return Math.min(plan().maxNew, paceBase(), C.sustainable(C.BUDGET[b].w, secPerCard())); }
  /* 今日の量。その日の最初に1回だけ決めて、途中で増えないようにする(終わりが見えるように) */
  function quota() {
    var log = L(), sig = [budget(), plan().target, plan().maxNew, off().join(''), S.start].join('/');
    if (log.q && log.q.sig === sig) return log.q;
    unlockProduction(C.BUDGET[budget()].w);
    var due = dueCards(endOfToday()).filter(countable).length + (log.rv || 0), rest = restWords() + log.newW, days = restDays();
    var pace = Math.min(rest, paceFor(budget()));
    var q = C.dayQuota({ minutes: C.BUDGET[budget()].w, sec: secPerCard(), due: due, pace: pace });
    q.sig = sig; q.pace = pace;
    q.reason = days <= 0 ? '仕上げの期間のため、新しい語は出しません。復習とアウトプットに集中しましょう' : !rest ? '収録の語はすべて出し終えました。復習で「完全習得」を増やしましょう' :
      '残り' + rest + '語を、残り' + days + '学習日（2割は予備日）で割った数' + (q.n < pace ? '。今日は復習が多いので' + pace + '語から減らしています' : '');
    log.q = q; return q;
  }
  function wordsLeft() {   // 今日の残り。hold: 時間に入らないので翌日以降に回す枚数
    var a = dueCards(endOfToday()), c = a.filter(countable).length, r = Math.min(c, Math.max(0, quota().rev - (L().rv || 0)));
    return { rev: r, all: r + a.length - c, hold: c - r };
  }
  function finishDay(n) {   // 1日 n 語で、収録の語をすべて出し終える日(減らす日もあるので、1割の余裕を見る)
    var k = Math.ceil(restWords() / Math.max(1, n * 0.9)), d = new Date(C.startOfDay(now()));
    for (var i = 0; k > 0 && i < 1000; i++) { if (!C.isOff(d.getTime(), off())) k--; if (k > 0) d.setDate(d.getDate() + 1); }
    return d.getTime();
  }
  function md(ms) { var d = new Date(ms); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function unlockProduction(max) {    // 英→日 が3日以上の間隔に育った語に、日→英(言える・書ける)のカードを足す(1日 max 枚まで。その日の量を決める時に1回だけ)
    var added = 0, t = now();
    WORDS.forEach(function (w) {
      if (added >= max) return;
      var r = S.cards[w.id + ':r'];
      if (r && r.state === 'review' && r.ivl >= 3 && !S.cards[w.id + ':p']) { var c = C.newCard(w.id + ':p', 'p', t); c.state = 'learning'; c.due = t; S.cards[c.id] = c; added++; }
    });
    if (added) save('all');
  }
  function nextWordCard(noEve) {
    var t = now(), log = L(), q = quota();
    var room = q.rev - (log.rv || 0), due = dueCards(t).filter(function (c) { return room > 0 || !countable(c); }), eve = noEve ? [] : eveningCards();
    if (eve.length && !(due[0] && due[0].state !== 'review' && due[0].last)) return { card: eve[0], kind: 'eve' };
    /* 新出を復習の後回しにしない: 復習4枚ごとに新しい語を1つ混ぜる。復習が多い日でも、電車の短い時間で新出が進む
       (学習中で、さっき答えた1分・10分後のカードがある時は、そちらを先に出す。まだ一度も出していない日→英の追加分は復習と同じ扱い) */
    var mixNew = log.newW < q.n && !due.some(function (c) { return c.state !== 'review' && c.last; }) && (log.since || 0) >= 4;
    if (due.length && !mixNew) return { card: due[0], kind: 'due' };
    if (log.newW < q.n) {
      var w = WORDS.find(function (x) { return !S.cards[x.id + ':r']; });
      if (w) return { card: C.newCard(w.id + ':r', 'r', t), kind: 'new' };
    }
    if (due.length) return { card: due[0], kind: 'due' };
    var soon = dueCards(t + 20 * 60000).filter(function (c) { return c.state !== 'review'; });   // 学習中のものは少し早めに出してよい
    if (soon.length) return { card: soon[0], kind: 'early' };
    return null;
  }

  /* ---------- 画面の切り替え ---------- */
  var views = {}, cur = '';
  function route() {
    autoReplan();
    var v = (location.hash || '#today').slice(1).split('/')[0];
    if (!views[v]) v = 'today';
    cur = v;
    document.querySelectorAll('nav.tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === v); });
    stopAudio();
    if (v !== 'listen' && LP.on) { LP.on = false; LP.token++; releaseWake(); }
    var d = today();
    var tb = $('#trainBtn');
    if (!tb) { tb = document.createElement('button'); tb.id = 'trainBtn'; tb.className = 'icon small'; ($('header.top .hpill') || $('header.top')).appendChild(tb); tb.onclick = function () { S.settings.train = !S.settings.train; save(); toast(train() ? '電車モードにしました。口パクで練習します' : '声を出す練習に戻しました'); route(); }; }
    tb.textContent = train() ? '🚃 電車モード中' : '🚃 電車'; tb.title = '電車モード（口パクで練習）'; tb.classList.toggle('primary', train());
    $('#dayLabel').textContent = d < 0 ? '開始前' : d >= 182 ? '半年を完走（' + (d + 1) + '日目）' : (d + 1) + '日目 / 182日';
    views[v]($('#view'));
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  var origTheme = document.documentElement.getAttribute('data-theme');   // claude.ai が付ける表示テーマは、設定で選ばない限り触らない
  function applyTheme() { var t = S.settings.theme === 'auto' ? (origTheme || (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) : (S.settings.theme || 'dark'); if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }
  applyTheme();
  /* 文字の形。標準は端末の文字(Claude アプリと同じく、スマホに入っている標準の日本語の文字で表示する)。
     ほかの形は Google Fonts から、選んだ時だけ読み込む(一度読んだものはサービスワーカーが手元に保存) */
  var FONTS = {
    system: { name: '標準（Claude アプリと同じ文字）', css: 'system-ui,-apple-system,"Hiragino Sans",sans-serif' },
    serif: { name: '明朝（Claude の回答風・ひげのある文字）', css: '"Source Serif 4","Noto Serif JP",serif', url: 'Source+Serif+4:wght@400;600;700&family=Noto+Serif+JP:wght@400;600;700' },
    gmail: { name: 'Gmail 風（Google Sans）', css: '"Google Sans","Noto Sans JP",sans-serif', url: 'Google+Sans:wght@400;500;700&family=Noto+Sans+JP:wght@400;500;700' },
    round: { name: '丸ゴシック（やわらかい文字）', css: '"M PLUS Rounded 1c",sans-serif', url: 'M+PLUS+Rounded+1c:wght@400;500;700' }
  };
  function applyFont() {
    var f = FONTS[S.settings.font] || FONTS.system;
    if (f.url && !document.getElementById('font-' + S.settings.font)) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.id = 'font-' + S.settings.font;
      l.href = 'https://fonts.googleapis.com/css2?family=' + f.url + '&display=swap'; document.head.appendChild(l);
    }
    document.documentElement.style.setProperty('--font', f.css);
  }
  applyFont();

  /* ---------- 今日 ---------- */
  function vocabLevels() {
    var c = [0, 0, 0, 0];
    WORDS.forEach(function (w) { var x = cardsOfWord(w); c[C.wordLevel(x.r, x.p)]++; });
    return c;
  }
  function levelBar(c, total) {
    total = total || c.reduce(function (a, b) { return a + b; }, 0) || 1;
    return '<div class="bar">' + [3, 2, 1].map(function (i) { return '<i style="width:' + (100 * c[i] / total) + '%;background:var(--l' + i + ')"></i>'; }).join('') + '</div>' +
      '<div class="legend"><span><b style="background:var(--l3)"></b>完全習得 ' + c[3] + '</span><span><b style="background:var(--l2)"></b>定着中 ' + c[2] + '</span><span><b style="background:var(--l1)"></b>学習中 ' + c[1] + '</span><span><b style="background:var(--l0)"></b>未学習 ' + c[0] + '</span></div>';
  }
  function streak() {
    var n = 0, d = new Date(); d.setHours(12);
    var act = function (l) { return l && (l.rev + l.newW + l.sRev + l.newS > 0); };
    if (!act(S.log[dkey(d.getTime())])) d.setDate(d.getDate() - 1);   // 今日はまだ始めていないだけなら、昨日までの連続を出す
    for (var guard = 0; guard < 400; guard++) {   // 休みの曜日は、やらなくても連続が途切れない(やった日は数に入る)
      var l = S.log[dkey(d.getTime())];
      if (act(l)) n++; else if (!C.isOff(d.getTime(), off()) || d.getTime() < S.start) break;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }
  function unseenWords() { return WORDS.filter(function (w) { return !S.cards[w.id + ':r']; }).length; }
  function deckNote(q) {   // 収録の単語が、あと何日分残っているか
    var left = unseenWords(), days = q.n ? Math.floor(left / q.n) : 99;
    if (days >= 30) return '';
    return '<div class="warnbox">まだ出していない単語は残り' + left + '語です（今のペースで約' + days + '日分）。' + (left ? '' : '新しい単語は出ませんが、復習は続きます。') + '<a href="#plan">計画 › 単語を追加</a>から、お手持ちの単語帳の範囲を追加できます。</div>';
  }
  function backupNote() {  // この端末だけに保存している時は、2週間ごとに書き出しをすすめる
    if (CAP.home) return '';
    var last = S.lastExport || S.start || 0, n = Object.keys(S.cards).length;
    if (n < 50 || now() - last < 14 * C.DAY) return '';
    return '<div class="note">💾 記録はこの端末だけに保存されています。機種変更や故障に備えて、<a href="#plan">計画 › 記録を書き出す</a>でファイルに保存しておきましょう（2週間に1回が目安です）。</div>';
  }
  function passageOfDay() {   // 学習日ごとに1本進める(休みの日を飛ばしても、素材を取りこぼさない)
    var d = Math.max(0, C.studyDays(S.start, now(), off()) + (+S.settings.pShift || 0)); return { i: d % PASSAGES.length, p: PASSAGES[d % PASSAGES.length] };
  }

  function todayTasks() {
    var d = Math.max(0, today()), ph = C.phaseOf(d), log = L(), q = quota(), pd = passageOfDay();
    var nw = nextWordCard(true), ns = nextSentence(true), sl = sentLeft();
    var wordsDone = !nw || nw.kind === 'early';
    var sDone = log.newS + log.sRev > 0 && (!ns || ns.kind === 'early');
    var matDone = ['listen', 'read', 'aloud', 'shadow', 'dict'].filter(function (k) { return log.mat[k]; }).length >= 4, wl = wordsLeft(), rp = duePassages().filter(function (x) { return !x.done; }).length;
    var tasks = [
      { href: '#words', done: wordsDone, t: '① 単語（間隔反復）', m: Math.round((wl.all * secPerCard() * 1.25 + Math.max(0, q.n - log.newW) * 30) / 60), d: '新しい語 ' + log.newW + '/' + q.n + '語・残りの復習 ' + wl.all + '枚' },   // 今日の実際の枚数から出す
      { href: '#flash', done: sDone, t: '② 瞬間英作文', d: '日本語を見て、2〜3秒で英語を' + (train() ? '口パクで言います' : '口に出します') + '（残り: 新しい文' + sl.fresh + '・復習' + sl.due + '）', m: Math.round((sl.due + sl.fresh * 1.6) * secPerCard(true) / 60) },
      { href: '#material', done: matDone, t: '③ 今日の素材「' + pd.p.t + '」', d: '耳チェック → 意味 → 聞き取れなかった文だけ練習' + (rp ? '・前の素材の復習 ' + rp + '本' : ''), m: matMinutes() }
    ];
    tasks.forEach(function (x) { x.d += x.done ? '' : '・約' + Math.max(1, x.m) + '分'; });
    // 電車モードは、電車の中でできる①②③だけにする(家で声を出す・人と話す は出さない)
    if (ph.talk && !train()) tasks.push({ href: '#output', done: log.talk, t: '④ 人と話す', d: ph.speak + '（25分）。言えなかった表現は単語帳に入れましょう' });
    return tasks;
  }
  function memoryState() {   // 忘却曲線から、学んだ語のうち今思い出せる見込みの数を出す(語ごとに、英→日のカードで計算)
    var n = 0, sum = 0, t = now();
    WORDS.forEach(function (w) { var c = S.cards[w.id + ':r']; if (c && c.reps && c.state !== 'new') { n++; sum += C.recallNow(c, t); } });
    return { n: n, now: Math.round(sum) };
  }
  function memoryLine() {
    var m = memoryState(), o = recallStats(); if (!m.n) return '';
    return '<p class="small" style="margin:8px 0 0">🧠 学んだ' + m.n + '語のうち、今思い出せる見込みは<b>約' + m.now + '語（' + Math.round(100 * m.now / m.n) + '%）</b>です。' +
      (o.n >= 50 ? '直近30日の復習で実際に思い出せた割合は<b>' + Math.round(100 * o.ok / o.n) + '%</b>（目標 90%）です。' : '') + '</p>';
  }
  /* 計画の立て直しの案内と、1日の時間の選択(計画の画面でも使う) */
  function planChoice() {
    return '<div class="row" style="margin-top:10px">' + [20, 30, 45].map(function (b) {
      return '<button class="grow' + (b === budget() ? ' primary' : '') + '" data-budget="' + b + '">' + b + '分<br><span class="small">新しい語 ' + paceFor(b) + '</span></button>'; }).join('') + '</div>' +
      '<p class="small" style="margin:10px 0 0">1日' + budget() + '分: 新しい語 約' + paceFor(budget()) + '語 ＋ 復習（最大 約' + Math.floor((C.BUDGET[budget()].w * 60 - paceFor(budget()) * 30) / secPerCard() / 1.25) + '枚）、瞬間英作文の新しい文 ' + (+S.settings.sentNew || 5) + '文、素材1本。<br>' +
      (restWords() ? (finishDay(paceFor(budget())) <= newEnd() ? '🏁 残り' + restWords() + '語を<b>' + md(finishDay(paceFor(budget()))) + 'ごろ</b>に学び終え、そのあとは' + md(planEnd()) + 'まで復習で仕上げます。' :
        '⚠️ この時間では、' + md(newEnd()) + 'までに約' + Math.min(restWords(), Math.round(paceFor(budget()) * 0.9 * restDays())) + '語まで進みます（残り' + restWords() + '語）。') : '収録の語はすべて出し終えています。') + '</p>';
  }
  function replanCard() {
    var g = S.rp.gap;
    return '<div class="card" id="rpCard"><h2>🔄 続けられる計画に立て直しました</h2><p class="muted small">' + (g ? '前回から' + g + '学習日あいたので、' + (S.rp.keep ? '終わりの日はそのままで、量を計算し直しました。' : '終わりの日をその分だけ後ろへずらし、休む前の続きから始めます。遅れは残りません。') : '1日の時間の中で必ず終わる量にしました。') + '時間は、いつでも「計画」で変えられます。</p>' +
      planChoice() + (g ? '<label class="small row" style="gap:6px;margin-top:10px"><input type="checkbox" id="rpKeep"' + (S.rp.keep ? ' checked' : '') + '> 終わりの日を変えない（1日の新しい語が増えます）</label>' : '') +
      '<button id="rpOk" class="primary" style="width:100%;margin-top:12px">この計画で始める</button></div>';
  }
  function bindPlan(el) {
    el.querySelectorAll('[data-budget]').forEach(function (b) { b.onclick = function () { var y = window.scrollY; S.settings.budget = +b.dataset.budget; S.settings.sentNew = C.BUDGET[S.settings.budget].sn; save(); route(); window.scrollTo(0, y); }; });
    if ($('#rpKeep')) $('#rpKeep').onchange = function () { S.rp.keep = this.checked; applyReplan(); save('all'); route(); };
    if ($('#rpOk')) $('#rpOk').onclick = function () { S.rp.ok = 1; save(); route(); };
  }
  views.today = function (el) {
    var d = Math.max(0, today()), ph = C.phaseOf(d), log = L(), q = quota();
    var lv = vocabLevels(), pd = passageOfDay();
    var tasks = todayTasks();
    var doneN = tasks.filter(function (x) { return x.done; }).length, allDone = doneN === tasks.length, left = tasks.reduce(function (a, x) { return a + (x.done || !x.m ? 0 : Math.max(1, x.m)); }, 0), wl = wordsLeft();
    var nextT = tasks.find(function (x) { return !x.done; });   // 次にやること(駅に着くまでの短い時間でも、迷わず1タップで始められるように)
    el.innerHTML =

      '<div class="card hero"><div class="row"><span class="tag">' + esc(ph.name.split(':')[0]) + '</span></div>' +
      '<div class="herotitle">' + (d + 1) + '日目</div><div class="herosub">' + esc(ph.name.split(': ')[1] || '') + '</div>' +
      '<div class="phase">' + C.PHASES.map(function (p, i) { return '<i class="' + (i < ph.index ? 'past' : i === ph.index ? 'now' : '') + '"></i>'; }).join('') + '</div>' +
      '<div class="kpi"><div><b>' + C.studyDays(now() + C.DAY, planEnd(), off()) + '</b><span>残りの学習日</span></div><div><b>' + streak() + '</b><span>日連続</span></div><div><b>' + lv[3] + '</b><span>完全習得の語</span></div></div></div>' +
      (S.rp && !S.rp.ok ? replanCard() : '') +
      (eveningSents().length ? '<a class="note" href="#flash" style="display:block;margin:12px 0;color:inherit;text-decoration:none">🌙 <b>今日言えなかった' + eveningSents().length + '文の確認</b>ができます。もう一度だけ言ってみましょう ›</a>' : '') +
      (eveningCards().length ? '<a class="note" href="#words" style="display:block;margin:12px 0;color:inherit;text-decoration:none">🌙 <b>今日覚えた' + eveningCards().length + '語の確認</b>（約' + Math.max(1, Math.round(eveningCards().length * 7 / 60)) + '分）ができます。覚えた当日がいちばん忘れやすいので、寝る前か帰りの電車で1回思い出しておきましょう ›</a>' : '') +
      (offToday() && !allDone ? '<div class="note">🌿 今日は休みの日です。やらなくても連続記録は途切れず、復習も次の学習日に回ります。時間がある時は、いつもどおり進められます。</div>' : '') +
      '<div class="card' + (allDone ? ' alldone' : '') + '"><h2>今日のメニュー <span class="muted small">' + doneN + '/' + tasks.length + (left ? '・残り約' + left + '分' : '') + '</span></h2>' +
      (allDone ? '<div class="donebanner">🏆 今日のメニューはすべて完了しました。お疲れさまでした！</div><a class="nextgo ghost" href="#listen">🎧 時間があれば、耳で復習 ›</a>' : '<a class="nextgo" href="' + nextT.href + '">▶ 次をやる: ' + esc(nextT.t.replace(/^[①-⑳]\s*/, '')) + '</a>') +
      tasks.map(function (x) { if (x.aloud) return '<div class="task' + (x.done ? ' done' : '') + '" id="aloudTask" style="cursor:pointer"><span class="chk">' + (x.done ? '✓' : '') + '</span><span class="grow"><span class="t">' + esc(x.t) + '</span><br><span class="d">' + esc(x.d) + '</span></span></div>'; return '<a class="task' + (x.done ? ' done' : '') + '" href="' + x.href + '" style="color:inherit;text-decoration:none"><span class="chk">' + (x.done ? '✓' : '') + '</span><span class="grow"><span class="t">' + esc(x.t) + '</span><br><span class="d">' + esc(x.d) + '</span></span><span class="muted">›</span></a>'; }).join('') +
      '<p class="muted small" style="margin:8px 0 0">' + (q.n && restWords() ? '🏁 このペースなら、<b>' + md(finishDay(q.pace)) + 'ごろ</b>に収録の語をすべて学び終えます。' : '') + '新しい語の数: ' + esc(q.reason) + '。忙しい日は①だけでもかまいません。休んでも、次の日の量は大きく増えません。</p></div>' +
      '<div class="card"><h2>語彙（' + WORDS.length + '語中）</h2>' + levelBar(lv) + memoryLine() +
      '<p class="muted small" style="margin:8px 0 0">完全習得とは、英→日と日→英（つづりまで）の両方を、3週間あけても思い出せた語のことです。目標 ' + plan().target + '語のうち、中学英語と当たり前の語 約' + plan().known + '語はすでに知っているものとして省き、日常生活で使う語から出題しています。' +
      '</p></div>' +
      (train() ? '<div class="note"><b>電車モード</b>: メニューは電車の中でできる①②③だけです。①②は口パクで、③はイヤホンで聞きます。素材の「🔁 リピート」を使うと、1文ごとに口パクでまねする間が入ります。</div>' : '') +
      deckNote(q) + backupNote() +
      (wl.hold ? '<div class="note">復習がたまっているので、今日は間隔の短い（忘れやすい）語から、時間に入る分だけを出します。残り' + wl.hold + '枚は、明日以降に自動で分けて出します。</div>' : '');
    el.insertAdjacentHTML('beforeend', '<a class="card" href="#listen" style="display:block;color:inherit;text-decoration:none"><h2 style="margin:0">🎧 耳で復習（画面を見ない）</h2><p class="muted small" style="margin:4px 0 0">日本語、考える間（口パクで英語を言う）、英語の順に自動で流れます。歩きながらや満員電車の中でも使えます。イヤホンをおすすめします</p></a>');
    bindPlan(el);
    if (allDone) setTimeout(celebrateAll, 300);
  };

  /* ---------- 単語 ---------- */
  views.words = function (el) {
    var item = nextWordCard();
    var log = L(), q = quota();
    var head = '<div class="row muted small"><span class="grow">新出 ' + log.newW + '/' + q.n + ' ・ 復習 ' + log.rev + ' 済 ・ 残り ' + wordsLeft().all + '</span><a href="#words/list">一覧</a></div>';
    if ((location.hash || '').indexOf('/list') > 0) return wordList(el);
    if (!item) {
      el.innerHTML = head + '<div class="card flash"><div class="mid">今日の単語は終わりです</div><p class="muted">次の復習は ' + nextDueText() + 'です。<br>続ける場合は<a href="#flash">瞬間英作文</a>へ進みましょう。</p>' +
        (wordsLeft().hold ? '<p class="muted small">時間に入らなかった復習' + wordsLeft().hold + '枚は、明日以降に自動で分けて出します。</p><button id="moreR">復習をあと20枚する</button> ' : '') +
        (restWords() ? '<button id="more">新しい語をあと5語増やす</button>' : '') + '</div>';
      if ($('#more')) $('#more').onclick = function () { q.n = log.newW + 5; save(); route(); };
      if ($('#moreR')) $('#moreR').onclick = function () { q.rev = (log.rv || 0) + 20; save(); route(); };
      if (log.newW + log.rev > 0) setTimeout(function () { celebrate('words', '今日の単語が完了しました！', '新出 ' + log.newW + '語・復習 ' + log.rev + '枚') || celebrateAll(); }, 200);
      return;
    }
    var c = item.card, wid = c.id.slice(0, -2), w = WMAP[wid], isP = c.dir === 'p', t = now();
    var kf = myFactor(), eve = item.kind === 'eve', pv = C.preview(c, t, kf), ex = EX[w.en.toLowerCase()];
    var isNew = item.kind === 'new';
    // 日→英は、例文がある語は2回に1回「例文の穴埋め」で出す(使い方まで思い出す)
    var cloze = isP && ex && c.reps % 2 === 1;
    function exHtml(mode) {   // mode: 'mark' 語を太字 / 'blank' 語を穴に
      return C.exParts(ex.en).map(function (p) { return p.hit ? (mode === 'blank' ? '<span class="blank">' + '＿'.repeat(Math.min(8, Math.max(3, p.t.length / 2 | 0))) + '</span>' : '<b>' + esc(p.t) + '</b>') : esc(p.t); }).join('');
    }
    var answerText = cloze ? C.exAnswer(ex.en) : w.en;
    var front, back;
    if (isP && cloze) {
      front = '<div class="muted small" style="margin-top:14px">意味: ' + esc(w.ja) + '</div><div class="ex" style="font-size:20px">' + exHtml('blank') + '</div><div class="muted small">' + esc(ex.ja) + '</div>';
      back = '<b style="font-size:24px">' + esc(answerText) + '</b> <button class="icon" id="say2">🔊</button><div class="ex">' + exHtml('mark') + '</div><div id="chk"></div>';
    } else if (isP) {
      front = '<div class="big" style="font-size:24px;margin-top:14px">' + esc(w.ja) + '</div>';
      back = '<b style="font-size:26px">' + esc(w.en) + '</b> <button class="icon" id="say2">🔊</button>' + (ex ? '<div class="ex">' + exHtml('mark') + '</div><div class="muted small">' + esc(ex.ja) + '</div>' : '') + '<div id="chk"></div>';
    } else {
      // 初めての語は例文ごと見せて、場面から意味を推測させる。復習では語だけ(意味を思い出す)
      front = '<div class="big" style="margin-top:14px">' + esc(w.en) + '</div><div style="margin-top:8px"><button class="icon" id="say">🔊 発音</button>' + (ex ? ' <button class="icon" id="sayEx">🔊 例文</button>' : '') + '</div>' +
        (isNew && ex ? '<div class="ex">' + exHtml('mark') + '</div><div class="muted small">例文から意味を推測してから「答えを見る」を押してください</div>' : '');
      back = '<div style="font-size:21px">' + esc(w.ja) + '</div>' + (ex ? (isNew ? '' : '<div class="ex">' + exHtml('mark') + '</div>') + '<div class="muted small">' + esc(ex.ja) + '</div>' : '');
    }
    el.innerHTML = head +
      '<div class="card flash">' +
      '<div>' + (isNew ? '<span class="tag">新しい語</span>' : eve ? '<span class="tag">🌙 今日の確認</span>' : c.state === 'review' ? '<span class="tag">復習</span>' : '<span class="tag warn">' + (c.state === 'relearning' ? '学び直し' : '学習中') + '</span>') +
      (c.lapses ? '<span class="tag warn" title="間違えた回数が多い語ほど、次に出るまでの間隔を短くしています">✕' + c.lapses + '回 → 間隔 ×' + C.missFactor(c.lapses).toFixed(1) + '</span>' : '') +
      '<span class="tag">' + (cloze ? '穴埋め（使える？）' : isP ? '日→英（言える？）' : '英→日（わかる？）') + '</span><span class="muted small">' + esc(stageName(w.stage)) + '</span></div>' +
      front +
      (isP ? '<input type="text" id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (cloze ? '例文に合う形で' : '原形で') + (train() ? '入力（口パクで言ってから）' : '入力（または口で言ってから「答え」）') + '" style="margin-top:14px;text-align:center">' : '') +
      '<div id="back" class="hide"><div class="ans">' + back + '</div>' +
      '<div class="grades">' + ['もう一度', '難しい', 'できた', '簡単'].map(function (g, i) { return '<button class="g' + (i + 1) + '" data-g="' + (i + 1) + '">' + g + '<small>' + C.fmtIvl(pv[i]) + '</small></button>'; }).join('') + '</div>' +
      (isNew ? '<p class="muted small" style="margin:8px 0 0">知らなかった語は「もう一度」を押してください。1分後と10分後にもう一度出るので、そこで自分で思い出します。</p>' : '') + '</div>' +
      '<div id="front" style="margin-top:16px" class="row" ><span class="grow"></span>' + (isNew ? '<button id="known">もう知っている</button>' : '') + '<button class="primary" id="show">答えを見る</button><span class="grow"></span></div>' +
      '</div><p class="muted small">コツ: 答えを見る前に、必ず' + (train() ? '口パクで（唇と舌をしっかり動かして）' : '声に出して') + '答えを出しましょう。思い出そうとする努力そのものが記憶を強くします（検索練習）。</p>';
    var exSpoken = ex ? C.exPlain(ex.en) : '';
    if (!isP) {
      $('#say').onclick = function () { speak(w.en); };
      if ($('#sayEx')) $('#sayEx').onclick = function () { speak(exSpoken); };
      if (isNew && ex) speakLines([w.en, exSpoken], null, function () {}, function () {});   // 初めての語は語と例文を続けて
      else if (c.reps < 2) speak(w.en, null, null, true);
    }
    function show() {
      $('#back').classList.remove('hide'); $('#front').classList.add('hide');
      if (isP) {
        if (ex) speakLines([answerText, exSpoken], null, function () {}, function () {}); else speak(w.en, null, null, true);
        $('#say2').onclick = function () { if (ex) speakLines([answerText, exSpoken], null, function () {}, function () {}); else speak(w.en); };
        var a2 = ($('#ans').value || '').trim();
        if (a2) {
          // 単語だけの問題でも穴埋めでも同じ基準: 原形・例文の形・規則的な変化(-ed など)はどれも正解
          /* 決まり: 単語だけの問題は原形、穴埋めは例文に合う形で答える(どちらの問題でも同じ基準)。
             形だけ違う時(同じ語の -ed / -ing など)は、語は思い出せているので「もう一度」ではなく「難しい」にする */
          var jw = C.judgeWord(w.en, ex ? C.exAnswer(ex.en) : '', a2, cloze), ok = jw.exact;
          var sug = ok ? 3 : jw.ok || jw.score >= 70 ? 2 : 1;
          $('#chk').innerHTML = ok ? '' : '<p class="small" style="margin:6px 0 0">あなた: <span class="diff"><span class="ng">' + esc(a2) + '</span></span>' +
            (jw.ok ? '<br><span class="muted">語は合っています。' + (cloze ? '穴埋めは例文に合う形（' + esc(answerText) + '）' : '単語の問題は原形（' + esc(w.en) + '）') + 'で答えます</span>' : '') + '</p>';
          autoGrade(el, C.carryGrade(sug, c.lg));
        }
      } else if (!isNew && ex) speak(exSpoken, null, null, true);
    }
    $('#show').onclick = show;
    if (isP) { $('#ans').focus(); $('#ans').onkeydown = enterTwice(el, show); }
    if ($('#known')) $('#known').onclick = function () { S.cards[c.id] = C.adjustDue(C.markKnown(c, now()), off()); log.newW++; save([c.id]); route(); };
    el.querySelectorAll('.grades button').forEach(function (b) {
      b.onclick = function () {
        var g = +b.dataset.g;
        var tn = now(), nc = C.review(c, g, tn, kf), ids = [c.id];
        nc = eve && nc.state === 'review' ? nc : place(nc, S.cards, c.id);   // 当日の確認で言えた時は、予定を動かさない
        log.tn = (log.tn || 0) + 1; log.ts = Math.round((log.ts || 0) + Math.min(40, (tn - t) / 1000));
        if (eve) nc.chk = 1;
        if (!c.reps) nc.born = dkey();   // 覚えた日(寝る前の確認に使う)
        S.cards[c.id] = nc; nc.lg = g;
        if (isP && !eve && c.state === 'review' && g >= 3) {   // 日→英で言えたら、英→日も復習したことにする(同じ語を二度聞かない)
          var sb = sibling(c), cr = C.creditRecognition(sb, tn);
          if (cr) { S.cards[sb.id] = place(cr, S.cards, sb.id); ids.push(sb.id); }
        }   // 前回の評価を覚えておく(次の自動判定の基準)
        if (!eve && c.state === 'review') { log.rn = (log.rn || 0) + 1; log.rk = (log.rk || 0) + (g > 1 ? 1 : 0); log.rp = Math.round(((log.rp || 0) + C.recallNow(c, tn)) * 1000) / 1000; }   // 実際に思い出せた割合と、忘却曲線の予測
        if (eve) log.eve = (log.eve || 0) + 1;
        else if (item.kind === 'new') { log.newW++; log.since = 0; } else { log.since = (log.since || 0) + 1; if (c.state === 'review') log.rev++; if (countable(c)) log.rv = (log.rv || 0) + 1; }   // since: 前の新出から何枚答えたか
        save(ids); route();
      };
    });
  };
  /* 入力欄で改行(Enter): 1回目で答えを見る。2回目で、色の付いたおすすめの評価を押して次の問題へ
     (おすすめが無い時=何も入力せずに答えを見た時は、自分で評価を選ぶ) */
  /* 入力(または音声)で答えた時は、アプリの判定をそのまま使う。評価の4つのボタンは隠して「次へ」だけにする
     (判定とボタンの二重になっていたため)。打ち間違いなどで判定が違う時だけ「判定を変える」でボタンを出す */
  function autoGrade(el, sug) {
    var g = el.querySelector('.grades'), b = g && g.querySelector('[data-g="' + sug + '"]'); if (!b || el.querySelector('.autog, .autochg')) return;
    b.classList.add('sug');
    var name = b.firstChild.textContent, when = b.querySelector('small') ? b.querySelector('small').textContent : '';
    g.classList.add('hide');
    g.insertAdjacentHTML('beforebegin', '<div class="autog g' + sug + '"><span class="grow">判定: <b>' + esc(name) + '</b>' + (when ? '<span class="muted small">（次は' + esc(when) + '後）</span>' : '') + '</span>' +
      '<button class="primary" id="agNext">次へ ›</button></div><div class="autochg"><a href="javascript:void 0" id="agChg">判定を変える</a></div>');
    $('#agNext', el).onclick = function () { b.click(); };
    $('#agChg', el).onclick = function () { g.classList.remove('hide'); this.parentNode.remove(); el.querySelector('.autog').remove(); };
  }
  function enterTwice(el, show) {
    return function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;   // 日本語入力の確定の Enter は数えない
      e.preventDefault();
      if ($('#back', el).classList.contains('hide')) return show();
      var b = el.querySelector('.grades button.sug');
      if (b) b.click(); else toast('評価のボタンを選んでください');
    };
  }
  function stageName(id) { var s = WORD_STAGES.find(function (x) { return x.id === id; }); return s ? s.name : id === 'M' ? '自分の表現' : '追加した語'; }
  function nextDueText() {
    var ds = Object.keys(S.cards).map(function (k) { return dueAt(S.cards[k]); }).filter(function (x) { return x > now(); }).sort(function (a, b) { return a - b; });
    return ds.length ? C.fmtIvl(ds[0] - now()) + '後' : '—';
  }
  function wordList(el) {
    var f = (S._f || 'all');
    var rows = WORDS.map(function (w) { var x = cardsOfWord(w); return { w: w, lv: C.wordLevel(x.r, x.p), r: x.r, p: x.p }; });
    var filt = rows.filter(function (r) { return f === 'all' || String(r.lv) === f || r.w.stage === f; });
    el.innerHTML = '<div class="row"><a href="#words">‹ 単語にもどる</a></div><div class="card"><h2>単語の一覧</h2>' + levelBar(vocabLevels()) +
      '<div class="row" style="margin-top:10px"><select id="f">' +
      [['all', 'すべて'], ['3', '完全習得'], ['2', '定着中'], ['1', '学習中'], ['0', '未学習']].concat(WORD_STAGES.map(function (s) { return [s.id, s.name]; })).concat([['M', '自分の表現'], ['X', '追加した語']])
        .map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === f ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<p class="muted small">' + filt.length + '語</p><table><tr><th>英語</th><th>意味</th><th>状態</th></tr>' +
      filt.slice(0, 400).map(function (r) {
        return '<tr><td><a href="javascript:void 0" data-say="' + esc(r.w.en) + '">' + esc(r.w.en) + '</a></td><td>' + esc(r.w.ja) + '</td><td class="small">' +
          ['未', '学習中', '定着中', '完全習得'][r.lv] + (((r.r && r.r.lapses) || 0) + ((r.p && r.p.lapses) || 0) ? ' <span class="small" style="color:var(--warn)">✕' + (((r.r && r.r.lapses) || 0) + ((r.p && r.p.lapses) || 0)) + '</span>' : '') + (r.r && r.r.state === 'review' ? '<br><span class="muted">' + Math.round(r.r.ivl) + '日' + (r.p && r.p.state === 'review' ? '/' + Math.round(r.p.ivl) + '日' : '') + '</span>' : '') + '</td></tr>';
      }).join('') + '</table>' + (filt.length > 400 ? '<p class="muted small">最初の400語を表示しています</p>' : '') + '</div>';
    $('#f').onchange = function () { S._f = this.value; wordList(el); };
    el.querySelectorAll('[data-say]').forEach(function (a) { a.onclick = function () { speak(a.dataset.say); }; });
  }

  /* ---------- 瞬間英作文 ---------- */
  // 1日の新しい文と復習の数。単語と同じく、その日の最初に決め、時間に入る分だけを出す
  function sentQ() {
    var log = L(), per = +S.settings.sentNew || 5, sig = budget() + '/' + per;
    if (log.qs && log.qs.sig === sig) return log.qs;
    var sec = secPerCard(true), due = dueSents(endOfToday()).filter(function (c) { return c.state === 'review'; }).length + (log.sv || 0), T = C.BUDGET[budget()].s * 60;
    var n = due * sec > T * 1.5 ? Math.ceil(per / 2) : per;   // 復習がたまっている日は、新しい文を半分にする
    log.qs = { sig: sig, n: n, rev: Math.min(due, Math.max(8, Math.floor(T / sec))) }; return log.qs;
  }
  function sentQuota() { return sentQ().n; }
  var lastG = 0;
  function sentCards() { return Object.keys(S.sent).map(function (k) { return S.sent[k]; }).filter(function (c) { return SMAP[c.id]; }); }
  function dueSents(t) {   // 学習中 → 間隔の短い文の順。同じ型が続かないように混ぜる(型を選ぶ所から練習になる)
    var a = sentCards().filter(function (c) { return dueAt(c) <= t; }).sort(function (a, b) { return ((a.state === 'review') - (b.state === 'review')) || (a.ivl - b.ivl) || (a.due - b.due); });
    var i = a.length && a[0].state === 'review' ? a.findIndex(function (c) { return SMAP[c.id].g !== lastG; }) : 0;
    if (i > 0) a.unshift(a.splice(i, 1)[0]);
    return a;
  }
  // 当日の確認: 初めて見て言えなかった文だけを、4時間以上あけて1回(言えた文は省く)
  function eveningSents() {
    var t = now(), k = dkey();
    return sentCards().filter(function (c) { return c.born === k && !c.chk && c.f <= 2 && c.state === 'review' && t - c.last >= 4 * 3600000; });
  }
  function nextSentence(noEve) {
    var t = now(), log = L(), ph = C.phaseOf(Math.max(0, today()));
    var room = sentQ().rev - (log.sv || 0), due = dueSents(t).filter(function (c) { return c.state !== 'review' || room > 0; }), eve = noEve ? [] : eveningSents();
    if (eve.length && !(due[0] && due[0].state !== 'review')) return { card: eve[0], kind: 'eve' };
    if (due.length) return { card: due[0], kind: 'due' };
    if (log.newS < sentQuota()) {
      var s = C.pickSentence(SENTS, S.sent, ph.grammar[1]);
      if (s) return { card: C.newCard(s.id, 's', t), kind: 'new' };
    }
    var soon = sentCards().filter(function (c) { return c.state !== 'review' && c.due <= t + 20 * 60000; });
    if (soon.length) return { card: soon[0], kind: 'early' };
    return null;
  }
  function sentLeft() {
    var g = C.phaseOf(Math.max(0, today())).grammar[1], rest = SENTS.filter(function (x) { return !S.sent[x.id] && x.g <= g; }).length;
    var a = dueSents(endOfToday()), rv = a.filter(function (c) { return c.state === 'review'; }).length;
    return { due: a.length - rv + Math.min(rv, Math.max(0, sentQ().rev - (L().sv || 0))), fresh: Math.min(rest, Math.max(0, sentQuota() - L().newS)) };
  }
  var timerH = null;
  views.flash = function (el) {
    clearInterval(timerH);
    var item = nextSentence(), log = L();
    var head = '<div class="row muted small"><span class="grow">今日 ' + (log.newS + log.sRev) + '文 ・ 新しい文 ' + log.newS + '/' + sentQuota() + '（残りの復習 ' + sentLeft().due + '）</span><a href="#flash/types">型の一覧</a></div>';
    if ((location.hash || '').indexOf('/types') > 0) return sentTypes(el);
    if (!item) {
      el.innerHTML = head + '<div class="card flash"><div class="mid">今日の瞬間英作文は終わりです</div><p class="muted">同じ文を、反射で言えるようになるまで何度も繰り返します。<br>明日また出題されます。</p><button id="more">あと5文練習する</button></div>';
      $('#more').onclick = function () { sentQ().n = log.newS + 5; save(); route(); };
      if (log.newS + log.sRev > 0) setTimeout(function () { celebrate('flash', '瞬間英作文が完了しました！', '今日 ' + (log.newS + log.sRev) + '文') || celebrateAll(); }, 200);
      return;
    }
    var c = item.card, s = SMAP[c.id], gname = (GRAMMAR.find(function (g) { return g.id === s.g; }) || {}).name;
    var kf = myFactor(true), eve = item.kind === 'eve', pv = C.preview(c, now(), kf);
    el.innerHTML = head + '<div class="card flash"><div><span class="tag">' + esc(gname) + '</span>' + (item.kind === 'new' ? '<span class="tag">初めて</span>' : eve ? '<span class="tag">🌙 今日の確認</span>' : '') + '</div>' +
      '<div class="mid" style="margin-top:14px">' + esc(s.ja) + '</div>' +
      '<div class="timer"><i id="tbar"></i></div>' +
      '<div class="row" style="justify-content:center"><button id="mic" class="icon">🎤 言う</button><button id="show" class="primary">答え</button></div>' +
      '<input type="text" id="typed" placeholder="' + (train() ? '口パクで言えたら「答え」を押してください。入力は打ちたい時だけで大丈夫です' : '（マイクが使えない時は入力してください）') + '" autocomplete="off" autocapitalize="off" style="margin-top:10px;text-align:center">' +
      '<div id="heard" class="muted small" style="margin-top:6px"></div>' +
      '<div id="back" class="hide"><div class="ans"><b>' + esc(s.en) + '</b> <button class="icon" id="say">🔊</button></div>' +
      (s.alt.length > 1 ? '<div class="muted small">別の言い方: ' + s.alt.slice(1).map(esc).join(' / ') + '</div>' : '') +
      '<div id="cmp" style="margin-top:8px"></div>' +
      '<div class="grades">' + ['言えない', 'つかえた', '言えた', '即答'].map(function (g, i) { return '<button class="g' + (i + 1) + '" data-g="' + (i + 1) + '">' + g + '<small>' + C.fmtIvl(pv[i]) + '</small></button>'; }).join('') + '</div>' +
      '<p class="muted small">「言えた」でも、' + (train() ? '口パクで' : '口に出して') + '3回くり返してから次へ。</p></div></div>' +
      '<p class="muted small">' + (train() ? '電車モード: 声は出さずに、唇と舌を本番どおりに動かしてください。頭の中で読むだけ（黙読）にならないようにしましょう。' : '') + '日本語を見たら、考え込まずに2〜3秒で英語を口に出しましょう。書くよりも速く言うことで、「知っている文法」を「使える文法」に変えていきます。</p>';
    var t0 = Date.now(), bar = $('#tbar');
    timerH = setInterval(function () { var p = Math.min(1, (Date.now() - t0) / 3000); bar.style.width = (p * 100) + '%'; if (p >= 1) clearInterval(timerH); }, 50);
    var said = '';
    function show() {
      clearInterval(timerH);
      $('#back').classList.remove('hide');
      speak(s.en, null, null, true); $('#say').onclick = function () { speak(s.en); };
      var a = said || $('#typed').value.trim();
      if (a) {
        var m = C.bestMatch(s.alt, a), sug = C.gradeFromScore(m.score);
        if (m.score >= 95 && Date.now() - t0 < 4000) sug = 4;
        $('#cmp').innerHTML = '<div class="diff">' + m.words.map(function (x) { return '<span class="' + (x.ok ? 'ok' : 'ng') + '">' + esc(x.w) + '</span>'; }).join('') + '</div>' +
          '<div class="muted small">一致 ' + m.score + '%' + (m.extra.length ? ' ・ 余分: ' + esc(m.extra.join(' ')) : '') + '</div>';
        autoGrade(el, C.carryGrade(sug, c.lg));
      }
    }
    $('#show').onclick = show;
    $('#typed').onkeydown = enterTwice(el, show);
    var micCtl = null;
    if (!canListen()) $('#mic').hidden = true;
    $('#mic').onclick = function () {
      if (micCtl) { micCtl.stop(); return; }
      $('#mic').textContent = '■ 言い終わった';
      micCtl = listen({ onInterim: function (x) { $('#heard').textContent = x; }, onText: function (x) { micCtl = null; said = x; $('#mic').textContent = '🎤 言う'; $('#heard').textContent = x ? '聞き取り: ' + x : '聞き取れませんでした'; if (x) show(); } });
      if (!micCtl) $('#mic').textContent = '🎤 言う';
    };
    el.querySelectorAll('.grades button').forEach(function (b) {
      b.onclick = function () {
        var g = +b.dataset.g, tn = now(), nc = C.review(c, g, tn, kf);
        nc = eve && nc.state === 'review' ? nc : place(nc, S.sent, c.id); nc.lg = g; lastG = s.g;
        if (eve) nc.chk = 1;
        if (!c.reps) { nc.f = g; nc.b = tn; nc.born = dkey(); }   // f: 初めて見た時に言えたか(型が身についたかの判断に使う)
        if (!eve && c.state === 'review') { var q = log.sq || [0, 0, 0]; log.sq = [q[0] + 1, q[1] + (g > 1 ? 1 : 0), Math.round((q[2] + C.recallNow(c, tn)) * 1000) / 1000]; }
        log.sn = (log.sn || 0) + 1; log.ss = Math.round((log.ss || 0) + Math.min(60, (tn - t0) / 1000));
        S.sent[c.id] = nc;
        if (item.kind === 'new') log.newS++; else if (!eve) { log.sRev++; if (c.state === 'review') log.sv = (log.sv || 0) + 1; }
        save(); route();
      };
    });
  };
  function sentTypes(el) {
    var ph = C.phaseOf(Math.max(0, today()));
    el.innerHTML = '<div class="row"><a href="#flash">‹ 瞬間英作文にもどる</a></div><div class="card"><h2>中学文法の型（' + SENTS.length + '文）</h2><p class="muted small">今の段階で出る型: 1〜' + ph.grammar[1] + '。初めて見る文を4つ続けて言えた型は「使える型」とし、残りの文を後回しにして、まだ言えない型に時間を使います。</p><table>' +
      GRAMMAR.map(function (g) {
        var ss = SENTS.filter(function (s) { return s.g === g.id; });
        var m = ss.filter(function (s) { var c = S.sent[s.id]; return c && c.state === 'review' && c.ivl >= 7; }).length;
        var fs = ss.map(function (x) { return S.sent[x.id]; }).filter(function (c) { return c && c.reps; }).sort(function (a, b) { return (a.b || 0) - (b.b || 0); }).map(C.firstGrade);
        return '<tr><td>' + g.id + '. ' + esc(g.name) + (C.patternReady(fs) ? ' <span class="tag">使える型</span>' : '') + '</td><td class="small">' + m + '/' + ss.length + ' 定着</td></tr>';
      }).join('') + '</table></div>';
  }

  /* ---------- 素材 ---------- */
  function splitSentences(t) { return t.match(/[^.!?]+[.!?]+["”]?\s*/g) || [t]; }
  /* 素材は「耳チェック」で聞き取れなかった文だけを練習・復習する。S.psg[番号] = { w: 聞き取れなかった文, st: 復習の段, due: 次の復習, at: 最後にチェックした日 } */
  function psg(i) { S.psg = S.psg || {}; return S.psg[i]; }
  function matMinutes() {   // 目安: 耳チェック2分 + 意味1分 + 全文シャドーイング1分 + 苦手な文1つにつき1.7分(チェック前は2文とみなす)
    var x = psg(passageOfDay().i), w = x && x.at === dkey() ? x.w.length : 2; return Math.round(4 + w * 1.7);
  }
  function duePassages() {   // 今日聞き直す素材(1日3本まで)。チェックの記録がない以前の素材は、1・3・7・16・35 学習日前のものを出す
    var n = C.studyDays(S.start, now(), off()), sh = +S.settings.pShift || 0, log = L(), len = PASSAGES.length, today0 = passageOfDay().i, list = [], seen = {};
    function add(i, d, k) { if (i === today0 || seen[i]) return; seen[i] = 1; list.push({ i: i, d: d, k: k, done: !!(log.pr && log.pr[i]) }); }
    Object.keys(log.pr || {}).forEach(function (i) { add(+i, '今日の復習が終わりました', -1); });
    Object.keys(S.psg || {}).forEach(function (i) { var x = S.psg[i]; if (x.due && C.startOfDay(x.due) <= now() && PASSAGES[i]) add(+i, x.w.length ? '聞き取れなかった' + x.w.length + '文だけ（約' + Math.max(1, Math.round(x.w.length * 0.4)) + '分）' : '全文を1回（約2分）', x.st); });
    [1, 3, 7, 16, 35].forEach(function (g, k) { var i = n + sh - g; if (n - g >= 0 && i >= 0 && !psg(i % len)) add(i % len, g + '学習日前の素材・全文を1回（約2分）', k); });
    return list.sort(function (a, b) { return a.k - b.k; }).slice(0, 3);
  }
  function reviewPassages() {
    var list = duePassages(); if (!list.length) return '';
    return '<div class="card"><h2>🔁 前の素材の復習</h2><p class="muted small">忘れかけた頃に、前に聞き取れなかった文だけをもう一度聞きます。すべて聞き取れた素材は、次の復習までの間隔を広げます。</p>' +
      list.map(function (x) { return '<div class="task' + (x.done ? ' done' : '') + '" data-rp="' + x.i + '" style="cursor:pointer"><span class="chk">' + (x.done ? '✓' : '') + '</span><span class="grow"><span class="t">' + esc(PASSAGES[x.i].t) + '</span><br><span class="d">' + x.d + '</span></span><span class="muted">›</span></div>'; }).join('') + '</div>';
  }
  views.material = function (el) {
    var pd = passageOfDay(), p = pd.p, log = L(), sents = splitSentences(p.en);
    // ‹ › で別の素材を見ている時も、その日のうちだけ(翌日は自動でその日の素材にもどる)
    var idx = S._pi && S._pi.d === dkey() && PASSAGES[S._pi.i] ? S._pi.i : pd.i; p = PASSAGES[idx]; sents = splitSentences(p.en);
    var all = sents.map(function (x, i) { return i; }), rec = psg(idx), chkd = !!rec && rec.at === dkey(), weak = chkd ? rec.w : [], wn = weak.length;
    var only = wn ? '聞き取れなかった' + wn + '文だけ、' : '';
    var steps = [
      ['listen', '1. 耳チェック', '文字を見ずに1文ずつ聞き、聞き取れたかを確かめます。上の「👂 耳チェック」から始めてください'],
      ['read', '2. 意味をつかむ', '英文と訳を見て、わからない語を確認します'],
      ['aloud', '3. ' + (train() ? '口パク音読' : '音読') + ' ×3', only + '意味を思い浮かべながら' + (train() ? '唇と舌を動かして' : '声に出して') + '読みます。「🔁 リピート」を使うと、1文ずつまねできます'],
      ['shadow', '4. ' + (train() ? '口パクシャドーイング' : 'シャドーイング') + ' ×1', '全文を通して、音声の0.5秒後を' + (train() ? '口パクで' : '声に出して') + '追いかけます'],
      ['dict', '5. 書き取り', chkd && !wn ? 'すべて聞き取れたので、今日は省きます' : only + '音だけを頼りに書き取ります。書けない時は「英文を見ながら」にして書き写します']
    ];
    // 再生する範囲: 聞き取れなかった文だけ。手順4(全文を通す)の時は全文。チェック欄で切り替えられる
    var scopeW = wn > 0 && (log.sc ? log.sc === 'w' : !(log.mat.aloud && !log.mat.shadow));
    var dix = wn && log.sc !== 'a' ? weak : all;
    var stepN = steps.filter(function (x) { return log.mat[x[0]]; }).length, matAll = stepN === steps.length;
    el.innerHTML = '<div class="card"><div class="row"><span class="tag">' + esc(p.theme) + '</span><span class="muted small grow">素材 ' + (idx + 1) + '/' + PASSAGES.length + '</span>' +
      '<button class="icon" id="prev">‹</button><button class="icon" id="next">›</button></div>' +
      (idx !== pd.i ? '<div class="row small" style="margin-top:6px"><span class="muted grow">今日の素材ではありません</span><button id="backToday" class="ghost">今日の素材にもどる</button></div>' : '') +
      '<h2 style="margin-top:8px">' + esc(p.t) + '</h2>' +
      '<div class="row prow"><button id="play" class="primary">▶ 聞く</button><button id="slow" aria-pressed="false">🐢 ゆっくり</button><button id="rep" aria-pressed="false" title="1文ごとに、まねする間を入れる">🔁 リピート</button><button id="rew" class="icon" aria-label="最初から" title="最初から">⟲</button></div>' +
      '<div class="row" style="margin-top:6px"><label class="small row" style="gap:4px"><input type="checkbox" id="hideT"> 文字を隠す</label><label class="small row" style="gap:4px"><input type="checkbox" id="showJa"> 訳</label><span class="muted small grow" style="text-align:right">文をタップすると、そこから再生</span></div>' +
      '<div class="timer hide" style="margin-top:6px"><i id="rbar"></i></div>' +
      (wn ? '<label class="small row" style="gap:4px;margin-top:6px"><input type="checkbox" id="scW"' + (scopeW ? ' checked' : '') + '> 聞き取れなかった' + wn + '文だけ再生する</label>' : '') +
      '<div id="ear" class="ear"></div>' +
      '<p class="passage" id="ptext">' + sents.map(function (s, i) { return '<span class="s' + (weak.indexOf(i) >= 0 ? ' weak' : '') + '" data-i="' + i + '">' + esc(s) + '</span>'; }).join('') + '</p>' +
      '<p class="muted hide" id="ja">' + esc(p.ja) + '</p>' +
      '<h3>今日、口で覚える3つの表現</h3><ul class="tight">' + p.chunks.map(function (c, i) { return '<li><a href="javascript:void 0" data-say="' + esc(c) + '">' + esc(c) + '</a>' + (p.cj && p.cj[i] ? '<br><span class="muted small">' + esc(p.cj[i]) + '</span>' : '') + '</li>'; }).join('') + '</ul>' +
      '<button id="addChunks">この3つを単語帳に入れる</button><p class="muted small" style="margin:6px 0 0">手順2に✓を付けると、自動で単語の復習に入ります（忘れる前に、日をあけて出題されます）。</p></div>' +
      '<div class="card' + (matAll ? ' alldone' : '') + '"><h2>手順（約' + (idx === pd.i ? matMinutes() : 8) + '分） <span class="muted small">' + stepN + '/' + steps.length + '</span></h2>' +
      '<div class="steps-bar"><i style="width:' + (100 * stepN / steps.length) + '%"></i></div>' +
      (matAll ? '<div class="donebanner">🎉 今日の素材はすべて完了しました。よく頑張りました！</div>' : '') +
      steps.map(function (s) { return '<div class="task' + (log.mat[s[0]] ? ' done' : '') + (S._popStep === s[0] ? ' pop' : '') + '" data-step="' + s[0] + '" style="cursor:pointer"><span class="chk">' + (log.mat[s[0]] ? '✓' : '') + '</span><span class="grow"><span class="t">' + s[1] + '</span><br><span class="d">' + s[2] + '</span></span></div>'; }).join('') +
      '<p class="muted small">終わった手順をタップすると✓が付きます（1と5は自動で付きます）。</p></div>' + reviewPassages() +
      '<div class="card"><h2>書き取り / 書き写し' + (dix !== all ? ' <span class="muted small">聞き取れなかった' + wn + '文</span>' : '') + '</h2>' +
      '<div class="dnav"><button class="icon" id="dprev" aria-label="前の文">‹</button><select id="dsel">' + dix.map(function (i) { return '<option value="' + i + '">' + (i + 1) + '文目 / ' + sents.length + '</option>'; }).join('') + '</select><button class="icon" id="dnext" aria-label="次の文">›</button></div>' +
      '<div class="dlisten"><button class="listenbtn" id="dplay">🔊 この文を聞く</button><button class="listenbtn slow" id="dslow">🐢 ゆっくり</button></div>' +
      '<label class="small row" style="gap:4px;margin-top:6px"><input type="checkbox" id="dlook"> 英文を見ながら（書き写し）</label>' +
      '<p class="passage hide" id="dsrc"></p><textarea id="dtext" placeholder="聞こえた英文を入力" style="min-height:80px;margin-top:8px"></textarea>' +
      '<div class="danswer"><button id="dmic">🎤 言って確かめる</button><span class="grow"></span><button class="primary" id="dchk" disabled>✓ 答え合わせ</button></div><div id="dres" style="margin-top:10px"></div></div>';
    /* 再生は自由に止めて、続きから・好きな文から始められる。pos = 次に読む文 */
    var cur = null, pos = 0, slow = false;
    function pbtn() {
      $('#play').textContent = cur ? '■ 止める' : pos > 0 ? '▶ 続きから（' + (pos + 1) + '文目）' : '▶ 聞く';
      $('#slow').classList.toggle('on', !!cur && slow); $('#slow').setAttribute('aria-pressed', slow);
      $('#rep').classList.toggle('on', !!S.settings.rep); $('#rep').setAttribute('aria-pressed', !!S.settings.rep);
    }
    function stopPlay() { if (cur) { cur._stop = true; cur = null; stopAudio(); } pbtn(); }
    function playFrom(i, tap) {
      if (cur) cur._stop = true; stopAudio();
      if (i >= sents.length) i = 0;
      // 範囲の中の文から始める時は範囲だけ、範囲の外の文をタップした時はそこから全文を読む
      var ix = (scopeW ? weak : all).filter(function (x) { return x >= i; });
      if (tap ? ix[0] !== i : !ix.length) ix = tap ? all.slice(i) : scopeW ? weak.slice() : all.slice();
      var lines = ix.map(function (x) { return sents[x]; }); lines._ix = ix; cur = lines; pos = ix[0]; pbtn();
      if (S.settings.rep) return repeatLines(lines);
      speakLines(lines, slow ? 0.7 : undefined, function (k) { if (cur === lines) { pos = ix[k]; mark(pos); } }, function () { if (cur === lines) { cur = null; pos = 0; mark(-1); pbtn(); } });
    }
    /* リピート: 1文読むごとに、その文を言えるくらいの間(語数 × 0.5秒 + 1秒)をあける。電車では口パクでまねする */
    function repeatLines(lines) {
      var k = 0, rate = slow ? 0.7 : undefined, bar = $('#rbar'), g = stopGen;
      (function next() {
        if (lines._stop || cur !== lines || g !== stopGen) return;
        if (k >= lines.length) { cur = null; pos = 0; mark(-1); pbtn(); return; }
        pos = lines._ix[k]; mark(pos);
        var line = lines[k];
        sayText(line, 'en', rate).then(function () {
          if (lines._stop || cur !== lines || g !== stopGen) return;
          var ms = (line.trim().split(/\s+/).length * 500 + 1000) / (slow ? 0.75 : 1), t0 = Date.now();
          bar.parentNode.classList.remove('hide');
          var h = setInterval(function () {
            if (lines._stop || cur !== lines || g !== stopGen || !bar.isConnected) { clearInterval(h); bar.parentNode.classList.add('hide'); return; }
            var q = (Date.now() - t0) / ms; bar.style.width = Math.min(100, q * 100) + '%';
            if (q >= 1) { clearInterval(h); bar.parentNode.classList.add('hide'); bar.style.width = '0'; k++; next(); }
          }, 50);
        });
      })();
    }
    $('#rep').onclick = function () { S.settings.rep = !S.settings.rep; save(); toast(S.settings.rep ? 'リピート: 1文ごとに、まねする間が入ります' : 'リピートを止めました（続けて読みます）'); if (cur) playFrom(pos); else pbtn(); };
    function mark(i) { el.querySelectorAll('#ptext .s').forEach(function (s) { s.classList.toggle('on', +s.dataset.i === i); }); }
    $('#play').onclick = function () { if (cur) stopPlay(); else { slow = false; playFrom(pos); } };
    // ゆっくり: 止まっている時は、押すとすぐゆっくり読み始める。再生中は、今の文から速さを切り替える(もう一度押すと普通の速さ)
    $('#slow').onclick = function () { slow = cur ? !slow : true; playFrom(pos); };
    $('#rew').onclick = function () { pos = 0; mark(-1); if (cur) playFrom(0); else pbtn(); };
    el.querySelectorAll('#ptext .s').forEach(function (s) { s.onclick = function () { mark(+s.dataset.i); playFrom(+s.dataset.i, true); }; });
    $('#hideT').onchange = function () { $('#ptext').classList.toggle('blur', this.checked); };
    $('#showJa').onchange = function () { $('#ja').classList.toggle('hide', !this.checked); };
    if ($('#scW')) $('#scW').onchange = function () { log.sc = this.checked ? 'w' : 'a'; var y = window.scrollY; stopPlay(); save(); route(); window.scrollTo(0, y); };
    /* 耳チェック: 1文ずつ「聞く → 英文を見る → 聞き取れたか」。前の素材の復習では、前に聞き取れなかった文だけを出す */
    function ear(list, k, miss) {
      var box = $('#ear'); if (!box) return;
      if (!list) {
        var rv = rec && idx !== pd.i, q = rv && rec.w.length ? rec.w.slice() : all;
        box.innerHTML = (chkd ? '<div class="small">👂 ' + (wn ? '聞き取れなかった文: <b>' + wn + '文</b>（下の点線）。この文だけ練習すれば十分です。' : 'すべて聞き取れました！') + (rec.due ? '次の復習は' + C.fmtIvl(Math.max(C.DAY, C.startOfDay(rec.due) - C.startOfDay(now()))) + '後です。' : 'この素材の復習は終わりです。') + '</div>' : '') +
          '<button id="earGo" class="' + (chkd ? 'ghost' : 'primary') + '">👂 ' + (chkd ? 'もう一度チェックする' : '耳チェックを始める（' + q.length + '文）') + '</button>';
        $('#earGo').onclick = function () { stopPlay(); $('#ptext').classList.add('blur'); $('#ja').classList.add('hide'); ear(chkd ? all : q, 0, []); };
        return;
      }
      if (k >= list.length) return earDone(list, miss);
      var line = sents[list[k]].trim();
      box.innerHTML = '<div class="muted small">👂 耳チェック ' + (k + 1) + '/' + list.length + '</div><div id="earT" class="eart muted">文字を見ずに聞きましょう</div>' +
        '<div class="row"><button id="earP">🔊 もう一度聞く</button><span class="grow"></span><button id="earS" class="primary">英文を見る</button></div>';
      $('#earP').onclick = function () { stopAudio(); speak(line); }; stopAudio(); speak(line, null, null, true);
      $('#earS').onclick = function () {
        $('#earT').textContent = line; $('#earT').classList.remove('muted');
        this.parentNode.innerHTML = '<button id="earN" class="grow">聞き取れなかった</button><button id="earY" class="primary grow">聞き取れた</button>';
        $('#earN').onclick = function () { ear(list, k + 1, miss.concat(list[k])); };
        $('#earY').onclick = function () { ear(list, k + 1, miss); };
      };
    }
    function earDone(list, miss) {
      stopAudio();
      var review = !!rec && idx !== pd.i, nx = chkd ? null : C.passageNext(review ? rec : null, miss.length, list.length, now());
      // 同じ日にもう一度チェックした時は、聞き取れなかった文だけを更新し、復習の段は進めない
      if (chkd) nx = miss.length && !rec.due ? { st: 0, due: now() + C.DAY } : { st: rec.st, due: rec.due };
      S.psg[idx] = { w: miss, st: nx.st, due: nx.due, at: dkey() }; delete log.sc;
      if (idx !== pd.i) { log.pr = log.pr || {}; log.pr[idx] = 1; }
      if (idx === pd.i) { log.mat.listen = 1; if (!miss.length) log.mat.dict = 1; else if (!chkd) delete log.mat.dict; }
      save(); route();
      toast(miss.length ? '聞き取れなかった' + miss.length + '文だけを練習しましょう' : 'すべて聞き取れました！');
    }
    ear();
    el.querySelectorAll('[data-rp]').forEach(function (b) { b.onclick = function () { goP(+b.dataset.rp); window.scrollTo(0, 0); }; });
    function goP(i) { stopPlay(); delete log.sc; S._pi = { d: dkey(), i: i }; save(); route(); }
    $('#prev').onclick = function () { goP((idx + PASSAGES.length - 1) % PASSAGES.length); };
    $('#next').onclick = function () { goP((idx + 1) % PASSAGES.length); };
    if ($('#backToday')) $('#backToday').onclick = function () { goP(pd.i); };
    el.querySelectorAll('[data-say]').forEach(function (a) { a.onclick = function () { stopPlay(); speak(a.dataset.say); }; });
    $('#addChunks').onclick = function () { var n = addMine(p.chunks.map(function (c, i) { return { en: c, ja: chunkJa(p, i) }; })); toast(n + '件を単語帳に入れました'); };
    S._popStep = null;
    el.querySelectorAll('[data-step]').forEach(function (t) { t.onclick = function () {
      var k = t.dataset.step, y = window.scrollY; if (log.mat[k]) delete log.mat[k]; else { log.mat[k] = 1; S._popStep = k; delete log.sc;
        if (k === 'read') { var an = addMine(p.chunks.map(function (c, i) { return { en: c, ja: chunkJa(p, i) }; })); if (an) toast('今日の表現' + an + 'つを、単語の復習に入れました'); } try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) {} }
      save(); route(); window.scrollTo(0, y);
      if (steps.every(function (x) { return log.mat[x[0]]; })) setTimeout(function () { celebrate('mat', '今日の素材が完了しました！', '「' + esc(p.t) + '」の手順をすべて終えました') || celebrateAll(); }, 250);
    }; });
    function dsrc() { return sents[+$('#dsel').value].trim(); }
    $('#dsel').onchange = function () { $('#dtext').value = ''; $('#dres').innerHTML = ''; $('#dsrc').textContent = dsrc(); $('#dchk').disabled = true; };
    function dgo(k) { var n = dix[dix.indexOf(+$('#dsel').value) + k]; if (n == null) return; stopPlay(); $('#dsel').value = n; $('#dsel').onchange(); speak(dsrc()); }
    $('#dprev').onclick = function () { dgo(-1); }; $('#dnext').onclick = function () { dgo(1); };
    $('#dtext').oninput = function () { $('#dchk').disabled = !this.value.trim(); };
    $('#dsrc').textContent = dsrc();
    $('#dlook').onchange = function () { $('#dsrc').classList.toggle('hide', !this.checked); };
    $('#dplay').onclick = function () { stopPlay(); speak(dsrc()); };
    $('#dslow').onclick = function () { stopPlay(); speak(dsrc(), 0.7); };
    function check(text) {
      var m = C.diffWords(dsrc(), text);
      $('#dres').innerHTML = '<div class="diff">' + m.words.map(function (x) { return '<span class="' + (x.ok ? 'ok' : 'ng') + '">' + esc(x.w) + '</span>'; }).join('') + '</div><p class="muted small">一致 ' + m.score + '%。' + (m.score === 100 ? '完全に一致しました！' : '赤い語が、聞き取れていない（言えていない）所です。その部分だけを何度も聞いて、まねしてみましょう。') + '</p>' +
        (dix.indexOf(+$('#dsel').value) < dix.length - 1 ? '<button id="dnext2">次の文へ ›</button>' :
          '<div class="donebanner dfin">🎉 書き取り完了！<br><span class="small">' + dix.length + '文すべて書き取りました。手順「5. 書き取り」に✓を付けました。</span></div><button id="dagain" class="ghost">最初の文からもう一度</button>');
      if ($('#dnext2')) $('#dnext2').onclick = function () { dgo(1); };
      if ($('#dagain')) $('#dagain').onclick = function () { $('#dsel').value = dix[0]; $('#dsel').onchange(); speak(dsrc()); $('#dtext').focus(); };
      if (!$('#dnext2')) { dictDone(); try { $('.dfin').scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }
    }
    function dictDone() {   // 最後の文を答え合わせしたら、手順5に自動で✓を付けて、手順の表示もその場で更新する
      if (!log.mat.dict) { log.mat.dict = 1; save(); try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) {} }
      var t = el.querySelector('[data-step="dict"]');
      if (t && !t.classList.contains('done')) { t.classList.add('done', 'pop'); t.querySelector('.chk').textContent = '✓'; }
      var n = steps.filter(function (x) { return log.mat[x[0]]; }).length, card = t && t.closest('.card');
      if (card) { card.querySelector('h2 .muted').textContent = n + '/' + steps.length; card.querySelector('.steps-bar i').style.width = (100 * n / steps.length) + '%'; }
      setTimeout(function () {
        if (n === steps.length) {
          if (card && !card.querySelector('.donebanner')) { card.classList.add('alldone'); card.querySelector('.steps-bar').insertAdjacentHTML('afterend', '<div class="donebanner">🎉 今日の素材はすべて完了しました。よく頑張りました！</div>'); }
          celebrate('mat', '今日の素材が完了しました！', '「' + esc(p.t) + '」の手順をすべて終えました') || celebrateAll();
        } else celebrate('dict', '書き取り完了！', dix.length + '文すべて書き取りました。手順5に✓を付けました');
      }, 300);
    }
    $('#dchk').onclick = function () { if (dCtl) { var c = dCtl; dCtl = null; $('#dmic').textContent = '🎤 言って確かめる'; try { c.stop(); } catch (e) {} } check($('#dtext').value); };
    var dCtl = null;
    if (!canListen()) $('#dmic').hidden = true;
    $('#dmic').onclick = function () {
      if (dCtl) { dCtl.stop(); return; }
      $('#dmic').textContent = '■ 言い終わった';
      dCtl = listen({ onInterim: function (x) { $('#dtext').value = x; }, onText: function (x) { var was = dCtl; dCtl = null; $('#dmic').textContent = '🎤 言って確かめる'; if (!was) return; $('#dtext').value = x; $('#dchk').disabled = !x.trim(); check(x); } });
      if (!dCtl) $('#dmic').textContent = '🎤 言って確かめる';
    };
  };

  function chunkJa(p, i) { return (p.cj && p.cj[i] ? p.cj[i] : p.chunks[i]) + '（素材「' + p.t + '」より）'; }
  // 以前「この3つを単語帳に入れる」で入れた表現は、意味の欄が英語のままだったので、日本語の意味に直す
  (function fixChunkJa() {
    var n = 0;
    (S.mine || []).forEach(function (m) {
      if (!/^\(素材「/.test(m.ja || '')) return;
      PASSAGES.forEach(function (p) { var i = p.chunks.indexOf(m.en); if (i >= 0 && p.cj && p.cj[i]) { m.ja = chunkJa(p, i); n++; } });
    });
    if (n) { save(); buildData(); }
  })();
  function addMine(list) {
    var n = 0;
    list.forEach(function (m) {
      var en = String(m.en || '').trim(), ja = String(m.ja || '').trim(); if (!en || !ja) return;
      var id = 'w:' + en.toLowerCase();
      if (WMAP[id]) return;
      S.mine.push({ id: id, en: en, ja: ja }); n++;
    });
    save(); buildData();
    // 自分で集めた表現は「今すぐ覚えたい」ものなので、新出の枠とは別に今日から出す
    var t = now();
    var ids = [];
    list.forEach(function (m) { var id = 'w:' + String(m.en || '').trim().toLowerCase() + ':r'; if (WMAP[id.slice(0, -2)] && !S.cards[id]) { var c = C.newCard(id, 'r', t); c.state = 'learning'; S.cards[id] = c; ids.push(id); } });
    save(ids);
    return n;
  }

  /* ---------- 話す・書く ---------- */
  views.output = function (el) {
    var d = Math.max(0, today()), ph = C.phaseOf(d), log = L(), p = passageOfDay().p;
    var secs = ph.index >= 5 ? 120 : ph.index >= 3 ? 60 : 30;
    var minWords = ph.index === 0 ? 3 : 5;
    el.innerHTML =
      '<div class="card"><h2>今日のお題</h2><p style="font-size:18px;margin:4px 0">' + esc(p.prompt) + '</p>' +
      '<p class="muted small">今の段階: ' + esc(ph.out) + '。素材の表現を1つ以上使いましょう: ' + p.chunks.map(function (c) { return '<b>' + esc(c) + '</b>'; }).join(' / ') + '</p></div>' +
      '<div class="card"><h2>A. ' + (train() ? '口パクの独り言' : '話す（独り言') + ' ' + secs + '秒' + (train() ? '' : '）') + '</h2><p class="muted small">' + (train() ? '声は出さずに、口パクで話し続けます。声の確認は、家での「声を出す（5分）」で行いましょう。' : '') + '人と話す前に、ひとりで「言いたいのに出てこない」表現を見つける練習です。完璧でなくてかまわないので、止まらずに話し続けましょう。</p>' +
      '<div class="timer"><i id="otbar"></i></div><div class="row"><button class="primary" id="ostart">🎤 話し始める</button><button id="ostop" disabled>止める</button><span class="muted small" id="ostat"></span></div>' +
      '<div id="otext" class="passage" style="font-size:16px;margin-top:8px"></div></div>' +
      '<div class="card"><h2>B. 書く（' + minWords + '文日記）</h2><textarea id="diary" placeholder="I ...">' + esc(log.diary || '') + '</textarea>' +
      '<div class="row" style="margin-top:8px"><span class="muted small grow" id="wc"></span><button id="claude" class="primary">Claude に添削してもらう</button></div>' +
      '<div id="fix" class="hide" style="margin-top:10px"><div id="fixOut" class="note" style="white-space:pre-wrap"></div><div class="row" style="margin-top:8px"><button id="fixAdd" class="hide">覚える表現を単語帳に入れる</button><button id="fixStop" class="ghost hide">止める</button></div></div>' +
      '<p class="muted small" id="fixNote">' + (CAP.sample ? 'このアプリの中で Claude が添削します（あなたの Claude の利用枠を使います）。' : '依頼文をコピーして claude.ai を開きます。') + '直された表現は単語帳に入れて、復習に回しましょう。</p></div>' +
      '<div class="card"><h2>C. 言えなかった表現 → 単語帳へ</h2><p class="muted small">独り言・日記・英会話で「言いたかったのに言えなかった」日本語と、調べた英語を入れてください。これが一番効果のある、自分専用の単語帳になります。</p>' +
      '<div class="row"><input type="text" id="mja" placeholder="言いたかった日本語（例: 締め切りに間に合った）" class="grow"></div>' +
      '<div class="row" style="margin-top:6px"><input type="text" id="men" placeholder="英語（例: I made the deadline.）" class="grow"><button id="madd">追加</button></div>' +
      '<p class="muted small" style="margin-bottom:0">これまでに ' + S.mine.length + '件</p></div>' +
      (ph.talk ? '<div class="card"><h2>D. 人と話す</h2><p class="muted small">' + esc(ph.speak) + '。オンライン英会話や言語交換で25分話しましょう。事前に今日の独り言をもう一度言っておくと、同じ話題で話しやすくなります。</p>' +
        '<label class="row"><input type="checkbox" id="talk"' + (log.talk ? ' checked' : '') + '> 今日、人と英語で話した</label></div>' :
        '<div class="card"><h2>D. 人と話すのは3か月目から</h2><p class="muted small">最初の2か月は、型と語彙の土台づくりの期間です。話す練習は独り言と瞬間英作文で十分です（3か月目から週2回、最後の月は毎日）。</p></div>');
    var tx = $('#diary');
    function wc() { var n = (tx.value.match(/[A-Za-z']+/g) || []).length, s = tx.value.split(/[.!?]+(?:\s|$)|\n+/).filter(function (x) { return /[A-Za-z]/.test(x); }).length; $('#wc').textContent = n + '語 ・ ' + s + '文'; }
    wc();
    tx.oninput = function () { log.diary = tx.value; wc(); save(); };
    tx.onchange = function () { if ((log.diary || '').trim().split(/\s+/).length >= 15) outCel(); };
    function outCel() { celebrate('out', 'アウトプットが完了しました！', '言えなかった表現は単語帳に入れて、明日また言ってみましょう') || celebrateAll(); }
    var fixCtl = null, fixPhrases = [];
    $('#claude').onclick = async function () {
      if (!tx.value.trim()) { toast('先に英語で書いてください'); return; }
      var prompt = 'あなたは英語のコーチです。私は半年で英語を話せるようになるために学習中の日本人（今' + (d + 1) + '日目・' + ph.name.split(':')[0] + '）です。次の英文日記を添削してください。\n' +
        '1. 文法・語法の誤りを直した全文\n2. 直した所ごとに短い理由（日本語）\n3. ネイティブが話す時の自然な言い方\n4. 今日覚えるべき表現を3つ。最後に必ず「覚える表現」という見出しの下に「英語 = 日本語」の形で1行ずつ書く\n\nお題: ' + p.prompt + '\n日記:\n' + tx.value;
      if (!CAP.sample) {
        try { navigator.clipboard.writeText(prompt).then(function () { toast('依頼文をコピーしました。claude.ai に貼り付けてください'); }); } catch (e) {}
        var a = document.createElement('a'); a.href = 'https://claude.ai/new?q=' + encodeURIComponent(prompt); a.target = '_blank'; a.rel = 'noopener'; a.click();
        return;
      }
      var out = $('#fixOut'), btn = $('#claude');
      $('#fix').classList.remove('hide'); $('#fixAdd').classList.add('hide'); $('#fixStop').classList.remove('hide');
      out.textContent = '考えています…'; btn.disabled = true;
      fixCtl = new AbortController();
      try {
        var r = await CAP.sample(prompt, { signal: fixCtl.signal, onText: function (e) { out.textContent = e.text; } });
        out.textContent = r.text; log.fix = r.text; save();
        fixPhrases = [];
        var tail = r.text.split(/覚える表現/).pop();
        tail.split('\n').forEach(function (line) {
          var m = line.replace(/^[\s\-*・\d.)]+/, '').replace(/\*\*/g, '').split(/\s*[=＝]\s*/);
          if (m.length === 2 && /[A-Za-z]/.test(m[0]) && m[1].trim()) fixPhrases.push({ en: m[0].trim(), ja: m[1].trim() });
        });
        if (fixPhrases.length) { $('#fixAdd').textContent = '覚える表現 ' + fixPhrases.length + '件を単語帳に入れる'; $('#fixAdd').classList.remove('hide'); }
      } catch (e) {
        out.textContent = (e && e.text ? e.text + '\n\n' : '') + ({ not_granted: 'Claude の利用が許可されませんでした。', rate_limited: '混み合っています。少し待ってから、もう一度お試しください。' }[e && e.code] || '添削できませんでした（' + (e && e.code || 'error') + '）。');
      }
      btn.disabled = false; $('#fixStop').classList.add('hide');
    };
    $('#fixStop').onclick = function () { if (fixCtl) fixCtl.abort(); };
    $('#fixAdd').onclick = function () { var n = addMine(fixPhrases); toast(n + '件を単語帳に入れました'); $('#fixAdd').classList.add('hide'); };
    if (log.fix) { $('#fix').classList.remove('hide'); $('#fixOut').textContent = log.fix; }
    $('#madd').onclick = function () {
      var n = addMine([{ en: $('#men').value, ja: $('#mja').value }]);
      if (n) { toast('単語帳に入れました。今日から出題されます'); route(); } else toast('日本語と英語の両方を入れてください（同じ語が既にある時も入りません）');
    };
    if ($('#talk')) $('#talk').onchange = function () { log.talk = this.checked; save(); if (log.talk) celebrateAll(); };
    var rec = null, h = null;
    if (!canListen()) {   // 電車モード・マイク無し: 時間だけ計る口パクの独り言。詰まった所を下のCに書く
      $('#ostart').textContent = train() ? '▶ 口パクで話し始める' : '▶ 話し始める（時間だけ計る）';
      $('#ostart').onclick = function () {
        var t0 = Date.now(); $('#ostart').disabled = true; $('#ostop').disabled = false;
        h = setInterval(function () { var p2 = (Date.now() - t0) / (secs * 1000); $('#otbar').style.width = Math.min(100, p2 * 100) + '%'; $('#ostat').textContent = Math.round((Date.now() - t0) / 1000) + '秒'; if (p2 >= 1) done(); }, 200);
        function done() { clearInterval(h); $('#ostart').disabled = false; $('#ostop').disabled = true; log.speak++; save(); setTimeout(outCel, 400); $('#ostat').textContent = '終了です。詰まった所（言えなかった日本語）を、下の C に書いておきましょう'; }
        $('#ostop').onclick = done;
      };
      return;
    }
    $('#ostart').onclick = function () {
      var t0 = Date.now(), text = '';
      rec = listen({ continuous: true, onInterim: function (x) { text = x; $('#otext').textContent = x; }, onText: function (x) { finish(x || text); } });
      if (!rec) return;
      $('#ostart').disabled = true; $('#ostop').disabled = false;
      h = setInterval(function () { var p2 = (Date.now() - t0) / (secs * 1000); $('#otbar').style.width = Math.min(100, p2 * 100) + '%'; $('#ostat').textContent = Math.round((Date.now() - t0) / 1000) + '秒'; if (p2 >= 1) stop(); }, 200);
      function finish(x) {
        clearInterval(h); $('#ostart').disabled = false; $('#ostop').disabled = true;
        var sec = Math.max(1, (Date.now() - t0) / 1000), n = (x.match(/[A-Za-z']+/g) || []).length;
        log.speak++; save();
        $('#ostat').textContent = n + '語 ・ 1分あたり ' + Math.round(n * 60 / sec) + '語（目安: 1か月目 40 → 6か月目 100）';
        if (x && !tx.value.trim()) { tx.value = x; log.diary = x; wc(); save(); }
      }
    };
    function stop() { if (rec) try { rec.stop(); } catch (e) {} }
    $('#ostop').onclick = stop;
  };

  /* ---------- 耳で復習(聞き流しではなく、耳で出題される検索練習) ----------
     日本語を聞く → 間(自分で英語を言う。電車では口パク)→ 英語を2回聞く。採点はしない(間隔反復の予定は変えない) */
  var LP = { on: false, i: 0, list: [], token: 0 };
  function listenItems(src) {
    var out = [], t = now();
    if (src !== 'sent') {
      var ws = WORDS.filter(function (w) { var r = S.cards[w.id + ':r']; return r && r.state !== 'new'; });
      ws.sort(function (x, y) {   // 期限が近い・苦手な語から
        var a1 = S.cards[x.id + ':p'] || S.cards[x.id + ':r'], b1 = S.cards[y.id + ':p'] || S.cards[y.id + ':r'];
        return (a1.due - t) / (a1.ivl + 1) - (b1.due - t) / (b1.ivl + 1);
      });
      ws.slice(0, 60).forEach(function (w) { out.push({ ja: w.ja.split(' / ')[0].replace(/\(.*?\)/g, ''), en: w.en, kind: '単語' }); });
    }
    if (src !== 'word') {
      SENTS.filter(function (s) { return S.sent[s.id]; }).slice(-40).forEach(function (s) { out.push({ ja: s.ja, en: s.en, kind: '瞬間英作文' }); });
      if (src === 'sent' || out.length < 10) (function (p) { p.chunks.forEach(function (c, i) { out.push({ ja: p.cj && p.cj[i] ? p.cj[i] : '今日の表現', en: c, kind: '素材' }); }); })(passageOfDay().p);
    }
    for (var i = out.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), tmp = out[i]; out[i] = out[j]; out[j] = tmp; }   // 毎回順番を変える(順番で覚えないように)
    return out;
  }
  views.listen = function (el) {
    var src = S.settings.lsrc || 'both', gap = +S.settings.lgap || 3;
    var muted = train() && S.settings.mute;
    el.innerHTML = '<div class="row"><a href="#today">‹ 今日にもどる</a></div>' +
      '<div class="card"><h2>🎧 耳で復習</h2><p class="muted small">日本語を聞いたら、間のうちに英語を' + (train() ? '口パクで' : '声に出して') + '言うと、そのあと正解の英語が2回流れます。ただ聞き流すより、先に思い出すほうがよく覚えられます。画面は見なくてかまいません。</p>' +
      '<div class="row"><label class="grow">出す内容<select id="lsrc"><option value="both">単語+瞬間英作文</option><option value="word">単語だけ</option><option value="sent">瞬間英作文+今日の表現</option></select></label>' +
      '<label class="grow">考える間<select id="lgap"><option value="2">2秒</option><option value="3">3秒</option><option value="5">5秒</option><option value="8">8秒</option></select></label></div>' +
      (muted ? '<div class="warnbox" style="margin-top:10px">「音を出さない」設定になっています。イヤホンをつけたら <a href="#plan">計画 › 設定</a> で外してください。</div>' : '') +
      '<div class="flash" style="padding:18px 4px"><div class="muted small" id="lstat">止まっています</div><div class="mid" id="lja" style="margin-top:10px;min-height:2em"></div><div class="big" id="len" style="min-height:1.4em"></div>' +
      '<div class="timer"><i id="lbar"></i></div>' +
      '<div class="row" style="justify-content:center"><button id="lprev" class="icon">⏮</button><button id="lplay" class="primary">▶ 始める</button><button id="lnext" class="icon">⏭</button></div></div>' +
      '<p class="muted small">学んだ語がまだ少ない時は、先に<a href="#words">単語</a>を進めてください（覚えかけの語や苦手な語から出題します）。画面が消えると止まる端末もあります。</p></div>';
    $('#lsrc').value = src; $('#lgap').value = String(gap);
    $('#lsrc').onchange = function () { S.settings.lsrc = this.value; save(); stopL(); LP.list = []; };
    $('#lgap').onchange = function () { S.settings.lgap = +this.value; save(); };
    function stopL() { LP.on = false; LP.token++; stopAudio(); $('#lplay').textContent = '▶ 続ける'; $('#lstat').textContent = '止まっています'; releaseWake(); }
    function wait(ms, tk) { return new Promise(function (r) { var t0 = Date.now(), bar = $('#lbar'); var h = setInterval(function () { if (tk !== LP.token || !bar.isConnected) { clearInterval(h); return r(false); } var p = (Date.now() - t0) / ms; bar.style.width = Math.min(100, p * 100) + '%'; if (p >= 1) { clearInterval(h); r(true); } }, 50); }); }
    async function run() {
      var tk = ++LP.token;
      if (!LP.list.length) { LP.list = listenItems(S.settings.lsrc || 'both'); LP.i = 0; }
      if (!LP.list.length) { $('#lstat').textContent = 'まだ出題できる語がありません。先に単語を進めてください'; stopL(); return; }
      while (LP.on && tk === LP.token && $('#lja')) {
        if (LP.i >= LP.list.length) { LP.list = listenItems(S.settings.lsrc || 'both'); LP.i = 0; }
        var it = LP.list[LP.i], g = (+S.settings.lgap || 3) * 1000;
        $('#lstat').textContent = it.kind + ' ' + (LP.i + 1) + '/' + LP.list.length;
        $('#lja').textContent = it.ja; $('#len').textContent = ''; $('#lbar').style.width = '0';
        await sayText(it.ja, 'ja'); if (tk !== LP.token) return;
        if (!await wait(it.kind === '単語' ? g : g + 2000, tk)) return;
        $('#len').textContent = it.en;
        await sayText(it.en, 'en'); if (tk !== LP.token) return;
        if (!await wait(700, tk)) return;
        await sayText(it.en, 'en', 0.75); if (tk !== LP.token) return;
        L().listen = (L().listen || 0) + 1; save();
        if (!await wait(900, tk)) return;
        LP.i++;
      }
    }
    $('#lplay').onclick = function () {
      if (LP.on) { stopL(); return; }
      if (muted) { toast('音を出さない設定です'); return; }
      LP.on = true; this.textContent = '⏸ 止める'; keepAwake(); run();
    };
    $('#lnext').onclick = function () { LP.i++; if (LP.on) { stopAudio(); run(); } };
    $('#lprev').onclick = function () { LP.i = Math.max(0, LP.i - 1); if (LP.on) { stopAudio(); run(); } };
    if (LP.on) { $('#lplay').textContent = '⏸ 止める'; run(); }
  };
  var wakeLock = null;
  function keepAwake() { try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { wakeLock = w; }).catch(function () {}); } catch (e) {} }
  function releaseWake() { try { if (wakeLock) wakeLock.release(); } catch (e) {} wakeLock = null; }

  /* ---------- 計画 ---------- */
  views.plan = function (el) {
    var d = Math.max(0, today()), ph = C.phaseOf(d), q = quota(), lv = vocabLevels(), tg = plan().target;
    var sdAll = C.studyDays(S.start, newEnd(), off()), sdTotal = C.studyDays(S.start, planEnd(), off()), wk = 7 - off().length;
    el.innerHTML =
      '<div class="card"><h2>半年の逆算</h2>' +
      '<table><tr><th>目標</th><td>半年（182日）で「日常の話題を、止まりながらでも自分の言葉で話し続けられる」= CEFR A2〜B1</td></tr>' +
      '<tr><th>語彙</th><td>' + tg + '語（既に知っている' + plan().known + '語 + 収録の' + (tg - plan().known) + '語）。話し言葉の約95%に必要な2,000〜3,000語族の範囲です</td></tr>' +
      '<tr><th>学習日</th><td>週' + wk + '日 ・ 半年で' + sdTotal + '日（休み: ' + (off().length ? off().slice().sort().map(function (x) { return '日月火水木金土'[x]; }).join('・') : 'なし') + '）<br><span class="muted small">休みの日は、やらなくても連続記録は途切れず、復習の予定も学習日に寄せます。開けばいつもどおり進められます</span></td></tr>' +
      '<tr><th>1日の新しい語</th><td><b>' + q.pace + '語</b><br><span class="muted small">今日は' + q.n + '語 — ' + esc(q.reason) + '</span></td></tr>' +
      '<tr><th>1日の時間</th><td>約' + budget() + '分（単語' + C.BUDGET[budget()].w + '・瞬間英作文' + C.BUDGET[budget()].s + '・素材 約7）' + (train() ? '。すべて電車の中でできます' : '+ 3か月目から英会話25分') + '。復習が多い日は、時間に入る分だけを出します</td></tr>' +
      '<tr><th>終わりの日</th><td>' + md(planEnd()) + '（新しい語は' + md(newEnd()) + 'まで。最後の2週間は仕上げ）</td></tr></table>' +
      '<h3>1日の時間を選ぶ</h3>' + planChoice() +
      '<p class="muted small">3学習日以上あいた時は、終わりの日を自動でその分ずらし、休む前の続きから始められます。</p>' +
      '<p class="muted small">日本語話者が英語で仕事ができる水準（B2）になるには、一般に1,000時間以上かかると言われています。この半年は、その入口（話すことへの抵抗がなくなり、日常会話が続けられる状態）を目標にしています。</p></div>' +
      '<div class="card"><h2>6か月のロードマップ</h2><table>' + C.PHASES.map(function (p, i) {
        return '<tr' + (i === ph.index ? ' style="background:var(--accent-soft)"' : '') + '><td><b>' + esc(p.name.split(': ')[0]) + '</b><br><span class="small">' + esc(p.name.split(': ')[1]) + '</span></td><td class="small">文法の型: 1〜' + p.grammar[1] + '<br>出す: ' + esc(p.out) + '<br>話す: ' + esc(p.speak) + '</td></tr>';
      }).join('') + '</table></div>' +
      '<div class="card"><h2>この方法を選んだ理由</h2><ul class="tight small">' +
      '<li><b>間隔反復 + 検索練習（単語・瞬間英作文）</b>: 第二言語の学習でも、まとめて覚えるより、間隔をあけて思い出すほうが長く記憶に残ります（Kim & Webb 2022 のメタ分析では中〜大の効果があり、時間をおいたテストほど差が開きました）。答えを見る前に思い出す一手間が、記憶を強くします。</li>' +
      '<li><b>忘却曲線（エビングハウス）</b>: 覚えたことは、最初の1日で急に忘れ、その後はゆるやかに忘れていきます。思い出すたびに曲線がゆるやかになるため、このアプリは1枚ごとに「思い出せる確率」を計算し、90%に下がる頃に復習を出します。流れは 1分後 → 10分後 → その日の夜（🌙）→ 翌日 → 数日後 → 1〜2週間後 → 1か月後 → 最長' + C.MAX_IVL + '日後 です。実際に思い出せた割合が予測より低い時は、間隔を自動で短くします（今の倍率 ×' + myFactor().toFixed(2) + '）。</li>' +
      '<li><b>効率</b>: 日→英で言えた語は意味もわかっているので、英→日の復習も済んだものとして先へ送ります。また、予定日を前後に少しずらして、1日の枚数の偏りをならします（ずらす幅は間隔の約1割で、記憶にはほとんど影響しません）。</li>' +
      '<li><b>素材は苦手な文だけ</b>: 先に耳だけで1文ずつ確かめ、聞き取れなかった文に練習を集中します。復習も、忘れかけた頃にその文だけを聞き直します。聞き取れた文を何度も読むより、同じ時間で弱点を多く練習できます。</li>' +
      '<li><b>2方向のカード</b>: 英→日（わかる）だけでは話せるようになりません。日→英（言える・書ける）まで、3週間あけても言えた語だけを「完全習得」としています。</li>' +
      '<li><b>よく使う語から</b>: 話し言葉の約95%は、上位2,000〜3,000語族でカバーできます（Nation 2006 / van Zeeland & Schmitt 2012）。日常生活の語 → 句動詞 → 会話の決まり文句 → 高校〜大学基礎の順に出題します。</li>' +
      '<li><b>瞬間英作文</b>: 日本で広く実践されている方法です。中学文法を1つの型ずつ、反射で言えるようになるまで練習し、文を組み立てる処理を自動化します。</li>' +
      '<li><b>シャドーイング・音読</b>: 日本の研究で、話す速さや流暢さが向上したという報告があります（ただし効果の多くはリスニング面で、話す力への効果は限定的だとする報告もあります）。</li>' +
      '<li><b>書き写し（「100日後に英語がものになる」型）</b>: 1日10分、ネイティブの短文を声に出しながら書き写します。習慣づくりと、表現の型を体に覚えさせるのに向いています。テーマが間をあけて繰り返し出る作りも取り入れました。ただし、書き写しだけでは話せるようにならないため、このアプリでは素材の書き取りの中で、書けなかった文に使います。</li>' +
      '<li><b>口パク（電車モード）</b>: 声に出すと黙読より覚えやすい（プロダクション効果）。口パク（声を出さずに口を動かす）でも黙読より覚えやすくなる（MacLeod ほか 2010）。ただし効果は声に出す時ほど大きくない（Forrin ほか 2012）。単語・瞬間英作文・口パクシャドーイングは電車で十分にできます。ただし、発音・声量・音声認識での確認は声でしかできないため、1日5分だけ家で声を出します。</li>' +
      '<li><b>アウトプット（Swain の出力仮説）</b>: 話そうとして「言えない」と気づくことが、学習の引き金になります。独り言 → 日記 → 添削 → 言えなかった表現を単語帳へ → 人と話す、の順に負荷を上げていきます。</li></ul></div>' +
      '<div class="card"><h2>語彙の状況</h2>' + levelBar(lv) + '<h3>単語を追加（CSV）</h3><p class="muted small">1行に「英語,意味」の形で書いてください（タブ区切りでもかまいません）。NGSL(New General Service List)や、お手持ちの単語帳の範囲などを入れられます。追加した語は、収録語のあとに順番に出題されます。</p>' +
      '<textarea id="csv" placeholder="suggest,提案する\nconvenient,便利な" style="min-height:80px"></textarea><div class="row" style="margin-top:6px"><input type="file" id="csvf" accept=".csv,.tsv,.txt" class="grow"><button id="csvadd">追加</button></div></div>' +
      '<div class="card"><h2>設定</h2>' +
      '<div class="row"><label class="grow">開始日<input type="date" id="start" value="' + dkey(S.start) + '"></label><label class="grow">目標語数（収録の語数まで）<input type="number" id="target" value="' + (+S.settings.target || 3500) + '" min="1000" max="10000" step="100"></label></div>' +
      '<div class="row" style="margin-top:8px"><label class="grow">新出の上限/日<input type="number" id="maxNew" value="' + S.settings.maxNew + '" min="5" max="80"></label><label class="grow">瞬間英作文 新しい文/日<input type="number" id="sentNew" value="' + S.settings.sentNew + '" min="1" max="30"></label></div>' +
      '<h3>読み上げ（発音）</h3><div class="row"><label class="grow">英語の声<select id="voiceSrc"><option value="claude">Claude の声（高品質・推奨）</option><option value="device">端末の声</option></select></label>' +
      '<label class="grow">Claude の声の種類<select id="cvoice"><option value="buttery">buttery（標準）</option><option value="airy">airy</option><option value="glassy">glassy</option><option value="rounded">rounded</option></select></label></div>' +
      '<div class="row" style="margin-top:8px"><label class="grow">端末の声の発音<select id="accent"><option value="us">アメリカ英語</option><option value="gb">イギリス英語</option></select></label><label class="grow">端末の声<select id="devVoice"><option value="">自動（高品質を優先）</option>' +
      (synth ? synth.getVoices().filter(function (v) { return /^en[-_]/i.test(v.lang) && !BAD.test(v.name); }).map(function (v) { return '<option value="' + esc(v.name) + '"' + (v.name === S.settings.devVoice ? ' selected' : '') + '>' + esc(v.name + ' (' + v.lang + ')') + '</option>'; }).join('') : '') + '</select></label></div>' +
      '<div class="row" style="margin-top:8px"><button id="vtest">🔊 発音を試す</button><span class="muted small grow" id="vnow"></span></div>' +
      '<p class="muted small">' + (CAP.tts ? 'Claude の声は自然なネイティブの発音です。1時間あたりの量に上限があり、超えた時だけ自動で端末の声になります。' : 'Claude の声は、claude.ai でこのページを開いた時に使えます。今は端末の声で読み上げます。') +
      'iPhone で端末の声を使う時は、設定 › アクセシビリティ › 読み上げコンテンツ › 声 › 英語 で「Ava（拡張）」などの高品質の声をダウンロードすると、発音が大きく良くなります。Android は Google の音声データ（英語・米国）を入れてください。</p>' +
      '<div class="row" style="margin-top:8px"><label class="grow">読み上げの速さ<input type="number" id="rate" value="' + S.settings.rate + '" min="0.5" max="1.3" step="0.05"></label><label class="grow">表示<select id="theme"><option value="">暗い（標準）</option><option value="light"' + (S.settings.theme === 'light' ? ' selected' : '') + '>明るい</option><option value="auto"' + (S.settings.theme === 'auto' ? ' selected' : '') + '>端末・claude.ai に合わせる</option></select></label></div>' +
      '<div style="margin-top:8px"><label>文字の形<select id="font">' + Object.keys(FONTS).map(function (k) { return '<option value="' + k + '">' + esc(FONTS[k].name) + '</option>'; }).join('') + '</select></label>' +
        '<p class="muted small" style="margin:4px 0 0">見本: The first thing I do is drink a glass of water. 最初にするのは水を1杯飲むこと。</p></div>' +
      '<div class="row" style="margin-top:8px"><label class="row grow" style="gap:6px"><input type="checkbox" id="train"' + (train() ? ' checked' : '') + '> 電車モード（口パク・マイクを使わない）</label><label class="row grow" style="gap:6px"><input type="checkbox" id="mute"' + (S.settings.mute ? ' checked' : '') + '> 電車モードでは音も出さない（イヤホンなし）</label></div>' +
      '<div style="margin-top:10px"><span class="small">休みの曜日（この曜日は出題の予定に数えません）</span><div class="row" id="offDays" style="margin-top:4px">' +
        [1, 2, 3, 4, 5, 6, 0].map(function (x) { return '<label class="row small" style="gap:4px"><input type="checkbox" value="' + x + '"' + (off().indexOf(x) >= 0 ? ' checked' : '') + '>' + '日月火水木金土'[x] + '</label>'; }).join('') + '</div></div>' +
      '<div class="row" style="margin-top:8px"><label class="grow">既に知っている語の数（中学英語+当たり前の語）<input type="number" id="known" value="' + plan().known + '" min="0" max="3000" step="50"></label></div>' +
      '<div class="row" style="margin-top:12px"><button id="exp">記録を書き出す</button><label class="btn">記録を読み込む<input type="file" id="imp" accept=".json" class="hide"></label><button id="reset" class="ghost" style="color:var(--warn)">最初からやり直す</button></div>' +
      '<h3>スマホで使う</h3><p class="muted small">スマホのブラウザ（Safari / Chrome）で claude.ai にログインしてこのページを開けば、パソコンと同じ記録の続きから使えます。毎日開くなら、共有ボタン › 「ホーム画面に追加」でアプリのように開けます。マイク（音声入力）はスマホでは使えない場合があり、その時は入力か電車モード（口パク）で答えてください。</p>' +
      '<p class="muted small">保存先: <b id="sync">' + (CAP.home ? 'クラウド（claude.ai のあなたのアカウント。本人だけが読める）と、この端末' : 'この端末のブラウザ') + '</b>。念のための保存や機種変更の際は、「記録を書き出す」を使ってください。</p></div>';
    bindPlan(el);
    function set(id, fn) { $('#' + id).onchange = function () { fn(this.value); save(); toast('保存しました'); }; }
    set('start', function (v) { var t = new Date(v + 'T00:00:00').getTime(); if (t) { S.start = t; S.rp = null; } route(); });
    set('target', function (v) { S.settings.target = Math.max(1000, +v || 3500); });
    set('maxNew', function (v) { S.settings.maxNew = Math.max(5, +v || 35); });
    set('sentNew', function (v) { S.settings.sentNew = Math.max(1, +v || 5); });
    $('#train').onchange = function () { S.settings.train = this.checked; save(); route(); };
    $('#mute').onchange = function () { S.settings.mute = this.checked; save(); toast('保存しました'); };
    set('known', function (v) { S.settings.known = Math.max(0, +v || 0); });
    el.querySelectorAll('#offDays input').forEach(function (cb) { cb.onchange = function () {
      var o = [].map.call(el.querySelectorAll('#offDays input:checked'), function (x) { return +x.value; });
      if (o.length >= 7) { this.checked = false; toast('少なくとも1日は学習日にしてください'); return; }
      var pi = passageOfDay().i;   // 休みを変えても、今日の素材は変わらないようにする
      S.settings.off = o; S.settings.pShift = (+S.settings.pShift || 0) + pi - passageOfDay().i;
      Object.keys(S.cards).forEach(function (k) { S.cards[k] = C.adjustDue(S.cards[k], o); });
      Object.keys(S.sent).forEach(function (k) { S.sent[k] = C.adjustDue(S.sent[k], o); });
      save('all'); toast('休みの曜日を保存しました'); route();
    }; });
    $('#voiceSrc').value = S.settings.voiceSrc || 'claude'; $('#cvoice').value = S.settings.cvoice || 'buttery'; $('#accent').value = S.settings.accent || 'us';
    function vnow() { $('#vnow').textContent = '今の声: ' + (claudeVoice() ? 'Claude(' + (S.settings.cvoice || 'buttery') + ')' : voice ? voice.name + '(' + voice.lang + ')' : '英語の声が見つかりません'); }
    vnow();
    set('voiceSrc', function (v) { S.settings.voiceSrc = v; vnow(); });
    set('cvoice', function (v) { S.settings.cvoice = v; vnow(); });
    set('accent', function (v) { S.settings.accent = v; S.settings.devVoice = ''; pickVoice(); vnow(); });
    set('devVoice', function (v) { S.settings.devVoice = v; pickVoice(); vnow(); });
    $('#vtest').onclick = function () { speak("I usually commute by train, but today it was packed, so I couldn't even get on."); };
    set('rate', function (v) { S.settings.rate = +v || 0.9; });
    $('#font').value = FONTS[S.settings.font] ? S.settings.font : 'system';
    $('#font').onchange = function () { S.settings.font = this.value; save(); applyFont(); toast('文字の形を変えました'); };
    set('theme', function (v) { S.settings.theme = v; applyTheme(); });
    function addCsv(text) {
      var list = C.parseCsv(text, 'X').filter(function (w) { return !WMAP[w.id]; });
      S.extra = S.extra.concat(list); save(); buildData(); toast(list.length + '語を追加しました'); route();
    }
    $('#csvadd').onclick = function () {
      var f = $('#csvf').files[0];
      if (f) { var r = new FileReader(); r.onload = function () { addCsv(r.result); }; r.readAsText(f); } else addCsv($('#csv').value);
    };
    $('#exp').onclick = function () {
      S.lastExport = now(); save();
      var name = 'hantoshi-eigo-' + dkey() + '.json';
      if (CAP.downloads) { CAP.downloads.save({ filename: name, data: JSON.stringify(S) }).catch(function () {}); return; }
      var b = new Blob([JSON.stringify(S)], { type: 'application/json' }), a = document.createElement('a');
      a.href = URL.createObjectURL(b); a.download = 'hantoshi-eigo-' + dkey() + '.json'; a.click();
    };
    $('#imp').onchange = function () {
      var f = this.files[0]; if (!f) return; var r = new FileReader();
      r.onload = function () { try { var s = JSON.parse(r.result); if (!s.v || !s.cards) throw 0; S = Object.assign(blank(), s); save('all'); buildData(); toast('読み込みました'); route(); } catch (e) { toast('読み込めないファイルです'); } };
      r.readAsText(f);
    };
    var armed = false;   // 確認ダイアログが使えない場所でも動くよう、2回押しで確定
    $('#reset').onclick = function () {
      if (!armed) { armed = true; this.textContent = 'もう一度押すと、すべての記録が消えます'; var b = this; setTimeout(function () { armed = false; b.textContent = '最初からやり直す'; }, 4000); return; }
      S = blank(); save('all'); buildData(); route(); toast('1日目から始めます');
    };
  };

  document.addEventListener('keydown', function (e) {   // キーボード: Space=答え 1〜4=採点
    if (/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) return;
    if (e.key === ' ') { var s = $('#show'); if (s && !s.closest('.hide')) { e.preventDefault(); s.click(); } }
    if (/^[1-4]$/.test(e.key)) { var b = document.querySelector('#back:not(.hide) .grades [data-g="' + e.key + '"]'); if (b) b.click(); }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  route();
  initCloud().catch(function () {});
})();

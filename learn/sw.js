/* stocksのサービスワーカー(2026-11-28)
   ・データ(data/*.json)は常にネットから取り、取れない時(電波が無い等)だけ最後に取れた分を出す
   ・画面(html)はネットを先に取り、更新がすぐ見えるようにする。オフラインの時だけ手元の分
   ・指紋つきの部品(js/app.js?v=…)は手元を先に出す(2026-12-22)。中身が変わるとURLも変わるので、古いものは出ない。
     保存の前に中身と指紋を照合する(配信の切り替わりの途中に古い中身が届いても、保存しない)
   これでホーム画面から開くのが速くなり、オフラインでも最後の分析が読める。毎日の更新は今までどおり届く */
var CACHE = 'kabutore-v54';   // デザインを変えたら上げる(古い部品を消す)
var SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'badge.png'];

function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
/* 指紋つきの部品を取り、中身が指紋と合う時だけ保存する。同じ部品の古い版は消す */
function getPart(url, opt) {
  return fetch(url.href, opt).then(function (res) {
    if (!res || !res.ok) return res;
    var cp = res.clone(), v = url.searchParams.get('v');
    var saved = cp.arrayBuffer().then(function (b) {
      return crypto.subtle.digest('SHA-256', b).then(function (d) {
        if (hex(d).slice(0, v.length) !== v) return;
        return caches.open(CACHE).then(function (c) {
          return c.keys().then(function (ks) {
            return Promise.all(ks.filter(function (k) { var u = new URL(k.url); return u.pathname === url.pathname && u.search !== url.search; }).map(function (k) { return c.delete(k); }));
          }).then(function () { return c.put(url.href, new Response(b, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/javascript' } })); });
        });
      });
    }).catch(function () {});
    return { res: res, saved: saved };
  });
}
/* 初回: 画面に書いてある部品もまとめて保存し、次に開く時から手元の分で出す */
function saveParts(c) {
  return c.match('index.html').then(function (r) { return r ? r.text() : ''; }).then(function (t) {
    return Promise.all((t.match(/<script src="[^"]+\?v=[^"]+"/g) || []).map(function (s) {
      return getPart(new URL(s.slice(13, -1), self.location.href)).then(function (x) { return x && x.saved; }).catch(function () {});
    }));
  });
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL).catch(function () {}).then(function () { return saveParts(c); }).catch(function () {}); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('kabutore-v') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* 通知(push.py が朝8:00・夕方17:30の更新の後に送る)。iPhoneは、受け取ったのに何も出さないと登録を消すので、中身が読めなくても必ず出す */
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { /* 下の決まり文句を出す */ }
  var url = /^#[\w-]+$/.test(d.url || '') ? d.url : '#home', rec = { title: d.head || '市場の分析を更新しました', at: d.at || '', got: Date.now() };
  e.waitUntil(self.registration.showNotification(d.title || 'トップニュース', { body: d.body || rec.title, icon: 'icon-192.png', badge: 'badge.png', tag: 'kabutore-top', renotify: true, lang: 'ja', data: { url: url } })
    .then(function () { return caches.open('kabutore-push'); })
    .then(function (c) { return c.put('push-last', new Response(JSON.stringify(rec), { headers: { 'Content-Type': 'application/json' } })); })
    .then(function () { return self.clients.matchAll({ type: 'window', includeUncontrolled: true }); })
    .then(function (cs) { cs.forEach(function (c) { c.postMessage({ push: rec }); }); }));
});
self.addEventListener('notificationclick', function (e) {
  var hash = (e.notification.data && e.notification.data.url) || '#home', root = self.registration.scope;
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    var c = cs.filter(function (x) { return x.url.indexOf(root) === 0; })[0];
    if (!c) return self.clients.openWindow(root + hash);
    c.postMessage({ go: hash });
    return c.focus();
  }));
});
/* 端末が宛先を作り直した時: 前の登録コードは使えないので、登録し直しを知らせる */
self.addEventListener('pushsubscriptionchange', function (e) {
  e.waitUntil(Promise.resolve(self.registration.showNotification('通知の登録が切れました', { body: '押すと、登録し直す画面を開きます。', icon: 'icon-192.png', badge: 'badge.png', tag: 'kabutore-top', data: { url: '#notify' } })).catch(function () {}));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (/\.json$/.test(url.pathname)) {      // データ: ネットを先に
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) { var cp = res.clone(); caches.open(CACHE).then(function (c) { c.put(url.pathname, cp); }); }
      return res;
    }).catch(function () { return caches.match(url.pathname); }));
    return;
  }
  if (url.searchParams.get('v')) {         // 指紋つきの部品: 手元を先に
    e.respondWith(caches.match(req).then(function (hit) {
      if (hit) return hit;
      return getPart(url, { cache: 'no-cache' }).then(function (x) {
        if (x && x.saved) { e.waitUntil(x.saved); return x.res; }
        return x;
      }).catch(function () { return caches.match(req, { ignoreSearch: true }); });
    }));
    return;
  }
  // 画面(html)などはネットを先に取る(2026-11-29: 手元を先にすると、更新が次に開くまで見えなかった)。取れない時(オフライン)だけ手元の分
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(function (res) {   // ブラウザの10分の保存も確かめ直す(変わっていなければ304で軽い)
    if (res && res.ok) { var cp = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); }); }
    return res;
  }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
});

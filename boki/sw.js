/* 簿記2級 仕訳道場のサービスワーカー。部品を全部端末に置き、電波がなくてもすぐ開く。
   中身を変えたら node boki/tools/stamp.js で CACHE の名前が変わり、次に開いた時に新しい版へ入れ替わる */
var CACHE = 'boki2-805b8cf7fa2c';
var SHELL = ['./', 'index.html', 'css/app.css', 'fonts/text.woff2', 'fonts/bold.woff2', 'fonts/mincho.woff2', 'fonts/num.woff2', 'fonts/numb.woff2', 'data/lib.js', 'data/note.js', 'data/syllabus.js', 'data/q1.js', 'data/q2.js', 'data/q3.js', 'data/q4.js', 'data/q5.js', 'data/q6.js', 'data/big.js', 'data/big2.js', 'js/core.js', 'js/app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
var SUM = {"index.html":"4b6f5d3708e17736","css/app.css":"a09d85eda7ca8d4b","fonts/text.woff2":"e0ce9c294c1a0c97","fonts/bold.woff2":"596737499e51a01d","fonts/mincho.woff2":"4f16cf2d28e81ca5","fonts/num.woff2":"719a452b22dd199c","fonts/numb.woff2":"21060575c959e659","data/lib.js":"11b6be157a003246","data/note.js":"744aba97a623c8e5","data/syllabus.js":"37752f80cd510dd8","data/q1.js":"c8ebf6ef0424a899","data/q2.js":"d8781768842135dd","data/q3.js":"42126a1dfe1b5f62","data/q4.js":"a32a5908c6eb6a30","data/q5.js":"c11daeeac85e6ebf","data/q6.js":"53c98f8e68c3d763","data/big.js":"264880bb378c2aca","data/big2.js":"db5d0bc0e89d4c6a","js/core.js":"244adf5a1d01b515","js/app.js":"032a081ab104164a","manifest.webmanifest":"7e8b8e49cabdbcae","icon.svg":"02e82fad454c4396","icon-192.png":"88ac97311a7ddcbe","icon-512.png":"2fcfff2c114f6499","icon-maskable-512.png":"f03327be44cb84d9","apple-touch-icon.png":"b8d7b89ecc648f63"};
function sum(b) { return crypto.subtle.digest('SHA-256', b).then(function (h) { return Array.prototype.map.call(new Uint8Array(h).slice(0, 8), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
/* 1つの部品を、通信の少ない順に探す: 前の版の保存分 → ブラウザーの保存分 → 取り直し。中身の印(SUM)が合ったものだけを使い、新旧が混ざらないようにする */
function take(c, f) {
  var want = SUM[f === './' ? 'index.html' : f];
  function good(r) { return !r || !r.ok ? null : r.arrayBuffer().then(function (b) { return sum(b).then(function (s) { return { ok: s === want, r: new Response(b, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } }) }; }); }); }
  function old() { return caches.keys().then(function (ks) { return ks.filter(function (k) { return k.indexOf('boki2-') === 0 && k !== CACHE; }).reduce(function (p, k) { return p.then(function (g) { return g && g.ok ? g : caches.open(k).then(function (o) { return o.match(f); }).then(good); }); }, Promise.resolve(null)); }); }
  function net(u, mode) { return function (g) { return g && g.ok ? g : fetch(new Request(u, { cache: mode })).then(good); }; }
  return old().then(net(f, 'default')).then(net(f, 'reload')).then(net(f + '?v=' + want, 'reload')).then(function (g) { if (!g || !g.ok) throw Error(f); return c.put(f, g.r); });
}
function fill() {   // 足りない分だけ取る。同じ場所にある株・英語のアプリは、更新の時に他のアプリの保存分まで消すため、開くたびに補う
  return caches.open(CACHE).then(function (c) { return Promise.all(SHELL.map(function (f) { return c.match(f).then(function (hit) { return hit || take(c, f); }); })); });
}
self.addEventListener('install', function (e) { e.waitUntil(fill().then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('boki2-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) { if (e.data === 'fill') e.waitUntil(fill().catch(function () {})); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) { return c.match(e.request, { ignoreSearch: true }); }).then(function (hit) { return hit || fetch(e.request); }));
});

/* 簿記2級 仕訳道場のサービスワーカー。部品を全部端末に置き、電波がなくてもすぐ開く。
   中身を変えたら node boki/tools/stamp.js で CACHE の名前が変わり、次に開いた時に新しい版へ入れ替わる */
var CACHE = 'boki2-40658a14dfe2';
var SHELL = ['./', 'index.html', 'css/app.css', 'fonts/text.woff2', 'fonts/bold.woff2', 'fonts/mincho.woff2', 'fonts/num.woff2', 'fonts/numb.woff2', 'data/lib.js', 'data/note.js', 'data/syllabus.js', 'data/q1.js', 'data/q2.js', 'data/q3.js', 'data/q4.js', 'data/q5.js', 'data/q6.js', 'data/big.js', 'data/big2.js', 'js/core.js', 'js/app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
function fill() {   // 足りない分だけ取る。同じ場所にある株・英語のアプリは、更新の時に他のアプリの保存分まで消すため、開くたびに補う
  return caches.open(CACHE).then(function (c) { return Promise.all(SHELL.map(function (f) { return c.match(f).then(function (hit) { return hit || c.add(new Request(f, { cache: 'reload' })); }); })); });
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

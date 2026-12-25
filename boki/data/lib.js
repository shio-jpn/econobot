/* 論点を登録する部品。論点 = 問題を作る関数(出すたびに金額が変わる)
   Q(id, 組, [区分表の項目], 名前, 要点, ミスしやすい所, 作る関数(r), 年度)
     年度: '26' = 2026年度まで / '27' = 2027年度から / 省略 = 両方
   作る関数は J(仕訳) / M(計算) / S(選択) のどれかを返す。
   r.n(下,上,刻み) 乱数 / r.p(配列) 1つ選ぶ / r.k(n) 出すたびに順番に変わる 0〜n-1 / r.b 預金の科目 / r.v 年度 */
(function (root) {
  'use strict';
  var B = { list: [], units: [], big: [] };
  B.Q = function (id, unit, keys, title, point, warn, gen, v) { B.list.push({ id: id, unit: unit, keys: keys.split(' '), title: title, point: point, warn: warn, gen: gen, v: v || '' }); };
  B.J = function (t, d, c, x, s, tr) { return { type: 'j', t: t, d: d.filter(function (a) { return a[1]; }), c: c.filter(function (a) { return a[1]; }), x: x.split(' '), s: s, tr: tr || [] }; };
  B.M = function (t, f, s, tr) { return { type: 'm', t: t, f: f, s: s, tr: tr || [] }; };
  B.S = function (t, o, s) { return { type: 's', t: t, o: o, s: s, tr: [] }; };      // 正解は先頭に書く。画面では混ぜる
  B.F = function (n) { return String(Math.round(n * 1e6) / 1e6).replace(/^(-?\d+)/, function (m) { return m.replace(/\B(?=(\d{3})+$)/g, ','); }); };
  B.Y = function (n) { return '¥' + B.F(n); };
  B.units = [
    ['a', '土台(3級の範囲)'], ['b', '商品売買・収益認識'], ['c', '預金の調整・債権の譲渡・保証'], ['d', '有価証券'], ['e', '固定資産・研究開発'],
    ['f', 'リース'], ['g', '外貨建取引'], ['h', '引当金'], ['i', '税金・税効果'], ['j', '純資産・合併'], ['k', '決算・財務諸表'],
    ['l', '本支店会計'], ['m', '連結会計'], ['n', '工業: 費目別・製造間接費'], ['o', '工業: 部門別・個別・総合'], ['p', '工業: 標準・CVP・直接原価'], ['q', '工業: 工場会計・基礎知識']
  ];
  root.BOKI = B;
})(typeof window !== 'undefined' ? window : globalThis);

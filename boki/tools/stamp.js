/* 部品の中身から版の名前(CACHE)と中身の印(SUM)を作り、sw.js に書く。中身を変えたら実行: node boki/tools/stamp.js(付け忘れは tests/check.js が見つける) */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto'), root = path.join(__dirname, '..'), sw = path.join(root, 'sw.js');
function sha(b) { return crypto.createHash('sha256').update(b).digest('hex'); }
function made() {   // 印を付け直した sw.js
  var t = fs.readFileSync(sw, 'utf8'), m = {};
  t.match(/SHELL = \[(.*?)\]/)[1].match(/'[^']+'/g).map(function (s) { return s.slice(1, -1); }).filter(function (f) { return f !== './'; }).forEach(function (f) { m[f] = sha(fs.readFileSync(path.join(root, f))).slice(0, 16); });
  t = t.replace(/var SUM = \{.*\};/, 'var SUM = ' + JSON.stringify(m) + ';');
  return t.replace(/'boki2-[0-9a-f]+'/, "'boki2-" + sha(t.replace(/'boki2-[0-9a-f]+'/, '')).slice(0, 12) + "'");
}
module.exports = made;
if (require.main === module) { var a = fs.readFileSync(sw, 'utf8'), b = made(); if (a !== b) fs.writeFileSync(sw, b); console.log(a === b ? '版の名前は最新' : '版の名前を付け直した'); }

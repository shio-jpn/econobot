/* 部品の中身から版の名前を作り、sw.js に書く。中身を変えたら実行: node boki/tools/stamp.js(付け忘れは tests/check.js が見つける) */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto'), root = path.join(__dirname, '..'), sw = path.join(root, 'sw.js');
function tag() {
  var h = crypto.createHash('sha256'), t = fs.readFileSync(sw, 'utf8');
  t.match(/SHELL = \[(.*?)\]/)[1].match(/'[^']+'/g).map(function (s) { return s.slice(1, -1); }).filter(function (f) { return f !== './'; }).forEach(function (f) { h.update(f).update(fs.readFileSync(path.join(root, f))); });
  return 'boki2-' + h.update(t.replace(/'boki2-[0-9a-f]+'/, '')).digest('hex').slice(0, 12);
}
module.exports = tag;
if (require.main === module) { var a = fs.readFileSync(sw, 'utf8'), b = a.replace(/'boki2-[0-9a-f]+'/, "'" + tag() + "'"); if (a !== b) fs.writeFileSync(sw, b); console.log(a === b ? '版の名前は最新' : '版の名前を付け直した'); }

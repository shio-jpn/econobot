/* index.html の部品(js)のURLに、中身の指紋(SHA-256の先頭12文字)を付ける(2026-12-22)。
   指紋が同じ部品は端末の保存分から出すので、開くのが速い。中身を変えたら指紋も変わり、すぐ新しいものを取る。
   js/ や data/*.js を変えたら実行: node learn/tools/stamp.js (付け忘れは tests/check.js が見つける) */
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var root = path.join(__dirname, '..'), page = path.join(root, 'index.html');
function stamp(html) {
  return html.replace(/<script src="([^"?]+)(?:\?v=[^"]*)?"/g, function (_, f) {
    return '<script src="' + f + '?v=' + crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex').slice(0, 12) + '"';
  });
}
module.exports = stamp;
if (require.main === module) {
  var a = fs.readFileSync(page, 'utf8'), b = stamp(a);
  if (a !== b) fs.writeFileSync(page, b);
  console.log(a === b ? '指紋は最新' : '指紋を付け直した');
}

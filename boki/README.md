# 簿記2級 仕訳道場

日商簿記2級の仕訳を、忘却曲線とケアレスミス対策で仕上げるスマホ用アプリです。ビルド不要の静的サイトで、
GitHub Pages では `https://<ユーザー名>.github.io/econobot/boki/` で開きます。ホーム画面に追加すると、全画面・オフラインで使えます。

- 設計プロンプトと決めたことの理由: `DESIGN_PROMPT.md`
- `data/syllabus.js` 出題区分表 / `data/q1〜q6.js` 論点(問題を作る関数) / `data/big.js` 第2問・第3問、`data/big2.js` 第4問・第5問の総合問題 / `js/core.js` 採点・電卓・忘却曲線 / `js/app.js` 画面
- 中身を変えたら `node boki/tools/stamp.js`、試験は `node boki/tests/check.js`
- 記録は端末の中(localStorage の `boki2-v1`)だけ。「記録」→「記録の控え」で書き出し・読み込み

## 論点の足し方
`data/q*.js` に `Q(id, 組, 区分表のキー, 名前, 要点, 注意, 作る関数, 年度)` を足す。書き方は `data/lib.js` の先頭。
区分表が変わったら `data/syllabus.js` を直すと、論点のない項目を試験が見つけます。

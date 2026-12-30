# stocks(旧・株トレ道場) + EconoBot

- `learn/`: 学習アプリ(GitHub Pages)。`*.py`: ニュース・分析・予想・オプションのBot(GitHub Actions)
- 画面のコード(learn/js・learn/data/*.js)を変えたら `node learn/tools/stamp.js`。試験は `python3 -m unittest discover -s tests -q` と `node learn/tests/check.js`
- `boki/`: 簿記2級の仕訳アプリ。`boki/` を変えたら `node boki/tools/stamp.js` と `node boki/tests/check.js`。設計は `boki/DESIGN_PROMPT.md`
- アプリの通知: `push.py`(朝8:00・夕方17:30ちょうどに1件。更新とは別の `notify.yml` が送り、更新が遅れた日も予備の内容で送る)。宛先は GitHub Secrets の PUSH_KEY(アプリの「通知」で作る登録コード)。試し送りは push.yml。コードと宛先をログ・チャットに出さない
- ニュースの文はAIに書かせない。`faithful.py`: 原文のまま抜き出す → 原文のまま各社を照らす → 訳す → 訳を英文と照らす。通知・ウィジェットの見出しは news.json の `lead`(報道機関の見出しのまま)
- Gemini の無料枠は1日約20回/モデル。試しに動かさない

## 「なぜ上がった/下がった」と聞かれた時の手順

手作業で値を集めない。基準や時刻の取り違えが起きる(2026-12-22: エヌビディアの夜間の下げを -0.3% と答えたが、実際は約 -4%)。

1. **測る**: `python3 market_now.py 話題`(例: 半導体。個別の銘柄は `--sym 7203.T,XOM`)。
2. **報道を集める**: この環境から Google ニュースを開けない時は、GitHub で動かして結果を読む。
   `gh api repos/{owner}/{repo}/actions/workflows/now.yml/dispatches -X POST -f ref=main -f 'inputs[topic]=半導体'` → 約1分後に
   `gh api 'repos/{owner}/{repo}/contents/now.json?ref=market-now' -H 'Accept: application/vnd.github.raw'`。`at` が今回の時刻か確かめる。
   加えて WebSearch でも探す。話題の語だけを渡し、利用者の情報は入れない
3. **照らす**: 理由は、(a) 動いた時間帯と報道の時刻が合うか、(b) 動いた業種と材料の内容が合うか(例: 装置の輸出規制なら装置株が弱いはず)、
   (c) 信頼できる2社以上がその材料を値動きの理由に挙げているか、の3つで判断する。そろわないものは「背景」と書く
4. **答える**: 最初に答え。次に市場全体か業種に偏った動きか、数字の表(時刻つき)、理由、確かめられなかったこと、出典。

守ること:
- 質問の言葉(「大幅に」など)と測った値が食い違う時は、質問を疑う前に、値が古い・止まっている可能性を調べる
- 「古い値」「目安」と付いた値を「いま」の値として書かない。`■ 確かめられていないこと` は答えにも書く
- 米国の個別株の時間外は日本時間10時〜18時に止まる。16時からはフランクフルトの値(スクリプトが使う)。10〜16時は先物とアジア株で見る
- 前に答えた値が違っていたら、先に訂正する

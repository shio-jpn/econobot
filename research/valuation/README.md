# 割安・割高の判断に足す要因の検証(2026-12-10)

1. `python3 cache.py` … 全銘柄の10年の日足と決算の数字を raw.pkl に保存(1回だけ。時間がかかる)
2. `python3 study.py` … 決算ごとの観測と候補の要因(稼ぐ力・利益の質・ROE・借金・勢い)を obs.pkl に作る
3. `python3 analyze.py` / `python3 robust.py` … 要因ごとの順位相関と、今の点数に足した時の変化、市場・時期で分けた確認
4. `python3 bt_cached.py` … 保存したデータで backtest_stocks.py をそのまま動かす(採用後の確認)

結果は learn/DESIGN_STOCK.md の 9 章。

"""全銘柄の10年の株価と決算の数字を一度だけ取って保存する(検証を何度も回すため)"""
import sys, os, pickle, time
sys.path.insert(0, "/home/user/econobot")
import stocks as S
EXTRA = ["quarterlyOperatingIncome", "annualOperatingIncome", "trailingOperatingIncome", "quarterlyGrossProfit",
         "annualGrossProfit", "trailingGrossProfit", "quarterlyTotalAssets", "annualTotalAssets", "quarterlyTotalDebt",
         "annualTotalDebt", "annualOperatingCashFlow", "trailingOperatingCashFlow", "quarterlyStockholdersEquity",
         "annualRetainedEarnings", "annualTotalRevenue", "quarterlyTotalRevenue", "trailingTotalRevenue"]
S.TS_TYPES = list(dict.fromkeys(S.TS_TYPES + EXTRA))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw.pkl")
data = pickle.load(open(out, "rb")) if os.path.exists(out) else {}
bench = data.get("_bench") or {m: S.fetch_chart(sym, "10y") for m, sym in S.BENCH.items()}
data["_bench"] = bench
for i, (sym, ja, sector, mkt) in enumerate(S.UNIVERSE):
    if sym in data:
        continue
    try:
        meta, rows = S.fetch_chart(sym, "10y")
        raw = S.fetch_ts(sym)
        data[sym] = dict(ja=ja, sector=sector, mkt=mkt, meta=meta, rows=rows, raw=raw)
    except Exception as e:
        print("WARN", sym, e, flush=True)
    if i % 10 == 0:
        pickle.dump(data, open(out, "wb")); print(i, flush=True)
    time.sleep(0.15)
pickle.dump(data, open(out, "wb"))
print("done", len(data) - 1)

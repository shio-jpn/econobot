import sys, pickle, json
sys.path.insert(0, "/home/user/econobot")
import stocks as S, backtest_stocks as B
data = pickle.load(open("raw.pkl", "rb"))
bench = data.pop("_bench")
inv = {v: k for k, v in S.BENCH.items()}
def chart(sym, rng):
    if sym in inv: return bench[inv[sym]]
    d = data[sym]; return d["meta"], d["rows"]
S.fetch_chart = chart
S.fetch_ts = lambda sym: data[sym]["raw"]
uni = [u for u in S.UNIVERSE if u[0] in data]
res = B.summarize(B.run(uni, sleep=0))
print(res["n"], res["score_ic"])
for k, v in res["factors"].items(): print(k, v.get("ex60"))
for k, v in res["labels"].items(): print(k, v.get("ex60"))
json.dump(res, open("bt_new.json", "w"), ensure_ascii=False)

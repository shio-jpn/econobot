"""シカゴの日経平均先物(CME 円建て NIY=F)と日経平均の終値の差で、翌日・5日後を当てる検証(2026-12-21)。
python3 fetch.py && python3 futures.py(data/NIYF.json が無ければ取りに行く)"""
import json, bisect, math, os, urllib.request, urllib.parse, datetime
from collections import defaultdict
if not os.path.exists("data/NIYF.json"):
    u = "https://query1.finance.yahoo.com/v8/finance/chart/NIY%3DF?period1=1072915200&period2=1798000000&interval=1d"
    j = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=60))["chart"]["result"][0]
    off = j["meta"].get("gmtoffset", 0)
    json.dump([(datetime.datetime.utcfromtimestamp(t + off).strftime("%Y-%m-%d"), x)
               for t, x in zip(j["timestamp"], j["indicators"]["quote"][0]["close"]) if x], open("data/NIYF.json", "w"))
N, S, F = (json.load(open(f"data/{s}.json")) for s in ("N225", "GSPC", "NIYF"))
fd, fv = [d for d, _ in F], [v for _, v in F]
sd, sv = [d for d, _ in S], [v for _, v in S]
nv = [v for _, v in N]


def at(ds, vs, day):   # 日付 < day の最新の終値(先物の日付は米国時間の取引日。その引けは日本時間の翌朝6〜7時)
    i = bisect.bisect_left(ds, day) - 1
    return vs[i] if i >= 0 else None


H, K = 5, 0.25
one, five = [], defaultdict(list)
for i in range(60, len(N) - H - 1):
    t, tn = N[i][0], N[i + 1][0]
    f1, s0, s1 = at(fd, fv, tn), at(sd, sv, t), at(sd, sv, tn)
    if t < "2008" or not (f1 and s0 and s1):
        continue
    g = (f1 / nv[i] - 1) * 100
    spx = (s1 / s0 - 1) * 100
    one.append((t, g, spx, (nv[i + 1] / nv[i] - 1) * 100))
    r = [(b / a - 1) * 100 for a, b in zip(nv[i - 60:i], nv[i - 59:i + 1])]
    m = sum(r) / 60
    band = K * math.sqrt(sum((q - m) ** 2 for q in r) / 59) * math.sqrt(H)
    r5 = (nv[i + H] / nv[i] - 1) * 100
    cls = "上昇" if r5 > band else "下落" if r5 < -band else "もみ合い"
    y = five[t[:4]]
    y.append((cls == "上昇", cls == ("下落" if 0.6 * spx < -band else "上昇"), cls == ("下落" if g < -band else "上昇")))
hit = lambda xs, k: 100 * sum((x[k] > 0) == (x[3] > 0) for x in xs) / len(xs)   # noqa: E731
print(f"翌日の向き {len(one)}日: 先物の差 {hit(one, 1):.1f}%  S&P 500 {hit(one, 2):.1f}%  いつも上げ {100 * sum(x[3] > 0 for x in one) / len(one):.1f}%")
for lo, hi in ((0, .25), (.25, .5), (.5, 1), (1, 2), (2, 99)):
    g = [x for x in one if lo <= abs(x[1]) < hi]
    print(f"  先物の差 {lo}〜{hi}%: {len(g)}日 {hit(g, 1):.1f}%")
allv = [v for ys in five.values() for v in ys]
print("5日後(上昇/下落/もみ合い): いつも上昇 %.1f%%  S&P×0.6 %.1f%%  先物の差 %.1f%%" % tuple(100 * sum(v[k] for v in allv) / len(allv) for k in range(3)))
print("先物の差が S&P×0.6 を上回った年:", sum(sum(v[2] for v in ys) > sum(v[1] for v in ys) for ys in five.values()), "/", len(five))

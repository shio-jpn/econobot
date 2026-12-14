import json, math, bisect
from collections import Counter, defaultdict
L = lambda s: json.load(open(f"data/{s}.json"))
N, S, X = L("N225"), L("GSPC"), L("SOX")
nd = [d for d, _ in N]; nv = [v for _, v in N]
def last_before(rows, day):          # 終値の日付 < day の最新
    ds = [d for d, _ in rows]
    return ds, [v for _, v in rows]
sd_, sv = last_before(S, None); xd, xv = last_before(X, None)
def us_at(ds, vs, day):  # 日付 < day の最新の終値
    i = bisect.bisect_left(ds, day) - 1
    return vs[i] if i >= 0 else None
H, K = 5, 0.25
rows = []
for i in range(60, len(N) - H - 1):
    t, tn = nd[i], nd[i + 1]
    s0, s1 = us_at(sd_, sv, t), us_at(sd_, sv, tn)
    x0, x1 = us_at(xd, xv, t), us_at(xd, xv, tn)
    if not (s0 and s1 and x0 and x1): continue
    r = [(b / a - 1) * 100 for a, b in zip(nv[i - 60:i], nv[i - 59:i + 1])]
    m = sum(r) / len(r); sd = math.sqrt(sum((q - m) ** 2 for q in r) / (len(r) - 1))
    band = K * sd * math.sqrt(H)
    r5 = (nv[i + H] / nv[i] - 1) * 100
    cls = "上昇" if r5 > band else "下落" if r5 < -band else "もみ合い"
    rows.append(dict(t=t, y=int(t[:4]), spx=(s1 / s0 - 1) * 100, sox=(x1 / x0 - 1) * 100,
                     n1=(nv[i + 1] / nv[i] - 1) * 100, r5=r5, band=band, sd=sd, cls=cls))
print("件数", len(rows), rows[0]["t"], rows[-1]["t"])

def beta(tr, k):
    mx = sum(r[k] for r in tr) / len(tr); my = sum(r["n1"] for r in tr) / len(tr)
    return sum((r[k] - mx) * (r["n1"] - my) for r in tr) / sum((r[k] - mx) ** 2 for r in tr)
BINS = [-1.5, -0.5, 0.5, 1.5]
res = defaultdict(lambda: defaultdict(list))
for yr in range(2008, 2027):
    tr = [r for r in rows if r["y"] < yr]; te = [r for r in rows if r["y"] == yr]
    b = beta(tr, "spx")
    tab = defaultdict(Counter)
    for r in tr: tab[bisect.bisect(BINS, b * r["spx"] / r["sd"])][r["cls"]] += 1
    for r in te:
        e = b * r["spx"]
        z = bisect.bisect(BINS, e / r["sd"])
        R = res[yr]
        R["d_up"].append(r["n1"] > 0)
        R["d_carry"].append((e > 0) == (r["n1"] > 0))
        R["U"].append(r["cls"] == "上昇")
        c1 = "下落" if e < -r["band"] else "上昇"
        R["C1"].append(r["cls"] == c1)
        R["C2"].append(r["cls"] == tab[z].most_common(1)[0][0])
        R["_c1dn"].append(c1 == "下落"); R["_c1dn_hit"].append(c1 == "下落" and r["cls"] == "下落")
        R["_big"].append(r["spx"] <= -2); R["_big_dn"].append(r["spx"] <= -2 and r["cls"] == "下落")
        R["_big_up"].append(r["spx"] <= -2 and r["cls"] == "上昇")
        R["_t"].append(r["t"])
pct = lambda a: f"{100 * sum(a) / len(a):5.1f}%"
print("年    件数 | 翌日:いつも上 米国の向き | 5日:いつも上昇 米国ルール 学習表")
tot = defaultdict(list); wins = Counter()
for yr, R in res.items():
    for k, v in R.items(): tot[k] += v
    print(yr, f"{len(R['U']):4d} |", pct(R["d_up"]), pct(R["d_carry"]), "|", pct(R["U"]), pct(R["C1"]), pct(R["C2"]))
    wins["d"] += sum(R["d_carry"]) > sum(R["d_up"]); wins["c1"] += sum(R["C1"]) > sum(R["U"]); wins["c1eq"] += sum(R["C1"]) >= sum(R["U"]); wins["c2"] += sum(R["C2"]) > sum(R["U"])
print("全体", len(tot["U"]), "|", pct(tot["d_up"]), pct(tot["d_carry"]), "|", pct(tot["U"]), pct(tot["C1"]), pct(tot["C2"]))
print("勝った年(19年中): 翌日", wins["d"], " 5日ルール", wins["c1"], "(引分含む", wins["c1eq"], ") 学習表", wins["c2"])
n = sum(tot["_c1dn"]); print(f"米国ルールが『下落』と言った回数 {n}, そのうち実際に下落 {sum(tot['_c1dn_hit'])} ({100*sum(tot['_c1dn_hit'])/n:.1f}%)")
n = sum(tot["_big"]); print(f"前夜S&P−2%以下 {n}回: 5日後 下落 {sum(tot['_big_dn'])} 上昇 {sum(tot['_big_up'])}")
# 重なりを避けた検定(5日おき)と、2つの方法で答えが違った日だけの二項検定
def mcn(a, b, step):
    aa, bb = a[::step], b[::step]
    w = sum(1 for p, q in zip(aa, bb) if q and not p); l = sum(1 for p, q in zip(aa, bb) if p and not q)
    n = w + l; z = (w - n / 2) / math.sqrt(n / 4) if n else 0
    p = math.erfc(abs(z) / math.sqrt(2))
    return w, l, round(z, 2), round(p, 4)
print("翌日: 米国の向き vs いつも上 (勝,負,z,p)", mcn(tot["d_up"], tot["d_carry"], 1))
for off in range(5):
    print(f"5日(重なり無し,開始{off}): 米国ルール vs いつも上昇", mcn(tot["U"][off:], tot["C1"][off:], 5))
b = beta([r for r in rows if r["y"] >= 2008], "spx"); ball = beta(rows, "spx"); bsox = beta(rows, "sox")
print("beta 2008- ", round(b, 3), " all", round(ball, 3), " sox", round(bsox, 3))
up = [r for r in rows if r["y"] >= 2008 and b * r["spx"] > r["band"]]
mid = [r for r in rows if r["y"] >= 2008 and abs(b * r["spx"]) <= r["band"]]
dn = [r for r in rows if r["y"] >= 2008 and b * r["spx"] < -r["band"]]
for nm, g in (("米国が大きく上げた", up), ("ふだん", mid), ("米国が大きく下げた", dn)):
    c = Counter(r["cls"] for r in g); n = len(g)
    print(nm, n, {k: f"{100*v/n:.0f}%" for k, v in c.items()}, "翌日上げ", f"{100*sum(r['n1']>0 for r in g)/n:.0f}%")
for y0 in (2008, 2016, 2023):
    print(y0, "以降 beta", round(beta([r for r in rows if r["y"] >= y0], "spx"), 3))

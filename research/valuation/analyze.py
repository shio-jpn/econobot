"""obs.pkl から、候補の要因の当てる力(IC)と、今の点数に足した時の変化を見る"""
import os, pickle, sys, math
sys.path.insert(0, "/home/user/econobot")
import backtest_stocks as B

D = os.path.dirname(os.path.abspath(__file__))
O = pickle.load(open(os.path.join(D, sys.argv[1] if len(sys.argv) > 1 else "obs.pkl"), "rb"))
SIGN = {"roe": 1, "gpa": 1, "opa": 1, "accr": -1, "lev": -1, "mom": 1, "rev1m": -1, "d200": 1}


def q(o):
    return o["date"][:4] + "Q" + str((int(o["date"][5:7]) - 1) // 3 + 1)


def pct_in_group(key, sign):
    """同じ市場・同じ四半期の中での順位(0〜100)。sign=-1 なら小さいほど上"""
    g = {}
    for o in O:
        x = o["f"].get(key)
        if x is not None:
            g.setdefault((o["mkt"], q(o)), []).append((x * sign, o))
    for k, xs in g.items():
        xs.sort(key=lambda t: t[0])
        n = len(xs)
        for i, (_, o) in enumerate(xs):
            o.setdefault("p", {})[key] = 100 * i / (n - 1) if n > 1 else 50


def by_q_ic(xs, fx, h):
    g = {}
    for o in xs:
        if h in o and fx(o) is not None:
            g.setdefault(q(o), []).append(o)
    ics = [B.spearman([fx(o) for o in v], [o[h] for o in v]) for v in g.values() if len(v) >= 20]
    ics = [x for x in ics if x is not None]
    if not ics:
        return None, None, 0
    m = sum(ics) / len(ics)
    sd = (sum((x - m) ** 2 for x in ics) / max(1, len(ics) - 1)) ** 0.5
    return round(m, 3), round(m / (sd / math.sqrt(len(ics))), 2) if sd else None, len(ics)


for k, s in SIGN.items():
    pct_in_group(k, s)

print("n", len(O))
for h in ("ex20", "ex60"):
    print("==", h)
    xs = [o for o in O if h in o]
    base = [o for o in xs if o["score"] is not None]
    print(f"今の点数   pooled IC {B.spearman([o['score'] for o in base], [o[h] for o in base])}  四半期平均 {by_q_ic(base, lambda o: o['score'], h)}")
    for k, s in SIGN.items():
        ys = [o for o in xs if o.get("p", {}).get(k) is not None]
        print(f"{k:6s} n={len(ys):5d} pooled {B.spearman([o['p'][k] for o in ys], [o[h] for o in ys])}  四半期平均(IC, t, 期数) {by_q_ic(ys, lambda o, k=k: o['p'][k], h)}")


def band(p):
    return 2 if p >= 80 else 1 if p >= 60 else 0 if p >= 40 else -1 if p >= 20 else -2


def combo(o, add):
    sw = sum(w for _, w in o["parts"].values())
    ss = sum(sc * w for sc, w in o["parts"].values())
    for k, w in add.items():
        p = o.get("p", {}).get(k)
        if p is not None:
            ss += band(p) * w
            sw += w
    return ss / sw if sw >= 3 else None


print("== 組み合わせ(今の点数に足す)")
for add in ({}, {"roe": 1}, {"gpa": 1}, {"opa": 1}, {"accr": 1}, {"lev": 1}, {"mom": 1},
            {"roe": 1, "accr": 1}, {"gpa": 1, "accr": 1}, {"roe": 1, "gpa": 1, "accr": 1}, {"roe": 1.5, "accr": 1},
            {"roe": 1, "accr": 1, "mom": 1}, {"gpa": 1, "accr": 1, "mom": 1}, {"opa": 1, "accr": 1}, {"roe": 2, "accr": 1.5}):
    row = []
    for h in ("ex20", "ex60"):
        xs = [o for o in O if h in o and combo(o, add) is not None]
        row.append(f"{h} pooled {B.spearman([combo(o, add) for o in xs], [o[h] for o in xs])} q {by_q_ic(xs, lambda o: combo(o, add), h)[:2]} n={len(xs)}")
    print(add, " | ".join(row))

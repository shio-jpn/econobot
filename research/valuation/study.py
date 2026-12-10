"""割安・割高の判断に足す候補(稼ぐ力・利益の質・財務・勢い)の検証。raw.pkl(cache.py)を使い、通信しない"""
import sys, os, pickle, math
from datetime import datetime, timedelta
sys.path.insert(0, "/home/user/econobot")
import stocks as S
import backtest_stocks as B

D = os.path.dirname(os.path.abspath(__file__))
data = pickle.load(open(os.path.join(D, "raw.pkl"), "rb"))
bench = data.pop("_bench")
LAG = 45


def ser(raw, *keys):
    xs = []
    for k in keys:
        xs += raw.get(k) or []
    m = {}
    for a, x in sorted(xs):
        m[a] = x
    return sorted(m.items())


def build():
    prep = {}
    for sym, d in data.items():
        raw, rows, meta = d["raw"], d["rows"], d["meta"]
        ts = S.derive_ts(raw, rows, meta.get("currency"), meta.get("splits"), meta.get("divs"), sym)
        if not raw.get("trailingPeRatio"):
            ts["_obs"] = sorted({a for a, _ in (raw.get("quarterlyNetIncome") or []) + (raw.get("annualNetIncome") or [])})
        prep[sym] = (d, ts)
    obs = []
    for sym, (d, ts) in prep.items():
        for d0 in ts.get("_obs") or [x[0] for x in ts.get("trailingPeRatio", [])]:
            sig = (datetime.strptime(d0, "%Y-%m-%d") + timedelta(days=LAG)).strftime("%Y-%m-%d")
            obs.append((sig, d0, sym))
    vals = {(sym, d0): B.val_at(prep[sym][1], d0) for sig, d0, sym in obs}
    out = []
    for sig, d0, sym in obs:
        d, ts = prep[sym]
        raw, rows = d["raw"], d["rows"]
        v = vals[(sym, d0)]
        if not v["pe"] and v["ps_pct"] is None:
            continue
        lo = (datetime.strptime(d0, "%Y-%m-%d") - timedelta(days=50)).strftime("%Y-%m-%d")
        hi = (datetime.strptime(d0, "%Y-%m-%d") + timedelta(days=50)).strftime("%Y-%m-%d")
        peers = [vals[(s2, e2)] for (s2, e2) in vals if s2 != sym and lo <= e2 <= hi and data[s2]["sector"] == d["sector"] and data[s2]["mkt"] == d["mkt"]]
        sec = {}
        for k in ("pe", "ev_ebitda", "pb", "ps"):
            xs = [p[k] for p in peers if p.get(k) and p[k] > 0]
            sec[k] = S.median(xs) if len(xs) >= 2 else None
        j = S.judge(v, {"lo52": 0, "hi52": 0}, sec, d["sector"])
        k0 = B.price_on_or_after(rows, sig)
        if k0 is None:
            continue
        # 候補の要因(sig の時点で分かっている数字)
        kn = lambda s: S._known(s, sig, 0) if s else None   # noqa: E731  sig は d0+45日なので、d0 までの決算は分かっている
        eq = kn([x for x in ser(raw, "quarterlyCommonStockEquity", "annualCommonStockEquity") if x[0] <= d0])
        ta = kn([x for x in ser(raw, "quarterlyTotalAssets", "annualTotalAssets") if x[0] <= d0])
        debt = kn([x for x in ser(raw, "quarterlyTotalDebt", "annualTotalDebt") if x[0] <= d0])
        ni_s = [x for x in (ts.get("_ni") or []) if x[0] <= d0]
        ni = ni_s[-1][1] if ni_s else None
        ani = kn([x for x in ser(raw, "annualNetIncome") if x[0] <= d0])
        ocf = kn([x for x in ser(raw, "annualOperatingCashFlow") if x[0] <= d0])
        gp = kn([x for x in ser(raw, "annualGrossProfit") if x[0] <= d0])
        oi = kn([x for x in ser(raw, "annualOperatingIncome") if x[0] <= d0])
        rev = kn([x for x in ser(raw, "annualTotalRevenue") if x[0] <= d0])
        c = [r[4] for r in rows[:k0 + 1]]
        f = {
            "roe": ni / eq * 100 if ni is not None and eq and eq > 0 else None,
            "gpa": gp / ta * 100 if gp is not None and ta else None,
            "opa": oi / ta * 100 if oi is not None and ta else None,
            "opm": oi / rev * 100 if oi is not None and rev else None,
            "accr": (ani - ocf) / ta * 100 if ani is not None and ocf is not None and ta else None,
            "lev": debt / ta * 100 if debt is not None and ta else None,
            "mom": (c[-22] / c[-253] - 1) * 100 if len(c) > 253 and c[-253] else None,
            "rev1m": (c[-1] / c[-22] - 1) * 100 if len(c) > 22 else None,
            "d200": (c[-1] / (sum(c[-200:]) / 200) - 1) * 100 if len(c) >= 200 else None,
        }
        rec = {"sym": sym, "mkt": d["mkt"], "sector": d["sector"], "date": rows[k0][0], "label": j["label"], "score": j["score"],
               "parts": {p["key"]: (p["score"], p["w"]) for p in j["parts"] if p.get("score") is not None and p.get("w")}, "f": f}
        bd = {r[0]: r[4] for r in bench[d["mkt"]][1]}
        for h in (20, 60):
            if k0 + h < len(rows) and rows[k0][0] in bd and rows[k0 + h][0] in bd:
                rec[f"ex{h}"] = ((rows[k0 + h][4] / rows[k0][4]) - (bd[rows[k0 + h][0]] / bd[rows[k0][0]])) * 100
        out.append(rec)
    return out


if __name__ == "__main__":
    o = build()
    pickle.dump(o, open(os.path.join(D, "obs.pkl"), "wb"))
    print(len(o), min(x["date"] for x in o), max(x["date"] for x in o))
    for k in ("roe", "gpa", "opa", "opm", "accr", "lev", "mom"):
        print(k, sum(1 for x in o if x["f"][k] is not None))

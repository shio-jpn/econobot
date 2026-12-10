"""25年の日次データから、5営業日後の方向(上昇・下落・もみ合い)と、その日に分かっている特徴量を作る"""
import json, math, os, datetime as dt
import numpy as np

D = os.path.dirname(os.path.abspath(__file__))
FLAT_K, H = 0.25, 5


def load(name):
    r = json.load(open(os.path.join(D, name + ".json")))["chart"]["result"][0]
    ts, c = r["timestamp"], r["indicators"]["quote"][0]["close"]
    tz = r["meta"].get("gmtoffset", 0)
    out = {}
    for t, x in zip(ts, c):
        if x is None:
            continue
        out[dt.datetime.utcfromtimestamp(t + tz).date()] = x
    return sorted(out.items())


def asof(rows):
    """日付 → その日以前で最新の値(前日以前: strict)"""
    ds = [d for d, _ in rows]
    vs = [v for _, v in rows]
    import bisect
    def f(d, strict=False, back=0):
        i = (bisect.bisect_left(ds, d) - 1) if strict else (bisect.bisect_right(ds, d) - 1)
        i -= back
        return vs[i] if i >= 0 else None
    return f


def build(market):
    idx = load("GSPC" if market == "us" else "N225")
    other = load("N225" if market == "us" else "GSPC")
    vix, tnx, jpy = asof(load("VIX")), asof(load("TNX")), asof(load("JPYX"))
    oth = asof(other)
    d = [x[0] for x in idx]
    v = np.array([x[1] for x in idx])
    r1 = np.r_[np.nan, (v[1:] / v[:-1] - 1) * 100]
    rows = []
    for i in range(260, len(v) - H):
        sd = np.std(r1[i - 59:i + 1], ddof=1)
        band = FLAT_K * sd * math.sqrt(H)
        ret5 = (v[i + H] / v[i] - 1) * 100
        y = 0 if ret5 > band else 1 if ret5 < -band else 2
        prev5 = (v[i] / v[i - 5] - 1) * 100
        prev20 = (v[i] / v[i - 20] - 1) * 100
        ma200 = v[i - 199:i + 1].mean()
        ma50 = v[i - 49:i + 1].mean()
        sd250 = np.std(r1[i - 249:i + 1], ddof=1)
        day = d[i]
        # 他の市場: 米国の予想なら日本の同じ日(先に引ける)、日本の予想なら米国の前日まで
        if market == "us":
            o0, o1 = oth(day), oth(day, back=1)
            vx, vx5 = vix(day), vix(day, back=5)
            tn, tn5 = tnx(day), tnx(day, back=5)
        else:
            o0, o1 = oth(day, strict=True), oth(day, strict=True, back=1)
            vx, vx5 = vix(day, strict=True), vix(day, strict=True, back=5)
            tn, tn5 = tnx(day, strict=True), tnx(day, strict=True, back=5)
        jy, jy5 = jpy(day), jpy(day, back=5)
        if None in (o0, o1, vx, vx5, tn, tn5, jy, jy5):
            continue
        # その月の残り営業日(だいたい): 次の月初までの営業日数
        nm = sum(1 for k in range(1, 6) if i + k < len(d) and d[i + k].month == day.month)
        rows.append(dict(
            date=day, y=y, ret5=ret5, band=band, sd=sd,
            z5=prev5 / (sd * math.sqrt(5)), z20=prev20 / (sd * math.sqrt(20)), z1=r1[i] / sd,
            ma200=(v[i] / ma200 - 1) * 100 / sd, ma50=(v[i] / ma50 - 1) * 100 / sd,
            above=1.0 if v[i] >= ma200 else 0.0, volr=sd / sd250,
            vix=vx, vixc=math.log(vx / vx5), tnxc=(tn - tn5), jpyc=(jy / jy5 - 1) * 100,
            other1=(o0 / o1 - 1) * 100 / sd, wd=day.weekday(), mend=nm))
    return rows


if __name__ == "__main__":
    import pickle
    out = {m: build(m) for m in ("us", "jp")}
    for m, r in out.items():
        ys = np.array([x["y"] for x in r])
        print(m, len(r), r[0]["date"], r[-1]["date"], [round((ys == k).mean() * 100, 1) for k in range(3)])
    pickle.dump(out, open(os.path.join(D, "rows.pkl"), "wb"))

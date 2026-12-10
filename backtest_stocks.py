"""銘柄の割安・割高の判断の規則を、過去のデータで検証する(2026-11-29)

stocks.py の judge() を、過去の各四半期の時点で「その時に分かっていた数字だけ」で動かし、
その後20・60営業日の騰落を指数(米国=SPY、日本=1306.T)と比べる。要因ごとに「割安側と判断した時/割高側と判断した時」の
指数との差の平均と、点数と指数との差の順位相関(IC)を出し、規則の重みを見直す材料にする。

先読みを避けるため、四半期の数字は日付の45日後(決算の発表の後)に分かったものとして扱い、騰落もその日から数える。
使い方: python backtest_stocks.py learn/data/stock_backtest.json
"""
import json
import sys
import time
from bisect import bisect_left, bisect_right
from datetime import datetime, timedelta

import stocks as S

LAG = 45            # 四半期の数字が分かるまでの日数
HORIZONS = (20, 60)


def _upto(series, day):
    """day 以前の点だけ"""
    return [x for x in series if x[0] <= day]


def val_at(ts, day):
    """day の時点で分かっていた数字で、valuation() と同じ形を作る"""
    t = {k: (_upto(v, day) if isinstance(v, list) else v) for k, v in ts.items()}
    return S.valuation(t)


def price_on_or_after(rows, day):
    ds = [r[0] for r in rows]
    k = bisect_left(ds, day)
    return k if k < len(rows) else None


def spearman(xs, ys):
    n = len(xs)
    if n < 10:
        return None

    def rank(v):
        o = sorted(range(n), key=lambda i: v[i])
        r = [0.0] * n
        i = 0
        while i < n:
            j = i
            while j + 1 < n and v[o[j + 1]] == v[o[i]]:
                j += 1
            for k in range(i, j + 1):
                r[o[k]] = (i + j) / 2
            i = j + 1
        return r
    a, b = rank(xs), rank(ys)
    ma, mb = sum(a) / n, sum(b) / n
    cov = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    va = sum((x - ma) ** 2 for x in a) ** 0.5
    vb = sum((y - mb) ** 2 for y in b) ** 0.5
    return round(cov / (va * vb), 3) if va and vb else None


def run(universe=S.UNIVERSE, sleep=0.15):
    bench = {}
    for m, sym in S.BENCH.items():
        bench[m] = S.fetch_chart(sym, "10y")[1]
    data = {}
    for sym, ja, sector, mkt in universe:
        try:
            meta, rows = S.fetch_chart(sym, "10y")
            raw = S.fetch_ts(sym)
            ts = S.derive_ts(raw, rows, meta.get("currency"), meta.get("splits"), meta.get("divs"), sym)   # 2026-12-08: 倍率が返らない時は自分で計算する
            if not raw.get("trailingPeRatio"):   # 判断した日は決算の日付(月末の倍率の点ではなく)
                ts["_obs"] = sorted({a for a, _ in (raw.get("quarterlyNetIncome") or []) + (raw.get("annualNetIncome") or [])})
            data[sym] = (ja, sector, mkt, rows, ts)
        except Exception as e:
            print(f"  [WARN] {sym}: {e}")
        time.sleep(sleep)
    # 判断した日(四半期の日付)の一覧
    obs = []
    for sym, (ja, sector, mkt, rows, ts) in data.items():
        for d0 in ts.get("_obs") or [x[0] for x in ts.get("trailingPeRatio", [])]:
            sig = (datetime.strptime(d0, "%Y-%m-%d") + timedelta(days=LAG)).strftime("%Y-%m-%d")
            obs.append((sig, d0, sym))
    print(f"  観測の候補: {len(obs)}件・{len(data)}銘柄")
    # 業種の中央値: 同じ四半期の日付(±50日)の同じ業種・市場の銘柄
    vals = {}
    for sig, d0, sym in obs:
        vals[(sym, d0)] = val_at(data[sym][4], d0)
    # 2026-12-10: 稼ぐ力・利益の質の順位は、同じ市場・同じ四半期の銘柄の中で出す(その時に分かっていた数字だけ)
    grp = {}
    for (sym, d0), v in vals.items():
        grp.setdefault((data[sym][2], d0[:4], (int(d0[5:7]) - 1) // 3), []).append((data[sym][2], data[sym][1], v))
    for xs in grp.values():
        S.quality_rank(xs)
    out = []
    for sig, d0, sym in obs:
        ja, sector, mkt, rows, ts = data[sym]
        v = vals[(sym, d0)]
        if not v["pe"] and v["ps_pct"] is None:
            continue
        lo = (datetime.strptime(d0, "%Y-%m-%d") - timedelta(days=50)).strftime("%Y-%m-%d")
        hi = (datetime.strptime(d0, "%Y-%m-%d") + timedelta(days=50)).strftime("%Y-%m-%d")
        peers = [vals[(s2, e2)] for (s2, e2) in vals if s2 != sym and lo <= e2 <= hi and data[s2][1] == sector and data[s2][2] == mkt]
        sec = {}
        for k in ("pe", "ev_ebitda", "pb", "ps"):
            xs = [p[k] for p in peers if p.get(k) and p[k] > 0]
            sec[k] = S.median(xs) if len(xs) >= 2 else None
        j = S.judge(v, {"lo52": 0, "hi52": 0}, sec, sector)
        k0 = price_on_or_after(rows, sig)
        b = bench[mkt]
        bd = {r[0]: r[4] for r in b}
        if k0 is None:
            continue
        rec = {"sym": sym, "date": rows[k0][0], "label": j["label"], "score": j["score"], "parts": {p["key"]: p["score"] for p in j["parts"] if p.get("score") is not None}}
        for h in HORIZONS:
            if k0 + h < len(rows) and rows[k0][0] in bd and rows[k0 + h][0] in bd:
                r = rows[k0 + h][4] / rows[k0][4] - 1
                rb = bd[rows[k0 + h][0]] / bd[rows[k0][0]] - 1
                rec[f"ex{h}"] = round((r - rb) * 100, 2)
        out.append(rec)
    return out


def summarize(obs):
    res = {"n": len(obs), "from": min((o["date"] for o in obs), default=None), "to": max((o["date"] for o in obs), default=None),
           "lag_days": LAG, "horizons": list(HORIZONS), "labels": {}, "factors": {}, "score_ic": {}}
    for h in HORIZONS:
        k = f"ex{h}"
        xs = [o for o in obs if k in o and o["label"]]
        res["score_ic"][k] = spearman([o["score"] for o in xs], [o[k] for o in xs])
        for lab in ("割安", "やや割安", "妥当", "やや割高", "割高"):
            g = [o[k] for o in xs if o["label"] == lab]
            if g:
                hit = sum(1 for e in g if (e > 0 if "割安" in lab else e < 0 if "割高" in lab else abs(e) < 3))
                res["labels"].setdefault(lab, {})[k] = {"n": len(g), "avg": round(sum(g) / len(g), 2), "med": round(sorted(g)[len(g) // 2], 2), "hit": round(hit * 100 / len(g))}
        keys = sorted({p for o in xs for p in o["parts"]})
        for f in keys:
            ys = [o for o in xs if f in o["parts"]]
            cheap = [o[k] for o in ys if o["parts"][f] > 0]
            rich = [o[k] for o in ys if o["parts"][f] < 0]
            d = res["factors"].setdefault(f, {})
            d[k] = {"n": len(ys), "ic": spearman([o["parts"][f] for o in ys], [o[k] for o in ys]),
                    "cheap_avg": round(sum(cheap) / len(cheap), 2) if cheap else None, "cheap_n": len(cheap),
                    "rich_avg": round(sum(rich) / len(rich), 2) if rich else None, "rich_n": len(rich),
                    "spread": round(sum(cheap) / len(cheap) - sum(rich) / len(rich), 2) if cheap and rich else None}
    return res


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "learn/data/stock_backtest.json"
    t0 = time.time()
    obs = run()
    res = summarize(obs)
    res["updated"] = datetime.now(S.JST).strftime("%Y-%m-%dT%H:%M+09:00")
    try:   # 2026-12-08: 取れるデータが減って件数が前回の半分未満なら、前回の検証を残す
        with open(out, encoding="utf-8") as f:
            old_n = json.load(f).get("n") or 0
    except Exception:
        old_n = 0
    if res["n"] < old_n / 2:
        print(f"  件数が前回の半分未満({res['n']} < {old_n})なので、前回の検証を残す")
        return
    with open(out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print(json.dumps(res, ensure_ascii=False, indent=1)[:4000])
    print(f"({time.time() - t0:.0f}秒)")


if __name__ == "__main__":
    main()

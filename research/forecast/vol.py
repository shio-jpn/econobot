"""5営業日後の値幅の予想(どのくらい動くか)の検証。方向は当たらないが、動く大きさは当たるかを見る"""
import pickle, os, math, datetime as dt
import numpy as np

D = os.path.dirname(os.path.abspath(__file__))
R = pickle.load(open(os.path.join(D, "rows.pkl"), "rb"))


def preds(r, how, k):
    sd60 = r["sd"]
    v = r["vix"] / math.sqrt(252)   # VIXを1日のばらつき(%)に
    if how == "sd60":
        s = sd60
    elif how == "vix":
        s = v
    else:
        s = 0.5 * sd60 + 0.5 * v
    return k * s * math.sqrt(5)


for m in ("us", "jp"):
    rows = R[m]
    for how in ("sd60", "vix", "mix"):
        cov, wid, cov90 = [], [], []
        for Y in range(2008, 2027):
            tr = [r for r in rows if (dt.date(Y, 1, 1) - r["date"]).days > 7]
            te = [r for r in rows if r["date"].year == Y]
            # 学習期間で、実際の5日騰落の |z| の 68% 点と 90% 点を出す(倍率)
            z = np.array([abs(r["ret5"]) / preds(r, how, 1) for r in tr])
            k68, k90 = np.quantile(z, 0.68), np.quantile(z, 0.90)
            for r in te:
                w = preds(r, how, k68)
                cov.append(abs(r["ret5"]) <= w)
                cov90.append(abs(r["ret5"]) <= preds(r, how, k90))
                wid.append(w)
        cov, cov90 = np.array(cov), np.array(cov90)
        # 年ごとの的中のぶれ
        print(m, how, f"68%幅の的中 {cov.mean():.3f}  90%幅 {cov90.mean():.3f}  平均の幅 ±{np.mean(wid):.2f}%")

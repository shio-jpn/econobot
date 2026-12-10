"""前向きの検証(毎年、その年より前だけで学習し、その年を当てる)。2008〜2026年"""
import pickle, os, sys, math
import numpy as np

D = os.path.dirname(os.path.abspath(__file__))
R = pickle.load(open(os.path.join(D, "rows.pkl"), "rb"))
FEATS_ALL = ["z5", "z20", "z1", "ma200", "ma50", "above", "volr", "vix", "vixc", "tnxc", "jpyc", "other1", "mend_last", "mon", "fri"]


def feat(r, names):
    x = dict(r)
    x["mend_last"] = 1.0 if r["mend"] <= 2 else 0.0
    x["mon"] = 1.0 if r["wd"] == 0 else 0.0
    x["fri"] = 1.0 if r["wd"] == 4 else 0.0
    x["vix"] = math.log(r["vix"])
    return [x[n] for n in names]


def softmax(z):
    z = z - z.max(1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(1, keepdims=True)


def fit_lr(X, y, lam=1.0, it=400):
    n, k = X.shape
    W = np.zeros((k + 1, 3))
    Xb = np.c_[np.ones(n), X]
    Y = np.eye(3)[y]
    lr = 0.5
    for _ in range(it):
        P = softmax(Xb @ W)
        G = Xb.T @ (P - Y) / n
        G[1:] += lam * W[1:] / n
        W -= lr * G
    return W


def prior_table(tr, te):
    def key(r):
        zk = 0 if r["z5"] < -1 else 2 if r["z5"] > 1 else 1
        return (zk, r["above"])
    cnt = {}
    for r in tr:
        cnt.setdefault(key(r), np.ones(3))
        cnt[key(r)][r["y"]] += 1
    out = []
    for r in te:
        c = cnt.get(key(r), np.ones(3))
        out.append(c / c.sum())
    return np.array(out)


def run(m, names, lam=1.0, years=range(2008, 2027), gap=7):
    rows = R[m]
    res = {"up": [], "prior": [], "lr": [], "y": [], "P": [], "Pp": [], "date": []}
    for Y in years:
        import datetime as dt
        start = dt.date(Y, 1, 1)
        tr = [r for r in rows if (start - r["date"]).days > gap]
        te = [r for r in rows if r["date"].year == Y]
        if not te:
            continue
        Xtr = np.array([feat(r, names) for r in tr])
        mu, sd = Xtr.mean(0), Xtr.std(0) + 1e-9
        W = fit_lr((Xtr - mu) / sd, np.array([r["y"] for r in tr]), lam)
        Xte = (np.array([feat(r, names) for r in te]) - mu) / sd
        P = softmax(np.c_[np.ones(len(te)), Xte] @ W)
        Pp = prior_table(tr, te)
        y = np.array([r["y"] for r in te])
        res["y"] += list(y); res["P"] += list(P); res["Pp"] += list(Pp); res["date"] += [r["date"] for r in te]
    y = np.array(res["y"]); P = np.array(res["P"]); Pp = np.array(res["Pp"])
    ll = lambda Q: -np.mean(np.log(Q[np.arange(len(y)), y]))
    base = np.bincount(y, minlength=3) / len(y)
    return dict(n=len(y), up=(y == 0).mean(), prior=(Pp.argmax(1) == y).mean(), lr=(P.argmax(1) == y).mean(),
                ll_prior=ll(Pp), ll_lr=ll(P), pred_dist=np.bincount(P.argmax(1), minlength=3) / len(y), P=P, y=y, date=res["date"])


if __name__ == "__main__":
    for m in ("us", "jp"):
        for names in (["z5", "above"], ["z5", "z20", "ma200", "above", "volr", "vix", "vixc"],
                      FEATS_ALL):
            o = run(m, names)
            print(m, len(names), f"n={o['n']} up={o['up']:.3f} prior={o['prior']:.3f} lr={o['lr']:.3f} "
                  f"ll_prior={o['ll_prior']:.4f} ll_lr={o['ll_lr']:.4f} dist={np.round(o['pred_dist'], 2)}")

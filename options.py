"""オプションの分析(2026-12-02 Shio「プットとコールは詳しく分析および知識として持っておくほうが生かされそう。全てにおいてできるように」)

上昇・下落の分析の材料として、オプションの建玉と価格から次を計算する。AIは使わない。
  - 予想変動幅: 一番近い満期(と決算をまたぐ満期)の、今の株価に近い行使価格のコール+プットの値段 ÷ 株価
  - プットウォール・コールウォール: 建玉がいちばん多い行使価格(下値・上値の目安)
  - プット・コールの建玉の比、最大の痛み(マックスペイン: 満期にオプションの買い手の受け取りが最も少ない価格)
  - ガンマの偏り: ディーラーがコールを売りプットを買っている(一般の投資家の逆)と仮定した推計。プラスは値動きを抑えやすく、
    マイナスは増幅しやすい。境目の価格(ガンマの切り替わり)も出す
  - 決算の反応: 過去の決算の翌日の動きと、同じ日の関連ETF・指数の動き(波及)。決算日は四半期末の15〜55日後の
    いちばん大きく動いた日とみなす(過去の決算日の一覧が無料では取れないため。推定であることを画面に書く)

データ
  - 米国: Nasdaqのサイトが画面に使うオプション一覧の窓口(api.nasdaq.com)。公開のAPIではなく、自動の取得の可否は
    利用規約上はっきりしない(Shioが承知のうえで採用、2026-12-02)。取れない日は何もせずに飛ばす
    2026-12-17からNasdaqが時間切れで返事をしないため、その日はOCC(オプションの清算機関)の公開の建玉に切り替える。
    建玉だけで値段は無いので、予想変動幅はVIX・VXN・金のVIXがあるETFだけ、ガンマの推計は過去20日の値動きでも出す
  - 日本: 大阪取引所の日報(日経225オプションの行使価格ごとの建玉と清算価格。PDF、翌朝9時ごろに公開)
"""
import io
import json
import math
import re
import subprocess
import tempfile
import time
import urllib.request
import zipfile
from datetime import date, datetime, timedelta

NASDAQ_HDR = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
              "Accept": "application/json, text/plain, */*", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/",
              # 2026-12-17から返事が止まる(読み取りの時間切れ)。言語と圧縮の欄が無い問い合わせは止められることがある
              "Accept-Language": "en-US,en;q=0.9", "Accept-Encoding": "gzip"}
NASDAQ_URL = ("https://api.nasdaq.com/api/quote/{sym}/option-chain?assetclass={ac}&limit=2000&fromdate={d0}&todate={d1}"
              "&excode=oprac&callput=callput&money=all&type=all")
JPX = "https://www.jpx.co.jp"
JPX_DAILY_LIST = JPX + "/automation/markets/statistics-derivatives/daily/json/daily_report_{ym}.json"
UA = "Mozilla/5.0 (compatible; econobot/1.0)"
HORIZON_DAYS = 60       # 何日先の満期まで取るか
WALL_RANGE = 0.15       # ウォールを探す範囲(今の値の±15%)。遠い行使価格の古い建玉を拾わない


def _num(x):
    """'1,234' '5.20' '--' None → 数値か None"""
    if x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x)
    s = str(x).replace(",", "").replace("$", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def _get(url, hdr, timeout=25):
    req = urllib.request.Request(url, headers=hdr)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        b = r.read()
        if r.headers.get("Content-Encoding") == "gzip" or b[:2] == b"\x1f\x8b":
            import gzip
            b = gzip.decompress(b)
        return b


# ---------- 米国: Nasdaq のオプション一覧 ----------
_OCC_RE = re.compile(r"(\d{6})([cp])(\d{8})", re.I)


def parse_nasdaq(js):
    """Nasdaqの返事 → (今の値, [{exp, strike, type, oi, vol, bid, ask, last}])。形が違えば ValueError"""
    data = (js or {}).get("data") or {}
    rows = ((data.get("table") or {}).get("rows")) or []
    m = re.search(r"\$\s*([\d,]+\.?\d*)", str(data.get("lastTrade") or ""))
    spot = _num(m.group(1)) if m else None
    out, group = [], None
    for r in rows:
        if not isinstance(r, dict):
            continue
        if r.get("expirygroup"):
            try:
                group = datetime.strptime(r["expirygroup"].strip(), "%B %d, %Y").date()
            except ValueError:
                group = None
        k = _num(r.get("strike"))
        if k is None:
            continue
        exp = group
        mm = _OCC_RE.search(str(r.get("drillDownURL") or ""))
        if mm:
            exp = datetime.strptime(mm.group(1), "%y%m%d").date()
        if exp is None:
            continue
        for side, t in (("c", "call"), ("p", "put")):
            g = lambda f: _num(r.get(f"{side}_{f}"))   # noqa: E731
            oi = g("Openinterest")
            if oi is None:
                oi = g("OpenInterest")
            out.append({"exp": exp.isoformat(), "strike": k, "type": t, "oi": oi or 0, "vol": g("Volume") or 0,
                        "bid": g("Bid"), "ask": g("Ask"), "last": g("Last")})
    if not out:
        raise ValueError("オプションの行が無い")
    return spot, out


def fetch_nasdaq(sym, today, etf=False, get=None):
    get = get or (lambda u: json.loads(_get(u, NASDAQ_HDR, timeout=15).decode("utf-8")))
    url = NASDAQ_URL.format(sym=sym.replace("-", ".").lower(), ac="etf" if etf else "stocks", d0=today.isoformat(),
                            d1=(today + timedelta(days=HORIZON_DAYS)).isoformat())
    return parse_nasdaq(get(url))   # 1回だけ(取り直さない。遅い日に全体の時間を延ばさない)


# ---------- 米国: OCC(オプションの清算機関)の建玉 ----------
# 2026-12-17からNasdaqの窓口が時間切れで返事をしない。OCCの公式の「Series Search」は登録なしで、行使価格ごとの
# コール・プットの建玉を返す(前の取引日の終わりの値。OCCは一括取得の手順を公開している)。値段と出来高は無いので、
# 予想変動幅は対応するボラティリティ指数(VIX・VXN・RVX・GVZ)、ガンマの推計はそれか過去20日の値動きの大きさで代える
OCC_URL = "https://marketdata.theocc.com/series-search?symbolType=U&symbol={sym}"
OCC_HDR = {"User-Agent": "econobot (github.com/shio-jpn/econobot)", "Accept": "text/plain, */*"}


def parse_occ(txt, sym):
    """OCCの Series Search の文字の表 → [{exp, strike, type, oi, vol, bid, ask, last}]。調整後の銘柄(2SPYなど)は除く"""
    out = []
    for line in str(txt or "").splitlines():
        parts = line.split("\t")
        if parts[0].strip() != sym:
            continue
        f = [x.strip() for x in parts[1:] if x.strip()]
        if len(f) < 8:
            continue
        try:
            exp = date(int(f[0]), int(f[1]), int(f[2])).isoformat()
            k = int(f[3]) + int(f[4]) / 1000
            call, put = int(f[-3]), int(f[-2])
        except ValueError:
            continue
        for t, oi in (("call", call), ("put", put)):
            out.append({"exp": exp, "strike": k, "type": t, "oi": oi, "vol": 0, "bid": None, "ask": None, "last": None})
    if not out:
        raise ValueError("OCCの建玉の行が無い")
    return out


def fetch_occ(sym, get=None):
    get = get or (lambda u: _get(u, OCC_HDR, timeout=30).decode("utf-8", "replace"))
    occ = sym.replace("-", "")   # BRK-B → BRKB
    return parse_occ(get(OCC_URL.format(sym=occ)), occ)


# ---------- 計算 ----------
def _mid(o):
    b, a, l_ = o.get("bid"), o.get("ask"), o.get("last")
    if b and a and a >= b > 0:
        return (a + b) / 2
    return l_ if l_ and l_ > 0 else None


def _ncdf_pdf(x):
    return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)


def _gamma(s, k, t, iv):
    if s <= 0 or k <= 0 or t <= 0 or iv <= 0:
        return 0.0
    d1 = (math.log(s / k) + 0.5 * iv * iv * t) / (iv * math.sqrt(t))
    return _ncdf_pdf(d1) / (s * iv * math.sqrt(t))


def straddle(opts, spot):
    """今の値に近い行使価格のコール+プットの値段(中値)。(行使価格, 値段)"""
    ks = sorted({o["strike"] for o in opts})
    if not ks or not spot:
        return None, None
    for k in sorted(ks, key=lambda k: abs(k - spot))[:3]:
        c = next((o for o in opts if o["strike"] == k and o["type"] == "call"), None)
        p = next((o for o in opts if o["strike"] == k and o["type"] == "put"), None)
        mc, mp = _mid(c or {}), _mid(p or {})
        if mc and mp:
            return k, mc + mp
    return None, None


def max_pain(opts):
    ks = sorted({o["strike"] for o in opts})
    if not ks:
        return None
    best, bv = None, None
    for x in ks:
        pay = sum(o["oi"] * (max(0, x - o["strike"]) if o["type"] == "call" else max(0, o["strike"] - x)) for o in opts)
        if bv is None or pay < bv:
            best, bv = x, pay
    return best


def walls(opts, spot):
    """プットウォールは今の値の少し上まで(下値の目安)、コールウォールは少し下から(上値の目安)で、建玉がいちばん多い行使価格。
    上位3つも残す(1つの行使価格だけで決めつけない)"""
    out = {}
    for t, key, ok in (("put", "put_wall", lambda k: spot * (1 - WALL_RANGE) <= k <= spot * 1.02),
                       ("call", "call_wall", lambda k: spot * 0.98 <= k <= spot * (1 + WALL_RANGE))):
        by = {}
        for o in opts:
            if o["type"] == t and ok(o["strike"]):
                by[o["strike"]] = by.get(o["strike"], 0) + o["oi"]
        top = sorted([(k, v) for k, v in by.items() if v > 0], key=lambda x: -x[1])[:3]
        if top:
            out[key], out[key + "_oi"] = top[0][0], int(top[0][1])
            out[key + "_top"] = [[k, int(v)] for k, v in top]
    return out


def gamma_profile(opts, spot, today, iv_by_exp):
    """ディーラーのガンマ(推計)。コールは+、プットは−として、1%動いた時の株数の変化を金額で(百万ドル・百万円)。
    今の値と、±10%の格子で符号が変わる所(ガンマの切り替わり)"""
    def gex(s):
        tot = 0.0
        for o in opts:
            t = max((date.fromisoformat(o["exp"]) - today).days, 0.5) / 365
            iv = iv_by_exp.get(o["exp"])
            if not iv or not o["oi"]:
                continue
            g = _gamma(s, o["strike"], t, iv) * o["oi"] * 100 * s * s * 0.01
            tot += g if o["type"] == "call" else -g
        return tot
    now = gex(spot)
    vals = [(x, gex(x)) for x in (spot * (0.9 + 0.005 * i) for i in range(41))]
    flips = [x0 + (x1 - x0) * abs(v0) / (abs(v0) + abs(v1)) for (x0, v0), (x1, v1) in zip(vals, vals[1:]) if v0 * v1 < 0]
    flip = min(flips, key=lambda x: abs(x - spot)) if flips else None   # 今の値にいちばん近い切り替わり
    return now, flip


def analyze(opts, spot, today, earn_date=None, iv_hint=None, iv_src=None):
    """オプション一覧 → 要約。earn_date(決算日)があれば、決算をまたぐ一番近い満期の予想変動幅も。
    値段が無い(OCCの建玉だけの)時は iv_hint(年率、0.2 = 20%)でガンマを推計し、iv_src(「VIX」など、
    市場が織り込む変動率)がある時だけ予想変動幅も出す"""
    if not opts or not spot:
        return None
    exps = sorted({o["exp"] for o in opts if o["exp"] > today.isoformat()})
    if not exps:
        return None
    by = {e: [o for o in opts if o["exp"] == e] for e in exps}
    iv_by_exp, moves = {}, []
    for e in exps:
        k, st = straddle(by[e], spot)
        days = (date.fromisoformat(e) - today).days
        if st and days > 0:
            iv_by_exp[e] = st / (0.8 * spot * math.sqrt(days / 365))   # 中心の値段 ≒ 0.8 × σ × 株価 × √期間
            moves.append({"exp": e, "days": days, "move": round(st / spot * 100, 2), "iv": round(iv_by_exp[e] * 100, 1)})
    if not iv_by_exp and iv_hint:
        for e in exps:
            days = (date.fromisoformat(e) - today).days
            iv_by_exp[e] = iv_hint
            if iv_src and days > 0:
                moves.append({"exp": e, "days": days, "move": round(0.8 * iv_hint * math.sqrt(days / 365) * 100, 2),
                              "iv": round(iv_hint * 100, 1), "src": iv_src})
    near = moves[0] if moves else None
    oi_all = [o for o in opts if o["exp"] in by]
    # 建玉がいちばん多い満期(多くは月の第3金曜)でウォールとマックスペインを見る
    main = max(exps, key=lambda e: sum(o["oi"] for o in by[e]))
    w = walls(by[main], spot)
    put_oi = sum(o["oi"] for o in oi_all if o["type"] == "put")
    call_oi = sum(o["oi"] for o in oi_all if o["type"] == "call")
    out = {"spot": round(spot, 2), "near": near, "moves": moves[:4], "main_exp": main, **w,
           "max_pain": max_pain(by[main]), "pc_oi": round(put_oi / call_oi, 2) if call_oi else None,
           "put_oi": int(put_oi), "call_oi": int(call_oi),
           "pc_vol": (lambda pv, cv: round(pv / cv, 2) if cv else None)(
               sum(o["vol"] for o in oi_all if o["type"] == "put"), sum(o["vol"] for o in oi_all if o["type"] == "call"))}
    if iv_by_exp:
        g, flip = gamma_profile([o for o in oi_all if o["exp"] in iv_by_exp], spot, today, iv_by_exp)
        out["gex"] = round(g / 1e6, 1)
        out["gamma_flip"] = round(flip, 2) if flip else None
    if earn_date:
        e2 = next((m for m in moves if m["exp"] >= earn_date), None)
        if e2:
            out["earn_move"] = {**e2, "earn_date": earn_date}
    return out


def words(o, unit="ドル"):
    """要約を短い日本語に(AIと画面の説明用)"""
    if not o:
        return ""
    L = []
    if o.get("near"):
        src = f"、{o['near']['src']}から" if o["near"].get("src") else ""
        L.append(f"{o['near']['exp'][5:]}満期までに±{o['near']['move']}%の値動きを織り込む(IV {o['near']['iv']}%{src})")
    if o.get("earn_move"):
        L.append(f"決算({o['earn_move']['earn_date'][5:]})をまたぐ満期までに±{o['earn_move']['move']}%")
    if o.get("put_wall"):
        L.append(f"プットウォール {o['put_wall']:g}{unit}(下値の目安)")
    if o.get("call_wall"):
        L.append(f"コールウォール {o['call_wall']:g}{unit}(上値の目安)")
    if o.get("pc_oi") is not None:
        L.append(f"プット÷コールの建玉 {o['pc_oi']}")
    if o.get("gex") is not None:
        L.append("ディーラーのガンマ(推計)は" + ("プラス(値動きを抑えやすい)" if o["gex"] > 0 else "マイナス(値動きを増幅しやすい)")
                 + (f"、切り替わり {o['gamma_flip']:g}{unit}" if o.get("gamma_flip") else ""))
    return "、".join(L)


def reading(o, eh=None, unit="ドル"):
    """オプションと決算の反応から読めることを、根拠の数字つきの文で(規則で組み立てる。AIは使わない)。
    向きは断定しない: 予想変動幅は動きの大きさ、ウォールは目安、ガンマは推計"""
    L = []
    o = o or {}
    s = o.get("spot")
    pct = lambda x: (x / s - 1) * 100 if s and x else None   # noqa: E731
    n = o.get("near")
    if n:
        L.append(f"オプションは{n['exp'][5:].replace('-', '/')}満期({n['days']}日後)までに±{n['move']}%の値動きを見込んでいます"
                 f"(今の値{s:g}{unit}なら{s * (1 - n['move'] / 100):,.2f}〜{s * (1 + n['move'] / 100):,.2f}{unit}が目安の範囲)。")
    pw, cw = o.get("put_wall"), o.get("call_wall")
    if pw and cw:
        L.append(f"建玉がいちばん多いのは、下がプット{pw:g}{unit}(今の値から{pct(pw):+.1f}%)、上がコール{cw:g}{unit}({pct(cw):+.1f}%)。"
                 + ("今の値はこの間にあり、満期まではこの範囲で動きやすいと見る目安になります。" if pw <= s <= cw else
                    "今の値はこの範囲の外にあり、建玉の支えは弱くなっています。"))
    g = o.get("gex")
    if g is not None:
        fl = o.get("gamma_flip")
        if g > 0:
            L.append("ディーラーのガンマ(推計)はプラスで、ヘッジの売り買いが値動きを抑える側に働きやすい状態です"
                     + (f"。{fl:g}{unit}を下回るとマイナスに変わり、値動きが荒くなりやすくなります" if fl and fl < s else "") + "。")
        else:
            L.append("ディーラーのガンマ(推計)はマイナスで、ヘッジの売り買いが値動きを増幅しやすい状態です"
                     + (f"。{fl:g}{unit}を上回るとプラスに戻り、落ち着きやすくなります" if fl and fl > s else "")
                     + (f"。プットウォール{pw:g}{unit}を割り込むと、下げが加速しやすい点に注意します" if pw else "") + "。")
    pc = o.get("pc_oi")
    if pc is not None:
        L.append(f"プット÷コールの建玉は{pc}" + ("で、下げへの備え(保険を含む)が多い状態。悲観が行き過ぎると、反発の材料になることもあります。" if pc >= 1.5 else
                                               "で、上昇に賭ける建玉が多い状態。期待が高い分、失望には弱くなります。" if pc <= 0.6 else
                                               "で、どちらかに大きく偏ってはいません。"))
    em = o.get("earn_move")
    if em and eh and eh.get("avg_abs"):
        r = em["move"] / eh["avg_abs"]
        L.append(f"決算({em['earn_date'][5:].replace('-', '/')})をまたぐ満期までに±{em['move']}%を見込み、過去{eh['n']}回の決算の平均±{eh['avg_abs']}%の{r:.1f}倍です。"
                 + ("市場はいつもより大きな動きを身構えています。結果が見込みどおりなら、決算の後にオプションの値段が下がりやすい(IVクラッシュ)。" if r > 1.2 else
                    "市場はいつもより小さな動きしか見込んでおらず、結果が予想と違えば見込みを超えて動きやすい状態です。" if r < 0.8 else
                    "いつもと同じくらいの動きを見込んでいます。"))
    if eh and eh.get("avg_abs") and not em:
        L.append(f"過去{eh['n']}回の決算の翌日は平均±{eh['avg_abs']}%(最大±{eh['max_abs']}%、上げた回{eh.get('up', '—')}/{eh['n']})動いています。")
    if eh and eh.get("peer") and (eh.get("peers") or {}).get(eh["peer"]):
        p = eh["peers"][eh["peer"]]
        strong = p["n"] and p["same_dir"] / p["n"] >= 0.75
        L.append(f"過去の決算の日、{eh['peer']}は平均±{p['avg_abs']}%動き、{p['n']}回中{p['same_dir']}回が同じ向きでした。"
                 + ("この銘柄の決算は業種全体の材料として扱われやすく、関連ETFや同業の銘柄にも響きやすいと読めます。" if strong else
                    "業種全体への波及はそれほど強くありません。"))
    return L


# ---------- 決算の反応(過去) ----------
def earn_reactions(rows, qdates, peers, n=8, next_earn=None):
    """rows: [[日付, 始, 高, 安, 終, 出来高]]。qdates: 四半期末の日付。peers: {名前: [[日付, 終値]]}(関連ETF・指数)。
    決算の日は、四半期末の15〜55日後でいちばん大きく動いた日とみなす(推定)"""
    closes = [(r[0], r[4]) for r in rows if r[4]]
    if len(closes) < 60:
        return None
    idx = {d: i for i, (d, _) in enumerate(closes)}
    pmap = {k: dict(v) for k, v in (peers or {}).items()}
    daily = sorted(abs(closes[i][1] / closes[i - 1][1] - 1) for i in range(1, len(closes)) if closes[i - 1][1])
    med = daily[len(daily) // 2] if daily else 0
    last_day = closes[-1][0]
    out = []
    for q in sorted(set(qdates))[-n - 1:]:
        q0 = date.fromisoformat(q[:10])
        lo, hi = (q0 + timedelta(days=15)).isoformat(), (q0 + timedelta(days=55)).isoformat()
        cand = [i for d, i in idx.items() if lo <= d <= hi and i > 0]
        if not cand:
            continue
        if next_earn and lo <= next_earn <= hi and next_earn >= last_day:
            continue   # この四半期の決算はまだ(次の決算日が窓の中にある)
        i = max(cand, key=lambda i: abs(closes[i][1] / closes[i - 1][1] - 1))
        d, prev = closes[i][0], closes[i - 1][0]
        chg = (closes[i][1] / closes[i - 1][1] - 1) * 100
        if hi > last_day and abs(chg) < 3 * med * 100:
            continue   # 窓が終わっていない四半期で、ふだんの3倍に満たない動きは決算の反応とみなさない
        item = {"date": d, "chg": round(chg, 2)}
        for k, pm in pmap.items():
            if d in pm and prev in pm and pm[prev]:
                item[k] = round((pm[d] / pm[prev] - 1) * 100, 2)
        out.append(item)
    out = out[-n:]
    if len(out) < 3:
        return None
    absm = [abs(x["chg"]) for x in out]
    res = {"items": out, "avg_abs": round(sum(absm) / len(absm), 2), "max_abs": round(max(absm), 2),
           "up": sum(1 for x in out if x["chg"] > 0), "n": len(out)}
    for k in pmap:
        xs = [x for x in out if k in x]
        if len(xs) >= 3:
            res.setdefault("peers", {})[k] = {
                "avg_abs": round(sum(abs(x[k]) for x in xs) / len(xs), 2),
                "same_dir": sum(1 for x in xs if x[k] * x["chg"] > 0), "n": len(xs)}
    return res


# ---------- 日本: 日経225オプション(大阪取引所の日報) ----------
_JP_LINE = re.compile(r"^\s*(\d{6})\s+(\d\d\.\d\d)\s+([\d,]+)\s+(\d{9})\s+(.*)$")


def parse_jpx_text(txt):
    """日報(pdftotext -layout の文字)→ [{exp(限月), last(最終日), strike, type, oi, settle}]。同じ銘柄は最初の行(立会市場)だけ"""
    out, seen = [], set()
    for line in txt.splitlines():
        m = _JP_LINE.match(line)
        if not m:
            continue
        ym, md, k, code, rest = m.groups()
        if code in seen:
            continue
        tok = rest.split()
        if len(tok) < 8:
            continue   # 建玉の欄が無い表(立会外など)
        oi, settle = _num(tok[-1]), _num(tok[-3])
        if oi is None or settle is None:
            continue
        t = "put" if code[1] in "38" else "call" if code[1] in "49" else None
        if not t:
            continue
        seen.add(code)
        y = int(ym[:4]) + (1 if int(md[:2]) < int(ym[4:]) else 0)
        out.append({"exp": f"{y}-{md[:2]}-{md[3:]}", "month": ym, "strike": _num(k), "type": t, "oi": oi,
                    "vol": _num(tok[-5]) or 0, "bid": None, "ask": None, "last": settle})
    return out


def fetch_jpx_nikkei(today, get=None, pdftotext="pdftotext"):
    """直近の日報から日経225オプションの一覧。(取引日, 一覧)。取れなければ例外"""
    get = get or (lambda u: _get(u, {"User-Agent": UA}, timeout=60))
    lst = []
    for ym in (today.strftime("%Y%m"), (today.replace(day=1) - timedelta(days=1)).strftime("%Y%m")):
        try:
            lst += json.loads(get(JPX_DAILY_LIST.format(ym=ym)).decode("utf-8")).get("TableDatas") or []
        except Exception:
            continue
    lst = sorted([x for x in lst if x.get("OseAll") and x.get("OseAll") != "-"], key=lambda x: x["TradeDate"], reverse=True)
    if not lst:
        raise ValueError("日報の一覧が無い")
    td = lst[0]["TradeDate"]
    z = zipfile.ZipFile(io.BytesIO(get(JPX + lst[0]["OseAll"])))
    name = next(n for n in z.namelist() if n.startswith("siop_dyr_") and n.endswith(".pdf"))
    with tempfile.TemporaryDirectory() as d:
        p = f"{d}/a.pdf"
        with open(p, "wb") as f:
            f.write(z.read(name))
        txt = subprocess.run([pdftotext, "-layout", p, "-"], capture_output=True, timeout=120, check=True).stdout.decode("utf-8", "ignore")
    opts = parse_jpx_text(txt)
    if not opts:
        raise ValueError("日経225オプションの行が読めない")
    return f"{td[:4]}-{td[4:6]}-{td[6:]}", opts


def nikkei_block(today, spot, get=None, pdftotext="pdftotext"):
    """日経225オプションの要約(ウォール・マックスペイン・建玉の比・予想変動幅)。取れなければ {}"""
    try:
        td, opts = fetch_jpx_nikkei(today, get=get, pdftotext=pdftotext)
    except Exception as e:
        print(f"    [需給 日経225オプション] 取得失敗 {type(e).__name__}: {str(e)[:80]}")
        return {}
    base = date.fromisoformat(td)
    opts = [o for o in opts if o["exp"] > td and (date.fromisoformat(o["exp"]) - base).days <= HORIZON_DAYS]
    a = analyze(opts, spot, base)
    if not a:
        return {}
    a["date"] = td
    a.pop("gex", None)   # 清算価格からの推計は粗いので、ガンマは出さない
    a.pop("gamma_flip", None)
    return a

"""いまの相場(2026-12-22 Shio「なぜ夜間取引で大幅に半導体が下落しているのか」「こういう質問した時に的確かつ正確に取得および分析できるように」)

質問された時点の値動きを、正しい基準でそろえて測り、どこに偏った動きか・いつ動いたか・報道が何を理由に挙げているかを突き合わせる。AIは使わない。
12/22 に手作業で答えた時の誤りを、仕組みで防ぐ:
- 米国の個別株は、日本時間10時に時間外の値が止まる。そこで止まった値(-1%前後)を「いま」として答えたが、実際は-3〜-4%だった
  → 日本時間16時から取引が始まるフランクフルト上場の同じ株を、ユーロの為替で直して使う。引けの時刻の値とのずれも測って示す
- 韓国株の騰落を、前日の時間外の最後の値と比べていた(-3.5%)。公式の前日終値と比べると -5.2%
  → 基準は必ず取引所の前日終値(previousClose)。米国の時間外だけは通常取引の終値(regularMarketPrice)
- 値の時刻を書かずに混ぜていた → すべての値に時刻を付け、古い値は「いま」に数えない

使い方: python3 market_now.py [質問や話題] [--sym 7203.T,XOM] [--json 出力先] [--no-news]
"""
import json
import re
import statistics
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

JST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; EconoBot/1.0)"
FX = "EURUSD=X"
REF_MIN = 75      # フランクフルトの基準の値は、米国の引けの前この分数以内のものを使う(無ければ米国の終値と直接比べ、目安と書く)
GAP_MAX = 1.0     # 引けの時刻のずれがこれより大きい時は、フランクフルトの基準の値が古いとみて使わない(%)
STALE_MIN = 90    # これより古い値は「いま」に数えない
NOTABLE = 1.0     # 組の中央値がこれ以上動いたら、理由を探す(%)

# (id, 名前, 国, [(記号, 名前, フランクフルトの記号)])
GROUPS = [
    ("us_chip", "米国の半導体(設計・メモリー)", "us", [("NVDA", "エヌビディア", "NVD.F"), ("AMD", "AMD", "AMD.F"), ("AVGO", "ブロードコム", "1YD.F"),
                                         ("MU", "マイクロン", "MTE.F"), ("INTC", "インテル", "INL.F"), ("QCOM", "クアルコム", "QCI.F"), ("MRVL", "マーベル", "9MW.F")]),
    ("us_equip", "半導体の製造装置", "us", [("AMAT", "アプライド マテリアルズ", "AP2.F"), ("LRCX", "ラムリサーチ", "LAR0.F"), ("KLAC", "KLA", "KLA.F"), ("ASML", "ASML", "ASME.F")]),
    ("us_big", "半導体以外の大型ハイテク", "us", [("AAPL", "アップル", "APC.F"), ("MSFT", "マイクロソフト", "MSF.F"), ("GOOGL", "アルファベット", "ABEA.F"),
                                       ("AMZN", "アマゾン", "AMZ.F"), ("META", "メタ", "FB2A.F")]),
    ("jp_chip", "日本の半導体", "jp", [("8035.T", "東京エレクトロン", None), ("6857.T", "アドバンテスト", None), ("6146.T", "ディスコ", None), ("6920.T", "レーザーテック", None),
                                ("7735.T", "SCREEN", None), ("285A.T", "キオクシア", None)]),
    ("jp_big", "日本の大型株(半導体以外)", "jp", [("7203.T", "トヨタ", None), ("8306.T", "三菱UFJ", None), ("6758.T", "ソニーG", None), ("8058.T", "三菱商事", None),
                                        ("7011.T", "三菱重工", None), ("9983.T", "ファーストリテイリング", None)]),
    ("asia_chip", "韓国・台湾・中国の半導体", "asia", [("000660.KS", "SKハイニックス", None), ("005930.KS", "サムスン電子", None), ("2330.TW", "TSMC(台湾)", None), ("0981.HK", "SMIC", None)]),
]
INDEXES = [("NQ=F", "ナスダック先物"), ("ES=F", "S&P 500先物"), ("NIY=F", "日経平均先物"), ("^GSPC", "S&P 500"), ("^IXIC", "ナスダック総合"), ("^SOX", "半導体株指数(SOX)"),
           ("^N225", "日経平均"), ("^KS11", "韓国総合"), ("^TWII", "台湾加権"), ("^HSI", "香港ハンセン"),
           ("^TNX", "米10年債利回り"), ("JPY=X", "ドル円"), ("CL=F", "原油(WTI)"), ("^VIX", "恐怖指数(VIX)")]
CHIP = ("us_chip", "us_equip", "jp_chip", "asia_chip")
# 話題: (id, 質問の照合, 見る組, 報道の題名の照合, 検索[(言語, 語)])
TOPICS = [
    ("chip", r"半導体|チップ|エヌビディア|NVIDIA|エレクトロン|アドバンテスト|chip|semicon", CHIP,
     r"chip|semiconductor|nvidia|micron|\bASML\b|TSMC|SK hynix|半導体|エヌビディア|エレクトロン|アドテスト|アドバンテスト|キオクシア",
     [("en", '(chip OR semiconductor OR Nvidia) (stocks OR shares) (fall OR slide OR drop OR slump OR rise OR jump OR rally)'), ("ja", "半導体株 (下落 OR 安い OR 急落 OR 上昇 OR 高い OR 急伸)"),
      ("en", '(chip OR semiconductor) (export OR tariff OR bill OR curbs OR China)'), ("ja", "半導体 (輸出規制 OR 関税 OR 法案 OR 中国)")]),
    ("rates", r"金利|国債|利回り|FRB|日銀|利上げ|利下げ", (), r"yields?|treasur|\bfed\b|金利|利回り|国債|日銀|FRB",
     [("en", '("Treasury yields" OR Fed OR "bond market")'), ("ja", "(長期金利 OR 国債 OR 日銀 OR FRB)")]),
    ("fx", r"為替|円安|円高|ドル円", (), r"\byen\b|dollar|円安|円高|円相場", [("en", "(yen OR dollar) (rises OR falls OR weakens OR strengthens)"), ("ja", "円相場 (円安 OR 円高)")]),
    ("oil", r"原油|エネルギー|ガソリン", (), r"\boil\b|crude|brent|opec|原油", [("en", "(oil OR crude OR OPEC) prices"), ("ja", "原油 (上昇 OR 下落)")]),
    ("jp", r"日経|日本株|東証|TOPIX", ("jp_chip", "jp_big"), r"nikkei|japan.{0,12}(?:stocks|shares)|日経平均|東証|日本株",
     [("ja", "日経平均 (反落 OR 続落 OR 反発 OR 続伸 OR 急落 OR 急伸)"), ("en", "(Nikkei OR Japan) (stocks OR shares)")]),
    ("us", r"米国|米株|ナスダック|S&P|ダウ|ハイテク|先物|夜間", ("us_chip", "us_equip", "us_big"), r"wall st|nasdaq|s&p|\bdow\b|futures|\bstocks\b|米国株|米株|ナスダック|ダウ",
     [("en", '("stock futures" OR "Wall Street" OR Nasdaq) (fall OR slip OR rise OR gain OR drop)'), ("ja", "(米国株 OR 米株先物 OR ナスダック) (下落 OR 安い OR 上昇 OR 続伸 OR 反落)")]),
]
TOPIC_NAME = {"chip": "半導体", "rates": "金利", "fx": "円相場", "oil": "原油", "jp": "日本株", "us": "米国株"}
LEAD = {"rates": "^TNX", "fx": "JPY=X", "oil": "CL=F", "jp": "^N225", "us": "NQ=F"}   # 話題の向きを見る記号
ALWAYS = ("chip", "us", "jp", "rates")   # 質問が無い定時の実行でも、報道を探しておく話題
_DOWN = re.compile(r"\b(?:fall|falls|fell|slid|slides?|drops?|dropped|slumps?|sinks?|tumbles?|plunges?|loses?|losses|lower|selloff|sell-off|dips?|retreats?|down|hit)\b|下落|反落|続落|急落|安い|売り(?!上)|(?<![利値])下げ|重し|逆風", re.I)
_UP = re.compile(r"\b(?:rise|rises|rose|gains?|jumps?|rally|rallies|surges?|soars?|higher|climbs?|rebounds?|up)\b|上昇|反発|続伸|急伸|急騰|高い|買い|(?<![利値り])上げ", re.I)


# ---------- 値 ----------
def fetch_chart(sym):
    err = None
    for host, wait in (("query1", 0), ("query2", 1), ("query1", 4), ("query2", 8)):   # 429(短い間に取りすぎ)は少し待ってやり直す
        time.sleep(wait)
        try:
            url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=5d&interval=15m&includePrePost=true"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=15) as r:
                return json.loads(r.read().decode())["chart"]["result"][0]
        except Exception as e:
            err = e
    print(f"    [WARN] {sym} の値を取れない: {type(err).__name__}: {err}", file=sys.stderr)
    return None


def bars_of(j):
    q = ((j.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    return [(t, c) for t, c in zip(j.get("timestamp") or [], q) if isinstance(c, (int, float)) and c > 0]


def at(bars, t):
    """時刻 t までの最後の足 (時刻, 値)。無ければ None"""
    for x in reversed(bars or []):
        if x[0] <= t:
            return x
    return None


def pct(a, b):
    return round((a / b - 1) * 100, 2) if a and b else None


def session_quote(j):
    """取引所の前日終値と比べた、最後の通常取引の騰落。{"price","ret","t","open"}"""
    m = j.get("meta") or {}
    p, prev, t = m.get("regularMarketPrice"), m.get("previousClose"), m.get("regularMarketTime")
    if not (p and prev and t):
        return None
    reg = (m.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = reg.get("start") or 0, reg.get("end") or 0
    e = end   # 最後の通常取引の引けの時刻(指数の時刻は、引けの後の確定の時刻になっていることがある)
    while e > t:
        e -= 86400
    return {"price": p, "ret": pct(p, prev), "t": e if end and t - e < 2 * 3600 and not start <= t < end else t, "start": start, "end": end}


def us_quote(j, pj, fxj, now):
    """米国の個別株。通常取引の騰落(day)と、引けの後の動き(after)。
    after は、米国の時間外の値と、フランクフルトの同じ株(ユーロ→ドル)のうち、新しいほう"""
    s = session_quote(j)
    if not s:
        return None
    out = {"day": s["ret"], "day_t": s["t"], "close": s["price"], "open": s["start"] <= now < s["end"] and s["t"] >= s["start"]}
    if out["open"]:
        return out
    end = s["t"]
    own = [b for b in bars_of(j) if b[0] >= end - 60]
    best = None
    if own and own[-1][0] > end:
        best = {"ret": pct(own[-1][1], s["price"]), "t": own[-1][0], "via": "米国の時間外", "ok": True}
    pb, fb = bars_of(pj) if pj else [], bars_of(fxj) if fxj else []
    if pb and fb and pb[-1][0] > end and (not best or pb[-1][0] > best["t"] + 900):
        t, v = pb[-1]
        fx = at(fb, t)
        ref = at(pb, end)
        rfx = at(fb, ref[0]) if ref else None
        if fx:
            near = bool(ref and rfx and end - ref[0] <= REF_MIN * 60 and abs(pct(ref[1] * rfx[1], s["price"])) <= GAP_MAX)
            base = ref[1] * rfx[1] if near else s["price"]
            best = {"ret": pct(v * fx[1], base), "t": t, "via": "フランクフルト", "ok": near}
            if near:
                best["gap"] = pct(ref[1] * rfx[1], s["price"])   # 引けの時刻のずれ(小さいほど信頼できる)
    if best:
        out["after"] = best
    return out


def steepest(bars, since, span=3600):
    """since より後で、span 秒の中でいちばん大きく動いた区間 {"from","to","ret"} と、全体の動き"""
    bs = [b for b in bars if b[0] >= since]
    if len(bs) < 3:
        return None
    best = None
    for i, (t, v) in enumerate(bs):
        for t2, v2 in bs[i + 1:]:
            if t2 - t > span:
                break
            r = pct(v2, v)
            if best is None or abs(r) > abs(best["ret"]):
                best = {"from": t, "to": t2, "ret": r}
    return dict(best, total=pct(bs[-1][1], bs[0][1]))


def collect(now=None, get=fetch_chart, extra=()):
    """全部の値を並列に取り、組ごとにそろえる"""
    now = now or datetime.now(timezone.utc).timestamp()
    groups = [g for g in GROUPS]
    if extra:
        groups = groups + [("extra", "聞かれた銘柄", "", [(s, s, None) for s in extra])]
    syms = [FX] + [s for s, _ in INDEXES] + [x for g in groups for (s, _, p) in g[3] for x in (s, p) if x]
    syms = list(dict.fromkeys(syms))
    with ThreadPoolExecutor(5) as ex:
        J = dict(zip(syms, ex.map(get, syms)))
    out = {"now": now, "index": [], "groups": [], "missing": [s for s in syms if not J.get(s)]}
    for s, name in INDEXES:
        q = session_quote(J[s]) if J.get(s) else None
        if q:
            it = {"sym": s, "name": name, "ret": q["ret"], "price": q["price"], "t": q["t"]}
            if s == "^TNX":
                it["bp"] = round((q["price"] - J[s]["meta"]["previousClose"]) * 100, 1)
            out["index"].append(it)
    for gid, name, reg, xs in groups:
        items = []
        for s, n, p in xs:
            if not J.get(s):
                continue
            us = reg == "us" or (gid == "extra" and "." not in s and not re.search(r"[=^]", s))
            q = us_quote(J[s], J.get(p), J.get(FX), now) if us else session_quote(J[s])
            if not q:
                continue
            it = {"sym": s, "name": (J[s]["meta"].get("shortName") or s) if gid == "extra" else n}
            if us:
                a = q.get("after")
                it.update(day=q["day"], day_t=q["day_t"], open=q["open"])
                if a:
                    it["after"] = dict(a, fresh=now - a["t"] <= STALE_MIN * 60)
            else:
                it.update(day=q["ret"], day_t=q["t"], open=q["start"] <= now < q["end"] and q["t"] >= q["start"])
            items.append(it)
        fresh = [i["after"]["ret"] for i in items if (i.get("after") or {}).get("fresh")]
        g = {"id": gid, "name": name, "items": items}
        if items:
            last = max(jday(i["day_t"]) for i in items)
            g["day"] = round(statistics.median([i["day"] for i in items if jday(i["day_t"]) == last]), 2)
            g["day_t"] = max(i["day_t"] for i in items)
        if len(fresh) >= max(2, len(items) // 2):   # 値がそろわない時は「いま」の中央値を出さない
            g["after"] = round(statistics.median(fresh), 2)
        out["groups"].append(g)
    nq = J.get("NQ=F")
    sp = next((i for i in out["index"] if i["sym"] == "^GSPC"), None)
    if nq and sp:
        out["us_close"] = sp["t"]
        gspc = session_quote(J["^GSPC"])
        live = gspc["start"] <= now < gspc["end"]
        out["us_open"] = live
        out["timing"] = steepest(bars_of(nq), gspc["start"] if live else sp["t"])
    return out


def jday(t):
    return datetime.fromtimestamp(t, JST).strftime("%Y-%m-%d")


def hm(t):
    d = datetime.fromtimestamp(t, JST)
    return f"{d.month}/{d.day} {d:%H:%M}"


# ---------- 判定 ----------
def cur(g):
    """組の「いま」の動き。米国は引けの後(取れる時)、それ以外は今日の取引"""
    return g.get("after") if g.get("after") is not None else g.get("day")


def is_now(g, data):
    """その組の動きが、いま(直近の取引)のものか。米国の組は、時間外の値がそろうか取引中の時だけ"""
    if g.get("after") is not None:
        return True
    if g["id"].startswith("us_"):
        return any(i.get("open") for i in g["items"])
    return bool(g.get("day_t")) and data["now"] - g["day_t"] <= 18 * 3600


CLOSED_H = 3   # 値がこれ(時間)より古ければ、その市場は閉まっているとみなす


def open_markets(res, now):
    """いま動いている市場があるか。米国の先物が休みの日(クリスマスなど)でも、日本が開いていれば公開する
    (2026-12-25: 日経平均が半導体株安で反落した日に、米国の先物の値が古いだけで1度も公開しなかった)"""
    nq = next((i for i in res["index"] if i["sym"] == "NQ=F"), None)
    if nq and now - nq["t"] <= CLOSED_H * 3600:
        return True
    return any(g["id"].startswith("jp_") and g.get("day_t") and now - g["day_t"] <= CLOSED_H * 3600 for g in res["groups"])


def judge(data):
    """どこに偏った動きか。{"kind","text","dir","size"}"""
    G = {g["id"]: g for g in data["groups"] if not data.get("us_open") or g["id"].startswith("us_")}   # 米国の取引中は、終わった日本・アジアの動きと混ぜない
    val = lambda i: cur(G[i]) if i in G and is_now(G[i], data) and cur(G[i]) is not None else None
    chips = [v for v in (val(i) for i in CHIP) if v is not None]
    rest = [v for v in (val("us_big"), val("jp_big")) if v is not None]
    if not chips or not rest:
        return {"kind": "unknown", "dir": 0, "size": None, "text": "比べる値がそろわず、どこに偏った動きかは判定できません"}
    c, r = statistics.median(chips), statistics.median(rest)
    d = -1 if c < 0 else 1
    word = "下落" if d < 0 else "上昇"
    es = next((i for i in data["index"] if i["sym"] == "ES=F" and data["now"] - i["t"] <= CLOSED_H * 3600), None)
    base = f"半導体の組の中央値 {c:+.1f}%、それ以外の大型株 {r:+.1f}%、" + (f"S&P 500先物 {es['ret']:+.1f}%" if es else "米国の先物は休み。日本・アジアの値だけで判定")
    if abs(c) < NOTABLE and abs(r) < NOTABLE:
        return {"kind": "calm", "dir": 0, "size": round(c, 2), "text": f"目立った動きはありません({base})"}
    if abs(c) >= NOTABLE and (c * r <= 0 or abs(r) < abs(c) * 0.4):
        return {"kind": "chip", "dir": d, "size": round(c, 2), "text": f"半導体に偏った{word}です。市場全体の動きではありません({base})"}
    if c * r > 0 and abs(c) >= NOTABLE and abs(r) >= abs(c) * 0.4:
        return {"kind": "broad", "dir": d, "size": round(c, 2), "text": f"半導体だけでなく、ほかの大型株も含む幅広い{word}です({base})"}
    return {"kind": "other", "dir": 1 if r > 0 else -1, "size": round(r, 2), "text": f"半導体以外で動きが大きくなっています({base})"}


def topic_of(q, verdict=None):
    for t in TOPICS:
        if q and re.search(t[1], q, re.I):
            return t
    kind = (verdict or {}).get("kind")
    return TOPICS[0] if kind == "chip" else next(t for t in TOPICS if t[0] == "us")


def direction(topic, data):
    """話題の値動きの向き(+1/-1/0)。報道の「下落」「上昇」と照らす"""
    if topic[0] in LEAD:
        v = next((i["ret"] for i in data["index"] if i["sym"] == LEAD[topic[0]]), None)
    else:
        xs = [cur(g) for g in data["groups"] if g["id"] in topic[2] and is_now(g, data) and cur(g) is not None]
        v = statistics.median(xs) if xs else None
    return 0 if not v else 1 if v > 0 else -1


# ---------- 報道 ----------
def hunt(topic, now, limit=16):
    """話題の検索。信頼できる媒体だけ。(記事, 取れなかった理由)"""
    import econobot as eb
    import news_rank as R
    qs = topic[4]
    arts, errs = [], []

    def one(q):
        try:
            def get():
                req = urllib.request.Request(R._gnews(q[1], q[0]), headers={"User-Agent": eb._UA})
                with urllib.request.urlopen(req, timeout=20) as r:
                    return eb._rss_items(r.read(), "")
            return [a for a in R.with_retry(get) if eb._is_trusted(a) and not R.is_noise(a)], None
        except Exception as e:
            return [], f"{type(e).__name__}: {e}"
    with ThreadPoolExecutor(3) as ex:
        for xs, e in ex.map(one, qs):
            arts += sorted(xs, key=lambda a: a.get("publishedAt", ""), reverse=True)[:limit]
            if e:
                errs.append(e)
    seen, out = set(), []
    for a in sorted(arts, key=lambda a: a.get("publishedAt", ""), reverse=True):
        k = re.sub(r"[\W_]+", "", a["title"]).lower()
        if k not in seen and a.get("publishedAt"):
            seen.add(k)
            t = datetime.strptime(a["publishedAt"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()
            out.append({"title": a["title"], "source": a.get("publisher") or a.get("source") or "", "url": a["url"], "t": t})
    return out, (errs[0] if len(errs) == len(qs) else None)


def causes(arts, topic, direction, since):
    """報道をテーマごとに束ねる。linked = 値動き(同じ向き)とその話題を題名で結び付けている記事。
    linked が2社以上なら「報道が理由に挙げている」、それ以外は「背景」。since より前の記事は背景にも入れない"""
    import attribution as A
    focus = re.compile(topic[3], re.I)
    word = _DOWN if direction < 0 else _UP if direction > 0 else None
    by = {}
    for a in arts:
        if a["t"] < since:
            continue
        foc = bool(focus.search(a["title"]))
        for th in A.themes_of(a["title"]):
            if th == "ai" and topic[0] == "chip":
                continue   # 半導体の話題では全部の記事が当てはまり、理由にならない
            x = by.setdefault(th, {"id": th, "name": A.NAME[th], "articles": [], "linked": []})
            if foc or topic[0] in ("us", "jp"):
                x["articles"].append(a)
                if foc and word and word.search(a["title"]):
                    x["linked"].append(a)
    out = []
    for x in by.values():
        if not x["articles"]:
            continue
        outlets, lk = {a["source"] for a in x["articles"]}, {a["source"] for a in x["linked"]}
        first = min(x["linked"] or x["articles"], key=lambda a: a["t"])
        ja = lambda a: not re.search(r"[ぁ-んァ-ヶ一-龥]", a["title"])   # 日本語の見出しを先に
        rest = sorted(x["linked"], key=ja) + sorted(x["articles"], key=ja)
        uniq = list({a["title"]: a for a in rest}.values())
        out.append({"id": x["id"], "name": x["name"], "level": "理由" if len(lk) >= 2 else "背景", "n": len(x["articles"]), "outlets": len(outlets),
                    "linked": len(x["linked"]), "linked_outlets": len(lk), "first_t": first["t"], "articles": uniq[:4]})
    out.sort(key=lambda x: (x["level"] != "理由", -x["linked_outlets"], -x["outlets"], -x["n"]))
    return out[:4]


# ---------- まとめ ----------
def build(q="", now=None, get=fetch_chart, news=True, extra=(), hunt_fn=hunt):
    data = collect(now, get, extra)
    v = judge(data)
    tp = topic_of(q, v)
    res = {"at": datetime.fromtimestamp(data["now"], JST).strftime("%Y-%m-%dT%H:%M"), "topic": tp[0], "verdict": v, "index": data["index"],
           "groups": data["groups"], "timing": data.get("timing"), "us_close": data.get("us_close"), "us_open": data.get("us_open"), "gaps": []}
    gaps = res["gaps"]
    es = next((i for i in data["index"] if i["sym"] == "ES=F"), None)
    if es and data["now"] - es["t"] > CLOSED_H * 3600:
        gaps.append(f"米国の先物は休み(最後の値は {hm(es['t'])})。米国の数字はその時のもので、いまの動きではありません")
    if data["missing"]:
        gaps.append("値を取れなかった記号: " + "、".join(data["missing"][:8]))
    if not data.get("us_open"):
        old = [g["name"] for g in data["groups"] if g["id"].startswith("us_") and g.get("after") is None]
        if old:
            gaps.append("米国の個別株は、いまの値がそろっていません(米国の時間外は日本時間10時で止まり、18時に再開。フランクフルトは16時から)。"
                        "10時までの値を、いまの下げ幅・上げ幅として扱わないでください: " + "、".join(old))
        rough = [i["name"] for g in data["groups"] for i in g["items"] if (i.get("after") or {}).get("via") == "フランクフルト" and not i["after"]["ok"]]
        if rough:
            gaps.append("引けの時刻のフランクフルトの値が無いか古く、米国の終値と直接比べた目安の値: " + "、".join(rough))
    res["topics"] = [{"id": t[0], "name": TOPIC_NAME[t[0]], "re": t[1]} for t in TOPICS]   # アプリの「質問する」が同じ見分け方を使う
    res["causes"] = {}
    if news:
        errs = []
        for t in [tp] + [t for t in TOPICS if t[0] in ALWAYS and t is not tp]:
            arts, err = hunt_fn(t, data["now"])
            if err:
                errs.append(err)
            res["causes"][t[0]] = causes(arts, t, direction(t, data), (data.get("us_close") or data["now"]) - 20 * 3600)
        if errs:
            gaps.append(f"報道を検索できませんでした({errs[0]})")
        elif not any(c["level"] == "理由" for c in res["causes"][tp[0]]):
            gaps.append("値動きの理由として2社以上が挙げた材料は見つかっていません")
    return res


def text(res):
    L = [f"いまの相場 {res['at'].replace('T', ' ')} JST", "", "■ 判定", res["verdict"]["text"]]
    t = res.get("timing")
    if t:
        L.append(f"ナスダック先物は、米国の{'取引開始' if res.get('us_open') else '引け'}から {t['total']:+.2f}%。いちばん動いた1時間は {hm(t['from'])}〜{hm(t['to'])[-5:]}({t['ret']:+.2f}%)")
    L += ["", "■ 組ごと(中央値)"]
    for g in res["groups"]:
        if not g["items"]:
            continue
        us = g.get("after") is not None
        L.append(f"{g['name']}: " + (f"引けの後 {g['after']:+.2f}% / 通常取引 {g['day']:+.2f}%" if us else f"{g['day']:+.2f}%({hm(g['day_t'])}時点)"))
        for i in g["items"]:
            a = i.get("after")
            L.append(f"  {i['name']}: " + (f"引けの後 {a['ret']:+.2f}%({hm(a['t'])}、{a['via']}{'' if a['ok'] else '・目安'}{'' if a['fresh'] else '・古い値'}"
                                         + (f"、引け時のずれ {a['gap']:+.2f}%" if "gap" in a else "") + f") / 通常取引 {i['day']:+.2f}%(米国 {hm(i['day_t'] - 14 * 3600)[:-6]})"
                                         if a else f"{i['day']:+.2f}%({hm(i['day_t'])})"))
    L += ["", "■ 指数・先物・金利(取引所の前日終値と比較)"]
    for i in res["index"]:
        L.append(f"{i['name']}: {i['price']:,.2f} " + (f"{i['bp']:+.1f}bp" if "bp" in i else f"{i['ret']:+.2f}%") + f"({hm(i['t'])})")
    L += ["", "■ 報道(信頼できる媒体だけ)"]
    for tid, cs in res["causes"].items():
        L.append(f"● {TOPIC_NAME[tid]}" + ("" if cs else ": なし"))
        for c in cs:
            L.append(f"[{c['level']}] {c['name']}: {c['outlets']}社{c['n']}本、値動きと結び付けたもの {c['linked_outlets']}社{c['linked']}本、最初は {hm(c['first_t'])}")
            L += [f"  - {a['title']}({a['source']}、{hm(a['t'])}) {a['url']}" for a in c["articles"]]
    L += ["", "■ 確かめられていないこと"] + ["- " + g for g in res["gaps"] or ["なし"]]
    return "\n".join(L)


def main(argv):
    q, out, news, extra = [], None, True, ()
    it = iter(argv)
    for a in it:
        if a == "--json":
            out = next(it)
        elif a == "--sym":
            extra = tuple(s.strip() for s in next(it).split(",") if s.strip())
        elif a == "--no-news":
            news = False
        else:
            q.append(a)
    res = build(" ".join(q)[:200], news=news, extra=extra)
    print(text(res))
    n = sum(len(g["items"]) for g in res["groups"])
    if out and not open_markets(res, datetime.now(timezone.utc).timestamp()):
        print("市場が閉まっている(米国の先物も日本株も、値が3時間以上前)。公開しない")
        return 0
    if n < 15 or len(res["index"]) < 8:
        print(f"❌ 値が足りない(個別株{n}・指数{len(res['index'])})。公開しない", file=sys.stderr)
        return 1
    if out:
        with open(out, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

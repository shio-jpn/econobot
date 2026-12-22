"""原因の照合(2026-12-11 Shio「ネットで調べるだけでなく、その情報をもとに本当になにが起因したのかをアプリ内で分析し、取りまとめる」)

集めたニュース(市場の総括記事・値動きから探した記事・幅広い話題)と、実際の値動きを、テーマごとに突き合わせる。
- 報道の裏付け: そのテーマを挙げた総括記事の本数(その日の値動きの理由を書いた記事。いちばん重い)、記事の本数、媒体の数、重要な出来事
- 値動きの裏付け: そのテーマで動くはずの業種・金利・銘柄が、その日に実際に大きく、市場と同じ向きに動いたか
- 銘柄ごとの理由: 大きく動いた銘柄について、その銘柄の記事が挙げたテーマ
AIの分析(チーフ)はこの表を出発点に主因の順位を決め、プログラムは「両方で最も裏付けのあるテーマ」が主因に入っているかを確かめる。
"""
import re

# (id, 名前, 記事の照合(英語・日本語), 分析の文の照合(日本語), 関係する値動き(データの記号))
THEMES = [
    ("ai", "AI投資・半導体・データセンター",
     r"\bAI\b|artificial intelligence|data.?cent(?:er|re)|neocloud|hyperscal|\bchips?\b|chipmaker|semiconductor|nvidia|"
     r"人工知能|生成AI|データセンター|半導体|エヌビディア",
     r"(?<![A-Za-z])AI(?![A-Za-z])|人工知能|データセンター|半導体|エヌビディア|ハイテク",
     ["SMH", "XLK", "NVDA", "AVGO", "MSFT", "GOOGL", "AMZN", "META", "8035.T", "6857.T", "9984.T"]),
    ("rates", "金利・FRBの政策",
     r"\bfed\b|federal reserve|rate hikes?|rate cuts?|hikes? rates|cuts? rates|yields?|treasur|fomc|powell|warsh|hawkish|dovish|"
     r"利上げ|利下げ|FRB|金利|利回り",
     r"金利|利上げ|利下げ|FRB|利回り|金融引き締め|タカ派",
     ["^TNX", "^FVX", "^IRX", "TLT", "IEI", "XLRE", "XLU", "IWM"]),
    ("data", "物価・雇用の指標",
     r"inflation|\bcpi\b|\bpce\b|consumer prices|payrolls?|jobs report|jobless|unemployment|wages|retail sales|gdp|"
     r"物価|インフレ|雇用統計|失業率|消費者物価|小売売上",
     r"物価|インフレ|雇用|失業|消費者物価|CPI|PCE|指標",
     ["^TNX", "^FVX", "TLT"]),
    ("credit", "信用・資金繰り",
     r"credit|debt|financing|funding|bond sale|spreads?|default|bankrupt|chapter 11|private credit|loans?|liquidity|"
     r"資金繰り|資金調達|借入|社債|債務|信用|破綻",
     r"信用|資金繰り|資金調達|借入|社債|債務|ハイイールド|融資|資金",
     ["HYG", "XLF"]),
    ("earnings", "決算・業績の見通し",
     r"earnings|quarterly results|guidance|outlook|forecast|revenue|profit|sales miss|beat estimates|"
     r"決算|業績|上方修正|下方修正|増益|減益",
     r"決算|業績|見通し|増益|減益|上方修正|下方修正",
     []),
    ("energy", "原油・地政学",
     r"\boil\b|crude|opec|\bwar\b|iran|israel|russia|ukraine|missile|sanctions?|middle east|strait|"
     r"原油|地政学|戦争|制裁|中東|ミサイル",
     r"原油|地政学|戦争|制裁|中東|紛争",
     ["CL=F", "XLE", "GC=F", "1618.T"]),
    ("trade", "関税・通商・規制",
     r"tariffs?|trade war|trade deal|export controls?|export curbs|\bban\b|antitrust|regulat|"
     r"関税|通商|輸出規制|規制",
     r"関税|通商|輸出規制|規制",
     ["SMH", "XLI", "1622.T"]),
    ("japan", "日銀・円相場",
     r"\bboj\b|bank of japan|\byen\b|ueda|日銀|円相場|円安|円高|植田",
     r"日銀|円安|円高|円相場|植田",
     ["JPY=X", "1631.T", "1306.T"]),
    ("politics", "米国の政治・財政",
     r"shutdown|budget|deficit|white house|trump|congress|senate|house passes|election|"
     r"政府閉鎖|財政|予算|政権|議会|選挙",
     r"政府閉鎖|財政|予算|政権|議会|選挙|政治",
     ["TLT", "IWM"]),
]
# 値動きの裏付けに数えるもの(テーマの中心の値動き)。ほかの記号は表示だけ。全面安の日に何でも「裏付け」にならないよう、
# 業種・個別株は市場より大きく動いた時だけ数える
CORE = {"ai": {"SMH", "XLK", "NVDA", "AVGO", "8035.T", "6857.T"}, "rates": {"^TNX", "^FVX", "^IRX"}, "data": {"^TNX", "^FVX"},
        "credit": {"HYG"}, "earnings": set(), "energy": {"CL=F", "XLE"}, "trade": {"SMH", "XLI"}, "japan": {"JPY=X", "1631.T"},
        "politics": {"TLT"}}
_RE = {t[0]: re.compile(t[2], re.IGNORECASE) for t in THEMES}
_JA = {t[0]: re.compile(t[3]) for t in THEMES}
NAME = {t[0]: t[1] for t in THEMES}
SYMS = {t[0]: t[4] for t in THEMES}
WRAP_LABELS = ("市場の総括", "市場の総括(米国)", "市場の総括(日本)")


_BOTH = {"JPY=X", "CL=F", "GC=F"}   # 米国・日本のどちらの裏付けにも出す値動き


def themes_of(text):
    return [k for k, r in _RE.items() if r.search(text or "")]


def _is_wrap(a):
    return a.get("topic") == "市場の総括" or str(a.get("wrap") or "") != "" or a.get("source") in WRAP_LABELS


def _move(sym, feat, stocks, idx):
    """(大きさ, 表示, 市場より大きく動いたか)。金利・為替・商品は普段の1σ以上、業種は普段の1σ以上かつ市場との差1%以上、
    個別株は市場との差2%以上"""
    if sym in feat:
        f = feat[sym]
        c, z, rs = f.get("c1"), f.get("z1"), f.get("rs1")
        if not isinstance(c, (int, float)):
            return None
        unit = f.get("unit") or "%"
        base = idx.get("jp" if sym.endswith(".T") else "us")
        same = not isinstance(base, (int, float)) or not isinstance(rs, (int, float)) or rs * base > 0   # 市場と同じ向きに、市場より大きく
        big = isinstance(z, (int, float)) and abs(z) >= 1 and (not isinstance(rs, (int, float)) or abs(rs) >= 1) and same
        rel = f"(市場との差 {rs:+.2f})" if isinstance(rs, (int, float)) else ""
        return abs(z or 0), f"{f.get('name', sym)} {c:+.2f}{unit}{rel}", big
    if sym in stocks:
        s = stocks[sym]
        base = idx.get("jp" if sym.endswith(".T") else "us")
        diff = s["ret"] - base if isinstance(base, (int, float)) else s["ret"]
        txt = f"{s['name']} {s['ret']:+.2f}%" + (f"(指数への寄与 {s['contrib']:+.2f})" if s.get("contrib") is not None else "")
        same = not isinstance(base, (int, float)) or diff * base > 0
        return abs(diff) / 2, txt, abs(diff) >= 2 and same
    return None


def attribute(numbered, feat=None, contrib=None, targets=None, keys=None):
    """numbered: [(番号, 記事)]。記事は title・description・source・topic/hunt を持つ。
    戻り値: {"themes": [...重要な順], "movers": [...], "index": {"us": c1, "jp": c1}, "lead": テーマのid か None}"""
    feat, targets = feat or {}, targets or []
    key_ns = {k.get("n") for k in keys or []}
    stocks = {}
    for m in ("us", "jp"):
        for it in ((contrib or {}).get(m) or {}).get("d1", {}).get("items") or []:
            if isinstance(it.get("ret"), (int, float)):
                stocks[it["sym"]] = {"name": it.get("name", it["sym"]), "ret": it["ret"], "contrib": it.get("contrib")}
    idx = {"us": (feat.get("SPY") or {}).get("c1"), "jp": (feat.get("^N225") or {}).get("c1")}
    n_wraps = sum(1 for _, a in numbered if _is_wrap(a))
    out = []
    for tid, name, *_ in THEMES:
        arts = [(n, a) for n, a in numbered if _RE[tid].search(f"{a.get('title', '')} {a.get('description', '')}")]
        if not arts:
            continue
        wraps = [n for n, a in arts if _is_wrap(a)]
        srcs = {str(a.get("source") or "") for _, a in arts if not _is_wrap(a)} | {str(a.get("publisher") or "") for _, a in arts if _is_wrap(a)}
        srcs.discard("")
        keyn = [n for n, _ in arts if n in key_ns]
        # 値動きの裏付け: 関係する記号のうち、大きく動いたもの(|z|>=1 か 個別株の|騰落|>=3%)
        moves, strong = [], 0
        for s in SYMS[tid]:
            d = _move(s, feat, stocks, idx)
            if not d:
                continue
            size, txt, big = d
            big = big and s in CORE.get(tid, set())
            moves.append((size + (10 if big else 0), txt, big, "jp" if s.endswith(".T") else "both" if s in _BOTH else "us"))
            strong += 1 if big else 0
        moves.sort(key=lambda x: -x[0])
        hit_movers = [t["label"] for t in targets if any(a.get("hunt") == t["label"] for _, a in arts)]
        news_pt = 2.0 * len(wraps) + 1.5 * len(keyn) + 0.5 * min(len(arts), 8) + 0.3 * min(len(srcs), 6) + 1.0 * len(hit_movers)
        data_pt = min(strong, 3) + (1 if hit_movers else 0)
        out.append({"id": tid, "name": name, "wraps": len(wraps), "wraps_total": n_wraps, "articles": len(arts), "outlets": len(srcs),
                    "keys": keyn, "nums": [n for n, _ in arts][:8], "movers": hit_movers[:4],
                    "data": [x[1] for x in moves[:4]], "data_strong": strong,
                    "data_by": {m: [x[1] for x in moves if x[3] in (m, "both")][:3] for m in ("us", "jp")},
                    "news_pt": round(news_pt, 1), "data_pt": data_pt, "score": round(news_pt * (0.5 + 0.5 * min(data_pt, 3)), 1)})
    out.sort(key=lambda x: -x["score"])
    # 大きく動いた銘柄ごとに、その銘柄の記事が挙げたテーマ
    mv = []
    for t in targets:
        if t.get("kind") == "wide":
            continue
        arts = [a for _, a in numbered if a.get("hunt") == t["label"] or t["label"] in (a.get("hits") or [])]
        cnt = {}
        for a in arts:
            for th in themes_of(f"{a.get('title', '')} {a.get('description', '')}"):
                cnt[th] = cnt.get(th, 0) + 1
        mv.append({"label": t["label"], "articles": len(arts),
                   "themes": [f"{NAME[k]}({v}本)" for k, v in sorted(cnt.items(), key=lambda x: -x[1])[:3]]})
    lead = None
    if out and out[0]["data_pt"] >= 1 and (out[0]["wraps"] >= 1 or out[0]["keys"]) and \
            (len(out) == 1 or out[0]["score"] >= 1.3 * out[1]["score"]):
        lead = out[0]["id"]
    return {"themes": out[:6], "rest": out[6:], "movers": mv, "index": idx, "lead": lead}


def text(att):
    """AIに渡す表(■原因の照合)"""
    if not att or not att.get("themes"):
        return ""
    ix = att.get("index") or {}
    head = "・".join(f"{'S&P 500' if k == 'us' else '日経平均'} {v:+.2f}%" for k, v in ix.items() if isinstance(v, (int, float)))
    lines = ["■原因の照合(プログラム。集めた記事と実際の値動きを、テーマごとに突き合わせた。主因の順位はこの表から始め、変える時はデータで理由を書く)",
             f"その日の動き: {head}" if head else ""]
    for i, t in enumerate(att["themes"], 1):
        news = f"総括記事 {t['wraps']}/{t['wraps_total']}本・記事 {t['articles']}本・{t['outlets']}社" + (
            f"・重要な出来事 {'・'.join('N' + str(n) for n in t['keys'])}" if t["keys"] else "")
        data = "、".join(t["data"]) if t["data"] else "関係する値動きのデータ無し"
        mv = f"／理由の記事が出た銘柄: {'・'.join(t['movers'])}" if t["movers"] else ""
        judge = "報道と値動きの両方で裏付け" if t["data_pt"] >= 1 and (t["wraps"] or t["keys"] or t["articles"] >= 3) else \
            "報道はあるが値動きの裏付けが弱い" if t["data_pt"] == 0 else "値動きはあるが報道が少ない"
        lines.append(f"{i}. {t['name']}: {judge}。報道 {news}。値動き {data}{mv}。記事 {'・'.join('N' + str(n) for n in t['nums'][:6])}")
    for m in att.get("movers") or []:
        if m["articles"]:
            lines.append(f"- {m['label']}: 記事 {m['articles']}本が挙げた理由 → {'、'.join(m['themes']) or '(テーマに当てはまらない)'}")
        else:
            lines.append(f"- {m['label']}: 理由の記事が見つからない(推測で書かない)")
    if att.get("lead"):
        lines.append(f"→ 報道と値動きの両方で最も裏付けのあるテーマ: {NAME[att['lead']]}(主因に入れないなら、その理由をデータで書く)")
    return "\n".join(x for x in lines if x)


def _strings(x):
    if isinstance(x, str):
        return [x]
    if isinstance(x, dict):
        return [s for v in x.values() for s in _strings(v)]
    if isinstance(x, list):
        return [s for v in x for s in _strings(v)]
    return []


def _chief_text(chief):
    """見出し・根本の原因・主因の文(記号やキーの名前は含めない)"""
    c = chief or {}
    bits = [c.get("headline") or ""] + [s for s in _strings(c.get("root_cause") or {}) if not re.fullmatch(r"[A-Z0-9^=.\-]+|N\d+", s)]
    for m in ("us", "jp"):
        for x in (c.get(m) or {}).get("causes") or []:
            bits.append(f"{x.get('title', '')} {x.get('explain', '')}")
    return " ".join(bits)


def lead_missing(chief, att):
    """最も裏付けのあるテーマが、見出し・主因・根本の原因のどこにも無ければ、そのテーマのid"""
    lead = (att or {}).get("lead")
    if not lead:
        return None
    return None if _JA[lead].search(_chief_text(chief)) else lead


def lead_issue(att, lead):
    t = next(x for x in att["themes"] if x["id"] == lead)
    return {"where": "主因・根本の原因",
            "problem": f"報道と値動きの両方で最も裏付けのある「{t['name']}」(総括記事 {t['wraps']}本・記事 {t['articles']}本、値動き {'、'.join(t['data'][:2])})が主因に入っていない",
            "fix": "原因の照合の表を見て、このテーマを主因に入れるか、入れないならデータで理由を書く。具体的な出来事(会社・計画・政策)の名前と記事の番号を根拠に入れる"}


def basis(cause, att, market=None):
    """主因1つに合うテーマの裏付けを1行で(画面の「裏取り」に添える)。market は us / jp。
    2026-12-22: 米国の主因の裏付けにソフトバンクグループ・東京エレクトロンの値動きが出て、輸出規制・金利の主因にも同じ「AI」や
    「物価」の行が付いた。値動きはその市場のものだけにし、テーマは主因の題名の言葉がいちばん多く当てはまるものを選ぶ"""
    if not att:
        return None
    title, body = str(cause.get("title") or ""), str(cause.get("explain") or "")
    best = None
    for th in (att.get("themes") or []) + (att.get("rest") or []):
        rx = _JA[th["id"]]
        w = 2 if th["id"] == "ai" else 5   # 「AI」「半導体」はほとんどの主因に出るので、ほかのテーマの言葉を重くみる
        nt, nb = len(set(rx.findall(title))), len(set(rx.findall(body)))
        if not nt and nb < 2:   # 説明に1語出ただけのテーマは付けない(2026-12-23: 自動車・不動産の主因に、「資金」の1語で「信用・資金繰り」が付いた)
            continue
        pt = w * (3 * nt + nb)
        if pt and (best is None or pt > best[0]):
            best = (pt, th)
    if not best:
        return None
    th = best[1]
    parts = [f"総括記事 {th['wraps']}/{th['wraps_total']}本"] if th["wraps_total"] else []
    parts.append(f"記事 {th['articles']}本・{th['outlets']}社")
    data = (th.get("data_by") or {}).get(market) if market else th["data"]
    if data:
        parts.append("値動き " + "、".join(data[:2]))
    return f"{th['name']}: " + "・".join(parts)

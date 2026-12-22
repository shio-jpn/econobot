"""上昇要因・下落要因の裏取り(2026-12-11 Shio「下落要因、上昇要因を判断する際、本当に正しいか、データやニュースを詳細に入手し検討する」)

12/11 の朝、見出しが「米日株は…大幅下落」だったが、日経平均はその日 +0.77% だった。主因の「追加利上げ観測」は、
10年債利回りが5日で −15bp と低下しているのに、ニュース1本だけを根拠にしていた。

流れ(深掘り分析の中で、チーフの案ができた後に動く)
1. check: チーフの案の見出し・市場の要約・主因の文から、方向のある言い方(米国株が下落、円安、金利上昇、原油高、VIX上昇など)を
   取り出し、データの実際の動き(1日・5日)と照らす。どちらの期間とも逆なら食い違い(見出しは1日で照らす)
2. table: 主因ごとに、根拠に挙げたデータの実際の動きと、根拠に挙げたニュースの本文を並べた表。査読者に渡し、
   「根拠が本当にその方向を示しているか」「ニュースが本当にそう書いているか」を一つずつ確かめさせる
3. 食い違いがあれば、査読が「問題なし」としても必ず改訂させる。改訂後にもう一度照らし、主因ごとに裏付けの度合いを付ける
"""
import math
import re

# (名前, 言い方の正規表現, 照らす記号, 期待する向き +1/-1)
RULES = [
    ("金利上昇", r"(?:長期)?(?:金利|利回り)(?:が|は)?(?:急|大幅に|一段と)?上昇|(?:金利|利回り)の(?:急)?上昇", ["^TNX", "^FVX", "^IRX"], 1),
    ("金利低下", r"(?:長期)?(?:金利|利回り)(?:が|は)?(?:急|大幅に|一段と)?(?:低下|下落)|(?:金利|利回り)の(?:急)?(?:低下|下落)", ["^TNX", "^FVX", "^IRX"], -1),
    ("円安", r"(?<!円高・)円安(?!.{0,3}(?:一服|が止ま|の修正|是正|巻き戻))", ["JPY=X"], 1),
    ("円高", r"(?<!円安・)円高(?!.{0,3}(?:一服|が止ま))", ["JPY=X"], -1),
    ("原油高", r"原油(?:価格)?(?:が|は|の)?(?:高|上昇|急騰|急伸)", ["CL=F"], 1),
    ("原油安", r"原油(?:価格)?(?:が|は|の)?(?:安|下落|急落)", ["CL=F"], -1),
    ("ドル高", r"(?<!円安・)ドル高", ["DX-Y.NYB"], 1),
    ("ドル安", r"ドル安", ["DX-Y.NYB"], -1),
    ("VIX上昇", r"(?:VIX|恐怖指数)(?:が|は|の)?(?:急)?(?:上昇|急騰|跳ね上が)", ["^VIX"], 1),
    ("VIX低下", r"(?:VIX|恐怖指数)(?:が|は|の)?(?:急)?(?:低下|下落)", ["^VIX"], -1),
]
YIELD = {"^TNX", "^FVX", "^IRX"}
MKT_WORDS = [("米日株|日米株|日米の株|米日の株", ["SPY", "^N225"]),
             ("米国株|米株|米国の株|S&P ?500|ダウ|ナスダック|ニューヨーク株", ["SPY"]),
             ("日本株|日経平均|東京株|TOPIX|日本の株", ["^N225"])]
UP = r"(?:上昇|急騰|急伸|続伸|反発|大幅高|値上がり|最高値|(?<![利引])上げ)"
DOWN = r"(?:下落|急落|続落|反落|大幅安|値下がり|暴落|(?<![利引])下げ)"
NAME = {"SPY": "S&P 500", "^N225": "日経平均", "^TNX": "米10年債利回り", "^FVX": "米5年債利回り", "^IRX": "米3か月債利回り",
        "JPY=X": "ドル円", "CL=F": "WTI原油", "DX-Y.NYB": "ドル指数", "^VIX": "VIX"}


def move(feat, sym, h):
    """記号の h 日の動きの向き(+1 / −1 / 0=ほぼ横ばい)と文。横ばいの幅は deep_dive.facts と同じ考え方"""
    f = feat.get(sym) or {}
    c = f.get(f"c{h}")
    if c is None:
        return None, ""
    floor = 2 if sym in YIELD else 0.1
    tol = max(floor, 0.25 * (f.get("sd") or 0) * math.sqrt(h))
    d = 1 if c > tol else -1 if c < -tol else 0
    unit = "bp" if sym in YIELD else "%"
    return d, f"{h}日 {c:+.2f}{unit}" if unit == "%" else f"{h}日 {c:+.0f}{unit}"


def _contradicts(feat, syms, want, hs):
    """syms のどれか・hs のどれかで want の向きが確かめられれば食い違いではない。データが無ければ判断しない"""
    opp, notes = False, []
    for s in syms:
        for h in hs:
            d, txt = move(feat, s, h)
            if d is None:
                continue
            notes.append(f"{NAME.get(s, s)} {txt}")
            if d == want:
                return False, notes
            opp = opp or d == -want
    return opp, notes   # ほぼ横ばいだけなら食い違いにしない(言い過ぎではあるが、向きは逆でない)


def _clauses(text):
    return [c for c in re.split(r"[、。,;；!？?！\n]", text or "") if c.strip()]


def check_text(text, feat, where, headline=False):
    """1つの文の食い違い。[{where, claim, data}]"""
    out = []
    t = text or ""
    for name, rx, syms, want in RULES:
        for m in re.finditer(rx, t):
            before, after = t[max(0, m.start() - 12):m.start()], t[m.end():m.end() + 14]
            # 一般論・仮定(「金利上昇局面では」「円高になれば」)と、データの無い日本の金利は照らさない
            if re.search(r"局面|場合|すれば|なれば|なら|時[はに]|際[はに]|リスク|懸念|警戒|見通し|予想|可能性|による|への|に対する|の恩恵|進行を", after) or \
                    (syms[0] in YIELD and re.search(r"国内|日本|日銀|円の", before)) or re.search(r"一般的に|仮に|もし", before):
                continue
            bad, notes = _contradicts(feat, syms, want, (1, 5))
            if bad:
                out.append({"where": where, "claim": name, "text": t[max(0, m.start() - 15):m.end() + 10],
                            "data": "、".join(notes)})
            break
    hs = (1,) if headline else (1, 5)
    for cl in _clauses(t):
        if re.search(r"\d+日(?:間)?で|週間|か月|年初|前の|した後|下げた後|上げた後|以来", cl):
            continue   # 別の期間の話(「約15日で−4%下げた後」)は照らさない
        up, down = bool(re.search(UP, cl)), bool(re.search(DOWN, cl))
        if up == down:
            continue
        hit = set()
        for rx, syms in MKT_WORDS:
            # 「S&P 500の変動率が上昇」のように、市場の名前の後ろに「の」が続く時は、動いたのは別のもの
            if re.search(f"(?:{rx})(?!の)", cl):
                hit.update(syms)
            cl = re.sub(rx, "", cl)
        for s in sorted(hit):
            bad, notes = _contradicts(feat, [s], 1 if up else -1, hs)
            if bad:
                out.append({"where": where, "claim": f"{NAME[s]}が{'上昇' if up else '下落'}", "text": cl.strip()[:60], "data": "、".join(notes)})
    return out


def _causes(c):
    for m in ("us", "jp"):
        for i, x in enumerate(((c.get(m) or {}).get("causes") or [])):
            if isinstance(x, dict):
                yield m, i, x


_US = re.compile(r"米国|米(?:半導体|ハイテク|株)|海外")
_CHIP, _TECH = re.compile(r"半導体"), re.compile(r"ハイテク|テクノロジー")
_STRONG = re.compile(r"堅調|株高|上昇|続伸|反発|急伸|急騰|買われ")
_WEAK = re.compile(r"軟調|株安|下落|続落|反落|急落|売られ|不振")


def check_prior_us(text, feat, where):
    """日本の文に書かれた「前の米国の半導体・ハイテク株」の向きを、日本の取引の前に終わった米国の取引日の動きと照らす
    (2026-12-23: 前の米国の半導体は -0.99% なのに、日本の要約に「米国の取引における半導体関連の堅調さ」と書いた)"""
    dj = (feat.get("^N225") or {}).get("date")
    out = []
    for cl in _clauses(text) if dj else []:
        if not _US.search(cl):
            continue
        up, down = bool(_STRONG.search(cl)), bool(_WEAK.search(cl))
        rx, sym, nm = (_CHIP, "SMH", "半導体") if _CHIP.search(cl) else (_TECH, "XLK", "ハイテク株")
        if up == down or not rx.search(cl):
            continue
        prev = [x for x in (feat.get(sym) or {}).get("recent") or [] if x[0] < dj]
        if prev and prev[-1][1] * (1 if up else -1) < -0.3:
            out.append({"where": where, "claim": f"前の米国の{nm}が{'上昇' if up else '下落'}", "text": cl.strip()[:60],
                        "data": f"米国の{nm} {prev[-1][0]} {prev[-1][1]:+.2f}%"})
    return out


def drop_prior_us(chief, feat):
    """日本の要約と主因の説明から、前の米国の業種の向きが逆の文を外す(ほかの文が残る時だけ)。戻り値: 外した文"""
    jp, cut = (chief or {}).get("jp") or {}, []
    for box, key in [(jp, "summary")] + [(x, "explain") for x in jp.get("causes") or [] if isinstance(x, dict)]:
        ss = [s for s in re.findall(r"[^。]+。?", str(box.get(key) or "")) if s.strip()]
        keep = [s for s in ss if not check_prior_us(s, feat, "")]
        if keep and len(keep) < len(ss):
            cut += [s for s in ss if s not in keep]
            box[key] = "".join(keep)
    return cut


def check(chief, feat):
    """チーフの案の、データと食い違う方向の記述の一覧"""
    c = chief if isinstance(chief, dict) else {}
    out = check_text(c.get("headline"), feat, "見出し", headline=True)
    for m, nm in (("us", "米国"), ("jp", "日本")):
        out += check_text((c.get(m) or {}).get("summary"), feat, f"{nm}の要約")
        if m == "jp":
            out += check_prior_us((c.get(m) or {}).get("summary"), feat, "日本の要約")
    for m, i, x in _causes(c):
        txt = "。".join([x.get("title") or "", x.get("explain") or ""] + [s.get("text") or "" for s in (x.get("chain") or []) if isinstance(s, dict)])
        out += check_text(txt, feat, f"{'米国' if m == 'us' else '日本'}の主因{i + 1}「{x.get('title', '')}」")
        if m == "jp":
            out += check_prior_us(txt, feat, f"日本の主因{i + 1}「{x.get('title', '')}」")
    seen, uniq = set(), []
    for x in out:
        k = (x["where"], x["claim"])
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    return uniq


def news_map(news_txt):
    """ニュースの番号 → 本文の1行"""
    out = {}
    for line in (news_txt or "").split("\n"):
        m = re.match(r"(N\d{1,2}) (.*)", line)
        if m:
            out[m.group(1)] = m.group(2)[:400]
    return out


def table(chief, feat, news_txt):
    """主因ごとの根拠の表(査読者に渡す)。データは実際の1日・5日の動き、ニュースは本文"""
    nm = news_map(news_txt)
    lines = []
    for m, i, x in _causes(chief if isinstance(chief, dict) else {}):
        ev = set(x.get("evidence") or [])
        for s in x.get("chain") or []:
            if isinstance(s, dict):
                ev.update(s.get("evidence") or [])
        lines.append(f"[{'米国' if m == 'us' else '日本'}の主因{i + 1}] {x.get('title', '')}(重み {x.get('weight', '')})")
        for e in sorted(ev):
            if e in nm:
                lines.append(f"  ニュース {e}: {nm[e]}")
            elif e in feat:
                f = feat[e]
                mv = "・".join(t for _, t in (move(feat, e, 1), move(feat, e, 5)) if t)
                lines.append(f"  データ {f.get('name', e)}: {mv}")
            elif re.fullmatch(r"N\d{1,2}", e):
                lines.append(f"  ニュース {e}: (その番号のニュースは無い)")
    return "\n".join(lines)


def grade(chief, feat, news_txt, flags):
    """主因ごとの裏付けの度合いを付ける(画面と記録用)。chief を書き換える"""
    nm = news_map(news_txt)
    bad = {}
    for f in flags:
        bad.setdefault(f["where"], []).append(f"{f['claim']}と書いたが、{f['data']}")
    for m, i, x in _causes(chief if isinstance(chief, dict) else {}):
        ev = set(x.get("evidence") or [])
        for s in x.get("chain") or []:
            if isinstance(s, dict):
                ev.update(s.get("evidence") or [])
        nd = sum(1 for e in ev if e in feat or (not re.fullmatch(r"N\d{1,2}", e)))
        nn = sum(1 for e in ev if e in nm)
        where = f"{'米国' if m == 'us' else '日本'}の主因{i + 1}「{x.get('title', '')}」"
        notes = bad.get(where) or []
        v = "データと食い違い" if notes else "データとニュースで裏付け" if nd and nn else "データで裏付け" if nd else "ニュースだけ" if nn else "根拠が薄い"
        x["check"] = {"verdict": v, "data": nd, "news": nn, "notes": notes[:3]}
    return chief


def issues(flags):
    """改訂に渡す形(査読の指摘と同じ形)"""
    return [{"where": f["where"], "problem": f"「{f['text']}」は{f['claim']}と読めるが、データは {f['data']}(逆の向き)",
             "fix": "データの向きに合わせて書き直す。期間(1日・5日)を書き分け、裏付けの無い要因は重みを下げるか外す"} for f in flags]

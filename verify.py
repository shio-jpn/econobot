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
    ("円安", r"(?<![\d万千百])(?<!円高・)円安(?!.{0,3}(?:一服|が止ま|の修正|是正|巻き戻))", ["JPY=X"], 1),
    ("円高", r"(?<![\d万千百])(?<!円安・)円高(?!.{0,3}(?:一服|が止ま))", ["JPY=X"], -1),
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
            # 「1日で-0.16%と小幅に反落」のように、1日の動きを数字つきで正しく書いた文は、向きが合えば通す(2026-12-29 正しい文を食い違いとした)
            c1 = (feat.get(s) or {}).get("c1")
            if c1 and (c1 > 0) == up and (re.search(r"小幅|わずか|小反", cl) or f"{abs(c1):.2f}%" in cl):
                continue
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


# ---- 政策金利の向きと、連続記録(2026-12-24) ----
# 12/24の朝、12/10に利上げしたばかりで10年債利回りも5日で+13bpなのに、米国株高の主因を「利下げ期待」と書いた。
# 政策金利は画面の表に出すだけで、AIに渡していなかった。夕方には、2日続落の日経平均を「4営業日連続の続落」と書いた
POLICY = {}       # {"last": 利上げ/利下げ, "date": 日付, "lo", "hi", "yield_down": 米国債の利回りが下がっているか, "note": AIに渡す文}
STREAK = {}       # {"n": 日経平均が同じ向きに続いた日数, "dir": +1/-1}
POLICY_DAYS = 120   # 最後の変更からこの日数の間は、その向きの局面とみなす
_CUT = re.compile(r"利下げ(?:への|の)?(?:強い|早い)?(?:期待|観測|思惑)|早期(?:の)?利下げ|金融(?:環境の)?緩和(?:への|の)?(?:期待|観測|思惑)|金融緩和や利下げ")
_CUT_OK = re.compile(r"後退|遠の|遅|弱ま|しぼ|薄れ|消え|剥落|不透明|低下させ|可能性を低|時期尚早|できな|ではな|無い|ない|場合|すれば|なれば|もし|予測|予想")


def set_context(feat, policy, today):
    """その日の政策金利(econobot.policy_rate_info)と値動きを覚える"""
    POLICY.clear()
    STREAK.clear()
    CHINA.clear()
    if isinstance((feat.get("000001.SS") or {}).get("c1"), (int, float)):
        CHINA["c1"] = feat["000001.SS"]["c1"]
    if policy and policy.get("changed") and policy.get("delta"):
        from datetime import date
        d = date.fromisoformat(str(policy["changed"])[:10])
        if 0 <= (today - d).days <= POLICY_DAYS:
            word = "利上げ" if policy["delta"] > 0 else "利下げ"
            down = any(move(feat, s, h)[0] == -1 for s in ("^TNX", "^FVX") for h in (1, 5))
            y = "、".join(t for t in (move(feat, "^TNX", h)[1] for h in (1, 5)) if t)
            note = (f"■米国の政策金利: {policy['lo']:.2f}〜{policy['hi']:.2f}%。最後の変更は{d.isoformat()}の{word}({policy['delta']:+.2f}ポイント)。"
                    + (f"米10年債利回りは {y}。" if y else ""))
            if word == "利上げ":
                note += ("FRBは利上げの局面にある。「利下げ期待・緩和期待で上昇」とは、ニュースの本文がそう書いていて、かつ利回りが下がっている時だけ書く。"
                         "物価の鈍化は「追加の利上げへの警戒が和らぐ」かどうかで考え、前月比と前年比、総合とコアを区別する")
            POLICY.update({"last": word, "date": d.isoformat(), "yield_down": down, "note": note})
    rec = [x[1] for x in (feat.get("^N225") or {}).get("recent") or [] if isinstance(x[1], (int, float))]
    if rec and rec[-1]:
        sg, n = (1 if rec[-1] > 0 else -1), 0
        for c in reversed(rec):
            if c * sg <= 0:
                break
            n += 1
        if n < len(rec):   # 手元の日数すべてが同じ向きの時は、何日続いたか分からない
            STREAK.update({"n": n, "dir": sg})


def cut_conflict(sentence):
    """利上げの局面で利回りも下がっていないのに、利下げ・緩和の期待を理由に書いた文か"""
    if POLICY.get("last") != "利上げ" or POLICY.get("yield_down"):
        return False
    m = _CUT.search(sentence or "")
    return bool(m) and not _CUT_OK.search(sentence[m.end():m.end() + 24]) and not re.search(r"もし|仮に|日銀|日本銀行", sentence[:m.start()])


# 2026-12-30: 鉄鋼・非鉄の+4.39%と日経平均の上昇を「中国の需要回復期待」「資材の買い集め報道」で説明したが、
# 元の記事は大豆の輸入の話で、上海株も+0.25%しか動いていなかった。裏付けの記事が無い時は書かせない
CHINA = {}        # {"c1": 上海総合の1日の騰落率}
_CN_CLAIM = re.compile(r"中国[^。、]{0,12}(?:需要|景気|経済)(?!指標|対策)[^。、]{0,8}(?:回復(?!状況|ペース|の持続)|期待|改善|意識)|中国[^。、]{0,14}買い集め|鉄鋼[^。、]{0,8}中国景気")
_CN_NEWS = re.compile(r"需要|景気|刺激策|景況|demand|stimulus|recover|econom|\bPMI\b|factory|growth", re.I)
_CN_FARM = re.compile(r"大豆|穀物|soybean|grain|corn\b|wheat", re.I)
_SH_CAUSE = re.compile(r"上海[^。]{0,12}(?:反発|上昇|続伸)[^。]{0,24}(?:受け|背景|きっかけ|後押し|追い風|波及|誘っ|伝わ)")


def unfounded(sentence):
    """今回の記事に裏付けの無い「中国の需要・景気の期待」や、ほとんど動いていない上海株を理由に書いた文か"""
    t = sentence or ""
    if _SH_CAUSE.search(t) and abs(CHINA.get("c1", 9)) < 0.5:
        return True
    return bool(BODIES and _CN_CLAIM.search(t)) and not any(
        re.search(r"中国|\bChin(?:a|ese)\b|Beijing", b) and _CN_NEWS.search(b) and not _CN_FARM.search(b) for b in BODIES)


def check_policy(chief):
    """チーフの案の、政策金利の向きと合わない記述と、裏付けの無い理由(改訂に渡す)"""
    c = chief if isinstance(chief, dict) else {}
    rows = [("見出し", c.get("headline"))]
    for m, nm in (("us", "米国"), ("jp", "日本")):
        rows.append((f"{nm}の要約", (c.get(m) or {}).get("summary")))
    for m, i, x in _causes(c):
        rows.append((f"{'米国' if m == 'us' else '日本'}の主因{i + 1}「{x.get('title', '')}」", "。".join(
            [x.get("title") or "", x.get("explain") or ""] + [s.get("text") or "" for s in (x.get("chain") or []) if isinstance(s, dict)])))
    rows += [("根本の原因", (c.get("root_cause") or {}).get("summary")), ("短期の見通し", c.get("outlook_short"))]
    out = []
    for where, t in rows:
        bad = next((s for s in re.split(r"。", t or "") if cut_conflict(s)), None)
        if bad:
            out.append({"where": where, "claim": "利下げ期待が株高の理由", "text": bad.strip()[:60],
                        "data": f"FRBの最後の変更は{POLICY['date']}の利上げで、米国債の利回りも下がっていない"})
        bad = next((s for s in re.split(r"。", t or "") if unfounded(s)), None)
        if bad:
            out.append({"where": where, "claim": "中国の需要や上海株が理由", "text": bad.strip()[:60],
                        "data": f"それを書いた記事が無い。上海総合は1日 {CHINA.get('c1', 0):+.2f}%。理由が分からない業種は「報道で確認できない」と書く"})
    return out


def fix_office(text):
    """AIの古い知識による肩書きの誤り(2026-12-24「トランプ前大統領」)。任期は2029-01-20まで"""
    from datetime import date
    return (text or "").replace("トランプ前大統領", "トランプ大統領") if date.today() < date(2029, 1, 20) else (text or "")


_DONE_LAW = re.compile(r"\bsign(?:s|ed)\b|\benacted\b|\bbec(?:omes|ame) law\b|成立(?:した|し、|、|。|$|\s)|署名した|署名し、|署名済|に署名(?:$|[\s。、])", re.I)
_BILL = re.compile(r"法案|規制法|関連法|\bbills?\b|\blaws?\b|legislation|\bact\b", re.I)
_SIGN_PLAN = re.compile(r"\bto sign\b|\bwill sign|['’]ll sign|署名へ|署名する|署名の?(?:意向|方針)", re.I)
_LAW = r"(法案|(?:規制|制限|関連|管理|近代化|強化)法(?!案))"
BODIES = []   # 今回の記事の「見出し 本文」(深掘り分析の文を照らす時に使う)


def fix_bill(text, bodies=None):
    """まだ成立していない法案を「○○法が成立」と書いた文を直す(2026-12-26: 出典は「成立すれば」「署名へ」なのに、
    見出しと通知に「米国の半導体輸出規制法成立」と出た)。
    出典に「署名へ」があり、済んだこととして書いた法案の記事が1本も無い時だけ、署名の予定に直す"""
    bills = [b for b in (BODIES if bodies is None else bodies) if _BILL.search(b)]
    if not text or not any(_SIGN_PLAN.search(b) for b in bills) or any(_DONE_LAW.search(b) for b in bills):
        return text
    law = lambda m: m.group(1).removesuffix("案") + "案"
    out = re.sub(_LAW + r"(?:が|は)成立し、", lambda m: law(m) + "に大統領が署名する方針で、", text)
    out = re.sub(_LAW + r"(?:が|は)成立した(?=。|$)", lambda m: law(m) + "に大統領が署名する方針だ", out)
    out = re.sub(_LAW + r"(?:が|の|は)?成立(?=、|。|$)", lambda m: law(m) + "に大統領が署名へ", out)
    return out.replace("この法律", "この法案") if out != text else text


def fix_streak(sentence):
    """日経平均の「N日続落・N日連続の下落」の日数を、実際の値動きに直す。向きが逆の時は触らない"""
    if not STREAK:
        return sentence
    n, sg = STREAK["n"], STREAK["dir"]

    def rep(m):
        before = sentence[:m.start()]
        i = max(before.rfind(w) for w in ("日経平均", "日本株", "東京株"))
        if i < 0 or i < max(before.rfind(w) for w in ("S&P", "ナスダック", "ダウ", "米国株", "米株", "半導体株は", "TOPIX")):
            return m.group(0)
        if (1 if m.group(2) in ("続伸", "上昇") else -1) != sg or int(m.group(1)) == n:
            return m.group(0)
        return f"{n}日{'続伸' if sg > 0 else '続落'}" if n > 1 else ("上昇" if sg > 0 else "下落")
    sentence = re.sub(r"(\d+)(?:営業)?日(?:連続(?:の|で)?|続けて)?(続落|続伸|下落|上昇)", rep, sentence)
    if n == 1:   # 前の日と逆の向き。2026-12-25: 3日ぶりに反発した日に「日米株は揃って続伸」と書いた
        old, one = ("続伸", "反発") if sg > 0 else ("続落", "反落")
        both = "上昇" if sg > 0 else "下落"
        sentence = re.sub(rf"((?:日米|米日)(?:の)?(?:株|株式市場|両市場)[^、。]{{0,8}}?){old}", rf"\1{both}", sentence)
        sentence = re.sub(rf"((?:日経平均|日本株|東京株)(?:株価)?(?:は|が|も)?){old}", rf"\1{one}", sentence)
    return sentence

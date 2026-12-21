"""見立ての答え合わせ(2026-11-27 Shio「分析の結果を裏で保存し、実際の動きと一致したかを蓄積。理由も考察して今後の分析に活かす」)

流れ(毎回の深掘り分析の中で動く。失敗しても分析は止めない)
1. evaluate: 判定待ちの予想のうち、5営業日たったものを実際の終値(米国はS&P 500指数、日本は日経平均)で採点する。
   その5日間に何が動いたか(金利・VIX・ドル円・原油・業種の上位と下位)もデータで残す
2. reflect: 採点したものについて、なぜ当たった・外れたかをAIが考察し、次に活かす教訓を1文で残す(1回の実行で最大2件)
3. context: 成績・直近の結果・教訓をチーフアナリストに渡し、同じ読み違いを繰り返さないようにする
4. record: 今回のチーフの予想(次の5営業日の方向と根拠)を保存する

採点: 5営業日後の終値の騰落が、もみ合いの幅(ふだんの1日の値動き × √5 × 0.25)を超えて上なら「上昇」、下なら「下落」、
その内側なら「もみ合い」。予想の方向と同じなら的中。保存先は learn/data/track.json(アプリの「答え合わせ」画面が読む)
"""
import json
import math

TRACK_PATH = "learn/data/track.json"
HORIZON = 5            # 何営業日後で採点するか
FLAT_K = 0.25          # もみ合いの幅の係数
MAX_REFLECT = 2        # 1回の実行で考察をAIに頼む数(Geminiの1日の枠のため)
KEEP = 600             # 残す件数(米日で約1年分)
MKTS = {"us": ("^GSPC", "S&P 500"), "jp": ("^N225", "日経平均")}
DIRS = ("上昇", "下落", "もみ合い")

REFLECT_SCHEMA = {"type": "OBJECT", "properties": {
    "kind": {"type": "STRING", "enum": ["根拠どおりに的中", "別の理由で的中", "方向の読み違い", "動きの大きさの読み違い", "想定外の出来事"]},
    "why": {"type": "STRING"}, "missed": {"type": "ARRAY", "items": {"type": "STRING"}}, "lesson": {"type": "STRING"}},
    "required": ["kind", "why", "lesson"]}


def _r(x, nd=2):
    return None if x is None else round(x, nd)


def empty():
    return {"version": 1, "horizon": HORIZON, "items": [], "summary": {}}


def load(get_file):
    """GitHubの learn/data/track.json を読む。ファイルが無ければ空から始める。
    読めない(通信の失敗・壊れた中身)時は None を返し、呼ぶ側は保存しない(2026-12-10: 一時的な失敗で空から始めて保存すると、
    これまでの答え合わせが全部消えるため)"""
    try:
        _, b = get_file(TRACK_PATH)
    except Exception as e:
        print(f"  [WARN] 答え合わせの記録を読めない(今回は採点も保存もしない): {type(e).__name__}")
        return None
    if not b:
        return empty()
    try:
        t = json.loads(b.decode("utf-8"))
    except Exception as e:
        print(f"  [WARN] 答え合わせの記録が壊れている(上書きしない): {type(e).__name__}")
        return None
    if isinstance(t, dict) and isinstance(t.get("items"), list):
        return t
    print("  [WARN] 答え合わせの記録の形が違う(上書きしない)")
    return None


def daily_sd(rows, n=60):
    """直近n日の1日の騰落率(%)のばらつき"""
    v = [x for _, x in rows[-n - 1:]]
    r = [(b / a - 1) * 100 for a, b in zip(v, v[1:]) if a]
    if len(r) < 20:
        return None
    m = sum(r) / len(r)
    return math.sqrt(sum((x - m) ** 2 for x in r) / (len(r) - 1))


def band(sd):
    return _r(FLAT_K * sd * math.sqrt(HORIZON)) if sd else None


def bands(closes):
    return {m: band(daily_sd(closes.get(m) or [])) for m in MKTS}


def classify(ret, b):
    if ret is None or b is None:
        return None
    return "上昇" if ret > b else "下落" if ret < -b else "もみ合い"


def _at(rows, d):
    """d 以前で最も新しい値"""
    v = None
    for day, x in rows:
        if day > d:
            break
        v = x
    return v


def window_facts(rows, names, d0, d1, groups):
    """d0 → d1 の間に何が動いたか(採点の考察の材料)。rows は deep_dive の騰落用の行"""
    def chg(sym, bp=False):
        r = rows.get(sym) or []
        a, b = _at(r, d0), _at(r, d1)
        if a is None or b is None:
            return None
        return _r((b - a) * 100, 0) if bp else _r((b / a - 1) * 100) if a else None
    out = {"S&P 500(SPY)": chg("SPY"), "日経平均": chg("^N225"), "米10年債利回り(bp)": chg("^TNX", True),
           "VIX": chg("^VIX"), "ドル円": chg("JPY=X"), "WTI原油": chg("CL=F"), "ハイイールド債": chg("HYG"),
           "均等加重−時価総額加重": None}
    rsp, spy = chg("RSP"), chg("SPY")
    if rsp is not None and spy is not None:
        out["均等加重−時価総額加重"] = _r(rsp - spy)
    for g, label in (("us", "米国の業種"), ("jp", "日本の業種")):
        xs = [(names.get(s, s), chg(s)) for s in groups.get(g, [])]
        xs = sorted([x for x in xs if x[1] is not None], key=lambda x: -x[1])
        if xs:
            out[label + "(上位)"] = [f"{n} {v:+.2f}%" for n, v in xs[:2]]
            out[label + "(下位)"] = [f"{n} {v:+.2f}%" for n, v in xs[-2:]]
    return {k: v for k, v in out.items() if v is not None}


def evaluate(track, closes, rows, names, groups):
    """判定待ちのうち、HORIZON営業日たったものを採点する。返り値は採点した件数"""
    n = 0
    for it in track["items"]:
        if it.get("status") != "pending":
            continue
        r = closes.get(it["market"]) or []
        days = [d for d, _ in r]
        if it["base_date"] not in days:
            continue
        i = days.index(it["base_date"])
        if len(r) - 1 < i + HORIZON:
            it["remaining"] = i + HORIZON - (len(r) - 1)
            continue
        base, end = r[i][1], r[i + HORIZON][1]
        ret5 = (end / base - 1) * 100
        if it.get("band") is None:   # 保存の時に幅を出せなかった(終値が短かった)時は、基準日までの終値で出し直す(2026-12-10 の点検)
            it["band"] = band(daily_sd(r[:i + 1]))
            if it["band"] is None:
                continue
        it.update({"status": "evaluated", "eval_date": r[i + HORIZON][0], "ret1": _r((r[i + 1][1] / base - 1) * 100),
                   "ret5": _r(ret5), "end_close": _r(end), "actual": classify(ret5, it.get("band"))})
        it["hit"] = it["actual"] == it["dir"]
        rg = it.get("range") or {}
        if rg.get("p68") is not None:   # 値幅の予想: 5営業日後の騰落が予想した幅に入ったか
            it["range_hit"] = abs(ret5) <= rg["p68"]
            it["range90_hit"] = abs(ret5) <= rg["p90"]
        if it.get("ai_dir"):
            it["ai_hit"] = it["actual"] == it["ai_dir"]
        pr = it.get("prior") or {}
        if pr.get("上昇") is not None:
            it["prior_hit"] = it["actual"] == max(DIRS, key=lambda k: pr.get(k, 0))
        cy = it.get("carry") or {}
        if cy.get("dir"):   # 前夜の米国の持ち越し分だけで答えた場合
            it["carry_hit"] = it["actual"] == cy["dir"]
        it["facts"] = window_facts(rows, names, it["base_date"], it["eval_date"], groups)
        it.pop("remaining", None)
        n += 1
    # 比べる基準(勢いがそのまま続くと答えた場合)のために、基準日までの5日の騰落を残す。前からある採点済みにも足す
    for it in track["items"]:
        if it.get("status") != "evaluated" or it.get("prev5") is not None:
            continue
        r = closes.get(it["market"]) or []
        days = [d for d, _ in r]
        if it["base_date"] in days:
            i = days.index(it["base_date"])
            if i >= HORIZON and r[i - HORIZON][1]:
                it["prev5"] = _r((r[i][1] / r[i - HORIZON][1] - 1) * 100)
    return n


# 2026-12-08 的中 0/4 を受けて追加。過去の同じ形の相場で、5営業日後が上昇・下落・もみ合いのどれになったかの割合(%)と件数。
# Yahoo の 2001〜2026年の日次終値から計算。形 = 直前5日の騰落の大きさ(ふだんの値動きで割った z が -1 未満・±1以内・+1 超)
# × 200日平均の上か下か。もみ合いはどの形でも最も少なく、直前の動きを追う予想は20年で約35%しか当たらなかった
PRIOR = {
    "us": {"down/above": (56, 30, 13, 440), "down/below": (51, 31, 18, 289), "mid/above": (46, 30, 24, 3427),
           "mid/below": (46, 33, 21, 885), "up/above": (47, 29, 24, 834), "up/below": (36, 34, 30, 148)},
    "jp": {"down/above": (50, 37, 13, 336), "down/below": (52, 32, 16, 424), "mid/above": (42, 36, 22, 2650),
           "mid/below": (45, 33, 22, 1445), "up/above": (47, 32, 21, 773), "up/below": (42, 38, 20, 221)},
}
# 2026-12-10 25年の前向きの検証(毎年その年より前だけで学んで当てる、2008〜2026年)。方向はどんな指標(VIX・金利・ドル円・
# 200日平均からの距離・他の市場・曜日・月末)を組み合わせても「いつも上昇」を超えなかった。動く大きさ(値幅)は当たる
BENCH = {"us": {"dir": 45.4, "always_up": 46.7, "range68": 68.3, "range90": 89.4, "miss5": 22.5},
         "jp": {"dir": 42.8, "always_up": 43.5, "range68": 69.4, "range90": 89.5, "miss5": 25.8}}
# 値幅の予想: ふだんの値動き = (直近60日の1日のばらつき + VIX÷√252) ÷ 2。その √5 倍 × 係数が、約7割・約9割が入る幅。
# 係数は 2001〜2026年の実際の5営業日の騰落から(VIX が無い時は60日のばらつきだけの係数)
RANGE_K = {"us": {"mix": (0.809, 1.355), "sd": (0.923, 1.604)}, "jp": {"mix": (0.997, 1.706), "sd": (0.96, 1.712)}}
# 2026-12-15 Shio「夜の米国が大きく下げた翌日の日本株は、その下げに大きく影響を受ける」の検証(2008〜2026年、毎年その年より前だけで
# 学んで当てる)。日本の予想は朝8時に前の日の日本の終値から出すので、その後に終わった米国の取引は分かっているが、日経平均にはまだ入っていない。
# 持ち越し分の目安 = CARRY_BETA × 前夜のS&P 500。これがもみ合いの幅を超えたらその向きを答えると、5日後の的中が「いつも上昇」の43.5%から
# 46.8%に上がり、19年中17年で上回った(重なりの無い5日おきの検定で p<0.005)。米国が大きく下げた夜の後は5日後に下落が59%、
# 大きく上げた夜の後は上昇が59%。翌日だけの上げ下げは前夜の米国の向きで66%当たる(いつも上げは53%)。係数は2008年以降で約0.6
CARRY_BETA = 0.6
# 2026-12-21 シカゴの日経平均先物(CME、円建て NIY=F)の検証(research/carry/README.md)。朝8時の時点で、前の日の日本の終値より後に
# 終わった先物の最後の値(米国時間16時)と日経平均の終値の差(先物の乖離)は、米国の夜の動き・為替・日本時間の夜の材料をまとめて映す。
# 翌日の日経平均の上げ下げを、先物の乖離の向きで答えると 78.3% 当たる(2008〜2026年 4628日。S&P 500 の向きは 66.2%)。
# 2016年以降・2021年以降・2024年以降も約78〜79%。乖離が大きいほどよく当たる(下の表)。
# 5営業日後(上昇/下落/もみ合い)も、乖離がもみ合いの幅を下回ったら下落、それ以外は上昇と答えると 53.2%
# (S&P 500 × 0.6 の持ち越しのルール 47.0%、いつも上昇 43.5%)。19年すべてで持ち越しのルールを上回った
FUT_SYM = "NIY=F"
FUT_HIT = ((0.25, 59), (0.5, 67), (1.0, 79), (2.0, 90), (99.0, 96))   # 乖離の大きさ(%)の上限 → 翌日の向きの的中率(%)
FUT_HIT_ALL = 78
AI_BONUS = {"高": 15, "中": 10, "低": 5}   # AIの見立てに足す点(%ポイント)。統計の差を覆すには強い確信が要る
SHAPE_WORD = {"down": "直前5日に大きく下げた", "mid": "直前5日の動きはふだんの範囲", "up": "直前5日に大きく上げた"}


def shape(market, closes):
    """今の相場の形(PRIOR の鍵)と説明。データが足りなければ None"""
    r = closes.get(market) or []
    sd = daily_sd(r)
    if not sd or len(r) < 200 or not r[-1 - HORIZON][1]:
        return None
    prev5 = (r[-1][1] / r[-1 - HORIZON][1] - 1) * 100
    z = prev5 / (sd * math.sqrt(HORIZON))
    ma = sum(x for _, x in r[-200:]) / 200
    zk = "down" if z < -1 else "up" if z > 1 else "mid"
    pos = "above" if r[-1][1] >= ma else "below"
    return {"key": f"{zk}/{pos}", "prev5": _r(prev5), "z": _r(z),
            "text": f"{SHAPE_WORD[zk]}({prev5:+.1f}%)・200日平均より{'上' if pos == 'above' else '下'}"}


def prior(market, closes):
    """過去の同じ形の相場での割合 {"上昇": %, "下落": %, "もみ合い": %, "n": 件数, "shape": 説明}"""
    sh = shape(market, closes)
    if not sh:
        return None
    u, d, f, n = PRIOR[market][sh["key"]]
    return {"上昇": u, "下落": d, "もみ合い": f, "n": n, "shape": sh["text"], "key": sh["key"]}


def _vix_at(closes, day):
    """day 以前で最新の VIX(日本は朝に動くので、その時点で分かっている米国の前の日の値になる)"""
    v = None
    for d, x in closes.get("vix") or []:
        if d > day:
            break
        if x:
            v = x
    return v


def vol_range(market, closes):
    """次の5営業日の値幅の予想。{"p68": ±%, "p90": ±%, "lo","hi","lo90","hi90": 指数の値, "how": 計算のしかた}。データが足りなければ None"""
    r = closes.get(market) or []
    sd = daily_sd(r)
    if not sd or not r:
        return None
    vx = _vix_at(closes, r[-1][0])
    how = "mix" if vx else "sd"
    s = (sd + vx / math.sqrt(252)) / 2 if vx else sd
    k68, k90 = RANGE_K[market][how]
    w68, w90 = k68 * s * math.sqrt(HORIZON), k90 * s * math.sqrt(HORIZON)
    c = r[-1][1]
    return {"p68": _r(w68), "p90": _r(w90), "lo": _r(c * (1 - w68 / 100), 0), "hi": _r(c * (1 + w68 / 100), 0),
            "lo90": _r(c * (1 - w90 / 100), 0), "hi90": _r(c * (1 + w90 / 100), 0), "how": how}


def fut_hit(gap):
    """先物の乖離の大きさから、過去の翌日の向きの的中率(%)"""
    return next(p for lim, p in FUT_HIT if abs(gap) < lim)


def fut_gap(closes):
    """シカゴの日経平均先物と、日経平均の最後の終値の差(%)。closes["fut"] = (先物の時刻 ISO(UTC), 値)。
    先物の時刻が日経平均の最後の終値の日の引け(15:30 JST = 06:30 UTC)より後の時だけ。無ければ None"""
    jp, fu = closes.get("jp") or [], closes.get("fut")
    if not jp or not fu or not fu[1] or not jp[-1][1]:
        return None
    t, v = fu
    if str(t) < f"{jp[-1][0]}T06:30":
        return None
    gap = (v / jp[-1][1] - 1) * 100
    return {"base_date": jp[-1][0], "base_close": _r(jp[-1][1]), "fut": _r(v, 0), "fut_time": t, "gap": _r(gap),
            "dir": "上昇" if gap > 0 else "下落", "hist": fut_hit(gap)}


def carry(closes):
    """前夜の米国から日本へ持ち越す分の目安。2026-12-21 からはシカゴの日経平均先物の乖離(取れない時は S&P 500 × CARRY_BETA)。
    {"us_date", "spx": %, "exp": %, "band": もみ合いの幅 %, "dir": 幅を下回れば下落・上回れば上昇(先物の時は幅の内側も上昇), "how"}。
    データが無ければ None"""
    jp, us = closes.get("jp") or [], closes.get("us") or []
    if not jp:
        return None
    d = jp[-1][0]
    before = [v for t, v in us if t < d and v]
    after = [(t, v) for t, v in us if t >= d and v]
    bd = band(daily_sd(jp))
    if not bd:
        return None
    spx = (after[-1][1] / before[-1] - 1) * 100 if before and after else None
    fg = fut_gap(closes)
    if fg:   # 先物の乖離: 下回れば下落、それ以外は上昇(検証で 53.2%)
        return {"us_date": after[-1][0] if after else None, "spx": _r(spx), "exp": fg["gap"], "band": bd, "how": "fut",
                "fut": fg["fut"], "dir": "下落" if fg["gap"] < -bd else "上昇"}
    if spx is None:
        return None
    exp = CARRY_BETA * spx
    return {"us_date": after[-1][0], "spx": _r(spx), "exp": _r(exp), "band": bd, "how": "spx",
            "dir": "下落" if exp < -bd else "上昇" if exp > bd else None}


def carry_line(closes):
    """チーフに渡す、前夜の米国の持ち越し分の文"""
    cy = carry(closes)
    if not cy:
        return ""
    last = (closes.get('jp') or [['']])[-1][0]
    if cy.get("how") == "fut":
        s = (f"- 日経平均: 最後の終値({last})の後、シカゴの日経平均先物は {cy['fut']:,.0f}円で、日経平均の終値より {cy['exp']:+.2f}%"
             + (f"(その間の米国 {cy['us_date']} のS&P 500は{cy['spx']:+.2f}%)" if cy.get("spx") is not None else "")
             + f"。もみ合いの幅は ±{cy['band']}%。過去19年の検証では、先物の乖離の向きで翌日の日経平均の上げ下げが約{fut_hit(cy['exp'])}%当たり、"
             f"5営業日後も乖離が幅を下回った時は下落・それ以外は上昇と答えると的中が最も高い。日本の予想は「{cy['dir']}」にする。")
        return s
    s = (f"- 日経平均: 最後の終値({last})の後に終わった米国の取引({cy['us_date']})でS&P 500は{cy['spx']:+.2f}%。"
         f"日本への持ち越し分の目安は {cy['exp']:+.2f}%(S&P 500 × {CARRY_BETA}。日経平均にはまだ入っていない)。もみ合いの幅は ±{cy['band']}%。")
    if cy["dir"]:
        s += (f"持ち越し分が幅を超えているので、日本の予想は「{cy['dir']}」にする(過去19年の検証で、この時の5日後は{cy['dir']}が約6割)。")
    return s


def blend(ai_dir, conf, pr):
    """AIの見立てと統計を合わせた最終の予想。統計の割合にAIの方向へ確信度に応じた点を足し、いちばん高いものを選ぶ"""
    if not pr:
        return ai_dir
    sc = {k: pr[k] + (AI_BONUS.get(conf, 10) if k == ai_dir else 0) for k in DIRS}
    return max(DIRS, key=lambda k: (sc[k], k == ai_dir))


def prior_lines(closes):
    """チーフに渡す、過去の同じ形の相場の統計"""
    out = []
    for m, (_, nm) in MKTS.items():
        p = prior(m, closes)
        if p:
            out.append(f"- {nm}: 今は「{p['shape']}」。過去の同じ形 {p['n']}回で、5営業日後は上昇 {p['上昇']}%・下落 {p['下落']}%・もみ合い {p['もみ合い']}%")
        v = vol_range(m, closes)
        if v:
            out.append(f"  {nm}の次の5営業日の値幅の目安: 約7割の確率で ±{v['p68']}%以内、約9割で ±{v['p90']}%以内(ふだんの値動きとVIXから)")
    cl = carry_line(closes)
    if cl:
        out.append(cl)
    if not out:
        return ""
    return ("■過去25年の同じ形の相場での5営業日後(統計。予想の出発点にする)\n" + "\n".join(out) +
            "\n使い方: もみ合いはどの形でも最も少ない(約2割)。直前5日の動きがそのまま続くと答える予想は20年で約35%しか当たっていない。"
            "25年の検証では、どんな指標を組み合わせても方向の的中は約45%が上限だった。動く大きさ(値幅)は当たる。"
            "大きく下げた後は戻ることが多い。上昇以外を答えるのは、統計の差を覆す強い材料がある時だけにする。"
            "最終の予想は、あなたの方向と確信度をこの統計と合わせてプログラムが決める")


def adjust(res, closes):
    """チーフの予想を統計で補正する。元の方向は ai_dir に残す(同じ結果に2回かけない)"""
    c = ((res.get("ai") or {}).get("chief") or {})
    fc = c.get("forecast") or {}
    for m in MKTS:
        f = fc.get(m)
        if not isinstance(f, dict) or f.get("dir") not in DIRS or f.get("ai_dir"):
            continue
        pr = prior(m, closes)
        rg = vol_range(m, closes)
        if rg:
            f["range"] = rg
        f["ai_dir"] = f["dir"]
        if pr:
            f["prior"] = {k: pr[k] for k in DIRS + ("n", "shape")}
            f["dir"] = blend(f["dir"], c.get("confidence", "中"), pr)
        cy = carry(closes) if m == "jp" else None
        if cy:   # 2026-12-15: 前夜の米国の持ち越し分が幅を超えたら、日本はその向き。2026-12-21 から先物の乖離で決める(FUT_SYM の説明)
            f["carry"] = cy
            if cy["dir"]:
                f["dir"] = cy["dir"]


def _reflect_prompt(it):
    nm = MKTS[it["market"]][1]
    return f"""あなたは株式アナリストのチームの振り返り担当。過去の見立てを、実際の値動きのデータと照らして振り返る。
推測で数字を作らない。数字は下の『その5営業日に動いたもの』と『結果』にあるものだけを使う。日本語で簡潔に。

■見立て({it['made'][:10]}、{nm}、{it['base_date']}の終値から{HORIZON}営業日)
予想: {it['dir']}(もみ合いの幅 ±{it.get('band')}%) 確信度: {it.get('confidence', '')}
根拠: {it.get('reason', '')}
その日の見出し: {it.get('headline', '')}
その日の根本の原因: {it.get('root', '')}

■結果
{it['eval_date']}の終値まで {it['ret5']:+.2f}%(翌日 {it.get('ret1', 0):+.2f}%) → 実際は「{it['actual']}」、判定: {'的中' if it['hit'] else '外れ'}

■その5営業日に動いたもの(%、利回りはbp)
{json.dumps(it.get('facts', {}), ensure_ascii=False)}

出力(JSON):
- kind: 根拠どおりに的中 / 別の理由で的中 / 方向の読み違い / 動きの大きさの読み違い(方向は合っていたが幅を読み違えた・もみ合いと読んだが動いた等) / 想定外の出来事
- why: なぜその結果になったか(2〜3文)。根拠に挙げた要因が実際に効いたか、効かなかったなら何が値動きを決めたかをデータで示す
- missed: 見落としていた点(0〜3個、各30字以内。的中なら空でよい)
- lesson: 次の分析で使う教訓を1文(60字以内)。「〜の時は〜を重く見る」のように、次に同じ状況が来た時に使える形で。一般論で終わらせない"""


def fallback_reason(it):
    """AIが使えない時の、データだけの振り返り"""
    f = it.get("facts", {})
    parts = [f"{k} {v:+}" for k, v in f.items() if isinstance(v, (int, float))][:5]
    return ("その5営業日の動き: " + "、".join(parts) + "。") if parts else ""


def reflect(track, ask, limit=MAX_REFLECT):
    """採点済みで考察の無いものを、新しい順に最大 limit 件考察する。AIが失敗したら次の実行に回す"""
    todo = [it for it in track["items"] if it.get("status") == "evaluated" and not it.get("reflection")]
    done = 0
    for it in sorted(todo, key=lambda x: x["eval_date"], reverse=True)[:limit]:
        try:
            r = ask(_reflect_prompt(it), REFLECT_SCHEMA, f"答え合わせの考察 {it['market']} {it['base_date']}")
        except Exception as e:
            print(f"  [WARN] 答え合わせの考察に失敗({type(e).__name__})。次の実行でやり直す")
            it["reflection_fallback"] = fallback_reason(it)
            break   # 枠が尽きている可能性が高いので、残りも次に回す
        it["reflection"] = {"kind": str(r.get("kind", ""))[:20], "why": str(r.get("why", ""))[:400],
                            "missed": [str(x)[:60] for x in (r.get("missed") or [])[:3]], "lesson": str(r.get("lesson", ""))[:120]}
        it.pop("reflection_fallback", None)
        done += 1
    return done


def record(track, res, closes, bnds):
    """今回のチーフの予想を保存する。同じ市場・同じ基準日の判定待ちは新しい方で置き換える。
    AIの見解を前回から使い回した時(reused_from)は、その日に保存済みなので保存しない"""
    ai = res.get("ai") or {}
    c = ai.get("chief") or {}
    fc = c.get("forecast") or {}
    if not ai.get("ok") or ai.get("reused_from") or not fc:
        return 0
    n = 0
    for m in MKTS:
        f = fc.get(m) or {}
        d = (res.get("asof") or {}).get(m)
        r = closes.get(m) or []
        if f.get("dir") not in DIRS or not d or not r or r[-1][0] != d:
            continue
        key = f"{m}:{d}"
        old = next((x for x in track["items"] if x.get("id") == key), None)
        if old and old.get("status") != "pending":
            continue
        it = {"id": key, "market": m, "base_date": d, "base_close": _r(r[-1][1]), "made": res.get("updated", ""),
              "dir": f["dir"], "ai_dir": f.get("ai_dir", f["dir"]), "prior": f.get("prior"), "carry": f.get("carry"), "range": f.get("range") or vol_range(m, closes), "reason": f.get("reason", ""), "confidence": c.get("confidence", ""), "band": bnds.get(m),
              "headline": c.get("headline", ""), "root": (c.get("root_cause") or {}).get("summary", ""), "status": "pending"}
        if old:
            old.clear()
            old.update(it)
        else:
            track["items"].append(it)
        n += 1
    track["items"] = sorted(track["items"], key=lambda x: (x["base_date"], x["market"]))[-KEEP:]
    return n


def record_day(track, closes, made):
    """今日の日経平均の向き(前の日の終値から、今日の終値が上か下か)を先物の乖離で予想して保存する。朝の実行(日本の取引の前)だけ呼ぶ"""
    fg = fut_gap(closes)
    if not fg:
        return 0
    days = track.setdefault("days", [])
    key = f"jpday:{fg['base_date']}"
    old = next((x for x in days if x.get("id") == key), None)
    if old and old.get("status") != "pending":
        return 0
    it = dict(fg, id=key, made=made, status="pending")
    if old:
        old.clear()
        old.update(it)
    else:
        days.append(it)
    track["days"] = sorted(days, key=lambda x: x["base_date"])[-KEEP:]
    return 1


def evaluate_days(track, closes):
    """今日の向きの予想を、次の日経平均の終値で採点する"""
    r = closes.get("jp") or []
    ds = [d for d, _ in r]
    n = 0
    for it in track.get("days") or []:
        if it.get("status") != "pending" or it["base_date"] not in ds:
            continue
        i = ds.index(it["base_date"])
        if i + 1 >= len(r):
            continue
        ret = (r[i + 1][1] / r[i][1] - 1) * 100
        it.update({"status": "evaluated", "eval_date": r[i + 1][0], "ret1": _r(ret), "close1": _r(r[i + 1][1]),
                   "actual": "上昇" if ret > 0 else "下落", "hit": (ret > 0) == (it["gap"] > 0),
                   "gap_err": _r(ret - it["gap"])})
        n += 1
    return n


def day_summary(track):
    ev = [x for x in track.get("days") or [] if x.get("status") == "evaluated"]
    h = sum(1 for x in ev if x.get("hit"))
    big = [x for x in ev if abs(x["gap"]) >= 1]
    pend = [x for x in track.get("days") or [] if x.get("status") == "pending"]
    return {"n": len(ev), "hit": h, "pct": round(100 * h / len(ev)) if ev else None,
            "big": {"n": len(big), "hit": sum(1 for x in big if x.get("hit"))}, "hist": FUT_HIT_ALL,
            "latest": pend[-1] if pend else None, "recent": ev[-10:][::-1]}


def baseline(ev):
    """比べる基準(2026-11-30 空想の相場の試験で追加)。もみ合いの幅が狭いので、考えずに毎回「上昇」と答えても4割ほど当たる。
    予想の的中率がこれを上回って初めて、見立てに意味があると言える。
    always_up: 毎回「上昇」、majority: 採点済みでいちばん多かった結果を毎回、momentum: 直前5日の動きがそのまま続くと答えた場合"""
    if not ev:
        return {}
    cnt = {k: sum(1 for x in ev if x.get("actual") == k) for k in DIRS}
    top = max(DIRS, key=lambda k: cnt[k])
    pct = lambda h, n: round(100 * h / n) if n else None   # noqa: E731
    mo = [x for x in ev if x.get("prev5") is not None and x.get("band") is not None]
    mh = sum(1 for x in mo if classify(x["prev5"], x["band"]) == x.get("actual"))
    hit = sum(1 for x in ev if x.get("hit"))
    out = {"always_up": {"n": len(ev), "hit": cnt["上昇"], "pct": pct(cnt["上昇"], len(ev))},
           "majority": {"dir": top, "n": len(ev), "hit": cnt[top], "pct": pct(cnt[top], len(ev))},
           "momentum": {"n": len(mo), "hit": mh, "pct": pct(mh, len(mo))},
           "actual": cnt}
    out["edge"] = pct(hit, len(ev)) - out["majority"]["pct"]   # 予想の的中率 − いちばん多い結果を答え続けた場合(ポイント)
    return out


def summary(track):
    ev = [x for x in track["items"] if x.get("status") == "evaluated"]

    def rate(xs):
        return {"n": len(xs), "hit": sum(1 for x in xs if x.get("hit")),
                "pct": round(100 * sum(1 for x in xs if x.get("hit")) / len(xs)) if xs else None}
    out = {"all": rate(ev), "recent20": rate(ev[-20:]),
           "by_market": {m: rate([x for x in ev if x["market"] == m]) for m in MKTS},
           "by_conf": {k: rate([x for x in ev if x.get("confidence") == k]) for k in ("高", "中", "低")},
           "by_dir": {k: rate([x for x in ev if x.get("dir") == k]) for k in DIRS},
           "pending": sum(1 for x in track["items"] if x.get("status") == "pending")}
    kinds = {}
    for x in ev:
        k = (x.get("reflection") or {}).get("kind")
        if k:
            kinds[k] = kinds.get(k, 0) + 1
    out["baseline"] = baseline(ev)
    for k, f in (("ai_only", "ai_hit"), ("prior_only", "prior_hit"), ("carry_only", "carry_hit")):   # 補正前のAIだけ・統計だけで答えた場合の成績
        xs = [x for x in ev if f in x]
        h = sum(1 for x in xs if x[f])
        out[k] = {"n": len(xs), "hit": h, "pct": round(100 * h / len(xs)) if xs else None}
    for k, f in (("range", "range_hit"), ("range90", "range90_hit")):
        xs = [x for x in ev if f in x]
        h = sum(1 for x in xs if x[f])
        out[k] = {"n": len(xs), "hit": h, "pct": round(100 * h / len(xs)) if xs else None}
    out["bench"] = BENCH
    out["day"] = day_summary(track)
    out["kinds"] = kinds
    seen, lessons = set(), []
    for x in sorted(ev, key=lambda x: x["eval_date"], reverse=True):
        ls = (x.get("reflection") or {}).get("lesson")
        if ls and ls not in seen:
            seen.add(ls)
            lessons.append({"lesson": ls, "date": x["base_date"], "market": x["market"], "hit": x.get("hit"),
                            "kind": x["reflection"].get("kind")})
        if len(lessons) >= 8:
            break
    out["lessons"] = lessons
    track["summary"] = out
    return out


def context(track, bnds):
    """チーフアナリストに渡す文。成績・直近の結果・教訓と、今回のもみ合いの幅"""
    s = track.get("summary") or summary(track)
    lines = [f"■予想の採点のしかた: {HORIZON}営業日後の終値(米国はS&P 500、日本は日経平均)で採点する。"
             f"もみ合いの幅は米国 ±{bnds.get('us')}%、日本 ±{bnds.get('jp')}%(この範囲内なら「もみ合い」が正解)"]
    a = s.get("all") or {}
    if a.get("n"):
        bm, bc = s["by_market"], s["by_conf"]
        lines.append("■過去の見立ての答え合わせ(これまでの成績)")
        lines.append(f"全体 {a['hit']}/{a['n']}(米国 {bm['us']['hit']}/{bm['us']['n']}、日本 {bm['jp']['hit']}/{bm['jp']['n']})。"
                     + "確信度別: " + "、".join(f"{k} {v['hit']}/{v['n']}" for k, v in bc.items() if v["n"])
                     + "。予想の方向別: " + "、".join(f"{k} {v['hit']}/{v['n']}" for k, v in s["by_dir"].items() if v["n"]))
        b = s.get("baseline") or {}
        if b.get("majority") and a["n"] >= 10:
            mo = b.get("momentum") or {}
            lines.append(f"比べる基準: 毎回「上昇」と答えた場合 {b['always_up']['hit']}/{b['always_up']['n']}、"
                         f"直前5日の動きが続くと答えた場合 {mo.get('hit')}/{mo.get('n')}。実際の結果の内訳 "
                         + "、".join(f"{k} {v}" for k, v in (b.get("actual") or {}).items())
                         + ("。予想の的中が基準を下回っている。方向は、データの裏付けが強い時だけ基準と違う答えにする"
                            if (b.get("edge") or 0) < 0 else "。予想は基準を上回っている。当たっている根拠の型を続ける"))
        ev = [x for x in track["items"] if x.get("status") == "evaluated"][-6:]
        lines.append("直近の結果:")
        for x in reversed(ev):
            rf = x.get("reflection") or {}
            lines.append(f"- {x['base_date']} {MKTS[x['market']][1]}: 予想「{x['dir']}」→ 実際「{x['actual']}」"
                         f"({'的中' if x['hit'] else '外れ'})。{rf.get('why') or x.get('reflection_fallback', '')}")
        if s.get("lessons"):
            lines.append("これまでの教訓(新しい順。今回の状況に当てはまるものは必ず考慮する):")
            lines += [f"- {l['lesson']}" for l in s["lessons"]]
        lines.append("同じ読み違いを繰り返さないこと。forecast の reason では、関係する教訓をどう考慮したかを1文入れる。"
                     "過去の成績の数字は本文に書かない。")
    return "\n".join(lines)


def numbers(bnds, closes=None):
    """チーフの文中で使ってよい数字(もみ合いの幅と値幅の目安)"""
    out = {abs(v) for v in bnds.values() if isinstance(v, (int, float))}
    for m in MKTS:
        v = vol_range(m, closes or {})
        if v:
            out |= {v["p68"], v["p90"]}
    return out

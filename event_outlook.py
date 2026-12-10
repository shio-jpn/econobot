"""経済指標の発表の見立て(2026-12-04 Shio「毎月の雇用統計などの指数の予想をもとに分析を重ね、株価がどうなるかを予想して
それらの欄に追記」)

「今後の予定」の米国の主な指標(雇用統計・CPI・PPIなど)ごとに、次の段を重ねて株価の見立てを作る。AIは使わない(Geminiの枠のため)。
1. 今の局面: 市場がいま「インフレ・金利」と「景気」のどちらを心配しているか(コアPCE物価・米10年債利回りの水準と1か月の変化・
   失業率の上がり方・雇用者数の伸び)
2. 前回と流れ: FREDの公式の統計(前回の値・直近3か月の平均・先に出る指標 = 新規失業保険申請・原油)
3. 市場予想: 予想の一覧(ForexFactoryの公開の予定表。取れない日は無し)と、報道の記事に書かれた予想
4. 上振れ・下振れの見込み: 流れと先に出る指標を市場予想と比べる
5. 結果ごとの株価の動き(局面によって逆になる: 強い雇用統計は、景気の心配がある局面では株に追い風、
   インフレ・金利の心配がある局面では利下げが遠のくため逆風)
6. 見立て: 4と5を合わせた株価の方向と確度
7. 答え合わせ: 発表の後、発表日の S&P 500(日本の予定は日経平均)の動きを記録し、見立てと比べる(記録は news.json の event_log に積む)

2026-12-04 Shio「日本の指標(日銀会合など)も追加。発表の1週間前くらいからでよい(毎日は不要)。シンプルに。ニュースではなく『この先』に」
→ 日銀会合・FOMC(公式の日程ページ)と日本の消費者物価(全国・東京都区部)を加え、見立ては発表の7日前から出す。
"""
import json
import math
import re
import urllib.request
from datetime import date, datetime, timedelta, timezone

_JST = timezone(timedelta(hours=9))

FF_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"
BOJ_URL = "https://www.boj.or.jp/mopo/mpmsche_minu/index.htm"
FOMC_URL = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
LOG_KEEP = 120          # 答え合わせの記録を残す件数(主な指標で約2年分)
WINDOW = 7              # 発表の何日前から見立てを出すか

# 予定の名前(公式の発表予定の日本語名) → 種類・重さ・予想の一覧の項目(英語名, 日本語名, 単位)
EVENTS = {
    "米雇用統計": {"kind": "jobs", "w": 3, "ff": [("Non-Farm Employment Change", "雇用者数の増減", "k"),
                                                ("Unemployment Rate", "失業率", "lv"), ("Average Hourly Earnings m/m", "平均時給(前月比)", "%")]},
    "米消費者物価指数(CPI)": {"kind": "price", "w": 3, "ff": [("Core CPI m/m", "コアCPI(前月比)", "%"), ("CPI m/m", "CPI(前月比)", "%"),
                                                         ("CPI y/y", "CPI(前年比)", "%")]},
    "米生産者物価指数(PPI)": {"kind": "price", "w": 2, "ff": [("Core PPI m/m", "コアPPI(前月比)", "%"), ("PPI m/m", "PPI(前月比)", "%")]},
    "米求人件数(JOLTS)": {"kind": "jobs", "w": 2, "ff": [("JOLTS Job Openings", "求人件数", "M")]},
    "米雇用コスト指数": {"kind": "price", "w": 2, "ff": [("Employment Cost Index q/q", "雇用コスト(前期比)", "%")]},
    "米輸出入物価": {"kind": "price", "w": 1, "ff": [("Import Prices m/m", "輸入物価(前月比)", "%")]},
    "米実質賃金": {"kind": "minor", "w": 1, "ff": []},
    "米労働生産性": {"kind": "minor", "w": 1, "ff": [("Prelim Nonfarm Productivity q/q", "労働生産性(前期比)", "%"),
                                                 ("Prelim Unit Labor Costs q/q", "単位労働コスト(前期比)", "%")]},
    "FOMC(米国の金融政策)": {"kind": "fed", "w": 3, "ff": [("Federal Funds Rate", "政策金利", "lv")]},
    "日銀の金融政策決定会合": {"kind": "boj", "w": 3, "mkt": "jp", "ff": [("BOJ Policy Rate", "政策金利", "lv")]},
    "日本の消費者物価(全国)": {"kind": "jp_price", "w": 2, "mkt": "jp", "ff": [("National Core CPI y/y", "コアCPI(前年比)", "%")]},
    "日本の消費者物価(東京都区部)": {"kind": "jp_price", "w": 2, "mkt": "jp", "ff": [("Tokyo Core CPI y/y", "コアCPI(前年比)", "%")]},
}
MKT_INDEX = {"us": "S&P 500", "jp": "日経平均"}
REGIME_NAME = {"inflation": "インフレ・金利が心配な局面", "growth": "景気が心配な局面",
               "both": "インフレと景気の両方が心配な局面", "normal": "大きな心配の少ない局面"}


_MONTHS = {m: i + 1 for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july",
                                          "august", "september", "october", "november", "december"])}


def parse_boj(html_text):
    """日銀の「金融政策決定会合の運営」のページから、会合の2日目(結果の公表日)の一覧"""
    t = re.sub(r"<[^>]+>", " ", html_text or "")
    t = re.sub(r"\s+", " ", t.replace("&nbsp;", " "))
    out = []
    parts = re.split(r"(\d{4})年\s*表", t)
    for i in range(1, len(parts) - 1, 2):
        y = int(parts[i])
        # 月をまたぐ会合(例「4月30日（水）・5月1日（木）」)も読む(2026-12-10 の点検で、2つ目の月を読めず落ちていた)
        for m, d1, m2, d2 in re.findall(r"(\d{1,2})月\s*(\d{1,2})日\s*[（(].[）)]\s*・\s*(?:(\d{1,2})月\s*)?(\d{1,2})日\s*[（(].[）)]", parts[i + 1]):
            mo = int(m2) if m2 else int(m) + (1 if int(d2) < int(d1) else 0)
            yy = y + (1 if mo > 12 else 0)
            mo = mo - 12 if mo > 12 else mo
            try:
                day = date(yy, mo, int(d2))
            except ValueError:
                continue
            if int(d2) == int(d1) + 1 or int(d2) == 1:
                out.append(day.isoformat())
    return sorted(set(out))


def parse_fomc(html_text):
    """FRBの「FOMCの日程」のページから、会合の最終日(結果の公表日。米国の日付)の一覧"""
    out = []
    parts = re.split(r"(\d{4}) FOMC Meetings", html_text or "")
    for i in range(1, len(parts) - 1, 2):
        y = int(parts[i])
        for mon, dd, note in re.findall(r"<strong>([A-Za-z/]+)</strong></div>\s*<div[^>]*fomc-meeting__date[^>]*>\s*(\d{1,2}(?:-\d{1,2})?)\s*(\*?\s*(?:\([^)]*\))?)", parts[i + 1]):
            if "notation" in note.lower() or "unscheduled" in note.lower():
                continue
            ms = mon.lower().split("/")
            last = dd.split("-")[-1]
            mname = ms[-1] if len(ms) > 1 and "-" in dd and int(last) < int(dd.split("-")[0]) else ms[0]
            mm = next((v for k, v in _MONTHS.items() if k.startswith(mname[:3])), None)
            if not mm:
                continue
            try:
                out.append(date(y, mm, int(last)).isoformat())
            except ValueError:
                pass
    return sorted(set(out))


def _fri_of_week(d):
    """d を含む週(月〜日)の金曜"""
    return d - timedelta(days=d.weekday()) + timedelta(days=4)


def jp_cpi_dates(today, months=2):
    """総務省の公表の原則: 全国は毎月19日を含む週の金曜、東京都区部は26日を含む週の金曜(祝日などでずれることがある)"""
    out = []
    for k in range(months):
        y, m = today.year + (today.month - 1 + k) // 12, (today.month - 1 + k) % 12 + 1
        out.append({"date": _fri_of_week(date(y, m, 19)).isoformat(), "what": "日本の消費者物価(全国)", "src": "総務省(公表の原則からの目安)", "time": "日本時間 8:30"})
        out.append({"date": _fri_of_week(date(y, m, 26)).isoformat(), "what": "日本の消費者物価(東京都区部)", "src": "総務省(公表の原則からの目安)", "time": "日本時間 8:30"})
    return out


def _ff_day(e, jp=False):
    """予想の一覧の日時(米東部)を、その市場の日付に"""
    try:
        t = datetime.fromisoformat(str(e.get("date")))
    except ValueError:
        return str(e.get("date") or "")[:10]
    return (t.astimezone(_JST) if jp else t).date().isoformat()


def schedules(today, boj_html=None, fomc_html=None, ff=None):
    """日銀会合・FOMC・日本の消費者物価の予定 [{date, what, src}]。予想の一覧に同じ発表があれば、その日付にそろえる"""
    out = [{"date": d, "what": "日銀の金融政策決定会合", "src": "日本銀行", "time": "会合の2日目の昼ごろに結果、15:30から総裁会見"} for d in parse_boj(boj_html)]
    out += [{"date": d, "what": "FOMC(米国の金融政策)", "src": "FRB", "time": "米東部 14:00(日本時間 翌朝4:00、夏は3:00)"} for d in parse_fomc(fomc_html)]
    for c in jp_cpi_dates(today):
        en = EVENTS[c["what"]]["ff"][0][0].lower()
        hit = [e for e in ff or [] if str(e.get("title") or "").lower() == en and e.get("country") == "JPY"]
        for e in hit:
            d = _ff_day(e, jp=True)
            if abs((date.fromisoformat(d) - date.fromisoformat(c["date"])).days) <= 6:
                c["date"], c["src"] = d, "総務省(予定の一覧で確認)"
        out.append(c)
    t = today.isoformat()
    return sorted([c for c in out if c["date"] >= t], key=lambda c: c["date"])


def fetch_schedules(timeout=30):
    """日銀とFRBの公式の日程ページ。取れないものは None"""
    got = []
    for url in (BOJ_URL, FOMC_URL):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; EconoBot/1.0; economic calendar reader)"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                got.append(r.read().decode("utf-8", "ignore"))
        except Exception as e:
            print(f"  [日程] 取れない: {url.split('/')[2]} {type(e).__name__}")
            got.append(None)
    return got[0], got[1]


def _sg(x, nd=1):
    return ("+" if x > 0 else "") + f"{x:.{nd}f}"


def _changes(rows):
    """月次の水準(雇用者数など)から、続いた月どうしの増減 [(日付, 増減)]。欠けた月はまたがない"""
    return [(d1, v1 - v0) for (d0, v0), (d1, v1) in zip(rows, rows[1:]) if _next_month(d0) == d1[:7]]


def _mom_list(rows):
    """月次の水準の前月比(%)。欠けた月はまたがない"""
    return [(d1, (v1 - v0) / v0 * 100) for (d0, v0), (d1, v1) in zip(rows, rows[1:]) if v0 and _next_month(d0) == d1[:7]]


def _next_month(d):
    y, m = int(d[:4]), int(d[5:7]) + 1
    if m > 12:
        y, m = y + 1, 1
    return f"{y:04d}-{m:02d}"


def _yoy_last(rows):
    if not rows:
        return None
    d, v = rows[-1]
    base = dict(rows).get(f"{int(d[:4]) - 1}{d[4:]}")
    return (v - base) / base * 100 if base else None


def _avg(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def _pct_change(rows, n):
    if not rows or len(rows) <= n:
        return None
    a, b = rows[-1 - n][1], rows[-1][1]
    return (b - a) / a * 100 if a else None


def facts_from(fred, series):
    """局面と流れに使う数字。fred は {FRED系列: [(日付, 値)]}、series は市場の数値({表示名: {"rows": [...]}})"""
    f = {}
    pce = fred.get("PCEPILFE") or []
    f["core_pce_yoy"] = _yoy_last(pce)
    tnx = (series.get("米10年債利回り") or {}).get("rows") or []
    f["tnx"] = tnx[-1][1] if tnx else None
    f["tnx_ch20"] = (tnx[-1][1] - tnx[-21][1]) * 100 if len(tnx) > 21 else None
    un = fred.get("UNRATE") or []
    f["unrate"] = un[-1][1] if un else None
    f["unrate_rise"] = (un[-1][1] - min(v for _, v in un[-13:-1])) if len(un) >= 4 else None
    pay = _changes(fred.get("PAYEMS") or [])
    f["pay_last"] = pay[-1][1] / 10 if pay else None                 # 千人 → 万人
    f["pay3"] = _avg([c / 10 for _, c in pay[-3:]]) if pay else None
    f["pay_n"] = len(pay[-3:])
    cl = fred.get("ICSA") or []
    if len(cl) >= 30:
        f["claims4"] = _avg([v for _, v in cl[-4:]]) / 10000
        f["claims52"] = _avg([v for _, v in cl[-56:-4]]) / 10000
    core = _mom_list(fred.get("CPILFESL") or [])
    f["core_mom_last"] = core[-1][1] if core else None
    f["core_mom3"] = _avg([x for _, x in core[-3:]]) if core else None
    f["wage_yoy"] = _yoy_last(fred.get("CES0500000003") or [])
    jo = fred.get("JTSJOL") or []
    f["jolts"] = jo[-1][1] / 1000 if jo else None                    # 千件 → 百万件
    f["jolts_3ago"] = jo[-4][1] / 1000 if len(jo) >= 4 else None
    oil = (series.get("WTI原油") or {}).get("rows") or []
    f["oil_ch21"] = _pct_change(oil, 21)
    fx = (series.get("ドル円") or {}).get("rows") or []
    f["usdjpy"] = fx[-1][1] if fx else None
    f["usdjpy_ch21"] = _pct_change(fx, 21)
    f["usdjpy_ch63"] = _pct_change(fx, 63)
    return f


def regime(f):
    """市場がいま何を心配しているか。理由の文も返す"""
    infl, grow = [], []
    if f.get("core_pce_yoy") is not None and f["core_pce_yoy"] >= 2.8:
        infl.append(f"FRBが重視する物価(コアPCE)が前年比{f['core_pce_yoy']:.1f}%で、目標の2%を大きく上回る")
    if f.get("tnx") is not None and f["tnx"] >= 4.75:
        infl.append(f"米10年債利回りが{f['tnx']:.2f}%と高い")
    if f.get("tnx_ch20") is not None and f["tnx_ch20"] >= 20:
        infl.append(f"米10年債利回りがこの1か月で{f['tnx_ch20']:+.0f}bp上がった")
    if f.get("unrate_rise") is not None and f["unrate_rise"] >= 0.3:
        grow.append(f"失業率が直近1年の最低から{f['unrate_rise']:.1f}ポイント上がった")
    if f.get("pay3") is not None and f.get("pay_n", 0) >= 2 and f["pay3"] < 5:
        grow.append(f"雇用者数の増え方が直近の平均で{_sg(f['pay3'])}万人と鈍い")
    key = "both" if infl and grow else "inflation" if infl else "growth" if grow else "normal"
    return key, infl + grow


def _num(s):
    """予想の一覧の値('50K'・'0.3%'・'7.67M'・'-0.1%')を数に"""
    m = re.match(r"^\s*([+-]?\d+(?:\.\d+)?)\s*([KMB%]?)\s*$", str(s or ""))
    if not m:
        return None
    v, u = float(m.group(1)), m.group(2)
    return v / 10 if u == "K" else v     # 雇用者数は千人 → 万人。他(%・百万件)はそのまま


def _fmt(v, unit):
    if v is None:
        return None
    if unit == "k":
        return f"{_sg(v)}万人"
    if unit == "M":
        return f"{v:.2f}百万件"
    if unit == "lv":
        return f"{v:g}%"
    return f"{_sg(v)}%"


def fetch_consensus(timeout=20):
    """予想の一覧(今週分)。取れなければ []"""
    try:
        req = urllib.request.Request(FF_URL, headers={"User-Agent": "Mozilla/5.0 (compatible; EconoBot/1.0)"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read().decode("utf-8", "ignore"))
        return [e for e in data if isinstance(e, dict) and e.get("country") in ("USD", "JPY")]
    except Exception as e:
        print(f"  [予想の一覧] 取れない: {type(e).__name__}")
        return []


def consensus_for(name, day, ff):
    """その日・その指標の市場予想 [{label, value(数), text, prev}]"""
    spec = EVENTS.get(name) or {}
    out = []
    for en, ja, unit in spec.get("ff", []):
        for e in ff or []:
            jp = spec.get("mkt") == "jp"
            if (e.get("country") or "USD") == ("JPY" if jp else "USD") and _ff_day(e, jp) == day and str(e.get("title") or "").strip().lower() == en.lower():
                v = _num(e.get("forecast"))
                if v is None:
                    continue
                pv = _num(e.get("previous"))
                out.append({"label": ja, "value": v, "prev_value": pv, "unit": unit, "text": _fmt(v, unit), "prev": _fmt(pv, unit)})
                break
    return out


def _cons(cons, label):
    return next((c["value"] for c in cons if c["label"] == label), None)


def trend_lines(name, f):
    """前回と流れの文(公式の統計)"""
    kind, out = EVENTS[name]["kind"], []
    if name == "米雇用統計":
        if f.get("pay_last") is not None:
            out.append(f"前回の雇用者数の増減は{_sg(f['pay_last'])}万人" + (f"、直近{f['pay_n']}か月の平均は{_sg(f['pay3'])}万人" if f.get("pay_n", 0) >= 2 else ""))
        if f.get("unrate") is not None:
            out.append(f"失業率は前回{f['unrate']:.1f}%")
        if f.get("wage_yoy") is not None:
            out.append(f"平均時給は前年比{_sg(f['wage_yoy'])}%")
    if name in ("米雇用統計", "米求人件数(JOLTS)") and f.get("claims4") is not None:
        out.append(f"先に出る新規失業保険申請は直近4週の平均{f['claims4']:.1f}万件(その前の1年の平均{f['claims52']:.1f}万件)")
    if name == "米求人件数(JOLTS)" and f.get("jolts") is not None:
        out.append(f"前回の求人件数は{f['jolts']:.2f}百万件" + (f"(3か月前は{f['jolts_3ago']:.2f}百万件)" if f.get("jolts_3ago") else ""))
    if kind in ("boj", "jp_price") and f.get("usdjpy") is not None:
        out.append(f"ドル円は{f['usdjpy']:.1f}円" + (f"(1か月で{_sg(f['usdjpy_ch21'])}%)" if f.get("usdjpy_ch21") is not None else ""))
    if kind == "fed" and f.get("core_pce_yoy") is not None:
        out.append(f"コアPCE物価は前年比{f['core_pce_yoy']:.1f}%、米10年債利回りは{f['tnx']:.2f}%" if f.get("tnx") else f"コアPCE物価は前年比{f['core_pce_yoy']:.1f}%")
    if kind == "price":
        if f.get("core_mom_last") is not None:
            out.append(f"前回のコアCPIは前月比{_sg(f['core_mom_last'])}%、直近3か月の平均は{_sg(f['core_mom3'], 2)}%")
        if f.get("core_pce_yoy") is not None:
            out.append(f"FRBが重視するコアPCE物価は前年比{f['core_pce_yoy']:.1f}%")
        if f.get("oil_ch21") is not None and name != "米雇用コスト指数":
            out.append(f"原油(WTI)はこの1か月で{_sg(f['oil_ch21'])}%")
    return out


def lean(name, f, cons):
    """予想より上振れ(強い・物価が高い)しやすいか。(点数, 理由の文)。+は上振れ、−は下振れ"""
    kind, sc, why = EVENTS[name]["kind"], 0, []
    if name in ("米雇用統計", "米求人件数(JOLTS)") and f.get("claims4") is not None and f.get("claims52"):
        r = f["claims4"] / f["claims52"] - 1
        if r <= -0.05:
            sc += 1
            why.append("新規失業保険申請がふだんより少なく、雇用は強めに出やすい")
        elif r >= 0.05:
            sc -= 1
            why.append("新規失業保険申請がふだんより多く、雇用は弱めに出やすい")
    if name == "米雇用統計":
        c = _cons(cons, "雇用者数の増減")
        if c is not None and f.get("pay3") is not None and f.get("pay_n", 0) >= 2:
            if f["pay3"] >= c + 3:
                sc += 1
                why.append(f"直近の平均({_sg(f['pay3'])}万人)が市場予想({_sg(c)}万人)を上回っている")
            elif f["pay3"] <= c - 3:
                sc -= 1
                why.append(f"直近の平均({_sg(f['pay3'])}万人)が市場予想({_sg(c)}万人)を下回っている")
    if name == "米求人件数(JOLTS)" and f.get("jolts") and f.get("jolts_3ago"):
        r = f["jolts"] / f["jolts_3ago"] - 1
        if abs(r) >= 0.05:
            sc += 1 if r > 0 else -1
            why.append(f"求人件数が3か月前より{'増えて' if r > 0 else '減って'}いる流れ")
    if kind == "price" and name != "米雇用コスト指数":
        c = _cons(cons, "コアCPI(前月比)") if name == "米消費者物価指数(CPI)" else None
        m3 = f.get("core_mom3")
        if m3 is not None:
            if c is not None:
                if m3 >= c + 0.1:
                    sc += 1
                    why.append(f"コア物価の直近3か月の平均(前月比{_sg(m3, 2)}%)が予想({_sg(c)}%)より高い")
                elif m3 <= c - 0.1:
                    sc -= 1
                    why.append(f"コア物価の直近3か月の平均(前月比{_sg(m3, 2)}%)が予想({_sg(c)}%)より低い")
            elif m3 >= 0.3:
                sc += 1
                why.append(f"コア物価が直近3か月の平均で前月比{_sg(m3, 2)}%と高めの流れ(年率で約{m3 * 12:.0f}%)")
            elif m3 <= 0.15:
                sc -= 1
                why.append(f"コア物価が直近3か月の平均で前月比{_sg(m3, 2)}%と落ち着いた流れ")
        o = f.get("oil_ch21")
        if o is not None and abs(o) >= 8:
            sc += 1 if o > 0 else -1
            why.append(f"原油がこの1か月で{abs(o):.1f}%{'上がり' if o > 0 else '下がり'}、エネルギーの値段が{'押し上げ' if o > 0 else '押し下げ'}やすい")
    if kind == "fed":
        c = next((x for x in cons if x["label"] == "政策金利"), None)
        if c and c.get("prev_value") is not None and c["value"] != c["prev_value"]:
            why.append(f"市場は政策金利の{'引き下げ' if c['value'] < c['prev_value'] else '引き上げ'}を予想({c['prev']} → {c['text']})")
        if f.get("_regime") in ("inflation", "both"):
            sc += 1
            why.append("物価が目標を大きく上回り、FRBは利下げに慎重な姿勢を示しやすい")
        elif f.get("_regime") == "growth":
            sc -= 1
            why.append("景気の弱さが目立ち、FRBは景気を支える姿勢を示しやすい")
    if kind in ("boj", "jp_price"):
        fx, ch = f.get("usdjpy"), f.get("usdjpy_ch63")
        if fx is not None and fx >= 155:
            sc += 1
            why.append(f"円安(1ドル{fx:.0f}円)で輸入品の値段が上がり、物価を押し上げやすい" + ("。日銀は円安を抑えるため利上げに前向きになりやすい" if kind == "boj" else ""))
        elif ch is not None and ch <= -5:
            sc -= 1
            why.append(f"この3か月で円高が進み({_sg(-ch)}%)、物価の押し上げが弱まりやすい")
        if kind == "boj":
            c = next((x for x in cons if x["label"] == "政策金利"), None)
            if c and c.get("prev_value") is not None and c["value"] > c["prev_value"]:
                why.append(f"市場は利上げを予想({c['prev']} → {c['text']})。予想どおりなら反応は小さく、その後の発言が焦点")
        o = f.get("oil_ch21")
        if kind == "jp_price" and o is not None and abs(o) >= 8:
            sc += 1 if o > 0 else -1
            why.append(f"原油がこの1か月で{abs(o):.1f}%{'上がった' if o > 0 else '下がった'}")
    return sc, why


# 結果ごとの株価の動き: (種類, 局面) → {上振れ: (方向, 理由), 下振れ: (方向, 理由)}
_UP, _DN, _MX = "上昇寄り", "下落寄り", "どちらとも言えない"
SCEN = {
    ("jobs", "inflation"): {"hi": (_DN, "利下げが遠のくと受け取られ、金利が上がりやすい。株、特にハイテク・グロース株に逆風。ドル高・円安で日本の輸出株には追い風"),
                            "lo": (_UP, "金利が下がり、株の割高感が和らぐ。ただし弱すぎると景気の不安で売られることもある")},
    ("jobs", "growth"): {"hi": (_UP, "景気後退の不安が和らぎ、素直に買われやすい"),
                         "lo": (_DN, "景気後退の不安が強まり、売られやすい。金利は下がり円高になりやすい")},
    ("jobs", "both"): {"hi": (_DN, "インフレが続くと見られ、金利の上昇が株の重しになりやすい"),
                       "lo": (_DN, "景気の不安が強まりやすい。どちらに出ても株は不安定になりやすい局面")},
    ("jobs", "normal"): {"hi": (_UP, "景気の強さが好感されやすい(強すぎて金利が急に上がる場合は別)"),
                         "lo": (_DN, "景気の減速が意識されやすい")},
    ("price", "inflation"): {"hi": (_DN, "インフレが続くと見られ、利下げが遠のく(利上げの心配も)。金利が上がり株は売られやすい"),
                             "lo": (_UP, "インフレの心配が和らぎ、金利が下がって株は買われやすい")},
    ("price", "both"): {"hi": (_DN, "インフレの心配が強まり、金利が上がって株は売られやすい"),
                        "lo": (_UP, "インフレの心配が和らぎ、利下げへの期待で買われやすい")},
    ("price", "growth"): {"hi": (_DN, "景気が弱い中で物価が高いと、FRBが景気を支えにくくなる"),
                          "lo": (_UP, "利下げで景気を支えやすくなると受け取られやすい")},
    ("price", "normal"): {"hi": (_DN, "金利が上がりやすく、株にはやや逆風"),
                          "lo": (_UP, "金利が下がりやすく、株にはやや追い風")},
}
for _r in ("inflation", "growth", "both", "normal"):
    SCEN[("fed", _r)] = {"hi": (_DN, "金利が上がり、株(特にハイテク)は売られやすい"), "lo": (_UP, "金利が下がり、株は買われやすい")}
    SCEN[("boj", _r)] = {"hi": (_DN, "円高になり、輸出株に逆風(銀行株には追い風)"), "lo": (_UP, "円安が進み、輸出株に追い風")}
    SCEN[("jp_price", _r)] = {"hi": (_DN, "日銀の利上げ観測が強まり、円高で輸出株に逆風"), "lo": (_UP, "利上げ観測が和らぎ、円安で輸出株に追い風")}
HI_WORD = {"jobs": "雇用が予想より強い", "price": "物価が予想より高い", "minor": "予想より強い",
           "fed": "タカ派(利下げに慎重)", "boj": "タカ派(利上げ・利上げを示唆)", "jp_price": "物価が予想より高い"}
LO_WORD = {"jobs": "雇用が予想より弱い", "price": "物価が予想より低い", "minor": "予想より弱い",
           "fed": "ハト派(利下げに前向き)", "boj": "ハト派(据え置き・慎重)", "jp_price": "物価が予想より低い"}
LEAN_WORD = {"jobs": ("強めに出やすい", "弱めに出やすい"), "price": ("上振れしやすい", "下振れしやすい"),
             "jp_price": ("上振れしやすい", "下振れしやすい"), "fed": ("タカ派寄り", "ハト派寄り"), "boj": ("タカ派寄り", "ハト派寄り")}
WATCH = {
    "米雇用統計": "発表(日本時間の夜)の直後は、雇用者数を市場予想と比べ、次に平均時給(インフレに直結)と失業率を見る。米10年債利回りとドル円が大きく動いた向きが、市場の受け止め方",
    "米消費者物価指数(CPI)": "全体より、値動きの激しい食品とエネルギーを除いたコアの前月比を予想と比べる。0.1%の違いでも金利と株が大きく動くことがある",
    "米生産者物価指数(PPI)": "企業どうしの値段で、CPIより先に動きやすい。コアの前月比を予想と比べる",
    "米求人件数(JOLTS)": "求人件数と、自分から辞める人の数(多いほど賃金が上がりやすい)を見る",
    "米雇用コスト指数": "FRBが賃金の伸びを見るのに重視する。前期比を予想と比べる",
    "米輸出入物価": "輸入物価が上がると、遅れて消費者物価に波及しやすい",
    "米実質賃金": "賃金の伸びから物価の伸びを引いたもの。CPIと同じ日に出るため、株価はCPIで動く",
    "米労働生産性": "生産性が上がると、賃金が上がってもインフレになりにくい。株価への影響は小さめ",
    "FOMC(米国の金融政策)": "政策金利の決定に加え、声明文と議長の会見で、今後の利下げ・利上げの見通しがどう変わるか",
    "日銀の金融政策決定会合": "政策金利の決定(昼ごろ)と、15時半からの総裁会見。次の利上げの時期への言及でドル円が動く",
    "日本の消費者物価(全国)": "生鮮食品を除くコアの前年比を予想と比べる。日銀の目標は2%",
    "日本の消費者物価(東京都区部)": "全国より約3週間早く出る先行指標。コアの前年比を予想と比べる",
}


# ひと目で分かる見込みの最後の1行(結果が株価にどう効くか)。(種類, 上振れ/下振れ, 局面) → 文。局面が None は共通
BRIEF = {
    ("jobs", "hi", "inflation"): "強い結果は利下げを遠ざけるので、株価には逆風",
    ("jobs", "hi", "both"): "強い結果は利下げを遠ざけるので、株価には逆風",
    ("jobs", "hi", "growth"): "強い結果は景気の不安を和らげ、株価には追い風",
    ("jobs", "hi", "normal"): "強い結果は景気の強さとして好感されやすい",
    ("jobs", "lo", "inflation"): "弱い結果は金利を下げ、株価には追い風",
    ("jobs", "lo", "both"): "弱い結果は景気の不安を強め、株価には逆風",
    ("jobs", "lo", "growth"): "弱い結果は景気の不安を強め、株価には逆風",
    ("jobs", "lo", "normal"): "弱い結果は景気の減速として嫌われやすい",
    ("price", "hi", None): "高い物価は利下げを遠ざけるので、株価には逆風",
    ("price", "lo", None): "低い物価は金利を下げ、株価には追い風",
    ("fed", "hi", None): "利下げに慎重な姿勢は金利を押し上げ、株価には逆風",
    ("fed", "lo", None): "利下げに前向きなら、株価には追い風",
    ("boj", "hi", None): "利上げに前向きなら円高になり、日経平均には逆風",
    ("boj", "lo", None): "慎重なら円安が進み、日経平均には追い風",
    ("jp_price", "hi", None): "高い物価は日銀の利上げ観測を強め、円高で日経平均には逆風",
    ("jp_price", "lo", None): "低い物価は利上げ観測を和らげ、日経平均には追い風",
}


def brief_lines(kind, reg, sc, lean_why):
    """ひと目で分かる見込み(2〜3行): 傾く理由(最大2つ) + 株価への効き方"""
    out = list(lean_why[:2])
    if sc:
        side = "hi" if sc > 0 else "lo"
        out.append(BRIEF.get((kind, side, reg)) or BRIEF.get((kind, side, None)) or "")
    else:
        if not out:
            out.append("上振れ・下振れのどちらに傾く材料も少ない")
        out.append("予想どおりなら、株価の反応は小さめ")
    return [x for x in out if x]


def later_events(calendar, today, window=WINDOW, days=35):
    """見立てを出す前(発表まで window 日より先)の主な予定。いつから一覧に出るかを添える"""
    t = date.fromisoformat(today)
    out, seen = [], set()
    for c in sorted(calendar or [], key=lambda c: c.get("date") or ""):
        name, d = c.get("what"), c.get("date") or ""
        if name not in EVENTS or EVENTS[name]["w"] < 2 or (d, name) in seen:
            continue
        dd = date.fromisoformat(d)
        if t + timedelta(days=window) < dd <= t + timedelta(days=days):
            seen.add((d, name))
            out.append({"date": d, "what": name, "from": (dd - timedelta(days=window)).isoformat()})
    return out


def outlook_one(item, f, reg, reg_why, ff, extra_forecast=None):
    """予定1件の見立て。対象外の予定は None"""
    name, day = item.get("what"), item.get("date")
    if name not in EVENTS or not day:
        return None
    spec = EVENTS[name]
    kind = spec["kind"]
    cons = consensus_for(name, day, ff)
    sc, lw = lean(name, f, cons)
    o = {"date": day, "what": name, "mkt": spec.get("mkt", "us"), "src": item.get("src"), "weight": spec["w"], "regime": reg, "regime_name": REGIME_NAME[reg], "regime_why": reg_why,
         "trend": trend_lines(name, f), "consensus": [{"label": c["label"], "text": c["text"], "prev": c["prev"], "value": c["value"]} for c in cons],
         "news_forecast": extra_forecast or None, "lean_why": lw, "watch": WATCH.get(name, "")}
    if kind == "minor":
        o.update(lean="予想並み", scen=None, pred=_MX, conf="低",
                 pred_why="市場への影響が小さい発表で、同じ日に出るほかの指標や企業のニュースで動くことが多い")
        return o
    sc_map = SCEN[(kind, reg)]
    o["scen"] = {"hi": {"if": HI_WORD[kind], "dir": sc_map["hi"][0], "why": sc_map["hi"][1]},
                 "lo": {"if": LO_WORD[kind], "dir": sc_map["lo"][0], "why": sc_map["lo"][1]}}
    if sc > 0:
        o["lean"], (d, why) = LEAN_WORD[kind][0], sc_map["hi"]
    elif sc < 0:
        o["lean"], (d, why) = LEAN_WORD[kind][1], sc_map["lo"]
    else:
        o["lean"], d, why = "予想並み", _MX, "上振れ・下振れのどちらかに傾く材料が少ない。予想どおりなら反応は小さめ"
    if sc:
        why = f"「{(HI_WORD if sc > 0 else LO_WORD)[kind]}」に傾く材料が多い。そうなると、{why}"
    o["pred"], o["pred_why"] = d, why
    o["conf"] = "中" if abs(sc) >= 2 else "低"
    o["brief"] = brief_lines(kind, reg, sc, lw)
    return o


def _close_on(rows, day):
    """day の終値とその前の取引日の終値"""
    for i in range(1, len(rows)):
        if rows[i][0] == day:
            return rows[i - 1][1], rows[i][1]
    return None


def grade(log, series, today="9999-12-31"):
    """発表日が過ぎた見立てに、発表日の株価指数(米国は S&P 500、日本は日経平均)の動きを付けて採点する。
    FOMC は結果が米国の午後に出るため、その日の S&P 500 の終値で見る"""
    for e in log:
        if e.get("result") or e["date"] >= today:   # 米国の発表日の終値は、日本の翌日の朝に出る
            continue
        idx = MKT_INDEX.get(e.get("mkt") or "us")
        a = _close_on((series.get(idx) or {}).get("rows") or [], e["date"])
        if not a:
            continue
        r = {"index": idx, "chg": round((a[1] / a[0] - 1) * 100, 2)}
        p = e.get("pred")
        r["hit"] = (r["chg"] > 0) if p == _UP else (r["chg"] < 0) if p == _DN else None
        e["result"] = r
    return log


def _cons_value(e, label):
    """記録の市場予想の数値。古い記録は文字列(「雇用者数の増減 +9.2万人」)から読む"""
    v = (e.get("cons_vals") or {}).get(label)
    if v is not None:
        return v
    for t in e.get("consensus") or []:
        if str(t).startswith(label + " "):
            m = re.search(r"([+-]?\d+(?:\.\d+)?)", str(t)[len(label):])
            return float(m.group(1)) if m else None
    return None


def surprise(e, fred):
    """発表の結果が市場予想より強かったか・弱かったか(公式の統計 FRED で、2026-12-07)。
    雇用統計: 雇用者数の増減の差が3万人以上。CPI: コアの前月比(0.1%単位)の差。分からなければ None"""
    rel = e["date"]
    want = f"{int(rel[:4]) - (1 if rel[5:7] == '01' else 0):04d}-{(int(rel[5:7]) - 2) % 12 + 1:02d}"   # 発表の前の月(参照月)
    if e["what"] == "米雇用統計":
        c = _cons_value(e, "雇用者数の増減")
        ch = _changes(fred.get("PAYEMS") or [])
        if c is None or not ch or ch[-1][0][:7] != want:
            return None
        a = ch[-1][1] / 10
        side = "hi" if a - c >= 3 else "lo" if a - c <= -3 else "flat"
        return {"side": side, "text": f"雇用者数の増減 {_sg(a)}万人(予想 {_sg(c)}万人)"}
    if e["what"] == "米消費者物価指数(CPI)":
        c = _cons_value(e, "コアCPI(前月比)")
        mm = _mom_list(fred.get("CPILFESL") or [])
        if c is None or not mm or mm[-1][0][:7] != want:
            return None
        a = round(mm[-1][1], 1)
        side = "hi" if a > c + 0.05 else "lo" if a < c - 0.05 else "flat"
        return {"side": side, "text": f"コアCPI 前月比 {_sg(a)}%(予想 {_sg(c)}%)"}
    return None


def add_surprise(log, fred, today):
    """採点した記録に、発表の結果(予想より上か下か)と見込みの当否を付ける。FREDの反映を待つため、発表から14日まで試す"""
    for e in log:
        if not e.get("result") or e["result"].get("surprise") or not fred:
            continue
        if (date.fromisoformat(today) - date.fromisoformat(e["date"])).days > 14:
            continue
        sp = surprise(e, fred)
        if not sp:
            continue
        word = {"hi": "予想より強い" if e["what"] == "米雇用統計" else "予想より高い",
                "lo": "予想より弱い" if e["what"] == "米雇用統計" else "予想より低い", "flat": "予想並み"}[sp["side"]]
        lean = e.get("lean") or ""
        want = "hi" if lean in ("強めに出やすい", "上振れしやすい", "タカ派寄り") else "lo" if lean in ("弱めに出やすい", "下振れしやすい", "ハト派寄り") else "flat"
        e["result"].update(surprise=word, actual=sp["text"], lean_hit=(sp["side"] == want))
    return log


def update_log(log, outlooks, series, today, fred=None):
    """見立てを記録(発表日の前まで毎回上書き)し、過ぎたものを採点する"""
    log = [dict(e) for e in (log or []) if isinstance(e, dict) and e.get("date")]
    by = {(e["date"], e["what"]): e for e in log}
    for o in outlooks:
        if o["date"] < today:
            continue
        e = by.get((o["date"], o["what"]))
        rec = {"date": o["date"], "what": o["what"], "mkt": o.get("mkt", "us"), "pred": o["pred"], "lean": o["lean"], "regime": o["regime"],
               "conf": o["conf"], "consensus": [f"{c['label']} {c['text']}" for c in o["consensus"]],
               "cons_vals": {c["label"]: c.get("value") for c in o["consensus"]}}
        if e is None:
            log.append(rec)
            by[(o["date"], o["what"])] = rec
        elif not e.get("result") and o["date"] >= today:
            e.update(rec)
    grade(log, series, today)
    add_surprise(log, fred, today)
    log.sort(key=lambda e: (e["date"], e["what"]))
    return log[-LOG_KEEP:]


def log_summary(log):
    done = [e for e in log if e.get("result")]
    judged = [e for e in done if e["result"].get("hit") is not None]
    hit = sum(1 for e in judged if e["result"]["hit"])
    per = {}
    for e in done:
        per.setdefault(e["what"], []).append(abs(e["result"].get("chg", e["result"].get("spx", 0))))
    lj = [e for e in done if e["result"].get("lean_hit") is not None]
    return {"n": len(done), "judged": len(judged), "hit": hit,
            "lean_judged": len(lj), "lean_hit": sum(1 for e in lj if e["result"]["lean_hit"]),
            "avg_move": {k: round(sum(v) / len(v), 2) for k, v in per.items()}}


def build(calendar, fred, series, ff, prev_log=None, today=None, news_forecasts=None, window=WINDOW):
    """news.json の outlook(発表まで window 日以内の予定ごとの見立て)と event_log(答え合わせの記録)"""
    today = today or date.today().isoformat()
    last_day = (date.fromisoformat(today) + timedelta(days=window)).isoformat()
    f = facts_from(fred or {}, series or {})
    reg, reg_why = regime(f)
    f["_regime"] = reg
    nf = news_forecasts or {}
    seen, outs = set(), []
    for it in sorted(calendar or [], key=lambda c: c.get("date") or ""):
        k = (it.get("date"), it.get("what"))
        if k in seen or not (today <= (it.get("date") or "") <= last_day):
            continue
        seen.add(k)
        o = outlook_one(it, f, reg, reg_why, ff, nf.get(it.get("what")))
        if o and o["weight"] >= 2:   # 株価への影響が小さい発表(労働生産性など)は出さない(シンプルに)
            outs.append(o)
    log = update_log(prev_log, outs, series or {}, today, fred)
    summ = log_summary(log)
    for o in outs:
        if summ["avg_move"].get(o["what"]) is not None:
            n = sum(1 for e in log if e["what"] == o["what"] and e.get("result"))
            o["past"] = f"これまでの記録({n}回)では、発表日の{MKT_INDEX[o['mkt']]}は平均{summ['avg_move'][o['what']]:.2f}%動いた(上下どちらも含む幅)"
    return outs, log, summ

"""5d. 相場の深掘り分析(学習アプリ「相場の見立て」用、2026-11追加)

なぜ株価が上がった・下がったのかを、セクター・金利・商品・世界の市場・ニュースから分析し、
learn/data/analysis.json に書き出す。毎朝のBotがSlackへの投稿の後に動かす(失敗しても配信は止めない)。

流れ
  1. Yahoo Finance から米国12セクター・日本17業種(TOPIX-17のETF)・世界の指数・金利・商品・信用を取得
  2. 各銘柄の騰落を「ふだんの値動きの何倍か(z値)」にそろえ、資金の流れ(景気敏感とディフェンシブ等)を計算
  3. 規則にもとづく主因の候補を作る(AIが使えない日もこれは出る)
  4. Geminiで役割の違うアナリストを順に重ねる
       マクロ・金利 → セクター・資金の流れ → 世界情勢・ニュース → 弱気筋(バーリ・空売り筋) → 強気筋
       → チーフアナリストの統合 → 査読(データとの矛盾を探す) → 指摘があれば統合をやり直す
  5. AIの文章の数字をデータと照合し、確かめられない数字を含む文は捨てる(AIを信用せず、毎回プログラムで確かめる)
  6. 過去の見立てを履歴に残し、その後の値動きで答え合わせできるようにする
"""
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ANALYSIS_PATH = "learn/data/analysis.json"
HISTORY_DAYS = 90          # 答え合わせ用に残す見立ての日数
TRACK_CONTEXT = ""         # 過去の見立ての答え合わせ(track.py)。チーフに渡す
TRACK_PCT = set()          # チーフの文で使ってよい数字(もみ合いの幅)
MEMORY_CONTEXT = ""        # これまでの分析の記録と、そこから読める続いている構造(memory.py)。チーフに渡す
DEEP_BUDGET = 840          # 深掘り分析でGeminiに使う時間の合計の上限(秒)。投稿の後に動くので要約の時間とは別に数える
CHIEF_RESERVE = 200        # チーフの統合と査読のために残しておく時間(秒)。足りなくなりそうなら残りの役割を飛ばす
REVIEW_MIN = 100           # 査読と改訂を始める時に残っているべき時間(秒)
# Geminiの無料枠は1日の回数の上限がモデルごとにある(2026-11-26、試験を重ねて上限に達した)。
# 7人の分析は軽いモデルを先に、統合・査読・改訂(いちばん大事)は推論の深いモデルを先に使い、1日の回数を2つの枠に分ける
DEEP_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash"]    # 7人の分析
CHIEF_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"]   # チーフの統合・査読・改訂
MIN_US = 8                 # 米国セクターがこれより少なく取れた日は分析しない

# ---------- 対象 ----------
US_SECTORS = [
    ("XLK", "テクノロジー"), ("SMH", "半導体"), ("XLC", "通信サービス"), ("XLY", "一般消費財"),
    ("XLF", "金融"), ("XLI", "資本財"), ("XLE", "エネルギー"), ("XLB", "素材"),
    ("XLV", "ヘルスケア"), ("XLP", "生活必需品"), ("XLU", "公益"), ("XLRE", "不動産"),
]
# TOPIX-17業種のETF(NEXT FUNDS)。売買が少ない日は指数とずれることがある
JP_SECTORS = [
    ("1617.T", "食品"), ("1618.T", "エネルギー資源"), ("1619.T", "建設・資材"), ("1620.T", "素材・化学"),
    ("1621.T", "医薬品"), ("1622.T", "自動車・輸送機"), ("1623.T", "鉄鋼・非鉄"), ("1624.T", "機械"),
    ("1625.T", "電機・精密"), ("1626.T", "情報通信・サービス"), ("1627.T", "電力・ガス"), ("1628.T", "運輸・物流"),
    ("1629.T", "商社・卸売"), ("1630.T", "小売"), ("1631.T", "銀行"), ("1632.T", "金融(除く銀行)"),
    ("1633.T", "不動産"),
]
STYLE = [("SPY", "S&P 500"), ("RSP", "S&P 500 均等加重"), ("IWM", "米小型株(ラッセル2000)"),
         ("HYG", "ハイイールド債"), ("TLT", "米長期国債"),
         ("IEI", "米中期国債(3〜7年)")]   # 信用の比較用。HYGと残りの期間(金利への感応度)がほぼ同じ
CROSS = [("^TNX", "米10年債利回り", "yield"), ("^FVX", "米5年債利回り", "yield"), ("^IRX", "米3か月債利回り", "yield"), ("^VIX", "VIX(恐怖指数)", "level"),
         ("CL=F", "WTI原油", "px"), ("GC=F", "金", "px"), ("HG=F", "銅", "px"), ("DX-Y.NYB", "ドル指数", "px"),
         ("JPY=X", "ドル円", "px"), ("BTC-USD", "ビットコイン", "px")]
CHECK = [("^GSPC", "S&P 500指数")]   # 照合用(SPYの騰落が正しいかを確かめる)
GLOBAL = [("^N225", "日経平均"), ("1306.T", "TOPIX(ETF)"), ("^STOXX50E", "ユーロ・ストックス50"),
          ("^GDAXI", "ドイツDAX"), ("^HSI", "香港ハンセン"), ("000001.SS", "上海総合"), ("^KS11", "韓国KOSPI")]

# 資金の流れ(買われた側 − 売られた側)。(id, 名前, 買い側, 売り側, 何を意味するか)
SIGNALS = [
    ("cyc_def", "景気敏感 − ディフェンシブ", ["XLY", "XLI", "XLF", "XLB"], ["XLP", "XLU", "XLV"],
     "プラスは景気に強気(リスクを取る)、マイナスは守りに入っている"),
    ("semi", "半導体 − S&P 500", ["SMH"], ["SPY"], "AI・半導体が相場を引っ張っているか、足を引っ張っているか"),
    ("breadth", "均等加重 − 時価総額加重", ["RSP"], ["SPY"], "プラスは上昇が幅広い銘柄に広がっている、マイナスは一部の大型株頼み"),
    ("small", "小型株 − 大型株", ["IWM"], ["SPY"], "小型株は金利と国内景気に敏感。プラスは利下げ期待や景気回復期待"),
    ("rate_sens", "金利敏感株 − S&P 500", ["XLRE", "XLU"], ["SPY"], "不動産・公益は金利が下がると買われ、上がると売られやすい"),
    # 2026-11-30: 比べる国債を長期(TLT、残りの期間約16年)から中期(IEI、約4年)に変えた。HYGは約3年なので、
    # TLTと比べると金利が下がっただけの日(利下げ期待で株高)に「信用不安」と誤って出ていた(空想の相場の試験で確認)
    ("credit", "ハイイールド債 − 米中期国債", ["HYG"], ["IEI"], "マイナスは信用不安(低格付けの社債が売られ、国債に逃げる)。金利の上げ下げの影響はそろえてある"),
    ("cu_au", "銅 − 金", ["HG=F"], ["GC=F"], "銅は景気、金は不安の指標。プラスは景気期待、マイナスは警戒"),
    ("jp_ext", "日本: 外需株 − 内需株", ["1622.T", "1625.T", "1624.T"], ["1630.T", "1627.T", "1617.T"],
     "プラスは円安や世界景気への期待で輸出株が買われている"),
    ("jp_bank", "日本: 銀行 − TOPIX", ["1631.T"], ["1306.T"], "銀行は国内金利の上昇で買われやすい。金利観測の手がかり"),
    ("jp_n225", "日経平均 − TOPIX", ["^N225"], ["1306.T"], "プラスは値がさの半導体・ハイテク株が主導、マイナスは幅広い銘柄が主導"),
]


def _eb():
    """econobot本体(直接実行の時は __main__)。循環importを避けるため、使う時に取り出す"""
    m = sys.modules.get("econobot")
    if m is None or not hasattr(m, "_call_gemini"):
        m = sys.modules.get("__main__")
    if m is None or not hasattr(m, "_call_gemini"):
        import econobot as m  # noqa: F811
    return m


# ---------- 1. 取得(正確さの確認つき) ----------
# 正確さのための決まり(2026-11-26 実データで確認した問題への対策)
#  - ETFは配当落ちの日に価格が下がる → 騰落は配当を調整した値(adjclose)で計算し、表示する水準は実際の終値
#  - Yahooの株式分割の調整が一部の日だけ二重にかかる(1306.T・1629.Tの2026-03-30〜31) → 前後の日の中央値から
#    半分未満・2倍超に外れた値は誤りとして捨てる
#  - 原油・金・銅・ドル指数は夕方18時(米東部)から翌日の取引が始まり、取引中の値が前日の終値の欄を上書きする
#    → 取引時間の始まりで日付を付け(6時間ずらす)、米国株の最新の取引日より後の取引(途中の値)は使わない
#  - ドル円は米東部17時の値(本体の _yahoo_fx_rows)、ビットコインはUTCの日足
#  - 米国はNYSEの休日を入れた「その日あるべき最新の取引日」と照らし、遅れた銘柄は時間をおいて取り直す
RT_SYMS = {"CL=F", "GC=F", "HG=F", "DX-Y.NYB"}   # ほぼ24時間取引(取引の日付は前日の夕方から始まる)
FX_SYMS = {"JPY=X"}
CRYPTO_SYMS = {"BTC-USD"}
RETRY_WAITS = (60, 120, 240)   # 遅れ・失敗の銘柄を取り直すまでの待ち(秒)。合計約7分
BACKUP_WAITS = (60, 120)       # 予備の起動(8:10)での取り直しの待ち
SPIKE_LO, SPIKE_HI = 0.5, 2.0  # 前後の中央値に対してこの範囲の外の値はデータの誤り


def all_symbols():
    out = [(s, n, "us") for s, n in US_SECTORS] + [(s, n, "jp") for s, n in JP_SECTORS]
    out += [(s, n, "style") for s, n in STYLE] + [(s, n, "cross") for s, n, _ in CROSS] + [(s, n, "global") for s, n in GLOBAL]
    out += [(s, n, "check") for s, n in CHECK]
    out += [(s, n, "heavy_us") for s, n in HEAVY_US] + [(s, n, "heavy_jp") for s, n in HEAVY_JP]
    return out


def region(sym):
    """どの市場の取引日に合わせるか"""
    if sym.endswith(".T") or sym == "^N225":
        return "jp"
    if sym in ("^HSI", "000001.SS", "^KS11"):
        return "asia"
    if sym in ("^STOXX50E", "^GDAXI"):
        return "eu"
    return "us"


# --- NYSEの休日(取引所の規則。早帰りの日は終値があるので休日に入れない) ---
def _nth_weekday(y, m, wd, n):
    from datetime import date, timedelta
    d = date(y, m, 1)
    d += timedelta(days=(wd - d.weekday()) % 7)
    return d + timedelta(weeks=n - 1)


def _last_weekday(y, m, wd):
    from datetime import date, timedelta
    d = date(y, m + 1, 1) - timedelta(days=1) if m < 12 else date(y, 12, 31)
    return d - timedelta(days=(d.weekday() - wd) % 7)


def _easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    from datetime import date
    return date(y, (h + l_ - 7 * m + 114) // 31, ((h + l_ - 7 * m + 114) % 31) + 1)


def nyse_holidays(y):
    from datetime import date, timedelta

    def obs(d):   # 土曜は前の金曜、日曜は次の月曜に休む(元日が土曜の時は前年12/31を休まない)
        return d - timedelta(days=1) if d.weekday() == 5 else d + timedelta(days=1) if d.weekday() == 6 else d
    hs = {obs(date(y, 1, 1)), _nth_weekday(y, 1, 0, 3), _nth_weekday(y, 2, 0, 3), _easter(y) - timedelta(days=2),
          _last_weekday(y, 5, 0), obs(date(y, 7, 4)), _nth_weekday(y, 9, 0, 1), _nth_weekday(y, 11, 3, 4), obs(date(y, 12, 25))}
    if y >= 2022:
        hs.add(obs(date(y, 6, 19)))
    return {d for d in hs if d.year == y}


def jp_holidays(y):
    """東証の休業日(国民の祝日・振替休日・国民の休日・年末年始)"""
    from datetime import date, timedelta
    vernal, autumn = int(20.8431 + 0.242194 * (y - 1980) - (y - 1980) // 4), int(23.2488 + 0.242194 * (y - 1980) - (y - 1980) // 4)
    hs = {date(y, m, d) for m, d in ((1, 1), (2, 11), (2, 23), (3, vernal), (4, 29), (5, 3), (5, 4), (5, 5), (8, 11), (9, autumn), (11, 3), (11, 23))}
    hs |= {_nth_weekday(y, 1, 0, 2), _nth_weekday(y, 7, 0, 3), _nth_weekday(y, 9, 0, 3), _nth_weekday(y, 10, 0, 2)}
    for h in sorted(hs):
        if h.weekday() == 6:   # 日曜の祝日は、次の祝日でない日が休み
            d = h + timedelta(days=1)
            while d in hs:
                d += timedelta(days=1)
            hs.add(d)
    hs |= {h + timedelta(days=1) for h in hs if h + timedelta(days=2) in hs and (h + timedelta(days=1)).weekday() != 6}   # 祝日にはさまれた日
    return hs | {date(y, 1, 2), date(y, 1, 3), date(y, 12, 31)}


def jp_trading_day(d):
    return d.weekday() < 5 and d not in jp_holidays(d.year)


def next_jp_session(now_jst):
    """これから始まる(か、いま取引中の)日本の取引日"""
    from datetime import timedelta
    d = now_jst.date()
    if (now_jst.hour, now_jst.minute) >= (15, 30):
        d += timedelta(days=1)
    while not jp_trading_day(d):
        d += timedelta(days=1)
    return d


def last_jp_session(now_jst):
    """終値が出ているはずの、日本のいちばん新しい取引日"""
    from datetime import timedelta
    d = now_jst.date()
    if (now_jst.hour, now_jst.minute) < (15, 30):
        d -= timedelta(days=1)
    while not jp_trading_day(d):
        d -= timedelta(days=1)
    return d


def us_trading_day(d):
    return d.weekday() < 5 and d not in nyse_holidays(d.year)


def expected_us_date(now_utc):
    """今の時刻で、終値が出ているはずの米国の最新の取引日(引けの30分後から当日を数える)"""
    from datetime import timedelta
    et = _eb()._to_et(now_utc)
    d = et.date()
    if not (us_trading_day(d) and (et.hour, et.minute) >= (16, 30)):
        d -= timedelta(days=1)
        while not us_trading_day(d):
            d -= timedelta(days=1)
    return d.isoformat()


def _drop_spikes(rows):
    """前後3日ずつの中央値から大きく外れた値(分割の調整の誤りなど)を捨てる"""
    out = []
    for i, (d, v) in enumerate(rows):
        nb = [x for _, x in rows[max(0, i - 3):i] + rows[i + 1:i + 4] if x > 0]
        if nb and v > 0:
            med = sorted(nb)[len(nb) // 2]
            if not (SPIKE_LO <= v / med <= SPIKE_HI):
                continue
        out.append((d, v))
    return out


def parse_chart(res, sym, now=None):
    """Yahoo chart API の結果から、(騰落の計算に使う値, 表示する実際の終値) をそれぞれ [(日付, 値)] で返す"""
    from datetime import datetime, timezone, timedelta
    now = now or datetime.now(timezone.utc)
    meta = res.get("meta") or {}
    off = meta.get("gmtoffset") or 0
    ts = res.get("timestamp") or []
    ind = res.get("indicators") or {}
    close = ((ind.get("quote") or [{}])[0]).get("close") or []
    adj = ((ind.get("adjclose") or [{}])[0]).get("adjclose") or close
    shift = 6 * 3600 if sym in RT_SYMS else 0
    by_c, by_a = {}, {}
    for t, c, a in zip(ts, close, adj):
        if not isinstance(c, (int, float)) or isinstance(c, bool):
            continue
        if sym in CRYPTO_SYMS:
            day = datetime.fromtimestamp(t, timezone.utc).date()
        else:
            day = datetime.fromtimestamp(t + off + shift, timezone.utc).date()
        by_c[day.isoformat()] = float(c)
        by_a[day.isoformat()] = float(a) if isinstance(a, (int, float)) and not isinstance(a, bool) else float(c)
    days = sorted(by_c)
    # 取引中の足(指数・株・ETF)は終値ではないので使わない
    reg = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    if days and sym not in RT_SYMS | CRYPTO_SYMS | FX_SYMS and reg.get("start") and reg.get("end"):
        n = now.timestamp()
        if reg["start"] <= n < reg["end"] + 1200 and datetime.fromtimestamp(reg["start"] + off, timezone.utc).date().isoformat() == days[-1]:
            days = days[:-1]
    if sym in CRYPTO_SYMS and days and days[-1] >= now.date().isoformat():
        days = days[:-1]   # UTCの今日の足は途中
    ret = _drop_spikes([(d, by_a[d]) for d in days])
    ok = {d for d, _ in ret}
    return ret, [(d, by_c[d]) for d in days if d in ok]


def _get_chart(sym, host):
    import urllib.parse
    import urllib.request
    url = (f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}"
           "?range=1y&interval=1d&events=div%7Csplit")
    req = urllib.request.Request(url, headers={"User-Agent": _eb()._UA})
    with urllib.request.urlopen(req, timeout=20) as res:
        return json.loads(res.read().decode())["chart"]["result"][0]


def us_close_rows(res, hour=16):
    """1時間足から、米国の取引日ごとに米東部 hour 時直前の値を [(日付, 値)] で返す(ビットコイン用)"""
    from datetime import datetime, timezone
    ts = res.get("timestamp") or []
    closes = (((res.get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
    out = {}
    for t, c in zip(ts, closes):
        if not isinstance(c, (int, float)) or isinstance(c, bool):
            continue
        et = _eb()._to_et(datetime.fromtimestamp(t, timezone.utc))
        if us_trading_day(et.date()) and 9 <= et.hour < hour:
            out[et.date().isoformat()] = float(c)   # 時刻の順に上書きされ、引け直前の足が残る
    return sorted(out.items())


def _get_hourly(sym, host):
    import urllib.parse
    import urllib.request
    url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=1mo&interval=60m"
    req = urllib.request.Request(url, headers={"User-Agent": _eb()._UA})
    with urllib.request.urlopen(req, timeout=20) as res:
        return json.loads(res.read().decode())["chart"]["result"][0]


def fetch_fut(now=None, get=None):
    """シカゴの日経平均先物(track.FUT_SYM)の、直近の取引の区切り(毎日 22:00 UTC。CME の引けは冬 22:00・夏 21:00 UTC)より前の
    最後の値。戻り値 (時刻 ISO(UTC、その1時間足の終わり), 値)。取れなければ None(2026-12-21)"""
    from datetime import datetime, timedelta, timezone
    import track as T
    now = now or datetime.now(timezone.utc)
    cut = now.replace(hour=22, minute=0, second=0, microsecond=0)
    if cut > now:
        cut -= timedelta(days=1)
    for host in ("query1", "query2"):
        try:
            j = (get or _get_hourly)(T.FUT_SYM, host)
            bars = [(t, c) for t, c in zip(j.get("timestamp") or [], ((j.get("indicators") or {}).get("quote") or [{}])[0].get("close") or [])
                    if c and t < cut.timestamp()]
        except Exception as e:  # 次の取得元へ
            print(f"    [Yahoo {T.FUT_SYM} 1時間足 {host}] 取得失敗 {type(e).__name__}")
            continue
        if bars:
            t, c = bars[-1]
            end = datetime.fromtimestamp(min(t + 3600, cut.timestamp()), timezone.utc)
            return end.strftime("%Y-%m-%dT%H:%M"), c
    return None


def fetch_one(sym, now=None):
    """1銘柄を取得。query1 → query2 の順に試す。戻り値 (騰落用の行, 終値の行)"""
    if sym in FX_SYMS:
        rows, _ok = _eb()._yahoo_fx_rows(sym, now=now)   # 米東部17時の値(本体と同じ)
        return rows, rows
    if sym in CRYPTO_SYMS:
        # 日足は日が抜けることがある(2026-11-25が無かった)。直近1か月は米国株の引け(米東部16時)の値で置き換える
        daily, _ = parse_chart(_get_chart(sym, "query1"), sym, now)
        recent = []
        for host in ("query1", "query2"):
            try:
                recent = us_close_rows(_get_hourly(sym, host))
                break
            except Exception as e:
                print(f"    [Yahoo {sym} 1時間足 {host}] 取得失敗 {type(e).__name__}")
        if recent:
            rows = [r for r in daily if r[0] < recent[0][0]] + recent
            return rows, rows
        return daily, daily
    err = None
    for host in ("query1", "query2"):
        try:
            res = _get_chart(sym, host)
            rows, close = parse_chart(res, sym, now)
        except Exception as e:  # 次の取得元へ
            err = e
            continue
        gaps = null_days(res, now)
        if gaps:
            try:
                had = {d for d, _ in close}
                rows, close = fill_gaps(rows, close, gaps, _get_hourly(sym, host))
                added = sorted({d for d, _ in close} - had)
                if added:
                    APPROX[sym] = added
            except Exception as e:
                print(f"    [Yahoo {sym} 1時間足] 抜けた日の補完に失敗 {type(e).__name__}")
        return rows, close
    raise err


APPROX = {}   # 1時間足で補った(引けの売買を含まない概算の)日 {銘柄: [日付]}


def null_days(res, now=None, days=30):
    """日足で終値が空(null)の、終わった取引日(現地の日付)。Yahooは引け後もしばらく空のことがある(^N225 2026-11-26)"""
    from datetime import datetime, timezone, timedelta
    now = now or datetime.now(timezone.utc)
    off = (res.get("meta") or {}).get("gmtoffset") or 0
    today = datetime.fromtimestamp(now.timestamp() + off, timezone.utc).date()
    close = (((res.get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
    out = []
    for t, c in zip(res.get("timestamp") or [], close):
        d = datetime.fromtimestamp(t + off, timezone.utc).date()
        if c is None and d < today and today - d <= timedelta(days=days) and d.weekday() < 5:
            out.append(d.isoformat())
    return out


def fill_gaps(rows, close, gaps, hourly):
    """空の日を、その日の最後の1時間足の値で埋める。騰落用の値は前日の調整比率を掛ける"""
    from datetime import datetime, timezone
    off = (hourly.get("meta") or {}).get("gmtoffset") or 0
    hc = (((hourly.get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
    last = {}
    for t, c in zip(hourly.get("timestamp") or [], hc):
        if isinstance(c, (int, float)) and not isinstance(c, bool):
            last[datetime.fromtimestamp(t + off, timezone.utc).date().isoformat()] = float(c)
    have = {d for d, _ in close}
    add = {d: last[d] for d in gaps if d in last and d not in have}
    if not add:
        return rows, close
    ratio = dict((d, a / c) for (d, a), (_, c) in zip(rows, close) if c)
    def merged(seq, adj):
        out = dict(seq)
        for d, v in add.items():
            prev = [x for x in sorted(out) if x < d]
            out[d] = v * (ratio.get(prev[-1], 1.0) if adj and prev else 1.0)
        return sorted(out.items())
    print(f"    [Yahoo 1時間足] 日足が空の日を補完: {', '.join(sorted(add))}")
    return merged(rows, True), merged(close, False)


def fetch_all(fetch=None, now=None, sleep=time.sleep, waits=None, fetch_movers_fn=None):
    """全銘柄を取得し、各市場の最新の取引日と照らす。遅れ・失敗の銘柄は時間をおいて取り直す。
    戻り値 {"rows": {記号: 騰落用の行}, "close": {記号: 終値の行}, "quality": {...}}"""
    from datetime import date, datetime, timezone
    now = now or datetime.now(timezone.utc)
    waits = RETRY_WAITS if waits is None else waits
    if fetch is None:
        fetch = lambda s: fetch_one(s, now)   # noqa: E731
        fetch_movers_fn = fetch_movers_fn or fetch_movers
    syms = [s for s, _, _ in all_symbols()]
    rows, close, fails = {}, {}, {}
    APPROX.clear()
    exp_us = expected_us_date(now)

    def expected(sym):
        reg = region(sym)
        if reg == "us":
            return exp_us
        mates = [rows[s][-1][0] for s in rows if region(s) == reg]
        return max(mates) if mates else None   # 同じ市場の銘柄でいちばん新しい日(祝日でもそろう)

    def get(todo):
        for s in todo:
            try:
                r, c = fetch(s)
            except Exception as e:  # 1銘柄の失敗で止めない
                fails[s] = f"{type(e).__name__}"
                continue
            if len(r) >= 70:
                rows[s], close[s] = r, c
                fails.pop(s, None)
            else:
                fails[s] = f"データが少ない({len(r)}日)"

    def holiday_like(s):
        """欧州・アジアの指数の遅れは、その国の休場のことが多い(2026-12-24: ドイツの休場で「データが揃っていない」とし、取り直しで更新も7分遅れた)。
        参考の指数なので10日までの遅れは取り直さず、「揃っていない」にも数えない(古い印は付ける)"""
        if region(s) not in ("eu", "asia") or not expected(s):
            return False
        return (date.fromisoformat(expected(s)) - date.fromisoformat(rows[s][-1][0])).days <= 10

    def late():
        return [s for s in syms if s not in rows or (expected(s) and rows[s][-1][0] < expected(s) and not holiday_like(s))]
    get(syms)
    for w in waits:
        todo = late()
        if not todo:
            break
        print(f"  深掘り用: 遅れ・失敗 {len(todo)}銘柄({', '.join(todo[:8])}…)→ {w}秒後に取り直す")
        sleep(w)
        get(todo)
    # 米国株の最新の取引日より後の値(原油などの翌日の取引の途中の値、為替の当日分)は使わない
    for s in list(rows):
        if region(s) == "us":
            rows[s] = [x for x in rows[s] if x[0] <= exp_us]
            close[s] = [x for x in close[s] if x[0] <= exp_us]
    stale = {s: rows[s][-1][0] for s in rows if expected(s) and rows[s][-1][0] < expected(s)}
    movers, merr = [], []
    if fetch_movers_fn:
        try:
            movers, merr = fetch_movers_fn(exp_us)
        except Exception as e:  # 動的な銘柄が取れなくても、固定の銘柄で分析する
            merr = [f"{type(e).__name__}"]
    q = {"expected_us": exp_us, "expected_jp": expected("1306.T"), "movers": len(movers), "movers_errors": merr, "missing": sorted(set(syms) - set(rows)),
         "stale": stale, "fails": fails, "checks": cross_checks(rows, close),
         "approx": {k: v for k, v in APPROX.items() if k in rows}}
    q["complete"] = not q["missing"] and all(holiday_like(s) for s in stale) and all(c["ok"] for c in q["checks"])
    index_adjust(rows, close, q["checks"])
    print(f"  深掘り用: {len(rows)}/{len(syms)}銘柄 米国の取引日 {exp_us} 遅れ {len(stale)} 欠け {len(q['missing'])}"
          f" 照合 {'OK' if all(c['ok'] for c in q['checks']) else 'ずれあり'}")
    return {"rows": rows, "close": close, "quality": q, "movers": movers}


def spy_ex_div_day(d):
    """SPYの配当落ちの日(3・6・9・12月の第3金曜日)か。d は YYYY-MM-DD"""
    from datetime import date
    try:
        x = date.fromisoformat(d)
    except ValueError:
        return False
    return x.month % 3 == 0 and x.weekday() == 4 and 15 <= x.day <= 21


def index_adjust(rows, close, checks):
    """「S&P 500」として使うSPYの値動きを、指数(^GSPC)の値動きにそろえる。最後の値(SPYの値段)はそのまま。
    2026-12-18: 配当落ちで SPY +1.15% / 指数 +1.46%。12-21: SPY +0.56% / 指数 +0.66% で、分析の文と画面の数字が食い違った。
    照合が不合格の日・日付がそろわない日・重なりが短い時は触らない"""
    spy, ix = rows.get("SPY") or [], close.get("^GSPC") or []
    c = next((x for x in checks if "SPY" in x["name"]), None)
    if not (c and c["ok"] and spy and ix and spy[-1][0] == ix[-1][0]):
        return
    ref = dict(ix)
    days = [t for t, _ in spy]
    if any(not ref.get(t) for t in days[-min(len(days), 70):]):   # 直近に欠けがあると、つぎ目で偽の騰落が出る
        return
    k, first = spy[-1][1] / ix[-1][1], next(n for n in range(len(days)) if all(ref.get(t) for t in days[n:]))
    head = ref[days[first]] * k / spy[first][1]   # 指数が無い古い日は、つぎ目がなめらかになるようSPYの値を縮める
    rows["SPY"] = [(t, v * head if n < first else ref[t] * k) for n, (t, v) in enumerate(spy)]
    rows["SPY"][-1] = spy[-1]
    if abs(c["a"] - c["b"]) >= 0.05:
        print(f"    [照合] S&P 500の騰落を指数に合わせた({c['date']}: SPY {c['a']:+.2f}% → 指数 {c['b']:+.2f}%)")


def cross_checks(rows, close):
    """別の値と照らして、取得した値が正しいかを確かめる(同じ日の騰落の差が小さいこと)"""
    out = []

    def day_chg(r, d):
        dd = dict(r)
        ks = [k for k, _ in r]
        if d not in dd or ks.index(d) == 0:
            return None
        p = dd[ks[ks.index(d) - 1]]
        return (dd[d] / p - 1) * 100 if p else None
    if "SPY" in rows and "^GSPC" in close:
        d = rows["SPY"][-1][0]
        a, b = day_chg(rows["SPY"], d), day_chg(close["^GSPC"], d)
        if a is not None and b is not None:
            c = {"name": "S&P 500 ETF(SPY)とS&P 500指数", "date": d, "a": round(a, 2), "b": round(b, 2),
                 "ok": abs(a - b) <= 0.3}
            # SPYは3・6・9・12月の第3金曜日が配当落ち(約0.3%)。Yahooが配当を反映するまで、その日だけSPYが指数より低く出る
            if not c["ok"] and spy_ex_div_day(d) and 0 < b - a <= 0.6:
                c["ok"], c["note"] = True, "SPYの配当落ちの日(差は配当の分)"
            out.append(c)
    if "^TNX" in close:
        try:
            tr = dict(_eb().treasury_rows("10 Yr"))
            d = close["^TNX"][-1][0]
            if d in tr:
                a, b = close["^TNX"][-1][1], tr[d]
                out.append({"name": "米10年債利回り(Yahoo)と米国財務省", "date": d, "a": round(a, 3), "b": round(b, 3),
                            "ok": abs(a - b) <= 0.05})
        except Exception as e:  # 財務省が取れない日は照合を飛ばす
            print(f"    [照合 10年債] 財務省のCSVが取れない({type(e).__name__})")
    return out


# ---------- 2. 特徴量 ----------
YIELD_SYMS = {s for s, _, k in CROSS if k == "yield"}
LEVEL_SYMS = {s for s, _, k in CROSS if k == "level"}


def _daily(rows, sym):
    """[(日付, 1日の変化)]。利回りはbp(0.01%)、それ以外は%"""
    out = []
    for (d0, v0), (d1, v1) in zip(rows, rows[1:]):
        if sym in YIELD_SYMS:
            out.append((d1, (v1 - v0) * 100))
        elif v0:
            out.append((d1, (v1 / v0 - 1) * 100))
    return out


def _std(xs):
    if len(xs) < 10:
        return None
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) or None


def _chg(rows, sym, h):
    if len(rows) <= h:
        return None
    v0, v1 = rows[-1 - h][1], rows[-1][1]
    if sym in YIELD_SYMS:
        return (v1 - v0) * 100
    return (v1 / v0 - 1) * 100 if v0 else None


def _sma(rows, n):
    if len(rows) < n:
        return None
    return sum(v for _, v in rows[-n:]) / n


def _r(x, nd=2):
    return None if x is None else round(x, nd)


def features(rows, close=None, stale=None):
    """記号ごとの特徴量。z = 変化 ÷ (ふだんの1日の値動き × √日数)。|z|が2を超えると、めったにない大きさ。
    騰落は配当を調整した値、水準(last)は実際の終値。遅れている銘柄は1日の値を出さない(古い日の動きを今日の動きと見せない)"""
    names = {s: (n, g) for s, n, g in all_symbols()}
    close, stale = close or {}, stale or {}
    out = {}
    for sym, r in rows.items():
        name, group = names.get(sym, (sym, ""))
        if group in ("check", "heavy_us", "heavy_jp"):
            continue
        daily = _daily(r, sym)
        sd = _std([x for _, x in daily[-61:-1]])   # 当日を除いた直近60日
        cr = close.get(sym) or r
        lastv = cr[-1][1]
        f = {"sym": sym, "name": name, "group": group, "date": r[-1][0], "last": _r(lastv, 4),
             "recent": [[d, _r(x)] for d, x in daily[-6:]],   # 直近の日ごとの変化(日本と米国の時間の順番に使う)
             "prev": _r(cr[-2][1], 4) if len(cr) > 1 else None,   # 前日の実際の終値(電光掲示板の値幅に使う)
             "unit": "bp" if sym in YIELD_SYMS else "%", "sd": _r(sd, 3)}
        for h in (1, 5, 20, 60):
            c = _chg(r, sym, h)
            f[f"c{h}"] = _r(c)
            f[f"z{h}"] = _r(c / (sd * math.sqrt(h)), 2) if (c is not None and sd) else None
        s50, s200 = _sma(r, 50), _sma(r, 200)
        f["above50"] = None if s50 is None else r[-1][1] > s50
        f["above200"] = None if s200 is None else r[-1][1] > s200
        f["dist50"] = _r((r[-1][1] / s50 - 1) * 100) if s50 and sym not in YIELD_SYMS else None
        if sym in stale:
            f["stale"] = True
            for k in ("c1", "z1"):
                f[k] = None
        out[sym] = f
    # 対ベンチマーク(米国はS&P 500、日本はTOPIX)
    for sym, f in out.items():
        bench = {"us": "SPY", "jp": "1306.T"}.get(f["group"])
        if bench and bench in out:
            for h in (1, 5, 20):
                a, b = f.get(f"c{h}"), out[bench].get(f"c{h}")
                f[f"rs{h}"] = _r(a - b) if a is not None and b is not None else None
    return out


def _mean_daily(rows, syms):
    """複数銘柄の1日の変化の平均を日付ごとに(全銘柄がそろった日だけ)"""
    per = [dict(_daily(rows[s], s)) for s in syms if s in rows]
    if len(per) != len(syms):
        return None
    days = sorted(set.intersection(*[set(p) for p in per]))
    return [(d, sum(p[d] for p in per) / len(per)) for d in days]


def signals(rows):
    """資金の流れ。買い側の平均 − 売り側の平均を、1日・5日・20日で。z値も付ける"""
    out = []
    for sid, name, buy, sell, meaning in SIGNALS:
        a, b = _mean_daily(rows, buy), _mean_daily(rows, sell)
        if not a or not b:
            continue
        bd = dict(b)
        spread = [(d, x - bd[d]) for d, x in a if d in bd]
        if len(spread) < 61:
            continue
        sd = _std([x for _, x in spread[-61:-1]])
        s = {"id": sid, "name": name, "meaning": meaning, "date": spread[-1][0]}
        for h in (1, 5, 20):
            c = sum(x for _, x in spread[-h:])
            s[f"c{h}"] = _r(c)
            s[f"z{h}"] = _r(c / (sd * math.sqrt(h)), 2) if sd else None
        out.append(s)
    return out


def breadth(feat, group):
    xs = [f for f in feat.values() if f["group"] == group]
    if not xs:
        return None
    up = sum(1 for f in xs if (f.get("c1") or 0) > 0)
    a50 = sum(1 for f in xs if f.get("above50"))
    return {"n": len(xs), "up1": up, "above50": a50}


# ---------- 2b. 指数を動かした銘柄(固定の主力銘柄)と、その日に大きく動いた大型株(動的) ----------
# 2026-11-26の検証(過去250日、前150日で推定し残り約100日で確かめた):
#   日経平均−TOPIXの差は、17業種だけで77%、主力10銘柄を加えると92%まで説明できる(値がさ株の影響が大きい)
#   米国の時価総額加重−均等加重の差は、セクターで96%、主力を加えて97%。説明力の上乗せは小さいが、
#   ±1%以上動いた日の約3割で、1銘柄が巨大株の影響の半分以上を占める(どの会社かを名指しできる)
#   その日の値動き上位75件のうち、時価総額1000億ドル以上は13件で、半導体などその日の主役が入っていた
HEAVY_US = [("NVDA", "エヌビディア"), ("MSFT", "マイクロソフト"), ("AAPL", "アップル"), ("AMZN", "アマゾン"),
            ("GOOGL", "アルファベット"), ("META", "メタ"), ("AVGO", "ブロードコム"), ("TSLA", "テスラ"),
            ("BRK-B", "バークシャー・ハサウェイ"), ("JPM", "JPモルガン")]
HEAVY_JP = [("9983.T", "ファーストリテイリング"), ("8035.T", "東京エレクトロン"), ("6857.T", "アドバンテスト"),
            ("9984.T", "ソフトバンクグループ"), ("4063.T", "信越化学"), ("6954.T", "ファナック"), ("6758.T", "ソニーグループ"),
            ("7203.T", "トヨタ自動車"), ("8306.T", "三菱UFJ"), ("6501.T", "日立製作所")]
MOVER_MIN_CAP = 5e10      # 動的に拾う大型株の下限(500億ドル)。小型株の急騰・急落は指数の説明に使えない
MOVER_MIN_MOVE = 2.0      # 値動き上位から拾う下限(%)
SCREENS = ("day_gainers", "day_losers", "most_actives")


def _ridge(y, X, lam=0.5):
    """切片つきの最小二乗(小さな正則化)。重みを返す"""
    k = len(X[0]) + 1
    A = [[0.0] * k for _ in range(k)]
    b = [0.0] * k
    for yi, xi in zip(y, X):
        v = [1.0] + list(xi)
        for i in range(k):
            b[i] += v[i] * yi
            for j in range(k):
                A[i][j] += v[i] * v[j]
    for i in range(1, k):
        A[i][i] += lam
    for i in range(k):
        p = max(range(i, k), key=lambda r: abs(A[r][i]))
        A[i], A[p], b[i], b[p] = A[p], A[i], b[p], b[i]
        for r in range(k):
            if r != i and A[i][i]:
                f = A[r][i] / A[i][i]
                A[r] = [x - f * y_ for x, y_ in zip(A[r], A[i])]
                b[r] -= f * b[i]
    return [b[i] / A[i][i] if A[i][i] else 0.0 for i in range(k)]


def contributions(rows, index, bench, heavy, stale=None):
    """指数(index)と幅広い指標(bench)の差を、主力銘柄の「benchとの差」に分ける。
    重みは前日までの約1年で推定し(当日を推定に使わない)、当日と5日の寄与を出す"""
    stale = stale or {}
    syms = [s for s, _ in heavy if s in rows and s not in stale]
    if index not in rows or bench not in rows or len(syms) < 5:
        return None
    rr = {s: dict((b[0], (b[1] / a[1] - 1) * 100) for a, b in zip(rows[s], rows[s][1:])) for s in syms + [index, bench]}
    days = sorted(set.intersection(*[set(v) for v in rr.values()]))
    if len(days) < 120:
        return None
    last = days[-1]
    if last != rows[index][-1][0]:
        return None   # 主力銘柄の当日分が欠けている
    hist = days[:-1]
    y = [rr[index][d] - rr[bench][d] for d in hist]
    use = list(syms)
    for _ in range(len(syms)):   # 重みがマイナスの銘柄を外して推定し直す(指数に入っている銘柄の重みは0以上)
        X = [[rr[s][d] - rr[bench][d] for s in use] for d in hist]
        coef = _ridge(y, X)
        neg = [s for s, c in zip(use, coef[1:]) if c < 0]
        if not neg:
            break
        use = [s for s in use if s not in neg]
    wmap = dict(zip(use, coef[1:]))
    w = [0.0] + [wmap.get(s, 0.0) for s in syms]
    names = dict(heavy)
    out = {"index": index, "bench": bench, "date": last}
    for h in (1, 5):
        ds = days[-h:]
        gap = sum(rr[index][d] - rr[bench][d] for d in ds)
        items = []
        for j, s in enumerate(syms):
            ex = sum(rr[s][d] - rr[bench][d] for d in ds)
            ret = sum(rr[s][d] for d in ds)
            items.append({"sym": s, "name": names[s], "ret": _r(ret), "contrib": _r(w[j + 1] * ex), "weight": _r(w[j + 1], 3)})
        items.sort(key=lambda x: -abs(x["contrib"] or 0))
        out[f"d{h}"] = {"gap": _r(gap), "items": items}
    return out


def fetch_movers(expected_us, get=None):
    """Yahooのスクリーナーから、その日に大きく動いた大型の米国株。当日(米国の最新の取引日)の値でなければ使わない"""
    from datetime import datetime, timezone
    import urllib.request
    get = get or (lambda u: json.loads(urllib.request.urlopen(
        urllib.request.Request(u, headers={"User-Agent": _eb()._UA}), timeout=20).read().decode()))
    seen, out, errors = set(), [], []
    for sc in SCREENS:
        quotes = None
        for host in ("query1", "query2"):
            try:
                d = get(f"https://{host}.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds={sc}&count=50")
                quotes = d["finance"]["result"][0]["quotes"]
                break
            except Exception as e:
                errors.append(f"{sc} {host}: {type(e).__name__}")
        for q in quotes or []:
            sym, cap, chg, t = q.get("symbol"), q.get("marketCap") or 0, q.get("regularMarketChangePercent"), q.get("regularMarketTime")
            if not sym or sym in seen or cap < MOVER_MIN_CAP or not isinstance(chg, (int, float)) or not t:
                continue
            day = _eb()._to_et(datetime.fromtimestamp(t, timezone.utc)).date().isoformat()
            if day != expected_us or (sc != "most_actives" and abs(chg) < MOVER_MIN_MOVE):
                continue
            seen.add(sym)
            et = q.get("earningsTimestamp") or q.get("earningsTimestampStart")
            earn = bool(et and abs(et - t) <= 2 * 86400)   # 決算の発表が前後2日以内
            out.append({"sym": sym, "name": q.get("shortName") or q.get("longName") or sym, "chg": _r(chg),
                        "cap_b": round(cap / 1e9), "earnings": earn, "list": sc})
    out.sort(key=lambda x: -abs(x["chg"]))
    return out[:15], errors


# ---------- 2c. 構造の材料と「動きの型」(なぜそうなったかを、データで一段ずつたどるため) ----------
# 「リスク回避」「内部要因」のような名前で止めず、なぜそれが起きたかを
#   きっかけ(何が起きた) → 下地(なぜ効いたか: 偏り・過熱・借入) → 増幅(なぜ広がったか: 機械的な売買・損失確定) → 根本
# の順にたどる。そのための材料をプログラムで計算し、AIに渡す。
LEADERS_US = ["SMH", "XLK", "NVDA", "AVGO", "MSFT", "GOOGL", "AMZN", "META", "AAPL", "TSLA"]
LEADERS_JP = ["8035.T", "6857.T", "9984.T", "9983.T", "6758.T", "1625.T"]


def _rets(rows_s, sym):
    return dict(_daily(rows_s, sym))


def _corr(a, b):
    n = len(a)
    if n < 10:
        return None
    ma, mb = sum(a) / n, sum(b) / n
    sa = math.sqrt(sum((x - ma) ** 2 for x in a))
    sb = math.sqrt(sum((y - mb) ** 2 for y in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb) if sa and sb else None


def _avg_corr(rows, syms, start, end):
    """銘柄どうしの日々の騰落の相関の平均(start〜end の日の範囲、末尾から数えた位置)"""
    rs = [_rets(rows[s], s) for s in syms if s in rows]
    if len(rs) < 4:
        return None
    days = sorted(set.intersection(*[set(r) for r in rs]))
    days = days[len(days) - start:len(days) - end] if end else days[len(days) - start:]
    vals = []
    for i in range(len(rs)):
        for j in range(i + 1, len(rs)):
            c = _corr([rs[i][d] for d in days], [rs[j][d] for d in days])
            if c is not None:
                vals.append(c)
    return _r(sum(vals) / len(vals), 2) if vals else None


def _rv(rows_s, sym, n):
    r = [x for _, x in _daily(rows_s, sym)][-n:]
    if len(r) < n:
        return None
    m = sum(r) / n
    return _r(math.sqrt(sum((x - m) ** 2 for x in r) / (n - 1)) * math.sqrt(252), 1)


def _crosses(rows_s, look=15):
    """直近 look 日に下抜け・上抜けした移動平均線(トレンド追随の売買が出やすい水準)"""
    closes = [v for _, v in rows_s]
    out = []
    for n in (50, 100, 200):
        if len(closes) < n + look + 1:
            continue
        for k in range(len(closes) - look, len(closes)):
            s_now = sum(closes[k - n + 1:k + 1]) / n
            s_prev = sum(closes[k - n:k]) / n
            if closes[k - 1] >= s_prev and closes[k] < s_now:
                out.append({"ma": n, "dir": "下抜け", "date": rows_s[k][0]})
            elif closes[k - 1] <= s_prev and closes[k] > s_now:
                out.append({"ma": n, "dir": "上抜け", "date": rows_s[k][0]})
    return out


def structure(rows, feat, sigs):
    """構造の材料: 先導役の過熱と巻き戻し、相関(一斉売りか入れ替えか)、株と債券の関係、変動率の急上昇、
    トレンド追随の売買が出やすい水準、逃避先の動き。最後に「動きの型」を点数で判定する"""
    out = {}
    lead = []
    for s in LEADERS_US + LEADERS_JP:
        r = rows.get(s)
        if not r or len(r) < 200:
            continue
        closes = [v for _, v in r]
        w = closes[-252:]
        ih = max(range(len(w)), key=lambda i: w[i])
        hi, lo_before_hi = w[ih], min(w[:ih + 1])   # 1年の高値と、その高値までの安値
        name = (feat.get(s) or {}).get("name") or dict(HEAVY_US + HEAVY_JP).get(s, s)
        lead.append({"sym": s, "name": name, "run_1y": _r((closes[-1] / w[0] - 1) * 100),
                     "run_to_high": _r((hi / lo_before_hi - 1) * 100), "from_high": _r((closes[-1] / hi - 1) * 100),
                     "c20": _r((closes[-1] / closes[-21] - 1) * 100)})
    out["leaders"] = lead
    us_sec = [s for s, _ in US_SECTORS if s != "SMH"]
    jp_sec = [s for s, _ in JP_SECTORS]
    out["corr"] = {"us_20": _avg_corr(rows, us_sec, 20, 0), "us_prev": _avg_corr(rows, us_sec, 140, 20),
                   "jp_20": _avg_corr(rows, jp_sec, 20, 0), "jp_prev": _avg_corr(rows, jp_sec, 140, 20)}
    sb = {}
    if "SPY" in rows and "TLT" in rows:
        a, b = _rets(rows["SPY"], "SPY"), _rets(rows["TLT"], "TLT")
        days = sorted(set(a) & set(b))
        sb = {"corr20": _r(_corr([a[d] for d in days[-20:]], [b[d] for d in days[-20:]]), 2),
              "corr120": _r(_corr([a[d] for d in days[-120:]], [b[d] for d in days[-120:]]), 2)}
    out["stock_bond"] = sb
    out["vol"] = {"spy_rv20": _rv(rows.get("SPY", []), "SPY", 20), "spy_rv120": _rv(rows.get("SPY", []), "SPY", 120),
                  "n225_rv20": _rv(rows.get("^N225", []), "^N225", 20), "n225_rv120": _rv(rows.get("^N225", []), "^N225", 120),
                  "vix": (feat.get("^VIX") or {}).get("last")}
    out["crosses"] = {s: _crosses(rows[s]) for s in ("SPY", "^N225", "SMH") if s in rows}
    out["havens"] = {s: {"name": feat[s]["name"], "c5": feat[s].get("c5"), "c20": feat[s].get("c20")}
                     for s in ("TLT", "GC=F", "JPY=X", "XLU", "XLP") if s in feat}
    out["spy_c5"] = (feat.get("SPY") or {}).get("c5")
    out["types"] = move_types(feat, sigs, out)
    return out


TYPE_MIN_SCORE = 2.0   # 証拠の点の合計がこれ未満の日は型を決めない(弱い証拠1つで「100%」と出さない)
QUIET_TYPE = "はっきりした型なし"


def move_types(feat, sigs, st, h=5):
    """直近 h 日の動きの型を、データの証拠の数と強さで判定する(合計100%)。各型の証拠は文章で残す。
    2026-11-30 空想の相場の試験で見直し: 上昇の型が無く、利下げ期待の株高を「成長不安」、景気期待の株高を
    「金利ショック」と誤って判定していた。株の方向で証拠の読み方を分け、上昇の型を4つ足した。
    証拠が弱い日は「はっきりした型なし」とする。
    判定の基準はふだんの値動きの何倍か(z値)。固定の幅(5日で10bpなど)は、平穏な相場でも4回に1回ほど超えていた"""
    k, zk = f"c{h}", f"z{h}"
    f = lambda s, key=k: (feat.get(s) or {}).get(key)   # noqa: E731
    sg = lambda sid, key=k: (_sig(sigs, sid) or {}).get(key)   # noqa: E731
    spx, tnx, tlt, vix = f("SPY"), f("^TNX"), f("TLT"), f("^VIX")
    z = lambda s: f(s, zk)   # noqa: E731
    zs = lambda sid: sg(sid, zk) if sg(sid) is not None else None   # noqa: E731
    ge = lambda x, t: x is not None and x >= t   # noqa: E731
    le = lambda x, t: x is not None and x <= t   # noqa: E731
    names = ("金利ショック", "成長不安・リスク回避", "内部の入れ替え", "過熱の巻き戻し(ポジション解消)", "インフレ・資源高",
             "金利低下・緩和期待の上昇", "景気期待・リスクオン", "主力株(AI・半導体)主導の上昇", "下げの後の反発(恐怖の後退)")
    T = {n: {"score": 0.0, "evidence": []} for n in names}

    def add(t, w, text):
        T[t]["score"] += w
        T[t]["evidence"].append(text)
    if spx is None:
        return []
    sz = z("SPY")
    down, up = (sz <= -0.5, sz >= 0.5) if sz is not None else (spx < 0, spx > 0)   # ふだんの半分にも満たない動きは上げ下げと見ない
    # 下げの型
    if ge(z("^TNX"), 1) and down:
        add("金利ショック", 2, f"10年債利回りが{h}日で{tnx:+.0f}bp上昇する中で株が下落")
    if tlt is not None and tlt < 0 and down and (tnx or 0) > 0:
        add("金利ショック", 1, f"株と国債(TLT {tlt:+.2f}%)が同時に下落")
    if le(zs("rate_sens"), -1) and (tnx or 0) > 0 and not up:
        add("金利ショック", 1, f"金利に敏感な不動産・公益がS&P 500より{sg('rate_sens'):+.2f}%弱い")
    if le(z("^TNX"), -1) and down:
        add("成長不安・リスク回避", 1.5, f"株が下がる中で10年債利回りが{h}日で{tnx:+.0f}bp低下(債券に資金が逃げた)")
    if le(zs("credit"), -1):
        add("成長不安・リスク回避", 2, f"ハイイールド債が同じ期間の米国債より{sg('credit'):+.2f}%弱い(信用への警戒)")
    if ge(z("^VIX"), 1) and not up:
        add("成長不安・リスク回避", 1, f"VIXが{h}日で{vix:+.2f}%上昇")
    if le(zs("cyc_def"), -1) and not up:   # 上げの日の守りの株高は、金利低下で買われた分が多い
        add("成長不安・リスク回避", 1, f"景気敏感株がディフェンシブ株より{sg('cyc_def'):+.2f}%弱い")
    if le(zs("cu_au"), -1.2) and not up:
        add("成長不安・リスク回避", 0.5, f"銅が金より{sg('cu_au'):+.2f}%弱い(景気への警戒)")
    c = st.get("corr") or {}
    if ge(zs("breadth"), 1) and not up:
        add("内部の入れ替え", 2, f"均等加重が時価総額加重より{sg('breadth'):+.2f}%強い(多くの銘柄は持ちこたえ、巨大株が売られた)")
    if le(zs("semi"), -1.2) and up:
        add("内部の入れ替え", 1.5, f"指数は上がったが、半導体はS&P 500より{sg('semi'):+.2f}%弱い(主役から出遅れ株への乗り換え)")
    if c.get("us_20") is not None and c.get("us_prev") is not None and c["us_prev"] - c["us_20"] >= 0.1:
        add("内部の入れ替え", 1, f"セクターどうしの相関が{c['us_prev']}→{c['us_20']}と低下(一斉の売買ではない)")
    if ge(zs("rate_sens"), 1) and down:
        add("内部の入れ替え", 0.5, f"株が下がる中で不動産・公益はS&P 500より{sg('rate_sens'):+.2f}%強い")
    # 先導役の巻き戻しは「今まさに下げている」時だけ(何週間も前に高値から下げた分で、今日の型を決めない)
    hot = [x for x in st.get("leaders") or [] if (x.get("run_to_high") or 0) >= 40 and (x.get("from_high") or 0) <= -10
           and (x.get("c20") or 0) <= -5]
    if hot and not up:
        add("過熱の巻き戻し(ポジション解消)", 1 + min(2, len(hot) * 0.5),
            "大きく上げていた先導役が高値から急落: " + "、".join(f"{x['name']}(安値から高値まで{x['run_to_high']:+.0f}%、高値から{x['from_high']:+.1f}%)" for x in hot[:4]))
    if c.get("us_20") is not None and c.get("us_prev") is not None and c["us_20"] - c["us_prev"] >= 0.15 and down:
        add("過熱の巻き戻し(ポジション解消)", 1, f"セクターどうしの相関が{c['us_prev']}→{c['us_20']}に上昇(まとめて売られた)")
    v = st.get("vol") or {}
    if v.get("spy_rv20") and v.get("spy_rv120") and v["spy_rv20"] >= v["spy_rv120"] * 1.4 and not up:
        add("過熱の巻き戻し(ポジション解消)", 1, f"S&P 500の実際の変動率が{v['spy_rv120']}%→{v['spy_rv20']}%に急上昇(変動率で量を決める運用の売りが出やすい)")
    if le(zs("semi"), -1.2) and not up:
        add("過熱の巻き戻し(ポジション解消)", 1, f"半導体がS&P 500より{sg('semi'):+.2f}%弱い")
    gold20 = (feat.get("GC=F") or {}).get("c20")
    if gold20 is not None and gold20 <= -5 and (f("SPY", "c20") or 0) < 0 and not up:
        add("過熱の巻き戻し(ポジション解消)", 1, f"逃避先の金まで20日で{gold20:+.2f}%下落(損失を埋めるための現金化・利益の出ている資産の売り)")
    oil = f("CL=F")
    if ge(z("CL=F"), 1.2) and (tnx or 0) > 0:
        add("インフレ・資源高", 2, f"原油が{h}日で{oil:+.2f}%上昇し、利回りも上昇")
    # 上げの型
    if le(z("^TNX"), -1) and up:
        add("金利低下・緩和期待の上昇", 2, f"10年債利回りが{h}日で{tnx:+.0f}bp低下する中で株が上昇")
    if ge(zs("rate_sens"), 1) and up and (tnx or 0) < 0:
        add("金利低下・緩和期待の上昇", 1, f"金利に敏感な不動産・公益がS&P 500より{sg('rate_sens'):+.2f}%強い")
    if ge(zs("small"), 1) and up and (tnx or 0) < 0:
        add("金利低下・緩和期待の上昇", 0.5, f"金利に敏感な小型株が大型株より{sg('small'):+.2f}%強い")
    if ge(zs("cyc_def"), 1) and up:
        add("景気期待・リスクオン", 1.5, f"景気敏感株がディフェンシブ株より{sg('cyc_def'):+.2f}%強い")
    if ge(zs("credit"), 1) and up:
        add("景気期待・リスクオン", 1, f"ハイイールド債が同じ期間の米国債より{sg('credit'):+.2f}%強い(信用の不安が和らいだ)")
    s20 = f("SPY", "c20")
    prior = (s20 - spx) if s20 is not None and h < 20 else None   # この h 日より前の約(20−h)日の動き
    rebound = up and prior is not None and prior <= -2
    if rebound:
        add("下げの後の反発(恐怖の後退)", 1.5, f"S&P 500はその前の約{20 - h}日で{prior:+.2f}%下げた後、{h}日で{spx:+.2f}%戻した")
    if le(z("^VIX"), -1) and up:
        add("下げの後の反発(恐怖の後退)" if rebound else "景気期待・リスクオン", 1, f"VIXが{h}日で{vix:+.2f}%低下(恐怖が和らいだ)")
    if ge(zs("cu_au"), 1.2) and up:
        add("景気期待・リスクオン", 0.5, f"銅が金より{sg('cu_au'):+.2f}%強い(景気への期待)")
    if ge(zs("breadth"), 1) and up:
        add("景気期待・リスクオン", 1, f"均等加重が時価総額加重より{sg('breadth'):+.2f}%強い(上昇が幅広い銘柄に広がった)")
    if ge(zs("semi"), 1.2) and up:
        add("主力株(AI・半導体)主導の上昇", 1.5, f"半導体がS&P 500より{sg('semi'):+.2f}%強い")
    if le(zs("breadth"), -1) and up:
        add("主力株(AI・半導体)主導の上昇", 1, f"均等加重が時価総額加重より{sg('breadth'):+.2f}%弱い(上昇は一部の大型株頼み)")
    tot = sum(t["score"] for t in T.values())
    if tot < TYPE_MIN_SCORE:
        return [{"type": QUIET_TYPE, "share": 100, "score": round(tot, 1),
                 "evidence": [f"S&P 500の{h}日の動きは{spx:+.2f}%" + (f"(ふだんの{abs(sz):.1f}倍)" if sz is not None else "")
                              + "。型を決められるほどの証拠がそろっていない"]}]
    res = [{"type": n, "share": round(t["score"] / tot * 100), "score": round(t["score"], 1), "evidence": t["evidence"]}
           for n, t in T.items() if t["score"] > 0]
    return sorted(res, key=lambda x: -x["share"])


def chain_material(st):
    """データで確かめられた因果の段の下書き(下地・増幅)。AIはこの数字を段に使い、きっかけ(ニュース)と根本をつなぐ"""
    out = []
    hot = [x for x in st.get("leaders") or [] if (x.get("run_to_high") or 0) >= 40 and (x.get("from_high") or 0) <= -10]
    if hot:
        out.append(("下地", "先導役が短期間に大きく上げ、多くの投資家が同じ方向に賭けていた: " + "、".join(
            f"{x['name']}は1年の安値から高値まで{x['run_to_high']:+.0f}%上げた後、高値から{x['from_high']:+.1f}%" for x in hot[:5]), [x["sym"] for x in hot[:5]]))
    c = st.get("corr") or {}
    if c.get("us_20") is not None and c.get("us_prev") is not None and c["us_20"] - c["us_prev"] >= 0.1:
        out.append(("増幅", f"業種を問わずまとめて売られた: セクターどうしの相関の平均が米国{c['us_prev']}→{c['us_20']}、日本{c.get('jp_prev')}→{c.get('jp_20')}に上昇", ["cyc_def"]))
    v = st.get("vol") or {}
    if v.get("spy_rv20") and v.get("spy_rv120") and v["spy_rv20"] >= v["spy_rv120"] * 1.3:
        out.append(("増幅", f"S&P 500の実際の変動率が{v['spy_rv120']}%→{v['spy_rv20']}%に上昇。変動率に合わせて株の量を決める運用(リスク・パリティなど)は、変動率が上がると機械的に株を減らす", ["^VIX"]))
    xs = [x for x in (st.get("crosses") or {}).get("SPY", []) if x["dir"] == "下抜け"]
    if xs:
        out.append(("増幅", "S&P 500が" + "、".join(f"{x['date'][5:]}に{x['ma']}日線" for x in xs) + "を下抜け。トレンドに従う運用(CTAなど)の売りの目安とされる水準", ["SPY"]))
    hv = st.get("havens") or {}
    g = (hv.get("GC=F") or {}).get("c20")
    if g is not None and g <= -5:
        out.append(("増幅", f"逃避先の金まで20日で{g:+.2f}%下落。損失を埋めるため、利益の出ている資産まで売って現金を作る動き", ["GC=F"]))
    t = (hv.get("TLT") or {}).get("c5")
    if t is not None and t >= 1 and (st.get("spy_c5") or 0) < 0:   # 株が上がった日の国債高は逃避ではない(利下げ期待)
        out.append(("下地", f"米長期国債が5日で{t:+.2f}%上昇(利回りは低下)。資金が株から安全な国債へ逃げた。金利の上昇による下げではない", ["TLT", "^TNX"]))
    return out


def structure_text(st):
    """AIに渡す文章"""
    if not st:
        return ""
    L = ["■構造の材料(なぜそうなったかを一段ずつたどるためのデータ)"]
    cm = chain_material(st)
    if cm:
        L.append("データで確かめられた因果の段の下書き(下地・増幅の段では、この具体的な数字を必ず使い、statusは『データで確認』、evidenceは[]内の記号):")
        L += [f"  [{k}] {t} [{', '.join(e)}]" for k, t, e in cm]
    ty = st.get("types") or []
    if ty:
        L.append("動きの型(直近5日、データの証拠からの判定): " + " / ".join(f"{t['type']} {t['share']}%" for t in ty))
        for t in ty:
            L.append(f"  {t['type']}の証拠: " + "、".join(t["evidence"]))
    ld = st.get("leaders") or []
    if ld:
        L.append("先導役の過熱と巻き戻し(1年の上昇率、1年の安値から高値までの上昇、高値からの下落、20日の騰落): " + "、".join(
            f"{x['name']} {x.get('run_1y')}% / {x.get('run_to_high')}% / {x.get('from_high')}% / {x.get('c20')}%" for x in ld))
    c = st.get("corr") or {}
    L.append(f"セクターどうしの相関の平均: 米国 直近20日 {c.get('us_20')}(その前の120日 {c.get('us_prev')})、日本 直近20日 {c.get('jp_20')}(その前 {c.get('jp_prev')})。"
             "高い・上がる=まとめて売買(マクロやリスク回避、ポジション解消)、低い・下がる=業種の入れ替え")
    sb = st.get("stock_bond") or {}
    if sb:
        L.append(f"株(SPY)と米長期国債(TLT)の日々の騰落の相関: 直近20日 {sb.get('corr20')}、120日 {sb.get('corr120')}。"
                 "マイナス=債券が株の下げの逃避先として機能(成長不安型)、プラス=株と債券が一緒に売られる(金利・インフレ型)")
    v = st.get("vol") or {}
    L.append(f"実際の変動率(年率): S&P 500 直近20日 {v.get('spy_rv20')}%(120日 {v.get('spy_rv120')}%)、日経平均 直近20日 {v.get('n225_rv20')}%(120日 {v.get('n225_rv120')}%)、VIX {v.get('vix')}")
    cr = st.get("crosses") or {}
    xs = [f"{s} {x['date']} {x['ma']}日線を{x['dir']}" for s, lst in cr.items() for x in lst]
    L.append("直近15日に移動平均線を抜けた所(トレンド追随の売買が出やすい): " + ("、".join(xs) if xs else "なし"))
    hv = st.get("havens") or {}
    if hv:
        L.append("逃避先の動き(5日/20日): " + "、".join(f"{v_['name']} {v_.get('c5')}%/{v_.get('c20')}%" for v_ in hv.values()))
    return "\n".join(L)


# ---------- 3. 規則にもとづく主因の候補 ----------
def _f(feat, sym, key):
    return (feat.get(sym) or {}).get(key)


def _sig(sigs, sid):
    return next((s for s in sigs if s["id"] == sid), None)


def _fmt(x, unit="%"):
    if x is None:
        return "—"
    return f"{x:+.2f}{unit}" if unit == "%" else f"{x:+.0f}{unit}"


def rule_drivers(feat, sigs, h=5, contrib=None):
    """h日の値動きの主因の候補を、強さ(z値)の順に。各候補は材料の数字つき"""
    k, zk = f"c{h}", f"z{h}"
    spx = _f(feat, "SPY", k)
    out = []

    def add(title, score, side, text, evid):
        out.append({"title": title, "score": round(abs(score), 2), "side": side, "text": text, "evidence": evid})

    tnx_z, tnx = _f(feat, "^TNX", zk), _f(feat, "^TNX", k)
    rs = _sig(sigs, "rate_sens")
    if tnx_z is not None and abs(tnx_z) >= 1 and rs and rs.get(zk) is not None and rs[zk] * tnx_z < 0:
        up = tnx_z > 0
        add("金利の上昇が株価の重し" if up else "金利の低下が株価の追い風", (abs(tnx_z) + abs(rs[zk])) / 2,
            "下落要因" if up else "上昇要因",
            f"米10年債利回りが{h}日で{_fmt(tnx, 'bp')}。金利に敏感な不動産・公益はS&P 500より{_fmt(rs[k])}"
            + ("(金利が上がると、将来の利益の今の価値が下がり、特に高PERの株と借入の多い業種が売られる)" if up else
               "(金利が下がると、将来の利益の今の価値が上がり、借入の多い業種や高PERの株の支えになる)"),
            ["^TNX", "rate_sens"])
    sm = _sig(sigs, "semi")
    if sm and sm.get(zk) is not None and abs(sm[zk]) >= 1:
        up = sm[k] > 0
        add("AI・半導体株が相場を主導" if up else "AI・半導体株の売りが相場の重し", abs(sm[zk]),
            "上昇要因" if up else "下落要因",
            f"半導体(SMH)はS&P 500より{h}日で{_fmt(sm[k])}。指数に占める比率が大きく、指数全体の方向を左右する",
            ["SMH", "semi"])
    cd = _sig(sigs, "cyc_def")
    vix_z = _f(feat, "^VIX", zk)
    if cd and cd.get(zk) is not None and abs(cd[zk]) >= 1:
        on = cd[k] > 0
        add("景気に強気な買い(リスクオン)" if on else "守りの売買(リスクオフ)", abs(cd[zk]),
            "上昇要因" if on else "下落要因",
            f"景気敏感株はディフェンシブ株より{h}日で{_fmt(cd[k])}"
            + (f"、VIXの変化は{_fmt(_f(feat, '^VIX', k))}" if vix_z is not None else ""),
            ["cyc_def", "^VIX"])
    cr = _sig(sigs, "credit")
    if cr and cr.get(zk) is not None and cr[zk] <= -1:
        add("信用への不安(社債が売られ国債へ逃避)", abs(cr[zk]), "下落要因",
            f"ハイイールド債は同じ期間の米国債(IEI)より{h}日で{_fmt(cr[k])}。株より先に動きやすい信用市場の警戒信号",
            ["HYG", "credit"])
    oil_z, oil = _f(feat, "CL=F", zk), _f(feat, "CL=F", k)
    if oil_z is not None and abs(oil_z) >= 1.2:
        up = oil > 0
        add("原油高(インフレ・利下げ遠のく懸念)" if up else "原油安(インフレ鈍化・需要減速)", abs(oil_z),
            "下落要因" if up else "中立",
            f"WTI原油が{h}日で{_fmt(oil)}。エネルギー株はS&P 500より{_fmt(_f(feat, 'XLE', 'rs' + str(h)))}", ["CL=F", "XLE"])
    dx_z, dx = _f(feat, "DX-Y.NYB", zk), _f(feat, "DX-Y.NYB", k)
    if dx_z is not None and abs(dx_z) >= 1.2:
        add("ドル高(米国外の企業と新興国に逆風)" if dx > 0 else "ドル安(米国の多国籍企業・新興国に追い風)", abs(dx_z),
            "下落要因" if dx > 0 else "上昇要因", f"ドル指数が{h}日で{_fmt(dx)}", ["DX-Y.NYB"])
    br = _sig(sigs, "breadth")
    if br and br.get(zk) is not None and br[zk] <= -1 and (spx or 0) > 0:
        add("一部の大型株頼みの上昇(相場の幅が狭い)", abs(br[zk]), "中立",
            f"S&P 500は{h}日で{_fmt(spx)}だが、均等加重は時価総額加重より{_fmt(br[k])}。上昇の土台が細い", ["RSP", "breadth"])
    if br and br.get(zk) is not None and br[zk] >= 1:
        add("大型株から幅広い銘柄への資金の移動(ローテーション)", abs(br[zk]), "中立",
            f"均等加重のS&P 500は時価総額加重より{h}日で{_fmt(br[k])}。巨大ハイテク株の比重を落とし、出遅れ株へ乗り換える動き"
            + ("。指数は下げても、多くの銘柄は持ちこたえている" if (spx or 0) < 0 else ""), ["RSP", "breadth"])
    glob = [s for s in ("^STOXX50E", "^HSI", "^N225", "^KS11") if _f(feat, s, zk) is not None]
    if len(glob) >= 3 and spx is not None:
        zs = [_f(feat, s, zk) for s in glob]
        if all(z <= -1 for z in zs) or all(z >= 1 for z in zs):
            down = zs[0] < 0
            add("世界の株が同時に" + ("下落(世界共通の不安)" if down else "上昇(世界的なリスク選好)"),
                sum(abs(z) for z in zs) / len(zs), "下落要因" if down else "上昇要因",
                "、".join(f"{feat[s]['name']}{_fmt(feat[s][k])}" for s in glob), glob)
    jy_z, jy = _f(feat, "JPY=X", zk), _f(feat, "JPY=X", k)
    ext = _sig(sigs, "jp_ext")
    if jy_z is not None and abs(jy_z) >= 1 and ext and ext.get(k) is not None and ext[k] * jy > 0:
        add("日本: 円安で輸出株が買われる" if jy > 0 else "日本: 円高で輸出株が売られる", (abs(jy_z) + abs(ext.get(zk) or 0)) / 2,
            "上昇要因" if jy > 0 else "下落要因",
            f"ドル円が{h}日で{_fmt(jy)}、外需株は内需株より{_fmt(ext[k])}", ["JPY=X", "jp_ext"])
    # 指数が一部の主力銘柄に引っ張られた(日経平均−TOPIX、時価総額加重−均等加重)
    for key, sid, label in (("jp", "jp_n225", "日経平均"), ("us", "breadth", "S&P 500")):
        c = (contrib or {}).get(key) or {}
        d = c.get(f"d{h}")
        sg = _sig(sigs, sid)
        if not d or not d["items"] or not sg or sg.get(zk) is None or abs(sg[zk]) < 1:
            continue
        top = [x for x in d["items"] if x["contrib"] is not None and abs(x["contrib"]) >= 0.15 * abs(d["gap"]) and x["contrib"] * d["gap"] > 0][:3]
        share = sum(x["contrib"] for x in top) / d["gap"] if d["gap"] else 0
        if not top or share < 0.4:
            continue
        idx_gap = "日経平均とTOPIXの差" if key == "jp" else "時価総額加重と均等加重の差"
        add(f"{label}は一部の主力銘柄に{'押し下げ' if d['gap'] < 0 else '押し上げ'}られた", abs(sg[zk]), "中立",
            f"{idx_gap}は{h}日で{_fmt(d['gap'])}。うち" + "、".join(f"{x['name']}({_fmt(x['ret'])})が{_fmt(x['contrib'])}" for x in top)
            + "(推定)。指数の動きほど、多くの銘柄は動いていない", [sid] + [x["sym"] for x in top])
    # ここまでの型に当てはまらないが、ふだんより大きく動いた資金の流れ
    used = {e for x in out for e in x["evidence"]}
    for s in sigs:
        z = s.get(zk)
        if s["id"] in used or z is None or abs(z) < 1.5:
            continue
        add(f"資金の流れ: {s['name']}が{'プラス' if z > 0 else 'マイナス'}に大きく振れた", abs(z), "中立",
            f"{h}日で{_fmt(s[k])}(ふだんの{abs(z):.1f}倍の動き)。{s['meaning']}", [s["id"]])
    out.sort(key=lambda x: -x["score"])
    return out[:6]


# ---------- 4. AIの多段分析 ----------
def _line(f):
    if f["unit"] == "bp":
        ch = " ".join(f"{h}日{_fmt(f.get('c' + str(h)), 'bp')}" for h in (1, 5, 20))
        return f"{f['sym']} {f['name']} 水準{f['last']:.2f}% {ch} (z1 {f.get('z1')}, z5 {f.get('z5')})"
    rs = f" 対指数 1日{_fmt(f.get('rs1'))} 20日{_fmt(f.get('rs20'))}" if f.get("rs1") is not None else ""
    pos = {True: "上", False: "下", None: "—"}
    return (f"{f['sym']} {f['name']} 1日{_fmt(f.get('c1'))} 5日{_fmt(f.get('c5'))} 20日{_fmt(f.get('c20'))} "
            f"60日{_fmt(f.get('c60'))} (z1 {f.get('z1')}, z5 {f.get('z5')}){rs} 50日線の{pos[f.get('above50')]}・200日線の{pos[f.get('above200')]}")


FACT_SYMS = [("SPY", "S&P 500"), ("^N225", "日経平均"), ("1306.T", "TOPIX(ETF)"), ("^TNX", "米10年債利回り"),
             ("^FVX", "米5年債利回り"), ("^IRX", "米3か月債利回り"), ("^VIX", "VIX"), ("JPY=X", "ドル円"), ("DX-Y.NYB", "ドル指数"), ("CL=F", "WTI原油")]


def facts(feat):
    """方向を取り違えやすい主な市場の動きを、言葉で(上昇・低下、円安・円高)"""
    out = []
    for sym, name in FACT_SYMS:
        f = feat.get(sym)
        if not f:
            continue
        words = []
        for h in (1, 5):
            c = f.get(f"c{h}")
            if c is None:
                continue
            # 横ばいの幅はふだんの値動きの0.25倍(下限は今までの幅)。12/01、5日で+1bpを「上昇」と渡し、AIが「金利は上昇傾向」と書いた
            tol = lambda floor: max(floor, 0.25 * (f.get("sd") or 0) * math.sqrt(h))   # noqa: E731
            if sym in YIELD_SYMS:
                w = "上昇" if c > tol(2) else "低下" if c < -tol(2) else "ほぼ横ばい"
                words.append(f"{h}日 {c:+.0f}bp({w})")
            elif sym == "JPY=X":
                w = "円安" if c > tol(0.1) else "円高" if c < -tol(0.1) else "ほぼ横ばい"
                words.append(f"{h}日 {c:+.2f}%({w})")
            else:
                w = "上昇" if c > tol(0.1) else "下落" if c < -tol(0.1) else "ほぼ横ばい"
                words.append(f"{h}日 {c:+.2f}%({w})")
        out.append(f"{name}({f['date']}): " + "、".join(words))
    import verify as V
    order = "\n".join(x for x in (V.POLICY.get("note"), time_order(feat)) if x)
    return "■事実の確認(方向をこのとおりに書く。これと逆の記述は誤り)\n" + "\n".join(out) + ("\n" + order if order else "")


ORDER_SYMS = [("SPY", "S&P 500"), ("SMH", "半導体"), ("XLK", "テクノロジー")]


def time_order(feat):
    """日本と米国の時間の順番(2026-12-15: 日経平均が+1.94%(12/14)の日に、その後に起きた米国の12/14の下落を
    日本の主因に書いた)。日本の取引日Dに効くのは、Dより前に終わった米国の取引日。米国のDの動きは翌日の日本に響く"""
    jp = feat.get("^N225") or {}
    dj = jp.get("date")
    if not dj:
        return ""
    def on(sym, d):
        for x in (feat.get(sym) or {}).get("recent") or []:
            if x[0] == d:
                return x[1]
        return None
    us_days = sorted({x[0] for x in (feat.get("SPY") or {}).get("recent") or []})
    prev = [d for d in us_days if d < dj]
    if not prev:
        return ""
    du = prev[-1]
    word = lambda c: "上昇" if c > 0.1 else "下落" if c < -0.1 else "ほぼ横ばい"
    moves = "、".join(f"{n} {_fmt(on(sym, du))}={word(on(sym, du))}" for sym, n in ORDER_SYMS if on(sym, du) is not None)
    lines = [f"■時間の順番(日本と米国。必ず守る): 日本の{dj}の取引の前に終わった米国の取引日は{du}({moves})。"
             f"日本の{dj}の値動き(日経平均 {_fmt(jp.get('c1'))})の原因には、この{du}の米国の動きを使う。"]
    spx, c1 = on("SPY", du), jp.get("c1")
    if spx is not None and c1 is not None:   # 2026-12-15: 米国から持ち越した分と日本独自の分に分ける(係数は track.CARRY_BETA)
        import track as T
        carry = T.CARRY_BETA * spx
        lines.append(f"日経平均 {_fmt(c1)} のうち、米国({du})から持ち越した分の目安は {_fmt(carry)}(S&P 500 × {T.CARRY_BETA}、過去19年の平均的な効き方)、"
                     f"残りの {_fmt(c1 - carry)} が日本独自の動き。米国の持ち越し分は米国の原因で説明し、日本独自の分は日本の材料(円相場・日銀・国内の業種や銘柄)で説明する。")
    after = [d for d in us_days if d >= dj]
    if after:
        da = after[-1]
        am = "、".join(f"{n} {_fmt(on(sym, da))}" for sym, n in ORDER_SYMS if on(sym, da) is not None)
        lines.append(f"米国の{da}の動き({am})は日本の{dj}の取引が終わった後に起きたので、日本の{dj}の原因にしない(次の日本の取引に響く)。")
    return "".join(lines)


def data_block(feat, sigs, macro=None, contrib=None, movers=None, flow=None, strat=None, st=None):
    """AIに渡すデータの表(記号つき。主張の根拠にはこの記号を使わせる)"""
    parts = [facts(feat)]
    if st:
        parts.append(structure_text(st))
    for g, title in (("style", "米国株の全体と信用"), ("us", "米国のセクター(ETF)"), ("jp", "日本の業種(TOPIX-17のETF)"),
                     ("global", "世界の株価指数"), ("cross", "金利・恐怖指数・商品・為替")):
        xs = [f for f in feat.values() if f["group"] == g]
        if xs:
            parts.append(f"■{title}(日付 {max(f['date'] for f in xs)})\n" + "\n".join(_line(f) for f in xs))
    if sigs:
        parts.append("■資金の流れ(買い側 − 売り側の騰落の差)\n" + "\n".join(
            f"{s['id']} {s['name']} 1日{_fmt(s['c1'])} 5日{_fmt(s['c5'])} 20日{_fmt(s['c20'])} (z5 {s['z5']}): {s['meaning']}"
            for s in sigs))
    for key, title in (("us", "米国: 時価総額加重(SPY)と均等加重(RSP)の差を動かした主力銘柄(推定の寄与)"),
                       ("jp", "日本: 日経平均とTOPIXの差を動かした値がさ株(推定の寄与)")):
        c = (contrib or {}).get(key)
        if c:
            parts.append(f"■{title}(日付 {c['date']})\n" + "\n".join(
                f"{h[1:]}日: 差{_fmt(c[h]['gap'])} / " + "、".join(f"{x['sym']} {x['name']} 騰落{_fmt(x['ret'])} 寄与{_fmt(x['contrib'])}" for x in c[h]["items"][:6])
                for h in ("d1", "d5")))
    if movers:
        parts.append("■当日に大きく動いた大型の米国株(時価総額500億ドル以上)\n" + "\n".join(
            f"{m['sym']} {m['name']} {_fmt(m['chg'])} 時価総額{m['cap_b'] * 10:,}億ドル{' 決算発表の前後' if m['earnings'] else ''}"
            for m in movers))
    if flow or strat:
        import flows
        parts.append(flows.describe(flow, strat))
    if macro:
        parts.append("■マクロ(FRED)\n" + "\n".join(f"{k} {v}" for k, v in macro.items()))
    return "\n\n".join(parts)


def macro_lines(market):
    """学習アプリ用データ(FRED)から、マクロの水準と変化を短い文に"""
    if not market:
        return {}
    out = {}
    for sid, s in (market.get("series") or {}).items():
        rows = s.get("rows") or []
        if len(rows) < 25:
            continue
        last, prev = rows[-1][1], rows[-21][1] if len(rows) > 21 else rows[0][1]
        out[sid] = f"{s['name']}: {rows[-1][0]} {last:g}(約1か月前 {prev:g})"
    return out


# 2026-12-11 Shio「データやニュースを詳細に入手し検討する」: その日の値動きの理由を書いた記事(市場の総括)を別に集め、主因の裏取りに使う
WRAP_FEEDS = [
    ("市場の総括(米国)", "https://news.google.com/rss/search?q=" + urllib.parse.quote(
        '("stock market today" OR "Wall Street" OR "S&P 500" OR "Dow" OR "Nasdaq") (falls OR rises OR slides OR rallies OR drops OR gains OR tumbles OR jumps) when:1d')
     + "&hl=en-US&gl=US&ceid=US:en"),
    ("市場の総括(日本)", "https://news.google.com/rss/search?q=" + urllib.parse.quote(
        "日経平均 (大引け OR 終値 OR 後場 OR 反落 OR 続落 OR 反発 OR 続伸 OR 急落 OR 急伸 OR 切り返し) when:1d") + "&hl=ja&gl=JP&ceid=JP:ja"),
]
WRAP_PER_FEED = 6


def fetch_wraps(hours=30, now=None):
    """市場の総括記事(米国・日本で各6本まで、新しい順)。取れなくても空で続ける"""
    import news_rank as R
    eb = _eb()
    now = now or datetime.now(eb.JST)
    cutoff = (now.astimezone(timezone.utc) - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = []
    for source, url in WRAP_FEEDS:
        try:
            def get(url=url, source=source):
                req = urllib.request.Request(url, headers={"User-Agent": eb._UA})
                with urllib.request.urlopen(req, timeout=20) as res:
                    return eb._rss_items(res.read(), source)
            items = R.with_retry(get)
            mk = "jp" if "日本" in source else "us"
            got = sorted([a for a in items if a.get("publishedAt", "") >= cutoff and R.is_wrap(a, mk)],
                         key=lambda x: x["publishedAt"], reverse=True)
            got = _dedupe(got)[:WRAP_PER_FEED]
            print(f"    [{source}] {len(items)}件中 {len(got)}件")
            out += got
        except Exception as e:
            print(f"    [WARN] {source} を取れない: {type(e).__name__}: {e}")
    return out


def fetch_swings(now=None):
    """日経平均・S&P 500・SOX の、最後に終わった取引日の取引時間中の大きな切り返し・失速(news_rank.SWING)。取れなければ空"""
    import news_rank as R
    import urllib.request
    eb = _eb()
    out = []
    nj = (now or datetime.now(eb.JST)).astimezone(eb.JST)
    # 日本の取引中(15:30より前)は今日の足が途中なので使わない。夕方の更新では今日の足を使う(2026-12-17: 夕方に前日の動きを見ていた)
    today = nj.date().isoformat() if (nj.hour, nj.minute) < (15, 30) else None
    for sym in R.SWING:
        try:
            # 日足は日が抜けたり終値が空のことがある(2026-12-16: 日経平均の12/15、S&P 500の12/15)ので15分足から作る
            def get(host, sym=sym):
                url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=5d&interval=15m"
                req = urllib.request.Request(url, headers={"User-Agent": eb._UA})
                with urllib.request.urlopen(req, timeout=20) as res:
                    return json.loads(res.read().decode())["chart"]["result"][0]
            try:
                j = R.with_retry(lambda: get("query1"))
            except Exception:
                j = R.with_retry(lambda: get("query2"))
            sw = R.swing_of(sym, last_bar(j, today if sym == "^N225" else None))
            if sw:
                out.append(sw)
                print(f"    日中の{sw['dir']}: {R.swing_text(sw)}")
        except Exception as e:
            print(f"    [WARN] 日中の値動きを取れない({sym}): {type(e).__name__}: {e}")
    return out


def last_bar(j, skip_date=None):
    """足(15分足など)から、最後に終わった取引日の {"date","prev","high","low","close"}。
    prev はその前の取引日の最後の値。skip_date の足(取引中の今日)は使わない"""
    off = (j.get("meta") or {}).get("gmtoffset") or 0
    q = ((j.get("indicators") or {}).get("quote") or [{}])[0]
    days = {}
    for t, h, lo, c in zip(j.get("timestamp") or [], q.get("high") or [], q.get("low") or [], q.get("close") or []):
        if None in (h, lo, c):
            continue
        d = datetime.fromtimestamp(t + off, timezone.utc).date().isoformat()
        if d == skip_date:
            continue
        x = days.setdefault(d, {"date": d, "high": h, "low": lo, "close": c})
        x["high"], x["low"], x["close"] = max(x["high"], h), min(x["low"], lo), c
    ds = sorted(days)
    if len(ds) < 2:
        return None
    return dict(days[ds[-1]], prev=days[ds[-2]]["close"])


SWINGS = []   # 今回の実行で見つけた日中の切り返し・失速(データの表とニュースの検索に使う)


def swing_lines():
    import news_rank as R
    if not SWINGS:
        return ""
    return ("■取引時間中の大きな切り返し・失速(終値だけでは見えない。必ず、取引時間中に出たニュースで理由を確かめ、原因に含める)\n" +
            "\n".join("- " + R.swing_text(sw) for sw in SWINGS) +
            "\n時間の順番: 日本の取引時間中(9:00〜15:30)は米国の株式市場は閉まっている。日本の日中の切り返し・失速の理由に、"
            "同じ日の夜の米国の株価の動きを使わない。理由は、その時間帯に出たニュース(下の『取引時間中に出た記事』)、"
            "米国の株価指数先物、アジアの株価で説明する")


def fetch_hunt_news(targets, hours=30, now=None, limit=None):
    """大きく動いた銘柄・業種・市場ごとに、その日のニュースを探す(Google ニュースの公開のRSS。信頼できる媒体だけ)"""
    import news_rank as R
    eb = _eb()

    def get(url, label):
        req = urllib.request.Request(url, headers={"User-Agent": eb._UA})
        with urllib.request.urlopen(req, timeout=20) as res:
            return eb._rss_items(res.read(), label)
    return R.fetch_hunt(targets, get, eb._is_trusted, hours=hours, now=now or datetime.now(timezone.utc),
                        limit=limit or R.MAX_QUERIES)


def _title_key(a):
    """見出しの比較用(媒体名の後ろ書き・記号・大小を除く)"""
    t = re.sub(r"\s+-\s+[^-]+$", "", str(a.get("title") or ""))
    t = re.sub(r"\s*投稿日時[：:].*$|\s*\[株探\]\s*$", "", t)   # 株探の見出しは後ろに投稿日時が付く版と付かない版がある
    return re.sub(r"[\W_]+", "", t).lower()


def _dedupe(arts):
    """同じ見出しの記事を1本にする(経済と主要の両方に同じ記事が入ると、番号の半分が重複で埋まるため)"""
    out, seen = [], set()
    for a in arts:
        k = _title_key(a)
        if k and k in seen:
            continue
        seen.add(k)
        out.append(a)
    return out


NEWS_MAX = 45          # AIに渡す記事の上限(重要度の高い順。市場の総括記事は別枠)
NEWS_KEYS = []         # 直近の news_block が選んだ「重要な出来事」[{n, nums, title, names}](改訂の判定に使う)
NEWS_NUMBERED = []     # 直近の news_block の番号と記事 [(番号, 記事)](原因の照合に使う)


def _art_line(n, a, width=220, tags=""):
    src = a.get("source") or ""
    return f"N{n} ({src}, {str(a.get('publishedAt', ''))[:10]}){tags} {a.get('title', '')} — {(a.get('description') or '')[:width]}"


def _tags(a):
    import news_rank as R
    t = []
    tg = R.tag_of(a)
    if tg:
        t.append(tg)
    elif a.get("hunt"):
        t.append("値動きから検索: " + a["hunt"])
    if (a.get("coverage") or 1) >= 2:
        t.append(f"{a['coverage']}社が報道")
    return f" [{' / '.join(t)}]" if t else ""


def _targets_lines(targets, hunted):
    if not targets:
        return []
    got = {}
    for a in hunted or []:
        got[a.get("hunt")] = got.get(a.get("hunt"), 0) + 1
    kind = {"index": "市場全体", "swing": "日中の切り返し・失速", "us_sector": "業種", "jp_sector": "業種", "macro": "金利・原油など", "us_stock": "個別銘柄", "jp_stock": "個別銘柄"}
    order = {"index": 0, "swing": 0, "us_sector": 1, "jp_sector": 1, "macro": 2, "us_stock": 3, "jp_stock": 3}
    ts = sorted(targets, key=lambda t: order.get(t.get("kind"), 4))
    return ["■大きく動いた市場・業種・銘柄(大きい枠から順に。なぜ動いたかをニュースで確かめる。記事が無いものは「理由はニュースで確認できない」と書く)"] + [
        f"- [{kind.get(t.get('kind'), 'その他')}] {t['label']}: 記事 {got.get(t['label'], 0)}本" for t in ts]


def swing_news_lines(numbered, targets):
    """切り返し・失速ごとに、結び付いた記事の番号を並べる(2026-12-17: 理由の記事が44番目に埋もれ、AIが使わなかった)"""
    out = []
    for t in targets or []:
        if t.get("kind") != "swing":
            continue
        nums = [n for n, a in numbered if t["label"] in (a.get("hits") or [])]
        if nums:
            out.append(f"- {t['label']}: " + "、".join(f"N{n}" for n in nums[:10]))
    if not out:
        return []
    return ["■取引時間中に出た記事(切り返し・失速の理由の候補。必ず読み、どれが動きを起こしたかを確かめる)"] + out


def note_bodies():
    """今回の記事を、分析の文を照らす時に使えるようにする(成立していない法案を「成立」と書いた文を直す)"""
    import verify as V
    V.BODIES[:] = [f"{a.get('title') or ''} {a.get('description') or ''}" for _, a in NEWS_NUMBERED]


def news_block(out, saved=None, wraps=None, hunted=None, targets=None):
    """その日のニュース要約(検証済み)と記事。番号はN1〜。
    2026-12-11 再設計: 記事は「新しい順」ではなく重要度の順(news_rank)。値動きから探した記事(hunted)を加え、
    雑音(生活相談のコラム等)と重複を除き、点の高い出来事を『重要な出来事』として先頭に出す。
    outが無い時(取り直し)は保存した行を使い、値動きから探した記事と市場の総括記事を続きの番号で足す"""
    import news_rank as R
    NEWS_KEYS.clear()
    NEWS_NUMBERED.clear()
    hunted, targets = list(hunted or []), list(targets or [])
    if not out:
        if not saved:
            return "(ニュースは取得できませんでした)", []
        lines = list(saved)
        n0 = max([int(m.group(1)) for m in (re.match(r"N(\d+) ", x) for x in lines) if m] or [0])
        wrap = False
        for x in lines:   # 保存した行から、番号と記事を戻す(原因の照合に使う)
            wrap = wrap or x.startswith("■市場の総括")
            m = re.match(r"N(\d+) \(([^,]*), [^)]*\)(?: \[([^\]]*)\])? (.*)$", x)
            if m:
                t, _, d = m.group(4).partition(" — ")
                NEWS_NUMBERED.append((int(m.group(1)), {"title": t, "description": d, "source": m.group(2),
                                                         "topic": "市場の総括" if wrap else None}))
        seen = {_title_key({"title": re.sub(r"^N\d+ \([^)]*\)(?: \[[^\]]*\])? ", "", x).split(" — ")[0]}) for x in lines}
        extra = [a for a in R.rank(_dedupe(hunted), targets) if _title_key(a) not in seen]
        n = n0
        if extra:
            lines += _targets_lines(targets, hunted)
            lines.append("■値動きから探したニュース(重要度の高い順)")
            for a in extra:
                if n >= 99:
                    break
                n += 1
                lines.append(_art_line(n, a, 300, _tags(a)))
                NEWS_NUMBERED.append((n, a))
        if wraps:
            lines.append("■市場の総括記事(その日の値動きの理由。主因の裏取りに使う)")
            for a in _dedupe(wraps):
                if n >= 99 or _title_key(a) in seen:
                    continue
                n += 1
                lines.append(_art_line(n, a, 300))
                NEWS_NUMBERED.append((n, dict(a, topic="市場の総括")))
        return "\n".join(lines), lines
    econ, major = out.get("econ") or {}, out.get("major") or {}
    lines, texts = [], []
    if econ.get("ok"):
        lines.append(f"経済ニュースの見出し: {econ.get('headline', '')}")
        for p in econ.get("key_points") or []:
            lines.append(f"- [{p.get('category', '')}] {p.get('text', '')} {p.get('why') or ''}")
        for u in econ.get("upcoming") or []:
            lines.append(f"- 予定 {u.get('date', '')}: {u.get('event', '')}")
    for it in (major.get("items") or []) if major.get("ok") else []:
        lines.append(f"- [主要・{it.get('category', '')}] {it.get('title', '')}: {it.get('lead', '')} {it.get('why_it_matters', '')}")
    pool = _dedupe(list(out.get("econ_articles") or []) + list(out.get("major_articles") or []) + hunted)
    ranked = R.rank(pool, targets)[:NEWS_MAX]
    keys = R.key_events(ranked, targets=targets)
    rest = [a for a in ranked if not any(a is k for k in keys)]
    lines += _targets_lines(targets, hunted)
    numbered, n = [], 0
    if keys:
        lines.append("■重要な出来事(その日の値動きと関係があるかを必ず確かめる。関係があれば主因・きっかけに具体的な名前で書く)")
        for a in keys:
            n += 1
            lines.append(_art_line(n, a, 300, _tags(a)))
            texts.append(f"{a.get('title', '')} — {(a.get('description') or '')[:300]}")
            numbered.append((n, a))
    if rest:
        lines.append("■そのほかのニュース(重要度の高い順)")
        for a in rest:
            n += 1
            lines.append(_art_line(n, a, 220, _tags(a)))
            texts.append(f"{a.get('title', '')} — {(a.get('description') or '')[:220]}")
            numbered.append((n, a))
    if wraps:
        seen = {_title_key(a) for a in pool}
        wl = [w for w in _dedupe(wraps) if _title_key(w) not in seen]
        if wl:
            lines.append("■市場の総括記事(その日の値動きの理由。主因の裏取りに使う)")
        for a in wl:
            if n >= 99:
                break
            n += 1
            lines.append(_art_line(n, a, 300))
            texts.append(f"{a.get('title', '')} — {(a.get('description') or '')[:300]}")
            numbered.append((n, dict(a, topic="市場の総括")))
    sl = swing_news_lines(numbered, targets)
    if sl:
        at = next((i for i, x in enumerate(lines) if x.startswith("■重要な出来事") or x.startswith("■そのほかのニュース")), len(lines))
        lines[at:at] = sl
    NEWS_NUMBERED.extend(numbered)
    common = {x.lower() for t in targets for x in t.get("names") or []}
    for i, a in enumerate(keys, 1):
        NEWS_KEYS.append({"n": i, "nums": R.story_nums(a, numbered, targets), "title": a.get("title", ""),
                          "names": [w for w in R.distinct_words(a) if w.lower() not in common]})
    return "\n".join(lines) or "(ニュースは取得できませんでした)", texts + lines


COMMON = """あなたは米国株と日本株の両方を扱う、実績のあるプロの投資家・アナリストのチームの一員です。
読み手は株式投資を本気で学んでいる個人です。専門用語には短い言い換えを添え、「何が起きた → なぜ株価が動く(仕組み) → どの業種に効く」の順で、
プロの視点を省略せずに書いてください。すべて日本語。
厳守:
- 数字はデータの表とニュースにあるものだけを使う。表に無い数字(PER、決算の数字、目標株価など)を作らない
- 根拠(evidence)には、表の記号(例 XLK, ^TNX, cyc_def)かニュースの番号(例 N3)を入れる
- 文章(title・explain・summaryなど)には記号や番号を書かない。「テクノロジー株」「半導体株」「ハイイールド債」「ニュース」のように日本語の名前で書く
- 時間の順番: 日本の取引日の値動きの原因には、その前に終わった米国の取引日の動きを使う(先頭の『時間の順番』)。
  同じ日付の米国の動きは日本の取引の後に起きたので、日本のその日の原因にしない
- 日本の金利(国債利回り)のデータは無い。日本の銀行株を米国の金利だけで説明しない。データから原因を特定できない時は、そう書く
- ニュースに無い出来事を事実として書かない。推測は「〜の可能性」と書く
- 上昇要因・下落要因は、データの実際の向き(1日・5日。先頭の『事実の確認』)とニュースの本文の両方で確かめる。ニュースが「利上げ観測」と書いていても
  利回りが低下しているなど、データが逆を示す時は、そのことを書き分けて重みを下げる。見出しの「上昇」「下落」は、その日(1日)の動きと必ず合わせる
- 『市場の総括記事』(その日の値動きの理由を書いた記事)と照らし、記事が挙げる理由と違う要因を主因にする時は、データで裏付ける
- 『重要な出来事』は、その日の値動きと関係があるかを必ず確かめる。関係があれば、主因やきっかけに具体的な名前(会社名・計画・政策・指標)で書き、
  「AI投資への不透明感」のような抽象的な言葉だけで済ませない(例: 「AIデータセンターの建設停止で資金繰りへの不安が広がった」)。関係が無いと判断したら、なぜ関係が無いかを書く
- 『大きく動いた市場・業種・銘柄』は、なぜ動いたかを記事で確かめる。記事が無いものは推測と書く
- 大きい枠を先に(2026-12-12): 説明の中心は「市場全体(指数)」と「業種・ETF(例: 半導体ETF、エネルギー株)」の動きと、それを動かした出来事。
  個別銘柄は、業種や市場全体を動かした例として挙げる(例: 「ブロードコムの好決算で半導体株全体が買われた」)。1社だけの値動きを主因にしない。
  主因(causes)の title は市場・業種の言葉で書き、個別銘柄の名前はきっかけや例(chain・explain)に置く。
  1社の材料を主因に挙げる時は、その会社が指数や業種を動かしたこと(指数への寄与・業種ETFの動き)をデータで示す
- 『原因の照合』は、集めた記事(特に市場の総括記事)が挙げた理由と、実際の値動きを、テーマごとに突き合わせた表。何が本当に原因だったかは、
  この表を出発点に決める。報道が多くても値動きが合わないテーマ(例: 利上げ観測と書かれているのに利回りが動いていない)は重みを下げ、
  報道と値動きの両方で裏付けのあるテーマを主因に置く。順位を変える時は、データで理由を書く
- 断定的な売買の推奨はしない
構造分析の原則(すべての原因・論点・業種・需給・作戦・見通しで使う):
- 「リスク回避」「過熱感」「懸念」「内部要因」「需給の悪化」のような名前で説明を止めない。名前を付けたら、必ず「なぜそれが起きたのか」をさらに問う
- 因果を次の順に一段ずつたどる(chain): 現象(何が起きたか) → きっかけ(その時に何が引き金になったか) →
  下地(なぜそのきっかけでこれほど効いたのか: 持ち高の偏り、先導役の過熱、借入・信用買い、集中) →
  増幅(なぜ広がり・大きくなったか: 変動率で量を決める運用やトレンド追随の機械的な売り、信用の追証・投げ売り、相関の上昇、損失を埋める現金化) →
  根本の原因(この動きの本当の理由を1文で)
- 各段に根拠(evidence)と確かさ(status: データで確認 / ニュースで確認 / 推測)を付ける。データの『構造の材料』『動きの型』を使う
- 「なぜ他の説明ではないのか」も確かめる(例: 金利は低下したので金利ショックではない)。データで確かめられない段は推測と書く
- 下地・増幅の段には、具体的な数字や事実(どれだけ上げていたか、相関や変動率がいくつからいくつになったか等)を必ず入れる。
  『構造の材料』の『因果の段の下書き』をそのまま使ってよい
- 根本の原因は、現象や名前の言い換え(「過熱感の解消による下落」など)にしない。「なぜその下地ができ、なぜ今それが崩れたのか」を1文で書く
- 「なぜ」を重ねる(2026-12-12 Shio「なぜこうなったかまで。すべて構造的に」): 「高値警戒感」「投資負担への不透明感」「ポジション解消」
  「利益確定」「リスク回避」「地合いの悪化」のような言葉は、それ自体が説明を要する結果。使ったら必ず
  「それは具体的に何か(どの数字・どの出来事・だれの行動)」と「なぜそれが今起きたのか」を答える。
  例: 「高値警戒感」→ 何が高いのか(1年の上昇率・高値からの距離・指数への寄与。PERなどは表にある時だけ)→ なぜそこまで買われたのか(AIの利益への期待と資金の集中)
      → なぜその期待が今揺らいだのか(設備投資の回収・資金繰りの報道、金利の上昇で将来の利益の価値が下がる)
- 構造の4つの層で考える。表面の出来事ほど一時的で、下の層ほど長く続く:
  ①引き金(その日の出来事) ②仕組み(売り・買いが広がる市場の仕組み: 持ち高の偏り、借入・信用買い、変動率で量を決める運用、相関)
  ③土台(経済の構造: 企業の利益と投資の回収、資金調達と金利、資金の流れと集中) ④環境(政策と大きな流れ: 金融政策、物価、技術の投資サイクル)
  今日の動きがどの層から来ているかを見分け、下の層ほど「続くか・解消するか」を見通しに結び付ける
"""
CHAIN = {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
    "kind": {"type": "STRING", "enum": ["現象", "きっかけ", "下地", "増幅", "根本の原因"]},
    "text": {"type": "STRING"}, "evidence": {"type": "ARRAY", "items": {"type": "STRING"}},
    "status": {"type": "STRING", "enum": ["データで確認", "ニュースで確認", "推測"]}},
    "required": ["kind", "text", "status"]}}

ITEM = {"type": "OBJECT", "properties": {
    "title": {"type": "STRING"}, "explain": {"type": "STRING"},
    "impact": {"type": "STRING", "enum": ["上昇要因", "下落要因", "中立"]},
    "confidence": {"type": "STRING", "enum": ["高", "中", "低"]},
    "evidence": {"type": "ARRAY", "items": {"type": "STRING"}}, "chain": CHAIN},
    "required": ["title", "explain", "impact", "evidence", "chain"]}
ANALYST_SCHEMA = {"type": "OBJECT", "properties": {
    "view": {"type": "STRING"}, "items": {"type": "ARRAY", "items": ITEM},
    "watch": {"type": "ARRAY", "items": {"type": "STRING"}}}, "required": ["view", "items"]}
# チーフ用の因果の段: 列挙(enum)を入れ子で何度も使うとスキーマが複雑になりすぎて拒否されるため文字列にする(clean_chainが種類と確かさを直す)
CHAIN_LITE = {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
    "kind": {"type": "STRING"}, "text": {"type": "STRING"}, "evidence": {"type": "ARRAY", "items": {"type": "STRING"}},
    "status": {"type": "STRING"}}, "required": ["kind", "text", "status"]}}
WHY_LAYERS = ("引き金", "仕組み", "土台", "環境")
WHY = {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
    "layer": {"type": "STRING", "enum": list(WHY_LAYERS)}, "q": {"type": "STRING"}, "a": {"type": "STRING"},
    "evidence": {"type": "ARRAY", "items": {"type": "STRING"}},
    "status": {"type": "STRING", "enum": ["データで確認", "ニュースで確認", "推測"]}}, "required": ["layer", "q", "a", "status"]}}
CAUSE = {"type": "OBJECT", "properties": {
    "title": {"type": "STRING"}, "weight": {"type": "INTEGER"}, "explain": {"type": "STRING"},
    "evidence": {"type": "ARRAY", "items": {"type": "STRING"}}, "chain": CHAIN_LITE}, "required": ["title", "weight", "explain", "evidence", "chain"]}
MKT = {"type": "OBJECT", "properties": {
    "direction": {"type": "STRING", "enum": ["上昇", "下落", "もみ合い"]},
    "summary": {"type": "STRING"}, "causes": {"type": "ARRAY", "items": CAUSE}},
    "required": ["direction", "summary", "causes"]}
CHIEF_SCHEMA = {"type": "OBJECT", "properties": {
    "headline": {"type": "STRING"}, "us": MKT, "jp": MKT,
    "sectors": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
        "name": {"type": "STRING"}, "why": {"type": "STRING"}, "root": {"type": "STRING"}}, "required": ["name", "why", "root"]}},
    "root_cause": {"type": "OBJECT", "properties": {"summary": {"type": "STRING"}, "chain": CHAIN_LITE, "why": WHY},
                   "required": ["summary", "chain"]},
    "debate": {"type": "STRING"},
    "outlook_short": {"type": "STRING"}, "outlook_mid": {"type": "STRING"},
    "watch": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
        "what": {"type": "STRING"}, "why": {"type": "STRING"}}, "required": ["what", "why"]}},
    "change": {"type": "ARRAY", "items": {"type": "STRING"}},
    "confidence": {"type": "STRING", "enum": ["高", "中", "低"]},
    "lesson": {"type": "STRING"},
    "supply_demand": {"type": "STRING"},
    "playbook": {"type": "OBJECT", "properties": {
        "stance": {"type": "STRING"}, "do": {"type": "ARRAY", "items": {"type": "STRING"}},
        "avoid": {"type": "ARRAY", "items": {"type": "STRING"}}, "risk": {"type": "STRING"}},
        "required": ["stance", "do", "avoid", "risk"]},
    "continuity": {"type": "STRING"},
    "forecast": {"type": "OBJECT", "properties": {m: {"type": "OBJECT", "properties": {
        "dir": {"type": "STRING", "enum": ["上昇", "下落", "もみ合い"]}, "reason": {"type": "STRING"}}, "required": ["dir", "reason"]}
        for m in ("us", "jp")}, "required": ["us", "jp"]}},   # 2026-11-30: forecast・continuity が properties の外に出ていて、スキーマが拒否されていた
    "required": ["headline", "us", "jp", "root_cause", "debate", "outlook_short", "outlook_mid", "change", "confidence", "lesson",
                 "supply_demand", "playbook", "forecast", "continuity"]}
REVIEW_SCHEMA = {"type": "OBJECT", "properties": {
    "ok": {"type": "BOOLEAN"},
    "issues": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
        "where": {"type": "STRING"}, "problem": {"type": "STRING"}, "fix": {"type": "STRING"}},
        "required": ["problem", "fix"]}}}, "required": ["ok", "issues"]}

# 需給のデータごとの読み方と、3つの立場の意見(2026-11-28 Shio「需給のデータの下に、どんな分析ができるか、プロのアナリスト・トレーダー・投資家の意見を」)
FLOW_BLOCKS = {"options": "オプション(VIXの期間構造・VVIX・SKEW・プット・コール比率・織り込む値動き)",
               "volume": "出来高と市場の状態(オニール流の売り抜けの日・フォロースルー・高値からの下落)",
               "cot": "大口の持ち高(CFTC: ヘッジファンド等と資産運用会社の先物の持ち高、3年での偏り)",
               "jp": "日本の主体別(投資部門別の売買と信用取引の残高)"}
_VIEW = {"type": "OBJECT", "properties": {"read": {"type": "STRING"}, "analyst": {"type": "STRING"},
                                          "trader": {"type": "STRING"}, "investor": {"type": "STRING"}},
         "required": ["read", "analyst", "trader", "investor"]}
FLOW_VIEW_SCHEMA = {"type": "OBJECT", "properties": {k: _VIEW for k in FLOW_BLOCKS}, "required": list(FLOW_BLOCKS)}


def _flow_view_prompt(flow_txt, chief):
    head = (chief or {}).get("headline") or ""
    return COMMON + f"""
あなたは需給の分析の担当です。下の需給のデータを、4つのまとまりごとに読み解いてください。
まとまり: """ + " / ".join(f"{k}={v}" for k, v in FLOW_BLOCKS.items()) + f"""
それぞれについて、次の4つを書く(各80〜170字、日本語、です・ます調):
- read: このデータから今わかること(数字を挙げて、何が起きているか・どの程度珍しいか)
- analyst: プロのアナリストとしての意見。だれが・なぜそう動いているのか(構造・仕組み)、過去の似た局面と比べた意味
- trader: プロのトレーダーとしての意見。数日〜数週の売買でどう使うか。どの数字の変化・どの水準を合図にし、何を避けるか
- investor: プロの投資家(数か月〜数年の資産配分)としての意見。長期の持ち高を増やす・減らす・保つのどれに近い状況か、その理由
規則:
- 数字は■データにあるものだけを使う。データが無いまとまりは read に「今回はデータがありません」と書き、ほかは一般的な見方を短く書く
- 特定の銘柄の売買はすすめない。立場ごとの考え方として書く
- 今日の深掘り分析の見出し: {head}

■データ
{flow_txt}
"""


def clean_flow_views(v, allowed, dropped):
    out = {}
    for k in FLOW_BLOCKS:
        x = (v or {}).get(k) if isinstance(v, dict) else None
        if not isinstance(x, dict):
            continue
        y = {f: scrub(x.get(f), allowed, dropped) for f in ("read", "analyst", "trader", "investor")}
        if any(y.values()):
            out[k] = y
    return out


ROLES = [
    ("macro", "マクロ・金利ストラテジスト",
     "金利(10年債・3か月債・長短金利差)、ドル、原油、信用スプレッド、FRBの政策と経済指標の観点から、"
     "直近1日と5日の株価の動きの原因を分析する。金利の変化がどの業種のバリュエーションにどう効いたかを、仕組みまで説明する。"),
    ("sector", "セクター・資金の流れのアナリスト",
     "米国12セクターと日本17業種の騰落、資金の流れの表(景気敏感とディフェンシブ、半導体、相場の幅、小型株、外需と内需)から、"
     "お金がどこから出てどこへ向かったかを特定し、それが何を織り込んでいるか(景気、金利、AI投資、円相場)を分析する。"
     "z値が大きい(ふだんより大きく動いた)業種を優先する。さらに、指数を動かした主力銘柄の推定の寄与(日経平均−TOPIX、"
     "時価総額加重−均等加重)と、当日に大きく動いた大型株の表から、指数の動きが一部の銘柄によるものか、幅広い銘柄によるものかを判定し、"
     "同じ業種の大型株がそろって動いていれば業種全体の材料、1社だけなら(決算など)個別の材料として区別する。"),
    ("world", "世界情勢・ニュースのアナリスト",
     "ニュース(政策、地政学、貿易、AI・半導体、決算)と世界の株価指数(欧州・中国・香港・韓国・日本)から、"
     "市場を動かした出来事を特定し、それが米国株と日本株にどう波及したかを分析する。当日に大きく動いた大型株(決算の前後の印つき)と"
     "ニュースを結び付ける。ニュースと値動きが一致しない場合はそう書く。"),
]
FLOW = ("flow", "需給・ポジションのアナリスト",
        "出来高(売り抜けの日・フォロースルー)、オプション市場(プット・コール比率、VIXの期間構造、SKEW、VVIX)、"
        "大口の持ち高(CFTC: ヘッジファンドと資産運用会社、過去3年の偏り)、日本の投資部門別売買(海外投資家・個人・信託銀行・事業法人)、"
        "信用取引の残高と信用倍率、需給の日程(オプションの満期・SQ・月末)から、今の需給がどうなっているかを判定する。"
        "「だれが売っていて、だれが買っているか」「売りは出尽くしに近いか、まだ残っているか」「持ち高の偏りが巻き戻されると、どちらに動きやすいか」"
        "「今後の需給の出来事でどう動きやすいか」を具体的に書く。逆張りの指標(悲観の行き過ぎ)と順張りの指標(売り抜けの日)を区別する。"
        "CFTCは火曜時点、投資部門別と信用残は前週の値であることに注意する。")
STRAT = ("strategy", "売買戦略とリスク管理の担当(ミネルヴィニ・オニール流)",
         "ここまでの全員の分析を読み、プロのトレーダーとして今の相場での戦い方をまとめる。"
         "投資比率の基準は、データの『戦略』にある規則(月末の終値が200日平均の上なら投資、下なら待機。過去20年で最大の下落を半分程度に抑えた)"
         "の判定とし、注意の度合いで1回の売買の大きさを調整する。規則の判定と違うことを勧める時は、その理由を書く。"
         "items には: 今の相場で機能しやすい手法(押し目買い・ブレイクアウト・戻り売り・様子見など)、避けるべき行動、"
         "損切りの置き方(ATRや価格帯を使う)、どの価格を超えたら・割ったら考えを変えるか、を入れる。"
         "具体的な個別銘柄の売買の推奨はしない。")
BEAR = ("bear", "弱気筋(マイケル・バーリや空売り筋の思考)",
        "ここまでの3人の分析を読み、懐疑的な空売り筋として反論する。過熱、一部銘柄への集中、信用の悪化、"
        "金利と株価の不整合、強気の前提の弱さを探し、「何が起きたら下落が本格化するか」まで書く。items の impact は主に下落要因。")
BULL = ("bull", "強気筋(トレンドフォロワーとオプション・需給を見るトレーダー)",
        "ここまでの分析と弱気筋の主張を読み、強気の側から反論する。トレンド、資金の流れの改善、悲観の行き過ぎ(VIXの高さ)、"
        "政策の追い風を探し、弱気筋の主張のどこが弱いかを具体的に書く。items の impact は主に上昇要因。")


def _ask(prompt, schema, label, tries=2, models=None):
    """Geminiに聞いてJSONを返す。JSONとして読めない応答(長すぎて途中で切れた等)は1回だけ聞き直す"""
    eb = _eb()
    for i in range(tries):
        text = eb._call_gemini(prompt, schema, label, models=models or DEEP_MODELS)
        data = eb._loads_loose(text) if text else None
        if isinstance(data, dict):
            return data
        print(f"  [WARN] {label}: JSONとして読めない応答({len(text or '')}文字)" + (" → 聞き直す" if i + 1 < tries else ""))
    raise ValueError(f"{label}: JSONとして読めない応答")


def _analyst_prompt(role, data_txt, news_txt, prior):
    _, name, task = role
    p = COMMON + f"\nあなたの役割: {name}\n課題: {task}\n\n出力(JSON): view=この役割としての結論を2〜4文、" \
        "items=原因や論点を3〜5個(title 25字以内、explain 120〜220字で仕組みまで、impact、confidence、evidence、" \
        "chain=構造分析の原則に従った因果の段を3〜5段。最後は根本の原因)、watch=今後の注目点を2〜3個\n"
    if prior:
        p += "\n■ほかのアナリストの分析\n" + prior + "\n"
    return p + "\n■データ\n" + data_txt + "\n\n■ニュース\n" + news_txt


def _prior_txt(passes):
    out = []
    for k, v in passes.items():
        out.append(f"[{v['role']}] {v['view']}\n" + "\n".join(
            f"- {it['title']}({it.get('impact', '')}): {it['explain']}" for it in v["items"]))
    return "\n\n".join(out)


def _chief_prompt(data_txt, news_txt, passes, rules, issues=None, draft=None):
    p = COMMON + """
あなたの役割: チーフアナリスト。7人の分析(マクロ・金利、セクター・資金、世界情勢、需給・ポジション、弱気筋、強気筋、売買戦略)を突き合わせ、
データでいちばん裏付けのある説明を選び、チームの最終的な見解をまとめる。意見が割れる点は、どちらがデータで優勢かを判定する。
出力(JSON):
- headline: 今日の相場を一言で(40字以内)
- root_cause: 今日の相場の根本の原因。summary(2〜3文。データの『動きの型』を踏まえ、なぜその型の動きが起きたのかまで)と
  chain(現象→きっかけ→下地→増幅→根本の原因の5段。各段にevidenceとstatus)と
  why(「なぜ」を4〜6回重ねた掘り下げ。各項目は layer(引き金・仕組み・土台・環境)・q(「なぜ〜なのか?」)・a(答え。具体的な数字・会社名・
  政策の名前で、60〜150字)・evidence・status。1つ目は今日の動きそのものを問い、次の q は前の a に出てきた言葉(「高値警戒感」
  「投資負担」「ポジション解消」など)を問う。引き金から始めて、仕組み → 土台 → 環境 の層まで降りる。
  summary や chain で使った抽象的な言葉は、必ずどれかの q で「なぜ」「何が」を問う。データやニュースで答えられない段は status を推測にし、
  何が分かれば確かめられるかを a に書く)
- us / jp: direction(直近5日の方向)、summary(なぜそう動いたかを3〜5文)、causes(主因を3〜4個。weightは説明できる割合の目安で合計100、
  explainは仕組みまで120〜200字、evidence、chain=因果の段を3〜5段で根本の原因まで)
- sectors: 大きく動いた業種を米日あわせて4〜6個、name と why(なぜその業種が買われた・売られたか、80〜140字)と root(その根本の原因を1文)
- debate: 弱気筋と強気筋のどちらがデータで優勢か、その理由(3〜4文)
- outlook_short: 数日〜2週間の見通し(3〜4文、条件つきで)。根本の原因が続くか・解消するかに結び付けて書く
- outlook_mid: 1〜3か月の見通し(3〜4文、条件つきで)。根本の原因が続くか・解消するかに結び付けて書く
- watch: これから注目する指標・出来事と、その理由(3〜4個)
- change: この見解が変わる条件(3〜4個)
- confidence: 見解の確信度
- lesson: 今日の相場から学べる一般的な原則(2〜3文)
- supply_demand: 需給の現状の結論(4〜6文)。だれが売り・だれが買っているかに加え、「なぜその主体は売らざるを得ない(買える)のか」
  (含み損・追証・変動率の上昇による機械的な縮小・リバランスなど)まで書く。売りは出尽くしに近いか、持ち高の偏り、今後の需給の出来事
- playbook: プロのトレーダーとしての今の戦い方。stance(投資比率の考え方を2〜3文。規則の判定はプログラムが別に表示するので
  言い換えて書かない。判定(投資・待機)と違うことを書かない。判定と注意の度合いを踏まえた行動の考え方を書く)、
  do(今の相場で機能しやすい行動を3〜4個)、avoid(避けるべき行動を2〜3個)、risk(損切りと考えを変える価格の目安を2〜3文)
- forecast: 次の5営業日の方向の予想。us(S&P 500)と jp(日経平均)それぞれに dir(上昇・下落・もみ合い)と reason(根拠を2〜3文)。
  終値で採点され、結果は蓄積して次の分析に渡される。もみ合いの幅は下の『予想の採点のしかた』のとおり。
  outlook_short と矛盾させない。過去の答え合わせの教訓が当てはまる時は、どう考慮したかを reason に書く
- continuity: これまでの分析の記録とのつながり(3〜5文)。下の『これまでの分析の記録』の使い方に従う
"""
    p += "\n■規則にもとづく主因の候補(データから自動計算)\n" + "\n".join(f"- {r['title']}({r['side']}): {r['text']}" for r in rules)
    p += "\n\n■規則の判定(プログラムの判定。このとおりに扱う)\n" + "\n".join(RULE_LINES)
    if TRACK_CONTEXT:
        p += "\n\n" + TRACK_CONTEXT
    if MEMORY_CONTEXT:
        p += "\n\n" + MEMORY_CONTEXT
    p += "\n\n■7人の分析\n" + _prior_txt(passes)
    if issues and draft:
        p += "\n\n■あなたの前回の案\n" + json.dumps(draft, ensure_ascii=False) + \
             "\n\n■査読で指摘された問題(すべて直した最終版を出す)\n" + "\n".join(f"- {i.get('where', '')}: {i['problem']} → {i['fix']}" for i in issues)
    return p + "\n\n■データ\n" + data_txt + "\n\n■ニュース\n" + news_txt


ATT = {}   # 直近の run_ai の原因の照合(改訂の指摘を作るため)

ROOT_SCHEMA = {"type": "OBJECT", "properties": {"summary": {"type": "STRING"}, "why": WHY}, "required": ["summary", "why"]}


def _root_prompt(data_txt, news_txt, chief, issues):
    rc = (chief or {}).get("root_cause") or {}
    return COMMON + """
あなたの役割: チーフアナリスト。チームの結論(下の主因)は変えずに、「根本の原因」の summary と why(「なぜ」の階段)だけを書き直す。
- why は4〜6段。1段目は今日の動きそのものを問い、次の q は前の a に出てきた言葉を問う。引き金 → 仕組み → 土台 → 環境 の層まで降りる
- 各 a は、具体的な数字(データの表)・出来事の名前(ニュースの番号)・だれが何をしたか、で答える。「懸念」「不透明感」「巻き戻し」
  「リスクオフ」「過熱感」のような言葉で答えを終えない。その言葉を使ったら、次の q で「何が」「なぜ今」を問う
- summary(2〜3文)は why の答えを要約する。抽象的な言葉ではなく、why で明らかにした中身(数字・出来事)で書く
- 「直すところ」に挙がった言葉(「」の中)は、summary から消して中身(数字・出来事・だれの行動)に言い換える。
  どうしても使うなら、why の q にその言葉をそのまま書いて問う(例: 「なぜ巻き戻しが起きたのか」「その懸念は何の数字から来たのか」)。
  言い換えた別の言葉(例: 巻き戻し→ポジション解消)も抽象的な言葉なので同じように扱う
- データやニュースで答えられない段は status を推測にし、何が分かれば確かめられるかを書く
""" + "\n■今の根本の原因\n" + json.dumps(rc, ensure_ascii=False) + \
        "\n\n■チームの主因\n" + json.dumps({m: [c.get("title") for c in (chief.get(m) or {}).get("causes") or []] for m in ("us", "jp")}, ensure_ascii=False) + \
        "\n\n■直すところ\n" + "\n".join(f"- {i['problem']} → {i['fix']}" for i in issues) + \
        "\n\n■データ\n" + data_txt + "\n\n■ニュース\n" + news_txt

# 説明を止めてしまう抽象的な言葉(使ったら「なぜ」「何が」を掘り下げる)
VAGUE = ["高値警戒感", "警戒感", "過熱感", "割高感", "不透明感", "先行き不安", "投資負担", "懸念", "ポジション解消", "持ち高の解消",
         "巻き戻し", "利益確定", "リスク回避", "リスクオフ", "地合い", "センチメント", "投資家心理", "需給の悪化", "失望", "思惑", "様子見"]
WHY_MIN = 4


def _vague_in(text):
    return [w for w in VAGUE if w in str(text or "")]


ROOT_TRIES = 2


def depth_score(issues):
    """掘り下げ不足の重さ。指摘の数 + 残った抽象的な言葉の数(言葉が減れば良くなったと数える)"""
    n = 0
    for i in issues:
        p = i.get("problem", "")
        n += 1 + (p.count("「") if p.startswith("抽象的な言葉") else 0)
    return n


def depth_issues(chief):
    """根本の原因の掘り下げが足りない所を、改訂の指摘の形で返す(プログラムで判定する)。
    - why が WHY_MIN 段に満たない、または 土台・環境 の層まで降りていない
    - summary・chain で使った抽象的な言葉を、why のどの q も問うていない
    - why の答えに数字も根拠も無い"""
    rc = (chief or {}).get("root_cause") if isinstance(chief, dict) else None
    rc = rc if isinstance(rc, dict) else {}
    why = [w for w in rc.get("why") or [] if isinstance(w, dict) and w.get("q") and w.get("a")]
    out = []
    if len(why) < WHY_MIN:
        out.append({"where": "root_cause.why", "problem": f"「なぜ」の掘り下げが {len(why)}段しかない",
                    "fix": f"今日の動きから始めて「なぜ」を{WHY_MIN}〜6回重ね、引き金 → 仕組み → 土台 → 環境 の層まで降りる"})
    layers = {w.get("layer") for w in why}
    if why and not layers & {"土台", "環境"}:
        out.append({"where": "root_cause.why", "problem": "掘り下げが引き金・仕組みの層で止まり、経済の構造(土台)や政策・大きな流れ(環境)まで届いていない",
                    "fix": "企業の利益と投資の回収、資金調達と金利、資金の集中、金融政策・物価のどれが今日の動きの土台かを問い、データとニュースで答える"})
    used = _vague_in(rc.get("summary")) + [x for st in rc.get("chain") or [] if isinstance(st, dict) for x in _vague_in(st.get("text"))]
    qs = " ".join(str(w.get("q", "")) for w in why)
    used = list(dict.fromkeys(used))
    used = [w for w in used if not any(w != u and w in u for u in used)]   # 「警戒感」と「高値警戒感」は長い方だけ
    left = [w for w in used if w not in qs]
    if left:
        out.append({"where": "root_cause", "problem": "抽象的な言葉で説明が止まっている: " + "・".join(f"「{w}」" for w in left[:6]),
                    "fix": "それぞれについて why に「何が(どの数字・出来事・だれの行動)」「なぜ今それが起きたのか」を問う段を加え、"
                           "具体的な数字や名前で答える。答えられなければ推測と書き、何が分かれば確かめられるかを書く"})
    thin = [w for w in why if not re.search(r"\d", str(w.get("a"))) and not (w.get("evidence") or [])]
    if len(thin) >= 2:
        out.append({"where": "root_cause.why", "problem": f"数字も根拠も無い答えが {len(thin)}段ある(例: 「{str(thin[0].get('a'))[:40]}」)",
                    "fix": "データの表(上昇率・相関・変動率・持ち高・利回り)やニュースの番号を根拠にして答える"})
    return out


def miss_issues(miss):
    """取りこぼした重要な出来事と、主因に無い「最も裏付けのあるテーマ」を、改訂の指摘の形にする"""
    import attribution as A
    out = []
    for k in miss:
        if k.get("lead"):
            if ATT.get("att"):
                out.append(A.lead_issue(ATT["att"], k["lead"]))
            continue
        out.append({"where": "主因・きっかけ", "problem": f"重要な出来事「{k['title'][:80]}」(N{k['n']})を検討していない",
                    "fix": "この出来事がその日の値動きと関係するかを確かめ、関係があれば主因かきっかけに具体的な名前で書き、根拠にその番号を入れる。"
                           "関係が無ければ、なぜ関係が無いかを一言書き、根拠にその番号を入れる"})
    return out


def _review_prompt(data_txt, news_txt, draft, evid="", flags=None, miss=None):
    extra = ""
    if miss:
        extra += "\n■分析が触れていない重要な出来事・テーマ(必ず issues に入れる)\n" + "\n".join(
            f"- {i['problem']}" for i in miss_issues(miss))
    if evid:
        extra += ("\n■主因ごとの根拠(データは実際の動き、ニュースは本文)。一つずつ確かめる: ニュースの本文が本当にその主因を述べているか、"
                  "データの向きが主因の向き(上昇要因・下落要因)と合うか、ニュースだけに頼る主因で金利・為替などのデータが逆を示していないか。"
                  "合わない主因は、書き分ける・重みを下げる・外す、のどれかを指摘する\n" + evid)
    if flags:
        extra += "\n■プログラムが見つけたデータと逆の記述(必ず issues に入れる)\n" + "\n".join(
            f"- {f['where']}: 「{f['text']}」→ {f['claim']}と読めるが、データは {f['data']}" for f in flags)
    return COMMON + extra + """
あなたの役割: 査読者(リスク管理の責任者)。チーフアナリストの案を、データの表とニュースに照らして厳しく確かめる。
探すもの: データと逆の記述(上がった業種を下がったと書く等)、持ち高の向きや変化の読み違え(「売り越しが縮小(買い戻し)」を
「売り越しが増加」と書く等。大口の持ち高はデータの文言と一字一句照らす)、規則の判定(投資・待機)と違う記述、
表やニュースに無い数字、根拠の無い断定、ニュースに無い出来事、
米国と日本の取り違え、weightの合計が100でない、見通しが条件なしの断定になっている、
因果の段(chain)が「リスク回避」「過熱感」「懸念」などの名前で止まり、なぜそれが起きたのかまで届いていない、根本の原因の「なぜ」の掘り下げ(why)が引き金の層で止まり、仕組み・土台・環境の層まで降りていない、
日本の原因に、日本の取引が終わった後に起きた米国の動きを使っている(データの『時間の順番』と照らす)、
データで確かめられない段の確かさ(status)を「データで確認」にしている、『動きの型』の証拠と食い違う説明、
データの先頭の『事実の確認』と逆の方向の記述(金利が下がったのに「金利上昇」、円高なのに「円安で」など)、
規則の判定と違う記述(判定が「投資」なのに「待機が推奨」と書く等)、米国債先物の持ち高を金利の方向への賭けとして書くこと。
問題がなければ ok=true・issues=[]。問題があれば ok=false で、場所(where)・問題(problem)・直し方(fix)を具体的に。
issues は重要なものから最大10件まで(細かい言い回しの好みは含めない)。各項目は短く書く。
""" + "\n■チーフの案\n" + json.dumps(draft, ensure_ascii=False) + "\n\n■データ\n" + data_txt + "\n\n■ニュース\n" + news_txt


# ---------- 5. 数字の照合 ----------
_NUM = re.compile(r"([+\-−▲]?)(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|％|bp|ベーシス|ポイント|pt|円|ドル|倍)")


def allowed_numbers(feat, sigs, macro, news_texts, contrib=None, movers=None, flow=None, strat=None, st=None):
    """単位ごとに、使ってよい数字の集合。{"pct": [...], "bp": [...], "x": [...], "lvl": [...]}
    %はデータの騰落率と利回りの水準、bpは利回りの変化、倍はz値、価格(円・ドル・ポイント)は水準。ニュースの数字はどの単位でも使ってよい"""
    vals = {"pct": set(), "bp": set(), "x": set(), "lvl": set()}
    import verify as V
    if V.POLICY:   # AIに渡した政策金利の数字は使ってよい
        news_texts = list(news_texts or []) + [V.POLICY["note"].split("%。")[0], V.POLICY["note"].split("(")[1].split(")")[0]]

    def add(kind, x):
        if isinstance(x, (int, float)) and not isinstance(x, bool):
            vals[kind].add(abs(float(x)))
    for f in feat.values():
        bp = f["unit"] == "bp"
        for k, v in f.items():
            if k[:1] in ("c", "r", "d") and k[1:2].isdigit() or k in ("dist50",) or k.startswith("rs"):
                add("bp" if bp and k.startswith("c") else "pct", v)
            elif k.startswith("z"):
                add("x", v)
        add("pct" if bp else "lvl", f.get("last"))
    for s in sigs:
        for h in (1, 5, 20):
            add("pct", s.get(f"c{h}"))
            add("x", s.get(f"z{h}"))
    for c in (contrib or {}).values():
        for h in ("d1", "d5"):
            for x in ((c or {}).get(h) or {}).get("items") or []:
                add("pct", x.get("ret"))
                add("pct", x.get("contrib"))
            add("pct", ((c or {}).get(h) or {}).get("gap"))
    for m in movers or []:
        add("pct", m.get("chg"))
        add("lvl", m.get("cap_b"))
        add("lvl", (m.get("cap_b") or 0) * 10)
    if flow or strat or st:
        import flows
        for x in flows.numbers(flow, strat) + flows.numbers(st, {}):
            for kind in vals:
                add(kind, x)
    for t in list((macro or {}).values()) + list(news_texts or []):
        t = re.sub(r"\d{4}-\d{2}-\d{2}", " ", str(t))   # 日付の数字は使ってよい数字に入れない
        for m in re.finditer(r"\d+(?:,\d{3})*(?:\.\d+)?", t):
            for kind in vals:
                add(kind, float(m.group(0).replace(",", "")))
    return {k: sorted(v) for k, v in vals.items()}


_UNIT_KIND = {"%": "pct", "％": "pct", "ポイント": "lvl", "pt": "lvl", "円": "lvl", "ドル": "lvl", "倍": "x", "bp": "bp", "ベーシス": "bp"}


def _ok_num(x, allowed, small=True):
    if small and x <= 10 and float(x).is_integer():
        return True   # 「3つ」「2日」程度の小さな整数
    tol = max(0.06, abs(x) * 0.01)
    return any(abs(x - a) <= tol for a in allowed)


def bad_numbers(text, allowed):
    if isinstance(allowed, list):   # 単位を分けない数字の並び(試験用)
        allowed = {k: allowed for k in ("pct", "bp", "x", "lvl")}
    out = []
    for m in _NUM.finditer(text or ""):
        x = float(m.group(2).replace(",", ""))
        kind = _UNIT_KIND[m.group(3)]
        ok = _ok_num(x, allowed[kind], small=kind != "x") or (kind == "bp" and _ok_num(x / 100, allowed["pct"]))
        if kind == "pct" and not ok:   # 利回りの変化を%ポイントで書いた場合(0.22%)
            ok = _ok_num(x * 100, allowed["bp"], small=False)
        if not ok:
            out.append(m.group(0))
    return out


_CODE = r"(?:N\d{1,2}|\^?[A-Z][A-Z0-9]{0,11}(?:[.=\-][A-Z0-9]{1,4})?|\d{4}\.T|[a-z]+_[a-z0-9_]+|breadth|credit|semi|small|cyc_def|rate_sens|cu_au)"
_CODE_PAREN = re.compile(r"\s*(?:[（(]\s*" + _CODE + r"(?:\s*[,、・/]\s*" + _CODE + r")*\s*[)）]"
                         r"|[\[［]\s*" + _CODE + r"(?:\s*[,、・/]\s*" + _CODE + r")*\s*[\]］])")
SIGNAL_NAMES = {sid: name for sid, name, _, _, _ in SIGNALS}
CODE_NAMES = {}   # 記号 → 日本語の名前(run_ai がその日のデータで埋める)
RULE_LINES = []   # 規則の判定の文(run_ai がその日のデータで埋める)


def strip_codes(text):
    """AIが文章に書いた記号を取り除く: 「(N10, N24)」「（XLK）」は消し、文中の記号は名前に置き換え、ニュースの番号は消す"""
    t = _CODE_PAREN.sub("", text).replace("적", "的")   # AIがまれに混ぜる韓国語の「的」
    for sid, name in sorted(SIGNAL_NAMES.items(), key=lambda x: -len(x[0])):
        t = re.sub(r"(?<![A-Za-z_])" + re.escape(sid) + r"(?![A-Za-z_])", f"「{name}」", t)
    for code, name in sorted(CODE_NAMES.items(), key=lambda x: -len(x[0])):
        t = re.sub(r"(?<![A-Za-z0-9_^.])" + re.escape(code) + r"(?![A-Za-z0-9_])", name, t)
    t = re.sub(r"(?:N\d{1,2}\s*[,、]\s*)*N\d{1,2}(?![0-9])\s*[,、]?\s*", "", t)   # 文中に残ったニュースの番号
    return re.sub(r"\s*[（(\[［][\s,、・/]*[)）\]］]", "", t)   # 中身が消えた括弧(「[]」「[, ]」)


RULE_POS = {}   # 市場の名前 → 規則の判定(100=投資、0=待機)。run_ai がその日のデータで埋める
_RULE_CLAIM = re.compile(r"(待機|投資)(?:の)?(?:シグナル|サイン|判定)?(?:が|に)?(?:点灯|出(?:た|ている|ています|ました)|切り替わ(?:った|りました)|になった|になっている|が推奨)")


def rule_conflict(sentence):
    """規則の判定(プログラムの判定)と食い違う断定の文か。「可能性」「変わる」と将来の話として書いた文はよい"""
    m = _RULE_CLAIM.search(sentence)
    if not m or not RULE_POS or re.search(r"可能性|かもしれ|見込み|恐れ|場合", sentence):
        return False
    said = 100 if m.group(1) == "投資" else 0
    return all(v != said for v in RULE_POS.values())


def set_policy(feat, out=None):
    """政策金利の向きと日経平均の連続日数を、その日のデータで埋める(verify)。取れなくても分析は続ける"""
    import verify as V
    eb = _eb()
    try:
        p = ((out or {}).get("econ") or {}).get("policy") or eb.fetch_policy_rate()
        V.set_context(feat, p, datetime.now(eb.JST).date())
    except Exception as e:
        print(f"  [WARN] 政策金利の向きを確かめられない: {type(e).__name__}: {e}")


def scrub(text, allowed, dropped):
    """記号を取り除き、確かめられない数字を含む文と、規則の判定と食い違う文を捨てる"""
    if not isinstance(text, str):
        return ""
    import verify as V
    text = strip_codes(text)
    keep = []
    for s in re.split(r"(?<=。)", text):
        if not s.strip():
            continue
        bad = bad_numbers(s, allowed)
        if bad:
            dropped.append(f"{'・'.join(bad)}: {s.strip()[:40]}")
            continue
        s = V.fix_bill(V.fix_office(V.fix_streak(s)))
        if V.cut_conflict(s):
            dropped.append(f"利上げの局面と食い違う: {s.strip()[:40]}")
            continue
        if V.unfounded(s):
            dropped.append(f"記事に裏付けが無い理由: {s.strip()[:40]}")
            continue
        if rule_conflict(s):
            dropped.append(f"規則の判定と食い違う: {s.strip()[:40]}")
            continue
        keep.append(s)
    return "".join(keep).strip()


def _evid(ev, known):
    return [e for e in (ev or []) if isinstance(e, str) and (e in known or re.fullmatch(r"N\d{1,2}", e))]


CHAIN_KINDS = ["現象", "きっかけ", "下地", "増幅", "根本の原因"]
CHAIN_STATUS = ("データで確認", "ニュースで確認", "推測")


def clean_chain(chain, allowed, known, dropped):
    """因果の段を確かめる: 数字の照合、根拠の記号、段の種類と確かさ。根拠の無い「データで確認」は「推測」に直す"""
    out = []
    for st in (chain or [])[:6]:
        if not isinstance(st, dict):
            continue
        text = scrub(st.get("text"), allowed, dropped)
        if not text:
            continue
        ev = _evid(st.get("evidence"), known)
        status = st.get("status") if st.get("status") in CHAIN_STATUS else "推測"
        if status == "データで確認" and not [e for e in ev if not re.fullmatch(r"N\d{1,2}", e)]:
            status = "推測"     # データの根拠を挙げていない段は、データで確認したとは言えない
        if status == "ニュースで確認" and not [e for e in ev if re.fullmatch(r"N\d{1,2}", e)]:
            status = "推測"
        kind = st.get("kind") if st.get("kind") in CHAIN_KINDS else "下地"
        if kind in ("下地", "増幅") and status == "データで確認" and not re.search(r"\d", text):
            status = "推測"     # 数字の無い下地・増幅は、データで確かめた段とは扱わない
        out.append({"kind": kind, "text": text, "evidence": ev, "status": status})
    return out


def clean_why(why, allowed, known, dropped):
    """「なぜ」の掘り下げを確かめる: 数字の照合、根拠の記号、層と確かさ"""
    out = []
    for w in (why or [])[:7]:
        if not isinstance(w, dict):
            continue
        q, a = scrub(w.get("q"), allowed, dropped), scrub(w.get("a"), allowed, dropped)
        if not q or not a:
            continue
        ev = _evid(w.get("evidence"), known)
        status = w.get("status") if w.get("status") in CHAIN_STATUS else "推測"
        if status == "データで確認" and not [e for e in ev if not re.fullmatch(r"N\d{1,2}", e)]:
            status = "推測"
        if status == "ニュースで確認" and not [e for e in ev if re.fullmatch(r"N\d{1,2}", e)]:
            status = "推測"
        layer = w.get("layer") if w.get("layer") in WHY_LAYERS else "仕組み"
        out.append({"layer": layer, "q": q, "a": a, "evidence": ev, "status": status})
    return out


def clean_items(items, allowed, known, dropped, limit=6):
    out = []
    for it in (items or [])[:limit]:
        if not isinstance(it, dict):
            continue
        title, explain = scrub(it.get("title"), allowed, dropped), scrub(it.get("explain"), allowed, dropped)
        if not title or not explain:
            continue
        x = {"title": title, "explain": explain, "evidence": _evid(it.get("evidence"), known),
             "chain": clean_chain(it.get("chain"), allowed, known, dropped)}
        for k in ("impact", "confidence"):
            if it.get(k):
                x[k] = it[k]
        out.append(x)
    return out


def clean_chief(c, allowed, known, dropped):
    def mkt(m):
        m = m if isinstance(m, dict) else {}
        causes = []
        for x in (m.get("causes") or [])[:5]:
            if not isinstance(x, dict):
                continue
            t, e = scrub(x.get("title"), allowed, dropped), scrub(x.get("explain"), allowed, dropped)
            if t and e:
                w = x.get("weight")
                causes.append({"title": t, "explain": e, "weight": int(w) if isinstance(w, (int, float)) and 0 < w <= 100 else 0,
                               "evidence": _evid(x.get("evidence"), known), "chain": clean_chain(x.get("chain"), allowed, known, dropped)})
        tot = sum(x["weight"] for x in causes)
        for x in causes:   # 捨てた主因があっても、残りの合計が100になるよう直す
            x["weight"] = round(x["weight"] * 100 / tot) if tot else round(100 / len(causes))
        d = m.get("direction")
        return {"direction": d if d in ("上昇", "下落", "もみ合い") else "もみ合い",
                "summary": scrub(m.get("summary"), allowed, dropped), "causes": causes}
    s = lambda k: scrub(c.get(k), allowed, dropped)   # noqa: E731
    return {
        "headline": s("headline"), "us": mkt(c.get("us")), "jp": mkt(c.get("jp")),
        "root_cause": {"summary": scrub((c.get("root_cause") or {}).get("summary"), allowed, dropped),
                       "chain": clean_chain((c.get("root_cause") or {}).get("chain"), allowed, known, dropped),
                       "why": clean_why((c.get("root_cause") or {}).get("why"), allowed, known, dropped)},
        "sectors": [{"name": str(x.get("name", ""))[:30], "why": scrub(x.get("why"), allowed, dropped),
                     "root": scrub(x.get("root"), allowed, dropped)}
                    for x in (c.get("sectors") or [])[:8] if isinstance(x, dict) and x.get("name")],
        "debate": s("debate"), "outlook_short": s("outlook_short"), "outlook_mid": s("outlook_mid"),
        "watch": [{"what": scrub(x.get("what"), allowed, dropped), "why": scrub(x.get("why"), allowed, dropped)}
                  for x in (c.get("watch") or [])[:5] if isinstance(x, dict)],
        "change": [t for t in (scrub(x, allowed, dropped) for x in (c.get("change") or [])[:5]) if t],
        "confidence": c.get("confidence") if c.get("confidence") in ("高", "中", "低") else "中",
        "lesson": s("lesson"),
        "continuity": s("continuity"),
        "supply_demand": s("supply_demand"),
        "playbook": {"stance": scrub((c.get("playbook") or {}).get("stance"), allowed, dropped),
                     "do": [t for t in (scrub(x, allowed, dropped) for x in ((c.get("playbook") or {}).get("do") or [])[:5]) if t],
                     "avoid": [t for t in (scrub(x, allowed, dropped) for x in ((c.get("playbook") or {}).get("avoid") or [])[:4]) if t],
                     "risk": scrub((c.get("playbook") or {}).get("risk"), allowed, dropped)},
        "forecast": {m: {"dir": ((c.get("forecast") or {}).get(m) or {}).get("dir"),
                         "reason": scrub(((c.get("forecast") or {}).get(m) or {}).get("reason"), allowed, dropped)}
                     for m in ("us", "jp") if ((c.get("forecast") or {}).get(m) or {}).get("dir") in ("上昇", "下落", "もみ合い")},
    }


def keep_draft(revised, draft):
    """改訂で消えた中身は、チーフの案から戻す(2026-11-28: 改訂が主因と因果の段を空で返し、画面の「なぜ」が空になった)"""
    if not isinstance(revised, dict):
        return draft
    if not isinstance(draft, dict):
        return revised
    out = dict(revised)
    for m in ("us", "jp"):
        r, d = out.get(m) if isinstance(out.get(m), dict) else {}, draft.get(m) if isinstance(draft.get(m), dict) else {}
        if not r.get("causes") and d.get("causes"):
            out[m] = dict(r, causes=d["causes"])
    r, d = out.get("root_cause") if isinstance(out.get("root_cause"), dict) else {}, draft.get("root_cause") or {}
    if not r.get("chain") and isinstance(d, dict) and d.get("chain"):
        out["root_cause"] = r = dict(r, chain=d["chain"], summary=r.get("summary") or d.get("summary"))
    if not r.get("why") and isinstance(d, dict) and d.get("why"):
        out["root_cause"] = dict(r, why=d["why"])
    for k in ("sectors", "watch", "change", "forecast"):
        if not out.get(k) and draft.get(k):
            out[k] = draft[k]
    return out


def empty_parts(c):
    """主因・根本の原因の段が空の所(画面の「なぜ」が空になる)"""
    c = c if isinstance(c, dict) else {}
    out = [m for m in ("us", "jp") if not ((c.get(m) or {}).get("causes"))]
    if not ((c.get("root_cause") or {}).get("chain")):
        out.append("root_cause")
    return out


def run_ai(feat, sigs, rules, macro, out, contrib=None, movers=None, saved_news=None, flow=None, strat=None, st=None):
    """役割の違うアナリストを順に重ね、チーフが統合、査読、必要なら改訂。失敗した段は飛ばして続ける"""
    eb = _eb()
    eb._gemini_reset(DEEP_BUDGET)
    labels = {k: v.split(":")[0] for k, v in (macro or {}).items()}
    labels.update({s: n for s, n in HEAVY_US + HEAVY_JP})
    labels.update({m["sym"]: m["name"] for m in movers or []})
    labels.update({k: f["name"] for k, f in feat.items()})
    import flows
    RULE_LINES[:] = [flows.rule_sentence(v) for v in (strat or {}).values()]
    RULE_POS.clear()
    RULE_POS.update({v["name"]: (v.get("rule") or {}).get("position") for v in (strat or {}).values() if v.get("rule")})
    CODE_NAMES.clear()
    CODE_NAMES.update({k: v for k, v in labels.items() if k not in ("SPY",)})   # SPYはそのままでも通じる
    SWINGS[:] = fetch_swings()
    set_policy(feat, out)
    data_txt = data_block(feat, sigs, macro, contrib, movers, flow, strat, st)
    if SWINGS:
        data_txt = swing_lines() + "\n\n" + data_txt
    try:
        wraps = fetch_wraps()
    except Exception as e:
        print(f"  [WARN] 市場の総括記事を取れない: {type(e).__name__}: {e}")
        wraps = []
    import news_rank as R
    targets, hunted = [], []
    try:   # 2026-12-11: 大きく動いた市場・業種・銘柄ごとに(大きい枠から)、動いた理由のニュースを探す
        targets = R.movers_of(movers, contrib, feat, swings=SWINGS)
        hunted = fetch_hunt_news(targets)
    except Exception as e:
        print(f"  [WARN] 値動きからニュースを探せない: {type(e).__name__}: {e}")
    news_txt, news_texts = news_block(out, saved_news, wraps, hunted, targets)
    note_bodies()
    keys = [dict(k) for k in NEWS_KEYS]
    coverage = {"targets": [t["label"] for t in targets], "hunted": len(hunted), "keys": [k["title"] for k in keys]}
    import attribution as A
    att = None
    ATT.clear()
    try:   # 2026-12-11: 原因の照合(集めた記事と値動きを、テーマごとに突き合わせる)。AIはこの表から主因の順位を決める
        att = A.attribute(list(NEWS_NUMBERED), feat, contrib, targets, keys)
        ATT["att"] = att
        att_txt = A.text(att)
        if att_txt:
            news_txt += "\n" + att_txt
            print("  原因の照合: " + " / ".join(f"{t['name']}({t['score']})" for t in att["themes"][:4]) +
                  (f" → 最も裏付けのあるテーマ: {A.NAME[att['lead']]}" if att.get("lead") else ""))
    except Exception as e:
        print(f"  [WARN] 原因の照合に失敗: {type(e).__name__}: {e}")
    if keys:
        print("  重要な出来事: " + " / ".join(k["title"][:50] for k in keys))
    allowed = allowed_numbers(feat, sigs, macro, news_texts, contrib, movers, flow, strat, st)
    allowed["pct"] = sorted(set(allowed["pct"]) | TRACK_PCT)
    known = set(feat) | {s["id"] for s in sigs} | {s for s, _ in HEAVY_US + HEAVY_JP} | {m["sym"] for m in movers or []} | set(macro or {})
    dropped, errors, steps = [], [], []
    passes = {}
    for role in ROLES + [FLOW, BEAR, BULL, STRAT]:
        key, name, _ = role
        if len(passes) >= 3 and eb._gemini_left() < CHIEF_RESERVE:
            print(f"  深掘り分析: 残り時間が少ないため「{name}」以降を飛ばし、統合へ進む")
            break
        try:
            d = _ask(_analyst_prompt(role, data_txt, news_txt, _prior_txt(passes)), ANALYST_SCHEMA, f"深掘り:{name}")
            passes[key] = {"role": name, "view": scrub(d.get("view"), allowed, dropped),
                           "items": clean_items(d.get("items"), allowed, known, dropped),
                           "watch": [scrub(w, allowed, dropped) for w in (d.get("watch") or [])[:4] if isinstance(w, str)]}
            steps.append(name)
        except Exception as e:
            errors.append(f"{name}: {type(e).__name__}: {e}")
            print(f"  [WARN] 深掘り分析の「{name}」に失敗: {e}")
            if "時間の上限" in str(e):
                break
            if "1日の上限" in str(e) and len(passes) >= 3:
                print("  深掘り分析: Geminiの1日の上限に達したため、残りの役割を飛ばしてチーフの統合へ進む")
                break
            if "429" in str(e) and len(passes) >= 3:
                # 1分あたりの上限: 残りの役割は飛ばし、少し待ってからチーフの統合に回す(統合がいちばん大事)
                print("  深掘り分析: Geminiの上限に達したため、残りの役割を飛ばし、60秒待ってチーフの統合へ進む")
                if eb._gemini_left() > CHIEF_RESERVE + 60:
                    time.sleep(60)
                break
    if len(passes) < 3:
        return {"ok": False, "passes": passes, "errors": errors, "steps": steps, "dropped": dropped}
    chief = None
    import verify as V
    verify_info = {}
    depth = {}
    try:
        draft = _ask(_chief_prompt(data_txt, news_txt, passes, rules), CHIEF_SCHEMA, "深掘り:チーフ", models=CHIEF_MODELS)
        steps.append("チーフアナリスト")
        chief = draft
        # 2026-12-11: 方向の記述をデータと照らす(食い違いがあれば、査読が「問題なし」でも改訂させる)
        flags = V.check(draft, feat) + V.check_policy(draft)
        verify_info["before"] = len(flags)
        miss = R.missed(draft, keys)
        coverage["missed_before"] = len(miss)
        if miss:
            print(f"  取りこぼし: 重要な出来事 {len(miss)}件に触れていない → " + " / ".join(k["title"][:40] for k in miss))
        lead = A.lead_missing(draft, att)
        if lead:   # 報道と値動きの両方で最も裏付けのあるテーマが主因に無い → 取りこぼしと同じく改訂させる
            miss = miss + [{"lead": lead}]
            print(f"  原因の照合: 最も裏付けのある「{A.NAME[lead]}」が主因に無い → 改訂させる")
        if flags:
            print(f"  裏取り: データと食い違う方向の記述 {len(flags)}件 → " + " / ".join(f"{f['where']}: {f['claim']}" for f in flags[:4]))
        deep = depth_issues(draft)   # 2026-12-12: 「なぜ」の掘り下げが足りなければ改訂させる
        depth = {"before": len(deep)}
        if deep:
            print(f"  掘り下げ: 足りない所 {len(deep)}件 → " + " / ".join(i["problem"][:50] for i in deep))
        try:
            if eb._gemini_left() < REVIEW_MIN:
                raise RuntimeError("残り時間が少ないため査読を飛ばした")
            rv = _ask(_review_prompt(data_txt, news_txt, draft, V.table(draft, feat, news_txt), flags, miss), REVIEW_SCHEMA, "深掘り:査読", models=CHIEF_MODELS)
            steps.append("査読")
            issues = [i for i in (rv.get("issues") or []) if isinstance(i, dict) and i.get("problem")]
            issues = V.issues(flags) + miss_issues(miss) + deep + issues
            if issues and (not rv.get("ok") or flags or miss or deep):
                print(f"  査読の指摘 {len(issues)}件 → チーフが改訂")
                revised = _ask(_chief_prompt(data_txt, news_txt, passes, rules, issues[:10], draft), CHIEF_SCHEMA, "深掘り:改訂", models=CHIEF_MODELS)
                chief = keep_draft(revised, draft)
                steps.append(f"改訂(指摘{len(issues)}件)")
        except Exception as e:   # 査読・改訂の失敗は、チーフの案をそのまま使う
            errors.append(f"査読・改訂: {type(e).__name__}: {e}")
            if (flags or miss or deep) and "改訂" not in " ".join(steps) and eb._gemini_left() >= REVIEW_MIN:
                try:   # 査読が失敗しても、データとの食い違い・重要な出来事の取りこぼし・掘り下げ不足だけは直させる
                    revised = _ask(_chief_prompt(data_txt, news_txt, passes, rules, V.issues(flags) + miss_issues(miss) + deep, draft), CHIEF_SCHEMA, "深掘り:改訂", models=CHIEF_MODELS)
                    chief = keep_draft(revised, draft)
                    steps.append(f"改訂(食い違い{len(flags)}件・取りこぼし{len(miss)}件)")
                except Exception as e2:
                    errors.append(f"改訂: {type(e2).__name__}: {e2}")
    except Exception as e:
        errors.append(f"チーフ: {type(e).__name__}: {e}")
    for _ in range(ROOT_TRIES):
        # 2026-12-15: 改訂の後も「なぜ」の掘り下げが足りない時は、根本の原因だけを書き直させる
        # 2026-12-16: 1回では抽象的な言葉が3つ残ったので、残っていれば最大 ROOT_TRIES 回まで
        if chief is None or not depth_issues(chief) or eb._gemini_left() < REVIEW_MIN:
            break
        di = depth_issues(chief)
        try:
            rr = _ask(_root_prompt(data_txt, news_txt, chief, di), ROOT_SCHEMA, "深掘り:根本の原因の掘り下げ", models=CHIEF_MODELS)
            cand = dict(chief, root_cause=dict(chief.get("root_cause") or {}, summary=rr.get("summary") or (chief.get("root_cause") or {}).get("summary"),
                                               why=rr.get("why") or (chief.get("root_cause") or {}).get("why")))
            if depth_score(depth_issues(cand)) > depth_score(di):
                break   # 悪くなったら元のまま
            chief = cand
            steps.append(f"掘り下げの書き直し(指摘{len(di)}件)")
        except Exception as e:
            errors.append(f"掘り下げの書き直し: {type(e).__name__}: {e}")
            break
    flow_views = None
    if chief is not None and flow:
        try:   # 需給のデータごとの読み方と3つの立場の意見(チーフの後。枠が足りなければ飛ばす。画面は規則にもとづく読み方を出す)
            if eb._gemini_left() < 60:
                raise RuntimeError("残り時間が少ないため飛ばした")
            fv = _ask(_flow_view_prompt(flows.describe(flow, strat), chief), FLOW_VIEW_SCHEMA, "深掘り:需給の読み方")
            flow_views = clean_flow_views(fv, allowed, dropped)
            steps.append("需給の読み方(3つの立場)")
        except Exception as e:
            errors.append(f"需給の読み方: {type(e).__name__}: {e}")
    if chief is not None and empty_parts(chief):
        print(f"  [WARN] 深掘り分析: チーフの主因・根本の原因の段が空({', '.join(empty_parts(chief))})")
    result = {"ok": chief is not None, "passes": passes, "errors": errors, "steps": steps, "labels": labels,
              "news": news_txt.split("\n")[:150], "coverage": coverage}
    if att:
        result["attribution"] = att
    if chief is not None:
        result["chief"] = clean_chief(chief, allowed, known, dropped)
        if not result["chief"]["headline"]:   # 見出しが照合で落ちた時は、値動きをそのまま見出しにする
            result["chief"]["headline"] = "・".join(f"{n} {feat[s]['c1']:+.2f}%" for s, n in (("SPY", "S&P 500"), ("^N225", "日経平均"))
                                                    if isinstance((feat.get(s) or {}).get("c1"), (int, float)))
        result["chief"]["playbook"]["rule"] = list(RULE_LINES)   # 規則の判定はプログラムの文をそのまま出す
        result["empty"] = empty_parts(result["chief"])            # 主因・根本の原因の段が空の所(確認用)
        try:   # 最終版をもう一度照らし、主因ごとに裏付けの度合いを付ける
            cut = V.drop_prior_us(result["chief"], feat)   # 前の米国の業種の向きが逆のまま残った文は載せない
            if cut:
                print(f"  裏取り: 前の米国の業種の向きが逆の文 {len(cut)}件を外した → " + " / ".join(x[:50] for x in cut))
            after = V.check(result["chief"], feat)
            V.grade(result["chief"], feat, news_txt, after)
            verify_info.update({"after": len(after), "flags": after[:6]})
            left = R.missed(result["chief"], keys)
            coverage["missed_after"] = [k["title"] for k in left]
            if att:
                la = A.lead_missing(result["chief"], att)
                coverage["lead_after"] = A.NAME[la] if la else None
                for m in ("us", "jp"):   # 主因ごとに、合うテーマの報道と値動きの集計を添える(画面の「裏取り」)
                    for c in (result["chief"].get(m) or {}).get("causes") or []:
                        b = A.basis(c, att, m)
                        if b and isinstance(c.get("check"), dict):
                            c["check"]["basis"] = b
            da = depth_issues(result["chief"])
            depth.update({"after": len(da), "left": [i["problem"] for i in da][:4],
                          "steps": len((result["chief"].get("root_cause") or {}).get("why") or [])})
            if da:
                print(f"  [WARN] 掘り下げ: 改訂の後も足りない所が {len(da)}件 → " + " / ".join(i["problem"][:50] for i in da))
            if left:
                print(f"  [WARN] 取りこぼし: 改訂の後も重要な出来事 {len(left)}件に触れていない")
            if after:
                print(f"  [WARN] 裏取り: 改訂の後も食い違いが {len(after)}件残った")
        except Exception as e:
            errors.append(f"裏取り: {type(e).__name__}: {e}")
        result["verify"] = verify_info
        result["depth"] = depth
        if flow_views:
            result["flow_views"] = flow_views
    result["dropped"] = dropped
    return result


# ---------- 6. まとめと履歴 ----------
def build_analysis(fetched, market=None, out=None, ai=True, now=None, saved_news=None, prev=None, flow_fn=None):
    now = now or datetime.now(_eb().JST)
    rows, q = fetched["rows"], fetched["quality"]
    feat = features(rows, fetched.get("close"), q.get("stale"))
    if sum(1 for f in feat.values() if f["group"] == "us") < MIN_US:
        return None
    sigs = signals(rows)
    contrib = {"us": contributions(rows, "SPY", "RSP", HEAVY_US, q.get("stale")),
               "jp": contributions(rows, "^N225", "1306.T", HEAVY_JP, q.get("stale"))}
    movers = fetched.get("movers") or []
    try:
        st = structure(rows, feat, sigs)
    except Exception as e:   # 構造の材料が計算できなくても、ほかの分析は出す
        print(f"  [WARN] 構造の材料の計算に失敗: {type(e).__name__}: {e}")
        st = {}
    rules = {"d1": rule_drivers(feat, sigs, 1, contrib), "d5": rule_drivers(feat, sigs, 5, contrib),
             "d20": rule_drivers(feat, sigs, 20)}
    macro = macro_lines(market)
    flow, strat = {}, {}
    try:
        import flows
        flow, strat = (flow_fn or flows.build)(q.get("expected_us"), now.date(), prev, q.get("expected_jp"))
    except Exception as e:   # 需給・戦略が取れなくても、ほかの分析は出す
        print(f"  [WARN] 需給と戦略の計算に失敗: {type(e).__name__}: {e}")
    res = {"updated": now.isoformat(timespec="minutes"), "source": "Yahoo Finance(各ETF・指数)、FRED、ニュース要約",
           "asof": {"us": _f(feat, "SPY", "date"), "jp": _f(feat, "1306.T", "date")}, "quality": q,
           "features": feat, "signals": sigs, "contrib": contrib, "movers": movers, "flow": flow, "strategy": strat, "structure": st, "breadth": {"us": breadth(feat, "us"), "jp": breadth(feat, "jp")},
           "rules": rules}
    res["ai"] = run_ai(feat, sigs, rules["d5"] + rules["d1"][:2], macro, out, contrib, movers, saved_news, flow, strat, st) if ai else {"ok": False, "errors": ["AIを使わない設定"]}
    return res


def reuse_ai(res, prev):
    """AIが失敗し(Geminiの1日の上限など)、前回の分析が同じ米国の取引日のものなら、前回のAIの見解を残す。
    夕方の更新(日本の終値だけ新しい)でAIが使えない時も、朝の見解を残す。数字・需給・構造は今回の取得のまま。
    使い回した時は True"""
    ai, pai = res.get("ai") or {}, (prev or {}).get("ai") or {}
    pa, ra = (prev or {}).get("asof") or {}, res.get("asof") or {}
    if ai.get("ok") or not pai.get("ok") or not ra.get("us") or pa.get("us") != ra.get("us"):
        return False
    keep = dict(pai)
    keep["reused_from"] = pai.get("reused_from") or prev.get("updated")
    keep["reused_asof"] = pai.get("reused_asof") or pa
    keep["reuse_reason"] = (ai.get("errors") or ["AIの分析に失敗"])[0][:200]
    res["ai"] = keep
    print(f"  深掘り分析: {'AIを動かさず' if '翌朝' in keep['reuse_reason'] else 'AIに失敗したため'}、同じ米国の取引日の前回の見解({keep['reused_from']})を使う")
    return True


EVENING_SCHEMA = {"type": "OBJECT", "properties": {"headline": {"type": "STRING"}, "jp": MKT}, "required": ["headline", "jp"]}


def _evening_prompt(data_txt, news_txt, chief, dj):
    morning = {"headline": (chief or {}).get("headline"), "jp": ((chief or {}).get("jp") or {}).get("summary"),
               "root": ((chief or {}).get("root_cause") or {}).get("summary")}
    return COMMON + f"""
あなたの役割: 日本株の担当。夕方の更新として、今日(日本の取引日 {dj})の日本株の動きを書き直す。
- 下の『朝の見解』は前夜の米国の取引までの情報で書かれている。今日の日本の取引の結果(データ)と、今日の取引時間中に出たニュースで書き直す
- 時間の順番: 日本の取引時間中、米国の株式市場は閉まっている。今日の日本の動きの理由に、今夜の米国の動きは使えない(まだ起きていない)。
  前夜の米国の動き(持ち越し分)と、取引時間中のニュース・米国の株価指数先物・アジアの株価で説明する
- 大きい枠から: 日経平均・業種(半導体など)の動きを先に、個別銘柄はきっかけ・例として書く
- headline: 今日の日本株を一言で(40字以内。前夜の米国にも触れてよい)
- jp: direction(今日の日経平均の動き)、summary(2〜3文)、causes(1〜3個。weight の合計は100。evidence はデータの記号やニュースの番号。
  chain は 現象 → きっかけ → 根本の原因)
■朝の見解
{json.dumps(morning, ensure_ascii=False)}

■データ
{data_txt}

■ニュース
{news_txt}"""


def _day_dir(c1):
    if not isinstance(c1, (int, float)):
        return None
    return "上昇" if c1 > 0.3 else "下落" if c1 < -0.3 else "もみ合い"


def evening_jp(res, out=None, saved_news=None, now=None):
    """夕方の更新(2026-12-17 Shio「夕方は変更しないのですか? 日経大幅高だと思います」): 米国の取引日が同じで朝の見解を使い回す時も、
    日本の終値が新しくなっていれば、日本の部分(見出し・日本の要約と原因)だけをAI 1回で今日の取引で書き直す。
    Geminiの枠は夕方と翌朝が同じなので1回だけ。失敗したら朝の見解のまま。書き直した時は True"""
    eb = _eb()
    ai = res.get("ai") or {}
    dj = (res.get("asof") or {}).get("jp")
    nj = (now or datetime.now(eb.JST)).astimezone(eb.JST)
    if not ai.get("reused_from") or not ai.get("chief") or not dj or (nj.hour, nj.minute) < (15, 30):
        return False
    if dj == ((ai.get("reused_asof") or {}).get("jp")) or (ai.get("evening") or {}).get("asof_jp") == dj:
        return False   # 日本の終値が朝と同じ、または今日の夕方の更新は済んでいる
    import news_rank as R
    import flows
    feat, sigs = res.get("features") or {}, res.get("signals") or []
    contrib, movers, flow, strat, st = res.get("contrib"), res.get("movers"), res.get("flow"), res.get("strategy"), res.get("structure")
    try:
        RULE_LINES[:] = [flows.rule_sentence(v) for v in (strat or {}).values()]
        RULE_POS.clear()
        RULE_POS.update({v["name"]: (v.get("rule") or {}).get("position") for v in (strat or {}).values() if v.get("rule")})
        SWINGS[:] = [sw for sw in fetch_swings(nj) if sw.get("sym") == "^N225" and sw.get("date") == dj]
        set_policy(feat, out)
        data_txt = (swing_lines() + "\n\n" if SWINGS else "") + data_block(feat, sigs, None, contrib, movers, flow, strat, st)
        targets = R.movers_of(movers, contrib, feat, quota={"index": 2, "swing": 1, "jp_sector": 2, "jp_stock": 2}, swings=SWINGS)
        targets = [t for t in targets if t.get("kind") != "index" or t.get("key") == "^N225"]
        hunted = fetch_hunt_news(targets, hours=12, now=nj, limit=len(targets))
        try:
            wraps = [w for w in fetch_wraps(hours=12, now=nj) if "日本" in str(w.get("source", ""))]
        except Exception:
            wraps = []
        news_txt, news_texts = news_block(out, saved_news, wraps, hunted, targets)
        note_bodies()
        allowed = allowed_numbers(feat, sigs, None, news_texts, contrib, movers, flow, strat, st)
        known = set(feat) | {x["id"] for x in sigs} | {x for x, _ in HEAVY_US + HEAVY_JP} | {m["sym"] for m in movers or []}
        eb._gemini_reset(DEEP_BUDGET)
        r = _ask(_evening_prompt(data_txt, news_txt, ai["chief"], dj), EVENING_SCHEMA, "夕方の更新:日本", tries=1, models=CHIEF_MODELS)
        dropped = []
        c = clean_chief({"headline": r.get("headline"), "jp": r.get("jp")}, allowed, known, dropped)
    except Exception as e:
        print(f"  [WARN] 夕方の日本の更新に失敗(朝の見解のまま): {type(e).__name__}: {e}")
        return False
    if not c.get("headline") or not (c.get("jp") or {}).get("summary"):
        print("  [WARN] 夕方の日本の更新: 見出しか要約が空(朝の見解のまま)")
        return False
    jp = c["jp"]
    d = _day_dir(_f(feat, "^N225", "c1"))
    if d:
        jp["direction"] = d   # 方向は今日の日経平均の動きそのもの(AIの言葉より数字を優先)
    chief = dict(ai["chief"])
    ai["evening"] = {"updated": res.get("updated"), "asof_jp": dj, "morning_headline": chief.get("headline"),
                     "morning_jp": chief.get("jp"), "dropped": dropped[:10], "targets": [t["label"] for t in targets], "hunted": len(hunted)}
    chief["headline"], chief["jp"] = c["headline"], jp
    ai["chief"] = chief
    res["ai"] = ai
    print(f"  夕方の日本の更新: {c['headline']}(探す対象 {len(targets)}・記事 {len(hunted)}本・捨てた文 {len(dropped)})")
    return True


OFFHOURS_SCHEMA = {"type": "OBJECT", "properties": {
    "headline": {"type": "STRING"},
    "items": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
        "title": {"type": "STRING"}, "what": {"type": "STRING"}, "why": {"type": "STRING"}, "effect": {"type": "STRING"},
        "sectors": {"type": "ARRAY", "items": {"type": "STRING"}}, "evidence": {"type": "ARRAY", "items": {"type": "STRING"}}},
        "required": ["title", "what", "why", "effect", "evidence"]}},
    "jp_today": {"type": "STRING"}}, "required": ["headline", "items", "jp_today"]}
OFFHOURS_MIN_COVER = 3   # 取引時間外の出来事として扱う、同じ出来事を報じた媒体の数の下限


def _pub(a):
    """記事の配信時刻(UTCの datetime)。読めなければ None"""
    from datetime import timezone
    t = str(a.get("publishedAt") or "")
    try:
        d = datetime.fromisoformat(t.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def offhours_events(articles, since):
    """since(前回の分析の時刻)より後に配信された記事から、取引時間外の重要な出来事(3社以上が報じた・見方の記事でない)を選ぶ。
    戻り値 (重要な出来事, 順位を付けたそのほかの記事)"""
    import news_rank as R
    pool = [a for a in _dedupe(list(articles or [])) if (_pub(a) or since) > since]
    ranked = R.rank(pool)[:NEWS_MAX]
    keys = [k for k in R.key_events(ranked) if (k.get("coverage") or 1) >= OFFHOURS_MIN_COVER]
    return keys, [a for a in ranked if not any(a is k for k in keys)]


def _offhours_prompt(chief, since_txt, data_txt, news_txt, when="今日", timing=""):
    prev = {"headline": (chief or {}).get("headline"), "root": ((chief or {}).get("root_cause") or {}).get("summary")}
    return COMMON + f"""
あなたの役割: 取引時間外の担当。前回の分析({since_txt})の後、株式市場が閉まっている間(週末・夜間・祝日)に出た重要なニュースを、
次の取引の前に投資家へ伝える。前回の分析の見解は下の『前回の見解』。
{timing}
- 『重要な出来事』の記事を中心に、相場への影響が大きい順に1〜4件。市場全体・業種(半導体など)に効くものを先に、個別企業はその例として
- それぞれ title(20字以内の日本語)、what(何が起きたか。だれが・何を・いつ。1〜2文)、why(なぜ株価に効くか。仕組みを1〜2文)、
  effect(米国株・日本株のどの業種にどちら向きに効きそうか。確かでない時は「〜の可能性」と書き、決めつけない)、
  sectors(効きそうな業種の名前)、evidence(根拠の記事の番号 N1 など)
- 記事に無い事実・数字を作らない。法案・政策は、まだ決まっていない手続き(下院の審議など)があればそう書く
- jp_today: {when}の日本株の取引で、これらの出来事がどう効きそうかを1〜2文。下の『データ』にシカゴの日経平均先物があれば、
  その時刻より後に出たニュースはまだ先物に入っていないことに注意する
- headline: 取引時間外の出来事を一言で(30字以内)
■前回の見解
{json.dumps(prev, ensure_ascii=False)}

■データ
{data_txt}

■ニュース(前回の分析の後に配信されたもの)
{news_txt}"""


def offhours_update(res, out=None, closes=None, now=None):
    """2026-12-21 Shio「深夜にこのようなニュースがあったようです、盛り込まれていますか?」(米上院の対中AI半導体輸出規制法案の可決)。
    朝、米国の取引日が同じで前回のAIの見解を使い回す時(週末・祝日の後)に、前回の分析の後に出た重要な出来事(3社以上が報道)があれば、
    AI 1回で「取引時間外の重要ニュース」として何が起きたか・なぜ効くか・どの業種に効くかをまとめる。前回の見解は書き換えない。
    Geminiの枠は、その朝は分析を動かさないので空いている。まとめた時は True"""
    from datetime import timezone
    eb = _eb()
    ai = res.get("ai") or {}
    nj = (now or datetime.now(eb.JST)).astimezone(eb.JST)
    if not out or not ai.get("reused_from") or not ai.get("chief") or not (5 <= nj.hour < 12):
        return False
    if str((ai.get("offhours") or {}).get("updated", ""))[:10] == nj.strftime("%Y-%m-%d"):
        return False   # 今朝はまとめ済み(予備の起動)
    try:
        since = datetime.fromisoformat(ai["reused_from"]).astimezone(timezone.utc)
    except ValueError:
        return False
    keys, rest = offhours_events(list(out.get("econ_articles") or []) + list(out.get("major_articles") or []), since)
    if not keys:
        print("  取引時間外の重要ニュース: 前回の分析の後に、3社以上が報じた出来事は無い")
        return False
    lines, texts, numbered = ["■重要な出来事(3社以上が報道)"], [], []
    for a in keys + [None] + rest[:20]:
        if a is None:
            lines.append("■そのほかのニュース(重要度の高い順)")
            continue
        n = len(numbered) + 1
        lines.append(_art_line(n, a, 300, _tags(a)))
        texts.append(f"{a.get('title', '')} — {(a.get('description') or '')[:300]}")
        numbered.append((n, a))
    feat = res.get("features") or {}
    data = [f"{nm}: {_fmt(_f(feat, sym, 'c1'))}(前回の取引日)" for sym, nm in (("SPY", "S&P 500"), ("SMH", "半導体ETF"), ("^N225", "日経平均"), ("JPY=X", "ドル円"))
            if _f(feat, sym, "c1") is not None]
    import track as T
    fg = T.fut_gap(closes or {})
    if fg:
        data.append(f"シカゴの日経平均先物 {fg['fut']:,.0f}円({fg['fut_time']} UTC 時点)。日経平均の終値({fg['base_date']})より {fg['gap']:+.2f}%")
    allowed = allowed_numbers(feat, res.get("signals") or [], None, texts + data, res.get("contrib"), res.get("movers"), res.get("flow"),
                              res.get("strategy"), res.get("structure"))
    try:
        eb._gemini_reset(DEEP_BUDGET)
        # 2026-12-26(土): 市場が休みの日に「東京市場でも売りが先行し」と、済んだ取引の材料をこれからの話として書いた
        nxt, wd = next_jp_session(nj), "月火水木金土日"
        when = "今日" if nxt == nj.date() else f"次({nxt.month}/{nxt.day} {wd[nxt.weekday()]})"
        timing = f"- 今は{nj.month}/{nj.day}({wd[nj.weekday()]})の{nj.hour}時台。日本の次の取引は{nxt.month}/{nxt.day}({wd[nxt.weekday()]})。"
        dj, c1 = _f(feat, "^N225", "date"), _f(feat, "^N225", "c1")
        if dj and c1 is not None and datetime.fromisoformat(f"{dj}T15:30:00+09:00") > since:
            timing += f"日本の{dj}の取引(日経平均 {_fmt(c1)})は前回の分析の後に終わっている。その日の15:30より前に出たニュースはもう日本株に入っているので、これから初めて響くようには書かず、すでに反応したと書く。"
        r = _ask(_offhours_prompt(ai["chief"], ai["reused_from"][:16].replace("T", " "), "\n".join(data), "\n".join(lines), when, timing),
                 OFFHOURS_SCHEMA, "取引時間外の重要ニュース", tries=1, models=CHIEF_MODELS)
    except Exception as e:
        print(f"  [WARN] 取引時間外の重要ニュースのまとめに失敗: {type(e).__name__}: {e}")
        return False
    dropped, items = [], []
    for x in (r.get("items") or [])[:4]:
        if not isinstance(x, dict):
            continue
        it = {k: scrub(x.get(k), allowed, dropped) for k in ("title", "what", "why", "effect")}
        if not it["title"] or not it["what"]:
            continue
        ev = [int(m.group(1)) for m in (re.match(r"N(\d+)$", str(e).strip()) for e in x.get("evidence") or []) if m]
        src = [eb._art(a) for n, a in numbered if n in ev][:4]
        it.update({"sectors": [str(s)[:20] for s in (x.get("sectors") or [])[:4]], "sources": src})
        items.append(it)
    if not items:
        print("  [WARN] 取引時間外の重要ニュース: 使える項目が無い")
        return False
    ai["offhours"] = {"updated": res.get("updated") or nj.strftime("%Y-%m-%dT%H:%M+09:00"), "since": ai["reused_from"],
                      "headline": scrub(r.get("headline"), allowed, dropped), "items": items,
                      "jp_today": scrub(r.get("jp_today"), allowed, dropped), "jp_date": nxt.isoformat(), "dropped": dropped[:10],
                      "keys": [k.get("title", "") for k in keys]}
    res["ai"] = ai
    print(f"  取引時間外の重要ニュース: {ai['offhours']['headline']}(出来事 {len(items)}件・重要な記事 {len(keys)}本・捨てた文 {len(dropped)})")
    return True


def add_history(res, prev):
    """前回までの履歴に今日の見立てを足す(同じ日は置き換え)。答え合わせ用に指数の終値も残す"""
    hist = [h for h in ((prev or {}).get("history") or []) if isinstance(h, dict)]
    c = (res.get("ai") or {}).get("chief")
    entry = {"date": res["asof"]["us"], "spy": _f(res["features"], "SPY", "last"), "n225": _f(res["features"], "^N225", "last"),
             "us": c["us"]["direction"] if c else None, "jp": c["jp"]["direction"] if c else None,
             "headline": c["headline"] if c else (res["rules"]["d5"][0]["title"] if res["rules"]["d5"] else ""),
             "short": c["outlook_short"] if c else ""}
    hist = [h for h in hist if h.get("date") != entry["date"]] + [entry]
    res["history"] = sorted(hist, key=lambda h: h.get("date") or "")[-HISTORY_DAYS:]
    return res


PREV_READ_FAILED = [False]   # 前回の分析を読めなかったか(ファイルが無いのとは別)


def _read_prev():
    try:
        _, b = _eb()._gh_get_file(ANALYSIS_PATH)
        PREV_READ_FAILED[0] = False
        return json.loads(b.decode("utf-8")) if b else None
    except Exception as e:
        print(f"  [WARN] 前回の深掘り分析を読めない(書き出しの前にもう一度読む): {e}")
        PREV_READ_FAILED[0] = True
        return None


def track_before(fetched):
    """答え合わせ(track.py)の前半: 記録を読み、5営業日たった予想を採点し、考察し、チーフに渡す文を作る。失敗しても分析は続ける"""
    global TRACK_CONTEXT
    import track as T
    TRACK_CONTEXT = ""
    TRACK_PCT.clear()
    try:
        eb = _eb()
        tr = T.load(eb._gh_get_file)
        if tr is None:   # 読めない時は採点も保存もしない(記録を空で上書きしない)
            return None, {}, {}
        cl = fetched.get("close") or {}
        closes = {m: cl.get(sym) or [] for m, (sym, _) in T.MKTS.items()}
        closes["vix"] = cl.get("^VIX") or []   # 値幅の予想に使う(2026-12-10)
        closes["fut"] = fetch_fut()   # 日本の予想と今日の向きに使う(2026-12-21)
        T.evaluate_days(tr, closes)
        names = {s: n for s, n, _ in all_symbols()}
        groups = {}
        for s, _, g in all_symbols():
            groups.setdefault(g, []).append(s)
        n = T.evaluate(tr, closes, fetched.get("rows") or {}, names, groups)
        # 2026-12-05: 考察は朝の要約の時計(8:00の投稿までの待ち時間を含む)を使い切って毎回失敗していたため、深掘り分析と同じ枠で数え直す
        eb._gemini_reset(DEEP_BUDGET)
        k = T.reflect(tr, lambda p, sc, label: _ask(p, sc, label, models=CHIEF_MODELS)) if n or any(
            x.get("status") == "evaluated" and not x.get("reflection") for x in tr["items"]) else 0
        bnds = T.bands(closes)
        T.summary(tr)
        TRACK_CONTEXT = T.context(tr, bnds)
        pl = T.prior_lines(closes)
        if pl:
            TRACK_CONTEXT += "\n" + pl
        TRACK_PCT.update(T.numbers(bnds, closes))
        s = tr["summary"]["all"]
        print(f"  答え合わせ: 採点 {n}件・考察 {k}件・これまで {s['hit']}/{s['n']} 的中・判定待ち {tr['summary']['pending']}件")
        return tr, closes, bnds
    except Exception as e:
        print(f"  [WARN] 答え合わせの準備に失敗(分析は続ける): {type(e).__name__}: {e}")
        return None, {}, {}


def track_after(tr, res, closes, bnds):
    """答え合わせの後半: 今回の予想を保存し、成績の要約を分析にも載せる"""
    if tr is None:
        return
    import track as T
    try:
        T.adjust(res, closes)   # 2026-12-08: AIの方向を過去25年の統計で補正してから保存・表示する
        n = T.record(tr, res, closes, bnds)
        from datetime import datetime, timezone
        if (datetime.now(timezone.utc).hour + 9) % 24 < 9:   # 朝(日本の取引の前)だけ、今日の日経平均の向きを保存する
            n += T.record_day(tr, closes, res.get("updated", ""))
        res["track"] = T.summary(tr)
        _eb()._gh_put_file(T.TRACK_PATH, json.dumps(tr, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
                           f"📒 見立ての答え合わせ: 予想 {n}件を保存")
    except Exception as e:
        print(f"  [WARN] 答え合わせの保存に失敗(分析は続ける): {type(e).__name__}: {e}")


def memory_before(fetched):
    """分析の記録(memory.py)を読み、これまでの記録から読める構造をチーフに渡す文にする。失敗しても分析は続ける"""
    global MEMORY_CONTEXT
    import memory as M
    MEMORY_CONTEXT = ""
    try:
        mem = M.load(_eb()._gh_get_file)
        if mem is None:   # 読めない時は積まない(記録を空で上書きしない)
            return None
        upto = ((fetched or {}).get("quality") or {}).get("expected_us")
        MEMORY_CONTEXT = M.context(mem, upto)
        print(f"  分析の記録: {len(mem['records'])}件を読んだ")
        return mem
    except Exception as e:
        print(f"  [WARN] 分析の記録の準備に失敗(分析は続ける): {type(e).__name__}: {e}")
        return None


def memory_after(mem, res, tr=None):
    """今回の要点を記録に積み、記録全体を分析して画面に載せ、保存する"""
    if mem is None:
        return
    import memory as M
    try:
        M.upsert(mem, M.snapshot(res))
        res["memory"] = M.analyze(mem, tr)
        _eb()._gh_put_file(M.MEM_PATH, json.dumps(mem, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
                           f"🗂 分析の記録: {res.get('asof', {}).get('us')} を積んだ(全{len(mem['records'])}件)")
        m = res["memory"]
        print(f"  分析の記録: 全{m['n']}件、動きの型「{(m.get('type_now') or {}).get('type')}」{(m.get('type_now') or {}).get('streak')}件連続、"
              f"前回からの変化 {len(m.get('changes') or [])}件")
    except Exception as e:
        print(f"  [WARN] 分析の記録の保存に失敗(分析は続ける): {type(e).__name__}: {e}")


def publish_analysis(out=None, market=None, fetch=None, prev=None, saved_news=None, waits=None, flow_fn=None):
    eb = _eb()
    fetched = fetch_all(fetch, waits=waits)
    if prev is None:
        prev = _read_prev()
    tr, closes, bnds = track_before(fetched)
    mem = memory_before(fetched)
    # 2026-12-01: 同じ米国の取引日のAIの見解が既にあれば、AIは動かさず前回の見解を使う(夕方の更新・予備の起動)。
    # Geminiの1日の枠はJST 17:00に切り替わり、夕方17:30と翌朝8:00が同じ枠に入る。11/30夕方に7人の分析を全部動かしたら
    # 軽いモデルを11回使い、12/01朝の分析の途中で1日の上限に達して3人分が抜けた。夕方に新しいのは日本の終値だけなので、
    # 数字・需給・構造は今回の取得で作り直し、AIの見解は朝のものを残して枠を翌朝に回す
    spy = (fetched.get("rows") or {}).get("SPY") or []
    pa = (prev or {}).get("ai") or {}
    skip_ai = bool(spy) and pa.get("ok") and ((prev or {}).get("asof") or {}).get("us") == spy[-1][0]
    res = build_analysis(fetched, market, out, ai=not skip_ai, saved_news=saved_news, prev=prev, flow_fn=flow_fn)
    if res is None:
        print("  深掘り分析: 米国セクターのデータが足りないため更新しません")
        return False
    if skip_ai:
        res["ai"]["errors"] = ["同じ米国の取引日の見解が既にあるため、AIは動かさない(Geminiの1日の枠を翌朝の分析に残す)"]
    if prev is None and PREV_READ_FAILED[0]:
        # 2026-12-10: 最初に読めなかった時は、書き出しの前にもう一度読む。読めないまま書くと、見立ての履歴(history)が今日の分だけになって消える
        prev = _read_prev()
        if PREV_READ_FAILED[0]:
            print("  [WARN] 前回の深掘り分析をまた読めない。見立ての履歴は今日の分だけになる")
    reuse_ai(res, prev)
    offhours_update(res, out, closes)
    evening_jp(res, out, saved_news)
    add_history(res, prev)
    track_after(tr, res, closes, bnds)
    memory_after(mem, res, tr)
    text = json.dumps(res, ensure_ascii=False, separators=(",", ":"))
    eb._gh_put_file(ANALYSIS_PATH, text.encode("utf-8"), f"🔎 学習アプリの深掘り分析: {res['updated'][:16]}")
    ai = res["ai"]
    print(f"  深掘り分析: {len(res['features'])}銘柄、AI {'成功' if ai.get('ok') else '失敗'}"
          f"({' → '.join(ai.get('steps') or [])})、照合で捨てた文 {len(ai.get('dropped') or [])}件")
    return True


def ensure_fresh(now=None):
    """投稿の後の予備の起動で呼ぶ。今朝の深掘り分析が無い・古い・データが欠けていたら作り直す
    (ニュースは前回保存した行を使う)。作り直したら True"""
    from datetime import datetime, timezone
    prev = _read_prev()
    exp = expected_us_date(now or datetime.now(timezone.utc))
    q = (prev or {}).get("quality") or {}
    fresh = prev and (prev.get("asof") or {}).get("us") == exp and q.get("complete") and (prev.get("ai") or {}).get("ok")
    if fresh:
        print(f"  深掘り分析は今朝の分({exp})がそろっているため、作り直さない")
        return False
    print(f"  深掘り分析を作り直す(前回: 日付 {(prev or {}).get('asof')}, データ{'そろい' if q.get('complete') else '欠けあり'})")
    return publish_analysis(None, None, prev=prev, saved_news=((prev or {}).get("ai") or {}).get("news"), waits=BACKUP_WAITS)


if __name__ == "__main__":   # ローカル確認: AIなしで計算だけして標準出力へ
    t = time.time()
    fe = fetch_all(waits=())
    r = build_analysis(fe, ai=False, now=datetime.now())
    print("quality:", json.dumps(r["quality"], ensure_ascii=False))
    print(json.dumps({k: r[k] for k in ("asof", "breadth", "rules")}, ensure_ascii=False, indent=1))
    print("signals:", json.dumps(r["signals"], ensure_ascii=False))
    print(f"{time.time() - t:.1f}秒")

"""銘柄の割安・割高の判断(2026-11-28 Shio「検索した銘柄の割安・割高具合を様々なデータを駆使して判断できるように」)

毎朝(時計が7:40ごろに起動)、決めた銘柄の一覧について、Yahoo のチャート(日足)と公開の時系列(バリュエーション・業績)を取り、
指標を計算し、業種の中央値と比べ、割安・割高を判断して理由を書き、1銘柄1ファイルの JSON と検索用の index.json を作る。
ログインの要らない公開の窓口だけを使う。AIは使わない(Geminiの枠に収まらないため。理由の文は数字から規則で組み立てる)。
設計は learn/DESIGN_STOCK.md。

使い方: python stocks.py <出力先のフォルダ>   (ワークフローが、そのフォルダを履歴の無いブランチ stock-data に置く)
"""
import json
import math
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

JST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; econobot-stocks/1.0)"

# (ティッカー, 日本語名, 業種, 市場)
UNIVERSE = [
    # 米国: 半導体
    ("NVDA", "エヌビディア", "半導体", "us"), ("AMD", "AMD", "半導体", "us"), ("AVGO", "ブロードコム", "半導体", "us"),
    ("INTC", "インテル", "半導体", "us"), ("QCOM", "クアルコム", "半導体", "us"), ("TXN", "テキサス・インスツルメンツ", "半導体", "us"),
    ("MU", "マイクロン", "半導体", "us"), ("AMAT", "アプライド・マテリアルズ", "半導体", "us"), ("LRCX", "ラムリサーチ", "半導体", "us"),
    ("KLAC", "KLA", "半導体", "us"), ("ADI", "アナログ・デバイセズ", "半導体", "us"), ("MRVL", "マーベル", "半導体", "us"),
    ("ARM", "アーム", "半導体", "us"), ("TSM", "TSMC(ADR)", "半導体", "us"), ("ASML", "ASML(ADR)", "半導体", "us"),
    # 米国: ソフトウェア・IT
    ("MSFT", "マイクロソフト", "ソフトウェア", "us"), ("ORCL", "オラクル", "ソフトウェア", "us"), ("CRM", "セールスフォース", "ソフトウェア", "us"),
    ("ADBE", "アドビ", "ソフトウェア", "us"), ("NOW", "サービスナウ", "ソフトウェア", "us"), ("INTU", "インテュイット", "ソフトウェア", "us"),
    ("PLTR", "パランティア", "ソフトウェア", "us"), ("SNOW", "スノーフレイク", "ソフトウェア", "us"), ("PANW", "パロアルト", "ソフトウェア", "us"),
    ("CRWD", "クラウドストライク", "ソフトウェア", "us"), ("SHOP", "ショッピファイ", "ソフトウェア", "us"),
    ("AAPL", "アップル", "ハードウェア", "us"), ("CSCO", "シスコ", "ハードウェア", "us"), ("IBM", "IBM", "ハードウェア", "us"), ("DELL", "デル", "ハードウェア", "us"),
    # 米国: 通信・メディア
    ("GOOGL", "アルファベット", "通信・メディア", "us"), ("META", "メタ", "通信・メディア", "us"), ("NFLX", "ネットフリックス", "通信・メディア", "us"),
    ("DIS", "ディズニー", "通信・メディア", "us"), ("T", "AT&T", "通信・メディア", "us"), ("VZ", "ベライゾン", "通信・メディア", "us"),
    ("TMUS", "Tモバイル", "通信・メディア", "us"), ("CMCSA", "コムキャスト", "通信・メディア", "us"),
    # 米国: 一般消費財
    ("AMZN", "アマゾン", "一般消費財", "us"), ("TSLA", "テスラ", "一般消費財", "us"), ("HD", "ホーム・デポ", "一般消費財", "us"),
    ("MCD", "マクドナルド", "一般消費財", "us"), ("NKE", "ナイキ", "一般消費財", "us"), ("SBUX", "スターバックス", "一般消費財", "us"),
    ("LOW", "ロウズ", "一般消費財", "us"), ("BKNG", "ブッキング", "一般消費財", "us"), ("TJX", "TJX", "一般消費財", "us"),
    ("UBER", "ウーバー", "一般消費財", "us"), ("ABNB", "エアビーアンドビー", "一般消費財", "us"),
    # 米国: 生活必需品
    ("WMT", "ウォルマート", "生活必需品", "us"), ("COST", "コストコ", "生活必需品", "us"), ("PG", "P&G", "生活必需品", "us"),
    ("KO", "コカ・コーラ", "生活必需品", "us"), ("PEP", "ペプシコ", "生活必需品", "us"), ("PM", "フィリップ・モリス", "生活必需品", "us"),
    ("MO", "アルトリア", "生活必需品", "us"), ("MDLZ", "モンデリーズ", "生活必需品", "us"),
    # 米国: ヘルスケア
    ("LLY", "イーライリリー", "ヘルスケア", "us"), ("UNH", "ユナイテッドヘルス", "ヘルスケア", "us"), ("JNJ", "ジョンソン&ジョンソン", "ヘルスケア", "us"),
    ("MRK", "メルク", "ヘルスケア", "us"), ("ABBV", "アッヴィ", "ヘルスケア", "us"), ("PFE", "ファイザー", "ヘルスケア", "us"),
    ("TMO", "サーモフィッシャー", "ヘルスケア", "us"), ("ABT", "アボット", "ヘルスケア", "us"), ("AMGN", "アムジェン", "ヘルスケア", "us"),
    ("ISRG", "インテュイティブサージカル", "ヘルスケア", "us"), ("NVO", "ノボノルディスク(ADR)", "ヘルスケア", "us"),
    # 米国: 金融
    ("JPM", "JPモルガン", "金融", "us"), ("BAC", "バンク・オブ・アメリカ", "金融", "us"), ("WFC", "ウェルズ・ファーゴ", "金融", "us"),
    ("GS", "ゴールドマン・サックス", "金融", "us"), ("MS", "モルガン・スタンレー", "金融", "us"), ("C", "シティグループ", "金融", "us"),
    ("BRK-B", "バークシャー・ハサウェイ", "金融", "us"), ("V", "ビザ", "金融", "us"), ("MA", "マスターカード", "金融", "us"),
    ("AXP", "アメックス", "金融", "us"), ("BLK", "ブラックロック", "金融", "us"), ("SCHW", "チャールズ・シュワブ", "金融", "us"),
    ("COIN", "コインベース", "金融", "us"),
    # 米国: 資本財
    ("GE", "GEエアロスペース", "資本財", "us"), ("CAT", "キャタピラー", "資本財", "us"), ("BA", "ボーイング", "資本財", "us"),
    ("HON", "ハネウェル", "資本財", "us"), ("UPS", "UPS", "資本財", "us"), ("RTX", "RTX", "資本財", "us"),
    ("LMT", "ロッキード・マーチン", "資本財", "us"), ("DE", "ディア", "資本財", "us"), ("UNP", "ユニオン・パシフィック", "資本財", "us"),
    # 米国: エネルギー・素材・公益・不動産
    ("XOM", "エクソンモービル", "エネルギー", "us"), ("CVX", "シェブロン", "エネルギー", "us"), ("COP", "コノコフィリップス", "エネルギー", "us"),
    ("SLB", "SLB", "エネルギー", "us"), ("LIN", "リンデ", "素材", "us"), ("NEM", "ニューモント", "素材", "us"), ("FCX", "フリーポート", "素材", "us"),
    ("NEE", "ネクステラ", "公益", "us"), ("DUK", "デューク", "公益", "us"), ("SO", "サザン", "公益", "us"),
    ("PLD", "プロロジス", "不動産", "us"), ("AMT", "アメリカン・タワー", "不動産", "us"),
    # 日本
    ("7203.T", "トヨタ自動車", "自動車", "jp"), ("7267.T", "ホンダ", "自動車", "jp"), ("6902.T", "デンソー", "自動車", "jp"),
    ("5108.T", "ブリヂストン", "自動車", "jp"),
    ("6758.T", "ソニーグループ", "電機・精密", "jp"), ("6861.T", "キーエンス", "電機・精密", "jp"), ("6501.T", "日立製作所", "電機・精密", "jp"),
    ("6954.T", "ファナック", "電機・精密", "jp"), ("6594.T", "ニデック", "電機・精密", "jp"), ("6981.T", "村田製作所", "電機・精密", "jp"),
    ("6762.T", "TDK", "電機・精密", "jp"), ("6503.T", "三菱電機", "電機・精密", "jp"), ("6701.T", "NEC", "電機・精密", "jp"),
    ("7751.T", "キヤノン", "電機・精密", "jp"), ("7741.T", "HOYA", "電機・精密", "jp"), ("4543.T", "テルモ", "電機・精密", "jp"),
    ("8035.T", "東京エレクトロン", "半導体", "jp"), ("6857.T", "アドバンテスト", "半導体", "jp"), ("6920.T", "レーザーテック", "半導体", "jp"),
    ("6146.T", "ディスコ", "半導体", "jp"), ("6723.T", "ルネサス", "半導体", "jp"), ("4063.T", "信越化学", "化学", "jp"),
    ("4452.T", "花王", "化学", "jp"), ("4901.T", "富士フイルム", "化学", "jp"),
    ("9984.T", "ソフトバンクグループ", "情報通信", "jp"), ("9432.T", "NTT", "情報通信", "jp"), ("9433.T", "KDDI", "情報通信", "jp"),
    ("6702.T", "富士通", "情報通信", "jp"), ("4689.T", "LINEヤフー", "情報通信", "jp"), ("4385.T", "メルカリ", "情報通信", "jp"),
    ("8306.T", "三菱UFJ", "銀行・金融", "jp"), ("8316.T", "三井住友FG", "銀行・金融", "jp"), ("8411.T", "みずほFG", "銀行・金融", "jp"),
    ("8766.T", "東京海上", "銀行・金融", "jp"), ("8725.T", "MS&AD", "銀行・金融", "jp"), ("8591.T", "オリックス", "銀行・金融", "jp"),
    ("8604.T", "野村HD", "銀行・金融", "jp"),
    ("8058.T", "三菱商事", "商社", "jp"), ("8031.T", "三井物産", "商社", "jp"), ("8001.T", "伊藤忠商事", "商社", "jp"),
    ("8053.T", "住友商事", "商社", "jp"), ("8002.T", "丸紅", "商社", "jp"),
    ("6367.T", "ダイキン", "機械", "jp"), ("6273.T", "SMC", "機械", "jp"), ("7011.T", "三菱重工", "機械", "jp"),
    ("7012.T", "川崎重工", "機械", "jp"), ("6301.T", "コマツ", "機械", "jp"),
    ("9983.T", "ファーストリテイリング", "小売・サービス", "jp"), ("3382.T", "セブン&アイ", "小売・サービス", "jp"), ("8267.T", "イオン", "小売・サービス", "jp"),
    ("6098.T", "リクルート", "小売・サービス", "jp"), ("4661.T", "オリエンタルランド", "小売・サービス", "jp"),
    ("7974.T", "任天堂", "娯楽", "jp"), ("7832.T", "バンダイナムコ", "娯楽", "jp"),
    ("4502.T", "武田薬品", "医薬品", "jp"), ("4568.T", "第一三共", "医薬品", "jp"), ("4519.T", "中外製薬", "医薬品", "jp"),
    ("2914.T", "JT", "食品", "jp"), ("2802.T", "味の素", "食品", "jp"),
    ("9020.T", "JR東日本", "運輸", "jp"), ("9022.T", "JR東海", "運輸", "jp"), ("9101.T", "日本郵船", "運輸", "jp"), ("9104.T", "商船三井", "運輸", "jp"),
    ("5401.T", "日本製鉄", "素材・エネルギー", "jp"), ("1605.T", "INPEX", "素材・エネルギー", "jp"), ("9501.T", "東京電力", "素材・エネルギー", "jp"),
    ("8801.T", "三井不動産", "不動産", "jp"), ("8802.T", "三菱地所", "不動産", "jp"),
]
BENCH = {"us": "SPY", "jp": "1306.T"}
TS_TYPES = ["trailingPeRatio", "trailingForwardPeRatio", "trailingPegRatio", "trailingPbRatio", "trailingPsRatio",
            "trailingEnterprisesValueEBITDARatio", "trailingEnterprisesValueRevenueRatio", "trailingMarketCap",
            "quarterlyDilutedEPS", "quarterlyTotalRevenue", "annualTotalRevenue", "annualNetIncome", "annualFreeCashFlow"]
FIN_SECTORS = {"金融", "銀行・金融"}


# ---------- 取得 ----------
def _get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            if i + 1 == tries:
                raise
            time.sleep(2 + 3 * i)


def fetch_chart(sym, rng="2y"):
    d = _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval=1d")
    r = d["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    rows = []
    for i, t in enumerate(r.get("timestamp") or []):
        c = q["close"][i]
        if c is None:
            continue
        dt = datetime.fromtimestamp(t + (r["meta"].get("gmtoffset") or 0), timezone.utc).strftime("%Y-%m-%d")
        rows.append([dt, q["open"][i], q["high"][i], q["low"][i], c, q["volume"][i] or 0])
    return r["meta"], rows


def fetch_ts(sym, now=None):
    now = now or datetime.now(timezone.utc)
    p1, p2 = int((now - timedelta(days=365 * 6)).timestamp()), int(now.timestamp()) + 86400
    d = _get("https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/"
             f"{sym}?type={','.join(TS_TYPES)}&period1={p1}&period2={p2}")
    out = {}
    for r in d["timeseries"]["result"]:
        t = r["meta"]["type"][0]
        out[t] = [[x["asOfDate"], x["reportedValue"]["raw"]] for x in (r.get(t) or []) if x and x.get("reportedValue")]
    return out


def fetch_short_volume(days=5, now=None):
    """FINRA の日々の空売り出来高(全銘柄の1ファイル)。直近の数日の合計で、銘柄ごとの空売りの比率を返す。取れなければ空"""
    now = now or datetime.now(JST)
    tot, got = {}, 0
    d = now.date()
    for _ in range(12):
        d -= timedelta(days=1)
        if d.weekday() >= 5:
            continue
        try:
            req = urllib.request.Request(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d:%Y%m%d}.txt", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as r:
                txt = r.read().decode("utf-8", "ignore")
        except Exception:
            continue
        for line in txt.splitlines()[1:]:
            p = line.split("|")
            if len(p) < 5:
                continue
            try:
                s, v = int(float(p[2])), int(float(p[4]))
            except ValueError:
                continue
            a = tot.setdefault(p[1], [0, 0])
            a[0] += s
            a[1] += v
        got += 1
        if got >= days:
            break
    return {k: round(v[0] * 100 / v[1], 1) for k, v in tot.items() if v[1] > 0}, got


# ---------- 計算 ----------
def _last(xs):
    return xs[-1][1] if xs else None


def sma(c, n):
    return sum(c[-n:]) / n if len(c) >= n else None


def rsi(c, n=14):
    if len(c) <= n:
        return None
    g = l = 0.0
    for i in range(1, n + 1):
        d = c[i] - c[i - 1]
        g += max(d, 0)
        l += max(-d, 0)
    g, l = g / n, l / n
    for i in range(n + 1, len(c)):
        d = c[i] - c[i - 1]
        g = (g * (n - 1) + max(d, 0)) / n
        l = (l * (n - 1) + max(-d, 0)) / n
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)


def ema_series(c, n):
    k, out, e = 2 / (n + 1), [], None
    for x in c:
        e = x if e is None else x * k + e * (1 - k)
        out.append(e)
    return out


def macd(c):
    if len(c) < 35:
        return None
    m = [a - b for a, b in zip(ema_series(c, 12), ema_series(c, 26))]
    s = ema_series(m, 9)
    return {"macd": m[-1], "signal": s[-1], "hist": m[-1] - s[-1], "hist_prev": m[-2] - s[-2]}


def atr_pct(rows, n=14):
    if len(rows) <= n:
        return None
    trs = []
    for i in range(len(rows) - n, len(rows)):
        h, l, pc = rows[i][2], rows[i][3], rows[i - 1][4]
        if h is None or l is None:
            continue
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    return sum(trs) / len(trs) / rows[-1][4] * 100 if trs else None


def ret(c, n):
    return (c[-1] / c[-1 - n] - 1) * 100 if len(c) > n and c[-1 - n] else None


def pct_rank(hist, v):
    xs = [x for x in hist if x is not None and x > 0]
    if v is None or len(xs) < 4:
        return None
    return round(sum(1 for x in xs if x < v) * 100 / len(xs))


def median(xs):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else (xs[m - 1] + xs[m]) / 2


def indicators(rows, bench_rows=None):
    c = [r[4] for r in rows]
    v = [r[5] for r in rows]
    last, prev = c[-1], c[-2] if len(c) > 1 else None
    y = c[-252:]
    hi, lo = max(y), min(y)
    s50, s200 = sma(c, 50), sma(c, 200)
    s200_prev = sum(c[-220:-20]) / 200 if len(c) >= 220 else None
    md = macd(c)
    vol20 = None
    if len(c) > 21:
        rs = [math.log(c[i] / c[i - 1]) for i in range(len(c) - 20, len(c)) if c[i - 1]]
        mu = sum(rs) / len(rs)
        vol20 = math.sqrt(sum((x - mu) ** 2 for x in rs) / (len(rs) - 1)) * math.sqrt(252) * 100
    rel3 = None
    if bench_rows:
        bc = [r[4] for r in bench_rows]
        if ret(c, 63) is not None and ret(bc, 63) is not None:
            rel3 = ret(c, 63) - ret(bc, 63)
    return {
        "last": last, "chg1": (last / prev - 1) * 100 if prev else None, "date": rows[-1][0],
        "hi52": hi, "lo52": lo, "pos52": (last - lo) / (hi - lo) * 100 if hi > lo else None, "from_hi": (last / hi - 1) * 100,
        "sma20": sma(c, 20), "sma50": s50, "sma200": s200,
        "d50": (last / s50 - 1) * 100 if s50 else None, "d200": (last / s200 - 1) * 100 if s200 else None,
        "s200_up": (s200 > s200_prev) if s200 and s200_prev else None,
        "rsi": rsi(c), "macd_hist": md and md["hist"], "macd_cross": None if not md else
        ("上抜け" if md["hist"] > 0 >= md["hist_prev"] else "下抜け" if md["hist"] < 0 <= md["hist_prev"] else None),
        "atr": atr_pct(rows), "vol20": vol20,
        "r1m": ret(c, 21), "r3m": ret(c, 63), "r6m": ret(c, 126), "r12m": ret(c, 252), "rel3m": rel3,
        "vratio": v[-1] / (sum(v[-51:-1]) / 50) if len(v) > 51 and sum(v[-51:-1]) else None,
    }


def valuation(ts):
    pe_h = [x[1] for x in ts.get("trailingPeRatio", [])]
    ps_h = [x[1] for x in ts.get("trailingPsRatio", [])]
    pe, fpe, mcap = _last(ts.get("trailingPeRatio")), _last(ts.get("trailingForwardPeRatio")), _last(ts.get("trailingMarketCap"))
    eps = [x[1] for x in ts.get("quarterlyDilutedEPS", [])]
    rev = [x[1] for x in ts.get("quarterlyTotalRevenue", [])]
    fcf, ni, arev = _last(ts.get("annualFreeCashFlow")), _last(ts.get("annualNetIncome")), _last(ts.get("annualTotalRevenue"))
    yoy = lambda xs: (xs[-1] / xs[-5] - 1) * 100 if len(xs) >= 5 and xs[-5] and xs[-5] > 0 else None   # noqa: E731
    return {
        "pe": pe if pe and pe > 0 else None, "fpe": fpe if fpe and fpe > 0 else None,
        "peg": _last(ts.get("trailingPegRatio")), "pb": _last(ts.get("trailingPbRatio")), "ps": _last(ts.get("trailingPsRatio")),
        "ev_ebitda": _last(ts.get("trailingEnterprisesValueEBITDARatio")), "ev_rev": _last(ts.get("trailingEnterprisesValueRevenueRatio")),
        "mcap": mcap, "pe_pct": pct_rank(pe_h, pe), "pe_med": median([x for x in pe_h if x and x > 0]), "pe_n": len([x for x in pe_h if x and x > 0]),
        "ps_pct": pct_rank(ps_h, _last(ts.get("trailingPsRatio"))), "ps_med": median(ps_h),
        "eps_yoy": yoy(eps), "rev_yoy": yoy(rev), "eps_ttm": sum(eps[-4:]) if len(eps) >= 4 else None,
        "fcf_yield": fcf / mcap * 100 if fcf is not None and mcap else None,
        "margin": ni / arev * 100 if ni is not None and arev else None,
        "loss": bool(ni is not None and ni < 0),
        "pe_hist": ts.get("trailingPeRatio", [])[-24:],
    }


def _band(x, cuts, scores):
    """cuts を下から順に見て、x がどの区間かで点数を返す"""
    if x is None:
        return None
    for c, s in zip(cuts, scores):
        if x < c:
            return s
    return scores[-1]


def f1(x, d=1):
    return "—" if x is None else f"{x:.{d}f}"


def judge(v, ind, sec, sector, short=None):
    """割安・割高の判断。要因ごとに 割安側+2〜割高側−2 の点数と理由。重み付き平均で5段階"""
    parts = []

    def add(key, name, score, w, text):
        if score is not None:
            parts.append({"key": key, "name": name, "score": score, "w": w, "text": text})
    fin = sector in FIN_SECTORS
    # 1. 自分の過去のPER
    if v["pe"] and v["pe_pct"] is not None:
        s = _band(v["pe_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        add("pe_hist", "自分の過去のPER", s, 3 if v["pe_n"] >= 8 else 1.5,
            f"実績PERは{f1(v['pe'])}倍。過去{v['pe_n']}回の記録の中で" + ("最も低い水準" if v['pe_pct'] == 0 else "最も高い水準" if v['pe_pct'] >= 100 else f"下から{v['pe_pct']}%の位置") + f"(中央値 {f1(v['pe_med'])}倍)。"
            + ("自分の過去より安い水準です。" if s > 0 else "自分の過去より高い水準です。" if s < 0 else "過去の平均的な水準です。"))
    # 2. 業種のPER
    if v["pe"] and sec.get("pe"):
        r = v["pe"] / sec["pe"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        add("pe_sector", "業種と比べたPER", s, 2.5, f"業種({sector})の中央値 {f1(sec['pe'])}倍に対し {f1(v['pe'])}倍({f1(r * 100, 0)}%)。"
            + ("業種の中で割安です。" if s > 0 else "業種の中で割高です。" if s < 0 else "業種並みです。"))
    # 3. 成長を割り引いた見方(PEG、予想PERと実績PERの差、EPSの伸び)
    if v["peg"] and 0 < v["peg"] <= 10:   # 10を超えるPEGは成長率の分母が小さすぎて意味を持たない(データの歪み)
        s = _band(v["peg"], [1, 1.5, 2, 3], [2, 1, 0, -1, -2])
        add("peg", "成長を割り引いた割安さ(PEG)", s, 2, f"PEG(PER÷利益の成長率)は{f1(v['peg'], 2)}。1未満は成長に比べて割安、2を超えると成長を織り込み過ぎと読まれます。")
    if v["pe"] and v["fpe"]:
        g = (v["pe"] / v["fpe"] - 1) * 100
        s = _band(g, [-10, 0, 15, 40], [-1, 0, 0, 1, 2])
        add("fwd", "利益の伸びの見込み", s, 1.5, f"予想PER {f1(v['fpe'])}倍は実績PER {f1(v['pe'])}倍より" + (f"低く、来期の利益が約{f1(g, 0)}%伸びる見込みです。" if g > 0 else f"高く、来期の利益は減る見込みです(約{f1(-g, 0)}%)。"))
    # 4. 業種と比べたEV/EBITDA(金融は使わない)・PBR(金融は重く)
    if not fin and v["ev_ebitda"] and v["ev_ebitda"] > 0 and sec.get("ev_ebitda"):
        r = v["ev_ebitda"] / sec["ev_ebitda"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        add("ev", "業種と比べたEV/EBITDA", s, 1.5, f"EV/EBITDA {f1(v['ev_ebitda'])}倍(業種の中央値 {f1(sec['ev_ebitda'])}倍)。借金も含めた会社全体の値段を、稼ぐ力で割った倍率です。")
    if v["pb"] and v["pb"] > 0 and sec.get("pb"):
        r = v["pb"] / sec["pb"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        add("pb", "業種と比べたPBR", s, 2.5 if fin else 0.8, f"PBR {f1(v['pb'], 2)}倍(業種の中央値 {f1(sec['pb'], 2)}倍)。" + ("金融は資産の価値で比べるのが基本です。" if fin else ""))
    # 5. 現金を生む力
    if not fin and v["fcf_yield"] is not None:
        s = _band(v["fcf_yield"], [1, 2, 4, 6], [-2, -1, 0, 1, 2])
        add("fcf", "フリーキャッシュフロー利回り", s, 1.5, f"FCF利回りは{f1(v['fcf_yield'])}%(時価総額に対して1年に生む現金)。4%以上は現金の面で割安、1%未満は将来の成長への期待が大きく乗った値段です。")
    # 6. 自分の過去のPSR(赤字の会社はこちらを重く)
    if v["ps_pct"] is not None:
        s = _band(v["ps_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        add("ps_hist", "自分の過去のPSR", s, 2 if not v["pe"] else 0.8, f"PSR(時価総額÷売上){f1(v['ps'], 1)}倍は、過去の記録の中で"
            + ("最も低い水準です。" if v['ps_pct'] == 0 else "最も高い水準です。" if v['ps_pct'] >= 100 else f"下から{v['ps_pct']}%の位置です。"))
    tw = sum(p["w"] for p in parts)
    score = sum(p["score"] * p["w"] for p in parts) / tw if tw else None
    label = None if score is None else "割安" if score >= 1.0 else "やや割安" if score >= 0.35 else "妥当" if score > -0.35 else "やや割高" if score > -1.0 else "割高"
    conf = "高" if tw >= 9 and len(parts) >= 5 else "中" if tw >= 5 else "低"
    if conf == "高" and (v.get("pe_n") or 0) < 6:
        conf = "中"   # 自分の過去の記録が少ない(日本株は4回ほど)時は、確信度を上げすぎない
    # 値位置(テクニカル): 割安かどうかとは別の軸
    t = 0
    tn = []
    if ind.get("d200") is not None:
        t += 1 if ind["d200"] > 0 else -1
        tn.append(f"200日線の{'上' if ind['d200'] > 0 else '下'}({ind['d200']:+.1f}%)")
    if ind.get("s200_up") is not None:
        t += 1 if ind["s200_up"] else -1
        tn.append(f"200日線は{'上向き' if ind['s200_up'] else '下向き'}")
    if ind.get("rsi") is not None:
        tn.append(f"RSI {ind['rsi']:.0f}")
    trend = "上昇トレンド" if t >= 2 else "下落トレンド" if t <= -2 else "方向感なし"
    stretch = None
    if ind.get("rsi") is not None:
        stretch = "売られ過ぎ" if ind["rsi"] < 30 else "買われ過ぎ" if ind["rsi"] > 70 else None
    tech = {"trend": trend, "stretch": stretch, "notes": tn}
    # 総合の読み方
    if label is None:
        summary = "業績のデータが足りないため、割安・割高を判断できません。値位置だけを参考にしてください。"
    else:
        cheap, rich = score >= 0.35, score <= -0.35
        if cheap and trend == "下落トレンド":
            summary = f"業績から見ると{label}ですが、株価は下落トレンドの中にあります。安いのには理由がある(業績の悪化の織り込み)こともあり、割安のまま下がり続ける「バリュートラップ」に注意が要ります。200日線を取り戻すなど、下げ止まりを確かめてからが定石です。"
        elif cheap:
            summary = f"業績から見ると{label}で、株価も{trend if trend != '方向感なし' else '下げ止まりつつある'}状態です。割安さと値動きが同じ向きを指しています。"
        elif rich and trend == "上昇トレンド":
            summary = f"業績から見ると{label}ですが、上昇トレンドが強く、成長への期待が割高さを支えています。期待が崩れた時の下げは大きくなりやすいため、損切りの位置を決めて臨む局面です。"
        elif rich:
            summary = f"業績から見ると{label}で、株価の勢いも{'弱まっています' if trend == '下落トレンド' else '強くありません'}。割高さが修正される(株価が下がる・利益が追いつく)のを待つ局面です。"
        else:
            summary = f"業績から見ると妥当な水準で、株価は{trend}です。割安さ・割高さよりも、業績の伸びとトレンドの続き方が鍵になります。"
        if stretch:
            summary += f" 短期ではRSIが{ind['rsi']:.0f}と{stretch}の水準です。"
    # プロの見方
    lv = []
    if ind.get("sma50"):
        lv.append(f"50日線 {ind['sma50']:,.2f}")
    if ind.get("sma200"):
        lv.append(f"200日線 {ind['sma200']:,.2f}")
    lv.append(f"52週安値 {ind['lo52']:,.2f}・高値 {ind['hi52']:,.2f}")
    trader = (f"{trend}。" + ("押し目は50日線・200日線での下げ止まりを確かめて小さく入り、終値で200日線を割ったら撤退が基本です。" if trend == "上昇トレンド" else
                              "戻りは200日線が上値の壁になりやすく、逆張りの買いは下げ止まり(安値を更新しなくなる・出来高を伴う陽線)を待ちます。" if trend == "下落トレンド" else
                              "方向が出るまでは様子見か小さく。52週の高値・安値のどちらを先に抜けるかで流れを判断します。")
              + (f" 1日の平均の値幅は約{ind['atr']:.1f}%で、損切りはその2倍(約{ind['atr'] * 2:.1f}%)が目安です。" if ind.get("atr") else "")
              + " 目安の価格: " + "、".join(lv) + "。")
    investor = ("数か月〜数年で見ると、" + ("割安さが業績の悪化で正当化されていないか(EPS・売上の伸び)を確かめた上で、分けて買う候補になります。" if label in ("割安", "やや割安") else
                                      "成長が期待どおり続けば割高さは利益の伸びで解消しますが、期待の高い分だけ、決算の小さな失望でも大きく下がります。持ち高は控えめにします。" if label in ("割高", "やや割高") else
                                      "値段は業績に見合っており、今後の利益の伸びがリターンを決めます。"))
    changes = []
    if v["pe"] and v["pe_med"]:
        changes.append(f"株価が過去の中央値のPER({f1(v['pe_med'])}倍)に相当する水準まで動けば、自分の過去との比較は中立になります")
    if v["eps_yoy"] is not None:
        changes.append(f"EPSの伸び(前年比 {v['eps_yoy']:+.0f}%)が鈍ると、成長を割り引いた割安さは失われます")
    if ind.get("sma200"):
        changes.append(f"終値が200日線({ind['sma200']:,.2f})を{'割り込む' if (ind.get('d200') or 0) > 0 else '取り戻す'}と、トレンドの判断が変わります")
    if short is not None:
        parts.append({"key": "short", "name": "空売りの比率(参考・点数に入れない)", "score": None, "w": 0,
                      "text": f"直近数日の出来高のうち空売りは{short}%。" + ("50%を超えると下げを見込む売りが多い状態で、好材料が出ると買い戻しで急に上がることもあります。" if short > 50 else "目立った偏りはありません。")})
    return {"label": label, "score": None if score is None else round(score, 2), "conf": conf, "tech": tech, "summary": summary,
            "parts": parts, "trader": trader, "investor": investor, "changes": changes}


def _r(x, d=2):
    return None if x is None else round(x, d)


def build(universe=UNIVERSE, chart=fetch_chart, ts=fetch_ts, sleep=0.3, now=None):
    now = now or datetime.now(JST)
    bench = {}
    for m, s in BENCH.items():
        try:
            bench[m] = chart(s, "2y")[1]
        except Exception as e:
            print(f"  [WARN] 指数 {s} を取れない: {e}")
    try:
        short, ndays = fetch_short_volume(now=now) if chart is fetch_chart else ({}, 0)
        print(f"  空売りの出来高: {ndays}日分・{len(short)}銘柄")
    except Exception as e:
        short = {}
        print(f"  [WARN] 空売りの出来高を取れない: {e}")
    got = {}
    for sym, ja, sector, mkt in universe:
        try:
            meta, rows = chart(sym, "2y")
            if len(rows) < 60:
                raise ValueError("日足が少ない")
            t = ts(sym)
            got[sym] = (ja, sector, mkt, meta, rows, indicators(rows, bench.get(mkt)), valuation(t))
        except Exception as e:
            print(f"  [WARN] {sym} を取れない: {type(e).__name__}: {e}")
        if sleep:
            time.sleep(sleep)
    # 業種の中央値(同じ市場・業種。3社未満なら市場をまたいで同じ業種名)
    def sec_med(sector, mkt):
        out = {}
        for k in ("pe", "ev_ebitda", "pb", "ps"):
            xs = [g[6][k] for g in got.values() if g[1] == sector and g[2] == mkt and g[6][k] and g[6][k] > 0]
            if len(xs) < 3:
                xs = [g[6][k] for g in got.values() if g[1] == sector and g[6][k] and g[6][k] > 0]
            out[k] = median(xs) if len(xs) >= 3 else None
        return out
    stocks, index = {}, []
    for sym, (ja, sector, mkt, meta, rows, ind, val) in got.items():
        sec = sec_med(sector, mkt)
        sv = short.get(sym.replace("-", ".")) if mkt == "us" else None
        jd = judge(val, ind, sec, sector, sv)
        doc = {
            "sym": sym, "name": ja, "en": meta.get("longName") or meta.get("shortName") or sym, "sector": sector, "mkt": mkt,
            "cur": meta.get("currency"), "exch": meta.get("fullExchangeName") or meta.get("exchangeName"), "updated": now.strftime("%Y-%m-%dT%H:%M+09:00"),
            "px": [[r[0], _r(r[1]), _r(r[2]), _r(r[3]), _r(r[4]), r[5]] for r in rows[-260:]],
            "ind": {k: (_r(v) if isinstance(v, float) else v) for k, v in ind.items()},
            "val": {k: (_r(v, 3) if isinstance(v, float) else v) for k, v in val.items()},
            "sec": {k: _r(v) for k, v in sec.items()}, "short_ratio": sv, "judge": jd,
        }
        stocks[sym] = doc
        index.append({"sym": sym, "name": ja, "en": doc["en"], "sector": sector, "mkt": mkt, "label": jd["label"], "score": jd["score"],
                      "last": doc["ind"]["last"], "chg1": doc["ind"]["chg1"]})
    return stocks, sorted(index, key=lambda x: (x["mkt"], x["sym"]))


def write(out_dir, stocks, index, now=None):
    now = now or datetime.now(JST)
    os.makedirs(os.path.join(out_dir, "s"), exist_ok=True)
    for sym, d in stocks.items():
        with open(os.path.join(out_dir, "s", sym + ".json"), "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M+09:00"), "n": len(index), "stocks": index}, f, ensure_ascii=False, separators=(",", ":"))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "stock-out"
    t0 = time.time()
    stocks, index = build()
    write(out, stocks, index)
    lab = {}
    for x in index:
        lab[x["label"]] = lab.get(x["label"], 0) + 1
    print(f"✅ 銘柄の判断: {len(stocks)}/{len(UNIVERSE)}銘柄 {lab}({time.time() - t0:.0f}秒)")
    if len(stocks) < len(UNIVERSE) * 0.6:
        raise SystemExit("取れた銘柄が少なすぎるため、置き換えない")


if __name__ == "__main__":
    main()

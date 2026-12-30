"""重要なニュースを逃さないための選別(2026-12-11 Shio「影響の大きい経済ニュースやトピックを逃さないように」)

12/10 の米国株の急落は、エヌビディアが出資するNscaleがAIデータセンターの建設を止めたことがきっかけだったが、
分析に渡した記事は「新しい順に14本」で、生活相談のコラムや重複が枠を埋め、この記事が入っていなかった。そこで:

1. 値動きから探す: 大きく動いた銘柄・業種・金利などごとに、その日のニュースを個別に検索する(hunt_queries / fetch_hunt)
2. 雑音を外す: 生活相談・人生相談のコラム、セール情報などは使わない(is_noise)
3. 重要度で並べる: 値動きの大きい銘柄の名前・市場を動かす言葉・複数の媒体が報じたか、で点を付ける(score / rank)
4. 同じ出来事をまとめる: 似た見出しは1つの出来事にまとめ、何社が報じたかを数える(cluster)
5. 必ず検討させる: 点の高い出来事を「重要な出来事」として先頭に出し、分析で触れていなければ改訂させる(key_events / missed)

2026-12-12 Shio「個々の銘柄より、相場全体・半導体ETFのような大きい枠のほうが大事」: 枠の大きさ(LEVEL)を
市場全体 > 業種・ETF > 金利・原油など > 個別銘柄 とし、探す順・点・重要な出来事の選び方をすべてこの順にする
"""
import math
import time
import re
import urllib.parse
from datetime import datetime, timedelta, timezone

# ---------- 雑音 ----------
# 生活相談・人生相談のコラム(MarketWatch の「I'm 55, inherited ...」「My brother stole ...」など)、セール情報、スポーツ等
_NOISE = re.compile(
    r"\bI['’]m \d{2}\b|\bwe['’]re (?:in our )?\d{2}s?\b|\bmy (?:wife|husband|brother|sister|mother|mom|father|dad|son|daughter|"
    r"kids?|boyfriend|girlfriend|partner|ex|parents?|stepmother|stepfather|in-laws?|fianc[eé]e?|family|friend|neighbor|boss)\b|"
    r"\bshould (?:I|we) \b|\bdon['’]t let this happen\b|\bmoneyist\b|\bdear (?:quentin|abby)\b|\bhoroscope|\brecipe|"
    r"\bbest (?:credit cards?|savings accounts?|cd rates|mortgage rates)\b|\bdeals?\b|\bprime day\b|\bcoupon|\bgift guide|"
    r"\bon sale\b|\bnfl\b|\bnba\b|\bmlb\b|\bsuper bowl\b|\bwordle\b|\bcrossword\b|"
    r"日経会社情報DIGITAL|の市場価格は|の株価・株主優待|"   # 銘柄の案内のページ(2026-12-29 ETFの価格のページが重要な出来事に入った)
    r"人生相談|お悩み|レシピ|占い|プレゼント|セール|\[\d{3}[0-9A-Z]\][：:]|のお知らせ$",
    re.IGNORECASE,
)


def is_noise(a):
    return bool(_NOISE.search(f"{a.get('title', '')} {a.get('description', '')[:160]}"))


# ---------- 市場を動かす言葉 ----------
# 強い(出来事そのもの): 政策・指標・企業の決定・事故・規制など
_STRONG = re.compile(
    r"rate hike|rate cut|hikes? rates|cuts? rates|fomc|\bfed\b|powell|warsh|inflation|\bcpi\b|\bpce\b|payrolls?|jobs report|jobless|"
    r"tariffs?|sanctions?|export (?:ban|control|curbs?|restrictions?)|\bban(?:s|ned)?\b|war\b|invasion|missile|ceasefire|"
    r"default|bankrupt|chapter 11|downgrade|upgrade|guidance|forecast|outlook|earnings|results|profit warning|"
    r"halt(?:s|ed)?|pause[sd]?|suspend(?:s|ed)?|delay(?:s|ed)?|cancel(?:s|led|ed)?|scrap(?:s|ped)?|"
    r"probe|investigation|antitrust|lawsuit|sues?|recall|layoffs?|job cuts|"
    r"data cent(?:er|re)s?|financing|capex|spending|funding|debt|bond sale|"
    r"opec|merger|acquire[sd]?|acquisition|takeover|buyback|stake|ipo\b|"
    r"shutdown|election|resign(?:s|ed)?|ceo\b|"
    r"利上げ|利下げ|日銀|植田|FRB|物価|消費者物価|雇用統計|関税|制裁|輸出規制|決算|業績|下方修正|上方修正|"
    r"停止|中止|延期|凍結|規制|買収|合併|提携|破綻|格下げ|格上げ|増資|自社株買い|辞任|選挙|解散",
    re.IGNORECASE,
)
# 弱い(市場の話であること)
_MARKET = re.compile(
    r"stocks?|shares|market|wall street|nasdaq|s&p|dow\b|yields?|treasur|dollar|\byen\b|oil|crude|gold|bitcoin|"
    r"investors?|traders?|selloff|sell-off|rally|plunge|tumble|slump|surge|soar|"
    r"株|日経平均|TOPIX|相場|円相場|円安|円高|利回り|国債|原油|金価格|急落|急騰|続落|反落|続伸|反発",
    re.IGNORECASE,
)
_TIER1 = ("reuters", "bloomberg", "wall street journal", "wsj", "financial times", "ft", "日本経済新聞", "nikkei", "cnbc",
          "associated press", "ap news", "barron")

_SUFFIX = re.compile(r",?\s+(?:inc\.?|incorporated|corporation|corp\.?|co\.?|company|ltd\.?|limited|plc|holdings?|group|"
                     r"technology|technologies|systems|n\.?v\.?|s\.?a\.?|ag|se|class [a-c]|\(the\))$", re.IGNORECASE)
_GENERIC_FIRST = {"united", "american", "general", "first", "bank", "the", "applied", "international", "national", "global",
                  "advanced", "royal", "new", "us", "u.s."}


def short_names(name):
    """会社名から検索・照合に使う呼び名(「NVIDIA Corporation」→ ["NVIDIA"]、「Applied Materials, Inc.」→ ["Applied Materials"])"""
    n = (name or "").strip()
    if not n:
        return []
    if re.search(r"[ぁ-んァ-ヶ一-龠]", n):   # 日本語の社名
        out = [n]
        base = re.sub(r"(グループ|ホールディングス|HD|製作所|自動車)$", "", n)
        if base != n and len(base) >= 2:
            out.append(base)
        return out
    prev = None
    while prev != n:
        prev, n = n, _SUFFIX.sub("", n).strip(" ,")
    out = [n] if n else []
    first = n.split()[0] if n.split() else ""
    if " " in n and len(first) >= 4 and first.lower().strip(".,") not in _GENERIC_FIRST:
        out.append(first)
    return out


# 米国の主力株の英語名(寄与度の表は日本語名のため)
EN_NAMES = {"NVDA": "Nvidia", "MSFT": "Microsoft", "AAPL": "Apple", "AMZN": "Amazon", "GOOGL": "Alphabet",
            "META": "Meta Platforms", "AVGO": "Broadcom", "TSLA": "Tesla", "BRK-B": "Berkshire Hathaway", "JPM": "JPMorgan"}

# 業種ETFの検索語
SECTOR_QUERY = {
    "SMH": "semiconductor OR chip stocks", "XLK": "tech stocks", "XLC": "communication services OR media stocks",
    "XLY": "consumer discretionary OR retail stocks", "XLF": "bank OR financial stocks", "XLI": "industrial stocks",
    "XLE": "energy stocks OR oil", "XLB": "materials OR mining stocks", "XLV": "healthcare OR pharma stocks",
    "XLP": "consumer staples stocks", "XLU": "utilities stocks", "XLRE": "real estate OR REIT stocks",
}
# 業種ETFの記事を見分ける呼び名(記事が業種全体を報じているか)
SECTOR_NAMES = {
    "SMH": ["semiconductor", "semiconductors", "chip stocks", "chipmakers", "chipmaker", "chip sector", "半導体"],
    "XLK": ["tech stocks", "technology stocks", "tech sector", "ハイテク株"], "XLC": ["communication services", "media stocks"],
    "XLY": ["consumer discretionary", "retail stocks", "retailers"], "XLF": ["bank stocks", "financial stocks", "banks", "銀行株"],
    "XLI": ["industrial stocks", "industrials"], "XLE": ["energy stocks", "oil stocks", "energy sector", "エネルギー株"],
    "XLB": ["materials stocks", "mining stocks", "miners"], "XLV": ["healthcare stocks", "pharma stocks", "drugmakers"],
    "XLP": ["consumer staples"], "XLU": ["utilities", "utility stocks"], "XLRE": ["real estate stocks", "REITs"],
}
# 市場全体(指数)
INDEX = {
    "SPY": ("米国株全体(S&P 500)", ["S&P 500", "S&P", "Nasdaq", "Dow", "Wall Street", "U.S. stocks", "US stocks", "米国株", "米株"],
            '("S&P 500" OR Nasdaq OR "Wall Street") stocks', "en"),
    "^N225": ("日本株全体(日経平均)", ["日経平均", "TOPIX", "東証", "日本株", "Nikkei", "Japanese stocks"], "日経平均 東証 株価", "ja"),
}
MACRO_NAMES = {"^TNX": ["Treasury yields", "bond yields", "10-year yield", "長期金利", "米国債利回り"],
               "CL=F": ["oil prices", "crude", "Brent", "WTI", "原油"], "DX-Y.NYB": ["dollar index", "ドル指数"],
               "JPY=X": ["yen", "円相場", "円安", "円高"], "GC=F": ["gold prices", "金価格"], "BTC-USD": ["bitcoin", "ビットコイン"],
               "^VIX": ["VIX", "volatility", "恐怖指数"]}
# 枠の大きさ。大きい枠ほど先に探し、点を高くする
LEVEL = {"index": 3, "swing": 3, "us_sector": 2, "jp_sector": 2, "macro": 2, "wide": 1, "us_stock": 0, "jp_stock": 0}
LEVEL_NAME = {3: "市場全体", 2: "業種・市場", 0: "個別銘柄"}
MACRO_QUERY = {
    "^TNX": ("Treasury yields", "en"), "CL=F": ("oil prices", "en"), "DX-Y.NYB": ("dollar index", "en"),
    "JPY=X": ("円相場", "ja"), "GC=F": ("gold prices", "en"), "BTC-USD": ("bitcoin", "en"), "^VIX": ("VIX volatility", "en"),
}
STOCK_MOVE = 3.0     # 個別株: これ以上動いたら理由を探す(%)
SECTOR_Z = 1.0       # 業種: 1日の動きが普段の1σ(z1)以上、または
SECTOR_ABS = 2.0     #   1日に±2%以上、または
SECTOR_REL = 1.5     #   市場との差が±1.5%以上(12/11 半導体ETF +3.27%・市場との差 +3.02 は z1 0.81 で対象から漏れた)
MACRO_Z = 1.5        # 金利・原油など: 普段の1.5σ以上
MAX_QUERIES = 17
PER_QUERY = 4


def _gnews(q, lang):
    if lang == "ja":
        return "https://news.google.com/rss/search?q=" + urllib.parse.quote(q + " when:1d") + "&hl=ja&gl=JP&ceid=JP:ja"
    return "https://news.google.com/rss/search?q=" + urllib.parse.quote(q + " when:1d") + "&hl=en-US&gl=US&ceid=US:en"


# 種類ごとの上限。並び順 = 探す順(大きい枠から)
QUOTA = {"index": 2, "swing": 3, "us_sector": 3, "jp_sector": 2, "macro": 2, "us_stock": 3, "jp_stock": 2}
# 2026-12-16 Shio「昼過ぎから半導体関連が大幅に上がっている理由」: 日経平均は −2.4% から +0.25% へ切り返したが、終値どうしの比較では
# 小さな動きに見え、昼の材料(新華社の米中の半導体協力・エヌビディアのオラクルへの融資の報道)を探していなかった。
# 取引時間中の大きな切り返し・失速(swing)は、それ自体を探す対象にする
SWING = {   # 記号: (名前, 照合の名前, 安値から戻した時の検索, 高値から失速した時の検索, 言語, しきい値%)
    "^N225": ("日経平均", ["日経平均", "東証", "Nikkei", "日本株"],
              "日経平均 (切り返し OR 下げ幅を縮小 OR 上げに転じ OR 後場 OR 一段高 OR プラス圏)",
              "日経平均 (上げ幅を縮小 OR 下げに転じ OR 失速 OR 後場 OR マイナス圏)", "ja", 1.5),
    "^GSPC": ("S&P 500", ["S&P 500", "Wall Street", "Nasdaq", "Dow", "U.S. stocks"],
              '("S&P 500" OR Nasdaq OR "Wall Street") ("pare losses" OR "erase losses" OR rebound OR reverse OR comeback)',
              '("S&P 500" OR Nasdaq OR "Wall Street") ("pare gains" OR "erase gains" OR reverse OR fade OR "turn lower")', "en", 1.5),
    "^SOX": ("半導体(SOX)", ["chip stocks", "chipmakers", "semiconductor", "半導体"],
             '(chip OR chipmakers OR semiconductor) stocks (rebound OR reverse OR "pare losses" OR "erase losses" OR jump)',
             '(chip OR chipmakers OR semiconductor) stocks (reverse OR fade OR "pare gains" OR "turn lower" OR slide)', "en", 2.5),
}


# 取引時間(UTC)。日本 9:00〜15:30 JST、米国 9:30〜16:00 ET(夏時間・冬時間の両方を含む幅)
SWING_HOURS = {"^N225": ("00:00", "06:30", 0), "^GSPC": ("13:30", "21:00", 0), "^SOX": ("13:30", "21:00", 0)}
# 取引時間中に出た記事のうち、これらの言葉を含むものは、その日中の動きの候補として結び付ける(2026-12-17: 新華社の
# 「トランプ氏、半導体の対中輸出拡大に意欲」が日本の昼に出ていたのに、日経平均の切り返しに結び付かず44番目に並んだ)
SWING_THEMES = ["半導体", "ハイテク", "AI", "人工知能", "データセンター", "輸出", "関税", "制裁", "米中", "首脳", "新華社", "日銀", "円相場",
                "利上げ", "利下げ", "chip", "semiconductor", "Nvidia", "エヌビディア", "export", "tariff", "Xi", "Fed", "Federal Reserve",
                "Treasury", "oil", "原油"]


def swing_window(sym, date):
    h = SWING_HOURS.get(sym)
    if not h or not date:
        return None
    return f"{date}T{h[0]}:00Z", f"{date}T{h[1]}:00Z"


def in_swing(a, tg):
    """記事が、切り返し・失速の取引時間中に出て、相場を動かしうる言葉を含むか"""
    w = tg.get("window")
    p = str(a.get("publishedAt") or "")
    if not w or not p or not (w[0] <= p <= w[1]):
        return False
    t = _text(a)
    return any(re.search(re.escape(x) if re.search(r"[ぁ-んァ-ヶ一-龠]", x) else r"\b" + re.escape(x) + r"\b", t, re.IGNORECASE)
               for x in SWING_THEMES)


def swing_of(sym, o):
    """1日の足 o={"date","prev","high","low","close"} から、取引時間中の大きな切り返し・失速を返す(無ければ None)"""
    spec = SWING.get(sym)
    if not spec or not o or not o.get("prev"):
        return None
    name, _, _, _, _, th = spec
    pv = o["prev"]
    up = (o["close"] - o["low"]) / pv * 100     # 安値から戻した幅
    dn = (o["high"] - o["close"]) / pv * 100    # 高値から失速した幅
    c1 = (o["close"] / pv - 1) * 100
    if max(up, dn) < th:
        return None
    rebound = up >= dn
    ext = (o["low"] if rebound else o["high"]) / pv * 100 - 100
    return {"sym": sym, "name": name, "date": o.get("date"), "dir": "切り返し" if rebound else "失速", "c1": round(c1, 2),
            "ext": round(ext, 2), "size": round(max(up, dn), 2)}


def swing_text(sw):
    if sw["dir"] == "切り返し":
        low = f"一時{sw['ext']:+.2f}%まで下げた後" if sw["ext"] < 0 else f"上げ幅が一時{sw['ext']:+.2f}%まで縮んだ後"
        return f"{sw['name']}は{sw['date']}に{low}、{sw['c1']:+.2f}%で引けた(安値から{sw['size']:+.2f}ポイント戻した)"
    high = f"一時{sw['ext']:+.2f}%まで上げた後" if sw["ext"] > 0 else f"下げ幅が一時{sw['ext']:+.2f}%まで縮んだ後"
    return f"{sw['name']}は{sw['date']}に{high}、{sw['c1']:+.2f}%で引けた(高値から{sw['size']:.2f}ポイント失速した)"


def movers_of(movers=None, contrib=None, feat=None, quota=None, swings=None):
    """理由を探す対象。[{key, kind, label, names, size, lang, query}]。種類ごとの上限(quota)の中で、市場への影響の大きい順。
    個別株の大きさ = 値動き × 時価総額の大きさ(√)と、指数への寄与。小型株の急落より、超大型株の数%の方を先に調べる"""
    feat, quota = feat or {}, quota or QUOTA
    cand = {}

    def add(key, kind, label, names, size, lang, query):
        if not query:
            return
        old = cand.get(key)
        if old:
            old["size"] = max(old["size"], round(size, 2))
            old["names"] = list(dict.fromkeys(old["names"] + [n for n in names if n]))
            return
        cand[key] = {"key": key, "kind": kind, "label": label, "names": list(dict.fromkeys(n for n in names if n)),
                     "size": round(size, 2), "lang": lang, "query": query}

    en = {m["sym"]: m.get("name") for m in movers or []}
    caps = {m["sym"]: m.get("cap_b") for m in movers or []}
    for it in ((contrib or {}).get("us") or {}).get("d1", {}).get("items") or []:
        r, c = it.get("ret"), abs(it.get("contrib") or 0)
        if isinstance(r, (int, float)) and (abs(r) >= STOCK_MOVE or c >= 0.15):
            nm = EN_NAMES.get(it["sym"]) or (short_names(en.get(it["sym"]) or "") or [None])[0]
            if nm:
                add(it["sym"], "us_stock", f"{it.get('name', it['sym'])} {r:+.2f}%", short_names(nm) + [it.get("name"), it["sym"]],
                    abs(r) + 40 * c, "en", f'"{nm}" (stock OR shares)')
    for m in movers or []:
        c = m.get("chg")
        if isinstance(c, (int, float)) and abs(c) >= STOCK_MOVE:
            nm = EN_NAMES.get(m["sym"]) or (short_names(m.get("name")) or [None])[0]
            if nm:
                add(m["sym"], "us_stock", f"{m.get('name', m['sym'])} {c:+.2f}%", short_names(nm) + [m["sym"]],
                    abs(c) * math.sqrt(max(caps.get(m["sym"]) or 1, 1) / 100), "en", f'"{nm}" (stock OR shares)')
    for it in ((contrib or {}).get("jp") or {}).get("d1", {}).get("items") or []:
        r, c = it.get("ret"), abs(it.get("contrib") or 0)
        if isinstance(r, (int, float)) and (abs(r) >= STOCK_MOVE or c >= 0.15):
            nm = it.get("name") or ""
            add(it["sym"], "jp_stock", f"{nm} {r:+.2f}%", short_names(nm), abs(r) + 40 * c, "ja", f"{nm} 株価")
    for k, (label, names, q, lang) in INDEX.items():   # 市場全体は動きの大小にかかわらず必ず探す
        f = feat.get(k) or {}
        c = f.get("c1")
        if isinstance(c, (int, float)) or not feat:
            add(k, "index", f"{label} {c:+.2f}%" if isinstance(c, (int, float)) else label, names,
                abs(c or 0) * 10 + 100, lang, q)
            if isinstance(c, (int, float)):
                cand[k]["move"] = round(c, 2)   # 記事の向きと引けの動きを照らす(contra)
    for sw in swings or []:   # 取引時間中の大きな切り返し・失速
        spec = SWING.get(sw.get("sym"))
        if spec:
            add("swing:" + sw["sym"], "swing", f"{sw['name']} 日中に{sw['dir']}({sw['ext']:+.1f}%→{sw['c1']:+.1f}%)", spec[1],
                sw["size"] * 10 + 50, spec[4], spec[2] if sw["dir"] == "切り返し" else spec[3])
            t = cand.get("swing:" + sw["sym"])
            if t:
                t["window"] = swing_window(sw["sym"], sw.get("date"))
    idx = {"us": (feat.get("SPY") or {}).get("c1"), "jp": (feat.get("^N225") or {}).get("c1")}
    for k, f in feat.items():
        z, c = f.get("z1"), f.get("c1")
        if not isinstance(c, (int, float)):
            continue
        jp = bool(re.match(r"16(1[7-9]|2\d|3[0-3])\.T$", k))
        if k not in SECTOR_QUERY and not jp:
            continue
        rel = c - (idx["jp" if jp else "us"] or 0)
        if not ((isinstance(z, (int, float)) and abs(z) >= SECTOR_Z) or abs(c) >= SECTOR_ABS or abs(rel) >= SECTOR_REL):
            continue
        size = max(abs(z or 0), abs(rel)) * abs(c)
        if jp:
            add(k, "jp_sector", f"{f.get('name', k)}(日本) {c:+.2f}%", [f.get("name")], size, "ja", f"{f.get('name')} 株")
        else:
            add(k, "us_sector", f"{f.get('name', k)}(米国) {c:+.2f}%", SECTOR_NAMES.get(k, []), size, "en", SECTOR_QUERY[k])
    for k, (q, lang) in MACRO_QUERY.items():
        f = feat.get(k) or {}
        z = f.get("z1")
        if isinstance(z, (int, float)) and abs(z) >= MACRO_Z:
            add(k, "macro", f"{f.get('name', k)} {f.get('c1', 0):+.2f}{f.get('unit') or ''}", MACRO_NAMES.get(k, []), abs(z), lang, q)
    out = []
    for kind, n in quota.items():
        out += sorted((t for t in cand.values() if t["kind"] == kind), key=lambda x: -x["size"])[:n]
    return out


# 幅広い話題(値動きに関係なく毎回探す)。その日の相場を動かした出来事を、決まった媒体のRSSの外からも拾う
WIDE = [
    ("金利・FRB", '("Federal Reserve" OR Fed OR "Treasury yields" OR inflation) (stocks OR markets)', "en"),
    ("決算・企業", '(earnings OR guidance OR outlook) shares (jump OR slide OR surge OR plunge OR fall OR rise OR tumble OR soar)', "en"),
    ("AI・半導体", '(AI OR chip OR semiconductor OR "data center") (stocks OR shares OR investment)', "en"),
    ("政策・地政学", '(tariff OR sanctions OR "export controls" OR war OR shutdown OR election) (markets OR stocks)', "en"),
    ("原油・為替", '(oil OR OPEC OR dollar OR yen) (prices OR markets)', "en"),
    ("米中・半導体の政策", '(China OR Beijing OR Xi OR Trump) (chips OR semiconductor OR Nvidia) (export OR deal OR talks OR curbs OR cooperate)', "en"),
    ("日本の政策・海外", "(米中 OR 首脳 OR 輸出規制 OR 関税 OR 制裁 OR 新華社) (半導体 OR 株価 OR 日経平均)", "ja"),
    ("日本の相場", "(日銀 OR 円相場 OR 業績 OR 株価) (急落 OR 急騰 OR 急伸 OR 下方修正 OR 上方修正 OR 利上げ OR 停止)", "ja"),
]


def wide_targets():
    return [{"key": f"wide{i}", "kind": "wide", "label": label, "names": [], "size": 0, "lang": lang, "query": q}
            for i, (label, q, lang) in enumerate(WIDE)]


def hunt_queries(targets, limit=MAX_QUERIES):
    """検索のURL。[(target, url)]"""
    return [(t, _gnews(t["query"], t["lang"])) for t in targets[:limit]]


RETRY_WAITS = (5, 15)   # 429(短い間に検索しすぎ)の時に待つ秒数。2026-12-16 朝の分析で検索11本中5本が429で取れなかった


def is_rate_limited(e):
    return getattr(e, "code", None) == 429 or "429" in str(e)


def with_retry(fn, sleep=time.sleep, waits=RETRY_WAITS):
    """fn() を呼ぶ。429 の時だけ waits の秒数ずつ待ってやり直す(それ以外の失敗はそのまま投げる)"""
    for w in list(waits) + [None]:
        try:
            return fn()
        except Exception as e:
            if w is None or not is_rate_limited(e):
                raise
            print(f"    [待つ] 検索の回数の上限(429)。{w}秒待ってやり直す")
            sleep(w)


def fetch_hunt(targets, get_items, trusted, hours=30, now=None, per=PER_QUERY, limit=MAX_QUERIES, sleep=time.sleep):
    """大きく動いた対象ごとにニュースを探す。get_items(url, source) → 記事のリスト。信頼できる媒体だけ、新しい順にper本まで。
    1つの検索が失敗しても続ける。戻り値: 記事のリスト(各記事に hunt=対象のラベル を付ける)"""
    now = now or datetime.now(timezone.utc)
    cutoff = (now.astimezone(timezone.utc) - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = []
    for t, url in hunt_queries(targets, limit):
        try:
            items = [a for a in with_retry(lambda: get_items(url, t["label"]), sleep=sleep) if a.get("publishedAt", "") >= cutoff and trusted(a) and not is_noise(a)]
            items.sort(key=lambda x: x.get("publishedAt", ""), reverse=True)
            got = items[:per]
            print(f"    [動いた理由: {t['label']}] {len(items)}件 → {len(got)}件")
            for a in got:
                a = dict(a)
                a["topic" if t.get("kind") == "wide" else "hunt"] = t["label"]
                a["source"] = a.get("publisher") or a.get("source")
                out.append(a)
        except Exception as e:
            print(f"    [WARN] 動いた理由を探せない({t['label']}): {type(e).__name__}: {e}")
    return out


# ---------- 重要度 ----------
def _text(a):
    return f"{a.get('title', '')} {a.get('description', '')}"


def entity_hits(a, targets):
    """記事が触れている、動いた対象(ラベルのリスト)"""
    t = _text(a)
    hits = []
    for tg in targets or []:
        if tg.get("kind") == "swing" and in_swing(a, tg):
            hits.append(tg["label"])
            continue
        if (tg.get("kind") == "index" or tg.get("key") in ("swing:^N225", "swing:^GSPC")) and not is_market_wide(a):
            continue   # 指数は、見出しが市場全体の値動きを報じている時だけ
        for n in tg.get("names") or []:
            if not n or len(n) < 2:
                continue
            pat = re.escape(n) if re.search(r"[ぁ-んァ-ヶ一-龠]", n) else r"\b" + re.escape(n) + r"\b"
            if re.search(pat, t, re.IGNORECASE):
                hits.append(tg["label"])
                break
    return hits


def tag_of(a):
    """記事の枠のタグ(市場全体 / 業種・市場 / 動いた銘柄)"""
    lv, h = a.get("level"), a.get("hits") or []
    if lv == 3:
        return "市場全体" + (": " + "・".join(h[:2]) if h else "")
    if lv == 2 and h:
        return "業種・市場: " + "・".join(h[:2])
    if h:
        return "動いた銘柄: " + "・".join(h[:2])
    return None


def level_of(hits, targets):
    """触れている対象のうち、いちばん大きい枠(LEVEL)"""
    kind = {tg["label"]: tg.get("kind") for tg in targets or []}
    return max([LEVEL.get(kind.get(h), 0) for h in hits] or [0])


def score(a, targets=None, coverage=1):
    if is_noise(a):
        return -10.0
    t = _text(a)
    s = 0.0
    s += min(len(_STRONG.findall(t)), 3) * 1.5
    s += min(len(_MARKET.findall(t)), 3) * 0.7
    hits = entity_hits(a, targets)
    if hits:
        # 大きい枠(市場全体・業種)に触れる記事ほど高く。個別銘柄は値動きの大きさで少し足すだけ(2026-12-12)
        lv = level_of(hits, targets)
        size = {tg["label"]: tg["size"] for tg in targets or []}
        s += 2 + lv * 1.2
        if lv == 0:
            s += min(max(size.get(h, 0) for h in hits), 10) * 0.15
    if is_market_wide(a) or a.get("topic") == "市場の総括":
        s += 2.0   # 市場全体の動きを報じた記事
    if a.get("hunt"):
        s += 1.5
    s += (min(coverage, 5) - 1) * 1.5
    src = str(a.get("source") or "").lower()
    if any(x in src for x in _TIER1):
        s += 0.8
    if not _MARKET.search(t) and not _STRONG.search(t):
        s -= 3
    if is_soft(a):
        s -= 2
    return round(s, 2)


# 市場の総括の検索には、個別企業の記事(上場廃止の通知、1社の急落)も混ざる。見出しが市場全体を指すものだけ使う(2026-12-12)
_WRAP_US = re.compile(r"\b(?:Dow|S&P|Nasdaq|Russell 2000|Stock Market Today|Wall St(?:reet)?|U\.?S\.? stocks|Stocks|stocks|equities)\b")
_WRAP_US_NOT = re.compile(r"['’]s (?:stock|shares)\b|delisting|\bIPO\b", re.IGNORECASE)
_WRAP_JP = re.compile(r"日経平均|TOPIX|東証|株式市況|日本株")


_WIDE_MKT = re.compile(r"\b(?:S&P 500|S&P|Nasdaq|Dow|Wall Street|Wall St|U\.?S\.? stocks|stock market|global stocks|world stocks|"
                       r"equities|Nikkei)\b|日経平均|TOPIX|東証|株式市場|株式市況|日本株|米国株|米株", re.IGNORECASE)   # 2026-12-21 見出しの大文字(「U.S. Stocks Slide」)も


# 値動きの言葉。指数の名前だけでは市場全体の記事と言えない(2026-12-13「Nasdaq CEO Pushes for Global Effort to Fight Fraud」は取引所の会社の話)
_MOVE = re.compile(r"\b(?:rise[sn]?|rising|rose|fall[sn]?|falling|fell|gain[sed]*|los[est]+|slip[sped]*|slid[es]?|sliding|rall[yiesd]+|"
                   r"jump[sed]*|surg[esd]+|soar[sed]*|tumbl[esd]+|plung[esd]+|sink[s]?|sank|drop[sped]*|climb[sed]*|rebound[sed]*|"
                   r"bounc[esd]+|clos[esd]+|end[s]?|ended|record|high[s]?|low[s]?|sell-?off|selloff|higher|lower|flat|mixed|"
                   r"rout|slump[sed]*|retreat[sed]*|advance[sd]?|halt[sed]*|stock market today|week(?:ly)?)\b|"
                   r"上昇|下落|反発|反落|続伸|続落|急落|急騰|急伸|大幅|終値|大引け|最高値|安値|高値|円高|円安|[0-9０-９]+円(?:高|安)",
                   re.IGNORECASE)
_NOT_MKT = re.compile(r"\bNasdaq(?:'s|’s)? (?:CEO|chief|Inc|exchange|listing|delisting|Private|board)\b|\bDow (?:Inc|Chemical|Jones & Co)\b|"
                      # 2026-12-21 「Wall Street’s China Stock Bets Go Awry After 20% Market Rout」は中国株の話(米国株全体ではない)
                      r"\bWall St(?:reet)?(?:'s|’s) (?:China|Chinese|Japan|Japanese|Europe|European|India|Indian|Asian?|emerging|foreign|overseas|"
                      r"crypto|bitcoin|private|bond|credit|banks?|bankers?|lawyers?)\b",
                      re.IGNORECASE)
# 2026-12-22 「GM Stock Surges, Anthropic Falls After Nasdaq-100 Inclusion」は指数への採用と個別株の話(ニュース欄の1本目になった)
_INCLUSION = re.compile(r"\b(?:Nasdaq(?:[- ]100)?|S&P(?: 500)?|Dow|Nikkei(?: 225)?)(?: index)?[- ](?:inclusion|debut|addition|entry|removal|reshuffle|rebalanc\w+)\b|"
                        r"\bfirst day (?:in|on)(?: the)? (?:Nasdaq|S&P|Dow)\b|^(?:ドイツ|欧州|英国|フランス|中国|香港|韓国|台湾|インド)株|"
                        r"\b(?:join(?:s|ed|ing)?|added to|enter(?:s|ed|ing)?|inclusion in|removed from|dropped from)(?: the)? (?:Nasdaq|S&P|Dow|Nikkei)\b|"
                        r"(?:日経平均|ナスダック100|TOPIX|S&P ?500)[^、。]{0,6}(?:採用|除外|入り|入れ替え)", re.IGNORECASE)


def is_market_wide(a):
    """見出しが市場全体(指数・株式市場)の値動きを指す記事か。指数の名前と値動きの言葉の両方が要る"""
    t = str(a.get("title") or "")
    return bool(_WIDE_MKT.search(t)) and bool(_MOVE.search(t)) and not _NOT_MKT.search(t) and not _INCLUSION.search(t)


_UP = re.compile(r"\b(?:rise[sn]?|rising|rose|rall[yiesd]+|gain(?:s|ed)?|jump[sed]*|surg[esd]+|soar[sed]*|climb[sed]*|rebound[sed]*|higher|"
                 r"record high)\b|上昇|反発|続伸|急騰|急伸|最高値", re.IGNORECASE)
_DOWN = re.compile(r"\b(?:fall[sn]?|falling|fell|slid(?:e[sd]?)?|sliding|slip[sped]*|drop[sped]*|tumbl[esd]+|plung[esd]+|sink[s]?|sank|lower|"
                   r"sell-?offs?|rout|retreat[sed]*|slump[sed]*)\b|下落|反落|続落|急落|安値", re.IGNORECASE)
_MIXED = re.compile(r"\bmixed\b|まちまち|方向感", re.IGNORECASE)
CONTRA_MIN = 0.5   # 引けの動きがこれ(%)以上の時だけ、逆の向きの見出しを外す


def contra(a, targets):
    """市場全体の記事の見出しの向きが、その指数の引けの動きと逆か(取引の途中の記事・別の日の記事)。
    2026-12-19: 「米国株はまちまち…方向感に欠けた」(取引の途中の記事)が、S&P 500 が +1.46% で引けた日の1本目になった"""
    if not is_market_wide(a):
        return False
    t = str(a.get("title") or "")
    up, dn, mx = bool(_UP.search(t)), bool(_DOWN.search(t)), bool(_MIXED.search(t))
    hits = set(entity_hits(a, targets))
    for tg in targets or []:
        mv = tg.get("move")
        if tg.get("kind") != "index" or not isinstance(mv, (int, float)) or tg["label"] not in hits:
            continue
        if mx and not (up or dn):
            return abs(mv) >= 2 * CONTRA_MIN
        if up != dn and abs(mv) >= CONTRA_MIN and (up if mv < 0 else dn):
            return True
    return False


def is_wrap(a, market):
    """市場全体の値動きを総括した記事か。market は us / jp"""
    t = str(a.get("title") or "")
    if market == "jp":
        return bool(_WRAP_JP.search(t))
    return bool(_WRAP_US.search(t)) and not _WRAP_US_NOT.search(t)


_STOP = {"the", "and", "for", "with", "from", "that", "this", "after", "amid", "over", "into", "its", "are", "was", "has",
         "have", "will", "says", "said", "new", "how", "why", "what", "as", "on", "of", "in", "to", "a", "an", "is", "at", "by"}


def _stem(w):
    """英語の複数形・三単現の s をそろえる(「Chips Export Controls」と「chip export control bills」を同じ語にする)"""
    if len(w) <= 4 or w.endswith("ss") or w[-1] != "s":
        return w
    if w.endswith(("sses", "xes", "zes", "ches", "shes")):
        return w[:-2]
    return w[:-1]


def _tokens(a):
    t = re.sub(r"\s+-\s+[^-]+$", "", str(a.get("title") or "")).lower()
    words = {_stem(w) for w in re.findall(r"[a-z0-9$]{3,}", t) if w not in _STOP}
    ja = re.sub(r"[^ぁ-んァ-ヶ一-龠ー]", "", t)
    words |= {ja[i:i + 2] for i in range(len(ja) - 1)}
    return words


def _near(x, y):
    """ほぼ同じ見出し(同じ記事の転載・言い回しの違い)"""
    if not x or not y:
        return False
    j = len(x & y) / len(x | y)
    return j >= 0.6 or (len(x & y) >= 4 and len(x & y) / min(len(x), len(y)) >= 0.8)


def _proper(a):
    """見出しの固有名詞(文頭以外の大文字で始まる語と、カタカナ語)を小文字で"""
    return {w.lower() for w in distinct_words(a)}


# 日本語と英語の見出しは語が重ならないため、大きな政策の出来事は共通の名前でまとめて媒体を数える
# (2026-12-25: 大統領の「輸出規制法案に署名する」をロイター・日経・バロンズが報じたのに2社ずつと数え、重要な出来事から漏れた)
_CONCEPTS = [
    ("chip-export-bill", re.compile(r"\bchips?\b.{0,40}\b(?:bill|crackdown|curbs?|export)|(?:bill|curbs?|restrict\w*).{0,60}\bchips?\b|\bsemiconductor export|半導体.{0,6}(?:輸出)?規制", re.IGNORECASE)),
    ("trade-truce", re.compile(r"\btrade (?:truce|deal|agreement)|\btruce extend|貿易(?:休戦|合意)", re.IGNORECASE)),
    ("us-shutdown", re.compile(r"\bgovernment shutdown|政府(?:機関)?(?:の)?閉鎖", re.IGNORECASE)),
]
# 国の名前だけの一致では、同じ出来事としない(2026-12-25: 「India」の1語で、IPOの申請と銀行の融資の記事を同じ出来事と数え、3社が報道とした)
_PLACES = {"india", "indian", "korea", "korean", "germany", "german", "france", "french", "britain", "british", "canada", "mexico", "brazil",
           "asia", "asian", "インド", "ドイツ", "フランス", "カナダ", "メキシコ", "ブラジル", "アジア"}


_ACTION = re.compile(r"\bsign(?:s|ed)?\b|\bpass(?:es|ed)?\b|\bagree[sd]?\b|\bveto|署名|可決|成立|合意|拒否権", re.IGNORECASE)


def concepts(a):
    """見出しが触れている、政策の大きな出来事の名前"""
    t = str(a.get("title") or "")
    return {k for k, rx in _CONCEPTS if rx.search(t)}


_PREVIEW = re.compile(r"\bahead of\b.{0,40}\b(?:data|report|inflation|cpi|pce|jobs|payrolls|fed|fomc|decision)\b|(?:指標|発表|会合|FOMC|統計)(?:を)?(?:前に|控え)", re.IGNORECASE)


def old_preview(a, newest):
    """発表の前に書かれ、発表が済んだ頃の記事か(2026-12-25: 23日のPCE発表の前の記事から「PCEの発表を前に小動き」と要約した)"""
    from datetime import datetime
    p = lambda x: datetime.fromisoformat(str(x).replace("Z", "+00:00"))   # noqa: E731
    try:
        return bool(_PREVIEW.search(str(a.get("title") or ""))) and (p(newest) - p(a.get("publishedAt"))).total_seconds() > 20 * 3600
    except (ValueError, TypeError):
        return False


_US_FUT = re.compile(r"\b(?:stock|equity|index|nasdaq|dow|s&p(?: 500)?|wall st(?:reet)?)(?:[- ]index)? futures\b|米(?:国)?株(?:価)?(?:指数)?先物|\bwall st(?:reet)? set for\b", re.IGNORECASE)
_JST = timezone(timedelta(hours=9))


def old_futures(a, newest):
    """米国の取引が始まる前の、先物の値動きの記事か(その後に取引が終わると、今の情報ではない)。
    先物の記事は、日本時間8時から22時30分に出て、出てから10時間以内のものだけを使う。
    2026-12-29 の夕方: 前日20:23の「米株先物下落」がトップと通知の見出しになった(その日の日経平均は +1.35%)"""
    if not _US_FUT.search(str(a.get("title") or "")):
        return False
    p = lambda x: datetime.fromisoformat(str(x).replace("Z", "+00:00"))   # noqa: E731
    try:
        t, n = p(a.get("publishedAt")), p(newest)
        j = t.astimezone(_JST)
        return not (8 <= j.hour + j.minute / 60 < 22.5) or n - t > timedelta(hours=10)
    except (ValueError, TypeError):
        return False


def tokyo_close(arts):
    """今日の東京の大引けを伝える記事の番号(1から)。出てから4時間以内のもの。無ければ None(朝・休みの日)"""
    p = lambda x: datetime.fromisoformat(str(x).replace("Z", "+00:00"))   # noqa: E731
    ts = []
    for i, a in enumerate(arts, 1):
        try:
            ts.append((i, a, p(a.get("publishedAt"))))
        except (ValueError, TypeError):
            continue
    if not ts:
        return None
    new = max(t for _, _, t in ts)
    hit = [(i, a) for i, a, t in ts if new - t <= timedelta(hours=4) and t.astimezone(_JST).hour in (15, 16, 17, 18)
           and re.search(r"大引け|日経平均.{0,20}(?:続伸|続落|反発|反落|上昇|下落|高値|安値|割れ)", str(a.get("title") or "")) and not re.search(r"寄り|前引け|後場|\d時", str(a.get("title") or ""))]
    hit = [x for x in hit if "日経平均" in x[1]["title"]]   # JPX日経400・グロースなど、ほかの指数の大引けは選ばない(2026-12-30)
    return min(hit, key=lambda x: "大引け" not in x[1]["title"])[0] if hit else None


def dedupe_near(arts):
    """ほぼ同じ見出しは1本にする(点の高い方を残すため、呼ぶ前に並べておく)"""
    out, toks = [], []
    for a in arts:
        tk = _tokens(a)
        if any(_near(tk, t) for t in toks):
            continue
        toks.append(tk)
        out.append(a)
    return out


def coverage(arts, common=None):
    """記事ごとに、同じ出来事を報じた媒体の数。同じ出来事 = 見出しの語の重なりが大きい、
    または珍しい固有名詞(全体の2割以下の記事にしか出ない語。例「Nscale」)を共有する"""
    toks = [_tokens(a) for a in arts]
    props = [_proper(a) for a in arts]
    df = {}
    for p in props:
        for w in p:
            df[w] = df.get(w, 0) + 1
    rare_max = max(3, int(len(arts) * 0.2))
    common = {c.lower() for c in common or ()}
    cons = [concepts(a) for a in arts]
    wide = [is_market_wide(a) for a in arts]   # 市場全体の記事は、理由として触れているだけなので、報じた媒体には数えるが自分の点は上げない
    out = []
    for i, a in enumerate(arts):
        srcs = {str(a.get("source") or "")}
        rare_i = {w for w in props[i] if df.get(w, 0) <= rare_max and w not in common and w not in _PLACES}
        for j, b in enumerate(arts):
            if i == j:
                continue
            x, y = toks[i], toks[j]
            sim = bool(x and y) and (len(x & y) / len(x | y) >= 0.35)
            if sim or (rare_i & props[j]) or (not wide[i] and cons[i] & cons[j]):
                srcs.add(str(b.get("source") or ""))
        out.append(len(srcs))
    return out


def rank(arts, targets=None):
    """雑音を外し、ほぼ同じ記事を1本にし、重要度の高い順に並べる。各記事に score・coverage・hits を付ける"""
    newest = max((str(a.get("publishedAt") or "") for a in arts), default="")
    arts = [a for a in arts if a.get("title") and not is_noise(a) and not old_preview(a, newest) and not old_futures(a, newest)]
    common = [n for t in targets or [] for n in t.get("names") or []]   # 動いた銘柄の名前は、別々の出来事でも共有するため除く
    cov = coverage(arts, common)
    scored = []
    for a, c in zip(arts, cov):
        b = dict(a)
        h = entity_hits(a, targets)
        b.update({"score": score(a, targets, c), "coverage": c, "hits": h,
                  "level": 3 if is_market_wide(a) else (level_of(h, targets) if h else None)})
        if c >= KEY_COVER and concepts(a) and not is_market_wide(a) and _ACTION.search(a["title"]):
            b["score"] = round(b["score"] + 1.5, 2)   # 出来事そのもの(署名・可決・合意)を報じた記事を、影響の解説より上に
        if contra(a, targets):   # 引けの動きと逆の見出しは、重要な出来事にしない
            b["contra"] = True
            b["score"] = round(b["score"] - 8, 2)
        scored.append(b)
    scored.sort(key=lambda x: -x["score"])
    return dedupe_near(scored)


# 見方・特集の記事(出来事そのものではない)。「重要な出来事」には入れない(2026-12-12 「Investor Stephanie Link sees
# opportunities in Broadcom ...」「Broadcom Is Emerging as Wall Street’s New Favorite AI Chip Stock」が入り、実際の出来事
# (ブロードコムの決算)の場所を取った)
_SOFT = re.compile(
    r"\bsees? (?:opportunit|value|upside|bargains?)|\bfavou?rite\b|\bstocks? to (?:buy|watch|own|sell)\b|\btop picks?\b|"
    r"\bshould you\b|\bis (?:it )?(?:a good )?time to\b|\bhere['’]s (?:why|what|how)\b|\bwhat to (?:know|watch|expect)\b|"
    r"\bbuy the dip\b|\bis emerging as\b|\bstocks? that explain\b|\bprice target\b|\b(?:buy|sell|hold|outperform|overweight|underweight) rating\b|\b(?:upgrade[sd]?|downgrade[sd]?)\b|\bbiggest moves?\b|\bstocks making\b|\bmovers?\b.*\b(?:today|midday|premarket|after hours)\b|\bopinion\b|\bcolumn\b|\bpodcast\b|\bwatch:|\bvideo\b|"
    # 複数の話題をまとめた記事(1本で別々の出来事を含むため、要約が話題を取り違える。2026-12-21 「米半導体輸出規制、爆発工場はロシア攻撃候補、27年も中国株期待－今朝の5本」が「米半導体輸出規制、中国株への影響懸念」と要約された)
    # 年末の振り返り・来年の見方・「今週の注目」(2026-12-28 の朝、重要な出来事4本のうち3本を占めた)
    r"\bto watch (?:this|next) week\b|\bto watch in 20\d\d\b|\bdefining\b.{0,40}\b20\d\d\b|\btake on the year\b|\byear in review\b|\bsanta\b.*\?|^forget\b|"
    r"\bweek ahead\b|今週の市場|来週の市場|今週の予定|"   # 先週の振り返り・今週の見通し(出来事そのものではない。2026-12-21)
    r"今朝の\d+本|今週の\d+本|\b(?:five|5|three|3|four|4|six|6) things (?:to know|you need)|\bthings to know\b|\b(?:morning|evening) briefing\b|"
    r"注目銘柄|狙い目|買い場|有望株|コラム|【(?:動画|解説|特集)|目標株価|格上げ|格下げ|買い推奨|投資判断",
    re.IGNORECASE,
)


_RATING = re.compile(r"\b(?:up|down)grade[sd]?\b|格上げ|格下げ", re.IGNORECASE)
_CHARITY = re.compile(r"\bpope\b|\bvatican\b|ローマ教皇|\bchristmas tree\b|\bstock markets? (?:open|closed?|hours|closes? early)\b.*(?:\?|christmas|holiday|thanksgiving|new year)|\b(?:is|are|does|will) the (?:stock )?markets? (?:open|closed?)\b|\bdonat\w+|\bfor (?:children|kids)\b|\bcharit\w+|寄付", re.IGNORECASE)   # 2026-12-23 「SpaceX shares arrive in millions of Trump Accounts for children」


def is_soft(a):
    """見方・特集の記事か。市場全体の記事に出てくる「格下げ」は値動きの理由なので外さない
    (2026-12-23: ロイターの総括「S&P 500, Nasdaq end lower on chip-export curbs, Nvidia downgrade」を外し、個別株の記事が先頭になった)"""
    t = str(a.get("title") or "")
    if is_market_wide(a):
        t = _RATING.sub(" ", t)
    return bool(_SOFT.search(t) or _CHARITY.search(t))


KEY_MIN = 5.0     # 「重要な出来事」に入れる点の下限
KEY_STOCKS = 2    # 個別銘柄だけの出来事の上限
KEY_COVER = 3     # 動いた対象に触れず、値動きから探した記事でもない時は、これ以上の媒体が報じた出来事だけ
KEY_MAX = 5


def key_events(ranked, n=KEY_MAX, targets=None):
    """必ず検討させる出来事: 点が高く、動いた対象に触れているか・3社以上が報じたか・値動きから探した記事。見方・特集の記事は除く。
    同じ出来事(珍しい固有名詞を共有する)は1つだけ"""
    common = {x.lower() for t in targets or [] for x in t.get("names") or []}
    out, used, used_hits, stocks, used_toks, used_con = [], set(), set(), 0, [], set()
    for a in ranked:
        if len(out) >= n:
            break
        if a["score"] < KEY_MIN or not (a.get("hits") or a.get("coverage", 1) >= KEY_COVER or a.get("hunt")) or is_soft(a) or a.get("contra"):
            continue
        p, h = _proper(a) - common, set(a.get("hits") or [])
        # 動いた銘柄の名前は固有名詞の比較から除くため、同じ銘柄の記事は「動いた対象」で同じ出来事とみなす
        # (2026-12-12: ブロードコムの記事2本が両方入り、ニュース欄に同じ要約が2回並んだ)
        tk, con = _tokens(a), set() if is_market_wide(a) else concepts(a)
        if (con and con <= used_con) or (p & used) or (h and h <= used_hits) or any(tk and t and len(tk & t) / len(tk | t) >= 0.35 for t in used_toks):
            continue   # 見出しの重なりが大きい記事も同じ出来事(2026-12-21 上院の輸出規制法案の可決を Bloomberg と CNBC が報道)
        single = bool(h) and level_of(h, targets) == 0 and not is_market_wide(a)
        if single and stocks >= KEY_STOCKS:   # 個別銘柄だけの出来事は2つまで(大きい枠の出来事の場所を取らないように)
            continue
        stocks += single
        used |= p
        used_con |= con
        used_hits |= h
        used_toks.append(tk)
        out.append(a)
    return out


def story_nums(key, numbered, targets=None):
    """重要な出来事と同じ出来事を報じた記事の番号(固有名詞の共有、または見出しの重なり)。numbered は [(番号, 記事)]"""
    common = {x.lower() for t in targets or [] for x in t.get("names") or []}
    p, tk = _proper(key) - common, _tokens(key)
    out = []
    for n, a in numbered:
        q, tq = _proper(a) - common, _tokens(a)
        if a is key or (p & q) or (tk and tq and len(tk & tq) / len(tk | tq) >= 0.35):
            out.append(n)
    return out


def missed(chief, keys):
    """チーフの結論が触れていない重要な出来事。keys は [{"n": 番号, "title", "names": [...]}]。
    触れている = 根拠にその番号がある、または本文にその出来事の固有の言葉(社名・見出しの特徴語)がある"""
    import json
    body = json.dumps(chief or {}, ensure_ascii=False)
    refs = {int(x) for x in re.findall(r"\bN(\d+)\b", body)}
    out = []
    for k in keys:
        if set(k.get("nums") or [k.get("n")]) & refs:
            continue
        words = [w for w in k.get("names") or [] if w and len(w) >= 3]
        if any(re.search(re.escape(w), body, re.IGNORECASE) for w in words):
            continue
        out.append(k)
    return out


_GENERIC_CAPS = {"stocks", "stock", "shares", "wall", "street", "fed", "ai", "us", "u.s", "dow", "nasdaq", "s&p", "markets", "market",
                 "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november",
                 "december", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "monday", "tuesday",
                 "wednesday", "thursday", "friday", "saturday", "sunday", "today", "news", "live", "update", "updates", "breaking",
                 "here", "this", "these", "why", "how", "what", "when", "where", "who", "will", "can", "could", "should", "would",
                 "is", "are", "the", "a", "an", "as", "in", "on", "after", "before", "more", "most", "new", "big", "top", "first",
                 # 祝日の名前は別々の記事でも共有する(2026-12-26: 「Christmas」の1語で、教皇の言葉・家計の相談・取引時間の案内が4社の報道とされた)
                 "christmas", "xmas", "eve", "santa", "holiday", "holidays", "thanksgiving", "easter", "year",
                 "global", "world", "economy", "investors", "traders", "bank", "banks", "china", "japan", "europe", "european",
                 "american", "trump", "biden", "white", "house", "federal", "reserve", "treasury", "dollar", "oil", "gold",
                 # 議会・役所の名前は別々の出来事でも共有する(2026-12-21 「Lutnick ... after Senate hearing」と
                 # 「Chips Export Controls Pass Senate」が同じ出来事とされ、上院の対中半導体規制法案の可決が重要な出来事から漏れた)
                 "senate", "congress", "lawmakers", "commerce", "parliament", "government", "administration", "court",
                 "committee", "department", "ministry", "state", "states"}


def distinct_words(a):
    """見出しの固有の言葉(大文字で始まる語、カタカナ語。一般的な語・月・曜日は除く)。同じ出来事の判定と、チーフが触れたかの照合に使う"""
    t = re.sub(r"\s+-\s+[^-]+$", "", str(a.get("title") or ""))
    caps = [w.strip(".,:;'’\"()!?") for w in t.split()]
    caps = [re.sub(r"['’]s$", "", w) for w in caps]
    caps = [w for w in caps if re.match(r"^[A-Z][A-Za-z0-9&]{2,}$", w) and w.lower() not in _GENERIC_CAPS and w.lower() not in _STOP]
    kata = [w for w in re.findall(r"[ァ-ヶー]{3,}", t) if w not in ("ニュース", "マーケット")]
    return list(dict.fromkeys(caps + kata))[:5]

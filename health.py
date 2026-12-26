"""出来上がったデータの点検(2026-12-10)。処理は「成功」でも中身が空・偏っている・古い、を見つける

直近の静かな故障: 業績データが欠けて割安・割高の判断が1要因だけになった(12/1〜12/7)、月1回の検証が0件で上書きされた(12/3〜12/8)。
どちらもエラーは出ず、数日気づかなかった。毎回の実行の最後に規則で中身を点検し、learn/data/health.json に残す。AIは使わない。

重さ: "異常"(データが使えない・誤っている。朝の実行なら Slack の失敗の知らせにも出す)、"注意"(質が落ちている)
設計は learn/IMPROVE_PROMPT.md
"""
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

JST = timezone(timedelta(hours=9))
HEALTH_PATH = "learn/data/health.json"
STOCK_INDEX_URL = f"https://raw.githubusercontent.com/{os.environ.get('GITHUB_REPOSITORY') or 'shio-jpn/econobot'}/stock-data/index.json"
AI_STEPS_MIN = 10          # 深掘り分析のAIの段の数(需給の読み方まで)
STOCK_N_MIN = 270          # 銘柄の判断の件数の下限(個別株とETF)


def _ts(s):
    """'2026-12-10T08:00+09:00' → datetime(JST)。読めなければ None"""
    try:
        d = datetime.fromisoformat(str(s))
        return d if d.tzinfo else d.replace(tzinfo=JST)
    except Exception:
        return None


def _age_h(s, now):
    d = _ts(s)
    return None if d is None else (now - d).total_seconds() / 3600


class Report:
    def __init__(self):
        self.items = []

    def add(self, area, level, text):
        self.items.append({"area": area, "level": level, "text": text})

    def ok(self, area, text):
        self.add(area, "正常", text)

    def warn(self, area, text):
        self.add(area, "注意", text)

    def bad(self, area, text):
        self.add(area, "異常", text)


def _stale(updated, now, max_age_h, since):
    """古いか。since(今朝の実行の開始)があれば、それより前の更新は古い(朝の分析に失敗し、前日夕方の分が残った時に気づく)"""
    d = _ts(updated)
    if d is None:
        return True
    if since is not None and d < since - timedelta(minutes=10):
        return True
    return (now - d).total_seconds() / 3600 > max_age_h


def check_analysis(a, now, r, max_age_h=30, since=None):
    area = "深掘り分析"
    if not isinstance(a, dict) or not a:
        return r.bad(area, "analysis.json を読めない")
    if _stale(a.get("updated"), now, max_age_h, since):
        r.bad(area, f"更新が古い({a.get('updated')})" + ("。今朝の分析が書き出されていない" if since else ""))
    q = a.get("quality") or {}
    if q.get("complete") is False:
        r.warn(area, "市場データが揃っていない(quality.complete が偽)")
    ai = a.get("ai") or {}
    if not ai.get("ok"):
        r.warn(area, "AIの見解が無い(規則とデータだけで表示)")
    elif ai.get("reused_from") and "翌朝" not in (ai.get("reuse_reason") or ""):   # 夕方は朝の見解を使うのが正常
        r.warn(area, f"AIに失敗し、{str(ai.get('reused_from'))[:16]} の見解を使い回している({str(ai.get('reuse_reason'))[:80]})")
    else:
        n = len(ai.get("steps") or [])
        if n < AI_STEPS_MIN:
            r.warn(area, f"AIの段が{n}つだけ(ふだんは{AI_STEPS_MIN})")
        if ai.get("errors"):
            r.warn(area, "AIの失敗: " + " / ".join(str(x) for x in ai["errors"])[:200])
        if ai.get("empty"):
            r.warn(area, "AIが空で返した欄: " + "、".join(str(x) for x in ai["empty"])[:200])
        d = ai.get("dropped") or []
        if len(d) >= 5:
            r.warn(area, f"照合で捨てた文が{len(d)}件(数字の誤りが多い)")
        vf = ai.get("verify") or {}
        if vf.get("after"):   # 2026-12-11: 改訂の後もデータと逆の方向の記述が残った
            r.warn(area, f"データと食い違う記述が{vf['after']}件残った: " + " / ".join(f"{x.get('where')}: {x.get('claim')}" for x in (vf.get("flags") or [])[:3])[:200])
        cv = {} if ai.get("reused_from") else (ai.get("coverage") or {})   # 使い回した見解は、元の日に知らせ済み
        if cv.get("missed_after"):   # 2026-12-11: 改訂の後も重要な出来事に触れていない
            r.warn(area, f"重要な出来事{len(cv['missed_after'])}件を分析が扱っていない: " + " / ".join(cv["missed_after"][:2])[:200])
        dp = {} if ai.get("reused_from") else (ai.get("depth") or {})
        if dp.get("after"):   # 2026-12-12: 改訂の後も「なぜ」の掘り下げが足りない
            r.warn(area, "根本の原因の掘り下げが足りない: " + " / ".join(dp.get("left") or [])[:200])
        if cv.get("lead_after"):   # 報道と値動きの両方で最も裏付けのあるテーマが、改訂の後も主因に無い
            r.warn(area, f"最も裏付けのあるテーマ「{cv['lead_after']}」が主因に入っていない")
        if cv.get("targets") and not cv.get("hunted") and not ai.get("reused_from"):
            r.warn(area, f"大きく動いた{len(cv['targets'])}件の理由のニュースを1本も取れなかった(検索の失敗)")
        c = ai.get("chief") or {}
        if not (c.get("headline") and (c.get("root_cause") or {}).get("summary")):
            r.bad(area, "見出しか根本の原因が空")
    if not any(x["area"] == area and x["level"] != "正常" for x in r.items):
        r.ok(area, f"{a.get('updated')} 更新・AIの段 {len(ai.get('steps') or [])}")


def check_news(n, now, r, max_age_h=30, since=None):
    area = "ニュース"
    if not isinstance(n, dict) or not n:
        return r.bad(area, "news.json を読めない")
    if _stale(n.get("updated"), now, max_age_h, since):
        r.bad(area, f"更新が古い({n.get('updated')})")
    econ = n.get("econ") or {}
    if not (econ.get("headline") or econ.get("key_points")):
        r.warn(area, "経済ニュースの要約が空(見出しだけ)")
    top = n.get("top") or []
    if "top" in n and not top:   # 2026-12-11: 相場を動かしたニュース(重要度の高い記事)が0本 = 値動き・話題からの検索がすべて失敗した可能性
        got = len((n.get("articles") or {}).get("econ") or [])
        if now.weekday() in (6, 0) and got >= 20:   # 日曜・月曜の朝は前日に取引が無く、大きな記事が無いことがある。記事が取れていれば検索の失敗ではない
            r.ok(area, f"「相場を動かしたニュース」は無し(前日は取引の無い日。記事は{got}本取れている)")
        else:
            r.warn(area, "「相場を動かしたニュース」が0本(値動き・話題からの検索の失敗の可能性)")
    elif top and not any(t.get("ja") for t in top):
        r.warn(area, "「相場を動かしたニュース」を要約が1本も使っていない(要約が重要な出来事を取りこぼした可能性)")
    for o in n.get("outlook") or []:
        if not o.get("date") or not (o.get("what") or o.get("name")):
            r.bad(area, "指標の見立てに日付か名前の無い項目がある")
            break
    if not any(x["area"] == area and x["level"] != "正常" for x in r.items):
        r.ok(area, f"{n.get('updated')} 更新・指標の見立て {len(n.get('outlook') or [])}件")


def check_stocks(ix, now, r, max_age_h=30, morning=False):
    """銘柄の判断(stock-data の index.json)。12/1〜12/7 の故障: 判断の分布が両端だけ(「やや」が0)、PERを出せた銘柄が0"""
    area = "銘柄の判断"
    if not isinstance(ix, dict) or not ix:
        return r.bad(area, "stock-data の index.json を読めない")
    age = _age_h(ix.get("updated"), now)
    if age is None or age > max_age_h:
        r.bad(area, f"更新が古い({ix.get('updated')})")
    elif morning and str(ix.get("updated", ""))[:10] != now.strftime("%Y-%m-%d"):
        r.warn(area, f"今朝の判断がまだ届いていない({ix.get('updated')} のもの。7:40の実行が遅れているか失敗した)")
    st = [x for x in ix.get("stocks") or [] if not x.get("etf")]
    if (ix.get("n") or 0) < STOCK_N_MIN:
        r.bad(area, f"件数が{ix.get('n')}(下限 {STOCK_N_MIN})")
    lab = {}
    for x in st:
        lab[x.get("label")] = lab.get(x.get("label"), 0) + 1
    judged = sum(v for k, v in lab.items() if k)
    if st:
        if judged < len(st) * 0.7:
            r.bad(area, f"判断できた個別株が{judged}/{len(st)}(業績データの欠けの疑い)")
        mid = lab.get("やや割安", 0) + lab.get("やや割高", 0) + lab.get("妥当", 0)
        if judged >= 50 and mid < judged * 0.25:
            r.bad(area, f"判断が両端に偏っている(やや割安・妥当・やや割高 {mid}/{judged})。要因が欠けて1つの指標だけで判断している疑い")
    q = ix.get("quality") or {}
    if q.get("pe_share") is not None and q["pe_share"] < 0.5:
        r.bad(area, f"PERを出せた個別株が{round(q['pe_share'] * 100)}%(業績データの欠け)")
    if q.get("factors_med") is not None and q["factors_med"] < 4:
        r.warn(area, f"判断に使えた要因の数の中央値が{q['factors_med']}(ふだんは7〜8)")
    op = ix.get("options") if isinstance(ix.get("options"), dict) else None
    if op is not None and not op.get("market"):   # 2026-12-17〜22: Nasdaqの窓口が止まり、オプションが空のまま「正常」だった
        r.warn("オプション", "米国のオプション(SPY・QQQなど)を取れていない。Nasdaqの窓口の時間切れの疑い(stocks.yml のログ)")
    if not any(x["area"] == area and x["level"] != "正常" for x in r.items):
        r.ok(area, f"{ix.get('updated')} 更新・{ix.get('n')}件・判断の分布 " + "・".join(f"{k} {v}" for k, v in lab.items() if k))


def check_backtest(bt, r):
    area = "判断の検証"
    if not isinstance(bt, dict) or not bt.get("n"):
        return r.bad(area, "銘柄の判断の検証が0件(stock_backtest.json)。アプリの検証の画面が空になる")
    if not bt.get("factors"):
        return r.warn(area, "要因ごとの検証が空")
    r.ok(area, f"{bt['n']}件({bt.get('from')}〜{bt.get('to')})")


def check_track(tr, now, r):
    """答え合わせ: 5営業日たった予想が採点されずに残っていれば、採点が止まっている"""
    area = "答え合わせ"
    items = (tr or {}).get("items") or []
    stale = [x for x in items if x.get("status") == "pending" and x.get("base_date")
             and (now.date() - datetime.strptime(x["base_date"], "%Y-%m-%d").date()).days > 12]
    if stale:
        return r.warn(area, f"12日以上前の予想が{len(stale)}件、採点されずに残っている(採点が止まっている疑い)")
    s = (tr or {}).get("summary") or {}
    r.ok(area, f"採点済み {(s.get('all') or {}).get('n', 0)}件・判定待ち {s.get('pending', 0)}件")


def build(docs, now=None, since=None):
    """docs = {"analysis":…, "news":…, "stocks":…, "backtest":…, "track":…}(読めなかったものは None)。
    since: 朝の実行の開始の時刻(その時は、それより前の分析・ニュースを古いとし、今朝の銘柄の判断も求める)"""
    now = now or datetime.now(JST)
    r = Report()
    check_analysis(docs.get("analysis"), now, r, since=since)
    check_news(docs.get("news"), now, r, since=since)
    check_stocks(docs.get("stocks"), now, r, morning=since is not None)
    check_backtest(docs.get("backtest"), r)
    check_track(docs.get("track"), now, r)
    lv = [x["level"] for x in r.items]
    status = "異常" if "異常" in lv else "注意" if "注意" in lv else "正常"
    return {"checked": now.strftime("%Y-%m-%dT%H:%M+09:00"), "status": status, "items": r.items}


def _fetch_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "econobot-health/1.0"}), timeout=30) as f:
        return json.loads(f.read().decode("utf-8"))


def collect(get_file, fetch=_fetch_json):
    """GitHub の main から各データを、stock-data の index.json は公開のURLから読む。読めないものは None"""
    docs = {}
    for k, p in (("analysis", "learn/data/analysis.json"), ("news", "learn/data/news.json"),
                 ("backtest", "learn/data/stock_backtest.json"), ("track", "learn/data/track.json")):
        try:
            _, b = get_file(p)
            docs[k] = json.loads(b.decode("utf-8")) if b else None
        except Exception as e:
            print(f"  [WARN] 点検: {p} を読めない({type(e).__name__})")
            docs[k] = None
    try:
        docs["stocks"] = fetch(STOCK_INDEX_URL)
    except Exception as e:
        print(f"  [WARN] 点検: 銘柄の判断を読めない({type(e).__name__})")
        docs["stocks"] = None
    return docs


STOCK_WAIT = 600   # 朝: 銘柄の判断(7:40開始・8:01〜8:05ごろ終わる)が未着なら、この秒数まで待って点検し直す


def _stocks_pending(h):
    return any(x["area"] == "銘柄の判断" and "まだ届いていない" in x["text"] for x in h["items"])


def run(get_file, put_file, now=None, fetch=_fetch_json, since=None, wait=0, sleep=None):
    """点検して health.json を書く。結果を返す(呼ぶ側が異常の知らせを決める)。失敗しても例外を出さない。
    wait 秒: 銘柄の判断が「まだ届いていない」時だけ、60秒ごとに点検し直す(2026-12-14: 分析を使い回した朝は8:00に点検し、
    8:03に届いた銘柄の判断を「未着」と知らせた)"""
    import time
    sleep = sleep or time.sleep
    try:
        h = build(collect(get_file, fetch), now, since)
        waited = 0
        while wait and waited < wait and _stocks_pending(h):
            print(f"  点検: 銘柄の判断がまだ届いていないため60秒待つ({waited // 60 + 1}回目)")
            sleep(60)
            waited += 60
            h = build(collect(get_file, fetch), now, since)
        for x in h["items"]:
            if x["level"] != "正常":
                print(f"  [点検 {x['level']}] {x['area']}: {x['text']}")
        print(f"  点検: {h['status']}(異常 {sum(1 for x in h['items'] if x['level'] == '異常')}・注意 {sum(1 for x in h['items'] if x['level'] == '注意')})")
        put_file(HEALTH_PATH, json.dumps(h, ensure_ascii=False, indent=1).encode("utf-8"), f"🩺 データの点検: {h['status']}")
        return h
    except Exception as e:
        print(f"  [WARN] データの点検に失敗: {type(e).__name__}: {e}")
        return None

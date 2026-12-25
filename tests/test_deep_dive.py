"""深掘り分析(deep_dive.py)の試験。通信はせず、作った値動きと、決まった返事をするAIで確かめる"""
import json
import math
import os
import sys
import unittest
from datetime import date, datetime, timedelta
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import econobot as eb  # noqa: E402
import deep_dive as dd  # noqa: E402

dd.RETRY_WAITS = dd.BACKUP_WAITS = ()   # 試験では取り直しを待たない
LAST_DAY = None   # 作った値動きの最後の日(series() の結果から決まる)

NOW = datetime(2026, 11, 27, 8, 5, tzinfo=eb.JST)


def series(n=260, drift=0.0, wiggle=0.01, last=None, start=100.0, phase=0.0):
    """平日の終値。ゆらぎは正弦波(毎回同じ値)。last=(日数, 合計の変化率)で最後の数日を動かす"""
    d0, out, v = date(2025, 11, 3), [], start
    days = []
    d = d0
    while len(days) < n:
        if d.weekday() < 5:
            days.append(d.isoformat())
        d += timedelta(days=1)
    for i, day in enumerate(days):
        v *= 1 + drift + wiggle * math.sin(i * 1.7 + phase)
        out.append((day, v))
    if last:
        k, total = last
        step = (1 + total) ** (1 / k)
        for i in range(n - k, n):
            out[i] = (out[i][0], out[i - 1][1] * step)
    return out


def yields(n=260, level=4.5, last_bp=None):
    rows = [(d, level + 0.03 * math.sin(i * 1.3)) for i, (d, _) in enumerate(series(n))]
    if last_bp:
        k, bp = last_bp
        for j, i in enumerate(range(n - k, n), 1):
            rows[i] = (rows[i][0], rows[n - k - 1][1] + bp / 100 * j / k)
    return rows


def fetcher(rows):
    """fetch_all に渡す取得の関数: (騰落用, 終値) を返す"""
    return lambda s: (rows[s], rows[s])


def fetched(rows, now=None):
    """作った値動きの最後の日を「米国の最新の取引日」として取得したことにする"""
    last = rows["SPY"][-1][0]
    with mock.patch.object(dd, "expected_us_date", return_value=last):
        return dd.fetch_all(fetch=fetcher(rows), waits=())


def base_rows(**over):
    rows = {}
    for i, (sym, _, _) in enumerate(dd.all_symbols()):
        rows[sym] = yields() if sym in dd.YIELD_SYMS else series(phase=i)
    rows["^GSPC"] = rows["SPY"]   # 照合用の指数はSPYと同じ動き
    rows.update(over)
    return rows


_TR = mock.patch.object(eb, "treasury_rows", side_effect=OSError("試験では財務省のCSVを取りに行かない"))
import flows  # noqa: E402
_FL = mock.patch.object(flows, "build", return_value=({}, {}))   # 需給と戦略は test_flows.py で確かめる(ここでは通信しない)
_WR = mock.patch.object(dd, "fetch_wraps", return_value=[])   # 市場の総括記事は取りに行かない
_VC = mock.patch("verify.check", return_value=[])         # 方向の裏取りは VerifyTest で確かめる
_HN = mock.patch.object(dd, "fetch_hunt_news", return_value=[])   # 値動きからのニュース検索は取りに行かない
_SW = mock.patch.object(dd, "fetch_swings", return_value=[])   # 日中の値動きは取りに行かない
_FU = mock.patch.object(dd, "fetch_fut", return_value=None)   # 日経平均先物は取りに行かない


def setUpModule():
    _TR.start()
    _FL.start()
    _WR.start()
    _HN.start()
    _SW.start()
    _FU.start()
    _VC.start()


def tearDownModule():
    _TR.stop()
    _FL.stop()
    _WR.stop()
    _HN.stop()
    _SW.stop()
    _FU.stop()
    _VC.stop()


class FeatureTest(unittest.TestCase):
    def test_features_z_rs_and_bp(self):
        rows = base_rows(**{"XLK": series(last=(1, 0.05)), "^TNX": yields(last_bp=(5, 30))})
        f = dd.features(rows)
        self.assertAlmostEqual(f["XLK"]["c1"], 5.0, places=1)
        self.assertGreater(f["XLK"]["z1"], 3)              # ふだんの値動きより大きい
        self.assertIsNotNone(f["XLK"]["rs1"])             # 対S&P 500の差
        self.assertEqual(f["^TNX"]["unit"], "bp")
        self.assertAlmostEqual(f["^TNX"]["c5"], 30, delta=1)
        self.assertEqual(f["1617.T"]["group"], "jp")
        self.assertIn("rs20", f["1617.T"])                 # 日本はTOPIXとの差

    def test_signals_and_breadth(self):
        rows = base_rows(**{"SMH": series(last=(5, -0.10))})
        s = {x["id"]: x for x in dd.signals(rows)}
        self.assertLess(s["semi"]["c5"], -5)
        self.assertLess(s["semi"]["z5"], -1)
        b = dd.breadth(dd.features(rows), "us")
        self.assertEqual(b["n"], 12)

    def test_skips_short_series(self):
        rows = base_rows(XLK=series(n=40))
        f = fetched(rows)
        self.assertNotIn("XLK", f["rows"])
        self.assertIn("XLK", f["quality"]["missing"])
        self.assertFalse(f["quality"]["complete"])


class RuleTest(unittest.TestCase):
    def test_rate_rise_hits_rate_sensitive(self):
        rows = base_rows(**{"^TNX": yields(last_bp=(5, 40)), "XLRE": series(last=(5, -0.08)), "XLU": series(last=(5, -0.07), phase=3)})
        f = dd.features(rows)
        rules = dd.rule_drivers(f, dd.signals(rows), 5)
        r = next(x for x in rules if "金利" in x["title"])
        self.assertEqual(r["side"], "下落要因")
        self.assertIn("上がると", r["text"])

    def test_world_selloff_and_catch_all(self):
        drop = {s: series(last=(1, -0.04), phase=i) for i, s in enumerate(("^STOXX50E", "^HSI", "^N225", "^KS11"))}
        drop["1622.T"] = series(last=(1, -0.06))
        rows = base_rows(**drop)
        rules = dd.rule_drivers(dd.features(rows), dd.signals(rows), 1)
        titles = [x["title"] for x in rules]
        self.assertTrue(any("世界の株が同時に下落" in t for t in titles))
        # 大きく振れた外需株−内需株の流れを拾う(円の動きと合えば円の型、合わなければ型に当てはまらない資金の流れとして)
        self.assertTrue(any("jp_ext" in x["evidence"] for x in rules))
        self.assertTrue(any("日経平均 − TOPIX" in t for t in titles))   # 型に当てはまらない大きな資金の流れも拾う

    def test_quiet_market_has_few_rules(self):
        rows = base_rows()
        self.assertLessEqual(len(dd.rule_drivers(dd.features(rows), dd.signals(rows), 5)), 2)


class NumberCheckTest(unittest.TestCase):
    def test_scrub_drops_unknown_numbers(self):
        allowed = [1.23, 30.0, 4.85]
        dropped = []
        t = dd.scrub("テクノロジーは+1.23%上昇。PERは35倍で割高。10年債は30bp上昇。目標は7,500ドル。", allowed, dropped)
        self.assertIn("1.23%", t)
        self.assertIn("30bp", t)
        self.assertNotIn("35倍", t)           # データに無いPERは捨てる
        self.assertNotIn("7,500ドル", t)      # データに無い価格は捨てる
        self.assertEqual(len(dropped), 2)
        self.assertEqual(dd.bad_numbers("ふだんの1.2倍の動き", [1.23]), [])   # z値の倍率はデータにある

    def test_bp_matches_percent_points(self):
        self.assertEqual(dd.bad_numbers("利回りは4.85%", [4.85]), [])
        self.assertEqual(dd.bad_numbers("22bp低下", [22.0]), [])
        self.assertEqual(dd.bad_numbers("5ポイント", []), [])   # 小さな整数はよい
        self.assertEqual(dd.bad_numbers("18.9%下落", [1.0]), ["18.9%"])


def fake_ai(reviews_ok=False, fail=()):
    """役割ごとに決まった返事をするGemini。呼ばれた順を記録する"""
    calls = []

    def call(prompt, schema, label, models=None):
        calls.append(label)
        if any(f in label for f in fail):
            raise RuntimeError("Geminiの時間の上限(420秒)に達しました" if "上限" in fail else "HTTP 503")
        if "査読" in label:
            return json.dumps({"ok": reviews_ok, "issues": [] if reviews_ok else [{"where": "us", "problem": "逆の記述", "fix": "直す"}]})
        if "チーフ" in label or "改訂" in label:
            mk = {"direction": "下落", "summary": "金利の上昇で成長株が売られた。PERは99倍。", "causes": [
                {"title": "金利の上昇", "weight": 60, "explain": "10年債が30bp上昇し、不動産が売られた。", "evidence": ["^TNX", "XLRE", "bogus"]},
                {"title": "根拠の無い主因", "weight": 40, "explain": "株価は12,345ドルまで下がる。", "evidence": []}]}
            return json.dumps({"headline": "改訂版" if "改訂" in label else "初版", "us": mk, "jp": dict(mk, direction="上昇"),
                               "sectors": [{"name": "不動産", "why": "金利に敏感。"}], "debate": "弱気が優勢。",
                               "outlook_short": "条件つきで弱含み。", "outlook_mid": "金利しだい。",
                               "watch": [{"what": "CPI", "why": "金利の行方を決める。"}], "change": ["金利が下がれば見直す。"],
                               "confidence": "中", "lesson": "金利と成長株の関係を見る。",
                               "root_cause": {"summary": "金利の上昇で不動産が売られた。", "chain": [{"kind": "現象", "text": "不動産が下げた", "status": "推測"}],
                                              "why": [{"layer": l, "q": f"なぜ{l}?", "a": "10年債が30bp上昇した", "evidence": ["^TNX"], "status": "データで確認"}
                                                      for l in ("引き金", "仕組み", "土台", "環境")]}})
        return json.dumps({"view": f"{label}の結論。", "items": [
            {"title": "金利", "explain": "10年債が30bp上昇した。", "impact": "下落要因", "confidence": "高", "evidence": ["^TNX", "N1"]},
            {"title": "作り話", "explain": "売上が77.7%減った。", "impact": "下落要因", "evidence": []}], "watch": ["CPI"]})
    return call, calls


class AITest(unittest.TestCase):
    def setUp(self):
        self.rows = base_rows(**{"^TNX": yields(last_bp=(5, 30))})
        self.feat = dd.features(self.rows)
        self.sigs = dd.signals(self.rows)
        self.out = {"econ": {"ok": True, "headline": "金利上昇", "key_points": [{"text": "利回り上昇", "category": "金利"}]},
                    "major": {"ok": True, "items": []}, "econ_articles": [{"title": "Yields jump", "source": "CNBC"}]}

    def test_passes_chief_review_and_revision(self):
        call, calls = fake_ai(reviews_ok=False)
        with mock.patch.object(eb, "_call_gemini", call):
            r = dd.run_ai(self.feat, self.sigs, [], {}, self.out)
        self.assertEqual([c.split(":")[1] for c in calls[:5]], [x[1] for x in dd.ROLES] + [dd.FLOW[1], dd.BEAR[1]])
        self.assertEqual(calls[5:7], ["深掘り:" + dd.BULL[1], "深掘り:" + dd.STRAT[1]])
        self.assertEqual(calls[7:], ["深掘り:チーフ", "深掘り:査読", "深掘り:改訂"])
        self.assertTrue(r["ok"])
        c = r["chief"]
        self.assertEqual(c["headline"], "改訂版")                       # 査読の指摘で直した版を使う
        self.assertEqual(len(c["us"]["causes"]), 1)                     # 根拠の無い数字の主因は捨てる
        self.assertEqual(c["us"]["causes"][0]["weight"], 100)           # 残りで合計100に直す
        self.assertEqual(c["us"]["causes"][0]["evidence"], ["^TNX", "XLRE"])   # 知らない記号は外す
        self.assertEqual(len(r["passes"]["macro"]["items"]), 1)         # 作り話の数字は捨てる
        self.assertEqual(r["passes"]["macro"]["items"][0]["evidence"], ["^TNX", "N1"])
        self.assertGreaterEqual(len(r["dropped"]), 5)
        self.assertNotIn("99倍", c["us"]["summary"])

    def test_review_ok_skips_revision(self):
        call, calls = fake_ai(reviews_ok=True)
        with mock.patch.object(eb, "_call_gemini", call):
            r = dd.run_ai(self.feat, self.sigs, [], {}, self.out)
        self.assertNotIn("深掘り:改訂", calls)
        self.assertEqual(r["chief"]["headline"], "初版")

    def test_budget_exhausted_stops(self):
        call, calls = fake_ai(fail=("世界情勢", "上限"))
        with mock.patch.object(eb, "_call_gemini", call):
            r = dd.run_ai(self.feat, self.sigs, [], {}, self.out)
        self.assertFalse(r["ok"])                     # 2人分しかないので統合しない
        self.assertEqual(len(r["passes"]), 2)
        self.assertNotIn("深掘り:チーフ", calls)

    def test_one_failed_role_continues(self):
        call, calls = fake_ai(fail=("世界情勢",))
        with mock.patch.object(eb, "_call_gemini", call):
            r = dd.run_ai(self.feat, self.sigs, [], {}, self.out)
        self.assertTrue(r["ok"])
        self.assertEqual(len(r["passes"]), 6)   # 7人のうち1人が失敗
        self.assertEqual(len(r["errors"]), 1)


class PublishTest(unittest.TestCase):
    def test_history_and_write(self):
        rows = base_rows()
        prev = {"history": [{"date": "2026-10-01", "spy": 100, "us": "上昇"}, {"date": rows["SPY"][-1][0], "spy": 1, "us": "下落"}]}
        call, _ = fake_ai(reviews_ok=True)
        with mock.patch.object(eb, "_call_gemini", call), \
             mock.patch.object(dd, "expected_us_date", return_value=rows["SPY"][-1][0]), \
             mock.patch.object(eb, "_gh_get_file", return_value=("sha", json.dumps(prev).encode())), \
             mock.patch.object(eb, "_gh_put_file") as put, \
             mock.patch.object(eb, "datetime") as dt:
            dt.now.return_value = NOW
            self.assertTrue(dd.publish_analysis({}, None, fetch=fetcher(rows)))
        path, body, msg = put.call_args[0]
        self.assertEqual(path, "learn/data/analysis.json")
        d = json.loads(body.decode())
        self.assertEqual([h["date"] for h in d["history"]], ["2026-10-01", rows["SPY"][-1][0]])   # 同じ日は置き換え
        self.assertEqual(d["history"][-1]["us"], "下落")
        self.assertEqual(d["history"][-1]["headline"], "初版")
        self.assertTrue(d["ai"]["ok"])
        self.assertIn("SPY", d["features"])
        self.assertTrue(d["quality"]["complete"])
        self.assertIsNotNone(d["contrib"]["us"])        # 主力銘柄の寄与
        self.assertEqual(d["contrib"]["jp"]["index"], "^N225")

    def test_same_us_day_reuses_ai_without_calling(self):
        """夕方の更新(米国の取引日が朝と同じ)はAIを動かさず、朝の見解を残す(Geminiの1日の枠を翌朝に回す)"""
        rows = base_rows()
        day = rows["SPY"][-1][0]
        prev = {"updated": "2026-11-27T08:00+09:00", "asof": {"us": day, "jp": "2026-11-26"},
                "ai": {"ok": True, "chief": {"headline": "朝の見立て", "us": {"direction": "上昇"}, "jp": {"direction": "上昇"},
                                              "outlook_short": ""}}}
        call = mock.Mock(side_effect=AssertionError("AIを呼んではいけない"))
        with mock.patch.object(eb, "_call_gemini", call), \
             mock.patch.object(dd, "expected_us_date", return_value=day), \
             mock.patch.object(eb, "_gh_get_file", return_value=("sha", json.dumps(prev).encode())), \
             mock.patch.object(eb, "_gh_put_file") as put, \
             mock.patch.object(eb, "datetime") as dt:
            dt.now.return_value = NOW
            self.assertTrue(dd.publish_analysis({}, None, fetch=fetcher(rows), prev=prev))
        # 7人の分析・チーフは呼ばない。日本の終値が新しい時だけ、夕方の日本の更新を1回試す(2026-12-17)。ここでは失敗して朝の見解のまま
        self.assertLessEqual(call.call_count, 2)   # 1回(モデル2つまで)
        d = json.loads(put.call_args[0][1].decode())
        self.assertEqual(d["ai"]["chief"]["headline"], "朝の見立て")
        self.assertIn("翌朝", d["ai"]["reuse_reason"])

    def test_not_enough_data(self):
        with mock.patch.object(eb, "_gh_put_file") as put:
            self.assertFalse(dd.publish_analysis({}, None, fetch=lambda s: (_ for _ in ()).throw(OSError("x"))))
            put.assert_not_called()

    def test_gemini_budget_reset(self):
        eb._GEMINI_CLOCK["start"] = 0.0
        old = eb.GEMINI_BUDGET
        try:
            eb._gemini_reset(123)
            self.assertEqual(eb.GEMINI_BUDGET, 123)
            self.assertIsNone(eb._GEMINI_CLOCK["start"])
        finally:
            eb.GEMINI_BUDGET = old



class AccuracyTest(unittest.TestCase):
    """2026-11-26 に実データで見つかった問題が直っていること"""

    def chart(self, sym, bars, itype="ETF", off=-18000, reg=None):
        return {"meta": {"symbol": sym, "gmtoffset": off, "instrumentType": itype, "currentTradingPeriod": {"regular": reg or {}}},
                "timestamp": [t for t, _, _ in bars],
                "indicators": {"quote": [{"close": [c for _, c, _ in bars]}], "adjclose": [{"adjclose": [a for _, _, a in bars]}]}}

    def test_split_glitch_is_dropped(self):
        # 1306.T: 分割の調整が2日だけ二重にかかり、値が1/10になっていた
        base = int(datetime(2026, 3, 20, tzinfo=eb.JST).timestamp())
        vals = [383.6, 382.6, 382.7, 37.64, 37.14, 389.2, 383.0, 386.6]
        bars = [(base + i * 86400, v, v) for i, v in enumerate(vals)]
        ret, close = dd.parse_chart(self.chart("1306.T", bars, off=32400), "1306.T", now=datetime(2026, 4, 5, tzinfo=eb.JST))
        self.assertEqual([v for _, v in ret], [383.6, 382.6, 382.7, 389.2, 383.0, 386.6])
        self.assertEqual(len(close), 6)

    def test_dividend_adjusted_returns_but_real_close(self):
        base = int(datetime(2026, 11, 2, 14, 30, tzinfo=eb.timezone.utc).timestamp())
        bars = [(base, 77.0, 76.6), (base + 86400, 76.6, 76.6)]   # 配当落ちで0.4下がった日
        ret, close = dd.parse_chart(self.chart("HYG", bars), "HYG", now=datetime(2026, 11, 5, tzinfo=eb.timezone.utc))
        self.assertAlmostEqual(ret[-1][1] / ret[0][1] - 1, 0.0)    # 騰落は配当込みで0
        self.assertEqual(close[-1][1], 76.6)                         # 表示は実際の終値

    def test_futures_session_dates(self):
        # 原油: 11/25の取引の終値(米東部00:00の足)と、11/25夕方から始まった11/26の取引の途中の値
        t25 = int(datetime(2026, 11, 25, 5, 0, tzinfo=eb.timezone.utc).timestamp())
        t_live = int(datetime(2026, 11, 26, 4, 50, tzinfo=eb.timezone.utc).timestamp())
        ret, _ = dd.parse_chart(self.chart("CL=F", [(t25 - 86400, 82.05, 82.05), (t25, 83.68, 83.68), (t_live, 84.44, 84.44)], "FUTURE"),
                                "CL=F", now=datetime(2026, 11, 26, 5, 0, tzinfo=eb.timezone.utc))
        self.assertEqual(dict(ret)["2026-11-25"], 83.68)     # 途中の値で上書きされない
        self.assertEqual(ret[-1][0], "2026-11-26")           # 途中の値は翌日の取引として分ける(fetch_allで捨てる)

    def test_nyse_calendar(self):
        self.assertIn(date(2026, 11, 26), dd.nyse_holidays(2026))   # 感謝祭
        self.assertIn(date(2026, 4, 3), dd.nyse_holidays(2026))     # 聖金曜日
        self.assertIn(date(2026, 7, 3), dd.nyse_holidays(2026))     # 独立記念日(土曜)の振替
        utc = eb.timezone.utc
        # 感謝祭の翌朝(日本時間11/27 8時)に終値があるべき日は11/25
        self.assertEqual(dd.expected_us_date(datetime(2026, 11, 26, 23, 0, tzinfo=utc)), "2026-11-25")
        # 普通の平日の朝(日本時間火曜8時 = 米東部月曜18時/19時)は月曜
        self.assertEqual(dd.expected_us_date(datetime(2026, 11, 23, 23, 0, tzinfo=utc)), "2026-11-23")
        # 引けの前(米東部15時)は前の取引日
        self.assertEqual(dd.expected_us_date(datetime(2026, 11, 23, 20, 0, tzinfo=utc)), "2026-11-20")

    def test_foreign_holiday_is_not_incomplete(self):
        """12/24: ドイツの休場で「データが揃っていない」とし、取り直しで更新も7分遅れた"""
        rows = base_rows()
        rows["^GDAXI"] = rows["^GDAXI"][:-1]
        sleeps = []
        with mock.patch.object(dd, "expected_us_date", return_value=rows["SPY"][-1][0]):
            f = dd.fetch_all(fetch=fetcher(rows), waits=(1, 2), sleep=sleeps.append)
        self.assertEqual(sleeps, [])
        self.assertTrue(f["quality"]["complete"], f["quality"])
        self.assertIn("^GDAXI", f["quality"]["stale"])   # 古い印は残す

    def test_late_symbol_is_retried_then_flagged(self):
        rows = base_rows()
        last = rows["SPY"][-1][0]
        late = {"XLK": rows["XLK"][:-1]}
        calls = []

        def fetch(s):
            calls.append(s)
            r = late.get(s, rows[s])
            return r, r
        sleeps = []
        with mock.patch.object(dd, "expected_us_date", return_value=last):
            f = dd.fetch_all(fetch=fetch, waits=(1, 2), sleep=sleeps.append)
        self.assertEqual(sleeps, [1, 2])                      # 遅れた銘柄を時間をおいて2回取り直した
        self.assertEqual(calls.count("XLK"), 3)
        self.assertIn("XLK", f["quality"]["stale"])
        feat = dd.features(f["rows"], f["close"], f["quality"]["stale"])
        self.assertTrue(feat["XLK"]["stale"])
        self.assertIsNone(feat["XLK"]["c1"])                  # 古い日の動きを今日の動きとして出さない

    def test_us_series_cut_at_us_trading_day(self):
        rows = base_rows()
        last = rows["SPY"][-1][0]
        rows["CL=F"] = rows["CL=F"] + [("2099-01-01", 1.0)]  # 翌日の取引の途中の値
        with mock.patch.object(dd, "expected_us_date", return_value=last):
            f = dd.fetch_all(fetch=fetcher(rows), waits=())
        self.assertEqual(f["rows"]["CL=F"][-1][0], last)

    def test_cross_check_flags_mismatch(self):
        rows = base_rows()
        close = dict(rows)
        close["^GSPC"] = rows["SPY"][:-1] + [(rows["SPY"][-1][0], rows["SPY"][-2][1] * 1.05)]
        c = dd.cross_checks(rows, close)
        self.assertFalse(c[0]["ok"])

    def test_exdiv_adjusts_spy_return(self):
        rows = {"SPY": [("2026-12-16", 700.0), ("2026-12-17", 719.14), ("2026-12-18", 727.39)]}
        close = {"^GSPC": [("2026-12-17", 7196.6), ("2026-12-18", 7301.33)]}
        close["^GSPC"].insert(0, ("2026-12-16", 6966.7))
        dd.index_adjust(rows, close, dd.cross_checks(rows, close))
        r = rows["SPY"]
        self.assertAlmostEqual((r[-1][1] / r[-2][1] - 1) * 100, 1.46, places=2)
        self.assertEqual(r[-1][1], 727.39)   # その日の値はそのまま

    def test_spy_follows_index_on_ordinary_days(self):
        """12/21: SPY +0.56% / 指数 +0.66%。分析の文と画面の数字をそろえる"""
        from datetime import date, timedelta
        ds = [(date(2026, 8, 1) + timedelta(days=i)).isoformat() for i in range(100)]
        ix = [(d, 7000.0 + i * 3) for i, d in enumerate(ds)]
        spy = [(d, v / 10 * (1.001 if i % 2 else 1)) for i, (d, v) in enumerate(ix)]
        rows, ok = {"SPY": list(spy)}, [{"name": "S&P 500 ETF(SPY)とS&P 500指数", "date": ds[-1], "a": 0.1, "b": 0.04, "ok": True}]
        dd.index_adjust(rows, {"^GSPC": ix[10:]}, ok)   # 古い10日は指数が無い
        r = rows["SPY"]
        self.assertEqual(len(r), 100)
        self.assertEqual(r[-1], spy[-1])
        for n in (99, 95, 11):
            self.assertAlmostEqual(r[n][1] / r[n - 1][1], ix[n][1] / ix[n - 1][1], places=9)
        self.assertLess(abs(r[10][1] / r[9][1] - 1), 0.002)   # つぎ目で偽の騰落が出ない
        for bad in ([{**ok[0], "ok": False}], []):            # 照合が不合格・無い時は触らない
            rows = {"SPY": list(spy)}
            dd.index_adjust(rows, {"^GSPC": ix}, bad)
            self.assertEqual(rows["SPY"], spy)
        rows = {"SPY": list(spy)}
        dd.index_adjust(rows, {"^GSPC": ix[:-1]}, ok)         # 指数の最後の日が遅れている
        self.assertEqual(rows["SPY"], spy)

    def test_cross_check_allows_spy_ex_dividend_day(self):
        # 2026-12-18(12月の第3金曜日): SPY +1.15% / 指数 +1.46% は配当落ちの分
        rows = {"SPY": [("2026-12-17", 719.14), ("2026-12-18", 727.39)]}
        close = {"^GSPC": [("2026-12-17", 7196.6), ("2026-12-18", 7301.33)]}
        c = dd.cross_checks(rows, close)[0]
        self.assertTrue(c["ok"])
        self.assertIn("配当落ち", c["note"])
        # 配当落ちでない日・向きが逆・差が大きすぎる時は今まで通り食い違いにする
        rows2 = {"SPY": [("2026-12-16", 719.14), ("2026-12-17", 727.39)]}
        close2 = {"^GSPC": [("2026-12-16", 7196.6), ("2026-12-17", 7301.33)]}
        self.assertFalse(dd.cross_checks(rows2, close2)[0]["ok"])
        close3 = {"^GSPC": [("2026-12-17", 7196.6), ("2026-12-18", 7350.0)]}
        self.assertFalse(dd.cross_checks(rows, close3)[0]["ok"])
        self.assertTrue(dd.spy_ex_div_day("2027-03-19"))
        self.assertFalse(dd.spy_ex_div_day("2027-03-12"))


class HeavyAndMoversTest(unittest.TestCase):
    def test_contribution_names_the_driver(self):
        rows = base_rows(**{"8035.T": series(last=(1, -0.12), phase=40), "^N225": series(last=(1, -0.03), phase=41)})
        c = dd.contributions(rows, "^N225", "1306.T", dd.HEAVY_JP)
        self.assertEqual(c["d1"]["items"][0]["sym"], "8035.T")
        self.assertTrue(all(x["weight"] >= 0 for x in c["d1"]["items"]))   # マイナスの重みは使わない

    def test_movers_filter_large_today(self):
        t = int(datetime(2026, 11, 25, 21, 0, tzinfo=eb.timezone.utc).timestamp())
        old = t - 3 * 86400
        quotes = [
            {"symbol": "MU", "marketCap": 6.8e11, "regularMarketChangePercent": -4.6, "regularMarketTime": t, "shortName": "Micron"},
            {"symbol": "TINY", "marketCap": 2e9, "regularMarketChangePercent": 30.0, "regularMarketTime": t},       # 小型株は外す
            {"symbol": "OLD", "marketCap": 9e11, "regularMarketChangePercent": -9.0, "regularMarketTime": old},     # 古い日は外す
            {"symbol": "ADI", "marketCap": 1.6e11, "regularMarketChangePercent": 6.4, "regularMarketTime": t, "earningsTimestamp": t - 3600},
            {"symbol": "FLAT", "marketCap": 9e11, "regularMarketChangePercent": 0.5, "regularMarketTime": t},      # 動きが小さい
        ]
        mv, err = dd.fetch_movers("2026-11-25", get=lambda u: {"finance": {"result": [{"quotes": quotes if "gainers" in u else []}]}})
        self.assertEqual([m["sym"] for m in mv], ["ADI", "MU"])
        self.assertTrue(mv[0]["earnings"])
        self.assertEqual(err, [])



class LearnOnlyTest(unittest.TestCase):
    def test_learn_only_does_not_post(self):
        env = {k: "x" for k in eb._REQUIRED_ENV}
        env["LEARN_ONLY"] = "true"
        calls = []
        with mock.patch.dict(os.environ, env), \
             mock.patch.object(eb, "fetch_rss", lambda: []), \
             mock.patch.object(eb, "fetch_news", lambda rss=(): []), \
             mock.patch.object(eb, "fetch_major_news", lambda rss=(): []), \
             mock.patch.object(eb, "publish_market_json", side_effect=lambda e: calls.append("market") or {"series": {}}), \
             mock.patch.object(dd, "publish_analysis", side_effect=lambda o, m: calls.append(("deep", sorted(o))) or True), \
             mock.patch.object(eb, "publish_to_github_pages", side_effect=AssertionError("公開しない")), \
             mock.patch.object(eb, "post_to_slack", side_effect=AssertionError("投稿しない")), \
             mock.patch.object(eb, "record_posted", side_effect=AssertionError("記録しない")):
            eb.main()
        self.assertEqual(calls[0], "market")
        self.assertEqual(calls[1][0], "deep")



class StripCodesTest(unittest.TestCase):
    def test_codes_removed_from_prose(self):
        t = dd.strip_codes("懸念（N10, N24）でエヌビディア（NVDA）と半導体(SMH)が下落。スプレッド（BAMLH0A0HYM2）。銀行（1631.T）。外需株（jp_ext）。")
        self.assertEqual(t, "懸念でエヌビディアと半導体が下落。スプレッド。銀行。外需株。")

    def test_bare_codes_become_names(self):
        with mock.patch.dict(dd.CODE_NAMES, {"XLK": "テクノロジー", "SMH": "半導体", "NVDA": "エヌビディア"}, clear=True):
            t = dd.strip_codes("集中（XLK, SMHの下落、NVDAなどの寄与）と摩擦（N4, N18, 外需の劣後）")
        self.assertEqual(t, "集中（テクノロジー, 半導体の下落、エヌビディアなどの寄与）と摩擦（外需の劣後）")

    def test_signal_ids_become_names_and_words_kept(self):
        self.assertIn("「均等加重 − 時価総額加重」", dd.strip_codes("breadth が改善"))
        # 角括弧の出典(2026-12-22: 「4日続伸となった []」「[日経平均, ]」が残った)
        t = dd.strip_codes("続伸となった [N3, N5]。堅調だった [^N225, N5]。支えた [1624.T, N7]。下落した［N2］。政治적規制。")
        self.assertNotIn("[", t)
        self.assertNotIn("［", t)
        self.assertIn("続伸となった。", t)
        self.assertIn("政治的規制", t)
        self.assertEqual(dd.strip_codes("PER（株価収益率）は高い。"), "PER（株価収益率）は高い。")



class AskRetryTest(unittest.TestCase):
    def test_retries_once_on_unreadable_json(self):
        replies = iter(['{"ok": true, "issues": [{"problem": "途中で切れ', '{"ok": true, "issues": []}'])
        with mock.patch.object(eb, "_call_gemini", lambda *a, **k: next(replies)):
            self.assertEqual(dd._ask("p", None, "深掘り:査読"), {"ok": True, "issues": []})

    def test_gives_up_after_two(self):
        with mock.patch.object(eb, "_call_gemini", lambda *a, **k: "読めない"):
            with self.assertRaises(ValueError):
                dd._ask("p", None, "深掘り:査読")



class FactsTest(unittest.TestCase):
    def test_direction_words(self):
        feat = {"^TNX": {"date": "2026-11-25", "c1": -6.0, "c5": -22.0, "unit": "bp"},
                "JPY=X": {"date": "2026-11-25", "c1": -0.06, "c5": 0.4, "unit": "%"},
                "SPY": {"date": "2026-11-25", "c1": -0.29, "c5": 1.2, "unit": "%"}}
        t = dd.facts(feat)
        self.assertIn("米10年債利回り(2026-11-25): 1日 -6bp(低下)、5日 -22bp(低下)", t)
        self.assertIn("1日 -0.06%(ほぼ横ばい)、5日 +0.40%(円安)", t)
        self.assertIn("1日 -0.29%(下落)", t)



class StructureTest(unittest.TestCase):
    def test_clean_chain_downgrades_unsupported_status(self):
        dropped = []
        ch = dd.clean_chain([
            {"kind": "現象", "text": "半導体株が急落した。", "evidence": ["SMH"], "status": "データで確認"},
            {"kind": "きっかけ", "text": "AI投資の採算への疑問が報じられた。", "evidence": [], "status": "ニュースで確認"},
            {"kind": "下地", "text": "先導役は高値まで98%上げていた。", "evidence": ["SMH"], "status": "データで確認"},
            {"kind": "謎", "text": "持ち高が偏っていた。", "evidence": ["N3"], "status": "データで確認"},
        ], [98.0], {"SMH"}, dropped)
        self.assertEqual([c["status"] for c in ch], ["データで確認", "推測", "データで確認", "推測"])
        self.assertEqual(ch[3]["kind"], "下地")          # 知らない段の種類は「下地」に

    def test_move_types_unwind_and_risk_off(self):
        rows = base_rows(**{"SPY": series(last=(5, -0.04)), "SMH": series(last=(5, -0.15)), "TLT": series(last=(5, 0.03)),
                            "^TNX": yields(last_bp=(5, -25)), "HYG": series(last=(5, -0.03))})
        feat = dd.features(rows)
        sigs = dd.signals(rows)
        st = dd.structure(rows, feat, sigs)
        types = {t["type"]: t for t in st["types"]}
        self.assertIn("成長不安・リスク回避", types)
        self.assertIn("過熱の巻き戻し(ポジション解消)", types)
        self.assertEqual(sum(t["share"] for t in st["types"]), 100)
        txt = dd.structure_text(st)
        self.assertIn("動きの型", txt)
        self.assertIn("セクターどうしの相関", txt)



class MoveTypeScenarioTest(unittest.TestCase):
    """空想の相場(2026-11-30): 上げの日を下げの型と取り違えない、平穏な日に型を言い切らない、信用の指標が金利に引きずられない"""
    def types(self, **over):
        rows = base_rows(**over)
        feat = dd.features(rows)
        sigs = dd.signals(rows)
        return {t["type"]: t for t in dd.structure(rows, feat, sigs)["types"]}, sigs

    def test_rate_cut_rally_is_not_growth_scare(self):
        ty, sigs = self.types(**{"SPY": series(last=(5, 0.04)), "^TNX": yields(last_bp=(5, -35)), "TLT": series(last=(5, 0.05)),
                                 "IEI": series(last=(5, 0.012), phase=5), "HYG": series(last=(5, 0.012), phase=7),
                                 "XLRE": series(last=(5, 0.07)), "XLU": series(last=(5, 0.065), phase=3), "IWM": series(last=(5, 0.06))})
        self.assertIn("金利低下・緩和期待の上昇", ty)
        self.assertNotIn("成長不安・リスク回避", ty)
        credit = next(x for x in sigs if x["id"] == "credit")
        self.assertGreater(credit["z5"], -1)    # 長期国債(TLT)の上げに引きずられて「信用不安」にならない
        self.assertIn("米中期国債", credit["name"])

    def test_quiet_market_has_no_type(self):
        ty, _ = self.types()
        self.assertEqual(list(ty), [dd.QUIET_TYPE])
        self.assertIn("証拠がそろっていない", ty[dd.QUIET_TYPE]["evidence"][0])

    def test_rate_shock_still_detected(self):
        ty, _ = self.types(**{"SPY": series(last=(5, -0.04)), "^TNX": yields(last_bp=(5, 40)), "TLT": series(last=(5, -0.05)),
                              "XLRE": series(last=(5, -0.08)), "XLU": series(last=(5, -0.07), phase=3)})
        top = max(ty.values(), key=lambda t: t["share"])
        self.assertEqual(top["type"], "金利ショック")
        self.assertIn("score", top)

    def test_rebound_after_selloff(self):
        spy = series(last=(20, -0.07))
        for i in range(len(spy) - 5, len(spy)):   # 15日で約7%下げた後、5日で約2%戻す
            spy[i] = (spy[i][0], spy[i - 1][1] * 1.004)
        ty, _ = self.types(**{"SPY": spy, "^VIX": series(last=(5, -0.3), phase=2)})
        top = max(ty.values(), key=lambda t: t["share"])
        self.assertEqual(top["type"], "下げの後の反発(恐怖の後退)")
        self.assertNotIn("成長不安・リスク回避", ty)

    def test_bond_rally_on_up_day_is_not_flight(self):
        st = {"havens": {"TLT": {"c5": 3.0}}, "spy_c5": 2.5}
        self.assertFalse(any("TLT" in e for _, _, e in dd.chain_material(st)))
        st["spy_c5"] = -2.5
        self.assertTrue(any("TLT" in e for _, _, e in dd.chain_material(st)))


class FactsTest(unittest.TestCase):
    def test_tiny_yield_move_is_flat(self):
        feat = {"^TNX": {"sym": "^TNX", "date": "2026-11-30", "c1": -1.3, "c5": 1.1, "sd": 5.0},
                "SPY": {"sym": "SPY", "date": "2026-11-30", "c1": 0.63, "c5": 6.25, "sd": 1.0}}
        txt = dd.facts(feat)
        self.assertIn("5日 +1bp(ほぼ横ばい)", txt)
        self.assertIn("1日 -1bp(ほぼ横ばい)", txt)
        self.assertIn("5日 +6.25%(上昇)", txt)
        feat["^TNX"]["c5"] = 12.0
        self.assertIn("5日 +12bp(上昇)", dd.facts(feat))


class DepthGuardTest(unittest.TestCase):
    def test_vague_steps_become_guess(self):
        ch = dd.clean_chain([{"kind": "下地", "text": "AIブームへの過度な期待があった。", "evidence": ["SMH"], "status": "データで確認"},
                             {"kind": "下地", "text": "半導体は高値まで98%上げていた。", "evidence": ["SMH"], "status": "データで確認"}],
                            [98.0], {"SMH"}, [])
        self.assertEqual([c["status"] for c in ch], ["推測", "データで確認"])

    def test_rule_conflict_sentence_dropped(self):
        with mock.patch.dict(dd.RULE_POS, {"S&P 500": 100, "日経平均": 100}, clear=True):
            dropped = []
            t = dd.scrub("S&P 500は200日線を下回り、待機シグナルが点灯しています。月末に待機に変わる可能性があります。", [200.0], dropped)
            self.assertEqual(t, "月末に待機に変わる可能性があります。")
            self.assertTrue(dropped[0].startswith("規則の判定と食い違う"))

    def test_chain_material_uses_numbers(self):
        st = {"leaders": [{"sym": "SMH", "name": "半導体", "run_to_high": 97.8, "from_high": -36.8}],
              "corr": {"us_20": 0.51, "us_prev": 0.15, "jp_20": 0.54, "jp_prev": 0.29},
              "vol": {"spy_rv20": 31.6, "spy_rv120": 16.8}, "crosses": {"SPY": [{"ma": 200, "dir": "下抜け", "date": "2026-11-19"}]},
              "havens": {"GC=F": {"c20": -12.73}, "TLT": {"c5": 2.52}}, "spy_c5": -4.1}
        cm = dd.chain_material(st)
        txt = " ".join(t for _, t, _ in cm)
        for want in ("+98%", "0.15→0.51", "16.8%→31.6%", "200日線", "-12.73%", "+2.52%"):
            self.assertIn(want, txt)



class RateLimitTest(unittest.TestCase):
    def test_retry_delay_parsed(self):
        import io
        import urllib.error
        body = b'{"error": {"code": 429, "details": [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "41s"}]}}'
        e = urllib.error.HTTPError("u", 429, "Too Many", {}, io.BytesIO(body))
        self.assertEqual(eb._retry_delay(e), 43)
        self.assertEqual(eb._retry_delay(urllib.error.HTTPError("u", 429, "x", {}, io.BytesIO(b"{}"))), 0)

    def test_429_skips_rest_and_goes_to_chief(self):
        rows = base_rows()
        feat, sigs = dd.features(rows), dd.signals(rows)
        call, calls = fake_ai(reviews_ok=True, fail=(dd.FLOW[1],))
        def call429(prompt, schema, label, models=None):
            if dd.FLOW[1] in label:
                calls.append(label)
                raise RuntimeError("全モデルで失敗しました(gemini-2.5-flash: HTTP 429 / gemini-2.5-flash-lite: HTTP 429)")
            return call(prompt, schema, label, models)
        with mock.patch.object(eb, "_call_gemini", call429), mock.patch.object(dd.time, "sleep") as sl:
            r = dd.run_ai(feat, sigs, [], {}, {})
        self.assertTrue(r["ok"])                          # チーフの統合はできた
        self.assertNotIn("深掘り:" + dd.BEAR[1], calls)   # 残りの役割は飛ばした
        self.assertIn("深掘り:チーフ", calls)
        sl.assert_called_with(60)



class DailyQuotaTest(unittest.TestCase):
    def test_per_day_quota_skips_model_without_waiting(self):
        import io
        import urllib.error
        calls, sleeps = [], []
        body = b'{"error": {"code": 429, "details": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}, {"retryDelay": "3600s"}]}}'

        def fake_urlopen(req, timeout=None):
            model = req.full_url.split("/models/")[1].split(":")[0]
            calls.append(model)
            if model == "gemini-2.5-flash":
                raise urllib.error.HTTPError(req.full_url, 429, "Too Many", {}, io.BytesIO(body))
            return io.BytesIO(json.dumps({"candidates": [{"content": {"parts": [{"text": "{}"}]}}]}).encode())
        eb._EXHAUSTED.clear()
        eb._gemini_reset(600)
        try:
            with mock.patch.object(eb.urllib.request, "urlopen", side_effect=lambda r, timeout=None: _Ctx(fake_urlopen(r))), \
                 mock.patch.object(eb.time, "sleep", side_effect=sleeps.append):
                eb._call_gemini("p", None, "t", models=["gemini-2.5-flash", "gemini-2.5-flash-lite"])
                eb._call_gemini("p", None, "t", models=["gemini-2.5-flash", "gemini-2.5-flash-lite"])
        finally:
            eb._EXHAUSTED.clear()
        self.assertEqual(sleeps, [])                                   # 1日の上限では待たない
        self.assertEqual(calls.count("gemini-2.5-flash"), 1)          # 2回目は上限のモデルを使わない
        self.assertEqual(calls.count("gemini-2.5-flash-lite"), 2)


class ReuseAndGapTest(unittest.TestCase):
    def test_reuse_only_same_trading_day(self):
        prev = {"updated": "2026-11-26T21:29+09:00", "asof": {"us": "2026-11-25", "jp": "2026-11-26"},
                "ai": {"ok": True, "chief": {"headline": "x"}}}
        res = {"asof": {"us": "2026-11-25", "jp": "2026-11-26"}, "ai": {"ok": False, "errors": ["1日の上限"]}}
        self.assertTrue(dd.reuse_ai(res, prev))
        self.assertEqual(res["ai"]["chief"]["headline"], "x")
        self.assertEqual(res["ai"]["reused_from"], "2026-11-26T21:29+09:00")
        again = {"asof": dict(res["asof"]), "ai": {"ok": False}}
        dd.reuse_ai(again, dict(res, updated="2026-11-27T10:08+09:00"))
        self.assertEqual(again["ai"]["reused_from"], "2026-11-26T21:29+09:00")   # 最初の時刻を保つ
        other = {"asof": {"us": "2026-11-27", "jp": "2026-11-27"}, "ai": {"ok": False}}
        self.assertFalse(dd.reuse_ai(other, prev))      # 米国の取引日が違えば使わない
        evening = {"asof": {"us": "2026-11-25", "jp": "2026-11-27"}, "ai": {"ok": False}}
        self.assertTrue(dd.reuse_ai(evening, prev))     # 夕方(日本だけ新しい)は朝の見解を残す
        self.assertEqual(evening["ai"]["reused_asof"]["jp"], "2026-11-26")
        ok = {"asof": dict(prev["asof"]), "ai": {"ok": True, "chief": {"headline": "new"}}}
        self.assertFalse(dd.reuse_ai(ok, prev))

    def test_fill_null_daily_bar_from_hourly(self):
        from datetime import datetime, timezone
        off = 9 * 3600
        def ts(d, h):
            return int(datetime.fromisoformat(f"{d}T{h:02d}:00:00+09:00").timestamp())
        daily = {"meta": {"gmtoffset": off}, "timestamp": [ts("2026-11-25", 9), ts("2026-11-26", 9), ts("2026-11-27", 9)],
                 "indicators": {"quote": [{"close": [57011.6, None, 57493.6]}]}}
        now = datetime(2026, 11, 27, 1, 0, tzinfo=timezone.utc)
        self.assertEqual(dd.null_days(daily, now), ["2026-11-26"])
        hourly = {"meta": {"gmtoffset": off}, "timestamp": [ts("2026-11-26", 9), ts("2026-11-26", 15)],
                  "indicators": {"quote": [{"close": [57990.5, 57440.4]}]}}
        rows, close = dd.fill_gaps([("2026-11-25", 28505.8)], [("2026-11-25", 57011.6)], ["2026-11-26"], hourly)
        self.assertEqual(close[-1], ("2026-11-26", 57440.4))   # その日の最後の1時間足
        self.assertAlmostEqual(rows[-1][1], 57440.4 * 0.5, places=3)


class _Ctx:
    def __init__(self, f):
        self.f = f

    def __enter__(self):
        return self.f

    def __exit__(self, *a):
        return False


if __name__ == "__main__":
    unittest.main()


class KeepDraftTest(unittest.TestCase):
    """2026-11-28: 改訂が主因と因果の段を空で返した。空になった所はチーフの案から戻す"""

    def test_keep_draft_fills_empty_parts(self):
        draft = {"us": {"summary": "米", "causes": [{"title": "A"}]}, "jp": {"causes": [{"title": "B"}]},
                 "root_cause": {"summary": "根本", "chain": [{"kind": "現象"}]}, "sectors": [{"name": "X"}]}
        rev = {"us": {"summary": "米2", "causes": []}, "jp": {"causes": [{"title": "B2"}]},
               "root_cause": {"summary": "根本2", "chain": []}, "sectors": []}
        out = dd.keep_draft(rev, draft)
        self.assertEqual(out["us"], {"summary": "米2", "causes": [{"title": "A"}]})
        self.assertEqual(out["jp"]["causes"], [{"title": "B2"}])               # 改訂の中身があればそちら
        self.assertEqual(out["root_cause"], {"summary": "根本2", "chain": [{"kind": "現象"}]})
        self.assertEqual(out["sectors"], [{"name": "X"}])
        self.assertEqual(dd.empty_parts(out), [])
        self.assertEqual(dd.empty_parts(rev), ["us", "root_cause"])

    def test_schemas_have_valid_shape(self):
        """2026-11-30: forecast・continuity が properties の外に出ていて、Gemini にスキーマを拒否されていた。
        OBJECT は type・properties・required(と nullable など)だけを持ち、required の名前はすべて properties にあること"""
        def walk(x, path):
            if isinstance(x, dict) and x.get("type") == "OBJECT":
                extra = set(x) - {"type", "properties", "required", "nullable", "description"}
                self.assertFalse(extra, f"{path}: properties の外のキー {extra}")
                for r in x.get("required", []):
                    self.assertIn(r, x["properties"], f"{path}: required の {r} が properties に無い")
                for k, v in x["properties"].items():
                    walk(v, path + "." + k)
            elif isinstance(x, dict) and x.get("type") == "ARRAY":
                walk(x.get("items"), path + "[]")
        for name in ("CHIEF_SCHEMA", "REVIEW_SCHEMA", "ANALYST_SCHEMA", "FLOW_VIEW_SCHEMA"):
            walk(getattr(dd, name), name)
        self.assertIn("forecast", dd.CHIEF_SCHEMA["properties"])
        self.assertIn("continuity", dd.CHIEF_SCHEMA["properties"])

    def test_chief_schema_is_light(self):
        """2026-11-28: チーフのスキーマが拒否(HTTP 400)された。入れ子の列挙とminItemsを使わない"""
        txt = json.dumps(dd.CHIEF_SCHEMA["properties"]["us"], ensure_ascii=False)
        self.assertNotIn("minItems", json.dumps(dd.CHIEF_SCHEMA))
        self.assertNotIn('"enum": ["現象"', txt)


class FlowViewsTest(unittest.TestCase):
    """需給のデータごとの読み方と3つの立場の意見"""

    def test_clean_flow_views_scrubs_and_keeps_blocks(self):
        dropped = []
        v = {"options": {"read": "VIXは高い。", "analyst": "A", "trader": "T", "investor": "I"}, "cot": "壊れた値", "bad": {"read": "x"}}
        out = dd.clean_flow_views(v, {"pct": [], "num": []}, dropped)
        self.assertEqual(set(out), {"options"})
        self.assertEqual(out["options"]["trader"], "T")
        self.assertEqual(set(dd.FLOW_VIEW_SCHEMA["required"]), set(dd.FLOW_BLOCKS))
        self.assertIn("プロのトレーダー", dd._flow_view_prompt("■オプション市場\nVIX 23.81", {"headline": "見出し"}))


class VerifyTest(unittest.TestCase):
    """2026-12-11 上昇要因・下落要因の裏取り: データと逆の方向の記述は、査読が問題なしでも改訂させる"""
    def setUp(self):
        _VC.stop()
        self.rows = base_rows()
        self.feat = dd.features(self.rows)
        self.sigs = dd.signals(self.rows)

    def tearDown(self):
        _VC.start()

    def test_contradiction_forces_revision_and_grades(self):
        call, calls = fake_ai(reviews_ok=True)
        with mock.patch.object(eb, "_call_gemini", call):
            r = dd.run_ai(self.feat, self.sigs, [], {}, {"econ": {}, "major": {}})
        self.assertIn("深掘り:改訂", calls)                # 利回りは低下なのに「金利の上昇」
        self.assertGreater(r["verify"]["before"], 0)
        c = r["chief"]["us"]["causes"][0]
        self.assertEqual(c["check"]["verdict"], "データと食い違い")   # 改訂の後も直っていなければ、そう記録する
        self.assertTrue(c["check"]["notes"])

    def test_policy_stance_and_streak(self):
        """12/24: 利上げの2週間後、利回りも上がっているのに米国株高を「利下げ期待」と書いた。12/23夕方: 2日続落を「4営業日連続の続落」と書いた"""
        import verify as V
        from datetime import date
        feat = {"^TNX": {"date": "2026-12-23", "c1": 1.7, "c5": 13.3, "sd": 5.6}, "^N225": {"recent": [["a", 1.58], ["b", -0.64], ["c", -1.39]]}}
        hike = {"lo": 4.0, "hi": 4.25, "changed": "2026-12-10", "delta": 0.25}
        self.addCleanup(lambda: (V.POLICY.clear(), V.STREAK.clear()))
        V.set_context(feat, hike, date(2026, 12, 24))
        bad = "インフレ指標の落ち着きを受けてFRBの利下げ期待が強まった"
        self.assertTrue(V.cut_conflict(bad))
        for ok in ("FRBの利下げ期待が後退し、長期金利が上昇した", "原油安で追加の利上げへの警戒が和らいだ", "需給の緩和観測が意識された"):
            self.assertFalse(V.cut_conflict(ok), ok)
        self.assertEqual([f["where"] for f in V.check_policy({"us": {"summary": bad + "。"}})], ["米国の要約"])
        dropped = []
        self.assertEqual(dd.scrub(bad + "。エヌビディアが反発した。", set(), dropped), "エヌビディアが反発した。")
        self.assertEqual(len(dropped), 1)
        self.assertIn("利上げの局面", dd.facts(feat | {"^N225": {"date": "2026-12-23", "c1": -1.39}}))
        self.assertEqual(V.fix_streak("米国株安を受け、日経平均は4営業日連続の続落となった。"), "米国株安を受け、日経平均は2日続落となった。")
        self.assertEqual(V.fix_streak("日経平均は下げ、S&P 500は5日続落した"), "日経平均は下げ、S&P 500は5日続落した")
        V.set_context({"^TNX": {"c1": -9, "c5": -20, "sd": 5.6}}, hike, date(2026, 12, 24))
        self.assertFalse(V.cut_conflict(bad))   # 利回りが実際に下がっていれば、市場の期待として書いてよい
        V.set_context(feat, dict(hike, delta=-0.25), date(2026, 12, 24))
        self.assertFalse(V.cut_conflict(bad))

    def test_first_day_reversal_is_not_streak(self):
        """12/25: 日経平均が3日ぶりに反発した日に「日米株は揃って続伸」と書いた"""
        import verify as V
        from datetime import date
        self.addCleanup(lambda: (V.POLICY.clear(), V.STREAK.clear()))
        V.set_context({"^N225": {"recent": [["a", -0.6], ["b", -1.4], ["c", 0.7]]}}, None, date(2026, 12, 25))
        self.assertEqual(V.fix_streak("日米株は揃って続伸"), "日米株は揃って上昇")
        self.assertEqual(V.fix_streak("日経平均は続伸、S&P 500は続伸"), "日経平均は反発、S&P 500は続伸")

    def test_prior_us_sector_direction(self):
        """12/23: 日本の要約に、前の米国(-0.99%)の「半導体関連の堅調さ」と書いた"""
        import verify as V
        feat = {"^N225": {"date": "2026-12-22", "c1": -0.69, "c5": 4.8}, "SMH": {"recent": [["2026-12-21", -0.99], ["2026-12-22", -4.74]]},
                "XLK": {"recent": [["2026-12-21", 0.1], ["2026-12-22", -2.28]]}}
        bad = "米国の取引における半導体関連の堅調さを引き継いだ。"
        c = {"jp": {"summary": bad + "東京エレクトロンなどに売りが出た。", "causes": [{"title": "米半導体株安の波及", "explain": "米国の半導体株安が重荷になった。"}]}}
        self.assertEqual([f["claim"] for f in V.check(c, feat)], ["前の米国の半導体が上昇"])
        self.assertEqual(V.drop_prior_us(c, feat), [bad])
        self.assertEqual((c["jp"]["summary"], V.check(c, feat)), ("東京エレクトロンなどに売りが出た。", []))
        self.assertEqual(V.check_prior_us("米国のハイテク株の下落と半導体の売り", {**feat, "SMH": {"recent": [["2026-12-21", -2]]}}, ""), [])

    def test_headline_checked_against_the_day(self):
        import verify as V
        f = {"SPY": {"c1": -2.9, "c5": -4.8, "sd": 1.2}, "^N225": {"c1": 0.77, "c5": -2.9, "sd": 1.9}}
        fl = V.check({"headline": "AI懸念で米日株は大幅下落"}, f)
        self.assertEqual([x["claim"] for x in fl], ["日経平均が下落"])
        self.assertEqual(V.check({"headline": "米国株は大幅下落、日本株は反発"}, f), [])
        # 別の期間の話・一般論・「の」が続く別のもの、は照らさない
        self.assertEqual(V.check({"us": {"summary": "S&P 500は約15日で4%上げた後、S&P 500の変動率が上昇した。"}}, f), [])
        g = {"^TNX": {"c1": -4, "c5": -15, "sd": 6}, "JPY=X": {"c1": 0.3, "c5": 0.5, "sd": 0.5}}
        self.assertEqual(V.check({"us": {"summary": "銀行株は金利上昇局面で有利。円高による業績の悪化懸念。"}}, g), [])
        self.assertEqual([x["claim"] for x in V.check({"us": {"summary": "長期金利が上昇し、円高が進んだ。"}}, g)], ["金利上昇", "円高"])

    def test_table_shows_news_text_and_moves(self):
        import verify as V
        f = {"SMH": {"name": "半導体", "c1": -5.1, "c5": -11.9, "sd": 2}}
        ch = {"us": {"causes": [{"title": "半導体の売り", "weight": 60, "evidence": ["SMH", "N4", "N9"]}]}}
        t = V.table(ch, f, "N4 (Reuters, 2026-12-10) Wall St tumbles as AI fears jolt tech")
        self.assertIn("Wall St tumbles", t)
        self.assertIn("半導体: 1日 -5.10%", t)
        self.assertIn("N9: (その番号のニュースは無い)", t)
        V.grade(ch, f, "N4 (Reuters) x", [])
        self.assertEqual(ch["us"]["causes"][0]["check"]["verdict"], "データとニュースで裏付け")

    def test_news_block_adds_wraps_after_articles(self):
        out = {"econ": {}, "major": {}, "econ_articles": [{"title": "A", "source": "S", "publishedAt": "2026-12-10"}]}
        txt, _ = dd.news_block(out, wraps=[{"title": "Stocks tumble on AI fears", "source": "市場の総括(米国)", "publishedAt": "2026-12-10T21:00:00Z"}])
        self.assertIn("N2 (市場の総括(米国)", txt)
        self.assertIn("■市場の総括記事", txt)


class NewsDedupeTest(unittest.TestCase):
    def test_duplicates_removed_and_numbered_once(self):
        a = {"title": "Wall St tumbles around 3% as AI fears jolt tech", "source": "Reuters", "publishedAt": "2026-12-10"}
        b = {"title": "Nscale halts construction of $45bn Anthropic data centre - Financial Times", "source": "FT", "publishedAt": "2026-12-10"}
        out = {"econ_articles": [a, b], "major_articles": [dict(a), {"title": "Nscale halts construction of $45bn Anthropic data centre", "source": "FT"}]}
        wraps = [dict(a), {"title": "Nasdaq tumbles as Nscale pause rattles AI trade", "source": "市場の総括(米国)"}]
        txt, _ = dd.news_block(out, wraps=wraps)
        self.assertEqual(txt.count("Wall St tumbles"), 1)
        self.assertEqual(txt.count("Nscale halts"), 1)
        self.assertIn("N3 (市場の総括(米国)", txt)
        self.assertNotIn("N4 ", txt)


class WhyDepthTest(unittest.TestCase):
    """2026-12-12 Shio「なぜこうなったかまで。すべて構造的に」"""
    SHALLOW = {"root_cause": {"summary": "高値警戒感や投資負担への不透明感をきっかけにポジション解消の売りが噴出した",
                              "chain": [{"kind": "根本の原因", "text": "過熱したポジションの巻き戻し"}],
                              "why": [{"layer": "引き金", "q": "なぜ半導体株が下げたのか?", "a": "AI投資への懸念が広がったため", "status": "推測"}]}}
    DEEP = {"root_cause": {"summary": "高値警戒感をきっかけにポジション解消が起きた",
                           "chain": [{"kind": "根本の原因", "text": "持ち高の偏り"}],
                           "why": [
                               {"layer": "引き金", "q": "なぜ半導体株は5%下げたのか?", "a": "Nscaleがデータセンターの建設を止めた", "evidence": ["N1"], "status": "ニュースで確認"},
                               {"layer": "仕組み", "q": "なぜ高値警戒感とポジション解消がこれほど売りを広げたのか?", "a": "半導体は1年で+98%上げ、相関が0.21から0.49に上がった", "evidence": ["SMH"], "status": "データで確認"},
                               {"layer": "土台", "q": "なぜそこまで買われていたのか?", "a": "AIの設備投資が借入で賄われ、利益の回収は数年先", "evidence": ["N3"], "status": "ニュースで確認"},
                               {"layer": "環境", "q": "なぜ今その前提が揺らいだのか?", "a": "物価3.7%で利上げ観測が強まり資金調達の費用が上がる", "evidence": ["N2", "^TNX"], "status": "ニュースで確認"}]}}

    def test_shallow_root_cause_gets_issues(self):
        iss = dd.depth_issues(self.SHALLOW)
        probs = " ".join(i["problem"] for i in iss)
        self.assertIn("1段しかない", probs)
        self.assertIn("土台", probs)
        self.assertIn("「高値警戒感」", probs)
        self.assertIn("「ポジション解消」", probs)

    def test_deep_root_cause_passes(self):
        self.assertEqual(dd.depth_issues(self.DEEP), [])

    def test_clean_why_keeps_layers_and_downgrades_status(self):
        out = dd.clean_why([{"layer": "土台", "q": "なぜ?", "a": "借入で賄われた", "evidence": [], "status": "データで確認"},
                            {"layer": "変な層", "q": "なぜ?", "a": "x", "status": "推測"}], None, set(), [])
        self.assertEqual(out[0]["status"], "推測")
        self.assertEqual(out[1]["layer"], "仕組み")

    def test_keep_draft_restores_why(self):
        out = dd.keep_draft({"root_cause": {"summary": "s", "chain": [{"kind": "現象", "text": "t"}]}}, self.DEEP)
        self.assertEqual(len(out["root_cause"]["why"]), 4)


class TimeOrderTest(unittest.TestCase):
    """2026-12-15: 日経平均が上がった日(12/14)に、その後の米国の12/14の下落を日本の主因に書いた"""

    def test_time_order_names_previous_us_day(self):
        feat = {"^N225": {"date": "2026-12-14", "c1": 1.94, "sym": "^N225"},
                "SPY": {"date": "2026-12-14", "c1": -1.11, "recent": [["2026-12-11", 0.25], ["2026-12-14", -1.11]]},
                "SMH": {"recent": [["2026-12-11", 3.27], ["2026-12-14", -2.85]]}}
        t = dd.time_order(feat)
        self.assertIn("米国の取引日は2026-12-11(S&P 500 +0.25%=上昇、半導体 +3.27%=上昇)", t)
        self.assertIn("米国の2026-12-14の動き(S&P 500 -1.11%、半導体 -2.85%)は日本の2026-12-14の取引が終わった後", t)
        self.assertIn("時間の順番", dd.facts(feat))
        self.assertIn("米国(2026-12-11)から持ち越した分の目安は +0.15%", t)
        self.assertIn("残りの +1.79% が日本独自の動き", t)

    def test_features_keep_recent_days(self):
        rows = {"SPY": [(f"2026-11-{d:02d}", 100 + d) for d in range(1, 30)]}
        f = dd.features(rows)["SPY"]
        self.assertEqual(len(f["recent"]), 6)
        self.assertEqual(f["recent"][-1][0], "2026-11-29")


class RootRepairTest(unittest.TestCase):
    def test_root_prompt_lists_issues(self):
        p = dd._root_prompt("DATA", "NEWS", WhyDepthTest.SHALLOW, dd.depth_issues(WhyDepthTest.SHALLOW))
        self.assertIn("「高値警戒感」", p)
        self.assertIn("summary と why", p)


class DepthScoreTest(unittest.TestCase):
    """2026-12-16: 書き直しで抽象的な言葉が5つから3つに減っても、指摘の数(1件)は同じだった。言葉の数も数える"""

    def test_fewer_words_scores_better(self):
        five = [{"problem": "抽象的な言葉で説明が止まっている: 「a」・「b」・「c」・「d」・「e」"}]
        three = [{"problem": "抽象的な言葉で説明が止まっている: 「a」・「b」・「c」"}]
        self.assertLess(dd.depth_score(three), dd.depth_score(five))
        self.assertEqual(dd.depth_score([]), 0)
        self.assertEqual(dd.depth_score([{"problem": "「なぜ」の掘り下げが 2段しかない"}]), 1)

    def test_root_prompt_says_rephrase(self):
        p = dd._root_prompt("DATA", "NEWS", WhyDepthTest.SHALLOW, dd.depth_issues(WhyDepthTest.SHALLOW))
        self.assertIn("summary から消して", p)


class LastBarTest(unittest.TestCase):
    def test_last_bar_skips_today(self):
        base = 1765843200   # 15分足が3日分(各2本)
        ts = [base, base + 900, base + 86400, base + 86400 + 900, base + 172800, base + 172800 + 900]
        j = {"meta": {"gmtoffset": 32400}, "timestamp": ts,
             "indicators": {"quote": [{"high": [10, 10.2, 11, 11.4, 12, 12], "low": [9, 9.1, 10, 9.8, 11, 11],
                                       "close": [9.5, 9.7, 10.5, 11.0, 11.5, None]}]}}
        import datetime as _d
        today = _d.datetime.fromtimestamp(ts[-1] + 32400, _d.timezone.utc).date().isoformat()
        b = dd.last_bar(j, today)
        self.assertEqual((b["prev"], b["close"], b["high"], b["low"]), (9.7, 11.0, 11.4, 9.8))
        self.assertEqual(dd.last_bar(j)["close"], 11.5)

    def test_swing_lines(self):
        import news_rank as R
        dd.SWINGS[:] = [R.swing_of("^N225", SwingBar.BAR)]
        try:
            self.assertIn("必ず、取引時間中に出たニュースで理由を確かめ", dd.swing_lines())
        finally:
            dd.SWINGS.clear()


class SwingBar:
    BAR = {"date": "2026-12-16", "prev": 58000.0, "high": 58200.0, "low": 56608.0, "close": 58145.0}


class EveningJpTest(unittest.TestCase):
    """2026-12-17 Shio「夕方は変更しないのですか? 日経大幅高だと思います」: 夕方は日本の部分だけAI 1回で書き直す"""

    def res(self, jp_asof="2026-12-17", evening=None):
        ai = {"ok": True, "reused_from": "2026-12-17T08:01+09:00", "reused_asof": {"us": "2026-12-16", "jp": "2026-12-16"},
              "chief": {"headline": "朝の見出し", "jp": {"direction": "下落", "summary": "朝の日本。", "causes": []},
                        "us": {"direction": "上昇", "summary": "米国。", "causes": []}}}
        if evening:
            ai["evening"] = evening
        return {"updated": "2026-12-17T17:31+09:00", "asof": {"us": "2026-12-16", "jp": jp_asof},
                "features": {"^N225": {"c1": 2.99, "date": jp_asof, "group": "global", "name": "日経平均"}}, "signals": [], "ai": ai}

    def run_eve(self, res, answer, hour=17):
        from datetime import datetime
        now = datetime(2026, 12, 17, hour, 31, tzinfo=eb.JST)
        with mock.patch.object(dd, "_ask", return_value=answer) as ask, mock.patch.object(dd, "data_block", return_value="DATA"), \
                mock.patch.object(dd, "allowed_numbers", return_value={"pct": [2.99], "bp": [], "x": [], "lvl": []}):
            ok = dd.evening_jp(res, None, ["N1 (日本経済新聞, 2026-12-17) 日経平均は大幅反発 — AI・半導体株に好材料"], now=now)
        return ok, ask

    ANSWER = {"headline": "日経平均は大幅反発、半導体株に買い", "jp": {"direction": "上昇", "summary": "日経平均は2.99%上昇した。半導体株が買われた。",
              "causes": [{"title": "半導体株の買い", "explain": "半導体株が買われた。", "weight": 100, "evidence": ["N1"]}]}}

    def test_rewrites_jp_and_headline(self):
        r = self.res()
        ok, ask = self.run_eve(r, self.ANSWER)
        self.assertTrue(ok)
        c = r["ai"]["chief"]
        self.assertEqual(c["headline"], "日経平均は大幅反発、半導体株に買い")
        self.assertEqual(c["jp"]["direction"], "上昇")
        self.assertIn("2.99%上昇", c["jp"]["summary"])
        self.assertEqual(c["us"]["summary"], "米国。")
        self.assertEqual(r["ai"]["evening"]["asof_jp"], "2026-12-17")
        self.assertEqual(r["ai"]["evening"]["morning_headline"], "朝の見出し")
        self.assertIn("今夜の米国の動きは使えない", ask.call_args[0][0])

    def test_direction_follows_data(self):
        r = self.res()
        ans = dict(self.ANSWER, jp=dict(self.ANSWER["jp"], direction="下落"))
        self.run_eve(r, ans)
        self.assertEqual(r["ai"]["chief"]["jp"]["direction"], "上昇")

    def test_skips_when_same_jp_day_or_done_or_before_close(self):
        ok, ask = self.run_eve(self.res(jp_asof="2026-12-16"), self.ANSWER)
        self.assertFalse(ok)
        ok, _ = self.run_eve(self.res(evening={"asof_jp": "2026-12-17"}), self.ANSWER)
        self.assertFalse(ok)
        ok, _ = self.run_eve(self.res(), self.ANSWER, hour=12)
        self.assertFalse(ok)
        ask.assert_not_called()

    def test_failure_keeps_morning(self):
        r = self.res()
        from datetime import datetime
        with mock.patch.object(dd, "_ask", side_effect=RuntimeError("429")), mock.patch.object(dd, "data_block", return_value="DATA"), \
                mock.patch.object(dd, "allowed_numbers", return_value={"pct": [], "bp": [], "x": [], "lvl": []}):
            ok = dd.evening_jp(r, None, [], now=datetime(2026, 12, 17, 17, 31, tzinfo=eb.JST))
        self.assertFalse(ok)
        self.assertEqual(r["ai"]["chief"]["headline"], "朝の見出し")
        self.assertNotIn("evening", r["ai"])


class OffhoursTest(unittest.TestCase):
    """2026-12-21 Shio「深夜にこのようなニュースがあったようです、盛り込まれていますか?」: 週末の後の朝、前回の見解を使い回す時に
    その後に出た重要な出来事(3社以上が報道)をAI 1回でまとめる"""
    ARTS = [
        {"title": "Chips Export Controls Pass Senate, Head to House for Votes", "source": "Bloomberg", "publishedAt": "2026-12-20T17:26:00Z", "url": "u1"},
        {"title": "Senate approves AI chip export control bills amid Nvidia scandal, sends to House", "source": "CNBC", "publishedAt": "2026-12-20T17:39:00Z", "url": "u2"},
        {"title": "US Senate passes export-control legislation amid Nvidia concerns", "source": "Reuters", "publishedAt": "2026-12-20T19:57:00Z", "url": "u3"},
        {"title": "Chip Export Controls Aimed at China Pass US Senate", "source": "Bloomberg.com", "publishedAt": "2026-12-20T21:30:00Z", "url": "u4"},
        {"title": "Stocks rally on AI hopes as chip shares jump", "source": "CNBC", "publishedAt": "2026-12-18T21:00:00Z", "url": "u5"},   # 前回の分析より前
    ]
    ANSWER = {"headline": "米上院が対中AI半導体の輸出規制法案を可決",
              "items": [{"title": "米上院が輸出規制法案を可決", "what": "米上院は中国向けのAI半導体の輸出規制を強める法案を可決した。下院の審議が残る。",
                         "why": "半導体企業の中国向けの売上が減る可能性がある。", "effect": "米国と日本の半導体株に下向きの可能性。",
                         "sectors": ["半導体"], "evidence": ["N1", "N9"]}],
              "jp_today": "半導体関連株の重しになる可能性がある。"}

    def res(self, offhours=None):
        ai = {"ok": True, "reused_from": "2026-12-19T08:00+09:00", "chief": {"headline": "金曜の見出し", "root_cause": {"summary": "根本。"}}}
        if offhours:
            ai["offhours"] = offhours
        return {"updated": "2026-12-21T08:00+09:00", "features": {}, "signals": [], "ai": ai}

    def run_off(self, res, hour=8, arts=None):
        from datetime import datetime
        now = datetime(2026, 12, 21, hour, 0, tzinfo=eb.JST)
        out = {"econ_articles": [dict(a) for a in (arts or self.ARTS)], "major_articles": []}
        with mock.patch.object(dd, "_ask", return_value=self.ANSWER) as ask, \
                mock.patch.object(dd, "allowed_numbers", return_value={"pct": [], "bp": [], "x": [], "lvl": []}):
            ok = dd.offhours_update(res, out, {}, now=now)
        return ok, ask

    def test_saturday_names_next_session_and_priced_news(self):
        """12/26(土): 休みの日に「東京市場でも売りが先行し」と、12/25に反応済みの材料をこれからの話として書いた"""
        jst = lambda *a: datetime(*a, tzinfo=eb.JST)
        self.assertEqual(dd.next_jp_session(jst(2026, 12, 26, 8)), date(2026, 12, 28))
        self.assertEqual(dd.next_jp_session(jst(2026, 12, 25, 8)), date(2026, 12, 25))
        self.assertEqual(dd.next_jp_session(jst(2026, 12, 30, 16)), date(2027, 1, 4))
        self.assertIn(date(2026, 9, 22), dd.jp_holidays(2026))     # 敬老の日と秋分の日にはさまれた日
        self.assertIn(date(2027, 3, 22), dd.jp_holidays(2027))     # 春分の日(日曜)の振替
        r = self.res()
        r["ai"]["reused_from"] = "2026-12-25T08:07+09:00"
        r["features"] = {"^N225": {"date": "2026-12-25", "c1": -0.61}}
        arts = [dict(a, publishedAt="2026-12-25T10:00:00Z") for a in self.ARTS[:4]]
        out = {"econ_articles": arts, "major_articles": []}
        with mock.patch.object(dd, "_ask", return_value=self.ANSWER) as ask, \
                mock.patch.object(dd, "allowed_numbers", return_value={"pct": [], "bp": [], "x": [], "lvl": []}):
            self.assertTrue(dd.offhours_update(r, out, {}, now=jst(2026, 12, 26, 8)))
        p = ask.call_args[0][0]
        self.assertIn("日本の次の取引は12/28(月)", p)
        self.assertIn("すでに反応したと書く", p)
        self.assertEqual(r["ai"]["offhours"]["jp_date"], "2026-12-28")

    def test_summarizes_weekend_event(self):
        r = self.res()
        ok, ask = self.run_off(r)
        self.assertTrue(ok)
        o = r["ai"]["offhours"]
        self.assertEqual(o["headline"], "米上院が対中AI半導体の輸出規制法案を可決")
        self.assertEqual(o["items"][0]["sectors"], ["半導体"])
        self.assertEqual(len(o["items"][0]["sources"]), 1)    # N9 は無い番号
        self.assertEqual(r["ai"]["chief"]["headline"], "金曜の見出し")   # 前回の見解は書き換えない
        p = ask.call_args[0][0]
        self.assertIn("Export Controls", p)
        self.assertNotIn("Stocks rally on AI hopes", p)   # 前回の分析より前の記事は渡さない

    def test_skips_without_big_event(self):
        r = self.res()
        ok, ask = self.run_off(r, arts=self.ARTS[:1] + self.ARTS[4:])
        self.assertFalse(ok)
        ask.assert_not_called()

    def test_only_once_in_the_morning_and_not_in_the_evening(self):
        r = self.res(offhours={"updated": "2026-12-21T08:00+09:00"})
        self.assertFalse(self.run_off(r)[0])
        self.assertFalse(self.run_off(self.res(), hour=17)[0])
        r = self.res()
        r["ai"].pop("reused_from")   # AIを動かした朝は不要
        self.assertFalse(self.run_off(r)[0])

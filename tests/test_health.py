"""データの点検(health.py)の試験。12/1〜12/7 と 12/3〜12/8 の静かな故障を見つけられるか"""
import json
import os
import sys
import unittest
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import health as H  # noqa: E402

NOW = datetime(2026, 12, 10, 8, 30, tzinfo=H.JST)


def good_docs():
    st = [{"sym": f"S{i}", "label": lab} for i, lab in enumerate(["割安"] * 60 + ["やや割安"] * 70 + ["妥当"] * 70 + ["やや割高"] * 40 + ["割高"] * 30 + [None] * 5)]
    return {
        "analysis": {"updated": "2026-12-10T08:00+09:00", "quality": {"complete": True},
                     "ai": {"ok": True, "steps": list(range(10)), "errors": [], "empty": [], "dropped": [],
                            "chief": {"headline": "見出し", "root_cause": {"summary": "原因"}}}},
        "news": {"updated": "2026-12-10T08:00+09:00", "econ": {"headline": "h"}, "outlook": [{"date": "2026-12-10", "what": "CPI"}]},
        "stocks": {"updated": "2026-12-10T07:58+09:00", "n": 447, "stocks": st, "quality": {"pe_share": 0.9, "factors_med": 7}},
        "backtest": {"n": 2692, "from": "2023-05-15", "to": "2026-11-16", "factors": {"pe_hist": {}}},
        "track": {"items": [{"status": "pending", "base_date": "2026-12-08"}], "summary": {"all": {"n": 9}, "pending": 1}},
    }


class HealthTest(unittest.TestCase):
    def test_all_good(self):
        h = H.build(good_docs(), NOW)
        self.assertEqual(h["status"], "正常", h["items"])

    def test_one_factor_judgments_detected(self):
        """12/7: 割安136・割高140・妥当89・「やや」0、PERは全銘柄で無し"""
        d = good_docs()
        d["stocks"]["stocks"] = [{"label": l} for l in ["割安"] * 136 + ["割高"] * 140 + ["妥当"] * 20 + [None] * 82]
        d["stocks"]["quality"] = {"pe_share": 0.0, "factors_med": 1}
        h = H.build(d, NOW)
        self.assertEqual(h["status"], "異常")
        txt = " ".join(x["text"] for x in h["items"])
        self.assertIn("両端に偏っている", txt)
        self.assertIn("PERを出せた個別株が0%", txt)

    def test_empty_us_options_warned(self):
        """12/17〜22: Nasdaqの窓口が止まり、オプションが空のまま「正常」だった"""
        d = good_docs()
        d["stocks"]["options"] = {"updated": "2026-12-10T07:58+09:00", "market": {}, "earnings": []}
        h = H.build(d, NOW)
        self.assertEqual(h["status"], "注意")
        self.assertTrue(any(x["area"] == "オプション" for x in h["items"]))
        d["stocks"]["options"]["market"] = {"SPY": {}}
        self.assertEqual(H.build(d, NOW)["status"], "正常")

    def test_empty_backtest_detected(self):
        d = good_docs()
        d["backtest"] = {"n": 0, "factors": {}}
        self.assertEqual(H.build(d, NOW)["status"], "異常")

    def test_stale_and_missing(self):
        d = good_docs()
        d["analysis"]["updated"] = "2026-12-08T08:00+09:00"
        d["stocks"] = None
        h = H.build(d, NOW)
        self.assertEqual(h["status"], "異常")
        self.assertTrue(any("更新が古い" in x["text"] for x in h["items"]))
        self.assertTrue(any("読めない" in x["text"] for x in h["items"]))

    def test_ai_reuse_evening_is_normal_but_failure_reuse_is_warned(self):
        d = good_docs()
        d["analysis"]["ai"]["reused_from"] = "2026-12-10T08:00+09:00"
        d["analysis"]["ai"]["reuse_reason"] = "同じ米国の取引日の見解が既にあるため、AIは動かさない(Geminiの1日の枠を翌朝の分析に残す)"
        self.assertEqual(H.build(d, NOW)["status"], "正常")
        d["analysis"]["ai"]["reuse_reason"] = "429 RESOURCE_EXHAUSTED"
        self.assertEqual(H.build(d, NOW)["status"], "注意")

    def test_morning_detects_yesterdays_analysis(self):
        """朝の分析に失敗し、前日夕方の分が残った(30時間以内)。朝の実行の開始より前なら古いとする"""
        d = good_docs()
        d["analysis"]["updated"] = "2026-12-09T17:30+09:00"
        since = datetime(2026, 12, 10, 7, 0, tzinfo=H.JST)
        self.assertEqual(H.build(d, NOW)["status"], "正常")          # 夕方の点検なら問題なし
        self.assertEqual(H.build(d, NOW, since)["status"], "異常")   # 朝の点検では今朝の分が無い

    def test_morning_wants_todays_stock_judgments(self):
        d = good_docs()
        d["stocks"]["updated"] = "2026-12-09T07:58+09:00"
        since = datetime(2026, 12, 10, 7, 0, tzinfo=H.JST)
        h = H.build(d, NOW, since)
        self.assertTrue(any("今朝の判断がまだ" in x["text"] for x in h["items"]))

    def test_stalled_track_warned(self):
        d = good_docs()
        d["track"]["items"].append({"status": "pending", "base_date": "2026-11-20"})
        self.assertEqual(H.build(d, NOW)["status"], "注意")

    def test_run_writes_file_and_never_raises(self):
        docs = good_docs()
        files = {"learn/data/analysis.json": docs["analysis"], "learn/data/news.json": docs["news"],
                 "learn/data/stock_backtest.json": docs["backtest"], "learn/data/track.json": docs["track"]}
        put = {}
        h = H.run(lambda p: (None, json.dumps(files[p]).encode()), lambda p, b, m: put.update({p: b}), NOW, fetch=lambda u: docs["stocks"])
        self.assertEqual(h["status"], "正常")
        self.assertIn(H.HEALTH_PATH, put)
        self.assertIsNone(H.run(lambda p: (None, b""), lambda p, b, m: 1 / 0, NOW, fetch=lambda u: None))


if __name__ == "__main__":
    unittest.main()


class VerifyHealthTest(unittest.TestCase):
    def test_remaining_contradiction_is_warned(self):
        import health as H
        r = H.Report()
        a = {"updated": "2026-12-11T08:00+09:00", "quality": {"complete": True},
             "ai": {"ok": True, "steps": list(range(10)), "chief": {"headline": "x", "root_cause": {"summary": "y"}},
                    "verify": {"before": 2, "after": 1, "flags": [{"where": "見出し", "claim": "日経平均が下落"}]}}}
        H.check_analysis(a, H.datetime(2026, 12, 11, 8, 30, tzinfo=H.JST), r)
        self.assertTrue(any("食い違う" in x["text"] for x in r.items))

    def test_missed_key_event_and_failed_hunt_are_warned(self):
        import health as H
        r = H.Report()
        a = {"updated": "2026-12-11T08:00+09:00", "quality": {"complete": True},
             "ai": {"ok": True, "steps": list(range(10)), "chief": {"headline": "x", "root_cause": {"summary": "y"}},
                    "coverage": {"targets": ["エヌビディア -5.46%"], "hunted": 0, "missed_after": ["Nscale halts construction"]}}}
        H.check_analysis(a, H.datetime(2026, 12, 11, 8, 30, tzinfo=H.JST), r)
        txt = " ".join(x["text"] for x in r.items)
        self.assertIn("Nscale", txt)
        self.assertIn("1本も取れなかった", txt)


class TopNewsHealthTest(unittest.TestCase):
    def test_empty_or_unused_top_is_warned(self):
        import health as H
        now = H.datetime(2026, 12, 11, 8, 30, tzinfo=H.JST)
        for top, word in (([], "0本"), ([{"title": "Nscale halts"}], "1本も使っていない")):
            r = H.Report()
            H.check_news({"updated": "2026-12-11T08:00+09:00", "econ": {"headline": "x"}, "top": top}, now, r)
            self.assertTrue(any(word in x["text"] for x in r.items), r.items)
        r = H.Report()
        H.check_news({"updated": "2026-12-11T08:00+09:00", "econ": {"headline": "x"}, "top": [{"title": "a", "ja": "あ"}]}, now, r)
        self.assertEqual([x["level"] for x in r.items], ["正常"])


class ReusedAnalysisHealthTest(unittest.TestCase):
    def test_reused_analysis_does_not_repeat_coverage_warning(self):
        import health
        from datetime import datetime, timezone, timedelta
        now = datetime(2026, 12, 13, 8, 2, tzinfo=timezone(timedelta(hours=9)))
        a = {"updated": "2026-12-13T08:00+09:00", "ai": {"ok": True, "reused_from": "2026-12-12T08:00+09:00",
             "steps": ["チーフアナリスト"], "coverage": {"missed_after": ["x"]}, "depth": {"after": 2, "left": ["y"]},
             "chief": {"headline": "h", "root_cause": {"summary": "s"}}}}
        r = health.build({"analysis": a}, now=now)
        txt = " ".join(i["text"] for i in r["items"] if i["area"] == "深掘り分析")
        self.assertNotIn("重要な出来事", txt)
        self.assertNotIn("掘り下げ", txt)


class StockWaitTest(unittest.TestCase):
    def test_waits_until_stock_judgment_arrives(self):
        import health
        from datetime import datetime, timezone, timedelta
        now = datetime(2026, 12, 14, 8, 0, tzinfo=timezone(timedelta(hours=9)))
        docs = [{"stocks": {"updated": "2026-12-13T08:02+09:00", "n": 447, "stocks": []}},
                {"stocks": {"updated": "2026-12-14T08:03+09:00", "n": 447, "stocks": []}}]
        calls, slept, put = [], [], []

        def collect(get_file, fetch):
            calls.append(1)
            return docs[min(len(calls) - 1, 1)]
        orig = health.collect
        health.collect = collect
        try:
            h = health.run(None, lambda *a: put.append(a), now=now, since=now, wait=600, sleep=slept.append)
        finally:
            health.collect = orig
        self.assertEqual(len(slept), 1)
        self.assertFalse(health._stocks_pending(h))
        self.assertEqual(len(put), 1)

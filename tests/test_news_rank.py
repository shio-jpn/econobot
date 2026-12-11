"""重要なニュースを逃さない選別(news_rank)と、深掘り分析への組み込み(2026-12-11)"""
import json
import os
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "x")
import news_rank as R  # noqa: E402

MOVERS = [
    {"sym": "URI", "name": "United Rentals, Inc.", "chg": -10.24, "cap_b": 65, "earnings": False, "list": "day_losers"},
    {"sym": "NVDA", "name": "NVIDIA Corporation", "chg": -5.46, "cap_b": 3032, "earnings": False, "list": "most_actives"},
    {"sym": "INTC", "name": "Intel Corporation", "chg": -7.42, "cap_b": 283, "earnings": False, "list": "most_actives"},
]
CONTRIB = {"us": {"d1": {"items": [{"sym": "NVDA", "name": "エヌビディア", "ret": -5.46, "contrib": -0.21}]}},
           "jp": {"d1": {"items": [{"sym": "6857.T", "name": "アドバンテスト", "ret": -5.61, "contrib": -0.31},
                                   {"sym": "7203.T", "name": "トヨタ自動車", "ret": -0.2, "contrib": 0.0}]}}}
FEAT = {"SMH": {"name": "半導体", "c1": -5.1, "z1": -1.3}, "XLU": {"name": "公益", "c1": -0.3, "z1": -0.2},
        "^TNX": {"name": "米10年債利回り", "c1": 0.5, "z1": 0.3}, "1631.T": {"name": "銀行", "c1": -4.7, "z1": -2.0}}

ARTS = [
    {"title": "My brother stole $550,000 from our dying mother in hospital", "source": "MarketWatch"},
    {"title": "I’m 55, inherited an $850,000 IRA. Should I pay off my mortgage?", "source": "MarketWatch"},
    {"title": "Nscale halts construction of $45bn Anthropic data centre - Financial Times", "source": "Financial Times"},
    {"title": "Nvidia leads AI stock selloff as Nscale delays data center", "source": "Reuters", "hunt": "エヌビディア -5.46%"},
    {"title": "Neocloud stocks fall as Nscale data-center delay fuels AI financing worries", "source": "Bloomberg"},
    {"title": "Gold heads for weekly loss on firm dollar", "source": "Reuters"},
    {"title": "What GWR renationalisation means for passengers", "source": "BBC News"},
]


class NoiseTest(unittest.TestCase):
    def test_personal_finance_columns_are_noise(self):
        self.assertTrue(R.is_noise(ARTS[0]))
        self.assertTrue(R.is_noise(ARTS[1]))
        self.assertFalse(R.is_noise(ARTS[2]))
        self.assertFalse(R.is_noise({"title": "Fed hikes rates as inflation stays high"}))


class TargetsTest(unittest.TestCase):
    def test_short_names(self):
        self.assertEqual(R.short_names("NVIDIA Corporation"), ["NVIDIA"])
        self.assertEqual(R.short_names("Applied Materials, Inc.")[0], "Applied Materials")
        self.assertIn("ソフトバンク", R.short_names("ソフトバンクグループ"))

    def test_movers_of_prefers_big_caps_and_keeps_quota(self):
        t = R.movers_of(MOVERS, CONTRIB, FEAT)
        us = [x for x in t if x["kind"] == "us_stock"]
        self.assertEqual(us[0]["key"], "NVDA")            # 小型株の-10%より、超大型株の-5%を先に調べる
        self.assertIn("Nvidia", us[0]["query"])
        self.assertIn("エヌビディア", us[0]["names"])
        keys = {x["key"] for x in t}
        self.assertIn("6857.T", keys)
        self.assertNotIn("7203.T", keys)                  # 動いていない銘柄は調べない
        self.assertIn("SMH", keys)
        self.assertIn("1631.T", keys)
        self.assertNotIn("XLU", keys)
        self.assertNotIn("^TNX", keys)
        small = R.movers_of(MOVERS, CONTRIB, FEAT, quota={"us_stock": 1})
        self.assertEqual([x["key"] for x in small], ["NVDA"])

    def test_fetch_hunt_filters_and_survives_failures(self):
        now = datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc)
        t = R.movers_of(MOVERS, CONTRIB, FEAT)[:2]

        def get(url, label):
            if "Intel" in url:
                raise OSError("down")
            return [{"title": "Nvidia falls as Nscale pauses", "publishedAt": "2026-12-10T20:00:00Z", "url": "u1", "publisher": "Reuters"},
                    {"title": "Old Nvidia story", "publishedAt": "2026-12-01T20:00:00Z", "url": "u2"},
                    {"title": "Nvidia rumor", "publishedAt": "2026-12-10T21:00:00Z", "url": "u3", "untrusted": True}]
        got = R.fetch_hunt(t, get, lambda a: not a.get("untrusted"), now=now)
        self.assertEqual([a["title"] for a in got], ["Nvidia falls as Nscale pauses"])
        self.assertEqual(got[0]["source"], "Reuters")
        self.assertTrue(got[0]["hunt"])


class RankTest(unittest.TestCase):
    def setUp(self):
        self.t = R.movers_of(MOVERS, CONTRIB, FEAT)
        self.r = R.rank(ARTS, self.t)

    def test_noise_dropped_and_story_ranked_first(self):
        titles = [a["title"] for a in self.r]
        self.assertFalse(any("brother" in x or "I’m 55" in x for x in titles))
        self.assertTrue(titles[0].startswith("Nvidia leads"))
        ft = next(a for a in self.r if a["source"] == "Financial Times")
        self.assertEqual(ft["coverage"], 3)               # Nscale を3社が報じた
        gwr = next(a for a in self.r if "GWR" in a["title"])
        self.assertLess(gwr["score"], ft["score"])

    def test_key_events_one_per_story(self):
        keys = R.key_events(self.r, targets=self.t)
        self.assertEqual(len([k for k in keys if "Nscale" in k["title"]]), 1)

    def test_missed(self):
        keys = [{"n": 1, "nums": [1, 3], "title": "Nscale halts", "names": ["Nscale"]}]
        self.assertEqual(len(R.missed({"us": {"causes": [{"evidence": ["N4"], "explain": "AI投資への不透明感"}]}}, keys)), 1)
        self.assertEqual(R.missed({"us": {"causes": [{"evidence": ["N3"]}]}}, keys), [])
        self.assertEqual(R.missed({"us": {"summary": "Nscaleがデータセンターの建設を止めた"}}, keys), [])


class DeepDiveNewsTest(unittest.TestCase):
    def test_news_block_ranks_and_marks_key_events(self):
        import deep_dive as dd
        t = R.movers_of(MOVERS, CONTRIB, FEAT)
        out = {"econ": {}, "major": {}, "econ_articles": ARTS[:3] + ARTS[5:], "major_articles": [ARTS[4]]}
        txt, _ = dd.news_block(out, hunted=[ARTS[3]], targets=t)
        self.assertIn("■大きく動いた銘柄・業種・市場", txt)
        self.assertIn("■重要な出来事", txt)
        self.assertNotIn("brother", txt)
        first = next(x for x in txt.split("\n") if x.startswith("N1 "))
        self.assertIn("Nscale", first)
        self.assertIn("社が報道", first)
        self.assertTrue(dd.NEWS_KEYS)
        k = dd.NEWS_KEYS[0]
        self.assertEqual(k["n"], 1)
        self.assertGreaterEqual(len(k["nums"]), 2)        # 同じ出来事を報じた別の記事の番号も含む

    def test_backup_appends_hunted_after_saved(self):
        import deep_dive as dd
        saved = ["N1 (Reuters, 2026-12-10) Wall St tumbles — x"]
        txt, _ = dd.news_block(None, saved=saved, hunted=[ARTS[3]], targets=R.movers_of(MOVERS, CONTRIB, FEAT))
        self.assertIn("N2 (Reuters, ", txt)
        self.assertIn("Nscale", txt)

    def test_missed_key_event_forces_revision(self):
        import deep_dive as dd
        import econobot as eb
        from tests.test_deep_dive import base_rows, fake_ai
        rows = base_rows()
        feat, sigs = dd.features(rows), dd.signals(rows)
        out = {"econ": {}, "major": {}, "econ_articles": [ARTS[2], ARTS[4]]}
        call, calls = fake_ai(reviews_ok=True)
        with mock.patch.object(eb, "_call_gemini", call), mock.patch.object(dd, "fetch_wraps", return_value=[]), \
                mock.patch.object(dd, "fetch_hunt_news", return_value=[ARTS[3]]), mock.patch("verify.check", return_value=[]):
            r = dd.run_ai(feat, sigs, [], {}, out, movers=MOVERS)
        self.assertIn("深掘り:改訂", calls)                # 査読が問題なしでも、重要な出来事に触れていなければ改訂させる
        cov = r["coverage"]
        self.assertGreater(cov["missed_before"], 0)
        self.assertTrue(cov["keys"])
        self.assertIn("missed_after", cov)


if __name__ == "__main__":
    unittest.main()


class EconobotNewsTest(unittest.TestCase):
    """ニュース欄: 幅広く取得 → 重要度の順 → 要約に【重要】の印 → news.json の top"""

    def test_fetch_market_news_collects_movers_topics_wraps(self):
        import deep_dive as dd
        import econobot as eb
        seen = {}

        def hunt(targets, limit=None):
            seen["labels"] = [t["label"] for t in targets]
            return [{"title": "Nvidia leads AI stock selloff as Nscale delays data center", "source": "Reuters", "hunt": "x", "url": "https://www.reuters.com/a"}]
        wraps = [{"title": "Nasdaq tumbles 3% as Nscale pause rattles AI trade", "source": "市場の総括(米国)", "publisher": "CNBC", "src_url": "https://www.cnbc.com"},
                 {"title": "Unknown blog says stocks fell", "source": "市場の総括(米国)", "publisher": "Blog", "src_url": "https://blog.example"}]
        with mock.patch.object(dd, "fetch_movers", return_value=(MOVERS, [])), mock.patch.object(dd, "fetch_hunt_news", hunt), \
                mock.patch.object(dd, "fetch_wraps", return_value=wraps):
            targets, arts = eb.fetch_market_news(datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(targets[0]["key"], "NVDA")
        self.assertIn("金利・FRB", seen["labels"])        # 幅広い話題も毎回探す
        self.assertIn("日本の相場", seen["labels"])
        self.assertEqual(len(arts), 2)                     # 信頼できない媒体の総括記事は使わない
        self.assertEqual(arts[1]["source"], "CNBC")

    def test_rank_econ_marks_and_prompt_and_top(self):
        import econobot as eb
        t = R.movers_of(MOVERS, CONTRIB, FEAT)
        arts = [dict(a, url=f"u{i}", publishedAt="2026-12-10T20:00:00Z", description="") for i, a in enumerate(ARTS)]
        ea = eb.rank_econ(arts, t)
        self.assertFalse(any("brother" in a["title"] for a in ea))
        self.assertTrue(ea[0]["key"])
        txt = eb._numbered(ea)
        self.assertTrue(txt.startswith("[1] 【重要・大きく動いた銘柄に関係】[Reuters]"))
        self.assertNotIn("5.46", txt.split("\n")[0])       # 印に数字を入れない(要約の数字の照合のため)
        self.assertIn("【重要】の付いた記事", eb.ECON_PROMPT)
        econ = {"ok": True, "market_move": {"text": "Nscaleの建設停止でハイテク株が売られた", "sources": [1]},
                "key_points": [{"text": "x", "sources": [9]}], "sections": {}}
        top = eb.top_news(econ, ea)
        self.assertEqual(top[0]["ja"], "Nscaleの建設停止でハイテク株が売られた")
        self.assertTrue(top[0]["key"])
        self.assertTrue(top[0]["tags"])
        doc = eb.build_news_json({"econ_articles": ea, "major_articles": [], "econ": econ, "major": None}, {}, prev=None,
                                 now=datetime(2026, 12, 11, 8, 0, tzinfo=eb.JST))
        self.assertEqual(doc["top"][0]["title"], ea[0]["title"])
        self.assertEqual(doc["articles"]["econ"][0]["title"], ea[0]["title"])   # 元記事一覧も重要度の順

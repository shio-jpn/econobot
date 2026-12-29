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
import deep_dive as _dd_sw  # noqa: E402
_SW = mock.patch.object(_dd_sw, "fetch_swings", return_value=[])   # 日中の値動きは取りに行かない
_FU = mock.patch.object(_dd_sw, "fetch_fut", return_value=None)   # 日経平均先物は取りに行かない


def setUpModule():
    _SW.start()
    _FU.start()


def tearDownModule():
    _SW.stop()
    _FU.stop()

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
        t = [x for x in R.movers_of(MOVERS, CONTRIB, FEAT) if x["kind"] == "us_stock"][:2]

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
        self.assertIn("■大きく動いた市場・業種・銘柄", txt)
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



class InclusionTest(unittest.TestCase):
    """12/22: 指数への採用と個別株の記事が「市場全体」としてニュース欄の1本目になった"""

    def test_index_inclusion_is_not_market_wide(self):
        for t in ("GM Stock Surges, Anthropic Falls After Nasdaq-100 Inclusion", "Palantir jumps as it joins the S&P 500",
                  "キオクシア急騰、日経平均に採用へ", "Anthropic slumps on first day in Nasdaq 100",
                  "ドイツ株21日 続伸 米株高受け 主力株に買い"):
            self.assertFalse(R.is_market_wide({"title": t}), t)
        for t in ("S&P 500 rises for fourth day, Nasdaq adds 0.5%", "日経平均は3日続伸、米株高を好感 6万1000円台を回復",
                  "Dow enters correction as stocks fall", "Stocks enter bear market as S&P 500 falls", "Nasdaq falls 2% as chip stocks slide"):
            self.assertTrue(R.is_market_wide({"title": t}), t)

    def test_downgrade_in_market_wrap_is_not_soft(self):
        """12/23: 本命の総括記事を「格下げ」の1語で外し、個別株と寄付の記事が残った"""
        for t in ("S&P 500, Nasdaq end lower on chip-export curbs, Nvidia downgrade", "米国株式市場＝5営業日ぶり反落、半導体輸出規制とエヌビディア格下げで"):
            self.assertTrue(R.is_market_wide({"title": t}), t)
            self.assertFalse(R.is_soft({"title": t}), t)
        for t in ("Broadcom downgraded at Goldman", "2 SpaceX shares arrive in millions of Trump Accounts for children"):
            self.assertTrue(R.is_soft({"title": t}), t)
        self.assertFalse(R.is_market_wide({"title": "Anthropic’s Nasdaq-Inclusion Rout Worsens as AI Trade Gets Hit"}))

    def test_market_hours_and_novelty_are_not_events(self):
        for t in ("Does the stock market close early tomorrow for Christmas Eve? What’s open on Christmas Day?", "Christmas tree indicator points to cautious consumer spending"):
            self.assertTrue(R.is_soft({"title": t}), t)
        self.assertFalse(R.is_soft({"title": "US stock market closes at record as Nvidia rallies"}))

    def test_top_news_line_matches_the_article(self):
        import econobot as eb
        c = [("エヌビディア、一時反発も半導体株は不安定", "中国への先端技術の輸出規制"), ("トランプ氏、輸出規制法案は貿易戦争を招くと発言", None)]
        tj = "トランプ氏、中国への輸出規制法案は貿易戦争を招くと発言"
        self.assertEqual(eb._best_line(c, tj), c[1])
        self.assertIsNone(eb._best_line(c[:1], "クリスマス前の消費は慎重"))
        self.assertEqual(eb._best_line(c, None), c[0])

    def test_fix_facts_against_sources(self):
        """12/24: 可決しただけの法案を「成立」、現職を「前大統領」、総合の予想3.7%を「コア」と書いた"""
        import econobot as eb
        arts = [{"title": "Trump Says Bill Restricting Chip Exports Will Likely Cause Trade War", "description": ""},
                {"title": "Core inflation accelerated to a three-year high", "description": "Economists expected November PCE inflation to be flat month over month but rise 3.7% year over year."},
                {"title": "Trump signs farm bill into law", "description": ""}]
        self.assertEqual(eb._fix_facts("輸出規制法案が成立し、トランプ前大統領は貿易戦争に言及した。", [1], arts), "輸出規制法案が可決し、トランプ大統領は貿易戦争に言及した。")
        self.assertEqual(eb._fix_facts("法案が成立すれば報復する。", [1], arts), "法案が成立すれば報復する。")
        self.assertEqual(eb._fix_facts("農業法案が成立した。", [3], arts), "農業法案が成立した。")
        self.assertEqual(eb._fix_facts("コアPCEは3.7%上昇した。3年ぶりの高い伸びだった。", [2], arts), "3年ぶりの高い伸びだった。")
        self.assertEqual(eb._fix_facts("コアCPIは3.1%上昇した。", [1], [{"title": "Core CPI rose 3.1%", "description": ""}]), "コアCPIは3.1%上昇した。")

    def test_policy_event_counted_across_languages(self):
        """12/25: 「輸出規制法案に署名する」が日英で別の出来事と数えられ、重要な出来事から漏れた。代わりに「India」の1語でIPOの申請が入った"""
        t = "2026-12-25T05:00:00+09:00"
        rows = [("トランプ氏、半導体輸出規制法案に署名へ 中国は対抗措置警告", "Reuters"), ("トランプ氏、半導体輸出規制法案に「署名する」 米メディアに", "日本経済新聞"),
                ("Rare-Earth Stocks Rebound on Trump’s Pledge to Sign Chip Export Bill", "Barron's"),
                ("Quest Global Files for $1.2 Billion India IPO Backed by Carlyle Group", "Bloomberg"), ("Megabanks are betting billions on India credit boom", "CNBC"),
                ("India central bank holds rates steady", "WSJ")]
        r = R.rank([{"title": a, "source": b, "description": "", "publishedAt": t} for a, b in rows])
        cov = {x["title"][:5]: x["coverage"] for x in r}
        self.assertGreaterEqual(cov["トランプ氏"], 3)
        self.assertEqual(cov["Quest"], 1)
        keys = [k["title"] for k in R.key_events(r)]
        self.assertEqual(len([k for k in keys if "署名" in k or "Sign Chip" in k]), 1)
        self.assertFalse([k for k in keys if "Quest" in k])

    def test_index_move_needs_latest_day(self):
        """12/26: 日経平均の12/25の値が取れない時に、前の日の +0.70% を使うところだった(正しい「反落」の記事を外してしまう)"""
        import deep_dive as dd
        import econobot as eb
        now = datetime(2026, 12, 25, 23, 0, tzinfo=timezone.utc)
        old = [("2026-12-23", 100.0), ("2026-12-24", 100.7)]
        for rows, want in ((old, None), (old + [("2026-12-25", 100.0)], -0.7)):
            with mock.patch.object(dd, "fetch_one", return_value=(rows, [])):
                self.assertEqual(eb._index_move(dd, "^N225", now), want)
        with mock.patch.object(dd, "fetch_one", return_value=(old, [])):
            self.assertEqual(eb._index_move(dd, "SPY", now), 0.7)   # 米国は12/25が休み

    def test_christmas_does_not_link_articles(self):
        rows = [("Pope Leo issues Christmas 'wake-up' call over AI and global wars", "Reuters"), ("Is the stock market open on Christmas?", "MarketWatch"),
                ("Is it fair to ask a family member for a loan right before Christmas?", "WSJ"), ("Christmas shows fears can be met with hope", "BBC News")]
        r = R.rank([{"title": a, "source": b, "description": ""} for a, b in rows])
        self.assertTrue(all(x["coverage"] == 1 for x in r), [(x["title"], x["coverage"]) for x in r])
        self.assertEqual(R.key_events(r), [])

    def test_old_preview_is_dropped(self):
        a = {"title": "Treasury yields are little changed ahead of PCE inflation data", "source": "CNBC", "publishedAt": "2026-12-23T10:06:00Z"}
        b = {"title": "S&P 500 rises", "source": "Reuters", "publishedAt": "2026-12-24T19:00:00Z"}
        self.assertEqual([x["title"] for x in R.rank([a, b])], ["S&P 500 rises"])
        self.assertEqual(len(R.rank([dict(a, publishedAt="2026-12-24T12:00:00Z"), b])), 2)

    def test_signing_plan_is_not_done(self):
        import econobot as eb
        self.assertEqual(eb._fix_facts("半導体輸出規制法案署名が材料となった。", [1], [{"title": "Trump to sign bill restricting China's access to AI chips"}]), "半導体輸出規制法案への署名方針が材料となった。")
        self.assertEqual(eb._fix_facts("規制法案に署名した。", [1], [{"title": "Trump signs chip bill into law"}]), "規制法案に署名した。")
        self.assertEqual(eb._fix_facts("規制法案に署名する意向。", [1], [{"title": "Trump to sign bill"}]), "規制法案に署名する意向。")

    def test_pending_law_is_not_enacted(self):
        """12/26夕方: 出典は「成立すれば」「署名へ」なのに、見出しと通知に「規制法成立」と出た"""
        import econobot as eb
        arts = [{"title": "中国、米半導体の輸出規制「必ず断固対抗」 トランプ氏は法案署名へ"}, {"title": "半導体輸出規制法成立なら世界供給網混乱、米国に「全責任」と中国"},
                {"title": "Trump signed autographs at rally"}, {"title": "Trump says he will sign export controls bill into law"}]
        f = lambda t, a=arts: eb._fix_facts(t, list(range(1, len(a) + 1)), a)
        self.assertEqual(f("米国の半導体輸出規制法成立、中国は報復示唆"), "米国の半導体輸出規制法案に大統領が署名へ、中国は報復示唆")
        self.assertEqual(f("米国で半導体輸出規制法が成立し、中国は反発した。この法律は狙いがある。"), "米国で半導体輸出規制法案に大統領が署名する方針で、中国は反発した。この法案は狙いがある。")
        self.assertEqual(f("輸出規制法案が成立した。"), "輸出規制法案に大統領が署名する方針だ。")
        self.assertEqual(f("この法案が成立すれば混乱を招く。"), "この法案が成立すれば混乱を招く。")
        done = arts + [{"title": "Trump signs chip export bill"}]
        self.assertEqual(f("米国の半導体輸出規制法成立、中国は報復示唆", done), "米国の半導体輸出規制法成立、中国は報復示唆")

    def test_rate_cut_reason_needs_source(self):
        import econobot as eb
        self.addCleanup(eb._POLICY_NOW.clear)
        eb._POLICY_NOW.update({"lo": 4.0, "hi": 4.25, "changed": "2026-12-10", "delta": 0.25})
        t = "インフレ鈍化はFRBの利下げ観測につながった"
        self.assertTrue(eb._cut_unsupported(t, [1], [{"title": "US Stocks Rise as Key Inflation Print Cools", "description": ""}]))
        self.assertFalse(eb._cut_unsupported(t, [1], [{"title": "Stocks rise on rate-cut bets", "description": ""}]))
        self.assertIn("利上げの局面", eb._policy_note())

    def test_translation_keeps_company_name(self):
        import econobot as eb
        t = "Anthropic’s Nasdaq-Inclusion Rout Worsens as AI Trade Gets Hit"
        self.assertTrue(eb._lost_name(t, "AI関連株、ナスダックへの組み入れ後も下落"))
        self.assertFalse(eb._lost_name(t, "アンソロピック、ナスダック採用後の下落が拡大"))
        self.assertFalse(eb._lost_name("Chip stocks fall", "半導体株が下落"))

    def test_top_news_puts_single_stocks_last_and_keeps_scale_words(self):
        import econobot as eb
        arts = [{"title": "Toyota surges", "source": "A", "key": True, "level": 0}, {"title": "House passes chip bill", "source": "B", "key": True, "coverage": 5},
                {"title": "S&P 500 rises", "source": "C", "key": True, "level": 3}]
        self.assertEqual([x["title"] for x in eb.top_news(None, arts)], ["S&P 500 rises", "House passes chip bill", "Toyota surges"])
        a = eb._spell_scale({"title": "The trillion-dollar gamble", "description": "A $2 trillion-dollar plan"})
        self.assertIn("$1 trillion gamble", a["title"])
        self.assertFalse(eb._nums_problem("1兆ドルの賭け", [1], [a]))
        self.assertTrue(eb._nums_problem("3兆ドルの賭け", [1], [a]))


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
                mock.patch.object(dd, "fetch_wraps", return_value=wraps), \
                mock.patch.object(dd, "fetch_swings", return_value=[]), \
                mock.patch.object(dd, "fetch_one", return_value=([("2026-12-09", 100.0), ("2026-12-10", 100.7), ("2026-12-11", 90.0)], [])):
            targets, arts = eb.fetch_market_news(datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(next(t for t in targets if t["key"] == "SPY")["move"], 0.7)   # 引けていない日は使わない
        self.assertTrue(R.contra({"title": "U.S. Stocks Fall as AI, War Worries Return", "source": "WSJ"}, targets))   # 12/25 夕方の1本目
        self.assertEqual(targets[0]["kind"], "index")            # 市場全体を先に探す
        self.assertEqual([t for t in targets if t["kind"] == "us_stock"][0]["key"], "NVDA")
        self.assertIn("金利・FRB", seen["labels"])        # 幅広い話題も毎回探す
        self.assertIn("日本の相場", seen["labels"])
        self.assertEqual(len(arts), 2)                     # 信頼できない媒体の総括記事は使わない
        self.assertEqual(arts[1]["source"], "CNBC")

    def test_headline_against_the_close_is_not_summarized(self):
        import econobot as eb
        t = [{"kind": "index", "key": "^GSPC", "label": "米国株全体(S&P 500)", "names": ["S&P 500", "Wall Street", "U.S. Stocks"], "move": 0.71, "size": 1}]
        arts = [{"title": x, "source": "WSJ", "url": x, "publishedAt": "2026-12-27T16:24:00Z", "description": ""} for x in ("U.S. Stocks Fall as AI, War Worries Return", "Fed raises rates by a quarter point")]
        self.assertEqual([a["title"] for a in eb.rank_econ(arts, t)], ["Fed raises rates by a quarter point"])

    def test_old_us_futures_story_is_dropped(self):
        """2026-12-29 夕方: 前日20:23の「米株先物下落」がトップになった"""
        import news_rank as R
        now = "2026-12-29T08:12:00Z"
        for t, at, old in (("米株先物下落、キューバ攻撃と半導体の対中輸出規制でリスク回避", "2026-12-28T11:23:00Z", True),
                           ("US Stock Futures Drop as China Curbs, Cuba Strike Hit Sentiment", "2026-12-28T21:10:00Z", True),
                           ("US Stock Futures Drop After Cuba Strike", "2026-12-29T04:00:00Z", False),
                           ("東証大引け 日経平均は3日ぶり反発 米キューバ攻撃も先物買い", "2026-12-28T06:54:00Z", False),
                           ("Natural Gas Futures Fall", "2026-12-28T11:23:00Z", False)):
            self.assertEqual(R.old_futures({"title": t, "publishedAt": at}, now), old, t)

    def test_tokyo_close_only_in_the_evening(self):
        import news_rank as R
        arts = [{"title": "東証14時 日経平均は引き続き高い", "publishedAt": "2026-12-29T05:10:00Z"}, {"title": "日経平均は3日ぶりに反発", "publishedAt": "2026-12-29T07:11:00Z"},
                {"title": "東証大引け 日経平均は3日ぶり反発", "publishedAt": "2026-12-29T06:54:00Z"}, {"title": "Trump", "publishedAt": "2026-12-29T08:12:00Z"}]
        self.assertEqual(R.tokyo_close(arts), 3)
        self.assertIsNone(R.tokyo_close(arts + [{"title": "Dow", "publishedAt": "2026-12-29T22:00:00Z"}]))   # 翌朝

    def test_year_end_features_are_soft(self):
        import news_rank as R
        for x in ("12 Defining Market Trades of 2026: Iran War Bets", "Fed Minutes, Housing Data, and More to Watch This Week", "Will Santa skip town for the 4th year in a row?"):
            self.assertTrue(R.is_soft({"title": x}), x)
        self.assertFalse(R.is_soft({"title": "Trump says he will not sign bill that puts tight limits on AI chip exports"}))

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


class AttributionTest(unittest.TestCase):
    """原因の照合: 集めた記事と値動きをテーマごとに突き合わせ、最も裏付けのあるテーマを主因に入れさせる"""
    FEAT = {"SPY": {"c1": -2.93}, "^N225": {"c1": -3.76},
            "SMH": {"name": "半導体", "c1": -5.11, "z1": -1.3, "rs1": -2.18},
            "XLK": {"name": "テクノロジー", "c1": -4.15, "z1": -1.2, "rs1": -1.22},
            "^TNX": {"name": "米10年債利回り", "c1": -0.8, "z1": -0.1, "unit": "bp"},
            "XLU": {"name": "公益", "c1": -1.9, "z1": -1.1, "rs1": 1.01}}
    ARTS = [
        {"title": "Nvidia leads AI stock selloff as Nscale delays data center", "source": "Reuters", "hunt": "エヌビディア -5.46%"},
        {"title": "Wall St tumbles as AI fears jolt tech, more rate hikes seen", "source": "市場の総括(米国)", "publisher": "Reuters"},
        {"title": "Nasdaq tumbles as Nscale pause rattles the AI trade", "topic": "市場の総括", "source": "CNBC"},
        {"title": "Fed's Warsh says more rate hikes may be needed", "source": "Bloomberg"},
    ]

    def att(self):
        import attribution as A
        t = [{"label": "エヌビディア -5.46%", "kind": "us_stock", "names": ["Nvidia"]}]
        return A, A.attribute(list(enumerate(self.ARTS, 1)), self.FEAT, CONTRIB, t, [{"n": 1}])

    def test_ai_leads_and_rate_story_lacks_data(self):
        A, att = self.att()
        th = {t["id"]: t for t in att["themes"]}
        self.assertEqual(att["themes"][0]["id"], "ai")
        self.assertEqual(th["ai"]["wraps"], 2)
        self.assertGreaterEqual(th["ai"]["data_strong"], 2)
        self.assertEqual(th["rates"]["data_strong"], 0)          # 利上げ観測と報道されたが、利回りは動いていない
        self.assertEqual(att["lead"], "ai")
        txt = A.text(att)
        self.assertIn("■原因の照合", txt)
        self.assertIn("報道はあるが値動きの裏付けが弱い", txt)
        self.assertIn("エヌビディア -5.46%: 記事 1本が挙げた理由 → AI投資", txt)

    def test_lead_missing_and_basis(self):
        A, att = self.att()
        self.assertEqual(A.lead_missing({"us": {"causes": [{"title": "利上げ観測", "explain": "FRBのタカ派発言"}]}}, att), "ai")
        self.assertIsNone(A.lead_missing({"us": {"causes": [{"title": "AIデータセンターの建設停止"}]}}, att))
        self.assertIn("総括記事 2/2本", A.basis({"title": "AIデータセンターの建設停止"}, att))
        self.assertIn("裏付けのある", A.lead_issue(att, "ai")["problem"])

    def test_basis_uses_own_market_and_title_theme(self):
        """12/22: 米国の主因の裏付けに日本株の値動きが出て、輸出規制の主因にも「AI」の行が付いた"""
        import attribution as A
        contrib = {"us": {"d1": {"items": [{"sym": "GOOGL", "name": "アルファベット", "ret": 2.7}]}},
                   "jp": {"d1": {"items": [{"sym": "9984.T", "name": "ソフトバンクグループ", "ret": 6.9}]}}}
        arts = [{"title": "AI rally lifts Alphabet", "source": "Reuters"}, {"title": "House passes AI chip export controls", "source": "CNBC"},
                {"title": "Treasury yields rise", "source": "CNBC"}]
        att = A.attribute(list(enumerate(arts, 1)), {"^TNX": self.FEAT["^TNX"], "SPY": {"c1": 0.6}, "^N225": {"c1": 1.6}}, contrib)
        us = A.basis({"title": "AI新モデルの発表"}, att, "us")
        self.assertIn("アルファベット", us)
        self.assertNotIn("ソフトバンク", us)
        self.assertIn("ソフトバンク", A.basis({"title": "AI関連の値がさ株"}, att, "jp"))
        self.assertTrue(A.basis({"title": "AIチップ輸出規制強化法案の通過による半導体への重し"}, att, "us").startswith("関税・通商・規制"))
        self.assertTrue(A.basis({"title": "米長期金利の上昇"}, att, "us").startswith("金利"))
        self.assertIsNone(A.basis({"title": "自動車・不動産の健闘", "explain": "金利とは別の動き"}, att, "jp"))

    def test_run_ai_records_attribution_and_forces_revision(self):
        import deep_dive as dd
        import econobot as eb
        from tests.test_deep_dive import base_rows, fake_ai
        rows = base_rows()
        feat, sigs = dd.features(rows), dd.signals(rows)
        feat["SMH"].update(c1=-5.1, z1=-1.5, rs1=-2.2)
        feat["XLK"].update(c1=-4.2, z1=-1.3, rs1=-1.3)
        feat["SPY"].update(c1=-2.9)
        out = {"econ": {}, "major": {}, "econ_articles": [self.ARTS[0], self.ARTS[3]]}
        call, calls = fake_ai(reviews_ok=True)
        with mock.patch.object(eb, "_call_gemini", call), mock.patch.object(dd, "fetch_wraps", return_value=[self.ARTS[1], self.ARTS[2]]), \
                mock.patch.object(dd, "fetch_hunt_news", return_value=[]), mock.patch("verify.check", return_value=[]):
            r = dd.run_ai(feat, sigs, [], {}, out, movers=MOVERS)
        self.assertEqual(r["attribution"]["lead"], "ai")       # 架空のAIは「金利の上昇」しか書かない → 改訂させる
        self.assertIn("深掘り:改訂", calls)
        self.assertEqual(r["coverage"]["lead_after"], "AI投資・半導体・データセンター")
        self.assertTrue(any("■原因の照合" in x for x in r["news"]))


class MorningFixTest(unittest.TestCase):
    """2026-12-12 朝の本番: 見方の記事・1社の記事が『重要な出来事』『市場の総括』に入った"""

    def test_soft_articles_not_key_events(self):
        t = [{"key": "AVGO", "kind": "us_stock", "label": "Broadcom Inc. +8.72%", "names": ["Broadcom"], "size": 9, "lang": "en", "query": "x"}]
        arts = [{"title": "Investor Stephanie Link sees opportunities in Broadcom and other stocks after Thursday's sell-off",
                 "description": "stocks fell after the sell-off", "source": "CNBC"},
                {"title": "Broadcom Is Emerging as Wall Street’s New Favorite AI Chip Stock", "description": "shares rally", "source": "Barron's"},
                {"title": "Broadcom shares jump after earnings beat and raised AI guidance", "description": "stock rally", "source": "Reuters"}]
        keys = R.key_events(R.rank(arts, t), targets=t)
        self.assertEqual([k["source"] for k in keys], ["Reuters"])

    def test_two_outlets_alone_not_key(self):
        arts = [{"title": "Fintech With Venezuelan Oil Stakes Is in IPO Talks With Banks", "description": "plans an IPO shares", "source": "Bloomberg"},
                {"title": "Venezuelan oil fintech weighs IPO with banks", "description": "IPO shares", "source": "Reuters"}]
        self.assertEqual(R.key_events(R.rank(arts, []), targets=[]), [])

    def test_is_wrap(self):
        self.assertTrue(R.is_wrap({"title": "S&P 500 rises 0.28% Friday but posts weekly loss"}, "us"))
        self.assertTrue(R.is_wrap({"title": "Wall Street halts a global sell-off after oil prices drop"}, "us"))
        self.assertFalse(R.is_wrap({"title": "Olenox Industries receives Nasdaq delisting notice"}, "us"))
        self.assertFalse(R.is_wrap({"title": "Principal Financial’s stock tumbles as Wall Street wakes up to cyber incident"}, "us"))
        self.assertTrue(R.is_wrap({"title": "日経平均2249円安、5万8000円割れ"}, "jp"))
        self.assertFalse(R.is_wrap({"title": "アドバンテスト株が反落"}, "jp"))

    def test_kabutan_title_dedupe(self):
        import deep_dive as D
        a = {"title": "シカゴ日経平均先物 大取終値比 810円高 （12月11日） 投稿日時： 2026/12/12 07:55[株探]"}
        b = {"title": "シカゴ日経平均先物 大取終値比 810円高 （12月11日）"}
        self.assertEqual(len(D._dedupe([a, b])), 1)


class SameMoverDedupeTest(unittest.TestCase):
    def test_one_key_event_per_mover(self):
        t = [{"key": "AVGO", "kind": "us_stock", "label": "Broadcom Inc. +8.72%", "names": ["Broadcom"], "size": 9, "lang": "en", "query": "x"}]
        arts = [{"title": "Broadcom shares jump after earnings beat and raised AI guidance", "description": "stock rally", "source": "Reuters"},
                {"title": "Broadcom stock surges as AI chip sales top forecasts", "description": "shares rally", "source": "CNBC"}]
        self.assertEqual(len(R.key_events(R.rank(arts, t), targets=t)), 1)

    def test_top_news_skips_same_summary(self):
        import econobot as eb
        ea = [{"title": "A Broadcom", "source": "CNBC", "key": True}, {"title": "B Broadcom", "source": "Barron's", "key": True},
              {"title": "C Fed", "source": "Reuters", "key": True}]
        econ = {"ok": True, "key_points": [{"text": "ブロードコム、AIチップ株として注目", "sources": [1, 2]},
                                           {"text": "FRB高官が利上げを示唆", "sources": [3]}]}
        top = eb.top_news(econ, ea)
        self.assertEqual([x.get("ja") for x in top], ["ブロードコム、AIチップ株として注目", "FRB高官が利上げを示唆"])


class BigPictureFirstTest(unittest.TestCase):
    """2026-12-12 Shio「個々の銘柄より、相場全体・半導体ETFのような大きい枠のほうが大事」"""
    FEAT = {"SPY": {"name": "S&P 500", "c1": 0.25, "z1": 0.19}, "^N225": {"name": "日経平均", "c1": -3.76, "z1": -1.94},
            "SMH": {"name": "半導体", "c1": 3.27, "z1": 0.81}, "XLE": {"name": "エネルギー", "c1": -4.81, "z1": -3.14},
            "XLV": {"name": "ヘルスケア", "c1": -0.1, "z1": -0.08}}
    CONTRIB = {"us": {"d1": {"items": [{"sym": "AVGO", "name": "ブロードコム", "ret": 8.72, "contrib": 0.6}]}}}

    def setUp(self):
        self.t = R.movers_of([], self.CONTRIB, self.FEAT)

    def test_market_then_sectors_then_stocks(self):
        kinds = [x["kind"] for x in self.t]
        self.assertEqual(kinds[:2], ["index", "index"])
        self.assertLess(kinds.index("us_sector"), kinds.index("us_stock"))
        keys = {x["key"] for x in self.t}
        self.assertIn("SMH", keys)          # z1 0.81 でも、市場との差 +3% の半導体ETFは探す
        self.assertNotIn("XLV", keys)

    def test_broad_articles_rank_above_single_stock(self):
        arts = [{"title": "Broadcom shares jump after earnings beat", "description": "stock rally", "source": "CNBC"},
                {"title": "Chip stocks rally as Broadcom results revive AI trade", "description": "semiconductor shares rise", "source": "Reuters"},
                {"title": "S&P 500 ends higher as oil slides, Nasdaq bounces", "description": "stocks rise", "source": "AP News"}]
        r = R.rank(arts, self.t)
        self.assertEqual([a["source"] for a in r], ["AP News", "Reuters", "CNBC"])
        self.assertEqual(r[0]["level"], 3)
        self.assertTrue(R.tag_of(r[1]).startswith("業種・市場"))
        self.assertTrue(R.tag_of(r[2]).startswith("動いた銘柄"))

    def test_single_stock_key_events_capped(self):
        t = [{"key": k, "kind": "us_stock", "label": f"{k} +9%", "names": [k], "size": 9, "lang": "en", "query": "x"}
             for k in ("Alpha", "Bravo", "Charlie")]
        arts = [{"title": "Alpha shares surge after earnings beat and raised guidance", "description": "stock rally", "source": "Reuters"},
                {"title": "Bravo stock jumps on record quarterly revenue forecast", "description": "shares rise", "source": "CNBC"},
                {"title": "Charlie soars as regulators approve merger deal", "description": "stock rally", "source": "Bloomberg"}]
        self.assertEqual(len(R.key_events(R.rank(arts, t), targets=t)), R.KEY_STOCKS)


class MarketWideNeedsMoveTest(unittest.TestCase):
    """2026-12-13: 「Nasdaq CEO Pushes for Global Effort to Fight Fraud」が市場全体の記事として先頭に出た"""

    def test_exchange_company_is_not_market(self):
        self.assertFalse(R.is_market_wide({"title": "Nasdaq CEO Pushes for Global Effort to Fight Fraud"}))
        self.assertTrue(R.is_market_wide({"title": "S&P 500 rises 0.28% Friday but posts weekly loss"}))
        t = R.movers_of([], {}, {"SPY": {"name": "S&P 500", "c1": 0.25, "z1": 0.2}})
        self.assertEqual(R.entity_hits({"title": "Nasdaq CEO Pushes for Global Effort to Fight Fraud"}, t), [])


class TitleTranslationTest(unittest.TestCase):
    """2026-12-14: 「相場を動かしたニュース」に英語の見出しのまま出る記事があった"""

    def test_parse_and_use_titles_ja(self):
        import econobot as eb
        ea = [{"title": "U.S. Stocks Up Ahead of Fed Decision", "source": "WSJ", "key": True, "description": "stocks rose"},
              {"title": "BP weathered takeover talk. Now investors want to know what it'll do with its Iran war windfall",
               "source": "CNBC", "key": True, "description": "BP"},
              {"title": "Oil falls 6%", "source": "Reuters", "key": True, "description": "oil"}]
        raw = json.dumps({"headline": "FRB会合を前に米国株が上昇", "key_points": [{"category": "株式", "text": "FRBの決定を前に米国株が上昇した", "sources": [1]}],
                          "sections": {"stock": [], "fed": [], "jobs": [], "earnings": []},
                          "titles_ja": [{"n": 1, "ja": "FRBの決定を前に米国株が上昇"},
                                        {"n": 2, "ja": "買収観測を乗り越えたBP、投資家はイラン戦争の特需の使い道に注目"},
                                        {"n": 3, "ja": "原油が8%下落"},          # 見出しに無い数字 → 使わない
                                        {"n": 9, "ja": "範囲外"}]})
        econ = eb.parse_summary(raw, ea)
        self.assertEqual(set(econ["titles_ja"]), {1, 2})
        top = eb.top_news(econ, ea)
        self.assertEqual(top[0]["ja"], "FRBの決定を前に米国株が上昇した")      # 要約の文があればそれを使う
        self.assertTrue(top[1]["ja"].startswith("買収観測を乗り越えたBP"))
        self.assertTrue(top[1].get("ja_title"))
        self.assertNotIn("ja", top[2])


class RoundupNotKeyTest(unittest.TestCase):
    def test_roundup_is_soft(self):
        self.assertTrue(R.is_soft({"title": "Oracle, Nvidia, Anthropic, Bristol Myers, Boeing, Meta, DJT, and More Stocks That Explain Today’s Market"}))
        self.assertTrue(R.is_soft({"title": "Stocks making the biggest moves midday: Nvidia, Tesla"}))
        self.assertFalse(R.is_soft({"title": "Wall Street falls with chip stocks; AI concerns linger"}))
        self.assertTrue(R.is_soft({"title": "Tesla stock gets price target cut but analyst keeps buy rating"}))
        self.assertTrue(R.is_soft({"title": "テスラ株、目標株価引き下げ後も買い推奨"}))


class RateLimitRetryTest(unittest.TestCase):
    """2026-12-16: 朝の分析で検索11本中5本が 429 で取れなかった。待ってやり直す"""

    def test_retry_on_429_then_success(self):
        import urllib.error
        calls, waits = [], []

        def get(url, label):
            calls.append(url)
            if len(calls) == 1:
                raise urllib.error.HTTPError(url, 429, "Too Many Requests", None, None)
            return [{"title": "S&P 500 falls as stocks slide", "publishedAt": "2099-01-01T00:00:00Z", "source": "Reuters"}]
        tg = [{"label": "米国株全体(S&P 500)", "kind": "index", "names": ["S&P 500"], "query": "S&P 500 stocks", "lang": "en", "level": 3}]
        out = R.fetch_hunt(tg, get, lambda a: True, limit=1, sleep=waits.append)
        self.assertEqual(len(calls), 2)
        self.assertEqual(waits, [5])
        self.assertEqual(len(out), 1)

    def test_other_errors_not_retried(self):
        waits = []

        def bad():
            raise ValueError("boom")
        with self.assertRaises(ValueError):
            R.with_retry(bad, sleep=waits.append)
        self.assertEqual(waits, [])

    def test_gives_up_after_waits(self):
        waits = []

        def bad():
            raise RuntimeError("HTTP Error 429: Too Many Requests")
        with self.assertRaises(RuntimeError):
            R.with_retry(bad, sleep=waits.append)
        self.assertEqual(waits, [5, 15])


class SwingTest(unittest.TestCase):
    """2026-12-16: 日経平均が −2.4% から +0.25% へ切り返した理由(昼の材料)を、終値どうしの比較では探していなかった"""

    BAR = {"date": "2026-12-16", "prev": 58000.0, "high": 58200.0, "low": 56608.0, "close": 58145.0}

    def test_rebound_detected(self):
        sw = R.swing_of("^N225", self.BAR)
        self.assertEqual(sw["dir"], "切り返し")
        self.assertEqual(sw["ext"], -2.4)
        self.assertIn("一時-2.40%まで下げた後、+0.25%で引けた", R.swing_text(sw))

    def test_small_range_ignored(self):
        self.assertIsNone(R.swing_of("^N225", {"date": "d", "prev": 100, "high": 100.8, "low": 99.5, "close": 100.2}))
        self.assertIsNone(R.swing_of("^SOX", {"date": "d", "prev": 100, "high": 102, "low": 99, "close": 101}))

    def test_fade_detected(self):
        sw = R.swing_of("^GSPC", {"date": "d", "prev": 100, "high": 102, "low": 99.8, "close": 100.1})
        self.assertEqual(sw["dir"], "失速")

    def test_swing_target_searched_first_after_index(self):
        sw = R.swing_of("^N225", self.BAR)
        ts = R.movers_of([], None, {}, swings=[sw])
        kinds = [t["kind"] for t in ts]
        self.assertEqual(kinds[:3], ["index", "index", "swing"])
        self.assertIn("切り返し", ts[2]["query"])
        self.assertEqual(ts[2]["lang"], "ja")

    def test_policy_queries_in_wide(self):
        labels = [t["label"] for t in R.wide_targets()]
        self.assertIn("米中・半導体の政策", labels)
        self.assertIn("日本の政策・海外", labels)


class SwingNewsTest(unittest.TestCase):
    """2026-12-17: 日本の昼に出た新華社の記事が、日経平均の切り返しに結び付かず44番目に並んだ"""

    def setUp(self):
        sw = R.swing_of("^N225", SwingTest.BAR)
        self.targets = R.movers_of([], None, {}, swings=[sw])
        self.label = next(t["label"] for t in self.targets if t["kind"] == "swing")

    def test_article_in_trading_hours_links_to_swing(self):
        a = {"title": "トランプ氏、半導体の対中輸出拡大に意欲－習主席と夕食会で、新華社", "publishedAt": "2026-12-16T03:10:00Z", "source": "Bloomberg"}
        self.assertIn(self.label, R.entity_hits(a, self.targets))

    def test_article_after_close_not_linked(self):
        a = {"title": "トランプ氏、半導体の対中輸出拡大に意欲", "publishedAt": "2026-12-16T09:10:00Z", "source": "Bloomberg"}
        self.assertNotIn(self.label, R.entity_hits(a, self.targets))

    def test_unrelated_article_in_hours_not_linked(self):
        a = {"title": "Air Force delays tanker program", "publishedAt": "2026-12-16T03:10:00Z", "source": "Reuters"}
        self.assertNotIn(self.label, R.entity_hits(a, self.targets))

    def test_news_block_lists_swing_articles(self):
        import deep_dive as dd
        arts = [{"title": "トランプ氏、半導体の対中輸出拡大に意欲－習主席と夕食会で、新華社", "publishedAt": "2026-12-16T03:10:00Z",
                 "source": "Bloomberg", "url": "https://www.bloomberg.co.jp/x"}]
        out = {"econ": {"ok": False}, "major": {"ok": False}, "econ_articles": arts, "major_articles": []}
        txt, _ = dd.news_block(out, hunted=[], targets=self.targets)
        self.assertIn("■取引時間中に出た記事", txt)
        self.assertIn(self.label + ": N1", txt)

    def test_text_when_low_above_prev(self):
        sw = R.swing_of("^SOX", {"date": "2026-12-16", "prev": 100, "high": 106.2, "low": 102.51, "close": 106})
        self.assertIn("上げ幅が一時+2.51%まで縮んだ後", R.swing_text(sw))


class SenateExportControlsTest(unittest.TestCase):
    """2026-12-21: 週末の米上院の対中AI半導体輸出規制法案の可決が「重要な出来事」から漏れた"""
    ARTS = [
        {"title": "Prediction market odds of Lutnick leaving Commerce fall after Senate hearing", "source": "CNBC"},
        {"title": "Chips Export Controls Pass Senate, Head to House for Votes", "source": "Bloomberg"},
        {"title": "Senate approves AI chip export control bills amid Nvidia scandal, sends to House", "source": "CNBC"},
        {"title": "Chip Export Controls Aimed at China Pass US Senate", "source": "Bloomberg.com"},
        {"title": "US Senate passes export-control legislation amid Nvidia concerns", "source": "Reuters"},
        {"title": "US Senate bans sexual relations between members and staff", "source": "Reuters"},
    ]

    def test_congress_name_is_not_a_shared_event(self):
        self.assertNotIn("senate", R._proper(self.ARTS[1]))

    def test_plural_forms_match(self):
        self.assertEqual(R._stem("chips"), "chip")
        self.assertEqual(R._stem("controls"), "control")
        self.assertEqual(R._stem("passes"), "pass")
        self.assertEqual(R._stem("class"), "class")
        cov = R.coverage(self.ARTS)
        self.assertGreaterEqual(cov[1], 3)    # 同じ出来事を3社以上が報道
        self.assertLessEqual(cov[5], 2)       # 上院の別の話題は同じ出来事にしない

    def test_passage_is_a_key_event_once(self):
        ranked = R.rank([dict(a) for a in self.ARTS])
        keys = [k["title"] for k in R.key_events(ranked)]
        exp = [t for t in keys if "xport" in t]
        self.assertEqual(len(exp), 1, keys)

    def test_roundup_is_soft(self):
        self.assertTrue(R.is_soft({"title": "米半導体輸出規制、爆発工場はロシア攻撃候補、27年も中国株期待－今朝の5本"}))
        self.assertTrue(R.is_soft({"title": "Five things you need to know to start your day"}))
        self.assertFalse(R.is_soft({"title": "米上院、先端AI半導体の輸出規制強化法案を可決－下院は21日審議へ"}))


class ContraTest(unittest.TestCase):
    """2026-12-19: 引けで S&P 500 +1.46% の日に、取引の途中の「U.S. Stocks Slide」「米国株はまちまち」が1本目になった"""
    def tg(self, mv):
        lab, names, q, lang = R.INDEX["SPY"]
        return [{"key": "SPY", "kind": "index", "label": f"{lab} {mv:+.2f}%", "names": names, "size": 100, "lang": lang, "query": q, "move": mv}]

    def test_headline_case_is_market_wide(self):
        self.assertTrue(R.is_market_wide({"title": "U.S. Stocks Slide on Inflation, Nvidia, AI Funding Fears"}))

    def test_opposite_direction_is_contra(self):
        a = {"title": "U.S. Stocks Slide on Inflation, Nvidia, AI Funding Fears"}
        self.assertTrue(R.contra(a, self.tg(1.46)))
        self.assertFalse(R.contra(a, self.tg(-1.2)))
        self.assertFalse(R.contra(a, self.tg(0.2)))    # 小さい動きの日は外さない
        self.assertTrue(R.contra({"title": "Wall Street ends mixed as investors weigh inflation"}, self.tg(1.46)))
        self.assertFalse(R.contra({"title": "Stocks surge, Nasdaq leaps more than 4% as tech powers rally"}, self.tg(1.46)))

    def test_contra_is_not_key(self):
        arts = [{"title": "U.S. Stocks Slide on Inflation, Nvidia, AI Funding Fears", "source": "Bloomberg"},
                {"title": "U.S. stocks rally as AI trade returns", "source": "CNBC"}]
        keys = [k["title"] for k in R.key_events(R.rank(arts, self.tg(1.46)), targets=self.tg(1.46))]
        self.assertNotIn(arts[0]["title"], keys)

    def test_foreign_market_bets_are_not_us_market(self):
        self.assertFalse(R.is_market_wide({"title": "Wall Street’s China Stock Bets Go Awry After 20% Market Rout"}))

    def test_week_ahead_is_soft(self):
        self.assertTrue(R.is_soft({"title": "Wall St Week Ahead Inflation data headlines holiday-shortened week"}))
        self.assertTrue(R.is_soft({"title": "日銀利上げでも円安圧力、日経平均には上昇余地も 今週の市場・予定"}))

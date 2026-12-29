"""1日の小さな動きを正しく書いた文を、食い違いとしない(2026-12-29)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import news_rank  # noqa: E402
import verify  # noqa: E402

FEAT = {"SPY": {"c1": -0.16, "c5": 1.61, "sd": 1.0}}


class SmallMoveTest(unittest.TestCase):
    def test_small_true_move_passes(self):
        self.assertEqual(verify.check_text("S&P 500は1日ベースで-0.16%と小幅に反落したものの", FEAT, "x"), [])

    def test_wrong_direction_is_still_caught(self):
        self.assertTrue(verify.check_text("米国株は下落した", FEAT, "x"))
        self.assertTrue(verify.check_text("米国株は小幅に上昇", {"SPY": {"c1": -0.9, "c5": -1.6, "sd": 0.5}}, "x"))

    def test_point_gain_is_not_a_strong_yen(self):
        jpy = {"JPY=X": {"c1": 0.04, "c5": 0.68, "sd": 0.5}}
        self.assertEqual(verify.check_text("日経平均が前日比+808円高となり", jpy, "x"), [])
        self.assertTrue(verify.check_text("急速な円高が重しとなった", jpy, "x"))

    def test_china_demand_needs_an_article(self):
        """2026-12-30: 大豆の輸入の記事から、鉄鋼・非鉄の上昇を「中国の需要回復期待」と書いた"""
        old, c = list(verify.BODIES), dict(verify.CHINA)
        try:
            verify.BODIES[:] = ["Soybeans Climb After China Scoops Up Cargoes demand", "Bitcoin slips as China chip curbs dent appetite"]
            verify.CHINA["c1"] = 0.25
            for t in ("中国の需要回復期待を背景に鉄鋼が買われた", "中国の資材買い集め報道が伝わった", "上海市場の反発を受け、買われた"):
                self.assertTrue(verify.unfounded(t), t)
            for t in ("中国の経済指標の動向に注意", "中国経済の回復ペースと需要動向", "対中規制が重しとなった", "上海総合は小幅に反発した"):
                self.assertFalse(verify.unfounded(t), t)
            verify.BODIES.append("China stimulus lifts copper")
            verify.CHINA["c1"] = 2.1
            self.assertFalse(verify.unfounded("中国の需要回復期待を背景に、上海株の反発を受けて買われた"))
        finally:
            verify.BODIES[:] = old
            verify.CHINA.clear()
            verify.CHINA.update(c)

    def test_quote_page_is_noise(self):
        self.assertTrue(news_rank.is_noise({"title": "ｉシェアーズ 日本株 医薬品の市場価格は「日経会社情報DIGITAL」。"}))


if __name__ == "__main__":
    unittest.main()

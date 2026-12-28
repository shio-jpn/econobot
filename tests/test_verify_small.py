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

    def test_quote_page_is_noise(self):
        self.assertTrue(news_rank.is_noise({"title": "ｉシェアーズ 日本株 医薬品の市場価格は「日経会社情報DIGITAL」。"}))


if __name__ == "__main__":
    unittest.main()

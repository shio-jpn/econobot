"""いまの相場(market_now.py)の試験。通信はしない。12/22 に手作業で答えた時の誤りを、値を作って確かめる"""
import os
import sys
import unittest
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import market_now as M  # noqa: E402


def ts(d, h, m=0):
    return int(datetime(2026, 12, d, h, m, tzinfo=M.JST).timestamp())


NOW = ts(22, 16, 30)
CLOSE = ts(22, 6)


def chart(price, prev, t, bars=(), start=ts(22, 23, 30), end=ts(23, 6)):
    return {"meta": {"regularMarketPrice": price, "previousClose": prev, "regularMarketTime": t, "currentTradingPeriod": {"regular": {"start": start, "end": end}}},
            "timestamp": [b[0] for b in bars], "indicators": {"quote": [{"close": [b[1] for b in bars]}]}}


FX = chart(1.07, 1.07, NOW, [(ts(22, 5, 45), 1.07), (NOW, 1.07)])


class QuoteTest(unittest.TestCase):
    def test_stopped_us_value_is_replaced_by_frankfurt(self):
        """米国の時間外は10時の -0.3% で止まっている。16時からのフランクフルトの値を使う"""
        us = chart(100, 99, CLOSE, [(ts(22, 5, 45), 100), (ts(22, 9, 45), 99.7)])
        de = chart(90, 93, ts(22, 16, 15), [(ts(22, 5, 45), 93), (ts(22, 16, 15), 89.7)])
        q = M.us_quote(us, de, FX, NOW)
        self.assertEqual((q["after"]["via"], q["after"]["ok"]), ("フランクフルト", True))
        self.assertAlmostEqual(q["after"]["ret"], -3.55, places=1)
        self.assertAlmostEqual(q["day"], 1.01, places=2)
        self.assertEqual(M.us_quote(us, None, FX, NOW)["after"]["ret"], -0.3)

    def test_old_reference_is_marked_rough(self):
        """基準のずれが大きい(古い値)か、引けの前に取引が無い時は、米国の終値と直接比べて「目安」にする"""
        us = chart(100, 99, CLOSE)
        for ref in ((ts(22, 5, 45), 91), (ts(22, 1, 45), 93.4)):
            q = M.us_quote(us, chart(90, 93, NOW, [ref, (ts(22, 16, 15), 90.65)]), FX, NOW)
            self.assertFalse(q["after"]["ok"])
            self.assertAlmostEqual(q["after"]["ret"], -3.0, places=1)

    def test_korea_uses_official_previous_close(self):
        k = chart(1182000, 1247000, ts(22, 15), [(ts(21, 17, 45), 1225000), (ts(22, 15), 1182000)], ts(22, 9), ts(22, 15))
        self.assertEqual(M.session_quote(k)["ret"], -5.21)

    def test_index_time_is_the_close(self):
        self.assertEqual(M.session_quote(chart(7349, 7301, ts(22, 6, 43)))["t"], CLOSE)


def world(us_after=-3.6, jp=-3.0, big=0.4, jp_big=0.7, stale=False):
    """全記号の値を作る。stale=True は米国の値が10時で止まり、フランクフルトも取れない朝"""
    last = ts(22, 10) if stale else ts(22, 16, 15)
    by = {M.FX: FX}
    for gid, _, reg, xs in M.GROUPS:
        for s, _, p in xs:
            if reg == "us":
                r = big if gid == "us_big" else us_after
                by[s] = chart(100, 99, CLOSE, [(ts(22, 5, 45), 100), (ts(22, 9, 45), 100 + (r if stale else -0.3))])
                if not stale:
                    by[p] = chart(1, 1, last, [(ts(22, 5, 45), 100 / 1.07), (last, (100 + r) / 1.07)])
            else:
                r = jp_big if gid == "jp_big" else jp
                by[s] = chart(100 + r, 100, ts(22, 15, 30), (), ts(22, 9), ts(22, 15, 30))
    for s, _ in M.INDEXES:
        by[s] = chart(99, 100, NOW, [(CLOSE + i * 900, 100 - (i > 8) * (i < 13) * 0.2 * (i - 8) - (i >= 13)) for i in range(40)])
    by["^GSPC"] = chart(101, 100, CLOSE)
    return by.get


class BuildTest(unittest.TestCase):
    ART = [{"title": t, "source": s, "url": "https://example.com", "t": ts(22, 12)} for t, s in (
        ("Asian chip stocks slide as US export curbs loom", "Reuters"), ("Chip shares fall on export controls bill", "CNBC"),
        ("半導体の輸出規制、法案を可決", "日本経済新聞"), ("Fed officials talk about yields", "BBC News"))]

    def _build(self, get, q="半導体", arts=None):
        return M.build(q, now=NOW, get=get, hunt_fn=lambda t, n: (self.ART if arts is None else arts, None))

    def test_chip_only_drop(self):
        r = self._build(world())
        self.assertEqual((r["verdict"]["kind"], r["verdict"]["dir"]), ("chip", -1))
        c = r["causes"]["chip"][0]
        self.assertEqual((c["id"], c["level"], c["linked_outlets"]), ("trade", "理由", 2))
        self.assertNotIn("rates", [x["id"] for x in r["causes"]["chip"]])       # 半導体と結び付かない金利の記事は入れない
        self.assertEqual((M.hm(r["timing"]["from"]), r["timing"]["ret"] < 0), ("12/22 08:00", True))
        self.assertIn("-3.6", M.text(r))

    def test_broad_drop_and_calm(self):
        self.assertEqual(self._build(world(big=-2.5, jp_big=-2.0))["verdict"]["kind"], "broad")
        self.assertEqual(self._build(world(us_after=0.2, jp=0.1, big=0.1, jp_big=0.1))["verdict"]["kind"], "calm")

    def test_stopped_values_are_not_now(self):
        """値が止まっている時は「いま」の中央値を出さず、確かめられていないことに書く"""
        r = self._build(world(us_after=-0.4, stale=True))
        self.assertNotIn("after", next(g for g in r["groups"] if g["id"] == "us_chip"))
        self.assertTrue(any("10時で止まり" in g for g in r["gaps"]))
        self.assertLess(r["verdict"]["size"], -2.5)                             # 判定は、値がある日本・アジアで行う

    def test_japan_open_while_us_futures_are_closed(self):
        """12/25: 米国の先物が休みの日に、日本が開いていても1度も公開しなかった"""
        g = world(us_after=0.1, jp=-2.0, jp_big=-0.1, stale=True)
        old = chart(100.5, 100, ts(20, 3), [(ts(19, 20) + i * 900, 100) for i in range(8)])
        get = lambda s: old if s in ("ES=F", "NQ=F") else g(s)
        r = M.build("半導体", now=ts(22, 15, 50), get=get, hunt_fn=lambda t, n: ([], None))
        self.assertTrue(M.open_markets(r, ts(22, 15, 50)))
        self.assertFalse(M.open_markets(r, ts(22, 22, 10)))
        self.assertIn("米国の先物は休み", r["verdict"]["text"])
        self.assertTrue(any("先物は休み" in x for x in r["gaps"]))

    def test_one_outlet_or_wrong_direction_is_background(self):
        up = [dict(a, title="Chip stocks rise despite export curbs", source=s) for a, s in zip(self.ART, ("Reuters", "CNBC"))]
        r = self._build(world(), arts=up)
        self.assertEqual(r["causes"]["chip"][0]["level"], "背景")
        self.assertTrue(any("2社以上" in g for g in r["gaps"]))
        old = [dict(a, t=ts(20, 1)) for a in self.ART]
        self.assertEqual(self._build(world(), arts=old)["causes"]["chip"], [])

    def test_policy_words_are_not_price_moves(self):
        """「利上げ」「値下げ」「売り上げ」は値動きの言葉ではない(12/22 の本番で「日銀利上げ」を値上がりと数えた)"""
        for w in ("日銀利上げを注視", "メモリー値上げへ", "半導体の売り上げ増"):
            self.assertFalse(M._UP.search(w), w)
        self.assertFalse(M._DOWN.search("FRBの利下げ観測"))
        self.assertTrue(M._UP.search("上げ幅を拡大") and M._DOWN.search("下げ幅を拡大"))

    def test_topics(self):
        for q, t in (("なぜ夜間取引で半導体が下落しているのか", "chip"), ("日経平均はなぜ下がった", "jp"), ("米国株の先物が安い理由", "us"), ("金利の上昇", "rates"), ("円安の理由", "fx")):
            self.assertEqual(M.topic_of(q)[0], t)
        self.assertEqual(M.topic_of("", {"kind": "chip"})[0], "chip")


if __name__ == "__main__":
    unittest.main()

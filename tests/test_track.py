"""見立ての答え合わせ(track.py)の試験。通信はせず、作ったデータで確かめる"""
import os
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import track as T  # noqa: E402


def days(n, start=date(2026, 11, 2)):
    out, d = [], start
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def series(vals, start=date(2026, 11, 2)):
    return list(zip(days(len(vals), start), vals))


class TrackTest(unittest.TestCase):
    def test_classify_and_band(self):
        self.assertEqual(T.band(1.2), round(0.25 * 1.2 * 5 ** 0.5, 2))
        self.assertEqual(T.classify(1.0, 0.67), "上昇")
        self.assertEqual(T.classify(-1.0, 0.67), "下落")
        self.assertEqual(T.classify(0.5, 0.67), "もみ合い")
        self.assertIsNone(T.classify(None, 0.67))

    def _res(self, d_us, d_jp, us="下落", jp="上昇", ok=True, reused=None):
        ai = {"ok": ok, "chief": {"headline": "見出し", "confidence": "中", "root_cause": {"summary": "根本"},
                                  "forecast": {"us": {"dir": us, "reason": "理由US"}, "jp": {"dir": jp, "reason": "理由JP"}}}}
        if reused:
            ai["reused_from"] = reused
        return {"updated": f"{d_us}T08:00+09:00", "asof": {"us": d_us, "jp": d_jp}, "ai": ai}

    def test_record_evaluate_and_summary(self):
        us = series([100, 101, 102, 103, 104, 105, 106, 107])          # 5営業日で+5%近く上昇
        jp = series([200, 199, 198, 199, 200, 200.5, 200.2, 200])      # ほぼ横ばい
        tr = T.empty()
        closes = {"us": us[:3], "jp": jp[:3]}
        n = T.record(tr, self._res(us[2][0], jp[2][0]), closes, {"us": 0.7, "jp": 1.5})
        self.assertEqual(n, 2)
        self.assertEqual(tr["items"][0]["status"], "pending")
        # まだ5営業日たっていない
        self.assertEqual(T.evaluate(tr, {"us": us[:5], "jp": jp[:5]}, {}, {}, {}), 0)
        self.assertEqual(tr["items"][0]["remaining"], 3)
        rows = {"SPY": us, "^N225": jp}
        self.assertEqual(T.evaluate(tr, {"us": us, "jp": jp}, rows, {}, {}), 2)
        it_us = next(x for x in tr["items"] if x["market"] == "us")
        it_jp = next(x for x in tr["items"] if x["market"] == "jp")
        self.assertEqual((it_us["actual"], it_us["hit"]), ("上昇", False))     # 下落と予想して外れ
        self.assertEqual(it_us["ret5"], round((107 / 102 - 1) * 100, 2))
        self.assertEqual(it_us["eval_date"], us[7][0])
        self.assertEqual((it_jp["actual"], it_jp["hit"]), ("もみ合い", False))
        self.assertIn("S&P 500(SPY)", it_us["facts"])
        s = T.summary(tr)
        self.assertEqual((s["all"]["n"], s["all"]["hit"]), (2, 0))
        self.assertEqual(s["by_market"]["us"]["n"], 1)

    def test_record_replaces_pending_and_skips_reused(self):
        us = series([100, 101, 102])
        tr = T.empty()
        T.record(tr, self._res(us[2][0], us[2][0], us="下落"), {"us": us, "jp": []}, {"us": 0.7})
        T.record(tr, self._res(us[2][0], us[2][0], us="上昇"), {"us": us, "jp": []}, {"us": 0.7})   # 夕方の更新
        self.assertEqual([x["dir"] for x in tr["items"]], ["上昇"])
        self.assertEqual(T.record(tr, self._res(us[2][0], us[2][0], reused="2026-11-26T21:29"), {"us": us}, {}), 0)
        self.assertEqual(T.record(tr, self._res(us[2][0], us[2][0], ok=False), {"us": us}, {}), 0)
        # 終値の最新日が基準日と違う(データ遅れ)なら保存しない
        self.assertEqual(T.record(tr, self._res("2026-12-31", "2026-12-31"), {"us": us, "jp": us}, {}), 0)

    def test_reflect_and_context(self):
        us = series([100, 101, 102, 103, 104, 105, 106, 107])
        tr = T.empty()
        T.record(tr, self._res(us[2][0], us[2][0]), {"us": us[:3], "jp": []}, {"us": 0.7, "jp": 1.0})
        T.evaluate(tr, {"us": us}, {"SPY": us}, {}, {})
        prompts = []

        def ask(p, schema, label):
            prompts.append(p)
            return {"kind": "方向の読み違い", "why": "金利低下で買い戻された。", "missed": ["売られ過ぎ"], "lesson": "VIXが高い時は下落の予想を控えめにする"}
        self.assertEqual(T.reflect(tr, ask), 1)
        self.assertIn("予想: 下落", prompts[0])
        self.assertIn("外れ", prompts[0])
        self.assertEqual(T.reflect(tr, ask), 0)             # 考察済みは聞き直さない
        T.summary(tr)
        ctx = T.context(tr, {"us": 0.7, "jp": 1.0})
        self.assertIn("もみ合いの幅は米国 ±0.7%", ctx)
        self.assertIn("VIXが高い時は下落の予想を控えめにする", ctx)
        self.assertIn("予想「下落」→ 実際「上昇」(外れ)", ctx)

    def test_reflect_failure_keeps_for_next_run(self):
        us = series([100, 101, 102, 103, 104, 105, 106, 107])
        tr = T.empty()
        T.record(tr, self._res(us[2][0], us[2][0]), {"us": us[:3], "jp": []}, {"us": 0.7})
        T.evaluate(tr, {"us": us}, {"SPY": us}, {}, {})

        def ask(p, schema, label):
            raise RuntimeError("1日の上限")
        self.assertEqual(T.reflect(tr, ask), 0)
        it = tr["items"][0]
        self.assertNotIn("reflection", it)
        self.assertTrue(it["reflection_fallback"].startswith("その5営業日の動き"))

    def test_empty_context_has_band_only(self):
        ctx = T.context(T.empty(), {"us": 0.7, "jp": 1.0})
        self.assertIn("採点のしかた", ctx)
        self.assertNotIn("これまでの成績", ctx)


if __name__ == "__main__":
    unittest.main()


class BaselineTest(unittest.TestCase):
    """比べる基準(2026-11-30): 考えずに毎回同じ答えを出した場合の的中率と比べる"""
    def test_baseline_counts_and_edge(self):
        ev = [{"status": "evaluated", "actual": a, "hit": h, "prev5": p, "band": 1.0}
              for a, h, p in [("上昇", True, 2.0), ("上昇", False, -2.0), ("下落", True, -3.0), ("もみ合い", False, 0.5)]]
        b = T.baseline(ev)
        self.assertEqual(b["always_up"]["hit"], 2)
        self.assertEqual(b["majority"]["dir"], "上昇")
        self.assertEqual(b["momentum"]["hit"], 3)      # 2.0→上昇 / -2.0→下落(外れ) / -3.0→下落 / 0.5→もみ合い
        self.assertEqual(b["edge"], 0)                 # 予想 2/4 と 基準 2/4
        self.assertEqual(T.baseline([]), {})

    def test_evaluate_fills_prev5_and_context_mentions_baseline(self):
        r = series([100 + i for i in range(30)])
        tr = {"items": []}
        for i in range(6, 18):
            tr["items"].append({"id": f"us:{r[i][0]}", "market": "us", "base_date": r[i][0], "dir": "下落", "band": 0.2,
                                "status": "pending", "confidence": "中"})
        T.evaluate(tr, {"us": r, "jp": []}, {}, {}, {})
        ev = [x for x in tr["items"] if x["status"] == "evaluated"]
        self.assertTrue(ev and all(x.get("prev5") is not None for x in ev))
        s = T.summary(tr)
        self.assertEqual(s["baseline"]["always_up"]["pct"], 100)
        self.assertLess(s["baseline"]["edge"], 0)
        txt = T.context(tr, {"us": 0.5, "jp": 0.6})
        self.assertIn("比べる基準", txt)
        self.assertIn("基準を下回っている", txt)


class PriorTest(unittest.TestCase):
    """統計での補正(2026-12-08 的中 0/4 を受けて): もみ合いは少なく、勢いを追う予想は当たりにくい"""
    def _wave(self, tail):
        import math as _m
        v = [1000 + 30 * _m.sin(i / 3) + i for i in range(260)] + tail
        return series(v)

    def test_shape_after_big_drop(self):
        r = self._wave([])
        last = r[-1][1]
        r = series([x for _, x in r] + [last * (1 - 0.015 * k) for k in range(1, 6)])
        p = T.prior("us", {"us": r})
        self.assertTrue(p["key"].startswith("down/"))
        self.assertGreater(p["上昇"], p["下落"])
        self.assertIsNone(T.prior("us", {"us": r[:100]}))

    def test_blend(self):
        pr = {"上昇": 46, "下落": 30, "もみ合い": 24}
        self.assertEqual(T.blend("もみ合い", "高", pr), "上昇")   # 24+15 < 46
        self.assertEqual(T.blend("下落", "高", pr), "上昇")      # 30+15 < 46
        self.assertEqual(T.blend("下落", "高", {"上昇": 36, "下落": 34, "もみ合い": 30}), "下落")
        self.assertEqual(T.blend("下落", "低", {"上昇": 36, "下落": 34, "もみ合い": 30}), "下落")
        self.assertEqual(T.blend("上昇", "低", pr), "上昇")
        self.assertEqual(T.blend("もみ合い", "中", None), "もみ合い")

    def test_adjust_record_and_score(self):
        r = self._wave([])
        res = {"ai": {"ok": True, "chief": {"confidence": "中", "forecast": {"us": {"dir": "もみ合い", "reason": "x"}}}},
               "asof": {"us": r[-1][0]}, "updated": "2026-12-08T07:00"}
        T.adjust(res, {"us": r})
        f = res["ai"]["chief"]["forecast"]["us"]
        self.assertEqual(f["ai_dir"], "もみ合い")
        self.assertEqual(f["dir"], "上昇")
        self.assertIn("shape", f["prior"])
        T.adjust(res, {"us": r})                     # 2回かけても元の見立ては残る
        self.assertEqual(f["ai_dir"], "もみ合い")
        tr = {"items": []}
        self.assertEqual(T.record(tr, res, {"us": r}, {"us": 0.1}), 1)
        it = tr["items"][0]
        self.assertEqual((it["dir"], it["ai_dir"]), ("上昇", "もみ合い"))
        r2 = series([x for _, x in r] + [r[-1][1] * 1.05] * 5)
        T.evaluate(tr, {"us": r2, "jp": []}, {}, {}, {})
        self.assertTrue(it["hit"])
        self.assertFalse(it["ai_hit"])
        self.assertTrue(it["prior_hit"])
        s = T.summary(tr)
        self.assertEqual((s["ai_only"]["hit"], s["prior_only"]["hit"]), (0, 1))
        self.assertIn("過去25年", T.prior_lines({"us": r, "jp": []}))


class BandMissingTest(unittest.TestCase):
    def test_band_recomputed_when_saved_without(self):
        import math as _m
        r = series([1000 + 20 * _m.sin(i) for i in range(40)])
        tr = {"items": [{"id": "us:x", "market": "us", "base_date": r[30][0], "dir": "上昇", "band": None, "status": "pending"}]}
        T.evaluate(tr, {"us": r, "jp": []}, {}, {}, {})
        it = tr["items"][0]
        self.assertEqual(it["status"], "evaluated")
        self.assertIsNotNone(it["band"])
        self.assertIn(it["actual"], T.DIRS)


class LoadSafetyTest(unittest.TestCase):
    """2026-12-10: 一時的に読めない時に空から始めて保存すると、記録が全部消える"""
    def test_track_load(self):
        def boom(p):
            raise TimeoutError("x")
        self.assertIsNone(T.load(boom))
        self.assertIsNone(T.load(lambda p: (None, b"{broken")))
        self.assertEqual(T.load(lambda p: (None, None))["items"], [])        # ファイルが無い(初回)は空から
        self.assertEqual(len(T.load(lambda p: (None, b'{"items":[{"id":1}]}'))["items"]), 1)

    def test_memory_load(self):
        import memory as M

        def boom(p):
            raise TimeoutError("x")
        self.assertIsNone(M.load(boom))
        self.assertIsNone(M.load(lambda p: (None, b"[1,2]")))
        self.assertEqual(M.load(lambda p: (None, None))["records"], [])


class RangeTest(unittest.TestCase):
    """2026-12-10 値幅の予想(方向は25年で「いつも上昇」を超えられないが、動く大きさは当たる)"""
    def _closes(self, n=80, vix=None):
        import math
        vals = [100 * (1 + 0.01 * math.sin(i)) for i in range(n)]
        c = {"us": series(vals), "jp": series(vals)}
        if vix is not None:
            c["vix"] = series([vix] * n)
        return c

    def test_range_with_and_without_vix(self):
        c = self._closes(vix=16)
        r = T.vol_range("us", c)
        self.assertEqual(r["how"], "mix")
        self.assertLess(r["p68"], r["p90"])
        self.assertLess(r["lo"], c["us"][-1][1])
        self.assertGreater(r["hi"], c["us"][-1][1])
        r2 = T.vol_range("us", self._closes())
        self.assertEqual(r2["how"], "sd")
        self.assertIsNone(T.vol_range("us", {"us": series([100] * 5)}))

    def test_vix_after_base_day_is_not_used(self):
        c = self._closes(vix=16)
        c["vix"][-1] = (c["vix"][-1][0], 80)        # 同じ日
        c["vix"].append(("2099-01-01", 500))        # 基準日より後(使わない)
        self.assertEqual(T._vix_at(c, c["us"][-1][0]), 80)

    def test_range_scored_and_summarized(self):
        c = self._closes(n=90, vix=16)
        base = c["us"][-6][0]
        tr = T.empty()
        it = {"id": "us:" + base, "market": "us", "base_date": base, "dir": "上昇", "band": 0.5, "status": "pending",
              "range": {"p68": 0.1, "p90": 100}}
        tr["items"].append(it)
        T.evaluate(tr, c, {}, {}, {})
        self.assertEqual(it["status"], "evaluated")
        self.assertIn("range_hit", it)
        self.assertTrue(it["range90_hit"])
        s = T.summary(tr)
        self.assertEqual(s["range90"]["n"], 1)
        self.assertIn("us", s["bench"])

    def test_adjust_attaches_range_and_numbers(self):
        c = self._closes(n=220, vix=16)
        res = {"ai": {"ok": True, "chief": {"confidence": "中", "forecast": {"us": {"dir": "下落", "reason": "x"}}}}}
        T.adjust(res, c)
        f = res["ai"]["chief"]["forecast"]["us"]
        self.assertIn("range", f)
        self.assertIn(f["range"]["p68"], T.numbers({"us": 0.7}, c))
        self.assertIn("値幅の目安", T.prior_lines(c))


class CarryTest(unittest.TestCase):
    """2026-12-15: 夜の米国が大きく動いた翌朝の日本の予想は、その持ち越し分の向きにする"""

    @staticmethod
    def closes(spx_last):
        days = [(date(2026, 1, 1) + timedelta(days=i)).isoformat() for i in range(80)]
        jp = [(d, 100 + (i % 2) * 0.5) for i, d in enumerate(days)]          # ふだんの1日の値動き 約0.5%
        us = [(d, 100.0) for d in days] + [((date(2026, 1, 1) + timedelta(days=80)).isoformat(), 100 + spx_last)]
        us[-2] = (days[-1], 100.0)
        return {"jp": jp, "us": us}

    def test_big_us_drop_turns_jp_down(self):
        cl = self.closes(-3.0)
        cy = T.carry(cl)
        self.assertEqual(cy["dir"], "下落")
        self.assertAlmostEqual(cy["exp"], -1.8)
        res = {"ai": {"chief": {"confidence": "中", "forecast": {"jp": {"dir": "上昇"}, "us": {"dir": "上昇"}}}}}
        T.adjust(res, cl)
        f = res["ai"]["chief"]["forecast"]
        self.assertEqual(f["jp"]["dir"], "下落")
        self.assertEqual(f["jp"]["ai_dir"], "上昇")
        self.assertNotIn("carry", f["us"])
        self.assertIn("「下落」にする", T.carry_line(cl))

    def test_small_us_move_keeps_forecast(self):
        cl = self.closes(0.3)
        self.assertIsNone(T.carry(cl)["dir"])
        res = {"ai": {"chief": {"confidence": "中", "forecast": {"jp": {"dir": "もみ合い"}}}}}
        T.adjust(res, cl)
        self.assertEqual(res["ai"]["chief"]["forecast"]["jp"]["dir"], "もみ合い")

    def test_no_us_session_after_jp_close(self):
        cl = self.closes(-3.0)
        cl["us"] = cl["us"][:-2]
        self.assertIsNone(T.carry(cl))

    def test_carry_hit_scored(self):
        tr = T.empty()
        tr["items"].append({"carry": {"dir": "下落"}, "actual": "下落", "status": "evaluated", "hit": True, "market": "jp", "base_date": "2026-01-01", "eval_date": "2026-01-08", "carry_hit": True})
        self.assertEqual(T.summary(tr)["carry_only"], {"n": 1, "hit": 1, "pct": 100})


class FuturesTest(unittest.TestCase):
    """2026-12-21: シカゴの日経平均先物の乖離で、今日の向きと日本の5日予想を決める"""

    def closes(self, fut, t=None):
        cl = CarryTest.closes(0.3)
        last = cl["jp"][-1][0]
        cl["fut"] = (t or f"{(date.fromisoformat(last) + timedelta(days=1)).isoformat()}T22:00", fut)
        return cl, cl["jp"][-1][1]

    def test_gap_and_hit_rate(self):
        cl, base = self.closes(0)
        cl["fut"] = (cl["fut"][0], base * 1.012)
        fg = T.fut_gap(cl)
        self.assertEqual(fg["dir"], "上昇")
        self.assertAlmostEqual(fg["gap"], 1.2)
        self.assertEqual(fg["hist"], 90)
        self.assertEqual(T.fut_hit(-0.1), 59)

    def test_futures_before_jp_close_is_ignored(self):
        cl, base = self.closes(0)
        cl["fut"] = (f"{cl['jp'][-1][0]}T05:00", base * 1.02)   # 日本の引けより前の値
        self.assertIsNone(T.fut_gap(cl))

    def test_futures_drive_jp_five_day(self):
        cl, base = self.closes(0)
        cl["fut"] = (cl["fut"][0], base * 0.97)
        cy = T.carry(cl)
        self.assertEqual((cy["how"], cy["dir"]), ("fut", "下落"))
        cl["fut"] = (cl["fut"][0], base * 1.001)     # 幅の内側は上昇
        self.assertEqual(T.carry(cl)["dir"], "上昇")
        res = {"ai": {"chief": {"confidence": "中", "forecast": {"jp": {"dir": "もみ合い"}}}}}
        T.adjust(res, cl)
        self.assertEqual(res["ai"]["chief"]["forecast"]["jp"]["dir"], "上昇")
        self.assertIn("シカゴの日経平均先物", T.carry_line(cl))

    def test_record_and_evaluate_day(self):
        cl, base = self.closes(0)
        cl["fut"] = (cl["fut"][0], base * 0.99)
        tr = T.empty()
        self.assertEqual(T.record_day(tr, cl, "2026-03-22T08:00+09:00"), 1)
        self.assertEqual(T.record_day(tr, cl, "2026-03-22T08:05+09:00"), 1)   # 同じ日は置き換え
        self.assertEqual(len(tr["days"]), 1)
        self.assertEqual(T.evaluate_days(tr, cl), 0)      # 次の終値がまだ無い
        nxt = (date.fromisoformat(cl["jp"][-1][0]) + timedelta(days=1)).isoformat()
        cl["jp"] = cl["jp"] + [(nxt, base * 0.995)]
        self.assertEqual(T.evaluate_days(tr, cl), 1)
        d = tr["days"][0]
        self.assertTrue(d["hit"])
        self.assertEqual(d["actual"], "下落")
        s = T.summary(tr)["day"]
        self.assertEqual((s["n"], s["hit"], s["hist"]), (1, 1, 78))


class FetchFutTest(unittest.TestCase):
    def test_uses_last_bar_before_cme_close(self):
        import deep_dive as dd
        from datetime import datetime, timezone
        now = datetime(2026, 12, 21, 23, 5, tzinfo=timezone.utc)   # 12/22 8:05 JST
        ts = [int(datetime(2026, 12, 21, h, 0, tzinfo=timezone.utc).timestamp()) for h in (20, 21, 22)]
        ts.append(int(datetime(2026, 12, 21, 23, 0, tzinfo=timezone.utc).timestamp()))
        j = {"timestamp": ts, "indicators": {"quote": [{"close": [61000.0, 61100.0, None, 61500.0]}]}}
        t, v = dd.fetch_fut(now, get=lambda s, h: j)
        self.assertEqual((t, v), ("2026-12-21T22:00", 61100.0))   # 再開後(23:00)の値は使わない

"""報道に書かれたことだけを載せる(2026-12-26 夕方の「規制法成立」の誤り)。英語のまま確かめてから訳す"""
import re
import unittest

import econobot as eb
import faithful as F

E = [{"title": "Trump to sign chip bill", "source": "Bloomberg", "description": ""},
     {"title": "トランプ氏は法案署名へ", "source": "日本経済新聞", "description": ""},
     {"title": "規制法成立なら混乱と中国", "source": "Reuters", "description": ""},
     {"title": "Acme plans to raise spending 5%", "source": "CNBC", "description": "Acme Inc. said the U.S. unit will raise spending 5% next year. Shares rose on the news in early trading. This sentence was cut off by the fe..."}]
JA = {"Trump to sign chip bill": "トランプ氏、半導体法案に署名へ", "Acme plans to raise spending 5%": "アクメ、支出を5%増やす計画",
      "Acme Inc. said the U.S. unit will raise spending 5% next year.": "アクメは、米国部門が来年支出を5%増やす予定だと述べた。",
      "Shares rose on the news in early trading.": "株価は取引の序盤にこのニュースを受けて上昇した。"}


def econ():
    return {"ok": True, "headline": "規制法成立", "titles_ja": {1: "トランプ氏が署名した"},
            "key_points": [{"text": "業界全体が投資を加速", "detail": "作った文。", "why": "作った理由。", "sources": [4]},
                           {"text": "規制法が成立", "detail": "規制法が成立した。", "why": None, "sources": [1, 2, 3]}],
            "sections": {"stock": [{"title": "規制法成立", "text": "規制法が成立した。", "why": "理由。", "effect": "影響。", "sources": [2, 3]}]}}


class Desk:
    """照合・翻訳の代わり。no: 原文の照合で外す行 / ja: 訳 / back: 訳の照合で外す訳"""
    def __init__(self, no=(), ja=JA, back=(), down=()):
        self.no, self.ja, self.back, self.down, self.log = no, ja, back, down, []

    def __call__(self, prompt, schema, label):
        self.log.append((label, prompt))
        if any(d in label for d in self.down):
            raise RuntimeError("上限")
        if "翻訳" in label:
            rows = re.findall(r"^\[(\d+)\] [HS]: (.+)$", prompt, re.M)
            return {"results": [{"n": int(n), "ja": self.ja.get(t, "")} for n, t in rows]}
        rows = re.findall(r"^\[(\d+)\] (.+(?:\n    訳: .+)?)$", prompt, re.M)
        return {"results": [{"n": int(n), "ok": not any(x in t for x in (self.back if "訳と" in label else self.no))} for n, t in rows]}


def run(desk, major=None, marts=()):
    return F.ground(econ(), E, major or {"ok": False, "items": []}, list(marts), desk, eb._ja_numbers)


class GroundTest(unittest.TestCase):
    def test_english_is_checked_before_translation(self):
        d = Desk()
        e, _ = run(d)
        self.assertEqual([x[0] for x in d.log], ["報道どうしの照合(原文)", "確かめた英文の翻訳", "訳と英文の照合"])
        first = d.log[0][1].split("{lines}")[0]
        self.assertIn("(CNBC) Acme Inc. said the U.S. unit will raise spending 5% next year.", first)   # 原文のまま照らす
        self.assertNotRegex(first, "作った|規制法が成立した|アクメ")   # AIの文と訳は、照合の材料にしない
        k = e["key_points"]
        self.assertEqual((k[0]["text"], k[0]["why"]), ("アクメ、支出を5%増やす計画", None))
        self.assertEqual(k[0]["detail"], JA["Acme Inc. said the U.S. unit will raise spending 5% next year."] + JA["Shares rose on the news in early trading."])
        self.assertEqual((k[1]["text"], e["headline"], e["lead"]["source"]), ("トランプ氏は法案署名へ", "トランプ氏は法案署名へ", "日本経済新聞"))
        self.assertIn("「規制法成立なら混乱と中国」(Reuters)", k[1]["detail"])
        self.assertNotRegex(str(e), "成立した|署名した|作った|加速")
        self.assertEqual(e["titles_ja"][1], "トランプ氏、半導体法案に署名へ")   # 一覧の見出しの訳も作り直す

    def test_rejected_original_is_never_translated(self):
        d = Desk(no=["Shares rose"])
        self.assertNotIn("上昇", run(d)[0]["key_points"][0]["detail"])
        self.assertNotIn("Shares rose", d.log[1][1])

    def test_bad_translation_falls_back_to_english(self):
        T = "Acme plans to raise spending 5%"
        for desk in (Desk(ja=dict(JA, **{T: "アクメ、支出を5%増やした"})), Desk(ja=dict(JA, **{T: "アクメ、支出を7%増やす計画"})), Desk(back=["訳: アクメ、支出を"]), Desk(down=["翻訳"]), Desk(down=["訳と"])):
            self.assertEqual(run(desk)[0]["key_points"][0]["text"], T)
        bill = dict(JA, **{"Trump to sign chip bill": "トランプ氏の半導体規制法が成立"})
        self.assertNotIn(1, run(Desk(ja=bill))[0]["titles_ja"])

    def test_check_down_keeps_only_first_headline(self):
        e, _ = run(Desk(down=["原文"]))
        self.assertNotRegex(str(e), "成立した|署名した|作った|加速")
        self.assertIsNone(e["key_points"][0]["detail"])

    def test_conflicting_story_is_removed(self):
        e, _ = run(Desk(no=["Acme"]))
        self.assertEqual(len(e["key_points"]), 1)

    def test_major_and_move(self):
        m = {"ok": True, "items": [{"title": "作った題", "lead": "作った文。", "why_it_matters": "つながり。", "bullets": [{"text": "作った点。"}], "sources": [1]}]}
        _, m = run(Desk(), m, [{"title": "米中が休戦を延長", "source": "NHK", "description": "米国と中国は貿易の休戦を延長することで合意しました。"}])
        x = m["items"][0]
        self.assertEqual((x["title"], x["lead"], x["bullets"], x["why_it_matters"]), ("米中が休戦を延長", "米国と中国は貿易の休戦を延長することで合意しました。", [], ""))

    def test_other_outlets_sentences_are_not_mixed(self):
        m = {"ok": True, "items": [{"title": "x", "lead": "", "bullets": [], "sources": [1, 2]}]}
        arts = [{"title": "中国が規制を計画", "source": "NHK", "description": "中国は来年から生産能力を規制する計画です。"}, {"title": "負担を避ける企業", "source": "NPR", "description": "AIの業界は税の負担を避けられる立場にあると指摘した。"}]
        d = Desk()
        x = F.ground({}, [], m, arts, d)[1]["items"][0]
        self.assertEqual(x["lead"], "中国は来年から生産能力を規制する計画です。")
        self.assertRegex(d.log[0][1], r"Today is 20\d\d-\d\d-\d\d")

    def test_marks_and_flipped_meaning_are_stopped(self):
        en = {"Forget the Magnificent Seven.": "H: 7社は忘れるな", "China calls for support": "H: 中国、支援を呼びかけ", "Trump says he won’t sign the bill": "トランプ氏、法案に署名へ"}
        self.assertEqual(F.translate([("H", t) for t in en], Desk(ja=en)), {"China calls for support": "中国、支援を呼びかけ"})
        self.assertFalse(F.flipped("7社は忘れよう", "Forget the Magnificent Seven."))
        self.assertFalse(F.flipped("トランプ氏、法案に署名せず", "Trump won’t sign the bill"))

    def test_lead_prefers_events_over_views(self):
        arts = [{"title": "Forget the Magnificent Seven", "source": "WSJ"}, {"title": "中国の証券業界、株価の支援を提案", "source": "Reuters"}]
        self.assertEqual(F.lead({"ok": True, "key_points": [{"sources": [1]}, {"sources": [2]}]}, arts)["source"], "Reuters")

    def test_will_not_sign_and_outlet_suffix(self):
        en = {"Trump says he will not sign the bill": "トランプ氏、法案に署名しないと表明"}
        self.assertEqual(F.translate([("H", t) for t in en], Desk(ja=en)), en)
        arts = [{"title": "法案「署名しない」とトランプ氏 | ロイター", "source": "Reuters"}]
        self.assertEqual(F.lead({"ok": True, "key_points": [{"sources": [1]}]}, arts)["title"], "法案「署名しない」とトランプ氏")

    def test_evening_lead_is_the_tokyo_close(self):
        arts = [{"title": "半導体の規制法案が成立へ", "source": "Reuters", "publishedAt": "2026-12-29T07:00:00Z"}, {"title": "規制法案、成立へ", "source": "NHK", "publishedAt": "2026-12-29T07:00:00Z"},
                {"title": "東証大引け 日経平均は3日ぶり反発", "source": "日本経済新聞", "publishedAt": "2026-12-29T06:54:00Z"}]
        e = F.ground({"ok": True, "key_points": [{"text": "x", "sources": [1, 2]}], "sections": {}}, arts, {}, [], Desk())[0]
        self.assertEqual((e["lead"]["title"], e["key_points"][0]["sources"], len(e["key_points"])), ("東証大引け 日経平均は3日ぶり反発", [3], 2))
        self.assertIn(e["key_points"][0]["category"], eb.KEY_CATEGORIES)

    def test_gas_story_is_not_jobs(self):
        e = {"ok": True, "key_points": [], "sections": {"jobs": [{"title": "a", "text": "", "sources": [1]}, {"title": "b", "text": "", "sources": [2]}]}}
        arts = [{"title": "EUのガス備蓄の減少が鈍る", "source": "Bloomberg"}, {"title": "東京の物価は3.1%上昇", "source": "NHK"}]
        self.assertEqual([x["title"] for x in F.ground(e, arts, {}, [], Desk())[0]["sections"]["jobs"]], ["東京の物価は3.1%上昇"])

    def test_sentences_are_verbatim(self):
        self.assertEqual(F.sentences(E[3], 9), list(JA)[2:])   # 略語で切らない・途中で切れた文は使わない

    def test_lead_without_summary(self):
        arts = [dict(E[0], key=True, coverage=2), dict(E[1], key=True, coverage=5)]
        self.assertEqual(F.lead({"ok": False}, arts)["title"], "トランプ氏は法案署名へ")
        self.assertIsNone(F.lead(None, []))
        self.assertEqual(F.outlet({"source": "Bloomberg.com"}), F.outlet({"source": "Bloomberg"}))


if __name__ == "__main__":
    unittest.main()

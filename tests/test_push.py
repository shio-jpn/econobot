"""アプリの通知(push.py): 何を選ぶか・暗号化・失敗の扱い"""
import io
import json
import os
import re
import unittest
import urllib.error
from contextlib import redirect_stdout
from datetime import datetime
from unittest import mock

import push as P

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
    CRYPTO = True
except ImportError:
    CRYPTO = False

NOW = datetime(2026, 12, 26, 8, 5, tzinfo=P.JST)
EVE = datetime(2026, 12, 25, 17, 40, tzinfo=P.JST)
# RFC 8291 付録Aの見本
R = {"text": b"When I grow up, I want to be a watermelon", "as": "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
     "pub": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
     "auth": "BTBZMqHH6r4Tts7J_aSIgg", "salt": "DGv6ra1nlYgDCS1FRnbzlw",
     "out": "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"}
SUB = {"d": R["as"], "e": "https://web.push.apple.com/SECRET-ADDRESS", "p": R["pub"], "a": R["auth"]}
CODE = "kabu1." + P.b64(json.dumps(SUB).encode())


def an(updated="2026-12-26T08:00+09:00", **ai):
    return {"updated": updated, "asof": {"us": "2026-12-24", "jp": "2026-12-25"}, "strategy": {"us": {"levels": {"close": 7430.93, "prev": 7378.44}}},
            "features": {"^N225": {"date": "2026-12-25", "c1": -0.61}},
            "ai": dict({"ok": True, "chief": {"headline": "分析の見出し", "root_cause": {"summary": "根本の理由。" * 30}, "jp": {"summary": "半導体株が売られた。"}}}, **ai)}


NEWS = {"updated": "2026-12-26T08:00+09:00", "top": [{"title": "Top story", "source": "Reuters"}],
        "lead": {"title": "トランプ氏は法案署名へ", "source": "日本経済新聞", "url": "https://x"},
        "econ": {"headline": "ニュースの見出し", "sections": {"stock": [{"title": "株の見出し", "text": "株の本文。"}]}}}


class PickTest(unittest.TestCase):
    def test_outlet_headline_not_ai(self):
        """12/26夕方: AIの見出し「規制法成立」を送った。通知は報道機関の見出しと媒体名だけにする"""
        m = P.pick(NEWS, an(), "morning", NOW)
        self.assertEqual((m["title"], m["url"]), ("トランプ氏は法案署名へ", "#news"))
        self.assertEqual(m["body"], "S&P 500 +0.71%(12/24)・日経平均 -0.61%(12/25)\n出典: 日本経済新聞")
        t = dict(NEWS, lead={"title": "訳した見出し", "source": "Reuters", "translated": True})
        self.assertEqual(P.pick(t, None, "morning", NOW)["body"], "出典: Reuters(見出しを翻訳)")

    def test_evening_is_japan(self):
        self.assertEqual(P.pick(dict(NEWS, updated="2026-12-25T17:30+09:00"), an("2026-12-25T17:31+09:00"), "evening", EVE)["body"], "日経平均 -0.61%(12/25)\n出典: 日本経済新聞")

    def test_no_lead_and_old_data(self):
        n = {k: v for k, v in NEWS.items() if k != "lead"}
        self.assertEqual(P.pick(n, {}, "morning", NOW)["title"], "Top story")   # AIの見出しへは戻らない
        self.assertIsNone(P.pick(dict(n, top=[]), an(), "morning", NOW))
        self.assertIsNone(P.pick(dict(NEWS, updated="2026-12-25T17:30+09:00"), an(), "morning", NOW))   # 古いものは送らない
        self.assertIsNone(P.pick(None, None, "morning", NOW))


class CodeTest(unittest.TestCase):
    def test_code(self):
        self.assertEqual(P.parse_code(" " + CODE[:40] + "\n" + CODE[40:] + "\n"), SUB)
        for bad in (CODE[:-30], "x", "", CODE.replace("kabu1", "kabu9"), "kabu1." + P.b64(json.dumps(dict(SUB, e="http://a.example/x")).encode())):
            with self.assertRaises(ValueError):
                P.parse_code(bad)
        self.assertEqual([k for k, _ in P.targets({"PUSH_KEY": CODE, "PUSH_KEY_2": "", "PUSH_KEY_3": "zzz"})[0]], ["PUSH_KEY"])
        self.assertEqual(P.targets({"PUSH_KEY_3": "zzz"}), ([], ["PUSH_KEY_3"]))


@unittest.skipUnless(CRYPTO, "cryptography が無い")
class CryptoTest(unittest.TestCase):
    def test_rfc8291_sample(self):
        self.assertEqual(P.b64(P.encrypt(R["text"], P.unb64(R["pub"]), P.unb64(R["auth"]), P.unb64(R["salt"]), P.unb64(R["as"]))), R["out"])

    def test_vapid_signature(self):
        h = P.vapid(SUB["e"], SUB["d"], now=1000)
        tok, k = re.match(r"vapid t=([^,]+), k=(.+)$", h).groups()
        head, body, sig = tok.split(".")
        self.assertEqual(json.loads(P.unb64(body)), {"aud": "https://web.push.apple.com", "exp": 1000 + 43200, "sub": P.SUBJECT})
        s = P.unb64(sig)
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), P.unb64(k)).verify(
            encode_dss_signature(int.from_bytes(s[:32], "big"), int.from_bytes(s[32:], "big")), f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256()))

    def _send(self, codes):
        got = []

        def op(req, timeout=None):
            got.append(req)
            c = codes[len(got) - 1]
            if c >= 400:
                raise urllib.error.HTTPError(req.full_url, c, "x", {}, io.BytesIO(b'{"reason":"Bad"}'))
            return mock.MagicMock(__enter__=lambda s: mock.Mock(status=c), __exit__=lambda *a: False)
        return P.send(SUB, {"title": "a"}, opener=op, sleep=lambda s: None), got

    def test_send_retry_and_gone(self):
        r, got = self._send([503, 429, 201])
        self.assertEqual((r, len(got)), (201, 3))
        self.assertEqual((got[0].get_header("Ttl"), got[0].get_header("Topic")), ("43200", "kabutore"))
        for c in (404, 410):
            with self.assertRaises(P.Gone):
                self._send([c])
        with self.assertRaises(RuntimeError) as e:
            self._send([403])
        self.assertNotIn("SECRET", str(e.exception))

    def test_payload_fits(self):
        """Apple・Google の上限は4096バイト。いちばん長い時でも収まる"""
        m = {"title": "あ" * 120, "head": "あ" * 120, "body": "あ" * 440, "url": "#home", "at": "2026-12-26T08:00+09:00"}
        self.assertLess(len(P.encrypt(json.dumps(m, ensure_ascii=False).encode(), P.unb64(R["pub"]), P.unb64(R["auth"]))), 4096)


class NotifyTest(unittest.TestCase):
    def run_it(self, sender=None, state=None, told=None, news=NEWS, a=None, env=None, **kw):
        files = {P.NEWS_PATH: json.dumps(news).encode(), P.ANALYSIS_PATH: json.dumps(a or an()).encode(), P.STATE_PATH: state, P.TOLD_PATH: told}
        sent, alerts, puts, out = [], [], [], io.StringIO()
        snd = sender or (lambda t, m: sent.append(m) or 201)
        with redirect_stdout(out):
            n = P.notify("morning", lambda p: (None, files[p]), lambda *x: puts.append(x), lambda stage, error: alerts.append(error), now=NOW,
                         env={"PUSH_KEY": CODE} if env is None else env, sender=snd, wait=lambda *x: True, **kw)
        self.assertNotIn("SECRET", out.getvalue() + "".join(alerts))   # 公開のログに宛先を出さない
        self.assertNotIn(SUB["d"], out.getvalue() + "".join(alerts))
        return n, sent, alerts, puts

    def test_sends_once(self):
        n, sent, alerts, puts = self.run_it()
        self.assertEqual((n, alerts, puts[0][0]), (1, [], P.STATE_PATH))
        self.assertEqual((sent[0]["title"], sent[0]["body"].split("\n")[1]), ("トランプ氏は法案署名へ", "S&P 500 +0.71%(12/24)・日経平均 -0.61%(12/25)"))
        self.assertEqual(self.run_it(state=puts[0][1])[0], 0)                    # 予備の起動では送らない
        self.assertEqual(self.run_it(state=puts[0][1], force=True)[0], 1)
        self.assertEqual(self.run_it(state=b"2026-12-25 morning 08:00")[0], 1)

    def test_title_is_headline(self):
        """題名は見出し。長い時は切れるので、本文の先頭にも全文を出す"""
        m = self.run_it()[1][0]
        self.assertEqual(m["title"], "トランプ氏は法案署名へ")
        self.assertNotIn("トップニュース", m["title"] + m["body"])
        old = an("2026-12-25T17:31+09:00", evening={"updated": "2026-12-25T17:31+09:00"})
        m = self.run_it(news=dict(NEWS, updated="2026-12-25T17:30+09:00"), a=old, test=True)[1][0]   # 試し送りは直近の投稿を使う
        self.assertEqual((m["title"], m["body"]), ("トランプ氏は法案署名へ", "トランプ氏は法案署名へ\n日経平均 -0.61%(12/25)\n出典: 日本経済新聞\n(試し送り)"))

    def test_not_registered_is_silent(self):
        self.assertEqual(self.run_it(env={}), (0, [], [], []))

    def test_failures_are_reported_not_raised(self):
        def gone(t, m):
            raise P.Gone("HTTP 410")
        n, _, alerts, puts = self.run_it(sender=gone)
        self.assertEqual((n, [x[0] for x in puts]), (0, [P.TOLD_PATH]))   # 届いた記録は残さず、知らせた記録だけ残す
        self.assertIn("登録し直して", alerts[0])
        self.assertIn("コピーし直して", self.run_it(env={"PUSH_KEY": "zzz"})[2][0])
        old = dict(NEWS, updated="2026-12-25T17:30+09:00")
        n, sent, alerts, _ = self.run_it(news=old, a=an("2026-12-25T17:31+09:00"))
        self.assertEqual((n, sent), (0, []))
        self.assertIn("見つからない", alerts[0])

    def test_dead_device_is_told_once(self):
        """2026-12-28: 予備の起動のたびに、同じ登録切れのエラーが Slack に並んだ"""
        calls = []

        def gone(t, m):
            calls.append(1)
            raise P.Gone("HTTP 410")
        told = self.run_it(sender=gone)[3][0][1]
        self.assertNotIn(SUB["e"].encode(), told)
        self.assertEqual(self.run_it(sender=gone, told=told), (0, [], [], []))
        self.assertEqual(len(calls), 1)
        new = "kabu1." + P.b64(json.dumps(dict(SUB, e=SUB["e"] + "2")).encode())   # 登録し直すと、また送る
        self.assertEqual(self.run_it(told=told, env={"PUSH_KEY": new})[0], 1)

        def busy(t, m):
            raise RuntimeError("HTTP 503")
        n, _, alerts, puts = self.run_it(sender=busy)
        self.assertEqual((n, len(alerts)), (0, 1))
        self.assertEqual(self.run_it(sender=busy, told=puts[0][1])[2], [])   # 一時的な失敗は送り直すが、知らせは1回
        self.assertEqual(self.run_it(told=puts[0][1])[0], 1)

    def test_one_dead_device_does_not_stop_others(self):
        calls = []

        def snd(t, m):
            calls.append(1)
            if len(calls) == 1:
                raise P.Gone("HTTP 410")
            return 201
        self.assertEqual(self.run_it(sender=snd, env={"PUSH_KEY": CODE, "PUSH_KEY_2": CODE})[0], 1)

    def test_wait_public(self):
        op = lambda url, timeout=None: mock.MagicMock(__enter__=lambda s: mock.Mock(read=lambda: b'{"updated":"A"}'), __exit__=lambda *a: False)
        with redirect_stdout(io.StringIO()):
            self.assertTrue(P.wait_public("o/r", "x.json", "A", opener=op, sleep=lambda s: None))
            self.assertFalse(P.wait_public("o/r", "x.json", "B", opener=op, sleep=lambda s: None))

    def test_workflows_pass_secrets(self):
        d = os.path.join(os.path.dirname(__file__), "..", ".github", "workflows")
        for f in ("econobot.yml", "push.yml", "notify.yml"):
            with open(os.path.join(d, f), encoding="utf-8") as fh:
                t = fh.read()
            for k in P.SECRETS:
                self.assertIn(f"{k}: ${{{{ secrets.{k} }}}}", t, f)


class OnTimeTest(unittest.TestCase):
    """2026-12-30: 更新がつまずいた夕方に通知が出なかった。更新とは別に、時刻ちょうどに必ず送る"""
    def go(self, slot, start, ready=None, news=None, state=None, fail_put=0, live=lambda s: [("日経平均", 0.5, "2026-12-30")]):
        t, sent, alerts, puts, tries = {"n": start}, [], [], [], []
        news = news or {"updated": f"{ready:%Y-%m-%dT%H:%M}+09:00" if ready else "", "lead": {"title": "東証大引け 続伸", "source": "日本経済新聞"}}

        def get(p):
            if p == P.NEWS_PATH:
                return None, json.dumps(news if ready and t["n"] >= ready else {}).encode()
            return None, {P.STATE_PATH: state}.get(p)

        def put(*x):
            tries.append(x)
            if len(tries) <= fail_put:
                raise urllib.error.HTTPError("u", 409, "Conflict", {}, None)
            puts.append(x)
        with redirect_stdout(io.StringIO()), mock.patch.object(P.time, "sleep"):
            n = P.run_slot(slot, get, put, lambda stage, error: alerts.append(error), clock=lambda: t["n"],
                           sleep=lambda s: t.update(n=t["n"] + P.timedelta(seconds=s)), wait=lambda *a, **k: True,
                           last=lambda nw, s, now: P.fallback(nw, s, now, live=live), env={"PUSH_KEY": CODE},
                           sender=lambda tt, m: sent.append((t["n"], m)) or 201)
        return n, sent, alerts, puts

    def at(self, h, m, s=0):
        return datetime(2026, 12, 30, h, m, s, tzinfo=P.JST)

    def test_exactly_on_time(self):
        for slot, start, ready, due in (("morning", self.at(4, 41), self.at(7, 26), self.at(8, 0)), ("evening", self.at(17, 20), self.at(17, 17), self.at(17, 30)),
                                        ("evening", self.at(17, 20), self.at(17, 28), self.at(17, 30))):
            n, sent, alerts, puts = self.go(slot, start, ready)
            self.assertEqual((n, sent[0][0], len(sent), alerts), (1, due, 1, []))
            self.assertTrue(puts[0][1].decode().startswith(f"2026-12-30 {slot} {due:%H:%M}"))

    def test_a_little_late_news_is_waited_for(self):
        _, sent, alerts, _ = self.go("evening", self.at(17, 20), self.at(17, 32))
        self.assertTrue(self.at(17, 32) <= sent[0][0] <= self.at(17, 33))
        self.assertEqual((sent[0][1]["title"], alerts), ("東証大引け 続伸", []))

    def test_always_sends_something(self):
        n, sent, alerts, _ = self.go("evening", self.at(17, 20))
        self.assertEqual((n, sent[0][1]["title"], len(alerts)), (1, "日経平均 +0.50%(12/30)", 1))
        self.assertLessEqual(sent[0][0], self.at(17, 35))
        n, sent, _, _ = self.go("morning", self.at(7, 50), live=lambda s: 1 / 0)
        self.assertEqual((n, sent[0][1]["title"]), (1, "ニュースの更新が遅れています"))

    def test_evening_without_lead_uses_the_close_story(self):
        """12/30 夕方と同じ中身(要約が失敗し、記事だけがある)"""
        nw = {"updated": "2026-12-30T17:16+09:00", "top": [], "articles": {"econ": [{"title": "JPX日経400大引け 3日続伸", "source": "日本経済新聞", "time": "2026-12-30T16:08"},
              {"title": "東証大引け 日経平均が続伸、6万1000円台回復", "source": "日本経済新聞", "time": "2026-12-30T16:08"}]}}
        _, sent, _, _ = self.go("evening", self.at(17, 20), self.at(17, 16), news=nw)
        self.assertEqual(sent[0][1]["title"], "東証大引け 日経平均が続伸、6万1000円台回復")

    def test_no_double_and_record_conflict(self):
        self.assertEqual(self.go("morning", self.at(7, 50), self.at(7, 26), state=b"2026-12-30 morning 08:00 JST")[1], [])
        n, sent, alerts, puts = self.go("morning", self.at(7, 50), self.at(7, 26), fail_put=2)
        self.assertEqual((n, len(sent), len(puts), alerts), (1, 1, 1, []))      # 書き込みの衝突で送り直さない・失敗と知らせない
        self.assertEqual(self.go("morning", self.at(13, 0), self.at(7, 26))[1], [])   # 締め切りの後は送らない

    def test_evening_goes_to_slack_when_the_phone_is_dead(self):
        """12/30: 届いた10分後に登録が無効(410)になった。夕方は同じ見出しを Slack に送る。登録し直すまで毎回"""
        told = (P._mark_of(SUB["e"]) + "\n").encode()
        ev = dict(NEWS, updated="2026-12-25T17:16+09:00")
        for tl, sender in ((told, None), (None, lambda t, m: (_ for _ in ()).throw(P.Gone("HTTP 410")))):
            files, out, puts = {P.NEWS_PATH: json.dumps(ev).encode(), P.TOLD_PATH: tl}, [], []
            with redirect_stdout(io.StringIO()):
                P.notify("evening", lambda p: (None, files.get(p) or (b"{}" if p == P.ANALYSIS_PATH else None)), lambda *x: puts.append(x), lambda stage, error: None, now=EVE,
                         env={"PUSH_KEY": CODE}, sender=sender or (lambda t, m: self.fail("切れた宛先に送った")), wait=lambda *a, **k: True, slack=out.append)
            self.assertEqual(len(out), 1)
            self.assertIn("トランプ氏は法案署名へ", out[0])
            self.assertIn("Slack", puts[0][1].decode())

    def test_morning_moves_without_new_analysis(self):
        """8:00の時点で分析は前の夕方のもの。米国はニュースの数値、日経平均は日付つきの前日の値"""
        nw = dict(NEWS, market={"today": {"trade_date": "2026-12-25", "sp_text": "−0.34%"}})
        self.assertEqual(P.pick(nw, an("2026-12-25T17:16+09:00"), "morning", NOW)["body"].split("\n")[0], "S&P 500 -0.34%(12/25)・日経平均 -0.61%(12/25)")


if __name__ == "__main__":
    unittest.main()

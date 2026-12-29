#!/usr/bin/env python3
"""アプリの通知(Web Push)。朝8:00の投稿と17:30の夕方の更新の後に、いちばん大事なニュースを1件だけ送る(2026-12-26)

・宛先: GitHub Secrets の PUSH_KEY(2台目・3台目は PUSH_KEY_2・PUSH_KEY_3)。アプリの「通知」の画面が作る登録コードで、
  端末ごとの宛先と、送り主を証明する鍵が入っている。このリポジトリは公開なので、コードも宛先もログに出さない
・中身は端末の鍵で暗号化する(RFC 8291)。Apple・Google には読めない
・AIは使わない。選び方は pick() を見る
・通知の失敗で、投稿やデータの更新を止めない
手動: python push.py --test (いまのデータで試しに送る。push.yml から動かす)
"""
import base64
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

JST = timezone(timedelta(hours=9))
SECRETS = ("PUSH_KEY", "PUSH_KEY_2", "PUSH_KEY_3")
STATE_PATH = "state/last_push.txt"
TOLD_PATH = "state/push_told.txt"   # 知らせた失敗。予備の起動のたびに同じエラーが Slack に並ばないように(2026-12-28)
NEWS_PATH, ANALYSIS_PATH = "learn/data/news.json", "learn/data/analysis.json"
FRESH_H = 3            # これより古いデータは「今回の投稿」とみなさない
TTL = 12 * 3600        # 端末が電源オフの時に、Apple・Google が預かる時間。次の投稿までに届かない分は捨てる
SUBJECT = "mailto:push@example.com"   # 規格で要る連絡先。個人の情報は入れない
TITLE_FITS = 8         # 閉じた通知の題名に収まる字数(実機の画面で確かめた)


class Gone(Exception):
    """宛先が無くなった(アプリを消した・通知を切った)。登録し直しが要る"""


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


# ---------- 宛先 ----------
def parse_code(code):
    """登録コード → {d: 送り主の秘密鍵, e: 宛先のURL, p: 端末の公開鍵, a: 端末の合言葉}。壊れていれば ValueError(中身は書かない)"""
    try:
        head, body = re.sub(r"\s+", "", code).split(".", 1)
        o = json.loads(unb64(body))
        u = urlsplit(o["e"])
        ok = head == "kabu1" and u.scheme == "https" and u.hostname and len(unb64(o["d"])) == 32 and len(unb64(o["p"])) == 65 and len(unb64(o["a"])) == 16
    except Exception:
        ok = False
    if not ok:
        raise ValueError("登録コードが途中で切れているか、形が違う")
    return o


def targets(env=None):
    """[(Secret の名前, 宛先)], [形が壊れている Secret の名前]"""
    env = os.environ if env is None else env
    good, bad = [], []
    for k in SECRETS:
        v = (env.get(k) or "").strip()
        if not v:
            continue
        try:
            good.append((k, parse_code(v)))
        except ValueError:
            bad.append(k)
    return good, bad


# ---------- 暗号化と送信 ----------
def encrypt(data, p256dh, auth, salt=None, private=None):
    """RFC 8291(aes128gcm)。salt・private は試験の時だけ渡す"""
    from cryptography.hazmat.primitives import hashes, serialization as S
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    hk = lambda ikm, s, info, n: HKDF(algorithm=hashes.SHA256(), length=n, salt=s, info=info).derive(ikm)
    salt = salt or os.urandom(16)
    me = ec.derive_private_key(int.from_bytes(private, "big"), ec.SECP256R1()) if private else ec.generate_private_key(ec.SECP256R1())
    mine = me.public_key().public_bytes(S.Encoding.X962, S.PublicFormat.UncompressedPoint)
    shared = me.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), p256dh))
    ikm = hk(shared, auth, b"WebPush: info\0" + p256dh + mine, 32)
    key, nonce = hk(ikm, salt, b"Content-Encoding: aes128gcm\0", 16), hk(ikm, salt, b"Content-Encoding: nonce\0", 12)
    return salt + (4096).to_bytes(4, "big") + bytes([len(mine)]) + mine + AESGCM(key).encrypt(nonce, data + b"\x02", None)


def vapid(endpoint, d, now=None):
    """送り主の証明(RFC 8292)。有効は12時間"""
    from cryptography.hazmat.primitives import hashes, serialization as S
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    key = ec.derive_private_key(int.from_bytes(unb64(d), "big"), ec.SECP256R1())
    pub = key.public_key().public_bytes(S.Encoding.X962, S.PublicFormat.UncompressedPoint)
    u = urlsplit(endpoint)
    j = lambda o: b64(json.dumps(o, separators=(",", ":")).encode())
    msg = j({"typ": "JWT", "alg": "ES256"}) + "." + j({"aud": f"{u.scheme}://{u.netloc}", "exp": int(now or time.time()) + 12 * 3600, "sub": SUBJECT})
    r, s = decode_dss_signature(key.sign(msg.encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={msg}.{b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={b64(pub)}"


def send(t, msg, opener=urllib.request.urlopen, sleep=time.sleep):
    """1台に送る。混雑・一時的な失敗は2回まで取り直す"""
    body = encrypt(json.dumps(msg, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), unb64(t["p"]), unb64(t["a"]))
    for i in range(3):
        req = urllib.request.Request(t["e"], data=body, method="POST", headers={
            "Authorization": vapid(t["e"], t["d"]), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
            "TTL": str(TTL), "Urgency": "high", "Topic": "kabutore"})   # Topic: 届く前に次が出たら、新しい方だけ残す
        try:
            with opener(req, timeout=15) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                raise Gone(f"HTTP {e.code}") from None
            if i == 2 or not (e.code == 429 or e.code >= 500):
                why = re.sub(r"[^\w .:-]", "", e.read(200).decode("utf-8", "replace"))[:80] if e.fp else ""
                raise RuntimeError(f"HTTP {e.code} {why}".strip()) from None   # 宛先のURLを出さない
        except (urllib.error.URLError, OSError) as e:
            if i == 2:
                raise RuntimeError(f"つながらない({type(e).__name__})") from None
        sleep(5 * (i + 1))


# ---------- 何を送るか ----------
def _fresh(ts, now):
    try:
        t = datetime.fromisoformat(ts)
    except (TypeError, ValueError):
        return False
    t = t if t.tzinfo else t.replace(tzinfo=JST)
    return timedelta(minutes=-10) <= now - t <= timedelta(hours=FRESH_H)


def _cut(s, n):
    """文の切れ目で n 字までに収める"""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    out = ""
    for x in re.findall(r"[^。]+。?", s):
        if len(out + x) > n:
            break
        out += x
    return out or (s if len(s) <= n else s[:n - 1] + "…")


def _moves(an, slot):
    """「日経平均 -0.61%(12/25)」。夕方は日本だけ、朝は米国が先"""
    out, asof = [], an.get("asof") or {}
    md = lambda d: f"{int(d[5:7])}/{int(d[8:10])}"
    lv = (((an.get("strategy") or {}).get("us") or {}).get("levels")) or {}
    if slot == "morning" and lv.get("close") and lv.get("prev") and asof.get("us"):
        out.append(f"S&P 500 {(lv['close'] / lv['prev'] - 1) * 100:+.2f}%({md(asof['us'])})")
    n = (an.get("features") or {}).get("^N225") or {}
    if n.get("c1") is not None and n.get("date") and not n.get("stale"):
        out.append(f"日経平均 {n['c1']:+.2f}%({md(n['date'])})")
    return "・".join(out)


_KANA = re.compile(r"[ぁ-んァ-ヶ]")


def pick(news, an, slot, now):
    """トップニュースを1件選ぶ。無ければ None(古いニュースを新しいもののように送らない)
    2026-12-26: AIの書いた見出しは使わない(「署名へ」の法案を「成立」と知らせた)。報道機関の見出しをそのまま送り、媒体の名前を付ける"""
    news, an = news or {}, an or {}
    if not _fresh(news.get("updated"), now):
        return None
    x = news.get("lead") or next((dict(a, title=a["title"] if _KANA.search(a["title"]) else a.get("ja") or a["title"])
                                  for a in news.get("top") or [] if a.get("title")), None)
    if not x or not x.get("title"):
        return None
    src = f"出典: {x['source']}" + ("(見出しを翻訳)" if x.get("translated") else "") if x.get("source") else ""
    moves = _moves(an, slot) if _fresh(an.get("updated"), now) else ""
    return {"title": x["title"], "body": "\n".join(t for t in (moves, src) if t), "url": "#news"}


# ---------- 送る流れ ----------
def _json(get, path):
    _, b = get(path)
    return json.loads(b.decode("utf-8")) if b else None


def wait_public(repo, path, updated, limit=180, opener=urllib.request.urlopen, sleep=time.sleep):
    """押した時に古い画面が出ないよう、公開ページに今回のデータが出るまで待つ(最大3分。出なくても送る)"""
    owner, name = repo.split("/")
    for i in range(limit // 15):
        try:
            with opener(f"https://{owner}.github.io/{name}/{path}?t={int(time.time())}", timeout=10) as r:
                if json.loads(r.read().decode("utf-8")).get("updated") == updated:
                    return True
        except Exception:
            pass
        sleep(15)
    print("  公開ページへの反映を確かめられないまま送る")
    return False


def _mark_of(x):
    """宛先・エラーの目印。元には戻せない短い指紋だけを記録する(宛先そのものは書かない)"""
    return hashlib.sha256(x.encode("utf-8")).hexdigest()[:16]


def notify(slot, get, put=None, alert=None, now=None, force=False, test=False, env=None, sender=send, wait=wait_public):
    """通知を送る。戻り値: 届け先の数。失敗しても例外を出さない"""
    now = now or datetime.now(JST)
    alert = alert or (lambda stage, error: print(f"  [WARN] {stage}: {error}"))
    told, new, raw_alert = set(), [], alert
    if not test:
        try:
            told = set((get(TOLD_PATH)[1] or b"").decode("utf-8", "replace").split())
        except Exception as e:
            print(f"  [WARN] 知らせた記録を読めない({type(e).__name__})")

    def alert(stage, error, key=None):
        """同じ失敗は1回だけ知らせる。登録切れは宛先ごと、ほかは朝・夕の回ごとに数える"""
        k = _mark_of(key or f"{now:%Y-%m-%d} {slot} {error}")
        if k in told:
            print("🔔 知らせ済みの失敗のため、もう知らせない")
            return
        told.add(k)
        new.append(k)
        raw_alert(stage=stage, error=error)

    try:
        ts, bad = targets(env)
        if bad:
            alert(stage="アプリの通知", error=f"{'・'.join(bad)} の登録コードが途中で切れています。アプリの「通知」でコピーし直してください")
        if not ts:
            if not bad:
                print("🔔 通知の宛先(PUSH_KEY)が未登録のため、送らない")
            return 0
        live = [(name, t) for name, t in ts if _mark_of(t["e"]) not in told]
        if len(live) < len(ts):
            print(f"🔔 登録の切れた端末 {len(ts) - len(live)}台には送らない(登録し直すと、また送る)")
        ts = live
        if not ts:
            return 0
        mark = f"{now:%Y-%m-%d} {slot}"
        if not test and not force:
            try:
                _, b = get(STATE_PATH)
                if (b or b"").decode("utf-8", "replace").startswith(mark):
                    print("🔔 今回の通知は送信済み")
                    return 0
            except Exception as e:
                print(f"  [WARN] 通知の記録を読めない({type(e).__name__})。二重になっても端末では1件に重なるので送る")
        news, an = _json(get, NEWS_PATH), _json(get, ANALYSIS_PATH)
        m = pick(news, an, slot, now)
        if not m and test:   # 投稿から時間がたっていても、本番と同じ見え方を確かめられるよう、いちばん新しい投稿の時点で選ぶ
            at = max((datetime.fromisoformat(x["updated"]) for x in (news, an) if x and x.get("updated")), default=now)
            at = at if at.tzinfo else at.replace(tzinfo=JST)
            m = pick(news, an, "morning" if at.hour < 15 else "evening", at)
        if not m and test:
            m = {"title": "通知の試験です", "body": "朝8:00と夕方17:30の更新の後に、いちばん大事なニュースを1件お届けします。", "url": "#home"}
        if not m:
            alert(stage="アプリの通知", error="今回の投稿の新しいニュースが見つからないため、通知を送りませんでした")
            return 0
        if not test:
            src = (NEWS_PATH, news) if m["url"] == "#news" else (ANALYSIS_PATH, an)
            wait(os.environ.get("GITHUB_REPOSITORY", ""), src[0], (src[1] or {}).get("updated"))
        # 題名は見出しそのもの(2026-12-26 Shio「見出しがわかるように」)。閉じた通知の題名は8字ほどで切れるので、長い時は本文の先頭にも全文を置く
        lines = [m["title"] if len(m["title"]) > TITLE_FITS else "", m["body"], "(試し送り)" if test else ""]
        msg = {"title": m["title"], "head": m["title"], "body": "\n".join(x for x in lines if x), "url": m["url"], "at": now.isoformat(timespec="minutes")}
        n = 0
        for name, t in ts:
            host = urlsplit(t["e"]).hostname
            try:
                print(f"🔔 {name}: 送った({host} HTTP {sender(t, msg)}) {m['title']}")
                n += 1
            except Gone as e:
                print(f"🔔 {name}: 配信サービスが無効と答えた({host} {e})")   # 404 と 410 で原因の手がかりが違う(2026-12-29)
                alert(stage="アプリの通知", error=f"{name} の端末の登録が切れています。アプリの「通知」で登録し直してください(通知をやめた場合は、GitHub の {name} を消すとこの知らせも止まります)", key=t["e"])
            except Exception as e:
                alert(stage="アプリの通知", error=f"{name} に送れませんでした: {type(e).__name__} {e}")
        if n and put and not test:
            put(STATE_PATH, f"{mark} {now:%H:%M} JST {n}台\n".encode("utf-8"), f"econobot: {mark} の通知を記録")
        return n
    except Exception as e:
        try:
            alert(stage="アプリの通知", error=f"{type(e).__name__}: {e}")
        except Exception:
            pass
        return 0
    finally:
        if new and put and not test:
            try:
                keep = [x for x in _old_marks(get) if x not in new][-30:]
                put(TOLD_PATH, ("\n".join(keep + new) + "\n").encode("utf-8"), "econobot: 知らせた通知の失敗を記録")
            except Exception as e:
                print(f"  [WARN] 知らせた記録を書けない({type(e).__name__})")


def _old_marks(get):
    return (get(TOLD_PATH)[1] or b"").decode("utf-8", "replace").split()


def main():
    def get(path):
        with open(path, "rb") as f:
            return None, f.read()
    fails = []
    now = datetime.now(JST)
    n = notify("morning" if now.hour < 15 else "evening", get, test=True, now=now,
               alert=lambda stage, error: (fails.append(error), print(f"❌ {error}")))
    if fails or not n:
        sys.exit(1)


if __name__ == "__main__":
    main()

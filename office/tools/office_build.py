#!/usr/bin/env python3
"""Jh Office 암호화 빌드 (AES-256-GCM + PBKDF2-SHA256).

평문 소스는 `office/src/`(저장소에 커밋하지 않음)에 두고,
배포 폴더에는 암호문만 만든다.

  python3 office/tools/office_build.py                # app.enc.json (대시보드) 빌드
  python3 office/tools/office_build.py --with-chat    # chat.enc.json 도 src/chat.json 으로 재생성
  python3 office/tools/office_build.py --sync-chat    # 라이브 chat.enc.json 을 src/chat.json 으로 백업
  python3 office/tools/office_build.py --verify       # 배포본을 복호화해 내용 확인

비밀번호는 --password, 환경변수 OFFICE_LOCK_PASSWORD(사이트 잠금과 같은 금고 비밀번호),
환경변수 OFFICE_PASSWORD, office/src/.key 파일 순으로 읽는다.
"""
import argparse
import base64
import getpass
import hashlib
import json
import os
import sys
from datetime import datetime, timezone, timedelta

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = os.path.dirname(os.path.abspath(__file__))
OFFICE = os.path.dirname(HERE)
SRC = os.path.join(OFFICE, "src")
KST = timezone(timedelta(hours=9))

APP_ENC = os.path.join(OFFICE, "app.enc.json")
CHAT_ENC = os.path.join(OFFICE, "chat.enc.json")
SRC_HTML = os.path.join(SRC, "index.html")
SRC_DATA = os.path.join(SRC, "data.json")
SRC_CHAT = os.path.join(SRC, "chat.json")
KEY_FILE = os.path.join(SRC, ".key")

ITER = 210000  # PBKDF2-SHA256 반복 횟수


def b64e(b):
    return base64.b64encode(b).decode("ascii")


def b64d(s):
    return base64.b64decode(s)


def now_iso():
    return datetime.now(KST).replace(microsecond=0).isoformat()


def read_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def get_password(args):
    if args.password:
        return args.password
    # 2026-12-25: 사이트 잠금과 같은 금고 비밀번호를 먼저 읽는다 (office/src/.key 는 커밋되지 않는 로컬 파일).
    if os.environ.get("OFFICE_LOCK_PASSWORD"):
        return os.environ["OFFICE_LOCK_PASSWORD"]
    if os.environ.get("OFFICE_PASSWORD"):
        return os.environ["OFFICE_PASSWORD"]
    if os.path.exists(KEY_FILE):
        with open(KEY_FILE, encoding="utf-8") as f:
            pw = f.read().strip()
        if pw:
            return pw
    if sys.stdin.isatty():
        pw = getpass.getpass("오피스 비밀번호: ")
        if pw:
            return pw
    sys.exit(
        "비밀번호가 필요합니다: --password, 환경변수 OFFICE_PASSWORD, "
        "또는 %s 파일" % os.path.relpath(KEY_FILE, os.getcwd())
    )


def derive_key(password, salt, iterations=ITER):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, 32)


def encrypt(plaintext: bytes, key: bytes, salt: bytes, iterations=ITER):
    iv = os.urandom(12)
    ct = AESGCM(key).encrypt(iv, plaintext, None)
    return {
        "v": 1,
        "alg": "AES-256-GCM",
        "kdf": "PBKDF2-SHA256",
        "iter": iterations,
        "salt": b64e(salt),
        "iv": b64e(iv),
        "ct": b64e(ct),
    }


def decrypt(envelope, key: bytes) -> bytes:
    if envelope.get("iter") != ITER:
        # 다른 반복 횟수로 만든 파일도 열 수 있게
        pass
    return AESGCM(key).decrypt(b64d(envelope["iv"]), b64d(envelope["ct"]), None)


def shared_salt(new_salt=False):
    """app/chat 이 같은 열쇠를 쓰도록 salt 를 재사용한다."""
    if not new_salt:
        cur = read_json(APP_ENC)
        if cur and cur.get("salt"):
            return b64d(cur["salt"]), cur.get("iter", ITER)
    return os.urandom(16), ITER


def build_html(data):
    with open(SRC_HTML, encoding="utf-8") as f:
        html = f.read()
    if "<!--OFFICE_DATA-->" not in html:
        sys.exit("src/index.html 에 <!--OFFICE_DATA--> 자리표시자가 없습니다.")
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    payload = payload.replace("</", "<\\/")
    tag = (
        '<script id="office-data" type="application/json">'
        + payload
        + "</script>"
    )
    html = html.replace("<!--OFFICE_DATA-->", tag)
    built = now_iso()
    html = html.replace("__OFFICE_BUILT__", built)
    return html


def human(n):
    return "{:,}".format(n)


def cmd_build(args):
    password = get_password(args)
    salt, iterations = shared_salt(args.new_salt)
    key = derive_key(password, salt, iterations)

    data = read_json(SRC_DATA)
    if data is None:
        sys.exit("office/src/data.json 이 없습니다.")
    html = build_html(data)
    env = encrypt(html.encode("utf-8"), key, salt, iterations)
    env["built"] = now_iso()
    env["files"] = {"app": "app.enc.json"}
    write_json(APP_ENC, env)
    print("✓ app.enc.json  (%s bytes 평문 → %s bytes 암호문, salt %s…)"
          % (human(len(html.encode("utf-8"))), human(os.path.getsize(APP_ENC)), env["salt"][:8]))

    if args.with_chat:
        chat = read_json(SRC_CHAT)
        if chat is None:
            sys.exit("office/src/chat.json 이 없습니다.")
        chat_payload = json.dumps(chat, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        cenv = encrypt(chat_payload, key, salt, iterations)
        write_json(CHAT_ENC, cenv)
        print("✓ chat.enc.json (%s개 메시지, %s bytes)"
              % (len(chat.get("messages", [])), human(os.path.getsize(CHAT_ENC))))
    elif not os.path.exists(CHAT_ENC):
        print("! chat.enc.json 이 없습니다. --with-chat 로 처음 한 번 만들어 주세요.")

    leaks = check_leaks(leak_probes(data, read_json(SRC_CHAT, {})))
    if leaks:
        print("! 경고: 배포본에서 평문으로 보이는 문자열:", ", ".join(leaks))
    return 0


def leak_probes(data, chat):
    """이번 빌드의 실제 문장 일부로 평문 누출을 검사한다 (파일에 고정 문구를 두지 않는다)."""
    probes = []
    for key in ("greeting", "subGreeting"):
        v = (data or {}).get(key) or ""
        if len(v) >= 8:
            probes.append(v[:12])
    for room in (data or {}).get("rooms", [])[:2]:
        v = room.get("note") or ""
        if len(v) >= 8:
            probes.append(v[:12])
    msgs = (chat or {}).get("messages", [])
    if msgs:
        v = msgs[0].get("text") or ""
        if len(v) >= 8:
            probes.append(v[:12])
    return probes


def check_leaks(probes):
    """배포용 파일에 평문 데이터 조각이 섞였는지 확인."""
    hits = []
    for path in (APP_ENC, CHAT_ENC):
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            body = f.read()
        for p in probes:
            if p and p in body:
                hits.append("%s:%s" % (os.path.basename(path), p[:6] + "…"))
    return hits


def cmd_sync_chat(args):
    password = get_password(args)
    env = read_json(CHAT_ENC)
    if not env:
        sys.exit("chat.enc.json 이 없습니다.")
    key = derive_key(password, b64d(env["salt"]), env.get("iter", ITER))
    plain = json.loads(decrypt(env, key).decode("utf-8"))
    write_json(SRC_CHAT, plain)
    print("✓ chat.enc.json → office/src/chat.json (%d개 메시지)" % len(plain.get("messages", [])))
    return 0


def cmd_verify(args):
    password = get_password(args)
    ok = True
    for path, label in ((APP_ENC, "app.enc.json"), (CHAT_ENC, "chat.enc.json")):
        if not os.path.exists(path):
            print("- %s 없음" % label)
            continue
        env = read_json(path)
        key = derive_key(password, b64d(env["salt"]), env.get("iter", ITER))
        try:
            plain = decrypt(env, key)
        except Exception as e:  # noqa: BLE001
            print("✗ %s 복호화 실패: %s" % (label, e))
            ok = False
            continue
        text = plain.decode("utf-8")
        if label == "app.enc.json":
            print("✓ %s 복호화 OK — HTML %s bytes, 자리표시자 남음: %s"
                  % (label, human(len(text)), "__OFFICE_KEY_B64__" in text))
            print("   sha256 %s" % hashlib.sha256(plain).hexdigest()[:16])
            if "__OFFICE_KEY_B64__" not in text:
                print("! 게이트가 열쇠를 못 채웁니다.")
                ok = False
        else:
            obj = json.loads(text)
            print("✓ %s 복호화 OK — 메시지 %d개, 마지막 %s"
                  % (label, len(obj.get("messages", [])),
                     obj.get("messages", [{}])[-1].get("ts", "-") if obj.get("messages") else "-"))
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Jh Office 암호화 빌드")
    ap.add_argument("--password")
    ap.add_argument("--new-salt", action="store_true", help="salt 를 새로 만들어 모든 열쇠를 교체")
    ap.add_argument("--with-chat", action="store_true", help="chat.enc.json 도 다시 만든다")
    ap.add_argument("--sync-chat", action="store_true", help="라이브 chat.enc.json → src/chat.json 백업")
    ap.add_argument("--verify", action="store_true", help="배포본 복호화 확인")
    args = ap.parse_args()
    if args.verify:
        return cmd_verify(args)
    if args.sync_chat:
        return cmd_sync_chat(args)
    return cmd_build(args)


if __name__ == "__main__":
    sys.exit(main())

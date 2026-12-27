#!/usr/bin/env python3
"""사이트 전체 잠금 빌드 — 10개 섹션 HTML + 데이터 파일을 AES-256-GCM 암호문으로 묶는다.

office/ 와 같은 방식(PBKDF2-SHA256 210,000회 + AES-256-GCM)을 쓴다.

  tools/lock_site.py build            # site-src/ 평문 → 배포용 잠금 페이지 + *.enc.json
  tools/lock_site.py verify           # 배포본 *.enc.json 복호화 확인 + 평문 잔존 확인
  tools/lock_site.py unpack --out DIR # (비상용) 암호문에서 평문 HTML·데이터 복원
  tools/lock_site.py status           # 지금 저장소에 남은 평문 파일 확인

비밀번호는 환경변수 OFFICE_LOCK_PASSWORD 로만 읽는다 (파일·인자로 받지 않는다).

평문 소스는 `site-src/` (저장소에 커밋하지 않음, .gitignore) 에 둔다.
  - site-src/index.html, site-src/blog/index.html, site-src/blog/data.json, ...
  - 고친 뒤 `python3 tools/lock_site.py build` → 잠금 페이지·암호문 재생성 → 커밋·푸시.
"""
import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import datetime, timezone, timedelta

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except Exception as e:  # pragma: no cover
    sys.exit("cryptography 패키지가 필요합니다: %s" % e)

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)               # 저장소 루트 (index.html 이 있는 곳)
TEMPLATE = os.path.join(TOOLS, "site_lock_gate.html")
SRC_DEFAULT = os.path.join(ROOT, "site-src")
KST = timezone(timedelta(hours=9))

ITER = 210000
SS_KEY = "sr.lock.key.v1"

# 사이트 메뉴 (office/index.html 의 .sr-nav 와 같은 순서)
NAV = [
    ("", "📡 레이더"),
    ("blog/", "✍️ 블로그"),
    ("travel-blog/", "✈️ 여행블로그"),
    ("study/", "📚 공부"),
    ("instatoon/", "🎨 인스타툰"),
    ("carousel/", "🎠 캐러셀"),
    ("novel/", "📖 로판"),
    ("events/", "🎁 이벤트"),
    ("diaper/", "🍼 육아·생필품"),
    ("revenue/", "💰 수익"),
    ("office/", "🔒 오피스"),
]

# 잠글 페이지 목록 — page: 저장소 기준 HTML 경로, assets: 그 페이지 폴더 기준 데이터/스크립트 파일
# (HTML 안에서 <script src="…"> 로 불러오는 자산은 빌드할 때 HTML 안에 인라인된다)
PAGES = [
    {
        "page": "index.html",
        "title": "MORI RADAR",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": [],
    },
    {
        "page": "blog/index.html",
        "title": "블로그 원고",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json"],
    },
    {
        "page": "travel-blog/index.html",
        "title": "여행 블로그",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json"],
    },
    {
        "page": "study/index.html",
        "title": "공부 노트",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["qa.json", "data/nose.js", "data/face.js", "data/skin.js", "app.js", "qa.js"],
    },
    {
        "page": "instatoon/index.html",
        "title": "인스타툰 스튜디오",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["drafts.json", "cutstyle.js"],
    },
    {
        "page": "instatoon/draft.html",
        "title": "인스타툰 스튜디오",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": [],
    },
    {
        "page": "instatoon/drafts.html",
        "title": "인스타툰 스튜디오",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["drafts.json", "cutstyle.js"],
    },
    {
        "page": "carousel/index.html",
        "title": "캐러셀 레이더",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": [],
    },
    {
        "page": "novel/index.html",
        "title": "로판 작업실",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json", "rewrite-sample.json"],
    },
    {
        "page": "events/index.html",
        "title": "이벤트·공모전",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json"],
    },
    {
        "page": "diaper/index.html",
        "title": "육아·생필품 단가판",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json"],
    },
    {
        "page": "revenue/index.html",
        "title": "수익 대시보드",
        "sub": "비밀번호로 여는 비공개 페이지",
        "assets": ["data.json"],
    },
]

GATE_MARK = "site-lock-gate v1"


# ---------------------------------------------------------------- helpers

def b64e(b):
    return base64.b64encode(b).decode("ascii")


def b64d(s):
    return base64.b64decode(s)


def now_iso():
    return datetime.now(KST).replace(microsecond=0).isoformat()


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_text(path, text):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    os.replace(tmp, path)


def write_json(path, obj):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def get_password():
    pw = os.environ.get("OFFICE_LOCK_PASSWORD")
    if pw:
        return pw
    if sys.stdin.isatty():
        pw = getpass.getpass("사이트 잠금 비밀번호: ")
        if pw:
            return pw
    sys.exit("비밀번호가 필요합니다: 환경변수 OFFICE_LOCK_PASSWORD 를 설정해 주세요.")


def page_dir(page_path):
    return os.path.dirname(page_path)  # "" 또는 "blog"


def env_rel(page_path):
    d = page_dir(page_path)
    stem = os.path.splitext(os.path.basename(page_path))[0]
    name = stem + ".enc.json"
    return (d + "/" + name) if d else name


def derive_key(password, salt, iterations=ITER):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, 32)


def encrypt(plaintext, key, salt, iterations=ITER):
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


def decrypt(envelope, key):
    return AESGCM(key).decrypt(b64d(envelope["iv"]), b64d(envelope["ct"]), None)


def shared_salt(new_salt=False):
    """모든 페이지가 같은 열쇠를 쓰도록 salt 하나를 공유한다 (페이지를 옮겨도 다시 입력하지 않게)."""
    if not new_salt:
        for p in PAGES:
            path = os.path.join(ROOT, env_rel(p["page"]))
            if os.path.exists(path):
                env = read_json(path)
                if env.get("salt"):
                    return b64d(env["salt"]), env.get("iter", ITER)
    return os.urandom(16), ITER


SCRIPT_RE = re.compile(r'<script\b([^>]*?)\bsrc\s*=\s*["\']([^"\']+)["\']([^>]*?)>\s*</script>', re.I)
FETCH_RE = re.compile(r'fetch\(\s*["\']([^"\']+)["\']')


def norm_rel(p):
    p = p.strip()
    while p.startswith("./"):
        p = p[2:]
    return p


def inline_scripts(html, asset_text):
    """<script src="data/nose.js?v=…"> 처럼 자산으로 번들된 스크립트를 HTML 안에 인라인한다."""
    inlined = set()

    def repl(m):
        raw = m.group(2)
        path = norm_rel(raw.split("?", 1)[0].split("#", 1)[0])
        if path not in asset_text:
            return m.group(0)
        js = asset_text[path]
        if re.search(r"</script", js, re.I):
            raise SystemExit("인라인 불가: %s 안에 </script 문자열이 있습니다." % path)
        inlined.add(path)
        return "<script>\n/* [lock_site inlined] %s */\n%s\n</script>" % (path, js)

    out = SCRIPT_RE.sub(repl, html)
    return out, inlined


def check_page(page_path, html, fetch_assets):
    """남은 상대경로 <script src> 나 번들 밖 .json fetch 가 있으면 실패시킨다."""
    problems = []
    for m in SCRIPT_RE.finditer(html):
        raw = m.group(2)
        if raw.startswith(("http://", "https://", "//", "/", "data:")):
            continue
        problems.append("<script src=%r> 가 인라인되지 않음" % raw)
    for m in FETCH_RE.finditer(html):
        url = m.group(1)
        if url.startswith(("http://", "https://", "//", "/", "data:", "blob:")):
            continue
        path = norm_rel(url.split("?", 1)[0].split("#", 1)[0])
        if path.endswith(".json") and path not in fetch_assets:
            problems.append('fetch("%s") 대상이 번들에 없음' % url)
    if problems:
        raise SystemExit("%s: %s" % (page_path, "; ".join(problems)))


def build_gate_html(p, env_name):
    tpl = open(TEMPLATE, encoding="utf-8").read()
    d = page_dir(p["page"])
    prefix = "../" if d else ""
    active = (d + "/") if d else ""
    nav = []
    for key, label in NAV:
        href = prefix + key
        cls = ' class="on"' if key == active else ""
        nav.append('<a%s href="%s">%s</a>' % (cls, href, label))
    html = (
        tpl.replace("__LOCK_TITLE__", p["title"])
        .replace("__LOCK_SUB__", p["sub"])
        .replace("__LOCK_NAV__", "\n  ".join(nav))
        .replace("__LOCK_ENV__", env_name)
    )
    if "__LOCK_" in html:
        raise SystemExit("게이트 템플릿에 치환되지 않은 자리표시자가 있습니다.")
    return html


def probe_strings(text, n=8):
    """평문 누출 검사용 표본 — 파일 안의 실제 문자열 일부를 뽑는다."""
    probes = []
    try:
        obj = json.loads(text)
    except Exception:
        obj = None

    if obj is not None:
        def walk(o):
            if len(probes) >= n:
                return
            if isinstance(o, dict):
                for k, v in o.items():
                    walk(v)
                    if len(probes) >= n:
                        return
            elif isinstance(o, list):
                for v in o:
                    walk(v)
                    if len(probes) >= n:
                        return
            elif isinstance(o, str):
                s = o.strip()
                if len(s) >= 20 and not s.startswith("http"):
                    probes.append(s[:16])

        walk(obj)
        return [p for p in probes[:n] if len(p) >= 12]

    # HTML: 메뉴·스크립트·스타일을 걷어낸 본문 글에서 24자 창을 뽑는다
    h = re.sub(r"<nav\b.*?</nav>", " ", text, flags=re.S | re.I)
    h = re.sub(r"<script\b.*?</script>", " ", h, flags=re.S | re.I)
    h = re.sub(r"<style\b.*?</style>", " ", h, flags=re.S | re.I)
    h = re.sub(r"<[^>]+>", " ", h)
    h = re.sub(r"\s+", " ", h)
    for m in re.finditer(r"[0-9A-Za-z가-힣][0-9A-Za-z가-힣 .,·:;()~?!&%+/=-]{23,}", h):
        s = m.group(0).strip()
        if len(s) >= 24:
            probes.append(s[:24])
        if len(probes) >= n:
            break
    return probes


# ---------------------------------------------------------------- commands

def cmd_build(args):
    src = os.path.abspath(args.src)
    if not os.path.isdir(src):
        sys.exit("평문 소스 폴더가 없습니다: %s" % src)
    password = get_password()
    salt, iterations = shared_salt(args.new_salt)
    key = derive_key(password, salt, iterations)
    built = now_iso()
    print("빌드 시작 — 소스 %s" % src)

    for p in PAGES:
        page = p["page"]
        d = page_dir(page)
        src_dir = os.path.join(src, d) if d else src
        html_path = os.path.join(src_dir, os.path.basename(page))
        if not os.path.exists(html_path):
            sys.exit("소스 없음: %s" % html_path)
        html = open(html_path, encoding="utf-8").read()

        # 데이터·스크립트 자산 읽기
        asset_text = {}
        for a in p["assets"]:
            ap = os.path.join(src_dir, a)
            if not os.path.exists(ap):
                sys.exit("자산 없음: %s" % ap)
            asset_text[a] = open(ap, encoding="utf-8").read()

        # 링크된 스크립트는 HTML 안에 인라인
        html, inlined = inline_scripts(html, asset_text)
        fetch_assets = {k: v for k, v in asset_text.items() if k not in inlined}
        if page == "events/index.html":
            # 평문 data.json 링크 → 암호문 파일 링크
            html = html.replace('href="data.json"', 'href="index.enc.json"')
            html = html.replace("📄 data.json 열기", "🔒 암호문 열기")
        check_page(page, html, fetch_assets)

        payload = {
            "v": 1,
            "page": page,
            "built": built,
            "assets": fetch_assets,
            "html": html,
        }
        payload_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        env = encrypt(payload_bytes, key, salt, iterations)
        env["built"] = built
        env["page"] = page
        env["files"] = sorted(p["assets"])

        env_name = os.path.basename(env_rel(page))
        env_path = os.path.join(ROOT, env_rel(page))
        write_json(env_path, env)

        gate_path = os.path.join(ROOT, page)
        write_text(gate_path, build_gate_html(p, env_name))

        # 공개 저장소에서 평문 자산 제거
        removed = []
        for a in p["assets"]:
            rp = os.path.join(ROOT, d, a) if d else os.path.join(ROOT, a)
            if os.path.exists(rp):
                os.remove(rp)
                removed.append(a)
        print("✓ %-26s → %-24s 평문 %d개 제거 / 인라인 %d개 / 번들 %d개 / 평문 %s bytes → 암호문 %s bytes"
              % (page, os.path.basename(env_path), len(removed), len(inlined), len(fetch_assets),
                 format(len(payload_bytes), ","), format(os.path.getsize(env_path), ",")))

    # 빈 폴더 정리 (study/data)
    for p in PAGES:
        d = page_dir(p["page"])
        for a in p["assets"]:
            sub = os.path.dirname(a)
            if sub:
                full = os.path.join(ROOT, d, sub)
                if os.path.isdir(full) and not os.listdir(full):
                    os.rmdir(full)

    leaks = leak_check(src, salt, iterations, password)
    if leaks:
        print("! 경고 — 평문 누출 의심:", ", ".join(leaks))
        return 1
    print("완료. salt %s… (모든 페이지 공용 열쇠)" % b64e(salt)[:8])
    return 0


def leak_check(src, salt, iterations, password):
    """배포 게이트·암호문 파일에 평문 조각이 섞였는지 확인한다 (표본은 빌드 직전 평문에서 뽑는다)."""
    key = derive_key(password, salt, iterations)
    hits = []
    public_text = {}
    for p in PAGES:
        for rel in (p["page"], env_rel(p["page"])):
            fp = os.path.join(ROOT, rel)
            if os.path.exists(fp):
                public_text[rel] = open(fp, encoding="utf-8", errors="ignore").read()
    for p in PAGES:
        d = page_dir(p["page"])
        base = os.path.join(ROOT, d) if d else ROOT
        env = read_json(os.path.join(ROOT, env_rel(p["page"])))
        payload = json.loads(decrypt(env, key).decode("utf-8"))
        probes = []
        for txt in payload["assets"].values():
            probes.extend(probe_strings(txt, 5))
        probes.extend(probe_strings(payload["html"], 5))
        for probe in probes:
            for rel, body in public_text.items():
                if probe and probe in body:
                    hits.append("%s:%s…" % (rel, probe[:6]))
    return hits


def cmd_verify(args):
    password = get_password()
    ok = True
    salts = set()
    for p in PAGES:
        page = p["page"]
        env_path = os.path.join(ROOT, env_rel(page))
        gate_path = os.path.join(ROOT, page)
        d = page_dir(page)
        if not os.path.exists(env_path):
            print("✗ %s — 암호문 없음" % page); ok = False; continue
        if not os.path.exists(gate_path):
            print("✗ %s — 게이트 없음" % page); ok = False; continue
        gate = open(gate_path, encoding="utf-8").read()
        if GATE_MARK not in gate:
            print("✗ %s — 게이트 표식 없음 (평문 HTML 이 남아 있음)" % page); ok = False; continue
        env = read_json(env_path)
        salts.add(env.get("salt"))
        key = derive_key(password, b64d(env["salt"]), env.get("iter", ITER))
        try:
            payload = json.loads(decrypt(env, key).decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            print("✗ %s — 복호화 실패: %s" % (page, type(e).__name__)); ok = False; continue
        html = payload.get("html") or ""
        assets = payload.get("assets") or {}
        issues = []
        if len(html) < 500:
            issues.append("html 이 너무 짧다")
        if env.get("page") != page:
            issues.append("page 불일치")
        if os.path.basename(env_path) not in gate:
            issues.append("게이트가 암호문 이름을 안 가리킨다")
        for a in p["assets"]:
            if a in assets:
                if not assets[a]:
                    issues.append("빈 자산 %s" % a)
            elif ("[lock_site inlined] %s" % a) not in html:
                issues.append("자산 %s 누락(번들·인라인 둘 다 없음)" % a)
        for a in p["assets"]:
            rp = os.path.join(ROOT, d, a) if d else os.path.join(ROOT, a)
            if os.path.exists(rp):
                issues.append("평문 파일이 아직 남아 있음: %s" % a)
        if SCRIPT_RE.search(html):
            for m in SCRIPT_RE.finditer(html):
                if not m.group(2).startswith(("http", "//", "/", "data:")):
                    issues.append("상대경로 script 남음: %s" % m.group(2))
        status = "✓" if not issues else "✗"
        if issues:
            ok = False
        print("%s %-26s 복호화 OK  html %s bytes · 자산 %d개 번들 · 인라인 %d개  sha256 %s%s"
              % (status, page, format(len(html.encode("utf-8")), ","), len(assets),
                 sum(1 for a in p["assets"] if a not in assets),
                 hashlib.sha256(html.encode("utf-8")).hexdigest()[:12],
                 ("  ← " + "; ".join(issues)) if issues else ""))
    if len(salts) > 1:
        print("✗ 페이지마다 salt 가 다르다 — 한 번 풀어도 다른 메뉴에서 다시 물어본다"); ok = False
    else:
        print("✓ salt 공용 1개 (sessionStorage 키가 모든 페이지에서 통한다)")
    print("검증 결과:", "통과" if ok else "실패")
    return 0 if ok else 1


def cmd_unpack(args):
    """암호문에서 평문 HTML·자산 복원 (비상용 — study 스크립트는 HTML 안에 인라인된 채로 나온다)."""
    password = get_password()
    out = os.path.abspath(args.out)
    for p in PAGES:
        page = p["page"]
        env = read_json(os.path.join(ROOT, env_rel(page)))
        key = derive_key(password, b64d(env["salt"]), env.get("iter", ITER))
        payload = json.loads(decrypt(env, key).decode("utf-8"))
        d = page_dir(page)
        write_text(os.path.join(out, page), payload["html"])
        for a, txt in (payload.get("assets") or {}).items():
            ap = os.path.join(out, d, a) if d else os.path.join(out, a)
            write_text(ap, txt)
        print("· %s → %s (+자산 %d개)" % (env_rel(page), os.path.join(out, page), len(payload.get("assets") or {})))
    print("복원 완료: %s" % out)
    return 0


def cmd_status(args):
    print("저장소 평문 자산 잔존 확인:")
    bad = 0
    for p in PAGES:
        d = page_dir(p["page"])
        for a in p["assets"]:
            rp = os.path.join(ROOT, d, a) if d else os.path.join(ROOT, a)
            if os.path.exists(rp):
                print("  ! 남아 있음:", os.path.relpath(rp, ROOT)); bad += 1
    gate_bad = 0
    for p in PAGES:
        gp = os.path.join(ROOT, p["page"])
        if not os.path.exists(gp) or GATE_MARK not in open(gp, encoding="utf-8").read():
            print("  ! 게이트 아님:", p["page"]); gate_bad += 1
    if not bad and not gate_bad:
        print("  ✓ 평문 자산 없음 · 게이트 %d개 정상" % len(PAGES))
    return 0 if not bad and not gate_bad else 1


def main():
    ap = argparse.ArgumentParser(description="사이트 전체 잠금 빌드 (AES-256-GCM)")
    ap.add_argument("cmd", nargs="?", default="status", choices=["build", "verify", "unpack", "status"])
    ap.add_argument("--src", default=SRC_DEFAULT, help="평문 소스 폴더 (기본: 저장소/site-src)")
    ap.add_argument("--out", help="unpack 출력 폴더")
    ap.add_argument("--new-salt", action="store_true", help="salt 를 새로 만들어 모든 페이지 열쇠 교체")
    args = ap.parse_args()
    if args.cmd == "build":
        return cmd_build(args)
    if args.cmd == "verify":
        return cmd_verify(args)
    if args.cmd == "unpack":
        if not args.out:
            sys.exit("unpack 은 --out 폴더가 필요합니다.")
        return cmd_unpack(args)
    return cmd_status(args)


if __name__ == "__main__":
    sys.exit(main())

# 사이트 잠금 빌드 (`tools/lock_site.py`)

`/office/`(office/tools/office_build.py)를 뺀 **10개 섹션 전체**(`/`·`/blog/`·`/travel-blog/`·`/study/`·`/instatoon/`·`/carousel/`·`/novel/`·`/events/`·`/diaper/`·`/revenue/`, 인스타툰 서브페이지 포함)를
AES-256-GCM + PBKDF2-SHA256(210,000회) 암호문으로 배포한다. `/office/` 는 손대지 않는다.

## 배포 폴더에 남는 것 (공개)

| 파일 | 설명 |
| --- | --- |
| `<페이지>/index.html` | 잠금 화면(게이트). `tools/site_lock_gate.html` 템플릿으로 생성된다. 내용은 들어 있지 않다 |
| `<페이지>/<이름>.enc.json` | 그 페이지 HTML + 데이터(`data.json` 등)를 한 덩어리로 묶어 암호화한 것 |
| `img/`·`assets/`·`thumbs/`·`instatoon/chars*` 등 이미지, `revenue/samples/` 미리보기 | 경로가 깨지지 않게 그대로 둔다 |

- 잠긴 페이지: `index.html`, `blog/index.html`, `travel-blog/index.html`, `study/index.html`, `instatoon/index.html`, `instatoon/draft.html`, `instatoon/drafts.html`, `carousel/index.html`, `novel/index.html`, `events/index.html`, `diaper/index.html`, `revenue/index.html`.
- 공개 저장소에서 **평문 HTML·`data.json`·`drafts.json`·`rewrite-sample.json`·`qa.json`·`study/app.js`·`study/qa.js`·`study/data/*.js` 는 제거**된다.
- `study/index.html` 안의 `<script src="data/…js">` 는 빌드할 때 HTML 안에 인라인된다.
- 페이지가 `fetch("data.json")` 를 부를 때는 게이트가 미리 심어 둔 `window.fetch` 훅이 네트워크 대신 복호문 안의 자산을 돌려준다.
- 모든 페이지의 암호문은 **salt·반복 횟수가 같아 같은 열쇠**를 쓴다. 한 번 비밀번호를 넣으면 그 키가 `sessionStorage`(`sr.lock.key.v1`)에 남아
  같은 탭에서 `.sr-nav` 로 다른 메뉴를 옮겨 다녀도 다시 묻지 않는다(탭을 닫으면 자동 잠금, 틀린 비밀번호는 저장 키를 비운다).

## 평문 소스 (`site-src/`, `.gitignore` — 커밋 금지)

```
site-src/index.html
site-src/blog/index.html · data.json
site-src/travel-blog/index.html · data.json
site-src/study/index.html · qa.json · app.js · qa.js · data/{nose,face,skin}.js
site-src/instatoon/index.html · draft.html · drafts.html · drafts.json
site-src/carousel/index.html
site-src/novel/index.html · data.json · rewrite-sample.json
site-src/events/index.html · data.json
site-src/diaper/index.html · data.json
site-src/revenue/index.html · data.json
```

## 쓰는 법

```bash
# 1) 평문 소스(site-src/)를 고친 뒤 빌드 — 게이트·*.enc.json 재생성 + 평문 자산 제거
OFFICE_LOCK_PASSWORD=... python3 tools/lock_site.py build

# 2) 검증 — 모든 암호문 복호화 + 평문 잔존 확인
OFFICE_LOCK_PASSWORD=... python3 tools/lock_site.py verify

# 상태만 보기 (비밀번호 불필요)
python3 tools/lock_site.py status

# 비상용: 암호문에서 평문 복원 (study 스크립트는 HTML 안에 인라인된 채로 나온다)
OFFICE_LOCK_PASSWORD=... python3 tools/lock_site.py unpack --out /tmp/site-plain

# 비밀번호(열쇠) 교체: salt 새로 + 전체 재빌드
OFFICE_LOCK_PASSWORD=... python3 tools/lock_site.py build --new-salt
```

- 비밀번호는 **환경변수 `OFFICE_LOCK_PASSWORD` 로만** 읽는다 (vault의 named secret, 파일·인자·커밋 금지).
- `build` 는 이미 있는 `*.enc.json` 의 salt 를 재사용한다 — `--new-salt` 를 주지 않으면 열쇠는 그대로다.
- `npx`/브라우저 없이 파이썬의 `cryptography` 패키지만 쓰면 된다.
- 게이트 화면의 문구·모양을 고치려면 `tools/site_lock_gate.html` 템플릿을 고치고 다시 `build` 한다.

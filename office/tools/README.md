# Jh Office — 암호화 배포 메모

`/office/` 는 GitHub Pages(공개 저장소)에서 돌지만, 대시보드와 톡방 내용은 **AES-256-GCM** 암호문으로만
저장소에 올라간다. 브라우저에서 비밀번호를 넣어야 풀린다.

## 배포 폴더에 있는 것 (공개)

| 파일 | 설명 |
| --- | --- |
| `index.html` | 잠금 화면(게이트). 암호문을 받아 PBKDF2 로 열쇠를 만들고 WebCrypto 로 복호화한 뒤 페이지를 그린다. 내용은 들어 있지 않다. |
| `app.enc.json` | 대시보드 HTML(데이터 포함) 암호문 |
| `chat.enc.json` | 톡방 시드 메시지 암호문 (2026-12-02부터 새 메시지는 GitHub 가 아니라 중계 서버에 쌓인다) |
| `room.jpg`, `icon-*.png`, `manifest.json` | 공개해도 되는 이미지·PWA 설정 |

## 평문 소스 (저장소에 커밋하지 않음 — `.gitignore` 의 `office/src/`)

- `office/src/index.html` — 대시보드 원본(마크업·CSS·JS). `<!--OFFICE_DATA-->` 자리에 데이터가 주입된다.
- `office/src/data.json` — 대시보드 데이터
- `office/src/chat.json` — 톡방 시드(2026-12-02부터 새 메시지는 중계 서버에만 쌓인다)
- `office/src/.key` — (예전 방식) 빌드용 비밀번호 로컬 파일. 커밋 금지. 2026-12-25부터는 사이트 잠금과 같은 금고 비밀번호(`OFFICE_LOCK_PASSWORD` 환경변수)를 먼저 읽으므로 이 파일은 두지 않는다.

## 톡방 전송 경로 (2026-12-02~)

- 브라우저는 `chat.enc.json`(시드)과 중계 서버 `chat_list` 를 함께 받아 id 중복을 제거해 보여준다.
- 새 메시지는 `chat_send` 로 보낸다. GitHub 토큰이 필요 없다.
- `CHAT_KEY` 는 `office/src/index.html` 에만 두고, 빌드하면 `app.enc.json` 암호문 안에만 들어간다.
  공개 HTML·JS·저장소 평문에 `CHAT_KEY` 가 나가면 안 된다.
- `ADMIN_KEY` 는 저장소에 절대 넣지 않는다 (삭제·답변 전용).
- 시드 메시지를 바꿀 때만 `--with-chat` 로 `chat.enc.json` 을 다시 만든다.

## 다시 빌드하기

```bash
# 대시보드만 (데이터 갱신 후)
python3 office/tools/office_build.py

# 톡방 시드까지 새로 (처음 배포할 때만 — 브라우저에서 쌓인 메시지가 사라진다)
python3 office/tools/office_build.py --with-chat

# 라이브 톡방을 평문으로 백업 (백업 후 --with-chat 로 재생성하면 안전)
python3 office/tools/office_build.py --sync-chat

# 배포본 복호화 확인
python3 office/tools/office_build.py --verify
```

비밀번호는 `--password`, 환경변수 `OFFICE_LOCK_PASSWORD`(사이트 잠금과 같은 금고 비밀번호), 환경변수 `OFFICE_PASSWORD`, `office/src/.key` 순으로 읽는다.
(2026-12-25부터 `OFFICE_LOCK_PASSWORD`를 먼저 읽는다 — 비밀번호를 파일에 적지 않는다.)

## 비밀번호를 바꾸려면

```bash
python3 office/tools/office_build.py --sync-chat            # 지금 톡방을 평문으로 백업
python3 office/tools/office_build.py --new-salt --with-chat # salt 새로 + 전체 재암호화 (OFFICE_LOCK_PASSWORD 환경변수)
```

`--new-salt` 없이 비밀번호만 바꾸면 열쇠가 어긋나므로 반드시 함께 쓴다.
사이트 잠금(`tools/lock_site.py`)과 같은 열쇠를 쓰지 않는다(office 는 별도 salt·비밀번호).

# Jh Office — 암호화 배포 메모

`/office/` 는 GitHub Pages(공개 저장소)에서 돌지만, 대시보드와 톡방 내용은 **AES-256-GCM** 암호문으로만
저장소에 올라간다. 브라우저에서 비밀번호를 넣어야 풀린다.

## 배포 폴더에 있는 것 (공개)

| 파일 | 설명 |
| --- | --- |
| `index.html` | 잠금 화면(게이트). 암호문을 받아 PBKDF2 로 열쇠를 만들고 WebCrypto 로 복호화한 뒤 페이지를 그린다. 내용은 들어 있지 않다. |
| `app.enc.json` | 대시보드 HTML(데이터 포함) 암호문 |
| `chat.enc.json` | 톡방 메시지 암호문 (브라우저에서 전송할 때 이 파일만 다시 커밋된다) |
| `room.jpg`, `icon-*.png`, `manifest.json` | 공개해도 되는 이미지·PWA 설정 |

## 평문 소스 (저장소에 커밋하지 않음 — `.gitignore` 의 `office/src/`)

- `office/src/index.html` — 대시보드 원본(마크업·CSS·JS). `<!--OFFICE_DATA-->` 자리에 데이터가 주입된다.
- `office/src/data.json` — 대시보드 데이터
- `office/src/chat.json` — 톡방 시드(브라우저에서 쌓인 메시지는 `chat.enc.json` 에만 있다)
- `office/src/.key` — 빌드용 비밀번호 (커밋 금지)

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

비밀번호는 `--password`, 환경변수 `OFFICE_PASSWORD`, `office/src/.key` 순으로 읽는다.

## 비밀번호를 바꾸려면

```bash
python3 office/tools/office_build.py --sync-chat            # 지금 톡방을 평문으로 백업
printf '새비밀번호' > office/src/.key
python3 office/tools/office_build.py --new-salt --with-chat # salt 새로 + 전체 재암호화
```

`--new-salt` 없이 비밀번호만 바꾸면 열쇠가 어긋나므로 반드시 함께 쓴다.

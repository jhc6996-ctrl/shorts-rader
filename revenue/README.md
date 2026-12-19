# /revenue/ — 수익 대시보드

수익화 파이프라인, 플랫폼별 **정산 방식(수동 출금 / 자동 정산)**, 승인 대기 항목을 한 화면에서 봅니다.
**`data.json` 하나만 고치면 화면이 그대로 갱신됩니다.** (`index.html`은 건드릴 필요 없음)

## 화면 동작
- **요약 카드**: 확정 수익 · 정산 대기 · 완본 제작 수 · 승인 대기 수 · 진행 중 조사.
- **정산 방식 필터**: `전체` / `수동 출금` / `자동 정산`. 신규 상품 카드와 기존 채널 목록에 함께 적용됩니다.
- **파이프라인 카드**: 단계 막대(기획 → 시제품 → … → 판매·정산), 상태 배지, 우선 채널과 정산 방식, 다음 단계, 막고 있는 승인 항목.
- **승인 대기 체크리스트**: 체크 상태는 브라우저 `localStorage`(`sr.revenue.approvals.v1`)에만 저장되며 서버로 가지 않습니다.
- **미리보기 줄**: `previews[]`가 있으면 카드 안에 3장 썸네일이 붙고, 누르면 원본 이미지가 열립니다.
- **출처**: 접기 안에 정산 조건을 확인한 공식 문서 링크와 확인일을 적습니다.

## 정산 방식 구분 (중요)
| 값 | 표기 | 뜻 |
| --- | --- | --- |
| `manual` | 🟡 수동 출금 | 크리에이터가 출금·송금 신청을 눌러야 지급. 신청 전까지 잔액 적립. **1순위로 배치** |
| `auto` | 🔵 자동 정산 | 정해진 주기·조건이 되면 계좌로 자동 지급. 원천징수 신고가 함께 발생 |
| `none` | ⚪ 정산 없음 | 현금 정산이 없는 트랙(경품·현물·지원금) |

## data.json 필드
| 키 | 설명 |
| --- | --- |
| `updated_at` | 마지막 갱신 시각 (화면 상단에 날짜로 표시) |
| `headline` | 상단 한 줄 요약 |
| `summary` | `confirmed_krw`(확정 수익) · `pending_krw`(정산 대기) · `prototypes_done` · `approvals_pending` · `research` |
| `settle_legend` | 정산 방식 3종의 이름·설명 (`prio` 1이면 1순위 표기) |
| `existing` | 기존 채널. `page` · `name` · `settle` · `settle_note` · `status` · `detail` · `next` |
| `pipelines` | 신규 상품. `no` · `title` · `kind` · `settle` · `priority` · `stage`(0부터) · `stages[]` · `status` · `status_kind`(`done`/`wait`/`hold`) · `price` · `desc` · `sample`(PDF 상대경로) · `thumb` · `previews[]`(라벤·이미지 상대경로) · `done_note` · `legacy_note` · `channels[]` · `next` · `blocked` |
| `channels[]` | `name` · `settle` · `note` · `state`(`승인 대기`/`보류`) · `prio`(1순위 강조) |
| `approvals` | 승인 대기 항목. `title` · `owner` · `who` · `unlocks` · `note` |
| `sources` | `name` · `url` · `as_of` |

## 시제품 샘플
`samples/`에 시제품과 판매 준비 자료를 넣어 두었습니다. 카드의 `📄 시제품 보기` 버튼이 이 파일을 엽니다.
- `2027-minimal-planner-sample.pdf` — 2027 미니멀 월간·주간 플래너 샘플 (A4 21쪽)
- `planner-preview-1~3.png` — 판매용 상세페이지 미리보기 (표지·월간·주간)
- `ebook-sample.pdf` — 『새는 돈 12칸』 고정비 점검 노트 1~2장 미리보기 (완본은 비공개)
- `line-sticker-trend-concepts.pdf` — 이모티콘 트렌드 조사 + 새 콘셉트 3안 (2026-12-16)
- `line-sticker-concept.pdf` — 기존 '칼퇴 오리' 16종 시안 (**보류** — 트렌드 재기획으로 대체)

완본·상세 문구 원본은 저장소 밖 `work/revenue/`에 두고, 공개 저장소에는 판매 전 미리보기만 올립니다.

## 지킬 것 (공개 저장소)
- **실명·연락처·주소·계좌 같은 사적 정보는 넣지 않습니다.** 정산 방식은 플랫폼 기준 객관적 구분만 적습니다.
- 확인하지 못한 값은 `[미확인]`, 공식 문서로 확인한 값만 `sources`에 출처와 확인일을 남깁니다.
- 계정 개설·상품 등록·지원금 신청 같은 대외 실행은 이 페이지에 **상태로만** 표시하고, 실제 등록은 사람의 승인 뒤에 합니다.

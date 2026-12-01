# 측정 계획 (GA4 · GTM)

PeeKit 사용 데이터를 무엇을 왜 재는지 정리한 문서다. 이벤트를 바꾸면 이 문서와 `electron/usage.js`, `server/usage.js`의 허용 목록을 같이 고친다.

## 데이터가 들어오는 두 길

| 어디서 | 어떻게 | 무엇을 |
| --- | --- | --- |
| 다운로드 페이지 (`hyunju265996-oss.github.io/peekit`) | 웹 GTM `GTM-T6H3QJKZ` → GA4 | `page_view`, `peekit_download`(os, kind, version) |
| 데스크톱 앱 | 앱 메인 프로세스 → 우리 서버 `/usage` → GA4 Measurement Protocol | 아래 앱 이벤트 표 |

- 앱 화면은 `file://`로 열리고 외부 스크립트를 막는 보안 설정(CSP)이 있어서 웹 GTM을 넣지 않는다. 앱 이벤트는 서버를 거쳐 GA4로 보낸다.
- 앱 통계는 설정의 **사용 통계 공유**를 켠 사용자만 보낸다(기본 꺼짐). 메모 내용·제목·사진은 보내지 않고, 서버가 허용 목록에 없는 이름이나 값은 거절한다.
- 서버 환경 변수 `GA4_MEASUREMENT_ID`를 다운로드 페이지와 같은 속성(`G-XZ4T3N56WM`, peekit1130)으로 두면 다운로드와 앱 사용을 한 보고서에서 본다. 웹과 앱의 사용자 ID는 서로 이어지지 않으므로 둘 사이 전환은 사람 단위가 아니라 **전체 비율**로만 본다.

## 앱 이벤트

| 이벤트 | 매개변수 | 언제 |
| --- | --- | --- |
| `desktop_app_open` | 없음 | 앱이 켜지고 통계 공유가 켜져 있을 때 1회 |
| `memo_written` | 없음 | 새 메모에 처음 글이 들어갔을 때 |
| `alarm_created` | `alarm_kind`: normal · deadline · repeat | 알람이 있는 일정이 새로 생겼을 때 |
| `alarm_fired` | 없음 | 알람이 제시간에 울렸을 때 (놓친 알람 제외) |
| `alarm_done` | 없음 | 일정을 완료로 체크했을 때 |
| `sticker_added` | `sticker_type`: stamp · photo | 메모에 스티커를 붙였을 때 |
| `character_changed` | `character`: 캐릭터 id | 설정에서 캐릭터를 바꿨을 때 |
| `pet_changed` | 없음 | 펫 메뉴에서 펫을 바꿨을 때 |
| `tutorial_start` | 없음 | 체험 튜토리얼을 시작했을 때 |
| `tutorial_step` | `step`: memo · alarm · sticker · character · find, `step_index`: 1–5 | 단계를 직접 해 봤을 때 |
| `tutorial_complete` | `duration_sec` | 5단계를 모두 마쳤을 때 |
| `tutorial_skip` | `step`: 멈춘 단계, `steps_done` | "그만하기"를 눌렀을 때 |

GA4 **관리 → 맞춤 정의**에 이벤트 범위 맞춤 측정기준으로 `alarm_kind`, `sticker_type`, `character`, `step`, `os`, `kind`를 등록해야 보고서에서 나눠 볼 수 있다. 등록 전에 들어온 데이터는 소급되지 않는다.

## 지표 정의

| 지표 | 계산 | 보는 곳 |
| --- | --- | --- |
| 캐릭터 변경률 | `character_changed`를 1번 이상 보낸 사용자 ÷ `desktop_app_open` 사용자 | 탐색 → 자유 형식, 측정항목 "총 사용자" |
| 스티커 활용률 | `sticker_added` 사용자 ÷ `memo_written` 사용자 | 같음 |
| 알람 활용률 | `alarm_created` 사용자 ÷ `memo_written` 사용자 | 같음 |
| 알람 완료율 | `alarm_done` 이벤트 수 ÷ `alarm_fired` 이벤트 수 | 보고서 → 참여도 → 이벤트 |
| 튜토리얼 완료율 | `tutorial_complete` 사용자 ÷ `tutorial_start` 사용자 | 탐색 → 유입경로 탐색 |
| 튜토리얼 이탈 단계 | `tutorial_skip`의 `step` 분포 | 탐색 → 자유 형식, 행 = step |
| 다운로드 OS 비율 | `peekit_download`의 `os` 분포 | 자유 형식, 행 = os |

## 가설

목표: **처음 설치한 사람이 일주일 뒤에도 PeeKit을 쓰게 만든다.** "사용법이 어렵다"는 의견이 나와서, 핵심 기능을 처음에 직접 해 보면 계속 쓸 것이라고 본다.

1. **튜토리얼** — 체험 튜토리얼을 끝낸 사용자는 그만둔 사용자보다 7일 안에 앱을 다시 켜는 비율이 높다.
   - 확인: 탐색 → 동질 집단 탐색. 집단 기준 `tutorial_complete` vs `tutorial_skip`, 재방문 기준 `desktop_app_open`.
2. **어려운 기능** — 메뉴 안에 숨은 기능(스티커, 캐릭터)에서 튜토리얼 이탈이 가장 많다.
   - 확인: 유입경로 탐색 `tutorial_start → step memo → alarm → sticker → character → find`. 가장 많이 빠지는 단계를 다음 UI 개선 1순위로 둔다.
3. **알람** — 날짜를 써서 알람을 만들어 본 사용자는 메모를 더 자주 쓴다.
   - 확인: `alarm_created` 사용자와 아닌 사용자의 1인당 `memo_written`. 알람 완료율이 낮으면 알림이 너무 이르거나 늦은지 점검한다.
4. **캐릭터(개인화)** — 캐릭터를 바꿔 본 사용자는 리텐션이 높고, 많이 고르는 캐릭터가 따로 있다.
   - 확인: 캐릭터 변경률, `character` 분포. 다음 캐릭터·테마 기획에 쓴다.
5. **스티커** — 스티커는 소수만 쓰지만, 쓰는 사람은 메모를 꾸미는 사용층이라 Pro 종이 스킨 수요가 있다.
   - 확인: 스티커 활용률, `sticker_type` 비율(사진 스티커가 많으면 사진 기능 강화).
6. **다운로드** — Mac 다운로드 비중이 높다면 Mac 공증(첫 실행 경고 제거)을 먼저 한다.
   - 확인: `peekit_download`의 `os`·`kind` 분포, 다운로드 수 대비 `desktop_app_open` 수.

## 한계

- 앱 통계는 공유를 켠 사용자만 잡혀서 표본이 작고 적극적인 사용자 쪽으로 치우친다. 발표에서는 비율과 방향을 보여 주고, 절대 수치는 참고로만 쓴다.
- 처음 실행 화면에서 통계 공유 동의를 묻지 않으면 대부분 꺼진 채로 남는다. 동의 문구를 첫 실행에 넣을지 팀이 정한다.
- 표준 보고서는 24~48시간 뒤에 반영된다. 당일 확인은 실시간 보고서나 DebugView로 한다.

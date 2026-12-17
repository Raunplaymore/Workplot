# Workplot

**한 번 정한 작업 방식을 저장하고, 다음에는 자료만 바꿔 실행하세요.** Workplot은 Mac에서 AI 작업과 사람의 검토 순서를 설계하고 실행하는 도구입니다.

회의가 잦은 팀이라면 **회의 메모 → 결정 사항과 미정 사항 분류 → 내 검토 → 팀 인계문 작성**을 하나의 플로우로 저장할 수 있습니다. 어느 단계에서 어떤 자료를 썼고 무엇을 승인했는지는 실행별로 확인합니다.

[설치와 실행](#설치와-실행) · [첫 플로우](#첫-플로우) · [Workplot CLI](#workplot-cli) · [편집과 검토](#편집과-검토) · [재사용과 공유](#자료와-작업-방식-재사용) · [개발과 검증](#개발과-검증)

## 설치와 실행

저장소를 내려받고 터미널에서 프로젝트 최상위 폴더로 이동하세요. macOS, Node.js 26.13.1과 npm이 필요합니다. 다음 예시는 nvm을 사용합니다. 이미 같은 버전의 Node.js를 사용한다면 `npm ci`부터 실행하세요.

```sh
nvm install
nvm use
npm ci
npm run build
npm start
```

[Workplot 열기](http://127.0.0.1:4310) · [서버 상태 확인](http://127.0.0.1:4310/api/health)

다음부터는 `npm start`로 시작합니다. 이미 4310에서 실행 중이면 그대로 접속하세요. 터미널에서 직접 시작한 서버는 해당 창에서 Ctrl+C로 종료합니다. 플로우와 실행 기록은 이 저장소의 `.local/studio.sqlite`에, 결과 파일은 `.local/runs/`에 남습니다. 다른 복제본에서 시작하면 서로 다른 기록이 보입니다.

### AI 도구 준비

| 하고 싶은 일                                         | 필요한 도구                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| New Flow에서 대화로 설계하기, 지침 다듬기, 문서 요약 | Codex CLI와 ChatGPT 로그인                                           |
| 저장한 플로우의 작업 단계 실행                       | 각 단계에서 선택한 Codex 또는 Claude Code의 공식 CLI와 로그인        |
| 터미널에서 허용된 플로우 검색 및 실행                | Workplot CLI와 Python 3.9 이상. 실행할 때는 각 단계의 AI 도구도 필요 |

서버를 시작할 터미널에서 사용할 도구의 `codex login status` 또는 `claude auth status`를 확인합니다. 로그인이 필요하면 각각 `codex login` 또는 `claude auth login`을 사용하세요. 도구를 새로 설치했다면 서버를 다시 시작하고 **Settings**에서 감지 여부를 확인하세요.

Workplot에서 별도 모델 API 키를 설정할 필요는 없습니다. AI 작업은 공식 도구의 네트워크 연결과 계정 사용 한도를 따릅니다. 로그인이 실패하면 다른 도구로 자동 전환하지 않습니다.

## 첫 플로우

1. **New Flow**에서 아래 메모와 요청을 함께 보내세요. 폴더 없이 시작할 수 있습니다. 다른 예시를 보려면 **주간 인계**를 선택하세요.

   > 회의 메모를 결정 사항과 미정 사항으로 나눠 줘. 각 항목에 근거 문장을 붙이고, 정하지 않은 날짜는 추측하지 마.
   >
   > 회의 메모 — 이번 수요일 시범 배포를 확정했다. 고객 공지 시점은 미정이다.

2. **결과를 확인하세요.** 시범 배포는 결정 사항에, 고객 공지 시점은 미정 사항에 있어야 합니다. 고칠 점이 있으면 대화에서 요청하세요.
3. **Save Flow**가 보이면 이름과 다음에도 쓸 지침을 확인하고 **Save**를 누릅니다. 계속 적용할 수정만 선택하세요. 단계를 직접 구성하려면 **Create Flow** 또는 **Open Editor**에서 편집한 뒤 저장합니다.
4. 간편 저장 후 **New input**에서 새 메모를 넣고 **Start run**을 누릅니다. Editor에서 저장했다면 **Flows**에서 해당 플로우를 펼치고 입력을 선택해 **Run**을 누릅니다. 저장만으로 실행되지는 않습니다.
5. **Runs**에서 결과 문서를 확인합니다. 답변이나 승인이 필요한 실행은 **Inbox**에 모입니다.

이미 만들어 둔 방법을 찾으려면 **New Flow → Find a Flow**에서 필요한 결과를 설명하세요. 추천한 버전을 사용하려면 **Use this flow**, 새로 설계하려면 **Design new flow**를 선택합니다.

## Workplot CLI

저장해 둔 문서형 플로우를 터미널이나 같은 Mac의 AI 에이전트에서 실행할 수 있습니다. **브라우저를 열거나 서버를 미리 시작할 필요가 없습니다.** 첫 요청 시 4310 서버가 꺼져 있으면 CLI가 백그라운드에서 시작합니다. 명령이 끝나도 서버와 예약 작업은 계속 동작합니다.

플로우를 호출하는 에이전트와 각 단계를 수행하는 AI는 따로 정합니다. 예를 들어 Codex가 CLI로 실행을 요청해도, 단계에 지정한 담당 도구는 바뀌지 않습니다.

### 1. 소유자가 권한 지정하기

빌드한 저장소에서 아래 명령으로 허용 가능한 플로우를 확인하세요. 첫 줄은 현재 터미널에만 명령 경로를 추가합니다. [사용자 계정에 CLI 설치하기](docs/agent-access.md#workplot-cli)

```sh
export PATH="$PWD/scripts:$PATH"
workplot --help
node apps/server/dist/agent-admin.js flows
```

목록에서 원하는 `ID@버전`을 복사해 아래 `FLOW_ID@VERSION`을 교체하세요. 예시는 `meeting-helper`에 해당 버전을 24시간 동안 한 번 실행할 권한을 줍니다. 횟수가 0이면 조회와 입력 검사만 허용합니다. 새 버전을 저장해도 부여한 권한은 원래 버전에 유지됩니다.

```sh
node apps/server/dist/agent-admin.js grant meeting-helper 1 FLOW_ID@VERSION
```

소유자가 **Settings → External access → Connect**에서 직접 발급해도 됩니다. 기존 권한의 ID는 `node apps/server/dist/agent-admin.js list`로 확인합니다. 에이전트에는 해당 권한의 `id`만 전달하고 토큰 파일 내용은 공유하지 마세요.

> **목록이 비어 있다면** 저장한 버전이 읽기 전용 문서 작업인지 확인하세요. 작업이 하나인 Codex 플로우는 **Editor → Step → Tools → Git 작업 폴더 권한**을 **읽기 전용**으로 설정하고 저장해야 할 수 있습니다. 작업 폴더, 외부 도구, 연결된 스킬이나 하위 플로우가 있는 버전은 제외됩니다.

### 2. 플로우 찾고 실행하기

`GRANT_ID`를 발급 결과의 `id`로 교체합니다. `search` 결과의 `flowId`와 `version`을 `@`로 이어서 `FLOW_ID@VERSION`에 넣으세요. `inspect`에서 필요한 항목과 단계별 담당 도구를 확인합니다.

```sh
export WORKPLOT_GRANT='GRANT_ID'
workplot list
workplot search "회의"
FLOW='FLOW_ID@VERSION'
workplot inspect "$FLOW"
```

아래 예시는 필수 항목이 `회의 메모`인 경우입니다. `prepare`는 실행 횟수를 쓰지 않습니다. `valid`가 `true`일 때만 실행합니다.

```sh
MEMO='회의 메모: 금요일 배포를 확정했다. 공지 시점은 미정이다.'
printf '%s\n' "$MEMO" | workplot prepare "$FLOW" &&
  printf '%s\n' "$MEMO" | workplot run "$FLOW" --request-id meeting-001 --wait 60
```

실행 요청 후 응답을 놓쳤다면 같은 권한·버전·자료·요청 ID로 `run`만 다시 보내세요. 이미 접수된 요청은 남은 횟수가 0이어도 다시 조회할 수 있습니다. 새 업무에는 새 요청 ID를 씁니다. `--wait 60`은 최대 60초간 응답을 기다리며, 시간이 지나도 실행은 계속됩니다.

### 3. 결과 받기

JSON 응답에서 `runId`와 `nextAction`을 확인하세요. 아래 `RUN_ID`는 응답의 실제 값으로 바꿉니다.

| `nextAction`           | 할 일                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `get_run`              | `workplot status RUN_ID --wait 60`으로 다시 확인합니다.                                               |
| `ask_user`             | 응답의 `link`를 열어 직접 답변하거나 검토합니다. `workplot inbox`로 대기 목록을 볼 수 있습니다.       |
| `get_result`           | `workplot result RUN_ID`로 본문을 읽습니다. 문서가 여러 개면 `results`에 나온 파일명을 뒤에 붙입니다. |
| `wait` / `inspect_run` | 각각 사용 한도 대기와 실행 확인이 필요한 상태입니다. `reason`과 실행 링크를 확인합니다.               |

해당 권한으로 시작한 실행만 조회할 수 있습니다. 사용을 마치면 `node apps/server/dist/agent-admin.js revoke GRANT_ID`로 접근을 회수합니다. 이미 시작한 실행은 **Runs**에서 따로 중단하세요.

### AI 에이전트에 맡기기

같은 Mac에서 신뢰하는 도구에만 권한을 주세요. 에이전트가 환경변수를 상속하지 않으면 `workplot --grant GRANT_ID search "회의"`처럼 명령마다 권한 ID를 지정합니다. 에이전트가 `workplot`을 찾을 수 있는 환경에서 다음처럼 요청하세요.

> Workplot CLI로 허용된 플로우 중 회의 메모를 정리하는 것을 찾아 한 번 실행해 줘. 메모는 “금요일 배포를 확정했다. 공지 시점은 미정이다.”야. 검토가 필요하면 링크를 보내고 기다려 줘. 완료되면 결과 문서에서 결정 사항과 미정 사항을 알려 줘.

[CLI 옵션 및 MCP·HTTP 연결 안내](docs/agent-access.md) · [실제 에이전트 검증 범위](docs/agent-access.md#검증-범위)

## 편집과 검토

**Editor**에서 단계를 선택하면 **Step**에 그 단계의 속성이 열립니다. 플로우 전체의 이름, 프로젝트, 입력 자료는 **Flow**에서 바꿉니다.

- **단계 추가** — **+ Step**은 AI 작업을 추가합니다. 옆 메뉴에서 AI 검토를 고르면 앞선 결과를 AI가 검토하고, 사용자 검토를 고르면 사람이 결정할 때까지 멈춥니다. 메뉴에서 유형을 고르는 즉시 표시된 위치에 추가됩니다.
- **자료 전달** — 세로 배치에서는 아래 출력 단자를 다음 단계 위쪽 입력 단자에 연결합니다. 가로 배치에서는 오른쪽에서 왼쪽으로 연결합니다. **Connections**에서 실행 순서와 전달할 문서를 따로 확인하세요. 순서상 먼저 실행한 작업의 결과만 전달할 수 있습니다.
- **담당 도구** — **Step → Tools**에서 Codex 또는 Claude Code를 선택합니다. 기존 플로우에서 담당 도구가 생략된 단계는 Codex로 실행합니다. Claude Code가 포함된 플로우는 텍스트 작업용이며 작업 폴더·이미지 첨부·화면 작업을 지원하지 않습니다.
- **AI와 편집** — **Ask AI**에서 **Flow**는 전체 구성, **Step**은 선택한 지침을 다룹니다. **Apply to draft**를 눌러야 제안이 초안에 반영됩니다. **Save**로 저장한 버전은 새 실행부터 적용되며 진행 중인 실행과 이전 결과는 기존 버전을 유지합니다.

### 이번 결과와 다음 회차 구분하기

**문서 승인**은 이번 결과를 확인하고 다음 단계로 넘어가는 결정입니다. **다음 회차 시작 승인**은 인계 내용을 바탕으로 새 회차를 시작하는 결정입니다. 두 경우 모두 **Inbox**에서 대상 문서와 다음 행동을 확인하세요.

- **결과 비교** — **Runs**에서 문서를 열거나 Editor의 단계에서 결과 파일명을 눌러 회차별 결과를 비교합니다.
- **실패 복구** — 재시도할 수 있는 실행에서는 **Retry failed step**으로 실패한 단계부터 다시 진행합니다. 승인한 문서가 바뀌면 재시도가 차단될 수 있습니다.
- **회차 반복** — **Set up auto-approval**에서 종료 시각과 추가 회차 범위를 정합니다. 종료된 루프는 **Start from last handoff**로 이어갈 수 있습니다. [자동승인과 OpenAI Persistent의 차이](docs/execution-modes.md)

## 자료와 작업 방식 재사용

AI 작업이 작성한 문서를 검토할 때는 이번 결과만 고치는 것이 기본입니다. 예를 들어 출시 공지에서 날짜를 한 번 고쳤다면 그 날짜는 이번 문서에만 남기세요. 매번 같은 문제가 생긴다면 **다음 실행에도 규칙 적용**에서 “시험 공개일을 전체 출시일로 쓰지 않는다”처럼 다시 쓸 기준만 적습니다. **Preview node instructions**로 확인한 뒤 **Save rule and approve**를 누르면 현재 문서를 승인하고 새 버전을 저장합니다. 다른 프로젝트에서도 이 버전으로 시작하는 실행에 적용됩니다. 진행 중인 실행은 원래 버전을 유지합니다.

### 프로젝트와 이전 문서

**Select project**에서 Git이 없는 폴더도 선택할 수 있습니다. 폴더 안의 파일명과 확장자로 작업을 추천합니다. 메시지를 보내거나 플로우를 만들 때 폴더명, 입력한 설명, 선택한 문서 최대 4개의 이름과 각 문서의 첫 3,000자를 공유합니다. 폴더 선택만으로 파일 수정 권한이 생기지는 않습니다.

- **Recent → Reopen**에서 최근 폴더의 변경 사항과 공유할 파일을 확인합니다. 폴더 기억을 지원하는 브라우저에서 **Forget**을 누르면 로컬 연결과 선택 정보가 지워지고 기존 대화와 저장한 플로우는 유지됩니다.
- **Link Flows**로 함께 쓸 플로우를 최대 세 개 선택합니다. 같은 프로젝트의 후보를 먼저 보여줍니다. 폴더 기억을 켠 경우 직접 고른 연결만 기억합니다. 저장본의 버전과 최근 실행의 버전은 다를 수 있습니다.
- **History → Details → Use text**로 결과의 선택 영역과 출처를 대화 초안에 복사합니다. 3,000자 이내의 문서는 전체를 가져올 수도 있습니다. 회차 요청은 한 건씩 선택합니다. 전송 전에는 AI에 공유되지 않습니다.

### 스킬과 예약

- **Workplot에서 스킬 사용** — Editor의 **Ask AI → Flow** 입력창에서 `$`로 Codex 스킬을 찾습니다. 단계에 연결하고 저장하면 해당 작업에서 저장 당시와 일치하는 `SKILL.md` 지침을 Codex에 전달합니다.
- **Codex에서 플로우 사용** — **Flows → Flow settings → Register as Codex skill**로 `~/.agents/skills/<이름>/SKILL.md`를 만듭니다. 로컬 서버가 켜진 상태에서 새 Codex 대화에 등록한 이름을 넣어 `$shop-intro 이 자료로 실행해줘`처럼 요청하세요. 저장 버전을 바꾸려면 **Manage skills**에서 갱신합니다.
- **현황 확인** — [Workplot 스킬](.agents/skills/workplot/SKILL.md)을 사용할 수 있는 Codex 대화에서는 `$workplot 워크플롯 현황 알려줘`로 실행과 승인 대기 내역을 확인합니다. [AI 설계 지침](.agents/skills/workplot/references/flow-design.md)
- **예약 실행** — **Flows → Flow settings → Add schedule**에서 버전과 매일 또는 매주 실행할 서울 시각을 지정합니다. 고정 자료나 `.local/schedule-inputs/`의 텍스트 파일을 사용합니다. 서버가 꺼져 있거나 Mac이 잠든 동안 놓친 회차는 소급 실행하지 않습니다.

### 팀 공유와 병렬 개발

Editor의 **Flow**에서 **Project**와 **Tags**를 지정하면 **Flows**에서 프로젝트명이나 `#태그`로 찾을 수 있습니다. **Export flow**로 내보낸 `.workplot.json`에는 단계 지침, 승인 위치, 연결한 하위 플로우의 고정 버전이 포함됩니다. 기본 입력 자료와 로컬 작업 폴더 연결은 빠지지만 지침 본문은 남으므로 공유 전에 확인하세요.

동료는 **Import flow**에서 버전 차이와 권한을 검토하고 자기 Mac의 폴더를 연결합니다. 하위 플로우의 새 버전을 가져와도 기존 부모의 연결은 그대로입니다. 바꾸려면 부모의 **Connections**에서 새 버전을 선택하고 저장하세요.

같은 Git 저장소에서 독립된 개발 작업을 진행할 때는 **Worktree run**을 사용합니다. 작업별로 별도 작업 폴더와 브랜치를 만듭니다. Git 커밋 단계는 변경과 검증 결과를 확인해 커밋하거나 생략 사유를 기록합니다. 원본 반영은 통합 큐에서 검사한 SHA와 변경 내용을 확인한 뒤 승인합니다.

[Git 개발과 통합](docs/git-development-plan.md) · [병렬 개발 계획](docs/parallel-development-plan.md)

## 개발과 검증

일반 사용은 `npm start`, 소스 변경을 확인할 때는 `npm run dev`를 사용합니다. 두 방식 모두 4310을 사용하므로 동시에 시작하지 마세요. CLI가 시작한 서버가 있다면 진행 중인 실행과 예약을 먼저 확인하세요.

| 위치                 | 역할                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `apps/web`           | React, Vite, React Flow 기반 편집기와 실행 화면. 개발 주소는 [127.0.0.1:5173](http://127.0.0.1:5173)입니다. |
| `apps/server`        | Fastify, SQLite, 공식 CLI 실행과 버전별 기록 관리. [세션과 저장 계약](apps/server/T02.md)                   |
| `packages/contracts` | 웹과 서버가 공유하는 Zod 스키마                                                                             |
| `scripts/workplot`   | 터미널과 로컬 에이전트용 CLI                                                                                |
| `qa`, `e2e`          | CLI 회귀 검사와 브라우저 시나리오                                                                           |

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
python3 -B -m unittest discover -s qa -p 'test_*.py'
```

브라우저 검사는 `npx playwright install chromium` 후 `npm run test:e2e`로 실행합니다. `npm run qa`는 격리한 서버에서 브라우저 검사와 **실제 Codex 실행**을 함께 진행합니다. 실행 전에 [QA 항목과 조건](docs/phase-1/qa.md)을 확인하세요.

[현재 개발 범위](docs/quality-plan.md#현재-개발-범위) · [프로젝트 지침](AGENTS.md) · [디자인 가이드](docs/design/workplot.md) · [도구 연결 검증](apps/server/T01.md) · [제품 요구사항](https://chatgpt.com/space/page_61bc38060bb88191b00f1fdf8fd6edaf) · [기술 스택](https://chatgpt.com/space/page_f5d0380c832c81918ec26c4524328de3) · [과제 목록](https://chatgpt.com/space/page_4c85afd5a6a88191ad27f94aa9b68940)

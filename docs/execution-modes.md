# 실행 방식과 자동승인

Editor → Run settings → GPT settings에서 Astra 6.3을 선택한 뒤 Standard 또는 Persistent를 지정한다. 실행 설정은 이번 실행에 쓰인다. 저장한 단계의 AI settings가 Inherit일 때만 실행 설정을 따른다. 특정 단계에서 Astra 6.3 High 또는 Persistent를 고르면 해당 설정을 Flow 버전에 저장한다. 기존 실행의 버전은 바뀌지 않는다.

Persistent는 OpenAI Codex의 한 호출에 적용된다. 시간 제한은 호출당 기본 30분이며 입력 계약은 1~1440분이다. 한 단계에서 여러 번 호출할 수 있다. Stop run으로 중지할 수 있다. 시간 제한을 늘려도 출력 크기, 권한, 사용자 검토는 유지된다.

자동승인은 후속 회차를 시작할지 판단한다. Persistent를 켜도 자동승인이 활성화되거나 이전 대화를 기억하지 않는다. 목표 제안과 채점은 실행 기본값이 Persistent인 경우 같은 모델의 High를 사용한다. 기존 인계 규칙을 활용하려면 다음 회차 시작 승인 바로 앞 작업의 지침에 아래 문단을 넣는다.

> 완료 기준을 실제 결과와 대조하고 근거를 적는다. 완료했거나 검증할 새 과제가 없으면 마지막 줄에 [END_LOOP]를 단독으로 적는다. 검증 가능한 과제가 남았다면 다음 첫 작업을 적고 마지막 줄에 [CONTINUE_LOOP]를 단독으로 적는다.

이 규칙은 문서의 마지막 줄을 읽는다. 근거의 정확성을 독립적으로 증명하지 않는다. 두 표식이 지침에 있는데 최종 표식이 누락되면 수동 확인을 기다린다.

Runs → Flow settings → Activity에서 실제 모델, 모드, 호출 시간과 토큰을 확인한다. 합계는 사용량이 보고된 호출의 입력과 출력만 더한다. 캐시와 추론은 중복 합산하지 않는다. 병렬 호출 합계는 경과 시간과 다를 수 있다.

## 연동 계약

- 브라우저 세션의 GET /api/execution-modes는 서버가 실행 가능한 CLI의 내장 모델 목록에서 확인한 기능을 제공한다. 계정 사용 권한이나 잔여 할당량을 보장하지 않는다. CLI를 교체했다면 서버를 재시작한다.
- 실행 또는 작업 단계의 modelSettings 예시는 아래와 같다. execution과 effort는 동시에 지정할 수 없다.

```json
{"model":"gpt-6.3-astra","execution":{"provider":"openai","mode":"persistent","minutes":30}}
```

- 새 제공자는 packages/contracts/src/workflows.ts의 제공자별 스키마와 모델 검증, 지원 기능 조회, 해당 제공자의 호출 변환과 관측 검증을 함께 추가한다. Codex 전용 인수는 apps/server/src/codex-modes.ts에서 변환한다. 지원되지 않거나 실제 모드를 확인할 수 없으면 오류로 처리한다.
- 에이전트용 문서 실행과 스킬 비교에서는 장시간 실행을 허용하지 않는다.

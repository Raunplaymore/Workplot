import { persistentModel, type ModelSettings } from '@studio/contracts';

export function AstraSettings({
  value,
  change,
  available,
  step = false,
}: {
  value?: ModelSettings;
  change: (v?: ModelSettings) => void;
  available: boolean;
  step?: boolean;
}) {
  const execution = value?.execution;
  const mode = execution?.mode ?? (step && !value ? 'inherit' : 'standard');
  const label = step ? '단계 실행 방식' : '실행 방식';
  return (
    <>
      <label>
        {label}
        <select
          aria-label={label}
          value={mode}
          onChange={(e) => {
            const next = e.target.value;
            if (next === 'inherit') return change();
            change(
              next === 'persistent'
                ? {
                    model: persistentModel,
                    execution: {
                      provider: 'openai',
                      mode: 'persistent',
                      minutes: 30,
                    },
                  }
                : { model: persistentModel, effort: 'high' },
            );
          }}
        >
          {step && <option value="inherit">실행 설정 따르기</option>}
          <option value="standard">
            {step ? 'Astra 6.3 · High' : 'Standard'}
          </option>
          <option value="persistent" disabled={!available}>
            OpenAI · Astra 6.3 · Persistent
          </option>
        </select>
      </label>
      {execution && (
        <label>
          호출당 제한
          <select
            aria-label={step ? '단계 호출당 제한' : '호출당 제한'}
            value={execution.minutes}
            onChange={(e) =>
              change({
                model: persistentModel,
                execution: { ...execution, minutes: Number(e.target.value) },
              })
            }
          >
            {[...new Set([5, 15, 30, 60, 240, 1440, execution.minutes])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {m}분
                </option>
              ))}
          </select>
        </label>
      )}
      {!available && execution && (
        <p role="alert">현재 Codex에서 Persistent를 사용할 수 없습니다.</p>
      )}
    </>
  );
}

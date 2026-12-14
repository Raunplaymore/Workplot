import { useEffect, useState } from 'react';
import { reviewSuggestionsSchema, type ReviewPattern } from '@studio/contracts';
import { localJson } from './local-request';
import styles from './WorkflowStudio.module.css';

const rules: Record<ReviewPattern, string> = {
  heading: '문서 첫 줄에 내용을 요약한 Markdown 제목(#)을 붙인다.',
  quote:
    '결론의 근거가 되는 원문 한 문장을 그대로 인용해 문서 끝에 Markdown 인용문(> )으로 표시한다. 근거가 없으면 인용을 생략한다.',
  bullets: '여러 항목을 나열할 때 Markdown 글머리 기호(-)를 사용한다.',
  table: '비교할 항목이 둘 이상이면 Markdown 표로 정리한다.',
  unknown:
    '담당자나 기한 등 일정 정보가 명시되지 않았으면 추측하지 않고 미정으로 표시한다.',
};
export function ReviewSuggestions({
  run,
  instructions,
  selected,
  change,
}: {
  run: string;
  instructions: string;
  selected: string[];
  change: (next: string[]) => void;
}) {
  const [items, setItems] = useState<
    ReturnType<typeof reviewSuggestionsSchema.parse>
  >([]);
  useEffect(() => {
    let active = true;
    void localJson(
      reviewSuggestionsSchema,
      '/runs/' + run + '/review-suggestions',
    )
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [run]);
  const options = items.filter(
    (item) => !instructions.includes(rules[item.kind]),
  );
  if (!options.length) return null;
  return (
    <div className={styles.reviewSuggestions}>
      <strong>반복 수정</strong>
      <small>
        같은 버전의 이 단계에서 승인한 수정입니다. 원하는 규칙만 선택하세요.
      </small>
      {options.map(({ kind, count }) => {
        const rule = rules[kind],
          checked = selected.includes(rule);
        return (
          <label key={kind}>
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                change(
                  checked
                    ? selected.filter((r) => r !== rule)
                    : [...selected, rule],
                )
              }
            />
            <span>{rule}</span>
            <small>{count}회</small>
          </label>
        );
      })}
    </div>
  );
}

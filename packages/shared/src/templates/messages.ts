import type { Field } from './dsl.js';
import type { ValueIssue } from './engine.js';

type MessageField = Pick<Field, 'label' | 'type' | 'maxLength' | 'min' | 'max'> & Partial<Pick<Field, 'maxRows'>>;

function rangeText(f: MessageField): string {
  // 표(rows)는 min·max 가 없고 행 수 상한(maxRows)만 있다
  if (f.type === 'rows' && f.maxRows !== undefined) return `${f.maxRows}행 이하`;
  if (f.min !== undefined && f.max !== undefined) return `${f.min} 이상 ${f.max} 이하`;
  return f.min !== undefined ? `${f.min} 이상` : `${f.max} 이하`;
}

function formatMessage(name: string, type: Field['type']): string {
  switch (type) {
    case 'date':
      return `${name} 항목은 실제 날짜(YYYY-MM-DD)여야 합니다.`;
    case 'time':
      return `${name} 항목은 HH:mm 형식(24시간)이어야 합니다.`;
    case 'phone':
      return `${name} 항목은 전화번호 형식이어야 합니다(예: 010-1234-5678).`;
    case 'rrn':
      return `${name} 항목은 주민등록번호 13자리여야 합니다.`;
    default:
      return `${name} 항목의 형식이 올바르지 않습니다.`;
  }
}

/**
 * 검증 오류 → 사용자에게 보여 줄 한국어 문구.
 * 계약은 오류 코드(ValueIssue.code)이고 문구는 바뀔 수 있다. 문구를 비교하는 코드를 쓰지 않는다.
 * field 는 issue.key 에 해당하는 템플릿 필드(없으면 템플릿에 없는 항목으로 안내).
 */
export function issueMessage(issue: ValueIssue, field?: MessageField): string {
  if (!field || issue.code === 'unknown_field') return `템플릿에 없는 항목입니다: ${issue.key}`;
  const name = `'${field.label}'`;
  switch (issue.code) {
    case 'required':
      return `${name} 항목은 필수 입력입니다.`;
    case 'invalid_type':
      return `${name} 항목의 값 종류가 올바르지 않습니다.`;
    case 'invalid_format':
      return formatMessage(name, field.type);
    case 'too_long':
      return `${name} 항목은 ${field.maxLength}자 이하로 입력해 주세요.`;
    case 'out_of_range':
      return `${name} 항목은 ${rangeText(field)} 값만 입력할 수 있습니다.`;
    case 'invalid_option':
      return `${name} 항목에 선택할 수 없는 값이 있습니다.`;
  }
}

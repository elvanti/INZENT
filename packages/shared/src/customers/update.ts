// 고객 수정(TASK-042 수정 화면, TASK-041 수정 API). 새 입력을 검증하고 바뀐 칸만 골라낸다.
// 저장은 version 으로 낙관적 잠금을 건다(schema `version`): 저장 계층이 expectedVersion 과 다르면 거부한다.
import { formatPhone } from './normalize.js';
import {
  DRIVING_TYPE_LABELS,
  type Customer,
  type CustomerFieldError,
  type CustomerFields,
  type DrivingType,
} from './types.js';
import { validateCustomerInput } from './validate.js';

/** 화면·변경 내역에 쓰는 칸 이름. */
export const CUSTOMER_FIELD_LABELS: Record<keyof CustomerFields, string> = {
  customerType: '고객 구분',
  name: '이름',
  phone: '연락처',
  birthDate: '생년월일',
  gender: '성별',
  rrnFront6: '주민번호 앞자리',
  rrnBack1: '주민번호 뒷자리 첫 숫자',
  jobCode: '직업 코드',
  jobText: '직업',
  workplaceName: '직장명',
  homeAddress: '자택 주소',
  homeAddressDetail: '자택 상세 주소',
  officeAddress: '직장 주소',
  officeAddressDetail: '직장 상세 주소',
  isDriver: '운전 여부',
  drivingType: '운전 구분',
  memo: '메모',
};

const FIELDS = Object.keys(CUSTOMER_FIELD_LABELS) as (keyof CustomerFields)[];

type FieldValue = CustomerFields[keyof CustomerFields];

export interface CustomerFieldChange {
  field: keyof CustomerFields;
  label: string;
  before: FieldValue;
  after: FieldValue;
  /** 화면용 글자. 빈 값은 '(없음)'. */
  beforeText: string;
  afterText: string;
}

function display(field: keyof CustomerFields, v: FieldValue): string {
  if (v === null || v === '') return '(없음)';
  switch (field) {
    case 'phone':
      return formatPhone(v as string);
    case 'gender':
      return v === 'M' ? '남' : '여';
    case 'isDriver':
      return v ? '예' : '아니오';
    case 'drivingType':
      return DRIVING_TYPE_LABELS[v as DrivingType] ?? String(v);
    case 'customerType':
      return v === 'managed' ? '관리' : '가망';
    default:
      return String(v);
  }
}

/** 지금 값과 새 값을 칸별로 비교해 바뀐 것만 돌려준다. */
export function diffCustomerFields(current: CustomerFields, next: CustomerFields): CustomerFieldChange[] {
  const changes: CustomerFieldChange[] = [];
  for (const field of FIELDS) {
    const before = current[field];
    const after = next[field];
    if (before === after) continue;
    changes.push({
      field,
      label: CUSTOMER_FIELD_LABELS[field],
      before,
      after,
      beforeText: display(field, before),
      afterText: display(field, after),
    });
  }
  return changes;
}

/** 저장된 고객 행에서 수정 가능한 칸만 꺼낸다. */
export function pickCustomerFields(c: Customer): CustomerFields {
  const out = {} as Record<keyof CustomerFields, FieldValue>;
  for (const f of FIELDS) out[f] = c[f];
  return out as CustomerFields;
}

export type CustomerUpdatePlan =
  | { ok: false; errors: CustomerFieldError[] }
  | {
      ok: true;
      /** 바뀐 칸이 없으면 빈 배열(저장할 필요 없음). */
      changes: CustomerFieldChange[];
      /** 저장 계층에 넘길 바뀐 칸만. */
      patch: Partial<CustomerFields>;
      /** 이 값과 저장된 version 이 같을 때만 저장한다. */
      expectedVersion: number;
      /**
       * 주민번호 앞6·뒤1 이 바뀌었으면 true. 저장된 13자리 봉투(rrnEnc)는 더 이상 맞지 않으므로
       * 호출자가 새로 암호화해 함께 보내거나 rrnEnc 를 비워야 한다.
       */
      rrnChanged: boolean;
    };

/** 수정 입력을 검증하고 저장 계획을 만든다. 입력은 등록과 같은 모양(CustomerInput)의 전체 값이다. */
export function planCustomerUpdate(current: Customer, input: unknown): CustomerUpdatePlan {
  const v = validateCustomerInput(input);
  if (!v.ok) return v;
  const changes = diffCustomerFields(pickCustomerFields(current), v.value);
  const patch: Partial<CustomerFields> = {};
  for (const c of changes) (patch as Record<string, FieldValue>)[c.field] = c.after;
  return {
    ok: true,
    changes,
    patch,
    expectedVersion: current.version,
    rrnChanged: changes.some((c) => c.field === 'rrnFront6' || c.field === 'rrnBack1'),
  };
}

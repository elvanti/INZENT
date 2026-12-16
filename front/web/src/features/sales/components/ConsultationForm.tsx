import { useState, type ReactNode } from 'react';
import {
  CONSULT_REMIND_LABELS,
  CONSULT_REMIND_MINUTES,
  CONSULT_STAGE_LABELS,
  CONSULT_STAGES,
  DEFAULT_CONSULT_REMIND_MINUTES,
  parseConsultationInput,
  type ConsultationField,
  type ConsultationInput,
  type ConsultRemindMinutes,
} from '@inzent/shared';
import { Button, Select, Textarea, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { CustomerSuggestions } from './CustomerSuggestions';
import styles from './sales.module.css';

export interface ConsultationFormValue {
  /** 이은 등록 고객. 없으면 미등록(가망) 고객 */
  customerId: string | null;
  customerName: string;
  phone: string;
  stage: string;
  date: string;
  noon: string;
  hour: string;
  minute: string;
  memo: string;
  address: string;
  addressDetail: string;
  /** 미리 알림 분(문자열) 또는 'none' */
  remind: string;
}

type TextKey = Exclude<keyof ConsultationFormValue, 'customerId'>;

export const emptyConsultation = (date: string): ConsultationFormValue => ({
  customerId: null,
  customerName: '',
  phone: '',
  stage: '',
  date,
  noon: 'pm',
  hour: '2',
  minute: '0',
  memo: '',
  address: '',
  addressDetail: '',
  remind: String(DEFAULT_CONSULT_REMIND_MINUTES),
});

/** 저장된 상담 → 폼 값('YYYY-MM-DDTHH:mm' → 오전/오후·시·분) */
export function consultationToForm(c: {
  customerId: string | null;
  customerName: string;
  phone: string | null;
  stage: string;
  at: string;
  memo: string;
  placeAddress: string | null;
  placeDetail: string | null;
  remindMinutes: number | null;
}): ConsultationFormValue {
  const h = Number(c.at.slice(11, 13));
  return {
    customerId: c.customerId,
    customerName: c.customerName,
    phone: c.phone ?? '',
    stage: c.stage,
    date: c.at.slice(0, 10),
    noon: h < 12 ? 'am' : 'pm',
    hour: String(h % 12 === 0 ? 12 : h % 12),
    minute: String(Number(c.at.slice(14, 16))),
    memo: c.memo,
    address: c.placeAddress ?? '',
    addressDetail: c.placeDetail ?? '',
    remind: c.remindMinutes === null ? REMIND_NONE : String(c.remindMinutes),
  };
}

const REMIND_NONE = 'none';
const REMINDS = [
  ...CONSULT_REMIND_MINUTES.map((m) => ({ value: String(m), label: CONSULT_REMIND_LABELS[m] })),
  { value: REMIND_NONE, label: '알리지 않음' },
];
const remindOf = (s: string) =>
  (CONSULT_REMIND_MINUTES as readonly number[]).includes(Number(s)) ? (Number(s) as ConsultRemindMinutes) : null;

const HOURS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}시` }));
const MINUTES = Array.from({ length: 12 }, (_, i) => ({
  value: String(i * 5),
  label: `${String(i * 5).padStart(2, '0')}분`,
}));

/** 상담 등록·수정 폼. 검증은 shared parseConsultationInput(칸별 오류) */
export function ConsultationForm({
  initial,
  submitLabel,
  busy,
  plannerPicker,
  ownerId,
  onSubmit,
  onCancel,
}: {
  initial: ConsultationFormValue;
  submitLabel: string;
  busy: boolean;
  /** 보조(assistant)가 대리 입력할 설계사 고르기 */
  plannerPicker?: ReactNode;
  /** 이 상담의 담당 설계사. 이 사람의 고객만 이을 수 있다(DB 정책) */
  ownerId: string;
  /** remindMinutes: 몇 분 전에 알릴지(웹 푸시). null 이면 알리지 않는다 */
  onSubmit: (v: ConsultationInput, remindMinutes: ConsultRemindMinutes | null) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<ConsultationField, string>>>({});
  const [typed, setTyped] = useState('');
  // 고객을 이은 뒤 담당 설계사를 바꾸면 연결은 풀린다
  const [linkOwner, setLinkOwner] = useState(ownerId);
  const linked = v.customerId !== null && linkOwner === ownerId;
  const set = (k: TextKey) => (value: string) => setV((p) => ({ ...p, [k]: value }));
  const input = (k: TextKey) => ({
    value: v[k],
    onChange: (e: { target: { value: string } }) => set(k)(e.target.value),
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = parseConsultationInput({ ...v, customerId: linked ? v.customerId : null });
        if (!r.ok) {
          setErrors(Object.fromEntries(r.errors.map((x) => [x.field, x.message])));
          return;
        }
        setErrors({});
        onSubmit(r.value, remindOf(v.remind));
      }}
    >
      <div className={styles.formGrid}>
        {plannerPicker}
        <div className={page.group}>
          <TextField
            label="고객 이름"
            required
            maxLength={50}
            error={errors.customerName}
            readOnly={linked}
            help={linked ? '등록된 고객과 이어져 있습니다.' : undefined}
            value={v.customerName}
            onChange={(e) => {
              set('customerName')(e.target.value);
              setTyped(e.target.value);
            }}
          />
          {linked ? (
            <Button type="button" variant="ghost" onClick={() => setV((p) => ({ ...p, customerId: null }))}>
              연결 해제
            </Button>
          ) : (
            <CustomerSuggestions
              name={typed}
              ownerId={ownerId}
              onPick={(c) => {
                setV((p) => ({ ...p, customerId: c.id, customerName: c.name, phone: c.phone ?? p.phone }));
                setLinkOwner(ownerId);
                setTyped('');
              }}
            />
          )}
        </div>
        <TextField label="연락처" inputMode="tel" maxLength={20} error={errors.phone} {...input('phone')} />
        <Select
          label="상담 단계"
          required
          options={CONSULT_STAGES.map((s) => ({ value: s, label: CONSULT_STAGE_LABELS[s] }))}
          value={v.stage}
          onValueChange={set('stage')}
          error={errors.stage}
        />
        <TextField label="상담일" type="date" required error={errors.date} {...input('date')} />
        <Select
          label="오전/오후"
          options={[
            { value: 'am', label: '오전' },
            { value: 'pm', label: '오후' },
          ]}
          value={v.noon}
          onValueChange={set('noon')}
          error={errors.time}
        />
        <Select label="시" options={HOURS} value={v.hour} onValueChange={set('hour')} />
        <Select label="분" options={MINUTES} value={v.minute} onValueChange={set('minute')} />
        <Select
          label="미리 알림"
          help="알림을 켠 기기로 보냅니다(일정 탭에서 켜기)."
          options={REMINDS}
          value={v.remind}
          onValueChange={set('remind')}
        />
        <TextField label="장소" maxLength={200} error={errors.address} {...input('address')} />
        <TextField label="상세 장소" maxLength={200} {...input('addressDetail')} />
        <Textarea
          label="상담 내용"
          className={styles.wide}
          maxLength={4000}
          rows={4}
          error={errors.memo}
          {...input('memo')}
        />
      </div>
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          닫기
        </Button>
      </div>
    </form>
  );
}

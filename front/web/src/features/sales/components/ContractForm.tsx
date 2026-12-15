import { useState } from 'react';
import { CONTRACT_STATUS_LABELS, CONTRACT_STATUSES, isCompleted, type ContractStatus } from '@inzent/shared';
import { Button, InlineNotice, Select, TextField } from '@inzent/ui';
import styles from './sales.module.css';

export interface ContractBody {
  status: ContractStatus;
  monthlyPremium: number;
  expectedDate: string | null;
  contractDate: string | null;
  firstPaidDate: string | null;
  paidInstallments: number;
  insurerName: string | null;
  productName: string | null;
}

type Raw = Record<
  | 'status'
  | 'monthlyPremium'
  | 'expectedDate'
  | 'contractDate'
  | 'firstPaidDate'
  | 'paidInstallments'
  | 'insurerName'
  | 'productName',
  string
>;

export const contractToRaw = (c: ContractBody | null): Raw => ({
  status: c?.status ?? 'in_force',
  monthlyPremium: c ? String(c.monthlyPremium) : '',
  expectedDate: c?.expectedDate ?? '',
  contractDate: c?.contractDate ?? '',
  firstPaidDate: c?.firstPaidDate ?? '',
  paidInstallments: c ? String(c.paidInstallments) : '1',
  insurerName: c?.insurerName ?? '',
  productName: c?.productName ?? '',
});

/** 폼 값 검사(서버도 같은 규칙을 DB 제약으로 강제한다) */
export function parseContract(r: Raw): { ok: true; value: ContractBody } | { ok: false; message: string } {
  const status = r.status as ContractStatus;
  // 상태 고르기의 빈 '선택'을 고르면 서버의 형식 오류만 보이므로 여기서 막는다
  if (!CONTRACT_STATUSES.includes(status)) return { ok: false, message: '계약 상태를 골라 주세요.' };
  const premium = Number(r.monthlyPremium.replace(/[,\s원]/g, ''));
  if (!Number.isInteger(premium) || premium < 0 || premium > 100_000_000)
    return { ok: false, message: '월납보험료를 원 단위 숫자로 넣어 주세요.' };
  const paid = Number(r.paidInstallments || '0');
  if (!Number.isInteger(paid) || paid < 0 || paid > 1200)
    return { ok: false, message: '납입 회차를 숫자로 넣어 주세요.' };
  const done = isCompleted(status);
  if (done && !r.contractDate) return { ok: false, message: '성립한 계약은 계약일을 넣어 주세요.' };
  if (!done && !r.expectedDate) return { ok: false, message: '예정·무산 계약은 예정일을 넣어 주세요.' };
  const orNull = (s: string) => (s.trim() === '' ? null : s.trim());
  return {
    ok: true,
    value: {
      status,
      monthlyPremium: premium,
      expectedDate: orNull(r.expectedDate),
      contractDate: orNull(r.contractDate),
      firstPaidDate: r.contractDate ? orNull(r.firstPaidDate) : null,
      paidInstallments: done ? paid : 0,
      insurerName: orNull(r.insurerName),
      productName: orNull(r.productName),
    },
  };
}

/** 실적 계약 등록·수정 */
export function ContractForm({
  initial,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: ContractBody | null;
  busy: boolean;
  submitLabel: string;
  onSubmit: (v: ContractBody) => void;
  onCancel: () => void;
}) {
  const [r, setR] = useState(() => contractToRaw(initial));
  const [error, setError] = useState<string | null>(null);
  const field = (k: keyof Raw) => ({
    value: r[k],
    onChange: (e: { target: { value: string } }) => setR((p) => ({ ...p, [k]: e.target.value })),
  });
  const done = isCompleted(r.status as ContractStatus);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const p = parseContract(r);
        if (!p.ok) return setError(p.message);
        setError(null);
        onSubmit(p.value);
      }}
    >
      <div className={styles.formGrid}>
        <Select
          label="상태"
          required
          options={CONTRACT_STATUSES.map((s) => ({ value: s, label: CONTRACT_STATUS_LABELS[s] }))}
          value={r.status}
          onValueChange={(v) => setR((p) => ({ ...p, status: v }))}
        />
        <TextField label="월납보험료(원)" required inputMode="numeric" maxLength={12} {...field('monthlyPremium')} />
        <TextField label="상품명" maxLength={200} {...field('productName')} />
        <TextField label="보험사" maxLength={100} {...field('insurerName')} />
        {done ? (
          <>
            <TextField label="계약일" type="date" required {...field('contractDate')} />
            <TextField label="첫 납입일" type="date" {...field('firstPaidDate')} />
            <TextField
              label="낸 회차"
              inputMode="numeric"
              maxLength={4}
              help="13·25회차 유지율 계산에 씁니다."
              {...field('paidInstallments')}
            />
          </>
        ) : (
          <TextField label="예정일" type="date" required {...field('expectedDate')} />
        )}
      </div>
      {error ? (
        <InlineNotice role="alert" tone="danger">
          {error}
        </InlineNotice>
      ) : null}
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

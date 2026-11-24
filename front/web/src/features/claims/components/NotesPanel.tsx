import { useState, type FormEvent } from 'react';
import { parseClaimAmount } from '@bozone/shared';
import { Button, Notice, Textarea, TextField, useToast } from '@bozone/ui';
import { errorOf } from '../../../platform/api/errors';
import { useSetClaimNotesMutation } from '../api';
import type { ClaimDetail } from '../model/types';
import styles from './claims.module.css';

const PAYABLE = ['sent', 'partially_failed'];

/** 메모(상태 무관)·지급액(보낸 뒤, FN-064). 서명이 덮는 내용이 아니라 저장해도 서명은 그대로다 */
export function NotesPanel({ claim }: { claim: ClaimDetail }) {
  const toast = useToast();
  const [setNotes, { isLoading }] = useSetClaimNotesMutation();
  const payable = PAYABLE.includes(claim.status);
  const [memo, setMemo] = useState(claim.memo ?? '');
  const [amount, setAmount] = useState(claim.paidAmountKrw === null ? '' : String(claim.paidAmountKrw ?? ''));
  const [paidAt, setPaidAt] = useState(claim.paidAt ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const krw = amount.trim() ? parseClaimAmount(amount) : null;
    if (payable && amount.trim() && krw === null) return setError('지급액은 0 이상의 원 단위 숫자로 적어 주세요.');
    try {
      await setNotes({
        id: claim.id,
        body: { version: claim.version, memo, ...(payable ? { paidAmountKrw: krw, paidAt: paidAt || null } : {}) },
      }).unwrap();
      toast.show({ tone: 'success', title: '저장했습니다.' });
    } catch (err) {
      setError(errorOf(err).message);
    }
  };

  return (
    <form className={styles.panel} aria-labelledby="notes-h" onSubmit={(e) => void save(e)} noValidate>
      <h2 id="notes-h" className={styles.subtitle}>
        메모·지급
      </h2>
      <Textarea
        label="청구 메모"
        maxLength={4000}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        help="암호화되지 않습니다. 주민번호·병력 같은 민감한 내용은 적지 마세요"
      />
      {payable ? (
        <>
          <TextField
            label="지급액(원)"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField label="지급일" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
        </>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <Button type="submit" variant="secondary" loading={isLoading}>
        메모·지급 저장
      </Button>
    </form>
  );
}

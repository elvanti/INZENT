import { useState } from 'react';
import { Button, InlineNotice, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useSetPerformanceTargetMutation } from '../api';
import { won } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import styles from './sales.module.css';

/** 내 월 목표(성립 월납보험료)와 달성률. 비워서 저장하면 목표를 지운다 */
export function TargetEditor({ month, target, rate }: { month: string; target: number | null; rate: number | null }) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, saving] = useSetPerformanceTargetMutation();

  if (value === null)
    return (
      <div className={styles.toolbar}>
        <span className={page.label}>
          {target === null ? '내 월 목표가 없습니다.' : `내 월 목표 ${won(target)} · 달성률 ${rate}%`}
        </span>
        <Button variant="secondary" onClick={() => setValue(target === null ? '' : String(target))}>
          {target === null ? '목표 정하기' : '목표 바꾸기'}
        </Button>
      </div>
    );

  const submit = async () => {
    const digits = value.replace(/[,\s원]/g, '');
    const premium = digits === '' ? null : Number(digits);
    if (premium !== null && (!Number.isInteger(premium) || premium < 1 || premium > 1_000_000_000))
      return setError('목표를 1원 이상 10억 원 이하 숫자로 넣어 주세요.');
    setError(null);
    try {
      await save({ month, body: { premium } }).unwrap();
      setValue(null);
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  return (
    <form
      noValidate
      className={page.group}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextField
        label="내 월 목표(성립 월납보험료, 원)"
        inputMode="numeric"
        maxLength={14}
        help="비우고 저장하면 목표를 지웁니다."
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {error ? (
        <InlineNotice role="alert" tone="danger">
          {error}
        </InlineNotice>
      ) : null}
      <div className={styles.actions}>
        <Button type="submit" disabled={saving.isLoading}>
          목표 저장
        </Button>
        <Button type="button" variant="secondary" disabled={saving.isLoading} onClick={() => setValue(null)}>
          닫기
        </Button>
      </div>
    </form>
  );
}

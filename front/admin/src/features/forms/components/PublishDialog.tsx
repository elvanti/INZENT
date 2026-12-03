// 게시 확인: 인증 코드를 한 번 더 받는다. 서버가 검증 문제로 거절하면 목록을 보여 준다.
import { Button, Dialog, OtpInput } from '@bozone/ui';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../../../platform/api';
import { IssueList } from './IssueList';
import styles from './edit.module.css';

export function PublishDialog({
  open,
  title,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (code: string) => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const close = () => {
    setCode('');
    setError(null);
    onClose();
  };
  const submit = async (c: string) => {
    if (busy || c.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(c);
      close();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'error', '게시하지 못했습니다.'));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? undefined : close())}
      variant="center"
      title={title}
      description="게시하면 새 청구부터 이 내용을 씁니다. 이미 만든 청구는 이전 버전을 그대로 씁니다."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button loading={busy} disabled={code.length !== 6} onClick={() => void submit(code)}>
            게시
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        {children}
        <p className={styles.hint}>인증 앱의 6자리를 넣어 주세요.</p>
        <OtpInput
          value={code}
          onChange={setCode}
          onComplete={(v) => void submit(v)}
          invalid={error?.code === 'invalid_code'}
        />
        {error ? (
          <>
            <p className={styles.error}>{error.message}</p>
            <IssueList issues={error.issues} />
          </>
        ) : null}
      </div>
    </Dialog>
  );
}

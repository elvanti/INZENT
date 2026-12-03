// 원본 양식 PDF 올리기: 파일·제목·보험사. 같은 파일(내용 해시)이 이미 있으면 서버가 거절한다.
import { Button, Dialog, Select, TextField } from '@bozone/ui';
import { useState } from 'react';
import { uploadDocument } from '../api';
import type { Insurer } from '../model/types';
import styles from './edit.module.css';

const MAX_BYTES = 20 * 1024 * 1024;

export function UploadDialog({
  open,
  insurers,
  onClose,
  onDone,
}: {
  open: boolean;
  insurers: readonly Insurer[];
  onClose: () => void;
  onDone: (sha256: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [insurerId, setInsurerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setFile(null);
    setTitle('');
    setInsurerId('');
    setError(null);
    onClose();
  };
  const pick = (f: File | undefined) => {
    setError(null);
    if (!f) return setFile(null);
    if (f.size > MAX_BYTES) return setError('20MB 이하 PDF 만 올릴 수 있습니다.');
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.pdf$/i, ''));
  };
  const submit = async () => {
    if (!file || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await uploadDocument(file, title.trim(), insurerId ? Number(insurerId) : null);
      close();
      onDone(r.sha256);
    } catch (e) {
      setError(e instanceof Error ? e.message : '올리지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? undefined : close())}
      variant="center"
      title="원본 양식 올리기"
      description="보험사가 공개한 빈 양식 PDF 를 올립니다. 개인정보가 적힌 파일은 올리지 마세요."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button loading={busy} disabled={!file || !title.trim()} onClick={() => void submit()}>
            올리기
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <label className={styles.file}>
          <span>PDF 파일</span>
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <TextField label="제목" required value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select
          label="보험사"
          value={insurerId}
          onValueChange={setInsurerId}
          placeholder="공통 서식"
          options={insurers.map((i) => ({ value: String(i.id), label: i.name }))}
        />
        {error ? <p className={styles.error}>{error}</p> : null}
      </div>
    </Dialog>
  );
}

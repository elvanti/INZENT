import { useState, type FormEvent } from 'react';
import { parseClaimAmount } from '@yuzu/shared';
import { Button, Notice, Panel, Textarea, TextField, useToast } from '@yuzu/ui';
import { errorOf } from '../../../platform/api/errors';
import { useSetClaimNotesMutation } from '../api';
import type { ClaimDetail } from '../model/types';

const PAYABLE = ['sent', 'partially_failed'];

const notesOf = (c: ClaimDetail) => ({
  memo: c.memo ?? '',
  amount: c.paidAmountKrw == null ? '' : String(c.paidAmountKrw),
  paidAt: c.paidAt ?? '',
});
type Notes = ReturnType<typeof notesOf>;
const same = (a: Notes, b: Notes) => a.memo === b.memo && a.amount === b.amount && a.paidAt === b.paidAt;

/** 메모(상태 무관)·지급액(보낸 뒤, FN-064). 서명이 덮는 내용이 아니라 저장해도 서명은 그대로다 */
/** plain: 접었다 펴는 카드(청구 상세의 메모) 안에 넣을 때 제목·테두리 없이 */
export function NotesPanel({ claim, plain = false }: { claim: ClaimDetail; plain?: boolean }) {
  const toast = useToast();
  const [setNotes, { isLoading }] = useSetClaimNotesMutation();
  const payable = PAYABLE.includes(claim.status);
  // 편집의 기준(서버 값과 그 version). 다른 사람이 바꾼 값을 모르고 덮지 않게 바뀐 칸만, 기준 version으로 보낸다
  const [base, setBase] = useState({ version: claim.version, notes: notesOf(claim) });
  const [form, setForm] = useState(base.notes);
  const [error, setError] = useState<string | null>(null);
  const server = notesOf(claim);
  const dirty = !same(form, base.notes);
  // 지금 상태에서 보낼 수 있는 변경(지급 칸이 숨겨진 상태면 메모만)
  const sendable =
    form.memo !== base.notes.memo ||
    (payable && (form.amount !== base.notes.amount || form.paidAt !== base.notes.paidAt));
  const changedElsewhere = claim.version > base.version && !same(server, base.notes);
  // 편집 중이 아니면 최신 값으로, 다른 칸(대상 등) 때문에 version만 올랐으면 기준 version만 따라간다
  if (claim.version > base.version && (!dirty || !changedElsewhere)) {
    setBase({ version: claim.version, notes: server });
    if (!dirty) setForm(server);
  }
  const { memo, amount, paidAt } = form;
  const set = (patch: Partial<Notes>) => setForm((f) => ({ ...f, ...patch }));
  const reload = () => {
    setBase({ version: claim.version, notes: server });
    setForm(server);
    setError(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const krw = amount.trim() ? parseClaimAmount(amount) : null;
    if (payable && amount.trim() && (krw === null || !Number.isSafeInteger(krw)))
      return setError('지급액은 0 이상의 원 단위 숫자로 적어 주세요.');
    const body = {
      version: base.version,
      ...(memo !== base.notes.memo ? { memo } : {}),
      ...(payable && amount !== base.notes.amount ? { paidAmountKrw: krw } : {}),
      ...(payable && paidAt !== base.notes.paidAt ? { paidAt: paidAt || null } : {}),
    };
    try {
      const saved = await setNotes({ id: claim.id, body }).unwrap();
      const notes = notesOf(saved);
      setBase({ version: saved.version, notes });
      // 지급 칸이 숨겨져 보내지 않은 입력은 남긴다
      setForm((f) => (payable ? notes : { ...notes, amount: f.amount, paidAt: f.paidAt }));
      toast.show({ tone: 'success', title: '저장했습니다.' });
    } catch (err) {
      setError(errorOf(err).message);
    }
  };

  return (
    <Panel
      as="form"
      title={plain ? undefined : '메모·지급'}
      aria-label={plain ? '메모·지급' : undefined}
      plain={plain}
      onSubmit={(e) => void save(e)}
      noValidate
    >
      {/* 저장 중 바꾼 입력은 응답이 덮으므로 잠근다 */}
      <Panel as="div" inert={isLoading} data-testid="notes-inputs">
        <Textarea
          label="청구 메모"
          maxLength={4000}
          value={memo}
          onChange={(e) => set({ memo: e.target.value })}
          help="암호화되지 않습니다. 주민번호·병력 같은 민감한 내용은 적지 마세요"
        />
        {payable ? (
          <>
            <TextField
              label="지급액(원)"
              inputMode="numeric"
              value={amount}
              onChange={(e) => set({ amount: e.target.value })}
            />
            <TextField label="지급일" type="date" value={paidAt} onChange={(e) => set({ paidAt: e.target.value })} />
          </>
        ) : null}
      </Panel>
      {changedElsewhere && dirty ? (
        <Notice role="alert" tone="warning">
          다른 곳에서 메모·지급 내용이 바뀌었습니다. 최신 값을 불러온 뒤 다시 적어 주세요(입력한 내용은 사라집니다).{' '}
          <Button variant="secondary" onClick={reload}>
            최신 값 불러오기
          </Button>
        </Notice>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <Button type="submit" variant="secondary" loading={isLoading} disabled={!sendable || (changedElsewhere && dirty)}>
        메모·지급 저장
      </Button>
    </Panel>
  );
}

import { useMemo, useState, type ReactNode } from 'react';
import { Button, CheckIcon, Checkbox, Dialog, Notice, SearchIcon, TextField } from '@yuzu/ui';
import { generatedApi } from '../../../platform/api/generated';
import { operationError } from '../../../platform/api/operationError';
import { useListInsurersQuery, useSetClaimTargetsMutation } from '../api';
import type { ClaimDetail, Insurer } from '../model/types';
import { TaskCard } from './TaskCard';
import styles from './ClaimDetail.module.css';

const MAX = 3;

/**
 * 청구할 보험사 고르기(최대 3곳, 시안 08 청구 상세-03 파란 카드). 피보험 고객 가입내역에 있는 이 보험 종류 보험사를 카드로 먼저 보이고,
 * 없는 곳은 [다른 보험사 찾기]로 고른다. DB가 작성 중에서만 바꾸게 한다(서명 대기·완료는 작성 중으로 되돌린 뒤).
 * claims 는 customers 를 import 하지 않아 가입내역은 생성 훅으로 읽는다.
 */
export function InsurerPicker({ claim, onSaved }: { claim: ClaimDetail; onSaved: () => void }) {
  const [setTargets] = useSetClaimTargetsMutation();
  const insurers = useListInsurersQuery({ line: claim.line });
  const policies = generatedApi.useListPoliciesQuery(
    { id: claim.insuredCustomerId ?? '' },
    { skip: !claim.insuredCustomerId },
  );
  const saved = claim.targets.map((t) => t.insurerId);
  const [picked, setPicked] = useState<number[]>(saved);
  // 찾기 창에서 고른 곳은 고르기를 풀어도 카드로 남긴다(다시 누를 수 있게)
  const [found, setFound] = useState<number[]>([]);
  const [finding, setFinding] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);

  const all = useMemo(() => insurers.currentData?.items ?? [], [insurers.currentData]);
  const byId = useMemo(() => new Map(all.map((i) => [i.id, i])), [all]);
  // 가입내역(유지 중 먼저) → 이미 고른 곳 → 찾기로 고른 곳. 이 보험 종류 목록에 있는 보험사만
  const owned = useMemo(() => {
    const items = [...(policies.currentData?.items ?? [])].sort(
      (a, b) => Number(b.keepStatus === 'in_force') - Number(a.keepStatus === 'in_force'),
    );
    return items.flatMap((p) => (p.insurerId != null && byId.has(p.insurerId) ? [p.insurerId] : []));
  }, [policies.currentData, byId]);
  const cards = [...new Set([...owned, ...saved, ...found])].flatMap((id) => byId.get(id) ?? []);
  const full = picked.length >= MAX;
  const toggle = (id: number, on: boolean) =>
    setPicked((p) => (on ? (p.includes(id) ? p : [...p, id]) : p.filter((x) => x !== id)));
  const names = picked.map(
    (id) => byId.get(id)?.name ?? claim.targets.find((t) => t.insurerId === id)?.insurerName ?? '',
  );
  const unchanged = picked.length === saved.length && picked.every((id, i) => id === saved[i]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await setTargets({ id: claim.id, body: { targets: picked.map((insurerId) => ({ insurerId })) } }).unwrap();
      onSaved();
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = q.trim() ? all.filter((i) => i.name.includes(q.trim()) || i.shortName?.includes(q.trim())) : all;

  return (
    <>
      <TaskCard
        title="청구할 보험사를 골라 주세요"
        text={`${owned.length ? '가입내역에 있는 보험사예요' : '다른 보험사 찾기로 골라 주세요'} · 최대 ${MAX}곳`}
        actions={
          <Button className={styles.taskSub} icon={<SearchIcon />} onClick={() => setFinding(true)}>
            다른 보험사 찾기
          </Button>
        }
        side={
          <>
            {insurers.isLoading ? <p role="status">불러오는 중…</p> : null}
            {cards.length ? (
              <ul className={styles.insurers} aria-label="청구할 보험사">
                {cards.map((i) => (
                  <li key={i.id}>
                    <InsurerCard
                      insurer={i}
                      on={picked.includes(i.id)}
                      disabled={!picked.includes(i.id) && full}
                      onToggle={(on) => toggle(i.id, on)}
                    />
                  </li>
                ))}
              </ul>
            ) : insurers.currentData ? (
              <p className={styles.insurersEmpty}>
                {all.length ? '가입내역에 이 보험 종류의 보험사가 없어요.' : '이 보험 종류에 등록된 보험사가 없어요.'}
              </p>
            ) : null}
            <Button
              className={styles.taskMain}
              loading={busy}
              disabled={picked.length === 0 || unchanged}
              onClick={() => void save()}
            >
              {picked.length ? `${names.join('·')} ${picked.length}곳 저장` : '보험사를 골라 주세요'}
            </Button>
            {error ? (
              <Notice role="alert" tone="danger">
                {error}
              </Notice>
            ) : null}
          </>
        }
      />
      <Dialog
        open={finding}
        onOpenChange={setFinding}
        variant="center"
        title="다른 보험사 찾기"
        description={`최대 ${MAX}곳까지 고를 수 있어요.`}
        footer={<Button onClick={() => setFinding(false)}>다 골랐어요</Button>}
      >
        <TextField label="보험사 이름" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        {insurers.isLoading ? <p role="status">불러오는 중…</p> : null}
        <div className={styles.findList}>
          {shown.map((i) => (
            <Checkbox
              key={i.id}
              label={i.name}
              help={i.faxAvailable ? undefined : '접수 팩스 미확인'}
              checked={picked.includes(i.id)}
              disabled={!picked.includes(i.id) && full}
              onCheckedChange={(on) => {
                toggle(i.id, on);
                if (on) setFound((f) => (f.includes(i.id) ? f : [...f, i.id]));
              }}
            />
          ))}
        </div>
        {insurers.currentData && shown.length === 0 ? <p>찾는 보험사가 없어요.</p> : null}
      </Dialog>
    </>
  );
}

/** 보험사 카드(308×92): 로고 자리 48 · 이름 18 · 접수 방법 · 고르기 칸 28 */
function InsurerCard({
  insurer,
  on,
  disabled,
  onToggle,
}: {
  insurer: Insurer;
  on: boolean;
  disabled: boolean;
  onToggle: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={disabled}
      className={styles.insurer}
      onClick={() => onToggle(!on)}
    >
      <span className={styles.insurerLogo} aria-hidden="true">
        {(insurer.shortName || insurer.name).slice(0, 2)}
      </span>
      <span className={styles.insurerText}>
        <span className={styles.insurerName}>{insurer.name}</span>
        <span className={styles.insurerHow}>{insurer.faxAvailable ? '팩스로 접수해요' : '접수 팩스 미확인'}</span>
      </span>
      <span className={styles.insurerBox} aria-hidden="true">
        {on ? <CheckIcon /> : null}
      </span>
    </button>
  );
}

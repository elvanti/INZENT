import { useState } from 'react';
import { CLAIM_LINE_LABELS, type InsuranceLine } from '@inzent/shared';
import { Badge, Button, InlineNotice, PencilIcon, Panel, RadioGroup, Select, TextField, TrashIcon } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useListInsurersQuery } from '../../claims';
import {
  useDeletePlannerInsurerCodeMutation,
  usePutPlannerInsurerCodeMutation,
  type GetPlannerProfileApiResponse,
} from '../api';
import styles from './profile.module.css';

type Code = GetPlannerProfileApiResponse['insurerCodes'][number];
const LINES = [
  { value: 'life', label: '생명보험' },
  { value: 'non_life', label: '손해보험' },
] as const;

/** 보험사별 전속 코드(사번). 사번만 둔다(보험사 시스템 비밀번호는 저장하지 않음, 2026-12-15 사용자 결정). 명함에는 싣지 않는다 */
export function InsurerCodes({ codes }: { codes: Code[] }) {
  const [line, setLine] = useState<'life' | 'non_life'>('life');
  const [insurerId, setInsurerId] = useState('');
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [editCode, setEditCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const insurers = useListInsurersQuery({ line });
  const [put, putting] = usePutPlannerInsurerCodeMutation();
  const [drop] = useDeletePlannerInsurerCodeMutation();
  const taken = new Set(codes.map((c) => c.insurerId));

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (x) {
      setError(errorOf(x).message);
      return false;
    }
  };

  return (
    <Panel title="보험사별 사번">
      <div className={page.stack}>
        <p className={page.note}>
          보험사 시스템에 들어갈 때 쓰는 사번을 적어 둡니다. 비밀번호는 저장하지 않으며 명함에도 나오지 않습니다.
        </p>
        {codes.length ? (
          <ul className={styles.codes} aria-label="보험사별 사번 목록">
            {codes.map((c) => (
              <li key={c.insurerId} className={styles.codeCard} aria-label={`${c.insurerName} 사번`}>
                <span className={styles.codeHead}>
                  {c.lines.map((l) => (
                    <Badge key={l} tone="info">
                      {CLAIM_LINE_LABELS[l as InsuranceLine] ?? l}
                    </Badge>
                  ))}
                  <span className={styles.insurerName}>{c.insurerName}</span>
                </span>
                {editing === c.insurerId ? (
                  <span className={styles.addRow}>
                    <TextField
                      label={`${c.insurerName} 새 사번`}
                      maxLength={40}
                      value={editCode}
                      onChange={(e) => setEditCode(e.target.value)}
                    />
                    <Button variant="secondary" onClick={() => setEditing(null)}>
                      취소
                    </Button>
                    <Button
                      loading={putting.isLoading}
                      disabled={!editCode.trim()}
                      onClick={() =>
                        void run(() => put({ insurerId: c.insurerId, body: { code: editCode } }).unwrap()).then(
                          (ok) => ok && setEditing(null),
                        )
                      }
                    >
                      저장
                    </Button>
                  </span>
                ) : (
                  <strong className={styles.code}>{c.code}</strong>
                )}
                <span className={styles.codeTools}>
                  <Button
                    variant="ghost"
                    icon={<PencilIcon />}
                    aria-label={`${c.insurerName} 사번 고치기`}
                    title="고치기"
                    onClick={() => {
                      setEditing(c.insurerId);
                      setEditCode(c.code);
                    }}
                  />
                  <Button
                    variant="ghost"
                    icon={<TrashIcon />}
                    aria-label={`${c.insurerName} 사번 지우기`}
                    title="지우기"
                    onClick={() => void run(() => drop({ insurerId: c.insurerId }).unwrap())}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={page.muted}>등록한 사번이 없습니다.</p>
        )}
        <div className={page.stack}>
          <RadioGroup
            legend="업권"
            value={line}
            onValueChange={(v) => {
              setLine(v as 'life' | 'non_life');
              setInsurerId('');
            }}
            options={LINES}
          />
          <div className={styles.addRow}>
            <Select
              label="보험사"
              options={(insurers.data?.items ?? []).map((i) => ({
                value: String(i.id),
                label: i.name,
                disabled: taken.has(i.id),
              }))}
              value={insurerId}
              onValueChange={setInsurerId}
            />
            <TextField label="사번" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />
            <Button
              variant="secondary"
              loading={putting.isLoading && editing === null}
              disabled={!insurerId || !code.trim()}
              onClick={() =>
                void run(() => put({ insurerId: Number(insurerId), body: { code } }).unwrap()).then((ok) => {
                  if (ok) {
                    setInsurerId('');
                    setCode('');
                  }
                })
              }
            >
              추가
            </Button>
          </div>
        </div>
        {error ? (
          <InlineNotice role="alert" tone="danger">
            {error}
          </InlineNotice>
        ) : null}
      </div>
    </Panel>
  );
}

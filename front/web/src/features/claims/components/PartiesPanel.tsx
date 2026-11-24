import { useState, type FormEvent } from 'react';
import { Button, Notice, Select, TextField, useToast } from '@bozone/ui';
import { errorOf } from '../../../platform/api/errors';
import { useAppDispatch } from '../../../state/store';
import { claimsApi, useListClaimPartiesQuery, useSetClaimPartiesMutation } from '../api';
import {
  editText,
  emptyParty,
  mergePrefill,
  PARTY_TEXT_FIELDS,
  toInput,
  type Party,
  type PartyNotice,
} from '../model/parties';
import styles from './claims.module.css';

const FIELD_LABELS: Record<(typeof PARTY_TEXT_FIELDS)[number], string> = {
  name: '이름',
  phone: '전화번호',
  relationCode: '피보험자와의 관계',
  jobText: '직업',
  workplace: '직장',
  address: '주소',
};

/** 청구 당사자(FN-043): 고객 관계에서 자동 채움, 동일 선택, 직접 입력. 주민번호는 다루지 않는다 */
export function PartiesPanel({ claimId }: { claimId: string }) {
  const parties = useListClaimPartiesQuery({ id: claimId });
  const [editing, setEditing] = useState(false);
  const d = parties.data;
  if (!d) return parties.isError ? <Notice tone="danger">{errorOf(parties.error).message}</Notice> : null;
  const labels = new Map(d.roles.map((r) => [r.role, r.label]));
  const missing = d.roles.filter((r) => r.required && !d.items.some((p) => p.role === r.role));
  return (
    <section className={styles.panel} aria-labelledby="parties-h">
      <h2 id="parties-h" className={styles.subtitle}>
        청구 당사자
      </h2>
      {editing ? (
        <PartiesForm claimId={claimId} initial={d} onDone={() => setEditing(false)} />
      ) : (
        <>
          <dl className={styles.dl}>
            {d.items.map((p) => (
              <div key={p.role}>
                <dt>{labels.get(p.role) ?? p.role}</dt>
                <dd>
                  {p.sameAsRole
                    ? `${labels.get(p.sameAsRole) ?? p.sameAsRole}와(과) 동일`
                    : [p.name, p.relationCode, p.phone].filter(Boolean).join(' · ')}
                </dd>
              </div>
            ))}
          </dl>
          {d.editable && missing.length ? (
            <Notice tone="warning">아직 적지 않은 필수 당사자: {missing.map((r) => r.label).join(', ')}</Notice>
          ) : null}
          {d.editable ? (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              당사자 입력·수정
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

function PartiesForm({
  claimId,
  initial,
  onDone,
}: {
  claimId: string;
  initial: {
    roles: { role: Party['role']; label: string; required: boolean; sameAs: Party['role'][] }[];
    items: Party[];
    revision: string;
  };
  onDone: () => void;
}) {
  const toast = useToast();
  const dispatch = useAppDispatch();
  const [setParties, { isLoading }] = useSetClaimPartiesMutation();
  // 편집을 시작한 시점의 값·revision으로 저장한다(그 사이 남이 바꾸면 서버가 409)
  const [base] = useState(initial);
  const [items, setItems] = useState<Party[]>(() =>
    base.roles.map((r) => base.items.find((p) => p.role === r.role) ?? emptyParty(r.role)),
  );
  const [notices, setNotices] = useState<PartyNotice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const busy = isLoading || filling;
  const update = (role: Party['role'], fn: (p: Party) => Party) =>
    setItems((xs) => xs.map((x) => (x.role === role ? fn(x) : x)));

  const prefill = async () => {
    setError(null);
    setFilling(true);
    try {
      const r = await dispatch(
        claimsApi.endpoints.prefillClaimParties.initiate({ id: claimId }, { subscribe: false, forceRefetch: true }),
      ).unwrap();
      const m = mergePrefill(items, r.items);
      setItems(m.items);
      setNotices(r.notices);
      toast.show({
        tone: 'info',
        title: m.filled ? `${m.filled}개 역할을 채웠습니다. 확인 후 저장해 주세요.` : '채울 빈 역할이 없습니다.',
      });
    } catch (e) {
      setError(errorOf(e).message);
    } finally {
      setFilling(false);
    }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await setParties({ id: claimId, body: { revision: base.revision, items: toInput(items) } }).unwrap();
      toast.show({ tone: 'success', title: '당사자를 저장했습니다.' });
      onDone();
    } catch (err) {
      setError(errorOf(err).message);
    }
  };

  return (
    <form className={styles.stack} onSubmit={(e) => void save(e)} noValidate>
      <Notice tone="info">
        내용이 바뀌면 이미 받은 서명은 무효가 되고 보낸 서명 링크는 취소됩니다. 주민등록번호는 여기에 적지 않습니다.
      </Notice>
      <Button variant="secondary" loading={filling} disabled={busy} onClick={() => void prefill()}>
        고객 정보로 빈 칸 채우기
      </Button>
      <div className={styles.stack} inert={busy} data-testid="party-inputs">
        {base.roles.map((r) => {
          const p = items.find((x) => x.role === r.role)!;
          const note = notices.find((n) => n.role === r.role);
          return (
            <fieldset key={r.role} className={styles.panel}>
              <legend>
                {r.label}
                {r.required ? ' (필수)' : ''}
              </legend>
              {note ? <Notice tone="warning">{note.message}</Notice> : null}
              {r.sameAs.length ? (
                <Select
                  label={`${r.label} 입력 방법`}
                  options={[
                    { value: 'own', label: '직접 입력' },
                    ...r.sameAs.map((s) => ({
                      value: s,
                      label: `${base.roles.find((x) => x.role === s)?.label ?? s}와(과) 동일`,
                    })),
                  ]}
                  value={p.sameAsRole ?? 'own'}
                  onValueChange={(v) =>
                    update(r.role, () => ({
                      ...emptyParty(r.role),
                      sameAsRole: v === 'own' || !v ? null : (v as Party['role']),
                    }))
                  }
                />
              ) : null}
              {p.sameAsRole
                ? null
                : PARTY_TEXT_FIELDS.map((k) => (
                    <TextField
                      key={k}
                      label={`${r.label} ${FIELD_LABELS[k]}`}
                      inputMode={k === 'phone' ? 'numeric' : undefined}
                      maxLength={k === 'address' ? 300 : k === 'relationCode' ? 20 : 100}
                      value={p[k] ?? ''}
                      onChange={(e) => update(r.role, (x) => editText(x, k, e.target.value))}
                    />
                  ))}
            </fieldset>
          );
        })}
      </div>
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <div className={styles.panelHead}>
        <Button variant="secondary" disabled={busy} onClick={onDone}>
          취소
        </Button>
        <Button type="submit" loading={isLoading} disabled={busy}>
          당사자 저장
        </Button>
      </div>
    </form>
  );
}

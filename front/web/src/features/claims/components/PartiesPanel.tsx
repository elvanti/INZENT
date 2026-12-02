import { useMemo, useState, type FormEvent } from 'react';
import { Button, Notice, Select, TextField, useToast } from '@bozone/ui';
import { errorOf } from '../../../platform/api/errors';
import { useAppDispatch } from '../../../state/store';
import { claimsApi, useListClaimPartiesQuery, useSetClaimPartiesMutation } from '../api';
import {
  editText,
  emptyParty,
  mergePrefill,
  PARTY_FIELD_MAX,
  PARTY_TEXT_FIELDS,
  toInput,
  validateParties,
  type Party,
  type PartyNotice,
  type PartyRoleInfo,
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

const fieldLabel = (r: PartyRoleInfo, k: (typeof PARTY_TEXT_FIELDS)[number]) =>
  r.role === 'insured' && k === 'relationCode' ? '피보험자 관계' : `${r.label} ${FIELD_LABELS[k]}`;

/** 청구 당사자(FN-043): 고객 관계에서 자동 채움, 동일 선택, 직접 입력. 주민번호는 다루지 않는다 */
export function PartiesPanel({ claimId, claimStatus }: { claimId: string; claimStatus?: string }) {
  const parties = useListClaimPartiesQuery({ id: claimId });
  const [editing, setEditing] = useState(false);
  const [locked, setLocked] = useState(false);
  const d = parties.data;
  const canEdit = Boolean(d?.editable) && (!claimStatus || claimStatus === 'draft');
  if (editing && !canEdit && !locked) setEditing(false);
  const labels = useMemo(() => new Map((d?.roles ?? []).map((r) => [r.role, r.label])), [d?.roles]);
  const missing = d ? d.roles.filter((r) => r.required && !d.items.some((p) => p.role === r.role)) : [];
  const refresh = () => parties.refetch().unwrap();

  return (
    <section className={styles.panel} aria-labelledby="parties-h">
      <h2 id="parties-h" className={styles.subtitle}>
        청구 당사자
      </h2>
      {!d ? (
        parties.isError ? (
          <Notice role="alert" tone="danger">
            {errorOf(parties.error).message}
          </Notice>
        ) : (
          <p role="status" className={styles.muted}>
            불러오는 중…
          </p>
        )
      ) : editing && (canEdit || locked) ? (
        <PartiesForm
          claimId={claimId}
          initial={d}
          locked={locked}
          onLock={() => setLocked(true)}
          onRefresh={refresh}
          onDone={(refreshAfter) => {
            setEditing(false);
            // 잠김(다른 세션 편집 중)은 새로 받은 상태로 풀린 것을 확인한 뒤에만 지운다(받기 실패면 잠김 유지)
            if (refreshAfter)
              void refresh().then(
                () => setLocked(false),
                () => {},
              );
            else setLocked(false);
          }}
        />
      ) : (
        <>
          {d.items.length ? (
            <dl className={styles.dl}>
              {d.items.map((p) => (
                <div key={p.role}>
                  <dt>{labels.get(p.role) ?? p.role}</dt>
                  <dd>
                    {p.sameAsRole
                      ? `${labels.get(p.sameAsRole) ?? p.sameAsRole}와(과) 동일`
                      : [p.name, p.relationCode, p.phone, p.jobText, p.workplace, p.address]
                          .filter(Boolean)
                          .join(' · ')}
                  </dd>
                </div>
              ))}
            </dl>
          ) : !canEdit ? (
            <p className={styles.muted}>등록된 당사자가 없습니다.</p>
          ) : null}
          {canEdit && missing.length ? (
            <Notice tone="warning">아직 적지 않은 필수 당사자: {missing.map((r) => r.label).join(', ')}</Notice>
          ) : null}
          {canEdit ? (
            <Button
              variant="secondary"
              // 저장 직후 새 revision 을 받기 전에는 열지 않는다(옛 revision 으로 열면 다음 저장이 충돌한다)
              disabled={parties.isFetching}
              onClick={() => {
                // 잠김 뒤 새로 받기가 실패했으면 여기서 다시 받아 본다 — 받으면 풀고 연다(실패면 잠김 유지)
                if (!locked) return setEditing(true);
                void refresh().then(
                  () => {
                    setLocked(false);
                    setEditing(true);
                  },
                  () => {},
                );
              }}
            >
              당사자 입력·수정
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

type PartiesSnapshot = {
  roles: PartyRoleInfo[];
  items: Party[];
  revision: string;
};

function PartiesForm({
  claimId,
  initial,
  locked,
  onLock,
  onRefresh,
  onDone,
}: {
  claimId: string;
  initial: PartiesSnapshot;
  locked: boolean;
  onLock: () => void;
  onRefresh: () => Promise<PartiesSnapshot>;
  onDone: (refreshAfter?: boolean) => void;
}) {
  const toast = useToast();
  const dispatch = useAppDispatch();
  const [setParties, { isLoading }] = useSetClaimPartiesMutation();
  // 편집을 시작한 시점의 값·revision으로 저장한다(그 사이 남이 바꾸면 서버가 409)
  const [base, setBase] = useState(initial);
  const [items, setItems] = useState<Party[]>(() =>
    base.roles.map((r) => base.items.find((p) => p.role === r.role) ?? emptyParty(r.role)),
  );
  const [notices, setNotices] = useState<PartyNotice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [filling, setFilling] = useState(false);
  const busy = isLoading || filling;
  const update = (role: Party['role'], fn: (p: Party) => Party) => {
    setItems((xs) => xs.map((x) => (x.role === role ? fn(x) : x)));
    setNotices((ns) => (ns.some((n) => n.role === role) ? ns.filter((n) => n.role !== role) : ns));
  };
  const reload = async () => {
    setFilling(true);
    try {
      const fresh = await onRefresh();
      setBase(fresh);
      setItems(fresh.roles.map((r) => fresh.items.find((p) => p.role === r.role) ?? emptyParty(r.role)));
      setNotices([]);
      setConflict(false);
      setError(null);
    } catch (err) {
      setError(errorOf(err).message);
    } finally {
      setFilling(false);
    }
  };
  const closeLocked = async () => {
    setFilling(true);
    try {
      await onRefresh();
    } catch {
      /* 닫기 시 조회 실패해도 편집 모드는 닫아 보기 화면에서 최신 상태를 다시 확인할 수 있게 한다 */
    } finally {
      setFilling(false);
      onDone(false);
    }
  };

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
    setConflict(false);
    const clientError = validateParties(items, base.roles);
    if (clientError) {
      setError(clientError);
      return;
    }
    try {
      await setParties({ id: claimId, body: { revision: base.revision, items: toInput(items) } }).unwrap();
      toast.show({ tone: 'success', title: '당사자를 저장했습니다.' });
      onDone(true);
    } catch (err) {
      const info = errorOf(err);
      setError(info.message);
      if (info.status === 409) {
        if (info.code === 'claim_locked') onLock();
        else setConflict(true);
      }
    }
  };

  return (
    <form className={styles.stack} onSubmit={(e) => void save(e)} noValidate>
      <Notice tone="info">
        내용이 바뀌면 이미 받은 서명은 무효가 되고 보낸 서명 링크는 취소됩니다. 주민등록번호는 여기에 적지 않습니다.
      </Notice>
      <Button variant="secondary" loading={filling} disabled={busy || locked} onClick={() => void prefill()}>
        고객 정보로 빈 칸 채우기
      </Button>
      <div className={styles.stack} inert={busy} data-testid="party-inputs">
        {base.roles.map((r) => {
          const p = items.find((x) => x.role === r.role)!;
          const note = notices.find((n) => n.role === r.role);
          const fields = PARTY_TEXT_FIELDS.filter((k) => !(r.role === 'vet' && k === 'relationCode'));
          const sameAsOptions = r.sameAs
            .filter((s) => p.sameAsRole === s || !items.find((x) => x.role === s)?.sameAsRole)
            .map((s) => ({
              value: s,
              label: `${base.roles.find((x) => x.role === s)?.label ?? s}와(과) 동일`,
            }));
          return (
            <fieldset key={r.role} className={styles.partyFieldset}>
              <legend className={styles.partyLegend}>
                {r.label}
                {r.required ? ' (필수)' : ''}
              </legend>
              {note ? <Notice tone="warning">{note.message}</Notice> : null}
              {r.sameAs.length ? (
                <Select
                  label={`${r.label} 입력 방법`}
                  placeholder="직접 입력"
                  options={sameAsOptions}
                  value={p.sameAsRole ?? ''}
                  onValueChange={(v) =>
                    update(r.role, () => ({
                      ...emptyParty(r.role),
                      sameAsRole: !v ? null : (v as Party['role']),
                    }))
                  }
                />
              ) : null}
              {p.sameAsRole
                ? null
                : fields.map((k) => (
                    <TextField
                      key={k}
                      label={fieldLabel(r, k)}
                      inputMode={k === 'phone' ? 'numeric' : undefined}
                      maxLength={PARTY_FIELD_MAX[k]}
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
          {locked ? (
            <div className={styles.noticeAction}>
              <Button variant="secondary" disabled={busy} onClick={() => void closeLocked()}>
                닫기
              </Button>
            </div>
          ) : conflict ? (
            <div className={styles.noticeAction}>
              <Button variant="secondary" disabled={busy} onClick={() => void reload()}>
                최신 값 불러오기
              </Button>
            </div>
          ) : null}
        </Notice>
      ) : null}
      <div className={styles.partyActions}>
        <Button variant="secondary" disabled={busy} onClick={() => onDone(true)}>
          취소
        </Button>
        <Button type="submit" loading={isLoading} disabled={busy || locked}>
          당사자 저장
        </Button>
      </div>
    </form>
  );
}

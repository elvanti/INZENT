import { useState, type FormEvent, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_LINE_LABELS,
  CLAIM_STATUS_LABELS,
  SELECTABLE_LINES,
  CONSENT_TYPE_LABELS,
  type InsuranceLine,
} from '@bozone/shared';
import { Badge, Button, Checkbox, Dialog, Notice, RadioGroup, Select, TextField } from '@bozone/ui';
import type { ConsentType } from '@bozone/shared';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { openEncryptedFile, useListClaimsPageQuery, useListInsurersQuery } from '../../claims';
import { useStepUp } from '../../security';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import {
  useAddRelationMutation,
  useCreatePolicyMutation,
  useCustomerConsentsQuery,
  useDeletePolicyMutation,
  useListConsentDocumentsQuery,
  useListCustomersQuery,
  useListPoliciesQuery,
  useListRelationsQuery,
  useRemoveRelationMutation,
  useSetPolicyCertificateMutation,
} from '../api';
import { downloadFile } from '../browser';
import { attachCertificate, recordPaperConsent } from '../flows';
import { RELATION_CODES } from '../model/records';
import type { RelationCode } from '../model/types';
import styles from './customers.module.css';

const LINES = SELECTABLE_LINES;
const won = (n: number | null) => (n === null ? null : `${n.toLocaleString('ko-KR')}원`);

function useRun() {
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(operationError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const errorNode = error ? (
    <Notice role="alert" tone="danger">
      {error}
    </Notice>
  ) : null;
  return { run, busy, errorNode };
}

/** 보험 계약(F05 수동 등록) */
type ContractStatus = 'existing' | 'planned';
/** 보험계약 구분(2026-11-26): 기존 보험과 계약 예정 보험을 나눠 증권 1건당 카드 1장으로 보인다 */
const CONTRACT_GROUPS: readonly [ContractStatus, string][] = [
  ['existing', '기존 보험'],
  ['planned', '계약 예정인 보험'],
];

export function PoliciesPanel({ customerId, ownerUserId }: { customerId: string; ownerUserId: string }) {
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  // 파일은 담당 설계사의 기기 키로만 풀린다
  const isOwner = useAppSelector((st) => selectSession(st).me?.user.id) === ownerUserId;
  // 조직 owner·admin은 남의 고객 기록을 쓸 수 없다(서버 403). 배정 여부는 서버가 판단한다
  const isAssistant = useAppSelector((st) => selectActiveMembership(st)?.role === 'assistant');
  const canWrite = isOwner || isAssistant;
  const [detach, setDetach] = useState<{ id: string; version: number; productName: string } | null>(null);
  const [setCertificate] = useSetPolicyCertificateMutation();
  const list = useListPoliciesQuery({ id: customerId });
  const [createPolicy] = useCreatePolicyMutation();
  const [deletePolicy] = useDeletePolicyMutation();
  const [adding, setAdding] = useState(false);
  const [line, setLine] = useState<InsuranceLine | ''>('');
  const insurers = useListInsurersQuery({ line: line as InsuranceLine }, { skip: !line });
  const [f, setF] = useState({
    productName: '',
    insurerId: '',
    policyNumber: '',
    premium: '',
    contractDate: '',
    contractStatus: 'existing' as ContractStatus,
  });
  const { run, busy, errorNode } = useRun();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() =>
      createPolicy({
        id: customerId,
        body: {
          // 계약자·피보험자는 기본으로 이 고객(서버 규칙: 고객을 고르거나 이름을 넣어야 함)
          contractorCustomerId: customerId,
          insuredCustomerId: customerId,
          productName: f.productName.trim(),
          line: line || null,
          insurerId: f.insurerId ? Number(f.insurerId) : null,
          policyNumber: f.policyNumber.trim() || null,
          premium: f.premium ? Number(f.premium.replace(/\D/g, '')) : null,
          contractDate: f.contractDate || null,
          contractStatus: f.contractStatus,
        },
      }).unwrap(),
    );
    if (ok) {
      setAdding(false);
      setF({
        productName: '',
        insurerId: '',
        policyNumber: '',
        premium: '',
        contractDate: '',
        contractStatus: 'existing',
      });
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="pol-h">
      <h2 id="pol-h" className={styles.subtitle}>
        가입 보험(증권)
      </h2>
      {list.data?.items.length ? (
        CONTRACT_GROUPS.map(([status, title]) => {
          const items = list.data!.items.filter((p) => p.contractStatus === status);
          return items.length ? (
            <div key={status} className={styles.stack}>
              <h3 className={styles.groupTitle}>
                {title} <span className={styles.muted}>{items.length}건</span>
              </h3>
              <ul className={styles.cards} aria-label={`${title} 목록`}>
                {items.map((p) => (
                  <li key={p.id} className={styles.policyCard} aria-label={`${p.productName} 증권`}>
                    <span>
                      <strong>{p.productName}</strong>
                      <span className={styles.muted}>
                        {' '}
                        {[p.line ? CLAIM_LINE_LABELS[p.line as InsuranceLine] : null, won(p.premiumKrw), p.contractDate]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className={styles.pager}>
                      {p.certificate ? (
                        <>
                          {isOwner ? (
                            <Button
                              variant="ghost"
                              aria-label={`${p.productName} 증권 받기`}
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const { fileId, mime } = p.certificate!;
                                  if (!(await ensureStepUp()))
                                    throw new Error('증권을 열려면 2단계 인증이 필요합니다.');
                                  downloadFile(await dispatch(openEncryptedFile(fileId)), mime, '증권');
                                })
                              }
                            >
                              증권 받기
                            </Button>
                          ) : (
                            <Badge tone="info">증권 있음</Badge>
                          )}
                          {canWrite ? (
                            <Button
                              variant="ghost"
                              aria-label={`${p.productName} 증권 떼기`}
                              disabled={busy}
                              onClick={() => setDetach(p)}
                            >
                              증권 떼기
                            </Button>
                          ) : null}
                        </>
                      ) : null}
                      {canWrite && !p.certificate ? (
                        <label className={styles.fileLabel}>
                          <span>증권 올리기(이 기기에서 암호화)</span>
                          <input
                            type="file"
                            aria-label={`${p.productName} 증권 올리기`}
                            accept="image/jpeg,image/png,application/pdf"
                            disabled={busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) void run(() => dispatch(attachCertificate(p, ownerUserId, file)));
                            }}
                          />
                        </label>
                      ) : null}
                      {p.maturingSoon ? <Badge tone="warning">만기 임박</Badge> : null}
                      <Button
                        variant="ghost"
                        aria-label={`${p.productName} 삭제`}
                        disabled={busy}
                        onClick={() => void run(() => deletePolicy({ id: p.id }).unwrap())}
                      >
                        삭제
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })
      ) : list.isSuccess ? (
        <p className={styles.muted}>등록한 계약이 없습니다.</p>
      ) : null}
      <Dialog
        open={detach !== null}
        onOpenChange={(o) => {
          if (!o) setDetach(null);
        }}
        title="증권 파일을 뗄까요?"
        description="이 계약에서 파일이 사라지고 화면에서 다시 붙일 수 없습니다. 필요하면 먼저 받아 두세요."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetach(null)}>
              취소
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() =>
                void run(() =>
                  setCertificate({ id: detach!.id, body: { version: detach!.version, fileId: null } }).unwrap(),
                ).then(() => setDetach(null))
              }
            >
              떼기
            </Button>
          </>
        }
      />
      {adding ? (
        <form className={styles.stack} onSubmit={(e) => void submit(e)} noValidate>
          <RadioGroup
            legend="계약 구분"
            value={f.contractStatus}
            onValueChange={(v) => setF({ ...f, contractStatus: v as ContractStatus })}
            options={CONTRACT_GROUPS.map(([value, label]) => ({ value, label }))}
          />
          <TextField
            label="상품명"
            required
            maxLength={200}
            value={f.productName}
            onChange={(e) => setF({ ...f, productName: e.target.value })}
          />
          <Select
            label="보험 종류"
            options={LINES.map((l) => ({ value: l, label: CLAIM_LINE_LABELS[l] }))}
            value={line}
            onValueChange={(v) => (setLine(v as InsuranceLine | ''), setF({ ...f, insurerId: '' }))}
          />
          {line ? (
            <Select
              label="보험사"
              options={(insurers.data?.items ?? []).map((i) => ({ value: String(i.id), label: i.name }))}
              value={f.insurerId}
              onValueChange={(v) => setF({ ...f, insurerId: v })}
            />
          ) : null}
          <TextField
            label="증권번호"
            maxLength={50}
            value={f.policyNumber}
            onChange={(e) => setF({ ...f, policyNumber: e.target.value })}
          />
          <TextField
            label="월 보험료(원)"
            inputMode="numeric"
            value={f.premium}
            onChange={(e) => setF({ ...f, premium: e.target.value.replace(/[^\d,]/g, '') })}
          />
          <TextField
            label="계약일"
            type="date"
            value={f.contractDate}
            onChange={(e) => setF({ ...f, contractDate: e.target.value })}
          />
          {errorNode}
          <div className={styles.pager}>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              취소
            </Button>
            <Button type="submit" loading={busy} disabled={!f.productName.trim()}>
              계약 저장
            </Button>
          </div>
        </form>
      ) : (
        <>
          {errorNode}
          <Button variant="secondary" onClick={() => setAdding(true)}>
            계약 추가
          </Button>
        </>
      )}
    </section>
  );
}

/** 관계(F03): 다른 고객과 연결 */
export function RelationsPanel({ customerId }: { customerId: string }) {
  const list = useListRelationsQuery({ id: customerId });
  const [addRelation] = useAddRelationMutation();
  const [removeRelation] = useRemoveRelationMutation();
  const [q, setQ] = useState('');
  const [code, setCode] = useState<RelationCode>('가족');
  const found = useListCustomersQuery({ q, sort: 'name', limit: 5, offset: 0 }, { skip: q.trim().length === 0 });
  const { run, busy, errorNode } = useRun();
  const linked = new Set((list.data?.items ?? []).map((r) => r.relatedCustomerId));
  return (
    <section className={styles.panel} aria-labelledby="rel-h">
      <h2 id="rel-h" className={styles.subtitle}>
        관계
      </h2>
      {list.data?.items.length ? (
        <ul className={styles.list} aria-label="관계 목록">
          {list.data.items.map((r) => (
            <li key={r.relatedCustomerId} className={styles.panelHead}>
              <Link to={`/customers/${r.relatedCustomerId}`}>
                {r.relationCode} · {r.relatedName}
              </Link>
              <Button
                variant="ghost"
                aria-label={`${r.relatedName} 관계 해제`}
                disabled={busy}
                onClick={() =>
                  void run(() => removeRelation({ id: customerId, relatedId: r.relatedCustomerId }).unwrap())
                }
              >
                해제
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Select
        label="관계"
        options={RELATION_CODES.map((c) => ({ value: c, label: c }))}
        value={code}
        onValueChange={(v) => v && setCode(v as RelationCode)}
      />
      <TextField label="연결할 고객 찾기" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.data && q ? (
        <ul className={styles.list} aria-label="관계 고객 검색 결과">
          {found.data.items
            .filter((c) => c.id !== customerId && !linked.has(c.id))
            .map((c) => (
              <li key={c.id}>
                <Button
                  variant="secondary"
                  block
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await addRelation({
                        id: customerId,
                        body: { relatedCustomerId: c.id, relationCode: code },
                      }).unwrap();
                      setQ('');
                    })
                  }
                >
                  {c.name}을(를) {code}(으)로 연결
                </Button>
              </li>
            ))}
        </ul>
      ) : null}
      {errorNode}
    </section>
  );
}

/** 이 고객의 청구 이력(A07) + 이 고객으로 청구 작성 */
export function CustomerClaimsPanel({ customerId }: { customerId: string }) {
  const navigate = useNavigate();
  const list = useListClaimsPageQuery({ customerId, limit: 10 });
  return (
    <section className={styles.panel} aria-labelledby="cc-h">
      <h2 id="cc-h" className={styles.subtitle}>
        청구 이력
      </h2>
      {list.data?.items.length ? (
        <ul className={styles.list} aria-label="고객 청구 목록">
          {list.data.items.map((c) => (
            <li key={c.id}>
              <Link to={`/claims/${c.id}`} className={styles.row}>
                <span className={styles.panelHead}>
                  <strong>{c.claimNo}번</strong>
                  <Badge>{CLAIM_STATUS_LABELS[c.status]}</Badge>
                </span>
                <span className={styles.muted}>
                  {CLAIM_LINE_LABELS[c.line]} · {new Date(c.updatedAt).toLocaleDateString('ko-KR')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : list.isSuccess ? (
        <p className={styles.muted}>아직 청구가 없습니다.</p>
      ) : null}
      <Button variant="secondary" onClick={() => navigate(`/claims/new?customerId=${customerId}`)}>
        이 고객으로 청구 작성
      </Button>
    </section>
  );
}

const CONSENT_STATE: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  valid: { label: '동의함', tone: 'success' },
  missing: { label: '없음', tone: 'warning' },
  expired: { label: '만료', tone: 'warning' },
  revoked: { label: '철회', tone: 'danger' },
  refused: { label: '거부', tone: 'danger' },
  invalid: { label: '확인 필요', tone: 'danger' },
};

/** 동의(F06): 유형별 상태, 서명된 종이 동의서를 사진으로 올려 기록(이 기기에서 암호화) */
export function ConsentsPanel({ customerId, ownerUserId }: { customerId: string; ownerUserId: string }) {
  const dispatch = useAppDispatch();
  const st = useCustomerConsentsQuery({ id: customerId });
  const docs = useListConsentDocumentsQuery();
  const [picked, setPicked] = useState<string[]>([]);
  const { run, busy, errorNode } = useRun();
  const needs = (st.data?.statuses ?? [])
    .filter((x) => x.state !== 'valid' || x.outdated)
    .map((x) => x.consentType as string);
  const available = (docs.data?.items ?? []).filter((d) => needs.includes(d.consentType));
  return (
    <section className={styles.panel} aria-labelledby="con-h">
      <div className={styles.panelHead}>
        <h2 id="con-h" className={styles.subtitle}>
          동의
        </h2>
        {st.data ? (
          <Badge tone={st.data.ready ? 'success' : 'warning'}>{st.data.ready ? '청구 가능' : '동의 필요'}</Badge>
        ) : null}
      </div>
      {st.data?.statuses.length ? (
        <ul className={styles.list} aria-label="동의 상태">
          {st.data.statuses.map((x) => (
            <li key={x.consentType} className={styles.panelHead}>
              <span>{CONSENT_TYPE_LABELS[x.consentType]}</span>
              <Badge tone={x.outdated ? 'warning' : (CONSENT_STATE[x.state]?.tone ?? 'neutral')}>
                {x.outdated ? '재동의 필요' : (CONSENT_STATE[x.state]?.label ?? x.state)}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      {available.length ? (
        <>
          <p className={styles.muted}>고객이 서명한 종이 동의서를 찍어 올리면, 고른 항목의 동의를 기록합니다.</p>
          {available.map((d) => (
            <Checkbox
              key={d.id}
              label={`${CONSENT_TYPE_LABELS[d.consentType as ConsentType]} (${d.version})`}
              checked={picked.includes(d.id)}
              onCheckedChange={(on) => setPicked((p) => (on ? [...p, d.id] : p.filter((x) => x !== d.id)))}
            />
          ))}
          <label className={styles.fileLabel}>
            <span>서명된 동의서 사진·PDF 올리기(이 기기에서 암호화)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              disabled={busy || picked.length === 0}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f)
                  void run(async () => {
                    await dispatch(
                      recordPaperConsent(customerId, ownerUserId, picked, f, (done) =>
                        setPicked((p) => p.filter((x) => x !== done)),
                      ),
                    );
                    setPicked([]);
                  });
              }}
            />
          </label>
          {busy ? <p role="status">암호화해 올리는 중…</p> : null}
        </>
      ) : null}
      {errorNode}
    </section>
  );
}

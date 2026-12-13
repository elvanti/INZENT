import { useState, type FormEvent, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_LINE_LABELS,
  CLAIM_STATUS_LABELS,
  SELECTABLE_LINES,
  formatKoreanWon,
  type InsuranceLine,
} from '@inzent/shared';
import { Badge, Button, Dialog, Notice, Panel, RadioGroup, Select, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { openEncryptedFile, useListClaimsPageQuery, useListInsurersQuery } from '../../claims';
import { useStepUp } from '../../security';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import {
  useAddRelationMutation,
  useCreatePolicyMutation,
  useDeletePolicyMutation,
  useUpdatePolicyMutation,
  useListCustomersQuery,
  useListPoliciesQuery,
  useListRelationsQuery,
  useRemoveRelationMutation,
  useSetPolicyCertificateMutation,
} from '../api';
import { downloadFile } from '../browser';
import { attachCertificate } from '../flows';
import type { PastedPolicy } from '../model/pastePolicy';
import { RELATION_CODES } from '../model/records';
import type { RelationCode } from '../model/types';
import styles from './customers.module.css';
import { PastePolicyForm } from './PastePolicyForm';
import { PremiumEditor } from './PremiumEditor';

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

export function PoliciesPanel({
  customerId,
  ownerUserId,
  bare = false,
}: {
  customerId: string;
  ownerUserId: string;
  /** 다른 구역([보험 내역]) 안에 넣을 때: 자체 테두리·제목·빈 목록 문구 없이 */
  bare?: boolean;
}) {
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
  const [updatePolicy] = useUpdatePolicyMutation();
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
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
  // 붙여 넣은 증권을 카드로(0059: 보험사 이름·특약). 계약자·피보험자는 이 고객
  const savePasted = async (r: PastedPolicy) => {
    const years = r.paymentTermText ? Number(/^(\d+)년$/.exec(r.paymentTermText)?.[1]) : NaN;
    const ok = await run(() =>
      createPolicy({
        id: customerId,
        body: {
          contractorCustomerId: customerId,
          insuredCustomerId: customerId,
          productName: r.productName,
          insurerName: r.insurerName,
          premium: r.premium,
          contractDate: r.contractDate,
          endTermCode: r.endTermText ? 'custom' : null,
          endTermText: r.endTermText,
          paymentTermCode: years >= 1 && years <= 30 ? `y${years}` : r.paymentTermText ? 'custom' : null,
          paymentTermText: r.paymentTermText,
          contractStatus: 'existing',
          riders: r.riders,
        },
      }).unwrap(),
    );
    if (ok) setPasting(false);
    return ok;
  };
  type Item = NonNullable<typeof list.data>['items'][number];
  // 월 보험료만 바꾼다. 다른 칸은 지금 값을 그대로 보낸다(보험사 이름·특약은 안 보내면 서버가 둔다)
  const savePremium = (p: Item, premium: number | null) =>
    run(() =>
      updatePolicy({
        id: p.id,
        body: {
          version: p.version,
          insurerId: p.insurerId,
          line: p.line,
          productName: p.productName,
          policyNumber: p.policyNumber,
          contractorCustomerId: p.contractorCustomerId,
          contractorName: p.contractorName,
          insuredCustomerId: p.insuredCustomerId,
          insuredName: p.insuredName,
          premium,
          contractDate: p.contractDate,
          endTermCode: p.endTermCode,
          endTermText: p.endTermText,
          paymentTermCode: p.paymentTermCode,
          paymentTermText: p.paymentTermText,
          contractStatus: p.contractStatus,
        },
      }).unwrap(),
    );
  const Box = bare ? BareBox : TitledBox;
  return (
    <Box>
      {list.data?.items.length ? (
        CONTRACT_GROUPS.map(([status, title]) => {
          const items = list.data!.items.filter((p) => p.contractStatus === status);
          return items.length ? (
            <div key={status} className={page.stack}>
              <h3 className={styles.groupTitle}>
                {title} <span className={page.muted}>{items.length}건</span>{' '}
                <span className={page.muted}>
                  · 월 보험료 합계 {won(items.reduce((n, p) => n + (p.premiumKrw ?? 0), 0))}
                </span>
              </h3>
              <ul className={styles.cards} aria-label={`${title} 목록`}>
                {items.map((p) => (
                  <li key={p.id} className={styles.policyCard} aria-label={`${p.productName} 증권`}>
                    <span className={styles.policyInfo}>
                      {p.insurerName ? <span className={page.muted}>{p.insurerName} </span> : null}
                      <strong>{p.productName}</strong>
                      <span className={page.muted}>
                        {' '}
                        {[
                          p.line ? CLAIM_LINE_LABELS[p.line as InsuranceLine] : null,
                          p.premiumKrw != null ? `월 ${won(p.premiumKrw)}` : '보험료 없음',
                          p.contractDate,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {p.riders?.length ? (
                        <details className={styles.riders}>
                          <summary>특약 {p.riders.length}개</summary>
                          <ul className={page.bullets} aria-label={`${p.productName} 특약`}>
                            {p.riders.map((r, i) => (
                              <li key={i}>
                                {r.name} · {r.category ?? '미분류'} ·{' '}
                                {r.amountKrw === null ? '금액 모름' : formatKoreanWon(r.amountKrw)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </span>
                    <span className={page.pager}>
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
                        <label className={page.fileLabel}>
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
                      {canWrite ? (
                        <PremiumEditor
                          productName={p.productName}
                          premiumKrw={p.premiumKrw}
                          busy={busy}
                          onSave={(premium) => savePremium(p, premium)}
                        />
                      ) : null}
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
      ) : list.isSuccess && !bare ? (
        <p className={page.muted}>등록한 계약이 없습니다.</p>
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
        <form className={page.stack} onSubmit={(e) => void submit(e)} noValidate>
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
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              취소
            </Button>
            <Button type="submit" loading={busy} disabled={!f.productName.trim()}>
              계약 저장
            </Button>
          </div>
        </form>
      ) : pasting ? (
        <>
          <PastePolicyForm busy={busy} onSave={savePasted} onCancel={() => setPasting(false)} />
          {errorNode}
        </>
      ) : (
        <>
          {errorNode}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setAdding(true)}>
              증권 추가
            </Button>
            <Button variant="secondary" onClick={() => setPasting(true)}>
              증권 글 붙여 넣기
            </Button>
          </div>
        </>
      )}
    </Box>
  );
}
const TitledBox = ({ children }: { children: ReactNode }) => <Panel title="가입 보험(증권)">{children}</Panel>;
const BareBox = ({ children }: { children: ReactNode }) => <div className={page.stack}>{children}</div>;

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
    <Panel title="관계">
      {list.data?.items.length ? (
        <ul className={page.list} aria-label="관계 목록">
          {list.data.items.map((r) => (
            <li key={r.relatedCustomerId} className={page.spread}>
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
        <ul className={page.list} aria-label="관계 고객 검색 결과">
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
    </Panel>
  );
}

/** 이 고객의 청구 이력(A07) + 이 고객으로 청구 작성 */
export function CustomerClaimsPanel({ customerId }: { customerId: string }) {
  const navigate = useNavigate();
  const list = useListClaimsPageQuery({ customerId, limit: 10 });
  return (
    <Panel title="청구 이력">
      {list.data?.items.length ? (
        <ul className={page.list} aria-label="고객 청구 목록">
          {list.data.items.map((c) => (
            <li key={c.id}>
              <Link to={`/claims/${c.id}`} className={page.row}>
                <span className={page.spread}>
                  <strong>{c.claimNo}번</strong>
                  <Badge>{CLAIM_STATUS_LABELS[c.status]}</Badge>
                </span>
                <span className={page.muted}>
                  {CLAIM_LINE_LABELS[c.line]} · {new Date(c.updatedAt).toLocaleDateString('ko-KR')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : list.isSuccess ? (
        <p className={page.muted}>아직 청구가 없습니다.</p>
      ) : null}
      <Button variant="secondary" onClick={() => navigate(`/claims/new?customerId=${customerId}`)}>
        이 고객으로 청구 작성
      </Button>
    </Panel>
  );
}

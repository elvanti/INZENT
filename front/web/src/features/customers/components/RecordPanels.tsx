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
import {
  Badge,
  Button,
  ChevronDownIcon,
  CloseIcon,
  Dialog,
  FileIcon,
  Notice,
  Panel,
  RadioGroup,
  Select,
  TextField,
  TrashIcon,
  UploadIcon,
} from '@inzent/ui';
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
type ContractStatus = 'existing' | 'planned' | 'new';
type KeepStatus = 'in_force' | 'lapsed' | 'terminated';
/**
 * 보험계약 구분(2026-11-26, 0078): 기존 보험·신규 계약·신규 제안을 나눠 증권 1건당 카드 1장으로 보인다.
 * 신규 계약은 내 실적이다(계약일의 달·월 보험료). 신규 제안은 [계약 완료]로 신규 계약이 된다.
 */
const CONTRACT_GROUPS: readonly [ContractStatus, string][] = [
  ['existing', '기존 보험'],
  ['new', '신규 계약'],
  ['planned', '신규 제안'],
];
const CONTRACT_OPTIONS = [
  { value: 'existing', label: '기존 보험' },
  { value: 'planned', label: '신규 제안' },
  { value: 'new', label: '신규 계약(내 실적)' },
];
/** 0078: 납입은 추적하지 않아 설계사가 바꾼다 */
const KEEP_OPTIONS: { value: KeepStatus; label: string }[] = [
  { value: 'in_force', label: '유지' },
  { value: 'lapsed', label: '실효' },
  { value: 'terminated', label: '해지' },
];
const NEW_CONTRACT_NEEDS = '신규 계약은 계약일과 월 보험료를 넣어 주세요.';
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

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
    const ok = await run(async () => {
      if (f.contractStatus === 'new' && (!f.contractDate || !f.premium.replace(/\D/g, '')))
        throw new Error(NEW_CONTRACT_NEEDS);
      return createPolicy({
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
      }).unwrap();
    });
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
          policyNumber: r.policyNumber,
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
  // 몇 칸만 바꾼다. 다른 칸은 지금 값을 그대로 보낸다(보험사 이름·특약은 안 보내면 서버가 둔다)
  const patch = (
    p: Item,
    change: Partial<{
      premium: number | null;
      contractDate: string | null;
      contractStatus: ContractStatus;
      keepStatus: KeepStatus;
    }>,
  ) =>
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
          premium: p.premiumKrw,
          contractDate: p.contractDate,
          endTermCode: p.endTermCode,
          endTermText: p.endTermText,
          paymentTermCode: p.paymentTermCode,
          paymentTermText: p.paymentTermText,
          contractStatus: p.contractStatus,
          ...change,
        },
      }).unwrap(),
    );
  // 제안 → 계약 완료: 계약일이 없으면 오늘로. 월 보험료가 없으면 먼저 넣게 한다
  const complete = (p: Item) =>
    p.premiumKrw === null
      ? run(() => Promise.reject(new Error(NEW_CONTRACT_NEEDS)))
      : patch(p, { contractStatus: 'new', contractDate: p.contractDate ?? today() });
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
                    {/* 카드 모양(2026-12-15 참조 시안): 윗줄 보험사·상태·도구, 가운데 상품·태그, 아랫줄 가입·만기와 월 보험료 */}
                    <div className={styles.policyTop}>
                      <span className={styles.insurer}>{p.insurerName ?? '보험사 미상'}</span>
                      {p.contractStatus === 'planned' ? (
                        canWrite ? (
                          <Button
                            variant="secondary"
                            aria-label={`${p.productName} 계약 완료`}
                            disabled={busy}
                            onClick={() => void complete(p)}
                          >
                            계약 완료
                          </Button>
                        ) : null
                      ) : canWrite ? (
                        <span className={styles.keepPick} data-keep={p.keepStatus}>
                          <select
                            aria-label={`${p.productName} 상태`}
                            value={p.keepStatus}
                            disabled={busy}
                            onChange={(e) => {
                              const v = e.target.value as KeepStatus;
                              if (v && v !== p.keepStatus) void patch(p, { keepStatus: v });
                            }}
                          >
                            {KEEP_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <ChevronDownIcon className={styles.keepChevron} />
                        </span>
                      ) : (
                        <Badge tone={p.keepStatus === 'in_force' ? 'info' : 'warning'}>
                          {KEEP_OPTIONS.find((o) => o.value === p.keepStatus)!.label}
                        </Badge>
                      )}
                      <span className={styles.tools}>
                        {p.certificate ? (
                          <>
                            {isOwner ? (
                              <Button
                                variant="ghost"
                                icon={<FileIcon />}
                                aria-label={`${p.productName} 증권 받기`}
                                title="증권 받기"
                                disabled={busy}
                                onClick={() =>
                                  void run(async () => {
                                    const { fileId, mime } = p.certificate!;
                                    if (!(await ensureStepUp()))
                                      throw new Error('증권을 열려면 2단계 인증이 필요합니다.');
                                    downloadFile(await dispatch(openEncryptedFile(fileId)), mime, '증권');
                                  })
                                }
                              />
                            ) : null}
                            {canWrite ? (
                              <Button
                                variant="ghost"
                                icon={<CloseIcon />}
                                aria-label={`${p.productName} 증권 떼기`}
                                title="증권 떼기"
                                disabled={busy}
                                onClick={() => setDetach(p)}
                              />
                            ) : null}
                          </>
                        ) : null}
                        {canWrite && !p.certificate ? (
                          <label className={styles.uploadTool} title="증권 올리기(이 기기에서 암호화)">
                            <UploadIcon />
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
                        {canWrite ? (
                          <PremiumEditor
                            productName={p.productName}
                            premiumKrw={p.premiumKrw}
                            busy={busy}
                            onSave={(premium) => patch(p, { premium })}
                          />
                        ) : null}
                        <Button
                          variant="ghost"
                          icon={<TrashIcon />}
                          aria-label={`${p.productName} 삭제`}
                          title="삭제"
                          disabled={busy}
                          onClick={() => void run(() => deletePolicy({ id: p.id }).unwrap())}
                        />
                      </span>
                    </div>
                    <strong className={styles.product}>{p.productName}</strong>
                    {p.line || p.maturingSoon || p.certificate ? (
                      <span className={styles.tags}>
                        {p.line ? <Badge tone="info">{CLAIM_LINE_LABELS[p.line as InsuranceLine]}</Badge> : null}
                        {p.maturingSoon ? <Badge tone="warning">만기 임박</Badge> : null}
                        {p.certificate && !isOwner ? <Badge tone="info">증권 있음</Badge> : null}
                        {p.certificate && isOwner ? <Badge tone="success">증권 파일</Badge> : null}
                      </span>
                    ) : null}
                    <div className={styles.policyBottom}>
                      <span className={styles.dates}>
                        {[
                          p.contractDate ? `가입 ${p.contractDate}` : null,
                          p.maturityDate ? `만기 ${p.maturityDate}` : null,
                        ]
                          .filter(Boolean)
                          .join(' | ') || '가입일 없음'}
                      </span>
                      <span className={styles.premium} data-missing={p.premiumKrw == null ? '' : undefined}>
                        {p.premiumKrw != null ? `월 ${won(p.premiumKrw)}` : '보험료 없음'}
                      </span>
                    </div>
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
            options={CONTRACT_OPTIONS}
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
            required={f.contractStatus === 'new'}
            inputMode="numeric"
            value={f.premium}
            onChange={(e) => setF({ ...f, premium: e.target.value.replace(/[^\d,]/g, '') })}
          />
          <TextField
            label="계약일"
            required={f.contractStatus === 'new'}
            help={f.contractStatus === 'new' ? '계약일의 달 실적이 됩니다.' : undefined}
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

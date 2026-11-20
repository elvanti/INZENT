import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CLAIM_ACCIDENT_TYPE_LABELS,
  CLAIM_LINE_LABELS,
  type ClaimAccidentType,
  type InsuranceLine,
} from '@bozone/shared';
import { Button, Checkbox, Notice, RadioGroup, Select, TextField } from '@bozone/ui';
import { claimsApi, type ClaimContent } from '../features/claims/api';
import { ClaimFields, countIssues, nonSensitiveValues } from '../features/claims/ClaimForm';
import { TEMPLATES } from '../features/claims/templates';
import type { Values } from '../features/claims/formState';
import { customersApi } from '../features/customers/api';
import { apiErrorOf } from '../platform/api';
import styles from './Page.module.css';

/** 업권별 최신 템플릿(서버도 업권의 최신 게시본으로 검증한다) */
function latestTemplateOf(line: string) {
  return TEMPLATES.filter((t) => t.template.line === line).sort((a, b) => b.template.version - a.template.version)[0];
}
const LINES = [...new Set(TEMPLATES.map((t) => t.template.line))] as InsuranceLine[];

/** 청구 작성(/claims/new, ?customerId=)·수정(/claims/:id/edit, 작성 중만). 저장하면 상세로 */
export function ClaimEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const preset = new URLSearchParams(location.search).get('customerId');
  const existing = useQuery({ queryKey: ['claim', id], queryFn: () => claimsApi.get(id!), enabled: Boolean(id) });
  const [line, setLine] = useState<InsuranceLine>(LINES.includes('non_life') ? 'non_life' : LINES[0]!);
  const [customerQ, setCustomerQ] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(preset);
  const [insuredName, setInsuredName] = useState('');
  const [signMode, setSignMode] = useState<'in_person' | 'untact'>('in_person');
  const [accidentType, setAccidentType] = useState<ClaimAccidentType | null>(null);
  const [accidentDate, setAccidentDate] = useState('');
  const [minor, setMinor] = useState(false);
  const [values, setValues] = useState<Values>({});
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const found = useQuery({
    queryKey: ['customers', 'pick', customerQ],
    queryFn: () => customersApi.list({ q: customerQ, limit: 5 }),
    enabled: customerQ.trim().length > 0,
  });
  const presetCustomer = useQuery({
    queryKey: ['customer', preset],
    queryFn: () => customersApi.get(preset!),
    enabled: Boolean(preset) && !id,
  });
  useEffect(() => {
    if (presetCustomer.data) setInsuredName(presetCustomer.data.name);
  }, [presetCustomer.data]);
  useEffect(() => {
    const c = existing.data;
    if (!c) return;
    setLine(c.line);
    setCustomerId(c.insuredCustomerId);
    setInsuredName(c.insuredName);
    setSignMode(c.signMode);
    setAccidentType(c.accidentType);
    setAccidentDate(c.accidentDate ?? '');
    setValues(c.values as Values);
  }, [existing.data]);

  const entry = latestTemplateOf(line);
  const context = useMemo(
    () => ({ ...(accidentType ? { accident_type: accidentType } : {}), insured_is_minor: minor }),
    [accidentType, minor],
  );
  if (id && existing.isPending) return <p role="status">불러오는 중…</p>;
  if (id && existing.isError)
    return (
      <Notice role="alert" tone="danger">
        {apiErrorOf(existing.error).message}
      </Notice>
    );
  if (!entry) return <Notice tone="danger">사용 가능한 청구 양식이 없습니다.</Notice>;
  const issues = countIssues(entry.template, values, context);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setShowAll(true);
    if (!insuredName.trim()) return setError('피보험자를 고르거나 이름을 입력해 주세요.');
    if (issues > 0) return setError(`확인이 필요한 항목이 ${issues}개 있습니다.`);
    setBusy(true);
    setError(null);
    const content: ClaimContent = {
      signMode,
      insuredCustomerId: customerId,
      insuredName: insuredName.trim(),
      accidentType,
      accidentDate: accidentDate || null,
      insuredIsMinor: minor,
      values: nonSensitiveValues(entry.template, values),
    };
    try {
      const saved = id
        ? await claimsApi.update(id, existing.data!.version, content)
        : await claimsApi.create(line, content);
      await qc.invalidateQueries({ queryKey: ['claims'] });
      qc.setQueryData(['claim', saved.id], saved);
      navigate(`/claims/${saved.id}`, { replace: true });
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className={styles.title}>{id ? `청구 ${existing.data?.claimNo}번 수정` : '청구 작성'}</h1>
      <form className={styles.stack} onSubmit={(e) => void submit(e)} noValidate>
        <section className={styles.panel} aria-label="기본 정보">
          {id ? (
            <p className={styles.muted}>{CLAIM_LINE_LABELS[line]}</p>
          ) : (
            <Select
              label="보험 종류"
              required
              options={LINES.map((l) => ({ value: l, label: CLAIM_LINE_LABELS[l] }))}
              value={line}
              onValueChange={(v) => v && (setLine(v as InsuranceLine), setValues({}))}
            />
          )}
          <TextField
            label="피보험자 찾기"
            type="search"
            help="고객 이름이나 전화번호로 찾아 고르세요"
            value={customerQ}
            onChange={(e) => setCustomerQ(e.target.value)}
          />
          {found.data && customerQ ? (
            <ul className={styles.list} aria-label="고객 검색 결과">
              {found.data.items.map((c) => (
                <li key={c.id}>
                  <Button
                    variant={c.id === customerId ? 'primary' : 'secondary'}
                    block
                    onClick={() => (setCustomerId(c.id), setInsuredName(c.name), setCustomerQ(''))}
                  >
                    {c.name} {c.rrnMasked ? `· ${c.rrnMasked.slice(0, 6)}` : ''}
                  </Button>
                </li>
              ))}
              {found.data.items.length === 0 ? (
                <li className={styles.muted}>찾는 고객이 없습니다. 아래에 이름을 직접 입력할 수 있습니다.</li>
              ) : null}
            </ul>
          ) : null}
          <TextField
            label="피보험자 이름"
            required
            maxLength={100}
            help={customerId ? '등록된 고객과 연결됨' : '고객으로 등록하지 않고 이름만 적을 수도 있습니다'}
            value={insuredName}
            onChange={(e) => (setInsuredName(e.target.value), setCustomerId(null))}
          />
          <RadioGroup
            legend="서명 방식"
            value={signMode}
            onValueChange={(v) => setSignMode(v as 'in_person' | 'untact')}
            options={[
              { value: 'in_person', label: '대면 서명(이 기기에서)' },
              { value: 'untact', label: '비대면 서명(고객에게 링크)' },
            ]}
          />
          <RadioGroup
            legend="사고 유형"
            value={accidentType ?? undefined}
            onValueChange={(v) => setAccidentType(v as ClaimAccidentType)}
            options={(Object.keys(CLAIM_ACCIDENT_TYPE_LABELS) as ClaimAccidentType[]).map((k) => ({
              value: k,
              label: CLAIM_ACCIDENT_TYPE_LABELS[k],
            }))}
          />
          <TextField
            label="사고일"
            type="date"
            value={accidentDate}
            onChange={(e) => setAccidentDate(e.target.value)}
          />
          <Checkbox label="피보험자가 미성년자입니다" checked={minor} onCheckedChange={setMinor} />
        </section>
        <ClaimFields
          template={entry.template}
          values={values}
          onValues={setValues}
          context={context}
          showAll={showAll}
        />
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <Button type="submit" block size="lg" loading={busy}>
          {id ? '저장' : '작성 중으로 저장'}
        </Button>
      </form>
    </>
  );
}

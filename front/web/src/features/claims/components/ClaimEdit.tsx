import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_ACCIDENT_TYPE_LABELS,
  CLAIM_LINE_LABELS,
  type ClaimAccidentType,
  type InsuranceLine,
} from '@bozone/shared';
import { Button, Checkbox, Notice, RadioGroup, Select, TextField } from '@bozone/ui';
import { generatedApi } from '../../../platform/api/generated';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { useGetClaimQuery } from '../api';
import { readClaimSensitiveValues, saveClaim } from '../flows';
import { errorOf } from '../../../platform/api/errors';
import type { Values } from '../model/formState';
import { sensitiveKeysOf, sensitiveValuesOf } from '../model/sensitiveValues';
import { TEMPLATES } from '../model/templates';
import type { ClaimContent } from '../model/types';
import { ClaimFields, countIssues, nonSensitiveValues } from './ClaimForm';
import styles from './claims.module.css';

// 피보험자 찾기·미리 정한 고객 조회: 고객 feature의 엔드포인트를 생성 훅으로 직접 쓴다(claims는 customers를 import하지 않는다 — customers가 claims를 쓴다).
const { useListCustomersQuery, useGetCustomerQuery } = generatedApi;

/** 업권별 최신 템플릿(서버도 업권의 최신 게시본으로 검증한다) */
function latestTemplateOf(line: string) {
  return TEMPLATES.filter((t) => t.template.line === line).sort((a, b) => b.template.version - a.template.version)[0];
}
const LINES = [...new Set(TEMPLATES.map((t) => t.template.line))] as InsuranceLine[];

/**
 * 청구 작성(/claims/new, ?customerId=)·수정(/claims/:id/edit, 작성 중만). 저장하면 상세로.
 * 민감 항목(D-053 T2-1): 새 청구는 바로 입력, 기존 청구는 "민감 항목 열기"(2단계 인증 + 이 기기 키)로 복호화한 뒤 고친다.
 * 열지 않고 저장하면 민감 값은 그대로 둔다. 평문은 이 화면 상태에만 있다.
 */
export function ClaimEdit({ id, preset }: { id?: string; preset: string | null }) {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const me = useAppSelector((s) => selectSession(s).me);
  const existing = useGetClaimQuery({ id: id! }, { skip: !id });
  /** 불러온 민감 값(새 청구 {}). null = 아직 열지 않음(잠김) */
  const [sensOriginal, setSensOriginal] = useState<Values | null>(id ? null : {});
  const [sensBusy, setSensBusy] = useState(false);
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

  const found = useListCustomersQuery(
    { q: customerQ, sort: 'name', limit: 5, offset: 0 },
    { skip: customerQ.trim().length === 0 },
  );
  const presetCustomer = useGetCustomerQuery({ id: preset! }, { skip: !preset || Boolean(id) });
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
    // 다시 받아도 이미 열어 둔 민감 값(화면 상태)은 지우지 않는다(지우면 저장 때 민감 값 삭제로 보인다)
    const t = latestTemplateOf(c.line)?.template;
    setValues((cur) => ({ ...(t ? sensitiveValuesOf(t, cur) : {}), ...(c.values as Values) }));
    // 저장된 민감 값이 없으면 열기(복호화) 없이 바로 입력한다(검토 L1: TOTP·기기 없이도 처음 입력은 가능, N25)
    if (c.hasSensitiveValues === false) setSensOriginal((o) => o ?? {});
  }, [existing.data]);

  const entry = latestTemplateOf(line);
  const context = useMemo(
    () => ({ ...(accidentType ? { accident_type: accidentType } : {}), insured_is_minor: minor }),
    [accidentType, minor],
  );
  if (id && !existing.data && !existing.isError) return <p role="status">불러오는 중…</p>;
  if (id && existing.isError)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(existing.error).message}
      </Notice>
    );
  if (!entry) return <Notice tone="danger">사용 가능한 청구 양식이 없습니다.</Notice>;
  const hasSensitive = sensitiveKeysOf(entry.template).size > 0;
  const sensOpen = sensOriginal !== null || !hasSensitive;
  const issues = countIssues(entry.template, values, context, { sensitive: sensOpen });
  const keyReady = Boolean(me?.security.totpEnabled && me.security.sessionDeviceId);
  // 민감 값은 청구 담당 설계사의 기기 키로만 풀린다(대리 작성 assistant·조직 관리자는 서버가 404)
  const isOwner = !existing.data || existing.data.ownerUserId === me?.user.id;
  const OWNER_ONLY = '담당 설계사만 열람할 수 있습니다. 담당 설계사의 기기에서 열어 주세요.';

  const openSensitive = async () => {
    setError(null);
    if (!(await ensureStepUp())) return setError('민감 항목을 열려면 2단계 인증이 필요합니다.');
    setSensBusy(true);
    try {
      const v = await dispatch(readClaimSensitiveValues(id!, entry.template));
      setValues((cur) => ({ ...cur, ...v }));
      setSensOriginal(v);
    } catch (err) {
      const e = errorOf(err);
      setError(e.status === 404 ? OWNER_ONLY : e.message);
    } finally {
      setSensBusy(false);
    }
  };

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
      const saved = await dispatch(
        saveClaim({
          ...(id ? { id, version: existing.data!.version } : {}),
          line,
          ownerUserId: existing.data?.ownerUserId ?? me!.user.id,
          content,
          ...(sensOpen && sensOriginal
            ? { sensitive: { current: sensitiveValuesOf(entry.template, values), original: sensOriginal } }
            : {}),
        }),
      );
      navigate(`/claims/${saved.id}`, { replace: true });
    } catch (err) {
      setError(errorOf(err).message);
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
        {id && hasSensitive ? (
          <section className={styles.panel} aria-label="민감 항목">
            {sensOpen ? (
              <p className={styles.muted}>민감 항목을 바꾸면 이미 받은 서명은 무효가 되어 다시 받아야 합니다.</p>
            ) : !isOwner ? (
              <Notice tone="info">{OWNER_ONLY}</Notice>
            ) : keyReady ? (
              <Button variant="secondary" loading={sensBusy} onClick={() => void openSensitive()}>
                민감 항목 열기(이 기기에서 복호화)
              </Button>
            ) : (
              <Notice tone="warning">
                민감 항목을 보거나 고치려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다.{' '}
                <Link to="/security">보안 설정</Link>
              </Notice>
            )}
          </section>
        ) : null}
        <ClaimFields
          template={entry.template}
          values={values}
          onValues={setValues}
          context={context}
          showAll={showAll}
          sensitiveLocked={
            sensOpen
              ? undefined
              : '저장된 값은 암호화되어 있습니다. 위의 "민감 항목 열기"로 불러온 뒤 고칠 수 있습니다.'
          }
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

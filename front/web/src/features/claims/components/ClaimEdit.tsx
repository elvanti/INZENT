import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_ACCIDENT_TYPE_LABELS,
  CLAIM_INSURER_GROUPS,
  CLAIM_LINE_LABELS,
  SELECTABLE_LINES,
  deriveClaimPrefillContext,
  type ClaimInsurerGroup,
  type ClaimAccidentType,
  type InsuranceLine,
} from '@inzent/shared';
import {
  Button,
  Checkbox,
  Dialog,
  Notice,
  PageHeader,
  Panel,
  RadioGroup,
  Select,
  TextField,
  useToast,
} from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { generatedApi } from '../../../platform/api/generated';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { useGetClaimQuery, useListInsurersQuery as useClaimInsurersQuery, useSetClaimTargetsMutation } from '../api';
import {
  ClaimSensitiveDecryptError,
  ClaimSensitiveUnreadableError,
  claimSaveImpact,
  readClaimSensitiveValues,
  readCustomerAccountForPayout,
  saveClaim,
  type SaveClaimInput,
} from '../flows';
import { errorOf } from '../../../platform/api/errors';
import type { Values } from '../model/formState';
import { claimContentChanged, saveConfirmation } from '../model/contentChange';
import { sensitiveChange, sensitiveKeysOf, sensitiveValuesOf } from '../model/sensitiveValues';
import { claimPrefillOf } from '../model/prefill';
import { pinnedTemplate, serverTemplate, latestTemplateOf, type TemplateEntry } from '../model/templates';
import type { ClaimContent, ClaimDetail } from '../model/types';
import { ClaimFields, countIssues, nonSensitiveValues } from './ClaimForm';
import styles from './claims.module.css';

// 피보험자 이름 자동완성·미리 정한 고객 조회: 고객 feature의 엔드포인트를 생성 훅으로 직접 쓴다(claims는 customers를 import하지 않는다 — customers가 claims를 쓴다).
const { useListCustomersQuery, useGetCustomerQuery, useListCustomerAccountsQuery, useGetFeaturesQuery } = generatedApi;

const GROUPS = Object.keys(CLAIM_INSURER_GROUPS) as ClaimInsurerGroup[];
/** 보험 종류 선택값: 업권 또는 공제·기타 묶음 */
type Kind = InsuranceLine | ClaimInsurerGroup;
const isGroup = (k: Kind): k is ClaimInsurerGroup => k in CLAIM_INSURER_GROUPS;

/**
 * 청구 작성(/claims/new, ?customerId=)·수정(/claims/:id/edit, 작성 중만). 저장하면 상세로.
 * 민감 항목(D-053 T2-1): 새 청구는 바로 입력, 기존 청구는 "민감 항목 열기"(2단계 인증 + 이 기기 키)로 복호화한 뒤 고친다.
 * 열지 않고 저장하면 민감 값은 그대로 둔다. 평문은 이 화면 상태에만 있다(화면을 떠나면 사라진다. 청구가 바뀌면 ClaimEditPage가 key로 새로 그린다).
 * 이 기기 앞 래핑본이 없으면(FN-058) 안내 후 다시 열기 또는 새로 입력해 통째로 대체(저장 전 확인)할 수 있다. 그 밖의 복호화 오류는 재시도 안내.
 * 내용이 바뀌면 저장 직전에 서명·열린 서명 링크를 다시 받아 무효·회수를 확인받는다(D-054, DB가 무효 표시·회수. 못 받으면 "있을 수 있음").
 */
type EditProps = { id?: string; preset: string | null; query?: URLSearchParams };
export function ClaimEdit(props: EditProps) {
  const published = generatedApi.useListClaimTemplatesQuery(undefined, {
    skip: Boolean(props.id),
    refetchOnMountOrArgChange: true,
  });
  const templates = useMemo(
    () =>
      (published.currentData?.items ?? []).flatMap((row) => {
        const entry = serverTemplate(row.line, row.version, row.schema);
        return entry && entry.template.status === 'published' ? [entry] : [];
      }),
    [published.currentData],
  );
  if (!props.id) {
    if (published.isFetching || (!published.currentData && !published.isError))
      return <p role="status">청구 양식을 불러오는 중…</p>;
    if (published.isError || !templates.length)
      return (
        <Notice role="alert" tone="danger">
          게시된 청구 양식을 불러오지 못했습니다. <Button onClick={() => void published.refetch()}>다시 시도</Button>
        </Notice>
      );
  }
  return <ClaimEditor {...props} published={templates} />;
}

function ClaimEditor({ id, preset, query, published }: EditProps & { published: TemplateEntry[] }) {
  // 작성 중 다시 조회해도 이미 입력한 내용을 다른 양식과 섞지 않는다.
  const [templates] = useState(published);
  const lines = SELECTABLE_LINES.filter((l) => id || templates.some((t) => t.template.line === l));
  // 새 청구만: 미청구 찾기에서 넘어온 보험사·사고일(아는 값만). 처음 그릴 때 한 번 읽는다
  const [prefill] = useState(() => (id || !query ? {} : claimPrefillOf(query, lines)));
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const me = useAppSelector((s) => selectSession(s).me);
  const existing = useGetClaimQuery({ id: id! }, { skip: !id });
  /** 불러온 민감 값(새 청구 {}). null = 아직 열지 않음(잠김) */
  const [sensOriginal, setSensOriginal] = useState<Values | null>(id ? null : {});
  const [sensBusy, setSensBusy] = useState(false);
  /** 저장된 민감 값을 이 기기에서 풀 수 없음(안내·재입력 유도). 'reentry' = 새로 입력해 대체하는 중 */
  const toast = useToast();
  const [unreadable, setUnreadable] = useState<false | 'notice' | 'reentry'>(false);
  // 암호 검증 실패가 이어진 횟수(검토 L4). 2회면 손상으로 보고 재입력 길을 연다(저장소 일시 오류는 세지 않는다)
  const [damagedTries, setDamagedTries] = useState(0);
  const damaged = damagedTries >= 2;
  /** 확인(서명 무효·링크 회수·민감 값 대체)을 기다리는 저장 요청 */
  const [pending, setPending] = useState<{
    input: SaveClaimInput;
    confirm: NonNullable<ReturnType<typeof saveConfirmation>>;
  } | null>(null);
  const [line, setLine] = useState<InsuranceLine>(
    prefill.group?.line ?? prefill.line ?? (lines.includes('non_life') ? 'non_life' : lines[0]!),
  );
  // 공제·기타: 묶음과 고른 보험사(그 보험사 양식 업권으로 작성, 저장하면 청구 보험사로 지정)
  const [kind, setKind] = useState<Kind>(prefill.group?.kind ?? line);
  const [groupInsurer, setGroupInsurer] = useState(prefill.group?.code ?? '');
  const [setTargets] = useSetClaimTargetsMutation();
  const groupLine = isGroup(kind)
    ? CLAIM_INSURER_GROUPS[kind].insurers.find((i) => i.code === groupInsurer)?.line
    : undefined;
  const lineInsurers = useClaimInsurersQuery({ line: groupLine ?? 'life' }, { skip: !groupLine || Boolean(id) });
  const [customerQ, setCustomerQ] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(preset);
  const selectedCustomer = useRef(customerId);
  const accountPick = useRef(0);
  useEffect(() => {
    selectedCustomer.current = customerId;
    accountPick.current += 1;
    return () => {
      selectedCustomer.current = null;
    };
  }, [customerId]);
  /** 피보험 고객을 바꾸면 이전 고객 계좌로 채운 지급 계좌(은행·예금주·계좌번호)를 비운다(다른 사람 계좌로 청구되지 않게) */
  const changeCustomer = (next: string | null) => {
    if (next === customerId) return;
    setCustomerId(next);
    setValues((cur) => {
      if (!('payout_bank' in cur || 'payout_account_holder' in cur || 'payout_account_number' in cur)) return cur;
      const rest = { ...cur };
      delete rest.payout_bank;
      delete rest.payout_account_holder;
      delete rest.payout_account_number;
      return rest;
    });
  };
  const [insuredName, setInsuredName] = useState('');
  const [signMode, setSignMode] = useState<'in_person' | 'untact'>('in_person');
  const [accidentType, setAccidentType] = useState<ClaimAccidentType | null>(null);
  const [accidentDate, setAccidentDate] = useState(prefill.accidentDate ?? '');
  const [minor, setMinor] = useState(false);
  /** 불러올 때의 미성년 여부(바꾸면 저장 전 확인) */
  const [baseMinor, setBaseMinor] = useState<boolean | undefined>(undefined);
  const [values, setValues] = useState<Values>({});
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const loadedIdRef = useRef<string | null>(null);
  const [baseClaim, setBaseClaim] = useState<ClaimDetail | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);

  const found = useListCustomersQuery(
    { q: customerQ, sort: 'name', limit: 5, offset: 0 },
    { skip: customerQ.trim().length === 0 },
  );
  const presetCustomer = useGetCustomerQuery({ id: preset! }, { skip: !preset || Boolean(id) });
  // 고른 고객의 생년월일·사고일로 미성년이 정해지면 그 값을 쓴다(서버도 같은 규칙으로 정하고 체크 값보다 앞선다)
  const insuredCustomer = useGetCustomerQuery({ id: customerId! }, { skip: !customerId });
  const derivedMinor =
    customerId && insuredCustomer.data?.id === customerId
      ? deriveClaimPrefillContext({
          insuredBirthDate: insuredCustomer.data.birthDate,
          accidentDate: accidentDate || null,
          now: new Date().toISOString(),
        }).insured_is_minor
      : undefined;
  const effectiveMinor = derivedMinor ?? minor;
  useEffect(() => {
    // 응답이 늦게 와도 그사이 다른 고객을 골랐으면 이름을 덮어쓰지 않는다
    if (presetCustomer.data && selectedCustomer.current === presetCustomer.data.id)
      setInsuredName(presetCustomer.data.name);
  }, [presetCustomer.data]);
  const applyClaim = (c: ClaimDetail, resetSensitive: boolean) => {
    setLine(c.line);
    setCustomerId(c.insuredCustomerId);
    setInsuredName(c.insuredName);
    setSignMode(c.signMode);
    setAccidentType(c.accidentType);
    setAccidentDate(c.accidentDate ?? '');
    // 청구에 미성년 열은 없다 — 친권 행사 값(미성년일 때만 저장 가능)이 있으면 미성년으로 복원한다(서버 파생 규칙과 같다)
    const wasMinor = (c.values as Values).guardian_mode != null;
    setMinor(wasMinor);
    setBaseMinor(wasMinor);
    setBaseClaim(c);
    if (resetSensitive) {
      setValues(c.values as Values);
      setSensOriginal(c.hasSensitiveValues === false ? {} : null);
      setUnreadable(false);
      setDamagedTries(0);
      setPending(null);
      setShowAll(false);
    } else {
      // 다시 받아도 이미 열어 둔 민감 값(화면 상태)은 지우지 않는다(지우면 저장 때 민감 값 삭제로 보인다)
      const t = pinnedTemplate(c)?.template;
      setValues((cur) => ({ ...(t ? sensitiveValuesOf(t, cur) : {}), ...(c.values as Values) }));
      // 저장된 민감 값이 없으면 열기(복호화) 없이 바로 입력한다(검토 L1: TOTP·기기 없이도 처음 입력은 가능, N25)
      if (c.hasSensitiveValues === false) setSensOriginal((o) => o ?? {});
    }
  };
  useEffect(() => {
    const c = existing.data;
    if (!c || loadedIdRef.current === c.id) return;
    loadedIdRef.current = c.id;
    applyClaim(c, false);
  }, [existing.data]);

  const entry = existing.data ? pinnedTemplate(existing.data) : latestTemplateOf(line, templates);
  const context = useMemo(
    () => ({ ...(accidentType ? { accident_type: accidentType } : {}), insured_is_minor: effectiveMinor }),
    [accidentType, effectiveMinor],
  );
  if (id && !existing.data && !existing.isError) return <p role="status">불러오는 중…</p>;
  // 다시 받기만 실패했으면(이전 데이터가 남아 있으면) 폼·오류·다시 시도 버튼을 그대로 둔다
  if (id && existing.isError && !existing.data)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(existing.error).message}
      </Notice>
    );
  if (!entry)
    return (
      <Notice role="alert" tone="danger">
        {existing.data
          ? '저장한 청구 양식을 읽을 수 없습니다. 양식 버전을 확인해 주세요.'
          : '사용 가능한 청구 양식이 없습니다.'}
      </Notice>
    );
  const needsSignature = entry.template.parties.some((p) => p.signature);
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
      setUnreadable(false);
      setDamagedTries(0);
    } catch (err) {
      if (err instanceof ClaimSensitiveUnreadableError) {
        setDamagedTries(0);
        return setUnreadable('notice');
      }
      // 이어진 실패만 센다: 다른 실패가 끼면 처음부터
      const persistent = err instanceof ClaimSensitiveDecryptError && err.persistent;
      setDamagedTries(persistent ? damagedTries + 1 : 0);
      if (persistent && damagedTries >= 1) return setUnreadable('notice');
      if (persistent || damaged) setUnreadable(false);
      const e = errorOf(err);
      setError(e.status === 404 ? OWNER_ONLY : e.message);
    } finally {
      setSensBusy(false);
    }
  };

  /** 풀 수 없는 민감 값을 새로 입력해 대체(빈 값에서 시작 — 화면에 남은 민감 키도 비운다(검토 L2), 아무것도 넣지 않고 저장하면 기존 암호문은 그대로) */
  const startReentry = () => {
    setError(null);
    setValues((cur) => nonSensitiveValues(entry.template, cur));
    setSensOriginal({});
    setUnreadable('reentry');
  };
  /** 새로 입력 취소(검토 I6): 입력한 민감 값을 버리고 잠김(안내) 상태로 */
  const cancelReentry = () => {
    setValues((cur) => nonSensitiveValues(entry.template, cur));
    setSensOriginal(null);
    setUnreadable('notice');
  };

  const reload = async () => {
    setReloading(true);
    setError(null);
    try {
      const fresh = await existing.refetch().unwrap();
      applyClaim(fresh, true);
      setCustomerQ('');
      setConflict(false);
    } catch (err) {
      setError(operationError(err));
    } finally {
      setReloading(false);
    }
  };

  const save = async (input: SaveClaimInput) => {
    setPending(null);
    setBusy(true);
    setError(null);
    setConflict(false);
    try {
      const saved = await dispatch(saveClaim(input));
      // 확인한 뒤 저장까지 사이에 바뀐 것도 있을 수 있어 서버가 센 실제 결과를 알린다(검토 I9)
      const fx = saved.effects;
      const done = [
        fx?.invalidatedSignatures ? `서명 ${fx.invalidatedSignatures}건이 무효가 되었습니다.` : '',
        fx?.revokedLinks ? `서명 링크 ${fx.revokedLinks}건이 취소되었습니다.` : '',
      ].filter(Boolean);
      if (done.length) toast.show({ tone: 'warning', title: `저장했습니다. ${done.join(' ')}` });
      // 공제·기타에서 고른 보험사를 청구 보험사로 지정(실패해도 청구는 저장됨 — 상세에서 다시 고를 수 있다)
      const target = groupLine ? lineInsurers.data?.items.find((i) => i.code === groupInsurer) : undefined;
      if (!id && target)
        await setTargets({ id: saved.id, body: { targets: [{ insurerId: target.id }] } })
          .unwrap()
          .catch(() =>
            toast.show({
              tone: 'warning',
              title: '보험사를 지정하지 못했습니다. 상세에서 청구할 보험사를 골라 주세요.',
            }),
          );
      navigate(`/claims/${saved.id}`, { replace: true });
    } catch (err) {
      const info = errorOf(err);
      setError(operationError(err));
      if (id && info.status === 409 && info.code === 'version_conflict') setConflict(true);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setShowAll(true);
    if (isGroup(kind) && !groupInsurer) return setError('보험사를 골라 주세요.');
    if (!insuredName.trim()) return setError('피보험자를 고르거나 이름을 입력해 주세요.');
    if (!id && needsSignature && signMode === 'untact' && !customerId)
      return setError(
        '비대면 서명은 고객이 생년월일로 본인 확인을 합니다. 피보험자 이름을 입력한 뒤 아래 목록에서 등록된 고객을 골라 주세요.',
      );
    if (issues > 0) return setError(`확인이 필요한 항목이 ${issues}개 있습니다.`);
    setError(null);
    const base = baseClaim ?? existing.data;
    const content: ClaimContent = {
      signMode: needsSignature ? signMode : 'in_person',
      insuredCustomerId: customerId,
      insuredName: insuredName.trim(),
      accidentType,
      accidentDate: accidentDate || null,
      insuredIsMinor: effectiveMinor,
      values: nonSensitiveValues(entry.template, values),
    };
    const sensitive =
      sensOpen && sensOriginal
        ? { current: sensitiveValuesOf(entry.template, values), original: sensOriginal }
        : undefined;
    const input: SaveClaimInput = {
      ...(id ? { id, version: base!.version } : {}),
      line,
      templateVersion: entry.template.version,
      ownerUserId: base?.ownerUserId ?? me!.user.id,
      content,
      ...(sensitive ? { sensitive } : {}),
    };
    const sensitiveChanged =
      sensitive !== undefined && sensitiveChange(sensitive.current, sensitive.original) !== undefined;
    const contentChanged = base !== undefined && claimContentChanged(content, base, baseMinor);
    if (!id || !(sensitiveChanged || contentChanged)) return void save(input);
    // 바뀐 내용 저장 = 서명 무효·링크 회수(D-054) → 저장 직전 서버에서 다시 센 뒤 확인(검토 M1·L1)
    setBusy(true);
    const impact = await dispatch(claimSaveImpact(id, contentChanged));
    setBusy(false);
    const confirm = saveConfirmation({ sensitiveChanged, contentChanged, reentry: unreadable === 'reentry' }, impact);
    if (confirm) return setPending({ input, confirm });
    void save(input);
  };

  return (
    <>
      <PageHeader title={id ? `청구 ${existing.data?.claimNo}번 수정` : '청구 작성'} />
      {existing.data?.templateReviewRequired ? (
        <Notice tone="warning">
          재청구 양식이 바뀌었습니다. 옮겨지지 않은 항목과 민감 항목을 확인한 뒤 저장해 주세요.
        </Notice>
      ) : null}
      <form className={page.stack} onSubmit={(e) => void submit(e)} noValidate>
        {/* 저장 중 바꾼 입력은 저장되지 않으므로 잠근다(제출 시점 값을 보낸다, 검토 I9). 저장 버튼은 밖에 둬 포커스·진행 상태를 유지 */}
        <div className={page.stack} inert={busy || reloading} data-testid="claim-inputs">
          <Panel aria-label="기본 정보">
            {id ? (
              <p className={page.muted}>{CLAIM_LINE_LABELS[line]}</p>
            ) : (
              <>
                <Select
                  label="보험 종류"
                  required
                  options={[
                    ...lines.map((l) => ({ value: l, label: CLAIM_LINE_LABELS[l] })),
                    ...GROUPS.filter((g) => CLAIM_INSURER_GROUPS[g].insurers.some((i) => lines.includes(i.line))).map(
                      (g) => ({ value: g, label: CLAIM_INSURER_GROUPS[g].label }),
                    ),
                  ]}
                  value={kind}
                  onValueChange={(v) => {
                    if (!v) return;
                    setKind(v as Kind);
                    setGroupInsurer('');
                    if (!isGroup(v as Kind)) setLine(v as InsuranceLine);
                    setValues({});
                  }}
                />
                {isGroup(kind) ? (
                  <Select
                    label="보험사"
                    required
                    help="고른 보험사의 청구서 양식으로 작성하고, 저장하면 청구할 보험사로 지정합니다"
                    options={CLAIM_INSURER_GROUPS[kind].insurers
                      .filter((i) => lines.includes(i.line))
                      .map((i) => ({ value: i.code, label: i.name }))}
                    value={groupInsurer}
                    onValueChange={(v) => {
                      const ins = CLAIM_INSURER_GROUPS[kind].insurers.find((i) => i.code === v);
                      if (!ins) return;
                      setGroupInsurer(ins.code);
                      setLine(ins.line);
                      setValues({});
                    }}
                  />
                ) : null}
              </>
            )}
            <TextField
              label="피보험자 이름"
              required
              maxLength={100}
              autoComplete="off"
              help={
                customerId
                  ? '등록된 고객과 연결됨'
                  : '이름을 입력하면 등록된 고객이 아래에 나옵니다. 고르지 않으면 이름만 저장합니다'
              }
              value={insuredName}
              onChange={(e) => (setInsuredName(e.target.value), changeCustomer(null), setCustomerQ(e.target.value))}
            />
            {found.data && customerQ ? (
              <ul className={page.list} aria-label="고객 검색 결과">
                {found.data.items.map((c) => (
                  <li key={c.id}>
                    <Button
                      variant={c.id === customerId ? 'primary' : 'secondary'}
                      block
                      onClick={() => (changeCustomer(c.id), setInsuredName(c.name), setCustomerQ(''))}
                    >
                      {c.name} {c.rrnMasked ? `· ${c.rrnMasked.slice(0, 6)}` : ''}
                    </Button>
                  </li>
                ))}
                {found.data.items.length === 0 ? (
                  <li className={page.muted}>일치하는 고객이 없습니다. 입력한 이름으로 저장됩니다.</li>
                ) : null}
              </ul>
            ) : null}
            {needsSignature ? (
              <RadioGroup
                legend="서명 방식"
                value={signMode}
                onValueChange={(v) => setSignMode(v as 'in_person' | 'untact')}
                options={[
                  { value: 'in_person', label: '대면 서명(이 기기에서)' },
                  { value: 'untact', label: '비대면 서명(고객에게 링크)' },
                ]}
              />
            ) : (
              <p className={page.muted}>이 청구서 양식은 고객 서명이 필요 없습니다.</p>
            )}
            {needsSignature && signMode === 'untact' ? (
              <p className={page.muted}>
                비대면 서명은 등록된 고객(생년월일 또는 주민번호 있음)을 피보험자로 골라야 링크를 만들 수 있습니다.
              </p>
            ) : null}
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
            <Checkbox
              label="피보험자가 미성년자입니다"
              checked={effectiveMinor}
              onCheckedChange={setMinor}
              disabled={derivedMinor !== undefined}
              help={derivedMinor !== undefined ? '등록된 고객의 생년월일과 사고일로 정했습니다' : undefined}
            />
          </Panel>
          {id && hasSensitive ? (
            <Panel aria-label="민감 항목">
              {unreadable === 'reentry' ? (
                <Notice tone="warning">
                  새로 입력한 값이 저장된 민감 항목 전체를 대체합니다(다른 기기에서 열 수 있었던 값도 사라짐). 아무것도
                  입력하지 않고 저장하면 저장된 값은 그대로 둡니다.{' '}
                  <Button variant="secondary" onClick={cancelReentry}>
                    새로 입력 취소
                  </Button>
                </Notice>
              ) : null}
              {sensOpen ? (
                <p className={page.muted}>민감 항목을 바꾸면 이미 받은 서명은 무효가 되어 다시 받아야 합니다.</p>
              ) : unreadable === 'notice' ? (
                <Notice role="alert" tone="warning">
                  이 기기에서 저장된 민감 항목을 열 수 없습니다.{' '}
                  {damaged
                    ? '여러 번 시도했지만 암호 검증에 실패했습니다(저장된 값이나 이 기기의 키 사본이 손상됐을 수 있음). 먼저 다른 등록 기기에서 열리는지 확인해 주세요.'
                    : '서버에 이 기기 앞으로 암호화된 사본이 없습니다.'}{' '}
                  이 값을 열 수 있는 다른 등록 기기에서 고치거나, 새로 입력해 저장할 수 있습니다.{' '}
                  <Button variant="secondary" loading={sensBusy} onClick={() => void openSensitive()}>
                    다시 열기
                  </Button>{' '}
                  <Button variant="secondary" onClick={startReentry}>
                    민감 항목 새로 입력하기
                  </Button>
                </Notice>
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
            </Panel>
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
                : unreadable
                  ? '이 기기에서 열 수 없습니다. 위의 안내를 확인해 주세요.'
                  : '저장된 값은 암호화되어 있습니다. 위의 "민감 항목 열기"로 불러온 뒤 고칠 수 있습니다.'
            }
          />
          {values.payout_account_mode === 'direct' && customerId && sensOpen && keyReady && isOwner ? (
            <CustomerAccountPicker
              customerId={customerId}
              onPick={async (accountId) => {
                setError(null);
                if (!(await ensureStepUp())) return setError('계좌를 불러오려면 2단계 인증이 필요합니다.');
                // 마지막으로 누른 계좌만 반영한다(먼저 누른 계좌 응답이 늦게 와도 덮어쓰지 않게)
                const ticket = ++accountPick.current;
                try {
                  if (selectedCustomer.current !== customerId) return;
                  const v = await dispatch(readCustomerAccountForPayout(customerId, accountId));
                  if (selectedCustomer.current !== customerId || accountPick.current !== ticket) return;
                  setValues((cur) => ({ ...cur, ...v }));
                } catch (err) {
                  setError(operationError(err));
                }
              }}
            />
          ) : null}
        </div>
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
            {conflict ? (
              <div className={styles.noticeAction}>
                <Button
                  variant="secondary"
                  loading={reloading}
                  disabled={busy || sensBusy}
                  onClick={() => void reload()}
                >
                  최신 값 불러오기
                </Button>
              </div>
            ) : null}
          </Notice>
        ) : null}
        <Button type="submit" block size="lg" loading={busy} disabled={reloading}>
          {id ? '저장' : '작성 중으로 저장'}
        </Button>
      </form>
      <Dialog
        open={pending !== null}
        onOpenChange={(o) => {
          if (!o) setPending(null);
        }}
        title={pending?.confirm.title}
        description={pending ? `${pending.confirm.lines.join(' ')} 저장할까요?` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)}>
              취소
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void save(pending!.input)}>
              {pending?.confirm.resign ? '저장하고 서명 다시 받기' : '저장'}
            </Button>
          </>
        }
      />
    </>
  );
}

/** 지급 계좌 "직접 기재"일 때 고객 정보에 저장한 계좌로 채우기(2026-11-28) */
function CustomerAccountPicker({
  customerId,
  onPick,
}: {
  customerId: string;
  onPick: (accountId: string) => Promise<void>;
}) {
  const features = useGetFeaturesQuery();
  const on = features.data?.features.customer_account_storage === true;
  const list = useListCustomerAccountsQuery({ id: customerId }, { skip: !on });
  const [busy, setBusy] = useState<string | null>(null);
  if (!on || !list.currentData?.items.length) return null;
  return (
    <div className={styles.noticeAction} aria-label="고객 계좌 불러오기">
      고객 계좌 불러오기:{' '}
      {list.currentData.items.map((a) => (
        <Button
          key={a.id}
          variant="secondary"
          loading={busy === a.id}
          onClick={() => {
            setBusy(a.id);
            void onPick(a.id).finally(() => setBusy(null));
          }}
        >
          {a.bankName}
          {a.label ? ` (${a.label})` : ''}
        </Button>
      ))}
    </div>
  );
}

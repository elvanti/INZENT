import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  analyzeRrn,
  deriveFromRrn,
  DRIVING_TYPE_LABELS,
  DRIVING_TYPES,
  validateCustomerInput,
  type DrivingType,
} from '@yuzu/shared';
import {
  Button,
  ChevronLeftIcon,
  Field,
  InlineNotice,
  PageHeader,
  Panel,
  RrnInput,
  Textarea,
  TextField,
  ToggleBadgeGroup,
} from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useAppDispatch } from '../../../state/store';
import {
  newCustomerId,
  useCreateCustomerMutation,
  useGetCustomerQuery,
  useGetFeaturesQuery,
  useUpdateCustomerMutation,
} from '../api';
import { writeRrn } from '../flows';
import { formatPhoneInput } from '../model/phone';
import type { CustomerDetail, CustomerFields } from '../model/types';
import styles from './customers.module.css';

const analyze = (front6: string, back7: string) => {
  const a = analyzeRrn(front6, back7);
  return {
    valid: deriveFromRrn(front6, back7.charAt(0)) !== null,
    warning: a.complete && a.checksumOk === false ? '주민번호 체크섬이 맞지 않습니다. 확인해 주세요.' : null,
  };
};

type Form = Record<
  | 'name'
  | 'phone'
  | 'birthDate'
  | 'rrnFront6'
  | 'rrnBack'
  | 'jobText'
  | 'workplaceName'
  | 'homeAddress'
  | 'homeAddressDetail'
  | 'memo',
  string
> & {
  gender: '' | 'M' | 'F';
  drivingType: '' | DrivingType;
};
const EMPTY: Form = {
  name: '',
  phone: '',
  birthDate: '',
  rrnFront6: '',
  rrnBack: '',
  jobText: '',
  workplaceName: '',
  homeAddress: '',
  homeAddressDetail: '',
  memo: '',
  gender: '',
  drivingType: '',
};
const fromDetail = (c: CustomerDetail): Form => ({
  name: c.name,
  phone: formatPhoneInput(c.phone ?? ''),
  birthDate: c.birthDate ?? '',
  rrnFront6: c.rrnMasked.slice(0, 6),
  rrnBack: c.rrnMasked.charAt(7),
  jobText: c.jobText ?? '',
  workplaceName: c.workplaceName ?? '',
  homeAddress: c.homeAddress ?? '',
  homeAddressDetail: c.homeAddressDetail ?? '',
  memo: c.memo ?? '',
  gender: c.gender ?? '',
  drivingType: c.drivingType ?? '',
});
const toFields = (f: Form): CustomerFields => ({
  name: f.name,
  phone: f.phone || null,
  // 생년월일 칸은 없앴다(표시 칸도 2026-11-28 삭제) — 주민번호 앞자리로 서버가 정한다. 주민번호가 없을 때만 예전에 넣어 둔 값을 그대로 보낸다
  birthDate: f.rrnFront6 ? null : f.birthDate || null,
  gender: deriveFromRrn(f.rrnFront6, f.rrnBack.charAt(0))?.gender ?? (f.gender || null),
  rrnFront6: f.rrnFront6 || null,
  // 평문 열에는 뒷자리 첫 숫자까지만 둔다(나머지는 아래에서 암호화)
  rrnBack1: f.rrnBack.charAt(0) || null,
  jobText: f.jobText || null,
  workplaceName: f.workplaceName || null,
  homeAddress: f.homeAddress || null,
  homeAddressDetail: f.homeAddressDetail || null,
  drivingType: f.drivingType || null,
  memo: f.memo || null,
});
/** 오늘 상담 카드의 [고객 등록]이 넘긴 이름·연락처(라우터 상태라 주소에 남지 않는다) */
export type CustomerPrefill = { name?: string; phone?: string | null };
const prefillOf = (state: unknown): Partial<Form> => {
  const p = (state as { prefill?: CustomerPrefill } | null)?.prefill;
  if (!p) return {};
  return { name: (p.name ?? '').slice(0, 50), phone: formatPhoneInput(p.phone ?? '') };
};

/** 고객 등록(/customers/new)·수정(/customers/:id/edit). 검증은 서버와 같은 @yuzu/shared 규칙으로 먼저 */
export function CustomerForm({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const genderLabelId = useId();
  const drivingLabelId = useId();
  const back = id ? `/customers/${id}` : '/customers';
  const dispatch = useAppDispatch();
  const detail = useGetCustomerQuery({ id: id! }, { skip: !id });
  // 주민번호 뒷자리 7자리 전체는 조직이 주민번호 저장을 켰을 때만 이 기기에서 암호화해 저장한다(N1)
  const rrnEnabled = useGetFeaturesQuery().data?.features.customer_rrn_storage === true;
  const [createCustomer] = useCreateCustomerMutation();
  const [updateCustomer] = useUpdateCustomerMutation();
  const [f, setF] = useState<Form>(() => (id ? EMPTY : { ...EMPTY, ...prefillOf(location.state) }));
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [dupes, setDupes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  // 새 고객의 id 는 폼을 열 때 정한다. 응답을 잃고 다시 눌러도 같은 id 라 서버가 첫 결과를 돌려준다(I-5)
  const [createId] = useState(newCustomerId);
  useEffect(() => {
    if (detail.data) setF(fromDetail(detail.data));
  }, [detail.data]);
  const set =
    <K extends keyof Form>(k: K) =>
    (v: Form[K]) =>
      setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: FormEvent, allowDuplicate = false) => {
    e.preventDefault();
    const v = validateCustomerInput(toFields(f));
    if (!v.ok) {
      setErrors(Object.fromEntries(v.errors.map((x) => [x.field === 'rrnBack1' ? 'rrnBack' : x.field, x.message])));
      return;
    }
    if (f.rrnBack.length > 1 && f.rrnBack.length < 7) {
      setErrors({ rrnBack: '주민번호 뒷자리는 7자리를 모두 넣거나 첫 숫자만 넣어 주세요.' });
      return;
    }
    setErrors({});
    setBusy(true);
    setError(null);
    try {
      const saved = id
        ? await updateCustomer({ id, body: { version: detail.data!.version, fields: toFields(f) } }).unwrap()
        : await createCustomer({ body: { id: createId, fields: toFields(f), allowDuplicate } }).unwrap();
      if (rrnEnabled && f.rrnFront6.length === 6 && f.rrnBack.length === 7) {
        try {
          await dispatch(writeRrn(saved.id, saved.ownerUserId, saved.version, `${f.rrnFront6}-${f.rrnBack}`));
        } catch {
          // 고객은 저장됐다. 전체 주민번호만 못 넣었으니 수정 화면에서 다시 넣게 한다
          setError(
            '고객은 저장했지만 주민번호 전체는 이 기기 키로 저장하지 못했습니다. 고객 수정에서 다시 입력해 주세요.',
          );
          return;
        }
      }
      navigate(`/customers/${saved.id}`, { replace: true });
    } catch (err) {
      const e = errorOf(err);
      const dupeIds = (e.body as { duplicateIds?: string[] } | null)?.duplicateIds;
      if (e.status === 409 && dupeIds) setDupes(dupeIds);
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (id && !detail.data && !detail.isError) return <p role="status">불러오는 중…</p>;
  if (id && detail.isError)
    return (
      <InlineNotice role="alert" tone="danger">
        {errorOf(detail.error).message}
      </InlineNotice>
    );

  const derived = deriveFromRrn(f.rrnFront6, f.rrnBack.charAt(0));
  const gender = derived?.gender ?? (f.gender || null);

  return (
    // 시안 08 고객 등록-03: 파란 기본 정보 카드 + 직업과 주소 + 메모, 아래 오른쪽에 취소·등록
    <div className={styles.screen} data-control-look="soft">
      <Link to={back} className={page.backLink}>
        <ChevronLeftIcon aria-hidden="true" />
        {id ? '고객 상세' : '고객 목록'}
      </Link>
      <PageHeader title={id ? '고객 정보 수정' : '고객 등록'} />
      <form className={styles.formStack} onSubmit={(e) => void submit(e)} noValidate>
        <Panel tone="brand" title="기본 정보">
          <div className={styles.form}>
            <TextField
              label="이름"
              required
              maxLength={50}
              placeholder="이름을 입력해 주세요"
              value={f.name}
              error={errors.name}
              onChange={(e) => set('name')(e.target.value)}
            />
            <TextField
              label="휴대폰 번호"
              type="tel"
              inputMode="tel"
              placeholder="010-0000-0000"
              value={f.phone}
              error={errors.phone}
              onChange={(e) => set('phone')(formatPhoneInput(e.target.value))}
            />
            <RrnInput
              key={detail.data?.id ?? 'new'}
              label="주민번호"
              analyze={analyze}
              defaultFront6={f.rrnFront6}
              defaultBack7={f.rrnBack}
              error={errors.rrnFront6 ?? errors.rrnBack}
              help={
                rrnEnabled
                  ? '7자리 전체는 이 기기에서 암호화해 저장합니다'
                  : '첫 숫자만 저장합니다(조직 설정에서 주민번호 저장을 켜면 전체를 암호화해 저장)'
              }
              onChange={(v) => setF((x) => ({ ...x, rrnFront6: v.front6, rrnBack: v.back7 }))}
            />
            <Field
              label="성별"
              labelAs="span"
              labelId={genderLabelId}
              help={derived ? '주민번호로 정했어요' : undefined}
              error={errors.gender}
            >
              {(ctrl) => (
                // 주민번호가 유효하면 그 값으로 고정한다(고를 수 없게 막고 이유를 적는다)
                <ToggleBadgeGroup
                  aria-labelledby={genderLabelId}
                  aria-describedby={ctrl['aria-describedby']}
                  disabled={Boolean(derived)}
                  value={gender}
                  onChange={set('gender')}
                  options={[
                    { value: 'M', label: '남성' },
                    { value: 'F', label: '여성' },
                  ]}
                />
              )}
            </Field>
          </div>
        </Panel>
        <Panel title="직업과 주소">
          <div className={styles.form}>
            <TextField
              label="직업"
              placeholder="직업을 입력하세요"
              value={f.jobText}
              onChange={(e) => set('jobText')(e.target.value)}
            />
            <TextField
              label="직장명"
              placeholder="직장 이름을 입력하세요"
              value={f.workplaceName}
              onChange={(e) => set('workplaceName')(e.target.value)}
            />
            <TextField
              label="집 주소"
              placeholder="주소를 입력하세요"
              value={f.homeAddress}
              onChange={(e) => set('homeAddress')(e.target.value)}
            />
            <TextField
              label="상세 주소"
              placeholder="동·호수를 입력하세요"
              value={f.homeAddressDetail}
              onChange={(e) => set('homeAddressDetail')(e.target.value)}
            />
            <Field label="운전 여부" labelAs="span" labelId={drivingLabelId} className={styles.wide}>
              {() => (
                <ToggleBadgeGroup
                  aria-labelledby={drivingLabelId}
                  value={f.drivingType || null}
                  onChange={set('drivingType')}
                  options={DRIVING_TYPES.map((t) => ({ value: t, label: DRIVING_TYPE_LABELS[t] }))}
                />
              )}
            </Field>
          </div>
        </Panel>
        <Panel title="메모">
          <Textarea
            label="메모"
            hideLabel
            maxLength={4000}
            rows={2}
            placeholder="고객에 대해 기억할 내용을 적어 주세요"
            value={f.memo}
            error={errors.memo}
            help="진료 내용 같은 민감한 내용은 고객 상세의 진료 메모에 적어 주세요"
            onChange={(e) => set('memo')(e.target.value)}
          />
        </Panel>
        {dupes ? (
          <InlineNotice tone="warning" role="alert">
            이름·연락처가 같은 고객이 이미 {dupes.length}명 있습니다.{' '}
            <a
              href={`/customers/${dupes[0]}`}
              onClick={(e) => (e.preventDefault(), navigate(`/customers/${dupes[0]}`))}
            >
              기존 고객 보기
            </a>
          </InlineNotice>
        ) : null}
        {error ? (
          <InlineNotice role="alert" tone="danger">
            {error}
          </InlineNotice>
        ) : null}
        <div className={styles.actions}>
          <Button type="button" variant="secondary" size="lg" onClick={() => navigate(back)}>
            취소
          </Button>
          {dupes && !id ? (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={(e) => void submit(e as unknown as FormEvent, true)}
            >
              그래도 새로 등록
            </Button>
          ) : null}
          <Button type="submit" size="lg" className={styles.submit} disabled={busy}>
            {busy ? '저장 중…' : id ? '저장' : '등록'}
          </Button>
        </div>
      </form>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { validateCustomerInput } from '@bozone/shared';
import { Button, Checkbox, Notice, RadioGroup, TextField, Textarea } from '@bozone/ui';
import { errorOf } from '../../../platform/api/errors';
import { useAppDispatch } from '../../../state/store';
import {
  newCustomerId,
  useCreateCustomerMutation,
  useGetCustomerQuery,
  useGetFeaturesQuery,
  useUpdateCustomerMutation,
} from '../api';
import { writeSensitive } from '../flows';
import { formatPhoneInput } from '../model/phone';
import type { CustomerDetail, CustomerFields } from '../model/types';
import styles from './customers.module.css';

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
  isDriver: boolean;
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
  isDriver: false,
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
  isDriver: c.isDriver === true,
});
const toFields = (f: Form): CustomerFields => ({
  name: f.name,
  phone: f.phone || null,
  // 생년월일 칸은 없앴다(주민번호 앞자리로 서버가 정한다). 주민번호가 없을 때만 예전에 넣어 둔 값을 그대로 보낸다
  birthDate: f.rrnFront6 ? null : f.birthDate || null,
  gender: f.gender || null,
  rrnFront6: f.rrnFront6 || null,
  // 평문 열에는 뒷자리 첫 숫자까지만 둔다(나머지는 아래에서 암호화)
  rrnBack1: f.rrnBack.charAt(0) || null,
  jobText: f.jobText || null,
  workplaceName: f.workplaceName || null,
  homeAddress: f.homeAddress || null,
  homeAddressDetail: f.homeAddressDetail || null,
  isDriver: f.isDriver,
  memo: f.memo || null,
});

/** 고객 등록(/customers/new)·수정(/customers/:id/edit). 검증은 서버와 같은 @bozone/shared 규칙으로 먼저 */
export function CustomerForm({ id }: { id?: string }) {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const detail = useGetCustomerQuery({ id: id! }, { skip: !id });
  // 주민번호 뒷자리 7자리 전체는 조직이 주민번호 저장을 켰을 때만 이 기기에서 암호화해 저장한다(N1)
  const rrnEnabled = useGetFeaturesQuery().data?.features.customer_rrn_storage === true;
  const [createCustomer] = useCreateCustomerMutation();
  const [updateCustomer] = useUpdateCustomerMutation();
  const [f, setF] = useState<Form>(EMPTY);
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
          await dispatch(
            writeSensitive(saved.id, saved.ownerUserId, saved.version, { rrn: `${f.rrnFront6}-${f.rrnBack}` }),
          );
        } catch {
          // 고객은 저장됐다. 전체 주민번호만 못 넣었으니 상세 화면의 암호화 칸에서 다시 넣게 한다
          setError(
            '고객은 저장했지만 주민번호 전체는 이 기기 키로 저장하지 못했습니다. 상세 화면에서 다시 입력해 주세요.',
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
      <Notice role="alert" tone="danger">
        {errorOf(detail.error).message}
      </Notice>
    );

  return (
    <>
      <h1 className={styles.title}>{id ? '고객 정보 수정' : '고객 등록'}</h1>
      <form className={styles.stack} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="이름"
          required
          maxLength={50}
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
        <div className={styles.pair}>
          <TextField
            label="주민번호 앞자리"
            inputMode="numeric"
            maxLength={6}
            value={f.rrnFront6}
            error={errors.rrnFront6}
            onChange={(e) => set('rrnFront6')(e.target.value.replace(/\D/g, ''))}
          />
          <TextField
            label="주민번호 뒷자리"
            inputMode="numeric"
            maxLength={7}
            autoComplete="off"
            help={
              rrnEnabled
                ? '7자리 전체는 이 기기에서 암호화해 저장합니다'
                : '첫 숫자만 저장합니다(조직 설정에서 주민번호 저장을 켜면 전체를 암호화해 저장)'
            }
            value={f.rrnBack}
            error={errors.rrnBack}
            onChange={(e) => set('rrnBack')(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <RadioGroup
          legend="성별"
          value={f.gender || undefined}
          onValueChange={(v) => set('gender')(v as 'M' | 'F')}
          options={[
            { value: 'M', label: '남' },
            { value: 'F', label: '여' },
          ]}
          invalid={Boolean(errors.gender)}
        />
        {errors.gender ? <p className={styles.error}>{errors.gender}</p> : null}
        <TextField label="직업" value={f.jobText} onChange={(e) => set('jobText')(e.target.value)} />
        <TextField label="직장명" value={f.workplaceName} onChange={(e) => set('workplaceName')(e.target.value)} />
        <TextField label="집 주소" value={f.homeAddress} onChange={(e) => set('homeAddress')(e.target.value)} />
        <TextField
          label="상세 주소"
          value={f.homeAddressDetail}
          onChange={(e) => set('homeAddressDetail')(e.target.value)}
        />
        <Checkbox label="운전을 합니다" checked={f.isDriver} onCheckedChange={set('isDriver')} />
        <Textarea
          label="메모"
          help="진료 내용 등 민감한 내용은 상세 화면의 '진료 메모(암호화)'에 적어 주세요"
          maxLength={4000}
          value={f.memo}
          error={errors.memo}
          onChange={(e) => set('memo')(e.target.value)}
        />
        {dupes ? (
          <Notice tone="warning" role="alert">
            이름·연락처가 같은 고객이 이미 {dupes.length}명 있습니다.{' '}
            <a
              href={`/customers/${dupes[0]}`}
              onClick={(e) => (e.preventDefault(), navigate(`/customers/${dupes[0]}`))}
            >
              기존 고객 보기
            </a>
          </Notice>
        ) : null}
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <Button type="submit" block size="lg" loading={busy}>
          {id ? '저장' : '등록'}
        </Button>
        {dupes && !id ? (
          <Button variant="secondary" block onClick={(e) => void submit(e as unknown as FormEvent, true)}>
            그래도 새로 등록
          </Button>
        ) : null}
      </form>
    </>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { validateCustomerInput } from '@bozone/shared';
import { Button, Checkbox, Notice, RadioGroup, TextField, Textarea } from '@bozone/ui';
import { errorOf } from '../../../platform/api/errors';
import { newCustomerId, useCreateCustomerMutation, useGetCustomerQuery, useUpdateCustomerMutation } from '../api';
import type { CustomerDetail, CustomerFields } from '../model/types';
import styles from './customers.module.css';

type Form = Record<
  | 'name'
  | 'phone'
  | 'birthDate'
  | 'rrnFront6'
  | 'rrnBack1'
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
  rrnBack1: '',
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
  phone: c.phone ?? '',
  birthDate: c.birthDate ?? '',
  rrnFront6: c.rrnMasked.slice(0, 6),
  rrnBack1: c.rrnMasked.charAt(7),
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
  birthDate: f.birthDate || null,
  gender: f.gender || null,
  rrnFront6: f.rrnFront6 || null,
  rrnBack1: f.rrnBack1 || null,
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
  const detail = useGetCustomerQuery({ id: id! }, { skip: !id });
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
      setErrors(Object.fromEntries(v.errors.map((x) => [x.field, x.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    setError(null);
    try {
      const saved = id
        ? await updateCustomer({ id, body: { version: detail.data!.version, fields: toFields(f) } }).unwrap()
        : await createCustomer({ body: { id: createId, fields: toFields(f), allowDuplicate } }).unwrap();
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
          label="전화번호"
          type="tel"
          inputMode="tel"
          value={f.phone}
          error={errors.phone}
          onChange={(e) => set('phone')(e.target.value)}
        />
        <div className={styles.pair}>
          <TextField
            label="주민번호 앞 6자리"
            inputMode="numeric"
            maxLength={6}
            value={f.rrnFront6}
            error={errors.rrnFront6}
            onChange={(e) => set('rrnFront6')(e.target.value.replace(/\D/g, ''))}
          />
          <TextField
            label="뒷자리 첫 숫자"
            inputMode="numeric"
            maxLength={1}
            help="나머지 6자리는 저장하지 않습니다"
            value={f.rrnBack1}
            error={errors.rrnBack1}
            onChange={(e) => set('rrnBack1')(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <TextField
          label="생년월일"
          type="date"
          value={f.birthDate}
          error={errors.birthDate}
          help="주민번호를 넣으면 비워 둬도 됩니다"
          onChange={(e) => set('birthDate')(e.target.value)}
        />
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

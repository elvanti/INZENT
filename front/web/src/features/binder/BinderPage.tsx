import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { createBinderState, togglePageExcluded, type BinderTemplateKey } from '@bozone/shared';
import { Button, Notice, PageHeader, Panel, Select, TextField, useToast } from '@bozone/ui';
import page from '@bozone/ui/styles/page.module.css';
import { operationError } from '../../platform/api/operationError';
import { selectActiveMembership, selectSession } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import { useGetCustomerQuery, useListCustomersQuery } from '../customers';
import { useGetMeQuery, useUpdateMyProfileMutation } from './api';
import { printBinder, readImageDataUrl } from './browser';
import { BinderSheet } from './components/BinderSheet';
import styles from './components/binder.module.css';
import {
  autoFields,
  isTemplateKey,
  PET_PHOTO_MAX_BYTES,
  PET_PHOTO_TYPES,
  PET_TEXT_MAX,
  templateOptions,
  untype,
  type BinderField,
  type BinderFields,
} from './model';

const LABELS: Record<BinderField, string> = {
  customerName: '고객 이름',
  plannerName: '담당 설계사',
  phone: '설계사 연락처',
  faxOrEmail: '팩스 또는 이메일',
  companyName: '소속',
};

/** 증권 바인더 속지: 고객을 고르면 고객·설계사 정보가 채워지고, 미리보고 인쇄한다(?customer=<id> 로 바로 열 수 있다) */
export function BinderPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customer');
  const sessionMe = useAppSelector(selectSession).me?.user ?? null;
  const membership = useAppSelector(selectActiveMembership);
  const me = useGetMeQuery().data?.user ?? sessionMe;
  const customer = useGetCustomerQuery({ id: customerId ?? '' }, { skip: !customerId });
  const [q, setQ] = useState('');
  const found = useListCustomersQuery({ q, sort: 'name', limit: 5, offset: 0 }, { skip: q.trim().length === 0 });
  const [saveProfile, saving] = useUpdateMyProfileMutation();
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [template, setTemplate] = useState<BinderTemplateKey>('family');
  const [excluded, setExcluded] = useState<number[]>([]);
  // 손댄 칸만 따로 둔다(나머지는 고객·설계사 정보가 바뀌면 따라 바뀐다)
  const [typed, setTyped] = useState<Partial<BinderFields>>({});
  // 펫 정보 카드: 미리보기 안에서 바로 고친다
  const [petInfo, setPetInfo] = useState<Record<string, string>>({});
  const [petPhoto, setPetPhoto] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const auto = autoFields(customer.data?.name ?? null, me, membership);
  const fields: BinderFields = { ...auto, ...typed };
  // fields 는 매번 새 객체라 값으로 비교한다(검색어만 바뀔 때 속지를 다시 그리지 않게)
  const fieldsKey = JSON.stringify(fields);
  const state = useMemo(
    () => ({
      ...createBinderState(template),
      ...(JSON.parse(fieldsKey) as BinderFields),
      excludedPages: excluded,
      petInfo,
      petPhoto,
    }),
    [template, excluded, fieldsKey, petInfo, petPhoto],
  );

  const pickPhoto = async (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return;
    if (!(PET_PHOTO_TYPES as readonly string[]).includes(file.type) || file.size > PET_PHOTO_MAX_BYTES)
      return setPhotoError('사진은 JPG·PNG·WEBP·GIF, 3.5MB 이하만 넣을 수 있습니다.');
    try {
      setPetPhoto(await readImageDataUrl(file));
    } catch {
      setPhotoError('사진을 읽지 못했습니다. 다른 사진을 골라 주세요.');
    }
  };

  const pickCustomer = (id: string) => {
    setQ('');
    setTyped((t) => untype(t, 'customerName'));
    setParams({ customer: id }, { replace: true });
  };
  const savedPhone = me?.phone ?? '';
  const savePhone = async () => {
    setPhoneError(null);
    try {
      await saveProfile({ body: { phone: fields.phone.trim() || null } }).unwrap();
      setTyped((t) => untype(t, 'phone'));
      toast.show({ tone: 'success', title: '내 연락처로 저장했습니다. 다음 속지부터 자동으로 들어갑니다.' });
    } catch (e) {
      setPhoneError(operationError(e));
    }
  };

  return (
    <>
      <PageHeader
        title="증권 바인더 속지"
        description="고객을 고르면 고객 이름과 담당 설계사 정보가 자동으로 들어갑니다. 칸을 고쳐 쓸 수도 있습니다."
        actions={<Button onClick={printBinder}>인쇄</Button>}
      />
      <div className={page.stack}>
        <Panel title="고객">
          {customerId && customer.data ? (
            <div className={styles.actions}>
              <span>{customer.data.name}</span>
              <Button variant="ghost" onClick={() => setParams({}, { replace: true })}>
                다른 고객
              </Button>
            </div>
          ) : customerId && customer.isError ? (
            <Notice tone="warning">고객 정보를 불러오지 못했습니다. 다시 골라 주세요.</Notice>
          ) : null}
          {!customerId || customer.isError ? (
            <>
              <TextField label="고객 찾기" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
              {found.data && q ? (
                <ul className={page.list} aria-label="고객 검색 결과">
                  {found.data.items.map((c) => (
                    <li key={c.id}>
                      <Button variant="secondary" block onClick={() => pickCustomer(c.id)}>
                        {c.name}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </Panel>

        <Panel title="속지 내용">
          <Select
            label="템플릿"
            options={templateOptions}
            value={template}
            onValueChange={(v) => {
              if (v === template || !isTemplateKey(v)) return;
              setTemplate(v);
              setExcluded([]); // 페이지 번호는 템플릿마다 다르다
            }}
          />
          <div className={styles.fields}>
            {(Object.keys(LABELS) as BinderField[]).map((k) => (
              <TextField
                key={k}
                label={LABELS[k]}
                value={fields[k]}
                maxLength={k === 'faxOrEmail' ? 80 : k === 'companyName' ? 60 : 40}
                error={k === 'phone' ? (phoneError ?? undefined) : undefined}
                onChange={(e) => setTyped((t) => ({ ...t, [k]: e.target.value }))}
              />
            ))}
          </div>
          {fields.phone.trim() !== savedPhone ? (
            <div className={styles.actions}>
              <Button variant="secondary" loading={saving.isLoading} onClick={() => void savePhone()}>
                연락처를 내 정보로 저장
              </Button>
              <span className={page.hint}>저장하면 다음 속지부터 자동으로 들어갑니다.</span>
            </div>
          ) : null}
        </Panel>

        <Panel title="미리보기">
          <p className={page.hint}>
            페이지 위 단추로 인쇄에서 뺄 페이지를 고를 수 있습니다.
            {template === 'pet'
              ? ' 반려동물 정보와 메모는 속지에서 바로 적고, 사진 자리를 누르면 사진을 넣습니다.'
              : ''}
          </p>
          {template === 'pet' ? (
            <>
              <input
                ref={photoInput}
                type="file"
                accept={PET_PHOTO_TYPES.join(',')}
                hidden
                aria-label="반려동물 사진"
                onChange={(e) => {
                  void pickPhoto(e.target.files?.[0]);
                  e.target.value = ''; // 같은 사진을 다시 골라도 바뀌게
                }}
              />
              <div className={styles.actions}>
                <Button variant="secondary" onClick={() => photoInput.current?.click()}>
                  {petPhoto ? '사진 바꾸기' : '사진 넣기'}
                </Button>
                {petPhoto ? (
                  <Button variant="ghost" onClick={() => setPetPhoto('')}>
                    사진 빼기
                  </Button>
                ) : null}
              </div>
              {photoError ? <Notice tone="warning">{photoError}</Notice> : null}
            </>
          ) : null}
          <div className={styles.preview}>
            <BinderSheet
              state={state}
              onToggleExclude={(i) => setExcluded(togglePageExcluded(state, i).excludedPages)}
              onPetInput={(k, v) => setPetInfo((p) => ({ ...p, [k]: v.slice(0, PET_TEXT_MAX) }))}
              onPickPhoto={() => photoInput.current?.click()}
            />
          </div>
        </Panel>
      </div>
      {createPortal(
        <div className={styles.printCopy}>
          <BinderSheet state={state} print />
        </div>,
        document.body,
      )}
    </>
  );
}

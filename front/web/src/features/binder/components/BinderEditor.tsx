import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createBinderState, togglePageExcluded, type BinderTemplateKey } from '@inzent/shared';
import { Button, Notice, Panel, Select, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { operationError } from '../../../platform/api/operationError';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { useGetMeQuery, useUpdateMyProfileMutation } from '../api';
import { printBinder, readImageDataUrl } from '../browser';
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
} from '../model';
import { BinderSheet } from './BinderSheet';
import styles from './binder.module.css';

const LABELS: Record<BinderField, string> = {
  customerName: '고객 이름',
  plannerName: '담당 설계사',
  phone: '설계사 연락처',
  faxOrEmail: '팩스 또는 이메일',
  companyName: '소속',
};

/** 속지 칸·미리보기·인쇄. 고객 이름은 부르는 쪽이 정한다(바인더 화면의 고객 찾기, 고객 상세 탭) */
export function BinderEditor({ customerName }: { customerName: string | null }) {
  const toast = useToast();
  const sessionMe = useAppSelector(selectSession).me?.user ?? null;
  const membership = useAppSelector(selectActiveMembership);
  const me = useGetMeQuery().data?.user ?? sessionMe;
  const [saveProfile, saving] = useUpdateMyProfileMutation();
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [template, setTemplate] = useState<BinderTemplateKey>('family');
  const [excluded, setExcluded] = useState<number[]>([]);
  // 손댄 칸만 따로 둔다(나머지는 고객·설계사 정보가 바뀌면 따라 바뀐다)
  const [typed, setTyped] = useState<Partial<BinderFields>>({});
  // 고객을 바꾸면 손으로 고친 고객 이름은 버린다(새 고객 이름이 들어가게)
  const [nameFor, setNameFor] = useState(customerName);
  if (nameFor !== customerName) {
    setNameFor(customerName);
    setTyped((t) => untype(t, 'customerName'));
  }
  // 펫 정보 카드: 미리보기 안에서 바로 고친다
  const [petInfo, setPetInfo] = useState<Record<string, string>>({});
  const [petPhoto, setPetPhoto] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const auto = autoFields(customerName, me, membership);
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

      <Panel title="미리보기" actions={<Button onClick={printBinder}>인쇄</Button>}>
        <p className={page.hint}>
          페이지 위 단추로 인쇄에서 뺄 페이지를 고를 수 있습니다.
          {template === 'pet' ? ' 반려동물 정보와 메모는 속지에서 바로 적고, 사진 자리를 누르면 사진을 넣습니다.' : ''}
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
      {createPortal(
        <div className={styles.printCopy}>
          <BinderSheet state={state} print />
        </div>,
        document.body,
      )}
    </>
  );
}

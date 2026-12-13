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
  bindProfile,
  isTemplateKey,
  PET_PHOTO_MAX_BYTES,
  PET_PHOTO_TYPES,
  PET_TEXT_MAX,
  plannerProfile,
  profileGaps,
  templateOptions,
  type BinderField,
  type ProfileGap,
} from '../model';
import { BinderSheet } from './BinderSheet';
import styles from './binder.module.css';

const LABELS: Record<BinderField, string> = {
  customerName: '고객',
  plannerName: '담당 설계사',
  phone: '연락처',
  faxOrEmail: '이메일',
  companyName: '소속',
};
const GAP_LABELS: Record<ProfileGap, string> = { name: '이름', phone: '연락처', email: '이메일' };

/**
 * 속지 미리보기·인쇄. 속지 글자는 손으로 적지 않고 고객과 내 프로필에서만 온다.
 * 고객 이름은 부르는 쪽이 정한다(바인더 화면의 고객 찾기, 고객 상세 탭).
 */
export function BinderEditor({ customerName }: { customerName: string | null }) {
  const sessionMe = useAppSelector(selectSession).me?.user ?? null;
  const membership = useAppSelector(selectActiveMembership);
  const me = useGetMeQuery().data?.user ?? sessionMe;
  const profile = plannerProfile(me, membership);
  const gaps = profileGaps(profile);
  const fields = bindProfile(customerName, profile);

  const [template, setTemplate] = useState<BinderTemplateKey>('family');
  const [excluded, setExcluded] = useState<number[]>([]);
  // 펫 정보 카드: 미리보기 안에서 바로 고친다
  const [petInfo, setPetInfo] = useState<Record<string, string>>({});
  const [petPhoto, setPetPhoto] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  // fields 는 매번 새 객체라 값으로 비교한다(검색어만 바뀔 때 속지를 다시 그리지 않게)
  const fieldsKey = JSON.stringify(fields);
  const state = useMemo(
    () => ({
      ...createBinderState(template),
      ...(JSON.parse(fieldsKey) as typeof fields),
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
        <dl className={page.dl} aria-label="속지에 들어가는 내용">
          {(Object.keys(LABELS) as BinderField[]).map((k) => (
            <div key={k}>
              <dt>{LABELS[k]}</dt>
              <dd>
                {fields[k] || (
                  <span className={page.hint}>{k === 'customerName' ? '고객을 고르면 들어갑니다' : '비어 있음'}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className={page.hint}>설계사 칸은 내 정보(이름·연락처·이메일·소속)에서 자동으로 들어갑니다.</p>
        {gaps.length ? (
          <Notice tone="warning">
            내 정보에 비어 있는 항목({gaps.map((g) => GAP_LABELS[g]).join('·')})은 속지에서도 빈 칸으로 나갑니다.
            {gaps.includes('phone') ? ' 아래에서 연락처를 넣으면 바로 반영됩니다.' : ''}
            {gaps.includes('name') || gaps.includes('email') ? ' 이름·이메일은 가입 정보에서 옵니다.' : ''}
          </Notice>
        ) : null}
        <MyPhone saved={profile.phone} />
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

/** 내 정보의 연락처 넣기·바꾸기. 속지 칸이 아니라 프로필을 고친다(다른 속지에도 같이 들어간다) */
function MyPhone({ saved }: { saved: string }) {
  const toast = useToast();
  const [saveProfile, saving] = useUpdateMyProfileMutation();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verb = saved ? '바꾸기' : '넣기';

  if (draft === null)
    return (
      <div className={styles.actions}>
        <Button variant={saved ? 'ghost' : 'secondary'} onClick={() => setDraft(saved)}>
          내 연락처 {verb}
        </Button>
      </div>
    );
  const save = async () => {
    setError(null);
    try {
      await saveProfile({ body: { phone: draft.trim() || null } }).unwrap();
      setDraft(null);
      toast.show({ tone: 'success', title: '내 연락처를 저장했습니다. 속지에 바로 들어갑니다.' });
    } catch (e) {
      setError(operationError(e));
    }
  };
  return (
    <section className={styles.actions} aria-label="내 정보 연락처 고치기">
      <TextField
        label="내 연락처"
        value={draft}
        maxLength={40}
        inputMode="tel"
        error={error ?? undefined}
        // 저장 응답을 기다리는 동안은 고치거나 닫지 못한다(늦게 온 성공이 새로 연 편집을 닫지 않게)
        disabled={saving.isLoading}
        onChange={(e) => setDraft(e.target.value)}
      />
      <Button variant="ghost" disabled={saving.isLoading} onClick={() => setDraft(null)}>
        취소
      </Button>
      <Button loading={saving.isLoading} disabled={draft.trim() === saved} onClick={() => void save()}>
        저장
      </Button>
    </section>
  );
}

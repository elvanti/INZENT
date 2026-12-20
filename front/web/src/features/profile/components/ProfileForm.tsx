import { useState, type FormEvent } from 'react';
import { Badge, Button, CloseIcon, InlineNotice, Panel, TextField, Textarea, TrashIcon, UploadIcon } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import {
  useDeletePlannerPhotoMutation,
  usePutPlannerPhotoMutation,
  useUpdatePlannerProfileMutation,
  type GetPlannerProfileApiResponse,
} from '../api';
import { shrinkPhoto } from '../browser';
import { useSameSession } from '../../../state/store';
import { formatPhone } from '../model/format';
import styles from './profile.module.css';

const INTRO_MAX = 60;

/**
 * 기본 정보·전문 분야·주요 약력(참조 시안 "마이페이지"). 저장은 [변경사항 저장] 한 번에, 사진은 고르면 바로 올린다.
 * 이름·이메일은 계정 것이라 여기서는 보여 주기만 한다
 */
export function ProfileForm({ profile }: { profile: GetPlannerProfileApiResponse }) {
  const [f, setF] = useState({
    title: profile.title ?? '',
    phone: formatPhone(profile.phone),
    fax: formatPhone(profile.fax),
    officeAddress: profile.officeAddress ?? '',
    intro: profile.intro ?? '',
  });
  const [specialties, setSpecialties] = useState(profile.specialties);
  const sameSession = useSameSession();
  const [careers, setCareers] = useState(profile.careers);
  const [keyword, setKeyword] = useState('');
  const [year, setYear] = useState('');
  const [career, setCareer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [save, saving] = useUpdatePlannerProfileMutation();
  const [putPhoto, putting] = usePutPlannerPhotoMutation();
  const [dropPhoto, dropping] = useDeletePlannerPhotoMutation();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };

  const addKeyword = () => {
    const k = keyword.trim();
    if (!k || specialties.includes(k) || specialties.length >= 10) return;
    setSpecialties([...specialties, k]);
    setKeyword('');
    setSaved(false);
  };
  const addCareer = () => {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 1950 || y > 2100 || !career.trim()) {
      setError('약력은 연도(4자리)와 내용을 같이 넣어 주세요.');
      return;
    }
    setCareers([...careers, { year: y, text: career.trim() }].sort((a, b) => b.year - a.year));
    setYear('');
    setCareer('');
    setError(null);
    setSaved(false);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await save({
        body: {
          title: f.title,
          phone: f.phone,
          fax: f.fax,
          officeAddress: f.officeAddress,
          intro: f.intro,
          specialties,
          careers,
        },
      }).unwrap();
      setSaved(true);
    } catch (x) {
      setError(errorOf(x).message);
    }
  };
  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const same = sameSession();
      const body = await shrinkPhoto(file);
      // 줄이는 동안 조직을 바꿨으면 새 조직 토큰으로 이전 조직 화면에서 고른 사진을 저장하지 않는다
      if (!same()) return;
      await putPhoto({ body }).unwrap();
    } catch (x) {
      setError(errorOf(x).message);
    }
  };

  return (
    <form className={page.stack} onSubmit={(e) => void submit(e)}>
      <Panel title="기본 정보">
        <div className={page.stack}>
          <div className={styles.photoRow}>
            {profile.photo ? (
              <img className={styles.photo} src={profile.photo} alt="내 사진" />
            ) : (
              <span className={styles.photo} data-empty="" aria-hidden>
                {profile.name.slice(0, 1)}
              </span>
            )}
            <div className={styles.photoTools}>
              <label className={styles.upload}>
                <UploadIcon />
                <span>{profile.photo ? '사진 바꾸기' : '사진 올리기'}</span>
                <input
                  type="file"
                  aria-label="프로필 사진 올리기"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={putting.isLoading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void onPhoto(file);
                  }}
                />
              </label>
              {profile.photo ? (
                <Button
                  type="button"
                  variant="ghost"
                  icon={<TrashIcon />}
                  loading={dropping.isLoading}
                  onClick={() => void dropPhoto()}
                >
                  사진 지우기
                </Button>
              ) : null}
              <p className={page.note}>명함을 받은 사람 누구나 보는 공개 사진입니다(암호화하지 않습니다).</p>
            </div>
          </div>
          <div className={styles.formGrid}>
            <TextField label="이름" value={profile.name} readOnly help="계정 이름입니다." />
            <TextField label="계정 이메일" value={profile.email} readOnly />
            <TextField
              label="나만의 타이틀"
              placeholder="예: 보험심사평가사 1급"
              maxLength={40}
              value={f.title}
              onChange={set('title')}
            />
            <TextField
              label="명함 휴대폰"
              inputMode="tel"
              placeholder="010-0000-0000"
              value={f.phone}
              onChange={set('phone')}
            />
            <TextField
              label="팩스 번호"
              inputMode="tel"
              placeholder="0504-000-0000"
              value={f.fax}
              onChange={set('fax')}
            />
            <TextField
              label="사무실 주소"
              maxLength={200}
              value={f.officeAddress}
              onChange={set('officeAddress')}
              fieldClassName={styles.wide}
            />
            <Textarea
              label="고객용 한 줄 소개"
              maxLength={INTRO_MAX}
              rows={2}
              value={f.intro}
              onChange={set('intro')}
              help={`${f.intro.length} / ${INTRO_MAX}자`}
              fieldClassName={styles.wide}
            />
          </div>
        </div>
      </Panel>

      <Panel title="전문 분야">
        <div className={page.stack}>
          {specialties.length ? (
            <ul className={styles.chips} aria-label="전문 분야 목록">
              {specialties.map((s) => (
                <li key={s}>
                  <Badge tone="info">{s}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    icon={<CloseIcon />}
                    aria-label={`${s} 빼기`}
                    onClick={() => {
                      setSpecialties(specialties.filter((x) => x !== s));
                      setSaved(false);
                    }}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className={page.muted}>등록한 전문 분야가 없습니다.</p>
          )}
          <div className={styles.addRow}>
            <TextField
              label="분야 키워드"
              placeholder="예: 은퇴설계, 실손 청구"
              maxLength={20}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addKeyword();
                }
              }}
            />
            <Button type="button" variant="secondary" disabled={specialties.length >= 10} onClick={addKeyword}>
              추가
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="주요 약력">
        <div className={page.stack}>
          {careers.length ? (
            <ol className={styles.timeline} aria-label="약력 목록">
              {careers.map((c, i) => (
                <li key={`${c.year}-${i}`}>
                  <span className={styles.year}>{c.year}</span>
                  <span>{c.text}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    icon={<TrashIcon />}
                    aria-label={`${c.year} ${c.text} 빼기`}
                    onClick={() => {
                      setCareers(careers.filter((_, j) => j !== i));
                      setSaved(false);
                    }}
                  />
                </li>
              ))}
            </ol>
          ) : (
            <p className={page.muted}>등록한 약력이 없습니다.</p>
          )}
          <div className={styles.addRow}>
            <TextField
              label="연도"
              inputMode="numeric"
              placeholder="2024"
              maxLength={4}
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))}
              fieldClassName={styles.yearField}
            />
            <TextField
              label="약력 내용"
              placeholder="예: MDRT 달성"
              maxLength={80}
              value={career}
              onChange={(e) => setCareer(e.target.value)}
            />
            <Button type="button" variant="secondary" onClick={addCareer}>
              추가
            </Button>
          </div>
        </div>
      </Panel>

      {error ? (
        <InlineNotice role="alert" tone="danger">
          {error}
        </InlineNotice>
      ) : null}
      {saved ? (
        <InlineNotice role="status" tone="success">
          저장했습니다. 명함에도 바로 보입니다.
        </InlineNotice>
      ) : null}
      <div className={styles.saveBar}>
        <Button type="submit" size="lg" loading={saving.isLoading}>
          변경사항 저장
        </Button>
      </div>
    </form>
  );
}

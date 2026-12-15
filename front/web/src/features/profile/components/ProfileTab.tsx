import { useState } from 'react';
import { Button, InlineNotice, LinkShare, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { preloadKakao, shareLinkToKakao } from '../../../platform/kakao';
import { useGetPlannerProfileQuery, useSetPlannerCardMutation, type GetPlannerProfileApiResponse } from '../api';
import { cardUrl } from '../browser';
import { BusinessCard } from './BusinessCard';
import { InsurerCodes } from './InsurerCodes';
import { ProfileForm } from './ProfileForm';
import styles from './profile.module.css';

/** 내 명함: 미리보기와 공개 링크(켜기·새로 만들기·끄기, 카톡·문자·복사로 보내기) */
function CardPanel({ profile }: { profile: GetPlannerProfileApiResponse }) {
  const [setCard, setting] = useSetPlannerCardMutation();
  const [error, setError] = useState<string | null>(null);
  const toggle = async (enabled: boolean) => {
    setError(null);
    try {
      await setCard({ body: { enabled } }).unwrap();
      if (enabled) preloadKakao();
    } catch (x) {
      setError(errorOf(x).message);
    }
  };
  const link = profile.cardSlug ? cardUrl(profile.cardSlug) : null;
  return (
    <Panel title="내 명함">
      <div className={styles.cardLayout}>
        <BusinessCard card={profile} />
        <div className={page.stack}>
          {link ? (
            <>
              <p className={page.note}>
                명함이 공개되어 있습니다. 링크를 받은 사람은 로그인 없이 위 명함을 봅니다(보험사 사번은 나오지
                않습니다).
              </p>
              <LinkShare
                link={link}
                title="내 명함"
                message={`${profile.name} 보험설계사의 모바일 명함입니다.\n${link}`}
                sendKakao={() =>
                  shareLinkToKakao({
                    link,
                    title: `${profile.name} 보험설계사 명함`,
                    description: '연락처와 전문 분야를 확인해 보세요.',
                  })
                }
              />
              <div className={page.pager}>
                <Button variant="secondary" loading={setting.isLoading} onClick={() => void toggle(true)}>
                  새 링크 만들기
                </Button>
                <Button variant="ghost" loading={setting.isLoading} onClick={() => void toggle(false)}>
                  명함 닫기
                </Button>
              </div>
              <p className={page.note}>새 링크를 만들거나 닫으면 이전 링크는 더 열리지 않습니다.</p>
            </>
          ) : (
            <>
              <p className={page.note}>
                명함을 공개하면 링크로 고객에게 보낼 수 있습니다. 사진·연락처·전문 분야·약력이 보입니다.
              </p>
              <div>
                <Button loading={setting.isLoading} onClick={() => void toggle(true)}>
                  명함 링크 만들기
                </Button>
              </div>
            </>
          )}
          {error ? (
            <InlineNotice role="alert" tone="danger">
              {error}
            </InlineNotice>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

/** 내 페이지 > 프로필·명함(0079): 명함 미리보기·공개, 기본 정보·전문 분야·약력, 보험사별 사번 */
export function ProfileTab() {
  const q = useGetPlannerProfileQuery();
  if (q.isError)
    return (
      <InlineNotice role="alert" tone="danger">
        {errorOf(q.error).message}
      </InlineNotice>
    );
  if (!q.data)
    return (
      <p role="status" className={page.note}>
        불러오는 중…
      </p>
    );
  return (
    <div className={page.stack}>
      <CardPanel profile={q.data} />
      <ProfileForm profile={q.data} />
      <InsurerCodes codes={q.data.insurerCodes} />
    </div>
  );
}

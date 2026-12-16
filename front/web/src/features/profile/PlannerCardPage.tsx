import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { BrandMark, InlineNotice } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import type { PlannerCard } from './api';
import { BusinessCard } from './components/BusinessCard';
import styles from './components/profile.module.css';
import { fetchPlannerCard } from './publicApi';

/** 공개 모바일 명함(/card/:slug, 로그인 없음). 설계사가 닫거나 새 링크를 만들면 404 */
export function PlannerCardPage() {
  const { slug = '' } = useParams();
  return <PublicCard key={slug} slug={slug} />;
}

function PublicCard({ slug }: { slug: string }) {
  const [card, setCard] = useState<PlannerCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchPlannerCard(slug).then(
      (c) => live && setCard(c),
      (e: unknown) => live && setError(errorOf(e).message),
    );
    return () => {
      live = false;
    };
  }, [slug]);
  return (
    <main className={styles.publicPage}>
      {/* 같은 사진을 흐리게 깐 배경(참조 시안: Apple Invites) */}
      {card?.photo ? <img className={styles.backdrop} src={card.photo} alt="" aria-hidden /> : null}
      {card ? (
        <BusinessCard card={card} />
      ) : error ? (
        <InlineNotice role="alert" tone="danger">
          {error}
        </InlineNotice>
      ) : (
        <p role="status" className={page.note}>
          불러오는 중…
        </p>
      )}
      <footer className={styles.publicFoot}>
        <BrandMark size={20} />
        <span>INZENT</span>
      </footer>
    </main>
  );
}

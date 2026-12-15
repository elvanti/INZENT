import { Badge } from '@inzent/ui';
import type { PlannerCard } from '../api';
import { formatPhone } from '../model/format';
import styles from './profile.module.css';

/**
 * 모바일 명함 한 장(2026-12-15 사용자 결정: 기본 정보·사무실 주소·팩스·전문 분야·약력).
 * 내 페이지 미리보기와 공개 명함(/card/:slug)이 같이 쓴다. 보험사 사번은 싣지 않는다
 */
export function BusinessCard({ card }: { card: PlannerCard }) {
  // 개인 사무소는 조직 이름이 설계사 이름과 같아 되풀이하지 않는다
  const org = [card.orgName === card.name ? null : card.orgName, card.teamName].filter(Boolean).join(' / ');
  return (
    <article className={styles.card} aria-label={`${card.name} 명함`}>
      <header className={styles.cardHead}>
        {card.photo ? (
          <img className={styles.photo} src={card.photo} alt={`${card.name} 사진`} />
        ) : (
          <span className={styles.photo} data-empty="" aria-hidden>
            {card.name.slice(0, 1)}
          </span>
        )}
        <div className={styles.who}>
          {card.title ? <span className={styles.title}>{card.title}</span> : null}
          <strong className={styles.name}>{card.name}</strong>
          {org ? <span className={styles.org}>{org}</span> : null}
        </div>
      </header>
      {card.intro ? <p className={styles.intro}>&ldquo;{card.intro}&rdquo;</p> : null}
      <div className={styles.actions}>
        {card.phone ? (
          <>
            <a className={styles.action} href={`tel:${card.phone}`}>
              전화
            </a>
            <a className={styles.action} href={`sms:${card.phone}`}>
              문자
            </a>
          </>
        ) : null}
        <a className={styles.action} href={`mailto:${card.email}`}>
          이메일
        </a>
      </div>
      <dl className={styles.contacts}>
        {card.phone ? (
          <div>
            <dt>휴대폰</dt>
            <dd>{formatPhone(card.phone)}</dd>
          </div>
        ) : null}
        <div>
          <dt>이메일</dt>
          <dd>{card.email}</dd>
        </div>
        {card.fax ? (
          <div>
            <dt>팩스</dt>
            <dd>{formatPhone(card.fax)}</dd>
          </div>
        ) : null}
        {card.officeAddress ? (
          <div>
            <dt>사무실</dt>
            <dd>{card.officeAddress}</dd>
          </div>
        ) : null}
      </dl>
      {card.specialties.length ? (
        <section className={styles.cardSection} aria-label="전문 분야">
          <h3 className={styles.cardSectionTitle}>전문 분야</h3>
          <div className={styles.chips}>
            {card.specialties.map((s) => (
              <Badge key={s} tone="info">
                {s}
              </Badge>
            ))}
          </div>
        </section>
      ) : null}
      {card.careers.length ? (
        <section className={styles.cardSection} aria-label="주요 약력">
          <h3 className={styles.cardSectionTitle}>주요 약력</h3>
          <ol className={styles.timeline}>
            {card.careers.map((c, i) => (
              <li key={i}>
                <span className={styles.year}>{c.year}</span>
                <span>{c.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </article>
  );
}

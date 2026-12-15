import { Badge, MailIcon, MessageIcon, PhoneIcon } from '@inzent/ui';
import type { PlannerCard } from '../api';
import { formatPhone } from '../model/format';
import styles from './profile.module.css';

/**
 * 모바일 명함 한 장(2026-12-15 사용자 결정: 기본 정보·사무실 주소·팩스·전문 분야·약력).
 * 사진을 꽉 채운 앞면에 이름·소개·연락 버튼을 얹고(참조 시안 business_card_ref), 아래 칸에 연락처·전문 분야·약력을 둔다.
 * 내 페이지 미리보기와 공개 명함(/card/:slug)이 같이 쓴다. 보험사 사번은 싣지 않는다
 */
export function BusinessCard({ card }: { card: PlannerCard }) {
  // 개인 사무소는 조직 이름이 설계사 이름과 같아 되풀이하지 않는다
  const org = [card.orgName === card.name ? null : card.orgName, card.teamName].filter(Boolean).join(' · ');
  return (
    <article className={styles.card} aria-label={`${card.name} 명함`}>
      <div className={styles.hero}>
        {card.photo ? (
          <img className={styles.heroPhoto} src={card.photo} alt={`${card.name} 사진`} />
        ) : (
          <span className={styles.heroEmpty} aria-hidden>
            {card.name.slice(0, 1)}
          </span>
        )}
        {card.title ? <span className={styles.titlePill}>{card.title}</span> : null}
        <div className={styles.heroText}>
          <strong className={styles.name}>{card.name}</strong>
          {org ? <span className={styles.org}>{org}</span> : null}
          {card.intro ? <p className={styles.intro}>&ldquo;{card.intro}&rdquo;</p> : null}
        </div>
        <div className={styles.heroActions}>
          {card.phone ? (
            <>
              <a className={styles.primaryAction} href={`tel:${card.phone}`}>
                <PhoneIcon />
                전화
              </a>
              <a className={styles.roundAction} href={`sms:${card.phone}`} aria-label="문자" title="문자">
                <MessageIcon />
              </a>
              <a className={styles.roundAction} href={`mailto:${card.email}`} aria-label="이메일" title="이메일">
                <MailIcon />
              </a>
            </>
          ) : (
            <a className={styles.primaryAction} href={`mailto:${card.email}`}>
              <MailIcon />
              이메일
            </a>
          )}
        </div>
      </div>
      <div className={styles.details}>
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
      </div>
    </article>
  );
}

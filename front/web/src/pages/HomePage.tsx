import { Link } from 'react-router';
import { Notice } from '@bozone/ui';
import { roleCan } from '@bozone/shared';
import { selectActiveMembership } from '../state/sessionSlice';
import { useAppSelector } from '../state/store';
import styles from './Page.module.css';

export function HomePage() {
  const sec = useAppSelector((s) => s.session.me?.security);
  const active = useAppSelector(selectActiveMembership);
  const needsSetup = sec && (!sec.totpEnabled || !sec.sessionDeviceId);
  return (
    <>
      <h1 className={styles.title}>홈</h1>
      {needsSetup ? (
        <Notice tone="warning">
          고객 민감 정보를 다루려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다.{' '}
          <Link to="/security">보안 설정으로 가기</Link>
        </Notice>
      ) : null}
      <div className={styles.cards}>
        <Link to="/claims/new" className={styles.card}>
          <strong>청구 작성</strong>
          <span className={styles.muted}>보험금 청구서를 작성합니다.</span>
        </Link>
        <Link to="/security" className={styles.card}>
          <strong>보안 설정</strong>
          <span className={styles.muted}>2단계 인증과 이 기기의 암호 키를 관리합니다.</span>
        </Link>
        {active && roleCan(active.role, 'member.manage') ? (
          <Link to="/organization" className={styles.card}>
            <strong>조직 관리</strong>
            <span className={styles.muted}>구성원 역할·초대·보조자 배정</span>
          </Link>
        ) : null}
        <Link to="/coverage" className={styles.card}>
          <strong>보장분석</strong>
          <span className={styles.muted}>증권 텍스트로 보장 현황을 분석합니다.</span>
        </Link>
      </div>
    </>
  );
}

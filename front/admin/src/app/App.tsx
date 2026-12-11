// 화면 고르기: 설정 링크 → 설정, 로그인 전 → 로그인, 그 뒤 원본 양식 목록·상세, 청구 템플릿, 쿠폰 지급. 로그인 상태는 메모리에만(새로고침하면 다시 로그인).
import { Button } from '@inzent/ui';
import { useEffect, useState } from 'react';
import { LoginPage, SetupPage, type Operator } from '../features/auth';
import { CouponsPage } from '../features/coupons';
import { DocumentPage, DocumentsPage, TemplateEditPage, TemplatesPage } from '../features/forms';
import { onSessionExpired, setAccessToken } from '../platform/api';
import { go, useRoute } from '../platform/route';
import styles from './App.module.css';

export function App() {
  const route = useRoute();
  const [op, setOp] = useState<Operator | null>(null);
  useEffect(() => onSessionExpired(() => setOp(null)), []);

  if (route.path[0] === 'setup')
    return (
      <SetupPage
        token={route.query.get('token') ?? ''}
        onLogin={(o) => {
          setOp(o);
          // 설정 링크(토큰)를 주소에서 지운다
          go('documents');
        }}
      />
    );
  if (!op)
    return (
      <LoginPage
        onLogin={(o) => {
          setOp(o);
          if (!['documents', 'templates', 'coupons'].includes(route.path[0] ?? '')) go('documents');
        }}
      />
    );
  const logout = () => {
    setAccessToken(null);
    setOp(null);
  };
  return (
    <>
      <header className={styles.top}>
        <span className={styles.brand}>inzent 내부 도구</span>
        <nav className={styles.nav}>
          <a href="#/documents" data-on={route.path[0] !== 'templates' && route.path[0] !== 'coupons' ? '' : undefined}>
            원본 양식
          </a>
          <a href="#/templates" data-on={route.path[0] === 'templates' ? '' : undefined}>
            청구 템플릿
          </a>
          <a href="#/coupons" data-on={route.path[0] === 'coupons' ? '' : undefined}>
            쿠폰 지급
          </a>
        </nav>
        <span className={styles.who}>
          {op.name} ({op.email})
          <Button variant="ghost" onClick={logout}>
            로그아웃
          </Button>
        </span>
      </header>
      <main className={styles.main}>
        {route.path[0] === 'coupons' ? (
          <CouponsPage />
        ) : route.path[0] === 'templates' && route.path[1] ? (
          <TemplateEditPage id={route.path[1]} />
        ) : route.path[0] === 'templates' ? (
          <TemplatesPage />
        ) : route.path[0] === 'documents' && route.path[1] ? (
          <DocumentPage sha={route.path[1]} />
        ) : (
          <DocumentsPage />
        )}
      </main>
    </>
  );
}

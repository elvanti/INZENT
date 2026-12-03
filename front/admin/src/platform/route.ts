// 해시 주소(#/documents/<sha>). 정적 배포라 서버 경로 설정이 필요 없고, 설정 토큰(#/setup?token=)이 서버 로그·Referer 로 새지 않는다.
import { useEffect, useState } from 'react';

export interface Route {
  path: string[];
  query: URLSearchParams;
}

const parse = (): Route => {
  const [p = '', q = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
};

export function useRoute(): Route {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => setR(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export const go = (path: string) => {
  window.location.hash = `#/${path}`;
};

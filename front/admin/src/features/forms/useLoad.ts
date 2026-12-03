import { useEffect, useState } from 'react';

/** 한 번 불러오기(키가 바뀌면 다시). 오류는 문구로 */
export function useLoad<T>(fn: () => Promise<T>, key: unknown[]): { data?: T; error?: string } {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let alive = true;
    setState({});
    fn().then(
      (data) => alive && setState({ data }),
      (e: unknown) => alive && setState({ error: e instanceof Error ? e.message : '불러오지 못했습니다.' }),
    );
    return () => {
      alive = false;
    };
  }, key);
  return state;
}

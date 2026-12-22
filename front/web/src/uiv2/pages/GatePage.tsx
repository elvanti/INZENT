import { ChevronRightIcon } from '../ui/icons';
import { Mark } from '../ui/Mark';
import s from './Placeholder.module.css';

/** 로그인·약관 동의·조직 고르기는 아직 v1 화면에서 한다(같은 출처라 마치고 돌아오면 그대로 이어진다) */
export function GatePage({ kind }: { kind: 'loading' | 'login' | 'setup' }) {
  if (kind === 'loading')
    return (
      <main className={s.gate} role="status" aria-live="polite">
        <Mark size={48} />
        불러오는 중…
      </main>
    );
  const login = kind === 'login';
  return (
    <main className={s.gate}>
      <section className={s.card} aria-labelledby="gate-h">
        <Mark size={220} />
        <h1 id="gate-h">{login ? 'yuzu 에 로그인해 주세요' : '처음 설정을 마쳐 주세요'}</h1>
        <p>
          {login
            ? 'v2 화면은 시험 중이라 로그인은 v1 화면에서 해요. 로그인한 뒤 이 주소로 다시 오면 돼요.'
            : '약관 동의나 조직 고르기가 남았어요. v1 화면에서 마친 뒤 다시 와 주세요.'}
        </p>
        <a className={s.btn} href={login ? '/login' : '/'}>
          {login ? 'v1 에서 로그인' : 'v1 에서 마치기'} <ChevronRightIcon size={18} />
        </a>
      </section>
    </main>
  );
}

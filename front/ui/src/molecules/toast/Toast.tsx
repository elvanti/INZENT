// 토스트. 민감 값·주민번호·고객 실명은 넣지 않는다(호출자 규약).
// 기본 5초(danger 8초), 호버·포커스 중 멈춤(Radix), 최대 3개(넘치면 가장 오래된 것부터 제거), 상단 중앙.
import * as RToast from '@radix-ui/react-toast';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../atoms/button';
import { CloseIcon, TONE_ICON, type Tone } from '../../atoms/icons';
import styles from './Toast.module.css';

export const TOAST_MAX = 3;
export const TOAST_DURATION = { default: 5000, danger: 8000 } as const;

export interface ToastInput {
  tone?: Tone;
  title: string;
  description?: string;
  duration?: number;
}
interface ToastItem extends Required<Pick<ToastInput, 'tone' | 'title'>> {
  id: number;
  description?: string;
  duration: number;
  open: boolean;
}
interface ToastApi {
  show: (t: ToastInput) => void;
}
const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast는 ToastProvider 안에서만 쓴다.');
  return c;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const show = useCallback((t: ToastInput) => {
    const tone = t.tone ?? 'info';
    const item: ToastItem = {
      id: ++seq.current,
      tone,
      title: t.title,
      description: t.description,
      duration: t.duration ?? (tone === 'danger' ? TOAST_DURATION.danger : TOAST_DURATION.default),
      open: true,
    };
    setItems((prev) => [...prev.filter((p) => p.open), item].slice(-TOAST_MAX));
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  const close = (id: number) => setItems((prev) => prev.filter((p) => p.id !== id));

  return (
    <Ctx.Provider value={api}>
      <RToast.Provider swipeDirection="up" label="알림">
        {children}
        {items.map((t) => {
          const Icon = TONE_ICON[t.tone];
          return (
            <RToast.Root
              key={t.id}
              className={styles.root}
              data-tone={t.tone}
              duration={t.duration}
              type={t.tone === 'danger' ? 'foreground' : 'background'}
              onOpenChange={(o) => (o ? undefined : close(t.id))}
            >
              <Icon className={styles.icon} />
              <div className={styles.text}>
                <RToast.Title className={styles.title}>{t.title}</RToast.Title>
                {t.description ? (
                  <RToast.Description className={styles.description}>{t.description}</RToast.Description>
                ) : null}
              </div>
              <RToast.Close asChild>
                <Button variant="ghost" icon={<CloseIcon />} aria-label="닫기" />
              </RToast.Close>
            </RToast.Root>
          );
        })}
        <RToast.Viewport className={styles.viewport} />
      </RToast.Provider>
    </Ctx.Provider>
  );
}

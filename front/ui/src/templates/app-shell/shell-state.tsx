import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

// 접힘 상태는 쿠키 대신 localStorage 에 둔다(서버 쿠키 정책과 분리). 예전 shadcn 사이드바와 같은 키라 저장값을 이어 쓴다.
const STORAGE_KEY = 'bz.sidebar.open';
const MOBILE_QUERY = '(max-width: 47.99rem)';

type ShellState = {
  isMobile: boolean;
  /** 넓은 화면 사이드바가 펼쳐졌는지 */
  open: boolean;
  toggle: () => void;
  /** 휴대폰 메뉴 시트 */
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
};

const ShellContext = createContext<ShellState | null>(null);

function readOpen() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const mql = window.matchMedia(MOBILE_QUERY);
    const sync = () => setMobile(window.innerWidth < 768);
    mql.addEventListener('change', sync);
    sync();
    return () => mql.removeEventListener('change', sync);
  }, []);
  return mobile;
}

export function ShellProvider({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(readOpen);
  const [openMobile, setOpenMobile] = useState(false);

  const toggle = useCallback(() => {
    if (isMobile) {
      setOpenMobile((v) => !v);
      return;
    }
    setOpen((v) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(!v));
      } catch {
        // 저장소 접근 불가(사생활 보호 모드 등)는 무시
      }
      return !v;
    });
  }, [isMobile]);

  // Ctrl/⌘ + B 로 접기·펼치기(예전 사이드바와 같은 단축키)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'b' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  const value = useMemo(
    () => ({ isMobile, open, toggle, openMobile, setOpenMobile }),
    [isMobile, open, toggle, openMobile],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShell 은 AppShell 안에서만 쓴다.');
  return ctx;
}

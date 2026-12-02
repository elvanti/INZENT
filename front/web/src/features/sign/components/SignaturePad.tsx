// 손글씨 서명 칸(캔버스). 획을 그리면 PNG 바이트를 onChange로 넘긴다(지우면 null). 바이트는 호출자가 바로 암호화한다.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@bozone/ui';
import styles from './SignaturePad.module.css';

const PAD_W = 600;
const PAD_H = 240;

export function SignaturePad({ label, onChange }: { label: string; onChange: (png: Uint8Array | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const points = useRef(0);
  /** 획을 새로 긋거나 지울 때마다 올린다 — 늦게 끝난 PNG 만들기가 그 뒤 상태를 덮지 않게 */
  const version = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
  }, []);
  // 칸이 사라진 뒤(다른 링크로 바뀜 등) 끝난 PNG 만들기는 버린다
  useEffect(
    () => () => {
      version.current += 1;
    },
    [],
  );

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / (r.width || 1)) * PAD_W, y: ((e.clientY - r.top) / (r.height || 1)) * PAD_H };
  };
  const emit = () => {
    const c = ref.current;
    if (!c || points.current < 5) return onChange(null); // 점 몇 개는 서명으로 보지 않는다
    const v = version.current;
    c.toBlob(
      (b) =>
        void b?.arrayBuffer().then((buf) => {
          if (v === version.current) onChange(new Uint8Array(buf));
        }),
      'image/png',
    );
  };
  const clear = () => {
    const c = ref.current;
    c?.getContext('2d')?.clearRect(0, 0, PAD_W, PAD_H);
    points.current = 0;
    version.current += 1;
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className={styles.wrap}>
      <canvas
        ref={ref}
        width={PAD_W}
        height={PAD_H}
        className={styles.pad}
        role="img"
        aria-label={`${label} 서명 칸${empty ? '(비어 있음)' : '(서명됨)'}`}
        onPointerDown={(e) => {
          drawing.current = true;
          // 새 획이 시작되면 앞서 만든 PNG 는 더 이상 칸과 같지 않다 — 다시 만들 때까지 제출하지 못하게 비운다
          version.current += 1;
          onChange(null);
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const p = pos(e);
          const ctx = e.currentTarget.getContext('2d');
          ctx?.beginPath();
          ctx?.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = pos(e);
          const ctx = e.currentTarget.getContext('2d');
          ctx?.lineTo(p.x, p.y);
          ctx?.stroke();
          points.current += 1;
          if (empty) setEmpty(false);
        }}
        onPointerUp={() => {
          drawing.current = false;
          emit();
        }}
        onPointerLeave={() => {
          if (!drawing.current) return;
          drawing.current = false;
          emit();
        }}
      />
      <Button variant="ghost" onClick={clear} disabled={empty}>
        다시 쓰기
      </Button>
    </div>
  );
}

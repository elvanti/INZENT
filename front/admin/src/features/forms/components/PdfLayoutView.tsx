// 원본 PDF 를 쪽마다 canvas 로 그리고 배치 칸을 겹친다. 칸을 누르면 오른쪽 목록과 같이 표시된다(양방향).
// pdf.js 는 처음 쓸 때만 불러온다. 워커는 같은 출처 파일(CSP worker-src 'self').
import { useEffect, useRef, useState } from 'react';
import type { Box } from '../model/geometry';
import styles from './forms.module.css';

interface PdfPage {
  getViewport(o: { scale: number }): {
    width: number;
    height: number;
    /** pt → 화면 좌표 변환 행렬 [a, b, c, d, e, f] (회전·뒤집기 포함) */
    transform: number[];
  };
  render(o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: unknown }): {
    promise: Promise<void>;
  };
}

async function openPdf(bytes: Uint8Array) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

const SCALE = 1.4;

const toView = (t: number[], x: number, y: number): [number, number] => [
  t[0]! * x + t[2]! * y + t[4]!,
  t[1]! * x + t[3]! * y + t[5]!,
];

function Page({
  page,
  boxes,
  active,
  onPick,
}: {
  page: PdfPage;
  boxes: Box[];
  active: number | null;
  onPick: (i: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const vp = page.getViewport({ scale: SCALE });
  useEffect(() => {
    const canvas = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    const v = page.getViewport({ scale: SCALE * ratio });
    canvas.width = v.width;
    canvas.height = v.height;
    void page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: v }).promise;
  }, [page]);
  return (
    <div className={styles.page} style={{ width: vp.width, height: vp.height }}>
      <canvas ref={ref} className={styles.canvas} />
      {boxes.map((b, k) => {
        const [x1, y1] = toView(vp.transform, b.x1, b.y1);
        const [x2, y2] = toView(vp.transform, b.x2, b.y2);
        return (
          <button
            key={k}
            type="button"
            className={styles.box}
            data-kind={b.kind}
            data-active={active === b.index ? '' : undefined}
            data-box={b.index}
            aria-label={`칸 ${b.index + 1}`}
            style={{
              left: Math.min(x1, x2),
              top: Math.min(y1, y2),
              width: Math.abs(x2 - x1),
              height: Math.abs(y2 - y1),
            }}
            onClick={() => onPick(b.index)}
          />
        );
      })}
    </div>
  );
}

export function PdfLayoutView({
  bytes,
  boxes,
  active,
  onPick,
}: {
  bytes: Uint8Array;
  boxes: Box[];
  active: number | null;
  onPick: (i: number) => void;
}) {
  const [pages, setPages] = useState<PdfPage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setPages(null);
    openPdf(bytes).then(
      async (doc) => {
        const list: PdfPage[] = [];
        for (let i = 1; i <= doc.numPages; i++) list.push((await doc.getPage(i)) as unknown as PdfPage);
        if (alive) setPages(list);
      },
      () => alive && setError('PDF 를 열지 못했습니다.'),
    );
    return () => {
      alive = false;
    };
  }, [bytes]);
  // 목록에서 고르면 그 칸으로 스크롤
  useEffect(() => {
    if (active === null) return;
    document.querySelector(`[data-box="${active}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active]);

  if (error) return <p className={styles.error}>{error}</p>;
  if (!pages) return <p className={styles.muted}>PDF 여는 중…</p>;
  return (
    <div className={styles.pages}>
      {pages.map((p, i) => (
        <Page key={i} page={p} boxes={boxes.filter((b) => b.page === i + 1)} active={active} onPick={onPick} />
      ))}
    </div>
  );
}

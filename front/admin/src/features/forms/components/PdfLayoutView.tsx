// 원본 PDF 를 쪽마다 canvas 로 그리고 배치 칸을 겹친다. 칸을 누르면 오른쪽 목록과 같이 표시된다(양방향).
// 편집(edit)을 주면 칸을 끌어 옮기고, 오른쪽 아래 손잡이로 폭을 바꾸고, 추가 모드에서 빈 곳을 눌러 새 칸을 만든다.
// pdf.js 는 처음 쓸 때만 불러온다. 워커는 같은 출처 파일(CSP worker-src 'self').
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { deltaToPt, pointToPt } from '../model/edit';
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

export interface EditHandlers {
  /** 빈 곳을 누르면 새 칸 */
  adding: boolean;
  onMove: (index: number, dxPt: number, dyPt: number) => void;
  onResize: (index: number, dwPt: number) => void;
  onAdd: (page: number, xPt: number, yPt: number) => void;
}
interface Drag {
  index: number;
  mode: 'move' | 'resize';
  sx: number;
  sy: number;
  dx: number;
  dy: number;
}

const toView = (t: number[], x: number, y: number): [number, number] => [
  t[0]! * x + t[2]! * y + t[4]!,
  t[1]! * x + t[3]! * y + t[5]!,
];

function Page({
  page,
  number,
  boxes,
  active,
  onPick,
  edit,
}: {
  page: PdfPage;
  number: number;
  boxes: Box[];
  active: number | null;
  onPick: (i: number) => void;
  edit?: EditHandlers;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const vp = page.getViewport({ scale: SCALE });
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = (e: ReactPointerEvent, index: number, mode: Drag['mode']) => {
    if (!edit || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    onPick(index);
    setDrag({ index, mode, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0 });
  };
  const moveDrag = (e: ReactPointerEvent) => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.sx, dy: e.clientY - drag.sy });
  };
  const end = () => {
    if (!drag || !edit) return;
    setDrag(null);
    // 3px 안쪽은 누르기만 한 것(선택은 누를 때 했다)
    if (Math.abs(drag.dx) < 3 && Math.abs(drag.dy) < 3) return;
    const [x, y] = deltaToPt(vp.transform, drag.dx, drag.dy);
    if (drag.mode === 'move') edit.onMove(drag.index, x, y);
    else edit.onResize(drag.index, deltaToPt(vp.transform, drag.dx, 0)[0]);
  };
  const add = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!edit?.adding || e.target !== e.currentTarget.querySelector('canvas')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = pointToPt(vp.transform, e.clientX - r.left, e.clientY - r.top);
    edit.onAdd(number, x, y);
  };
  useEffect(() => {
    const canvas = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    const v = page.getViewport({ scale: SCALE * ratio });
    canvas.width = v.width;
    canvas.height = v.height;
    void page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: v }).promise;
  }, [page]);
  return (
    <div
      className={styles.page}
      data-adding={edit?.adding ? '' : undefined}
      style={{ width: vp.width, height: vp.height }}
      onPointerDown={add}
    >
      <canvas ref={ref} className={styles.canvas} />
      {boxes.map((b, k) => {
        const [x1, y1] = toView(vp.transform, b.x1, b.y1);
        const [x2, y2] = toView(vp.transform, b.x2, b.y2);
        const d = drag?.index === b.index ? drag : null;
        const left = Math.min(x1, x2) + (d?.mode === 'move' ? d.dx : 0);
        const top = Math.min(y1, y2) + (d?.mode === 'move' ? d.dy : 0);
        const width = Math.max(4, Math.abs(x2 - x1) + (d?.mode === 'resize' ? d.dx : 0));
        return (
          <button
            key={k}
            type="button"
            className={styles.box}
            data-kind={b.kind}
            data-active={active === b.index ? '' : undefined}
            data-editable={edit ? '' : undefined}
            data-box={b.index}
            aria-label={`칸 ${b.index + 1}`}
            style={{ left, top, width, height: Math.abs(y2 - y1) }}
            onClick={edit ? undefined : () => onPick(b.index)}
            onPointerDown={(e) => start(e, b.index, 'move')}
            onPointerMove={moveDrag}
            onPointerUp={end}
          >
            {edit && active === b.index && b.kind !== 'check' && b.kind !== 'table' ? (
              <span
                className={styles.handle}
                aria-hidden
                onPointerDown={(e) => start(e, b.index, 'resize')}
                onPointerMove={moveDrag}
                onPointerUp={end}
              />
            ) : null}
          </button>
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
  edit,
}: {
  bytes: Uint8Array;
  boxes: Box[];
  active: number | null;
  onPick: (i: number) => void;
  edit?: EditHandlers;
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
  // 목록에서 고르면 그 칸으로 스크롤. 이미 보이는 칸(PDF 에서 눌러 고른 칸·끄는 중인 칸)은 움직이지 않는다
  useEffect(() => {
    if (active === null) return;
    document.querySelector(`[data-box="${active}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active]);

  if (error) return <p className={styles.error}>{error}</p>;
  if (!pages) return <p className={styles.muted}>PDF 여는 중…</p>;
  return (
    <div className={styles.pages}>
      {pages.map((p, i) => (
        <Page
          key={i}
          page={p}
          number={i + 1}
          boxes={boxes.filter((b) => b.page === i + 1)}
          active={active}
          onPick={onPick}
          edit={edit}
        />
      ))}
    </div>
  );
}

import { CheckCircle2, Copy, Eraser, PenTool } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';

interface SignaturePadProps {
  title: string;
  signerName: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  /** 같은 사람의 다른 서명을 그대로 가져올 수 있을 때만 준다. */
  copy?: { label: string; onCopy: () => void };
  /** 고객 정보로 알 수 없는 서명자의 이름을 받을 때만 준다. */
  nameInput?: { value: string; onChange: (name: string) => void };
}

const CANVAS_WIDTH = 520;
const CANVAS_HEIGHT = 150;

function applyPen(ctx: CanvasRenderingContext2D) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = '#0f172a';
}

export function SignaturePad({ title, signerName, value, onChange, copy, nameInput }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);

  // 바깥에서 서명이 바뀌면(복사·지우기·고객 변경) 캔버스를 그 값으로 맞춘다.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (!value) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let stale = false;
    const img = new Image();
    img.onload = () => {
      if (stale) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = value;
    return () => {
      stale = true;
    };
  }, [value]);

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPen(ctx);
    const { x, y } = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
  };

  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const { x, y } = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finish = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    setDrawing(false);
    onChange(e.currentTarget.toDataURL('image/png'));
  };

  /** 그리지 않고 이름 글자로 서명 칸을 채운다. 화면을 빨리 시험해 보기 위한 데모 기능이다. */
  const fillWithName = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'italic bold 40px serif';
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(signerName.trim() || '서명', canvas.width / 2, canvas.height / 2);
    onChange(canvas.toDataURL('image/png'));
  };

  const disabled = signerName.trim() === '';

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <PenTool className="h-3.5 w-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-extrabold text-slate-900">{title}</h4>
            <p className="text-[11px] text-slate-500">서명자: {signerName || '미지정'}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {copy && (
            <button
              type="button"
              onClick={copy.onCopy}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Copy className="h-3 w-3" />
              {copy.label}
            </button>
          )}
          <button
            type="button"
            onClick={fillWithName}
            disabled={disabled}
            title="데모용: 직접 그리지 않고 이름 글자로 서명 칸을 채웁니다. 실제 청구에는 본인의 자필 서명이 필요합니다."
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
          >
            이름으로 채우기 (데모)
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-50"
          >
            <Eraser className="h-3 w-3" />
            지우기
          </button>
        </div>
      </div>

      {nameInput && (
        <label className="mb-2 block text-[11px] font-semibold text-slate-700">
          서명자 성명
          <input
            type="text"
            value={nameInput.value}
            onChange={(e) => nameInput.onChange(e.target.value)}
            placeholder="성명을 입력하면 서명할 수 있습니다"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-normal text-slate-900 focus:border-indigo-600 focus:outline-none"
          />
        </label>
      )}

      <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70">
        {!value && !drawing && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-400">
            {disabled ? '먼저 서명자 성명을 입력해 주세요' : '이곳에 자필 서명해 주세요'}
          </div>
        )}
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={disabled ? undefined : start}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          className={`h-32 w-full touch-none ${disabled ? 'cursor-not-allowed' : 'cursor-crosshair'}`}
          aria-label={title}
        />
      </div>

      <div className="mt-2 flex h-5 items-center justify-between text-[11px]">
        {value ? (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            서명 입력 완료 (양식 자동 날인)
          </span>
        ) : (
          <span className="text-slate-400">서명 대기 중</span>
        )}
      </div>
    </div>
  );
}

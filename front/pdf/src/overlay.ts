// 양식 PDF 위 오버레이: 좌표(pt, 왼쪽 아래 원점, pdf-lib 규약)에 텍스트·체크·서명 이미지를 얹는다.
// 브라우저·Node 겸용(N28 결정과 무관). 평문 값은 호출자 메모리에서만 다루고 이 모듈은 저장·전송·로깅을 하지 않는다.
import { PDFDocument, rgb } from 'pdf-lib';
import { embedKoreanFont, saveDeterministic, type PdfMeta } from './doc';
import type { Fontkit } from './fontkit';
import { baselines, fitText } from './text';

export type OverlayField =
  | {
      kind: 'text';
      page: number;
      x: number;
      y: number;
      text: string;
      size?: number;
      minSize?: number;
      maxWidth?: number;
      maxLines?: number;
      lineHeight?: number;
      /** middle: 줄 수가 maxLines 보다 적으면 그 칸(y 가 첫 줄 기준선, size 로 maxLines 줄) 높이 안에서 세로 가운데로 */
      valign?: 'top' | 'middle';
    }
  | { kind: 'check'; page: number; x: number; y: number; size?: number; checked: boolean }
  | { kind: 'image'; page: number; x: number; y: number; width: number; height: number; png: Uint8Array };

export interface OverlayInput {
  template: Uint8Array;
  font: Uint8Array;
  fields: OverlayField[];
  meta?: PdfMeta;
  /** 테스트 전용 주입(패치 없는 fontkit으로 버그 재현) */
  fontkit?: Fontkit;
}
export interface OverlayResult {
  bytes: Uint8Array;
  /** minSize로도 칸을 넘친 텍스트 필드 인덱스 */
  overflow: number[];
}

const INK = rgb(0, 0, 0);

export async function renderOverlay(input: OverlayInput): Promise<OverlayResult> {
  const doc = await PDFDocument.load(input.template, { updateMetadata: false });
  const font = await embedKoreanFont(doc, input.font, input.fontkit);
  const pages = doc.getPages();
  const overflow: number[] = [];
  for (const [i, f] of input.fields.entries()) {
    const page = pages[f.page];
    if (!page) throw new RangeError(`overlay: page ${f.page} 없음(양식 ${pages.length}쪽)`);
    if (f.kind === 'text') {
      const size = f.size ?? 10;
      const fit = f.maxWidth
        ? fitText(font, f.text, { size, minSize: f.minSize ?? size, maxWidth: f.maxWidth, maxLines: f.maxLines ?? 1 })
        : // 너비 제한이 없어도 줄바꿈은 줄로 나눠 센다(한 줄로 세고 pdf-lib 이 기본 간격으로 여러 줄을 그리면 칸을 넘는다)
          (() => {
            const lines = f.text.split(/\r?\n/);
            return { size, lines, overflow: f.maxLines !== undefined && lines.length > f.maxLines };
          })();
      if (fit.overflow) overflow.push(i);
      const lh = f.lineHeight ?? fit.size * 1.25;
      const shown = fit.lines.slice(0, f.maxLines ?? fit.lines.length);
      const ys = baselines(f.y, shown.length, lh, {
        valign: f.valign,
        maxLines: f.maxLines,
        designLh: f.lineHeight ?? size * 1.25,
      });
      shown.forEach((line, n) => page.drawText(line, { x: f.x, y: ys[n]!, size: fit.size, font, color: INK }));
    } else if (f.kind === 'check') {
      // 폰트 글리프가 아닌 벡터 선(폰트에 체크 글리프가 없어도 동작)
      if (!f.checked) continue;
      const s = f.size ?? 10;
      page.drawLine({
        start: { x: f.x, y: f.y + s * 0.5 },
        end: { x: f.x + s * 0.4, y: f.y + s * 0.1 },
        thickness: s * 0.15,
        color: INK,
      });
      page.drawLine({
        start: { x: f.x + s * 0.4, y: f.y + s * 0.1 },
        end: { x: f.x + s, y: f.y + s * 0.95 },
        thickness: s * 0.15,
        color: INK,
      });
    } else {
      const img = await doc.embedPng(f.png);
      page.drawImage(img, { x: f.x, y: f.y, width: f.width, height: f.height });
    }
  }
  return { bytes: await saveDeterministic(doc, input.meta), overflow };
}

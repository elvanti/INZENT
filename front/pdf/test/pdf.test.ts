import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { baselines, countPdfPages, fitText, imagesToPdf, mergePdfs, renderOverlay, wrapText } from '../src';
import { unpatchedFontkit } from '../src/fontkit';
import { diffRatio, DUMMY, FIX, FONT, missingGlyphOutlines, overlayFonts, renderPng, sampleFields, sampleForm, signaturePng } from './helpers';

// TASK-078 done_when: golden 렌더 비교 통과, 패치 없는 의존성이면 테스트가 실패(여기서는 그 상태를 직접 만들어 깨짐을 단언), 결정적 출력.
const GOLDEN = fileURLToPath(FIX('golden-overlay.png'));
const TOLERANCE = 0.0005; // 0.05% — 패치 없을 때 차이(PoC 0.26%)보다 충분히 작고, 플랫폼별 안티앨리어싱 차이는 흡수
let form: Uint8Array;
let sig: Uint8Array;
let patched: Uint8Array;
const TEXTS = [DUMMY.name, DUMMY.rrn, `${DUMMY.phone} ${DUMMY.rare}`, DUMMY.address, DUMMY.amount];

beforeAll(async () => {
  form = await sampleForm();
  sig = signaturePng();
  patched = (await renderOverlay({ template: form, font: FONT, fields: sampleFields(sig) })).bytes;
}, 60_000);

describe('한글 서브셋(fontkit 패치 고정)', () => {
  it('패치: 오버레이에 쓴 모든 글리프의 윤곽이 서브셋 폰트에 그대로 있다(희귀 음절 포함)', async () => {
    const fonts = await overlayFonts(patched, form);
    expect(fonts).toHaveLength(1);
    expect(missingGlyphOutlines(fonts[0]!, TEXTS)).toEqual({ missing: 0, total: expect.any(Number) });
  });

  it('패치 없는 fontkit 1.1.1은 글리프가 깨진다(이 단언이 실패하면 업스트림이 고쳐진 것 — 패치 제거 검토)', async () => {
    const raw = (await renderOverlay({ template: form, font: FONT, fields: sampleFields(sig), fontkit: unpatchedFontkit })).bytes;
    const fonts = await overlayFonts(raw, form);
    expect(fonts).toHaveLength(1);
    expect(missingGlyphOutlines(fonts[0]!, TEXTS).missing).toBeGreaterThan(0);
    expect(diffRatio(await renderPng(raw), await renderPng(patched))).toBeGreaterThan(TOLERANCE);
  }, 60_000);

  it('golden 렌더 비교(pdf.js + canvas, 1.5배)', async () => {
    const png = await renderPng(patched);
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) {
      writeFileSync(GOLDEN, PNG.sync.write(png));
      if (!process.env.UPDATE_GOLDEN) throw new Error('golden이 없어 새로 만들었다 — 눈으로 확인 후 커밋');
    }
    expect(diffRatio(png, PNG.sync.read(readFileSync(GOLDEN)))).toBeLessThanOrEqual(TOLERANCE);
  }, 60_000);

  it('결정적 출력: 같은 입력이면 바이트가 같다(Node·브라우저 비교의 전제)', async () => {
    const again = (await renderOverlay({ template: form, font: FONT, fields: sampleFields(sig) })).bytes;
    expect(Buffer.from(again).equals(Buffer.from(patched))).toBe(true);
    expect(patched.length).toBeLessThan(60_000); // 서브셋이라 작다(전체 임베드면 수 MB)
  });
});

describe('오버레이', () => {
  it('칸을 넘치면 overflow로 알린다(조용히 자르지 않음), 없는 쪽은 RangeError', async () => {
    const r = await renderOverlay({ template: form, font: FONT, fields: [{ kind: 'text', page: 0, x: 10, y: 10, text: DUMMY.detail.repeat(3), size: 10, minSize: 9, maxWidth: 100, maxLines: 1 }] });
    expect(r.overflow).toEqual([0]);
    await expect(renderOverlay({ template: form, font: FONT, fields: [{ kind: 'check', page: 3, x: 0, y: 0, checked: true }] })).rejects.toThrow(RangeError);
  });
});

describe('줄바꿈', () => {
  const mono = { widthOfTextAtSize: (t: string, s: number) => [...t].length * s };
  it('어절 단위, 긴 어절은 글자 단위, 문단 줄바꿈 유지', () => {
    expect(wrapText(mono, '보험금 청구서 작성', 1, 7)).toEqual(['보험금 청구서', '작성']);
    expect(wrapText(mono, '가나다라마바사아', 1, 3)).toEqual(['가나다', '라마바', '사아']);
    expect(wrapText(mono, '가\n나', 1, 10)).toEqual(['가', '나']);
  });
  it('fitText: 줄 수에 맞을 때까지 0.5pt씩 줄이고, 최소에서도 넘치면 overflow', () => {
    expect(fitText(mono, '가나다라', { size: 2, minSize: 1, maxWidth: 4, maxLines: 1 })).toMatchObject({ size: 1, overflow: false });
    expect(fitText(mono, '가나다라마', { size: 2, minSize: 1, maxWidth: 4, maxLines: 1 })).toMatchObject({ size: 1, overflow: true });
    // 0.5 간격이 minSize 를 건너뛰지 않는다(1.2 → 1), 한 글자가 칸보다 넓으면 줄 수가 맞아도 넘침
    expect(fitText(mono, '가나', { size: 1.2, minSize: 1, maxWidth: 2, maxLines: 1 })).toMatchObject({ size: 1, overflow: false });
    expect(fitText(mono, '가', { size: 2, minSize: 2, maxWidth: 1, maxLines: 1 })).toMatchObject({ overflow: true });
  });
  it('baselines: 기본은 y 부터 아래로, middle 은 설계 칸(maxLines) 가운데에 실제 줄 묶음 가운데', () => {
    expect(baselines(100, 2, 10)).toEqual([100, 90]);
    // 두 줄 칸(간격 10, 100·90)에 한 줄이면 가운데 95
    expect(baselines(100, 1, 10, { valign: 'middle', maxLines: 2, designLh: 10 })).toEqual([95]);
    // 꽉 차면 그대로, 글자가 줄어 간격이 8 이면 가운데(95) 기준 99·91
    expect(baselines(100, 2, 10, { valign: 'middle', maxLines: 2, designLh: 10 })).toEqual([100, 90]);
    expect(baselines(100, 2, 8, { valign: 'middle', maxLines: 2, designLh: 10 })).toEqual([99, 91]);
    // 세 줄 칸에 한 줄이면 가운데 90
    expect(baselines(100, 1, 10, { valign: 'middle', maxLines: 3, designLh: 10 })).toEqual([90]);
  });
});

describe('병합·첨부', () => {
  it('PDF 병합 쪽 수, 이미지 → A4 쪽(형식 확인), 결정적', async () => {
    const att = await imagesToPdf([{ type: 'png', bytes: sig }, { type: 'png', bytes: signaturePng(2000, 3000) }]);
    const merged = await mergePdfs([patched, att, form]);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(4);
    const big = doc.getPage(2).getSize();
    expect([Math.round(big.width), Math.round(big.height)]).toEqual([595, 842]);
    expect(Buffer.from(await mergePdfs([patched, att, form])).equals(Buffer.from(merged))).toBe(true);
    await expect(imagesToPdf([{ type: 'jpg', bytes: sig }])).rejects.toThrow(TypeError);
    expect(await countPdfPages(merged)).toBe(4);
    await expect(countPdfPages(sig)).rejects.toThrow(TypeError);
  });
});

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { PNG } from 'pngjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { assembleBundle, blankForm, sniffAttachment, type FormBox, type OverlayField } from '../src';
import { diffRatio, DUMMY, FIX, FONT, renderPng, sampleForm, signaturePng } from './helpers';

// D-053 T2-4(FN-040) 청구 전송 묶음: 자체 서식(빈 A4 + 칸) 오버레이 + 첨부(PDF·JPEG·PNG) 병합. golden 렌더 비교(pdf.test.ts와 같은 방식·허용치).
// golden 갱신: UPDATE_GOLDEN=1 npx vitest run front/pdf/test/bundle.test.ts 후 fixtures/golden-bundle-p*.png를 눈으로 확인하고 커밋.
const TOLERANCE = 0.0005;
const GOLDEN = (n: number) => fileURLToPath(FIX(`golden-bundle-p${n}.png`));

/** 청구서 자체 서식 흉내: 표 3행 + 서명 칸 */
const BOXES: FormBox[] = [0, 1, 2].flatMap((i) => [
  { page: 0, x: 40, y: 700 - i * 40, width: 140, height: 40 },
  { page: 0, x: 180, y: 700 - i * 40, width: 375.28, height: 40 },
]);
function fields(sig: Uint8Array): OverlayField[] {
  return [
    { kind: 'text', page: 0, x: 40, y: 784, text: '보험금 청구서', size: 18 },
    { kind: 'text', page: 0, x: 46, y: 724, text: '피보험자 성명', size: 9.5 },
    { kind: 'text', page: 0, x: 186, y: 724, text: DUMMY.name, size: 10 },
    { kind: 'text', page: 0, x: 46, y: 684, text: '주민등록번호', size: 9.5 },
    { kind: 'text', page: 0, x: 186, y: 684, text: DUMMY.rrn, size: 10 },
    { kind: 'text', page: 0, x: 46, y: 644, text: '사고경위', size: 9.5 },
    { kind: 'text', page: 0, x: 186, y: 644, text: DUMMY.detail, size: 10, minSize: 7, maxWidth: 363, maxLines: 2, lineHeight: 12.5 },
    { kind: 'check', page: 0, x: 46, y: 600, size: 10, checked: true },
    { kind: 'image', page: 0, x: 186, y: 560, width: 120, height: 40, png: sig },
  ];
}
/** 스캔 흉내 JPEG(작게, 결정적) */
function scanJpeg(): Uint8Array {
  const c = createCanvas(620, 877);
  const g = c.getContext('2d');
  g.fillStyle = '#f7f6f2';
  g.fillRect(0, 0, 620, 877);
  g.fillStyle = '#222';
  for (let y = 60; y < 820; y += 30) g.fillRect(50, y, 400 + ((y * 7) % 120), 8);
  return new Uint8Array(c.encodeSync('jpeg', 85));
}

let sig: Uint8Array;
let form: Uint8Array;
let jpg: Uint8Array;
let bundle: Awaited<ReturnType<typeof assembleBundle>>;
const input = () => ({
  form: { template: form, font: FONT, fields: fields(sig) },
  attachments: [jpg, signaturePng(300, 400), PDF_ATT, jpg],
});
let PDF_ATT: Uint8Array;

beforeAll(async () => {
  sig = signaturePng();
  jpg = scanJpeg();
  PDF_ATT = await sampleForm();
  form = await blankForm(1, BOXES);
  bundle = await assembleBundle(input());
}, 60_000);

describe('청구 전송 묶음(assembleBundle)', () => {
  it('쪽 순서: 청구서 1 + JPEG 1 + PNG 1 + PDF 1쪽 + JPEG 1 = 5쪽, 모두 A4, 칸 넘침 없음', async () => {
    expect(bundle.pageCount).toBe(5);
    expect(bundle.overflow).toEqual([]);
    const doc = await PDFDocument.load(bundle.bytes);
    expect(doc.getPageCount()).toBe(5);
    for (const p of doc.getPages()) expect(p.getSize().width).toBeCloseTo(595.28, 1);
  });

  it('golden 렌더 비교: 1쪽(빈 양식 + 칸 + 한글 오버레이 + 체크 + 서명), 2쪽(JPEG 첨부)', async () => {
    for (const n of [1, 2]) {
      const png = await renderPng(bundle.bytes, 1.5, n);
      if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN(n))) {
        writeFileSync(GOLDEN(n), PNG.sync.write(png));
        if (!process.env.UPDATE_GOLDEN) throw new Error('golden이 없어 새로 만들었다 — 눈으로 확인 후 커밋');
      }
      expect(diffRatio(png, PNG.sync.read(readFileSync(GOLDEN(n))))).toBeLessThanOrEqual(TOLERANCE);
    }
  }, 60_000);

  it('결정적 출력(같은 입력 → 같은 바이트), 빈 양식은 쪽 수·칸 범위 검사', async () => {
    expect(Buffer.from((await assembleBundle(input())).bytes).equals(Buffer.from(bundle.bytes))).toBe(true);
    expect((await PDFDocument.load(await blankForm(3))).getPageCount()).toBe(3);
    await expect(blankForm(0)).rejects.toThrow(RangeError);
    await expect(blankForm(1, [{ page: 1, x: 0, y: 0, width: 1, height: 1 }])).rejects.toThrow(RangeError);
  });

  it('첨부 형식: 머리 바이트로 판별, 모르는 형식·읽을 수 없는 PDF는 몇 번째인지 알리는 TypeError', async () => {
    expect([sniffAttachment(jpg), sniffAttachment(sig), sniffAttachment(PDF_ATT), sniffAttachment(new Uint8Array([1, 2]))]).toEqual(['jpg', 'png', 'pdf', null]);
    const base = { form: { template: form, font: FONT, fields: [] } };
    await expect(assembleBundle({ ...base, attachments: [jpg, new TextEncoder().encode('GIF89a')] })).rejects.toThrow('첨부 2번');
    await expect(assembleBundle({ ...base, attachments: [new TextEncoder().encode('%PDF-1.7 깨진 문서')] })).rejects.toThrow('첨부 1번 PDF');
  });

  it('L1: 첨부 PDF의 쪽 동작(/AA JavaScript)·주석(/Annots 링크)·문서 OpenAction·Names(JavaScript)는 결과에 객체째 없다', async () => {
    const evil = await PDFDocument.create({ updateMetadata: false });
    const page = evil.addPage([595.28, 841.89]);
    const ctx = evil.context;
    const js = ctx.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') });
    page.node.set(PDFName.of('AA'), ctx.obj({ O: js }));
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100], A: { S: 'URI', URI: PDFString.of('http://evil.example/') } }));
    page.node.set(PDFName.of('Annots'), ctx.obj([link]));
    evil.catalog.set(PDFName.of('OpenAction'), js);
    evil.catalog.set(PDFName.of('Names'), ctx.obj({ JavaScript: ctx.obj({ Names: [PDFString.of('x'), js] }) }));
    const r = await assembleBundle({ form: { template: form, font: FONT, fields: [] }, attachments: [await evil.save()] });
    const out = await PDFDocument.load(r.bytes);
    expect(out.getPageCount()).toBe(2);
    for (const p of out.getPages()) {
      expect(p.node.get(PDFName.of('AA'))).toBeUndefined();
      const annots = p.node.lookup(PDFName.of('Annots'));
      expect(annots === undefined || (annots instanceof PDFArray && annots.size() === 0)).toBe(true); // pdf-lib가 쪽 정규화 때 빈 배열을 둘 수 있다
    }
    for (const k of ['OpenAction', 'AA', 'Names', 'AcroForm']) expect(out.catalog.get(PDFName.of(k))).toBeUndefined();
    const actions = out.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o instanceof PDFDict && (o.get(PDFName.of('S')) !== undefined || o.get(PDFName.of('Subtype')) === PDFName.of('Link')));
    expect(actions).toEqual([]);
    expect(Buffer.from(r.bytes).includes('evil.example')).toBe(false);
  });

  it('L2: 깨진 이미지 첨부는 pdf-lib 원문이 아니라 몇 번째인지 알리는 한국어 TypeError', async () => {
    const broken = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await expect(assembleBundle({ form: { template: form, font: FONT, fields: [] }, attachments: [jpg, broken] })).rejects.toThrow(
      '첨부 1~2번 이미지를 읽지 못했습니다',
    );
  });

  it('채워진 양식 첨부: 보이는 값은 남기고 숨김 위젯 값은 그리지 않는다', async () => {
    const att = async (flags?: number) => {
      const d = await PDFDocument.create({ updateMetadata: false });
      const p = d.addPage([595.28, 841.89]);
      if (flags !== undefined) {
        const t = d.getForm().createTextField('x');
        t.setText('XXXXXXXX');
        t.addToPage(p, { x: 50, y: 700, width: 300, height: 60 });
        t.acroField.getWidgets()[0]!.setFlags(flags);
      }
      const r = await assembleBundle({ form: { template: form, font: FONT, fields: [] }, attachments: [await d.save()] });
      return renderPng(r.bytes, 1, 2);
    };
    const empty = await att();
    expect(diffRatio(await att(2), empty)).toBeLessThanOrEqual(TOLERANCE);
    expect(diffRatio(await att(32), empty)).toBeLessThanOrEqual(TOLERANCE);
    expect(diffRatio(await att(4), empty)).toBeGreaterThan(TOLERANCE); // Print 만 — 보인다
  }, 60_000);
});

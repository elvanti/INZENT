// Node/브라우저 공용 코드. node:* 임포트 금지. pdf-lib·fontkit·바이트는 호출자가 주입한다.
import { PAGE, TEXT_FIELDS, CHECKBOXES, SIGNATURE, DUMMY } from './fields.js';

/**
 * @pdf-lib/fontkit 1.1.1 서브셋 버그 우회. TTFSubset이 glyf 글리프를 원본 길이(홀수 가능)로 이어 붙이고
 * 총길이가 작으면 loca를 short 형식(오프셋/2)으로 써서 홀수 길이 글리프 이후 오프셋이 어긋난다.
 * 각 글리프를 4바이트 배수로 패딩해 우회한다(2~4자 수준이 아니라 다수 글리프가 누락/깨짐).
 */
export function patchFontkit(fontkit) {
  return { ...fontkit, create(...a) {
    const f = fontkit.create(...a); const cs = f.createSubset.bind(f);
    f.createSubset = () => { const s = cs(); const add = s._addGlyph.bind(s);
      s._addGlyph = (gid) => { const r = add(gid); const i = s.glyf.length - 1; const b = s.glyf[i];
        const pad = (4 - (b.length % 4)) % 4;
        if (pad) { const B = b.constructor; s.glyf[i] = B.concat([b, B.alloc(pad)]); s.offset += pad; }
        return r; };
      return s; };
    return f; } };
}

const now = () => performance.now();
const FIXED_DATE = new Date('2026-01-01T00:00:00Z'); // 결정적 출력(Node/브라우저 바이트 비교용)

function fixMeta(doc) {
  doc.setTitle('TASK-071 sample'); doc.setProducer('pdf-overlay-poc'); doc.setCreator('pdf-overlay-poc');
  doc.setCreationDate(FIXED_DATE); doc.setModificationDate(FIXED_DATE);
}

function wrap(font, text, size, maxW) {
  const lines = []; let cur = '';
  for (const ch of text) {
    if (font.widthOfTextAtSize(cur + ch, size) > maxW) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** 칸이 있는 샘플 A4 양식(실제 보험사 양식 대체). 한글 라벨 때문에 폰트가 필요하다. */
export async function buildSampleForm({ PDFDocument, rgb, fontkit }, fontBytes, subset) {
  const doc = await PDFDocument.create(); fixMeta(doc);
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset });
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const line = rgb(0.2, 0.2, 0.2);
  page.drawText('보험금 청구서 (샘플 양식 - PoC용 가상 서식)', { x: 150, y: 790, size: 18, font });
  for (const f of TEXT_FIELDS) {
    page.drawRectangle({ x: f.x, y: f.y, width: f.w, height: f.h, borderColor: line, borderWidth: 0.8 });
    page.drawText(f.label, { x: 50, y: f.y + f.h / 2 - 4, size: 10, font });
  }
  for (const c of CHECKBOXES) {
    page.drawRectangle({ x: c.x, y: c.y, width: c.size, height: c.size, borderColor: line, borderWidth: 0.8 });
    page.drawText(c.label, { x: c.x + c.size + 8, y: c.y + 4, size: 10, font });
  }
  page.drawRectangle({ x: SIGNATURE.x, y: SIGNATURE.y, width: SIGNATURE.w, height: SIGNATURE.h, borderColor: line, borderWidth: 0.8 });
  page.drawText(SIGNATURE.label, { x: 50, y: SIGNATURE.y + SIGNATURE.h / 2 - 4, size: 10, font });
  return doc.save();
}

/** 기존 PDF 위에 좌표 기반 오버레이. 반환: { bytes, timings } */
export async function overlay({ PDFDocument, rgb, fontkit }, formBytes, fontBytes, signaturePng, { subset }) {
  const t = {}; let t0 = now();
  const doc = await PDFDocument.load(formBytes); fixMeta(doc); t.load = now() - t0; t0 = now();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset }); t.embedFont = now() - t0; t0 = now();
  const page = doc.getPage(0);
  const ink = rgb(0, 0, 0.55);
  for (const f of TEXT_FIELDS) {
    const size = 11, pad = 6, text = DUMMY[f.key];
    if (f.multiline) {
      wrap(font, text, size, f.w - pad * 2).forEach((l, i) =>
        page.drawText(l, { x: f.x + pad, y: f.y + f.h - 18 - i * 15, size, font, color: ink }));
    } else {
      page.drawText(text, { x: f.x + pad, y: f.y + f.h / 2 - 4, size, font, color: ink });
    }
  }
  for (const c of CHECKBOXES.filter((c) => c.key !== 'consentThirdParty')) { // 체크 표시(벡터 선)
    const o = { thickness: 2, color: ink };
    page.drawLine({ start: { x: c.x + 3, y: c.y + c.size * 0.5 }, end: { x: c.x + c.size * 0.4, y: c.y + 3 }, ...o });
    page.drawLine({ start: { x: c.x + c.size * 0.4, y: c.y + 3 }, end: { x: c.x + c.size - 2, y: c.y + c.size - 2 }, ...o });
  }
  t.text = now() - t0; t0 = now();
  const img = await doc.embedPng(signaturePng);
  const s = Math.min((SIGNATURE.w - 8) / img.width, (SIGNATURE.h - 8) / img.height);
  page.drawImage(img, { x: SIGNATURE.x + 4, y: SIGNATURE.y + 4, width: img.width * s, height: img.height * s });
  t.image = now() - t0; t0 = now();
  const bytes = await doc.save(); t.save = now() - t0;
  t.total = t.load + t.embedFont + t.text + t.image + t.save;
  return { bytes, timings: t };
}

/** 첨부 N장(JPEG) 페이지 추가 + 메모리 측정용. images: Uint8Array[] (JPEG) */
export async function attachmentsStress({ PDFDocument }, images, dims) {
  const t0 = now();
  const doc = await PDFDocument.create(); fixMeta(doc);
  for (const jb of images) {
    const img = await doc.embedJpg(jb);
    const page = doc.addPage([PAGE.width, PAGE.height]);
    const s = Math.min(PAGE.width / dims.w, PAGE.height / dims.h);
    page.drawImage(img, { x: 0, y: 0, width: dims.w * s, height: dims.h * s });
  }
  const bytes = await doc.save();
  return { bytes, ms: now() - t0 };
}

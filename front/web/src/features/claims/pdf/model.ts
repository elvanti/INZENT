// 청구서 자체 서식 배치(D-053 T2-4, FN-040). UI·플랫폼 비의존(React Native에서도 그대로): 템플릿 값 → 표 행 → A4 칸·오버레이 필드.
// 보험사 원본 양식(ref.claim_form_layout field_map)은 아직 브라우저로 내려오는 경로가 없어(남은 이슈) 모든 대상이 이 자체 서식을 쓴다.
// 평문 값은 이 함수들의 인자·반환값(호출자 메모리)에만 있고 저장·전송·로깅하지 않는다.
import {
  buildRenderModel,
  CLAIM_ACCIDENT_TYPE_LABELS,
  CLAIM_LINE_LABELS,
  rowsText,
  type ClaimTemplate,
  type RenderField,
} from '@bozone/shared';
import type { FormBox, OverlayField } from '@bozone/pdf';
import type { ClaimDetail } from '../model/types';

export interface FormRow {
  label: string;
  value: string;
}
export interface FormSignature {
  /** 예: "피보험자 · 홍길동" */
  label: string;
  png: Uint8Array;
}
export interface ClaimFormInput {
  title: string;
  /** 머리 둘째 줄(수신 보험사·청구 번호) */
  subtitle: string;
  rows: FormRow[];
  signatures: FormSignature[];
  /** 쪽 아래 표시(쪽 번호가 붙는다) */
  footer: string;
}
export interface ClaimFormLayout {
  pages: number;
  boxes: FormBox[];
  fields: OverlayField[];
  /** fields와 같은 순서의 항목 이름(칸 넘침 안내용) */
  labels: string[];
}

const W = 595.28;
const H = 841.89;
const M = 40;
const CW = W - 2 * M;
const LABEL_W = 140;
const PAD = 6;
const SIZE = 10;
const LH = 12.5;
const TOP_FIRST = H - M - 64;
const TOP_NEXT = H - M - 8;
const BOTTOM = M + 22;
const SIG_H = 64;

/** 글자 폭 추정(한글 1em, ASCII 0.62em) × 여유 10%. 실제 줄바꿈·축소는 front/pdf fitText가 하고, 넘치면 overflow로 알린다 */
function estLines(text: string, size: number, maxWidth: number): number {
  return text.split(/\r?\n/).reduce((n, p) => {
    let w = 0;
    for (const ch of p) w += (ch.codePointAt(0)! < 0x80 ? 0.62 : 1) * size;
    return n + Math.max(1, Math.ceil((w * 1.1) / maxWidth));
  }, 0);
}

/** PNG 머리(IHDR)의 가로·세로. 읽지 못하면 null */
export function pngSize(png: Uint8Array): { w: number; h: number } | null {
  if (png.length < 24 || png[12] !== 0x49 || png[13] !== 0x48 || png[14] !== 0x44 || png[15] !== 0x52) return null;
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const w = dv.getUint32(16);
  const h = dv.getUint32(20);
  // 0 크기면 배율이 무한대가 되어 NaN 크기를 그린다 — 읽지 못한 것으로 본다
  return w > 0 && h > 0 ? { w, h } : null;
}

/** 표 행 + 서명 → A4 쪽들의 칸 테두리와 오버레이 필드(쪽을 넘기며 아래로 쌓는다) */
export function layoutClaimForm(input: ClaimFormInput): ClaimFormLayout {
  const boxes: FormBox[] = [];
  const fields: OverlayField[] = [];
  const labels: string[] = [];
  let page = 0;
  let y = TOP_FIRST;
  const text = (label: string, f: Omit<Extract<OverlayField, { kind: 'text' }>, 'kind' | 'page'>) => {
    fields.push({ kind: 'text', page, ...f });
    labels.push(label);
  };
  const room = (h: number) => {
    if (y - h >= BOTTOM) return;
    page += 1;
    y = TOP_NEXT;
  };
  text('제목', { x: M, y: H - M - 18, text: input.title, size: 18, minSize: 12, maxWidth: CW, maxLines: 1 });
  text('머리', {
    x: M,
    y: H - M - 40,
    text: input.subtitle,
    size: 10,
    minSize: 7,
    maxWidth: CW,
    maxLines: 2,
    lineHeight: LH,
  });

  const valueW = CW - LABEL_W - 2 * PAD;
  const maxRowH = TOP_NEXT - BOTTOM;
  for (const r of input.rows) {
    const vl = estLines(r.value, SIZE, valueW);
    const n = Math.min(vl + (vl > 1 ? 1 : 0), Math.floor((maxRowH - 2 * PAD) / LH));
    const h = Math.max(26, n * LH + 2 * PAD);
    room(h);
    boxes.push(
      { page, x: M, y: y - h, width: LABEL_W, height: h },
      { page, x: M + LABEL_W, y: y - h, width: CW - LABEL_W, height: h },
    );
    const base = y - PAD - SIZE * 0.9;
    text(r.label, {
      x: M + PAD,
      y: base,
      text: r.label,
      size: 9.5,
      minSize: 7,
      maxWidth: LABEL_W - 2 * PAD,
      maxLines: Math.max(1, Math.floor((h - 2 * PAD) / LH)),
      lineHeight: LH,
    });
    text(r.label, {
      x: M + LABEL_W + PAD,
      y: base,
      text: r.value,
      size: SIZE,
      minSize: 7,
      maxWidth: valueW,
      maxLines: n,
      lineHeight: LH,
    });
    y -= h;
  }

  if (input.signatures.length) {
    room(28 + SIG_H);
    y -= 10;
    text('서명', { x: M, y: y - 12, text: '서명', size: 12 });
    y -= 18;
    for (const s of input.signatures) {
      room(SIG_H);
      boxes.push(
        { page, x: M, y: y - SIG_H, width: LABEL_W, height: SIG_H },
        { page, x: M + LABEL_W, y: y - SIG_H, width: CW - LABEL_W, height: SIG_H },
      );
      text(s.label, {
        x: M + PAD,
        y: y - PAD - SIZE * 0.9,
        text: s.label,
        size: 9.5,
        minSize: 7,
        maxWidth: LABEL_W - 2 * PAD,
        maxLines: 4,
        lineHeight: LH,
      });
      const boxW = Math.min(220, CW - LABEL_W - 2 * PAD);
      const boxH = SIG_H - 2 * PAD;
      const sz = pngSize(s.png) ?? { w: boxW, h: boxH };
      const k = Math.min(boxW / sz.w, boxH / sz.h);
      fields.push({
        kind: 'image',
        page,
        x: M + LABEL_W + PAD,
        y: y - SIG_H + PAD,
        width: sz.w * k,
        height: sz.h * k,
        png: s.png,
      });
      labels.push(s.label);
      y -= SIG_H;
    }
  }

  const pages = page + 1;
  for (let p = 0; p < pages; p++) {
    fields.push({
      kind: 'text',
      page: p,
      x: M,
      y: M,
      text: `${input.footer} · ${p + 1}/${pages}쪽`,
      size: 8,
      minSize: 6,
      maxWidth: CW,
      maxLines: 1,
    });
    labels.push('쪽 아래');
  }
  return { pages, boxes, fields, labels };
}

const filled = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

function valueText(rf: RenderField): string {
  const label = (v: unknown) => rf.options.find((o) => o.value === v)?.label ?? String(v);
  if (rf.field.type === 'rows') return rowsText(rf.field, rf.value);
  if (Array.isArray(rf.value)) return rf.value.map(label).join(', ');
  if (typeof rf.value === 'boolean') return rf.value ? '예' : '아니오';
  return label(rf.value);
}

/**
 * 청구 → 표 행(고정 항목 + 템플릿에서 보이는 값이 있는 항목). values는 비민감(claim.values) + 이 기기에서 복호화한 민감 값.
 * 선택형은 선택지 이름으로, 여러 선택은 쉼표로 잇는다.
 */
export function claimFormRows(
  claim: Pick<ClaimDetail, 'insuredName' | 'line' | 'accidentType' | 'accidentDate'>,
  template: ClaimTemplate,
  values: Record<string, unknown>,
  attachmentPages: number,
): FormRow[] {
  const context = claim.accidentType ? { accident_type: claim.accidentType } : {};
  const model = buildRenderModel(template, values, { context });
  const rows: FormRow[] = [
    { label: '피보험자', value: claim.insuredName },
    { label: '보험 종류', value: CLAIM_LINE_LABELS[claim.line] },
  ];
  if (claim.accidentType) rows.push({ label: '사고 유형', value: CLAIM_ACCIDENT_TYPE_LABELS[claim.accidentType] });
  if (claim.accidentDate) rows.push({ label: '사고일', value: claim.accidentDate });
  for (const s of model.sections)
    for (const rf of s.fields) if (filled(rf.value)) rows.push({ label: rf.field.label, value: valueText(rf) });
  rows.push({ label: '첨부', value: attachmentPages ? `${attachmentPages}쪽(이 문서 뒤에 이어짐)` : '없음' });
  return rows;
}

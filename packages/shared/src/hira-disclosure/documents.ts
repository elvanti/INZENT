// 표 → 문서 종류 판별 → 줄별 기록. 파일 이름은 보지 않는다(실제 파일은 이름이 제각각이다).
import { normalizeHiraCode } from './kcd.js';
import { extractHiraTable } from './table.js';
import {
  HIRA_DOC_LABEL,
  HiraDocKind,
  type BasicVisit,
  type DetailItem,
  type ExtractedTable,
  type HiraHistory,
  type ParsedHiraDocument,
  type PdfPageText,
  type PrescriptionItem,
  type SummaryRow,
} from './types.js';

/** 머리글로 종류를 정한다. 머리글이 애매하면 제목을 본다. */
export function classifyHiraTable(table: Pick<ExtractedTable, 'title' | 'headers'>): HiraDocKind {
  const h = table.headers.join('|');
  if (h.includes('주상병코드')) return HiraDocKind.BASIC;
  if (h.includes('성분명') || h.includes('약품명')) return HiraDocKind.PRESCRIPTION;
  if (h.includes('진료내역') && h.includes('코드명')) return HiraDocKind.DETAIL;
  if (h.includes('입원(외래)일수')) return HiraDocKind.SUMMARY;
  const t = table.title;
  if (t.includes('기본진료')) return HiraDocKind.BASIC;
  if (t.includes('세부진료')) return HiraDocKind.DETAIL;
  if (t.includes('처방조제')) return HiraDocKind.PRESCRIPTION;
  if (t.includes('진료정보요약')) return HiraDocKind.SUMMARY;
  return HiraDocKind.UNKNOWN;
}

export function parseAmount(s: string): number | null {
  const t = s.replace(/[,\s원]/g, '');
  return /^-?\d+$/.test(t) ? Number(t) : null;
}

/** 'YYYY-M-D' 등 → 'YYYY-MM-DD'. 달력에 없는 날(2025-02-29 등)은 null(그대로 두면 날짜 계산이 다음 달로 넘어간다) */
export function parseDate(s: string): string | null {
  const m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
}

function col(headers: readonly string[], ...keys: string[]): number {
  return headers.findIndex((h) => keys.some((k) => h.includes(k)));
}

function cell(row: readonly string[], i: number): string {
  return i >= 0 ? (row[i] ?? '').trim() : '';
}

const NAME_PREFIX = /^\((양방|한방)\)\s*/;

/** 표 하나를 종류에 맞는 기록으로 바꾼다. */
export function parseHiraTable(table: ExtractedTable, sourceName = ''): ParsedHiraDocument {
  const kind = classifyHiraTable(table);
  const warnings = [...table.warnings];
  const doc: ParsedHiraDocument = {
    kind,
    sourceName,
    title: table.title,
    printedOn: table.printedOn,
    basic: [],
    detail: [],
    prescriptions: [],
    summary: [],
    warnings,
  };
  const h = table.headers;
  if (kind !== HiraDocKind.UNKNOWN && table.title && !table.title.includes(HIRA_DOC_LABEL[kind].slice(0, 4))) {
    warnings.push(`제목('${table.title}')과 머리글로 판별한 종류(${HIRA_DOC_LABEL[kind]})가 다름`);
  }

  const iSeq = col(h, '순번');
  const iDate = col(h, '진료시작일', '진료일', '처방일', '조제일');
  const iProvider = col(h, '병·의원', '병의원', '요양기관', '약국');

  table.rows.forEach((row, n) => {
    const seq = Number(cell(row, iSeq)) || n + 1;
    const where = `${sourceName || HIRA_DOC_LABEL[kind]} ${seq}번`;
    const provider = cell(row, iProvider).replace(/\s+/g, ' ');
    const date = parseDate(cell(row, iDate));
    if (kind !== HiraDocKind.SUMMARY && !date) {
      warnings.push(`${where}: 날짜를 읽지 못해 뺌('${cell(row, iDate)}')`);
      return;
    }
    switch (kind) {
      case HiraDocKind.BASIC: {
        const rawCode = cell(row, col(h, '주상병코드', '상병코드'));
        const nameRaw = cell(row, col(h, '주상병명', '상병명'));
        const { kcd, medicine } = normalizeHiraCode(rawCode);
        const prefix = NAME_PREFIX.exec(nameRaw);
        const days = parseAmount(cell(row, col(h, '내원일수', '입내원일수')));
        if (days === null) warnings.push(`${where}: 내원일수를 읽지 못해 1로 봄`);
        doc.basic.push({
          seq,
          date: date!,
          provider,
          department: cell(row, col(h, '진단과', '진료과')),
          visitType: cell(row, col(h, '입원/외래', '입원외래')),
          rawCode,
          kcd,
          diseaseName: nameRaw.replace(NAME_PREFIX, ''),
          medicine: medicine || ((prefix?.[1] as '양방' | '한방' | undefined) ?? ''),
          days: days ?? 1,
          totalCost: parseAmount(cell(row, col(h, '총진료비'))),
        });
        break;
      }
      case HiraDocKind.DETAIL:
        doc.detail.push({
          seq,
          date: date!,
          provider,
          category: cell(row, col(h, '진료내역')).replace(/\s+/g, ' '),
          name: cell(row, col(h, '코드명')),
          dose: cell(row, col(h, '1회투약량')),
          timesPerDay: cell(row, col(h, '1일투여횟수')),
          totalDays: parseAmount(cell(row, col(h, '총투약일수'))),
        });
        break;
      case HiraDocKind.PRESCRIPTION: {
        const totalDays = parseAmount(cell(row, col(h, '총투약일수')));
        if (totalDays === null) warnings.push(`${where}: 총투약일수를 읽지 못해 0으로 봄`);
        doc.prescriptions.push({
          seq,
          date: date!,
          provider,
          dispenseType: cell(row, col(h, '처방/조제', '처방조제')),
          drugName: cell(row, col(h, '약품명')),
          ingredient: cell(row, col(h, '성분명')),
          dose: cell(row, col(h, '1회투약량')),
          timesPerDay: cell(row, col(h, '1일투여횟수')),
          totalDays: totalDays ?? 0,
        });
        break;
      }
      case HiraDocKind.SUMMARY: {
        const m = /(\d+)\s*\(\s*(\d+)\s*\)/.exec(cell(row, col(h, '입원(외래)일수')));
        doc.summary.push({
          seq,
          provider,
          inpatientDays: m ? Number(m[1]) : 0,
          outpatientDays: m ? Number(m[2]) : 0,
          totalCost: parseAmount(cell(row, col(h, '총진료비'))),
        });
        break;
      }
      default:
        break;
    }
  });
  if (kind === HiraDocKind.UNKNOWN)
    warnings.push(`${sourceName || '문서'}: 심평원 진료정보 4종 중 어느 것인지 알 수 없음`);
  return doc;
}

/** PDF 페이지 글자 → 문서 하나. */
export function parseHiraDocument(pages: readonly PdfPageText[], sourceName = ''): ParsedHiraDocument {
  return parseHiraTable(extractHiraTable(pages), sourceName);
}

/** 여러 문서를 한 사람의 이력으로 합친다. 같은 종류가 두 번 들어오면(분할본) 이어 붙이고, 내용이 똑같은 문서는 한 번만 쓴다. */
export function mergeHiraDocuments(input: readonly ParsedHiraDocument[]): HiraHistory {
  const warnings: string[] = [];
  const seenDocs = new Set<string>();
  const docs = input.filter((d) => {
    const key = JSON.stringify([d.kind, d.basic, d.detail, d.prescriptions, d.summary]);
    if (seenDocs.has(key)) {
      warnings.push(`[${d.sourceName}] 앞 파일과 내용이 같아 한 번만 씀`);
      return false;
    }
    seenDocs.add(key);
    return true;
  });
  const kinds = new Map<HiraDocKind, number>();
  for (const d of docs) {
    kinds.set(d.kind, (kinds.get(d.kind) ?? 0) + 1);
    warnings.push(...d.warnings.map((w) => `[${d.sourceName || HIRA_DOC_LABEL[d.kind]}] ${w}`));
  }
  if (!kinds.has(HiraDocKind.BASIC)) warnings.push('기본진료정보가 없어 상병을 알 수 없음 — 판정 불가에 가까움');
  if (!kinds.has(HiraDocKind.DETAIL)) warnings.push('세부진료정보가 없어 수술·검사 여부를 볼 수 없음');
  if (!kinds.has(HiraDocKind.PRESCRIPTION)) warnings.push('처방조제정보가 없어 투약일수를 볼 수 없음');
  // 출력일은 내용이 같아 뺀 파일까지 모두에서 읽는다(같은 내용을 다른 날 출력했으면 최근 날이 기준일, 어긋남도 알린다)
  const printed = input
    .map((d) => d.printedOn)
    .filter((x): x is string => !!x)
    .sort();
  if (new Set(printed).size > 1)
    warnings.push(
      `출력일이 서로 다른 파일이 섞여 있음(${[...new Set(printed)].join(', ')}) — 같은 사람·같은 날 자료인지 확인`,
    );
  const pick = <K extends 'basic' | 'detail' | 'prescriptions' | 'summary'>(k: K) =>
    docs.flatMap((d) => d[k] as ParsedHiraDocument[K][number][]);
  const basic = pick('basic') as BasicVisit[];
  const summary = pick('summary') as SummaryRow[];
  warnings.push(...crossCheckSummary(basic, summary));
  return {
    basic,
    detail: pick('detail') as DetailItem[],
    prescriptions: pick('prescriptions') as PrescriptionItem[],
    summary,
    printedOn: printed[printed.length - 1] ?? null,
    warnings,
  };
}

/**
 * 진료정보요약(기관별 입원·외래 일수)과 기본진료정보를 대조한다. 어긋나면 표를 잘못 읽었거나 파일이 빠진 것.
 * 둘 중 하나라도 없으면 대조하지 않는다.
 */
export function crossCheckSummary(basic: readonly BasicVisit[], summary: readonly SummaryRow[]): string[] {
  if (!basic.length || !summary.length) return [];
  const key = (s: string) => s.replace(/\s+/g, '');
  const counted = new Map<string, { inp: number; out: number }>();
  for (const v of basic) {
    const c = counted.get(key(v.provider)) ?? { inp: 0, out: 0 };
    if (v.visitType.includes('입원')) c.inp += v.days;
    else c.out += v.days;
    counted.set(key(v.provider), c);
  }
  // 요약도 기관별로 먼저 더한다(한 기관이 여러 줄로 나뉘어 나오면 줄마다 비교해 어긋남을 잘못 알렸다)
  const summed = new Map<string, { provider: string; inp: number; out: number }>();
  for (const s of summary) {
    const c = summed.get(key(s.provider)) ?? { provider: s.provider, inp: 0, out: 0 };
    c.inp += s.inpatientDays;
    c.out += s.outpatientDays;
    summed.set(key(s.provider), c);
  }
  const out: string[] = [];
  for (const [k, s] of summed) {
    const c = counted.get(k) ?? { inp: 0, out: 0 };
    if (c.inp !== s.inp || c.out !== s.out) {
      out.push(
        `진료정보요약과 기본진료정보가 다름: ${s.provider} 요약 입원 ${s.inp}일·외래 ${s.out}일, 기본진료정보 입원 ${c.inp}일·외래 ${c.out}일`,
      );
    }
    counted.delete(k);
  }
  for (const k of counted.keys()) out.push(`기본진료정보의 '${k}'가 진료정보요약에 없음`);
  return out;
}

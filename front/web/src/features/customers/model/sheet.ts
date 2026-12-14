// 엑셀(xlsx)·CSV 파일 → 문자열 표(첫 줄 머리글). 새 의존성 없이 브라우저 기본 기능(DecompressionStream)으로 읽는다.
// xlsx 는 zip 안의 XML 이다. 첫 번째 시트만 읽고, 서식·수식은 보지 않는다(값만).
import { IMPORT_COLUMN_ALIASES } from '@inzent/shared';

export class SheetError extends Error {}

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(data.slice());
      c.close();
    },
  });
  const stream = source.pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** zip 안의 파일들(이름 → 내용). 필요한 이름만 푼다 */
async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  // 끝에서 중앙 디렉터리 끝 표시(0x06054b50)를 찾는다. 주석이 있으면 그만큼 앞에 있다
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--)
    if (u32(bytes, i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new SheetError('엑셀 파일을 읽지 못했습니다. xlsx 또는 CSV 파일인지 확인해 주세요.');
  const count = u16(bytes, end + 10);
  let p = u32(bytes, end + 16);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== 0x02014b50) throw new SheetError('엑셀 파일이 손상되었습니다.');
    const method = u16(bytes, p + 10);
    const size = u32(bytes, p + 20);
    const nameLen = u16(bytes, p + 28);
    const local = u32(bytes, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + u16(bytes, p + 30) + u16(bytes, p + 32);
    if (!want(name)) continue;
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflateRaw(raw));
    else throw new SheetError('지원하지 않는 압축 방식의 엑셀 파일입니다.');
  }
  return out;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function xmlText(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : ENTITY[e.toLowerCase()]!,
  );
}
/** <t> 조각을 이어 붙인다. 일본어 후리가나(<rPh>)는 뺀다 */
const runs = (s: string) =>
  [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((m) => xmlText(m[1]!))
    .join('');

/** 'AB12' → 27(0부터) */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 공유 문자열·시트 XML → 표. 숫자는 지수 표기면 정수로 푼다(주민번호·전화가 숫자 칸이면 그렇게 온다) */
export function sheetXmlToTable(sharedXml: string | null, sheetXml: string): string[][] {
  const shared = sharedXml ? [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]!)) : [];
  const table: string[][] = [];
  for (const row of sheetXml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = /\br="(\d+)"/.exec(row[1]!);
    const at = r ? Number(r[1]) - 1 : table.length;
    const cells: string[] = [];
    let next = 0;
    for (const c of (row[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!;
      const ref = /\br="([A-Z]+\d*)"/.exec(attrs)?.[1];
      const i = ref ? colIndex(ref) : next;
      next = i + 1;
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const body = c[2] ?? '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let text = '';
      if (type === 's') text = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') text = runs(body);
      else if (v !== undefined) text = xmlText(v);
      if (/^-?\d+(\.\d+)?E\+?\d+$/i.test(text) && Number.isInteger(Number(text)))
        text = BigInt(Number(text)).toString();
      cells[i] = text;
    }
    table[at] = Array.from(cells, (x) => x ?? '');
  }
  return Array.from(table, (x) => x ?? []);
}

/** 따옴표를 지키는 CSV(칸 안의 쉼표·줄바꿈·"") */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 파일 내용 → 표. CSV 는 UTF-8 이 아니면 한국어 엑셀 기본(CP949)으로 읽는다 */
export async function readSheet(name: string, bytes: Uint8Array): Promise<string[][]> {
  if (/\.csv$/i.test(name)) {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('euc-kr').decode(bytes);
    }
    return parseCsv(text);
  }
  if (!/\.xlsx$/i.test(name))
    throw new SheetError('xlsx 또는 CSV 파일만 올릴 수 있습니다(예전 xls 는 xlsx 로 저장해 주세요).');
  const files = await unzip(bytes, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheets = [...files.keys()]
    .filter((n) => n.startsWith('xl/worksheets/'))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  if (!sheets.length) throw new SheetError('엑셀 파일에 시트가 없습니다.');
  const dec = new TextDecoder();
  const shared = files.get('xl/sharedStrings.xml');
  return sheetXmlToTable(shared ? dec.decode(shared) : null, dec.decode(files.get(sheets[0]!)!));
}

const headerKey = (h: string) => h.normalize('NFC').replace(/[\s()*·._-]/g, '');
const aliasesOf = (col: keyof typeof IMPORT_COLUMN_ALIASES) => new Set(IMPORT_COLUMN_ALIASES[col].map(headerKey));

/**
 * 엑셀이 숫자로 바꿔 버린 칸을 되돌린다: 생년월일 날짜 일련번호(32874 → 1990-01-01),
 * 앞 0 이 빠진 휴대폰(1012345678 → 01012345678).
 */
export function fixSheetCells(table: string[][]): string[][] {
  const header = table[0] ?? [];
  const birth = aliasesOf('birthDate');
  const phone = aliasesOf('phone');
  const kind = header.map((h) => (birth.has(headerKey(h)) ? 'birth' : phone.has(headerKey(h)) ? 'phone' : null));
  return table.map((row, r) =>
    r === 0
      ? row
      : row.map((cell, i) => {
          const t = cell.trim();
          if (kind[i] === 'birth' && /^\d{4,5}(\.\d+)?$/.test(t)) {
            // 1900 날짜 체계: 1899-12-30 + n일(엑셀의 1900-02-29 버그를 포함한 기준)
            const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86_400_000);
            return d.toISOString().slice(0, 10);
          }
          if (kind[i] === 'phone' && /^1\d{8,9}$/.test(t)) return `0${t}`;
          return cell;
        }),
  );
}

/** 양식 CSV(머리글 한 줄). 엑셀이 한글을 바로 읽게 UTF-8 BOM 을 붙인다 */
export function templateCsv(headers: readonly string[]): string {
  return `\uFEFF${headers.map((h) => (/[",\n]/.test(h) ? `"${h.replace(/"/g, '""')}"` : h)).join(',')}\r\n`;
}

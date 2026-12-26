// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fixSheetCells, parseCsv, readSheet, SheetError, templateCsv } from '../src/features/customers/model/sheet';
import { fakeApi, renderApp, signedIn } from './app-harness';

// F04 고객 엑셀 일괄 등록: xlsx·CSV 읽기(새 의존성 없이), 엑셀이 숫자로 바꾼 칸 되돌리기, 화면 흐름
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const src = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(data.slice());
      c.close();
    },
  });
  const s = src.pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** 시험용 최소 zip(압축 8). CRC 는 읽는 쪽이 보지 않아 0 으로 둔다 */
async function zip(files: Record<string, string>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16((n >>> 16) & 0xffff)];
  let count = 0;
  for (const [name, text] of Object.entries(files)) {
    const nm = [...enc.encode(name)];
    const raw = enc.encode(text);
    const data = [...(await deflateRaw(raw))];
    const offset = locals.length;
    locals.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(8), ...u32(0), ...u32(0));
    locals.push(...u32(data.length), ...u32(raw.length), ...u16(nm.length), ...u16(0), ...nm, ...data);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(8), ...u32(0), ...u32(0));
    central.push(...u32(data.length), ...u32(raw.length), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0));
    central.push(...u16(0), ...u32(0), ...u32(offset), ...nm);
    count++;
  }
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count)];
  end.push(...u32(central.length), ...u32(locals.length), ...u16(0));
  return new Uint8Array([...locals, ...central, ...end]);
}

const SHARED = '<sst><si><t>이름</t></si><si><t>연락처</t></si><si><t>생년월일</t></si><si><r><t>홍</t></r><r><t>길동</t></r></si></sst>';
const SHEET =
  '<worksheet><sheetData>' +
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
  '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>1.012345678E9</v></c><c r="C2"><v>32874</v></c></row>' +
  '<row r="3"><c r="A3" t="inlineStr"><is><t>김&amp;이</t></is></c><c r="C3" t="str"><v>1985-05-05</v></c></row>' +
  '</sheetData></worksheet>';

describe('엑셀·CSV 읽기', () => {
  it('xlsx: 공유 문자열·인라인 문자열·지수 표기 숫자, 빈 칸 자리를 지킨다', async () => {
    const bytes = await zip({ 'xl/sharedStrings.xml': SHARED, 'xl/worksheets/sheet1.xml': SHEET, 'xl/styles.xml': '<x/>' });
    const table = await readSheet('고객.xlsx', bytes);
    expect(table[0]).toEqual(['이름', '연락처', '생년월일']);
    expect(table[1]).toEqual(['홍길동', '1012345678', '32874']);
    expect(table[2]?.[0]).toBe('김&이');
    expect(table[2]?.[2]).toBe('1985-05-05');
    // 엑셀이 숫자로 바꾼 휴대폰(앞 0)·생년월일(날짜 일련번호)을 되돌린다
    expect(fixSheetCells(table)[1]).toEqual(['홍길동', '01012345678', '1990-01-01']);
  });

  it('CSV: 따옴표·줄바꿈 칸, UTF-8 BOM, CP949 파일', async () => {
    expect(parseCsv('이름,메모\r\n홍길동,"쉼표, 있음"\r\n김철수,"줄\n바꿈 ""인용"""\r\n')).toEqual([
      ['이름', '메모'],
      ['홍길동', '쉼표, 있음'],
      ['김철수', '줄\n바꿈 "인용"'],
    ]);
    const bom = new TextEncoder().encode(templateCsv(['이름', '연락처']));
    expect((await readSheet('양식.csv', bom))[0]).toEqual(['이름', '연락처']);
    // '이름' 의 CP949 바이트(0xC0CC 0xB8A7)
    const cp949 = new Uint8Array([0xc0, 0xcc, 0xb8, 0xa7, 0x0d, 0x0a]);
    expect((await readSheet('old.csv', cp949))[0]).toEqual(['이름']);
  });

  it('xls·손상 파일은 알아볼 수 있는 오류로 거절', async () => {
    await expect(readSheet('old.xls', new Uint8Array(10))).rejects.toBeInstanceOf(SheetError);
    await expect(readSheet('broken.xlsx', new Uint8Array(40))).rejects.toBeInstanceOf(SheetError);
  });
});

const CREATED = (id: string, name: string) => ({
  id, ownerUserId: 'u', createdByUserId: 'u', customerType: 'managed', name, phone: null, birthDate: null, gender: null, rrnMasked: null,
  jobCode: null, jobText: null, workplaceName: null, homeAddress: null, homeAddressDetail: null, officeAddress: null, officeAddressDetail: null,
  isDriver: null, memo: null, medicalNote: null, medicalNoteLegacy: false, createdVia: 'excel', version: 1, updatedAt: 'x',
});

describe('일괄 등록 화면', () => {
  it('목록의 [엑셀 일괄 등록]으로 들어가 파일을 검증하고, 오류 행은 빼고 등록, 중복 후보는 건너뛴 수로 보인다', async () => {
    signedIn();
    const api = fakeApi({
      'GET /v1/customers/overview?sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
      'POST /v1/customers': (b) => {
        const body = b as { id: string; fields: { name: string }; createdVia: string; allowDuplicate: boolean };
        if (body.fields.name === '김중복')
          return [409, { error: { code: 'duplicate_candidates', message: '중복', requestId: 'r' }, duplicateIds: ['x'] }];
        return [201, CREATED(body.id, body.fields.name)];
      },
    });
    renderApp('/customers');
    fireEvent.click(await screen.findByRole('button', { name: '엑셀 일괄 등록' }));
    await screen.findByRole('heading', { name: '고객 일괄 등록' });

    const csv = '이름,연락처,생년월일\r\n홍길동,01012345678,1990-01-01\r\n,01099998888,\r\n김중복,01022223333,1985-05-05\r\n\r\n';
    const file = new File([csv], '고객.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('엑셀(.xlsx)·CSV 파일 고르기'), { target: { files: [file] } });
    expect(await screen.findByText(/3행 중 등록 가능 2행, 오류 1행/)).toBeTruthy();
    const bad = screen.getByRole('table', { name: '오류 행' });
    expect(within(bad).getByText('3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '2명 등록' }));
    expect(await screen.findByText('등록 1명, 중복으로 건너뜀 1명, 실패 0명')).toBeTruthy();
    expect(screen.getByText('건너뛴 행: 4')).toBeTruthy();
    const posts = api.calls.filter((c) => c.key === 'POST /v1/customers').map((c) => c.body as Record<string, unknown>);
    expect(posts).toHaveLength(2);
    expect(posts.every((p) => p.createdVia === 'excel' && p.allowDuplicate === false)).toBe(true);
  });

  it("'이름' 열이 없으면 등록 단계 없이 안내만", async () => {
    signedIn();
    fakeApi({});
    renderApp('/customers/import');
    const file = new File(['연락처\r\n01012345678\r\n'], 'x.csv', { type: 'text/csv' });
    fireEvent.change(await screen.findByLabelText('엑셀(.xlsx)·CSV 파일 고르기'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain("'이름' 열이 없습니다"));
    expect(screen.queryByRole('button', { name: /명 등록/ })).toBeNull();
  });
});

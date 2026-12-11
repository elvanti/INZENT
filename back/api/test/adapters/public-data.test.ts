import { describe, expect, it, vi } from 'vitest';
import {
  DataGoKrClient,
  PublicDataError,
  looksLikeKcd,
  parseDiseaseXml,
  parseDrugJson,
} from '../../src/adapters/public-data/data-go-kr.js';

const DISEASE_XML = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
<body><items><item><sickCd>I10</sickCd><sickNm>본태성(일차성) 고혈압</sickNm></item><item><sickCd>I11</sickCd><sickNm><![CDATA[고혈압성 심장병 &amp; 기타]]></sickNm></item></items>
<numOfRows>20</numOfRows><pageNo>1</pageNo><totalCount>42</totalCount></body></response>`;

const DRUG = {
  header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' },
  body: {
    pageNo: 1,
    totalCount: 3,
    numOfRows: 20,
    items: [
      { itemSeq: 200000001, itemName: '가짜정', entpName: '가짜제약', efcyQesitm: '<p>두통에 씁니다.</p>', useMethodQesitm: '1정', atpnWarnQesitm: null, atpnQesitm: '주의', intrcQesitm: '', seQesitm: '', depositMethodQesitm: '실온' },
    ],
  },
};

describe('공공데이터포털 응답 해석', () => {
  it('질병 XML: 코드·이름·전체 건수, CDATA·엔티티 풀기', () => {
    expect(parseDiseaseXml(DISEASE_XML)).toEqual({
      items: [
        { code: 'I10', name: '본태성(일차성) 고혈압' },
        { code: 'I11', name: '고혈압성 심장병 & 기타' },
      ],
      total: 42,
    });
  });
  it('질병 XML: 결과 코드가 00 이 아니면 오류, 형식이 아니면 오류', () => {
    expect(() => parseDiseaseXml('<response><header><resultCode>30</resultCode></header></response>')).toThrow(PublicDataError);
    expect(() => parseDiseaseXml('<html>gateway</html>')).toThrow(PublicDataError);
  });
  it('약 JSON: 항목·전체 건수, HTML 태그 걷기, items.item 꼴도', () => {
    const r = parseDrugJson(DRUG);
    expect(r.total).toBe(3);
    expect(r.items[0]).toMatchObject({ itemSeq: '200000001', name: '가짜정', efficacy: '두통에 씁니다.', warning: '' });
    const wrapped = { response: { header: DRUG.header, body: { ...DRUG.body, items: { item: DRUG.body.items[0] } } } };
    expect(parseDrugJson(wrapped).items.map((i) => i.name)).toEqual(['가짜정']);
    expect(() => parseDrugJson({ header: { resultCode: '99' } })).toThrow(PublicDataError);
  });
  it('코드 모양 판별', () => {
    expect(['I10', 'i10.9', 'K359', 'A00.12'].map(looksLikeKcd)).toEqual([true, true, true, true]);
    expect(['고혈압', 'I', '10', 'II10'].map(looksLikeKcd)).toEqual([false, false, false, false]);
  });
});

describe('DataGoKrClient 요청', () => {
  const capture = (body: string, status = 200) => {
    const urls: URL[] = [];
    const f = (async (u: URL) => {
      urls.push(u);
      return new Response(body, { status });
    }) as unknown as typeof fetch;
    return { urls, f };
  };
  it('질병: 코드면 SICK_CD(3자리는 3단 상병), 이름이면 SICK_NM·4단 상병', async () => {
    const { urls, f } = capture(DISEASE_XML);
    const c = new DataGoKrClient('KEY+/=', f);
    await c.searchDiseases('i10', 1);
    await c.searchDiseases('고혈압', 2);
    const p = urls.map((u) => Object.fromEntries(u.searchParams));
    expect(p[0]).toMatchObject({ serviceKey: 'KEY+/=', diseaseType: 'SICK_CD', sickType: '1', searchText: 'I10', medTp: '1' });
    expect(p[1]).toMatchObject({ diseaseType: 'SICK_NM', sickType: '2', searchText: '고혈압', pageNo: '2' });
  });
  it('제한 시간: 느린 질병명 검색(실측 23초)은 기다리고 nginx(60초)보다는 먼저 끊는다', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await new DataGoKrClient('K', capture(DISEASE_XML).f).searchDiseases('고혈압', 1);
    const ms = spy.mock.calls[0]![0];
    spy.mockRestore();
    expect(ms).toBeGreaterThanOrEqual(30_000);
    expect(ms).toBeLessThan(60_000);
  });
  it('약: ServiceKey(대문자)·type=json, XML 오류 본문·HTTP 오류는 PublicDataError', async () => {
    const ok = capture(JSON.stringify(DRUG));
    await new DataGoKrClient('K', ok.f).searchDrugs(' 가짜 ', 1);
    expect(Object.fromEntries(ok.urls[0]!.searchParams)).toMatchObject({ ServiceKey: 'K', type: 'json', itemName: '가짜' });
    const xmlErr = capture('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>');
    await expect(new DataGoKrClient('K', xmlErr.f).searchDrugs('a', 1)).rejects.toMatchObject({ reason: 'drug_30' });
    await expect(new DataGoKrClient('K', capture('', 500).f).searchDrugs('a', 1)).rejects.toMatchObject({ reason: 'http_500' });
  });
  it('본문 읽기 중 끊겨도(헤더 뒤 연결 종료) PublicDataError(network)', async () => {
    const broken = (async () => {
      const body = new ReadableStream({
        start(c) {
          c.error(new Error('socket hang up'));
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    await expect(new DataGoKrClient('K', broken).searchDiseases('고혈압', 1)).rejects.toMatchObject({ reason: 'network' });
    await expect(new DataGoKrClient('K', broken).searchDrugs('a', 1)).rejects.toMatchObject({ reason: 'network' });
  });
});

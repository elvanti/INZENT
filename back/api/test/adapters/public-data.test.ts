import { describe, expect, it, vi } from 'vitest';
import {
  DataGoKrClient,
  PublicDataError,
  looksLikeKcd,
  parseDiseaseXml,
  parseDrugJson,
  parseFacilityXml,
  networkReason,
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

// 심평원 병원정보서비스 활용가이드(210616)의 응답 예시를 줄인 것(값은 가짜)
const HOSPITAL_XML = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
<body><items><item><addr>서울특별시 가짜구 가짜로 1 (가짜동)</addr><clCd>11</clCd><clCdNm>종합병원</clCdNm><drTotCnt>227</drTotCnt>
<estbDd>20110309</estbDd><hospUrl>http://hospital.example</hospUrl><postNo>02053</postNo><sgguCdNm>가짜구</sgguCdNm><sidoCdNm>서울</sidoCdNm>
<telno>02-0000-0000</telno><XPos>127.09</XPos><YPos>37.61</YPos><yadmNm>가짜의료원 &amp; 센터</yadmNm><ykiho>JDQ4MTg4MSM1MSMk</ykiho></item>
<item><yadmNm>열쇠 없음</yadmNm></item></items><numOfRows>20</numOfRows><pageNo>1</pageNo><totalCount>31</totalCount></body></response>`;
const PHARMACY_XML = `<response><header><resultCode>00</resultCode></header><body><items><item><addr>서울특별시 가짜구 1층</addr><clCdNm>약국</clCdNm><distance>.5478450769582605437588497466708942455</distance>
<telno>02-1111-1111</telno><yadmNm>가짜건강약국</yadmNm><ykiho>PHARM1</ykiho></item></items><totalCount>1</totalCount></body></response>`;

describe('병원·약국 응답 해석', () => {
  it('병원 XML: 이름·종별·주소·전화·홈페이지·의사 수, 요양기호 없는 항목은 뺀다', () => {
    expect(parseFacilityXml(HOSPITAL_XML, 'hospital')).toEqual({
      items: [
        {
          id: 'JDQ4MTg4MSM1MSMk',
          name: '가짜의료원 & 센터',
          kind: '종합병원',
          address: '서울특별시 가짜구 가짜로 1 (가짜동)',
          phone: '02-0000-0000',
          homepage: 'http://hospital.example',
          postNo: '02053',
          openedOn: '20110309',
          doctors: 227,
          distance: null,
          // 동기화용: 종별 코드·지역 코드·좌표(XPos = 경도, YPos = 위도)
          clCd: '11',
          sidoCd: '',
          emdong: '',
          lat: 37.61,
          lng: 127.09,
        },
      ],
      total: 31,
    });
  });
  it('약국 XML: 의사 수·홈페이지가 없으면 null·빈 칸', () => {
    expect(parseFacilityXml(PHARMACY_XML, 'pharmacy').items[0]).toMatchObject({
      name: '가짜건강약국',
      kind: '약국',
      homepage: '',
      doctors: null,
      distance: 1, // 업체 예시의 '.5478…'(m)를 반올림
    });
  });
  it('결과 코드 오류·게이트웨이 오류(returnReasonCode)·형식 오류', () => {
    expect(() => parseFacilityXml('<response><header><resultCode>22</resultCode></header></response>', 'hospital')).toThrow(
      expect.objectContaining({ reason: 'hospital_22' }),
    );
    expect(() =>
      parseFacilityXml('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>', 'pharmacy'),
    ).toThrow(expect.objectContaining({ reason: 'pharmacy_30' }));
    expect(() => parseFacilityXml('<html>gateway</html>', 'pharmacy')).toThrow(expect.objectContaining({ reason: 'pharmacy_format' }));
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
  it('병원: 이름·시도·읍면동·종별·진료과목을 심평원 이름으로, 빈 조건은 보내지 않는다', async () => {
    const { urls, f } = capture(HOSPITAL_XML);
    const c = new DataGoKrClient('K', f);
    await c.searchHospitals({ name: ' 가짜의료원 ', sido: '110000', emdong: '가짜동', kind: '11', dept: '05', page: 2 });
    await c.searchHospitals({ emdong: '가짜동', page: 1 });
    expect(urls[0]!.pathname).toBe('/B551182/hospInfoServicev2/getHospBasisList');
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({
      serviceKey: 'K',
      pageNo: '2',
      numOfRows: '20',
      yadmNm: '가짜의료원',
      sidoCd: '110000',
      emdongNm: '가짜동',
      clCd: '11',
      dgsbjtCd: '05',
    });
    expect(Object.fromEntries(urls[1]!.searchParams)).toEqual({ serviceKey: 'K', pageNo: '1', numOfRows: '20', emdongNm: '가짜동' });
  });
  it('약국: getParmacyBasisList(업체 철자), 종별·진료과목은 넘기지 않는다', async () => {
    const { urls, f } = capture(PHARMACY_XML);
    const r = await new DataGoKrClient('K', f).searchPharmacies({ name: '가짜', kind: '11', dept: '01', page: 1 });
    expect(urls[0]!.pathname).toBe('/B551182/pharmacyInfoService/getParmacyBasisList');
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ serviceKey: 'K', pageNo: '1', numOfRows: '20', yadmNm: '가짜' });
    expect(r.total).toBe(1);
  });
  it('내 주변: xPos = 경도, yPos = 위도(소수 6자리), 반경(m)', async () => {
    const { urls, f } = capture(PHARMACY_XML);
    await new DataGoKrClient('K', f).searchPharmacies({ near: { lat: 37.60765568913871, lng: 127.0965441345503, radius: 500 }, page: 1 });
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({ xPos: '127.096544', yPos: '37.607656', radius: '500' });
  });
  it('연결 실패 원인: 시간 초과는 timeout, 시스템 오류는 network_<코드>, 모르면 network', async () => {
    expect(networkReason(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe('timeout');
    expect(networkReason(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))).toBe('network_ECONNRESET');
    expect(networkReason(new TypeError('fetch failed', { cause: { code: 'https://key=SECRET' } }))).toBe('network');
    expect(networkReason('x')).toBe('network');
    const timeout = (async () => {
      throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    }) as unknown as typeof fetch;
    await expect(new DataGoKrClient('K', timeout).searchHospitals({ name: 'a', page: 1 })).rejects.toMatchObject({ reason: 'timeout' });
  });
  it('동기화 목록: 쪽 크기를 그대로, 진료과목은 병원만, 질병은 코드 앞부분(SICK_CD)', async () => {
    const h = capture(HOSPITAL_XML);
    await new DataGoKrClient('K', h.f).listFacilities('hospital', 3, 1000, '05');
    expect(Object.fromEntries(h.urls[0]!.searchParams)).toEqual({ serviceKey: 'K', pageNo: '3', numOfRows: '1000', dgsbjtCd: '05' });
    const ph = capture(PHARMACY_XML);
    await new DataGoKrClient('K', ph.f).listFacilities('pharmacy', 1, 1000, '05');
    expect(ph.urls[0]!.searchParams.has('dgsbjtCd')).toBe(false);
    const d = capture(DISEASE_XML);
    await new DataGoKrClient('K', d.f).listDiseases('A', '1', 2, 1000);
    expect(Object.fromEntries(d.urls[0]!.searchParams)).toMatchObject({ diseaseType: 'SICK_CD', searchText: 'A', sickType: '1', numOfRows: '1000', pageNo: '2' });
    const m = capture(JSON.stringify(DRUG));
    expect((await new DataGoKrClient('K', m.f).listDrugs(1, 100)).items[0]!.name).toBe('가짜정');
    expect(m.urls[0]!.searchParams.has('itemName')).toBe(false);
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

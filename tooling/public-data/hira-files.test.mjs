import { describe, expect, it } from 'vitest';
import { parsePage } from './easy-drug-download.mjs';
import { detailOf, easyDrugOf, hhmm, parseCsv, records, transitOf } from './hira-files.mjs';

describe('심평원 상세정보 파일 변환', () => {
  it('CSV 따옴표 안의 쉼표·줄바꿈·"" 를 지킨다', () => {
    expect(parseCsv('a,b\r\n"1,2","x""y\nz"\n')).toEqual([
      ['a', 'b'],
      ['1,2', 'x"y\nz'],
    ]);
  });

  it('진료시간은 HHMM 으로, 0·빈칸·이상한 값은 null', () => {
    expect(hhmm('900')).toBe('0900');
    expect(hhmm('1830')).toBe('1830');
    expect(hhmm(' 2400 ')).toBe('2400');
    for (const v of ['', '0', '30', '975', '2500', '9:00']) expect(hhmm(v)).toBeNull();
  });

  it('세부정보 한 줄을 고른 모양으로 바꾼다(요일 0=일요일)', () => {
    const [r] = records(
      [
        '암호화요양기호,진료시작시간_일요일,진료종료시간_일요일,진료시작시간_월요일,진료종료시간_월요일,주차_가능대수,주차_비용 부담여부,응급실_주간_운영여부,응급실_야간_전화번호1,위치_공공건물(장소)명,위치_거리',
        'FAKE1,0,0,900,1800,20,Y,N,02-000-0000,가나역,  2번 출구 ',
      ].join('\n'),
    );
    const d = detailOf(r);
    expect(d.hours).toEqual([null, ['0900', '1800'], null, null, null, null, null]);
    expect(d).toMatchObject({
      ykiho: 'FAKE1',
      parkingSpaces: 20,
      parkingFee: 'paid',
      erDay: false,
      erPhone: '02-000-0000',
      place: '가나역 2번 출구',
    });
    expect(detailOf({ 암호화요양기호: 'X' }).hours).toBeNull();
  });

  it('교통 한 줄', () => {
    expect(transitOf({ 암호화요양기호: 'F', 교통편명: '지하철', 노선번호: '1호선', 하차지점: '가나역' })).toEqual({
      ykiho: 'F',
      mode: '지하철',
      route: '1호선',
      stop: '가나역',
      direction: '',
      distance: '',
      note: '',
    });
  });
});

describe('e약은요', () => {
  const raw = {
    itemSeq: 197000040,
    itemName: '가짜정',
    entpName: '가짜제약',
    efcyQesitm: '<p>이 약은 두통에&nbsp;사용합니다.</p>',
    useMethodQesitm: '1회 1정',
    atpnWarnQesitm: null,
    atpnQesitm: '',
    intrcQesitm: undefined,
    seQesitm: '졸음',
    depositMethodQesitm: '실온',
  };
  it('API 한 건을 DB 모양으로: 숫자 코드는 글자로, 태그·&nbsp; 는 지우고 빈 칸은 빈 글자', () => {
    expect(easyDrugOf(raw)).toEqual({
      itemSeq: '197000040',
      name: '가짜정',
      company: '가짜제약',
      efficacy: '이 약은 두통에 사용합니다.',
      usage: '1회 1정',
      warning: '',
      caution: '',
      interaction: '',
      sideEffect: '졸음',
      storage: '실온',
    });
  });
  it('응답: items 배열·{ item } 두 꼴, 오류 코드는 원인 코드로(키는 싣지 않는다)', () => {
    const ok = (items) => JSON.stringify({ header: { resultCode: '00' }, body: { totalCount: 4700, items } });
    expect(parsePage(ok([raw]))).toEqual({ items: [raw], total: 4700 });
    expect(parsePage(ok({ item: raw })).items).toHaveLength(1);
    expect(() =>
      parsePage('<OpenAPI_ServiceResponse><returnReasonCode>30</returnReasonCode></OpenAPI_ServiceResponse>'),
    ).toThrow(/원인 코드 30/);
    expect(() => parsePage(JSON.stringify({ header: { resultCode: '22', resultMsg: '한도 초과' } }))).toThrow(
      /22: 한도 초과/,
    );
  });
});

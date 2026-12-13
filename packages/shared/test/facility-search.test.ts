import { describe, expect, it } from 'vitest';
import { addressArea, departmentCode, emdongCandidates, parseSubjects } from '../src/facility-search/index.js';

// 고객 주소 → 병원·약국 찾기 지역(시도 코드·읍면동). 주소는 가짜 예시
describe('addressArea', () => {
  it('도로명 주소: 끝 괄호의 첫 이름(쉼표 뒤 건물 이름은 버린다)', () => {
    expect(addressArea('서울특별시 중랑구 봉화산로 215, 1층 (신내동)')).toEqual({ sido: '110000', sidoLabel: '서울', emdong: '신내동' });
    expect(addressArea('부산 해운대구 가짜로 1 (좌동, 가짜아파트)')).toMatchObject({ sido: '210000', emdong: '좌동' });
  });
  it('지번 주소: 시군구 다음 동·읍·면, 번호 붙은 동은 그대로(서버가 번호 뗀 이름도 같이 찾는다)', () => {
    expect(addressArea('경기도 성남시 분당구 정자동 1-2')).toMatchObject({ sido: '310000', emdong: '정자동' });
    expect(addressArea('서울 강남구 역삼1동 123-4')).toMatchObject({ emdong: '역삼1동' });
    expect(addressArea('부산광역시 강서구 대저1동 1')).toMatchObject({ emdong: '대저1동' });
    expect(addressArea('경기 양평군 양평읍 양근리 1')).toMatchObject({ emdong: '양평읍' });
    expect(addressArea('서울시 중구 을지로1가 1')).toMatchObject({ emdong: '을지로1가' });
  });
  it('여러 이름의 시도: 줄임말·특별자치도·세종', () => {
    expect(addressArea('강원특별자치도 춘천시 효자동 1')).toMatchObject({ sido: '320000' });
    expect(addressArea('전북특별자치도 전주시 완산구 중앙동 1')).toMatchObject({ sido: '350000', emdong: '중앙동' });
    expect(addressArea('세종특별자치시 가짜로 1 (어진동)')).toMatchObject({ sido: '410000', sidoLabel: '세종', emdong: '어진동' });
  });
  it('못 찾으면 null: 빈 값, 시도 없음, 괄호 없는 도로명, 건물 동 번호만', () => {
    expect(addressArea(null)).toBeNull();
    expect(addressArea('')).toBeNull();
    expect(addressArea('중랑구 신내동 1')).toBeNull();
    expect(addressArea('서울특별시 중랑구 봉화산로 215')).toBeNull();
    expect(addressArea('서울특별시 중랑구 봉화산로 215 101동 202호')).toBeNull();
  });
});

describe('emdongCandidates', () => {
  it('행정동 번호(역삼1동)는 법정동(역삼동)도, 자료에 번호째 있는 동(대저1동)은 그 이름도 찾는다', () => {
    expect(emdongCandidates('역삼1동')).toEqual(['역삼1동', '역삼동']);
    expect(emdongCandidates('대저2동')).toEqual(['대저2동', '대저동']);
    expect(emdongCandidates('신내동')).toEqual(['신내동']);
    expect(emdongCandidates('을지로1가')).toEqual(['을지로1가']);
  });
});

describe('진료과목 마스터', () => {
  it('이름을 코드로(··띄어쓰기 무시, 바뀐 이름), 모르는 이름은 null', () => {
    expect(departmentCode('내과')).toBe('01');
    expect(departmentCode('한방안·이비인후·피부과')).toBe('83');
    expect(departmentCode('심장혈관흉부외과')).toBe('07');
    expect(departmentCode('치과')).toBeNull();
  });
  it('과목 목록 글자를 나눈다(괄호 = 전문의 수)', () => {
    expect(parseSubjects('내과|정형외과(2)| |한방안·이비인후·피부과(1)')).toEqual([
      { name: '내과', specialists: null },
      { name: '정형외과', specialists: 2 },
      { name: '한방안·이비인후·피부과', specialists: 1 },
    ]);
  });
});

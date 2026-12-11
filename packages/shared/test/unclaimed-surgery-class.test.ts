import { describe, expect, it } from 'vitest';
import { riderClassOf, surgeryClassOf } from '../src/unclaimed/domain/surgery-class.js';

// 표준 1~5종 수술분류표(생명보험 약관 별표, 라이나생명 수술보장특약 약관 별표3 대조).
// 이름만으로 확실한 것만 종을 정하고, 애매하면 null(지금처럼 확인 필요)로 둔다.
describe('surgeryClassOf', () => {
  it.each([
    ['결장경하 종양 수술-폴립 절제술', null, 2, '88-2'], // 내시경 수술, 복부장기
    ['위내시경하 점막하 절제술', null, 2, '88-2'],
    ['관절경하 연골성형술', null, 2, '88-2'], // 사지관절 내시경
    ['방광경하 종양절제술', null, 1, '88-3'], // 비뇨기 내시경
    ['경피적 관상동맥 스텐트 삽입술', null, 3, '88-1'], // 심장 카테터
    ['백내장 수정체 유화술', null, 1, '71'],
    ['편도절제술', null, 1, '17'],
    ['충수절제술', null, 2, '41'],
    ['복강경하 충수절제술', null, 2, '41'], // 복강경은 해당 부위로
    ['서혜부 탈장 근치술', null, 1, '39'],
    ['치핵근치술', null, 1, '44'],
    ['복강경하 담낭절제술', null, 3, '36'],
    ['갑상선 엽절제술', null, 3, '57'],
    ['제왕절개만출술', null, 1, '54'],
    ['체외충격파쇄석술', null, 2, '87'],
    ['수지 관혈적 정복술', null, 1, '13-1'],
    ['경골 관혈적 정복술', null, 2, '13-2'],
    ['아킬레스건 봉합술', null, 1, '14'],
  ] as const)('%s → %i종(%s항)', (name, kcd, cls, item) => {
    expect(surgeryClassOf(name, kcd)).toEqual({ cls, item });
  });

  it('악성신생물: 내시경·카테터 수술 3종(Ⅱ-2), 기타피부암(C44)·관혈 수술은 정하지 않는다', () => {
    expect(surgeryClassOf('위내시경하 점막하 절제술', 'C16.0')).toEqual({ cls: 3, item: '암 2' });
    expect(surgeryClassOf('위 전절제술', 'C16.0')).toBeNull(); // 근치 여부를 이름으로 모름(5종/3종)
    expect(surgeryClassOf('피부 종양 절제술', 'C44.3')).toBeNull();
  });

  // 표준 표 항목은 없지만 보험사들이 보통 1종으로 지급한다(설계사 확인, 2026-12-08)
  it('하비갑개 수술·피부 양성종양 적출은 통상 1종', () => {
    expect(surgeryClassOf('하비갑개점막하절제술[중비갑개점막하 절제술포함]', null)).toEqual({ cls: 1, item: '통상' });
    expect(surgeryClassOf('피부양성종양적출술(기타근육층에달하는것)', null)).toEqual({ cls: 1, item: '통상' });
  });

  it('분류표에 없는 처치는 none, 모르는 이름은 null', () => {
    expect(surgeryClassOf('교합조정술[1치당]', null)).toBe('none'); // 치과 처치 제외
    expect(surgeryClassOf('알수없는수술', null)).toBeNull();
    expect(surgeryClassOf('복강경하 자궁근종 절제술', null)).toEqual({ cls: 2, item: '52' });
  });
});

describe('riderClassOf', () => {
  it.each([
    ['1-5종수술특약(3종)(갱신형) 무배당 최초계약', 3],
    ['질병2종수술비', 2],
    ['상해 5종 수술비', 5],
    ['1~5종수술비', null],
    ['3종질병수술', 3],
    ['질병수술비', null],
    ['질병1종~5종수술비', null],
    ['질병1~3종수술비', null],
    ['1~5종수술특약(3종)', 3],
  ] as const)('%s → %s', (name, cls) => {
    expect(riderClassOf(name)).toBe(cls);
  });
});

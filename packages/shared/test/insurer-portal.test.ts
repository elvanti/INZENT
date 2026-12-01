import { describe, expect, it } from 'vitest';
import {
  INSURERS,
  filterInsurers,
  insurerInitials,
  parseFavorites,
  safeUrl,
  telHref,
  toInsurerChoseong,
  toggleFavorite,
} from '../src/insurer-portal/index.js';

describe('insurer-portal 데이터', () => {
  it('43곳: 손보 13(라이나손해 포함) · 생보 21(IBK연금 안내 전용 포함) · 공제 6 · 기타 3, id 는 겹치지 않는다', () => {
    const count = (c: string) => INSURERS.filter((i) => i.category === c).length;
    expect([count('nonlife'), count('life'), count('mutual'), count('other')]).toEqual([13, 21, 6, 3]);
    expect(new Set(INSURERS.map((i) => i.id)).size).toBe(43);
  });

  it('모든 주소는 http(s), 모든 번호는 전화 링크가 된다', () => {
    for (const i of INSURERS) {
      for (const l of [...i.design, ...i.policy]) expect(safeUrl(l.url), `${i.name} ${l.url}`).not.toBeNull();
      for (const n of [...i.phones, ...i.fax]) expect(telHref(n.number), `${i.name} ${n.number}`).not.toBeNull();
      expect(i.design.length && i.phones.length).toBeTruthy();
      if (i.infoOnly) continue; // 안내만(홈페이지·고객센터) 보이는 곳은 약관·청구 칸이 없다
      expect(i.policy.length).toBeTruthy();
      expect(i.fax.length > 0 || !!i.faxNote, `${i.name} 청구 안내 없음`).toBe(true);
    }
  });
});

describe('insurer-portal 동작', () => {
  it('초성·이름·영문 검색과 탭', () => {
    expect(toInsurerChoseong('삼성화재')).toBe('ㅅㅅㅎㅈ');
    expect(filterInsurers('all', 'ㅅㅅㅎ', []).map((i) => i.name)).toEqual(['삼성화재']);
    expect(filterInsurers('nonlife', 'db', []).map((i) => i.id)).toEqual(['db-insurance']);
    expect(filterInsurers('life', '라이나', []).map((i) => i.id)).toEqual(['lina-life']);
    expect(filterInsurers('mutual', '', [])).toHaveLength(6);
    expect(filterInsurers('other', '', [])).toHaveLength(3);
    expect(filterInsurers('favorites', '', ['kb-life', 'aia-life']).map((i) => i.id)).toEqual(['kb-life', 'aia-life']);
  });

  it('IBK연금은 안내만(홈페이지·고객센터)', () => {
    const ibk = INSURERS.find((i) => i.id === 'ibk-pension');
    expect([ibk?.infoOnly, ibk?.design.map((l) => l.url), ibk?.phones.map((n) => n.number), ibk?.fax.length]).toEqual([
      true,
      ['https://www.ibki.co.kr/'],
      ['1644-4117'],
      0,
    ]);
  });

  it('전화 링크와 주소 검사', () => {
    expect(telHref('02-3709-8602~3')).toBe('tel:0237098602');
    expect(telHref('1588-5114')).toBe('tel:15885114');
    expect(telHref('콜센터 상담')).toBeNull();
    expect(safeUrl('javascript:alert(1)')).toBeNull();
  });

  it('즐겨찾기 저장값은 아는 id 만 남긴다', () => {
    expect(parseFavorites('["kb-life","nope","kb-life"]')).toEqual(['kb-life']);
    expect(parseFavorites('{깨진')).toEqual([]);
    expect(parseFavorites({ a: 1 })).toEqual([]);
    expect(toggleFavorite(toggleFavorite([], 'kb-life'), 'kb-life')).toEqual([]);
  });

  it('로고 대신 쓰는 배지 글자', () => {
    expect(insurerInitials('NH농협손해보험')).toBe('NH');
    expect(insurerInitials('삼성화재')).toBe('삼성');
  });
});

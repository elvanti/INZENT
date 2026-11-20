// 골든 테스트 예시. 복사 위치: packages/shared/test/<…>/__name__/__name__.test.ts
// 형식을 다루는 engine은 입력·기대 출력을 고정한 골든 벡터를 두고, 구버전 입력도 계속 통과시킨다.
import { describe, expect, it } from 'vitest';
// TODO: 복사 위치에 맞게 import 경로를 고친다(승격 전 incubating: '../../src/incubating/__name__/index', 승격 후 engines).
import { is__Name__Valid } from '../../src/incubating/__name__/index';

const NOW = new Date('2026-01-31T00:00:00Z');

const GOLDEN: { name: string; input: { grantedAt: string; validDays: number }; expected: boolean }[] = [
  { name: '정상: 기간 안', input: { grantedAt: '2026-01-01T00:00:00Z', validDays: 30 }, expected: true },
  { name: '경계: 정확히 만료일', input: { grantedAt: '2026-01-01T00:00:00Z', validDays: 30 }, expected: true },
  { name: '경계: 하루 지남', input: { grantedAt: '2025-12-31T00:00:00Z', validDays: 30 }, expected: false },
  { name: '오류 사례: 미래 부여', input: { grantedAt: '2026-02-01T00:00:00Z', validDays: 30 }, expected: false },
];

describe('__name__ 골든', () => {
  for (const g of GOLDEN) {
    it(g.name, () => {
      expect(is__Name__Valid(g.input, NOW)).toBe(g.expected);
    });
  }
});

// 중복 고객 판별(경고용, 등록을 막지 않는다). 기준: 이름+생년월일+성별+연락처(scope-draft §5-6).
// 주민번호 일치 확인은 브라우저에서 복호화한 뒤 따로 한다(블라인드 인덱스 없음). 여기서는 하지 않는다.
import { normalizeName } from './normalize.js';
import type { Customer, CustomerFields } from './types.js';

type DedupSource = Pick<CustomerFields, 'name' | 'birthDate' | 'gender' | 'phone'>;

/** 네 값이 모두 있어야 키를 만든다. 하나라도 없으면 null(판별 불가 → 중복으로 보지 않는다). */
export function customerDedupKey(c: DedupSource): string | null {
  const name = normalizeName(c.name).replace(/\s+/g, '');
  if (!name || !c.birthDate || !c.gender || !c.phone) return null;
  return [name, c.birthDate, c.gender, c.phone].join('|');
}

/**
 * 새로 등록(또는 수정)하려는 값과 같은 고객을 찾는다. 삭제된 고객은 보지 않는다.
 * 수정할 때는 excludeId 로 자기 자신을 뺀다.
 */
export function findDuplicatesOf(
  candidate: DedupSource,
  customers: readonly Customer[],
  excludeId?: string,
): Customer[] {
  const key = customerDedupKey(candidate);
  if (key === null) return [];
  return customers.filter((c) => c.deletedAt === null && c.id !== excludeId && customerDedupKey(c) === key);
}

/** 목록 안의 중복 묶음(2명 이상). 엑셀 일괄 등록 검증 리포트용. */
export function findDuplicateGroups(customers: readonly Customer[]): Customer[][] {
  const groups = new Map<string, Customer[]>();
  for (const c of customers) {
    if (c.deletedAt !== null) continue;
    const key = customerDedupKey(c);
    if (key === null) continue;
    const g = groups.get(key);
    if (g) g.push(c);
    else groups.set(key, [c]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

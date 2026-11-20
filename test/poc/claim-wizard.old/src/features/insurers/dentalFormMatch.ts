// 치과치료확인서 파일 이름 ↔ 보험사 짝짓기.
// 이름이 일부만 겹치는 보험사가 많다(DB생명·KDB생명, 삼성화재·삼성생명, KB손해보험·KB라이프생명).
// 그래서 정확히 같은 이름을 먼저 찾고, 일부만 겹칠 때는 후보가 하나일 때만 짝짓는다. 애매하면 건너뛰고 알린다.
import { shortName, type Insurer } from '../../data/insurers';

export interface DentalMatchResult {
  /** 보험사 id → 파일 이름 */
  matched: Map<string, string>;
  /** 여러 보험사에 걸려 건너뛴 파일 */
  ambiguous: { file: string; candidates: string[] }[];
  /** 이미 다른 파일과 짝지어진 보험사를 가리키는 파일 */
  duplicates: string[];
  /** 맞는 보험사가 없는 파일 */
  unmatched: string[];
}

const SUFFIX = /[_\-\s]*(치과치료확인서|치과진료확인서|치아보험|치료확인서|확인서|양식).*$/;

/** '교보라이프플래닛_치과치료확인서.pdf' → '교보라이프플래닛' */
export function fileKey(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(SUFFIX, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

const insurerKey = (name: string) => shortName(name).replace(/\s+/g, '').toLowerCase();

function candidatesFor(key: string, insurers: readonly Pick<Insurer, 'id' | 'name'>[]) {
  const keyed = insurers.map((i) => ({ insurer: i, name: insurerKey(i.name) }));
  const exact = keyed.filter((k) => k.name === key);
  if (exact.length > 0) return exact;
  // 파일 이름이 보험사 이름을 품고 있으면 가장 긴(가장 구체적인) 이름을 고른다.
  const contained = keyed.filter((k) => key.includes(k.name));
  if (contained.length > 0) {
    const longest = Math.max(...contained.map((k) => k.name.length));
    return contained.filter((k) => k.name.length === longest);
  }
  // 파일 이름이 보험사 이름의 일부(줄임)인 경우.
  return keyed.filter((k) => k.name.includes(key));
}

export function matchDentalForms(
  insurers: readonly Pick<Insurer, 'id' | 'name'>[],
  fileNames: readonly string[],
): DentalMatchResult {
  const result: DentalMatchResult = { matched: new Map(), ambiguous: [], duplicates: [], unmatched: [] };
  for (const file of fileNames) {
    const key = fileKey(file);
    const candidates = key ? candidatesFor(key, insurers) : [];
    const [only] = candidates;
    if (!only) result.unmatched.push(file);
    else if (candidates.length > 1) {
      result.ambiguous.push({ file, candidates: candidates.map((c) => c.insurer.name) });
    } else if (result.matched.has(only.insurer.id)) result.duplicates.push(file);
    else result.matched.set(only.insurer.id, file);
  }
  return result;
}

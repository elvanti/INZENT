// 새 청구 쿼리 프리필(?insurer=&accidentDate=, 미청구 찾기 [청구]에서 넘어옴). 아는 값만 채우고 모르는 값은 버린다.
import { CLAIM_INSURER_GROUPS, type ClaimInsurerGroup, type InsuranceLine } from '@inzent/shared';

export interface ClaimPrefill {
  accidentDate?: string;
  line?: InsuranceLine;
  group?: { kind: ClaimInsurerGroup; code: string; line: InsuranceLine };
}

const squash = (s: string) => s.replace(/\s|\(주\)|주식회사/g, '');
const validDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** lines = 이 화면에서 고를 수 있는 업권. 공제·기타 보험사는 이름이 맞으면 그 보험사, 아니면 이름으로 생명·손해만 고른다 */
export function claimPrefillOf(params: URLSearchParams, lines: readonly InsuranceLine[]): ClaimPrefill {
  const out: ClaimPrefill = {};
  const date = params.get('accidentDate') ?? '';
  if (validDate(date)) out.accidentDate = date;
  const insurer = squash(params.get('insurer') ?? '');
  if (!insurer) return out;
  for (const kind of Object.keys(CLAIM_INSURER_GROUPS) as ClaimInsurerGroup[]) {
    const hit = CLAIM_INSURER_GROUPS[kind].insurers.find((i) => insurer.startsWith(squash(i.name)));
    if (hit && lines.includes(hit.line)) return { ...out, group: { kind, code: hit.code, line: hit.line } };
  }
  const line: InsuranceLine | null = /생명/.test(insurer) ? 'life' : /손해|화재|손보/.test(insurer) ? 'non_life' : null;
  if (line && lines.includes(line)) out.line = line;
  return out;
}

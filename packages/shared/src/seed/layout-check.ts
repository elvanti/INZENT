// 배치(fieldMap)가 템플릿과 맞는지: 출처의 필드·당사자·선택지·표 칸이 템플릿에 있는가. 시드 검증과 내부 작업자 도구(게시 전 검사)가 같이 쓴다.
import type { ClaimTemplate } from '../templates/index.js';
import type { SeedClaimFormLayout } from './schemas.js';

export function layoutIssues(fieldMap: SeedClaimFormLayout['fieldMap'], tpl: ClaimTemplate<string>): string[] {
  const out: string[] = [];
  const fields = new Map(tpl.fields.map((x) => [x.key, x]));
  const parties = new Map(tpl.parties.map((p) => [p.role as string, p]));
  fieldMap.forEach((it, idx) => {
    const where = `fieldMap.${idx}(${it.source})`;
    const [head, a, b] = it.source.split('.');
    if (it.kind === 'table') {
      // 표: rows 필드의 칸·선택지만
      const fld = fields.get(a!);
      if (!fld || fld.type !== 'rows') return void out.push(`${where}: 템플릿에 반복 행 필드 ${a}가 없다`);
      const cols = new Map((fld.columns ?? []).map((c) => [c.key, c]));
      for (const c of it.columns) {
        const [ck, part] = c.key.split('.');
        const col = cols.get(ck!);
        if (!col) out.push(`${where}: 칸 ${ck}가 ${a}에 없다`);
        else if (part && col.type !== 'date') out.push(`${where}: ${ck}.${part}는 날짜 칸에만`);
        else if (c.kind === 'check' && !(c.value && col.options?.some((o) => o.value === c.value)))
          out.push(`${where}: 체크 칸 ${ck}의 값 ${c.value ?? '(없음)'}이 선택지에 없다`);
        else if ((c.kind === 'digits') !== (c.cells !== undefined))
          out.push(`${where}: ${ck}의 cells 는 digits 칸에만, digits 칸에는 꼭`);
        else if (c.lines !== undefined && (c.kind !== 'text' || c.w === undefined))
          out.push(`${where}: ${ck}의 lines 는 w 가 있는 글자 칸에만`);
        else if (c.map) {
          for (const v of Object.keys(c.map))
            if (!col.options?.some((o) => o.value === v)) out.push(`${where}: map 값 ${v}가 칸 ${ck} 선택지에 없다`);
        }
        if (c.fallbackKey && !cols.has(c.fallbackKey)) out.push(`${where}: fallbackKey ${c.fallbackKey}가 ${a}에 없다`);
      }
      if (it.match) {
        const col = cols.get(it.match.key);
        if (!col?.options) out.push(`${where}: match 칸 ${it.match.key}는 선택형 칸이어야 한다`);
        else
          for (const v of it.match.in)
            if (!col.options.some((o) => o.value === v)) out.push(`${where}: match 값 ${v}가 선택지에 없다`);
      }
      return;
    }
    if (head === 'field') {
      const fld = fields.get(a!);
      if (!fld) out.push(`${where}: 템플릿에 필드 ${a}가 없다`);
      else if (b === 'hour' ? fld.type !== 'time' : b !== undefined && fld.type !== 'date')
        out.push(`${where}: .${b}는 ${b === 'hour' ? '시각' : '날짜'} 필드에만`);
      else if (
        it.kind === 'check' &&
        fld.options &&
        it.value !== undefined &&
        !fld.options.some((o) => o.value === it.value)
      )
        out.push(`${where}: 옵션 값 ${it.value}가 필드 ${a}에 없다`);
    } else if (head === 'claim' && a === 'accident_type') {
      // 청구 첫 화면의 사고 유형(claims.accident_type): 양식의 □질병 □상해(재해) □교통 체크칸
      if (it.kind !== 'check' || !['disease', 'injury', 'traffic'].includes(it.value ?? ''))
        out.push(`${where}: claim.accident_type 은 check 칸, value 는 disease·injury·traffic`);
    } else if (head === 'party') {
      const p = parties.get(a!);
      if (!p) out.push(`${where}: 템플릿에 당사자 역할 ${a}가 없다`);
      else if (b === 'signature' && !p.signature) out.push(`${where}: ${a}는 서명 대상이 아니다`);
    }
  });
  return out;
}

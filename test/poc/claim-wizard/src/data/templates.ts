// 프로토타입 템플릿 등록부. templates/<line>/v<N>.json 을 모두 읽어 엔진(@bozone/shared)으로 검증한다.
// 새 종목은 JSON 파일 한 장을 templates/ 에 넣으면 코드 수정 없이 화면에 나온다.
import { INSURANCE_LINES, parseTemplate, type ClaimTemplate } from '@bozone/shared';

/**
 * 프로토타입이 쓰는 업권. dental(치아보험 전용)은 팀 스키마의 app.insurance_line 에 없는 프로토타입 전용 값이다.
 * 정식 데이터(data/claim-templates)로 옮기려면 스키마 결정이 먼저 필요하다.
 */
export const PROTOTYPE_LINES = [...INSURANCE_LINES, 'dental'] as const;

export type Template = ClaimTemplate<string>;

export interface TemplateEntry {
  /** `<line>/v<version>` */
  id: string;
  template: Template;
  builtin: boolean;
}

export const templateId = (t: Pick<Template, 'line' | 'version'>): string => `${t.line}/v${t.version}`;
export const templatePath = (id: string): string => `templates/${id}.json`;

const files = import.meta.glob<unknown>('../../templates/*/v*.json', { eager: true, import: 'default' });
const LINE_ORDER = ['non_life', 'dental', 'life', 'pet', 'liability'];
const rank = (line: string) => (LINE_ORDER.includes(line) ? LINE_ORDER.indexOf(line) : LINE_ORDER.length);

function loadBuiltin(): TemplateEntry[] {
  const entries = Object.entries(files).map(([file, raw]): TemplateEntry => {
    const parsed = parseTemplate(raw, { lines: PROTOTYPE_LINES });
    if (!parsed.ok) throw new Error(`템플릿 오류 ${file}\n${parsed.issues.join('\n')}`);
    const id = templateId(parsed.template);
    if (!file.endsWith(`/${id}.json`)) throw new Error(`템플릿 경로와 내용이 다르다: ${file} ≠ ${id}`);
    return { id, template: parsed.template, builtin: true };
  });
  return entries.sort(
    (a, b) => rank(a.template.line) - rank(b.template.line) || a.id.localeCompare(b.id, 'en', { numeric: true }),
  );
}

export const BUILTIN_TEMPLATES: TemplateEntry[] = loadBuiltin();

export type RegisterResult = { ok: true; list: TemplateEntry[]; id: string } | { ok: false; issues: string[] };

/**
 * 편집기에서 만든 템플릿을 검증해 등록한다. 새 업권을 시험할 수 있게 업권은 열어 둔다.
 * 게시된(published) 템플릿은 고칠 수 없다. 바꾸려면 version 을 올려 새로 등록한다.
 */
export function registerTemplate(list: TemplateEntry[], raw: unknown): RegisterResult {
  const parsed = parseTemplate(raw, { lines: 'any' });
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const id = templateId(parsed.template);
  const index = list.findIndex((e) => e.id === id);
  if (list[index]?.template.status === 'published') {
    return { ok: false, issues: [`${id} 는 게시된 템플릿이라 고칠 수 없습니다. version 을 올려 새로 등록하세요.`] };
  }
  const entry: TemplateEntry = { id, template: parsed.template, builtin: false };
  const next = index >= 0 ? list.map((e, i) => (i === index ? entry : e)) : [...list, entry];
  return { ok: true, list: next, id };
}

const [firstBuiltin] = BUILTIN_TEMPLATES;
if (!firstBuiltin) throw new Error('templates/ 폴더에 템플릿이 하나도 없다.');
/** 선택한 템플릿을 찾지 못할 때 쓰는 기본 템플릿(목록의 첫 번째). */
export const DEFAULT_TEMPLATE: TemplateEntry = firstBuiltin;

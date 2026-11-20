// data/claim-templates 의 JSON 을 빌드 시점에 번들한다(엔진 README: JSON 을 parseTemplate 로 로드).
import { parseTemplate, type ClaimTemplate } from '@bozone/shared';

const files = import.meta.glob<unknown>('../../../../../data/claim-templates/*/v*.json', {
  eager: true,
  import: 'default',
});

export interface TemplateEntry {
  id: string;
  template: ClaimTemplate;
}

export function loadTemplates(raws: Record<string, unknown> = files): TemplateEntry[] {
  return Object.entries(raws)
    .map(([file, raw]) => {
      const r = parseTemplate(raw);
      if (!r.ok) throw new Error(`템플릿 오류 ${file}: ${r.issues.join('; ')}`);
      return { id: `${r.template.line}/v${r.template.version}`, template: r.template as ClaimTemplate };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export const TEMPLATES = loadTemplates();

// data/claim-templates 의 JSON 을 빌드 시점에 번들한다(엔진 README: JSON 을 parseTemplate 로 로드).
import { parseTemplate, type ClaimTemplate } from '@inzent/shared';

// .old 표식(참조 전용, ARCHITECTURE.md §9): 디렉터리 `x.old/`와 파일 `v1.old.json`을 뺀다.
const files = import.meta.glob<unknown>(
  [
    '../../../../../../data/claim-templates/*/v*.json',
    '!../../../../../../data/claim-templates/*.old/**',
    '!../../../../../../data/claim-templates/**/*.old.*',
  ],
  {
    eager: true,
    import: 'default',
  },
);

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
    .sort((a, b) => a.template.line.localeCompare(b.template.line) || a.template.version - b.template.version);
}

export const TEMPLATES = loadTemplates();

export function latestTemplateOf(
  line: string,
  templates: readonly TemplateEntry[] = TEMPLATES,
): TemplateEntry | undefined {
  const ofLine = templates.filter((t) => t.template.line === line);
  const published = ofLine.filter((t) => t.template.status === 'published');
  return [...(published.length > 0 ? published : ofLine)].sort((a, b) => b.template.version - a.template.version)[0];
}

export function findTemplate(
  line: string,
  version?: number | null,
  opts?: { exact?: boolean; templates?: readonly TemplateEntry[] },
): TemplateEntry | undefined {
  const templates = opts?.templates ?? TEMPLATES;
  if (version != null) {
    const exact = templates.find((t) => t.template.line === line && t.template.version === version);
    if (exact || opts?.exact) return exact;
  }
  return latestTemplateOf(line, templates);
}

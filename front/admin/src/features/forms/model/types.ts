export interface Tag {
  id: number;
  group: string;
  key: string;
  label: string;
}
export interface Insurer {
  id: number;
  code: string;
  name: string;
  shortName: string;
}
export interface FormDocument {
  sha256: string;
  title: string;
  insurerId: number | null;
  bytes: number | null;
  tags: string[];
  layoutCount: number;
}
export interface LayoutSummary {
  id: string;
  templateId: string;
  insurerId: number | null;
  version: number;
  status: string;
  basePdfSha256: string | null;
  fieldCount: number;
}
/** data/claim-forms/<업권>/<보험사>/vN.json fieldMap 한 칸(쪽 번호는 1부터, 좌표는 pt·왼쪽 아래 원점) */
export interface FieldMapItem {
  source: string;
  kind: 'text' | 'check' | 'signature' | 'digits' | 'table';
  page: number;
  x?: number;
  y?: number;
  w?: number;
  size?: number;
  value?: string;
  cells?: number;
  rows?: number[];
  columns?: { key: string; x: number; w?: number }[];
  match?: { key: string; in: string[] };
}
export interface LayoutDetail extends LayoutSummary {
  fieldMap: FieldMapItem[];
}
export interface TemplateSchema {
  title: string;
  sections: { key: string; label: string; description?: string }[];
  fields: {
    key: string;
    type: string;
    label: string;
    section?: string;
    required?: boolean;
    options?: { value: string; label: string }[];
  }[];
  parties: { role: string; label: string; required?: boolean; signature?: boolean }[];
}
export type Status = 'draft' | 'published' | 'retired';
export const STATUS_LABEL: Record<string, string> = { draft: '초안', published: '게시', retired: '폐기' };
export interface TemplateSummary {
  id: string;
  line: string;
  version: number;
  status: string;
  publishedAt: string | null;
  layoutCount: number;
}
export interface TemplateDetail {
  id: string;
  line: string;
  version: number;
  status: string;
  schema: TemplateSchema;
}

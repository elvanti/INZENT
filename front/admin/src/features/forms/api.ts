import type { TemplateInput } from '@inzent/shared';
import { deleteJson, getBytes, getJson, postBytes, postJson } from '../../platform/api';
import type {
  FieldMapItem,
  FormDocument,
  Insurer,
  LayoutDetail,
  LayoutSummary,
  Tag,
  TemplateDetail,
  TemplateSummary,
} from './model/types';

export const fetchTags = async () => (await getJson<{ tags: Tag[] }>('/v1/tags')).tags;
export const fetchInsurers = async () => (await getJson<{ insurers: Insurer[] }>('/v1/insurers')).insurers;
export const fetchDocuments = async () => (await getJson<{ documents: FormDocument[] }>('/v1/documents')).documents;
export const fetchLayouts = async () => (await getJson<{ layouts: LayoutSummary[] }>('/v1/layouts')).layouts;
export const fetchLayout = (id: string) => getJson<LayoutDetail>(`/v1/layouts/${id}`);
export const fetchTemplate = (id: string) => getJson<TemplateDetail>(`/v1/templates/${id}`);
export const fetchPdf = (sha: string) => getBytes(`/v1/documents/${sha}/pdf`);
export const fetchTemplates = async () => (await getJson<{ templates: TemplateSummary[] }>('/v1/templates')).templates;

// ── 편집(5단계). 게시는 인증 코드를 한 번 더 받는다 ──
export const uploadDocument = (file: File, title: string, insurerId: number | null) =>
  postBytes<{ sha256: string }>(
    `/v1/documents?${new URLSearchParams({ title, ...(insurerId ? { insurerId: String(insurerId) } : {}) })}`,
    file,
    'application/pdf',
  );
export const editDocument = (sha: string, patch: { title?: string; insurerId?: number | null; tags?: string[] }) =>
  postJson<{ ok: true }>(`/v1/documents/${sha}`, patch);
export const createTag = (tag: { group: string; key: string; label: string }) =>
  postJson<{ id: number }>('/v1/tags', tag);

export const createTemplateDraft = (fromId: string) =>
  postJson<{ id: string; version: number; layouts: number }>('/v1/templates', { fromId });
export const saveTemplate = (id: string, schema: TemplateInput) =>
  postJson<{ issues: string[] }>(`/v1/templates/${id}`, { schema });
export const publishTemplate = (id: string, code: string) =>
  postJson<{ ok: true; layouts: number }>(`/v1/templates/${id}/publish`, { code });
export const deleteTemplate = (id: string) => deleteJson<{ ok: true }>(`/v1/templates/${id}`);

export const createLayoutDraft = (body: {
  templateId: string;
  insurerId: number | null;
  fromId?: string;
  basePdfSha256?: string | null;
}) => postJson<{ id: string; version: number }>('/v1/layouts', body);
export const saveLayout = (id: string, fieldMap: FieldMapItem[], basePdfSha256?: string | null) =>
  postJson<{ issues: string[] }>(`/v1/layouts/${id}`, {
    fieldMap,
    ...(basePdfSha256 !== undefined ? { basePdfSha256 } : {}),
  });
export const publishLayout = (id: string, code: string) =>
  postJson<{ ok: true }>(`/v1/layouts/${id}/publish`, { code });
export const deleteLayout = (id: string) => deleteJson<{ ok: true }>(`/v1/layouts/${id}`);

import { getBytes, getJson } from '../../platform/api';
import type { FormDocument, Insurer, LayoutDetail, LayoutSummary, Tag, TemplateDetail } from './model/types';

export const fetchTags = async () => (await getJson<{ tags: Tag[] }>('/v1/tags')).tags;
export const fetchInsurers = async () => (await getJson<{ insurers: Insurer[] }>('/v1/insurers')).insurers;
export const fetchDocuments = async () => (await getJson<{ documents: FormDocument[] }>('/v1/documents')).documents;
export const fetchLayouts = async () => (await getJson<{ layouts: LayoutSummary[] }>('/v1/layouts')).layouts;
export const fetchLayout = (id: string) => getJson<LayoutDetail>(`/v1/layouts/${id}`);
export const fetchTemplate = (id: string) => getJson<TemplateDetail>(`/v1/templates/${id}`);
export const fetchPdf = (sha: string) => getBytes(`/v1/documents/${sha}/pdf`);

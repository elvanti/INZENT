// data/ 시드 전체 검증(TASK-050). 파일 목록을 받아 형식·경로 규칙·유일성·교차 참조를 한 번에 본다.
// 파일 읽기는 호출하는 쪽(테스트·CLI·import 잡)이 한다. 이 모듈은 순수 함수다.
import { parseTemplate } from '../templates/engine.js';
import type { ClaimTemplate } from '../templates/dsl.js';
import {
  LEGAL_REQUIRED_NOTICES,
  SeedClaimFormLayoutSchema,
  SeedFormDocumentsSchema,
  SeedInsurerSchema,
  SeedLegalDocumentSchema,
  type SeedClaimFormLayout,
  type SeedFormDocuments,
  type SeedInsurer,
  type SeedLegalDocument,
} from './schemas.js';

/** data/ 기준 상대 경로(구분자 '/')와 JSON 내용. */
export interface SeedFile {
  path: string;
  data: unknown;
}

export interface SeedIssue {
  path: string;
  message: string;
}

export interface SeedData {
  templates: ClaimTemplate<string>[];
  insurers: SeedInsurer[];
  layouts: SeedClaimFormLayout[];
  legal: SeedLegalDocument[];
  /** claim-forms/documents.json(없으면 null) */
  formDocuments: SeedFormDocuments | null;
}

const TEMPLATE_PATH = /^claim-templates\/([a-z_]+)\/v(\d+)\.json$/;
const INSURER_PATH = /^insurers\/([a-z0-9_]+)\.json$/;
const LAYOUT_PATH = /^claim-forms\/([a-z_]+)\/([a-z0-9_]+)\/v(\d+)\.json$/;
const LEGAL_PATH = /^legal\/([a-z_]+)\/(v\d+)\.json$/;
const FORM_DOCUMENTS_PATH = 'claim-forms/documents.json';

/** 약관류 문서 본문(DB body_text): 문단을 줄바꿈으로 잇는다. seed import·테스트가 같은 규칙을 쓴다. */
export const legalBodyText = (d: Pick<SeedLegalDocument, 'body'>): string => d.body.join('\n');

/** 이 검증기가 다루는 시드 파일인가(그 외 README·AGENTS.md 등은 무시). */
export function isSeedJsonPath(path: string): boolean {
  return (
    TEMPLATE_PATH.test(path) ||
    INSURER_PATH.test(path) ||
    LAYOUT_PATH.test(path) ||
    LEGAL_PATH.test(path) ||
    path === FORM_DOCUMENTS_PATH
  );
}

/**
 * 시드 파일 묶음을 검증한다. issues가 비면 data가 import 가능한 상태다.
 * - JSON 형식(zod), 경로와 내용 일치(업권·버전·코드)
 * - 보험사 id·code 유일, 템플릿 (업권, 버전) 유일, 양식 (템플릿, 보험사, 버전) 유일
 * - 양식 → 템플릿·보험사 존재, 배치 항목의 field·party 역할이 템플릿에 있음, 서명 칸은 서명 대상 역할만
 * - 게시(published) 양식은 게시 템플릿에만, 보험사 양식은 그 보험사가 그 업권을 다룰 때만
 */
export function validateSeedFiles(files: readonly SeedFile[]): { issues: SeedIssue[]; data: SeedData } {
  const issues: SeedIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  const data: SeedData = { templates: [], insurers: [], layouts: [], legal: [], formDocuments: null };
  const legalAt = new Map<string, string>();
  const templateAt = new Map<string, { t: ClaimTemplate<string>; path: string }>();
  const insurerByCode = new Map<string, { i: SeedInsurer; path: string }>();
  const insurerById = new Map<number, string>();
  const layoutsAt: { l: SeedClaimFormLayout; path: string }[] = [];

  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    let m: RegExpExecArray | null;
    if ((m = TEMPLATE_PATH.exec(f.path))) {
      const r = parseTemplate(f.data);
      if (!r.ok) {
        for (const msg of r.issues) add(f.path, msg);
        continue;
      }
      const t = r.template;
      if (t.line !== m[1] || t.version !== Number(m[2]))
        add(f.path, `경로(${m[1]}/v${m[2]})와 내용(${t.line}/v${t.version})이 다르다`);
      const key = `${t.line}/${t.version}`;
      if (templateAt.has(key)) add(f.path, `템플릿 ${key} 중복(${templateAt.get(key)!.path})`);
      else templateAt.set(key, { t, path: f.path });
      data.templates.push(t);
    } else if ((m = INSURER_PATH.exec(f.path))) {
      const r = SeedInsurerSchema.safeParse(f.data);
      if (!r.success) {
        for (const i of r.error.issues) add(f.path, `${i.path.join('.') || '(root)'}: ${i.message}`);
        continue;
      }
      const ins = r.data;
      if (ins.code !== m[1]) add(f.path, `파일 이름(${m[1]})과 code(${ins.code})가 다르다`);
      if (insurerByCode.has(ins.code)) add(f.path, `보험사 code ${ins.code} 중복`);
      else insurerByCode.set(ins.code, { i: ins, path: f.path });
      if (insurerById.has(ins.id)) add(f.path, `보험사 id ${ins.id} 중복(${insurerById.get(ins.id)})`);
      else insurerById.set(ins.id, f.path);
      const lines = ins.lines.map((l) => l.line);
      for (const dup of lines.filter((l, i) => lines.indexOf(l) !== i)) add(f.path, `업권 ${dup} 중복`);
      data.insurers.push(ins);
    } else if ((m = LAYOUT_PATH.exec(f.path))) {
      const r = SeedClaimFormLayoutSchema.safeParse(f.data);
      if (!r.success) {
        for (const i of r.error.issues) add(f.path, `${i.path.join('.') || '(root)'}: ${i.message}`);
        continue;
      }
      const l = r.data;
      const folder = l.insurer ?? '_generic';
      if (l.templateLine !== m[1] || folder !== m[2] || l.version !== Number(m[3]))
        add(f.path, `경로(${m[1]}/${m[2]}/v${m[3]})와 내용(${l.templateLine}/${folder}/v${l.version})이 다르다`);
      layoutsAt.push({ l, path: f.path });
      data.layouts.push(l);
    } else if ((m = LEGAL_PATH.exec(f.path))) {
      const r = SeedLegalDocumentSchema.safeParse(f.data);
      if (!r.success) {
        for (const i of r.error.issues) add(f.path, `${i.path.join('.') || '(root)'}: ${i.message}`);
        continue;
      }
      const d = r.data;
      if (d.consentType !== m[1] || d.version !== m[2])
        add(f.path, `경로(${m[1]}/${m[2]})와 내용(${d.consentType}/${d.version})이 다르다`);
      const key = `${d.consentType}/${d.version}`;
      if (legalAt.has(key)) add(f.path, `약관 문서 ${key} 중복(${legalAt.get(key)})`);
      else legalAt.set(key, f.path);
      if (d.consentType === 'planner_terms')
        for (const notice of LEGAL_REQUIRED_NOTICES)
          if (!legalBodyText(d).includes(notice)) add(f.path, `필수 대외 표기 문구 없음: "${notice}"`);
      data.legal.push(d);
    } else if (f.path === FORM_DOCUMENTS_PATH) {
      const r = SeedFormDocumentsSchema.safeParse(f.data);
      if (!r.success) {
        for (const i of r.error.issues) add(f.path, `${i.path.join('.') || '(root)'}: ${i.message}`);
        continue;
      }
      data.formDocuments = r.data;
    } else if (f.path.endsWith('.json')) {
      add(
        f.path,
        '알 수 없는 시드 경로(claim-templates/<line>/v<N>.json, insurers/<code>.json, claim-forms/<line>/<insurer|_generic>/v<N>.json, claim-forms/documents.json, legal/<type>/v<N>.json)',
      );
    }
  }

  // 약관류: 유형마다 버전 번호 순서 = 시행 시각 순서(엄격 증가), 초안 다음 버전은 재동의 필수
  const legalByType = new Map<string, SeedLegalDocument[]>();
  for (const d of data.legal) legalByType.set(d.consentType, [...(legalByType.get(d.consentType) ?? []), d]);
  for (const docs of legalByType.values()) {
    docs.sort((a, b) => Number(a.version.slice(1)) - Number(b.version.slice(1)));
    for (let k = 1; k < docs.length; k++) {
      const prev = docs[k - 1]!;
      const d = docs[k]!;
      const path = legalAt.get(`${d.consentType}/${d.version}`)!;
      if (Date.parse(d.effectiveAt) <= Date.parse(prev.effectiveAt))
        add(path, `시행 시각이 이전 버전(${prev.version})보다 늦어야 한다`);
      if (prev.draft && !d.requiresReconsent)
        add(
          path,
          `초안(${prev.version}) 다음 버전은 requiresReconsent: true여야 한다(초안 동의를 검토본 동의로 보지 않음)`,
        );
    }
  }

  for (const { i, path } of insurerByCode.values())
    if (i.mergedInto !== null && !insurerByCode.has(i.mergedInto))
      add(path, `mergedInto ${i.mergedInto}가 없는 보험사 code`);

  // 원본 양식 등록부: 해시·태그 유일, 태그·보험사 존재, 배치의 원본 PDF 는 등록부에 있어야 한다(DB 외래 키와 같은 규칙)
  const docShas = new Set<string>();
  if (data.formDocuments) {
    const p = FORM_DOCUMENTS_PATH;
    const tagKeys = new Set<string>();
    for (const t of data.formDocuments.tags) {
      const k = `${t.group}:${t.key}`;
      if (tagKeys.has(k)) add(p, `태그 ${k} 중복`);
      tagKeys.add(k);
    }
    for (const d of data.formDocuments.documents) {
      if (docShas.has(d.sha256)) add(p, `원본 양식 ${d.sha256} 중복`);
      docShas.add(d.sha256);
      if (d.insurer !== null && !insurerByCode.has(d.insurer)) add(p, `${d.file}: 보험사 ${d.insurer}가 없다`);
      for (const t of d.tags) if (!tagKeys.has(t)) add(p, `${d.file}: 태그 ${t}가 tags 에 없다`);
      for (const t of d.tags.filter((t, i) => d.tags.indexOf(t) !== i)) add(p, `${d.file}: 태그 ${t} 중복`);
    }
  }

  const seenLayout = new Map<string, string>();
  for (const { l, path } of layoutsAt) {
    const key = `${l.templateLine}/${l.templateVersion}/${l.insurer ?? '_generic'}/${l.version}`;
    if (seenLayout.has(key)) add(path, `양식 ${key} 중복(${seenLayout.get(key)})`);
    else seenLayout.set(key, path);
    if (l.basePdf && !docShas.has(l.basePdf.sha256))
      add(path, `원본 PDF ${l.basePdf.sha256}가 ${FORM_DOCUMENTS_PATH}에 없다`);

    const tpl = templateAt.get(`${l.templateLine}/${l.templateVersion}`)?.t;
    if (!tpl) {
      add(path, `템플릿 ${l.templateLine}/v${l.templateVersion}이 없다`);
      continue;
    }
    if (l.status === 'published' && tpl.status !== 'published')
      add(path, `게시 양식은 게시 템플릿에만(템플릿 상태 ${tpl.status})`);
    if (l.insurer !== null) {
      const ins = insurerByCode.get(l.insurer)?.i;
      if (!ins) add(path, `보험사 ${l.insurer}가 없다`);
      else if (!ins.lines.some((x) => x.line === l.templateLine))
        add(path, `보험사 ${l.insurer}는 ${l.templateLine} 업권이 없다`);
    }
    const fields = new Map(tpl.fields.map((x) => [x.key, x]));
    const parties = new Map(tpl.parties.map((p) => [p.role as string, p]));
    l.fieldMap.forEach((it, idx) => {
      const where = `fieldMap.${idx}(${it.source})`;
      const [head, a, b] = it.source.split('.');
      if (it.kind === 'table') {
        // 표: rows 필드의 칸·선택지만
        const fld = fields.get(a!);
        if (!fld || fld.type !== 'rows') return add(path, `${where}: 템플릿에 반복 행 필드 ${a}가 없다`);
        const cols = new Map((fld.columns ?? []).map((c) => [c.key, c]));
        for (const c of it.columns) {
          const [ck, part] = c.key.split('.');
          const col = cols.get(ck!);
          if (!col) add(path, `${where}: 칸 ${ck}가 ${a}에 없다`);
          else if (part && col.type !== 'date') add(path, `${where}: ${ck}.${part}는 날짜 칸에만`);
          else if (c.kind === 'check' && !(c.value && col.options?.some((o) => o.value === c.value)))
            add(path, `${where}: 체크 칸 ${ck}의 값 ${c.value ?? '(없음)'}이 선택지에 없다`);
          else if ((c.kind === 'digits') !== (c.cells !== undefined))
            add(path, `${where}: ${ck}의 cells 는 digits 칸에만, digits 칸에는 꼭`);
          else if (c.lines !== undefined && (c.kind !== 'text' || c.w === undefined))
            add(path, `${where}: ${ck}의 lines 는 w 가 있는 글자 칸에만`);
          else if (c.map) {
            for (const v of Object.keys(c.map))
              if (!col.options?.some((o) => o.value === v)) add(path, `${where}: map 값 ${v}가 칸 ${ck} 선택지에 없다`);
          }
          if (c.fallbackKey && !cols.has(c.fallbackKey))
            add(path, `${where}: fallbackKey ${c.fallbackKey}가 ${a}에 없다`);
        }
        if (it.match) {
          const col = cols.get(it.match.key);
          if (!col?.options) add(path, `${where}: match 칸 ${it.match.key}는 선택형 칸이어야 한다`);
          else
            for (const v of it.match.in)
              if (!col.options.some((o) => o.value === v)) add(path, `${where}: match 값 ${v}가 선택지에 없다`);
        }
        return;
      }
      if (head === 'field') {
        const fld = fields.get(a!);
        if (!fld) add(path, `${where}: 템플릿에 필드 ${a}가 없다`);
        else if (b === 'hour' ? fld.type !== 'time' : b !== undefined && fld.type !== 'date')
          add(path, `${where}: .${b}는 ${b === 'hour' ? '시각' : '날짜'} 필드에만`);
        else if (
          it.kind === 'check' &&
          fld.options &&
          it.value !== undefined &&
          !fld.options.some((o) => o.value === it.value)
        )
          add(path, `${where}: 옵션 값 ${it.value}가 필드 ${a}에 없다`);
      } else if (head === 'claim' && a === 'accident_type') {
        // 청구 첫 화면의 사고 유형(claims.accident_type): 양식의 □질병 □상해(재해) □교통 체크칸
        if (it.kind !== 'check' || !['disease', 'injury', 'traffic'].includes(it.value ?? ''))
          add(path, `${where}: claim.accident_type 은 check 칸, value 는 disease·injury·traffic`);
      } else if (head === 'party') {
        const p = parties.get(a!);
        if (!p) add(path, `${where}: 템플릿에 당사자 역할 ${a}가 없다`);
        else if (b === 'signature' && !p.signature) add(path, `${where}: ${a}는 서명 대상이 아니다`);
      }
    });
  }
  return { issues, data };
}

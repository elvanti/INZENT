// 보험사 원본 청구서·확인서 PDF(제3자 공개 서식)를 내용 해시(sha256)로 찾는다. 양식 배치(ref.claim_form_layout.base_pdf_sha256)와
// 같은 해시인 파일만 내준다.
// - 운영·스테이징: 양식 전용 객체 저장소(R2 버킷, 사용자 파일 버킷과 분리). 키는 formPdfKey(sha). 이미지·저장소에 PDF 를 넣지 않는다.
// - 개발: BZ_FORMS_DIR 폴더를 처음 요청 때 한 번 훑어 색인(파일 이름·폴더 구조 무관).
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ObjectStore } from '@bozone/shared';

export interface FormPdfSource {
  /** 원본 PDF 바이트. 없거나 내용 해시가 다르면 null */
  get(sha256Hex: string): Promise<Uint8Array | null>;
  /** 있는지만(내려받지 않는다) */
  has(sha256Hex: string): Promise<boolean>;
}

const SHA_RE = /^[0-9a-f]{64}$/;
const sha256Hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** 양식 버킷 안의 객체 키(FsObjectStore 키 규칙에 맞게 점 없이) */
export const formPdfKey = (sha256: string) => `pdf/${sha256}`;

/** 양식 전용 객체 저장소. 받은 바이트의 해시를 다시 확인한다(버킷 내용이 바뀌어도 배치와 다른 PDF 는 내주지 않는다). */
export function formPdfStore(store: ObjectStore, cacheSize = 32): FormPdfSource {
  // 양식은 수십 개·각 1MB 안팎이고 내용 주소라 무효화가 필요 없다. 오래 안 쓴 것부터 버린다
  const cache = new Map<string, Uint8Array>();
  const remember = (sha: string, pdf: Uint8Array) => {
    cache.delete(sha);
    cache.set(sha, pdf);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
  };
  return {
    async get(sha) {
      if (!SHA_RE.test(sha)) return null;
      const hit = cache.get(sha);
      if (hit) {
        remember(sha, hit);
        return hit;
      }
      const pdf = await store.get(formPdfKey(sha));
      if (!pdf || sha256Hex(pdf) !== sha) return null;
      remember(sha, pdf);
      return pdf;
    },
    async has(sha) {
      if (!SHA_RE.test(sha)) return false;
      return cache.has(sha) || store.exists(formPdfKey(sha));
    },
  };
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) out.push(p);
  }
  return out;
}

/** 개발용 폴더 색인(sha256 hex → 경로). 파일을 바꾸면 API 재시작. dir 이 없으면 항상 없음 */
export function formPdfDir(dir: string | undefined): FormPdfSource {
  let index: Promise<Map<string, string>> | null = null;
  const lookup = async (sha: string) => {
    if (!dir || !SHA_RE.test(sha)) return undefined;
    index ??= (async () => {
      const m = new Map<string, string>();
      for (const p of await walk(dir)) m.set(sha256Hex(await readFile(p)), p);
      return m;
    })().catch((e) => {
      index = null;
      throw e;
    });
    return (await index).get(sha);
  };
  return {
    async get(sha) {
      const p = await lookup(sha);
      return p ? new Uint8Array(await readFile(p)) : null;
    },
    async has(sha) {
      return (await lookup(sha)) !== undefined;
    },
  };
}

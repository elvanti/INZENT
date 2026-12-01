// 보험사 원본 청구서·확인서 PDF(제3자 공개 서식, 저장소에 커밋하지 않음)를 BZ_FORMS_DIR 에서 내용 해시(sha256)로 찾는다.
// 양식 배치(ref.claim_form_layout.base_pdf_sha256)와 같은 해시인 파일만 내준다 — 파일 이름·폴더 구조는 상관없다.
// shortcut: 서버 디스크 폴더를 처음 요청 때 한 번 훑어 색인한다(파일을 바꾸면 API 재시작). 운영 S3 보관으로 옮길 때 이 모듈만 바꾼다.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type FormPdfSource = (sha256Hex: string) => Promise<Uint8Array | null>;

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) out.push(p);
  }
  return out;
}

/** 폴더 색인(sha256 hex → 경로). dir 이 없으면 항상 null */
export function formPdfSource(dir: string | undefined): FormPdfSource {
  let index: Promise<Map<string, string>> | null = null;
  const build = async () => {
    const m = new Map<string, string>();
    for (const p of await walk(dir!))
      m.set(
        createHash('sha256')
          .update(await readFile(p))
          .digest('hex'),
        p,
      );
    return m;
  };
  return async (sha) => {
    if (!dir || !/^[0-9a-f]{64}$/.test(sha)) return null;
    index ??= build().catch((e) => {
      index = null;
      throw e;
    });
    const p = (await index).get(sha);
    return p ? new Uint8Array(await readFile(p)) : null;
  };
}

// 보험사 원본 양식 PDF 를 양식 전용 버킷에 올리는 일회성 도구(운영자 PC 에서 실행). 키는 formPdfKey(sha256) — 파일 이름·폴더는 상관없다.
// 이미 있는 것은 건너뛴다. 내부 작업자 도구에 업로드가 생기면(계획 5단계) 그쪽으로 옮긴다.
//
//   BZ_FORMS_S3_BUCKET=… BZ_S3_ENDPOINT=https://<계정>.r2.cloudflarestorage.com BZ_S3_REGION=auto \
//   BZ_FORMS_S3_ACCESS_KEY_ID_FILE=… BZ_FORMS_S3_SECRET_ACCESS_KEY_FILE=… \
//   pnpm --filter @bozone/api forms:upload <폴더> [--dry-run]
//
// 쓰기 키가 필요하다(api 컨테이너의 읽기 전용 키와 다른 키). 출력에는 파일 이름·해시·개수만 쓴다.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { S3ObjectStore } from '../adapters/object-store/s3.js';
import { formPdfKey } from '../form-pdfs.js';

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.pdf')) out.push(p);
  }
  return out.sort();
}

async function secret(name: string): Promise<string> {
  const file = process.env[`${name}_FILE`];
  const v = file ? (await readFile(file, 'utf8')).trim() : process.env[name];
  if (!v) throw new Error(`${name}(_FILE) 필요`);
  return v;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) throw new Error('사용: forms:upload <폴더> [--dry-run]');
  const bucket = process.env.BZ_FORMS_S3_BUCKET;
  if (!bucket) throw new Error('BZ_FORMS_S3_BUCKET 필요');
  const store = S3ObjectStore.create({
    bucket,
    region: process.env.BZ_S3_REGION ?? 'auto',
    endpoint: process.env.BZ_S3_ENDPOINT,
    forcePathStyle: process.env.BZ_S3_FORCE_PATH_STYLE === '1',
    credentials: {
      accessKeyId: await secret('BZ_FORMS_S3_ACCESS_KEY_ID'),
      secretAccessKey: await secret('BZ_FORMS_S3_SECRET_ACCESS_KEY'),
    },
  });
  const root = resolve(dir);
  let uploaded = 0;
  let skipped = 0;
  for (const p of await walk(root)) {
    const body = new Uint8Array(await readFile(p));
    if (new TextDecoder().decode(body.subarray(0, 5)) !== '%PDF-') throw new Error(`PDF 가 아님: ${relative(root, p)}`);
    const sha = createHash('sha256').update(body).digest('hex');
    const key = formPdfKey(sha);
    if (await store.exists(key)) {
      skipped += 1;
      console.log(`있음  ${sha}  ${relative(root, p)}`);
      continue;
    }
    if (!dryRun) await store.put(key, body);
    uploaded += 1;
    console.log(`${dryRun ? '올릴것' : '올림'}  ${sha}  ${relative(root, p)}`);
  }
  console.log(`${dryRun ? '(dry-run) ' : ''}올림 ${uploaded} · 있음 ${skipped} · 버킷 ${bucket}`);
}

main().catch((e: unknown) => {
  // SDK 오류 메시지에는 키가 들어가지 않는다(ObjectStoreError). 그 밖의 오류도 메시지만
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

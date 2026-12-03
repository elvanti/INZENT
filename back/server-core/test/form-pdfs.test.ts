import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { formPdfDir, formPdfKey, formPdfStore, FsObjectStore } from '../src/index.js';

const dir = mkdtempSync(join(tmpdir(), 'forms-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const enc = (s: string) => new TextEncoder().encode(s);

describe('formPdfDir(개발 폴더)', () => {
  it('하위 폴더의 PDF 를 sha256 으로 찾는다(파일 이름 무관), 해시가 아니거나 폴더가 없으면 없음', async () => {
    const a = enc('%PDF a');
    mkdirSync(join(dir, 'src', 'dental'), { recursive: true });
    writeFileSync(join(dir, 'src', 'dental', '삼성화재.pdf'), a);
    writeFileSync(join(dir, 'src', 'note.txt'), a);
    const src = formPdfDir(join(dir, 'src'));
    expect(await src.get(sha(a))).toEqual(a);
    expect(await src.has(sha(a))).toBe(true);
    expect(await src.get('0'.repeat(64))).toBeNull();
    expect(await src.has('0'.repeat(64))).toBe(false);
    expect(await src.get('../etc')).toBeNull();
    expect(await formPdfDir(undefined).has(sha(a))).toBe(false);
  });
});

describe('formPdfStore(양식 전용 버킷)', () => {
  const store = new FsObjectStore(join(dir, 'bucket'));
  it('키는 pdf/<sha256>, 있는지는 내려받지 않고 묻는다', async () => {
    const a = enc('%PDF store a');
    await store.put(formPdfKey(sha(a)), a);
    const get = vi.spyOn(store, 'get');
    const src = formPdfStore(store);
    expect(await src.has(sha(a))).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(await src.get(sha(a))).toEqual(a);
    expect(await src.has('1'.repeat(64))).toBe(false);
    expect(await src.get('../x')).toBeNull();
    get.mockRestore();
  });
  it('버킷의 내용이 배치 해시와 다르면 내주지 않는다', async () => {
    const want = enc('%PDF 원본');
    await store.put(formPdfKey(sha(want)), enc('%PDF 바뀐 내용'));
    expect(await formPdfStore(store).get(sha(want))).toBeNull();
  });
  it('한 번 받은 PDF 는 메모리에 두고, 한도를 넘으면 오래 안 쓴 것부터 버린다', async () => {
    const pdfs = ['%PDF c1', '%PDF c2', '%PDF c3'].map(enc);
    for (const p of pdfs) await store.put(formPdfKey(sha(p)), p);
    const get = vi.spyOn(store, 'get');
    const src = formPdfStore(store, 2);
    await src.get(sha(pdfs[0]!));
    await src.get(sha(pdfs[0]!));
    expect(get).toHaveBeenCalledTimes(1);
    await src.get(sha(pdfs[1]!));
    await src.get(sha(pdfs[2]!)); // c1 이 밀려난다
    await src.get(sha(pdfs[0]!));
    expect(get).toHaveBeenCalledTimes(4);
    get.mockRestore();
  });
});

describe('올리기(내부 작업자 도구)', () => {
  it('버킷: pdf/<sha256> 에 두고 바로 읽힌다, 해시가 다르면 거절', async () => {
    const store = new FsObjectStore(join(dir, 'bucket-put'));
    const src = formPdfStore(store);
    const a = enc('%PDF put a');
    await src.put(sha(a), a);
    expect(await store.get(formPdfKey(sha(a)))).toEqual(a);
    expect(await formPdfStore(store).get(sha(a))).toEqual(a);
    await expect(src.put('0'.repeat(64), a)).rejects.toThrow(/해시/);
  });
  it('개발 폴더: uploads/ 에 쓰고 색인에 넣는다, 폴더가 없으면 거절', async () => {
    const src = formPdfDir(join(dir, 'dev'));
    mkdirSync(join(dir, 'dev'), { recursive: true });
    const a = enc('%PDF dev a');
    await src.put(sha(a), a);
    expect(await src.get(sha(a))).toEqual(a);
    expect(await formPdfDir(join(dir, 'dev')).has(sha(a))).toBe(true);
    await expect(formPdfDir(undefined).put(sha(a), a)).rejects.toThrow(/BZ_FORMS_DIR/);
  });
});

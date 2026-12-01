import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { formPdfSource } from '../src/form-pdfs.js';

// BZ_FORMS_DIR: 하위 폴더까지 PDF 를 내용 해시로 찾는다(파일 이름 무관), 해시가 아니거나 폴더가 없으면 null
const dir = mkdtempSync(join(tmpdir(), 'forms-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('formPdfSource', () => {
  it('하위 폴더의 PDF 를 sha256 으로 찾는다', async () => {
    const a = new TextEncoder().encode('%PDF a');
    mkdirSync(join(dir, 'dental'));
    writeFileSync(join(dir, 'dental', '삼성화재.pdf'), a);
    writeFileSync(join(dir, 'note.txt'), a);
    const src = formPdfSource(dir);
    expect(await src(sha(a))).toEqual(a);
    expect(await src('0'.repeat(64))).toBeNull();
    expect(await src('../etc')).toBeNull();
    expect(await formPdfSource(undefined)(sha(a))).toBeNull();
  });
});

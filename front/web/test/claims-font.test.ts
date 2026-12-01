import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadClaimFont } from '../src/features/claims/pdf/font';

const FONT = new Uint8Array(readFileSync('front/pdf/test/fixtures/NotoSansKR-fixture.ttf'));
const MSG = '청구서 글꼴을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
const serve = (res: () => Response) => vi.stubGlobal('fetch', vi.fn(async () => res()));

describe('loadClaimFont', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('TrueType 글꼴이면 바이트를 그대로 돌려준다', async () => {
    serve(() => new Response(FONT));
    expect(await loadClaimFont()).toEqual(FONT);
  });

  it('파일이 없어 SPA 가 index.html(200)을 주면 영어 파서 오류 대신 같은 안내', async () => {
    serve(() => new Response('<!doctype html><html><body>bozone</body></html>', { headers: { 'content-type': 'text/html' } }));
    await expect(loadClaimFont()).rejects.toThrow(MSG);
  });

  it('404·네트워크 실패도 같은 안내', async () => {
    serve(() => new Response(null, { status: 404 }));
    await expect(loadClaimFont()).rejects.toThrow(MSG);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(loadClaimFont()).rejects.toThrow(MSG);
  });
});

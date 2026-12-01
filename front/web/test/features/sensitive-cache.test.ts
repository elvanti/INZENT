// R39a: 민감 응답 keepUnusedDataFor: 0은 feature를 import하지 않아도 적용된다(platform/api/sensitive.ts, store가 로드).
import { describe, expect, it } from 'vitest';
import { generatedApi } from '../../src/platform/api/generated';
import { SENSITIVE_ENDPOINTS } from '../../src/platform/api/sensitive';
import '../../src/state/store';

function definitionOf(name: string): { keepUnusedDataFor?: number } {
  let def: object | undefined;
  generatedApi.enhanceEndpoints({ endpoints: { [name]: (d: object) => void (def = d) } as never });
  return def as never;
}

describe('민감 응답 엔드포인트는 keepUnusedDataFor: 0', () => {
  it.each([...SENSITIVE_ENDPOINTS])('%s', (name) => {
    expect(definitionOf(name).keepUnusedDataFor).toBe(0);
  });
  it('쓰지 않는 생성 민감 query도 포함한다', () => {
    expect(SENSITIVE_ENDPOINTS).toEqual(
      expect.arrayContaining(['listClaims', 'getFileKey', 'getSignatureStroke', 'downloadFileContent']),
    );
  });
  it('공개 참조 데이터(보험사·동의 문서·기능 플래그)는 기본 캐시를 쓴다', () => {
    for (const n of ['listInsurers', 'listConsentDocuments', 'getFeatures'])
      expect(definitionOf(n).keepUnusedDataFor, n).toBeUndefined();
  });
});

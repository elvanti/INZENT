// @pdf-lib/fontkit 1.1.1 한글 서브셋 버그 우회(TASK-071 PoC에서 확인, TASK-078에서 고정).
// 증상: embedFont(bytes, { subset: true })로 큰 TrueType 한글 폰트를 서브셋하면 글리프 다수가 빠진다(텍스트 추출은 정상이라 놓치기 쉬움).
// 원인[추정]: TTFSubset이 글리프 데이터를 원본 길이 그대로 이어 붙이는데, loca가 4바이트 정렬을 전제로 어긋난다.
// 우회: 서브셋에 글리프를 넣을 때마다 버퍼를 4바이트 배수로 패딩한다. Node·브라우저 동일 동작(바이트 동일 출력).
// 의존성은 정확한 버전으로 고정(package.json). 올리거나 패치를 빼면 test/subset.test.ts가 실패해야 한다 — 그게 이 모듈의 안전장치다.
import rawFontkit from '@pdf-lib/fontkit';

type Fontkit = typeof rawFontkit;
type AnyFont = ReturnType<Fontkit['create']>;
interface SubsetInternals {
  glyf: Uint8Array[];
  offset: number;
  _addGlyph(gid: number): number;
}
interface BufferCtor {
  concat(list: Uint8Array[]): Uint8Array;
  alloc(n: number): Uint8Array;
}

export function patchFontkit(fontkit: Fontkit): Fontkit {
  return {
    ...fontkit,
    create(...args: Parameters<Fontkit['create']>) {
      const font = fontkit.create(...args) as unknown as { createSubset(): unknown };
      const createSubset = font.createSubset.bind(font);
      font.createSubset = () => {
        const subset = createSubset() as unknown as SubsetInternals;
        // CFF(OTF) 부분집합은 _addGlyph·glyf 가 없다 — 패치 대상(TrueType glyf 4바이트 정렬)이 아니니 그대로 쓴다
        if (typeof subset._addGlyph !== 'function') return subset;
        const add = subset._addGlyph.bind(subset);
        subset._addGlyph = (gid: number) => {
          const r = add(gid);
          const i = subset.glyf.length - 1;
          const buf = subset.glyf[i]!;
          const pad = (4 - (buf.length % 4)) % 4;
          if (pad) {
            const B = buf.constructor as unknown as BufferCtor; // fontkit 내부 Buffer 구현(브라우저 번들 포함)
            subset.glyf[i] = B.concat([buf, B.alloc(pad)]);
            subset.offset += pad;
          }
          return r;
        };
        return subset;
      };
      return font as unknown as AnyFont;
    },
  } as Fontkit;
}

/** 패치를 적용한 fontkit. pdf-lib의 registerFontkit에는 항상 이것을 넘긴다. */
export const fontkit: Fontkit = patchFontkit(rawFontkit);
/** 테스트 전용: 패치 없는 원본(버그 재현·회귀 확인용). 제품 코드에서 쓰지 않는다. */
export const unpatchedFontkit: Fontkit = rawFontkit;
export type { Fontkit };

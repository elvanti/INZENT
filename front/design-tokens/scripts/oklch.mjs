// OKLCH -> sRGB(#RRGGBB) 변환과 global.css 토큰 블록 파서. 대비 검사 전용(플랫폼 비의존).
export function oklchToHex(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${lin
    .map((v) => {
      const x = Math.min(1, Math.max(0, v)); // 색역 밖은 클램프
      const g = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(g * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`.toUpperCase();
}

const DECL = /(--[\w-]+)\s*:\s*([^;]+);/g;
function declarations(block) {
  // 주석 안의 선언은 적용되지 않는다 — 먼저 지운다(주석의 값으로 대비를 검사하지 않게)
  const live = block.replace(/\/\*[\s\S]*?\*\//g, '');
  return new Map([...live.matchAll(DECL)].map((m) => [m[1], m[2].trim()]));
}

// 최상위 `:root {` 와 `[data-theme='dark'] {` 블록의 선언을 읽는다(@media 안의 중첩 :root 는 제외).
export function parseThemes(css) {
  const light = declarations(css.match(/^:root \{([\s\S]*?)^\}/m)[1]);
  const dark = new Map([...light, ...declarations(css.match(/^\[data-theme='dark'\] \{([\s\S]*?)^\}/m)[1])]);
  return { light, dark };
}

// var(--x) 참조를 풀고 oklch(...) 를 #RRGGBB 로 바꾼다.
export function resolveHex(decls, name) {
  let v = decls.get(`--${name}`);
  if (v === undefined) throw new Error(`토큰 없음: --${name}`);
  for (let i = 0; i < 5; i += 1) {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    if (!ref) break;
    v = decls.get(ref[1]);
  }
  const m = v?.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
  if (!m) throw new Error(`oklch 값이 아님: --${name} = ${v}`);
  return oklchToHex(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function blend(fg, bg, alpha) {
  const ch = (hex, i) => Number.parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) =>
      Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
}

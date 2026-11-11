// WCAG 2.1 대비 검증. 기준 미달 쌍이 있으면 exit 1. 스펙 표 값과의 차이는 보고만 한다.
import { PAIRS, THRESHOLD } from './contrast-pairs.mjs';
import { MODES, semanticColors } from './tokens.mjs';

function luminance(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`#RRGGBB 형식이 아님: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const colors = Object.fromEntries(
  MODES.map((mode) => [mode, new Map(semanticColors(mode).map((c) => [c.name, c.value]))]),
);

function lookup(mode, name) {
  const value = colors[mode].get(`color-${name}`);
  if (!value) throw new Error(`의미 토큰 없음: ${mode} ${name}`);
  return value;
}

function status({ expectBelow, unverified }, pass) {
  if (unverified) return pass ? '미검증쌍(통과)' : '미검증쌍(미달)';
  if (expectBelow) return pass ? '제약쌍(스펙은 미달, 계산은 통과)' : '제약쌍(미달 확인)';
  return pass ? 'OK' : 'FAIL';
}

const failures = [];
const mismatches = [];

for (const p of PAIRS) {
  const { mode, kind, fg, bg, spec } = p;
  const fgHex = lookup(mode, fg);
  const bgHex = lookup(mode, bg);
  const ratio = contrast(fgHex, bgHex);
  const min = THRESHOLD[kind];
  const pass = ratio >= min;
  const label = `${mode.padEnd(5)} ${fg} / ${bg}`.padEnd(48);
  console.log(`${label} ${fgHex} ${bgHex} ${ratio.toFixed(2).padStart(6)} >= ${min.toFixed(1)}  ${status(p, pass)}`);

  if (!pass && !p.expectBelow && !p.unverified) failures.push(`${mode} ${fg} / ${bg}: ${ratio.toFixed(2)} < ${min}`);
  if (spec !== null) {
    // 스펙 표기 자릿수로 반올림해서 비교
    const decimals = (spec.split('.')[1] ?? '').length;
    if (ratio.toFixed(decimals) !== spec) {
      mismatches.push(`${mode} ${fg} / ${bg} (${fgHex} on ${bgHex}): 계산 ${ratio.toFixed(2)}, 스펙 ${spec}`);
    }
  }
}

console.log(`\n검사 ${PAIRS.length}쌍, 기준 미달 ${failures.length}, 스펙 표 값과 불일치 ${mismatches.length}`);
if (mismatches.length) console.log(`\n[스펙 표 값과 불일치]\n${mismatches.map((m) => `- ${m}`).join('\n')}`);
if (failures.length) {
  console.error(`\n[기준 미달]\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}

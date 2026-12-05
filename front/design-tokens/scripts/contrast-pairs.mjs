// design/DESIGN_SPEC.md v0.3 §2-5 대비 표의 전경/배경 쌍을 의미 토큰 이름('color-' 제외)으로 옮긴 것.
// spec: 스펙 표의 값(문자열). 플래그:
//   expectBelow — 스펙이 미달로 적고 사용 제약(금지·밑줄·offset 필수)을 둔 쌍. 실패로 치지 않고 표시만 한다.
//   unverified  — 스펙이 "미검증"이라 적은 쌍. 계산값만 출력하고 실패로 치지 않는다(spec 값 없음).
const pair = (kind) => (mode, fg, bg, spec, flags) => ({ mode, kind, fg, bg, spec, ...flags });
const text = pair('text');
const nonText = pair('nonText');
const BELOW = { expectBelow: true };
const UNVERIFIED = { unverified: true };

const STATES = ['success', 'warning', 'danger', 'info'];
const states = (mode, variant, specs) =>
  STATES.map((s, i) => text(mode, `${s}-on-${variant}`, `${s}-${variant}`, specs[i]));

export const THRESHOLD = { text: 4.5, nonText: 3.0 };

export const PAIRS = [
  text('light', 'text-primary', 'surface', '17.89'),
  text('light', 'text-primary', 'bg-canvas', '16.55'),
  text('light', 'text-secondary', 'surface', '7.61'),
  text('light', 'text-secondary', 'bg-canvas', '7.04'),
  text('light', 'text-muted', 'surface', '5.59'),
  text('light', 'text-muted', 'bg-canvas', '5.17'),
  text('light', 'text-muted', 'surface-muted', '4.69'),
  text('light', 'on-primary', 'primary', '5.13'),
  text('light', 'text-link', 'surface', '7.71'),
  text('light', 'on-primary', 'primary-hover', '7.71'),
  text('light', 'on-primary-subtle', 'primary-subtle', '6.74'),
  ...states('light', 'solid', ['5.13', '8.30', '5.39', '6.46']),
  ...states('light', 'subtle', ['6.74', '6.63', '7.50', '8.07']),
  nonText('light', 'border-control', 'surface', '3.90'),
  nonText('light', 'focus-ring', 'surface', '5.13'),

  text('dark', 'text-primary', 'bg-canvas', '17.09'),
  text('dark', 'text-primary', 'surface', '15.48'),
  text('dark', 'text-primary', 'surface-muted', '13.78'),
  text('dark', 'text-secondary', 'surface-muted', '10.17'),
  text('dark', 'text-muted', 'surface', '6.61'),
  text('dark', 'text-muted', 'surface-muted', '5.89'),
  text('dark', 'on-primary', 'primary', '7.36'),
  text('dark', 'text-link', 'surface-muted', '5.94'),
  text('dark', 'on-primary-subtle', 'primary-subtle', '10.34'),
  ...states('dark', 'subtle', ['8.80', '9.50', '6.10', '7.40']),
  ...states('dark', 'solid', ['10.74', '11.22', '6.77', '8.74']),
  nonText('dark', 'border-control', 'bg-canvas', '3.93'),
  nonText('dark', 'border-control', 'surface', '3.56'),
  nonText('dark', 'border-control', 'surface-muted', '3.17'),
  nonText('dark', 'focus-ring', 'bg-canvas', '10.38'),

  // v0.3 신규 토큰
  text('light', 'text-danger', 'surface', '8.92'),
  text('light', 'text-danger', 'surface-muted', '7.48'),
  text('dark', 'text-danger', 'surface', '6.13'),
  text('dark', 'text-danger', 'surface-muted', '5.46'),
  text('light', 'text-placeholder', 'surface', '7.61'),
  text('light', 'text-placeholder', 'bg-canvas', '7.04'),
  text('light', 'text-placeholder', 'surface-muted', '6.38'),
  text('dark', 'text-placeholder', 'bg-canvas', '7.30'),
  text('dark', 'text-placeholder', 'surface', '6.61'),
  text('dark', 'text-placeholder', 'surface-muted', '5.89'),
  nonText('light', 'border-error', 'surface', '5.39'),
  nonText('light', 'border-error', 'surface-muted', '4.52'),
  nonText('dark', 'border-error', 'surface', '6.13'),
  nonText('dark', 'border-error', 'surface-muted', '5.46'),

  // 사용 제약의 근거가 되는 쌍
  nonText('light', 'warning-solid', 'surface', '2.16', BELOW), // 채움 전용
  nonText('light', 'warning-solid', 'surface-muted', '1.81', BELOW),
  text('light', 'warning-on-subtle', 'surface', '7.47'),
  text('light', 'warning-on-subtle', 'surface-muted', '6.27'),
  nonText('light', 'text-link', 'text-primary', '2.32', BELOW), // 본문 속 링크 밑줄 필수
  nonText('dark', 'text-link', 'text-primary', '2.32', BELOW),
  nonText('light', 'focus-ring', 'primary', '1.00', BELOW), // focus-ring-offset 필수

  // 스펙이 미검증이라 적은 쌍(canvas 위 직접 사용 금지 규칙의 대상)
  text('light', 'text-danger', 'bg-canvas', null, UNVERIFIED),
  text('dark', 'text-danger', 'bg-canvas', null, UNVERIFIED),
  nonText('light', 'border-error', 'bg-canvas', null, UNVERIFIED),
  nonText('dark', 'border-error', 'bg-canvas', null, UNVERIFIED),

  // 2026-12-05 inverse(어두운 구역) 토큰. inverse-border 는 장식 구분선이라 border-subtle 처럼 표에 넣지 않는다
  text('light', 'inverse-text', 'inverse-surface', '16.55'),
  text('light', 'inverse-text', 'inverse-raised', '14.21'),
  text('light', 'inverse-text-muted', 'inverse-surface', '8.49'),
  text('light', 'inverse-text-muted', 'inverse-raised', '7.29'),
  nonText('light', 'inverse-accent', 'inverse-surface', '6.94'),
  text('dark', 'inverse-text', 'inverse-surface', '13.78'),
  text('dark', 'inverse-text', 'inverse-raised', '15.48'),
  text('dark', 'inverse-text-muted', 'inverse-surface', '10.17'),
  text('dark', 'inverse-text-muted', 'inverse-raised', '11.42'),
  nonText('dark', 'inverse-accent', 'inverse-surface', '5.85'),
];

// design/DESIGN_SPEC.md §2-5 대비 표의 전경/배경 쌍을 의미 토큰 이름으로 옮긴 것.
// spec: 스펙의 수기 계산값(문자열, 표기 자릿수 유지). forbidden: 스펙이 "미달 -> 금지"로 명시한 쌍(실패로 치지 않음).
const text = (mode, fg, bg, spec, extra) => ({ mode, kind: 'text', fg, bg, spec, ...extra });
const nonText = (mode, fg, bg, spec) => ({ mode, kind: 'nonText', fg, bg, spec });

const STATES = ['success', 'warning', 'danger', 'info'];
const states = (mode, variant, specs) =>
  STATES.map((s, i) => text(mode, `${s}-on-${variant}`, `${s}-${variant}`, specs[i]));

export const THRESHOLD = { text: 4.5, nonText: 3.0 };

export const PAIRS = [
  text('light', 'text-primary', 'surface', '17.85'),
  text('light', 'text-primary', 'bg-canvas', '17.06'),
  text('light', 'text-secondary', 'surface', '7.58'),
  text('light', 'text-secondary', 'bg-canvas', '7.25'),
  text('light', 'text-muted', 'surface', '4.76'),
  text('light', 'text-muted', 'bg-canvas', '4.55'),
  text('light', 'text-muted', 'surface-muted', '4.34', { forbidden: true }),
  text('light', 'on-primary', 'primary', '6.70'),
  text('light', 'text-link', 'surface', '6.70'),
  text('light', 'on-primary', 'primary-hover', '8.72'),
  text('light', 'on-primary-subtle', 'primary-subtle', '8.02'),
  ...states('light', 'solid', ['5.01', '8.31', '6.47', '5.93']),
  ...states('light', 'subtle', ['6.81', '8.75', '7.60', '7.10']),
  nonText('light', 'border-control', 'surface', '4.76'),
  nonText('light', 'focus-ring', 'surface', '6.70'),

  text('dark', 'text-primary', 'bg-canvas', '17.09'),
  text('dark', 'text-primary', 'surface', '15.5'),
  text('dark', 'text-primary', 'surface-muted', '13.78'),
  text('dark', 'text-secondary', 'surface-muted', '10.2'),
  text('dark', 'text-muted', 'surface', '6.62'),
  text('dark', 'text-muted', 'surface-muted', '5.89'),
  text('dark', 'on-primary', 'primary', '7.37'),
  text('dark', 'text-link', 'surface-muted', '5.94'),
  text('dark', 'on-primary-subtle', 'primary-subtle', '10.3'),
  ...states('dark', 'subtle', ['8.81', '9.50', '6.09', '7.40']),
  ...states('dark', 'solid', ['10.7', '11.2', '6.77', '8.74']),
  nonText('dark', 'border-control', 'bg-canvas', '3.93'),
  nonText('dark', 'border-control', 'surface', '3.56'),
  nonText('dark', 'border-control', 'surface-muted', '3.17'),
  nonText('dark', 'focus-ring', 'bg-canvas', '10.4'),
];

// Figma 스타일 가이드(YUZU, 2026-12-11)의 의미 색으로 화면에서 실제로 겹치는 전경/배경 쌍. 이름은 'color-' 제외.
// spec 은 Figma 가이드가 적은 값이 없어 null(계산값만 보고 기준 미달이면 실패).
// 플래그: expectBelow(사용 제약을 둔 미달 쌍, 표시만), unverified(미검증, 표시만).
const pair = (kind) => (mode, fg, bg, spec, flags) => ({ mode, kind, fg, bg, spec, ...flags });
const text = pair('text');
const nonText = pair('nonText');

export const THRESHOLD = { text: 4.5, nonText: 3.0 };

export const PAIRS = [
  ...['light', 'dark'].flatMap((m) => [
    ...['bg-primary', 'bg-secondary', 'bg-tertiary'].flatMap((bg) => [
      text(m, 'text-primary', bg, null),
      text(m, 'text-secondary', bg, null),
      text(m, 'text-tertiary', bg, null),
      text(m, 'text-interactive-primary', bg, null),
      text(m, 'text-danger', bg, null),
      nonText(m, 'border-primary', bg, null),
      nonText(m, 'border-focus', bg, null),
      nonText(m, 'border-danger-bold', bg, null),
    ]),
    ...['success', 'warning', 'danger', 'info'].map((st) => text(m, `text-${st}`, 'bg-primary', null)),
    text(m, 'text-interactive-on-primary', 'bg-interactive-primary', null),
    text(m, 'text-interactive-on-primary', 'bg-interactive-primary-hover', null),
    text(m, 'text-interactive-on-primary', 'bg-interactive-danger', null),
    text(m, 'text-on-accent', 'bg-accent', null), // 청록 강조 바탕 위는 검정 글자(Figma 규칙)
    text(m, 'text-inverse', 'bg-inverse', null),
  ]),
  // 파란 사이드바(GNB, Figma INZENT 시안 08) 위 글자. 사이드바는 라이트 고정이라 라이트만 잰다
  text('light', 'text-inverse', 'bg-brand', null),
  text('light', 'text-on-brand-secondary', 'bg-brand', null),
  text('light', 'text-on-brand-tertiary', 'bg-brand', null),
  nonText('light', 'border-on-brand', 'bg-brand', null),
  // 파란 구역 카드(고객 등록 기본 정보 등)의 필수 표시
  text('light', 'text-on-brand-danger', 'bg-brand', null),
  // 연파랑 버튼(시안 08 고객 목록의 줄 버튼)
  text('light', 'text-interactive-primary', 'bg-interactive-tonal', null),
  text('light', 'text-interactive-primary', 'bg-interactive-tonal-hover', null),
  // 고객 상세(시안 08 고객 상세-01): 카드 머리 건수·링크, 요약의 미청구 칸, 막대 그래프 위 퍼센트, 연파랑 칸의 금액
  text('light', 'text-highlight', 'bg-primary', null),
  text('light', 'text-inverse', 'bg-brand-raised', null),
  text('light', 'text-on-brand-secondary', 'bg-brand-raised', null),
  ...['chart-1', 'chart-2', 'chart-3'].map((bg) => text('light', 'text-inverse', `bg-${bg}`, null)),
  text('light', 'text-interactive-primary', 'bg-info-subtle', null),
  text('light', 'text-secondary', 'bg-info-subtle', null),
  // 소셜 로그인 버튼(업체 브랜드 지침 색, 모드와 무관). 네이버는 지침이 흰 글자·초록 바탕이라 기준 미달을 알고 쓴다(로고와 함께 둔다)
  text('light', 'text-on-social-kakao', 'bg-social-kakao', null),
  text('light', 'text-on-social-dark', 'bg-social-naver', null, { expectBelow: true }),
  text('light', 'text-on-social-google', 'bg-social-google', null),
  nonText('light', 'border-social-google', 'bg-primary', null),
  text('light', 'text-on-social-dark', 'bg-social-apple', null),
  // 라이트 상태 옅은 바탕(다크의 subtle 은 반투명이라 바탕에 따라 달라 표에 넣지 않는다)
  ...['success', 'warning', 'danger', 'info'].map((st) => text('light', `text-${st}`, `bg-${st}-subtle`, null)),
  // 청구 목록(시안 08 청구 목록-01): 실패·비대면 서명 대기 배지, 실패 건수 칸
  ...['warning', 'danger'].map((st) => text('light', `text-${st}`, `bg-${st}-muted`, null)),
  text('light', 'text-primary', 'bg-danger-muted', null),
  // 급한 일 카드(파란 바탕)의 단계 막대: 끝난 흰 막대와 구분되는 실패·남은 단계
  nonText('light', 'bg-on-brand-danger', 'bg-brand', null, { expectBelow: true }),
];

// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. 기대값은 src/demo-data.ts(수신자 9명, 지금 2026-11-17 14:00) 기준이다.
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
  const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const total = (id) => text(`[data-total="${id}"] strong`);
  const click = async (sel) => {
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    await sleep(50);
  };
  const setVal = async (sel, value, ev = 'input') => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('${ev}', { bubbles: true })); })()`);
    await sleep(50);
  };
  const bubble = (id) => text(`.msg-bubble[data-id="${id}"] .msg-text`);
  const skipped = () => evaluate(`[...document.querySelectorAll('#skipped li')].map(li => li.dataset.id + ':' + li.dataset.reason).join(',')`);
  const kinds = () => evaluate(`[...document.querySelectorAll('.msg-bubble')].map(li => li.dataset.kind).join(',')`);

  // 생일 축하(일반), 전체 선택, 지금
  check('수신자 9명 목록, 전체 선택', (await count('.msg-recipient')) === 9 && (await evaluate(`document.querySelector('#selectAll').checked`)));
  check('생일 축하: 6명 보냄, 3명 제외', (await total('send')) === '6명' && (await total('skip')) === '3명');
  check('제외: 수신거부(최하은)·유선(윤지아)·같은 번호(강도윤)', (await skipped()) === 'r4:opted_out,r6:invalid_phone,r7:duplicate');
  check('모두 단문 6건', (await total('sms')) === '6건' && (await kinds()) === 'sms,sms,sms,sms,sms,sms');
  check('호칭 치환: 이름+님, 지정 호칭', (await bubble('r1')).startsWith('김민준님, 생일 진심으로') && (await bubble('r9')).startsWith('유나 어머님, 생일') && (await bubble('r3')).startsWith('박 사장님,'));
  check('반말 고객은 반말 문구', (await bubble('r2')) === '이서연아 생일 축하해! 좋은 하루 보내~ - 한설계');
  check('설계사 치환, 83바이트', (await bubble('r1')).endsWith('- 한설계 드림') && (await text('.msg-bubble[data-id="r1"] .msg-kind')).endsWith('83바이트'));
  check('존대 문구 길이 표시(치환 전 83/90)', (await text('#politeBytes')).startsWith('83 / 90바이트'));
  check('문제 없음', (await count('#issues li')) === 0);
  await shot('1-birthday');

  // 만기 안내: 제목 → 장문, 값 없는 자리표시
  await click('[data-preset="maturity"]');
  check('만기 안내: 제목 있어 장문 6건', (await total('lms')) === '6건' && (await total('sms')) === '0건');
  check('고객별 값 치환(김민준 삼성 12월 5일, 박 사장님 DB 12월 15일)', (await bubble('r1')).startsWith('김민준님, 삼성 보험 만기가 12월 5일입니다.') && (await bubble('r3')).startsWith('박 사장님, DB 보험 만기가 12월 15일입니다.'));
  check('설계사 연락처 꼴', (await bubble('r1')).endsWith('한설계 010-5555-6666'));
  check('값 없는 자리표시 3건 경고, 본문에 그대로', (await count('#issues [data-issue="missing"]')) === 1 && (await text('#issues')).includes('3건') && (await bubble('r2')).includes('{보험사}'));
  await shot('2-maturity');

  // 연말 인사(광고)
  await click('[data-preset="yearend"]');
  check('광고: 동의한 5명만, 박지호 광고 동의 없음', (await total('send')) === '5명' && (await skipped()) === 'r3:no_ad_consent,r4:opted_out,r6:invalid_phone,r7:duplicate');
  check('광고 형식: (광고)전송자, 문의·무료수신거부', (await bubble('r1')).startsWith('(광고)바른지사 한설계') && (await bubble('r1')).endsWith('무료수신거부 080-123-4567') && (await bubble('r1')).includes('문의 010-5555-6666'));
  check('광고 표기로 길어져 모두 장문', (await total('lms')) === '5건');
  check('광고 규칙 문제 없음', (await count('#issues li')) === 0);

  // 1회 예약: 밤 10시 → 야간 동의자만
  await click('input[name="when"][value="once"]');
  await setVal('#onceHour', '22', 'change');
  check('야간 광고: 야간 동의한 김민준만', (await total('send')) === '1명' && (await evaluate(`document.querySelector('#skipped [data-id="r2"]').dataset.reason`)) === 'night_no_consent');
  check('아침 8시로 미루기 안내', (await text('#nightHint')).includes('2026-11-19 08:00'));
  await shot('3-night-ad');
  await setVal('#onceDate', '2026-11-17', 'change');
  await setVal('#onceHour', '14', 'change');
  await setVal('#onceMinute', '5', 'change');
  check('지금부터 10분 안 예약 → 경고', (await count('[data-res-issue="too_soon"]')) === 1 && (await count('#issues [data-issue="reserve"]')) === 1);

  // 정기
  await click('input[name="when"][value="repeat"]');
  await setVal('#every', '3', 'change');
  await setVal('#repeatDay', '31', 'change');
  check('정기 3개월 31일 → 말일, 다음 회차 3개', (await text('#upcoming')) === '다음 회차: 2026-11-30 09:00, 2027-02-28 09:00, 2027-05-31 09:00');
  await click('input[name="when"][value="now"]');

  // 그림, 이모지, 너무 긴 문자
  await click('[data-preset="birthday"]');
  await click('#image');
  check('그림 붙이면 그림 6건', (await total('mms')) === '6건' && (await count('.msg-image')) === 6);
  await click('#image');
  await setVal('#polite', '{호칭} 생일 축하드려요🎂🎉');
  check('이모지 → 깨질 수 있는 글자 경고', (await text('#issues [data-issue="unsafe"]')).includes('🎂 🎉'));
  await setVal('#polite', '가'.repeat(1001));
  check('2,000바이트 넘는 존대 문구 → 보낼 수 없음 4건(반말 2명 제외)', (await text('#issues [data-issue="too_long"]')).includes('4건') && (await text('#politeBytes')).startsWith('2002 / 2000바이트'));

  // 받는 사람 선택
  await click('[data-preset="birthday"]');
  await click('#selectAll');
  check('전체 해제 → 0명', (await total('send')) === '0명' && (await count('.msg-bubble')) === 0);
  await click('.msg-recipient[data-id="r9"] input');
  check('한 명만 고르기', (await total('send')) === '1명' && (await count('.msg-bubble[data-id="r9"]')) === 1);
  await click('#selectAll');

  check('발송 버튼은 잠김(벤더 미정)', await evaluate(`document.querySelector('.msg-btn--primary').disabled`));

  if (mobile) {
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375);
    await evaluate(`document.querySelector('#h-preview').scrollIntoView()`);
    await shot('4-mobile');
  }
}

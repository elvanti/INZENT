// 화면 점검 항목. smoke.mjs(헤드리스 Chrome)가 쓴다. evaluate 는 페이지 안에서 식을 계산해 값을 돌려준다.
// 기대값은 src/demo-data.ts(오늘 2026-11-17 화요일 고정) 기준이다.
export async function runChecks({ evaluate, check, sleep, shot = async () => {}, mobile = null }) {
  const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
  const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const cell = (date) => `.sched-day[data-date="${date}"]`;
  const cellCount = (date) => evaluate(`Number(document.querySelector('${cell(date)}')?.dataset.count ?? -1)`);
  const hasClass = (sel, c) => evaluate(`!!document.querySelector(${JSON.stringify(sel)})?.classList.contains('${c}')`);
  const click = async (sel) => {
    await evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    await sleep(50);
  };
  const pickViewer = async (key) => {
    await evaluate(`(() => { const e = document.querySelector('#viewer'); e.value = '${key}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(50);
  };
  const touchNames = () => evaluate(`[...document.querySelectorAll('#touchList .sched-touch')].map(li => li.querySelector('strong').textContent + ' ' + li.querySelector('.sched-dday').textContent)`);

  // 설계사 본인, 2026년 11월
  check('캘린더 42칸(6주), 요일 머리 7개', (await count('.sched-day')) === 42 && (await count('.sched-dow')) === 7);
  check('월 제목 2026년 11월, 첫 칸 10월 26일(월)', (await text('#monthTitle')) === '2026년 11월' && (await evaluate(`document.querySelector('.sched-day').dataset.date`)) === '2026-10-26');
  check('이번 달 일정 14건', (await text('#monthCount')) === '14건');
  check('오늘 칸 강조·선택, 일정 2건', (await hasClass(cell('2026-11-17'), 'is-today')) && (await hasClass(cell('2026-11-17'), 'is-selected')) && (await cellCount('2026-11-17')) === 2);
  check('오늘 목록: 생일(종일) 먼저, 상담 오후 4:00', (await text('#dayTitle')) === '11월 17일(화) 일정 2건' && JSON.stringify(await evaluate(`[...document.querySelectorAll('#dayList .sched-item')].map(li => li.dataset.kind)`)) === '["birthday","consultation"]' && (await text('#dayList .sched-item:nth-child(2) .sched-time')) === '오후 4:00');
  check('최하은 생일 만 36세', (await evaluate(`document.querySelector('#dayList [data-kind="birthday"]').textContent.includes('생일(만 36세)')`)));
  check('취소 상담(11월 8일)은 없음', (await cellCount('2026-11-08')) === 0);
  check('완료 상담(11월 4일) 완료 배지', (await cellCount('2026-11-04')) === 1);
  check('앞뒤 달 칸: 12월 3일 기념일 1건, 흐리게', (await hasClass(cell('2026-12-03'), 'is-out')) && (await cellCount('2026-12-03')) === 1);
  check('해결 못 한 만기 2건(정우진 100세 만기·강도윤 종신)', (await count('#unresolved li')) === 2 && (await text('#unresolved')).includes('생년월일이 없어') && (await text('#unresolved')).includes('읽을 수 없음'));
  await shot('1-calendar');

  await click(cell('2026-11-20'));
  check('11월 20일 누르면 첫 계약일 1건', (await count('#dayList .sched-item')) === 1 && (await text('#dayList')).includes('첫 계약일'));
  await click(cell('2026-11-04'));
  check('11월 4일 상담 완료 배지', (await count('#dayList .sched-badge--done')) === 1);

  await click('[data-kind="consultation"].sched-chip');
  check('상담 끄면 이번 달 8건', (await text('#monthCount')) === '8건' && (await evaluate(`document.querySelector('[data-kind="consultation"].sched-chip').getAttribute('aria-pressed')`)) === 'false');
  await click('[data-kind="consultation"].sched-chip');
  check('다시 켜면 14건', (await text('#monthCount')) === '14건');

  await click('#nextMonth');
  check('다음 달 2026년 12월 5건', (await text('#monthTitle')) === '2026년 12월' && (await text('#monthCount')) === '5건');
  check('12월 15일 실손의료비 만기(2026.12.15 표기)', (await cellCount('2026-12-15')) === 1);
  check('해지 증권(12월 1일) 만기 없음', (await cellCount('2026-12-01')) === 0);
  await click('#thisMonth');
  check('오늘 버튼 → 11월, 오늘 선택', (await text('#monthTitle')) === '2026년 11월' && (await hasClass(cell('2026-11-17'), 'is-selected')));
  await click(cell('2026-12-05'));
  check('뒤 달 칸 누르면 그 달로 이동', (await text('#monthTitle')) === '2026년 12월' && (await text('#dayList')).includes('삼성'));
  await click('#thisMonth');

  // 만기/기념일 리스트
  await click('#tabTouch');
  const names = await touchNames();
  check('고객터치 12건', names.length === 12, JSON.stringify(names));
  check('지난 예정 상담 맨 위(이서연 D+3)', names[0] === '이서연 D+3' && (await hasClass('#touchList .sched-touch', 'is-overdue')));
  check('D-DAY 둘(최하은 생일, 정우진 상담)', names[1] === '최하은 D-DAY' && names[2] === '정우진 D-DAY');
  check('리드 기간: 김민준 생일 D-7 포함, 조수아 생일 D-11 제외', names.includes('김민준 D-7') && !names.some((n) => n.startsWith('조수아')));
  check('만기 30일: 박지호 실손 D-28 맨 끝, 김민준 결혼기념일 D-16 제외', names.at(-1) === '박지호 D-28' && !names.includes('김민준 D-16'));
  check('가망 고객 상담 D-9(리드 3일 밖) 제외', !names.some((n) => n.startsWith('임시우')));
  await shot('2-touch');

  // 보는 사람
  await pickViewer('assistant');
  check('보조: 한설계와 같은 12건', (await touchNames()).length === 12);
  await pickViewer('owner');
  check('대표: 조직 전체 16건, 담당 설계사 표시', (await touchNames()).length === 16 && (await count('#touchList .sched-planner')) === 16);
  await click('#tabCalendar');
  check('대표: 이번 달 17건', (await text('#monthCount')) === '17건');
  await shot('3-owner');
  await pickViewer('planner2');
  check('이설계: 이번 달 3건, 해결 못 한 항목 없음', (await text('#monthCount')) === '3건' && (await evaluate(`document.querySelector('#unresolved').hidden`)));
  await click('#tabTouch');
  check('이설계: 고객터치 4건', (await touchNames()).length === 4);
  await pickViewer('other');
  check('다른 조직: 빈 목록', (await count('#touchList .sched-touch')) === 0 && (await text('#touchList')) === '다가오는 일정이 없습니다.');
  await click('#tabCalendar');
  check('다른 조직: 이번 달 0건', (await text('#monthCount')) === '0건');

  if (mobile) {
    await pickViewer('planner');
    await mobile();
    check('모바일 375px 가로 스크롤 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375);
    check('모바일: 이름 대신 점 표시', (await evaluate(`getComputedStyle(document.querySelector('.sched-pills')).display`)) === 'none' && (await count(`${cell('2026-11-17')} .sched-dot`)) === 2);
    await shot('4-mobile');
    await click('#tabTouch');
    check('모바일 고객터치 가로 넘침 없음', (await evaluate('document.documentElement.scrollWidth')) <= 375);
    await shot('5-mobile-touch');
  }
}
